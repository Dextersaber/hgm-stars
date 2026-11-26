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

- Hover a star to inspect a model (provider, slug, 7-day rank and token volume, output modalities).
- Use the **II / play** control in the upper right — or the space bar — to pause and resume the orbit.
- Click **探索星图** to jump the card across the most-used models.

Query flags for captures: `?paused=1`, `?hover=openai/gpt-6-luna`.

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

Static HTML/CSS + vanilla JavaScript. The galaxy itself is drawn entirely with the **HTML Canvas 2D API** (`CanvasRenderingContext2D`): rings, edges, nodes, dust, hit-testing, and animation. The hero typography, tooltip card, and play/pause control are DOM overlays.

No build step, no bundler, no WebGL / Three.js.
