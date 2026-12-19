#!/usr/bin/env node
'use strict';
// engine2/sim (RH): the house deck edhrec-rhys-tokens (Rhys the Redeemed), card by card. Each card that was "unproven" in the strict deck
// check is played here sentence by sentence through the kernel at a small table, asserting what its Oracle text says (no
// DB; `npm test`). Rows + CardIRs: scripts/fixtures/playtest-cards-rh.json (then playtest-cards.json for the rest).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const F = require('../engine2/sim/filter');
const fx = require('./fixtures/playtest-cards-rh.json').cards.concat(require('./fixtures/playtest-cards.json').cards);
const skipsOf = (g, n) => [...((g.skips && g.skips.get(n)) || [])];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const lands = (g, put, name, n) => { const out = []; for (let i = 0; i < n; i++) out.push(put(g, name)); return out; };
const tokens = (g, n) => g.bf.filter(o => o.isToken && (!n || o.def.name === n));
const logOf = g => g.log.map(l => l.text || String(l));
const pt = o => { const c = (o.home).chars(o); return c.power + '/' + c.toughness; };
const ctr = (o, k) => ((o.counters || {})[k || '+1/+1'] || 0);
function attackWith(t, ag, pairs, blocks) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => (x !== ag && blocks ? blocks : new Map());
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0);
  ag.flush(); t.settle(); ag.flush();
  ag.phase = 'main2';
}
/** Cast `name` from hand; `aim` = what its own-target / any-target / Aura choice falls on. Returns { o, info, cands }. */
function cast(t, g, put, name, aim, o2) {
  const seen = { own: null, any: null, copy: null };
  const one = c => (aim && c.includes(aim) ? [aim] : []);
  g.pilot.chooseOwnTargets = (gg, c) => { seen.own = c.slice(); return one(c); };
  g.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => { const l = legal ? legal() : c; seen.any = l.slice(); return one(l); };
  g.pilot.chooseCreatures = (gg, c) => { seen.copy = c.slice(); return one(c); };
  g.pilot.chooseAuraHost = () => aim || null;
  // "any target" damage: the AI pilot aims it at a player; with an aim, it goes at that permanent (the live any-target hook)
  const hadAny = Object.prototype.hasOwnProperty.call(g.pilot, 'chooseAnyTarget'), any0 = g.pilot.chooseAnyTarget;
  if (aim && !(o2 && o2.noAny)) g.pilot.chooseAnyTarget = (gg, c, w) => { seen.any = (seen.any || []).concat([aim]); return { obj: aim }; };
  const o = put(g, name, 'hand');
  const was = t.active; if (!(o2 && o2.keepActive)) t.active = g;
  const info = g.castable(o, 'hand'), lib = g.you.library.length;
  if (info) { g.cast(o, info); g.flush(); if (t.run) t.run(); for (const x of t.games) x.flush(); }
  t.active = was;
  if (aim && !(o2 && o2.noAny)) { if (hadAny) g.pilot.chooseAnyTarget = any0; else delete g.pilot.chooseAnyTarget; }
  return { o, info, seen, drew: lib - g.you.library.length };
}
const names = l => (l || []).map(o => o.def.name).sort();
const activate = (t, g, o, k) => { const rec = o.def.activated[k || 0]; const info = g.activatable(o, rec); if (info) { g.activate(o, rec, info); g.flush(); t.run(); } return info; };

console.log('module: RH (Rhys tokens house deck)');
const resolveAll = (t, g) => { for (const x of t.games) x.flush(); t.settle(); t.run(); for (const x of t.games) x.flush(); };
const sick0 = g => { for (const o of g.bf) o.sick = false; };
const creatures = g => g.bf.filter(o => g.isCreature(o)).map(o => o.def.name).sort();

const kw = (o, k) => o.home.chars(o).keywords.has(k);

