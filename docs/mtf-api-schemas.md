# MTF Disclosure API Schemas (NSE, BSE & mtf.trading)

Complements [`docs/indiamtf-api-schemas.md`](./indiamtf-api-schemas.md). All endpoints below were
live-verified in December 2026 against `IVALUE` and a 16-stock small/mid-cap basket.

## Timing / Publication Lag

- Exchanges publish **T-day** Margin Trading Facility (MTF) disclosures on **T+1 evening**
  (NSE typically around `21:15–22:00 IST`; BSE often slightly earlier).
- Never sum a published exchange with a `404`/unpublished exchange for the same date: hold
  single-exchange dates in a separate `pendingExchange` slot so charts never display a fake drop.

---

## 1. Official NSE Margin Trading Disclosure

Client method: `NseClient.getDailyMtf(isoDate)` in `stock-api/src/clients/NseClient.js`.

- **Method & URL:** `GET https://nsearchives.nseindia.com/content/equities/mrg_trading_<DDMMYY>.zip`
  - Example (`2026-12-14`): `.../mrg_trading_141226.zip` (note 2-digit year `YY`).
- **Auth:** None; send browser `User-Agent` and `Referer: https://www.nseindia.com/`.
- **Error / Unpublished:** HTTP `404` → returns `null`. Non-ZIP payload (first 4 bytes != `0x04034b50`) → returns `null`.
- **Archive Contents:** Single CSV `mrg_trading_<DDMMYYYY>.csv`.
- **CSV Header:**
  `Symbol,Name,Qty Fin by all the members(No.of Shares),Amt Fin by all the members(Rs. In Lakhs)`
- **Parsed Row (`NseMtfRow`):**
  - `symbol` (`string`, required) — Bare NSE symbol (uppercased)
  - `name` (`string`, required) — Company name
  - `qty` (`number`, required) — Shares financed by all members (`No. of Shares`)
  - `amtLakhs` (`number`, required) — Amount financed (`₹ Lakhs`)
  - `amtCr` (`number`, required) — Derived `amtLakhs / 100` (`₹ Cr`)

---

## 2. Official BSE Margin Trading Disclosure

Client method: `BseClient.getDailyMtf(isoDate)` in `stock-api/src/clients/BseClient.js`.

- **Page:** `https://www.bseindia.com/markets/equity/eqreports/margin_trad` (legacy `MarginTrading.aspx` returns `404`).
- **Archives Page:** `https://www.bseindia.com/markets/equity/EQReports/GrossDel?flag=1`.
- **Method & URL (Daily CSV):** `GET https://www.bseindia.com/downloads/Margin/MarginTrading_<DDMMYYYY>.csv`
  - Example (`2026-12-14`): `.../MarginTrading_14122026.csv` (note 4-digit year `YYYY`).
- **Auth:** None; send browser `User-Agent` and `Referer: https://www.bseindia.com/`.
- **Error / Unpublished:** HTTP `404` or HTML response → returns `null`.
- **CSV Rows (headerless or variable header on BSE):**
  `<CompanyName>,<ISIN>,<QtyFinanced>,<AmtFinancedLakhs>`
  - Example: `IVALUE INFOSOLUTIONS LIMITED,INE056801025,29844,87.75`
- **Parsed Row (`BseMtfRow`):**
  - `name` (`string`, required) — Company name
  - `isin` (`string`, required) — 12-char ISIN (`INE...`)
  - `qty` (`number`, required) — Shares financed by all members
  - `amtLakhs` (`number`, required) — Amount financed (`₹ Lakhs`)
  - `amtCr` (`number`, required) — Derived `amtLakhs / 100` (`₹ Cr`)

### Related BSE Metadata / Archive APIs (documented for completeness; browser/headers required)

| Endpoint                                                                                                                                            | Purpose                                                                                                               |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `GET https://api.bseindia.com/BseIndiaAPI/api/MarginTrade_ng/w`                                                                                     | Latest filename & `TradeDate` (`{"Table":[{"filename":"MarginTrading_11122026","TradeDate":"2026-12-11T00:00:00"}]}`) |
| `GET https://api.bseindia.com/BseIndiaAPI/api/MarginTradeDisplay_ng/w?scripcd=<CODE>&flag=1&tradedt=`                                               | Latest day lookup for a single BSE scrip code                                                                         |
| `GET https://api.bseindia.com/BseIndiaAPI/api/GetMkt_Margin_Trading_ng/w?iScripCd=<CODE>&dtFromDate=DD/MM/YYYY&tradedate=DD/MM/YYYY&flag=1`         | Historical date-range table for a scrip                                                                               |
| `GET https://api.bseindia.com/BseIndiaAPI/api/GetMkt_Margin_TradingCSVDwnld_ng/w?tradedate=DD/MM/YYYY&iScripCd=<CODE>&dtFromDate=DD/MM/YYYY&flag=1` | Historical CSV download (`flag=0` with empty scrip returns all securities for `tradedate`)                            |

