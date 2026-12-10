mod claude;
mod envcheck;
mod files;
mod gitinfo;
mod memory;
mod pty;
mod sessions;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(claude::ClaudeState::default())
        .manage(pty::PtyState::default())
        .invoke_handler(tauri::generate_handler![
            claude::start_session,
            envcheck::env_check,
            envcheck::claude_login,
            claude::send_message,
            claude::interrupt,
            claude::stop_session,
            claude::initial_folder,
            claude::control_response,
            claude::set_permission_mode,
            claude::list_files,
            gitinfo::git_info,
            memory::memory_mb,
            gitinfo::git_changes,
            files::read_file,
            files::git_file_diff,
            sessions::list_sessions,
            sessions::load_session,
            pty::pty_shells,
            pty::pty_spawn,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
