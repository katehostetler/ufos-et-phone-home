import { describe, it, expect } from "vitest";
import { canonicalRedirect, OLD_HOST, CANONICAL_HOST } from "../functions/_middleware.js";

// The Pages middleware 301-redirects the old shared *.pages.dev production host
// to the custom domain, so links + SEO consolidate. Preview deploys
// (hash.et-phone-home.pages.dev) must NOT redirect, or PR previews break.
describe("canonicalRedirect (old pages.dev → custom domain)", () => {
  it("redirects the exact old production host, preserving path + query", () => {
    expect(canonicalRedirect(`https://${OLD_HOST}/about?x=1`)).toBe(
      `https://${CANONICAL_HOST}/about?x=1`,
    );
  });

  it("redirects the root", () => {
    expect(canonicalRedirect(`https://${OLD_HOST}/`)).toBe(`https://${CANONICAL_HOST}/`);
  });

  it("passes through the canonical domain (no redirect)", () => {
    expect(canonicalRedirect(`https://${CANONICAL_HOST}/gallery`)).toBeNull();
  });

  it("passes through preview deploys (hash.<old host>) so PR previews still work", () => {
    expect(canonicalRedirect(`https://abc123.${OLD_HOST}/`)).toBeNull();
  });
});
