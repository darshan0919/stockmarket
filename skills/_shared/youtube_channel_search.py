#!/usr/bin/env python3
"""
youtube_channel_search.py — Shared zero-LLM lexical (TF-IDF) search helpers for
YouTube channel transcript corpora stored in `data/youtube-transcripts.json` and
`data/youtube-transcripts/shard_*.jsonl` (or `<id>.json`).

Used by channel-specific `ask-*` skills (e.g. `ask-kushal-lodha`) and `ask-expert`
to avoid duplicating tokenization, TF-IDF indexing, excerpt extraction, and
timestamped watch-URL construction.
"""
import argparse
import hashlib
import json
import math
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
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
TIMESTAMP_LINE_RE = re.compile(r"\[(\d{2}:\d{2}:\d{2})\]\s*(.*)")


def tokenize(text):
    """Lowercase alphanumeric tokenization with stopword and single-char removal."""
    return [w for w in TOKEN_RE.findall((text or "").lower()) if w not in STOPWORDS and len(w) > 1]


def load_json(path):
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def corpus_fingerprint(channel_index):
    """Deterministic cache key from video count and latest modification timestamp."""
    n = len(channel_index)
    latest = ""
    for rec in channel_index.values():
        mt = rec.get("modifiedTime") or rec.get("fetchedAt") or ""
        if mt > latest:
            latest = mt
    raw = f"{n}:{latest}"
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()[:16]


def build_index(data_root, channel_index, default_collection):
    """Read matching YouTube transcript bodies once, building TF-IDF doc vectors + df table."""
    docs = {}
    df = {}

    def add_doc(doc_id, tokens, meta):
        tf = {}
        for t in tokens:
            tf[t] = tf.get(t, 0) + 1
        docs[doc_id] = {"tf": tf, "len": len(tokens), "meta": meta, "source": "youtube"}
        for t in tf:
            df[t] = df.get(t, 0) + 1

    youtube_dir = os.path.join(data_root, "youtube-transcripts")
    if os.path.exists(youtube_dir):
        for fname in sorted(os.listdir(youtube_dir)):
            if fname.endswith(".jsonl"):
                p = os.path.join(youtube_dir, fname)
                with open(p, "r", encoding="utf-8") as f:
                    for line in f:
                        if not line.strip():
                            continue
                        try:
                            body = json.loads(line)
                            rec_id = body.get("id")
                            if not rec_id or rec_id not in channel_index:
                                continue
                            rec = channel_index[rec_id]
                            plain = body.get("transcriptPlain") or ""
                            if not plain.strip():
                                continue
                            tokens = tokenize(plain)
                            add_doc(
                                rec_id,
                                tokens,
                                {
                                    "title": rec.get("videoTitle") or body.get("videoTitle"),
                                    "collection": rec.get("channelTitle")
                                    or body.get("channelTitle")
                                    or default_collection,
                                    "videoId": rec.get("videoId") or body.get("videoId"),
                                    "timestamped": body.get("transcriptTimestamped") or "",
                                    "body": f"youtube-transcripts/{fname}",
                                },
                            )
                        except Exception:
                            pass
        for rec_id, rec in channel_index.items():
            if rec_id in docs:
                continue
            body_path = os.path.join(youtube_dir, f"{rec_id}.json")
            if not os.path.exists(body_path):
                continue
            body = load_json(body_path)
            plain = body.get("transcriptPlain") or ""
            if not plain.strip():
                continue
            tokens = tokenize(plain)
            add_doc(
                rec_id,
                tokens,
                {
                    "title": rec.get("videoTitle"),
                    "collection": rec.get("channelTitle") or default_collection,
                    "videoId": rec.get("videoId"),
                    "timestamped": body.get("transcriptTimestamped") or "",
                },
            )

    n_docs = len(docs)
    idf = {t: math.log(1 + n_docs / dfreq) for t, dfreq in df.items()}

    return {
        "builtAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "nDocs": n_docs,
        "idf": idf,
        "docs": docs,
    }


