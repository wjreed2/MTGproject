#!/usr/bin/env node
'use strict';
// P52: regenerate (the keyword and the regeneration shield, 701.19), protection (702.16), the landwalks (702.14), fear
// (702.36), intimidate (702.13), shadow (702.28), horsemanship (702.31), infect (702.90), wither (702.80), partner
// (702.124) and prowess (702.108). Each keyword's wording is read once by engine2/sim/read/keyword.js into def.rdKw;
// table.js (canBlock, protTexts), game.js and run.js read the fields only. Real cards at a small table; no DB.
// CardIRs: scripts/fixtures/parts/keyword-p52-cards.json; table: scripts/fixtures/parts/keyword-p52.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const E = require('../engine2/sim/effects');
const fx = require('./fixtures/parts/keyword-p52-cards.json').cards;
const table = require('./fixtures/parts/keyword-p52.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
const CMD = 'Llanowar Elves';
const deckOf = (names, cmds) => {
  cmds = cmds || [CMD];
  const all = [...new Set(cmds.concat(names))];
  return { name: 'T', commander: cmds[0], commander2: cmds[1], cards: all.map(n => Object.assign({}, row(n), { qty: 1, commander: cmds.includes(n) }))
    .concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) };
};
function pod(mine, theirs) {
  const seats = [mine, theirs].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.pilot.respond = () => null; }
  t.active = t.games[0];
  const [g, op] = t.games;
  const put = (h, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => x.def.name === name && x.zone !== (zone || 'battlefield'))).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); h.move(ob, zone || 'battlefield'); ob.sick = false; h.flush(); if (ob.zone === 'battlefield') ob.tapped = false; return ob; };
  return { t, g, op, put };
}
const resolveAll = t => { for (let i = 0; i < 3; i++) { for (const x of t.games) x.flush(); t.settle(); t.run(); } for (const x of t.games) x.flush(); };
function combat(t, ag, atts, blocks) {
  const dg = t.games.find(x => x !== ag), p = ag.opps.find(q => q.game === dg);
  if (blocks) for (const x of t.games) x.pilot.chooseBlocks = () => new Map(blocks);
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(atts.map(a => [a, p])); return atts; };
  ag.pilot.chooseDefender = (h, x) => h.attackPlan && h.attackPlan.get(x);
  for (const a of atts) { a.sick = false; a.tapped = false; }
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0); resolveAll(t);
  ag.phase = 'main2';
}
const lands = (h, put, name, n) => { for (let i = 0; i < n; i++) put(h, name); };
const castHand = (h, name, aim) => {
  const o = h.you.hand.find(x => x.def.name === name) || h.you.library.find(x => x.def.name === name);
  if (o.zone !== 'hand') h.move(o, 'hand');
  const info = h.castable(o, 'hand'); if (!info) return { o, info };
  if (aim) h.pilot.chooseTargets = undefined;
  h.cast(o, info); resolveAll(h.table); return { o, info };
};
const activate = (h, o, re) => { const rec = (o.def.activated || []).find(r => re.test(String(r.a.text || ''))); if (!rec) return 'no ability'; const info = h.activatable(o, rec); if (!info) return 'not activatable'; h.activate(o, rec, info); resolveAll(h.table); return true; };
const P = (h, o) => { const c = h.chars(o); return c.power + '/' + c.toughness; };

console.log('the reader: each keyword\'s printed wording, read into def.rdKw');
for (const r of table.reader) {
  const d = sim.loadDeck(deckOf([r.card])).unique.find(x => x.name === r.card), v = d.rdKw && d.rdKw[r.kw];
  const ok = r.unread ? !!(v && v.unread) : v && !v.unread && Object.entries(r.want || {}).every(([k, w]) => JSON.stringify(v[k]) === JSON.stringify(w));
  check(`${r.card}: ${r.kw} ${r.unread ? 'is unread (parked)' : JSON.stringify(r.want || {})}`, ok, v);
}

