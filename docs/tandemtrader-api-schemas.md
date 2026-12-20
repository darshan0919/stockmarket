# app API Schemas (Draft from Captured Traffic)

Host: `app.tandemtrader.com` | Captured endpoints: **7** | Generated: 2026-12-20

> All auth tokens/cookies were redacted at capture time. Review enums, pagination rules, and required vs optional fields before finalizing.

## Endpoint Index

|   # | Method | Path                           | Operation | Auth Headers | Status | Hits |
| --: | ------ | ------------------------------ | --------- | ------------ | ------ | ---: |
|   1 | `GET`  | `/api/courses`                 | -         | cookie       | 200    |    1 |
|   2 | `GET`  | `/api/pms/ws-token`            | -         | cookie       | 403    |    1 |
|   3 | `GET`  | `/api/profile-content-listing` | -         | cookie       | 200    |    1 |
|   4 | `GET`  | `/api/screener`                | -         | cookie       | 200    |    1 |
|   5 | `GET`  | `/api/shortcuts/hydrate`       | -         | cookie       | 403    |    1 |
|   6 | `GET`  | `/api/tickers/validate`        | -         | cookie       | 200    |    1 |
|   7 | `GET`  | `/api/tracking/plan`           | -         | cookie       | 200    |    1 |

---

## 1. GET /api/courses

**Goal:** Reverse-engineer StockBee / TandemTrader service, profile, courses, and screener APIs

- **Auth header names:** `cookie`
- **Query params:** `filter`, `limit`
- **Example URL(s):** `https://app.tandemtrader.com/api/courses?filter=owned&limit=1`
- **UI triggers observed:** load @ "Owned courses check" @ https://app.tandemtrader.com/service/stockbee

**Response Schema:**

```text
{
  items: Array<unknown>
  total: integer
  hasMore: boolean
}
```

**Sanitized Response Sample:**

```json
{
  "items": [],
  "total": 0,
  "hasMore": false
}
```

---

## 2. GET /api/pms/ws-token

**Goal:** Reverse-engineer StockBee / TandemTrader service, profile, courses, and screener APIs

- **Auth header names:** `cookie`
- **Query params:** None
- **Example URL(s):** `https://app.tandemtrader.com/api/pms/ws-token`
- **UI triggers observed:** load @ "Realtime chat/notifications (requires plan)" @ https://app.tandemtrader.com/service/stockbee

---

## 3. GET /api/profile-content-listing

**Goal:** Reverse-engineer StockBee / TandemTrader service, profile, courses, and screener APIs

- **Auth header names:** `cookie`
- **Query params:** `author`, `type`, `sort`, `offset`
- **Example URL(s):** `https://app.tandemtrader.com/api/profile-content-listing?author=5f0e0051-2373-40da-a08b-2cdcbcc0ba52&type=all&sort=newest&offset=0`
- **UI triggers observed:** load @ "Content 934" @ https://app.tandemtrader.com/profile/stockbee

**Response Schema:**

```text
{
  items: Array<{
    id: string
    title: string
    type: string
    status: string
    created_at: string
    updated_at: string
    published_at: string
    thumbnail: {
      sm: string
      md: string
      lg: string
    }
  }>
}
```

**Sanitized Response Sample:**

```json
{
  "items": [
    {
      "id": "ba1036b5-ee1a-46f9-bafa-0fa9dccfd725",
      "title": "Market Monitor Snap Shot",
      "type": "article",
      "status": "published",
      "created_at": "2026-12-19T11:03:00+00:00",
      "updated_at": "2026-12-19T11:15:34.879732+00:00",
      "published_at": "2026-12-19T11:03:00+00:00",
      "thumbnail": {
        "sm": "https://...",
        "md": "https://...",
        "lg": "https://..."
      }
    }
  ]
}
```

---

## 4. GET /api/screener

**Goal:** Reverse-engineer StockBee / TandemTrader service, profile, courses, and screener APIs

