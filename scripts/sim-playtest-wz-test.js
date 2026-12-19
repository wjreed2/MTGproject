#!/usr/bin/env node
'use strict';
// engine2/sim (WZ): the house edhrec-wilhelt-zombies deck, card by card. Each card that was "unproven" in the strict deck
// check is played here sentence by sentence through the kernel at a small table, asserting what its Oracle text says (no
// DB; `npm test`). Rows + CardIRs: scripts/fixtures/playtest-cards-wz.json (then playtest-cards.json for the rest).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const F = require('../engine2/sim/filter');
const fx = require('./fixtures/playtest-cards-wz.json').cards.concat(require('./fixtures/playtest-cards.json').cards);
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

console.log('module: WZ (Wilhelt zombies house deck)');

const resolveAll = (t, g) => { for (const x of t.games) x.flush(); t.settle(); t.run(); for (const x of t.games) x.flush(); };
const sick0 = g => { for (const o of g.bf) o.sick = false; };
const creatures = g => g.bf.filter(o => g.isCreature(o)).map(o => o.def.name).sort();

// ───────────────────────────── Poppet Stitcher // Poppet Factory ─────────────────────────────
console.log('Poppet Stitcher — "Whenever you cast an instant or sorcery spell, create a 2/2 black Zombie creature token with decayed. / At the beginning of your upkeep, if you control three or more creature tokens, you may transform this creature." // Poppet Factory — "Creature tokens you control lose all abilities and have base power and toughness 3/3. / At the beginning of your upkeep, you may transform this artifact."');
{
  const { t, g, put } = pod([['Poppet Stitcher', 'Opt x3', 'Diregraf Ghoul'], ['Memnite']]);
  const [me, op] = g; lands(me, put, 'Island', 4);
  const ps = put(me, 'Poppet Stitcher'); me.flush();
  const upkeep = () => { const was = t.active, ph = me.phase; t.active = me; me.phase = 'upkeep'; me.emit('upkeep', {}); resolveAll(t, me); me.phase = ph; t.active = was; };
  // two tokens: the intervening if is false, no transform
  for (let k = 0; k < 2; k++) cast(t, me, put, 'Opt');
  const zt = tokens(me);
  check('each instant cast makes a 2/2 black Zombie token with decayed', zt.length === 2 && zt.every(o => pt(o) === '2/2' && o.def.subLc.includes('zombie') && (o.def.colors || []).includes('B') && me.hasKw(o, 'decayed')), zt.map(o => [o.def.name, pt(o), [...me.chars(o).keywords]]));
  upkeep();
  check('upkeep with two creature tokens: it does not transform', ps.def.name === 'Poppet Stitcher');
  cast(t, me, put, 'Opt');
  check('a third Opt: a third token', tokens(me).length === 3);
  let asked = 0; me.pilot.chooseMay = () => { asked++; return false; };
  upkeep();
  check('three tokens, "you may" declined: asked once, still Poppet Stitcher', asked === 1 && ps.def.name === 'Poppet Stitcher', asked);
  me.pilot.chooseMay = () => true;
  upkeep();
  check('three tokens, accepted: it transforms into Poppet Factory, once (the Factory face does not trigger in the same upkeep)', ps.def.name === 'Poppet Factory' && logOf(me).filter(l => /transforms into/.test(l)).length === 1, logOf(me).filter(l => /transforms/.test(l)));
  me.sba();
  const ts = tokens(me);
  check('Factory: creature tokens you control are 3/3 and have no abilities (decayed gone)', ts.length === 3 && ts.every(o => pt(o) === '3/3' && !me.hasKw(o, 'decayed') && me.chars(o).keywords.size === 0), ts.map(o => [pt(o), [...me.chars(o).keywords]]));
  check('they are still black Zombie creature tokens', ts.every(o => o.isToken && me.isCreature(o) && F.hasSub(me, o, 'zombie') && (o.def.colors || []).includes('B')));
  const gh = put(me, 'Diregraf Ghoul'); me.sba();
  check('a nontoken creature is untouched', pt(gh) === '2/2' && !gh.blank, pt(gh));
  // decayed gone: a token can block
  { const mm = put(op, 'Memnite'); const was = me.blockOk; check('decayed gone: a token can block ("can\'t block" left with the ability)', t.canBlock(me, ts[0], op, mm) === true, t.canBlock(me, ts[0], op, mm)); }
  // a +1/+1 counter still adds (layer 7c/7d after the 7b base)
  me.addCounter(ts[0], '+1/+1', 1); me.sba();
  check('a +1/+1 counter on a token: 4/4 (base 3/3 + counter)', pt(ts[0]) === '4/4', pt(ts[0]));
  // a token made while the Factory is out is 3/3 too
  ps.tapped = false;
  upkeep();
  check('Factory upkeep, accepted: it transforms back into Poppet Stitcher', ps.def.name === 'Poppet Stitcher');
  me.sba();
  check('the Factory gone: tokens are 2/2 with decayed again (one 3/3 with its counter)', tokens(me).filter(o => !o.counters || !o.counters['+1/+1']).every(o => pt(o) === '2/2' && me.hasKw(o, 'decayed')) && pt(ts[0]) === '3/3', tokens(me).map(o => [pt(o), [...me.chars(o).keywords]]));
  check('nothing skipped', !skipsOf(me, 'Poppet Stitcher').length && !skipsOf(me, 'Poppet Factory').length, [skipsOf(me, 'Poppet Stitcher'), skipsOf(me, 'Poppet Factory')]);
}