// ───────────────────────────── Champion of Lambholt ─────────────────────────────
console.log('Champion of Lambholt — "Creatures with power less than this creature\'s power can\'t block creatures you control. / Whenever another creature you control enters, put a +1/+1 counter on this creature."');
{
  const { t, g, put } = pod([['Champion of Lambholt', 'Memnite', 'Elvish Mystic'], ['Llanowar Elves', 'Hill Giant', 'Gold Myr'], ['Memnite']]);
  const [me, op, th] = g;
  const ch = put(me, 'Champion of Lambholt');
  check('it does not count itself entering (another creature)', ctr(ch) === 0, ctr(ch));
  const mem = put(me, 'Memnite'); resolveAll(t, me);
  check('"Whenever another creature you control enters, put a +1/+1 counter on this creature": Memnite enters → one counter', ctr(ch) === 1, ctr(ch));
  put(op, 'Gold Myr'); resolveAll(t, op);
  check('a creature an opponent controls entering puts no counter on it', ctr(ch) === 1, ctr(ch));
  put(me, 'Elvish Mystic'); resolveAll(t, me);
  check('another of yours: a second counter (Champion is 3/3)', ctr(ch) === 2 && pt(ch) === '3/3', pt(ch));
  const elves = put(op, 'Llanowar Elves'), giant = put(op, 'Hill Giant'); resolveAll(t, op);
  const thMem = put(th, 'Memnite');
  check('an opponent\'s creature with power less than Champion\'s (Elves 1 < 3) can\'t block a creature you control', !t.canBlock(op, elves, me, mem));
  check('one with power equal to it (Hill Giant 3) can block', t.canBlock(op, giant, me, mem));
  check('Champion itself is a creature you control: Elves can\'t block it either', !t.canBlock(op, elves, me, ch));
  check('the restriction is only on blocking creatures you control: Elves can block another player\'s attacker', t.canBlock(op, elves, th, thMem));
  // the comparison is made as blocks are declared: a bigger blocker now
  op.addCounter(elves, '+1/+1', 2); op.dirty();
  check('Elves made 3/3 (no longer less than 3) can block again', t.canBlock(op, elves, me, mem), pt(elves));
  me.addCounter(ch, '+1/+1', 1); me.dirty();
  check('and when Champion grows to 4 power, it can\'t', !t.canBlock(op, elves, me, mem), pt(ch));
  // through a real combat (Champion 4 power): the opponent tries to block Memnite with the Elves (1) and the Giant (3); neither may
  elves.counters['+1/+1'] = 0; op.dirty(); sick0(me);
  const life0 = me.opps.find(p => p.game === op).life;
  attackWith(t, me, [[mem, op]], new Map([[mem, [elves]]]));
  check('in a real combat the Elves are not let block: Memnite\'s damage reaches the player', me.opps.find(p => p.game === op).life === life0 - 1 && !(elves.damage > 0), [life0, me.opps.find(p => p.game === op).life]);
  me.move(ch, 'graveyard'); me.flush(); t.settle();
  check('with Champion gone, the Elves can block again', t.canBlock(op, elves, me, mem));
  check('nothing skipped for Champion', !skipsOf(me, 'Champion of Lambholt').length, skipsOf(me, 'Champion of Lambholt'));
}

