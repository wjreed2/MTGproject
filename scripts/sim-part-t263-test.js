#!/usr/bin/env node
'use strict';
// T263: variable amounts inside mana abilities (Game#sources / Game#activate): the amount is set by the choice the cost makes
// ("Remove any number of charge counters …, then add an additional {B} for each charge counter removed this way", "Sacrifice an
// artifact: Add an amount of {B} equal to the sacrificed artifact's mana value", "Exile a creature you control: Add X …, where X
// is 1 plus the exiled creature's mana value"), or read at use ("the greatest power among creatures you control that entered
// this turn", "for each color among monocolored permanents you control"); Radiant Lotus (a target: not a mana ability, 605.1a).
// Real rows and CardIRs from scripts/fixtures/parts/t263-cards.json; three seats; the AI pays a real spell's cost through
// Game#sources, the person (scripted, engine2/live/human.js) taps by hand (legal.js tapForMana) or activates.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const L = require('../engine2/live/legal');
const { makeHumanPilot } = require('../engine2/live/human');
const FX = require('./fixtures/parts/t263-cards.json').cards;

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

const BATTERIES = [['Black Mana Battery', 'B'], ['Blue Mana Battery', 'U'], ['Green Mana Battery', 'G'], ['Red Mana Battery', 'R'], ['White Mana Battery', 'W']];
console.log('Mana Batteries: "{T}, Remove any number of charge counters: Add {C}, then add an additional {C} for each charge counter removed this way"');
for (const [name, c] of BATTERIES) {
  // the AI pays Hill Giant ({3}{R}) with one Mountain and the Battery: it removes exactly the two counters it needs (1 + 2 = 3)
  const { g, put } = pod([[name, 'Mountain'], [name], ['Hill Giant']]);
  const me = g[0];
  const b = put(me, name); b.counters = { charge: 4 }; put(me, 'Mountain');
  const ob = put(g[1], name); ob.counters = { charge: 4 };
  const n1 = g[1].bf.length, n2 = g[2].bf.length;
  me.dirty();
  check(`${name}: it can make up to 5 (available counts the most)`, me.available() >= 6, me.available());
  const hg = put(me, 'Hill Giant', 'hand');
  const ok = cast(me, hg);
  check(`${name} (AI): Hill Giant cast with a Mountain and the Battery: two charge counters removed (two left), the Battery tapped, no gap`, ok && hg.zone === 'battlefield' && b.tapped && b.counters.charge === 2 && !gaps(me, name).length, [ok, hg.zone, b.tapped, b.counters, gaps(me, name)]);
  check('  the other seats: nothing tapped, the opponent\'s Battery keeps its four counters', untouched(g[1], n1) && untouched(g[2], n2) && ob.counters.charge === 4);
}
for (const [name, c] of BATTERIES.slice(0, 2)) {
  // the person taps it by hand and names how many: the last choice (4 counters: 5 mana); then activates it from the action list
  const { g, put } = pod([[name], ...others], { counters_removed: 3 });
  const me = g[0];
  const b = put(me, name); b.counters = { charge: 4 }; me.dirty();
  const s = me.sources().find(x => x.obj === b);
  const all = s ? [s].concat(s.alts || []) : [];
  check(`${name} (person): five ways offered (0 to 4 counters), making 1 to 5 {${c}}`, all.length === 5 && all.every((x, k) => x.units.length === k + 1 && x.units.every(u => u === c)), all.map(x => x.units));
  const r = L.tapForMana(me, b, null, 4);
  check('  tapped with the fifth (4 counters): five {' + c + '} in the pool, no counters left, the Battery tapped', r == null && pool(me, c) === 5 && !b.counters.charge && b.tapped, [r, me.you.pool, b.counters, b.tapped]);
  const { g: g2, put: put2, t: t2 } = pod([[name], ...others], { counters_removed: 3 });
  const me2 = g2[0];
  const b2 = put2(me2, name); b2.counters = { charge: 4 }; me2.dirty();
  const rec = b2.def.manaAbilities[0];
  const info = quiet(me2, () => me2.activatable(b2, rec));
  if (info) { me2.activate(b2, rec, info); settle(t2); }
  check('  activated from the list, asked how many (3): four {' + c + '} in the pool, one counter left, nothing on the stack', !!info && pool(me2, c) === 4 && b2.counters.charge === 1 && b2.tapped && t2.stack.length === 0 && (me2.asked || []).includes('counters_removed'), [!!info, me2.you.pool, b2.counters, me2.asked]);
}

