//! Local SQLite persistence. Record contents are stored only as ciphertext;
//! the columns left readable are ids, revisions and timestamps.

use std::path::Path;
use std::time::Duration;

use rusqlite::backup::Backup;
use rusqlite::{params, Connection, ErrorCode, OpenFlags, OptionalExtension};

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
", "
    CREATE TABLE versions (
        document_id TEXT NOT NULL,
        saved_at INTEGER NOT NULL,
        nonce BLOB NOT NULL,
        ciphertext BLOB NOT NULL,
        PRIMARY KEY (document_id, saved_at)
    );
    CREATE TABLE attachments (
        id TEXT PRIMARY KEY,
        nonce BLOB NOT NULL,
        ciphertext BLOB NOT NULL,
        created_at INTEGER NOT NULL
    );
", "
    CREATE TABLE books (
        id TEXT PRIMARY KEY,
        revision INTEGER NOT NULL,
        key_version INTEGER NOT NULL,
        nonce BLOB NOT NULL,
        ciphertext BLOB NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER
    );
    CREATE TABLE book_entries (
        id TEXT PRIMARY KEY,
        revision INTEGER NOT NULL,
        key_version INTEGER NOT NULL,
        nonce BLOB NOT NULL,
        ciphertext BLOB NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER
    );
"];

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Table {
    Documents,
    Folders,
    Books,
    /// The people, places, events, sources and drafts that belong to a book.
    BookEntries,
}

impl Table {
    pub fn name(self) -> &'static str {
        match self {
            Table::Documents => "documents",
            Table::Folders => "folders",
            Table::Books => "books",
            Table::BookEntries => "book_entries",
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

/// An earlier state of a document, keyed by the moment that state was saved.
pub struct StoredVersion {
    pub saved_at: i64,
    pub nonce: Vec<u8>,
    pub ciphertext: Vec<u8>,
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
        // Overwrites what is deleted or replaced instead of leaving it in the file's free space.
        conn.pragma_update(None, "secure_delete", "ON")?;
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
        Ok(read_vault(&self.conn)?)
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
        self.empty_journal();
        Ok(())
    }

    /// Moves everything into the main file, which otherwise keeps what was replaced for a while.
    /// The change itself is already on disk, and SQLite does this later on its own if it fails here.
    fn empty_journal(&self) {
        let _ = self.conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()));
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

    pub fn record(&self, table: Table, id: &str) -> Result<Option<StoredRecord>> {
        let sql = format!(
            "SELECT id, revision, nonce, ciphertext, created_at, updated_at, deleted_at
             FROM {} WHERE id = ?1",
            table.name()
        );
        let row = self
            .conn
            .query_row(&sql, [id], |row| {
                Ok(StoredRecord {
                    id: row.get(0)?,
                    revision: row.get(1)?,
                    nonce: row.get(2)?,
                    ciphertext: row.get(3)?,
                    created_at: row.get(4)?,
                    updated_at: row.get(5)?,
                    deleted_at: row.get(6)?,
                })
            })
            .optional()?;
        Ok(row)
    }

    pub fn latest_version(&self, document_id: &str) -> Result<Option<i64>> {
        let sql = "SELECT MAX(saved_at) FROM versions WHERE document_id = ?1";
        Ok(self.conn.query_row(sql, [document_id], |row| row.get(0))?)
    }

    /// Stores a version and drops the oldest ones beyond `keep`.
    pub fn put_version(&self, document_id: &str, version: &StoredVersion, keep: usize) -> Result<()> {
        self.conn.execute(
            "INSERT OR REPLACE INTO versions (document_id, saved_at, nonce, ciphertext) VALUES (?1, ?2, ?3, ?4)",
            params![document_id, version.saved_at, version.nonce, version.ciphertext],
        )?;
        self.conn.execute(
            "DELETE FROM versions WHERE document_id = ?1 AND saved_at NOT IN
             (SELECT saved_at FROM versions WHERE document_id = ?1 ORDER BY saved_at DESC LIMIT ?2)",
            params![document_id, keep as i64],
        )?;
        Ok(())
    }

