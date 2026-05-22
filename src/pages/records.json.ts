// Serves the full record dataset as a static JSON file at /records.json.
//
// The globe + gallery-modal islands fetch this at runtime instead of having
// all ~222 records inlined into every page's HTML as island props. That keeps
// each page's HTML small — Cloudflare's edge returns a 500 when serving very
// large HTML documents (the homepage was ~500 KB with the dataset inlined),
// even though the same build serves fine locally. Moving the data into a plain
// application/json file (not HTML-processed at the edge) sidesteps that.
import records from "@/data/records.json";

export const prerender = true;

export function GET() {
  return new Response(JSON.stringify(records), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "public, max-age=300",
    },
  });
}
