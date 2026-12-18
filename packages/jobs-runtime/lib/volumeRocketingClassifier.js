#!/usr/bin/env node
'use strict';

const gainersClassifier = require('./gainersClassifier');

if (require.main === module) {
  const { runMainWithFailureReport } = require('./jobFailureTracker');
  runMainWithFailureReport(
    'daily-volume-rocketing-signal-stockmarket',
    async () =>
      gainersClassifier.main({
        rawPrefix: 'volume_rocketing_raw',
        insightsPrefix: 'volume_rocketing_insights',
        seedPrefix: 'volume_rocketing_research_seed',
        eventType: 'volume-rocket',
        creator: 'volume-rocketing',
      }),
    { stage: 'classifier' }
  );
}
