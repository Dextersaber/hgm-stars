/**
 * Canvas 2D galaxy renderer.
 * Rings, clusters, edges, nodes, dust, hit-testing and the orbital animation
 * are all drawn with CanvasRenderingContext2D — no WebGL / Three.js / SVG scene.
 */

import {
  buildLayout,
  ELLIPSE_ASPECT,
  RING_RADII,
  providerColor,
} from "./layout.js";

export class Galaxy {
  constructor(canvas, data, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: true, desynchronized: true });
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
    this._onResize = () => this.resize();
    this._onMove = (e) => this._pointer(e.clientX, e.clientY);
    this._onLeave = () => this._setHover(null);
    this._onClick = () => {
      /* hover is enough; click keeps the card open via pinned if desired */
    };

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

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTs = performance.now();
    const loop = (ts) => {
      if (!this.running) return;
      const dt = Math.min(0.064, (ts - this.lastTs) / 1000);
      this.lastTs = ts;
      if (!this.paused) this.time += dt;
      this._update(this.time);
      this._draw();
      this._raf = requestAnimationFrame(loop);
    };
    this._raf = requestAnimationFrame(loop);
  }

  resize() {
    const canvas = this.canvas;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    this.dpr = dpr;
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    canvas.width = Math.round(this.width * dpr);
    canvas.height = Math.round(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Galaxy sits slightly right of center so the hero type has room.
    this.cx = this.width * 0.54;
    this.cy = this.height * 0.50;
    this.scale = Math.max(this.width * 0.58, this.height * 1.08);
    if (!this.running) {
      this._update(this.time);
      this._draw();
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
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const cx = c.ringRadius * cos;
      const cy = c.ringRadius * sin;
      c.wx = cx;
      c.wy = cy;
      for (const n of c.nodes) {
        const node = n.ref;
        const wobbleX = Math.sin(t * 0.35 + node.wobblePhase) * node.wobbleAmp;
        const wobbleY = Math.cos(t * 0.28 + node.wobblePhase) * node.wobbleAmp * 0.7;
        const lx = node.lx + wobbleX;
        const ly = node.ly + wobbleY;
        // Keep cluster arms in the disc plane (silhouette stays a stable ellipse).
        const dx = lx * cos - ly * sin;
        const dy = lx * sin + ly * cos;
        const s = this.discToScreen(cx + dx, cy + dy);
        node.x = cx + dx;
        node.y = cy + dy;
        node.sx = s.x;
        node.sy = s.y;
      }
    }

    for (const d of this.layout.dust) {
      const ang = d.angle0 + d.speed * t;
      const s = this.discToScreen(d.ring * Math.cos(ang), d.ring * Math.sin(ang));
      d.sx = s.x;
      d.sy = s.y;
    }
    for (const m of this.layout.markers) {
      const ang = m.angle0 + m.speed * t;
      const s = this.discToScreen(m.ring * Math.cos(ang), m.ring * Math.sin(ang));
      m.sx = s.x;
      m.sy = s.y;
    }
  }

  _draw() {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    ctx.clearRect(0, 0, w, h);

    this._drawRings(ctx);
    this._drawDustEdges(ctx);
    this._drawMarkers(ctx);
    this._drawDust(ctx);
    this._drawEdges(ctx);
    this._drawNodes(ctx);
    if (this.hover) this._drawHover(ctx, this.hover);
  }

  _drawRings(ctx) {
    ctx.save();
    ctx.translate(this.cx, this.cy);
    // A few extra faint inner/outer guides so the disc feels deeper.
    const rings = [0.12, ...RING_RADII, 1.06];
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      ctx.beginPath();
      ctx.ellipse(0, 0, r * this.scale, r * ELLIPSE_ASPECT * this.scale, 0, 0, Math.PI * 2);
      const alpha = i === 0 || i === rings.length - 1 ? 0.045 : 0.075;
      ctx.strokeStyle = `rgba(70, 70, 82, ${alpha})`;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawEdges(ctx) {
    const hover = this.hover;
    const hoverCluster = hover ? hover.cluster : -1;
    ctx.lineCap = "round";
    for (const e of this.layout.edges) {
      const ax = e.a.sx;
      const ay = e.a.sy;
      const bx = e.b.sx;
      const by = e.b.sy;
      const linked = hover && (e.a === hover || e.b === hover);
      const same = hoverCluster === e.cluster;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      if (linked) {
        ctx.strokeStyle = "rgba(70, 70, 82, 0.55)";
        ctx.lineWidth = 1.15;
      } else if (same) {
        ctx.strokeStyle = "rgba(90, 90, 102, 0.30)";
        ctx.lineWidth = 0.85;
      } else {
        ctx.strokeStyle = "rgba(110, 110, 122, 0.22)";
        ctx.lineWidth = 0.75;
      }
      ctx.stroke();
    }
  }

  _drawDustEdges(ctx) {
    ctx.strokeStyle = "rgba(120, 120, 132, 0.14)";
    ctx.lineWidth = 0.6;
    for (const [i, j] of this.layout.dustEdges) {
      const a = this.layout.dust[i];
      const b = this.layout.dust[j];
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
    }
  }

  _drawDust(ctx) {
    ctx.fillStyle = "rgba(110, 110, 120, 0.45)";
    for (const d of this.layout.dust) {
      ctx.beginPath();
      ctx.arc(d.sx, d.sy, d.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawMarkers(ctx) {
    ctx.lineWidth = 1.15;
    for (const m of this.layout.markers) {
      ctx.beginPath();
      ctx.arc(m.sx, m.sy, m.radius, 0, Math.PI * 2);
      ctx.strokeStyle = m.color;
      ctx.globalAlpha = 0.55;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  _drawNodes(ctx) {
    const nodes = this.layout.nodes;
    // Pass 1: soft halos behind featured / accent nodes.
    for (const n of nodes) {
      if (!n.halo) continue;
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, n.size + 4.5, 0, Math.PI * 2);
      ctx.strokeStyle = n.halo;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    // Pass 2: regular nodes (no icon) so icons sit on top.
    for (const n of nodes) {
      if (n.icon) continue;
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, n.size, 0, Math.PI * 2);
      ctx.fillStyle = n.color;
      ctx.fill();
    }
    // Pass 3: icon / monogram nodes.
    for (const n of nodes) {
      if (!n.icon) continue;
      this._drawIconNode(ctx, n);
    }
  }

  _drawIconNode(ctx, n) {
    const r = n.size;
    const color = providerColor(n.model.provider);
    ctx.beginPath();
    ctx.arc(n.sx, n.sy, r + 1.1, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(20,20,28,0.10)";
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(n.sx, n.sy, r - 0.4, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${Math.max(8, r * 0.95)}px "Plus Jakarta Sans", ui-sans-serif, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(n.monogram, n.sx, n.sy + 0.3);
  }

  _drawHover(ctx, n) {
    ctx.beginPath();
    ctx.arc(n.sx, n.sy, n.size + 5, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(30, 30, 36, 0.55)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    // Re-draw the node on top of its highlight so the ring feels attached.
    if (n.icon) this._drawIconNode(ctx, n);
    else {
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, n.size + 0.6, 0, Math.PI * 2);
      ctx.fillStyle = n.color;
      ctx.fill();
    }
  }

  _pointer(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const hit = this._hitTest(x, y);
    this._setHover(hit);
  }

  _hitTest(x, y) {
    let best = null;
    let bestD = 14;
    for (const n of this.layout.nodes) {
      const dx = n.sx - x;
      const dy = n.sy - y;
      const d = Math.hypot(dx, dy);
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
      const digits = v >= 100 ? 0 : v >= 10 ? 1 : 1;
      const s = v.toFixed(digits).replace(/\.0$/, "");
      return s + suffix;
    }
  }
  return String(Math.round(n));
}
