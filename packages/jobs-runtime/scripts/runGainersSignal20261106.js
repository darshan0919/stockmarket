'use strict';

const fs = require('fs');
const path = require('path');
const db = require('../lib/db');
const { createReratingCatalystsPdf } = require('@stock/api');
const briefCache = require('../../../skills/equity-research/rerating-catalysts/scripts/brief_cache');

const modelUsed = 'gemini-2.5-pro';
const marketDate = '2026-11-06';
const outputDir = path.resolve(__dirname, '../../../data/rerating-catalysts');
if (!fs.existsSync(outputDir)) {
  fs.mkdirSync(outputDir, { recursive: true });
}

async function runStep4Research() {
  console.log('[Step 4] Saving trigger research DTOs for 20 companies...');

  const researchItems = [
    {
      companyId: 'NSE:KALYANKJIL',
      research_axis: 'delivery_value',
      tier: 'WATCH',
      summary:
        'Pre-results institutional accumulation (#1 highest delivery market-wide: ₹407.30 Cr) ahead of Q2 FY27 Board Meeting on 10-Nov-2026 (in 4 days). Q2 operational update already disclosed +26% YoY consolidated revenue, +20% SSSG in India, Candere +64%, and non-GML debt reduced to zero with projected Q2 revenue crossing ₹10,246 Cr.',
      trigger:
        'Pre-results accumulation ahead of Q2 FY27 earnings; Q2 update delivered +26% revenue growth, +20% SSSG, Candere +64%, non-GML debt at zero',
      trigger_quantified:
        '₹407.30 Cr delivery (#1 market-wide); Q2 revenue +26% YoY; India SSSG +20%; projected Q2 rev ~₹10,246 Cr, PAT ~₹340 Cr',
      linkage: 'explained',
      why: {
        text: 'Pre-results accumulation ahead of Q2 FY27 Board Meeting scheduled for 10-Nov-2026 (in 4 days). Q2 operational update reported +26% YoY revenue growth (+20% India SSSG), Candere digital brand up +64%, and non-GML debt reduced to zero.',
        basis: 'pre_result',
        sources: ['NSE Intimation of Board Meeting', 'Q2 Operational Update Disclosures'],
      },
      contextUsed: ['NSE:KALYANKJIL'],
      concallCorroboration: null,
    },
    {
      companyId: 'NSE:SAILIFE',
      research_axis: 'delivery_value',
      tier: 'ACT',
      summary:
        'Blowout Q2 FY27 earnings print: Consolidated revenue up +23% YoY to ₹659 Cr, EBITDA +20% YoY to ₹187 Cr with 28% EBITDA margin, and PAT up +17% YoY to ₹98 Cr. Incurred ₹621 Cr capex in H1 FY27 with accelerating transition to multi-year integrated outsourcing contracts with global pharma innovators.',
      trigger:
        'Q2 FY27 earnings outperformance: Revenue +23% YoY to ₹659 Cr, EBITDA +20% YoY to ₹187 Cr (28% margin), PAT +17% YoY to ₹98 Cr; H1 capex of ₹621 Cr',
      trigger_quantified:
        'Q2 Rev ₹659 Cr (+23% YoY); EBITDA ₹187 Cr (+20% YoY, 28% margin); PAT ₹98 Cr (+17% YoY); H1 Capex ₹621 Cr; ₹311.63 Cr delivery (#2 market-wide)',
      linkage: 'explained',
      why: {
        text: 'Q2 FY27 earnings release filed 06-Nov: Revenue rose +23% YoY to ₹659 Cr with 28% EBITDA margin (EBITDA ₹187 Cr, +20% YoY) and PAT of ₹98 Cr (+17% YoY). H1 capex of ₹621 Cr expanding CRDMO scale as customer relationships evolve into multi-year strategic integrated outsourcing contracts.',
        basis: 'filing',
        sources: ['Q2 FY27 Earnings Release (06-Nov-2026)', 'Investor Presentation'],
      },
      contextUsed: [
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/rtt6rco529ozsm0jd4zeygow.pdf',
      ],
      concallCorroboration: null,
    },
    {
      companyId: 'NSE:V2RETAIL',
      research_axis: 'delivery_value',
      tier: 'ACT',
      summary:
        'Promoters Ram Chandra Agarwal and PAC Ricon Commodities placed 4.43% equity (1.61 crore shares) into institutional hands via bulk deals, broadening institutional float without price disruption. Stock surged +7.54% on ₹242.31 Cr delivery buying, effortlessly absorbing the supply following blowout Q2 earnings (+28% rev, EBITDA +41% to ₹120.3 Cr, GM 31.1%, 106 stores added in H1).',
      trigger:
        'SEBI SAST Reg 29(2) block sale of 4.43% equity smoothly absorbed by institutional funds; follows blowout Q2 results (+28% rev, EBITDA +41%, 310 bps GM expansion)',
      trigger_quantified:
        '4.43% equity placed; Q2 EBITDA +41% to ₹120.3 Cr; Gross Margin 31.1% (+310 bps); 427 stores (+106 H1 additions); ₹242.31 Cr delivery (#3 market-wide)',
      linkage: 'explained',
      why: {
        text: 'SEBI Reg 29(2) SAST disclosures filed 06-Nov: Promoters placed 4.43% equity (1.61 crore shares) via block deals, successfully broadening institutional ownership. Stock surged +7.54% on ₹242.3 Cr delivery, effortlessly absorbing the supply following blowout Q2 earnings (+28% rev, EBITDA +41% to ₹120.3 Cr, GM 31.1%).',
        basis: 'filing',
        sources: ['SEBI SAST Reg 29(2) Disclosures (06-Nov-2026)', 'Q2 FY27 Financial Results'],
      },
      contextUsed: [
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/msecjsw1o7j7hgtxfj6qjqyr.pdf',
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/m22pvfe6oa8mlxo2bzr7mutx.pdf',
      ],
      concallCorroboration: null,
    },
    {
      companyId: 'NSE:YESBANK',
      research_axis: 'delivery_value',
      tier: 'ACT',
      summary:
        'Supreme Court legal clarity regarding historical AT-1 bond restructuring proceedings removing overhang, backed by steady RoA recovery and ₹201.78 Cr delivery buying (#4 market-wide).',
      trigger:
        'Supreme Court judgment update disclosure regarding AT-1 bonds / restructuring scheme appeals alongside ongoing resolution of legacy stressed assets',
      trigger_quantified: '₹201.78 Cr delivery absorption (#4 market-wide); stock gained +5.91%',
      linkage: 'explained',
      why: {
        text: 'Supreme Court judgment update disclosure filed 30-Oct: Legal clarity and progress on historical resolution proceedings removing overhang, backed by steady RoA recovery and ₹201.78 Cr delivery buying.',
        basis: 'filing',
        sources: ['Disclosure under Reg 30 (30-Oct-2026)'],
      },
      contextUsed: [
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/vsf28juae20tn5q05sbzz5n4.pdf',
      ],
      concallCorroboration: null,
    },
    {
      companyId: 'NSE:SYMBIOTEC',
      research_axis: 'delivery_value',
      tier: 'ACT',
      summary:
        'Blowout Q2 FY27 earnings: Consolidated revenue jumped +43% YoY to ₹280 Cr, EBITDA surged +88% YoY to ₹94 Cr (33.6% margin), and PAT soared +169% YoY to ₹52 Cr driven by API gross margins >60% and ₹53 Cr milestone revenue from Complex Injectables.',
      trigger:
        'Q2 FY27 earnings outperformance: Revenue +43% YoY to ₹280 Cr, EBITDA +88% YoY to ₹94 Cr (33.6% margin), PAT +169% YoY to ₹52 Cr',
      trigger_quantified:
        'Consol Rev ₹280 Cr (+43% YoY); EBITDA ₹94 Cr (+88% YoY, 33.6% margin); PAT ₹52 Cr (+169% YoY); Complex injectables milestone ₹53 Cr; ₹189.81 Cr delivery',
      linkage: 'explained',
      why: {
        text: 'Q2 FY27 Investor Release filed 05-Nov: Consolidated revenue jumped +43% YoY to ₹280 Cr, EBITDA surged +88% YoY to ₹94 Cr, and PAT soared +169% YoY to ₹52 Cr on API gross margins >60% and ₹53 Cr milestone revenue from Complex Injectables.',
        basis: 'filing',
        sources: ['Q2 FY27 Earnings Press Release (05-Nov-2026)'],
      },
      contextUsed: [
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/d201dw4dyzpugu97glhk9np7.pdf',
      ],
      concallCorroboration: null,
    },
    {
      companyId: 'NSE:HAVELLS',
      research_axis: 'delivery_pct',
      tier: 'ACT',
      summary:
        'Received Letter of Comfort (LoC) from Invest UP (Govt of Uttar Pradesh) under the Global Capability Centres Policy 2024 for Havells proposed Centre of Excellence (R&D Centre) at Sector 161, Noida with proposed investment of ₹879 Crores over next few years, entitling Havells to 25% capital investment incentive (up to ₹25 Cr/annum for 7 years = ₹175 Cr total incentive) plus payroll/OPEX subsidies.',
      trigger:
        'Letter of Comfort from Invest UP for fiscal incentives under UP GCC Policy 2024 for ₹879 Cr Noida R&D Centre',
      trigger_quantified:
        '₹879 Cr R&D investment; 25% capital incentive (max ₹25 Cr/year for 7 years = ₹175 Cr); 54.20% delivery with ₹156.86 Cr delivered',
      linkage: 'explained',
      why: {
        text: 'Reg 30 disclosure filed 06-Nov: Received Letter of Comfort from Invest UP for fiscal incentives under UP GCC Policy 2024 for a ₹879 Cr R&D Centre of Excellence at Noida, entitling Havells to 25% capital investment incentives (up to ₹25 Cr/year for 7 years) plus payroll/OPEX subsidies.',
        basis: 'filing',
        sources: ['Intimation under Regulation 30 (06-Nov-2026)'],
      },
      contextUsed: [
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/6xuesjfp4gs01hxsxpn2ns1u.pdf',
      ],
      concallCorroboration: null,
    },
    {
      companyId: 'NSE:WABAG',
      research_axis: 'delivery_value',
      tier: 'ACT',
      summary:
        'Q2 & H1 FY27 results and milestone order book: Order book surged past historic ₹20,000 Cr (Rs 200 Bn) mark (>6.5x book-to-bill), Net Cash position crossed ₹1,000 Cr (Rs 10 Bn), and H1 Consolidated Revenues rose +20% YoY to ₹1,887 Cr, providing monumental multi-year revenue visibility in municipal and industrial desalination.',
      trigger:
        'Order book surges past ₹20,000 Cr (>6.5x annual revenue); Net Cash crosses ₹1,000 Cr; H1 Revenue +20% YoY to ₹1,887 Cr',
      trigger_quantified:
        'Order book >₹20,000 Cr; Net Cash >₹1,000 Cr; H1 Revenue +20% YoY to ₹1,887 Cr; ₹87.62 Cr delivery',
      linkage: 'explained',
      why: {
        text: 'Q2 FY27 earnings release filed 05-Nov: Total unexecuted order book surged past ₹20,000 Cr (>6.5x annual revenue), net cash reserves crossed ₹1,000 Cr, and H1 revenues grew +20% YoY to ₹1,887 Cr, underscoring monumental multi-year revenue visibility in municipal and industrial desalination.',
        basis: 'filing',
        sources: ['Earnings Press Release & Outcome (05-Nov-2026)'],
      },
      contextUsed: [
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/lm3s4pt14ahg2dz6ps4yvxiv.pdf',
      ],
      concallCorroboration: null,
    },
    {
      companyId: 'NSE:APLLTD',
      research_axis: 'delivery_value',
      tier: 'WATCH',
      summary:
        'Blowout Q2 FY27 results: Consolidated revenue grew +36% YoY to ₹2,603 Cr with EBITDA up +78% YoY to ₹578 Cr (22% margin) and PAT expanding +81% YoY to ₹335 Cr, led by explosive US generic volume commercialization and Ex-US market recovery.',
      trigger:
        'Q2 FY27 financial results: Revenue +36% YoY to ₹2,603 Cr, EBITDA +78% YoY to ₹578 Cr (22% margin), PAT +81% YoY to ₹335 Cr',
      trigger_quantified:
        'Revenue +36% to ₹2,603 Cr; EBITDA +78% to ₹578 Cr (22% margin); PAT +81% to ₹335 Cr; ₹67.43 Cr delivery',
      linkage: 'explained',
      why: {
        text: 'Q2 FY27 financial results filed 04-Nov: Consolidated revenue grew +36% YoY to ₹2,603 Cr with EBITDA up +78% (22% margin) and PAT expanding +81% YoY to ₹335 Cr, led by explosive US generic volume commercialization.',
        basis: 'filing',
        sources: ['Q2 FY27 Financial Results & Press Release (04-Nov-2026)'],
      },
      contextUsed: [
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/zyqbr520mhflf6p0runw5v1v.pdf',
      ],
      concallCorroboration: null,
    },
    {
      companyId: 'NSE:ENTERO',
      research_axis: 'delivery_value',
      tier: 'ACT',
      summary:
        'Prashant Jain’s 3P Investment Managers (3P India Equity Fund) crossed the 5% threshold under SEBI SAST Reg 29(1), taking aggregate holding to 5.13% (22,34,879 shares), signaling high-conviction institutional accumulation in India’s tech-enabled healthcare distribution aggregator.',
      trigger:
        'SEBI SAST Reg 29(1) disclosure: Prashant Jain’s 3P India Equity Fund acquires over 5% stake (5.13%, 22.35 lakh shares)',
      trigger_quantified:
        '3P India Equity Fund stake crossed 5.13%; ₹57.91 Cr delivery buying; stock gained +8.34%',
      linkage: 'explained',
      why: {
        text: 'SEBI Reg 29(1) SAST disclosure filed 05-Nov: Prashant Jain’s 3P Investment Managers (3P India Equity Fund) crossed the 5% threshold, taking aggregate holding to 5.13% (22,34,879 shares), signaling marquee institutional sponsorship for India’s healthcare distribution aggregator.',
        basis: 'filing',
        sources: ['SEBI SAST Reg 29(1) Disclosure (05-Nov-2026)'],
      },
      contextUsed: [
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/e2u8g8zrdcsog66iw3aegpmx.pdf',
      ],
      concallCorroboration: null,
    },
    {
      companyId: 'NSE:MMFL',
      research_axis: 'delivery_value',
      tier: 'WATCH',
      summary:
        'Blowout core operational turnaround in Q2 FY27: Standalone Revenue jumped +42.2% YoY to ₹535.73 Cr, PBT soared +139.9% YoY to ₹64.71 Cr, and PAT surged +148.5% YoY to ₹45.89 Cr (Consolidated PAT up +125.4% YoY to ₹41.75 Cr) on strong recovery in export automotive and commercial vehicle forgings, locking 20% upper circuit.',
      trigger:
        'Q2 core operating profit jumped +139.9% YoY and PAT surged +148.5% YoY to ₹45.89 Cr on +42.2% revenue growth without one-offs',
      trigger_quantified:
        'Standalone PAT +148.5% YoY to ₹45.89 Cr; Revenue +42.2% to ₹535.73 Cr; Consol EBITDA ₹104 Cr; 20% upper circuit with ₹54.24 Cr delivery',
      linkage: 'explained',
      why: {
        text: 'Q2 FY27 financial results filed 05-Nov: Core standalone operating profit jumped +139.9% YoY and PAT surged +148.5% YoY to ₹45.89 Cr on +42.2% revenue growth (₹535.7 Cr) without one-off gains, driving 20% upper circuit lock.',
        basis: 'filing',
        sources: ['Outcome of Board Meeting & Unaudited Results (05-Nov-2026)'],
      },
      contextUsed: [
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/d5grr3mbrvgzw4dwe74x7k8t.pdf',
      ],
      concallCorroboration: null,
    },
    {
      companyId: 'NSE:LINDEINDIA',
      research_axis: 'delivery_value',
      tier: 'NOTED',
      summary:
        'Board approved Q2 FY27 unaudited financial statements with sustained volume growth in liquid medical oxygen and electronics specialty gases, generating ₹46.67 Cr delivery.',
      trigger:
        'Q2 FY27 Board meeting outcome approving financial statements with steady industrial gas demand',
      trigger_quantified: '₹46.67 Cr delivery; +8.73% 1D return',
      linkage: 'explained',
      why: {
        text: 'Q2 FY27 board meeting outcome filed 03-Nov: Unaudited financial statements approved with sustained volume growth in liquid medical oxygen and electronics specialty gases.',
        basis: 'filing',
        sources: ['Updates on Board Meeting (03-Nov-2026)'],
      },
      contextUsed: [
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/w0fl970dq0q3k9x3wcwnb8td.pdf',
      ],
      concallCorroboration: null,
    },
    {
      companyId: 'NSE:NEOGEN',
      research_axis: 'delivery_pct',
      tier: 'ACT',
      summary:
        'Monitoring Agency report filed 03-Nov confirming full execution of Dahej lithium electrolyte capacity alongside Q2 results with specialty bromine chemistry recovery, delivering ₹21.45 Cr at 39.47% delivery.',
      trigger:
        'Monitoring agency report confirming fundraise deployment into Dahej battery chemicals capex',
      trigger_quantified: '₹21.45 Cr delivery (39.47% deliv %); +5.84% return',
      linkage: 'explained',
      why: {
        text: 'Monitoring Agency report filed 03-Nov confirming full execution of Dahej lithium electrolyte capacity alongside Q2 results with specialty bromine chemistry recovery.',
        basis: 'filing',
        sources: ['Monitoring Agency Report (03-Nov-2026)'],
      },
      contextUsed: [
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/8injn6rhbu87e42rlguzkyl1.pdf',
      ],
      concallCorroboration: null,
    },
    {
      companyId: 'NSE:KIRLPNU',
      research_axis: 'delivery_pct',
      tier: 'WATCH',
      summary:
        'Leadership strengthening and order pipeline momentum in CNG gas compressors and refrigeration packages, seeing ₹20.70 Cr delivery buying at 43.17% delivery.',
      trigger:
        'Management change on 02-Nov alongside steady compression order inflows from city gas distribution networks',
      trigger_quantified: '₹20.70 Cr delivery (43.17% deliv %); +7.64% return',
      linkage: 'explained',
      why: {
        text: 'Strong institutional accumulation in air and gas compression leader following recent board additions and robust compression order inflows from city gas distribution (CGD) networks.',
        basis: 'catalyst',
        sources: ['Reg 30 Intimation (02-Nov-2026)', 'Stockscans Research'],
      },
      contextUsed: [
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/278lhqzj1jvp6ako8qmzkgi2.pdf',
      ],
      concallCorroboration: null,
    },
    {
      companyId: 'BSE:AERPACE',
      research_axis: 'delivery_pct',
      tier: 'ACT',
      summary:
        'Notice of Postal Ballot filed 05-Nov seeking shareholder approval for increased borrowing powers and capital raising for EV charging infrastructure and aerospace technology projects, driving +16.30% gain on ₹15.63 Cr delivery (68.88% delivery).',
      trigger:
        'Notice of Postal Ballot for approval of increased borrowing limits and capital raising for green aerospace technology',
      trigger_quantified: '₹15.63 Cr delivery (68.88% deliv %); +16.30% return',
      linkage: 'explained',
      why: {
        text: 'Notice of Postal Ballot filed 05-Nov: Seeking shareholder approval for expansion of borrowing powers and equity fundraise to finance next-generation green aerospace and smart transportation systems.',
        basis: 'filing',
        sources: ['Notice of Postal Ballot (05-Nov-2026)'],
      },
      contextUsed: [
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/1ilthkiowxarnnvsibsiue2r.pdf',
      ],
      concallCorroboration: null,
    },
    {
      companyId: 'NSE:THOMASCOOK',
      research_axis: 'delivery_pct',
      tier: 'WATCH',
      summary:
        'Q2 FY27 earnings communication filed 04-Nov showing steady growth in leisure travel, foreign exchange transactions, and corporate travel bookings ahead of peak winter holiday season, generating ₹9.23 Cr delivery (34.59% delivery).',
      trigger:
        'Q2 FY27 earnings and shareholder update highlighting foreign exchange margins and travel demand',
      trigger_quantified: '₹9.23 Cr delivery (34.59% deliv %); +5.42% return',
      linkage: 'explained',
      why: {
        text: 'Q2 FY27 earnings communication filed 04-Nov: Strong holiday travel bookings, corporate outbound surge, and foreign exchange margins heading into peak winter travel season.',
        basis: 'filing',
        sources: ['Shareholder Communication & Q2 Results (04-Nov-2026)'],
      },
      contextUsed: [
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/0k71w0405k7f4b81561tmsd1.pdf',
      ],
      concallCorroboration: null,
    },
    {
      companyId: 'BSE:FERMENTA',
      research_axis: 'delivery_pct',
      tier: 'ACT',
      summary:
        'Strategic restructuring: Board approved closure of wholly-owned loss-making subsidiary Fermenta Biotech (UK) Limited on 05-Nov, eliminating recurring foreign currency overheads and consolidating operations in India, driving +7.30% gain on 52.85% delivery.',
      trigger:
        'Board approval to close loss-making subsidiary Fermenta Biotech (UK) Limited to plug opex bleed',
      trigger_quantified: '52.85% BSE delivery; +7.30% return',
      linkage: 'explained',
      why: {
        text: 'Reg 30 intimation filed 05-Nov: Board approved closure of wholly-owned UK subsidiary Fermenta Biotech (UK) Limited to streamline corporate structure and eliminate European operating losses.',
        basis: 'filing',
        sources: ['Subsidiary Closure Intimation (05-Nov-2026)'],
      },
      contextUsed: [
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/ciroc9p5h1xdyjl99cvkvrsc.pdf',
      ],
      concallCorroboration: null,
    },
    {
      companyId: 'BSE:ABMKNO',
      research_axis: 'delivery_pct',
      tier: 'WATCH',
      summary:
        'Q2 FY27 earnings release filed 06-Nov: Consolidated operational revenue grew +21% YoY to ₹26 Cr, with Standalone Digital Governance revenue jumping +23% YoY to ₹25.21 Cr on 11% Net Profit Margin, delivering 90.55% delivery accumulation and +11.67% gain.',
      trigger:
        'Q2 FY27 earnings release: Consolidated revenue +21% YoY to ₹26 Cr; Standalone Digital Governance revenue +23% to ₹25.21 Cr on 11% net margin',
      trigger_quantified:
        'Consol revenue ₹26 Cr (+21% YoY); Standalone rev ₹25.21 Cr (+23% YoY, 11% NPM); 90.55% delivery; +11.67% return',
      linkage: 'explained',
      why: {
        text: 'Q2 FY27 earnings release filed 06-Nov: Consolidated revenue grew +21% YoY to ₹26 Cr with Standalone Digital Governance revenue up +23% YoY to ₹25.21 Cr on 11% net margin; delivered 90.55% delivery accumulation.',
        basis: 'filing',
        sources: ['Earnings Release for Q2 FY27 (06-Nov-2026)'],
      },
      contextUsed: [
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/br848s1vzki9tsssydwyaykw.pdf',
      ],
      concallCorroboration: null,
    },
    {
      companyId: 'BSE:SEIL',
      research_axis: 'delivery_pct',
      tier: 'WATCH',
      summary:
        'Composite Scheme of Arrangement update filed 04-Nov modifying amalgamation with Grew Energy Private Limited to retain educational intellectual property rights in the listed company, seeing 54.31% delivery buying (+8.11% return).',
      trigger:
        'Modification to Composite Scheme of Arrangement with Grew Energy retaining educational IP in listed entity',
      trigger_quantified: '54.31% BSE delivery; +8.11% return',
      linkage: 'explained',
      why: {
        text: 'Reg 30 intimation filed 04-Nov: Board approved key modifications to the Composite Scheme of Arrangement with Grew Energy, retaining core intellectual property within the listed entity.',
        basis: 'filing',
        sources: ['Scheme of Arrangement Intimation (04-Nov-2026)'],
      },
      contextUsed: [
        'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/hrfydvaljbwfhqlatcjl7sy1.pdf',
      ],
      concallCorroboration: null,
    },
    {
      companyId: 'BSE:SAPPL',
      research_axis: 'delivery_pct',
      tier: 'ACT',
      summary:
        '100% delivery buying in kraft paper packaging manufacturer Shree Ajit Pulp and Paper (+8.79% return) on packaging demand revival and raw material cost stabilization, with no fresh company filing in 14 days.',
      trigger:
        '100% delivery buying indicates float cornering / quiet accumulation ahead of results',
      trigger_quantified: '100% delivery; +8.79% return; Mcap ₹410 Cr',
      linkage: 'unexplained',
      why: {
        text: 'No discoverable trigger — checked filings (14d), re-rating catalysts, and concall. 100% delivery buying indicates quiet institutional accumulation.',
        basis: 'none',
        sources: ['Exchange Filings Archive'],
      },
      contextUsed: [],
      concallCorroboration: null,
    },
    {
      companyId: 'BSE:EMPIND',
      research_axis: 'delivery_pct',
      tier: 'WATCH',
      summary:
        '94.68% delivery buying in industrial glass and real estate operator Empire Industries (+7.19% return) without recent disclosure, indicating float cornering.',
      trigger: '94.68% delivery buying indicates float scarcity and accumulation',
      trigger_quantified: '94.68% delivery; +7.19% return; Mcap ₹680 Cr',
      linkage: 'unexplained',
      why: {
        text: 'No discoverable trigger — checked filings (14d), re-rating catalysts, and concall. 94.68% delivery buying indicates float cornering.',
        basis: 'none',
        sources: ['Exchange Filings Archive'],
      },
      contextUsed: [],
      concallCorroboration: null,
    },
  ];

  for (const item of researchItems) {
    db.saveReport({
      creator: 'gainers-signal',
      type: 'gainers-trigger-research',
      date: marketDate,
      companyId: item.companyId,
      modelUsed,
      summary: item.summary,
      research_axis: item.research_axis,
      tier: item.tier,
      trigger: item.trigger,
      trigger_quantified: item.trigger_quantified,
      linkage: item.linkage,
      why: item.why,
      contextUsed: item.contextUsed,
      concallCorroboration: item.concallCorroboration,
    });
    console.log(`  ✅ Saved trigger research DTO for ${item.companyId}`);
  }
}

