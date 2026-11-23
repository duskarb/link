export function normalizeUrl(value) {
  let raw = value.trim();
  if (!raw || /\s/.test(raw)) throw Error("Enter a web address.");
  if (!/^[a-z][a-z\d+.-]*:/i.test(raw)) raw = "https://" + raw;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw Error("Enter a valid web address.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    !url.hostname.includes(".") ||
    url.username ||
    url.password ||
    url.href.length > 2048
  )
    throw Error("Use an http or https web address without login details.");
  for (const key of [...url.searchParams.keys()])
    if (/^(utm_.+|fbclid|gclid)$/i.test(key)) url.searchParams.delete(key);
  return url.href;
}

export function youtubeEmbedUrl(value) {
  const url = new URL(value);
  if (!["https:", "http:"].includes(url.protocol)) return null;

  let id;
  if (["youtu.be", "www.youtu.be"].includes(url.hostname)) {
    id = url.pathname.slice(1);
  } else if (["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com",
              "www.youtube-nocookie.com", "youtube-nocookie.com"].includes(url.hostname)) {
    id = url.pathname === "/watch"
      ? url.searchParams.get("v")
      : url.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)\/?$/)?.[1];
  }
  if (!id || !/^[\w-]{11}$/.test(id)) return null;

  const embed = new URL("https://www.youtube-nocookie.com/embed/" + id);
  embed.searchParams.set("playsinline", "1");
  const time = url.searchParams.get("t") || url.searchParams.get("start")
    || new URLSearchParams(url.hash.slice(1)).get("t") || "";
  const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(time);
  if (parts) {
    const seconds = Number(parts[1] || 0) * 3600 + Number(parts[2] || 0) * 60 + Number(parts[3] || 0);
    if (Number.isSafeInteger(seconds) && seconds > 0) embed.searchParams.set("start", seconds);
  }
  return embed.href;
}
