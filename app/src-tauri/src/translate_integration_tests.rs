//! Kiểm thử tích hợp của `translate.rs` với lõi thật và máy chủ LLM giả lập.
//! Chạy: `cargo test translate_integration -- --ignored --nocapture --test-threads=1` (cần `uv`, khoảng một phút).
use crate::core_locator::{self, locate};
use crate::translate::{build_command, group_alive, signal_group, sweep_group, TranslateOptions};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::time::timeout;

const STUB_PORT: u16 = 9915;

fn repo() -> PathBuf {
    core_locator::repo_root().expect("chạy từ mã nguồn repo")
}

struct Stub(std::process::Child);

impl Drop for Stub {
    fn drop(&mut self) {
        // `uv run` sinh tiến trình Python con: dừng cả group, không chỉ uv.
        signal_group(self.0.id() as i32, libc::SIGKILL);
        let _ = self.0.wait();
    }
}

fn start_stub() -> Stub {
    use std::os::unix::process::CommandExt;
    let child = std::process::Command::new("uv")
        .process_group(0)
        .args(["run", "python", "tests/stub-llm.py", "--port", &STUB_PORT.to_string()])
        .env("PATH", core_locator::extended_path())
        .current_dir(repo())
        .stdout(Stdio::null())
        .spawn()
        .expect("không chạy được uv");
    for _ in 0..100 {
        if std::net::TcpStream::connect(("127.0.0.1", STUB_PORT)).is_ok() {
            return Stub(child);
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    panic!("stub LLM không lên");
}

fn command(out: &Path) -> Command {
    let core = locate(None).expect("lõi");
    let options = TranslateOptions { env_file: None, pages: Some("1-2".into()), no_review: true, ignore_cache: true, out: Some(out.display().to_string()), core_path: None };
    let pdf = repo().join("samples/bert/bert.pdf");
    let mut cmd = build_command(&core, &pdf.display().to_string(), &options);
    cmd.args(["--model", "openai/stub", "--api-base", &format!("http://127.0.0.1:{STUB_PORT}/v1")]);
    cmd.env("OPENAI_API_KEY", "stub");
    cmd
}

#[tokio::test]
#[ignore]
async fn streams_json_events_and_finishes() {
    let _stub = start_stub();
    let out = std::env::temp_dir().join("pdf-translate-rs-stream");
    let _ = std::fs::remove_dir_all(&out);
    let mut child = command(&out).spawn().unwrap();
    let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
    let (mut stages, mut last) = (Vec::new(), None);
    while let Some(line) = lines.next_line().await.unwrap() {
        let event: serde_json::Value = serde_json::from_str(&line).unwrap_or_else(|_| panic!("stdout lẫn log: {line}"));
        if event["type"] == "stage" {
            stages.push(event["stage"].as_str().unwrap().to_string());
        }
        last = Some(event);
    }
    assert_eq!(child.wait().await.unwrap().code(), Some(0));
    assert_eq!(stages, ["glossary", "translate"]);
    let done = last.unwrap();
    assert_eq!(done["type"], "done");
    assert!(done["result"]["outputs"].as_array().unwrap().len() >= 2);
}

#[tokio::test]
#[ignore]
async fn cancel_stops_whole_process_group() {
    let _stub = start_stub();
    let out = std::env::temp_dir().join("pdf-translate-rs-cancel");
    let _ = std::fs::remove_dir_all(&out);
    let mut child = command(&out).spawn().unwrap();
    let pid = child.id().unwrap() as i32;
    let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
    // Chờ giai đoạn dịch chạy được một lúc rồi hủy.
    while let Some(line) = lines.next_line().await.unwrap() {
        let event: serde_json::Value = serde_json::from_str(&line).unwrap();
        if event["type"] == "progress" && event["stage"] == "translate" {
            tokio::time::sleep(Duration::from_millis(1500)).await;
            break;
        }
    }
    let started = std::time::Instant::now();
    signal_group(pid, libc::SIGTERM);
    let status = timeout(Duration::from_secs(10), child.wait()).await.expect("không thoát trong 10 giây").unwrap();
    sweep_group(pid).await;
    assert_eq!(status.code(), Some(130), "lõi phải thoát mã 130 khi bị SIGTERM");
    assert!(!group_alive(pid), "còn tiến trình mồ côi trong group");
    assert!(started.elapsed() < Duration::from_secs(10));
    let result: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(out.join("result.json")).unwrap()).unwrap();
    assert_eq!(result["status"], "cancelled");
}
