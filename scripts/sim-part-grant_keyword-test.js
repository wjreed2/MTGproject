#!/usr/bin/env node
'use strict';
// engine2/sim part P1: grant_keyword ("<who> gains/has <keyword> [for how long]"), verified on real cards. The table is
// scripts/fixtures/parts/grant_keyword.json: each row names a real card, the variation it covers, the set-up and the
// outcome the rules give; this file runs one scenario per row (a row with no scenario fails). Wording is read once by
// engine2/sim/read/grant_keyword.js; these checks assert outcomes at a small table (no DB; `npm test`).

const sim = require('../engine2/sim');
const { Table, protectedFrom } = require('../engine2/sim/table');
const E = require('../engine2/sim/effects');
const W = require('../engine2/sim/ward');
const L = require('../engine2/live/legal');
const FX = require('./fixtures/parts/grant_keyword.json');
const fx = FX.cards;
const skipsOf = (g, n) => [...((g.skips && g.skips.get(n)) || [])];

let passed = 0, failed = 0; const LOGS = [];
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`    ✓ ${label}`); }
  else { failed++; console.log(`    ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Ornithopter', cards: [...new Set(['Ornithopter', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1, commander: n === 'Ornithopter' }); }) });
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names.concat(['Plains x6', 'Swamp x6', 'Mountain x6', 'Forest x6', 'Island x4']))), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  if (process.env.LOG) LOGS.push(t);
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const kw = (o, k) => (o.home || o.g).chars(o).keywords.has(k);
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const resolveAll = (t) => { for (const x of t.games) x.flush(); t.settle(); t.run(); for (const x of t.games) x.flush(); };
const attach = (g, eq, host) => { eq.attachedTo = host; g.dirty(); if (g.table) g.table.crossDirty = true; };
const leave = (g, o) => { g.move(o, 'graveyard'); g.flush(); };
const cleanup = t => { t.cleanup(); };
/** Cast from hand with every own/enemy/creature choice falling on `aim`. */
function cast(t, g, put, name, aim, opts) {
  const one = c => (aim && c.includes(aim) ? [aim] : c.slice(0, 1));
  g.pilot.chooseOwnTargets = (gg, c) => one(c);
  g.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => one(legal ? legal() : c);
  g.pilot.chooseCreatures = (gg, c) => one(c);
  if (opts && opts.mode != null) g.pilot.chooseModes = () => [opts.mode];
  const o = put(g, name, 'hand'); t.active = g; const lib = g.you.library.length;
  const info = g.castable(o, 'hand');
  if (info) { if (opts && opts.before) opts.before(); g.cast(o, info); if (opts && opts.mid) opts.mid(); resolveAll(t); }
  return { o, info, drew: () => lib - g.you.library.length };
}
function activate(t, g, o, k, aim, x) {
  const one = c => (aim && c.includes(aim) ? [aim] : c.slice(0, 1));
  g.pilot.chooseOwnTargets = (gg, c) => one(c);
  g.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => one(legal ? legal() : c);
  g.pilot.chooseCreatures = (gg, c) => one(c);
  const rec = o.def.activated[k || 0]; t.active = g;
  const info = g.activatable(o, rec);
  if (info) { if (x != null) info.x = x; g.activate(o, rec, info); resolveAll(t); }
  return info;
}
/** Would an opponent's (or own) spell `spellName` in seat `by` be able to target `x`? (legalTarget with that spell as source) */
const canTarget = (by, put, spellName, x) => { const s = put(by, spellName, 'hand'); const ok = E.legalTarget ? E.legalTarget(by, x, { src: s }) : null; return ok; };

const SCEN = {
  boots() { const { g: [me], put } = pod([['Swiftfoot Boots', 'Grizzly Bears']]); const b = put(me, 'Grizzly Bears'), eq = put(me, 'Swiftfoot Boots'); attach(me, eq, b);
    check('equipped Bears has hexproof', kw(b, 'hexproof')); check('and haste', kw(b, 'haste')); check('the Boots themselves gain nothing', !kw(eq, 'haste'));
    leave(me, eq); check('Boots gone: no hexproof, no haste', !kw(b, 'hexproof') && !kw(b, 'haste')); },
  greaves() { const { g: [me], put } = pod([['Lightning Greaves', 'Hill Giant']]); const b = put(me, 'Hill Giant'), eq = put(me, 'Lightning Greaves'); attach(me, eq, b);
    check('haste and shroud while attached', kw(b, 'haste') && kw(b, 'shroud')); eq.attachedTo = null; me.dirty(); check('unattached: neither', !kw(b, 'haste') && !kw(b, 'shroud')); },
  collar() { const { t, g: [me, op], put } = pod([['Basilisk Collar', 'Grizzly Bears'], []]); const b = put(me, 'Grizzly Bears'), eq = put(me, 'Basilisk Collar'); attach(me, eq, b);
    check('deathtouch and lifelink', kw(b, 'deathtouch') && kw(b, 'lifelink'));
    const life = me.you.life; me.damageOpp(me.opps[0], 2, { src: b, combat: true, damage: true }); check('its damage gains its controller that much life (lifelink)', me.you.life === life + 2, [life, me.you.life]);
    leave(me, eq); check('Collar gone: neither keyword', !kw(b, 'deathtouch') && !kw(b, 'lifelink')); },
  rancor() { const { g: [me], put } = pod([['Rancor', 'Grizzly Bears']]); const b = put(me, 'Grizzly Bears'); const r = put(me, 'Rancor', 'battlefield', { attachTo: b });
    check('enchanted Bears has trample', kw(b, 'trample')); check('and +2/+0', me.chars(b).power === 4, me.chars(b).power); leave(me, r); check('Rancor gone: no trample', !kw(b, 'trample')); },
  lavaspur() { const { g: [me], put } = pod([['Lavaspur Boots', 'Grizzly Bears']]); const b = put(me, 'Grizzly Bears'), eq = put(me, 'Lavaspur Boots'); attach(me, eq, b);
    check('haste and ward', kw(b, 'haste') && kw(b, 'ward')); const ins = W.instances(me, b); check('one ward instance, cost {1}', ins.length === 1 && /\{1\}/.test(String(ins[0].text || '') + JSON.stringify(ins[0].cost && ins[0].cost.mana || ins[0].cost || '')), ins.map(i => [i.text, i.cost])); },
  sofaf() { const { g: [me, op], put } = pod([['Sword of Feast and Famine', 'Grizzly Bears'], ['Doom Blade', 'Disfigure', 'Lightning Bolt', 'Hill Giant', 'Vengeful Ancestor']]); const b = put(me, 'Grizzly Bears'), eq = put(me, 'Sword of Feast and Famine'); attach(me, eq, b);
    check('protection from black: Doom Blade cannot target it', canTarget(op, put, 'Doom Blade', b) === false);
    check('nor Disfigure', canTarget(op, put, 'Disfigure', b) === false);
    check('Lightning Bolt (red) can', canTarget(op, put, 'Lightning Bolt', b) === true);
    const giant = put(op, 'Hill Giant'), anc = put(op, 'Vengeful Ancestor');
    check('damage from a black source is prevented', protectedFrom(me, b, { def: { colors: ['B'], types: new Set(['instant']) } }) === true);
    check('from a red creature it is not', protectedFrom(me, b, giant) === false);
    check('a red creature can block it', me.table.canBlock(op, giant, me, b) === true); },
  sowap() { const { g: [me, op], put } = pod([['Sword of Wealth and Power', 'Grizzly Bears'], ['Shock', 'Flametongue Kavu']]); const b = put(me, 'Grizzly Bears'), eq = put(me, 'Sword of Wealth and Power'); attach(me, eq, b);
    check('an instant (Shock) cannot target it', canTarget(op, put, 'Shock', b) === false);
    const fk = put(op, 'Flametongue Kavu', 'hand'); check("a creature's ability (Flametongue Kavu) can", E.legalTarget(op, b, { src: fk }) === true); },
  blade() { const { g: [me, op], put } = pod([['Dragonfire Blade', 'Grizzly Bears', 'Shock'], ['Shock', 'Lightning Helix']]); const b = put(me, 'Grizzly Bears'), eq = put(me, 'Dragonfire Blade'); attach(me, eq, b);
    check("an opponent's monocolored Shock cannot target it", canTarget(op, put, 'Shock', b) === false);
    check('multicolored Lightning Helix can', canTarget(op, put, 'Lightning Helix', b) === true);
    check("its controller's own Shock can (hexproof is about opponents)", canTarget(me, put, 'Shock', b) === true); },
  aura_off() { const { t, g: [me], put } = pod([['Sword of Feast and Famine', 'Grizzly Bears', 'Rancor', 'Bonesplitter']]); const b = put(me, 'Grizzly Bears'); const r = put(me, 'Rancor', 'battlefield', { attachTo: b }); const bs = put(me, 'Bonesplitter'); attach(me, bs, b);
    const eq = put(me, 'Sword of Feast and Famine'); attach(me, eq, b); me.sba();
    check('Rancor (green) falls off: in the graveyard', r.zone === 'graveyard', r.zone); check('Bonesplitter (colourless) stays attached', bs.attachedTo === b); },
  whip() { const { g: [me, op], put } = pod([['Whip of Erebos', 'Grizzly Bears', 'Hill Giant'], ['Llanowar Elves']]); const b = put(me, 'Grizzly Bears'), h = put(me, 'Hill Giant'), e = put(op, 'Llanowar Elves'); const w = put(me, 'Whip of Erebos');
    check('both creatures you control have lifelink', kw(b, 'lifelink') && kw(h, 'lifelink')); check("the opponent's do not", !kw(e, 'lifelink')); leave(me, w); check('Whip gone: none', !kw(b, 'lifelink') && !kw(h, 'lifelink')); },
  asceticism() { const { g: [me, op], put } = pod([['Asceticism', 'Grizzly Bears', 'Murder'], ['Murder']]); const b = put(me, 'Grizzly Bears'), a = put(me, 'Asceticism');
    check('Bears has hexproof', kw(b, 'hexproof')); check('an opponent cannot target it', canTarget(op, put, 'Murder', b) === false); check('its controller can', canTarget(me, put, 'Murder', b) === true);
    leave(me, a); check('Asceticism gone: an opponent can', E.legalTarget(op, b, { src: op.you.hand.find(x => x.def.name === 'Murder') }) === true); },
  memorial() { const { g: [me, op], put } = pod([["Akroma's Memorial", 'Grizzly Bears'], ['Lightning Bolt']]); const b = put(me, 'Grizzly Bears'); put(me, "Akroma's Memorial");
    check('flying, first strike, vigilance, trample, haste', ['flying', 'first strike', 'vigilance', 'trample', 'haste'].every(k => kw(b, k)));
    check('protection from red: Bolt cannot target it', canTarget(op, put, 'Lightning Bolt', b) === false); },
  crossroads() { const { g: [me, op], put } = pod([['Concordant Crossroads', 'Grizzly Bears'], ['Hill Giant']]); const b = put(me, 'Grizzly Bears'), h = put(op, 'Hill Giant'); put(me, 'Concordant Crossroads');
    check('your creature has haste', kw(b, 'haste')); check("another player's creature has haste too (All creatures)", kw(h, 'haste')); },
  archetype() { const { g: [me], put } = pod([['Archetype of Courage', 'Grizzly Bears']]); const b = put(me, 'Grizzly Bears'), a = put(me, 'Archetype of Courage');
    check('Bears has first strike', kw(b, 'first strike')); check('the Archetype too (creatures you control)', kw(a, 'first strike')); leave(me, a); check('Archetype gone: none', !kw(b, 'first strike')); },
  bloodghast() { const { g: [me, op], put } = pod([['Bloodghast'], []]); const bg = put(me, 'Bloodghast'); op.you.life = 20; me.dirty(); check('opponent at 20: no haste', !kw(bg, 'haste')); op.you.life = 10; me.dirty(); op.dirty(); me._cache = {}; check('opponent at 10: haste', kw(bg, 'haste')); },
  ascendant() { const { g: [me], put } = pod([['Serra Ascendant']]); const s = put(me, 'Serra Ascendant'); me.you.life = 20; me.dirty(); check('at 20 life: no flying', !kw(s, 'flying')); me.you.life = 30; me.dirty(); check('at 30 life: flying', kw(s, 'flying')); },
  helm() { const { g: [me], put } = pod([["Champion's Helm", 'Grizzly Bears', 'Heliod, Sun-Crowned']]); const b = put(me, 'Grizzly Bears'), eq = put(me, "Champion's Helm"); attach(me, eq, b);
    check('nonlegendary Bears: no hexproof', !kw(b, 'hexproof')); const hl = put(me, 'Heliod, Sun-Crowned'); attach(me, eq, hl); check('legendary Heliod: hexproof', kw(hl, 'hexproof')); },
  heroic() { const { t, g: [me], put } = pod([['Heroic Intervention', 'Grizzly Bears', 'Sol Ring']]); lands(me, put, 'Forest', 2); const b = put(me, 'Grizzly Bears'), sr = put(me, 'Sol Ring');
    cast(t, me, put, 'Heroic Intervention'); check('Bears: hexproof and indestructible', kw(b, 'hexproof') && kw(b, 'indestructible')); check('Sol Ring (a noncreature permanent) too', kw(sr, 'hexproof') && kw(sr, 'indestructible'));
    cleanup(t); check('after the cleanup step: gone', !kw(b, 'hexproof') && !kw(sr, 'indestructible')); },
  boros_ind() { const { t, g: [me], put } = pod([['Boros Charm', 'Grizzly Bears']]); lands(me, put, 'Mountain', 1); lands(me, put, 'Plains', 1); const b = put(me, 'Grizzly Bears');
    cast(t, me, put, 'Boros Charm', null, { mode: 1 }); check('Bears indestructible until end of turn', kw(b, 'indestructible')); cleanup(t); check('gone after cleanup', !kw(b, 'indestructible')); },
  vault() { const { t, g: [me], put } = pod([['Vault of the Archangel', 'Grizzly Bears', 'Hill Giant']]); lands(me, put, 'Plains', 2); lands(me, put, 'Swamp', 2); const b = put(me, 'Grizzly Bears'), h = put(me, 'Hill Giant'), v = put(me, 'Vault of the Archangel');
    const info = activate(t, me, v, me.def ? 0 : 0); const rec = v.def.activated.findIndex(r => /deathtouch/i.test(r.a.text || '')); if (!info || !kw(b, 'deathtouch')) activate(t, me, v, rec);
    check('both creatures: deathtouch and lifelink', kw(b, 'deathtouch') && kw(b, 'lifelink') && kw(h, 'deathtouch') && kw(h, 'lifelink')); cleanup(t); check('gone after cleanup', !kw(b, 'deathtouch')); },
  boros_ds() { const { t, g: [me, op], put } = pod([['Boros Charm', 'Grizzly Bears'], ['Hill Giant']]); lands(me, put, 'Mountain', 1); lands(me, put, 'Plains', 1); const b = put(me, 'Grizzly Bears'), h = put(op, 'Hill Giant'); me.isHuman = true;   // the person's seat: any creature is offered
    cast(t, me, put, 'Boros Charm', h, { mode: 2 }); check("the opponent's Hill Giant has double strike", kw(h, 'double strike')); check('Bears does not', !kw(b, 'double strike')); },
  wolfrun() { const { t, g: [me], put } = pod([['Kessig Wolf Run', 'Grizzly Bears']]); lands(me, put, 'Mountain', 2); lands(me, put, 'Forest', 2); const b = put(me, 'Grizzly Bears'), k = put(me, 'Kessig Wolf Run');
    const rec = k.def.activated.findIndex(r => /trample/i.test(r.a.text || '')); activate(t, me, k, rec, b, 2);
    check('Bears gains trample', kw(b, 'trample')); check('and +X/+0 (X = 2)', me.chars(b).power === 4, me.chars(b).power); },
  tamiyo() { const { t, g: [me], put } = pod([["Tamiyo's Safekeeping", 'Grizzly Bears', 'Hill Giant']]); lands(me, put, 'Forest', 1); const b = put(me, 'Grizzly Bears'), h = put(me, 'Hill Giant'); const life = me.you.life;
    cast(t, me, put, "Tamiyo's Safekeeping", b); check('the one target has hexproof and indestructible', kw(b, 'hexproof') && kw(b, 'indestructible')); check('nothing else does', !kw(h, 'hexproof') && !kw(h, 'indestructible')); check('you gain 2 life', me.you.life === life + 2); },
  leap() { const { t, g: [me, op], put } = pod([['Leap'], ['Grizzly Bears']]); lands(me, put, 'Island', 1); const b = put(op, 'Grizzly Bears'); me.isHuman = true;
    const c = cast(t, me, put, 'Leap', b, { before: () => { t.running = true; }, mid: () => { op.move(b, 'graveyard'); t.running = false; } });
    check('nothing gains flying', !me.bf.concat(op.bf).some(o => kw(o, 'flying') && o.def.name !== 'Ornithopter')); check('its only target is gone: the whole spell does nothing (no card drawn, 608.2b)', c.drew() === 0, c.drew()); check('Leap is in the graveyard', c.o.zone === 'graveyard', c.o.zone); },
  leap_opp() { const { t, g: [me, op], put } = pod([['Leap'], ['Hill Giant']]); lands(me, put, 'Island', 1); const h = put(op, 'Hill Giant'); me.isHuman = true;
    const c = cast(t, me, put, 'Leap', h); check("the opponent's Hill Giant has flying", kw(h, 'flying')); check('and you draw a card', c.drew() === 1, c.drew()); cleanup(t); check('gone after cleanup', !kw(h, 'flying')); },
  heliod() { const { t, g: [me], put } = pod([['Heliod, Sun-Crowned', 'Grizzly Bears']]); lands(me, put, 'Plains', 2); const b = put(me, 'Grizzly Bears'), hl = put(me, 'Heliod, Sun-Crowned');
    const rec = hl.def.activated.findIndex(r => /lifelink/i.test(r.a.text || '')); activate(t, me, hl, rec, b); check('Bears has lifelink', kw(b, 'lifelink')); check('Heliod ("another") does not', !kw(hl, 'lifelink')); },
  mother() { const { t, g: [me, op], put } = pod([['Mother of Runes', 'Grizzly Bears'], ['Hill Giant', 'Lightning Bolt', 'Doom Blade']]); const b = put(me, 'Grizzly Bears'), m = put(me, 'Mother of Runes'); put(op, 'Hill Giant');
    let asked = null; me.pilot.chooseColor = (gg, src, ctx) => { asked = ctx && ctx.forProtection; return 'R'; };
    activate(t, me, m, 0, b); check('the colour is chosen as it resolves, for the creature it targets', asked && asked[0] === b, asked && asked.map(o => o.def.name));
    check('Bears has protection from red: Bolt cannot target it', canTarget(op, put, 'Lightning Bolt', b) === false); check('Doom Blade (black) can', canTarget(op, put, 'Doom Blade', b) === true);
    check('red damage to it is prevented', protectedFrom(me, b, op.bf.find(o => o.def.name === 'Hill Giant')) === true); cleanup(t); check('gone after cleanup', canTarget(op, put, 'Lightning Bolt', b) === true); },
  gods_willing() { const { t, g: [me, op], put } = pod([['Gods Willing', 'Grizzly Bears'], ['Doom Blade']]); lands(me, put, 'Plains', 1); const b = put(me, 'Grizzly Bears'); me.pilot.chooseColor = () => 'B';
    cast(t, me, put, 'Gods Willing', b); check('protection from the chosen colour (black): Doom Blade cannot target it', canTarget(op, put, 'Doom Blade', b) === false); },
  skrelv() { const { t, g: [me, op], put } = pod([['Skrelv, Defector Mite', 'Grizzly Bears'], ['Shock', 'Doom Blade']]); lands(me, put, 'Plains', 2); const b = put(me, 'Grizzly Bears'), s = put(me, 'Skrelv, Defector Mite'); me.pilot.chooseColor = () => 'R';
    const rec = s.def.activated.findIndex(r => /toxic/i.test(r.a.text || '')); activate(t, me, s, rec, b);
    check('Bears has toxic 1', kw(b, 'toxic') && me.toxicTotal(b) === 1, me.toxicTotal && me.toxicTotal(b)); check('hexproof from red: Shock cannot target it', canTarget(op, put, 'Shock', b) === false); check('Doom Blade can', canTarget(op, put, 'Doom Blade', b) === true); },
  portal() { const { t, g: [me], put } = pod([["Justiciar's Portal", 'Grizzly Bears']]); lands(me, put, 'Plains', 2); const b = put(me, 'Grizzly Bears'); const e0 = b.bfEntries;
    cast(t, me, put, "Justiciar's Portal", b); check('Bears came back (a new object)', b.zone === 'battlefield' && b.bfEntries === e0 + 1, [b.zone, e0, b.bfEntries]); check('with first strike', kw(b, 'first strike')); cleanup(t); check('gone after cleanup', !kw(b, 'first strike')); },
  asc_regen() { const { t, g: [me], put } = pod([['Asceticism', 'Grizzly Bears']]); lands(me, put, 'Forest', 2); const a = put(me, 'Asceticism'), b = put(me, 'Grizzly Bears');
    const rec = a.def.activated.findIndex(r => /regenerate/i.test(r.a.text || '')); activate(t, me, a, rec, b); check('Bears has a regeneration shield', !!(b.regen && b.regen.n >= 1), b.regen);
    me.destroy(b); me.sba(); check('destroyed: it regenerates, tapped', b.zone === 'battlefield' && b.tapped, [b.zone, b.tapped]); },
  yahenni() { const { t, g: [me], put } = pod([['Yahenni, Undying Partisan', 'Memnite']]); const y = put(me, 'Yahenni, Undying Partisan'); put(me, 'Memnite');
    activate(t, me, y, 0); check('Yahenni has indestructible', kw(y, 'indestructible')); cleanup(t); check('gone after cleanup', !kw(y, 'indestructible')); },
  sabertooth() { const { t, g: [me], put } = pod([['Temur Sabertooth', 'Memnite']]); lands(me, put, 'Forest', 2); const s = put(me, 'Temur Sabertooth'), mm = put(me, 'Memnite');
    activate(t, me, s, 0, mm); check('Memnite returned to hand', mm.zone === 'hand', mm.zone); check('Sabertooth has indestructible', kw(s, 'indestructible')); },
  familiar() { const { t, g: [me, op], put } = pod([['Nightscape Familiar'], ['Murder']]); lands(me, put, 'Swamp', 2); const f = put(me, 'Nightscape Familiar');
    const rec = f.def.activated.findIndex(r => /regenerate/i.test(r.a.text || '')); activate(t, me, f, rec); check('a regeneration shield', !!(f.regen && f.regen.n >= 1), f.regen);
    me.destroy(f); me.sba(); check('destroyed: regenerated, still on the battlefield, tapped', f.zone === 'battlefield' && f.tapped, [f.zone, f.tapped]); },
  welding() { const { t, g: [me], put } = pod([['Welding Jar', 'Sol Ring']]); const w = put(me, 'Welding Jar'), sr = put(me, 'Sol Ring'); activate(t, me, w, 0, sr); check('Sol Ring has a regeneration shield (the target)', !!(sr.regen && sr.regen.n >= 1), sr.regen); },
  helmhost() { const { t, g: [me], put } = pod([['Helm of the Host', 'Grizzly Bears']]); const b = put(me, 'Grizzly Bears'), hm = put(me, 'Helm of the Host'); attach(me, hm, b); b.sick = true;
    const made = []; const mv0 = me.move.bind(me); me.move = (o, z, mo) => { const r = mv0(o, z, mo); if (z === 'battlefield' && o.isToken) made.push(o); return r; };
    me.emit('begin_combat', { controller: 'you' }); resolveAll(me.table); me.move = mv0;
    check('the token it made gained haste (lastRef: not the equipped creature)', me.log.some(l => /Copy of equipped creature gains haste/.test(l.text || String(l))), made.map(o => o.def.name));
    check('Bears itself does not', !kw(b, 'haste'));
    // (a create_token fault outside this part: the token should be a copy of Grizzly Bears; recorded in QUEUE.md for P5)
  },
  warboss() { const { t, g: [me], put } = pod([['Legion Warboss']]); put(me, 'Legion Warboss'); me.emit('begin_combat', { controller: 'you' }); resolveAll(t);
    const tok = me.bf.find(o => o.isToken && /Goblin/.test(o.def.name)); check('a Goblin token', !!tok); check('it has haste', tok && kw(tok, 'haste')); },
  flameshadow() { const { t, g: [me], put } = pod([['Flameshadow Conjuring', 'Hill Giant']]); lands(me, put, 'Mountain', 2); put(me, 'Flameshadow Conjuring'); me.pilot.chooseMayPay = () => true; me.pilot.chooseMay = () => true;
    put(me, 'Hill Giant'); resolveAll(t); const tok = me.bf.find(o => o.isToken && o.def.name === 'Hill Giant'); check('a token copy of Hill Giant', !!tok); check('it has haste', tok && kw(tok, 'haste')); },
  whip_ret() { const { t, g: [me], put } = pod([['Whip of Erebos', 'Grizzly Bears']]); lands(me, put, 'Swamp', 4); const w = put(me, 'Whip of Erebos'); const b = put(me, 'Grizzly Bears', 'graveyard');
    const rec = w.def.activated.findIndex(r => /return/i.test(r.a.text || '')); activate(t, me, w, rec, b); check('Bears is back', b.zone === 'battlefield', b.zone); check('it has haste', b.zone === 'battlefield' && kw(b, 'haste')); },
  bond() { const { t, g: [me, op], put } = pod([['Bond of Revival', 'Grizzly Bears'], []]); lands(me, put, 'Swamp', 5); const b = put(me, 'Grizzly Bears', 'graveyard');
    const cb = cast(t, me, put, 'Bond of Revival', b); if (!cb.info) console.log('      (not castable: lands ' + me.bf.filter(o => o.def.isLand).length + ', mv ' + cb.o.def.mv + ', bears ' + b.zone + ')'); check('Bears is back with haste', b.zone === 'battlefield' && kw(b, 'haste'));
    cleanup(t); check('still has haste after this turn (until your next turn)', kw(b, 'haste')); me.endNextTurnMods(); check('gone when your next turn begins', !kw(b, 'haste')); },
  chainer() { const { t, g: [me, op], put } = pod([['Chainer, Nightmare Adept', 'Hill Giant'], []]); put(me, 'Chainer, Nightmare Adept'); const h = put(me, 'Hill Giant'); resolveAll(t);
    check('a creature that entered without being cast has haste', kw(h, 'haste')); cleanup(t); check('it lasts through the cleanup (until your next turn)', kw(h, 'haste')); },
  teferi() { const { t, g: [me, op], put } = pod([["Teferi's Protection"], ['Lightning Bolt']]); lands(me, put, 'Plains', 3); cast(t, me, put, "Teferi's Protection"); check('you have protection from everything (no opponent can target you)', me.playerHexproof() === true); t._beginTurn(op); check('still on during the next player\'s turn', me.playerHexproof() === true); t._beginTurn(me); check('it ends when your next turn begins', me.playerHexproof() === false); },
  onering() { const { t, g: [me], put } = pod([['The One Ring']]); lands(me, put, 'Plains', 4); cast(t, me, put, 'The One Ring'); check('you have protection from everything', !!me.you.protected); },
  dawn() { const { t, g: [me], put } = pod([["Dawn's Truce", 'Grizzly Bears']]); lands(me, put, 'Plains', 2); const b = put(me, 'Grizzly Bears'); me.pilot.chooseGift = () => false;
    cast(t, me, put, "Dawn's Truce"); check('you have hexproof this turn', me.playerHexproof() === true); check('Bears has hexproof', kw(b, 'hexproof')); check('Bears is not indestructible (no gift)', !kw(b, 'indestructible')); },
  solitary() { const { g: [me], put } = pod([['Solitary Confinement']]); put(me, 'Solitary Confinement'); check('you have shroud', me.playerShroud() === true); check('so no opponent can target you', me.playerHexproof() === true); },
  leyline() { const { g: [me], put } = pod([['Leyline of Sanctity']]); const l = put(me, 'Leyline of Sanctity'); check('you have hexproof', me.playerHexproof() === true); leave(me, l); check('gone when it leaves', me.playerHexproof() === false); },
  aegis() { const { g: [me], put } = pod([['Aegis of the Gods']]); put(me, 'Aegis of the Gods'); check('you have hexproof', me.playerHexproof() === true); },
  conscripts() { const { t, g: [me, op], put } = pod([['Zealous Conscripts'], ['Hill Giant']]); const h = put(op, 'Hill Giant'); h.sick = true; me.pilot.chooseEnemyTargets = (gg, c, n, w, legal) => [h]; me.pilot.chooseCreatures = (gg, c) => [h];
    put(me, 'Zealous Conscripts'); resolveAll(t); const mine = me.bf.find(o => o.def.name === 'Hill Giant'); check('you control Hill Giant', !!mine); check('it gains haste', mine && kw(mine, 'haste')); },
  ancestor() { const { t, g: [me, op], put } = pod([['Vengeful Ancestor'], ['Hill Giant']]); const h = put(op, 'Hill Giant'); me.pilot.chooseEnemyTargets = (gg, c) => [h]; put(me, 'Vengeful Ancestor'); resolveAll(t);
    check('Hill Giant is goaded (by you)', !!(h.goad && h.goad.by === me), h.goad && Object.keys(h.goad)); },
  gideon() { const { t, g: [me], put } = pod([['Gideon Blackblade', 'Grizzly Bears']]); const gd = put(me, 'Gideon Blackblade'), b = put(me, 'Grizzly Bears');
    const rec = gd.def.loyaltyAbilities && gd.def.loyaltyAbilities.length ? null : null; const e = [].concat(...['activated', 'loyaltyAbilities'].map(k => (gd.def[k] || []).map(r => r.a ? r.a.effects : r.effects))).flat().find(x => x && x.op === 'grant_keyword' && /or/.test(x.keyword || ''));
    const did = E.run(me, [e], { src: gd, abilityText: '+1: …' }); check('a choice of keywords: nothing granted', !kw(b, 'vigilance') && !kw(b, 'lifelink') && !kw(b, 'indestructible')); check('a gap is recorded', skipsOf(me, 'Gideon Blackblade').some(r => /choice of keywords/.test(r)), skipsOf(me, 'Gideon Blackblade')); },
  giver() { const { t, g: [me], put } = pod([['Giver of Runes', 'Grizzly Bears']]); const gv = put(me, 'Giver of Runes'), b = put(me, 'Grizzly Bears'); activate(t, me, gv, 0, b);
    check('protection from colorless or a colour: nothing granted', !kw(b, 'protection')); check('a gap is recorded', skipsOf(me, 'Giver of Runes').some(r => /protection quality not read/.test(r)), skipsOf(me, 'Giver of Runes')); },
  conscription() { const { g: [me], put } = pod([['Eldrazi Conscription', 'Grizzly Bears']]); const b = put(me, 'Grizzly Bears'); const c = put(me, 'Eldrazi Conscription', 'battlefield', { attachTo: b }); me.audit(c);
    check('trample is granted', kw(b, 'trample')); check('annihilator is a recorded gap', skipsOf(me, 'Eldrazi Conscription').some(r => /annihilator/.test(r)), skipsOf(me, 'Eldrazi Conscription')); },
  tannuk() { const { t, g: [me], put } = pod([['Tannuk, Steadfast Second', 'Hill Giant', 'Serra Angel', 'Grizzly Bears']]); put(me, 'Tannuk, Steadfast Second'); const h = put(me, 'Hill Giant', 'hand'), s = put(me, 'Serra Angel', 'hand'), b = put(me, 'Grizzly Bears');
    const a = L.altOf(h.def, 'warp', me, h); check('a red creature card in hand has warp {2}{R}', !!a && a.cost === '{2}{R}', a); check('a white one does not', !L.altOf(s.def, 'warp', me, s)); check('other creatures you control have haste', kw(b, 'haste')); me.audit(me.bf.find(o => o.def.name === 'Tannuk, Steadfast Second')); check('no gap', !skipsOf(me, 'Tannuk, Steadfast Second').length, skipsOf(me, 'Tannuk, Steadfast Second')); },
  ninjateen() { const { g: [me], put } = pod([['Ninja Teen']]); const n = put(me, 'Ninja Teen'); me.audit(n); check('no grant_keyword gap (sneak read by cards.js)', !skipsOf(me, 'Ninja Teen').some(r => /grant_keyword/.test(r)), skipsOf(me, 'Ninja Teen')); check('def.gySneak read', !!n.def.gySneak); },
};

console.log('part: grant_keyword (P1) — ' + FX.table.length + ' rows');
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
for (const r of FX.table) {
  if (ONLY && !ONLY.has(r.id)) continue;
  console.log(`  ${r.card} [${r.variation}] — ${r.expect}`);
  if (!SCEN[r.id]) { check('scenario exists for row ' + r.id, false); continue; }
  try { SCEN[r.id](); } catch (err) { check('row ' + r.id + ' ran', false, err.stack.split('\n').slice(0, 3).join(' | ')); }
}
// every variation the reader produces is in the table, with three cards or more
const V = ['attached', 'each creature you control', 'another player', 'until end of turn', 'while a condition', 'until your next turn', 'one-shot', 'static', 'parameter', 'several keywords', 'source leaves', 'what the ability just made', 'what came back', 'the player', 'regenerate', 'unread'];
for (const v of V) { const n = new Set(FX.table.filter(r => r.variation.includes(v)).map(r => r.card)).size; check(`variation "${v}": ${n} cards in the table (3 or more)`, n >= 3, n); }
if (process.env.LOG) for (const t of LOGS) for (const g of t.games) console.log(g.name + ':\n  ' + g.log.slice(-+process.env.LOG).map(l => l.text || String(l)).join('\n  '));
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
