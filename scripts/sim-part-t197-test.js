#!/usr/bin/env node
'use strict';
// T197: the card pass's counter-trigger event for a head with no permanent of its own ("whenever you put one or more counters
// on a permanent or player", All Will Be One: read/trigger_counter_placed.js readHead gives no rd.subj) is a counter event on any
// permanent at the table (as fits() reads a missing subj), not a crash in objFits on the missing subj. Three seats (me, op, op2),
// each the caster once: the synthesized event is set off, the enchantment deals 1 damage to the target opponent only.
const { mk } = require('./sim-seat-harness');
const { synthEvent } = require('../lib/playtest/card-pass');
const cards = require('./fixtures/parts/t175-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !/^(?:Grizzly Bears|Island|Swamp|Forest|Mountain|Plains)$/.test(n));
let fails = 0, n = 0;
for (const a of S) {
  const d = NX[a]; let got; n++;
  try {
    const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
    const src = H.put(a + ':All Will Be One'); H.put(a + ':Hill Giant'); H.aim(H.G(a), 'player:' + d);
    const g = H.G(a), rec = (src.def.triggers || []).find(r => r.a && r.a.trigger && r.a.trigger.event === 'counter_placed');
    const s = synthEvent(g, src, rec);
    got = 'event ' + (s ? s.ev + ' on ' + s.payload.obj.def.name : 'none');
    if (s) { s.h.emit(s.ev, s.payload); H.settle(); }
    got += ' | ' + H.life();
    if (H.skips().length) got += ' SKIP ' + H.skips().join('; ');
  } catch (e) { got = 'ERR ' + e.message; }
  const want = 'event counter_placed on Hill Giant | ' + S.map(s => s + '=' + (s === d ? 39 : 40)).join(' ');
  if (got !== want) { fails++; console.log(`FAIL All Will Be One synthesized counter event [caster ${a}]\n  want: ${want}\n  got:  ${got}`); }
}
console.log(`sim-part-t197: ${n} checks, ${fails} failures`);
process.exit(fails ? 1 : 0);
