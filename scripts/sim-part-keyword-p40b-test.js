#!/usr/bin/env node
'use strict';
// P40b: Role tokens (111.10j-r, 303.4i, 704.5y; the part keyword:role) and craft (702.167; keyword:craft). The wording is
// read once by engine2/sim/read/keyword.js (rdKw['role token'], rdKw.craft), read/create_token.js (rd.role) and
// read/attach.js (form 'role'); roles.js and k7d.js read the fields only. Real cards at a small table; no DB.
// CardIRs: scripts/fixtures/parts/keyword-p40b-cards.json; reader table: scripts/fixtures/parts/keyword-p40b.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
const K7D = require('../engine2/sim/k7d');
const L = require('./playtest-card-lock');
const fx = require('./fixtures/parts/keyword-p40b-cards.json').cards;
const table = require('./fixtures/parts/keyword-p40b.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => Object.assign({}, row(n), { qty: 1, commander: n === 'Grizzly Bears' }))
  .concat(BASICS.map(b => Object.assign({}, row(b), { qty: 12 }))) });
const defOf = name => sim.loadDeck(deckOf([name])).unique.find(x => x.name === name || x.name.split(' // ')[0] === name);

// A scripted person: `pick(q)` answers each choice (null: the default); every question is recorded.
function stubD(pick, asked) {
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => { asked.push(q); return q.dflt == null ? true : !!q.dflt; },
    askNumber: q => q.dflt || q.min, pickOne: q => q.dflt || 0, ask: (q, map) => map(q.default),
    choose: q => { asked.push(q); const r = pick && pick(q); return r != null ? r : [].concat(q.dflt || []); },
    chooseStack: () => null, priority: () => null,
  };
}
function pod(lists, o) {
  o = o || {};
  const asked = [];
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1),
    pilot: i === 0 && o.person ? makeHumanPilot(stubD(o.person, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 3; x.turnSeq = 3; x.turnKey = 'y3'; x.phase = 'main1'; }
  t.active = t.games[0];
  if (o.person) t.games[0].isHuman = true;
  const put = (g, name, zone) => {
    const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => (x.def.name === name || x.def.name.split(' // ')[0] === name) && x.zone !== zone)).find(Boolean);
    if (!ob) throw new Error('not in deck: ' + name);
    g.move(ob, zone || 'battlefield'); g.flush();
    if ((zone || 'battlefield') === 'battlefield') { ob.sick = false; ob.tapped = false; }
    return ob;
  };
  return { t, g: t.games, put, asked };
}
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const rolesOn = (g, o) => require('../engine2/sim/roles').rolesOn(g, o);
const P = (g, o) => (o.home || g).chars(o);
const cast = (g, name, aim) => {
  const o = g.you.hand.find(x => x.def.name === name || x.def.name.split(' // ')[0] === name) || g.you.library.find(x => x.def.name === name || x.def.name.split(' // ')[0] === name);
  if (o.zone !== 'hand') g.move(o, 'hand');
  if (aim) { g.pilot.chooseCreatures = (h, cands) => cands.filter(c => aim.includes(c)); g.pilot.chooseEnemyTargets = (h, cands) => cands.filter(c => aim.includes(c)); }
  const info = g.castable(o, 'hand');
  if (!info) return null;
  g.cast(o, info); g.flush(); if (g.table) g.table.settle(); g.flush();
  return o;
};
const skipsOf = (g, n) => [...(g.skips.get(n) || [])];
const roleOfTok = x => x && x.def && x.def.role;

