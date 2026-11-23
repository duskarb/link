// Reads a page's own title and preview image through /api/preview.

const cache = new Map();

/** Resolves to { title, cover, url } (any may be null; url is where a redirect landed); never rejects. */
export function linkPreview(url, timeout = 7000) {
  if (!cache.has(url)) {
    cache.set(url, fetch("/api/preview?url=" + encodeURIComponent(url), { signal: AbortSignal.timeout(timeout) })
      .then((r) => (r.ok ? r.json() : {}))
      .then((d) => ({ title: d.title || null, cover: d.cover || null, url: d.url || null }))
      .catch(() => {
        cache.delete(url);
        return { title: null, cover: null, url: null };
      }));
  }
  return cache.get(url);
}

/** True when a link still carries the host-name title the database gives before a page is read. */
export function hasPlaceholderTitle(link) {
  const host = link.url.split("/")[2] || "";
  return link.title === host || link.title === host.replace(/^www\./, "");
}
