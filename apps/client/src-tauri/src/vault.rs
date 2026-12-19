//! The encrypted workspace: key lifecycle plus sealing and opening of records.
//!
//! The workspace key exists only in memory while the vault is unlocked. On disk
//! it is stored twice, wrapped once by the password and once by the recovery key.

use serde::Serialize;
use serde_json::Value;
use zeroize::Zeroizing;

use crate::crypto::{self, KdfParams, Key, SALT_LEN};
use crate::database::{Database, SavedRecord, Table, VaultRow};
use crate::error::{Error, Result};

const PASSWORD_LABEL: &[u8] = b"nodara:v1:wrap:password";
const RECOVERY_LABEL: &[u8] = b"nodara:v1:wrap:recovery";
const KEY_VERSION: i64 = 1;
pub const MIN_PASSWORD_CHARS: usize = 8;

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

pub struct Vault {
    database: Database,
    key: Option<Key>,
}

impl Vault {
    pub fn new(database: Database) -> Self {
        Self { database, key: None }
    }

    pub fn database(&self) -> &Database {
        &self.database
    }

    pub fn exists(&self) -> Result<bool> {
        Ok(self.database.vault()?.is_some())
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
        let plain = Zeroizing::new(serde_json::to_vec(payload)?);
        let (nonce, ciphertext) = crypto::seal(key, &record_aad(table, id), &plain)?;
        self.database.put_record(table, id, KEY_VERSION, &nonce, &ciphertext, now, touch)
    }

    pub fn set_deleted(&self, table: Table, id: &str, deleted_at: Option<i64>) -> Result<()> {
        self.key()?;
        self.database.set_deleted(table, id, deleted_at)
    }

    pub fn purge(&self, table: Table, id: &str) -> Result<()> {
        self.key()?;
        self.database.purge(table, id)
    }
}

// Binding the table and id stops a ciphertext being replayed under another record.
fn record_aad(table: Table, id: &str) -> Vec<u8> {
    format!("nodara:v1:{}:{}", table.name(), id).into_bytes()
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
    let valid = !id.is_empty()
        && id.len() <= 64
        && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if valid {
        Ok(())
    } else {
        Err(Error::Invalid("Invalid record id.".into()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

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
        let stored = &vault.database().records(Table::Documents).unwrap()[0];
        let needle = b"Tangerine";
        assert!(!stored.ciphertext.windows(needle.len()).any(|window| window == needle));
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
    fn short_passwords_and_second_vaults_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = new_vault(&dir);
        assert!(matches!(vault.create("short", crypto::test_params(), 1), Err(Error::Invalid(_))));
        vault.create("a long password", crypto::test_params(), 1).unwrap();
        assert!(matches!(vault.create("a long password", crypto::test_params(), 1), Err(Error::VaultExists)));
    }
}
