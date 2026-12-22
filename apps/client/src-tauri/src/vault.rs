//! The encrypted workspace: key lifecycle plus sealing and opening of records.
//!
//! The workspace key exists only in memory while the vault is unlocked. On disk
//! it is stored twice, wrapped once by the password and once by the recovery key.

use std::cell::{Cell, RefCell};
use std::collections::{HashMap, HashSet};
use std::path::Path;

use serde::Serialize;
use serde_json::Value;
use zeroize::Zeroizing;

use crate::crypto::{self, KdfParams, Key, SALT_LEN};
use crate::database::{Database, SavedRecord, StoredRecord, StoredVersion, Table, VaultRow};
use crate::error::{Error, Result};

const PASSWORD_LABEL: &[u8] = b"nodara:v1:wrap:password";
const RECOVERY_LABEL: &[u8] = b"nodara:v1:wrap:recovery";
const KEY_VERSION: i64 = 1;
pub const MIN_PASSWORD_CHARS: usize = 8;
/// A note keeps at most one version for each stretch of this length.
const VERSION_INTERVAL_MS: i64 = 10 * 60 * 1000;
const MAX_VERSIONS: usize = 60;
pub const MAX_ATTACHMENT_BYTES: usize = 25 * 1024 * 1024;
/// How long an attachment nothing shows is left alone. Undo can still bring back one removed just now.
const LOOSE_IMAGE_MS: i64 = 24 * 60 * 60 * 1000;
/// How a record refers to an attachment: this, then the attachment's id.
const IMAGE_REFERENCE: &[u8] = b"nodara-image:";
/// Set while the vault is exactly what a backup brought in.
const UNTOUCHED_SETTING: &str = "vault.untouched";
/// PDFs are the papers and scans kept with a book's sources.
const ATTACHMENT_TYPES: [&str; 5] = ["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf"];
/// Every table whose records can show an attachment.
const SHOWING: [Table; 3] = [Table::Documents, Table::Books, Table::BookEntries];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    pub id: String,
    pub revision: i64,
    pub created_at: i64,
    pub updated_at: i64,
    pub deleted_at: Option<i64>,
    pub payload: Value,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Version {
    pub saved_at: i64,
    pub payload: Value,
}

pub struct Attachment {
    pub media_type: String,
    pub bytes: Vec<u8>,
}

pub struct Vault {
    database: Database,
    key: Option<Key>,
    /// When each document last had a version kept, during this run.
    kept: RefCell<HashMap<String, i64>>,
    /// Nothing has been written since a backup was brought in, so another one may still replace it.
    untouched: Cell<bool>,
}

impl Vault {
    pub fn new(database: Database) -> Self {
        let untouched = matches!(database.setting(UNTOUCHED_SETTING), Ok(Some(value)) if value == "yes");
        Self { database, key: None, kept: RefCell::default(), untouched: Cell::new(untouched) }
    }

    pub fn database(&self) -> &Database {
        &self.database
    }

    pub fn exists(&self) -> Result<bool> {
        Ok(self.database.vault()?.is_some())
    }

    /// Whether a backup may still take the place of what is here.
    pub fn is_replaceable(&self) -> bool {
        self.untouched.get()
    }

    /// Called before anything is written: from then on the vault holds more than its backup does.
    fn touch(&self) -> Result<()> {
        if self.untouched.get() {
            self.database.set_setting(UNTOUCHED_SETTING, "no")?;
            self.untouched.set(false);
        }
        Ok(())
    }

    pub fn is_unlocked(&self) -> bool {
        self.key.is_some()
    }

    pub fn lock(&mut self) {
        self.key = None;
    }

