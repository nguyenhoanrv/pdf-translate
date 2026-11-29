//! Welcome screen: creates the config file from the repo's template and checks the connection through the core.
//!
//! `copy_env_template` never writes into `.env.example` itself (the file is in git, so a key written there is easy to commit): it copies
//! the template to a place the user picks with a save dialog, refuses to overwrite, and refuses a place inside a git repo that is not
//! ignored, writes mode `0600`, then opens it with `open -t` (the default text editor). The webview needs no extra `opener` permission.
//!
//! `check_connection` runs the core's `pdf-translate check` and returns the JSON line the core prints verbatim (the core already masks
//! the key). Rust makes no network calls of its own.

use crate::core_locator::{self, CoreInfo};
use crate::translate::{normalize_model, prepare_core_child, validate_env_file, NO_ENV_FILE};
use std::fs;
use std::io::Write;
#[cfg(unix)]
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tokio::process::Command;

pub const TEMPLATE_FILE: &str = ".env.example";
/// The template is only a few KB.
const MAX_TEMPLATE_BYTES: u64 = 256 * 1024;
/// The core sends one cheapest request with no retries; the first `uv run` may have to sync the environment.
const CHECK_TIMEOUT: Duration = Duration::from_secs(120);

/// Template at the repo root (debug builds run from this repo's sources); without a repo (every release build), the copy shipped with the core bundled in the app.
pub fn template_path() -> Result<PathBuf, String> {
    if let Some(root) = core_locator::repo_root() {
        return Ok(root.join(TEMPLATE_FILE));
    }
    core_locator::bundled_template(core_locator::resource_dir().as_deref())
        .ok_or_else(|| "Không tìm thấy file mẫu cấu hình (không có mã nguồn pdf-translate và không có trong gói app).".to_string())
}

/// Root of the git repo containing `path` (the nearest parent directory with `.git`), if any.
fn git_root(path: &Path) -> Option<PathBuf> {
    path.ancestors().skip(1).find(|dir| dir.join(".git").exists()).map(Path::to_path_buf)
}

/// `git check-ignore`: true when `path` is ignored in repo `root`. If git cannot run, report an error (no guessing).
fn git_ignores(root: &Path, path: &Path) -> Result<bool, String> {
    let status = crate::proc_tree::no_window(&mut std::process::Command::new("git"))
        .arg("-C")
        .arg(root)
        .args(["check-ignore", "-q", "--"])
        .arg(path)
        .env("PATH", core_locator::extended_path())
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map_err(|e| format!("Không chạy được git để kiểm {}: {e}", root.display()))?;
    match status.code() {
        Some(0) => Ok(true),
        Some(1) => Ok(false),
        _ => Err(format!("git không kiểm được {} có bị ignore không.", path.display())),
    }
}

/// Checks the destination the user picked: absolute path, no `..`, not named `.env.example`, no file there yet, not inside
/// a git repo unless ignored.
pub fn check_dest(dest: &str) -> Result<PathBuf, String> {
    let path = Path::new(dest);
    if dest.is_empty() || !path.is_absolute() || path.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err(format!("Nơi lưu \"{dest}\" không hợp lệ."));
    }
    let name = path.file_name().and_then(|n| n.to_str()).ok_or_else(|| format!("Nơi lưu \"{dest}\" không hợp lệ."))?;
    if name == TEMPLATE_FILE {
        return Err("Không ghi vào file mẫu .env.example: key ghi vào đó dễ bị commit lên git. Hãy chọn tên khác, ví dụ .env.".into());
    }
    if fs::symlink_metadata(path).is_ok() {
        return Err(format!("{dest} đã có. App không ghi đè file cấu hình; hãy chọn tên khác hoặc mở file đó trong Cài đặt."));
    }
    if let Some(root) = git_root(path)
        && !git_ignores(&root, path)?
    {
        return Err(format!("{dest} nằm trong repo git {} mà không bị ignore: key có thể bị commit. Hãy chọn chỗ khác, ví dụ ~/.config/pdf-translate/.env.", root.display()));
    }
    Ok(path.to_path_buf())
}

