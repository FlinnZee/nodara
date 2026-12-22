//! The commands the webview may call. Everything here validates its input and
//! goes through `Vault`, so no command can read or write plaintext while locked.
//!
//! Commands that wait for the vault are marked `async`: writing a backup can hold
//! it for a while, and a wait on the main thread would freeze the window.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_global_shortcut::GlobalShortcutExt;

use crate::crypto::KdfParams;
use crate::database::Table;
use crate::error::{Error, Result};
use crate::print;
use crate::vault::{Record, Vault, Version};

const SHORTCUT_SETTING: &str = "capture.shortcut";
/// The second is for computers where another app already has the first.
const DEFAULT_SHORTCUTS: [&str; 2] = ["Ctrl+Alt+Space", "Ctrl+Alt+Shift+Space"];
const MAX_IMPORT_BYTES: u64 = 5 * 1024 * 1024;
const IMPORT_EXTENSIONS: [&str; 3] = ["md", "markdown", "txt"];

/// Why the vault's file could not be opened. The interface shows it in place of the workspace.
pub struct OpenFailure(pub String);

pub struct AppState {
    vault: Mutex<Vault>,
    shortcut: Mutex<ShortcutStatus>,
}

impl AppState {
    pub fn new(vault: Vault) -> Self {
        Self { vault: Mutex::new(vault), shortcut: Mutex::new(ShortcutStatus::default()) }
    }

