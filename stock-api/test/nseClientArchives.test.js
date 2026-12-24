'use strict';

const { parseSecurityListCsv, parseFnoLotSizesCsv } = require('../src/clients/NseClient');

describe('NseClient archive CSV parsers', () => {
  test('parseSecurityListCsv parses series, numeric/No Band circuit, and quoted remarks', () => {
    const csv = [
      'Symbol,Series,Security Name,Band,Remarks',
      'RELIANCE,EQ,Reliance Industries Limited,No Band,"-"',
      'BLUECHIP,BE,BLUE CHIP INDIA LIMITED,2,"GSM STAGE - II"',
      'ACME,EQ,"ACME, CORP LTD",10,"-"',
    ].join('\n');

    const rows = parseSecurityListCsv(csv);
    expect(rows).toEqual([
      {
        symbol: 'RELIANCE',
        series: 'EQ',
        securityName: 'Reliance Industries Limited',
        band: 'No Band',
        bandPct: null,
        remarks: '-',
      },
      {
        symbol: 'BLUECHIP',
        series: 'BE',
        securityName: 'BLUE CHIP INDIA LIMITED',
        band: '2',
        bandPct: 2,
        remarks: 'GSM STAGE - II',
      },
      {
        symbol: 'ACME',
        series: 'EQ',
        securityName: 'ACME, CORP LTD',
        band: '10',
        bandPct: 10,
        remarks: '-',
      },
    ]);
  });

  test('parseFnoLotSizesCsv extracts only individual equity derivatives after section header', () => {
    const csv = [
      'UNDERLYING,SYMBOL,DEC-26,JAN-27',
      'NIFTY 50,NIFTY,65,65',
      'Derivatives on Individual Securities,Symbol,DEC-26,JAN-27',
      'RELIANCE INDUSTRIES LTD,RELIANCE,500,500',
      'TATA MOTORS LTD,TATAMOTORS,550,550',
    ].join('\n');

    const rows = parseFnoLotSizesCsv(csv);
    expect(rows).toEqual([
      { underlying: 'RELIANCE INDUSTRIES LTD', symbol: 'RELIANCE', lotSize: 500 },
      { underlying: 'TATA MOTORS LTD', symbol: 'TATAMOTORS', lotSize: 550 },
    ]);
  });
});