    /// Creates the vault, leaves it unlocked and returns the recovery key.
    /// The recovery key is shown once and never stored in readable form.
    pub fn create(&mut self, password: &str, params: KdfParams, now: i64) -> Result<Zeroizing<String>> {
        if self.exists()? {
            return Err(Error::VaultExists);
        }
        check_password(password)?;
        let workspace_key = crypto::generate_key()?;
        let recovery_key = crypto::generate_recovery_key()?;
        let recovery_secret = crypto::normalize_recovery_key(&recovery_key);

        let password_salt = crypto::random_bytes::<SALT_LEN>()?;
        let recovery_salt = crypto::random_bytes::<SALT_LEN>()?;
        let password_kek = crypto::derive_key(password.as_bytes(), &password_salt, &params)?;
        let recovery_kek = crypto::derive_key(recovery_secret.as_bytes(), &recovery_salt, &params)?;

        self.database.create_vault(
            &VaultRow {
                key_version: KEY_VERSION,
                kdf: serde_json::to_string(&params)?,
                password_salt: password_salt.to_vec(),
                password_wrap: crypto::wrap_key(&password_kek, PASSWORD_LABEL, &workspace_key)?,
                recovery_salt: recovery_salt.to_vec(),
                recovery_wrap: crypto::wrap_key(&recovery_kek, RECOVERY_LABEL, &workspace_key)?,
            },
            now,
        )?;
        self.key = Some(workspace_key);
        Ok(recovery_key)
    }

    pub fn unlock(&mut self, password: &str) -> Result<()> {
        self.key = Some(self.key_from_password(password)?);
        Ok(())
    }

    /// Unlocks with the recovery key and replaces the password wrap.
    pub fn recover(&mut self, recovery_key: &str, new_password: &str) -> Result<()> {
        check_password(new_password)?;
        let row = self.database.vault()?.ok_or(Error::NoVault)?;
        let params: KdfParams = serde_json::from_str(&row.kdf)?;
        let secret = crypto::normalize_recovery_key(recovery_key);
        let kek = crypto::derive_key(secret.as_bytes(), &row.recovery_salt, &params)?;
        let workspace_key = crypto::unwrap_key(&kek, RECOVERY_LABEL, &row.recovery_wrap)
            .ok_or(Error::WrongRecoveryKey)?;
        self.rewrap_password(&workspace_key, new_password, &params)?;
        self.key = Some(workspace_key);
        Ok(())
    }

    pub fn change_password(&mut self, current: &str, next: &str) -> Result<()> {
        check_password(next)?;
        let workspace_key = self.key_from_password(current)?;
        let row = self.database.vault()?.ok_or(Error::NoVault)?;
        let params: KdfParams = serde_json::from_str(&row.kdf)?;
        self.rewrap_password(&workspace_key, next, &params)
    }

    fn key_from_password(&self, password: &str) -> Result<Key> {
        let row = self.database.vault()?.ok_or(Error::NoVault)?;
        let params: KdfParams = serde_json::from_str(&row.kdf)?;
        let kek = crypto::derive_key(password.as_bytes(), &row.password_salt, &params)?;
        crypto::unwrap_key(&kek, PASSWORD_LABEL, &row.password_wrap).ok_or(Error::WrongPassword)
    }

    fn rewrap_password(&self, workspace_key: &Key, password: &str, params: &KdfParams) -> Result<()> {
        let salt = crypto::random_bytes::<SALT_LEN>()?;
        let kek = crypto::derive_key(password.as_bytes(), &salt, params)?;
        let wrap = crypto::wrap_key(&kek, PASSWORD_LABEL, workspace_key)?;
        self.touch()?;
        self.database.set_password_wrap(&salt, &wrap)
    }

    fn key(&self) -> Result<&Key> {
        self.key.as_ref().ok_or(Error::Locked)
    }

    /// Decrypts every record in `table`. Records that fail authentication are
    /// reported by id instead of failing the whole load.
    pub fn load(&self, table: Table) -> Result<(Vec<Record>, Vec<String>)> {
        let key = self.key()?;
        let mut records = Vec::new();
        let mut damaged = Vec::new();
        for stored in self.database.records(table)? {
            let aad = record_aad(table, &stored.id);
            let payload = crypto::open(key, &aad, &stored.nonce, &stored.ciphertext)
                .and_then(|plain| serde_json::from_slice::<Value>(&plain).ok());
            match payload {
                Some(payload) => records.push(Record {
                    id: stored.id,
                    revision: stored.revision,
                    created_at: stored.created_at,
                    updated_at: stored.updated_at,
                    deleted_at: stored.deleted_at,
                    payload,
                }),
                None => damaged.push(stored.id),
            }
        }
        Ok((records, damaged))
    }

