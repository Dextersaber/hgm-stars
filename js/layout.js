/**
 * Lab-grouped starburst layout.
 * Each provider/lab is one tight firework cluster placed on an elliptical orbit.
 * Local cluster coordinates are isotropic (circular on screen) — only the
 * cluster *centers* sit on the perspective disc.
 */

/** Radii of the orbital rings, in disc units (galaxy radius ≈ 1). */
export const RING_RADII = [0.22, 0.36, 0.50, 0.64, 0.78, 0.92];
/** Vertical squash of the disc, matching the wide orbital ellipses. */
export const ELLIPSE_ASPECT = 0.42;

/** Merge catalog slugs that are the same lab. */
export const LAB_ALIASES = {
  "meta-llama": "meta",
  bytedance: "bytedance-seed",
};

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

export function canonicalLab(slug) {
  const s = String(slug || "unknown").replace(/^~/, "");
  return LAB_ALIASES[s] || s;
}

/** Visual radius of a lab burst in isotropic world units (× scale = pixels). */
export function clusterRadius(n) {
  // OpenAI ~67 → ~0.100 (≈ 95px at 1440×900). Small labs stay compact.
  return 0.024 + 0.0092 * Math.sqrt(Math.max(1, n));
}

/**
 * One cluster per lab, using the catalog as-is (no family splits).
 */
export function groupModels(models) {
  const byLab = new Map();
  for (const m of models) {
    const lab = canonicalLab(m.providerSlug);
    if (!byLab.has(lab)) byLab.set(lab, []);
    byLab.get(lab).push(m);
  }
  const groups = [];
  for (const [lab, list] of byLab) {
    const providerName = list.find((m) => canonicalLab(m.providerSlug) === lab)?.provider || lab;
    groups.push({
      provider: lab,
      providerName,
      family: "lab",
      models: list,
    });
  }
  groups.sort((a, b) => b.models.length - a.models.length || (b.models[0]?.tokens || 0) - (a.models[0]?.tokens || 0));
  return groups;
}

/**
 * Tight firework: dense core, long radial spokes, a few short lateral links.
 * Local coords are circular; a hole at the origin leaves room for the lab badge.
 */
function starburstGraph(models, rng) {
  const n = models.length;
  const rMax = clusterRadius(n);
  const rMin = Math.min(0.020, rMax * 0.22); // badge clearance
  const squash = 0.90 + rng() * 0.20;
  const rot = (rng() - 0.5) * 0.7;
  const cs = Math.cos(rot);
  const sn = Math.sin(rot);
  const golden = Math.PI * (3 - Math.sqrt(5));
  const spin = rng() * Math.PI * 2;

  const order = [...models].sort((a, b) => (b.tokens || 0) - (a.tokens || 0));
  const nodes = [];

  for (let i = 0; i < n; i++) {
    const ang0 = spin + i * golden + (rng() - 0.5) * 0.10;
    const roll = rng();
    let u;
    if (n === 1) {
      u = 0.45;
    } else if (i < Math.min(2, n)) {
      u = 0.04 + rng() * 0.14; // a couple of core nodes, still outside the badge
    } else if (roll < 0.14) {
      u = 0.74 + rng() * 0.26; // long spoke
    } else if (roll < 0.38) {
      u = 0.42 + rng() * 0.30; // mid arm
    } else {
      u = Math.pow(rng(), 0.75) * 0.46; // packed inner field
    }
    const r = rMin + u * (rMax - rMin);
    const x0 = Math.cos(ang0) * r;
    const y0 = Math.sin(ang0) * r * squash;
    const x = x0 * cs - y0 * sn;
    const y = x0 * sn + y0 * cs;
    nodes.push({ model: order[i], x, y, r, ang: ang0, i });
  }

  const edges = [];
  const used = new Set();
  const add = (a, b) => {
    if (a === b) return;
    const i = Math.min(a, b);
    const j = Math.max(a, b);
    const key = `${i}-${j}`;
    if (used.has(key)) return;
    used.add(key);
    edges.push({ a: i, b: j });
  };

  const byR = nodes.map((_, i) => i).sort((a, b) => nodes[a].r - nodes[b].r);
  for (const idx of byR) {
    const node = nodes[idx];
    let parent = -1;
    let best = Infinity;
    const cone = Math.PI / 4.5;
    for (const j of byR) {
      if (j === idx) continue;
      if (nodes[j].r > node.r * 0.78) continue;
      let dAng = Math.abs(nodes[j].ang - node.ang);
      dAng = Math.min(dAng, Math.PI * 2 - dAng);
      if (dAng > cone) continue;
      const d = Math.hypot(nodes[j].x - node.x, nodes[j].y - node.y);
      const score = d + dAng * node.r * 0.9;
      if (score < best) {
        best = score;
        parent = j;
      }
    }
    // Inner and many mid nodes speak straight to the lab center (under the badge).
    const inner = node.r < rMin + 0.38 * (rMax - rMin);
    if (parent < 0 || inner || rng() < 0.35) {
      edges.push({ a: idx, b: "center" });
    } else {
      add(idx, parent);
    }
  }

  // A handful of short lateral links so the core isn't only a bicycle wheel.
  const extra = Math.floor(n * 0.22);
  const candidates = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
      if (d < rMax * 0.28) candidates.push({ i, j, d });
    }
  }
  candidates.sort((a, b) => a.d - b.d);
  for (let k = 0; k < Math.min(extra, candidates.length); k++) add(candidates[k].i, candidates[k].j);

  return { nodes, edges, rMax };
}

