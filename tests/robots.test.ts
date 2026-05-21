import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

// Guard the static robots.txt: it should allow all crawlers and point at the
// build-generated sitemap. (Without a real file, /robots.txt fell through to
// the HTML 404 fallback — a 200 HTML page where crawlers expect plain rules.)
const ROBOTS = resolve(process.cwd(), "public/robots.txt");

describe("public/robots.txt", () => {
  it("exists", () => {
    expect(existsSync(ROBOTS)).toBe(true);
  });

  it("allows all crawlers and references the sitemap (absolute URL)", () => {
    const txt = readFileSync(ROBOTS, "utf8");
    expect(txt).toMatch(/User-agent:\s*\*/i);
    expect(txt).toMatch(/Allow:\s*\//i);
    expect(txt).toMatch(/Sitemap:\s*https:\/\/ufos\.withkate\.ai\/sitemap-index\.xml/i);
  });
});
