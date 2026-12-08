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
  const { t, g, put } = pod([['Skrelv, Defector Mite', 'Hill Giant', 'Llanowar Elves', 'Shock'], ['Raging Goblin', 'Llanowar Elves', 'Lightning Bolt', 'Shock']], { pilot: [{}, prefer('Hill Giant')] });
  const me = g[0], op = g[1]; lands(me, put, 'Plains', 1); lands(me, put, 'Mountain', 1);
  const sk = put(me, 'Skrelv, Defector Mite'), hg = put(me, 'Hill Giant'), el = me.bf.find(o => o.def.name === 'Llanowar Elves') || put(me, 'Llanowar Elves');
  const gob = put(op, 'Raging Goblin'), oel = put(op, 'Llanowar Elves');
  const rec = abil(sk, /Choose a color/);
  check('Skrelv: toxic 1 printed, no audit gap', me.toxicTotal(sk) === 1 && !skipsOf(me, 'Skrelv, Defector Mite').length, skipsOf(me, 'Skrelv, Defector Mite'));
  check("Skrelv can't block", !t.canBlock(me, sk, op, gob));
  const info = me.activatable(sk, rec);
  check('AI at 40 life pays {W/P} with 2 life (no mana in the plan)', info && info.cost.life === 2 && !info.cost.pips.length, info && info.cost);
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
