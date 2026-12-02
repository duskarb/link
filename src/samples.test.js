import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { linkKey } from "./links.js";

const sites = JSON.parse(readFileSync(new URL("./dev/sites.json", import.meta.url)));
// Mirrors sampleId in dev/samples.js, which imports JSON the Vite way.
const sampleId = (n) => "5eed5eed-0000-4000-8000-" + n.toString(16).padStart(12, "0");

test("sample sites would pass the links table's checks", () => {
  const url = /^https?:\/\/[^/@\s]+\.[^/@\s]+([/?#][^\s]*)?$/;
  for (const site of sites) {
    assert.match(site.url, url, site.url);
    assert.ok(site.title.trim().length >= 1 && site.title.length <= 120, site.url);
    assert.ok(!Number.isNaN(Date.parse(site.created_at)), site.url);
  }
});

test("each sample is a different page", () => {
  const keys = sites.map((s) => linkKey(s.url));
  assert.equal(new Set(keys).size, keys.length);
});

test("sample ids match the link route", () => {
  for (const n of [1, sites.length]) assert.match(sampleId(n), /^[0-9a-f-]{36}$/);
});

// The community around the samples (src/dev/social.js).
import { sampleWorld, sampleInvites, sampleNotifications, sampleId as worldSampleId } from "./dev/social.js";
import { normalizeHandle } from "./profiles.js";
import { commentUrls } from "./links.js";

const now = Date.parse("2026-11-24T12:00:00Z");
const world = sampleWorld(sites, now);

test("the sample world is the same on every load", () => {
  assert.deepEqual(sampleWorld(sites, now), world);
  assert.equal(worldSampleId(1), sampleId(1));
});

test("sample members have handles the sign-up form would accept", () => {
  for (const p of world.profiles) assert.equal(normalizeHandle(p.handle), p.handle);
  assert.equal(new Set(world.profiles.map((p) => p.user_id)).size, world.profiles.length);
});

test("every share, comment and collection points at a sample link and member", () => {
  const links = new Set(world.links.map((l) => l.id));
  const people = new Set(world.profiles.map((p) => p.user_id));
  for (const l of world.links) assert.ok(people.has(l.shared_by));
  for (const s of world.shares) assert.ok(links.has(s.link_id) && people.has(s.user_id));
  for (const c of world.comments) assert.ok(links.has(c.link_id) && people.has(c.author_id));
  for (const c of world.collections) {
    assert.ok(people.has(c.owner_id));
    for (const i of c.collection_items) assert.ok(links.has(i.link_id));
  }
});

test("the sample world has something on every page", () => {
  const reshared = new Set(world.shares.map((s) => s.link_id)).size < world.shares.length;
  assert.ok(reshared, "some links are shared twice");
  assert.ok(world.shares.some((s) => now - Date.parse(s.shared_at) < 2 * 864e5), "something shared this week");
  assert.ok(world.links.some((l) => now - Date.parse(l.created_at) > 300 * 864e5), "something from last year");
  assert.ok(world.comments.length > 30);
  assert.ok(world.collections.length >= 8);
  assert.ok(world.comments.some((c) => c.comment_links.length), "a comment mentions another sample");
});

test("comments and shares happen in order, and never in the future", () => {
  const first = new Map(world.links.map((l) => [l.id, Date.parse(l.created_at)]));
  for (const c of world.comments) {
    assert.ok(Date.parse(c.created_at) >= first.get(c.link_id));
    assert.ok(Date.parse(c.created_at) <= now);
  }
  for (const s of world.shares) assert.ok(Date.parse(s.shared_at) <= now);
});

test("a mention in a sample comment is one the page would link", () => {
  for (const c of world.comments) for (const ref of c.comment_links) {
    assert.equal(commentUrls(c.body)[ref.literal], ref.target.url);
    assert.equal(c.body.slice(ref.start_at, ref.start_at + ref.literal.length), ref.literal);
  }
});

test("sample members with three shares have an invitation link", () => {
  for (const p of world.profiles) {
    const mine = sampleInvites(world, p.user_id);
    assert.equal(mine.codes.length > 0, mine.shared >= 3);
  }
});

test("sample likes come from people who did not share the link, and tell its sharers", () => {
  assert.ok(world.likes.length > 10);
  for (const k of world.likes) {
    const sharers = world.shares.filter((s) => s.link_id === k.link_id).map((s) => s.user_id);
    assert.ok(!sharers.includes(k.user_id), "nobody likes their own share");
    assert.ok(Date.parse(k.created_at) <= now);
  }
  const liked = world.likes[0];
  const sharer = world.shares.find((s) => s.link_id === liked.link_id).user_id;
  const notices = sampleNotifications(world, sharer);
  assert.ok(notices.some((n) => n.kind === "like" && n.link_id === liked.link_id));
  // A like never reaches someone who did not share the link.
  const stranger = world.profiles.find((p) => !world.shares.some((s) => s.link_id === liked.link_id && s.user_id === p.user_id));
  assert.ok(!sampleNotifications(world, stranger.user_id).some((n) => n.kind === "like" && n.link_id === liked.link_id));
});
