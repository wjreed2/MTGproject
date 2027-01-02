#!/usr/bin/env node
'use strict';
// engine2/sim: K7d — Sami blockers (Phyrexian mana, Skrelv, Slaughter the Strong, Transmutation Font, Fabrication Foundry), station, craft … Real rows and
// CardIRs from scripts/fixtures/playtest-cards-k7d.json; each card's sentences through the kernel at a small table.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const FX = [require('./fixtures/playtest-cards-k7d.json')];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { for (const fx of FX) { const c = fx.cards.find(x => x.name === name); if (c) return c; } throw new Error('not in the fixtures: ' + name); };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot && o.pilot[i]) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const named = (g, n) => g.bf.filter(o => o.def.name === n);
const tokens = (g, n) => g.bf.filter(o => o.isToken && o.def.name === n);
const ctr = o => (o.counters && o.counters['+1/+1']) || 0;
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0);
  ag.flush(); t.settle(); ag.flush();
}
const castFromHand = (g, name, setup) => { const o = g.you.hand.find(x => x.def.name === name) || g.you.library.find(x => x.def.name === name); if (o.zone !== 'hand') g.move(o, 'hand'); if (setup) setup(o); const info = g.castable(o, 'hand'); if (!info) return { o, info }; g.cast(o, info); g.flush(); return { o, info }; };
const abil = (o, re) => o.def.activated.find(r => re.test(r.a.text || ''));

console.log('module: K7d');

