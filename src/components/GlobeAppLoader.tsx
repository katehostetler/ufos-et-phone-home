import { useEffect, useState } from "react";
import GlobeApp from "./GlobeApp";
import type { Record } from "@/types/record";

/**
 * Fetches the record dataset at runtime (/records.json) and renders GlobeApp,
 * instead of inlining all ~222 records into the homepage HTML as island props.
 *
 * Why: with the dataset inlined the homepage HTML was ~500 KB, and Cloudflare's
 * edge 500s on HTML that large (smaller pages and local builds serve fine).
 * Fetching keeps the page HTML tiny. GlobeApp itself is unchanged.
 */
export default function GlobeAppLoader() {
  const [records, setRecords] = useState<Record[] | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/records.json")
      .then((r) => r.json())
      .then((data: Record[]) => alive && setRecords(data))
      .catch(() => alive && setRecords([]));
    return () => {
      alive = false;
    };
  }, []);

  if (!records) return null;
  return <GlobeApp records={records} />;
}
