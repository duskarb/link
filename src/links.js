const SHARE_TAGS = {
  "youtube.com": /^(si|feature|pp)$/i,
  "youtu.be": /^(si|feature)$/i,
  "music.youtube.com": /^(si|feature)$/i,
  "vimeo.com": /^(fl|fe|share)$/i,
  "instagram.com": /^(igsh|igshid|img_index)$/i,
};

export function normalizeUrl(value) {
  let raw = value.trim();
  if (!raw || /\s/.test(raw)) throw Error("Enter a web address.");
  if (!/^[a-z][a-z\d+.-]*:/i.test(raw)) raw = "https://" + raw;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw Error("Enter a valid web address.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    !url.hostname.includes(".") ||
    url.username ||
    url.password ||
    url.href.length > 2048
  )
    throw Error("Use an http or https web address without login details.");
  for (const key of [...url.searchParams.keys()])
    if (/^(utm_.+|fbclid|gclid|ref)$/i.test(key)) url.searchParams.delete(key);
  // Share buttons add a tag that differs for every person who copies the link (YouTube's si,
  // Vimeo's fl/fe, Instagram's igsh). Left in, the same video arrives as a new work each time.
  const tags = SHARE_TAGS[url.hostname.replace(/^(www\.|m\.)/, "")];
  if (tags) for (const key of [...url.searchParams.keys()]) if (tags.test(key)) url.searchParams.delete(key);
  // A plain #fragment points inside the same page; #/ and #! are an app's own routes.
  if (url.hash && !/^#[/!]/.test(url.hash)) url.hash = "";
  return url.href;
}

/**
 * The address to run a page at inside lakuna.app. The app is served over https, and a browser
 * refuses an http:// page in its frames (mixed content), leaving only the picture behind it,
 * so a plain http address is asked for over https. Open site keeps the address as shared.
 */
export function frameUrl(value) {
  return value.replace(/^http:\/\//i, "https://");
}

// allow-forms: a page's own buttons often sit in a <form>, even a <form method="dialog"> that
// only closes an intro box, and without it the sandbox drops the click. allow-modals lets a work
// ask with alert, confirm or prompt. Neither lets the page navigate or reach lakuna.
const SANDBOX = "allow-scripts allow-pointer-lock allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals";
const OWN_HOSTS = new Set(["lakuna.app", "www.lakuna.app"]);

/**
 * The sandbox a shared site runs in. Without allow-same-origin the page gets a blank ("null")
 * origin, and every file it asks of its own host in CORS mode (a web font, a module script,
 * a fetch of its own data) becomes a cross-origin request most hosts refuse: the page opens
 * but draws without its fonts, or never starts. Another site keeping its own origin cannot
 * reach lakuna's, so it keeps it; a page on lakuna's own host could, so it stays blank.
 */
export function frameSandbox(value, here = "") {
  let host;
  try {
    host = new URL(frameUrl(value)).host.toLowerCase();
  } catch {
    return SANDBOX;
  }
  let own = OWN_HOSTS.has(host);
  try {
    if (here && host === new URL(here).host.toLowerCase()) own = true;
  } catch {}
  return own ? SANDBOX : SANDBOX + " allow-same-origin";
}

/**
 * The key two addresses share when they are the same page: scheme, a leading www., host
 * case and a trailing slash do not count. Use it to find a URL that is already here.
 */
export function linkKey(value) {
  const url = new URL(normalizeUrl(value));
  // One video has several addresses (youtu.be, watch, shorts, m., a start time): one key.
  const yt = youtubeVideo(url);
  if (yt) return "youtube.com/watch?v=" + yt.id;
  const vimeo = vimeoVideo(url);
  if (vimeo) return "vimeo.com/" + vimeo.id + (vimeo.hash ? "/" + vimeo.hash : "");
  const path = url.pathname.replace(/\/+$/, "");
  return url.hostname.replace(/^www\./, "") + (url.port ? ":" + url.port : "") + path + url.search + url.hash;
}

const SHORTENERS = ["bit.ly", "t.co", "goo.gl", "tinyurl.com", "is.gd", "buff.ly", "ow.ly", "rebrand.ly",
  "lnkd.in", "han.gl", "me2.do", "naver.me", "url.kr", "vo.la", "shorturl.at", "cutt.ly", "t.ly", "s.id"];

/** True for an address on a link shortener, which should be followed to where it lands. */
export function isShortLink(value) {
  try {
    return SHORTENERS.includes(new URL(normalizeUrl(value)).hostname.replace(/^www\./, ""));
  } catch {
    return false;
  }
}

const YOUTUBE_HOSTS = ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com",
  "www.youtube-nocookie.com", "youtube-nocookie.com"];

function youtubeVideo(url) {
  let id;
  if (["youtu.be", "www.youtu.be"].includes(url.hostname)) {
    id = url.pathname.slice(1);
  } else if (YOUTUBE_HOSTS.includes(url.hostname)) {
    id = url.pathname === "/watch"
      ? url.searchParams.get("v")
      : url.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)\/?$/)?.[1];
  }
  if (!id || !/^[\w-]{11}$/.test(id)) return null;

  const time = url.searchParams.get("t") || url.searchParams.get("start")
    || new URLSearchParams(url.hash.slice(1)).get("t") || "";
  const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(time);
  let start = 0;
  if (parts) {
    const seconds = Number(parts[1] || 0) * 3600 + Number(parts[2] || 0) * 60 + Number(parts[3] || 0);
    if (Number.isSafeInteger(seconds) && seconds > 0) start = seconds;
  }
  return { id, start };
}

