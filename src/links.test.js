import test from "node:test";
import assert from "node:assert/strict";
import { commentUrls, embedFor, frameSandbox, frameUrl, normalizeUrl, youtubeEmbedUrl } from "./links.js";
import { displayName, normalizeHandle } from "./profiles.js";

test("comment destinations use the share form's normalized URL and retain the written text", () => {
  const raw = "HTTPS://예시.한국:443/작업_(1)?utm_source=chat&x=1#보기";
  const second = "https://example.org/watch?v=abcd";
  assert.deepEqual({ ...commentUrls(`😀 (${raw}). 또 보기: ${second}。 ${raw} …`) }, {
    [raw]: normalizeUrl(raw),
    [second]: second,
  });
});

test("non-links and unsupported URLs stay plain text", () => {
  assert.deepEqual({ ...commentUrls("hello <script> ftp://example.org https://user@example.org/ http://bad") }, {});
});

test("YouTube and Vimeo links become players with a muted hover preview", () => {
  const yt = embedFor("https://youtu.be/dQw4w9WgXcQ?t=1m5s");
  assert.equal(yt.kind, "video");
  assert.equal(yt.src, "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?playsinline=1&start=65");
  assert.match(yt.hover, /mute=1/);
  assert.match(yt.hover, /enablejsapi=1/);
  assert.equal(yt.thumb, "https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg");
  assert.equal(youtubeEmbedUrl("https://www.youtube.com/shorts/dQw4w9WgXcQ"),
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?playsinline=1");

  assert.equal(embedFor("https://vimeo.com/76979871").src, "https://player.vimeo.com/video/76979871?dnt=1");
  assert.equal(embedFor("https://vimeo.com/76979871/8272103f6e").src,
    "https://player.vimeo.com/video/76979871?h=8272103f6e&dnt=1");
  assert.equal(embedFor("https://vimeo.com/channels/staffpicks/76979871").provider, "Vimeo");
  assert.equal(embedFor("https://player.vimeo.com/video/76979871?h=abc123").src,
    "https://player.vimeo.com/video/76979871?h=abc123&dnt=1");
  assert.equal(embedFor("https://vimeo.com/about"), null);
});

test("Google files, Figma, CodePen and PDFs use their embeddable views", () => {
  const id = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";
  const doc = embedFor(`https://docs.google.com/document/d/${id}/edit?usp=sharing`);
  assert.deepEqual([doc.kind, doc.src], ["document", `https://docs.google.com/document/d/${id}/preview`]);
  assert.equal(doc.thumb, `https://drive.google.com/thumbnail?sz=w1200&id=${id}`);
  assert.equal(embedFor(`https://docs.google.com/spreadsheets/u/1/d/${id}/edit#gid=0`).src,
    `https://docs.google.com/spreadsheets/d/${id}/preview`);
  assert.equal(embedFor(`https://docs.google.com/presentation/d/${id}/edit`).src,
    `https://docs.google.com/presentation/d/${id}/embed`);
  assert.equal(embedFor(`https://docs.google.com/document/d/e/2PACX-${id}/pub`).src,
    `https://docs.google.com/document/d/e/2PACX-${id}/pub?embedded=true`);
  assert.equal(embedFor(`https://docs.google.com/forms/d/e/1FAIpQL${id}/viewform`).kind, "form");
  assert.equal(embedFor(`https://drive.google.com/file/d/${id}/view`).src,
    `https://drive.google.com/file/d/${id}/preview`);

  const figma = embedFor("https://www.figma.com/design/AbC123/My-file?node-id=1-2");
  assert.equal(figma.provider, "Figma");
  assert.equal(new URL(figma.src).searchParams.get("url"), "https://www.figma.com/design/AbC123/My-file?node-id=1-2");
  assert.equal(embedFor("https://codepen.io/someone/pen/xyzAB").src,
    "https://codepen.io/someone/embed/xyzAB?default-tab=result");
  assert.equal(embedFor("https://example.org/paper.PDF").kind, "pdf");
  assert.equal(embedFor("https://example.org/"), null);
  assert.equal(embedFor("https://docs.google.com/"), null);
});

test("handles are lowercase, trimmed of a leading @, and bounded", () => {
  assert.equal(normalizeHandle(" @KDM_7 "), "kdm_7");
  for (const bad of ["ab", "_kdm", "kdm_", "kd m", "kdm!", "k".repeat(25)])
    assert.throws(() => normalizeHandle(bad), /3–24/);
});

test("a member without a written name is shown by their handle", () => {
  assert.equal(displayName({ handle: "kdm", name: "  " }), "@kdm");
  assert.equal(displayName({ handle: "kdm", name: "KDM" }), "KDM");
  assert.equal(displayName(null), "A reader");
});

test("Instagram posts and reels open through the official embed", async () => {
  const { knownToRefuseFrames } = await import("./links.js");
  assert.equal(embedFor("https://www.instagram.com/p/C1a2b3c4d5/?igsh=x").src,
    "https://www.instagram.com/p/C1a2b3c4d5/embed/captioned/");
  assert.equal(embedFor("https://instagram.com/reel/C9z8y7x6w5/").src,
    "https://www.instagram.com/reel/C9z8y7x6w5/embed/captioned/");
  assert.equal(embedFor("https://www.instagram.com/someone/"), null);
  assert.equal(knownToRefuseFrames("https://www.instagram.com/someone/"), true);
  assert.equal(knownToRefuseFrames("https://www.instagram.com/p/C1a2b3c4d5/"), false);
  assert.equal(knownToRefuseFrames("https://docs.google.com/document/d/1eDdKi8_nQ-dOlAXMmyFjZaPob4_PxzDuuzoGr2E373U/edit"), false);
  assert.equal(knownToRefuseFrames("https://www.google.com/search?q=x"), true);
  assert.equal(knownToRefuseFrames("https://softcodingclub.vercel.app/"), false);
});

test("frame refusals are read from the response headers", async () => {
  const { frameStatus } = await import("../supabase/functions/_shared/frame.js");
  const h = (o) => new Headers(o);
  assert.equal(frameStatus(h({})), "open");
  assert.equal(frameStatus(h({ "x-frame-options": "SAMEORIGIN" })), "blocked");
  assert.equal(frameStatus(h({ "content-security-policy": "default-src 'self'; frame-ancestors 'none'" })), "blocked");
  assert.equal(frameStatus(h({ "content-security-policy": "frame-ancestors *" })), "open");
  assert.equal(frameStatus(h({ "content-security-policy": "frame-ancestors https://lakuna.app" })), "open");
  assert.equal(frameStatus(h({ "content-security-policy": "script-src 'self'" })), "open");
});

test("pages without a preview image get a screenshot address", async () => {
  const { screenshotUrl } = await import("./links.js");
  assert.equal(screenshotUrl("https://example.org/a?b=1"),
    "https://s0.wp.com/mshots/v1/https%3A%2F%2Fexample.org%2Fa%3Fb%3D1?w=1280&h=720");
  assert.match(screenshotUrl("https://example.org/", 2), /&r=2$/);
});

test("the same page under small differences of address is one link", async () => {
  const { linkKey, isShortLink } = await import("./links.js");
  const key = linkKey("https://example.org/work");
  for (const same of ["http://example.org/work", "https://www.example.org/work/", "HTTPS://EXAMPLE.org/work",
    "https://example.org/work?utm_source=x&fbclid=1", "https://example.org/work?ref=home", "https://example.org/work#top"]) {
    assert.equal(linkKey(same), key, same);
  }
  assert.notEqual(linkKey("https://example.org/work#/second"), key);
  assert.notEqual(linkKey("https://example.org/work#!/second"), key);
  assert.notEqual(linkKey("https://example.org/work?page=2"), key);
  assert.equal(normalizeUrl("https://example.org/a#/route"), "https://example.org/a#/route");
  assert.equal(normalizeUrl("https://example.org/a?ref=x#section"), "https://example.org/a");
  assert.ok(isShortLink("bit.ly/abc"));
  assert.ok(!isShortLink("https://example.org/"));
});

test("one video shared from different apps is one link", async () => {
  const { linkKey } = await import("./links.js");
  const key = linkKey("https://www.youtube.com/watch?v=IWg-bglcmkM");
  for (const same of ["https://youtu.be/IWg-bglcmkM?si=VNdaK-G-HUXAQcVG", "https://youtu.be/IWg-bglcmkM?si=other",
    "https://m.youtube.com/watch?v=IWg-bglcmkM&feature=share", "https://youtube.com/shorts/IWg-bglcmkM?si=x",
    "https://www.youtube.com/watch?v=IWg-bglcmkM&t=30s"]) {
    assert.equal(linkKey(same), key, same);
  }
  assert.notEqual(linkKey("https://youtu.be/Hlt6toQ0ASc"), key);
  assert.equal(linkKey("https://vimeo.com/1248876983?fl=ip&fe=ec"), linkKey("https://vimeo.com/1248876983"));
  assert.equal(normalizeUrl("https://youtu.be/IWg-bglcmkM?si=abc&t=30"), "https://youtu.be/IWg-bglcmkM?t=30");
  assert.equal(normalizeUrl("https://www.instagram.com/p/Cabcdef/?igsh=xyz"), "https://www.instagram.com/p/Cabcdef/");
  assert.equal(normalizeUrl("https://example.org/a?si=1"), "https://example.org/a?si=1");
});

test("the first screenshot service renders the page with its scripts", async () => {
  const { renderedScreenshotUrl } = await import("./links.js");
  const shot = new URL(renderedScreenshotUrl("https://fgma-sage.vercel.app/"));
  assert.equal(shot.origin, "https://api.microlink.io");
  assert.equal(shot.searchParams.get("url"), "https://fgma-sage.vercel.app/");
  assert.equal(shot.searchParams.get("embed"), "screenshot.url");
});

test("a page's framing comes from its headers", async () => {
  const { frameStatus } = await import("../supabase/functions/_shared/frame.js");
  const h = (o) => new Headers(o);
  assert.equal(frameStatus(h({ "x-frame-options": "SAMEORIGIN" })), "blocked");
  assert.equal(frameStatus(h({ "x-frame-options": "DENY" })), "blocked");
  const twice = new Headers();
  twice.append("x-frame-options", "SAMEORIGIN");
  twice.append("x-frame-options", "SAMEORIGIN");
  assert.equal(frameStatus(twice), "blocked");
  assert.equal(frameStatus(h({ "content-security-policy": "frame-ancestors 'self'" })), "blocked");
  assert.equal(frameStatus(h({ "content-security-policy": "frame-ancestors *" })), "open");
  assert.equal(frameStatus(h({ "content-security-policy": "frame-ancestors https://lakuna.app" })), "open");
  assert.equal(frameStatus(h({})), "open");
});

test("frameUrl asks for an http page over https so the browser will frame it", () => {
  assert.equal(frameUrl("http://banpo-xism.vercel.app/"), "https://banpo-xism.vercel.app/");
  assert.equal(frameUrl("HTTP://example.com/a?b=1"), "https://example.com/a?b=1");
  assert.equal(frameUrl("https://example.com/"), "https://example.com/");
});

test("a shared site runs in a frame that keeps its own origin, so its fonts and module scripts load", () => {
  const sandbox = frameSandbox("https://baekchangin.com/3channelkr", "https://lakuna.app").split(" ");
  assert.ok(sandbox.includes("allow-scripts"));
  assert.ok(sandbox.includes("allow-same-origin"));
  assert.ok(frameSandbox("http://aglab.neocities.org/connections/", "https://lakuna.app").includes("allow-same-origin"));
});

test("a shared site's buttons work even inside a form, and it can ask with alert or prompt", () => {
  const sandbox = frameSandbox("https://scc-nky.vercel.app/draw_key", "https://lakuna.app").split(" ");
  assert.ok(sandbox.includes("allow-forms"));
  assert.ok(sandbox.includes("allow-modals"));
  assert.ok(!sandbox.includes("allow-top-navigation"));
});

test("a page on lakuna's own host never gets allow-same-origin beside allow-scripts", () => {
  for (const url of ["https://lakuna.app/l/abc", "https://WWW.lakuna.app/", "http://localhost:5173/x"]) {
    assert.ok(!frameSandbox(url, "http://localhost:5173").includes("allow-same-origin"), url);
  }
  assert.ok(!frameSandbox("not a url", "https://lakuna.app").includes("allow-same-origin"));
});