console.log('Mage-Ring Network (storage counters, the same cost): {T}: Add {C} first; the storage ability (1 to N) is an alternative');
{
  const { g, put } = pod([['Mage-Ring Network'], ...others]);
  const me = g[0];
  const m = put(me, 'Mage-Ring Network'); m.counters = { storage: 3 };
  for (const n of ['Swamp', 'Swamp']) put(me, n);
  me.dirty();
  const s = me.sources().find(x => x.obj === m);
  check('the plain {T}: Add {C} is first; three storage choices follow (1, 2, 3 {C})', s && s.units.length === 1 && (s.alts || []).map(x => x.units.length).join() === '1,2,3', s && [s.units, (s.alts || []).map(x => x.units)]);
  const wc = put(me, 'Walking Corpse', 'hand');   // {1}{B}: a Swamp and the plain {C}
  const ok = cast(me, wc);
  check('Walking Corpse paid without touching the storage counters', ok && wc.zone === 'battlefield' && m.counters.storage === 3, [ok, m.counters]);
}

console.log('Priest of Yawgmoth: "{T}, Sacrifice an artifact: Add an amount of {B} equal to the sacrificed artifact\'s mana value"');
{
  const { g, put } = pod([['Priest of Yawgmoth', 'Sol Ring', 'Solemn Simulacrum', 'Ornithopter'], ['Priest of Yawgmoth', 'Solemn Simulacrum'], ['Hill Giant']]);
  const me = g[0];
  const pr = put(me, 'Priest of Yawgmoth'), sr = put(me, 'Sol Ring'), ss = put(me, 'Solemn Simulacrum'), or = put(me, 'Ornithopter');
  sr.tapped = true;   // its own mana is spent: the Ring is a mana value 1 artifact to sacrifice
  const op = put(g[1], 'Priest of Yawgmoth'), oss = put(g[1], 'Solemn Simulacrum');
  me.dirty();
  const s = me.sources().find(x => x.obj === pr);
  const all = s ? [s].concat(s.alts || []) : [];
  check('two choices, by mana value: Sol Ring 1, Solemn 4 (Ornithopter, mana value 0, makes nothing and is not offered)', all.map(x => x.units.length).join() === '1,4' && all.every(x => x.units.every(u => u === 'B')), all.map(x => [x.varyWhat, x.units]));
  const wc = put(me, 'Walking Corpse', 'hand');   // {1}{B}: needs 2: no 2; Sol Ring's 1 does not pay; Solemn's 4 does
  const ok = cast(me, wc);
  check('Walking Corpse ({1}{B}) cast: Solemn Simulacrum sacrificed (4 {B}, two left floating), the Priest tapped, Sol Ring kept, no gap', ok && wc.zone === 'battlefield' && ss.zone !== 'battlefield' && sr.zone === 'battlefield' && pr.tapped && or.zone === 'battlefield' && !gaps(me, 'Priest of Yawgmoth').length, [ok, wc.zone, ss.zone, sr.zone, pr.tapped, gaps(me, 'Priest of Yawgmoth')]);
  check('  the opponent\'s Priest and Solemn untouched', op.zone === 'battlefield' && !op.tapped && oss.zone === 'battlefield');
}
{
  const { g, put } = pod([['Priest of Yawgmoth', 'Sol Ring', 'Solemn Simulacrum'], ...others], {});
  const me = g[0];
  const pr = put(me, 'Priest of Yawgmoth'), sr = put(me, 'Sol Ring'), ss = put(me, 'Solemn Simulacrum');
  me.dirty();
  const r = L.tapForMana(me, pr, null, 1);
  check('the person taps the Priest naming its second choice (Solemn): four {B}, Solemn sacrificed, Sol Ring kept', r == null && pool(me, 'B') === 4 && ss.zone !== 'battlefield' && sr.zone === 'battlefield' && pr.tapped, [r, me.you.pool, ss.zone, sr.zone]);
}
{
  const { g, put, t } = pod([['Priest of Yawgmoth', 'Sol Ring', 'Solemn Simulacrum'], ...others], { sacrifice: 'Sol Ring' });
  const me = g[0];
  const pr = put(me, 'Priest of Yawgmoth'), sr = put(me, 'Sol Ring'), ss = put(me, 'Solemn Simulacrum');
  me.dirty();
  const rec = pr.def.manaAbilities[0];
  const info = quiet(me, () => me.activatable(pr, rec));
  if (info) { me.activate(pr, rec, info); settle(t); }
  check('the person activates it from the list and sacrifices Sol Ring: one {B}', !!info && pool(me, 'B') === 1 && sr.zone !== 'battlefield' && ss.zone === 'battlefield' && t.stack.length === 0, [!!info, me.you.pool, sr.zone, ss.zone]);
}