console.log('the reader: every Role-making sentence in the catalogue and every craft line (keyword.js)');
for (const r of table.reader) {
  const d = defOf(r.card);
  const ds = [d].concat(d.backDef ? [d.backDef] : [], d.prepDef ? [d.prepDef] : [], d.advDef ? [d.advDef] : []);
  const v = ds.map(x => x.rdKw && x.rdKw[r.kw]).find(Boolean);
  if (r.unread) { check(`${r.card}: ${r.kw} is unread (parked)`, !!(v && v.unread), v); continue; }
  if (r.kw === 'role token') { check(`${r.card}: Role host ${r.host}`, !!v && !v.unread && v.roles.length && v.roles.every(x => x.host === r.host && !x.unread), v); continue; }
  const got = v && !v.unread ? Object.assign({ cost: v.cost }, v.spec) : null;
  check(`${r.card}: craft read ${JSON.stringify(r.want || {})}`, !!got && Object.entries(r.want || {}).every(([k, w]) => JSON.stringify(got[k]) === JSON.stringify(w)), got || v);
}
{ // the lock's parts
  const ps = n => [...L.partsOf(defOf(n))];
  check('Faunsbane Troll: part keyword:role, no words:keyword:role', ps('Faunsbane Troll').includes('keyword:role') && !ps('Faunsbane Troll').includes('words:keyword:role'), ps('Faunsbane Troll'));
  check('Asinine Antics (one Role for each creature your opponents control, read since e2; played in sim-part-e2-test.js): no words:keyword:role', !ps('Asinine Antics').includes('words:keyword:role'), ps('Asinine Antics'));
  check('Monstrous Rage: the split-off "attached to it" is the Role\'s (no words:attach)', !ps('Monstrous Rage').includes('words:attach'), ps('Monstrous Rage'));
  const lo = ps('Lodestone Needle // Guidestone Compass');
  check('Lodestone Needle: the data\'s own craft ability is keyword:craft\'s (no words:transform_flip)', lo.includes('keyword:craft') && !lo.includes('words:transform_flip'), lo);
}

