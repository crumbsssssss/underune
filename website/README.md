# Underune website

> Underune is **free and open source** (MIT). Source: https://github.com/crumbsssssss/underune

The official website for **Underune**, the launcher, mod manager and modpack installer for Undertale and Deltarune.
It is a separate project from the launcher itself and never touches the launcher's code.

- **Stack:** static multi-page site built with [Vite](https://vite.dev) 8 - plain HTML, CSS and JavaScript, no framework.
- **Pages:** Home, Features, Preview, Download, Installation Guide, Changelog, FAQ, About and a 404 page.
- **Interactive preview:** `src/launcher.js` is a scaled HTML recreation of the real launcher (Home, Games, chapter
  selector, Steam scan, Instances, Downloads, Settings, all five themes, three install scenarios). Pages that aren't
  recreated show genuine screenshots of the app.
- **Screenshots** in `public/screenshots/` are real captures of Underune 0.1.0 (converted to WebP). Screenshots that
  show Steam artwork or third-party mod thumbnails were deliberately left out; game art on the site is original.

## Project layout

```
index.html, features/, preview/, download/, guide/, changelog/, faq/, about/, 404.html   pages
partials/            head.html, header.html, footer.html (included at build time)
src/main.js          site behaviour: starfield, nav, scroll reveals, lightbox, copy buttons, FAQ, typewriter
src/launcher.js      the interactive launcher preview
src/icons.js         icon set (Lucide), inlined into HTML at build time
src/styles/          base.css, components.css, pages.css, launcher.css
public/              screenshots, icons, Open Graph image, web manifest
release.json         version, date, file name, size and SHA-256 of the current installer
vite.config.js       multi-page build, partial includes, tokens, sitemap.xml + robots.txt generation
netlify.toml         Netlify build, redirects and headers
scripts/check-links.mjs     post-build check of every link, asset, anchor and SEO tag
scripts/optimize-images.mjs regenerates WebP screenshots and icons from the launcher project (optional)
```

## Run locally

Requires **Node.js 20.19+** (22 recommended - see `.nvmrc`).

```bash
npm install
npm run dev        # http://localhost:5173 with live reload
```

Production build and preview:

```bash
npm run build      # outputs dist/
npm run check      # verifies every internal link, image, anchor and meta tag in dist/
npm run preview    # serves dist/ on http://localhost:4173
```

## The download button

The installer (`Underune-Setup-0.1.0.exe`, ~109 MB) is **not** stored in this repository: GitHub rejects files over
100 MB and Netlify's CDN is not designed for very large files. The build decides where the Download buttons point:

1. **`UNDERUNE_DOWNLOAD_URL`** environment variable, if set - recommended. Upload the installer as a
   [GitHub Release](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository)
   asset and use its URL, e.g.
   `https://github.com/<owner>/<repo>/releases/download/v0.1.0/Underune-Setup-0.1.0.exe`
2. Otherwise, if `public/downloads/Underune-Setup-0.1.0.exe` exists, the site links to it (handy for local testing;
   the folder is git-ignored).
3. Otherwise the buttons lead to `/download/#availability`, which honestly says the link isn't published yet.

The build log prints which one was used: `download: ready (UNDERUNE_DOWNLOAD_URL)`.

**Releasing a new version:** update `release.json` (version, date, file name, `sizeBytes`, `sha256`), add the release
to `changelog/index.html`, upload the new installer, update `UNDERUNE_DOWNLOAD_URL` and redeploy. Get the values with:

```powershell
(Get-Item .\Underune-Setup-0.2.0.exe).Length
Get-FileHash .\Underune-Setup-0.2.0.exe -Algorithm SHA256
```

## Live site: Cloudflare Pages

The site is live at **https://underune.pages.dev** (Cloudflare Pages project `underune`, production branch `main`).
`wrangler.toml` holds the project name and output folder; `public/_redirects` and `public/_headers` hold the
redirects and security/caching headers (Cloudflare Pages and Netlify both read these files).

**Cloudflare Pages rejects files over 25 MB**, so the installer can never be part of a Pages deploy - always set
`UNDERUNE_DOWNLOAD_URL` instead, and make sure `public/downloads/` is empty before deploying.

### Redeploy from your PC (Wrangler)

```bash
npm install -g wrangler
wrangler login
npm run build          # set UNDERUNE_DOWNLOAD_URL first (PowerShell: $env:UNDERUNE_DOWNLOAD_URL="https://...")
npm run check
wrangler pages deploy dist --project-name underune --branch main
```

Builds on Cloudflare (`CF_PAGES=1`) automatically use `https://underune.pages.dev` for canonical links and the
sitemap; set `SITE_URL` if you add a custom domain.

### Or: automatic deploys from Git

1. Push this folder to its own GitHub repository (see the `git` commands under Netlify below).
2. Cloudflare dashboard -> **Workers & Pages** -> project **underune** -> **Settings -> Builds** -> connect the repository
   (or create a new Pages project from Git).
3. Build command `npm run build`, build output directory `dist`, root directory empty.
4. **Settings -> Variables and secrets**: add `NODE_VERSION` = `22` and `UNDERUNE_DOWNLOAD_URL` = your installer link.
5. Every push to `main` deploys to underune.pages.dev; other branches get preview URLs.

## Deploy to Netlify (alternative)

The repository is also ready for Netlify: `netlify.toml` sets the build command (`npm run build`), the publish folder
(`dist`), Node 22, redirects and caching/security headers. No client-side router is used - every page is a real HTML
file - so refreshing any URL works and unknown URLs get the custom `404.html`.

### Option A - connect a Git repository (recommended)

1. Put this `underune-website` folder in its own Git repository and push it to GitHub (or GitLab/Bitbucket):
   ```bash
   git init
   git add .
   git commit -m "Underune website"
   git branch -M main
   git remote add origin https://github.com/<you>/underune-website.git
   git push -u origin main
   ```
2. Sign in at [app.netlify.com](https://app.netlify.com) and choose **Add new project -> Import an existing project**.
3. Pick your Git provider, authorise Netlify and select the repository.
4. Netlify reads `netlify.toml`, so the settings are already filled in: build command `npm run build`,
   publish directory `dist`. Leave the base directory empty.
5. Before (or after) the first deploy open **Project configuration -> Environment variables** and add:
   - `UNDERUNE_DOWNLOAD_URL` = the public URL of the installer (see above)
   - `SITE_URL` = your final address, e.g. `https://underune.example.com` (optional - Netlify's own `URL` is used otherwise)
6. Click **Deploy**. Every push to `main` now redeploys automatically; pull requests get preview deploys.
7. Optional: **Domain management -> Add a domain** to use your own domain (HTTPS is set up automatically).

If you change an environment variable later, trigger a new deploy (**Deploys -> Trigger deploy**) - the values are
baked in at build time.

### Option B - Netlify CLI (no Git needed)

```bash
npm install -g netlify-cli
netlify login
netlify init           # create/link a site (choose "Create & configure a new project")
netlify env:set UNDERUNE_DOWNLOAD_URL "https://github.com/<owner>/<repo>/releases/download/v0.1.0/Underune-Setup-0.1.0.exe"
netlify deploy --build          # draft URL to check
netlify deploy --build --prod   # publish
```

### Option C - drag and drop

Run `npm run build` locally (with `UNDERUNE_DOWNLOAD_URL` set in a `.env` file - see `.env.example`), then drag the
`dist` folder onto [app.netlify.com/drop](https://app.netlify.com/drop). Redirects and headers from `netlify.toml` are
not applied with drag-and-drop, so Option A or B is preferred.

## SEO and performance

- Unique `<title>`, meta description, canonical URL and Open Graph/Twitter tags on every page; JSON-LD on the home page.
- `sitemap.xml` and `robots.txt` are generated at build time with the correct site URL.
- Favicon (SVG + ICO), Apple touch icon, web manifest and a 1200x630 Open Graph image.
- Screenshots are WebP with 960 px variants and `srcset`; below-the-fold images load lazily.
- Fonts are self-hosted (Outfit, Inter, Pixelify Sans) - no third-party requests at all.
- Fingerprinted assets in `/assets/` are cached for a year; security headers include a strict Content-Security-Policy.
- Respects `prefers-reduced-motion`; keyboard-accessible navigation, skip link and focus styles.

## Credits

Underune is made by **Crumbs and 21kid**. Underune is an unofficial, fan-made tool and is not affiliated with Toby Fox,
Valve or Steam. UNDERTALE and DELTARUNE are trademarks of their respective owners. Icons: [Lucide](https://lucide.dev)
(ISC). Fonts: Outfit, Inter and Pixelify Sans (SIL Open Font License).

---

*Made by Crumbs + 21kid*
