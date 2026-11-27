/**
 * Canvas 2D galaxy renderer.
 * Main canvas: rings, starburst clusters, spokes, nodes, hit-testing, orbit.
 * Drag (left mouse / touch) yaws and pitches the view around the disc center.
 * Effects canvas: occasional single colored ring flashes (pointer-events: none).
 */

import {
  buildLayout,
  ELLIPSE_ASPECT,
  RING_RADII,
  labSummary,
} from "./layout.js";

/** Default tilt: cos(pitch) = ELLIPSE_ASPECT ≈ 0.42 (~65° from face-on). */
const DEFAULT_PITCH = Math.acos(ELLIPSE_ASPECT);
const PITCH_MIN = 0.22; // nearly face-on, aspect ≈ 0.98
const PITCH_MAX = 1.35; // flatter than default, aspect ≈ 0.22
const DRAG_THRESHOLD = 5;
const YAW_PER_PX = 0.0055;
const PITCH_PER_PX = 0.0042;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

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
    this.viewYaw = 0;
    this.viewPitch = DEFAULT_PITCH;
    this._dragPointerId = null;
    this._dragging = false;
    this._dragMoved = false;
    this._dragStartX = 0;
    this._dragStartY = 0;
    this._dragLastX = 0;
    this._dragLastY = 0;
    this._onResize = () => this.resize();
    this._onPointerDown = (e) => this._pointerDown(e);
    this._onPointerMove = (e) => this._pointerMove(e);
    this._onPointerUp = (e) => this._pointerUp(e);
    this._onLeave = () => {
      if (!this._dragging) this._setHover(null);
    };
    this._onDragStart = (e) => e.preventDefault();

    window.addEventListener("resize", this._onResize);
    canvas.addEventListener("pointerdown", this._onPointerDown);
    canvas.addEventListener("pointermove", this._onPointerMove);
    canvas.addEventListener("pointerup", this._onPointerUp);
    canvas.addEventListener("pointercancel", this._onPointerUp);
    canvas.addEventListener("pointerleave", this._onLeave);
    canvas.addEventListener("dragstart", this._onDragStart);

    this.resize();
  }

  destroy() {
    this.running = false;
    cancelAnimationFrame(this._raf);
    window.removeEventListener("resize", this._onResize);
    this.canvas.removeEventListener("pointerdown", this._onPointerDown);
    this.canvas.removeEventListener("pointermove", this._onPointerMove);
    this.canvas.removeEventListener("pointerup", this._onPointerUp);
    this.canvas.removeEventListener("pointercancel", this._onPointerUp);
    this.canvas.removeEventListener("pointerleave", this._onLeave);
    this.canvas.removeEventListener("dragstart", this._onDragStart);
    document.body.classList.remove("is-dragging-galaxy");
    this.canvas.classList.remove("is-dragging");
  }

  setPaused(paused) {
    this.paused = paused;
    if (!paused && this.running) {
      this.lastTs = performance.now();
      if (this.twinkles.length === 0) this.primeTwinkles(6);
    }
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
    if (!this.paused && this.twinkles.length === 0) this.primeTwinkles(6);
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

  /** Current vertical squash from the view pitch (default = ELLIPSE_ASPECT). */
  viewAspect() {
    return Math.cos(this.viewPitch);
  }

  /**
   * Project a point on the circular disc onto the screen.
   * Yaw spins the disc in its plane; pitch tilts it (foreshortening the Y axis).
   */
  discToScreen(discX, discY) {
    const c = Math.cos(this.viewYaw);
    const s = Math.sin(this.viewYaw);
    const x = discX * c - discY * s;
    const y = discX * s + discY * c;
    return {
      x: this.cx + x * this.scale,
      y: this.cy + y * this.viewAspect() * this.scale,
    };
  }

  /** Set the view orientation (radians). Omitted axes are left unchanged. */
  setView(yaw, pitch) {
    if (Number.isFinite(yaw)) this.viewYaw = yaw;
    if (Number.isFinite(pitch)) this.viewPitch = clamp(pitch, PITCH_MIN, PITCH_MAX);
    this._update(this.time);
    if (this.ctx) {
      this._draw();
      this._drawTwinkles();
      this.onFrame(this);
    }
  }

  _update(t) {
    const clusters = this.layout.clusters;
    const cosY = Math.cos(this.viewYaw);
    const sinY = Math.sin(this.viewYaw);
    for (const c of clusters) {
      const ang = c.angle + c.speed * t;
      const center = this.discToScreen(c.ringRadius * Math.cos(ang), c.ringRadius * Math.sin(ang));
      c.sx = center.x;
      c.sy = center.y;
      // Local firework coords stay isotropic (circular on screen), not disc-flattened,
      // but they spin with view yaw so the burst rotates with the map.
      for (const n of c.nodes) {
        const node = n.ref;
        const wobbleX = Math.sin(t * 0.35 + node.wobblePhase) * node.wobbleAmp;
        const wobbleY = Math.cos(t * 0.28 + node.wobblePhase) * node.wobbleAmp * 0.7;
        const lx = node.lx + wobbleX;
        const ly = node.ly + wobbleY;
        node.sx = center.x + (lx * cosY - ly * sinY) * this.scale;
        node.sy = center.y + (lx * sinY + ly * cosY) * this.scale;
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
      ctx.ellipse(0, 0, r * this.scale, r * this.viewAspect() * this.scale, 0, 0, Math.PI * 2);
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
    // About 5 new rings / sec, usually several on a desktop viewport, cap 12.
    this._twinkleAcc += dt * 5;
    if (!this.layout.nodes.length) return;
    while (this._twinkleAcc >= 1) {
      this._twinkleAcc -= 1;
      if (this.twinkles.length >= 12) continue;
      const node = this._pickTwinkleNode();
      if (!node) continue;
      this.twinkles.push(this._makeRipple(node, 0));
    }
  }

  /** Prefer on-screen nodes away from lab badges so flashes are actually visible. */
  _pickTwinkleNode() {
    const nodes = this.layout.nodes;
    const busy = new Set(this.twinkles.map((t) => t.node));
    const padX = 36;
    const padY = 36;
    const onScreen = [];
    const away = [];
    const colorful = [];
    for (const n of nodes) {
      if (busy.has(n)) continue;
      if (n.sx < padX || n.sx > this.width - padX || n.sy < padY || n.sy > this.height - padY) continue;
      onScreen.push(n);
      if (Math.hypot(n.lx, n.ly) <= 0.028) continue; // under the 28px lab badge
      away.push(n);
      if (!isGrayish(parseRgb(n.color))) colorful.push(n);
    }
    const pool = colorful.length >= 8 ? colorful : (away.length >= 8 ? away : (onScreen.length ? onScreen : nodes.filter((n) => !busy.has(n))));
    if (!pool.length) return null;
    return pool[(Math.random() * pool.length) | 0];
  }

  /**
   * Start a few rings mid-flight so the galaxy is already twinkling on first look.
   */
  primeTwinkles(count = 6) {
    if (this.paused) return;
    const ages = [0.12, 0.28, 0.4, 0.52, 0.66, 0.8, 0.22, 0.58];
    this.seedRipples(count, ages);
  }

  /**
   * Seed mid-life rings so a still (or ?ripple=1) can show the effect.
   * Also used to prime a few rings when ordinary playback starts.
   */
  seedRipples(count = 3, ages = [0.5, 0.5, 0.5]) {
    const nodes = this.layout.nodes;
    if (!nodes.length) return;
    const preferred = nodes.filter((n) => {
      const away = Math.hypot(n.lx, n.ly) > 0.028; // not under the 28px lab badge
      const colorful = !isGrayish(parseRgb(n.color));
      return away && colorful;
    });
    const fallback = nodes.filter((n) => Math.hypot(n.lx, n.ly) > 0.028);
    const pool = preferred.length >= count ? preferred : (fallback.length >= count ? fallback : nodes);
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
      const tw = this._makeRipple(node);
      tw.age = (ages[i] ?? 0.5) * tw.duration;
      return tw;
    });
  }

  _makeRipple(node, age = 0) {
    return {
      node,
      age,
      duration: 1.15 + Math.random() * 0.45,
      color: this._rippleRgb(node),
      peak: 0.78 + Math.random() * 0.14,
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
    // One thin colored ring — hollow center, slight expand, then fade.
    const pulse = Math.sin(u * Math.PI);
    if (pulse <= 0.02) return;
    // Mid-life radius ≈ 14px (OpenRouter crop); slight expand over the life.
    // Peak alpha stays modest so the stroke stays a light ring, not a heavy ink circle.
    const alpha = pulse * (0.55 + tw.peak * 0.22);
    const radius = n.size + 9.4 + u * 3.8;
    ctx.save();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = `rgba(${r},${g},${b},${alpha * 0.16})`;
    ctx.lineWidth = 2.15;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = `rgba(${r},${g},${b},${alpha})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  _canvasPoint(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  _pointer(clientX, clientY) {
    const { x, y } = this._canvasPoint(clientX, clientY);
    this._setHover(this._hitTest(x, y));
  }

  _pointerDown(e) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (this._dragPointerId !== null) return;
    e.preventDefault();
    this._dragPointerId = e.pointerId;
    this._dragging = false;
    this._dragMoved = false;
    this._dragStartX = this._dragLastX = e.clientX;
    this._dragStartY = this._dragLastY = e.clientY;
    this._pointer(e.clientX, e.clientY);
  }

  _pointerMove(e) {
    if (this._dragPointerId === e.pointerId) {
      const dx = e.clientX - this._dragLastX;
      const dy = e.clientY - this._dragLastY;
      const total = Math.hypot(e.clientX - this._dragStartX, e.clientY - this._dragStartY);
      if (!this._dragging && total >= DRAG_THRESHOLD) {
        this._dragging = true;
        this._dragMoved = true;
        this.canvas.classList.add("is-dragging");
        document.body.classList.add("is-dragging-galaxy");
        this._setHover(null);
        try {
          this.canvas.setPointerCapture(e.pointerId);
        } catch {
          /* already captured or unsupported */
        }
      }
      if (this._dragging) {
        e.preventDefault();
        this._dragLastX = e.clientX;
        this._dragLastY = e.clientY;
        this.viewYaw += dx * YAW_PER_PX;
        this.viewPitch = clamp(this.viewPitch + dy * PITCH_PER_PX, PITCH_MIN, PITCH_MAX);
        this._update(this.time);
        this._draw();
        this._drawTwinkles();
        this.onFrame(this);
        return;
      }
    }
    this._pointer(e.clientX, e.clientY);
  }

  _pointerUp(e) {
    if (this._dragPointerId !== e.pointerId && e.type !== "lostpointercapture") return;
    if (this._dragPointerId === null) return;
    const id = this._dragPointerId;
    const wasDragging = this._dragging;
    this._dragPointerId = null;
    this._dragging = false;
    this.canvas.classList.remove("is-dragging");
    document.body.classList.remove("is-dragging-galaxy");
    try {
      if (this.canvas.hasPointerCapture?.(id)) this.canvas.releasePointerCapture(id);
    } catch {
      /* already released */
    }
    this._pointer(e.clientX ?? this._dragLastX, e.clientY ?? this._dragLastY);
    this._dragMoved = wasDragging;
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
