# Learnings

Running log of bugs, mistakes, and gotchas — and the reusable rule to take away from each.

---

## 2026-05-22 — Two `astro dev` servers at once → stale Vite optimize cache → 504s → page "can't click anything"

**What went wrong:** On `/gallery` (and other gallery pages) clicking a card stopped opening the record modal — the page looked dead. No code regression: dispatching the `record-modal-open` event manually opened the modal fine, so the React island + delegation were intact. The console showed `504 (Outdated Optimize Dep)` for `node_modules/.vite/deps/pdfjs-dist.js` and `Failed to fetch dynamically imported module: PdfViewer.tsx`. Root cause: **two `astro dev` processes were running at once** (one left over from a previous session), both sharing `node_modules/.vite`. Their dep-optimization runs clobbered each other, so the browser kept requesting an optimized-deps hash the server no longer had → 504 → the chunk that fails to load takes interactivity down with it.

**Fix:** kill *all* `astro dev` processes (`pkill -f "astro dev"`), `rm -rf node_modules/.vite`, start a single fresh dev server, hard-reload. (The dev server also moved ports 4323 → 4321 once the stale instances were gone, since the ports freed up.)

**Rules to always follow:** (1) Never leave more than one `astro dev` (or any Vite dev) server running against the same repo — they fight over `node_modules/.vite` and produce phantom `504 Outdated Optimize Dep` failures that look like app bugs. Check `pgrep -fl "astro dev"` before starting one. (2) When a dev page "won't click / won't hydrate" but the build is green and dispatching the underlying event works, suspect the **dev server / Vite dep cache**, not the code — check the console for `504 Outdated Optimize Dep` / `Failed to fetch dynamically imported module` and restart clean. (3) Confirm which port the *current* server is on; old screenshots/tabs may point at a dead port.

## 2026-05-10 — react-globe.gl: a visible `customLayerData` marker silently eats clicks meant for its `pointsData` hit-target

**What went wrong:** Pin clicks "sometimes" did nothing. The globe uses a transparent `pointsData` cylinder as each pin's clickable hit-volume (`onPointClick`), with the *visible* pin drawn separately as a `customLayerData` `THREE.Group` (needle + bead). Two bugs:
1. The custom-layer mesh is raycastable by default, and the bead sits **closer to the camera** than the top of the hit-cylinder — so the raycaster's nearest hit was the bead. globe.gl classified that as a "custom layer" hit (which we don't handle) and never fired `onPointClick`.
2. The hit-cylinder was only as tall as the needle, so the bead poked out its top. Near the globe's limb, a ray aimed dead-centre at the bead passes *over* the cylinder entirely → no hit.

**Fix:** (a) disable raycasting on the visible marker — `group.traverse(o => { o.raycast = () => {}; })` in `customThreeObject`; (b) size the `pointAltitude` hit-cylinder tall enough to fully enclose the visible marker, with headroom (`pushpinHitAltitude()` in `src/lib/pushpin.ts`).

**Rule to always follow:** When a globe.gl (or any three.js) layer uses an *invisible* proxy for hit-testing and a *separate* visible mesh for looks, the visible mesh MUST be made non-raycastable (`obj.raycast = () => {}`), AND the invisible proxy must fully contain the visible mesh's bounds. Otherwise the visible mesh — being nearer the camera — wins the raycast and the proxy never gets hit.

## 2026-05-11 — pdf.js v5 needs `wasmUrl` configured, or scanned PDFs (JPX/JBIG2) render blank

**What went wrong:** A new in-app PDF viewer (`PdfViewer.tsx`, pdf.js v5) only set `pdfjsLib.GlobalWorkerOptions.workerSrc`. It worked for text PDFs but rendered most *scanned* war.gov PDFs **blank** — just a stray date stamp in a corner. Console: `"JpxError: OpenJPEG failed to initialize"` and `"Jbig2Error: JBig2 failed to initialize"` per page. pdf.js v5 decodes JPEG2000 (JPX/OpenJPEG) and JBIG2 page images via WASM modules (`pdfjs-dist/wasm/openjpeg.wasm`, `jbig2.wasm`, `qcms_bg.wasm` for ICC); without `wasmUrl` it can't load them. It slipped through because the only PDF tested when the viewer shipped was a tiny *text-only* sample with no JPX/JBIG2 images.

