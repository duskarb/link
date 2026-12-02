// Local development only: a fetch for the Supabase client that adds the sample world
// (src/dev/samples.js) to what the database returns, and lets you act as a sample member.
//
// Reads of profiles, link_shares, comments and collections get the sample rows beside the
// real ones, filtered, ordered and limited the way the query asked. Nothing is ever written:
// a sample member's writes are refused here, before they reach the database.
//
// Acting as someone: open any page with ?as=<handle> (say ?as=mina_k) to be that sample
// member in this browser; ?as= alone goes back to being nobody. Use a private window for a
// second person.
import { world } from "./samples.js";
import { sampleInvites, sampleNotifications } from "./social.js";

const SIGNATURE = "sample-member";
const SAMPLE_TABLES = {
  profiles: () => world.profiles,
  link_shares: () => world.shares,
  comments: () => world.comments,
  collections: () => withSampleOrder(world.collections),
};
// Reorder on a sample collection is kept in this browser and read back as each item's position.
const ORDER_KEY = "sample-collection-order";
function sampleOrders() {
  try {
    return JSON.parse(localStorage.getItem(ORDER_KEY)) || {};
  } catch {
    return {};
  }
}
function withSampleOrder(collections) {
  const orders = sampleOrders();
  return collections.map((c) => {
    const order = orders[c.id];
    if (!order) return c;
    const place = new Map(order.map((id, n) => [id, n]));
    return { ...c, collection_items: c.collection_items.map((i) => ({ ...i, position: place.get(i.link_id) ?? null })) };
  });
}
const READ_ONLY_RPC = new Set(["invite_info", "invite_valid", "handle_available", "recommend_links", "my_notifications", "unread_notifications", "link_likers"]);

const storageKey = () =>
  "sb-" + new URL(import.meta.env.VITE_SUPABASE_URL).hostname.split(".")[0] + "-auth-token";
const json = (body, status = 200) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const b64 = (value) => btoa(unescape(encodeURIComponent(JSON.stringify(value)))).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

/** Be a sample member in this browser (or nobody, with an empty handle), then reload clean. */
export function actAs(handle) {
  const member = world.profiles.find((p) => p.handle === handle);
  if (member) {
    const exp = Math.floor(Date.now() / 1000) + 30 * 86400;
    const user = {
      id: member.user_id, aud: "authenticated", role: "authenticated",
      email: member.handle + "@sample.invalid", app_metadata: {}, user_metadata: { handle: member.handle },
    };
    const token = b64({ alg: "none", typ: "JWT" }) + "." + b64({ sub: user.id, exp, role: "authenticated" }) + "." + SIGNATURE;
    localStorage.setItem(storageKey(), JSON.stringify({
      access_token: token, refresh_token: SIGNATURE, token_type: "bearer", expires_in: 30 * 86400, expires_at: exp, user,
    }));
  } else if (actingAs()) {
    localStorage.removeItem(storageKey());
  }
  const url = new URL(location.href);
  url.searchParams.delete("as");
  location.replace(url);
}

/** The sample member this browser is acting as, if any. */
function actingAs() {
  try {
    const session = JSON.parse(localStorage.getItem(storageKey()));
    return session?.access_token?.endsWith("." + SIGNATURE) ? session.user : null;
  } catch {
    return null;
  }
}

// A tiny part of PostgREST: eq and in filters, order, limit.
function matches(row, params) {
  for (const [key, value] of params) {
    if (["select", "order", "limit", "offset"].includes(key)) continue;
    if (value.startsWith("eq.") && String(row[key]) !== value.slice(3)) return false;
    if (value.startsWith("in.(") && !value.slice(4, -1).split(",").map((v) => v.replace(/^"|"$/g, "")).includes(String(row[key]))) return false;
  }
  return true;
}
function ordered(rows, order) {
  if (!order) return rows;
  const keys = order.split(",").map((part) => {
    const [column, direction] = part.split(".");
    return [column, direction === "desc" ? -1 : 1];
  });
  return [...rows].sort((a, b) => {
    for (const [column, sign] of keys) {
      const x = a[column] ?? "", y = b[column] ?? "";
      if (x !== y) return (x < y ? -1 : 1) * sign;
    }
    return 0;
  });
}

