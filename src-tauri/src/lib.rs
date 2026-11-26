mod claude;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(claude::ClaudeState::default())
        .invoke_handler(tauri::generate_handler![
            claude::start_session,
            claude::send_message,
            claude::interrupt,
            claude::stop_session,
            claude::initial_folder,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