function youtubeSrc({ id, start }, params) {
  const embed = new URL("https://www.youtube-nocookie.com/embed/" + id);
  embed.searchParams.set("playsinline", "1");
  for (const [key, value] of Object.entries(params)) embed.searchParams.set(key, value);
  if (start) embed.searchParams.set("start", start);
  return embed.href;
}

export function youtubeEmbedUrl(value) {
  const url = new URL(value);
  if (!["https:", "http:"].includes(url.protocol)) return null;
  const video = youtubeVideo(url);
  return video && youtubeSrc(video, {});
}

function vimeoVideo(url) {
  if (!["vimeo.com", "www.vimeo.com", "player.vimeo.com"].includes(url.hostname)) return null;
  // vimeo.com/123, /123/unlistedhash, /channels/x/123, /groups/x/videos/123, player.vimeo.com/video/123
  const match = url.pathname.match(/\/(\d{5,})(?:\/([\da-f]{6,}))?\/?$/i);
  if (!match) return null;
  const hash = url.searchParams.get("h") || match[2];
  return { id: match[1], hash: hash && /^[\da-f]+$/i.test(hash) ? hash : null };
}

function vimeoSrc({ id, hash }, params) {
  const embed = new URL("https://player.vimeo.com/video/" + id);
  if (hash) embed.searchParams.set("h", hash);
  embed.searchParams.set("dnt", "1");
  for (const [key, value] of Object.entries(params)) embed.searchParams.set(key, value);
  return embed.href;
}

const GOOGLE_FILES = {
  document: { kind: "document", provider: "Google Docs", ratio: "4 / 5" },
  spreadsheets: { kind: "sheet", provider: "Google Sheets", ratio: "4 / 3" },
  presentation: { kind: "slides", provider: "Google Slides", ratio: "16 / 10" },
  forms: { kind: "form", provider: "Google Forms", ratio: "4 / 5" },
};

