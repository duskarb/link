// "Similar works": works related to the one on screen by what they contain
// (shared techniques, shared words, the same site). Never by popularity.

/** One short line saying what two works have in common. */
export function reasonText(reasons = {}) {
  const parts = [];
  if (reasons.tech?.length) parts.push(reasons.tech.join(", "));
  if (reasons.terms?.length) parts.push("“" + reasons.terms.join("”, “") + "”");
  if (reasons.site && parts.length < 2) parts.push("Same site");
  return parts.slice(0, 2).join(" · ");
}

const requested = new Set();

/**
 * Ask the analyser to read this work (and a few others still waiting) once per visit.
 * It is a no-op when the function is not deployed.
 */
export async function requestAnalysis(client, ids) {
  const fresh = ids.filter((id) => !requested.has(id));
  if (!fresh.length) return false;
  fresh.forEach((id) => requested.add(id));
  try {
    const { error } = await client.functions.invoke("analyze-links", { body: { ids: fresh } });
    return !error;
  } catch {
    return false;
  }
}

export async function similarWorks(client, linkId, columns, limit = 6) {
  const { data, error } = await client.from("link_similar")
    .select("score,reasons,similar:links!similar_id(" + columns + ")")
    .eq("link_id", linkId)
    .order("score", { ascending: false })
    .order("similar_id")
    .limit(limit);
  if (error) throw error;
  return data.filter((row) => row.similar);
}

async function analysed(client, linkId) {
  const { data } = await client.from("link_features").select("analyzed_at").eq("link_id", linkId).maybeSingle();
  return Boolean(data);
}

/**
 * Fill the section for `link`. `isCurrent` guards against a reader who has moved on.
 * The first visit to a work nobody has analysed yet asks for an analysis and shows
 * the result as soon as it is ready.
 */
export async function showSimilar(client, link, { columns, card, section, list, isCurrent }) {
  const draw = (rows) => {
    if (!isCurrent()) return;
    list.replaceChildren(...rows.map((row) => card(row.similar, reasonText(row.reasons))));
    section.hidden = rows.length === 0;
  };
  section.hidden = true;
  list.replaceChildren();
  let rows = await similarWorks(client, link.id, columns);
  draw(rows);
  if (rows.length || !isCurrent() || await analysed(client, link.id)) return;
  if (await requestAnalysis(client, [link.id]) && isCurrent()) {
    rows = await similarWorks(client, link.id, columns);
    draw(rows);
  }
}
