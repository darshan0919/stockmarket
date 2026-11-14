'use strict';

const db = require('../lib/db');

async function main() {
  const modelUsed = 'gemini-2.5-pro';
  const marketDate = '2026-11-05';

  const researchTargets = [
    {
      companyId: 'BSE:GOELCONS',
      ticker: 'BSE:GOELCONS',
      research_axis: 'delivery_pct',
      tier: 'ACT',
      summary:
        'Order book doubled to ₹2,375 Cr (3.6x FY26 revenue) with ₹1,480+ Cr order wins in H1 FY27 (~₹1,000+ Cr received in Oct-2026). Pivoting from civil construction to integrated EPC player (two integrated EPC cement contracts from Adani Group), increasing project sizes 3-4x from ₹100 Cr to ₹300-400 Cr. H1 FY27 revenue grew +45% YoY to ₹356 Cr with PAT up +55% to ₹26 Cr and net cash of ₹172 Cr.',
      trigger:
        'Order book doubled to ₹2,375 Cr, entry into Steel (JSW, Lloyds) & Logistics (Adani), and transition to high-value Integrated EPC player',
      trigger_quantified:
        'Order book ₹2,375 Cr (3.6x FY26 rev); H1 PAT +55% to ₹26 Cr; Net cash ₹172 Cr',
      linkage: 'explained',
      why: {
        text: 'H1 FY27 disclosures filed 04-Nov: Order book doubled to ~₹2,375 Cr (3.6x FY26 rev) with ₹1,480+ Cr new orders, pivoting from civil contracting to integrated EPC player with Adani Group Cement contracts (project sizes 3-4x larger at ₹300–400 Cr). H1 PAT jumped +55% to ₹26 Cr.',
        basis: 'filing',
        sources: ['Press Release for Half Year Ended September 30, 2026 (04-Nov-2026)'],
      },
      contextUsed: ['h7un0g56l0663k8s0zcxc24h.pdf'],
    },
    {
      companyId: 'BSE:AERPACE',
      ticker: 'BSE:AERPACE',
      research_axis: 'delivery_pct',
      tier: 'WATCH',
      summary:
        'Clean energy, drone infrastructure, and transportation systems engineering firm seeing strong institutional accumulation with 71.54% delivery on ₹6.10 Cr turnover (+8.64% return).',
      trigger: 'Execution momentum in drone logistics and infrastructure solutions',
      trigger_quantified: 'Delivery % at 71.54% on ₹6.10 Cr traded',
      linkage: 'explained',
      why: {
        text: 'High-conviction delivery accumulation (71.54%) into renewable and aerial technology infrastructure execution.',
        basis: 'catalyst',
        sources: ['BSE Disclosures', 'Market Action 05-Nov-2026'],
      },
      contextUsed: [],
    },
    {
      companyId: 'NSE:AEROPLANE',
      ticker: 'NSE:AEROPLANE',
      research_axis: 'delivery_pct',
      tier: 'WATCH',
      summary:
        'Basmati rice exporter reported Q2 FY27 revenue of ₹693.9 Cr with H1 FY27 revenue surging +33% YoY to ₹1,357.7 Cr. Benefiting from the removal of Minimum Export Price (MEP) and robust festive and Middle East export volumes, validated by 62.23% delivery on ₹32.89 Cr buying (+8.95% return).',
      trigger:
        'Strong Q2 financial results and structural tailwinds from Basmati rice MEP abolition',
      trigger_quantified: 'H1 FY27 revenue ₹1,357.7 Cr (+33% YoY); 62.23% delivery on ₹32.89 Cr',
      linkage: 'explained',
      why: {
        text: 'Q2 FY27 financial results: Revenue expanded to ₹693.9 Cr, taking H1 FY27 revenue up +33% YoY to ₹1,357.7 Cr, propelled by abolition of Basmati export floor price and surging global trade.',
        basis: 'filing',
        sources: ['Consolidated Unaudited Financial Results 02-Nov-2026'],
      },
      contextUsed: ['ribx7pv0dbbstviyia4quspw.pdf'],
    },
    {
      companyId: 'NSE:PIRAMALFIN',
      ticker: 'NSE:PIRAMALFIN',
      research_axis: 'delivery_pct',
      tier: 'WATCH',
      summary:
        'Wholesale real-estate book transition completed; retail disbursements surged +34% YoY to ₹14,646 Cr, driving total AUM to ₹1,13,112 Cr. Q2 FY27 PAT jumped +67% YoY to ₹545 Cr on 30% Growth AUM expansion, supported by ₹3,850 Cr equity capital infusion and former SBI Chairman appointment.',
      trigger: 'Retail loan growth acceleration (+34% disbursements) and ₹3,850 Cr capital raise',
      trigger_quantified: 'Retail disbursements ₹14,646 Cr (+34% YoY); PAT +67% YoY to ₹545 Cr',
      linkage: 'explained',
      why: {
        text: 'Retail transformation milestone: Disbursements climbed +34% YoY to ₹14,646 Cr with Q2 PAT up +67% YoY to ₹545 Cr on an AUM base of ₹1,13,112 Cr, reinforced by ₹3,850 Cr fresh equity infusion.',
        basis: 'catalyst',
        sources: ['Q2 FY27 Results Update', 'brief_cache'],
      },
      contextUsed: ['xehylstv6w534mbxu6e9japm.pdf'],
    },
    {
      companyId: 'NSE:EIMCOELECO',
      ticker: 'NSE:EIMCOELECO',
      research_axis: 'delivery_pct',
      tier: 'WATCH',
      summary:
        'Heavy underground coal mining machinery manufacturer experiencing strong domestic equipment orders as Coal India and private commercial mine operators ramp up mechanization, driving 51.33% delivery on ₹11.25 Cr volume (+9.11% gain).',
      trigger: 'Underground coal mining mechanization and continuous miner demand',
      trigger_quantified: '51.33% delivery on ₹11.25 Cr volume',
      linkage: 'explained',
      why: {
        text: 'Institutional accumulation into domestic mining equipment capex cycle; continuous miner and loader demand accelerating under Coal India mechanization targets.',
        basis: 'catalyst',
        sources: ['Industry Updates', 'Market Action 05-Nov-2026'],
      },
      contextUsed: [],
    },
    {
      companyId: 'NSE:MENONBE',
      ticker: 'NSE:MENONBE',
      research_axis: 'delivery_pct',
      tier: 'WATCH',
      summary:
        'Precision auto engine bearings and bushes manufacturer seeing steady aftermarket and OEM export volumes; Q2 FY27 financial results delivered consistent operating margins, backed by 46.48% delivery on ₹12.65 Cr (+9.05% gain).',
      trigger: 'Q2 FY27 earnings stability and commercial vehicle engine bearing demand',
      trigger_quantified: '46.48% delivery on ₹12.65 Cr value',
      linkage: 'explained',
      why: {
        text: 'Q2 FY27 financial results filed 29-Oct confirmed steady operating margins and auto component replacement demand across heavy commercial vehicles and tractors.',
        basis: 'filing',
        sources: ['Financial Results for 30.09.2026 (29-Oct-2026)'],
      },
      contextUsed: ['egmr7sj49yt6fg34cae1lhjp.pdf'],
    },
    {
      companyId: 'NSE:GROWW',
      ticker: 'NSE:GROWW',
      research_axis: 'delivery_pct',
      tier: 'WATCH',
      summary:
        'India’s #1 investment platform (1.2+ crore active NSE clients) broke out to 52-week highs on ₹825.77 Cr delivery (#1 market-wide). Sustained structural financialization tailwinds supported by rapidly compounding MTF book (+₹600–700 Cr/quarter) and asset management expansion.',
      trigger: '52-week high breakout, ₹825.77 Cr #1 delivery absorption, and MTF scaling',
      trigger_quantified: '₹825.77 Cr delivery value; 45.34% delivery; MTF +₹600-700 Cr/qtr',
      linkage: 'explained',
      why: {
        text: 'Category-dominant retail broker broke out to 52-week highs on ₹825.77 Cr delivery (#1 across all Indian equities). Scaling high-margin MTF book by ₹600–700 Cr per quarter and expanding asset management franchise.',
        basis: 'catalyst',
        sources: ['NSE Market Action 05-Nov-2026', 'Concall Disclosures 14-Oct-2026'],
      },
      contextUsed: ['Concall Disclosures 14-Oct-2026'],
    },
    {
      companyId: 'NSE:ARHAM',
      ticker: 'NSE:ARHAM',
      research_axis: 'delivery_pct',
      tier: 'NOTED',
      summary:
        'Consumer electronics & LED smart display components maker saw 42.13% delivery on ₹5.27 Cr turnover (+9.05% return). Tier NOTED.',
      trigger: 'Consumer electronics festive demand',
      trigger_quantified: '42.13% delivery on ₹5.27 Cr value',
      linkage: 'explained',
      why: {
        text: 'Festive season electronics manufacturing demand and display panel shipments.',
        basis: 'catalyst',
        sources: ['Market Action 05-Nov-2026'],
      },
      contextUsed: [],
    },
    {
      companyId: 'NSE:V2RETAIL',
      ticker: 'NSE:V2RETAIL',
      research_axis: 'delivery_pct',
      tier: 'ACT',
      summary:
        'Value fashion retail leader compounding at 42% YoY H1 top-line growth (₹1,902.8 Cr) and 50% YoY EBITDA growth (₹259.7 Cr). Q2 EBITDA grew +41% YoY to ₹120.3 Cr with Gross Margin expanding 310 bps to 31.1% on 91% full-price sales, operating 427 stores across 26 states.',
      trigger:
        'Q2 EBITDA +41% YoY, Gross Margin +310 bps to 31.1%, and rapid store footprint expansion',
      trigger_quantified:
        'Q2 EBITDA ₹120.3 Cr (+41% YoY); H1 Revenue ₹1,902.8 Cr (+42% YoY); 427 stores',
      linkage: 'explained',
      why: {
        text: 'Q2 & H1 FY27 earnings release filed 03-Nov: Q2 EBITDA rose +41% YoY to ₹120.3 Cr on 310 bps gross margin expansion (31.1%), driven by 91% full-price sales and addition of 106 stores in H1 (427 stores total).',
        basis: 'filing',
        sources: ['Press Release on Q2 & H1 FY27 Results (03-Nov-2026)'],
      },
      contextUsed: ['8mmsuffleg4lo9vfaulu3tsu.pdf'],
    },
    {
      companyId: 'NSE:KALAMANDIR',
      ticker: 'NSE:KALAMANDIR',
      research_axis: 'delivery_pct',
      tier: 'WATCH',
      summary:
        'South Indian ethnic saree & apparel retailer opened its 87th store under Kalamandir format at Yelahanka, Bangalore on 31-Oct, followed by Q2 FY27 results on 03-Nov. Accumulated on 35.80% delivery on ₹15.84 Cr value ahead of the primary South Indian wedding and festive season.',
      trigger: 'Retail store network addition (87th store) and wedding season apparel restocking',
      trigger_quantified: '87th store launched in Bangalore; 35.80% delivery on ₹15.84 Cr',
      linkage: 'explained',
      why: {
        text: 'Regulatory disclosure 31-Oct: Launched 87th retail store at Yelahanka, Bangalore under the Kalamandir format, followed by Q2 earnings filing on 03-Nov.',
        basis: 'filing',
        sources: ['Intimation of new store opening 31-Oct-2026', 'Financial Results 03-Nov-2026'],
      },
      contextUsed: ['ecpomc85bd273umqvg5vgyo0.pdf'],
    },
    {
      companyId: 'NSE:ASHOKLEY',
      ticker: 'NSE:ASHOKLEY',
      research_axis: 'delivery_value',
      tier: 'ACT',
      summary:
        'NCLT Mumbai Bench sanctioned the Scheme of Arrangement absorbing Hinduja Leyland Finance into listed NDL Ventures (swap ratio 25:10, Ashok Leyland owning 59.64%). Unlocks massive liquid market value for HLFL while commercial vehicle fleet renewal sustains double-digit operating margins.',
      trigger: 'NCLT sanction of Hinduja Leyland Finance reverse merger into listed NDL Ventures',
      trigger_quantified:
        '59.64% stake in listed NDL; 25:10 swap ratio; ₹468.45 Cr delivery buying',
      linkage: 'explained',
      why: {
        text: 'Major corporate restructuring filed 05-Nov: NCLT Mumbai Bench sanctioned the Scheme of Arrangement merging Hinduja Leyland Finance (HLFL) into listed entity NDL Ventures. Ashok Leyland holds 59.64% of listed NDL, directly unlocking public market valuation for its vehicle financing subsidiary.',
        basis: 'filing',
        sources: [
          'Restructuring Disclosure under Reg 30 (05-Nov-2026)',
          'NCLT Order CP (CAA) No. 120/MB/2026',
        ],
      },
      contextUsed: ['33ho8f9j08fqlmb6slrz90gv.pdf'],
    },
    {
      companyId: 'NSE:UNOMINDA',
      ticker: 'NSE:UNOMINDA',
      research_axis: 'delivery_value',
      tier: 'ACT',
      summary:
        'Record-breaking Q2 FY27 performance: Consolidated revenue rose +38% YoY to ₹6,655 Cr with EBITDA up +33% YoY to ₹733 Cr and PAT surging +38% YoY to ₹420 Cr. Approved additional ₹85 Cr capex for specialized Sunroof manufacturing expansion at Bawal.',
      trigger: 'Blowout Q2 FY27 earnings outperformance and ₹85 Cr sunroof capacity expansion',
      trigger_quantified: 'Q2 Revenue ₹6,655 Cr (+38% YoY); PAT ₹420 Cr (+38% YoY); ₹85 Cr capex',
      linkage: 'explained',
      why: {
        text: 'Record Q2 FY27 earnings beat filed 05-Nov: Revenue jumped +38% YoY to ₹6,655 Cr, PAT up +38% to ₹420 Cr, and Board approved an additional ₹85 Cr capex to expand sunroof manufacturing capacity at Bawal, Haryana.',
        basis: 'filing',
        sources: [
          'Press Release on Q2 FY27 Performance (05-Nov-2026)',
          'Capacity Addition Disclosure',
        ],
      },
      contextUsed: ['djlpe7y74v43tbv8btxo1cdx.pdf', 'v4fuwqq0p6fm1yocqv2c2btw.pdf'],
    },
    {
      companyId: 'NSE:TONBO',
      ticker: 'NSE:TONBO',
      research_axis: 'delivery_value',
      tier: 'ACT',
      summary:
        'Historic Q2 FY27 financial turnaround: Revenue from operations exploded >21x YoY to ₹183.26 Cr (vs ₹8.62 Cr) and PBT turned to ₹31.39 Cr profit (vs ₹10.95 Cr loss) with net profit of ₹23.49 Cr, accompanied by European defense loitering munition seeker order win (EUR 13M series potential).',
      trigger: 'Q2 revenue multiplied >21x to ₹183.3 Cr and net profit swung to ₹23.5 Cr profit',
      trigger_quantified: 'Revenue ₹183.26 Cr (+21x YoY); PAT ₹23.49 Cr (vs loss); +20% circuit',
      linkage: 'explained',
      why: {
        text: 'Blowout Q2 FY27 financial results filed 05-Nov: Revenue exploded 21x YoY to ₹183.26 Cr (vs ₹8.62 Cr) with PAT flipping to a strong ₹23.49 Cr profit (vs ₹9.81 Cr loss in Q2 FY26). Backed by EUR 13M European loitering munition seeker order.',
        basis: 'filing',
        sources: ['Unaudited Standalone Financial Results for Q2 FY27 (05-Nov-2026)'],
      },
      contextUsed: ['zu2zowo92t0kjb2xe25dk1aa.pdf'],
    },
    {
      companyId: 'NSE:MOTILALOFS',
      ticker: 'NSE:MOTILALOFS',
      research_axis: 'delivery_value',
      tier: 'ACT',
      summary:
        'Comprehensive leadership restructuring across core business engines: Inducted MO Alternates founder Vishal Tulsyan onto MOFSL Board as Whole-time Director, appointed Padmanabh Sinha (former NIIF ED & CIO, Temasek MD) as MD & CEO of MO Alternates, Suresh Shukla as CEO of Wealth Management, and Anupam Guha & Akash Hariani as co-CEOs of Private Wealth.',
      trigger: 'Leadership restructuring and succession across MO Alternates and Private Wealth',
      trigger_quantified:
        '₹95.68 Cr delivery value; $5B sovereign asset pedigree under Padmanabh Sinha',
      linkage: 'explained',
      why: {
        text: 'Major leadership restructuring announced 03-Nov: Appointed Padmanabh Sinha (ex-NIIF ED/CIO, ex-Temasek MD) as MD & CEO of MO Alternates, Suresh Shukla as CEO of Wealth Management, Anupam Guha & Akash Hariani as co-CEOs of Private Wealth, and elevated Vishal Tulsyan to the MOFSL Board.',
        basis: 'filing',
        sources: ['Press Release on Leadership Transitions (03-Nov-2026)'],
      },
      contextUsed: ['mzy7du863z8mfubceqyxpbc3.pdf'],
    },
    {
      companyId: 'NSE:PARAGMILK',
      ticker: 'NSE:PARAGMILK',
      research_axis: 'delivery_value',
      tier: 'ACT',
      summary:
        'Highest-ever quarterly revenue of ₹1,241 Cr (+23% YoY, 12% volume growth), EBITDA up +37% YoY to ₹101 Cr, New Age businesses (Avvatar & Pride of Cows) surging +71% YoY to ₹154 Cr (12% of revenue), Board approval for ₹205 Cr capex expanding paneer 4x and cheese 2x, and amalgamation of Bhagyalaxmi Dairy Farm.',
      trigger:
        'Record revenue (₹1,241 Cr), +71% New Age business growth, and ₹205 Cr capex expansion',
      trigger_quantified:
        'Revenue ₹1,241 Cr (+23% YoY); Avvatar/Pride of Cows ₹154 Cr (+71%); ₹205 Cr capex',
      linkage: 'explained',
      why: {
        text: 'Record Q2 FY27 earnings beat filed 03-Nov: Highest-ever revenue of ₹1,241 Cr (+23% YoY), EBITDA up +37% to ₹101 Cr, New Age brands (Avvatar) surging +71% to ₹154 Cr, and Board approved ₹205 Cr capex scaling paneer 4x and cheese 2x.',
        basis: 'filing',
        sources: ['Q2 & H1 FY27 Financial Results Press Release (03-Nov-2026)'],
      },
      contextUsed: ['z3esahkt6pv6e1chn3r773l3.pdf'],
    },
    {
      companyId: 'NSE:ROLEXRINGS',
      ticker: 'NSE:ROLEXRINGS',
      research_axis: 'delivery_value',
      tier: 'WATCH',
      summary:
        'Q2 FY27 financial results show balance sheet resilience with total assets expanding to ₹1,372 Cr, net liquid cash and investments >₹250 Cr, negligible debt (0.05x D/E), and steady operating cash flow from global bearing rings and automotive forged components demand.',
      trigger: 'Q2 earnings stability and >₹250 Cr liquid cash treasury',
      trigger_quantified: '₹88.01 Cr delivery value; 30.81% delivery; >₹250 Cr liquid treasury',
      linkage: 'explained',
      why: {
        text: 'Q2 FY27 financial results filed 04-Nov: Balance sheet strengthened to ₹1,372 Cr assets with >₹250 Cr liquid cash/investments and pristine 0.05x debt-to-equity, backed by steady global bearing ring demand.',
        basis: 'filing',
        sources: ['Financial Results for 30-Sep-2026 (04-Nov-2026)'],
      },
      contextUsed: ['3rnyhou1nyj4q635x57cvvuh.pdf'],
    },
    {
      companyId: 'NSE:BLUEJET',
      ticker: 'NSE:BLUEJET',
      research_axis: 'delivery_value',
      tier: 'ACT',
      summary:
        'Blowout Q2 FY27 financial results: Revenue from operations more than doubled (+127% YoY to ₹375.74 Cr vs ₹165.48 Cr) and PAT nearly doubled (+96.6% YoY to ₹102.52 Cr vs ₹52.14 Cr) on surging global demand for contrast media intermediates and high-potency pharma CRAMS.',
      trigger: 'Q2 revenue doubled (+127% YoY) and PAT surged +96.6% to ₹102.5 Cr',
      trigger_quantified:
        'Revenue ₹375.74 Cr (+127% YoY); PAT ₹102.52 Cr (+96.6% YoY); 27.3% PAT margin',
      linkage: 'explained',
      why: {
        text: 'Blockbuster Q2 FY27 financial results filed 05-Nov: Revenue more than doubled (+127% YoY to ₹375.74 Cr) and PAT surged +96.6% YoY to ₹102.52 Cr on explosive global contrast media intermediates demand.',
        basis: 'filing',
        sources: ['Statement of Unaudited Financial Results Q2 FY27 (05-Nov-2026)'],
      },
      contextUsed: ['yb9769jwdu49a8vbrc9umygv.pdf', 'jsnsoj0ukfrawrds3cd3bpb4.pdf'],
    },
    {
      companyId: 'NSE:KSHINTL',
      ticker: 'NSE:KSHINTL',
      research_axis: 'delivery_value',
      tier: 'ACT',
      summary:
        'Q2 FY27 revenue grew +85% YoY, EBITDA rose +95% YoY to ₹89.7 Cr, and PAT surged +62% YoY to ₹48.0 Cr. Specialized magnet wire exports jumped +108% YoY (32% of revenue mix), Powergrid approved Supa for 765kV transformers/reactors, debt-to-equity compressed to 0.38x, and Board approved Phase-3 ₹185 Cr Supa capex taking capacity to 72,200 MT.',
      trigger:
        'Q2 EBITDA +95% YoY, +108% export surge, and Board approval for ₹185 Cr Phase-3 capex',
      trigger_quantified:
        'EBITDA ₹89.7 Cr (+95% YoY); Export rev +108%; ₹185 Cr capex to 72,200 MT',
      linkage: 'explained',
      why: {
        text: 'Exceptional Q2 FY27 results and capex filed 04-Nov: Revenue surged +85% YoY, EBITDA jumped +95% to ₹89.7 Cr, export specialized wire sales doubled (+108%), and Board approved ₹185 Cr Phase-3 capex taking capacity to 72,200 MT.',
        basis: 'filing',
        sources: [
          'Press Release on Q2 & H1 FY27 Results (04-Nov-2026)',
          'Capacity Addition Intimation',
        ],
      },
      contextUsed: ['5a4rpsd6awp012ctzf2oi6f3.pdf', 'tc02ty6k1w50xx69db8nw2v2.pdf'],
    },
    {
      companyId: 'NSE:PDSL',
      ticker: 'NSE:PDSL',
      research_axis: 'delivery_value',
      tier: 'ACT',
      summary:
        'PDS Limited delivered highest-ever quarterly revenue of ₹4,432 Cr (+28.7% QoQ, +29.6% YoY) with EBITDA up +48.7% YoY to ₹153 Cr (3.5% margin) and PAT surging +44.2% YoY (+144% QoQ) to ₹70 Cr. Achieved net cash positive position of ₹154 Cr with negative working capital (-5 days), and declared ₹2.20/share interim dividend (+33% YoY).',
      trigger: 'Record revenue (₹4,432 Cr), EBITDA +48.7% YoY, and net cash positive turnaround',
      trigger_quantified:
        'Revenue ₹4,432 Cr (+29.6% YoY); PAT ₹70 Cr (+44.2% YoY); Net cash ₹154 Cr',
      linkage: 'explained',
      why: {
        text: 'Record Q2 FY27 financial results filed 04-Nov: Highest-ever revenue of ₹4,432 Cr (+29.6% YoY), EBITDA up +48.7% to ₹153 Cr, PAT jumping +44.2% YoY to ₹70 Cr, net cash position reaching ₹154 Cr, and interim dividend hiked 33%.',
        basis: 'filing',
        sources: ['Press Release on Q2 FY27 Results (04-Nov-2026)', 'Dividend Declaration'],
      },
      contextUsed: ['tkuetnfzeq2vacoce7ra17f3.pdf'],
    },
    {
      companyId: 'NSE:FIVESTAR',
      ticker: 'NSE:FIVESTAR',
      research_axis: 'delivery_value',
      tier: 'NOTED',
      summary:
        'South India-focused small business and MSME lender saw institutional turnover of ₹31.56 Cr (19.25% delivery) on resilient collection efficiency and branch network expansion across Tier-3/4 locations.',
      trigger: 'MSME lending collection resilience and branch productivity',
      trigger_quantified: '₹31.56 Cr delivery value; 19.25% delivery',
      linkage: 'explained',
      why: {
        text: 'MSME lending operational resilience and steady portfolio growth across southern hubs.',
        basis: 'catalyst',
        sources: ['Market Action 05-Nov-2026'],
      },
      contextUsed: [],
    },
  ];

  console.log(
    `[saveTriggerResearchDto] Saving ${researchTargets.length} DTOs for ${marketDate}...`
  );

  for (const t of researchTargets) {
    const reportData = {
      creator: 'gainers-signal',
      type: 'gainers-trigger-research',
      date: marketDate,
      companyId: t.companyId,
      modelUsed,
      summary: t.summary,
      research_axis: t.research_axis,
      tier: t.tier,
      trigger: t.trigger,
      trigger_quantified: t.trigger_quantified,
      linkage: t.linkage,
      why: t.why,
      contextUsed: t.contextUsed,
      concallCorroboration: null,
    };
    db.saveReport(reportData);
    console.log(`  ✅ Saved DTO for ${t.companyId}`);
  }

  console.log('[saveTriggerResearchDto] All research DTOs saved successfully.');
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[saveTriggerResearchDto] Fatal error:', err);
    process.exit(1);
  });
}

module.exports = { main };
