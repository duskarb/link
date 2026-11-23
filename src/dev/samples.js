// Sample data for local development. `npm run dev` adds these sites (from
// list-explorations.vercel.app, refreshed by scripts/fetch-sample-sites.mjs) to whatever the
// database holds, with a made-up community around them (src/dev/social.js): members, shares
// and re-shares, conversations and collections. They live only in the browser: nothing is
// written to Supabase, and production builds never include them.
import sites from "./sites.json";
import { sampleWorld } from "./social.js";

export { sampleId } from "./social.js";

/** Built once per page load; times are laid out back from now. */
export const world = sampleWorld(sites);

/** Rows shaped like `links` (id, url, title, cover_url, created_at, shared_by), marked `sample`. */
export function sampleLinks() {
  return world.links;
}