// ───────────────────────────── Emmara Tandris ─────────────────────────────
console.log('Emmara Tandris — "Prevent all damage that would be dealt to creature tokens you control."');
{
  const { t, g, put } = pod([['Emmara Tandris', 'Raise the Alarm', 'Llanowar Elves'], ['Pyroclasm', 'Raise the Alarm', 'Hill Giant', 'Lightning Bolt']]);
  const [me, op] = g; lands(me, put, 'Plains', 2); lands(op, put, 'Mountain', 4); lands(op, put, 'Plains', 2);
  const em = put(me, 'Emmara Tandris'); const elf = put(me, 'Llanowar Elves');
  cast(t, me, put, 'Raise the Alarm'); resolveAll(t, me);
  cast(t, op, put, 'Raise the Alarm'); resolveAll(t, op);
  const mine = tokens(me, 'Soldier');
  check('setup: two Soldier tokens each', mine.length === 2 && tokens(op, 'Soldier').length === 2);
  cast(t, op, put, 'Pyroclasm'); resolveAll(t, op);
  check('Pyroclasm: damage to your creature tokens is prevented (both alive, no damage marked)', mine.every(o => o.zone === 'battlefield' && !(o.damage > 0)), mine.map(o => o.zone + ':' + o.damage));
  check('your nontoken creature is not covered: Llanowar Elves dies', elf.zone !== 'battlefield', elf.zone);
  check('Emmara herself is not a token: she is dealt 2', em.damage === 2, em.damage);
  check('an opponent\'s creature tokens are not covered: theirs died', tokens(op, 'Soldier').length === 0, tokens(op, 'Soldier').length);
  // targeted noncombat damage
  const r = cast(t, op, put, 'Lightning Bolt', mine[0]); resolveAll(t, op);
  check('Lightning Bolt at your token: prevented', mine[0].zone === 'battlefield' && !(mine[0].damage > 0), mine[0].damage);
  // combat damage: a token blocks Hill Giant
  const giant = put(op, 'Hill Giant'); sick0(op);
  attackWith(t, op, [[giant, me]], new Map([[giant, [mine[1]]]]));
  check('combat damage to your blocking token is prevented too', mine[1].zone === 'battlefield' && !(mine[1].damage > 0), [mine[1].zone, mine[1].damage]);
  check('the token still deals its damage to the attacker', giant.damage === 1, giant.damage);
  me.move(em, 'graveyard'); me.flush();
  op.damageCreature(mine[0], 1, giant);
  check('with Emmara gone, damage to your token is dealt again', mine[0].zone !== 'battlefield' || mine[0].damage === 1, [mine[0].zone, mine[0].damage]);
  check('nothing skipped for Emmara', !skipsOf(me, 'Emmara Tandris').length, skipsOf(me, 'Emmara Tandris'));
}

// ───────────────────────────── Halo Fountain ─────────────────────────────
console.log('Halo Fountain — "{W}, {T}, Untap a tapped creature you control: Create a 1/1 green and white Citizen creature token. / {W}{W}, {T}, Untap two tapped creatures you control: Draw a card. / {W}{W}{W}{W}{W}, {T}, Untap fifteen tapped creatures you control: You win the game."');
{
  const { t, g, put } = pod([['Halo Fountain', 'Llanowar Elves', 'Elvish Mystic', 'Hill Giant'], ['Llanowar Elves']]);
  const [me, op] = g; const pl = lands(me, put, 'Plains', 8);
  const hf = put(me, 'Halo Fountain'), elf = put(me, 'Llanowar Elves'), myst = put(me, 'Elvish Mystic'), giant = put(me, 'Hill Giant');
  const opElf = put(op, 'Llanowar Elves'); opElf.tapped = true;
  check('with no tapped creature of yours (an opponent\'s tapped one does not count) the first ability can\'t be activated', !me.activatable(hf, hf.def.activated[0]));
  giant.tapped = true; me.dirty();
  const i0 = me.activatable(hf, hf.def.activated[0]);
  check('with one tapped creature it can; the cost is {W} and {T}', !!i0 && i0.cost.mv === 1 && i0.extra && i0.extra.untapOthers.length === 1, i0 && i0.cost);
  activate(t, me, hf, 0);
  const cit = tokens(me, 'Citizen');
  check('paying the cost untaps that creature and taps the Fountain', !giant.tapped && hf.tapped);
  check('"Create a 1/1 green and white Citizen creature token"', cit.length === 1 && pt(cit[0]) === '1/1' && cit[0].def.colors.slice().sort().join('') === 'GW' && cit[0].home.isCreature(cit[0]), cit.map(o => [pt(o), o.def.colors]));
  check('an opponent\'s tapped creature is never untapped by it', opElf.tapped);
  // second ability: two tapped creatures
  for (const p of pl) p.tapped = false; hf.tapped = false; giant.tapped = true; me.dirty();
  check('{W}{W} … untap two: not with only one tapped creature', !me.activatable(hf, hf.def.activated[1]));
  elf.tapped = true; me.dirty();
  const hand0 = me.you.hand.length, i1 = me.activatable(hf, hf.def.activated[1]);
  check('with two it can; the cost is {W}{W} and {T}', !!i1 && i1.cost.mv === 2, i1 && i1.cost);
  activate(t, me, hf, 1);
  check('both creatures are untapped as the cost is paid', !giant.tapped && !elf.tapped);
  check('"Draw a card"', me.you.hand.length === hand0 + 1, me.you.hand.length - hand0);
  // third: fifteen
  for (const p of pl) p.tapped = false; hf.tapped = false; me.dirty();
  const many = []; for (let i = 0; i < 13; i++) { const o = me.createToken(sim.cards.tokenDef({ name: 'Soldier', types: 'Creature — Soldier', pt: '1/1' }), {}); o.tapped = true; many.push(o); }
  giant.tapped = true; me.dirty();
  check('{W}{W}{W}{W}{W} … untap fifteen: not with fourteen tapped creatures', !me.activatable(hf, hf.def.activated[2]));
  elf.tapped = true; me.dirty();
  const i2 = me.activatable(hf, hf.def.activated[2]);
  check('with fifteen it can; the cost is five {W}', !!i2 && i2.cost.mv === 5 && i2.extra.untapOthers.length === 15, i2 && i2.cost);
  activate(t, me, hf, 2);
  check('"You win the game"', t.over && t.winner === me, [t.over, t.winner && t.winner.name]);
  check('the fifteen were untapped', many.every(o => !o.tapped) && !giant.tapped && !elf.tapped);
  check('nothing skipped for Halo Fountain', !skipsOf(me, 'Halo Fountain').length, skipsOf(me, 'Halo Fountain'));
}

