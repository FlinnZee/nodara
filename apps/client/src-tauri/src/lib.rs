mod commands;
mod crypto;
mod database;
mod error;
mod vault;

use tauri::Manager;
use tauri_plugin_global_shortcut::ShortcutState;

use commands::AppState;
use database::Database;
use vault::Vault;

pub fn run() {
    tauri::Builder::default()
        // Two processes must never write the same vault; a second launch focuses the first.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            commands::show_main_window(app);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        commands::open_quick_capture(app);
                    }
                })
                .build(),
        )
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let database = Database::open(&data_dir.join("nodara.db"))?;
            app.manage(AppState::new(Vault::new(database)));
            commands::restore_shortcut(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::vault_state,
            commands::vault_create,
            commands::vault_unlock,
            commands::vault_recover,
            commands::vault_change_password,
            commands::vault_lock,
            commands::workspace_load,
            commands::record_save,
            commands::document_trash,
            commands::document_restore,
            commands::record_purge,
            commands::export_write,
            commands::import_read,
            commands::text_file_save,
            commands::capture_shortcut,
            commands::capture_shortcut_set,
        ])
        .run(tauri::generate_context!())
        .expect("Nodara could not start");
}
