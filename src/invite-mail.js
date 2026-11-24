// The invitation the owner sends to someone who asked for one. mailto: carries plain text
// only, so Write copies this HTML version to the clipboard to paste into the mail body
// (Gmail, Naver, Apple Mail keep it), and falls back to the plain text if copying fails.
const SITE = "https://lakuna.app";
const INK = "#1c1d19", MUTED = "#666863", PAPER = "#f3f1ec";
const SANS = "-apple-system, BlinkMacSystemFont, 'Helvetica Neue', Helvetica, Arial, sans-serif";

export const INVITE_SUBJECT = "You’re invited to Lakuna";
// The one line the mail opens with: select it and paste the designed letter over it.
export const PASTE_HINT = "[ Paste the invitation here: ⌘V or Ctrl+V. It is on your clipboard. ]";

const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** Plain text: short lines, the address alone on its line so every mail app links it. */
export function inviteText(invite) {
  return [
    "Hello,",
    "",
    "Thank you for asking. Here is your invitation to Lakuna:",
    "",
    invite,
    "",
    "Lakuna is a shared index of things made for the web: sites, sketches, tools and experiments, gathered by their links. Each one opens as it is, with the conversation beside it.",
    "",
    "Once you have shared three websites you made or love, you get a link of your own to invite five more people.",
    "",
    "See you there,",
    "Namkyu",
    SITE.replace("https://", ""),
  ].join("\n");
}

/** The same letter as HTML with inline styles, which is all a pasted email keeps. */
export function inviteHtml(invite) {
  const href = escape(invite);
  const p = (text, extra = "") =>
    `<p style="margin:0 0 16px;font:16px/1.55 ${SANS};color:${INK};${extra}">${text}</p>`;
  return `<div style="max-width:520px;margin:0;font-family:${SANS};color:${INK};">
<a href="${href}" style="display:block;text-decoration:none;border-radius:12px;overflow:hidden;background:${PAPER};margin:0 0 24px;"><img src="${SITE}/og-invite.png" width="520" alt="You’re invited to Lakuna" style="display:block;width:100%;max-width:520px;height:auto;border:0;border-radius:12px;" /></a>
${p("Hello,")}
${p("Thank you for asking. Here is your invitation to Lakuna.")}
<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:8px 0 12px;"><tr><td style="background:${INK};border-radius:999px;">
<a href="${href}" style="display:inline-block;padding:12px 24px;font:600 16px/1 ${SANS};color:#ffffff;text-decoration:none;border-radius:999px;">Join Lakuna →</a>
</td></tr></table>
<p style="margin:0 0 24px;font:13px/1.5 ui-monospace,'SF Mono',Menlo,monospace;"><a href="${href}" style="color:${MUTED};">${escape(invite.replace(/^https?:\/\//, ""))}</a></p>
${p("Lakuna is a shared index of things made for the web: sites, sketches, tools and experiments, gathered by their links. Each one opens as it is, with the conversation beside it.")}
${p("Once you have shared three websites you made or love, you get a link of your own to invite five more people.")}
${p("See you there,<br />Namkyu", "margin-top:24px;")}
<p style="margin:0;font:14px/1.5 ${SANS};"><a href="${SITE}" style="color:${MUTED};text-decoration:none;">[lakuna]</a></p>
</div>`;
}
