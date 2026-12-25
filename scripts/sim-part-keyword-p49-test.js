#!/usr/bin/env node
'use strict';
// P49: the predefined tokens and the keyword actions that make them (111.10, 701.16 investigate, 701.47 amass, 701.53
// incubate): treasure, food, investigate (Clue), amass (Army), incubate (Incubator), and the Powerstone and Map tokens.
// The keyword's wording (every sentence naming the token) is read once by engine2/sim/read/keyword.js into def.rdKw; amass
// runs from RK.amassOf (effects.js runList). Real cards at a small table; no DB. CardIRs:
// scripts/fixtures/parts/keyword-p49-cards.json; table: scripts/fixtures/parts/keyword-p49.json (the reader rows).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/parts/keyword-p49-cards.json').cards;
const table = require('./fixtures/parts/keyword-p49.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
const deckOf = (names, cmd) => ({ name: 'T', commander: cmd || 'Llanowar Elves', cards: [...new Set([cmd || 'Llanowar Elves', ...names.map(n => n.replace(/ x\d+$/, ''))])]
  .map(n => { const m = names.find(x => x.startsWith(n + ' x')); return Object.assign({}, row(n), { qty: m ? +m.split(' x').pop() : 1, commander: n === (cmd || 'Llanowar Elves') }); })
  .concat(BASICS.map(b => Object.assign({}, row(b), { qty: 12 }))) });
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names, o && o.cmd)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot && o.pilot[i]) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield'); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const F0 = require("../engine2/sim/filter");
const isArt = (g, o) => !!F0.matches(g, { types: ["artifact"], controller: "you" }, o, null);
const named = (g, n) => g.bf.filter(o => o.def.name === n);
const subOf = (g, s) => g.bf.filter(o => (o.def.subLc || []).includes(s));
const ctr = (o, k) => ((o && o.counters) || {})[k || '+1/+1'] || 0;
const settle = g => { g.flush(); g.table.settle(); g.flush(); };
const castHand = (g, name, setup) => { const o = g.you.hand.find(x => x.def.name === name) || g.you.library.find(x => x.def.name === name); if (o.zone !== 'hand') g.move(o, 'hand'); if (setup) setup(o); const info = g.castable(o, 'hand'); if (!info) return { o, info }; g.cast(o, info); settle(g); return { o, info }; };
const recOf = (o, re) => (o.def.activated || []).find(r => re.test(String(r.a.text || '')));
const activate = (g, o, re) => { const rec = recOf(o, re); if (!rec) return 'no ability'; const info = g.activatable(o, rec); if (!info) return 'not activatable'; g.activate(o, rec, info); settle(g); return true; };

console.log('the reader: every sentence naming the token is a known form; others unread');
for (const r of table.reader) {
  const d = sim.loadDeck(deckOf([r.card])).unique.find(x => x.name === r.card), v = d.rdKw && d.rdKw[r.kw];
  const ok = r.unread ? !!(v && v.unread) : v && !v.unread && Object.entries(r.want || {}).every(([k, w]) => JSON.stringify(v[k]) === JSON.stringify(w));
  check(`${r.card}: ${r.kw} ${r.unread ? 'is unread (parked)' : JSON.stringify(r.want || {})}`, ok, v);
}

