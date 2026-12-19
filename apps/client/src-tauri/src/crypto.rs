//! Key derivation and authenticated encryption for the local vault.
//!
//! Argon2id turns a password or recovery key into a key-encryption key, which
//! wraps the random workspace key. Records are sealed with XChaCha20-Poly1305
//! under the workspace key; the 24-byte nonce is random per message, which is
//! safe for this cipher without a counter.

use argon2::{Algorithm, Argon2, Params, Version};
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

use crate::error::{Error, Result};

pub const KEY_LEN: usize = 32;
pub const NONCE_LEN: usize = 24;
pub const SALT_LEN: usize = 16;
const RECOVERY_BYTES: usize = 20;
// Crockford base32: no I, L, O or U, so a key read aloud or copied by hand survives.
const BASE32: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

pub type Key = Zeroizing<[u8; KEY_LEN]>;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct KdfParams {
    pub algorithm: String,
    pub memory_kib: u32,
    pub iterations: u32,
    pub parallelism: u32,
}

impl Default for KdfParams {
    // RFC 9106's second recommended setting, with one lane for predictable desktop timing.
    fn default() -> Self {
        Self { algorithm: "argon2id".into(), memory_kib: 64 * 1024, iterations: 3, parallelism: 1 }
    }
}

pub fn random_bytes<const N: usize>() -> Result<[u8; N]> {
    let mut bytes = [0u8; N];
    getrandom::getrandom(&mut bytes).map_err(|_| Error::Crypto)?;
    Ok(bytes)
}

pub fn generate_key() -> Result<Key> {
    Ok(Zeroizing::new(random_bytes::<KEY_LEN>()?))
}

pub fn derive_key(secret: &[u8], salt: &[u8], params: &KdfParams) -> Result<Key> {
    if params.algorithm != "argon2id" {
        return Err(Error::Invalid("Unsupported key derivation algorithm.".into()));
    }
    let argon_params =
        Params::new(params.memory_kib, params.iterations, params.parallelism, Some(KEY_LEN))
            .map_err(|_| Error::Crypto)?;
    let argon = Argon2::new(Algorithm::Argon2id, Version::V0x13, argon_params);
    let mut key = Zeroizing::new([0u8; KEY_LEN]);
    argon.hash_password_into(secret, salt, key.as_mut()).map_err(|_| Error::Crypto)?;
    Ok(key)
}

/// Encrypts `plaintext`, binding it to `aad`. Returns the nonce and ciphertext.
pub fn seal(key: &Key, aad: &[u8], plaintext: &[u8]) -> Result<(Vec<u8>, Vec<u8>)> {
    let nonce = random_bytes::<NONCE_LEN>()?;
    let cipher = XChaCha20Poly1305::new(key.as_ref().into());
    let ciphertext = cipher
        .encrypt(XNonce::from_slice(&nonce), Payload { msg: plaintext, aad })
        .map_err(|_| Error::Crypto)?;
    Ok((nonce.to_vec(), ciphertext))
}

/// Returns `None` when the key, nonce, ciphertext or `aad` do not match.
pub fn open(key: &Key, aad: &[u8], nonce: &[u8], ciphertext: &[u8]) -> Option<Zeroizing<Vec<u8>>> {
    if nonce.len() != NONCE_LEN {
        return None;
    }
    let cipher = XChaCha20Poly1305::new(key.as_ref().into());
    cipher
        .decrypt(XNonce::from_slice(nonce), Payload { msg: ciphertext, aad })
        .ok()
        .map(Zeroizing::new)
}

/// Wraps the workspace key as `nonce || ciphertext`.
pub fn wrap_key(wrapping_key: &Key, label: &[u8], key: &Key) -> Result<Vec<u8>> {
    let (mut blob, ciphertext) = seal(wrapping_key, label, key.as_ref())?;
    blob.extend_from_slice(&ciphertext);
    Ok(blob)
}

