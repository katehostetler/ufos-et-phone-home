export type MediaType = "vid" | "img" | "pdf";

export interface RecordLocation {
  name: string;
  lat: number;
  lng: number;
  regional: boolean;
  space: boolean;
}

export interface Record {
  id: string;
  title: string;
  mediaType: MediaType;
  agency: string;
  date: string | null;
  year: number | null;
  isoDate: string | null;
  location: RecordLocation | null;
  hasLocation: boolean;
  blurb: string;
  assetUrl: string | null;
  thumbnailUrl: string | null;
  dvidsVideoId: string | null;
  videoTitle: string | null;
  videoMp4Url: string | null;
  redaction: string | null;
  sourcePage: string;
  /** 1-based release ordinal (1 = the original 8 May 2026 drop, 2 = the second drop). */
  release: number;
  /** Raw "Release Date" string from the war.gov CSV, or null if absent. */
  releaseDate: string | null;
}
