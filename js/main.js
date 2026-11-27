import { Galaxy, formatTokens } from "./galaxy.js";
import { CenterSphere } from "./sphere.js";
import { providerColor, monogram, canonicalLab } from "./layout.js";

const canvas = document.getElementById("galaxy");
const fxCanvas = document.getElementById("galaxy-fx");
const sphereLayer = document.getElementById("sphere-layer");
let galaxyRef = null;
const sphere = new CenterSphere({
  layer: sphereLayer,
  isDragging: () => !!(galaxyRef && galaxyRef._dragging),
});
window.__sphere = sphere;
const badgeLayer = document.getElementById("lab-badges");
const tooltip = document.getElementById("tooltip");
const tipIcon = document.getElementById("tip-icon");
const tipProvider = document.getElementById("tip-provider");
const tipName = document.getElementById("tip-name");
const tipPeriod = document.getElementById("tip-period");
const tipStats = document.getElementById("tip-stats");
const tipBadges = document.getElementById("tip-badges");
const pauseBtn = document.getElementById("pause-btn");
const iconPause = pauseBtn.querySelector(".icon-pause");
const iconPlay = pauseBtn.querySelector(".icon-play");
const exploreBtn = document.getElementById("explore-btn");
const countEl = document.getElementById("model-count");

const params = new URLSearchParams(location.search);
const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const startPaused = params.has("paused") || params.get("pause") === "1" || prefersReduced;

const [data, iconManifest] = await Promise.all([
  fetch("./data/models.json").then((r) => {
    if (!r.ok) throw new Error(`Failed to load models.json (${r.status})`);
    return r.json();
  }),
  fetch("./icons/brands/manifest.json")
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({})),
]);

function iconSrc(labSlug) {
  const key = canonicalLab(labSlug);
  return iconManifest[key] ? `./${iconManifest[key]}` : null;
}

countEl.textContent = `${data.models.length}+`;
tipPeriod.textContent = data.period?.label || "Last 7 days";

const badgeEls = new Map();

function buildBadges(galaxy) {
  badgeLayer.replaceChildren();
  badgeEls.clear();
  for (const c of galaxy.layout.clusters) {
    const src = iconSrc(c.provider);
    // Always badge labs with a real mark; monograms only for mid/large bursts
    // so the periphery does not fill with letter tiles.
    if (!src && c.nodes.length < 5) continue;
    const el = document.createElement("div");
    el.className = "lab-badge";
    el.dataset.lab = c.provider;
    const inner = document.createElement("div");
    inner.className = "lab-badge-inner";
    if (src) {
      const img = document.createElement("img");
      img.src = src;
      img.alt = "";
      img.draggable = false;
      inner.append(img);
    } else {
      const letter = document.createElement("span");
      letter.className = "lab-badge-letter";
      letter.textContent = monogram(c.providerName);
      letter.style.background = providerColor(c.providerName);
      inner.append(letter);
    }
    el.append(inner);
    badgeLayer.append(el);
    badgeEls.set(c, el);
  }
}

function syncBadges(galaxy) {
  const w = galaxy.width;
  const h = galaxy.height;
  const pad = 18;
  for (const [c, el] of badgeEls) {
    const on =
      c.sx > pad && c.sx < w - pad && c.sy > pad && c.sy < h - pad;
    el.style.opacity = on ? "1" : "0";
    el.style.transform = `translate(${c.sx}px, ${c.sy}px) translate(-50%, -50%)`;
    el.style.zIndex = String(Math.max(0, Math.round(c.sy)));
  }
}

const galaxy = new Galaxy(canvas, data, {
  fxCanvas,
  paused: startPaused,
  onHover: (node) => {
    if (!node) {
      hideTooltip();
      return;
    }
    showTooltip(node);
  },
  onFrame: (g) => {
    syncBadges(g);
    sphere.syncToGalaxy(g);
  },
});

buildBadges(galaxy);
canvas.setAttribute("aria-label", galaxy.ariaLabel());
window.__galaxy = galaxy;
galaxyRef = galaxy;
sphere.syncToGalaxy(galaxy);
sphere.start();

const yawParam = params.has("yaw") ? Number(params.get("yaw")) : NaN;
const pitchParam = params.has("pitch") ? Number(params.get("pitch")) : NaN;
if (Number.isFinite(yawParam) || Number.isFinite(pitchParam)) {
  galaxy.setView(
    Number.isFinite(yawParam) ? yawParam : undefined,
    Number.isFinite(pitchParam) ? pitchParam : undefined,
  );
}

syncPauseButton();
galaxy.start();

// ?ripple=1 seeds mid-life colored rings so captures can show the effect.
// Combine with ?paused=1 to freeze them. Ordinary playback already twinkles on its own.
if (params.has("ripple") || params.get("demo") === "ripple") {
  // ?ripple or ?ripple=1 turns the demo on (8 rings). A value >= 2 sets the count.
  const raw = Number(params.get("ripple"));
  const count = Number.isFinite(raw) && raw >= 2 ? Math.min(12, raw) : 8;
  requestAnimationFrame(() => {
    galaxy.seedRipples(count);
    galaxy._draw();
    galaxy._drawTwinkles();
    galaxy.onFrame(galaxy);
  });
}