pub fn unwrap_key(wrapping_key: &Key, label: &[u8], blob: &[u8]) -> Option<Key> {
    if blob.len() <= NONCE_LEN {
        return None;
    }
    let (nonce, ciphertext) = blob.split_at(NONCE_LEN);
    let plain = open(wrapping_key, label, nonce, ciphertext)?;
    let bytes: [u8; KEY_LEN] = plain.as_slice().try_into().ok()?;
    Some(Zeroizing::new(bytes))
}

/// A 160-bit recovery key as eight groups of four characters.
pub fn generate_recovery_key() -> Result<Zeroizing<String>> {
    let bytes = Zeroizing::new(random_bytes::<RECOVERY_BYTES>()?);
    let mut text = Zeroizing::new(String::with_capacity(39));
    let mut buffer: u64 = 0;
    let mut bits = 0;
    let mut written = 0;
    for byte in bytes.iter() {
        buffer = (buffer << 8) | u64::from(*byte);
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            if written > 0 && written % 4 == 0 {
                text.push('-');
            }
            text.push(BASE32[((buffer >> bits) & 31) as usize] as char);
            written += 1;
        }
    }
    Ok(text)
}

/// Strips separators and maps look-alike characters, so a hand-typed key still matches.
pub fn normalize_recovery_key(input: &str) -> Zeroizing<String> {
    let normalized: String = input
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| match c.to_ascii_uppercase() {
            'O' => '0',
            'I' | 'L' => '1',
            other => other,
        })
        .collect();
    Zeroizing::new(normalized)
}

#[cfg(test)]
pub fn test_params() -> KdfParams {
    KdfParams { algorithm: "argon2id".into(), memory_kib: 64, iterations: 1, parallelism: 1 }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seal_and_open_round_trip() {
        let key = generate_key().unwrap();
        let (nonce, ciphertext) = seal(&key, b"doc:1", b"a private note").unwrap();
        assert_ne!(ciphertext.as_slice(), b"a private note");
        assert_eq!(open(&key, b"doc:1", &nonce, &ciphertext).unwrap().as_slice(), b"a private note");
    }

    #[test]
    fn open_rejects_wrong_key_aad_and_tampering() {
        let key = generate_key().unwrap();
        let other = generate_key().unwrap();
        let (nonce, mut ciphertext) = seal(&key, b"doc:1", b"secret").unwrap();
        assert!(open(&other, b"doc:1", &nonce, &ciphertext).is_none());
        assert!(open(&key, b"doc:2", &nonce, &ciphertext).is_none());
        ciphertext[0] ^= 1;
        assert!(open(&key, b"doc:1", &nonce, &ciphertext).is_none());
    }

    #[test]
    fn nonces_are_unique_per_message() {
        let key = generate_key().unwrap();
        let (first, _) = seal(&key, b"", b"same").unwrap();
        let (second, _) = seal(&key, b"", b"same").unwrap();
        assert_ne!(first, second);
    }

    #[test]
    fn wrapped_key_opens_only_with_its_password() {
        let params = test_params();
        let salt = random_bytes::<SALT_LEN>().unwrap();
        let workspace = generate_key().unwrap();
        let right = derive_key(b"correct horse", &salt, &params).unwrap();
        let wrong = derive_key(b"incorrect horse", &salt, &params).unwrap();
        let blob = wrap_key(&right, b"wrap", &workspace).unwrap();
        assert_eq!(unwrap_key(&right, b"wrap", &blob).unwrap().as_ref(), workspace.as_ref());
        assert!(unwrap_key(&wrong, b"wrap", &blob).is_none());
    }

    #[test]
    fn recovery_key_has_eight_groups_and_normalizes() {
        let key = generate_recovery_key().unwrap();
        assert_eq!(key.len(), 39);
        assert_eq!(key.split('-').count(), 8);
        assert!(key.split('-').all(|group| group.len() == 4));
        let typed = key.to_lowercase().replace('-', " ");
        assert_eq!(*normalize_recovery_key(&typed), key.replace('-', ""));
        assert_eq!(*normalize_recovery_key("oIl0-"), "0110");
    }
}
