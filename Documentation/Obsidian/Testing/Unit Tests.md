---
tags: [testing, unit]
---
# Unit Tests

`tests/unit/` — run with `npm test`.

| File | Covers |
|---|---|
| `vdf.test.ts` | Valve VDF parsing: nesting, escapes, comments, old and new `libraryfolders.vdf` |
| `steamDetection.test.ts` | Steam root discovery (registry, defaults, override), the "leftover steamapps folder" regression, multiple libraries, damaged manifests |
| `gameVerification.test.ts` | GameMaker `data.win` reader (GEN8/STRG), versions, chapters, missing/broken files, the Deltarune Demo |
| `archiveSecurity.test.ts` | zip and real 7z archives; rejects traversal, absolute paths, device names, symlinks, duplicates, encrypted entries, zip bombs; non-archives |
| `vcdiff.test.ts` | VCDIFF decode (RUN, overlapping COPY, near/same/here address modes, Adler-32), encoder round trips, wrong source detection |

Count at the last run: **5 files** within **117 unit + integration tests** — see [[Test Results]].

---

*Made by Crumbs + 21kid*
