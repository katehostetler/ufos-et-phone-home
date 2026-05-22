import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import RecordModal from "@/components/RecordModal";
import type { Record } from "@/types/record";

// A minimal document record with no asset, so the modal renders the simple
// "No preview available" hero (no <video>, iframe, or network).
function makeRecord(overrides: Partial<Record> = {}): Record {
  return {
    id: "rec-1",
    title: "DOW-UAP-PR45, Unresolved UAP Report, Middle East, 2020",
    mediaType: "pdf",
    agency: "Department of War",
    date: null,
    year: null,
    isoDate: null,
    location: { name: "Southern United States", lat: 32, lng: -90, regional: true, space: false },
    hasLocation: true,
    blurb: "A short report blurb.",
    assetUrl: null,
    thumbnailUrl: null,
    dvidsVideoId: null,
    videoTitle: null,
    videoMp4Url: null,
    redaction: "TRUE",
    sourceNote: null,
    sourcePage: "https://www.war.gov/UFO/",
    ...overrides,
  };
}

describe("RecordModal source note", () => {
  it("renders the source note when the record has one", () => {
    const note =
      "war.gov files this report under the title “Middle East,” but its incident-location field places it in the Southern United States — where this pin sits.";
    render(<RecordModal records={[makeRecord({ sourceNote: note })]} onClose={vi.fn()} />);
    expect(screen.getByTestId("source-note")).toHaveTextContent(note);
  });

  it("renders no source note when the record has none", () => {
    render(<RecordModal records={[makeRecord({ sourceNote: null })]} onClose={vi.fn()} />);
    expect(screen.queryByTestId("source-note")).toBeNull();
  });
});
