import archive from "./archive.json";
const archiveByUrl = new Map(archive.map((work) => [work.url, work]));
import { createClient } from "@supabase/supabase-js";
import {
  commentUrls, embedFor, isScreenshotPlaceholder, isShortLink, knownToRefuseFrames, linkKey, normalizeUrl,
  renderedScreenshotUrl, screenshotUrl,
} from "./links.js";
import { hasPlaceholderTitle, linkPreview } from "./preview.js";
import { recommendations, requestAnalysis } from "./similar.js";
import { displayName, normalizeHandle } from "./profiles.js";

const client = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
);
const $ = (id) => document.getElementById(id);
const node = (tag, text, cls) => {
  const el = document.createElement(tag);
  el.textContent = text;
  if (cls) el.className = cls;
  return el;
};
let noticeTimer;
const message = (text) => {
  $("notice").textContent = text;
  clearTimeout(noticeTimer);
  if (text) noticeTimer = setTimeout(() => ($("notice").textContent = ""), 6000);
};
const host = (url) => new URL(url).hostname.replace(/^www\./, "");
function day(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString("ko-KR", d.getFullYear() === new Date().getFullYear()
    ? { month: "long", day: "numeric" } : { year: "numeric", month: "long", day: "numeric" });
}
function ago(iso) {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return "방금";
  if (s < 3600) return Math.floor(s / 60) + "분 전";
  if (s < 86400) return Math.floor(s / 3600) + "시간 전";
  if (s < 172800) return "어제";
  return day(iso);
}
const month = (iso) => new Date(iso).toLocaleDateString("ko-KR", { year: "numeric", month: "long" });

let user,
  links = [],
  linksById = new Map(),
  selected = null,
  signup = false,
  afterLogin = null,
  editId,
  commentsVersion = 0,
  indexVersion = 0,
  profile = null,
  profilesById = new Map(),
  profilesByHandle = new Map(),
  viewVersion = 0,
  // link_id -> { status, frame, tech } from the page reader.
  features = new Map(),
  // link_id -> [{ user_id, shared_at }] oldest first; null before the shares migration.
  sharesByLink = null,
  // link_id -> time of the newest comment there.
  talkTimes = new Map(),
  collections = [],
  againOrder = null,
  recentCache = null,
  // The path the open link was reached by: "see/<row>", "c/<id>" or "@handle".
  pathCtx = "see/recent",
  relatedLinks = [],
  mentionTargets = [],
  editingCollection = null;

async function checked(request) {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}
function onSubmit(id, handler) {
  const form = $(id);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const button = e.submitter,
      feedback = form.querySelector(".feedback") || $("notice");
    if (form.dataset.busy) return;
    form.dataset.busy = "true";
    if (button) button.disabled = true;
    feedback.textContent = "";
    try {
      await handler(new FormData(form));
    } catch (err) {
      feedback.textContent = err.message || "다시 해 주세요.";
    } finally {
      delete form.dataset.busy;
      if (button) button.disabled = false;
    }
  });
}
document
  .querySelectorAll("[data-close]")
  .forEach((b) => (b.onclick = () => b.closest("dialog").close()));

/* Paths. Every page has a real address; the old #… addresses are sent on to it. */
const safeCtx = (ctx) => ctx.replace(/[^\w@/.\-]/g, encodeURIComponent);
function linkHref(id, ctx = "") {
  return "/l/" + id + (ctx && ctx !== "see/recent" ? "?in=" + safeCtx(ctx) : "");
}
function legacyHash() {
  let raw = location.hash.slice(1);
  try {
    raw = decodeURIComponent(raw);
  } catch {}
  if (!raw) return null;
  if (raw === "all" || raw === "index") return "/see/recent";
  if (raw.startsWith("@")) return "/" + raw;
  if (raw.startsWith("c/")) return "/" + raw;
  if (/^[0-9a-f-]{36}$/i.test(raw)) return "/l/" + raw.toLowerCase();
  return null;
}
{
  const target = legacyHash();
  if (target) history.replaceState(null, "", target);
}
function parseRoute() {
  let path = location.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {}
  path = path.replace(/\/+$/, "") || "/";
  const params = new URLSearchParams(location.search);
  let m;
  if (path === "/" || path === "/index.html") return { kind: "home" };
  if ((m = path.match(/^\/l\/([0-9a-f-]{36})$/i))) return { kind: "link", id: m[1].toLowerCase(), ctx: params.get("in") || "" };
  if ((m = path.match(/^\/see\/(.+)$/))) return { kind: "see", row: m[1] };
  if ((m = path.match(/^\/@(\w+)$/))) return { kind: "profile", handle: m[1].toLowerCase() };
  if ((m = path.match(/^\/c\/([0-9a-f-]{36})$/i))) return { kind: "collection", id: m[1].toLowerCase() };
  if (path === "/settings") return { kind: "settings" };
  if (path === "/login" || path === "/signup") return { kind: "auth", create: path === "/signup" };
  if (path === "/share") {
    const text = [params.get("url"), params.get("text"), params.get("title")].join(" ");
    return { kind: "share", url: text.match(/https?:\/\/\S+/)?.[0] || "" };
  }
  return { kind: "missing" };
}
async function navigate(href, replace = false) {
  if (replace) history.replaceState(null, "", href);
  else {
    history.replaceState({ ...history.state, readingY: window.scrollY }, "");
    history.pushState(null, "", href);
  }
  message("");
  await route();
  window.scrollTo(0, 0);
}
// Links inside the site move without reloading the page.
document.addEventListener("click", (event) => {
  const anchor = event.target.closest?.("a[href]");
  if (!anchor || event.defaultPrevented || event.button !== 0 || anchor.target ||
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const url = new URL(anchor.href, location.href);
  if (url.origin !== location.origin || /\.\w+$/.test(url.pathname) || url.pathname.startsWith("/api/")) return;
  event.preventDefault();
  if (url.pathname + url.search === location.pathname + location.search) return;
  navigate(url.pathname + url.search).catch((e) => message(e.message));
});
history.scrollRestoration = "manual";
window.addEventListener("popstate", async () => {
  const readingY = history.state?.readingY ?? 0;
  message("");
  try {
    await route();
    window.scrollTo(0, readingY);
  } catch (err) {
    message(err.message);
  }
});
window.addEventListener("hashchange", () => {
  const target = legacyHash();
  if (target) navigate(target, true);
});

/* Accounts. */
function authMode(create) {
  signup = create;
  const form = $("auth-form");
  $("auth-title").textContent = create ? "가입" : "로그인";
  $("auth-submit").textContent = create ? "가입하기" : "로그인";
  $("switch-lead").textContent = create ? "이미 계정이 있나요?" : "처음이신가요?";
  $("switch").textContent = create ? "로그인" : "가입하기";
  // Hidden sign-up fields are disabled so their requirements never block a log in.
  form.querySelectorAll("[data-signup]").forEach((el) => {
    el.hidden = !create;
    el.querySelectorAll("input").forEach((input) => (input.disabled = !create));
  });
  const password = form.elements.password;
  password.autocomplete = create ? "new-password" : "current-password";
  password.minLength = create ? 8 : 1;
  form.querySelector(".feedback").textContent = "";
}
function openAuth(next = null, create = false) {
  afterLogin = next;
  authMode(create);
  if (!$("auth").open) $("auth").showModal();
}
$("switch").onclick = () => authMode(!signup);
document.querySelectorAll(".reveal").forEach((button) => {
  button.onclick = () => {
    const input = button.previousElementSibling;
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    button.setAttribute("aria-pressed", String(show));
    button.setAttribute("aria-label", show ? "비밀번호 숨기기" : "비밀번호 보기");
  };
});
$("welcome-signup").onclick = () => openAuth(null, true);
$("welcome-login").onclick = () => openAuth();
$("welcome-signup-again").onclick = () => openAuth(null, true);
$("welcome-login-again").onclick = () => openAuth();
async function signUp(form) {
  const email = String(form.get("email")).trim(),
    password = String(form.get("password"));
  const first = String(form.get("first_name")).trim(),
    last = String(form.get("last_name")).trim();
  if (!first || !last) throw Error("성과 이름을 적어 주세요.");
  const handle = normalizeHandle(form.get("handle"));
  if (password !== String(form.get("confirm"))) throw Error("비밀번호가 서로 달라요.");
  if (!form.get("terms")) throw Error("이용약관과 개인정보처리방침에 동의해 주세요.");
  const available = await checked(client.rpc("handle_available", { p_handle: handle }));
  if (!available) throw Error("@" + handle + "는 이미 쓰이고 있어요. 다른 핸들을 골라 주세요.");
  // The database turns this into a profile when the account is created.
  const result = await checked(
    client.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: location.origin,
        data: {
          first_name: first,
          last_name: last,
          handle,
          terms_accepted: true,
          newsletter: Boolean(form.get("newsletter")),
        },
      },
    }),
  );
  return result.session;
}
onSubmit("auth-form", async (form) => {
  if (signup) {
    if (!(await signUp(form))) {
      const email = $("auth-form").elements.email.value;
      $("auth-form").reset();
      authMode(false);
      $("auth-form").elements.email.value = email;
      $("auth-form").querySelector(".feedback").textContent =
        "메일함에서 주소를 확인한 뒤 로그인해 주세요.";
      return;
    }
  } else {
    await checked(client.auth.signInWithPassword({
      email: String(form.get("email")).trim(),
      password: String(form.get("password")),
    }));
  }
  $("auth").close();
  $("auth-form").reset();
  const next = afterLogin;
  afterLogin = null;
  await syncSession();
  if (next) next();
});
// The bar: the logo, your own page, and +. Logging out lives at the bottom of settings.
function updateAccount() {
  $("login").hidden = !!user;
  $("signup-link").hidden = !!user;
  $("compose").hidden = !user;
  $("login-comment").hidden = !!user;
  const me = $("me");
  me.hidden = !user;
  if (user) {
    me.textContent = profile ? "@" + profile.handle : "프로필 만들기";
    me.href = profile ? "/@" + profile.handle : "/settings";
  }
}
async function syncSession() {
  const { session } = await checked(client.auth.getSession());
  user = session?.user;
  updateAccount();
  await loadIndex();
}
$("login").addEventListener("click", (e) => {
  e.preventDefault();
  openAuth();
});
$("signup-link").addEventListener("click", (e) => {
  e.preventDefault();
  openAuth(null, true);
});
$("login-comment").addEventListener("click", (e) => {
  e.preventDefault();
  openAuth(() => $("body").focus());
});

