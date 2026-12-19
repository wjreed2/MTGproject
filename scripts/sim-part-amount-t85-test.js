#!/usr/bin/env node
'use strict';
// Part test T85: amounts on verified cards (silent-fault audit of HOW MUCH). "X, where X is …" on a trigger, a land or a
// spell with no X to pay is the ability's own definition (107.3c), never X paid (0): read/amount.js defineX writes the
// definition into the bare X before the part readers. Also: "its power / toughness" on an Aura's or Equipment's trigger about
// a creature is that creature's, as it last existed (filter.js ownAmount); "you may pay X life, where X is …. If you do"
// (effects.js mayPay) pays X and the X that follows is the X paid; "the amassed Army's power"; "create a … token and put X
// counters on it" with no words of its own under a branch (read/put_counter.js anaphor 'made').
// Table scripts/fixtures/parts/amount-t85.json (cards t85-cards.json), runner sim-part-p26-run.js.
const { runTable } = require('./sim-part-p26-run');
const AMT = require('../engine2/sim/read/amount');
const table = require('./fixtures/parts/amount-t85.json');
const extra = {
  dmgWurm2: c => { const { o } = c.bfRef('op:Craw Wurm'); return { ok: !!o && o.damage === 2, det: o ? o.damage : 'gone' }; },
  heroThree: c => { const g = c.G('me'); const h = g.bf.find(o => o.isToken && o.def.name === 'Hero'); return { ok: !!h && (h.counters || {})['+1/+1'] === 3, det: h ? h.counters : 'no Hero' }; },
  hordeGone: c => { const g = c.G('me'); const o = g.bf.find(x => x.def.name === 'Unbreathing Horde'); return { ok: !o, det: o ? o.counters : 'gone' }; },
  multani33: c => { const { g, o } = c.bfRef("me:Multani, Yavimaya's Avatar"); const ch = o && g.chars(o); return { ok: !!ch && ch.power === 3 && ch.toughness === 3, det: ch && [ch.power, ch.toughness] }; },
  wurm86: c => { const { g, o } = c.bfRef('me:Craw Wurm'); const ch = o && g.chars(o); return { ok: !!ch && ch.power === 8 && ch.toughness === 6, det: ch && [ch.power, ch.toughness] }; },
  grahaBare: c => { const { o } = c.bfRef("me:G'raha Tia, Scion Reborn"); const n = o ? Object.values(o.counters || {}).reduce((a, b) => a + b, 0) : -1; return { ok: n === 0, det: o && o.counters }; },
};
let failed = runTable(table, extra);
let p = 0, f = 0;
const ck = (label, ok, det) => { if (ok) { p++; console.log('  ✓ ' + label); } else { f++; console.log('  ✗ ' + label + (det !== undefined ? ' — ' + JSON.stringify(det) : '')); } };
console.log('\nthe reading (defineX)');
const sim = require('../engine2/sim');
const fx = require('./fixtures/parts/t85-cards.json').cards;
const defOf = nm => sim.loadDeck({ name: 'T', commander: nm, cards: [Object.assign({}, fx.find(x => x.name === nm), { qty: 1 })] }).unique[0];
const amounts = def => { const out = []; for (const k of ['triggers', 'activated', 'statics', 'loyaltyAbilities']) for (const r of def[k] || []) { const w = es => { for (const e of es || []) { if (!e) continue; if (e.n) out.push({ op: e.op, n: e.n, r: AMT.read(e.n) }); w(e.sub); } }; w(r.a.effects); } return out; };
{ const a = amounts(defOf("Be'lakor, the Dark Master")).filter(x => x.op === 'draw' || x.op === 'lose_life');
  ck("Be'lakor: draw and lose_life read 'the number of Demons you control', not X paid", a.length === 2 && a.every(x => x.r.what === 'count' && x.r.from === 'words'), a.map(x => x.r)); }
{ const a = amounts(defOf('Eternal Flame')).filter(x => x.op === 'damage');
  ck('Eternal Flame: the half X rounded up is half the Mountains, rounded up', a.some(x => x.r.mult === 0.5 && x.r.round === 'up' && x.r.what === 'count'), a.map(x => x.r)); }
{ const a = amounts(defOf('Kozilek, the Great Distortion')).filter(x => x.r && x.r.what === 'x');
  ck('Kozilek: an X chosen as the activation cost ("discard a card with mana value X:") is left alone', a.every(x => x.r.from === 'paid'), a.map(x => x.r)); }
{ const a = amounts(defOf('Myr Battlesphere'));
  ck('Myr Battlesphere: no "where X is": nothing rewritten', a.every(x => !/where x is/i.test(String(x.n.formula || ''))), a.map(x => x.n)); }
console.log(`\n${p} reading checks passed, ${f} failed`);
process.exit(failed || f ? 1 : 0);
