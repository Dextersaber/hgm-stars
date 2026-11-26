import { Galaxy, formatTokens } from "./galaxy.js";
import { providerColor } from "./layout.js";

const canvas = document.getElementById("galaxy");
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

const data = await fetch("./data/models.json").then((r) => {
  if (!r.ok) throw new Error(`Failed to load models.json (${r.status})`);
  return r.json();
});

countEl.textContent = `${data.models.length}+`;
tipPeriod.textContent = data.period?.label || "Last 7 days";

const galaxy = new Galaxy(canvas, data, {
  paused: startPaused,
  onHover: (node) => {
    if (!node) {
      hideTooltip();
      return;
    }
    showTooltip(node);
  },
});

window.__galaxy = galaxy;

syncPauseButton();
galaxy.start();

if (params.get("hover")) {
  const id = params.get("hover");
  // Allow one layout tick so screen positions exist, then pin the card.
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
  tipIcon.textContent = (m.provider === "xAI" ? "x" : m.provider.charAt(0)).toUpperCase();
  tipIcon.style.background = providerColor(m.provider);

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

  // Nodes sitting on the typography: park the card just to the right of the hero.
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

// Keep the tooltip locked to its star while the disc is in motion.
(function follow() {
  if (!tooltip.hidden && galaxy.hover) positionTooltip(galaxy.hover);
  requestAnimationFrame(follow);
})();