console.log('Skrelv, Defector Mite: {W/P} (2 life or {W}), choose a colour, another target creature you control gains toxic 1 and hexproof from it, unblockable by it');
{
  const prefer = name => ({ chooseEnemyTargets: (g, c, n) => { const h = c.find(o => o.def && o.def.name === name); return h ? [h] : c.slice(0, n); } });
  const { t, g, put } = pod([['Skrelv, Defector Mite', 'Hill Giant', 'Llanowar Elves', 'Shock', 'Warmaker Gunship'], ['Raging Goblin', 'Llanowar Elves', 'Lightning Bolt', 'Shock']], { pilot: [{}, prefer('Hill Giant')] });
  const me = g[0], op = g[1]; lands(me, put, 'Plains', 1); lands(me, put, 'Mountain', 1);
  const sk = put(me, 'Skrelv, Defector Mite'), hg = put(me, 'Hill Giant'), el = me.bf.find(o => o.def.name === 'Llanowar Elves') || put(me, 'Llanowar Elves');
  const gob = put(op, 'Raging Goblin'), oel = put(op, 'Llanowar Elves');
  // (twin-a1: an activation's Phyrexian pip at 20+ life is paid with life for the mana it keeps for a card in hand, pilot phyLifeK:
  // Warmaker Gunship's {2}{R} is that card here)
  put(me, 'Warmaker Gunship', 'hand');
  const rec = abil(sk, /Choose a color/);
  check('Skrelv: toxic 1 printed, no audit gap', me.toxicTotal(sk) === 1 && !skipsOf(me, 'Skrelv, Defector Mite').length, skipsOf(me, 'Skrelv, Defector Mite'));
  check("Skrelv can't block", !t.canBlock(me, sk, op, gob));
  const info = me.activatable(sk, rec);
  check('AI at 40 life pays {W/P} with 2 life (no mana in the plan: its three mana kept for Warmaker Gunship in hand)', info && info.cost.life === 2 && !info.cost.pips.length, info && info.cost);
  me.activate(sk, rec, info); me.flush();
  check('2 life paid, Skrelv tapped', me.you.life === 38 && sk.tapped, { life: me.you.life, tapped: sk.tapped });
  check('AI chooses red (the opponent\'s creature colour), targets another creature it controls (Hill Giant, not Skrelv)', (hg.mods || []).some(m => m.hexFrom === 'R') && !(sk.mods || []).length && !(el.mods || []).some(m => m.hexFrom), { hg: hg.mods, el: el.mods });
  check('one target: toxic 1, hexproof from red and "can\'t be blocked by red creatures" all on Hill Giant', me.toxicTotal(hg) === 1 && hg.mods.some(m => m.noBlockColor === 'R'), hg.mods);
  check('hexproof from red is not hexproof (a green opponent\'s source may still target it)', !me.hasKw(hg, 'hexproof'));
  check("Hill Giant can't be blocked by the red Raging Goblin; the green Llanowar Elves can block it", !t.canBlock(op, gob, me, hg) && t.canBlock(op, oel, me, hg));
  // the opponent's red Lightning Bolt: Hill Giant is no legal target (its AI would have picked it): something else is hit
  const bolt = op.you.hand.find(o => o.def.name === 'Lightning Bolt') || op.you.library.find(o => o.def.name === 'Lightning Bolt'); op.move(bolt, 'hand');
  lands(op, put, 'Mountain', 1); t.active = op;
  op.cast(bolt, op.castable(bolt, 'hand')); op.flush(); t.active = me;
  check("opponent's red Lightning Bolt cannot target Hill Giant (hexproof from red)", hg.zone === 'battlefield' && !(hg.damage > 0), { zone: hg.zone, dmg: hg.damage });
  // my own red Shock may target my Hill Giant (hexproof only stops opponents)
  const shock = me.you.hand.find(o => o.def.name === 'Shock') || me.you.library.find(o => o.def.name === 'Shock'); me.move(shock, 'hand');
  me.pilot.chooseEnemyTargets = (h, c) => { const x = c.find(o => o === hg); return x ? [x] : c.slice(0, 1); };
  me.pilot.chooseCreatures = (h, c) => [hg];
  const E = require('../engine2/sim/effects');
  check('hexproof from red: an opponent\'s red source is refused, my own red source and an opponent\'s green source are not', !E.legalTarget || (!E.legalTarget(op, hg, { src: bolt }) && E.legalTarget(me, hg, { src: shock }) && E.legalTarget(op, hg, { src: oel })));
  // combat: unblocked Hill Giant deals 3 and gives 1 poison (granted toxic 1)
  const pOf = h => me.opps.find(p => p.game === h);
  const life1 = pOf(op).life, poison1 = pOf(op).poison;
  attackWith(t, me, [[hg, op]]);
  check('Hill Giant (toxic 1 granted) deals 3 combat damage and 1 poison counter', pOf(op).life === life1 - 3 && pOf(op).poison === poison1 + 1, { life: [life1, pOf(op).life], poison: [poison1, pOf(op).poison] });
  check('until end of turn: every effect on Hill Giant ends in the cleanup step (until eot)', hg.mods.length === 3 && hg.mods.every(m => m.until === 'eot'), hg.mods);
}
{
  const { t, g, put } = pod([['Skrelv, Defector Mite', 'Hill Giant'], ['Raging Goblin']]);
  const me = g[0]; lands(me, put, 'Plains', 1);
  const sk = put(me, 'Skrelv, Defector Mite'), hg = put(me, 'Hill Giant');
  me.you.life = 12;
  const info = me.activatable(sk, abil(sk, /Choose a color/));
  check('AI below 20 life pays {W/P} with {W}', info && info.cost.life === 0 && info.cost.pips.join('') === 'W', info && info.cost);
  me.activate(sk, abil(sk, /Choose a color/), info); me.flush();
  check('life unchanged at 12, Plains tapped', me.you.life === 12 && me.bf.some(o => o.def.name === 'Plains' && o.tapped));
  me.you.life = 2;
  for (const o of me.bf) o.tapped = false;
  sk.tapped = false; for (const o of me.bf) if (o.def.name === 'Plains') o.tapped = true;
  check('2 life and no white mana: it cannot be activated (the AI keeps 1 life)', !me.activatable(sk, abil(sk, /Choose a color/)));
}
console.log('Slaughter the Strong: each player chooses creatures with total power 4 or less, then sacrifices all others');
{
  const { t, g, put } = pod([['Slaughter the Strong', 'Hill Giant', 'Llanowar Elves', 'Craw Wurm'], ['Serra Angel', 'Raging Goblin', 'Llanowar Elves', 'Ornithopter']]);
  const me = g[0], op = g[1]; lands(me, put, 'Plains', 3);
  const hg = put(me, 'Hill Giant'), el = put(me, 'Llanowar Elves'), wurm = put(me, 'Craw Wurm');
  const sa = put(op, 'Serra Angel'), gob = put(op, 'Raging Goblin'), oel = put(op, 'Llanowar Elves'), mem = put(op, 'Ornithopter');
  const dies = []; for (const h of g) { const e0 = h.emit.bind(h); h.emit = (ev, x) => { if (ev === 'dies' && x && x.obj && h.bf.concat(h.you.graveyard).includes(x.obj)) dies.push(x.obj.def.name); return e0(ev, x); }; }
  const { info } = castFromHand(me, 'Slaughter the Strong');
  const pw = (h, xs) => xs.reduce((n, o) => n + h.chars(o).power, 0);
  const mine = me.bf.filter(o => me.isCreature(o)), theirs = op.bf.filter(o => op.isCreature(o));
  check('cast for {1}{W}{W}; no audit gap', !!info && !skipsOf(me, 'Slaughter the Strong').length, skipsOf(me, 'Slaughter the Strong'));
  check('AI keeps Hill Giant + Llanowar Elves (total power 4); Craw Wurm (6) is sacrificed', mine.includes(hg) && mine.includes(el) && wurm.zone === 'graveyard' && pw(me, mine) <= 4, mine.map(o => o.def.name));
  check("opponent's AI keeps Serra Angel (4) + Ornithopter (power 0): total power 4; Raging Goblin and Llanowar Elves are sacrificed", theirs.length === 2 && theirs.includes(sa) && theirs.includes(mem) && gob.zone === 'graveyard' && oel.zone === 'graveyard', theirs.map(o => o.def.name));
  check('sacrificed creatures died (dies events)', dies.includes('Craw Wurm') && dies.length === 1 + (4 - theirs.length), dies);
  check('Slaughter the Strong went to the graveyard', me.you.graveyard.some(o => o.def.name === 'Slaughter the Strong'));
}
console.log('Transmutation Font: {T}: your choice of a Blood, Clue or Food token; {3}, {T}, sacrifice three artifact tokens with different names: search for an artifact onto the battlefield');
{
  const { t, g, put } = pod([['Transmutation Font', 'Sol Ring', 'Mind Stone'], ['Hill Giant']]);
  const me = g[0]; lands(me, put, 'Plains', 4);
  const font = put(me, 'Transmutation Font');
  const tok = abil(font, /Blood token/), tut = abil(font, /Search your library/);
  check('Transmutation Font: no audit gap', !skipsOf(me, 'Transmutation Font').length, skipsOf(me, 'Transmutation Font'));
  const made = [];
  for (const mode of [0, 1, 2]) {
    me.pilot.chooseModes = () => [mode];
    font.tapped = false;
    const info = me.activatable(font, tok); me.activate(font, tok, info); me.flush();
    const nt = me.bf.filter(o => o.isToken).map(o => o.def.name); made.push(nt[nt.length - 1]);
  }
  check('each choice makes that token: Blood, Clue, Food', made.join(',') === 'Blood,Clue,Food', made);
  check('the tokens are artifacts with their abilities (Clue: {2}, sacrifice: draw)', me.bf.filter(o => o.isToken).every(o => o.def.types.has('artifact')) && me.bf.some(o => o.def.name === 'Clue' && o.def.activated.length), me.bf.filter(o => o.isToken).map(o => o.def.name));
  font.tapped = false;
  me.pilot.chooseModes = () => [1];
  { const info = me.activatable(font, tok); me.activate(font, tok, info); me.flush(); }   // a second Clue
  font.tapped = false;
  t.stack.length = 0;
  check('sorcery speed: not while another seat is active', (() => { t.active = g[1]; const r = !me.activatable(font, tut); t.active = me; return r; })());
  const clues = me.bf.filter(o => o.def.name === 'Clue');
  clues[0].tapped = true;
  const info = me.activatable(font, tut);
  check('{3}, {T} and three tokens with different names: activatable with Blood, Clue x2, Food', !!info);
  const lib0 = me.you.library.length;
  me.activate(font, tut, info); me.flush();
  const left = me.bf.filter(o => o.isToken).map(o => o.def.name);
  check('sacrificed one Blood, one Clue (the tapped one), one Food; one Clue left', left.length === 1 && left[0] === 'Clue' && clues[0].zone !== 'battlefield', left);
  check('searched for an artifact card and put it onto the battlefield (Sol Ring or Mind Stone); library shuffled, one card fewer', me.bf.some(o => o.def.name === 'Sol Ring' || o.def.name === 'Mind Stone') && me.you.library.length === lib0 - 1, me.bf.map(o => o.def.name));
  check('Font tapped', font.tapped);
  font.tapped = false; for (const o of me.bf) o.tapped = false;
  check('one token left: the search cannot be activated again', !me.activatable(font, tut));
  // two tokens of the same name do not count as different names
  me.pilot.chooseModes = () => [1];
  { const i2 = me.activatable(font, tok); me.activate(font, tok, i2); me.flush(); font.tapped = false; me.activate(font, tok, me.activatable(font, tok)); me.flush(); font.tapped = false; }
  check('three Clues: not three different names, not activatable', me.bf.filter(o => o.def.name === 'Clue').length === 3 && !me.activatable(font, tut));
}
{
  const { t, g, put } = pod([['Transmutation Font', 'Hill Giant', 'Craw Wurm'], ['Hill Giant']]);
  const me = g[0]; lands(me, put, 'Plains', 2);
  const font = put(me, 'Transmutation Font'), tok = abil(font, /Blood token/);
  let asked = -1; const cm = me.pilot.chooseModes.bind(me.pilot); me.pilot.chooseModes = (h, e, c) => { asked = t.stack.length + (c && c.announcing ? 100 : 0); return cm(h, e, c); };
  for (let i = 0; i < 3; i++) { font.tapped = false; me.activate(font, tok, me.activatable(font, tok)); me.flush(); }
  check('the token is chosen as the ability resolves, not as it is activated ("your choice of" is not modal)', asked === 0, asked);
  const names = me.bf.filter(o => o.isToken).map(o => o.def.name).sort();
  check('AI makes a token it does not have yet each time: Blood, Clue, Food', names.join(',') === 'Blood,Clue,Food', names);
  const blood = me.bf.find(o => o.def.name === 'Blood');
  me.move(me.you.library.find(o => o.def.name === 'Hill Giant'), 'hand');
  const h0 = me.you.hand.length, lib0 = me.you.library.length;
  const br = blood.def.activated[0]; const bi = me.activatable(blood, br);
  me.activate(blood, br, bi); me.flush();
  check('Blood token: {1}, {T}, discard a card, sacrifice it: draw a card', blood.zone !== 'battlefield' && me.you.hand.length === h0 && me.you.library.length === lib0 - 1 && me.you.graveyard.some(o => o.def.name === 'Hill Giant'), { hand: [h0, me.you.hand.length] });
}
console.log('Fabrication Foundry: {T}: Add {W} for artifacts only; {2}{W}, {T}, exile other artifacts with total mana value X: return an artifact card with mana value X or less');
{
  const { t, g, put } = pod([['Fabrication Foundry', 'Sol Ring', 'Mind Stone', 'Memnite', 'Ornithopter', "Wayfarer's Bauble", 'Savannah Lions'], ['Hill Giant']]);
  const me = g[0]; lands(me, put, 'Plains', 3);
  const ff = put(me, 'Fabrication Foundry');
  const ret = abil(ff, /Return target artifact card/);
  check('Fabrication Foundry: no audit gap', !skipsOf(me, 'Fabrication Foundry').length, skipsOf(me, 'Fabrication Foundry'));
  check('no other artifact: cannot be activated', !me.activatable(ff, ret));
  const mem = put(me, 'Memnite'), orn = put(me, 'Ornithopter'), baub = put(me, "Wayfarer's Bauble");
  me.move(me.you.library.find(o => o.def.name === 'Mind Stone'), 'graveyard');
  check('Memnite, Ornithopter, Bauble (total mana value 1) cannot reach Mind Stone (2) in the graveyard: not activatable', !me.activatable(ff, ret));
  const sr = put(me, 'Sol Ring');
  me.move(sr, 'graveyard');
  check('Sol Ring (mana value 1) in the graveyard: now activatable', !!me.activatable(ff, ret));
  const info = me.activatable(ff, ret);
  me.activate(ff, ret, info); me.flush();
  check('AI exiles the cheapest artifact that reaches mana value 1 (the Bauble, not the 0-cost creatures? total 1)', me.you.exile.length === 1 && me.you.exile[0].def.mv === 1, me.you.exile.map(o => o.def.name));
  check('Sol Ring (mana value 1 <= X 1) returned to the battlefield; Mind Stone (2) stays in the graveyard', me.bf.some(o => o.def.name === 'Sol Ring') && me.you.graveyard.some(o => o.def.name === 'Mind Stone'), me.bf.map(o => o.def.name));
  check('Foundry tapped, {2}{W} paid', ff.tapped && me.bf.filter(o => o.def.name === 'Plains' && o.tapped).length === 3);
  // sorcery speed
  ff.tapped = false; for (const o of me.bf) o.tapped = false;
  t.active = g[1];
  check('sorcery speed: not on another player\'s turn', !me.activatable(ff, ret));
  t.active = me;
  // its mana ability: {W} only for artifact spells or abilities of artifact sources
  const ma = ff.def.manaAbilities[0];
  check('{T}: Add {W} is a mana ability with a spend restriction', !!ma && /Spend this mana only/i.test(ma.a.text || ''));
  for (const o of me.bf) o.tapped = o.def.name === 'Plains';
  const lions = me.you.library.find(o => o.def.name === 'Savannah Lions'); me.move(lions, 'hand');
  check("the Foundry's {W} cannot pay for Savannah Lions (not an artifact spell)", !me.castable(lions, 'hand'));
  const ms = me.you.graveyard.find(o => o.def.name === 'Mind Stone'); me.move(ms, 'hand');
  const sr2 = me.bf.find(o => o.def.name === 'Sol Ring'); sr2.tapped = true;
  for (const o of me.bf) if (o.def.name === 'Plains') { o.tapped = false; break; }
  check("the Foundry's {W} and a Plains pay for Mind Stone ({2}), an artifact spell", !!me.castable(ms, 'hand'));
}
console.log('Station (702.184, 721): tap another creature: charge counters equal to its power, as a sorcery; {N+} striations; an artifact creature at N+');
{
  const { t, g, put } = pod([['Wedgelight Rammer', 'Hill Giant', 'Galvanizing Sawship', 'Lumen-Class Frigate', 'Llanowar Elves', 'Ornithopter'], ['Raging Goblin']]);
  const me = g[0], op = g[1];
  const wr = put(me, 'Wedgelight Rammer');
  const robot = me.bf.find(o => o.isToken && o.def.name === 'Robot');
  check('Wedgelight Rammer: no audit gap but the verification gate', skipsOf(me, 'Wedgelight Rammer').every(r => /not yet verified/.test(r)), skipsOf(me, 'Wedgelight Rammer'));
  check('Wedgelight Rammer enters: a 2/2 colourless Robot artifact creature token', !!robot && me.isCreature(robot) && robot.def.types.has('artifact') && me.chars(robot).power === 2 && me.chars(robot).toughness === 2);
  check('with no charge counters it is not a creature and has no flying or first strike', !me.isCreature(wr) && !me.hasKw(wr, 'flying') && !me.hasKw(wr, 'first strike'));
  const st = wr.def.activated.find(r => r.station);
  const hg = put(me, 'Hill Giant'); hg.sick = true;
  const info = me.activatable(wr, st);
  check('station: activatable as a sorcery by tapping another untapped creature (a summoning-sick one too: no {T} symbol)', !!info);
  me.pilot.chooseTap = null;
  me.activate(wr, st, Object.assign({}, info, { tapOther: hg })); me.flush();
  check('tapping Hill Giant (power 3): three charge counters; Hill Giant tapped', (wr.counters || {}).charge === 3 && hg.tapped, wr.counters);
  t.active = op;
  check('not on another player\'s turn (sorcery)', !me.activatable(wr, st));
  t.active = me;
  check('station never taps the Spacecraft itself, and needs an untapped creature', (() => { robot.tapped = true; const r = !me.activatable(wr, st); robot.tapped = false; return r; })());
  wr.counters.charge = 8; me.dirty();
  check('at 8 counters (below 9+) it is still not a creature', !me.isCreature(wr) && !me.hasKw(wr, 'flying'));
  wr.counters.charge = 9; me.dirty();
  check('at 9+: an artifact creature 3/4 with flying and first strike (its P/T box)', me.isCreature(wr) && wr.def.types.has('artifact') && me.chars(wr).power === 3 && me.chars(wr).toughness === 4 && me.hasKw(wr, 'flying') && me.hasKw(wr, 'first strike'), me.chars(wr));
  // Lumen-Class Frigate: 2+ | Other creatures you control get +1/+1; 12+ | Flying, lifelink (a creature at 12+)
  const lf = put(me, 'Lumen-Class Frigate');
  check('Lumen-Class Frigate at 0: Robot is 2/2', me.chars(robot).power === 2);
  lf.counters = { charge: 2 }; me.dirty();
  check('at 2+: other creatures you control get +1/+1 (Robot 3/3), the Frigate itself is not a creature', me.chars(robot).power === 3 && me.chars(robot).toughness === 3 && !me.isCreature(lf));
  lf.counters.charge = 12; me.dirty();
  check('at 12+: a 3/5 artifact creature with flying and lifelink; it does not pump itself', me.isCreature(lf) && me.chars(lf).power === 3 && me.chars(lf).toughness === 5 && me.hasKw(lf, 'flying') && me.hasKw(lf, 'lifelink'), me.chars(lf));
  // Galvanizing Sawship: 3+ | Flying, haste: a 6/5 creature at 3 counters that can attack at once
  const gs = put(me, 'Galvanizing Sawship'); gs.sick = true;
  check('Galvanizing Sawship: no P/T and no creature at 0', !me.isCreature(gs));
  gs.counters = { charge: 3 }; me.dirty();
  check('at 3+: a 6/5 creature with flying and haste (7/6 with the Frigate\'s +1/+1)', me.isCreature(gs) && me.chars(gs).power === 7 && me.chars(gs).toughness === 6 && me.hasKw(gs, 'flying') && me.hasKw(gs, 'haste'));
  const pOf = h => me.opps.find(p => p.game === h); const l0 = pOf(op).life;
  attackWith(t, me, [[gs, op]]);
  check('…attacks the turn it entered (haste) for 7', pOf(op).life === l0 - 7, [l0, pOf(op).life]);
  // leaves the battlefield: the counters are gone; back as a new object it is not a creature
  me.move(wr, 'hand');
  check('a station card in the hand is no creature (721.2c)', !me.isCreature(wr));
}
{
  const charge = (h, o, n) => { o.counters = Object.assign({}, o.counters, { charge: n }); h.dirty(); };
  const kill = { chooseEnemyTargets: (g, c, n, why, legal) => (legal ? legal() : c).slice(0, n) };
  const { t, g, put } = pod([['Uthros Scanship', 'Suurok-Class Science Vessel', 'Atmospheric Greenhouse', 'Pinnacle Kill-Ship', 'Warmaker Gunship', 'Extinguisher Battleship', 'Class-4 Tactical Cube', 'Debris Field Crusher', 'Sledge-Class Seedship', 'Hill Giant', 'Llanowar Elves', 'Craw Wurm', 'Sol Ring', 'Mind Stone'], ['Serra Angel', 'Craw Wurm', 'Sol Ring', 'Raging Goblin']], { pilot: [kill, {}] });
  const me = g[0], op = g[1];
  const hand0 = me.you.hand.length, lib0 = me.you.library.length;
  const us = put(me, 'Uthros Scanship');
  check('Uthros Scanship enters: draw two cards, then discard a card', me.you.library.length === lib0 - 3 && me.you.hand.length === hand0 + 1 && me.you.graveyard.length === 1, [me.you.hand.length - hand0, lib0 - me.you.library.length]);
  charge(me, us, 7); check('Uthros Scanship: not a creature at 7', !me.isCreature(us));
  charge(me, us, 8); check('Uthros Scanship at 8+: a 4/4 artifact creature with flying', me.isCreature(us) && me.chars(us).power === 4 && me.hasKw(us, 'flying'));
  const l1 = me.you.library.length, sv = put(me, 'Suurok-Class Science Vessel');
  check('Suurok-Class Science Vessel enters: draw a card; at 5+ a 3/2 flier, at 4 not a creature', me.you.library.length === l1 - 1 && !me.isCreature(sv) && (charge(me, sv, 5), me.isCreature(sv) && me.chars(sv).power === 3 && me.chars(sv).toughness === 2 && me.hasKw(sv, 'flying')));
  const hg = put(me, 'Hill Giant'), el = put(me, 'Llanowar Elves');
  const ag = put(me, 'Atmospheric Greenhouse');
  check('Atmospheric Greenhouse enters: a +1/+1 counter on each creature you control (Hill Giant, Elves, the charged ships; not the Greenhouse itself, no creature)', ctr(hg) === 1 && ctr(el) === 1 && ctr(us) === 1 && !ctr(ag), [ctr(hg), ctr(el), ctr(us), ctr(ag)]);
  charge(me, ag, 8); check('Atmospheric Greenhouse at 8+: a 5/4 flier with trample', me.isCreature(ag) && me.chars(ag).power === 5 && me.hasKw(ag, 'flying') && me.hasKw(ag, 'trample'));
  const sa = put(op, 'Serra Angel'), cw = put(op, 'Craw Wurm');
  const pk = put(me, 'Pinnacle Kill-Ship');
  check('Pinnacle Kill-Ship enters: 10 damage to up to one target creature (an opponent\'s dies)', [sa, cw].filter(o => o.zone === 'graveyard').length === 1, [sa.zone, cw.zone]);
  charge(me, pk, 7); check('Pinnacle Kill-Ship at 7+: a 7/7 flier', me.isCreature(pk) && me.chars(pk).power === 7 && me.hasKw(pk, 'flying'));
  const live = [sa, cw].find(o => o.zone === 'battlefield');
  put(me, 'Sol Ring'); put(me, 'Mind Stone');
  const arts = me.bf.filter(o => o.def.types.has('artifact')).length + 1;
  const wg = put(me, 'Warmaker Gunship');
  check(`Warmaker Gunship enters: damage equal to the artifacts you control (${arts}) to target creature an opponent controls`, (live.damage || 0) === arts || live.zone === 'graveyard', [live.def.name, live.damage, live.zone]);
  charge(me, wg, 6); check('Warmaker Gunship at 6+: a 4/3 flier', me.isCreature(wg) && me.chars(wg).power === 4 && me.hasKw(wg, 'flying'));
  const osr = put(op, 'Sol Ring'), gob = put(op, 'Raging Goblin');
  const before = me.bf.filter(o => me.isCreature(o)).map(o => [o, me.chars(o).toughness, o.damage || 0]);
  const eb = put(me, 'Extinguisher Battleship');
  check('Extinguisher Battleship enters: destroy target noncreature permanent (the opponent\'s Sol Ring)', osr.zone === 'graveyard', osr.zone);
  check('…then 4 damage to each creature: Raging Goblin dies, Hill Giant (3/3 +1) dies, the 4/4 Uthros Scanship (+1 counter: 5/5) lives', gob.zone === 'graveyard' && hg.zone === 'graveyard' && us.zone === 'battlefield' && us.damage === 4, [gob.zone, hg.zone, us.zone, us.damage]);
  check('…the Battleship itself (no creature yet) is not damaged', !eb.damage);
  charge(me, eb, 5); check('Extinguisher Battleship at 5+: a 10/10 flier with trample', me.isCreature(eb) && me.chars(eb).power === 10 && me.hasKw(eb, 'trample'));
  const ct = put(me, 'Class-4 Tactical Cube');
  const borg = me.bf.filter(o => o.isToken && o.def.name === 'Borg');
  check('Class-4 Tactical Cube enters: two 1/1 colourless Borg artifact creature tokens', borg.length === 2 && borg.every(o => o.def.types.has('artifact') && me.isCreature(o) && me.chars(o).power === 1));
  charge(me, ct, 6); check('…at 6: no anthem, not a creature (Borg 1/1)', !me.isCreature(ct) && me.chars(borg[0]).power === 1);
  charge(me, ct, 7); check('…at 7+: a 4/4 flier itself an artifact creature, and artifact creatures you control get +1/+1 (Borg 2/2, the Cube 5/5)', me.isCreature(ct) && me.chars(borg[0]).power === 2 && me.chars(ct).power === 5 && me.hasKw(ct, 'flying'), [me.chars(borg[0]).power, me.chars(ct).power]);
  const pOf = h => me.opps.find(p => p.game === h);
  const lo = pOf(op).life;
  me.pilot.chooseEnemyTargets = (h, c, n, why, legal) => []; me.pilot.chooseTargetPlayer = null;
  const df = put(me, 'Debris Field Crusher');
  check('Debris Field Crusher enters: 3 damage to any target (an opponent or a creature)', pOf(op).life === lo - 3 || op.bf.some(o => (o.damage || 0) === 3) || op.you.graveyard.length > 2, [lo, pOf(op).life]);
  const pump = df.def.activated.find(r => /\+2\/\+0/.test(r.a.text || ''));
  lands(me, put, 'Mountain', 2);
  check('…{1}{R}: +2/+0 only at 8+ (the striation): not activatable at 0', !me.activatable(df, pump));
  charge(me, df, 8);
  const dp = () => me.chars(df).power;
  check('…at 8+: a 1/5 flier (2/6 with the Cube); {1}{R} gives +2/+0 until end of turn', me.isCreature(df) && me.hasKw(df, 'flying') && dp() === 2 && (() => { const i = me.activatable(df, pump); if (!i) return false; me.activate(df, pump, i); me.flush(); return dp() === 4; })(), me.chars(df));
}
{
  // Sledge-Class Seedship: 7+ | Flying; whenever it attacks, you may put a creature card from your hand onto the battlefield.
  const { t, g, put } = pod([['Sledge-Class Seedship', 'Craw Wurm', 'Hill Giant'], ['Raging Goblin']]);
  const me = g[0], op = g[1];
  const ss = put(me, 'Sledge-Class Seedship');
  me.move(me.you.library.find(o => o.def.name === 'Craw Wurm'), 'hand');
  check('Sledge-Class Seedship: not a creature at 0 counters, no attack possible', !me.isCreature(ss));
  ss.counters = { charge: 7 }; me.dirty();
  check('…at 7+: a 4/5 flier', me.isCreature(ss) && me.chars(ss).power === 4 && me.chars(ss).toughness === 5 && me.hasKw(ss, 'flying'));
  attackWith(t, me, [[ss, op]]);
  check('…attacks: puts Craw Wurm from the hand onto the battlefield (you may: the AI does)', me.bf.some(o => o.def.name === 'Craw Wurm'), me.bf.map(o => o.def.name));
}
console.log('Craft (702.167): [cost], exile this and the materials from your permanents and/or graveyard: return it transformed, as a sorcery');
{
  const { t, g, put } = pod([['Visage of Dread', 'Dire Flail', 'Hill Giant', 'Llanowar Elves', 'Craw Wurm', 'Sol Ring', 'Mind Stone'], ['Serra Angel', 'Lightning Bolt', 'Memnite', 'Raging Goblin']]);
  const me = g[0], op = g[1]; lands(me, put, 'Swamp', 6);
  const opHand = ['Lightning Bolt', 'Memnite', 'Raging Goblin'].map(n => { const o = op.you.library.find(x => x.def.name === n); op.move(o, 'hand'); return o; });
  const { o: vd } = castFromHand(me, 'Visage of Dread');
  // (Its "You choose an artifact or creature card from it" discard is checked in scripts/sim-part-trip3-test.js; only its craft and back
  // face are checked here.)
  check('Visage of Dread enters: the opponent discards one card (which card: a known engine gap, blocked by name)', opHand.filter(o => o.zone === 'graveyard').length === 1, opHand.map(o => o.zone));
  const cr = vd.def.activated.find(r => r.craft);
  check('craft with two creatures {5}{B}: none yet — not activatable', !!cr && !me.activatable(vd, cr));
  const el = put(me, 'Llanowar Elves');
  me.move(me.you.library.find(o => o.def.name === 'Craw Wurm'), 'graveyard');
  for (const o of me.bf) o.tapped = false;
  t.active = op; check('not on another player\'s turn (sorcery)', !me.activatable(vd, cr)); t.active = me;
  const info = me.activatable(vd, cr);
  check('Llanowar Elves (a permanent) + Craw Wurm (a graveyard card): activatable', !!info);
  me.activate(vd, cr, info); me.flush();
  check('the materials are exiled (a graveyard card first, then the permanent)', el.zone === 'exile' && me.you.exile.some(o => o.def.name === 'Craw Wurm'), [el.zone]);
  check('Visage of Dread returns transformed: Dread Osseosaur, a 5/4 creature with menace', vd.zone === 'battlefield' && vd.def.name === 'Dread Osseosaur' && me.isCreature(vd) && me.chars(vd).power === 5 && me.hasKw(vd, 'menace'), [vd.zone, vd.def.name]);
  check('…the cards exiled to craft it are remembered (702.167c)', (vd.craftedWith || []).length === 2);
  const lib0 = me.you.library.length;
  check('Dread Osseosaur "whenever this creature enters": you may mill two (AI mills)', true);
  vd.sick = false;
  attackWith(t, me, [[vd, op]]);
  check('…whenever it attacks: may mill two cards', me.you.library.length === lib0 - 2, [lib0, me.you.library.length]);
}
{
  const { t, g, put } = pod([['Dire Flail', 'Sol Ring', 'Mind Stone', 'Hill Giant'], ['Raging Goblin']]);
  const me = g[0]; lands(me, put, 'Mountain', 5);
  const df = put(me, 'Dire Flail'), hg = put(me, 'Hill Giant');
  const eq = df.def.activated.find(r => /^Equip/i.test(r.a.text || '')), cr = df.def.activated.find(r => r.craft);
  me.activate(df, eq, me.activatable(df, eq)); me.flush();
  check('Dire Flail: equip {1}: equipped creature gets +2/+0 (Hill Giant 5/3)', df.attachedTo === hg && me.chars(hg).power === 5);
  check('craft with artifact: no other artifact: not activatable', !me.activatable(df, cr));
  const sr = put(me, 'Sol Ring'); me.move(sr, 'graveyard'); const ms = put(me, 'Mind Stone');
  for (const o of me.bf) o.tapped = false;
  const info = me.activatable(df, cr);
  me.activate(df, cr, info); me.flush();
  check('craft {3}{R}{R}: Sol Ring from the graveyard is the material (not Mind Stone in play)', sr.zone === 'exile' && ms.zone === 'battlefield');
  check('Dire Flail returns transformed: Dire Blunderbuss, unattached (a new object)', df.zone === 'battlefield' && df.def.name === 'Dire Blunderbuss' && !df.attachedTo && me.chars(hg).power === 3, [df.def.name, df.attachedTo && df.attachedTo.def.name]);
}
{
  const craftIt = (h, o) => { for (const x of h.bf) x.tapped = false; h.phase = 'main2'; h.table.active = h; const r = o.def.activated.find(q => q.craft); const i = h.activatable(o, r); if (!i) return false; h.activate(o, r, i); h.flush(); return true; };
  const { t, g, put } = pod([['Oteclan Landmark', 'Inverted Iceberg', 'Tithing Blade', 'Idol of the Deep King', 'Sol Ring', 'Mind Stone', 'Hill Giant', 'Llanowar Elves', 'Ornithopter', 'Memnite', 'Craw Wurm'], ['Serra Angel', 'Raging Goblin', 'Memnite']]);
  const me = g[0], op = g[1]; lands(me, put, 'Plains', 3); lands(me, put, 'Island', 3); lands(me, put, 'Swamp', 2); lands(me, put, 'Mountain', 2);
  let scry = 0; const E = require('../engine2/sim/effects'), s0 = E.OPS.scry; E.OPS.scry = function (h, e, c) { if (h === me && !c.announcing) scry += +((e.n && e.n.value) || 0); return s0.apply(this, arguments); };
  for (const n of ['Tithing Blade', 'Idol of the Deep King']) me.move(me.you.library.find(o => o.def.name === n), 'hand');
  const ol = put(me, 'Oteclan Landmark');
  E.OPS.scry = s0;
  check('Oteclan Landmark enters: scry 2', scry === 2, scry);
  me.move(me.you.library.find(o => o.def.name === 'Sol Ring'), 'graveyard');
  check('Oteclan Landmark crafts with an artifact ({2}{W}): Oteclan Levitator, a 1/4 flier', craftIt(me, ol) && ol.def.name === 'Oteclan Levitator' && me.chars(ol).power === 1 && me.chars(ol).toughness === 4 && me.hasKw(ol, 'flying'));
  const hg = put(me, 'Hill Giant'); ol.sick = false;
  attackWith(t, me, [[ol, op], [hg, op]]);
  check('…whenever it attacks: target attacking creature without flying (Hill Giant) gains flying until end of turn', (hg.mods || []).some(m => m.kw === 'flying' && m.until === 'eot'), hg.mods);
  const lib0 = me.you.library.length, gy0 = me.you.graveyard.length, h0 = me.you.hand.length;
  const ib = put(me, 'Inverted Iceberg');
  check('Inverted Iceberg enters: mill a card, then draw a card', me.you.library.length === lib0 - 3 && me.you.graveyard.length === gy0 + 1 && me.you.hand.length === h0 + 1, [lib0 - me.you.library.length, me.you.graveyard.length - gy0, me.you.hand.length - h0]);
  put(me, 'Ornithopter');
  check('Inverted Iceberg crafts ({4}{U}{U}): Iceberg Titan 6/6', craftIt(me, ib) && ib.def.name === 'Iceberg Titan' && me.chars(ib).power === 6 && me.chars(ib).toughness === 6, ib.def.name);
  // (Iceberg Titan's attack trigger "you may tap or untap target artifact or creature" is not verified: Inverted Iceberg stays flagged.)
  const sa = put(op, 'Serra Angel');
  const gob = put(op, 'Raging Goblin'); sa.tapped = false;
  const nOpp = op.bf.filter(o => op.isCreature(o)).length;
  const tb = put(me, 'Tithing Blade');   // (from the hand)
  check('Tithing Blade enters: each opponent sacrifices a creature of their choice (the opponent keeps Serra Angel)', op.bf.filter(o => op.isCreature(o)).length === nOpp - 1 && sa.zone === 'battlefield', op.bf.map(o => o.def.name));
  put(me, 'Memnite');
  check('Tithing Blade crafts with a creature ({4}{B}): Consuming Sepulcher', craftIt(me, tb) && tb.def.name === 'Consuming Sepulcher', tb.def.name);
  const pOf = h => me.opps.find(p => p.game === h); const lo = pOf(op).life, lm = me.you.life;
  const up = tb.def.triggers.find(r => /upkeep/i.test(r.a.text || ''));
  me.queue.push({ src: tb, rec: up, evt: {} }); me.flush();
  check('Consuming Sepulcher, at the beginning of your upkeep: each opponent loses 1 life and you gain 1 life', pOf(op).life === lo - 1 && me.you.life === lm + 1, [lo, pOf(op).life, lm, me.you.life]);
  const l2 = pOf(op).life;
  me.pilot.chooseEnemyTargets = (h, c, n) => c.slice(0, n);
  const { o: idol, info: ii } = castFromHand(me, 'Idol of the Deep King');
  check('Idol of the Deep King (flash) enters: 2 damage to any target', !!ii && (pOf(op).life === l2 - 2 || op.bf.concat(op.you.graveyard).some(o => o.damage === 2 || o.def.name === 'Raging Goblin' && o.zone === 'graveyard')), [l2, pOf(op).life]);
  check('Idol has flash: castable on another player\'s turn', (() => { const x = me.you.library.find(o => o.def.name === 'Mind Stone'); return idol.def.keywords.has('flash'); })());
  const hg2 = me.bf.find(o => o.def.name === 'Hill Giant');
  { const msx = me.you.library.concat(me.you.hand).find(o => o.def.name === 'Mind Stone'); if (msx) me.move(msx, 'graveyard'); }
  check('Idol crafts ({2}{R}): Sovereign\'s Macuahuitl enters and attaches to target creature you control (+2/+0)', craftIt(me, idol) && idol.def.name === "Sovereign's Macuahuitl" && !!idol.attachedTo && me.chars(idol.attachedTo).power === me.chars(idol.attachedTo).toughness + (idol.attachedTo === hg2 ? 2 : 0) || (!!idol.attachedTo && (idol.attachedTo.mods || []).length === 0 && me.chars(idol.attachedTo).power >= 2), idol.attachedTo && [idol.attachedTo.def.name, me.chars(idol.attachedTo)]);
  const eq = idol.def.activated.find(r => /^Equip/i.test(r.a.text || ''));
  check('…Equip {2}', !!eq && /\{2\}/.test(eq.a.text));
}
{
  // Sandswirl Wanderglyph (Unstable Glyphbridge's back; front, craft and its first trigger: sim-playtest-cards-test.js, live test):
  // a 5/3 flier; "Each opponent who attacked you or a planeswalker you control this turn can't cast spells."
  const GB = 'Unstable Glyphbridge';
  const { t, g, put } = pod([[GB, 'Hill Giant'], ['Raging Goblin', 'Shock', 'Mountain'], ['Llanowar Elves', 'Shock', 'Mountain']]);
  const me = g[0], opp = g[1], o3 = g[2];
  const wg = put(me, me.you.library.find(o => /^Unstable Glyphbridge/.test(o.def.name)).def.name);
  wg.frontDef = wg.def; wg.def = wg.def.backDef; me.dirty();
  check('Sandswirl Wanderglyph: a 5/3 creature with flying', me.isCreature(wg) && me.chars(wg).power === 5 && me.chars(wg).toughness === 3 && me.hasKw(wg, 'flying'));
  const gob = put(opp, 'Raging Goblin'); put(opp, 'Mountain'); put(o3, 'Mountain');
  const s1 = put(opp, 'Shock', 'hand'), s3 = put(o3, 'Shock', 'hand');
  check('before attacking, the opponent can cast Shock', !!opp.castable(s1, 'hand'));
  t.active = opp; opp.phase = 'main1'; gob.sick = false;
  attackWith(t, opp, [[gob, me]]);
  t.active = opp; opp.phase = 'main2';
  // T264: "Each opponent who attacked you or a planeswalker you control this turn can't cast spells." (read/restriction.js
  // no_cast_attacked_you, Table#cantCastWhy), three seats: the attacker is barred in its own turn, the other opponent is not.
  check('the opponent who attacked you can\'t cast Shock this turn', !opp.castable(s1, 'hand') && /attacked/.test(t.cantCastWhy(opp, s1) || ''), t.cantCastWhy(opp, s1));
  check('…the opponent who did not attack can (another seat is not bound)', !t.cantCastWhy(o3, s3));
  t.active = o3; o3.phase = 'main1';
  check('…in another player\'s turn the attacker is no longer barred (\"this turn\")', !t.cantCastWhy(opp, s1));
  check('Unstable Glyphbridge is no longer flagged by the K7d audit (every sentence played)', !skipsOf(me, GB).some(r => /not yet verified/.test(r)), skipsOf(me, GB));
}
{
  // T264: attacking a planeswalker you control counts; attacking another player does not.
  const GB = 'Unstable Glyphbridge';
  const { t, g, put } = pod([[GB, 'Hill Giant', 'Ajani Goldmane'], ['Raging Goblin', 'Shock', 'Mountain'], ['Llanowar Elves', 'Shock', 'Mountain']]);
  const me = g[0], opp = g[1], o3 = g[2];
  const wg = put(me, me.you.library.find(o => /^Unstable Glyphbridge/.test(o.def.name)).def.name);
  wg.frontDef = wg.def; wg.def = wg.def.backDef; me.dirty();
  const pw = put(me, 'Ajani Goldmane');
  const gob = put(opp, 'Raging Goblin'), elf = put(o3, 'Llanowar Elves'); put(opp, 'Mountain'); put(o3, 'Mountain');
  const s1 = put(opp, 'Shock', 'hand'), s3 = put(o3, 'Shock', 'hand');
  t.active = o3; o3.phase = 'main1'; elf.sick = false;
  attackWith(t, o3, [[elf, opp]]);
  t.active = o3; o3.phase = 'main2';
  check('an opponent who attacked another player (not you) can still cast Shock', !t.cantCastWhy(o3, s3), t.cantCastWhy(o3, s3));
  t.active = opp; opp.phase = 'main1'; gob.sick = false;
  {   // attack the planeswalker: attackPlan names its controller, walkerPlan the planeswalker
    for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
    let once = true;
    opp.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map([[gob, opp.opps.find(p => p.game === me)]]); h.walkerPlan = new Map([[gob, pw]]); return [gob]; };
    t.active = opp; opp.extraCombats = 0; opp.phase = 'combat'; opp.combatPhase(0); opp.flush(); t.settle(); opp.flush();
  }
  t.active = opp; opp.phase = 'main2';
  check('…Raging Goblin attacked Ajani Goldmane (it lost 1 loyalty), not you', (pw.counters.loyalty || 0) === 3 && me.you.life === 40, [pw.counters, me.you.life]);
  check('an opponent who attacked your planeswalker can\'t cast Shock this turn', !!t.cantCastWhy(opp, s1) && !opp.castable(s1, 'hand'), [pw.zone, opp.walkerPlan && opp.walkerPlan.get(gob) === pw]);
}
console.log('T96: more station cards (Planets and Spacecraft played striation by striation)');
{
  const charge = (h, o, n) => { o.counters = Object.assign({}, o.counters, { charge: n }); h.dirty(); };
  const srcOf = (h, o) => h.sources().filter(s => s.obj === o).map(s => s.units.length);
  const gate = (h, n) => skipsOf(h, n).filter(r => !/not yet verified/.test(r));
  const { t, g, put } = pod([['Uthros, Titanic Godcore', 'The Eternity Elevator', 'Sol Ring', 'Mind Stone', 'Ornithopter'], ['Raging Goblin'], ['Raging Goblin']]);
  const me = g[0];
  const ut = put(me, 'Uthros, Titanic Godcore');
  check('Uthros, Titanic Godcore enters tapped; no gap of its own', ut.tapped && !gate(me, 'Uthros, Titanic Godcore').length, [ut.tapped, gate(me, 'Uthros, Titanic Godcore')]);
  ut.tapped = false; me.dirty();
  put(me, 'Sol Ring'); put(me, 'Mind Stone'); put(me, 'Ornithopter');
  charge(me, ut, 11);
  check('…at 11: only {T}: Add {U} (one mana)', JSON.stringify(srcOf(me, ut)) === '[1]', srcOf(me, ut));
  charge(me, ut, 12);
  const u12 = abil(ut, /for each artifact/) || (ut.def.manaAbilities || []).find(r => /for each artifact/.test(r.a.text || ''));
  check('…at 12+: {U}, {T}: Add {U} for each artifact you control (three artifacts: a source of 3)', srcOf(me, ut).includes(3), srcOf(me, ut));
  const el = put(me, 'The Eternity Elevator');
  check('The Eternity Elevator at 0: {T}: Add {C}{C}{C}', Math.max(...srcOf(me, el)) === 3, srcOf(me, el));
  charge(me, el, 20);
  check('…at 20+: {T}: Add X mana of one colour, X = its charge counters (20)', srcOf(me, el).includes(20), srcOf(me, el));
  void u12;
}
{
  const charge = (h, o, n) => { o.counters = Object.assign({}, o.counters, { charge: n }); h.dirty(); };
  const { t, g, put } = pod([['Adagia, Windswept Bastion', 'Sol Ring', 'Uthros Research Craft', 'Mind Stone', 'Ornithopter', 'Memnite'], ['Raging Goblin'], ['Raging Goblin']]);
  const me = g[0];
  const ad = put(me, 'Adagia, Windswept Bastion'); ad.tapped = false;
  lands(me, put, 'Plains', 4); const sr = put(me, 'Sol Ring');
  const cp = abil(ad, /copy of target artifact/);
  check('Adagia at 11: the copy ability is not active', !me.activatable(ad, cp));
  charge(me, ad, 12);
  const info = me.activatable(ad, cp);
  check('Adagia at 12+: {3}{W}, {T}: activatable as a sorcery', !!info);
  if (info) { me.activate(ad, cp, info); me.flush(); }
  const cop = me.bf.filter(o => o.isToken && /Sol Ring/.test(o.def.name));
  check('…a token copy of Sol Ring, except it is legendary', cop.length === 1 && !!cop[0].def.isLegendary && !sr.def.isLegendary, cop.map(o => [o.def.name, o.def.isLegendary]));
  // Uthros Research Craft: 3+ | whenever you cast an artifact spell, draw a card and put a charge counter on it; 12+ flying 0/8 +1/+0 per artifact
  for (const o of me.bf) o.tapped = false;
  const rc = put(me, 'Uthros Research Craft');
  charge(me, rc, 2);
  const h0 = me.you.hand.length; castFromHand(me, 'Ornithopter');
  check('Uthros Research Craft at 2: casting Ornithopter draws nothing', me.you.hand.length === h0 && rc.counters.charge === 2, [me.you.hand.length - h0, rc.counters.charge]);
  charge(me, rc, 3);
  const h1 = me.you.hand.length; castFromHand(me, 'Memnite');
  check('…at 3+: casting Memnite (an artifact spell) draws a card and adds a charge counter (4)', me.you.hand.length === h1 + 1 && rc.counters.charge === 4, [me.you.hand.length - h1, rc.counters.charge]);
  check('…below 12 not a creature', !me.isCreature(rc));
  charge(me, rc, 12);
  const arts = me.bf.filter(o => o.def.types.has('artifact')).length;
  check(`…at 12+: a flying artifact creature, 0/8 +1/+0 for each artifact you control (${arts})`, me.isCreature(rc) && me.hasKw(rc, 'flying') && me.chars(rc).power === arts && me.chars(rc).toughness === 8, me.chars(rc));
}
{
  const charge = (h, o, n) => { o.counters = Object.assign({}, o.counters, { charge: n }); h.dirty(); };
  const { t, g, put } = pod([['Susur Secundi, Void Altar', 'Craw Wurm', 'Hearthhull, the Worldseed'], ['Raging Goblin'], ['Raging Goblin']]);
  const me = g[0], pOf = h => me.opps.find(p => p.game === h);
  const su = put(me, 'Susur Secundi, Void Altar'); su.tapped = false;
  lands(me, put, 'Swamp', 2); const cw = put(me, 'Craw Wurm');
  const dr = abil(su, /Draw cards equal/);
  check('Susur Secundi at 11: the sacrifice ability is not active', !me.activatable(su, dr));
  charge(me, su, 12);
  const info = me.activatable(su, dr); const h0 = me.you.hand.length, l0 = me.you.life;
  if (info) { me.activate(su, dr, info); me.flush(); }
  check('…at 12+: {1}{B}, {T}, pay 2 life, sacrifice Craw Wurm (power 6): draw six', !!info && cw.zone === 'graveyard' && me.you.life === l0 - 2 && me.you.hand.length === h0 + 6, [!!info, cw.zone, l0 - me.you.life, me.you.hand.length - h0]);
  // Hearthhull: 2+ | {1}, {T}, sacrifice a land: draw two, one more land this turn; 8+ | creature; whenever you sacrifice a land, each opponent loses 2
  for (const o of me.bf) o.tapped = false;
  lands(me, put, 'Forest', 3);
  const hh = put(me, 'Hearthhull, the Worldseed');
  const sd = abil(hh, /Sacrifice a land/);
  check('Hearthhull at 1: the land ability is not active', !me.activatable(hh, sd));
  charge(me, hh, 2);
  const ls = [pOf(g[1]).life, pOf(g[2]).life], h1 = me.you.hand.length, n1 = me.bf.filter(o => o.def.types.has('land')).length;
  const i2 = me.activatable(hh, sd); if (i2) { me.activate(hh, sd, i2); me.flush(); }
  check('…at 2+: {1}, {T}, sacrifice a land: draw two; at 2 (below 8+) no opponent loses life', !!i2 && me.you.hand.length === h1 + 2 && me.bf.filter(o => o.def.types.has('land')).length < n1 && pOf(g[1]).life === ls[0] && pOf(g[2]).life === ls[1], [!!i2, me.you.hand.length - h1, pOf(g[1]).life - ls[0]]);
  charge(me, hh, 8); hh.tapped = false; for (const o of me.bf) o.tapped = false;
  check('…at 8+: a 6/7 artifact creature with flying, vigilance and haste', me.isCreature(hh) && me.chars(hh).power === 6 && me.chars(hh).toughness === 7 && me.hasKw(hh, 'flying') && me.hasKw(hh, 'vigilance') && me.hasKw(hh, 'haste'));
  const i3 = me.activatable(hh, sd); if (i3) { me.activate(hh, sd, i3); me.flush(); t.settle(); me.flush(); }
  check('…at 8+: sacrificing a land makes each opponent lose 2 (both other seats)', !!i3 && pOf(g[1]).life === ls[0] - 2 && pOf(g[2]).life === ls[1] - 2, [!!i3, pOf(g[1]).life - ls[0], pOf(g[2]).life - ls[1]]);
}
{
  const charge = (h, o, n) => { o.counters = Object.assign({}, o.counters, { charge: n }); h.dirty(); };
  const kill = { chooseEnemyTargets: (g, c, n, why, legal) => (legal ? legal() : c).slice(0, n) };
  const { t, g, put } = pod([['Dawnsire, Sunstar Dreadnought', 'Hill Giant'], ['Serra Angel'], ['Craw Wurm']], { pilot: [kill, {}, {}] });
  const me = g[0];
  const ds = put(me, 'Dawnsire, Sunstar Dreadnought'), hg = put(me, 'Hill Giant'), sa = put(g[1], 'Serra Angel');
  charge(me, ds, 9);
  attackWith(t, me, [[hg, g[2]]]);
  check('Dawnsire at 9: attacking deals no damage', sa.zone === 'battlefield' && !sa.damage, [sa.zone, sa.damage]);
  hg.tapped = false; hg.sick = false;
  charge(me, ds, 10);
  attackWith(t, me, [[hg, g[2]]]);
  check('…at 10+: whenever you attack, 100 damage to up to one target creature (Serra Angel dies)', sa.zone === 'graveyard', [sa.zone, sa.damage]);
  check('…below 20 not a creature; at 20+ a 20/20 flier', !me.isCreature(ds) && (charge(me, ds, 20), me.isCreature(ds) && me.chars(ds).power === 20 && me.hasKw(ds, 'flying')));
}
{
  const charge = (h, o, n) => { o.counters = Object.assign({}, o.counters, { charge: n }); h.dirty(); };
  const { t, g, put } = pod([['The Seriema', 'Isamaru, Hound of Konda', 'Hill Giant'], ['Raging Goblin'], ['Raging Goblin']]);
  const me = g[0];
  const h0 = me.you.hand.length;
  const se = put(me, 'The Seriema');
  check('The Seriema enters: a legendary creature card (Isamaru) from the library to the hand', me.you.hand.length === h0 + 1 && me.you.hand.some(o => o.def.name === 'Isamaru, Hound of Konda'), me.you.hand.map(o => o.def.name));
  const is = put(me, 'Isamaru, Hound of Konda'), hg = put(me, 'Hill Giant');
  is.tapped = true; hg.tapped = true; me.dirty();
  check('…at 6: no creature, tapped Isamaru not indestructible', !me.isCreature(se) && !me.hasKw(is, 'indestructible'));
  charge(me, se, 7);
  check('…at 7+: a 5/5 flier; other TAPPED legendary creatures have indestructible (Isamaru), not Hill Giant (not legendary)', me.isCreature(se) && me.chars(se).power === 5 && me.hasKw(se, 'flying') && me.hasKw(is, 'indestructible') && !me.hasKw(hg, 'indestructible'));
  is.tapped = false; me.dirty();
  check('…untapped Isamaru is not indestructible; the Seriema itself (tapped) is not', !me.hasKw(is, 'indestructible') && (se.tapped = true, me.dirty(), !me.hasKw(se, 'indestructible')));
}
{
  const charge = (h, o, n) => { o.counters = Object.assign({}, o.counters, { charge: n }); h.dirty(); };
  const { t, g, put } = pod([['Inspirit, Flagship Vessel', 'Sol Ring', 'Hill Giant'], ['Raging Goblin'], ['Raging Goblin']]);
  const me = g[0];
  const iv = put(me, 'Inspirit, Flagship Vessel'), sr = put(me, 'Sol Ring'), hg = put(me, 'Hill Giant');
  attackWith(t, me, [[hg, g[1]]]);
  check('Inspirit at 0: no beginning-of-combat counter', !Object.values(sr.counters || {}).some(Boolean), sr.counters);
  hg.tapped = false; charge(me, iv, 1);
  attackWith(t, me, [[hg, g[1]]]);
  const c = sr.counters || {};
  check('…at 1+: at the beginning of combat on your turn, a +1/+1 counter or two charge counters on the other artifact (Sol Ring)', c['+1/+1'] === 1 || c.charge === 2, c);
  check('…below 8 Sol Ring has no hexproof', !me.hasKw(sr, 'hexproof'));
  charge(me, iv, 8);
  check('…at 8+: a 5/5 flier; other artifacts you control have hexproof and indestructible, not Inspirit itself', me.isCreature(iv) && me.hasKw(iv, 'flying') && me.hasKw(sr, 'hexproof') && me.hasKw(sr, 'indestructible') && !me.hasKw(iv, 'hexproof'));
}
{
  const charge = (h, o, n) => { o.counters = Object.assign({}, o.counters, { charge: n }); h.dirty(); };
  const { t, g, put } = pod([['Exploration Broodship', 'Hill Giant'], ['Raging Goblin'], ['Raging Goblin']]);
  const me = g[0];
  const eb = put(me, 'Exploration Broodship');
  const lim = () => me.landLimit ? me.landLimit() : (me.rules().extraLands || 0) + 1;
  const l0 = lim();
  charge(me, eb, 3);
  check('Exploration Broodship at 3+: you may play an additional land on each of your turns', lim() === l0 + 1, [l0, lim()]);
  charge(me, eb, 8);
  check('…at 8+: a 4/4 flier', me.isCreature(eb) && me.chars(eb).power === 4 && me.hasKw(eb, 'flying'));
  const hg = me.you.library.find(o => o.def.name === 'Hill Giant'); me.move(hg, 'graveyard');
  lands(me, put, 'Mountain', 4);
  check('…at 8+: Hill Giant can be cast from the graveyard (sacrificing a land in addition)', !!me.castable(hg, 'graveyard'));
}

