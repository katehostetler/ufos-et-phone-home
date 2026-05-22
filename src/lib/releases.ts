// Pure logic for the war.gov "release" dimension — each record carries a 1-based
// `release` ordinal (1 = the original 8 May 2026 drop, 2 = the second drop, …),
// derived at build time from the CSV's "Release Date" column. Kept here so it's
// unit-testable and shared by the HUD stamp, /about stats, and the gallery
// release filter.

interface HasRelease {
  release: number;
}

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Distinct release ordinals present, ascending. */
export function releaseNumbers(records: HasRelease[]): number[] {
  return [...new Set(records.map((r) => r.release))].sort((a, b) => a - b);
}

/** The most recent release ordinal (1 if there are no records). */
export function latestRelease(records: HasRelease[]): number {
  return records.reduce((max, r) => Math.max(max, r.release), 1);
}

/** True if `release` is the most recent release present (so the NEW cue auto-
 *  moves to a future Release 03 without code changes). */
export function isLatestRelease(records: HasRelease[], release: number): boolean {
  return release === latestRelease(records);
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** Format an ISO timestamp (UTC) as "DD MON YYYY · HH:MM UTC", e.g.
 *  "22 MAY 2026 · 15:16 UTC" — for the HUD "data last pulled" stamp. */
export function formatPulledAt(iso: string): string {
  const d = new Date(iso);
  const day = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${day} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} · ${hh}:${mm} UTC`;
}

/** Count of records per release ordinal, e.g. { 1: 161, 2: 24 }. */
export function releaseCounts(records: HasRelease[]): Record<number, number> {
  const counts: Record<number, number> = {};
  for (const r of records) counts[r.release] = (counts[r.release] || 0) + 1;
  return counts;
}

/**
 * The DECLASSIFIED HUD stamp label:
 * - one release  → "RELEASE_01"
 * - contiguous   → "RELEASES 01–02" (en dash)
 * - otherwise    → "RELEASES 01, 03"
 */
export function releaseStampLabel(records: HasRelease[]): string {
  const ns = releaseNumbers(records);
  if (ns.length <= 1) return `RELEASE_${pad2(ns[0] ?? 1)}`;
  const contiguous = ns.every((n, i) => i === 0 || n === ns[i - 1] + 1);
  if (contiguous) return `RELEASES ${pad2(ns[0])}–${pad2(ns[ns.length - 1])}`;
  return `RELEASES ${ns.map(pad2).join(", ")}`;
}
