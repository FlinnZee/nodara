//! Local SQLite persistence. Record contents are stored only as ciphertext;
//! the columns left readable are ids, revisions and timestamps.

use std::path::Path;

use rusqlite::{params, Connection, OptionalExtension};

use crate::error::{Error, Result};

/// Applied in order; `PRAGMA user_version` records how many have run.
const MIGRATIONS: &[&str] = &["
    CREATE TABLE vault (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        key_version INTEGER NOT NULL,
        kdf TEXT NOT NULL,
        password_salt BLOB NOT NULL,
        password_wrap BLOB NOT NULL,
        recovery_salt BLOB NOT NULL,
        recovery_wrap BLOB NOT NULL,
        created_at INTEGER NOT NULL
    );
    CREATE TABLE documents (
        id TEXT PRIMARY KEY,
        revision INTEGER NOT NULL,
        key_version INTEGER NOT NULL,
        nonce BLOB NOT NULL,
        ciphertext BLOB NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER
    );
    CREATE INDEX idx_documents_updated ON documents (updated_at);
    CREATE TABLE folders (
        id TEXT PRIMARY KEY,
        revision INTEGER NOT NULL,
        key_version INTEGER NOT NULL,
        nonce BLOB NOT NULL,
        ciphertext BLOB NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER
    );
    CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );
"];

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Table {
    Documents,
    Folders,
}

impl Table {
    pub fn name(self) -> &'static str {
        match self {
            Table::Documents => "documents",
            Table::Folders => "folders",
        }
    }
}

pub struct VaultRow {
    pub key_version: i64,
    pub kdf: String,
    pub password_salt: Vec<u8>,
    pub password_wrap: Vec<u8>,
    pub recovery_salt: Vec<u8>,
    pub recovery_wrap: Vec<u8>,
}

pub struct StoredRecord {
    pub id: String,
    pub revision: i64,
    pub nonce: Vec<u8>,
    pub ciphertext: Vec<u8>,
    pub created_at: i64,
    pub updated_at: i64,
    pub deleted_at: Option<i64>,
}

pub struct SavedRecord {
    pub revision: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

pub struct Database {
    conn: Connection,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self> {
        let conn = Connection::open(path)?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        // FULL keeps a committed note on disk through a power cut.
        conn.pragma_update(None, "synchronous", "FULL")?;
        let mut database = Self { conn };
        database.migrate()?;
        Ok(database)
    }

    fn migrate(&mut self) -> Result<()> {
        let version: usize = self.conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
        if version > MIGRATIONS.len() {
            return Err(Error::NewerSchema);
        }
        for (index, sql) in MIGRATIONS.iter().enumerate().skip(version) {
            let tx = self.conn.transaction()?;
            tx.execute_batch(sql)?;
            tx.pragma_update(None, "user_version", index + 1)?;
            tx.commit()?;
        }
        Ok(())
    }

    pub fn vault(&self) -> Result<Option<VaultRow>> {
        let row = self
            .conn
            .query_row(
                "SELECT key_version, kdf, password_salt, password_wrap, recovery_salt, recovery_wrap
                 FROM vault WHERE id = 1",
                [],
                |row| {
                    Ok(VaultRow {
                        key_version: row.get(0)?,
                        kdf: row.get(1)?,
                        password_salt: row.get(2)?,
                        password_wrap: row.get(3)?,
                        recovery_salt: row.get(4)?,
                        recovery_wrap: row.get(5)?,
                    })
                },
            )
            .optional()?;
        Ok(row)
    }

    pub fn create_vault(&self, vault: &VaultRow, now: i64) -> Result<()> {
        self.conn.execute(
            "INSERT INTO vault
             (id, key_version, kdf, password_salt, password_wrap, recovery_salt, recovery_wrap, created_at)
             VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                vault.key_version,
                vault.kdf,
                vault.password_salt,
                vault.password_wrap,
                vault.recovery_salt,
                vault.recovery_wrap,
                now
            ],
        )?;
        Ok(())
    }

    pub fn set_password_wrap(&self, salt: &[u8], wrap: &[u8]) -> Result<()> {
        self.conn.execute(
            "UPDATE vault SET password_salt = ?1, password_wrap = ?2 WHERE id = 1",
            params![salt, wrap],
        )?;
        Ok(())
    }

