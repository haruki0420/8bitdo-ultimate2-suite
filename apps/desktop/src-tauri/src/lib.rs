use serde::Serialize;

pub mod backup;
pub mod ble;
pub mod dto;
pub mod recorder;

/// Display name of the application (kept in sync with `productName` in
/// `tauri.conf.json`).
const APP_NAME: &str = "Padbench";

/// Information surfaced by the application header badge in the UI.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    /// User-facing application name.
    name: String,
    /// Application version, taken from the crate manifest.
    version: String,
    /// Tauri runtime version linked into the binary.
    tauri_version: String,
}

/// Returns static application metadata.
#[tauri::command]
fn app_info() -> AppInfo {
    AppInfo {
        name: APP_NAME.to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        tauri_version: tauri::VERSION.to_string(),
    }
}

/// Entry point shared by the desktop binary and (later) mobile targets.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(ble::AppState::new())
        .invoke_handler(tauri::generate_handler![
            app_info,
            ble::ble_scan,
            ble::ble_connect,
            ble::ble_disconnect,
            ble::ble_read_state,
            ble::ble_start_input_monitor,
            ble::ble_stop_input_monitor,
            ble::ble_switch_profile,
            ble::ble_write_config,
            ble::ble_start_macro_recording,
            ble::ble_stop_macro_recording,
            ble::ble_write_macro,
            ble::ble_list_backups,
            ble::ble_restore_backup,
            ble::macro_parse_import,
            ble::macro_export_format,
        ])
        .run(tauri::generate_context!())
        .expect("error while running the Tauri application");
}
