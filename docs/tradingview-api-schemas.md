# TradingView public scanner — API schemas

Client: `stock-api/src/clients/TradingViewClient.js`. **Unofficial, undocumented, no API key** — may
change or rate-limit without notice. Used only for slow-moving macro/commodity snapshots and, since 2026-11-06, the US gainers digests via
`scanUS` (one POST per run). A missing ticker in the response means "no data", never zero.
(This file was referenced by the client since 2026-10-10 but did not exist; written 2026-10-14 together
with `getPerformance`, per conventions §13.)

## POST `https://scanner.tradingview.com/global/scan`

Request (both methods; only `columns` differs):

```json
{
  "symbols": { "tickers": ["ICEEUR:BRN1!", "MCX:COPPER1!"] },
  "columns": ["name", "close", "change", "description"]
}
```

Response envelope (live, 2026-10-14):

```json
{
  "totalCount": 2,
  "data": [
    { "s": "ICEEUR:BRN1!", "d": ["BRN1!", 105.94, 0.2365, "Brent Oil Futures"] },
    { "s": "MCX:COPPER1!", "d": ["COPPER1!", 1411.25, -0.388, "Copper Futures"] }
  ]
}
```

- `s` — the full ticker as requested; `d` — **positional** values in the exact order of `columns`.
- Unknown tickers are silently omitted from `data` (no error).
- Yields (`TVC:US10Y`, `TVC:IN10Y`) return `null` for the `SMA*` columns — the parser keeps the row
  (price present) with `sma* = null`.

### `getQuotes(tickers)` — columns `name, close, change, description`

Returns `{ [ticker]: { name, price, changePct, description } }`. `change` = % change vs previous close.

### `getPerformance(tickers)` — columns `name, close, change, Perf.1M, Perf.3M, Perf.6M, Perf.Y, SMA20, SMA50, SMA100, description`

Returns `{ [ticker]: { name, price, changePct, perf1M, perf3M, perf6M, perf1Y, sma20, sma50, sma100, description } }`.

| Column                                       | Meaning                                              | Use in pead-predictor (growth-predictor)                                                                                                           |
| -------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Perf.1M` / `Perf.3M` / `Perf.6M` / `Perf.Y` | % change over 1 / 3 / 6 / 12 months (point to point) | `Perf.3M` ≈ QoQ move of the input                                                                                                                  |
| `SMA20` / `SMA50` / `SMA100`                 | simple moving average of daily closes                | `SMA50` ≈ latest-quarter average (~2.4 trading months); `SMA100` ≈ two-quarter average. Both are **approximations** — tagged `[approx]` in outputs |

## Tickers verified live (2026-10-14)

`ICEEUR:BRN1!`, `NYMEX:CL1!`, `NYMEX:HO1!`, `NYMEX:NG1!`, `ICEEUR:NCF1!`, `MCX:COPPER1!`,
`MCX:ALUMINIUM1!`, `MCX:ZINC1!`, `MCX:LEAD1!`, `MCX:NICKEL1!`, `COMEX:HRC1!`, `SGX:FEF1!`, `TVC:GOLD`,
`TVC:SILVER`, `ICEUS:CT1!`, `MYX:FCPO1!`, `CBOT:ZS1!`, `CBOT:ZW1!`, `ICEUS:SB1!`, `SGX:TF1!`,
`FX_IDC:USDINR`, `TVC:IN10Y`, `TVC:US10Y`, `TVC:DXY`, `NSE:INDIAVIX`, `NSE:NIFTY`.

Not served on this route (omitted from the response): `MCX:COTTON1!`, `MCX:CPO1!`, `TVC:UKOIL`,
`DCE:*`, `TOCOM:*`, `NSE:NIFTY_AUTO`.

The industry → instrument map lives in `skills/_shared/macro/commodity-basket.json`.

## POST `https://scanner.tradingview.com/america/scan` -- US stock screener

Client method: `scanUS({minMarketCapUsd=1e9, sortBy='change', limit=100})` -> `UsStockRow[]`.
Added 2026-11-06 for `usGainersDigest.js`; **confirmed live 2026-11-05** (request + response below).
Unlike `/global/scan` this route takes a **filter** body (a screener), not a ticker list.

Request:

```json
{
  "filter": [
    { "left": "market_cap_basic", "operation": "greater", "right": 1000000000 },
    { "left": "type", "operation": "equal", "right": "stock" },
    { "left": "exchange", "operation": "in_range", "right": ["NYSE", "NASDAQ", "AMEX"] },
    { "left": "is_primary", "operation": "equal", "right": true },
    { "left": "change", "operation": "greater", "right": 0 }
  ],
  "columns": [
    "name",
    "description",
    "close",
    "change",
    "Perf.W",
    "market_cap_basic",
    "sector",
    "industry"
  ],
  "sort": { "sortBy": "change", "sortOrder": "desc" },
  "range": [0, 100],
  "markets": ["america"]
}
```

Response: same envelope as above (`totalCount`, `data[].s`, positional `data[].d`), e.g.
`{"s":"NASDAQ:APP","d":["APP","AppLovin Corporation",358.31,31.85,38.83,1.19e11,"Technology Services","Packaged Software"]}`.

| Field                 | Notes                                                                                                                                     |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `change`              | 1-day % vs previous close. `Perf.W` = 1-week %. Both are percent points (31.85 = +31.85%).                                                |
| `market_cap_basic`    | **USD**, not millions. Snapshot value, so weights can differ slightly from the close.                                                     |
| `sector` / `industry` | TradingView's own taxonomy: ~11 sectors, ~125 industries (live count, >$1B universe of 2,167 stocks). Never null in the sample.           |
| `is_primary`          | `true` keeps one listing per company (avoids duplicate share-class rows).                                                                 |
| `range`               | `[offset, limit]`. A single call returned all 2,167 rows at `[0, 5000]`; the digests ask for 100.                                         |
| Errors                | Not captured. A transport/HTTP error throws from `HttpClient`; an empty `data` array is parsed as `[]` (callers must treat as "no data"). |

### `getBenchmarkReturns(ticker='AMEX:SPY')` -- `/global/scan`, columns `name, change, Perf.W`

Returns `{ticker, change1D, perf1W}` or `null` if the ticker is absent. Used for relative strength
(stock return minus SPY return over the same period).

### Why not SEC EDGAR / others

SEC EDGAR (`data.sec.gov`, `www.sec.gov/files/company_tickers.json`) serves filings, XBRL facts, ticker->CIK and SIC
codes -- **no prices or returns**. Paid official alternatives (Polygon, FMP, Tiingo) were not evaluated for
pricing/limits; they are the fallback if this unofficial endpoint breaks.
