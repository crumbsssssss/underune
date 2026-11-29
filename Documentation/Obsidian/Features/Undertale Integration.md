---
tags: [feature, undertale]
---
# Undertale Integration

- **Steam app** 391540, executable `UNDERTALE.exe`, GameBanana game 5506.
- **Version** read from `data.win` (`1.08` on the test machine).
- **Instances need `steam_appid.txt`.** Without it, Steam's DRM restarts the *original* game (seen in experiment 1, [[Development Journal]]). With it, the copy runs from its own folder. Steam must be running because it still checks ownership.
- **Separate saves by save swap.** Undertale's runner ignores environment redirects, so for an instance with separate saves Underune:
  1. writes a journal (`activating`),
  2. renames `%LOCALAPPDATA%\UNDERTALE` to `UNDERTALE.underune-held`,
  3. puts the instance's saves in place (`active`),
  4. when the game exits, copies the saves back to the instance and restores the real folder (`restoring` → done).
  If the PC crashes in the middle, the journal is finished at the next start (`recoverSaveSwap`). Only **one** Undertale instance with separate saves can run at a time; the UI explains this.
- Mods: most Undertale mods replace `.ogg` music, sprites in `data.win` (via xdelta patches) or add files.

Related: [[Instance Management]] · [[How Instances Work]]

---

*Made by Crumbs + 21kid*