function googleFile(url) {
  if (url.hostname === "drive.google.com") {
    const id = url.pathname.match(/^\/file\/(?:u\/\d+\/)?d\/([\w-]{20,})/)?.[1]
      || (url.pathname === "/open" && url.searchParams.get("id"));
    if (!id || !/^[\w-]{20,}$/.test(id)) return null;
    return {
      kind: "file", provider: "Google Drive", ratio: "4 / 3",
      src: "https://drive.google.com/file/d/" + id + "/preview",
      thumb: "https://drive.google.com/thumbnail?sz=w1200&id=" + id,
    };
  }
  if (url.hostname !== "docs.google.com") return null;
  const match = url.pathname.match(/^\/(document|spreadsheets|presentation|forms)\/(?:u\/\d+\/)?d\/(e\/)?([\w-]{20,})/);
  if (!match) return null;
  const [, type, published, id] = match;
  const base = "https://docs.google.com/" + type + "/d/" + (published || "") + id;
  let src;
  if (type === "forms") src = base + "/viewform?embedded=true";
  else if (published) {
    src = {
      document: base + "/pub?embedded=true",
      spreadsheets: base + "/pubhtml?widget=true&headers=false",
      presentation: base + "/embed",
    }[type];
  } else src = base + (type === "presentation" ? "/embed" : "/preview");
  return {
    ...GOOGLE_FILES[type],
    src,
    // Drive only renders thumbnails for files shared with anyone who has the link.
    thumb: published || type === "forms" ? null : "https://drive.google.com/thumbnail?sz=w1200&id=" + id,
  };
}

function figmaFile(url) {
  if (!["figma.com", "www.figma.com"].includes(url.hostname)) return null;
  if (!/^\/(?:file|design|proto|board|slides)\/[\w-]+/.test(url.pathname)) return null;
  const embed = new URL("https://www.figma.com/embed");
  embed.searchParams.set("embed_host", "link");
  embed.searchParams.set("url", url.href);
  return { kind: "design", provider: "Figma", ratio: "16 / 10", src: embed.href };
}

function codepen(url) {
  if (url.hostname !== "codepen.io") return null;
  const match = url.pathname.match(/^\/([\w-]+)\/(?:pen|full|details|embed)\/(\w+)\/?$/);
  if (!match) return null;
  return {
    kind: "code", provider: "CodePen", ratio: "16 / 10",
    src: "https://codepen.io/" + match[1] + "/embed/" + match[2] + "?default-tab=result",
  };
}

function instagramPost(url) {
  if (!["instagram.com", "www.instagram.com"].includes(url.hostname)) return null;
  const match = url.pathname.match(/^\/(?:[\w.]+\/)?(p|reel|reels|tv)\/([\w-]{5,})\/?/);
  if (!match) return null;
  const type = match[1] === "p" ? "p" : match[1] === "tv" ? "tv" : "reel";
  // The official embed shows public posts only; a private one shows Instagram's own notice.
  return {
    kind: "post", provider: "Instagram", ratio: type === "p" ? "4 / 5" : "9 / 16",
    // The captioned embed keeps the post's words under it, so the narrow column reads as a post.
    src: "https://www.instagram.com/" + type + "/" + match[2] + "/embed/captioned/",
  };
}

// Sites known to refuse being shown inside another page. The analyser records the same
// from each page's own headers; this list covers links it has not read yet.
const REFUSES_FRAMES = ["instagram.com", "x.com", "twitter.com", "facebook.com", "threads.net",
  "tiktok.com", "linkedin.com", "github.com", "reddit.com", "naver.com", "google.com",
  "apple.com", "medium.com", "pinterest.com", "behance.net", "dribbble.com", "notion.so",
  "notion.site", "are.na", "discord.com", "kakao.com", "daum.net"];

/** True when the site is known to refuse frames and no embed adapter applies. */
export function knownToRefuseFrames(value) {
  let host;
  try {
    host = new URL(value).hostname.toLowerCase();
  } catch {
    return false;
  }
  return !embedFor(value) && REFUSES_FRAMES.some((h) => host === h || host.endsWith("." + h));
}

