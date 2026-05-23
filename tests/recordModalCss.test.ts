import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// RecordModal injects its CSS as a raw <style>{`…`}</style> template that the
// browser parses directly (no build-time CSS linting catches a typo there). A
// single missing `}` once nested the ENTIRE mobile bottom-sheet @media block
// (plus the desktop modal body) inside `.new-chip` via CSS nesting, leaving the
// sheet title/sub/“swipe up” prompt rendering as unstyled 16px monospace. This
// guards that the braces in that style block stay balanced.
const src = readFileSync(
  resolve(process.cwd(), "src/components/RecordModal.tsx"),
  "utf8",
);

describe("RecordModal injected <style> CSS", () => {
  const match = src.match(/<style>\{`([\s\S]*?)`\}<\/style>/);

  it("has a <style>{`…`}</style> block", () => {
    expect(match).toBeTruthy();
  });

  it("has balanced braces (a missing } silently breaks the whole mobile sheet)", () => {
    const css = match![1];
    // `${SHEET_MAX_WIDTH}` interpolations contribute a balanced {…} pair each, so
    // a raw brace count is still a valid balance check for the CSS itself.
    const open = (css.match(/\{/g) || []).length;
    const close = (css.match(/\}/g) || []).length;
    expect(close).toBe(open);
  });
});
