'use strict';

const indicators = require('./indicators');
const dataHygiene = require('./dataHygiene');
const bhavcopyParser = require('./bhavcopyParser');
const metrics = require('./metrics');
const engine = require('./engine');
const stopLossOptimizer = require('./stopLossOptimizer');
const catalystOverlay = require('./catalystOverlay');
const reportGenerator = require('./reportGenerator');
const volumeSpikeEmaPullback = require('./strategies/volumeSpikeEmaPullback');

module.exports = {
  ...indicators,
  ...dataHygiene,
  ...bhavcopyParser,
  ...metrics,
  ...engine,
  ...stopLossOptimizer,
  ...catalystOverlay,
  ...reportGenerator,
  strategies: {
    volumeSpikeEmaPullback,
  },
};
