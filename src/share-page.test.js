import test from "node:test";
import assert from "node:assert/strict";
import { linkPage } from "../api/l.js";

test("a link's own address carries its title and picture in the preview tags", () => {
  const html = linkPage({
    id: "00000000-0000-4000-8000-000000000001", url: "https://www.example.org/work",
    title: "Tide & \"Glass\" </script>", cover_url: "https://example.org/c.png",
  }, "https://lakuna.app");
  assert.match(html, /<title>Tide &amp; &quot;Glass&quot; &lt;\/script&gt; · Lakuna<\/title>/);
  assert.match(html, /<meta property="og:url" content="https:\/\/lakuna.app\/l\/00000000-0000-4000-8000-000000000001" \/>/);
  assert.match(html, /<meta property="og:image" content="https:\/\/example.org\/c.png" \/>/);
  assert.match(html, /example.org · Open it on Lakuna/);
  assert.match(html, /location.replace\("https:\/\/lakuna.app\/#00000000-0000-4000-8000-000000000001"\)/);
  assert.equal((html.match(/<\/script>/g) || []).length, 1);
});
