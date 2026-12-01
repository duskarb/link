import test from "node:test";
import assert from "node:assert/strict";
import { frameOf } from "../api/frame.js";

// A stand-in for fetch: answers by address, or throws the way Node does for a bad certificate.
function site(pages) {
  const asked = [];
  const fetchPage = async (url) => {
    asked.push(url.href);
    const page = pages[url.href];
    if (!page) throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ERR_TLS_CERT_ALTNAME_INVALID" } });
    if (page === "timeout") throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    return { status: page.status || 200, ok: (page.status || 200) < 300, headers: new Headers(page.headers || {}), body: null };
  };
  return { fetchPage, asked };
}

test("an http-only site (no working https) cannot run in a frame and shows as a record", async () => {
  const { fetchPage, asked } = site({ "http://raventower.kr/": {} });
  assert.equal(await frameOf("http://raventower.kr/", fetchPage), "blocked");
  // The address checked is the one the frame loads: the https one.
  assert.deepEqual(asked, ["https://raventower.kr/"]);
});

test("an http link whose https answers only with the host's error page is blocked", async () => {
  const { fetchPage } = site({ "https://raventower.kr/": { status: 403 } });
  assert.equal(await frameOf("http://raventower.kr/", fetchPage), "blocked");
});

test("an http link that redirects back to http over https is blocked", async () => {
  const { fetchPage } = site({ "https://example.com/": { status: 301, headers: { location: "http://example.com/" } } });
  assert.equal(await frameOf("http://example.com/", fetchPage), "blocked");
});

test("an http link that also works over https runs as before", async () => {
  const { fetchPage } = site({ "https://example.com/": {} });
  assert.equal(await frameOf("http://example.com/", fetchPage), "open");
});

test("a slow answer is no verdict, and an https link's error stays unknown", async () => {
  const slow = site({ "https://example.com/": "timeout" });
  await assert.rejects(frameOf("http://example.com/", slow.fetchPage));
  const down = site({ "https://example.com/": { status: 500 } });
  assert.equal(await frameOf("https://example.com/", down.fetchPage), null);
  const refuses = site({ "https://example.com/": { headers: { "x-frame-options": "DENY" } } });
  assert.equal(await frameOf("https://example.com/", refuses.fetchPage), "blocked");
});
