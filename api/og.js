// /api/og?kind=link|story|collection|profile&id=<id or handle>: the picture a messenger,
// a social card or a story shows for something sent on from Lakuna. Drawn on request from
// the templates in _og/cards.js and cached at the edge for a day.
import { ImageResponse } from "@vercel/og";
import { readFile } from "node:fs/promises";
import { collectionCard, glyphs, linkCard, profileCard, storyCard } from "./_og/cards.js";
import { readCollection, readLink, readProfile } from "./_og/data.js";

const IMAGE_BYTES = 4_000_000;
const SIZES = { link: [1200, 630], collection: [1200, 630], profile: [1200, 630], story: [1080, 1920] };

let grotesk;
const groteskFont = () =>
  (grotesk ??= readFile(new URL("./_og/grotesk-400.ttf", import.meta.url)));

/** Noto Sans KR, cut down by Google Fonts to only the characters this card draws. */
export async function sansFont(text) {
  const css = await fetch("https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400&text=" +
    encodeURIComponent(text), { signal: AbortSignal.timeout(3000) }).then((r) => r.text());
  const src = css.match(/src: url\((.+?)\) format\('(opentype|truetype)'\)/)?.[1];
  if (!src) throw Error("no font");
  return fetch(src, { signal: AbortSignal.timeout(3000) }).then((r) => r.arrayBuffer());
}

/** A picture as a data URL, when it is a PNG or JPEG small enough to draw; otherwise null. */
export async function pictureData(url) {
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3500), headers: { accept: "image/png,image/jpeg" } });
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > IMAGE_BYTES) return null;
    const png = bytes[0] === 0x89 && bytes[1] === 0x50;
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
    if (!png && !jpeg) return null;
    return "data:image/" + (png ? "png" : "jpeg") + ";base64," + Buffer.from(bytes).toString("base64");
  } catch {
    return null;
  }
}

const shot = (url) => "https://s0.wp.com/mshots/v1/" + encodeURIComponent(url) + "?w=1200&h=900";

// A work's own picture, or failing that a screenshot of its page.
const withShot = async (w) => (await pictureData(w.image)) || (w.url ? await pictureData(shot(w.url)) : null);

export async function cardFor(kind, id, origin) {
  if (kind === "link" || kind === "story") {
    const link = await readLink(id, origin);
    if (!link) return null;
    link.image = await withShot(link);
    return kind === "story" ? storyCard(link) : linkCard(link);
  }
  if (kind === "collection") {
    const c = await readCollection(id, origin);
    if (!c) return null;
    const works = c.works.slice(0, 4);
    await Promise.all(works.map(async (w) => { w.image = await withShot(w); }));
    return collectionCard({ ...c, works });
  }
  if (kind === "profile") {
    const p = await readProfile(id, origin);
    if (!p) return null;
    const works = p.works.slice(0, 3);
    await Promise.all(works.map(async (w) => { w.image = await withShot(w); }));
    return profileCard({ ...p, works });
  }
  return null;
}

export async function GET(request) {
  const url = new URL(request.url);
  const kind = url.searchParams.get("kind") || "link";
  const id = (url.searchParams.get("id") || "").toLowerCase();
  const size = SIZES[kind];
  let card = null;
  try {
    if (size) card = await cardFor(kind, id, url.origin);
  } catch {
    card = null;
  }
  // Anything unknown, or a database that cannot be reached, gets the site's own card.
  if (!card) return Response.redirect(url.origin + "/og.png", 302);
  const fonts = [{ name: "Grotesk", data: await groteskFont(), weight: 400, style: "normal" }];
  try {
    fonts.push({ name: "Sans", data: await sansFont(glyphs(card) + "[]·…"), weight: 400, style: "normal" });
  } catch {
    // Without Korean glyphs the card still draws its Latin text.
  }
  return new ImageResponse(card, {
    width: size[0],
    height: size[1],
    fonts,
    headers: { "cache-control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800" },
  });
}