**Fix:** `scripts/copy-pdfjs-assets.mjs` (run on `postinstall` + at the top of `npm run build`) copies `pdfjs-dist/{wasm,iccs,standard_fonts}` → `public/pdfjs/` (gitignored); `pdfjsGetDocumentParams()` in `src/lib/pdfProxy.ts` hands `getDocument()` `wasmUrl` / `iccUrl` / `standardFontDataUrl` under `/pdfjs/`. Guarded by `tests/pdfRendering.test.ts`.

**Rule to always follow:** When wiring up pdf.js v5, configure `wasmUrl` (and `iccUrl`, `standardFontDataUrl`, plus `cMapUrl` if CJK is possible) — not just `workerSrc` — and serve those asset dirs statically. And: a PDF-renderer change MUST be verified against a real *scanned* PDF (one with JPX/JBIG2 images), not just a text PDF — "it renders" on a text sample proves almost nothing.

## 2026-05-11 — war.gov / Akamai: 403s `curl` (TLS fingerprint), 200s a browser/Node `fetch`; serves no CORS headers

**What was surprising:** `curl` against `https://www.war.gov/medialink/...pdf` (or the CSV) returns `403` (HTML error page) even with a full browser `User-Agent` + `Referer` + `Sec-Fetch-*` headers + a cookie jar — Akamai bot-management keys partly off the TLS fingerprint, which `curl`'s differs from a browser's. The *same request* via Node's `fetch` (undici) or a Cloudflare Worker's `fetch` returns `200` with the real file. Also: the PDF responses carry **no `Access-Control-Allow-Origin`**, so a browser can't fetch them cross-origin (hence the `/api/pdf` Cloudflare Function proxy, which fetches server-side and re-serves same-origin). And they support `Range`/`206`.

