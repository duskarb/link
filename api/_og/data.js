// Reads what a shared card shows — a link, a collection or a profile — from the public
// tables, with the publishable key, the same way any visitor reads them.
import archive from "../../src/archive.json" with { type: "json" };

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const HANDLE = /^[a-z0-9][a-z0-9_]{1,22}[a-z0-9]$/;

const byUrl = new Map(archive.map((a) => [a.url, a]));

export const displayName = (p) => (p ? p.name?.trim() || "@" + p.handle : "");
export const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

async function rest(path) {
  const res = await fetch(process.env.VITE_SUPABASE_URL + "/rest/v1/" + path, {
    headers: { apikey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY },
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) throw Error("rest " + res.status);
  return res.json();
}

async function profilesFor(ids) {
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return new Map();
  const rows = await rest("profiles?select=user_id,handle,name&user_id=in.(" + list.join(",") + ")");
  return new Map(rows.map((r) => [r.user_id, r]));
}

/** The picture a card shows for a link: its own cover, or the archive's copy, as an absolute URL. */
export function coverOf(link, origin) {
  const cover = link.cover_url || byUrl.get(link.url)?.cover;
  if (!cover) return null;
  return cover.startsWith("/") ? origin + cover : cover;
}

/** Who made a link, when the archive knows. Sharing never makes someone its maker. */
export function makerOf(link) {
  const name = byUrl.get(link.url)?.name;
  return name ? name + " · Soft Coding Club" : null;
}

export async function readLink(id, origin) {
  if (!UUID.test(id || "")) return null;
  const [link] = await rest("links?select=id,url,title,cover_url,shared_by&id=eq." + id);
  if (!link) return null;
  let sharers = [];
  try {
    sharers = (await rest("link_shares?select=user_id&order=shared_at&link_id=eq." + id)).map((s) => s.user_id);
  } catch {
    // Before the shares table exists, the first sharer is on the link itself.
  }
  if (!sharers.length && link.shared_by) sharers = [link.shared_by];
  const people = await profilesFor(sharers).catch(() => new Map());
  return {
    id: link.id,
    url: link.url,
    title: link.title,
    host: hostOf(link.url),
    image: coverOf(link, origin),
    madeBy: makerOf(link),
    sharedBy: sharers.map((s) => displayName(people.get(s))).filter(Boolean),
  };
}

export async function readCollection(id, origin) {
  if (!UUID.test(id || "")) return null;
  // The keeper's order (collection_items.position, 20261125120000_collection_order.sql), with
  // works never placed after, in the order added; before that migration, the order added.
  const read = (position) => rest("collections?select=id,owner_id,title,description,collection_items(added_at" +
    (position ? ",position" : "") + ",links(id,url,title,cover_url))&id=eq." + id);
  const [c] = await read(true).catch(() => read(false));
  if (!c) return null;
  const owner = (await profilesFor([c.owner_id]).catch(() => new Map())).get(c.owner_id);
  const placed = (i) => (Number.isInteger(i.position) ? i.position : Infinity);
  const items = (c.collection_items || []).filter((i) => i.links)
    .sort((a, b) => placed(a) - placed(b) || a.added_at.localeCompare(b.added_at));
  return {
    id: c.id,
    title: c.title,
    description: c.description,
    owner: displayName(owner),
    works: items.map((i) => ({ title: i.links.title, url: i.links.url, host: hostOf(i.links.url), image: coverOf(i.links, origin) })),
  };
}

export async function readProfile(handle, origin) {
  if (!HANDLE.test(handle || "")) return null;
  const [p] = await rest("profiles?select=user_id,handle,name,bio&handle=eq." + handle);
  if (!p) return null;
  let links = [];
  try {
    const shares = await rest("link_shares?select=links(id,url,title,cover_url)&order=shared_at.desc&limit=12&user_id=eq." + p.user_id);
    links = shares.map((s) => s.links).filter(Boolean);
  } catch {
    links = await rest("links?select=id,url,title,cover_url&order=created_at.desc&limit=12&shared_by=eq." + p.user_id).catch(() => []);
  }
  return {
    handle: p.handle,
    name: p.name?.trim() || "",
    bio: p.bio || "",
    works: links.map((l) => ({ title: l.title, url: l.url, host: hostOf(l.url), image: coverOf(l, origin) }))
      .sort((a, b) => Number(!!b.image) - Number(!!a.image)),
  };
}