    pub fn records(&self, table: Table) -> Result<Vec<StoredRecord>> {
        let sql = format!(
            "SELECT id, revision, nonce, ciphertext, created_at, updated_at, deleted_at
             FROM {} ORDER BY updated_at DESC",
            table.name()
        );
        let mut statement = self.conn.prepare(&sql)?;
        let rows = statement.query_map([], |row| {
            Ok(StoredRecord {
                id: row.get(0)?,
                revision: row.get(1)?,
                nonce: row.get(2)?,
                ciphertext: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
                deleted_at: row.get(6)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    /// Inserts or replaces a record. `touch` moves `updated_at`; leave it false
    /// for changes that should not reorder the note list, such as a favorite.
    pub fn put_record(
        &self,
        table: Table,
        id: &str,
        key_version: i64,
        nonce: &[u8],
        ciphertext: &[u8],
        now: i64,
        touch: bool,
    ) -> Result<SavedRecord> {
        let sql = format!(
            "INSERT INTO {} (id, revision, key_version, nonce, ciphertext, created_at, updated_at)
             VALUES (?1, 1, ?2, ?3, ?4, ?5, ?5)
             ON CONFLICT (id) DO UPDATE SET
                 revision = revision + 1,
                 key_version = excluded.key_version,
                 nonce = excluded.nonce,
                 ciphertext = excluded.ciphertext,
                 updated_at = CASE WHEN ?6 THEN excluded.updated_at ELSE updated_at END
             RETURNING revision, created_at, updated_at",
            table.name()
        );
        let saved = self.conn.query_row(
            &sql,
            params![id, key_version, nonce, ciphertext, now, touch],
            |row| Ok(SavedRecord { revision: row.get(0)?, created_at: row.get(1)?, updated_at: row.get(2)? }),
        )?;
        Ok(saved)
    }

    pub fn set_deleted(&self, table: Table, id: &str, deleted_at: Option<i64>) -> Result<()> {
        let sql = format!("UPDATE {} SET deleted_at = ?2 WHERE id = ?1", table.name());
        self.conn.execute(&sql, params![id, deleted_at])?;
        Ok(())
    }

    pub fn purge(&self, table: Table, id: &str) -> Result<()> {
        let sql = format!("DELETE FROM {} WHERE id = ?1", table.name());
        self.conn.execute(&sql, params![id])?;
        Ok(())
    }

    pub fn setting(&self, key: &str) -> Result<Option<String>> {
        let value = self
            .conn
            .query_row("SELECT value FROM settings WHERE key = ?1", [key], |row| row.get(0))
            .optional()?;
        Ok(value)
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO settings (key, value) VALUES (?1, ?2)
             ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn open_temp() -> (tempfile::TempDir, Database) {
        let dir = tempfile::tempdir().unwrap();
        let database = Database::open(&dir.path().join("nodara.db")).unwrap();
        (dir, database)
    }

    #[test]
    fn records_survive_reopening() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nodara.db");
        {
            let database = Database::open(&path).unwrap();
            database.put_record(Table::Documents, "a", 1, b"nonce", b"cipher", 10, true).unwrap();
        }
        let database = Database::open(&path).unwrap();
        let records = database.records(Table::Documents).unwrap();
        assert_eq!(records.len(), 1);
        assert_eq!(records[0].ciphertext, b"cipher");
    }

    #[test]
    fn saving_again_bumps_revision_and_respects_touch() {
        let (_dir, database) = open_temp();
        let first = database.put_record(Table::Documents, "a", 1, b"n", b"one", 10, true).unwrap();
        let quiet = database.put_record(Table::Documents, "a", 1, b"n", b"two", 20, false).unwrap();
        let loud = database.put_record(Table::Documents, "a", 1, b"n", b"three", 30, true).unwrap();
        assert_eq!((first.revision, first.created_at, first.updated_at), (1, 10, 10));
        assert_eq!((quiet.revision, quiet.updated_at), (2, 10));
        assert_eq!((loud.revision, loud.created_at, loud.updated_at), (3, 10, 30));
    }

    #[test]
    fn trash_restore_and_purge() {
        let (_dir, database) = open_temp();
        database.put_record(Table::Documents, "a", 1, b"n", b"c", 10, true).unwrap();
        database.set_deleted(Table::Documents, "a", Some(50)).unwrap();
        assert_eq!(database.records(Table::Documents).unwrap()[0].deleted_at, Some(50));
        database.set_deleted(Table::Documents, "a", None).unwrap();
        assert_eq!(database.records(Table::Documents).unwrap()[0].deleted_at, None);
        database.purge(Table::Documents, "a").unwrap();
        assert!(database.records(Table::Documents).unwrap().is_empty());
    }

    #[test]
    fn refuses_a_database_from_a_newer_version() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nodara.db");
        drop(Database::open(&path).unwrap());
        let conn = Connection::open(&path).unwrap();
        conn.pragma_update(None, "user_version", MIGRATIONS.len() + 1).unwrap();
        drop(conn);
        assert!(matches!(Database::open(&path), Err(Error::NewerSchema)));
    }

    #[test]
    fn settings_upsert() {
        let (_dir, database) = open_temp();
        database.set_setting("theme", "dark").unwrap();
        database.set_setting("theme", "light").unwrap();
        assert_eq!(database.setting("theme").unwrap().as_deref(), Some("light"));
    }
}