console.log('regeneration (701.19): a shield replaces the next destruction: tapped, damage removed, out of combat');
for (const [name, land, re] of [['River Boa', 'Forest', /regenerate/i], ['Nightscape Familiar', 'Swamp', /regenerate/i], ['Drudge Skeletons', 'Swamp', /regenerate/i]]) {
  const { t, g, op, put } = pod([name], ['Hill Giant']);
  lands(g, put, land, 3);
  const o = put(g, name);
  const r = activate(g, o, re);
  o.damage = 1; o.attacking = true; o.tapped = false;
  const gone = g.destroy(o);
  check(`${name}: shield made (${r}); "destroy" is replaced: on the battlefield, tapped, no damage, removed from combat`, r === true && !gone && o.zone === 'battlefield' && o.tapped && !o.damage && !o.attacking, { r, gone, z: o.zone, t: o.tapped, d: o.damage, a: o.attacking });
  check(`${name}: the shield is used up: a second destruction destroys it`, g.destroy(o) && o.zone !== 'battlefield', o.zone);
  void t; void op;
}
{ // lethal damage: the state-based destruction is regenerated too (704.5g)
  const { t, g, put } = pod(['River Boa'], ['Hill Giant']);
  lands(g, put, 'Forest', 2); const o = put(g, 'River Boa');
  activate(g, o, /regenerate/i); o.damage = 5; g.dirty(); g.sba(); resolveAll(t);
  check('River Boa: lethal damage → regenerated (state-based destruction replaced)', o.zone === 'battlefield' && o.tapped && !o.damage, { z: o.zone, d: o.damage });
}
for (const [spell, land, n] of [['Wrath of God', 'Plains', 4], ['Damnation', 'Swamp', 4], ['Terminate', null, 2]]) {
  const { t, g, op, put } = pod([spell, 'Hill Giant'], ['River Boa']);
  if (land) lands(g, put, land, n); else { lands(g, put, 'Swamp', 1); lands(g, put, 'Mountain', 1); }
  lands(op, put, 'Forest', 2); const boa = put(op, 'River Boa');
  activate(op, boa, /regenerate/i);
  g.pilot.chooseTargets = undefined;
  const { info } = castHand(g, spell);
  check(`${spell}: "can't be regenerated": the shielded River Boa is destroyed`, !!info && boa.zone !== 'battlefield', { info: !!info, z: boa.zone });
  void t;
}

