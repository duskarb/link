// Home's mix: the feed most people see first. Newest shares keep their place at the top, and
// between them come works that are not new: one alike to the work just before it, one from the
// archive by chance, one someone is talking about, one someone just saved to a collection.
// The rules are the same for everyone and use only time, likeness and chance. Nothing is ranked
// by views, likes, counts or who is looking (docs/ia.md). Every link appears exactly once, so
// scrolling far enough still shows the whole archive.

// The order of the slots, repeated. Fresh shares hold the first two places.
export const PATTERN = ["fresh", "fresh", "alike", "archive", "talk", "fresh", "alike", "kept", "archive", "fresh", "alike", "talk", "archive", "kept"];
// When a slot's source has run dry, the next one in this order fills it.
const FALLBACK = ["fresh", "archive", "alike", "talk", "kept"];
// The newest shares are the fresh row; the archive draws from what comes after them.
export const FRESH_HEAD = 6;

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

export function shuffle(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Build the mix.
 * - recent: links, latest share first.
 * - talk: [{ link, why }] by latest comment, newest first.
 * - kept: [{ link, why }] by latest time saved to a collection, newest first.
 * - alikeOf(link): [{ link, why }] most alike first.
 * - random: a function returning [0, 1).
 * Returns [{ link, kind, why }], each link once; `why` is "" for fresh shares.
 */
export function mixFeed({ recent, talk = [], kept = [], alikeOf = () => [], random = Math.random }) {
  const used = new Set(), out = [], here = new Set(recent.map((l) => l.id));
  const fresh = recent.slice(0, FRESH_HEAD).map((link) => ({ link, why: "" }));
  const later = recent.slice(FRESH_HEAD).map((link) => ({ link, why: "" }));
  const archive = shuffle(later, random).map((x) => ({ ...x, why: "From the archive" }));
  const queues = { fresh, talk: [...talk], kept: [...kept], archive };
  const nextFrom = (queue) => {
    while (queue.length) {
      const item = queue.shift();
      if (item?.link && here.has(item.link.id) && !used.has(item.link.id)) return item;
    }
    return null;
  };
  // After the newest few, fresh slots keep walking down the time order while the archive
  // draws from the same older links by chance, so the two meet somewhere in the middle.
  queues.fresh.push(...later);
  const take = (kind) => {
    if (kind === "alike") {
      const prev = out.at(-1)?.link;
      if (!prev) return null;
      return nextFrom(alikeOf(prev));
    }
    return nextFrom(queues[kind]);
  };
  let slot = 0;
  while (used.size < recent.length) {
    const want = PATTERN[slot++ % PATTERN.length];
    let kind = want, item = take(want);
    for (const other of FALLBACK) {
      if (item) break;
      kind = other;
      item = take(other);
    }
    if (!item) break;
    used.add(item.link.id);
    out.push({ link: item.link, kind, why: kind === "fresh" ? "" : item.why });
  }
  return out;
}
