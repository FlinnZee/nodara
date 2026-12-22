# Limitations of this release

Version 0.3.0, Windows only.

## Not built

- Accounts, cloud sync, multi-device, sharing.
- Book Studio.
- Math, and attachments other than images.
- Repeating tasks and reminders. A due date is shown in Tasks and Calendar; nothing notifies you.
- Automatic updates and code signing. Windows SmartScreen will warn about the unsigned installer.
- Recovery-key rotation.
- macOS, Linux, Android, iOS and web builds.

## Known rough edges

- Search scans the decrypted notes in memory. It is immediate for thousands of notes; it has not
  been tested with tens of thousands.
- Two notes with the same title: a wiki link resolves to the older one.
- A note whose title contains `[`, `]` or `|` cannot be linked, because those characters end a link.
- Import reads Markdown and plain text only, up to 5 MB per file. Images referenced by imported
  Markdown are not brought in.
- The minimum window size is 980 by 640.
- Galaxy, Network, Clusters and Timeline draw at most 400 notes, Radial and Mind map at most 160.
- A backup can be opened only on a computer that has no vault yet, or where nothing has been written
  since the last backup was opened. It does not merge into a vault.
- Backups are made by hand. Nothing schedules them.
- The password meter in setup is a rough guide from length and variety, not a measured strength.

## Verified

- Rust unit tests: 33 passing (cryptography, database, migration from the first release, vault,
  versions, images, backup and restore, export path safety).
- Interface unit tests: 69 passing (saving and locking, text, Markdown round trip, links, search,
  tasks, diff, export, graph data and layouts).
- The interface was reviewed in a browser against sample notes, in light and dark, down to the
  minimum window size.
- The release build was driven on Windows 11 from outside, as a person would use it: first start,
  recovery key, a vault made by 0.2.0 opened and edited, typing right before closing and locking,
  images up to 25 MB, earlier versions, permanent delete, backup and restore with damaged files, a
  wrong password, the window buttons, a second launch, and a broken database file. The interface
  asked for nothing outside the app during these runs.

Not verified: the installer itself has been built but not run. Nor have Windows 10, screen readers,
several monitors, vaults with thousands of notes or a computer without WebView2 been tried.
