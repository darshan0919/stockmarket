#!/usr/bin/env python3
"""Unit tests for search_expert.py and search_kb.py."""
import json
import os
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import search_expert
import search_kb


class TestSearchExpert(unittest.TestCase):
    def test_search_expert_modules_loaded(self):
        self.assertIsNotNone(search_expert.search_soic)
        self.assertIsNotNone(search_expert.search_anil_lamba)
        self.assertIsNotNone(search_expert.search_stockscans)
        self.assertIsNotNone(search_expert.search_xposts)
        self.assertIsNotNone(search_expert.search_kb)
        self.assertIsNotNone(search_expert.youtube_channel_search)

    def test_x_experts_registered(self):
        self.assertEqual(
            set(search_expert.X_EXPERTS),
            {"suresh-kbn", "shashank", "thechartist", "shiladitya4u", "equityvaluein"},
        )
        self.assertIn("ishmohit1", search_expert.SOIC_X_HANDLES)

    def test_source_key_to_expert_mapping(self):
        self.assertEqual(search_kb.source_key_to_expert("learnyst:valuation"), "soic")
        self.assertEqual(search_kb.source_key_to_expert("youtube:SOICfinance:val"), "soic")
        self.assertEqual(search_kb.source_key_to_expert("x:ishmohit1"), "soic")
        self.assertEqual(
            search_kb.source_key_to_expert("x:sureshkbn", search_expert.X_EXPERTS), "suresh-kbn"
        )
        self.assertEqual(search_kb.source_key_to_expert("youtube:AnilLamba"), "anil-lamba")
        self.assertEqual(search_kb.source_key_to_expert("youtube:StockScans"), "stockscans")
        self.assertEqual(
            search_kb.source_key_to_expert("youtube:KushalLodha548"), "kushal-lodha"
        )

    def test_kb_routing_and_kushal_lodha_search(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            os.makedirs(os.path.join(tmpdir, "youtube-transcripts"))
            kb_data = {
                "kbu_1": {
                    "id": "kbu_x-sureshkbn_1111aaaa",
                    "type": "kb-unit",
                    "sourceKey": "x:sureshkbn",
                    "topic": "screening",
                    "kind": "rule",
                    "statement": "Avoid overleveraged cyclical chemical stocks during margin peak",
                    "conditions": "commodity cycle peak",
                    "verbatim": "avoid overleveraged chemical stocks at peak margins",
                    "userStance": "adopt",
                    "status": "active",
                    "citations": [{"date": "2026-10-01", "url": "https://x.com/SureshKBN/status/1"}],
                    "modifiedTime": "2026-10-01T00:00:00Z",
                },
                "kbu_2": {
                    "id": "kbu_x-shashank_2222bbbb",
                    "type": "kb-unit",
                    "sourceKey": "x:shashank1171",
                    "topic": "valuation",
                    "kind": "rule",
                    "statement": "Software exporters trade on dollar revenue growth",
                    "conditions": "IT services",
                    "verbatim": "IT services dollar growth",
                    "userStance": "adopt",
                    "status": "active",
                    "citations": [{"date": "2026-10-01", "url": "https://x.com/Shashank1171/status/2"}],
                    "modifiedTime": "2026-10-01T00:00:00Z",
                },
                "kbu_3": {
                    "id": "kbu_kl_3333cccc",
                    "type": "kb-unit",
                    "sourceKey": "youtube:KushalLodha548",
                    "topic": "banking-nbfc",
                    "kind": "framework",
                    "statement": "For NBFCs track credit cost and ROA stability across lending cycles",
                    "conditions": "financials and NBFCs",
                    "verbatim": "credit cost and ROA stability drive NBFC valuation",
                    "userStance": "adopt",
                    "status": "active",
                    "citations": [{"date": "2026-10-02", "url": "https://www.youtube.com/watch?v=klvid123456"}],
                    "modifiedTime": "2026-10-02T00:00:00Z",
                },
            }
            with open(os.path.join(tmpdir, "knowledge-units.json"), "w", encoding="utf-8") as f:
                json.dump(kb_data, f)

            yt_idx = {
                "ytt_kl1": {
                    "id": "ytt_kl1",
                    "channelId": search_expert.KUSHAL_LODHA_CHANNEL_ID,
                    "channelHandle": "@kushallodha548",
                    "channelTitle": "Kushal Lodha",
                    "videoId": "klvid123456",
                    "videoTitle": "Valuing NBFCs with Fund Managers",
                    "publishedAt": "2026-10-02T10:00:00Z",
                    "modifiedTime": "2026-10-02T10:00:00Z",
                    "body": "youtube-transcripts/shard_0.jsonl",
                }
            }
            with open(os.path.join(tmpdir, "youtube-transcripts.json"), "w", encoding="utf-8") as f:
                json.dump(yt_idx, f)
            with open(os.path.join(tmpdir, "youtube-transcripts", "shard_0.jsonl"), "w", encoding="utf-8") as f:
                f.write(
                    json.dumps(
                        {
                            "id": "ytt_kl1",
                            "channelId": search_expert.KUSHAL_LODHA_CHANNEL_ID,
                            "channelHandle": "@kushallodha548",
                            "channelTitle": "Kushal Lodha",
                            "videoId": "klvid123456",
                            "videoTitle": "Valuing NBFCs with Fund Managers",
                            "transcriptPlain": "NBFC credit cost and ROA stability determine long term valuation.",
                            "transcriptTimestamped": "[00:02:00] NBFC credit cost and ROA stability determine long term valuation.",
                        }
                    )
                    + "\n"
                )

            script = os.path.join(os.path.dirname(__file__), "search_expert.py")
            proc = subprocess.run(
                [
                    sys.executable,
                    script,
                    "--data-root",
                    tmpdir,
                    "--query",
                    "NBFC credit cost ROA stability",
                    "--expert",
                    "auto",
                ],
                capture_output=True,
                text=True,
                check=True,
            )
            out = json.loads(proc.stdout)
            self.assertEqual(out["routing"]["strategy"], "knowledge-units-first")
            self.assertIn("kushal-lodha", out["routing"]["kbRoutedExperts"])
            self.assertEqual(out["mode"], "kushal-lodha")
            self.assertEqual(out["experts"]["kushalLodha"]["kbCount"], 1)
            self.assertEqual(out["experts"]["kushalLodha"]["count"], 1)
            self.assertEqual(
                out["experts"]["kushalLodha"]["results"][0]["url"],
                "https://www.youtube.com/watch?v=klvid123456&t=120s",
            )

    def test_search_expert_data_fetch(self):
        data_root = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../../data"))
        if not os.path.exists(os.path.join(data_root, "youtube-transcripts.json")):
            self.skipTest("data/youtube-transcripts.json not found")

        lamba_hits = search_expert.search_lamba_corpus(
            data_root, "contribution margin", top_n=2, force_reindex=False
        )
        self.assertTrue(len(lamba_hits) > 0)
        self.assertEqual(lamba_hits[0]["expert"], "anil-lamba")

        soic_hits = search_expert.search_soic_corpus(
            data_root, "multibagger", top_n=2, force_reindex=False
        )
        self.assertTrue(len(soic_hits) > 0)
        self.assertEqual(soic_hits[0]["expert"], "soic")

        stockscans_hits = search_expert.search_stockscans_corpus(
            data_root, "concall", top_n=2, force_reindex=False
        )
        self.assertIsInstance(stockscans_hits, list)

        kushal_hits = search_expert.search_kushal_lodha_corpus(
            data_root, "valuation", top_n=2, force_reindex=False
        )
        self.assertIsInstance(kushal_hits, list)

    def test_registry_drives_x_experts(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(search_expert.load_x_registry(d)[1], ["ishmohit1"])
            reg = {
                "experts": {
                    "a": {"handle": "A1", "name": "Alpha", "expertKey": "alpha"},
                    "b": {"handle": "B1", "name": "Bravo", "expertKey": "soic", "mergeInto": "soic"},
                }
            }
            with open(os.path.join(d, "x-experts.json"), "w") as f:
                json.dump(reg, f)
            experts, soic = search_expert.load_x_registry(d)
            self.assertEqual(experts, {"alpha": ("A1", "Alpha")})
            self.assertEqual(soic, ["B1"])


if __name__ == "__main__":
    unittest.main()
