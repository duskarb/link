// /api/preview?url=<address>: the title and preview image a page gives itself (Open Graph,
// Twitter card, <title>, or oEmbed for YouTube and Vimeo). The share form calls it so a new
// link arrives with its real title and cover, and cards use it to fill links shared before.
import { extractPage } from "../supabase/functions/_shared/similarity.js";
import { cardFromOembed, cardFromPage, oembedUrl } from "../supabase/functions/_shared/page-card.js";

const PAGE_BYTES = 1_000_000;
const USER_AGENT = "Mozilla/5.0 (compatible; LakunaPreview/1.0; +https://lakuna.app)";

export function publicHost(url) {
  const h = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return false;
  if (url.port && !["80", "443"].includes(url.port)) return false;
  if (h === "localhost" || /\.(localhost|local|internal|home|lan)$/.test(h) || (!h.includes(".") && !h.includes(":"))) return false;
  if (/^(0|10|127)\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^192\.168\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h)) return false;
  if (h.includes(":")) return false;
  return true;
}

// Follows up to five redirects, checking every hop, and stops reading at `limit` bytes.
async function fetchText(start, limit, accept) {
  let url = new URL(start);
  for (let hop = 0; hop < 6; hop++) {
    if (!publicHost(url)) throw Error("blocked host");
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(6000),
      headers: { "user-agent": USER_AGENT, accept, "accept-language": "ko,en;q=0.8" },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      await res.body?.cancel();
      url = new URL(res.headers.get("location"), url);
      continue;
    }
    if (!res.ok || !res.body) {
      await res.body?.cancel();
      throw Error("status " + res.status);
    }
    const reader = res.body.getReader();
    const chunks = [];
    let size = 0;
    while (size < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
    await reader.cancel().catch(() => {});
    const bytes = Buffer.concat(chunks).subarray(0, limit);
    const type = res.headers.get("content-type") || "";
    const charset = /charset=([\w-]+)/i.exec(type)?.[1] || /<meta[^>]+charset=["']?([\w-]+)/i.exec(bytes.toString("latin1"))?.[1] || "utf-8";
    let text;
    try {
      text = new TextDecoder(charset).decode(bytes);
    } catch {
      text = new TextDecoder().decode(bytes);
    }
    return { url: url.href, type, text };
  }
  throw Error("too many redirects");
}

export async function preview(address) {
  const card = { title: null, cover: null, url: null };
  const endpoint = oembedUrl(address);
  if (endpoint) {
    try {
      Object.assign(card, cardFromOembed(JSON.parse((await fetchText(endpoint, 100_000, "application/json")).text), address));
    } catch {}
  }
  if (!card.title || !card.cover) {
    try {
      const res = await fetchText(address, PAGE_BYTES, "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1");
      // Where the address landed after redirects, so a short link can be shared as its page.
      if (res.url !== address) card.url = res.url;
      if (/html|xml/i.test(res.type) || /^\s*</.test(res.text)) {
        const fromPage = cardFromPage(extractPage(res.text, res.url), res.url);
        card.title ||= fromPage.title;
        card.cover ||= fromPage.cover;
      }
    } catch {}
  }
  return card;
}

export async function GET(request) {
  const json = (data, status, maxAge) => new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": `public, max-age=${maxAge}, s-maxage=${maxAge * 24}, stale-while-revalidate=604800`,
    },
  });
  let address;
  try {
    address = new URL(new URL(request.url).searchParams.get("url") || "");
  } catch {
    return json({ error: "Give a web address." }, 400, 0);
  }
  if (!publicHost(address) || address.href.length > 2048) return json({ error: "Unsupported address." }, 400, 0);
  const card = await preview(address.href);
  // A page that answered nothing is asked again sooner than one that did.
  return json(card, 200, card.title || card.cover ? 3600 : 300);
}
