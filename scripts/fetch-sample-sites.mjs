// Fetches the sites from list-explorations.vercel.app and writes them to
// src/dev/sites.json, the sample links `npm run dev` shows when the database is empty.
// The file is data only: it is parsed as JSON, never run.
//   node scripts/fetch-sample-sites.mjs
import { writeFile } from "node:fs/promises";
import { linkKey } from "../src/links.js";

const source = "https://list-explorations.vercel.app/data.js";
const text = await (await fetch(source)).text();
const json = text.trim().replace(/^window\.SITES\s*=\s*/, "").replace(/;\s*$/, "");
const seen = new Set();
// Newest first; a page listed twice (say once with utm_ tags) keeps its newest entry.
const sites = JSON.parse(json).filter((s) => !seen.has(linkKey(s.u)) && seen.add(linkKey(s.u))).map((s) => ({
  url: s.u,
  title: (s.t || s.h).trim().slice(0, 120),
  description: s.x || "",
  cover: s.i || null,
  kind: s.f || "",
  tags: s.g || [],
  note: s.n || "",
  created_at: s.c,
}));
const out = new URL("../src/dev/sites.json", import.meta.url);
await writeFile(out, JSON.stringify(sites, null, 1) + "\n");
console.log(sites.length + " sites → src/dev/sites.json");
