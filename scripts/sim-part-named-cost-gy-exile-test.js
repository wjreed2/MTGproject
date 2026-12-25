#!/usr/bin/env node
'use strict';
// Two known gaps (10 Dec), on real cards at a small table; no DB.
// G2: a spell cast for a cost the game names (a prepared creature's spell, a sneak cost) is still a spell being cast:
//     what makes spells cost more (Thalia, Lodestone Golem) or less (Thunderscape Familiar) applies to it (601.2f).
// MR: "exile a card from a graveyard" with no target: the controller chooses the card as it resolves, from any
//     player's graveyard, their own too (read/exile.js `whose` 'any'); the person's seat is asked.
// Rows + CardIRs: scripts/fixtures/parts/gaps5.json, with the Ingris cards from scripts/fixtures/playtest-cards*.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/parts/gaps5.json').cards.concat(require('./fixtures/playtest-cards-ig.json').cards, require('./fixtures/playtest-cards.json').cards, require('./fixtures/playtest-cards-jy.json').cards, require('./fixtures/playtest-cards-h1.json').cards);

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Swamp'].map(n => Object.assign({}, row(n), { qty: 20 }))) });
function pod(lists) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 2; x.turnSeq = 2; x.turnKey = 'y2'; x.phase = 'main1'; for (const c of x.you.hand.slice()) x.move(c, 'library'); }
  t.active = t.games[0];
  const put = (g, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield'); if (ob.zone === 'battlefield') ob.sick = false; return ob; };
  return { t, g: t.games, put };
}
const resolveAll = t => { for (const x of t.games) x.flush(); t.settle(); t.run(); for (const x of t.games) x.flush(); };
const tappedLands = g => g.bf.filter(o => o.def.isLand && o.tapped).length;
const untapAll = g => { for (const o of g.bf) o.tapped = false; g.you.pool.length = 0; };
const mv = c => c.generic + c.pips.length;

console.log('a prepared spell (Bloodline Recollector: Ancestral Craving) pays taxes and takes reductions');
{
  const { t, g, put } = pod([['Bloodline Recollector', 'Thunderscape Familiar'], ['Thalia, Guardian of Thraben', 'Lodestone Golem']]);
  const me = g[0], op = g[1];
  for (let i = 0; i < 6; i++) put(me, 'Swamp');
  const br = put(me, 'Bloodline Recollector'); br.prepared = true;
  me.pilot.chooseTargetPlayer = () => ({ opp: me.opps[0] });
  const base = mv(br.def.prepDef.cost);
  check('no tax, no reducer: it costs what the card says', mv(me.preparedCost(br)) === base, [mv(me.preparedCost(br)), base]);
  const th = put(op, 'Thalia, Guardian of Thraben'); resolveAll(t);
  check('Thalia on an opponent\'s side ("Noncreature spells cost {1} more"): one more', mv(me.preparedCost(br)) === base + 1, mv(me.preparedCost(br)));
  const lib = op.you.library.length;
  check('cast: the mana actually tapped is the taxed cost', me.castPrepared(br) && (resolveAll(t), tappedLands(me) === base + 1), tappedLands(me));
  check('…and the spell did what it says (the target player drew three)', op.you.library.length === lib - 3 && !br.prepared, lib - op.you.library.length);
  untapAll(me); br.prepared = true;
  const fam = put(me, 'Thunderscape Familiar'); resolveAll(t);
  check('with Thunderscape Familiar too ("Black spells … you cast cost {1} less"): tax and reduction cancel', mv(me.preparedCost(br)) === base, mv(me.preparedCost(br)));
  op.move(th, 'graveyard'); resolveAll(t);
  check('Thalia gone: a generic reduction cannot take a coloured cost ({B}) below itself', mv(me.preparedCost(br)) === base && me.preparedCost(br).pips.length === br.def.prepDef.cost.pips.length, me.preparedCost(br));
  me.castPrepared(br); resolveAll(t);
  check('cast: exactly the printed cost is tapped for', tappedLands(me) === base, tappedLands(me));
  untapAll(me); br.prepared = true;
  me.move(fam, 'graveyard');
  for (const l of me.bf.filter(o => o.def.isLand).slice(base)) me.move(l, 'graveyard');
  resolveAll(t);
  check('with exactly the printed cost in lands it can be paid', !!me.planPay(me.preparedCost(br)));
  put(op, 'Lodestone Golem'); resolveAll(t);
  check('Lodestone Golem arrives ("Nonartifact spells cost {1} more"): it can no longer be paid, the AI is not offered it', mv(me.preparedCost(br)) === base + 1 && !me.planPay(me.preparedCost(br)));
  check('…and trying anyway casts nothing and leaves it prepared', me.castPrepared(br) === false && br.prepared && tappedLands(me) === 0, { prepared: br.prepared, lands: tappedLands(me) });
}

