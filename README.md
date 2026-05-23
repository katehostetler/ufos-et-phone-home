# UFOs / ET Phone Home

An interactive archive of the 222 declassified UFO/UAP records the U.S. Department of War released on war.gov across two May 2026 drops, plotted onto a rotating 3D globe.

**Live: [ufos.withkate.ai](https://ufos.withkate.ai)**

## What it is

The war.gov release is a CSV manifest plus a stack of FBI Cold War files, Navy infrared footage, Apollo-era photos, and military mission reports. This site plots the records that have a known location as pins on a 3D Earth — colour-coded by file type (red = video, cyan = photo, violet = document) — and clicking a pin flies the camera in and opens the report (PDFs render page-by-page inline with pdf.js, scrollable and fit-to-width — works on mobile). The Apollo records sit on a small Moon orbiting the Earth. The ~52 records with no location given have their own page. There's a "Hall of Fame" of the strangest files — led by the wildest of the new video drop — and every record is browsable by type. Each one links back to its original war.gov URL; nothing is altered.

war.gov ships its files in dated **releases**; each record is tagged with a 1-based `release` ordinal (derived from the CSV's "Release Date" column). The most recent drop is flagged with a **NEW** badge on cards and in the modal, gets a subtle HUD-green halo on its globe pins, and can be isolated with the **release filter** on the gallery pages (which combines with the file-type filter). On mobile, a **NEW RELEASE** shortcut under the globe's filter row jumps straight to the gallery pre-filtered to the latest drop (`/gallery?release=N`); on desktop that role is played by the top-right `REL` filter and the gallery release chips. The corner HUD stamp just reads **DECLASSIFIED**; the per-release stats on `/about` follow the data.

## Run it locally

```bash
npm install
npm run build:data   # (dev) regenerate src/data/records.json from the cached CSV — ~1 min first run, mirrors thumbnails
npm run dev          # http://localhost:4321
npm test             # vitest
npm run build        # production build — uses the committed src/data/records.json (does NOT run build:data or hit the network)
```

The archive mirrors war.gov's combined manifest — **222 records across two releases** (158 from the 8 May 2026 first tranche + 64 from the 22 May 2026 second tranche). `npm run build:data` regenerates `src/data/records.json` from the cached `data/uap-csv.csv` (warning loudly if the count drifts from 222); the deploy build uses that committed file as-is, so **production builds never depend on the network**.

### Refreshing the war.gov data

war.gov now sits behind **Akamai bot-mitigation** that 403s scripted clients, so `WARGOV_REFRESH=1 npm run build:data` (a plain `fetch` of `CSV_URL`) just gets blocked and falls back to the cache. To pull a fresh release you need a real browser:

1. Open <https://www.war.gov/UFO/> in a browser (this solves Akamai's JS challenge).
2. From the page's own origin, fetch the live manifest and save it — it's served at `https://www.war.gov/Portals/1/Interactive/2026/UFO/uap-data.csv` (war.gov renamed it from `uap-csv.csv`; the page's records table loads `uap-data.csv`).
3. Overwrite `data/uap-csv.csv` with the fetched CSV, then run `npm run build:data` and **review the diff** — war.gov silently edits the file (the first tranche quietly shrank 161 → 158, and it zero-pads record ids, e.g. `DOW-UAP-PR45` → `DOW-UAP-PR045`). New `Incident Location` strings need adding to `data/location-lookup.json`, and `src/data/featured.json` / `data/source-notes.json` ids must be re-pointed if a referenced record was re-slugged (the build fails / the note silently drops otherwise).

Deployed on Cloudflare Pages — pushes to `main` build and ship automatically. The site is served at the custom domain **ufos.withkate.ai**; the old `et-phone-home.pages.dev` host 301-redirects there (`functions/_middleware.js`). The "Listen" feature uses ElevenLabs if `ELEVENLABS_API_KEY` is set in the Pages environment, otherwise the browser's built-in speech synthesis.

## Stack

Astro + React + [`react-globe.gl`](https://github.com/vasturiano/react-globe.gl) (Three.js) + [`pdfjs-dist`](https://github.com/mozilla/pdf.js) (inline PDF viewer) + Tailwind. `scripts/build-records.mjs` parses the war.gov CSV, geocodes the "Incident Location" strings via a static lookup table, scrapes DVIDS for video thumbnails/MP4s, and mirrors war.gov thumbnails into `public/thumbnails/`. The output is `src/data/records.json`; `src/data/featured.json` is the curated Hall of Fame (`npm run build:data` validates that every entry still resolves to a record). `data/source-notes.json` holds curated editor's notes flagging records where war.gov's own CSV is internally inconsistent (keyed by record id); the build attaches each as a record's `sourceNote` and the modal renders it.

The globe (`GlobeAppLoader`) and gallery pages (`GalleryModalRoot`) **fetch the dataset at runtime** from a prerendered `/records.json` endpoint (`src/pages/records.json.ts`) instead of inlining all ~222 records into every page's HTML. This keeps each page's HTML small (15–220 KB) — Cloudflare's edge returns a 500 when serving very large HTML documents, which is what took the site down when the inlined Release-02 pages grew past ~0.5 MB.

```
data/                      build-time inputs (CSV, geocode lookups, DVIDS caches, editor's source notes)
public/thumbnails/         mirrored war.gov thumbnails
public/textures/           earth + moon textures
scripts/build-records.mjs  the data pipeline
functions/api/tts.js       Cloudflare Pages Function — ElevenLabs TTS proxy
functions/api/pdf.js       Cloudflare Pages Function — same-origin war.gov PDF proxy (pdf.js can't fetch them cross-origin)
functions/_middleware.js   Cloudflare Pages Function — 301s the old *.pages.dev host → the custom domain
public/og.png              social link-preview card (1200×630, regenerated by hand — see below)
public/robots.txt          allow-all + sitemap pointer (sitemap-index.xml is generated at build by @astrojs/sitemap)
scripts/social-card.html   template for the preview card (globe screenshot + overlaid title)
src/components/            GlobeApp, RecordModal, PdfViewer, HallOfFameOverlay, GalleryFilter, FloatingUfos, LunarMoon, …
src/lib/                   pushpin geometry, city-light shimmer shader, ufo pool, pdf-proxy URL, gallery-filter + bottom-sheet + social-meta logic
src/data/                  records.json (generated) + featured.json (curated)
src/pages/                 /, /gallery, /videos, /photos, /files, /no-location, /about
tests/                     vitest
```

### Regenerating the social card

When you share the URL, link-preview unfurls show `public/og.png` — set by the Open Graph / Twitter tags in `src/layouts/Base.astro`, which resolve to absolute URLs via the `site` origin in `astro.config.mjs`. The card is built by hand from `scripts/social-card.html`, a self-contained template that overlays the title + hook on a real globe screenshot (`scripts/social-card-globe.png`). It's authored at 1200×630 but **captured at 2× (2400×1260) and downscaled back to 1200×630** — supersampling, so the text/globe stay crisp (a flat 1× capture looks blurry once platforms re-scale it), while the final file stays small enough for WhatsApp's ~600 KB preview limit. To rebuild it after a brand/copy change:

1. *(Only if the globe should be re-shot)* screenshot the live globe at a **2400×1260** viewport, rotated so the pins show, and save it as `scripts/social-card-globe.png`.
2. Serve the folder and screenshot the template at a **2400×1260** viewport, then downscale to 1200×630 — e.g. Playwright + `sips`:
   ```bash
   (cd scripts && python3 -m http.server 8799) &
   # capture http://127.0.0.1:8799/social-card.html (2400×1260) → /tmp/og-2x.png
   sips -z 630 1200 /tmp/og-2x.png --out public/og.png
   ```
   If you re-shot the backdrop, bust the browser's image cache (the filename is unchanged) — easiest is to serve on a fresh port.

`npm test` guards that `public/og.png` is present, exactly 1200×630, and under 600 KB.

## License

The **code** in this repo is [MIT licensed](./LICENSE). The **documents, photos, and footage** are works of the U.S. federal government (war.gov, DVIDS, NASA) and are in the public domain — this project is just a viewer, and source files link back to the original government URLs.

Built by [Kate](https://withkate.ai). Data from [war.gov/UFO](https://www.war.gov/UFO/).
