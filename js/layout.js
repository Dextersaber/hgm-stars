/**
 * Deterministic galaxy layout: provider/family clusters placed on
 * concentric elliptical orbits, with a small force-directed graph
 * inside each cluster.
 */

const FAMILY_PATTERNS = [
  [/^gpt-oss/, "gpt-oss"],
  [/^gpt-6/, "gpt-6"],
  [/^gpt-5/, "gpt-5"],
  [/^gpt-4o/, "gpt-4o"],
  [/^gpt-4/, "gpt-4"],
  [/^gpt-3/, "gpt-3"],
  [/^o[1-9]/, "o-series"],
  [/^chatgpt/, "chatgpt"],
  [/^dall-e|^dalle/, "dall-e"],
  [/^sora/, "sora"],
  [/^whisper/, "whisper"],
  [/^tts/, "tts"],
  [/^text-embedding|^embedding|^embed/, "embedding"],
  [/^moderation/, "moderation"],
  [/^gemini-4/, "gemini-4"],
  [/^gemini-3/, "gemini-3"],
  [/^gemini-2/, "gemini-2"],
  [/^gemini-flash|^gemini/, "gemini"],
  [/^gemma/, "gemma"],
  [/^claude-opus/, "claude-opus"],
  [/^claude-sonnet/, "claude-sonnet"],
  [/^claude-haiku/, "claude-haiku"],
  [/^claude/, "claude"],
  [/^qwen3/, "qwen3"],
  [/^qwen2/, "qwen2"],
  [/^qwq/, "qwq"],
  [/^qwen/, "qwen"],
  [/^deepseek-v4/, "deepseek-v4"],
  [/^deepseek-v3/, "deepseek-v3"],
  [/^deepseek-r1/, "deepseek-r1"],
  [/^deepseek/, "deepseek"],
  [/^llama-4/, "llama-4"],
  [/^llama-3/, "llama-3"],
  [/^llama/, "llama"],
  [/^grok-4/, "grok-4"],
  [/^grok-3/, "grok-3"],
  [/^grok/, "grok"],
  [/^glm-5/, "glm-5"],
  [/^glm-4/, "glm-4"],
  [/^glm/, "glm"],
  [/^kimi/, "kimi"],
  [/^mistral/, "mistral"],
  [/^mixtral/, "mixtral"],
  [/^codestral/, "codestral"],
  [/^pixtral/, "pixtral"],
  [/^magistral/, "magistral"],
  [/^devstral/, "devstral"],
  [/^nemotron/, "nemotron"],
  [/^hy[-.]?4|^hunyuan/, "hunyuan"],
  [/^ernie/, "ernie"],
  [/^seed/, "seed"],
  [/^doubao/, "doubao"],
  [/^wan[-.]/, "wan"],
];

const RING_COUNT = 6;
/** Radii of the six orbital rings, in world units (galaxy radius ≈ 1). */
export const RING_RADII = [0.22, 0.36, 0.50, 0.64, 0.78, 0.92];
/** Vertical squash of the disc, matching the screenshot's wide ellipse. */
export const ELLIPSE_ASPECT = 0.42;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function familyKey(model) {
  const s = String(model.slug || "").toLowerCase();
  for (const [re, key] of FAMILY_PATTERNS) {
    if (re.test(s)) return key;
  }
  const parts = s.split(/[-_:]/);
  return parts.slice(0, 2).join("-") || "other";
}

function clusterRadius(n) {
  return 0.020 + 0.012 * Math.sqrt(Math.max(1, n));
}

/**
 * Split catalog models into visual clusters (by provider, then family).
 */