/// Copies the template `template` to `dest` (already through `check_dest`) with mode `0600`; a missing parent directory is created with mode `0700` (Unix;
/// on Windows a file in the user profile is readable only by that user anyway, through the directory's inherited permissions).
/// `create_new`: a file that appears at `dest` after the check is not overwritten either.
pub fn copy_template(template: &Path, dest: &Path) -> Result<(), String> {
    let bytes = crate::sidecar_files::read_limited(template, MAX_TEMPLATE_BYTES)?.ok_or_else(|| format!("Không thấy file mẫu {}.", template.display()))?;
    if let Some(parent) = dest.parent() {
        let mut dirs = fs::DirBuilder::new();
        dirs.recursive(true);
        #[cfg(unix)]
        dirs.mode(0o700);
        dirs.create(parent).map_err(|e| format!("Không tạo được thư mục {}: {e}", parent.display()))?;
    }
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    options.mode(0o600);
    let mut file = options
        .open(dest)
        .map_err(|e| format!("Không tạo được {}: {e}", dest.display()))?;
    let written = file.write_all(&bytes).and_then(|_| file.sync_all());
    if let Err(e) = written {
        drop(file);
        let _ = fs::remove_file(dest);
        return Err(format!("Không ghi được {}: {e}", dest.display()));
    }
    Ok(())
}