console.log('Treasure (111.10a): an artifact you control until sacrificed for one mana of any colour');
{ // Deadly Dispute: sacrifice an artifact or creature, draw two, create a Treasure
  const { g, put } = pod([['Deadly Dispute', 'Ornithopter', 'Lightning Bolt'], ['Hill Giant']]); const me = g[0];
  lands(me, put, 'Swamp', 2); put(me, 'Ornithopter');
  const h0 = me.you.hand.length;
  const { info } = castHand(me, 'Deadly Dispute');   // drawn into hand from the library (+1), cast (-1), two drawn (+2)
  const tr = named(me, 'Treasure');
  check('Deadly Dispute: one Treasure, an artifact you control', !!info && tr.length === 1 && isArt(me, tr[0]) && tr[0].home === me, { info: !!info, tr: tr.length });
  check('  Ornithopter sacrificed, two cards drawn', !named(me, 'Ornithopter').length && me.you.hand.length === h0 + 2, me.you.hand.length - h0);
  // the Treasure is the only red source: Lightning Bolt is castable by sacrificing it
  for (const o of me.bf) if (o.def.isLand) o.tapped = true; me.dirty();
  const opp = g[1], life0 = opp.you.life;
  const bolt = castHand(me, 'Lightning Bolt', o => void o);
  check('  the Treasure pays {R} for Lightning Bolt and is sacrificed', !!bolt.info && !named(me, 'Treasure').length && me.you.graveyard.some(x => x.def.name === 'Lightning Bolt'), { info: !!bolt.info, tr: named(me, 'Treasure').length, life: life0 - opp.you.life });
}
{ // Smothering Tithe: an opponent draws and does not pay {2}
  const { g, put } = pod([['Smothering Tithe'], ['Hill Giant']], { pilot: [{}, { chooseMayPay: () => false, chooseUnless: () => false }] }); const me = g[0];
  put(me, 'Smothering Tithe'); const opp = g[1];
  opp.draw(1); settle(me); settle(opp);
  check('Smothering Tithe: an opponent draws without paying → you create a Treasure', named(me, 'Treasure').length === 1, named(me, 'Treasure').length);
}
{ // An Offer You Can't Refuse: the countered spell's controller creates two Treasures
  const { g, put } = pod([["An Offer You Can't Refuse"], ['Divination']]); const me = g[0], op = g[1];
  lands(me, put, 'Island', 1);
  const card = op.you.library.find(x => x.def.name === 'Divination'); op.move(card, 'stack');
  const item = { kind: 'spell', g: op, obj: card, label: 'Divination', ctx: {}, resolve() {} }; g[0].table.stack.push(item);
  const o = me.you.library.find(x => x.def.name === "An Offer You Can't Refuse"); me.move(o, 'hand');
  const info = me.castable(o, 'hand'); if (info) { me.cast(o, info, { aim: item }); settle(me); }
  check("An Offer You Can't Refuse: Divination countered, ITS controller gets two Treasures", !!info && card.zone === 'graveyard' && named(op, 'Treasure').length === 2 && !named(me, 'Treasure').length, { info: !!info, z: card.zone, op: named(op, 'Treasure').length, me: named(me, 'Treasure').length });
}

console.log('Food (111.10b): {2}, {T}, sacrifice: gain 3 life');
for (const [name, how] of [['Gilded Goose', 'etb'], ['Tireless Provisioner', 'landfall'], ['Peregrin Took', 'replace']]) {
  const { g, put } = pod([[name, 'Grizzly Bears', 'Deadly Dispute'], ['Hill Giant']], { pilot: [{ chooseModes: (gg, opts) => [0], chooseTokenChoice: () => 0 }] }); const me = g[0];
  lands(me, put, 'Forest', 3);
  if (how === 'etb') put(me, name);
  if (how === 'landfall') { put(me, name); put(me, 'Forest'); }
  if (how === 'replace') { lands(me, put, 'Swamp', 2); put(me, name); put(me, 'Grizzly Bears'); const bb = named(me, 'Grizzly Bears')[0]; void bb; castHand(me, 'Deadly Dispute'); }
  settle(me);
  const food = named(me, 'Food');
  check(`${name}: a Food (${how})`, food.length >= 1, me.bf.map(o => o.def.name));
  if (!food.length) continue;
  for (const o of me.bf) o.tapped = false; me.dirty();
  const life0 = me.you.life, r = activate(me, food[0], /gain 3 life/i);
  check(`  the Food: {2}, {T}, sacrifice → 3 life`, r === true && me.you.life === life0 + 3 && food[0].zone !== 'battlefield', { r, life: me.you.life - life0 });
}

console.log('Clue (111.10f, investigate 701.16): {2}, sacrifice: draw a card');
for (const [name, how] of [['Tireless Tracker', 'landfall'], ['Forensic Gadgeteer', 'cast'], ["Tamiyo's Journal", 'upkeep']]) {
  const { g, put } = pod([[name, 'Ornithopter'], ['Hill Giant']]); const me = g[0];
  lands(me, put, 'Island', 4); put(me, name);
  if (how === 'landfall') put(me, 'Forest');
  if (how === 'cast') castHand(me, 'Ornithopter');
  if (how === 'upkeep') { me.phase = 'upkeep'; me.runUpkeep ? me.runUpkeep() : me.emit('upkeep', { g: me }); }
  settle(me);
  const clue = named(me, 'Clue');
  check(`${name}: investigates → a Clue (${how})`, clue.length === 1, me.bf.map(o => o.def.name));
  if (!clue.length) continue;
  for (const o of me.bf) o.tapped = false; me.dirty();
  const h0 = me.you.hand.length, r = activate(me, clue[0], /draw a card/i);
  check('  the Clue: {2}, sacrifice → draw a card', r === true && me.you.hand.length === h0 + 1 && clue[0].zone !== 'battlefield', { r, d: me.you.hand.length - h0 });
  if (name === 'Tireless Tracker') { const tt = named(me, name)[0]; check('  Tireless Tracker: whenever you sacrifice a Clue → +1/+1 counter', ctr(tt) === 1, tt.counters); }
}