export function groupModels(models) {
  const byProvider = new Map();
  for (const m of models) {
    const p = m.providerSlug || "unknown";
    if (!byProvider.has(p)) byProvider.set(p, []);
    byProvider.get(p).push(m);
  }

  const groups = [];
  for (const [provider, list] of byProvider) {
    const MAX = 22;
    if (list.length <= MAX) {
      groups.push({ provider, family: "all", models: list });
      continue;
    }
    const byFamily = new Map();
    for (const m of list) {
      const f = familyKey(m);
      if (!byFamily.has(f)) byFamily.set(f, []);
      byFamily.get(f).push(m);
    }
    const leftovers = [];
    for (const [family, flist] of byFamily) {
      if (flist.length < 3) {
        leftovers.push(...flist);
        continue;
      }
      if (flist.length <= MAX) {
        groups.push({ provider, family, models: flist });
      } else {
        const pack = 16;
        const sorted = [...flist].sort((a, b) => (b.tokens || 0) - (a.tokens || 0));
        for (let i = 0; i < sorted.length; i += pack) {
          groups.push({
            provider,
            family: `${family}-${Math.floor(i / pack) + 1}`,
            models: sorted.slice(i, i + pack),
          });
        }
      }
    }
    if (leftovers.length) {
      const pack = 14;
      for (let i = 0; i < leftovers.length; i += pack) {
        groups.push({
          provider,
          family: "other",
          models: leftovers.slice(i, i + pack),
        });
      }
    }
  }
  groups.sort((a, b) => b.models.length - a.models.length || (b.models[0]?.tokens || 0) - (a.models[0]?.tokens || 0));
  return groups;
}

function initClusterGraph(models, rng) {
  const n = models.length;
  const order = [...models.keys()].sort(
    (a, b) => (models[b].tokens || 0) - (models[a].tokens || 0)
  );
  const hubCount = n >= 12 ? 3 : n >= 6 ? 2 : Math.min(1, n);
  const hubs = new Set(order.slice(0, hubCount));

  const nodes = models.map((m, i) => {
    const isHub = hubs.has(i);
    const sat = !isHub && rng() < 0.18;
    const ang = rng() * Math.PI * 2;
    const rad = isHub ? 0.06 * rng() : sat ? 0.72 + rng() * 0.38 : 0.16 + Math.sqrt(rng()) * 0.42;
    return {
      model: m,
      x: Math.cos(ang) * rad,
      y: Math.sin(ang) * rad * 0.92,
      sat,
      i,
    };
  });

  const edges = [];
  const used = new Set();
  const dist = (a, b) => Math.hypot(nodes[a].x - nodes[b].x, nodes[a].y - nodes[b].y);
  const addEdge = (a, b, length) => {
    if (a === b) return;
    const i = Math.min(a, b);
    const j = Math.max(a, b);
    const key = `${i}-${j}`;
    if (used.has(key)) return;
    used.add(key);
    edges.push({ a: i, b: j, length });
  };

  const hubList = [...hubs];
  for (let i = 0; i < hubList.length; i++) {
    for (let j = i + 1; j < hubList.length; j++) addEdge(hubList[i], hubList[j], 0.16);
  }

  // Starburst: every leaf attaches to its nearest hub (occasionally via a short stem).
  for (let i = 0; i < n; i++) {
    if (hubs.has(i)) continue;
    let best = hubList[0] ?? 0;
    let bestD = Infinity;
    for (const h of hubList) {
      const d = dist(i, h);
      if (d < bestD) {
        bestD = d;
        best = h;
      }
    }
    addEdge(i, best, nodes[i].sat ? 0.38 : 0.20);
  }

  // A few short leaf–leaf links so the burst reads as a constellation, not a bicycle wheel.
  const extra = Math.floor(n * (n < 8 ? 0.25 : 0.4));
  const candidates = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (used.has(`${i}-${j}`)) continue;
      candidates.push({ i, j, d: dist(i, j) });
    }
  }
  candidates.sort((a, b) => a.d - b.d);
  for (let k = 0; k < Math.min(extra, candidates.length); k++) {
    const c = candidates[k];
    addEdge(c.i, c.j, Math.max(0.12, c.d * 0.85));
  }

  return { nodes, edges };
}

