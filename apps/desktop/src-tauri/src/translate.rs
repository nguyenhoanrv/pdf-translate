//! Chạy lõi `pdf-translate translate --progress-json` như một tiến trình con và chuyển sự kiện cho giao diện.
//!
//! Hợp đồng (xem README gốc, mục `--progress-json`): mỗi dòng stdout là một JSON; stderr là log người đọc.
//! Mỗi lần dịch (hoặc dựng lại) là một job có `job_id` do giao diện đặt (hàng đợi của app nằm ở webview). Mọi sự kiện
//! Tauri đều mang `job_id`, để sự kiện đến muộn của job cũ không bị nhận nhầm cho job sau:
//!   `translate://event`   payload `{ job_id, event }`, `event` là nguyên sự kiện JSONL của lõi
//!   `translate://stderr`  payload `{ job_id, line }`, một dòng log
//!   `translate://exit`    payload `{ job_id, code, cancelled }` khi tiến trình đã kết thúc và dọn xong
//! Mỗi lúc chỉ một lõi dịch chạy (`JobState` giữ một ô): job thứ hai bị từ chối tới khi job trước thoát hẳn.
//! Tiến trình chạy trong process group riêng để hủy dọn được cả cây con (BabelDOC, ocrmypdf).
//!
//! Cấu hình của lõi chỉ đến từ file env người dùng chọn trong Cài đặt và các cờ của app: môi trường của tiến trình con
//! được dọn (`scrub_core_env`) và `--env-file` luôn được truyền (`/dev/null` khi chưa chọn), để một file `.env` ở thư mục
//! làm việc hay cạnh PDF, hoặc một biến key/base URL trong môi trường của app, không đổi được nơi gửi key hay model.

use crate::core_locator::{self, CoreInfo};
use crate::proc_tree;
use crate::sidecar_files::{self, KnownDirs};
use serde::Deserialize;
use serde_json::json;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};
use tokio::process::{ChildStdin, Command};

const GRACE_BEFORE_KILL: Duration = Duration::from_secs(5);

pub const EVENT_CHANNEL: &str = "translate://event";
pub const STDERR_CHANNEL: &str = "translate://stderr";
pub const EXIT_CHANNEL: &str = "translate://exit";

/// Ô job duy nhất: mỗi lúc chỉ một lõi dịch chạy. `Arc` để tác vụ nền của job (đọc pipe, chờ thoát) giữ được nó.
#[derive(Default, Clone)]
pub struct JobState(Arc<Mutex<Option<Job>>>);

struct Job {
    job_id: String,
    /// `None` khi đang tìm lõi, chưa có tiến trình.
    pid: Option<i32>,
    /// Windows: stdin của lõi (chạy với `--cancel-on-stdin-eof`); đóng nó là xin lõi dừng êm. Unix: None (xin dừng bằng SIGTERM).
    cancel_pipe: Option<ChildStdin>,
    cancelled: bool,
}

impl JobState {
    /// Giữ ô cho `job_id`; lỗi nếu đang có job khác (kể cả job đang tìm lõi).
    fn claim(&self, job_id: &str) -> Result<(), String> {
        let mut guard = self.0.lock().unwrap();
        if guard.is_some() {
            return Err("Đang có một lần dịch chạy. Hãy chờ hoặc dừng lần đó trước.".into());
        }
        *guard = Some(Job { job_id: job_id.to_string(), pid: None, cancel_pipe: None, cancelled: false });
        Ok(())
    }

    /// Trả ô nếu nó vẫn thuộc `job_id`; cho biết job đó đã bị yêu cầu dừng chưa.
    fn release(&self, job_id: &str) -> bool {
        let mut guard = self.0.lock().unwrap();
        match guard.as_ref() {
            Some(job) if job.job_id == job_id => {
                let cancelled = job.cancelled;
                *guard = None;
                cancelled
            }
            _ => false,
        }
    }

    fn cancelled(&self, job_id: &str) -> bool {
        self.0.lock().unwrap().as_ref().is_some_and(|j| j.job_id == job_id && j.cancelled)
    }

    /// Ghi pid (và ống xin dừng) của job vừa spawn; trả về job đã bị yêu cầu dừng trong lúc chưa có pid không. Khi đó ống bị đóng
    /// ngay (không giữ lại).
    fn set_pid(&self, job_id: &str, pid: Option<i32>, cancel_pipe: Option<ChildStdin>) -> bool {
        match self.0.lock().unwrap().as_mut() {
            Some(job) if job.job_id == job_id => {
                job.pid = pid;
                if !job.cancelled {
                    job.cancel_pipe = cancel_pipe;
                }
                job.cancelled
            }
            _ => false,
        }
    }

    /// Đánh dấu dừng job `job_id` (job khác hoặc không có job: không làm gì) và gửi tín hiệu nếu đã có tiến trình.
    pub fn cancel(&self, job_id: &str) -> bool {
        let pid = {
            let mut guard = self.0.lock().unwrap();
            let Some(job) = guard.as_mut().filter(|j| j.job_id == job_id) else {
                return false;
            };
            job.cancelled = true;
            job.cancel_pipe = None; // đóng stdin: Windows xin lõi dừng êm
            job.pid
        };
        if let Some(pid) = pid {
            schedule_stop(pid);
        }
        true
    }

    /// Job đang giữ ô (cho test).
    #[cfg(test)]
    pub fn current(&self) -> Option<String> {
        self.0.lock().unwrap().as_ref().map(|j| j.job_id.clone())
    }

    fn pid(&self) -> Option<i32> {
        self.0.lock().unwrap().as_ref().and_then(|j| j.pid)
    }
}

/// Nơi nhận sự kiện của job: `AppHandle` trong app, bộ thu trong test tích hợp.
pub trait EventSink: Clone + Send + Sync + 'static {
    fn send(&self, channel: &'static str, payload: serde_json::Value);
}

impl EventSink for AppHandle {
    fn send(&self, channel: &'static str, payload: serde_json::Value) {
        let _ = self.emit(channel, payload);
    }
}

const MAX_JOB_ID_LEN: usize = 100;