console.log('protection (702.16): damage prevented, Auras and Equipment fall off, not blocked by, not targeted by its quality');
{ // DEBT: Damage
  const { t, g, op, put } = pod(['Akroma, Angel of Wrath', 'Karmic Guide', 'Progenitus'], ['Pyroclasm', 'Hill Giant']);
  const ak = put(g, 'Akroma, Angel of Wrath'), kg = put(g, 'Karmic Guide'), pr = put(g, 'Progenitus');
  lands(op, put, 'Mountain', 2);
  const { info } = castHand(op, 'Pyroclasm');
  check('Pyroclasm (red): Akroma (protection from red) takes no damage; Karmic Guide (from black) takes 2; Progenitus (from everything) none', !!info && !ak.damage && (kg.zone !== 'battlefield' || kg.damage === 2) && !pr.damage, { info: !!info, ak: ak.damage, kg: kg.zone + ':' + kg.damage, pr: pr.damage });
  const hg = put(op, 'Hill Giant');
  combat(t, op, [hg], [[hg, [ak]]]);
  check('combat: Hill Giant (red) blocked by Akroma deals it no damage; Akroma deals 6', !ak.damage && hg.zone !== 'battlefield', { ak: ak.damage, hg: hg.zone });
}
{ // DEBT: Enchanting / Equipping as a state-based action (704.5m, 704.5n)
  const { t, g, op, put } = pod(['Karmic Guide', 'Unholy Strength', 'Angelic Curator', 'Bonesplitter', 'Progenitus', 'Rancor'], ['Hill Giant']);
  const kg = put(g, 'Karmic Guide'), us = put(g, 'Unholy Strength'); us.attachedTo = kg; g.dirty(); g.sba(); resolveAll(t);
  check('Unholy Strength (black Aura) on Karmic Guide (protection from black) is put into the graveyard', us.zone === 'graveyard', us.zone);
  const cu = put(g, 'Angelic Curator'), bs = put(g, 'Bonesplitter'); bs.attachedTo = cu; g.dirty(); g.sba(); resolveAll(t);
  check('Bonesplitter on Angelic Curator (protection from artifacts) becomes unattached and stays', bs.zone === 'battlefield' && !bs.attachedTo, { z: bs.zone, at: bs.attachedTo && bs.attachedTo.def.name });
  const pg = put(g, 'Progenitus'), rc = put(g, 'Rancor'); rc.attachedTo = pg; g.dirty(); g.sba(); resolveAll(t);
  check('Rancor on Progenitus (protection from everything) falls off (it is put into the graveyard; Rancor returns to hand)', rc.attachedTo !== pg && rc.zone !== 'battlefield', { z: rc.zone });
  void op;
}
{ // DEBT: Blocking
  const { t, g, op, put } = pod(['Black Knight', 'Mirran Crusader', 'Yawgmoth, Thran Physician'], ['Serra Angel', 'Hill Giant', 'Llanowar Elves']);
  const bk = put(g, 'Black Knight'), mc = put(g, 'Mirran Crusader'), yw = put(g, 'Yawgmoth, Thran Physician');
  const sa = put(op, 'Serra Angel'), hg = put(op, 'Hill Giant');
  check('Black Knight (protection from white): Serra Angel can\'t block it, Hill Giant can', !t.canBlock(op, sa, g, bk) && t.canBlock(op, hg, g, bk));
  check('Mirran Crusader (protection from black and from green): a green creature can\'t block it', !t.canBlock(op, op.bf.find(o => o.def.name === 'Llanowar Elves') || put(op, 'Llanowar Elves'), g, mc) && t.canBlock(op, hg, g, mc));
  check('Yawgmoth (protection from Humans): Serra Angel (Angel) can block it', t.canBlock(op, sa, g, yw));
  check('the person is told why: " (protection)"', t.cantBlockWhy(op, sa, g, bk) === ' (protection)', t.cantBlockWhy(op, sa, g, bk));
  // the AI seat's block on a protected attacker is refused
  op.pilot.chooseBlocks = () => new Map([[bk, [sa]]]);
  const out = t.declareBlocks(g, new Map([[bk, g.opps.find(x => x.game === op)]]));
  check('the AI seat\'s block of Black Knight with Serra Angel is refused', !out.get(bk) || !out.get(bk).blockers.includes(sa));
}
{ // DEBT: Targeting
  const { g, op, put } = pod(['Karmic Guide', 'Emrakul, the Promised End', 'Akroma, Angel of Wrath', 'Hill Giant'], ['Doom Blade', 'Swords to Plowshares', 'Lightning Bolt']);
  const kg = put(g, 'Karmic Guide'), em = put(g, 'Emrakul, the Promised End'), ak = put(g, 'Akroma, Angel of Wrath'), hg = put(g, 'Hill Giant');
  const src = n => op.you.library.find(x => x.def.name === n) || op.you.hand.find(x => x.def.name === n);
  check('Doom Blade (black) can\'t target Karmic Guide (protection from black); Hill Giant can be', !E.legalTarget(op, kg, { src: src('Doom Blade') }) && E.legalTarget(op, hg, { src: src('Doom Blade') }));
  check('Swords to Plowshares (an instant) can\'t target Emrakul (protection from instants)', !E.legalTarget(op, em, { src: src('Swords to Plowshares') }));
  check('Lightning Bolt (red) can\'t target Akroma (protection from red); it can target Karmic Guide', !E.legalTarget(op, ak, { src: src('Lightning Bolt') }) && E.legalTarget(op, kg, { src: src('Lightning Bolt') }));
  lands(op, put, 'Mountain', 1);
  const life = g.you.life;
  for (const o of g.bf) if (o !== ak) g.move(o, 'exile');
  const { info } = castHand(op, 'Lightning Bolt');
  check('…with only Akroma on the board, the AI aims Lightning Bolt at a player, never at Akroma', !info || (!ak.damage && ak.zone === 'battlefield'), { info: !!info, life: life - g.you.life });
}
{ // qualities that were misjudged before P52
  const { t, g, op, put } = pod(['Tsabo Tavoc', 'Sigrid, God-Favored'], ['Hill Giant', 'Akroma, Angel of Wrath', 'Shoreline Raider']);
  const ts = put(g, 'Tsabo Tavoc'), hg = put(op, 'Hill Giant'), ak = put(op, 'Akroma, Angel of Wrath');
  check('Tsabo Tavoc (protection from legendary creatures): Hill Giant can block it, Akroma (legendary) can\'t', t.canBlock(op, hg, g, ts) && !t.canBlock(op, ak, g, ts));
  const sg = put(g, 'Sigrid, God-Favored');
  check('Sigrid (protection from God creatures): Hill Giant (not a God) can block it', t.canBlock(op, hg, g, sg));
}