/* Reading the index. */
async function readPages(query) {
  const rows = [];
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const page = await checked(query().range(offset, offset + size - 1));
    rows.push(...page);
    if (page.length < size) return rows;
  }
}
const linkColumns = "id,url,title,cover_url,created_at,shared_by";
function keyOf(url) {
  try {
    return linkKey(url);
  } catch {
    return url;
  }
}
function decorate(link) {
  const source = archiveByUrl.get(link.url);
  return {
    ...link,
    key: keyOf(link.url),
    cover_url: link.cover_url || source?.cover,
    icon: source ? source.icon : new URL("/favicon.ico", link.url).href,
    credit: source?.name,
    embed: embedFor(link.url),
  };
}
async function loadProfiles() {
  const rows = await readPages(() =>
    client.from("profiles").select("user_id,handle,name,bio").order("handle"));
  profilesById = new Map(rows.map((row) => [row.user_id, row]));
  profilesByHandle = new Map(rows.map((row) => [row.handle, row]));
  profile = user ? profilesById.get(user.id) || null : null;
}
// What the page reader found: whether each page could be reached, lets itself be framed,
// and which techniques it uses.
async function loadFeatures() {
  for (const columns of ["link_id,status,frame,tech", "link_id,status,tech", "link_id,status"]) {
    try {
      const rows = await readPages(() => client.from("link_features").select(columns).order("link_id"));
      return new Map(rows.map((r) => [r.link_id, r]));
    } catch {}
  }
  return new Map();
}
async function loadShares() {
  try {
    const rows = await readPages(() => client.from("link_shares").select("link_id,user_id,shared_at")
      .order("shared_at").order("link_id"));
    const map = new Map();
    for (const row of rows) {
      if (!map.has(row.link_id)) map.set(row.link_id, []);
      map.get(row.link_id).push(row);
    }
    return map;
  } catch {
    return null;
  }
}
// Only the time of the newest comment on each link: the order of 대화가 이어지는 곳.
async function loadTalkTimes() {
  try {
    const rows = await checked(client.from("comments").select("link_id,created_at")
      .order("created_at", { ascending: false }).limit(1000));
    const map = new Map();
    for (const row of rows) if (!map.has(row.link_id)) map.set(row.link_id, row.created_at);
    return map;
  } catch {
    return new Map();
  }
}
async function loadCollections() {
  try {
    return await readPages(() => client.from("collections")
      .select("id,owner_id,title,description,created_at,collection_items(link_id,added_at)")
      .order("created_at", { ascending: false }).order("id"));
  } catch {
    return [];
  }
}
async function loadIndex() {
  const version = ++indexVersion;
  const [result, , seen, shared, talk, kept] = await Promise.all([
    readPages(() => client.from("links").select(linkColumns)
      .order("created_at", { ascending: false }).order("id", { ascending: false })),
    loadProfiles(),
    loadFeatures(),
    loadShares(),
    loadTalkTimes(),
    loadCollections(),
  ]);
  if (version !== indexVersion) return;
  links = result.map(decorate);
  linksById = new Map(links.map((l) => [l.id, l]));
  features = seen;
  sharesByLink = shared;
  talkTimes = talk;
  collections = kept;
  recentCache = null;
  updateAccount();
  drawTour();
  fillMissingCards().catch(() => {});
  await route();
}
// Links shared before titles and covers were read from the page still carry the host name
// and no image. Read them through /api/preview while someone browses, a few at a time, and
// ask the analyser to store the result.
const cardRequests = new Set();
async function fillMissingCards() {
  const todo = links.filter((l) => !cardRequests.has(l.id) && (!l.cover_url || hasPlaceholderTitle(l))).slice(0, 4);
  if (!todo.length) return;
  todo.forEach((l) => cardRequests.add(l.id));
  requestAnalysis(client, todo.slice(0, 3).map((l) => l.id));
  const cards = await Promise.all(todo.map((l) => linkPreview(l.url)));
  let changed = false;
  todo.forEach((l, n) => {
    const i = links.findIndex((x) => x.id === l.id);
    if (i < 0) return;
    const { title, cover } = cards[n];
    const patch = {};
    if (title && hasPlaceholderTitle(links[i])) patch.title = title;
    if (cover && !links[i].cover_url) patch.cover_url = cover;
    if (!Object.keys(patch).length) return;
    links[i] = { ...links[i], ...patch };
    linksById.set(l.id, links[i]);
    changed = true;
  });
  if (changed) {
    if (document.body.dataset.view === "home") drawRows();
    if (selected && todo.some((l) => l.id === selected.id) && $("viewer").dataset.mode !== "live") {
      selected = null;
      await route();
    }
  }
  await fillMissingCards();
}
// The favicon sits in a fixed slot so a slow, missing or oddly sized icon never moves the text.
function favicon(link, fallback) {
  const slot = node("span", "", "favicon");
  slot.setAttribute("aria-hidden", "true");
  const img = new Image(16, 16);
  img.alt = "";
  img.referrerPolicy = "no-referrer";
  img.onload = () => slot.classList.add("ready");
  img.onerror = () => {
    if (fallback && img.src !== new URL(fallback, location.href).href) img.src = fallback;
    else img.remove();
  };
  img.src = link.icon;
  slot.append(img);
  return slot;
}
const vimeoThumbs = new Map();
function vimeoThumb(embed) {
  if (!vimeoThumbs.has(embed.oembed)) {
    vimeoThumbs.set(embed.oembed, fetch(embed.oembed, { referrerPolicy: "no-referrer" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => data?.thumbnail_url || null)
      .catch(() => null));
  }
  return vimeoThumbs.get(embed.oembed);
}
// Load a page screenshot off-screen, then hand it over. Microlink renders the page with its
// scripts; if it fails, mShots is tried, waiting out its "generating" placeholder.
const shots = new Map();
function screenshot(url, onReady) {
  if (!shots.has(url)) {
    shots.set(url, new Promise((resolve) => {
      const fallback = (attempt = 0) => {
        const probe = new Image();
        probe.referrerPolicy = "no-referrer";
        probe.onload = () => {
          if (!isScreenshotPlaceholder(probe)) resolve(probe.src);
          else if (attempt < 5) setTimeout(() => fallback(attempt + 1), 3000 + attempt * 2000);
          else resolve(null);
        };
        probe.onerror = () => resolve(null);
        probe.src = screenshotUrl(url, attempt);
      };
      const probe = new Image();
      probe.referrerPolicy = "no-referrer";
      probe.onload = () => (probe.naturalWidth > 1 ? resolve(probe.src) : fallback());
      probe.onerror = () => fallback();
      probe.src = renderedScreenshotUrl(url);
    }));
  }
  shots.get(url).then((src) => src && onReady(src));
}
function coverImage(cover, l) {
  const embed = l.embed;
  const img = new Image();
  img.loading = "lazy";
  img.alt = "";
  img.referrerPolicy = "no-referrer";
  // A video's own frame beats the small preview oEmbed stored as its cover.
  const sources = (embed?.kind === "video"
    ? [embed.thumb, embed.thumbFallback, l.cover_url]
    : [l.cover_url, embed?.thumb, embed?.thumbFallback]).filter(Boolean);
  const target = cover.querySelector(".paper") || cover;
  // Ordinary sites without a usable preview image show a screenshot of the page itself.
  const fallBackToScreenshot = () => {
    img.remove();
    if (embed) return;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      screenshot(l.url, (src) => {
        img.onerror = () => img.remove();
        img.onload = null;
        img.className = "thumb";
        img.src = src;
        target.append(img);
      });
    }, { rootMargin: "400px" });
    io.observe(cover);
  };
  const next = () => {
    img.className = "thumb";
    img.src = sources.shift();
  };
  img.onload = () => {
    // YouTube answers a missing high-resolution frame with a tiny grey placeholder.
    if (img.naturalWidth <= 120 && img.src.startsWith("https://i.ytimg.com/") && sources.length) next();
  };
  img.onerror = () => {
    if (sources.length) next();
    else fallBackToScreenshot();
  };
  img.className = l.cover_url ? "shot" : "thumb";
  if (sources.length) {
    img.src = sources.shift();
    target.append(img);
  } else if (embed?.oembed) {
    vimeoThumb(embed).then((url) => {
      if (!url) return;
      img.src = url;
      target.append(img);
    });
  } else {
    fallBackToScreenshot();
  }
}
const quietMotion = matchMedia("(prefers-reduced-motion: reduce)");
// Videos play muted inside the card while the pointer rests on it.
function hoverVideo(a, cover, embed) {
  let frame, timer, inside = false;
  const command = (play) => {
    if (embed.provider === "YouTube") {
      frame.contentWindow?.postMessage(JSON.stringify(
        { event: "command", func: play ? "playVideo" : "pauseVideo", args: [] }), "*");
    } else {
      frame.contentWindow?.postMessage(JSON.stringify({ method: play ? "play" : "pause" }), "*");
    }
  };
  a.addEventListener("pointerenter", (event) => {
    if (event.pointerType !== "mouse" || quietMotion.matches) return;
    inside = true;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (frame) {
        command(true);
        cover.classList.add("playing");
        return;
      }
      frame = document.createElement("iframe");
      frame.title = "";
      frame.tabIndex = -1;
      frame.setAttribute("aria-hidden", "true");
      frame.allow = "autoplay; encrypted-media";
      frame.referrerPolicy = "strict-origin-when-cross-origin";
      frame.onload = () => {
        if (!inside) {
          frame.remove();
          frame = null;
          return;
        }
        // Give the player a moment to start before it covers the still frame.
        setTimeout(() => inside && cover.classList.add("playing"), 350);
      };
      frame.src = embed.hover;
      cover.append(frame);
    }, 160);
  });
  a.addEventListener("pointerleave", () => {
    inside = false;
    clearTimeout(timer);
    cover.classList.remove("playing");
    if (frame) command(false);
  });
}
const kindLabels = {
  video: null, document: "Docs", sheet: "Sheets", slides: "Slides", form: "Forms",
  file: "Drive", design: "Figma", code: "CodePen", pdf: "PDF",
};
// A site card runs the site itself while the pointer rests on it: one card at a time,
// drawn at desktop size and scaled down, and taken away again when the pointer leaves.
let liveCard = null;
function hoverLive(a, cover, link) {
  let timer;
  const stop = () => {
    clearTimeout(timer);
    cover.classList.remove("playing");
    cover.querySelector(".live-frame")?.remove();
    if (liveCard === stop) liveCard = null;
  };
  a.addEventListener("pointerenter", (event) => {
    if (event.pointerType !== "mouse" || quietMotion.matches) return;
    timer = setTimeout(() => {
      if (viewMode(link) !== "live") return;
      if (liveCard && liveCard !== stop) liveCard();
      liveCard = stop;
      const frame = document.createElement("iframe");
      frame.className = "live-frame";
      frame.title = "";
      frame.tabIndex = -1;
      frame.setAttribute("aria-hidden", "true");
      frame.sandbox = "allow-scripts";
      frame.referrerPolicy = "no-referrer";
      frame.loading = "eager";
      frame.style.setProperty("--scale", String(cover.clientWidth / 1280));
      frame.onload = () => liveCard === stop && setTimeout(() => liveCard === stop && cover.classList.add("playing"), 250);
      frame.src = link.url;
      cover.append(frame);
    }, 450);
  });
  a.addEventListener("pointerleave", stop);
}
function linkCard(l, excerpt, ctx = "") {
  const li = node("li", ""), a = node("a", "", "item");
  a.href = linkHref(l.id, ctx);
  a.dataset.id = l.id;
  const embed = l.embed;
  const cover = node("span", "", "cover");
  if (embed) {
    cover.dataset.kind = embed.kind;
    const chip = node("span", embed.kind === "video" ? embed.provider : kindLabels[embed.kind], "kind");
    if (embed.kind === "video") {
      cover.append(node("span", l.title, "cover-title"));
      hoverVideo(a, cover, embed);
    } else {
      // Files read as a page on the mat; a Drive thumbnail fills the page when the file is public.
      const paper = node("span", "", "paper");
      paper.append(node("span", l.title, "paper-title"));
      cover.append(paper);
    }
    cover.append(chip);
  } else {
    cover.append(node("span", l.title, "cover-title"));
    if (["blocked", "gone"].includes(viewMode(l))) cover.dataset.record = "";
    else hoverLive(a, cover, l);
  }
  coverImage(cover, l);
  const caption = node("span", "", "caption-row");
  caption.append(node("strong", l.title, "caption"));
  if (l.icon) caption.append(favicon(l));
  a.append(cover, caption, node("small", excerpt || host(l.url), "source"));
  li.append(a);
  return li;
}
// Long lists draw a screenful at a time and add more as the reader nears the end, so
// hundreds of links cost no more to open than a few dozen.
function drawPaged(list, items, make, size = 36) {
  list._pager?.disconnect();
  list.replaceChildren();
  let shown = 0;
  const sentinel = node("li", "", "sentinel");
  sentinel.setAttribute("aria-hidden", "true");
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) more();
  }, { rootMargin: "1200px 0px" });
  const more = () => {
    const batch = items.slice(shown, shown + size).map(make);
    shown += batch.length;
    sentinel.before(...batch);
    if (shown >= items.length) {
      io.disconnect();
      sentinel.remove();
    }
  };
  list.append(sentinel);
  list._pager = io;
  more();
  if (shown < items.length) io.observe(sentinel);
}
// The welcome page's lower half: real links, one opened with its real conversation,
// and real collections, so a visitor can tell what the site is by scrolling.
let tourDrawn = false;
async function drawTour() {
  if (user || tourDrawn || !links.length) return;
  tourDrawn = true;
  const showable = links.filter((l) => ["live", "embed"].includes(viewMode(l)));
  // The newest link that opens live here runs at the top of the page.
  const live = links.find((l) => viewMode(l) === "live");
  if (live) {
    $("tour-frame").src = live.url;
    $("tour-live-link").textContent = live.title;
    $("tour-live-link").href = linkHref(live.id);
    $("tour-live-host").textContent = host(live.url);
    $("tour-live").hidden = false;
  }
  const gone = links.find((l) => viewMode(l) === "gone");
  if (gone) {
    $("tour-record").href = linkHref(gone.id);
    $("tour-record-title").textContent = gone.title;
    $("tour-record-url").textContent = gone.url;
    $("tour-gone").hidden = false;
  }
  $("tour-links").replaceChildren(...showable.filter((l) => l !== live).slice(0, 6).map((l) => linkCard(l)));
  $("welcome-tour").hidden = false;
  try {
    const recent = await checked(client.from("comments")
      .select("link_id,name,body,created_at").order("created_at", { ascending: false }).limit(80));
    const byLink = new Map();
    for (const c of recent) {
      if (!byLink.has(c.link_id)) byLink.set(c.link_id, []);
      byLink.get(c.link_id).push(c);
    }
    // Prefer a different work from the one already running above.
    const [linkId, talk] = [...byLink].filter(([id]) => links.some((l) => l.id === id))
      .sort((a, b) => (a[0] === live?.id) - (b[0] === live?.id) || b[1].length - a[1].length)[0] || [];
    if (linkId) {
      const link = links.find((l) => l.id === linkId);
      $("tour-open-work").replaceChildren(linkCard(link));
      $("tour-comments").replaceChildren(...talk.slice(0, 4).reverse().map((c) => {
        const li = node("li", "");
        const body = c.body.length > 220 ? c.body.slice(0, 220).trimEnd() + "…" : c.body;
        li.append(node("span", c.name || "Someone", "tour-who"), node("span", body));
        return li;
      }));
      $("tour-open").hidden = false;
    }
  } catch {}
  try {
    const kept = await checked(client.from("collections")
      .select("id,owner_id,title,collection_items(link_id)")
      .order("created_at", { ascending: false }).limit(24));
    const full = kept.filter((c) => c.collection_items.length).slice(0, 6);
    $("tour-collections").replaceChildren(...full.map((c) => {
      const li = node("li", ""), a = node("a", "", "tour-collection");
      a.href = "/c/" + c.id;
      const strip = node("span", "", "tour-strip");
      for (const item of c.collection_items.slice(0, 3)) {
        const l = links.find((x) => x.id === item.link_id);
        if (!l) continue;
        const cover = node("span", "", "cover");
        coverImage(cover, l);
        strip.append(cover);
      }
      const owner = profilesById.get(c.owner_id);
      a.append(strip, node("span", c.title), node("span", owner ? "@" + owner.handle : "", "tour-who"));
      li.append(a);
      return li;
    }));
    $("tour-kept").hidden = !full.length;
  } catch {}
}

