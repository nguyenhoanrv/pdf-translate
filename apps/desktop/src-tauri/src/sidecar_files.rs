//! Đọc và ghi các file cạnh bản dịch (`<tên>-vi/`): cách duy nhất để webview lưu dữ liệu xuống đĩa.
//!
//! Webview không có quyền ghi file. Mỗi lệnh ở đây có tên file cố định (không bao giờ lấy từ webview), nhận dữ liệu
//! dưới dạng struct có kiểu (Tauri đã từ chối JSON sai dạng trước khi vào hàm), tự serialize và ghi nguyên tử.
//! Hợp đồng định dạng: schema trong `packages/contracts/schema/` (`notes`, `chat`, `overrides`, `paragraphs`, `result`,
//! `review`, `runs`, `translations`, `glossary-user-applied`); kiểu Rust sinh từ đó nằm ở `crate::contracts`.
//! `glossary-user.csv` là CSV, không có schema: định dạng theo `packages/core/src/pdf_translate/edits.py`.
//!
//! `out_dir` chỉ được nhận khi là thư mục bản dịch ĐÃ BIẾT (`check_out_dir`):
//!   - đường dẫn tuyệt đối, tồn tại, là thư mục (so sánh sau `canonicalize`, nên symlink và `..` không lách được);
//!   - trùng với một thư mục app đã thấy trong phiên này (qua `probe_translation` có kết quả hoặc `start_translate`)
//!     hoặc với `out_dir` của một mục trong recents;
//!   - có `result.json` là file thường, đọc được, `status` là `ok`.
//!
//! Mỗi loại file JSON có phiên bản riêng (`SidecarJson::VERSION`): `notes.json` là 2 (highlight có màu), `chat.json` và
//! `overrides.json` là 1. File khác phiên bản bị coi là hỏng: không đọc, không ghi đè cho tới khi người dùng lưu lại.

use crate::recents;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};

/// Giới hạn cho mỗi file app ghi (ghi chú, chat, chỗ sửa, thuật ngữ): lớn hơn gần như chắc chắn là dữ liệu hỏng.
pub const MAX_FILE_BYTES: u64 = 8 * 1024 * 1024;
/// Bản đồ đoạn do lõi ghi, chứa cả chữ thô lẫn chữ dịch của mọi đoạn: sách dày vượt 8 MB được, nên giới hạn rộng hơn.
const MAX_MAP_BYTES: u64 = 64 * 1024 * 1024;
/// `result.json` của lõi chỉ vài KB.
pub(crate) const MAX_RESULT_BYTES: u64 = 1024 * 1024;
/// Số thư mục nhớ trong một phiên; quá thì quên thư mục cũ nhất (recents vẫn còn).
const MAX_KNOWN_DIRS: usize = 500;

pub const NOTES_FILE: &str = "notes.json";
pub const CHAT_FILE: &str = "chat.json";
pub const OVERRIDES_FILE: &str = "overrides.json";
pub const USER_GLOSSARY_FILE: &str = "glossary-user.csv";
pub const PARAGRAPHS_FILE: &str = "paragraphs.json";
/// Ảnh chụp bảng thuật ngữ người dùng ở lần chạy thành công gần nhất (lõi ghi, `edits.save_applied`).
pub const APPLIED_FILE: &str = "glossary-user.applied.json";
/// Bộ nhớ dịch của lõi (`memory.py`).
pub const MEMORY_FILE: &str = "translations.json";
pub(crate) const RESULT_FILE: &str = "result.json";
/// Nhật ký lượt soát của lõi (chỉ ghi nối; dịch thêm và dựng lại nối vào log cũ).
pub const REVIEW_FILE: &str = "review.jsonl";
/// Sổ lần chạy của lõi (`packages/core/src/pdf_translate/runs.py`).
pub const RUNS_FILE: &str = "runs.jsonl";
/// Hai file nhật ký trên lớn dần theo số lần chạy: cùng giới hạn rộng như bản đồ đoạn.
const MAX_LOG_BYTES: u64 = MAX_MAP_BYTES;

/// Các thư mục bản dịch app đã thấy trong phiên này. Lưu đường dẫn tuyệt đối như lúc thêm; so sánh sau khi
/// `canonicalize` cả hai phía (thư mục của lần dịch có thể chưa tồn tại lúc bắt đầu).
#[derive(Default)]
pub struct KnownDirs(Mutex<Vec<PathBuf>>);

impl KnownDirs {
    pub fn remember(&self, dir: &Path) {
        if !dir.is_absolute() {
            return;
        }
        let mut list = self.0.lock().unwrap();
        if !list.iter().any(|d| d == dir) {
            list.push(dir.to_path_buf());
            if list.len() > MAX_KNOWN_DIRS {
                list.remove(0);
            }
        }
    }

    pub fn snapshot(&self) -> Vec<PathBuf> {
        self.0.lock().unwrap().clone()
    }
}

/// Kiểm `raw` là thư mục bản dịch đã biết (xem đầu file). Trả về đường dẫn đã canonicalize, dùng cho mọi thao tác sau.
pub fn check_out_dir(raw: &str, known: impl IntoIterator<Item = PathBuf>) -> Result<PathBuf, String> {
    if raw.is_empty() || !Path::new(raw).is_absolute() {
        return Err(format!("Đường dẫn thư mục bản dịch \"{raw}\" không hợp lệ."));
    }
    let dir = dunce::canonicalize(raw).map_err(|_| format!("Thư mục bản dịch {raw} không còn tồn tại."))?;
    if !dir.is_dir() {
        return Err(format!("{raw} không phải thư mục."));
    }
    let is_known = known.into_iter().filter_map(|k| dunce::canonicalize(k).ok()).any(|k| k == dir);
    if !is_known {
        return Err(format!("{raw} không phải thư mục bản dịch đã mở trong app."));
    }
    check_result_ok(&dir).map_err(|why| format!("{raw} không phải thư mục bản dịch dùng được: {why}."))?;
    Ok(dir)
}

fn check_result_ok(dir: &Path) -> Result<(), String> {
    let bytes = read_limited(&dir.join(RESULT_FILE), MAX_RESULT_BYTES)?.ok_or("thiếu result.json")?;
    let value: serde_json::Value = serde_json::from_slice(strip_bom(&bytes)).map_err(|_| "result.json hỏng")?;
    let obj = value.as_object().ok_or("result.json sai dạng")?;
    match obj.get("status") {
        Some(serde_json::Value::String(s)) if s == "ok" => Ok(()),
        Some(_) => Err("lần dịch chưa thành công".into()),
        None => Err("result.json thiếu status, cần dịch lại".into()),
    }
}

/// `result.json` của `dir` báo một lần dịch thành công (như `check_out_dir` đòi).
pub(crate) fn result_ok(dir: &Path) -> bool {
    check_result_ok(dir).is_ok()
}

/// Thư mục đã biết: tập của phiên này cộng `out_dir` của các mục recents.
pub fn known_out_dir(app: &AppHandle, known: &KnownDirs, raw: &str) -> Result<PathBuf, String> {
    check_out_dir(raw, known.snapshot().into_iter().chain(recent_dirs_for(app, raw)))
}

/// `out_dir` của các mục thư viện qua được phép kiểm như lúc thêm (`recents::trusted`), như `list_recents` hiện ra.
///
/// Phép kiểm canonicalize thư mục của từng mục, nên tốn với thư viện lớn hay ổ ngoài đang ngủ; lệnh chạy thường xuyên (lưu
/// ghi chú, chat) dùng `recent_dirs_for`.
pub(crate) fn recent_dirs(app: &AppHandle) -> Vec<PathBuf> {
    let known = app.state::<KnownDirs>().snapshot();
    let list = recents::recents_path(app).map(|p| recents::read_recents(&p)).unwrap_or_default();
    recents::trusted(list, &known).into_iter().map(|e| PathBuf::from(e.out_dir)).collect()
}

/// Như `recent_dirs` nhưng chỉ xét các mục trỏ tới `raw` (`recent_entries_for`): mỗi lệnh chỉ chạm đĩa cho thư mục nó cần,
/// không cho cả thư viện.
fn recent_dirs_for(app: &AppHandle, raw: &str) -> Vec<PathBuf> {
    let known = app.state::<KnownDirs>().snapshot();
    let list = recents::recents_path(app).map(|p| recents::read_recents(&p)).unwrap_or_default();
    let canonical = dunce::canonicalize(raw).ok();
    let candidates = recent_entries_for(list, Path::new(raw), canonical.as_deref());
    recents::trusted(candidates, &known).into_iter().map(|e| PathBuf::from(e.out_dir)).collect()
}

/// Mục thư viện có `out_dir` viết đúng như `raw` hoặc như dạng canonicalize của nó. So từng thành phần đường dẫn (dấu `/`
/// cuối không tính), không chạm đĩa. Giao diện gửi lại đúng `out_dir` nó nhận từ thư viện nên so nguyên văn là đủ.
fn recent_entries_for(list: Vec<recents::RecentEntry>, raw: &Path, canonical: Option<&Path>) -> Vec<recents::RecentEntry> {
    list.into_iter()
        .filter(|e| {
            let out = Path::new(&e.out_dir);
            out == raw || canonical.is_some_and(|c| out == c)
        })
        .collect()
}

pub(crate) fn strip_bom(bytes: &[u8]) -> &[u8] {
    bytes.strip_prefix("\u{feff}".as_bytes()).unwrap_or(bytes)
}

/// Đọc file thường không quá `limit` byte. `None` nếu file không có. Symlink bị từ chối: file cạnh bản dịch luôn do
/// lõi hoặc app ghi trực tiếp, một symlink ở đây là thứ lạ.
///
/// Mở không theo liên kết rồi kiểm loại và cỡ trên chính file đã mở: file không thể bị thay bằng symlink giữa lúc kiểm và
/// lúc đọc. Unix: `O_NOFOLLOW` (mở symlink báo ELOOP); `O_NONBLOCK` để một FIFO đặt ở đây không làm treo lúc mở (nó bị từ chối
/// ngay sau đó), với file thường cờ này không có tác dụng. Windows: `FILE_FLAG_OPEN_REPARSE_POINT` mở chính symlink hay junction
/// thay vì đích của nó, và nó không phải file thường nên bị từ chối ở bước kiểm loại.
pub(crate) fn read_limited(path: &Path, limit: u64) -> Result<Option<Vec<u8>>, String> {
    use std::io::Read;
    let mut options = fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.custom_flags(windows_sys::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT);
    }
    let file = match options.open(path) {
        Ok(f) => f,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        #[cfg(unix)]
        Err(e) if e.raw_os_error() == Some(libc::ELOOP) => return Err(format!("{} không phải file thường.", path.display())),
        Err(e) => return Err(format!("Không đọc được {}: {e}", path.display())),
    };
    let meta = file.metadata().map_err(|e| format!("Không đọc được {}: {e}", path.display()))?;
    if !meta.file_type().is_file() {
        return Err(format!("{} không phải file thường.", path.display()));
    }
    if meta.len() > limit {
        return Err(format!("{} quá lớn ({} MB), không đọc.", path.display(), meta.len() / (1024 * 1024)));
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    // Đọc tối đa `limit + 1` byte: file lớn lên sau `fstat` vẫn bị chặn.
    file.take(limit + 1).read_to_end(&mut bytes).map_err(|e| format!("Không đọc được {}: {e}", path.display()))?;
    if bytes.len() as u64 > limit {
        return Err(format!("{} quá lớn, không đọc.", path.display()));
    }
    Ok(Some(bytes))
}

