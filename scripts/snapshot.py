#!/usr/bin/env python3
"""Build a compact public-data snapshot for the hgm-stars galaxy.

Sources (public, no auth):
  - https://openrouter.ai/api/v1/models
  - https://openrouter.ai/api/frontend/v1/public/stats/rankings/models
"""
from __future__ import annotations

import json
import re
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone, timedelta
from pathlib import Path

MODELS_URL = "https://openrouter.ai/api/v1/models"
RANKINGS_URL = "https://openrouter.ai/api/frontend/v1/public/stats/rankings/models"

PROVIDER_NAMES = {
    "openai": "OpenAI",
    "anthropic": "Anthropic",
    "google": "Google",
    "qwen": "Qwen",
    "mistralai": "Mistral",
    "z-ai": "Zhipu AI",
    "deepseek": "DeepSeek",
    "nvidia": "NVIDIA",
    "meta": "Meta",
    "meta-llama": "Meta",
    "x-ai": "xAI",
    "tencent": "Tencent",
    "moonshotai": "Moonshot",
    "amazon": "Amazon",
    "cohere": "Cohere",
    "perplexity": "Perplexity",
    "minimax": "MiniMax",
    "xiaomi": "Xiaomi",
    "upstage": "Upstage",
    "thinkingmachines": "Thinking Machines",
    "inclusionai": "InclusionAI",
    "openrouter": "OpenRouter",
    "aion-labs": "Aion Labs",
    "sakana": "Sakana AI",
    "baidu": "Baidu",
    "alibaba": "Alibaba",
    "ai21": "AI21",
    "ai21nexus": "AI21",
    "inflection": "Inflection",
    "inflection-ai": "Inflection",
    "liquid": "Liquid AI",
    "bytedance": "ByteDance",
    "microsoft": "Microsoft",
    "huggingface": "Hugging Face",
    "together": "Together",
    "01-ai": "01.AI",
    "01ai": "01.AI",
    "nousresearch": "Nous Research",
    "nous-research": "Nous Research",
    "rwkv": "RWKV",
    "reka": "Reka",
    "xai": "xAI",
    "ibm": "IBM",
    "intel": "Intel",
    "stepfun": "StepFun",
    "internlm": "InternLM",
    "meituan": "Meituan",
    "kwai": "Kwai",
    "kuaishou": "Kwai",
    "iflytek": "iFlytek",
    "sensecore": "SenseTime",
    "sensetime": "SenseTime",
    "tngtech": "TNG Tech",
    "inception": "Inception",
    "morph": "Morph",
    "writer": "Writer",
    "mancer": "Mancer",
    "cognitivecomputations": "Cognitive Computations",
    "undi95": "Undi95",
    "gryphe": "Gryphe",
    "thedrummer": "TheDrummer",
    "sao10k": "Sao10k",
    "neversleep": "NeverSleep",
    "anthracite": "Anthracite",
    "raifle": "Raifle",
    "microsoft": "Microsoft",
    "azure": "Azure",
    "cohere": "Cohere",
    "databricks": "Databricks",
    "snowflake": "Snowflake",
    "salesforce": "Salesforce",
    "stabilityai": "Stability AI",
    "stability-ai": "Stability AI",
    "black-forest-labs": "Black Forest Labs",
    "bfl": "Black Forest Labs",
    "luma": "Luma",
    "kling": "Kling",
    "runway": "Runway",
    "ideogram": "Ideogram",
    "midjourney": "Midjourney",
    "flux": "Black Forest Labs",
    "elevenlabs": "ElevenLabs",
    "eleven-labs": "ElevenLabs",
    "assemblyai": "AssemblyAI",
    "deepgram": "Deepgram",
    "cartesia": "Cartesia",
    "playai": "PlayAI",
    "dify": "Dify",
    "arcee": "Arcee",
    "arcee-ai": "Arcee",
    "allenai": "Ai2",
    "ai2": "Ai2",
    "lgai": "LG AI",
    "lg-ai": "LG AI",
    "incept": "Inception",
    "prime-intellect": "Prime Intellect",
    "primeintellect": "Prime Intellect",
    "essentialai": "Essential AI",
    "radixark": "RadixArk",
    "typesafe": "TypeSafe",
    "claude-on-aws": "Anthropic",
}

MOD_BADGE = {
    "text": "T",
    "image": "I",
    "audio": "A",
    "video": "V",
    "embeddings": "E",
    "embedding": "E",
}