// ───────────────────────────── Empty the Laboratory ─────────────────────────────
console.log('Empty the Laboratory — "Sacrifice X Zombies, then reveal cards from the top of your library until you reveal a number of Zombie creature cards equal to the number of Zombies sacrificed this way. Put those cards onto the battlefield and the rest on the bottom of your library in a random order."');
{
  const { t, g, put } = pod([['Empty the Laboratory', 'Diregraf Ghoul', 'Gravecrawler', 'Walking Corpse', 'Carrion Feeder', 'Death Baron', 'Cryptbreaker', 'Memnite', 'Opt'], ['Memnite']]);
  const [me] = g; lands(me, put, 'Island', 6);
  const z1 = put(me, 'Diregraf Ghoul'), z2 = put(me, 'Gravecrawler'), mm = put(me, 'Memnite');
  // library, top first: Opt, Walking Corpse, Island, Carrion Feeder, Death Baron, Cryptbreaker, then the rest
  const pick = n => me.you.library.find(o => o.def.name === n);
  const top = ['Opt', 'Walking Corpse', 'Island', 'Carrion Feeder', 'Death Baron', 'Cryptbreaker'].map(pick);
  me.you.library = top.concat(me.you.library.filter(o => !top.includes(o)));
  const libN = me.you.library.length;
  const r = cast(t, me, put, 'Empty the Laboratory');
  check('X is 2 (two Zombies to sacrifice; the AI pays no more X than that): cost {2}{U}{U}', r.info && r.info.x === 2, r.info && r.info.x);
  check('"Sacrifice X Zombies": both Zombies are in the graveyard; Memnite (not a Zombie) stays', z1.zone === 'graveyard' && z2.zone === 'graveyard' && mm.zone === 'battlefield');
  check('"until you reveal [2] Zombie creature cards … Put those cards onto the battlefield": Walking Corpse and Carrion Feeder', creatures(me).join() === ['Carrion Feeder', 'Memnite', 'Walking Corpse'].join(), creatures(me));
  check('Death Baron and Cryptbreaker (not revealed) are still in the library, now on top', me.you.library[0].def.name === 'Death Baron' && me.you.library[1].def.name === 'Cryptbreaker', me.you.library.slice(0, 2).map(o => o.def.name));
  const bottom = me.you.library.slice(-2).map(o => o.def.name).sort();
  check('"the rest on the bottom of your library": Opt and the Island are the bottom two', bottom.join() === 'Island,Opt', bottom);
  check('library size: minus the two put onto the battlefield (and the spell itself, taken from it to cast)', me.you.library.length === libN - 3, [me.you.library.length, libN]);
  check('nothing skipped', !skipsOf(me, 'Empty the Laboratory').length, skipsOf(me, 'Empty the Laboratory'));
}
{
  // X = 0 with no Zombies: the AI does not cast it; the rules let X be 0 (the person may): nothing revealed
  const { t, g, put } = pod([['Empty the Laboratory', 'Memnite'], ['Memnite']]);
  const [me] = g; lands(me, put, 'Island', 4);
  const o = put(me, 'Empty the Laboratory', 'hand');
  check('no Zombies: the AI does not cast it', !me.castable(o, 'hand'));
}
{
  // random order: two runs with different seeds put the rest in different orders sometimes; here: the rest is a permutation
  const { t, g, put } = pod([['Empty the Laboratory', 'Diregraf Ghoul', 'Walking Corpse', 'Opt', 'Memnite', 'Llanowar Elves', 'Fatal Push'], ['Memnite']]);
  const [me] = g; lands(me, put, 'Island', 6); put(me, 'Diregraf Ghoul');
  const pick = n => me.you.library.find(o => o.def.name === n);
  const top = ['Opt', 'Memnite', 'Llanowar Elves', 'Fatal Push', 'Walking Corpse'].map(pick);
  me.you.library = top.concat(me.you.library.filter(o => !top.includes(o)));
  let shuffled = 0; const sh0 = me.shuffle.bind(me); me.shuffle = a => { shuffled++; return sh0(a); };
  cast(t, me, put, 'Empty the Laboratory');
  check('one Zombie sacrificed: the first Zombie creature card (Walking Corpse, fifth) is put onto the battlefield', creatures(me).includes('Walking Corpse'));
  check('"in a random order": the four others go to the bottom shuffled (a random order, 401.4)', shuffled >= 1 && me.you.library.slice(-4).map(o => o.def.name).sort().join() === ['Fatal Push', 'Llanowar Elves', 'Memnite', 'Opt'].join(), me.you.library.slice(-4).map(o => o.def.name));
}