static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Ghi nguyên tử: file tạm duy nhất trong cùng thư mục, `fsync`, rồi đổi tên đè lên file đích. Lỗi giữa chừng thì xóa
/// file tạm; file đích cũ còn nguyên. Hai luồng ghi cùng lúc: mỗi luồng một file tạm, file đích luôn là bản đầy đủ của
/// một trong hai. Nếu file đích hiện có bị hỏng (`is_corrupt`), nó được dời sang `<tên>.hong-<giây>.bak` trước để
/// dữ liệu người dùng chưa mở được không bị ghi đè mất.
fn write_atomic(dir: &Path, name: &str, bytes: &[u8], is_corrupt: impl Fn(&[u8]) -> bool) -> Result<(), String> {
    if bytes.len() as u64 > MAX_FILE_BYTES {
        return Err(format!("Dữ liệu cho {name} quá lớn ({} MB, tối đa 8 MB).", bytes.len() / (1024 * 1024)));
    }
    let target = dir.join(name);
    let keep_aside = match read_limited(&target, MAX_FILE_BYTES) {
        Ok(None) => false,
        Ok(Some(old)) => is_corrupt(&old),
        // Quá lớn, symlink: giữ lại. Thư mục hay thứ khác thì để rename báo lỗi bên dưới, không dời đi.
        Err(_) => target.symlink_metadata().is_ok_and(|m| m.file_type().is_file() || m.file_type().is_symlink()),
    };
    if keep_aside {
        let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        let backup = dir.join(format!("{name}.hong-{secs}-{}.bak", TMP_COUNTER.fetch_add(1, Ordering::Relaxed)));
        fs::rename(&target, &backup).map_err(|e| format!("Không dời được {} hỏng sang chỗ khác: {e}", target.display()))?;
        eprintln!("cảnh báo: {} hỏng, đã giữ lại ở {}", target.display(), backup.display());
    }
    let tmp = dir.join(format!(".{name}.{}-{}.tmp", std::process::id(), TMP_COUNTER.fetch_add(1, Ordering::Relaxed)));
    let written = (|| {
        let mut f = fs::OpenOptions::new().write(true).create_new(true).open(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        drop(f);
        fs::rename(&tmp, &target)
    })();
    if let Err(e) = written {
        let _ = fs::remove_file(&tmp);
        return Err(format!("Không ghi được {}: {e}", target.display()));
    }
    Ok(())
}

// ---------- Kiểu dữ liệu ----------

// Hình dạng của notes.json, chat.json và overrides.json lấy từ schema (`crate::contracts`, có `deny_unknown_fields`).
// Luật ngoài hình dạng (phiên bản, id không rỗng, trang từ 1, offset từ -1) và thứ tự khóa trên đĩa vẫn viết tay ở đây.
use crate::contracts::chat::{ChatEntry, ChatFile, ChatRole};
use crate::contracts::glossary_user_applied::AppliedTerm;
use crate::contracts::notes::{Box4, Highlight, HighlightColor, NotesFile, Side};
use crate::contracts::overrides::{OverrideItem, OverridesFile};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UserTerm {
    pub source: String,
    pub target: String,
}

/// Một file JSON cạnh bản dịch do app ghi: tên cố định, bản rỗng khi file chưa có, luật kiểm ngoài kiểu.
pub trait SidecarJson: DeserializeOwned {
    const FILE: &'static str;
    /// Phiên bản định dạng hiện tại của file này.
    const VERSION: u32;
    fn empty() -> Self;
    fn version(&self) -> u32;
    fn check_items(&self) -> Result<(), String>;
    /// The value with its keys in the order the app has always written them (see "Key order" below).
    fn in_file_order(&self) -> impl Serialize;

    fn validate(&self) -> Result<(), String> {
        if self.version() != Self::VERSION {
            return Err(format!("{}: version phải là {} (nhận {}).", Self::FILE, Self::VERSION, self.version()));
        }
        self.check_items().map_err(|e| format!("{}: {e}", Self::FILE))
    }
}

/// A sidecar file serialized in its on-disk key order. The load commands reply with it, so the web UI receives the same
/// bytes as before the types were generated.
pub struct InFileOrder<T>(pub T);

impl<T: SidecarJson> Serialize for InFileOrder<T> {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        self.0.in_file_order().serialize(serializer)
    }
}

fn non_empty(value: &str, what: &str) -> Result<(), String> {
    if value.trim().is_empty() { Err(format!("{what} rỗng")) } else { Ok(()) }
}

impl SidecarJson for NotesFile {
    const FILE: &'static str = NOTES_FILE;
    const VERSION: u32 = 2;
    fn empty() -> Self {
        NotesFile { version: Self::VERSION, highlights: vec![] }
    }
    fn version(&self) -> u32 {
        self.version
    }
    fn check_items(&self) -> Result<(), String> {
        for h in &self.highlights {
            non_empty(&h.id, "id của highlight")?;
            // paragraph_id rỗng là hợp lệ: highlight làm khi chưa có bản đồ đoạn hay ngoài mọi đoạn (app lưu theo trang)
            if h.offset < -1 {
                return Err(format!("highlight {} có offset {} (tối thiểu -1)", h.id, h.offset));
            }
            if h.page == 0 {
                return Err(format!("highlight {} có trang 0 (trang đánh số từ 1)", h.id));
            }
        }
        Ok(())
    }
    fn in_file_order(&self) -> impl Serialize {
        let NotesFile { highlights, version } = self;
        NotesOut { version: *version, highlights: highlights.iter().map(HighlightOut::from).collect() }
    }
}

impl SidecarJson for ChatFile {
    const FILE: &'static str = CHAT_FILE;
    const VERSION: u32 = 1;
    fn empty() -> Self {
        ChatFile { version: Self::VERSION, messages: vec![] }
    }
    fn version(&self) -> u32 {
        self.version
    }
    fn check_items(&self) -> Result<(), String> {
        self.messages.iter().try_for_each(|m| non_empty(&m.id, "id của tin nhắn"))
    }
    fn in_file_order(&self) -> impl Serialize {
        let ChatFile { messages, version } = self;
        ChatOut { version: *version, messages: messages.iter().map(ChatEntryOut::from).collect() }
    }
}

impl SidecarJson for OverridesFile {
    const FILE: &'static str = OVERRIDES_FILE;
    const VERSION: u32 = 1;
    fn empty() -> Self {
        OverridesFile { version: Self::VERSION, items: BTreeMap::new() }
    }
    fn version(&self) -> u32 {
        self.version
    }
    fn check_items(&self) -> Result<(), String> {
        for (pid, item) in &self.items {
            non_empty(pid, "mã đoạn")?;
            non_empty(&item.source_key, "source_key")?;
        }
        Ok(())
    }
    fn in_file_order(&self) -> impl Serialize {
        let OverridesFile { items, version } = self;
        OverridesOut { version: *version, items: items.iter().map(|(pid, item)| (pid.as_str(), OverrideItemOut::from(item))).collect() }
    }
}

// ---------- Key order ----------
//
// typify emits struct fields sorted by name. The files (and the IPC replies) keep the order the app has always written,
// which is also the `properties` order of each schema (tested against the schema files). Each view destructures the
// generated type completely, so a field added to a schema does not compile until it gets its place here.

#[derive(Serialize)]
struct NotesOut<'a> {
    version: u32,
    highlights: Vec<HighlightOut<'a>>,
}

#[derive(Serialize)]
struct HighlightOut<'a> {
    id: &'a str,
    paragraph_id: &'a str,
    side: Side,
    page: u32,
    color: HighlightColor,
    rects: &'a [Box4],
    text: &'a str,
    offset: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    note: Option<&'a str>,
    created_at: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    needs_review: Option<bool>,
}

impl<'a> From<&'a Highlight> for HighlightOut<'a> {
    fn from(h: &'a Highlight) -> Self {
        let Highlight { color, created_at, id, needs_review, note, offset, page, paragraph_id, rects, side, text } = h;
        HighlightOut {
            id,
            paragraph_id,
            side: *side,
            page: *page,
            color: *color,
            rects,
            text,
            offset: *offset,
            note: note.as_deref(),
            created_at,
            needs_review: *needs_review,
        }
    }
}

#[derive(Serialize)]
struct ChatOut<'a> {
    version: u32,
    messages: Vec<ChatEntryOut<'a>>,
}

#[derive(Serialize)]
struct ChatEntryOut<'a> {
    id: &'a str,
    role: ChatRole,
    content: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    paragraph_id: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    quote: Option<&'a str>,
    created_at: &'a str,
}

impl<'a> From<&'a ChatEntry> for ChatEntryOut<'a> {
    fn from(m: &'a ChatEntry) -> Self {
        let ChatEntry { content, created_at, id, paragraph_id, quote, role } = m;
        ChatEntryOut { id, role: *role, content, paragraph_id: paragraph_id.as_deref(), quote: quote.as_deref(), created_at }
    }
}

#[derive(Serialize)]
struct OverridesOut<'a> {
    version: u32,
    /// Sorted by paragraph id, like the `BTreeMap` of the generated type.
    items: BTreeMap<&'a str, OverrideItemOut<'a>>,
}

#[derive(Serialize)]
struct OverrideItemOut<'a> {
    source_key: &'a str,
    src_text: &'a str,
    translation: &'a str,
}

impl<'a> From<&'a OverrideItem> for OverrideItemOut<'a> {
    fn from(item: &'a OverrideItem) -> Self {
        let OverrideItem { source_key, src_text, translation } = item;
        OverrideItemOut { source_key, src_text, translation }
    }
}

fn parse_json<T: SidecarJson>(bytes: &[u8]) -> Result<T, String> {
    let value: T = serde_json::from_slice(strip_bom(bytes)).map_err(|e| e.to_string())?;
    value.validate()?;
    Ok(value)
}

/// Đọc file JSON cạnh bản dịch. Thiếu thì trả bản rỗng; hỏng thì báo lỗi và không đụng vào file.
pub fn load_json<T: SidecarJson>(dir: &Path) -> Result<T, String> {
    let path = dir.join(T::FILE);
    match read_limited(&path, MAX_FILE_BYTES)? {
        None => Ok(T::empty()),
        Some(bytes) => parse_json(&bytes).map_err(|e| {
            format!("File {} hỏng ({e}). App không ghi đè lên file này cho tới khi bạn lưu lại; hãy sửa hoặc dời nó đi nếu muốn giữ.", path.display())
        }),
    }
}

pub fn save_json<T: SidecarJson>(dir: &Path, value: &T) -> Result<(), String> {
    value.validate()?;
    // JSON gọn, không pretty-print: pretty đặt mỗi số của hình chữ nhật trên một dòng thụt lề, file ghi chú phình gấp
    // vài lần và chạm `MAX_FILE_BYTES` sớm. Giới hạn phía giao diện (`MAX_SAVE_BYTES` của `sidecar-list.ts`) đo đúng
    // dạng gọn này.
    let mut text = serde_json::to_string(&value.in_file_order()).map_err(|e| e.to_string())?;
    text.push('\n');
    write_atomic(dir, T::FILE, text.as_bytes(), |old| parse_json::<T>(old).is_err())
}

// ---------- glossary-user.csv ----------

/// Tách CSV theo RFC 4180 (như `csv` của Python): ô trong ngoặc kép giữ được dấu phẩy, xuống dòng và `""`.
/// Chấp nhận dòng kết thúc `\n` hoặc `\r\n`. Dòng trống bị bỏ.
pub fn parse_csv(text: &str) -> Result<Vec<Vec<String>>, String> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut rows = Vec::new();
    let mut row: Vec<String> = Vec::new();
    let mut field = String::new();
    let mut in_quotes = false;
    let mut at_field_start = true;
    let mut chars = text.chars().peekable();
    let end_row = |row: &mut Vec<String>, field: &mut String, rows: &mut Vec<Vec<String>>| {
        row.push(std::mem::take(field));
        let done = std::mem::take(row);
        if done.iter().any(|f| !f.is_empty()) {
            rows.push(done);
        }
    };
    while let Some(c) = chars.next() {
        if in_quotes {
            if c == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    field.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                field.push(c);
            }
            continue;
        }
        match c {
            '"' if at_field_start => {
                in_quotes = true;
                at_field_start = false;
            }
            ',' => {
                row.push(std::mem::take(&mut field));
                at_field_start = true;
            }
            '\r' | '\n' => {
                if c == '\r' && chars.peek() == Some(&'\n') {
                    chars.next();
                }
                end_row(&mut row, &mut field, &mut rows);
                at_field_start = true;
            }
            _ => {
                field.push(c);
                at_field_start = false;
            }
        }
    }
    if in_quotes {
        return Err("có ô mở ngoặc kép mà không đóng".into());
    }
    if !field.is_empty() || !row.is_empty() {
        end_row(&mut row, &mut field, &mut rows);
    }
    Ok(rows)
}

fn csv_cell(value: &str) -> String {
    if value.contains([',', '"', '\r', '\n']) {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value.to_string()
    }
}

/// Đọc bảng thuật ngữ người dùng: cột `source`, `target` theo dòng tiêu đề; bỏ dòng thiếu một trong hai (như lõi).
pub fn parse_user_glossary(bytes: &[u8]) -> Result<Vec<UserTerm>, String> {
    let text = std::str::from_utf8(strip_bom(bytes)).map_err(|_| "không phải UTF-8".to_string())?;
    let rows = parse_csv(text)?;
    let Some((header, body)) = rows.split_first() else {
        return Ok(vec![]);
    };
    let col = |name: &str| header.iter().position(|h| h == name).ok_or_else(|| format!("thiếu cột {name}"));
    let (si, ti) = (col("source")?, col("target")?);
    Ok(body
        .iter()
        .filter_map(|r| {
            let source = r.get(si)?.trim();
            let target = r.get(ti)?.trim();
            (!source.is_empty() && !target.is_empty()).then(|| UserTerm { source: source.into(), target: target.into() })
        })
        .collect())
}

