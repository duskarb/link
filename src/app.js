import archive from "./archive.json";
const archiveByUrl = new Map(archive.map((work) => [work.url, work]));
import { createClient } from "@supabase/supabase-js";
import { INVITE_SUBJECT, PASTE_HINT, inviteHtml, inviteText } from "./invite-mail.js";
import {
  commentUrls, embedFor, frameSandbox, frameUrl, isScreenshotPlaceholder, isShortLink, knownToRefuseFrames, linkKey, normalizeUrl,
  renderedScreenshotUrl, screenshotUrl,
} from "./links.js";
import { hasPlaceholderTitle, linkPreview } from "./preview.js";
import { recommendations, requestAnalysis } from "./similar.js";
import { mixFeed, seeded, newSeed, keepOrder, shuffle } from "./mix.js";
import { displayName, normalizeHandle } from "./profiles.js";

// `npm run dev` shows a sample world (src/dev) next to the database's own rows, so the site is
// never empty while building it: 121 sites, and members who share, re-share, talk and keep
// collections. It stays in the browser; VITE_SAMPLES=off turns it off. ?as=<handle> acts as
// one of the sample members (see src/dev/fake-rest.js).
const SAMPLES = import.meta.env.DEV && import.meta.env.VITE_SAMPLES !== "off";
const sampleRows = SAMPLES
  ? import("./dev/samples.js").then((m) => m.sampleLinks(), () => [])
  : Promise.resolve([]);
const sampleLayer = SAMPLES ? import("./dev/fake-rest.js") : null;
if (sampleLayer && new URLSearchParams(location.search).has("as")) {
  sampleLayer.then((m) => m.actAs(new URLSearchParams(location.search).get("as")));
}
// Without the project's address and key nothing can load. Say so on the page rather than leave
// it blank under the top bar.
if (!import.meta.env.VITE_SUPABASE_URL || !import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY) {
  document.querySelector("main").innerHTML = '<section class="page-head"><h1>Lakuna cannot reach its database</h1>' +
    '<p class="quiet">Copy <code>.env.example</code> to <code>.env.local</code>, fill in VITE_SUPABASE_URL and ' +
    'VITE_SUPABASE_PUBLISHABLE_KEY, then restart <code>npm run dev</code> (or build again).</p></section>';
  throw Error("Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY: see .env.example.");
}
/* Visit statistics: Google Analytics (G-V4EKDMHSPG), on the live site only, so local development
   and preview deployments stay out of the numbers. Page views follow the address as it changes
   (GA's enhanced measurement of browser history). The site still shows no counts to anyone;
   these are for the operator. Google signals and ad personalisation are off, and events carry
   no personal details: no email, name, handle or invitation code. */
const GA_ID = "G-V4EKDMHSPG";
window.dataLayer = window.dataLayer || [];
function gtag() {
  window.dataLayer.push(arguments);
}
if (import.meta.env.PROD && /(^|\.)lakuna\.app$/.test(location.hostname)) {
  const script = document.createElement("script");
  script.async = true;
  script.src = "https://www.googletagmanager.com/gtag/js?id=" + GA_ID;
  document.head.append(script);
  gtag("js", new Date());
  gtag("config", GA_ID, { allow_google_signals: false, allow_ad_personalization_signals: false });
}
const track = (event, details = {}) => gtag("event", event, details);
const client = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  sampleLayer ? { global: { fetch: (...args) => sampleLayer.then((m) => m.sampleFetch()(...args)) } } : undefined,
);
const SAMPLE_ONLY = "This is a local sample, not in the database. Share it to talk about it or save it.";
const $ = (id) => document.getElementById(id);
const node = (tag, text, cls) => {
  const el = document.createElement(tag);
  el.textContent = text;
  if (cls) el.className = cls;
  return el;
};
let noticeTimer;
// An invitation link opened during this visit; sign-up uses it.
let pendingInvite = sessionStorage.getItem("invite") || "";
const message = (text) => {
  $("notice").textContent = text;
  clearTimeout(noticeTimer);
  if (text) noticeTimer = setTimeout(() => ($("notice").textContent = ""), 6000);
};
const host = (url) => new URL(url).hostname.replace(/^www\./, "");
function day(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", d.getFullYear() === new Date().getFullYear()
    ? { month: "long", day: "numeric" } : { year: "numeric", month: "long", day: "numeric" });
}
function ago(iso) {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + "m ago";
  if (s < 86400) return Math.floor(s / 3600) + "h ago";
  if (s < 172800) return "yesterday";
  return day(iso);
}
const month = (iso) => new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "long" });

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
  // link_id -> ids of its closest works, most alike first (link_similar), for the mix.
  alikePairs = new Map(),
  mixCache = null,
  // Home shows the mix or the plain time order; the choice is kept in this browser.
  feedOrder = readFeedOrder(),
  // The path the open link was reached by: "see/<row>", "c/<id>" or "@handle".
  pathCtx = "see/recent",
  relatedLinks = [],
  mentionTargets = [],
  editingCollection = null,
  // New notices: null when Activity is not available (logged out, or no notifications table yet).
  unread = null,
  unreadAsked = 0,
  // Notices that were new when Activity opened: they keep their mark while you stay on the page.
  freshNotices = new Set(),
  // Likes: false once the likes table is found missing, so the heart stays hidden.
  likesReady = true,
  // The links you liked, newest like first, for your own profile and for ← → from it.
  likedLinks = [];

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
      feedback.textContent = err.message || "Please try again.";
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
  if (path === "/activity") return { kind: "activity" };
  if ((m = path.match(/^\/invite\/([A-Za-z0-9-]{4,32})$/))) return { kind: "invite", code: m[1].toUpperCase() };
  if (path === "/login" || path === "/signup") return { kind: "auth", create: path === "/signup" };
  if (path === "/share") {
    const text = [params.get("url"), params.get("text"), params.get("title")].join(" ");
    return { kind: "share", url: text.match(/https?:\/\/\S+/)?.[0] || "" };
  }
  return { kind: "missing" };
}
// Set by navigate: the route about to be drawn was reached by moving, not by a data reload.
let entering = false;
async function navigate(href, replace = false) {
  if (replace) history.replaceState(null, "", href);
  else {
    history.replaceState({ ...history.state, readingY: window.scrollY }, "");
    history.pushState(null, "", href);
  }
  frameNav.sync();
  message("");
  entering = true;
  await route();
  window.scrollTo(0, 0);
}
// Links inside the site move without reloading the page.
document.addEventListener("click", (event) => {
  const anchor = event.target.closest?.("a[href]");
  if (!anchor || event.defaultPrevented || event.button !== 0 || anchor.target ||
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const url = new URL(anchor.href, location.href);
  // Files, the API and the static pages outside the app (public/manifesto.html) load as pages.
  if (url.origin !== location.origin || /\.\w+$/.test(url.pathname) || url.pathname.startsWith("/api/") ||
      url.pathname === "/manifesto") return;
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
  $("auth-title").textContent = create ? "Sign up" : "Log in";
  $("auth-submit").textContent = create ? "Sign up" : "Log in";
  $("switch-lead").textContent = create ? "Already a member?" : "New here?";
  $("switch").textContent = create ? "Log in" : pendingInvite ? "Create an account" : "Ask for an invite";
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
  // Accounts are made only from an invitation link; without one, the way in is to ask.
  if (create && !pendingInvite) return askForInvite();
  afterLogin = next;
  authMode(create);
  if (!$("auth").open) $("auth").showModal();
}
$("switch").onclick = () => {
  if (signup || pendingInvite) authMode(!signup);
  else askForInvite();
};
document.querySelectorAll(".reveal").forEach((button) => {
  button.onclick = () => {
    const input = button.previousElementSibling;
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    button.setAttribute("aria-pressed", String(show));
    button.setAttribute("aria-label", show ? "Hide password" : "Show password");
  };
});
$("welcome-login").onclick = () => openAuth();
$("welcome-login-again").onclick = () => openAuth();
$("welcome-ask").onclick = () => askForInvite();
// The first screen ends in a pointer to what comes after it.
const scrollToPart = (el) => el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
$("welcome-more").onclick = () => scrollToPart(document.querySelector("#welcome .welcome-section:not([hidden])"));
document.querySelectorAll("[data-scroll-to]").forEach((b) => (b.onclick = () => scrollToPart($(b.dataset.scrollTo))));
$("foot-ask").onclick = () => askForInvite();
$("foot-login").onclick = () => openAuth();
/* Lakuna opens by invitation link only. The link's code is kept for the visit, out of sight,
   and goes with the sign-up; without a link, a visitor leaves an address and waits. */
function keepInvite(code) {
  pendingInvite = code || "";
  if (code) sessionStorage.setItem("invite", code);
  else sessionStorage.removeItem("invite");
}
async function askForInvite() {
  if ($("auth").open) $("auth").close();
  if (location.pathname !== "/") {
    history.pushState(null, "", "/");
    await route();
  }
  scrollTo({ top: 0, behavior: "smooth" });
  $("request-form").elements.email.focus({ preventScroll: true });
}
// Leaving an address to be invited, from the welcome page or the wall.
function requestForm(formId, feedbackId) {
  $(formId).addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $(formId).elements.email.value.trim();
    const { error } = await client.from("invite_requests").insert({ email });
    $(feedbackId).textContent = error
      ? "That did not go through. Try again in a little while."
      : "Thank you. We will write when there is room.";
    if (!error) {
      $(formId).reset();
      track("invite_request", { place: formId === "wall-request" ? "wall" : "welcome" });
    }
  });
}
requestForm("request-form", "invite-feedback");
requestForm("wall-request", "wall-feedback");
async function signUp(form) {
  const email = String(form.get("email")).trim(),
    password = String(form.get("password"));
  const first = String(form.get("first_name")).trim(),
    last = String(form.get("last_name")).trim();
  if (!first || !last) throw Error("Enter your first and last name.");
  const handle = normalizeHandle(form.get("handle"));
  if (password !== String(form.get("confirm"))) throw Error("The passwords do not match.");
  if (!form.get("terms")) throw Error("Accept the Terms and Privacy Policy to continue.");
  const invite = pendingInvite;
  const spent = "This invitation link has no places left. Ask the person who sent it for another.";
  if (!invite) throw Error("Lakuna opens by invitation. Open the invitation link you were sent.");
  // Before the invite migration is applied there is no check to call; the database still decides.
  const { data: inviteOk, error: inviteError } = await client.rpc("invite_valid", { p_code: invite });
  if (!inviteError && !inviteOk) throw Error(spent);
  const available = await checked(client.rpc("handle_available", { p_handle: handle }));
  if (!available) throw Error("@" + handle + " is taken. Try another handle.");
  // The database turns this into a profile when the account is created.
  let result;
  try {
    result = await checked(
      client.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: location.origin,
          data: {
            first_name: first,
            last_name: last,
            handle,
            invite,
            terms_accepted: true,
            newsletter: Boolean(form.get("newsletter")),
          },
        },
      }),
    );
  } catch (e) {
    // The database refuses an account without a working invite; Auth reports it generically.
    if (/database error/i.test(e.message || "")) throw Error(spent);
    throw e;
  }
  keepInvite("");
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
        "Check your email to confirm your address, then log in.";
      track("sign_up", { confirm: "email" });
      return;
    }
    track("sign_up");
  } else {
    await checked(client.auth.signInWithPassword({
      email: String(form.get("email")).trim(),
      password: String(form.get("password")),
    }));
    track("login");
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
  if (!user) {
    $("invite-open").hidden = true;
    drawNudge(null);
  }
  drawUnread(user ? unread : null);
  $("signup-link").hidden = !!user;
  $("compose").hidden = !user;
  $("login-comment").hidden = !!user;
  const me = $("me");
  me.hidden = !user;
  if (user) {
    me.textContent = profile ? "@" + profile.handle : "Set up your profile";
    me.href = profile ? "/@" + profile.handle : "/settings";
  }
}
async function syncSession() {
  const { session } = await checked(client.auth.getSession());
  user = session?.user;
  unreadAsked = 0;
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
// note_id is the comment a sharer wrote as they shared (migration 20261124150000_share_notes.sql);
// until that is applied the shares are read without it.
async function loadShares() {
  const read = (columns) => readPages(() => client.from("link_shares").select(columns)
    .order("shared_at").order("link_id"));
  try {
    const rows = await read("link_id,user_id,shared_at,note_id").catch(() => read("link_id,user_id,shared_at"));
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
// Each work's closest works from the page reader, for the mix's "alike" slots.
async function loadAlikePairs() {
  try {
    const rows = await readPages(() => client.from("link_similar").select("link_id,similar_id")
      .order("link_id").order("score", { ascending: false }).order("similar_id"));
    const map = new Map();
    for (const row of rows) {
      if (!map.has(row.link_id)) map.set(row.link_id, []);
      map.get(row.link_id).push(row.similar_id);
    }
    return map;
  } catch {
    return new Map();
  }
}
// collection_items.position is the keeper's order (migration 20261125120000_collection_order.sql).
// Until that is applied the column is missing: read without it, in the order added.
let placedItems = true;
const collectionColumns = () =>
  "id,owner_id,title,description,created_at,collection_items(link_id,added_at" + (placedItems ? ",position" : "") + ")";
async function readCollections(read) {
  try {
    return await read(collectionColumns());
  } catch (e) {
    if (!placedItems || !/position/.test(e.message)) throw e;
    placedItems = false;
    return await read(collectionColumns());
  }
}
async function loadCollections() {
  try {
    return await readCollections((columns) => readPages(() => client.from("collections")
      .select(columns).order("created_at", { ascending: false }).order("id")));
  } catch {
    return [];
  }
}
async function loadIndex() {
  const version = ++indexVersion;
  const [result, , seen, shared, talk, kept, alike, samples] = await Promise.all([
    readPages(() => client.from("links").select(linkColumns)
      .order("created_at", { ascending: false }).order("id", { ascending: false })),
    loadProfiles(),
    loadFeatures(),
    loadShares(),
    loadTalkTimes(),
    loadCollections(),
    loadAlikePairs(),
    sampleRows,
  ]);
  if (version !== indexVersion) return;
  links = withSamples(result.map(decorate), samples.map(decorate));
  linksById = new Map(links.map((l) => [l.id, l]));
  features = seen;
  sharesByLink = shared;
  talkTimes = talk;
  collections = kept;
  alikePairs = alike;
  recentCache = null;
  updateAccount();
  updateGate();
  drawTour();
  drawLookAround();
  fillMissingCards().catch(() => {});
  await route();
}
// A sample gives way to a real link to the same page.
function withSamples(real, samples) {
  if (!samples.length) return real;
  const taken = new Set(real.map((l) => l.key));
  return [...real, ...samples.filter((l) => !taken.has(l.key))]
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
}
/* A new member's first step: share one website before anything else opens. */
function hasShared() {
  if (!user) return true;
  if (sharesByLink) return [...sharesByLink.values()].some((list) => list.some((s) => s.user_id === user.id));
  return links.some((l) => l.shared_by === user.id);
}
function updateGate() {
  const gated = !hasShared();
  document.body.classList.toggle("gated", gated);
  if (gated && !$("first-form").elements.url.value) setTimeout(() => $("first-form").elements.url.focus(), 0);
  if (!gated) refreshInvites();
}
$("first-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = $("first-form").querySelector("button");
  const feedback = $("first-feedback");
  let url;
  try {
    url = normalizeUrl($("first-form").elements.url.value.trim());
  } catch {
    feedback.textContent = "That does not look like a web address.";
    return;
  }
  button.disabled = true;
  feedback.textContent = "Reading the page…";
  try {
    const existing = links.find((l) => l.key === keyOf(url) && !l.sample);
    await shareUrl({ url: existing ? existing.url : url, existing, mine: false });
    feedback.textContent = "";
    $("first-form").reset();
  } catch (err) {
    feedback.textContent = err.message || "That did not go through. Try again.";
  } finally {
    button.disabled = false;
  }
});
$("first-logout").onclick = async () => {
  await client.auth.signOut();
  location.assign("/");
};

/* Invitations. A member gets one link once three websites are shared; five people can join
   with it. The top bar always says where a member stands: how many places are left, or how
   many shares until the link opens. */
let invites = null;
const placesLeft = (c) => c.left ?? (c.used ? 0 : 1);
// The state of a member's invitations, from my_invites, in the words the interface uses.
function inviteStanding(data) {
  if (!data) return null;
  const link = data.codes.find((c) => placesLeft(c) > 0) || data.codes[0] || null;
  if (!link) {
    const need = Math.max(0, data.needed - data.shared);
    return {
      state: "locked", shared: Math.min(data.shared, data.needed), needed: data.needed, need,
      status: "Invitations open after " + data.needed + " shared websites",
      note: "You have shared " + Math.min(data.shared, data.needed) + ". Share " + need + " more and you get one link that five people can join with.",
      badge: Math.min(data.shared, data.needed) + "/" + data.needed,
      title: "Share " + need + " more " + (need === 1 ? "website" : "websites") + " to invite people",
    };
  }
  const left = placesLeft(link), uses = link.uses ?? 1;
  const url = location.origin + "/invite/" + link.code;
  return left
    ? { state: "open", link, url, left, uses,
        status: left + " of " + uses + (uses === 1 ? " place" : " places") + " left",
        note: "Send this link to the people you would like here. Anyone who opens it can join until the places are gone.",
        badge: String(left), title: left + (left === 1 ? " invitation" : " invitations") + " left" }
    : { state: "used", link, url, left, uses,
        status: "All " + uses + (uses === 1 ? " place is" : " places are") + " taken",
        note: "Everyone your link had room for has joined.",
        badge: "", title: "Invite people" };
}
// Until the database can answer (my_invites needs the link_shares table), count shares here so a
// member still sees how far they are from a link. With three shared, only the database can hand one out.
function invitesFromHere() {
  const shared = links.filter((l) => sharersOf(l).includes(user.id)).length;
  return shared < 3 ? { shared, needed: 3, codes: [] } : null;
}
async function refreshInvites() {
  if (!user) return;
  const { data, error } = await client.rpc("my_invites");
  invites = error ? invitesFromHere() : data;
  const button = $("invite-open");
  button.hidden = !invites;
  const standing = inviteStanding(invites);
  if (!standing) return;
  const badge = $("invite-left");
  badge.textContent = standing.badge;
  badge.hidden = !standing.badge;
  badge.classList.toggle("badge-quiet", standing.state === "locked");
  button.title = standing.title;
  button.setAttribute("aria-label", "Invite people: " + standing.title);
  drawNudge(standing);
}
// Places are taken on other people's screens, so look again whenever this tab comes back.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && invites) refreshInvites();
});
// After a share, until the link opens: how many more it takes.
function towardsInvites() {
  const standing = inviteStanding(invites);
  if (standing?.state !== "locked" || !standing.need) return "";
  return " " + standing.need + " more and you can invite five people.";
}
/* From the moment the link opens until it is put to use (copied, sent, or a place taken) or
   closed, a small bar stays at the foot of the screen so it cannot be missed. */
