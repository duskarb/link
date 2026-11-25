import test from "node:test";
import assert from "node:assert/strict";
import { entries, sitemapXml } from "../api/sitemap.js";
import { linkPage } from "../api/l.js";

const id = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const origin = "https://lakuna.app";

test("the sitemap lists public pages, newest first, and leaves thin ones out", () => {
  const list = entries({
    links: [
      { id: id(1), created_at: "2026-11-01T00:00:00Z", shared_by: "u1" },
      { id: id(2), created_at: "2026-11-02T00:00:00Z", shared_by: "u1" },
    ],
    shares: [{ link_id: id(1), user_id: "u2", shared_at: "2026-11-20T00:00:00Z" }],
    collections: [{ id: id(10), owner_id: "u3" }, { id: id(11), owner_id: "u4" }],
    items: [{ collection_id: id(10), link_id: id(2), added_at: "2026-11-10T00:00:00Z" }],
    profiles: [
      { user_id: "u1", handle: "mina_k" }, { user_id: "u2", handle: "kdm" },
      { user_id: "u3", handle: "keeper" }, { user_id: "u4", handle: "empty" }, { user_id: "u5", handle: "quiet" },
    ],
  }, origin);
  const locs = list.map((e) => e.loc);
  assert.deepEqual(locs, [
    origin + "/", origin + "/see/recent", origin + "/manifesto",
    origin + "/l/" + id(1), origin + "/l/" + id(2),
    origin + "/c/" + id(10),
    origin + "/@kdm", origin + "/@keeper", origin + "/@mina_k",
  ]);
  assert.equal(list[0].lastmod, "2026-11-20T00:00:00Z");
  assert.ok(!locs.some((l) => /settings|activity|share$|login|signup|invite/.test(l)));
});

test("without the database the fixed pages are still listed, as valid XML", () => {
  const xml = sitemapXml(entries({}, origin));
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/);
  assert.equal((xml.match(/<url>/g) || []).length, 3);
  assert.match(sitemapXml([{ loc: origin + "/a&b", lastmod: "2026-11-02T03:04:05.678+00:00" }]),
    /<loc>https:\/\/lakuna.app\/a&amp;b<\/loc><lastmod>2026-11-02T03:04:05Z<\/lastmod>/);
});

test("a search engine's crawler stays on a link's own address instead of being sent home", () => {
  const link = { id: id(1), url: "https://example.org", host: "example.org", title: "Tide", madeBy: null, sharedBy: ["kdm"] };
  const crawler = linkPage(link, origin, { stay: true });
  assert.doesNotMatch(crawler, /http-equiv="refresh"|location.replace/);
  assert.match(crawler, /<link rel="canonical" href="https:\/\/lakuna.app\/l\/00000000-0000-4000-8000-000000000001" \/>/);
  assert.match(crawler, /<h1>Tide<\/h1>/);
  assert.match(linkPage(link, origin), /http-equiv="refresh"/);
});
