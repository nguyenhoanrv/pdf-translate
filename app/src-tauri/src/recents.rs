//! Nhận ra bản dịch có sẵn cạnh một PDF và quản lý danh sách các bản dịch gần đây (`recents.json` trong thư mục dữ liệu của app).

use crate::sidecar_files::KnownDirs;
use crate::translate::expected_out_dir;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

/// Kết quả của `probe_translation`: nội dung `result.json` và đường dẫn các bản dịch còn trên đĩa.
#[derive(Debug, Serialize, PartialEq)]
pub struct Probe {
    pub result: serde_json::Value,
    pub out_dir: String,
    pub mono: Option<String>,
    pub dual: Option<String>,
    /// Thời điểm sửa `result.json` (giây Unix), dùng làm ngày dịch khi lõi cũ chưa ghi `finished_at`.
    pub mtime_s: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct RecentEntry {
    pub pdf: String,
    pub out_dir: String,
    /// Ngày dịch, chuỗi ISO 8601.
    pub date: String,
    pub total_pages: Option<u32>,
    pub model: Option<String>,
    /// Trang đã dịch (chuỗi `--pages`), None nếu dịch cả tài liệu.
    pub pages: Option<String>,
    pub status: String,
    /// Lần mở gần nhất (ISO 8601); danh sách sắp theo trường này.
    pub opened_at: String,
}

/// Mục gửi cho giao diện: kèm cờ cho biết file còn trên đĩa không.
#[derive(Debug, Serialize, PartialEq)]
pub struct RecentView {
    #[serde(flatten)]
    pub entry: RecentEntry,
    pub pdf_exists: bool,
    pub outputs_exist: bool,
}

fn stem_of(pdf: &Path) -> Option<String> {
    pdf.file_stem().map(|s| s.to_string_lossy().into_owned())
}

fn mtime_s(path: &Path) -> u64 {
    fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Bản dịch cạnh `pdf`: thư mục `<tên>-vi/` có `result.json` và ít nhất một PDF kết quả còn trên đĩa.
/// Đường dẫn kết quả tính từ thư mục hiện tại chứ không lấy từ `outputs` (thư mục có thể đã được dời đi).
/// `result.json` của lõi cũ không có `status`: coi là `ok` khi có file kết quả.
pub fn probe(pdf: &Path) -> Option<Probe> {
    let stem = stem_of(pdf)?;
    let out_dir = pdf.parent()?.join(format!("{stem}-vi"));
    let result_path = out_dir.join("result.json");
    let result: serde_json::Value = serde_json::from_str(&fs::read_to_string(&result_path).ok()?).ok()?;
    if let Some(status) = result.get("status").and_then(|s| s.as_str())
        && status != "ok" {
            return None;
        }
    let existing = |suffix: &str| {
        let p = out_dir.join(format!("{stem}.vi.{suffix}.pdf"));
        p.is_file().then(|| p.to_string_lossy().into_owned())
    };
    let (mono, dual) = (existing("mono"), existing("dual"));
    if mono.is_none() && dual.is_none() {
        return None;
    }
    Some(Probe { result, out_dir: out_dir.to_string_lossy().into_owned(), mono, dual, mtime_s: mtime_s(&result_path) })
}

/// Đọc danh sách; file hỏng hoặc không có thì trả danh sách rỗng và ghi cảnh báo, không làm app hỏng.
pub fn read_recents(path: &Path) -> Vec<RecentEntry> {
    let Ok(text) = fs::read_to_string(path) else {
        return Vec::new();
    };
    match serde_json::from_str::<Vec<RecentEntry>>(&text) {
        Ok(list) => list,
        Err(e) => {
            eprintln!("cảnh báo: {} hỏng ({e}), bắt đầu với danh sách trống", path.display());
            Vec::new()
        }
    }
}

fn write_recents(path: &Path, list: &[RecentEntry]) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(list).map_err(|e| e.to_string())?;
    // Ghi ra file tạm rồi đổi tên để mất điện giữa chừng không làm hỏng danh sách.
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, text).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

/// Đưa mục lên đầu, bỏ mục trùng đường dẫn gốc. Không giới hạn số mục: danh sách này là thư viện của app (mọi tài liệu
/// đã dịch hoặc đã mở trong app), người dùng tự bỏ mục bằng nút Quên.
pub fn upsert(list: &mut Vec<RecentEntry>, entry: RecentEntry) {
    list.retain(|e| e.pdf != entry.pdf);
    list.insert(0, entry);
}

fn view_of(entry: RecentEntry) -> RecentView {
    let pdf = PathBuf::from(&entry.pdf);
    RecentView { pdf_exists: pdf.is_file(), outputs_exist: probe(&pdf).is_some(), entry }
}

pub(crate) fn recents_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("recents.json"))
}