**Rule to always follow:** Don't conclude "war.gov is blocking us" from a `curl` test — test with Node `fetch` / the actual runtime. For anything that needs a war.gov asset *in the browser* (pdf.js, an image fetch), proxy it through a same-origin Function — direct hotlinking / cross-origin fetch won't work. (The build's `mirrorAsset` uses `curl` and *does* work for thumbnails — because it runs with a populated `.wargov-cookies.txt` from `establishWarGovSession`; the cookie + curl combo is more fragile than just using `fetch`.)

## 2026-05-21 — Generating the social card with the Playwright MCP browser: three gotchas

**Context:** Building `public/og.png` (the social link-preview card) means screenshotting `scripts/social-card.html` at a 1200×630 viewport with the Playwright MCP browser. Three things bit, in order:

1. **`file://` is blocked.** `browser_navigate` to `file:///…/social-card.html` errors with *"Access to 'file:' protocol is blocked."* → Serve the folder over HTTP first (`cd scripts && python3 -m http.server 8799`) and navigate to `http://127.0.0.1:8799/social-card.html`.
2. **Chromium caches the served HTML between edits.** After editing the template and re-navigating to the *same* URL, the capture came back **byte-for-byte identical** to the previous one (same file size) — the browser served cached HTML, so none of the edits showed. → Bust the cache with a changing query string (`?v=2`, `?v=colon`, …) on every reload, and confirm the change actually rendered (e.g. read back `getComputedStyle` / `textContent`) before screenshotting.
3. **`browser_close` / a fresh tab resets the viewport.** A capture taken after the browser had been closed and reopened came out **1180×711**, not 1200×630 — the earlier `browser_resize` was gone. → Always `browser_resize(1200, 630)` again right before capturing, and verify `window.innerWidth/innerHeight` in the same `browser_evaluate` that awaits `document.fonts.ready`.

**Bonus (positioning the globe):** the live globe doesn't expose its instance on `window`. To drive the camera (`pointOfView`, freeze `autoRotate`) for a deliberate framing, walk the React fiber: find any element with a `__reactFiber$…` key (the `<canvas>` itself has none — three.js creates it outside React), climb `.return` to the root, DFS the tree, and grab the first node whose `ref.current` (or `stateNode`) has a `pointOfView` function — that's the `react-globe.gl` `GlobeMethods` handle.

**Rule to always follow:** For any Playwright-MCP screenshot of a local HTML file at exact dimensions: serve over HTTP (not `file://`), cache-bust the URL on every reload after an edit (and verify the DOM reflects the edit), and re-assert the viewport size immediately before the capture. Then verify the output PNG's real dimensions afterward — PNG width/height live at byte offsets 16/20 (`struct.unpack('>II', b[16:24])`), no image library needed — don't assume the screenshot is the size you asked for.

## 2026-05-21 — Social link previews: per-platform gotchas (size, blur, caching, *.pages.dev)

**Context:** Shipped a static OG/Twitter card (`public/og.png` + tags in `Base.astro`). The tags + image were verified correct (every crawler fetches them fine), yet the card behaved differently on each platform. What bit, and the takeaway from each:

1. **WhatsApp won't show a preview for an image over ~600 KB.** A 2400×1260 PNG (1.27 MB) got flagged "too large for WhatsApp." Other platforms (FB/X/LinkedIn) accept up to 5 MB, but WhatsApp is strict. → keep `og.png` **under 600 KB**.
2. **A blurry card is a 1× capture problem, not a dimensions problem.** It looked soft because it was screenshotted at 1× (CSS resolution). Jumping to a native 2400×1260 fixed the blur but then tripped WhatsApp's size limit *and* a "should be 1200×630" recommendation. Right fix: render/capture at **2× then downscale to the standard 1200×630** (supersampling) — sharp *and* small (~468 KB), standard size, no warnings.
3. **LinkedIn caches a failed scrape hard, and `?query` cache-busting does NOT work on it.** The composer kept saying "cannot display preview" long after the card was fixed. LinkedIn's **Post Inspector** (linkedin.com/post-inspector) force-re-scrapes and clears the cache — it's the only refresh tool now (the old X validator is dead). Adding `?v2` fails on LinkedIn because it canonicalizes to the page's `og:url` (the un-busted URL) and reuses the poisoned cache. → for LinkedIn, use Post Inspector, not query params.
4. **X suppresses link-preview cards from shared `*.pages.dev` / `*.vercel.app` / `*.netlify.app` subdomains** — and de-emphasizes external link cards generally (post-2023). Flawless tags won't force a card. → to reliably get a card on X, host on a **real custom domain**, not a shared platform subdomain. (This is why the site moved to `ufos.withkate.ai`.)
5. **Metadata-checker "issues" are mostly soft.** Of "too big for WhatsApp / should be 1200×630 / title 35 chars (want 50–60)", only the WhatsApp size is a hard limit. Short titles are actually *better* for social cards; 50–60 is a Google-snippet heuristic.

**Rule to always follow:** Ship OG images as a crisp **1200×630 PNG under 600 KB** (supersample from 2×, never capture at 1×), and host the site on a **custom domain** (not a shared `*.pages.dev`/`*.vercel.app` subdomain) or X won't render the card. When a preview "won't show" but crawlers fetch the tags fine, it's almost always **platform caching** (LinkedIn → Post Inspector to refresh) or **platform suppression** (X), not your metadata — confirm the crawler's view with `curl -A "Twitterbot/1.0"` / `curl -A "LinkedInBot/1.0 …"` before touching tags.

## 2026-05-22 — Cloudflare Pages edge 500s on very large HTML (full dataset inlined into every page)

**What went wrong:** After deploying Release 02 (161 → 222 records), the live site returned **HTTP 500 (empty body, `cf-cache-status: DYNAMIC`) on every HTML route** — `/`, `/videos/`, even a 404 path — while the build went **green**, static assets (`og.png`, `_astro/*.js`) served 200, and `/api/*` Functions worked (400/405). The cause: every page inlined all 222 records as island props (`<GlobeApp client:only records={all}>`, `<GalleryModalRoot client:load records={allRecords}>`), making each page's HTML **0.5–0.7 MB**. Cloudflare's edge 500s when serving HTML that large. The 161-record pages (#21, ~0.35 MB) and the *identical build under `wrangler pages dev`* both served 200 — so it only reproduces on the real edge, above a page-size threshold.

**How it was diagnosed (the useful part):** every Pages deployment has its own `<hash>.<project>.pages.dev` URL and branch alias `<branch>.<project>.pages.dev`. That let me bisect *on the edge*: re-deploy old commits as fresh previews (#20/#21 = 200 → not a platform incident, not the prior content), and `wrangler pages dev dist` ran the *exact* built artifact through Cloudflare's runtime locally (200 → not the code/build). Ruling out worker-vs-static (the 500 happened with AND without `_middleware`) pointed at the served HTML itself; page sizes correlated perfectly with the failure.

**Fix:** Serve the dataset from a prerendered `/records.json` endpoint (`src/pages/records.json.ts`) and **fetch it at runtime** — `GlobeAppLoader` wraps the unchanged `GlobeApp`; `GalleryModalRoot` fetches too. Pages dropped to 15–221 KB. Also dropped `build-records.mjs` (which makes live DVIDS/war.gov network calls) from `npm run build` so deploys are deterministic and never depend on the network.

**Rules to always follow:** (1) Don't inline a large dataset into every page via Astro island props (`client:load`/`client:only` serialize props into the HTML) — fetch it from a static JSON endpoint at runtime; very large HTML pages 500 on Cloudflare's edge even when they build fine and serve fine locally. (2) A green build + 200 on `wrangler pages dev` + 200 on older deploys, but 500 on the new edge deploy = a *content/size-on-the-edge* problem, not code — bisect with deployment-specific `*.pages.dev` URLs. (3) Production builds must not depend on flaky external network — commit the generated data and have the deploy build use it as-is.

## 2026-05-22 — One missing `}` in a runtime-injected `<style>` silently un-styled the whole mobile bottom sheet (CSS nesting swallowed it)

**What went wrong:** The mobile RecordModal bottom sheet looked broken — the title, the VIDEO/NEW badges, and the "↑ SWIPE UP FOR THE FULL REPORT" prompt all rendered as giant unstyled 16px monospace, crammed together. Cause: in `RecordModal.tsx`'s injected `<style>{`…`}</style>` block, the `.new-chip` rule was **missing its closing `}`** (right after its `box-shadow`). Because modern browsers support **native CSS nesting**, the parser treated every following rule — `.modal-blurb`, `.modal-actions`, `.action`, `.modal-nav`, **and the entire `@media (max-width: 767px)` block** with all the `.modal--sheet` / `.sheet-title` / `.sheet-sub` / `.sheet-readmore` styles — as **nested inside `.new-chip`** (e.g. `.new-chip .sheet-title`). None of those selectors ever match a real element, so the styles silently never applied — on **desktop too** (the modal body), not just mobile. The build stayed green and tests passed because this CSS is a raw template string injected at runtime — Astro/Vite never parse or lint it, and no test asserted it was well-formed.

**How it was diagnosed:** Playwright + `getComputedStyle` — `.modal--sheet` showed `position: static` (should be `absolute`), `.sheet-title` was 16px mono with `line-clamp: none`. Counting `{` vs `}` in the injected `<style>` text gave a brace balance of **+1**.

**Fix:** Add the one missing `}`. Guarded by `tests/recordModalCss.test.ts`, which extracts the `<style>{`…`}</style>` template and asserts its braces are balanced.

**Rules to always follow:** (1) Treat a missing `}` as potentially *invisible*, not a parse error — with CSS nesting, an unclosed rule turns every subsequent rule into a non-matching descendant instead of erroring, so styles just vanish with no console warning. (2) Raw CSS injected as a JS/template string (React `<style>{`…`}</style>`, `dangerouslySetInnerHTML`, etc.) gets **zero build-time linting** — add a cheap test that brace-counts it. (3) After any edit to a component's inline `<style>`, verify the affected element's *computed* styles in a browser (Playwright `getComputedStyle`), not just that "it builds."
