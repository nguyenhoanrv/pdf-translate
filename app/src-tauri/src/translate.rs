//! Chạy lõi `pdf-translate translate --progress-json` như một tiến trình con và chuyển sự kiện cho giao diện.
//!
//! Hợp đồng (xem README gốc, mục `--progress-json`): mỗi dòng stdout là một JSON; stderr là log người đọc.
//! Giao diện nhận ba loại sự kiện Tauri:
//!   `translate://event`   payload là nguyên sự kiện JSONL của lõi
//!   `translate://stderr`  payload là một dòng log (chuỗi)
//!   `translate://exit`    payload `{ code, cancelled }` khi tiến trình đã kết thúc và dọn xong
//! Tiến trình chạy trong process group riêng để hủy dọn được cả cây con (BabelDOC, ocrmypdf, tesseract).

use crate::core_locator::{self, CoreInfo};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};
use tokio::process::Command;

const GRACE_BEFORE_KILL: Duration = Duration::from_secs(5);

#[derive(Default)]
pub struct JobState(Mutex<Option<Job>>);

struct Job {
    /// `None` khi đang tìm lõi, chưa có tiến trình.
    pid: Option<i32>,
    cancelled: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslateOptions {
    pub env_file: Option<String>,
    pub pages: Option<String>,
    #[serde(default)]
    pub no_review: bool,
    #[serde(default)]
    pub ignore_cache: bool,
    pub out: Option<String>,
    /// Đường dẫn lõi do người dùng đặt (lưu trong store).
    pub core_path: Option<String>,
}

#[derive(Serialize, Clone)]
struct ExitPayload {
    code: Option<i32>,
    cancelled: bool,
}

pub(crate) fn signal_group(pid: i32, signal: i32) -> bool {
    // SAFETY: killpg chỉ gửi tín hiệu tới process group do chính ta tạo (pgid == pid của con).
    unsafe { libc::killpg(pid, signal) == 0 }
}

pub(crate) fn group_alive(pid: i32) -> bool {
    signal_group(pid, 0)
}

/// Dọn mọi tiến trình còn sót trong group sau khi lãnh đạo đã thoát: TERM, chờ chút, rồi KILL.
pub(crate) async fn sweep_group(pid: i32) {
    if !group_alive(pid) {
        return;
    }
    signal_group(pid, libc::SIGTERM);
    for _ in 0..20 {
        tokio::time::sleep(Duration::from_millis(100)).await;
        if !group_alive(pid) {
            return;
        }
    }
    signal_group(pid, libc::SIGKILL);
}

/// Chuẩn bị tham số theo mảng, không ghép chuỗi shell, để đường dẫn có dấu tiếng Việt và khoảng trắng an toàn.
pub fn build_command(core: &CoreInfo, input: &str, options: &TranslateOptions) -> Command {
    let c = &core.command;
    let mut cmd = Command::new(&c.program);
    cmd.args(&c.prefix).arg("translate").arg(input).arg("--progress-json");
    if let Some(env) = options.env_file.as_deref().filter(|s| !s.is_empty()) {
        cmd.arg("--env-file").arg(env);
    }
    if let Some(pages) = options.pages.as_deref().filter(|s| !s.trim().is_empty()) {
        cmd.arg("--pages").arg(pages.trim());
    }
    if options.no_review {
        cmd.arg("--no-review");
    }
    if options.ignore_cache {
        cmd.arg("--ignore-cache");
    }
    if let Some(out) = options.out.as_deref().filter(|s| !s.is_empty()) {
        cmd.arg("--out").arg(out);
    }
    match &c.cwd {
        Some(cwd) => cmd.current_dir(cwd),
        // Cài đặt toàn cục: chạy cạnh file PDF để `.env` mặc định (nếu người dùng không chọn file) là của thư mục đó.
        None => match PathBuf::from(input).parent() {
            Some(dir) if dir.is_dir() => cmd.current_dir(dir),
            _ => &mut cmd,
        },
    };
    cmd.env("PATH", core_locator::extended_path())
        .env("PYTHONUNBUFFERED", "1")
        .env("PYTHONIOENCODING", "utf-8")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .process_group(0);
    cmd
}

async fn forward_lines<R: AsyncRead + Unpin>(app: AppHandle, reader: R, is_stdout: bool) {
    // Đọc theo byte rồi giải mã mềm: một dòng không phải UTF-8 (đầu ra thô của tesseract, ghostscript) không được làm đóng pipe,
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
        if is_stdout {
            match serde_json::from_str::<serde_json::Value>(&line) {
                Ok(event) => {
                    let _ = app.emit("translate://event", event);
                }
                // stdout chỉ nên có JSON; dòng lạ vẫn hiện trong khung log thay vì mất.
                Err(_) => {
                    let _ = app.emit("translate://stderr", line);
                }
            }
        } else {
            let _ = app.emit("translate://stderr", line);
        }
    }
}

