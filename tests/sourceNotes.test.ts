import { describe, it, expect } from "vitest";
import sourceNotes from "../data/source-notes.json";
import records from "@/data/records.json";

// Entries whose key starts with "_" (e.g. "_comment") are metadata, not notes.
const noteEntries = Object.entries(sourceNotes).filter(([k]) => !k.startsWith("_"));

describe("data/source-notes.json", () => {
  it("every note key resolves to a real record id", () => {
    for (const [id] of noteEntries) {
      expect(records.find((r: any) => r.id === id), `unknown record id: ${id}`).toBeTruthy();
    }
  });

  it("every note is a non-empty string", () => {
    for (const [id, note] of noteEntries) {
      expect(typeof note === "string" && (note as string).trim().length > 0, `empty note: ${id}`).toBe(true);
    }
  });
});

describe("built records.json", () => {
  it("attaches each curated source note to its record", () => {
    for (const [id, note] of noteEntries) {
      const rec = records.find((r: any) => r.id === id) as any;
      expect(rec.sourceNote, `sourceNote not attached to ${id}`).toBe(note);
    }
  });

  it("leaves sourceNote null for records with no curated note", () => {
    const noted = new Set(noteEntries.map(([id]) => id));
    const sample = (records as any[]).find((r) => !noted.has(r.id));
    expect(sample.sourceNote).toBeNull();
  });
});
