#!/usr/bin/env node
'use strict';
// T342: mana that depends on other mana or on what it is spent on. (1) spending restrictions that name an action or a
// quality (read/add_mana.js spend; Game spendOnly; obj.planMode set by Game#castable and the live driver): "creature spells with
// no abilities", "your commander", "a colorless spell, an ability of a colorless permanent, or a cost that contains {C}", "spells
// with flashback from a graveyard", "foretell a card", "pay a disturb cost", "power-up abilities", "spells with exactly three
// colors". (2) Doubling Cube (106.6's own example: the new mana is unrestricted). (3) "When you spend this mana" riders.
// Real rows and CardIRs from scripts/fixtures/parts/t342-cards.json; three seats; the AI pays a real spell's or ability's cost
// through Game#sources, the person (engine2/live/legal.js payPlan / tapForMana) plans from the same sources and pool.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const L = require('../engine2/live/legal');
const { makeHumanPilot } = require('../engine2/live/human');
const FX = require('./fixtures/parts/t342-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = FX.find(x => x.name === name); if (!c) throw new Error('not in the fixtures: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', 'Hill Giant', 'Raging Goblin', 'Ornithopter', 'Walking Corpse', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 6 }))) });
function stubD(answers, asked) {
  const pick = (q, dflt) => { asked.push(q.what || q.text); const k = q.what && Object.prototype.hasOwnProperty.call(answers, q.what) ? q.what : Object.keys(answers).find(a => String(q.text || '').includes(a)); return k != null ? answers[k] : dflt; };
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => !!pick(q, q.dflt),
    askNumber: q => { const v = pick(q, q.dflt); return Math.max(q.min, Math.min(q.max, +v)); },
    pickOne: q => { const v = pick(q, null); if (v == null) return q.dflt || 0; const i = q.options.indexOf(v); return i < 0 ? q.dflt || 0 : i; },
    ask: (q, map) => { const v = pick(q, null); return map(v == null ? q.default : { choose: [].concat(v) }); },
    choose: q => { const v = pick(q, null); if (v == null) return [].concat(q.dflt || []); return q.cands.filter(c => [].concat(v).some(x => x === (c.def ? c.def.name : c) || x === c)); },
    chooseStack: () => null, chooseAnyTarget: () => null, priority: () => null,
    chooseTargetPlayer: g => { const v = pick({ what: 'target_player' }, null); return v === 'me' || v == null ? { self: true } : { opp: g.opps.find(p => p.game.name === v) }; },
  };
}
function pod(lists, human) {
  const asked = [];
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: i === 0 && human ? makeHumanPilot(stubD(human, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  if (human) { t.games[0].isHuman = true; t.games[0].asked = asked; }
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob && zone === 'hand') { const h = g.you.hand.find(x => x.def.name === name); if (h) return h; } if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield'); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const gaps = (g, n) => [...(g.skips.get(n) || [])];
const cast = (g, o) => { const info = g.castable(o, 'hand'); if (info) { g.cast(o, info); g.flush(); } return !!info; };
const settle = t => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
const others = [['Hill Giant'], ['Hill Giant']];
const quiet = (g, f) => L.quietly(g, f);
const pool = (g, c) => g.you.pool.filter(u => String(u).includes(c) || String((u && u.c) || '').includes(c)).length;
const untouched = (h, n0) => h.bf.length === n0 && h.bf.every(o => !o.tapped);
const mode = (g, o, m) => { const info = g.castable(o, m); if (info) { g.cast(o, info); g.flush(); } return !!info; };
const fresh = (g, o) => { o.tapped = false; o.sick = false; g.dirty(); return o; };
const lands = (g, name, n) => { const out = []; for (let i = 0; i < n; i++) out.push(fresh(g, g.you.library.find(x => x.def.name === name) ? (() => { const o = g.you.library.find(x => x.def.name === name); g.move(o, 'battlefield'); return o; })() : null)); g.flush(); return out; };

console.log('Jasmine Boreal of the Seven: "{T}: Add {G}{W}. Spend this mana only to cast creature spells with no abilities."');
{
  const { g, put } = pod([['Jasmine Boreal of the Seven', 'Craw Wurm', 'Wind Drake'], ['Jasmine Boreal of the Seven'], ['Hill Giant']]);
  const me = g[0];
  put(me, 'Jasmine Boreal of the Seven'); lands(me, 'Island', 1); put(g[1], 'Jasmine Boreal of the Seven');
  const wd = put(me, 'Wind Drake', 'hand');
  check('Wind Drake ({2}{U}, flying: an ability) is not paid with it: one Island and Jasmine do not cast it', !mode(me, wd, 'hand') && wd.zone === 'hand', wd.zone);
  lands(me, 'Forest', 3);
  const cw = put(me, 'Craw Wurm', 'hand');
  check('Craw Wurm ({4}{G}{G}, no abilities) is cast with Jasmine, three Forests and the Island', mode(me, cw, 'hand') && cw.zone === 'battlefield', cw.zone);
  check('  the opponent\'s Jasmine was not used', g[1].bf.every(o => !o.tapped));
}
{
  const { g, put } = pod([['Jasmine Boreal of the Seven', 'Hill Giant', 'Wind Drake'], ...others], {});
  const me = g[0];
  const j = put(me, 'Jasmine Boreal of the Seven'); lands(me, 'Mountain', 2);
  const hg = put(me, 'Hill Giant', 'hand'), wd = put(me, 'Wind Drake', 'hand');
  check('the person: Hill Giant ({3}{R}, vanilla) can be paid with Jasmine and two Mountains', !!L.payPlan(me, me.castable(hg, 'hand') ? me.castable(hg, 'hand').cost : { generic: 3, pips: ['R'] }, hg));
  const r = L.tapForMana(me, j);
  check('the person taps Jasmine by hand: {G}{W} float, each kept for creature spells with no abilities', r == null && me.you.pool.length === 2 && me.you.pool.every(u => u && u.only) && me.you.pool.every(u => u.only(me, hg) && !u.only(me, wd)), [r, me.you.pool.map(String)]);
}

console.log('Queen\'s Diamond: "{T}: Choose a color. Add one mana of that color for each charge counter on Queen\'s Diamond. Spend this mana only to cast your commander."');
{
  const { g, put } = pod([['Queen\'s Diamond', 'Hill Giant'], ["Queen's Diamond"], ['Hill Giant']]);
  const me = g[0];
  const qd = put(me, "Queen's Diamond"); qd.counters = { charge: 3 }; me.dirty();
  const oq = put(g[1], "Queen's Diamond"); oq.counters = { charge: 3 }; g[1].dirty();
  const hg = put(me, 'Hill Giant', 'hand');
  check('Hill Giant ({3}{R}) is not paid with it (3 mana, but not your commander)', !mode(me, hg, 'hand') && hg.zone === 'hand', hg.zone);
  const cmd = me.you.command.find(o => o.isCommander);
  check('your commander (Grizzly Bears, {1}{G}) is cast from the command zone with it', !!cmd && mode(me, cmd, 'command') && cmd.zone === 'battlefield' && qd.tapped, cmd && cmd.zone);
  check('  the opponent\'s Diamond untouched; its commander still in its command zone', !oq.tapped && g[1].you.command.some(o => o.isCommander));
}

console.log('Cultivator Drone: "{T}: Add {C}. Spend this mana only to cast a colorless spell, activate an ability of a colorless permanent, or pay a cost that contains {C}."');
{
  const { g, put } = pod([['Cultivator Drone', 'Glaring Fleshraker', 'Wind Drake', 'Eldrazi Displacer'], ['Cultivator Drone'], ['Hill Giant']]);
  const me = g[0];
  put(me, 'Cultivator Drone'); lands(me, 'Island', 2); put(g[1], 'Cultivator Drone');
  const wd = put(me, 'Wind Drake', 'hand');
  check('Wind Drake (blue, no {C}) is not paid with it: two Islands and the Drone do not cast it', !mode(me, wd, 'hand') && wd.zone === 'hand');
  const gf = put(me, 'Glaring Fleshraker', 'hand');
  check('Glaring Fleshraker ({2}{C}: colorless, its cost has {C}) is cast with the Drone and two Islands', mode(me, gf, 'hand') && gf.zone === 'battlefield', gf.zone);
}
{
  const { g, put } = pod([['Cultivator Drone', 'Eldrazi Displacer', 'Hill Giant'], ...others]);
  const me = g[0];
  put(me, 'Cultivator Drone'); lands(me, 'Island', 2); const ed = put(me, 'Eldrazi Displacer'); put(me, 'Hill Giant');
  const rec = ed.def.activated[0];
  check('Eldrazi Displacer\'s {2}{C} ability (a colorless permanent, a cost with {C}) can be paid with the Drone and two Islands', !!me.activatable(ed, rec), me.activatable(ed, rec));
}

console.log('Altar of the Lost: "{T}: Add two mana in any combination of colors. Spend this mana only to cast spells with flashback from a graveyard."');
{
  const { g, put } = pod([['Altar of the Lost', 'Think Twice', 'Opt'], ['Altar of the Lost'], ['Hill Giant']]);
  const me = g[0];
  fresh(me, put(me, 'Altar of the Lost')); lands(me, 'Island', 1);
  const op = put(me, 'Opt', 'hand');
  const ot = put(me, 'Think Twice', 'hand');
  check('Think Twice from the hand ({1}{U}) is not paid with it (not from a graveyard): only the Island\'s {U} counts', me.castable(ot, 'hand') === null);
  me.move(ot, 'graveyard'); me.flush();
  check('Think Twice\'s flashback ({2}{U}) from the graveyard is paid with the Altar and the Island', mode(me, ot, 'flashback') && ot.zone !== 'graveyard', ot.zone);
}

console.log('Karfell Harbinger: "{T}: Add {U}. Spend this mana only to foretell a card from your hand or cast an instant or sorcery spell."');
{
  const { g, put } = pod([['Karfell Harbinger', 'Saw It Coming', 'Glorious Protector', 'Hill Giant', 'Opt'], ['Karfell Harbinger'], ['Hill Giant']]);
  const me = g[0];
  put(me, 'Karfell Harbinger'); lands(me, 'Island', 1);
  const gp = put(me, 'Glorious Protector', 'hand');
  check('foretelling Glorious Protector (a creature card, {2}) is paid with the Harbinger and an Island (a special action, not a cast)', mode(me, gp, 'foretell_exile') && gp.zone === 'exile' && !!gp.foretold, gp.zone);
}
{
  const { g, put } = pod([['Karfell Harbinger', 'Hill Giant', 'Opt'], ...others]);
  const me = g[0];
  put(me, 'Karfell Harbinger'); lands(me, 'Mountain', 3);
  const hg = put(me, 'Hill Giant', 'hand');
  check('Hill Giant ({3}{R}, a creature) is not paid with it: three Mountains and the Harbinger do not cast it', !mode(me, hg, 'hand') && hg.zone === 'hand');
  const op = put(me, 'Opt', 'hand');
  const plan = me.castable(op, 'hand');
  check('Opt ({U}, an instant) is paid with the Harbinger', !!plan && plan.plan.tap.some(id => me.bf.find(o => o.id === id && o.def.name === 'Karfell Harbinger')), plan && plan.plan.tap);
}
{
  const { g, put } = pod([['Island', 'Saw It Coming'], ...others]);
  const me = g[0];
  lands(me, 'Island', 2);
  me.you.pool.push(require('../engine2/sim/mana').tagUnit('U', { only: () => false }));
  const sc = put(me, 'Saw It Coming', 'hand');
  check('mana that may not foretell does not pay foretelling: an Island + a restricted {U} do not foretell, two Islands do', (() => { me.bf.filter(o => o.def.name === 'Island')[0].tapped = true; me.dirty(); const a = me.castable(sc, 'foretell_exile'); me.bf.forEach(o => { o.tapped = false; }); me.dirty(); const b = me.castable(sc, 'foretell_exile'); return a === null && !!b; })());
}

console.log('Unblinking Observer: "{T}: Add {U}. Spend this mana only to pay a disturb cost or cast an instant or sorcery spell."');
{
  const { g, put } = pod([['Unblinking Observer', 'Mirrorhall Mimic // Ghastly Mimicry', 'Wind Drake', 'Hill Giant'], ['Unblinking Observer'], ['Hill Giant']]);
  const me = g[0];
  put(me, 'Unblinking Observer'); lands(me, 'Island', 4); put(me, 'Hill Giant');
  const mm = put(me, 'Mirrorhall Mimic // Ghastly Mimicry', 'graveyard');
  const info = me.castable(mm, 'disturb');
  check('Ghastly Mimicry cast with disturb ({3}{U}{U}) is paid with the Observer and four Islands', !!info && info.plan.tap.length === 5, info && info.plan.tap);
  const wd = put(me, 'Wind Drake', 'hand');
  me.bf.filter(o => o.def.name === 'Island').slice(2).forEach(o => { o.tapped = true; }); me.dirty();
  check('Wind Drake ({2}{U}) is not paid with it: two Islands and the Observer do not cast it', me.castable(wd, 'hand') === null);
}

console.log('Quinjet Technician: "{T}: Add {R}{R}. Spend this mana only to activate power-up abilities."');
{
  const { g, put } = pod([['Quinjet Technician', 'Human Torch, Johnny Storm', 'Hill Giant'], ['Quinjet Technician'], ['Hill Giant']]);
  const me = g[0];
  put(me, 'Quinjet Technician'); lands(me, 'Mountain', 5);
  const ht = put(me, 'Human Torch, Johnny Storm'); ht.enteredTid = -1; me.dirty();
  const rec = ht.def.activated.find(r => /power-up/i.test(r.a.text || ''));
  check('Human Torch\'s power-up ({6}{R}) is paid with the Technician\'s {R}{R} and five Mountains', !!rec && !!me.activatable(ht, rec), rec && me.activatable(ht, rec));
  const hg = put(me, 'Hill Giant', 'hand');
  me.bf.filter(o => o.def.name === 'Mountain').slice(3).forEach(o => { o.tapped = true; }); me.dirty();
  const ci = me.castable(hg, 'hand');
  check('Hill Giant ({3}{R}) with three Mountains: paid with the Technician\'s plain {R} ability, never its {R}{R}', !!ci && ci.plan.tap.length === 4, ci && ci.plan);
}

console.log('Meeting of the Five: "Spend this mana only to cast spells with exactly three colors." (the restriction as read)');
{
  const { g, put } = pod([['Meeting of the Five', 'Mantis Rider', 'Wind Drake', 'Jasmine Boreal of the Seven'], ...others]);
  const me = g[0], RM = require('../engine2/sim/read/add_mana');
  const mf = put(me, 'Meeting of the Five', 'hand');
  const a = mf.def.abilities.find(x => (x.effects || []).some(e => e && e.op === 'add_mana')) || mf.def.statics.map(r => r.a).find(x => (x.effects || []).some(e => e && e.op === 'add_mana'));
  const sp = me.spendOnly(RM.ability(a).only, mf);
  check('Mantis Rider (white, blue, red) may take it; Wind Drake (blue) and Jasmine (green, white) may not', sp(me, put(me, 'Mantis Rider', 'hand')) && !sp(me, put(me, 'Wind Drake', 'hand')) && !sp(me, put(me, 'Jasmine Boreal of the Seven', 'hand')));
}

console.log('"Spend this mana only to pay cumulative upkeep costs." (Adarkar Unicorn\'s restriction, read; Mystic Remora\'s upkeep paid with it, cards.js payOrSacrifice)');
for (const human of [null, { 'cumulative upkeep': true }]) {
  const { g, put } = pod([['Mystic Remora', 'Hill Giant'], ...others], human || undefined);
  const me = g[0], M = require('../engine2/sim/mana'), RM = require('../engine2/sim/read/add_mana');
  const upk = M.tagUnit('U', { only: me.spendOnly(RM.spend('Spend this mana only to pay cumulative upkeep costs.'), null) });
  const cre = M.tagUnit('U', { only: me.spendOnly(RM.spend('Spend this mana only to cast creature spells.'), null) });
  const rem = put(me, 'Mystic Remora');
  const tr = rem.def.triggers.find(t => t.keyword && /cumulative upkeep/i.test(String(t.a.text || '')));
  me.you.pool.push(cre); me.dirty();
  tr.run(me, { src: rem }); me.flush();
  check((human ? 'the person: ' : 'the AI: ') + 'a {U} spendable only on creature spells does not pay the upkeep: Mystic Remora is sacrificed', rem.zone === 'graveyard' && me.you.pool.length === 1, [rem.zone, me.you.pool.map(String)]);
  const { g: g2, put: put2 } = pod([['Mystic Remora'], ...others], human || undefined);
  const me2 = g2[0];
  const upk2 = M.tagUnit('U', { only: me2.spendOnly(RM.spend('Spend this mana only to pay cumulative upkeep costs.'), null) });
  const rem2 = put2(me2, 'Mystic Remora'); const tr2 = rem2.def.triggers.find(t => t.keyword && /cumulative upkeep/i.test(String(t.a.text || '')));
  me2.you.pool.push(upk2); me2.dirty();
  tr2.run(me2, { src: rem2 }); me2.flush();
  check((human ? 'the person: ' : 'the AI: ') + 'a {U} spendable only on cumulative upkeep pays it ({1} for one age counter): Mystic Remora stays, the pool is empty', rem2.zone === 'battlefield' && me2.you.pool.length === 0 && (rem2.counters || {}).age === 1, [rem2.zone, me2.you.pool.map(String), rem2.counters]);
  void upk;
}

console.log('Doubling Cube: "{3}, {T}: Double the amount of each type of unspent mana you have." (701.10f; 106.6)');
{
  const { g, put } = pod([['Doubling Cube', "Ulamog's Crusher"], ['Doubling Cube'], ['Hill Giant']]);
  const me = g[0];
  const dc = put(me, 'Doubling Cube'); lands(me, 'Mountain', 3); me.you.pool.push('R', 'R', 'R', 'R'); me.dirty();
  const odc = put(g[1], 'Doubling Cube'); g[1].you.pool.push('G', 'G'); g[1].dirty();
  const uc = put(me, "Ulamog's Crusher", 'hand');
  check('the AI casts Ulamog\'s Crusher ({8}): four {R} floating, the Cube paid with three Mountains doubles them to eight', mode(me, uc, 'hand') && uc.zone === 'battlefield' && dc.tapped && me.bf.filter(o => o.def.name === 'Mountain' && o.tapped).length === 3 && me.you.pool.length === 0, [uc.zone, dc.tapped, me.you.pool.map(String)]);
  check('  the opponent\'s pool and Cube untouched', !odc.tapped && g[1].you.pool.length === 2);
}
{
  const { g, put } = pod([['Doubling Cube', "Ulamog's Crusher"], ...others]);
  const me = g[0];
  const dc = put(me, 'Doubling Cube'); me.you.pool.push('R', 'R', 'R', 'R', 'R', 'R'); me.dirty();
  const uc = put(me, "Ulamog's Crusher", 'hand');
  check('its {3} is not paid out of the pool it doubles: six {R} floating and no land do not cast an {8} (6 - 3 = 3, doubled 6)', me.castable(uc, 'hand') === null && !dc.tapped);
}
{
  const { g, put } = pod([['Doubling Cube', "Ulamog's Crusher"], ...others]);
  const me = g[0];
  const dc = put(me, 'Doubling Cube'); lands(me, 'Mountain', 4); me.you.pool.push('R', 'R', 'R', 'R'); me.dirty();
  const uc = put(me, "Ulamog's Crusher", 'hand');
  check('not used when it is not needed: four floating and four Mountains pay {8}; the Cube stays untapped', mode(me, uc, 'hand') && uc.zone === 'battlefield' && !dc.tapped, [uc.zone, dc.tapped]);
}
{
  const { g, put } = pod([['Doubling Cube', 'The Golden Throne'], ...others]);
  const me = g[0], M = require('../engine2/sim/mana');
  const cre = (gg, o) => !!(o && o.def && o.def.types.has('creature'));
  const dc = put(me, 'Doubling Cube'); lands(me, 'Mountain', 3);
  me.you.pool.push(M.tagUnit('R', { only: cre }), M.tagUnit('R', { only: cre }), M.tagUnit('G', { only: cre }), M.tagUnit('G', { only: cre })); me.dirty();
  const gt = put(me, 'The Golden Throne', 'hand');
  check('106.6: {R}{R}{G}{G} spendable only on creature spells, doubled: the new {R}{R}{G}{G} pay for The Golden Throne (an artifact)', mode(me, gt, 'hand') && gt.zone === 'battlefield' && dc.tapped, gt.zone);
  check('  the four restricted mana are still in the pool, still restricted', me.you.pool.length === 4 && me.you.pool.every(u => u && u.only), me.you.pool.map(String));
}
{
  const { g, put } = pod([['Doubling Cube', "Ulamog's Crusher"], ...others], {});
  const me = g[0];
  put(me, 'Doubling Cube'); lands(me, 'Mountain', 3); me.you.pool.push('R', 'R', 'R', 'R'); me.dirty();
  const uc = put(me, "Ulamog's Crusher", 'hand');
  const plan = L.payPlan(me, require('../engine2/sim/mana').parseCost('{8}'), uc);
  check('the person\'s payment plan uses the Cube the same way (three Mountains for its {3}, eight mana in all)', !!plan && plan.tap.length === 4, plan && plan.tap);
}
{
  const { g, put } = pod([['Doubling Cube'], ...others]);
  const me = g[0];
  const dc = put(me, 'Doubling Cube'); me.you.pool.push('U', 'C');
  const e = dc.def.manaAbilities[0].a.effects[0];
  require('../engine2/sim/effects').OPS.add_mana(me, e, { src: dc, ability: dc.def.manaAbilities[0].a });
  check('the effect itself (as the card pass plays it): {U}{C} becomes {U}{C}{U}{C}', me.you.pool.map(String).sort().join('') === 'CCUU', me.you.pool.map(String));
}

const { tokenDef } = require('../engine2/sim/cards');
const tok = (g, td) => g.createToken(tokenDef(td), { tapped: false });
const SQ = { name: 'Squirrel', types: 'Creature — Squirrel', pt: '1/1', colors: ['G'] }, CLUE = { name: 'Clue', types: 'Artifact — Clue' }, TREAS = { name: 'Treasure', types: 'Artifact — Treasure' };
console.log('Hazel of the Rootbloom: "{T}, Pay 2 life, Tap X untapped tokens you control: Add X mana in any combination of colors."');
{
  const { g, put } = pod([['Hazel of the Rootbloom', 'Hill Giant'], ['Hazel of the Rootbloom'], ['Hill Giant']]);
  const me = g[0];
  put(me, 'Hazel of the Rootbloom'); lands(me, 'Mountain', 1);
  const ts = [tok(me, TREAS), tok(me, CLUE), tok(me, CLUE), tok(me, SQ)]; me.dirty();
  const ohz = put(g[1], 'Hazel of the Rootbloom'); const ot = tok(g[1], CLUE); g[1].dirty();
  const hg = put(me, 'Hill Giant', 'hand'); const life = me.you.life;
  const okH = mode(me, hg, 'hand'), sac = ts[0].zone !== 'battlefield', nt = ts.filter(o => o.zone === 'battlefield' && o.tapped).length;
  check('the AI casts Hill Giant ({3}{R}) with a Mountain, Hazel (2 life) and its tokens: the X tokens tapped plus a sacrificed Treasure make the three generic', okH && hg.zone === 'battlefield' && me.you.life === life - 2 && nt + (sac ? 1 : 0) === 3 && nt >= 1, [hg.zone, ts.map(o => o.def.name + (o.tapped ? '*' : '') + (o.zone !== 'battlefield' ? '(gone)' : '')), life - me.you.life]);
  check('  a Treasure sacrificed for its own mana was not also tapped for Hazel\'s cost', !sac || nt === 2, ts.map(o => o.def.name + (o.tapped ? '*' : '')));
  check('  the opponent\'s Hazel and token untouched', !ohz.tapped && !ot.tapped);
}
{
  const { g, put } = pod([['Hazel of the Rootbloom', 'Hill Giant'], ...others]);
  const me = g[0];
  put(me, 'Hazel of the Rootbloom'); const ts = [tok(me, CLUE), tok(me, CLUE)]; me.dirty();
  const hg = put(me, 'Hill Giant', 'hand');
  check('X is at most the untapped tokens: two tokens make 2, Hill Giant ({3}{R}) is not cast', me.castable(hg, 'hand') === null && ts.every(o => !o.tapped));
}
{
  const { g, put } = pod([['Hazel of the Rootbloom', 'Hill Giant'], ...others], { tap: ['Squirrel', 'Squirrel'] });
  const me = g[0];
  put(me, 'Hazel of the Rootbloom');
  const ts = [tok(me, CLUE), tok(me, SQ), tok(me, SQ), tok(me, CLUE)]; me.dirty();
  const plan = L.payPlan(me, require('../engine2/sim/mana').parseCost('{1}{G}'), null);
  check('the person pays {1}{G} with Hazel: one source, X = 2', !!plan && plan.tap.length === 1, plan && plan.tap);
  if (plan) me.pay(plan);
  check('  the person is asked which tokens to tap and taps the two Squirrels they named', me.asked.includes('tap') && ts.filter(o => o.tapped).map(o => o.def.name).join() === 'Squirrel,Squirrel', [me.asked, ts.map(o => o.def.name + (o.tapped ? '*' : ''))]);
}

console.log('Solar Array: "{T}: Add one mana of any color. When you next cast an artifact spell this turn, that spell gains sunburst."');
{
  const { g, put } = pod([['Solar Array', 'Iron Myr', 'Hill Giant', 'Mind Stone'], ['Solar Array', 'Mind Stone'], ['Hill Giant']]);
  const me = g[0], RKW = require('../engine2/sim/read/keyword');
  put(me, 'Solar Array'); lands(me, 'Forest', 1);
  const im = put(me, 'Iron Myr', 'hand');
  const ok = mode(me, im, 'hand'); settle(g[0].table);
  const k = RKW.coloursSpent(im);
  check('Iron Myr ({2}, an artifact creature) paid with Solar Array and a Forest enters with a +1/+1 counter for each colour spent', ok && im.zone === 'battlefield' && k >= 1 && ((im.counters || {})['+1/+1'] || 0) === k, [ok, im.zone, k, im.counters]);
  const ms = put(me, 'Mind Stone', 'hand'); lands(me, 'Island', 2);
  mode(me, ms, 'hand'); settle(g[0].table);
  check('  only the next artifact spell: Mind Stone cast after it (two Islands) gets no charge counter', ms.zone === 'battlefield' && !((ms.counters || {}).charge), ms.counters);
  const oms = put(g[1], 'Mind Stone', 'hand'); lands(g[1], 'Island', 2);
  mode(g[1], oms, 'hand'); settle(g[0].table);
  check('  the opponent\'s Mind Stone (their own mana) gets none either', oms.zone === 'battlefield' && !((oms.counters || {}).charge), oms.counters);
}
{
  const { g, put } = pod([['Solar Array', 'Hill Giant', 'Mind Stone'], ...others]);
  const me = g[0];
  put(me, 'Solar Array'); lands(me, 'Mountain', 3);
  const hg = put(me, 'Hill Giant', 'hand');
  const ok = mode(me, hg, 'hand'); settle(g[0].table);
  const ms = put(me, 'Mind Stone', 'hand'); lands(me, 'Island', 2);
  mode(me, ms, 'hand'); settle(g[0].table);
  check('a creature spell cast with its mana first (Hill Giant) does not use it up: the next artifact spell, Mind Stone, gains sunburst', ok && ms.zone === 'battlefield' && ((ms.counters || {}).charge || 0) >= 1, [ok, ms.counters]);
}
{
  const { g, put } = pod([['Solar Array', 'Mind Stone'], ...others], {});
  const me = g[0];
  const sa = put(me, 'Solar Array'); lands(me, 'Island', 1);
  const r = L.tapForMana(me, sa, 'G');
  const ms = put(me, 'Mind Stone', 'hand');
  const ok = mode(me, ms, 'hand'); settle(g[0].table);
  check('the person taps Solar Array for {G} by hand, then casts Mind Stone with it and an Island: two colours spent, two charge counters', r == null && ok && ((ms.counters || {}).charge || 0) === 2, [r, ok, ms.counters]);
}

console.log('Sunken Palace: "{1}{U}, {T}, Exile seven cards from your graveyard: Add {U}. When you spend this mana to cast a spell or activate an ability, copy that spell or ability. You may choose new targets for the copy."');
const filler = (g, n) => { for (const o of g.you.library.filter(o => !o.def.isLand && o.def.name !== 'Wind Drake' && o.def.name !== 'Gemstone Array').slice(0, n)) g.move(o, 'graveyard'); for (const o of g.you.library.filter(o => o.def.isLand).slice(0, Math.max(0, n - g.you.graveyard.length))) g.move(o, 'graveyard'); return g.you.graveyard.length; };
const palace = (g, put) => { const o = put(g, 'Sunken Palace'); o.tapped = false; g.dirty(); return o; };
const SPD = ['Sunken Palace', 'Wind Drake', 'Gemstone Array', 'Opt', 'Hill Giant', 'Raging Goblin', 'Walking Corpse', 'Ornithopter', 'Lightning Bolt', 'Shatter', 'Grizzly Bears'];
{
  const { g, put } = pod([SPD, SPD, ['Hill Giant']]);
  const me = g[0];
  const d = me.deckRef.unique.find(x => x.name === 'Sunken Palace');
  const trs = (d.triggers || []).filter(r => r.a.trigger && r.a.trigger.spentFrom);
  check('reading: the rider is two triggers (cast a spell; activate an ability), each naming the {1}{U} ability; that ability\'s cost keeps "Exile seven cards from your graveyard"', trs.length === 2 && trs.map(r => r.a.trigger.event).sort().join() === 'activates_ability,cast_spell' && d.manaAbilities.some(r => r.a.cost && r.a.cost.other === 'Exile seven cards from your graveyard'), trs.map(r => r.a.trigger.event));
  { const ug = require('./playtest-card-lock').useGaps(d).map(x => x.part); check('  the lock records no words:condition for it', !ug.includes('words:condition'), ug);
    check('  ...and no words:add_mana (its lossy ability is activated for its rider, Game#spentRiderFirst)', !ug.includes('words:add_mana'), ug);
    check('  ...nor any other gap', ug.length === 0, ug); }
  const sp = palace(me, put); lands(me, 'Island', 5); const ngy = filler(me, 8);
  const osp = palace(g[1], put); lands(g[1], 'Island', 2); filler(g[1], 8);
  const wd = put(me, 'Wind Drake', 'hand');
  const ok = mode(me, wd, 'hand');
  check('the AI casts Wind Drake ({2}{U}) activating Sunken Palace first: seven cards exiled, the Drake and a token copy on the battlefield', ok && ngy === 8 && me.you.graveyard.length === 1 && me.you.exile.length === 7 && me.bf.filter(o => o.def.name === 'Wind Drake').length === 2 && me.bf.some(o => o.def.name === 'Wind Drake' && o.isToken), [ok, ngy, me.you.graveyard.length, me.bf.filter(o => o.def.name === 'Wind Drake').map(o => !!o.isToken)]);
  check('  four Islands tapped (two for the Palace\'s {1}{U}, two with its {U} for the Drake)', me.bf.filter(o => o.def.name === 'Island' && o.tapped).length === 4 && sp.tapped);
  check('  the opponent\'s Sunken Palace and graveyard untouched', !osp.tapped && g[1].you.graveyard.length === 8, [osp.tapped, g[1].you.graveyard.length]);
}
{
  const { g, put } = pod([SPD, ...others]);
  const me = g[0];
  const sp = palace(me, put); filler(me, 8);
  const op = put(me, 'Opt', 'hand'); const h0 = me.you.hand.length;
  const ok = mode(me, op, 'hand');
  check('Opt paid with the Palace\'s own {T}: Add {U} (the AI takes no copy of a 1-mana spell): no copy, the graveyard kept', ok && sp.tapped && me.you.exile.length === 0 && !me.log.some(x => /copy Opt/.test(x.text)), [ok, me.you.exile.length]);
}
{
  const { g, put } = pod([SPD, ...others], { spend_rider: true });
  const me = g[0];
  palace(me, put); lands(me, 'Island', 5); filler(me, 8);
  const wd = put(me, 'Wind Drake', 'hand');
  const ok = mode(me, wd, 'hand');
  check('the person is asked, says yes: Wind Drake is copied', ok && me.asked.includes('spend_rider') && me.bf.filter(o => o.def.name === 'Wind Drake').length === 2, [ok, me.asked]);
}
{
  const { g, put } = pod([SPD, ...others], { spend_rider: false });
  const me = g[0];
  palace(me, put); lands(me, 'Island', 5); filler(me, 8);
  const wd = put(me, 'Wind Drake', 'hand');
  const ok = mode(me, wd, 'hand');
  check('the person says no: one Wind Drake, nothing exiled', ok && me.asked.includes('spend_rider') && me.bf.filter(o => o.def.name === 'Wind Drake').length === 1 && me.you.exile.length === 0, [ok, me.asked, me.you.exile.length]);
}
{
  const { g, put } = pod([SPD, ...others], {});
  const me = g[0];
  const sp = palace(me, put); lands(me, 'Island', 2); filler(me, 8);
  const r = L.tapForMana(me, sp, 'U', 0);
  const wd = put(me, 'Wind Drake', 'hand');
  const ok = mode(me, wd, 'hand');
  check('the person taps the Palace by hand for its plain {U} and spends it on Wind Drake: that mana sets off nothing (no copy)', r == null && ok && me.bf.filter(o => o.def.name === 'Wind Drake').length === 1 && !me.log.some(x => /copy Wind Drake/.test(x.text)), [r, ok, me.bf.filter(o => o.def.name === 'Wind Drake').length]);
}
{
  const { g, put } = pod([SPD, ...others], { spend_rider: true });
  const me = g[0];
  palace(me, put); lands(me, 'Island', 4); filler(me, 8);
  const ga = put(me, 'Gemstone Array'); const rec = ga.def.activated.find(x => /charge counter on/.test(x.a.text || ''));
  const info = me.activatable(ga, rec);
  if (info) { me.activate(ga, rec, info); me.flush(); settle(g[0].table); }
  check('the person activates Gemstone Array\'s {2} ability with the Palace\'s mana (asked, yes): the ability is copied, two charge counters', !!info && me.asked.includes('spend_rider') && ((ga.counters || {}).charge || 0) === 2, [!!info, me.asked, ga.counters]);
}
{
  const { g, put } = pod([SPD, ...others]);
  const me = g[0];
  const sp = palace(me, put); lands(me, 'Island', 4); filler(me, 8);
  const ga = put(me, 'Gemstone Array'); const rec = ga.def.activated.find(x => /charge counter on/.test(x.a.text || ''));
  const info = me.activatable(ga, rec);
  if (info) { me.activate(ga, rec, info); me.flush(); settle(g[0].table); }
  check('the AI pays the same {2} ability without the Palace\'s copy (an ability costing under 3): one counter, nothing exiled', !!info && ((ga.counters || {}).charge || 0) === 1 && me.you.exile.length === 0, [!!info, ga.counters, me.you.exile.length]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