    pub fn versions(&self, document_id: &str) -> Result<Vec<StoredVersion>> {
        let mut statement = self.conn.prepare(
            "SELECT saved_at, nonce, ciphertext FROM versions WHERE document_id = ?1 ORDER BY saved_at DESC",
        )?;
        let rows = statement.query_map([document_id], |row| {
            Ok(StoredVersion { saved_at: row.get(0)?, nonce: row.get(1)?, ciphertext: row.get(2)? })
        })?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    /// Calls `visit` with every version kept and the document it belongs to, one at a time.
    pub fn each_version(&self, mut visit: impl FnMut(&str, &StoredVersion)) -> Result<()> {
        let mut statement = self.conn.prepare("SELECT document_id, saved_at, nonce, ciphertext FROM versions")?;
        let mut rows = statement.query([])?;
        while let Some(row) = rows.next()? {
            let document_id: String = row.get(0)?;
            let version = StoredVersion { saved_at: row.get(1)?, nonce: row.get(2)?, ciphertext: row.get(3)? };
            visit(&document_id, &version);
        }
        Ok(())
    }

    /// Deletes records, the versions of those that are documents, and the given attachments,
    /// all or nothing.
    pub fn purge(&mut self, records: &[(Table, &str)], attachments: &[String]) -> Result<()> {
        let tx = self.conn.transaction()?;
        for (table, id) in records {
            if *table == Table::Documents {
                tx.execute("DELETE FROM versions WHERE document_id = ?1", [id])?;
            }
            tx.execute(&format!("DELETE FROM {} WHERE id = ?1", table.name()), [id])?;
        }
        for id in attachments {
            tx.execute("DELETE FROM attachments WHERE id = ?1", [id])?;
        }
        tx.commit()?;
        self.empty_journal();
        Ok(())
    }

    pub fn put_attachment(&self, id: &str, nonce: &[u8], ciphertext: &[u8], now: i64) -> Result<()> {
        self.conn.execute(
            "INSERT INTO attachments (id, nonce, ciphertext, created_at) VALUES (?1, ?2, ?3, ?4)",
            params![id, nonce, ciphertext, now],
        )?;
        Ok(())
    }

    pub fn attachment(&self, id: &str) -> Result<Option<(Vec<u8>, Vec<u8>)>> {
        let row = self
            .conn
            .query_row("SELECT nonce, ciphertext FROM attachments WHERE id = ?1", [id], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })
            .optional()?;
        Ok(row)
    }