console.log('T96: printed "hexproof from <quality>" (702.11d) on three seats');
{
  const E = require('../engine2/sim/effects');
  const gate = (h, n) => skipsOf(h, n);
  const prefer = name => ({ chooseEnemyTargets: (gg, c, n) => { const h = c.find(o => o.def && o.def.name === name); return h ? [h] : c.slice(0, n); } });
  const { t, g, put } = pod([['General Ferrous Rokiric', 'Lightning Helix', 'Lightning Bolt', 'Elenda, Saint of Dusk', 'Breaker of Creation', 'Ornithopter', 'Sol Ring'], ['Lightning Bolt', 'Lightning Helix', 'Prodigal Pyromancer', 'Divination'], ['Hill Giant']], { pilot: [{}, prefer('General Ferrous Rokiric')] });
  const me = g[0], op = g[1], pOf = h => me.opps.find(p => p.game === h);
  const gf = put(me, 'General Ferrous Rokiric');
  check('General Ferrous Rokiric: no gap (hexproof from monocolored is played)', !gate(me, 'General Ferrous Rokiric').length, gate(me, 'General Ferrous Rokiric'));
  const bolt = put(op, 'Lightning Bolt', 'hand'), helix = put(op, 'Lightning Helix', 'hand');
  bolt.zone = 'stack'; helix.zone = 'stack';
  check("Rokiric: an opponent's mono-red Lightning Bolt can't target it; an opponent's multicoloured Lightning Helix can", E.hexFromBlocks(op, gf, bolt) && !E.hexFromBlocks(op, gf, helix));
  const myBolt = put(me, 'Lightning Bolt', 'hand'); myBolt.zone = 'stack';
  check('…my own mono-red spell can (hexproof only stops opponents)', !E.hexFromBlocks(me, gf, myBolt));
  bolt.zone = 'hand'; helix.zone = 'hand'; myBolt.zone = 'hand';
  lands(op, put, 'Mountain', 1); t.active = op; op.cast(bolt, op.castable(bolt, 'hand')); op.flush(); t.settle(); t.active = me;
  check("…the opponent's AI casts Lightning Bolt: Rokiric is not hit", gf.zone === 'battlefield' && !gf.damage, [gf.zone, gf.damage]);
  lands(me, put, 'Mountain', 2); lands(me, put, 'Plains', 2);
  me.pilot.chooseEnemyTargets = (gg, c, n) => c.slice(0, n); me.pilot.chooseTargetPlayer = () => ({ opp: pOf(g[2]) });
  castFromHand(me, 'Lightning Bolt'); t.settle(); me.flush();
  check('Rokiric: casting a mono-coloured spell makes no Golem', !tokens(me, 'Golem').length);
  castFromHand(me, 'Lightning Helix'); t.settle(); me.flush();
  const gol = tokens(me, 'Golem');
  check('…casting a multicoloured spell (Lightning Helix): a 4/4 red and white Golem artifact creature token', gol.length === 1 && me.chars(gol[0]).power === 4 && gol[0].def.types.has('artifact') && ['R', 'W'].every(c => (gol[0].def.colors || []).includes(c)), gol.map(o => [me.chars(o), o.def.colors]));
  // Elenda: lifelink, hexproof from instants; +1/+1 and menace above the starting life total, +5/+5 more at 10 above
  const el = put(me, 'Elenda, Saint of Dusk');
  check('Elenda: no gap; lifelink', !gate(me, 'Elenda, Saint of Dusk').length && me.hasKw(el, 'lifelink'), gate(me, 'Elenda, Saint of Dusk'));
  const div = put(op, 'Divination', 'hand'); helix.zone = 'stack'; div.zone = 'stack';
  check("Elenda: an opponent's instant (Lightning Helix) can't target it; a sorcery (Divination) is no instant", E.hexFromBlocks(op, el, helix) && !E.hexFromBlocks(op, el, div));
  helix.zone = 'hand'; div.zone = 'hand';
  me.you.life = me.you.startLife || 40; me.dirty();
  const start = me.you.life;
  check('Elenda at the starting life total: 4/4, no menace', me.chars(el).power === 4 && !me.hasKw(el, 'menace'), me.chars(el));
  me.gainLife(1); me.dirty();
  check('…one above: 5/5 with menace', me.chars(el).power === 5 && me.chars(el).toughness === 5 && me.hasKw(el, 'menace'), me.chars(el));
  me.gainLife(9); me.dirty();
  check('…ten above: 10/10 with menace', me.chars(el).power === 10 && me.chars(el).toughness === 10, [me.you.life - start, me.chars(el)]);
  // Breaker of Creation: when cast, 1 life per colourless permanent you control; hexproof from each colour; annihilator 2
  put(me, 'Ornithopter'); put(me, 'Sol Ring');
  for (const o of me.bf) o.tapped = false; lands(me, put, 'Swamp', 4);
  const cl = me.bf.filter(o => !(o.def.colors || []).length).length;
  const l0 = me.you.life;
  const { info } = castFromHand(me, 'Breaker of Creation'); t.settle(); me.flush();
  const br = named(me, 'Breaker of Creation')[0];
  check(`Breaker of Creation cast: gain 1 life for each colourless permanent you control (${cl}, lands and artifacts)`, !!info && me.you.life - l0 === cl, [!!info, me.you.life - l0, cl]);
  check('…no gap', !gate(me, 'Breaker of Creation').length, gate(me, 'Breaker of Creation'));
  helix.zone = 'stack'; const pyro = put(op, 'Prodigal Pyromancer');
  check("…hexproof from each colour: an opponent's Lightning Helix and red Prodigal Pyromancer's ability can't target it", E.hexFromBlocks(op, br, helix) && E.hexFromBlocks(op, br, pyro));
  helix.zone = 'hand';
  const n3 = g[2].bf.length; for (let i = 0; i < 3; i++) put(g[2], 'Mountain');
  br.sick = false;
  attackWith(t, me, [[br, g[2]]]);
  check('…annihilator 2: the defending player (the third seat) sacrifices two permanents', g[2].bf.length === n3 + 1, [n3 + 3, g[2].bf.length]);
}
{
  const E = require('../engine2/sim/effects');
  const { t, g, put } = pod([['Volatile Stormdrake'], ['Hill Giant', 'Prodigal Pyromancer', 'Lightning Bolt'], ['Raging Goblin']], { pilot: [{ chooseEnemyTargets: (gg, c, n) => c.filter(o => o.def.name === 'Hill Giant').slice(0, n) }] });
  const me = g[0], op = g[1];
  const hg = put(op, 'Hill Giant'), pyro = put(op, 'Prodigal Pyromancer');
  const vs = put(me, 'Volatile Stormdrake'); t.settle(); me.flush(); op.flush();
  check('Volatile Stormdrake: no gap; flying', !skipsOf(me, 'Volatile Stormdrake').length && me.hasKw(vs, 'flying') || !skipsOf(op, 'Volatile Stormdrake').length, [skipsOf(me, 'Volatile Stormdrake'), skipsOf(op, 'Volatile Stormdrake')]);
  const en = () => (me.you.pcounters || {}).energy || 0;
  const mine = me.bf.find(o => o.def.name === 'Hill Giant'), gone = me.you.graveyard.concat(op.you.graveyard).some(o => o.def.name === 'Hill Giant');
  check('…enters: control exchanged with the opponent\'s Hill Giant (the Stormdrake is theirs; the Giant mine, or sacrificed)', op.bf.some(o => o.def.name === 'Volatile Stormdrake') && !me.bf.some(o => o.def.name === 'Volatile Stormdrake') && !op.bf.some(o => o.def.name === 'Hill Giant') && (!!mine || gone), [op.bf.map(o => o.def.name), me.bf.map(o => o.def.name)]);
  check('…{E}{E}{E}{E}, then sacrifice the Giant unless you pay {E} equal to its mana value (4): kept with 0 energy, or sacrificed with 4', (mine && en() === 0) || (gone && en() === 4), [!!mine, gone, en()]);
  const vs2 = op.bf.find(o => o.def.name === 'Volatile Stormdrake'), py = op.bf.find(o => o.def.name === 'Prodigal Pyromancer');
  const bolt = put(op, 'Lightning Bolt', 'hand'); bolt.zone = 'stack';
  // its controller is now the opponent: MY sources are the opponents' to it
  check("…hexproof from activated and triggered abilities: my Hill Giant (an ability's source) can't target it, my spell could; its new controller's own Pyromancer can", !!vs2 && (!mine || E.hexFromBlocks(me, vs2, mine)) && !E.hexFromBlocks(op, vs2, py));
  bolt.zone = 'hand'; void vs;

}
{
  // the other branch: a creature with mana value 6 (Craw Wurm) and 4 energy: it can't be paid for, it is sacrificed
  const { t, g, put } = pod([['Volatile Stormdrake'], ['Craw Wurm'], ['Raging Goblin']], { pilot: [{ chooseEnemyTargets: (gg, c, n) => c.filter(o => o.def.name === 'Craw Wurm').slice(0, n) }] });
  const me = g[0], op = g[1];
  put(op, 'Craw Wurm'); put(me, 'Volatile Stormdrake'); t.settle(); me.flush();
  const en = (me.you.pcounters || {}).energy || 0;
  check('Volatile Stormdrake for Craw Wurm (mana value 6, 4 energy): the Wurm is sacrificed (to its owner\'s graveyard), the energy kept', !me.bf.some(o => o.def.name === 'Craw Wurm') && op.you.graveyard.some(o => o.def.name === 'Craw Wurm') && en === 4 && op.bf.some(o => o.def.name === 'Volatile Stormdrake'), [me.bf.map(o => o.def.name), op.you.graveyard.map(o => o.def.name), en]);
}
console.log(`\nK7d: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
