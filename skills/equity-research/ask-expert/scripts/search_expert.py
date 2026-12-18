#!/usr/bin/env python3
"""
search_expert.py — Multi-expert extraction & knowledge-unit routing for the ask-expert skill.

Routes queries first against distilled `kb-unit` records in `data/knowledge-units.json`
(via `search_kb.py`), then pulls verbatim supporting excerpts from:
  - Dr. Anil Lamba (`@AnilLamba` YouTube)
  - SOIC (`Learnyst` + `@SOICfinance` YouTube + `@ishmohit1` X)
  - StockScans (`@StockScans` YouTube)
  - Kushal Lodha (`@KushalLodha548` YouTube)
  - Followed X experts (`data/x-experts.json` / `data/x-posts`)

CLI Options:
    --query "<question>"
    --data-root <path-to-data>
    --expert auto|all|both|anil-lamba|soic|stockscans|kushal-lodha|<x-expert> (default: auto)
    --top <int> (default: 6 per expert)
    --reindex

Returns structured JSON with `routing`, top `knowledgeUnits`, `timeline`, and per-expert blocks.
"""
import argparse
import importlib.util
import json
import os

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "../../../.."))


def load_module(module_name, rel_path):
    full_path = os.path.join(REPO_ROOT, rel_path)
    if not os.path.exists(full_path):
        raise FileNotFoundError(f"Module file not found: {full_path}")
    spec = importlib.util.spec_from_file_location(module_name, full_path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


search_soic = load_module("search_soic", "skills/equity-research/ask-soic/scripts/search_soic.py")
search_anil_lamba = load_module(
    "search_anil_lamba", "skills/equity-research/ask-anil-lamba/scripts/search_anil_lamba.py"
)
search_stockscans = load_module(
    "search_stockscans", "skills/equity-research/ask-stockscans/scripts/search_stockscans.py"
)
search_xposts = load_module("search_xposts", "skills/equity-research/ask-expert/scripts/search_xposts.py")
search_kb = load_module("search_kb", "skills/equity-research/ask-expert/scripts/search_kb.py")
youtube_channel_search = load_module(
    "youtube_channel_search", "skills/_shared/youtube_channel_search.py"
)
recency = load_module("recency", "skills/_shared/recency.py")

KUSHAL_LODHA_CHANNEL_ID = "UCCt0XCeUyqcdT0oTZgXx9cg"

_DEFAULT_X_EXPERTS = {
    "suresh-kbn": ("SureshKBN", "Suresh K"),
    "shashank": ("Shashank1171", "Shashank"),
    "thechartist": ("thechartist26", "The Chartist"),
    "shiladitya4u": ("shiladitya4u", "shiladitya4u"),
    "equityvaluein": ("EquityValueIn", "EquityValueIn"),
}
_DEFAULT_SOIC_X = ["ishmohit1"]


def load_x_registry(data_root):
    """Return (X_EXPERTS, SOIC_X_HANDLES) from <data_root>/x-experts.json, else defaults."""
    try:
        with open(os.path.join(data_root, "x-experts.json"), encoding="utf-8") as f:
            reg = json.load(f)
        experts, soic = {}, []
        for e in (reg.get("experts") or {}).values():
            handle = e.get("handle")
            if not handle:
                continue
            if e.get("mergeInto") == "soic":
                soic.append(handle)
            elif e.get("expertKey"):
                experts[e["expertKey"]] = (handle, e.get("name") or handle)
        if not experts and not soic:
            return dict(_DEFAULT_X_EXPERTS), list(_DEFAULT_SOIC_X)
        return experts, soic
    except (OSError, ValueError):
        return dict(_DEFAULT_X_EXPERTS), list(_DEFAULT_SOIC_X)


X_EXPERTS = dict(_DEFAULT_X_EXPERTS)
SOIC_X_HANDLES = list(_DEFAULT_SOIC_X)
THRESHOLD = 3.0
KB_THRESHOLD = 2.5


def filter_kushal_lodha_index(youtube_index):
    """Filter youtube-transcripts index down to Kushal Lodha (@KushalLodha548) channel."""
    return {
        rec_id: rec
        for rec_id, rec in youtube_index.items()
        if (rec.get("channelHandle") or "").lower().replace("@", "") == "kushallodha548"
        or (rec.get("channelTitle") or "").lower() == "kushal lodha"
        or rec.get("channelId") == KUSHAL_LODHA_CHANNEL_ID
    }


def _search_youtube_module(
    data_root,
    query,
    top_n,
    force_reindex,
    *,
    mod,
    filter_fn,
    cache_subdir,
    expert_key,
    citation_prefix,
):
    youtube_index_path = os.path.join(data_root, "youtube-transcripts.json")
    if not os.path.exists(youtube_index_path):
        return []
    all_youtube_index = mod.load_json(youtube_index_path)
    ch_index = filter_fn(all_youtube_index)
    if not ch_index:
        return []
    cache_path = os.path.join(data_root, "cache", cache_subdir, "index.json")
    index = mod.load_or_build_index(data_root, cache_path, ch_index, force_reindex)
    query_tokens = mod.tokenize(query)
    if not query_tokens:
        return []
    results = []
    for score, doc_id in mod.score_docs(index, query_tokens, top_n):
        meta = index["docs"][doc_id]["meta"]
        timestamped, plain = mod.load_body_for_excerpt(data_root, doc_id, meta)
        ts, excerpt = mod.best_excerpt(timestamped, plain, query_tokens)
        results.append(
            {
                "id": doc_id,
                "expert": expert_key,
                "source": "youtube",
                "score": round(score, 3),
                "title": meta.get("title"),
                "collection": meta.get("collection"),
                "citation": f"{citation_prefix} · {meta.get('title')}",
                "url": youtube_channel_search.build_watch_url(meta.get("videoId"), ts),
                "timestamp": ts,
                "excerpt": excerpt,
            }
        )
    return results


def search_lamba_corpus(data_root, query, top_n, force_reindex):
    return _search_youtube_module(
        data_root,
        query,
        top_n,
        force_reindex,
        mod=search_anil_lamba,
        filter_fn=search_anil_lamba.filter_lamba_index,
        cache_subdir="ask-anil-lamba",
        expert_key="anil-lamba",
        citation_prefix="Dr. Anil Lamba YouTube",
    )


def search_stockscans_corpus(data_root, query, top_n, force_reindex):
    return _search_youtube_module(
        data_root,
        query,
        top_n,
        force_reindex,
        mod=search_stockscans,
        filter_fn=search_stockscans.filter_stockscans_index,
        cache_subdir="ask-stockscans",
        expert_key="stockscans",
        citation_prefix="StockScans YouTube",
    )


def search_kushal_lodha_corpus(data_root, query, top_n, force_reindex):
    results, _, _ = youtube_channel_search.search_channel_corpus(
        data_root,
        query,
        top_n,
        force_reindex,
        filter_fn=filter_kushal_lodha_index,
        cache_subdir=os.path.join("ask-expert", "kushal-lodha"),
        expert_key="kushal-lodha",
        citation_prefix="Kushal Lodha YouTube",
        default_collection="Kushal Lodha",
    )
    return results


def search_soic_corpus(data_root, query, top_n, force_reindex):
    learnyst_index_path = os.path.join(data_root, "learnyst-lessons.json")
    youtube_index_path = os.path.join(data_root, "youtube-transcripts.json")
    if not os.path.exists(learnyst_index_path) or not os.path.exists(youtube_index_path):
        return []

    learnyst_index = search_soic.load_json(learnyst_index_path)
    all_youtube_index = search_soic.load_json(youtube_index_path)
    youtube_index = {
        k: v
        for k, v in all_youtube_index.items()
        if v.get("channelHandle") in ("SOICfinance", "SOIC")
        or v.get("channelTitle") == "SOIC"
        or v.get("channelId") == "UCB7GnQlJPIL6rBBqEoX87vA"
    }

    cache_path = os.path.join(data_root, "cache", "ask-soic", "index.json")
    index = search_soic.load_or_build_index(
        data_root, cache_path, learnyst_index, youtube_index, force_reindex
    )

    query_tokens = search_soic.tokenize(query)
    if not query_tokens:
        return []

    results = []
    for score, doc_id in search_soic.score_docs(index, query_tokens, top_n):
        doc = index["docs"][doc_id]
        meta = doc["meta"]
        source = doc["source"]
        timestamped, plain = search_soic.load_body_for_excerpt(data_root, source, doc_id, meta)
        ts, excerpt = search_soic.best_excerpt(timestamped, plain, query_tokens)
        if source == "learnyst":
            citation = f"SOIC Learnyst · {meta.get('collection')} · {meta.get('title')}"
            url = None
        else:
            citation = f"SOIC YouTube · {meta.get('collection')} · {meta.get('title')}"
            url = youtube_channel_search.build_watch_url(meta.get("videoId"), ts)
        results.append(
            {
                "id": doc_id,
                "expert": "soic",
                "source": source,
                "score": round(score, 3),
                "title": meta.get("title"),
                "collection": meta.get("collection"),
                "citation": citation,
                "url": url,
                "timestamp": ts,
                "excerpt": excerpt,
            }
        )
    return results


def main():
    global X_EXPERTS, SOIC_X_HANDLES
    pre = argparse.ArgumentParser(add_help=False)
    pre.add_argument("--data-root")
    known, _ = pre.parse_known_args()
    if known.data_root:
        X_EXPERTS, SOIC_X_HANDLES = load_x_registry(known.data_root)

    ap = argparse.ArgumentParser()
    ap.add_argument("--data-root", required=True, help="path to <repo>/data")
    ap.add_argument("--query", required=True, help="free-text query")
    ap.add_argument(
        "--expert",
        choices=[
            "auto",
            "all",
            "both",
            "anil-lamba",
            "soic",
            "stockscans",
            "kushal-lodha",
        ]
        + sorted(X_EXPERTS),
        default="auto",
        help="which expert(s) to query (default: auto)",
    )
    ap.add_argument("--top", type=int, default=6, help="max results to return per expert")
    ap.add_argument("--reindex", action="store_true", help="force rebuild of the cached corpus indices")
    args = ap.parse_args()

    all_expert_keys = ["anil-lamba", "soic", "stockscans", "kushal-lodha"] + list(X_EXPERTS)
    pools = {k: [] for k in all_expert_keys}

    # Stage 1: Knowledge-unit routing over data/knowledge-units.json
    kb = search_kb.search_knowledge_units(
        args.data_root,
        args.query,
        top_n=args.top * 3,
        force_reindex=args.reindex,
        x_experts=X_EXPERTS,
        soic_x_handles=SOIC_X_HANDLES,
    )
    kb_covered = kb["coveredExperts"]
    kb_routed = [k for k in all_expert_keys if kb["expertScores"].get(k, 0.0) >= KB_THRESHOLD]

    def should_search_corpus(key):
        if args.expert in ("all", "both"):
            return True
        if args.expert != "auto":
            return args.expert == key
        # Auto mode: search corpora for KB-routed experts plus any expert not yet covered
        # in knowledge-units.json (e.g. YouTube channels before learn-and-automate digest).
        # Fall back to all corpora if no knowledge units matched the query at all.
        if not kb_routed:
            return True
        return key in kb_routed or key not in kb_covered

    cand = args.top * recency.CANDIDATE_MULT
    corpus_searched = [k for k in all_expert_keys if should_search_corpus(k)]

    if should_search_corpus("anil-lamba"):
        pools["anil-lamba"] = search_lamba_corpus(args.data_root, args.query, cand, args.reindex)
    if should_search_corpus("soic"):
        soic = search_soic_corpus(args.data_root, args.query, cand, args.reindex)
        soic += search_xposts.search_handles(
            args.data_root, args.query, SOIC_X_HANDLES, "soic", cand, args.reindex
        )
        pools["soic"] = soic
    if should_search_corpus("stockscans"):
        pools["stockscans"] = search_stockscans_corpus(args.data_root, args.query, cand, args.reindex)
    if should_search_corpus("kushal-lodha"):
        pools["kushal-lodha"] = search_kushal_lodha_corpus(
            args.data_root, args.query, cand, args.reindex
        )
    for key, (handle, _name) in X_EXPERTS.items():
        if should_search_corpus(key):
            pools[key] = search_xposts.search_handles(
                args.data_root, args.query, [handle], key, cand, args.reindex
            )

    dates = recency.load_dates(args.data_root)
    for key in list(pools):
        keep = args.top + (len(SOIC_X_HANDLES) * 2 if key == "soic" else 0)
        pools[key] = recency.finalize(pools[key], args.data_root, keep, dates=dates)

    kb_by_expert = {k: (kb["byExpert"].get(k) or [])[: args.top] for k in all_expert_keys}

    mode = args.expert
    active = []
    if args.expert == "auto":
        active = [
            k
            for k in all_expert_keys
            if k in kb_routed or max((r["score"] for r in pools[k]), default=0.0) >= THRESHOLD
        ]
        if len(active) >= 2:
            mode = "both" if len(active) == 2 else "all"
        elif len(active) == 1:
            mode = active[0]
        else:
            candidates = [
                (
                    k,
                    max(
                        [r["score"] for r in pools[k]] + [r["score"] for r in kb_by_expert[k]],
                        default=0.0,
                    ),
                )
                for k in all_expert_keys
                if pools[k] or kb_by_expert[k]
            ]
            mode = max(candidates, key=lambda c: c[1])[0] if candidates else "none"
            if mode != "none":
                active = [mode]
        if mode not in ("both", "all", "none"):
            pools = {k: (v if k == mode else []) for k, v in pools.items()}
            kb_by_expert = {k: (v if k == mode else []) for k, v in kb_by_expert.items()}
    else:
        active = [k for k in all_expert_keys if pools[k] or kb_by_expert[k]]

    def block(key):
        results = pools[key]
        kb_units = kb_by_expert[key]
        dated = [r["date"] for r in results if r.get("date")] + [
            u["date"] for u in kb_units if u.get("date")
        ]
        return {
            "count": len(results),
            "kbCount": len(kb_units),
            "topScore": max((r["score"] for r in results), default=0.0),
            "kbTopScore": max((u["score"] for u in kb_units), default=0.0),
            "newestDate": max(dated, default=None),
            "oldestDate": min(dated, default=None),
            "knowledgeUnits": kb_units,
            "results": results,
        }

    def camel(key):
        head, *rest = key.split("-")
        return head + "".join(w.capitalize() for w in rest)

    experts = {
        "anilLamba": block("anil-lamba"),
        "soic": block("soic"),
        "stockscans": block("stockscans"),
        "kushalLodha": block("kushal-lodha"),
    }
    for key in X_EXPERTS:
        experts[camel(key)] = block(key)

    top_kb_units = (
        kb["units"][: args.top * 2]
        if args.expert in ("auto", "all", "both")
        else kb_by_expert.get(args.expert, [])
    )

    out = {
        "query": args.query,
        "mode": mode,
        "routing": {
            "strategy": "knowledge-units-first",
            "kbIndexDocs": kb["indexDocs"],
            "kbRoutedExperts": kb_routed,
            "kbCoveredExperts": sorted(kb_covered),
            "matchedTopics": kb["matchedTopics"],
            "corpusSearchedExperts": corpus_searched,
            "activeExperts": active,
        },
        "recencyPolicy": recency.POLICY,
        "knowledgeUnits": top_kb_units,
        "timeline": recency.timeline({k: v["results"] for k, v in experts.items()}),
        "experts": experts,
    }
    print(json.dumps(out, indent=2))


if __name__ == "__main__":
    main()