def fetch(url: str):
    req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "hgm-stars-snapshot/1.0"})
    with urllib.request.urlopen(req, timeout=60) as res:
        return json.load(res)


def pretty_provider(slug: str) -> str:
    s = slug.lower().lstrip("~")
    if s in PROVIDER_NAMES:
        return PROVIDER_NAMES[s]
    return re.sub(r"[-_]+", " ", s).title()


def badges(mods):
    out = []
    for m in mods or []:
        b = MOD_BADGE.get(m.lower())
        if b and b not in out:
            out.append(b)
    return out or ["T"]


def strip_date(s: str) -> str:
    return re.sub(r"-\d{8}$", "", s or "")


def main():
    root = Path(__file__).resolve().parents[1]
    out_path = root / "data" / "models.json"

    print("Fetching models…")
    models_raw = fetch(MODELS_URL)["data"]
    print(f"  {len(models_raw)} catalog models")

    print("Fetching rankings…")
    ranks_raw = fetch(RANKINGS_URL)["data"]
    dates = sorted({r["date"][:10] for r in ranks_raw})
    print(f"  {len(ranks_raw)} rows, dates {dates[0] if dates else '?'} → {dates[-1] if dates else '?'}")

    # Aggregate 7-day tokens by several keys for joining
    agg = defaultdict(lambda: {"tokens": 0, "requests": 0})

    def add_rank(key, row):
        if not key:
            return
        a = agg[key]
        a["tokens"] += int(row.get("rankingMetricValue") or 0) or (
            int(row.get("total_prompt_tokens") or 0) + int(row.get("total_completion_tokens") or 0)
        )
        a["requests"] += int(row.get("count") or 0)

    for row in ranks_raw:
        slug = row.get("model_permaslug") or ""
        add_rank(slug, row)
        add_rank(strip_date(slug), row)

    def lookup_stats(model):
        for key in (
            model.get("canonical_slug"),
            model.get("id"),
            strip_date(model.get("canonical_slug") or ""),
            strip_date(model.get("id") or ""),
        ):
            if key and key in agg and agg[key]["tokens"]:
                return agg[key]
        return {"tokens": 0, "requests": 0}

    models = []
    for m in models_raw:
        mid = m.get("id") or ""
        # Skip batch-endpoint duplicates; keep the interactive model
        if mid.endswith(":batch") or ":batch" in mid:
            continue
        arch = m.get("architecture") or {}
        provider_slug = mid.split("/")[0].lstrip("~") if "/" in mid else "unknown"
        short = mid.split("/", 1)[-1]
        # Prefer a clean slug without variant suffixes like :extended
        stats = lookup_stats(m)
        models.append(
            {
                "id": mid,
                "slug": short,
                "name": m.get("name") or short,
                "provider": pretty_provider(provider_slug),
                "providerSlug": provider_slug,
                "outputs": badges(arch.get("output_modalities")),
                "inputs": badges(arch.get("input_modalities")),
                "context": m.get("context_length") or 0,
                "tokens": stats["tokens"],
                "requests": stats["requests"],
            }
        )

    # Rank by 7-day tokens (models with 0 tokens sort last, stable by name)
    models.sort(key=lambda x: (-x["tokens"], x["id"]))
    rank = 0
    for item in models:
        if item["tokens"] > 0:
            rank += 1
            item["rank"] = rank
        else:
            item["rank"] = None

    shanghai = timezone(timedelta(hours=8))
    payload = {
        "generatedAt": datetime.now(shanghai).isoformat(timespec="seconds"),
        "period": {
            "label": "Last 7 days",
            "start": dates[0] if dates else None,
            "end": dates[-1] if dates else None,
        },
        "source": {
            "models": MODELS_URL,
            "rankings": RANKINGS_URL,
            "note": (
                "Public snapshot of the OpenRouter model catalog and public rankings. "
                "Token totals are summed across the available ranking dates (typically 7 days). "
                "This project is not affiliated with OpenRouter."
            ),
        },
        "models": models,
    }

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    sized = out_path.stat().st_size
    with_tokens = sum(1 for x in models if x["tokens"])
    print(f"Wrote {out_path} ({sized} bytes), {len(models)} models, {with_tokens} with volume")
    print("Top 8:")
    for x in models[:8]:
        print(f"  #{x['rank']:3}  {x['tokens']:18}  {x['provider']:16}  {x['slug']}")


if __name__ == "__main__":
    main()
