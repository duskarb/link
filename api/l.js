// A link's own address, /l/<id>: a page carrying the link's title and picture in its
// preview tags, so messengers (KakaoTalk, Slack, X…) show the work itself. A browser is
// sent straight on to the link on the stage, at /#<id>.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const escape = (text) => String(text).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** A small page with the link's preview tags that sends a browser on to the link. */
export function linkPage(link, origin) {
  const page = origin + "/l/" + link.id;
  const go = origin + "/#" + link.id;
  const host = new URL(link.url).hostname.replace(/^www\./, "");
  const image = link.cover_url ||
    "https://api.microlink.io/?url=" + encodeURIComponent(link.url) + "&screenshot=true&meta=false&embed=screenshot.url";
  const description = host + " · Open it on Lakuna, with the conversation beside it.";
  const e = escape;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${e(link.title)} · Lakuna</title>
<meta name="description" content="${e(description)}" />
<link rel="canonical" href="${e(page)}" />
<link rel="icon" href="/favicon.ico?v=2" sizes="48x48" />
<meta property="og:type" content="article" />
<meta property="og:site_name" content="Lakuna" />
<meta property="og:title" content="${e(link.title)}" />
<meta property="og:description" content="${e(description)}" />
<meta property="og:url" content="${e(page)}" />
<meta property="og:image" content="${e(image)}" />
<meta property="og:image:alt" content="${e(link.title)}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${e(link.title)}" />
<meta name="twitter:description" content="${e(description)}" />
<meta name="twitter:image" content="${e(image)}" />
<meta http-equiv="refresh" content="0; url=${e(go)}" />
<script>location.replace(${JSON.stringify(go).replace(/</g, "\\u003c")});</script>
</head>
<body><a href="${e(go)}">${e(link.title)}</a></body>
</html>
`;
}

export async function GET(request) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id") || url.pathname.split("/").pop();
  // An unknown address falls back to the site's home page.
  let html = `<!doctype html><meta http-equiv="refresh" content="0; url=/"><a href="/">Lakuna</a>`;
  if (UUID.test(id || "")) {
    html = `<!doctype html><meta http-equiv="refresh" content="0; url=/#${id}"><a href="/#${id}">Lakuna</a>`;
    try {
      const res = await fetch(process.env.VITE_SUPABASE_URL + "/rest/v1/links?select=id,url,title,cover_url&id=eq." + id, {
        headers: { apikey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY },
        signal: AbortSignal.timeout(3000),
      });
      const [link] = res.ok ? await res.json() : [];
      if (link) html = linkPage(link, url.origin);
    } catch {
      // Without the database the browser is still sent on to the link.
    }
  }
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=0, s-maxage=300, stale-while-revalidate=86400",
    },
  });
}
