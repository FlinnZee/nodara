# Limitations of this release

Version 0.1.0, Windows only.

## Not built

- Accounts, cloud sync, multi-device, sharing.
- Book Studio.
- Revision history. Each record keeps a revision counter but not earlier versions.
- Tables, math, images, attachments and a slash menu in the editor.
- Automatic updates and code signing. Windows SmartScreen will warn about the unsigned installer.
- Recovery-key rotation.
- macOS, Linux, Android, iOS and web builds.

## Known rough edges

- Search scans the decrypted notes in memory. It is immediate for thousands of notes; it has not
  been tested with tens of thousands.
- Two notes with the same title: a wiki link resolves to one of them, not both.
- Import reads Markdown and plain text only, up to 5 MB per file. Images referenced by imported
  Markdown are not brought in.
- The minimum window size is 980 by 640.

## Verified

- Rust unit tests: 19 passing (cryptography, database, vault, export path safety).
- Interface unit tests: 19 passing (text, Markdown round trip, link graph, search).
- The interface was reviewed in a browser against sample notes in light and dark themes.
