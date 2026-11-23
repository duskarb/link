// Content-based similarity for shared works. Pure functions with no I/O, so the
// Edge Function and the Node tests use the same code. Nothing here looks at
// views, likes or other activity: works are compared only by what they are.

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export function decodeEntities(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole, name) => {
    if (name[0] === "#") {
      const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return Number.isSafeInteger(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

function attributes(tag) {
  const attrs = {};
  for (const m of tag.matchAll(/([^\s=/>"']+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return attrs;
}

const clean = (text, max) => decodeEntities(text).replace(/\s+/g, " ").trim().slice(0, max);

const LAST_WINS = new Set(["og:title", "twitter:title", "og:description", "twitter:description", "description", "og:site_name"]);

/** Read what a page says about itself and which scripts it runs. */
export function extractPage(html, pageUrl) {
  html = html.slice(0, 2_000_000);
  const meta = {};
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attributes(m[0].slice(5));
    const key = (a.property || a.name || "").toLowerCase();
    if (!key || !a.content) continue;
    // Words about the page take the last value: a site template often writes its own defaults
    // first and the page's real title after them. Images keep the first, the page's main one.
    if (!(key in meta) || LAST_WINS.has(key)) meta[key] = a.content;
  }
  const scripts = [];
  const inline = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const a = attributes(m[1]);
    if (a.src) {
      try {
        scripts.push(new URL(a.src, pageUrl).href);
      } catch {}
    } else if (m[2].trim()) inline.push(m[2]);
  }
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const a = attributes(m[0].slice(5));
    if (/\bmodulepreload\b/i.test(a.rel || "") && a.href) {
      try {
        scripts.push(new URL(a.href, pageUrl).href);
      } catch {}
    }
  }
  const title = clean(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "", 200);
  const headings = [...html.matchAll(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/gi)]
    .map((m) => clean(m[1].replace(/<[^>]+>/g, " "), 200)).filter(Boolean).slice(0, 12);
  const body = clean(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|noscript|svg|template|head)\b[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<[^>]+>/g, " "),
    20_000,
  );
  return {
    title,
    description: clean(meta["og:description"] || meta.description || meta["twitter:description"] || "", 500),
    keywords: clean(meta.keywords || "", 300),
    socialTitle: clean(meta["og:title"] || meta["twitter:title"] || "", 200),
    socialImage: (meta["og:image:secure_url"] || meta["og:image"] || meta["twitter:image"] || meta["twitter:image:src"] || "").trim(),
    generator: clean(meta.generator || "", 100),
    lang: (html.match(/<html\b[^>]*\blang\s*=\s*["']?([\w-]+)/i)?.[1] || "").toLowerCase().slice(0, 16),
    headings,
    text: body,
    scripts: [...new Set(scripts)],
    inline: inline.join("\n").slice(0, 500_000),
    markup: html.replace(/<script\b[\s\S]*?<\/script\s*>/gi, " ").slice(0, 300_000),
  };
}

// Each entry names a technique as an artist would. Weight says how much sharing it
// means: two three.js pieces are related; two React sites are barely related.
export const TECHNIQUES = [
  { id: "three.js", weight: 1, implies: ["webgl"], test: /__THREE__|THREE\.(?:WebGLRenderer|Scene|PerspectiveCamera|Mesh)\b|\/three(?:@[\w.-]+)?\/(?:build|examples)\/|\/three(?:\.module)?(?:\.min)?\.js\b/ },
  { id: "react-three-fiber", label: "React Three Fiber", weight: 1, implies: ["three.js", "webgl"], test: /@react-three\/fiber|react-three-fiber/ },
  { id: "p5.js", weight: 1, test: /\bp5(?:@[\w.-]+)?\/lib\/p5|\/p5(?:\.min)?\.js\b|\bnew p5\(|p5\.prototype\b|p5\.instance\b/ },
  { id: "babylon.js", label: "Babylon.js", weight: 1, implies: ["webgl"], test: /\bBABYLON\.(?:Engine|Scene)\b|babylonjs|babylon(?:\.max)?(?:\.min)?\.js\b/ },
  { id: "pixijs", label: "PixiJS", weight: 1, implies: ["webgl"], test: /\bPIXI\.(?:Application|Sprite|Container)\b|pixi(?:\.min)?\.js\b|pixi\.js@|\bpixi\.js\b/ },
  { id: "a-frame", label: "A-Frame", weight: 1, implies: ["webgl"], test: /<a-scene\b|\baframe(?:@[\w.-]+)?(?:\.min)?\.js\b|\bAFRAME\.registerComponent\b/ },
  { id: "spline", label: "Spline", weight: 1, implies: ["webgl"], test: /@splinetool\/|prod\.spline\.design/ },
  { id: "hydra", label: "Hydra", weight: 1, implies: ["webgl"], test: /hydra-synth/ },
  { id: "webgpu", label: "WebGPU", weight: 1, test: /navigator\.gpu\b|\bGPUBufferUsage\b/ },
  { id: "webgl", label: "WebGL", weight: 0.7, test: /getContext\(\s*["'](?:webgl2?|experimental-webgl)["']|\bWebGL2?RenderingContext\b/ },
  { id: "shaders", label: "Shaders", weight: 0.6, test: /\bgl_FragColor\b|\bgl_FragCoord\b|precision\s+(?:highp|mediump)\s+float|#version 300 es/ },
  { id: "canvas", label: "Canvas", weight: 0.4, test: /getContext\(\s*["']2d["']/ },
  { id: "paper.js", label: "Paper.js", weight: 1, test: /\bpaper\.setup\(|\/paper(?:-full|-core)?(?:\.min)?\.js\b|paperjs/ },
  { id: "d3", label: "D3", weight: 0.9, test: /\/d3(?:@[\w.-]+)?(?:\/dist)?\/d3(?:\.min)?\.js|\bd3\.(?:select|selectAll|forceSimulation|geoPath)\(|\bd3-(?:selection|force|geo)\b/ },
  { id: "matter.js", label: "Matter.js", weight: 1, test: /\bMatter\.(?:Engine|World|Bodies|Composite)\b|matter-js|\/matter(?:\.min)?\.js\b/ },
  { id: "tone.js", label: "Tone.js", weight: 1, implies: ["web-audio"], test: /\bTone\.(?:Synth|Transport|start|Player)\b|\/tone(?:@[\w.-]+)?\/build\/|\/Tone(?:\.min)?\.js\b/ },
  { id: "web-audio", label: "Sound", weight: 0.7, test: /new\s+(?:window\.)?(?:webkit)?AudioContext\b|\bcreateOscillator\(|\bhowler(?:\.min)?\.js\b|\bnew Howl\(/ },
  { id: "camera", label: "Camera input", weight: 0.9, test: /getUserMedia\(/ },
  { id: "ml", label: "Machine learning", weight: 0.9, test: /\bml5(?:@[\w.-]+)?(?:\.min)?\.js|\bml5\.\w+\(|@tensorflow\/tfjs|@mediapipe\/|\bmediapipe\b|onnxruntime-web|transformers\.js|@xenova\/transformers/ },
  { id: "ai-api", label: "AI model", weight: 0.8, test: /api\.openai\.com|generativelanguage\.googleapis\.com|@google\/genai|api\.anthropic\.com|@anthropic-ai\// },
  { id: "gsap", label: "GSAP", weight: 0.6, test: /\bgsap(?:@[\w.-]+)?(?:\/dist)?\/|\bgsap\.(?:to|from|timeline|registerPlugin)\(|\bScrollTrigger\b|\bTweenMax\b/ },
  { id: "lottie", label: "Lottie", weight: 0.6, test: /lottie(?:-web|-player)?(?:\.min)?\.js|@lottiefiles|<lottie-player\b|\bbodymovin\b/ },
  { id: "rive", label: "Rive", weight: 0.8, test: /@rive-app\// },
  { id: "websocket", label: "Realtime", weight: 0.6, test: /new\s+WebSocket\(|socket\.io(?:\.min)?\.js|\/socket\.io\/|\bsupabase\.channel\(|firebaseio\.com/ },
  { id: "react", label: "React", weight: 0.25, test: /react-dom(?:\.production)?|__REACT_DEVTOOLS_GLOBAL_HOOK__|data-reactroot|_reactRootContainer|\bReactDOM\b/ },
  { id: "vue", label: "Vue", weight: 0.25, test: /__VUE__|\bvue(?:\.runtime)?(?:\.global)?(?:\.prod)?\.js\b|\bdata-v-[0-9a-f]{8}\b/ },
  { id: "svelte", label: "Svelte", weight: 0.25, test: /\bsvelte-[a-z0-9]{5,7}\b|__svelte|svelte\/internal/ },
  { id: "next.js", label: "Next.js", weight: 0.2, test: /\/_next\/static\/|__NEXT_DATA__/ },
  { id: "nuxt", label: "Nuxt", weight: 0.2, test: /\/_nuxt\/|__NUXT__/ },
  { id: "astro", label: "Astro", weight: 0.2, test: /<astro-island\b|\/_astro\// },
];
const TECH_BY_ID = new Map(TECHNIQUES.map((t) => [t.id, t]));
export const techLabel = (id) => TECH_BY_ID.get(id)?.label || id;

const SITE_KINDS = [
  { id: "video", weight: 0.8, hosts: /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com|vimeo\.com)$/ },
  { id: "repository", label: "Code repository", weight: 0.6, hosts: /(^|\.)(github\.com|gitlab\.com|codeberg\.org)$/ },
  { id: "codepen", label: "CodePen", weight: 0.6, hosts: /(^|\.)codepen\.io$/ },
  { id: "figma", label: "Figma", weight: 0.6, hosts: /(^|\.)figma\.com$/ },
];
for (const kind of SITE_KINDS) {
  kind.label ||= kind.id[0].toUpperCase() + kind.id.slice(1);
  TECH_BY_ID.set(kind.id, kind);
}

/** Name the techniques a page uses, from its markup, inline code, script URLs and bundles. */
export function detectTech({ markup = "", inline = "", scripts = [], bundles = [], generator = "" }, pageUrl = "") {
  const haystacks = [markup, inline, scripts.join("\n"), generator, ...bundles];
  const found = new Set();
  for (const t of TECHNIQUES) {
    if (haystacks.some((h) => h && t.test.test(h))) {
      found.add(t.id);
      for (const extra of t.implies || []) found.add(extra);
    }
  }
  try {
    const hostname = new URL(pageUrl).hostname;
    for (const kind of SITE_KINDS) if (kind.hosts.test(hostname)) found.add(kind.id);
  } catch {}
  return [...found].sort();
}

const STOPWORDS = new Set(`a about above after again all also am an and any are as at be because been before
being below between both but by can could did do does doing down during each few for from further had has have
having he her here hers him his how i if in into is it its just me more most my no nor not now of off on once only
or other our out over own same she should so some such than that the their them then there these they this those
through to too under until up very was we were what when where which while who whom why will with would you your
yours com www http https html index page site click here menu home loading javascript enable cookie cookies
please browser app new one two use using made make via get see view vercel github io netlify`.split(/\s+/));

const HANGUL = /^[가-힣]+$/;
const KOREAN_ENDINGS = /(으로|에서|에게|까지|부터|이다|입니다|합니다|하는|하고|했다|이랑|처럼|보다|에는|과|와|은|는|이|가|을|를|의|에|로|도|만|요)$/;

/**
 * Turn text into weighted terms. Latin words are lower-cased and lightly stemmed;
 * Korean words keep their stem and add character bigrams, which match across particles.
 * Bigram keys start with "·" so they never show up as a reason.
 */
export function addTerms(counts, text, weight = 1) {
  for (const raw of text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []) {
    const word = raw.replace(/['’-]+$/u, "");
    if (HANGUL.test(word)) {
      let stem = word;
      if (stem.length > 2) stem = stem.replace(KOREAN_ENDINGS, "");
      if (stem.length >= 2) counts[stem] = (counts[stem] || 0) + weight;
      for (let i = 0; i + 1 < stem.length && stem.length > 2; i++) {
        const gram = "·" + stem.slice(i, i + 2);
        counts[gram] = (counts[gram] || 0) + weight * 0.5;
      }
    } else if (/^\p{Script=Latin}/u.test(word)) {
      if (word.length < 3 || word.length > 30 || STOPWORDS.has(word) || /^\d+$/.test(word)) continue;
      const stem = word.length > 4 && word.endsWith("ies") ? word.slice(0, -3) + "y"
        : word.length > 3 && /[^s]s$/.test(word) ? word.slice(0, -1) : word;
      counts[stem] = (counts[stem] || 0) + weight;
    } else if (/^[\p{L}]/u.test(word) && word.length >= 2 && word.length <= 20) {
      counts[word] = (counts[word] || 0) + weight;
    }
  }
  return counts;
}

/** Words from the URL path, so even an unreachable page has something to compare. */
export function urlWords(value) {
  try {
    const url = new URL(value);
    return decodeURIComponent(url.pathname).replace(/[/_.\-+]+/g, " ").replace(/\b\d+\b/g, " ");
  } catch {
    return "";
  }
}

export function siteOf(value) {
  try {
    return new URL(value).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

/** Keep the strongest terms so each work's fingerprint stays small. */
export function topTerms(counts, limit = 60) {
  return Object.fromEntries(
    Object.entries(counts)
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .slice(0, limit)
      .map(([k, v]) => [k, Math.round(v * 100) / 100]),
  );
}

/** Build the stored fingerprint for one work. `page` is null when it could not be read. */
export function fingerprint({ url, title }, page, bundles = []) {
  const counts = {};
  addTerms(counts, title || "", 3);
  addTerms(counts, urlWords(url), 1);
  if (page) {
    addTerms(counts, [page.title, page.socialTitle].join(" "), 3);
    addTerms(counts, [page.description, page.keywords].join(" "), 2);
    addTerms(counts, page.headings.join(" "), 1.5);
    addTerms(counts, page.text, 1);
  }
  return {
    site: siteOf(url),
    description: page?.description || null,
    lang: page?.lang || null,
    tech: detectTech({ ...(page || {}), bundles }, url),
    terms: topTerms(counts),
  };
}

/** Inverse document frequency over the analysed works. */
export function documentFrequencies(works) {
  const df = new Map();
  for (const w of works) for (const term of Object.keys(w.terms || {})) df.set(term, (df.get(term) || 0) + 1);
  const n = works.length;
  return (term) => Math.log(1 + n / (1 + (df.get(term) || 0)));
}

function weighted(terms, idf) {
  const out = new Map();
  let norm = 0;
  for (const [term, count] of Object.entries(terms || {})) {
    const w = (1 + Math.log(count)) * idf(term);
    if (w <= 0) continue;
    out.set(term, w);
    norm += w * w;
  }
  return { vector: out, norm: Math.sqrt(norm) };
}

// How each signal contributes to the final score.
export const WEIGHTS = { terms: 0.55, tech: 0.35, site: 0.1 };
export const MIN_SCORE = 0.06;

/**
 * Compare two works. Returns a score in [0, 1] and the reasons that a reader
 * can check for themselves: shared techniques, shared words, the same site.
 */
export function compare(a, b, idf, cache = new Map()) {
  const vec = (w) => {
    if (!cache.has(w)) cache.set(w, weighted(w.terms, idf));
    return cache.get(w);
  };
  const va = vec(a), vb = vec(b);
  let dot = 0;
  const shared = [];
  const [small, large] = va.vector.size < vb.vector.size ? [va, vb] : [vb, va];
  for (const [term, w] of small.vector) {
    const other = large.vector.get(term);
    if (other) {
      dot += w * other;
      shared.push([term, w * other]);
    }
  }
  const termScore = va.norm && vb.norm ? dot / (va.norm * vb.norm) : 0;

  const ta = new Set(a.tech || []), tb = new Set(b.tech || []);
  let both = 0, either = 0;
  const sharedTech = [];
  for (const id of new Set([...ta, ...tb])) {
    const w = TECH_BY_ID.get(id)?.weight ?? 0.5;
    either += w;
    if (ta.has(id) && tb.has(id)) {
      both += w;
      sharedTech.push([id, w]);
    }
  }
  const techScore = either ? both / either : 0;
  const sameSite = Boolean(a.site && a.site === b.site);

  const score = WEIGHTS.terms * termScore + WEIGHTS.tech * techScore + WEIGHTS.site * (sameSite ? 1 : 0);
  return {
    score: Math.min(1, Math.round(score * 1000) / 1000),
    reasons: {
      tech: sharedTech.sort((x, y) => y[1] - x[1]).slice(0, 3).map(([id]) => techLabel(id)),
      terms: shared.filter(([t]) => !t.startsWith("·")).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([t]) => t),
      site: sameSite,
    },
  };
}

/** The most similar works to `work` among `works`, best first. */
export function neighbours(work, works, idf, { limit = 12, cache = new Map() } = {}) {
  const out = [];
  for (const other of works) {
    if (other.link_id === work.link_id) continue;
    const result = compare(work, other, idf, cache);
    if (result.score >= MIN_SCORE) out.push({ similar_id: other.link_id, ...result });
  }
  return out.sort((x, y) => y.score - x.score || (x.similar_id < y.similar_id ? -1 : 1)).slice(0, limit);
}
