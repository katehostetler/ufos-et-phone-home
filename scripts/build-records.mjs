// Builds src/data/records.json from the war.gov UAP CSV.
//
// Steps:
//   1. Read the cached CSV at data/uap-csv.csv. This mirrors war.gov's combined
//      manifest (uap-data.csv): 222 records across two releases — 158 from the
//      first tranche (8 May 2026) and 64 from the second (22 May 2026). war.gov
//      silently edits this file (the first tranche shrank 161 → 158), so the
//      cache is the source of truth and the archive mirrors what the page lists.
//   2. Parse rows
//   3. Normalize fields and detect media type (vid|img|pdf)
//   4. Geocode Incident Location via data/location-lookup.json
//   5. Write src/data/records.json
//
// Re-run any time: `npm run build:data`.
//
// Refreshing the data: war.gov now sits behind Akamai bot-mitigation that 403s
// scripted fetches, so `WARGOV_REFRESH=1` (a plain node fetch of CSV_URL) just
// falls back to the cache. To pull a fresh release, open www.war.gov/UFO/ in a
// real browser, fetch uap-data.csv from the page context, and overwrite
// data/uap-csv.csv with it (see README → "Refreshing the war.gov data").

import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, extname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { parse } from 'csv-parse/sync';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..');

const CSV_URL = 'https://www.war.gov/Portals/1/Interactive/2026/UFO/uap-data.csv';
const CACHED_CSV = resolve(ROOT, 'data/uap-csv.csv');
const LOOKUP = resolve(ROOT, 'data/location-lookup.json');
const SOURCE_NOTES = resolve(ROOT, 'data/source-notes.json');
const DVIDS_THUMBS = resolve(ROOT, 'data/dvids-thumbs.json');
const DVIDS_MP4S = resolve(ROOT, 'data/dvids-mp4s.json');
const OUT = resolve(ROOT, 'src/data/records.json');
// Tiny committed file the UI imports (safe to bundle): drives the latest-release
// "NEW" cue and the HUD "data last pulled" stamp. latestRelease is recomputed
// every build; dataPulledAt is preserved across rebuilds (set it when you pull
// a fresh CSV — or delete src/data/meta.json to reset it to now).
const META = resolve(ROOT, 'src/data/meta.json');
const MIRROR_DIR = resolve(ROOT, 'public/thumbnails');
const COOKIE_JAR = resolve(ROOT, '.wargov-cookies.txt');

const FETCH_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Referer': 'https://www.war.gov/UFO/',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'same-origin',
};

// Number of records the combined release (and the war.gov page) is documented
// as having: 158 (first tranche) + 64 (second tranche) = 222. The default build
// must reproduce exactly this from the cached CSV; a refreshed CSV that produces
// a different count is flagged loudly below (review the diff before committing).
const EXPECTED_RECORD_COUNT = 222;

async function fetchCsv() {
  // Default: use the pinned cached CSV so the archive always lists the full
  // documented release. Opt in to a live pull (and review the diff) with
  // WARGOV_REFRESH=1.
  if (!process.env.WARGOV_REFRESH) {
    return readFile(CACHED_CSV, 'utf8');
  }
  try {
    const r = await fetch(CSV_URL, { headers: FETCH_HEADERS });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const text = await r.text();
    if (text.length < 1000) throw new Error('Suspiciously short response');
    await writeFile(CACHED_CSV, text);
    console.log(`✓ Fetched fresh CSV from war.gov (${text.length} bytes), cached to data/uap-csv.csv`);
    return text;
  } catch (err) {
    console.log(`⚠ Live fetch failed (${err.message}); falling back to cached CSV`);
    return readFile(CACHED_CSV, 'utf8');
  }
}

async function loadDvidsThumbs() {
  try {
    return JSON.parse(await readFile(DVIDS_THUMBS, 'utf8'));
  } catch {
    return {};
  }
}

async function loadDvidsMp4s() {
  try {
    return JSON.parse(await readFile(DVIDS_MP4S, 'utf8'));
  } catch {
    return {};
  }
}

