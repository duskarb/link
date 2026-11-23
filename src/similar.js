// "Related works": works connected to the one on screen because people saved them in
// the same collections, or because they contain the same things (shared techniques,
// shared words, the same site). Never by popularity.

/** One short line saying what two works have in common. */
export function reasonText(reasons = {}) {
  const parts = [];
  if (reasons.together > 1) parts.push("Saved together in " + reasons.together + " people’s collections");
  else if (reasons.together && reasons.collection?.title) parts.push("Saved together in “" + reasons.collection.title + "”");
  if (reasons.tech?.length) parts.push(reasons.tech.join(", "));
  if (reasons.terms?.length) parts.push("“" + reasons.terms.join("”, “") + "”");
  if (reasons.site && parts.length < 2) parts.push("Same site");
  return parts.slice(0, 2).join(" · ");
}

const requested = new Map();

/**
 * Ask the analyser to read these works (and a few others still waiting) once per visit.
 * A repeat request for the same work waits on the first one. It resolves false when the
 * function is not deployed.
 */
export function requestAnalysis(client, ids) {
  const key = [...ids].sort().join(",");
  if (!requested.has(key)) {
    requested.set(key, client.functions.invoke("analyze-links", { body: { ids } })
      .then(({ error }) => !error, () => false));
  }
  return requested.get(key);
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

/**
 * The one query for "what goes with this work": collection co-occurrence blended with
 * machine-made similarity (see supabase/migrations/20261123130000_recommendations.sql).
 * Returns [{ similar: link row, score, reasons }], best first. Falls back to machine
 * similarity alone where the recommendations migration is not applied yet.
 */
export async function recommendations(client, linkId, columns, limit = 6) {
  const { data, error } = await client.rpc("recommend_links", { p_link: linkId, p_limit: limit });
  if (error) return similarWorks(client, linkId, columns, limit);
  if (!data.length) return [];
  const { data: rows, error: linkError } = await client.from("links").select(columns)
    .in("id", data.map((r) => r.link_id));
  if (linkError) throw linkError;
  const byId = new Map(rows.map((l) => [l.id, l]));
  return data.filter((r) => byId.has(r.link_id))
    .map((r) => ({ similar: byId.get(r.link_id), score: r.score, reasons: r.reasons }));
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
  let rows = await recommendations(client, link.id, columns);
  draw(rows);
  // Collections may already connect a work the analyser has not read; read it anyway.
  if (!isCurrent() || await analysed(client, link.id)) return;
  if (await requestAnalysis(client, [link.id]) && isCurrent()) {
    rows = await recommendations(client, link.id, columns);
    draw(rows);
  }
}
