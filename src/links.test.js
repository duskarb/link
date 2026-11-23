import test from "node:test";
import assert from "node:assert/strict";
import { commentUrls, normalizeUrl } from "./links.js";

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
