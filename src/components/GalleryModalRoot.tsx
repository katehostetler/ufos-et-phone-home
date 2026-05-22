import { useEffect, useState } from "react";
import RecordModal from "./RecordModal";
import type { Record } from "@/types/record";

/**
 * Mounted on every gallery page (videos / photos / files / no-location).
 * Listens for `record-modal-open` window events (dispatched by RecordCard
 * clicks) and renders the shared RecordModal in-place — so users never get
 * bounced out to war.gov / DVIDS just to view a record.
 *
 * Records are fetched at runtime (/records.json) rather than inlined as island
 * props — inlining all ~222 records made every page's HTML large enough that
 * Cloudflare's edge 500s on it. Only one record is ever shown at a time.
 */
export default function GalleryModalRoot() {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [records, setRecords] = useState<Record[]>([]);

  useEffect(() => {
    let alive = true;
    fetch("/records.json")
      .then((r) => r.json())
      .then((data: Record[]) => alive && setRecords(data))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const ce = e as CustomEvent<string>;
      setActiveId(ce.detail);
    };
    window.addEventListener("record-modal-open", onOpen);
    return () => window.removeEventListener("record-modal-open", onOpen);
  }, []);

  if (!activeId) return null;
  const rec = records.find((r) => r.id === activeId);
  if (!rec) return null;

  return <RecordModal records={[rec]} onClose={() => setActiveId(null)} closeLabel="BACK TO GALLERY" />;
}
