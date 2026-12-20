# API & UI Discovery Extension

Chrome MV3 DevTools extension that passively observes authenticated XHR/fetch/GraphQL traffic (`chrome.devtools.network.onRequestFinished`), correlates requests with UI clicks, auto-redacts tokens/cookies, and commits sanitized endpoint schemas into the stockmarket Knowledge Base (`data/events-YYYY.json` via `packages/jobs-runtime/lib/apiCapture.js` + `lib/db.js`).

## Setup

1. Register the native messaging host (runs automatically via `yarn setup`, or run directly):
   ```bash
   yarn api-discovery:install-host
   ```
2. Load `tools/api-discovery-extension/` as an unpacked extension in `chrome://extensions` (Developer mode → **Load unpacked**).
3. Open Chrome DevTools on any site and switch to the **API Discovery** tab.

## Usage

- Browse / click through the target site while **Recording** is active (or let an agent drive Chrome via `chrome-devtools` MCP).
- Click **Commit to KB** to store deduplicated, secret-free endpoint schemas directly into `events-YYYY.json` (`type: "api_capture"`).
- Click **Snapshot UI DOM** to capture headings, nav/card links, buttons, and forms on the current page.
- Click **Export JSON** to save a local JSON bundle for `yarn api-discovery ingest <file.json>`.
- Generate a schema doc draft anytime with:
  ```bash
  yarn api-discovery doc --host <domain> --out docs/<provider>-api-schemas.md
  ```
