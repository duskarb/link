import test from "node:test";
import assert from "node:assert/strict";
import { mixFeed, seeded, keepOrder, FRESH_HEAD } from "./mix.js";

const links = Array.from({ length: 40 }, (_, i) => ({ id: "l" + String(i).padStart(2, "0") }));
const byId = new Map(links.map((l) => [l.id, l]));

const newest = (x) => Number(x.link.id.slice(1)) < FRESH_HEAD;

test("every link appears once, a newest share first and all the newest near the top", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const mix = mixFeed({ recent: links, random: seeded(seed) });
    assert.equal(mix.length, links.length);
    assert.equal(new Set(mix.map((x) => x.link.id)).size, links.length);
    assert.ok(newest(mix[0]));
    assert.equal(mix.slice(0, 20).filter(newest).length, FRESH_HEAD);
  }
});

test("the first screen differs from visit to visit", () => {
  const firsts = new Set();
  for (let seed = 1; seed <= 20; seed++) {
    firsts.add(mixFeed({ recent: links, random: seeded(seed) }).slice(0, 8).map((x) => x.link.id).join());
  }
  assert.equal(firsts.size, 20);
  const tops = new Set();
  for (let seed = 1; seed <= 20; seed++) tops.add(mixFeed({ recent: links, random: seeded(seed) })[0].link.id);
  assert.ok(tops.size > 1);
});

test("past the newest, the order is not a walk down time", () => {
  // With nothing talked about or saved, old shares once filled most slots in time order.
  const mix = mixFeed({ recent: links, random: seeded(5) }).filter((x) => !newest(x)).map((x) => Number(x.link.id.slice(1)));
  let inOrder = 0;
  for (let i = 1; i < mix.length; i++) if (mix[i] === mix[i - 1] + 1) inOrder++;
  assert.ok(inOrder < 5, "too many neighbours in time order: " + inOrder);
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
    alikeOf: (l) => [{ link: byId.get("l32"), why: "Like " + l.id }],
    random: seeded(3),
  });
  assert.equal(mix.find((x) => x.link.id === "l32").kind, "alike");
  assert.equal(mix.find((x) => x.link.id === "l30").kind, "talk");
  assert.equal(mix.find((x) => x.link.id === "l31").why, "Saved to “Night”");
  assert.equal(mix.filter((x) => x.kind === "fresh").every((x) => x.why === ""), true);
});

test("links outside the feed are never added, small archives still work", () => {
  const few = links.slice(0, 3);
  const mix = mixFeed({ recent: few, talk: [{ link: { id: "elsewhere" }, why: "x" }], random: seeded(4) });
  assert.deepEqual(mix.map((x) => x.link.id).sort(), ["l00", "l01", "l02"]);
  assert.deepEqual(mixFeed({ recent: [] }), []);
});

test("an alike work is one of the closest few, by chance", () => {
  const near = ["l20", "l21", "l22", "l23"].map((id) => ({ link: byId.get(id), why: "Like" }));
  const picked = new Set();
  for (let seed = 1; seed <= 30; seed++) {
    const mix = mixFeed({ recent: links, alikeOf: () => near, random: seeded(seed) });
    picked.add(mix.find((x) => x.kind === "alike").link.id);
  }
  assert.ok(picked.size > 1);
  assert.ok(!picked.has("l23"));
});

test("a visit keeps its order when the data underneath changes", () => {
  const before = mixFeed({ recent: links, random: seeded(7) });
  const added = { id: "new" };
  const recent = [added, ...links.filter((l) => l.id !== "l10")];
  const after = keepOrder(before, mixFeed({ recent, random: seeded(7) }), recent);
  assert.equal(after[0].link.id, "new");
  assert.deepEqual(after.slice(1).map((x) => x.link.id), before.map((x) => x.link.id).filter((id) => id !== "l10"));
});
