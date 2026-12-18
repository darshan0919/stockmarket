'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  computeOpenOfferMetrics,
  matchManagementChangeAnnouncement,
  scanManagementChangeCandidates,
} = require('../fetch_ss_context');

test('computeOpenOfferMetrics: computes downside, spread, and cornered float when CMP is below offer', () => {
  const res = computeOpenOfferMetrics({
    cmp: 200,
    offerPrice: 250,
    acquirerPrePct: 50,
    openOfferPct: 26,
  });
  assert.equal(res.cmp, 200);
  assert.equal(res.offerPrice, 250);
  assert.equal(res.downsideToOfferPct, -25);
  assert.equal(res.tenderSpreadPct, 25);
  assert.equal(res.atOrBelowOfferFloor, true);
  assert.equal(res.acquirerPostOfferPct, 76);
  assert.equal(res.remainingPublicFloatPct, 24);
});

test('computeOpenOfferMetrics: handles CMP above offer price and missing values', () => {
  const res = computeOpenOfferMetrics({ cmp: 500, offerPrice: 250 });
  assert.equal(res.downsideToOfferPct, 50);
  assert.equal(res.tenderSpreadPct, -50);
  assert.equal(res.atOrBelowOfferFloor, false);
  assert.equal(res.acquirerPostOfferPct, null);
  assert.equal(res.remainingPublicFloatPct, null);

  const empty = computeOpenOfferMetrics({});
  assert.equal(empty.downsideToOfferPct, null);
  assert.equal(empty.atOrBelowOfferFloor, null);
});

test('matchManagementChangeAnnouncement: matches management change, open offer, and SAST', () => {
  assert.deepEqual(
    matchManagementChangeAnnouncement({
      title: 'Public Announcement under SEBI SAST Regulations - Open Offer',
      description: 'Change in control and management of the target company',
    }),
    {
      matched: true,
      keywords: ['open offer', 'sast', 'change in control'],
    }
  );

  assert.deepEqual(
    matchManagementChangeAnnouncement({
      title: 'Outcome of Board Meeting - Unaudited Financial Results',
      description: 'Q2 FY27 results approved',
    }),
    { matched: false, keywords: [] }
  );

  assert.deepEqual(matchManagementChangeAnnouncement(null), { matched: false, keywords: [] });
});

test('scanManagementChangeCandidates: deduplicates and sanitizes companyIds from mock client', async () => {
  const mockClient = {
    async scanAnnouncements() {
      return [
        {
          companyId: 'NSE:TANFAC-BE',
          companyName: 'TANFAC Industries',
          title: 'Open Offer and Change in Management',
          createdAt: '2026-12-10T10:00:00Z',
          ssUrl: 'doc-1',
        },
        {
          companyId: 'NSE:TANFAC',
          companyName: 'TANFAC Industries',
          title: 'SEBI SAST Disclosure',
          createdAt: '2026-12-11T10:00:00Z',
          ssUrl: 'doc-2',
        },
        {
          companyId: 'NSE:TCS',
          companyName: 'TCS',
          title: 'Quarterly Dividend Declaration',
          createdAt: '2026-12-12T10:00:00Z',
        },
      ];
    },
  };

  const out = await scanManagementChangeCandidates({ client: mockClient, days: 14 });
  assert.equal(out.mode, 'market-scan');
  assert.equal(out.totalScanned, 3);
  assert.equal(out.candidateCount, 1);
  assert.equal(out.candidates[0].companyId, 'NSE:TANFAC');
  assert.equal(out.candidates[0].announcementCount, 2);
});
