//! Giữ tiến trình trợ lý `pdf-translate assist --stdio` và chuyển câu hỏi, câu trả lời giữa giao diện và lõi.
//!
//! Hợp đồng với giao diện: `apps/desktop/src/translate/assist.ts`. Hợp đồng với lõi (JSONL qua stdin/stdout): schema
//! `packages/contracts/schema/assist-request.schema.json` và `assist-event.schema.json`, đọc ở
//! `packages/core/src/pdf_translate/assist.py`. Dòng stdout được chuyển nguyên văn cho giao diện.
//! Webview không bao giờ gửi chuỗi thô xuống stdin: `assist_ask` nhận `AskRequest` có kiểu, kiểm từng giới hạn, kiểm `out_dir` là thư mục bản dịch đã biết (`sidecar_files::known_out_dir`), rồi Rust tự serialize thành
//! đúng một dòng JSON.
//!
//! Vòng đời tiến trình:
//!   - spawn ở lần cần đầu tiên, qua `core_locator`, môi trường đã dọn và `--env-file` như lần dịch
//!     (`translate::prepare_core_child`), process group riêng, bị giết khi handle bị drop;
//!   - đợi sự kiện `ready` (tối đa `READY_TIMEOUT`) trong một task riêng, KHÔNG giữ khóa chung: câu hỏi đến trong lúc
//!     đó cùng chờ một lần khởi động (`Starting`), còn `assist_cancel` và `assist_configure` trả lời ngay. Sau đó mỗi
//!     dòng stdout JSON thành sự kiện `assist://event`;
//!   - thoát bất ngờ: mọi id đang chờ nhận `error`, `assist://state` báo `restarting` rồi khởi động lại sau
//!     0,5 / 1 / 2 giây; lần dừng thứ 4 trong 1 phút thì báo `failed` và từ chối câu hỏi tới khi `assist_configure` hoặc
//!     tới khi qua 1 phút;
//!   - `assist_configure` đổi file env hoặc lõi thì dừng tiến trình hiện tại; lần hỏi sau chạy lại với cấu hình mới;
//!   - app thoát (`shutdown`): giết cả process group. Lõi cũng tự thoát khi stdin đóng.

use crate::contracts::chat::ChatRole as Role;
use crate::contracts::notes::Side;
use crate::core_locator::{self, CoreInfo};
use crate::sidecar_files::{self, KnownDirs};
use crate::proc_tree;
use crate::translate::{self, normalize_model, NO_ENV_FILE};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashSet, VecDeque};
use std::future::Future;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWriteExt, BufReader};
use tokio::process::{ChildStdin, Command};
use tokio::sync::{oneshot, watch, Mutex};

pub const EVENT_CHANNEL: &str = "assist://event";
pub const STATE_CHANNEL: &str = "assist://state";

const MAX_ID_CHARS: usize = 100;
const MAX_SELECTION_CHARS: usize = 20_000;
const MAX_MESSAGES: usize = 200;
const MAX_MESSAGE_CHARS: usize = 20_000;
const MAX_PARAGRAPH_ID_CHARS: usize = 200;
/// Lõi đọc mỗi dòng tối đa 4 MiB (`assist.MAX_LINE`); dòng dài hơn bị lõi báo lỗi không kèm id, nên chặn từ đây.
const MAX_LINE_BYTES: usize = 4 * 1024 * 1024 - 1024;
/// Số câu hỏi chạy cùng lúc, khớp `assist.MAX_CONCURRENT` của lõi.
pub const MAX_PENDING: usize = 8;
/// Nạp `litellm` mất khoảng 2 giây; `uv run` lần đầu có thể phải đồng bộ môi trường.
const READY_TIMEOUT: Duration = Duration::from_secs(60);
const CRASH_WINDOW: Duration = Duration::from_secs(60);
const RESTART_DELAYS: [Duration; 3] = [Duration::from_millis(500), Duration::from_secs(1), Duration::from_secs(2)];
const STDERR_TAIL_LINES: usize = 20;
const STOP_GRACE: Duration = Duration::from_secs(2);
const INTERRUPTED: &str = "Trợ lý dừng bất ngờ giữa lúc trả lời. Câu hỏi này chưa được trả lời; hãy hỏi lại.";
const CONFIG_CHANGED: &str = "Cấu hình trợ lý vừa đổi nên câu hỏi này đã dừng. Hãy hỏi lại.";

