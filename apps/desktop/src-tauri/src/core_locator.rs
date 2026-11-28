//! Tìm lõi dịch `pdf-translate` để spawn.
//!
//! App mở từ Finder không có PATH của shell nên không thấy `~/.local/bin` hay `/opt/homebrew/bin`; module này tự ghép
//! PATH mở rộng và truyền cho tiến trình con để `uv` và `ocrmypdf` cũng được tìm thấy. (Crate `fix-path-env`
//! chỉ có trên GitHub, không có trên crates.io, nên không kéo dependency git cho việc này.)
//!
//! Thứ tự tìm: đường dẫn người dùng đặt; rồi lõi đóng gói trong app (`Resources/core`, tự chứa Python, thư viện và model, không
//! cần uv hay mạng; do `tools/build-core/build-core.py` dựng; chạy bằng `<python của lõi> -B -s core/launch.py`); rồi, chỉ ở bản debug, `uv run --package pdf-translate pdf-translate` với thư mục chạy là gốc repo (nhận ra bằng
//! `packages/core/pyproject.toml` có `name = "pdf-translate"`, ba cấp trên `apps/desktop/src-tauri`, đường dẫn biên dịch sẵn; bản release
//! không dùng, xem `repo_root`); cuối cùng bản cài trên `~/.local/bin`, `/opt/homebrew/bin`,
//! `/usr/local/bin`, PATH. Lõi đóng gói đứng trước repo vì nó là thứ app này được phát hành cùng; người phát triển muốn chạy mã repo
//! đặt đường dẫn lõi trong Cài đặt. Repo đứng trước bản cài vì bản cài thường cũ hơn mã nguồn. Mỗi ứng viên phải qua kiểm tra
//! `translate --help` có `--progress-json`, `assist --help` và `annotate --help` thoát 0, nên một bản lõi thiếu lệnh không
//! được chọn.

use serde::Serialize;
use std::ffi::OsString;
use std::sync::OnceLock;
use std::path::{Path, PathBuf};
use std::io::Read;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// Lõi đến từ đâu, để giao diện báo rõ đã chọn lõi nào.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum CoreSource {
    /// Đường dẫn người dùng đặt trong Cài đặt.
    Custom,
    /// Lõi tự chứa nằm trong gói app (`Resources/core`).
    Bundled,
    /// `uv run --package pdf-translate pdf-translate` trong repo mã nguồn.
    Repo,
    /// Bản cài trên PATH (ví dụ `uv tool install`).
    Installed,
}

#[derive(Clone, Debug, Serialize)]
pub struct CoreCommand {
    pub source: CoreSource,
    pub program: PathBuf,
    /// Tham số đứng trước `translate` (ví dụ `run pdf-translate` khi gọi qua `uv`).
    pub prefix: Vec<String>,
    /// Thư mục chạy; chế độ dev dùng gốc repo (gốc workspace uv) để `uv` thấy `pyproject.toml` và `uv.lock`.
    pub cwd: Option<PathBuf>,
    /// Chuỗi người đọc được, hiện trong màn hình lỗi và thông tin lõi.
    pub display: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct CoreInfo {
    pub command: CoreCommand,
    pub version: String,
    /// Các ứng viên đứng trước lõi đã chọn nhưng bị loại, kèm lý do.
    pub skipped: Vec<String>,
}

static RESOURCE_DIR: OnceLock<PathBuf> = OnceLock::new();

/// Thư mục Resources của app, đặt một lần lúc khởi động để `locate` tìm lõi đóng gói. Chạy từ mã nguồn (dev) thì thư mục này không có `core`
/// và lõi đóng gói bị bỏ qua.
pub fn set_resource_dir(dir: PathBuf) {
    let _ = RESOURCE_DIR.set(dir);
}

pub fn resource_dir() -> Option<PathBuf> {
    RESOURCE_DIR.get().cloned()
}

/// Python di động trong lõi đóng gói (bố cục python-build-standalone: `bin/python3` trên macOS, `python.exe` ở gốc trên Windows).
const BUNDLED_PYTHON: &str = if cfg!(windows) { "python/python.exe" } else { "python/bin/python3" };

/// Lõi đóng gói: `<core>/python… -B -s <core>/launch.py`. `-B`: bước khởi chạy không ghi bytecode vào gói app (launch.py giải thích).
fn bundled_core(resource_dir: Option<&Path>) -> Option<CoreCommand> {
    let core = resource_dir?.join("core");
    let (python, launch) = (core.join(BUNDLED_PYTHON), core.join("launch.py"));
    (python.is_file() && launch.is_file()).then(|| CoreCommand {
        display: format!("{} (lõi đóng gói trong app)", core.display()),
        source: CoreSource::Bundled,
        program: python,
        prefix: vec!["-B".into(), "-s".into(), launch.to_string_lossy().into_owned()],
        cwd: None,
    })
}

/// File mẫu cấu hình đi kèm lõi đóng gói, khi máy không có repo.
pub fn bundled_template(resource_dir: Option<&Path>) -> Option<PathBuf> {
    resource_dir.map(|d| d.join("core/.env.example")).filter(|p| p.is_file())
}

/// Các thư mục thường chứa công cụ dòng lệnh mà app GUI không thừa hưởng từ shell: `~/.local/bin` (uv và `uv tool install`, cả
/// trên Windows), `~/.cargo/bin`, và trên macOS Homebrew.
pub fn extra_path_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(h) = std::env::home_dir() {
        dirs.push(h.join(".local").join("bin"));
        dirs.push(h.join(".cargo").join("bin"));
    }
    if cfg!(unix) {
        dirs.push(PathBuf::from("/opt/homebrew/bin"));
        dirs.push(PathBuf::from("/usr/local/bin"));
    }
    dirs
}

