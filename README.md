# 星辰大海 · hgm-stars

一张中立的模型星图：把公开的模型目录画成缓缓转动的星系。灵感来自 [OpenRouter](https://openrouter.ai/) 首页的视觉语言（轨道环、星座式节点簇、悬停卡片），根据公开页面与截图观察重制，**不是** OpenRouter 的源码或品牌复制，也与 OpenRouter 无关。

A neutral map of the model universe: public catalog models laid out as a slowly orbiting galaxy. Inspired by the visual language of the [OpenRouter](https://openrouter.ai/) homepage (orbital rings, constellation clusters, hover cards), recreated from public observation. **Not** a copy of their source or brand, and not affiliated with OpenRouter.

## Preview

Open the project in a local static server (ES modules + `fetch` need http, not `file://`):

```bash
# Python
python3 -m http.server 4173

# or Node
npx --yes serve -p 4173
```

Then visit [http://localhost:4173](http://localhost:4173).

- Models are grouped **by lab** (one firework burst per provider). Larger labs get denser, bigger bursts.
- Hover a star to inspect a model (provider, slug, 7-day rank and token volume, output modalities).
- A cyan point-sphere sits in the empty middle of the disc: it steadily rotates and occasionally sends out a colorful comet / firework. The rest of the page stays the light galaxy map.
- Drag the canvas (left mouse button, or touch) to **rotate** the map: horizontal drag spins it, vertical drag tilts it. The gentle auto-orbit continues from the new angle.
- Use the **II / play** control in the upper right — or the space bar — to pause and resume the orbit (and the colored ring flashes).
- Click **探索星图** to jump the card across the most-used models.

Query flags for captures: `?paused=1`, `?hover=openai/gpt-6-luna`, `?ripple=1` (seed mid-life colored rings so a still can catch several at once), `?yaw=` and `?pitch=` (view angles in radians), `?firework=1` (seed mid-flight comets and a burst on the center sphere).

## Data

`data/models.json` is a snapshot of public endpoints:

- [OpenRouter models API](https://openrouter.ai/api/v1/models)
- [Public rankings](https://openrouter.ai/api/frontend/v1/public/stats/rankings/models) (token totals summed across the available dates, typically the last 7 days)

Regenerate:

```bash
python3 scripts/snapshot.py
```

If a model has no public volume in that window, the tooltip shows “No public volume”. Counts and ranks will drift as the catalog changes; refresh the snapshot to update them.

## Stack

Static HTML/CSS + vanilla JavaScript. The galaxy itself is drawn with the **HTML Canvas 2D API** (`CanvasRenderingContext2D`): rings, starburst spokes, nodes, hit-testing, and the slow orbit. A second, non-interactive canvas paints thin colored rings around stars as they twinkle (a single stroke each, hollow in the middle — not a filled glow and not stacked ripples). Several rings are usually visible at once; the motion stays random rather than a constant flood. Lab brand badges (and the hero, tooltip, and play/pause control) are DOM overlays, not canvas drawings.

Brand marks are cached locally under `icons/brands/` from public sources (Simple Icons, Wikimedia Commons, official favicons / GitHub avatars). They are used only to identify labs. Refresh them with `python3 scripts/fetch-icons.py` (plus a few Wikimedia downloads in that folder's history).

No build step, no bundler, no WebGL / Three.js.
