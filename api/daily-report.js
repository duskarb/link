// POST /api/daily-report: once a day the database posts its numbers here (pg_cron, see
// supabase/migrations/20261201090000_daily_report.sql) and this mails them to the owner.
// It reuses the invite-request mail setup, so it needs no new settings:
//   INVITE_NOTIFY_SECRET, RESEND_API_KEY, INVITE_NOTIFY_TO, INVITE_NOTIFY_FROM (optional)
import { sameSecret } from "./invite-request.js";

const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const answer = (status, data) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export function report(s, site = "https://lakuna.app") {
  const handles = Array.isArray(s.new_handles) ? s.new_handles.map(String).slice(0, 50) : [];
  const rows = [
    ["Members", `${n(s.members)} (+${n(s.members_24h)} today)`],
    ["Sharing in last 24h", `${n(s.sharers_24h)} people`],
    ["Sharing in last 7 days", `${n(s.sharers_7d)} people`],
    ["Links shared", `${n(s.shares)} (+${n(s.shares_24h)} today)`],
    ["Collections", `${n(s.collections)} (+${n(s.collections_24h)} today)`],
    ["Invite requests waiting", String(n(s.invite_requests))],
  ];
  const joined = handles.length ? "New: " + handles.map((h) => "@" + h).join(", ") : "No new members today.";
  return {
    subject: `Lakuna today: ${n(s.members)} members, +${n(s.members_24h)} new, ${n(s.sharers_24h)} sharing`,
    text: rows.map(([k, v]) => `${k}: ${v}`).join("\n") + "\n\n" + joined + "\n\n" + site + "\n",
    html: `<div style="font:15px/1.55 -apple-system,BlinkMacSystemFont,'Helvetica Neue',Arial,sans-serif;color:#1c1d19;max-width:520px">
<table style="border-collapse:collapse;margin:0 0 16px">${rows
      .map(([k, v]) => `<tr><td style="padding:4px 16px 4px 0;color:#666863">${k}</td><td style="padding:4px 0"><strong>${escape(v)}</strong></td></tr>`)
      .join("")}</table>
<p style="margin:0 0 16px">${handles.length ? "New: " + handles.map((h) => `<a href="${site}/@${encodeURIComponent(h)}" style="color:#1c1d19">@${escape(h)}</a>`).join(", ") : "No new members today."}</p>
<p style="margin:0;color:#666863;font-size:13px">Sent every morning at 9:00 (Seoul).</p></div>`,
  };
}

export async function POST(request) {
  const env = process.env;
  if (!env.INVITE_NOTIFY_SECRET || !env.RESEND_API_KEY || !env.INVITE_NOTIFY_TO) {
    return answer(503, { error: "Owner mail is not set up." });
  }
  if (!sameSecret(request.headers.get("x-lakuna-secret"), env.INVITE_NOTIFY_SECRET)) {
    return answer(401, { error: "Not allowed." });
  }
  let stats;
  try {
    stats = await request.json();
  } catch {}
  if (!stats || typeof stats !== "object") return answer(400, { error: "No numbers." });
  const sent = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: "Bearer " + env.RESEND_API_KEY, "content-type": "application/json" },
    body: JSON.stringify({ from: env.INVITE_NOTIFY_FROM || "Lakuna <no-reply@lakuna.app>", to: [env.INVITE_NOTIFY_TO], ...report(stats) }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!sent?.ok) return answer(502, { error: "The mail did not go out.", status: sent?.status });
  return answer(200, { ok: true });
}