// ?firework=1 seeds mid-flight comets / a burst so a still can catch them.
if (params.has("firework") || params.get("demo") === "firework") {
  const kind = params.get("firework") === "burst" ? "burst" : params.get("firework") === "comet" ? "comet" : "both";
  requestAnimationFrame(() => sphere.seedFirework(kind));
}

if (params.get("hover")) {
  const id = params.get("hover");
  requestAnimationFrame(() => {
    const node = galaxy.highlight(id) || highlightBySlug(id);
    if (node) showTooltip(node);
  });
}

pauseBtn.addEventListener("click", () => {
  galaxy.setPaused(!galaxy.paused);
  syncPauseButton();
});

document.addEventListener("keydown", (e) => {
  if (e.code === "Space" && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !e.target.isContentEditable) {
    e.preventDefault();
    galaxy.setPaused(!galaxy.paused);
    syncPauseButton();
  } else if (e.key === "Escape") {
    galaxy.clearHighlight();
    hideTooltip();
  }
});

let exploreIndex = 0;
exploreBtn.addEventListener("click", () => {
  const top = galaxy.topModels(16);
  if (!top.length) return;
  const model = top[exploreIndex % top.length];
  exploreIndex += 1;
  const node = galaxy.highlight(model.id);
  if (node) showTooltip(node);
});

function highlightBySlug(slug) {
  const node = galaxy.layout.nodes.find(
    (n) => n.model.slug === slug || n.model.id.endsWith("/" + slug) || n.model.id === slug
  );
  if (node) {
    galaxy.highlight(node.model.id);
    return node;
  }
  return null;
}

function showTooltip(node) {
  const m = node.model;
  tipProvider.textContent = m.provider;
  tipName.textContent = m.slug;

  const src = iconSrc(m.providerSlug);
  tipIcon.replaceChildren();
  if (src) {
    tipIcon.style.background = "#fff";
    tipIcon.style.color = "";
    const img = document.createElement("img");
    img.src = src;
    img.alt = "";
    tipIcon.append(img);
  } else {
    tipIcon.style.background = providerColor(m.provider);
    tipIcon.textContent = monogram(m.provider);
  }

  const tokens = formatTokens(m.tokens);
  if (m.rank && tokens) {
    tipStats.textContent = `#${m.rank}  ·  ${tokens} tokens`;
  } else if (tokens) {
    tipStats.textContent = `·  ${tokens} tokens`;
  } else {
    tipStats.textContent = "·  No public volume";
  }

  tipBadges.replaceChildren();
  for (const b of m.outputs || ["T"]) {
    const span = document.createElement("span");
    span.className = "badge";
    span.textContent = b;
    tipBadges.append(span);
  }

  tooltip.hidden = false;
  positionTooltip(node);
}

function hideTooltip() {
  tooltip.hidden = true;
}

function positionTooltip(node) {
  const pad = 16;
  const ox = 18;
  const oy = 16;
  const tw = tooltip.offsetWidth || 228;
  const th = tooltip.offsetHeight || 110;
  const hero = document.querySelector(".hero")?.getBoundingClientRect();

  const raw = [
    [node.sx + ox, node.sy + oy],
    [node.sx + ox, node.sy - th - oy],
    [node.sx - tw - ox, node.sy + oy],
    [node.sx - tw - ox, node.sy - th - oy],
  ];

  const clamp = (x, y) => ({
    x: Math.max(pad, Math.min(x, window.innerWidth - tw - pad)),
    y: Math.max(pad, Math.min(y, window.innerHeight - th - pad)),
  });

  const overlaps = (x, y, r) =>
    r && !(x + tw < r.left || x > r.right || y + th < r.top || y > r.bottom);

  let chosen = clamp(raw[0][0], raw[0][1]);
  for (const [rx, ry] of raw) {
    const c = clamp(rx, ry);
    const inView = Math.abs(c.x - rx) < 2 && Math.abs(c.y - ry) < 2;
    if (inView && !overlaps(c.x, c.y, hero)) {
      chosen = c;
      break;
    }
    if (!overlaps(c.x, c.y, hero)) chosen = c;
  }

  if (hero && overlaps(chosen.x, chosen.y, hero)) {
    const side = clamp(hero.right + 14, node.sy - th * 0.35);
    if (side.x + tw <= window.innerWidth - pad) chosen = side;
  }

  tooltip.style.left = `${Math.round(chosen.x)}px`;
  tooltip.style.top = `${Math.round(chosen.y)}px`;
  tooltip.style.transform = "none";
}

function syncPauseButton() {
  const paused = galaxy.paused;
  pauseBtn.classList.toggle("is-paused", paused);
  iconPause.toggleAttribute("hidden", paused);
  iconPlay.toggleAttribute("hidden", !paused);
  pauseBtn.setAttribute("aria-label", paused ? "播放动画 Play animation" : "暂停动画 Pause animation");
  pauseBtn.title = paused ? "Play" : "Pause";
}

(function follow() {
  if (!tooltip.hidden && galaxy.hover) positionTooltip(galaxy.hover);
  requestAnimationFrame(follow);
})();
