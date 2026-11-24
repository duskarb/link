import test from "node:test";
import assert from "node:assert/strict";
import {
  addTerms, compare, detectTech, documentFrequencies, extractPage, fingerprint, neighbours,
} from "../supabase/functions/_shared/similarity.js";
import { reasonText } from "./similar.js";

const page = (title, body, scripts = "") => `<!doctype html><html lang="ko"><head>
  <title>${title}</title><meta name="description" content="${body.slice(0, 60)}">
  <meta property="og:image" content="/og.png">${scripts}
  <style>.x{color:red}</style></head><body><h1>${title}</h1><p>${body}</p>
  <script>console.log("not text")</script></body></html>`;

test("pages give their words, description and scripts without code or styles", () => {
  const p = extractPage(page("Particle &amp; Grid", "Soft particles drift across a grid.",
    '<script type="module" src="/assets/index-abc.js"></script><link rel="modulepreload" href="/assets/vendor.js">'),
    "https://example.org/work/");
  assert.equal(p.title, "Particle & Grid");
  assert.equal(p.lang, "ko");
  assert.match(p.description, /^Soft particles/);
  assert.deepEqual(p.scripts, ["https://example.org/assets/index-abc.js", "https://example.org/assets/vendor.js"]);
  assert.doesNotMatch(p.text, /not text|color:red/);
  assert.match(p.text, /drift across a grid/);
});

test("techniques are found in CDN URLs, inline code and built bundles", () => {
  assert.deepEqual(detectTech({ scripts: ["https://cdn.jsdelivr.net/npm/p5@1.9.0/lib/p5.min.js"] }), ["p5.js"]);
  assert.deepEqual(detectTech({ bundles: ['window.__THREE__="160";'] }), ["three.js", "webgl"]);
  assert.deepEqual(
    detectTech({ inline: 'const c=document.querySelector("canvas").getContext("2d");navigator.mediaDevices.getUserMedia({video:true})' }),
    ["camera", "canvas"],
  );
  assert.deepEqual(detectTech({}, "https://youtu.be/abcdefghijk"), ["video"]);
  assert.deepEqual(detectTech({ markup: "<p>three is a number</p>" }), []);
});

test("Korean words match across particles and English words are stemmed", () => {
  const a = addTerms({}, "수능감독을 하는 시뮬레이터"), b = addTerms({}, "수능감독 시뮬레이터에서");
  assert.ok(a["수능감독"] && b["수능감독"]);
  assert.ok(a["·시뮬"] && b["·시뮬"]);
  assert.deepEqual(Object.keys(addTerms({}, "The particles and a particle")), ["particle"]);
});

test("works that share techniques and words rank above unrelated ones", () => {
  const print = (id, url, title, html, bundles = []) =>
    ({ link_id: id, ...fingerprint({ url, title }, html && extractPage(html, url), bundles) });
  const works = [
    print("a", "https://a.example/", "Swarm", page("Swarm", "Boids flocking in three dimensions, a swarm of birds."), ["__THREE__"]),
    print("b", "https://b.example/", "Flock", page("Flock", "A flocking swarm simulation with boids."), ["THREE.WebGLRenderer"]),
    print("c", "https://c.example/", "Tax letter", page("Tax letter", "How to file your yearly tax return."), []),
    print("d", "https://d.example/gone", "Swarm study", null),
  ];
  const idf = documentFrequencies(works);
  const ranked = neighbours(works[0], works, idf);
  assert.equal(ranked[0].similar_id, "b");
  assert.ok(!ranked.some((r) => r.similar_id === "c"));
  assert.deepEqual(ranked[0].reasons.tech, ["three.js", "WebGL"]);
  assert.ok(ranked[0].reasons.terms.includes("swarm"));
  // An unreachable page still relates through its title.
  assert.ok(ranked.some((r) => r.similar_id === "d"));
  const self = compare(works[0], works[0], idf);
  assert.ok(self.score > 0.85);
});

test("the reason line names shared techniques first, then words", () => {
  assert.equal(reasonText({ tech: ["three.js", "WebGL"], terms: ["swarm"], site: true }),
    "three.js, WebGL · “swarm”");
  assert.equal(reasonText({ tech: [], terms: [], site: true }), "Same site");
  assert.equal(reasonText({}), "");
  assert.equal(reasonText({ together: 1, collection: { id: "c", title: "Swarms" }, terms: ["swarm"] }),
    "Saved together in “Swarms” · “swarm”");
  assert.equal(reasonText({ together: 3, tech: ["p5.js"] }),
    "Saved together in 3 people’s collections · p5.js");
});

test("a page's own title wins over its template's default", async () => {
  const { extractPage } = await import("../supabase/functions/_shared/similarity.js");
  const html = `<head><meta property="og:title" content="WKCMS 2.0"><meta property="og:image" content="https://a.example/main.jpg">
    <meta property="og:title" content="KAIST ART MUSEUM"><meta property="og:image" content="https://a.example/other.jpg"><title>KAIST ART MUSEUM</title></head>`;
  const page = extractPage(html, "https://art.kaist.ac.kr/");
  assert.equal(page.socialTitle, "KAIST ART MUSEUM");
  assert.equal(page.socialImage, "https://a.example/main.jpg");
});
