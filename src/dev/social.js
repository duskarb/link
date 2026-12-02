// A small, made-up community around the sample sites, so local development has people,
// re-shares, conversations and collections to show, not just links. Everything is derived
// from the site list with a fixed seed: the same list gives the same world on every load,
// except that times are laid out back from `now` so "just shared" stays just shared.
// Nothing here is written anywhere; src/dev/fake-rest.js serves it beside the database's rows.
import { commentUrls } from "../links.js";

const DAY = 864e5;

/** Ids shaped like the database's uuids, in ranges of their own so they never collide. */
const uuid = (range, n) => "5eed5eed-" + range + "-4000-8000-" + n.toString(16).padStart(12, "0");
export const sampleId = (n) => uuid("0000", n);
export const memberId = (n) => uuid("1000", n);
const commentId = (n) => uuid("2000", n);
export const collectionId = (n) => uuid("3000", n);

/** The people. `likes` are the list's kinds and tags they tend to share and keep. */
export const MEMBERS = [
  { handle: "mina_k", name: "Mina Kim", bio: "Interaction designer in Seoul. Portfolios, type, and how studios show their work.", likes: ["portfolio", "design ref", "graphic"] },
  { handle: "jonas_h", name: "Jonas Hartmann", bio: "Keeps web archives and things that should not disappear.", likes: ["archive", "bookmark"] },
  { handle: "seoyeon", name: "박서연", bio: "그래픽 디자이너. 이상한 웹사이트를 모읍니다.", likes: ["just interesting sites", "fun", "art"] },
  { handle: "tomo", name: "Tomo Arai", bio: "Creative coder. Toys, tools and small machines.", likes: ["tool", "toy", "netart"] },
  { handle: "hyunwoo", name: "이현우", bio: "스튜디오 운영. 다른 스튜디오들은 어떻게 일을 보여주는지.", likes: ["company", "studio", "portfolio"] },
  { handle: "ines", name: "Inès Moreau", bio: "Type designer, Paris.", likes: ["font", "design ref", "graphic"] },
  { handle: "dkim", name: "", bio: "Frontend engineer who keeps too many tabs open.", likes: ["tool", "web", "bookmark"] },
  { handle: "yuna_park", name: "박유나", bio: "아카이비스트. 사라지는 웹을 기록합니다.", likes: ["archive", "Unsorted"] },
  { handle: "leo", name: "Leo Nakamura", bio: "Net art and odd corners of the web.", likes: ["netart", "art", "just interesting sites"] },
  { handle: "sora", name: "정소라", bio: "Design student.", likes: ["portfolio", "fun", "design"] },
];

const REMARKS = [
  "The way this loads is half the work.",
  "Every page here feels hand-set. Rare now.",
  "Spent an hour in this. The archive section especially.",
  "Does anyone know what they built this with?",
  "The type pairing is so quiet and so right.",
  "This is the kind of portfolio I wish more studios made.",
  "I keep coming back to the navigation. It shouldn't work, and it does.",
  "Saved for the next time someone says the web is boring.",
  "The scroll on mobile is lovely.",
  "Sharing again because it was redesigned last week.",
  "It reminds me of early 2000s Flash sites, in a good way.",
  "The colour changes as you read. Took me a while to notice.",
  "Honest question: is this a tool or a piece?",
  "Both, probably.",
  "I would read a whole book set like this.",
  "Their case studies actually explain decisions. Rare.",
  "The 404 page alone is worth a visit.",
  "Love that it has no cookie banner, no newsletter popup, nothing.",
  "이 사이트 타이포 너무 좋아요.",
  "모바일에서도 이렇게 잘 되는 게 신기하네요.",
  "아카이브 구조가 정말 잘 되어 있어요.",
  "이거 만든 사람 다른 작업도 궁금하다.",
  "처음엔 버그인 줄 알았는데 의도였네요 ㅎㅎ",
  "학생 때 봤으면 좋았을 사이트.",
  "인터랙션이 과하지 않아서 좋아요.",
];
// What someone says as they share: why this one, why now.
const NOTES = [
  "Found this while looking for something else entirely. Open it on a big screen.",
  "Sharing because the about page changes every time you load it.",
  "Their whole studio site is one long scroll and it never gets tiring.",
  "Not sure if it is finished. I like it more for that.",
  "Wait for the sound.",
  "Someone sent me this years ago and it is still up.",
  "다시 올려요. 리뉴얼됐는데 더 좋아졌어요.",
  "처음 열면 아무것도 없는 것 같은데, 마우스를 움직여 보세요.",
  "수업 시간에 보여줬더니 다들 조용해졌어요.",
];
const MENTIONS = [
  "Goes well with {url}",
  "Same spirit as {url}",
  "If you like this, look at {url}",
  "같이 보면 좋아요: {url}",
];

