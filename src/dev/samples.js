// Sample links for local development. `npm run dev` adds these sites (from
// list-explorations.vercel.app, refreshed by scripts/fetch-sample-sites.mjs) to whatever the
// database holds, so the feed, rows and link pages have something to show. They live only in
// the browser: nothing is written to Supabase, and production builds never include them.
import sites from "./sites.json";

/** A fixed id per sample, shaped like the database's uuids so every /l/<id> route works. */
export const sampleId = (n) => "5eed5eed-0000-4000-8000-" + n.toString(16).padStart(12, "0");

/** Rows shaped like `links` (id, url, title, cover_url, created_at, shared_by), marked `sample`. */
export function sampleLinks() {
  return sites.map((site, n) => ({
    id: sampleId(n + 1),
    url: site.url,
    title: site.title,
    cover_url: site.cover,
    created_at: site.created_at,
    shared_by: null,
    sample: true,
  }));
}