function simulate(nodes, edges, rng, steps = 200) {
  const n = nodes.length;
  if (n < 2) return;
  const vx = new Float64Array(n);
  const vy = new Float64Array(n);
  const charge = 0.42 + rng() * 0.16;
  const spring = 0.10 + rng() * 0.03;
  const gravity = 0.028 + rng() * 0.01;

  for (let s = 0; s < steps; s++) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = nodes[j].x - nodes[i].x;
        let dy = nodes[j].y - nodes[i].y;
        const d2 = dx * dx + dy * dy + 0.0004;
        const f = charge / d2;
        const fx = dx * f;
        const fy = dy * f;
        vx[i] -= fx;
        vy[i] -= fy;
        vx[j] += fx;
        vy[j] += fy;
      }
    }
    for (const e of edges) {
      const dx = nodes[e.b].x - nodes[e.a].x;
      const dy = nodes[e.b].y - nodes[e.a].y;
      const d = Math.hypot(dx, dy) + 1e-6;
      const f = (d - e.length) * spring;
      const fx = (dx / d) * f;
      const fy = (dy / d) * f;
      vx[e.a] += fx;
      vy[e.a] += fy;
      vx[e.b] -= fx;
      vy[e.b] -= fy;
    }
    for (let i = 0; i < n; i++) {
      vx[i] -= nodes[i].x * gravity;
      vy[i] -= nodes[i].y * gravity;
      vx[i] *= 0.62;
      vy[i] *= 0.62;
      nodes[i].x += vx[i];
      nodes[i].y += vy[i];
    }
  }
}

function normalizeCluster(nodes, targetR) {
  if (!nodes.length) return;
  let cx = 0;
  let cy = 0;
  for (const n of nodes) {
    cx += n.x;
    cy += n.y;
  }
  cx /= nodes.length;
  cy /= nodes.length;
  let maxR = 0.001;
  for (const n of nodes) {
    n.x -= cx;
    n.y -= cy;
    maxR = Math.max(maxR, Math.hypot(n.x, n.y));
  }
  const s = targetR / maxR;
  for (const n of nodes) {
    n.x *= s;
    n.y *= s;
  }
}

function assignRings(groups) {
  // Keep the very center relatively open; park large constellations on mid rings.
  const assignments = [];
  const ringBuckets = RING_RADII.map(() => []);
  const capacities = [3, 5, 6, 7, 8, 12];

  const scored = groups.map((g, i) => ({
    i,
    n: g.models.length,
    tokens: g.models.reduce((s, m) => s + (m.tokens || 0), 0),
  }));
  scored.sort((a, b) => b.n - a.n || b.tokens - a.tokens);

  for (const s of scored) {
    const n = s.n;
    let preferred;
    if (n >= 16) preferred = [1, 2, 3, 0];
    else if (n >= 8) preferred = [2, 3, 1, 4];
    else if (n >= 4) preferred = [3, 4, 2, 5, 1];
    else preferred = [4, 5, 3, 2];

    let ring = preferred[preferred.length - 1];
    for (const r of preferred) {
      if (ringBuckets[r].length < capacities[r]) {
        ring = r;
        break;
      }
    }
    // overflow: pick the least loaded ring except forcing everything inward
    if (ringBuckets[ring].length >= capacities[ring]) {
      let min = Infinity;
      for (let r = 1; r < RING_RADII.length; r++) {
        if (ringBuckets[r].length < min) {
          min = ringBuckets[r].length;
          ring = r;
        }
      }
    }
    ringBuckets[ring].push(s.i);
    assignments[s.i] = ring;
  }
  return assignments;
}