// ───────────────────────────── Eldrazi Monument ─────────────────────────────
console.log('Eldrazi Monument — "Creatures you control get +1/+1 and have flying and indestructible. / At the beginning of your upkeep, sacrifice a creature. If you can\'t, sacrifice this artifact."');
{
  const { t, g, put } = pod([['Eldrazi Monument', 'Llanowar Elves', 'Hill Giant'], ['Memnite', 'Lightning Bolt']]);
  const [me, op] = g; lands(op, put, 'Mountain', 2);
  const mon = put(me, 'Eldrazi Monument'), elf = put(me, 'Llanowar Elves'), giant = put(me, 'Hill Giant'), opm = put(op, 'Memnite');
  check('"Creatures you control get +1/+1": Elves 2/2, Giant 4/4', pt(elf) === '2/2' && pt(giant) === '4/4', [pt(elf), pt(giant)]);
  check('"…and have flying and indestructible"', kw(elf, 'flying') && kw(elf, 'indestructible') && kw(giant, 'flying') && kw(giant, 'indestructible'));
  check('an opponent\'s creature gets none of it', pt(opm) === '1/1' && !kw(opm, 'flying') && !kw(opm, 'indestructible'));
  cast(t, op, put, 'Lightning Bolt', elf); resolveAll(t, op);
  check('indestructible: 3 damage to the 2/2 Elves does not destroy them', elf.zone === 'battlefield', elf.zone);
  elf.damage = 0;
  t.active = me; me.emit('upkeep'); resolveAll(t, me);
  const left = [elf, giant].filter(o => o.zone === 'battlefield');
  check('"At the beginning of your upkeep, sacrifice a creature": one of the two is sacrificed (indestructible does not stop it)', left.length === 1, left.map(o => o.def.name));
  check('…and the Monument stays', mon.zone === 'battlefield');
  t.active = op; op.emit('upkeep'); resolveAll(t, op);
  check('an opponent\'s upkeep does not trigger it', [elf, giant].filter(o => o.zone === 'battlefield').length === 1 && mon.zone === 'battlefield');
  t.active = me; me.emit('upkeep'); resolveAll(t, me);
  check('the second upkeep: the last creature is sacrificed, the Monument stays', ![elf, giant].some(o => o.zone === 'battlefield') && mon.zone === 'battlefield');
  t.active = me; me.emit('upkeep'); resolveAll(t, me);
  check('"If you can\'t, sacrifice this artifact": with no creature, the Monument is sacrificed', mon.zone === 'graveyard', mon.zone);
  check('nothing skipped for Eldrazi Monument', !skipsOf(me, 'Eldrazi Monument').length, skipsOf(me, 'Eldrazi Monument'));
}