/// PATH để truyền cho tiến trình con: thư mục bổ sung trước, PATH hiện có sau, bỏ trùng.
pub fn extended_path() -> OsString {
    let mut seen: Vec<PathBuf> = Vec::new();
    let existing = std::env::var_os("PATH").unwrap_or_default();
    for dir in extra_path_dirs().into_iter().chain(std::env::split_paths(&existing)) {
        if !dir.as_os_str().is_empty() && !seen.contains(&dir) {
            seen.push(dir);
        }
    }
    std::env::join_paths(seen).unwrap_or(existing)
}

/// Chương trình `name` (Windows thêm `.exe`) trong thư mục đầu tiên có nó.
fn find_in_dirs(name: &str, dirs: &[PathBuf]) -> Option<PathBuf> {
    let file = format!("{name}{}", std::env::consts::EXE_SUFFIX);
    dirs.iter().map(|d| d.join(&file)).find(|p| p.is_file())
}

fn path_dirs() -> Vec<PathBuf> {
    std::env::split_paths(&extended_path()).collect()
}

/// Gốc repo nếu app là bản debug chạy từ mã nguồn của chính repo này. Bản release luôn trả `None`: `CARGO_MANIFEST_DIR` là
/// đường dẫn lúc biên dịch, nên bản phát hành dựng trên máy CI mang đường dẫn của máy đó (ví dụ `D:\a\pdf-translate\...` trên
/// Windows), và người dùng tạo được đúng thư mục đó với `pyproject.toml` và `.env.example` giả thì app sẽ dùng file mẫu cấu hình giả
/// và chạy `uv run` trong thư mục giả. Bản release đã mang `.env.example` trong lõi đóng gói nên không cần repo.
pub fn repo_root() -> Option<PathBuf> {
    if cfg!(debug_assertions) {
        repo_root_at(Path::new(env!("CARGO_MANIFEST_DIR")))
    } else {
        None
    }
}

/// Gốc repo chứa crate ở `manifest_dir` (`apps/desktop/src-tauri` nằm ba cấp dưới gốc; lõi Python là `packages/core`), nhận ra bằng
/// `packages/core/pyproject.toml` có `name = "pdf-translate"`.
fn repo_root_at(manifest_dir: &Path) -> Option<PathBuf> {
    let root = manifest_dir.parent()?.parent()?.parent()?.to_path_buf();
    let pyproject = std::fs::read_to_string(root.join("packages/core/pyproject.toml")).ok()?;
    pyproject
        .lines()
        .any(|l| l.replace(' ', "") == "name=\"pdf-translate\"")
        .then_some(root)
}

fn command_of(c: &CoreCommand) -> Command {
    let mut cmd = Command::new(&c.program);
    cmd.args(&c.prefix).env("PATH", extended_path());
    crate::proc_tree::no_window(&mut cmd); // lần thử lõi không bật cửa sổ console trên Windows
    if let Some(cwd) = &c.cwd {
        cmd.current_dir(cwd);
    }
    cmd
}

