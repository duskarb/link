import test from "node:test";
import assert from "node:assert/strict";
import { inviteHtml, inviteText } from "./invite-mail.js";

const url = "https://lakuna.app/invite/LKN-GZ7T-9JT2";
test("the plain text puts the address alone on a line", () => {
  assert.ok(inviteText(url).split("\n").includes(url));
});
test("the HTML links the picture, the button and the address", () => {
  const html = inviteHtml(url);
  assert.equal(html.split(`href="${url}"`).length - 1, 3);
  assert.ok(html.includes("Join Lakuna"));
});
test("the HTML escapes what it is given", () => {
  assert.ok(!inviteHtml('https://x/"><b>').includes('"><b>'));
});