// ───────────────────────────── Ojer Taq, Deepest Foundation ─────────────────────────────
console.log('Ojer Taq, Deepest Foundation — "Vigilance / If one or more creature tokens would be created under your control, three times that many of those tokens are created instead. / When Ojer Taq dies, return it to the battlefield tapped and transformed under its owner\'s control. // Temple of Civilization: {T}: Add {W}. / {2}{W}, {T}: Transform this land. Activate only if you attacked with three or more creatures this turn and only as a sorcery."');
{
  const { t, g, put } = pod([['Ojer Taq, Deepest Foundation', 'Raise the Alarm', 'Strike It Rich', 'Parallel Lives', 'Secure the Wastes', 'Llanowar Elves', 'Elvish Mystic', 'Hill Giant'], ['Raise the Alarm', 'Lightning Bolt']]);
  const [me, op] = g; lands(me, put, 'Plains', 6); lands(me, put, 'Mountain', 2); lands(op, put, 'Plains', 2);
  const oj = put(me, 'Ojer Taq, Deepest Foundation');
  check('Ojer Taq is a 6/6 with vigilance', pt(oj) === '6/6' && kw(oj, 'vigilance'), [pt(oj), [...oj.home.chars(oj).keywords]]);
  cast(t, me, put, 'Raise the Alarm'); resolveAll(t, me);
  check('"three times that many of those tokens": Raise the Alarm (two Soldiers) makes six', tokens(me, 'Soldier').length === 6, tokens(me, 'Soldier').length);
  cast(t, me, put, 'Strike It Rich'); resolveAll(t, me);
  check('only creature tokens: a Treasure is still one Treasure (it was tripled before this fix)', tokens(me, 'Treasure').length === 1, tokens(me, 'Treasure').length);
  cast(t, op, put, 'Raise the Alarm'); resolveAll(t, op);
  check('only under your control: an opponent\'s Raise the Alarm makes two', tokens(op, 'Soldier').length === 2, tokens(op, 'Soldier').length);
  put(me, 'Parallel Lives');
  for (const o of me.bf) if (o.def.isLand) o.tapped = false;
  const x0 = tokens(me, 'Warrior').length;
  me.pilot.choosePayX = () => 1; me.pilot.chooseX = () => 1;
  const sw = put(me, 'Secure the Wastes', 'hand'), si = me.castable(sw, 'hand');
  if (si) { si.x = 1; me.cast(sw, Object.assign(si, { x: 1 })); resolveAll(t, me); }
  const made = tokens(me, 'Warrior').length - x0;
  check('with Parallel Lives too (twice that many): one Warrior becomes six (1 × 2 × 3, 616.1 in either order)', made === 6, made);
  // dies → returns tapped, transformed
  me.move(oj, 'graveyard'); resolveAll(t, me);
  const temple = me.bf.find(o => /Temple of Civilization/.test(o.def.name));
  check('"When Ojer Taq dies, return it to the battlefield tapped and transformed": Temple of Civilization, tapped, a land', !!temple && temple.tapped && temple.def.isLand && !me.isCreature(temple), temple && [temple.def.name, temple.tapped]);
  cast(t, me, put, 'Raise the Alarm'); // (only one copy: this does nothing if already used)
  const s0 = tokens(me, 'Citizen').length;
  // the land face: {T}: Add {W}
  temple.tapped = false; me.dirty();
  const mrec = temple.def.manaAbilities && temple.def.manaAbilities.length;
  check('Temple: "{T}: Add {W}" is a mana ability of the land', !!mrec && me.sources().some(s => s.obj === temple && /W/.test(String(s.colors || s.units || s.unit || s.c || JSON.stringify(s)))), me.sources().filter(s => s.obj === temple).map(s => JSON.stringify(Object.keys(s))));
  const tr = temple.def.activated.find(r => /transform this land/i.test(r.a.text || ''));
  for (const o of me.bf) if (o.def.isLand) o.tapped = false; me.dirty();
  t.active = me; me.phase = 'main1';
  check('the transform ability can\'t be activated before you attacked with three creatures', !me.activatable(temple, tr));
  const atk = me.bf.filter(o => me.isCreature(o)).slice(0, 2); sick0(me);
  attackWith(t, me, atk.map(a => [a, op]));
  for (const o of me.bf) if (o.def.isLand) o.tapped = false; me.dirty();
  check('…nor after attacking with only two', !me.activatable(temple, tr), atk.length);
  // a later combat this turn, with three more
  const atk2 = me.bf.filter(o => me.isCreature(o) && !o.tapped).slice(0, 3); sick0(me);
  attackWith(t, me, atk2.map(a => [a, op]));
  for (const o of me.bf) if (o.def.isLand) o.tapped = false; me.dirty();
  me.phase = 'combat'; me.combat = { attackers: [] };
  check('"only as a sorcery": not during combat', !me.activatable(temple, tr));
  me.combat = null; me.phase = 'main2';
  t.active = op;
  check('not on another player\'s turn', !me.activatable(temple, tr));
  t.active = me;
  const ti = me.activatable(temple, tr);
  check('after attacking with three or more creatures this turn, in your main phase: it can be activated ({2}{W})', !!ti && ti.cost.mv === 3, ti && ti.cost);
  if (ti) { me.activate(temple, tr, ti); me.flush(); t.run(); resolveAll(t, me); }
  check('"Transform this land": it is Ojer Taq again, a 6/6 creature', /^Ojer Taq/.test(temple.def.name) && me.isCreature(temple) && pt(temple) === '6/6', [temple.def.name, pt(temple)]);
  check('nothing skipped for Ojer Taq', !skipsOf(me, 'Ojer Taq, Deepest Foundation').length, skipsOf(me, 'Ojer Taq, Deepest Foundation'));
}