// ───────────────────────────── Crowded Crypt ─────────────────────────────
console.log('Crowded Crypt — "{T}: Add {B}. / Whenever a creature you control dies, put a corpse counter on this artifact. / {4}{B}{B}, {T}, Sacrifice this artifact: Create a 2/2 black Zombie creature token with decayed for each corpse counter on this artifact."');
{
  const { t, g, put } = pod([['Crowded Crypt', 'Diregraf Ghoul', 'Gravecrawler', 'Memnite'], ['Llanowar Elves']]);
  const [me, op] = g; lands(me, put, 'Swamp', 6);
  const cc = put(me, 'Crowded Crypt'); me.flush();
  check('"{T}: Add {B}": it is a mana ability making B', cc.def.manaAbilities.length === 1 && /add \{b\}/i.test(cc.def.manaAbilities[0].a.text || ''), cc.def.manaAbilities.map(r => r.a.text));
  const a = put(me, 'Diregraf Ghoul'), b = put(me, 'Memnite'), el = put(op, 'Llanowar Elves');
  me.destroy(a); me.destroy(b); resolveAll(t, me);
  check('two of your creatures die: two corpse counters', ctr(cc, 'corpse') === 2, cc.counters);
  op.destroy(el); resolveAll(t, me); for (const x of g) x.flush(); t.settle(); t.run();
  check("an opponent's creature dying adds none", ctr(cc, 'corpse') === 2, cc.counters);
  const r = activate(t, me, cc, 0);
  check('{4}{B}{B}, {T}, sacrifice it: two 2/2 black Zombie tokens with decayed (the counters it had as it left, 608.2h)', !!r && cc.zone === 'graveyard' && tokens(me).length === 2 && tokens(me).every(o => pt(o) === '2/2' && F.hasSub(me, o, 'zombie') && (o.def.colors || []).includes('B') && me.hasKw(o, 'decayed')), tokens(me).map(o => [o.def.name, pt(o)]));
  check('nothing skipped', !skipsOf(me, 'Crowded Crypt').length, skipsOf(me, 'Crowded Crypt'));
}
{
  const { t, g, put } = pod([['Crowded Crypt'], ['Memnite']]);
  const [me] = g; lands(me, put, 'Swamp', 6);
  const cc = put(me, 'Crowded Crypt'); me.flush();
  activate(t, me, cc, 0);
  check('no corpse counters: sacrificed for no tokens', tokens(me).length === 0);
}

