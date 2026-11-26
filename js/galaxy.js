/**
 * Canvas 2D galaxy renderer.
 * Main canvas: rings, starburst clusters, spokes, nodes, hit-testing, orbit.
 * Effects canvas: colored halo + water-ripple flashes (pointer-events: none).
 */

import {
  buildLayout,
  ELLIPSE_ASPECT,
  RING_RADII,
  labSummary,
} from "./layout.js";

export class Galaxy {
  constructor(canvas, data, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: true, desynchronized: true });
    this.fxCanvas = options.fxCanvas || null;
    this.fxCtx = this.fxCanvas ? this.fxCanvas.getContext("2d", { alpha: true, desynchronized: true }) : null;
    this.onFrame = options.onFrame || (() => {});
    this.data = data;
    this.onHover = options.onHover || (() => {});
    this.paused = options.paused ?? false;
    this.layout = buildLayout(data.models, options.seed ?? 0x5a1ad);
    this.hover = null;
    this.pinned = null;
    this.time = 0;
    this.lastTs = 0;
    this.running = false;
    this.cx = 0;
    this.cy = 0;
    this.scale = 1;
    this.dpr = 1;
    this.width = 0;
    this.height = 0;
    this._raf = 0;
    this.twinkles = [];
    this._twinkleAcc = 0;
    this._onResize = () => this.resize();
    this._onMove = (e) => this._pointer(e.clientX, e.clientY);
    this._onLeave = () => this._setHover(null);

    window.addEventListener("resize", this._onResize);
    canvas.addEventListener("pointermove", this._onMove);
    canvas.addEventListener("pointerdown", this._onMove);
    canvas.addEventListener("pointerleave", this._onLeave);

    this.resize();
  }

  destroy() {
    this.running = false;
    cancelAnimationFrame(this._raf);
    window.removeEventListener("resize", this._onResize);
    this.canvas.removeEventListener("pointermove", this._onMove);
    this.canvas.removeEventListener("pointerdown", this._onMove);
    this.canvas.removeEventListener("pointerleave", this._onLeave);
  }

  setPaused(paused) {
    this.paused = paused;
    if (!paused && this.running) this.lastTs = performance.now();
  }

  highlight(modelId) {
    const node = this.layout.nodes.find((n) => n.model.id === modelId);
    if (!node) return null;
    this.pinned = node;
    this._setHover(node);
    return node;
  }

  clearHighlight() {
    this.pinned = null;
    this._setHover(null);
  }

  topModels(k = 12) {
    return this.data.models.filter((m) => m.rank).slice(0, k);
  }

  ariaLabel() {
    const labs = this.layout.labs || [];
    const summary = labSummary(labs);
    return `Every model as a point, grouped by the lab that makes it: ${summary}.`;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTs = performance.now();
    const loop = (ts) => {
      if (!this.running) return;
      const dt = Math.min(0.064, (ts - this.lastTs) / 1000);
      this.lastTs = ts;
      if (!this.paused) {
        this.time += dt;
        this._spawnTwinkles(dt);
        this._advanceTwinkles(dt);
      }
      this._update(this.time);
      this._draw();
      this._drawTwinkles();
      this.onFrame(this);
      this._raf = requestAnimationFrame(loop);
    };
    this._raf = requestAnimationFrame(loop);
  }

  resize() {
    const apply = (canvas, ctx) => {
      if (!canvas || !ctx) return;
      canvas.width = Math.round(this.width * this.dpr);
      canvas.height = Math.round(this.height * this.dpr);
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    };
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2.5, window.devicePixelRatio || 1);
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    apply(this.canvas, this.ctx);
    apply(this.fxCanvas, this.fxCtx);
    this.cx = this.width * 0.54;
    this.cy = this.height * 0.50;
    this.scale = Math.max(this.width * 0.58, this.height * 1.08);
    if (!this.running) {
      this._update(this.time);
      this._draw();
      this._drawTwinkles();
      this.onFrame(this);
    }
  }

  /** Project a point on the circular disc onto the screen's flattened ellipse. */
  discToScreen(discX, discY) {
    return {
      x: this.cx + discX * this.scale,
      y: this.cy + discY * ELLIPSE_ASPECT * this.scale,
    };
  }

  _update(t) {
    const clusters = this.layout.clusters;
    for (const c of clusters) {
      const ang = c.angle + c.speed * t;
      const center = this.discToScreen(c.ringRadius * Math.cos(ang), c.ringRadius * Math.sin(ang));
      c.sx = center.x;
      c.sy = center.y;
      // Local firework coords stay isotropic (circular on screen), not disc-flattened.
      for (const n of c.nodes) {
        const node = n.ref;
        const wobbleX = Math.sin(t * 0.35 + node.wobblePhase) * node.wobbleAmp;
        const wobbleY = Math.cos(t * 0.28 + node.wobblePhase) * node.wobbleAmp * 0.7;
        node.sx = center.x + (node.lx + wobbleX) * this.scale;
        node.sy = center.y + (node.ly + wobbleY) * this.scale;
      }
    }

    for (const d of this.layout.dust) {
      const ang = d.angle0 + d.speed * t;
      const s = this.discToScreen(d.ring * Math.cos(ang), d.ring * Math.sin(ang));
      d.sx = s.x;
      d.sy = s.y;
    }
  }

  _draw() {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    ctx.clearRect(0, 0, w, h);

    this._drawRings(ctx);
    this._drawDust(ctx);
    this._drawEdges(ctx);
    this._drawNodes(ctx);
    if (this.hover) this._drawHover(ctx, this.hover);
  }

  _drawRings(ctx) {
    ctx.save();
    ctx.translate(this.cx, this.cy);
    const rings = [0.12, ...RING_RADII, 1.06];
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      ctx.beginPath();
      ctx.ellipse(0, 0, r * this.scale, r * ELLIPSE_ASPECT * this.scale, 0, 0, Math.PI * 2);
      const alpha = i === 0 || i === rings.length - 1 ? 0.045 : 0.078;
      ctx.strokeStyle = `rgba(70, 70, 82, ${alpha})`;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();
  }

  _endpoint(ref, cluster) {
    if (ref === "center") return { x: cluster.sx, y: cluster.sy };
    return { x: ref.sx, y: ref.sy };
  }

  _drawEdges(ctx) {
    const hover = this.hover;
    const hoverCluster = hover ? hover.cluster : -1;
    ctx.lineCap = "round";
    const clusters = this.layout.clusters;
    for (const e of this.layout.edges) {
      const cluster = clusters[e.cluster];
      const a = this._endpoint(e.a, cluster);
      const b = this._endpoint(e.b, cluster);
      const linked =
        hover &&
        ((e.a !== "center" && e.a === hover) || (e.b !== "center" && e.b === hover));
      const same = hoverCluster === e.cluster;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      if (linked) {
        ctx.strokeStyle = "rgba(70, 70, 82, 0.55)";
        ctx.lineWidth = 1.05;
      } else if (same) {
        ctx.strokeStyle = "rgba(90, 90, 102, 0.28)";
        ctx.lineWidth = 0.7;
      } else {
        ctx.strokeStyle = "rgba(110, 110, 122, 0.20)";
        ctx.lineWidth = 0.65;
      }
      ctx.stroke();
    }
  }

  _drawDust(ctx) {
    ctx.fillStyle = "rgba(110, 110, 120, 0.35)";
    for (const d of this.layout.dust) {
      ctx.beginPath();
      ctx.arc(d.sx, d.sy, d.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawNodes(ctx) {
    const nodes = this.layout.nodes;
    for (const n of nodes) {
      if (!n.halo) continue;
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, n.size + 4.2, 0, Math.PI * 2);
      ctx.strokeStyle = n.halo;
      ctx.lineWidth = 1.15;
      ctx.stroke();
    }
    for (const n of nodes) {
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, n.size, 0, Math.PI * 2);
      ctx.fillStyle = n.color;
      ctx.fill();
    }
  }

  _drawHover(ctx, n) {
    ctx.beginPath();
    ctx.arc(n.sx, n.sy, n.size + 4.5, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(30, 30, 36, 0.55)";
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(n.sx, n.sy, n.size + 0.5, 0, Math.PI * 2);
    ctx.fillStyle = n.color;
    ctx.fill();
  }

  _spawnTwinkles(dt) {
    // Sparse: ~0.85 new ripples per second, usually 1–2 on screen.
    this._twinkleAcc += dt * 0.85;
    const nodes = this.layout.nodes;
    if (!nodes.length) return;
    while (this._twinkleAcc >= 1) {
      this._twinkleAcc -= 1;
      if (this.twinkles.length >= 3) continue;
      const node = nodes[(Math.random() * nodes.length) | 0];
      if (this.twinkles.some((t) => t.node === node)) continue;
      this.twinkles.push(this._makeRipple(node, 0));
    }
  }

  /**
   * Seed mid-life ripples so a still (or ?ripple=1) can show the effect.
   * Default animation stays sparse; this is only for demo / captures.
   */
  seedRipples(count = 3, ages = [0.28, 0.46, 0.62]) {
    const nodes = this.layout.nodes;
    if (!nodes.length) return;
    const preferred = nodes.filter((n) => !isGrayish(parseRgb(n.color)));
    const pool = preferred.length >= count ? preferred : nodes;
    const picks = [];
    const usedClusters = new Set();
    // Spread across labs when possible.
    for (const n of shuffle(pool)) {
      if (picks.length >= count) break;
      if (usedClusters.has(n.cluster) && picks.length < count - 1 && pool.length > count) continue;
      if (picks.includes(n)) continue;
      picks.push(n);
      usedClusters.add(n.cluster);
    }
    while (picks.length < Math.min(count, nodes.length)) {
      const n = nodes[(Math.random() * nodes.length) | 0];
      if (!picks.includes(n)) picks.push(n);
    }
    this.twinkles = picks.slice(0, count).map((node, i) => {
      const duration = 1.85;
      const tw = this._makeRipple(node, (ages[i] ?? 0.5) * duration);
      tw.duration = duration;
      return tw;
    });
  }

  _makeRipple(node, age = 0) {
    const rings = Math.random() < 0.7 ? 2 : 1;
    return {
      node,
      age,
      duration: 1.55 + Math.random() * 0.7,
      color: this._rippleRgb(node),
      maxRadius: 34 + node.size * 8 + Math.random() * 12,
      rings,
      ringDelay: 0.2 + Math.random() * 0.08,
      peak: 0.62 + Math.random() * 0.18,
    };
  }

  _rippleRgb(node) {
    const own = parseRgb(node.color);
    if (own && !isGrayish(own)) return soften(own);
    const cluster = this.layout.clusters[node.cluster];
    const tint = cluster && TINT_RGB[cluster.tint];
    if (tint && cluster.tint !== "gray") return soften(tint);
    // Gray labs still get a quiet chromatic ripple, stable per node.
    const palette = [
      [123, 108, 184],
      [208, 138, 72],
      [78, 160, 122],
      [91, 127, 190],
      [79, 154, 154],
      [176, 112, 150],
    ];
    let h = 0;
    const id = node.model?.id || "";
    for (let i = 0; i < id.length; i++) h = (h * 33 + id.charCodeAt(i)) >>> 0;
    return palette[h % palette.length];
  }

  _advanceTwinkles(dt) {
    for (const tw of this.twinkles) tw.age += dt;
    this.twinkles = this.twinkles.filter((tw) => tw.age < tw.duration);
  }

  _drawTwinkles() {
    const ctx = this.fxCtx;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.width, this.height);
    for (const tw of this.twinkles) this._drawRipple(ctx, tw);
  }

  _drawRipple(ctx, tw) {
    const n = tw.node;
    const x = n.sx;
    const y = n.sy;
    const [r, g, b] = tw.color;
    const u = Math.max(0, Math.min(1, tw.age / tw.duration));
    // Halo blooms early, then recedes while the rings keep traveling.
    const haloT = Math.max(0, Math.min(1, tw.age / (tw.duration * 0.6)));
    const haloPulse = Math.sin(Math.min(1, haloT) * Math.PI) * tw.peak;
    if (haloPulse > 0.02) {
      const haloR = n.size + 10 + haloPulse * 20;
      const glow = ctx.createRadialGradient(x, y, 0, x, y, haloR);
      glow.addColorStop(0, `rgba(255,255,255,${0.50 * haloPulse})`);
      glow.addColorStop(0.18, `rgba(${r},${g},${b},${0.62 * haloPulse})`);
      glow.addColorStop(0.48, `rgba(${r},${g},${b},${0.28 * haloPulse})`);
      glow.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, haloR, 0, Math.PI * 2);
      ctx.fill();
      // Soft colored core on the star itself.
      ctx.fillStyle = `rgba(${r},${g},${b},${0.72 * haloPulse})`;
      ctx.beginPath();
      ctx.arc(x, y, n.size + 1.2 + haloPulse * 1.6, 0, Math.PI * 2);
      ctx.fill();
    }

    const ringCount = tw.rings || 1;
    for (let i = 0; i < ringCount; i++) {
      const delay = i * (tw.ringDelay || 0.22);
      const local = (tw.age - delay) / (tw.duration - delay);
      if (local <= 0 || local >= 1) continue;
      const tt = easeOutCubic(local);
      const radius = n.size + 4 + tt * tw.maxRadius;
      const fade = Math.pow(1 - local, 1.05);
      const alpha = fade * tw.peak * (i === 0 ? 0.95 : 0.7);
      const width = (3.6 - tt * 1.5) * (i === 0 ? 1 : 0.88);
      // Wide wash + a slightly crisper mid-line so the ripple reads on white.
      drawSoftRing(ctx, x, y, radius, width * 2.1, r, g, b, alpha * 0.42);
      drawSoftRing(ctx, x, y, radius, width * 0.85, r, g, b, alpha);
    }
  }

  _pointer(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    this._setHover(this._hitTest(x, y));
  }

  _hitTest(x, y) {
    let best = null;
    let bestD = 12;
    for (const n of this.layout.nodes) {
      const d = Math.hypot(n.sx - x, n.sy - y);
      const thresh = Math.max(bestD, n.size + 8);
      if (d <= thresh && (!best || d < bestD)) {
        best = n;
        bestD = d;
      }
    }
    return best;
  }

  _setHover(node) {
    const prev = this.hover;
    this.hover = node;
    if (node) this.canvas.classList.add("is-hot");
    else this.canvas.classList.remove("is-hot");
    if (prev !== node) this.onHover(node || null);
  }
}


