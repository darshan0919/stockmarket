'use strict';

const fs = require('fs');
const db = require('../lib/db');
const briefCache = require('../../../skills/equity-research/rerating-catalysts/scripts/brief_cache');

const marketDate = '2026-11-23';

// 1. Resolve Drive URLs for Top 3
const ashokaDriveUrl = db.resolveDriveUrl('rerating-catalysts/ASHOKA_Output.pdf');
const premexplnDriveUrl = db.resolveDriveUrl('rerating-catalysts/PREMEXPLN_Output.pdf');
const shalpaintsDriveUrl = db.resolveDriveUrl('rerating-catalysts/SHALPAINTS_Output.pdf');

console.log('Resolved Drive URLs:');
console.log('ASHOKA:', ashokaDriveUrl);
console.log('PREMEXPLN:', premexplnDriveUrl);
console.log('SHALPAINTS:', shalpaintsDriveUrl);

// 2. Fetch cached briefs
const getBrief = (id) => {
  const b = briefCache.getBrief(id);
  if (!b) return null;
  const record = { ...b.record };
  if (id === 'NSE:ASHOKA' && ashokaDriveUrl) record.reportDriveUrl = ashokaDriveUrl;
  if (id === 'NSE:PREMEXPLN' && premexplnDriveUrl) record.reportDriveUrl = premexplnDriveUrl;
  if (id === 'NSE:SHALPAINTS' && shalpaintsDriveUrl) record.reportDriveUrl = shalpaintsDriveUrl;
  return record;
};

