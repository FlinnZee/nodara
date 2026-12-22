# Architecture

Nodara is a Tauri 2 desktop application: a Rust core that owns the database and all cryptography,
and a React interface running in the system WebView2.

```
apps/client
  src-tauri/src
    crypto.rs     Argon2id key derivation, XChaCha20-Poly1305 sealing, recovery key
    database.rs   SQLite schema, migrations, encrypted storage of records, versions, attachments
    vault.rs      Vault lifecycle, records, earlier versions, attachments, backup and restore
    commands.rs   The command surface exposed to the interface
    print.rs      Prints the laid-out pages of a book to PDF through WebView2
    update.rs     Finds, downloads and installs new versions
    lib.rs        Application setup, plugins, global shortcut
  src
    lib/          Pure logic: text, Markdown, search, link graph, tasks, diff, export, colour,
                  Sinhala typing, backend bridge
    lib/book/     Books: the model and its tree, citations, compiling, and one file for each format
    app/          Store, shell, title bar, sidebar, commands, changes to books, updates
    features/     vault, tour, home, notes, books, tasks, calendar, graph, search, capture, typing,
                  updates, settings
    components/   Mark (logo), Icon, Segmented, Pop, TaskLine
    styles/       tokens.css (palettes), base.css, frame.css and one file for each kind of screen
```

## Data flow

1. The interface never touches the disk. It calls commands through `src/lib/backend.ts`.
2. On unlock, `workspace_load` decrypts every record once and returns it; the interface keeps the
   working set in memory in a zustand store.
3. Edits update the store immediately and are written back through `record_save` after a 500 ms
   pause, one save at a time for each note. A failed save is retried every 5 seconds and shown in
   the title bar. Pending saves are flushed when the window closes and before the vault locks. If
   that fails, the vault stays open and Nodara asks before anything is lost. Automatic locking does
   not lock over unsaved changes either. While the vault is locking, the workspace takes no input,
   and both locking and closing wait for a new note, an import, an export or a backup that is still
   being written.
4. Commands that wait for the vault run off the window's thread, so a long backup does not freeze
   the interface.
5. Search, the link graph and counts are computed in memory from the decrypted working set. Nothing
   derived from note content is written to disk unencrypted.

## Document model

The canonical form of a note body is ProseMirror JSON (Tiptap). Markdown is a view of that document:
the Markdown editor parses back into the same model, and export and import go through the same
conversion. Wiki links are plain text in the form `[[Title]]`, resolved by title without regard to
case, so they survive Markdown export unchanged. Due dates are plain text too, in the form
`@2026-12-31`, at the end of a checklist item. Tasks and Calendar have no storage of their own: they
read checklist items out of the notes and write changes back into them.

## Books

A book is one encrypted record with its settings, its layout and the order of its parts. Every
chapter, scene and page is a document like a note, with the id of its book in its payload, so
versions, images and links work in a chapter exactly as they do in a note. People, places, events,
sources and kept drafts are records of their own that belong to a book. A chapter that the book's
tree has lost is put back into it when the vault opens, and one whose book cannot be read is shown
among the notes, so its text is never out of sight.

Citations are plain text, `[@key, p. 12]`, and so are footnotes, `^[…]`. Compiling a book resolves
them, numbers chapters and notes, and gives one structure that every format is written from: HTML
for the preview, PDF pages, EPUB, Word, Markdown and plain text. The Word and EPUB files are written
by the app itself, including the zip around them.

The PDF is laid out as HTML and printed by the WebView. It is printed twice: the first pass tells
on which sheet each part starts, the second one carries the page numbers, running heads and contents
that follow from that.

## Sinhala typing

`lib/sinhala.ts` turns one key and the few characters before the caret into an edit, for typing by
sound and for the Wijesekara layout (SLS 1134). `lib/typing.ts` listens for keys on the way into the
page and applies the edit to whatever has the focus: a plain field, the text editor or the Markdown
editor. Password fields are never touched.

## Updates

The interface decides when to look for an update and when to install it (`app/updates.ts`);
`update.rs` does the work with Tauri's updater. A release is described by `latest.json` in the newest
GitHub release. The installer is downloaded into memory and checked against the public key in
`tauri.conf.json`; its signature must also name the version that was announced, so an old installer
cannot be passed off as a new one.

It is installed when the window closes, when somebody asks for it, after five minutes without any
input, or after twenty seconds on the lock screen. Everything is saved first, and if that fails the
update waits. It never happens during setup or while the recovery key is on screen. A version that
was started once and did not take is not started again without being asked for.

## Storage

One SQLite file, `nodara.db`, in the application data directory
(`%APPDATA%\app.nodara.desktop`). WAL journal, `synchronous = FULL`. Schema version is held in
`PRAGMA user_version`; a database written by a newer version is refused rather than opened.

Tables: `vault` (key-derivation parameters and the two wrapped copies of the workspace key),
`documents`, `folders`, `books` and `book_entries` (id, revision, timestamps, nonce, ciphertext),
`versions` (earlier states of a note or chapter), `attachments` (images, and PDF files kept with a
source), `settings` (the capture shortcut).

A version is kept when a save arrives ten minutes or more after the last save or the last version,
and before an earlier version is restored; each note keeps its newest 60. Images are PNG, JPEG, GIF
or WebP, up to 25 MB each, and are loaded on demand rather than at unlock. A backup is a compacted
copy of the database, so everything in it is encrypted exactly as it is in the vault. Opening one
checks the structure of the file first; a broken file is refused and changes nothing. Whether every
record can be decrypted shows once the vault is unlocked, and records that cannot are reported in
Settings. Until something is written to the vault, the first screen offers to open another backup in
its place.

Deleting a note for good removes, in one transaction, the note, its versions and the images that no
other note or version shows. An image that no note shows at all is left for a day, because undo can
still bring it back, and goes with the next permanent delete after that. While any note or version
cannot be decrypted, no image is deleted, since the damaged one may show it.

A database that cannot be opened at start is left alone, and the window says why.

Interface preferences such as theme and density are kept in the WebView's local storage.

## Interface

Plain CSS with design tokens in `src/styles/tokens.css`; no component framework. Each of the five
palettes sets one solid colour for the window frame, one bright colour for the main action and the
counts, and an accent for the page, in light and dark. Tags get a stable hue from a hash of their
name; folders have a hue that can be changed.

The Graph has two renderers. Galaxy, Network, Clusters and Timeline share one canvas: a small force
simulation or a fixed layout moves the notes, so switching between them is one continuous move.
Radial and Mind map are SVG trees grown breadth-first from the centre note, up to 160 notes. The
canvas maps show at most the 400 most linked notes, always with the note they were opened from and
its neighbours, and say so when notes are left out.

Fonts (Onest, Literata, Commit Mono) are bundled. The content security policy allows only the
application's own origin and Tauri's IPC, so the interface itself cannot reach the network. The only
requests Nodara makes are those for updates, and they come from the Rust side.
