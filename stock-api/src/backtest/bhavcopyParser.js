'use strict';

/**
 * Pure parser for NSE & BSE daily equity Bhavcopy CSV archives across all historical formats:
 *   - NSE UDiFF (`>= 2024-07-08`)
 *   - NSE Legacy (`1994 – 2024-07-05`)
 *   - BSE UDiFF (`>= 2024-07-08`)
 *   - BSE ISIN (`2018 – 2024-07-05`)
 *   - BSE Legacy (`2006 – 2017`)
 *
 * Filters strictly to cash-equity series (excluding G-Secs, T-Bills, SGBs, NCDs, ETFs, REITs/InvITs).
 */

const NSE_EQUITY_SERIES = new Set(['EQ', 'BE', 'BZ', 'SM', 'ST', 'SZ', 'BL', 'BT']);
const BSE_EQUITY_SERIES = new Set(['A', 'B', 'X', 'XT', 'T', 'M', 'MT', 'Z', 'P', 'ZP', 'MS']);
const BSE_EXCLUDED_GROUPS = new Set(['F', 'G', 'IF', 'E', 'FC', 'FI', 'IG']);

/** Fast CSV row splitter with RFC-4180 quote fallback only when quotes exist. */
function splitCsvLine(line) {
  if (!line.includes('"')) return line.split(',');
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

/** Map column names to indices from header line. */
function headerMap(headerLine) {
  const cols = splitCsvLine(headerLine).map((c) => c.trim());
  const idx = Object.create(null);
  for (let i = 0; i < cols.length; i++) idx[cols[i]] = i;
  return idx;
}

/**
 * Parse an NSE daily Bhavcopy CSV (UDiFF or Legacy) into equity candle rows.
 *
 * @param {string} csvText
 * @param {string} isoDate - 'YYYY-MM-DD'
 * @param {'udiff'|'legacy'} format
 * @returns {Array<{ symbol: string, isin: string|null, series: string, date: string, open: number, high: number, low: number, close: number, volume: number }>}
 */
function parseNseBhavcopyCsv(csvText, isoDate, format) {
  if (!csvText) return [];
  const lines = csvText.split(/\r?\n/);
  if (lines.length < 2) return [];
  const col = headerMap(lines[0]);
  const out = [];

  if (format === 'udiff') {
    const iTp = col.FinInstrmTp;
    const iSym = col.TckrSymb;
    const iSrs = col.SctySrs;
    const iIsin = col.ISIN;
    const iO = col.OpnPric;
    const iH = col.HghPric;
    const iL = col.LwPric;
    const iC = col.ClsPric;
    const iV = col.TtlTradgVol;

    for (let r = 1; r < lines.length; r++) {
      const line = lines[r];
      if (!line) continue;
      const f = splitCsvLine(line);
      if (iTp != null && f[iTp] !== 'STK') continue;
      const series = String(f[iSrs] || '')
        .trim()
        .toUpperCase();
      if (!NSE_EQUITY_SERIES.has(series)) continue;
      const symbol = String(f[iSym] || '')
        .trim()
        .toUpperCase();
      if (!symbol) continue;
      const o = Number(f[iO]);
      const h = Number(f[iH]);
      const l = Number(f[iL]);
      const c = Number(f[iC]);
      const v = Number(f[iV]);
      if (!(o > 0) || !(h > 0) || !(l > 0) || !(c > 0) || !Number.isFinite(v) || v < 0) continue;
      const isin =
        iIsin != null
          ? String(f[iIsin] || '')
              .trim()
              .toUpperCase() || null
          : null;
      out.push({
        symbol,
        isin,
        series,
        date: isoDate,
        open: o,
        high: h,
        low: l,
        close: c,
        volume: v,
      });
    }
    return out;
  }

  // Legacy NSE format: SYMBOL,SERIES,OPEN,HIGH,LOW,CLOSE,LAST,PREVCLOSE,TOTTRDQTY,TOTTRDVAL,TIMESTAMP,[TOTALTRADES],[ISIN]
  const iSym = col.SYMBOL ?? 0;
  const iSrs = col.SERIES ?? 1;
  const iO = col.OPEN ?? 2;
  const iH = col.HIGH ?? 3;
  const iL = col.LOW ?? 4;
  const iC = col.CLOSE ?? 5;
  const iV = col.TOTTRDQTY ?? 8;
  const iIsin = col.ISIN;

  for (let r = 1; r < lines.length; r++) {
    const line = lines[r];
    if (!line) continue;
    const f = splitCsvLine(line);
    const series = String(f[iSrs] || '')
      .trim()
      .toUpperCase();
    if (!NSE_EQUITY_SERIES.has(series)) continue;
    const symbol = String(f[iSym] || '')
      .trim()
      .toUpperCase();
    if (!symbol) continue;
    const o = Number(f[iO]);
    const h = Number(f[iH]);
    const l = Number(f[iL]);
    const c = Number(f[iC]);
    const v = Number(f[iV]);
    if (!(o > 0) || !(h > 0) || !(l > 0) || !(c > 0) || !Number.isFinite(v) || v < 0) continue;
    const isin =
      iIsin != null
        ? String(f[iIsin] || '')
            .trim()
            .toUpperCase() || null
        : null;
    out.push({
      symbol,
      isin,
      series,
      date: isoDate,
      open: o,
      high: h,
      low: l,
      close: c,
      volume: v,
    });
  }
  return out;
}

/**
 * Parse a BSE daily Bhavcopy CSV (UDiFF, ISIN, or Legacy) into equity candle rows.
 *
 * @param {string} csvText
 * @param {string} isoDate - 'YYYY-MM-DD'
 * @param {'udiff'|'isin'|'legacy'} format
 * @returns {Array<{ scripCode: string, symbol: string|null, name: string|null, isin: string|null, series: string, date: string, open: number, high: number, low: number, close: number, volume: number }>}
 */
function parseBseBhavcopyCsv(csvText, isoDate, format) {
  if (!csvText) return [];
  const lines = csvText.split(/\r?\n/);
  if (lines.length < 2) return [];
  const col = headerMap(lines[0]);
  const out = [];

  if (format === 'udiff') {
    const iTp = col.FinInstrmTp;
    const iCode = col.FinInstrmId;
    const iSym = col.TckrSymb;
    const iNm = col.FinInstrmNm;
    const iSrs = col.SctySrs;
    const iIsin = col.ISIN;
    const iO = col.OpnPric;
    const iH = col.HghPric;
    const iL = col.LwPric;
    const iC = col.ClsPric;
    const iV = col.TtlTradgVol;

    for (let r = 1; r < lines.length; r++) {
      const line = lines[r];
      if (!line) continue;
      const f = splitCsvLine(line);
      if (iTp != null && f[iTp] !== 'STK') continue;
      const series = String(f[iSrs] || '')
        .trim()
        .toUpperCase();
      if (!BSE_EQUITY_SERIES.has(series)) continue;
      const scripCode = String(f[iCode] || '').trim();
      if (!scripCode) continue;
      const o = Number(f[iO]);
      const h = Number(f[iH]);
      const l = Number(f[iL]);
      const c = Number(f[iC]);
      const v = Number(f[iV]);
      if (!(o > 0) || !(h > 0) || !(l > 0) || !(c > 0) || !Number.isFinite(v) || v < 0) continue;
      const symbol =
        iSym != null
          ? String(f[iSym] || '')
              .trim()
              .toUpperCase() || null
          : null;
      const name = iNm != null ? String(f[iNm] || '').trim() || null : null;
      const isin =
        iIsin != null
          ? String(f[iIsin] || '')
              .trim()
              .toUpperCase() || null
          : null;
      out.push({
        scripCode,
        symbol,
        name,
        isin,
        series,
        date: isoDate,
        open: o,
        high: h,
        low: l,
        close: c,
        volume: v,
      });
    }
    return out;
  }

  // Legacy & ISIN BSE format: SC_CODE,SC_NAME,SC_GROUP,SC_TYPE,OPEN,HIGH,LOW,CLOSE,LAST,PREVCLOSE,NO_TRADES,NO_OF_SHRS,NET_TURNOV,TDCLOINDI[,ISIN_CODE,TRADING_DATE]
  const iCode = col.SC_CODE ?? 0;
  const iName = col.SC_NAME ?? 1;
  const iGrp = col.SC_GROUP ?? 2;
  const iType = col.SC_TYPE ?? 3;
  const iO = col.OPEN ?? 4;
  const iH = col.HIGH ?? 5;
  const iL = col.LOW ?? 6;
  const iC = col.CLOSE ?? 7;
  const iV = col.NO_OF_SHRS ?? 11;
  const iIsin = col.ISIN_CODE;

  for (let r = 1; r < lines.length; r++) {
    const line = lines[r];
    if (!line) continue;
    const f = splitCsvLine(line);
    const scType = String(f[iType] || '')
      .trim()
      .toUpperCase();
    if (scType !== 'Q') continue;
    const grp = String(f[iGrp] || '')
      .trim()
      .toUpperCase();
    if (BSE_EXCLUDED_GROUPS.has(grp)) continue;
    const scripCode = String(f[iCode] || '').trim();
    if (!scripCode) continue;
    const o = Number(f[iO]);
    const h = Number(f[iH]);
    const l = Number(f[iL]);
    const c = Number(f[iC]);
    const v = Number(f[iV]);
    if (!(o > 0) || !(h > 0) || !(l > 0) || !(c > 0) || !Number.isFinite(v) || v < 0) continue;
    const name = String(f[iName] || '').trim() || null;
    const isin =
      iIsin != null
        ? String(f[iIsin] || '')
            .trim()
            .toUpperCase() || null
        : null;
    out.push({
      scripCode,
      symbol: null,
      name,
      isin,
      series: grp,
      date: isoDate,
      open: o,
      high: h,
      low: l,
      close: c,
      volume: v,
    });
  }
  return out;
}

module.exports = {
  NSE_EQUITY_SERIES,
  BSE_EQUITY_SERIES,
  BSE_EXCLUDED_GROUPS,
  splitCsvLine,
  parseNseBhavcopyCsv,
  parseBseBhavcopyCsv,
};