    pub fn save(&self, table: Table, id: &str, payload: &Value, now: i64, touch: bool) -> Result<SavedRecord> {
        let key = self.key()?;
        check_id(id)?;
        self.touch()?;
        if table == Table::Documents && touch {
            self.keep_version(id, now)?;
        }
        let plain = Zeroizing::new(serde_json::to_vec(payload)?);
        let (nonce, ciphertext) = crypto::seal(key, &record_aad(table, id), &plain)?;
        self.database.put_record(table, id, KEY_VERSION, &nonce, &ciphertext, now, touch)
    }

    pub fn set_deleted(&self, table: Table, id: &str, deleted_at: Option<i64>) -> Result<()> {
        self.key()?;
        self.touch()?;
        self.database.set_deleted(table, id, deleted_at)
    }

    pub fn purge_folder(&self, id: &str) -> Result<()> {
        self.key()?;
        self.touch()?;
        self.database.purge_folder(id)
    }

    /// Deletes records for good, with their versions and the attachments that nothing else shows.
    pub fn purge(&mut self, records: &[(Table, &str)], now: i64) -> Result<()> {
        let key = self.key()?;
        let going: HashSet<&str> = records.iter().map(|(_, id)| *id).collect();
        let mut going_images = HashSet::new();
        let mut kept_images = HashSet::new();
        let mut unreadable = false;
        let mut look = |id: &str, plain: Option<Zeroizing<Vec<u8>>>| match plain {
            Some(plain) if going.contains(id) => collect_images(&plain, &mut going_images),
            Some(plain) => collect_images(&plain, &mut kept_images),
            None => unreadable |= !going.contains(id),
        };
        for table in SHOWING {
            for stored in self.database.records(table)? {
                let aad = record_aad(table, &stored.id);
                look(&stored.id, crypto::open(key, &aad, &stored.nonce, &stored.ciphertext));
            }
        }
        self.database.each_version(|document_id, stored| {
            let aad = version_aad(document_id, stored.saved_at);
            look(document_id, crypto::open(key, &aad, &stored.nonce, &stored.ciphertext));
        })?;

        // A damaged record may show any image, so while there is one every image stays.
        let images: Vec<String> = if unreadable {
            Vec::new()
        } else {
            let attachments = self.database.attachments()?.into_iter();
            attachments
                .filter(|(id, added)| {
                    !kept_images.contains(id) && (going_images.contains(id) || now - added > LOOSE_IMAGE_MS)
                })
                .map(|(id, _)| id)
                .collect()
        };
        self.touch()?;
        self.database.purge(records, &images)
    }

    /// Before an edit replaces a document, keeps its stored state as a version,
    /// unless a version from the same stretch of work already covers it.
    fn keep_version(&self, id: &str, now: i64) -> Result<()> {
        let Some(stored) = self.database.record(Table::Documents, id)? else {
            return Ok(());
        };
        let latest = self.database.latest_version(id)?;
        if latest == Some(stored.updated_at) {
            return Ok(());
        }
        // The computer's clock may have been set back, which leaves times that lie ahead of it.
        let since = self.kept.borrow().get(id).copied().or(latest);
        let since = since.filter(|since| *since <= stored.updated_at).unwrap_or(stored.created_at);
        let resumed = now < stored.updated_at || now - stored.updated_at >= VERSION_INTERVAL_MS;
        let long_session = stored.updated_at - since >= VERSION_INTERVAL_MS;
        if resumed || long_session {
            self.store_version(&stored)?;
            self.kept.borrow_mut().insert(id.to_owned(), now);
        }
        Ok(())
    }