console.log('Slobad, Iron Goblin: the same cost, its mana only for artifact spells and abilities of artifacts')
{
  const { g, put } = pod([['Slobad, Iron Goblin', 'Solemn Simulacrum', 'Mind Stone'], ['Slobad, Iron Goblin', 'Solemn Simulacrum'], ['Hill Giant']]);
  const me = g[0];
  const sl = put(me, 'Slobad, Iron Goblin'), ss = put(me, 'Solemn Simulacrum');
  const oss = put(g[1], 'Solemn Simulacrum'); put(g[1], 'Slobad, Iron Goblin');
  me.dirty();
  const wc = put(me, 'Walking Corpse', 'hand');
  check('Walking Corpse (not an artifact) is not paid with its mana', !cast(me, wc) && ss.zone === 'battlefield' && !sl.tapped);
  const ms = put(me, 'Mind Stone', 'hand');
  const ok = cast(me, ms);
  check('Mind Stone ({2}, an artifact) cast: Solemn sacrificed (four {R}), Slobad tapped, no gap; the opponent\'s Solemn kept', ok && ms.zone === 'battlefield' && ss.zone !== 'battlefield' && sl.tapped && !gaps(me, 'Slobad, Iron Goblin').length && oss.zone === 'battlefield', [ok, ms.zone, ss.zone, sl.tapped, gaps(me, 'Slobad, Iron Goblin')]);
}
console.log('Soldevi Adnate: "{T}, Sacrifice a black or artifact creature: Add an amount of {B} equal to the sacrificed creature\'s mana value" (a creature outlet: activated, or the AI\'s sacrifice engine)');
{
  const { g, put, t } = pod([['Soldevi Adnate', 'Walking Corpse'], ...others], { sacrifice: 'Walking Corpse' });
  const me = g[0];
  const sa = put(me, 'Soldevi Adnate'), wc = put(me, 'Walking Corpse');
  me.dirty();
  const rec = sa.def.manaAbilities[0];
  const info = quiet(me, () => me.activatable(sa, rec));
  if (info) { me.activate(sa, rec, info); settle(t); }
  check('the person sacrifices Walking Corpse (mana value 2): two {B}', !!info && wc.zone !== 'battlefield' && pool(me, 'B') === 2 && sa.tapped, [!!info, wc.zone, me.you.pool]);
}
{
  const { g, put } = pod([['Soldevi Adnate', 'Walking Corpse'], ...others]);
  const me = g[0];
  put(me, 'Soldevi Adnate'); const wc = put(me, 'Walking Corpse');
  me.dirty();
  const o = me.sacOutlets().find(x => x.obj.def.name === 'Soldevi Adnate');
  const ok = o && me.useSacOutlet(o, wc);
  check('the AI\'s sacrifice engine uses it on Walking Corpse: two {B}', ok && wc.zone !== 'battlefield' && pool(me, 'B') === 2, [!!o, ok, me.you.pool]);
}