---

## 3. `mtf.trading` Historical Per-Stock Series

Client: `stock-api/src/clients/MtfTradingClient.js` (`mtfTrading` singleton). Third-party static JSON
archive built from NSE + BSE disclosures (attribution: `mtf.trading`, from NSE/BSE disclosures).

### `GET /compressed_data/stock_index.json`

Map keyed by `<EXCH>:<SYMBOL>` (e.g. `NSE:IVALUE`, `BSE:IVALUE`).

- **Fields per entry (`MtfTradingIndexEntry`):**
  - `symbol` (`string`, required)
  - `name` (`string`, required)
  - `exchange` (`'NSE' | 'BSE'`, required)
  - `isin` (`string`, required)
  - `record_count` (`number`, required)
  - `date_range` (`{ start: string, end: string }`, ISO dates `YYYY-MM-DD`)
  - `latest_amount` (`number`, ₹ Lakhs)
  - `chunk_number` (`number`, optional)

### `GET /compressed_data/stocks/<KEY>.json`

Where `<KEY>` is `<EXCH>:<SYMBOL>` with non-`[A-Za-z0-9_-]` replaced by `_` (e.g. `NSE_IVALUE.json`, `BSE_IVALUE.json`).
Returns `null` on HTTP `404` or `403`.

- **Response envelope:** `{ fields: string[], data: Array<Array<string|number|null>> }`
- **NSE positional `fields`:**
  `['date', 'amount_financed', 'qty_financed', 'avg_price', 'close', 'beginning_amount', 'fresh_amount']`
  - `amount_financed`: ₹ Lakhs (`number`)
  - `qty_financed`: shares (`number`)
  - `avg_price`: `number` (often `0.0` in recent files)
  - `close`: NSE close price in ₹ (`number|null`)
  - `beginning_amount`, `fresh_amount`: `number|null`
- **BSE positional `fields`:**
  `['date', 'amount_financed', 'qty_financed', 'avg_price', 'close', 'beginning_outstanding', 'end_outstanding', 'exposure_taken', 'exposure_liquidated']`
  - `amount_financed`: ₹ Lakhs (`number`)
  - `qty_financed`: shares (`number`)
  - `close`: close price in ₹ (`number|null`)
  - Trailing 4 fields: `number|null`

### `GET /compressed_data/screener_data.json`

Client method: `MtfTradingClient.getScreenerData()` in `stock-api/src/clients/MtfTradingClient.js`.
Returns the daily market-wide MTF screener snapshot (`~3.5 MB`, ~3,567 instruments).

- **Response envelope (`MtfTradingScreenerData`):**
  - `all_stocks` (`MtfTradingScreenerStock[]`, required)
  - `sudden_changes` (`MtfTradingScreenerSuddenChange[]`, required)
- **Fields per `all_stocks` entry (`MtfTradingScreenerStock`):**
  - `symbol` (`string`, required), `name` (`string`, required), `exchange` (`'NSE' | 'BSE'`, required), `isin` (`string`, required)
  - `date` (`string`, ISO `YYYY-MM-DD`, required)
  - `amount_financed`, `qty_financed`, `avg_price` (`number`, primary exchange values)
  - `mcap_lakhs`, `ffmc_lakhs`, `combined_book_lakhs` (`number`, ₹ Lakhs)
  - `leverage_pct` (`number`, combined MTF as % of Market Cap)
  - `ff_leverage_pct` (`number`, combined MTF as % of Free Float)
  - `change_30d_pct` (`number`, optional)
  - `chg` (`{ NSE?: Record<'1'|'7'|'30'|'90'|'365', number>, BSE?: Record<string, number> }`, optional % changes)
  - `dlt` (`{ NSE?: Record<'1'|'7'|'30'|'90'|'365', number>, BSE?: Record<string, number> }`, optional ₹ Lakhs deltas)
  - `adv` (`number`, optional 20D avg daily volume), `adto_lakhs` (`number`, optional 20D avg daily turnover in ₹ Lakhs)
  - `days_to_cover` (`number`, optional combined MTF book ÷ ADTO)
  - `is_etf` (`boolean`, optional)
- **Fields per `sudden_changes` entry (`MtfTradingScreenerSuddenChange`):**
  - `symbol`, `name`, `exchange` (`'NSE' | 'BSE'`), `amount_financed`, `previous_amount`, `change_percent`, `from_date`, `to_date`, `mcap_lakhs`, `combined_book_lakhs`
