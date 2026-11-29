---
tags: [feature, community]
---
# Community Platform

![[25-community-hub.png]]

## Pages
- **Community**: server status, announcements, recent activity, featured (verified), popular and new creators, guidelines; moderators also get the **Moderation** tab (queue, reports, verify creators).
- **Creator Profiles**: search and sort creators; a profile shows bio, mods, modpacks and genuine numbers.

## The server (`server/`)
Run your own:
```
npm run server:build
npm run server:start        # http://127.0.0.1:4870
```
Environment: `UNDERUNE_PORT` (4870), `UNDERUNE_HOST` (127.0.0.1), `UNDERUNE_DATA_DIR`, `UNDERUNE_SERVER_NAME`, `UNDERUNE_FIRST_USER_ADMIN`, `UNDERUNE_TRUST_PROXY`. Put it behind HTTPS for public use; the app only accepts `https://` (or `http://localhost`).

## Honesty rules
- The first account becomes **admin** but is **not verified**; verification is a moderator decision.
- Download counts are counted at most once per client per day; no fake followers.
- Reserved names and unique display names stop impersonation.

## Accounts in the app
Settings → Community: server address, register, sign in/out. The token is stored encrypted (DPAPI) and refreshed on demand; an expired session asks you to sign in again.

Related: [[Publishing System]] · [[Security Architecture]]

---

*Made by Crumbs + 21kid*
