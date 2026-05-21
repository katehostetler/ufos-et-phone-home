import { describe, it, expect } from "vitest";
import { buildSocialMeta, SITE_NAME, IMAGE_WIDTH, IMAGE_HEIGHT } from "@/lib/socialMeta";

// Astro.site!.href always carries a trailing slash; cover the missing-slash case too.
const SITE = "https://et-phone-home.pages.dev/";

describe("buildSocialMeta", () => {
  it("defaults the image to an absolute …/og.png on the site origin", () => {
    const meta = buildSocialMeta({ title: "T", description: "D", pathname: "/", siteUrl: SITE });
    expect(meta.image).toBe("https://et-phone-home.pages.dev/og.png");
  });

  it("resolves an explicit image override to an absolute URL", () => {
    const meta = buildSocialMeta({
      title: "T",
      description: "D",
      pathname: "/",
      siteUrl: SITE,
      image: "/og-about.png",
    });
    expect(meta.image).toBe("https://et-phone-home.pages.dev/og-about.png");
  });

  it("builds an absolute page url from the pathname", () => {
    const meta = buildSocialMeta({ title: "T", description: "D", pathname: "/about", siteUrl: SITE });
    expect(meta.url).toBe("https://et-phone-home.pages.dev/about");
  });

  it("handles the root path", () => {
    const meta = buildSocialMeta({ title: "T", description: "D", pathname: "/", siteUrl: SITE });
    expect(meta.url).toBe("https://et-phone-home.pages.dev/");
  });

  it("is trailing-slash safe when siteUrl has no trailing slash", () => {
    const meta = buildSocialMeta({
      title: "T",
      description: "D",
      pathname: "/about",
      siteUrl: "https://et-phone-home.pages.dev",
    });
    expect(meta.url).toBe("https://et-phone-home.pages.dev/about");
    expect(meta.image).toBe("https://et-phone-home.pages.dev/og.png");
  });

  it("passes title/description through and exposes the card constants", () => {
    const meta = buildSocialMeta({ title: "My Title", description: "My desc", pathname: "/", siteUrl: SITE });
    expect(meta.title).toBe("My Title");
    expect(meta.description).toBe("My desc");
    expect(meta.imageWidth).toBe(2400);
    expect(meta.imageHeight).toBe(1260);
    expect(meta.siteName).toBe(SITE_NAME);
    expect(IMAGE_WIDTH).toBe(2400);
    expect(IMAGE_HEIGHT).toBe(1260);
  });

  it("derives image alt text from the brand name + description", () => {
    const meta = buildSocialMeta({
      title: "T",
      description: "Declassified UFO records.",
      pathname: "/",
      siteUrl: SITE,
    });
    expect(meta.imageAlt).toContain(SITE_NAME);
    expect(meta.imageAlt).toContain("Declassified UFO records.");
  });
});