/// `out_dir` của một mục thư viện đến từ webview: chỉ nhận thư mục Rust tự suy ra từ `pdf` (`<tên>-vi/` cạnh file
/// gốc, như lõi) hoặc một thư mục đã biết của phiên này (`known`, không tính chính `recents.json`). Mục thư viện làm
/// thư mục thành "đã biết" ở các phiên sau (`sidecar_files::recent_dirs`), nên không được để webview tự chọn.
pub fn check_recent_entry(entry: &RecentEntry, known: impl IntoIterator<Item = PathBuf>) -> Result<(), String> {
    let out = Path::new(&entry.out_dir);
    if !Path::new(&entry.pdf).is_absolute() || !out.is_absolute() {
        return Err("Mục thư viện có đường dẫn không hợp lệ.".into());
    }
    let expected = expected_out_dir(&entry.pdf, None);
    if expected.is_some_and(|e| same_dir(&e, out)) || known.into_iter().any(|k| same_dir(&k, out)) {
        return Ok(());
    }
    Err(format!("{} không phải thư mục bản dịch của {}.", entry.out_dir, entry.pdf))
}

/// Cùng một thư mục: so đường dẫn đã canonicalize nếu cả hai còn trên đĩa (`/tmp` và `/private/tmp`, dấu `/` cuối),
/// không thì so nguyên văn.
fn same_dir(a: &Path, b: &Path) -> bool {
    match (fs::canonicalize(a), fs::canonicalize(b)) {
        (Ok(a), Ok(b)) => a == b,
        _ => a == b,
    }
}

/// Mỗi lần đọc-sửa-ghi `recents.json` đi qua khóa này: các lệnh chạy song song trên luồng nền, không được ghi đè lẫn
/// nhau hay dùng chung file tạm cùng lúc.
static RECENTS_LOCK: Mutex<()> = Mutex::new(());

fn update_recents(path: &Path, change: impl FnOnce(&mut Vec<RecentEntry>)) -> Result<(), String> {
    let _guard = RECENTS_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut list = read_recents(path);
    change(&mut list);
    write_recents(path, &list)
}

/// Lệnh dò đĩa chạy ở luồng nền: ổ mạng hay ổ ngoài đang ngủ không làm đơ cửa sổ.
async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

/// Bản dịch dò được trở thành thư mục "đã biết" của phiên này, để các lệnh file cạnh bản dịch nhận nó.
#[tauri::command]
pub async fn probe_translation(app: AppHandle, pdf_path: String) -> Result<Option<Probe>, String> {
    let found = blocking(move || Ok(probe(Path::new(&pdf_path)))).await?;
    if let Some(found) = &found {
        app.state::<KnownDirs>().remember(Path::new(&found.out_dir));
    }
    Ok(found)
}

#[tauri::command]
pub async fn list_recents(app: AppHandle) -> Result<Vec<RecentView>, String> {
    let path = recents_path(&app)?;
    let known = app.state::<KnownDirs>().snapshot();
    blocking(move || Ok(trusted(read_recents(&path), &known).into_iter().map(view_of).collect())).await
}

/// Chỉ giữ các mục qua được phép kiểm như lúc thêm (thư mục bản dịch phải là thư mục suy ra từ PDF hoặc thư mục đã biết).
/// Mục cũ trong `recents.json` do sửa tay hay ghi trước khi có phép kiểm này bị ẩn khỏi thư viện nhưng không bị xóa khỏi file.
pub fn trusted(list: Vec<RecentEntry>, known: &[PathBuf]) -> Vec<RecentEntry> {
    list.into_iter().filter(|e| check_recent_entry(e, known.iter().cloned()).is_ok()).collect()
}

#[tauri::command]
pub async fn add_recent(app: AppHandle, entry: RecentEntry) -> Result<(), String> {
    let path = recents_path(&app)?;
    let known = app.state::<KnownDirs>().snapshot();
    blocking(move || {
        check_recent_entry(&entry, known)?;
        update_recents(&path, |list| upsert(list, entry))
    })
    .await
}