// ───────────────────────────── Rootborn Defenses ─────────────────────────────
console.log('Rootborn Defenses — "Populate. Creatures you control gain indestructible until end of turn."');
{
  const { t, g, put } = pod([['Rootborn Defenses', 'Raise the Alarm', 'Llanowar Elves', 'Hill Giant'], ['Raise the Alarm', 'Memnite']]);
  const [me, op] = g; lands(me, put, 'Plains', 5); lands(op, put, 'Plains', 2);
  const elf = put(me, 'Llanowar Elves');
  cast(t, me, put, 'Raise the Alarm'); resolveAll(t, me);
  cast(t, op, put, 'Raise the Alarm'); resolveAll(t, op);
  const opm = put(op, 'Memnite');
  const before = tokens(me, 'Soldier').slice();
  // the person (or AI) chooses which token: steer to a pumped one to see the copy uses copiable values only
  me.addCounter(before[0], '+1/+1', 2); me.dirty();
  const r = cast(t, me, put, 'Rootborn Defenses', before[0]);
  resolveAll(t, me);
  const offered = { c: r.seen.copy || [], why: 'populate' };
  const after = tokens(me, 'Soldier');
  const fresh = after.filter(o => !before.includes(o));
  check('it costs {2}{W} and resolves', r.info && r.info.cost.mv === 3, r.info && r.info.cost);
  check('"Populate": choose a creature token you control — only yours are offered (not Llanowar Elves, not the opponent\'s tokens)', offered && offered.why === 'populate' && offered.c.length === 2 && offered.c.every(o => before.includes(o)), offered && offered.c.map(o => o.def.name + '@' + (o.home === me ? 'me' : 'op')));
  check('…and create a token that\'s a copy of it: one more Soldier, 1/1 white (the counters are not copied, 707.2)', fresh.length === 1 && pt(fresh[0]) === '1/1' && fresh[0].isToken && (fresh[0].def.colors || []).join('') === 'W', fresh.map(o => [pt(o), o.def.colors]));
  check('"Creatures you control gain indestructible until end of turn": Elves, the Soldiers and the new copy', [elf, ...after].every(o => kw(o, 'indestructible')), [elf, ...after].map(o => kw(o, 'indestructible')));
  check('an opponent\'s creatures do not', !kw(opm, 'indestructible') && tokens(op, 'Soldier').every(o => !kw(o, 'indestructible')));
  me.endTurn ? me.endTurn() : null;
  check('nothing skipped for Rootborn Defenses', !skipsOf(me, 'Rootborn Defenses').length, skipsOf(me, 'Rootborn Defenses'));
}
{
  // no creature token: populate does nothing (701.36b); indestructible still applies
  const { t, g, put } = pod([['Rootborn Defenses', 'Llanowar Elves'], ['Raise the Alarm']]);
  const [me, op] = g; lands(me, put, 'Plains', 3); lands(op, put, 'Plains', 2);
  const elf = put(me, 'Llanowar Elves');
  cast(t, op, put, 'Raise the Alarm'); resolveAll(t, op);
  cast(t, me, put, 'Rootborn Defenses'); resolveAll(t, me);
  check('with no creature token of yours, populate makes nothing (an opponent\'s token is never copied)', !me.bf.some(o => o.isToken) && tokens(op, 'Soldier').length === 2);
  check('…and your creatures still gain indestructible', kw(elf, 'indestructible'));
}
{
  // with Ojer Taq: the populate copy is a creature token you create, so three are created
  const { t, g, put } = pod([['Rootborn Defenses', 'Raise the Alarm', 'Ojer Taq, Deepest Foundation'], ['Memnite']]);
  const [me] = g; lands(me, put, 'Plains', 5);
  cast(t, me, put, 'Raise the Alarm'); resolveAll(t, me);
  put(me, 'Ojer Taq, Deepest Foundation');
  cast(t, me, put, 'Rootborn Defenses'); resolveAll(t, me);
  check('populate with Ojer Taq out: three copies of the Soldier (2 → 5)', tokens(me, 'Soldier').length === 5, tokens(me, 'Soldier').length);
}

