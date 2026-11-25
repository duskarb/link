// /sitemap.xml (rewritten here by vercel.json): every public address a search engine may
// list, read from the public tables with the publishable key, as any visitor reads them.
// Links (/l/<id>) carry the time of their latest share, collections (/c/<id>) the time a
// work was last added, and profiles (/@handle) the latest of the two by that member.
// A collection with nothing in it and a profile that has shared and kept nothing are left
// out: they are thin pages. Settings, activity, sharing, sign-in and invitations never
// appear (robots.txt keeps crawlers out of the first three). One file holds at most 50,000
// addresses, the protocol's limit; a sitemap index can split it if the archive ever grows past it.
import { HANDLE, UUID } from "./_og/data.js";

export const LIMIT = 50000;
const PAGE = 1000; // Supabase answers at most this many rows per request.

const escape = (text) => String(text).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);

/** The later of two ISO times; either may be missing. */
const later = (a, b) => (!a ? b : !b ? a : a > b ? a : b);

/** Every row of a public table, a page at a time, up to the sitemap's limit. */
async function readAll(path, env = process.env) {
  const rows = [];
  for (let offset = 0; rows.length < LIMIT; offset += PAGE) {
    const res = await fetch(env.VITE_SUPABASE_URL + "/rest/v1/" + path + "&limit=" + PAGE + "&offset=" + offset, {
      headers: { apikey: env.VITE_SUPABASE_PUBLISHABLE_KEY },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw Error("rest " + res.status);
    const page = await res.json();
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return rows;
}

/**
 * The entries of the sitemap from the public rows: the fixed pages, then links, collections
 * and profiles, newest first within each. `shares` may be empty before the shares table
 * exists; then the first sharer on the link itself counts.
 */
export function entries({ links = [], shares = [], collections = [], items = [], profiles = [] }, origin) {
  const linkTime = new Map();
  const userTime = new Map();
  const linkIds = new Set();
  for (const l of links) {
    if (!UUID.test(l.id || "")) continue;
    linkIds.add(l.id);
    linkTime.set(l.id, l.created_at);
    if (l.shared_by) userTime.set(l.shared_by, later(userTime.get(l.shared_by), l.created_at));
  }
  for (const s of shares) {
    if (!linkIds.has(s.link_id)) continue;
    linkTime.set(s.link_id, later(linkTime.get(s.link_id), s.shared_at));
    userTime.set(s.user_id, later(userTime.get(s.user_id), s.shared_at));
  }

  const collectionTime = new Map();
  for (const i of items) {
    if (!linkIds.has(i.link_id)) continue;
    collectionTime.set(i.collection_id, later(collectionTime.get(i.collection_id), i.added_at));
  }
  const kept = [];
  for (const c of collections) {
    const at = collectionTime.get(c.id);
    if (!at || !UUID.test(c.id || "")) continue;
    kept.push([c.id, at]);
    userTime.set(c.owner_id, later(userTime.get(c.owner_id), at));
  }

  const byTime = (a, b) => String(b[1]).localeCompare(String(a[1]));
  const newest = [...linkTime.values(), ...collectionTime.values()].sort().at(-1);
  return [
    { loc: origin + "/", lastmod: newest },
    { loc: origin + "/see/recent", lastmod: newest },
    { loc: origin + "/manifesto" },
    ...[...linkTime].sort(byTime).map(([id, at]) => ({ loc: origin + "/l/" + id, lastmod: at })),
    ...kept.sort(byTime).map(([id, at]) => ({ loc: origin + "/c/" + id, lastmod: at })),
    ...profiles
      .filter((p) => HANDLE.test(p.handle || "") && userTime.has(p.user_id))
      .map((p) => [p.handle, userTime.get(p.user_id)])
      .sort(byTime)
      .map(([handle, at]) => ({ loc: origin + "/@" + handle, lastmod: at })),
  ].slice(0, LIMIT);
}

/** The XML a search engine reads. Times are written as the date and time in UTC. */
export function sitemapXml(list) {
  const url = ({ loc, lastmod }) => {
    const time = lastmod && !Number.isNaN(Date.parse(lastmod)) ? new Date(lastmod).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
    return "<url><loc>" + escape(loc) + "</loc>" + (time ? "<lastmod>" + time + "</lastmod>" : "") + "</url>";
  };
  return '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + list.map(url).join("\n") + "\n</urlset>\n";
}

export async function GET(request) {
  const origin = new URL(request.url).origin;
  let data = {};
  try {
    const [links, shares, collections, items, profiles] = await Promise.all([
      readAll("links?select=id,created_at,shared_by&order=created_at.desc")
        .catch(() => readAll("links?select=id,created_at&order=created_at.desc")),
      readAll("link_shares?select=link_id,user_id,shared_at&order=shared_at.desc").catch(() => []),
      readAll("collections?select=id,owner_id&order=created_at.desc").catch(() => []),
      readAll("collection_items?select=collection_id,link_id,added_at&order=added_at.desc").catch(() => []),
      readAll("profiles?select=user_id,handle&order=created_at.desc").catch(() => []),
    ]);
    data = { links, shares, collections, items, profiles };
  } catch {
    // Without the database the fixed pages are still listed.
  }
  return new Response(sitemapXml(entries(data, origin)), {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      "cache-control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
