#!/usr/bin/env node
'use strict';
// Part test T308: words:quantity amounts of cards in real users' decks (prod batch "words:quantity"), read by shape in
// read/amount.js fam308 and counted by filter.js amount274: the stats of the object the step before took (its power plus its
// toughness, that card's toughness), the counters on that creature as it last existed.
// Table scripts/fixtures/parts/amount-t308.json (cards t308-cards.json), runner sim-part-p26-run.js.
const { runTable } = require('./sim-part-p26-run');
const cs = c => (c ? `${c.generic}${(c.pips || []).join('')}` : 'null');
const extra = {
  // the cost Game#spellCost gives the card from its owner's hand (st.of), against st.want ('2WW': generic then pips)
  costIs: (c, st) => { const [seat] = st.of.split(':'); const g = c.G(seat); const o = c.put(st.of, 'hand'); const k = cs(g.spellCost(o, 'hand')); return { ok: k === st.want, det: k }; },
  poison3op2: c => { c.G('op2').givePlayerCounter('poison', 3); },
  votePast: c => { for (const g of c.t.games) g.pilot.chooseVote = () => 'past'; },
  zombie99: c => { const z = c.G('me').bf.find(o => o.isToken && o.def.name === 'Zombie'); const ch = z && c.G('me').chars(z); const others = ['op', 'op2'].some(x => c.G(x).bf.some(o => o.isToken && o.def.name === 'Zombie'));
    return { ok: !!ch && ch.power === 9 && ch.toughness === 9 && !others, det: [ch && [ch.power, ch.toughness], others] }; },
  // (after combat damage: op took 6 + 2 = 8 from the two; the pump lasts until end of turn)
  duskPump: c => { const a = c.bfRef('me:Grizzly Bears'), b = c.bfRef('me:Hill Giant'); const pa = a.o && a.g.chars(a.o), pb = b.o && b.g.chars(b.o);
    return { ok: !!pa && !!pb && pa.power === 6 && pa.toughness === 6 && pb.power === 2 && pb.toughness === 2, det: [pa && [pa.power, pa.toughness], pb && [pb.power, pb.toughness]] }; },
};
const failed = runTable(require('./fixtures/parts/amount-t308.json'), extra);
process.exit(failed ? 1 : 0);
