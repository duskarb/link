import test from "node:test";
import assert from "node:assert/strict";
import { collectionPage, invitePage, linkLine, linkPage, profilePage } from "../api/l.js";
import { clip, glyphs, linkCard, names } from "../api/_og/cards.js";

const id = "00000000-0000-4000-8000-000000000001";

test("a link's own address carries its title and drawn card in the preview tags", () => {
  const html = linkPage({
    id, url: "https://www.example.org/work", host: "example.org",
    title: "Tide & \"Glass\" </script>", madeBy: null, sharedBy: ["kdm"],
  }, "https://lakuna.app");
  assert.match(html, /<title>Tide &amp; &quot;Glass&quot; &lt;\/script&gt; · Lakuna<\/title>/);
  assert.match(html, /<meta property="og:url" content="https:\/\/lakuna.app\/l\/00000000-0000-4000-8000-000000000001" \/>/);
  assert.match(html, /<meta property="og:image" content="https:\/\/lakuna.app\/api\/og\?kind=link&amp;id=00000000-0000-4000-8000-000000000001&amp;v=\d+" \/>/);
  assert.match(html, /og:description" content="Shared by kdm on Lakuna, where websites open live with the conversation beside them. example.org"/);
  assert.match(html, /location.replace\("https:\/\/lakuna.app\/#00000000-0000-4000-8000-000000000001"\)/);
  assert.equal((html.match(/<\/script>/g) || []).length, 1);
});

test("the description names the maker apart from the sharers, and counts nothing", () => {
  assert.equal(linkLine({ madeBy: "박태우 · Soft Coding Club", sharedBy: ["박태우", "Jiyoon", "kdm"], host: "a.com" }),
    "Shared by 박태우, Jiyoon and kdm on Lakuna, where websites open live with the conversation beside them. Made by 박태우 · Soft Coding Club · a.com");
  assert.equal(linkLine({ madeBy: null, sharedBy: [], host: "" }),
    "Shared on Lakuna, where websites open live with the conversation beside them.");
  assert.equal(names(["a", "b", "c", "d", "e"]), "a, b and others");
  assert.equal(names(["a"]), "a");
});

test("collections and profiles have their own addresses and cards", () => {
  const c = collectionPage({ id, title: "SCC 2026", owner: "kdm", description: "" }, "https://lakuna.app");
  assert.match(c, /og:url" content="https:\/\/lakuna.app\/c\/0000/);
  assert.match(c, /kind=collection/);
  assert.match(c, /og:description" content="A collection kept by kdm on Lakuna, where websites open live with the conversation beside them." \/>/);
  const noted = collectionPage({ id, title: "SCC 2026", owner: "kdm", description: "Small toys.\n\nStart with the first." }, "https://lakuna.app");
  assert.match(noted, /og:description" content="A collection kept by kdm on Lakuna, where websites open live with the conversation beside them. Small toys. Start with the first." \/>/);
  const p = profilePage({ handle: "kdm", name: "", bio: "" }, "https://lakuna.app");
  assert.match(p, /og:url" content="https:\/\/lakuna.app\/@kdm"/);
  assert.match(p, /kind=profile&amp;id=kdm/);
  assert.match(p, /location.replace\("https:\/\/lakuna.app\/#@kdm"\)/);
  assert.match(p, /og:description" content="What @kdm keeps on Lakuna, where websites open live with the conversation beside them." \/>/);
  const withBio = profilePage({ handle: "kdm", name: "", bio: "Collecting small web toys" }, "https://lakuna.app");
  assert.match(withBio, /beside them. Collecting small web toys" \/>/);
});

test("an invitation says what Lakuna is", () => {
  const html = invitePage("ABCD-1234", "https://lakuna.app");
  assert.match(html, /og:title" content="You’re invited to Lakuna"/);
  assert.match(html, /og:description" content="Lakuna is a place to share websites by link\. Each one opens live, with the conversation beside it\."/);
});

test("cards clip long titles and list the characters they draw", () => {
  assert.equal(clip("가나다라마바", 4), "가나다…");
  const card = linkCard({ title: "수능", host: "a.com", image: null, madeBy: null, sharedBy: [] });
  const chars = glyphs(card);
  for (const c of "수능a.com") assert.ok(chars.includes(c), c);
  // The mark is the logo's drawing, not text, so it needs no glyphs.
  assert.ok(JSON.stringify(card).includes("data:image/svg+xml;base64,"));
});

test("a collection's card address changes when its first works are reordered", () => {
  const work = (n) => ({ url: "https://example.com/" + n, title: "W" + n });
  const image = (works) => collectionPage({ id, title: "T", owner: "kdm", works }, "https://lakuna.app")
    .match(/og:image" content="([^"]+)"/)[1];
  assert.match(image([work(1), work(2)]), /kind=collection&amp;id=[^&]+&amp;v=\d+&amp;o=[0-9a-z]+$/);
  assert.notEqual(image([work(1), work(2)]), image([work(2), work(1)]));
  assert.equal(image([work(1), work(2)]), image([work(1), work(2)]));
});