/// `job_id` đến từ webview: chữ, số, `-`, `_`, không rỗng, tối đa 100 ký tự.
pub fn validate_job_id(job_id: &str) -> Result<(), String> {
    let ok = !job_id.is_empty() && job_id.len() <= MAX_JOB_ID_LEN && job_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if ok { Ok(()) } else { Err(format!("Mã job \"{job_id}\" không hợp lệ.")) }
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslateOptions {
    pub env_file: Option<String>,
    /// Model LiteLLM dùng cho cả dịch lẫn soát; rỗng thì lõi lấy `PDF_TRANSLATE_MODEL` trong file env.
    #[serde(default)]
    pub model: Option<String>,
    pub pages: Option<String>,
    #[serde(default)]
    pub no_review: bool,
    #[serde(default)]
    pub ignore_cache: bool,
    pub out: Option<String>,
    /// Đường dẫn lõi do người dùng đặt (lưu trong store).
    pub core_path: Option<String>,
    /// Dựng lại bản dịch đã có (`--rebuild`): lõi dùng lại `--pages` của lần trước và tự bỏ cache của BabelDOC, nên
    /// `pages` và `ignore_cache` bị bỏ qua.
    #[serde(default)]
    pub rebuild: bool,
    /// Dịch thêm (`--append`): `pages` là các trang cần dịch thêm (bắt buộc, không rỗng, không bị lọc bỏ) và `out` là thư mục
    /// bản dịch đã có; không đi cùng `rebuild`. `ignore_cache` bị bỏ qua (dịch thêm không dùng cache của BabelDOC).
    #[serde(default)]
    pub append: bool,
    /// Ngôn ngữ nguồn người dùng chọn: `auto` (lõi tự nhận), `en` hoặc `ja`; thiếu là `auto`. Chỉ truyền cho lần dịch thường: dịch thêm và dựng
    /// lại để lõi dùng ngôn ngữ của bản dịch đã có (truyền cờ khác bản cũ là lỗi, và trang mới toàn chữ Latin không được đổi cuốn sách Nhật thành Anh).
    #[serde(default)]
    pub source_lang: Option<String>,
}
/// Ngôn ngữ nguồn lõi nhận qua `--source-lang`.
pub const SOURCE_LANGS: [&str; 3] = ["auto", "en", "ja"];

/// File env truyền cho lõi khi người dùng chưa chọn: rỗng, nên lõi không nạp `.env` nào ở thư mục làm việc.
#[cfg(unix)]
pub const NO_ENV_FILE: &str = "/dev/null";
#[cfg(windows)]
pub const NO_ENV_FILE: &str = "NUL";

/// Biến môi trường không được đi từ app sang lõi: key, base URL của nhà cung cấp, cấu hình riêng của pdf-translate
/// và LiteLLM. `*_BASE_URL` (OpenAI, Anthropic SDK) và `UV_ENV_FILE` (làm `uv run` nạp một file env khác) cũng đổi được
/// nơi gửi request nên bị xóa cùng lý do.
pub fn is_scrubbed_var(name: &OsStr) -> bool {
    let Some(name) = name.to_str() else {
        return false;
    };
    let upper = name.to_ascii_uppercase();
    upper.ends_with("_API_KEY")
        || upper.ends_with("_API_BASE")
        || upper.ends_with("_BASE_URL")
        || upper.starts_with("PDF_TRANSLATE_")
        || upper.starts_with("LITELLM_")
        || upper == "UV_ENV_FILE"
}

/// Xóa khỏi môi trường của tiến trình con mọi biến `is_scrubbed_var` đang có trong môi trường của app.
/// Dùng chung cho mọi lần spawn lõi (dịch, trợ lý).
pub fn scrub_core_env(cmd: &mut Command) {
    for (name, _) in std::env::vars_os() {
        if is_scrubbed_var(&name) {
            cmd.env_remove(&name);
        }
    }
}

const MAX_MODEL_LEN: usize = 200;

/// Model hợp lệ theo cú pháp LiteLLM (`nhà-cung-cấp/tên`), không khoảng trắng, không bắt đầu bằng `-` để không bị
/// argparse hiểu nhầm thành cờ. Trả về model đã cắt khoảng trắng, hoặc `None` nếu để trống.
pub fn normalize_model(model: Option<&str>) -> Result<Option<String>, String> {
    let Some(model) = model.map(str::trim).filter(|m| !m.is_empty()) else {
        return Ok(None);
    };
    let ok = model.len() <= MAX_MODEL_LEN
        && !model.starts_with('-')
        && model.chars().all(|ch| ch.is_ascii_alphanumeric() || "._:/@+-".contains(ch));
    if ok {
        Ok(Some(model.to_string()))
    } else {
        Err(format!("Tên model \"{model}\" không hợp lệ. Viết theo cú pháp LiteLLM, ví dụ openrouter/deepseek/deepseek-chat."))
    }
}

/// File env người dùng chọn (nếu có) phải còn trên đĩa. Dùng chung cho dịch và trợ lý.
pub fn validate_env_file(env_file: Option<&str>) -> Result<(), String> {
    if let Some(env) = env_file.filter(|s| !s.is_empty())
        && !Path::new(env).is_file() {
            return Err(format!("File cấu hình {env} không còn tồn tại. Hãy chọn lại file chứa key và model trong Cài đặt."));
        }
    Ok(())
}

/// Kiểm tham số đến từ webview trước khi spawn: model đúng cú pháp, file env (nếu chọn) còn tồn tại.
pub fn validate_options(options: &TranslateOptions) -> Result<(), String> {
    normalize_model(options.model.as_deref())?;
    validate_env_file(options.env_file.as_deref())?;
    if let Some(lang) = options.source_lang.as_deref() {
        if !SOURCE_LANGS.contains(&lang) {
            return Err(format!("Ngôn ngữ nguồn \"{lang}\" không hỗ trợ: chỉ nhận auto, en hoặc ja."));
        }
    }
    if options.append && options.rebuild {
        return Err("Không thể vừa dịch thêm vừa dựng lại trong cùng một lần chạy.".into());
    }
    match options.pages.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(pages) => validate_pages(pages)?,
        None if options.append => return Err("Dịch thêm cần chọn các trang cần dịch: hãy chọn chương hoặc nhập khoảng trang.".into()),
        None => {}
    }
    Ok(())
}

const MAX_PAGES_LEN: usize = 256;
const MAX_PAGE_DIGITS: usize = 6;

/// Cú pháp `--pages` của lõi: các mục cách nhau dấu phẩy, mỗi mục là `N`, `N-M`, `N-` hay `-M` với số tối đa 6 chữ số,
/// cả chuỗi tối đa 256 ký tự. Việc so với số trang của PDF do lõi làm. Chuỗi sai bị từ chối thay vì bị lọc: một chuỗi rỗng
/// đi tiếp xuống lõi sẽ thành "dịch cả cuốn".
pub fn validate_pages(pages: &str) -> Result<(), String> {
    let bad = || Err(format!("Khoảng trang \"{}\" chưa đúng. Hãy nhập số trang, khoảng trang hoặc nhiều mục cách nhau bằng dấu phẩy, ví dụ 1-3,7.", pages.chars().take(40).collect::<String>()));
    if pages.len() > MAX_PAGES_LEN {
        return bad();
    }
    let number = |t: &str| !t.is_empty() && t.len() <= MAX_PAGE_DIGITS && t.bytes().all(|b| b.is_ascii_digit());
    for part in pages.split(',') {
        let part = part.trim();
        let ok = match part.split_once('-') {
            None => number(part),
            Some((a, b)) => (a.is_empty() || number(a.trim())) && (b.is_empty() || number(b.trim())) && !(a.is_empty() && b.is_empty()),
        };
        if !ok {
            return bad();
        }
    }
    Ok(())
}

