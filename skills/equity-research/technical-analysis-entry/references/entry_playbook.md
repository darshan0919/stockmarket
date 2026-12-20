# Technical Analysis Entry Playbook (v1.2 — Verified Local Corpus + Stockbee Blogspot & YT)

Every rule below is traced to its verified local source. Parameters not explicitly quoted in the corpus are marked `ASSUMPTION` and queued for empirical calibration via `yarn backtest:run`.

---

## Gate 0 — Market Regime & Situational Awareness

- **Chartitude (`x:thechartist26`):** Without follow-through in watchlist breakouts, stay on the sidelines; do not chase. When the market lacks liquidity, TA breaks down.
- **Stockbee (`PradeepBonde`, Blogspot `2026-07-24` _Trade with Situational Awareness_):** Apply SA daily as a decision tree:
  1. Are swing breakouts working? If **yes** → press aggressively as early as possible and manage risk.
  2. If **no** → are breakdowns likely to work?
  3. If **no** → shift focus to **SIPS, reversals, and select EP9** instead of forcing standard breakouts.
- **Stockbee Market Monitor (Breadth) & Controlled Risk Taking (`CRT`):** Track the number of stocks making big moves across timeframes — `4%` daily bullish/bearish breakouts, `65-day` bull/bear ratio, stocks up `25%+` in a month/quarter, and `50%+` in a month (levels > 10 indicate healthy individual-stock momentum) _(Blogspot `2007/01`, `2007/02`, `2016/01`)_.
  - **Primary Bearish Signal (`CRT`):** When `stocks down 25% in a quarter > stocks up 25% in a quarter`, high drawdown risk dominates — tighten stops, avoid forcing longs, or restrict to nimble 3–5 day counter-trend swings _(YT `ax6tWNP9NBI`, 2022-06-29)_.
  - **20% Study (5-day extreme breadth):** Track stocks **up ≥ 20%** vs **down ≥ 20%** in the last 5 days (min vol 100k) to surface leading themes and spot exhausted-selling bounce zones _(YT `DRySepj0WwM`, 2025-08-22)_.
  - **3-to-5 Day Breakout Question:** Every morning ask _"Are breakouts likely to work for the next 3–5 days?"_ — aggressive longs only when yes; in choppy regimes where neither longs nor shorts work, avoid death-by-a-thousand-cuts _(YT `nSjFOe44L1o`, 2025-08-16)_.
- **SOIC L4 (`259901`):** Breadth and market temperature govern position aggression.
- **Mapping:** `M4-deep-correction` → `RED` (stand aside) · `M2/M3` → `YELLOW` (half size / pilot only) · else `GREEN`.

## Gate 1 — Macroscopic Selection & Trend

- **Liquidity:** Market cap ≥ ₹500 Cr, 20D/30D avg turnover ≥ ₹7 Cr, no circuit limits _(Chartitude `Perfect_entry_points.txt`, `te_7038fb91`)_.
- **Trend:** Close > EMA 200D (40W EMA rising), within **15–20%** of 52-week high (minimal overhead supply), **40–50%+** above 52-week low _(Chartitude `Perfect_entry_points.txt`)_.
- **Significant-move universe:** Stocks that have made a **100%+ move in a year** and remain within **25%** of their high during the move _(Stockbee Blogspot `2007/02`)_.
- **Relative Strength:** RS ≥ 90 (or RS line > Nifty 500) _(Chartitude `te_8233ada5`, SOIC L4)_.
- **Momentum:** RSI > 50, ADX > 20 _(SOIC L4 `2142261`)_.
- **Base Count / Trend Age:** Prefer young trends and initial bases (**1st–2nd base**, at most **3rd setup** since the rally started); avoid extended trends where breakout failure rates rise _(Chartitude `Perfect_entry_points.txt`; Stockbee Blogspot `2015/02`, `2017/07`)_.

## Gate 2 — Base Quality & Contraction

- **Base length & depth:** ~40 sessions, depth ≤ 20%, clear horizontal resistance line _(Chartitude `Perfect_entry_points.txt`, `technicalSetups.js`)_.
- **Right side:** Single-digit price contraction (≤ 7%) + **Volume Dry-Up (`VDU`)** (`vduRatio ≤ 0.75`, `ASSUMPTION`).
- **Stockbee pre-breakout quality checklist** _(Blogspot `2016/07`, `2017/07`)_:
  - **Linearity** in the prior uptrend leg before consolidation (few erratic wide-range bars or breakdowns).
  - **Orderly, shallow** pullback or sideways consolidation with **lower, orderly volume**.
  - Day before breakout should be a **narrow-range or negative bar**.
  - Stock should **not be up 3 days in a row** heading into the breakout.
- **Institutional footprint:** Prior wide-range up-bars closing near highs + prior volume spikes.

## Gate 3 — Entry Tactics (`E1–E6`)

