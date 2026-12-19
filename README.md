# Nodara

Your Ideas. Your Universe.

A private, offline-first workspace for notes and connected ideas. Created and developed by TK NiRMAL.

This repository holds the first Windows release.

## What is built

- Encrypted local vault: password setup, unlock, lock, password change, and a one-time recovery key.
- Notes with a rich-text editor and a Markdown source view of the same document.
- `[[Wiki links]]` between notes, backlinks and unresolved links.
- Graph (Ctrl G): the vault's links drawn four ways. Galaxy (3D, turns and zooms), Network (flat),
  Radial (rings around one note) and Mind map (branches from one note). Colour by folder or tag.
- Folders (nested), tags, favorites, inbox, daily notes, trash with restore and permanent delete.
- Quick capture inside the app (Ctrl Shift N) and from any Windows app through a global shortcut
  (Ctrl Alt Space by default, changeable in Settings).
- Local search with `tag:`, `folder:`, `is:favorite`, `is:inbox`, `modified:7d` filters and quoted phrases (Ctrl K).
- Export to a Markdown folder or one JSON file; import of Markdown and plain-text files.
- Light, dark and system themes on tinted palettes, five accent colours, comfortable and compact
  density, three editor widths. Motion throughout, switched off when Windows asks for reduced motion.
- A welcome tour after vault setup, replayable from Settings, About.

## What is not built yet

Accounts, cloud sync, multi-device, Book Studio, revision history, tables, math, images and attachments,
a slash menu, auto-update, recovery-key rotation, and every platform other than Windows.
See [docs/limitations.md](docs/limitations.md).

## Build

Requirements: Windows 10 or 11, Node 22+, pnpm, Rust (stable, MSVC toolchain), WebView2 runtime.

```powershell
pnpm install
pnpm --filter @nodara/client tauri build
```

Output:

- `apps/client/src-tauri/target/release/nodara.exe`
- `apps/client/src-tauri/target/release/bundle/nsis/Nodara_0.2.0_x64-setup.exe`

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

## Brand assets

`node scripts/build-brand.mjs` regenerates every logo file in `assets/brand` from one geometry
definition. The mark is a hexagonal lattice of nodes: one centre, six inner, six outer.

## Documentation

- [docs/architecture.md](docs/architecture.md)
- [docs/security.md](docs/security.md)
- [docs/limitations.md](docs/limitations.md)
