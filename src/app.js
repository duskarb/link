import archive from "./archive.json";
const archiveByUrl = new Map(archive.map((work) => [work.url, work]));
import { createClient } from "@supabase/supabase-js";
import { normalizeUrl, youtubeEmbedUrl } from "./links.js";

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
  indexVersion = 0;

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
  $("auth-title").textContent = create ? "Create an account" : "Log in";
  $("auth-submit").textContent = create ? "Sign up" : "Log in";
  $("switch").textContent = create ? "Log in instead" : "Create an account";
  const password = $("auth-form").elements.password;
  password.autocomplete = create ? "new-password" : "current-password";
  password.minLength = create ? 8 : 1;
  $("auth-form").querySelector(".feedback").textContent = "";
}
function openAuth(next = null) {
  afterLogin = next;
  authMode(false);
  $("auth").showModal();
}
$("switch").onclick = () => authMode(!signup);
$("account").onclick = async () => {
  if (!user) return openAuth();
  try {
    await checked(client.auth.signOut({ scope: "local" }));
    message("Logged out.");
  } catch (e) {
    message(e.message);
  }
};
$("login-comment").onclick = () => openAuth(() => $("body").focus());
onSubmit("auth-form", async (form) => {
  const email = String(form.get("email")).trim(),
    password = String(form.get("password"));
  if (signup) {
    const result = await checked(
      client.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: location.origin },
      }),
    );
    if (!result.session) {
      authMode(false);
      $("auth-form").elements.password.value = "";
      $("auth-form").querySelector(".feedback").textContent =
        "Check your email to confirm your address, then log in.";
      return;
    }
  } else await checked(client.auth.signInWithPassword({ email, password }));
  $("auth").close();
  $("auth-form").reset();
  const next = afterLogin;
  afterLogin = null;
  await syncSession();
  if (next) next();
});
function updateAccount() {
  $("account").textContent = user ? "Log out" : "Log in";
  $("compose").hidden = !user;
  $("login-comment").hidden = !!user;
  $("report-link").hidden = !user;
}
async function syncSession() {
  const { session } = await checked(client.auth.getSession());
  user = session?.user;
  updateAccount();
  await loadIndex();
}
async function loadIndex() {
  const version = ++indexVersion;
  const result = await checked(
    client
      .from("links")
      .select("id,url,title,cover_url,created_at")
      .order("created_at", { ascending: false }),
  );
  if (version !== indexVersion) return;
  links = result.map((link) => {
    const source = archiveByUrl.get(link.url);
    return {
      ...link,
      cover_url: link.cover_url || source?.cover,
      icon: source ? source.icon : new URL("/favicon.ico", link.url).href,
      credit: source?.name,
    };
  });
  drawGallery();
  await select();
}
function showSource(element, link, external = false) {
  const label = node(external ? "span" : "small", host(link.url) + (external ? " ↗" : ""));
  element.replaceChildren(label);
  if (!link.icon) return;

  const img = new Image(16, 16);
  img.className = "favicon";
  img.alt = "";
  img.referrerPolicy = "no-referrer";
  img.hidden = true;
  img.onload = () => { img.hidden = false; };
  img.onerror = () => img.remove();
  element.prepend(img);
  img.src = link.icon;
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
    ...shown.map((l) => {
      const li = node("li", ""),
        a = node("a", "", "item");
      a.href = "#" + l.id;
      a.dataset.id = l.id;
      const cover = node("span", l.title, "cover");
      if (l.cover_url) {
        const img = new Image();
        img.loading = "lazy";
        img.alt = "";
        img.referrerPolicy = "no-referrer";
        img.onerror = () => img.remove();
        img.src = l.cover_url;
        cover.append(img);
      }
      const caption = node("strong", l.title, "caption");
      const source = node("span", "", "source");
      showSource(source, l);
      a.append(cover, caption, source);
      li.append(a);
      return li;
    }),
  );
  $("index-status").textContent = shown.length ? "" : "No matching links.";
}
$("search").oninput = drawGallery;
function stopPreview() {
  $("frame").removeAttribute("src");
  $("frame").hidden = true;
  $("viewer").classList.remove("running");
  $("play").hidden = false;
  $("stop").hidden = true;
}
async function select() {
  const id = location.hash.slice(1),
    link = links.find((l) => l.id === id);
  document.body.dataset.detail = String(Boolean(id && link));
  document
    .querySelectorAll(".item")
    .forEach((a) =>
      a.setAttribute("aria-current", String(a.dataset.id === link?.id)),
    );
  $("detail").hidden = !link;
  if (id && !link) message("This link is unavailable.");
  if (selected?.id !== link?.id) {
    stopPreview();
    const player = $("youtube-player");
    const embed = link && youtubeEmbedUrl(link.url);
    player.hidden = !embed;
    $("viewer").classList.toggle("video", Boolean(embed));
    if (embed) {
      player.title = link.title + " · YouTube";
      player.src = embed;
      $("play").hidden = true;
    } else {
      player.removeAttribute("src");
    }
    $("comments").replaceChildren();
    $("body").value = "";
    commentsVersion++;
  }
  selected = link;
  if (!link) {
    document.title = "Link — Index";
    return;
  }
  $("report-link").hidden = !user;
  const poster = $("poster");
  poster.hidden = !link.cover_url;
  if (link.cover_url) poster.src = link.cover_url;
  else poster.removeAttribute("src");
  $("title").textContent = link.title;
  showSource($("original"), link, true);
  $("credit").textContent = link.credit
    ? "Created by " + link.credit + " · Soft Coding Club"
    : "";
  $("original").href = link.url;
  $("frame").title = link.title;
  document.title = link.title + " · Link";
  await loadComments();
}
$("play").onclick = () => {
  if (selected) {
    $("viewer").classList.add("running");
    $("frame").src = selected.url;
    $("frame").hidden = false;
    $("play").hidden = true;
    $("stop").hidden = false;
  }
};
$("stop").onclick = stopPreview;
window.addEventListener("hashchange", () => {
  message("");
  select().catch((e) => message(e.message));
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
  $("title-label").hidden = !!existing;
  $("cover-label").hidden = !!existing;
  $("duplicate").textContent = existing
    ? "Already shared as " + existing.title + "."
    : "";
  $("share-submit").textContent = existing ? "Join conversation" : "Share link";
}
$("share-form").elements.url.oninput = duplicate;
onSubmit("share-form", async (f) => {
  const url = normalizeUrl(f.get("url"));
  const id = await checked(
    client.rpc("share_link", {
      p_url: url,
      p_title:
        links.find((l) => l.url === url)?.title ||
        String(f.get("title")).trim() ||
        host(url),
      p_cover: String(f.get("cover") || "").trim() || null,
      p_body: String(f.get("body")).trim(),
    }),
  );
  $("sharing").close();
  history.pushState(null, "", "#" + id);
  await loadIndex();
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
async function loadComments() {
  if (!selected) return;
  const version = ++commentsVersion;
  const columns = "id,name,body,created_at" + (user ? ",author_id" : "");
  const rows = await checked(
    client
      .from("comments")
      .select(columns)
      .eq("link_id", selected.id)
      .order("created_at")
      .order("id"),
  );
  if (version !== commentsVersion) return;
  $("comments").replaceChildren(
    ...rows.map((c) => {
      const el = node("div", "", "comment"),
        header = node("div", "", "line"),
        mine = user && c.author_id === user.id;
      header.append(
        node("strong", mine ? "You" : c.name),
        node("small", date(c.created_at)),
      );
      el.append(header, node("p", c.body));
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
  await checked(client.from("comments").update({ body }).eq("id", editId));
  $("editing").close();
  await loadComments();
});
onSubmit("compose", async () => {
  if (!user) return openAuth();
  const body = $("body").value.trim();
  if (!body) throw Error("Write a comment first.");
  await checked(
    client.rpc("add_comment", { p_link: selected.id, p_body: body }),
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