/// Ghi dạng `source,target,tgt_lng` của lõi (`tgt_lng` luôn là `vi`), xuống dòng `\r\n` như `csv.writer` của Python.
pub fn render_user_glossary(terms: &[UserTerm]) -> Result<String, String> {
    let mut out = String::from("source,target,tgt_lng\r\n");
    for (i, t) in terms.iter().enumerate() {
        let (source, target) = (t.source.trim(), t.target.trim());
        if source.is_empty() || target.is_empty() {
            return Err(format!("{USER_GLOSSARY_FILE}: thuật ngữ thứ {} thiếu chữ gốc hoặc bản dịch.", i + 1));
        }
        out.push_str(&format!("{},{},vi\r\n", csv_cell(source), csv_cell(target)));
    }
    Ok(out)
}

pub fn load_glossary_file(dir: &Path) -> Result<Vec<UserTerm>, String> {
    let path = dir.join(USER_GLOSSARY_FILE);
    match read_limited(&path, MAX_FILE_BYTES)? {
        None => Ok(vec![]),
        Some(bytes) => parse_user_glossary(&bytes).map_err(|e| {
            format!("File {} hỏng ({e}). App không ghi đè lên file này cho tới khi bạn lưu lại; hãy sửa hoặc dời nó đi nếu muốn giữ.", path.display())
        }),
    }
}

pub fn save_glossary_file(dir: &Path, terms: &[UserTerm]) -> Result<(), String> {
    let text = render_user_glossary(terms)?;
    write_atomic(dir, USER_GLOSSARY_FILE, text.as_bytes(), |old| parse_user_glossary(old).is_err())
}

/// Bản đồ đoạn của lõi (chỉ đọc). `None` nếu bản dịch chưa có; hỏng hay sai phiên bản thì báo lỗi.
/// Trả về nguyên JSON sau khi kiểm khung (`version` 1, `paragraphs` là mảng), vì lõi là chủ của định dạng này.
pub fn load_map_file(dir: &Path) -> Result<Option<serde_json::Value>, String> {
    let path = dir.join(PARAGRAPHS_FILE);
    let Some(bytes) = read_limited(&path, MAX_MAP_BYTES)? else {
        return Ok(None);
    };
    let value: serde_json::Value =
        serde_json::from_slice(strip_bom(&bytes)).map_err(|e| format!("File {} hỏng ({e}).", path.display()))?;
    let ok = value.get("version").and_then(|v| v.as_u64()) == Some(1) && value.get("paragraphs").is_some_and(|p| p.is_array());
    if !ok {
        return Err(format!("File {} sai dạng hoặc phiên bản (cần version 1 và mảng paragraphs).", path.display()));
    }
    Ok(Some(value))
}

/// Mốc để giao diện đếm "thay đổi chưa dựng lại": những gì lõi đã áp ở lần chạy thành công gần nhất. Chỉ đọc.
#[derive(Debug, Serialize, PartialEq)]
pub struct RebuildBaseline {
    /// Bảng thuật ngữ người dùng lõi đã áp (`glossary-user.applied.json`); None khi chưa có hoặc hỏng (lõi coi
    /// như rỗng, `edits.load_applied`).
    pub applied: Option<Vec<UserTerm>>,
    /// `source_key` → bản dịch của máy trong bộ nhớ dịch (`translations.json`); None khi chưa có hoặc hỏng. Lõi không ghi
    /// chỗ sửa tay vào bộ nhớ, nên đoạn có `dst_raw` khác bộ nhớ mà không còn ghi đè là đoạn vừa được khôi phục.
    pub memory: Option<BTreeMap<String, String>>,
}

/// Item by item like the core (`edits.load_applied`): an item without both strings is dropped, not the whole file. Only
/// objects are tried, because serde also builds a struct from an array.
fn parse_applied(bytes: &[u8]) -> Option<Vec<UserTerm>> {
    let value: serde_json::Value = serde_json::from_slice(strip_bom(bytes)).ok()?;
    let terms = value
        .as_object()?
        .values()
        .filter(|v| v.is_object())
        .filter_map(|v| AppliedTerm::deserialize(v).ok())
        .map(|AppliedTerm { source, target }| UserTerm { source, target })
        .collect();
    Some(terms)
}

/// Read with key lookups rather than `contracts::translations`: the generated `MemoryItem` also requires `src`, and this
/// reader has only ever needed `out` (an item without `src` is kept). Same for the frame: only `version` 1 and `items`.
fn parse_memory(bytes: &[u8]) -> Option<BTreeMap<String, String>> {
    let value: serde_json::Value = serde_json::from_slice(strip_bom(bytes)).ok()?;
    if value.get("version").and_then(|v| v.as_u64()) != Some(1) {
        return None;
    }
    let items = value.get("items")?.as_object()?;
    Some(items.iter().filter_map(|(k, v)| Some((k.clone(), v.get("out")?.as_str()?.to_string()))).collect())
}

pub fn load_baseline(dir: &Path) -> Result<RebuildBaseline, String> {
    let applied = read_limited(&dir.join(APPLIED_FILE), MAX_FILE_BYTES).ok().flatten().and_then(|b| parse_applied(&b));
    let memory = read_limited(&dir.join(MEMORY_FILE), MAX_MAP_BYTES).ok().flatten().and_then(|b| parse_memory(&b));
    Ok(RebuildBaseline { applied, memory })
}

// ---------- review.jsonl ----------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ReviewStatus {
    /// Bản soát (hoặc bản nguyên văn của mục tham khảo) được dùng.
    Changed,
    /// Bản soát bị chốt chặn từ chối, bản nháp được dùng.
    Rejected,
}

/// Một chỗ lượt soát đã sửa hoặc bị chốt chặn từ chối (dòng `changed`/`rejected` của `review.jsonl`). Dòng `items` (kết quả
/// từng lô, không có `source_key`) không thuộc kiểu này và bị bỏ.
///
/// Kept hand-written instead of `contracts::review::ReviewEntry`: the generated type also types `src_chars`, which this
/// reader ignores (a line with a malformed `src_chars` would be dropped), and would send `src_chars` to the web UI.
/// The two are tested to accept the same corpus lines.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ReviewEntry {
    pub run_id: String,
    pub status: ReviewStatus,
    /// Nối với đoạn trong `paragraphs.json`.
    pub source_key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ts: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub draft: Option<String>,
    #[serde(default, rename = "final", skip_serializing_if = "Option::is_none")]
    pub final_text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub edited: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

/// Các dòng của những lần chạy còn góp vào bản dịch (`run_ids`), mỗi `source_key` một dòng mới nhất, theo thứ tự trong file.
/// Dòng hỏng hay không thuộc kiểu `ReviewEntry` bị bỏ.
pub fn parse_review(bytes: &[u8], run_ids: &HashSet<String>) -> Vec<ReviewEntry> {
    let mut latest: HashMap<String, (usize, ReviewEntry)> = HashMap::new();
    for (i, line) in bytes.split(|&b| b == b'\n').enumerate() {
        let Ok(entry) = serde_json::from_slice::<ReviewEntry>(strip_bom(line)) else {
            continue;
        };
        if run_ids.contains(&entry.run_id) {
            latest.insert(entry.source_key.clone(), (i, entry));
        }
    }
    let mut rows: Vec<(usize, ReviewEntry)> = latest.into_values().collect();
    rows.sort_by_key(|(i, _)| *i);
    rows.into_iter().map(|(_, e)| e).collect()
}

/// `run_ids` của `result.json`: các lần chạy còn góp vào bản dịch hiện tại.
fn current_run_ids(dir: &Path) -> Result<HashSet<String>, String> {
    let bytes = read_limited(&dir.join(RESULT_FILE), MAX_RESULT_BYTES)?.ok_or("thiếu result.json")?;
    let value: serde_json::Value = serde_json::from_slice(strip_bom(&bytes)).map_err(|_| "result.json hỏng".to_string())?;
    let ids = value.get("run_ids").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect()).unwrap_or_default();
    Ok(ids)
}

pub fn load_review_file(dir: &Path) -> Result<Vec<ReviewEntry>, String> {
    let run_ids = current_run_ids(dir)?;
    if run_ids.is_empty() {
        return Ok(vec![]);
    }
    match read_limited(&dir.join(REVIEW_FILE), MAX_LOG_BYTES)? {
        None => Ok(vec![]),
        Some(bytes) => Ok(parse_review(&bytes, &run_ids)),
    }
}

// ---------- runs.jsonl ----------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RunKind {
    Translate,
    Append,
    Rebuild,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RunStatus {
    Ok,
    Error,
    Cancelled,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PassUsage {
    pub prompt_tokens: u64,
    pub completion_tokens: u64,
    pub calls: u64,
    /// null khi nhà cung cấp không báo giá.
    pub cost_usd: Option<f64>,
}

/// Một dòng của `runs.jsonl` (schema `packages/contracts/schema/runs.schema.json`, ghi ở `packages/core/src/pdf_translate/runs.py`).
///
/// Kept hand-written instead of `contracts::runs::RunRecord`: the generated `source_lang` is an `en`/`ja` enum (this
/// reader keeps any string and forwards it), and generated optional fields are left out when `None` where the web UI
/// receives `null` today (`model`, `review_model`, `cost_usd`). The two are tested to accept the same corpus lines.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RunRecord {
    /// Ngôn ngữ nguồn của lần chạy; thiếu ở dòng cũ (khi đó là tiếng Anh).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_lang: Option<String>,
    pub run_id: String,
    pub kind: RunKind,
    pub status: RunStatus,
    pub started_at: String,
    pub finished_at: String,
    pub model: Option<String>,
    /// null khi tắt lượt soát.
    pub review_model: Option<String>,
    pub pages: String,
    pub page_count: u32,
    pub chars: u64,
    /// Theo lượt `glossary`, `draft`, `review`.
    pub usage: BTreeMap<String, PassUsage>,
    /// null khi có lượt không biết giá.
    pub cost_usd: Option<f64>,
    /// `ocr_s`, `glossary_s`, `translate_s`, `map_s` (null khi bước đó không chạy) cùng các bước đo được khác.
    pub timing: BTreeMap<String, Option<f64>>,
    pub reviewed_items: u64,
    pub changed_items: u64,
}

/// Dòng hỏng hay sai dạng bị bỏ.
pub fn parse_runs(bytes: &[u8]) -> Vec<RunRecord> {
    bytes.split(|&b| b == b'\n').filter_map(|line| serde_json::from_slice::<RunRecord>(strip_bom(line)).ok()).collect()
}

/// Một lần chạy kèm tài liệu của nó.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DocRun {
    pub pdf: String,
    pub out_dir: String,
    #[serde(flatten)]
    pub run: RunRecord,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct RunStats {
    pub runs: Vec<DocRun>,
    /// Số bài có `runs.jsonl` không đọc được (quá lớn, symlink, không phải file thường…).
    pub skipped: u32,
}

/// `runs.jsonl` đã đọc của từng thư mục, theo `(mtime, cỡ)` lúc đọc: file chỉ được lõi ghi nối, nên còn nguyên hai số này là
/// chưa đổi.
#[derive(Default)]
pub struct RunStatsCache(Mutex<HashMap<PathBuf, CachedRuns>>);

struct CachedRuns {
    mtime: SystemTime,
    len: u64,
    runs: Arc<Vec<RunRecord>>,
}

impl RunStatsCache {
    fn runs_of(&self, dir: &Path) -> Result<Arc<Vec<RunRecord>>, String> {
        let path = dir.join(RUNS_FILE);
        let stamp = fs::symlink_metadata(&path).ok().and_then(|m| Some((m.modified().ok()?, m.len())));
        if let Some((mtime, len)) = stamp
            && let Some(cached) = self.0.lock().unwrap_or_else(|e| e.into_inner()).get(dir)
            && cached.mtime == mtime
            && cached.len == len
        {
            return Ok(cached.runs.clone());
        }
        let runs = Arc::new(read_limited(&path, MAX_LOG_BYTES)?.map(|b| parse_runs(&b)).unwrap_or_default());
        if let Some((mtime, len)) = stamp {
            self.0.lock().unwrap_or_else(|e| e.into_inner()).insert(dir.to_path_buf(), CachedRuns { mtime, len, runs: runs.clone() });
        }
        Ok(runs)
    }

    fn retain(&self, dirs: &HashSet<PathBuf>) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).retain(|d, _| dirs.contains(d));
    }
}

