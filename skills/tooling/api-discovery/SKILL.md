---
name: api-discovery
description: Reverse-engineer a website's UI flows and API endpoints from authorized browser sessions using chrome-devtools MCP and the API Discovery Chrome extension (or HAR export), persist sanitized schemas in the KB, document docs/<provider>-api-schemas.md, and propose client/workflow integration.
---

# API & UI Discovery

Turn any authenticated web session into documented, typed API schemas and concrete workflow integration steps — without manually copying cURLs from DevTools.

> **Scope & Safety Guardrail:** Strictly for API schema discovery and client integration on your own authorized sessions. Never use this skill to bypass DRM, solve/bypass CAPTCHAs, or exfiltrate secrets. Auth headers, cookies, JWTs, and secret query parameters are automatically stripped/redacted (`<REDACTED>`) at capture time.

---

## Mandatory Conventions

- Follow `skills/_shared/conventions.md` and `docs/DATA_RULES.md`.
- **Workspace Facade Pattern (`AGENTS.md §5`):** Always run repo commands via `yarn`:
  - `yarn api-discovery ingest <file.har|file.json> [--goal "..."]`
  - `yarn api-discovery list [--host <host>] [--date YYYY-MM-DD] [--json]`
  - `yarn api-discovery doc --host <host> [--out docs/<provider>-api-schemas.md]`
  - `yarn api-discovery:install-host`
- **Data Access (`DATA_RULES.md §2`):** All persistence goes through `packages/jobs-runtime/lib/apiCapture.js` → `lib/db.js` (`events-YYYY.json`, `type: "api_capture"`, `creator: "api-discovery"`). Never write directly under `data/` or create a new collection.
- **Reuse Before Writing (`AGENTS.md §4`):** Always check `docs/*-api-schemas.md`, `stock-api/src/clients/`, `screener-api/src/core/api/`, and `packages/jobs-runtime/` before proposing new client code.

---

## Inputs

- **Target site / URL:** e.g. `https://learn.chartitude.com/learn`
- **Capture goal:** what data or workflow you want to integrate (e.g. _"find all enrolled bundles/courses and attachment download URLs"_)

---

## Execution Steps

### 1. Preflight — Check Existing Schemas & Prior Captures

1. Check `docs/*-api-schemas.md` and existing clients (`stock-api/src/clients/`, `packages/jobs-runtime/`) for the target domain.
2. Check if endpoints for this host are already in the KB:
   ```bash
   yarn api-discovery list --host <host>
   ```

### 2. Capture API & UI Traffic

Choose the available capture path:

- **Path A — `chrome-devtools` MCP (live browser takeover):**
  1. Navigate the user's logged-in Chrome pages (`list_pages`, `navigate_page`, `take_snapshot`, `click`) across the modules/tabs relevant to the capture goal.
  2. Inspect network requests (`list_network_requests`, `get_network_request`) or have the **API Discovery** DevTools panel (`tools/api-discovery-extension/`) record during navigation and click **Commit to KB** (via Native Messaging host `com.stockmarket.api_discovery`) or **Export JSON**.
  3. If you exported JSON or saved a HAR file, ingest it into the KB:
     ```bash
     yarn api-discovery ingest <path-to-capture.json|har> --goal "<goal>"
     ```
- **Path B — Extension / HAR fallback (when `chrome-devtools` MCP is unavailable):**
  1. Load `tools/api-discovery-extension/` in `chrome://extensions` (run `yarn api-discovery:install-host` once).
  2. Open DevTools → **API Discovery** tab, browse the target workflows, optionally click **Snapshot UI DOM**, then click **Commit to KB** (or **Export JSON** / DevTools _Save all as HAR_ → `yarn api-discovery ingest <file>`).

### 3. Analyze & Document Schemas

1. Read the deduplicated, sanitized captures from the KB:
   ```bash
   yarn api-discovery list --host <host> --json
   ```
2. Generate or update the provider schema doc draft:
   ```bash
   yarn api-discovery doc --host <host> --out docs/<provider>-api-schemas.md
   ```
3. Review and enrich `docs/<provider>-api-schemas.md` per `AGENTS.md §4` & `conventions.md §13`:
   - Group related endpoints and GraphQL `operationName`s.
   - Document required **auth header names** (never secret values), query/body params, enums/unions, pagination/cursor rules, optional vs required fields, and error envelopes.
   - Include the **UI Trigger → API** mapping so future maintainers know which screen/button fires each call.

### 4. Recommend Client & Workflow Integration

Present a concise integration plan:

1. **Where it belongs:** extend an existing client (`StockscansClient`, `learnystTranscriptRefresh`, etc.) or add one modular client under `stock-api/src/clients/` with full JSDoc `@typedef` / `@param` / `@returns`.
2. **Auth & Env config:** which `.env` keys are needed (resolved via `packages/jobs-runtime/lib/env.js` `loadEnv()`), and whether tokens expire.
3. **Target workflow:** exact pipeline/script/skill steps to pull, cache (`data/cache/` or `db.js`), and reuse the discovered endpoints.

---

## Run Wrap-Up (Mandatory)

- **Files-touched manifest (`conventions.md §9`):** list `events-YYYY.json` counts (`inserted` / `updated`) and any updated `docs/<provider>-api-schemas.md` file.
- **Token/time optimization tip (`conventions.md §11`):** state one concrete way to reduce effort on the next run (e.g., filtering by `--host`, skipping already-documented endpoints, or capturing a targeted single-flow HAR).
