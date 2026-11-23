// The pictures Lakuna gives a messenger or a story when someone sends a link, a
// collection or a profile on. One quiet, monochrome frame: the work's own picture large,
// its title, who made it and who shared it, and the [lakuna] mark. No counts, no bold.
//
// Each card is a plain element tree for satori (@vercel/og): { type, props: { style, children } }.

const INK = "#1c1d19";
const GREY = "#76776f";
const LINE = "#d9d9d4";
const PAPER = "#ffffff";

const h = (type, style, ...children) => ({
  type,
  props: { style: { display: "flex", ...style }, children: children.flat().filter((c) => c !== null && c !== undefined && c !== false) },
});
const img = (src, style) => ({ type: "img", props: { src, style } });

/** Shortens text to a number of characters, ending with an ellipsis. */
export function clip(text, max) {
  const chars = Array.from(String(text || "").trim());
  return chars.length > max ? chars.slice(0, max - 1).join("").trimEnd() + "…" : chars.join("");
}

/** "a", "a and b", "a, b and c", "a, b and 2 others" — names, never a count of anything else. */
export function names(list, max = 2) {
  const n = (list || []).filter(Boolean);
  if (n.length <= max + 1) return n.length > 1 ? n.slice(0, -1).join(", ") + " and " + n.at(-1) : n[0] || "";
  return n.slice(0, max).join(", ") + " and others";
}

const mark = (size) =>
  h("div", { fontFamily: "Grotesk", fontSize: size, letterSpacing: size * 0.22, color: INK }, "[lakuna]");

const row = (label, value, size) =>
  value
    ? h("div", { flexDirection: "column", marginTop: size * 0.9 },
        h("div", { fontSize: size * 0.78, color: GREY }, label),
        h("div", { fontSize: size, color: INK, marginTop: 4, lineHeight: 1.3 }, value))
    : null;

// A page with no picture of its own: its address set large, like the record on the stage.
const blank = (host, w, hgt) =>
  h("div", { width: w, height: hgt, background: "#f3f3f0", alignItems: "center", justifyContent: "center", color: GREY, fontSize: 30, fontFamily: "Grotesk" }, host);

const picture = (src, host, w, hgt) =>
  h("div", { width: w, height: hgt, border: "1px solid " + LINE, overflow: "hidden", flexShrink: 0 },
    src ? img(src, { width: w, height: hgt, objectFit: "cover", objectPosition: "top" }) : blank(host, w, hgt));

/** 1200 × 630: one link. The work's picture on the left, its title and people on the right. */
export function linkCard({ title, host, image, madeBy, sharedBy }) {
  return h("div", { width: 1200, height: 630, background: PAPER, padding: 48, fontFamily: "Sans", color: INK, wordBreak: "keep-all" },
    picture(image, host, 720, 534),
    h("div", { flexDirection: "column", justifyContent: "space-between", marginLeft: 44, width: 340, height: 534 },
      h("div", { flexDirection: "column" },
        h("div", { fontSize: 20, color: GREY, fontFamily: "Grotesk" }, clip(host, 34)),
        h("div", { fontSize: 42, lineHeight: 1.22, marginTop: 14 }, clip(title, 44)),
        row("Made by", clip(madeBy, 40), 22),
        row("Shared by", clip(names(sharedBy), 40), 22)),
      mark(30)));
}

/** 1200 × 630: a collection. Up to four of its works in a row of tiles, its title and keeper. */
export function collectionCard({ title, owner, works }) {
  const tiles = (works || []).slice(0, 4);
  return h("div", { width: 1200, height: 630, background: PAPER, padding: 48, flexDirection: "column", fontFamily: "Sans", color: INK, wordBreak: "keep-all", justifyContent: "space-between" },
    h("div", { justifyContent: "space-between", alignItems: "flex-start" },
      h("div", { flexDirection: "column", width: 860 },
        h("div", { fontSize: 20, color: GREY }, "Collection"),
        h("div", { fontSize: 46, lineHeight: 1.2, marginTop: 10 }, clip(title, 40)),
        owner ? h("div", { fontSize: 22, color: GREY, marginTop: 12 }, "Kept by " + clip(owner, 30)) : null),
      mark(30)),
    h("div", { gap: 16 },
      tiles.length
        ? tiles.map((w) => picture(w.image, w.host, (1104 - 16 * (tiles.length - 1)) / tiles.length, 300))
        : [blank("", 1104, 300)]));
}

/** 1200 × 630: a person. Their name and short note, and a row of what they shared. */
export function profileCard({ name, handle, bio, works }) {
  const tiles = (works || []).slice(0, 3);
  return h("div", { width: 1200, height: 630, background: PAPER, padding: 48, fontFamily: "Sans", color: INK, wordBreak: "keep-all" },
    h("div", { flexDirection: "column", justifyContent: "space-between", width: 380, height: 534 },
      h("div", { flexDirection: "column" },
        h("div", { fontSize: 20, color: GREY, fontFamily: "Grotesk" }, "@" + handle),
        h("div", { fontSize: 46, lineHeight: 1.2, marginTop: 12 }, clip(name || handle, 24)),
        bio ? h("div", { fontSize: 22, lineHeight: 1.45, color: GREY, marginTop: 16 }, clip(bio, 90)) : null),
      mark(30)),
    h("div", { gap: 16, marginLeft: 28, alignItems: "flex-start" },
      tiles.length ? tiles.map((w) => picture(w.image, w.host, (692 - 16 * (tiles.length - 1)) / tiles.length, 534)) : [blank("", 692, 534)]));
}

/** 1080 × 1920: a story image to post with a link sticker. The work fills the upper part. */
export function storyCard({ title, host, image, madeBy, sharedBy }) {
  return h("div", { width: 1080, height: 1920, background: PAPER, padding: 72, flexDirection: "column", fontFamily: "Sans", color: INK, wordBreak: "keep-all", justifyContent: "space-between" },
    mark(40),
    h("div", { flexDirection: "column" },
      picture(image, host, 936, 1040),
      h("div", { fontSize: 30, color: GREY, marginTop: 40, fontFamily: "Grotesk" }, clip(host, 40)),
      h("div", { fontSize: 64, lineHeight: 1.2, marginTop: 14 }, clip(title, 40)),
      h("div", { fontSize: 30, color: GREY, marginTop: 22, lineHeight: 1.5, flexDirection: "column" },
        madeBy ? h("div", {}, "Made by " + clip(madeBy, 40)) : null,
        sharedBy?.length ? h("div", {}, "Shared by " + clip(names(sharedBy), 40)) : null)),
    // Room for the story's link sticker, which the poster places themselves.
    h("div", { height: 120 }));
}

/** Every character a card will draw, so only those glyphs need to be fetched. */
export function glyphs(card) {
  const out = new Set();
  const walk = (node) => {
    if (node == null || node === false) return;
    if (typeof node === "string" || typeof node === "number") for (const c of String(node)) out.add(c);
    else if (Array.isArray(node)) node.forEach(walk);
    else walk(node.props?.children);
  };
  walk(card);
  return [...out].join("");
}