function assignRings(groups) {
  const assignments = new Array(groups.length);
  const buckets = RING_RADII.map(() => []);
  const capacities = [5, 7, 9, 11, 13, 18];

  for (let i = 0; i < groups.length; i++) {
    const n = groups[i].models.length;
    let preferred;
    if (n >= 30) preferred = [1, 2, 0];
    else if (n >= 15) preferred = [2, 1, 3];
    else if (n >= 8) preferred = [3, 2, 4, 1];
    else if (n >= 4) preferred = [4, 3, 5, 2];
    else preferred = [5, 4, 3];

    let ring = preferred[preferred.length - 1];
    for (const r of preferred) {
      if (buckets[r].length < capacities[r]) {
        ring = r;
        break;
      }
    }
    buckets[ring].push(i);
    assignments[i] = ring;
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
    for (let i = 0; i < list.length; i++) {
      let ang = start + (i / list.length) * Math.PI * 2;
      ang += (rng() - 0.5) * (0.4 / Math.max(2, list.length));
      // Keep a little more room on the left for the hero type.
      if (Math.cos(ang) < -0.6 && rng() < 0.4) {
        ang += (rng() < 0.5 ? 1 : -1) * (0.3 + rng() * 0.35);
      }
      list[i].angle = ang;
      list[i].ringRadius = RING_RADII[r] + (rng() - 0.5) * 0.028;
      list[i].speed = ((rng() < 0.45 ? -1 : 1) * (0.032 + rng() * 0.022)) / (0.7 + RING_RADII[r]);
    }
  }

  const centerDist = (a, b) => {
    const ax = a.ringRadius * Math.cos(a.angle);
    const ay = a.ringRadius * Math.sin(a.angle);
    const bx = b.ringRadius * Math.cos(b.angle);
    const by = b.ringRadius * Math.sin(b.angle);
    // Screen-proportional: y is squashed by the disc, radii are isotropic.
    return Math.hypot(ax - bx, (ay - by) * ELLIPSE_ASPECT);
  };

  for (let iter = 0; iter < 60; iter++) {
    let moved = false;
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const a = clusters[i];
        const b = clusters[j];
        const d = centerDist(a, b);
        const minD = a.radius + b.radius + 0.016;
        if (d < minD && d > 1e-6) {
          const s = ((minD - d) / Math.max(0.2, (a.ringRadius + b.ringRadius) * 0.5)) * 0.55;
          const sign = Math.atan2(Math.sin(a.angle), Math.cos(a.angle)) < Math.atan2(Math.sin(b.angle), Math.cos(b.angle)) ? 1 : -1;
          a.angle -= sign * s;
          b.angle += sign * s;
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
}

export function buildLayout(models, seed = 0x5a1ad) {
  const rng = mulberry32(seed);
  const groups = groupModels(models);
  const rings = assignRings(groups);

  const clusters = groups.map((g, i) => {
    const { nodes, edges, rMax } = starburstGraph(g.models, rng);
    return {
      id: i,
      provider: g.provider,
      providerName: g.providerName,
      family: g.family,
      radius: rMax,
      ring: rings[i],
      angle: 0,
      ringRadius: RING_RADII[rings[i]],
      speed: 0.04,
      tint: pickTint(g.provider, rng),
      nodes,
      edges,
      sx: 0,
      sy: 0,
    };
  });

  placeOnRings(clusters, rng);

  const tokenVals = models.map((m) => m.tokens || 0).filter((t) => t > 0).sort((a, b) => a - b);
  const p90 = tokenVals[Math.floor(tokenVals.length * 0.9)] || 1;

  const allNodes = [];
  const allEdges = [];

  for (const c of clusters) {
    for (const n of c.nodes) {
      const tokens = n.model.tokens || 0;
      const log = Math.log10(tokens + 1);
      const logMax = Math.log10(Math.max(p90, 10) + 1);
      // Small, dense dots — not badge-sized icons.
      let size = 1.45 + (log / logMax) * 1.55;
      const featured = (n.model.rank || 999) <= 24 && tokens > 0;
      if (featured) size = Math.max(size, 2.6);
      const accent = pickNodeColor(c, n, featured, rng);
      const node = {
        cluster: c.id,
        model: n.model,
        lx: n.x,
        ly: n.y,
        size,
        featured,
        icon: false,
        color: accent.color,
        halo: accent.halo,
        monogram: monogram(n.model.provider),
        wobblePhase: rng() * Math.PI * 2,
        wobbleAmp: 0.0006 + rng() * 0.0010,
        x: 0,
        y: 0,
        sx: 0,
        sy: 0,
      };
      n.ref = node;
      allNodes.push(node);
    }
    for (const e of c.edges) {
      allEdges.push({
        cluster: c.id,
        a: typeof e.a === "number" ? c.nodes[e.a].ref : e.a,
        b: typeof e.b === "number" ? c.nodes[e.b].ref : e.b, // may be "center"
      });
    }
  }

  // Spare, faint dust only — labs themselves fill the disc.
  const dust = [];
  for (let i = 0; i < 28; i++) {
    const ring = 0.7 + rng() * 0.42;
    dust.push({
      angle0: rng() * Math.PI * 2,
      ring,
      speed: ((rng() < 0.5 ? -1 : 1) * (0.025 + rng() * 0.03)) / (0.7 + ring),
      size: 0.7 + rng() * 0.8,
      phase: rng() * Math.PI * 2,
      sx: 0,
      sy: 0,
    });
  }

  return {
    clusters,
    nodes: allNodes,
    edges: allEdges,
    dust,
    dustEdges: [],
    markers: [],
    labs: groups.map((g) => ({ slug: g.provider, name: g.providerName, count: g.models.length })),
  };
}

const PROVIDER_TINTS = {
  openai: "gray",
  anthropic: "gray",
  google: "blue",
  qwen: "purple",
  mistralai: "orange",
  "z-ai": "blue",
  deepseek: "blue",
  nvidia: "green",
  meta: "blue",
  "x-ai": "gray",
  tencent: "green",
  moonshotai: "purple",
  amazon: "orange",
  cohere: "purple",
  perplexity: "teal",
  minimax: "orange",
  "bytedance-seed": "blue",
};

const TINT_COLORS = {
  gray: { fill: "#6a6a72", halo: "rgba(165, 150, 210, 0.7)" },
  purple: { fill: "#7b6cb8", halo: "rgba(150, 130, 210, 0.65)" },
  orange: { fill: "#d08a48", halo: "rgba(208, 138, 72, 0.45)" },
  green: { fill: "#4ea07a", halo: "rgba(78, 160, 122, 0.4)" },
  blue: { fill: "#5b7fbe", halo: "rgba(91, 127, 190, 0.45)" },
  teal: { fill: "#4f9a9a", halo: "rgba(79, 154, 154, 0.4)" },
};

function pickTint(provider, rng) {
  if (PROVIDER_TINTS[provider]) return PROVIDER_TINTS[provider];
  const keys = ["gray", "gray", "gray", "purple", "blue"];
  return keys[Math.floor(rng() * keys.length)];
}

function pickNodeColor(cluster, node, featured, rng) {
  const tint = TINT_COLORS[cluster.tint] || TINT_COLORS.gray;
  // A few lavender halo rings, like the reference.
  const halo = rng() < (cluster.nodes.length > 12 ? 0.07 : 0.04) ? "rgba(165, 150, 210, 0.7)" : null;
  if (featured && rng() < 0.35) {
    return { color: tint.fill, halo: halo || tint.halo };
  }
  if (cluster.tint !== "gray" && rng() < 0.12) {
    return { color: tint.fill, halo };
  }
  if (rng() < 0.05) {
    const extras = ["#8a7bb8", "#d08a48", "#4ea07a", "#5b7fbe"];
    return { color: extras[Math.floor(rng() * extras.length)], halo };
  }
  const v = 100 + Math.floor(rng() * 24);
  return { color: `rgb(${v},${v},${v + 4})`, halo };
}

export function monogram(provider) {
  const p = String(provider || "?");
  if (p === "xAI") return "x";
  if (p === "NVIDIA") return "N";
  if (p === "OpenAI") return "O";
  if (p === "Zhipu AI") return "Z";
  return p.charAt(0).toUpperCase();
}

export const PROVIDER_COLORS = {
  OpenAI: "#10a37f",
  Anthropic: "#191919",
  Google: "#4285f4",
  Qwen: "#7c5cfc",
  Mistral: "#fa520f",
  "Zhipu AI": "#3859ff",
  DeepSeek: "#4d6bfe",
  NVIDIA: "#76b900",
  Meta: "#0467df",
  xAI: "#111111",
  Tencent: "#1aad19",
  Moonshot: "#6d5cff",
  Amazon: "#ff9900",
  Cohere: "#d18c5c",
  Perplexity: "#1fb8cd",
  MiniMax: "#e73562",
  Xiaomi: "#ff6900",
  Upstage: "#5b4cff",
  Baidu: "#2932e1",
  "ByteDance Seed": "#3c8cff",
  "Bytedance Seed": "#3c8cff",
  Microsoft: "#00a4ef",
  Alibaba: "#ff6a00",
};

export function providerColor(name) {
  if (PROVIDER_COLORS[name]) return PROVIDER_COLORS[name];
  const h = hashString(name || "p") % 360;
  return `hsl(${h}, 42%, 42%)`;
}

export function labSummary(labs, limit = 12) {
  const top = labs.slice(0, limit);
  const more = labs.length - top.length;
  const parts = top.map((l) => `${l.name} (${l.count})`);
  if (parts.length >= 2) {
    const last = parts.pop();
    const lead = parts.join(", ");
    const rest = more > 0 ? `, and ${last}, and ${more} more labs` : `, and ${last}`;
    return lead + rest;
  }
  return parts.join(", ") + (more > 0 ? `, and ${more} more labs` : "");
}