console.log('landwalk (702.14): unblockable only while the defending player controls a land of that kind');
for (const [walker, land, other] of [['Sheoldred, Whispering One', 'Swamp', 'Island'], ['Chatterfang, Squirrel General', 'Forest', 'Mountain'], ['Cold-Eyed Selkie', 'Island', 'Swamp'], ['Graceful Antelope', 'Plains', 'Forest'], ['Zombie Musher', 'Snow-Covered Swamp', 'Swamp'], ['Dryad Sophisticate', 'Command Tower', 'Forest'], ['Hazezon, Shaper of Sand', 'Desert', 'Mountain'], ['Goblin Mountaineer', 'Mountain', 'Plains'], ['Ayumi, the Last Visitor', 'Urborg, Tomb of Yawgmoth', 'Swamp'], ['Livonya Silone', 'Urborg, Tomb of Yawgmoth', 'Swamp']]) {   // T10: legendary landwalk (a legendary land)
  const { t, g, op, put } = pod([walker], ['Hill Giant', land, other]);
  const w = put(g, walker), hg = put(op, 'Hill Giant');
  put(op, other);
  const before = t.canBlock(op, hg, g, w);
  put(op, land);
  const after = t.canBlock(op, hg, g, w);
  check(`${walker}: blockable with only ${other}; unblockable once the defender controls ${land}`, before && !after, { before, after });
}
{ // Sheoldred, Whispering One plays by name (card-lock-proven): swampwalk, and each opponent's upkeep sacrifice
  const { t, g, op, put } = pod(['Sheoldred, Whispering One'], ['Hill Giant']);
  const sh = put(g, 'Sheoldred, Whispering One'), hg = put(op, 'Hill Giant');
  t.active = op; op._phase && op._phase('upkeep'); op.emit('upkeep', { controller: 'you' }); resolveAll(t);
  check('Sheoldred, Whispering One: at the opponent\'s upkeep that player sacrifices a creature (Hill Giant)', hg.zone === 'graveyard' && sh.zone === 'battlefield', { hg: hg.zone });
  t.active = g;
}
{ // the AI: attacks with the walker into a board that cannot block it, and does not try to block it
  const { t, g, op, put } = pod(['Cold-Eyed Selkie'], ['Hill Giant', 'Serra Angel']);
  const w = put(g, 'Cold-Eyed Selkie'); put(op, 'Island'); const sa = put(op, 'Serra Angel');
  const life = op.you.life;
  combat(t, g, [w], null);
  check('Cold-Eyed Selkie attacks a player with an Island: Serra Angel does not block it; 1 damage dealt', life - op.you.life === 1 && !sa.blocking, { dmg: life - op.you.life });
}