// ───────────────────────────── Dreadhorde Invasion ─────────────────────────────
console.log('Dreadhorde Invasion — "At the beginning of your upkeep, you lose 1 life and amass Zombies 1. / Whenever a Zombie token you control with power 6 or greater attacks, it gains lifelink until end of turn."');
{
  const { t, g, put } = pod([['Dreadhorde Invasion', 'Death Baron'], ['Memnite']]);
  const [me, op] = g; lands(me, put, 'Swamp', 2);
  put(me, 'Dreadhorde Invasion'); me.flush();
  const upkeep = () => { const was = t.active, ph = me.phase; t.active = me; me.phase = 'upkeep'; me.emit('upkeep', {}); resolveAll(t, me); me.phase = ph; t.active = was; };
  const l0 = me.you.life;
  upkeep();
  const army = me.bf.filter(o => F.hasSub(me, o, 'army'));
  check('upkeep: you lose 1 life', me.you.life === l0 - 1, me.you.life);
  check('amass Zombies 1 with no Army: a 0/0 black Zombie Army token with one +1/+1 counter (1/1)', army.length === 1 && army[0].isToken && F.hasSub(me, army[0], 'zombie') && ctr(army[0]) === 1 && pt(army[0]) === '1/1', army.map(o => [o.def.name, pt(o)]));
  upkeep();
  check('second upkeep: the same Army gets another counter (2/2); still one Army; life down 2', me.bf.filter(o => F.hasSub(me, o, 'army')).length === 1 && ctr(army[0]) === 2 && me.you.life === l0 - 2, [ctr(army[0]), me.you.life]);
  // attack trigger: a Zombie token of power 6 or greater gains lifelink; a 5-power one does not
  me.addCounter(army[0], '+1/+1', 4);   // 6/6
  const big = army[0];
  const small = me.createToken(sim.cards.tokenDef({ name: 'Zombie', types: 'Creature — Zombie', pt: '5/5', colors: ['B'] }));
  sick0(me);
  attackWith(t, me, [[big, op], [small, op]]);
  check('a 6/6 Zombie token attacks: it gains lifelink until end of turn (you gain the damage it dealt)', me.you.life === l0 - 2 + 6, me.you.life);
  check('a 5/5 Zombie token attacking does not (only 6 gained)', !me.hasKw(small, 'lifelink'));
  check('the lifelink lasts until end of turn: the big token still has it after combat', me.hasKw(big, 'lifelink'));
  check('nothing skipped', !skipsOf(me, 'Dreadhorde Invasion').length, skipsOf(me, 'Dreadhorde Invasion'));
}
{
  // a nontoken Zombie with power 6 does not trigger it
  const { t, g, put } = pod([['Dreadhorde Invasion', 'Rotting Regisaur'], ['Memnite']]);
  const [me, op] = g;
  put(me, 'Dreadhorde Invasion'); const rr = put(me, 'Rotting Regisaur'); me.flush(); sick0(me);
  const l0 = me.you.life;
  attackWith(t, me, [[rr, op]]);
  check('a nontoken 7/6 (a Zombie Dinosaur) attacking: no lifelink', me.you.life === l0 && !me.hasKw(rr, 'lifelink'), me.you.life);
}

