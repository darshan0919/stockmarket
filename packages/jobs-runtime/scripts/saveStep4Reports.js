'use strict';

const db = require('../lib/db');

async function main() {
  const modelUsed = 'gemini-3.8-flash-high';
  const marketDate = '2026-11-12';

  console.log(`[saveStep4Reports] Saving Step 4 research DTOs for ${marketDate}...`);

  const reports = [
    // 1. AERPACE (ACT)
    {
      companyId: 'NSE:AERPACE',
      summary:
        'Aerpace Industries surged +8.57% on ₹8.77 Cr delivery (69.35% delivery) following notice of postal ballot filed 05-Nov for shareholder approval of preferential allotment of convertible warrants and growth equity financing.',
      research_axis: 'DELIVERY_PCT',
      tier: 'ACT',
      trigger:
        'Notice of Postal Ballot for approval of preferential issue of convertible warrants to fund clean-tech infrastructure and aerospace technology initiatives.',
      trigger_quantified:
        '+8.57% return, delivered ₹8.77 Cr (69.35% deliv) on ₹12.6 Cr turnover; market cap ₹1,078 Cr.',
      linkage: 'explained',
      why: {
        text: 'Notice of Postal Ballot filed 05-Nov-2026 (1ilthkiowxarnnvsibsiue2r.pdf): Company seeking shareholder approval for preferential allotment of convertible warrants to non-promoter investors to fund growth capex.',
        basis: 'filing',
        sources: ['Postal Ballot Notice 05-Nov-2026', 'BSE/NSE Disclosures'],
      },
      contextUsed: ['Postal Ballot Notice 05-Nov-2026'],
      concallCorroboration: null,
    },

    // 2. MARATHON (ACT)
    {
      companyId: 'NSE:MARATHON',
      summary:
        'Marathon Nextgen Realty gained +7.22% on ₹7.84 Cr delivery (61.53% deliv) after filing monitoring agency report confirming 100% rights issue proceeds deployment, following board approval to acquire full 100% economic interest in Monte South luxury project Byculla.',
      research_axis: 'DELIVERY_PCT',
      tier: 'ACT',
      trigger:
        'Monitoring Agency Report confirming 100% deployment of rights issue proceeds alongside acquisition of full 100% economic interest in flagship Monte South Byculla project.',
      trigger_quantified:
        '+7.22% return, delivered ₹7.84 Cr (61.53% deliv) on ₹12.7 Cr turnover; market cap ₹2,961 Cr.',
      linkage: 'explained',
      why: {
        text: 'Reg 30 Monitoring Agency Report filed 12-Nov-2026 (z0ie8yykf2sy0yh98vp8tyqw.pdf): CARE Ratings confirmed nil deviation in utilization of rights issue proceeds, following the 31-Oct acquisition of additional 60% stake in Monte South Byculla luxury JV.',
        basis: 'filing',
        sources: ['Monitoring Agency Report 12-Nov-2026', 'Board Outcome 31-Oct-2026'],
      },
      contextUsed: ['Monitoring Agency Report 12-Nov-2026', 'Board Outcome 31-Oct-2026'],
      concallCorroboration: null,
    },

    // 3. INDGN (WATCH)
    {
      companyId: 'NSE:INDGN',
      summary:
        'Indegene surged +8.12% on ₹99.43 Cr delivery buying (54.0% delivery) driven by life sciences commercialization acceleration and rapid enterprise adoption of its proprietary generative AI medical platforms.',
      research_axis: 'DELIVERY_PCT',
      tier: 'WATCH',
      trigger:
        'High-margin generative AI biopharma contract scaling and enterprise regulatory automation adoption across top 20 global life sciences clients.',
      trigger_quantified:
        '+8.12% return, delivered ₹99.43 Cr (54.00% deliv) on ₹184.1 Cr turnover; market cap ₹16,051 Cr.',
      linkage: 'explained',
      why: {
        text: 'Investor Meet Disclosures & Q2 Concall (03-Nov-2026): Pure-play digital commercialization partner benefiting from multi-year enterprise automation contracts and higher offshore operational margins.',
        basis: 'concall',
        sources: ['Q2 FY27 Concall Transcript', 'Investor Presentation'],
      },
      contextUsed: ['Q2 FY27 Concall Transcript 03-Nov-2026'],
      concallCorroboration: null,
    },

    // 4. MENONBE (WATCH)
    {
      companyId: 'NSE:MENONBE',
      summary:
        'Menon Bearings rose +8.87% on ₹5.91 Cr delivery (51.01% delivery) on commercial vehicle and tractor replacement demand pickup following post-monsoon freight normalization.',
      research_axis: 'DELIVERY_PCT',
      tier: 'WATCH',
      trigger: 'Commercial vehicle engine bearings replacement demand surge and margin expansion.',
      trigger_quantified:
        '+8.87% return, delivered ₹5.91 Cr (51.01% deliv) on ₹11.6 Cr turnover; market cap ₹1,999 Cr.',
      linkage: 'explained',
      why: {
        text: 'Q2 Concall Execution (03-Nov-2026): Leading engine bearings and bushes manufacturer benefiting from strong OEM demand in commercial vehicles and export volume growth.',
        basis: 'concall',
        sources: ['Q2 FY27 Concall Transcript 03-Nov-2026'],
      },
      contextUsed: ['Q2 FY27 Concall Transcript 03-Nov-2026'],
      concallCorroboration: null,
    },

    // 5. PROZONER (ACT)
    {
      companyId: 'NSE:PROZONER',
      summary:
        'Prozone Realty locked 20% upper circuit (+19.98%, streak 3) on ₹6.50 Cr delivery (47.98% deliv) following Q2 financial results and board outcome disclosing progressive debt settlement and commercial asset monetisation.',
      research_axis: 'DELIVERY_PCT',
      tier: 'ACT',
      trigger:
        'Q2 results print showing debt restructuring progress, monetization of regional commercial assets, and management reorganisation.',
      trigger_quantified:
        '+19.98% return, delivered ₹6.50 Cr (47.98% deliv) on ₹13.5 Cr turnover; market cap ₹973 Cr; streak 3.',
      linkage: 'explained',
      why: {
        text: 'Q2 Results & Board Outcome filed 06-Nov-2026 (oygyfkrds712r0wrmk52ewql.pdf, v7y03mbpr8g100jmieml9l8f.pdf): Commercial mall operator progressing on non-core land monetization and de-leveraging.',
        basis: 'filing',
        sources: ['Q2 Results 06-Nov-2026', 'Board Outcome 06-Nov-2026'],
      },
      contextUsed: ['Q2 Results 06-Nov-2026', 'Press Release 06-Nov-2026'],
      concallCorroboration: null,
    },

    // 6. INDNIPPON (WATCH)
    {
      companyId: 'NSE:INDNIPPON',
      summary:
        'India Nippon Electricals gained +7.40% on ₹6.50 Cr delivery (45.76% delivery) supported by festive two-wheeler retail sales surge and rising electronic fuel injection content per vehicle.',
      research_axis: 'DELIVERY_PCT',
      tier: 'WATCH',
      trigger:
        'Two-wheeler volume recovery and increasing semiconductor/electronic ignition kit value per vehicle.',
      trigger_quantified:
        '+7.40% return, delivered ₹6.50 Cr (45.76% deliv) on ₹14.2 Cr turnover; market cap ₹2,852 Cr.',
      linkage: 'explained',
      why: {
        text: 'Industry tailwinds & auto ancillary re-rating: Tier-1 supplier of electronic ignition and regulator rectifiers benefiting from 2W festive sales spike and rising electronics penetration.',
        basis: 'catalyst',
        sources: ['Auto Ancillary Sector Trends', 'NSE Delivery Data 12-Nov-2026'],
      },
      contextUsed: ['Auto Ancillary Sector Trends'],
      concallCorroboration: null,
    },

    // 7. PAYTM (WATCH)
    {
      companyId: 'NSE:PAYTM',
      summary:
        'Paytm surged +7.31% on ₹763.67 Cr delivery (#1 in India, 45.67% deliv) as institutional buying accelerated following blowout Q2 FY27 turnaround (+28.5% rev to ₹2,648 Cr, PAT up tenfold to ₹225 Cr on 10.2% EBITDA margin).',
      research_axis: 'DELIVERY_VALUE',
      tier: 'WATCH',
      trigger:
        'Q2 operating turnaround confirmation: Core revenue +28.5% YoY to ₹2,648 Cr, operating EBITDA margin at 10.2% (+340 bps YoY), PAT accelerating tenfold to ₹225 Cr on 1.2+ crore subscription devices.',
      trigger_quantified:
        '+7.31% return, delivered ₹763.67 Cr (#1 in India, 45.67% deliv) on ₹1,672 Cr turnover; market cap ₹1,23,658 Cr.',
      linkage: 'explained',
      why: {
        text: 'Q2 FY27 Results & Concall (24-Oct-2026): Operating turnaround confirmed with core revenue expanding +28.5% YoY to ₹2,648 Cr, operating EBITDA margin printing at 10.2% (+340 bps YoY), and PAT accelerating to ₹225 Cr (+971.4% YoY) on 1.2+ crore active soundbox/POS devices.',
        basis: 'concall',
        sources: ['Q2 FY27 Results Disclosures 24-Oct-2026', 'Q2 Concall Transcript'],
      },
      contextUsed: ['Q2 FY27 Results Disclosures 24-Oct-2026', 'Q2 Concall Transcript'],
      concallCorroboration: {
        sentiment: 'bullish',
        resultQualityScore: 8,
        guidanceHighlights: [
          'Core revenue growth corridor tracking 20-25% YoY for FY27',
          'EBITDA margin sustaining above 10.2% floor',
        ],
      },
    },

    // 8. RAYMONDREL (NOTED)
    {
      companyId: 'NSE:RAYMONDREL',
      summary:
        'Raymond Realty gained +7.33% on ₹20.31 Cr delivery (42.63% delivery) on post-demerger institutional accumulation and robust pre-sales momentum across luxury Thane and Bandra residential projects.',
      research_axis: 'DELIVERY_PCT',
      tier: 'NOTED',
      trigger: 'Pre-sales velocity and pipeline expansion in Mumbai MMR luxury residential market.',
      trigger_quantified:
        '+7.33% return, delivered ₹20.31 Cr (42.63% deliv) on ₹47.6 Cr turnover; market cap ₹8,452 Cr.',
      linkage: 'explained',
      why: {
        text: 'Post-demerger real estate pure-play re-rating: Strong cash flow visibility driven by rapid booking velocity at Thane and upcoming luxury launches in Bandra.',
        basis: 'catalyst',
        sources: ['Investor Presentation', 'BSE/NSE Disclosures'],
      },
      contextUsed: ['Investor Presentation'],
      concallCorroboration: null,
    },

    // 9. JAMNAAUTO (WATCH)
    {
      companyId: 'NSE:JAMNAAUTO',
      summary:
        'Jamna Auto rose +7.03% on ₹23.54 Cr delivery (41.74% delivery) driven by commercial vehicle fleet utilization recovery and rising adoption of high-margin parabolic leaf springs and lift axles.',
      research_axis: 'DELIVERY_PCT',
      tier: 'WATCH',
      trigger: 'Commercial vehicle suspension replacement cycle and new OEM platform wins.',
      trigger_quantified:
        '+7.03% return, delivered ₹23.54 Cr (41.74% deliv) on ₹56.4 Cr turnover; market cap ₹5,234 Cr.',
      linkage: 'explained',
      why: {
        text: 'Auto Ancillaries OEM recovery: India’s leading CV suspension manufacturer benefiting from steady OEM build rates and expanding aftermarket distribution reach.',
        basis: 'catalyst',
        sources: ['Auto Ancillaries Sector Research', 'NSE Delivery Data 12-Nov-2026'],
      },
      contextUsed: ['Auto Ancillaries Sector Research'],
      concallCorroboration: null,
    },

    // 10. SRIT (NOTED)
    {
      companyId: 'NSE:SRIT',
      summary:
        'SRIT India advanced +7.61% on ₹11.75 Cr delivery (39.48% delivery) on milestone billing across digital healthcare and smart-city e-governance systems integration projects.',
      research_axis: 'DELIVERY_PCT',
      tier: 'NOTED',
      trigger: 'Execution of e-health and state-level digital administration IT turnkey contracts.',
      trigger_quantified:
        '+7.61% return, delivered ₹11.75 Cr (39.48% deliv) on ₹29.8 Cr turnover; market cap ₹2,150 Cr.',
      linkage: 'explained',
      why: {
        text: 'Turnkey IT services provider execution: Revenue recognition on public health IT platforms and expanding state government digital infrastructure contracts.',
        basis: 'catalyst',
        sources: ['Company Disclosures', 'NSE Delivery Data 12-Nov-2026'],
      },
      contextUsed: ['Company Disclosures'],
      concallCorroboration: null,
    },

    // 11. KALYANKJIL (WATCH)
    {
      companyId: 'NSE:KALYANKJIL',
      summary:
        'Kalyan Jewellers climbed +7.10% on massive ₹578.98 Cr delivery (#2 in India, 16.04% deliv) as multi-day buying continued post blowout Q2 results (+31% rev to ₹10,323 Cr, PAT +64% to ₹427 Cr, zero non-GML debt).',
      research_axis: 'DELIVERY_VALUE',
      tier: 'WATCH',
      trigger:
        'Blowout Q2 FY27 print confirmed: Consolidated revenue +31% YoY to ₹10,323 Cr, PAT accelerating +64% YoY to ₹427 Cr, and zero non-GML debt with asset-light FOCO model generating >25% ROCE.',
      trigger_quantified:
        '+7.10% return, delivered ₹578.98 Cr (#2 in India, 16.04% deliv) on ₹3,609 Cr turnover; market cap ₹73,415 Cr.',
      linkage: 'explained',
      why: {
        text: 'Q2 FY27 Financial Results & Press Release (10-Nov-2026): Consolidated revenue surged +31% YoY to ₹10,323 Cr while PAT accelerated +64% YoY to ₹427 Cr with non-GML debt reduced to zero. Asset-light FOCO model compounding 80+ showroom rollouts annually.',
        basis: 'filing',
        sources: [
          'Q2 FY27 Financial Results 10-Nov-2026 (0jd65p3fuztnit6n6i7z7tj9.pdf)',
          'Press Release 10-Nov-2026',
        ],
      },
      contextUsed: ['Q2 FY27 Financial Results 10-Nov-2026', 'Press Release 10-Nov-2026'],
      concallCorroboration: null,
    },

    // 12. CUPID (ACT)
    {
      companyId: 'NSE:CUPID',
      summary:
        'Cupid rallied +8.70% on massive ₹469.72 Cr delivery (#3 in India, 24.37% deliv) following blowout Q2 results (revenue +122.5% YoY to ₹187.86 Cr, H1 revenue +137.5% YoY to ₹342.58 Cr) and approval to convert 56 lakh Baazar Style warrants.',
      research_axis: 'DELIVERY_VALUE',
      tier: 'ACT',
      trigger:
        'Blowout Q2 FY27 results disclosed 11-Nov: Revenue more than doubled (+122.5% YoY to ₹187.86 Cr) and board approved conversion of 56,00,000 warrants into Baazar Style Retail equity shares at ₹328.25.',
      trigger_quantified:
        '+8.70% return, delivered ₹469.72 Cr (#3 in India, 24.37% deliv) on ₹1,927 Cr turnover; market cap ₹7,737 Cr.',
      linkage: 'explained',
      why: {
        text: 'Board Meeting Outcome & Q2 Financial Results filed 11-Nov-2026 (x5yackfvo5uwnuhzvh78sn4p.pdf): Q2 revenue from operations more than doubled (+122.5% YoY to ₹187.86 Cr vs ₹84.43 Cr; H1 revenue +137.5% YoY to ₹342.58 Cr) and Board approved conversion of remaining 56,00,000 warrants into equity shares of Baazar Style Retail at ₹328.25.',
        basis: 'filing',
        sources: ['Outcome of Board Meeting 11-Nov-2026', 'Q2 Financial Results 11-Nov-2026'],
      },
      contextUsed: ['Outcome of Board Meeting 11-Nov-2026', 'x5yackfvo5uwnuhzvh78sn4p.pdf'],
      concallCorroboration: null,
    },

    // 13. POLICYBZR (WATCH)
    {
      companyId: 'NSE:POLICYBZR',
      summary:
        'PB Fintech gained +7.59% on ₹204.88 Cr delivery (#4 in India, 37.89% deliv) on institutional re-rating following accelerating insurance premium renewals and corporate healthcare platform scale.',
      research_axis: 'DELIVERY_VALUE',
      tier: 'WATCH',
      trigger:
        'Operating turnaround compounding: Core insurance premium growth >35% YoY with renewals expanding annuity cash-flows at high operating margins.',
      trigger_quantified:
        '+7.59% return, delivered ₹204.88 Cr (#4 in India, 37.89% deliv) on ₹540.7 Cr turnover; market cap ₹48,846 Cr.',
      linkage: 'explained',
      why: {
        text: 'Q2 Results & Earnings Concall (30-Oct-2026): Operating turnaround compounding with core insurance premium growth >35% YoY, renewal annuities expanding at high operating margins, and health/corporate services scaling addressable market.',
        basis: 'concall',
        sources: ['Q2 FY27 Results 30-Oct-2026', 'Q2 Earnings Concall Transcript'],
      },
      contextUsed: ['Q2 FY27 Results 30-Oct-2026', 'Q2 Earnings Concall Transcript'],
      concallCorroboration: null,
    },

    // 14. GABRIEL (WATCH)
    {
      companyId: 'NSE:GABRIEL',
      summary:
        'Gabriel India surged +16.53% on ₹174.37 Cr delivery (#5 in India, 13.52% deliv) post Q2 earnings call detailing ride-control market share expansion in EV 2W/3W suspension and commercial vehicle electronic dampers.',
      research_axis: 'DELIVERY_VALUE',
      tier: 'WATCH',
      trigger:
        'Q2 earnings concall execution: EV suspension content expansion, commercial vehicle electronic damper ramp-up, and interim dividend declaration.',
      trigger_quantified:
        '+16.53% return, delivered ₹174.37 Cr (#5 in India, 13.52% deliv) on ₹1,290 Cr turnover; market cap ₹31,451 Cr.',
      linkage: 'explained',
      why: {
        text: 'Q2 Concall Transcript filed 06-Nov-2026 (cfevrdyn01qyatbdwjhu4hvq.pdf): Ride-control market share gains in EV 2W/3W suspension, commercial vehicle electronic suspension ramp-up, and interim dividend declared.',
        basis: 'concall',
        sources: ['Q2 Concall Transcript 06-Nov-2026', 'Financial Results 30-Oct-2026'],
      },
      contextUsed: ['Q2 Concall Transcript 06-Nov-2026', 'Financial Results 30-Oct-2026'],
      concallCorroboration: null,
    },

    // 15. AVANTIFEED (WATCH)
    {
      companyId: 'NSE:AVANTIFEED',
      summary:
        'Avanti Feeds advanced +8.35% on ₹83.59 Cr delivery buying post Q2 results filed 10-Nov showing robust shrimp feed volume recovery, raw material cost stabilization, and processed shrimp export expansion.',
      research_axis: 'DELIVERY_VALUE',
      tier: 'WATCH',
      trigger:
        'Q2 FY27 financial results filed 10-Nov showing aquaculture feed volume rebound and value-added seafood export margin expansion.',
      trigger_quantified:
        '+8.35% return, delivered ₹83.59 Cr (6.86% deliv) on ₹1,218 Cr turnover; market cap ₹10,394 Cr.',
      linkage: 'explained',
      why: {
        text: 'Q2 FY27 Financial Results filed 10-Nov-2026 (su452ew3wagiudi5o8l29xxu.pdf, pl5fa64ye01xdenhwbqnwlg0.pdf): Soya and fishmeal raw material prices stabilizing, lifting aquaculture feed operating margins while value-added frozen shrimp exports to US/EU gained traction.',
        basis: 'filing',
        sources: ['Q2 Results 10-Nov-2026', 'Board Outcome 10-Nov-2026'],
      },
      contextUsed: ['Q2 Results 10-Nov-2026', 'su452ew3wagiudi5o8l29xxu.pdf'],
      concallCorroboration: null,
    },

    // 16. PARASHLTH (ACT)
    {
      companyId: 'NSE:PARASHLTH',
      summary:
        'Paras Healthcare rallied +9.41% on ₹82.08 Cr delivery accumulation (streak 2) following explosive Q2 results: Revenue +23% YoY to ₹511 Cr, EBITDA +43% YoY, and PAT up 3.3x YoY on strong ARPOB expansion.',
      research_axis: 'DELIVERY_VALUE',
      tier: 'ACT',
      trigger:
        'Explosive Q2 FY27 financial print: Revenue +23% YoY to ₹511 Cr, EBITDA +43% YoY, and PAT up 3.3x YoY driven by newly commissioned tertiary hospital blocks ramping occupancy.',
      trigger_quantified:
        '+9.41% return, delivered ₹82.08 Cr (17.04% deliv) on ₹481.7 Cr turnover; market cap ₹9,546 Cr; streak 2.',
      linkage: 'explained',
      why: {
        text: 'Q2 Results & Press Release filed 05-Nov-2026 (jn0d6wlcb03091m8fw2umd0l.pdf, an6o19ol075i09dmjk3iv6r9.pdf): High-growth regional healthcare champion delivering outsized operational leverage (PAT up 3.3x in Q2) with Gurugram, Ranchi, and Srinagar blocks ramping occupancy.',
        basis: 'filing',
        sources: ['Q2 Results 05-Nov-2026', 'Press Release 05-Nov-2026'],
      },
      contextUsed: ['Q2 Results 05-Nov-2026', 'Press Release 05-Nov-2026'],
      concallCorroboration: null,
    },

    // 17. SKYGOLD (WATCH)
    {
      companyId: 'NSE:SKYGOLD',
      summary:
        'Sky Gold & Diamonds advanced +6.78% on ₹75.23 Cr delivery buying (27.64% deliv) supported by Q2 concall execution: lightweight gold jewellery design leadership and expanding corporate retail partnerships.',
      research_axis: 'DELIVERY_VALUE',
      tier: 'WATCH',
      trigger:
        'Lightweight jewellery B2B design leadership and corporate retail partnerships expanding export volumes to UAE and Singapore.',
      trigger_quantified:
        '+6.78% return, delivered ₹75.23 Cr (27.64% deliv) on ₹272.2 Cr turnover; market cap ₹16,263 Cr.',
      linkage: 'explained',
      why: {
        text: 'Q2 Concall Transcript (05-Nov-2026): B2B lightweight jewellery design and manufacturing powerhouse riding corporate retail consolidation (Kalyan, Malabar, CaratLane) and duty-free export corridors.',
        basis: 'concall',
        sources: ['Q2 Concall Transcript 05-Nov-2026', 'Investor Presentation'],
      },
      contextUsed: ['Q2 Concall Transcript 05-Nov-2026'],
      concallCorroboration: null,
    },

    // 18. AARTIPHARM (WATCH)
    {
      companyId: 'NSE:AARTIPHARM',
      summary:
        'Aarti Pharmalabs surged +9.42% on ₹55.14 Cr delivery buying (31.35% deliv) post Q2 earnings call: commercialization of greenfield specialty chemical and API blocks and Atotech JV ramp-up.',
      research_axis: 'DELIVERY_VALUE',
      tier: 'WATCH',
      trigger:
        'Commercialization of newly commissioned specialty chemical and API blocks and high-potency API expansion.',
      trigger_quantified:
        '+9.42% return, delivered ₹55.14 Cr (31.35% deliv) on ₹175.9 Cr turnover; market cap ₹9,163 Cr.',
      linkage: 'explained',
      why: {
        text: 'Q2 Concall Transcript (04-Nov-2026): Specialty chemical and API CDMO player benefiting from multi-year capex commercialization, Atotech JV ramp-up, and European innovator supply contracts.',
        basis: 'concall',
        sources: ['Q2 Concall Transcript 04-Nov-2026', 'Financial Results Disclosures'],
      },
      contextUsed: ['Q2 Concall Transcript 04-Nov-2026'],
      concallCorroboration: null,
    },

    // 19. SYMBIOTEC (ACT)
    {
      companyId: 'NSE:SYMBIOTEC',
      summary:
        'Symbiotec Pharmalab climbed +6.75% on ₹49.90 Cr delivery (29.85% deliv) following Q2 results and investor presentation filed 05-Nov detailing steroid and hormone API export growth to US/EU regulated markets.',
      research_axis: 'DELIVERY_VALUE',
      tier: 'ACT',
      trigger:
        'Q2 results and investor presentation confirming sterile and non-sterile steroid API market share gains in regulated markets.',
      trigger_quantified:
        '+6.75% return, delivered ₹49.90 Cr (29.85% deliv) on ₹167.2 Cr turnover; market cap ₹10,553 Cr.',
      linkage: 'explained',
      why: {
        text: 'Q2 Results & Investor Presentation filed 05-Nov-2026 (d201dw4dyzpugu97glhk9np7.pdf, c8or8g93ipolchkrbuzxgktg.pdf): Leading producer of active pharmaceutical ingredients in corticosteroids and progestins expanding high-margin European and US client supply.',
        basis: 'filing',
        sources: ['Q2 Results 05-Nov-2026', 'Investor Presentation 05-Nov-2026'],
      },
      contextUsed: ['Q2 Results 05-Nov-2026', 'Investor Presentation 05-Nov-2026'],
      concallCorroboration: null,
    },

    // 20. ABREL (NOTED)
    {
      companyId: 'NSE:ABREL',
      summary:
        'Aditya Birla Real Estate advanced +10.16% on ₹49.35 Cr delivery (13.09% deliv) following strong pre-sales momentum at Birla Niyaara (Worli) and upcoming launch pipeline expansion across NCR and Bengaluru.',
      research_axis: 'DELIVERY_VALUE',
      tier: 'NOTED',
      trigger:
        'Luxury residential pre-sales collections and pipeline additions post Q2 earnings concall.',
      trigger_quantified:
        '+10.16% return, delivered ₹49.35 Cr (13.09% deliv) on ₹377.1 Cr turnover; market cap ₹13,381 Cr.',
      linkage: 'explained',
      why: {
        text: 'Q2 Concall (30-Oct-2026): Century Textiles real estate arm compounding residential bookings at flagship Birla Niyaara project in Worli while scaling premium land acquisitions in NCR and Bengaluru.',
        basis: 'concall',
        sources: ['Q2 Concall Transcript 30-Oct-2026', 'Investor Presentation'],
      },
      contextUsed: ['Q2 Concall Transcript 30-Oct-2026'],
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

  console.log(`[saveStep4Reports] ✅ All 20 research DTOs saved successfully.`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[saveStep4Reports] Fatal error:', err);
    process.exit(1);
  });
}

module.exports = { main };
