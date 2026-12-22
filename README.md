# Nodara

Your Ideas. Your Universe.

A private workspace for notes, connected ideas and whole books, encrypted on your own computer.
Created and developed by TK NiRMAL.

**[Download for Windows](https://github.com/FlinnZee/nodara/releases/latest)** (Windows 10 or 11, 64-bit)

The installer is not code-signed yet, so Windows SmartScreen may warn about it the first time:
choose More info, then Run anyway. After that, Nodara keeps itself up to date.

## What it does

- Encrypted local vault: password setup, unlock, lock, password change, and a one-time recovery key.
- Notes with a rich-text editor (headings, lists, checklists, tables, quotes, code, images) and a
  Markdown source view of the same document. Type `/` for a menu of blocks.
- Two notes side by side, and a focus mode that hides everything else.
- Earlier versions of every note, compared with the current text and restored with one click.
- `[[Wiki links]]` between notes, with a preview on hover, backlinks, unresolved links and mentions
  that are not linked yet.
- Graph (Ctrl 5): the vault's links drawn six ways. Galaxy (turns in depth), Network (flat),
  Clusters (one circle for each folder or tag), Radial (rings around one note), Mind map (branches
  that fold) and Timeline (by the day of the last edit). Find a note in the map, drag notes, zoom,
  and colour by folder or tag.
- Books (Ctrl 6): a place to write a whole book.
  - A binder with front matter, parts, chapters, scenes and back matter, a corkboard and an outline.
  - People, places and a timeline, linked to the chapters they appear in.
  - Sources, citations typed as `[@key]`, footnotes, and a bibliography in APA, MLA, Chicago or IEEE.
  - Word targets, a record of each writing day, and kept drafts of every chapter.
  - Finished books as a print-ready PDF, a Word file, an EPUB, Markdown or plain text, with a preview
    and a list of things to check first.
- Sinhala typing everywhere in the app, by sound or on the Wijesekara layout. Ctrl Space changes
  between Sinhala and English. No keyboard has to be set up in Windows.
- Tasks: every checklist item in every note on one page, grouped by due date.
- Calendar: notes by the day they were last edited, due tasks, and one daily note for each day.
- Folders (nested, each with a colour), tags, favorites, inbox, daily notes, trash with restore and permanent delete.
- Quick capture inside the app (Ctrl Shift N) and from any Windows app through a global shortcut
  (Ctrl Alt Space, or Ctrl Alt Shift Space while another app has that one; changeable in Settings).
- Local search with `tag:`, `folder:`, `is:favorite`, `is:inbox`, `modified:7d` filters and quoted phrases (Ctrl K). The same box runs commands after `>`.
- Export to a Markdown folder or one JSON file; import of Markdown and plain-text files.
- Encrypted backup of the whole vault to one file, opened again on a computer without a vault.
- Five colour themes (Marine, Bordeaux, Cobalt, Saffron, Mist), each in light and dark; three note
  typefaces, comfortable and compact density, three editor widths. Motion is switched off when
  Windows asks for reduced motion.
- Updates that arrive by themselves, signed and checked before they are installed. A switch turns
  this off.
- A welcome tour and a short guide of linked notes after vault setup. Settings, About replays the tour.

## What is not built yet

Accounts, cloud sync, multi-device, math, attachments other than images in notes, recovery-key
rotation, code signing, an interface in Sinhala, and every platform other than Windows. See [docs/limitations.md](docs/limitations.md).

## Build

Requirements: Windows 10 or 11, Node 22+, pnpm, Rust (stable, MSVC toolchain), WebView2 runtime.

```powershell
pnpm install
pnpm --filter @nodara/client tauri build
```

Output:

- `apps/client/src-tauri/target/release/nodara.exe`
- `apps/client/src-tauri/target/release/bundle/nsis/Nodara_0.4.0_x64-setup.exe`

## Develop and test

```powershell
pnpm --filter @nodara/client tauri dev
pnpm test
pnpm typecheck
cargo test --lib --manifest-path apps/client/src-tauri/Cargo.toml
```

`pnpm --filter @nodara/client dev` alone opens the interface in a browser against an in-memory
fixture with sample notes. That fixture exists only for design work, is loaded only in development,
and is never part of a release build.

## Release

1. Set the version in `package.json`, `apps/client/package.json` and `Cargo.toml`, and describe it in
   `CHANGELOG.md`.
2. Commit, push, then run:

```powershell
$env:NODARA_SIGNING_KEY = "path\to\the\private.key"
node scripts/release.mjs --publish
```

This builds the installer, signs it and publishes it with `latest.json`, the file installed copies
read to find a new version. They accept only installers signed with the private half of the key in
`tauri.conf.json`. Without `--publish` everything stays in `dist-release`.

## Brand assets

`node scripts/build-brand.mjs` regenerates every logo file in `assets/brand` from one geometry
definition. The mark is a hexagonal lattice of nodes: one centre, six inner, six outer.

## Documentation

- [docs/architecture.md](docs/architecture.md)
- [docs/security.md](docs/security.md)
- [docs/limitations.md](docs/limitations.md)
- [CHANGELOG.md](CHANGELOG.md)
