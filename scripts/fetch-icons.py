#!/usr/bin/env python3
"""Cache public lab marks for the badge overlay (Simple Icons / Wikimedia)."""
from __future__ import annotations

import json
import re
import ssl
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "icons" / "brands"
SI = "https://cdn.jsdelivr.net/npm/simple-icons@15/icons/{slug}.svg"
UA = "hgm-stars-icon-cache/1.0 (public brand marks for lab identification)"

# providerSlug -> source. "si:slug" = Simple Icons; "url:" = official/public SVG.
SOURCES = {
    "openai": "si:openai",
    "google": "url:https://upload.wikimedia.org/wikipedia/commons/c/c1/Google_%22G%22_logo.svg",
    "anthropic": "si:anthropic",
    "meta": "si:meta",
    "nvidia": "si:nvidia",
    "mistralai": "si:mistralai",
    "perplexity": "si:perplexity",
    "baidu": "si:baidu",
    "alibaba": "si:alibabadotcom",
    "bytedance-seed": "si:bytedance",
    "bytedance": "si:bytedance",
    "xiaomi": "si:xiaomi",
    "minimax": "si:minimax",
    "huggingface": "si:huggingface",
    "cloudflare": "si:cloudflare",
    "mongodb": "si:mongodb",
    "x-ai": "si:x",
    "ibm-granite": "si:ibm",
    "microsoft": "url:https://upload.wikimedia.org/wikipedia/commons/4/44/Microsoft_logo.svg",
    "amazon": "url:https://upload.wikimedia.org/wikipedia/commons/a/a9/Amazon_logo.svg",
    "cohere": "si:cohere",  # may 404
    "deepseek": "url:https://upload.wikimedia.org/wikipedia/commons/9/95/DeepSeek-icon.svg",
    "qwen": "url:https://upload.wikimedia.org/wikipedia/commons/6/69/Qwen_logo.svg",
    "z-ai": None,
    "tencent": None,
    "moonshotai": None,
    "upstage": None,
    "liquid": None,
    "fireworks": None,
}

# Brand fill overrides (Simple Icons default may be outdated).
FILL = {
    "openai": "111111",
    "anthropic": "191919",
    "x-ai": "111111",
    "meta": "0467DF",
    "nvidia": "76B900",
    "mistralai": "FA520F",
    "perplexity": "1FB8CD",
    "google": None,  # already full color
    "microsoft": None,
    "amazon": None,
}

CTX = ssl.create_default_context()


def fetch(url: str) -> bytes | None:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "image/svg+xml,image/*,*/*"})
    try:
        with urllib.request.urlopen(req, timeout=20, context=CTX) as res:
            if res.status != 200:
                return None
            return res.read()
    except Exception as e:
        print("  fail", url, e)
        return None


def colorize_si(svg: str, hex_color: str) -> str:
    if 'fill="' in svg:
        svg = re.sub(r'fill="[^"]*"', f'fill="#{hex_color}"', svg, count=1)
    else:
        svg = svg.replace("<svg", f'<svg fill="#{hex_color}"', 1)
    return svg


def monogram(slug: str, letter: str, hex_color: str) -> str:
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  <rect width="24" height="24" rx="4" fill="#{hex_color}"/>
  <text x="12" y="16.2" text-anchor="middle" font-family="ui-sans-serif,system-ui,sans-serif" font-size="13" font-weight="700" fill="#ffffff">{letter}</text>
</svg>
'''


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    models = json.loads((ROOT / "data" / "models.json").read_text())["models"]
    slugs = sorted({m["providerSlug"] for m in models})
    # merged labs still get a file under the canonical slug
    slugs = sorted(set(slugs) | set(SOURCES))
    manifest = {}

    for slug in slugs:
        dest = OUT / f"{slug}.svg"
        src = SOURCES.get(slug)
        svg = None
        if src and src.startswith("si:"):
            raw = fetch(SI.format(slug=src.split(":", 1)[1]))
            if raw:
                text = raw.decode("utf-8", "replace")
                hx = FILL.get(slug) or "111111"
                # try to keep provided hex if we didn't override
                if slug not in FILL:
                    m = re.search(r'fill="#?([0-9A-Fa-f]{6})"', text)
                    hx = m.group(1) if m else "111111"
                    # If the SI file uses currentColor / #000, use a sensible default later
                if FILL.get(slug):
                    text = colorize_si(text, FILL[slug])
                elif 'fill="' not in text:
                    text = colorize_si(text, hx)
                svg = text
        elif src and src.startswith("url:"):
            raw = fetch(src.split(":", 1)[1])
            if raw and b"<svg" in raw[:500].lower() + raw[:40]:
                svg = raw.decode("utf-8", "replace")
            elif raw:
                # skip binary
                print("  not svg", slug)

        if svg:
            dest.write_text(svg, encoding="utf-8")
            manifest[slug] = f"icons/brands/{slug}.svg"
            print("saved", slug, dest.stat().st_size)
        else:
            print("missing", slug)

    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=2, sort_keys=True), encoding="utf-8")
    print("manifest", len(manifest), "icons")


if __name__ == "__main__":
    main()