/// `uv run` có thể đồng bộ môi trường lần đầu nên cho rộng rãi, nhưng không treo vô hạn khi giữ chỗ của một lần dịch.
const PROBE_TIMEOUT: Duration = Duration::from_secs(120);

/// Chạy lệnh, lấy stdout; hết `PROBE_TIMEOUT` thì giết và coi như thất bại.
fn output_within_timeout(mut cmd: Command) -> Option<(bool, String)> {
    let mut child = cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().ok()?;
    let mut stdout = child.stdout.take()?;
    // Đọc ở luồng riêng để pipe không đầy trong lúc chờ.
    let reader = std::thread::spawn(move || {
        let mut text = String::new();
        let _ = stdout.read_to_string(&mut text);
        text
    });
    let start = Instant::now();
    loop {
        match child.try_wait().ok()? {
            Some(status) => return Some((status.success(), reader.join().ok()?)),
            None if start.elapsed() > PROBE_TIMEOUT => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
            None => std::thread::sleep(Duration::from_millis(50)),
        }
    }
}

/// Lõi dùng được khi `translate --help` thoát 0 và nhắc tới `--progress-json`, và `assist --help`, `annotate --help` thoát 0.
/// Lỗi là lý do loại, người đọc được.
fn check_core(c: &CoreCommand) -> Result<(), &'static str> {
    let mut cmd = command_of(c);
    cmd.args(["translate", "--help"]);
    match output_within_timeout(cmd) {
        None => return Err("không chạy được"),
        Some((ok, out)) if !(ok && out.contains("--progress-json")) => return Err("quá cũ, thiếu --progress-json"),
        Some(_) => {}
    }
    for (sub, reason) in [("assist", "quá cũ, thiếu lệnh assist"), ("annotate", "quá cũ, thiếu lệnh annotate")] {
        let mut cmd = command_of(c);
        cmd.args([sub, "--help"]);
        if !matches!(output_within_timeout(cmd), Some((true, _))) {
            return Err(reason);
        }
    }
    Ok(())
}

fn version_of(c: &CoreCommand) -> String {
    let mut cmd = command_of(c);
    cmd.arg("--version");
    output_within_timeout(cmd)
        .map(|(_, out)| out)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "không rõ phiên bản".into())
}

fn direct(source: CoreSource, program: PathBuf) -> CoreCommand {
    let label = if source == CoreSource::Custom { "đường dẫn đã đặt" } else { "bản cài" };
    CoreCommand { display: format!("{} ({label})", program.display()), source, program, prefix: vec![], cwd: None }
}

/// Danh sách ứng viên theo thứ tự ưu tiên: đường dẫn người dùng đặt, lõi đóng gói trong app, lõi `uv run` của repo, bản cài trên PATH.
fn candidates_from(custom: Option<&Path>, dirs: &[PathBuf], repo: Option<PathBuf>, resource_dir: Option<&Path>) -> Vec<CoreCommand> {
    let mut list = Vec::new();
    if let Some(p) = custom.filter(|p| p.is_file()) {
        list.push(direct(CoreSource::Custom, p.to_path_buf()));
    }
    list.extend(bundled_core(resource_dir));
    if let (Some(root), Some(uv)) = (repo, find_in_dirs("uv", dirs)) {
        list.push(CoreCommand {
            source: CoreSource::Repo,
            display: format!("uv run --package pdf-translate pdf-translate (repo {})", root.display()),
            program: uv,
            prefix: vec!["run".into(), "--package".into(), "pdf-translate".into(), "pdf-translate".into()],
            cwd: Some(root),
        });
    }
    if let Some(p) = find_in_dirs("pdf-translate", dirs) {
        list.push(direct(CoreSource::Installed, p));
    }
    list
}

pub const INSTALL_HINT: &str = "Không tìm thấy lõi dịch pdf-translate (bản app có sẵn lõi trong gói; bản chạy từ mã nguồn thì cài bằng lệnh: uv tool install --from /đường/dẫn/pdf-translate pdf-translate (cần cài uv trước: brew install uv), hoặc mở ứng dụng này từ chính thư mục mã nguồn pdf-translate để dùng `uv run`).";

