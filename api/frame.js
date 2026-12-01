// /api/frame?url=<address>: whether a page lets other sites show it in a frame, read from the
// headers it answers with (X-Frame-Options, CSP frame-ancestors), or for an http:// link
// whether it can be reached over https at all. The link page asks before it runs a site the
// analyser has not recorded yet, so a site that refuses shows as a record instead of the
// browser's "refused to connect" or its host's error page.
import { publicHost } from "./preview.js";
import { frameStatus } from "../supabase/functions/_shared/frame.js";
import { frameUrl } from "../src/links.js";

const USER_AGENT = "Mozilla/5.0 (compatible; LakunaPreview/1.0; +https://lakuna.app)";

/**
 * 'open' or 'blocked' for the page the frame would land on after redirects; null when it cannot
 * be read. The frame asks for an http:// address over https (lakuna.app is https, and a browser
 * will not run plain http inside it), so that is the address checked. A site that only answers
 * on plain http (no https, a certificate for another name, or a redirect back to http) cannot
 * run here at all, and counts as blocked so the link page shows its record instead of an error.
 */
export async function frameOf(start, fetchPage = fetch) {
  const plain = /^http:/i.test(start);
  let url = new URL(frameUrl(start));
  for (let hop = 0; hop < 6; hop++) {
    if (!publicHost(url)) return null;
    // A browser refuses to follow a frame to plain http, wherever the redirect came from.
    if (url.protocol === "http:") return "blocked";
    let res;
    try {
      res = await fetchPage(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(5000),
        headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1" },
      });
    } catch (error) {
      // No answer in time says nothing; a refused or untrusted https connection does.
      if (plain && !isTimeout(error)) return "blocked";
      throw error;
    }
    await res.body?.cancel().catch(() => {});
    const next = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && next) {
      url = new URL(next, url);
      continue;
    }
    if (res.ok) return frameStatus(res.headers);
    // The http page answered when it was shared; over https the host answers only with an error.
    return plain ? "blocked" : null;
  }
  return null;
}

function isTimeout(error) {
  return error?.name === "TimeoutError" || error?.name === "AbortError";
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
