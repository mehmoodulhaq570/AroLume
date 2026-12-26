//! Windows notification and taskbar flash when a chat needs the user and the window is not in front.

use serde_json::json;
use tauri::{AppHandle, Emitter, Manager, UserAttentionType};
use tauri_winrt_notification::Toast;

#[tauri::command]
pub fn notify(app: AppHandle, key: String, session: Option<String>, title: String, body: String) -> Result<(), String> {
    let Some(window) = app.get_webview_window("main") else { return Ok(()) };
    if window.is_focused().unwrap_or(false) {
        return Ok(());
    }
    let _ = window.request_user_attention(Some(UserAttentionType::Informational));
    // Dev builds have no Start menu shortcut, so Windows only shows their toasts under PowerShell's id.
    // A Store package has its own id, set at build time by scripts/make_msix.py.
    let installed = option_env!("AROLUME_APP_ID").unwrap_or(app.config().identifier.as_str());
    let id = if tauri::is_dev() { Toast::POWERSHELL_APP_ID } else { installed };
    let handle = app.clone();
    Toast::new(id)
        .title(&title)
        .text1(&body)
        .add_button("Open chat", "open")
        .add_button("Dismiss", "dismiss")
        .on_activated(move |action| {
            if action.as_deref() != Some("dismiss") {
                if let Some(w) = handle.get_webview_window("main") {
                    let _ = w.unminimize();
                    let _ = w.set_focus();
                }
                let _ = handle.emit("notify://open", json!({ "key": key, "session": session }));
            }
            Ok(())
        })
        .show()
        .map_err(|e| e.to_string())
}
