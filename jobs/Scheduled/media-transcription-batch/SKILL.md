---
name: media-transcription-batch
description: Incremental batch processor for videos and media without transcripts (YouTube uncaptioned videos and X-posts photos/screenshots/videos) using Gemini 2.5 Flash audio transcription & vision, running 5x daily.
model: flash_lite
---

## Context

Incremental batch processing task that gradually transcribes all uncaptioned YouTube videos (SOIC Finance, Dr. Anil Lamba, StockScans, Kushal Lodha, Chartitude) and processes pending image attachments from followed X-posts (photos/charts/screenshots, excluding GIFs and videos).
Runs 5 times daily spread across every 5-hour time window (`15 3,6,11,16,22 * * *`), with higher concentration in cold overnight hours (03:15, 06:15) when server and API loads are low.

Executes:

1. **Batch Transcribe** (`yarn media-transcription-batch --limit 5 --x-limit 100 --concurrency 5 --delay-sec 1`):
   - **YouTube**: Downloads lightweight audio tracks via `yt-dlp` (no video bloat), uploads to Gemini Files API, generates structured transcripts with Gemini 2.5 Flash, deletes remote temp files, and saves directly to `youtube-transcripts/shard_*.jsonl`.
   - **X-Posts Media**: Flushes any already-cached `_media/<handle>.index.jsonl` photo hits first (0 API calls), then selects up to 100 pending photos (omits GIFs and videos) with concurrency 5, extracts structured chart/image descriptions via Gemini 2.5 Flash vision, updates `doc.mediaText` in `x-posts/shard_*.jsonl`, and syncs with `data/runs/learn-and-automate/_media/<handle>.index.jsonl`.

## Execution Plan

Call the exact scripts:

1. Execute script (bash):
   ```bash
   export STOCKMARKET_JOB_NAME=media-transcription-batch
   yarn media-transcription-batch --limit 5 --x-limit 100 --concurrency 5 --delay-sec 1
   ```
2. Read the batch summary JSON (batch size, processed, succeeded, failed, remaining).
3. Final step:
   ```bash
   python scripts/metrics/track_invocation.py --name media-transcription-batch --type task --model <exact model>
   ```

## Failure handling & Email delivery

If ANY step fails, exits non-zero (and did not already log `[failure-reported]`), or if a purpose-built email step returns `skipped`/`error`:

1. Write the exact failing stage and error output to a temp file outside the repo (`f=$(mktemp)`).
2. Execute:

   ```bash
   STOCKMARKET_JOB_NAME=media-transcription-batch yarn job-report-email --job media-transcription-batch --status failed --title "<failing stage> failed" --body-file "$f"
   ```

   (This emails the owner AND persists a `job_failure` event for `weekly-job-failure-audit`.)