const usedKey = (standing) => "invite-used:" + standing.link.code;
function drawNudge(standing) {
  const waiting = user && standing?.state === "open" && standing.left === standing.uses &&
    !localStorage.getItem(usedKey(standing));
  $("invite-nudge").hidden = !waiting;
  document.body.classList.toggle("nudged", Boolean(waiting));
  if (waiting) {
    $("invite-nudge-more").textContent = " " +
      (standing.uses === 1 ? "One person" : standing.uses + " people") + " can join with it.";
  }
}
function markInviteUsed() {
  const standing = inviteStanding(invites);
  if (standing?.link) localStorage.setItem(usedKey(standing), "1");
  drawNudge(standing);
}
$("invite-nudge-open").onclick = () => $("invite-open").click();
// Closed once, it stays closed; Invite in the top bar still shows the places left.
$("invite-nudge-close").onclick = () => {
  markInviteUsed();
  track("invite_nudge_close");
};
// A row of marks: places left on the link, or websites shared towards it.
function drawMeter(list, filled, total) {
  list.replaceChildren(...Array.from({ length: Math.min(total, 10) }, (_, i) => {
    const mark = node("li", "");
    if (i < filled) mark.dataset.on = "";
    return mark;
  }));
}
$("invite-open").onclick = async () => {
  await refreshInvites();
  const standing = inviteStanding(invites);
  if (!standing) return;
  $("inviting-status").textContent = standing.status;
  $("inviting-note").textContent = standing.note;
  if (standing.state === "locked") drawMeter($("inviting-meter"), standing.shared, standing.needed);
  else drawMeter($("inviting-meter"), standing.left, standing.uses);
  $("inviting-link").hidden = standing.state !== "open";
  $("inviting-copy").textContent = shareVerb();
  if (standing.url) $("inviting-url").value = standing.url;
  // Where the main button already opens the share sheet, a second way to it would only repeat it.
  $("inviting-send").hidden = standing.state !== "open" || !navigator.share || usesSheet();
  $("inviting-share").hidden = standing.state !== "locked";
  $("inviting").showModal();
  // With a pointer the link is ready to copy; on phones a selection only gets in the way.
  if (standing.state === "open" && matchMedia("(pointer: fine)").matches) $("inviting-url").select();
};
// The words that go with an invitation in a message, before its address.
const INVITE_LINE = "You’re invited to Lakuna, where people share websites and talk about them. Join with this link:";
async function passInvite(url, place, button) {
  try {
    const done = await passOn({ title: "You’re invited to Lakuna", text: INVITE_LINE, url, copied: url });
    if (done === "dismissed") return;
    markInviteUsed();
    if (done === "shared") return track("invite_link_send", { place });
    button.textContent = "Copied";
    track("invite_link_copy", { place });
  } catch {
    return "failed";
  }
}
$("inviting-copy").onclick = async () => {
  if (await passInvite($("inviting-url").value, "dialog", $("inviting-copy")) === "failed") $("inviting-url").select();
};
$("inviting-send").onclick = () =>
  navigator.share({ title: "You’re invited to Lakuna", text: INVITE_LINE, url: $("inviting-url").value })
    .then(() => {
      markInviteUsed();
      track("invite_link_send", { place: "dialog" });
    }, () => {});