/// Chọn ứng viên dùng được đầu tiên. Lỗi nêu từng ứng viên đã thử và lý do loại.
fn pick(list: Vec<CoreCommand>) -> Result<CoreInfo, String> {
    let mut rejected = Vec::new();
    for command in list {
        match check_core(&command) {
            Ok(()) => {
                let version = version_of(&command);
                return Ok(CoreInfo { command, version, skipped: rejected });
            }
            Err(reason) => rejected.push(format!("{} ({reason})", command.display)),
        }
    }
    if rejected.is_empty() {
        Err(INSTALL_HINT.into())
    } else {
        Err(format!("{INSTALL_HINT}\nĐã thử: {}", rejected.join("; ")))
    }
}

/// Tìm lõi theo thứ tự ưu tiên của `candidates_from`.
pub fn locate(custom: Option<&Path>) -> Result<CoreInfo, String> {
    pick(candidates_from(custom, &path_dirs(), repo_root(), resource_dir().as_deref()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(unix)]
    use std::os::unix::fs::PermissionsExt;

    #[cfg(unix)]
    /// Lõi giả: một script trả lời `translate --help`, `--version` và (nếu `with_assist`) `assist --help`.
    fn fake_core(dir: &Path, name: &str, with_assist: bool) -> PathBuf {
        fake_core_with(dir, name, with_assist, true)
    }

    #[cfg(unix)]
    /// Như `fake_core`, chọn thêm có lệnh `annotate` không.
    fn fake_core_with(dir: &Path, name: &str, with_assist: bool, with_annotate: bool) -> PathBuf {
        fake_script(dir, name, with_assist, with_annotate, "")
    }

    #[cfg(unix)]
    /// Lõi đóng gói giả trong `resources/core`: `python/bin/python3` là script bỏ qua ba tham số đầu (`-B -s launch.py`) rồi trả lời
    /// như `fake_core`; `launch.py` chỉ cần có mặt.
    fn fake_bundled(resources: &Path) -> PathBuf {
        let core = resources.join("core");
        std::fs::create_dir_all(&core).unwrap();
        std::fs::write(core.join("launch.py"), "").unwrap();
        fake_script(&core.join("python/bin"), "python3", true, true, "shift 3\n")
    }

    #[cfg(unix)]
    fn fake_script(dir: &Path, name: &str, with_assist: bool, with_annotate: bool, prelude: &str) -> PathBuf {
        std::fs::create_dir_all(dir).unwrap();
        let path = dir.join(name);
        let assist_exit = if with_assist { 0 } else { 2 };
        let annotate_exit = if with_annotate { 0 } else { 2 };
        let script = format!(
            "#!/bin/sh\n{prelude}case \"$1 $2\" in\n  \"translate --help\") echo 'usage: --progress-json'; exit 0;;\n  \"assist --help\") echo 'usage: --stdio'; exit {assist_exit};;\n  \"annotate --help\") echo 'usage: --notes'; exit {annotate_exit};;\n  \"--version \") echo 'pdf-translate 0.0-{name}'; exit 0;;\nesac\nexit 2\n"
        );
        std::fs::write(&path, script).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path
    }

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("pdf-translate-core-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[cfg(unix)] // lõi giả là shell script
    #[test]
    fn core_without_assist_is_skipped_with_reason() {
        let dir = scratch("assist");
        let old = direct(CoreSource::Installed, fake_core(&dir, "old", false));
        let new = direct(CoreSource::Custom, fake_core(&dir, "new", true));
        let info = pick(vec![old, new]).expect("lõi có assist phải được chọn");
        assert_eq!(info.version, "pdf-translate 0.0-new");
        assert_eq!(info.command.source, CoreSource::Custom);
        assert_eq!(info.skipped.len(), 1);
        assert!(info.skipped[0].contains("thiếu lệnh assist"), "{:?}", info.skipped);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)] // lõi giả là shell script
    #[test]
    fn core_without_annotate_is_skipped_with_reason() {
        let dir = scratch("annotate");
        let old = direct(CoreSource::Installed, fake_core_with(&dir, "old", true, false));
        let new = direct(CoreSource::Custom, fake_core_with(&dir, "new", true, true));
        let info = pick(vec![old.clone(), new]).expect("lõi có annotate phải được chọn");
        assert_eq!(info.version, "pdf-translate 0.0-new");
        assert!(info.skipped[0].contains("thiếu lệnh annotate"), "{:?}", info.skipped);
        assert!(pick(vec![old]).unwrap_err().contains("thiếu lệnh annotate"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)] // lõi giả là shell script
    #[test]
    fn only_core_without_assist_is_rejected() {
        let dir = scratch("only-old");
        let old = direct(CoreSource::Installed, fake_core(&dir, "old", false));
        let err = pick(vec![old]).unwrap_err();
        assert!(err.contains("thiếu lệnh assist"), "{err}");
        assert!(err.starts_with(INSTALL_HINT));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_program_is_rejected_not_panicking() {
        let ghost = direct(CoreSource::Custom, PathBuf::from("/khong/co/pdf-translate"));
        assert!(pick(vec![ghost]).unwrap_err().contains("không chạy được"));
        assert_eq!(pick(vec![]).unwrap_err(), INSTALL_HINT);
    }

    #[cfg(unix)] // lõi giả là shell script
    #[test]
    fn repo_core_comes_before_installed_core() {
        let dir = scratch("order");
        let bin = dir.join("bin");
        let installed = fake_core(&bin, "pdf-translate", true);
        fake_core(&bin, "uv", true);
        let custom = fake_core(&dir, "custom", true);
        let repo = dir.join("repo");
        let list = candidates_from(Some(&custom), std::slice::from_ref(&bin), Some(repo.clone()), None);
        let sources: Vec<CoreSource> = list.iter().map(|c| c.source).collect();
        assert_eq!(sources, [CoreSource::Custom, CoreSource::Repo, CoreSource::Installed]);
        assert_eq!(list[1].cwd.as_deref(), Some(repo.as_path()));
        assert_eq!(list[2].program, installed);
        // Không có repo (repo đã bị dời đi): chỉ còn bản cài.
        let list = candidates_from(None, &[bin], None, None);
        assert_eq!(list.iter().map(|c| c.source).collect::<Vec<_>>(), [CoreSource::Installed]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)] // lõi giả là shell script
    #[test]
    fn bundled_core_comes_after_custom_and_before_repo_and_installed() {
        let dir = scratch("bundled-order");
        let bin = dir.join("bin");
        fake_core(&bin, "pdf-translate", true);
        fake_core(&bin, "uv", true);
        let custom = fake_core(&dir, "custom", true);
        let resources = dir.join("Resources");
        let bundled = fake_bundled(&resources);
        let repo = dir.join("repo");
        let list = candidates_from(Some(&custom), std::slice::from_ref(&bin), Some(repo), Some(&resources));
        assert_eq!(list.iter().map(|c| c.source).collect::<Vec<_>>(), [CoreSource::Custom, CoreSource::Bundled, CoreSource::Repo, CoreSource::Installed]);
        assert_eq!(list[1].program, bundled);
        // Không có đường dẫn người dùng đặt: lõi đóng gói đứng đầu.
        let list = candidates_from(None, std::slice::from_ref(&bin), None, Some(&resources));
        assert_eq!(list.iter().map(|c| c.source).collect::<Vec<_>>(), [CoreSource::Bundled, CoreSource::Installed]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_bundled_core_is_not_a_candidate() {
        let dir = scratch("bundled-missing");
        let resources = dir.join("Resources");
        std::fs::create_dir_all(&resources).unwrap();
        assert!(candidates_from(None, &[], None, Some(&resources)).is_empty(), "thư mục Resources không có core thì không có ứng viên");
        assert!(candidates_from(None, &[], None, None).is_empty());
        assert!(bundled_template(Some(&resources)).is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)] // lõi giả là shell script
    #[test]
    fn broken_bundled_core_falls_through_to_next_candidate() {
        let dir = scratch("bundled-broken");
        let resources = dir.join("Resources");
        // Lõi đóng gói hỏng: thoát mã 1 cho mọi lệnh, nên `check_core` loại và lõi kế tiếp được chọn.
        let path = fake_bundled(&resources);
        std::fs::write(&path, "#!/bin/sh\nexit 1\n").unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        let installed = fake_core(&dir.join("bin"), "pdf-translate", true);
        let list = candidates_from(None, &[dir.join("bin")], None, Some(&resources));
        let info = pick(list).expect("lõi kế tiếp phải được chọn");
        assert_eq!(info.command.source, CoreSource::Installed);
        assert_eq!(info.command.program, installed);
        assert_eq!(info.skipped.len(), 1);
        assert!(info.skipped[0].contains("lõi đóng gói trong app"), "{:?}", info.skipped);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Lõi thật do `tools/build-core/build-core.py` dựng (bỏ qua khi chưa dựng): được chọn là `Bundled`, qua `check_core`, và chạy với
    /// môi trường gần như rỗng như trên máy không có uv.
    #[test]
    fn built_bundled_core_is_chosen_and_passes_the_core_check() {
        let resources = Path::new(env!("CARGO_MANIFEST_DIR")).join("resources");
        if bundled_core(Some(&resources)).is_none() {
            eprintln!("bỏ qua: chưa dựng lõi (tools/build-core/build-core.py)");
            return;
        }
        let list = candidates_from(None, &[], None, Some(&resources));
        let info = pick(list).expect("lõi đóng gói phải qua check_core");
        assert_eq!(info.command.source, CoreSource::Bundled);
        assert!(info.version.contains("pdf-translate"), "{}", info.version);
        assert!(bundled_template(Some(&resources)).is_some(), "lõi đóng gói mang theo file mẫu cấu hình");
        let mut cmd = Command::new(&info.command.program);
        cmd.args(&info.command.prefix).args(["translate", "--help"]).env_clear();
        match std::env::var_os("SystemRoot") {
            Some(root) => cmd.env("SystemRoot", root), // Windows: Python không khởi động được khi thiếu biến này
            None => cmd.env("PATH", "/usr/bin:/bin"),
        };
        let out = cmd.output().unwrap();
        assert!(out.status.success() && String::from_utf8_lossy(&out.stdout).contains("--progress-json"));
    }

    #[test]
    fn extended_path_has_homebrew_and_no_duplicates() {
        let path = extended_path();
        let dirs: Vec<PathBuf> = std::env::split_paths(&path).collect();
        assert_eq!(dirs.contains(&PathBuf::from("/opt/homebrew/bin")), cfg!(unix), "Homebrew chỉ có nghĩa trên macOS");
        let mut unique = dirs.clone();
        unique.sort();
        unique.dedup();
        assert_eq!(unique.len(), dirs.len());
    }

    #[test]
    fn repo_root_at_recognizes_only_the_pdf_translate_repo() {
        let root = repo_root_at(Path::new(env!("CARGO_MANIFEST_DIR"))).expect("crate nằm trong repo pdf-translate");
        assert!(root.join("packages/core/pyproject.toml").is_file());
        let dir = scratch("repo-root");
        let manifest = dir.join("apps/desktop/src-tauri");
        std::fs::create_dir_all(dir.join("packages/core")).unwrap();
        std::fs::create_dir_all(&manifest).unwrap();
        assert!(repo_root_at(&manifest).is_none(), "không có pyproject.toml thì không phải repo");
        std::fs::write(dir.join("packages/core/pyproject.toml"), "[project]\nname = \"khac\"\n").unwrap();
        assert!(repo_root_at(&manifest).is_none(), "pyproject.toml của dự án khác thì không phải repo");
        std::fs::write(dir.join("packages/core/pyproject.toml"), "[project]\nname = \"pdf-translate\"\n").unwrap();
        assert_eq!(repo_root_at(&manifest).as_deref(), Some(dir.as_path()));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Bản release không bao giờ dùng repo, kể cả khi đường dẫn biên dịch sẵn trỏ đúng vào một repo hợp lệ (như ở đây).
    #[cfg(not(debug_assertions))]
    #[test]
    fn release_build_never_uses_the_repo() {
        assert!(repo_root_at(Path::new(env!("CARGO_MANIFEST_DIR"))).is_some(), "đường dẫn biên dịch vẫn trỏ vào repo");
        assert_eq!(repo_root(), None);
    }

    #[cfg(debug_assertions)]
    #[test]
    fn repo_root_found_when_built_from_this_repo() {
        let root = repo_root().expect("app nằm trong repo pdf-translate");
        assert!(root.join("packages/core/pyproject.toml").is_file());
        assert!(root.join("uv.lock").is_file(), "gốc repo là gốc workspace uv");
    }

    #[cfg(debug_assertions)] // bản release không dùng lõi của repo
    #[test]
    fn locate_finds_the_repo_core_via_uv() {
        let info = locate(None).expect("lõi trong repo phải dùng được qua uv run");
        assert!(info.version.contains("pdf-translate"));
        assert_eq!(info.command.source, CoreSource::Repo, "repo phải được ưu tiên hơn bản cài trên PATH");
    }
}