console.log('Role tokens: Aura Role enchantment tokens with their own abilities, attached to the creature named on creation');
{ // Monster (Monstrous Rage: "it" = the target creature): +2/+0 eot and +1/+1 trample
  const { g, put } = pod([['Monstrous Rage', 'Hill Giant'], ['Serra Angel']]);
  const me = g[0]; lands(me, put, 'Mountain', 3);
  const hg = put(me, 'Hill Giant');
  cast(me, 'Monstrous Rage', [hg]);
  const r = rolesOn(me, hg);
  check('Monstrous Rage: one Monster Role on Hill Giant', r.length === 1 && roleOfTok(r[0]) === 'monster' && r[0].attachedTo === hg, r.map(x => x.def.name));
  check('…a colorless Enchantment — Aura Role token', r[0] && r[0].isToken && r[0].def.types.has('enchantment') && r[0].def.subLc.includes('aura') && r[0].def.subLc.includes('role') && !(r[0].def.colors || []).length);
  check('…Hill Giant 6/4 (3/3, +2/+0, +1/+1) with trample', P(me, hg).power === 6 && P(me, hg).toughness === 4 && me.hasKw(hg, 'trample'), P(me, hg));
  check('…no gap recorded', !skipsOf(me, 'Monstrous Rage').length, skipsOf(me, 'Monstrous Rage'));
}
{ // Royal (Royal Treatment: "that creature"): hexproof eot, +1/+1 and ward {1}
  const { g, put } = pod([['Royal Treatment', 'Llanowar Elves'], []]);
  const me = g[0]; lands(me, put, 'Forest', 2);
  const el = put(me, 'Llanowar Elves');
  cast(me, 'Royal Treatment', [el]);
  const r = rolesOn(me, el);
  check('Royal Treatment: Royal Role on Llanowar Elves, 2/2 with hexproof and ward', r.length === 1 && roleOfTok(r[0]) === 'royal' && P(me, el).power === 2 && P(me, el).toughness === 2 && me.hasKw(el, 'hexproof') && me.hasKw(el, 'ward'), P(me, el));
}
{ // Monster on itself (Faunsbane Troll), Cursed on itself (Cursed Courtier: base 1/1, counters on top), Sorcerer (Unassuming Sage)
  const { g, put } = pod([['Faunsbane Troll', 'Cursed Courtier', 'Unassuming Sage'], []]);
  const me = g[0]; lands(me, put, 'Forest', 6); lands(me, put, 'Plains', 4);
  const tr = put(me, 'Faunsbane Troll');
  check('Faunsbane Troll (4/4) enters: Monster Role on itself, 5/5 trample', rolesOn(me, tr).length === 1 && roleOfTok(rolesOn(me, tr)[0]) === 'monster' && P(me, tr).power === 5 && P(me, tr).toughness === 5 && me.hasKw(tr, 'trample'), P(me, tr));
  const cc = put(me, 'Cursed Courtier');
  check('Cursed Courtier enters: Cursed Role on itself, base 1/1', rolesOn(me, cc).length === 1 && roleOfTok(rolesOn(me, cc)[0]) === 'cursed' && P(me, cc).power === 1 && P(me, cc).toughness === 1, P(me, cc));
  me.addCounter(cc, '+1/+1', 1); me.flush();
  check('…a +1/+1 counter applies after the base 1/1 (layer 7b then 7c): 2/2', P(me, cc).power === 2 && P(me, cc).toughness === 2, P(me, cc));
  // the Role's creature leaves: the Role goes to the graveyard (704.5m) and, a token, ceases to exist (704.5d)
  const trR = rolesOn(me, tr)[0], ccR = rolesOn(me, cc)[0];
  me.move(tr, 'exile'); me.move(cc, 'hand'); me.flush(); me.table.settle(); me.flush();
  check('Faunsbane Troll exiled, Cursed Courtier returned to hand: both Roles are gone from every zone', [trR, ccR].every(x => x.zone !== 'battlefield' && !me.you.graveyard.includes(x) && !me.you.exile.includes(x) && !me.you.hand.includes(x)), [trR.zone, ccR.zone]);
  me.pilot.chooseMayPay = () => true; me.pilot.mayPay = () => true;
  const us = put(me, 'Unassuming Sage');
  const sr = rolesOn(me, us);
  check('Unassuming Sage (2/2) enters, {2} paid: Sorcerer Role on itself, 3/3', sr.length === 1 && roleOfTok(sr[0]) === 'sorcerer' && P(me, us).power === 3 && P(me, us).toughness === 3, { roles: sr.map(x => x.def.name), pt: P(me, us) });
}
{ // Wicked (Lord Skitter's Blessing, Witch's Mark), its leaving: to the graveyard, ceases to exist, each opponent loses 1
  const { g, put } = pod([["Lord Skitter's Blessing", 'Hill Giant', 'Llanowar Elves', "Witch's Mark"], ['Serra Angel'], ['Wind Drake']]);
  const me = g[0], op = g[1], op2 = g[2]; lands(me, put, 'Swamp', 3); lands(me, put, 'Mountain', 3);
  const hg = put(me, 'Hill Giant'), el = put(me, 'Llanowar Elves');
  me.pilot.chooseCreatures = (h, cands) => cands.filter(c => c === hg);
  put(me, "Lord Skitter's Blessing");
  const r = rolesOn(me, hg);
  check("Lord Skitter's Blessing: Wicked Role on the target creature you control (Hill Giant 4/4)", r.length === 1 && roleOfTok(r[0]) === 'wicked' && P(me, hg).power === 4, P(me, hg));
  const l1 = op.you.life, l2 = op2.you.life;
  me.move(hg, 'graveyard'); me.flush(); me.table.settle(); me.flush();
  const tok = r[0];
  check('Hill Giant dies: the Wicked Role is put into the graveyard and ceases to exist (704.5m, 704.5d)', tok.zone !== 'battlefield' && !me.you.graveyard.includes(tok) && !me.bf.includes(tok), tok.zone);
  check('…Wicked: each opponent loses 1 life', op.you.life === l1 - 1 && op2.you.life === l2 - 1, [l1 - op.you.life, l2 - op2.you.life]);
  me.pilot.chooseCreatures = (h, cands) => cands.filter(c => c === el);
  me.pilot.chooseDiscard = () => [];
  cast(me, "Witch's Mark", [el]);
  check("Witch's Mark: Wicked Role on up to one target creature you control (Llanowar Elves 2/2)", rolesOn(me, el).length === 1 && P(me, el).power === 2, P(me, el));
}
{ // 704.5y: one player's Roles on one creature: the newest stays; another player's Role stays too
  const { g, put } = pod([['Monstrous Rage', 'Royal Treatment', 'Craw Wurm'], ["Gadwick's First Duel"]]);
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 2); lands(me, put, 'Forest', 2); lands(op, put, 'Swamp', 5); lands(op, put, 'Mountain', 2);
  const cw = put(me, 'Craw Wurm');
  // the opponent first (Royal Treatment's hexproof would stop its target): chapter I of its saga, a Cursed Role on my Wurm
  me.table.active = op; op.phase = 'main1';
  op.pilot.chooseEnemyTargets = (h, cands) => cands.filter(c => c === cw);
  op.pilot.chooseCreatures = (h, cands) => cands.filter(c => c === cw);
  put(op, "Gadwick's First Duel");   // I: "Create a Cursed Role token attached to up to one target creature."
  check("Gadwick's First Duel (the opponent's): Cursed Role on my Craw Wurm (6/4 -> base 1/1)", rolesOn(me, cw).some(x => roleOfTok(x) === 'cursed' && x.home === op) && P(me, cw).power === 1 && P(me, cw).toughness === 1, P(me, cw));
  me.table.active = me; me.phase = 'main1';
  cast(me, 'Monstrous Rage', [cw]);
  const m = rolesOn(me, cw).find(x => roleOfTok(x) === 'monster');
  cast(me, 'Royal Treatment', [cw]);
  const r = rolesOn(me, cw);
  check('Royal Treatment on a creature with my Monster Role: my Monster goes to the graveyard, my Royal stays (704.5y)', !!m && m.zone !== 'battlefield' && r.some(x => roleOfTok(x) === 'royal') && !r.some(x => roleOfTok(x) === 'monster'), r.map(x => x.def.name));
  check("…the opponent's Cursed Role stays (another player's): two Roles; base 1/1, +2/+0 eot, Royal +1/+1 = 4/2", r.length === 2 && r.some(x => roleOfTok(x) === 'cursed') && P(me, cw).power === 4 && P(me, cw).toughness === 2, P(me, cw));
}
{ // Virtuous (Ellivere): +1/+1 for each enchantment you control (the Role counts itself); Syr Armont: a creature with a Role attached is enchanted
  const { g, put } = pod([['Ellivere of the Wild Court', 'Hill Giant', 'Pacifism', 'Syr Armont, the Redeemer', 'Llanowar Elves'], ['Serra Angel']]);
  const me = g[0], op = g[1]; lands(me, put, 'Plains', 4); lands(me, put, 'Forest', 4);
  const hg = put(me, 'Hill Giant');
  me.pilot.chooseCreatures = (h, cands) => cands.filter(c => c === hg);
  const ev = put(me, 'Ellivere of the Wild Court');
  check('Ellivere enters: Virtuous Role on another target creature you control (not Ellivere)', rolesOn(me, hg).length === 1 && roleOfTok(rolesOn(me, hg)[0]) === 'virtuous' && !rolesOn(me, ev).length);
  check('…+1/+1 for each enchantment you control: the Role itself (Hill Giant 4/4)', P(me, hg).power === 4 && P(me, hg).toughness === 4, P(me, hg));
  const sa = put(op, 'Serra Angel'); void sa;
  me.pilot.chooseEnemyTargets = (h, cands) => cands.filter(c => c.def.name === 'Serra Angel');
  put(me, 'Pacifism');
  check('…my Pacifism on the opponent\'s Angel is an enchantment I control: 5/5', P(me, hg).power === 5 && P(me, hg).toughness === 5, P(me, hg));
  const el = put(me, 'Llanowar Elves');
  me.pilot.chooseCreatures = (h, cands) => cands.filter(c => c === el);
  put(me, 'Syr Armont, the Redeemer');
  check('Syr Armont: Monster Role on another target creature (Llanowar Elves) and "enchanted creatures you control get +1/+1" counts it: 3/3 trample', rolesOn(me, el).length === 1 && P(me, el).power === 3 && P(me, el).toughness === 3 && me.hasKw(el, 'trample'), P(me, el));
  const F = require('../engine2/sim/filter');
  const withRole = me.bf.filter(o => me.isCreature(o) && F.matches(me, { types: ['creature'], controller: 'you', text: 'enchanted' }, o, ev));
  check('"a creature you control with a Role attached" is counted: Hill Giant and Llanowar Elves (not Ellivere, not Syr Armont)', withRole.length === 2 && withRole.includes(hg) && withRole.includes(el), withRole.map(o => o.def.name));
}
{ // Young Hero (Return Triumphant: "it" = the creature returned) and Sorcerer's granted attack trigger
  const { t, g, put } = pod([['Return Triumphant', 'Raging Goblin', 'Spellbook Vendor'], ['Serra Angel']]);
  const me = g[0], op = g[1]; lands(me, put, 'Plains', 4);
  const rg = put(me, 'Raging Goblin', 'graveyard');
  cast(me, 'Return Triumphant');
  check('Return Triumphant: Raging Goblin returned with a Young Hero Role', rg.zone === 'battlefield' && rolesOn(me, rg).length === 1 && roleOfTok(rolesOn(me, rg)[0]) === 'young hero', rg.zone);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true; me.pilot.chooseAttackers = () => { if (!once) return []; once = false; return [rg]; }; me.pilot.chooseDefender = () => op.you ? me.opps[0] : null;
  rg.sick = false; t.active = me; me.phase = 'combat'; me.combatPhase(0); me.flush(); t.settle(); me.flush();
  check('…it attacks with toughness 1 (3 or less): a +1/+1 counter', ((rg.counters || {})['+1/+1'] || 0) === 1, rg.counters);
}
{ // the person's seat chooses the creature (Lord Skitter's Blessing), offered every legal one
  const { g, put, asked } = pod([["Lord Skitter's Blessing", 'Hill Giant', 'Llanowar Elves'], []], { person: q => (q.what === 'targets' ? q.cands.filter(c => c.def.name === 'Llanowar Elves') : null) });
  const me = g[0]; lands(me, put, 'Swamp', 3);
  const hg = put(me, 'Hill Giant'), el = put(me, 'Llanowar Elves');
  put(me, "Lord Skitter's Blessing");
  const q = asked.find(x => x.what === 'targets');
  check("person's seat: asked for the creature, offered Hill Giant and Llanowar Elves, picks the Elves: the Role is there", !!q && q.cands.includes(hg) && q.cands.includes(el) && rolesOn(me, el).length === 1 && !rolesOn(me, hg).length, q && q.cands.map(c => c.def.name));
}
{ // T326: "For each of those creatures, create a Monster Role token attached to it" (Become Brutes, read/repeat_for_each.js roles_aims): one on each target
  const { g, put } = pod([['Become Brutes', 'Hill Giant'], []]);
  const me = g[0]; lands(me, put, 'Mountain', 2);
  const hg = put(me, 'Hill Giant');
  cast(me, 'Become Brutes', [hg]);
  check('Become Brutes on the Giant: a Monster Role on it, nothing flagged', rolesOn(me, hg).length === 1 && !skipsOf(me, 'Become Brutes').length, [rolesOn(me, hg).length, skipsOf(me, 'Become Brutes')]);
}

