# Underune

Launcher, mod manager, modpack installer and community hub for **Undertale** and **Deltarune** (Steam). Made By Crumbs And 21kid.

- **Install (Windows):** run `release/Underune-Setup-0.1.1.exe` (Windows 10/11 x64). It is not code-signed yet: on "Windows protected your PC" choose *More info → Run anyway*.
- **macOS / Linux:** build with `npm run dist:mac` (on a Mac) or `npm run dist:linux`, or run the GitHub Actions workflow `.github/workflows/build.yml`, which builds all three. macOS gives a `.dmg` + `.zip` (Intel and Apple Silicon; unsigned, so right-click → Open the first time), Linux an `.AppImage`, `.deb` and `.tar.gz`.
- **User guide, architecture, teaching notes, tests:** open `Documentation/Obsidian` as a vault in Obsidian (start at `Home.md`).

## Platforms
- **Windows:** everything, verified against real Steam installs.
- **Linux:** Steam is found in `~/.steam`, `~/.local/share/Steam`, Flatpak and Snap. Undertale's native Linux build runs directly; the Windows build (Deltarune, or anything Steam runs with Proton) starts through Steam's own Proton in the game's Proton prefix, or Wine when there is no Proton. Separate saves for instances use the save swap.
- **macOS:** Steam in `~/Library/Application Support/Steam`; the `.app` builds run directly (Windows builds through Wine). Saves are in `~/Library/Application Support/com.tobyfox.<game>`.
- The macOS and Linux game layouts are handled from the published file structure and are covered by automated tests, but have not been tried on a real Mac or Linux PC yet.

## Themes
12 themes, each with its own logo, and the app icon (window, taskbar, Dock, tray) switches with the theme: Purple (default), Cherry Blossom, Night Blossom, Pure White, Crimson, White Purple, Ocean, Emerald, Sunset, Golden, Sky, Caramel. **Custom** builds the whole theme, the logo and the icon from two hex codes you type in Settings → Appearance (main colour + side colour; a light side colour gives a light theme). Logos: `src/renderer/src/assets/logos/`; icons: `npm run icons`.

## Develop
Requires Node.js ≥ 22.13 and npm 11. On Windows keep the project in a short path (e.g. `C:\dev\Underune`): NSIS fails on paths longer than 260 characters.

```
npm install
npm run dev          # app with hot reload
npm run typecheck
npm test             # unit + integration (Vitest)
npm run build
npm run test:e2e     # end-to-end on the built app (Playwright)
npm run icons        # re-render the theme icons from the logo SVGs
npm run dist         # Windows installer → release/
npm run dist:mac     # macOS .dmg/.zip (run on a Mac)
npm run dist:linux   # Linux AppImage/.deb/.tar.gz
npm run server:build && npm run server:start   # community server on http://127.0.0.1:4870
```

Known limitations: see `Documentation/Obsidian/Changelog/Release Notes.md`.

## License
Underune is open source under the [MIT License](LICENSE).

Underune is a fan-made tool and is not affiliated with or endorsed by the creators of Undertale or Deltarune. It does not include any game files: you need your own legitimate copy of the games.

---

*Made by Crumbs + 21kid*