- **Auth header names:** `cookie`
- **Query params:** `sort`, `order`, `limit`, `offset`
- **Example URL(s):** `https://app.tandemtrader.com/api/screener?sort=market_cap&order=desc&limit=50&offset=0`
- **UI triggers observed:** load @ "StockBee service page" @ https://app.tandemtrader.com/service/stockbee

**Response Schema:**

```text
{
  success: boolean
  data: {
    rows: Array<{
      symbol: string
      company_name: string
      price: number
      prev_close: number
      open: number
      high: number
      low: number
      high_52w: number
      low_52w: number
      high_52w_relative: number
      low_52w_relative: number
      change_pct: number
      change_abs: number
      gap_pct: number
      perf_1d: number
      perf_1w: number
      perf_1m: number
      perf_3m: number
      perf_6m: number
      perf_1y: number
      volume: integer
      avg_volume_10d: integer
      avg_volume_3m: integer
      relative_volume: number
      rsi_14: number
      sma_20: number
      sma_50: number
      sma_200: number
      sma_20_relative: number
      sma_50_relative: number
      sma_200_relative: number
      atr_14: number
      volatility_1w: number
    }>
  }
}
```

**Sanitized Response Sample:**

```json
{
  "success": true,
  "data": {
    "rows": [
      {
        "symbol": "AAPL",
        "company_name": "",
        "price": 337.52,
        "prev_close": 328.73,
        "open": 331.72,
        "high": 338.8,
        "low": 326.33,
        "high_52w": 360.83,
        "low_52w": 242.5749,
        "high_52w_relative": -6.4601,
        "low_52w_relative": 39.1405,
        "change_pct": 2.67,
        "change_abs": 8.79,
        "gap_pct": 1.04,
        "perf_1d": 2.67,
        "perf_1w": -3.72,
        "perf_1m": -6.59,
        "perf_3m": -2.45,
        "perf_6m": 11.08,
        "perf_1y": 19.93,
        "volume": 61875215,
        "avg_volume_10d": 42048059,
        "avg_volume_3m": 43451649,
        "relative_volume": 3.55,
        "rsi_14": 35.25,
        "sma_20": 345.47,
        "sma_50": 345.45,
        "sma_200": 309.87,
        "sma_20_relative": -2.3,
        "sma_50_relative": -2.3,
        "sma_200_relative": 8.92,
        "atr_14": 5.5656,
        "volatility_1w": 15.39
      }
    ]
  }
}
```

---

## 5. GET /api/shortcuts/hydrate

**Goal:** Reverse-engineer StockBee / TandemTrader service, profile, courses, and screener APIs

- **Auth header names:** `cookie`
- **Query params:** None
- **Example URL(s):** `https://app.tandemtrader.com/api/shortcuts/hydrate`
- **UI triggers observed:** load @ "Shortcuts bar (requires plan)" @ https://app.tandemtrader.com/service/stockbee

---

## 6. GET /api/tickers/validate

**Goal:** Reverse-engineer StockBee / TandemTrader service, profile, courses, and screener APIs

- **Auth header names:** `cookie`
- **Query params:** `symbols`
- **Example URL(s):** `https://app.tandemtrader.com/api/tickers/validate?symbols=MRNA,LAE`
- **UI triggers observed:** load @ "Ticker badge validation" @ https://app.tandemtrader.com/profile/stockbee

**Response Schema:**

```text
{
  valid: Array<string>
}
```

**Sanitized Response Sample:**

```json
{
  "valid": ["MRNA"]
}
```

---

## 7. GET /api/tracking/plan

**Goal:** Reverse-engineer StockBee / TandemTrader service, profile, courses, and screener APIs

- **Auth header names:** `cookie`
- **Query params:** None
- **Example URL(s):** `https://app.tandemtrader.com/api/tracking/plan`
- **UI triggers observed:** load @ "Analytics init" @ https://app.tandemtrader.com/service/stockbee

**Response Schema:**

```text
{
  adsAllowed: boolean
  destinations: {}
  userData: {
    sha256EmailAddress: string
  }
}
```

**Sanitized Response Sample:**

```json
{
  "adsAllowed": true,
  "destinations": {},
  "userData": {
    "sha256EmailAddress": "<REDACTED>"
  }
}
```
