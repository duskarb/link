// The addresses people send on — a link (/l/<id>), a collection (/c/<id>) and a profile
// (/@handle) — answered for messengers and crawlers with a small page whose preview tags
// carry a picture drawn for it by /api/og: the work large, its title, who made it and who
// shared it, and the [lakuna] mark. A browser that lands here is sent on into the site.
import { names } from "./_og/cards.js";
import { HANDLE, UUID, readCollection, readLink, readProfile } from "./_og/data.js";

const CARD_VERSION = "4";

const escape = (text) => String(text).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** A small page with preview tags that sends a browser on to `go`. */
export function previewPage({ page, go, title, description, image, alt, type = "article" }) {
  const e = escape;
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${e(title)} · Lakuna</title>
<meta name="description" content="${e(description)}" />
<link rel="canonical" href="${e(page)}" />
<link rel="icon" href="/favicon.ico?v=2" sizes="48x48" />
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
<meta http-equiv="refresh" content="0; url=${e(go)}" />
<script>location.replace(${JSON.stringify(go).replace(/</g, "\\u003c")});</script>
</head>
<body><a href="${e(go)}">${e(title)}</a></body>
</html>
`;
}

const card = (origin, kind, id) => origin + "/api/og?kind=" + kind + "&id=" + encodeURIComponent(id) + "&v=" + CARD_VERSION;

/** "Made by 박태우 · Shared by kdm · example.org": who, then where. Never a count. */
export function linkLine(link) {
  return [
    link.madeBy && "Made by " + link.madeBy,
    link.sharedBy?.length && "Shared by " + names(link.sharedBy),
    link.host,
  ].filter(Boolean).join(" · ");
}

export function linkPage(link, origin) {
  return previewPage({
    page: origin + "/l/" + link.id,
    go: origin + "/#" + link.id,
    title: link.title,
    description: linkLine(link),
    image: card(origin, "link", link.id),
  });
}

export function collectionPage(c, origin) {
  return previewPage({
    page: origin + "/c/" + c.id,
    go: origin + "/#c/" + c.id,
    title: c.title,
    description: [c.owner && "Kept by " + c.owner, c.description || "A collection of things made on the web"]
      .filter(Boolean).join(" · "),
    image: card(origin, "collection", c.id),
  });
}

export function profilePage(p, origin) {
  return previewPage({
    page: origin + "/@" + p.handle,
    go: origin + "/#@" + p.handle,
    title: (p.name || "@" + p.handle),
    description: p.bio || "What @" + p.handle + " keeps on Lakuna",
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
    description: "A place to share and keep things made for the web, gathered by their links.",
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

export async function GET(request) {
  const url = new URL(request.url);
  const kind = PAGES[url.searchParams.get("kind")] ? url.searchParams.get("kind") : "link";
  const id = (url.searchParams.get("id") || "").toLowerCase();
  const { read, page, valid, hash } = PAGES[kind];
  // An unknown address falls back to the site's home page.
  let html = `<!doctype html><meta http-equiv="refresh" content="0; url=/"><a href="/">Lakuna</a>`;
  if (valid(id)) {
    html = `<!doctype html><meta http-equiv="refresh" content="0; url=/#${hash(id)}"><a href="/#${hash(id)}">Lakuna</a>`;
    try {
      const found = await read(id, url.origin);
      if (found) html = page(found, url.origin);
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