// Mirror a war.gov asset to public/thumbnails/. Uses curl with Akamai-friendly
// session cookies. Skips if the file already exists. Returns the public path
// (e.g. "/thumbnails/foo.jpg") or null on failure.
async function mirrorAsset(url, id, ext) {
  await mkdir(MIRROR_DIR, { recursive: true });
  const filename = `${id}${ext}`;
  const target = resolve(MIRROR_DIR, filename);
  try {
    await stat(target);
    return `/thumbnails/${filename}`; // already mirrored
  } catch {}

  // URL-encode filenames containing spaces or special characters that
  // war.gov serves literally (it shipped some files with spaces and brackets
  // in their original names). The URL constructor handles this correctly.
  let safeUrl;
  try {
    const u = new URL(url);
    u.pathname = u.pathname
      .split('/')
      .map((seg) => encodeURIComponent(decodeURIComponent(seg)))
      .join('/');
    safeUrl = u.toString();
  } catch {
    safeUrl = url;
  }

  try {
    execFileSync('curl', [
      '-s', '-f', '--http2',
      '-H', 'User-Agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
      '-H', 'Accept: image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      '-H', 'Accept-Language: en-US,en;q=0.9',
      '-H', 'Accept-Encoding: gzip, deflate, br',
      '-H', 'Referer: https://www.war.gov/UFO/',
      '-H', 'Sec-Fetch-Dest: image',
      '-H', 'Sec-Fetch-Mode: no-cors',
      '-H', 'Sec-Fetch-Site: same-origin',
      '-b', COOKIE_JAR,
      '-o', target,
      safeUrl,
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
    return `/thumbnails/${filename}`;
  } catch (err) {
    console.log(`  ⚠ Mirror failed for ${url}`);
    return null;
  }
}

async function establishWarGovSession() {
  try {
    execFileSync('curl', [
      '-s', '--http2',
      '-H', 'User-Agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
      '-H', 'Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      '-H', 'Accept-Language: en-US,en;q=0.9',
      '-H', 'Accept-Encoding: gzip, deflate, br',
      '-c', COOKIE_JAR,
      '-o', '/dev/null',
      'https://www.war.gov/UFO/',
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
    return true;
  } catch (err) {
    console.log(`⚠ Could not establish war.gov session: ${err.message}`);
    return false;
  }
}

async function scrapeDvidsThumb(id, cache) {
  if (cache[id]) return cache[id];
  try {
    const r = await fetch(`https://www.dvidshub.net/video/${id}`, {
      headers: {
        'User-Agent': FETCH_HEADERS['User-Agent'],
        'Accept': 'text/html,*/*',
      },
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const html = await r.text();
    const m = html.match(/"og:image"\s+content="([^"]+)"/);
    if (m) {
      cache[id] = m[1];
      return m[1];
    }
  } catch (err) {
    console.log(`  ⚠ DVIDS scrape failed for ${id}: ${err.message}`);
  }
  return null;
}

async function scrapeDvidsMp4(id, cache) {
  if (cache[id]) return cache[id];
  try {
    const r = await fetch(`https://www.dvidshub.net/video/${id}`, {
      headers: {
        'User-Agent': FETCH_HEADERS['User-Agent'],
        'Accept': 'text/html,*/*',
      },
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const html = await r.text();
    // DVIDS exposes the MP4 in a <source src="...mp4" type="video/mp4 ..."> tag.
    const m = html.match(/<source\s+src="([^"]+\.mp4)"\s+type=['"]video\/mp4/i);
    if (m) {
      cache[id] = m[1];
      return m[1];
    }
    // Fallback: any cloudfront mp4 link in the HTML.
    const m2 = html.match(/https?:\/\/[^"']+\.mp4/);
    if (m2) {
      cache[id] = m2[0];
      return m2[0];
    }
  } catch (err) {
    console.log(`  ⚠ DVIDS MP4 scrape failed for ${id}: ${err.message}`);
  }
  return null;
}

function detectMediaType(row) {
  // Some records ARE photographs but the government uploaded them as PDFs (a
  // scanned photo saved as a PDF page), so the CSV's "Type" column says PDF.
  // We categorize by what the thing IS, not its container format — so these
  // get treated as photos (cyan pin, "PHOTO" badge, filed under /photos).
  const title = (row['Title'] || '').trim();
  if (/^FBI Photo \b/i.test(title) || /\bcomposite sketch\b/i.test(title) || /\bphotograph\b/i.test(title)) {
    return 'img';
  }

  const t = (row['Type'] || '').trim().toUpperCase();
  if (t === 'VID') return 'vid';
  if (t === 'IMG') return 'img';
  if (t === 'PDF') return 'pdf';
  // some rows have garbled types from the CSV; guess from link
  const link = (row['PDF | Image Link'] || '').toLowerCase();
  if (/\.(mp4|mov|webm)$/.test(link)) return 'vid';
  if (/\.(jpe?g|png|gif|webp)$/.test(link)) return 'img';
  if (/\.pdf$/.test(link)) return 'pdf';
  if ((row['DVIDS Video ID'] || '').trim()) return 'vid';
  return 'pdf';
}

function makeId(row, idx) {
  const t = (row['Title'] || '').trim().split(/[\n,]/)[0].trim();
  const slug = t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
  return slug || `record-${idx}`;
}

function cleanField(v) {
  if (v == null) return '';
  return String(v).replace(/\s+/g, ' ').trim();
}

function parseIncidentDate(s) {
  if (!s) return null;
  const cleaned = s.trim();
  if (!cleaned || /^n\/?a$/i.test(cleaned)) return null;
  // try a few formats — return original string + a parseable ISO if possible
  const m1 = cleaned.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m1) {
    const [, mm, dd, yy] = m1;
    let yyyy = parseInt(yy, 10);
    if (yyyy < 100) yyyy += yyyy < 40 ? 2000 : 1900;
    return { raw: cleaned, year: yyyy, iso: `${yyyy}-${mm.padStart(2,'0')}-${dd.padStart(2,'0')}` };
  }
  const yMatch = cleaned.match(/\b(19\d{2}|20\d{2})\b/);
  if (yMatch) return { raw: cleaned, year: parseInt(yMatch[1], 10), iso: null };
  return { raw: cleaned, year: null, iso: null };
}

// Map a "Release Date" string (e.g. "5/8/26") to a sortable yyyymmdd integer, so
// the distinct release dates can be ordered chronologically and each assigned a
// 1-based ordinal (record.release). Unparseable/empty sorts last.
function releaseSortKey(s) {
  const m = (s || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return Number.POSITIVE_INFINITY;
  const [, mm, dd, yy] = m;
  let yyyy = parseInt(yy, 10);
  if (yyyy < 100) yyyy += yyyy < 40 ? 2000 : 1900;
  return yyyy * 10000 + parseInt(mm, 10) * 100 + parseInt(dd, 10);
}

async function main() {
  const csvText = await fetchCsv();
  const lookup = JSON.parse(await readFile(LOOKUP, 'utf8'));
  // Curated editor's notes for records where war.gov's own CSV is internally
  // inconsistent (keyed by record id). Keys starting with "_" are metadata.
  const sourceNotes = JSON.parse(await readFile(SOURCE_NOTES, 'utf8'));
  const dvidsCache = await loadDvidsThumbs();
  const dvidsCacheStartSize = Object.keys(dvidsCache).length;
  const dvidsMp4Cache = await loadDvidsMp4s();
  const dvidsMp4CacheStartSize = Object.keys(dvidsMp4Cache).length;

  const rawRows = parse(csvText, {
    columns: true,
    bom: true,
    skip_empty_lines: true,
    relax_column_count: true,
  });

  // war.gov stamps every row with the drop it shipped in via the "Release Date"
  // column (the first drop is 5/8/26). Order the distinct dates chronologically
  // and assign each a 1-based ordinal — that's record.release (1, 2, …).
  const releaseDatesSeen = new Map();
  for (const row of rawRows) {
    if (!cleanField(row['Title'])) continue;
    const rd = cleanField(row['Release Date']);
    if (rd && !releaseDatesSeen.has(rd)) releaseDatesSeen.set(rd, releaseSortKey(rd));
  }
  const releaseOrdinal = new Map(
    [...releaseDatesSeen.entries()]
      .sort((a, b) => a[1] - b[1])
      .map(([rd], i) => [rd, i + 1]),
  );

  const records = [];
  const unknownLocations = new Set();
  const seenIds = new Set();
  const videoRecordsToFetch = [];

  rawRows.forEach((row, idx) => {
    const title = cleanField(row['Title']);
    if (!title) return; // skip empty rows

    const mediaType = detectMediaType(row);
    const link = cleanField(row['PDF | Image Link']);
    const thumbnail = cleanField(row['Modal Image']);
    const blurb = cleanField(row['Description Blurb']);
    const agency = cleanField(row['Agency']) || 'Unknown';
    const dateRaw = cleanField(row['Incident Date']);
    const date = parseIncidentDate(dateRaw);
    const locStr = cleanField(row['Incident Location']);
    const dvidsId = cleanField(row['DVIDS Video ID']);
    const videoTitle = cleanField(row['Video Title']);
    const redaction = cleanField(row['Redaction']);
    const releaseDate = cleanField(row['Release Date']) || null;
    const release = releaseDate ? releaseOrdinal.get(releaseDate) ?? 1 : 1;

    let id = makeId(row, idx);
    let suffix = 2;
    while (seenIds.has(id)) { id = `${makeId(row, idx)}-${suffix++}`; }
    seenIds.add(id);

    let location = null;
    if (locStr && locStr !== '' && !/^n\/?a$/i.test(locStr)) {
      const found = lookup[locStr];
      if (found) {
        location = {
          name: locStr,
          lat: found.lat,
          lng: found.lng,
          regional: found.regional || false,
          space: found.space || false,
        };
      } else {
        unknownLocations.add(locStr);
      }
    }

    const record = {
      id,
      title,
      mediaType,
      agency,
      date: date ? date.raw : null,
      year: date?.year ?? null,
      isoDate: date?.iso ?? null,
      location,
      hasLocation: location != null,
      blurb,
      assetUrl: link || null,
      thumbnailUrl: thumbnail || null,
      dvidsVideoId: dvidsId || null,
      videoTitle: videoTitle || null,
      videoMp4Url: null,
      redaction: redaction || null,
      sourceNote: sourceNotes[id] || null,
      sourcePage: 'https://www.war.gov/UFO/',
      release,
      releaseDate,
    };

    // For video records: schedule DVIDS thumbnail fetch.
    if (mediaType === 'vid' && dvidsId && !record.thumbnailUrl) {
      videoRecordsToFetch.push(record);
    }

    records.push(record);
  });

  // Fetch DVIDS thumbnails (uses cache; only hits the wire for new IDs).
  if (videoRecordsToFetch.length > 0) {
    const uncached = videoRecordsToFetch.filter((r) => !dvidsCache[r.dvidsVideoId]);
    if (uncached.length > 0) {
      console.log(`Fetching ${uncached.length} DVIDS thumbnails (${videoRecordsToFetch.length - uncached.length} cached)...`);
    }
    for (const rec of videoRecordsToFetch) {
      const url = await scrapeDvidsThumb(rec.dvidsVideoId, dvidsCache);
      if (url) rec.thumbnailUrl = url;
      if (uncached.includes(rec)) await new Promise((r) => setTimeout(r, 250));
    }
    if (Object.keys(dvidsCache).length > dvidsCacheStartSize) {
      await writeFile(DVIDS_THUMBS, JSON.stringify(dvidsCache, null, 2));
    }
  }

  // Fetch DVIDS MP4 URLs for every video record that has a dvidsVideoId.
  const videoRecordsForMp4 = records.filter(
    (r) => r.mediaType === 'vid' && r.dvidsVideoId,
  );
  if (videoRecordsForMp4.length > 0) {
    const uncachedMp4 = videoRecordsForMp4.filter(
      (r) => !dvidsMp4Cache[r.dvidsVideoId],
    );
    if (uncachedMp4.length > 0) {
      console.log(
        `Fetching ${uncachedMp4.length} DVIDS MP4 URLs (${videoRecordsForMp4.length - uncachedMp4.length} cached)...`,
      );
    }
    for (const rec of videoRecordsForMp4) {
      const mp4 = await scrapeDvidsMp4(rec.dvidsVideoId, dvidsMp4Cache);
      rec.videoMp4Url = mp4 || null;
      if (uncachedMp4.includes(rec)) await new Promise((r) => setTimeout(r, 250));
    }
    if (Object.keys(dvidsMp4Cache).length > dvidsMp4CacheStartSize) {
      await writeFile(DVIDS_MP4S, JSON.stringify(dvidsMp4Cache, null, 2));
    }
  }

  // Mirror war.gov-hosted thumbnails and full images locally (Akamai blocks
  // cross-site image requests, so hotlinking fails in production browsers).
  // Re-runs are idempotent — only fetches what isn't already on disk.
  const toMirror = records.filter(
    (r) =>
      r.thumbnailUrl &&
      r.thumbnailUrl.includes('war.gov/medialink'),
  );
  const fullImagesToMirror = records.filter(
    (r) =>
      r.mediaType === 'img' &&
      r.assetUrl &&
      r.assetUrl.includes('war.gov/medialink') &&
      // skip "photo records" whose source is actually a PDF — there's no full-size
      // image to mirror; the modal shows the (mirrored) thumbnail JPG and links the
      // PDF as the "source" instead.
      /\.(jpe?g|png|gif|webp)$/i.test(new URL(r.assetUrl).pathname),
  );

  if (toMirror.length + fullImagesToMirror.length > 0) {
    console.log(`Mirroring ${toMirror.length} thumbnails + ${fullImagesToMirror.length} full images from war.gov...`);
    await establishWarGovSession();

    for (const rec of toMirror) {
      const ext = extname(new URL(rec.thumbnailUrl).pathname).toLowerCase() || '.jpg';
      const local = await mirrorAsset(rec.thumbnailUrl, `${rec.id}-thumb`, ext);
      if (local) rec.thumbnailUrl = local;
      await new Promise((r) => setTimeout(r, 150));
    }

    for (const rec of fullImagesToMirror) {
      const ext = extname(new URL(rec.assetUrl).pathname).toLowerCase() || '.jpg';
      const local = await mirrorAsset(rec.assetUrl, `${rec.id}-full`, ext);
      if (local) rec.assetUrl = local;
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  if (unknownLocations.size > 0) {
    console.log(`⚠ Unknown locations (add to data/location-lookup.json):`);
    for (const loc of unknownLocations) console.log(`    - ${loc}`);
  }

  // counts
  const counts = records.reduce((acc, r) => {
    acc[r.mediaType] = (acc[r.mediaType] || 0) + 1;
    if (r.hasLocation) acc.mapped = (acc.mapped || 0) + 1;
    else acc.unmapped = (acc.unmapped || 0) + 1;
    return acc;
  }, {});

  await writeFile(OUT, JSON.stringify(records, null, 2));
  console.log(`✓ Wrote ${records.length} records to src/data/records.json`);
  console.log(`  vid: ${counts.vid || 0} · img: ${counts.img || 0} · pdf: ${counts.pdf || 0}`);
  console.log(`  mapped: ${counts.mapped || 0} · unmapped: ${counts.unmapped || 0}`);
  const byRelease = records.reduce((acc, r) => {
    acc[r.release] = (acc[r.release] || 0) + 1;
    return acc;
  }, {});
  console.log(
    `  releases: ${Object.keys(byRelease)
      .sort((a, b) => a - b)
      .map((n) => `0${n}→${byRelease[n]}`)
      .join(' · ')}`,
  );

  // Write the tiny meta file (latestRelease recomputed; dataPulledAt preserved).
  const latestRelease = records.reduce((m, r) => Math.max(m, r.release || 1), 1);
  let dataPulledAt = new Date().toISOString();
  try {
    const prev = JSON.parse(await readFile(META, 'utf8'));
    if (prev.dataPulledAt) dataPulledAt = prev.dataPulledAt;
  } catch {}
  await writeFile(META, JSON.stringify({ dataPulledAt, latestRelease }, null, 2) + '\n');
  console.log(`✓ Wrote src/data/meta.json (latestRelease ${latestRelease}, pulled ${dataPulledAt})`);
  if (records.length !== EXPECTED_RECORD_COUNT) {
    console.warn(
      `⚠ Record count is ${records.length}, expected ${EXPECTED_RECORD_COUNT}. ` +
      (process.env.WARGOV_REFRESH
        ? `war.gov's CSV has drifted from the pinned release — review the diff to data/uap-csv.csv before committing.`
        : `the cached CSV no longer matches the documented release — this should not happen on a normal build.`),
    );
  }

  // --- validate the curated Hall of Fame list ---
  const featuredPath = new URL('../src/data/featured.json', import.meta.url);
  const featured = JSON.parse(await readFile(featuredPath));
  if (!Array.isArray(featured) || featured.length === 0) {
    console.error('featured.json must be a non-empty array'); process.exit(1);
  }
  const recIds = new Set(records.map((r) => r.id));
  for (const f of featured) {
    if (!recIds.has(f.id)) { console.error(`featured.json references unknown record id: ${f.id}`); process.exit(1); }
    if (typeof f.hook !== 'string' || !f.hook.trim()) { console.error(`featured.json entry ${f.id} has an empty hook`); process.exit(1); }
  }
  console.log(`✓ featured.json: ${featured.length} records validated`);
}

main().catch((e) => {
  console.error('Build failed:', e);
  process.exit(1);
});