console.log('Food Chain: "Exile a creature you control: Add X mana of any one color, where X is 1 plus the exiled creature\'s mana value. Spend this mana only to cast creature spells."');
{
  const { g, put } = pod([['Food Chain', 'Craw Wurm', 'Llanowar Elves', 'Wind Drake'], ['Food Chain', 'Wind Drake'], ['Hill Giant']]);
  const me = g[0];
  const fc = put(me, 'Food Chain'), le = put(me, 'Llanowar Elves'), wd = put(me, 'Wind Drake');
  le.tapped = true;
  put(g[1], 'Food Chain'); const owd = put(g[1], 'Wind Drake');
  me.dirty();
  const cw = put(me, 'Craw Wurm', 'hand');   // {4}{G}{G}: 6
  const ok = cast(me, cw);
  check('no land: Craw Wurm not castable (Elves 1+1 = 2, Drake 1+3 = 4: only one creature can be exiled at a time, 4 < 6)', !ok && le.zone === 'battlefield' && wd.zone === 'battlefield', [ok, le.zone, wd.zone]);
  for (let i = 0; i < 2; i++) put(me, 'Forest');
  me.dirty();
  const ok2 = cast(me, cw);
  check('with two Forests: Craw Wurm cast, Wind Drake exiled (4 green), the Elves kept, no gap', ok2 && cw.zone === 'battlefield' && wd.zone === 'exile' && le.zone === 'battlefield' && !gaps(me, 'Food Chain').length, [ok2, cw.zone, wd.zone, le.zone, gaps(me, 'Food Chain')]);
  check('  the opponent\'s Wind Drake still there', owd.zone === 'battlefield');
}
{
  const { g, put } = pod([['Food Chain', 'Wind Drake', 'Mind Stone'], ...others]);
  const me = g[0];
  put(me, 'Food Chain'); const wd = put(me, 'Wind Drake');
  me.dirty();
  const ms = put(me, 'Mind Stone', 'hand');
  const ok = cast(me, ms);
  check('its mana is for creature spells only: Mind Stone ({2}, an artifact) is not paid with it, Wind Drake stays', !ok && ms.zone === 'hand' && wd.zone === 'battlefield', [ok, ms.zone, wd.zone]);
}
{
  const { g, put } = pod([['Food Chain', 'Wind Drake'], ...others], {});
  const me = g[0];
  const fc = put(me, 'Food Chain'), wd = put(me, 'Wind Drake');
  me.dirty();
  const r = L.tapForMana(me, fc, 'U');
  check('the person uses Food Chain by hand, naming blue: Wind Drake exiled, four {U} in the pool kept for creature spells', r == null && wd.zone === 'exile' && pool(me, 'U') === 4 && me.you.pool.every(u => u && u.only), [r, wd.zone, me.you.pool]);
}

console.log('Alena, Kessig Trapper: "{T}: Add an amount of {R} equal to the greatest power among creatures you control that entered this turn"');
{
  const { g, put } = pod([['Alena, Kessig Trapper', 'Craw Wurm', 'Hill Giant', 'Solemn Simulacrum'], ['Alena, Kessig Trapper', 'Craw Wurm'], ['Hill Giant']]);
  const me = g[0];
  const al = put(me, 'Alena, Kessig Trapper'); al.enteredTid = -1;   // she has been here since an earlier turn
  const hg = put(me, 'Hill Giant'); hg.enteredTid = -1;
  const oa = put(g[1], 'Alena, Kessig Trapper'); oa.enteredTid = -1; put(g[1], 'Craw Wurm');   // the opponent's Wurm entered this turn: not hers
  me.dirty();
  let s = me.sources().find(x => x.obj === al);
  check('nothing of hers entered this turn: no mana (the old Hill Giant and the opponent\'s new Craw Wurm do not count)', !s || !s.units.length, s && s.units);
  const cw = put(me, 'Craw Wurm');   // entered now (power 6)
  me.dirty();
  s = me.sources().find(x => x.obj === al);
  check('Craw Wurm entered this turn: six {R}', s && s.units.length === 6 && s.units.every(u => u === 'R'), s && s.units);
  const sd = put(me, 'Solemn Simulacrum', 'hand');
  for (const o of me.bf) if (o !== al) o.tapped = true;
  me.dirty();
  const ok = cast(me, sd);
  check('Solemn Simulacrum ({4}) cast with Alena alone; no gap', ok && sd.zone === 'battlefield' && al.tapped && !gaps(me, 'Alena, Kessig Trapper').length, [ok, sd.zone, gaps(me, 'Alena, Kessig Trapper')]);
  check('  the opponent\'s Alena untapped', !oa.tapped);
  void cw;
}