$("inviting-share").onclick = () => {
  $("inviting").close();
  startShare();
};
// Links shared before titles and covers were read from the page still carry the host name
// and no image. Read them through /api/preview while someone browses, a few at a time, and
// ask the analyser to store the result.
const cardRequests = new Set();
async function fillMissingCards() {
  const todo = links.filter((l) => !l.sample && !cardRequests.has(l.id) && (!l.cover_url || hasPlaceholderTitle(l)))
    .slice(0, 4);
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
    else slot.remove();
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
// A screenshot service visits the page over https, from abroad. For an http-only site that
// cannot run here (raventower.kr), that visit lands on its host's 403 page, and the capture
// would show that error behind the card. Such a site keeps its plain title card instead.
async function siteScreenshot(link, onReady) {
  if (plainHttp(link) && (await checkFrame(link)) === "blocked") return;
  screenshot(link.url, onReady);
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
      siteScreenshot(l, (src) => {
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
    timer = setTimeout(async () => {
      // A site that refuses frames would only show the browser's refusal inside the card.
      if (viewMode(link) !== "live" || (await checkFrame(link)) === "blocked" || !a.matches(":hover")) return;
      if (liveCard && liveCard !== stop) liveCard();
      liveCard = stop;
      const frame = document.createElement("iframe");
      frame.className = "live-frame";
      frame.title = "";
      frame.tabIndex = -1;
      frame.setAttribute("aria-hidden", "true");
      frame.sandbox = frameSandbox(link.url, location.origin).replace(/ allow-(popups|modals)\S*/g, "");
      frame.referrerPolicy = "no-referrer";
      frame.loading = "eager";
      frame.style.setProperty("--scale", String(cover.clientWidth / 1280));
      frame.onload = () => liveCard === stop && setTimeout(() => liveCard === stop && cover.classList.add("playing"), 250);
      frame.src = frameUrl(link.url);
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
// The welcome page's lower half: How it works shows stills of the real screens (public/welcome/);
// after it, the links shared lately, drawn here.
let tourDrawn = false;
// A still card for the welcome page: the cover, the title and where it lives. Nothing runs.
// A comment's author as a visitor may see it: the handle when it is known, never the
// placeholder the database gives a comment without a name.
function commentAuthor(c) {
  const person = profilesById.get(c.author_id);
  if (person) return "@" + person.handle;
  return !c.name || /^Reader [0-9a-f]{4}$/i.test(c.name) ? "A member" : c.name;
}
function tourCard(l) {
  const li = node("li", ""), a = node("a", "", "tour-card");
  a.href = linkHref(l.id);
  const cover = node("span", "", "cover");
  cover.append(node("span", l.title, "cover-title"));
  coverImage(cover, l);
  const who = handleOf(sharersOf(l).at(-1));
  a.append(cover, node("span", l.title), node("span", [who ? "@" + who : host(l.url), ago(lastShare(l))].join(" · "), "tour-who"));
  li.append(a);
  return li;
}
async function drawTour() {
  if (user || tourDrawn || !links.length) return;
  tourDrawn = true;
  // What was shared lately, after How it works: the newest works, each with who brought it and when.
  const newest = recentOrder();
  $("tour-links").replaceChildren(...newest.slice(0, 12).map(tourCard));
  $("tour-lately").hidden = !newest.length;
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
  return who ? "@" + who + " shared it again" : "";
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
// A collection is walked in its keeper's order; works never placed (all of them, until the
// keeper reorders, and any saved after) follow in the order they were added.
const placed = (i) => (Number.isInteger(i.position) ? i.position : Infinity);
const collectionLinks = (c) => [...c.collection_items]
  .sort((a, b) => placed(a) - placed(b) || a.added_at.localeCompare(b.added_at))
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
/* The mix (src/mix.js): fresh shares, and between them works alike to the one before, older
   ones by chance, ones being talked about and ones just saved. A new mix each time home (or
   /see/mix) is entered; within that visit the order holds, through paging, opening a work and
   coming back to it, and reloads of the data underneath. */
let mixSeed = newSeed();
function newMix() {
  mixSeed = newSeed();
  mixCache = null;
}
function alikeOf(link, random) {
  const out = [], why = "Like “" + link.title + "”";
  const add = (l) => l && l.id !== link.id && out.push({ link: l, why });
  for (const id of alikePairs.get(link.id) || []) add(linksById.get(id));
  // Saved together by someone, then the same techniques: likeness without the page reader.
  for (const c of collections) {
    if (c.collection_items.some((i) => i.link_id === link.id)) {
      for (const i of shuffle(c.collection_items, random)) add(linksById.get(i.link_id));
    }
  }
  const tech = techOf(link);
  if (tech.length) for (const l of shuffle(links, random)) if (techOf(l).some((t) => tech.includes(t))) add(l);
  return out;
}
function mixOrder() {
  const recent = recentOrder();
  if (mixCache?.base === recent) return mixCache.order;
  const talk = rowLinks("talk").map((l) => ({ link: l, why: "Comment " + ago(talkTimes.get(l.id)) }));
  const saved = collections.flatMap((c) => c.collection_items.map((i) => ({ ...i, title: c.title })))
    .sort((a, b) => b.added_at.localeCompare(a.added_at))
    .map((i) => ({ link: linksById.get(i.link_id), why: "Saved to “" + i.title + "”" }));
  let order = mixFeed({ recent, talk, kept: saved, alikeOf, random: seeded(mixSeed) });
  // The data changed during this visit: keep what is already on screen where it is.
  if (mixCache?.seed === mixSeed) order = keepOrder(mixCache.order, order, recent);
  mixCache = { base: recent, seed: mixSeed, order, why: new Map(order.map((x) => [x.link.id, x.why])) };
  return order;
}
const mixReason = (link) => (mixOrder(), mixCache.why.get(link.id) || "");
function readFeedOrder() {
  try {
    const kept = localStorage.getItem("feed-order");
    return kept === "recent" || kept === "collections" ? kept : "mix";
  } catch {
    return "mix";
  }
}
const ROWS = {
  mix: { title: "Mixed", rule: "The newest shares, and between them works alike to the one before, older ones by chance, ones being talked about and ones just saved. A new mix each visit." },
  recent: { title: "Just shared", rule: "In order of the latest share. Sharing again brings a link to the front." },
  talk: { title: "Conversations going on", rule: "By the latest comment" },
  collections: { title: "Collections lately", rule: "By the latest link added" },
  tech: { title: "Walk by technique", rule: "Techniques read from the pages" },
  again: { title: "From the archive", rule: "A few older links, different each visit" },
  records: { title: "Gone, but kept", rule: "They no longer open here, but what was shared and said stays." },
};
function rowLinks(row) {
  if (row === "mix") return mixOrder().map((x) => x.link);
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
// The welcome page's Look around lists a row only once there is something to look at in it:
// a row of one or two makes the site look emptier than it is. Rows open by themselves as the
// archive grows. Just shared always shows; every row's own address keeps working.
const ROW_SHOWS_FROM = 3;
function rowSize(row) {
  if (row === "collections") return collectionOrder().length;
  if (row === "tech") return techWords().length;
  return rowLinks(row).length;
}
function drawLookAround() {
  for (const a of document.querySelectorAll('.foot-col a[href^="/see/"]')) {
    const row = a.getAttribute("href").slice(5);
    a.hidden = row !== "recent" && rowSize(row) < ROW_SHOWS_FROM;
  }
}
function rowNote(row, link) {
  if (row === "mix") return mixReason(link) || reshareNote(link);
  if (row === "recent") return reshareNote(link);
  if (row === "talk") return "Comment " + ago(talkTimes.get(link.id));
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
  if (ctx === "liked") return likedLinks;
  return [];
}
function collectionCard(c, line = "") {
  const li = node("li", ""), a = node("a", "", "item");
  a.href = "/c/" + c.id;
  const cover = node("span", "", "cover stack");
  cover.append(node("span", c.title, "cover-title"));
  // The cover is the work its keeper put first.
  const [first] = collectionLinks(c);
  if (first) coverImage(cover, first);
  const owner = profilesById.get(c.owner_id);
  const caption = node("span", "", "caption-row");
  caption.append(node("strong", c.title, "caption"));
  a.append(cover, caption, node("small", line || (owner ? "@" + owner.handle : ""), "source"));
  li.append(a);
  return li;
}

/* Home: a feed in the order things were last shared. Only the item in the middle of the
   screen runs; the others show their picture, and a frame is taken away once it leaves. */
function feedItem(link) {
  const li = node("li", "", "feed-item");
  li.dataset.id = link.id;
  const row = feedOrder === "mix" ? "mix" : "recent";
  const href = linkHref(link.id, "see/" + row);
  const box = node("span", "", "cover feed-frame");
  if (link.embed) box.dataset.kind = link.embed.kind;
  if (["blocked", "gone"].includes(viewMode(link))) box.dataset.record = "";
  box.append(node("span", link.title, "cover-title"));
  coverImage(box, link);
  const open = node("a", "", "feed-open");
  open.href = href;
  open.setAttribute("aria-label", "Open " + link.title);
  open.append(box);
  const foot = node("div", "", "feed-foot");
  const title = node("a", "", "feed-title");
  title.href = href;
  if (link.icon) title.append(favicon(link));
  title.append(node("span", link.title));
  const first = sharesOf(link)[0];
  const who = first && handleOf(first.user_id);
  // In the mix, a work that is not a fresh share says why it is here, first.
  const why = row === "mix" ? mixReason(link) : "";
  const meta = [why, link.credit, reshareNote(link) || (who ? "@" + who : ""), ago(lastShare(link))].filter(Boolean).join(" · ");
  const text = node("div", "", "feed-text");
  text.append(title, node("p", meta, "quiet"));
  // The feed is for looking: conversation and sending live on the link's own page.
  foot.append(text);
  li.append(open, foot);
  return li;
}
function drawFeed(target = $("feed-list")) {
  let list = target;
  if (target.tagName !== "UL") {
    list = node("ul", "", "feed");
    target.replaceChildren(list);
  }
  const home = target === $("feed-list");
  if (home) drawFeedTabs();
  if (home && feedOrder === "collections") {
    const kept = collectionOrder();
    drawPaged(list, kept, feedCollection, 8);
    if (!kept.length) list.append(node("li", "No collections yet. Save a work from its page to start one.", "quiet"));
    return;
  }
  const items = home && feedOrder === "mix" ? mixOrder().map((x) => x.link) : recentOrder();
  drawPaged(list, items, feedItem, 8);
  if (!items.length && target === $("feed-list")) {
    list.append(node("li", "Nothing shared yet. Paste a link anywhere on this page to share the first one.", "quiet"));
  }
}
/* Collections on home: the same frame as a work, holding the collection's first three works in
   its keeper's order (the first large, the next two beside), then the title, the keeper's note
   and whose it is. Cards come latest addition first, as in Collections lately. No count of
   works: the pictures say enough. */
function feedCollection(c) {
  const li = node("li", "", "feed-item feed-collection");
  const href = "/c/" + c.id;
  const box = node("span", "", "cover feed-frame feed-mosaic");
  const front = collectionLinks(c).slice(0, 3);
  box.dataset.count = String(front.length);
  if (!front.length) box.append(node("span", c.title, "cover-title"));
  for (const link of front) {
    const tile = node("span", "", "cover mosaic-tile");
    if (["blocked", "gone"].includes(viewMode(link))) tile.dataset.record = "";
    tile.append(node("span", link.title, "cover-title"));
    coverImage(tile, link);
    box.append(tile);
  }
  const open = node("a", "", "feed-open");
  open.href = href;
  open.setAttribute("aria-label", "Open the collection " + c.title);
  open.append(box);
  const title = node("a", "", "feed-title");
  title.href = href;
  title.append(node("span", c.title));
  const text = node("div", "", "feed-text");
  text.append(title);
  const note = (c.description || "").replace(/\s+/g, " ").trim();
  if (note) text.append(node("p", note, "feed-note"));
  const owner = profilesById.get(c.owner_id);
  const meta = [owner ? "@" + owner.handle : "", "Updated " + ago(collectionTime(c))].filter(Boolean).join(" · ");
  text.append(node("p", meta, "quiet"));
  const foot = node("div", "", "feed-foot");
  foot.append(text);
  li.append(open, foot);
  return li;
}
// Mixed | Just shared | Collections above the feed: the same tabs as beside a link.
function drawFeedTabs() {
  for (const button of document.querySelectorAll("#feed-tabs [data-order]")) {
    button.setAttribute("aria-selected", String(button.dataset.order === feedOrder));
    button.onclick = () => {
      if (feedOrder === button.dataset.order) return;
      feedOrder = button.dataset.order;
      if (feedOrder === "mix") newMix();
      try {
        localStorage.setItem("feed-order", feedOrder);
      } catch {}
      drawFeed();
      scrollTo({ top: 0 });
    };
  }
}
// One row expanded. 방금 공유됨 expanded is the only full record in time order, by month.
function showSee(row) {
  const tech = row.startsWith("tech-") ? row.slice(5) : null;
  const info = tech ? { title: tech, rule: "Links using this technique, latest share first" } : ROWS[row];
  if (!info) {
    $("see-title").textContent = "No such row";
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
    if (!collectionOrder().length) $("see-status").textContent = "No collections yet.";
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
  if (!list.length) $("see-status").textContent = "Nothing here yet.";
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
const PAGES = ["detail", "feed", "see", "profile", "collection", "settings", "activity", "wall"];
function showPages(...visible) {
  for (const id of PAGES) $(id).hidden = !visible.includes(id);
}
async function route() {
  const where = parseRoute();
  // Entering home or /see/mix anew deals a new mix; coming back to it (Back, Forward) and
  // reloads of the data keep the one already on screen.
  if (entering && (where.kind === "home" || (where.kind === "see" && where.row === "mix"))) newMix();
  entering = false;
  const version = ++viewVersion;
  if (where.kind !== "activity") {
    freshNotices.clear();
    refreshActivity().catch(() => {});
  }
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
    message("That page does not exist.");
    return route();
  }
  // A visitor without an account who opens the home page meets the welcome page;
  // links, people and collections open as usual.
  document.body.dataset.view = where.kind === "home" && !user ? "welcome" : where.kind;
  if (where.kind === "invite") {
    await showLink(null);
    return showInvite(where.code);
  }
  if (where.kind === "home") {
    showPages("feed");
    await showLink(null);
    document.title = "Lakuna";
    return drawFeed();
  }
  if (where.kind === "link") {
    if (walled(where.id)) {
      showPages("wall");
      await showLink(null);
      return drawWall(where.id);
    }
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
  } else if (where.kind === "activity") {
    showPages("activity");
    await showActivity(version);
  }
}

/* The link page: the work running large, an address bar over it, a narrow panel beside it. */
function showTab(name) {
  $("detail").dataset.tab = name;
  for (const tab of ["talk", "related"]) {
    $("tab-" + tab).setAttribute("aria-selected", String(name === tab));
  }
}
$("tab-talk").onclick = () => showTab("talk");
$("tab-related").onclick = () => showTab("related");
function setPanel(open) {
  document.body.classList.toggle("panel-closed", !open);
  $("panel-toggle").setAttribute("aria-expanded", String(open));
  $("panel-toggle").title = open ? "Hide panel" : "Show panel";
  $("panel-toggle").setAttribute("aria-label", $("panel-toggle").title);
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
/* Phones and tablets show a website as its picture. A whole site running in a small frame on a
   phone rarely works: it cannot keep storage, it lays itself out for a desktop, and it catches
   the scroll. So the page opens still, like Are.na; Open site takes it to the browser, and
   Run here runs it full screen. Players (YouTube, Docs, Figma and the rest) still play in place. */
const stillScreen = matchMedia("(max-width: 800px)");
function drawStill(link) {
  $("viewer").dataset.mode = "still";
  $("still-open").href = link.url;
  $("still").hidden = false;
  // If the site turns out to refuse frames, Run here would only show the browser's refusal.
  checkFrame(link).then((frame) => {
    if (frame === "blocked" && selected?.id === link.id && !document.body.classList.contains("immersive")) showRefusal(link);
  });
}
async function runHere(link) {
  $("still").hidden = true;
  // From here the site is starting: the opening line shows while its address is checked too.
  $("record").hidden = true;
  $("viewer").dataset.mode = "live";
  const frame = await checkFrame(link);
  if (selected?.id !== link.id) return;
  if (frame === "blocked") return showRefusal(link);
  if (stillScreen.matches) setImmersive(true);
  openLive(link);
}
$("still-run").onclick = () => {
  if (!selected) return;
  track("run_here");
  runHere(selected);
};
$("still-open").addEventListener("click", () => track("open_site"));
stillScreen.addEventListener("change", () => {
  if (!selected || viewMode(selected) !== "live" || document.body.classList.contains("immersive")) return;
  if (stillScreen.matches) {
    stopLive();
    drawStill(selected);
  } else {
    $("still").hidden = true;
    openChecked(selected);
  }
});
function setImmersive(on) {
  const work = document.querySelector(".work");
  document.body.classList.toggle("immersive", on);
  $("fullscreen").title = on ? "Leave full screen (Esc)" : "Full screen (F)";
  $("fullscreen").setAttribute("aria-label", $("fullscreen").title);
  $("fullscreen").querySelector("use").setAttribute("href", on ? "#i-shrink" : "#i-expand");
  if (on && work.requestFullscreen && !document.fullscreenElement) work.requestFullscreen().catch(() => {});
  if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  // On a phone, leaving full screen stops the site and goes back to its picture.
  if (!on && stillScreen.matches && selected && viewMode(selected) === "live") {
    stopLive();
    drawStill(selected);
  }
}
$("fullscreen").onclick = () => {
  // On a phone showing the picture, full screen means running it.
  if (!$("still").hidden && selected) return runHere(selected);
  setImmersive(!document.body.classList.contains("immersive"));
};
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
  // The next link on this path, as a plain link in the panel; → and ← on the keyboard walk it too.
  const { next, nextCtx } = neighbours();
  $("go-next").hidden = !next;
  if (!next) return;
  $("go-next").href = linkHref(next.id, nextCtx);
  $("go-next").title = "Next link (→)";
  $("next-title").textContent = next.title;
}
function step(direction) {
  const { prev, next, nextCtx } = neighbours();
  if (direction < 0 && prev) navigate(linkHref(prev.id, pathCtx));
  if (direction > 0 && next) navigate(linkHref(next.id, nextCtx));
}
$("go-next").onclick = (e) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  e.preventDefault();
  step(1);
};
document.addEventListener("keydown", (event) => {
  if (event.target.closest?.("input, textarea, [contenteditable], dialog") || event.metaKey || event.ctrlKey || event.altKey) return;
  const onLink = ["home", "link"].includes(document.body.dataset.view) && selected;
  if (event.key === "Escape" && document.body.classList.contains("immersive")) setImmersive(false);
  else if (!onLink) return;
  else if (event.key === "f" || event.key === "F") setImmersive(!document.body.classList.contains("immersive"));
  else if (event.key === "ArrowLeft") step(-1);
  else if (event.key === "ArrowRight") step(1);
});
/* A frame that is sent to a second address adds an entry to the browser's history, so Back
   would only take the frame back (a blank work) and a second Back would leave the page.
   Each address therefore gets a fresh frame, whose first load replaces its empty page. */
function freshFrame(id, src, sandbox) {
  const old = $(id);
  const frame = old.cloneNode(false);
  frame.removeAttribute("src");
  // The sandbox is read when the frame starts loading, so it is set before the address.
  if (sandbox) frame.setAttribute("sandbox", sandbox);
  if (src) frame.src = src;
  old.replaceWith(frame);
  return frame;
}
function stopLive() {
  freshFrame("frame").hidden = true;
  $("viewer").classList.remove("loaded", "opened");
  frameNav.stop();
}
/* Back and forward inside a running site. The site is another origin, so its own history cannot
   be read or moved from here; but its pages are entries in this tab's history, the same ones the
   browser's Back walks. So the buttons call history.back() and forward(), and are only lit while
   the newest entries are known to be the site's: history.length grows when the site opens a page
   (a new document or its own pushState), and each new frame starts at zero. A page change the
   browser's own buttons make inside the site can only be seen as a load that adds nothing, and is
   taken as a step back, the way it is nearly always made. */
const frameNav = (() => {
  let back = 0, ahead = 0, length = 0, settled = 0, ours = 0, oursTimer = 0, poll = 0, live = null;
  const draw = () => {
    $("frame-nav").hidden = !live;
    $("frame-back").disabled = !live || back < 1;
    $("frame-forward").disabled = !live || ahead < 1;
  };
  // A page the site opens by itself in its first second (a redirect to /en/, say) is its start.
  const grow = () => {
    const now = history.length;
    if (now > length && live) {
      if (settled && Date.now() > settled) {
        back += now - length;
        ahead = 0;
      }
      draw();
    }
    length = now;
  };
  const loaded = () => {
    if (!settled) {
      settled = Date.now() + 1000;
      length = history.length;
      return;
    }
    const before = length;
    grow();
    if (history.length > before) return;
    // A load that added nothing: our own step, or one the browser's buttons made.
    if (ours) ours--;
    else if (back > 0) {
      back--;
      ahead++;
    }
    draw();
  };
  const go = (step) => {
    if (step < 0 ? back < 1 : ahead < 1) return;
    back += step;
    ahead -= step;
    ours++;
    // A step inside a page that moves by pushState sends no load; stop waiting for one.
    clearTimeout(oursTimer);
    oursTimer = setTimeout(() => (ours = 0), 1500);
    draw();
    history.go(step);
  };
  $("frame-back").onclick = () => go(-1);
  $("frame-forward").onclick = () => go(1);
  return {
    start(frame) {
      live = frame;
      back = ahead = ours = settled = 0;
      length = history.length;
      frame.addEventListener("load", () => live === frame && loaded());
      clearInterval(poll);
      // pushState inside the site sends no event out of the frame; its history.length is the sign.
      poll = setInterval(() => live === frame && grow(), 500);
      draw();
    },
    stop() {
      live = null;
      clearInterval(poll);
      draw();
    },
    // Lakuna's own pushState: an entry that is not the site's.
    sync() {
      length = history.length;
    },
  };
})();
// A record: the title, the address and the last picture. The way out is the address above.
function drawRecord(link, mode) {
  $("record-title").textContent = link.title;
  $("record-url").textContent = link.url.replace(/^https?:\/\//, "").replace(/\/$/, "");
  $("record-note").textContent = mode === "gone"
    ? "This page could not be reached when we last looked. What was shared stays here."
    : plainHttp(link)
      ? "This site is served over plain http only, so it cannot run inside Lakuna. Open it in a new tab from the address above."
      : "This site does not let other pages show it. Open it in a new tab from the address above.";
  $("record-retry")?.remove();
  if (mode === "gone") {
    const b = node("button", "Try it here", "link quiet retry");
    b.id = "record-retry";
    b.type = "button";
    b.onclick = () => runHere(link);
    $("record").append(b);
  }
}
/* Before running a site the analyser has not recorded, ask /api/frame whether it lets other
   sites show it. A refusal (X-Frame-Options or CSP frame-ancestors) shows as a record; an
   answer that does not come in time lets the site run, as before. One question per address. */
const frameChecks = new Map();
function checkFrame(link) {
  const known = features.get(link.id)?.frame;
  // For an http:// link the analyser read the plain http page, but the frame asks for it over
  // https, which such a site may not answer: only /api/frame's https check can say it is open.
  if (known === "blocked" || (known && !plainHttp(link))) return Promise.resolve(known);
  if (!frameChecks.has(link.url)) {
    frameChecks.set(link.url, fetch("/api/frame?url=" + encodeURIComponent(link.url), { signal: AbortSignal.timeout(4000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.frame || null, () => null));
  }
  return frameChecks.get(link.url).then((frame) => {
    if (frame) features.set(link.id, { ...(features.get(link.id) || {}), frame });
    return frame;
  });
}
const plainHttp = (link) => /^http:/i.test(link.url);
function showRefusal(link) {
  stopLive();
  $("still").hidden = true;
  $("viewer").dataset.mode = "blocked";
  $("record").hidden = false;
  drawRecord(link, "blocked");
  // A capture already shown before the check answered may be the host's error page.
  if (plainHttp(link) && /^https:\/\/(api\.microlink\.io|s0\.wp\.com)\//.test($("poster").src)) $("poster").hidden = true;
}
// Desktop: run the site once it is known not to refuse.
function openChecked(link) {
  checkFrame(link).then((frame) => {
    if (selected?.id !== link.id) return;
    if (frame === "blocked") showRefusal(link);
    else openLive(link);
  });
}
function openLive(link) {
  $("record").hidden = true;
  $("viewer").dataset.mode = "live";
  const frame = freshFrame("frame", frameUrl(link.url), frameSandbox(link.url, location.origin));
  frame.title = link.title;
  frameNav.start(frame);
  const reveal = () => selected?.id === link.id && $("frame") === frame && $("viewer").classList.add("loaded");
  // The opening sign stays until the site says it has loaded, or 8 seconds at most.
  const opened = () => selected?.id === link.id && $("frame") === frame && $("viewer").classList.add("opened");
  $("viewer").classList.remove("opened");
  frame.onload = () => {
    reveal();
    opened();
  };
  setTimeout(opened, 8000);
  // The load event waits for everything the site pulls in (a video player, a slow image), and on
  // a cold visit that can take far longer than the site needs to draw. Waiting for it left the
  // picture up as if the site never ran, so the site shows after a short wait either way.
  setTimeout(reveal, 2500);
  frame.hidden = false;
}
// Sharers by name in share order, the first marked; a long list folds, never into a number.
function drawSharers(link) {
  const line = $("shared-by");
  line.replaceChildren();
  const people = sharersOf(link).map((id) => profilesById.get(id)).filter(Boolean);
  const shown = line.dataset.open === link.id ? people : people.slice(0, 3);
  shown.forEach((person, i) => {
    if (i) line.append(", ");
    const a = node("a", "@" + person.handle);
    a.href = "/@" + person.handle;
    line.append(a);
    if (i === 0 && people.length > 1) line.append(" (first)");
  });
  if (shown.length < people.length) {
    const more = node("button", "show all", "link quiet");
    more.type = "button";
    more.onclick = () => {
      line.dataset.open = link.id;
      drawSharers(link);
    };
    line.append(" ", more);
  }
  if (people.length) line.append(" shared");
}
async function showLink(id, { home = false, ctx = "" } = {}) {
  const link = id ? linksById.get(id) : null;
  const empty = home && !link && links.length === 0 && indexVersion > 0;
  $("detail").hidden = !link && !empty;
  $("detail").querySelector(".stage").hidden = !link;
  $("stage-empty").hidden = !empty;
  if (id && !link && indexVersion > 0) message("This link is unavailable.");
  pathCtx = ctx || "see/recent";
  if (selected?.id !== link?.id) {
    selected = link;
    stopLive();
    showTab("talk");
    if (document.body.classList.contains("immersive")) setImmersive(false);
    $("still").hidden = true;
    const player = freshFrame("player"), viewer = $("viewer");
    const mode = link ? viewMode(link) : "";
    const embed = mode === "embed" ? link.embed : null;
    player.hidden = !embed;
    viewer.dataset.kind = embed?.kind || "";
    viewer.dataset.mode = mode;
    viewer.classList.toggle("embedded", Boolean(embed));
    viewer.style.setProperty("--ratio", embed?.ratio || "");
    $("record").hidden = !["gone", "blocked"].includes(mode);
    if (embed) {
      // Third-party file viewers get a sandbox; video players and the browser's PDF viewer refuse one.
      if (embed.kind === "video" || embed.native) player.removeAttribute("sandbox");
      else player.setAttribute("sandbox",
        "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-presentation");
      player.title = link.title + " · " + embed.provider;
      player.src = embed.src;
    } else if (mode === "live") {
      if (stillScreen.matches) drawStill(link);
      else openChecked(link);
    }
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
  drawLike(link);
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
    if (!link.embed && !/^https:\/\/(api\.microlink\.io|s0\.wp\.com)\//.test(poster.src)) siteScreenshot(link, showPoster);
  };
  if (link.cover_url) showPoster(link.cover_url);
  else if (!link.embed) siteScreenshot(link, showPoster);
  $("title").textContent = link.title;
  $("url-text").textContent = link.url.replace(/^https?:\/\//, "").replace(/\/$/, "");
  $("url-icon").replaceChildren(link.icon ? favicon(link, "/lakuna.svg") : "");
  $("original").href = link.url;
  $("credit").textContent = link.credit || "";
  $("fact-added").textContent = day(sharesOf(link)[0]?.shared_at || link.created_at);
  $("more").hidden = !user;
  $("more").open = false;
  document.title = home ? "Lakuna" : link.title + " · Lakuna";
  drawSteps();
  await Promise.all([loadComments(), loadRelated(link)]);
}

/* Likes: a heart that tells whoever shared a link it reached you (migration
   20261202090000_likes.sql). Only you see your own heart; the link's sharers hear of it under
   Activity and see who liked it on their own link page. No count is shown to anyone. Until the
   migration is applied the reads fail and the heart stays hidden. */
function paintLike(on) {
  const button = $("like");
  button.setAttribute("aria-pressed", on ? "true" : "false");
  button.setAttribute("aria-label", on ? "Liked" : "Like");
  button.title = on ? "Liked · tap to take it back" : "Like · lets whoever shared it know";
}
async function drawLike(link) {
  const button = $("like"), line = $("liked-by");
  button.hidden = true;
  line.hidden = true;
  line.replaceChildren();
  if (!user || !likesReady) return;
  const mine = sharersOf(link).includes(user.id);
  const [{ data, error }, likers] = await Promise.all([
    client.from("likes").select("link_id").eq("link_id", link.id).eq("user_id", user.id).limit(1),
    mine ? client.rpc("link_likers", { p_link: link.id }) : Promise.resolve({ data: [] }),
  ]);
  if (selected?.id !== link.id) return;
  if (error) {
    likesReady = false;
    return;
  }
  paintLike(data.length > 0);
  button.hidden = false;
  drawLikers(link, likers.error ? [] : likers.data || []);
}
// On your own link page: who liked it, newest first, by name; never a number.
function drawLikers(link, people) {
  const line = $("liked-by");
  line.replaceChildren();
  line.hidden = !people.length;
  if (!people.length) return;
  const shown = line.dataset.open === link.id ? people : people.slice(0, 3);
  line.append("Liked by ");
  shown.forEach((person, i) => {
    if (i) line.append(i === shown.length - 1 && shown.length === people.length ? " and " : ", ");
    const a = node("a", person.name?.trim() || "@" + person.handle);
    a.href = "/@" + person.handle;
    line.append(a);
  });
  if (shown.length < people.length) {
    const more = node("button", "and others", "link quiet");
    more.type = "button";
    more.onclick = () => {
      line.dataset.open = link.id;
      drawLikers(link, people);
    };
    line.append(" ", more);
  }
}
$("like").onclick = async () => {
  const link = selected, button = $("like");
  if (!link || !user) return;
  const on = button.getAttribute("aria-pressed") !== "true";
  paintLike(on);
  button.disabled = true;
  const { error } = on
    ? await client.from("likes").insert({ link_id: link.id })
    : await client.from("likes").delete().eq("link_id", link.id).eq("user_id", user.id);
  button.disabled = false;
  if (error && error.code !== "23505") {
    if (selected?.id === link.id) paintLike(!on);
    message(error.message || "Could not save that. Try again.");
    return;
  }
  if (on) track("like");
  likedLinks = on ? [link, ...likedLinks.filter((l) => l.id !== link.id)] : likedLinks.filter((l) => l.id !== link.id);
};

/* 관련: where to go from here. Collections holding it, the same sharers, similar
   techniques, and the addresses mentioned in its conversation. */
function reasonText(r = {}) {
  const parts = [];
  if (r.together) parts.push(r.collection?.title ? "Saved together in “" + r.collection.title + "”" : "Saved together in a collection");
  if (r.terms?.length) parts.push("“" + r.terms.slice(0, 2).join("”, “") + "”");
  if (r.site && parts.length < 2) parts.push("Same site");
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
  group("In collections", kept.map((c) => {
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
  // One list: the same people's links, then alike ones, then addresses from the conversation,
  // then (for a link with few connections) what was shared lately. Each with a small why.
  group("More like this", [
    ...take(byPeople, (l) => "@" + (handleOf(whose.get(l.id)) || ""), 4),
    ...take(alike.map((r) => r.link), (l) => reasonText(alike.find((r) => r.link.id === l.id)?.reasons), 5),
    ...take(mentionTargets, "In the conversation", 4),
  ]);
  if (order.length < 4) {
    const fill = take(recentOrder().filter((l) => viewMode(l) !== "gone"), (l) => ago(lastShare(l)), 6 - order.length);
    if (groups.length > (kept.length ? 1 : 0)) groups.at(-1).querySelector("ul").append(...fill);
    else group("More like this", fill);
  }
  relatedLinks = order;
  $("related").replaceChildren(...groups);
  drawSteps();
}
async function loadRelated(link) {
  const isCurrent = () => selected?.id === link.id;
  alike = [];
  drawRelated();
  const known = (row) => linksById.get(row.id) || decorate(row);
  try {
    if (link.sample) return;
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
  if (!link || !confirm("Remove your share of “" + link.title + "”? Only your name is taken off; the page stays while anyone else shares it or has talked there.")) return;
  try {
    const gone = await checked(client.rpc("unshare_link", { p_link: link.id }));
    message(gone ? "Removed." : "Your share is removed.");
    if (gone) history.pushState(null, "", profile ? "/@" + profile.handle : "/");
    await loadIndex();
  } catch (e) {
    message(e.message);
  }
};
/* Passing a page on. Phones and tablets open their share sheet (KakaoTalk, Messages and the rest);
   elsewhere the address is copied. Each button says which it will do and what it carries, so
   nobody has to guess what "Share" sends. Messengers draw the picture from /api/og. */
const usesSheet = () => Boolean(navigator.share) && matchMedia("(pointer: coarse)").matches;
const shareVerb = () => (usesSheet() ? "Share" : "Copy");
// "shared", "copied" or "dismissed" (the sheet was closed); throws when neither could be done.
async function passOn({ title, text, url, copied = url }) {
  if (usesSheet()) {
    const data = { title, text, url };
    if (!navigator.canShare || navigator.canShare(data)) {
      try {
        await navigator.share(data);
        return "shared";
      } catch (e) {
        if (e?.name === "AbortError") return "dismissed";
      }
    }
  }
  await navigator.clipboard.writeText(copied);
  return "copied";
}
function labelSends() {
  const verb = shareVerb();
  $("profile-send").textContent = verb + " profile link";
  $("collection-send").textContent = verb + " collection link";
  $("send-link").title = verb + " link to this page";
  $("send-link").setAttribute("aria-label", $("send-link").title);
  $("inviting-copy").textContent = verb;
  for (const b of document.querySelectorAll(".invite-copy")) b.textContent = verb + " link";
}
labelSends();
matchMedia("(pointer: coarse)").addEventListener("change", labelSends);
async function sendOn(path, title, line, button) {
  const url = location.origin + path;
  try {
    const done = await passOn({ title, text: line && line !== title ? line : undefined, url, copied: (line ? line + "\n" : "") + url });
    if (done !== "copied") return;
    message("Link copied. Paste it anywhere; messengers show its preview.");
    // Text buttons say it too, for a moment, where the eye already is.
    if (button && !button.classList.contains("ib")) {
      button.textContent = "Copied";
      setTimeout(labelSends, 2000);
    }
  } catch {
    message("Copy this address: " + url);
  }
}
// A sharer sends the link by way of their shares: whoever opens it reads their note first,
// Next walks what else they shared, and a visitor can walk all of it (see walled).
$("send-link").onclick = () => {
  if (!selected) return;
  const mine = user && profile && sharersOf(selected).includes(user.id);
  sendOn(linkHref(selected.id, mine ? "@" + profile.handle : ""), selected.title, selected.title + (selected.credit ? " · " + selected.credit : ""));
};
$("collection-send").onclick = () => {
  const c = editingCollection;
  if (!c) return;
  const owner = $("collection-owner").textContent.trim();
  sendOn("/c/" + c.id, c.title, c.title + (owner ? " · " + owner : ""), $("collection-send"));
};
$("profile-send").onclick = () => {
  const route = parseRoute();
  if (route.kind !== "profile") return;
  const name = $("profile-name").textContent.trim();
  sendOn("/@" + route.handle, name, name, $("profile-send"));
};
async function report(commentId = null) {
  if (selected?.sample) return message(SAMPLE_ONLY);
  try {
    await checked(client.from("reports").insert({ link_id: selected.id, comment_id: commentId }));
    message("Report received.");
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
/* Words said while sharing. Several people can share one link, and each may leave a note as
   they do. The notes open the conversation, one per sharer in the order they shared, so a
   second sharer's reason is not buried under talk that came before it; the sharer whose
   path you came by (?in=@handle, which is how a sharer's Share sends the link) comes first.
   A share records its note (note_id, migration 20261124150000_share_notes.sql), which
   visitors can read too. Before that, a sharer's comment within two minutes of their share
   counts; only members see those, as visitors cannot read who wrote a comment. */
function shareNotes(rows) {
  if (!selected) return [];
  const byId = new Map(rows.map((c) => [c.id, c]));
  const shares = sharesOf(selected);
  const recorded = shares.some((s) => "note_id" in s);
  const notes = shares.map((share) => {
    const comment = recorded ? byId.get(share.note_id)
      : rows.find((c) => c.author_id === share.user_id
        && Math.abs(new Date(c.created_at) - new Date(share.shared_at)) < 120e3);
    return comment && { share, comment };
  }).filter(Boolean);
  const via = pathCtx.startsWith("@") ? profilesByHandle.get(pathCtx.slice(1).toLowerCase())?.user_id : null;
  return [...notes.filter((n) => n.share.user_id === via), ...notes.filter((n) => n.share.user_id !== via)];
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
  const notes = shareNotes(rows);
  const said = new Set(notes.map((n) => n.comment.id));
  const talk = rows.filter((c) => !said.has(c.id));
  const opening = node("div", "", "share-notes");
  opening.append(...notes.map(({ share, comment }) => commentItem(comment, share)));
  $("comments").replaceChildren(...(notes.length ? [opening] : []), ...talk.map((c) => commentItem(c)));
  if (!rows.length) $("comments").append(node("p", "No comments yet.", "empty"));
}
// One comment. A note left while sharing is signed by its share, which visitors can read.
function commentItem(c, share = null) {
  const el = node("div", "", share ? "comment note" : "comment"),
    header = node("div", "", "comment-head"),
    author = share ? share.user_id : c.author_id,
    mine = user && author === user.id,
    handle = share && handleOf(share.user_id);
  header.append(node("span", mine ? "You" : handle ? "@" + handle : commentAuthor(c)));
  header.append(" · " + (share ? "while sharing · " : "") + ago(c.created_at));
  el.append(header, commentText(c));
  const tools = node("div", "", "comment-tools");
  if (mine) {
    tools.append(
      action("Edit", () => {
        editId = c.id;
        $("edit-form").elements.body.value = c.body;
        $("edit-form").querySelector(".feedback").textContent = "";
        $("editing").showModal();
      }),
      action("Delete", async () => {
        await checked(client.from("comments").delete().eq("id", c.id));
        await loadComments();
      }),
    );
  } else if (user) tools.append(action("Report", () => report(c.id)));
  if (tools.childNodes.length) el.append(tools);
  return el;
}
onSubmit("edit-form", async (f) => {
  const body = String(f.get("body")).trim();
  if (!body) throw Error("Write a comment first.");
  await checked(client.from("comments").update({ body, url_hints: commentUrls(body) }).eq("id", editId));
  $("editing").close();
  await loadComments();
});
// One field: Enter posts, Shift+Enter breaks the line, and the field grows with what is written.
$("body").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("compose").requestSubmit(); }
});
$("body").addEventListener("input", () => {
  const t = $("body");
  t.style.height = "auto";
  t.style.height = Math.min(t.scrollHeight, 200) + "px";
});
onSubmit("compose", async () => {
  if (!user) return openAuth();
  const body = $("body").value.trim();
  if (!body) throw Error("Write a comment first.");
  if (selected.sample) throw Error(SAMPLE_ONLY);
  await checked(
    client.from("comments").insert({ link_id: selected.id, body, url_hints: commentUrls(body) }),
  );
  $("body").value = "";
  $("body").style.height = "";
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
// The field in the top bar: paste and press Enter; the dialog shows what the address is.
$("quick-share").addEventListener("submit", (event) => {
  event.preventDefault();
  const raw = $("quick-url").value.trim();
  $("quick-url").value = "";
  startShare(raw);
});
$("more").addEventListener("click", (event) => {
  if (event.target.closest(".menu button")) $("more").open = false;
});
document.addEventListener("click", (event) => {
  if ($("more").open && !event.target.closest("#more")) $("more").open = false;
});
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
    $("share-submit").textContent = "Share";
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
  const existing = links.find((l) => l.key === key && !l.sample);
  const mine = !!(existing && user && sharersOf(existing).includes(user.id));
  shareTarget = { url: existing ? existing.url : url, existing, mine };
  card.hidden = false;
  $("share-cover").hidden = true;
  $("share-open-existing").hidden = !existing;
  $("share-note").hidden = mine;
  $("share-submit").hidden = mine;
  $("share-submit").textContent = existing ? "Share it too" : "Share";
  if (existing) {
    const first = sharesOf(existing)[0];
    const who = first && handleOf(first.user_id);
    $("share-state").textContent = mine ? "You already shared this" : "Already here";
    $("share-card-title").textContent = existing.title;
    $("share-card-meta").textContent = "First shared " + (who ? "by @" + who + ", " : "") + day(first?.shared_at || existing.created_at);
    $("share-open-existing").href = linkHref(existing.id);
    $("share-open-existing").textContent = mine ? "Open" : "Open without sharing";
    $("share-open-existing").className = mine ? "btn btn-primary" : "link quiet";
    $("share-body").placeholder = "A note (optional). It joins this link’s conversation, marked “while sharing”.";
    if (existing.cover_url) showShareCover(existing.cover_url);
    return;
  }
  $("share-state").textContent = "";
  $("share-card-title").textContent = "Reading…";
  $("share-card-meta").textContent = host(url);
  $("share-body").placeholder = "A note (optional)";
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
  track("share", { again: Boolean(target.existing) });
  await refreshInvites();
  message((target.existing ? "Shared. It is at the front of Just shared." : "Shared. It runs here now.") + towardsInvites());
  if (reading && await reading) await loadIndex();
}
onSubmit("share-form", async (f) => {
  await inspectShare();
  if (!shareTarget) throw Error("Paste a link first.");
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
          message("Could not load links. " + e.message);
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
    $("profile-status").textContent = "No one holds this handle yet.";
    document.title = "@" + handle + " · Lakuna";
    return;
  }
  document.title = displayName(member) + " · Lakuna";
  $("profile-name").textContent = displayName(member);
  // The handle sits under a written name; without one, the name already is the handle.
  $("profile-handle").textContent = member.name?.trim() ? "@" + member.handle : "";
  $("profile-bio").textContent = member.bio || "";
  // Each link by this person's own share date, not by when anyone first shared it.
  const shared = sharedByMember(member.user_id);
  const dates = new Map(shared.map((l) => [l.id, sharesOf(l).find((s) => s.user_id === member.user_id)?.shared_at]));
  // Where each link lives and when this person shared it.
  drawPaged($("profile-links"), shared, (l) =>
    linkCard(l, host(l.url) + " · " + day(dates.get(l.id) || l.created_at).replace(/ /g, "\u00a0"), "@" + member.handle));
  $("profile-status").textContent = shared.length ? "" : "No links shared yet.";
  const theirs = collections.filter((c) => c.owner_id === member.user_id)
    .sort((a, b) => collectionTime(b).localeCompare(collectionTime(a)));
  // On its keeper's page a collection says when it last grew, not whose it is.
  $("collection-list").replaceChildren(...theirs.map((c) => collectionCard(c, "Updated " + day(collectionTime(c)))));
  $("profile-collections").hidden = theirs.length === 0;
  // Your own profile gathers what you liked; nobody else sees it.
  $("profile-liked").hidden = true;
  if (user && user.id === member.user_id) {
    await loadLiked();
    if (version !== viewVersion) return;
    drawPaged($("liked-links"), likedLinks, (l) => linkCard(l, host(l.url), "liked"));
    $("profile-liked").hidden = likedLinks.length === 0;
  }
}
// Your likes, newest first, as links. Fails quietly before the likes migration.
async function loadLiked() {
  if (!user || !likesReady) return (likedLinks = []);
  const { data, error } = await client.from("likes").select("link_id,created_at")
    .eq("user_id", user.id).order("created_at", { ascending: false }).limit(1000);
  likedLinks = error ? [] : data.map((k) => linksById.get(k.link_id)).filter(Boolean);
  return likedLinks;
}
async function showCollection(id, version) {
  $("collection-status").textContent = "Loading…";
  $("collection-links").replaceChildren();
  $("collection-bar").hidden = true;
  reordering = null;
  const rows = await readCollections((columns) => checked(client.from("collections")
    .select(columns).eq("id", id).limit(1)));
  if (version !== viewVersion) return;
  const collection = rows[0];
  $("collection-play").hidden = true;
  if (!collection) {
    $("collection-title").textContent = "Collection";
    $("collection-owner").textContent = "";
    $("collection-note").hidden = true;
    $("collection-note-add").hidden = true;
    $("collection-edit-open").hidden = true;
    $("collection-reorder").hidden = true;
    $("collection-delete").hidden = true;
    $("collection-status").textContent = "This collection is unavailable.";
    return;
  }
  // Keep the walk (← →) in step with what is on screen.
  const i = collections.findIndex((c) => c.id === collection.id);
  if (i >= 0) collections[i] = collection;
  else collections.push(collection);
  editingCollection = collection;
  document.title = collection.title + " · Lakuna";
  $("collection-title").textContent = collection.title;
  // The curator's note: the keeper's own words on why these links sit together.
  $("collection-note-text").textContent = collection.description || "";
  $("collection-note").hidden = !collection.description;
  const owner = profilesById.get(collection.owner_id);
  const ownerLine = $("collection-owner");
  ownerLine.replaceChildren();
  if (owner) {
    const a = node("a", "@" + owner.handle);
    a.href = "/@" + owner.handle;
    ownerLine.append("Kept by ", a);
  }
  const mine = user && user.id === collection.owner_id;
  $("collection-edit-open").hidden = !mine;
  $("collection-note-add").hidden = !mine || Boolean(collection.description);
  $("collection-delete").hidden = !mine;
  drawCollectionWorks();
}
/* A collection's works: a grid of covers, or a list of rows with a small picture each, as the
   reader last chose. Its keeper can reorder them: the list gains a handle to drag and arrows to
   move by one, and nothing is saved until Save order. No numbers: the order shows itself. */
let reordering = null;
function readCollectionView() {
  try {
    return localStorage.getItem("collection-view") === "list" ? "list" : "grid";
  } catch {
    return "grid";
  }
}
let collectionView = readCollectionView();
for (const button of document.querySelectorAll("#collection-view [data-view]")) {
  button.onclick = () => {
    collectionView = button.dataset.view;
    try {
      localStorage.setItem("collection-view", collectionView);
    } catch {}
    drawCollectionWorks();
  };
}
function drawCollectionWorks() {
  const collection = editingCollection;
  const mine = user && user.id === collection.owner_id;
  const held = collectionLinks(collection);
  const ctx = "c/" + collection.id;
  const list = $("collection-links");
  $("collection-play").hidden = !held.length || Boolean(reordering);
  if (held.length) $("collection-play").href = linkHref(held[0].id, ctx);
  $("collection-reorder").hidden = !mine || held.length < 2 || Boolean(reordering);
  $("collection-bar").hidden = !held.length;
  $("collection-view").hidden = Boolean(reordering);
  $("collection-reordering").hidden = !reordering;
  for (const b of document.querySelectorAll("#collection-view [data-view]")) {
    b.setAttribute("aria-pressed", String(b.dataset.view === collectionView));
  }
  $("collection-status").textContent = held.length ? "" : "This collection is empty.";
  const removable = (li, l) => {
    if (mine) {
      li.append(action("Remove", async () => {
        await checked(client.from("collection_items").delete()
          .eq("collection_id", collection.id).eq("link_id", l.id));
        await route();
      }));
    }
    return li;
  };
  if (reordering) {
    list._pager?.disconnect();
    list.className = "rows-view reordering";
    list.replaceChildren(...reordering.map((l) => orderRow(l)));
    syncOrderButtons();
    return;
  }
  list.className = collectionView === "list" ? "rows-view" : "gallery";
  if (collectionView === "list") drawPaged(list, held, (l) => removable(workRow(l, ctx), l));
  else drawPaged(list, held, (l) => removable(linkCard(l, "", ctx), l));
}
// One work as a row: a small picture, its title, where it lives.
function workRow(l, ctx) {
  const li = node("li", ""), a = node(ctx === null ? "div" : "a", "", "item work-row");
  if (ctx !== null) a.href = linkHref(l.id, ctx);
  a.dataset.id = l.id;
  const cover = node("span", "", "cover mini");
  if (l.embed) cover.dataset.kind = l.embed.kind;
  if (["blocked", "gone"].includes(viewMode(l))) cover.dataset.record = "";
  cover.append(node("span", l.title, "cover-title"));
  coverImage(cover, l);
  const text = node("span", "", "work-row-text");
  const caption = node("span", "", "caption-row");
  if (l.icon) caption.append(favicon(l));
  caption.append(node("strong", l.title, "caption"));
  text.append(caption, node("small", host(l.url), "source"));
  a.append(cover, text);
  li.append(a);
  return li;
}
function orderRow(l) {
  const li = workRow(l, null);
  li.dataset.id = l.id;
  const grip = node("button", "", "ib grip");
  grip.type = "button";
  grip.setAttribute("aria-label", "Drag to move " + l.title);
  grip.title = "Drag to move";
  grip.innerHTML = '<svg class="i" aria-hidden="true"><use href="#i-grip"/></svg>';
  grip.addEventListener("pointerdown", (e) => dragRow(e, li));
  const step = (dir, icon, label) => {
    const b = node("button", "", "ib");
    b.type = "button";
    b.dataset.step = String(dir);
    b.setAttribute("aria-label", label + ": " + l.title);
    b.title = label;
    b.innerHTML = '<svg class="i" aria-hidden="true"><use href="#' + icon + '"/></svg>';
    b.onclick = () => moveRow(li, dir, b);
    return b;
  };
  const arrows = node("span", "", "iconbar order-arrows");
  arrows.append(step(-1, "i-up", "Move up"), step(1, "i-down", "Move down"));
  li.prepend(grip);
  li.append(arrows);
  return li;
}
function syncOrderButtons() {
  const rows = [...$("collection-links").children];
  rows.forEach((li, n) => {
    li.querySelector('[data-step="-1"]').disabled = n === 0;
    li.querySelector('[data-step="1"]').disabled = n === rows.length - 1;
  });
}
function moveRow(li, dir, focusAfter) {
  const other = dir < 0 ? li.previousElementSibling : li.nextElementSibling;
  if (!other) return;
  if (dir < 0) other.before(li);
  else other.after(li);
  syncOrderButtons();
  // Keep the arrow under the finger usable for the next press; at an end, hand focus across.
  const target = focusAfter.disabled ? li.querySelector('[data-step="' + -dir + '"]') : focusAfter;
  target.focus({ preventScroll: true });
  li.scrollIntoView({ block: "nearest", behavior: "smooth" });
}
// Drag by the handle with a mouse, pen or finger: the row follows the pointer and the others make
// room as it passes their middle.
function dragRow(e, li) {
  if (e.button !== 0) return;
  e.preventDefault();
  // Moving the row in the page drops pointer capture, so the whole document listens instead.
  const list = li.parentElement, pointer = e.pointerId;
  const startY = e.clientY + scrollY, startTop = li.offsetTop;
  let y = e.clientY, scroller = 0;
  li.classList.add("dragging");
  const follow = () => {
    const rest = [...list.children].filter((r) => r !== li);
    const before = rest.find((r) => { const box = r.getBoundingClientRect(); return y < box.top + box.height / 2; });
    if (before ? li.nextElementSibling !== before : list.lastElementChild !== li) {
      if (before) before.before(li);
      else list.append(li);
    }
    li.style.transform = "translateY(" + (y + scrollY - startY - (li.offsetTop - startTop)) + "px)";
  };
  // Near the screen's edges, scroll so a long collection can be crossed in one drag.
  const edge = () => {
    const speed = y < 100 ? -10 : y > innerHeight - 70 ? 10 : 0;
    if (speed) {
      scrollBy(0, speed);
      follow();
    }
    scroller = requestAnimationFrame(edge);
  };
  const move = (ev) => {
    if (ev.pointerId !== pointer) return;
    ev.preventDefault();
    y = ev.clientY;
    follow();
  };
  const end = (ev) => {
    if (ev.pointerId !== pointer) return;
    cancelAnimationFrame(scroller);
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", end);
    removeEventListener("pointercancel", end);
    li.classList.remove("dragging");
    li.style.transform = "";
    syncOrderButtons();
  };
  addEventListener("pointermove", move, { passive: false });
  addEventListener("pointerup", end);
  addEventListener("pointercancel", end);
  scroller = requestAnimationFrame(edge);
}
$("collection-reorder").onclick = () => {
  reordering = collectionLinks(editingCollection);
  drawCollectionWorks();
};
$("collection-order-cancel").onclick = () => {
  reordering = null;
  drawCollectionWorks();
};
$("collection-order-save").onclick = async () => {
  const button = $("collection-order-save");
  const order = [...$("collection-links").children].map((li) => li.dataset.id);
  button.disabled = true;
  try {
    await checked(client.rpc("reorder_collection", { p_collection: editingCollection.id, p_links: order }));
    const place = new Map(order.map((id, n) => [id, n]));
    for (const item of editingCollection.collection_items) item.position = place.get(item.link_id) ?? null;
    reordering = null;
    drawCollectionWorks();
    message("Order saved.");
  } catch (e) {
    message(/reorder_collection/.test(e.message) ? "Reordering needs a database update first." : e.message);
  } finally {
    button.disabled = false;
  }
};
function editCollection(focus) {
  const form = $("collection-form");
  form.reset();
  form.elements.title.value = editingCollection.title;
  form.elements.description.value = editingCollection.description || "";
  form.querySelector(".feedback").textContent = "";
  $("collection-editing").showModal();
  form.elements[focus].focus();
}
$("collection-edit-open").onclick = () => editCollection("title");
$("collection-note-add").onclick = () => editCollection("description");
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
  if (!confirm("Delete “" + target.title + "”? The links stay.")) return;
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
  list.replaceChildren(node("li", "Loading…", "quiet"));
  collections = await loadCollections();
  const linkId = selected.id;
  const mine = collections.filter((c) => c.owner_id === user.id);
  list.replaceChildren(...mine.map((c) => {
    const held = c.collection_items.some((i) => i.link_id === linkId);
    const li = node("li", "");
    const title = node("a", c.title, "row-title");
    title.href = "/c/" + c.id;
    title.onclick = () => $("collecting").close();
    li.append(title, action(held ? "Remove" : "Save", async () => {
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
  if (!mine.length) list.replaceChildren(node("li", "No collections yet.", "quiet"));
}
$("collect-open").onclick = async () => {
  if (!user || !selected) return;
  if (selected.sample) return message(SAMPLE_ONLY);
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
    .insert({
      title: String(f.get("title")).trim(),
      description: String(f.get("description")).trim() || null,
    }).select("id"));
  await checked(client.from("collection_items")
    .insert({ collection_id: collection.id, link_id: selected.id }));
  $("collect-form").reset();
  await drawCollectChoices();
  drawRelated();
});

/* An invitation: the card someone opens from an invite link, and the way in from it. */
let inviteCode = "";
async function showInvite(code) {
  inviteCode = code;
  document.title = "You’re invited to Lakuna";
  $("invite-from").textContent = "";
  $("invite-accept").textContent = user ? "Go to Lakuna →" : "Accept invitation →";
  $("invite-login").hidden = Boolean(user);
  $("invite").dataset.state = "open";
  const { data, error } = await client.rpc("invite_info", { p_code: code });
  if (inviteCode !== code) return;
  if (!error && data && data.handle) $("invite-from").textContent = "From " + (data.name || "@" + data.handle);
  else if (!error && data) $("invite-from").textContent = "A place is kept for you.";
  if (!user && (error || data?.valid)) keepInvite(code);
  if (!error && (!data || !data.valid) && !user) {
    $("invite").dataset.state = "spent";
    $("invite-from").textContent = data ? "This invitation has already been used." : "This invitation could not be found.";
    $("invite-accept").textContent = "Ask for an invite →";
  }
}
$("invite-accept").onclick = () => {
  if (user || $("invite").dataset.state === "spent") {
    history.pushState(null, "", "/");
    route().then(() => {
      if (!user) askForInvite();
    });
    return;
  }
  openAuth(() => { history.pushState(null, "", "/"); route(); }, true);
  $("auth-form").elements.email.focus();
};
$("invite-login").onclick = () => openAuth(() => { history.pushState(null, "", "/"); route(); });

/* Settings → Invitations: the same standing as the top bar, with every link listed. */
async function drawInvites() {
  const list = $("invites-list");
  list.replaceChildren();
  const { data: answer, error } = await client.rpc("my_invites");
  const data = error ? invitesFromHere() : answer;
  $("invites-block").hidden = !data;
  if (!data) return;
  const standing = inviteStanding(data);
  $("invites-note").textContent = standing.note;
  list.replaceChildren(...data.codes.map((c) => {
    const li = node("li", "");
    const href = location.origin + "/invite/" + c.code;
    const link = node("a", href.replace(/^https?:\/\//, ""), "invite-url");
    link.href = "/invite/" + c.code;
    li.append(link);
    // Older single-use codes report used; newer links report the places left.
    const left = placesLeft(c);
    li.append(node("span", left ? left + " of " + (c.uses ?? 1) + " left" : "All taken", "invite-state"));
    if (!left) {
      li.dataset.used = "";
    } else {
      const copy = node("button", shareVerb() + " link", "link quiet invite-copy");
      copy.type = "button";
      copy.onclick = async () => {
        if (await passInvite(href, "settings", copy) === "failed") copy.textContent = href;
      };
      li.append(copy);
    }
    return li;
  }));
}

/* Settings → Invite requests: only the owner sees them. Write opens a mail with the owner
   link; Done deletes the address, as the privacy page promises once an invitation is sent. */
async function drawRequests() {
  const list = $("requests-list");
  const { data, error } = await client.rpc("owner_invite_requests");
  $("requests-block").hidden = !!error || !data;
  if (error || !data) return list.replaceChildren();
  const rows = data.requests || [];
  $("requests-note").textContent = rows.length
    ? rows.length + (rows.length === 1 ? " person asks" : " people ask") + " for an invite. Only you see this."
    : "Nobody is waiting for an invite. Only you see this.";
  const invite = data.code ? location.origin + "/invite/" + data.code : "";
  list.replaceChildren(...rows.map((r) => {
    const li = node("li", "");
    li.append(node("span", r.email, "invite-url"));
    li.append(node("span", new Date(r.created_at).toLocaleDateString(), "invite-state"));
    if (invite) {
      // Copies the HTML letter to paste into the mail body, then opens the mail; without
      // clipboard access the mail opens with the plain-text letter instead.
      const write = node("button", "Write", "link quiet");
      write.type = "button";
      write.title = "Copy the invitation and open a mail to " + r.email;
      // Stays under the row: the mail window covers any passing notice.
      const hint = node("p", "", "form-hint request-hint");
      hint.hidden = true;
      const copy = async () => {
        await navigator.clipboard.write([new ClipboardItem({
          "text/html": new Blob([inviteHtml(invite)], { type: "text/html" }),
          "text/plain": new Blob([inviteText(invite)], { type: "text/plain" }),
        })]);
      };
      const again = node("button", "Copy again", "link quiet");
      again.type = "button";
      again.onclick = async () => {
        try {
          await copy();
          message("Copied again.");
        } catch {
          message("Copying did not work in this browser.");
        }
      };
      write.onclick = async () => {
        const to = "mailto:" + encodeURIComponent(r.email).replace("%40", "@") +
          "?subject=" + encodeURIComponent(INVITE_SUBJECT);
        try {
          await copy();
          hint.replaceChildren(
            "The invitation is copied. In the mail, select the line in the body and paste (⌘V or Ctrl+V). ",
            again,
          );
          hint.hidden = false;
          location.href = to + "&body=" + encodeURIComponent(PASTE_HINT);
        } catch {
          location.href = to + "&body=" + encodeURIComponent(inviteText(invite));
        }
      };
      li.append(write);
      li.hint = hint;
    }
    const done = node("button", "Done", "link quiet");
    done.type = "button";
    done.title = "Delete this address once the invitation is sent";
    done.onclick = async () => {
      if (!confirm("Delete " + r.email + "? Do this once the invitation is sent.")) return;
      const { error: gone } = await client.rpc("owner_clear_invite_request", { p_id: r.id });
      if (gone) return message("That did not go through. Try again in a little while.");
      drawRequests();
    };
    li.append(done);
    if (li.hint) li.append(li.hint);
    return li;
  }));
}

/* Visitors without an account. Whatever someone sent them opens: the page they arrived on,
   always, and the whole of the path it belongs to. A collection someone sent plays to its
   end; so does a member's profile, or a link sent as /l/<id>?in=c/<id> or ?in=@handle.
   Beyond that they can look at five works; a sixth meets the wall, which asks them to ask
   for an invite. Works already seen stay open. Members never see it. */
const WALL_AFTER = 5;
const entryPath = location.pathname;
const entryCtx = (() => {
  const where = parseRoute();
  if (where.kind === "collection") return "c/" + where.id;
  if (where.kind === "profile") return "@" + where.handle;
  if (where.kind === "link" && /^(c\/|@)/.test(where.ctx)) return where.ctx;
  return "";
})();
const sentWith = (id) => !!entryCtx && contextLinks(entryCtx).some((l) => l.id === id);
function seenWorks() {
  try {
    return JSON.parse(localStorage.getItem("seen-works")) || [];
  } catch {
    return [];
  }
}
function walled(id) {
  if (user) return false;
  const seen = seenWorks();
  if (seen.includes(id) || sentWith(id)) return false;
  if (seen.length >= WALL_AFTER && location.pathname !== entryPath) return true;
  localStorage.setItem("seen-works", JSON.stringify([...seen, id]));
  return false;
}
function drawWall(id) {
  const link = linksById.get(id);
  track("wall_view");
  document.title = "Lakuna opens by invitation";
  const cover = $("wall-cover");
  cover.replaceChildren();
  delete cover.dataset.kind;
  $("wall-work").hidden = !link;
  if (link) {
    coverImage(cover, link);
    $("wall-work-title").textContent = link.title;
  }
  $("wall-feedback").textContent = "";
}
$("wall-login").onclick = () => openAuth(() => route());
$("wall-back").onclick = () => (history.length > 1 ? history.back() : navigate("/"));

/* Activity: when someone else comments on a link you shared, shares it too, keeps it in a
   collection or likes it, the database writes you a notice (migration 20261124120000_notifications.sql).
   Activity in the top bar carries the number of new ones; opening it marks them read. Until
   that migration is applied the calls fail, and Activity stays out of sight. */
function drawUnread(count) {
  $("activity-open").hidden = count === null;
  const badge = $("activity-unread");
  badge.textContent = count ? (count > 99 ? "99+" : String(count)) : "";
  badge.hidden = !count;
  $("activity-open").setAttribute("aria-label", count ? "Activity, " + count + " new" : "Activity");
}
// Asked at most once a minute while someone moves around, and whenever the tab comes back.
async function refreshActivity(force = false) {
  if (!user) return drawUnread((unread = null));
  if (!force && Date.now() - unreadAsked < 60000) return;
  unreadAsked = Date.now();
  const { data, error } = await client.rpc("unread_notifications");
  unread = error ? null : Number(data) || 0;
  drawUnread(unread);
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refreshActivity().catch(() => {});
});
// "Mina Kim commented on Title", with what they wrote, the collection, and when.
function activityItem(n) {
  const li = node("li", "", "activity-item");
  if (freshNotices.has(n.id)) li.dataset.new = "";
  const href = linkHref(n.link_id);
  const thumb = node("a", "", "cover activity-cover");
  thumb.href = href;
  thumb.tabIndex = -1;
  thumb.setAttribute("aria-hidden", "true");
  const known = linksById.get(n.link_id);
  if (known) coverImage(thumb, known);
  else if (n.link_cover) {
    const img = new Image();
    img.alt = "";
    img.referrerPolicy = "no-referrer";
    img.className = "shot";
    img.onerror = () => img.remove();
    img.src = n.link_cover;
    thumb.append(img);
  }
  const body = node("div", "", "activity-body");
  const line = node("p", "", "activity-line");
  const who = n.actor_handle ? node("a", n.actor_name?.trim() || "@" + n.actor_handle) : node("span", "Someone");
  if (n.actor_handle) who.href = "/@" + n.actor_handle;
  const title = node("a", n.link_title, "activity-title");
  title.href = href;
  if (n.kind === "comment") line.append(who, " commented on ", title);
  else if (n.kind === "share") line.append(who, " shared ", title, " too");
  else if (n.kind === "like") line.append(who, " liked ", title);
  else {
    const kept = node("a", n.collection_title || "a collection");
    kept.href = "/c/" + n.collection_id;
    line.append(who, " kept ", title, " in ", kept);
  }
  body.append(line);
  if (n.comment_body) body.append(node("p", n.comment_body, "activity-quote"));
  const when = node("time", ago(n.created_at), "activity-time");
  when.dateTime = n.created_at;
  when.title = new Date(n.created_at).toLocaleString();
  body.append(when);
  li.append(thumb, body);
  return li;
}
async function showActivity(version) {
  document.title = "Activity · Lakuna";
  if (!user) {
    $("activity").hidden = true;
    openAuth(() => route());
    return;
  }
  const list = $("activity-list");
  const { data, error } = await client.rpc("my_notifications", { p_limit: 60 });
  if (version !== viewVersion) return;
  const items = error ? [] : data || [];
  for (const n of items) if (!n.read_at) freshNotices.add(n.id);
  list.replaceChildren(...items.map(activityItem));
  $("activity-empty").hidden = items.length > 0;
  // Seen: the marks stay on this page until you leave it; the count in the bar goes.
  if (items.some((n) => !n.read_at)) {
    const { error: marking } = await client.rpc("read_notifications");
    if (!marking) {
      unread = 0;
      drawUnread(unread);
    }
  }
}

/* Settings: profile, account, and logging out at the very bottom. */
function showSettings() {
  document.title = "Settings · Lakuna";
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
  $("profile-form-title").textContent = profile ? "Profile" : "Set up your profile";
  form.querySelector(".feedback").textContent = "";
  $("account-email").textContent = user.email || "";
  drawInvites();
  drawRequests();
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
    throw Error(err.code === "23505" ? "That handle is taken." : err.message);
  }
  await loadProfiles();
  updateAccount();
  $("profile-form").querySelector(".feedback").textContent = "Saved.";
});
$("log-out").onclick = async () => {
  if (!confirm("Log out of Lakuna?")) return;
  try {
    await checked(client.auth.signOut({ scope: "local" }));
    await navigate("/");
    message("Logged out.");
  } catch (e) {
    message(e.message);
  }
};
