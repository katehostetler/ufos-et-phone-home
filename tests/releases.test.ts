import { describe, it, expect } from "vitest";
import {
  pad2,
  releaseNumbers,
  latestRelease,
  releaseCounts,
  releaseStampLabel,
  isLatestRelease,
  formatPulledAt,
} from "@/lib/releases";
import { releaseFilterChips } from "@/lib/galleryFilter";

const recs = (releases: number[]) => releases.map((release) => ({ release }));

describe("release helpers", () => {
  it("pad2 zero-pads to two digits", () => {
    expect(pad2(1)).toBe("01");
    expect(pad2(12)).toBe("12");
  });

  it("releaseNumbers returns distinct ordinals ascending", () => {
    expect(releaseNumbers(recs([2, 1, 1, 2, 1]))).toEqual([1, 2]);
  });

  it("latestRelease is the max ordinal (1 when empty)", () => {
    expect(latestRelease(recs([1, 1, 2]))).toBe(2);
    expect(latestRelease([])).toBe(1);
  });

  it("releaseCounts tallies per release", () => {
    expect(releaseCounts(recs([1, 1, 1, 2, 2]))).toEqual({ 1: 3, 2: 2 });
  });

  it("isLatestRelease is true only for the max ordinal (auto-tracks new drops)", () => {
    expect(isLatestRelease(recs([1, 2, 3]), 3)).toBe(true);
    expect(isLatestRelease(recs([1, 2, 3]), 2)).toBe(false);
    expect(isLatestRelease(recs([1]), 1)).toBe(true);
  });

  it("formatPulledAt renders an ISO timestamp as 'DD MON YYYY · HH:MM UTC'", () => {
    expect(formatPulledAt("2026-05-22T15:16:00Z")).toBe("22 MAY 2026 · 15:16 UTC");
    expect(formatPulledAt("2026-05-08T09:05:00Z")).toBe("08 MAY 2026 · 09:05 UTC");
  });

  describe("releaseStampLabel", () => {
    it("single release → RELEASE_0N", () => {
      expect(releaseStampLabel(recs([1, 1, 1]))).toBe("RELEASE_01");
    });
    it("contiguous releases → RELEASES 0A–0B (en dash)", () => {
      expect(releaseStampLabel(recs([1, 2, 2, 1]))).toBe("RELEASES 01–02");
    });
    it("non-contiguous → comma list", () => {
      expect(releaseStampLabel(recs([1, 3]))).toBe("RELEASES 01, 03");
    });
  });
});

describe("releaseFilterChips", () => {
  it("returns [] for a single release (control stays hidden)", () => {
    expect(releaseFilterChips({ 1: 161 })).toEqual([]);
  });

  it("builds ALL + one chip per release, marking only the latest as NEW", () => {
    const chips = releaseFilterChips({ 1: 161, 2: 24 });
    expect(chips.map((c) => c.key)).toEqual(["all", 1, 2]);
    expect(chips.find((c) => c.key === "all")).toMatchObject({ count: 185, active: true });
    expect(chips.find((c) => c.key === 1)).toMatchObject({ label: "RELEASE 01", count: 161, isLatest: false });
    expect(chips.find((c) => c.key === 2)).toMatchObject({ label: "RELEASE 02", count: 24, isLatest: true });
  });
});