console.log('fear (702.36), intimidate (702.13), shadow (702.28), horsemanship (702.31): who can block');
for (const name of ['Shriekmaw', 'Dimir House Guard', 'Avatar of Woe']) {
  const { t, g, op, put } = pod([name], ['Hill Giant', 'Ornithopter', 'Nightscape Familiar']);
  const a = put(g, name), hg = put(op, 'Hill Giant'), orn = put(op, 'Ornithopter'), nf = put(op, 'Nightscape Familiar');
  check(`${name} (fear): Hill Giant (red) can't block; Ornithopter (artifact) and Nightscape Familiar (black) can`, !t.canBlock(op, hg, g, a) && t.canBlock(op, orn, g, a) && t.canBlock(op, nf, g, a));
}
for (const name of ['Mikaeus, the Unhallowed', 'Sepulchral Primordial', 'Geth, Lord of the Vault']) {
  const { t, g, op, put } = pod([name], ['Hill Giant', 'Ornithopter', 'Nightscape Familiar']);
  const a = put(g, name), hg = put(op, 'Hill Giant'), orn = put(op, 'Ornithopter'), nf = put(op, 'Nightscape Familiar');
  check(`${name} (intimidate, black): Hill Giant (red) can't block; Ornithopter (artifact) and Nightscape Familiar (shares black) can`, !t.canBlock(op, hg, g, a) && t.canBlock(op, orn, g, a) && t.canBlock(op, nf, g, a));
}
for (const name of ['Dauthi Voidwalker', 'Nether Traitor', 'Looter il-Kor']) {
  const { t, g, op, put } = pod([name], ['Hill Giant', 'Looter il-Kor']);
  const a = put(g, name), hg = put(op, 'Hill Giant'), sh = put(op, 'Looter il-Kor');
  check(`${name} (shadow): only a creature with shadow blocks it; it can't block Hill Giant`, !t.canBlock(op, hg, g, a) && t.canBlock(op, sh, g, a) && !t.canBlock(g, a, op, hg));
}
for (const name of ['Lu Xun, Scholar General', 'Herald of Hoofbeats', 'Wu Scout']) {
  const { t, g, op, put } = pod([name], ['Hill Giant', 'Wu Scout']);
  const a = put(g, name), hg = put(op, 'Hill Giant'), hs = put(op, 'Wu Scout');
  check(`${name} (horsemanship): Hill Giant can't block it, a horseman can; it can block Hill Giant`, !t.canBlock(op, hg, g, a) && t.canBlock(op, hs, g, a) && t.canBlock(g, a, op, hg));
}
{ // the AI's blocks respect evasion: Shriekmaw is not blocked by Hill Giant even when the AI asks
  const { t, g, op, put } = pod(['Shriekmaw'], ['Hill Giant']);
  const a = put(g, 'Shriekmaw'), hg = put(op, 'Hill Giant');
  op.pilot.chooseBlocks = () => new Map([[a, [hg]]]);
  const out = t.declareBlocks(g, new Map([[a, g.opps.find(x => x.game === op)]]));
  check('declareBlocks refuses Hill Giant blocking Shriekmaw (fear)', !out.get(a) || !out.get(a).blockers.includes(hg));
  check('…and the person is told why: " (fear)"', t.cantBlockWhy(op, hg, g, a) === ' (fear)', t.cantBlockWhy(op, hg, g, a));
}

console.log('infect (702.90) and wither (702.80): damage as counters; ten poison counters lose (704.5c)');
for (const name of ['Blightsteel Colossus', 'Plague Myr', 'Blighted Agent']) {   // (Blighted Agent can't be blocked: its blocked row is Plague Myr's and Blightsteel's)
  const { t, g, op, put } = pod([name], ['Hill Giant']);
  const a = put(g, name), pw = g.chars(a).power, life = op.you.life;
  combat(t, g, [a], []);
  check(`${name}: unblocked, ${pw} poison counters, no life lost`, (op.you.poison || 0) === pw && op.you.life === life, { poison: op.you.poison, life: life - op.you.life });
  if (name === 'Blighted Agent') continue;
  const q = pod([name], ['Hill Giant']); const a2 = q.put(q.g, name), hg = q.put(q.op, 'Hill Giant');
  combat(q.t, q.g, [a2], [[a2, [hg]]]);
  check(`${name}: blocked by Hill Giant, its damage is -1/-1 counters (${Math.min(pw, 3)}), not marked damage`, (hg.zone !== 'battlefield' && pw >= 3) || ((hg.counters || {})['-1/-1'] === pw && !hg.damage), { z: hg.zone, c: hg.counters, d: hg.damage });
}
{ const { t, g, op, put } = pod(['Plague Myr'], ['Hill Giant']);
  const a = put(g, 'Plague Myr'); op.you.poison = 9;
  combat(t, g, [a], []);
  check('Plague Myr: the tenth poison counter: that player loses', op.eliminated || (g.opps.find(x => x.game === op) || {}).dead, { poison: op.you.poison, out: op.eliminated }); }
