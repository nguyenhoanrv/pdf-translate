//! Tìm lõi dịch `pdf-translate` để spawn.
//!
//! App mở từ Finder không có PATH của shell nên không thấy `~/.local/bin` hay `/opt/homebrew/bin`; module này tự ghép
//! PATH mở rộng và truyền cho tiến trình con để `uv`, `tesseract`, `ocrmypdf` cũng được tìm thấy. (Crate `fix-path-env`
//! chỉ có trên GitHub, không có trên crates.io, nên không kéo dependency git cho việc này.)
//!
//! Thứ tự tìm: đường dẫn người dùng đặt, `~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin`, PATH, rồi chế độ dev:
//! `uv run pdf-translate` với thư mục chạy là gốc repo (nhận ra bằng `pyproject.toml` có `name = "pdf-translate"` ở
//! thư mục cha của `app/`). Mỗi ứng viên phải qua kiểm tra `translate --help` có `--progress-json`, nên một bản lõi
//! cũ đã cài sẵn không chặn đường của bản trong repo.

use serde::Serialize;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::io::Read;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

#[derive(Clone, Debug, Serialize)]
pub struct CoreCommand {
    pub program: PathBuf,
    /// Tham số đứng trước `translate` (ví dụ `run pdf-translate` khi gọi qua `uv`).
    pub prefix: Vec<String>,
    /// Thư mục chạy; chế độ dev dùng gốc repo để `uv` thấy `pyproject.toml`.
    pub cwd: Option<PathBuf>,
    /// Chuỗi người đọc được, hiện trong màn hình lỗi và thông tin lõi.
    pub display: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct CoreInfo {
    pub command: CoreCommand,
    pub version: String,
}

fn home() -> Option<PathBuf> {
    std::env::var_os("HOME").map(PathBuf::from)
}

/// Các thư mục thường chứa công cụ dòng lệnh mà app GUI không thừa hưởng từ shell.
pub fn extra_path_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(h) = home() {
        dirs.push(h.join(".local/bin"));
        dirs.push(h.join(".cargo/bin"));
    }
    dirs.push(PathBuf::from("/opt/homebrew/bin"));
    dirs.push(PathBuf::from("/usr/local/bin"));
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

fn find_in_dirs(name: &str, dirs: &[PathBuf]) -> Option<PathBuf> {
    dirs.iter().map(|d| d.join(name)).find(|p| p.is_file())
}

fn path_dirs() -> Vec<PathBuf> {
    std::env::split_paths(&extended_path()).collect()
}

/// Gốc repo nếu app đang chạy từ mã nguồn của chính repo này (`app/src-tauri` nằm hai cấp dưới gốc).
pub fn repo_root() -> Option<PathBuf> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).parent()?.parent()?.to_path_buf();
    let pyproject = std::fs::read_to_string(root.join("pyproject.toml")).ok()?;
    pyproject
        .lines()
        .any(|l| l.replace(' ', "") == "name=\"pdf-translate\"")
        .then_some(root)
}

fn command_of(c: &CoreCommand) -> Command {
    let mut cmd = Command::new(&c.program);
    cmd.args(&c.prefix).env("PATH", extended_path());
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

/// Lõi dùng được khi `translate --help` thoát 0 và nhắc tới `--progress-json`.
fn supports_progress_json(c: &CoreCommand) -> bool {
    let mut cmd = command_of(c);
    cmd.args(["translate", "--help"]);
    output_within_timeout(cmd).map(|(ok, out)| ok && out.contains("--progress-json")).unwrap_or(false)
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

fn direct(program: PathBuf) -> CoreCommand {
    CoreCommand { display: program.display().to_string(), program, prefix: vec![], cwd: None }
}

/// Danh sách ứng viên theo thứ tự ưu tiên.
fn candidates(custom: Option<&Path>) -> Vec<CoreCommand> {
    let mut list = Vec::new();
    if let Some(p) = custom.filter(|p| p.is_file()) {
        list.push(direct(p.to_path_buf()));
    }
    if let Some(p) = find_in_dirs("pdf-translate", &path_dirs()) {
        list.push(direct(p));
    }
    if let (Some(root), Some(uv)) = (repo_root(), find_in_dirs("uv", &path_dirs())) {
        list.push(CoreCommand {
            display: format!("uv run pdf-translate (trong {})", root.display()),
            program: uv,
            prefix: vec!["run".into(), "pdf-translate".into()],
            cwd: Some(root),
        });
    }
    list
}

pub const INSTALL_HINT: &str = "Không tìm thấy lõi dịch pdf-translate. Cài bằng lệnh: uv tool install --from /đường/dẫn/pdf-translate pdf-translate (cần cài uv trước: brew install uv), hoặc mở ứng dụng này từ chính thư mục mã nguồn pdf-translate để dùng `uv run`.";

/// Tìm lõi dùng được đầu tiên. Lỗi nêu từng ứng viên đã thử và lý do loại.
pub fn locate(custom: Option<&Path>) -> Result<CoreInfo, String> {
    let list = candidates(custom);
    let mut rejected = Vec::new();
    for command in list {
        if supports_progress_json(&command) {
            let version = version_of(&command);
            return Ok(CoreInfo { command, version });
        }
        rejected.push(format!("{} (không chạy được hoặc quá cũ, thiếu --progress-json)", command.display));
    }
    if rejected.is_empty() {
        Err(INSTALL_HINT.into())
    } else {
        Err(format!("{INSTALL_HINT}\nĐã thử: {}", rejected.join("; ")))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extended_path_has_homebrew_and_no_duplicates() {
        let path = extended_path();
        let dirs: Vec<PathBuf> = std::env::split_paths(&path).collect();
        assert!(dirs.contains(&PathBuf::from("/opt/homebrew/bin")));
        let mut unique = dirs.clone();
        unique.sort();
        unique.dedup();
        assert_eq!(unique.len(), dirs.len());
    }

    #[test]
    fn repo_root_found_when_built_from_this_repo() {
        let root = repo_root().expect("app nằm trong repo pdf-translate");
        assert!(root.join("pyproject.toml").is_file());
    }

    #[test]
    fn locate_finds_the_repo_core_via_uv() {
        let info = locate(None).expect("lõi trong repo phải dùng được qua uv run");
        assert!(info.version.contains("pdf-translate"));
    }
}
