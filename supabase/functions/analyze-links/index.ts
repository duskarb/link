// Reads shared pages and records a content fingerprint for each, then stores each
// work's most similar works. Deploy with `--no-verify-jwt`: visitors' browsers call
// it to fill gaps, and it only ever analyses links that are already in the index.
import { createClient } from "npm:@supabase/supabase-js@2.119.2";
import { extractPage, fingerprint, documentFrequencies, neighbours } from "../_shared/similarity.js";
import { frameStatus } from "../_shared/frame.js";
import { cardFromOembed, cardFromPage, oembedUrl, placeholderTitles } from "../_shared/page-card.js";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const REBUILD_SECRET = Deno.env.get("ANALYZE_REBUILD_SECRET") || "";
const BATCH = 6;
const KEEP = 12;
const PAGE_BYTES = 1_500_000;
const SCRIPT_BYTES = 3_000_000;
const MAX_SCRIPTS = 4;
const USER_AGENT = "LinkIndexBot/0.1 (reads public pages to suggest similar works)";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function publicHost(url: URL) {
  const h = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return false;
  if (h === "localhost" || /\.(localhost|local|internal|home|lan)$/.test(h) || !h.includes(".") && !h.includes(":")) return false;
  if (/^(0|10|127)\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^192\.168\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h)) return false;
  if (h.includes(":") && (/^(::|::1|f[cd]|fe80)/.test(h) || h.startsWith("::ffff:"))) return false;
  return true;
}

// Follows up to five redirects, checking every hop, and stops reading at `limit` bytes.
async function fetchText(start: string, limit: number, accept: string) {
  let url = new URL(start);
  for (let hop = 0; hop < 6; hop++) {
    if (!publicHost(url)) throw Error("blocked host");
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      headers: { "user-agent": USER_AGENT, accept },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      await res.body?.cancel();
      url = new URL(res.headers.get("location")!, url);
      continue;
    }
    if (!res.ok || !res.body) {
      await res.body?.cancel();
      throw Error("status " + res.status);
    }
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (size < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
    await reader.cancel().catch(() => {});
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const c of chunks) {
      bytes.set(c.subarray(0, Math.min(c.length, size - offset)), offset);
      offset += c.length;
      if (offset >= size) break;
    }
    return {
      url: url.href,
      type: res.headers.get("content-type") || "",
      frame: frameStatus(res.headers),
      text: new TextDecoder().decode(bytes),
    };
  }
  throw Error("too many redirects");
}

// Prefer the page's own bundles: that is where three.js or p5.js usually hide after a build.
function scriptsWorthReading(scripts: string[], pageUrl: string) {
  const origin = new URL(pageUrl).origin;
  const own = scripts.filter((s) => s.startsWith(origin + "/"));
  return [...own, ...scripts.filter((s) => !own.includes(s))].slice(0, MAX_SCRIPTS);
}

type Link = { id: string; url: string; title: string };

// Sharing asks only for a URL: the title and cover come from the page once it is read.
// Only a title the database filled with the host name, and only an empty cover, are replaced.
async function fillCard(link: Link, card: { title: string | null; cover: string | null }) {
  if (card.title) {
    const { error } = await db.from("links").update({ title: card.title })
      .eq("id", link.id).in("title", placeholderTitles(link.url));
    if (error) console.error(error);
  }
  if (card.cover) {
    const { error } = await db.from("links").update({ cover_url: card.cover })
      .eq("id", link.id).is("cover_url", null);
    if (error) console.error(error);
  }
}

async function oembedCard(link: Link) {
  const endpoint = oembedUrl(link.url);
  if (!endpoint) return null;
  try {
    const res = await fetchText(endpoint, 100_000, "application/json");
    return cardFromOembed(JSON.parse(res.text), link.url);
  } catch {
    return null;
  }
}