{
  // Ojer Taq enters transformed (712.14): it is never a creature entering, so Champion of Lambholt gets no counter
  const { t, g, put } = pod([['Ojer Taq, Deepest Foundation', 'Champion of Lambholt'], ['Lightning Bolt']]);
  const [me] = g;
  const ch = put(me, 'Champion of Lambholt'); const oj = put(me, 'Ojer Taq, Deepest Foundation'); resolveAll(t, me);
  const c0 = ctr(ch);
  me.move(oj, 'graveyard'); resolveAll(t, me);
  check('it returns as Temple of Civilization, tapped, without ever entering as a creature: Champion gets no counter', /Temple/.test(oj.def.name) && oj.tapped && ctr(ch) === c0, [oj.def.name, oj.tapped, c0, ctr(ch)]);
  me.move(oj, 'graveyard'); resolveAll(t, me);
  check('the land going to the graveyard is not Ojer Taq dying: it stays in the graveyard', oj.zone === 'graveyard', oj.zone);
}

// ───────────── other cards the new patterns reach (PROCESS.md: at least three per pattern) ─────────────
console.log('Populate on other cards: Sundering Growth, Trostani, Selesnya\'s Voice');
{
  const { t, g, put } = pod([['Sundering Growth', "Trostani, Selesnya's Voice", 'Raise the Alarm', 'Sol Ring'], ['Sol Ring']]);
  const [me, op] = g; lands(me, put, 'Plains', 6); lands(me, put, 'Forest', 4);
  cast(t, me, put, 'Raise the Alarm'); resolveAll(t, me);
  const ring = put(op, 'Sol Ring');
  cast(t, me, put, 'Sundering Growth', ring); resolveAll(t, me);
  check('Sundering Growth: "Destroy target artifact or enchantment, then populate": the Sol Ring is destroyed and a third Soldier made', ring.zone === 'graveyard' && tokens(me, 'Soldier').length === 3, [ring.zone, tokens(me, 'Soldier').length]);
  const tr = put(me, "Trostani, Selesnya's Voice"); tr.sick = false;
  const rec = tr.def.activated.find(r => /populate/i.test(r.a.text || ''));
  const ti = rec && me.activatable(tr, rec);
  if (ti) { me.activate(tr, rec, ti); me.flush(); t.run(); resolveAll(t, me); }
  check('Trostani: "{1}{G}{W}, {T}: Populate": a fourth Soldier', !!ti && tokens(me, 'Soldier').length === 4, tokens(me, 'Soldier').length);
  check('nothing skipped for either', !skipsOf(me, 'Sundering Growth').length && !skipsOf(me, "Trostani, Selesnya's Voice").length);
}
console.log('"Return it to the battlefield tapped and transformed" on other cards: Ojer Axonil, Aclazotz, Ojer Kaslem');
for (const [name, back] of [['Ojer Axonil, Deepest Might', 'Temple of Power'], ['Aclazotz, Deepest Betrayal', 'Temple of the Dead'], ['Ojer Kaslem, Deepest Growth', 'Temple of Cultivation']]) {
  const { t, g, put } = pod([[name, 'Champion of Lambholt'], ['Memnite']]);
  const [me] = g;
  const ch = put(me, 'Champion of Lambholt'), o = put(me, name); resolveAll(t, me);
  const c0 = ctr(ch);
  me.move(o, 'graveyard'); resolveAll(t, me);
  check(name + ': returns as ' + back + ', tapped, a land, never entering as a creature (Champion: no counter)', o.zone === 'battlefield' && o.def.name === back && o.tapped && !me.isCreature(o) && ctr(ch) === c0, [o.zone, o.def.name, o.tapped, ctr(ch) - c0]);
  me.move(o, 'graveyard'); resolveAll(t, me);
  check(name + ': the land put into the graveyard stays there', o.zone === 'graveyard', o.zone);
}
console.log('"Activate only if you attacked with N or more creatures this turn": Minas Tirith');
{
  const { t, g, put } = pod([['Minas Tirith', 'Llanowar Elves', 'Elvish Mystic'], ['Memnite']]);
  const [me, op] = g; lands(me, put, 'Plains', 2);
  const mt = put(me, 'Minas Tirith'); mt.tapped = false;
  const rec = mt.def.activated.find(r => /draw a card/i.test(r.a.text || ''));
  check('Minas Tirith: not before attacking', !me.activatable(mt, rec));
  const a = [put(me, 'Llanowar Elves'), put(me, 'Elvish Mystic')]; sick0(me);
  attackWith(t, me, a.map(x => [x, op]));
  for (const o of me.bf) if (o.def.isLand) o.tapped = false; me.dirty();
  const h0 = me.you.hand.length, mi = me.activatable(mt, rec);
  if (mi) { me.activate(mt, rec, mi); me.flush(); t.run(); resolveAll(t, me); }
  check('…after attacking with two: activatable, draws a card', !!mi && me.you.hand.length === h0 + 1, me.you.hand.length - h0);
}
console.log('Static "prevent all damage to … you control": Inner Sanctum (read), Dolmen Gate and Iroas (attacking only: not this path)');
{
  const { t, g, put } = pod([['Inner Sanctum', 'Llanowar Elves', 'Dolmen Gate', 'Iroas, God of Victory'], ['Lightning Bolt', 'Memnite']]);
  const [me, op] = g; lands(op, put, 'Mountain', 1);
  const is = put(me, 'Inner Sanctum'), elf = put(me, 'Llanowar Elves'), opm = put(op, 'Memnite');
  cast(t, op, put, 'Lightning Bolt', elf); resolveAll(t, op);
  check('Inner Sanctum: "Prevent all damage that would be dealt to creatures you control": the Bolt does nothing to the Elves', elf.zone === 'battlefield' && !(elf.damage > 0), [elf.zone, elf.damage]);
  check('…not to an opponent\'s creature', !me.staticShield(opm, false) && !op.staticShield(opm, false));
  me.move(is, 'graveyard'); me.flush();
  put(me, 'Dolmen Gate'); put(me, 'Iroas, God of Victory');
  check('Dolmen Gate and Iroas ("attacking creatures you control") are not read by this path: a creature not attacking is not shielded', !me.staticShield(elf, true) && !me.staticShield(elf, false));
  elf.attacking = true;
  check('…their own path still prevents damage to an attacking creature', t.prevents(op, opm, me, elf) === true);
  elf.attacking = false;
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