function placeOnRings(clusters, rng) {
  const byRing = RING_RADII.map(() => []);
  for (const c of clusters) byRing[c.ring].push(c);

  for (let r = 0; r < byRing.length; r++) {
    const list = byRing[r];
    if (!list.length) continue;
    const start = rng() * Math.PI * 2;
    // Slightly bias density toward the right so the hero type stays readable.
    const raw = list.map((_, i) => {
      const base = start + (i / list.length) * Math.PI * 2;
      const jitter = (rng() - 0.5) * (0.55 / Math.max(2, list.length));
      return base + jitter;
    });

    // Nudge angles that land behind the left-side typography a little outward/right.
    for (let i = 0; i < list.length; i++) {
      let ang = raw[i];
      const cos = Math.cos(ang);
      if (cos < -0.55 && rng() < 0.45) {
        ang += (rng() < 0.5 ? 1 : -1) * (0.35 + rng() * 0.4);
      }
      list[i].angle = ang;
      list[i].ringRadius = RING_RADII[r] + (rng() - 0.5) * 0.03;
      list[i].speed = (0.045 + rng() * 0.03) / (0.7 + RING_RADII[r]); // slower on outer rings
      if (rng() < 0.5) list[i].speed *= -1;
    }
  }

  // Resolve cluster overlaps by walking them apart along their ring.
  for (let iter = 0; iter < 40; iter++) {
    let moved = false;
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const a = clusters[i];
        const b = clusters[j];
        const ax = a.ringRadius * Math.cos(a.angle);
        const ay = a.ringRadius * ELLIPSE_ASPECT * Math.sin(a.angle);
        const bx = b.ringRadius * Math.cos(b.angle);
        const by = b.ringRadius * ELLIPSE_ASPECT * Math.sin(b.angle);
        const dx = bx - ax;
        const dy = by - ay;
        const d = Math.hypot(dx, dy);
        const minD = a.radius + b.radius + 0.018;
        if (d < minD && d > 1e-6) {
          const push = (minD - d) * 0.5;
          // Move primarily in angle.
          const s = push / Math.max(0.2, (a.ringRadius + b.ringRadius) * 0.5);
          const sign = Math.atan2(ay, ax) < Math.atan2(by, bx) ? 1 : -1;
          a.angle -= sign * s * 0.9;
          b.angle += sign * s * 0.9;
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
}

/**
 * Build the full layout: clusters, nodes (local + world rest pose), edges, dust, markers.
 */
export function buildLayout(models, seed = 0x5a1ad) {
  const rng = mulberry32(seed);
  const groups = groupModels(models);
  const rings = assignRings(groups);

  const clusters = groups.map((g, i) => {
    const { nodes, edges } = initClusterGraph(g.models, rng);
    simulate(nodes, edges, rng);
    const radius = clusterRadius(g.models.length);
    normalizeCluster(nodes, radius);
    return {
      id: i,
      provider: g.provider,
      family: g.family,
      radius,
      ring: rings[i],
      angle: 0,
      ringRadius: RING_RADII[rings[i]],
      speed: 0.04,
      tint: pickTint(g.provider, rng),
      nodes,
      edges,
    };
  });

  placeOnRings(clusters, rng);

  // Flatten nodes with a stable id and a size based on token volume.
  const tokenVals = models.map((m) => m.tokens || 0).filter((t) => t > 0).sort((a, b) => a - b);
  const p90 = tokenVals[Math.floor(tokenVals.length * 0.9)] || 1;
  const p70 = tokenVals[Math.floor(tokenVals.length * 0.7)] || 1;

  const allNodes = [];
  const allEdges = [];

  for (const c of clusters) {
    for (const n of c.nodes) {
      const tokens = n.model.tokens || 0;
      const log = Math.log10(tokens + 1);
      const logMax = Math.log10(Math.max(p90, 10) + 1);
      let size = 2.0 + (log / logMax) * 3.4;
      const featured = tokens >= p70 && (n.model.rank || 999) <= 36;
      const icon = featured && (n.model.rank || 999) <= 16;
      if (featured) size = Math.max(size, 3.8);
      if (icon) size = Math.max(size, 6.4);
      const accent = pickNodeColor(c, n, featured, rng);
      const node = {
        cluster: c.id,
        model: n.model,
        lx: n.x,
        ly: n.y,
        size,
        featured,
        icon,
        color: accent.color,
        halo: accent.halo,
        monogram: monogram(n.model.provider),
        wobblePhase: rng() * Math.PI * 2,
        wobbleAmp: 0.0015 + rng() * 0.0025,
        x: 0,
        y: 0,
      };
      n.ref = node;
      allNodes.push(node);
    }
    for (const e of c.edges) {
      allEdges.push({
        cluster: c.id,
        a: c.nodes[e.a].ref,
        b: c.nodes[e.b].ref,
      });
    }
  }

  // At most one monogram badge per cluster, so tight bursts don't stack letters.
  for (const c of clusters) {
    const icons = c.nodes.map((n) => n.ref).filter((n) => n.icon);
    icons.sort((a, b) => (a.model.rank || 999) - (b.model.rank || 999));
    for (const n of icons.slice(1)) {
      n.icon = false;
      n.size = Math.min(n.size, 5.0);
    }
  }

  // Decorative dust and tiny 2–3 node micro-constellations along the outer disc.
  const dust = [];
  const dustEdges = [];
  const dustCount = 90;
  for (let i = 0; i < dustCount; i++) {
    const ring = 0.55 + rng() * 0.55;
    const ang = rng() * Math.PI * 2;
    dust.push({
      angle0: ang,
      ring,
      speed: ((rng() < 0.5 ? -1 : 1) * (0.03 + rng() * 0.04)) / (0.7 + ring),
      size: 0.8 + rng() * 1.1,
      phase: rng() * Math.PI * 2,
      x: 0,
      y: 0,
    });
  }
  // Connect a handful of nearby dust grains into tiny asterisms.
  for (let k = 0; k < 16; k++) {
    const i = Math.floor(rng() * dustCount);
    let best = -1;
    let bestD = 0.08;
    const ix = dust[i].ring * Math.cos(dust[i].angle0);
    const iy = dust[i].ring * ELLIPSE_ASPECT * Math.sin(dust[i].angle0);
    for (let j = 0; j < dustCount; j++) {
      if (j === i) continue;
      const jx = dust[j].ring * Math.cos(dust[j].angle0);
      const jy = dust[j].ring * ELLIPSE_ASPECT * Math.sin(dust[j].angle0);
      const d = Math.hypot(jx - ix, jy - iy);
      if (d < bestD) {
        bestD = d;
        best = j;
      }
    }
    if (best >= 0) dustEdges.push([i, best]);
  }

  // Hollow marker rings, as in the reference (lavender / muted color circles).
  const markers = [];
  const markerColors = ["#c5b8f0", "#b9b4e8", "#d4c4f5", "#c8d4c0", "#c9c2e8"];
  for (let i = 0; i < 9; i++) {
    const ring = RING_RADII[1 + Math.floor(rng() * 4)] + (rng() - 0.5) * 0.06;
    markers.push({
      angle0: rng() * Math.PI * 2,
      ring,
      speed: ((rng() < 0.5 ? -1 : 1) * (0.04 + rng() * 0.025)) / (0.7 + ring),
      radius: 7 + rng() * 8,
      color: markerColors[Math.floor(rng() * markerColors.length)],
      x: 0,
      y: 0,
    });
  }

  return { clusters, nodes: allNodes, edges: allEdges, dust, dustEdges, markers };
}

const PROVIDER_TINTS = {
  openai: "green",
  anthropic: "orange",
  google: "blue",
  qwen: "purple",
  mistralai: "orange",
  "z-ai": "blue",
  deepseek: "blue",
  nvidia: "green",
  meta: "blue",
  "meta-llama": "blue",
  "x-ai": "gray",
  tencent: "green",
  moonshotai: "purple",
  amazon: "orange",
  cohere: "purple",
  perplexity: "teal",
  minimax: "orange",
  xiaomi: "orange",
  upstage: "orange",
  baidu: "blue",
};

const TINT_COLORS = {
  gray: { fill: "#5c5c66", halo: null },
  purple: { fill: "#7b6cb8", halo: "rgba(140, 120, 200, 0.45)" },
  orange: { fill: "#d08a48", halo: "rgba(208, 138, 72, 0.4)" },
  green: { fill: "#4ea07a", halo: "rgba(78, 160, 122, 0.4)" },
  blue: { fill: "#5b7fbe", halo: "rgba(91, 127, 190, 0.4)" },
  teal: { fill: "#4f9a9a", halo: "rgba(79, 154, 154, 0.4)" },
};

function pickTint(provider, rng) {
  if (PROVIDER_TINTS[provider]) return PROVIDER_TINTS[provider];
  const keys = ["gray", "gray", "gray", "purple", "blue"];
  return keys[Math.floor(rng() * keys.length)];
}

function pickNodeColor(cluster, node, featured, rng) {
  const baseGray = { color: "#6a6a72", halo: null };
  const tint = TINT_COLORS[cluster.tint] || TINT_COLORS.gray;
  // Most nodes stay gray; a minority pick up the cluster accent, plus featured ones.
  if (featured) {
    return { color: tint.fill, halo: tint.halo };
  }
  if (cluster.tint !== "gray" && rng() < 0.28) {
    return { color: tint.fill, halo: rng() < 0.25 ? tint.halo : null };
  }
  if (rng() < 0.08) {
    const extras = ["#8a7bb8", "#d08a48", "#4ea07a", "#5b7fbe"];
    return { color: extras[Math.floor(rng() * extras.length)], halo: null };
  }
  // Slight value jitter on gray nodes so the field isn't flat.
  const v = 96 + Math.floor(rng() * 28);
  return { color: `rgb(${v},${v},${v + 4})`, halo: null };
}

export function monogram(provider) {
  const p = String(provider || "?");
  if (p === "xAI") return "x";
  if (p === "NVIDIA") return "N";
  if (p === "OpenAI") return "O";
  if (p === "Hugging Face") return "h";
  return p.charAt(0).toUpperCase();
}

export const PROVIDER_COLORS = {
  OpenAI: "#10a37f",
  Anthropic: "#d97757",
  Google: "#4285f4",
  Qwen: "#7c5cfc",
  Mistral: "#ff7a00",
  "Zhipu AI": "#3859ff",
  DeepSeek: "#4d6bfe",
  NVIDIA: "#76b900",
  Meta: "#0668e1",
  xAI: "#111111",
  Tencent: "#1aad19",
  Moonshot: "#6d5cff",
  Amazon: "#ff9900",
  Cohere: "#d18c5c",
  Perplexity: "#20808d",
  MiniMax: "#e25c2a",
  Xiaomi: "#ff6900",
  Upstage: "#5b4cff",
  Baidu: "#2932e1",
  "Thinking Machines": "#111111",
  Alibaba: "#ff6a00",
  Microsoft: "#00a4ef",
  ByteDance: "#3b82f6",
  StepFun: "#6366f1",
  "Sakana AI": "#16a34a",
  "Aion Labs": "#7c3aed",
  InclusionAI: "#0ea5e9",
  "Nous Research": "#334155",
  AI21: "#0f766e",
  Inflection: "#c026d3",
  "Liquid AI": "#2563eb",
  IBM: "#054ada",
  "Black Forest Labs": "#111111",
  ElevenLabs: "#111111",
  AssemblyAI: "#2136f2",
};

export function providerColor(name) {
  if (PROVIDER_COLORS[name]) return PROVIDER_COLORS[name];
  const h = hashString(name || "p") % 360;
  return `hsl(${h}, 42%, 42%)`;
}
