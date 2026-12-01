import test from "node:test";
import assert from "node:assert/strict";
import { notice, sameSecret, POST } from "../api/invite-request.js";

test("the secret must match exactly", () => {
  assert.ok(sameSecret("abc", "abc"));
  assert.ok(!sameSecret("abd", "abc"));
  assert.ok(!sameSecret("", "abc"));
  assert.ok(!sameSecret("abc", undefined));
});
test("the notice escapes the address and links Settings", () => {
  const m = notice('a<b>@x.com');
  assert.ok(!m.html.includes("<b>"));
  assert.ok(m.text.includes("https://lakuna.app/settings"));
});
test("without setup it answers 503 and sends nothing", async () => {
  delete process.env.RESEND_API_KEY;
  const res = await POST(new Request("https://x/api/invite-request", { method: "POST", body: "{}" }));
  assert.equal(res.status, 503);
});
test("a wrong secret is refused", async () => {
  Object.assign(process.env, { INVITE_NOTIFY_SECRET: "s", RESEND_API_KEY: "k", INVITE_NOTIFY_TO: "o@x.com" });
  const res = await POST(new Request("https://x/api/invite-request", { method: "POST", headers: { "x-lakuna-secret": "t" }, body: '{"email":"a@b.co"}' }));
  assert.equal(res.status, 401);
});
test("with setup it mails the owner through Resend", async () => {
  Object.assign(process.env, { INVITE_NOTIFY_SECRET: "s", RESEND_API_KEY: "k", INVITE_NOTIFY_TO: "o@x.com" });
  const real = globalThis.fetch;
  let sent;
  globalThis.fetch = async (url, init) => { sent = { url, body: JSON.parse(init.body) }; return new Response("{}", { status: 200 }); };
  try {
    const res = await POST(new Request("https://x/api/invite-request", { method: "POST", headers: { "x-lakuna-secret": "s" }, body: '{"email":"a@b.co"}' }));
    assert.equal(res.status, 200);
    assert.equal(sent.url, "https://api.resend.com/emails");
    assert.deepEqual(sent.body.to, ["o@x.com"]);
    assert.equal(sent.body.reply_to, "a@b.co");
  } finally {
    globalThis.fetch = real;
  }
});

import { report, POST as dailyPOST } from "../api/daily-report.js";
test("the daily report names new members and escapes them", () => {
  const m = report({ members: 14, members_24h: 2, new_handles: ["a<b", "letter"], sharers_24h: 7 });
  assert.ok(m.subject.includes("14 members"));
  assert.ok(m.text.includes("@letter"));
  assert.ok(!m.html.includes("a<b"));
});
test("the daily report refuses a wrong secret", async () => {
  Object.assign(process.env, { INVITE_NOTIFY_SECRET: "s", RESEND_API_KEY: "k", INVITE_NOTIFY_TO: "o@x.com" });
  const res = await dailyPOST(new Request("https://x/api/daily-report", { method: "POST", headers: { "x-lakuna-secret": "t" }, body: "{}" }));
  assert.equal(res.status, 401);
});
