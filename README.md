# Underune

Launcher, mod manager, modpack installer and community hub for **Undertale** and **Deltarune** (Steam). Made By Crumbs And 21kid.

- **Install:** download `Underune-Setup-0.1.0.exe` from the [Releases](../../releases) page (Windows 10/11 x64). It is not code-signed yet: on "Windows protected your PC" choose *More info → Run anyway*.
- **User guide, architecture, teaching notes, tests:** open `Documentation/Obsidian` as a vault in Obsidian (start at `Home.md`).
- **Website:** the source of the Underune website is in [`website/`](website) (`npm install`, then `npm run dev`).
- **The prompt:** [`PROMPT.md`](PROMPT.md) is the full specification Underune was built from.

## Repository layout
| Path | What it is |
|---|---|
| `src/` | The Electron app: `main/` (Node side: Steam detection, mods, instances, downloads, backups), `preload/`, `renderer/` (UI) |
| `server/` | The community server (accounts, publishing, moderation) |
| `tests/` | Unit, integration and end-to-end tests |
| `Documentation/Obsidian/` | The learning vault and development journal |
| `build/`, `scripts/` | Installer art, icons and build helpers |
| `website/` | The Underune website |
| `PROMPT.md` | The original build prompt |

## Develop
Requires Node.js ≥ 22.13 and npm 11 on Windows. Keep the project in a short path (e.g. `C:\dev\Underune`): Windows tools such as NSIS fail on paths longer than 260 characters.

```
npm install
npm run dev          # app with hot reload
npm run typecheck
npm test             # unit + integration (Vitest)
npm run build
npm run test:e2e     # end-to-end on the built app (Playwright)
npm run dist         # Windows installer → release/
npm run server:build && npm run server:start   # community server on http://127.0.0.1:4870
```

Themes: Purple (default), Cherry Blossom, Night Blossom, Pure White, Crimson.
Known limitations: see `Documentation/Obsidian/Changelog/Release Notes.md`.

## License
Underune is open source under the [MIT License](LICENSE).

Underune is a fan-made tool and is not affiliated with or endorsed by the creators of Undertale or Deltarune. It does not include any game files: you need your own legitimate copy of the games.

---

*Made by Crumbs + 21kid*