/* Who shared what, and in which order things are walked. */
// How a link is shown: opened live, through its host's player, or as a record.
function viewMode(link) {
  if (link.embed) return "embed";
  const seen = features.get(link.id);
  if (seen?.frame === "blocked" || (seen?.frame !== "open" && knownToRefuseFrames(link.url))) return "blocked";
  if (seen?.status === "unreachable") return "gone";
  return "live";
}
function sharesOf(link) {
  if (sharesByLink) return sharesByLink.get(link.id) || [];
  return link.shared_by ? [{ user_id: link.shared_by, shared_at: link.created_at }] : [];
}
// Who shared a link, first first. Several people can share one URL; none of them is its maker.
const sharersOf = (link) => sharesOf(link).map((s) => s.user_id);
const lastShare = (link) => sharesOf(link).at(-1)?.shared_at || link.created_at;
const handleOf = (id) => profilesById.get(id)?.handle;
// 방금 공유됨: each link once, by its latest share, so sharing again brings it to the front.
function recentOrder() {
  if (!recentCache) {
    recentCache = links.map((l) => [lastShare(l), l])
      .sort((a, b) => b[0].localeCompare(a[0]) || b[1].id.localeCompare(a[1].id)).map((x) => x[1]);
  }
  return recentCache;
}
function reshareNote(link) {
  const list = sharesOf(link);
  if (list.length < 2) return "";
  const who = handleOf(list.at(-1).user_id);
  return who ? "@" + who + "가 다시 공유" : "";
}
function techOf(link) {
  return features.get(link.id)?.tech || [];
}
// Technique words, the most recently used first. Never ranked by how often they appear.
function techWords() {
  const words = [];
  for (const link of recentOrder()) {
    for (const word of techOf(link)) if (!words.includes(word)) words.push(word);
  }
  return words;
}
function collectionTime(c) {
  return c.collection_items.reduce((t, i) => (i.added_at > t ? i.added_at : t), c.created_at);
}
const collectionOrder = () => collections.filter((c) => c.collection_items.length)
  .sort((a, b) => collectionTime(b).localeCompare(collectionTime(a)));
