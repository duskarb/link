import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { linkKey } from "./links.js";

const sites = JSON.parse(readFileSync(new URL("./dev/sites.json", import.meta.url)));
// Mirrors sampleId in dev/samples.js, which imports JSON the Vite way.
const sampleId = (n) => "5eed5eed-0000-4000-8000-" + n.toString(16).padStart(12, "0");

test("sample sites would pass the links table's checks", () => {
  const url = /^https?:\/\/[^/@\s]+\.[^/@\s]+([/?#][^\s]*)?$/;
  for (const site of sites) {
    assert.match(site.url, url, site.url);
    assert.ok(site.title.trim().length >= 1 && site.title.length <= 120, site.url);
    assert.ok(!Number.isNaN(Date.parse(site.created_at)), site.url);
  }
});

test("each sample is a different page", () => {
  const keys = sites.map((s) => linkKey(s.url));
  assert.equal(new Set(keys).size, keys.length);
});

test("sample ids match the link route", () => {
  for (const n of [1, sites.length]) assert.match(sampleId(n), /^[0-9a-f-]{36}$/);
});