    /// The id of every image and when it was added.
    pub fn attachments(&self) -> Result<Vec<(String, i64)>> {
        let mut statement = self.conn.prepare("SELECT id, created_at FROM attachments")?;
        let rows = statement.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    /// Writes a compact copy of the whole database. Contents stay encrypted.
    pub fn copy_to(&self, target: &Path) -> Result<()> {
        // VACUUM INTO refuses to overwrite, so write beside the target and swap it in.
        let mut partial = target.as_os_str().to_owned();
        partial.push(".partial");
        let partial = Path::new(&partial);
        if partial.exists() {
            std::fs::remove_file(partial)?;
        }
        let write = || -> Result<()> {
            self.conn.execute("VACUUM INTO ?1", [partial.to_string_lossy()])?;
            std::fs::rename(partial, target)?;
            Ok(())
        };
        let written = write();
        if written.is_err() {
            // The failure above is what matters; the leftover may not even exist.
            let _ = std::fs::remove_file(partial);
        }
        written
    }

    /// Replaces the contents of this database with a backup written by `copy_to`.
    /// Its structure is checked first, so a broken file changes nothing here. Whether each
    /// record can be decrypted shows only once the vault is unlocked.
    pub fn restore_from(&mut self, source: &Path) -> Result<()> {
        let source = Connection::open_with_flags(source, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|_| Error::NotABackup)?;
        let version: usize =
            source.query_row("PRAGMA user_version", [], |row| row.get(0)).map_err(|error| {
                match error.sqlite_error_code() {
                    // A backup that was cut short is recognised here already.
                    Some(ErrorCode::DatabaseCorrupt) => Error::DamagedBackup,
                    _ => Error::NotABackup,
                }
            })?;
        if version > MIGRATIONS.len() {
            return Err(Error::NewerSchema);
        }
        if version == 0 {
            return Err(Error::NotABackup);
        }
        let health: String =
            source.query_row("PRAGMA quick_check(1)", [], |row| row.get(0)).map_err(|_| Error::DamagedBackup)?;
        if health != "ok" {
            return Err(Error::DamagedBackup);
        }
        if !matches!(read_vault(&source), Ok(Some(_))) {
            return Err(Error::NotABackup);
        }
        Backup::new(&source, &mut self.conn)?.run_to_completion(256, Duration::ZERO, None)?;
        self.migrate()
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

    pub fn purge_folder(&self, id: &str) -> Result<()> {
        self.conn.execute("DELETE FROM folders WHERE id = ?1", [id])?;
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

fn read_vault(conn: &Connection) -> rusqlite::Result<Option<VaultRow>> {
    conn.query_row(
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
    .optional()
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
        let (_dir, mut database) = open_temp();
        database.put_record(Table::Documents, "a", 1, b"n", b"c", 10, true).unwrap();
        database.set_deleted(Table::Documents, "a", Some(50)).unwrap();
        assert_eq!(database.records(Table::Documents).unwrap()[0].deleted_at, Some(50));
        database.set_deleted(Table::Documents, "a", None).unwrap();
        assert_eq!(database.records(Table::Documents).unwrap()[0].deleted_at, None);
        database.purge(&[(Table::Documents, "a")], &[]).unwrap();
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
    fn a_first_release_database_gains_the_new_tables() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nodara.db");
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch(MIGRATIONS[0]).unwrap();
        conn.pragma_update(None, "user_version", 1).unwrap();
        conn.execute(
            "INSERT INTO documents VALUES ('a', 1, 1, x'00', x'01', 10, 10, NULL)",
            [],
        )
        .unwrap();
        drop(conn);
        let database = Database::open(&path).unwrap();
        assert_eq!(database.records(Table::Documents).unwrap().len(), 1);
        assert!(database.versions("a").unwrap().is_empty());
        assert!(database.attachment("x").unwrap().is_none());
        assert!(database.records(Table::Books).unwrap().is_empty());
        assert!(database.records(Table::BookEntries).unwrap().is_empty());
    }

    #[test]
    fn versions_keep_only_the_newest() {
        let (_dir, database) = open_temp();
        for saved_at in 1..=5 {
            let version = StoredVersion { saved_at, nonce: vec![0], ciphertext: vec![saved_at as u8] };
            database.put_version("a", &version, 3).unwrap();
        }
        let kept: Vec<i64> = database.versions("a").unwrap().iter().map(|version| version.saved_at).collect();
        assert_eq!(kept, vec![5, 4, 3]);
        assert_eq!(database.latest_version("a").unwrap(), Some(5));
        assert_eq!(database.latest_version("b").unwrap(), None);
    }

    #[test]
    fn restore_refuses_files_that_are_not_backups() {
        let (dir, mut database) = open_temp();
        let text = dir.path().join("notes.txt");
        std::fs::write(&text, "not a database, just some words that go on for a while").unwrap();
        assert!(matches!(database.restore_from(&text), Err(Error::NotABackup)));
        let empty = dir.path().join("empty.nodara");
        database.copy_to(&empty).unwrap();
        assert!(matches!(database.restore_from(&empty), Err(Error::NotABackup)));
    }

    #[test]
    fn restore_refuses_a_damaged_backup_and_changes_nothing() {
        let (_source_dir, source) = open_temp();
        let row = VaultRow {
            key_version: 1,
            kdf: "{}".into(),
            password_salt: vec![1],
            password_wrap: vec![1],
            recovery_salt: vec![1],
            recovery_wrap: vec![1],
        };
        source.create_vault(&row, 1).unwrap();
        for index in 0..40 {
            source.put_record(Table::Documents, &format!("n{index}"), 1, b"n", &[7; 2000], 10, true).unwrap();
        }
        let (dir, mut database) = open_temp();
        database.set_setting("theme", "dark").unwrap();
        let file = dir.path().join("vault.nodara");
        source.copy_to(&file).unwrap();
        let mut bytes = std::fs::read(&file).unwrap();
        // The first two pages hold the list of tables and the vault; everything after them is lost.
        for byte in &mut bytes[2 * 4096..] {
            *byte = 0xaa;
        }
        let damaged = dir.path().join("damaged.nodara");
        std::fs::write(&damaged, bytes).unwrap();

        assert!(matches!(database.restore_from(&damaged), Err(Error::DamagedBackup)));
        assert!(database.vault().unwrap().is_none());
        assert_eq!(database.setting("theme").unwrap().as_deref(), Some("dark"));
        database.restore_from(&file).unwrap();
        assert_eq!(database.records(Table::Documents).unwrap().len(), 40);
    }

    #[test]
    fn a_backup_that_was_cut_short_is_called_damaged() {
        let (dir, database) = open_temp();
        for index in 0..40 {
            database.put_record(Table::Documents, &format!("n{index}"), 1, b"n", &[7; 2000], 10, true).unwrap();
        }
        let file = dir.path().join("whole.nodara");
        database.copy_to(&file).unwrap();
        let bytes = std::fs::read(&file).unwrap();
        let short = dir.path().join("short.nodara");
        std::fs::write(&short, &bytes[..bytes.len() / 2]).unwrap();
        let (_other_dir, mut other) = open_temp();
        assert!(matches!(other.restore_from(&short), Err(Error::DamagedBackup)));
    }

    #[test]
    fn a_backup_that_fails_leaves_no_part_behind() {
        let (dir, database) = open_temp();
        // A folder cannot be replaced by a file, so the last step fails.
        let target = dir.path().join("taken.nodara");
        std::fs::create_dir(&target).unwrap();
        std::fs::write(target.join("inside.txt"), "x").unwrap();
        assert!(database.copy_to(&target).is_err());
        assert!(!dir.path().join("taken.nodara.partial").exists());
    }

    #[test]
    fn settings_upsert() {
        let (_dir, database) = open_temp();
        database.set_setting("theme", "dark").unwrap();
        database.set_setting("theme", "light").unwrap();
        assert_eq!(database.setting("theme").unwrap().as_deref(), Some("light"));
    }
}
