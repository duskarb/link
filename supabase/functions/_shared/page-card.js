// Fills a shared link's title and cover from the page itself, so sharing needs only the URL.

const SUFFIXES = / [-–—|·] (?:Google (?:Docs|Sheets|Slides|Forms|Drive)|YouTube|Vimeo|Figma|CodePen)$/i;

/** Titles the database gives a link before its page has been read. */
export function placeholderTitles(url) {
  const host = url.split("/")[2] || "";
  return [...new Set([host.slice(0, 120), host.replace(/^www\./, "").slice(0, 120)])];
}

function title(text) {
  const t = (text || "").replace(/\s+/g, " ").trim().replace(SUFFIXES, "").trim();
  // A login wall names the gate, not the work.
  if (!t || /\b(?:sign[- ]?in|log[- ]?in)\b/i.test(t)) return null;
  return t.length > 120 ? t.slice(0, 119).trimEnd() + "…" : t;
}

function image(src, pageUrl) {
  if (!src) return null;
  try {
    const url = new URL(src.trim(), pageUrl);
    if (url.protocol === "http:") url.protocol = "https:";
    return url.protocol === "https:" && url.href.length <= 2048 ? url.href : null;
  } catch {
    return null;
  }
}

/** The page's own title and preview image, as its Open Graph or Twitter card describes them. */
export function cardFromPage(page, pageUrl) {
  if (!page) return { title: null, cover: null };
  return {
    title: title(page.socialTitle) || title(page.title),
    cover: image(page.socialImage, pageUrl),
  };
}

/** The oEmbed endpoint for hosts whose pages are hard to read directly. */
export function oembedUrl(url) {
  const host = new URL(url).hostname.replace(/^(www|m|music)\./, "");
  if (host === "youtube.com" || host === "youtu.be") {
    return "https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent(url);
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    return "https://vimeo.com/api/oembed.json?url=" + encodeURIComponent(url);
  }
  return null;
}

export function cardFromOembed(data, pageUrl) {
  return { title: title(data?.title), cover: image(data?.thumbnail_url, pageUrl) };
}
