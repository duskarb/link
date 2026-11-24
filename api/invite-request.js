// POST /api/invite-request: the database calls this when someone asks for an invite, and it
// mails the owner. It needs four Vercel environment variables; until they are set it answers
// 503 and nothing else happens (the request is still saved in invite_requests).
//   INVITE_NOTIFY_SECRET  the same random string stored in link_private.notify_settings
//   RESEND_API_KEY        from resend.com → API Keys
//   INVITE_NOTIFY_TO      the address that gets the mail
//   INVITE_NOTIFY_FROM    optional; defaults to no-reply@lakuna.app, the sender already
//                         verified in Resend for sign-up mail
import { timingSafeEqual } from "node:crypto";

const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const answer = (status, data) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

export function sameSecret(given, expected) {
  if (!given || !expected) return false;
  const a = Buffer.from(String(given)), b = Buffer.from(String(expected));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function notice(email, site = "https://lakuna.app") {
  const settings = site + "/settings";
  return {
    subject: "Lakuna: " + email + " asks for an invite",
    text: `${email} asked for an invite to Lakuna.\n\nSend one from Settings → Invite requests:\n${settings}\n`,
    html: `<div style="font:16px/1.55 -apple-system,BlinkMacSystemFont,'Helvetica Neue',Arial,sans-serif;color:#1c1d19;max-width:520px">
<p style="margin:0 0 16px"><strong>${escape(email)}</strong> asked for an invite to Lakuna.</p>
<p style="margin:0 0 16px"><a href="${settings}" style="display:inline-block;padding:10px 20px;background:#1c1d19;color:#fff;border-radius:999px;text-decoration:none;font-weight:600">Open Invite requests →</a></p>
<p style="margin:0;color:#666863;font-size:14px">Write sends them the invitation; Done clears the address.</p></div>`,
  };
}

export async function POST(request) {
  const env = process.env;
  if (!env.INVITE_NOTIFY_SECRET || !env.RESEND_API_KEY || !env.INVITE_NOTIFY_TO) {
    return answer(503, { error: "Invite notifications are not set up." });
  }
  if (!sameSecret(request.headers.get("x-lakuna-secret"), env.INVITE_NOTIFY_SECRET)) {
    return answer(401, { error: "Not allowed." });
  }
  let email;
  try {
    email = String((await request.json()).email || "").trim();
  } catch {}
  if (!email || email.length > 254) return answer(400, { error: "No email." });
  const mail = notice(email);
  const sent = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: "Bearer " + env.RESEND_API_KEY, "content-type": "application/json" },
    body: JSON.stringify({
      from: env.INVITE_NOTIFY_FROM || "Lakuna <no-reply@lakuna.app>",
      to: [env.INVITE_NOTIFY_TO],
      reply_to: email,
      ...mail,
    }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!sent?.ok) return answer(502, { error: "The mail did not go out.", status: sent?.status });
  return answer(200, { ok: true });
}
