use serde::{Serialize, Serializer};

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("The vault is locked.")]
    Locked,
    #[error("A vault already exists on this device.")]
    VaultExists,
    #[error("No vault has been created on this device yet.")]
    NoVault,
    #[error("That password is not correct.")]
    WrongPassword,
    #[error("That recovery key is not correct.")]
    WrongRecoveryKey,
    #[error("This vault was created by a newer version of Nodara. Update the app to open it.")]
    NewerSchema,
    #[error("That file is not a Nodara backup.")]
    NotABackup,
    #[error("That backup is damaged and cannot be opened. Try an earlier one.")]
    DamagedBackup,
    #[error("{0}")]
    Invalid(String),
    #[error("Encryption failed.")]
    Crypto,
    #[error("Storage error: {0}")]
    Database(#[from] rusqlite::Error),
    #[error("File error: {0}")]
    Io(#[from] std::io::Error),
    #[error("Data format error: {0}")]
    Json(#[from] serde_json::Error),
}

pub type Result<T> = std::result::Result<T, Error>;

// Commands return errors to the webview as their display text.
impl Serialize for Error {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}