async function analyse(link: Link) {
  let page = null, bundles: string[] = [], status = "ok", frame: string | null = null;
  const oembed = oembedCard(link);
  try {
    const res = await fetchText(link.url, PAGE_BYTES, "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1");
    frame = res.frame;
    if (!/html|xml/i.test(res.type) && !/^\s*</.test(res.text)) status = "not_html";
    else {
      page = extractPage(res.text, res.url);
      const fromPage = cardFromPage(page, res.url);
      // YouTube and Vimeo describe themselves best through oEmbed; other pages through their own tags.
      const fromOembed = await oembed;
      await fillCard(link, {
        title: fromOembed?.title || fromPage.title,
        cover: fromOembed?.cover || fromPage.cover,
      });
      const reads = await Promise.allSettled(scriptsWorthReading(page.scripts, res.url)
        .map((src) => fetchText(src, SCRIPT_BYTES, "*/*")));
      bundles = reads.flatMap((r) => (r.status === "fulfilled" ? [r.value.text] : []));
    }
  } catch {
    status = "unreachable";
  }
  if (!page) {
    const fromOembed = await oembed;
    if (fromOembed) await fillCard(link, fromOembed);
  }
  const print = fingerprint(link, page, bundles);
  return {
    link_id: link.id,
    status,
    frame,
    site: print.site,
    description: print.description,
    lang: print.lang,
    tech: print.tech,
    terms: print.terms,
    analyzed_at: new Date().toISOString(),
  };
}

async function allFeatures() {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("link_features").select("link_id,site,tech,terms")
      .order("link_id").range(from, from + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

// Replace the neighbour lists of `changed` works and offer each of them to its neighbours' lists.
async function relate(changed: Set<string> | null) {
  const works = await allFeatures();
  const idf = documentFrequencies(works);
  const cache = new Map();
  const targets = changed ? works.filter((w) => changed.has(w.link_id)) : works;
  const rows = new Map<string, Record<string, unknown>>();
  for (const work of targets) {
    for (const n of neighbours(work, works, idf, { limit: KEEP, cache })) {
      rows.set(work.link_id + n.similar_id, { link_id: work.link_id, ...n });
      if (changed && !changed.has(n.similar_id)) {
        rows.set(n.similar_id + work.link_id,
          { link_id: n.similar_id, similar_id: work.link_id, score: n.score, reasons: n.reasons });
      }
    }
  }
  if (changed) {
    const ids = [...changed];
    for (const column of ["link_id", "similar_id"]) {
      const { error } = await db.from("link_similar").delete().in(column, ids);
      if (error) throw error;
    }
  } else {
    const { error } = await db.from("link_similar").delete().gte("score", 0);
    if (error) throw error;
  }
  const list = [...rows.values()];
  for (let i = 0; i < list.length; i += 500) {
    // A database trigger keeps only each work's closest neighbours.
    const { error } = await db.from("link_similar").upsert(list.slice(i, i + 500));
    if (error) throw error;
  }
  return list.length;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: cors });
  const body = await req.json().catch(() => ({}));
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { ...cors, "content-type": "application/json" } });
  try {
    const rebuild = Boolean(body.rebuild);
    if (rebuild && (!REBUILD_SECRET || req.headers.get("x-rebuild-secret") !== REBUILD_SECRET)) {
      return json({ error: "Rebuilding needs the rebuild secret." }, 403);
    }
    const requested = (Array.isArray(body.ids) ? body.ids : []).filter((id: unknown) =>
      typeof id === "string" && UUID.test(id)).slice(0, 3);
    const queue = new Map<string, Link>();
    if (requested.length) {
      // A requested work is only read again once it is a day old, so repeat calls cost nothing.
      const { data, error } = await db.from("links").select("id,url,title,cover_url,link_features(analyzed_at)")
        .in("id", requested);
      if (error) throw error;
      const dayAgo = Date.now() - 86_400_000, hourAgo = Date.now() - 3_600_000;
      for (const l of data) {
        const at = (l.link_features as { analyzed_at: string } | null)?.analyzed_at;
        // A work still missing its title or cover is worth another read sooner, at most hourly.
        const unfinished = !l.cover_url || placeholderTitles(l.url).includes(l.title);
        if (!at || Date.parse(at) < (unfinished ? hourAgo : dayAgo)) {
          queue.set(l.id, { id: l.id, url: l.url, title: l.title });
        }
      }
    }
    const { data: pending, error } = await db.rpc("links_to_analyze", { p_limit: rebuild ? 50 : BATCH });
    if (error) throw error;
    for (const l of pending) if (queue.size < (rebuild ? 50 : BATCH)) queue.set(l.id, l);

    const analysed = await Promise.all([...queue.values()].map(analyse));
    if (analysed.length) {
      const { error: saveError } = await db.from("link_features").upsert(analysed);
      if (saveError) throw saveError;
    }
    const related = rebuild
      ? await relate(null)
      : analysed.length ? await relate(new Set(analysed.map((a) => a.link_id))) : 0;
    return json({ analysed: analysed.map((a) => ({ id: a.link_id, status: a.status, tech: a.tech })), related });
  } catch (err) {
    console.error(err);
    return json({ error: "Analysis failed." }, 500);
  }
});