const TINT_RGB = {
  gray: [123, 108, 184],
  purple: [123, 108, 184],
  orange: [208, 138, 72],
  green: [78, 160, 122],
  blue: [91, 127, 190],
  teal: [79, 154, 154],
};

function parseRgb(color) {
  if (!color || typeof color !== "string") return null;
  if (color[0] === "#") {
    let h = color.slice(1);
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (h.length !== 6) return null;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const m = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  return m ? [+m[1], +m[2], +m[3]] : null;
}

function isGrayish(rgb) {
  if (!rgb) return true;
  return Math.max(...rgb) - Math.min(...rgb) < 18;
}

function soften(rgb) {
  // Keep chroma (light backgrounds wash out pale tints) but avoid neon.
  const avg = (rgb[0] + rgb[1] + rgb[2]) / 3;
  return rgb.map((c) => Math.round(Math.max(0, Math.min(255, avg + (c - avg) * 1.12))));
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function shuffle(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    const tmp = a[i];
    a[i] = a[j];
    a[j] = tmp;
  }
  return a;
}

function drawSoftRing(ctx, x, y, radius, width, r, g, b, alpha) {
  if (radius <= 0 || alpha <= 0.01) return;
  const inner = Math.max(0, radius - width);
  const outer = radius + width;
  const grad = ctx.createRadialGradient(x, y, inner, x, y, outer);
  grad.addColorStop(0, `rgba(${r},${g},${b},0)`);
  grad.addColorStop(0.42, `rgba(${r},${g},${b},${alpha})`);
  grad.addColorStop(0.58, `rgba(${r},${g},${b},${alpha})`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, outer, 0, Math.PI * 2);
  ctx.fill();
}

export function formatTokens(n) {
  if (!n || n <= 0) return null;
  const units = [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ];
  for (const [div, suffix] of units) {
    if (n >= div) {
      const v = n / div;
      const digits = v >= 10 ? 1 : 1;
      const s = v.toFixed(digits).replace(/\.0$/, "");
      return s + suffix;
    }
  }
  return String(Math.round(n));
}
