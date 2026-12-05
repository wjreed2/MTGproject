'use strict';
// engine2/sim — goldfish simulator that executes CardIR directly (docs/27-goldfish-sim.md).
// Pure CommonJS with no Node-only dependencies, so the kernel can later be bundled for a
// table UI. Server-side / scripts only for now.
module.exports = {
  ...require('./run'),
  Game: require('./game').Game,
  makePilot: require('./pilot').makePilot,
  PARAM_DEFAULTS: require('./pilot').PARAM_DEFAULTS,
  PARAM_CANDIDATES: require('./pilot').PARAM_CANDIDATES,
  cards: require('./cards'),
  mana: require('./mana'),
};
