# Pocket Apps

One static site containing nine small browser apps. No build step, no backend, no
accounts, no tracking. Everything is plain HTML, CSS and JavaScript, and each app
is its own installable PWA with a service worker.

| Path | App | Data source |
|---|---|---|
| `/label-lens/` | LabelLens — ingredients, additives, GMO risk | Open Food Facts |
| `/recall-radar/` | Recall Radar — cars, food, drugs, devices | NHTSA + openFDA |
| `/drug-lens/` | Drug Lens — FDA drug labels | openFDA |
| `/supplement-check/` | Supplement Check — Supplement Facts reader | none (local knowledge base) |
| `/quake-watch/` | Quake Watch — recent earthquakes near you | USGS feeds + zippopotam.us |
| `/fx-signals/` | FX Signal Desk — gold, Bitcoin, Ethereum and WTI crude signal board | Yahoo Finance daily bars (via r.jina.ai) + CNBC quotes |
| `/rate-lens/` | Rate Lens — currency converter and 30-day trend | Frankfurter (ECB reference rates) |
| `/holiday-planner/` | Holiday Planner — public holidays and long weekends | Nager.Date |
| `/sun-clock/` | Sun Clock — sunrise, sunset, golden hour, twilight and moon | Open-Meteo geocoding + Zippopotam.us (sun and moon maths run on the device) |

The root `index.html` is a landing page that links to all nine.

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

**GitHub Pages** — the live copy uses this. The repo
`phuthego95-star/pocket-apps` deploys from `main` at the branch root via
Settings → Pages; every push to `main` redeploys. HTTPS is automatic on
`*.github.io`. `.nojekyll` makes Pages serve the files as-is. GitHub Pages
ignores `_headers`; that only affects cache hints, not behaviour.

**Vercel** — import the repo, framework preset "Other", no build command.

The live copy of this site is https://phuthego95-star.github.io/pocket-apps/.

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

## About FX Signal Desk

`fx-signals/` is a browser port of the PowerShell 5.1 desktop tool from the
separate `fx-signals` repo. The desktop tool remains the alerting side: its
watcher polls intraday quotes, writes the local live board and sends free ntfy
notifications. The hosted copy is a read-only board that anyone can open on a
phone or PC.

- `js/engine.js` re-implements the daily strategy, indicators, costs and
  event-driven backtest from the PowerShell engine, using the same account
  settings (10,000 USD reference account, 1% risk per trade, 10x notional cap).
