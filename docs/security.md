# Security

## Model

Nodara protects note content at rest on the device. Someone who copies `nodara.db` without the
password or the recovery key cannot read titles, bodies, tags, folder names, books, images or earlier
versions. The same holds for a backup file.

It does not protect against software running as the same Windows user while the vault is unlocked,
and it does not hide how many notes, books, images and versions exist, how large they are, or when
they were changed.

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
moved to another row fails to open. Earlier versions are bound to their note and the time they were
saved, and images to their id, in the same way. A record that fails to open is reported and left untouched on
disk; it is never overwritten or deleted automatically.

## Stored unencrypted

Record, version and image ids (random) and sizes, whether a record is a document, a folder, a book or
something kept with a book, which version belongs to which document, revision numbers, created,
updated and deleted timestamps, key-derivation parameters and salts, the capture shortcut, interface
preferences (theme, colours, typeface, density, editor width, sort order, way of typing), and the
number of the installed version.

## Network

Nodara contacts one place, GitHub, and for one reason, updates. It asks for
`https://github.com/FlinnZee/nodara/releases/latest/download/latest.json` a few seconds after it
starts and every six hours, and downloads the installer when there is a newer version. GitHub sees
the IP address and the name of the updater library, as with any download. Nothing about the vault is
sent. The switch in Settings, About turns this off; then it happens only when Check now is pressed.

An installer is accepted only with a valid minisign signature from Nodara's own key, made for exactly
the version that was announced. The private key is not in this repository. Whoever holds both that
key and the GitHub account could publish an update, so the trust in updates is trust in those two.

## Things to know

- Changing the password re-wraps the workspace key. It does not change the workspace key or the
  recovery key.
- Recovery with the recovery key sets a new password. The recovery key itself cannot be rotated in
  this release.
- If both the password and the recovery key are lost, the notes cannot be recovered by anyone.
- Exported Markdown and JSON files, finished books, and the images beside them, are plain. They are
  not encrypted.
- A backup opens with the password and the recovery key that were current when it was made. Changing
  the password later does not change older backups.
- Permanent delete removes the note, its earlier versions and the images nothing else shows, and
  overwrites them in the database file. Backups made earlier still hold them, and the drive itself
  may keep old blocks for a while; that data remains encrypted.
- After a password change the old password no longer opens the database file, only older backups.
- The cryptography uses the RustCrypto `argon2` and `chacha20poly1305` crates. This code has not had
  an independent security audit.

## Tests

`cargo test --lib` covers: a wrong password is rejected; a wrapped key opens only with its own
password; a tampered ciphertext, a wrong key, or a record moved to another id fails to open;
plaintext does not appear in the database file; the recovery key restores access and sets a new
password; changing the password requires the current one; a database from a newer version is
refused; earlier versions and images are sealed and cannot be read while the vault is locked; a
backup opens only with its own password and never replaces a vault that has been written to; a
damaged backup is refused and changes nothing; replaced passwords and deleted notes leave the
database file; permanent delete takes only the images no other note or version shows.
