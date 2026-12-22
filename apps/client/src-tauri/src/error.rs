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
    #[error("Nodara could not reach GitHub. Check the internet connection and try again.")]
    Unreachable,
    #[error("The download was not signed by Nodara's own key, so it was thrown away.")]
    UntrustedUpdate,
    #[error("The update failed: {0}")]
    Update(String),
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

impl From<tauri_plugin_updater::Error> for Error {
    fn from(error: tauri_plugin_updater::Error) -> Self {
        use tauri_plugin_updater::Error as Cause;
        match error {
            Cause::Reqwest(_) | Cause::Network(_) | Cause::ReleaseNotFound => Self::Unreachable,
            Cause::Minisign(_)
            | Cause::SignatureUtf8(_)
            | Cause::Base64(_)
            | Cause::SignedVersionMismatch { .. }
            | Cause::MissingSignedVersion => Self::UntrustedUpdate,
            other => Self::Update(other.to_string()),
        }
    }
}

// Commands return errors to the webview as their display text.
impl Serialize for Error {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}
