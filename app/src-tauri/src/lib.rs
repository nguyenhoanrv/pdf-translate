mod assist;
#[cfg(test)]
mod assist_integration_tests;
mod core_locator;
mod env_check;
mod export_notes;
mod recents;
mod sidecar_files;
mod translate;
#[cfg(test)]
mod translate_integration_tests;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .manage(translate::JobState::default())
        .manage(sidecar_files::KnownDirs::default())
        .manage(export_notes::ExportedFiles::default())
        .setup(|app| {
            app.manage(assist::host_for(app.handle()));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            recents::probe_translation,
            recents::list_recents,
            recents::add_recent,
            recents::remove_recent,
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
            export_notes::export_notes,
            export_notes::open_exported,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                translate::shutdown(&app.state::<translate::JobState>());
                assist::shutdown(app);
            }
        });
}