    /// Keeps the stored state of a document as a version, however recent the last one is.
    pub fn snapshot(&self, id: &str) -> Result<()> {
        self.key()?;
        match self.database.record(Table::Documents, id)? {
            Some(stored) => self.store_version(&stored),
            None => Ok(()),
        }
    }

    fn store_version(&self, stored: &StoredRecord) -> Result<()> {
        let key = self.key()?;
        // A damaged record cannot be read, so there is nothing worth keeping.
        let Some(plain) =
            crypto::open(key, &record_aad(Table::Documents, &stored.id), &stored.nonce, &stored.ciphertext)
        else {
            return Ok(());
        };
        let (nonce, ciphertext) = crypto::seal(key, &version_aad(&stored.id, stored.updated_at), &plain)?;
        let version = StoredVersion { saved_at: stored.updated_at, nonce, ciphertext };
        self.database.put_version(&stored.id, &version, MAX_VERSIONS)
    }

    /// Earlier states of a document, newest first.
    pub fn versions(&self, id: &str) -> Result<Vec<Version>> {
        let key = self.key()?;
        let mut versions = Vec::new();
        for stored in self.database.versions(id)? {
            let aad = version_aad(id, stored.saved_at);
            let payload = crypto::open(key, &aad, &stored.nonce, &stored.ciphertext)
                .and_then(|plain| serde_json::from_slice::<Value>(&plain).ok());
            if let Some(payload) = payload {
                versions.push(Version { saved_at: stored.saved_at, payload });
            }
        }
        Ok(versions)
    }

    pub fn save_attachment(&self, id: &str, media_type: &str, bytes: &[u8], now: i64) -> Result<()> {
        let key = self.key()?;
        check_id(id)?;
        if !ATTACHMENT_TYPES.contains(&media_type) {
            return Err(Error::Invalid("Use a PNG, JPEG, GIF or WebP image, or a PDF.".into()));
        }
        if bytes.is_empty() || bytes.len() > MAX_ATTACHMENT_BYTES {
            return Err(Error::Invalid("Images and PDFs can be up to 25 MB.".into()));
        }
        // The type is sealed with the file: one length byte, the type, then the data.
        let mut plain = Zeroizing::new(Vec::with_capacity(1 + media_type.len() + bytes.len()));
        plain.push(media_type.len() as u8);
        plain.extend_from_slice(media_type.as_bytes());
        plain.extend_from_slice(bytes);
        let (nonce, ciphertext) = crypto::seal(key, &attachment_aad(id), &plain)?;
        self.touch()?;
        self.database.put_attachment(id, &nonce, &ciphertext, now)
    }

    pub fn attachment(&self, id: &str) -> Result<Attachment> {
        let key = self.key()?;
        let missing = || Error::Invalid("This file is not in the vault.".into());
        let (nonce, ciphertext) = self.database.attachment(id)?.ok_or_else(missing)?;
        let plain = crypto::open(key, &attachment_aad(id), &nonce, &ciphertext).ok_or(Error::Crypto)?;
        let (length, rest) = plain.split_first().ok_or(Error::Crypto)?;
        let (media_type, bytes) = rest.split_at_checked(*length as usize).ok_or(Error::Crypto)?;
        Ok(Attachment { media_type: String::from_utf8_lossy(media_type).into_owned(), bytes: bytes.to_vec() })
    }

    pub fn back_up(&self, target: &Path) -> Result<()> {
        self.key()?;
        self.database.copy_to(target)
    }

    /// Brings in a backup on a device that has no vault yet, or where nothing has been written
    /// since the last one was brought in. It stays locked until the password or recovery key it
    /// was made with is entered.
    pub fn restore(&mut self, source: &Path) -> Result<()> {
        if self.exists()? && !self.is_replaceable() {
            return Err(Error::VaultExists);
        }
        self.database.restore_from(source)?;
        self.key = None;
        self.kept.borrow_mut().clear();
        self.database.set_setting(UNTOUCHED_SETTING, "yes")?;
        self.untouched.set(true);
        Ok(())
    }
}

// Binding the table and id stops a ciphertext being replayed under another record.
fn record_aad(table: Table, id: &str) -> Vec<u8> {
    format!("nodara:v1:{}:{}", table.name(), id).into_bytes()
}

