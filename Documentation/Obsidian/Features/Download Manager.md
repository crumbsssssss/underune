---
tags: [feature, downloads]
---
# Download Manager

![[12-downloads.png]]

- **Queue** with a configurable number of parallel downloads (Settings → Downloads).
- **Pause, resume, cancel, retry.** Resume uses HTTP `Range`; interrupted downloads come back as *paused* after a restart.
- **Retries** with growing waits (a per-item "not before" time — [[Bug Reports]] #9).
- **Never "complete" before verified**: MD5 (GameBanana) or SHA-256 (community) is checked; a mismatch fails the download and deletes the file. Game Jolt gives no checksum, which the UI states.
- **Re-use**: an identical, already verified file is not downloaded again.
- Progress, speed and size in the Downloads page, the Home panel and the sidebar Activity list.

Code: `src/main/downloads/downloadManager.ts` · Tests: `tests/integration/downloads.test.ts`

---

*Made by Crumbs + 21kid*