/// Gộp sổ lần chạy của các bài trong thư viện. Thư mục bản dịch do người khác làm sẵn cũng có thể mang `runs.jsonl`: các con
/// số chỉ dùng để thống kê và ước tính, không cấp thêm quyền gì.
pub fn collect_run_stats(entries: &[recents::RecentEntry], cache: &RunStatsCache) -> RunStats {
    let mut runs = Vec::new();
    let mut skipped = 0;
    let mut seen = HashSet::new();
    for entry in entries {
        let dir = PathBuf::from(&entry.out_dir);
        if !seen.insert(dir.clone()) {
            continue;
        }
        match cache.runs_of(&dir) {
            Ok(list) => runs.extend(list.iter().map(|run| DocRun { pdf: entry.pdf.clone(), out_dir: entry.out_dir.clone(), run: run.clone() })),
            Err(e) => {
                eprintln!("cảnh báo: bỏ qua sổ lần chạy của {}: {e}", entry.out_dir);
                skipped += 1;
            }
        }
    }
    cache.retain(&seen);
    RunStats { runs, skipped }
}

// ---------- Lệnh Tauri ----------

/// Chạy việc đọc ghi đĩa ngoài luồng async của Tauri.
async fn on_dir<T: Send + 'static>(
    app: AppHandle,
    known: State<'_, KnownDirs>,
    out_dir: String,
    work: impl FnOnce(&Path) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let snapshot = known.snapshot();
    tauri::async_runtime::spawn_blocking(move || {
        let dirs = recent_dirs_for(&app, &out_dir);
        let dir = check_out_dir(&out_dir, snapshot.into_iter().chain(dirs))?;
        work(&dir)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn load_notes(app: AppHandle, known: State<'_, KnownDirs>, out_dir: String) -> Result<InFileOrder<NotesFile>, String> {
    on_dir(app, known, out_dir, |d| load_json::<NotesFile>(d).map(InFileOrder)).await
}

#[tauri::command]
pub async fn save_notes(app: AppHandle, known: State<'_, KnownDirs>, out_dir: String, notes: NotesFile) -> Result<(), String> {
    on_dir(app, known, out_dir, move |d| save_json(d, &notes)).await
}

#[tauri::command]
pub async fn load_chat(app: AppHandle, known: State<'_, KnownDirs>, out_dir: String) -> Result<InFileOrder<ChatFile>, String> {
    on_dir(app, known, out_dir, |d| load_json::<ChatFile>(d).map(InFileOrder)).await
}

#[tauri::command]
pub async fn save_chat(app: AppHandle, known: State<'_, KnownDirs>, out_dir: String, chat: ChatFile) -> Result<(), String> {
    on_dir(app, known, out_dir, move |d| save_json(d, &chat)).await
}

#[tauri::command]
pub async fn load_overrides(app: AppHandle, known: State<'_, KnownDirs>, out_dir: String) -> Result<InFileOrder<OverridesFile>, String> {
    on_dir(app, known, out_dir, |d| load_json::<OverridesFile>(d).map(InFileOrder)).await
}

#[tauri::command]
pub async fn save_overrides(app: AppHandle, known: State<'_, KnownDirs>, out_dir: String, overrides: OverridesFile) -> Result<(), String> {
    on_dir(app, known, out_dir, move |d| save_json(d, &overrides)).await
}

#[tauri::command]
pub async fn load_user_glossary(app: AppHandle, known: State<'_, KnownDirs>, out_dir: String) -> Result<Vec<UserTerm>, String> {
    on_dir(app, known, out_dir, load_glossary_file).await
}

#[tauri::command]
pub async fn save_user_glossary(app: AppHandle, known: State<'_, KnownDirs>, out_dir: String, terms: Vec<UserTerm>) -> Result<(), String> {
    on_dir(app, known, out_dir, move |d| save_glossary_file(d, &terms)).await
}

#[tauri::command]
pub async fn load_paragraph_map(app: AppHandle, known: State<'_, KnownDirs>, out_dir: String) -> Result<Option<serde_json::Value>, String> {
    on_dir(app, known, out_dir, load_map_file).await
}

#[tauri::command]
pub async fn load_rebuild_baseline(app: AppHandle, known: State<'_, KnownDirs>, out_dir: String) -> Result<RebuildBaseline, String> {
    on_dir(app, known, out_dir, load_baseline).await
}

/// Nhật ký lượt soát của bản dịch đang mở, đã lọc theo `run_ids` (xem `parse_review`).
#[tauri::command]
pub async fn load_review(app: AppHandle, known: State<'_, KnownDirs>, out_dir: String) -> Result<Vec<ReviewEntry>, String> {
    on_dir(app, known, out_dir, load_review_file).await
}

/// Mọi lần chạy của các bài trong thư viện (mục qua `recents::trusted`, như `list_recents`), cho Thống kê và ước tính.
#[tauri::command]
pub async fn list_run_stats(app: AppHandle) -> Result<RunStats, String> {
    let path = recents::recents_path(&app)?;
    let known = app.state::<KnownDirs>().snapshot();
    tauri::async_runtime::spawn_blocking(move || {
        let entries = recents::trusted(recents::read_recents(&path), &known);
        Ok(collect_run_stats(&entries, &app.state::<RunStatsCache>()))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(unix)]
    use std::os::unix::fs::symlink;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("pdf-translate-sidecar-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dunce::canonicalize(dir).unwrap()
    }

    /// Thư mục bản dịch hợp lệ: có result.json với `status`.
    fn translation(dir: &Path, status: Option<&str>) -> PathBuf {
        fs::create_dir_all(dir).unwrap();
        let mut result = serde_json::json!({"outputs": [], "model": "m"});
        if let Some(s) = status {
            result["status"] = s.into();
        }
        fs::write(dir.join(RESULT_FILE), result.to_string()).unwrap();
        dir.to_path_buf()
    }

    fn s(p: &Path) -> String {
        p.to_string_lossy().into_owned()
    }

    fn leftovers(dir: &Path) -> Vec<String> {
        fs::read_dir(dir).unwrap().filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| n.ends_with(".tmp")).collect()
    }

    fn highlight(id: &str) -> Highlight {
        Highlight {
            id: id.into(),
            paragraph_id: "p1-01-aaaaaa".into(),
            side: Side::Dst,
            page: 2,
            color: HighlightColor::Yellow,
            rects: vec![Box4([0.1, 0.2, 0.3, 0.25]), Box4([0.1, 0.26, 0.5, 0.3])],
            text: "tự chú ý, \"đa đầu\"\nxuống dòng".into(),
            offset: 17,
            note: Some("ghi chú có <b>HTML</b> và 😀".into()),
            created_at: "2026-11-21T10:00:00+07:00".into(),
            needs_review: None,
        }
    }

    // ----- out_dir -----

    #[test]
    fn known_translation_dir_is_accepted_and_canonicalized() {
        let root = scratch("known");
        let out = translation(&root.join("bài báo-vi"), Some("ok"));
        assert_eq!(check_out_dir(&s(&out), [out.clone()]).unwrap(), out);
        // `..` đi vòng rồi quay lại đúng thư mục đã biết vẫn là thư mục đó.
        fs::create_dir_all(out.join("sub")).unwrap();
        assert_eq!(check_out_dir(&format!("{}/sub/..", s(&out)), [out.clone()]).unwrap(), out);
        // `result.json` thiếu `status`: không phải bản dịch dùng được.
        let missing = translation(&root.join("thiếu-vi"), None);
        assert!(check_out_dir(&s(&missing), [missing.clone()]).unwrap_err().contains("thiếu status"));
    }

    #[cfg(unix)]
    fn recent(pdf: &Path, out_dir: &str) -> recents::RecentEntry {
        recents::RecentEntry {
            pdf: s(pdf),
            out_dir: out_dir.into(),
            date: "d".into(),
            total_pages: None,
            model: None,
            pages: None,
            status: recents::RecentStatus::Ok,
            opened_at: "o".into(),
            last_page: None,
            last_read_at: None,
            title: None,
            title_vi: None,
        }
    }

    #[test]
    #[cfg(unix)]
    fn only_library_entries_for_the_requested_dir_are_checked() {
        let root = scratch("recentfor");
        let out = translation(&root.join("bài báo-vi"), Some("ok"));
        let raw = s(&out);
        let mine = recent(&root.join("bài báo.pdf"), &raw);
        // Mục của các bài khác, có mục trên ổ không còn gắn: không được đụng tới khi kiểm thư mục của bài này.
        let others = [recent(Path::new("/Volumes/o-ngu/sach.pdf"), "/Volumes/o-ngu/sach-vi"), recent(&root.join("khác.pdf"), &s(&root.join("khác-vi")))];
        let list = || others.iter().cloned().chain([mine.clone()]).collect::<Vec<_>>();
        let canonical = dunce::canonicalize(&raw).ok();
        assert_eq!(recent_entries_for(list(), Path::new(&raw), canonical.as_deref()), vec![mine.clone()]);
        // Dấu `/` cuối vẫn là cùng thư mục.
        assert_eq!(recent_entries_for(list(), Path::new(&format!("{raw}/")), canonical.as_deref()), vec![mine.clone()]);
        // Mục lưu dạng canonicalize, giao diện gửi đường dẫn khác dạng trỏ cùng chỗ.
        let alias = root.join("lối tắt-vi");
        symlink(&out, &alias).unwrap();
        assert_eq!(recent_entries_for(list(), &alias, dunce::canonicalize(&alias).ok().as_deref()), vec![mine.clone()]);
        // Thư mục không có mục nào: không còn ứng viên, phép kiểm từ chối như trước.
        let stray = translation(&root.join("lạ-vi"), Some("ok"));
        let none = recent_entries_for(list(), &stray, dunce::canonicalize(&stray).ok().as_deref());
        assert!(none.is_empty());
        assert!(check_out_dir(&s(&stray), recents::trusted(none, &[]).into_iter().map(|e| PathBuf::from(e.out_dir))).is_err());
        // Ứng viên vẫn qua đúng phép kiểm của thư viện: mục trỏ tới thư mục không suy ra từ PDF thì bị bỏ.
        let planted = recent(&root.join("giả.pdf"), &s(&stray));
        assert!(recents::trusted(recent_entries_for(vec![planted], &stray, None), &[]).is_empty());
        let dirs: Vec<PathBuf> = recents::trusted(recent_entries_for(list(), Path::new(&raw), canonical.as_deref()), &[]).into_iter().map(|e| PathBuf::from(e.out_dir)).collect();
        assert_eq!(check_out_dir(&raw, dirs).unwrap(), out);
    }

    #[test]
    #[cfg(unix)]
    fn strange_dirs_are_rejected() {
        let root = scratch("strange");
        let out = translation(&root.join("doc-vi"), Some("ok"));
        let known = || vec![out.clone(), PathBuf::from("/etc")];
        // /etc không có result.json, kể cả khi bị nhét vào danh sách đã biết.
        assert!(check_out_dir("/etc", known()).is_err());
        // Thư mục bình thường (như ~/Documents) không có result.json.
        let docs = root.join("Documents");
        fs::create_dir_all(&docs).unwrap();
        assert!(check_out_dir(&s(&docs), [docs.clone()]).unwrap_err().contains("thiếu result.json"));
        // Có result.json hợp lệ nhưng app chưa từng thấy.
        let other = translation(&root.join("other-vi"), Some("ok"));
        assert!(check_out_dir(&s(&other), known()).unwrap_err().contains("không phải thư mục bản dịch đã mở"));
        // `..` thoát khỏi thư mục đã biết sang thư mục lạ.
        assert!(check_out_dir(&format!("{}/../other-vi", s(&out)), known()).is_err());
        // Symlink nằm trong thư mục đã biết nhưng trỏ ra ngoài.
        symlink("/etc", out.join("ra-ngoai")).unwrap();
        assert!(check_out_dir(&s(&out.join("ra-ngoai")), known()).is_err());
        symlink(&other, out.join("sang-ban-khac")).unwrap();
        assert!(check_out_dir(&s(&out.join("sang-ban-khac")), known()).is_err());
        // Đường dẫn tương đối, rỗng, không tồn tại.
        for raw in ["", "doc-vi", "./doc-vi", "/khong/co/thu-muc-vi"] {
            assert!(check_out_dir(raw, known()).is_err(), "{raw:?}");
        }
        // Lần dịch hỏng, result.json hỏng, result.json là symlink.
        let failed = translation(&root.join("failed-vi"), Some("error"));
        assert!(check_out_dir(&s(&failed), [failed.clone()]).unwrap_err().contains("chưa thành công"));
        let broken = root.join("broken-vi");
        fs::create_dir_all(&broken).unwrap();
        fs::write(broken.join(RESULT_FILE), "{ hỏng").unwrap();
        assert!(check_out_dir(&s(&broken), [broken.clone()]).is_err());
        let linked = root.join("linked-vi");
        fs::create_dir_all(&linked).unwrap();
        symlink(out.join(RESULT_FILE), linked.join(RESULT_FILE)).unwrap();
        assert!(check_out_dir(&s(&linked), [linked.clone()]).is_err());
    }

    #[test]
    #[cfg(unix)]
    fn symlinked_known_dir_matches_after_canonicalize() {
        let root = scratch("symknown");
        let out = translation(&root.join("doc-vi"), Some("ok"));
        let alias = root.join("alias-vi");
        symlink(&out, &alias).unwrap();
        // Recents lưu đường dẫn qua symlink, webview gửi đường dẫn thật (và ngược lại).
        assert_eq!(check_out_dir(&s(&out), [alias.clone()]).unwrap(), out);
        assert_eq!(check_out_dir(&s(&alias), [out.clone()]).unwrap(), out);
    }

    #[test]
    fn known_dirs_ignore_relative_paths_and_dedupe() {
        let k = KnownDirs::default();
        let root = Path::new(if cfg!(windows) { "C:\\" } else { "/" });
        k.remember(Path::new("tuong-doi-vi"));
        k.remember(&root.join("a-vi"));
        k.remember(&root.join("a-vi"));
        assert_eq!(k.snapshot(), vec![root.join("a-vi")]);
        for i in 0..MAX_KNOWN_DIRS + 5 {
            k.remember(&root.join(format!("d{i}")));
        }
        assert_eq!(k.snapshot().len(), MAX_KNOWN_DIRS);
    }

    // ----- JSON -----

    #[test]
    fn json_files_round_trip_and_missing_gives_empty() {
        let dir = scratch("roundtrip");
        assert_eq!(load_json::<NotesFile>(&dir).unwrap(), NotesFile::empty());
        assert_eq!(load_json::<ChatFile>(&dir).unwrap(), ChatFile::empty());
        assert_eq!(load_json::<OverridesFile>(&dir).unwrap(), OverridesFile::empty());

        let mut done = highlight("h2");
        done.note = None;
        done.needs_review = Some(true);
        let notes = NotesFile { version: 2, highlights: vec![highlight("h1"), done] };
        save_json(&dir, &notes).unwrap();
        assert_eq!(load_json::<NotesFile>(&dir).unwrap(), notes);
        let text = fs::read_to_string(dir.join(NOTES_FILE)).unwrap();
        assert!(!text.contains("\"note\": null"), "trường tùy chọn trống không được ghi null");

        let chat = ChatFile {
            version: 1,
            messages: vec![
                ChatEntry { id: "m1".into(), role: ChatRole::User, content: "Câu hỏi?\n```json\n{\"a\":1}\n```".into(), paragraph_id: Some("p1".into()), quote: Some("trích".into()), created_at: "t".into() },
                ChatEntry { id: "m2".into(), role: ChatRole::Assistant, content: "Trả lời".into(), paragraph_id: None, quote: None, created_at: "t".into() },
            ],
        };
        save_json(&dir, &chat).unwrap();
        assert_eq!(load_json::<ChatFile>(&dir).unwrap(), chat);

        let mut items = BTreeMap::new();
        items.insert("p1-01-aaaaaa".to_string(), OverrideItem { source_key: "k1".into(), src_text: "Hello {v1}".into(), translation: "Xin chào {v1} <style id='2'>x</style>".into() });
        let overrides = OverridesFile { version: 1, items };
        save_json(&dir, &overrides).unwrap();
        assert_eq!(load_json::<OverridesFile>(&dir).unwrap(), overrides);
        // Lõi đọc được: dạng {"version":1,"items":{pid:{source_key,src_text,translation}}}.
        let raw: serde_json::Value = serde_json::from_str(&fs::read_to_string(dir.join(OVERRIDES_FILE)).unwrap()).unwrap();
        assert_eq!(raw["items"]["p1-01-aaaaaa"]["source_key"], "k1");
        assert!(leftovers(&dir).is_empty());
    }

    #[test]
    fn corrupt_file_is_reported_and_left_untouched_on_load() {
        let dir = scratch("corrupt");
        let path = dir.join(NOTES_FILE);
        fs::write(&path, "{ \"version\": 2, \"highlights\": [ hỏng").unwrap();
        let err = load_json::<NotesFile>(&dir).unwrap_err();
        assert!(err.contains("hỏng") && err.contains(NOTES_FILE), "{err}");
        assert_eq!(fs::read_to_string(&path).unwrap(), "{ \"version\": 2, \"highlights\": [ hỏng", "đọc không được sửa file");
        // Sai phiên bản, sai kiểu, trường lạ cũng là hỏng.
        for bad in [r#"{"version":1,"highlights":[]}"#, r#"{"version":3,"highlights":[]}"#, r#"{"version":2,"highlights":{}}"#, r#"{"version":2,"highlights":[],"x":1}"#, "[]"] {
            fs::write(&path, bad).unwrap();
            assert!(load_json::<NotesFile>(&dir).is_err(), "{bad}");
        }
        // Lưu (người dùng chủ động) khi file cũ hỏng: file cũ được giữ lại thành .bak, không mất.
        fs::write(&path, "{ hỏng").unwrap();
        save_json(&dir, &NotesFile::empty()).unwrap();
        assert_eq!(load_json::<NotesFile>(&dir).unwrap(), NotesFile::empty());
        let backups: Vec<_> = fs::read_dir(&dir).unwrap().filter_map(|e| e.ok()).filter(|e| e.file_name().to_string_lossy().starts_with("notes.json.hong-")).collect();
        assert_eq!(backups.len(), 1);
        assert_eq!(fs::read_to_string(backups[0].path()).unwrap(), "{ hỏng");
        // BOM ở đầu file (sửa tay bằng trình soạn thảo) vẫn đọc được.
        fs::write(&path, "\u{feff}{\"version\":2,\"highlights\":[]}").unwrap();
        assert_eq!(load_json::<NotesFile>(&dir).unwrap(), NotesFile::empty());
    }

    #[test]
    fn malformed_payloads_are_rejected_before_writing() {
        // Tauri deserialize tham số bằng serde: JSON sai dạng không thành struct được.
        for bad in [
            r#"{"version":2,"highlights":[{"id":"h"}]}"#,
            r#"{"version":2,"highlights":[{"id":"h","paragraph_id":"p","side":"left","page":1,"color":"yellow","rects":[],"text":"","offset":0,"created_at":"t"}]}"#,
            r#"{"version":2,"highlights":[{"id":"h","paragraph_id":"p","side":"src","page":1,"color":"yellow","rects":[[0,0,1]],"text":"","offset":0,"created_at":"t"}]}"#,
            r#"{"version":2,"highlights":[{"id":"h","paragraph_id":"p","side":"src","page":1,"color":"yellow","rects":[],"text":"","offset":1.5,"created_at":"t"}]}"#,
            r#"{"version":2,"highlights":[],"path":"/etc/passwd"}"#,
            // Thiếu màu, hay màu ngoài bốn màu.
            r#"{"version":2,"highlights":[{"id":"h","paragraph_id":"p","side":"src","page":1,"rects":[],"text":"","offset":0,"created_at":"t"}]}"#,
            r#"{"version":2,"highlights":[{"id":"h","paragraph_id":"p","side":"src","page":1,"color":"purple","rects":[],"text":"","offset":0,"created_at":"t"}]}"#,
        ] {
            assert!(serde_json::from_str::<NotesFile>(bad).is_err(), "{bad}");
        }
        assert!(serde_json::from_str::<ChatFile>(r#"{"version":1,"messages":[{"id":"m","role":"system","content":"x","created_at":"t"}]}"#).is_err());
        // Đúng kiểu nhưng sai luật: không ghi gì.
        let dir = scratch("malformed");
        assert!(save_json(&dir, &NotesFile { version: 1, highlights: vec![] }).unwrap_err().contains("version phải là 2"));
        assert!(save_json(&dir, &ChatFile { version: 2, messages: vec![] }).unwrap_err().contains("version phải là 1"));
        assert!(save_json(&dir, &OverridesFile { version: 2, items: BTreeMap::new() }).unwrap_err().contains("version phải là 1"));
        let mut h = highlight("h");
        h.page = 0;
        assert!(save_json(&dir, &NotesFile { version: 2, highlights: vec![h] }).is_err());
        assert!(save_json(&dir, &NotesFile { version: 2, highlights: vec![highlight(" ")] }).is_err());
        let mut items = BTreeMap::new();
        items.insert("p".to_string(), OverrideItem { source_key: "".into(), src_text: "".into(), translation: "x".into() });
        assert!(save_json(&dir, &OverridesFile { version: 1, items }).is_err());
        assert!(!dir.join(NOTES_FILE).exists() && !dir.join(OVERRIDES_FILE).exists());
        assert!(leftovers(&dir).is_empty());
    }

    #[test]
    fn highlight_without_paragraph_is_saved_like_the_app_writes_it() {
        // App lưu highlight ngoài mọi đoạn (hay khi chưa có bản đồ) với paragraph_id rỗng và offset -1 (state/notes.ts).
        let dir = scratch("nopara");
        let raw = r#"{"version":2,"highlights":[{"id":"h","paragraph_id":"","side":"dst","page":3,"color":"green","rects":[[0.1,0.1,0.2,0.2]],"text":"chữ","offset":-1,"created_at":"t"}]}"#;
        let notes: NotesFile = serde_json::from_str(raw).unwrap();
        save_json(&dir, &notes).unwrap();
        assert_eq!(load_json::<NotesFile>(&dir).unwrap(), notes);
        let mut bad = notes.clone();
        bad.highlights[0].offset = -2;
        assert!(save_json(&dir, &bad).unwrap_err().contains("offset"));
    }

    #[test]
    fn oversized_data_is_refused_both_ways() {
        let dir = scratch("size");
        let mut h = highlight("h");
        h.note = Some("x".repeat(MAX_FILE_BYTES as usize + 1));
        let err = save_json(&dir, &NotesFile { version: 2, highlights: vec![h] }).unwrap_err();
        assert!(err.contains("quá lớn"), "{err}");
        assert!(!dir.join(NOTES_FILE).exists());
        assert!(leftovers(&dir).is_empty());
        // File quá lớn trên đĩa: báo lỗi, không đọc.
        let f = fs::File::create(dir.join(CHAT_FILE)).unwrap();
        f.set_len(MAX_FILE_BYTES + 1).unwrap();
        assert!(load_json::<ChatFile>(&dir).unwrap_err().contains("quá lớn"));
    }

    #[test]
    fn notes_are_written_compactly_so_many_rects_stay_small() {
        let dir = scratch("compact");
        let mut h = highlight("nhiều-hình");
        h.rects = (0..500).map(|i| Box4([0.123456789, 0.2 + i as f64 / 10_000.0, 0.876543211, 0.3])).collect();
        let notes = NotesFile { version: 2, highlights: vec![h] };
        save_json(&dir, &notes).unwrap();
        let text = fs::read_to_string(dir.join(NOTES_FILE)).unwrap();
        // Pretty-print đặt mỗi số một dòng thụt lề (hơn 40 KB cho 500 hình); dạng gọn chừng một nửa.
        assert_eq!(text.lines().count(), 1, "một dòng JSON gọn");
        assert!(text.len() < 45_000, "{} byte", text.len());
        // So gần đúng: serde_json (không bật `float_roundtrip`) có thể đọc lại lệch bit cuối của số thực.
        let back = load_json::<NotesFile>(&dir).unwrap();
        assert_eq!(back.highlights.len(), 1);
        let (a, b) = (&back.highlights[0].rects, &notes.highlights[0].rects);
        assert_eq!(a.len(), 500);
        assert!(a.iter().zip(b).all(|(x, y)| x.iter().zip(y.iter()).all(|(p, q)| (p - q).abs() < 1e-12)));
    }

    #[test]
    fn failed_write_leaves_no_temp_file_and_keeps_old_content() {
        let dir = scratch("failwrite");
        save_json(&dir, &NotesFile { version: 2, highlights: vec![highlight("cũ")] }).unwrap();
        // Đích là một thư mục: rename thất bại sau khi đã ghi file tạm.
        let blocked = scratch("failwrite-dir");
        fs::create_dir_all(blocked.join(CHAT_FILE).join("x")).unwrap();
        assert!(save_json(&blocked, &ChatFile::empty()).is_err());
        assert!(leftovers(&blocked).is_empty());
        assert_eq!(load_json::<NotesFile>(&dir).unwrap().highlights[0].id, "cũ");
    }

    #[test]
    #[cfg(unix)]
    fn symlinked_sidecar_file_is_not_followed() {
        let dir = scratch("symfile");
        let secret = dir.join("bi-mat.txt");
        fs::write(&secret, "{\"version\":1,\"highlights\":[]}").unwrap();
        symlink(&secret, dir.join(NOTES_FILE)).unwrap();
        assert!(load_json::<NotesFile>(&dir).unwrap_err().contains("không phải file thường"));
        // Lưu thay chính symlink (dời sang .bak), không ghi qua symlink vào file đích của nó.
        save_json(&dir, &NotesFile { version: 2, highlights: vec![highlight("h")] }).unwrap();
        assert_eq!(fs::read_to_string(&secret).unwrap(), "{\"version\":1,\"highlights\":[]}");
        assert!(!dir.join(NOTES_FILE).symlink_metadata().unwrap().file_type().is_symlink());
    }

    #[test]
    #[cfg(unix)]
    fn read_limited_refuses_symlinks_fifos_and_oversized_files_without_hanging() {
        let dir = scratch("readlimited");
        assert_eq!(read_limited(&dir.join("khong-co.json"), 10).unwrap(), None);
        fs::write(dir.join("vua.json"), b"0123456789").unwrap();
        assert_eq!(read_limited(&dir.join("vua.json"), 10).unwrap().unwrap(), b"0123456789");
        assert!(read_limited(&dir.join("vua.json"), 9).unwrap_err().contains("quá lớn"));
        // Symlink tới file thường, symlink treo: không đi theo.
        symlink(dir.join("vua.json"), dir.join("lien-ket.json")).unwrap();
        assert!(read_limited(&dir.join("lien-ket.json"), 10).unwrap_err().contains("không phải file thường"));
        symlink(dir.join("mat-tich"), dir.join("treo.json")).unwrap();
        assert!(read_limited(&dir.join("treo.json"), 10).unwrap_err().contains("không phải file thường"));
        // Thư mục, FIFO (không có ai ghi: mở thường sẽ treo).
        fs::create_dir_all(dir.join("thu-muc.json")).unwrap();
        assert!(read_limited(&dir.join("thu-muc.json"), 10).unwrap_err().contains("không phải file thường"));
        let fifo = dir.join("ong.json");
        let c = std::ffi::CString::new(fifo.to_str().unwrap()).unwrap();
        // SAFETY: đường dẫn là chuỗi C hợp lệ trong thư mục tạm của test.
        assert_eq!(unsafe { libc::mkfifo(c.as_ptr(), 0o600) }, 0);
        assert!(read_limited(&fifo, 10).unwrap_err().contains("không phải file thường"));
    }

    #[test]
    fn concurrent_writers_never_corrupt_the_file() {
        let dir = scratch("concurrent");
        let a = NotesFile { version: 2, highlights: (0..200).map(|i| highlight(&format!("a{i}"))).collect() };
        let b = NotesFile { version: 2, highlights: (0..150).map(|i| highlight(&format!("b{i}"))).collect() };
        let handles: Vec<_> = [a.clone(), b.clone()]
            .into_iter()
            .map(|notes| {
                let dir = dir.clone();
                std::thread::spawn(move || {
                    for _ in 0..40 {
                        save_json(&dir, &notes).unwrap();
                        let now = load_json::<NotesFile>(&dir).expect("file luôn đọc được giữa các lần ghi");
                        assert!(now.highlights.len() == 200 || now.highlights.len() == 150);
                    }
                })
            })
            .collect();
        for h in handles {
            h.join().unwrap();
        }
        let last = load_json::<NotesFile>(&dir).unwrap();
        assert!(last == a || last == b);
        assert!(leftovers(&dir).is_empty());
        assert!(!fs::read_dir(&dir).unwrap().any(|e| e.unwrap().file_name().to_string_lossy().contains(".bak")));
    }

    // ----- glossary-user.csv -----

    fn term(s: &str, t: &str) -> UserTerm {
        UserTerm { source: s.into(), target: t.into() }
    }

    #[test]
    fn glossary_round_trips_tricky_cells() {
        let dir = scratch("glossary");
        assert!(load_glossary_file(&dir).unwrap().is_empty());
        let terms = vec![
            term("self-attention", "tự chú ý"),
            term("encoder, decoder", "bộ mã hóa, bộ giải mã"),
            term("the \"BERT\" model", "mô hình \"BERT\""),
            term("multi\nline", "nhiều\r\ndòng"),
            term("Đ ư ợ c", "tiếng Việt có dấu ỡ ữ"),
        ];
        save_glossary_file(&dir, &terms).unwrap();
        assert_eq!(load_glossary_file(&dir).unwrap(), terms);
        let raw = fs::read_to_string(dir.join(USER_GLOSSARY_FILE)).unwrap();
        assert!(raw.starts_with("source,target,tgt_lng\r\nself-attention,tự chú ý,vi\r\n"), "{raw}");
        assert!(raw.contains("\"encoder, decoder\",\"bộ mã hóa, bộ giải mã\",vi"));
        assert!(raw.contains("\"the \"\"BERT\"\" model\""));
        assert!(leftovers(&dir).is_empty());
    }

    #[test]
    fn glossary_reads_python_and_excel_variants() {
        // BOM, \n thay \r\n, cột theo thứ tự khác, dòng trống, dòng thiếu bản dịch, khoảng trắng thừa.
        let text = "\u{feff}tgt_lng,target,source\n\nvi,  tự chú ý ,self-attention\nvi,,bỏ qua\n\"vi\",\"a, b\",\"x\"\"y\"\n";
        assert_eq!(parse_user_glossary(text.as_bytes()).unwrap(), vec![term("self-attention", "tự chú ý"), term("x\"y", "a, b")]);
        assert!(parse_user_glossary(b"").unwrap().is_empty());
        assert!(parse_user_glossary("source,target,tgt_lng\r\n".as_bytes()).unwrap().is_empty());
        // Không có dòng kết thúc ở cuối file.
        assert_eq!(parse_user_glossary(b"source,target\nlayer,l\xe1\xbb\x9bp").unwrap(), vec![term("layer", "lớp")]);
        // Hỏng: thiếu cột, ngoặc kép không đóng, không phải UTF-8.
        assert!(parse_user_glossary(b"src,dst\na,b\n").unwrap_err().contains("thiếu cột"));
        assert!(parse_user_glossary(b"source,target\n\"a,b\n").is_err());
        assert!(parse_user_glossary(b"source,target\n\xff\xfe,x\n").is_err());
    }

    #[test]
    fn glossary_rejects_empty_terms_and_corrupt_file_is_kept() {
        let dir = scratch("glossary-bad");
        assert!(save_glossary_file(&dir, &[term("  ", "x")]).is_err());
        assert!(save_glossary_file(&dir, &[term("x", "")]).is_err());
        assert!(!dir.join(USER_GLOSSARY_FILE).exists());
        fs::write(dir.join(USER_GLOSSARY_FILE), "source,target\n\"không đóng").unwrap();
        assert!(load_glossary_file(&dir).unwrap_err().contains("hỏng"));
        assert_eq!(fs::read_to_string(dir.join(USER_GLOSSARY_FILE)).unwrap(), "source,target\n\"không đóng");
    }

    // ----- paragraphs.json -----

    #[test]
    fn paragraph_map_is_read_only_and_checked() {
        let dir = scratch("parmap");
        assert_eq!(load_map_file(&dir).unwrap(), None);
        let map = serde_json::json!({"version": 1, "source_pdf": "a.pdf", "run_started_at": "t", "paragraphs": [{"id": "p1-01-aaaaaa", "page": 1}]});
        fs::write(dir.join(PARAGRAPHS_FILE), map.to_string()).unwrap();
        assert_eq!(load_map_file(&dir).unwrap(), Some(map));
        fs::write(dir.join(PARAGRAPHS_FILE), r#"{"version":2,"paragraphs":[]}"#).unwrap();
        assert!(load_map_file(&dir).is_err());
        fs::write(dir.join(PARAGRAPHS_FILE), "không phải json").unwrap();
        assert!(load_map_file(&dir).unwrap_err().contains("hỏng"));
    }

    // ----- mốc dựng lại -----

    #[test]
    #[cfg(unix)]
    fn rebuild_baseline_reads_core_files_leniently() {
        let dir = scratch("baseline");
        assert_eq!(load_baseline(&dir).unwrap(), RebuildBaseline { applied: None, memory: None });
        // Đúng dạng lõi ghi (edits.save_applied, memory.save).
        fs::write(dir.join(APPLIED_FILE), r#"{"self-attention": {"source": "Self-Attention", "target": "tự chú ý"}, "hỏng": {"source": 1}}"#).unwrap();
        fs::write(dir.join(MEMORY_FILE), r#"{"version": 1, "items": {"abc": {"src": "Hello {v1}", "out": "Xin chào {v1}"}, "x": {"src": "y"}}}"#).unwrap();
        let b = load_baseline(&dir).unwrap();
        assert_eq!(b.applied, Some(vec![term("Self-Attention", "tự chú ý")]));
        assert_eq!(b.memory, Some(BTreeMap::from([("abc".to_string(), "Xin chào {v1}".to_string())])));
        // Hỏng hoặc sai phiên bản: coi như chưa có, không lỗi.
        fs::write(dir.join(APPLIED_FILE), "[1, 2]").unwrap();
        fs::write(dir.join(MEMORY_FILE), r#"{"version": 2, "items": {}}"#).unwrap();
        assert_eq!(load_baseline(&dir).unwrap(), RebuildBaseline { applied: None, memory: None });
        fs::write(dir.join(MEMORY_FILE), "{ hỏng").unwrap();
        assert_eq!(load_baseline(&dir).unwrap().memory, None);
        // Symlink không được đi theo.
        fs::remove_file(dir.join(APPLIED_FILE)).unwrap();
        let secret = dir.join("ngoai.json");
        fs::write(&secret, r#"{"a": {"source": "a", "target": "b"}}"#).unwrap();
        symlink(&secret, dir.join(APPLIED_FILE)).unwrap();
        assert_eq!(load_baseline(&dir).unwrap().applied, None);
    }

    // ----- notes.json phiên bản 2 -----

    #[test]
    fn notes_v2_round_trip_with_colors_and_v1_is_unreadable_without_being_overwritten() {
        let dir = scratch("notesv2");
        let mut blue = highlight("xanh");
        blue.color = HighlightColor::Blue;
        let notes = NotesFile { version: 2, highlights: vec![highlight("vàng"), blue] };
        save_json(&dir, &notes).unwrap();
        assert_eq!(load_json::<NotesFile>(&dir).unwrap(), notes);
        let raw: serde_json::Value = serde_json::from_str(&fs::read_to_string(dir.join(NOTES_FILE)).unwrap()).unwrap();
        assert_eq!((raw["version"].as_u64(), raw["highlights"][1]["color"].as_str()), (Some(2), Some("blue")));
        // Ghi chú phiên bản 1 (chưa có màu): báo không đọc được, file còn nguyên.
        let old = r#"{"version":1,"highlights":[{"id":"h","paragraph_id":"p","side":"src","page":1,"rects":[],"text":"x","offset":0,"created_at":"t"}]}"#;
        fs::write(dir.join(NOTES_FILE), old).unwrap();
        let err = load_json::<NotesFile>(&dir).unwrap_err();
        assert!(err.contains("hỏng") && err.contains("không ghi đè"), "{err}");
        assert_eq!(fs::read_to_string(dir.join(NOTES_FILE)).unwrap(), old);
        // chat.json và overrides.json vẫn là phiên bản 1.
        save_json(&dir, &ChatFile::empty()).unwrap();
        assert!(fs::read_to_string(dir.join(CHAT_FILE)).unwrap().contains("\"version\":1"));
        assert_eq!(OverridesFile::empty().version, 1);
    }

    // ----- review.jsonl -----

    fn fixture(name: &str) -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures").join(name)
    }

    /// Bản sao của một thư mục mẫu trong thư mục tạm (để thêm symlink, FIFO, file quá cỡ).
    fn copy_fixture(name: &str, scratch_name: &str) -> PathBuf {
        let dir = scratch(scratch_name);
        for entry in fs::read_dir(fixture(name)).unwrap() {
            let entry = entry.unwrap();
            fs::copy(entry.path(), dir.join(entry.file_name())).unwrap();
        }
        dir
    }

    #[test]
    fn review_keeps_current_runs_and_the_newest_line_per_source_key() {
        let rows = load_review_file(&fixture("review/bai-bao-vi")).unwrap();
        let keys: Vec<_> = rows.iter().map(|r| (r.source_key.as_str(), r.run_id.as_str())).collect();
        // k-old thuộc lần chạy không còn trong run_ids; dòng items và dòng hỏng bị bỏ; k1 lấy dòng của lần dựng lại.
        assert_eq!(keys, [("k2", "20261028T091500-a1b2c3"), ("k1", "20261102T140000-d4e5f6")]);
        assert_eq!(rows[0].status, ReviewStatus::Rejected);
        assert_eq!(rows[0].reason.as_deref(), Some("mất placeholder {v1}"));
        assert_eq!(rows[1].final_text.as_deref(), Some("Mô hình được tiền huấn luyện"));
        let out = serde_json::to_value(&rows[1]).unwrap();
        assert_eq!(out["final"], "Mô hình được tiền huấn luyện");
        assert!(out.get("reason").is_none(), "trường trống không gửi");
    }

    #[test]
    fn review_without_log_or_run_ids_is_empty() {
        let dir = copy_fixture("review/bai-bao-vi", "review-empty");
        fs::remove_file(dir.join(REVIEW_FILE)).unwrap();
        assert!(load_review_file(&dir).unwrap().is_empty());
        let dir = copy_fixture("review/bai-bao-vi", "review-noids");
        fs::write(dir.join(RESULT_FILE), r#"{"status":"ok","finished_at":"t"}"#).unwrap();
        assert!(load_review_file(&dir).unwrap().is_empty());
    }

    #[test]
    #[cfg(unix)]
    fn review_refuses_oversized_symlinked_and_fifo_logs() {
        let dir = copy_fixture("review/bai-bao-vi", "review-big");
        let f = fs::OpenOptions::new().write(true).open(dir.join(REVIEW_FILE)).unwrap();
        f.set_len(MAX_LOG_BYTES + 1).unwrap();
        assert!(load_review_file(&dir).unwrap_err().contains("quá lớn"));

        let dir = copy_fixture("review/bai-bao-vi", "review-link");
        let outside = dir.join("ngoai.jsonl");
        fs::rename(dir.join(REVIEW_FILE), &outside).unwrap();
        symlink(&outside, dir.join(REVIEW_FILE)).unwrap();
        assert!(load_review_file(&dir).unwrap_err().contains("không phải file thường"));

        let dir = copy_fixture("review/bai-bao-vi", "review-fifo");
        fs::remove_file(dir.join(REVIEW_FILE)).unwrap();
        let c = std::ffi::CString::new(dir.join(REVIEW_FILE).to_str().unwrap()).unwrap();
        // SAFETY: đường dẫn là chuỗi C hợp lệ trong thư mục tạm của test.
        assert_eq!(unsafe { libc::mkfifo(c.as_ptr(), 0o600) }, 0);
        assert!(load_review_file(&dir).unwrap_err().contains("không phải file thường"));
    }

    // ----- runs.jsonl -----

    #[test]
    fn parse_runs_reads_lines_with_and_without_source_lang() {
        let base = r#""run_id":"r1","kind":"translate","status":"ok","started_at":"2026-11-27T10:00:00+07:00","finished_at":"2026-11-27T10:05:00+07:00","model":"m","review_model":"m","pages":"1-4","page_count":4,"chars":12889,"usage":{},"cost_usd":0.05,"timing":{"translate_s":70.0},"reviewed_items":3,"changed_items":1"#;
        let bytes = format!("{{{base}}}\n{{\"source_lang\":\"ja\",{base}}}\n{{\"source_lang\":null,{base}}}\n").into_bytes();
        let runs = parse_runs(&bytes);
        assert_eq!(runs.len(), 3, "dòng cũ không có source_lang vẫn đọc được");
        assert_eq!(runs[0].source_lang, None);
        assert_eq!(runs[1].source_lang.as_deref(), Some("ja"));
        assert_eq!(runs[2].source_lang, None);
        let json = serde_json::to_string(&runs[0]).unwrap();
        assert!(!json.contains("source_lang"), "dòng cũ không được thêm khóa khi gửi cho webview: {json}");
        assert!(serde_json::to_string(&runs[1]).unwrap().contains("\"source_lang\":\"ja\""));
    }

    fn library_entry(pdf: &str, out_dir: &Path) -> recents::RecentEntry {
        recents::RecentEntry {
            pdf: pdf.into(),
            out_dir: s(out_dir),
            date: "d".into(),
            total_pages: None,
            model: None,
            pages: None,
            status: recents::RecentStatus::Ok,
            opened_at: "o".into(),
            last_page: None,
            last_read_at: None,
            title: None,
            title_vi: None,
        }
    }

    #[test]
    fn run_stats_gather_translate_rebuild_append_and_failed_runs() {
        let cache = RunStatsCache::default();
        let entries = [library_entry("/a/bai-bao.pdf", &fixture("run-stats/bai-bao-vi")), library_entry("/a/sach.pdf", &fixture("run-stats/sach-vi"))];
        let stats = collect_run_stats(&entries, &cache);
        assert_eq!(stats.skipped, 0);
        let kinds: Vec<_> = stats.runs.iter().map(|r| (r.pdf.as_str(), r.run.kind, r.run.status)).collect();
        assert_eq!(
            kinds,
            [
                ("/a/bai-bao.pdf", RunKind::Translate, RunStatus::Ok),
                ("/a/bai-bao.pdf", RunKind::Rebuild, RunStatus::Ok),
                ("/a/sach.pdf", RunKind::Translate, RunStatus::Ok),
                ("/a/sach.pdf", RunKind::Append, RunStatus::Error),
                ("/a/sach.pdf", RunKind::Append, RunStatus::Ok),
            ],
            "dòng hỏng bị bỏ"
        );
        let failed = &stats.runs[3].run;
        assert_eq!((failed.cost_usd, failed.timing["translate_s"]), (Some(0.08), None));
        assert_eq!(stats.runs[4].run.review_model, None);
        let out = serde_json::to_value(&stats.runs[0]).unwrap();
        assert_eq!((out["pdf"].as_str(), out["kind"].as_str(), out["usage"]["review"]["cost_usd"].as_f64()), (Some("/a/bai-bao.pdf"), Some("translate"), Some(0.13)));
    }

    #[test]
    #[cfg(unix)]
    fn run_stats_skip_unreadable_ledgers_and_follow_appends() {
        let cache = RunStatsCache::default();
        let live = copy_fixture("run-stats/bai-bao-vi", "runs-live");
        let linked = scratch("runs-link");
        symlink(fixture("run-stats/sach-vi/runs.jsonl"), linked.join(RUNS_FILE)).unwrap();
        let empty = scratch("runs-none");
        let entries = [library_entry("/a.pdf", &live), library_entry("/b.pdf", &linked), library_entry("/c.pdf", &empty), library_entry("/d.pdf", &live)];
        let first = collect_run_stats(&entries, &cache);
        assert_eq!((first.runs.len(), first.skipped), (2, 1), "symlink bị bỏ qua, thư mục chưa có sổ không tính, thư mục trùng đọc một lần");
        // Lõi ghi nối thêm một dòng: lần đọc sau thấy dòng mới (cỡ file đổi), không dùng bản nhớ cũ.
        let line = fs::read_to_string(fixture("run-stats/sach-vi/runs.jsonl")).unwrap().lines().next().unwrap().to_string();
        let mut f = fs::OpenOptions::new().append(true).open(live.join(RUNS_FILE)).unwrap();
        writeln!(f, "{line}").unwrap();
        assert_eq!(collect_run_stats(&entries, &cache).runs.len(), 3);
    }

    // ----- packages/contracts corpus: same decisions and same bytes as the hand-written types had -----

    use crate::contract_corpus::{assert_decisions, assert_in_order, files, lines, schema_order, Keys};

    /// Bytes `save_json` writes for `bytes` once parsed (the corpus files are formatted like the app writes them).
    fn rewritten<T: SidecarJson>(bytes: &[u8], scratch_name: &str) -> Vec<u8> {
        let dir = scratch(scratch_name);
        save_json(&dir, &parse_json::<T>(bytes).unwrap()).unwrap();
        fs::read(dir.join(T::FILE)).unwrap()
    }

    #[test]
    fn app_written_corpus_files_are_rewritten_byte_for_byte() {
        for (name, bytes) in files("corpus/notes") {
            assert_eq!(String::from_utf8(rewritten::<NotesFile>(&bytes, "bytes-notes")).unwrap(), String::from_utf8(bytes).unwrap(), "notes/{name}");
        }
        for (name, bytes) in files("corpus/chat") {
            assert_eq!(String::from_utf8(rewritten::<ChatFile>(&bytes, "bytes-chat")).unwrap(), String::from_utf8(bytes).unwrap(), "chat/{name}");
        }
        for (name, bytes) in files("corpus/overrides") {
            assert_eq!(String::from_utf8(rewritten::<OverridesFile>(&bytes, "bytes-overrides")).unwrap(), String::from_utf8(bytes).unwrap(), "overrides/{name}");
        }
    }

    /// What the web UI sends, keys in any order: the file always gets the same bytes.
    #[test]
    fn saved_notes_chat_and_overrides_have_fixed_bytes() {
        let notes = r#"{"highlights":[{"created_at":"2026-11-21T10:00:00+07:00","note":"ghi chú có <b>HTML</b> và 😀","offset":17,"text":"tự chú ý, \"đa đầu\"\nxuống dòng","rects":[[0.1,0.2,0.3,0.25],[0.1,0.26,0.5,0.3]],"color":"yellow","page":2,"side":"dst","paragraph_id":"p1-01-aaaaaa","id":"h1"},{"needs_review":true,"id":"h2","paragraph_id":"","side":"src","page":1,"color":"red","rects":[[0,0,1,1]],"text":"","offset":-1,"created_at":"t"}],"version":2}"#;
        let expected = "{\"version\":2,\"highlights\":[{\"id\":\"h1\",\"paragraph_id\":\"p1-01-aaaaaa\",\"side\":\"dst\",\"page\":2,\"color\":\"yellow\",\"rects\":[[0.1,0.2,0.3,0.25],[0.1,0.26,0.5,0.3]],\"text\":\"tự chú ý, \\\"đa đầu\\\"\\nxuống dòng\",\"offset\":17,\"note\":\"ghi chú có <b>HTML</b> và 😀\",\"created_at\":\"2026-11-21T10:00:00+07:00\"},{\"id\":\"h2\",\"paragraph_id\":\"\",\"side\":\"src\",\"page\":1,\"color\":\"red\",\"rects\":[[0.0,0.0,1.0,1.0]],\"text\":\"\",\"offset\":-1,\"created_at\":\"t\",\"needs_review\":true}]}\n";
        assert_eq!(String::from_utf8(rewritten::<NotesFile>(notes.as_bytes(), "fixed-notes")).unwrap(), expected);
        let chat = r#"{"messages":[{"created_at":"t","quote":"trích","paragraph_id":"p1","content":"Câu hỏi?\n```json\n{\"a\":1}\n```","role":"user","id":"m1"},{"role":"assistant","id":"m2","content":"Trả lời","created_at":"t"}],"version":1}"#;
        let expected = "{\"version\":1,\"messages\":[{\"id\":\"m1\",\"role\":\"user\",\"content\":\"Câu hỏi?\\n```json\\n{\\\"a\\\":1}\\n```\",\"paragraph_id\":\"p1\",\"quote\":\"trích\",\"created_at\":\"t\"},{\"id\":\"m2\",\"role\":\"assistant\",\"content\":\"Trả lời\",\"created_at\":\"t\"}]}\n";
        assert_eq!(String::from_utf8(rewritten::<ChatFile>(chat.as_bytes(), "fixed-chat")).unwrap(), expected);
        let overrides = r#"{"items":{"p2":{"translation":"Hai","src_text":"Two","source_key":"k2"},"p1":{"translation":"Xin chào {v1} <style id='2'>x</style>","source_key":"k1","src_text":"Hello {v1}"}},"version":1}"#;
        let expected = "{\"version\":1,\"items\":{\"p1\":{\"source_key\":\"k1\",\"src_text\":\"Hello {v1}\",\"translation\":\"Xin chào {v1} <style id='2'>x</style>\"},\"p2\":{\"source_key\":\"k2\",\"src_text\":\"Two\",\"translation\":\"Hai\"}}}\n";
        assert_eq!(String::from_utf8(rewritten::<OverridesFile>(overrides.as_bytes(), "fixed-overrides")).unwrap(), expected);
    }

    #[test]
    fn saved_files_follow_the_key_order_of_the_schemas() {
        let notes = Keys::parse(&rewritten::<NotesFile>(&files("corpus/notes")["current.json"], "order-notes"));
        assert_in_order(&notes, &schema_order("notes", None), "notes.json");
        let item_order = schema_order("notes", Some("Highlight"));
        notes.get("highlights").items().iter().for_each(|h| assert_in_order(h, &item_order, "a highlight"));
        let chat = Keys::parse(&rewritten::<ChatFile>(&files("corpus/chat")["current.json"], "order-chat"));
        assert_in_order(&chat, &schema_order("chat", None), "chat.json");
        let item_order = schema_order("chat", Some("ChatEntry"));
        chat.get("messages").items().iter().for_each(|m| assert_in_order(m, &item_order, "a chat message"));
        let overrides = Keys::parse(&rewritten::<OverridesFile>(&files("corpus/overrides")["current.json"], "order-overrides"));
        assert_in_order(&overrides, &schema_order("overrides", None), "overrides.json");
        let item_order = schema_order("overrides", Some("OverrideItem"));
        match overrides.get("items") {
            Keys::Object(items) => items.iter().for_each(|(_, item)| assert_in_order(item, &item_order, "an override")),
            other => panic!("items: {other:?}"),
        }
    }

    #[test]
    fn app_file_parsers_accept_and_refuse_the_corpus_like_before() {
        let ok = |b: &[u8]| parse_json::<NotesFile>(b).is_ok();
        assert_decisions("corpus/notes", &[("current.json", true), ("empty.json", true)], ok);
        assert_decisions("corpus/notes/readable", &[("one-broken-item.json", false), ("v1.json", false)], ok);
        let refused = [
            "fractional-page.json",
            "missing-created-at.json",
            "negative-page.json",
            "offset-below-minus-one.json",
            "three-number-box.json",
            "unknown-color.json",
            "unknown-key.json",
            "unknown-side.json",
            "unknown-top-key.json",
            "version-string.json",
        ];
        assert_decisions("corpus-invalid/notes", &refused.map(|n| (n, false)), ok);
        // `offset` below -1 has the shape of an `i64`: only the hand-written rule refuses it.
        let below = &files("corpus-invalid/notes")["offset-below-minus-one.json"];
        assert!(serde_json::from_slice::<NotesFile>(below).is_ok() && parse_json::<NotesFile>(below).unwrap_err().contains("offset"));

        let ok = |b: &[u8]| parse_json::<ChatFile>(b).is_ok();
        assert_decisions("corpus/chat", &[("current.json", true), ("empty.json", true)], ok);
        assert_decisions("corpus/chat/readable", &[("one-broken-item.json", false)], ok);
        let refused = ["missing-content.json", "negative-version.json", "unknown-key.json", "unknown-role.json"];
        assert_decisions("corpus-invalid/chat", &refused.map(|n| (n, false)), ok);

        let ok = |b: &[u8]| parse_json::<OverridesFile>(b).is_ok();
        assert_decisions("corpus/overrides", &[("current.json", true), ("empty.json", true)], ok);
        assert_decisions("corpus/overrides/readable", &[("one-broken-item.json", false)], ok);
        let refused = ["items-array.json", "missing-src-text.json", "unknown-key.json", "version-string.json"];
        assert_decisions("corpus-invalid/overrides", &refused.map(|n| (n, false)), ok);
    }

    /// Files of `rel` copied, one at a time, into a translation directory as `name`; `decide` sees the directory.
    fn in_dir<T>(name: &str, scratch_name: &str, decide: impl Fn(&Path) -> T) -> impl Fn(&[u8]) -> T {
        let dir = scratch(scratch_name);
        let name = name.to_string();
        move |bytes| {
            fs::write(dir.join(&name), bytes).unwrap();
            decide(&dir)
        }
    }

    #[test]
    fn core_written_files_are_read_leniently_like_before() {
        // paragraphs.json: passed through after checking `version` 1 and the `paragraphs` array only.
        let map = || in_dir(PARAGRAPHS_FILE, "corpus-map", |d| load_map_file(d).map(|v| v.is_some()).unwrap_or(false));
        assert_decisions("corpus/paragraphs", &[("current.json", true), ("older-no-layout-label-book-rev.json", true)], map());
        assert_decisions("corpus/paragraphs/readable", &[("one-broken-record.json", true)], map());
        let decided = [("page-zero.json", true), ("paragraphs-object.json", false), ("unknown-kind.json", true), ("version-string.json", false)];
        assert_decisions("corpus-invalid/paragraphs", &decided, map());

        // result.json: only `status` decides whether the directory is usable; `run_ids` only feeds the review filter.
        let usable = || in_dir(RESULT_FILE, "corpus-result", |d| (check_result_ok(d).is_ok(), current_run_ids(d).map(|ids| ids.len()).ok()));
        let decided = [
            ("append.json", (true, Some(2))),
            ("cancelled.json", (false, Some(1))),
            ("error.json", (false, Some(1))),
            ("image-pages.json", (true, Some(1))),
            ("ok.json", (true, Some(1))),
            ("older-no-segments-source-lang-run-ids.json", (true, Some(0))),
            ("rebuild-nothing.json", (true, Some(2))),
            ("rebuild.json", (true, Some(2))),
            ("scan-figures.json", (true, Some(1))),
            ("step-errors.json", (true, Some(1))),
        ];
        assert_decisions("corpus/result", &decided, usable());
        assert_decisions("corpus/result/readable", &[("no-status.json", (false, Some(0)))], usable());
        let decided = [
            ("pages-number.json", (true, Some(1))),
            ("run-ids-string.json", (true, Some(0))),
            ("three-number-figure-box.json", (true, Some(1))),
            ("unknown-status.json", (false, Some(1))),
        ];
        assert_decisions("corpus-invalid/result", &decided, usable());

        // runs.jsonl: lines kept out of all lines.
        let kept = |b: &[u8]| (parse_runs(b).len(), lines(b).len());
        assert_decisions("corpus/runs", &[("current.jsonl", (3, 3)), ("older-no-source-lang.jsonl", (1, 1))], kept);
        assert_decisions("corpus/runs/readable", &[("one-broken-line.jsonl", (2, 4))], kept);
        let refused = ["missing-usage.jsonl", "negative-page-count.jsonl", "null-chars.jsonl", "unknown-kind.jsonl"];
        assert_decisions("corpus-invalid/runs", &refused.map(|n| (n, (0, 1))), kept);

        // review.jsonl: lines kept one at a time, every run counted as current.
        let kept = |b: &[u8]| {
            let ids: HashSet<String> = lines(b).iter().filter_map(|l| serde_json::from_slice::<serde_json::Value>(l).ok()?.get("run_id")?.as_str().map(String::from)).collect();
            lines(b).iter().map(|l| parse_review(l, &ids).len()).collect::<Vec<_>>()
        };
        assert_decisions("corpus/review", &[("current.jsonl", vec![0, 1, 1, 1])], kept);
        assert_decisions("corpus/review/readable", &[("older-and-broken.jsonl", vec![0, 0, 0, 1])], kept);
        assert_decisions("corpus-invalid/review", &[("missing-source-key.jsonl", vec![0]), ("unknown-status.jsonl", vec![0])], kept);

        // translations.json and glossary-user.applied.json: whole file or nothing for the frame, item by item inside.
        let memory = |b: &[u8]| parse_memory(b).map(|m| m.len());
        assert_decisions("corpus/translations", &[("current.json", Some(2)), ("older-no-source-lang.json", Some(2))], memory);
        assert_decisions("corpus/translations/readable", &[("one-broken-item.json", Some(2))], memory);
        assert_decisions("corpus-invalid/translations", &[("items-array.json", None), ("version-string.json", None)], memory);
        let applied = |b: &[u8]| parse_applied(b).map(|t| t.len());
        assert_decisions("corpus/glossary-user-applied", &[("current.json", Some(2)), ("empty.json", Some(0))], applied);
        assert_decisions("corpus/glossary-user-applied/readable", &[("one-broken-item.json", Some(2))], applied);
        assert_decisions("corpus-invalid/glossary-user-applied", &[("array.json", None), ("item-string.json", Some(0))], applied);
        // An applied item given as an array is not a term (the old key lookup never read arrays either).
        assert_eq!(parse_applied(br#"{"a": ["Self-Attention", "t"], "b": {"source": "s", "target": "t", "x": 1}}"#), Some(vec![term("s", "t")]));
    }

    /// The web UI's payloads go through the same generated types (Tauri deserializes from a JSON value): the negative corpus
    /// never reaches the disk.
    #[test]
    fn negative_corpus_payloads_are_refused_before_writing() {
        fn refused<T: SidecarJson>(rel: &str) {
            for (name, bytes) in files(rel) {
                let value: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
                let checked = serde_json::from_value::<T>(value).map_err(|e| e.to_string()).and_then(|v| v.validate());
                assert!(checked.is_err(), "{rel}/{name}");
                let dir = scratch("negative-save");
                if let Ok(v) = serde_json::from_slice::<T>(&bytes) {
                    assert!(save_json(&dir, &v).is_err() && !dir.join(T::FILE).exists(), "{rel}/{name}");
                }
            }
        }
        refused::<NotesFile>("corpus-invalid/notes");
        refused::<NotesFile>("corpus/notes/readable");
        refused::<ChatFile>("corpus-invalid/chat");
        refused::<ChatFile>("corpus/chat/readable");
        refused::<OverridesFile>("corpus-invalid/overrides");
        refused::<OverridesFile>("corpus/overrides/readable");
    }

    #[test]
    fn load_replies_carry_the_file_bytes() {
        for (name, bytes) in files("corpus/notes") {
            let reply = serde_json::to_string(&InFileOrder(parse_json::<NotesFile>(&bytes).unwrap())).unwrap() + "\n";
            assert_eq!(reply.as_bytes(), &bytes[..], "notes/{name}");
        }
        for (name, bytes) in files("corpus/chat") {
            let reply = serde_json::to_string(&InFileOrder(parse_json::<ChatFile>(&bytes).unwrap())).unwrap() + "\n";
            assert_eq!(reply.as_bytes(), &bytes[..], "chat/{name}");
        }
        for (name, bytes) in files("corpus/overrides") {
            let reply = serde_json::to_string(&InFileOrder(parse_json::<OverridesFile>(&bytes).unwrap())).unwrap() + "\n";
            assert_eq!(reply.as_bytes(), &bytes[..], "overrides/{name}");
        }
    }

    /// Every line of the corpus, as hand-written and as generated type: accepted by both or by neither.
    fn same_lines_accepted<Mine: DeserializeOwned, Theirs: DeserializeOwned>(dirs: &[&str]) {
        let mut compared = 0;
        for rel in dirs {
            for (name, bytes) in files(rel) {
                for line in lines(&bytes) {
                    let (mine, theirs) = (serde_json::from_slice::<Mine>(line).is_ok(), serde_json::from_slice::<Theirs>(line).is_ok());
                    assert_eq!(mine, theirs, "{rel}/{name}: {}", String::from_utf8_lossy(line));
                    compared += 1;
                }
            }
        }
        assert!(compared >= 8, "{compared} lines");
    }

    /// `RunRecord` and `ReviewEntry` stay hand-written (see their docs); they must read what the schema's types read, and
    /// differ only where the doc says.
    #[test]
    fn hand_written_log_lines_read_the_corpus_like_the_generated_types() {
        use crate::contracts::{review, runs};
        same_lines_accepted::<RunRecord, runs::RunRecord>(&["corpus/runs", "corpus/runs/readable", "corpus-invalid/runs"]);
        same_lines_accepted::<ReviewEntry, review::ReviewEntry>(&["corpus/review", "corpus/review/readable", "corpus-invalid/review"]);

        let line = String::from_utf8(lines(&files("corpus/runs")["current.jsonl"])[1].to_vec()).unwrap();
        // Unknown source language: kept and forwarded as written, where the generated enum refuses the line.
        let other = line.replace(r#""source_lang": "ja""#, r#""source_lang": "fr""#);
        assert_ne!(other, line);
        assert_eq!(parse_runs(other.as_bytes())[0].source_lang.as_deref(), Some("fr"));
        assert!(serde_json::from_str::<runs::RunRecord>(&other).is_err());
        // The web UI gets null for an unknown model or cost, not a missing key.
        let ipc = serde_json::to_value(&parse_runs(line.as_bytes())[0]).unwrap();
        assert!(ipc["review_model"].is_null() && ipc.as_object().unwrap().contains_key("review_model"));
        assert!(ipc["usage"]["draft"].as_object().unwrap().contains_key("cost_usd") && ipc.as_object().unwrap().contains_key("cost_usd"));
        let generated = serde_json::to_value(serde_json::from_str::<runs::RunRecord>(&line).unwrap()).unwrap();
        assert!(!generated.as_object().unwrap().contains_key("review_model"), "why RunRecord is not the generated type");

        // `src_chars` is ignored by the review reader, whatever its value; the generated type checks it.
        let line = r#"{"ts": 1.0, "status": "changed", "source_key": "k", "final": "x", "src_chars": "many", "run_id": "r"}"#;
        assert_eq!(parse_review(line.as_bytes(), &HashSet::from(["r".to_string()])).len(), 1);
        assert!(serde_json::from_str::<review::ReviewEntry>(line).is_err());
    }
}
