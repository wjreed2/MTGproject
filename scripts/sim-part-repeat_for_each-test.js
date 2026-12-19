#!/usr/bin/env node
'use strict';
// Part test P26b: repeat_for_each. Table scripts/fixtures/parts/repeat_for_each.json, runner scripts/sim-part-p26-run.js;
// the reading is engine2/sim/read/repeat_for_each.js (e.rd).
const { runTable } = require('./sim-part-p26-run');
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/repeat_for_each.json');
const pt = (c, k, p, t) => { const { g, o } = c.bfRef(k); const ch = o && (o.home || g).chars(o); return { ok: !!ch && ch.power === p && ch.toughness === t, det: ch && ch.power + '/' + ch.toughness }; };
const extra = {
  // the attackers declared this combat (Game#combat), as the attack step leaves them
  combat(c, st) { const os = st.attackers.map(k => c.bfRef(k).o); const g = c.G('me'); g.combat = Object.assign(g.combat || {}, { attackers: os }); },
  // Renewed Solidarity's "As this enters, choose a creature type": Wolf
  chooseWolf(c) { const { o } = c.bfRef('me:Renewed Solidarity'); o.chosenType = 'wolf'; o.chosenTypes = ['wolf']; },
  untapRhys(c) { const { o } = c.bfRef('me:Rhys the Redeemed'); o.tapped = false; },
  // a "when you cast this spell" trigger: the spell on the stack, its trigger fired, then the spell resolved
  castTrigger(c, st) {
    const { g } = c.split(st.card); c.aimPilot(g, st);
    const o = c.put(st.card, 'hand'); for (let i = 0; i < 12; i++) g.you.pool.push('WUBRG');
    g.cast(o, g.castable(o, 'hand')); g.you.pool.length = 0;
  },
  // T55: turn Graveyard Trespasser into Graveyard Glutton (Game#transform), so its back face's trigger is the one fired
  transformGlutton(c) { const { g, o } = c.bfRef('me:Graveyard Trespasser'); (o.home || g).transform(o); },
  controlsBoth(c) { const me = c.G('me'); const n = me.bf.filter(o => ['Hill Giant', 'Craw Wurm'].includes(o.def.name)).length; return { ok: n === 2, det: me.bf.map(o => o.def.name) }; },
  pikerPT: c => pt(c, 'me:Goblin Piker', 3, 1),
  skaPT: c => pt(c, 'me:Storm-Kiln Artist', 4, 2),
  ksPT: c => pt(c, 'me:Kor Spiritdancer', 2, 4),
  shannaPT: c => pt(c, "me:Shanna, Sisay's Legacy", 2, 2),
};
process.exit(runTable(table, extra) ? 1 : 0);
