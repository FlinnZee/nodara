# Limitations of this release

Version 0.4.0, Windows only.

## Not built

- Accounts, cloud sync, multi-device, sharing, and writing a book together with others.
- Math, and attachments other than images in notes. Sources in a book take PDF files too.
- Repeating tasks and reminders. A due date is shown in Tasks and Calendar; nothing notifies you.
- Code signing. Windows SmartScreen may warn about the installer when it is downloaded by hand.
- Recovery-key rotation.
- An interface in Sinhala. Sinhala can be typed and read everywhere, but menus are in English.
- macOS, Linux, Android, iOS and web builds.

## Books

- Files for print are RGB PDFs with embedded fonts, without bleed or crop marks. A printer who asks
  for PDF/X or CMYK needs a conversion.
- The cover goes into the EPUB. It is not part of the PDF, because printers take it as a file of its
  own.
- In Word, the page numbers in the contents appear after Update Field.
- Citation styles cover books, chapters, articles, websites, interviews and documents. Unusual
  sources may need a correction by hand.
- Footnotes and citations are written with marks in the text, `^[…]` and `[@key]`.
- Books can be exported but not imported.

## Sinhala typing

- Typing by sound follows the common spellings of Sinhala words in Latin letters. The chart under
  Settings, Sinhala shows every letter. It does not guess words or correct them.
- Passwords are always typed as Windows has them.
- A few physical keys sit elsewhere on keyboards that are not US English. The Wijesekara layout goes
  by the position of the key.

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
- After an update Nodara opens on the lock screen, because the password is never stored.

## Verified

- Rust unit tests: 34 passing (cryptography, database, migrations, vault, versions, images, backup
  and restore, export path safety).
- Interface unit tests: 159 passing (saving and locking, text, Markdown round trip, links, search,
  tasks, export, graph, books and their formats, citations, Sinhala typing, updates).
- The release build was driven on Windows 11 from outside, as a person would use it: a vault made by
  0.3.0 opened, a book written in Sinhala by sound and on the Wijesekara layout, a sample book turned
  into every format, a PDF kept with a source, deleted chapters brought back, and the whole vault
  exported.
- The installer and updates were tried with a copy of Nodara under another name and a local server:
  an update installed by Restart now, when closing, and by itself on the lock screen, with the last
  words saved; a changed installer and an old one under a new number refused; and no second try by
  itself after an update that did not take.
- The Word file passes validation against the Office Open XML schema.

Not verified: how the Word file looks in Word, the EPUB in e-book shops' own checkers, Windows 10,
screen readers, several monitors, vaults with thousands of notes, or a computer without WebView2.