/** fetch, with the sample world added. Pass the real fetch to wrap. */
export function sampleFetch(realFetch = fetch) {
  return async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    const method = (init.method || (typeof input === "string" ? "GET" : input.method) || "GET").toUpperCase();
    const headers = new Headers(init.headers || (typeof input === "string" ? undefined : input.headers));
    const me = actingAs();

    if (me) {
      // The database does not know this token: answer for it, and read as a visitor.
      if (url.pathname.startsWith("/auth/v1/user")) return json(me);
      if (url.pathname.startsWith("/auth/v1/logout")) {
        localStorage.removeItem(storageKey());
        return json(null, 204);
      }
      if (url.pathname.startsWith("/auth/v1/")) return json({ message: "Sample members cannot change their account." }, 400);
      const rpc = url.pathname.match(/^\/rest\/v1\/rpc\/([a-z_]+)/)?.[1];
      if (rpc === "my_invites") return json(sampleInvites(world, me.id));
      // Activity: notices from the sample world; opening it marks them read in this browser.
      const readKey = "sample-activity-read:" + me.id;
      const notices = () => sampleNotifications(world, me.id, Number(localStorage.getItem(readKey)) || 0);
      if (rpc === "my_notifications") return json(notices());
      if (rpc === "unread_notifications") return json(notices().filter((n) => !n.read_at).length);
      if (rpc === "read_notifications") {
        localStorage.setItem(readKey, String(Date.now()));
        return json(null, 204);
      }
      // Settings → Invite requests: mina_k plays the owner, with three made-up requests;
      // Done hides one in this browser.
      if (rpc === "owner_invite_requests" || rpc === "owner_clear_invite_request") {
        if (me.user_metadata?.handle !== "mina_k") return json(null);
        const doneKey = "sample-requests-done";
        const done = JSON.parse(localStorage.getItem(doneKey) || "[]");
        if (rpc === "owner_clear_invite_request") {
          localStorage.setItem(doneKey, JSON.stringify([...done, JSON.parse(init.body).p_id]));
          return json(true);
        }
        const day = 86400000;
        const requests = [
          { id: 3, email: "sora.park@example.com", created_at: new Date(Date.now() - 0.2 * day).toISOString() },
          { id: 2, email: "j.lee@example.org", created_at: new Date(Date.now() - 1.5 * day).toISOString() },
          { id: 1, email: "hello@studio.example", created_at: new Date(Date.now() - 4 * day).toISOString() },
        ].filter((r) => !done.includes(r.id));
        return json({ code: "LKN-SAMPLE-01", requests });
      }
      // Likes: the sample world's, with this browser's taps on top (kept as link id → on/off).
      const likesKey = "sample-likes:" + me.id;
      const taps = () => JSON.parse(localStorage.getItem(likesKey) || "{}");
      // Link id → when it was liked; a tap in this browser counts as liked when it was made.
      const likesOf = (userId) => {
        const on = new Map(world.likes.filter((k) => k.user_id === userId).map((k) => [k.link_id, k.created_at]));
        if (userId === me.id) for (const [id, v] of Object.entries(taps())) v ? on.set(id, v === true ? new Date().toISOString() : v) : on.delete(id);
        return on;
      };
      const likesTable = url.pathname === "/rest/v1/likes";
      if (likesTable && (method === "GET" || method === "HEAD")) {
        const rows = [...likesOf(me.id)].map(([link_id, created_at]) => ({ user_id: me.id, link_id, created_at }));
        return json(ordered(rows.filter((row) => matches(row, url.searchParams)), url.searchParams.get("order")));
      }
      if (likesTable && (method === "POST" || method === "DELETE")) {
        const id = method === "POST" ? [].concat(JSON.parse(init.body))[0].link_id : url.searchParams.get("link_id").slice(3);
        localStorage.setItem(likesKey, JSON.stringify({ ...taps(), [id]: method === "POST" && new Date().toISOString() }));
        return json(null, 201);
      }
      if (rpc === "link_likers") {
        const { p_link } = JSON.parse(init.body);
        const mine = world.shares.some((x) => x.link_id === p_link && x.user_id === me.id);
        if (!mine) return json([]);
        const person = new Map(world.profiles.map((p) => [p.user_id, p]));
        return json(world.likes.filter((k) => k.link_id === p_link && k.user_id !== me.id)
          .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
          .map((k) => ({ handle: person.get(k.user_id).handle, name: person.get(k.user_id).name, liked_at: k.created_at })));
      }
      if (rpc === "reorder_collection") {
        const { p_collection, p_links } = JSON.parse(init.body);
        const c = world.collections.find((x) => x.id === p_collection);
        if (!c || c.owner_id !== me.id) return json({ message: "Only the keeper of a collection can reorder it." }, 403);
        localStorage.setItem(ORDER_KEY, JSON.stringify({ ...sampleOrders(), [p_collection]: p_links }));
        return json(null, 204);
      }
      const writes = method !== "GET" && method !== "HEAD" && !(rpc && READ_ONLY_RPC.has(rpc));
      if (writes && !url.pathname.startsWith("/functions/")) {
        return json({ message: "You are a local sample member: nothing is saved. Visit with ?as= to stop." }, 403);
      }
      headers.delete("authorization");
    }

    // An invitation from a sample member opens like a real one.
    if (url.pathname === "/rest/v1/rpc/invite_info" && typeof init.body === "string" && init.body.includes("LKN-SAMPLE-")) {
      const n = Number(JSON.parse(init.body).p_code.slice(-2));
      const p = world.profiles[n - 1];
      return json(p ? { valid: true, handle: p.handle, name: p.name } : null);
    }

    const table = url.pathname.match(/^\/rest\/v1\/([a-z_]+)$/)?.[1];
    const accept = headers.get("accept") || "";
    const request = { ...init, method, headers };
    if (method !== "GET" || !SAMPLE_TABLES[table] || accept.includes("vnd.pgrst.object")) {
      return realFetch(typeof input === "string" ? input : input.url, request);
    }

    const params = url.searchParams;
    // Visitors may not read who wrote a real comment; a sample member reads as a visitor.
    if (me && table === "comments" && params.has("select")) {
      params.set("select", params.get("select").replace(/,?author_id\b/, ""));
    }
    const response = await realFetch(url.href, request);
    let real;
    if (response.ok) real = await response.json();
    else if (table === "link_shares") real = await sharesFromLinks(realFetch, url, headers);
    else return response;
    // Samples ride on the first page only, so paged reads do not repeat them.
    if (Number(params.get("offset") || 0) > 0) return json(real);
    const rows = ordered([...real, ...SAMPLE_TABLES[table]().filter((row) => matches(row, params))], params.get("order"));
    // A paged read (offset given) takes everything; a plain limit is applied to the mix.
    const limit = params.has("offset") ? 0 : Number(params.get("limit") || 0);
    return json(limit ? rows.slice(0, limit) : rows);
  };
}

// Before link_shares exists in the database, each link's own sharer stands in for it.
async function sharesFromLinks(realFetch, url, headers) {
  const links = new URL("/rest/v1/links?select=id,shared_by,created_at", url);
  const response = await realFetch(links.href, { headers });
  if (!response.ok) return [];
  return (await response.json()).filter((l) => l.shared_by)
    .map((l) => ({ link_id: l.id, user_id: l.shared_by, shared_at: l.created_at }));
}
