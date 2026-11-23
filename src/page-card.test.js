import test from "node:test";
import assert from "node:assert/strict";
import { extractPage } from "../supabase/functions/_shared/similarity.js";
import { cardFromOembed, cardFromPage, oembedUrl, placeholderTitles } from "../supabase/functions/_shared/page-card.js";

test("a shared page supplies its own title and cover", () => {
  const html = `<html><head><title>Fallback</title>
    <meta property="og:title" content="Tide &amp; Glass">
    <meta property="og:image" content="/shots/cover.png?v=1&amp;w=1200"></head><body></body></html>`;
  const card = cardFromPage(extractPage(html, "http://example.org/work/"), "http://example.org/work/");
  assert.deepEqual(card, { title: "Tide & Glass", cover: "https://example.org/shots/cover.png?v=1&w=1200" });
});

test("the page title stands in for a missing social title, without the host's suffix", () => {
  const html = "<title>Spring show brief - Google Docs</title>";
  assert.deepEqual(cardFromPage(extractPage(html, "https://docs.google.com/document/d/x/edit"), "https://docs.google.com/"),
    { title: "Spring show brief", cover: null });
  assert.equal(cardFromPage(extractPage("<p>no head</p>", "https://a.org/"), "https://a.org/").title, null);
  assert.equal(cardFromPage(null, "https://a.org/").title, null);
});

test("long titles fit the database limit and unsafe images are ignored", () => {
  const html = `<meta property="og:title" content="${"word ".repeat(40)}"><meta property="og:image" content="data:image/png;base64,AAAA">`;
  const card = cardFromPage(extractPage(html, "https://a.org/"), "https://a.org/");
  assert.ok(card.title.length <= 120 && card.title.endsWith("…"));
  assert.equal(card.cover, null);
});

test("only the host-name placeholder is ever replaced", () => {
  assert.deepEqual(placeholderTitles("https://www.example.org/a"), ["www.example.org", "example.org"]);
  assert.deepEqual(placeholderTitles("https://example.org:8080/"), ["example.org:8080"]);
});

test("YouTube and Vimeo are described through oEmbed", () => {
  assert.match(oembedUrl("https://youtu.be/aqz-KE-bpKQ"), /^https:\/\/www\.youtube\.com\/oembed\?format=json&url=/);
  assert.match(oembedUrl("https://vimeo.com/76979871"), /^https:\/\/vimeo\.com\/api\/oembed\.json\?url=/);
  assert.equal(oembedUrl("https://example.org/"), null);
  assert.deepEqual(cardFromOembed({ title: "Big Buck Bunny - YouTube", thumbnail_url: "https://i.ytimg.com/vi/x/hqdefault.jpg" }, "https://youtu.be/x"),
    { title: "Big Buck Bunny", cover: "https://i.ytimg.com/vi/x/hqdefault.jpg" });
});

test("a login wall's title is not used", () => {
  assert.equal(cardFromPage(extractPage("<title>Google Docs: Sign-in</title>", "https://a.org/"), "https://a.org/").title, null);
});