const SHELVES = [
  { owner: "mina_k", title: "Portfolios worth studying", description: "How people show their own work.", take: ["portfolio"] },
  { owner: "mina_k", title: "Type on the web", description: "", take: ["font", "graphic"] },
  { owner: "jonas_h", title: "Kept before it disappears", description: "Archives, records, lists.", take: ["archive"] },
  { owner: "seoyeon", title: "이상한 웹", description: "설명하기 어려운 사이트들.", take: ["just interesting sites", "fun"] },
  { owner: "tomo", title: "Small tools", description: "Things that do one thing.", take: ["tool", "toy"] },
  { owner: "hyunwoo", title: "Studios", description: "", take: ["company", "studio"] },
  { owner: "ines", title: "Reference", description: "For when a project needs a direction.", take: ["design ref"] },
  { owner: "yuna_park", title: "기록", description: "", take: ["archive", "bookmark"] },
  { owner: "leo", title: "Net art", description: "", take: ["netart", "art"] },
  { owner: "sora", title: "Inspiration for the thesis", description: "Collecting, slowly.", take: ["portfolio", "design ref", "fun"] },
];

/** A seeded generator (mulberry32): the same world every time. */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const labelsOf = (site) => [site.kind, ...(site.tags || [])].filter(Boolean);

/**
 * The whole sample world from the site list: links (shaped like `links` rows, marked
 * `sample`), profiles, shares, comments (with their comment_links) and collections (with
 * their collection_items), in the shapes the app reads from Supabase.
 */
export function sampleWorld(sites, now = Date.now()) {
  const rand = random(20261124);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const members = MEMBERS.map((m, i) => ({ ...m, user_id: memberId(i + 1) }));
  const byHandle = new Map(members.map((m) => [m.handle, m]));
  const profiles = members.map(({ user_id, handle, name, bio }) => ({ user_id, handle, name, bio }));

  // Someone who likes what the site is shares it; anyone might.
  const sharerFor = (site) => {
    const labels = labelsOf(site);
    const fans = members.filter((m) => m.likes.some((l) => labels.includes(l)));
    return fans.length && rand() < 0.8 ? pick(fans) : pick(members);
  };

  // The list's own dates run back from today; keep their order, but lay them over the past
  // fourteen months so the feed has this week, last month and last year.
  const span = 420 * DAY;
  const newest = Math.max(...sites.map((s) => Date.parse(s.created_at)));
  const oldest = Math.min(...sites.map((s) => Date.parse(s.created_at)));
  const when = (site, i) => {
    const t = newest === oldest ? i / sites.length : (newest - Date.parse(site.created_at)) / (newest - oldest);
    return new Date(now - 3 * 36e5 - t * span - rand() * DAY).toISOString();
  };

  const links = [], shares = [];
  sites.forEach((site, i) => {
    const first = sharerFor(site);
    const at = when(site, i);
    const link = {
      id: sampleId(i + 1), url: site.url, title: site.title, cover_url: site.cover,
      created_at: at, shared_by: first.user_id, sample: true,
    };
    links.push(link);
    shares.push({ link_id: link.id, user_id: first.user_id, shared_at: at });
    // About one in five is shared again by someone else; a few of those in the last two days,
    // so sharing again visibly brings a link to the front.
    if (rand() < 0.2) {
      const again = pick(members.filter((m) => m !== first));
      const start = Date.parse(at);
      const later = rand() < 0.35 ? now - rand() * 2 * DAY : start + rand() * (now - start);
      shares.push({ link_id: link.id, user_id: again.user_id, shared_at: new Date(later).toISOString() });
    }
  });

  // Conversations on about a third of the links, after the first share.
  const comments = [];
  let commentCount = 0;
  for (const link of links) {
    if (rand() > 0.35) continue;
    let t = Date.parse(link.created_at);
    const turns = 1 + Math.floor(rand() * 4);
    for (let k = 0; k < turns; k++) {
      t += rand() * Math.max(36e5, (now - t) / 3);
      if (t > now) break;
      const author = pick(members);
      let body = pick(REMARKS);
      const comment_links = [];
      if (rand() < 0.15) {
        const other = pick(links.filter((l) => l !== link));
        body = pick(MENTIONS).replace("{url}", other.url);
        const literal = Object.keys(commentUrls(body)).find((raw) => commentUrls(body)[raw] === other.url);
        if (literal) comment_links.push({ start_at: body.indexOf(literal), literal, target: other });
      }
      comments.push({
        id: commentId(++commentCount), link_id: link.id, author_id: author.user_id,
        name: author.name || "@" + author.handle, body, created_at: new Date(t).toISOString(), comment_links,
      });
    }
  }

  // A note left while sharing, on about one share in three: written as the share was made and
  // recorded on it (note_id), as the share form does.
  shares.forEach((share, i) => {
    share.note_id = null;
    if (i % 3) return;
    const author = members.find((m) => m.user_id === share.user_id);
    const id = commentId(++commentCount);
    comments.push({
      id, link_id: share.link_id, author_id: author.user_id, name: author.name || "@" + author.handle,
      body: NOTES[(i / 3) % NOTES.length], created_at: new Date(Date.parse(share.shared_at) + 20e3).toISOString(),
      comment_links: [],
    });
    share.note_id = id;
  });

  // Collections by theme, holding links whoever shared them.
  const siteOf = new Map(links.map((l, i) => [l.id, sites[i]]));
  const collections = SHELVES.map((shelf, i) => {
    const owner = byHandle.get(shelf.owner);
    const fits = links.filter((l) => labelsOf(siteOf.get(l.id)).some((x) => shelf.take.includes(x)));
    const items = fits.filter(() => rand() < 0.6).slice(0, 4 + Math.floor(rand() * 9));
    const created = Math.min(...items.map((l) => Date.parse(l.created_at)), now - 30 * DAY);
    return {
      id: collectionId(i + 1), owner_id: owner.user_id, title: shelf.title, description: shelf.description,
      created_at: new Date(created).toISOString(),
      collection_items: items.map((l) => {
        const from = Math.max(created, Date.parse(l.created_at));
        return { link_id: l.id, added_at: new Date(from + rand() * (now - from)).toISOString() };
      }),
    };
  }).filter((c) => c.collection_items.length);

  // Likes on about two links in five, from people who did not share them, after the first share.
  // Drawn last, so the rest of the world stays the same as before likes existed.
  const likes = [];
  for (const link of links) {
    if (rand() > 0.4) continue;
    const sharers = new Set(shares.filter((x) => x.link_id === link.id).map((x) => x.user_id));
    const others = members.filter((m) => !sharers.has(m.user_id));
    const start = Date.parse(link.created_at);
    for (const m of others) {
      if (rand() > 0.3) continue;
      likes.push({ user_id: m.user_id, link_id: link.id, created_at: new Date(start + rand() * (now - start)).toISOString() });
    }
  }

  return { links, profiles, shares, comments, collections, likes };
}

