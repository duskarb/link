// /api/frame?url=<address>: whether a page lets other sites show it in a frame, read from the
// headers it answers with (X-Frame-Options, CSP frame-ancestors). The link page asks before it
// runs a site the analyser has not recorded yet, so a site that refuses shows as a record
// instead of the browser's "refused to connect".
import { publicHost } from "./preview.js";
import { frameStatus } from "../supabase/functions/_shared/frame.js";

const USER_AGENT = "Mozilla/5.0 (compatible; LakunaPreview/1.0; +https://lakuna.app)";

/** 'open' or 'blocked' for the page the address lands on after redirects; null when it cannot be read. */
export async function frameOf(start) {
  let url = new URL(start);
  for (let hop = 0; hop < 6; hop++) {
    if (!publicHost(url)) return null;
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
      headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1" },
    });
    await res.body?.cancel().catch(() => {});
    const next = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && next) {
      url = new URL(next, url);
      continue;
    }
    return res.ok ? frameStatus(res.headers) : null;
  }
  return null;
}

export async function GET(request) {
  const json = (data, maxAge) => new Response(JSON.stringify(data), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": `public, max-age=${maxAge}, s-maxage=${maxAge}, stale-while-revalidate=604800`,
    },
  });
  let address;
  try {
    address = new URL(new URL(request.url).searchParams.get("url") || "");
  } catch {
    return json({ frame: null }, 0);
  }
  if (!publicHost(address) || address.href.length > 2048) return json({ frame: null }, 0);
  let frame = null;
  try {
    frame = await frameOf(address.href);
  } catch {}
  // A clear answer is kept for a day; a page that could not be read is asked again soon.
  return json({ frame }, frame ? 86400 : 300);
}