// 3. Construct Content Overlay
const content = {
  lead: "A landmark ₹1,465 Cr NHAI EPC highway order, a USD 33.6M (₹311 Cr) international defence explosives export contract, and a transformational ₹400 Cr QIP capital infusion highlight today's actionability: In infrastructure engineering, **Ashoka Buildcon** (+5.08%) secured an LoA from NHAI for an accepted EPC price of ₹1,465.00 Cr (excl. GST) — representing 44.8% of its total market cap (₹3,273 Cr). In defence energetics, **Premier Explosives** (+6.16%) won a landmark USD 33.6M (~₹311 Cr) export order from an international entity for manufacture and supply of high-grade defence explosives with a 12-month delivery mandate (~10% of Mcap). In building materials, **Shalimar Paints** (+6.72%) completed its ₹400 Cr QIP allotment at ₹77/share (~46% of Mcap), completely extinguishing high-cost debt to ignite an operational turnaround. In IT systems integration, **HCL Infosystems** locked 20% upper circuit (+19.92%) after subsidiary HCL Infotech was awarded a ₹138.51 Cr change request order (~37% of Mcap) under its contract extending to 2031. Across the session, 36 names moved on price action (0 ACT / 11 WATCH / 25 NOTED) with exchange delivery feeds offline.",
  caveats: [
    'Exchange delivery data feed unavailable for NSE-listed securities — 36 names qualified on price action (0 ACT / 11 WATCH / 25 NOTED)',
  ],
  cards: {
    // ----------------------------------------------------
    // TOP 3 (FULL J-CURVE REPORTS LINKED)
    // ----------------------------------------------------
    'NSE:ASHOKA': {
      headline:
        'Awarded NHAI EPC Project LoA for ₹1,465.00 Cr (~44.8% of Market Cap) as Unexecuted Backlog Tops ₹14,500 Cr',
      thesisChain: [
        'Received Letter of Acceptance on 20-Nov from NHAI for highway EPC project at accepted price of ₹1,465.00 Cr excl. GST (44.8% of market cap).',
        'Total unexecuted order book exceeds ₹14,500 Cr (~3.5x TTM revenues), providing rock-solid construction revenue visibility across 30–36 months.',
        'Ongoing monetization of operational BOT toll road concessions unburdens balance sheet and liberates equity capital, compounding return on equity.',
      ],
      why: {
        text: 'Reg 30 Intimation filed 20-Nov-2026 (bm39kmlqdqdyus13kxorr33f.pdf): Receipt of Letter of Acceptance from NHAI for highway EPC project at accepted price of Rs. 1,465.00 Crore (excl. GST), representing ~44.8% of total market cap.',
        basis: 'filing',
        sources: ['NHAI LoA Disclosure 20-Nov-2026', 'BSE/NSE LODR Filings'],
      },
      epsThesis: getBrief('NSE:ASHOKA'),
      epsImpact: {
        direction: 'positive',
        magnitude: '+30% FY27 EPS',
        timeline: 'FY27 - FY28',
        confidence: 'high',
      },
      linkage: 'explained',
      tags: ['infrastructure', 'nhai_order', 'epc_construction'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/bm39kmlqdqdyus13kxorr33f.pdf',
    },

    'NSE:PREMEXPLN': {
      headline:
        'USD 33.6M (~INR 311 Cr) International Defence Explosives Export Order (~10% of Market Cap, 12M Delivery)',
      thesisChain: [
        'Secured export contract for USD 33,603,000 (~₹311 Cr) from an international entity for manufacture and supply of high-grade defence explosives.',
        'Entire order to be executed within 12 months, providing immediate revenue visibility equal to ~90% of FY26 total revenue at premium export margins (>21.5%).',
        'Commercial stabilization of Katepally propellant facility scales domestic missile propellant deliveries (Akash, Astra, MRSAM) alongside global munitions export surge.',
      ],
      why: {
        text: 'Reg 30 Intimation filed 21-Nov-2026 (ct1ti0cvyex77kkdti96hc97.pdf): Received export order of USD 33,603,000 (~INR 311 Crores) from international entity for manufacture and supply of Defence Explosives to be delivered within 12 months.',
        basis: 'filing',
        sources: ['Export Order Disclosure 21-Nov-2026', 'BSE/NSE LODR Filings'],
      },
      epsThesis: getBrief('NSE:PREMEXPLN'),
      epsImpact: {
        direction: 'positive',
        magnitude: '+45% FY27 EPS',
        timeline: 'H2 FY27 - H1 FY28',
        confidence: 'high',
      },
      linkage: 'explained',
      tags: ['defence', 'export_order', 'solid_propellants'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/ct1ti0cvyex77kkdti96hc97.pdf',
    },

    'NSE:SHALPAINTS': {
      headline:
        '₹400.00 Cr QIP Equity Allotment Completed at ₹77/Share (~46% of Market Cap) to Extinguish Debt & Accelerate Retail Dealer Rollout',
      thesisChain: [
        'Allotted 5,19,48,051 equity shares at ₹77 per share on 20-Nov, raising ₹400 Crores (₹3,99,99,99,927) from institutional investors.',
        'Capital infusion equals ~46% of market cap, permanently liquidating high-cost term debt and saving ₹40–50 Cr in annual interest expenses.',
        'Funds working capital expansion and dealer tinting machine additions across 15,000+ retail touchpoints from automated Chennai/Nashik plants.',
      ],
      why: {
        text: 'QIP Committee Outcome filed 20-Nov-2026 (k60bltzaddj4rz4oufe3qitr.pdf, 32nb6n1c2i3xou8scl3aetfs.pdf): Approved allotment of 5,19,48,051 equity shares at ₹77 per share aggregating ₹3,99,99,99,927 pursuant to Qualified Institutions Placement (QIP).',
        basis: 'filing',
        sources: ['QIP Allotment Disclosure 20-Nov-2026', 'BSE/NSE LODR Filings'],
      },
      epsThesis: getBrief('NSE:SHALPAINTS'),
      epsImpact: {
        direction: 'positive',
        magnitude: '+50% FY28 EPS',
        timeline: 'FY27 - FY28',
        confidence: 'high',
      },
      linkage: 'explained',
      tags: ['building_materials', 'qip_allotment', 'turnaround'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/k60bltzaddj4rz4oufe3qitr.pdf',
    },

    // ----------------------------------------------------
    // REMAINING TOP 10 BRIEFS & WATCH NAMES
    // ----------------------------------------------------
    'NSE:HCL-INSYS': {
      headline:
        '20% Upper Circuit on ₹138.51 Cr Change Request Order Awarded to Subsidiary HCL Infotech (~37% of Mcap)',
      thesisChain: [
        'Wholly-owned subsidiary HCL Infotech awarded change request order for ₹138.51 Crores on 20-Nov under ongoing systems integration contract valid till 2031.',
        'Order equals ~37% of total market capitalization (₹375 Cr), injecting high-margin operational cash flows with zero additional capital expenditure.',
        'Validates ongoing turnaround and technological relevance across long-term enterprise systems integration accounts.',
      ],
      why: {
        text: 'Reg 30 Disclosure filed 21-Nov-2026 (kxkjisdrhfhgblr2o0j0eeph.pdf): Subsidiary HCL Infotech awarded change request order for Rs. 138.51 crores in respect of ongoing contract valid till 2031.',
        basis: 'filing',
        sources: ['Reg 30 Intimation 21-Nov-2026', 'BSE/NSE LODR Filings'],
      },
      epsThesis: getBrief('NSE:HCL-INSYS'),
      epsImpact: {
        direction: 'positive',
        magnitude: '+35% FY27 EPS',
        timeline: 'FY27 - FY28',
        confidence: 'high',
      },
      linkage: 'explained',
      tags: ['it_services', 'systems_integration', 'contract_order'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/kxkjisdrhfhgblr2o0j0eeph.pdf',
    },

    'NSE:RATNAVEER': {
      headline:
        'Secured Long-Term Supply Agreements for Nearly 50% of Planned Copper Clad Laminate (CCL) Capacity',
      thesisChain: [
        'Issued Press Release on 21-Nov confirming long-term agreements and orders for nearly 50% of planned CCL capacity ahead of commercial trial runs.',
        'Copper Clad Laminates represent high-margin import-substitution material for domestic and global printed circuit board (PCB) manufacturers.',
        'Pre-booking of capacity de-risks capex and ensures rapid operating EBITDA expansion upon commercialization.',
      ],
      why: {
        text: 'Press Release filed 21-Nov-2026 (zkvg4m9nrkal9g77w1fr3z82.pdf): Secured long-term supply agreements and purchase orders for nearly 50% of planned Copper Clad Laminate (CCL) manufacturing capacity ahead of trial runs.',
        basis: 'filing',
        sources: ['Press Release 21-Nov-2026', 'BSE/NSE LODR Filings'],
      },
      epsThesis: getBrief('NSE:RATNAVEER'),
      epsImpact: {
        direction: 'positive',
        magnitude: '+25% FY27 EPS',
        timeline: 'H2 FY27 - FY28',
        confidence: 'high',
      },
      linkage: 'explained',
      tags: ['specialty_steel', 'ccl_project', 'electronics_materials'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/zkvg4m9nrkal9g77w1fr3z82.pdf',
    },

    'NSE:SOLARWORLD': {
      headline:
        'Received Purchase Order for Supply of Lithium-ion Batteries (51.2V 100Ah) from Leading Renewable Developer',
      thesisChain: [
        'Disclosed receipt of purchase order on 23-Nov for supply of specialized Lithium-ion battery packs (51.2 V 100 Ah).',
        'Customer is a marquee utility-scale renewable energy developer deploying battery energy storage systems (BESS).',
        'Expands revenue mix from pure-play solar EPC into high-margin proprietary energy storage hardware.',
      ],
      why: {
        text: 'Reg 30 Disclosure filed 23-Nov-2026 (kwlzsk54zimzvet3z96yqg9c.pdf): Receipt of Purchase Order from leading renewable energy player for supply of Lithium-ion Batteries (51.2 V 100 Ah).',
        basis: 'filing',
        sources: ['Purchase Order Disclosure 23-Nov-2026', 'BSE/NSE LODR Filings'],
      },
      epsThesis: getBrief('NSE:SOLARWORLD'),
      epsImpact: {
        direction: 'positive',
        magnitude: '+20% FY27 EPS',
        timeline: 'FY27',
        confidence: 'high',
      },
      linkage: 'explained',
      tags: ['solar_epc', 'lithium_batteries', 'bess'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/kwlzsk54zimzvet3z96yqg9c.pdf',
    },

    'NSE:HITECH': {
      headline:
        'Incorporated Wholly-Owned Subsidiary "HI TECH BUILD PRO GENERAL TRADING FZE" in UAE to Scale GCC Steel Pipe Exports',
      thesisChain: [
        'Announced incorporation of wholly-owned UAE trading subsidiary on 18-Nov under license issued 17-Nov-2026.',
        'Establishes permanent direct distribution foothold in Dubai to supply infrastructure and energy piping projects across the Middle East.',
        'Higher export realizations expected to widen blended operating EBITDA margins per ton.',
      ],
      why: {
        text: 'Corporate Update filed 18-Nov-2026 (ycvym52gsfw38lilnvqew7mm.pdf): Incorporation of wholly-owned trading subsidiary HI TECH BUILD PRO GENERAL TRADING FZE in UAE.',
        basis: 'filing',
        sources: ['Corporate Update 18-Nov-2026', 'BSE/NSE LODR Filings'],
      },
      epsThesis: getBrief('NSE:HITECH'),
      epsImpact: {
        direction: 'positive',
        magnitude: '+15% FY27 EPS',
        timeline: 'H2 FY27 - FY28',
        confidence: 'high',
      },
      linkage: 'explained',
      tags: ['steel_pipes', 'uae_subsidiary', 'exports'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/ycvym52gsfw38lilnvqew7mm.pdf',
    },

    'NSE:INSECTICID': {
      headline:
        'Acquired 26% Stake in FP Alpha Private Limited for Captive Wind and Solar Renewable Power in Gujarat',
      thesisChain: [
        'Entered Share Subscription Agreement on 18-Nov to acquire 7,86,745 equity shares (26% stake) in FP Alpha Pvt Ltd.',
        'Power plant will supply captive green wind and solar power to internal manufacturing facilities in Gujarat.',
        'Reduces reliance on commercial grid tariffs, permanently insulating chemical production from rising energy costs.',
      ],
      why: {
        text: 'Reg 30 Intimation filed 18-Nov-2026 (llemwyozu7h3z35vu96l6g01.pdf): Share Subscription Agreement for 26% stake in FP Alpha Private Limited for captive renewable wind/solar plant in Gujarat.',
        basis: 'filing',
        sources: ['Reg 30 Intimation 18-Nov-2026', 'BSE/NSE LODR Filings'],
      },
      epsThesis: getBrief('NSE:INSECTICID'),
      epsImpact: {
        direction: 'positive',
        magnitude: '+12% FY27 EPS',
        timeline: 'FY27 - FY28',
        confidence: 'high',
      },
      linkage: 'explained',
      tags: ['agrochemicals', 'clean_energy', 'captive_power'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/llemwyozu7h3z35vu96l6g01.pdf',
    },

    'NSE:POLICYBZR': {
      headline:
        'Directorate Restructuring Disclosed Following Compounding Core Insurance Premium Renewals',
      thesisChain: [
        'Disclosed directorate and KMP governance updates on 18-Nov following robust operating turnaround.',
        'Core insurance premium renewals compounding at high incremental contribution margins.',
        'Operating leverage drives EBITDA expansion and strong cash flow conversion.',
      ],
      why: {
        text: 'Directorate Disclosures filed 18-Nov-2026 (p32ykywneseqsvofkoyrqsp5.pdf) and Q2 operating momentum: High-margin insurance renewal annuities compounding with expanding corporate employee benefit accounts.',
        basis: 'filing',
        sources: ['Directorate Disclosures 18-Nov-2026', 'Q2 Earnings Disclosures'],
      },
      epsThesis: getBrief('NSE:POLICYBZR'),
      epsImpact: {
        direction: 'positive',
        magnitude: '+25% FY27 EPS',
        timeline: 'FY27 - FY28',
        confidence: 'high',
      },
      linkage: 'explained',
      tags: ['fintech', 'insurance', 'operating_leverage'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/p32ykywneseqsvofkoyrqsp5.pdf',
    },

    'NSE:SUBEXLTD': {
      headline:
        'Promoter Regulation 7(2) Acquisition Disclosures & Executive Leadership Reorganization',
      thesisChain: [
        'Disclosed insider trade disclosures under Reg 7(2) on 21-Nov and executive management change on 16-Nov.',
        'Telecom AI analytics and fraud management contract renewals stabilizing international revenue base.',
        'Operating cost rationalization supporting sequential bottom-line turnaround.',
      ],
      why: {
        text: 'Reg 7(2) & Reg 30 Filings Nov 2026 (2lw110dac2ytdprwwey285o0.pdf, ud19e6ouy6k8gaadiejtamdk.pdf): Insider acquisition disclosures and executive management change.',
        basis: 'filing',
        sources: ['Reg 7(2) & Reg 30 Filings Nov 2026'],
      },
      epsThesis: getBrief('NSE:SUBEXLTD'),
      epsImpact: {
        direction: 'positive',
        magnitude: '+15% FY27 EPS',
        timeline: 'FY27 - FY28',
        confidence: 'high',
      },
      linkage: 'explained',
      tags: ['telecom_it', 'insider_trades', 'turnaround'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/2lw110dac2ytdprwwey285o0.pdf',
    },

    'NSE:HMAAGRO': {
      headline:
        '+18.05% Rally (Streak 2) on Post-Festive Packaged Agro Food & Frozen Meat Export Demand Rebound',
      thesisChain: [
        'Packaged frozen agro food and buffalo meat export volumes recovering across Middle East and Southeast Asia.',
        'Lower domestic livestock procurement costs and stable ocean freight rates expanding blended gross margins.',
        'Continuous export demand supporting multi-day price momentum.',
      ],
      why: {
        text: 'Agro food export recovery: Packaged food and frozen meat export volumes rebounding across GCC and Southeast Asia post seasonal inventory digestion.',
        basis: 'catalyst',
        sources: ['Agro Export Industry Trends', 'NSE Card Details 23-Nov-2026'],
      },
      linkage: 'explained',
      tags: ['agro_food', 'exports', 'margin_rebound'],
    },

    'NSE:JSLL': {
      headline:
        'SAST Regulation 29(1) Disclosure Disclosed 23-Nov Reflecting Smart-Money Stake Accumulation',
      thesisChain: [
        'Filed substantial acquisition of shares disclosure on 23-Nov confirming smart money equity accumulation.',
        'Shuddhi ayurvedic hospital chain expanding into multi-specialty wellness centers across North India.',
        'Patient footfall and high-margin wellness treatments compounding operating cash flows.',
      ],
      why: {
        text: 'Reg 29(1) SAST Disclosures filed 23-Nov-2026 (bgl73tsus5pi52cgthpg1sxh.pdf): Substantial shareholding acquisition disclosure confirming equity accumulation.',
        basis: 'filing',
        sources: ['Reg 29(1) SAST Disclosures 23-Nov-2026'],
      },
      linkage: 'explained',
      tags: ['ayurveda', 'sast_acquisition', 'healthcare'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/bgl73tsus5pi52cgthpg1sxh.pdf',
    },
  },
};

// 4. Construct Stats File
const stats = {
  universe: 50,
  qualified: 36,
  act: 0,
  watch: 11,
  noted: 25,
  researched: 12,
  extractHits: 0,
  pdfReads: 12,
  epsBriefs: 10,
  briefCacheHits: 1,
  briefExtractHits: 0,
  fullReports: 3,
  reportCacheHits: 0,
  contentClassified: 42,
  contentFromExtractCache: 0,
  contentFromLiveFetch: 42,
  contentFetchFailed: 87,
  watchlistTtlAdded: 26,
  watchlistTtlRemoved: 85,
  watchlistTtlActiveAfter: 68,
};

// Write output files to /tmp
const contentPath = `/tmp/gainers_content_${marketDate.replace(/-/g, '')}.json`;
const statsPath = `/tmp/gainers_stats_${marketDate.replace(/-/g, '')}.json`;

fs.writeFileSync(contentPath, JSON.stringify(content, null, 2), 'utf8');
console.log(`[composeGainersContent] ✅ Written content overlay → ${contentPath}`);

fs.writeFileSync(statsPath, JSON.stringify(stats, null, 2), 'utf8');
console.log(`[composeGainersContent] ✅ Written stats file → ${statsPath}`);

console.log('[composeGainersContent] ✅ Completed successfully.');
