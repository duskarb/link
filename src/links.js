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