1. **`E1` — Standard / Pivot Breakout** _(Chartitude + `technicalSetups.js`)_: Tight base ≤ 7%, ≥ 4 touches, strong volume close above pivot.
2. **`E2` — Pullback** _(Chartitude `Alternative_Entry_Points.txt`, SureshKBN)_: Retrace 2–15% after breakout to 21 EMA / breakout zone without hitting stop levels; wait for close confirmation.
3. **`E3` — Price / MA Shakeout (Undercut & Reclaim)** _(Chartitude `Alternative_Entry_Points.txt`)_: Breaches key support or 21/50 EMA intraday (clearing stops) and closes back above with strength (`closePos ≥ 0.55`, `ASSUMPTION`).
4. **`E4` — Momentum Burst / Episodic Pivot (EP)** _(Stockbee YT/X + Blogspot `2007/07`, `2016/07`, `2017/07`)_:
   - **Momentum Burst (`4% b/o`):** `c/c1 >= 1.04`, `v > v1`, `v > 100k` (US baseline; NSE calibrated via `≥ 2× 20D avg vol`, `ASSUMPTION`), range expansion closing near the high off an orderly narrow-range base. Targets a **3–5 day impulse move (8–40%)**.
   - **Episodic Pivot (EP) catalyst filter:** Require a genuine catalyst — **earnings acceleration, sales acceleration, new contracts/orders, new product launch, sector runaway move, regulatory/drug approval or tie-up, raised guidance, or major insider buying**. Low-quality/one-day noise (media mentions alone) should be skipped. Prioritize early/intraday reaction when velocity is highest.
   - **Delayed Reaction EP (modern variation):** Because algos/after-hours gaps often price in Day-1 earnings news, many valid EPs pause sideways or pull back for days/weeks/months before breaking out again. Prioritize the **1st EP** (highest edge) over 2nd/3rd EPs _(YT `uW95Cj44cLk`, 2024-05-16)_.
5. **`E5` — Gap-Up / Gap-Fill** _(Chartitude `3913117`, Tweets TOC pp. 186–216)_: Breakaway gap holding above gap midpoint, or controlled fill to support with strong reversal close.
6. **`E6` — Pilot / Anticipation Entry (incl. Momentum Pause)** _(Chartitude Tweets TOC pp. 250–266; Stockbee Blogspot `2015/02`, YT `pZtBqEQd_Z0` 2023-06-07, `8H0z6HAKWi4` 2025-08-15)_:
   - Series of **narrow-range, low-volatility bars over 5–10 sessions** inside an established trend (or a **2–5 day tight Momentum Pause** immediately after a catalyst-led first leg, targeting a 20–30% 2nd/3rd leg).
   - **Match hold time to base length:** Short coils (`3–12 days`) → swing holds (`3–5 days` for `8–20%`); large bases (`3–6 months`) → position holds (weeks/months).
   - Enter early before the breakout (or just above prior day's high) risking **`< 2%`** at coil low; track only **3–5 quality candidates** daily (1st/2nd setup only).

## Gate 4 — Risk Management, Sizing, Exits & No-Chase Rule

- **Hard SL cap:** **5–7% maximum** from entry _(Chartitude `Perfect_entry_points.txt`)_. For **Stockbee Momentum Bursts (`E4`) / Anticipation (`E6`)**, place SL at **low of entry day** (or half the day's range) and aim to keep it **`< 4%` (ideally `< 2%`)** _(Blogspot `2017/07`, `2018/07`)_.
- **Per-trade risk:** **≤ 1% of portfolio equity** → allows 10–20% sizing only when SL is 5–7% tight.
- **No chasing:** If extended (`> 10%` above 21 EMA or `> 18%` above 50 EMA, `ASSUMPTION`), set alerts at support/MAs and wait _(SureshKBN)_.
- **Momentum Burst swing exit rules** _(Stockbee Blogspot `2018/07`, `2019/07`)_:
  - **Time stop:** Exit on **Day 3** (or Day 5 for higher-priced `$ b/o` equivalents) if no follow-through occurs.
  - **Strength trim:** Exit **≥ 50%** on Day 3–5 at close (`80%` of MB trades are 3-day holds). If up **≥ 8%** same day or next day, exit 50% and tighten trailing stop immediately.
  - **Gap-up rule:** If it gaps up **≥ 20%** next day or Day 3, exit at pre-market / open.
  - **After Day 3:** Trail stop daily to the **low of each day**.
- **Pyramiding (position trades):** Do not raise stops prematurely before a fresh high; add only on confirmed follow-through _(Chartitude `Alternative_Entry_Points.txt`)_.

---

## Corpus Coverage & Pending Additions

- **Integrated:** Chartitude Learnyst (20/20 PDFs + Tweets Compilation), SOIC L4 (31/31 TA lessons), SureshKBN, Stockbee Blogspot (`5,156/5,156` posts, `2005–2026`), Stockbee YouTube (`421/439` transcripts mined for EP/MB/ANTS/SA/CRT).
- **Pending:**
  - **Mark Minervini (`@markminervini`):** VCP contraction counts, cheat/low-cheat entries, Trend Template refinements once X download finishes.
  - **Pradeep Bonde (`@PradeepBonde`):** Remaining 1,029 photo-chart descriptions + empty X Article (`2080602780515913893`) once Gemini quota resets / Chrome reconnects.
  - **Empirical Calibration:** Replace `ASSUMPTION` thresholds with out-of-sample NSE/BSE results from `yarn backtest:run`.
