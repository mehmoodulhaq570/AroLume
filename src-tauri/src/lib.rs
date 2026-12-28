mod accounts;
mod claude;
mod claude_exe;
mod envcheck;
mod files;
mod gitinfo;
mod memory;
mod notify;
mod pty;
mod sessions;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(claude::ClaudeState::default())
        .manage(pty::PtyState::default())
        // Commands that read files or run git are `command(async)`, so they never block the window.
        // The ones that write to Claude or a terminal stay plain: they must run in the order they were sent.
        .invoke_handler(tauri::generate_handler![
            claude::start_session,
            accounts::list_accounts,
            envcheck::env_check,
            envcheck::claude_login,
            envcheck::install_claude,
            claude::send_message,
            claude::interrupt,
            claude::stop_session,
            claude::initial_folder,
            claude::control_response,
            claude::set_permission_mode,
            claude::list_commands,
            claude::get_usage,
            notify::notify,
            claude::list_files,
            claude::list_docs,
            gitinfo::git_info,
            memory::memory_mb,
            gitinfo::git_changes,
            gitinfo::git_file_action,
            files::read_file,
            files::write_file,
            files::git_file_diff,
            files::read_image,
            files::open_in_editor,
            sessions::list_sessions,
            sessions::search_sessions,
            sessions::load_session,
            sessions::delete_session,
            sessions::save_thinking,
            sessions::load_helper,
            pty::pty_shells,
            pty::pty_spawn,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill,
            pty::pty_kill_all,
        ])
        .setup(|app| {
            // The window starts hidden (tauri.conf.json) so it never flashes the wrong theme;
            // the page shows it once the splash is drawn. Fallback in case the page never does.
            if let Some(win) = app.get_webview_window("main") {
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(3));
                    let _ = win.show();
                });
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