/// Phần chung của mọi lần spawn lõi (dịch, trợ lý): môi trường đã dọn, PATH mở rộng, Python không đệm và UTF-8,
/// stdout/stderr qua pipe, cây tiến trình riêng (`proc_tree`), bị giết khi handle bị drop. stdin do người gọi đặt.
pub fn prepare_core_child(cmd: &mut Command) {
    scrub_core_env(cmd);
    cmd.env("PATH", core_locator::extended_path())
        .env("PYTHONUNBUFFERED", "1")
        .env("PYTHONIOENCODING", "utf-8")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    proc_tree::configure(cmd);
}

/// Thư mục kết quả của một lần dịch, giống lõi: `--out` nếu có, không thì `<tên>-vi/` cạnh file gốc.
pub fn expected_out_dir(input: &str, out: Option<&str>) -> Option<PathBuf> {
    if let Some(out) = out.filter(|s| !s.is_empty()) {
        return Some(PathBuf::from(out));
    }
    let pdf = Path::new(input);
    Some(pdf.parent()?.join(format!("{}-vi", pdf.file_stem()?.to_string_lossy())))
}

/// Chuẩn bị tham số theo mảng, không ghép chuỗi shell, để đường dẫn có dấu tiếng Việt và khoảng trắng an toàn.
/// Gọi `validate_options` trước; model không hợp lệ ở đây bị bỏ qua thay vì truyền cho lõi.
pub fn build_command(core: &CoreInfo, input: &str, options: &TranslateOptions) -> Command {
    let c = &core.command;
    let mut cmd = Command::new(&c.program);
    cmd.args(&c.prefix).arg("translate").arg(input).arg("--progress-json");
    let env_file = options.env_file.as_deref().filter(|s| !s.is_empty()).unwrap_or(NO_ENV_FILE);
    cmd.arg("--env-file").arg(env_file);
    if let Ok(Some(model)) = normalize_model(options.model.as_deref()) {
        cmd.arg("--model").arg(model);
    }
    if options.rebuild {
        cmd.arg("--rebuild");
    } else {
        if let Some(pages) = options.pages.as_deref().filter(|s| !s.trim().is_empty()) {
            cmd.arg("--pages").arg(pages.trim());
        }
        if options.append {
            cmd.arg("--append");
        } else {
            if options.ignore_cache {
                cmd.arg("--ignore-cache");
            }
            // dịch thường: chọn tay mới truyền (auto là mặc định của lõi); dịch thêm và dựng lại dùng ngôn ngữ của bản đã có
            if let Some(lang) = options.source_lang.as_deref().filter(|l| *l != "auto" && SOURCE_LANGS.contains(l)) {
                cmd.arg("--source-lang").arg(lang);
            }
        }
    }
    if options.no_review {
        cmd.arg("--no-review");
    }
    if let Some(out) = options.out.as_deref().filter(|s| !s.is_empty()) {
        cmd.arg("--out").arg(out);
    }
    match &c.cwd {
        Some(cwd) => cmd.current_dir(cwd),
        // Cài đặt toàn cục: chạy cạnh file PDF (đường dẫn tương đối của lõi, nếu có, tính từ đó). Một `.env` ở đây không
        // được nạp vì `--env-file` luôn được truyền.
        None => match PathBuf::from(input).parent() {
            Some(dir) if dir.is_dir() => cmd.current_dir(dir),
            _ => &mut cmd,
        },
    };
    prepare_core_child(&mut cmd);
    if cfg!(windows) {
        // Không có SIGTERM: app xin dừng bằng cách đóng stdin (`JobState::cancel`).
        cmd.arg("--cancel-on-stdin-eof").stdin(Stdio::piped());
    } else {
        cmd.stdin(Stdio::null());
    }
    cmd
}

async fn forward_lines<R: AsyncRead + Unpin, S: EventSink>(sink: S, job_id: String, reader: R, is_stdout: bool) {
    // Đọc theo byte rồi giải mã mềm: một dòng không phải UTF-8 (đầu ra thô của ghostscript) không được làm đóng pipe,
    // vì khi đó lần ghi tiếp theo của lõi sẽ gặp BrokenPipe và hủy cả lần dịch.
    let mut reader = BufReader::new(reader);
    let mut buf = Vec::new();
    loop {
        buf.clear();
        match reader.read_until(b'\n', &mut buf).await {
            Ok(0) | Err(_) => break,
            Ok(_) => {}
        }
        let line = String::from_utf8_lossy(&buf).trim_end_matches(['\r', '\n']).to_string();
        if line.trim().is_empty() {
            continue;
        }
        // stdout chỉ nên có JSON; dòng lạ vẫn hiện trong khung log thay vì mất.
        match is_stdout.then(|| serde_json::from_str::<serde_json::Value>(&line).ok()).flatten() {
            Some(event) => sink.send(EVENT_CHANNEL, json!({ "job_id": job_id, "event": event })),
            None => sink.send(STDERR_CHANNEL, json!({ "job_id": job_id, "line": line })),
        }
    }
}

#[tauri::command]
pub async fn core_info(core_path: Option<String>) -> Result<CoreInfo, String> {
    tauri::async_runtime::spawn_blocking(move || core_locator::locate(core_path.as_deref().map(std::path::Path::new)))
        .await
        .map_err(|e| e.to_string())?
}

/// Lần dựng lại chỉ nhận thư mục bản dịch đã biết và đã dịch xong (`sidecar_files::check_out_dir`): webview không
/// chỉ được lõi ghi đè một thư mục tùy ý bằng `--rebuild --out`.
pub fn validate_rebuild(input: &str, options: &TranslateOptions, known: impl IntoIterator<Item = PathBuf>) -> Result<(), String> {
    if !options.rebuild {
        return Ok(());
    }
    let dir = expected_out_dir(input, options.out.as_deref()).ok_or("Không xác định được thư mục bản dịch để dựng lại.")?;
    sidecar_files::check_out_dir(&dir.to_string_lossy(), known).map(|_| ()).map_err(|e| format!("Không dựng lại được: {e}"))
}

/// Dịch thêm cũng chỉ nhận thư mục bản dịch đã biết và đã dịch xong: webview không chỉ được lõi ghép trang vào một thư mục tùy ý.
/// `pages` rỗng bị từ chối (không bị lọc bỏ: lõi sẽ hiểu là dịch cả cuốn).
pub fn validate_append(input: &str, options: &TranslateOptions, known: impl IntoIterator<Item = PathBuf>) -> Result<(), String> {
    if !options.append {
        return Ok(());
    }
    if options.pages.as_deref().map(str::trim).unwrap_or("").is_empty() {
        return Err("Dịch thêm cần chọn các trang cần dịch.".into());
    }
    let out = options.out.as_deref().filter(|s| !s.is_empty()).ok_or("Dịch thêm cần thư mục của bản dịch đã có.")?;
    let dir = expected_out_dir(input, Some(out)).ok_or("Không xác định được thư mục bản dịch để dịch thêm.")?;
    sidecar_files::check_out_dir(&dir.to_string_lossy(), known).map(|_| ()).map_err(|e| format!("Không dịch thêm được: {e}"))
}

