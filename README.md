# Pocket Apps

One static site containing five small browser apps. No build step, no backend, no
accounts, no tracking. Everything is plain HTML, CSS and JavaScript, and each app
is its own installable PWA with a service worker.

| Path | App | Data source |
|---|---|---|
| `/label-lens/` | LabelLens — ingredients, additives, GMO risk | Open Food Facts |
| `/recall-radar/` | Recall Radar — cars, food, drugs, devices | NHTSA + openFDA |
| `/drug-lens/` | Drug Lens — FDA drug labels | openFDA |
| `/supplement-check/` | Supplement Check — Supplement Facts reader | none (local knowledge base) |
| `/air-brief/` | Air Brief — outdoor verdict for a ZIP | Open-Meteo |

The root `index.html` is a landing page that links to all five.

## Run it locally

```powershell
powershell -ExecutionPolicy Bypass -File .\serve.ps1
```

Open http://localhost:8800/. For a phone on the same Wi-Fi:

```powershell
powershell -ExecutionPolicy Bypass -File .\serve.ps1 -Lan
```

Plain `http://` on the LAN is enough to browse. Install-to-home-screen, offline
caching, the barcode camera and geolocation all need a secure context, so use
HTTPS hosting for the real thing.

## Deploy

Any static host works. The site is designed to be uploaded as one folder.

**Netlify Drop** — https://app.netlify.com/drop
Drag this folder (or a zip of it) onto the page. HTTPS and the `_headers` rules
come for free. Rename the site under Site settings if you want a nicer URL.

**Cloudflare Pages** — https://pages.cloudflare.com/
Create a project, upload the folder (direct upload) or connect a git repo.
`_headers` is honoured.

**GitHub Pages**
Push this repo, then Settings → Pages → deploy from the branch root. HTTPS is
automatic on `*.github.io`. GitHub Pages ignores `_headers`; that only affects
cache hints, not behaviour.

**Vercel** — import the repo, framework preset "Other", no build command.

### Custom domain

Point a CNAME at the host and add the domain in its dashboard. Nothing in the
apps hard-codes a hostname, so any domain works.

## Updating an app

Each app also lives in its own repo with its source, tests and tools. To publish
a change:

1. Copy the changed runtime files into the matching folder here (`index.html`,
   `css/`, `js/`, `icons/`, `manifest.webmanifest`, `sw.js`).
2. Bump the cache name in that app's `sw.js` (`*-shell-vN` and `*-runtime-vN`)
   so installed copies pick the change up.
3. Commit. If the host watches the repo, it redeploys; otherwise re-upload.

The `label-lens/dist/` production build is generated from the same source files
copied here, so there is nothing extra to build.

## What is not here

`fx-signals` is a PowerShell 5.1 desktop tool, not a web app. It writes
`out/signals.json` and a self-contained `out/report.html`; the report can be
published as a single static file if you want it on a phone, but the tool itself
runs on Windows.

## Limits

- The apps are reading aids, not medical, legal or financial advice. Each app
  says so in its own copy and on its About page where it has one.
- Data comes from public APIs with their own coverage and freshness. Open Food
  Facts coverage varies by country; openFDA is US-only; NHTSA campaigns are
  model-wide, not VIN-level.
- openFDA allows about 1,000 requests per IP per day. Recall Radar and Drug Lens
  count and cap their own usage below that.
- Saved state lives in `localStorage` on the device. Clearing site data clears it.
- No analytics, no cookies, no third-party scripts.
