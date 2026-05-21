import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

// Guard that the shipped social card is in place and the right size, so the
// og:image / twitter:image tags (Base.astro) never point at a missing or
// wrong-dimension image. Same spirit as tests/pdfRendering.test.ts.
//
// PNG dimensions live at fixed byte offsets — no image library needed:
//   bytes 0–7   : PNG signature
//   bytes 12–15 : "IHDR"
//   bytes 16–19 : width  (uint32, big-endian)
//   bytes 20–23 : height (uint32, big-endian)
const ROOT = process.cwd();
const OG = resolve(ROOT, "public/og.png");
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe("social card asset (public/og.png)", () => {
  it("exists", () => {
    expect(existsSync(OG)).toBe(true);
  });

  it("is a PNG measuring exactly 1200 × 630 (the standard OG/Twitter card size)", () => {
    const buf = readFileSync(OG);
    expect(buf.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
    expect(buf.subarray(12, 16).toString("ascii")).toBe("IHDR");
    expect(buf.readUInt32BE(16)).toBe(1200); // width
    expect(buf.readUInt32BE(20)).toBe(630); // height
  });

  it("is under WhatsApp's ~600 KB link-preview size limit", () => {
    expect(statSync(OG).size).toBeLessThan(600 * 1024);
  });

  it("has a checked-in HTML template + globe backdrop so the card can be regenerated", () => {
    expect(existsSync(resolve(ROOT, "scripts/social-card.html"))).toBe(true);
    expect(existsSync(resolve(ROOT, "scripts/social-card-globe.png"))).toBe(true);
  });
});