fn clear_job(app: &AppHandle) -> bool {
    let state = app.state::<JobState>();
    let mut guard = state.0.lock().unwrap();
    let cancelled = guard.as_ref().map(|j| j.cancelled).unwrap_or(false);
    *guard = None;
    cancelled
}

#[tauri::command]
pub async fn core_info(core_path: Option<String>) -> Result<CoreInfo, String> {
    tauri::async_runtime::spawn_blocking(move || core_locator::locate(core_path.as_deref().map(std::path::Path::new)))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn start_translate(app: AppHandle, state: State<'_, JobState>, input: String, options: TranslateOptions) -> Result<(), String> {
    {
        let mut guard = state.0.lock().unwrap();
        if guard.is_some() {
            return Err("Đang có một lần dịch chạy. Hãy chờ hoặc dừng lần đó trước.".into());
        }
        *guard = Some(Job { pid: None, cancelled: false });
    }
    let core_path = options.core_path.clone();
    let core = match tauri::async_runtime::spawn_blocking(move || core_locator::locate(core_path.as_deref().map(std::path::Path::new))).await {
        Ok(Ok(core)) => core,
        Ok(Err(e)) => {
            clear_job(&app);
            return Err(e);
        }
        Err(e) => {
            clear_job(&app);
            return Err(e.to_string());
        }
    };
    let cancelled_early = state.0.lock().unwrap().as_ref().map(|j| j.cancelled).unwrap_or(true);
    if cancelled_early {
        clear_job(&app);
        return Err("Đã hủy".into());
    }

    let mut child = match build_command(&core, &input, &options).spawn() {
        Ok(child) => child,
        Err(e) => {
            clear_job(&app);
            return Err(format!("Không chạy được lõi dịch ({}): {e}", core.command.display));
        }
    };
    let pid = child.id().map(|p| p as i32);
    let cancelled_meanwhile = match state.0.lock().unwrap().as_mut() {
        Some(job) => {
            job.pid = pid;
            job.cancelled
        }
        None => false,
    };
    // Lệnh dừng đến sau lần kiểm tra trước nhưng trước khi có pid: gửi tín hiệu ngay bây giờ, nếu không nó bị mất.
    if let (true, Some(pid)) = (cancelled_meanwhile, pid) {
        schedule_stop(pid);
    }

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let app_for_task = app.clone();
    tauri::async_runtime::spawn(async move {
        let out_task = stdout.map(|s| tokio::spawn(forward_lines(app_for_task.clone(), s, true)));
        let err_task = stderr.map(|s| tokio::spawn(forward_lines(app_for_task.clone(), s, false)));
        let code = child.wait().await.ok().and_then(|s| s.code());
        if let Some(pid) = pid {
            sweep_group(pid).await;
        }
        for task in [out_task, err_task].into_iter().flatten() {
            let _ = task.await;
        }
        let cancelled = clear_job(&app_for_task);
        let _ = app_for_task.emit("translate://exit", ExitPayload { code, cancelled });
    });
    Ok(())
}

#[tauri::command]
pub fn cancel_translate(state: State<'_, JobState>) -> Result<(), String> {
    let pid = {
        let mut guard = state.0.lock().unwrap();
        let Some(job) = guard.as_mut() else {
            return Ok(());
        };
        job.cancelled = true;
        job.pid
    };
    if let Some(pid) = pid {
        schedule_stop(pid);
    }
    Ok(())
}

/// SIGTERM cho cả group; nếu lõi không thoát trong 5 giây thì buộc dừng.
fn schedule_stop(pid: i32) {
    signal_group(pid, libc::SIGTERM);
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(GRACE_BEFORE_KILL).await;
        if group_alive(pid) {
            signal_group(pid, libc::SIGKILL);
        }
    });
}

/// Gọi khi app thoát: không để lại tiến trình dịch mồ côi.
pub fn shutdown(app: &AppHandle) {
    let pid = app.state::<JobState>().0.lock().unwrap().as_ref().and_then(|j| j.pid);
    if let Some(pid) = pid {
        signal_group(pid, libc::SIGKILL);
    }
}
