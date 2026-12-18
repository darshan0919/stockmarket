#!/usr/bin/env python3
"""
search_kb.py — Knowledge-unit routing and search over `data/knowledge-units.json`.

Zero-LLM TF-IDF search over distilled `kb-unit` records produced by
`learn-and-automate`. Used by `search_expert.py` (`ask-expert`) to:
  1. Surface distilled rules/heuristics (`kb:<8-hex>`) before raw transcripts/tweets.
  2. Route `--expert auto` queries toward the experts and topics whose knowledge
     units match the query, while tracking which experts have KB coverage.

Index cache: `data/cache/ask-expert/kb-index.json` keyed by corpus fingerprint.
"""
import hashlib
import json
import math
import os
import re
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../_shared"))
import recency  # noqa: E402

STOPWORDS = {
    "a", "an", "the", "and", "or", "but", "if", "of", "to", "in", "on", "for",
    "is", "are", "was", "were", "be", "been", "being", "it", "its", "this",
    "that", "these", "those", "with", "as", "by", "at", "from", "so", "we",
    "you", "i", "he", "she", "they", "them", "his", "her", "their", "our",
    "your", "not", "do", "does", "did", "have", "has", "had", "will", "would",
    "can", "could", "should", "what", "which", "who", "whom", "how", "why",
    "when", "where", "there", "here", "then", "than", "also", "just", "like",
    "about", "into", "over", "up", "down", "out", "very", "s", "t",
}
TOKEN_RE = re.compile(r"[a-z0-9]+")

STANCE_MULT = {
    "adopt": 1.2,
    "adapt": 1.15,
    "unreviewed": 1.0,
    "unsure": 0.9,
}


def tokenize(text):
    return [w for w in TOKEN_RE.findall((text or "").lower()) if w not in STOPWORDS and len(w) > 1]


def source_key_to_expert(source_key, x_experts=None, soic_x_handles=None):
    """Map a kb-unit `sourceKey` to an ask-expert canonical expert key."""
    if not source_key:
        return None
    sk = str(source_key).strip()
    low = sk.lower()
    soic_handles = {h.lower().lstrip("@") for h in (soic_x_handles or ["ishmohit1"])}

    if low.startswith("learnyst:"):
        return "soic"
    if low.startswith("youtube:"):
        ch = low.split(":", 2)[1].lstrip("@")
        if ch.startswith("soic"):
            return "soic"
        if ch.startswith("anillamba"):
            return "anil-lamba"
        if ch.startswith("stockscans"):
            return "stockscans"
        if ch.startswith("kushallodha"):
            return "kushal-lodha"
        return ch or None
    if low.startswith("x:"):
        handle = low.split(":", 1)[1].lstrip("@")
        if handle in soic_handles or handle == "soic-handles":
            return "soic"
        for exp_key, (exp_handle, _name) in (x_experts or {}).items():
            if str(exp_handle).lower().lstrip("@") == handle:
                return exp_key
        return handle or None
    return None


def _load_json(path):
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def _fingerprint(units):
    latest = ""
    for u in units:
        mt = u.get("modifiedTime") or u.get("creationTime") or ""
        if mt > latest:
            latest = mt
    return hashlib.sha1(f"{len(units)}:{latest}".encode("utf-8")).hexdigest()[:16]


def _unit_text(u):
    # Weight statement and topic twice so distilled rules rank above noisy verbatim matches.
    stmt = u.get("statement") or ""
    topic = (u.get("topic") or "").replace("-", " ")
    cond = u.get("conditions") or ""
    verb = u.get("verbatim") or ""
    return f"{stmt} {stmt} {topic} {topic} {cond} {verb}"


def _build_index(units, x_experts=None, soic_x_handles=None):
    docs = {}
    df = {}
    covered = set()

    for u in units:
        uid = u.get("id")
        if not uid:
            continue
        expert = source_key_to_expert(u.get("sourceKey"), x_experts, soic_x_handles)
        if expert:
            covered.add(expert)
        tokens = tokenize(_unit_text(u))
        if not tokens:
            continue
        tf = {}
        for t in tokens:
            tf[t] = tf.get(t, 0) + 1
        cites = u.get("citations") or []
        first_cite = cites[0] if cites and isinstance(cites[0], dict) else {}
        date = first_cite.get("date") or u.get("date") or u.get("lastSeen") or None
        if isinstance(date, str) and len(date) > 10:
            date = date[:10]
        docs[uid] = {
            "tf": tf,
            "meta": {
                "id": uid,
                "kbRef": f"kb:{uid[-8:]}" if len(uid) >= 8 else uid,
                "expert": expert,
                "sourceKey": u.get("sourceKey"),
                "topic": u.get("topic"),
                "kind": u.get("kind"),
                "statement": u.get("statement"),
                "conditions": u.get("conditions"),
                "verbatim": first_cite.get("verbatim") or u.get("verbatim"),
                "userStance": u.get("userStance") or "unreviewed",
                "date": date,
                "url": first_cite.get("url"),
                "source": "x" if str(u.get("sourceKey") or "").startswith("x:") else (
                    "learnyst" if str(u.get("sourceKey") or "").startswith("learnyst:") else "youtube"
                ),
            },
        }
        for t in tf:
            df[t] = df.get(t, 0) + 1

    n_docs = len(docs)
    idf = {t: math.log(1 + n_docs / dfreq) for t, dfreq in df.items()} if n_docs else {}
    return {
        "builtAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "nDocs": n_docs,
        "coveredExperts": sorted(covered),
        "idf": idf,
        "docs": docs,
    }


