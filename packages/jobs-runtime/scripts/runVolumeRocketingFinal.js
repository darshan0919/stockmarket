'use strict';

const fs = require('fs');
const path = require('path');
const db = require('../lib/db');
const apiUsageTracker = require('../lib/apiUsageTracker');
const { resolveJobName } = require('../lib/scriptJobName');

async function main() {
  const modelUsed = 'gemini-2.5-pro';
  const marketDate = '2026-11-10';

  console.log(`[VolumeRocketingFinal] Saving trigger research DTOs for ${marketDate}...`);

  const researchTargets = [
    {
      companyId: 'NSE:GLAND',
      ticker: 'NSE:GLAND',
      research_axis: 'delivery_value',
      tier: 'WATCH',
      summary:
        'Gland Pharma gained +5.41% on ₹185.59 Cr delivery (#1 volume-rocketing delivery) backed by ₹1,000 Cr brownfield expansion approval, 102% liquid vial utilization, and steady US/emerging market injectable pipeline momentum.',
      trigger:
        '₹1,000 Cr brownfield expansion approved, liquid vial capacity fully utilized at 102%, and strong institutional delivery accumulation.',
      trigger_quantified:
        'Delivered ₹185.59 Cr (22.98% delivery) on ₹807.63 Cr turnover; P/E 44.04x, market cap ₹54,493 Cr.',
      linkage: 'explained',
      why: {
        text: 'Q2 FY27 concall disclosures (06-Nov-2026): Board approved ₹1,000 Cr brownfield capacity expansion for complex injectables; liquid vial utilization reached 102%. Surge backed by #1 delivery value in volume-rocketing scan (₹185.59 Cr, 22.98% delivery).',
        basis: 'concall',
        sources: ['Q2 FY27 Concall Highlights (06-Nov-2026)', 'Earnings Disclosures'],
      },
      contextUsed: ['Q2 FY27 Concall Transcript'],
    },
    {
      companyId: 'NSE:MANKIND',
      ticker: 'NSE:MANKIND',
      research_axis: 'delivery_value',
      tier: 'WATCH',
      summary:
        'Mankind Pharma gained +3.22% on ₹108.66 Cr delivery (#2 volume-rocketing delivery) reflecting sustained domestic pharma market outperformance, chronic segment scaling, and strong institutional accumulation.',
      trigger: 'Chronic therapy outperformance and steady domestic market share expansion.',
      trigger_quantified:
        'Delivered ₹108.66 Cr (26.93% delivery) on ₹403.5 Cr turnover; market cap ₹1,02,842 Cr.',
      linkage: 'explained',
      why: {
        text: 'Sustained institutional buying into domestic formulation leader with robust chronic therapy portfolio growth and outperformance against industry Rx trends.',
        basis: 'catalyst',
        sources: ['Market Action 10-Nov-2026', 'NSE Delivery Data'],
      },
      contextUsed: ['NSE Delivery Data 10-Nov-2026'],
    },
    {
      companyId: 'NSE:HONASA',
      ticker: 'NSE:HONASA',
      research_axis: 'delivery_value',
      tier: 'WATCH',
      summary:
        'Honasa Consumer gained +2.98% on ₹57.33 Cr delivery with management targeting 15% EBITDA margin and 40%+ growth in focus beauty & personal care categories.',
      trigger: 'Targeted EBITDA margin expansion to 15% and 40%+ growth in focus brands.',
      trigger_quantified:
        'Delivered ₹57.33 Cr (18.30% delivery) on ₹313.29 Cr turnover; P/E 55.77x, market cap ₹15,793 Cr.',
      linkage: 'explained',
      why: {
        text: 'Q2 FY27 concall disclosures (06-Nov-2026): Management guided for 15% EBITDA margin target and 40%+ growth in focus beauty/skincare categories, sparking volume surge and ₹57.33 Cr delivery accumulation.',
        basis: 'concall',
        sources: ['Q2 FY27 Concall Highlights (06-Nov-2026)'],
      },
      contextUsed: ['Q2 FY27 Concall Transcript'],
    },
    {
      companyId: 'NSE:ANURAS',
      ticker: 'NSE:ANURAS',
      research_axis: 'delivery_pct',
      tier: 'WATCH',
      summary:
        'Anupam Rasayan gained +1.05% on ₹56.65 Cr delivery (48.59% delivery ratio) backed by Bliss GVS Pharma acquisition closure, 6-year US specialty metal contract, and H2 FY27 revenue guidance of ₹2,400–2,500 Cr.',
      trigger:
        'Bliss GVS acquisition closed, 6-year US specialty contract, and ₹2,400-2,500 Cr H2 revenue guidance.',
      trigger_quantified:
        'Delivery ratio 48.59% (₹56.65 Cr delivered on ₹116.58 Cr turnover); market cap ₹13,642 Cr.',
      linkage: 'explained',
      why: {
        text: 'Q2 FY27 concall disclosures (06-Nov-2026): Bliss GVS Pharma acquisition successfully closed; secured 6-year US specialty metal contract; management reaffirmed H2 FY27 revenue guidance of ₹2,400–2,500 Cr. Exceptional delivery ratio of 48.59% (₹56.65 Cr).',
        basis: 'concall',
        sources: ['Q2 FY27 Concall Highlights (06-Nov-2026)'],
      },
      contextUsed: ['Q2 FY27 Concall Transcript'],
    },
    {
      companyId: 'NSE:MIDHANI',
      ticker: 'NSE:MIDHANI',
      research_axis: 'delivery_value',
      tier: 'WATCH',
      summary:
        'Mishra Dhatu Nigam gained +5.65% on ₹27.34 Cr delivery (41.01% delivery ratio) riding aerospace and defence superalloy demand acceleration.',
      trigger: 'Aerospace and defense superalloy order execution momentum.',
      trigger_quantified:
        'Delivery ratio 41.01% (₹27.34 Cr delivered on ₹66.67 Cr turnover); market cap ₹7,411 Cr.',
      linkage: 'explained',
      why: {
        text: 'Strong institutional accumulation (41.01% delivery ratio, ₹27.34 Cr) into critical defence and aerospace superalloy manufacturing mandate.',
        basis: 'catalyst',
        sources: ['NSE Delivery Data 10-Nov-2026'],
      },
      contextUsed: ['NSE Delivery Data 10-Nov-2026'],
    },
    {
      companyId: 'NSE:HUBTOWN',
      ticker: 'NSE:HUBTOWN',
      research_axis: 'delivery_value',
      tier: 'WATCH',
      summary:
        'Hubtown gained +1.56% on ₹25.62 Cr delivery (35.38% delivery ratio) with strong volume expansion (2.8x 30D average) reflecting urban redevelopment and real estate monetization progress.',
      trigger: 'Urban redevelopment project progress and liquidity monetization.',
      trigger_quantified:
        'Delivery ratio 35.38% (₹25.62 Cr delivered on ₹72.42 Cr turnover); market cap ₹2,659 Cr.',
      linkage: 'explained',
      why: {
        text: 'Real estate redevelopment momentum with high delivery ratio (35.38%) and 2.8x volume surge over trailing 30-day average.',
        basis: 'catalyst',
        sources: ['NSE Delivery Data 10-Nov-2026'],
      },
      contextUsed: ['NSE Delivery Data 10-Nov-2026'],
    },
  ];

  for (const t of researchTargets) {
    const reportData = {
      creator: 'volume-rocketing',
      type: 'volume-rocketing-trigger-research',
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

  // 2. Write Content Overlay
  const content = {
    lead: "Volume-surge scan surface actionability missed by price sorts: 12 volume-surge names today; 6 already covered by this morning's Gainers Signal, 6 fresh volume-rocketing names below. **Gland Pharma** (+5.41%, ₹185.6 Cr deliv — #1 volume delivery) surged on board approval for a ₹1,000 Cr brownfield expansion and 102% liquid vial capacity utilization. **Mankind Pharma** (+3.22%, ₹108.7 Cr deliv) and **Honasa Consumer** (+2.98%, ₹57.3 Cr deliv, targeting 15% EBITDA margin) saw strong institutional accumulation. **Anupam Rasayan** (+1.05%, ₹56.7 Cr deliv, 48.6% delivery ratio) advanced on closed Bliss GVS acquisition, 6-year US specialty contract, and ₹2,400-2,500 Cr H2 revenue guidance. Further volume-backed buying emerged in **Mishra Dhatu Nigam** (+5.65%, ₹27.3 Cr deliv, 41% deliv ratio) and **Hubtown** (+1.56%, ₹25.6 Cr deliv, 2.8x volume surge).",
    caveats: [],
    cards: {
      'NSE:GLAND': {
        tier: 'WATCH',
        headline:
          '₹1,000 Cr brownfield expansion approved; liquid vial utilization at 102% with #1 volume-rocketing delivery (₹186 Cr)',
        thesisChain: [
          'Board approved ₹1,000 Cr brownfield capacity expansion for complex injectables to meet scaling global demand',
          'Liquid vial capacity fully utilized at 102% with robust US and emerging market execution',
          'Delivered ₹185.59 Cr (22.98% delivery) on ₹807.63 Cr turnover, topping volume-rocketing conviction list',
        ],
        why: {
          text: 'Q2 FY27 concall disclosures (06-Nov-2026): Board approved ₹1,000 Cr brownfield capacity expansion for complex injectables; liquid vial utilization reached 102%. Surge backed by #1 delivery value in volume-rocketing scan (₹185.59 Cr, 22.98% delivery).',
          basis: 'concall',
          sources: ['Q2 FY27 Concall Highlights (06-Nov-2026)', 'Earnings Disclosures'],
        },
        linkage: 'explained',
        tags: ['pharma', 'injectables', 'brownfield_capex', 'delivery_leader'],
      },
      'NSE:MANKIND': {
        tier: 'WATCH',
        headline:
          'Sustained domestic outperformance & chronic therapy scaling backed by ₹108.7 Cr delivery',
        thesisChain: [
          'Domestic formulation leadership reinforced by chronic therapy segment outperformance',
          'Institutional accumulation of ₹108.66 Cr (26.93% delivery) on ₹403.5 Cr turnover',
          'Deep distribution moat and steady margin resilience',
        ],
        why: {
          text: 'Sustained institutional buying into domestic formulation leader with robust chronic therapy portfolio growth and outperformance against industry Rx trends.',
          basis: 'catalyst',
          sources: ['Market Action 10-Nov-2026', 'NSE Delivery Data'],
        },
        linkage: 'explained',
        tags: ['pharma', 'domestic_formulations', 'chronic_growth'],
      },
      'NSE:HONASA': {
        tier: 'WATCH',
        headline:
          'Management guides for 15% EBITDA margin & 40%+ focus brand growth on ₹57.3 Cr delivery',
        thesisChain: [
          'Q2 concall guidance targets 15% EBITDA margin and 40%+ growth in focus beauty & personal care categories',
          'Institutional delivery buying of ₹57.33 Cr (18.30% delivery) on ₹313.3 Cr turnover',
          'D2C brand portfolio scaling efficiently with improving operating leverage',
        ],
        why: {
          text: 'Q2 FY27 concall disclosures (06-Nov-2026): Management guided for 15% EBITDA margin target and 40%+ growth in focus beauty/skincare categories, sparking volume surge and ₹57.33 Cr delivery accumulation.',
          basis: 'concall',
          sources: ['Q2 FY27 Concall Highlights (06-Nov-2026)'],
        },
        linkage: 'explained',
        tags: ['d2c', 'beauty_personal_care', 'margin_expansion'],
      },
      'NSE:ANURAS': {
        tier: 'WATCH',
        headline:
          'Bliss GVS acquisition closed, 6-year US specialty contract & ₹2,400-2,500 Cr H2 guidance on 48.6% delivery ratio',
        thesisChain: [
          'Successfully closed Bliss GVS Pharma acquisition and secured 6-year US specialty metal contract',
          'Management reaffirmed H2 FY27 revenue guidance of ₹2,400–2,500 Cr',
          'Exceptional institutional conviction shown via 48.59% delivery ratio (₹56.65 Cr delivered on ₹116.6 Cr turnover)',
        ],
        why: {
          text: 'Q2 FY27 concall disclosures (06-Nov-2026): Bliss GVS Pharma acquisition successfully closed; secured 6-year US specialty metal contract; management reaffirmed H2 FY27 revenue guidance of ₹2,400–2,500 Cr. Exceptional delivery ratio of 48.59% (₹56.65 Cr).',
          basis: 'concall',
          sources: ['Q2 FY27 Concall Highlights (06-Nov-2026)'],
        },
        linkage: 'explained',
        tags: ['specialty_chemicals', 'acquisition', 'guidance', 'high_delivery'],
      },
      'NSE:MIDHANI': {
        tier: 'WATCH',
        headline:
          'Defence & aerospace superalloy demand scaling backed by 41% delivery ratio (₹27.3 Cr)',
        thesisChain: [
          'Strategic manufacturer of specialized metals, superalloys, and armor for defence and aerospace',
          'High delivery ratio of 41.01% (₹27.34 Cr delivered on ₹66.7 Cr turnover)',
          'Order book visibility supported by indigenous defence indigenization mandate',
        ],
        why: {
          text: 'Strong institutional accumulation (41.01% delivery ratio, ₹27.34 Cr) into critical defence and aerospace superalloy manufacturing mandate.',
          basis: 'catalyst',
          sources: ['NSE Delivery Data 10-Nov-2026'],
        },
        linkage: 'explained',
        tags: ['defence', 'superalloys', 'aerospace', 'high_delivery'],
      },
      'NSE:HUBTOWN': {
        tier: 'WATCH',
        headline:
          'Urban redevelopment momentum & 2.8x volume surge backed by 35.4% delivery ratio (₹25.6 Cr)',
        thesisChain: [
          'Urban redevelopment and real estate monetization progressing across Mumbai metropolitan region',
          'Volume spiked 2.8x over trailing 30-day average with 35.38% delivery ratio (₹25.62 Cr)',
          'Asset monetization driving balance sheet strengthening',
        ],
        why: {
          text: 'Real estate redevelopment momentum with high delivery ratio (35.38%) and 2.8x volume surge over trailing 30-day average.',
          basis: 'catalyst',
          sources: ['NSE Delivery Data 10-Nov-2026'],
        },
        linkage: 'explained',
        tags: ['real_estate', 'redevelopment', 'volume_surge'],
      },
    },
  };

  const contentPath = path.join(
    db.dataRoot(),
    'runs',
    `volume_rocketing_content_${marketDate.replace(/-/g, '')}.json`
  );
  fs.writeFileSync(contentPath, JSON.stringify(content, null, 2));
  console.log(`  ✅ Written content overlay to ${contentPath}`);

  console.log('[VolumeRocketingFinal] Successfully saved DTOs and content overlay.');
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[VolumeRocketingFinal] Fatal error:', err);
    process.exit(1);
  });
}