// A collection is walked in the order its links were added.
const collectionLinks = (c) => [...c.collection_items].sort((a, b) => a.added_at.localeCompare(b.added_at))
  .map((i) => linksById.get(i.link_id)).filter(Boolean);
function sharedByMember(userId) {
  const mine = [];
  for (const link of links) {
    const share = sharesOf(link).find((s) => s.user_id === userId);
    if (share) mine.push([share.shared_at, link]);
  }
  return mine.sort((a, b) => b[0].localeCompare(a[0])).map((x) => x[1]);
}
function shuffled(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
const ROWS = {
  recent: { title: "방금 공유됨", rule: "마지막으로 공유된 순서예요. 누가 다시 공유하면 앞으로 와요." },
  talk: { title: "대화가 이어지는 곳", rule: "최근 대화가 달린 순서" },
  collections: { title: "새로 엮인 모음", rule: "최근에 링크가 담긴 순서" },
  tech: { title: "기법으로 걷기", rule: "페이지에서 읽어낸 기법" },
  again: { title: "다시 꺼낸 링크", rule: "예전에 공유된 것 중 몇 개, 들를 때마다 바뀜" },
  records: { title: "사라졌지만 남은 기록", rule: "지금은 여기서 열리지 않지만, 공유된 기록과 대화는 남아요." },
};
function rowLinks(row) {
  if (row === "recent") return recentOrder();
  if (row === "talk") {
    return links.filter((l) => talkTimes.has(l.id))
      .sort((a, b) => talkTimes.get(b.id).localeCompare(talkTimes.get(a.id)));
  }
  if (row === "again") {
    if (!againOrder) againOrder = shuffled(recentOrder().slice(10).map((l) => l.id));
    return againOrder.map((id) => linksById.get(id)).filter(Boolean);
  }
  if (row === "records") return recentOrder().filter((l) => ["blocked", "gone"].includes(viewMode(l)));
  if (row.startsWith("tech-")) return recentOrder().filter((l) => techOf(l).includes(row.slice(5)));
  return [];
}
function rowNote(row, link) {
  if (row === "recent") return reshareNote(link);
  if (row === "talk") return "대화 " + ago(talkTimes.get(link.id));
  return "";
}
// The links a path walks through, in order.
function contextLinks(ctx) {
  if (!ctx || ctx === "see/recent") return recentOrder();
  if (ctx.startsWith("see/")) return rowLinks(ctx.slice(4));
  if (ctx.startsWith("@")) {
    const member = profilesByHandle.get(ctx.slice(1).toLowerCase());
    return member ? sharedByMember(member.user_id) : [];
  }
  if (ctx.startsWith("c/")) {
    const c = collections.find((x) => x.id === ctx.slice(2));
    return c ? collectionLinks(c) : [];
  }
  return [];
}
function collectionCard(c) {
  const li = node("li", ""), a = node("a", "", "item");
  a.href = "/c/" + c.id;
  const cover = node("span", "", "cover stack");
  cover.append(node("span", c.title, "cover-title"));
  const newest = [...c.collection_items].sort((x, y) => y.added_at.localeCompare(x.added_at))
    .map((i) => linksById.get(i.link_id)).find(Boolean);
  if (newest) coverImage(cover, newest);
  const owner = profilesById.get(c.owner_id);
  const caption = node("span", "", "caption-row");
  caption.append(node("strong", c.title, "caption"));
  a.append(cover, caption, node("small", owner ? "@" + owner.handle : "", "source"));
  li.append(a);
  return li;
}

/* Home: the newest link running on top, then short rows chosen by rules, the same for everyone. */
function homeLink() {
  return recentOrder().find((l) => ["live", "embed"].includes(viewMode(l))) || recentOrder()[0];
}
function rowSection(id, items) {
  const { title, rule } = ROWS[id];
  const section = node("section", "", "row");
  const head = node("div", "", "row-head");
  const h = node("h2", "");
  const more = node("a", "더 보기", "quiet");
  more.href = "/see/" + id;
  if (id !== "tech") {
    const titleLink = node("a", title);
    titleLink.href = "/see/" + id;
    h.append(titleLink);
  } else h.textContent = title;
  head.append(h, node("span", rule, "quiet row-rule"));
  if (id !== "tech") head.append(more);
  section.append(head, items);
  return section;
}
function drawRows() {
  const home = homeLink();
  const sections = [];
  for (const id of ["recent", "talk", "collections", "tech", "again", "records"]) {
    if (id === "collections") {
      const list = collectionOrder().slice(0, 10);
      if (!list.length) continue;
      const ul = node("ul", "", "strip");
      ul.append(...list.map(collectionCard));
      sections.push(rowSection(id, ul));
    } else if (id === "tech") {
      const words = techWords().slice(0, 24);
      if (!words.length) continue;
      const p = node("p", "", "words");
      for (const word of words) {
        const a = node("a", word);
        a.href = "/see/tech-" + encodeURIComponent(word);
        p.append(a);
      }
      sections.push(rowSection(id, p));
    } else {
      const list = rowLinks(id).filter((l) => id !== "recent" || l !== home).slice(0, 10);
      if (!list.length) continue;
      const ul = node("ul", "", "strip");
      ul.append(...list.map((l) => linkCard(l, rowNote(id, l), "see/" + id)));
      sections.push(rowSection(id, ul));
    }
  }
  $("rows").replaceChildren(...sections);
}
// One row expanded. 방금 공유됨 expanded is the only full record in time order, by month.
function showSee(row) {
  const tech = row.startsWith("tech-") ? row.slice(5) : null;
  const info = tech ? { title: tech, rule: "이 기법이 쓰인 링크, 최근 공유 순서" } : ROWS[row];
  if (!info) {
    $("see-title").textContent = "찾을 수 없는 줄이에요";
    $("see-rule").textContent = "";
    $("see-body").replaceChildren();
    return;
  }
  document.title = info.title + " · Lakuna";
  $("see-title").textContent = info.title;
  $("see-rule").textContent = info.rule;
  $("see-status").textContent = "";
  const ul = node("ul", "", "gallery");
  $("see-body").replaceChildren(ul);
  if (row === "collections") {
    drawPaged(ul, collectionOrder(), collectionCard);
    if (!collectionOrder().length) $("see-status").textContent = "아직 모음이 없어요.";
    return;
  }
  if (row === "tech") {
    const p = node("p", "", "words big");
    for (const word of techWords()) {
      const a = node("a", word);
      a.href = "/see/tech-" + encodeURIComponent(word);
      p.append(a);
    }
    $("see-body").replaceChildren(p);
    return;
  }
  const list = rowLinks(row);
  if (!list.length) $("see-status").textContent = "아직 여기에 놓일 링크가 없어요.";
  if (row === "recent") {
    const items = [];
    let current = "";
    for (const link of list) {
      const m = month(lastShare(link));
      if (m !== current) items.push({ month: (current = m) });
      items.push(link);
    }
    drawPaged(ul, items, (item) => item.month ? node("li", item.month, "month")
      : linkCard(item, rowNote(row, item), "see/" + row));
  } else drawPaged(ul, list, (l) => linkCard(l, rowNote(row, l), "see/" + row));
}

/* Which page is showing. */
const PAGES = ["detail", "rows", "see", "profile", "collection", "settings"];
function showPages(...visible) {
  for (const id of PAGES) $(id).hidden = !visible.includes(id);
}
async function route() {
  const where = parseRoute();
  const version = ++viewVersion;
  if (where.kind === "auth") {
    history.replaceState(null, "", "/");
    openAuth(null, where.create);
    return route();
  }
  if (where.kind === "share") {
    history.replaceState(null, "", "/");
    await route();
    if (where.url) startShare(where.url);
    return;
  }
  if (where.kind === "missing") {
    history.replaceState(null, "", "/");
    message("찾을 수 없는 주소예요.");
    return route();
  }
  // A visitor without an account who opens the home page meets the welcome page;
  // links, people and collections open as usual.
  document.body.dataset.view = where.kind === "home" && !user ? "welcome" : where.kind;
  if (where.kind === "home") {
    showPages("detail", "rows");
    drawRows();
    return showLink(homeLink()?.id, { home: true, ctx: "see/recent" });
  }
  if (where.kind === "link") {
    showPages("detail");
    return showLink(where.id, { ctx: where.ctx });
  }
  await showLink(null);
  if (where.kind === "see") {
    showPages("see");
    showSee(where.row);
  } else if (where.kind === "profile") {
    showPages("profile");
    await showProfile(where.handle, version);
  } else if (where.kind === "collection") {
    showPages("collection");
    await showCollection(where.id, version);
  } else if (where.kind === "settings") {
    showPages("settings");
    showSettings();
  }
}

/* The link page: the work running large, an address bar over it, a narrow panel beside it. */
function showTab(name) {
  $("detail").dataset.tab = name;
  for (const tab of ["talk", "related", "info"]) {
    $("tab-" + tab).setAttribute("aria-selected", String(name === tab));
  }
}
$("tab-talk").onclick = () => showTab("talk");
$("tab-related").onclick = () => showTab("related");
$("tab-info").onclick = () => showTab("info");
function setPanel(open) {
  document.body.classList.toggle("panel-closed", !open);
  $("panel-toggle").setAttribute("aria-expanded", String(open));
  $("panel-toggle").querySelector(".chev").textContent = open ? "⟩" : "⟨";
  $("panel-toggle").title = open ? "패널 접기" : "패널 펴기";
  try {
    localStorage.setItem("panel", open ? "open" : "closed");
  } catch {}
}
try {
  setPanel(localStorage.getItem("panel") !== "closed");
} catch {
  setPanel(true);
}
$("panel-toggle").onclick = () => setPanel(document.body.classList.contains("panel-closed"));
// Full screen: only the work and its address bar.
function setImmersive(on) {
  const work = document.querySelector(".work");
  document.body.classList.toggle("immersive", on);
  $("fullscreen").title = on ? "전체화면 나가기 (Esc)" : "전체화면 (F)";
  $("fullscreen").querySelector(".tool-label").textContent = on ? "나가기" : "전체화면";
  if (on && work.requestFullscreen && !document.fullscreenElement) work.requestFullscreen().catch(() => {});
  if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
$("fullscreen").onclick = () => setImmersive(!document.body.classList.contains("immersive"));
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && document.body.classList.contains("immersive")) setImmersive(false);
});
// ← → walk the path the link was reached by; at its end → carries on into 관련.
function neighbours() {
  if (!selected) return {};
  const list = contextLinks(pathCtx);
  const i = list.findIndex((l) => l.id === selected.id);
  const prev = i > 0 ? list[i - 1] : null;
  let next = i >= 0 ? list[i + 1] : null, nextCtx = pathCtx;
  if (!next) {
    next = relatedLinks.find((l) => l.id !== selected.id) || null;
    nextCtx = "";
  }
  return { prev, next, nextCtx };
}
function drawSteps() {
  const { prev, next } = neighbours();
  $("go-prev").disabled = !prev;
  $("go-next").disabled = !next;
  $("go-prev").title = prev ? "이전: " + prev.title + " (←)" : "이전 없음";
  $("go-next").title = next ? "다음: " + next.title + " (→)" : "다음 없음";
}
function step(direction) {
  const { prev, next, nextCtx } = neighbours();
  if (direction < 0 && prev) navigate(linkHref(prev.id, pathCtx));
  if (direction > 0 && next) navigate(linkHref(next.id, nextCtx));
}
$("go-prev").onclick = () => step(-1);
$("go-next").onclick = () => step(1);
document.addEventListener("keydown", (event) => {
  if (event.target.closest?.("input, textarea, [contenteditable], dialog") || event.metaKey || event.ctrlKey || event.altKey) return;
  const onLink = ["home", "link"].includes(document.body.dataset.view) && selected;
  if (event.key === "Escape" && document.body.classList.contains("immersive")) setImmersive(false);
  else if (!onLink) return;
  else if (event.key === "f" || event.key === "F") setImmersive(!document.body.classList.contains("immersive"));
  else if (event.key === "ArrowLeft") step(-1);
  else if (event.key === "ArrowRight") step(1);
});
function stopLive() {
  $("frame").removeAttribute("src");
  $("frame").hidden = true;
  $("viewer").classList.remove("loaded");
}
// A record: the title, the address and the last picture. The way out is the address above.
function drawRecord(link, mode) {
  $("record-title").textContent = link.title;
  $("record-url").textContent = link.url.replace(/^https?:\/\//, "").replace(/\/$/, "");
  $("record-note").textContent = mode === "gone"
    ? "지난번에 열어 봤을 때 닿지 않았어요. 공유된 기록과 대화는 여기 남아요."
    : "이 사이트는 다른 곳 안에서 보여지는 걸 막아 두었어요. 위의 주소를 누르면 새 탭에서 열려요.";
  $("record-retry")?.remove();
  if (mode === "gone") {
    const b = node("button", "여기서 다시 열어 보기", "retry");
    b.id = "record-retry";
    b.type = "button";
    b.onclick = () => openLive(link);
    $("record").append(b);
  }
}
function openLive(link) {
  const frame = $("frame");
  $("record").hidden = true;
  $("viewer").dataset.mode = "live";
  frame.title = link.title;
  frame.onload = () => selected?.id === link.id && $("viewer").classList.add("loaded");
  frame.src = link.url;
  frame.hidden = false;
}
// Sharers by name in share order, the first marked; a long list folds, never into a number.
function drawSharers(link) {
  const line = $("shared-by");
  line.replaceChildren();
  const people = sharersOf(link).map((id) => profilesById.get(id)).filter(Boolean);
  $("fact-shared-row").hidden = !people.length;
  const shown = line.dataset.open === link.id ? people : people.slice(0, 3);
  shown.forEach((person, i) => {
    if (i) line.append(", ");
    const a = node("a", "@" + person.handle);
    a.href = "/@" + person.handle;
    line.append(a);
    if (i === 0 && people.length > 1) line.append(" (처음)");
  });
  if (shown.length < people.length) {
    const more = node("button", "모두 보기", "fold");
    more.type = "button";
    more.onclick = () => {
      line.dataset.open = link.id;
      drawSharers(link);
    };
    line.append(" ", more);
  }
}
const STATE_TEXT = {
  live: "실행됨",
  embed: "플레이어로 열림",
  blocked: "기록 · 다른 곳 안에서 열리지 않는 사이트",
  gone: "기록 · 지금은 닿지 않음",
};
async function showLink(id, { home = false, ctx = "" } = {}) {
  const link = id ? linksById.get(id) : null;
  const empty = home && !link && links.length === 0 && indexVersion > 0;
  $("detail").hidden = !link && !empty;
  $("detail").querySelector(".stage").hidden = !link;
  $("stage-empty").hidden = !empty;
  if (id && !link && indexVersion > 0) message("이 링크는 지금 볼 수 없어요.");
  pathCtx = ctx || "see/recent";
  if (selected?.id !== link?.id) {
    selected = link;
    stopLive();
    showTab("talk");
    if (document.body.classList.contains("immersive")) setImmersive(false);
    const player = $("player"), viewer = $("viewer");
    const mode = link ? viewMode(link) : "";
    const embed = mode === "embed" ? link.embed : null;
    player.hidden = !embed;
    viewer.dataset.kind = embed?.kind || "";
    viewer.dataset.mode = mode;
    viewer.classList.toggle("embedded", Boolean(embed));
    viewer.style.setProperty("--ratio", embed?.ratio || "");
    player.removeAttribute("src");
    $("record").hidden = !["gone", "blocked"].includes(mode);
    if (embed) {
      // Third-party file viewers get a sandbox; video players and the browser's PDF viewer refuse one.
      if (embed.kind === "video" || embed.native) player.removeAttribute("sandbox");
      else player.setAttribute("sandbox",
        "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-presentation");
      player.title = link.title + " · " + embed.provider;
      player.src = embed.src;
    } else if (mode === "live") openLive(link);
    else if (link) drawRecord(link, mode);
    relatedLinks = [];
    mentionTargets = [];
    $("related").replaceChildren();
    $("comments").replaceChildren();
    $("body").value = "";
    commentsVersion++;
  }
  selected = link;
  if (!link) {
    document.title = "Lakuna";
    return;
  }
  const sharers = sharersOf(link);
  $("report-link").hidden = !user;
  $("collect-open").hidden = !user;
  $("unshare").hidden = !user || !sharesByLink || !sharers.includes(user.id);
  drawSharers(link);
  const poster = $("poster");
  poster.hidden = true;
  poster.removeAttribute("src");
  const showPoster = (src) => {
    if (selected?.id !== link.id) return;
    poster.src = src;
    poster.hidden = false;
  };
  poster.onerror = () => {
    poster.hidden = true;
    if (!link.embed && !/^https:\/\/(api\.microlink\.io|s0\.wp\.com)\//.test(poster.src)) screenshot(link.url, showPoster);
  };
  if (link.cover_url) showPoster(link.cover_url);
  else if (!link.embed) screenshot(link.url, showPoster);
  $("title").textContent = link.title;
  const first = handleOf(sharers[0]);
  $("byline").textContent = link.credit || (first ? "@" + first : host(link.url));
  $("url-text").textContent = link.url.replace(/^https?:\/\//, "").replace(/\/$/, "");
  $("url-icon").replaceChildren(link.icon ? favicon(link, "/lakuna.svg") : "");
  $("original").href = link.url;
  $("credit").textContent = link.credit || "";
  $("fact-made-row").hidden = !link.credit;
  $("fact-added").textContent = day(sharesOf(link)[0]?.shared_at || link.created_at);
  const tech = techOf(link);
  $("fact-tech-row").hidden = !tech.length;
  $("fact-tech").replaceChildren();
  tech.slice(0, 6).forEach((word, i) => {
    if (i) $("fact-tech").append(" · ");
    const a = node("a", word);
    a.href = "/see/tech-" + encodeURIComponent(word);
    $("fact-tech").append(a);
  });
  $("fact-state").textContent = STATE_TEXT[viewMode(link)] || "";
  document.title = home ? "Lakuna" : link.title + " · Lakuna";
  drawSteps();
  await Promise.all([loadComments(), loadRelated(link)]);
}

/* 관련: where to go from here. Collections holding it, the same sharers, similar
   techniques, and the addresses mentioned in its conversation. */
function reasonText(r = {}) {
  const parts = [];
  if (r.together) parts.push(r.collection?.title ? "“" + r.collection.title + "”에 함께 담김" : "같은 모음에 함께 담김");
  if (r.tech?.length) parts.push(r.tech.join(" · "));
  if (r.terms?.length) parts.push("“" + r.terms.slice(0, 2).join("”, “") + "”");
  if (r.site && parts.length < 2) parts.push("같은 사이트");
  return parts.slice(0, 2).join(" · ");
}
function relatedRow(link, note) {
  const li = node("li", ""), a = node("a", "", "rel");
  a.href = linkHref(link.id);
  const cover = node("span", "", "cover mini");
  cover.append(node("span", "", "cover-title"));
  coverImage(cover, link);
  const text = node("span", "", "rel-text");
  text.append(node("span", link.title, "rel-title"), node("small", note || host(link.url), "quiet"));
  a.append(cover, text);
  li.append(a);
  return li;
}
let alike = [];
function drawRelated() {
  const link = selected;
  if (!link) return;
  const groups = [], seen = new Set([link.id]), order = [];
  const group = (title, rows) => {
    if (!rows.length) return;
    const section = node("section", "", "rel-group");
    const ul = node("ul", "", "rel-list");
    ul.append(...rows);
    section.append(node("h3", title, "quiet"), ul);
    groups.push(section);
  };
  const kept = collections.filter((c) => c.collection_items.some((i) => i.link_id === link.id));
  group("담긴 모음", kept.map((c) => {
    const li = node("li", ""), a = node("a", c.title, "row-title");
    a.href = "/c/" + c.id;
    const owner = profilesById.get(c.owner_id);
    li.append(a, node("small", owner ? " @" + owner.handle : "", "quiet"));
    return li;
  }));
  const take = (list, note, limit) => list.filter((l) => l && !seen.has(l.id)).slice(0, limit).map((l) => {
    seen.add(l.id);
    order.push(l);
    return relatedRow(l, typeof note === "function" ? note(l) : note);
  });
  const people = sharersOf(link).flatMap((id) => sharedByMember(id).map((l) => [l, id]));
  const byPeople = [], whose = new Map();
  for (const [l, id] of people) if (!whose.has(l.id)) {
    whose.set(l.id, id);
    byPeople.push(l);
  }
  group("같은 사람이 공유한 것", take(byPeople, (l) => "@" + (handleOf(whose.get(l.id)) || ""), 5));
  group("비슷한 기법", take(alike.map((r) => r.link), (l) => reasonText(alike.find((r) => r.link.id === l.id)?.reasons), 6));
  group("대화에서 언급된 주소", take(mentionTargets, "", 6));
  relatedLinks = order;
  $("related").replaceChildren(...groups);
  if (!groups.length) $("related").append(node("p", "아직 이어지는 링크가 없어요.", "empty"));
  drawSteps();
}
async function loadRelated(link) {
  const isCurrent = () => selected?.id === link.id;
  alike = [];
  drawRelated();
  const known = (row) => linksById.get(row.id) || decorate(row);
  try {
    let rows = await recommendations(client, link.id, linkColumns, 8);
    if (!isCurrent()) return;
    alike = rows.map((r) => ({ link: known(r.similar), reasons: r.reasons }));
    drawRelated();
    if (features.has(link.id)) return;
    // Nobody has read this page yet: read it now, and show what it connects to.
    if (await requestAnalysis(client, [link.id]) && isCurrent()) {
      rows = await recommendations(client, link.id, linkColumns, 8);
      if (!isCurrent()) return;
      alike = rows.map((r) => ({ link: known(r.similar), reasons: r.reasons }));
      drawRelated();
    }
  } catch {
    // Connections are a bonus; the other groups still show.
  }
}

$("unshare").onclick = async () => {
  const link = selected;
  if (!link || !confirm("“" + link.title + "” 공유를 취소할까요? 내 이름만 빠지고, 다른 사람의 공유나 대화가 남아 있으면 페이지는 그대로 남아요.")) return;
  try {
    const gone = await checked(client.rpc("unshare_link", { p_link: link.id }));
    message(gone ? "링크를 지웠어요." : "내 공유를 취소했어요.");
    if (gone) history.pushState(null, "", profile ? "/@" + profile.handle : "/");
    await loadIndex();
  } catch (e) {
    message(e.message);
  }
};
// Send this link on: the phone's share sheet where there is one, otherwise a copied address.
// Send something on: the phone's share sheet where there is one, otherwise the address
// with a line saying what it is, copied. Messengers draw the picture from /api/og.
async function sendOn(path, title, line) {
  const url = location.origin + path;
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      await navigator.share({ title, url });
      return;
    }
    await navigator.clipboard.writeText((line ? line + "\n" : "") + url);
    message("주소를 복사했어요. 메신저에 붙이면 미리보기가 떠요.");
  } catch (e) {
    if (e?.name !== "AbortError") message("이 주소를 복사하세요: " + url);
  }
}
$("send-link").onclick = () => {
  if (!selected) return;
  sendOn("/l/" + selected.id, selected.title, selected.title + (selected.credit ? " · " + selected.credit : ""));
};
// A 1080 × 1920 picture of this link for an Instagram story, with room left for the link sticker.
$("story-link").onclick = async () => {
  if (!selected) return;
  const link = selected;
  message("스토리 이미지를 만드는 중이에요…");
  try {
    const res = await fetch("/l/" + link.id + "/story.png");
    if (!res.ok || !res.headers.get("content-type")?.startsWith("image/")) throw Error();
    const file = new File([await res.blob()], "lakuna-" + link.id.slice(0, 8) + ".png", { type: "image/png" });
    if (navigator.canShare?.({ files: [file] }) && matchMedia("(pointer: coarse)").matches) {
      await navigator.share({ files: [file] });
    } else {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(file);
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
    message("스토리에 올리고 링크 스티커로 " + location.host + "/l/" + link.id + " 를 붙여 주세요.");
  } catch (e) {
    if (e?.name !== "AbortError") message("스토리 이미지를 만들지 못했어요.");
  }
};
$("collection-send").onclick = () => {
  const c = editingCollection;
  if (!c) return;
  const owner = $("collection-owner").textContent.trim();
  sendOn("/c/" + c.id, c.title, c.title + (owner ? " · " + owner : ""));
};
$("profile-send").onclick = () => {
  const route = parseRoute();
  if (route.kind !== "profile") return;
  const name = $("profile-name").textContent.trim();
  sendOn("/@" + route.handle, name, name);
};
async function report(commentId = null) {
  try {
    await checked(client.from("reports").insert({ link_id: selected.id, comment_id: commentId }));
    message("신고를 받았어요.");
  } catch (e) {
    message(e.message);
  }
}
$("report-link").onclick = () => report();
function action(label, fn) {
  const b = node("button", label);
  b.type = "button";
  b.onclick = async () => {
    b.disabled = true;
    try {
      await fn();
    } catch (e) {
      message(e.message);
    } finally {
      b.disabled = false;
    }
  };
  return b;
}
function commentText(comment) {
  // PostgreSQL positions count Unicode code points, including emoji, not UTF-16 units.
  const chars = Array.from(comment.body);
  const p = document.createElement("p");
  let offset = 0;
  for (const ref of comment.comment_links) {
    const end = ref.start_at + Array.from(ref.literal).length;
    p.append(chars.slice(offset, ref.start_at).join(""));
    const a = node("a", ref.literal);
    a.href = linkHref(ref.target.id);
    p.append(a);
    offset = end;
  }
  p.append(chars.slice(offset).join(""));
  return p;
}
// A sharer's own words written as they shared: within two minutes of their share.
function sharedWith(comment) {
  if (!selected || !comment.author_id) return false;
  const share = sharesOf(selected).find((s) => s.user_id === comment.author_id);
  return !!share && Math.abs(new Date(comment.created_at) - new Date(share.shared_at)) < 120e3;
}
async function loadComments() {
  if (!selected) return;
  const version = ++commentsVersion;
  const columns = "id,name,body,created_at" + (user ? ",author_id" : "");
  const sourceId = selected.id;
  const rows = await readPages(() => client.from("comments")
    .select(columns + ",comment_links(start_at,literal,target:links(" + linkColumns + "))")
    .eq("link_id", sourceId).order("created_at").order("id"));
  if (version !== commentsVersion) return;
  for (const c of rows) {
    // Only make the address the reader sees clickable when it matches the destination.
    const verifiedUrls = commentUrls(c.body);
    c.comment_links = c.comment_links.filter((ref) =>
      ref.target && verifiedUrls[ref.literal] === ref.target.url,
    ).sort((a, b) => a.start_at - b.start_at);
    for (const { target } of c.comment_links) {
      if (!linksById.has(target.id)) {
        const link = decorate(target);
        links.push(link);
        linksById.set(link.id, link);
        recentCache = null;
      }
    }
  }
  mentionTargets = rows.flatMap((c) => c.comment_links.map((ref) => linksById.get(ref.target.id))).reverse();
  drawRelated();
  $("comments").replaceChildren(
    ...rows.map((c) => {
      const el = node("div", "", "comment"),
        header = node("div", "", "comment-head"),
        mine = user && c.author_id === user.id;
      const person = profilesById.get(c.author_id);
      header.append(node("span", mine ? "나" : person ? "@" + person.handle : c.name));
      header.append(" · " + ago(c.created_at));
      if (sharedWith(c)) header.append(" · 공유하며");
      el.append(header, commentText(c));
      const tools = node("div", "", "comment-tools");
      if (mine) {
        tools.append(
          action("고치기", () => {
            editId = c.id;
            $("edit-form").elements.body.value = c.body;
            $("edit-form").querySelector(".feedback").textContent = "";
            $("editing").showModal();
          }),
          action("지우기", async () => {
            await checked(client.from("comments").delete().eq("id", c.id));
            await loadComments();
          }),
        );
      } else if (user) tools.append(action("신고", () => report(c.id)));
      if (tools.childNodes.length) el.append(tools);
      return el;
    }),
  );
  if (!rows.length) $("comments").append(node("p", "아직 대화가 없어요.", "empty"));
}
onSubmit("edit-form", async (f) => {
  const body = String(f.get("body")).trim();
  if (!body) throw Error("내용을 적어 주세요.");
  await checked(client.from("comments").update({ body, url_hints: commentUrls(body) }).eq("id", editId));
  $("editing").close();
  await loadComments();
});
onSubmit("compose", async () => {
  if (!user) return openAuth();
  const body = $("body").value.trim();
  if (!body) throw Error("내용을 적어 주세요.");
  await checked(
    client.from("comments").insert({ link_id: selected.id, body, url_hints: commentUrls(body) }),
  );
  $("body").value = "";
  talkTimes.set(selected.id, new Date().toISOString());
  await loadComments();
});

/* Sharing: +, a paste anywhere, or the phone's share sheet. One field. */
let shareCheck = 0, shareTarget = null;
function shareDialog(prefill = "") {
  $("share-form").reset();
  $("share-form").elements.url.value = prefill;
  $("share-form").querySelector(".feedback").textContent = "";
  inspectShare();
  $("sharing").showModal();
  if (!prefill) $("share-url").focus();
  else $("share-body").focus();
}
const startShare = (prefill = "") => (user ? shareDialog(prefill) : openAuth(() => shareDialog(prefill)));
$("share-open").onclick = () => startShare();
// What the pasted address is: new (with its title and picture), already here, or already yours.
async function inspectShare() {
  const version = ++shareCheck;
  const raw = $("share-url").value;
  const card = $("share-card");
  let url;
  try {
    url = normalizeUrl(raw);
  } catch {
    shareTarget = null;
    card.hidden = true;
    $("share-note").hidden = true;
    $("share-open-existing").hidden = true;
    $("share-submit").hidden = false;
    $("share-submit").textContent = "공유";
    return;
  }
  if (isShortLink(url)) {
    const landed = (await linkPreview(url)).url;
    if (version !== shareCheck) return;
    try {
      if (landed) url = normalizeUrl(landed);
    } catch {}
  }
  const key = keyOf(url);
  const existing = links.find((l) => l.key === key);
  const mine = !!(existing && user && sharersOf(existing).includes(user.id));
  shareTarget = { url: existing ? existing.url : url, existing, mine };
  card.hidden = false;
  $("share-cover").hidden = true;
  $("share-open-existing").hidden = !existing;
  $("share-note").hidden = mine;
  $("share-submit").hidden = mine;
  $("share-submit").textContent = existing ? "나도 공유" : "공유";
  if (existing) {
    const first = sharesOf(existing)[0];
    const who = first && handleOf(first.user_id);
    $("share-state").textContent = mine ? "이미 공유하신 링크예요" : "이미 있는 링크예요";
    $("share-card-title").textContent = existing.title;
    $("share-card-meta").textContent = "처음 공유 " + (who ? "@" + who + ", " : "") + day(first?.shared_at || existing.created_at);
    $("share-open-existing").href = linkHref(existing.id);
    $("share-open-existing").textContent = mine ? "열기" : "그냥 열기";
    $("share-open-existing").className = mine ? "primary" : "quiet";
    $("share-body").placeholder = "한마디 (선택). 이 링크의 대화에 ‘공유하며’로 남아요.";
    if (existing.cover_url) showShareCover(existing.cover_url);
    return;
  }
  $("share-state").textContent = "";
  $("share-card-title").textContent = "읽는 중…";
  $("share-card-meta").textContent = host(url);
  $("share-body").placeholder = "한마디 (선택)";
  const preview = await linkPreview(url);
  if (version !== shareCheck) return;
  $("share-card-title").textContent = preview.title || host(url);
  if (preview.cover) showShareCover(preview.cover);
}
function showShareCover(src) {
  const img = $("share-cover");
  img.onerror = () => (img.hidden = true);
  img.onload = () => (img.hidden = false);
  img.src = src;
}
let shareTimer;
$("share-url").addEventListener("input", () => {
  clearTimeout(shareTimer);
  shareTimer = setTimeout(inspectShare, 250);
});
$("share-open-existing").addEventListener("click", () => $("sharing").close());
// Paste a web address anywhere outside a text field and it is ready to share.
document.addEventListener("paste", (event) => {
  if (event.target.closest?.("input, textarea, [contenteditable], dialog[open]")) return;
  const text = (event.clipboardData?.getData("text") || "").trim();
  if (!/^(https?:\/\/)?[^\s/]+\.[^\s]{2,}$/i.test(text) || text.length > 2048) return;
  try {
    normalizeUrl(text);
  } catch {
    return;
  }
  event.preventDefault();
  startShare(text);
});
// Sharing a URL takes you straight to its page, where it is already running.
async function shareUrl(target, body = "") {
  // Read the page's own title and preview image so the link arrives complete.
  const card = target.existing ? {} : await linkPreview(target.url);
  const id = await checked(
    client.rpc("share_link_with_mentions", {
      p_mentions: commentUrls(body),
      p_url: target.url,
      // Without a readable title the database names the link after its host.
      p_title: card.title || "",
      p_cover: card.cover || null,
      p_body: body.trim(),
    }),
  );
  // Read the page now so its title and cover replace the placeholders within seconds.
  const reading = target.existing ? null : requestAnalysis(client, [id]);
  history.pushState(null, "", linkHref(id));
  await loadIndex();
  window.scrollTo(0, 0);
  message(target.existing ? "나도 공유했어요. 방금 공유됨 맨 앞에 놓였어요." : "공유했어요. 여기서 바로 실행돼요.");
  if (reading && await reading) await loadIndex();
}
onSubmit("share-form", async (f) => {
  await inspectShare();
  if (!shareTarget) throw Error("주소를 붙여넣어 주세요.");
  if (shareTarget.mine) {
    $("sharing").close();
    return navigate(linkHref(shareTarget.existing.id));
  }
  await shareUrl(shareTarget, String(f.get("body")));
  $("sharing").close();
});

client.auth.onAuthStateChange((event, session) => {
  if (
    event === "INITIAL_SESSION" ||
    event === "SIGNED_OUT" ||
    user?.id !== session?.user.id
  ) {
    user = session?.user;
    updateAccount();
    setTimeout(
      () =>
        loadIndex().catch((e) => {
          message("링크를 불러오지 못했어요. " + e.message);
        }),
      0,
    );
  }
});

/* People and collections. */
async function showProfile(handle, version) {
  const member = profilesByHandle.get(handle);
  $("profile-status").textContent = "";
  $("profile-settings").hidden = !member || !user || user.id !== member.user_id;
  if (!member) {
    $("profile-name").textContent = "@" + handle;
    $("profile-handle").textContent = "";
    $("profile-bio").textContent = "";
    $("profile-links").replaceChildren();
    $("profile-collections").hidden = true;
    $("profile-status").textContent = "아직 아무도 쓰지 않는 핸들이에요.";
    document.title = "@" + handle + " · Lakuna";
    return;
  }
  document.title = displayName(member) + " · Lakuna";
  $("profile-name").textContent = displayName(member);
  $("profile-handle").textContent = "@" + member.handle;
  $("profile-bio").textContent = member.bio || "";
  // Each link by this person's own share date, not by when anyone first shared it.
  const shared = sharedByMember(member.user_id);
  const dates = new Map(shared.map((l) => [l.id, sharesOf(l).find((s) => s.user_id === member.user_id)?.shared_at]));
  drawPaged($("profile-links"), shared, (l) => linkCard(l, day(dates.get(l.id) || l.created_at), "@" + member.handle));
  $("profile-status").textContent = shared.length ? "" : "아직 공유한 링크가 없어요.";
  const theirs = collections.filter((c) => c.owner_id === member.user_id)
    .sort((a, b) => collectionTime(b).localeCompare(collectionTime(a)));
  $("collection-list").replaceChildren(...theirs.map(collectionCard));
  $("profile-collections").hidden = theirs.length === 0;
}
async function showCollection(id, version) {
  $("collection-status").textContent = "불러오는 중…";
  $("collection-links").replaceChildren();
  const rows = await checked(client.from("collections")
    .select("id,owner_id,title,description,created_at,collection_items(link_id,added_at)")
    .eq("id", id).limit(1));
  if (version !== viewVersion) return;
  const collection = rows[0];
  $("collection-play").hidden = true;
  if (!collection) {
    $("collection-title").textContent = "모음";
    $("collection-owner").textContent = "";
    $("collection-note").textContent = "";
    $("collection-edit-open").hidden = true;
    $("collection-delete").hidden = true;
    $("collection-status").textContent = "이 모음은 볼 수 없어요.";
    return;
  }
  // Keep the walk (← →) in step with what is on screen.
  const i = collections.findIndex((c) => c.id === collection.id);
  if (i >= 0) collections[i] = collection;
  else collections.push(collection);
  editingCollection = collection;
  document.title = collection.title + " · Lakuna";
  $("collection-title").textContent = collection.title;
  $("collection-note").textContent = collection.description || "";
  const owner = profilesById.get(collection.owner_id);
  const ownerLine = $("collection-owner");
  ownerLine.replaceChildren();
  if (owner) {
    const a = node("a", "@" + owner.handle);
    a.href = "/@" + owner.handle;
    ownerLine.append("모은 사람 ", a);
  }
  const mine = user && user.id === collection.owner_id;
  $("collection-edit-open").hidden = !mine;
  $("collection-delete").hidden = !mine;
  const held = collectionLinks(collection);
  const ctx = "c/" + collection.id;
  if (held.length) {
    $("collection-play").hidden = false;
    $("collection-play").href = linkHref(held[0].id, ctx);
  }
  drawPaged($("collection-links"), held, (l) => {
    const li = linkCard(l, "", ctx);
    if (mine) {
      li.append(action("빼기", async () => {
        await checked(client.from("collection_items").delete()
          .eq("collection_id", collection.id).eq("link_id", l.id));
        await route();
      }));
    }
    return li;
  });
  $("collection-status").textContent = held.length ? "" : "아직 빈 모음이에요.";
}
$("collection-edit-open").onclick = () => {
  const form = $("collection-form");
  form.reset();
  form.elements.title.value = editingCollection.title;
  form.elements.description.value = editingCollection.description || "";
  form.querySelector(".feedback").textContent = "";
  $("collection-editing").showModal();
};
onSubmit("collection-form", async (f) => {
  await checked(client.from("collections").update({
    title: String(f.get("title")).trim(),
    description: String(f.get("description")).trim() || null,
  }).eq("id", editingCollection.id));
  $("collection-editing").close();
  await route();
});
$("collection-delete").onclick = async () => {
  const target = editingCollection;
  if (!confirm("“" + target.title + "” 모음을 지울까요? 담긴 링크는 그대로 남아요.")) return;
  try {
    await checked(client.from("collections").delete().eq("id", target.id));
    collections = collections.filter((c) => c.id !== target.id);
    navigate(profile ? "/@" + profile.handle : "/");
  } catch (e) {
    message(e.message);
  }
};

// Saving a link is the same gesture whether the work is yours or someone else's.
async function drawCollectChoices() {
  const list = $("collect-list");
  list.replaceChildren(node("li", "불러오는 중…", "quiet"));
  collections = await loadCollections();
  const linkId = selected.id;
  const mine = collections.filter((c) => c.owner_id === user.id);
  list.replaceChildren(...mine.map((c) => {
    const held = c.collection_items.some((i) => i.link_id === linkId);
    const li = node("li", "");
    const title = node("a", c.title, "row-title");
    title.href = "/c/" + c.id;
    title.onclick = () => $("collecting").close();
    li.append(title, action(held ? "빼기" : "담기", async () => {
      if (held) {
        await checked(client.from("collection_items").delete()
          .eq("collection_id", c.id).eq("link_id", linkId));
      } else {
        await checked(client.from("collection_items")
          .insert({ collection_id: c.id, link_id: linkId }));
      }
      await drawCollectChoices();
      drawRelated();
    }));
    return li;
  }));
  if (!mine.length) list.replaceChildren(node("li", "아직 모음이 없어요.", "quiet"));
}
$("collect-open").onclick = async () => {
  if (!user || !selected) return;
  $("collect-form").reset();
  $("collect-form").querySelector(".feedback").textContent = "";
  $("collecting").showModal();
  try {
    await drawCollectChoices();
  } catch (e) {
    $("collect-form").querySelector(".feedback").textContent = e.message;
  }
};
onSubmit("collect-form", async (f) => {
  const [collection] = await checked(client.from("collections")
    .insert({ title: String(f.get("title")).trim() }).select("id"));
  await checked(client.from("collection_items")
    .insert({ collection_id: collection.id, link_id: selected.id }));
  $("collect-form").reset();
  await drawCollectChoices();
  drawRelated();
});

/* Settings: profile, account, and logging out at the very bottom. */
function showSettings() {
  document.title = "설정 · Lakuna";
  if (!user) {
    $("settings").hidden = true;
    openAuth(() => route());
    return;
  }
  const form = $("profile-form");
  form.reset();
  const meta = user.user_metadata || {};
  form.elements.handle.value = profile?.handle || meta.handle || "";
  form.elements.name.value = profile?.name ||
    [meta.first_name, meta.last_name].filter(Boolean).join(" ").slice(0, 60);
  form.elements.bio.value = profile?.bio || "";
  $("profile-form-title").textContent = profile ? "프로필" : "프로필 만들기";
  form.querySelector(".feedback").textContent = "";
  $("account-email").textContent = user.email || "";
}
onSubmit("profile-form", async (f) => {
  const row = {
    handle: normalizeHandle(f.get("handle")),
    name: String(f.get("name")).trim() || null,
    bio: String(f.get("bio")).trim() || null,
  };
  try {
    if (profile) await checked(client.from("profiles").update(row).eq("user_id", user.id));
    else await checked(client.from("profiles").insert(row));
  } catch (err) {
    throw Error(err.code === "23505" ? "이미 쓰이고 있는 핸들이에요." : err.message);
  }
  await loadProfiles();
  updateAccount();
  $("profile-form").querySelector(".feedback").textContent = "저장했어요.";
});
$("log-out").onclick = async () => {
  if (!confirm("로그아웃할까요?")) return;
  try {
    await checked(client.auth.signOut({ scope: "local" }));
    await navigate("/");
    message("로그아웃했어요.");
  } catch (e) {
    message(e.message);
  }
};
