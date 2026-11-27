/**
 * Center-piece 3D point sphere (Canvas 2D).
 * Ported from the user's RENDERER/CAMERA/POINT/FIREWORK demo (no jQuery).
 * Auto-rotates so motion is obvious even when the mouse is still.
 * Drawn into a small layer at the galaxy disc center — not a full-page black field.
 */

const AUXILIARY_LINE_COUNT = 16;
const MAX_TILT_ANGLE = Math.PI / 200;
const FIREWORK_INTERVAL = { min: 30, max: 100 };
const FOCUS_DISTANCE = 500;
const CAMERA_Z = -2300;
const CAMERA_OFFSET = 100;
const AUTO_ROT_X = 0.0055; // rad/frame at 60fps ≈ 19°/s, clearly moving
const AUTO_ROT_Y = 0.0095; // ≈ 33°/s

function randomRange(range) {
  return range.min + (range.max - range.min) * Math.random();
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

class Camera {
  constructor(sphere) {
    this.sphere = sphere;
    this.x = 0;
    this.y = 0;
    this.z = CAMERA_Z;
  }

  getCompensatedParameters(point) {
    const denominator = point.z - this.z;
    if (denominator <= CAMERA_OFFSET) return null;
    const scale = FOCUS_DISTANCE / denominator;
    const luminance = Math.min(80, scale * 250);
    const x = this.sphere.width / 2 + (point.x + this.x) * scale;
    const y = this.sphere.height / 2 - (point.y + this.y) * scale;
    const radius = point.radius * scale;
    if (x + radius < 0 || x - radius > this.sphere.width || y + radius < 0 || y - radius > this.sphere.height) {
      return null;
    }
    return { x, y, radius, luminance, scale };
  }
}

class Body {
  constructor(camera, x, y, z, hue, radius) {
    this.camera = camera;
    this.x = x;
    this.y = y;
    this.z = z;
    this.hue = hue;
    this.radius = radius;
  }

  rotateX(angle) {
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    const y = this.y * cos - this.z * sin;
    const z = this.z * cos + this.y * sin;
    this.y = y;
    this.z = z;
  }

  rotateY(angle) {
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    const x = this.x * cos - this.z * sin;
    const z = this.z * cos + this.x * sin;
    this.x = x;
    this.z = z;
  }

  axis3D() {
    return { x: this.x, y: this.y, z: this.z };
  }

  axis2D() {
    const p = this.camera.getCompensatedParameters(this);
    if (!p) return null;
    p.color = `hsl(${this.hue}, 80%, ${p.luminance}%)`;
    return p;
  }
}

class Point extends Body {
  constructor(camera, axis, radius) {
    super(camera, axis.x, axis.y, axis.z, 180, radius);
  }

  render(ctx) {
    const axis = this.axis2D();
    if (!axis) return;
    ctx.beginPath();
    ctx.fillStyle = axis.color;
    ctx.arc(axis.x, axis.y, axis.radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

class Particle extends Body {
  constructor(camera, x, y, z, hue, radius) {
    super(camera, x, y, z, hue, radius);
    const radian = Math.PI * 2 * Math.random();
    const velocity = Particle.velocity();
    const rate = Math.random();
    this.vx = velocity * Math.cos(radian) * rate;
    this.vy = velocity * Math.sin(radian) * rate;
    this.vz = Particle.velocity();
  }

  static velocity() {
    return (1 - Math.pow(Math.random(), 6)) * 30;
  }

  render(ctx) {
    const axis = this.axis2D();
    if (!axis) return;
    ctx.beginPath();
    ctx.fillStyle = axis.color;
    ctx.arc(axis.x, axis.y, axis.radius, 0, Math.PI * 2);
    ctx.fill();
    this.x += this.vx * axis.scale;
    this.y += this.vy * axis.scale;
    this.z += this.vz * axis.scale;
    this.vy += -0.98 * axis.scale;
    this.vx *= 0.98;
    this.vy *= 0.98;
    this.vz *= 0.98;
  }
}

class Firework extends Body {
  constructor(sphere, camera, opts = {}) {
    const axis = opts.axis || sphere.axis3D(Math.PI * Math.random(), Math.PI * 2 * Math.random());
    super(camera, axis.x, axis.y, axis.z, opts.hue ?? ((256 * Math.random()) | 0), sphere.fireworkRadius);
    this.sphere = sphere;
    this.maxCount = opts.maxCount ?? (randomRange({ min: 150, max: 300 }) | 0);
    this.count = opts.count ?? 0;
    this.status = opts.status ?? 0; // 0 crawl, 1 wait, 2 explode
    this.theta = 0;
    this.waitCount = opts.waitCount ?? (randomRange({ min: 30, max: 60 }) | 0);
    this.opacity = opts.opacity ?? 1;
    this.particles = [];
    const theta = randomRange({ min: 0, max: Math.PI * 2 });
    const vel = Math.PI / 160;
    this.velocityX = vel * Math.cos(theta);
    this.velocityY = vel * Math.sin(theta);
    if (this.status === 2) this._burst();
  }

  _burst() {
    this.particles = [];
    const n = 300;
    for (let i = 0; i < n; i++) {
      this.particles.push(new Particle(this.camera, this.x, this.y, this.z, this.hue, this.sphere.particleRadius));
    }
  }

  render(ctx) {
    if (this.status === 0) {
      const axis = this.axis2D();
      if (axis) {
        ctx.save();
        const fade =
          this.maxCount - this.count <= 30
            ? Math.max(0, 1 - (30 - this.maxCount + this.count) / 30)
            : 1;
        ctx.globalAlpha = fade;
        ctx.fillStyle = axis.color;
        ctx.translate(axis.x + Math.sin(this.theta) / 2, axis.y);
        this.rotateX(this.velocityX);
        this.rotateY(this.velocityY);
        ctx.beginPath();
        ctx.arc(0, 0, axis.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        this.rotateX(this.velocityX);
        this.rotateY(this.velocityY);
      }
      if (this.count++ >= this.maxCount) this.status = 1;
      this.theta += Math.PI / 10;
      this.theta %= Math.PI * 2;
      return true;
    }
    if (this.status === 1) {
      if (--this.waitCount <= 0) {
        this.status = 2;
        this._burst();
      }
      return true;
    }
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = this.opacity;
    for (const p of this.particles) p.render(ctx);
    ctx.restore();
    this.opacity -= 0.01;
    return this.opacity > 0;
  }
}

export class CenterSphere {
  /**
   * @param {{ layer: HTMLElement, isDragging?: () => boolean }} options
   */
  constructor(options) {
    this.layer = options.layer;
    this.isDragging = options.isDragging || (() => false);
    this.disc = this.layer.querySelector(".sphere-disc");
    this.trail = this.layer.querySelector(".sphere-trail");
    this.fore = this.layer.querySelector(".sphere-points");
    this.discCtx = this.disc.getContext("2d", { alpha: true });
    this.trailCtx = this.trail.getContext("2d", { alpha: true });
    this.foreCtx = this.fore.getContext("2d", { alpha: true });

    this.width = 1;
    this.height = 1;
    this.dpr = 1;
    this.visualRadius = 80;
    this.scatterRadius = 400;
    this.pointRadius = 12;
    this.fireworkRadius = 18;
    this.particleRadius = 8;
    this.camera = new Camera(this);
    this.points = [];
    this.fireworks = [];
    this.mouseTiltX = 0;
    this.mouseTiltY = 0;
    this.maxFireworkInterval = randomRange(FIREWORK_INTERVAL) | 0;
    this.fireworkInterval = this.maxFireworkInterval;
    this.running = false;
    this._raf = 0;
    this._onMove = (e) => this._pointerMove(e);
    this._onResize = () => {};
    window.addEventListener("pointermove", this._onMove, { passive: true });
  }

  axis3D(theta, phi) {
    const cosTheta = Math.cos(theta);
    const sinTheta = Math.sin(theta);
    return {
      x: this.scatterRadius * sinTheta * Math.cos(phi),
      y: this.scatterRadius * cosTheta,
      z: this.scatterRadius * sinTheta * Math.sin(phi),
    };
  }

  _rebuildPoints() {
    this.points = [];
    for (let i = 1; i < AUXILIARY_LINE_COUNT; i++) {
      const denom = AUXILIARY_LINE_COUNT * 2 - Math.abs(AUXILIARY_LINE_COUNT * 2 - i * 4);
      const deltaPhi = (Math.PI * 2) / denom;
      const theta = (Math.PI / AUXILIARY_LINE_COUNT) * i;
      for (let phi = 0; phi < Math.PI * 2; phi += deltaPhi) {
        this.points.push(new Point(this.camera, this.axis3D(theta, phi), this.pointRadius));
      }
    }
  }

  /**
   * Place and size the layer in the empty middle of the galaxy disc.
   * visual radius tracks the default inner void, with room for firework bursts.
   */
  syncToGalaxy(galaxy) {
    if (!galaxy) return;
    const visualRadius = clamp(galaxy.scale * 0.10, 80, 128);
    const layerSize = Math.round(visualRadius * 3.15);
    const changed = Math.abs(visualRadius - this.visualRadius) > 0.5 || Math.abs(this.layerSize - layerSize) > 1;
    this.visualRadius = visualRadius;
    this.layerSize = layerSize;
    this.layer.style.left = `${galaxy.cx}px`;
    this.layer.style.top = `${galaxy.cy}px`;
    this.layer.style.width = `${layerSize}px`;
    this.layer.style.height = `${layerSize}px`;
    if (changed || this.width !== layerSize) this._resizeCanvases(layerSize);
  }

  _resizeCanvases(size) {
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    this.dpr = dpr;
    this.width = size;
    this.height = size;
    for (const [canvas, ctx] of [
      [this.disc, this.discCtx],
      [this.trail, this.trailCtx],
      [this.fore, this.foreCtx],
    ]) {
      canvas.width = Math.round(size * dpr);
      canvas.height = Math.round(size * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    // World size so the projected sphere (equator, z=0) matches visualRadius.
    // R_proj = scatterRadius * FOCUS / -CAMERA_Z
    this.scatterRadius = this.visualRadius * (-CAMERA_Z) / FOCUS_DISTANCE;
    // Match the reference's small sparse dots (front ≈ 1.7% of sphere radius).
    const frontScale = FOCUS_DISTANCE / (-CAMERA_Z - this.scatterRadius);
    this.pointRadius = (this.visualRadius * 0.017) / frontScale;
    this.fireworkRadius = (this.visualRadius * 0.032) / frontScale;
    this.particleRadius = (this.visualRadius * 0.014) / frontScale;
    this.camera.z = CAMERA_Z;
    this._rebuildPoints();
    this._drawDisc();
    this.trailCtx.clearRect(0, 0, this.width, this.height);
  }

  _drawDisc() {
    const ctx = this.discCtx;
    const cx = this.width / 2;
    const cy = this.height / 2;
    const r = this.visualRadius * 1.18;
    ctx.clearRect(0, 0, this.width, this.height);
    const g = ctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
    g.addColorStop(0, "rgba(0, 0, 0, 0.96)");
    g.addColorStop(0.48, "rgba(0, 0, 0, 0.90)");
    g.addColorStop(0.7, "rgba(0, 0, 0, 0.58)");
    g.addColorStop(0.84, "rgba(0, 0, 0, 0.22)");
    g.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.width, this.height);
  }

  _pointerMove(e) {
    if (this.isDragging()) return;
    const rect = this.layer.getBoundingClientRect();
    // Tilt is based on position relative to the sphere center (the disc center).
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    // Use a wide region (the viewport) so moving around the galaxy nudges the tilt,
    // but keep the amplitude tiny like the original demo.
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;
    this.mouseTiltY = ((vw / 2 - e.clientX) / vw) * 2 * MAX_TILT_ANGLE;
    this.mouseTiltX = ((vh / 2 - e.clientY) / vh) * 2 * MAX_TILT_ANGLE;
  }

  start() {
    if (this.running) return;
    this.running = true;
    const loop = () => {
      if (!this.running) return;
      this.render();
      this._raf = requestAnimationFrame(loop);
    };
    this._raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this._raf);
  }

  destroy() {
    this.stop();
    window.removeEventListener("pointermove", this._onMove);
  }

  /**
   * Seed a mid-flight comet and/or a burst so a still can catch the effect.
   * @param {"comet" | "burst" | "both"} kind
   */
  seedFirework(kind = "both") {
    if (kind === "comet" || kind === "both") {
      this.fireworks.push(
        new Firework(this, this.camera, {
          status: 0,
          count: 40,
          maxCount: 180,
          hue: 28,
        }),
      );
      // A second, greener comet like the reference shot.
      this.fireworks.push(
        new Firework(this, this.camera, {
          status: 0,
          count: 70,
          maxCount: 200,
          hue: 120,
        }),
      );
    }
    if (kind === "burst" || kind === "both") {
      this.fireworks.push(
        new Firework(this, this.camera, {
          status: 2,
          opacity: 0.92,
          hue: 200,
        }),
      );
    }
    this.fireworkInterval = randomRange(FIREWORK_INTERVAL) | 0;
  }

  render() {
    const w = this.width;
    const h = this.height;
    if (w < 2) return;
    const rotX = AUTO_ROT_X + this.mouseTiltX;
    const rotY = AUTO_ROT_Y + this.mouseTiltY;

    for (const p of this.points) {
      p.rotateX(rotX);
      p.rotateY(rotY);
    }
    for (const f of this.fireworks) {
      f.rotateX(rotX);
      f.rotateY(rotY);
    }
    this.points.sort((a, b) => b.z - a.z);
    this.fireworks.sort((a, b) => b.z - a.z);

    const ctxF = this.foreCtx;
    ctxF.clearRect(0, 0, w, h);
    for (let i = this.points.length - 1; i >= 0; i--) {
      this.points[i].render(ctxF);
    }

    const ctxT = this.trailCtx;
    const cx = w / 2;
    const cy = h / 2;
    ctxT.save();
    ctxT.beginPath();
    ctxT.arc(cx, cy, this.visualRadius * 1.28, 0, Math.PI * 2);
    ctxT.clip();
    ctxT.fillStyle = "rgba(0, 0, 0, 0.12)";
    ctxT.fillRect(0, 0, w, h);
    for (let i = this.fireworks.length - 1; i >= 0; i--) {
      if (!this.fireworks[i].render(ctxT)) this.fireworks.splice(i, 1);
    }
    ctxT.restore();

    if (--this.fireworkInterval <= 0) {
      this.fireworks.push(new Firework(this, this.camera));
      this.maxFireworkInterval = randomRange(FIREWORK_INTERVAL) | 0;
      this.fireworkInterval = this.maxFireworkInterval;
    }
  }
}
