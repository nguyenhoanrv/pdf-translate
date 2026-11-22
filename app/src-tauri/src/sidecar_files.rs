//! Đọc và ghi các file cạnh bản dịch (`<tên>-vi/`): cách duy nhất để webview lưu dữ liệu xuống đĩa.
//!
//! Webview không có quyền ghi file. Mỗi lệnh ở đây có tên file cố định (không bao giờ lấy từ webview), nhận dữ liệu
//! dưới dạng struct có kiểu (Tauri đã từ chối JSON sai dạng trước khi vào hàm), tự serialize và ghi nguyên tử.
//! Hợp đồng định dạng: `app/src/translate/sidecar.ts`, `src/pdf_translate/edits.py` (overrides, glossary-user) và
//! `src/pdf_translate/annotate.py` (notes).
//!
//! `out_dir` chỉ được nhận khi là thư mục bản dịch ĐÃ BIẾT (`check_out_dir`):
//!   - đường dẫn tuyệt đối, tồn tại, là thư mục (so sánh sau `canonicalize`, nên symlink và `..` không lách được);
//!   - trùng với một thư mục app đã thấy trong phiên này (qua `probe_translation` có kết quả hoặc `start_translate`)
//!     hoặc với `out_dir` của một mục trong recents;
//!   - có `result.json` là file thường, đọc được, `status` là `ok` (bản lõi cũ không ghi `status`: coi là `ok`, như
//!     `pipeline.previous_ok` của lõi).

use crate::recents;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, State};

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
    let dir = fs::canonicalize(raw).map_err(|_| format!("Thư mục bản dịch {raw} không còn tồn tại."))?;
    if !dir.is_dir() {
        return Err(format!("{raw} không phải thư mục."));
    }
    let is_known = known.into_iter().filter_map(|k| fs::canonicalize(k).ok()).any(|k| k == dir);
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
        None => Ok(()),
        Some(serde_json::Value::String(s)) if s == "ok" => Ok(()),
        Some(_) => Err("lần dịch chưa thành công".into()),
    }
}

/// `result.json` của `dir` báo một lần dịch thành công (như `check_out_dir` đòi).
pub(crate) fn result_ok(dir: &Path) -> bool {
    check_result_ok(dir).is_ok()
}

/// Thư mục đã biết: tập của phiên này cộng `out_dir` của các mục recents.
pub fn known_out_dir(app: &AppHandle, known: &KnownDirs, raw: &str) -> Result<PathBuf, String> {
    check_out_dir(raw, known.snapshot().into_iter().chain(recent_dirs(app)))
}

pub(crate) fn recent_dirs(app: &AppHandle) -> Vec<PathBuf> {
    recents::recents_path(app).map(|p| recents::read_recents(&p)).unwrap_or_default().into_iter().map(|e| PathBuf::from(e.out_dir)).collect()
}

pub(crate) fn strip_bom(bytes: &[u8]) -> &[u8] {
    bytes.strip_prefix("\u{feff}".as_bytes()).unwrap_or(bytes)
}

/// Đọc file thường không quá `limit` byte. `None` nếu file không có. Symlink bị từ chối: file cạnh bản dịch luôn do
/// lõi hoặc app ghi trực tiếp, một symlink ở đây là thứ lạ.
///
/// Mở bằng `O_NOFOLLOW` rồi kiểm loại và cỡ bằng `fstat` trên chính file đã mở: file không thể bị thay bằng symlink
/// giữa lúc kiểm và lúc đọc. `O_NONBLOCK` để một FIFO đặt ở đây không làm treo lúc mở (nó bị từ chối ngay sau đó);
/// với file thường cờ này không có tác dụng.
pub(crate) fn read_limited(path: &Path, limit: u64) -> Result<Option<Vec<u8>>, String> {
    use std::io::Read;
    use std::os::unix::fs::OpenOptionsExt;
    let file = match fs::OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK).open(path) {
        Ok(f) => f,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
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

// ---------- Kiểu dữ liệu (khớp app/src/translate/sidecar.ts) ----------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Side {
    Src,
    Dst,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    User,
    Assistant,
}

