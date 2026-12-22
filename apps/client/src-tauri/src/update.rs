//! New versions of the app. A release is read from GitHub, its installer is checked
//! against the public key in tauri.conf.json, and that installer replaces this copy.
//!
//! Nothing here runs on its own: the interface decides when to look and when to install.

use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::commands::AppState;
use crate::error::{Error, Result};

/// The newest release found, and its installer once that has been downloaded and checked.
#[derive(Default)]
pub struct Updates(Mutex<Option<Found>>);

struct Found {
    update: Update,
    installer: Option<Vec<u8>>,
}

impl Updates {
    fn found(&self) -> MutexGuard<'_, Option<Found>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

#[derive(Serialize)]
pub struct Release {
    version: String,
    notes: String,
}

/// Asks for the newest release. `None` when this is it, and always while developing.
#[tauri::command]
pub async fn update_check(app: AppHandle, updates: State<'_, Updates>) -> Result<Option<Release>> {
    if cfg!(debug_assertions) {
        return Ok(None);
    }
    let handle = app.clone();
    let update = app
        .updater_builder()
        // A slow download may take as long as it needs, a silent one may not.
        .configure_client(|client| {
            client.connect_timeout(Duration::from_secs(20)).read_timeout(Duration::from_secs(60))
        })
        .on_before_exit(move || {
            // The process ends without cleaning up, so the key is wiped from memory here.
            if let Some(state) = handle.try_state::<AppState>() {
                state.vault().lock();
            }
            handle.cleanup_before_exit();
        })
        .build()?
        .check()
        .await?;
    let mut found = updates.found();
    let Some(update) = update else {
        *found = None;
        return Ok(None);
    };
    let release =
        Release { version: update.version.clone(), notes: update.body.clone().unwrap_or_default() };
    if found.as_ref().is_none_or(|earlier| earlier.update.version != update.version) {
        *found = Some(Found { update, installer: None });
    }
    Ok(Some(release))
}

/// Downloads the installer of the release that was found. One without a valid signature is dropped.
#[tauri::command]
pub async fn update_download(updates: State<'_, Updates>) -> Result<()> {
    let update = match updates.found().as_ref() {
        None => return Err(nothing_found()),
        Some(Found { installer: Some(_), .. }) => return Ok(()),
        Some(Found { update, .. }) => update.clone(),
    };
    let installer = update.download(|_, _| {}, || {}).await?;
    if let Some(found) = updates.found().as_mut().filter(|found| found.update.version == update.version) {
        found.installer = Some(installer);
    }
    Ok(())
}

/// Closes the app and installs the update. Comes back only when the installer could not be started.
#[tauri::command(async)]
pub fn update_install(updates: State<'_, Updates>, restart: bool) -> Result<()> {
    let Some(Found { update, installer: Some(installer) }) = updates.found().take() else {
        return Err(nothing_found());
    };
    update.restart_after_install(restart).install(installer)?;
    Ok(())
}

fn nothing_found() -> Error {
    Error::Invalid("There is no update to install.".into())
}
