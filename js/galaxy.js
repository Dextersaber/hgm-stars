/**
 * Canvas 2D galaxy renderer.
 * Main canvas: rings, starburst clusters, spokes, nodes, hit-testing, orbit.
 * Effects canvas: occasional random twinkles (pointer-events: none).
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
    // Sparse: about 2.2 new flashes per second, 1–2 visible at once.
    this._twinkleAcc += dt * 2.2;
    const nodes = this.layout.nodes;
    if (!nodes.length) return;
    while (this._twinkleAcc >= 1) {
      this._twinkleAcc -= 1;
      if (this.twinkles.length >= 3) continue;
      const node = nodes[(Math.random() * nodes.length) | 0];
      if (this.twinkles.some((t) => t.node === node)) continue;
      this.twinkles.push({
        node,
        age: 0,
        duration: 0.35 + Math.random() * 0.4,
        peak: 0.55 + Math.random() * 0.35,
      });
    }
  }

  _advanceTwinkles(dt) {
    for (const tw of this.twinkles) tw.age += dt;
    this.twinkles = this.twinkles.filter((tw) => tw.age < tw.duration);
  }

  _drawTwinkles() {
    const ctx = this.fxCtx;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.width, this.height);
    for (const tw of this.twinkles) {
      const u = tw.age / tw.duration;
      const pulse = Math.sin(u * Math.PI) * tw.peak;
      const n = tw.node;
      const r = n.size + 3 + pulse * 8;
      const g = ctx.createRadialGradient(n.sx, n.sy, 0, n.sx, n.sy, r);
      g.addColorStop(0, `rgba(255,255,255,${0.95 * pulse})`);
      g.addColorStop(0.35, `rgba(255,255,255,${0.40 * pulse})`);
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255,255,255,${0.55 + 0.45 * pulse})`;
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, n.size + pulse * 1.15, 0, Math.PI * 2);
      ctx.fill();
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
