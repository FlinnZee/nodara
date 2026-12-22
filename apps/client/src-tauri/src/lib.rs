mod commands;
mod crypto;
mod database;
mod error;
mod print;
mod update;
mod vault;

use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::ShortcutState;

use commands::{AppState, OpenFailure};
use database::Database;
use error::Error;
use update::Updates;
use vault::Vault;

/// Opens the vault's file, or says in words for the person why it cannot be opened.
fn open_vault(app: &AppHandle) -> Result<Vault, String> {
    let data_dir = app.path().app_data_dir().map_err(|error| error.to_string())?;
    let opened = std::fs::create_dir_all(&data_dir)
        .map_err(Error::from)
        .and_then(|()| Database::open(&data_dir.join("nodara.db")));
    match opened {
        Ok(database) => Ok(Vault::new(database)),
        Err(error @ Error::NewerSchema) => Err(error.to_string()),
        Err(error) => Err(format!(
            "The vault in {} cannot be read. {error}. If you have a backup, move everything in that \
             folder to a safe place, start Nodara again and open the backup.",
            data_dir.display()
        )),
    }
}

pub fn run() {
    tauri::Builder::default()
        // Two processes must never write the same vault; a second launch focuses the first.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            commands::show_main_window(app);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Updates::default())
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
            match open_vault(app.handle()) {
                Ok(vault) => {
                    app.manage(AppState::new(vault));
                    commands::restore_shortcut(app.handle());
                }
                // Failing here would end the app without a word, so the window opens and says why.
                Err(error) => {
                    app.manage(OpenFailure(error));
                }
            }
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
            commands::record_trash,
            commands::record_restore,
            commands::records_purge,
            commands::folder_purge,
            commands::version_list,
            commands::version_snapshot,
            commands::attachment_save,
            commands::attachment_load,
            commands::backup_write,
            commands::backup_restore,
            commands::export_write,
            commands::import_read,
            commands::text_file_save,
            commands::book_file_save,
            commands::book_pdf,
            commands::capture_shortcut,
            commands::capture_shortcut_set,
            update::update_check,
            update::update_download,
            update::update_install,
        ])
        .run(tauri::generate_context!())
        .expect("Nodara could not start");
}