/**
 * Describe how a link should be shown when its host provides an embeddable view.
 * Returns null for ordinary web pages, which keep the cover and live-site flow.
 */
export function embedFor(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (!["https:", "http:"].includes(url.protocol)) return null;

  const yt = youtubeVideo(url);
  if (yt) {
    return {
      kind: "video", provider: "YouTube", ratio: "16 / 9",
      src: youtubeSrc(yt, {}),
      // Muted, chromeless and looping, with the postMessage API on for hover play and pause.
      hover: youtubeSrc(yt, { autoplay: 1, mute: 1, controls: 0, loop: 1, playlist: yt.id,
        enablejsapi: 1, disablekb: 1, rel: 0, iv_load_policy: 3 }),
      thumb: "https://i.ytimg.com/vi/" + yt.id + "/maxresdefault.jpg",
      thumbFallback: "https://i.ytimg.com/vi/" + yt.id + "/hqdefault.jpg",
    };
  }
  const vimeo = vimeoVideo(url);
  if (vimeo) {
    return {
      kind: "video", provider: "Vimeo", ratio: "16 / 9",
      src: vimeoSrc(vimeo, {}),
      hover: vimeoSrc(vimeo, { autoplay: 1, muted: 1, loop: 1, controls: 0, autopause: 0,
        title: 0, byline: 0, portrait: 0 }),
      oembed: "https://vimeo.com/api/oembed.json?width=1280&url="
        + encodeURIComponent("https://vimeo.com/" + vimeo.id + (vimeo.hash ? "/" + vimeo.hash : "")),
    };
  }
  const file = googleFile(url) || figmaFile(url) || codepen(url) || instagramPost(url);
  if (file) return file;
  if (/\.pdf$/i.test(url.pathname)) {
    return { kind: "pdf", provider: "PDF", ratio: "4 / 5", src: url.href, native: true };
  }
  return null;
}

// Keep the author's spelling in the body; use the same destination as the share form.
export function commentUrls(body) {
  const urls = Object.create(null);
  for (const match of body.matchAll(/https?:\/\/[^\s<>"'`“”‘’「」〈〉]+/giu)) {
    let raw = match[0];
    let previous;
    do {
      previous = raw;
      raw = raw.replace(/[.,!?:;。，！？；：、…]+$/u, "");
      for (const [open, close] of [["(", ")"], ["[", "]"], ["{", "}"]]) {
        if (raw.endsWith(close) && raw.split(close).length > raw.split(open).length) {
          raw = raw.slice(0, -1);
        }
      }
    } while (raw !== previous);
    try {
      urls[raw] = normalizeUrl(raw);
    } catch {
      // Invalid or unsupported addresses remain ordinary comment text.
    }
  }
  return urls;
}

/**
 * A screenshot taken after the page's scripts have run, so apps that draw everything in the
 * browser (an empty <div id="root"> in their HTML) still show what a visitor sees.
 * Microlink answers with the image itself, or an error the <img> reports through onerror.
 */
export function renderedScreenshotUrl(url) {
  const shot = new URL("https://api.microlink.io/");
  shot.searchParams.set("url", url);
  shot.searchParams.set("screenshot", "true");
  shot.searchParams.set("meta", "false");
  shot.searchParams.set("embed", "screenshot.url");
  return shot.href;
}

/**
 * A second screenshot service, used when the first one fails.
 * WordPress mShots renders it on first request and answers with a 400×300 placeholder
 * until the capture is ready.
 */
export function screenshotUrl(url, attempt = 0) {
  const shot = new URL("https://s0.wp.com/mshots/v1/" + encodeURIComponent(url));
  shot.searchParams.set("w", "1280");
  shot.searchParams.set("h", "720");
  if (attempt) shot.searchParams.set("r", String(attempt));
  return shot.href;
}

export const isScreenshotPlaceholder = (img) => img.naturalWidth === 400 && img.naturalHeight === 300;
