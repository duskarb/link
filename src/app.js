import archive from "./archive.json";
const archiveByUrl = new Map(archive.map((work) => [work.url, work]));
import { createClient } from "@supabase/supabase-js";
import { commentUrls, embedFor, isScreenshotPlaceholder, normalizeUrl, screenshotUrl } from "./links.js";
import { requestAnalysis, showSimilar } from "./similar.js";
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
const message = (text) => {
  $("notice").textContent = text;
};
const host = (url) => new URL(url).hostname.replace(/^www\./, "");
const date = (iso) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
let user,
  links = [],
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
function authMode(create) {
  signup = create;
  const form = $("auth-form");
  $("auth-title").textContent = create ? "Sign up" : "Log in";
  $("auth-submit").textContent = create ? "Sign up" : "Log in";
  $("switch-lead").textContent = create ? "Already a member?" : "New here?";
  $("switch").textContent = create ? "Log in" : "Create an account";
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
  $("auth").showModal();
}
$("switch").onclick = () => authMode(!signup);
document.querySelectorAll(".reveal").forEach((button) => {
  button.onclick = () => {
    const input = button.previousElementSibling;
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    button.setAttribute("aria-pressed", String(show));
    button.setAttribute("aria-label", show ? "Hide password" : "Show password");
  };
});
// The header only lets people in. Logging out lives on your own page, behind a question.
$("account").onclick = () => openAuth();
async function logOut() {
  if (!confirm("Log out of Lakuna?")) return;
  try {
    $("profile-editing").close();
    await checked(client.auth.signOut({ scope: "local" }));
    message("Logged out.");
  } catch (e) {
    message(e.message);
  }
}
$("profile-log-out").onclick = logOut;
$("profile-form-log-out").onclick = logOut;
$("welcome-signup").onclick = () => openAuth(null, true);
$("welcome-login").onclick = () => openAuth();
$("login-comment").onclick = () => openAuth(() => $("body").focus());
async function signUp(form) {
  const email = String(form.get("email")).trim(),
    password = String(form.get("password"));
  const first = String(form.get("first_name")).trim(),
    last = String(form.get("last_name")).trim();
  if (!first || !last) throw Error("Enter your first and last name.");
  const handle = normalizeHandle(form.get("handle"));
  if (password !== String(form.get("confirm"))) throw Error("The passwords do not match.");
  if (!form.get("terms")) throw Error("Accept the Terms and Privacy Policy to continue.");
  const available = await checked(client.rpc("handle_available", { p_handle: handle }));
  if (!available) throw Error("@" + handle + " is taken. Try another handle.");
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
        "Check your email to confirm your address, then log in.";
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
function updateAccount() {
  $("account").hidden = !!user;
  showView(parseRoute());
  $("compose").hidden = !user;
  $("login-comment").hidden = !!user;
  $("report-link").hidden = !user;
  $("collect-open").hidden = !user;
  const me = $("me");
  me.hidden = !user;
  if (user) {
    me.textContent = profile ? "@" + profile.handle : "Set up your profile";
    me.href = profile ? "#@" + profile.handle : "#";
    me.onclick = profile
      ? null
      : (event) => {
          event.preventDefault();
          openProfileForm();
        };
  }
}
async function syncSession() {
  const { session } = await checked(client.auth.getSession());
  user = session?.user;
  updateAccount();
  await loadIndex();
}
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
function decorate(link) {
  const source = archiveByUrl.get(link.url);
  return {
    ...link,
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
async function loadIndex() {
  const version = ++indexVersion;
  const [result] = await Promise.all([
    readPages(() => client.from("links").select(linkColumns)
      .order("created_at", { ascending: false }).order("id", { ascending: false })),
    loadProfiles(),
  ]);
  if (version !== indexVersion) return;
  links = result.map(decorate);
  updateAccount();
  drawGallery();
  fillMissingCards().catch(() => {});
  await route();
}
// Links shared before the analyser filled titles and covers still carry the host name and
// no image. Ask for a few at a time while someone is browsing, then patch them in place.
const cardRequests = new Set();
let cardBatches = 0;
async function fillMissingCards() {
  if (cardBatches >= 4) return;
  const ids = links.filter((l) => !cardRequests.has(l.id) &&
      (!l.cover_url || [host(l.url), new URL(l.url).host].includes(l.title)))
    .slice(0, 3).map((l) => l.id);
  if (!ids.length) return;
  cardBatches++;
  ids.forEach((id) => cardRequests.add(id));
  if (!(await requestAnalysis(client, ids))) return;
  const { data } = await client.from("links").select(linkColumns).in("id", ids);
  let changed = false;
  for (const row of data || []) {
    const i = links.findIndex((l) => l.id === row.id);
    if (i < 0 || (links[i].title === row.title && links[i].cover_url === (row.cover_url || links[i].cover_url))) continue;
    links[i] = decorate(row);
    changed = true;
  }
  if (changed) {
    drawGallery();
    if (selected && ids.includes(selected.id) && !$("viewer").classList.contains("running")) {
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
function showSource(element, link) {
  element.replaceChildren(node("span", host(link.url) + " ↗"));
  if (link.icon) element.prepend(favicon(link, "/lakuna.svg"));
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
// Load a page screenshot off-screen, waiting out the "generating" placeholder, then hand it over.
function screenshot(url, onReady, attempt = 0) {
  const probe = new Image();
  probe.referrerPolicy = "no-referrer";
  probe.onload = () => {
    if (!isScreenshotPlaceholder(probe)) onReady(probe.src);
    else if (attempt < 5) setTimeout(() => screenshot(url, onReady, attempt + 1), 3000 + attempt * 2000);
  };
  probe.src = screenshotUrl(url, attempt);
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
function linkCard(l, excerpt) {
  const li = node("li", ""), a = node("a", "", "item");
  a.href = "#" + l.id;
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
  }
  coverImage(cover, l);
  const caption = node("span", "", "caption-row");
  caption.append(node("strong", l.title, "caption"));
  if (l.icon) caption.append(favicon(l));
  const source = node("small", host(l.url), "source");
  a.append(cover, caption, source);
  if (excerpt) a.append(node("span", excerpt, "excerpt"));
  li.append(a);
  return li;
}
function drawGallery() {
  const term = $("search").value.trim().toLowerCase();
  const shown = links.filter((l) =>
    (l.title + " " + l.url + " " + (l.credit || ""))
      .toLowerCase()
      .includes(term),
  );
  $("link-count").textContent = String(shown.length);
  $("link-count").setAttribute("aria-label", shown.length + " links");
  $("links").replaceChildren(
    ...shown.map((l) => linkCard(l)),
  );
  $("index-status").textContent = shown.length ? "" : "No matching links.";
}
$("search").oninput = drawGallery;
function stopLive() {
  $("frame").removeAttribute("src");
  $("frame").hidden = true;
  $("viewer").classList.remove("running");
  $("play").hidden = Boolean(selected?.embed);
  $("live-bar").hidden = true;
}
function parseRoute() {
  let raw = location.hash.slice(1);
  try {
    raw = decodeURIComponent(raw);
  } catch {}
  if (raw.startsWith("@")) return { kind: "profile", handle: raw.slice(1).toLowerCase() };
  if (raw.startsWith("c/")) return { kind: "collection", id: raw.slice(2) };
  // #index is the index itself, reachable by visitors who skip the welcome page.
  if (raw === "index") return { kind: "index", browse: true };
  if (raw) return { kind: "link", id: raw };
  return { kind: "index" };
}
// A visitor without an account who opens the home page meets the welcome page
// instead of the index; shared links, profiles and collections open as usual.
function showView(where) {
  document.body.dataset.view =
    where.kind === "index" && !where.browse && !user ? "welcome" : where.kind;
}
// One hash carries three kinds of page: a link, a member's profile, a collection.
async function route() {
  const where = parseRoute();
  const version = ++viewVersion;
  showView(where);
  $("profile").hidden = where.kind !== "profile";
  $("collection").hidden = where.kind !== "collection";
  if (where.kind === "link") return showLink(where.id);
  await showLink(null);
  if (where.kind === "profile") await showProfile(where.handle, version);
  else if (where.kind === "collection") await showCollection(where.id, version);
}
async function showLink(id) {
  const link = links.find((l) => l.id === id);
  document
    .querySelectorAll(".item")
    .forEach((a) =>
      a.setAttribute("aria-current", String(a.dataset.id === link?.id)),
    );
  $("detail").hidden = !link;
  if (id && !link) message("This link is unavailable.");
  if (selected?.id !== link?.id) {
    selected = link;
    stopLive();
    const player = $("player"), viewer = $("viewer");
    const embed = link?.embed;
    player.hidden = !embed;
    viewer.dataset.kind = embed?.kind || "";
    viewer.classList.toggle("embedded", Boolean(embed));
    viewer.style.setProperty("--ratio", embed?.ratio || "");
    player.removeAttribute("src");
    if (embed) {
      // Third-party file viewers get a sandbox; video players and the browser's PDF viewer refuse one.
      if (embed.kind === "video" || embed.native) player.removeAttribute("sandbox");
      else player.setAttribute("sandbox",
        "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-presentation");
      player.title = link.title + " · " + embed.provider;
      player.src = embed.src;
    }
    $("next-links").hidden = true;
    $("comments").replaceChildren();
    $("body").value = "";
    commentsVersion++;
  }
  selected = link;
  if (!link) {
    document.title = "Lakuna — Index";
    return;
  }
  $("report-link").hidden = !user;
  $("collect-open").hidden = !user;
  const sharer = profilesById.get(link.shared_by);
  const sharedBy = $("shared-by");
  sharedBy.replaceChildren();
  if (sharer) {
    const a = node("a", displayName(sharer));
    a.href = "#@" + sharer.handle;
    sharedBy.append("Shared by ", a);
  }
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
    if (!link.embed && !poster.src.startsWith("https://s0.wp.com/")) screenshot(link.url, showPoster);
  };
  if (link.cover_url) showPoster(link.cover_url);
  else if (!link.embed) screenshot(link.url, showPoster);
  $("title").textContent = link.title;
  showSource($("original"), link);
  $("credit").textContent = link.credit
    ? "Created by " + link.credit + " · Soft Coding Club"
    : "";
  $("original").href = link.url;
  $("frame").title = link.title;
  document.title = link.title + " · Lakuna";
  await Promise.all([loadComments(), loadSimilar(link)]);
}
async function loadSimilar(link) {
  try {
    await showSimilar(client, link, {
      columns: linkColumns,
      section: $("similar-links"),
      list: $("similar-list"),
      isCurrent: () => selected?.id === link.id,
      card: (target, reason) => linkCard(links.find((l) => l.id === target.id) || decorate(target), reason),
    });
  } catch {
    // Similar works are a bonus; the page stays usable while the analyser is unavailable.
    $("similar-links").hidden = true;
  }
}
$("play").onclick = () => {
  if (selected) {
    $("viewer").classList.add("running");
    $("frame").src = selected.url;
    $("frame").hidden = false;
    $("play").hidden = true;
    $("live-tab").href = selected.url;
    $("live-bar").hidden = false;
  }
};
$("stop").onclick = () => {
  stopLive();
  $("play").focus();
};
// Save the reading position before following a link from a long conversation.
history.scrollRestoration = "manual";
document.addEventListener("click", (event) => {
  const anchor = event.target.closest?.('a[href^="#"]');
  if (!anchor || event.defaultPrevented || event.button !== 0 ||
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  history.replaceState({ ...history.state, readingY: window.scrollY }, "");
});
window.addEventListener("hashchange", async () => {
  const destination = location.hash;
  const readingY = history.state?.readingY ?? 0;
  message("");
  try {
    await route();
    if (location.hash === destination) window.scrollTo(0, readingY);
  } catch (err) {
    message(err.message);
  }
});
function shareDialog() {
  $("share-form").reset();
  duplicate();
  $("share-form").querySelector(".feedback").textContent = "";
  $("sharing").showModal();
}
$("share-open").onclick = () => (user ? shareDialog() : openAuth(shareDialog));
function duplicate() {
  let url;
  try {
    url = normalizeUrl($("share-form").elements.url.value);
  } catch {}
  const existing = links.find((l) => l.url === url);
  $("duplicate").hidden = !existing;
  $("url-hint").hidden = !!existing;
  $("duplicate").textContent = existing
    ? "Already shared as " + existing.title + "."
    : "";
  $("share-submit").textContent = existing ? "Join conversation" : "Share link";
}
$("share-form").elements.url.oninput = duplicate;
onSubmit("share-form", async (f) => {
  const url = normalizeUrl(f.get("url"));
  const id = await checked(
    client.rpc("share_link_with_mentions", {
      p_mentions: commentUrls(String(f.get("body"))),
      p_url: url,
      // The database names a new link after its host until the page has been read.
      p_title: "",
      p_cover: null,
      p_body: String(f.get("body")).trim(),
    }),
  );
  $("sharing").close();
  // Read the page now so its title and cover replace the placeholders within seconds.
  const reading = requestAnalysis(client, [id]);
  history.pushState(null, "", "#" + id);
  await loadIndex();
  if (await reading) await loadIndex();
});
async function report(commentId = null) {
  try {
    await checked(
      client
        .from("reports")
        .insert({ link_id: selected.id, comment_id: commentId }),
    );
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
    a.href = "#" + ref.target.id;
    p.append(a);
    offset = end;
  }
  p.append(chars.slice(offset).join(""));
  return p;
}
function drawNext(rows) {
  const picks = new Map();
  for (const comment of [...rows].reverse()) {
    for (const { target } of comment.comment_links) {
      if (target.id !== selected.id && !picks.has(target.id)) {
        picks.set(target.id, linkCard(decorate(target), comment.body));
        if (picks.size === 3) break;
      }
    }
    if (picks.size === 3) break;
  }
  const related = picks.size > 0;
  const cards = related ? [...picks.values()] :
    links.filter(l => l.id !== selected.id).slice(0, 3).map(l => linkCard(l));
  $("next-title").textContent = related ? "Linked in conversation" : "Recent links";
  $("next-links").classList.toggle("fallback", !related);
  $("next-list").replaceChildren(...cards);
  $("next-links").hidden = cards.length === 0;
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
  const knownIds = new Set(links.map(link => link.id));
  let indexChanged = false;
  for (const c of rows) {
    // Only make the address the reader sees clickable when it matches the destination.
    const verifiedUrls = commentUrls(c.body);
    c.comment_links = c.comment_links.filter(ref =>
      ref.target && verifiedUrls[ref.literal] === ref.target.url
    ).sort((a, b) => a.start_at - b.start_at);
    for (const { target } of c.comment_links) {
      if (!knownIds.has(target.id)) {
        links.push(decorate(target));
        knownIds.add(target.id);
        indexChanged = true;
      }
    }
  }
  if (indexChanged) {
    links.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
    drawGallery();
  }
  drawNext(rows);
  $("comments").replaceChildren(
    ...rows.map((c) => {
      const el = node("div", "", "comment"),
        header = node("div", "", "line"),
        mine = user && c.author_id === user.id;
      header.append(
        node("strong", mine ? "You" : c.name),
        node("small", date(c.created_at)),
      );
      el.append(header, commentText(c));
      if (mine) {
        el.append(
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
      } else if (user) el.append(action("Report", () => report(c.id)));
      return el;
    }),
  );
  if (!rows.length)
    $("comments").append(node("p", "No comments yet.", "empty"));
}
onSubmit("edit-form", async (f) => {
  const body = String(f.get("body")).trim();
  if (!body) throw Error("Write a comment first.");
  await checked(client.from("comments").update({ body, url_hints: commentUrls(body) }).eq("id", editId));
  $("editing").close();
  await loadComments();
});
onSubmit("compose", async () => {
  if (!user) return openAuth();
  const body = $("body").value.trim();
  if (!body) throw Error("Write a comment first.");
  await checked(
    client.from("comments").insert({ link_id: selected.id, body, url_hints: commentUrls(body) }),
  );
  $("body").value = "";
  await loadComments();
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
          $("index-status").textContent = "Could not load links.";
          message(e.message);
        }),
      0,
    );
  }
});

/* Profiles and collections: a member's own page, and the groupings they keep. */
function openProfileForm() {
  const form = $("profile-form");
  form.reset();
  form.elements.handle.value = profile?.handle || "";
  const meta = user?.user_metadata || {};
  form.elements.name.value = profile?.name ||
    [meta.first_name, meta.last_name].filter(Boolean).join(" ").slice(0, 60);
  if (!profile && meta.handle) form.elements.handle.value = meta.handle;
  form.elements.bio.value = profile?.bio || "";
  $("profile-form-title").textContent = profile ? "Edit your profile" : "Set up your profile";
  form.querySelector(".feedback").textContent = "";
  $("profile-editing").showModal();
}
$("profile-edit-open").onclick = openProfileForm;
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
  $("profile-editing").close();
  await loadProfiles();
  updateAccount();
  history.pushState(null, "", "#@" + row.handle);
  await route();
});

const ownerOf = (collection) => profilesById.get(collection.owner_id);
function collectionRow(collection, count) {
  const li = node("li", ""), a = node("a", collection.title, "row-title");
  a.href = "#c/" + collection.id;
  li.append(a, node("small", count === 1 ? "1 link" : count + " links", "row-note"));
  return li;
}
async function readCollections(ownerId) {
  const rows = await readPages(() => client.from("collections")
    .select("id,owner_id,title,description,created_at,collection_items(link_id)")
    .eq("owner_id", ownerId).order("created_at", { ascending: false }));
  return rows;
}
async function showProfile(handle, version) {
  const member = profilesByHandle.get(handle);
  $("profile-status").textContent = "";
  if (!member) {
    $("profile-name").textContent = "Unknown member";
    $("profile-handle").textContent = "@" + handle;
    $("profile-bio").textContent = "";
    $("profile-count").textContent = "";
    $("profile-links").replaceChildren();
    $("profile-collections").hidden = true;
    $("profile-edit-open").hidden = true;
    $("profile-log-out").hidden = true;
    $("profile-status").textContent = "No one holds this handle yet.";
    document.title = "@" + handle + " · Lakuna";
    return;
  }
  document.title = displayName(member) + " · Lakuna";
  $("profile-name").textContent = displayName(member);
  $("profile-handle").textContent = "@" + member.handle;
  $("profile-bio").textContent = member.bio || "";
  $("profile-edit-open").hidden = !user || user.id !== member.user_id;
  $("profile-log-out").hidden = $("profile-edit-open").hidden;
  const shared = links.filter((l) => l.shared_by === member.user_id);
  $("profile-count").textContent = String(shared.length);
  $("profile-links").replaceChildren(...shared.map((l) => linkCard(l)));
  $("profile-status").textContent = shared.length ? "" : "No links shared yet.";
  $("profile-collections").hidden = true;
  const collections = await readCollections(member.user_id);
  if (version !== viewVersion) return;
  $("collection-list").replaceChildren(
    ...collections.map((c) => collectionRow(c, c.collection_items.length)),
  );
  $("profile-collections").hidden = collections.length === 0;
}

async function showCollection(id, version) {
  $("collection-status").textContent = "Loading…";
  $("collection-links").replaceChildren();
  const rows = await checked(client.from("collections")
    .select("id,owner_id,title,description,collection_items(link_id,added_at)")
    .eq("id", id).limit(1));
  if (version !== viewVersion) return;
  const collection = rows[0];
  if (!collection) {
    $("collection-title").textContent = "Collection";
    $("collection-owner").textContent = "";
    $("collection-note").textContent = "";
    $("collection-edit-open").hidden = true;
    $("collection-delete").hidden = true;
    $("collection-status").textContent = "This collection is unavailable.";
    return;
  }
  editingCollection = collection;
  document.title = collection.title + " · Lakuna";
  $("collection-title").textContent = collection.title;
  $("collection-note").textContent = collection.description || "";
  const owner = ownerOf(collection);
  const ownerLine = $("collection-owner");
  ownerLine.replaceChildren();
  if (owner) {
    const a = node("a", displayName(owner));
    a.href = "#@" + owner.handle;
    ownerLine.append("Kept by ", a);
  }
  const mine = user && user.id === collection.owner_id;
  $("collection-edit-open").hidden = !mine;
  $("collection-delete").hidden = !mine;
  const order = new Map(collection.collection_items.map((i) => [i.link_id, i.added_at]));
  const held = links
    .filter((l) => order.has(l.id))
    .sort((a, b) => order.get(b.id).localeCompare(order.get(a.id)));
  $("collection-links").replaceChildren(...held.map((l) => {
    const li = linkCard(l);
    if (mine) {
      li.append(action("Remove", async () => {
        await checked(client.from("collection_items").delete()
          .eq("collection_id", collection.id).eq("link_id", l.id));
        await route();
      }));
    }
    return li;
  }));
  $("collection-status").textContent = held.length ? "" : "This collection is empty.";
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
  if (!confirm("Delete “" + target.title + "”? The links stay on the index.")) return;
  try {
    await checked(client.from("collections").delete().eq("id", target.id));
    location.hash = profile ? "#@" + profile.handle : "";
  } catch (e) {
    message(e.message);
  }
};

// Saving a link is the same gesture whether the work is yours or someone else's.
async function drawCollectChoices() {
  const list = $("collect-list");
  list.replaceChildren(node("li", "Loading…", "quiet"));
  const collections = await readCollections(user.id);
  const linkId = selected.id;
  list.replaceChildren(...collections.map((c) => {
    const held = c.collection_items.some((i) => i.link_id === linkId);
    const li = node("li", "");
    const title = node("a", c.title, "row-title");
    title.href = "#c/" + c.id;
    li.append(title, action(held ? "Remove" : "Save", async () => {
      if (held) {
        await checked(client.from("collection_items").delete()
          .eq("collection_id", c.id).eq("link_id", linkId));
      } else {
        await checked(client.from("collection_items")
          .insert({ collection_id: c.id, link_id: linkId }));
      }
      await drawCollectChoices();
    }));
    return li;
  }));
  if (!collections.length) list.replaceChildren(node("li", "No collections yet.", "quiet"));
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
});