// ───────────────────────────── Relentless Dead ─────────────────────────────
console.log('Relentless Dead — "Menace / When this creature dies, you may pay {B}. If you do, return it to its owner\'s hand. / When this creature dies, you may pay {X}. If you do, return another target Zombie creature card with mana value X from your graveyard to the battlefield."');
{
  const { t, g, put } = pod([['Relentless Dead', 'Walking Corpse', 'Gravecrawler'], ['Memnite']]);
  const [me] = g; lands(me, put, 'Swamp', 4);
  put(me, 'Walking Corpse', 'graveyard'); put(me, 'Gravecrawler', 'graveyard');
  const rd = put(me, 'Relentless Dead'); me.flush();
  check('menace', me.hasKw(rd, 'menace'));
  me.destroy(rd); resolveAll(t, me);
  check('dies: pays {B}, it returns to its owner\'s hand', rd.zone === 'hand', rd.zone);
  check('pays {X}: X = 2, Walking Corpse (mana value 2, the best it could pay for) returns to the battlefield', creatures(me).includes('Walking Corpse') && logOf(me).some(l => /pays \{2\} \(X=2\)/.test(l)), logOf(me).filter(l => /pays|return/.test(l)));
  check('the mana spent: {B} and {2} of the four Swamps', me.bf.filter(o => o.def.name === 'Swamp' && o.tapped).length === 3, me.bf.filter(o => o.def.name === 'Swamp' && o.tapped).length);
  check('nothing skipped', !skipsOf(me, 'Relentless Dead').length, skipsOf(me, 'Relentless Dead'));
}
{
  // "another": with only itself in the graveyard the second trigger has no target; declining both: it stays in the graveyard
  const { t, g, put } = pod([['Relentless Dead'], ['Memnite']]);
  const [me] = g; lands(me, put, 'Swamp', 3);
  const rd = put(me, 'Relentless Dead'); me.flush();
  let asked = []; me.pilot.chooseMayPay = (gg, ctx, w) => { asked.push(w.mana); return false; };
  me.destroy(rd); resolveAll(t, me);
  check('"another target": it cannot return itself; the {X} trigger has no target, so no {X} is asked', !asked.some(m => /\{\d+\}/.test(m) && m !== '{B}'), asked);
  check('"you may pay {B}" declined: it stays in the graveyard', rd.zone === 'graveyard' && asked.includes('{B}'), [rd.zone, asked]);
}
{
  // X is the target's mana value: a 4-drop target with three lands can't be paid (declined), the card stays
  const { t, g, put } = pod([['Relentless Dead', 'Walking Corpse', 'Death Baron'], ['Memnite']]);
  const [me] = g; lands(me, put, 'Swamp', 2);
  put(me, 'Death Baron', 'graveyard');
  const rd = put(me, 'Relentless Dead'); me.flush();
  let pickedFrom = null; const cc0 = me.pilot.chooseCards; me.pilot.chooseCards = function (gg, cands, n, to) { if (to === 'battlefield') pickedFrom = cands.map(o => o.def.name); return cc0.apply(this, arguments); };
  me.destroy(rd); resolveAll(t, me);
  check('the AI only aims at a Zombie it can pay X for: Death Baron (mana value 3) with two Swamps is not offered', pickedFrom === null || !pickedFrom.includes('Death Baron'), pickedFrom);
  check('Death Baron stays in the graveyard', me.you.graveyard.some(o => o.def.name === 'Death Baron'));
}

