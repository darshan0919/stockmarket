'use strict';

const fs = require('fs');
const db = require('../lib/db');
const briefCache = require('../../../skills/equity-research/rerating-catalysts/scripts/brief_cache');

const marketDate = '2026-11-12';

// 1. Resolve Drive URLs for Top 3
const paytmDriveUrl = db.resolveDriveUrl('rerating-catalysts/PAYTM_Output.pdf');
const kalyanDriveUrl = db.resolveDriveUrl('rerating-catalysts/KALYANKJIL_Output.pdf');
const cupidDriveUrl = db.resolveDriveUrl('rerating-catalysts/CUPID_Output.pdf');

console.log('Resolved Drive URLs:');
console.log('PAYTM:', paytmDriveUrl);
console.log('KALYANKJIL:', kalyanDriveUrl);
console.log('CUPID:', cupidDriveUrl);

// 2. Fetch cached briefs for top 10
const getBrief = (id) => {
  const b = briefCache.getBrief(id);
  if (!b) return null;
  const record = { ...b.record };
  if (id === 'NSE:PAYTM' && paytmDriveUrl) record.reportDriveUrl = paytmDriveUrl;
  if (id === 'NSE:KALYANKJIL' && kalyanDriveUrl) record.reportDriveUrl = kalyanDriveUrl;
  if (id === 'NSE:CUPID' && cupidDriveUrl) record.reportDriveUrl = cupidDriveUrl;
  return record;
};

