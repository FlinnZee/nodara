# Security

## Model

Nodara protects note content at rest on the device. Someone who copies `nodara.db` without the
password or the recovery key cannot read titles, bodies, tags or folder names.

It does not protect against software running as the same Windows user while the vault is unlocked,
and it does not hide how many notes exist or when they were changed.

## Keys

- A random 256-bit workspace key encrypts every record.
- The password is stretched with Argon2id (64 MiB memory, 3 passes, 1 lane, 16-byte random salt)
  into a key that wraps the workspace key with XChaCha20-Poly1305.
- A 160-bit recovery key is generated at setup, shown once, and wraps a second copy of the
  workspace key the same way with its own salt. Nodara stores no readable copy of it.
- The workspace key lives only in memory while the vault is unlocked, in a buffer that is zeroed
  when the vault locks or the application exits.

## Records

Each record is sealed with XChaCha20-Poly1305 under a fresh random 192-bit nonce. The associated
data binds the ciphertext to its table and record id (`nodara:v1:{table}:{id}`), so a ciphertext
moved to another row fails to open. A record that fails to open is reported and left untouched on
disk; it is never overwritten or deleted automatically.

## Stored unencrypted

Record ids (random), revision numbers, created, updated and deleted timestamps, key-derivation
parameters and salts, the capture shortcut, and interface preferences (theme, density, editor
width, sort order).

## Things to know

- Changing the password re-wraps the workspace key. It does not change the workspace key or the
  recovery key.
- Recovery with the recovery key sets a new password. The recovery key itself cannot be rotated in
  this release.
- If both the password and the recovery key are lost, the notes cannot be recovered by anyone.
- Exported Markdown and JSON files are plain text. They are not encrypted.
- Permanent delete removes the row. SQLite may keep the old ciphertext in free pages until the file
  is next compacted; that data remains encrypted.
- The cryptography uses the RustCrypto `argon2` and `chacha20poly1305` crates. This code has not had
  an independent security audit.

## Tests

`cargo test --lib` covers: a wrong password is rejected; a wrapped key opens only with its own
password; a tampered ciphertext, a wrong key, or a record moved to another id fails to open;
plaintext does not appear in the database file; the recovery key restores access and sets a new
password; changing the password requires the current one; a database from a newer version is
refused.
