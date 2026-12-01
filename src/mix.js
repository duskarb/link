// Home's mix: the feed most people see first. The newest shares stay near the top, and between
// them come works that are not new: one alike to the work just before it, one from the archive
// by chance, one someone is talking about, one someone just saved to a collection.
// The rules are the same for everyone and use only time, likeness and chance. Nothing is ranked
// by views, likes, counts or who is looking (docs/ia.md). Every link appears exactly once, so
// scrolling far enough still shows the whole archive.
//
// Chance decides the order inside each source, so every visit opens on a different mix: the
// newest few come in a new order, the talk and the saves are drawn from the latest few rather
// than read off the top, an alike work is one of the closest few, and once the newest shares are
// placed the rest is never a walk down the time order but a draw from the whole archive.

// The order of the slots, repeated. A fresh share opens the feed.
export const PATTERN = ["fresh", "archive", "alike", "fresh", "talk", "archive", "kept", "fresh", "alike", "archive", "talk", "fresh", "kept", "archive", "alike"];
// The sources a slot can fall back to when its own has run dry; tried in a new order each time.
const FALLBACK = ["archive", "talk", "kept", "alike"];
// The newest shares are the fresh row; the archive draws from what comes after them.
export const FRESH_HEAD = 6;
// Talk and saves are drawn from this many of the latest, so one busy evening does not fix the order.
export const LATELY = 8;
// An alike work is one of this many closest to the work before it.
const ALIKE_PICK = 3;

/** A small seeded random generator (mulberry32), so one visit keeps one order. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A new seed for a new visit. */
export const newSeed = () => Math.floor(Math.random() * 2 ** 32);

export function shuffle(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// The latest few in a new order, then the rest as they were.
const lately = (list, random) => [...shuffle(list.slice(0, LATELY), random), ...list.slice(LATELY)];

/**
 * Build the mix.
 * - recent: links, latest share first.
 * - talk: [{ link, why }] by latest comment, newest first.
 * - kept: [{ link, why }] by latest time saved to a collection, newest first.
 * - alikeOf(link, random): [{ link, why }] most alike first.
 * - random: a function returning [0, 1).
 * Returns [{ link, kind, why }], each link once; `why` is "" for fresh shares.
 */
export function mixFeed({ recent, talk = [], kept = [], alikeOf = () => [], random = Math.random }) {
  const used = new Set(), out = [], here = new Set(recent.map((l) => l.id));
  const usable = (item) => item?.link && here.has(item.link.id) && !used.has(item.link.id);
  const fresh = shuffle(recent.slice(0, FRESH_HEAD), random).map((link) => ({ link, why: "" }));
  const archive = shuffle(recent.slice(FRESH_HEAD), random).map((link) => ({ link, why: "From the archive" }));
  const queues = { fresh, archive, talk: lately(talk, random), kept: lately(kept, random) };
  const nextFrom = (queue) => {
    while (queue.length) {
      const item = queue.shift();
      if (usable(item)) return item;
    }
    return null;
  };
  const take = (kind) => {
    if (kind === "alike") {
      const prev = out.at(-1)?.link;
      if (!prev) return null;
      const near = [];
      for (const item of alikeOf(prev, random)) {
        if (usable(item) && !near.some((x) => x.link.id === item.link.id)) near.push(item);
        if (near.length === ALIKE_PICK) break;
      }
      return near.length ? near[Math.floor(random() * near.length)] : null;
    }
    return nextFrom(queues[kind]);
  };
  let slot = 0;
  while (used.size < recent.length) {
    const want = PATTERN[slot++ % PATTERN.length];
    let kind = want, item = take(want);
    for (const other of shuffle(FALLBACK, random)) {
      if (item) break;
      kind = other;
      item = take(other);
    }
    // Whatever is left of the newest few, last of all.
    if (!item) item = take((kind = "fresh"));
    if (!item) break;
    used.add(item.link.id);
    out.push({ link: item.link, kind, why: kind === "fresh" ? "" : item.why });
  }
  return out;
}

/**
 * Keep a visit's order when the archive changes under it (a reload of the data, a new share):
 * links already placed keep their place, a newly shared one among the newest goes to the top,
 * any other new one goes to the end, and links that are gone drop out.
 */
export function keepOrder(previous, next, recent) {
  const was = new Map(previous.map((x) => [x.link.id, x]));
  const fresh = new Set(recent.slice(0, FRESH_HEAD).map((l) => l.id));
  const byId = new Map(next.map((x) => [x.link.id, x]));
  const kept = previous.filter((x) => byId.has(x.link.id)).map((x) => ({ ...byId.get(x.link.id), kind: x.kind, why: x.why }));
  const added = next.filter((x) => !was.has(x.link.id));
  return [
    ...added.filter((x) => fresh.has(x.link.id)).map((x) => ({ ...x, kind: "fresh", why: "" })),
    ...kept,
    ...added.filter((x) => !fresh.has(x.link.id)),
  ];
}
