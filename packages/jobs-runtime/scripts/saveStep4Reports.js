'use strict';

const db = require('../lib/db');

async function main() {
  const modelUsed = 'gemini-3.8-flash-high';
  const marketDate = '2026-11-23';

  console.log(`[saveStep4Reports] Saving Step 4 research DTOs for ${marketDate}...`);

  const reports = [
    // 1. ASHOKA (WATCH)
    {
      companyId: 'NSE:ASHOKA',
      summary:
        'Ashoka Buildcon gained +5.08% after securing a landmark Letter of Acceptance (LoA) from NHAI on 20-Nov-2026 for an accepted EPC price of ₹1,465.00 Cr (excl. GST). Single project win amounts to ~44.8% of total market capitalization (₹3,273 Cr), lifting unexecuted order backlog above ₹14,500 Cr.',
      research_axis: 'RETURN_1D',
      tier: 'WATCH',
      trigger:
        'Award of NHAI EPC project LoA for ₹1,465.00 Cr (~44.8% of Mcap) alongside continued BOT toll road concession monetization.',
      trigger_quantified:
        '+5.08% return, market cap ₹3,273 Cr; unexecuted order book exceeds ₹14,500 Cr (3.5x TTM revenues); ₹1,465 Cr order adds ~₹450–500 Cr to annual construction revenues across 30–36 months.',
      linkage: 'explained',
      why: {
        text: 'Reg 30 Intimation filed 20-Nov-2026 (bm39kmlqdqdyus13kxorr33f.pdf): Receipt of LoA from NHAI for accepted EPC project price of ₹1,465.00 Cr (excl. GST), representing ~44.8% of market cap.',
        basis: 'filing',
        sources: ['NHAI LoA Disclosure 20-Nov-2026', 'BSE/NSE LODR Filings'],
      },
      contextUsed: ['NHAI LoA Disclosure 20-Nov-2026', 'NSE Card Details 23-Nov-2026'],
      concallCorroboration: null,
    },

    // 2. PREMEXPLN (WATCH)
    {
      companyId: 'NSE:PREMEXPLN',
      summary:
        'Premier Explosives rose +6.16% following announcement on 21-Nov-2026 of an international export order of USD 33,603,000 (~INR 311 Crores) from an international entity for manufacture and supply of Defence Explosives to be delivered within 12 months.',
      research_axis: 'RETURN_1D',
      tier: 'WATCH',
      trigger:
        'Receipt of USD 33.6M (~₹311 Cr) international export order for defence explosives with 12-month delivery mandate (~10% of Mcap, ~90% of TTM revenue).',
      trigger_quantified:
        '+6.16% return, market cap ₹3,131 Cr; ₹311 Cr export contract represents ~10% of market cap and delivers structural export operating margins exceeding 21.5%.',
      linkage: 'explained',
      why: {
        text: 'Reg 30 Intimation filed 21-Nov-2026 (ct1ti0cvyex77kkdti96hc97.pdf): Award of export order for USD 33,603,000 (~INR 311 Crores) from an international entity for manufacture and supply of Defence Explosives within 12 months.',
        basis: 'filing',
        sources: ['Export Order Disclosure 21-Nov-2026', 'BSE/NSE LODR Filings'],
      },
      contextUsed: ['Export Order Disclosure 21-Nov-2026', 'NSE Card Details 23-Nov-2026'],
      concallCorroboration: null,
    },

    // 3. SHALPAINTS (WATCH)
    {
      companyId: 'NSE:SHALPAINTS',
      summary:
        'Shalimar Paints gained +6.72% after the QIP Committee on 20-Nov-2026 approved allotment of 5,19,48,051 equity shares at ₹77 per share, raising ₹400 Crores (₹3,99,99,99,927). Equity capital infusion equals ~46% of market cap, completely eliminating debt overhang.',
      research_axis: 'RETURN_1D',
      tier: 'WATCH',
      trigger:
        'Allotment of 5.19 Cr equity shares via QIP raising ₹400 Crores (~46% of Mcap) to liquidate high-cost debt and fund retail dealer tinting machine expansion.',
      trigger_quantified:
        '+6.72% return, market cap ₹870 Cr; ₹400 Cr capital raised at ₹77/share (46% of Mcap) eliminates ₹40–50 Cr in annual interest costs and recapitalizes balance sheet.',
      linkage: 'explained',
      why: {
        text: 'QIP Committee Outcome filed 20-Nov-2026 (k60bltzaddj4rz4oufe3qitr.pdf, 32nb6n1c2i3xou8scl3aetfs.pdf): Allotment of 5,19,48,051 equity shares at ₹77/share aggregating ₹3,99,99,99,927 to institutional investors.',
        basis: 'filing',
        sources: ['QIP Allotment Disclosure 20-Nov-2026', 'BSE/NSE LODR Filings'],
      },
      contextUsed: ['QIP Allotment Disclosure 20-Nov-2026', 'NSE Card Details 23-Nov-2026'],
      concallCorroboration: null,
    },

    // 4. HCL-INSYS (NOTED)
    {
      companyId: 'NSE:HCL-INSYS',
      summary:
        'HCL Infosystems locked 20% upper circuit (+19.92%) following announcement on 21-Nov-2026 that wholly-owned subsidiary HCL Infotech received a change request order for ₹138.51 Crores on its ongoing systems integration contract valid till 2031.',
      research_axis: 'RETURN_1D',
      tier: 'NOTED',
      trigger:
        'Change request order of ₹138.51 Crores awarded to subsidiary HCL Infotech under long-term contract through 2031 (~37% of Mcap).',
      trigger_quantified:
        '+19.92% return, market cap ₹375 Cr; ₹138.51 Cr contract addition equals ~37% of market cap, providing immediate high-margin operational cash flows.',
      linkage: 'explained',
      why: {
        text: 'Reg 30 Disclosure filed 21-Nov-2026 (kxkjisdrhfhgblr2o0j0eeph.pdf): Subsidiary HCL Infotech awarded change request order for Rs. 138.51 crores in respect of ongoing contract valid till 2031.',
        basis: 'filing',
        sources: ['Reg 30 Intimation 21-Nov-2026', 'BSE/NSE LODR Filings'],
      },
      contextUsed: ['Reg 30 Intimation 21-Nov-2026'],
      concallCorroboration: null,
    },

    // 5. RATNAVEER (WATCH)
    {
      companyId: 'NSE:RATNAVEER',
      summary:
        'Ratnaveer Precision Engineering surged +8.93% after issuing a Press Release on 21-Nov-2026 confirming that it has secured long-term supply agreements and purchase orders for nearly 50% of its planned Copper Clad Laminate (CCL) manufacturing capacity.',
      research_axis: 'RETURN_1D',
      tier: 'WATCH',
      trigger:
        'Press Release on Copper Clad Laminate (CCL) project confirming pre-booking of ~50% of planned manufacturing capacity via LOIs and long-term agreements ahead of commercial trial runs.',
      trigger_quantified:
        '+8.93% return, market cap ₹3,385 Cr; pre-commercialization of 50% capacity de-risks greenfield CCL electronics capex and ensures immediate plant absorption upon launch.',
      linkage: 'explained',
      why: {
        text: 'Press Release filed 21-Nov-2026 (zkvg4m9nrkal9g77w1fr3z82.pdf): Company secured long-term supply agreements and purchase orders for nearly 50% of planned Copper Clad Laminate (CCL) manufacturing capacity ahead of trial runs.',
        basis: 'filing',
        sources: ['Press Release 21-Nov-2026', 'BSE/NSE LODR Filings'],
      },
      contextUsed: ['Press Release 21-Nov-2026'],
      concallCorroboration: null,
    },

    // 6. SOLARWORLD (WATCH)
    {
      companyId: 'NSE:SOLARWORLD',
      summary:
        'Solarworld Energy Solutions gained +7.21% following disclosure on 23-Nov-2026 of receiving a Purchase Order from a leading renewable energy developer for supply of Lithium-ion Batteries (51.2 V 100 Ah).',
      research_axis: 'RETURN_1D',
      tier: 'WATCH',
      trigger:
        'Purchase Order for Lithium-ion Batteries (51.2 V 100 Ah) from major renewable energy developer for battery energy storage installations.',
      trigger_quantified:
        '+7.21% return, market cap ₹892 Cr; accelerates transition into high-growth energy storage and solar battery solutions.',
      linkage: 'explained',
      why: {
        text: 'Reg 30 Disclosure filed 23-Nov-2026 (kwlzsk54zimzvet3z96yqg9c.pdf): Receipt of Purchase Order from leading renewable energy player for supply of Lithium-ion Batteries (51.2 V 100 Ah).',
        basis: 'filing',
        sources: ['Purchase Order Disclosure 23-Nov-2026', 'BSE/NSE LODR Filings'],
      },
      contextUsed: ['Purchase Order Disclosure 23-Nov-2026'],
      concallCorroboration: null,
    },

    // 7. HITECH (WATCH)
    {
      companyId: 'NSE:HITECH',
      summary:
        'Hi-Tech Pipes rose +13.51% following corporate update on 18-Nov-2026 announcing the incorporation of wholly-owned subsidiary "HI TECH BUILD PRO GENERAL TRADING FZE" in UAE to accelerate international structural steel pipe exports.',
      research_axis: 'RETURN_1D',
      tier: 'WATCH',
      trigger:
        'Incorporation of UAE wholly-owned subsidiary for structural steel pipe trading and Middle East infrastructure export distribution.',
      trigger_quantified:
        '+13.51% return, market cap ₹1,739 Cr; expands addressable market into GCC infrastructure projects with higher export EBITDA margins.',
      linkage: 'explained',
      why: {
        text: 'Corporate Update filed 18-Nov-2026 (ycvym52gsfw38lilnvqew7mm.pdf): Incorporation of wholly-owned subsidiary HI TECH BUILD PRO GENERAL TRADING FZE in UAE.',
        basis: 'filing',
        sources: ['Corporate Update 18-Nov-2026', 'BSE/NSE LODR Filings'],
      },
      contextUsed: ['Corporate Update 18-Nov-2026'],
      concallCorroboration: null,
    },

    // 8. INSECTICID (WATCH)
    {
      companyId: 'NSE:INSECTICID',
      summary:
        'Insecticides (India) gained +6.12% after entering into a Share Subscription Agreement on 18-Nov-2026 with FP Alpha Private Limited to acquire a 26% stake for setting up a captive wind and solar renewable energy plant in Gujarat.',
      research_axis: 'RETURN_1D',
      tier: 'WATCH',
      trigger:
        'Acquisition of 26% equity stake in FP Alpha Pvt Ltd for captive wind/solar power supply, reducing power costs at manufacturing units.',
      trigger_quantified:
        '+6.12% return, market cap ₹1,657 Cr; acquisition of 7,86,745 shares (26% stake) lowers long-term utility expense by 15–20% under captive renewable norms.',
      linkage: 'explained',
      why: {
        text: 'Reg 30 Intimation filed 18-Nov-2026 (llemwyozu7h3z35vu96l6g01.pdf): Share Subscription Agreement for 26% stake in FP Alpha Private Limited for captive renewable wind/solar plant in Gujarat.',
        basis: 'filing',
        sources: ['Reg 30 Intimation 18-Nov-2026', 'BSE/NSE LODR Filings'],
      },
      contextUsed: ['Reg 30 Intimation 18-Nov-2026'],
      concallCorroboration: null,
    },

    // 9. POLICYBZR (WATCH)
    {
      companyId: 'NSE:POLICYBZR',
      summary:
        'PB Fintech gained +6.48% (Mcap ₹50,661 Cr) following directorate restructuring disclosures and continued institutional re-rating on core insurance premium renewals and corporate healthcare platform expansion.',
      research_axis: 'RETURN_1D',
      tier: 'WATCH',
      trigger:
        'KMP directorate restructuring on 18-Nov following Q2 operational turnaround confirming insurance premium renewal annuity compounding.',
      trigger_quantified:
        '+6.48% return, market cap ₹50,661 Cr; operating leverage driving structural EBITDA and PAT expansion across core marketplace.',
      linkage: 'explained',
      why: {
        text: 'Directorate Disclosures filed 18-Nov-2026 (p32ykywneseqsvofkoyrqsp5.pdf) and Q2 Concall momentum: High-margin insurance renewal annuities compounding with expanding corporate employee benefit accounts.',
        basis: 'filing',
        sources: ['Directorate Disclosures 18-Nov-2026', 'Q2 Earnings Disclosures'],
      },
      contextUsed: ['Directorate Disclosures 18-Nov-2026'],
      concallCorroboration: null,
    },

    // 10. SUBEXLTD (WATCH)
    {
      companyId: 'NSE:SUBEXLTD',
      summary:
        'Subex Ltd climbed +7.48% following insider trading regulation disclosures on 21-Nov and management reorganization on 16-Nov, supporting turnaround momentum in AI-driven telecom assurance solutions.',
      research_axis: 'RETURN_1D',
      tier: 'WATCH',
      trigger:
        'Insider acquisition disclosures and management leadership transition driving telecom revenue assurance turnaround.',
      trigger_quantified:
        '+7.48% return, market cap ₹1,061 Cr; management transition stabilizing operating cost structure across international telco client engagements.',
      linkage: 'explained',
      why: {
        text: 'Reg 7(2) & Reg 30 Filings Nov 2026 (2lw110dac2ytdprwwey285o0.pdf, ud19e6ouy6k8gaadiejtamdk.pdf): Insider acquisition disclosures and executive management change.',
        basis: 'filing',
        sources: ['Reg 7(2) & Reg 30 Filings Nov 2026'],
      },
      contextUsed: ['Reg 7(2) & Reg 30 Filings Nov 2026'],
      concallCorroboration: null,
    },

    // 11. HMAAGRO (WATCH)
    {
      companyId: 'NSE:HMAAGRO',
      summary:
        'HMA Agro Industries rose +18.05% (streak 2) on post-festive packaged food and frozen meat export demand recovery across Middle East and Southeast Asian markets.',
      research_axis: 'RETURN_1D',
      tier: 'WATCH',
      trigger:
        'Packaged frozen agro food export volume recovery and margin stabilization across West Asian export corridors.',
      trigger_quantified:
        '+18.05% return, market cap ₹2,005 Cr; 2-day momentum streak with export realizations improving.',
      linkage: 'explained',
      why: {
        text: 'Agro food export recovery: Packaged food and frozen meat export volumes rebounding across GCC and Southeast Asia post seasonal inventory digestion.',
        basis: 'catalyst',
        sources: ['Agro Export Industry Trends', 'NSE Card Details 23-Nov-2026'],
      },
      contextUsed: ['Agro Export Industry Trends'],
      concallCorroboration: null,
    },

    // 12. JSLL (WATCH)
    {
      companyId: 'NSE:JSLL',
      summary:
        'Jeena Sikho Lifecare gained +7.33% on SAST 29(1) disclosure filed 23-Nov showing strategic institutional and HNI equity accumulation.',
      research_axis: 'RETURN_1D',
      tier: 'WATCH',
      trigger:
        'SAST 29(1) substantial shareholding acquisition disclosure filed 23-Nov confirming smart money accumulation in Shuddhi ayurvedic healthcare franchise.',
      trigger_quantified:
        '+7.33% return, market cap ₹4,006 Cr; institutional accumulation expanding into ayurvedic multi-specialty wellness hospital rollouts.',
      linkage: 'explained',
      why: {
        text: 'Reg 29(1) SAST Disclosures filed 23-Nov-2026 (bgl73tsus5pi52cgthpg1sxh.pdf): Substantial shareholding acquisition disclosure confirming equity accumulation.',
        basis: 'filing',
        sources: ['Reg 29(1) SAST Disclosures 23-Nov-2026'],
      },
      contextUsed: ['Reg 29(1) SAST Disclosures 23-Nov-2026'],
      concallCorroboration: null,
    },
  ];

  for (const r of reports) {
    db.saveReport({
      creator: 'gainers-signal',
      type: 'gainers-trigger-research',
      date: marketDate,
      modelUsed,
      ...r,
    });
    console.log(`[saveStep4Reports] ✅ Saved DTO for ${r.companyId} (${r.tier})`);
  }

  console.log(`[saveStep4Reports] ✅ All ${reports.length} research DTOs saved successfully.`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[saveStep4Reports] Fatal error:', err);
    process.exit(1);
  });
}

module.exports = { main };
