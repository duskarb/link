// A link's own address, /l/<id>: the same page as the site, with the link's title and
// picture in its preview tags so messengers (KakaoTalk, Slack, X…) show the work itself.
// The browser then opens the link on the stage as usual.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const escape = (text) => String(text).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Put one link's details into the site's page. Exported for the tests. */
export function withLink(html, link, origin) {
  const host = new URL(link.url).hostname.replace(/^www\./, "");
  const page = origin + "/l/" + link.id;
  const image = link.cover_url ||
    "https://s0.wp.com/mshots/v1/" + encodeURIComponent(link.url) + "?w=1200&h=630";
  const description = host + " · Open it on Lakuna, with the conversation beside it.";
  const set = (attr, name, value) => {
    const tag = new RegExp(`(<meta ${attr}="${name}" content=")[^"]*(")`);
    html = html.replace(tag, (_, a, b) => a + escape(value) + b);
  };
  html = html.replace(/<title>[^<]*<\/title>/, "<title>" + escape(link.title) + " · Lakuna</title>");
  html = html.replace(/(<link rel="canonical" href=")[^"]*(")/, (_, a, b) => a + escape(page) + b);
  set("name", "description", description);
  set("property", "og:type", "article");
  set("property", "og:title", link.title);
  set("property", "og:description", description);
  set("property", "og:url", page);
  set("property", "og:image", image);
  set("property", "og:image:alt", link.title);
  set("name", "twitter:title", link.title);
  set("name", "twitter:description", description);
  set("name", "twitter:image", image);
  // The picture may be any size, so its stated size goes.
  return html.replace(/\s*<meta property="og:image:(?:width|height)" content="[^"]*" \/>/g, "");
}

export async function GET(request) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id") || url.pathname.split("/").pop();
  const page = await fetch(new URL("/index.html", url.origin));
  let html = await page.text();
  if (UUID.test(id || "")) {
    try {
      const res = await fetch(process.env.VITE_SUPABASE_URL + "/rest/v1/links?select=id,url,title,cover_url&id=eq." + id, {
        headers: { apikey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY },
        signal: AbortSignal.timeout(3000),
      });
      const [link] = res.ok ? await res.json() : [];
      if (link) html = withLink(html, link, url.origin);
    } catch {
      // Without the database the plain site page still opens the link.
    }
  }
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=0, s-maxage=300, stale-while-revalidate=86400",
    },
  });
}