// ───────────────────────────── The Scarab God ─────────────────────────────
console.log('The Scarab God — "At the beginning of your upkeep, each opponent loses X life and you scry X, where X is the number of Zombies you control. / {2}{U}{B}: Exile target creature card from a graveyard. Create a token that\'s a copy of it, except it\'s a 4/4 black Zombie. / When The Scarab God dies, return it to its owner\'s hand at the beginning of the next end step."');
{
  const { t, g, put } = pod([['The Scarab God', 'Diregraf Ghoul', 'Walking Corpse x2'], ['Llanowar Elves'], ['Memnite']]);
  const [me, op, th] = g; lands(me, put, 'Island', 2); lands(me, put, 'Swamp', 2);
  const sg = put(me, 'The Scarab God'); put(me, 'Diregraf Ghoul'); put(me, 'Walking Corpse'); me.flush();
  const l1 = op.you.life, l2 = th.you.life, me0 = me.you.life;
  let scried = 0; const k0 = me.pilot.keepOnTop; me.pilot.keepOnTop = function () { scried++; return true; };
  const was = t.active; t.active = me; me.phase = 'upkeep'; me.emit('upkeep', {}); resolveAll(t, me); t.active = was; me.phase = 'main1';
  me.pilot.keepOnTop = k0;
  check('upkeep: X = 2 Zombies you control (The Scarab God is a God, not a Zombie): each opponent loses 2 life; you lose none', op.you.life === l1 - 2 && th.you.life === l2 - 2 && me.you.life === me0, [op.you.life, th.you.life, me.you.life]);
  check('you scry 2 (two cards looked at)', scried === 2, scried);
  // activated: an opponent's creature card from their graveyard
  const el = put(op, 'Llanowar Elves', 'graveyard');
  const r = activate(t, me, sg, 0);
  const cp = tokens(me).find(o => o.def.name === 'Llanowar Elves');
  check('{2}{U}{B}: exile target creature card from a graveyard (an opponent\'s Llanowar Elves)', !!r && el.zone === 'exile', el.zone);
  check('a token copy of it, except a 4/4 black Zombie (707.9b): named Llanowar Elves, a Zombie (not an Elf Druid), 4/4, black only, with its mana ability', !!cp && pt(cp) === '4/4' && F.hasSub(me, cp, 'zombie') && !F.hasSub(me, cp, 'elf') && (cp.def.colors || []).join() === 'B' && cp.def.manaAbilities.length === 1 && cp.isToken, cp && [pt(cp), cp.def.subLc, cp.def.colors]);
  // your own graveyard is a legal choice too ("a graveyard")
  { const wc = put(me, 'Walking Corpse', 'graveyard'); me.you.pool = ['U', 'B', 'B', 'B']; sg.tapped = false; me.dirty();
    let offered = null; const cg = me.pilot.chooseGraveyardTargets; me.pilot.chooseGraveyardTargets = function (gg, cands) { offered = cands.map(o => o.def.name); return cands.filter(o => o === wc); };
    activate(t, me, sg, 0); me.pilot.chooseGraveyardTargets = cg;
    check('"target creature card from a graveyard": your own graveyard\'s cards are offered too; Walking Corpse chosen and copied', !!offered && offered.includes('Walking Corpse') && wc.zone === 'exile' && tokens(me).some(o => o.def.name === 'Walking Corpse' && pt(o) === '4/4'), offered); }
  // dies: back to its owner's hand at the beginning of the next end step (a delayed trigger), not before
  me.destroy(sg); resolveAll(t, me);
  check('it dies: in the graveyard until the end step', sg.zone === 'graveyard');
  t.active = me; me.phase = 'end'; me.emit('end_step', {}); me.runAt(me.endStep); resolveAll(t, me);
  check('at the beginning of the next end step: back in its owner\'s hand (a delayed trigger, via the stack)', sg.zone === 'hand' && logOf(me).some(l => /returns to its owner's hand/.test(l)), sg.zone);
  check('nothing skipped', !skipsOf(me, 'The Scarab God').length, skipsOf(me, 'The Scarab God'));
}
{
  // 400.7: exiled from the graveyard before the end step, it does not return
  const { t, g, put } = pod([['The Scarab God'], ['Memnite']]);
  const [me] = g;
  const sg = put(me, 'The Scarab God'); me.flush();
  me.destroy(sg); resolveAll(t, me);
  me.move(sg, 'exile');
  t.active = me; me.phase = 'end'; me.emit('end_step', {}); me.runAt(me.endStep); resolveAll(t, me);
  check('it left the graveyard before the end step (a new object, 400.7): it stays in exile', sg.zone === 'exile', sg.zone);
}

// ───────────────────────────── Tomb Tyrant ─────────────────────────────
console.log('Tomb Tyrant — "Other Zombies you control get +1/+1. / {2}{B}, {T}, Sacrifice a creature: Return a Zombie creature card at random from your graveyard to the battlefield. Activate only during your turn and only if there are at least three Zombie creature cards in your graveyard."');
{
  const { t, g, put } = pod([['Tomb Tyrant', 'Diregraf Ghoul', 'Gravecrawler', 'Walking Corpse', 'Carrion Feeder', 'Memnite', 'Llanowar Elves'], ['Walking Corpse']]);
  const [me, op] = g; lands(me, put, 'Swamp', 6);
  const tt = put(me, 'Tomb Tyrant'), cf = put(me, 'Carrion Feeder'), el = put(me, 'Llanowar Elves'), owc = put(op, 'Walking Corpse'); me.flush();
  check('"Other Zombies you control get +1/+1": Carrion Feeder 2/2 (from 1/1)', pt(cf) === '2/2', pt(cf));
  check('not itself (3/3), not a non-Zombie (Llanowar Elves 1/1), not an opponent\'s Zombie (2/2)', pt(tt) === '3/3' && pt(el) === '1/1' && pt(owc) === '2/2', [pt(tt), pt(el), pt(owc)]);
  put(me, 'Diregraf Ghoul', 'graveyard'); put(me, 'Gravecrawler', 'graveyard');
  const rec = tt.def.activated[0];
  check('two Zombie creature cards in the graveyard: it can\'t be activated', !me.activatable(tt, rec));
  put(me, 'Walking Corpse', 'graveyard');
  t.active = op; me.phase = 'opp';
  check('three, but on an opponent\'s turn: it can\'t be activated', !me.activatable(tt, rec));
  t.active = me; me.phase = 'combat';
  check('three, during your turn (combat, not a main phase): it can be activated ("during your turn" is not sorcery speed)', !!me.activatable(tt, rec));
  me.phase = 'main1';
  const before = me.you.graveyard.filter(o => o.def.subLc.includes('zombie')).map(o => o.def.name);
  const r = activate(t, me, tt, 0);
  const back = creatures(me).filter(n => before.includes(n));
  check('{2}{B}, {T}, sacrifice a creature: a Zombie creature card from the graveyard is returned to the battlefield', !!r && back.length === 1 && tt.tapped, [back, tt.tapped]);
  check('a creature was sacrificed for it', logOf(me).some(l => /sacrifice /.test(l)));
  check('nothing skipped', !skipsOf(me, 'Tomb Tyrant').length, skipsOf(me, 'Tomb Tyrant'));
}
{
  // "at random": over many seeds each of the three comes back sometimes (nobody chooses)
  const seen = new Set();
  for (let s = 1; s <= 12; s++) {
    const { t, g, put } = pod([['Tomb Tyrant', 'Diregraf Ghoul', 'Gravecrawler', 'Walking Corpse', 'Memnite'], ['Memnite']]);
    const [me] = g; me.rng = sim.mulberry32(s * 7919); lands(me, put, 'Swamp', 4);
    const tt = put(me, 'Tomb Tyrant'); put(me, 'Memnite'); me.flush();
    for (const n of ['Diregraf Ghoul', 'Gravecrawler', 'Walking Corpse']) put(me, n, 'graveyard');
    me.pilot.chooseCards = () => { throw new Error('chosen, not random'); };
    try { activate(t, me, tt, 0); } catch (e) { seen.add('CHOSEN'); }
    for (const n of ['Diregraf Ghoul', 'Gravecrawler', 'Walking Corpse']) if (me.bf.some(o => o.def.name === n)) seen.add(n);
  }
  check('"at random": no one chooses, and each of the three came back in some game', !seen.has('CHOSEN') && seen.size === 3, [...seen]);
}


// ───────────────────────────── the same patterns on other cards (PROCESS.md: three matching cards each) ─────────────────────────────
console.log('shared patterns: reveal until N cards; "for each <kind> counter on this <permanent>"; delayed "return it to its owner\'s hand"; "except it\'s a N/N <colour> <Type>"; "Activate only during your turn"; "At the beginning of …, if …, you may"');
const libTop = (me, names) => { const top = names.map(n => me.you.library.find(o => o.def.name === n)); me.you.library = top.concat(me.you.library.filter(o => !top.includes(o))); return top; };

{
  const { t, g, put } = pod([['Hermit Druid', 'Opt', 'Hill Giant'], ['Memnite']]);
  const [me] = g; lands(me, put, 'Forest', 1);
  const hd = put(me, 'Hermit Druid'); me.flush();
  libTop(me, ['Opt', 'Hill Giant', 'Forest', 'Island']);
  activate(t, me, hd, 0);
  check('Hermit Druid: until a basic land card (Forest, third): the Forest into the hand, Opt and Hill Giant into the graveyard', me.you.hand.some(o => o.def.name === 'Forest') && ['Opt', 'Hill Giant'].every(n => me.you.graveyard.some(o => o.def.name === n)) && me.you.library[0].def.name === 'Island', [me.you.graveyard.map(o => o.def.name), me.you.library[0].def.name]);
}
{
  const { t, g, put } = pod([['Avenging Druid', 'Opt', 'Hill Giant'], ['Memnite']]);
  const [me, op] = g;
  const ad = put(me, 'Avenging Druid'); me.flush(); sick0(me);
  libTop(me, ['Opt', 'Forest', 'Hill Giant']);
  const lands0 = me.bf.filter(o => o.def.isLand).length;
  attackWith(t, me, [[ad, op]]);
  check('Avenging Druid: deals damage to an opponent, reveal until a land card: the Forest onto the battlefield, Opt into the graveyard, Hill Giant on top', me.bf.filter(o => o.def.isLand).length === lands0 + 1 && me.you.graveyard.some(o => o.def.name === 'Opt') && me.you.library[0].def.name === 'Hill Giant', [me.you.graveyard.map(o => o.def.name), me.you.library[0].def.name]);
}
{
  const { t, g, put } = pod([['Assemble the Legion'], ['Memnite']]);
  const [me] = g; put(me, 'Assemble the Legion'); me.flush();
  const up = () => { t.active = me; me.phase = 'upkeep'; me.emit('upkeep', {}); resolveAll(t, me); me.phase = 'main1'; };
  up(); up();
  check('Assemble the Legion: "for each muster counter on this enchantment": 1 then 2 Soldiers (3)', tokens(me).length === 3, tokens(me).length);
}


{
  // delayed "return it / that card to its owner's hand at the beginning of the next end step" on other cards
  const { t, g, put } = pod([['Liesa, Forgotten Archangel', 'Hill Giant', 'Rienne, Angel of Rebirth', 'The Locust God'], ['Memnite']]);
  const [me] = g;
  put(me, 'Liesa, Forgotten Archangel'); const hg = put(me, 'Hill Giant'); me.flush();
  me.destroy(hg); resolveAll(t, me);
  t.active = me; me.phase = 'end'; me.emit('end_step', {}); me.runAt(me.endStep); resolveAll(t, me);
  check('…at the next end step "return that card to its owner\'s hand": Hill Giant in hand', hg.zone === 'hand', hg.zone);
  me.phase = 'main1';
  const lg = put(me, 'The Locust God'); me.flush(); me.destroy(lg); resolveAll(t, me);
  t.active = me; me.phase = 'end'; me.emit('end_step', {}); me.runAt(me.endStep); resolveAll(t, me);
  check('The Locust God dies: back in its owner\'s hand at the next end step', lg.zone === 'hand', lg.zone);
}
{
  const { t, g, put } = pod([['Rienne, Angel of Rebirth', 'The Locust God'], ['Memnite']]);
  const [me] = g; put(me, 'Rienne, Angel of Rebirth'); const lg = put(me, 'The Locust God'); me.flush();
  me.destroy(lg); resolveAll(t, me);
  t.active = me; me.phase = 'end'; me.emit('end_step', {}); me.runAt(me.endStep); resolveAll(t, me);
  check('Rienne: another multicoloured creature (The Locust God) dies: back in hand at the next end step', lg.zone === 'hand', lg.zone);
}

{
  // "Activate only during your turn": any time in your turn, never in another's
  const { t, g, put } = pod([['Sanctum of Eternity', 'Hoofprints of the Stag'], ['Memnite']]);
  const [me, op] = g; lands(me, put, 'Plains', 4);
  const sa = put(me, 'Sanctum of Eternity'), hp = put(me, 'Hoofprints of the Stag'); me.flush(); hp.counters = { hoofprint: 4 };
  const recS = sa.def.activated[0], recH = hp.def.activated.find(r => /hoofprint counters/i.test(r.a.text || ''));
  t.active = me; me.phase = 'combat';
  const sOk = !!me.activatable(sa, recS), hOk = !!me.activatable(hp, recH);
  t.active = op; me.phase = 'opp';
  const sNo = !me.activatable(sa, recS), hNo = !me.activatable(hp, recH);
  check('Hoofprints of the Stag: during your combat yes, on an opponent\'s turn no', hOk && hNo, [hOk, hNo]);
  check('Sanctum of Eternity: on an opponent\'s turn no (your turn: only with a commander of yours to target)', sNo, [sOk, sNo]);
}
{
  const { t, g, put } = pod([['M.O.D.O.K.'], ['Memnite']]);
  const [me, op] = g; const mo = put(me, 'M.O.D.O.K.'); me.flush();
  const rec = mo.def.activated.find(r => /connive/i.test(r.a.text || ''));
  t.active = me; me.phase = 'combat'; const yes = !!(rec && me.activatable(mo, rec));
  t.active = op; me.phase = 'opp'; const no = !(rec && me.activatable(mo, rec));
  check('M.O.D.O.K. (in Vren): pay 3 life: connive — during your turn (combat too), not on an opponent\'s', yes && no, [yes, no]);
}
{
  // "At the beginning of …, if …, you may …": the "you may" is asked (live pilots); declined: nothing happens
  const { t, g, put } = pod([['Nether Spirit', 'Luminarch Ascension'], ['Memnite']]);
  const [me, op] = g; const la = put(me, 'Luminarch Ascension'); me.flush();
  const asked2 = []; me.pilot.chooseMay = (gg, ctx, txt) => { asked2.push(txt); return false; };
  t.active = op; me.phase = 'opp'; op.phase = 'end'; op.emit('end_step', {}); me.emit('end_step', {}); resolveAll(t, me);
  check('Luminarch Ascension: an opponent\'s end step, no life lost: "you may put a quest counter" asked; declined: none', asked2.length >= 1 && !((la.counters || {}).quest), [asked2, la.counters]);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