/// Hình chữ nhật chuẩn hóa 0..1: [x0, y0, x1, y1].
pub type Box4 = [f64; 4];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Highlight {
    pub id: String,
    pub paragraph_id: String,
    pub side: Side,
    /// Số trang từ 1.
    pub page: u32,
    pub rects: Vec<Box4>,
    pub text: String,
    /// Vị trí của `text` trong chữ của đoạn; -1 khi không biết (không có bản đồ đoạn, hay vùng chọn ngoài mọi đoạn).
    pub offset: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    pub created_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub needs_review: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NotesFile {
    pub version: u32,
    pub highlights: Vec<Highlight>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ChatEntry {
    pub id: String,
    pub role: Role,
    pub content: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub paragraph_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quote: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ChatFile {
    pub version: u32,
    pub messages: Vec<ChatEntry>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OverrideItem {
    pub source_key: String,
    pub src_text: String,
    pub translation: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OverridesFile {
    pub version: u32,
    /// Khóa là mã đoạn. BTreeMap để file ghi ra có thứ tự ổn định.
    pub items: BTreeMap<String, OverrideItem>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UserTerm {
    pub source: String,
    pub target: String,
}

/// Một file JSON cạnh bản dịch do app ghi: tên cố định, bản rỗng khi file chưa có, luật kiểm ngoài kiểu.
pub trait SidecarJson: Serialize + DeserializeOwned {
    const FILE: &'static str;
    fn empty() -> Self;
    fn version(&self) -> u32;
    fn check_items(&self) -> Result<(), String>;

    fn validate(&self) -> Result<(), String> {
        if self.version() != 1 {
            return Err(format!("{}: version phải là 1 (nhận {}).", Self::FILE, self.version()));
        }
        self.check_items().map_err(|e| format!("{}: {e}", Self::FILE))
    }
}

fn non_empty(value: &str, what: &str) -> Result<(), String> {
    if value.trim().is_empty() { Err(format!("{what} rỗng")) } else { Ok(()) }
}

impl SidecarJson for NotesFile {
    const FILE: &'static str = NOTES_FILE;
    fn empty() -> Self {
        NotesFile { version: 1, highlights: vec![] }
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
}

impl SidecarJson for ChatFile {
    const FILE: &'static str = CHAT_FILE;
    fn empty() -> Self {
        ChatFile { version: 1, messages: vec![] }
    }
    fn version(&self) -> u32 {
        self.version
    }
    fn check_items(&self) -> Result<(), String> {
        self.messages.iter().try_for_each(|m| non_empty(&m.id, "id của tin nhắn"))
    }
}

impl SidecarJson for OverridesFile {
    const FILE: &'static str = OVERRIDES_FILE;
    fn empty() -> Self {
        OverridesFile { version: 1, items: BTreeMap::new() }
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
    let mut text = serde_json::to_string(value).map_err(|e| e.to_string())?;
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
    /// Bảng thuật ngữ người dùng lõi đã áp (`glossary-user.applied.json`); None khi chưa có hoặc hỏng (lõi cũng coi
    /// như rỗng, `edits.load_applied`).
    pub applied: Option<Vec<UserTerm>>,
    /// `source_key` → bản dịch của máy trong bộ nhớ dịch (`translations.json`); None khi chưa có hoặc hỏng. Lõi không ghi
    /// chỗ sửa tay vào bộ nhớ, nên đoạn có `dst_raw` khác bộ nhớ mà không còn ghi đè là đoạn vừa được khôi phục.
    pub memory: Option<BTreeMap<String, String>>,
}

fn parse_applied(bytes: &[u8]) -> Option<Vec<UserTerm>> {
    let value: serde_json::Value = serde_json::from_slice(strip_bom(bytes)).ok()?;
    let terms = value
        .as_object()?
        .values()
        .filter_map(|v| Some(UserTerm { source: v.get("source")?.as_str()?.to_string(), target: v.get("target")?.as_str()?.to_string() }))
        .collect();
    Some(terms)
}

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
        let dir = check_out_dir(&out_dir, snapshot.into_iter().chain(recent_dirs(&app)))?;
        work(&dir)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn load_notes(app: AppHandle, known: State<'_, KnownDirs>, out_dir: String) -> Result<NotesFile, String> {
    on_dir(app, known, out_dir, load_json::<NotesFile>).await
}

#[tauri::command]
pub async fn save_notes(app: AppHandle, known: State<'_, KnownDirs>, out_dir: String, notes: NotesFile) -> Result<(), String> {
    on_dir(app, known, out_dir, move |d| save_json(d, &notes)).await
}

#[tauri::command]
pub async fn load_chat(app: AppHandle, known: State<'_, KnownDirs>, out_dir: String) -> Result<ChatFile, String> {
    on_dir(app, known, out_dir, load_json::<ChatFile>).await
}

#[tauri::command]
pub async fn save_chat(app: AppHandle, known: State<'_, KnownDirs>, out_dir: String, chat: ChatFile) -> Result<(), String> {
    on_dir(app, known, out_dir, move |d| save_json(d, &chat)).await
}

#[tauri::command]
pub async fn load_overrides(app: AppHandle, known: State<'_, KnownDirs>, out_dir: String) -> Result<OverridesFile, String> {
    on_dir(app, known, out_dir, load_json::<OverridesFile>).await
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::symlink;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("pdf-translate-sidecar-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        fs::canonicalize(dir).unwrap()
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
            rects: vec![[0.1, 0.2, 0.3, 0.25], [0.1, 0.26, 0.5, 0.3]],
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
        // Lõi cũ không ghi `status`.
        let legacy = translation(&root.join("cũ-vi"), None);
        assert!(check_out_dir(&s(&legacy), [legacy.clone()]).is_ok());
    }

    #[test]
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
        k.remember(Path::new("tuong-doi-vi"));
        k.remember(Path::new("/a-vi"));
        k.remember(Path::new("/a-vi"));
        assert_eq!(k.snapshot(), vec![PathBuf::from("/a-vi")]);
        for i in 0..MAX_KNOWN_DIRS + 5 {
            k.remember(Path::new(&format!("/d{i}")));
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
        let notes = NotesFile { version: 1, highlights: vec![highlight("h1"), done] };
        save_json(&dir, &notes).unwrap();
        assert_eq!(load_json::<NotesFile>(&dir).unwrap(), notes);
        let text = fs::read_to_string(dir.join(NOTES_FILE)).unwrap();
        assert!(!text.contains("\"note\": null"), "trường tùy chọn trống không được ghi null");

        let chat = ChatFile {
            version: 1,
            messages: vec![
                ChatEntry { id: "m1".into(), role: Role::User, content: "Câu hỏi?\n```json\n{\"a\":1}\n```".into(), paragraph_id: Some("p1".into()), quote: Some("trích".into()), created_at: "t".into() },
                ChatEntry { id: "m2".into(), role: Role::Assistant, content: "Trả lời".into(), paragraph_id: None, quote: None, created_at: "t".into() },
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
        fs::write(&path, "{ \"version\": 1, \"highlights\": [ hỏng").unwrap();
        let err = load_json::<NotesFile>(&dir).unwrap_err();
        assert!(err.contains("hỏng") && err.contains(NOTES_FILE), "{err}");
        assert_eq!(fs::read_to_string(&path).unwrap(), "{ \"version\": 1, \"highlights\": [ hỏng", "đọc không được sửa file");
        // Sai phiên bản, sai kiểu, trường lạ cũng là hỏng.
        for bad in [r#"{"version":2,"highlights":[]}"#, r#"{"version":1,"highlights":{}}"#, r#"{"version":1,"highlights":[],"x":1}"#, "[]"] {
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
        fs::write(&path, "\u{feff}{\"version\":1,\"highlights\":[]}").unwrap();
        assert_eq!(load_json::<NotesFile>(&dir).unwrap(), NotesFile::empty());
    }

    #[test]
    fn malformed_payloads_are_rejected_before_writing() {
        // Tauri deserialize tham số bằng serde: JSON sai dạng không thành struct được.
        for bad in [
            r#"{"version":1,"highlights":[{"id":"h"}]}"#,
            r#"{"version":1,"highlights":[{"id":"h","paragraph_id":"p","side":"left","page":1,"rects":[],"text":"","offset":0,"created_at":"t"}]}"#,
            r#"{"version":1,"highlights":[{"id":"h","paragraph_id":"p","side":"src","page":1,"rects":[[0,0,1]],"text":"","offset":0,"created_at":"t"}]}"#,
            r#"{"version":1,"highlights":[{"id":"h","paragraph_id":"p","side":"src","page":1,"rects":[],"text":"","offset":1.5,"created_at":"t"}]}"#,
            r#"{"version":1,"highlights":[],"path":"/etc/passwd"}"#,
        ] {
            assert!(serde_json::from_str::<NotesFile>(bad).is_err(), "{bad}");
        }
        assert!(serde_json::from_str::<ChatFile>(r#"{"version":1,"messages":[{"id":"m","role":"system","content":"x","created_at":"t"}]}"#).is_err());
        // Đúng kiểu nhưng sai luật: không ghi gì.
        let dir = scratch("malformed");
        assert!(save_json(&dir, &NotesFile { version: 2, highlights: vec![] }).unwrap_err().contains("version"));
        let mut h = highlight("h");
        h.page = 0;
        assert!(save_json(&dir, &NotesFile { version: 1, highlights: vec![h] }).is_err());
        assert!(save_json(&dir, &NotesFile { version: 1, highlights: vec![highlight(" ")] }).is_err());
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
        let raw = r#"{"version":1,"highlights":[{"id":"h","paragraph_id":"","side":"dst","page":3,"rects":[[0.1,0.1,0.2,0.2]],"text":"chữ","offset":-1,"created_at":"t"}]}"#;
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
        let err = save_json(&dir, &NotesFile { version: 1, highlights: vec![h] }).unwrap_err();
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
        h.rects = (0..500).map(|i| [0.123456789, 0.2 + i as f64 / 10_000.0, 0.876543211, 0.3]).collect();
        let notes = NotesFile { version: 1, highlights: vec![h] };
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
        assert!(a.iter().zip(b).all(|(x, y)| x.iter().zip(y).all(|(p, q)| (p - q).abs() < 1e-12)));
    }

    #[test]
    fn failed_write_leaves_no_temp_file_and_keeps_old_content() {
        let dir = scratch("failwrite");
        save_json(&dir, &NotesFile { version: 1, highlights: vec![highlight("cũ")] }).unwrap();
        // Đích là một thư mục: rename thất bại sau khi đã ghi file tạm.
        let blocked = scratch("failwrite-dir");
        fs::create_dir_all(blocked.join(CHAT_FILE).join("x")).unwrap();
        assert!(save_json(&blocked, &ChatFile::empty()).is_err());
        assert!(leftovers(&blocked).is_empty());
        assert_eq!(load_json::<NotesFile>(&dir).unwrap().highlights[0].id, "cũ");
    }

    #[test]
    fn symlinked_sidecar_file_is_not_followed() {
        let dir = scratch("symfile");
        let secret = dir.join("bi-mat.txt");
        fs::write(&secret, "{\"version\":1,\"highlights\":[]}").unwrap();
        symlink(&secret, dir.join(NOTES_FILE)).unwrap();
        assert!(load_json::<NotesFile>(&dir).unwrap_err().contains("không phải file thường"));
        // Lưu thay chính symlink (dời sang .bak), không ghi qua symlink vào file đích của nó.
        save_json(&dir, &NotesFile { version: 1, highlights: vec![highlight("h")] }).unwrap();
        assert_eq!(fs::read_to_string(&secret).unwrap(), "{\"version\":1,\"highlights\":[]}");
        assert!(!dir.join(NOTES_FILE).symlink_metadata().unwrap().file_type().is_symlink());
    }

    #[test]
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
        let a = NotesFile { version: 1, highlights: (0..200).map(|i| highlight(&format!("a{i}"))).collect() };
        let b = NotesFile { version: 1, highlights: (0..150).map(|i| highlight(&format!("b{i}"))).collect() };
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
}