console.log('a sneak cast (Ninja Teen level 3: creature cards in your graveyard have sneak {3}{B}) pays taxes and takes reductions');
{
  const setup = (extraOp, extraMe) => {
    const { t, g, put } = pod([['Ninja Teen', 'Hill Giant', 'Craw Wurm', 'Thunderscape Familiar'], ['Lodestone Golem', 'Memnite']]);
    const me = g[0], op = g[1];
    for (let i = 0; i < 6; i++) put(me, 'Swamp');
    const nt = put(me, 'Ninja Teen'); nt.level = 3;
    if (extraOp) put(op, extraOp);
    if (extraMe) put(me, extraMe);
    const wurm = put(me, 'Craw Wurm', 'graveyard'), gi = put(me, 'Hill Giant');
    resolveAll(t);
    me.phase = 'combat'; me.combat = { attackers: [gi], blocked: new Set() }; gi.attacking = true; me.attackPlan = new Map([[gi, me.opps[0]]]);
    return { t, me, op, wurm, gi, opt: me.ninjutsuOptions().find(o => o.obj === wurm) };
  };
  { const { opt } = setup();
    check('no tax: sneak {3}{B} is 4', !!opt && opt.sneak && mv(opt.cost) === 4, opt && opt.cost); }
  { const { t, me, wurm, gi, opt } = setup('Lodestone Golem');
    check('Lodestone Golem ("Nonartifact spells cost {1} more"): 5', !!opt && mv(opt.cost) === 5, opt && opt.cost);
    me.ninjutsu(wurm, gi, opt); resolveAll(t);
    check('cast: five lands tapped, Craw Wurm on the battlefield tapped and attacking', tappedLands(me) === 5 && wurm.zone === 'battlefield' && wurm.attacking, { lands: tappedLands(me), z: wurm.zone });
    check('the named cost does not stick to the card', !wurm.paidAs); }
  { const { t, me, wurm, gi, opt } = setup(null, 'Thunderscape Familiar');
    check('Thunderscape Familiar (green spells cost {1} less): 3', !!opt && mv(opt.cost) === 3, opt && opt.cost);
    me.ninjutsu(wurm, gi, opt); resolveAll(t);
    check('cast: three lands tapped', tappedLands(me) === 3 && wurm.zone === 'battlefield', tappedLands(me)); }
}

console.log('"exile a card from a graveyard" with no target: the controller chooses, from any graveyard');
{
  const lists = [['Cemetery Prowler', 'Cemetery Gatekeeper', 'Entrails Feaster', 'Memnite'], ['Craw Wurm', 'Hill Giant'], ['Memnite', 'Hill Giant']];
  {
    const { t, g, put } = pod(lists); const me = g[0];
    const mine = put(me, 'Memnite', 'graveyard'), wurm = put(g[1], 'Craw Wurm', 'graveyard'), hg1 = put(g[1], 'Hill Giant', 'graveyard'), mem2 = put(g[2], 'Memnite', 'graveyard');
    let asked = null;
    me.pilot.chooseGraveyardExile = (h, cands, n, dflt) => { asked = { cands: cands.slice(), n, dflt }; return [mem2]; };
    put(me, 'Cemetery Prowler', 'hand'); const cp = me.you.hand.find(o => o.def.name === 'Cemetery Prowler');
    me.move(cp, 'battlefield'); resolveAll(t);
    check('Cemetery Prowler enters: every card in every graveyard is offered, the controller\'s own too', !!asked && asked.n === 1 && [mine, wurm, hg1, mem2].every(c => asked.cands.includes(c)), asked && asked.cands.map(c => c.def.name));
    check('the card chosen is the one exiled (the third player\'s Memnite), nothing else', mem2.zone === 'exile' && wurm.zone === 'graveyard' && hg1.zone === 'graveyard' && mine.zone === 'graveyard', [mem2.zone, wurm.zone, hg1.zone, mine.zone]);
    check('the AI\'s own choice would be an opponent\'s best card (Craw Wurm), never its own', asked && asked.dflt[0] === wurm, asked && asked.dflt.map(c => c.def.name));
  }
  {
    const { t, g, put } = pod(lists); const me = g[0];
    const mine = put(me, 'Memnite', 'graveyard'), wurm = put(g[1], 'Craw Wurm', 'graveyard');
    const cg = put(me, 'Cemetery Gatekeeper', 'hand'); me.move(cg, 'battlefield'); resolveAll(t);
    check('Cemetery Gatekeeper, the AI choosing: the opponent\'s Craw Wurm is exiled, its own Memnite stays', wurm.zone === 'exile' && mine.zone === 'graveyard', [wurm.zone, mine.zone]);
  }
  {
    const { t, g, put } = pod(lists); const me = g[0];
    const mine = put(me, 'Memnite', 'graveyard');
    const cg = put(me, 'Cemetery Gatekeeper', 'hand'); me.move(cg, 'battlefield'); resolveAll(t);
    check('only its own graveyard has a card: that card is exiled ("a graveyard" includes yours)', mine.zone === 'exile', mine.zone);
  }
  {
    const { t, g, put } = pod(lists); const me = g[0];
    const wurm = put(g[1], 'Craw Wurm', 'graveyard'), hg = put(g[2], 'Hill Giant', 'graveyard');
    let asked = null;
    me.pilot.chooseGraveyardExile = (h, cands) => { asked = cands.slice(); return [hg]; };
    const ef = put(me, 'Entrails Feaster'); resolveAll(t);
    t.active = me; me.phase = 'upkeep'; me.emit('upkeep'); resolveAll(t);
    check('Entrails Feaster ("you may exile a creature card from a graveyard"): creature cards of both opponents offered, the chosen one exiled', !!asked && asked.includes(wurm) && asked.includes(hg) && hg.zone === 'exile' && wurm.zone === 'graveyard', { asked: asked && asked.map(c => c.def.name), hg: hg.zone });
    check('"If you do, put a +1/+1 counter on" it', ((ef.counters || {})['+1/+1'] || 0) === 1, ef.counters);
  }
  {
    const { t, g, put } = pod(lists); const me = g[0];
    const cg = put(me, 'Cemetery Gatekeeper', 'hand'); me.move(cg, 'battlefield'); resolveAll(t);
    check('no card in any graveyard: nothing happens, nothing breaks', g.every(h => !h.you.exile.length));
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
