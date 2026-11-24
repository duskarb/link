import test from "node:test";
import assert from "node:assert/strict";
import { mixFeed, seeded, FRESH_HEAD } from "./mix.js";

const links = Array.from({ length: 40 }, (_, i) => ({ id: "l" + String(i).padStart(2, "0") }));
const byId = new Map(links.map((l) => [l.id, l]));

test("every link appears once, the newest two first", () => {
  const mix = mixFeed({ recent: links, random: seeded(1) });
  assert.equal(mix.length, links.length);
  assert.equal(new Set(mix.map((x) => x.link.id)).size, links.length);
  assert.deepEqual(mix.slice(0, 2).map((x) => x.link.id), ["l00", "l01"]);
});

test("older works come in from the archive, differently for another visit", () => {
  const a = mixFeed({ recent: links, random: seeded(1) }).map((x) => x.link.id);
  const b = mixFeed({ recent: links, random: seeded(2) }).map((x) => x.link.id);
  const again = mixFeed({ recent: links, random: seeded(1) }).map((x) => x.link.id);
  assert.deepEqual(a, again);
  assert.notDeepEqual(a, b);
  const first = mixFeed({ recent: links, random: seeded(1) }).slice(0, 10);
  assert.ok(first.some((x) => x.kind === "archive" && Number(x.link.id.slice(1)) >= FRESH_HEAD));
});

test("talk, saves and alike works take their slots with their reasons", () => {
  const mix = mixFeed({
    recent: links,
    talk: [{ link: byId.get("l30"), why: "Comment 1h ago" }],
    kept: [{ link: byId.get("l31"), why: "Saved to “Night”" }],
    alikeOf: (l) => l.id === "l01" ? [{ link: byId.get("l00"), why: "taken" }, { link: byId.get("l32"), why: "Like l01" }] : [],
    random: seeded(3),
  });
  assert.deepEqual(mix[2], { link: byId.get("l32"), kind: "alike", why: "Like l01" });
  assert.equal(mix.find((x) => x.link.id === "l30").kind, "talk");
  assert.equal(mix.find((x) => x.link.id === "l31").why, "Saved to “Night”");
  assert.equal(mix.filter((x) => x.kind === "fresh").every((x) => x.why === ""), true);
});

test("links outside the feed are never added, small archives still work", () => {
  const few = links.slice(0, 3);
  const mix = mixFeed({ recent: few, talk: [{ link: { id: "elsewhere" }, why: "x" }], random: seeded(4) });
  assert.deepEqual(mix.map((x) => x.link.id), ["l00", "l01", "l02"]);
  assert.deepEqual(mixFeed({ recent: [] }), []);
});