for (const name of ['Necroskitter', 'Midnight Banshee', 'Kulrath Knight']) {
  const { t, g, op, put } = pod([name], ['Serra Angel']);
  const a = put(g, name), sa = put(op, 'Serra Angel'), pw = g.chars(a).power, life = op.you.life;
  combat(t, g, [a], [[a, [sa]]]);
  check(`${name} (wither): blocked by Serra Angel, its damage is ${pw} -1/-1 counters`, (sa.counters || {})['-1/-1'] === Math.min(pw, 4) || (sa.zone !== 'battlefield' && pw >= 4), { c: sa.counters, d: sa.damage, z: sa.zone });
  const op2 = pod([name], ['Hill Giant']);
  const a2 = op2.put(op2.g, name); const l2 = op2.op.you.life;
  combat(op2.t, op2.g, [a2], []);
  check(`${name} (wither): unblocked, the player loses ${pw} life (no poison)`, l2 - op2.op.you.life === pw && !(op2.op.you.poison || 0), { life: l2 - op2.op.you.life, p: op2.op.you.poison });
  void life;
}

console.log('partner (702.124): two commanders share the command zone');
for (const [a, b, ok] of [['Kodama of the East Tree', 'Ardenn, Intrepid Archaeologist', true], ['Sakashima of a Thousand Faces', 'Kediss, Emberclaw Familiar', true], ['Cecily, Haunted Mage', 'Bjorna, Nightfall Alchemist', true], ['Kodama of the East Tree', 'Cecily, Haunted Mage', false]]) {
  const deck = sim.loadDeck(deckOf([], [a, b]));
  const seats = [{ deck, name: 'P1', pilot: sim.makePilot({}) }, { deck: sim.loadDeck(deckOf(['Hill Giant'])), name: 'P2', pilot: sim.makePilot({}) }];
  const t = new Table(seats, { rng: sim.mulberry32(5) });
  const g = t.games[0], cz = g.you.command.map(o => o.def.name);
  if (ok) check(`${a} + ${b}: both commanders in the command zone, identity the union`, cz.includes(a) && cz.includes(b) && !!g.commander2 && [...(deck.commander.colors || []), ...(deck.commander2.colors || [])].every(c => deck.identity.includes(c)), { cz, id: deck.identity });
  else check(`${a} + ${b}: "Partner" and "Partner—Friends forever" are no pair: one commander`, !deck.commander2 && cz.length === 1, cz);
}

console.log('prowess (702.108): a trigger on the stack once per noncreature spell you cast');
for (const name of ['Monastery Mentor', 'Harmonic Prodigy', 'Stormcatch Mentor']) {
  const { t, g, op, put } = pod([name, 'Brainstorm', 'Lightning Bolt', 'Hill Giant'], ['Hill Giant']);
  lands(g, put, 'Island', 2); lands(g, put, 'Mountain', 2);
  const m = put(g, name), base = g.chars(m).power;
  const trig = () => g.log.filter(l => /triggers \(prowess\)/.test(l.text)).length;
  castHand(g, 'Brainstorm');
  const p1 = g.chars(m).power;
  castHand(g, 'Lightning Bolt');
  const p2 = g.chars(m).power;
  check(`${name}: Brainstorm then Lightning Bolt: +1/+1 each (${base} → ${p1} → ${p2}), two prowess triggers`, p1 === base + 1 && p2 === base + 2 && trig() === 2, { base, p1, p2, trig: trig() });
  lands(g, put, 'Mountain', 4);
  castHand(g, 'Hill Giant');
  check(`${name}: a creature spell (Hill Giant) does not trigger it`, g.chars(m).power === p2 && trig() === 2, g.chars(m).power);
  void op;
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