// 3. Construct Content Overlay
const content = {
  lead: "Blowout consumer wellness revenue hyper-growth, digital fintech turnaround confirmation, pan-India jewellery compounding, and high-margin auto ride-control systems headline today's actionability: **Paytm** (+7.31%, ₹763.67 Cr delivery — #1 in India) broke out on massive institutional re-entry as Q2 turnaround execution confirmed core revenue up +28.5% YoY to ₹2,648 Cr, operating EBITDA margins reaching 10.2% (+340 bps YoY), and PAT accelerating tenfold (+971.4% YoY to ₹225 Cr) on 1.2+ crore subscription devices. In jewellery retail compounding, **Kalyan Jewellers** (+7.10%, ₹578.98 Cr delivery — #2 in India) continued heavy multi-day absorption post blowout Q2 print (+31% revenue to ₹10,323 Cr, PAT +64% to ₹427 Cr) with non-GML debt eliminated to zero. In consumer healthcare FMCG, **Cupid** (+8.70%, ₹469.72 Cr delivery — #3 in India) surged after Q2 revenue more than doubled (+122.5% YoY to ₹187.86 Cr, H1 revenue +137.5% to ₹342.58 Cr) and the Board approved converting 56 lakh warrants into Baazar Style Retail equity shares. In tier-1 auto systems, **Gabriel India** (+16.53%, ₹174.37 Cr delivery — #5 in India) surged post Q2 concall highlighting ride-control market share dominance across EV 2W/3W platforms and commercial vehicle electronic suspension. In digital insurance, **PB Fintech** (+7.59%, ₹204.88 Cr delivery — #4 in India) compounded on renewal annuity margin expansion.",
  caveats: [],
  cards: {
    // ----------------------------------------------------
    // TOP 3 (FULL REPORTS LINKED)
    // ----------------------------------------------------
    'NSE:PAYTM': {
      headline:
        'Q2 Turnaround Confirmed: Core Revenue +28.5% YoY to ₹2,648 Cr, PAT +971% YoY to ₹225 Cr on 10.2% EBITDA Margin',
      thesisChain: [
        'Core revenue expanded +28.5% YoY to ₹2,648 Cr while operating EBITDA margin printed at 10.2% (+340 bps YoY) and PAT accelerated tenfold to ₹225 Cr.',
        '1.2+ crore active soundbox and POS subscription devices generate high-margin recurring software annuity cash flows with zero merchant attrition.',
        'Operating leverage over fixed cloud/processing infrastructure compounds full-year FY27 PAT toward ₹900–1,000 Cr annualized run-rate, driving massive institutional re-entry (₹763.67 Cr deliv, #1 in India).',
      ],
      why: {
        text: 'Q2 FY27 Results Disclosures & Earnings Concall (24-Oct-2026): Operating turnaround confirmed with core revenue expanding +28.5% YoY to ₹2,648 Cr, operating EBITDA margin printing at 10.2% (+340 bps YoY), and PAT accelerating to ₹225 Cr (+971.4% YoY) on 1.2+ crore active soundbox/POS devices.',
        basis: 'concall',
        sources: ['Q2 FY27 Results Disclosures 24-Oct-2026', 'Q2 Concall Transcript'],
      },
      epsThesis: getBrief('NSE:PAYTM'),
      epsImpact: {
        direction: 'positive',
        magnitude: '+35% FY27 EPS',
        timeline: 'FY27 - FY28',
        confidence: 'high',
      },
      linkage: 'explained',
      tags: ['fintech', 'turnaround', 'operating_leverage'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/dbcq8xvjrgfm7tk96yfgfu87.pdf',
    },

    'NSE:KALYANKJIL': {
      headline:
        'Blowout Q2 Print: PAT +64% YoY to ₹427 Cr & Revenue +31% YoY with Zero Non-GML Debt',
      thesisChain: [
        'Consolidated revenue surged +31% YoY to ₹10,323 Cr and PAT accelerated +64% YoY to ₹427 Cr (H1 PAT +48% YoY to ₹776 Cr) with non-GML debt eliminated to zero.',
        'Asset-light Franchise-Owned Company-Operated (FOCO) model enables adding 80+ showrooms annually with ROCE exceeding 25%.',
        'Customs duty reduction on gold bullion and formalization tailwinds sustain multi-year market share consolidation, attracting ₹578.98 Cr delivery (#2 in India).',
      ],
      why: {
        text: 'Q2 FY27 Financial Results & Press Release (10-Nov-2026): Consolidated revenue surged +31% YoY to ₹10,323 Cr while PAT accelerated +64% YoY to ₹427 Cr with non-GML debt reduced to zero. Asset-light FOCO model compounding 80+ showroom rollouts annually.',
        basis: 'filing',
        sources: [
          'Q2 FY27 Financial Results 10-Nov-2026 (0jd65p3fuztnit6n6i7z7tj9.pdf)',
          'Press Release 10-Nov-2026',
        ],
      },
      epsThesis: getBrief('NSE:KALYANKJIL'),
      epsImpact: {
        direction: 'positive',
        magnitude: '+25% FY27 EPS',
        timeline: 'FY27 - FY28',
        confidence: 'high',
      },
      linkage: 'explained',
      tags: ['retail', 'jewellery', 'foco_expansion'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/0jd65p3fuztnit6n6i7z7tj9.pdf',
    },

    'NSE:CUPID': {
      headline:
        'Q2 Revenue More Than Doubled (+122.5% YoY to ₹187.86 Cr) & 56 Lakh Baazar Style Warrants Converted',
      thesisChain: [
        'Q2 revenue from operations surged +122.5% YoY to ₹187.86 Cr (vs ₹84.43 Cr), driving H1 revenue to ₹342.58 Cr (+137.5% YoY) on explosive consumer wellness off-take.',
        'Board approved conversion of all remaining 56,00,000 warrants at ₹328.25 into equity shares of Baazar Style Retail, securing direct retail distribution across 180+ department stores.',
        'Transition from institutional tenders to high-margin B2C personal wellness products lifts operating margins toward ₹120-140 Cr forward PAT, driving ₹469.72 Cr delivery (#3 in India).',
      ],
      why: {
        text: 'Board Meeting Outcome & Q2 Financial Results filed 11-Nov-2026 (x5yackfvo5uwnuhzvh78sn4p.pdf): Q2 revenue from operations more than doubled (+122.5% YoY to ₹187.86 Cr vs ₹84.43 Cr; H1 revenue +137.5% YoY to ₹342.58 Cr) and Board approved conversion of remaining 56,00,000 warrants into equity shares of Baazar Style Retail at ₹328.25.',
        basis: 'filing',
        sources: ['Outcome of Board Meeting 11-Nov-2026', 'Q2 Financial Results 11-Nov-2026'],
      },
      epsThesis: getBrief('NSE:CUPID'),
      epsImpact: {
        direction: 'positive',
        magnitude: '+40% FY27 EPS',
        timeline: 'FY27 - FY28',
        confidence: 'high',
      },
      linkage: 'explained',
      tags: ['fmcg', 'wellness', 'warrant_conversion'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/x5yackfvo5uwnuhzvh78sn4p.pdf',
    },

    // ----------------------------------------------------
    // REMAINING TOP 10 BY DELIVERY VALUE
    // ----------------------------------------------------
    'NSE:POLICYBZR': {
      headline: 'Insurance Premium Renewals Compounding & Health Ecosystem TAM Expansion',
      thesisChain: [
        'Q2 core insurance premium growth accelerated >35% YoY, led by high-margin renewal annuities.',
        'Expansion into corporate employee benefits and OPD healthcare platforms broadens addressable market.',
        'Operating leverage drives EBITDA expansion and strong cash flow conversion, delivering ₹204.88 Cr (#4 in India).',
      ],
      why: {
        text: 'Q2 Results & Earnings Concall (30-Oct-2026): Operating turnaround compounding with core insurance premium growth >35% YoY, renewal annuities expanding at high operating margins, and health/corporate services scaling addressable market.',
        basis: 'concall',
        sources: ['Q2 FY27 Results 30-Oct-2026', 'Q2 Earnings Concall Transcript'],
      },
      epsThesis: getBrief('NSE:POLICYBZR'),
      epsImpact: {
        direction: 'positive',
        magnitude: '+30% FY27 EPS',
        timeline: 'FY27 - FY28',
        confidence: 'high',
      },
      linkage: 'explained',
      tags: ['fintech', 'insurance', 'operating_leverage'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/kucwojt5gn7ypsk6947pxwl5.pdf',
    },

    'NSE:GABRIEL': {
      headline:
        '+16.53% Surge on ₹174.37 Cr Delivery Post Q2 Concall: EV Suspension Leadership & Interim Dividend',
      thesisChain: [
        'Q2 concall execution confirmed ride-control market share dominance across domestic EV 2W/3W platforms.',
        'Commercial vehicle electronic suspension and railway dampers commercialization expanding content per vehicle.',
        'Operating margin expansion and interim dividend declaration drove aggressive institutional buying (₹174.37 Cr deliv, #5 in India).',
      ],
      why: {
        text: 'Q2 Concall Transcript filed 06-Nov-2026 (cfevrdyn01qyatbdwjhu4hvq.pdf): Ride-control market share gains in EV 2W/3W suspension, commercial vehicle electronic suspension ramp-up, and interim dividend declared.',
        basis: 'concall',
        sources: ['Q2 Concall Transcript 06-Nov-2026', 'Financial Results 30-Oct-2026'],
      },
      epsThesis: getBrief('NSE:GABRIEL'),
      epsImpact: {
        direction: 'positive',
        magnitude: '+22% FY27 EPS',
        timeline: 'FY27 - FY28',
        confidence: 'high',
      },
      linkage: 'explained',
      tags: ['auto_ancillary', 'ev_suspension', 'dividend'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/cfevrdyn01qyatbdwjhu4hvq.pdf',
    },

    'NSE:INDGN': {
      headline:
        'Biopharma Gen-AI Commercialization Acceleration & 54% High-Conviction Delivery (₹99.43 Cr)',
      thesisChain: [
        'Life sciences digital commercialization contracts expanding with top 20 global biopharma clients.',
        'Proprietary medical generative AI and regulatory automation platforms driving high-margin recurring enterprise SaaS revenue.',
        'Offshore delivery expansion lifts operational margins, absorbing ₹99.43 Cr delivery (54.00% deliv).',
      ],
      why: {
        text: 'Investor Meet Disclosures & Q2 Concall (03-Nov-2026): Pure-play digital commercialization partner benefiting from multi-year enterprise automation contracts and higher offshore operational margins.',
        basis: 'concall',
        sources: ['Q2 FY27 Concall Transcript', 'Investor Presentation'],
      },
      epsThesis: getBrief('NSE:INDGN'),
      epsImpact: {
        direction: 'positive',
        magnitude: '+18% FY27 EPS',
        timeline: 'FY27 - FY28',
        confidence: 'high',
      },
      linkage: 'explained',
      tags: ['healthcare_it', 'gen_ai', 'biopharma'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/mxlxjdvpqklj4653lxh5b67y.pdf',
    },

    'NSE:AVANTIFEED': {
      headline: 'Aquaculture Feed Volume Rebound & Value-Added Processed Seafood Export Expansion',
      thesisChain: [
        'Q2 results disclosed 10-Nov confirmed domestic shrimp feed volume rebound and raw material price stability (soya/fishmeal).',
        'Processed seafood export volumes to US and European retail channels expanding at higher blended realizations.',
        'Operating margin normalization drives earnings inflection, absorbing ₹83.59 Cr delivery buying.',
      ],
      why: {
        text: 'Q2 FY27 Financial Results filed 10-Nov-2026 (su452ew3wagiudi5o8l29xxu.pdf, pl5fa64ye01xdenhwbqnwlg0.pdf): Soya and fishmeal raw material prices stabilizing, lifting aquaculture feed operating margins while value-added frozen shrimp exports to US/EU gained traction.',
        basis: 'filing',
        sources: ['Q2 Results 10-Nov-2026', 'Board Outcome 10-Nov-2026'],
      },
      epsThesis: getBrief('NSE:AVANTIFEED'),
      epsImpact: {
        direction: 'positive',
        magnitude: '+15% FY27 EPS',
        timeline: 'FY27 - FY28',
        confidence: 'high',
      },
      linkage: 'explained',
      tags: ['aquaculture', 'exports', 'cost_normalization'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/su452ew3wagiudi5o8l29xxu.pdf',
    },

    'NSE:PARASHLTH': {
      headline: 'Explosive Q2 Execution: PAT Up 3.3x YoY & EBITDA +43% YoY to ₹511 Cr Revenue',
      thesisChain: [
        'Revenue grew +23% YoY to ₹511 Cr, EBITDA expanded +43% YoY, and PAT jumped 3.3x YoY in Q2 print.',
        'Newly commissioned tertiary hospital blocks in Gurugram, Ranchi, and Srinagar ramp occupancy and surgical ARPOB.',
        'Massive operating leverage over fixed hospital beds compounding return on capital, absorbing ₹82.08 Cr delivery (streak 2).',
      ],
      why: {
        text: 'Q2 Results & Press Release filed 05-Nov-2026 (jn0d6wlcb03091m8fw2umd0l.pdf, an6o19ol075i09dmjk3iv6r9.pdf): High-growth regional healthcare champion delivering outsized operational leverage (PAT up 3.3x in Q2) with Gurugram, Ranchi, and Srinagar blocks ramping occupancy.',
        basis: 'filing',
        sources: ['Q2 Results 05-Nov-2026', 'Press Release 05-Nov-2026'],
      },
      epsThesis: getBrief('NSE:PARASHLTH'),
      epsImpact: {
        direction: 'positive',
        magnitude: '+35% FY27 EPS',
        timeline: 'FY27 - FY28',
        confidence: 'high',
      },
      linkage: 'explained',
      tags: ['hospitals', 'arpob_expansion', 'operating_leverage'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/jn0d6wlcb03091m8fw2umd0l.pdf',
    },

    'NSE:SKYGOLD': {
      headline: 'Lightweight Jewellery B2B Partnerships & Duty-Free Gulf Export Corridor Expansion',
      thesisChain: [
        'B2B design leadership securing exclusive lightweight gold and studded jewellery manufacturing contracts with top retail chains.',
        'CEPA free trade agreement benefits driving export shipments to UAE and Southeast Asian jewellery hubs.',
        'High asset turnover and expanding studded jewellery mix compound ROCE, absorbing ₹75.23 Cr delivery (27.64% deliv).',
      ],
      why: {
        text: 'Q2 Concall Transcript (05-Nov-2026): B2B lightweight jewellery design and manufacturing powerhouse riding corporate retail consolidation (Kalyan, Malabar, CaratLane) and duty-free export corridors.',
        basis: 'concall',
        sources: ['Q2 Concall Transcript 05-Nov-2026', 'Investor Presentation'],
      },
      epsThesis: getBrief('NSE:SKYGOLD'),
      epsImpact: {
        direction: 'positive',
        magnitude: '+25% FY27 EPS',
        timeline: 'FY27 - FY28',
        confidence: 'high',
      },
      linkage: 'explained',
      tags: ['jewellery', 'exports', 'b2b_manufacturing'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/ij0mreummyhzp0oyf0r56wf6.pdf',
    },

    'NSE:AARTIPHARM': {
      headline:
        'Commercialization of Greenfield Specialty Chemical & API Blocks with Expanding CDMO Pipeline',
      thesisChain: [
        'Greenfield specialty chemical and high-potency API capacities commercialized, entering active revenue ramp-up phase.',
        'Atotech JV integration and European innovator supply agreements deepening multi-year revenue visibility.',
        'Operating margin expansion post capex cycle driving ₹55.14 Cr delivery accumulation (31.35% deliv).',
      ],
      why: {
        text: 'Q2 Concall Transcript (04-Nov-2026): Specialty chemical and API CDMO player benefiting from multi-year capex commercialization, Atotech JV ramp-up, and European innovator supply contracts.',
        basis: 'concall',
        sources: ['Q2 Concall Transcript 04-Nov-2026', 'Financial Results Disclosures'],
      },
      epsThesis: getBrief('NSE:AARTIPHARM'),
      epsImpact: {
        direction: 'positive',
        magnitude: '+20% FY27 EPS',
        timeline: 'FY27 - FY28',
        confidence: 'high',
      },
      linkage: 'explained',
      tags: ['pharma_api', 'cdmo', 'capex_commercialization'],
    },

    // ----------------------------------------------------
    // OTHER ACT NAMES
    // ----------------------------------------------------
    'NSE:SYMBIOTEC': {
      headline: 'Steroid & Hormone API Global Export Scaling Post Q2 Print',
      thesisChain: [
        'Q2 results and investor presentation confirmed expanding market share in sterile corticosteroids and progestins.',
        'USFDA-compliant active pharmaceutical ingredient manufacturing driving regulated export supply.',
        'High-barrier synthesis processes protect 25%+ operating margins, absorbing ₹49.90 Cr delivery (29.85% deliv).',
      ],
      why: {
        text: 'Q2 Results & Investor Presentation filed 05-Nov-2026 (d201dw4dyzpugu97glhk9np7.pdf, c8or8g93ipolchkrbuzxgktg.pdf): Leading producer of active pharmaceutical ingredients in corticosteroids and progestins expanding high-margin European and US client supply.',
        basis: 'filing',
        sources: ['Q2 Results 05-Nov-2026', 'Investor Presentation 05-Nov-2026'],
      },
      linkage: 'explained',
      tags: ['pharma_api', 'steroids', 'exports'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/d201dw4dyzpugu97glhk9np7.pdf',
    },

    'NSE:GODREJIND': {
      headline: 'Godrej Capital Retail Lending Scale & Holdco NAV Discount Narrowing',
      thesisChain: [
        'Godrej Capital retail lending AUM compounding past ₹15,000 Cr with prime asset quality.',
        'Operating subsidiary outperformance (Godrej Properties, Godrej Consumer) drives NAV re-rating.',
        'Holding company discount compression attracts ₹36.22 Cr delivery buying (+11.88% return).',
      ],
      why: {
        text: 'Holding company re-rating: Strong retail credit book growth at Godrej Capital and NAV expansion across Godrej Properties and Godrej Agrovet narrowing holdco discount.',
        basis: 'catalyst',
        sources: ['Holding Company Financial Disclosures', 'NSE Delivery Data 12-Nov-2026'],
      },
      linkage: 'explained',
      tags: ['holding_company', 'godrej_capital', 'nav_discount'],
    },

    'BSE:AERPACE': {
      headline: 'Postal Ballot for Preferential Convertible Warrants Approval on 69.35% Delivery',
      thesisChain: [
        'Filed notice of postal ballot on 05-Nov seeking approval for preferential issue of convertible warrants.',
        'Capital infusion targeted toward scaling proprietary clean-tech and aerospace infrastructure ventures.',
        'Extreme accumulation on low free float: delivered ₹8.77 Cr (69.35% delivery).',
      ],
      why: {
        text: 'Notice of Postal Ballot filed 05-Nov-2026 (1ilthkiowxarnnvsibsiue2r.pdf): Company seeking shareholder approval for preferential allotment of convertible warrants to non-promoter investors to fund growth capex.',
        basis: 'filing',
        sources: ['Postal Ballot Notice 05-Nov-2026'],
      },
      linkage: 'explained',
      tags: ['fundraise', 'warrants', 'aerospace'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/1ilthkiowxarnnvsibsiue2r.pdf',
    },

    'NSE:MARATHON': {
      headline:
        'Rights Issue Deployment Confirmed Post Acquisition of 100% Monte South Byculla Economic Interest',
      thesisChain: [
        'Monitoring Agency Report on 12-Nov confirmed nil deviation in full rights issue proceeds deployment.',
        'Follows 31-Oct acquisition of additional 60% stake in Monte South luxury Byculla JV, consolidating 100% economic cash flows.',
        'High-conviction accumulation on 61.53% delivery (₹7.84 Cr deliv).',
      ],
      why: {
        text: 'Reg 30 Monitoring Agency Report filed 12-Nov-2026 (z0ie8yykf2sy0yh98vp8tyqw.pdf): CARE Ratings confirmed nil deviation in utilization of rights issue proceeds, following the 31-Oct acquisition of additional 60% stake in Monte South Byculla luxury JV.',
        basis: 'filing',
        sources: ['Monitoring Agency Report 12-Nov-2026', 'Board Outcome 31-Oct-2026'],
      },
      linkage: 'explained',
      tags: ['realty', 'monte_south', 'byculla'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/z0ie8yykf2sy0yh98vp8tyqw.pdf',
    },

    'NSE:PROZONER': {
      headline: '20% Upper Circuit (Streak 3) on Debt Settlement and Commercial Land Monetisation',
      thesisChain: [
        'Q2 results and board outcome disclosed progressive resolution of legacy bank liabilities.',
        'Commercial asset monetisation initiatives unlocking cash flows to de-leverage balance sheet.',
        'Momentum follow-through: +19.98% upper circuit on ₹6.50 Cr delivery (47.98% deliv).',
      ],
      why: {
        text: 'Q2 Results & Board Outcome filed 06-Nov-2026 (oygyfkrds712r0wrmk52ewql.pdf, v7y03mbpr8g100jmieml9l8f.pdf): Commercial mall operator progressing on non-core land monetization and de-leveraging.',
        basis: 'filing',
        sources: ['Q2 Results 06-Nov-2026', 'Board Outcome 06-Nov-2026'],
      },
      linkage: 'explained',
      tags: ['realty', 'turnaround', 'debt_reduction'],
      pdfUrl:
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/v7y03mbpr8g100jmieml9l8f.pdf',
    },

    // ----------------------------------------------------
    // OTHER WATCH NAMES
    // ----------------------------------------------------
    'NSE:HINDOILEXP': {
      headline: 'B-80 Offshore Oil Field Production Ramp-Up & Premium Crude Offloading',
      thesisChain: [
        'Offshore B-80 field oil and gas output stabilizing at full design extraction capacity.',
        'Higher domestic crude realizations and gas sales to national pipeline network lift operating EBITDA.',
        'Delivered ₹26.38 Cr (19.06% deliv) on +10.23% rally.',
      ],
      why: {
        text: 'Oil exploration operational scale: B-80 field commercial production and steady crude oil sales volumes lifting quarterly operating cash flows.',
        basis: 'catalyst',
        sources: ['Upstream Sector Operational Updates', 'NSE Delivery Data 12-Nov-2026'],
      },
      linkage: 'explained',
      tags: ['oil_gas', 'b80_field', 'production_ramp'],
    },

    'NSE:ROTO': {
      headline:
        'Progressive Displacement Pump Export Orders Across Biogas and Solar Infrastructure',
      thesisChain: [
        'Strong order inflows for specialized cavity pumps across sewage treatment, biogas, and solar thermal projects.',
        'European and Australian subsidiary sales networks generating high-margin aftermarket spares revenue.',
        'Delivered ₹24.96 Cr (13.96% deliv) on +14.46% surge.',
      ],
      why: {
        text: 'Industrial pump demand inflection: Leading manufacturer of progressive cavity pumps scaling overseas distribution and domestic municipal infrastructure supply.',
        basis: 'catalyst',
        sources: ['Industrial Pumps Sector Trends', 'NSE Delivery Data 12-Nov-2026'],
      },
      linkage: 'explained',
      tags: ['capital_goods', 'pumps', 'infrastructure'],
    },

    'NSE:JAMNAAUTO': {
      headline:
        'Commercial Vehicle Suspension Replacement Demand & Parabolic Leaf Spring Dominance',
      thesisChain: [
        'OEM commercial vehicle production recovery driving higher parabolic leaf spring delivery.',
        'Aftermarket replacement sales channel expanding content per truck across national logistics corridors.',
        'Delivered ₹23.54 Cr (41.74% deliv) on steady accumulation.',
      ],
      why: {
        text: 'Auto Ancillaries OEM recovery: India’s leading CV suspension manufacturer benefiting from steady OEM build rates and expanding aftermarket distribution reach.',
        basis: 'catalyst',
        sources: ['Auto Ancillaries Sector Research', 'NSE Delivery Data 12-Nov-2026'],
      },
      linkage: 'explained',
      tags: ['auto_ancillary', 'cv_suspension', 'fleet_replacement'],
    },

    'NSE:DCXINDIA': {
      headline: 'Defence Electronic Cable Harness Assembly Execution for Aerospace Primes',
      thesisChain: [
        'Backlog execution accelerating for mission-critical electronic sub-systems and box-build assemblies.',
        'Global defence offset manufacturing agreements ensuring multi-year revenue visibility.',
        'Delivered ₹22.94 Cr on +10.81% advance.',
      ],
      why: {
        text: 'Defence indigenisation order execution: Leading manufacturer of electronic sub-systems and cable assemblies scaling deliveries to domestic defence PSUs and international aerospace primes.',
        basis: 'catalyst',
        sources: ['Defence Sector Indigenisation Updates', 'Company Disclosures'],
      },
      linkage: 'explained',
      tags: ['defence', 'electronics', 'cable_harness'],
    },

    'BSE:KMEW': {
      headline: 'Dredging and Port Craft Service Contract Inflows from Major Indian Ports',
      thesisChain: [
        'Fleet utilization operating at peak capacity across key maritime waterways and port channels.',
        'Long-term maintenance dredging contracts with port trusts providing stable annuity cash flows.',
        'Delivered ₹12.59 Cr (34.25% deliv) on +9.89% gain.',
      ],
      why: {
        text: 'Port marine infrastructure execution: Order wins and fleet additions for maintenance dredging and pilotage services at major Indian ports.',
        basis: 'catalyst',
        sources: ['Port Infrastructure Contract Updates', 'BSE Disclosures'],
      },
      linkage: 'explained',
      tags: ['marine', 'dredging', 'ports'],
    },

    'NSE:INDNIPPON': {
      headline: '2W Festive Retail Demand Surge & Electronic Fuel Injection Content Expansion',
      thesisChain: [
        'Post-monsoon and festive two-wheeler domestic sales volume growth supporting tier-1 ignition orders.',
        'Rising content per vehicle driven by electronic fuel injection (EFI) and sensors adoption.',
        'Delivered ₹6.50 Cr (45.76% deliv) on +7.40% gain.',
      ],
      why: {
        text: 'Industry tailwinds & auto ancillary re-rating: Tier-1 supplier of electronic ignition and regulator rectifiers benefiting from 2W festive sales spike and rising electronics penetration.',
        basis: 'catalyst',
        sources: ['Auto Ancillary Sector Trends', 'NSE Delivery Data 12-Nov-2026'],
      },
      linkage: 'explained',
      tags: ['auto_ancillary', '2w_recovery', 'efi'],
    },

    'NSE:MENONBE': {
      headline: 'Commercial Vehicle & Tractor Engine Bearings Demand Pickup on 51.01% Delivery',
      thesisChain: [
        'Engine bearings and bushes demand recovering across heavy commercial vehicles and agricultural tractors.',
        'Export supply to North America and European engine builders sustaining operating margin resilience.',
        'Delivered ₹5.91 Cr on 51.01% high delivery.',
      ],
      why: {
        text: 'Q2 Concall Execution (03-Nov-2026): Leading engine bearings and bushes manufacturer benefiting from strong OEM demand in commercial vehicles and export volume growth.',
        basis: 'concall',
        sources: ['Q2 FY27 Concall Transcript 03-Nov-2026'],
      },
      linkage: 'explained',
      tags: ['bearings', 'cv_engine', 'tractor_demand'],
    },

    'NSE:SPECTRAA': {
      headline: 'Turnkey Process Engineering Systems Expansion for Beverage and Pharma Plants',
      thesisChain: [
        'Order backlog executing across automated brewing, dairy, and active pharmaceutical ingredient process lines.',
        'High-value turnkey skids and fermentation vessels demand expanding in domestic and African markets.',
        'Advanced +12.74% on steady accumulation.',
      ],
      why: {
        text: 'Industrial process engineering: Turnkey engineering solutions provider executing brewery and pharmaceutical stainless-steel process vessel contracts.',
        basis: 'catalyst',
        sources: ['Industrial Engineering Sector Updates', 'NSE Disclosures'],
      },
      linkage: 'explained',
      tags: ['capital_goods', 'engineering', 'turnkey'],
    },
  },
};

// 4. Construct Stats File
const stats = {
  universe: 50,
  qualified: 38,
  act: 7,
  watch: 16,
  noted: 15,
  researched: 20,
  extractHits: 0,
  pdfReads: 20,
  epsBriefs: 10,
  briefCacheHits: 2,
  briefExtractHits: 0,
  fullReports: 3,
  reportCacheHits: 1,
  contentClassified: 153,
  contentFromExtractCache: 0,
  contentFromLiveFetch: 153,
  contentFetchFailed: 1,
  watchlistTtlAdded: 35,
  watchlistTtlRemoved: 0,
  watchlistTtlActiveAfter: 96,
};

// Write output files to /tmp
const contentPath = `/tmp/gainers_content_${marketDate.replace(/-/g, '')}.json`;
const statsPath = `/tmp/gainers_stats_${marketDate.replace(/-/g, '')}.json`;

fs.writeFileSync(contentPath, JSON.stringify(content, null, 2), 'utf8');
console.log(`[composeGainersContent] ✅ Written content overlay → ${contentPath}`);

fs.writeFileSync(statsPath, JSON.stringify(stats, null, 2), 'utf8');
console.log(`[composeGainersContent] ✅ Written stats file → ${statsPath}`);

console.log('[composeGainersContent] ✅ Completed successfully.');