console.log('Amass N (701.47a): counters on your Army, or a 0/0 Army first; it gains the subtype');
{ // Dreadhorde Invasion: upkeep, lose 1, amass Zombies 1 (twice → one Army with two counters)
  const { g, put } = pod([['Dreadhorde Invasion'], ['Hill Giant']]); const me = g[0];
  put(me, 'Dreadhorde Invasion');
  for (const rec of me.def ? [] : []) void rec;
  const fire = () => { const o = named(me, 'Dreadhorde Invasion')[0]; const rec = o.def.triggers[0]; me.queue.push({ src: o, rec, evt: { g: me } }); settle(me); };
  fire();
  let army = subOf(me, 'army');
  check('Dreadhorde Invasion: a 0/0 Zombie Army with one +1/+1 counter', army.length === 1 && ctr(army[0]) === 1 && me.chars(army[0]).power === 1, army.map(a => [a.def.name, a.counters]));
  fire(); army = subOf(me, 'army');
  check('  again: the same Army gets the counter (2/2), no second Army', army.length === 1 && ctr(army[0]) === 2, army.map(a => [a.def.name, a.counters]));
}
{ // Orcish Bowmasters: 1 damage then amass Orcs 1 on the Zombie Army → it is also an Orc
  const { g, put } = pod([['Orcish Bowmasters', 'Dreadhorde Invasion'], ['Hill Giant']]); const me = g[0];
  put(me, 'Dreadhorde Invasion'); const di = named(me, 'Dreadhorde Invasion')[0]; me.queue.push({ src: di, rec: di.def.triggers[0], evt: { g: me } }); settle(me);
  put(me, 'Orcish Bowmasters'); settle(me);
  const army = subOf(me, 'army'), a = army[0];
  const F = require('../engine2/sim/filter');
  check('Orcish Bowmasters: amass Orcs 1 on the existing Zombie Army → 2 counters, now also an Orc', army.length === 1 && ctr(a) === 2 && F.hasSub(me, a, 'orc') && F.hasSub(me, a, 'zombie'), army.map(x => [x.def.name, x.counters, x.addedSubs]));
}
{ // Barad-dûr: {X}{X}{B}, {T}: amass Orcs X (only if a creature died this turn)
  const { g, put } = pod([['Barad-dûr', 'Grizzly Bears'], ['Hill Giant']]); const me = g[0];
  lands(me, put, 'Swamp', 5); const bd = put(me, 'Barad-dûr');
  const b = put(me, 'Grizzly Bears'); me.move(b, 'graveyard'); settle(me); bd.tapped = false; me.dirty();
  const rec = recOf(bd, /amass/i); const info = rec && me.activatable(bd, rec);
  if (info) { info.x = 2; me.activate(bd, rec, info); settle(me); }
  const army = subOf(me, 'army');
  check('Barad-dûr: amass Orcs X (X=2 here) → a 0/0 Orc Army with two counters', !!info && army.length === 1 && ctr(army[0]) === (info && info.x) && /orc/i.test(army[0].def.name), { info: info && info.x, a: army.map(x => [x.def.name, x.counters]) });
}

console.log('Powerstone (111.10k): {T}: add {C}, not spendable on nonartifact spells');
{
  const { g, put } = pod([['Stone Retrieval Unit', 'Ornithopter', 'Divination'], ['Hill Giant']]); const me = g[0];
  put(me, 'Stone Retrieval Unit'); settle(me);
  const ps = named(me, 'Powerstone');
  check('Stone Retrieval Unit: a tapped Powerstone', ps.length === 1 && ps[0].tapped, ps.map(o => o.tapped));
  if (ps.length) {
    ps[0].tapped = false; me.dirty(); lands(me, put, 'Island', 2);
    const div = me.you.library.find(x => x.def.name === 'Divination'); me.move(div, 'hand');
    check('  {2}{U} Divination is NOT castable with two Islands + Powerstone', !me.castable(div, 'hand'));
    const orn = me.you.library.find(x => x.def.name === 'Ornithopter'); me.move(orn, 'hand');
    for (const o of me.bf) if (o.def.isLand) o.tapped = true; me.dirty();
    check('  Ornithopter (an artifact, {0}) — and an artifact ability: the Powerstone counts as a source for artifacts', !!me.castable(orn, 'hand'));
  }
}