console.log('Tarnation Vista: "{1}, {T}: For each color among monocolored permanents you control, add one mana of that color"');
{
  const { g, put } = pod([['Tarnation Vista', 'Llanowar Elves', 'Wind Drake', 'Watchwolf'], ['Tarnation Vista', 'Raging Goblin'], ['Hill Giant']]);
  const me = g[0];
  const tv = put(me, 'Tarnation Vista'); tv.chosenColor = 'G'; tv.tapped = false;
  put(me, 'Llanowar Elves'); put(me, 'Wind Drake'); put(me, 'Watchwolf');   // G, U, and G/W (multicolored: not counted)
  me.dirty();
  const s = me.sources().find(x => x.obj === tv);
  const all = s ? [s].concat(s.alts || []) : [];
  const vary = all.find(x => x.input === 1);
  check('the {1} ability makes {G}{U} (Watchwolf is multicolored: its white is not counted)', vary && vary.units.slice().sort().join('') === 'GU', all.map(x => [x.input, x.units]));
}

console.log('Radiant Lotus: "{T}, Sacrifice one or more artifacts: Choose a color. Target player adds three mana of the chosen color for each artifact sacrificed this way."');
{
  const { g, put, t } = pod([['Radiant Lotus', 'Sol Ring', 'Mind Stone'], ...others]);
  const me = g[0];
  const rl = put(me, 'Radiant Lotus'); put(me, 'Sol Ring'); put(me, 'Mind Stone');
  me.dirty();
  const rec = rl.def.activated[0];
  check('it has a target, so it is not a mana ability (605.1a): an activated ability', !!rec && !rl.def.manaAbilities.length, rl.def.manaAbilities.length);
  const info = quiet(me, () => me.activatable(rl, rec));
  check('the AI may activate it (one or more artifacts to sacrifice)', !!info);
  if (info) { me.activate(rl, rec, info); settle(t); }
  const left = me.bf.filter(o => o.def.types.has('artifact')).length;
  check('activated by the AI: one artifact sacrificed (its default), three mana of one colour for it in a player\'s pool, two artifacts left', left === 2 && t.games.some(h => h.you.pool.length === 3 && new Set(h.you.pool.map(String)).size === 1), [left, t.games.map(h => h.you.pool)]);
}
{
  const { g, put, t } = pod([['Radiant Lotus', 'Sol Ring', 'Mind Stone'], ...others], { sacrifice_x: 2, sacrifice: ['Radiant Lotus', 'Sol Ring'], target_player: 'P2', colour: 'blue' });
  const me = g[0];
  const rl = put(me, 'Radiant Lotus'); const sr = put(me, 'Sol Ring'); const ms = put(me, 'Mind Stone');
  me.dirty();
  const rec = rl.def.activated[0];
  const info = quiet(me, () => me.activatable(rl, rec));
  if (info) { me.activate(rl, rec, info); settle(t); }
  check('the person sacrifices two (the Lotus itself and Sol Ring), targets P2: six {U} (the colour named) in P2\'s pool, none in theirs or P3\'s; Mind Stone kept', !!info && rl.zone !== 'battlefield' && sr.zone !== 'battlefield' && ms.zone === 'battlefield' && g[1].you.pool.length === 6 && g[1].you.pool.every(u => String(u) === 'U') && !me.you.pool.length && !g[2].you.pool.length, [!!info, rl.zone, sr.zone, ms.zone, t.games.map(h => h.you.pool), me.asked]);
}
{
  const { g, put } = pod([['Tarnation Vista', 'Llanowar Elves', 'Watchwolf', 'Wind Drake'], ['Tarnation Vista'], ['Hill Giant']]);
  const me = g[0];
  const tv = put(me, 'Tarnation Vista'); tv.chosenColor = 'W'; tv.tapped = false;
  put(me, 'Llanowar Elves').tapped = true; put(me, 'Forest');   // a green permanent; the Forest pays the {1}
  const wd = put(me, 'Wind Drake', 'hand');   // {2}{U}: no blue but a blue permanent... none on the battlefield yet
  me.dirty();
  check('Tarnation Vista (AI): Wind Drake ({2}{U}) is not castable: no monocolored blue permanent, its first ability makes white', !cast(me, wd) && wd.zone === 'hand');
  const rg = put(me, 'Raging Goblin'); rg.tapped = true; me.dirty();   // a monocolored red permanent: the {1} ability now makes {G}{R}
  const s = me.sources().find(x => x.obj === tv), all = s ? [s].concat(s.alts || []) : [];
  check('  with Raging Goblin out the {1} ability makes {G}{R}', all.some(x => x.input === 1 && x.units.slice().sort().join('') === 'GR'), all.map(x => [x.input, x.units]));
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
