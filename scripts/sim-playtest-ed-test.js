#!/usr/bin/env node
'use strict';
// Edgar (edgar-vampires house deck): the strict-gate cards, asserted sentence by sentence in the kernel.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/playtest-cards-ed.json').cards;
let passed = 0, failed = 0;
const check = (s, ok, detail) => { if (ok) { passed++; console.log('  ✓ ' + s); } else { failed++; console.log('  ✗ ' + s + (detail === undefined ? '' : ' — ' + JSON.stringify(detail))); } };
const row = n => { const x = fx.find(c => c.name === n); if (!x) throw new Error('missing fixture: ' + n); return x; };
function pod(names, commander = 'Grizzly Bears') {
  const mk = ns => ({ name: 'scenario', commander, cards: [...new Set([commander, ...ns])].map(n => Object.assign({}, row(n), { qty: 1 })).concat(['Forest','Island','Plains','Swamp','Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
  const seats = names.map((ns, i) => ({ name: 'P' + i, deck: sim.loadDeck(mk(ns)), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(41), trace: true });
  for (const g of t.games) { g.turn = 1; g.turnSeq = 1; g.turnKey = 'y1'; g.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, n, z = 'battlefield') => { const o = ['library','hand','graveyard','command'].map(k => g.you[k].find(x => x.def.name === n && !(z === 'battlefield' && x.zone === 'command' && x.isCommander))).find(Boolean); if (!o) throw new Error('not in zone: ' + n); g.move(o,z); o.sick = false; g.flush(); return o; };
  return { t, g: t.games, put };
}
const mana = (g, n = 20) => { g.you.pool = g.you.pool.concat(new Array(n).fill('WUBRGC')); };
const settle = (t, g) => { g.flush(); t.settle(); g.flush(); };
const skipsOf = g => [...(g.skips || new Map())].map(x => x[0] + ': ' + [...x[1]].join('; '));
function cast(t, g, o) { mana(g); const info = g.castable(o, 'hand'); if (!info) throw new Error('not castable: ' + o.def.name); g.cast(o, info); settle(t, g); t.run(); g.flush(); }
function loyalty(t, g, o, i) { const rec = o.def.loyaltyAbilities[i]; if (!g.loyaltyOptions(o).includes(rec)) throw new Error('not a loyalty option: ' + rec.a.text); g.activateLoyalty(o, rec); settle(t, g); t.run(); g.flush(); }
function attackWith(t, g, attackers, opp) {
  for (const s of t.games) if (s !== g) s.pilot.chooseBlocks = () => [];
  g.pilot.chooseAttackers = gg => { gg.attackPlan = new Map(attackers.map(o => [o, opp])); return attackers; };
  g.pilot.chooseDefender = () => opp;
  t.active = g; g.combatPhase(0); g.flush(); t.settle(); g.flush();
}

console.log('Blade of the Bloodchief');
for (const who of ['Hill Giant', 'Vampire Nighthawk']) {
  const { t, g, put } = pod([['Blade of the Bloodchief','Vampire Nighthawk','Hill Giant','Llanowar Elves'],['Elvish Mystic']]); const me = g[0], foe = g[1];
  const blade = put(me, 'Blade of the Bloodchief'), host = put(me, who), elves = put(me, 'Llanowar Elves');
  mana(me); const eq = blade.def.activated.find(r => /^equip/i.test(r.a.text)); const info = me.activatable(blade, eq);
  me.pilot.chooseOwnTargets = (gg, cs) => cs.includes(host) ? [host] : cs.slice(0, 1);
  me.pilot.chooseCreatures = (gg, cs, n) => cs.includes(host) ? [host] : cs.slice(0, n);
  me.activate(blade, eq, info); settle(t, me); t.run();
  check(`Equip {1} attaches it to ${who}`, blade.attachedTo === host, blade.attachedTo && blade.attachedTo.def.name);
  const mystic = put(foe, 'Elvish Mystic'); foe.destroy(mystic); settle(t, foe); settle(t, me); t.run();
  const want = who === 'Hill Giant' ? 1 : 2;
  check(`an opponent's creature dies: ${want} +1/+1 counter(s) on equipped ${who}` + (want === 2 ? ' (a Vampire: two instead of one)' : ''), ((host.counters || {})['+1/+1'] || 0) === want, host.counters);
  me.destroy(elves); settle(t, me); t.run();
  check(`your own creature dies: ${want} more`, ((host.counters || {})['+1/+1'] || 0) === 2 * want, host.counters);
}
{
  const { t, g, put } = pod([['Blade of the Bloodchief','Llanowar Elves'],['Elvish Mystic']]); const me = g[0], foe = g[1];
  const blade = put(me, 'Blade of the Bloodchief'); const m = put(foe, 'Elvish Mystic'); foe.destroy(m); settle(t, foe); settle(t, me); t.run();
  check('unattached: a creature dying puts no counter anywhere', me.bf.every(o => !o.counters || !o.counters['+1/+1']) && !skipsOf(me).length, skipsOf(me));
}

console.log('Edgar, Charmed Groom // Edgar Markov\'s Coffin');
{
  const { t, g, put } = pod([['Edgar, Charmed Groom','Vampire Nighthawk','Hill Giant'],['Vampire Nighthawk']]); const me = g[0], foe = g[1];
  const ed = put(me, 'Edgar, Charmed Groom'), nh = put(me, 'Vampire Nighthawk'), hg = put(me, 'Hill Giant'), theirs = put(foe, 'Vampire Nighthawk');
  check('Other Vampires you control get +1/+1 (Nighthawk 2/3 → 3/4)', me.chars(nh).power === 3 && me.chars(nh).toughness === 4, [me.chars(nh).power, me.chars(nh).toughness]);
  check('…not Edgar himself (4/4), not a non-Vampire (Hill Giant 3/3), not an opponent\'s Vampire', me.chars(ed).power === 4 && me.chars(hg).power === 3 && foe.chars(theirs).power === 2, [me.chars(ed).power, me.chars(hg).power, foe.chars(theirs).power]);
  me.destroy(ed); settle(t, me); t.run();
  check('When Edgar dies, return it to the battlefield transformed under its owner\'s control', ed.zone === 'battlefield' && ed.def.name === "Edgar Markov's Coffin" && me.bf.includes(ed), [ed.zone, ed.def.name]);
  check('the Coffin gives no +1/+1 (Nighthawk back to 2/3)', me.chars(nh).power === 2, me.chars(nh).power);
  const tokens = () => me.bf.filter(o => o.isToken);
  for (let i = 1; i <= 3; i++) {
    t.active = me; me.emit('upkeep'); settle(t, me); t.run();
    if (i < 3) check(`upkeep ${i}: a 1/1 white and black Vampire token with lifelink, and bloodline counter ${i} on the Coffin`,
      tokens().length === i && tokens().every(o => o.def.subLc.includes('vampire') && me.hasKw(o, 'lifelink') && me.chars(o).power === 1 && me.chars(o).toughness === 1 && (o.def.colors || []).join('') === 'WB') && (ed.counters || {}).bloodline === i,
      { tokens: tokens().map(o => [o.def.name, o.def.colors, me.chars(o).power]), c: ed.counters });
  }
  check('upkeep 3: the third token, then three bloodline counters: all removed and it transforms back to Edgar, Charmed Groom',
    tokens().length === 3 && ed.def.name === 'Edgar, Charmed Groom' && !((ed.counters || {}).bloodline), { name: ed.def.name, c: ed.counters, n: tokens().length });
  check('…and Edgar pumps the Vampire tokens again (2/2)', tokens().every(o => me.chars(o).power === 2 && me.chars(o).toughness === 2), tokens().map(o => me.chars(o).power));
  check('no skips', !skipsOf(me).length, skipsOf(me));
}

console.log('Knight of the Ebon Legion');
{
  const { t, g, put } = pod([['Knight of the Ebon Legion'],['Forest']]); const me = g[0];
  const k = put(me, 'Knight of the Ebon Legion'); mana(me);
  const rec = k.def.activated.find(r => /\{2\}\{B\}/.test(r.a.text)); me.activate(k, rec, me.activatable(k, rec)); settle(t, me); t.run();
  check('{2}{B}: this creature gets +3/+3 and gains deathtouch until end of turn (1/2 → 4/5)', me.chars(k).power === 4 && me.chars(k).toughness === 5 && me.hasKw(k, 'deathtouch'), [me.chars(k).power, me.chars(k).toughness, me.hasKw(k, 'deathtouch')]);
}
for (const [who, n, want] of [['an opponent', 4, 1], ['an opponent', 3, 0], ['you', 4, 1], ['a second opponent (two losses of 2)', 2, 0]]) {
  const { t, g, put } = pod([['Knight of the Ebon Legion'],['Forest'],['Forest']]); const me = g[0];
  const k = put(me, 'Knight of the Ebon Legion');
  if (who === 'you') me.loseLife(n); else if (who === 'an opponent') g[1].loseLife(n); else { g[1].loseLife(2); g[2].loseLife(2); }
  t.active = me; me.emit('end_step'); settle(t, me); t.run();
  check(`your end step, ${who} lost ${n} life this turn: ${want ? 'a +1/+1 counter' : 'no counter'}`, (((k.counters || {})['+1/+1']) || 0) === want, k.counters);
}
{
  const { t, g, put } = pod([['Knight of the Ebon Legion'],['Forest']]); const me = g[0], foe = g[1];
  const k = put(me, 'Knight of the Ebon Legion'); foe.loseLife(5);
  t.active = foe; foe.emit('end_step'); settle(t, foe); settle(t, me); t.run();
  check("an opponent's end step: no counter (it is \"your end step\")", !((k.counters || {})['+1/+1']), k.counters);
}

console.log('Pact of the Serpent');
{
  const { t, g, put } = pod([['Pact of the Serpent','Vampire Nighthawk','Captivating Vampire','Hill Giant'],['Forest']]); const me = g[0];
  put(me, 'Vampire Nighthawk'); put(me, 'Captivating Vampire'); put(me, 'Hill Giant');
  const sp = put(me, 'Pact of the Serpent', 'hand');
  me.pilot.chooseCreatureType = () => 'vampire';
  me.pilot.chooseTargetPlayer = () => ({ self: true });
  const h0 = me.you.hand.length - 1, l0 = me.you.life;
  cast(t, me, sp);
  check('Choose a creature type (Vampire). Target player (you) draws X and loses X life, X = Vampires they control (2)', me.you.hand.length === h0 + 2 && me.you.life === l0 - 2, { hand: [h0, me.you.hand.length], life: [l0, me.you.life] });
}
{
  const { t, g, put } = pod([['Pact of the Serpent','Hill Giant'],['Vampire Nighthawk','Captivating Vampire','Llanowar Elves']]); const me = g[0], foe = g[1];
  put(me, 'Hill Giant'); put(foe, 'Vampire Nighthawk'); put(foe, 'Captivating Vampire'); put(foe, 'Llanowar Elves');
  const sp = put(me, 'Pact of the Serpent', 'hand');
  me.pilot.chooseCreatureType = () => 'elf';
  const opp = me.opps.find(p => p.game === foe);
  me.pilot.chooseTargetPlayer = () => ({ opp });
  const h0 = foe.you.hand.length, l0 = foe.you.life, mh = me.you.hand.length - 1, ml = me.you.life;
  cast(t, me, sp);
  check('targeting an opponent: X counts the creatures THAT player controls of the chosen type (Elf: 1)', foe.you.hand.length === h0 + 1 && foe.you.life === l0 - 1 && me.you.hand.length === mh && me.you.life === ml, { foeHand: [h0, foe.you.hand.length], foeLife: [l0, foe.you.life], me: [mh, me.you.hand.length, ml, me.you.life] });
  check('no skips', !skipsOf(me).length, skipsOf(me));
}

console.log('Path of Ancestry');
for (const [spell, want] of [['Captivating Vampire', 1], ['Hill Giant', 0]]) {
  const { t, g, put } = pod([['Path of Ancestry','Captivating Vampire','Hill Giant'],['Forest']], 'Edgar Markov'); const me = g[0];
  const path = put(me, 'Path of Ancestry', 'hand'); me.move(path, 'battlefield'); me.flush();
  check('enters tapped', path.tapped === true, path.tapped);
  path.tapped = false;
  const card = put(me, spell, 'hand');
  for (const o of me.bf) if (o !== path && (o.def.isLand || o.def.manaAbilities.length)) o.tapped = true;
  const mv = card.def.mv; me.you.pool = new Array(mv - 1).fill('WUBRGC');
  let scried = 0; const k0 = me.pilot.keepOnTop; me.pilot.keepOnTop = function (gg, o) { scried++; return k0.call(this, gg, o); };
  const info = me.castable(card, 'hand');
  check(`{T}: one mana of a colour in the commander's identity pays for ${spell}`, !!info && info.plan && info.plan.tap.includes(path.id), info && info.plan && info.plan.tap);
  me.cast(card, info); settle(t, me); t.run(); me.flush();
  check(`${spell} ${want ? 'shares Vampire with Edgar Markov: scry 1' : 'shares no type with the commander: no scry'}`, scried === want && path.tapped, { scried });
}

console.log('Shared Animosity');
{
  const { t, g, put } = pod([['Shared Animosity','Vampire Nighthawk','Knight of the Ebon Legion','Hill Giant'],['Forest']]); const me = g[0], foe = g[1];
  put(me, 'Shared Animosity'); const a = put(me, 'Vampire Nighthawk'), b = put(me, 'Knight of the Ebon Legion'), c = put(me, 'Hill Giant');
  const opp = me.opps.find(p => p.game === foe); const l0 = foe.you.life;
  attackWith(t, me, [a, b, c], opp);
  check('each attacker gets +1/+0 for each OTHER attacker sharing a creature type (Nighthawk and Knight: Vampire; Hill Giant: none)', me.chars(a).power === 3 && me.chars(b).power === 2 && me.chars(c).power === 3 && me.chars(a).toughness === 3, [me.chars(a).power, me.chars(b).power, me.chars(c).power]);
  check('the bonus is in the combat damage dealt (3 + 2 + 3)', foe.you.life === l0 - 8, foe.you.life);
  const end = me.chars(a).power; me.endTurnCleanup ? me.endTurnCleanup() : null;
  check('no skips', !skipsOf(me).length, skipsOf(me));
}

console.log('Sorin, Imperious Bloodlord');
for (const who of ['Captivating Vampire', 'Hill Giant']) {
  const { t, g, put } = pod([['Sorin, Imperious Bloodlord','Captivating Vampire','Hill Giant'],['Forest']]); const me = g[0];
  const s = put(me, 'Sorin, Imperious Bloodlord'); s.counters = { loyalty: 4 };
  const tg = put(me, who);
  loyalty(t, me, s, 0);
  check(`+1: target creature you control (${who}) gains deathtouch and lifelink until end of turn`, me.hasKw(tg, 'deathtouch') && me.hasKw(tg, 'lifelink') && s.counters.loyalty === 5, [me.hasKw(tg, 'deathtouch'), me.hasKw(tg, 'lifelink'), s.counters.loyalty]);
  check(who === 'Hill Giant' ? 'not a Vampire: no +1/+1 counter' : "If it's a Vampire, put a +1/+1 counter on it", (((tg.counters || {})['+1/+1']) || 0) === (who === 'Hill Giant' ? 0 : 1), tg.counters);
}
{
  const { t, g, put } = pod([['Sorin, Imperious Bloodlord','Captivating Vampire'],['Hill Giant']]); const me = g[0], foe = g[1];
  const s = put(me, 'Sorin, Imperious Bloodlord'); s.counters = { loyalty: 4 };
  // (z-10: no creature of the opponent's on the board: an "any target" pinger of the AI may aim at a creature its damage kills, pilot.js
  // chooseDamageTargets; this row is about the reflexive trigger and its damage to a player)
  const v = put(me, 'Captivating Vampire');
  const l0 = me.you.life, f0 = foe.you.life;
  loyalty(t, me, s, 1);
  const log = (t.log || []).map(x => x.text).join('\n');
  check('+1: you may sacrifice a Vampire (it is sacrificed)', v.zone === 'graveyard' && s.counters.loyalty === 5, { v: v.zone, loy: s.counters.loyalty });
  check('When you do: a reflexive trigger that goes on the stack after the sacrifice (603.12)', /sacrifice Captivating Vampire[\s\S]*Sorin, Imperious Bloodlord triggers/.test(log), log.slice(-300));
  check('…Sorin deals 3 damage to any target (the AI chose the opponent) and you gain 3 life', foe.you.life === f0 - 3 && me.you.life === l0 + 3, { foe: [f0, foe.you.life], life: [l0, me.you.life] });
}
{
  const { t, g, put } = pod([['Sorin, Imperious Bloodlord','Hill Giant'],['Forest']]); const me = g[0], foe = g[1];
  const s = put(me, 'Sorin, Imperious Bloodlord'); s.counters = { loyalty: 4 }; const hg = put(me, 'Hill Giant');
  const l0 = me.you.life, f0 = foe.you.life;
  loyalty(t, me, s, 1);
  check('…with no Vampire to sacrifice: nothing is sacrificed, no damage, no life', hg.zone === 'battlefield' && me.you.life === l0 && foe.you.life === f0 && s.counters.loyalty === 5, { hg: hg.zone, life: me.you.life });
}
{
  const { t, g, put } = pod([['Sorin, Imperious Bloodlord','Captivating Vampire','Hill Giant'],['Forest']]); const me = g[0];
  const s = put(me, 'Sorin, Imperious Bloodlord'); s.counters = { loyalty: 4 };
  const v = put(me, 'Captivating Vampire', 'hand'), hg = put(me, 'Hill Giant', 'hand');
  loyalty(t, me, s, 2);
  check('−3: you may put a Vampire creature card from your hand onto the battlefield (not a non-Vampire)', v.zone === 'battlefield' && hg.zone === 'hand' && s.counters.loyalty === 1, { v: v.zone, hg: hg.zone, loy: s.counters.loyalty });
  check('no skips', !skipsOf(me).length, skipsOf(me));
}

console.log('Vampire Socialite');
for (const lost of [true, false]) {
  const { t, g, put } = pod([['Vampire Socialite','Vampire Nighthawk','Captivating Vampire','Hill Giant'],['Forest']]); const me = g[0], foe = g[1];
  const nh = put(me, 'Vampire Nighthawk'), hg = put(me, 'Hill Giant');
  if (lost) foe.loseLife(1);
  const s = put(me, 'Vampire Socialite', 'hand'); cast(t, me, s);
  check(lost ? 'enters after an opponent lost life (from any source): +1/+1 counter on each other Vampire you control (not itself, not a non-Vampire)' : 'no opponent lost life: no counters',
    (((nh.counters || {})['+1/+1']) || 0) === (lost ? 1 : 0) && !((s.counters || {})['+1/+1']) && !((hg.counters || {})['+1/+1']), { nh: nh.counters, s: s.counters, hg: hg.counters });
  const cv = put(me, 'Captivating Vampire', 'hand'); cast(t, me, cv);
  check(lost ? 'As long as an opponent lost life this turn, each other Vampire you control enters with an additional +1/+1 counter' : '…and other Vampires enter with no extra counter',
    (((cv.counters || {})['+1/+1']) || 0) === (lost ? 1 : 0), cv.counters);
}

console.log('Same patterns, other cards');
for (const lost of [1, 0]) {
  const { t, g, put } = pod([['Savage Gorger'],['Forest']]); const me = g[0];
  const sg = put(me, 'Savage Gorger'); if (lost) g[1].loseLife(1);
  t.active = me; me.emit('end_step'); settle(t, me); t.run();
  check(`Savage Gorger: "if an opponent lost life this turn" (life loss from any source) ${lost ? 'true: a counter' : 'false: none'}`, (((sg.counters || {})['+1/+1']) || 0) === lost, sg.counters);
}
for (const [who, n, want] of [['opp', 4, 1], ['self', 4, 1], ['opp', 3, 0]]) {
  const { t, g, put } = pod([["Y'shtola, Night's Blessed"],['Forest']]); const me = g[0];
  put(me, "Y'shtola, Night's Blessed"); (who === 'self' ? me : g[1]).loseLife(n);
  const h0 = me.you.hand.length; t.active = me; me.emit('end_step'); settle(t, me); t.run();
  check(`Y'shtola: "if a player lost 4 or more life this turn" (${who} lost ${n}): ${want ? 'draws' : 'no draw'}`, me.you.hand.length === h0 + want, [h0, me.you.hand.length]);
}
{
  const { t, g, put } = pod([['Unscrupulous Contractor','Llanowar Elves'],['Forest']]); const me = g[0];
  const tok = me.createToken(sim.cards.tokenDef({ name: 'Soldier', types: 'Creature — Soldier', pt: '1/1' })); me.flush(); me.pilot.chooseTargetPlayer = () => ({ self: true });
  const c = put(me, 'Unscrupulous Contractor', 'hand'); const h0 = me.you.hand.length - 1, l0 = me.you.life;
  cast(t, me, c);
  const log = (t.log || []).map(x => x.text).join('\n');
  check('Unscrupulous Contractor: "you may sacrifice a creature. When you do, target player draws two and loses 2": a reflexive trigger after the sacrifice, then it resolves', tok.zone !== 'battlefield' && /triggers \(delayed\)/.test(log) && me.you.hand.length === h0 + 2 && me.you.life === l0 - 2, { hand: [h0, me.you.hand.length], life: [l0, me.you.life] });
}

console.log(passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