console.log('Incubate N (701.53a) and the Incubator: {2}: transform into a 0/0 Phyrexian artifact creature');
{
  const { g, put } = pod([['Chrome Host Seedshark', 'Divination'], ['Hill Giant']]); const me = g[0];
  lands(me, put, 'Island', 6); put(me, 'Chrome Host Seedshark');
  castHand(me, 'Divination');
  const inc = named(me, 'Incubator');
  check('Chrome Host Seedshark: casting Divination (mv 3) → an Incubator with three counters', inc.length === 1 && ctr(inc[0]) === 3, inc.map(o => o.counters));
  if (inc.length) {
    const r = activate(me, inc[0], /transform/i);
    check('  {2}: it transforms into a 3/3 Phyrexian artifact creature', r === true && me.isCreature(inc[0]) && isArt(me, inc[0]) && me.chars(inc[0]).power === 3, { r, cr: me.isCreature(inc[0]) });
  }
}

console.log('Map (111.10l): {1}, {T}, sacrifice: target creature you control explores, as a sorcery');
{
  const { g, put } = pod([['Topography Tracker', 'Grizzly Bears'], ['Hill Giant']]); const me = g[0];
  lands(me, put, 'Island', 3); put(me, 'Topography Tracker'); settle(me);
  const map = named(me, 'Map');
  check('Topography Tracker: a Map token', map.length >= 1, me.bf.map(o => o.def.name));
  if (map.length) {
    const tt = named(me, 'Topography Tracker')[0];
    me.you.library.unshift(me.you.library.splice(me.you.library.findIndex(x => x.def.name === 'Grizzly Bears'), 1)[0]);
    const r = activate(me, map[0], /explores/i);
    check('  the Map: the creature explores (a nonland on top → +1/+1 counter, Bears in graveyard or on top; the Tracker\'s own replacement makes it explore twice, e2)', r === true && map[0].zone !== 'battlefield' && ctr(tt) >= 1 && ctr(tt) <= 2, { r, c: tt.counters });
  }
}

console.log('Doublers: twice as many of these tokens');
for (const name of ['Anointed Procession', 'Adrix and Nev, Twincasters']) {
  const { g, put } = pod([[name, 'Deadly Dispute', 'Ornithopter'], ['Hill Giant']]); const me = g[0];
  put(me, name); lands(me, put, 'Swamp', 2); put(me, 'Ornithopter');
  castHand(me, 'Deadly Dispute');
  check(`${name}: Deadly Dispute makes two Treasures`, named(me, 'Treasure').length === 2, named(me, 'Treasure').length);
}

console.log('Triggers and counts on these tokens');
{ // Captain Lannery Storm: whenever you sacrifice a Treasure, +1/+0 until end of turn
  const { g, put } = pod([['Captain Lannery Storm', 'Deadly Dispute', 'Ornithopter', 'Lightning Bolt'], ['Hill Giant']]); const me = g[0];
  const cl = put(me, 'Captain Lannery Storm'); lands(me, put, 'Swamp', 2); put(me, 'Ornithopter');
  castHand(me, 'Deadly Dispute');
  for (const o of me.bf) if (o.def.isLand) o.tapped = true; me.dirty();
  const p0 = me.chars(cl).power;
  castHand(me, 'Lightning Bolt');
  check('Captain Lannery Storm: the Treasure sacrificed for mana → +1/+0 until end of turn', !named(me, 'Treasure').length && me.chars(cl).power === p0 + 1, { p0, p: me.chars(cl).power });
}
{ // Nuka-Cola Vending Machine: whenever you sacrifice a Food, create a tapped Treasure
  const { g, put } = pod([['Nuka-Cola Vending Machine', 'Gilded Goose'], ['Hill Giant']]); const me = g[0];
  lands(me, put, 'Forest', 3); put(me, 'Nuka-Cola Vending Machine'); put(me, 'Gilded Goose'); settle(me);
  const food = named(me, 'Food')[0];
  const r = food ? activate(me, food, /gain 3 life/i) : 'no food';
  const tr = named(me, 'Treasure');
  check('Nuka-Cola Vending Machine: a Food sacrificed → a tapped Treasure', r === true && tr.length === 1 && tr[0].tapped, { r, tr: tr.map(o => o.tapped) });
}
for (const n of [9, 10]) { // Revel in Riches: at your upkeep, with ten or more Treasures you win
  const { g, put } = pod([['Revel in Riches'], ['Hill Giant']]); const me = g[0];
  const rv = put(me, 'Revel in Riches');
  const { tokenDef } = require('../engine2/sim/cards');
  for (let i = 0; i < n; i++) me.createToken(tokenDef({ name: 'Treasure', types: 'Artifact — Treasure', predefined: true }), {});
  const rec = rv.def.triggers.find(r => /upkeep/i.test(r.a.text || ''));
  me.queue.push({ src: rv, rec, evt: { g: me } }); settle(me);
  const won = !!(g[1].eliminated || me.won || me.table.winner === me);
  check(`Revel in Riches with ${n} Treasures: ${n >= 10 ? 'you win' : 'nothing'}`, won === (n >= 10), { won, n: named(me, 'Treasure').length });
}