- `js/app.js` fetches five years of daily bars for `GC=F`, `CL=F`, `BTC-USD`
  and `ETH-USD` from the Yahoo Finance chart endpoint through the public
  `r.jina.ai` reader (Yahoo sends no CORS headers to browsers; r.jina.ai echoes
  the caller's origin). Live quotes come from CNBC's public quote feed
  (`@GC.1`, `@CL.1`, `BTC=`, `ETH=`) and refresh every minute.
- Bars and quotes are cached in `localStorage` (bars for 15 minutes, quotes as a
  last-known fallback). Signals are recomputed in the page on load, on Refresh,
  when the page becomes visible again, and every 15 minutes while it is open.
- If the daily bars cannot be fetched and nothing is cached, the board says so
  and hides signal levels rather than showing stale numbers. If cached bars are
  used after a failed refresh, it says that too.
- There are no API keys and no backend of ours. The page does not send alerts;
  phone notifications stay with the desktop watcher.

## About Quake Watch

`quake-watch/` lists recent earthquakes from the USGS real-time GeoJSON summary
feeds (magnitude 2.5+ for the past day and the past week, about 33 and 357
events at the time of writing). Enter a US ZIP code or share your device
location to see straight-line distance and compass direction to each event;
without a place it still lists the worldwide feed by strength or time.

- ZIP codes resolve through zippopotam.us, with 32 common ZIP centroids built in
  so those still work when the lookup is unreachable. Distances are
  straight-line from a ZIP centroid, not travel distance.
- The feed is cached in `localStorage` for two minutes and refreshed in the
  background when stale. An older saved copy is shown for up to seven days,
  with a banner, if a refresh fails or the device is offline. With no saved copy
  and no connection the app says so and offers Try again.
- It is a reading aid, not an early-warning, alert or prediction service. USGS
  feeds can lag or be revised and omit many smaller quakes. Tsunami flags come
  from USGS metadata and are not official warnings; check tsunami.gov.
- The service worker precaches the app shell (`quakewatch-shell-v1`) and keeps
  feed responses in `quakewatch-runtime-v1`. Only its own `quakewatch-` caches
  are cleared on activation.

## About Rate Lens

`rate-lens/` converts an amount between any two of 30 currencies using the
European Central Bank's daily reference rates served as open JSON by
Frankfurter. It shows the direct and inverse rate, quick amount chips, a swap
button and a 30-day sparkline with high, low and change. The daily fixing is
not a live quote and differs from what a bank or card charges.

- Latest rates are cached per base for 30 minutes and 30-day history for six
  hours in `localStorage`; anything older than seven days is ignored and the
  last pair and amount are remembered (`rl.prefs.v1`). With nothing cached and
  no connection the app says so and offers Try again.
- Cross-origin Frankfurter calls are not intercepted by the service worker.
  The shell is precached in `ratelens-shell-v1`; only `ratelens-` caches are
  cleared on activation.

## About Holiday Planner

`holiday-planner/` lists public holidays and long weekends of three days or
more for 200+ countries from the Nager.Date API, with a countdown to the next
holiday, summary stats, bridge-day notes and a month-by-month list. It defaults
to the country matching the browser region (South Africa fallback).

- Countries are cached for 24 hours and holidays / long weekends for 12 hours
  in `localStorage`, with a seven-day maximum age; the last country and year
  are remembered (`hp.prefs.v1`). If holidays load but long weekends fail, the
  holiday list still shows and the long weekend card says so.
- Cross-origin Nager.Date calls are not intercepted by the service worker.
  The shell is precached in `holidayplanner-shell-v1`; only `holidayplanner-`
  caches are cleared on activation.

## About Sun Clock

`sun-clock/` calculates sunrise, sunset, solar noon, day length, golden hour,
blue hour, civil / nautical / astronomical twilight, an altitude arc and the
moon phase on the device using the NOAA solar position equations. All times
are shown in the device time zone, and each local day is scanned minute by
minute so daylight-saving days (23 or 25 hours) and polar day / night are
handled.

- The only network calls are city searches through Open-Meteo geocoding and
  US ZIP lookups through Zippopotam.us; no sun, twilight or moon data is
  downloaded. A searched place in another time zone is still shown on the
  device clock, so its sunrise or sunset may land on an unusual clock time.
- The chosen place and 12/24-hour choice are saved in `sc.prefs.v1`. The shell
  is precached in `sunclock-shell-v1`; only `sunclock-` caches are cleared on
  activation. Hills, buildings, weather and altitude can shift visible sunrise
  and sunset by several minutes, and moon dates are approximate (mean lunar
  cycle) - not for tides or religious calendars.

## Limits

- The apps are reading aids, not medical, legal, financial or travel advice.
  Each app says so in its own copy and on its About page where it has one. The
  FX board is decision support, not advice; leveraged trading can lose more
  than you put in.
- FX Signal Desk uses COMEX gold (`GC=F`) and NYMEX WTI (`CL=F`) front-month
  futures as proxies for spot XAU/USD and WTI/USD, and spot `BTC-USD`/`ETH-USD`
  for crypto. Futures levels can differ slightly from a broker's CFD feed, and
  COMEX/NYMEX quotes run about 10 minutes behind. The last daily bar is today's
  in-progress bar while markets are open, so signals can change during a
  session.
- Its five-year backtest is in-sample: the four instruments were chosen after
  ten FX pairs tested negative over the same period. Minimum lot sizes at many
  brokers are larger than the gold and WTI plan sizes; the FX app spells this
  out in its own Limits section.
- Data comes from public APIs with their own coverage and freshness. Open Food
  Facts coverage varies by country; openFDA is US-only; NHTSA campaigns are
  model-wide, not VIN-level. r.jina.ai and CNBC can rate-limit or go down.
  ECB reference rates are daily fixings, not live quotes; Nager.Date holiday
  coverage and regional rules vary by country; Open-Meteo geocoding and
  Zippopotam.us need a connection and Sun Clock keeps its last place offline.
- openFDA allows about 1,000 requests per IP per day. Recall Radar and Drug Lens
  count and cap their own usage below that.
- Saved state lives in `localStorage` on the device. Clearing site data clears it.
- No analytics, no cookies, no third-party scripts.