/// Chạy một job: giữ ô job, tìm lõi (`locate`), spawn, rồi chuyển sự kiện cho `sink` ở nền cho tới khi lõi thoát hẳn
/// (sự kiện `exit` cuối cùng). Trả về khi đã spawn; lỗi (đang có job khác, không có lõi, đã bị hủy trước khi spawn) thì
/// ô được trả lại và không có sự kiện nào được gửi.
pub async fn run_job<S: EventSink>(
    jobs: JobState,
    sink: S,
    job_id: String,
    input: String,
    options: TranslateOptions,
    locate: impl FnOnce() -> Result<CoreInfo, String> + Send + 'static,
) -> Result<(), String> {
    jobs.claim(&job_id)?;
    let core = match tokio::task::spawn_blocking(locate).await {
        Ok(Ok(core)) => core,
        Ok(Err(e)) => {
            jobs.release(&job_id);
            return Err(e);
        }
        Err(e) => {
            jobs.release(&job_id);
            return Err(e.to_string());
        }
    };
    if jobs.cancelled(&job_id) {
        jobs.release(&job_id);
        return Err("Đã hủy".into());
    }
    let mut child = match build_command(&core, &input, &options).spawn() {
        Ok(child) => child,
        Err(e) => {
            jobs.release(&job_id);
            return Err(format!("Không chạy được lõi dịch ({}): {e}", core.command.display));
        }
    };
    let pid = proc_tree::adopt(&mut child);
    // Lệnh dừng đến sau lần kiểm tra trước nhưng trước khi có pid: gửi tín hiệu ngay bây giờ, nếu không nó bị mất.
    if let (true, Some(pid)) = (jobs.set_pid(&job_id, pid, child.stdin.take()), pid) {
        schedule_stop(pid);
    }
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    tokio::spawn(async move {
        let out_task = stdout.map(|s| tokio::spawn(forward_lines(sink.clone(), job_id.clone(), s, true)));
        let err_task = stderr.map(|s| tokio::spawn(forward_lines(sink.clone(), job_id.clone(), s, false)));
        let code = child.wait().await.ok().and_then(|s| s.code());
        if let Some(pid) = pid {
            proc_tree::sweep(pid).await;
        }
        for task in [out_task, err_task].into_iter().flatten() {
            let _ = task.await;
        }
        let cancelled = jobs.release(&job_id);
        sink.send(EXIT_CHANNEL, json!({ "job_id": job_id, "code": code, "cancelled": cancelled }));
    });
    Ok(())
}

#[tauri::command]
pub async fn start_translate(app: AppHandle, state: State<'_, JobState>, known: State<'_, KnownDirs>, job_id: String, input: String, options: TranslateOptions) -> Result<(), String> {
    validate_job_id(&job_id)?;
    validate_options(&options)?;
    if options.rebuild || options.append {
        let (app2, snapshot, input2, check) = (app.clone(), known.snapshot(), input.clone(), TranslateOptions { rebuild: options.rebuild, append: options.append, pages: options.pages.clone(), out: options.out.clone(), ..Default::default() });
        tauri::async_runtime::spawn_blocking(move || {
            let dirs: Vec<PathBuf> = snapshot.into_iter().chain(sidecar_files::recent_dirs(&app2)).collect();
            validate_rebuild(&input2, &check, dirs.clone())?;
            validate_append(&input2, &check, dirs)
        })
        .await
        .map_err(|e| e.to_string())??;
    }
    let core_path = options.core_path.clone();
    let locate = move || core_locator::locate(core_path.as_deref().map(Path::new));
    match expected_out_dir(&input, options.out.as_deref()) {
        Some(out_dir) => {
            let handle = app.clone();
            let remember: RememberFn = Arc::new(move |dir: &Path| handle.state::<KnownDirs>().remember(dir));
            run_job(state.inner().clone(), RememberWhenOk { sink: app, out_dir, remember }, job_id, input, options, locate).await
        }
        None => run_job(state.inner().clone(), app, job_id, input, options, locate).await,
    }
}

type RememberFn = Arc<dyn Fn(&Path) + Send + Sync>;

/// Bọc nơi nhận sự kiện của một job: chỉ khi lõi báo xong (`done`, hoặc lúc thoát) VÀ `result.json` của thư mục kết
/// quả báo `ok` thì thư mục đó mới thành "đã biết". Thư mục `--out` tùy ý của một lần dịch hỏng hay bị hủy không
/// thành nơi các lệnh file cạnh bản dịch ghi được. `done` được xử lý trước khi chuyển tiếp, để giao diện mở các file cạnh
/// bản dịch ngay khi nhận nó.
#[derive(Clone)]
struct RememberWhenOk<S> {
    sink: S,
    out_dir: PathBuf,
    remember: RememberFn,
}

fn is_finish(channel: &str, payload: &serde_json::Value) -> bool {
    channel == EXIT_CHANNEL || (channel == EVENT_CHANNEL && payload["event"]["type"] == "done")
}

impl<S: EventSink> EventSink for RememberWhenOk<S> {
    fn send(&self, channel: &'static str, payload: serde_json::Value) {
        if is_finish(channel, &payload) && sidecar_files::result_ok(&self.out_dir) {
            (self.remember)(&self.out_dir);
        }
        self.sink.send(channel, payload);
    }
}

/// Dừng job `job_id`. Job khác đang chạy (hàng đợi đã sang file sau) không bị đụng tới.
#[tauri::command]
pub fn cancel_translate(state: State<'_, JobState>, job_id: String) -> Result<(), String> {
    validate_job_id(&job_id)?;
    state.cancel(&job_id);
    Ok(())
}

/// Xin lõi dừng êm (Unix SIGTERM cho cả group; Windows ống stdin đã được đóng trước đó); không thoát trong 5 giây thì buộc dừng.
fn schedule_stop(pid: i32) {
    proc_tree::request_stop(pid, GRACE_BEFORE_KILL);
}

/// Gọi khi app thoát: không để lại tiến trình dịch mồ côi (hàng đợi không được giữ lại sau khi tắt app).
pub fn shutdown(jobs: &JobState) {
    if let Some(pid) = jobs.pid() {
        proc_tree::kill(pid);
    }
}

/// Bộ thu sự kiện cho test (đơn vị và tích hợp): giữ mọi sự kiện theo thứ tự, chờ được sự kiện `exit` của một job.
#[cfg(test)]
pub(crate) mod test_sink {
    use super::EventSink;
    #[cfg(unix)]
    use super::EXIT_CHANNEL;
    use std::sync::{Arc, Mutex};
    #[cfg(unix)]
    use std::time::Duration;

