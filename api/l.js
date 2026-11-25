// The addresses people send on — a link (/l/<id>), a collection (/c/<id>) and a profile
// (/@handle) — answered for messengers and crawlers with a small page whose preview tags
// carry a picture drawn for it by /api/og: the work large, its title, who made it and who
// shared it, and the [lakuna] mark. A browser that lands here is sent on into the site.
import { clip, names } from "./_og/cards.js";
import { HANDLE, UUID, readCollection, readLink, readProfile } from "./_og/data.js";

const CARD_VERSION = "4";

const escape = (text) => String(text).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/**
 * A small page with preview tags that sends a browser on to `go`. With `stay` (a search
 * engine's crawler) it does not: a crawler follows an instant redirect as a move, and `go`
 * is the home page with a #fragment, so every link, collection and profile would be filed
 * under the home page instead of its own address.
 */
export function previewPage({ page, go, title, description, image, alt, type = "article", stay = false }) {
  const e = escape;
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${e(title)} · Lakuna</title>
<meta name="description" content="${e(description)}" />
<link rel="canonical" href="${e(page)}" />
<link rel="icon" href="/favicon.ico?v=5" sizes="48x48" />
<meta property="og:type" content="${e(type)}" />
<meta property="og:site_name" content="Lakuna" />
<meta property="og:title" content="${e(title)}" />
<meta property="og:description" content="${e(description)}" />
<meta property="og:url" content="${e(page)}" />
<meta property="og:image" content="${e(image)}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="${e(alt || title)}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${e(title)}" />
<meta name="twitter:description" content="${e(description)}" />
<meta name="twitter:image" content="${e(image)}" />
${stay ? "" : `<meta http-equiv="refresh" content="0; url=${e(go)}" />
<script>location.replace(${JSON.stringify(go).replace(/</g, "\\u003c")});</script>
`}</head>
<body>${stay ? `<h1>${e(title)}</h1>
<p>${e(description)}</p>
` : ""}<a href="${e(go)}">${e(title)}</a></body>
</html>
`;
}

// A short fingerprint of which works lead a collection, in which order.
const orderKey = (works) => {
  let h = 5381;
  for (const ch of works.slice(0, 4).map((w) => w.url).join("\n")) h = (h * 33 + ch.charCodeAt(0)) >>> 0;
  return h.toString(36);
};
const card = (origin, kind, id) => origin + "/api/og?kind=" + kind + "&id=" + encodeURIComponent(id) + "&v=" + CARD_VERSION;

// What Lakuna is, in the words a stranger needs when a friend sends them a link. It goes
// first in every description: KakaoTalk shows about two lines and cuts the rest, and the
// card's picture already carries the title, the maker and the sharer.
export const WHERE = "on Lakuna, where websites open live with the conversation beside them.";
export const ABOUT = "Lakuna is a place to share websites by link. Each one opens live, with the conversation beside it.";

/** A sentence, then the work's own details: "Shared by kdm on Lakuna, where … Made by 박태우 · example.org". */
const describe = (lead, ...rest) => [lead + " " + WHERE, rest.filter(Boolean).join(" · ")].filter(Boolean).join(" ");

/** Who shared it and what Lakuna is, then who made it and where it lives. Never a count. */
export function linkLine(link) {
  const by = link.sharedBy?.length ? "Shared by " + names(link.sharedBy) : "Shared";
  return describe(by, link.madeBy && "Made by " + link.madeBy, link.host);
}

export function linkPage(link, origin, more = {}) {
  return previewPage({
    ...more,
    page: origin + "/l/" + link.id,
    go: origin + "/#" + link.id,
    title: link.title,
    description: linkLine(link),
    image: card(origin, "link", link.id),
  });
}

export function collectionPage(c, origin, more = {}) {
  return previewPage({
    ...more,
    page: origin + "/c/" + c.id,
    go: origin + "/#c/" + c.id,
    title: c.title,
    description: describe(c.owner ? "A collection kept by " + c.owner : "A collection", clip(String(c.description || "").replace(/\s+/g, " "), 140)),
    // The card shows the first works in the keeper's order; naming them in the picture's address
    // gives a reordered collection a fresh picture instead of the one cached for a day.
    image: card(origin, "collection", c.id) + (c.works?.length ? "&o=" + orderKey(c.works) : ""),
  });
}

export function profilePage(p, origin, more = {}) {
  return previewPage({
    ...more,
    page: origin + "/@" + p.handle,
    go: origin + "/#@" + p.handle,
    title: (p.name || "@" + p.handle),
    description: describe("What @" + p.handle + " keeps", clip(p.bio, 140)),
    image: card(origin, "profile", p.handle),
    type: "profile",
  });
}

// An invitation (/invite/<code>) previews as the same card for everyone: no database read,
// so a code never shows up anywhere but in the link itself.
export function invitePage(code, origin) {
  return previewPage({
    page: origin + "/invite/" + code,
    go: origin + "/invite/" + code,
    title: "You’re invited to Lakuna",
    description: ABOUT,
    image: origin + "/og-invite.png",
    alt: "You’re invited to Lakuna",
    type: "website",
  });
}
const INVITE = /^[a-z0-9-]{4,32}$/;

const PAGES = {
  link: { read: readLink, page: linkPage, valid: (id) => UUID.test(id), hash: (id) => id },
  collection: { read: readCollection, page: collectionPage, valid: (id) => UUID.test(id), hash: (id) => "c/" + id },
  profile: { read: readProfile, page: profilePage, valid: (id) => HANDLE.test(id), hash: (id) => "@" + id },
  invite: { read: async (id) => id.toUpperCase(), page: invitePage, valid: (id) => INVITE.test(id), hash: (id) => "invite/" + id.toUpperCase() },
};

// Search engines' crawlers, told apart from messengers' (which need the redirect for the
// in-app browsers that share their names, such as LINE's).
const SEARCH = /Googlebot|Google-InspectionTool|bingbot|Yeti|Daumoa|DuckDuckBot|Baiduspider|YandexBot/i;

export async function GET(request) {
  const url = new URL(request.url);
  const stay = SEARCH.test(request.headers.get("user-agent") || "");
  const kind = PAGES[url.searchParams.get("kind")] ? url.searchParams.get("kind") : "link";
  const id = (url.searchParams.get("id") || "").toLowerCase();
  const { read, page, valid, hash } = PAGES[kind];
  // An unknown address falls back to the site's home page.
  let html = `<!doctype html><meta http-equiv="refresh" content="0; url=/"><a href="/">Lakuna</a>`;
  if (valid(id)) {
    html = `<!doctype html><meta http-equiv="refresh" content="0; url=/#${hash(id)}"><a href="/#${hash(id)}">Lakuna</a>`;
    try {
      const found = await read(id, url.origin);
      if (found) html = page(found, url.origin, { stay });
    } catch {
      // Without the database the browser is still sent on.
    }
  }
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=0, s-maxage=300, stale-while-revalidate=86400",
    },
  });
}