    pub fn vault(&self) -> MutexGuard<'_, Vault> {
        self.vault.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn shortcut(&self) -> MutexGuard<'_, ShortcutStatus> {
        self.shortcut.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutStatus {
    accelerator: String,
    registered: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultState {
    exists: bool,
    unlocked: bool,
    replaceable: bool,
}

#[derive(Serialize)]
pub struct Workspace {
    documents: Vec<Record>,
    folders: Vec<Record>,
    books: Vec<Record>,
    entries: Vec<Record>,
    damaged: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedMeta {
    revision: i64,
    created_at: i64,
    updated_at: i64,
}

/// What to delete for good, by kind.
#[derive(Deserialize)]
pub struct Purge {
    #[serde(default)]
    documents: Vec<String>,
    #[serde(default)]
    books: Vec<String>,
    #[serde(default)]
    entries: Vec<String>,
}

/// One file of an export: either text, or an image taken from the vault by id.
#[derive(Deserialize)]
pub struct ExportFile {
    path: String,
    #[serde(default)]
    content: String,
    attachment: Option<String>,
}

#[derive(Serialize)]
pub struct ImportedFile {
    name: String,
    content: String,
}

#[derive(Serialize)]
pub struct SkippedFile {
    name: String,
    reason: String,
}

#[derive(Serialize)]
pub struct ImportResult {
    files: Vec<ImportedFile>,
    skipped: Vec<SkippedFile>,
}

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn table(kind: &str) -> Result<Table> {
    match kind {
        "document" => Ok(Table::Documents),
        "folder" => Ok(Table::Folders),
        "book" => Ok(Table::Books),
        "entry" => Ok(Table::BookEntries),
        _ => Err(Error::Invalid("Unknown record kind.".into())),
    }
}

#[tauri::command(async)]
pub fn vault_state(app: AppHandle) -> Result<VaultState> {
    if let Some(failure) = app.try_state::<OpenFailure>() {
        return Err(Error::Invalid(failure.0.clone()));
    }
    let state = app.state::<AppState>();
    let vault = state.vault();
    Ok(VaultState {
        exists: vault.exists()?,
        unlocked: vault.is_unlocked(),
        replaceable: vault.is_replaceable(),
    })
}

#[tauri::command(async)]
pub fn vault_create(state: State<'_, AppState>, password: String) -> Result<String> {
    let recovery_key = state.vault().create(&password, KdfParams::default(), now_ms())?;
    Ok(recovery_key.to_string())
}

#[tauri::command(async)]
pub fn vault_unlock(state: State<'_, AppState>, password: String) -> Result<()> {
    state.vault().unlock(&password)
}

#[tauri::command(async)]
pub fn vault_recover(state: State<'_, AppState>, recovery_key: String, new_password: String) -> Result<()> {
    state.vault().recover(&recovery_key, &new_password)
}

#[tauri::command(async)]
pub fn vault_change_password(state: State<'_, AppState>, current: String, next: String) -> Result<()> {
    state.vault().change_password(&current, &next)
}

#[tauri::command(async)]
pub fn vault_lock(state: State<'_, AppState>) {
    state.vault().lock();
}

#[tauri::command(async)]
pub fn workspace_load(state: State<'_, AppState>) -> Result<Workspace> {
    let vault = state.vault();
    let mut damaged = Vec::new();
    let mut load = |table| -> Result<Vec<Record>> {
        let (records, broken) = vault.load(table)?;
        damaged.extend(broken);
        Ok(records)
    };
    Ok(Workspace {
        documents: load(Table::Documents)?,
        folders: load(Table::Folders)?,
        books: load(Table::Books)?,
        entries: load(Table::BookEntries)?,
        damaged,
    })
}

#[tauri::command(async)]
pub fn record_save(
    state: State<'_, AppState>,
    kind: String,
    id: String,
    payload: Value,
    touch: bool,
) -> Result<SavedMeta> {
    let saved = state.vault().save(table(&kind)?, &id, &payload, now_ms(), touch)?;
    Ok(SavedMeta { revision: saved.revision, created_at: saved.created_at, updated_at: saved.updated_at })
}

#[tauri::command(async)]
pub fn record_trash(state: State<'_, AppState>, kind: String, id: String) -> Result<i64> {
    let deleted_at = now_ms();
    state.vault().set_deleted(table(&kind)?, &id, Some(deleted_at))?;
    Ok(deleted_at)
}

#[tauri::command(async)]
pub fn record_restore(state: State<'_, AppState>, kind: String, id: String) -> Result<()> {
    state.vault().set_deleted(table(&kind)?, &id, None)
}

#[tauri::command(async)]
pub fn records_purge(state: State<'_, AppState>, records: Purge) -> Result<()> {
    let kinds =
        [(Table::Documents, &records.documents), (Table::BookEntries, &records.entries), (Table::Books, &records.books)];
    let going: Vec<(Table, &str)> =
        kinds.iter().flat_map(|(table, ids)| ids.iter().map(|id| (*table, id.as_str()))).collect();
    state.vault().purge(&going, now_ms())
}

#[tauri::command(async)]
pub fn folder_purge(state: State<'_, AppState>, id: String) -> Result<()> {
    state.vault().purge_folder(&id)
}

#[tauri::command(async)]
pub fn version_list(state: State<'_, AppState>, id: String) -> Result<Vec<Version>> {
    state.vault().versions(&id)
}

#[tauri::command(async)]
pub fn version_snapshot(state: State<'_, AppState>, id: String) -> Result<()> {
    state.vault().snapshot(&id)
}

/// Takes the image as a raw body, with its id and type in headers.
#[tauri::command(async)]
pub fn attachment_save(state: State<'_, AppState>, request: Request<'_>) -> Result<()> {
    let header = |name: &str| {
        let value = request.headers().get(name).and_then(|value| value.to_str().ok());
        value.map(str::to_owned).ok_or_else(|| Error::Invalid("Incomplete image upload.".into()))
    };
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(Error::Invalid("Incomplete image upload.".into()));
    };
    state.vault().save_attachment(&header("x-id")?, &header("x-type")?, bytes, now_ms())
}

/// Returns one length byte, the media type, then the image data.
#[tauri::command(async)]
pub fn attachment_load(state: State<'_, AppState>, id: String) -> Result<Response> {
    let attachment = state.vault().attachment(&id)?;
    let mut framed = Vec::with_capacity(1 + attachment.media_type.len() + attachment.bytes.len());
    framed.push(attachment.media_type.len() as u8);
    framed.extend_from_slice(attachment.media_type.as_bytes());
    framed.extend_from_slice(&attachment.bytes);
    Ok(Response::new(framed))
}

#[tauri::command(async)]
pub fn backup_write(state: State<'_, AppState>, path: String) -> Result<()> {
    state.vault().back_up(Path::new(&path))
}

#[tauri::command(async)]
pub fn backup_restore(app: AppHandle, state: State<'_, AppState>, path: String) -> Result<()> {
    state.vault().restore(Path::new(&path))?;
    // The backup brought its own settings.
    restore_shortcut(&app);
    Ok(())
}

/// Resolves an export path under `root`, refusing anything that could escape it.
fn export_target(root: &Path, relative: &str) -> Result<PathBuf> {
    let mut target = root.to_path_buf();
    let mut parts = 0;
    for part in relative.split('/') {
        let unsafe_part = part.is_empty()
            || part == "."
            || part == ".."
            || part.ends_with(['.', ' '])
            || part.contains(['\\', ':', '*', '?', '"', '<', '>', '|'])
            || part.chars().any(char::is_control);
        if unsafe_part {
            return Err(Error::Invalid(format!("Unsafe export path: {relative}")));
        }
        target.push(part);
        parts += 1;
    }
    if parts == 0 {
        return Err(Error::Invalid("Empty export path.".into()));
    }
    Ok(target)
}

/// Writes exported files below `directory`. Existing files are never overwritten.
#[tauri::command(async)]
pub fn export_write(state: State<'_, AppState>, directory: String, files: Vec<ExportFile>) -> Result<usize> {
    if !state.vault().is_unlocked() {
        return Err(Error::Locked);
    }
    let root = PathBuf::from(directory);
    if !root.is_dir() {
        return Err(Error::Invalid("Choose an existing folder to export into.".into()));
    }
    let targets = files.iter().map(|file| export_target(&root, &file.path)).collect::<Result<Vec<_>>>()?;
    for (file, target) in files.iter().zip(&targets) {
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        let mut handle = fs::OpenOptions::new().write(true).create_new(true).open(target)?;
        match &file.attachment {
            Some(id) => handle.write_all(&state.vault().attachment(id)?.bytes)?,
            None => handle.write_all(file.content.as_bytes())?,
        }
    }
    Ok(files.len())
}

/// Reads user-chosen Markdown and text files. Anything unsupported is reported, not dropped.
#[tauri::command(async)]
pub fn import_read(paths: Vec<String>) -> ImportResult {
    let mut result = ImportResult { files: Vec::new(), skipped: Vec::new() };
    for raw in paths {
        let path = PathBuf::from(&raw);
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or(raw);
        let extension = path.extension().map(|e| e.to_string_lossy().to_ascii_lowercase());
        let supported = extension.as_deref().is_some_and(|e| IMPORT_EXTENSIONS.contains(&e));
        let skip = |reason: &str| SkippedFile { name: name.clone(), reason: reason.into() };
        if !supported {
            result.skipped.push(skip("Not a Markdown or text file."));
            continue;
        }
        match fs::metadata(&path) {
            Ok(meta) if meta.len() > MAX_IMPORT_BYTES => {
                result.skipped.push(skip("Larger than 5 MB."));
                continue;
            }
            Err(_) => {
                result.skipped.push(skip("Could not be read."));
                continue;
            }
            Ok(_) => {}
        }
        match fs::read(&path).map(String::from_utf8) {
            Ok(Ok(content)) => result.files.push(ImportedFile { name, content }),
            Ok(Err(_)) => result.skipped.push(skip("Not UTF-8 text.")),
            Err(_) => result.skipped.push(skip("Could not be read.")),
        }
    }
    result
}

/// Saves text to a path the user picked in the save dialog.
#[tauri::command(async)]
pub fn text_file_save(path: String, content: String) -> Result<()> {
    fs::write(path, content)?;
    Ok(())
}

/// Saves a finished book to a path the user picked. The raw body holds the length of the path
/// as four bytes, lowest first, then the path and the file's contents.
#[tauri::command(async)]
pub fn book_file_save(state: State<'_, AppState>, request: Request<'_>) -> Result<()> {
    if !state.vault().is_unlocked() {
        return Err(Error::Locked);
    }
    let incomplete = || Error::Invalid("Incomplete file.".into());
    let InvokeBody::Raw(body) = request.body() else {
        return Err(incomplete());
    };
    let (length, rest) = body.split_first_chunk::<4>().ok_or_else(incomplete)?;
    let (path, contents) = rest.split_at_checked(u32::from_le_bytes(*length) as usize).ok_or_else(incomplete)?;
    fs::write(std::str::from_utf8(path).map_err(|_| incomplete())?, contents)?;
    Ok(())
}

/// Prints the pages laid out in the window and returns the PDF.
#[tauri::command(async)]
pub fn book_pdf(window: WebviewWindow, state: State<'_, AppState>) -> Result<Response> {
    if !state.vault().is_unlocked() {
        return Err(Error::Locked);
    }
    Ok(Response::new(print::print_to_pdf(&window)?))
}

pub fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn open_quick_capture(app: &AppHandle) {
    show_main_window(app);
    let _ = app.emit("quick-capture", ());
}

fn register_shortcut(app: &AppHandle, accelerator: &str) -> ShortcutStatus {
    let shortcuts = app.global_shortcut();
    let _ = shortcuts.unregister_all();
    let registered = !accelerator.is_empty() && shortcuts.register(accelerator).is_ok();
    ShortcutStatus { accelerator: accelerator.to_string(), registered }
}

/// Registers the quick-capture shortcut at startup: the saved one, or the first default that
/// is free. A conflict with another app is not fatal: the status is shown in Settings instead.
pub fn restore_shortcut(app: &AppHandle) {
    let state = app.state::<AppState>();
    let saved = state.vault().database().setting(SHORTCUT_SETTING).ok().flatten();
    let status = match saved {
        Some(accelerator) => register_shortcut(app, &accelerator),
        None => DEFAULT_SHORTCUTS
            .iter()
            .map(|accelerator| register_shortcut(app, accelerator))
            .find(|status| status.registered)
            .unwrap_or_else(|| register_shortcut(app, DEFAULT_SHORTCUTS[0])),
    };
    *state.shortcut() = status;
}

#[tauri::command]
pub fn capture_shortcut(state: State<'_, AppState>) -> ShortcutStatus {
    state.shortcut().clone()
}

/// Sets the quick-capture shortcut; an empty string turns it off.
#[tauri::command(async)]
pub fn capture_shortcut_set(
    app: AppHandle,
    state: State<'_, AppState>,
    accelerator: String,
) -> Result<ShortcutStatus> {
    let previous = state.shortcut().accelerator.clone();
    let status = register_shortcut(&app, &accelerator);
    if !accelerator.is_empty() && !status.registered {
        *state.shortcut() = register_shortcut(&app, &previous);
        return Err(Error::Invalid(
            "That shortcut is not available. Another app may be using it.".into(),
        ));
    }
    let stored = state.vault().database().set_setting(SHORTCUT_SETTING, &accelerator);
    if let Err(error) = stored {
        *state.shortcut() = register_shortcut(&app, &previous);
        return Err(error);
    }
    *state.shortcut() = status.clone();
    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn export_paths_stay_inside_the_chosen_folder() {
        let root = Path::new("C:/exports");
        assert_eq!(
            export_target(root, "Nodara/Notes/Plot.md").unwrap(),
            root.join("Nodara").join("Notes").join("Plot.md")
        );
        for unsafe_path in ["../secrets.md", "a/../../b.md", "/abs.md", "a//b.md", "C:/x.md", "a\\b.md", "", "a/con?.md"] {
            assert!(export_target(root, unsafe_path).is_err(), "{unsafe_path} should be refused");
        }
    }

    #[test]
    fn import_reports_what_it_skips() {
        let dir = tempfile::tempdir().unwrap();
        let note = dir.path().join("idea.md");
        let image = dir.path().join("photo.png");
        let binary = dir.path().join("broken.txt");
        fs::write(&note, "# Idea").unwrap();
        fs::write(&image, [0u8; 4]).unwrap();
        fs::write(&binary, [0xff, 0xfe, 0x00]).unwrap();
        let paths = [&note, &image, &binary].iter().map(|p| p.to_string_lossy().into_owned()).collect();
        let result = import_read(paths);
        assert_eq!(result.files.len(), 1);
        assert_eq!(result.files[0].content, "# Idea");
        assert_eq!(result.skipped.len(), 2);
    }
}