#[tauri::command]
pub async fn remove_recent(app: AppHandle, pdf: String) -> Result<(), String> {
    let path = recents_path(&app)?;
    blocking(move || update_recents(&path, |list| list.retain(|e| e.pdf != pdf))).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("pdf-translate-recents-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn entry(pdf: &str) -> RecentEntry {
        RecentEntry { pdf: pdf.into(), out_dir: format!("{pdf}-vi"), date: "2026-11-20T00:00:00+07:00".into(), total_pages: Some(16), model: Some("openai/stub".into()), pages: None, status: "ok".into(), opened_at: "2026-11-20T00:00:00+07:00".into() }
    }

    fn translated(dir: &Path, status: Option<&str>, files: &[&str]) -> PathBuf {
        let pdf = dir.join("bài báo.pdf");
        fs::write(&pdf, b"%PDF").unwrap();
        let out = dir.join("bài báo-vi");
        fs::create_dir_all(&out).unwrap();
        let mut result = serde_json::json!({"outputs": [], "model": "m"});
        if let Some(s) = status {
            result["status"] = s.into();
        }
        fs::write(out.join("result.json"), result.to_string()).unwrap();
        for f in files {
            fs::write(out.join(f), b"%PDF").unwrap();
        }
        pdf
    }

    #[test]
    fn probe_finds_a_translation_next_to_the_pdf_even_with_accents_and_spaces() {
        let dir = scratch("probe");
        let pdf = translated(&dir, Some("ok"), &["bài báo.vi.mono.pdf", "bài báo.vi.dual.pdf"]);
        let p = probe(&pdf).expect("có bản dịch");
        assert!(p.mono.unwrap().ends_with("bài báo.vi.mono.pdf"));
        assert!(p.dual.is_some());
    }

    #[test]
    fn probe_accepts_old_results_without_status() {
        let dir = scratch("legacy");
        let pdf = translated(&dir, None, &["bài báo.vi.mono.pdf"]);
        let p = probe(&pdf).unwrap();
        assert!(p.mono.is_some() && p.dual.is_none());
    }

    #[test]
    fn probe_ignores_missing_outputs_and_non_ok_status() {
        let dir = scratch("missing");
        assert!(probe(&translated(&dir, Some("ok"), &[])).is_none(), "thiếu file kết quả");
        let dir = scratch("cancelled");
        assert!(probe(&translated(&dir, Some("cancelled"), &["bài báo.vi.mono.pdf"])).is_none());
        let dir = scratch("none");
        assert!(probe(&dir.join("khong-co.pdf")).is_none());
    }

    #[test]
    fn corrupt_recents_file_gives_an_empty_list_and_can_be_rewritten() {
        let dir = scratch("corrupt");
        let path = dir.join("recents.json");
        fs::write(&path, "{ không phải json").unwrap();
        assert!(read_recents(&path).is_empty());
        let mut list = read_recents(&path);
        upsert(&mut list, entry("/a.pdf"));
        write_recents(&path, &list).unwrap();
        assert_eq!(read_recents(&path), vec![entry("/a.pdf")]);
    }

    #[test]
    fn upsert_moves_to_front_dedupes_and_keeps_everything() {
        let mut list = Vec::new();
        for i in 0..300 {
            upsert(&mut list, entry(&format!("/{i}.pdf")));
        }
        assert_eq!(list.len(), 300, "thư viện không giới hạn số mục");
        assert_eq!(list[0].pdf, "/299.pdf");
        assert_eq!(list[299].pdf, "/0.pdf", "mục cũ nhất vẫn còn");
        upsert(&mut list, entry("/30.pdf"));
        assert_eq!(list[0].pdf, "/30.pdf");
        assert_eq!(list.len(), 300);
        assert_eq!(list.iter().filter(|e| e.pdf == "/30.pdf").count(), 1);
    }

    #[test]
    fn large_library_round_trips_through_the_file() {
        let dir = scratch("large");
        let path = dir.join("recents.json");
        let list: Vec<RecentEntry> = (0..500).map(|i| entry(&format!("/thư viện/{i}.pdf"))).collect();
        write_recents(&path, &list).unwrap();
        assert_eq!(read_recents(&path), list);
    }

    #[test]
    fn listing_hides_old_entries_that_fail_the_check_without_deleting_them() {
        let dir = scratch("trusted");
        let pdf = translated(&dir, Some("ok"), &["bài báo.vi.mono.pdf"]);
        let mut good = entry(&pdf.to_string_lossy());
        good.out_dir = dir.join("bài báo-vi").to_string_lossy().into_owned();
        let mut planted = entry(&dir.join("khác.pdf").to_string_lossy());
        planted.out_dir = "/".into();
        let mut moved = entry(&dir.join("đã dời.pdf").to_string_lossy());
        moved.out_dir = dir.join("nơi khác").to_string_lossy().into_owned();
        let kept = trusted(vec![planted.clone(), good.clone(), moved.clone()], &[]);
        assert_eq!(kept.len(), 1);
        assert_eq!(kept[0].pdf, good.pdf);
        // thư mục đã biết trong phiên này thì được giữ
        assert_eq!(trusted(vec![moved.clone()], &[dir.join("nơi khác")]).len(), 1);
        // file recents.json không bị sửa bởi việc liệt kê
        let path = dir.join("recents.json");
        write_recents(&path, &[planted, good, moved]).unwrap();
        let _ = trusted(read_recents(&path), &[]);
        assert_eq!(read_recents(&path).len(), 3);
    }

    #[test]
    fn recent_entry_only_accepts_the_derived_or_a_known_out_dir() {
        let dir = scratch("check");
        let pdf = translated(&dir, Some("ok"), &["bài báo.vi.mono.pdf"]);
        let mut e = entry(&pdf.to_string_lossy());
        e.out_dir = dir.join("bài báo-vi").to_string_lossy().into_owned();
        assert!(check_recent_entry(&e, vec![]).is_ok(), "thư mục suy ra từ pdf");
        // Cùng thư mục, viết khác (dấu `/` cuối; `/tmp` là symlink của `/private/tmp` trên macOS).
        e.out_dir = format!("{}/", dir.join("bài báo-vi").display());
        assert!(check_recent_entry(&e, vec![]).is_ok());
        // Thư mục tùy ý của webview (ví dụ thư mục nhà của người dùng): bị từ chối, dù có result.json ok.
        let other = dir.join("thư mục lạ");
        fs::create_dir_all(&other).unwrap();
        fs::write(other.join("result.json"), r#"{"status":"ok"}"#).unwrap();
        e.out_dir = other.to_string_lossy().into_owned();
        assert!(check_recent_entry(&e, vec![]).unwrap_err().contains("không phải thư mục bản dịch"));
        e.out_dir = "/".into();
        assert!(check_recent_entry(&e, vec![]).is_err());
        // Thư mục đã biết của phiên này (ví dụ đã dò hoặc đã dịch xong) thì nhận.
        e.out_dir = other.to_string_lossy().into_owned();
        assert!(check_recent_entry(&e, vec![other.clone()]).is_ok());
        // Đường dẫn tương đối: từ chối.
        e.out_dir = "bài báo-vi".into();
        assert!(check_recent_entry(&e, vec![PathBuf::from("bài báo-vi")]).is_err());
        let mut rel = entry("bài báo.pdf");
        rel.out_dir = "bài báo-vi".into();
        assert!(check_recent_entry(&rel, vec![]).is_err());
    }

    #[test]
    fn concurrent_updates_do_not_lose_entries() {
        let dir = scratch("concurrent");
        let path = dir.join("recents.json");
        let threads: Vec<_> = (0..16)
            .map(|i| {
                let path = path.clone();
                std::thread::spawn(move || update_recents(&path, |list| upsert(list, entry(&format!("/{i}.pdf")))).unwrap())
            })
            .collect();
        for t in threads {
            t.join().unwrap();
        }
        assert_eq!(read_recents(&path).len(), 16);
        update_recents(&path, |list| list.retain(|e| e.pdf != "/3.pdf")).unwrap();
        assert_eq!(read_recents(&path).len(), 15);
    }

    #[test]
    fn view_flags_missing_files() {
        let dir = scratch("view");
        let pdf = translated(&dir, Some("ok"), &["bài báo.vi.mono.pdf"]);
        let v = view_of(entry(&pdf.to_string_lossy()));
        assert!(v.pdf_exists && v.outputs_exist);
        fs::remove_file(dir.join("bài báo-vi/bài báo.vi.mono.pdf")).unwrap();
        let v = view_of(entry(&pdf.to_string_lossy()));
        assert!(v.pdf_exists && !v.outputs_exist);
        let gone = view_of(entry("/khong/co/file.pdf"));
        assert!(!gone.pdf_exists && !gone.outputs_exist);
    }
}