def load_or_build_index(data_root, cache_path, channel_index, force_reindex, default_collection):
    fp = corpus_fingerprint(channel_index)
    if not force_reindex and os.path.exists(cache_path):
        try:
            cached = load_json(cache_path)
            if cached.get("fingerprint") == fp:
                return cached["index"]
        except (json.JSONDecodeError, KeyError, OSError):
            pass
    index = build_index(data_root, channel_index, default_collection)
    os.makedirs(os.path.dirname(cache_path), exist_ok=True)
    with open(cache_path, "w", encoding="utf-8") as f:
        json.dump({"fingerprint": fp, "index": index}, f)
    return index


def score_docs(index, query_tokens, top_n):
    idf = index["idf"]
    scores = []
    for doc_id, doc in index["docs"].items():
        tf = doc["tf"]
        s = 0.0
        for qt in query_tokens:
            if qt in tf and qt in idf:
                s += (1 + math.log(tf[qt])) * idf[qt]
        if s > 0:
            scores.append((s, doc_id))
    scores.sort(key=lambda x: -x[0])
    return scores[:top_n]


def best_excerpt(timestamped_text, plain_text, query_tokens):
    """Find window of text with highest density of query-term hits."""
    qset = set(query_tokens)
    if timestamped_text:
        lines = []
        for line in timestamped_text.split("\n"):
            m = TIMESTAMP_LINE_RE.match(line.strip())
            if m:
                lines.append((m.group(1), m.group(2)))
        if lines:
            best_i, best_hits = 0, -1
            for i in range(len(lines)):
                window = lines[max(0, i - 1) : i + 2]
                hits = sum(1 for _, txt in window for t in tokenize(txt) if t in qset)
                if hits > best_hits:
                    best_hits = hits
                    best_i = i
            window = lines[max(0, best_i - 1) : best_i + 2]
            excerpt = " ".join(txt for _, txt in window).strip()
            return lines[best_i][0], excerpt[:600]

    sentences = re.split(r"(?<=[.!?])\s+", plain_text or "")
    best_i, best_hits = 0, -1
    for i in range(len(sentences)):
        window = sentences[max(0, i - 1) : i + 2]
        hits = sum(1 for s in window for t in tokenize(s) if t in qset)
        if hits > best_hits:
            best_hits = hits
            best_i = i
    window = sentences[max(0, best_i - 1) : best_i + 2]
    return None, " ".join(window).strip()[:600]


def load_body_for_excerpt(data_root, doc_id, meta=None):
    body_rel = meta.get("body") if meta else None
    if body_rel and os.path.exists(os.path.join(data_root, body_rel)):
        shard_path = os.path.join(data_root, body_rel)
    else:
        shard = hashlib.md5(str(doc_id).encode("utf-8")).hexdigest()[0].lower()
        shard_path = os.path.join(data_root, "youtube-transcripts", f"shard_{shard}.jsonl")

    if os.path.exists(shard_path):
        with open(shard_path, "r", encoding="utf-8") as f:
            for line in f:
                if not line.strip():
                    continue
                try:
                    row = json.loads(line)
                    if row.get("id") == doc_id:
                        return row.get("transcriptTimestamped") or "", row.get("transcriptPlain") or ""
                except Exception:
                    pass

    path = os.path.join(data_root, "youtube-transcripts", f"{doc_id}.json")
    if os.path.exists(path):
        body = load_json(path)
        return body.get("transcriptTimestamped") or "", body.get("transcriptPlain") or ""
    return "", ""


def build_watch_url(video_id, timestamp=None):
    """Build a YouTube watch URL, appending `&t=<sec>s` when timestamp is valid."""
    if not video_id:
        return None
    url = f"https://www.youtube.com/watch?v={video_id}"
    if timestamp:
        try:
            parts = [int(p) for p in timestamp.split(":")]
            if len(parts) == 3:
                sec = parts[0] * 3600 + parts[1] * 60 + parts[2]
            elif len(parts) == 2:
                sec = parts[0] * 60 + parts[1]
            else:
                sec = parts[0]
            url += f"&t={sec}s"
        except (ValueError, TypeError):
            pass
    return url