// ---------- Request từ webview ----------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AssistMode {
    Explain,
    Chat,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ChatMessage {
    pub role: Role,
    pub content: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AskRequest {
    pub mode: AssistMode,
    /// Rỗng thì lõi dùng `PDF_TRANSLATE_MODEL` của file env.
    pub model: String,
    pub out_dir: String,
    #[serde(default)]
    pub selection: Option<String>,
    #[serde(default)]
    pub paragraph_id: Option<String>,
    #[serde(default)]
    pub side: Option<Side>,
    #[serde(default)]
    pub messages: Option<Vec<ChatMessage>>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AssistConfig {
    #[serde(default)]
    pub env_file: Option<String>,
    #[serde(default)]
    pub core_path: Option<String>,
}

impl AssistConfig {
    fn normalized(self) -> Self {
        let keep = |s: Option<String>| s.filter(|v| !v.is_empty());
        AssistConfig { env_file: keep(self.env_file), core_path: keep(self.core_path) }
    }
}

/// Dòng `ask` gửi lõi (khóa snake_case như `assist.py` đọc).
#[derive(Serialize)]
struct CoreAsk<'a> {
    id: &'a str,
    #[serde(rename = "type")]
    kind: &'static str,
    mode: AssistMode,
    #[serde(skip_serializing_if = "Option::is_none")]
    model: Option<String>,
    out_dir: &'a str,
    selection: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    paragraph_id: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    side: Option<Side>,
    messages: &'a [ChatMessage],
}

pub fn validate_id(id: &str) -> Result<(), String> {
    if id.trim().is_empty() {
        return Err("Câu hỏi thiếu mã (id).".into());
    }
    if id.chars().count() > MAX_ID_CHARS {
        return Err(format!("Mã câu hỏi dài quá {MAX_ID_CHARS} ký tự."));
    }
    Ok(())
}

fn too_long(text: &str, limit: usize) -> bool {
    text.chars().count() > limit
}

/// Kiểm request rồi dựng đúng một dòng JSON (chưa có `\n` cuối). `resolve_out_dir` kiểm thư mục bản dịch đã biết và
/// trả đường dẫn đã canonicalize, đường dẫn này (không phải chuỗi của webview) được gửi cho lõi.
pub fn prepare_ask(id: &str, req: &AskRequest, resolve_out_dir: impl FnOnce(&str) -> Result<PathBuf, String>) -> Result<String, String> {
    validate_id(id)?;
    let model = normalize_model(Some(&req.model))?;
    let selection = req.selection.as_deref().unwrap_or("");
    if too_long(selection, MAX_SELECTION_CHARS) {
        return Err(format!("Đoạn đang chọn dài quá {MAX_SELECTION_CHARS} ký tự; hãy chọn ngắn hơn."));
    }
    if let Some(pid) = req.paragraph_id.as_deref()
        && (pid.is_empty() || too_long(pid, MAX_PARAGRAPH_ID_CHARS)) {
            return Err("Mã đoạn không hợp lệ.".into());
        }
    let messages = req.messages.as_deref().unwrap_or(&[]);
    if messages.len() > MAX_MESSAGES {
        return Err(format!("Cuộc trò chuyện dài quá {MAX_MESSAGES} tin nhắn."));
    }
    if messages.iter().any(|m| too_long(&m.content, MAX_MESSAGE_CHARS)) {
        return Err(format!("Mỗi tin nhắn tối đa {MAX_MESSAGE_CHARS} ký tự."));
    }
    let out_dir = resolve_out_dir(&req.out_dir)?;
    let out_dir = out_dir.to_str().ok_or("Đường dẫn thư mục bản dịch không phải UTF-8.")?;
    let line = serde_json::to_string(&CoreAsk {
        id,
        kind: "ask",
        mode: req.mode,
        model,
        out_dir,
        selection,
        paragraph_id: req.paragraph_id.as_deref(),
        side: req.side,
        messages,
    })
    .map_err(|e| e.to_string())?;
    finish_line(line)
}

pub fn cancel_line(id: &str) -> Result<String, String> {
    validate_id(id)?;
    finish_line(json!({"id": id, "type": "cancel"}).to_string())
}

/// serde_json thoát mọi ký tự điều khiển trong chuỗi, nên dòng không bao giờ chứa `\n`; kiểm lại cho chắc và kiểm cỡ.
fn finish_line(line: String) -> Result<String, String> {
    if line.contains(['\n', '\r']) {
        return Err("Lỗi nội bộ: request có xuống dòng.".into());
    }
    if line.len() > MAX_LINE_BYTES {
        return Err("Câu hỏi quá lớn (tổng cộng hơn 4 MB); hãy rút ngắn cuộc trò chuyện.".into());
    }
    Ok(line)
}

// ---------- Trạng thái và nơi nhận sự kiện ----------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Starting,
    Ready,
    Restarting,
    Failed,
    Stopped,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct StateMsg {
    pub status: Status,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

/// Nơi nhận sự kiện: app thật phát qua Tauri, test gom vào kênh.
pub trait Sink: Send + Sync + 'static {
    fn event(&self, payload: Value);
    fn state(&self, state: StateMsg);
}

struct AppSink(AppHandle);

impl Sink for AppSink {
    fn event(&self, payload: Value) {
        let _ = self.0.emit(EVENT_CHANNEL, payload);
    }
    fn state(&self, state: StateMsg) {
        let _ = self.0.emit(STATE_CHANNEL, state);
    }
}

/// Các lần dừng bất ngờ trong 1 phút gần nhất.
#[derive(Default)]
struct CrashWindow(VecDeque<Instant>);

impl CrashWindow {
    fn record(&mut self, now: Instant) -> usize {
        self.0.push_back(now);
        while self.0.front().is_some_and(|t| now.duration_since(*t) > CRASH_WINDOW) {
            self.0.pop_front();
        }
        self.0.len()
    }
    fn clear(&mut self) {
        self.0.clear();
    }
}

/// Giãn cách trước lần khởi động lại thứ `crashes`; `None` khi đã quá 3 lần trong 1 phút.
fn restart_delay(crashes: usize) -> Option<Duration> {
    crashes.checked_sub(1).and_then(|i| RESTART_DELAYS.get(i).copied())
}

type SharedStdin = Arc<Mutex<ChildStdin>>;

struct Proc {
    generation: u64,
    pid: i32,
    stdin: SharedStdin,
    /// Đặt khi app chủ động dừng tiến trình: sự kiện còn sót của nó không được chuyển lên giao diện nữa.
    retired: Arc<AtomicBool>,
    /// Đặt bởi task theo dõi thoát, trước khi nó gọi `on_exit`: tiến trình thoát ngay sau `ready` nhưng trước khi được
    /// gắn vào `Inner` thì không được gắn (không ai còn báo lỗi hay khởi động lại cho nó).
    exited: Arc<AtomicBool>,
}

/// Kết quả một lần khởi động: `None` khi còn đang chờ `ready`.
type StartResult = Option<Result<(), String>>;

/// Một lần khởi động đang chạy ngoài khóa chung.
struct Starting {
    generation: u64,
    done: watch::Receiver<StartResult>,
    /// Bỏ `Starting` (đổi cấu hình) thì đầu nhận phía task khởi động báo lỗi: task giết tiến trình đang chờ `ready`.
    _abort: oneshot::Sender<()>,
}

#[derive(Default)]
struct Inner {
    config: AssistConfig,
    /// Lõi đã tìm cho `core_path` này, để khởi động lại không phải dò lõi lần nữa.
    core: Option<(Option<String>, CoreInfo)>,
    proc: Option<Proc>,
    starting: Option<Starting>,
    pending: HashSet<String>,
    /// Câu hỏi đang chờ lần khởi động xong (chưa gửi cho lõi). Tính cả vào kiểm id trùng và `MAX_PENDING`.
    waiting: HashSet<String>,
    /// Các id trong `waiting` người dùng đã bấm dừng: đã báo `cancelled`, sẽ không được gửi.
    cancelled_waiting: HashSet<String>,
    /// Các id người dùng đã bấm dừng (con của `pending`).
    cancel_requested: HashSet<String>,
    crashes: CrashWindow,
    failed: Option<(Instant, String)>,
    generation: u64,
}

struct Shared {
    sink: Arc<dyn Sink>,
    inner: Mutex<Inner>,
    /// Mọi process group trợ lý còn sống (kể cả cái đang bị dừng), cho `shutdown` đồng bộ khi app thoát.
    pids: StdMutex<HashSet<i32>>,
    shut_down: AtomicBool,
}

#[derive(Clone)]
pub struct AssistHost(Arc<Shared>);

pub fn build_assist_command(core: &CoreInfo, env_file: Option<&str>) -> Command {
    let c = &core.command;
    let mut cmd = Command::new(&c.program);
    cmd.args(&c.prefix).args(["assist", "--stdio", "--env-file"]).arg(env_file.filter(|s| !s.is_empty()).unwrap_or(NO_ENV_FILE));
    // Lõi cài đặt không cần thư mục chạy riêng: dùng "/" thay vì thư mục của app hay của người dùng. `--env-file` luôn
    // được truyền nên một `.env` ở thư mục chạy cũng không được nạp.
    cmd.current_dir(c.cwd.clone().unwrap_or_else(|| PathBuf::from("/")));
    translate::prepare_core_child(&mut cmd);
    cmd.stdin(Stdio::piped());
    cmd
}

/// Bỏ một tiến trình theo ý app: sự kiện còn sót không lên giao diện, đóng stdin, SIGTERM cả group, SIGKILL nếu còn
/// sau `STOP_GRACE`.
fn retire(proc: Proc) {
    proc.retired.store(true, Ordering::SeqCst);
    let pid = proc.pid;
    drop(proc);
    proc_tree::request_stop(pid, STOP_GRACE);
}

/// Chờ một lần khởi động xong (không giữ khóa chung).
async fn wait_started(mut done: watch::Receiver<StartResult>) -> Result<(), String> {
    match done.wait_for(Option::is_some).await {
        Ok(result) => Option::clone(&result).unwrap_or_else(|| Err("Trợ lý chưa chạy.".into())),
        Err(_) => Err("Trợ lý không khởi động được (lỗi nội bộ). Hãy thử lại.".into()),
    }
}

async fn write_line(stdin: &SharedStdin, line: &str) -> std::io::Result<()> {
    let mut w = stdin.lock().await;
    w.write_all(line.as_bytes()).await?;
    w.write_all(b"\n").await?;
    w.flush().await
}

/// Vài dòng stderr cuối của lõi, để báo lỗi dễ hiểu hơn "đã dừng".
fn tail_text(tail: &StdMutex<VecDeque<String>>) -> String {
    let tail = tail.lock().unwrap();
    let last: Vec<&str> = tail.iter().rev().take(3).map(String::as_str).collect::<Vec<_>>().into_iter().rev().collect();
    if last.is_empty() {
        return String::new();
    }
    let text: String = last.join(" | ").chars().take(500).collect();
    format!(" Lỗi cuối của lõi: {text}")
}

async fn collect_stderr<R: AsyncRead + Unpin>(reader: R, tail: Arc<StdMutex<VecDeque<String>>>) {
    let mut reader = BufReader::new(reader);
    let mut buf = Vec::new();
    loop {
        buf.clear();
        match reader.read_until(b'\n', &mut buf).await {
            Ok(0) | Err(_) => break,
            Ok(_) => {}
        }
        let line = String::from_utf8_lossy(&buf).trim().to_string();
        if line.is_empty() {
            continue;
        }
        eprintln!("assist: {line}");
        let mut tail = tail.lock().unwrap();
        if tail.len() == STDERR_TAIL_LINES {
            tail.pop_front();
        }
        tail.push_back(line);
    }
}

impl AssistHost {
    pub fn new(sink: Arc<dyn Sink>) -> Self {
        AssistHost(Arc::new(Shared { sink, inner: Mutex::new(Inner::default()), pids: StdMutex::new(HashSet::new()), shut_down: AtomicBool::new(false) }))
    }

    fn emit_error(&self, id: &str, message: &str) {
        self.0.sink.event(json!({"id": id, "type": "error", "message": message}));
    }

    fn set_state(&self, status: Status, message: Option<String>) {
        self.0.sink.state(StateMsg { status, message });
    }

    pub async fn configure(&self, config: AssistConfig) -> Result<(), String> {
        let config = config.normalized();
        translate::validate_env_file(config.env_file.as_deref())?;
        let mut inner = self.0.inner.lock().await;
        if inner.config == config {
            // Cùng cấu hình: không đụng tới tiến trình, chỉ gỡ trạng thái `failed` để người dùng thử lại được.
            if inner.failed.take().is_some() {
                inner.crashes.clear();
                self.set_state(Status::Stopped, None);
            }
            return Ok(());
        }
        if inner.config.core_path != config.core_path {
            inner.core = None;
        }
        inner.config = config;
        inner.failed = None;
        inner.crashes.clear();
        self.stop_locked(&mut inner, CONFIG_CHANGED);
        Ok(())
    }

    /// Dừng tiến trình hiện tại (nếu có) theo ý app: đóng stdin, SIGTERM cả group, SIGKILL nếu còn sau 2 giây. Lần khởi
    /// động đang chờ `ready` (nếu có) bị hủy: các câu hỏi đang chờ nó nhận lỗi `CONFIG_CHANGED` từ `ask`.
    fn stop_locked(&self, inner: &mut Inner, reason: &str) {
        let aborted_start = inner.starting.take().is_some();
        let Some(proc) = inner.proc.take() else {
            if aborted_start {
                self.set_state(Status::Stopped, None);
            }
            return;
        };
        retire(proc);
        inner.cancel_requested.clear();
        for id in inner.pending.drain().collect::<Vec<_>>() {
            self.emit_error(&id, reason);
        }
        self.set_state(Status::Stopped, None);
    }

    /// Gửi một dòng `ask` đã dựng bởi `prepare_ask`. Trả lỗi ngay nếu id trùng, quá số câu chạy cùng lúc, trợ lý đang
    /// `failed`; nếu trợ lý chưa chạy thì chờ (không giữ khóa) lần khởi động, và trả lỗi nếu khởi động không được.
    pub async fn ask(&self, id: &str, line: String) -> Result<(), String> {
        // `true` khi id đang nằm trong `waiting` (đã nhả khóa để chờ khởi động).
        let mut reserved = false;
        let stdin = loop {
            let mut inner = self.0.inner.lock().await;
            if reserved {
                inner.waiting.remove(id);
                if inner.cancelled_waiting.remove(id) {
                    return Ok(()); // đã báo `cancelled` lúc người dùng bấm dừng
                }
            }
            if self.0.shut_down.load(Ordering::SeqCst) {
                return Err("App đang thoát.".into());
            }
            if inner.pending.contains(id) || inner.waiting.contains(id) {
                return Err(format!("Mã câu hỏi {id} đang được dùng."));
            }
            if inner.pending.len() + inner.waiting.len() >= MAX_PENDING {
                return Err(format!("Đang có {MAX_PENDING} câu hỏi chạy cùng lúc; hãy chờ một câu xong."));
            }
            if let Some((at, message)) = &inner.failed {
                if at.elapsed() < CRASH_WINDOW {
                    return Err(message.clone());
                }
                inner.failed = None;
                inner.crashes.clear();
            }
            if let Some(proc) = &inner.proc {
                let stdin = proc.stdin.clone();
                // Thêm trước khi ghi: sự kiện kết thúc của id chỉ được xử lý sau khi khóa này nhả.
                inner.pending.insert(id.to_string());
                break stdin;
            }
            let done = match &inner.starting {
                Some(s) => s.done.clone(),
                None => self.begin_start(&mut inner),
            };
            inner.waiting.insert(id.to_string());
            reserved = true;
            drop(inner);
            if let Err(message) = wait_started(done).await {
                let mut inner = self.0.inner.lock().await;
                inner.waiting.remove(id);
                return if inner.cancelled_waiting.remove(id) { Ok(()) } else { Err(message) };
            }
            // Đã sẵn sàng: vòng lặp lấy lại khóa và gửi (hoặc khởi động lại nếu tiến trình vừa chết, có giới hạn bởi
            // `crashes`/`failed`).
        };
        // Ghi ngoài khóa chung: nếu pipe đầy, luồng đọc stdout vẫn lấy được khóa để xử lý sự kiện, không kẹt lẫn nhau.
        if let Err(e) = write_line(&stdin, &line).await {
            let mut inner = self.0.inner.lock().await;
            inner.pending.remove(id);
            inner.cancel_requested.remove(id);
            return Err(format!("Không gửi được câu hỏi cho trợ lý ({e}). Hãy thử lại."));
        }
        Ok(())
    }

    pub async fn cancel(&self, id: &str) -> Result<(), String> {
        let line = cancel_line(id)?;
        let stdin = {
            let mut inner = self.0.inner.lock().await;
            if inner.waiting.contains(id) {
                // Chưa gửi cho lõi: báo `cancelled` ngay, `ask` sẽ không gửi câu này.
                if inner.cancelled_waiting.insert(id.to_string()) {
                    self.0.sink.event(json!({"id": id, "type": "cancelled"}));
                }
                return Ok(());
            }
            if !inner.pending.contains(id) {
                return Ok(());
            }
            let Some(stdin) = inner.proc.as_ref().map(|p| p.stdin.clone()) else {
                return Ok(());
            };
            inner.cancel_requested.insert(id.to_string());
            stdin
        };
        write_line(&stdin, &line).await.map_err(|e| format!("Không gửi được lệnh dừng cho trợ lý ({e})."))
    }

    /// Bắt đầu một lần khởi động trong task riêng (gọi khi đang giữ khóa, chưa có tiến trình và chưa có lần khởi động
    /// nào). Trả đầu nhận kết quả để người gọi chờ sau khi nhả khóa.
    fn begin_start(&self, inner: &mut Inner) -> watch::Receiver<StartResult> {
        inner.generation += 1;
        let generation = inner.generation;
        let (done_tx, done_rx) = watch::channel(None);
        let (abort_tx, abort_rx) = oneshot::channel();
        inner.starting = Some(Starting { generation, done: done_rx.clone(), _abort: abort_tx });
        let config = inner.config.clone();
        let cached = inner.core.clone();
        self.set_state(Status::Starting, None);
        let host = self.clone();
        tokio::spawn(async move {
            let outcome = host.try_spawn(generation, config, cached, abort_rx).await;
            let result = host.finish_start(generation, outcome).await;
            let _ = done_tx.send(Some(result));
        });
        done_rx
    }

    /// Gắn kết quả khởi động vào `Inner`, nếu lần khởi động này chưa bị hủy.
    async fn finish_start(&self, generation: u64, outcome: Result<(Proc, (Option<String>, CoreInfo)), String>) -> Result<(), String> {
        let mut inner = self.0.inner.lock().await;
        if !inner.starting.as_ref().is_some_and(|s| s.generation == generation) {
            // Bị hủy vì cấu hình đổi, nhưng `ready` đến trước tín hiệu hủy: tiến trình không được dùng.
            if let Ok((proc, _)) = outcome {
                retire(proc);
            }
            return Err(CONFIG_CHANGED.into());
        }
        inner.starting = None;
        if self.0.shut_down.load(Ordering::SeqCst) {
            if let Ok((proc, _)) = outcome {
                retire(proc);
            }
            return Err("App đang thoát.".into());
        }
        let outcome = outcome.and_then(|(proc, core)| {
            if proc.exited.load(Ordering::SeqCst) {
                Err("Trợ lý thoát ngay sau khi vừa sẵn sàng.".to_string())
            } else {
                Ok((proc, core))
            }
        });
        match outcome {
            Ok((proc, core)) => {
                inner.core = Some(core);
                inner.proc = Some(proc);
                self.set_state(Status::Ready, None);
                Ok(())
            }
            Err(message) => {
                // Lõi có thể đã bị dời hoặc cập nhật: lần sau dò lại.
                inner.core = None;
                let now = Instant::now();
                if restart_delay(inner.crashes.record(now)).is_none() {
                    inner.failed = Some((now, message.clone()));
                }
                self.set_state(Status::Failed, Some(message.clone()));
                Err(message)
            }
        }
    }

    /// Chạy ngoài khóa chung. `abort` báo lỗi khi `Starting` bị bỏ (đổi cấu hình): giết tiến trình rồi trả lỗi.
    async fn try_spawn(
        &self,
        generation: u64,
        config: AssistConfig,
        cached: Option<(Option<String>, CoreInfo)>,
        mut abort: oneshot::Receiver<()>,
    ) -> Result<(Proc, (Option<String>, CoreInfo)), String> {
        let core_path = config.core_path.clone();
        let core = match cached {
            Some((path, core)) if path == core_path => core,
            _ => {
                let path = core_path.clone();
                let locate = tokio::task::spawn_blocking(move || core_locator::locate(path.as_deref().map(Path::new)));
                tokio::select! {
                    found = locate => found.map_err(|e| e.to_string())??,
                    _ = &mut abort => return Err(CONFIG_CHANGED.into()),
                }
            }
        };
        let mut child = build_assist_command(&core, config.env_file.as_deref())
            .spawn()
            .map_err(|e| format!("Không chạy được trợ lý ({}): {e}", core.command.display))?;
        let pid = proc_tree::adopt(&mut child).ok_or("Trợ lý thoát ngay khi vừa chạy.")?;
        self.0.pids.lock().unwrap().insert(pid);
        let (Some(stdin), Some(stdout), Some(stderr)) = (child.stdin.take(), child.stdout.take(), child.stderr.take()) else {
            proc_tree::kill(pid);
            return Err("Không mở được pipe tới trợ lý.".into());
        };
        let retired = Arc::new(AtomicBool::new(false));
        let exited = Arc::new(AtomicBool::new(false));
        let tail = Arc::new(StdMutex::new(VecDeque::new()));
        let (ready_tx, ready_rx) = oneshot::channel();
        let out_task = tokio::spawn(self.clone().read_stdout(stdout, generation, retired.clone(), ready_tx));
        let err_task = tokio::spawn(collect_stderr(stderr, tail.clone()));
        let host = self.clone();
        let tail_for_exit = tail.clone();
        let exited_flag = exited.clone();
        tokio::spawn(async move {
            let code = child.wait().await.ok().and_then(|s| s.code());
            exited_flag.store(true, Ordering::SeqCst);
            proc_tree::sweep(pid).await;
            let _ = out_task.await;
            let _ = err_task.await;
            host.0.pids.lock().unwrap().remove(&pid);
            host.on_exit(generation, code, tail_text(&tail_for_exit)).await;
        });
        let outcome = tokio::select! {
            r = tokio::time::timeout(READY_TIMEOUT, ready_rx) => Some(r),
            _ = &mut abort => None,
        };
        match outcome {
            Some(Ok(Ok(()))) => Ok((Proc { generation, pid, stdin: Arc::new(Mutex::new(stdin)), retired, exited }, (core_path, core))),
            None => {
                retired.store(true, Ordering::SeqCst);
                proc_tree::kill(pid);
                Err(CONFIG_CHANGED.into())
            }
            Some(outcome) => {
                retired.store(true, Ordering::SeqCst);
                proc_tree::kill(pid);
                // Cho luồng đọc stderr kịp lấy những dòng cuối.
                tokio::time::sleep(Duration::from_millis(200)).await;
                let why = if outcome.is_err() { format!("không sẵn sàng sau {} giây", READY_TIMEOUT.as_secs()) } else { "thoát trước khi sẵn sàng".into() };
                Err(format!("Trợ lý {why}.{}", tail_text(&tail)))
            }
        }
    }

    async fn read_stdout<R: AsyncRead + Unpin>(self, stdout: R, generation: u64, retired: Arc<AtomicBool>, ready_tx: oneshot::Sender<()>) {
        let mut ready_tx = Some(ready_tx);
        let mut reader = BufReader::new(stdout);
        let mut buf = Vec::new();
        loop {
            buf.clear();
            match reader.read_until(b'\n', &mut buf).await {
                Ok(0) | Err(_) => break,
                Ok(_) => {}
            }
            let line = String::from_utf8_lossy(&buf);
            let line = line.trim();
            if line.is_empty() {
                continue;
            }
            let event = match serde_json::from_str::<Value>(line) {
                Ok(v @ Value::Object(_)) => v,
                _ => {
                    eprintln!("assist: bỏ qua dòng stdout không phải JSON: {}", line.chars().take(200).collect::<String>());
                    continue;
                }
            };
            let kind = event.get("type").and_then(Value::as_str).unwrap_or_default().to_string();
            if kind == "ready"
                && let Some(tx) = ready_tx.take() {
                    let _ = tx.send(());
                }
            if retired.load(Ordering::SeqCst) {
                continue;
            }
            let mut event = event;
            if matches!(kind.as_str(), "done" | "error" | "cancelled")
                && let Some(id) = event.get("id").and_then(Value::as_str).map(String::from) {
                    let mut inner = self.0.inner.lock().await;
                    if inner.proc.as_ref().is_some_and(|p| p.generation == generation) {
                        inner.pending.remove(&id);
                        let asked = inner.cancel_requested.remove(&id);
                        // Lõi cũng báo `cancelled` khi chính nó bị SIGTERM (ví dụ cả group bị dừng từ ngoài): người dùng
                        // không bấm Stop thì đó là lỗi, không phải "đã dừng".
                        if kind == "cancelled" && !asked {
                            event = json!({"id": id, "type": "error", "message": INTERRUPTED});
                        }
                    }
                }
            self.0.sink.event(event);
        }
    }

    async fn on_exit(&self, generation: u64, code: Option<i32>, tail: String) {
        let mut inner = self.0.inner.lock().await;
        if !inner.proc.as_ref().is_some_and(|p| p.generation == generation) {
            return; // app đã chủ động dừng tiến trình này
        }
        inner.proc = None;
        if self.0.shut_down.load(Ordering::SeqCst) {
            return;
        }
        let how = code.map(|c| format!(" (mã thoát {c})")).unwrap_or_else(|| " (bị dừng bởi tín hiệu)".into());
        let message = format!("Trợ lý dừng bất ngờ{how}.{tail} Câu hỏi này chưa được trả lời; hãy hỏi lại.");
        inner.cancel_requested.clear();
        for id in inner.pending.drain().collect::<Vec<_>>() {
            self.emit_error(&id, &message);
        }
        let now = Instant::now();
        let crashes = inner.crashes.record(now);
        match restart_delay(crashes) {
            Some(delay) => {
                self.set_state(Status::Restarting, Some(message));
                let host = self.clone();
                tokio::spawn(async move {
                    tokio::time::sleep(delay).await;
                    host.restart().await;
                });
            }
            None => {
                let failed = format!(
                    "Trợ lý dừng {crashes} lần trong 1 phút nên app thôi khởi động lại. Kiểm tra lõi và file cấu hình trong Cài đặt, hoặc thử lại sau 1 phút.{tail}"
                );
                inner.failed = Some((now, failed.clone()));
                self.set_state(Status::Failed, Some(failed));
            }
        }
    }

    /// Kiểu future được ghi rõ (`dyn Future + Send`) để cắt vòng suy luận kiểu: spawn → theo dõi thoát → khởi động lại → spawn.
    fn restart(self) -> Pin<Box<dyn Future<Output = ()> + Send>> {
        Box::pin(async move {
            let mut inner = self.0.inner.lock().await;
            if self.0.shut_down.load(Ordering::SeqCst) || inner.proc.is_some() || inner.starting.is_some() || inner.failed.is_some() {
                return;
            }
            // Không chờ: kết quả (và lỗi) được báo qua `assist://state`; câu hỏi đến trong lúc này cùng chờ lần khởi động.
            let _ = self.begin_start(&mut inner);
        })
    }

    /// Gọi khi app thoát, đồng bộ: giết mọi process group trợ lý còn sống.
    pub fn shutdown(&self) {
        self.0.shut_down.store(true, Ordering::SeqCst);
        for pid in self.0.pids.lock().unwrap().iter() {
            proc_tree::kill(*pid);
        }
    }

    #[cfg(all(test, unix))]
    pub(crate) fn pids(&self) -> Vec<i32> {
        self.0.pids.lock().unwrap().iter().copied().collect()
    }

    #[cfg(all(test, unix))]
    pub(crate) async fn current_pid(&self) -> Option<i32> {
        self.0.inner.lock().await.proc.as_ref().map(|p| p.pid)
    }
}

// ---------- Lệnh Tauri ----------

pub fn host_for(app: &AppHandle) -> AssistHost {
    AssistHost::new(Arc::new(AppSink(app.clone())))
}

#[tauri::command]
pub async fn assist_configure(host: State<'_, AssistHost>, config: AssistConfig) -> Result<(), String> {
    host.configure(config).await
}

#[tauri::command]
pub async fn assist_ask(app: AppHandle, host: State<'_, AssistHost>, known: State<'_, KnownDirs>, id: String, request: AskRequest) -> Result<(), String> {
    let line = prepare_ask(&id, &request, |raw| sidecar_files::known_out_dir(&app, &known, raw))?;
    host.ask(&id, line).await
}

#[tauri::command]
pub async fn assist_cancel(host: State<'_, AssistHost>, id: String) -> Result<(), String> {
    host.cancel(&id).await
}

/// Gọi khi app thoát (RunEvent::Exit), như `translate::shutdown`.
pub fn shutdown(app: &AppHandle) {
    if let Some(host) = app.try_state::<AssistHost>() {
        host.shutdown();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core_locator::{CoreCommand, CoreSource};
    use std::ffi::OsString;

    fn out() -> PathBuf {
        PathBuf::from("/tmp/bài báo-vi")
    }

    fn req(json_text: &str) -> AskRequest {
        serde_json::from_str(json_text).unwrap()
    }

    fn base() -> AskRequest {
        req(r#"{"mode":"explain","model":"openai/stub","outDir":"/x","selection":"connects all positions","paragraphId":"p1-01-aaaaaa","side":"src"}"#)
    }

    fn line_of(id: &str, r: &AskRequest) -> Result<Value, String> {
        prepare_ask(id, r, |_| Ok(out())).map(|l| {
            assert!(!l.contains('\n') && !l.contains('\r'), "phải là một dòng: {l}");
            serde_json::from_str(&l).unwrap()
        })
    }

    #[test]
    fn webview_payload_matches_the_ts_contract() {
        let r = req(r#"{"mode":"chat","model":"","outDir":"/x","messages":[{"role":"user","content":"Hỏi?"}]}"#);
        assert_eq!(r.mode, AssistMode::Chat);
        assert!(r.selection.is_none() && r.side.is_none());
        let r = req(r#"{"mode":"explain","model":"m","outDir":"/x","selection":null,"paragraphId":null,"side":null,"messages":null}"#);
        assert!(r.messages.is_none());
        for bad in [
            r#"{"mode":"summarize","model":"m","outDir":"/x"}"#,
            r#"{"mode":"chat","model":"m","outDir":"/x","messages":[{"role":"system","content":"x"}]}"#,
            r#"{"mode":"chat","model":"m","outDir":"/x","side":"left"}"#,
            r#"{"mode":"chat","model":"m","outDir":"/x","raw":"{\"type\":\"cancel\"}"}"#,
            r#"{"mode":"chat","outDir":"/x"}"#,
        ] {
            assert!(serde_json::from_str::<AskRequest>(bad).is_err(), "{bad}");
        }
        let c: AssistConfig = serde_json::from_str(r#"{"envFile":"","corePath":null}"#).unwrap();
        assert_eq!(c.normalized(), AssistConfig::default());
    }

    #[test]
    fn ask_line_has_the_core_fields() {
        let v = line_of("q1", &base()).unwrap();
        assert_eq!(v["id"], "q1");
        assert_eq!(v["type"], "ask");
        assert_eq!(v["mode"], "explain");
        assert_eq!(v["model"], "openai/stub");
        assert_eq!(v["out_dir"], "/tmp/bài báo-vi", "out_dir là đường dẫn đã kiểm, không phải chuỗi của webview");
        assert_eq!(v["selection"], "connects all positions");
        assert_eq!(v["paragraph_id"], "p1-01-aaaaaa");
        assert_eq!(v["side"], "src");
        assert_eq!(v["messages"], json!([]));
        // Model trống: không gửi, lõi dùng model của file env.
        let mut r = base();
        r.model = "  ".into();
        assert!(line_of("q1", &r).unwrap().get("model").is_none());
        assert_eq!(serde_json::from_str::<Value>(&cancel_line("q1").unwrap()).unwrap(), json!({"id": "q1", "type": "cancel"}));
    }

    /// The exact stdin bytes the core receives: key order and absent keys included.
    #[test]
    fn ask_and_cancel_lines_have_fixed_bytes() {
        let mut r = base();
        r.messages = Some(vec![ChatMessage { role: Role::User, content: "Hỏi \"gì\"?".into() }]);
        let expected = r#"{"id":"q1","type":"ask","mode":"explain","model":"openai/stub","out_dir":"/tmp/bài báo-vi","selection":"connects all positions","paragraph_id":"p1-01-aaaaaa","side":"src","messages":[{"role":"user","content":"Hỏi \"gì\"?"}]}"#;
        assert_eq!(prepare_ask("q1", &r, |_| Ok(out())).unwrap(), expected);
        let r = req(r#"{"mode":"chat","model":"","outDir":"/x"}"#);
        let expected = r#"{"id":"q2","type":"ask","mode":"chat","out_dir":"/tmp/bài báo-vi","selection":"","messages":[]}"#;
        assert_eq!(prepare_ask("q2", &r, |_| Ok(out())).unwrap(), expected);
        assert_eq!(cancel_line("q1").unwrap(), r#"{"id":"q1","type":"cancel"}"#);
    }

    /// The stdin lines keep their hand-written key order (`CoreAsk`), and must still be what the schema describes.
    #[test]
    fn ask_and_cancel_lines_match_the_assist_request_schema() {
        use crate::contracts::assist_request::{AskRequestMode, AskRequestSide, AssistRequest, ChatMessageRole};
        let mut r = base();
        r.messages = Some(vec![ChatMessage { role: Role::User, content: "Hỏi?".into() }, ChatMessage { role: Role::Assistant, content: "Đáp.".into() }]);
        let line = prepare_ask("q1", &r, |_| Ok(out())).unwrap();
        let AssistRequest::Ask { id, messages, mode, model, out_dir, paragraph_id, selection, side } = serde_json::from_str(&line).unwrap() else {
            panic!("not an ask line: {line}");
        };
        assert_eq!((id.as_str(), mode, model.as_deref(), out_dir.as_str()), ("q1", AskRequestMode::Explain, Some("openai/stub"), "/tmp/bài báo-vi"));
        assert_eq!((selection.as_str(), paragraph_id.as_deref(), side), ("connects all positions", Some("p1-01-aaaaaa"), Some(AskRequestSide::Src)));
        let roles: Vec<_> = messages.iter().map(|m| (m.role, m.content.as_str())).collect();
        assert_eq!(roles, [(ChatMessageRole::User, "Hỏi?"), (ChatMessageRole::Assistant, "Đáp.")]);
        let r = req(r#"{"mode":"chat","model":"","outDir":"/x"}"#);
        let line = prepare_ask("q2", &r, |_| Ok(out())).unwrap();
        assert!(matches!(serde_json::from_str(&line).unwrap(), AssistRequest::Ask { mode: AskRequestMode::Chat, model: None, side: None, paragraph_id: None, .. }));
        let line = cancel_line("q1").unwrap();
        assert!(matches!(serde_json::from_str(&line).unwrap(), AssistRequest::Cancel { id } if id.as_str() == "q1"));
    }

    #[test]
    fn content_with_newlines_controls_and_nested_json_stays_one_line() {
        let nasty = "dòng 1\ndòng 2\r\n\t\u{0}\u{1b}[31m\u{2028}\u{2029} \"}\n{\"id\":\"x\",\"type\":\"cancel\"}\n";
        let mut r = base();
        r.mode = AssistMode::Chat;
        r.selection = Some(nasty.into());
        r.messages = Some(vec![ChatMessage { role: Role::User, content: nasty.into() }, ChatMessage { role: Role::Assistant, content: "```json\n{\"a\": [1, 2]}\n```".into() }]);
        let v = line_of("id \"có\" ngoặc\nvà xuống dòng", &r).unwrap();
        assert_eq!(v["selection"], nasty);
        assert_eq!(v["messages"][0]["content"], nasty);
        assert_eq!(v["messages"][1]["role"], "assistant");
        assert_eq!(v["id"], "id \"có\" ngoặc\nvà xuống dòng");
    }

    #[test]
    fn every_limit_is_enforced() {
        let ok = |id: &str, r: &AskRequest| line_of(id, r).is_ok();
        assert!(!ok("", &base()) && !ok("   ", &base()));
        assert!(ok(&"é".repeat(100), &base()) && !ok(&"é".repeat(101), &base()));
        let mut r = base();
        r.model = "--api-base".into();
        assert!(line_of("q", &r).unwrap_err().contains("không hợp lệ"));
        let mut r = base();
        r.selection = Some("ữ".repeat(20_000));
        assert!(ok("q", &r));
        r.selection = Some("ữ".repeat(20_001));
        assert!(!ok("q", &r));
        let mut r = base();
        r.paragraph_id = Some(String::new());
        assert!(!ok("q", &r));
        r.paragraph_id = Some("p".repeat(201));
        assert!(!ok("q", &r));
        let msg = |n: usize, len: usize| Some((0..n).map(|i| ChatMessage { role: if i % 2 == 0 { Role::User } else { Role::Assistant }, content: "a".repeat(len) }).collect());
        let mut r = base();
        r.messages = msg(200, 10);
        assert!(ok("q", &r));
        r.messages = msg(201, 10);
        assert!(!ok("q", &r));
        r.messages = msg(1, 20_000);
        assert!(ok("q", &r));
        r.messages = msg(1, 20_001);
        assert!(!ok("q", &r));
        // Từng giới hạn đều qua nhưng tổng vượt dòng tối đa của lõi.
        // (chữ tiếng Việt 3 byte UTF-8: 200 × 20000 ký tự là khoảng 12 MB).
        r.messages = Some((0..200).map(|_| ChatMessage { role: Role::User, content: "ữ".repeat(20_000) }).collect());
        assert!(line_of("q", &r).unwrap_err().contains("quá lớn"));
        // Thư mục lạ: lỗi của bộ kiểm out_dir được trả nguyên.
        assert_eq!(prepare_ask("q", &base(), |_| Err("lạ".into())).unwrap_err(), "lạ");
    }

    #[test]
    fn limits_are_checked_before_touching_the_disk() {
        let mut r = base();
        r.selection = Some("x".repeat(20_001));
        let mut called = false;
        assert!(prepare_ask("q", &r, |_| {
            called = true;
            Ok(out())
        })
        .is_err());
        assert!(!called);
    }

    #[test]
    fn crash_window_and_backoff() {
        assert_eq!(restart_delay(1), Some(Duration::from_millis(500)));
        assert_eq!(restart_delay(2), Some(Duration::from_secs(1)));
        assert_eq!(restart_delay(3), Some(Duration::from_secs(2)));
        assert_eq!(restart_delay(4), None);
        let t0 = Instant::now();
        let mut w = CrashWindow::default();
        assert_eq!(w.record(t0), 1);
        assert_eq!(w.record(t0 + Duration::from_secs(10)), 2);
        assert_eq!(w.record(t0 + Duration::from_secs(20)), 3);
        // Lần đầu đã quá 1 phút: bị quên.
        assert_eq!(w.record(t0 + Duration::from_secs(61)), 3);
        assert_eq!(w.record(t0 + Duration::from_secs(62)), 4);
        w.clear();
        assert_eq!(w.record(t0 + Duration::from_secs(63)), 1);
    }

    fn fake_core(cwd: Option<&str>) -> CoreInfo {
        CoreInfo {
            command: CoreCommand { source: CoreSource::Repo, program: "/usr/bin/uv".into(), prefix: vec!["run".into(), "pdf-translate".into()], cwd: cwd.map(PathBuf::from), display: "uv".into() },
            version: "test".into(),
            skipped: vec![],
        }
    }

    #[test]
    fn command_uses_env_file_scrubbed_env_and_piped_stdin() {
        let cmd = build_assist_command(&fake_core(Some("/repo")), Some("/Users/a/khóa của tôi.settings"));
        let args: Vec<String> = cmd.as_std().get_args().map(|a| a.to_string_lossy().into_owned()).collect();
        assert_eq!(args, ["run", "pdf-translate", "assist", "--stdio", "--env-file", "/Users/a/khóa của tôi.settings"]);
        assert_eq!(cmd.as_std().get_current_dir(), Some(Path::new("/repo")));
        let removed: Vec<OsString> = cmd.as_std().get_envs().filter(|(_, v)| v.is_none()).map(|(k, _)| k.to_os_string()).collect();
        for (name, _) in std::env::vars_os() {
            assert_eq!(removed.contains(&name), translate::is_scrubbed_var(&name), "{name:?}");
        }
        for env in [None, Some("")] {
            let cmd = build_assist_command(&fake_core(None), env);
            assert_eq!(cmd.as_std().get_args().last().unwrap(), NO_ENV_FILE);
            assert_eq!(cmd.as_std().get_current_dir(), Some(Path::new("/")));
        }
    }

    /// Sink ghi lại, cho test với tiến trình giả.
    #[derive(Default)]
    struct Recorder(StdMutex<Vec<Value>>, StdMutex<Vec<StateMsg>>);
    impl Sink for Recorder {
        fn event(&self, payload: Value) {
            self.0.lock().unwrap().push(payload);
        }
        fn state(&self, state: StateMsg) {
            self.1.lock().unwrap().push(state);
        }
    }

    #[tokio::test]
    async fn duplicate_and_too_many_ids_are_refused_without_a_process() {
        let rec = Arc::new(Recorder::default());
        let host = AssistHost::new(rec.clone());
        {
            let mut inner = host.0.inner.lock().await;
            inner.pending.insert("q1".into());
        }
        assert!(host.ask("q1", "{}".into()).await.unwrap_err().contains("đang được dùng"));
        {
            let mut inner = host.0.inner.lock().await;
            for i in 0..MAX_PENDING {
                inner.pending.insert(format!("x{i}"));
            }
        }
        assert!(host.ask("q2", "{}".into()).await.unwrap_err().contains("cùng lúc"));
        // Huỷ một id không chờ: không làm gì, không lỗi.
        assert!(host.cancel("khong-co").await.is_ok());
        assert!(host.cancel("").await.is_err());
    }

    #[tokio::test]
    async fn failed_state_refuses_until_configure_or_a_minute() {
        let rec = Arc::new(Recorder::default());
        let host = AssistHost::new(rec.clone());
        host.0.inner.lock().await.failed = Some((Instant::now(), "đã hỏng".into()));
        assert_eq!(host.ask("q", "{}".into()).await.unwrap_err(), "đã hỏng");
        // Cấu hình giống hệt vẫn gỡ trạng thái failed.
        host.configure(AssistConfig::default()).await.unwrap();
        assert!(host.0.inner.lock().await.failed.is_none());
        assert_eq!(rec.1.lock().unwrap().last().unwrap().status, Status::Stopped);
        // File env không còn: từ chối cấu hình.
        assert!(host.configure(AssistConfig { env_file: Some("/khong/co.settings".into()), core_path: None }).await.unwrap_err().contains("không còn tồn tại"));
    }

    /// Lõi giả khởi động chậm: ngủ `delay` giây rồi mới báo `ready`, sau đó đọc stdin tới khi đóng.
    #[cfg(unix)]
    fn slow_core(name: &str, delay: &str) -> CoreInfo {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("pdf-translate-assist-slow-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let script = dir.join("core.sh");
        std::fs::write(&script, format!("#!/bin/sh\nsleep {delay}\necho '{{\"type\":\"ready\",\"version\":\"gia\"}}'\nexec cat >/dev/null\n")).unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        CoreInfo {
            command: CoreCommand { source: CoreSource::Custom, program: script, prefix: vec![], cwd: None, display: "lõi giả chậm".into() },
            version: "gia".into(),
            skipped: vec![],
        }
    }

    #[cfg(unix)]
    async fn host_with_core(core: CoreInfo) -> (AssistHost, Arc<Recorder>) {
        let rec = Arc::new(Recorder::default());
        let host = AssistHost::new(rec.clone());
        host.0.inner.lock().await.core = Some((None, core));
        (host, rec)
    }

    /// Trong lúc lõi chưa `ready`, khóa chung không bị giữ: dừng và cấu hình trả lời ngay, câu hỏi thứ hai cùng chờ
    /// một lần khởi động (không spawn tiến trình thứ hai).
    #[tokio::test(flavor = "multi_thread")]
    #[cfg(unix)]
    async fn slow_start_does_not_block_cancel_or_a_second_question() {
        let (host, rec) = host_with_core(slow_core("cancel", "1.5")).await;
        let a = tokio::spawn({
            let host = host.clone();
            async move { host.ask("a", "{}".into()).await }
        });
        tokio::time::sleep(Duration::from_millis(300)).await;
        let b = tokio::spawn({
            let host = host.clone();
            async move { host.ask("b", "{}".into()).await }
        });
        tokio::time::sleep(Duration::from_millis(200)).await;
        assert!(!a.is_finished() && !b.is_finished(), "lõi chưa sẵn sàng thì câu hỏi còn chờ");
        assert_eq!(host.pids().len(), 1, "hai câu hỏi dùng chung một lần khởi động");
        // Id đang chờ vẫn bị coi là đang dùng.
        assert!(host.ask("a", "{}".into()).await.unwrap_err().contains("đang được dùng"));

        let t = Instant::now();
        host.cancel("b").await.unwrap();
        host.cancel("khong-co").await.unwrap();
        // Cấu hình giống hệt cũng không phải chờ.
        host.configure(AssistConfig::default()).await.unwrap();
        assert!(t.elapsed() < Duration::from_millis(200), "dừng/cấu hình bị kẹt {:?}", t.elapsed());
        assert!(rec.0.lock().unwrap().iter().any(|e| e["id"] == "b" && e["type"] == "cancelled"));

        assert_eq!(a.await.unwrap(), Ok(()));
        assert_eq!(b.await.unwrap(), Ok(()), "câu đã dừng lúc chờ: không lỗi, không gửi");
        {
            let inner = host.0.inner.lock().await;
            assert!(inner.proc.is_some() && inner.starting.is_none());
            assert_eq!(inner.pending, HashSet::from(["a".to_string()]), "chỉ câu chưa dừng được gửi cho lõi");
            assert!(inner.waiting.is_empty() && inner.cancelled_waiting.is_empty());
        }
        assert!(rec.1.lock().unwrap().iter().any(|s| s.status == Status::Ready));
        let pid = host.current_pid().await.unwrap();
        host.shutdown();
        for _ in 0..50 {
            if !proc_tree::alive(pid) {
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        assert!(!proc_tree::alive(pid));
    }

    /// Đổi cấu hình giữa lúc lõi đang khởi động: trả lời ngay, tiến trình đang chờ bị giết, câu hỏi đang chờ nhận lỗi
    /// ngay (không chờ hết thời gian khởi động).
    #[tokio::test(flavor = "multi_thread")]
    #[cfg(unix)]
    async fn configure_during_a_slow_start_aborts_it_at_once() {
        let (host, rec) = host_with_core(slow_core("configure", "30")).await;
        let a = tokio::spawn({
            let host = host.clone();
            async move { host.ask("a", "{}".into()).await }
        });
        tokio::time::sleep(Duration::from_millis(500)).await;
        let pids = host.pids();
        assert_eq!(pids.len(), 1);
        let t = Instant::now();
        host.configure(AssistConfig { env_file: None, core_path: Some("/lõi/khác".into()) }).await.unwrap();
        assert!(t.elapsed() < Duration::from_millis(200), "cấu hình bị kẹt {:?}", t.elapsed());
        let err = tokio::time::timeout(Duration::from_secs(5), a).await.expect("câu hỏi phải được trả lời ngay").unwrap().unwrap_err();
        assert!(err.contains("Cấu hình"), "{err}");
        for _ in 0..50 {
            if !proc_tree::alive(pids[0]) {
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        assert!(!proc_tree::alive(pids[0]), "tiến trình đang khởi động phải bị giết");
        let inner = host.0.inner.lock().await;
        assert!(inner.proc.is_none() && inner.starting.is_none() && inner.waiting.is_empty());
        assert!(inner.core.is_none(), "lõi của cấu hình trước không được ghi lại cho cấu hình mới");
        assert_eq!(rec.1.lock().unwrap().last().unwrap().status, Status::Stopped);
    }
}