console.log('Craft (702.167): exile it and the materials (permanents you control and/or graveyard cards), sorcery speed, return transformed');
const craftRec = o => o.def.activated.find(q => q.craft);
const craftIt = (h, o) => { for (const x of h.bf) if (x.def.types.has('land')) x.tapped = false; const r = craftRec(o); const i = h.activatable(o, r); if (!i) return false; h.activate(o, r, i); h.flush(); if (h.table) h.table.settle(); h.flush(); return true; };
{ // by type: creature (Tithing Blade), from the battlefield; only at sorcery speed
  const { t, g, put } = pod([['Tithing Blade', 'Hill Giant'], ['Serra Angel']]);
  const me = g[0], op = g[1]; lands(me, put, 'Swamp', 5);
  const tb = put(me, 'Tithing Blade');
  const rec = craftRec(tb);
  check('Tithing Blade: craft is not activatable with no creature you control or creature card in your graveyard', !me.activatable(tb, rec));
  const hg = put(me, 'Hill Giant');
  t.active = op; me.phase = 'main1';
  check('…not on an opponent\'s turn (sorcery speed)', !me.activatable(tb, rec));
  t.active = me;
  check('Tithing Blade crafts with Hill Giant ({4}{B}): returns transformed as Consuming Sepulcher', craftIt(me, tb) && tb.zone === 'battlefield' && tb.def.name === 'Consuming Sepulcher', tb.def.name);
  check('…Hill Giant exiled, and it is what crafted it (702.167c)', hg.zone === 'exile' && (tb.craftedWith || []).includes(hg), hg.zone);
}
{ // by type: artifact (Clay-Fired Bricks): another artifact; a graveyard card first
  const { g, put } = pod([['Clay-Fired Bricks', 'Sol Ring', 'Mind Stone'], []]);
  const me = g[0]; lands(me, put, 'Plains', 7);
  const cb = put(me, 'Clay-Fired Bricks');
  check('Clay-Fired Bricks: itself is no material ("another artifact")', !me.activatable(cb, craftRec(cb)));
  const sr = put(me, 'Sol Ring', 'graveyard'), ms = put(me, 'Mind Stone');
  check('Clay-Fired Bricks crafts with an artifact card from the graveyard: Cosmium Kiln; Sol Ring exiled, Mind Stone stays', craftIt(me, cb) && cb.def.name === 'Cosmium Kiln' && sr.zone === 'exile' && ms.zone === 'battlefield', { n: cb.def.name, sr: sr.zone, ms: ms.zone });
}
{ // subtype (Waterlogged Hulk: an Island you control or an Island card)
  const { g, put } = pod([['Waterlogged Hulk'], []]);
  const me = g[0]; lands(me, put, 'Island', 5);
  const wh = put(me, 'Waterlogged Hulk');
  const isl = me.bf.filter(o => o.def.name === 'Island');
  me.pilot.chooseCraft = (h, o, spec, cands) => [cands.find(c => c.def.name === 'Island' && c.tapped) || cands[cands.length - 1]];
  check('Waterlogged Hulk crafts with an Island you control: Watertight Gondola, one Island exiled', craftIt(me, wh) && wh.def.name === 'Watertight Gondola' && isl.filter(o => o.zone === 'exile').length === 1, wh.def.name);
}
{ // "with N or more ... cards" (Ore-Rich Stalactite): graveyard cards only, colour and type
  const { g, put } = pod([['Ore-Rich Stalactite', 'Lightning Bolt', 'Shock', 'Lightning Strike', 'Lava Spike', 'Divination', 'Raging Goblin'], []]);
  const me = g[0]; lands(me, put, 'Mountain', 5);
  const os = put(me, 'Ore-Rich Stalactite');
  for (const n of ['Lightning Bolt', 'Shock', 'Lightning Strike', 'Divination']) put(me, n, 'graveyard');
  put(me, 'Raging Goblin');
  check('Ore-Rich Stalactite: three red instants/sorceries (Divination blue, the Goblin a creature on the battlefield): not activatable', !me.activatable(os, craftRec(os)));
  put(me, 'Lava Spike', 'graveyard');
  check('…with four red instant/sorcery cards in the graveyard: crafts into Cosmium Catalyst, the four exiled', craftIt(me, os) && os.def.name === 'Cosmium Catalyst' && ['Lightning Bolt', 'Shock', 'Lightning Strike', 'Lava Spike'].every(n => me.you.exile.some(o => o.def.name === n)) && me.you.graveyard.some(o => o.def.name === 'Divination'), os.def.name);
}
{ // "one or more creatures" (Paleontologist's Pick-Axe): the person's seat picks the materials (two)
  const { g, put, asked } = pod([["Paleontologist's Pick-Axe", 'Hill Giant', 'Llanowar Elves', 'Raging Goblin'], []], { person: q => (q.what === 'craft' ? q.cands.filter(c => c.def.name === 'Hill Giant' || c.def.name === 'Raging Goblin') : null) });
  const me = g[0]; lands(me, put, 'Swamp', 5);
  const al = put(me, "Paleontologist's Pick-Axe");
  const hg = put(me, 'Hill Giant'), el = put(me, 'Llanowar Elves'), rg = put(me, 'Raging Goblin', 'graveyard');
  const ok = craftIt(me, al);
  const q = asked.find(x => x.what === 'craft');
  check("person's seat: asked which to exile (creatures you control and creature cards in your graveyard), 1 or more", !!q && q.min === 1 && q.max >= 3 && [hg, el, rg].every(c => q.cands.includes(c)), q && { min: q.min, max: q.max, c: q.cands.map(c => c.def.name) });
  check('…picks Hill Giant and the Goblin card: both exiled, Elves stay; Dinosaur Headdress', ok && al.def.name === 'Dinosaur Headdress' && hg.zone === 'exile' && rg.zone === 'exile' && el.zone === 'battlefield', { ok, n: al.def.name, hg: hg.zone, rg: rg.zone, el: el.zone });
}
{ // exactly two (Visage of Dread), two that share a card type (Eye of Ojer Taq), one of each (Throne of the Grim Captain)
  const { g, put } = pod([['Visage of Dread', 'Hill Giant', 'Llanowar Elves', 'Raging Goblin', 'Eye of Ojer Taq', 'Sol Ring', 'Ornithopter', 'Throne of the Grim Captain', 'Colossal Dreadmaw', 'Merfolk Looter', 'Fathom Fleet Cutthroat', 'Vampire Nighthawk'], []]);
  const me = g[0]; lands(me, put, 'Swamp', 6);
  const vd = put(me, 'Visage of Dread'), hg = put(me, 'Hill Giant');
  check('Visage of Dread: one creature is not enough ("two creatures")', !me.activatable(vd, craftRec(vd)));
  const el = put(me, 'Llanowar Elves'), rg = put(me, 'Raging Goblin');
  me.pilot.chooseCraft = (h, o, spec, cands) => cands.slice(0, 3);   // three offered: not a legal set, the default two are used
  check('Visage of Dread crafts with exactly two creatures (a set of three is refused): Dread Osseosaur', craftIt(me, vd) && vd.def.name === 'Dread Osseosaur' && [hg, el, rg].filter(o => o.zone === 'exile').length === 2, [hg, el, rg].map(o => o.zone));
  const eye = put(me, 'Eye of Ojer Taq'), sol = put(me, 'Sol Ring');
  const spec = craftRec(eye).craft;
  const cn = put(me, 'Merfolk Looter');
  const orn = put(me, 'Ornithopter');
  check('Eye of Ojer Taq: Sol Ring and Merfolk Looter share no card type; Sol Ring and Ornithopter (artifact creature) do; Looter and Ornithopter (creatures) do', !K7D.craftOk(me, spec, [sol, cn]) && K7D.craftOk(me, spec, [sol, orn]) && K7D.craftOk(me, spec, [cn, orn]));
  const th = put(me, 'Throne of the Grim Captain');
  const ts = craftRec(th).craft;
  const dm = put(me, 'Colossal Dreadmaw'), fc = put(me, 'Fathom Fleet Cutthroat'), vn = put(me, 'Vampire Nighthawk', 'graveyard');
  check('Throne of the Grim Captain: a Dinosaur, a Merfolk, a Pirate and a Vampire (one in the graveyard) is a legal set; three of them is not', K7D.craftOk(me, ts, [dm, cn, fc, vn]) && !K7D.craftOk(me, ts, [dm, cn, fc]));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