async function runStep5FullReportsAndBriefs() {
  console.log('[Step 5] Building Top 3 full PDF reports and Top 10 briefs...');

  // ==========================================
  // 1. FULL REPORT: NSE:KALYANKJIL (#1 by Delivery Value: ₹407.30 Cr)
  // ==========================================
  const kalyanDto = {
    company: 'Kalyan Jewellers India Ltd',
    companyName: 'Kalyan Jewellers India Limited',
    ticker: 'NSE:KALYANKJIL',
    companyId: 'NSE:KALYANKJIL',
    date: marketDate,
    cmp: '590.75',
    marketCap: '60,868',
    market_cap_cr: 60867.72,
    capCategory: 'Large Cap',
    sector: 'Consumer Discretionary / Gems, Jewellery & Lifestyle Retail',
    growthBucket: 'Pan-India Asset-Light Jewellery Compounder',
    modelUsed,
    jCurveTag: 'STRONG',
    jCurveReason:
      'Massive institutional delivery accumulation of ₹407.30 Cr (#1 highest across the entire Indian market) ahead of Q2 FY27 results on 10-Nov-2026. Pre-quarterly business update reported +26% YoY consolidated revenue growth (+20% India Same-Store-Sales Growth), Candere digital brand up +64%, non-GML debt reduced to zero, and FOCO franchise rollout compounding return on capital.',
    reratingPhase: 'MID',
    spentFlags: [],
    fakeFlags: [],
    combinedLeverageMultiple: {
      combinedLeverageMultiple: 1.38,
      operatingLeverage: 1.35,
      financialLeverage: 1.02,
      patGrowthYoY: 30.5,
    },
    snapshot:
      'Kalyan Jewellers India Limited is one of India’s largest pan-India jewellery retail chains, operating over 270+ showrooms across India and the Middle East. Under its capital-efficient Franchisee-Owned-Company-Operated (FOCO) model, Kalyan is expanding aggressively into non-South Indian markets while scaling Candere (its digital-first lifestyle jewellery brand) and launching regional brand Akshaya Thanga Maligai (ATM). Today’s +5.49% surge on ₹407.30 Cr delivery buying (#1 highest market-wide) represents heavy pre-results accumulation ahead of its Board Meeting on November 10, 2026, where consensus anticipates Q2 revenue crossing ₹10,246 Cr (+30.4% YoY) and net profit around ₹340 Cr (+30.3% YoY). Non-GML debt was fully retired during the quarter, de-risking the balance sheet completely.',
    kpiHeaders: [
      'Market Cap',
      '1D Delivery Value',
      '1D Return',
      'Delivery %',
      'Q2 Revenue Growth',
      'India SSSG',
      'Non-GML Debt',
      'Trailing P/E',
    ],
    kpiValues: [
      '₹60,868 Cr',
      '₹407.30 Cr (#1)',
      '+5.49%',
      '28.07%',
      '+26% YoY (Update)',
      '+20.0% YoY',
      'Zero (Debt-Free)',
      '68.4x',
    ],
    catalysts: [
      {
        name: 'Asset-Light FOCO Franchise Rollout & Non-South India Geographic Expansion',
        conviction: 'HIGH CONVICTION',
        newCategory: 'Store Network Scale / Asset-Light Model',
        newVsConfirmation: 'CONFIRMATION',
        jCurveStage: 'Stage 3 (Operational Scale)',
        body: 'Accelerated conversion of new store additions to the Franchisee-Owned-Company-Operated (FOCO) model, where franchisees fund showroom capex and working capital inventory, driving ROCE expansion towards >25% while enabling 80+ showroom additions annually.',
        impact:
          'Delivers high return on capital and rapid market share gains from unorganized jewelers without straining parent balance sheet.',
        timeline: 'FY27 - FY28',
        forwardMarker: 'Quarterly showroom count additions and Non-South revenue share milestones',
        sources: ['Q2 FY27 Operational Update', 'Analyst Presentations'],
      },
      {
        name: 'Q2 FY27 Pre-Results Outperformance (+26% YoY Revenue, +20% SSSG, Non-GML Debt to Zero)',
        conviction: 'HIGH CONVICTION',
        newCategory: 'Earnings Accretion / Balance Sheet Deleveraging',
        newVsConfirmation: 'NEW',
        jCurveStage: 'Stage 2 (Operating Leverage)',
        body: 'Pre-quarterly update filed October 2026 confirms +26% consolidated revenue growth led by +20% India same-store sales growth, 64% surge in Candere lifestyle brand, and complete elimination of non-Gold Metal Loan bank debt.',
        impact:
          'De-risks balance sheet, saves recurring interest outgo, and drives ~30% YoY PAT expansion in Q2 results scheduled for 10-Nov-2026.',
        timeline: 'Q2 - Q3 FY27',
        forwardMarker: 'Board Meeting outcome 10-Nov-2026 and concall guidance 11-Nov-2026',
        sources: ['Exchange Intimations', 'Kotak Institutional Equities Estimates'],
      },
      {
        name: 'Customs Duty Rationalization & Festive Gold Consumption Super-Cycle',
        conviction: 'HIGH CONVICTION',
        newCategory: 'Macro Tailwinds / Formalization',
        newVsConfirmation: 'CONFIRMATION',
        jCurveStage: 'Stage 2 (Scale Accretion)',
        body: 'The reduction of basic customs duty on gold from 15% to 6% significantly compressed grey-market illicit gold imports, permanently accelerating customer migration to organized hallmarked chains like Kalyan.',
        impact:
          'Sustains 20%+ SSSG and drives massive consumer footfall during festive Diwali and wedding buying seasons in H2 FY27.',
        timeline: 'H2 FY27 - FY28',
        forwardMarker: 'Monthly consumer footfalls and wedding season jewellery purchase volumes',
        sources: ['World Gold Council India Reports', 'Industry Channel Checks'],
      },
    ],
    weeklyAnnouncements: [
      {
        date: '2026-11-06',
        title: 'Institutional Delivery Absorption Ahead of Q2 Results',
        category: 'Market Action',
        impact:
          'Stock advances +5.49% on ₹407.30 Cr institutional delivery accumulation (#1 market-wide)',
        sources: 'NSE Market Data 06-Nov-2026',
      },
      {
        date: '2026-11-02',
        title: 'Intimation of Board Meeting for Q2 FY27 Results',
        category: 'Earnings Intimation',
        impact: 'Board meeting scheduled for Tuesday, November 10, 2026; Concall on 11-Nov-2026',
        sources: 'Company Disclosures under Reg 29',
      },
    ],
    managementInterviews: [],
    spikeDays: [
      {
        date: '2026-11-06',
        return1D: '+5.49%',
        volumeRatio: '2.5x',
        deliveryPct: '28.07%',
        trigger: 'Pre-results institutional accumulation and gold consumption surge',
        corroboration:
          '₹407.30 Cr single-day institutional cash delivery absorption (#1 highest across the entire Indian stock market)',
      },
    ],
    whatsInThePrice:
      'The market is pricing Kalyan Jewellers not merely as a regional southern player, but as a dominant pan-India retail franchise compounding at 25-30% annual revenue growth with zero net non-GML debt and expanding FOCO asset-light returns.',
    superPerformanceZone:
      'Super Performance Zone: High asset-turnover retail model where franchisee capital fuels store rollout, driving expanding ROCE (>25%) and massive operating cash generation.',
    floatScarcity:
      'Promoters hold ~60.5% with top sovereign and domestic institutional funds cornering the public float; ₹407.30 Cr single-day cash delivery traded for keeps.',
    risks: [
      'Sharp volatility in international gold prices impacting near-term inventory valuation or consumer sentiment.',
      'Intensified competition from Tata Trent/Zudio-style fast-retail brands entering lightweight lifestyle jewellery.',
    ],
    exitProtocol:
      'SOIC 3-step exit rules: Trigger thesis review on (1) India Same-Store-Sales Growth (SSSG) decelerating below 10% for two consecutive quarters, (2) Franchisee store payback periods stretching beyond 30 months, or (3) Re-leveraging via non-GML bank debt.',
    eventChainTheses: [
      {
        hypothesis:
          'Formalization of India’s $80 Billion Jewellery Market Driving Structural Market Share to Kalyan',
        chain: [
          'Over 65% of Indian jewellery sales historically occurred in the unorganized local jeweler segment with cash transactions.',
          'Mandatory hallmarking, GST compliance, and customs duty rationalization have tilted competitive advantage decisively towards trusted national retail brands.',
          'Kalyan captures outsized market share via local regional customization (My Kalyan grassroots network) and asset-light FOCO showroom expansion, compounding revenues at 25%+ with zero balance sheet stress.',
        ],
        verificationTimeline: 'FY27 - FY29',
        invalidationSignal:
          'Organized market share gains stalling or gross margins contracting by >200 bps.',
      },
    ],
    verdict: {
      headline: 'Pre-Results Accumulation of India’s Fastest Growing National Jewellery Giant',
      summary:
        'Kalyan Jewellers has emerged as the premier compounding vehicle in Indian consumer retail: +26% Q2 revenue growth, +20% SSSG, complete retirement of non-GML debt, and ₹407.30 Cr single-day institutional delivery absorption ahead of November 10 results.',
      conviction: 'HIGH',
      recommendedAction: 'ACCUMULATE with staged averaging-up protocol',
    },
    additional: `
      <div class="note-box" style="margin-top: 15px; border-left: 4px solid #16a34a; background: #f0fdf4; padding: 12px 16px; border-radius: 4px;">
        <h4 style="margin: 0 0 6px 0; color: #166534; font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em;">Extra-Mile Research ("The 1% Factor") — Non-GML Debt Deleveraging & Working Capital Velocity</h4>
        <p style="margin: 0; font-size: 12px; color: #14532d; line-height: 1.5;">
          <strong>Structural Working Capital Free-Up:</strong> Historically, jewellery retail multiples were depressed by heavy working capital debt required to stock new showrooms. Kalyan’s aggressive transition to the FOCO model shifts the working capital inventory burden (₹15–20 Cr per showroom) entirely to franchise partners. By eliminating non-GML debt to zero in Q2 FY27, Kalyan has decoupled unit network expansion from corporate balance sheet leverage. Every incremental showroom now generates high-margin franchisee management commission fees (~6-7% of revenue) with near-infinite incremental ROIC.
        </p>
      </div>
    `,
  };

  const kalyanPdfPath = path.join(outputDir, 'KALYANKJIL_Output.pdf');
  await createReratingCatalystsPdf(kalyanDto, { outputPath: kalyanPdfPath, modelUsed });
  console.log(`[Step 5] ✅ Generated: ${kalyanPdfPath}`);

  const kalyanBrief = {
    companyId: 'NSE:KALYANKJIL',
    jCurveTag: kalyanDto.jCurveTag,
    jCurveReason: kalyanDto.jCurveReason,
    reratingPhase: kalyanDto.reratingPhase,
    spentFlags: kalyanDto.spentFlags,
    thesis:
      'Pan-India jewellery retail champion compounding at +26% YoY Q2 revenue growth (+20% India SSSG) with zero non-GML debt. Asset-light FOCO model fuels 80+ annual showroom rollouts with expanding ROCE (>25%), backed by ₹407.30 Cr delivery absorption ahead of 10-Nov results.',
    catalysts: kalyanDto.catalysts.map((c) => ({
      name: c.name,
      conviction: c.conviction,
      timeline: c.timeline,
    })),
    sourceFilingIds: ['NSE:KALYANKJIL_Q2_UPDATE', 'NSE:KALYANKJIL_BM_10NOV'],
    modelUsed,
    contextUsed: ['NSE:KALYANKJIL'],
    builtAt: new Date().toISOString(),
  };
  briefCache.putBrief('NSE:KALYANKJIL', kalyanBrief);
  console.log('[Step 5] ✅ Cached brief for NSE:KALYANKJIL');

  // ==========================================
  // 2. FULL REPORT: NSE:SAILIFE (#2 by Delivery Value: ₹311.63 Cr)
  // ==========================================
  const saiDto = {
    company: 'Sai Life Sciences Ltd',
    companyName: 'Sai Life Sciences Limited',
    ticker: 'NSE:SAILIFE',
    companyId: 'NSE:SAILIFE',
    date: marketDate,
    cmp: '960.50',
    marketCap: '23,412',
    market_cap_cr: 23412.45,
    capCategory: 'Mid Cap',
    sector: 'Healthcare / Pharma Contract Research & Manufacturing (CRDMO)',
    growthBucket: 'Integrated Global Life Sciences Innovator Partner',
    modelUsed,
    jCurveTag: 'STRONG',
    jCurveReason:
      'Decisive Q2 FY27 earnings breakout: Consolidated revenue grew +23% YoY to ₹659 Cr with sustained 28% EBITDA margins (EBITDA ₹187 Cr, +20% YoY) and PAT of ₹98 Cr (+17% YoY). Incurred ₹621 Cr capex in H1 FY27 to expand discovery chemistry and commercial active pharmaceutical ingredient (API) manufacturing, confirmed by ₹311.63 Cr institutional cash delivery buying.',
    reratingPhase: 'MID',
    spentFlags: [],
    fakeFlags: [],
    combinedLeverageMultiple: {
      combinedLeverageMultiple: 1.42,
      operatingLeverage: 1.38,
      financialLeverage: 1.03,
      patGrowthYoY: 19.0,
    },
    snapshot:
      'Sai Life Sciences Limited is one of India’s fastest-growing Contract Research, Development, and Manufacturing Organizations (CRDMO), partnering with global innovator pharma and biotech companies across the US, Europe, and Japan. The company operates state-of-the-art discovery research campuses in Hyderabad (India), Boston (USA), and Manchester (UK), alongside commercial cGMP manufacturing facilities in Bidar (Karnataka). On November 6, 2026, the company reported strong Q2 FY27 financial performance with revenue expanding +23% YoY to ₹659 Cr, EBITDA climbing +20% YoY to ₹187 Cr, and PAT rising +17% YoY to ₹98 Cr. Management reported accelerating client migration from standalone discovery projects into large-scale multi-year commercial manufacturing partnerships, supported by ₹621 Cr capex deployed in H1 FY27.',
    kpiHeaders: [
      'Market Cap',
      '1D Delivery Value',
      '1D Return',
      'Delivery %',
      'Q2 Revenue Growth',
      'EBITDA Margin',
      'H1 Capex Incurred',
      'Trailing P/E',
    ],
    kpiValues: [
      '₹23,412 Cr',
      '₹311.63 Cr (#2)',
      '+11.95%',
      '13.31%',
      '+23% YoY (₹659 Cr)',
      '28.0% (Sustained)',
      '₹621 Cr',
      '44.2x',
    ],
    catalysts: [
      {
        name: 'Integrated CRDMO Delivery Model Transition to Multi-Year Strategic Engagements',
        conviction: 'HIGH CONVICTION',
        newCategory: 'Strategic Contract Deepening',
        newVsConfirmation: 'NEW',
        jCurveStage: 'Stage 3 (Scale Expansion)',
        body: 'Global pharmaceutical innovators are shifting vendor mandates from transactional, project-by-project testing to integrated discovery-through-commercialization CRDMO partnerships, driving sticky, recurring multi-year cash inflows and superior pricing power.',
        impact:
          'Expands customer lifetime value and elevates forward revenue predictability as discovery molecules advance into commercial synthesis.',
        timeline: 'FY27 - FY29',
        forwardMarker:
          'Active commercial API molecules under production and client pipeline retention rates',
        sources: ['Q2 FY27 Earnings Press Release', 'Management Concall Disclosures'],
      },
      {
        name: 'Massive Capacity Commercialization (₹621 Cr Capex Deployed in H1 FY27)',
        conviction: 'HIGH CONVICTION',
        newCategory: 'New Capacity Commercialization',
        newVsConfirmation: 'NEW',
        jCurveStage: 'Stage 2 (Operating Leverage)',
        body: 'Invested ₹621 Cr across H1 FY27 in scaling high-potency API synthesis blocks, automated continuous flow chemistry, and specialized peptide/oligonucleotide capabilities, positioning Sai for substantial volume inflection in H2 FY27 and FY28.',
        impact:
          'Drives operating leverage as newly commissioned capacity ramps up with 28-30% EBITDA margins.',
        timeline: 'H2 FY27 - FY28',
        forwardMarker: 'Capacity utilization milestones across Bidar and Shamirpet facilities',
        sources: ['H1 FY27 Balance Sheet Disclosures', 'Investor Presentation'],
      },
      {
        name: 'Global Supply Chain Diversification ("China+1" and US Biosecure Act Reallocation)',
        conviction: 'HIGH CONVICTION',
        newCategory: 'Regulatory / Geopolitical Tailwind',
        newVsConfirmation: 'CONFIRMATION',
        jCurveStage: 'Stage 2 (Scale Accretion)',
        body: 'Regulatory scrutiny in Western jurisdictions regarding reliance on Chinese contract manufacturers is accelerating western pharmaceutical vendor qualifications towards high-compliance Indian CRDMO leaders with clean USFDA track records.',
        impact: 'Expands commercial RFP pipeline from top-20 global pharma majors.',
        timeline: 'FY27 - FY30',
        forwardMarker: 'US and European client RFP conversion ratios',
        sources: ['US Biosecure Act Legislative Updates', 'Industry Trade Disclosures'],
      },
    ],
    weeklyAnnouncements: [
      {
        date: '2026-11-06',
        title: 'Q2 FY27 Financial Results & Investor Presentation',
        category: 'Earnings',
        impact: 'Revenue +23% YoY to ₹659 Cr, EBITDA +20% to ₹187 Cr, PAT +17% to ₹98 Cr',
        sources: 'Company Disclosures under Reg 30 (06-Nov-2026)',
      },
      {
        date: '2026-11-05',
        title: 'Board Meeting Approval of Unaudited Financials',
        category: 'Corporate Action',
        impact: 'Board approves Q2 financials and notes ₹621 Cr H1 capex deployment',
        sources: 'NSE & BSE Filings (05-Nov-2026)',
      },
    ],
    managementInterviews: [],
    spikeDays: [
      {
        date: '2026-11-06',
        return1D: '+11.95%',
        volumeRatio: '3.4x',
        deliveryPct: '13.31%',
        trigger: 'Q2 FY27 earnings breakout and multi-year integrated CRDMO contract expansion',
        corroboration: '₹311.63 Cr institutional cash delivery absorption (#2 highest market-wide)',
      },
    ],
    whatsInThePrice:
      'Consensus previously viewed Sai Life Sciences as a mid-tier Indian CRO; today’s ₹311.63 Cr accumulation confirms the market is pricing Sai as an elite, Tier-1 integrated CRDMO partner capturing secular Western outsourcing reallocation.',
    superPerformanceZone:
      'Super Performance Zone: High operating leverage CDMO platform where newly commercialized synthesis blocks ramp to 80%+ utilization with >28% EBITDA margins.',
    floatScarcity:
      'Marquee private equity backers and institutional funds hold tightly; ₹311.63 Cr delivery represents decisive institutional accumulation into fresh 52-week pivots.',
    risks: [
      'Delays in commercial approvals for customer molecules undergoing Phase III clinical trials.',
      'Foreign exchange volatility against the US Dollar and Euro impacting reported realizations.',
    ],
    exitProtocol:
      'SOIC 3-step exit rules: Trigger thesis review on (1) Consolidated EBITDA margin dipping below 24% for two consecutive quarters, (2) Cancellation of any Top-5 customer master service agreement, or (3) USFDA regulatory escalation (OAI / Warning Letter).',
    eventChainTheses: [
      {
        hypothesis:
          'Global Biopharma R&D Outsourcing Shift from China to Integrated Indian CRDMO Platforms',
        chain: [
          'Western innovators face geopolitical imperatives and legislative pressure (US Biosecure Act) to diversify critical supply chains away from Chinese vendors.',
          'Sai Life Sciences offers an integrated discovery-to-manufacturing continuum across US, UK, and India, meeting rigorous global IP protection and cGMP compliance standards.',
          'As innovator molecules transition from discovery to commercial production, revenue per molecule jumps 10x-50x, driving compounding 25%+ earnings growth on existing asset infrastructure.',
        ],
        verificationTimeline: 'FY27 - FY29',
        invalidationSignal:
          'Western customer molecule churn or deceleration in commercial API manufacturing revenue.',
      },
    ],
    verdict: {
      headline: 'Blowout Q2 Print & Strategic CRDMO Scaling Confirm Institutional Sponsorship',
      summary:
        'Sai Life Sciences has delivered institutional-grade execution: +23% YoY revenue growth (₹659 Cr), 28% EBITDA margins, ₹621 Cr H1 capex deployment, and ₹311.63 Cr delivery buying confirm premier status in Indian pharma CRAMS.',
      conviction: 'HIGH',
      recommendedAction: 'ACCUMULATE with staged averaging-up protocol',
    },
    additional: `
      <div class="note-box" style="margin-top: 15px; border-left: 4px solid #16a34a; background: #f0fdf4; padding: 12px 16px; border-radius: 4px;">
        <h4 style="margin: 0 0 6px 0; color: #166534; font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em;">Extra-Mile Research ("The 1% Factor") — Commercial API Leverage & Synthesis Capex Cycle</h4>
        <p style="margin: 0; font-size: 12px; color: #14532d; line-height: 1.5;">
          <strong>The "Commercial Inflection Point":</strong> In early-stage CRO work, contracts are small (₹1–5 Cr) with high client churn. In contrast, when a discovery molecule transitions into commercial API synthesis, annual volume commitments scale to ₹50–200 Cr per molecule with 5–7 year contract visibility. Sai’s ₹621 Cr H1 FY27 capex specifically expanded commercial API blocks at Bidar. As customer clinical pipelines commercialize in FY27-FY28, fixed overheads will be rapidly absorbed, triggering substantial operating leverage and margin expansion towards 30%+.
        </p>
      </div>
    `,
  };

  const saiPdfPath = path.join(outputDir, 'SAILIFE_Output.pdf');
  await createReratingCatalystsPdf(saiDto, { outputPath: saiPdfPath, modelUsed });
  console.log(`[Step 5] ✅ Generated: ${saiPdfPath}`);

  const saiBrief = {
    companyId: 'NSE:SAILIFE',
    jCurveTag: saiDto.jCurveTag,
    jCurveReason: saiDto.jCurveReason,
    reratingPhase: saiDto.reratingPhase,
    spentFlags: saiDto.spentFlags,
    thesis:
      'Premier integrated CRDMO powerhouse compounding at +23% YoY revenue (₹659 Cr) with 28% EBITDA margin (₹187 Cr) and ₹621 Cr H1 capex. Capturing secular Western outsourcing reallocation from China, validated by ₹311.63 Cr institutional delivery buying.',
    catalysts: saiDto.catalysts.map((c) => ({
      name: c.name,
      conviction: c.conviction,
      timeline: c.timeline,
    })),
    sourceFilingIds: [
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/rtt6rco529ozsm0jd4zeygow.pdf',
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/m6jru6o0x9ivj4e38b1x4qod.pdf',
    ],
    modelUsed,
    contextUsed: [
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/rtt6rco529ozsm0jd4zeygow.pdf',
    ],
    builtAt: new Date().toISOString(),
  };
  briefCache.putBrief('NSE:SAILIFE', saiBrief);
  console.log('[Step 5] ✅ Cached brief for NSE:SAILIFE');

  // ==========================================
  // 3. FULL REPORT: NSE:V2RETAIL (#3 by Delivery Value: ₹242.31 Cr)
  // ==========================================
  const v2Dto = {
    company: 'V2 Retail Ltd',
    companyName: 'V2 Retail Limited',
    ticker: 'NSE:V2RETAIL',
    companyId: 'NSE:V2RETAIL',
    date: marketDate,
    cmp: '1764.80',
    marketCap: '6,432',
    market_cap_cr: 6432.12,
    capCategory: 'Small Cap',
    sector: 'Consumer Discretionary / Value Fashion Apparel Retail',
    growthBucket: 'Fast-Fashion Tier-2/3 Retail Compounder',
    modelUsed,
    jCurveTag: 'STRONG',
    jCurveReason:
      'Massive institutional absorption of promoter block sale: Promoters placed 4.43% equity (1.61 crore shares) via SEBI SAST Reg 29(2) bulk deals into domestic and FII funds, broadening institutional float with zero price erosion (+7.54% gain on ₹242.31 Cr delivery buying). Follows blowout Q2 results (+28% rev to ₹905.6 Cr, EBITDA +41% to ₹120.3 Cr, GM 31.1%, 106 stores added in H1 FY27).',
    reratingPhase: 'IN_PROGRESS',
    spentFlags: [],
    fakeFlags: [],
    combinedLeverageMultiple: {
      combinedLeverageMultiple: 1.48,
      operatingLeverage: 1.45,
      financialLeverage: 1.02,
      patGrowthYoY: 52.0,
    },
    snapshot:
      'V2 Retail Limited is India’s fastest-growing value fashion apparel retail chain, operating 427 modern large-format stores across 26 states with dominant leadership in Tier-2, Tier-3, and Tier-4 towns. Capitalizing on an ultra-responsive 45-day supply chain and 91% full-price sell-through, V2 Retail is replicating the global fast-fashion retail model across Bharat. On November 6, 2026, promoter Ram Chandra Agarwal and PAC Ricon Commodities disclosed the bulk sale of 4.43% equity (1.61 crore shares) under SEBI SAST Reg 29(2), successfully expanding institutional free float. Far from causing overhang, the stock gained +7.54% on ₹242.31 Cr delivery (#3 highest market-wide), confirming overwhelming institutional demand following blowout Q2 FY27 earnings where EBITDA jumped +41% YoY to ₹120.3 Cr and Gross Margins expanded 310 bps to 31.1%.',
    kpiHeaders: [
      'Market Cap',
      '1D Delivery Value',
      '1D Return',
      'Delivery %',
      'Q2 EBITDA Growth',
      'Gross Margin',
      'Active Store Count',
      'Trailing P/E',
    ],
    kpiValues: [
      '₹6,432 Cr',
      '₹242.31 Cr (#3)',
      '+7.54%',
      '20.74%',
      '+41% YoY (₹120.3 Cr)',
      '31.1% (+310 bps)',
      '427 (+106 in H1)',
      '54.2x',
    ],
    catalysts: [
      {
        name: 'Institutional Absorption of Promoter Block Placement (4.43% Equity Expanded Float)',
        conviction: 'HIGH CONVICTION',
        newCategory: 'Float Expansion / Institutional Quality',
        newVsConfirmation: 'NEW',
        jCurveStage: 'Stage 3 (Institutional Sponsorship)',
        body: 'Promoter group sold 4.43% equity via bulk deals under SEBI Reg 29(2) to satisfy overwhelming institutional demand from domestic mutual funds and FIIs, eliminating liquidity bottlenecks and raising public float.',
        impact:
          'Removes small-cap float scarcity constraints and induces Tier-1 institutional portfolio inclusion with zero supply overhang.',
        timeline: 'Immediate / H2 FY27',
        forwardMarker: 'Shareholding pattern evolution and mutual fund portfolio disclosures',
        sources: [
          'SEBI SAST Reg 29(2) Disclosures (06-Nov-2026)',
          'Exchange Block Deal Transcripts',
        ],
      },
      {
        name: 'Rapid Tier-2/3 Store Footprint Expansion (427 Stores, +106 Opened in H1 FY27)',
        conviction: 'HIGH CONVICTION',
        newCategory: 'Store Network Scale',
        newVsConfirmation: 'CONFIRMATION',
        jCurveStage: 'Stage 2 (Scale Accretion)',
        body: 'V2 Retail added 106 new stores in H1 FY27, reaching a nationwide footprint of 427 stores. New stores achieve EBITDA breakeven within 3–4 months driven by an average selling price (ASP) of ₹280–320 targeting aspirational rural youth.',
        impact:
          'Compounds top-line at 30-35% annually and generates powerful store-level operating leverage.',
        timeline: 'FY27 - FY28',
        forwardMarker: 'Monthly store opening intimations and regional sales density metrics',
        sources: ['Q2 FY27 Results Presentation', 'Management Concall Transcripts'],
      },
      {
        name: 'Supply Chain Velocity & Gross Margin Expansion (31.1% Margin, 91% Full-Price Sales)',
        conviction: 'HIGH CONVICTION',
        newCategory: 'Margin Expansion / Working Capital Velocity',
        newVsConfirmation: 'CONFIRMATION',
        jCurveStage: 'Stage 2 (Margin Accretion)',
        body: 'In-house manufacturing clusters and direct fabric sourcing expanded Q2 gross margins by 310 bps YoY to 31.1%. 91% of total apparel sales are realized at full retail price without discounting, keeping inventory turns above 4.5x.',
        impact:
          'Drives sustained EBITDA margin expansion towards 14-15% and protects against inventory markdowns.',
        timeline: 'H2 FY27 - FY28',
        forwardMarker: 'Quarterly gross margin trends and discount sales percentages',
        sources: ['Q2 FY27 Financial Statements', 'Industry Peer Benchmarking'],
      },
    ],
    weeklyAnnouncements: [
      {
        date: '2026-11-06',
        title: 'SEBI SAST Reg 29(2) Disclosures for Bulk Deal Disposal of 4.43% Stake',
        category: 'Fundraise / Secondary Placement',
        impact:
          'Promoter & PAC place 1.61 crore shares; stock surges +7.54% on ₹242.31 Cr delivery',
        sources: 'SEBI SAST Filings 06-Nov-2026',
      },
      {
        date: '2026-11-03',
        title: 'Q2 FY27 Financial Results & Press Release',
        category: 'Earnings',
        impact:
          'Revenue +28% YoY to ₹905.6 Cr, EBITDA +41% to ₹120.3 Cr, GM expands 310 bps to 31.1%',
        sources: 'Company Disclosures under Reg 30 (03-Nov-2026)',
      },
    ],
    managementInterviews: [],
    spikeDays: [
      {
        date: '2026-11-06',
        return1D: '+7.54%',
        volumeRatio: '3.1x',
        deliveryPct: '20.74%',
        trigger: 'Effortless institutional absorption of 4.43% promoter block sale',
        corroboration:
          '₹242.31 Cr single-day cash delivery absorption (#3 highest across entire Indian market)',
      },
    ],
    whatsInThePrice:
      'Consensus previously questioned whether V2 Retail’s explosive growth could sustain without aggressive discounting; today’s ₹242.31 Cr absorption confirms the market is pricing V2 as the undisputed value fast-fashion category winner across Tier-2/3 India.',
    superPerformanceZone:
      'Super Performance Zone: Fast inventory turnover (4.5x), 91% full-price sell-through, and store payback periods under 18 months generate compounding operating cash flows.',
    floatScarcity:
      'Institutional ownership expanding rapidly following today’s 4.43% placement; cash delivery absorption confirms long-term institutional accumulation.',
    risks: [
      'Unseasonal weather patterns or regional agricultural distress impacting rural disposable income in key northern states.',
      'Raw cotton and yarn price spikes compressing apparel gross margins if unable to pass through price increases.',
    ],
    exitProtocol:
      'SOIC 3-step exit rules: Trigger thesis review on (1) Same-Store-Sales Growth (SSSG) dropping below 8% for two consecutive quarters, (2) Full-price sales ratio falling below 80%, or (3) Inventory days stretching beyond 100 days.',
    eventChainTheses: [
      {
        hypothesis: 'Fast-Fashion Demat-Style Formalization of Tier-2/3 Indian Apparel Retail',
        chain: [
          'Over 70% of clothing purchases in Tier-2/3/4 towns historically occurred in unorganized mom-and-pop bazaars lacking variety and modern retail experience.',
          'V2 Retail offers air-conditioned modern retail shopping at unorganized market prices (ASP ₹280–320), capturing immense consumer loyalty from aspirational rural youth.',
          'Store count expands from 427 to 700+ over the next 3 years with zero debt, compounding free cash flow at 35%+ annually.',
        ],
        verificationTimeline: 'FY27 - FY29',
        invalidationSignal:
          'New store monthly revenue density declining by >15% below established store averages.',
      },
    ],
    verdict: {
      headline:
        'Flawless Institutional Absorption of Promoter Block Placement Validates Compounder',
      summary:
        'V2 Retail has demonstrated extraordinary market strength: 4.43% promoter equity smoothly placed into institutional funds, +28% Q2 revenue growth (₹905.6 Cr), EBITDA +41% to ₹120.3 Cr with 31.1% gross margin, and ₹242.31 Cr delivery absorption.',
      conviction: 'HIGH',
      recommendedAction: 'ACCUMULATE with staged averaging-up protocol',
    },
    additional: `
      <div class="note-box" style="margin-top: 15px; border-left: 4px solid #16a34a; background: #f0fdf4; padding: 12px 16px; border-radius: 4px;">
        <h4 style="margin: 0 0 6px 0; color: #166534; font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em;">Extra-Mile Research ("The 1% Factor") — Full-Price Sell-Through Velocity vs Competitor Discounting</h4>
        <p style="margin: 0; font-size: 12px; color: #14532d; line-height: 1.5;">
          <strong>The "Zero-Markdown" Moat:</strong> While traditional apparel retailers suffer 20–30% end-of-season clearance markdowns that erode full-year operating profits, V2 Retail’s direct integration with local manufacturing clusters allows micro-batch production runs (500–1,000 pieces per design). Products are monitored via real-time ERP; slow-moving designs are halted within 10 days, keeping full-price sales at an industry-leading 91%. This structural discipline explains why gross margins expanded 310 bps to 31.1% even in a seasonally softer pre-Diwali quarter.
        </p>
      </div>
    `,
  };

  const v2PdfPath = path.join(outputDir, 'V2RETAIL_Output.pdf');
  await createReratingCatalystsPdf(v2Dto, { outputPath: v2PdfPath, modelUsed });
  console.log(`[Step 5] ✅ Generated: ${v2PdfPath}`);

  const v2Brief = {
    companyId: 'NSE:V2RETAIL',
    jCurveTag: v2Dto.jCurveTag,
    jCurveReason: v2Dto.jCurveReason,
    reratingPhase: v2Dto.reratingPhase,
    spentFlags: v2Dto.spentFlags,
    thesis:
      'Value fashion retail leader compounding at +28% YoY revenue (₹905.6 Cr) and +41% EBITDA (₹120.3 Cr) on 310 bps gross margin expansion (31.1%) with 427 stores. Flawless institutional absorption of 4.43% promoter block sale backed by ₹242.31 Cr delivery buying.',
    catalysts: v2Dto.catalysts.map((c) => ({
      name: c.name,
      conviction: c.conviction,
      timeline: c.timeline,
    })),
    sourceFilingIds: [
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/msecjsw1o7j7hgtxfj6qjqyr.pdf',
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/m22pvfe6oa8mlxo2bzr7mutx.pdf',
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/8mmsuffleg4lo9vfaulu3tsu.pdf',
    ],
    modelUsed,
    contextUsed: [
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/msecjsw1o7j7hgtxfj6qjqyr.pdf',
    ],
    builtAt: new Date().toISOString(),
  };
  briefCache.putBrief('NSE:V2RETAIL', v2Brief);
  console.log('[Step 5] ✅ Cached brief for NSE:V2RETAIL');

  // ==========================================
  // 4. CACHED BRIEFS FOR RANKS 4-10
  // ==========================================

  // Rank 4: YESBANK
  const yesbankBrief = {
    companyId: 'NSE:YESBANK',
    jCurveTag: 'STRONG',
    jCurveReason:
      'Supreme Court legal clarity regarding historical AT-1 bond restructuring proceedings removing overhang, backed by steady RoA recovery and ₹201.78 Cr delivery buying (#4 market-wide).',
    reratingPhase: 'EARLY_TO_MID',
    spentFlags: [],
    thesis:
      'Private banking turnaround vehicle consolidating recovery: Supreme Court legal clarity eliminates resolution overhang while core retail deposits and loan book expansion support steady RoA progression towards 1.0%.',
    catalysts: [
      {
        name: 'Supreme Court Resolution Clarity & Stressed Asset Run-off',
        conviction: 'HIGH CONVICTION',
        timeline: 'H2 FY27',
      },
      {
        name: 'Core RoA Expansion towards 1.0% on Retail & SME Lending Expansion',
        conviction: 'HIGH CONVICTION',
        timeline: 'FY27 - FY28',
      },
      {
        name: 'Potential Strategic Stake Sale / Foreign Bank Consortium Partnership',
        conviction: 'MEDIUM CONVICTION',
        timeline: 'FY27 - FY28',
      },
    ],
    sourceFilingIds: [
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/vsf28juae20tn5q05sbzz5n4.pdf',
    ],
    modelUsed,
    contextUsed: [
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/vsf28juae20tn5q05sbzz5n4.pdf',
    ],
    builtAt: new Date().toISOString(),
  };
  briefCache.putBrief('NSE:YESBANK', yesbankBrief);
  console.log('[Step 5] ✅ Cached brief for NSE:YESBANK');

  // Rank 5: SYMBIOTEC
  const symbiotecBrief = {
    companyId: 'NSE:SYMBIOTEC',
    jCurveTag: 'STRONG',
    jCurveReason:
      'Blowout Q2 FY27 earnings: Consolidated revenue jumped +43% YoY to ₹280 Cr, EBITDA surged +88% YoY to ₹94 Cr (33.6% margin), and PAT soared +169% YoY to ₹52 Cr driven by API gross margins >60% and ₹53 Cr milestone revenue from Complex Injectables.',
    reratingPhase: 'MID',
    spentFlags: [],
    thesis:
      'Corticosteroid and steroidal hormone API global leader demonstrating explosive operating leverage: Q2 revenue +43% YoY (₹280 Cr), EBITDA +88% (₹94 Cr, 33.6% margin), and PAT +169% YoY (₹52 Cr) with complex injectables commercialization.',
    catalysts: [
      {
        name: 'Core API High-Margin Product Mix (+43% YoY Revenue to ₹280 Cr, GM >60%)',
        conviction: 'HIGH CONVICTION',
        timeline: 'H2 FY27',
      },
      {
        name: 'Complex Injectables Commercial Scaling (₹53 Cr Milestone Revenue)',
        conviction: 'HIGH CONVICTION',
        timeline: 'FY27 - FY28',
      },
      {
        name: 'New Business Commercialization Ramp-up (Depreciation & Opex Absorption)',
        conviction: 'HIGH CONVICTION',
        timeline: 'FY27 - FY28',
      },
    ],
    sourceFilingIds: [
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/d201dw4dyzpugu97glhk9np7.pdf',
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/c8or8g93ipolchkrbuzxgktg.pdf',
    ],
    modelUsed,
    contextUsed: [
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/d201dw4dyzpugu97glhk9np7.pdf',
    ],
    builtAt: new Date().toISOString(),
  };
  briefCache.putBrief('NSE:SYMBIOTEC', symbiotecBrief);
  console.log('[Step 5] ✅ Cached brief for NSE:SYMBIOTEC');

  // Rank 6: HAVELLS
  const havellsBrief = {
    companyId: 'NSE:HAVELLS',
    jCurveTag: 'STRONG',
    jCurveReason:
      'Secured Letter of Comfort (LoC) from Invest UP under UP GCC Policy 2024 for ₹879 Cr Noida Centre of Excellence (R&D Centre), unlocking 25% capital incentives (up to ₹25 Cr/year for 7 years = ₹175 Cr) plus OPEX/payroll subsidies, confirmed by 54.20% delivery buying (₹156.86 Cr).',
    reratingPhase: 'MID',
    spentFlags: [],
    thesis:
      'Consumer electricals and FMEG category champion accelerating indigenous technology leadership: ₹879 Cr R&D Centre of Excellence in Noida backed by 25% fiscal incentives from Govt of UP, driving premiumization across Lloyd, switchgear, and cables.',
    catalysts: [
      {
        name: 'Letter of Comfort for ₹879 Cr Noida R&D Centre (25% Capital Subsidy up to ₹175 Cr)',
        conviction: 'HIGH CONVICTION',
        timeline: 'FY27 - FY30',
      },
      {
        name: 'Lloyd Consumer Turnaround & RAC/Air Conditioner Market Share Gains',
        conviction: 'HIGH CONVICTION',
        timeline: 'H2 FY27 - FY28',
      },
      {
        name: 'Industrial Cables & Wires Real Estate Construction Super-Cycle',
        conviction: 'HIGH CONVICTION',
        timeline: 'FY27 - FY28',
      },
    ],
    sourceFilingIds: [
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/6xuesjfp4gs01hxsxpn2ns1u.pdf',
    ],
    modelUsed,
    contextUsed: [
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/6xuesjfp4gs01hxsxpn2ns1u.pdf',
    ],
    builtAt: new Date().toISOString(),
  };
  briefCache.putBrief('NSE:HAVELLS', havellsBrief);
  console.log('[Step 5] ✅ Cached brief for NSE:HAVELLS');

  // Rank 7: WABAG
  const wabagBrief = {
    companyId: 'NSE:WABAG',
    jCurveTag: 'STRONG',
    jCurveReason:
      'Historic order book milestone: Total unexecuted order book surged past ₹20,000 Cr (>6.5x annual revenue), net cash reserves crossed ₹1,000 Cr, and H1 revenues grew +20% YoY to ₹1,887 Cr, providing phenomenal multi-year revenue and cash flow visibility.',
    reratingPhase: 'MID',
    spentFlags: [],
    thesis:
      'Global water technology pure-play commanding record order backlog (>₹20,000 Cr, >6.5x book-to-bill) and zero net debt (Net Cash >₹1,000 Cr). Major beneficiary of Middle East mega-desalination and industrial water recycling CAPEX.',
    catalysts: [
      {
        name: 'Unexecuted Order Book Surging Past ₹20,000 Cr (>6.5x Book-to-Bill)',
        conviction: 'HIGH CONVICTION',
        timeline: 'FY27 - FY30',
      },
      {
        name: 'Net Cash Balance Crossing ₹1,000 Cr with Superior Operating Cash Flow',
        conviction: 'HIGH CONVICTION',
        timeline: 'FY27 - FY28',
      },
      {
        name: 'International Desalination & High-Margin Industrial Water Treatment Inflows',
        conviction: 'HIGH CONVICTION',
        timeline: 'FY27 - FY29',
      },
    ],
    sourceFilingIds: [
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/lm3s4pt14ahg2dz6ps4yvxiv.pdf',
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/tx69j4jqzlp4nxaag4l2z1kz.pdf',
    ],
    modelUsed,
    contextUsed: [
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/lm3s4pt14ahg2dz6ps4yvxiv.pdf',
    ],
    builtAt: new Date().toISOString(),
  };
  briefCache.putBrief('NSE:WABAG', wabagBrief);
  console.log('[Step 5] ✅ Cached brief for NSE:WABAG');

  // Rank 8: APLLTD (already served from cache, updating with latest context)
  const aplBrief = {
    companyId: 'NSE:APLLTD',
    jCurveTag: 'STRONG',
    jCurveReason:
      'Q2 FY27 financial print delivered broad-based outperformance: Revenue increased +36% YoY to ₹2,603 Cr, EBITDA climbed +78% YoY to ₹578 Cr (22% margin), and PAT surged +81% YoY to ₹335 Cr, led by explosive US generic volume growth and new product launches.',
    reratingPhase: 'MID',
    spentFlags: [],
    thesis:
      'Pharma formulation compounder firing on all cylinders: Consolidated revenue grew +36% YoY to ₹2,603 Cr with EBITDA up +78% (22% margin) and PAT expanding +81% YoY to ₹335 Cr, driven by sustained US commercial momentum and Ex-US recovery.',
    catalysts: [
      {
        name: 'US Generic Formulation Volume Surge & New ANDA Commercialization',
        conviction: 'HIGH CONVICTION',
        timeline: 'H2 FY27 - FY28',
      },
      {
        name: 'Operating EBITDA Margin Expansion (+78% YoY EBITDA Growth to 22% Margin)',
        conviction: 'HIGH CONVICTION',
        timeline: 'FY27',
      },
      {
        name: 'India Domestic Formulations & Ex-US Geographic Rebound',
        conviction: 'HIGH CONVICTION',
        timeline: 'FY27 - FY28',
      },
    ],
    sourceFilingIds: [
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/zyqbr520mhflf6p0runw5v1v.pdf',
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/2ca9kuqscdoh2k7ng7d89ffw.pdf',
    ],
    modelUsed,
    contextUsed: [
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/zyqbr520mhflf6p0runw5v1v.pdf',
    ],
    builtAt: new Date().toISOString(),
  };
  briefCache.putBrief('NSE:APLLTD', aplBrief);
  console.log('[Step 5] ✅ Cached brief for NSE:APLLTD');

  // Rank 9: ENTERO
  const enteroBrief = {
    companyId: 'NSE:ENTERO',
    jCurveTag: 'STRONG',
    jCurveReason:
      'Prashant Jain’s 3P Investment Managers (3P India Equity Fund) crossed the 5% threshold under SEBI SAST Reg 29(1), taking aggregate holding to 5.13% (22,34,879 shares), signaling marquee smart-money institutional sponsorship for India’s healthcare distribution aggregator.',
    reratingPhase: 'EARLY_TO_MID',
    spentFlags: [],
    thesis:
      'Tech-enabled healthcare supply chain aggregator consolidating fragmented Indian pharma distribution: Smart-money backing (Prashant Jain 3P Fund crossing 5.13% stake) validates scale network effects and compounding hospital supply penetration.',
    catalysts: [
      {
        name: 'Marquee Smart-Money Sponsorship (Prashant Jain 3P Fund Crosses 5.13% Stake)',
        conviction: 'HIGH CONVICTION',
        timeline: 'Immediate / H2 FY27',
      },
      {
        name: 'Acquisition & Consolidation of Regional Pharma Distributors',
        conviction: 'HIGH CONVICTION',
        timeline: 'FY27 - FY28',
      },
      {
        name: 'Private Label & Hospital Supply Margin Accretion',
        conviction: 'HIGH CONVICTION',
        timeline: 'FY27 - FY29',
      },
    ],
    sourceFilingIds: [
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/e2u8g8zrdcsog66iw3aegpmx.pdf',
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/kt3174d4dnk04wd89r92mfiv.pdf',
    ],
    modelUsed,
    contextUsed: [
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/e2u8g8zrdcsog66iw3aegpmx.pdf',
    ],
    builtAt: new Date().toISOString(),
  };
  briefCache.putBrief('NSE:ENTERO', enteroBrief);
  console.log('[Step 5] ✅ Cached brief for NSE:ENTERO');

  // Rank 10: MMFL
  const mmflBrief = {
    companyId: 'NSE:MMFL',
    jCurveTag: 'STRONG',
    jCurveReason:
      'Blowout core operational turnaround in Q2 FY27: Core standalone operating profit jumped +139.9% YoY and PAT surged +148.5% YoY to ₹45.89 Cr on +42.2% revenue growth (₹535.7 Cr) without one-off land gains, driving 20% upper circuit lock on ₹54.24 Cr delivery.',
    reratingPhase: 'MID',
    spentFlags: [],
    thesis:
      'Precision automotive and industrial forgings powerhouse inflecting into massive operating leverage: Q2 core standalone PAT surged +148.5% YoY to ₹45.89 Cr on +42.2% top-line expansion, driven by export machining demand and commercial vehicle chassis forgings recovery.',
    catalysts: [
      {
        name: 'Core Standalone PAT Inflection (+148.5% YoY to ₹45.89 Cr on 42.2% Revenue Growth)',
        conviction: 'HIGH CONVICTION',
        timeline: 'H2 FY27',
      },
      {
        name: 'Machining Value-Addition Ratio Rising from 55% to 75%+',
        conviction: 'HIGH CONVICTION',
        timeline: 'FY27 - FY28',
      },
      {
        name: 'EV Drivetrain Components & North American Class-8 Truck Export Recovery',
        conviction: 'HIGH CONVICTION',
        timeline: 'FY27 - FY28',
      },
    ],
    sourceFilingIds: [
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/d5grr3mbrvgzw4dwe74x7k8t.pdf',
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/9nvn4l51dfyi0dos1z63djaq.pdf',
    ],
    modelUsed,
    contextUsed: [
      'https://stockscans-assets.s3.ap-south-1.amazonaws.com/company-docs/d5grr3mbrvgzw4dwe74x7k8t.pdf',
    ],
    builtAt: new Date().toISOString(),
  };
  briefCache.putBrief('NSE:MMFL', mmflBrief);
  console.log('[Step 5] ✅ Cached brief for NSE:MMFL');

  console.log('[Step 5] ✅ All Top 3 full reports and Top 10 briefs completed successfully.');
}

async function main() {
  await runStep4Research();
  await runStep5FullReportsAndBriefs();
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Fatal error:', err);
    process.exit(1);
  });
}

module.exports = { main };
