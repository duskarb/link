// Whether a page lets other sites show it in a frame, read from its response headers.
// Only a refusal written in the headers counts; a page can still fail to load inside a
// frame for other reasons (a login wall, scripts that break out of frames).

const HOME = /^https?:\/\/(?:[\w-]+\.)*lakuna\.app$/i;

/** 'blocked' when X-Frame-Options or CSP frame-ancestors refuses other sites, else 'open'. */
export function frameStatus(headers) {
  const get = (name) => (typeof headers.get === "function" ? headers.get(name) : headers[name]) || "";
  const xfo = get("x-frame-options").trim().toLowerCase();
  if (xfo === "deny" || xfo === "sameorigin" || xfo.startsWith("allow-from")) return "blocked";
  for (const policy of get("content-security-policy").split(",")) {
    const directive = policy.split(";").map((d) => d.trim())
      .find((d) => /^frame-ancestors(\s|$)/i.test(d));
    if (!directive) continue;
    const sources = directive.split(/\s+/).slice(1).map((s) => s.toLowerCase());
    const allowed = sources.some((s) => s === "*" || s === "https:" || s === "https://*" || HOME.test(s));
    if (!allowed) return "blocked";
  }
  return "open";
}