def search_channel_corpus(
    data_root,
    query,
    top_n,
    force_reindex,
    *,
    filter_fn,
    cache_subdir,
    expert_key,
    citation_prefix,
    default_collection,
):
    """Search one YouTube channel's transcripts and return scored hits + index metadata."""
    youtube_index_path = os.path.join(data_root, "youtube-transcripts.json")
    if not os.path.exists(youtube_index_path):
        return [], None, {}

    all_youtube_index = load_json(youtube_index_path)
    channel_index = filter_fn(all_youtube_index)
    if not channel_index:
        return [], None, {}

    cache_path = os.path.join(data_root, "cache", cache_subdir, "index.json")
    index = load_or_build_index(
        data_root, cache_path, channel_index, force_reindex, default_collection
    )

    query_tokens = tokenize(query)
    if not query_tokens:
        return [], index, channel_index

    top_scores = score_docs(index, query_tokens, top_n)
    results = []
    for score, doc_id in top_scores:
        doc = index["docs"][doc_id]
        meta = doc["meta"]
        timestamped, plain = load_body_for_excerpt(data_root, doc_id, meta)
        ts, excerpt = best_excerpt(timestamped, plain, query_tokens)
        results.append(
            {
                "id": doc_id,
                "expert": expert_key,
                "source": "youtube",
                "score": round(score, 3),
                "title": meta.get("title"),
                "collection": meta.get("collection"),
                "citation": f"{citation_prefix} · {meta.get('title')}",
                "url": build_watch_url(meta.get("videoId"), ts),
                "timestamp": ts,
                "excerpt": excerpt,
            }
        )
    return results, index, channel_index


def run_cli(
    *,
    filter_fn,
    cache_subdir,
    expert_key,
    citation_prefix,
    default_collection,
    empty_message,
):
    """Standard CLI entry point for single-channel YouTube transcript search skills."""
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-root", required=True, help="path to <repo>/data")
    ap.add_argument("--query", required=True, help="free-text query")
    ap.add_argument("--top", type=int, default=8, help="max results to return")
    ap.add_argument("--reindex", action="store_true", help="force rebuild of the cached corpus index")
    args = ap.parse_args()

    youtube_index_path = os.path.join(args.data_root, "youtube-transcripts.json")
    if not os.path.exists(youtube_index_path):
        print(
            json.dumps(
                {
                    "error": f"missing index file: {youtube_index_path}. Run "
                    "`yarn youtube-transcript-refresh` first, or check --data-root."
                }
            ),
            file=sys.stderr,
        )
        sys.exit(1)

    query_tokens = tokenize(args.query)
    if not query_tokens:
        print(
            json.dumps({"error": "query had no searchable terms after stopword removal"}),
            file=sys.stderr,
        )
        sys.exit(1)

    results, index, channel_index = search_channel_corpus(
        args.data_root,
        args.query,
        args.top * recency.CANDIDATE_MULT,
        args.reindex,
        filter_fn=filter_fn,
        cache_subdir=cache_subdir,
        expert_key=expert_key,
        citation_prefix=citation_prefix,
        default_collection=default_collection,
    )

    if not channel_index:
        print(
            json.dumps(
                {
                    "corpusSize": {"totalVideos": 0, "indexedWithTranscripts": 0},
                    "results": [],
                    "message": empty_message,
                }
            )
        )
        sys.exit(0)

    results = recency.finalize(results, args.data_root, args.top)
    print(
        json.dumps(
            {
                "recencyPolicy": recency.POLICY,
                "corpusSize": {
                    "totalVideos": len(channel_index),
                    "indexedWithTranscripts": index["nDocs"],
                },
                "indexBuilt": index["builtAt"],
                "results": results,
            },
            indent=2,
        )
    )
