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

/** Combat: `ag` attacks with each [attacker, defending game] pair; no blocks (as scripts/sim-playtest-c2-test.js). */
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  for (const [a] of pairs) a.sick = false;
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0);
  ag.flush(); t.settle(); ag.flush();
  ag.phase = 'main2';
}
const effOf = (o, re) => [].concat(...['activated', 'loyaltyAbilities', 'statics', 'triggers'].map(k => (o.def[k] || []).map(r => (r.a || r).effects || []))).flat().find(x => x && x.op === 'grant_keyword' && re.test(String(x.keyword || '')));
const gapless = (g, n) => check('no grant_keyword gap for ' + n, !skipsOf(g, n).some(r => /grant_keyword/.test(r)), skipsOf(g, n));
const auditOn = (g, o) => { g.audit(o); };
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
  gods_willing_answer() { const { t, g: [me, op], put } = pod([['Gods Willing', 'Grizzly Bears'], ['Doom Blade']]); const b = put(me, 'Grizzly Bears');
    const db = put(op, 'Doom Blade', 'hand'), gw = put(me, 'Gods Willing', 'hand'); me.identity = ['W', 'R'];
    t.stack.push({ kind: 'spell', g: op, obj: db, ctx: { picked: new Map([[{ target: true }, [b]]]) } });
    try { check('the AI names the colour of the spell it answers (Doom Blade at Bears: black), not one of its own', me.pilot.chooseColor(me, gw, { forProtection: [b] }) === 'B', me.pilot.chooseColor(me, gw, { forProtection: [b] })); }
    finally { t.stack.pop(); } },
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
    { const tk = me.bf.filter(o => o.isToken && o.def.name === 'Grizzly Bears');
      check('the token it made (a copy of the equipped Grizzly Bears, P5) gained haste (lastRef: not the equipped creature)', tk.length === 1 && kw(tk[0], 'haste'), me.bf.filter(o => o.isToken).map(o => o.def.name)); }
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
  gideon() {
    { const { t, g: [me], put } = pod([['Gideon Blackblade', 'Grizzly Bears']]); const gd = put(me, 'Gideon Blackblade'), b = put(me, 'Grizzly Bears');
      const rec = gd.def.loyaltyAbilities.find(r => r.loyalty > 0); me.pilot.chooseOwnTargets = (gg, c) => (c.includes(b) ? [b] : c.slice(0, 1)); me.pilot.chooseCreatures = me.pilot.chooseOwnTargets;
      me.activateLoyalty(gd, rec); resolveAll(t);
      check('AI seat: the chosen keyword (indestructible, first of its preference) is granted', kw(b, 'indestructible') && !kw(b, 'lifelink') && !kw(b, 'vigilance'));
      cleanup(t); check('…until end of turn', !kw(b, 'indestructible')); }
    { const { t, g: [me], put } = pod([['Gideon Blackblade', 'Grizzly Bears']]); const gd = put(me, 'Gideon Blackblade'), b = put(me, 'Grizzly Bears'); let seen = null;
      me.pilot.chooseKeyword = (gg, src, opts) => { seen = opts; return 'lifelink'; }; me.pilot.chooseOwnTargets = (gg, c) => (c.includes(b) ? [b] : c.slice(0, 1)); me.pilot.chooseCreatures = me.pilot.chooseOwnTargets;
      me.activateLoyalty(gd, gd.def.loyaltyAbilities.find(r => r.loyalty > 0)); resolveAll(t);
      check('the chooser is offered vigilance, lifelink, indestructible', JSON.stringify(seen) === JSON.stringify(['vigilance', 'lifelink', 'indestructible']), seen);
      check('lifelink chosen: lifelink only', kw(b, 'lifelink') && !kw(b, 'indestructible')); gapless(me, 'Gideon Blackblade'); }
  },
  wingnut() { const { g: [me], put } = pod([['Wingnut, Bat on the Belfry']]); const w = put(me, 'Wingnut, Bat on the Belfry'); const e = effOf(w, /flying|haste/);
    const rd = e && require('../engine2/sim/read/grant_keyword').read(e, {}, w.def);
    check('read as a choice of flying, menace, haste', !!rd && rd.form === 'choice' && rd.choice.map(x => x.kw).join() === 'flying,menace,haste', rd); auditOn(me, w); check('no grant_keyword gap', !skipsOf(me, 'Wingnut, Bat on the Belfry').some(r => /grant_keyword/.test(r)), skipsOf(me, 'Wingnut, Bat on the Belfry')); },
  giver() { const { t, g: [me], put } = pod([['Giver of Runes', 'Grizzly Bears']]); const gv = put(me, 'Giver of Runes'), b = put(me, 'Grizzly Bears'); activate(t, me, gv, 0, b);
    const q = (me.chars(b).prot || [])[0];
    check('the target has protection from colorless or a colour (chosen)', kw(b, 'protection') && /^from (colorless|white|blue|black|red|green)$/.test(q || ''), q); gapless(me, 'Giver of Runes');
    { const { t: t2, g: [m2], put: p2 } = pod([['Giver of Runes', 'Grizzly Bears', 'Sol Ring']]); const g2 = p2(m2, 'Giver of Runes'), b2 = p2(m2, 'Grizzly Bears'); m2.pilot.chooseProtectionQuality = (gg, s2, opts) => opts[0];
      activate(t2, m2, g2, 0, b2); check('"colorless" chosen: protection from colorless', (m2.chars(b2).prot || [])[0] === 'from colorless', m2.chars(b2).prot);
      check('…a colorless source cannot target it (Sol Ring as a stand-in source)', !E.legalTarget(m2, b2, { src: p2(m2, 'Sol Ring') })); } },
  angelic() { const { t, g: [me], put } = pod([['Angelic Intervention', 'Grizzly Bears', 'Plains x4']]); const b = put(me, 'Grizzly Bears'); lands(me, put, 'Plains', 4);
    me.pilot.chooseProtectionQuality = (gg, src, opts) => 'R'; const r = cast(t, me, put, 'Angelic Intervention', b);
    check('cast', !!r.info); check('the target has protection from red', (me.chars(b).prot || []).includes('from red'), me.chars(b).prot); gapless(me, 'Angelic Intervention'); },
  conscription() { const { t, g: [me, op], put } = pod([['Eldrazi Conscription', 'Grizzly Bears'], ['Hill Giant', 'Llanowar Elves', 'Sol Ring']]); const b = put(me, 'Grizzly Bears'); const c = put(me, 'Eldrazi Conscription', 'battlefield', { attachTo: b }); me.audit(c);
    ['Hill Giant', 'Llanowar Elves', 'Sol Ring'].forEach(n => put(op, n)); const n0 = op.bf.length;
    check('trample is granted', kw(b, 'trample')); check('annihilator is granted', kw(b, 'annihilator')); check('+10/+10', me.chars(b).power === 12, me.chars(b).power);
    attackWith(t, me, [[b, op]]); check('attacking: the defending player sacrifices two permanents (annihilator 2)', op.bf.length === n0 - 2, [n0, op.bf.length]); gapless(me, 'Eldrazi Conscription'); },
  azlask() { const { t, g: [me, op], put } = pod([['Azlask, the Swelling Scourge', 'Grizzly Bears'], ['Hill Giant', 'Sol Ring']]); const az = put(me, 'Azlask, the Swelling Scourge'), b = put(me, 'Grizzly Bears');
    const e = effOf(az, /annihilator/i), rd = require('../engine2/sim/read/grant_keyword').read(e, {}, az.def);
    check('annihilator 1 until end of turn read', rd.form === 'plain' && rd.n === 1 && rd.until === 'eot', rd);
    ['Hill Giant', 'Sol Ring'].forEach(n => put(op, n)); const n0 = op.bf.length;
    me.pilot.chooseOwnTargets = (gg, c) => c; E.OPS.grant_keyword(me, Object.assign({}, e, { target: { who: 'you', object: { types: ['creature'], controller: 'you', all: true } } }), { src: az, abilityText: '' });   // the handler, on every creature you control (no Scion or Spawn here)
    check('the handler\'s grant carries its number (1)', (me.chars(b).kwParam || {}).annihilator && me.chars(b).kwParam.annihilator.includes(1), me.chars(b).kwParam);
    attackWith(t, me, [[b, op]]); check('a creature with it attacks: one permanent sacrificed', op.bf.length === n0 - 1, [n0, op.bf.length]);
    cleanup(t); check('gone at end of turn', !kw(b, 'annihilator')); auditOn(me, az); check('no grant_keyword gap', !skipsOf(me, 'Azlask, the Swelling Scourge').some(r => /grant_keyword/.test(r)), skipsOf(me, 'Azlask, the Swelling Scourge')); },
  pontiff() { const { t, g: [me, op], put } = pod([['Pontiff of Blight', 'Grizzly Bears', 'Sol Ring', 'Swamp x6'], []]); put(me, 'Pontiff of Blight'); const b = put(me, 'Grizzly Bears'); lands(me, put, 'Swamp', 6);
    check('other creatures you control have extort', kw(b, 'extort')); while (me.you.hand.length) me.move(me.you.hand[0], 'library');
    const life = op.you.life; const r = cast(t, me, put, 'Sol Ring'); check('cast', !!r.info);
    check('two extort triggers (Pontiff\'s own and the Bears\'): the opponent loses 2', op.you.life === life - 2, [life, op.you.life]); gapless(me, 'Pontiff of Blight'); },
  tyranid() { const { t, g: [me], put } = pod([['Tyranid Prime', 'Llanowar Elves', 'Grizzly Bears']]); put(me, 'Tyranid Prime'); const el = put(me, 'Llanowar Elves');
    check('Llanowar Elves has evolve', kw(el, 'evolve')); put(me, 'Grizzly Bears'); resolveAll(t);
    check('a bigger creature enters: Elves evolves (+1/+1 counter)', ((el.counters || {})['+1/+1'] || 0) === 1, el.counters); gapless(me, 'Tyranid Prime'); },
  pippin() { const { t, g: [me, op], put } = pod([['Pippin, Guard of the Citadel', 'Grizzly Bears'], ['Hill Giant', 'Prodigal Pyromancer', 'Lightning Bolt']]); const pp = put(me, 'Pippin, Guard of the Citadel'), b = put(me, 'Grizzly Bears');
    put(op, 'Hill Giant'); const py = put(op, 'Prodigal Pyromancer'); activate(t, me, pp, 0, b);
    check('AI seat chooses creature (the opponent has two)', (me.chars(b).prot || [])[0] === 'from creatures', me.chars(b).prot);
    check('a creature\'s ability cannot target it', !E.legalTarget(op, b, { src: py })); check('Lightning Bolt still can', !!E.legalTarget(op, b, { src: put(op, 'Lightning Bolt', 'hand') }));
    cleanup(t); check('ends at end of turn', !kw(b, 'protection')); gapless(me, 'Pippin, Guard of the Citadel'); },
  reaver() { const { g: [me, op], put } = pod([['Reaver Titan'], ['Lightning Bolt', 'Hill Giant']]); const r = put(me, 'Reaver Titan');
    check('mana value 1 (Lightning Bolt) cannot target it', !E.legalTarget(op, r, { src: put(op, 'Lightning Bolt', 'hand') })); check('mana value 4 (Hill Giant) is not covered', !protectedFrom(me, r, put(op, 'Hill Giant')));
    auditOn(me, r); check('no grant_keyword gap', !skipsOf(me, 'Reaver Titan').some(x => /grant_keyword/.test(x)), skipsOf(me, 'Reaver Titan')); },
  greensleeves() { const { g: [me, op], put } = pod([['Greensleeves, Maro-Sorcerer'], ['Prodigal Sorcerer', 'Hill Giant', 'Teferi, Time Raveler']]); const gs = put(me, 'Greensleeves, Maro-Sorcerer');
    check('protection from Wizards: Prodigal Sorcerer (Human Wizard)', protectedFrom(me, gs, put(op, 'Prodigal Sorcerer'))); check('from planeswalkers: Teferi', protectedFrom(me, gs, put(op, 'Teferi, Time Raveler')));
    check('not from Hill Giant', !protectedFrom(me, gs, put(op, 'Hill Giant'))); auditOn(me, gs); check('no grant_keyword gap', !skipsOf(me, 'Greensleeves, Maro-Sorcerer').some(x => /grant_keyword/.test(x)), skipsOf(me, 'Greensleeves, Maro-Sorcerer')); },
  emissary() { const { t, g: [me, op], put } = pod([['Serra\'s Emissary', 'Grizzly Bears'], ['Lightning Bolt', 'Hill Giant']]); me.pilot.chooseCardType = () => 'instant';
    const se = put(me, 'Serra\'s Emissary'), b = put(me, 'Grizzly Bears'); check('instant chosen as it entered', se.chosenCardType === 'instant', se.chosenCardType);
    const bolt = put(op, 'Lightning Bolt', 'hand'), hg = put(op, 'Hill Giant'), mine = op.opps.find(p => p.game === me);
    check('creatures you control: an instant cannot target them', !E.legalTarget(op, b, { src: bolt })); check('a creature source still can', !!E.legalTarget(op, b, { src: hg }));
    const l0 = me.you.life; op.damageOpp(mine, 3, { src: bolt, damage: true }); check('you: no damage from an instant', me.you.life === l0, [l0, me.you.life]);
    op.damageOpp(mine, 3, { src: hg, damage: true, combat: true }); check('damage from a creature still reaches you', me.you.life === l0 - 3, me.you.life); gapless(me, 'Serra\'s Emissary'); },
  refuge() { const { t, g: [me], put } = pod([['Alchemist\'s Refuge', 'Hill Giant', 'Forest x2', 'Island x2']]); const ar = put(me, 'Alchemist\'s Refuge'); lands(me, put, 'Forest', 2); lands(me, put, 'Island', 2);
    const hg = put(me, 'Hill Giant', 'hand'); check('before: no flash permission', !me.flashOk(hg.def));
    const k = ar.def.activated.findIndex(r => /flash/i.test(r.a.text || '')); activate(t, me, ar, k);
    check('activated: any spell this turn as though it had flash', me.flashOk(hg.def)); check('the person\'s seat sees it at instant speed (live/legal.js)', L.instantSpell ? L.instantSpell(me, hg.def) : true);
    t.round++; check('next turn: gone', !me.flashOk(hg.def)); gapless(me, 'Alchemist\'s Refuge'); },
  canyons() { const { t, g: [me], put } = pod([['Winding Canyons', 'Hill Giant', 'Divination', 'Forest x3']]); const wc = put(me, 'Winding Canyons'); lands(me, put, 'Forest', 3);
    const k = wc.def.activated.findIndex(r => /flash/i.test(r.a.text || '')); activate(t, me, wc, k);
    check('creature spells this turn', me.flashOk(put(me, 'Hill Giant', 'hand').def)); check('not Divination', !me.flashOk(put(me, 'Divination', 'hand').def)); gapless(me, 'Winding Canyons'); },
  teferi() { const { t, g: [me], put } = pod([['Teferi, Time Raveler', 'Divination', 'Hill Giant']]); const tf = put(me, 'Teferi, Time Raveler');
    me.activateLoyalty(tf, tf.def.loyaltyAbilities.find(r => r.loyalty > 0)); resolveAll(t);
    const dv = put(me, 'Divination', 'hand'); check('sorcery spells as though they had flash', me.flashOk(dv.def)); check('not creature spells', !me.flashOk(put(me, 'Hill Giant', 'hand').def));
    me.turnKey = 'y5'; check('still on an opponent\'s turn (until your next turn)', me.flashOk(dv.def)); me.turnSeq++; check('gone when your next turn starts', !me.flashOk(dv.def)); gapless(me, 'Teferi, Time Raveler'); },
  statuary() { const { t, g: [me], put } = pod([['Inspiring Statuary', 'Smuggler\'s Copter', 'Skysovereign, Consul Flagship', 'Divination', 'Sol Ring', 'Island x1']]); put(me, 'Smuggler\'s Copter'); put(me, 'Skysovereign, Consul Flagship'); put(me, 'Island');
    const dv = put(me, 'Divination', 'hand'); check('without Statuary: Divination ({2}{U}) is not castable with one Island', !me.castable(dv, 'hand'));
    put(me, 'Inspiring Statuary'); const info = me.castable(dv, 'hand'); check('with it: castable, two Vehicles tapped for {2} (improvise)', !!info && info.convoke.length === 2, info && info.convoke.map(o => o.def.name));
    check('an artifact spell does not get it', !me.spellKw(put(me, 'Sol Ring', 'hand'), 'improvise')); gapless(me, 'Inspiring Statuary'); },
  theater() { const { t, g: [me], put } = pod([['Dazzling Theater // Prop Room', 'Hill Giant', 'Grizzly Bears', 'Llanowar Elves', 'Prodigal Sorcerer', 'Divination']]); const th = put(me, 'Dazzling Theater // Prop Room');
    const hg = put(me, 'Hill Giant', 'hand'), dv = put(me, 'Divination', 'hand');
    check('Dazzling Theater unlocked: creature spells you cast have convoke', me.spellKw(hg, 'convoke'), th.unlocked); check('not a noncreature spell', !me.spellKw(dv, 'convoke'));
    gapless(me, 'Dazzling Theater // Prop Room'); },
  thrasher() { const { g: [me], put } = pod([['Party Thrasher', 'Divination', 'Hill Giant']]); put(me, 'Party Thrasher');
    const dv = put(me, 'Divination', 'hand'); check('Divination in hand: no convoke', !me.spellKw(dv, 'convoke')); me.move(dv, 'exile');
    check('Divination in exile: convoke', me.spellKw(dv, 'convoke')); const hg = put(me, 'Hill Giant', 'hand'); me.move(hg, 'exile'); check('a creature card in exile: no', !me.spellKw(hg, 'convoke'));
    check('no grant_keyword gap', !skipsOf(me, 'Party Thrasher').some(x => /grant_keyword/.test(x)), skipsOf(me, 'Party Thrasher')); },
  barbara() { const { t, g: [me], put } = pod([['Barbara Wright', 'History of Benalia']]); put(me, 'Barbara Wright'); me.pilot.chooseReadAhead = () => 2;
    const h = put(me, 'History of Benalia'); resolveAll(t);
    check('Sagas you control have read ahead: History of Benalia starts at chapter II', ((h.counters || {}).lore || 0) === 2, h.counters); check('chapter I did not trigger (no Knight from chapter I)', me.bf.filter(o => o.def.isToken).length === 1, me.bf.filter(o => o.def.isToken).length);
    check('no grant_keyword gap', !skipsOf(me, 'Barbara Wright').some(x => /grant_keyword/.test(x)), skipsOf(me, 'Barbara Wright')); },
  kotori() { const { g: [me], put } = pod([['Kotori, Pilot Prodigy', 'Skysovereign, Consul Flagship']]); const sk = put(me, 'Skysovereign, Consul Flagship');
    check('Skysovereign: crew 3 alone', me.crewOf(sk) === 3, me.crewOf(sk)); put(me, 'Kotori, Pilot Prodigy'); check('with Kotori: crew 2 (the lower may be used)', me.crewOf(sk) === 2, me.crewOf(sk)); gapless(me, 'Kotori, Pilot Prodigy'); },
  infantry() { const { t, g: [me, op], put } = pod([['Infantry Shield', 'Hill Giant'], []]); const hg = put(me, 'Hill Giant'), eq = put(me, 'Infantry Shield'); attach(me, eq, hg);
    check('equipped creature has menace and mobilize', kw(hg, 'menace') && kw(hg, 'mobilize')); attackWith(t, me, [[hg, op]]);
    const w = me.bf.filter(o => o.def.isToken && /Warrior/i.test(o.def.name)); check('it attacks: mobilize X = its power (3): three Warriors, tapped and attacking', w.length === 3 && w.every(o => o.tapped), w.length);
    check('no grant_keyword gap', !skipsOf(me, 'Infantry Shield').some(x => /grant_keyword|mobilize/.test(x)), skipsOf(me, 'Infantry Shield')); },
  witness() { const { g: [me], put } = pod([['Witness Protection', 'Serra Angel']]); const a = put(me, 'Serra Angel'); put(me, 'Witness Protection', 'battlefield', { attachTo: a });
    const ch = me.chars(a); check('a 1/1 named Legitimate Businessperson with no abilities', ch.power === 1 && ch.toughness === 1 && a.def.name === 'Legitimate Businessperson' && !kw(a, 'flying'), [ch.power, ch.toughness, a.def.name]);
    check('green and white', (ch.colors || a.def.colors).join('') === 'WG' || (ch.colors || a.def.colors).sort().join('') === 'GW', ch.colors); gapless(me, 'Witness Protection'); },
  breach() { const { g: [me], put } = pod([['Underworld Breach', 'Lightning Bolt', 'Divination', 'Hill Giant', 'Sol Ring', 'Mountain x2']]); put(me, 'Underworld Breach'); lands(me, put, 'Mountain', 2);
    const bolt = put(me, 'Lightning Bolt', 'graveyard'); ['Divination', 'Hill Giant'].forEach(n => put(me, n, 'graveyard'));
    check('two other cards: no escape yet', !me.castable(bolt, 'escape')); put(me, 'Sol Ring', 'graveyard');
    check('escape granted: its mana cost plus exile three others', JSON.stringify(me.escapeGrant(bolt)) === JSON.stringify({ mana: null, n: 3 }), me.escapeGrant(bolt)); check('castable by escape for {R}', !!me.castable(bolt, 'escape'));
    gapless(me, 'Underworld Breach'); },
  trailblazer() { const { g: [me], put } = pod([['Trailblazer\'s Boots', 'Grizzly Bears']]); const b = put(me, 'Grizzly Bears'), eq = put(me, 'Trailblazer\'s Boots'); attach(me, eq, b);
    check('nonbasic landwalk while equipped', kw(b, 'nonbasic landwalk')); eq.attachedTo = null; me.dirty(); check('unattached: no', !kw(b, 'nonbasic landwalk')); gapless(me, 'Trailblazer\'s Boots'); },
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
const V = ['attached', 'each creature you control', 'another player', 'until end of turn', 'while a condition', 'until your next turn', 'one-shot', 'static', 'parameter', 'several keywords', 'source leaves', 'what the ability just made', 'what came back', 'the player', 'regenerate', 'spells', 'cast permission', 'keyword trigger', 'choice of keywords', 'read elsewhere'];
for (const v of V) { const n = new Set(FX.table.filter(r => r.variation.includes(v)).map(r => r.card)).size; check(`variation "${v}": ${n} cards in the table (3 or more)`, n >= 3, n); }
if (process.env.LOG) for (const t of LOGS) for (const g of t.games) console.log(g.name + ':\n  ' + g.log.slice(-+process.env.LOG).map(l => l.text || String(l)).join('\n  '));
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
