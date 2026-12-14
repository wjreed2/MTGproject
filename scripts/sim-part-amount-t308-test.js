#!/usr/bin/env node
'use strict';
// Part test T308: words:quantity amounts of cards in real users' decks (prod batch "words:quantity"), read by shape in
// read/amount.js fam308 and counted by filter.js amount274: the stats of the object the step before took (its power plus its
// toughness, that card's toughness), the counters on that creature as it last existed.
// Table scripts/fixtures/parts/amount-t308.json (cards t308-cards.json), runner sim-part-p26-run.js.
const { runTable } = require('./sim-part-p26-run');
const extra = {
  // (after combat damage: op took 6 + 2 = 8 from the two; the pump lasts until end of turn)
  duskPump: c => { const a = c.bfRef('me:Grizzly Bears'), b = c.bfRef('me:Hill Giant'); const pa = a.o && a.g.chars(a.o), pb = b.o && b.g.chars(b.o);
    return { ok: !!pa && !!pb && pa.power === 6 && pa.toughness === 6 && pb.power === 2 && pb.toughness === 2, det: [pa && [pa.power, pa.toughness], pb && [pb.power, pb.toughness]] }; },
};
const failed = runTable(require('./fixtures/parts/amount-t308.json'), extra);
process.exit(failed ? 1 : 0);
