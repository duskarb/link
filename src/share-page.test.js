import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withLink } from "../api/l.js";

test("a link's own address carries its title and picture in the preview tags", () => {
  const html = withLink(readFileSync(new URL("../index.html", import.meta.url), "utf8"), {
    id: "00000000-0000-4000-8000-000000000001", url: "https://www.example.org/work",
    title: "Tide & \"Glass\"", cover_url: "https://example.org/c.png",
  }, "https://lakuna.app");
  assert.match(html, /<title>Tide &amp; &quot;Glass&quot; · Lakuna<\/title>/);
  assert.match(html, /<meta property="og:title" content="Tide &amp; &quot;Glass&quot;" \/>/);
  assert.match(html, /<meta property="og:url" content="https:\/\/lakuna.app\/l\/00000000-0000-4000-8000-000000000001" \/>/);
  assert.match(html, /<meta property="og:image" content="https:\/\/example.org\/c.png" \/>/);
  assert.match(html, /<meta name="twitter:image" content="https:\/\/example.org\/c.png" \/>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/lakuna.app\/l\//);
  assert.doesNotMatch(html, /og:image:width/);
  assert.match(html, /example.org · Open it on Lakuna/);
});
