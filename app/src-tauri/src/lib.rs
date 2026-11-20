mod core_locator;
mod recents;
mod translate;
#[cfg(test)]
mod translate_integration_tests;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .manage(translate::JobState::default())
        .invoke_handler(tauri::generate_handler![
            recents::probe_translation,
            recents::list_recents,
            recents::add_recent,
            recents::remove_recent,
            translate::core_info,
            translate::start_translate,
            translate::cancel_translate,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                translate::shutdown(app);
            }
        });
}