/// Creates the config file from `.env.example` at `dest`, then opens it in the text editor; returns the path written.
#[tauri::command]
pub async fn copy_env_template(dest: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dest = check_dest(&dest)?;
        copy_template(&template_path()?, &dest)?;
        // macOS: the default text editor (`open -t`); elsewhere: Notepad (a `.env` file is not associated with any app on Windows).
        let opened = if cfg!(target_os = "macos") {
            std::process::Command::new("/usr/bin/open").arg("-t").arg(&dest).spawn().map(drop).map_err(|e| e.to_string())
        } else {
            tauri_plugin_opener::open_path(&dest, Some("notepad.exe")).map_err(|e| e.to_string())
        };
        opened.map_err(|e| format!("Đã tạo {} nhưng không mở được: {e}", dest.display()))?;
        Ok(dest.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The `check` command as an argument array; the environment is cleaned as for every core spawn (the key only comes from `--env-file`).
pub fn build_check_command(core: &CoreInfo, env_file: Option<&str>, model: Option<&str>) -> Command {
    let c = &core.command;
    let mut cmd = Command::new(&c.program);
    cmd.args(&c.prefix).arg("check").arg("--env-file").arg(env_file.filter(|s| !s.is_empty()).unwrap_or(NO_ENV_FILE));
    if let Ok(Some(model)) = normalize_model(model) {
        cmd.arg("--model").arg(model);
    }
    if let Some(cwd) = &c.cwd {
        cmd.current_dir(cwd);
    }
    prepare_core_child(&mut cmd);
    cmd.stdin(Stdio::null());
    cmd
}

/// Last JSON line of stdout: an object with a bool `ok`.
pub fn parse_check(stdout: &str) -> Result<serde_json::Value, String> {
    let line = stdout.lines().rev().find(|l| !l.trim().is_empty()).ok_or("Lõi không trả kết quả kiểm tra.")?;
    let value: serde_json::Value = serde_json::from_str(line).map_err(|e| format!("Kết quả kiểm tra của lõi sai dạng ({e})."))?;
    if !value.get("ok").is_some_and(|v| v.is_boolean()) {
        return Err("Kết quả kiểm tra của lõi thiếu trường ok.".into());
    }
    Ok(value)
}

/// Last non-empty line of stderr, reported when the core could not print JSON (for example a core too old to have the `check` command).
fn last_line(stderr: &str) -> Option<&str> {
    stderr.lines().map(str::trim).rfind(|l| !l.is_empty())
}

pub async fn run_check(core: &CoreInfo, env_file: Option<&str>, model: Option<&str>) -> Result<serde_json::Value, String> {
    let child = build_check_command(core, env_file, model).spawn().map_err(|e| format!("Không chạy được lõi ({}): {e}", core.command.display))?;
    let output = match tokio::time::timeout(CHECK_TIMEOUT, child.wait_with_output()).await {
        Ok(out) => out.map_err(|e| e.to_string())?,
        // `kill_on_drop`: the process is killed when the future is dropped.
        Err(_) => return Err("Kiểm tra kết nối quá lâu, đã dừng.".into()),
    };
    // Code 1 means `ok: false` with a reason: still read the JSON.
    parse_check(&String::from_utf8_lossy(&output.stdout)).map_err(|why| match last_line(&String::from_utf8_lossy(&output.stderr)) {
        Some(line) => format!("{why} Lõi báo: {line}"),
        None => why,
    })
}

/// Checks the config file and the connection to the model with `pdf-translate check`. `core_path` is the core the user picked in Settings.
#[tauri::command]
pub async fn check_connection(env_file: Option<String>, model: Option<String>, core_path: Option<String>) -> Result<serde_json::Value, String> {
    validate_env_file(env_file.as_deref())?;
    normalize_model(model.as_deref())?;
    let core = tauri::async_runtime::spawn_blocking(move || core_locator::locate(core_path.as_deref().map(Path::new))).await.map_err(|e| e.to_string())??;
    run_check(&core, env_file.as_deref(), model.as_deref()).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(unix)]
    use std::os::unix::fs::PermissionsExt;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("pdf-translate-onboarding-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dunce::canonicalize(dir).unwrap()
    }

    #[cfg(unix)]
    fn template(dir: &Path) -> PathBuf {
        let t = dir.join("mau.env");
        fs::write(&t, "OPENROUTER_API_KEY=\nPDF_TRANSLATE_MODEL=openrouter/deepseek/deepseek-chat\n").unwrap();
        t
    }

    fn s(p: &Path) -> String {
        p.to_string_lossy().into_owned()
    }

    #[test]
    #[cfg(unix)]
    fn template_is_copied_with_owner_only_permissions_into_a_new_folder() {
        let dir = scratch("copy");
        let dest = dir.join("config/pdf-translate/.env");
        let checked = check_dest(&s(&dest)).unwrap();
        copy_template(&template(&dir), &checked).unwrap();
        assert_eq!(fs::read_to_string(&dest).unwrap(), fs::read_to_string(template(&dir)).unwrap());
        assert_eq!(fs::metadata(&dest).unwrap().permissions().mode() & 0o777, 0o600);
        assert_eq!(fs::metadata(dest.parent().unwrap()).unwrap().permissions().mode() & 0o777, 0o700);
    }

    #[test]
    #[cfg(unix)]
    fn refuses_to_overwrite_or_to_write_the_template_itself() {
        let dir = scratch("refuse");
        let existing = dir.join(".env");
        fs::write(&existing, "KEY=giữ nguyên").unwrap();
        assert!(check_dest(&s(&existing)).unwrap_err().contains("đã có"));
        assert!(copy_template(&template(&dir), &existing).is_err(), "create_new cũng chặn");
        assert_eq!(fs::read_to_string(&existing).unwrap(), "KEY=giữ nguyên");
        assert!(check_dest(&s(&dir.join("khac/.env.example"))).unwrap_err().contains(".env.example"));
        // A dangling symlink at the destination also counts as "already exists".
        std::os::unix::fs::symlink(dir.join("mat-tich"), dir.join("treo.env")).unwrap();
        assert!(check_dest(&s(&dir.join("treo.env"))).is_err());
        for bad in ["", ".env", "tuong-doi/.env", "/tmp/../etc/.env"] {
            assert!(check_dest(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn refuses_a_git_repo_unless_the_file_is_ignored() {
        let dir = scratch("git");
        let repo = dir.join("repo");
        fs::create_dir_all(&repo).unwrap();
        let init = std::process::Command::new("git").arg("init").arg("-q").arg(&repo).env("PATH", core_locator::extended_path()).status().unwrap();
        assert!(init.success());
        assert!(check_dest(&s(&repo.join(".env"))).unwrap_err().contains("không bị ignore"));
        assert!(check_dest(&s(&repo.join("sub/dir/.env"))).is_err(), "thư mục con chưa có vẫn thuộc repo");
        fs::write(repo.join(".gitignore"), ".env\n").unwrap();
        assert_eq!(check_dest(&s(&repo.join(".env"))).unwrap(), repo.join(".env"));
        // Outside a repo, git is not needed.
        assert!(check_dest(&s(&dir.join("ngoai/.env"))).is_ok());
    }

    fn core_at(program: PathBuf, prefix: Vec<String>) -> CoreInfo {
        CoreInfo { command: core_locator::CoreCommand { source: core_locator::CoreSource::Custom, display: program.display().to_string(), program, prefix, cwd: None }, version: "t".into(), skipped: vec![] }
    }

    fn core() -> CoreInfo {
        core_at("/bin/pdf-translate".into(), vec!["--x".into()])
    }

    /// Fake core: prints `stdout`, then exits with code `code`.
    #[cfg(unix)]
    fn script(dir: &Path, stdout: &str, code: i32) -> CoreInfo {
        let path = dir.join(format!("check-{code}.sh"));
        fs::write(&path, format!("#!/bin/sh\necho 'log của lõi' >&2\nprintf '%s\\n' '{stdout}'\nexit {code}\n")).unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
        core_at(path, vec![])
    }

    #[tokio::test]
    #[cfg(unix)]
    async fn run_check_returns_the_core_json_even_when_it_exits_1() {
        let dir = scratch("run");
        let failed = run_check(&script(&dir, r#"{"ok": false, "model": "m", "latency_s": null, "price_known": false, "error": "thiếu key"}"#, 1), None, None).await.unwrap();
        assert_eq!(failed["ok"], false);
        let ok = run_check(&script(&dir, r#"{"ok": true, "model": "m", "latency_s": 0.8, "price_known": true, "error": null}"#, 0), None, None).await.unwrap();
        assert_eq!(ok["latency_s"], 0.8);
        let err = run_check(&script(&dir, "", 2), None, None).await.unwrap_err();
        assert!(err.contains("log của lõi"), "{err}");
    }

    #[test]
    fn check_command_passes_env_file_and_model_as_arguments() {
        let args = |env: Option<&str>, model: Option<&str>| -> Vec<String> {
            build_check_command(&core(), env, model).as_std().get_args().map(|a| a.to_string_lossy().into_owned()).collect()
        };
        assert_eq!(args(Some("/a b/.env"), Some(" openai/gpt-4o ")), ["--x", "check", "--env-file", "/a b/.env", "--model", "openai/gpt-4o"]);
        assert_eq!(args(None, None), ["--x", "check", "--env-file", NO_ENV_FILE]);
        assert_eq!(args(Some(""), Some("--bad")), ["--x", "check", "--env-file", NO_ENV_FILE], "model sai cú pháp không đi tiếp");
    }

    #[test]
    fn check_output_is_the_core_json_line() {
        let ok = parse_check("log lạ\n{\"ok\": false, \"model\": \"m\", \"latency_s\": null, \"price_known\": false, \"error\": \"thiếu key ***\"}\n\n").unwrap();
        assert_eq!((ok["ok"].as_bool(), ok["error"].as_str()), (Some(false), Some("thiếu key ***")));
        assert!(parse_check("").is_err());
        assert!(parse_check("không phải json").is_err());
        assert!(parse_check("{\"ok\": \"yes\"}").unwrap_err().contains("ok"));
        assert_eq!(last_line("a\n  lỗi: không có lệnh check \n\n"), Some("lỗi: không có lệnh check"));
    }
}
