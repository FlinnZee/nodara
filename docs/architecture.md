# Architecture

Nodara is a Tauri 2 desktop application: a Rust core that owns the database and all cryptography,
and a React interface running in the system WebView2.

```
apps/client
  src-tauri/src
    crypto.rs     Argon2id key derivation, XChaCha20-Poly1305 sealing, recovery key
    database.rs   SQLite schema, migrations, encrypted record storage
    vault.rs      Vault lifecycle: create, unlock, recover, change password, load, save
    commands.rs   The command surface exposed to the interface
    lib.rs        Application setup, plugins, global shortcut
  src
    lib/          Pure logic: text, Markdown, search, link graph, colour, backend bridge
    app/          Store, shell, sidebar
    features/     vault, tour, home, notes, graph, search, capture, settings
    components/   Mark (logo), Lattice (link figure), CountUp
    styles/       tokens.css (palettes), app.css, home.css, graph.css, gate.css
```

## Data flow

1. The interface never touches the disk. It calls commands through `src/lib/backend.ts`.
2. On unlock, `workspace_load` decrypts every record once and returns it; the interface keeps the
   working set in memory in a zustand store.
3. Edits update the store immediately and are written back through `record_save` after a 500 ms
   pause. A failed save is retried every 5 seconds and shown in the editor footer. Pending saves are
   flushed when the window closes and before the vault locks.
4. Search, the link graph and counts are computed in memory from the decrypted working set. Nothing
   derived from note content is written to disk unencrypted.

## Document model

The canonical form of a note body is ProseMirror JSON (Tiptap). Markdown is a view of that document:
the Markdown editor parses back into the same model, and export and import go through the same
conversion. Wiki links are plain text in the form `[[Title]]`, resolved by title without regard to
case, so they survive Markdown export unchanged.

## Storage

One SQLite file, `nodara.db`, in the application data directory
(`%APPDATA%\app.nodara.desktop`). WAL journal, `synchronous = FULL`. Schema version is held in
`PRAGMA user_version`; a database written by a newer version is refused rather than opened.

Tables: `vault` (key-derivation parameters and the two wrapped copies of the workspace key),
`documents` and `folders` (id, revision, timestamps, nonce, ciphertext), `settings` (the capture
shortcut). Interface preferences such as theme and density are kept in the WebView's local storage.

## Interface

Plain CSS with design tokens in `src/styles/tokens.css`; no component framework. Each theme is a
tinted palette with a two-colour accent (five to choose from) and eight category hues; tags and
folders get a stable hue from a hash of their name or id.

The Graph has two renderers. Galaxy and Network share one canvas: a small force simulation in three
dimensions, projected with or without perspective, so switching between them is one continuous move.
Radial and Mind map are SVG trees grown breadth-first from the centre note. Maps show at most the 400
most linked notes and say so when notes are left out. Fonts (Geist, Geist
Mono) are bundled, so the application makes no network requests. The content security policy allows
only the application's own origin and Tauri's IPC.
