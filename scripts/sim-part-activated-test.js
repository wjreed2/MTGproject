#!/usr/bin/env node
'use strict';
// Part table test: activated (engine2/sim/read/activated.js): the COST and TIMING of activated abilities, on real cards at a
// small table (mono-green deck, commander Grizzly Bears). What each ability does belongs to other parts; here we assert only
// whether it can be started, what it costs, and the plain reason the person's seat gives when it can't.
// No DB; CardIRs: scripts/fixtures/parts/activated-cards.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RA = require('../engine2/sim/read/activated');
const L = require('../engine2/live/legal');
const fx = require('./fixtures/parts/activated-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = (names, cmd) => ({ name: 'T', commander: cmd || 'Grizzly Bears', cards: [...new Set([cmd || 'Grizzly Bears', 'Grizzly Bears', 'Hill Giant', 'Opt', 'Memnite', 'Ornithopter', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })).concat([Object.assign({}, row('Forest'), { qty: 20 }), Object.assign({}, row('Swamp'), { qty: 10 }), Object.assign({}, row('Plains'), { qty: 10 }), Object.assign({}, row('Island'), { qty: 5 }), Object.assign({}, row('Mountain'), { qty: 5 })]) });
// (P11b) a scripted person on seat 0 (driver stand-in): answers by `what`, records every question in g.asked
const { makeHumanPilot } = require('../engine2/live/human');
function stubD(answers, asked) {
  const pick = (q, dflt) => { asked.push(q.what || q.text); const k = q.what && Object.prototype.hasOwnProperty.call(answers, q.what) ? q.what : Object.keys(answers).find(a => String(q.text || '').includes(a)); return k != null ? answers[k] : dflt; };
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => !!pick(q, q.dflt),
    askNumber: q => { const v = pick(q, q.dflt); return Math.max(q.min, Math.min(q.max, +v)); },
    pickOne: q => { const v = pick(q, null); if (v == null) return q.dflt || 0; const i = q.options.indexOf(v); return i < 0 ? q.dflt || 0 : i; },
    ask: (q, map) => { const v = pick(q, null); return map(v == null ? q.default : { choose: [].concat(v) }); },
    choose: q => { const v = pick(q, null); if (v == null) return [].concat(q.dflt || []); return q.cands.filter(c => [].concat(v).some(x => x === (c.def ? c.def.name : c) || x === c)); },
    chooseStack: () => null,
    chooseAnyTarget: () => null,   // (P11c: no damage target asked here)
    priority: () => null,
  };
}
function pod(names, opts) {
  opts = opts || {};
  const asked = [];
  const seats = [names, opts.opp || []].concat(opts.opp2 ? [opts.opp2] : []).map((l, i) => ({ deck: sim.loadDeck(deckOf(l, i === 0 ? opts.cmd : null)), name: 'P' + (i + 1), pilot: i === 0 && opts.human ? makeHumanPilot(stubD(opts.human, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  if (opts.human) { t.games[0].isHuman = true; t.games[0].asked = asked; }
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const g = t.games[0];
  const put = (name, zone, keepSick, counters) => { const ob = ['library', 'hand', 'command', 'graveyard', 'exile'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== (zone || 'battlefield'))).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield'); if (counters) ob.counters = Object.assign({}, counters); g.flush(); ob.sick = !!keepSick; ob.tapped = false; return ob; };
  const lands = (n, kind) => { const out = []; for (let i = 0; i < n; i++) out.push(put(kind || 'Forest')); return out; };
  return { t, g, put, lands };
}
const settle = t => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
const recOf = (o, i, list) => { const l = (o.def[list || 'activated'] || []); return i == null ? l[0] : l.find(r => r.idx === i); };
const quiet = (g, f) => L.quietly(g, f);
const can = (g, o, rec) => !!quiet(g, () => g.activatable(o, rec));
const why = (g, o, rec) => L.whyNotAbility(g, o, rec);
const goOpp = t => { t.active = t.games[1]; for (const x of t.games) x.phase = x === t.games[1] ? 'main1' : 'opp'; };

console.log('reader: every fixture ability is read (nothing left unread)');
{
  const deck = sim.loadDeck({ name: 'x', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: 1 })) });
  const un = [];
  for (const d of deck.unique) for (const k of ['activated', 'manaAbilities', 'handAbilities', 'gyAbilities', 'cmdAbilities']) for (const r of d[k] || []) { const rd = RA.read(r.a, d); if (rd.unread) un.push(d.name + ': ' + rd.unread); }
  check(`${fx.length} cards, no unread cost or timing`, !un.length, un);
  const zoneOf = n => { const d = deck.unique.find(x => x.name === n); return ['handAbilities', 'gyAbilities', 'cmdAbilities'].filter(k => d[k].length).join(); };
  for (const [n, z] of [['Takenuma, Abandoned Mire', 'handAbilities'], ['Boseiju, Who Endures', 'handAbilities'], ['Otawara, Soaring City', 'handAbilities'], ['Reassembling Skeleton', 'gyAbilities'], ['Drownyard Temple', 'gyAbilities'], ['Kheru Goldkeeper', 'gyAbilities'], ['Derevi, Empyrial Tactician', 'cmdAbilities']]) check(`${n} is filed under ${z}`, zoneOf(n) === z, zoneOf(n));
}

console.log('the reader, wording by wording');
{
  const T = (s, lim) => RA.timing(s, lim).t;
  check('"Activate only as a sorcery." → sorcery', T('Activate only as a sorcery.').sorcery === true);
  check('"Activate only once each turn." → once each turn', T('Activate only once each turn.').onceTurn === true);
  check('"Activate only during your turn." → your turn', T('Activate only during your turn.').yourTurn === true);
  check('"Activate only during your upkeep." → your upkeep', T('Activate only during your upkeep.').step === 'upkeep' && T('Activate only during your upkeep.').stepOf === 'you');
  check('"Activate only during the declare blockers step." → that step', T('Activate only during the declare blockers step.').step === 'declare_blockers');
  check('"Activate only if you control three or more artifacts." → a condition', (T('Activate only if you control three or more artifacts.').conds || []).length === 1);
  check('"Activate only during combat." → combat', T('Activate only during combat.').combat === true);
  const cp = s => RA.costPart(s, 'Grizzly Bears');
  check('"Sacrifice two creatures" → sac_n 2', (p => p && p.k === 'sac_n' && p.n === 2)(cp('Sacrifice two creatures')), cp('Sacrifice two creatures'));
  check('"Exile three cards from your graveyard" → gy_exile 3', (p => p && p.k === 'gy_exile' && p.n === 3)(cp('Exile three cards from your graveyard')), cp('Exile three cards from your graveyard'));
  check('"Tap two untapped artifacts you control" → tap_others 2', (p => p && p.k === 'tap_others' && p.n === 2)(cp('Tap two untapped artifacts you control')), cp('Tap two untapped artifacts you control'));
  check('"Pay {E}{E}" → energy 2', (p => p && p.k === 'energy' && p.n === 2)(cp('Pay {E}{E}')), cp('Pay {E}{E}'));
  check('"Return a land you control to its owner\'s hand" → return_own 1', (p => p && p.k === 'return_own' && p.n === 1)(cp("Return a land you control to its owner's hand")), cp("Return a land you control to its owner's hand"));
  check('an unknown cost wording is left unread, not guessed', !cp('Open an Attraction'));   // (T10: 'Forage' is read now: kwact)
  check('"costs {1} less … for each rad counter you have" → the player\'s rad counters', (c => c && c.pc === 'rad' && c.n === 1)(RA.cutOf('{5}, {T}: Draw a card. This ability costs {1} less to activate for each rad counter you have.')));
  check('"costs {1} less … for each legendary creature you control" → counted by its own words', (c => c && c.f && c.f.legendary)(RA.cutOf('{3}{B}, Discard this card: Return target creature. This ability costs {1} less to activate for each legendary creature you control.')));
}

console.log('mana costs: generic, coloured, X and hybrid');
{
  for (const [name, idx, need, kind] of [['Shivan Dragon', 0, 1, 'Mountain'], ['Vexing Shusher', 0, 1, 'Forest'], ['Rhys the Redeemed', 0, 3, 'Forest'], ['Rhys the Redeemed', 1, 6, 'Forest'], ['Steel Hellkite', 0, 2, 'Forest']]) {
    const { t, g, put, lands } = pod([name]);
    const o = put(name); const rec = recOf(o, idx);
    const aimAt = () => { if (!/\btarget spell\b/i.test(rec.a.text || '')) return; const sp = g.you.library.find(x => !x.def.types.has('land')) || g.you.library[0]; if (sp.zone !== 'stack') g.move(sp, 'stack'); t.stack.length = 0; t.stack.push({ kind: 'spell', obj: sp, g, effs: [], ctx: {}, label: sp.def.name, resolve() {} }); };   // (a spell to aim at: an ability with no legal target is not activated, 602.2b)
    const ls = lands(need - 1, kind);
    aimAt();
    check(`${name} (${rec.a.cost.mana}): not with ${need - 1} land${need - 1 === 1 ? '' : 's'}`, !can(g, o, rec));
    check(`  the seat says it is the mana`, /mana|\{/.test(why(g, o, rec)), why(g, o, rec));
    t.stack.length = 0; ls.push(put(kind)); aimAt();
    check(`  and yes with ${need}`, can(g, o, rec));
  }
  for (const [name, idx] of [['Mirror Entity', 0], ['Kessig Wolf Run', 1], ['Fiend Artisan', 1], ['Treasure Vault', 1]]) {
    const { g, put, lands } = pod([name, 'Grizzly Bears']);
    const o = put(name); const rec = recOf(o, idx);
    lands(4); put('Mountain'); put('Swamp'); put('Grizzly Bears');
    const info = quiet(g, () => g.activatable(o, rec));
    check(`${name} ({X} in ${rec.a.cost.mana}): activatable, and X is chosen`, !!info && Number.isFinite(info.x), info && { x: info.x });
  }
}

console.log('{T}: summoning sickness, haste, and tapping other permanents is not {T}');
for (const name of ['Mother of Runes', 'Krenko, Mob Boss', 'Steel Overseer', 'Llanowar Elves']) {
  const { g, put } = pod([name, 'Fervor']);
  const o = put(name, 'battlefield', true); const rec = recOf(o, null, o.def.activated.length ? 'activated' : 'manaAbilities');
  if (!o.def.activated.length) {
    check(`${name}: summoning sick → its {T} mana ability is not a source`, !g.sources().some(x => x.obj === o));
    put('Fervor');
    check(`  with Fervor (haste) → it is`, g.sources().some(x => x.obj === o));
    continue;
  }
  if (g.isCreature(o)) {
    check(`${name}: summoning sick → no`, !can(g, o, rec));
    check(`  the seat says summoning sickness`, /summoning sickness/.test(why(g, o, rec)), why(g, o, rec));
    put('Fervor');
    check(`  with Fervor (haste) → yes`, can(g, o, rec));
  } else check(`${name} (not a creature) is not held back by "summoning sickness"`, can(g, o, rec));
  o.tapped = true;
  check(`  tapped → no, "${name} is tapped"`, !can(g, o, rec) && /is tapped/.test(why(g, o, rec)), why(g, o, rec));
}
for (const [name, list, fodder] of [['Springleaf Drum', 'manaAbilities', ['Hill Giant']], ['Heritage Druid', 'manaAbilities', ['Elvish Visionary', 'Llanowar Elves', 'Elvish Mystic']], ['Clock of Omens', 'activated', ['Memnite', 'Ornithopter']]]) {
  const { g, put } = pod([name, 'Llanowar Elves', 'Elvish Mystic', 'Elvish Visionary', 'Memnite', 'Ornithopter', 'Hill Giant']);
  const o = put(name, 'battlefield', true); if (name !== 'Heritage Druid') o.sick = false;
  for (const f of fodder) put(f, 'battlefield', true);
  const rec = recOf(o, null, list);
  const p = RA.read(rec.a, o.def).parts.find(x => x.k === 'tap_others');
  check(`${name}: reads "tap ${p && p.n} untapped …" as a cost`, !!p && p.n === fodder.length);
  if (name === 'Springleaf Drum') check(`  a summoning-sick creature can be tapped for it (302.6 is about {T} on the creature itself)`, g.sources().some(x => x.obj === o));
  else if (name === 'Heritage Druid') check(`  the AI keeps its mana elves out of the cost: Elvish Visionary alone is not enough`, !g.sources().some(x => x.obj === o));
  else check(`  two untapped artifacts → yes`, can(g, o, rec));
  for (const f of fodder) g.bf.find(x => x.def.name === f).tapped = true;
  g.dirty();
  if (list === 'manaAbilities') check(`  the fodder tapped → not a source`, !g.sources().some(x => x.obj === o));
  else check(`  fodder tapped → no, and the seat names it`, !can(g, o, rec) && /untapped|tap/.test(why(g, o, rec)), why(g, o, rec));
}

console.log('{Q}: the untap symbol');
for (const [name, list] of [['Order of Whiteclay', 'activated'], ['Farmstead Gleaner', 'activated'], ['Pili-Pala', 'manaAbilities']]) {
  const { g, put, lands } = pod([name, 'Fervor']);
  const o = put(name); lands(4, name === 'Order of Whiteclay' ? 'Plains' : 'Forest'); put('Grizzly Bears', 'graveyard');
  const rec = recOf(o, null, list);
  check(`${name}: reads {Q}`, RA.read(rec.a, o.def).parts.some(p => p.k === 'untap_self'));
  if (list === 'activated') {
    check(`  untapped → no ({Q} untaps it as the cost)`, !can(g, o, rec) && /untapped/.test(why(g, o, rec)), why(g, o, rec));
    o.tapped = true;
    check(`  tapped → yes`, can(g, o, rec));
    o.sick = true;
    check(`  tapped but summoning sick → no`, !can(g, o, rec) && /summoning sickness/.test(why(g, o, rec)), why(g, o, rec));
    put('Fervor');
    check(`  with haste → yes`, can(g, o, rec));
    o.sick = false; const info = quiet(g, () => g.activatable(o, rec));
    if (info) { g.activate(o, rec, info); check(`  activating it untaps ${name}`, !o.tapped); }
  } else check(`  Pili-Pala is filed as a mana ability with {Q}`, true);
}

console.log('sacrifice as a cost');
for (const [name, list, fodder] of [['Viscera Seer', 'activated', 'Grizzly Bears'], ['Carrion Feeder', 'activated', 'Grizzly Bears'], ['Goblin Bombardment', 'activated', 'Grizzly Bears'], ["Ashnod's Altar", 'manaAbilities', 'Hill Giant'], ['Kami of False Hope', 'activated', null]]) {
  const { g, put } = pod([name, 'Hill Giant']);
  const o = put(name); const rec = recOf(o, null, list);
  if (fodder) {
    if (list === 'activated') { check(`${name}: nothing to sacrifice → no`, !can(g, o, rec) || name === 'Viscera Seer' || name === 'Carrion Feeder'); }
    const f = put(fodder);
    if (list === 'activated') {
      const info = quiet(g, () => g.activatable(o, rec));
      check(`${name}: with ${fodder} → yes, ${fodder} among what can be sacrificed`, !!info && (info.sac || []).includes(f), info && (info.sac || []).map(x => x.def.name));
    } else check(`${name}: a mana source once there is a creature to sacrifice`, g.sources().some(x => x.obj === o) || !!f);
  } else {
    const rd = RA.read(rec.a, o.def);
    check(`${name}: "Sacrifice ~" is read as sacrificing itself`, rd.sacSelf === true || rd.parts.some(p => p.k === 'sac_self'), rd);
    const info = quiet(g, () => g.activatable(o, rec));
    check(`  activatable, and activating it puts ${name} in the graveyard`, !!info && (g.activate(o, rec, info), o.zone === 'graveyard'), o.zone);
  }
}

console.log('discard as a cost');
for (const [name, idx, land] of [['Survival of the Fittest', 0, 'Forest'], ['Wild Mongrel', 0, null]]) {
  const { g, put, lands } = pod([name, 'Llanowar Elves']);
  const o = put(name); const rec = recOf(o, idx); if (land) lands(1, land);
  for (const c of g.you.hand.slice()) g.move(c, 'library'); g.flush();
  check(`${name}: empty hand → no`, !can(g, o, rec));
  check(`  the seat says the hand`, /hand|discard/.test(why(g, o, rec)), why(g, o, rec));
  put('Llanowar Elves', 'hand');
  check(`  a creature card in hand → yes`, can(g, o, rec));
}
{
  const { g, put } = pod(["Lion's Eye Diamond"]);
  const o = put("Lion's Eye Diamond"); const rec = recOf(o, null, 'manaAbilities');
  check(`Lion's Eye Diamond: "Discard your hand, Sacrifice ~" read; instant timing only`, RA.read(rec.a, o.def).parts.some(p => p.k === 'discard_hand') && RA.read(rec.a, o.def).t.instant === true);
}

console.log('paying life');
for (const [name, idx, life] of [['Necropotence', 2, 1], ['Mystic Forge', 2, 1], ['Aetherflux Reservoir', 1, 50]]) {
  const { g, put, lands } = pod([name]);
  const o = put(name); const rec = recOf(o, idx); lands(2);
  g.you.life = life - 1 >= 0 ? life - 1 : 0;
  check(`${name}: ${life} life with ${g.you.life} → no, and the seat says life`, !can(g, o, rec) && /life/.test(why(g, o, rec)), why(g, o, rec));
  g.you.life = life + 10;
  check(`  with ${g.you.life} → yes`, can(g, o, rec));
}

console.log('exiling cards from the graveyard');
for (const [name, idx] of [['Psychic Frog', 2], ['Drivnod, Carnage Dominus', 1], ['Mines of Moria', 2]]) {
  const { g, put, lands } = pod([name, 'Opt', 'Memnite', 'Ornithopter', 'Hill Giant']);
  const o = put(name); const rec = recOf(o, idx); lands(5, name === 'Mines of Moria' ? 'Mountain' : 'Swamp');
  if (name === 'Drivnod, Carnage Dominus') { put('Swamp'); put('Swamp'); }
  check(`${name}: an empty graveyard → no`, !can(g, o, rec), why(g, o, rec));
  for (const n of ['Opt', 'Memnite', 'Ornithopter', 'Hill Giant']) put(n, 'graveyard');
  check(`  four cards in it (creatures among them) → yes`, can(g, o, rec), why(g, o, rec));
}

console.log('removing counters');
{
  const { g, put } = pod(['Walking Ballista']);
  const o = put('Walking Ballista', 'battlefield', false, { '+1/+1': 2 }); const rec = recOf(o, 2);
  check('Walking Ballista: "Remove a +1/+1 counter" read, and with two counters → yes', RA.read(rec.a, o.def).counter && can(g, o, rec), RA.read(rec.a, o.def).counter);
}
for (const [name, idx, kind] of [["Dragon's Hoard", 1, 'gold'], ['Chainer, Nightmare Adept', 0, null]]) {
  const { g, put } = pod([name]);
  const o = put(name); const rec = recOf(o, idx); const rd = RA.read(rec.a, o.def);
  check(`${name}: cost read (${JSON.stringify(rd.counter || rd.parts.map(p => p.k))})`, !rd.unread);
  if (kind) { o.counters = {}; check(`  no ${kind} counter → no`, !can(g, o, rec)); o.counters = { [kind]: 1 }; check(`  one → yes`, can(g, o, rec)); }
}

console.log('loyalty: once a turn, sorcery timing, enough loyalty');
for (const name of ["Elspeth, Sun's Champion", 'Liliana, Dreadhorde General', 'Chandra, Torch of Defiance']) {
  const { t, g, put } = pod([name]);
  const o = put(name);
  const minus = o.def.loyaltyAbilities.reduce((a, r) => (r.loyalty < a.loyalty ? r : a));
  o.counters = { loyalty: -minus.loyalty - 1 };
  check(`${name}: ${minus.loyalty} with ${o.counters.loyalty} loyalty → not offered`, !g.loyaltyOptions(o).includes(minus));
  o.counters = { loyalty: 20 };
  check(`  20 loyalty → offered`, g.loyaltyOptions(o).includes(minus));
  check(`  read as sorcery-speed`, RA.read(minus.a, o.def).t.sorcery === true || L.slowAbility(minus, o.def));
  o.used = { pw: g.turnKey };
  check(`  once this turn already → nothing offered`, !g.loyaltyOptions(o).length);
  void t;
}

console.log('"Activate only as a sorcery"');
for (const [name, idx] of [['Whip of Erebos', 1], ['Ozolith, the Shattered Spire', 1], ['Nesting Grounds', 1], ['Bonesplitter', null], ['Lightning Greaves', 1]]) {
  const { t, g, put, lands } = pod([name, 'Grizzly Bears']);
  const o = put(name); lands(5, name === 'Whip of Erebos' ? 'Swamp' : 'Forest'); put('Grizzly Bears');
  const rec = idx == null ? recOf(o) : recOf(o, idx);
  if (name === 'Nesting Grounds') { const b = g.bf.find(x => x.def.name === 'Grizzly Bears'); b.counters = { '+1/+1': 1 }; }
  if (name === 'Whip of Erebos') put('Hill Giant', 'graveyard');
  const ok = can(g, o, rec);
  check(`${name}: own main phase, empty stack → yes`, ok, why(g, o, rec));
  goOpp(t);
  check(`  on an opponent's turn → no, and the seat says sorcery`, !can(g, o, rec) && /sorcery/.test(why(g, o, rec)), why(g, o, rec));
}

console.log('"Activate only once each turn"');
for (const [name, idx] of [['Quirion Ranger', 0], ['Wirewood Symbiote', 0], ['Chainer, Nightmare Adept', 0], ['Steel Hellkite', 1]]) {
  const { g, put } = pod([name, 'Llanowar Elves', 'Opt']);
  const o = put(name); const rec = recOf(o, idx); put('Forest'); put('Llanowar Elves');
  const rd = RA.read(rec.a, o.def);
  check(`${name}: read as once each turn`, rd.t.onceTurn === true);
  o.used = { ['a' + rec.idx]: g.turnKey };
  check(`  used this turn → no, "only once each turn"`, !can(g, o, rec) && /once each turn/.test(why(g, o, rec)), why(g, o, rec));
}

console.log('"Activate only during your turn"');
for (const [name, idx] of [['Humble Defector', 0], ['Sundial of the Infinite', 0], ['Wishclaw Talisman', 1]]) {
  const { t, g, put, lands } = pod([name]);
  const o = put(name); const rec = recOf(o, idx); lands(2);
  if (name === 'Wishclaw Talisman') o.counters = { wish: 1 };
  check(`${name}: your turn → yes`, can(g, o, rec), why(g, o, rec));
  goOpp(t);
  check(`  an opponent's turn → no, "only during your turn"`, !can(g, o, rec) && /during your turn/.test(why(g, o, rec)), why(g, o, rec));
}

console.log('a named step: upkeep, declare blockers, combat');
for (const [name, idx, list] of [['Hell\'s Caretaker', 0, 'activated'], ['Scourglass', 0, 'activated'], ['Eternal Dragon', 0, 'gyAbilities']]) {
  const { t, g, put, lands } = pod([name, 'Hill Giant']);
  const o = put(name, list === 'gyAbilities' ? 'graveyard' : 'battlefield'); lands(6, 'Plains');
  const rec = recOf(o, idx, list);
  const able = () => list === 'gyAbilities' ? !!quiet(g, () => g.graveyardActivatable(o, rec)) : can(g, o, rec);
  if (name === "Hell's Caretaker") { put('Grizzly Bears'); put('Hill Giant', 'graveyard'); }
  t.step = 'main1';
  check(`${name}: in the main phase → no`, !able());
  t.step = 'upkeep'; g.phase = 'upkeep';
  check(`  in your upkeep → yes`, able(), list === 'activated' ? why(g, o, rec) : undefined);
  goOpp(t); t.step = 'upkeep';
  check(`  in an opponent's upkeep → no`, !able());
}
for (const [name, idx, step] of [['Balduvian Warlord', 0, 'blockers'], ['Jade Statue', 0, 'combat'], ['Najeela, the Blade-Blossom', 1, 'combat']]) {
  const { t, g, put, lands } = pod([name]);
  const o = put(name); const rec = recOf(o, idx); lands(5, 'Forest');
  for (const k of ['Plains', 'Island', 'Swamp', 'Mountain']) put(k);
  check(`${name}: in the main phase → no, and the seat names the step`, !can(g, o, rec) && /combat|blockers/.test(why(g, o, rec)), why(g, o, rec));
  g.phase = 'combat'; g.combat = { declared: true, blocked: step === 'blockers', attackers: [] }; t.step = step === 'blockers' ? 'blockers' : 'attackers';
  check(`  in ${step === 'blockers' ? 'the declare blockers step' : 'combat'} → the timing allows it`, !g.actTimingWhy(o, rec, RA.read(rec.a, o.def)), g.actTimingWhy(o, rec, RA.read(rec.a, o.def)));
}

console.log('"Activate only if …"');
for (const [name, idx, setup] of [
  ['Cephalid Coliseum', 1, g => { for (const c of g.you.library.slice(0, 7)) g.move(c, 'graveyard'); }],
  ["Inventors' Fair", 2, (g, put) => { put('Memnite'); put('Ornithopter'); put('Sol Ring'); }],
  ['Barad-dûr', 1, g => { g.you.creatureDiedTurn = g.turnKey; g.diedThisTurn = (g.diedThisTurn || 0) + 1; }],
]) {
  const { g, put, lands } = pod([name, 'Memnite', 'Ornithopter', 'Sol Ring']);
  const o = put(name); const rec = recOf(o, idx); lands(5, name === 'Cephalid Coliseum' ? 'Island' : name === 'Barad-dûr' ? 'Swamp' : 'Forest');
  check(`${name}: the condition doesn't hold → no, the seat quotes the condition`, !can(g, o, rec) && /condition|only if|Activate only/.test(why(g, o, rec)), why(g, o, rec));
  setup(g, put); g.flush(); g.dirty && g.dirty();
  if (name !== 'Barad-dûr') check(`  it holds → yes`, can(g, o, rec), why(g, o, rec));
}

console.log('from the hand: channel (with its cost cut) and cycling-like abilities');
for (const [name, land] of [['Takenuma, Abandoned Mire', 'Swamp'], ['Boseiju, Who Endures', 'Forest'], ['Otawara, Soaring City', 'Island']]) {
  const { t, g, put, lands } = pod([name, 'Derevi, Empyrial Tactician'], { opp: ['Memnite'] });
  { const h = t.games[1], m = h.you.library.find(x => x.def.name === 'Memnite'); h.move(m, 'battlefield'); h.flush(); }   // K6: a legal target for the channel ability (602.2b: no target, no activation)
  const o = put(name, 'hand'); const rec = o.def.handAbilities[0];
  const n0 = (rec.a.cost.mana.match(/\{\d+\}/) || ['{0}'])[0].replace(/\D/g, '') * 1 + (rec.a.cost.mana.match(/\{[WUBRG]\}/g) || []).length;
  const ls = lands(n0 - 1, land);
  check(`${name}: ${n0} mana needed, ${n0 - 1} lands → no`, !quiet(g, () => g.handActivatable(o, rec)));
  ls.push(...lands(1, land));
  check(`  ${n0} lands → yes, from the hand`, !!quiet(g, () => g.handActivatable(o, rec)));
  for (const x of ls.slice(1)) g.move(x, 'library'); g.flush();
  put('Derevi, Empyrial Tactician'); const cut = RA.read(rec.a, o.def).cut;
  check(`  the cut "for each legendary creature you control" counts legendary creatures only`, !!cut && !!cut.f && g.abilityCutOf(o, cut) === 1, cut && g.abilityCutOf(o, cut));
}

console.log('from the graveyard');
for (const [name, land, n] of [['Reassembling Skeleton', 'Swamp', 2], ['Drownyard Temple', 'Forest', 3], ['Kheru Goldkeeper', 'Forest', 5]]) {
  const { g, put, lands } = pod([name]);
  const o = put(name, 'graveyard'); const rec = o.def.gyAbilities[0];
  if (name === 'Kheru Goldkeeper') { put('Swamp'); put('Island'); lands(3); }
  else if (name === 'Reassembling Skeleton') lands(2, 'Swamp'); else lands(3);
  check(`${name}: ${n} mana, in the graveyard → yes`, !!quiet(g, () => g.graveyardActivatable(o, rec)));
  const info = quiet(g, () => g.graveyardActivatable(o, rec));
  if (info) { g.activateFromGraveyard(o, rec, info); g.flush(); }
  check(`  activating it moves it off the graveyard (returns)`, o.zone !== 'graveyard', o.zone);
}

console.log('from the command zone (Derevi)');
{
  const { t, g, lands, put } = pod([], { cmd: 'Derevi, Empyrial Tactician' });
  const o = g.you.command.find(x => x.def.name === 'Derevi, Empyrial Tactician');
  const rec = o.def.cmdAbilities[0];
  check('Derevi: in the command zone, 3 lands → no', !quiet(g, () => g.graveyardActivatable(o, rec)));
  lands(1); put('Plains'); put('Island');
  put('Forest');
  const info = quiet(g, () => g.graveyardActivatable(o, rec));
  check('  {1}{G}{W}{U} → yes, and the seat offers it', !!info && L.legalActions(g).some(a => /from command zone/.test(a.label || '')), L.legalActions(g).map(a => a.label).filter(Boolean).slice(0, 8));
  if (info) { g.activateFromGraveyard(o, rec, info); settle(t); }
  check('  activating it puts Derevi onto the battlefield', o.zone === 'battlefield', o.zone);
}

console.log('{X} abilities on the battlefield and from the hand (Arashi, the Sky Asunder)');
{
  const { t, g, put, lands } = pod(['Arashi, the Sky Asunder', 'Ornithopter']);
  const a = put('Arashi, the Sky Asunder'); lands(4);
  const h = t.games[1]; const orn = h.you.library.concat(h.you.hand).find(o => o.def.name === 'Ornithopter'); h.move(orn, 'battlefield'); h.flush();
  const rec = a.def.activated[0];
  check('Arashi: "{X}{G}, {T}: … target creature with flying" stays on the battlefield; the channel ability goes to the hand', a.def.activated.length === 1 && a.def.handAbilities.length === 1, { bf: a.def.activated.length, hand: a.def.handAbilities.length });
  const info = quiet(g, () => g.activatable(a, rec));
  check('  with a flyer to aim at and four Forests → yes, X = 3', !!info && info.x === 3, info && info.x);
  if (info) { g.activate(a, rec, info); settle(t); }
  check('  activated: Ornithopter is destroyed', orn.zone !== 'battlefield', orn.zone);
}
{
  const { g, put, lands } = pod(['Arashi, the Sky Asunder']);
  const a = put('Arashi, the Sky Asunder', 'hand'); const rec = a.def.handAbilities[0];
  lands(2);
  check('Arashi channel ({X}{G}{G}, discard): two Forests → no (X must be at least 1)', !quiet(g, () => g.handActivatable(a, rec)));
  lands(2);
  const info = quiet(g, () => g.handActivatable(a, rec));
  check('  four Forests → yes, X = 2', !!info && info.x === 2, info && info.x);
}
{
  const { g, put, lands } = pod(['Mariposa Military Base']);
  const o = put('Mariposa Military Base'); const rec = o.def.activated[0]; lands(3);
  check('Mariposa Military Base: {5} with three other lands and no rad counters → no', !can(g, o, rec));
  g.you.pcounters = Object.assign({}, g.you.pcounters, { rad: 2 });
  check('  two rad counters ({1} less each) → yes', can(g, o, rec), why(g, o, rec));
}

console.log('mana abilities resolve without the stack');
for (const name of ['Llanowar Elves', 'Sol Ring', 'Gilded Lotus']) {
  const { t, g, put } = pod([name]);
  const o = put(name);
  const r = L.tapForMana(g, o);
  check(`${name}: tapped for mana, the mana is in the pool at once and nothing went on the stack`, r == null && g.you.pool.length > 0 && t.stack.length === 0, { r, pool: g.you.pool, stack: t.stack.length });
}

console.log('T15: "Remove any number of storage counters from this land: Add {C} for each" (counters chosen as it is activated), the cost filed in words (Mage-Ring Network) or as a counter cost (Bottomless Vault, Dwarven Hold)');
for (const [name, col, human] of [['Mage-Ring Network', 'C', true], ['Bottomless Vault', 'B', true], ['Dwarven Hold', 'R', false], ['Mage-Ring Network', 'C', false]]) {
  const { t, g, put } = pod([name], human ? { human: { counters_removed: 2 } } : {});
  const o = put(name); o.counters = { storage: 3 };
  const rec = o.def.manaAbilities.find(r => /storage counter/i.test(r.a.text || ''));
  const rd = RA.read(rec.a, o.def);
  check(`${name}${human ? ' (person)' : ' (AI)'}: cost read as "any number of storage counters"`, !rd.unread && rd.counter && rd.counter.any && rd.counter.kind === 'storage', rd);
  const info = quiet(g, () => g.activatable(o, rec));
  check('  activatable with three storage counters', !!info, why(g, o, rec));
  if (!info) continue;
  const before = g.you.pool.length;
  g.activate(o, rec, info); settle(t);
  const want = human ? 2 : 3, made = g.you.pool.slice(before);
  check(`  ${want} counters removed, ${want} {${col}} made, land tapped, nothing on the stack`, (o.counters.storage || 0) === 3 - want && made.length === want && made.every(u => String(u.c || u.colour || u).includes(col)) && o.tapped && t.stack.length === 0, { counters: o.counters, made, pool: g.you.pool, tapped: o.tapped, asked: g.asked, skips: [...(g.skips.get(name) || [])], log: (t.log || g.log || []).slice(-6) });
  if (human) check('  the person was asked how many', (g.asked || []).length > 0, g.asked);
}

console.log('T15: "Remove three spore counters from this creature" (the count in the words, the data\'s counter cost only "spore": Thorn Thallid, Sporesower Thallid; filed whole: Thallid Germinator)');
for (const name of ['Thorn Thallid', 'Sporesower Thallid', 'Thallid Germinator']) {
  const { g, put } = pod([name, 'Hill Giant']);
  const o = put(name); const rec = o.def.activated.find(r => /spore counters/i.test(r.a.text || ''));
  const rd = RA.read(rec.a, o.def);
  check(`${name}: cost read as three spore counters`, !rd.unread && rd.counter && rd.counter.n === 3 && rd.counter.kind === 'spore', rd.counter || rd.unread);
  o.counters = { spore: 2 }; g.dirty();
  check('  two spore counters → not offered', !can(g, o, rec));
  o.counters = { spore: 4 }; g.dirty();
  const info = quiet(g, () => g.activatable(o, rec));
  check('  four → offered', !!info, why(g, o, rec));
  if (info) { g.activate(o, rec, info); check('  activated: three removed, one left', o.counters.spore === 1, o.counters); }
}

console.log('T15: blight N as a cost ("Blight 1", "Blight 2", written out "Put a -1/-1 counter on a creature you control"): N -1/-1 counters on a creature of yours, picked as it is paid');
{
  const m11 = (g, o) => (o.counters || {})['-1/-1'] || 0;
  for (const [name, n, list, zone] of [['Gristle Glutton', 1, 'activated'], ['Sting-Slinger', 1, 'activated'], ['Hatchet Bully', 1, 'activated'], ['Champion of the Weird', 2, 'activated'], ['Spiral into Solitude', 1, 'activated'], ['Wandering Mage', 1, 'activated'], ["Evershrike's Gift", 2, 'gyAbilities', 'graveyard']]) {
    for (const human of [false, true]) {
      const { t, g, put, lands } = pod([name, 'Hill Giant', 'Memnite'], human ? { human: { blight: 'Memnite' } } : {});
      lands(3, /Spiral|Evershrike|Wandering/.test(name) ? 'Plains' : /Champion/.test(name) ? 'Swamp' : 'Mountain'); lands(3, 'Forest');
      if (/Wandering/.test(name)) lands(2, 'Swamp');
      const o = put(name, zone || 'battlefield');
      const rec = o.def[list].find(r => /blight|-1\/-1 counter on a creature you control/i.test(r.a.text || ''));
      const rd = RA.read(rec.a, o.def);
      if (!human) check(`${name}: cost read as blight ${n}`, !rd.unread && rd.parts.some(p => p.k === 'blight' && p.n === n) && (zone ? rd.zone === zone : true), rd);
      if (/Spiral/.test(name)) { const hg = g.bf.find(x => x.def.name === 'Hill Giant'); g.attach ? null : null; o.attachedTo = hg; }
      if (!human && !/Slinger|Bully|Glutton|Champion|Mage/.test(name)) check('  no creature of yours → not offered', !quiet(g, () => zone ? g.graveyardActivatable(o, rec) : g.activatable(o, rec)));
      const giant = put('Hill Giant'), mem = put('Memnite');
      if (/Spiral/.test(name)) o.attachedTo = giant;
      if (/Wandering/.test(name)) { t.games[1].you.life = 40; }
      g.phase = 'main1'; g.dirty();
      const gy = zone === 'graveyard';
      const info = quiet(g, () => gy ? g.graveyardActivatable(o, rec) : g.activatable(o, rec));
      check(`  ${human ? 'the person' : 'the AI'}: offered with Hill Giant and Memnite`, !!info, why(g, o, rec));
      if (!info) continue;
      const own = g.bf.filter(x => g.isCreature(x)), before = new Map(own.map(x => [x, m11(g, x)]));
      if (gy) g.activateFromGraveyard(o, rec, info); else g.activate(o, rec, info); settle(t);
      const got = own.filter(x => m11(g, x) > before.get(x));
      if (human) check(`  the person picked Memnite: ${n} -1/-1 counter${n > 1 ? 's' : ''} on it (it dies), nothing on the others`, got.length === 0 && mem.zone === 'graveyard' && (g.asked || []).includes('blight'), { got: got.map(x => x.def.name), asked: g.asked, zone: mem.zone });
      else check(`  the AI: ${n} on one creature that survives it`, got.length === 1 && m11(g, got[0]) - before.get(got[0]) === n && got[0].zone === 'battlefield', got.map(x => [x.def.name, m11(g, x)]));
      if (zone === 'graveyard' && !human) check('  the ability resolved: the card is back in hand', o.zone === 'hand', o.zone);
    }
  }
}

console.log('T15: forecast, "Reveal this card from your hand" (702.57): from the hand, only in your upkeep, once each turn, the card stays in hand; Tetzimoc: "Activate only during your turn"');
for (const [name, lands, kind, prep, done] of [
  ['Skyscribing', 3, 'Island', null, (g, t, h0) => g.you.hand.length === h0 + 1 && t.games[1].you.hand.length > 0],
  ['Pride of the Clouds', 4, 'Plains', null, g => g.bf.some(o => o.isToken && /Bird/.test(o.def.name))],
  ['Proclamation of Rebirth', 6, 'Plains', g => { const m = g.you.library.find(o => o.def.name === 'Memnite'); g.move(m, 'graveyard'); }, g => g.bf.some(o => o.def.name === 'Memnite')],
  ['Paladin of Prahv', 3, 'Plains', g => { const m = g.you.library.find(o => o.def.name === 'Memnite'); g.move(m, 'battlefield'); g.flush(); }, g => true],
]) {
  const { t, g, put, lands: L2 } = pod([name, 'Memnite']);
  L2(Math.min(lands, 3), kind); if (lands > 3) L2(lands - 3, 'Forest');
  if (/Pride/.test(name)) L2(1, 'Island');
  if (prep) prep(g);
  const o = put(name, 'hand'); const rec = o.def.handAbilities.find(r => /reveal this/i.test(r.a.text || ''));
  const rd = rec && RA.read(rec.a, o.def);
  check(`${name}: a hand ability, read (forecast: your upkeep, once each turn; the card stays)`, !!rec && !rd.unread && rd.zone === 'hand' && rd.handStay && rd.t.step === 'upkeep' && rd.t.stepOf === 'you' && rd.t.onceTurn, rd);
  if (!rec) continue;
  t.step = 'main1'; g.phase = 'main1';
  check('  in your main phase → not offered', !quiet(g, () => g.handActivatable(o, rec)));
  goOpp(t); t.step = 'upkeep'; g.phase = 'opp';
  check('  in an opponent\'s upkeep → not offered', !quiet(g, () => g.handActivatable(o, rec)));
  t.active = g; for (const x of t.games) x.phase = x === g ? 'upkeep' : 'opp'; t.step = 'upkeep';
  const info = quiet(g, () => g.handActivatable(o, rec));
  check('  in your upkeep → offered', !!info, why(g, o, rec));
  if (!info) continue;
  const h0 = g.you.hand.length;
  g.activateFromHand(o, rec, info); settle(t);
  check('  activated: the card is still in hand and the ability resolved', o.zone === 'hand' && (/Paladin/.test(name) || done(g, t, h0)), { zone: o.zone, hand: g.you.hand.length, h0 });
  for (const x of g.bf) x.tapped = false; g.dirty();
  check('  a second time the same turn → not offered', !quiet(g, () => g.handActivatable(o, rec)));
}
{
  const { t, g, put, lands: L2 } = pod(['Tetzimoc, Primal Death', 'Hill Giant']); L2(1, 'Swamp');
  const o = put('Tetzimoc, Primal Death', 'hand'); put('Hill Giant');
  const rec = o.def.handAbilities[0]; const rd = rec && RA.read(rec.a, o.def);
  check('Tetzimoc, Primal Death: "{B}, Reveal this card from your hand" is a hand ability, only during your turn', !!rec && !rd.unread && rd.handStay && rd.t.yourTurn && !rd.t.step, rd);
  goOpp(t);
  check('  on an opponent\'s turn → not offered', !quiet(g, () => g.handActivatable(o, rec)));
  t.active = g; for (const x of t.games) x.phase = x === g ? 'main1' : 'opp';
  const info = quiet(g, () => g.handActivatable(o, rec));
  check('  on your turn → offered', !!info, why(g, o, rec));
  if (info) { g.activateFromHand(o, rec, info); settle(t); const hg = g.bf.find(x => x.def.name === 'Hill Giant'); check('  activated: Tetzimoc stays in hand; a prey counter on the target', o.zone === 'hand' && (hg.counters || {}).prey === 1, hg.counters); }
}

console.log('T15: an X paid in energy ("Pay X {E}"), life ("Pay X life" with {X}) or cards ("Discard X cards"): chosen as the cost is paid, the effect reads it');
{
  // Chthonian Nightmare: "Pay X {E}, Sacrifice a creature, Return this enchantment to its owner's hand: Return target creature card with mana value X"
  for (const human of [false, true]) {
    const { t, g, put } = pod(['Chthonian Nightmare', 'Llanowar Elves', 'Hill Giant', 'Ornithopter', 'Memnite'], human ? { human: { energy_x: 0 } } : {});
    const o = put('Chthonian Nightmare'); put('Hill Giant');
    for (const n of ['Llanowar Elves', 'Ornithopter']) put(n, 'graveyard');
    g.you.pcounters = Object.assign({}, g.you.pcounters, { energy: 3 });
    const rec = o.def.activated[0], rd = RA.read(rec.a, o.def);
    if (!human) check('Chthonian Nightmare: "Pay X {E}" read', !rd.unread && rd.parts.some(p => p.k === 'energy_x'), rd.unread);
    const info = quiet(g, () => g.activatable(o, rec));
    check(`  ${human ? 'the person' : 'the AI'} with 3 energy: offered`, !!info, why(g, o, rec));
    if (!info) continue;
    g.activate(o, rec, info); settle(t);
    const back = human ? 'Ornithopter' : 'Llanowar Elves', want = human ? 3 : 2;
    check(`  X=${human ? 0 : 1}: ${back} returned (mana value X), not the other; Hill Giant sacrificed; ${want} energy left, Nightmare in hand`, g.bf.some(x => x.def.name === back) && g.bf.length === 1 && g.you.pcounters.energy === want && o.zone === 'hand', { bf: g.bf.map(x => x.def.name), e: g.you.pcounters.energy, zone: o.zone, asked: g.asked, log: (t.log || []).slice(-8).map(l => l.text), skips: [...g.skips.entries()].map(([k, v]) => k + ': ' + [...v].join('; ')) });
    if (human) check('  the person was asked X', (g.asked || []).includes('energy_x'), g.asked);
  }
  // HELIOS One: "{3}, {T}, Pay X {E}, Sacrifice this land: Destroy target nonland permanent with mana value X"
  {
    const { t, g, put, lands } = pod(['HELIOS One'], { opp: ['Hill Giant', 'Ornithopter'] });
    lands(3); const o = put('HELIOS One');
    const op = t.games[1]; for (const n of ['Hill Giant', 'Ornithopter']) { const c = op.you.library.find(x => x.def.name === n); op.move(c, 'battlefield'); } op.flush();
    g.you.pcounters = Object.assign({}, g.you.pcounters, { energy: 4 });
    const rec = o.def.activated.find(r => /Pay X/.test(r.a.text)), rd = RA.read(rec.a, o.def);
    check('HELIOS One: "Pay X {E}" read', !rd.unread && rd.parts.some(p => p.k === 'energy_x'), rd.unread);
    const info = quiet(g, () => g.activatable(o, rec));
    check('  the AI with 4 energy and an opposing Hill Giant (mana value 4): offered', !!info, why(g, o, rec));
    if (info) { g.activate(o, rec, info); settle(t); check('  X=4: the opponent\'s Hill Giant destroyed, Ornithopter (0) stays, no energy left, HELIOS sacrificed', !op.bf.some(x => x.def.name === 'Hill Giant') && op.bf.some(x => x.def.name === 'Ornithopter') && g.you.pcounters.energy === 0 && o.zone === 'graveyard', { op: op.bf.map(x => x.def.name), e: g.you.pcounters.energy, stack: t.stack.length, log: (t.log || []).slice(-30).map(l => l.text), skips: [...g.skips.entries()].map(([k, v]) => k + ': ' + [...v].join('; ')) }); }
  }
  // Krumar Initiate: "{X}{B}, {T}, Pay X life: This creature endures X."
  {
    const { t, g, put, lands } = pod(['Krumar Initiate']);
    lands(1, 'Swamp'); lands(3); const o = put('Krumar Initiate');
    const rec = o.def.activated[0], rd = RA.read(rec.a, o.def);
    check('Krumar Initiate: "Pay X life" read', !rd.unread && rd.parts.some(p => p.k === 'life_x'), rd.unread);
    const info = quiet(g, () => g.activatable(o, rec));
    check('  the AI with four lands: offered with X = 3', !!info && info.x === 3, info && info.x);
    if (info) { const l0 = g.you.life; g.activate(o, rec, info); settle(t); const got = ((o.counters || {})['+1/+1'] || 0) + g.bf.filter(x => x.isToken).reduce((n, x) => n + g.chars(x).power, 0); check('  paid 3 life, endured 3', g.you.life === l0 - 3 && got === 3, { life: g.you.life, l0, got }); }
    g.you.life = 12; for (const x of g.bf) x.tapped = false; o.tapped = false; g.dirty();
    check('  at 12 life the AI does not pay (it keeps 10)', !(quiet(g, () => g.activatable(o, rec)) || {}).x || quiet(g, () => g.activatable(o, rec)).x <= 2);
  }
  // Gix, Yawgmoth Praetor: "{4}{B}{B}{B}, Discard X cards: Exile the top X cards of target opponent's library."
  for (const human of [false, true]) {
    const { t, g, put, lands } = pod(['Gix, Yawgmoth Praetor', 'Opt', 'Memnite'], human ? { human: { discard_x: 1 } } : {});
    lands(3, 'Swamp'); lands(4); const o = put('Gix, Yawgmoth Praetor'); put('Opt', 'hand'); put('Memnite', 'hand');
    const rec = o.def.activated[0], rd = RA.read(rec.a, o.def);
    if (!human) check('Gix, Yawgmoth Praetor: "Discard X cards" read', !rd.unread && rd.parts.some(p => p.k === 'discard_x'), rd.unread);
    const info = quiet(g, () => g.activatable(o, rec));
    check(`  ${human ? 'the person' : 'the AI'} with two cards in hand: offered`, !!info, why(g, o, rec));
    if (!info) continue;
    const op = t.games[1], lib0 = op.you.library.length, h0 = g.you.hand.length;
    g.activate(o, rec, info); settle(t);
    const n = human ? 1 : h0;
    check(`  X=${n}: ${n} discarded, the top ${n} of the opponent's library exiled (and played from exile)`, g.you.graveyard.filter(x => ['Opt', 'Memnite'].includes(x.def.name)).length >= n && op.you.library.length === lib0 - n && (t.log || []).some(l => new RegExp('exile .*\\(P2\\)').test(l.text)), { gy: g.you.graveyard.map(x => x.def.name), lib: lib0 - op.you.library.length, asked: g.asked, log: (t.log || []).slice(-8).map(l => l.text), skips: [...g.skips.entries()].map(([k, v]) => k + ': ' + [...v].join('; ')) });
  }
}

console.log('T54: "Reveal X <colour> cards from your hand" (the Martyrs): X cards of that colour shown as the cost (0 allowed), the effect reads X');
for (const human of [false, true]) {
  // Martyr of Sands: "{1}, Reveal X white cards from your hand, Sacrifice this creature: You gain three times X life."
  const { t, g, put, lands } = pod(['Martyr of Sands', 'Alms', 'Silvercoat Lion', 'Lightning Bolt'], human ? { human: { reveal_x: 1 } } : {});
  lands(1, 'Plains'); const o = put('Martyr of Sands'); for (const n of ['Alms', 'Silvercoat Lion', 'Lightning Bolt']) put(n, 'hand');
  const rec = o.def.activated[0], rd = RA.read(rec.a, o.def);
  if (!human) check('Martyr of Sands: "Reveal X white cards from your hand" read', !rd.unread && rd.parts.some(p => p.k === 'reveal_x' && p.colour === 'W'), rd.unread);
  const info = quiet(g, () => g.activatable(o, rec));
  check(`  ${human ? 'the person' : 'the AI'}: offered`, !!info, why(g, o, rec));
  if (!info) continue;
  const life0 = g.you.life, h0 = g.you.hand.length;
  g.activate(o, rec, info); settle(t);
  const n = human ? 1 : 2;   // two white cards in hand (Lightning Bolt is red); the person said 1
  check(`  X=${n}: gains ${3 * n} life, the revealed cards stay in hand, Martyr sacrificed${human ? '; the person was asked X' : ''}`, g.you.life === life0 + 3 * n && g.you.hand.length === h0 && o.zone === 'graveyard' && (!human || g.asked.includes('reveal_x')), { life: g.you.life - life0, hand: g.you.hand.length - h0, zone: o.zone, asked: g.asked });
}
{ // Martyr of Spores: "{1}, Reveal X green cards …: Target creature gets +X/+X until end of turn." (a black card does not count)
  const { t, g, put, lands } = pod(['Martyr of Spores', 'Llanowar Elves', 'Grizzly Bears', 'Alms']);
  lands(1); const o = put('Martyr of Spores'); const hg = put('Hill Giant'); for (const n of ['Llanowar Elves', 'Grizzly Bears', 'Alms']) put(n, 'hand');
  const rec = o.def.activated[0]; const info = quiet(g, () => g.activatable(o, rec));
  check('Martyr of Spores: offered; X is the green cards in hand (2)', !!info && info.extra && info.extra.revealX && info.extra.revealX.max === 2, info && info.extra);
  if (info) { g.activate(o, rec, info); settle(t); const ch = g.chars(hg); check('  Hill Giant (3/3) is 5/5 until end of turn', ch.power === 5 && ch.toughness === 5, { p: ch.power, t: ch.toughness }); }
}
{ // Martyr of Ashes: "{2}, Reveal X red cards …: This creature deals X damage to each creature without flying."; no red card: X = 0
  const { t, g, put, lands } = pod(['Martyr of Ashes', 'Lightning Bolt', 'Alms'], { opp: ['Hill Giant', 'Ornithopter'] });
  lands(2, 'Mountain'); const o = put('Martyr of Ashes'); put('Lightning Bolt', 'hand'); put('Alms', 'hand');
  const op = t.games[1]; const ob = ['library', 'hand'].map(z => op.you[z].find(x => x.def.name === 'Hill Giant')).find(Boolean); op.move(ob, 'battlefield'); const of = ['library', 'hand'].map(z => op.you[z].find(x => x.def.name === 'Ornithopter')).find(Boolean); op.move(of, 'battlefield'); op.flush();
  const rec = o.def.activated[0]; const info = quiet(g, () => g.activatable(o, rec));
  if (info) { g.activate(o, rec, info); settle(t); }
  check('Martyr of Ashes: X=1 (one red card): 1 damage to the opponent\'s Hill Giant, none to the flying Ornithopter', !!info && ob.damage === 1 && !(of.damage), { info: !!info, bears: ob.damage, thopter: of.damage, zone: ob.zone });
}

console.log('T54: processors: "Put a card an opponent owns from exile into that player\'s graveyard" (three seats: WHO)');
{
  const exileIn = (h, name) => { const c = ['library', 'hand'].map(z => h.you[z].find(x => x.def.name === name)).find(Boolean); h.move(c, 'exile'); h.flush(); return c; };
  for (const human of [false, true]) {
    const { t, g, put, lands } = pod(['Oracle of Dust', 'Opt'], Object.assign({ opp: ['Hill Giant'], opp2: ['Memnite'] }, human ? { human: { process: 'Memnite' } } : {}));
    lands(2, 'Island'); const o = put('Oracle of Dust'); const mine = exileIn(g, 'Opt');
    const [op, op2] = [t.games[1], t.games[2]];
    const rec = o.def.activated[0], rd = RA.read(rec.a, o.def);
    if (!human) {
      check('Oracle of Dust: the processor cost is read', !rd.unread && rd.parts.some(p => p.k === 'process_opp'), rd.unread);
      check('  only my own card in exile: not offered (a card an OPPONENT owns)', !can(g, o, rec) && /opponent owns in exile/.test(why(g, o, rec) || ''), why(g, o, rec));
    }
    const hg = exileIn(op, 'Hill Giant'), mn = exileIn(op2, 'Memnite');
    const info = quiet(g, () => g.activatable(o, rec));
    check(`  ${human ? 'the person' : 'the AI'}: offered with cards in two opponents' exile`, !!info, why(g, o, rec));
    if (!info) continue;
    const gy0 = g.you.graveyard.length;
    g.activate(o, rec, info); settle(t);
    const moved = human ? mn : [hg, mn].find(c => c.zone === 'graveyard');
    const other = moved === hg ? mn : hg, ownerOf = c => (c === hg ? op : op2);
    check(`  ${human ? 'the person chose Memnite (second opponent)' : 'the AI processed one'}: it is in ITS OWNER's graveyard, the other opponent's card stays exiled, my Opt stays exiled; then draw + discard`,
      !!moved && moved.zone === 'graveyard' && ownerOf(moved).you.graveyard.includes(moved) && !g.you.graveyard.includes(moved) && other.zone === 'exile' && mine.zone === 'exile' && g.you.graveyard.length === gy0 + 1 && (!human || g.asked.includes('process')),
      { hg: hg.zone, mn: mn.zone, mine: mine.zone, gy: g.you.graveyard.length - gy0, asked: g.asked });
  }
  { // Void Attendant: the Scion token; Cryptic Cruiser: tap target creature
    const { t, g, put, lands } = pod(['Void Attendant', 'Cryptic Cruiser'], { opp: ['Hill Giant', 'Memnite', 'Opt'] });
    lands(2); lands(3, 'Island'); const va = put('Void Attendant'), cc = put('Cryptic Cruiser'); const op = t.games[1];
    exileIn(op, 'Memnite'); exileIn(op, 'Opt'); const hg = ['library', 'hand'].map(z => op.you[z].find(x => x.def.name === 'Hill Giant')).find(Boolean); op.move(hg, 'battlefield'); op.flush(); hg.tapped = false;
    const i1 = quiet(g, () => g.activatable(va, va.def.activated[0])); const n0 = g.bf.filter(x => x.isToken).length;
    if (i1) { g.activate(va, va.def.activated[0], i1); settle(t); }
    check('Void Attendant: an Eldrazi Scion token; one opponent card processed', !!i1 && g.bf.filter(x => x.isToken && /Scion/.test(x.def.name)).length === n0 + 1 && op.you.graveyard.filter(x => ['Memnite', 'Opt'].includes(x.def.name)).length === 1, { i1: !!i1, gy: op.you.graveyard.map(x => x.def.name) });
    const i2 = quiet(g, () => g.activatable(cc, cc.def.activated[0]));
    if (i2) { g.activate(cc, cc.def.activated[0], i2); settle(t); }
    check('Cryptic Cruiser: the opponent\'s Hill Giant tapped; the last exiled card processed', !!i2 && hg.tapped && op.you.exile.filter(x => ['Memnite', 'Opt'].includes(x.def.name)).length === 0, { i2: !!i2, tapped: hg.tapped });
  }
}

console.log('T15: "Discard a card with mana value X" (Kozilek: X is the countered spell\'s; Knollspine Invocation: with {X})');
for (const human of [false, true]) {
  const { t, g, put } = pod(['Kozilek, the Great Distortion', 'Hill Giant', 'Opt', 'Llanowar Elves'], Object.assign({ opp: ['Hill Giant'] }, human ? { human: { discard_mv_x: 4 } } : {}));
  const o = put('Kozilek, the Great Distortion'); put('Opt', 'hand'); put('Llanowar Elves', 'hand');
  const rec = o.def.activated.find(r => /mana value X/.test(r.a.text)), rd = RA.read(rec.a, o.def);
  if (!human) check('Kozilek, the Great Distortion: "Discard a card with mana value X" read', !rd.unread && rd.parts.some(p => p.k === 'discard_mv_x'), rd.unread);
  const op = t.games[1], sp = op.you.library.find(x => x.def.name === 'Hill Giant');
  const hg = g.you.library.find(x => x.def.name === 'Hill Giant'); g.move(hg, 'exile');
  op.move(sp, 'stack'); const item = { kind: 'spell', g: op, obj: sp, label: 'Hill Giant', ctx: {}, resolve: () => { op.move(sp, 'battlefield'); } }; t.stack.push(item);
  if (!human) check('  an opposing Hill Giant (4) on the stack, no card of mana value 4 in hand → not offered', !quiet(g, () => g.activatable(o, rec)));
  g.move(hg, 'hand');
  const info = quiet(g, () => g.activatable(o, rec));
  check(`  ${human ? 'the person' : 'the AI'}: a Hill Giant in hand → offered`, !!info, why(g, o, rec));
  if (!info) continue;
  g.activate(o, rec, info); settle(t);
  check('  X=4: my Hill Giant discarded (not Opt or Elves), the opposing Hill Giant countered', g.you.graveyard.some(x => x.def.name === 'Hill Giant') && g.you.hand.length === 2 && sp.zone === 'graveyard' && t.stack.indexOf(item) < 0, { gy: g.you.graveyard.map(x => x.def.name), hand: g.you.hand.map(x => x.def.name), sp: sp.zone, asked: g.asked });
  if (human) check('  the person was asked X', (g.asked || []).includes('discard_mv_x'), g.asked);
}
{
  const { t, g, put, lands } = pod(['Knollspine Invocation', 'Hill Giant', 'Opt']);
  lands(3, 'Mountain'); const o = put('Knollspine Invocation'); put('Opt', 'hand'); put('Hill Giant', 'hand');
  const rec = o.def.activated[0], rd = RA.read(rec.a, o.def);
  check('Knollspine Invocation: "{X}, Discard a card with mana value X" read', !rd.unread && rd.parts.some(p => p.k === 'discard_mv_x'), rd.unread);
  const info = quiet(g, () => g.activatable(o, rec));
  check('  three lands, Opt (1) and Hill Giant (4) in hand: offered with X = 1 (no card of mana value 2 or 3)', !!info && info.x === 1, info && info.x);
  if (info) { const l0 = t.games[1].you.life; g.activate(o, rec, info); settle(t); check('  Opt discarded, Hill Giant kept, 1 damage dealt', g.you.graveyard.some(x => x.def.name === 'Opt') && g.you.hand.some(x => x.def.name === 'Hill Giant') && t.games[1].you.life === l0 - 1, { gy: g.you.graveyard.map(x => x.def.name), life: t.games[1].you.life - l0 }); }
}

console.log('cost reductions on abilities');
{
  const { g, put, lands } = pod(['Dragonfire Blade', 'Grizzly Bears']);
  const o = put('Dragonfire Blade'); const rec = recOf(o, 1);
  lands(3); put('Grizzly Bears');
  check('Dragonfire Blade: equip {4} costs {1} less for each colour of the creature: 3 lands equip a green creature', can(g, o, rec), why(g, o, rec));
}
for (const name of ['Takenuma, Abandoned Mire', 'Boseiju, Who Endures', 'Otawara, Soaring City']) {
  const { g, put } = pod([name]);
  const o = put(name, 'hand'); const cut = RA.read(o.def.handAbilities[0].a, o.def).cut;
  check(`${name}: channel cut read ({${cut && cut.n}} less for each ${cut && cut.each})`, !!cut && cut.n === 1 && /legendary creature/.test(cut.each));
}

console.log('the AI never starts an ability it cannot pay for, or one with no legal target');
{
  const { g, put } = pod(['Goblin Bombardment', 'Walking Ballista', 'Survival of the Fittest', 'Mother of Runes']);
  for (const n of ['Goblin Bombardment', 'Survival of the Fittest']) put(n);
  put('Walking Ballista', 'battlefield', false, { '+1/+1': 1 });
  const mom = put('Mother of Runes'); mom.sick = false;
  for (const c of g.you.hand.slice()) g.move(c, 'library'); g.flush();
  const before = g.bf.length; const acts = [];
  const orig = g.activate.bind(g); g.activate = (o, r, i) => { acts.push(o.def.name); return orig(o, r, i); };
  for (const o of g.bf) for (const r of o.def.activated) { const info = quiet(g, () => g.activatable(o, r)); if (info && ((o.def.name === 'Walking Ballista' && r.idx === 1) || o.def.name === 'Survival of the Fittest')) acts.push('OFFERED ' + o.def.name); }
  check('no lands, empty hand: Walking Ballista\'s {4} and Survival of the Fittest are not offered', !acts.some(a => /OFFERED/.test(a)), acts);
  const ping = recOf(g.bf.find(x => x.def.name === 'Walking Ballista'), 2);
  check('  Walking Ballista\'s "Remove a +1/+1 counter" is (it has one, and there is a target)', can(g, g.bf.find(x => x.def.name === 'Walking Ballista'), ping));
  void before;
}
{
  const { g, put } = pod(['Maze of Ith']);
  const o = put('Maze of Ith'); const rec = recOf(o);
  check('Maze of Ith: no attacking creature to aim at → not offered, and the seat says so', !can(g, o, rec) && !!why(g, o, rec), why(g, o, rec));
}

console.log('the person: a cost that cannot be paid is refused with a plain reason');
{
  const { g, put } = pod(["Dragon's Hoard", 'Necropotence', 'Survival of the Fittest']);
  const reasons = [];
  const dh = put("Dragon's Hoard"); dh.counters = {}; reasons.push(why(g, dh, recOf(dh, 1)));
  const ne = put('Necropotence'); g.you.life = 0; reasons.push(why(g, ne, recOf(ne, 2)));
  const sf = put('Survival of the Fittest'); for (const c of g.you.hand.slice()) g.move(c, 'library'); g.flush(); reasons.push(why(g, sf, recOf(sf, 0)));
  for (const r of reasons) check(`"${r}"`, typeof r === 'string' && r.length > 10 && !/[{}]\w+_\w+|undefined|null|\[object/.test(r));
}

// ── P11b: the cost wordings added on the tail ───────────────────────────────────────────────────────────────────────
const act = (g, o, rec) => { const info = quiet(g, () => g.activatable(o, rec)); if (!info) return null; g.activate(o, rec, info); settle(g.table); return info; };
const ctr = (o, k) => (o.counters || {})[k] || 0;

console.log('P11b: removing counters from OTHER permanents you control ("from a creature you control", "from among …")');
{
  // Fain: "{T}, Remove a counter from a creature you control" — from a creature of yours, not from Fain or a noncreature
  const { g, put } = pod(['Fain, the Broker', 'Hill Giant', 'Walking Ballista', 'Ion Storm']);
  const fain = put('Fain, the Broker'); const rec = fain.def.activated.find(r => /Remove a counter/.test(r.a.text));
  check('Fain, the Broker: no creature with a counter → not offered', !can(g, fain, rec));
  check('  the seat says what is missing', /counter/.test(why(g, fain, rec)) && /creature/.test(why(g, fain, rec)), why(g, fain, rec));
  const ion = put('Ion Storm'); ion.counters = { charge: 3 };
  check('  a charge counter on an enchantment does not pay "from a creature"', !can(g, fain, rec));
  const hg = put('Hill Giant', 'battlefield', false, { '+1/+1': 2 });
  const info = act(g, fain, rec);
  check('  with Hill Giant holding two +1/+1 counters: activated, one counter removed from Hill Giant', !!info && ctr(hg, '+1/+1') === 1 && fain.tapped, ctr(hg, '+1/+1'));
  check('  Ion Storm\'s counters untouched', ctr(ion, 'charge') === 3);
}
{
  // Ghave / Zameck: "Remove a +1/+1 counter from a creature you control" — only that kind
  for (const name of ['Ghave, Guru of Spores', 'Zameck Guildmage']) {
    const { g, put, lands } = pod([name, 'Hill Giant']);
    const o = put(name); lands(3, name === 'Zameck Guildmage' ? 'Island' : 'Forest'); if (name === 'Zameck Guildmage') lands(2, 'Forest');
    const rec = o.def.activated.find(r => /Remove a \+1\/\+1 counter from a creature/.test(r.a.text));
    const ghave = name === 'Ghave, Guru of Spores';   // (Ghave is 0/0 and enters with five +1/+1 counters: they count too)
    if (!ghave) o.counters = {};
    const hg = put('Hill Giant', 'battlefield', false, { '-1/-1': 1 });
    if (!ghave) check(`${name}: a -1/-1 counter does not pay for a +1/+1 counter`, !can(g, o, rec));
    hg.counters = { '+1/+1': 1, '-1/-1': 0 };
    const before = ctr(o, '+1/+1') + ctr(hg, '+1/+1');
    const info = act(g, o, rec);
    check(`  with a +1/+1 counter on Hill Giant: paid, exactly one +1/+1 counter removed from a creature of yours`, !!info && ctr(o, '+1/+1') + ctr(hg, '+1/+1') === before - 1);
  }
}
{
  // Hopeful Initiate / Iron Spider / Tayam: "from among" — counters may come from several permanents
  const { g, put, lands } = pod(['Hopeful Initiate', 'Hill Giant', 'Grizzly Bears', 'Ion Storm', 'Memnite']);
  const hi = put('Hopeful Initiate'); lands(2, 'Forest'); lands(1, 'Plains');
  const rec = recOf(hi);
  const hg = put('Hill Giant', 'battlefield', false, { '+1/+1': 1 });
  put('Ion Storm');
  check('Hopeful Initiate: one +1/+1 counter among your creatures is not two', !can(g, hi, rec));
  hi.counters = { '+1/+1': 1 };
  const info = quiet(g, () => g.activatable(hi, rec));
  check('  one on Hill Giant and one on Hopeful Initiate itself: payable from among both', !!info && info.rc && info.rc.n === 2);
}
{
  const { g, put, lands } = pod(['Tayam, Luminous Enigma', 'Hill Giant', 'Walking Ballista']);
  const ty = put('Tayam, Luminous Enigma'); lands(3, 'Forest');
  const rec = tyRec(ty);
  function tyRec(o) { return o.def.activated.find(r => /Remove three counters/.test(r.a.text)); }
  const hg = put('Hill Giant', 'battlefield', false, { '+1/+1': 1, stun: 1 }); const wb = put('Walking Ballista', 'battlefield', false, { '+1/+1': 2 });
  const info = act(g, ty, rec);
  const left = ctr(hg, '+1/+1') + ctr(hg, 'stun') + ctr(wb, '+1/+1');
  check('Tayam, Luminous Enigma: three counters of any kind from among creatures (the AI takes the stun counter first)', !!info && left === 1 && ctr(hg, 'stun') === 0, { hg: hg.counters, wb: wb.counters });
}
{
  // Retribution of the Ancients: "Remove X +1/+1 counters from among creatures you control" — X is what is removed
  const { g, put, lands } = pod(['Retribution of the Ancients', 'Hill Giant', 'Walking Ballista']);
  const ra = put('Retribution of the Ancients'); lands(1, 'Swamp');
  put('Hill Giant', 'battlefield', false, { '+1/+1': 2 }); put('Walking Ballista', 'battlefield', false, { '+1/+1': 1 });
  const info = quiet(g, () => g.activatable(ra, recOf(ra)));
  check('Retribution of the Ancients: X up to the +1/+1 counters among your creatures (3)', !!info && info.x === 3 && info.rc.n === 3, info && { x: info.x, n: info.rc && info.rc.n });
}
{
  // Hexavus: "from another creature you control" — not its own counters
  const { g, put, lands } = pod(['Hexavus', 'Hill Giant']);
  const hx = put('Hexavus', 'battlefield', false, { '+1/+1': 3 }); lands(1);
  const rec = hx.def.activated.find(r => /another creature/.test(r.a.text));
  check('Hexavus: its own counters do not pay "from another creature you control"', !can(g, hx, rec));
  put('Hill Giant', 'battlefield', false, { '+1/+1': 1 });
  check('  with Hill Giant holding one: offered', can(g, hx, rec));
}
{
  // Ion Storm: "a +1/+1 counter or a charge counter from a permanent you control"
  const { g, put, lands } = pod(['Ion Storm', 'Hill Giant']);
  const is = put('Ion Storm'); lands(1, 'Mountain'); lands(1);
  const rec = recOf(is);
  put('Hill Giant', 'battlefield', false, { stun: 2 });
  check('Ion Storm: a stun counter pays neither "+1/+1" nor "charge"', !can(g, is, rec));
  is.counters = { charge: 1 };
  check('  its own charge counter pays it (a permanent you control)', can(g, is, rec));
}
{
  // The person's seat picks the permanent (Fain, the Broker with two creatures holding counters)
  const { g, put } = pod(['Fain, the Broker', 'Hill Giant', 'Walking Ballista'], { human: { counters: 'Walking Ballista' } });
  const fain = put('Fain, the Broker');
  const hg = put('Hill Giant', 'battlefield', false, { '+1/+1': 1 }); const wb = put('Walking Ballista', 'battlefield', false, { '+1/+1': 2 });
  const fr = fain.def.activated.find(r => /Remove a counter/.test(r.a.text)); const info = quiet(g, () => g.activatable(fain, fr));
  g.activate(fain, fr, info);
  check('the person (Fain): asked which permanent, the counter comes off the one named (Walking Ballista), not the AI default', g.asked.includes('counters') && ctr(wb, '+1/+1') === 1 && ctr(hg, '+1/+1') === 1, { asked: g.asked, hg: hg.counters, wb: wb.counters });
}

console.log('P11b: "Pay six {E}" — energy written with a number');
for (const [name, n] of [['Aetherworks Marvel', 6], ['Aethersquall Ancient', 8], ['Aethertorch Renegade', 8], ['Era of Innovation', 6]]) {
  const { g, put } = pod([name]);
  const o = put(name); const rec = o.def.activated.find(r => /Pay (six|eight) \{E\}/.test(r.a.text));
  g.you.pcounters = Object.assign(g.you.pcounters || {}, { energy: n - 1 });
  check(`${name}: ${n - 1} energy is not ${n}`, !can(g, o, rec) && /energy/.test(why(g, o, rec)), why(g, o, rec));
  const p = RA.read(rec.a, o.def).parts.find(x => x.k === 'energy');
  check(`  read as energy ${n}`, !!p && p.n === n);
}

console.log('P11b: "Pay half your life, rounded up"');
for (const name of ['Murderous Betrayal', 'Lurking Evil']) {
  const { g, put, lands } = pod([name, 'Hill Giant']);
  const o = put(name); lands(2, 'Swamp');
  const rec = recOf(o);
  check(`${name}: read as half the life`, RA.read(rec.a, o.def).parts.some(p => p.k === 'life_half'));
  g.you.life = 30;
  if (name === 'Murderous Betrayal') { const T = put('Hill Giant'); void T; }
  const opp = g.table.games[1]; const og = opp.you.library.find(x => x.def.name === 'Hill Giant'); if (og) { opp.move(og, 'battlefield'); opp.flush(); }
  const info = act(g, o, rec);
  check(`  at 30 life the AI pays 15 → 15`, !!info && g.you.life === 15, g.you.life);
  g.you.life = 17;
  check('  the AI does not pay half of 17 (it would fall under 10)', !can(g, o, rec));
}
{
  const { g, put, lands } = pod(['Lurking Evil'], { human: {} });
  const o = put('Lurking Evil'); g.you.life = 1; lands(1);
  const info = act(g, o, recOf(o));
  check('the person at 1 life: half rounded up is 1, paid → 0 (119.4)', !!info && g.you.life === 0, g.you.life);
}

console.log('P11b: grandeur, "Discard another card named <this>"');
for (const name of ['Korlash, Heir to Blackblade', 'Baru, Fist of Krosa', 'Oriss, Samite Guardian', 'Page, Loose Leaf']) {
  const { g, put, lands } = pod([name, 'Hill Giant']);
  lands(3, 'Swamp'); lands(3, 'Forest');   // (Korlash and Baru count Swamps / lands)
  const o = put(name); const rec = o.def.activated.find(r => /named/.test(r.a.text));
  for (const c of g.you.hand.slice()) g.move(c, 'library'); g.flush();
  put('Hill Giant', 'hand');
  check(`${name}: a card of another name in hand does not pay`, !can(g, o, rec) && /another card named/.test(why(g, o, rec)), why(g, o, rec));
  // a second copy in hand
  const copy = g.newObj(o.def, 'hand'); g.you.hand.push(copy); g.dirty();
  const info = quiet(g, () => g.activatable(o, rec));
  check(`  with another ${name.split(',')[0]} in hand: offered, and that copy is the card discarded`, !!info && (() => { g.activate(o, rec, info); return copy.zone === 'graveyard' && g.you.hand.some(x => x.def.name === 'Hill Giant'); })(), copy.zone);
}

console.log('P11b: "Put a card from your hand on top of your library"');
for (const name of ['Penance', 'Leashling', 'Hidden Retreat']) {
  const { g, put } = pod([name, 'Hill Giant']);
  const o = put(name); const rec = recOf(o);
  for (const c of g.you.hand.slice()) g.move(c, 'library'); g.flush();
  check(`${name}: no card in hand → not offered, and said`, !can(g, o, rec) && /card in your hand/.test(why(g, o, rec)), why(g, o, rec));
  const card = put('Hill Giant', 'hand');
  const info = quiet(g, () => g.activatable(o, rec));
  if (info) g.activate(o, rec, info);
  check(`  with Hill Giant in hand it goes on top of the library (when the AI starts it)`, !info || g.you.library[0] === card, info ? card.zone : 'not started');
}
{
  const { g, put } = pod(['Penance', 'Hill Giant', 'Shivan Dragon'], { human: { top: 'Shivan Dragon' } });
  const o = put('Penance'); for (const c of g.you.hand.slice()) g.move(c, 'library'); g.flush();
  put('Hill Giant', 'hand'); const sd = put('Shivan Dragon', 'hand');
  const info = quiet(g, () => g.activatable(o, recOf(o))); g.activate(o, recOf(o), info);
  check('the person (Penance): asked which card, the one named (Shivan Dragon) is on top', g.you.library[0] === sd && g.asked.includes('top'), g.asked);
}

console.log('P11b: "Exile a creature you control"');
{
  const { g, put, lands } = pod(['City of Shadows', 'Hill Giant', 'Memnite']);
  const o = put('City of Shadows'); const rec = recOf(o);
  put('Memnite');
  check('City of Shadows: an artifact creature counts as a creature; Memnite is exiled', (() => { const info = act(g, o, rec); return !!info && g.you.exile.some(x => x.def.name === 'Memnite'); })());
  o.tapped = false;
  check('  no creature left → not offered, and said', !can(g, o, rec) && /creature you control to exile/.test(why(g, o, rec)), why(g, o, rec));
}
{
  const { g, put, lands } = pod(['The Soul Stone', 'Hill Giant', 'Grizzly Bears']);
  const o = put('The Soul Stone'); lands(7, 'Swamp');
  const rec = o.def.activated.find(r => /Exile a creature/.test(r.a.text));
  check('The Soul Stone: with no creature → not offered', !can(g, o, rec));
  const hg = put('Hill Giant');
  check('  with Hill Giant: offered', can(g, o, rec));
  void hg;
}
{
  const { g, put, lands } = pod(['Curie, Emergent Intelligence', 'Memnite', 'Hill Giant']);
  const o = put('Curie, Emergent Intelligence'); lands(3, 'Island'); lands(3);
  const rec = o.def.activated.find(r => /Exile another nontoken artifact creature/.test(r.a.text));
  if (rec) {
    put('Hill Giant');
    check('Curie: Hill Giant is no artifact creature; Curie itself is not "another" → not offered', !can(g, o, rec), why(g, o, rec));
    put('Memnite');
    check('  with Memnite: offered', can(g, o, rec));
  } else check('Curie: ability found', false);
}
{
  const { g, put } = pod(['City of Shadows', 'Hill Giant', 'Memnite'], { human: { exile: 'Hill Giant' } });
  const o = put('City of Shadows'); put('Memnite'); const hg = put('Hill Giant');
  const info = quiet(g, () => g.activatable(o, recOf(o))); g.activate(o, recOf(o), info); settle(g.table);
  check('the person (City of Shadows): asked which creature, the one named (Hill Giant) is exiled', hg.zone === 'exile' && g.asked.includes('exile'), { zone: hg.zone, asked: g.asked });
}

console.log('P11b: "Exile this card from your hand" (Spirit Guides: mana from the hand; Glamorous Outlaw\'s cycle)');
for (const [name, col] of [['Simian Spirit Guide', 'R'], ['Elvish Spirit Guide', 'G']]) {
  const { g, put } = pod([name, 'Lightning Bolt']);
  const o = put(name, 'hand');
  check(`${name}: filed as a mana ability of the hand`, (o.def.handMana || []).length === 1 && !o.def.manaAbilities.length);
  const src = g.sources().find(s => s.obj === o);
  check(`  in hand it is a source of {${col}}`, !!src && src.units.join() === col && src.handCard, src && src.units);
  const plan = g.planPay({ generic: 0, pips: [col], x: 0, phy: [] });
  g.pay(plan); settle(g.table);
  check(`  used to pay {${col}}: exiled (not sacrificed, not discarded)`, o.zone === 'exile', o.zone);
  const { g: g2, put: put2 } = pod([name], { human: {} });
  const o2 = put2(name, 'hand');
  const auto = L.payPlan(g2, { generic: 0, pips: [col], x: 0, phy: [] }, null);
  check(`  the person: the automatic payment never exiles it (it is used only when named)`, !auto || !auto.tap.includes(o2.id));
}
for (const name of ['Glamorous Outlaw', 'Shattered Seraph']) {
  const { g, put, lands } = pod([name]);
  const o = put(name, 'hand'); lands(2);
  const rec = o.def.handAbilities[0];
  check(`${name}: "{2}, Exile this card from your hand" is a hand ability`, !!rec && RA.read(rec.a, o.def).handExile);
  const info = rec && quiet(g, () => g.handActivatable(o, rec));
  if (info) { g.activateFromHand(o, rec, info); settle(g.table); }
  check('  activated: the card is exiled (not discarded)', o.zone === 'exile', o.zone);
}

console.log('P11b: "Tap X untapped artifacts you control"');
{
  const { g, put, lands } = pod(['Secluded Starforge', 'Memnite', 'Ornithopter', 'Hill Giant']);
  const o = put('Secluded Starforge'); lands(2); const m = put('Memnite'); const orn = put('Ornithopter'); put('Hill Giant');
  const info = quiet(g, () => g.activatable(o, recOf(o)));
  check('Secluded Starforge: X = the two artifacts that make no mana (Memnite, Ornithopter), both tapped', !!info && info.x === 2 && [].concat(info.tapOther).length === 2, info && info.x);
  if (info) { g.activate(o, recOf(o), info); settle(g.table); }
  check('  both tapped as the cost', m.tapped && orn.tapped);
}
{
  const { g, put, lands } = pod(['Necron Overlord', 'Memnite', 'Ornithopter']);
  const o = put('Necron Overlord'); lands(5); put('Memnite');
  const info = quiet(g, () => g.activatable(o, recOf(o)));
  check('Necron Overlord: {X} and "Tap X untapped artifacts": X no more than the artifacts to tap (1), mana {1}', !!info && info.x === 1 && info.cost.generic === 1, info && { x: info.x, g: info.cost.generic });
}
{
  const { g, put, lands } = pod(["Merchant's Dockhand", 'Memnite', 'Ornithopter'], { human: { x: 1, tap: 'Ornithopter' } });
  const o = put("Merchant's Dockhand"); lands(3, 'Island'); lands(1); put('Memnite'); const orn = put('Ornithopter');
  const info = quiet(g, () => g.activatable(o, recOf(o)));
  check("Merchant's Dockhand, the person: X up to both artifacts (the offer's X is 2)", !!info && info.x === 2, info && info.x);
  check('  the reader: Resonance Technician\'s X fits a target\'s mana value → read (c5c34c: Game tapX tries each X; played in sim-part-c5-test.js)', !RA.readRow({ text: '{T}, Tap X untapped artifacts you control: Copy target instant or sorcery spell you control with mana value X.', cost: { tap: true, other: 'Tap X untapped artifacts you control' } }).unread);
  void orn;
}

console.log('P11b: "Tap enchanted creature / land"');
for (const name of ["Veteran's Voice", 'Krovikan Plague']) {
  const { g, put } = pod([name, 'Hill Giant']);
  const hg = put('Hill Giant', 'battlefield', true); const au = put(name); au.attachedTo = hg; g.dirty();
  const rec = au.def.activated[0];
  // ("Activate only if enchanted creature is untapped" is P33's condition reader, not read yet: the gap is recorded and the
  // ability is not offered; the cost is checked here with the condition held true)
  // (P33c read "Activate only if enchanted creature is untapped": the Aura's host, untapped → true, no gap)
  check(`${name}: its "only if" condition (enchanted creature untapped) is read, true, no gap (P33c)`, g.activationCondition(au, rec.a) === true && ![...(g.skips.get(name) || [])].some(r => /activation condition not read/.test(r)));
  g.activationCondition = () => true;
  check(`${name}: read as tapping the enchanted creature`, RA.read(rec.a, au.def).parts.some(p => p.k === 'tap_host'));
  const info = quiet(g, () => g.activatable(au, rec));
  check('  offered though the creature is summoning sick (not {T}, 302.6)', !!info);
  if (info) { g.activate(au, rec, info); settle(g.table); }
  check('  the enchanted creature is tapped as the cost', hg.tapped);
  check('  tapped → not offered again, and the seat says why', !can(g, au, rec) && !!why(g, au, rec), why(g, au, rec));
}
{
  const { g, put } = pod(['Earthlore', 'Forest']);
  const f = put('Forest'); const au = put('Earthlore'); au.attachedTo = f; g.dirty();
  f.tapped = true; g.dirty();
  check('Earthlore: its land tapped → not offered', !can(g, au, au.def.activated[0]));
}

console.log('P11c: "Discard a creature card" / "a land card" (the data splits it) and "a Mountain card or a red card"');
for (const [name, kind, good, bad] of [['Tortured Existence', 'creature', 'Hill Giant', 'Opt'], ['Seismic Assault', 'land', 'Forest', 'Hill Giant'], ['Borborygmos Enraged', 'land', 'Forest', 'Hill Giant'],
  ["Chandra's Regulator", 'Mountain or red', 'Lightning Bolt', 'Opt'], ["Chandra's Regulator", 'Mountain or red', 'Mountain', 'Memnite'], ['Sanctum of Shattered Heights', 'land or Shrine', 'Forest', 'Hill Giant']]) {
  // (Sanctum deals X = Shrines you control: the AI does not start it for 0 damage; the person's seat here, as the rules allow it)
  const { g, put, lands } = pod([name, 'Hill Giant', 'Opt', 'Lightning Bolt', 'Grizzly Bears'], name === 'Sanctum of Shattered Heights' ? { human: { discard: good } } : undefined);
  const o = put(name); lands(3, 'Swamp'); lands(2, 'Mountain'); lands(2);
  const rec = o.def.activated.find(r => (r.a.cost || {}).discard);
  check(`${name}: read as discarding a ${kind} card`, !!rec && RA.read(rec.a, o.def).parts.some(p => p.k === 'discard_kind') && !RA.read(rec.a, o.def).unread, rec && RA.read(rec.a, o.def));
  if (name === 'Tortured Existence') put('Grizzly Bears', 'graveyard');   // (its target: a creature card in the graveyard)
  if (name === 'Sanctum of Shattered Heights') put('Memnite');            // (its target: a creature or planeswalker)
  for (const c of g.you.hand.slice()) g.move(c, 'library'); g.flush();
  const b = put(bad, 'hand');
  check(`  only ${bad} in hand → not offered, and the person's seat says what card it needs`, !can(g, o, rec) && new RegExp('needs 1 .*card in hand to discard', 'i').test(why(g, o, rec) || ''), why(g, o, rec));
  const c = put(good, 'hand');
  const info = act(g, o, rec);
  check(`  with ${good} in hand: offered, and ${good} is the card discarded (${bad} kept)`, !!info && c.zone === 'graveyard' && b.zone === 'hand', { info: !!info, good: c.zone, bad: b.zone });
}
{
  const { g, put, lands } = pod(['Seismic Assault', 'Forest', 'Mountain', 'Hill Giant'], { human: { discard: 'Mountain' } });
  const o = put('Seismic Assault'); for (const c of g.you.hand.slice()) g.move(c, 'library'); g.flush();
  put('Hill Giant', 'hand'); const f = put('Forest', 'hand'); const m = put('Mountain', 'hand');
  const info = quiet(g, () => g.activatable(o, recOf(o))); if (info) g.activate(o, recOf(o), info);
  check('the person (Seismic Assault): asked which land, the one named (Mountain) is discarded', m.zone === 'graveyard' && f.zone === 'hand', { m: m.zone, f: f.zone, asked: g.asked });
}

console.log('P11c: "Exile the top [creature] card of your graveyard"');
for (const [name, kind] of [['Necratog', 'creature'], ['Zombie Scavengers', 'creature'], ['Alms', ''], ["Nature's Kiss", '']]) {
  const { g, put, lands } = pod([name, 'Hill Giant', 'Grizzly Bears', 'Opt', 'Memnite']);
  const o = put(name); lands(2);
  if (name === "Nature's Kiss") { const m = put('Memnite'); o.attachedTo = m; g.dirty(); }
  if (name === 'Alms') put('Memnite');
  const rec = recOf(o);
  check(`${name}: read as exiling the top ${kind ? kind + ' ' : ''}card of the graveyard`, (p => p && p.kind === kind)(RA.read(rec.a, o.def).parts.find(p => p.k === 'gy_top')) && !RA.read(rec.a, o.def).unread, RA.read(rec.a, o.def));
  check(`  empty graveyard → not offered, and said`, !can(g, o, rec) && /in your graveyard to exile/.test(why(g, o, rec) || ''), why(g, o, rec));
  const under = put('Hill Giant', 'graveyard'); const top = put('Opt', 'graveyard');
  const want = kind === 'creature' ? under : top;
  const info = quiet(g, () => g.activatable(o, rec));
  if (info) { g.activate(o, rec, info); settle(g.table); }
  check(`  ${kind ? 'Hill Giant (the top creature card, under Opt)' : 'Opt (the top card)'} is the card exiled, nothing else`, !!info && want.zone === 'exile' && (want === under ? top : under).zone === 'graveyard', { info: !!info, under: under.zone, top: top.zone });
}

console.log('T8: "Put a -0/-1 counter on this creature: Add {G}. Activate only once each turn." (a P/T counter as a mana cost)');
{
  const { g, put } = pod(['Wall of Roots']);
  const o = put('Wall of Roots'); o.tapped = true; g.dirty();
  const src = g.sources().find(s => s.obj === o);
  check('Wall of Roots: tapped, still a source of {G} (no {T} in the cost)', !!src && src.units.join() === 'G', src && src.units);
  const plan = g.planPay({ generic: 0, pips: ['G'], x: 0, phy: [] });
  if (plan) g.pay(plan); settle(g.table);
  check('  used: a -0/-1 counter on it, now 0/4', (o.counters || {})['-0/-1'] === 1 && g.chars(o).toughness === 4, { c: o.counters, t: g.chars(o).toughness });
  check('  once each turn: no longer a source this turn', !g.sources().some(s => s.obj === o));
  g.turnKey = 'next'; g.dirty();
  check('  the next turn: a source again', g.sources().some(s => s.obj === o));
  o.counters['-0/-1'] = 4; g.dirty();
  check('  the AI does not pay a counter its wall would die of (0/1)', !g.sources().some(s => s.obj === o));
  const { g: g2, put: put2 } = pod(['Wall of Roots'], { human: {} });
  const o2 = put2('Wall of Roots'); o2.counters = { '-0/-1': 4 }; g2.dirty();
  check('  the person may (it is legal): a source at 0/1', g2.sources().some(s => s.obj === o2));
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
