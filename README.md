<div align="center">
  <img src="public/logo.png" alt="Puffin logo" width="96" height="96">

  <h1>Puffin</h1>

  <p>A fast, keyboard-friendly PostgreSQL client for the desktop.</p>

  <p>
    <a href="#features">Features</a> ·
    <a href="#screenshots">Screenshots</a> ·
    <a href="#installation">Installation</a> ·
    <a href="#development">Development</a>
  </p>

  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-34d399" alt="MIT license"></a>
    <img src="https://img.shields.io/badge/platform-Linux-60a5fa" alt="Platform: Linux">
    <img src="https://img.shields.io/badge/built%20with-Tauri%202-c084fc" alt="Built with Tauri 2">
  </p>
</div>

<br>

![Puffin's query console with an open transaction and a result set](docs/screenshots/01-console.png)

Puffin is a lightweight PostgreSQL GUI built with Tauri, Rust and Vue. It covers the everyday loop of working with a database: write a query, read the results, understand why it is slow, fix a few rows and move data between environments. It stays small and quick, without the weight of a full database IDE.

## Features

- **Query console with tabs.** Each tab has its own connection and session, so transactions, `SET` and temporary tables carry over between runs. The toolbar shows when a transaction is open and lets you commit, roll back or cancel a running query.
- **Schema-aware autocomplete** for tables, columns and their types, aliases, CTEs, functions and keywords.
- **Explain plans you can read.** Plans open as a tree with the time each step takes, row estimates against actual rows and buffer usage, so the slow part of a query stands out. Analyze runs the query for real timings and rolls it back afterwards.
- **Inline data editing.** Change cells right in the results, review the highlighted edits and the SQL they produce, then apply them all in a single transaction.
- **Readable results** for JSON, arrays, dates, intervals, network types and more, with copying as a table or CSV.
- **Connections** organized in groups, with a connection test, TLS settings and encrypted passwords.
- **Collection and history.** Save the queries you reuse, and find any statement you ran before, grouped by day.
- **Backups and restores** powered by `pg_dump` and `pg_restore`, with a live log and a confirmation step before anything is overwritten.
- **Themes.** Pick a classic theme such as Dracula, Nord or Solarized, or build your own, for the app and for syntax highlighting separately.
- **Keyboard first**, with shortcuts for every page and an optional Vim mode in the editor.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/03-explain.png" alt="An explain plan shown as a tree with timings, estimates and a panel for the selected step"></td>
    <td width="50%"><img src="docs/screenshots/02-inline-editing.png" alt="Result cells edited inline, with the pending changes highlighted"></td>
  </tr>
  <tr>
    <td align="center"><sub>Explain plan</sub></td>
    <td align="center"><sub>Inline editing</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/04-autocomplete.png" alt="Autocomplete listing the columns of a table with their types"></td>
    <td width="50%"><img src="docs/screenshots/05-connections.png" alt="Connections grouped by project"></td>
  </tr>
  <tr>
    <td align="center"><sub>Autocomplete</sub></td>
    <td align="center"><sub>Connections</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/06-collection.png" alt="Saved queries with the selected one open"></td>
    <td width="50%"><img src="docs/screenshots/07-history.png" alt="Query history grouped by day"></td>
  </tr>
  <tr>
    <td align="center"><sub>Collection</sub></td>
    <td align="center"><sub>History</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/08-backups.png" alt="Backups grouped by connection, with a restore running"></td>
    <td width="50%"><img src="docs/screenshots/09-settings.png" alt="Settings with app and syntax themes"></td>
  </tr>
  <tr>
    <td align="center"><sub>Backups and restores</sub></td>
    <td align="center"><sub>Themes</sub></td>
  </tr>
</table>

## Installation

Puffin is distributed as a Nix flake and currently targets Linux.

Try it without installing:

```sh
nix run github:LuizFerK/puffin
```

Install it into your user profile:

```sh
nix profile install github:LuizFerK/puffin
```

Or add it to a flake-based NixOS or home-manager configuration:

```nix
# flake.nix
inputs.puffin.url = "github:LuizFerK/puffin";
```

```nix
# any module that receives `inputs`
home.packages = [
  inputs.puffin.packages.${pkgs.stdenv.hostPlatform.system}.default
];
```

The package ships a desktop entry and icons, so Puffin shows up in your application launcher. It is built from source on your machine, so the first install takes a few minutes.

## Your data

Everything Puffin stores, from connections and saved queries to history, settings and backups, stays on your machine in `~/.local/share/puffin/`. Connection passwords are encrypted before they are written to disk. The key ships with the application, so this keeps passwords out of plain sight, but it does not protect them from someone who can read both your files and the Puffin binary.

## Tech stack

| Layer | Technologies |
| --- | --- |
| Desktop shell | [Tauri 2](https://tauri.app) |
| Backend | Rust, [tokio-postgres](https://github.com/sfackler/rust-postgres), `pg_dump` / `pg_restore` |
| Frontend | [Vue 3](https://vuejs.org), TypeScript, [Vite](https://vite.dev) |
| Editor | [Monaco Editor](https://microsoft.github.io/monaco-editor/) |
| Styling | [UnoCSS](https://unocss.dev), [Lucide](https://lucide.dev) icons |
| Packaging | [Nix](https://nixos.org) flakes, pnpm |

## Development

The development environment is defined in the flake, so the only requirement is Nix with flakes enabled.

```sh
git clone https://github.com/LuizFerK/puffin.git
cd puffin
nix develop
pnpm install
cargo tauri dev
```

Run the tests:

```sh
pnpm test                       # frontend
(cd src-tauri && cargo test)    # backend
```

The Nix build pins frontend dependencies by hash, so a change to `pnpm-lock.yaml` also needs a new `pnpmDeps` hash in `flake.nix`.

## Contributing

Issues and pull requests are welcome. Please run both test suites before opening a pull request, and use [Conventional Commits](https://www.conventionalcommits.org) for commit messages.

## License

Puffin is released under the [MIT License](LICENSE).