/** What my_invites would say for a sample member: a link once three works are shared. */
export function sampleInvites(world, userId) {
  const shared = world.shares.filter((s) => s.user_id === userId).length;
  const n = world.profiles.findIndex((p) => p.user_id === userId) + 1;
  const codes = shared >= 3 ? [{ code: "LKN-SAMPLE-" + String(n).padStart(2, "0"), left: 5 - (n % 4), uses: 5 }] : [];
  return { shared, needed: 3, codes };
}

/** What my_notifications would say for a sample member: other people's comments on, shares of,
 *  collections holding and likes of the links they shared. Older than `readBefore` counts as read. */
export function sampleNotifications(world, userId, readBefore = 0) {
  const mine = new Set(world.shares.filter((s) => s.user_id === userId).map((s) => s.link_id));
  const linkOf = new Map(world.links.map((l) => [l.id, l]));
  const person = new Map(world.profiles.map((p) => [p.user_id, p]));
  const rows = [];
  const add = (kind, link_id, actor, at, extra = {}) => {
    const link = linkOf.get(link_id), p = person.get(actor);
    rows.push({
      kind, link_id, created_at: at, link_title: link.title, link_cover: link.cover_url || null,
      actor_handle: p?.handle || null, actor_name: p?.name || null,
      comment_body: null, collection_id: null, collection_title: null, ...extra,
    });
  };
  for (const c of world.comments) {
    if (mine.has(c.link_id) && c.author_id !== userId) add("comment", c.link_id, c.author_id, c.created_at, { comment_body: c.body });
  }
  for (const s of world.shares) {
    if (!mine.has(s.link_id) || s.user_id === userId) continue;
    const first = world.shares.find((x) => x.link_id === s.link_id);
    // Only shares after yours tell you anything.
    const yours = world.shares.find((x) => x.link_id === s.link_id && x.user_id === userId);
    if (first !== s && s.shared_at > yours.shared_at) add("share", s.link_id, s.user_id, s.shared_at);
  }
  for (const c of world.collections) {
    if (c.owner_id === userId) continue;
    for (const i of c.collection_items) {
      if (mine.has(i.link_id)) add("collect", i.link_id, c.owner_id, i.added_at, { collection_id: c.id, collection_title: c.title });
    }
  }
  for (const k of world.likes || []) {
    if (mine.has(k.link_id) && k.user_id !== userId) add("like", k.link_id, k.user_id, k.created_at);
  }
  rows.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  // Until Activity is first opened in this browser, the three newest count as new.
  const cutoff = readBefore || Date.parse(rows[3]?.created_at || 0);
  return rows.slice(0, 60).map((r, i) => ({
    id: i + 1, ...r, read_at: Date.parse(r.created_at) <= cutoff ? r.created_at : null,
  }));
}