fn version_aad(document_id: &str, saved_at: i64) -> Vec<u8> {
    format!("nodara:v1:versions:{document_id}:{saved_at}").into_bytes()
}

fn attachment_aad(id: &str) -> Vec<u8> {
    format!("nodara:v1:attachments:{id}").into_bytes()
}

/// Adds the ids of the attachments a serialized record refers to.
fn collect_images(plain: &[u8], found: &mut HashSet<String>) {
    let mut rest = plain;
    while let Some(at) = rest.windows(IMAGE_REFERENCE.len()).position(|window| window == IMAGE_REFERENCE) {
        rest = &rest[at + IMAGE_REFERENCE.len()..];
        let length = rest.iter().take_while(|byte| is_id_byte(**byte)).count();
        found.insert(String::from_utf8_lossy(&rest[..length]).into_owned());
    }
}

fn is_id_byte(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_'
}

fn check_password(password: &str) -> Result<()> {
    if password.chars().count() < MIN_PASSWORD_CHARS {
        return Err(Error::Invalid(format!(
            "Use a password of at least {MIN_PASSWORD_CHARS} characters."
        )));
    }
    Ok(())
}

fn check_id(id: &str) -> Result<()> {
    if !id.is_empty() && id.len() <= 64 && id.bytes().all(is_id_byte) {
        Ok(())
    } else {
        Err(Error::Invalid("Invalid record id.".into()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn holds(bytes: &[u8], needle: &[u8]) -> bool {
        bytes.windows(needle.len()).any(|window| window == needle)
    }

    fn new_vault(dir: &tempfile::TempDir) -> Vault {
        Vault::new(Database::open(&dir.path().join("nodara.db")).unwrap())
    }

    #[test]
    fn create_save_lock_unlock_load() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = new_vault(&dir);
        vault.create("a long password", crypto::test_params(), 1).unwrap();
        vault.save(Table::Documents, "note-1", &json!({ "title": "Plot" }), 2, true).unwrap();
        vault.lock();
        assert!(matches!(vault.load(Table::Documents), Err(Error::Locked)));

        vault.unlock("a long password").unwrap();
        let (records, damaged) = vault.load(Table::Documents).unwrap();
        assert!(damaged.is_empty());
        assert_eq!(records[0].payload["title"], "Plot");
    }

    #[test]
    fn plaintext_never_reaches_the_database_file() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = new_vault(&dir);
        vault.create("a long password", crypto::test_params(), 1).unwrap();
        vault.save(Table::Documents, "n", &json!({ "title": "Tangerine heist" }), 2, true).unwrap();
        vault.save(Table::Folders, "f", &json!({ "name": "Tangerine folder" }), 2, true).unwrap();
        vault.save_attachment("i", "image/png", b"Tangerine pixels", 2).unwrap();
        vault.snapshot("n").unwrap();
        let backup = dir.path().join("copy.nodara");
        vault.back_up(&backup).unwrap();
        let mut searched = 0;
        for entry in std::fs::read_dir(dir.path()).unwrap() {
            let bytes = std::fs::read(entry.unwrap().path()).unwrap();
            assert!(!holds(&bytes, b"Tangerine") && !holds(&bytes, b"a long password"));
            searched += bytes.len();
        }
        assert!(searched > 8 * 4096, "the database, its journal and the backup were all read");
    }

    #[test]
    fn what_is_replaced_or_deleted_leaves_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = new_vault(&dir);
        vault.create("a long password", crypto::test_params(), 1).unwrap();
        vault.save(Table::Documents, "n", &json!({ "title": "Plot" }), 2, true).unwrap();
        let sealed = vault.database().records(Table::Documents).unwrap()[0].ciphertext.clone();
        let old = vault.database().vault().unwrap().unwrap().password_wrap;
        vault.change_password("a long password", "another long one").unwrap();
        vault.purge(&[(Table::Documents, "n")], 3).unwrap();
        let file = std::fs::read(dir.path().join("nodara.db")).unwrap();
        assert!(!holds(&file, &old), "the old password must not open a copy of the file");
        assert!(!holds(&file, &sealed));
        assert!(holds(&file, &vault.database().vault().unwrap().unwrap().password_wrap));
    }

    #[test]
    fn wrong_password_is_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = new_vault(&dir);
        vault.create("a long password", crypto::test_params(), 1).unwrap();
        vault.lock();
        assert!(matches!(vault.unlock("another password"), Err(Error::WrongPassword)));
        assert!(!vault.is_unlocked());
    }

    #[test]
    fn recovery_key_restores_access_and_sets_a_new_password() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = new_vault(&dir);
        let recovery = vault.create("first password", crypto::test_params(), 1).unwrap();
        vault.save(Table::Documents, "n", &json!({ "title": "Kept" }), 2, true).unwrap();
        vault.lock();

        assert!(matches!(vault.recover("0000-0000", "second password"), Err(Error::WrongRecoveryKey)));
        vault.recover(&recovery.to_lowercase(), "second password").unwrap();
        assert_eq!(vault.load(Table::Documents).unwrap().0[0].payload["title"], "Kept");

        vault.lock();
        assert!(matches!(vault.unlock("first password"), Err(Error::WrongPassword)));
        vault.unlock("second password").unwrap();
    }

    #[test]
    fn change_password_requires_the_current_one() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = new_vault(&dir);
        vault.create("first password", crypto::test_params(), 1).unwrap();
        assert!(matches!(vault.change_password("nope nope", "second password"), Err(Error::WrongPassword)));
        vault.change_password("first password", "second password").unwrap();
        vault.lock();
        vault.unlock("second password").unwrap();
    }

    #[test]
    fn a_record_moved_to_another_id_fails_to_open() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = new_vault(&dir);
        vault.create("a long password", crypto::test_params(), 1).unwrap();
        vault.save(Table::Documents, "a", &json!({ "title": "A" }), 2, true).unwrap();
        let stored = vault.database().records(Table::Documents).unwrap().remove(0);
        vault.database().put_record(Table::Documents, "b", 1, &stored.nonce, &stored.ciphertext, 3, true).unwrap();
        let (records, damaged) = vault.load(Table::Documents).unwrap();
        assert_eq!(records.len(), 1);
        assert_eq!(damaged, vec!["b".to_string()]);
    }

    #[test]
    fn versions_follow_stretches_of_work() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = new_vault(&dir);
        vault.create("a long password", crypto::test_params(), 0).unwrap();
        let minute = 60_000;
        let save = |vault: &Vault, text: &str, at: i64| {
            vault.save(Table::Documents, "a", &json!({ "title": text }), at, true).unwrap();
        };
        save(&vault, "one", 0);
        save(&vault, "two", minute);
        assert!(vault.versions("a").unwrap().is_empty(), "quick edits stay out of the history");
        save(&vault, "three", 60 * minute);
        save(&vault, "four", 61 * minute);
        let titles = |vault: &Vault| -> Vec<String> {
            let versions = vault.versions("a").unwrap();
            versions.iter().map(|version| version.payload["title"].as_str().unwrap().to_string()).collect()
        };
        assert_eq!(titles(&vault), vec!["two"]);
        vault.snapshot("a").unwrap();
        assert_eq!(titles(&vault), vec!["four", "two"]);

        // One long session: a version for each ten minutes of it, not for each save.
        for at in 0..=25 {
            vault.save(Table::Documents, "b", &json!({ "title": format!("{at}") }), at * minute, true).unwrap();
        }
        let kept = vault.versions("b").unwrap();
        let kept: Vec<_> = kept.iter().map(|version| version.payload["title"].as_str().unwrap()).collect();
        assert_eq!(kept, vec!["21", "10"]);

        vault.purge(&[(Table::Documents, "a")], 62 * minute).unwrap();
        assert!(vault.versions("a").unwrap().is_empty());
        vault.lock();
        assert!(matches!(vault.versions("a"), Err(Error::Locked)));
    }

    #[test]
    fn versions_are_kept_after_the_clock_is_set_back() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = new_vault(&dir);
        vault.create("a long password", crypto::test_params(), 0).unwrap();
        let minute = 60_000;
        let save = |vault: &Vault, text: &str, at: i64| {
            vault.save(Table::Documents, "a", &json!({ "title": text }), at, true).unwrap();
        };
        save(&vault, "written too early", 9000 * minute);
        save(&vault, "after the clock was put right", 10 * minute);
        for at in 11..=22 {
            save(&vault, "later", at * minute);
        }
        let versions = vault.versions("a").unwrap();
        assert_eq!(versions[0].payload["title"], "written too early");
        assert_eq!(versions.len(), 2);
    }

    #[test]
    fn a_backup_may_be_replaced_until_something_is_written() {
        let source_dir = tempfile::tempdir().unwrap();
        let mut source = new_vault(&source_dir);
        source.create("a long password", crypto::test_params(), 1).unwrap();
        source.save(Table::Documents, "a", &json!({ "title": "Plot" }), 2, true).unwrap();
        let backup = source_dir.path().join("vault.nodara");
        source.back_up(&backup).unwrap();
        assert!(!source.is_replaceable());

        let dir = tempfile::tempdir().unwrap();
        let mut vault = new_vault(&dir);
        vault.restore(&backup).unwrap();
        // Opening and reading it changes nothing, not even across a restart.
        vault.unlock("a long password").unwrap();
        vault.load(Table::Documents).unwrap();
        drop(vault);
        let mut vault = new_vault(&dir);
        assert!(vault.is_replaceable());
        vault.restore(&backup).unwrap();
        assert!(!vault.is_unlocked());

        vault.unlock("a long password").unwrap();
        vault.save(Table::Documents, "b", &json!({ "title": "New here" }), 3, true).unwrap();
        assert!(!vault.is_replaceable());
        assert!(matches!(vault.restore(&backup), Err(Error::VaultExists)));
        drop(vault);
        assert!(!new_vault(&dir).is_replaceable());
    }

    #[test]
    fn attachments_are_sealed_and_typed() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = new_vault(&dir);
        vault.create("a long password", crypto::test_params(), 0).unwrap();
        vault.save_attachment("img", "image/png", b"pixels of a tangerine", 1).unwrap();
        let (_, stored) = vault.database().attachment("img").unwrap().unwrap();
        assert!(!stored.windows(9).any(|window| window == b"tangerine"));
        let loaded = vault.attachment("img").unwrap();
        assert_eq!((loaded.media_type.as_str(), loaded.bytes.as_slice()), ("image/png", &b"pixels of a tangerine"[..]));
        assert!(vault.save_attachment("svg", "image/svg+xml", b"<svg/>", 1).is_err());
        vault.lock();
        assert!(matches!(vault.attachment("img"), Err(Error::Locked)));
    }

    #[test]
    fn deleting_a_note_takes_only_the_images_nothing_else_shows() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = new_vault(&dir);
        vault.create("a long password", crypto::test_params(), 0).unwrap();
        for id in ["own", "shared", "earlier", "elsewhere", "loose"] {
            vault.save_attachment(id, "image/png", b"pixels", 1).unwrap();
        }
        let save = |vault: &Vault, id: &str, images: &[&str], at: i64| {
            let doc: Vec<_> = images.iter().map(|image| json!({ "src": format!("nodara-image:{image}") })).collect();
            vault.save(Table::Documents, id, &json!({ "doc": doc }), at, true).unwrap();
        };
        // "earlier" is only in an earlier version of the note, "elsewhere" only in one of the other note.
        save(&vault, "going", &["own", "shared", "earlier"], 1);
        save(&vault, "staying", &["shared", "elsewhere"], 1);
        vault.snapshot("going").unwrap();
        vault.snapshot("staying").unwrap();
        save(&vault, "going", &["own", "shared"], 2);
        save(&vault, "staying", &["shared"], 2);

        let left = |vault: &Vault| -> Vec<String> {
            let mut ids: Vec<String> = vault.database().attachments().unwrap().into_iter().map(|(id, _)| id).collect();
            ids.sort();
            ids
        };
        vault.purge(&[(Table::Documents, "going")], 3).unwrap();
        assert_eq!(left(&vault), vec!["elsewhere", "loose", "shared"]);

        // Later, a purge also clears the image that no note ever kept.
        vault.purge(&[], LOOSE_IMAGE_MS * 2).unwrap();
        assert_eq!(left(&vault), vec!["elsewhere", "shared"]);
    }

    #[test]
    fn deleting_a_book_keeps_what_other_books_show() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = new_vault(&dir);
        vault.create("a long password", crypto::test_params(), 0).unwrap();
        for id in ["cover", "portrait", "map"] {
            vault.save_attachment(id, "image/png", b"pixels", 1).unwrap();
        }
        vault.save_attachment("paper", "application/pdf", b"%PDF-", 1).unwrap();
        let show = |image: &str| json!({ "image": format!("nodara-image:{image}") });
        vault.save(Table::Books, "going", &show("cover"), 1, true).unwrap();
        vault.save(Table::BookEntries, "person", &show("portrait"), 1, true).unwrap();
        vault.save(Table::Documents, "scene", &show("map"), 1, true).unwrap();
        vault.save(Table::Books, "staying", &show("map"), 1, true).unwrap();
        vault.save(Table::BookEntries, "source", &show("paper"), 1, true).unwrap();
        let book = [(Table::Books, "going"), (Table::BookEntries, "person"), (Table::Documents, "scene")];
        vault.purge(&book, 2).unwrap();
        assert!(vault.attachment("cover").is_err());
        assert!(vault.attachment("portrait").is_err());
        assert!(vault.attachment("map").is_ok());
        assert!(vault.attachment("paper").is_ok());
        assert_eq!(vault.load(Table::Books).unwrap().0.len(), 1);
        assert_eq!(vault.load(Table::BookEntries).unwrap().0.len(), 1);
        assert!(vault.load(Table::Documents).unwrap().0.is_empty());
    }

    #[test]
    fn a_damaged_note_keeps_every_image() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = new_vault(&dir);
        vault.create("a long password", crypto::test_params(), 0).unwrap();
        vault.save_attachment("own", "image/png", b"pixels", 1).unwrap();
        vault.save(Table::Documents, "going", &json!({ "src": "nodara-image:own" }), 1, true).unwrap();
        vault.database().put_record(Table::Documents, "broken", 1, b"n", b"not sealed", 1, true).unwrap();
        vault.purge(&[(Table::Documents, "going")], 2).unwrap();
        assert!(vault.attachment("own").is_ok());
    }

    #[test]
    fn a_backup_opens_on_another_device_with_the_same_password() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = new_vault(&dir);
        vault.create("a long password", crypto::test_params(), 0).unwrap();
        vault.save(Table::Documents, "a", &json!({ "title": "Kept" }), 1, true).unwrap();
        let file = dir.path().join("vault.nodara");
        vault.back_up(&file).unwrap();
        vault.back_up(&file).unwrap();
        assert!(matches!(vault.restore(&file), Err(Error::VaultExists)));

        let elsewhere = tempfile::tempdir().unwrap();
        let mut other = new_vault(&elsewhere);
        other.restore(&file).unwrap();
        assert!(!other.is_unlocked());
        assert!(matches!(other.unlock("another password"), Err(Error::WrongPassword)));
        other.unlock("a long password").unwrap();
        assert_eq!(other.load(Table::Documents).unwrap().0[0].payload["title"], "Kept");
    }

    #[test]
    fn short_passwords_and_second_vaults_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = new_vault(&dir);
        assert!(matches!(vault.create("short", crypto::test_params(), 1), Err(Error::Invalid(_))));
        vault.create("a long password", crypto::test_params(), 1).unwrap();
        assert!(matches!(vault.create("a long password", crypto::test_params(), 1), Err(Error::VaultExists)));
    }
}