    pub(crate) type Sent = (&'static str, serde_json::Value);

    #[derive(Clone, Default)]
    pub(crate) struct Collect(Arc<Mutex<Vec<Sent>>>);

    impl EventSink for Collect {
        fn send(&self, channel: &'static str, payload: serde_json::Value) {
            self.0.lock().unwrap().push((channel, payload));
        }
    }

    impl Collect {
        pub(crate) fn all(&self) -> Vec<Sent> {
            self.0.lock().unwrap().clone()
        }

        /// Chờ tối đa 10 phút tới khi có sự kiện thỏa `pred`; trả về sự kiện đó.
        #[cfg(unix)]
        pub(crate) async fn wait_for(&self, pred: impl Fn(&Sent) -> bool) -> serde_json::Value {
            for _ in 0..6000 {
                if let Some((_, p)) = self.all().iter().find(|e| pred(e)) {
                    return p.clone();
                }
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
            panic!("hết giờ chờ sự kiện");
        }

        #[cfg(unix)]
        pub(crate) async fn wait_exit(&self, job_id: &str) -> serde_json::Value {
            self.wait_for(|(c, p)| *c == EXIT_CHANNEL && p["job_id"] == job_id).await
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core_locator::{CoreCommand, CoreSource};
    use std::ffi::OsString;

    fn fake_core() -> CoreInfo {
        CoreInfo {
            command: CoreCommand { source: CoreSource::Installed, program: "/bin/echo".into(), prefix: vec![], cwd: None, display: "echo".into() },
            version: "test".into(),
            skipped: vec![],
        }
    }

    fn args_of(cmd: &Command) -> Vec<String> {
        cmd.as_std().get_args().map(|a| a.to_string_lossy().into_owned()).collect()
    }

    fn value_after(args: &[String], flag: &str) -> Option<String> {
        args.iter().position(|a| a == flag).and_then(|i| args.get(i + 1).cloned())
    }

    #[test]
    fn scrubbed_var_patterns() {
        for name in ["OPENROUTER_API_KEY", "openai_api_key", "PDF2ZH_OPENAI_COMPATIBLE_API_KEY", "OPENAI_API_BASE", "OPENROUTER_API_BASE", "OPENAI_BASE_URL", "ANTHROPIC_BASE_URL", "PDF_TRANSLATE_MODEL", "PDF_TRANSLATE_API_BASE", "LITELLM_MODE", "LITELLM_LOG", "UV_ENV_FILE"] {
            assert!(is_scrubbed_var(OsStr::new(name)), "{name} phải bị xóa");
        }
        for name in ["PATH", "HOME", "LANG", "TMPDIR", "UV_CACHE_DIR", "PYTHONPATH", "API_KEY_HINT", "MY_PDF_TRANSLATE"] {
            assert!(!is_scrubbed_var(OsStr::new(name)), "{name} phải được giữ");
        }
    }

    #[test]
    fn every_scrubbed_parent_var_is_removed_from_child_env() {
        let cmd = build_command(&fake_core(), "/tmp/a b/tài liệu.pdf", &TranslateOptions::default());
        let removed: Vec<OsString> = cmd.as_std().get_envs().filter(|(_, v)| v.is_none()).map(|(k, _)| k.to_os_string()).collect();
        for (name, _) in std::env::vars_os() {
            assert_eq!(removed.contains(&name), is_scrubbed_var(&name), "{name:?}");
        }
        // PATH vẫn được đặt (mở rộng), không bị xóa.
        assert!(cmd.as_std().get_envs().any(|(k, v)| k == "PATH" && v.is_some()));
    }

    #[test]
    fn env_file_is_always_passed() {
        let none = args_of(&build_command(&fake_core(), "/x.pdf", &TranslateOptions::default()));
        assert_eq!(value_after(&none, "--env-file").as_deref(), Some(NO_ENV_FILE));
        let empty = TranslateOptions { env_file: Some(String::new()), ..Default::default() };
        assert_eq!(value_after(&args_of(&build_command(&fake_core(), "/x.pdf", &empty)), "--env-file").as_deref(), Some(NO_ENV_FILE));
        let chosen = TranslateOptions { env_file: Some("/Users/a/khóa của tôi.settings".into()), ..Default::default() };
        let args = args_of(&build_command(&fake_core(), "/x.pdf", &chosen));
        assert_eq!(value_after(&args, "--env-file").as_deref(), Some("/Users/a/khóa của tôi.settings"));
        assert_eq!(args.iter().filter(|a| *a == "--env-file").count(), 1);
    }

    #[test]
    fn model_is_passed_trimmed_and_omitted_when_empty_or_invalid() {
        let with = TranslateOptions { model: Some("  anthropic/claude-sonnet-4-5 ".into()), ..Default::default() };
        assert_eq!(value_after(&args_of(&build_command(&fake_core(), "/x.pdf", &with)), "--model").as_deref(), Some("anthropic/claude-sonnet-4-5"));
        for model in [None, Some(""), Some("   "), Some("--api-base"), Some("a b")] {
            let o = TranslateOptions { model: model.map(String::from), ..Default::default() };
            assert!(!args_of(&build_command(&fake_core(), "/x.pdf", &o)).contains(&"--model".to_string()), "{model:?}");
        }
    }

    #[test]
    fn other_flags_follow_options() {
        let o = TranslateOptions { pages: Some(" 1-2 ".into()), no_review: true, ignore_cache: true, out: Some("/o".into()), ..Default::default() };
        let args = args_of(&build_command(&fake_core(), "/x.pdf", &o));
        assert_eq!(&args[..3], ["translate", "/x.pdf", "--progress-json"]);
        assert_eq!(value_after(&args, "--pages").as_deref(), Some("1-2"));
        assert!(args.contains(&"--no-review".into()) && args.contains(&"--ignore-cache".into()));
        assert!(!args.contains(&"--rebuild".into()));
        assert_eq!(value_after(&args, "--out").as_deref(), Some("/o"));
    }

    #[test]
    fn rebuild_passes_rebuild_without_pages_or_ignore_cache() {
        let o = TranslateOptions { rebuild: true, pages: Some("1-2".into()), ignore_cache: true, no_review: true, out: Some("/a/x-vi".into()), model: Some("openai/stub".into()), ..Default::default() };
        let args = args_of(&build_command(&fake_core(), "/a/x.pdf", &o));
        assert!(args.contains(&"--rebuild".into()));
        assert!(!args.contains(&"--pages".into()), "lõi dùng lại --pages của lần trước");
        assert!(!args.contains(&"--ignore-cache".into()), "--rebuild tự bỏ cache của BabelDOC");
        assert!(args.contains(&"--no-review".into()));
        assert_eq!(value_after(&args, "--out").as_deref(), Some("/a/x-vi"));
        assert_eq!(value_after(&args, "--model").as_deref(), Some("openai/stub"));
        assert_eq!(value_after(&args, "--env-file").as_deref(), Some(NO_ENV_FILE));
        let o: TranslateOptions = serde_json::from_str(r#"{"envFile":null,"rebuild":true}"#).unwrap();
        assert!(o.rebuild);
        let o: TranslateOptions = serde_json::from_str(r#"{"envFile":null}"#).unwrap();
        assert!(!o.rebuild, "payload cũ không có rebuild");
    }

    #[test]
    fn job_ids_from_the_webview_are_validated() {
        for ok in ["j1", "job_abc-123", &"a".repeat(100)] {
            assert!(validate_job_id(ok).is_ok(), "{ok}");
        }
        for bad in ["", "a b", "x/y", "j\n", "đ", &"a".repeat(101), "--rebuild"] {
            if bad == "--rebuild" {
                assert!(validate_job_id(bad).is_ok(), "dấu gạch được phép; job_id không bao giờ là tham số dòng lệnh");
                continue;
            }
            assert!(validate_job_id(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn job_slot_belongs_to_one_job_at_a_time() {
        let jobs = JobState::default();
        jobs.claim("a").unwrap();
        assert!(jobs.claim("b").unwrap_err().contains("Đang có một lần dịch chạy"));
        assert_eq!(jobs.current().as_deref(), Some("a"));
        // Hủy hay trả ô bằng mã job khác không đụng tới job đang chạy.
        assert!(!jobs.cancel("b"));
        assert!(!jobs.release("b"));
        assert_eq!(jobs.current().as_deref(), Some("a"));
        assert!(!jobs.cancelled("a"));
        assert!(jobs.cancel("a"));
        assert!(jobs.cancelled("a") && !jobs.cancelled("b"));
        assert!(jobs.release("a"), "trả ô báo job đã bị dừng");
        assert_eq!(jobs.current(), None);
        jobs.claim("b").unwrap();
        assert!(!jobs.release("b"));
    }

    #[test]
    fn append_passes_append_pages_and_out_without_ignore_cache() {
        let o = TranslateOptions { append: true, pages: Some(" 21-42,50 ".into()), ignore_cache: true, no_review: true, out: Some("/a/x-vi".into()), model: Some("openai/stub".into()), ..Default::default() };
        let args = args_of(&build_command(&fake_core(), "/x.pdf", &o));
        assert!(args.contains(&"--append".into()));
        assert_eq!(value_after(&args, "--pages").as_deref(), Some("21-42,50"));
        assert_eq!(value_after(&args, "--out").as_deref(), Some("/a/x-vi"));
        assert!(!args.contains(&"--ignore-cache".into()), "dịch thêm không dùng --ignore-cache");
        assert!(!args.contains(&"--rebuild".into()));
        let plain = args_of(&build_command(&fake_core(), "/x.pdf", &TranslateOptions::default()));
        assert!(!plain.contains(&"--append".into()), "dịch thường không có --append");
    }

    #[test]
    fn source_lang_is_passed_only_for_plain_translations() {
        let ja = TranslateOptions { source_lang: Some("ja".into()), ..Default::default() };
        assert_eq!(value_after(&args_of(&build_command(&fake_core(), "/x.pdf", &ja)), "--source-lang").as_deref(), Some("ja"));
        let en = TranslateOptions { source_lang: Some("en".into()), ignore_cache: true, ..Default::default() };
        let args = args_of(&build_command(&fake_core(), "/x.pdf", &en));
        assert_eq!(value_after(&args, "--source-lang").as_deref(), Some("en"));
        assert!(args.contains(&"--ignore-cache".into()), "--source-lang không làm mất --ignore-cache");
        for source_lang in [None, Some("auto".to_string())] {
            let o = TranslateOptions { source_lang, ..Default::default() };
            assert!(!args_of(&build_command(&fake_core(), "/x.pdf", &o)).contains(&"--source-lang".into()), "auto để lõi tự nhận");
        }
        let append = TranslateOptions { append: true, pages: Some("3-4".into()), source_lang: Some("ja".into()), ..Default::default() };
        assert!(!args_of(&build_command(&fake_core(), "/x.pdf", &append)).contains(&"--source-lang".into()), "dịch thêm dùng ngôn ngữ của bản đã có");
        let rebuild = TranslateOptions { rebuild: true, source_lang: Some("ja".into()), ..Default::default() };
        assert!(!args_of(&build_command(&fake_core(), "/x.pdf", &rebuild)).contains(&"--source-lang".into()), "dựng lại dùng ngôn ngữ của bản đã có");
    }

    #[test]
    fn validate_options_rejects_unknown_source_lang() {
        for ok in [None, Some("auto"), Some("en"), Some("ja")] {
            let o = TranslateOptions { source_lang: ok.map(String::from), ..Default::default() };
            assert!(validate_options(&o).is_ok(), "{ok:?}");
        }
        for bad in ["fr", "", "JA", "--ocr-lang", "ja "] {
            let o = TranslateOptions { source_lang: Some(bad.into()), ..Default::default() };
            assert!(validate_options(&o).unwrap_err().contains("Ngôn ngữ nguồn"), "{bad:?}");
        }
        let o: TranslateOptions = serde_json::from_str(r#"{"envFile":null,"sourceLang":"ja"}"#).unwrap();
        assert_eq!(o.source_lang.as_deref(), Some("ja"));
        let o: TranslateOptions = serde_json::from_str(r#"{"envFile":null}"#).unwrap();
        assert_eq!(o.source_lang, None, "payload cũ không có sourceLang");
    }

    #[test]
    fn append_payload_defaults_to_false() {
        let o: TranslateOptions = serde_json::from_str(r#"{"envFile":null}"#).unwrap();
        assert!(!o.append, "payload cũ không có append");
        let o: TranslateOptions = serde_json::from_str(r#"{"envFile":null,"append":true,"pages":"1-2"}"#).unwrap();
        assert!(o.append);
    }

    #[test]
    fn append_is_refused_with_rebuild_or_without_pages() {
        let ok = TranslateOptions { append: true, pages: Some("3-4".into()), out: Some("/a".into()), ..Default::default() };
        assert!(validate_options(&ok).is_ok());
        let both = TranslateOptions { rebuild: true, ..TranslateOptions { append: true, pages: Some("3".into()), ..Default::default() } };
        assert!(validate_options(&both).unwrap_err().contains("vừa dịch thêm vừa dựng lại"));
        for pages in [None, Some(""), Some("   ")] {
            let o = TranslateOptions { append: true, pages: pages.map(String::from), out: Some("/a".into()), ..Default::default() };
            assert!(validate_options(&o).unwrap_err().contains("chọn"), "{pages:?}");
            assert!(validate_append("/x.pdf", &o, Vec::<PathBuf>::new()).is_err(), "{pages:?}");
        }
    }

    #[test]
    fn append_needs_a_known_finished_translation_dir() {
        let root = std::env::temp_dir().join(format!("pdf-translate-append-check-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let out = root.join("sách-vi");
        std::fs::create_dir_all(&out).unwrap();
        let input = root.join("sách.pdf").display().to_string();
        let append = TranslateOptions { append: true, pages: Some("3-4".into()), out: Some(out.display().to_string()), ..Default::default() };
        assert!(validate_append(&input, &append, [out.clone()]).is_err(), "chưa có result.json");
        std::fs::write(out.join("result.json"), r#"{"status":"ok","outputs":[]}"#).unwrap();
        assert!(validate_append(&input, &append, Vec::<PathBuf>::new()).unwrap_err().contains("Không dịch thêm được"), "thư mục lạ");
        assert!(validate_append(&input, &append, [out.clone()]).is_ok());
        let no_out = TranslateOptions { out: None, ..TranslateOptions { append: true, pages: Some("3".into()), ..Default::default() } };
        assert!(validate_append(&input, &no_out, [out.clone()]).is_err(), "thiếu --out");
        let strange = TranslateOptions { out: Some("/etc".into()), ..TranslateOptions { append: true, pages: Some("3".into()), ..Default::default() } };
        assert!(validate_append(&input, &strange, [out.clone()]).is_err(), "thư mục tùy ý");
        std::fs::write(out.join("result.json"), r#"{"status":"error","outputs":[]}"#).unwrap();
        assert!(validate_append(&input, &append, [out.clone()]).is_err(), "bản dịch hỏng không dịch thêm được");
        assert!(validate_append(&input, &TranslateOptions::default(), Vec::<PathBuf>::new()).is_ok(), "không phải dịch thêm thì bỏ qua");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn pages_syntax_is_checked_for_every_job() {
        for good in ["1", "1-3", "1-3,7", "5-", "-3", " 1 - 3 , 7 ", "999999", "1-999999"] {
            assert!(validate_pages(good).is_ok(), "{good}");
            let o = TranslateOptions { pages: Some(good.into()), ..Default::default() };
            assert!(validate_options(&o).is_ok(), "{good}");
        }
        let too_long = format!("1{}", ",2".repeat(130));
        for bad in ["a", "1,,2", "1-2-3", "-", "1;2", ",", "1,", "1234567", "1-1234567", "١٢", "1 2", "--1", "1-a", &too_long] {
            assert!(validate_pages(bad).is_err(), "{bad}");
            let o = TranslateOptions { pages: Some(bad.into()), ..Default::default() };
            assert!(validate_options(&o).is_err(), "{bad}");
        }
        assert!(validate_options(&TranslateOptions { pages: Some("   ".into()), ..Default::default() }).is_ok(), "ô trống là cả tài liệu với dịch thường");
    }

    #[test]
    fn rebuild_needs_a_known_finished_translation_dir() {
        let root = std::env::temp_dir().join(format!("pdf-translate-rebuild-check-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let out = root.join("bài-vi");
        std::fs::create_dir_all(&out).unwrap();
        let input = root.join("bài.pdf").display().to_string();
        let rebuild = TranslateOptions { rebuild: true, ..Default::default() };
        // Chưa có result.json, hoặc thư mục chưa từng thấy: từ chối.
        assert!(validate_rebuild(&input, &rebuild, [out.clone()]).is_err());
        std::fs::write(out.join("result.json"), r#"{"status":"ok","outputs":[]}"#).unwrap();
        assert!(validate_rebuild(&input, &rebuild, Vec::<PathBuf>::new()).unwrap_err().contains("Không dựng lại được"));
        assert!(validate_rebuild(&input, &rebuild, [out.clone()]).is_ok());
        // --out trỏ ra thư mục lạ.
        let strange = TranslateOptions { rebuild: true, out: Some("/etc".into()), ..Default::default() };
        assert!(validate_rebuild(&input, &strange, [out.clone(), PathBuf::from("/etc")]).is_err());
        // Lần dịch trước hỏng.
        std::fs::write(out.join("result.json"), r#"{"status":"error"}"#).unwrap();
        assert!(validate_rebuild(&input, &rebuild, [out.clone()]).is_err());
        // Dịch thường không cần thư mục có sẵn.
        assert!(validate_rebuild(&input, &TranslateOptions::default(), Vec::<PathBuf>::new()).is_ok());
        let _ = std::fs::remove_dir_all(&root);
    }

    /// Lõi giả bằng shell: in sự kiện JSONL, một dòng log, một dòng lạ ở stdout, rồi ngủ `$SLEEP` giây (để thử hủy).
    #[cfg(unix)]
    fn script_core(dir: &Path, sleep_s: u32) -> CoreInfo {
        use std::os::unix::fs::PermissionsExt;
        std::fs::create_dir_all(dir).unwrap();
        let path = dir.join(format!("core-{sleep_s}.sh"));
        let script = format!(
            "#!/bin/sh\necho '{{\"type\":\"stage\",\"stage\":\"translate\",\"message\":\"m\"}}'\necho 'log một dòng' >&2\necho 'không phải json'\nsleep {sleep_s}\necho '{{\"type\":\"done\",\"result\":{{\"outputs\":[]}}}}'\n"
        );
        std::fs::write(&path, script).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        CoreInfo {
            command: CoreCommand { source: CoreSource::Custom, program: path.clone(), prefix: vec![], cwd: Some(dir.to_path_buf()), display: path.display().to_string() },
            version: "t".into(),
            skipped: vec![],
        }
    }

    #[tokio::test]
    #[cfg(unix)]
    async fn every_event_carries_the_job_id_and_one_job_runs_at_a_time() {
        let dir = std::env::temp_dir().join(format!("pdf-translate-jobid-{}", std::process::id()));
        let jobs = JobState::default();
        let sink = test_sink::Collect::default();
        let core = script_core(&dir, 1);
        let c1 = core.clone();
        run_job(jobs.clone(), sink.clone(), "job-a".into(), "/x.pdf".into(), TranslateOptions::default(), move || Ok(c1)).await.unwrap();
        // Job thứ hai bị từ chối khi job đầu còn chạy, và không gửi sự kiện nào.
        let c2 = core.clone();
        let err = run_job(jobs.clone(), sink.clone(), "job-b".into(), "/x.pdf".into(), TranslateOptions::default(), move || Ok(c2)).await.unwrap_err();
        assert!(err.contains("Đang có một lần dịch chạy"));
        sink.wait_exit("job-a").await;
        let c3 = core.clone();
        run_job(jobs.clone(), sink.clone(), "job-b".into(), "/x.pdf".into(), TranslateOptions::default(), move || Ok(c3)).await.unwrap();
        sink.wait_exit("job-b").await;
        let events = sink.all();
        for id in ["job-a", "job-b"] {
            let mine: Vec<_> = events.iter().filter(|(_, p)| p["job_id"] == id).collect();
            let channels: Vec<&str> = mine.iter().map(|(c, _)| *c).collect();
            assert_eq!(channels.iter().filter(|c| **c == EVENT_CHANNEL).count(), 2, "{id}: stage và done");
            assert_eq!(channels.iter().filter(|c| **c == STDERR_CHANNEL).count(), 2, "{id}: log và dòng lạ ở stdout");
            assert_eq!(*channels.last().unwrap(), EXIT_CHANNEL, "{id}: exit là sự kiện cuối");
            let exit = &mine.last().unwrap().1;
            assert_eq!((exit["code"].as_i64(), exit["cancelled"].as_bool()), (Some(0), Some(false)));
            assert!(mine.iter().any(|(c, p)| *c == EVENT_CHANNEL && p["event"]["type"] == "done"));
            assert!(mine.iter().any(|(c, p)| *c == STDERR_CHANNEL && p["line"] == "không phải json"));
        }
        assert!(events.iter().all(|(_, p)| p["job_id"] == "job-a" || p["job_id"] == "job-b"), "sự kiện nào cũng có job_id");
        // Mọi sự kiện của job-a đến trước sự kiện đầu của job-b.
        let last_a = events.iter().rposition(|(_, p)| p["job_id"] == "job-a").unwrap();
        let first_b = events.iter().position(|(_, p)| p["job_id"] == "job-b").unwrap();
        assert!(last_a < first_b);
        assert_eq!(jobs.current(), None);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    #[cfg(unix)]
    async fn cancel_stops_only_its_job_and_the_next_job_can_start() {
        let dir = std::env::temp_dir().join(format!("pdf-translate-jobcancel-{}", std::process::id()));
        let jobs = JobState::default();
        let sink = test_sink::Collect::default();
        let slow = script_core(&dir, 30);
        run_job(jobs.clone(), sink.clone(), "slow".into(), "/x.pdf".into(), TranslateOptions::default(), move || Ok(slow)).await.unwrap();
        sink.wait_for(|(c, p)| *c == EVENT_CHANNEL && p["job_id"] == "slow").await;
        assert!(!jobs.cancel("khac"), "mã job khác không dừng job đang chạy");
        let started = std::time::Instant::now();
        assert!(jobs.cancel("slow"));
        let exit = sink.wait_exit("slow").await;
        assert_eq!(exit["cancelled"], true);
        assert!(started.elapsed() < Duration::from_secs(10));
        assert!(!sink.all().iter().any(|(c, p)| *c == EVENT_CHANNEL && p["event"]["type"] == "done"), "job bị hủy không tới được done");
        let fast = script_core(&dir, 0);
        run_job(jobs.clone(), sink.clone(), "next".into(), "/x.pdf".into(), TranslateOptions::default(), move || Ok(fast)).await.unwrap();
        assert_eq!(sink.wait_exit("next").await["cancelled"], false);
        // Hủy trước khi lõi được tìm thấy: không spawn, báo "Đã hủy", ô được trả.
        let jobs2 = JobState::default();
        let j = jobs2.clone();
        let err = run_job(jobs2.clone(), sink.clone(), "early".into(), "/x.pdf".into(), TranslateOptions::default(), move || {
            j.cancel("early");
            Ok(script_core(&std::env::temp_dir().join("pdf-translate-jobcancel-early"), 0))
        })
        .await
        .unwrap_err();
        assert_eq!(err, "Đã hủy");
        assert_eq!(jobs2.current(), None);
        // Không tìm thấy lõi: lỗi trả về, ô được trả.
        assert_eq!(run_job(jobs2.clone(), sink.clone(), "nocore".into(), "/x.pdf".into(), TranslateOptions::default(), || Err("không có lõi".into())).await.unwrap_err(), "không có lõi");
        assert_eq!(jobs2.current(), None);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn options_from_webview_are_validated() {
        assert!(validate_options(&TranslateOptions::default()).is_ok());
        assert!(validate_options(&TranslateOptions { model: Some("openrouter/deepseek/deepseek-chat".into()), ..Default::default() }).is_ok());
        assert!(validate_options(&TranslateOptions { model: Some("-x".into()), ..Default::default() }).unwrap_err().contains("không hợp lệ"));
        assert!(validate_options(&TranslateOptions { model: Some("a".repeat(201)), ..Default::default() }).is_err());
        assert!(validate_options(&TranslateOptions { env_file: Some("/khong/co.settings".into()), ..Default::default() }).unwrap_err().contains("không còn tồn tại"));
    }

    #[test]
    fn out_dir_becomes_known_only_after_an_ok_finish() {
        let dir = std::env::temp_dir().join(format!("pdf-translate-remember-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let seen = Arc::new(Mutex::new(Vec::<PathBuf>::new()));
        let record = seen.clone();
        let sink = test_sink::Collect::default();
        let wrapped = RememberWhenOk { sink: sink.clone(), out_dir: dir.clone(), remember: Arc::new(move |d: &Path| record.lock().unwrap().push(d.to_path_buf())) };
        let progress = json!({"job_id": "j", "event": {"type": "progress", "percent": 50}});
        let done = json!({"job_id": "j", "event": {"type": "done", "result": {}}});
        let exit = json!({"job_id": "j", "code": 0, "cancelled": false});
        // Lúc bắt đầu, giữa chừng, hay lõi chưa ghi result.json: chưa biết.
        wrapped.send(EVENT_CHANNEL, progress.clone());
        wrapped.send(EXIT_CHANNEL, exit.clone());
        // Lần dịch hỏng hay bị hủy ghi status khác ok: vẫn chưa biết.
        std::fs::write(dir.join("result.json"), r#"{"status":"cancelled"}"#).unwrap();
        wrapped.send(EVENT_CHANNEL, done.clone());
        wrapped.send(EXIT_CHANNEL, exit.clone());
        assert!(seen.lock().unwrap().is_empty());
        // Xong với status ok: nhớ ngay khi có `done`, trước khi giao diện nhận nó.
        std::fs::write(dir.join("result.json"), r#"{"status":"ok"}"#).unwrap();
        wrapped.send(EVENT_CHANNEL, progress);
        assert!(seen.lock().unwrap().is_empty(), "sự kiện tiến độ không làm thư mục thành đã biết");
        wrapped.send(EVENT_CHANNEL, done);
        assert_eq!(*seen.lock().unwrap(), vec![dir.clone()]);
        // Mọi sự kiện vẫn được chuyển tiếp nguyên vẹn.
        assert_eq!(sink.all().len(), 6);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn expected_out_dir_matches_the_core() {
        assert_eq!(expected_out_dir("/a b/tài liệu.pdf", None), Some(PathBuf::from("/a b/tài liệu-vi")));
        assert_eq!(expected_out_dir("/a/x.pdf", Some("")), Some(PathBuf::from("/a/x-vi")));
        assert_eq!(expected_out_dir("/a/x.pdf", Some("/o")), Some(PathBuf::from("/o")));
    }

    #[test]
    fn webview_payload_without_model_still_deserializes() {
        let o: TranslateOptions = serde_json::from_str(r#"{"envFile":null,"pages":null,"out":null,"corePath":null}"#).unwrap();
        assert_eq!(o.model, None);
        let o: TranslateOptions = serde_json::from_str(r#"{"envFile":"/e","model":"openai/x","pages":"1","out":null,"corePath":null}"#).unwrap();
        assert_eq!(o.model.as_deref(), Some("openai/x"));
    }

    /// Every JSON line of `--progress-json` reaches the web UI verbatim, whatever its shape: the stream is checked by the
    /// golden runs, not filtered here.
    #[tokio::test]
    async fn progress_lines_are_forwarded_verbatim_whatever_their_shape() {
        use crate::contract_corpus::{files, lines};
        for rel in ["corpus/progress-event", "corpus-invalid/progress-event"] {
            for (name, bytes) in files(rel) {
                let sink = test_sink::Collect::default();
                forward_lines(sink.clone(), "j1".into(), &bytes[..], true).await;
                let expected: Vec<serde_json::Value> = lines(&bytes).iter().map(|l| json!({"job_id": "j1", "event": serde_json::from_slice::<serde_json::Value>(l).unwrap()})).collect();
                let sent: Vec<serde_json::Value> = sink.all().into_iter().map(|(c, p)| {
                    assert_eq!(c, EVENT_CHANNEL, "{rel}/{name}");
                    p
                }).collect();
                assert_eq!(sent, expected, "{rel}/{name}");
            }
        }
    }
}