def _load_or_build(data_root, force_reindex, x_experts=None, soic_x_handles=None):
    kb_path = os.path.join(data_root, "knowledge-units.json")
    if not os.path.exists(kb_path):
        return None
    raw = _load_json(kb_path)
    recs = raw.values() if isinstance(raw, dict) else raw
    units = [
        r
        for r in recs
        if isinstance(r, dict)
        and r.get("type") == "kb-unit"
        and r.get("status", "active") == "active"
        and r.get("userStance") != "reject"
    ]
    if not units:
        return None

    fp = _fingerprint(units)
    cache_path = os.path.join(data_root, "cache", "ask-expert", "kb-index.json")
    if not force_reindex and os.path.exists(cache_path):
        try:
            cached = _load_json(cache_path)
            if cached.get("fingerprint") == fp:
                return cached["index"]
        except (json.JSONDecodeError, KeyError, OSError):
            pass

    index = _build_index(units, x_experts, soic_x_handles)
    os.makedirs(os.path.dirname(cache_path), exist_ok=True)
    with open(cache_path, "w", encoding="utf-8") as f:
        json.dump({"fingerprint": fp, "index": index}, f)
    return index


def search_knowledge_units(
    data_root,
    query,
    top_n=12,
    force_reindex=False,
    x_experts=None,
    soic_x_handles=None,
):
    """
    Search active, non-rejected `kb-unit` records in `<data_root>/knowledge-units.json`.

    Returns:
        {
          "indexDocs": int,
          "coveredExperts": set[str],
          "expertScores": dict[str, float],
          "matchedTopics": list[str],
          "byExpert": dict[str, list[dict]],
          "units": list[dict],
        }
    """
    empty = {
        "indexDocs": 0,
        "coveredExperts": set(),
        "expertScores": {},
        "matchedTopics": [],
        "byExpert": {},
        "units": [],
    }
    qtokens = tokenize(query)
    if not qtokens:
        return empty
    index = _load_or_build(data_root, force_reindex, x_experts, soic_x_handles)
    if not index or not index.get("docs"):
        return empty

    idf = index["idf"]
    scored = []
    for uid, doc in index["docs"].items():
        tf = doc["tf"]
        s = 0.0
        for qt in qtokens:
            if qt in tf and qt in idf:
                s += (1 + math.log(tf[qt])) * idf[qt]
        if s > 0:
            stance = doc["meta"].get("userStance") or "unreviewed"
            s *= STANCE_MULT.get(stance, 1.0)
            scored.append((s, uid))

    scored.sort(key=lambda x: -x[0])
    cand_rows = []
    for s, uid in scored[: max(top_n * 3, 24)]:
        meta = dict(index["docs"][uid]["meta"])
        meta["score"] = round(s, 3)
        cand_rows.append(meta)

    dates = recency.load_dates(data_root)
    recency.annotate(cand_rows, data_root, dates=dates)
    ranked = recency.rerank(cand_rows)

    by_expert = {}
    expert_scores = {}
    topic_counts = {}
    for row in ranked:
        exp = row.get("expert")
        if exp:
            by_expert.setdefault(exp, []).append(row)
            if row["score"] > expert_scores.get(exp, 0.0):
                expert_scores[exp] = row["score"]
        topic = row.get("topic")
        if topic:
            topic_counts[topic] = topic_counts.get(topic, 0) + 1

    matched_topics = [t for t, _ in sorted(topic_counts.items(), key=lambda x: -x[1])[:6]]
    return {
        "indexDocs": index.get("nDocs", 0),
        "coveredExperts": set(index.get("coveredExperts") or []),
        "expertScores": expert_scores,
        "matchedTopics": matched_topics,
        "byExpert": by_expert,
        "units": ranked[:top_n],
    }
