mod assist;
#[cfg(all(test, unix))] // lõi giả là shell script, dừng tiến trình bằng tín hiệu Unix
mod assist_integration_tests;
#[cfg(test)]
mod contract_corpus;
/// Types generated from `packages/contracts/schema/` (do not edit; `npm run gen --workspace @pdf-translate/contracts`).
/// The app uses only some of them, and the generated files cannot carry the allowances themselves: unused types, and
/// the `done` event that holds a whole `result.json` next to small variants.
#[allow(dead_code, clippy::large_enum_variant)]
mod contracts;
mod core_locator;
mod env_check;
mod export_notes;
mod onboarding;
mod proc_tree;
mod recents;
mod sidecar_files;
mod translate;
#[cfg(all(test, unix))]
mod translate_integration_tests;

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{Emitter, Manager};

/// Thoát app có chờ giao diện ghi nốt (ghi chú, chat, chỗ sửa): lần đầu người dùng thoát thì giữ app lại và báo giao diện;
/// giao diện gọi `exit_after_flush` khi xong. Giao diện không trả lời trong `EXIT_GRACE` thì vẫn thoát, để app không treo.
const EXIT_GRACE: Duration = Duration::from_secs(4);

#[derive(Default)]
pub struct ExitGate {
    asked: AtomicBool,
    confirmed: AtomicBool,
}

impl ExitGate {
    /// True nếu phải giữ app lại để giao diện ghi nốt (chỉ lần đầu); false nếu được thoát luôn.
    fn hold(&self) -> bool {
        !self.confirmed.load(Ordering::SeqCst) && !self.asked.swap(true, Ordering::SeqCst)
    }

    /// Đang chờ giao diện: yêu cầu thoát thêm lần nữa thì vẫn giữ (không thoát giữa chừng, cũng không phát lại).
    fn waiting(&self) -> bool {
        self.asked.load(Ordering::SeqCst) && !self.confirmed.load(Ordering::SeqCst)
    }

    fn confirm(&self) {
        self.confirmed.store(true, Ordering::SeqCst);
    }
}

/// Lần đầu có yêu cầu thoát: báo giao diện ghi nốt và hẹn giờ thoát cứng. True nếu phải giữ app lại.
fn begin_exit(app: &tauri::AppHandle) -> bool {
    if !app.state::<ExitGate>().hold() {
        return false;
    }
    let _ = app.emit("app://exit-requested", ());
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(EXIT_GRACE);
        handle.state::<ExitGate>().confirm();
        handle.exit(0);
    });
    true
}

/// Giao diện đã ghi xong: cho app thoát.
#[tauri::command]
fn exit_after_flush(app: tauri::AppHandle) {
    app.state::<ExitGate>().confirm();
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .manage(translate::JobState::default())
        .manage(sidecar_files::KnownDirs::default())
        .manage(sidecar_files::RunStatsCache::default())
        .manage(export_notes::ExportedFiles::default())
        .manage(ExitGate::default())
        .setup(|app| {
            if let Ok(dir) = app.path().resource_dir() {
                core_locator::set_resource_dir(dir);
            }
            app.manage(assist::host_for(app.handle()));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            recents::probe_translation,
            recents::list_recents,
            recents::add_recent,
            recents::remove_recent,
            recents::set_last_page,
            translate::core_info,
            translate::start_translate,
            translate::cancel_translate,
            env_check::check_env_file,
            assist::assist_configure,
            assist::assist_ask,
            assist::assist_cancel,
            sidecar_files::load_notes,
            sidecar_files::save_notes,
            sidecar_files::load_chat,
            sidecar_files::save_chat,
            sidecar_files::load_overrides,
            sidecar_files::save_overrides,
            sidecar_files::load_user_glossary,
            sidecar_files::save_user_glossary,
            sidecar_files::load_paragraph_map,
            sidecar_files::load_rebuild_baseline,
            sidecar_files::load_review,
            sidecar_files::list_run_stats,
            onboarding::copy_env_template,
            onboarding::check_connection,
            export_notes::export_notes,
            export_notes::open_exported,
            exit_after_flush,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            match event {
                // Đóng cửa sổ chính: giữ cửa sổ lại để giao diện ghi nốt (nếu đóng ngay thì webview mất trước khi ghi).
                tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::CloseRequested { api, .. }, .. } if label == "main" => {
                    if begin_exit(app) || app.state::<ExitGate>().waiting() {
                        api.prevent_close();
                    }
                }
                // Người dùng thoát (code None); thoát do chính app gọi (code Some) thì không chặn.
                tauri::RunEvent::ExitRequested { api, code: None, .. } => {
                    if begin_exit(app) || app.state::<ExitGate>().waiting() {
                        api.prevent_exit();
                    }
                }
                tauri::RunEvent::Exit => {
                    translate::shutdown(&app.state::<translate::JobState>());
                    assist::shutdown(app);
                }
                _ => {}
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_gate_holds_once_then_waits_until_confirmed() {
        let gate = ExitGate::default();
        assert!(!gate.waiting());
        assert!(gate.hold(), "lần đầu: giữ app lại");
        assert!(gate.waiting());
        assert!(!gate.hold(), "yêu cầu thoát thêm lần nữa không phát lại");
        assert!(gate.waiting(), "vẫn đang chờ giao diện");
        gate.confirm();
        assert!(!gate.waiting());
        assert!(!gate.hold(), "đã xác nhận thì thoát được");
    }

    #[test]
    fn confirming_first_lets_the_app_exit_without_holding() {
        let gate = ExitGate::default();
        gate.confirm();
        assert!(!gate.hold());
        assert!(!gate.waiting());
    }
}