console.log('The AI uses its Clues and Treasures');
{ // spare mana and an empty hand in the main phase: crack the Clue
  const { g, put } = pod([['Tireless Tracker'], ['Hill Giant']], { cmd: 'Hill Giant' }); const me = g[0];
  lands(me, put, 'Island', 3); put(me, 'Tireless Tracker'); put(me, 'Forest'); settle(me);
  for (const o of me.bf) o.tapped = false; me.dirty();
  for (const c of me.you.hand.slice()) me.move(c, 'library');
  const L1 = me.log.length; me.phase = 'main2'; me.pilot.mainPhase(me); settle(me); if (process.env.DBG) console.log(me.log.slice(L1).map(x => x.text).join("\n"));
  check('AI with a Clue, spare mana and nothing to cast: sacrifices it to draw', !named(me, 'Clue').length && me.you.hand.length === 1, { clue: named(me, 'Clue').length, hand: me.you.hand.length });
  // it draws a land, plays it (landfall: another Clue) and cracks that one too: two Clues sacrificed, two counters
  check('  …the drawn land played, the new Clue cracked too: Tireless Tracker has two +1/+1 counters', ctr(named(me, 'Tireless Tracker')[0]) === 2, named(me, 'Tireless Tracker')[0].counters);
}
{ // a red spell and only a Treasure for red: the AI casts it
  const { g, put } = pod([['Deadly Dispute', 'Ornithopter', 'Lightning Bolt'], ['Hill Giant']], { cmd: 'Hill Giant' }); const me = g[0];
  lands(me, put, 'Swamp', 2); put(me, 'Ornithopter'); castHand(me, 'Deadly Dispute');
  for (const o of me.bf) if (o.def.isLand) o.tapped = true; me.dirty();
  const bolt = me.you.library.find(x => x.def.name === 'Lightning Bolt') || me.you.hand.find(x => x.def.name === 'Lightning Bolt'); if (bolt.zone !== 'hand') me.move(bolt, 'hand');
  const L0 = me.log.length; me.phase = 'main1'; me.pilot.mainPhase(me); settle(me); if (process.env.DBG) console.log(me.log.slice(L0).map(x => x.text).join("\n"));
  check('AI: Lightning Bolt cast with the Treasure as its red mana', bolt.zone === 'graveyard' && !named(me, 'Treasure').length, { z: bolt.zone, tr: named(me, 'Treasure').length });
}

for (const life of [15, 40]) { // a Food: cashed in for life when the life is wanted (20 or less), kept otherwise
  // (the commander needs {R}{R}: the Goose's Food can pay one red (Game#sources since T23), never both, so it stays in the command zone)
  const { g, put } = pod([['Gilded Goose'], ['Hill Giant']], { cmd: 'Goldspan Dragon' }); const me = g[0];
  lands(me, put, 'Forest', 5); put(me, 'Gilded Goose'); settle(me);
  for (const o of me.bf) o.tapped = false; me.dirty();
  for (const c of me.you.hand.slice()) me.move(c, 'library');
  me.you.life = life; me.phase = 'main2'; me.pilot.mainPhase(me); settle(me);
  const used = me.you.life > life;
  check(`AI at ${life} life with a Food and spare mana: ${life <= 20 ? 'eats it (+3)' : 'keeps it'}`, used === (life <= 20) && (!used || me.you.life === life + 3), { life: me.you.life, food: named(me, 'Food').length });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
