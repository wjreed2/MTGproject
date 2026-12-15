#!/usr/bin/env node
'use strict';
// T163: T157's leftover shapes, each a general rule, three seats (me, op, op2; scripts/sim-seat-harness.js) and the person's
// seat where a choice is asked.
//  1. "The next time a source of your choice would deal damage [to …] this turn, that damage is dealt to … instead" (614.9):
//     read/damage.js reads the damage effect as the redirect half of the prevent_damage shield beside it (Shaman en-Kor, Jade
//     Monolith: form 'shield_of', no damage of its own; en-Kor's "The next 1 damage … is dealt to target creature you control
//     instead" used to deal 1 damage to that creature as well) or, with no prevent_damage effect, as the shield itself (Reflect
//     Damage, General's Regalia: form 'shield', effects.js plays prevent_damage's shield). An instant's shield filed as a
//     replacement record is the spell's effect (cards.js). "… dealt to target creature you control instead": only your own.
//  2. "Choose a color. … discards all cards of that color" (Persecute, Crosis), "… you choose a card of that color from it"
//     (Addle), "Choose a nonland card name. … discards all cards with that name" (Cabal Therapy): read/discard.js chosenColour /
//     chosenName, chosen once as it resolves (effects.js discardNow; Addle's own choose step first).
//  3. "twice <count>" damage: any count read/amount.js reads (Practiced Tactics' party, Chaotic Backlash's "they control" =
//     the player dealt to); filter.js counts "the number of times it was kicked" (Deathforge Shaman), "<type>s it devoured"
//     (Voracious Dragon), "cards in all graveyards with the same name as that spell" (Dwarven Shrine). "Choose target attacking
//     or blocking creature" keeps its qualities (read/damage.js).
// Card rows + IR: scripts/fixtures/parts/t163-cards.json (no DB).
const { mk } = require('./sim-seat-harness');
const L = require('./playtest-card-lock.js');
const sim = require('../engine2/sim');
const cards = require('./fixtures/parts/t163-cards.json').cards;
console.info = () => {};
const BASIC = ['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASIC.includes(n));
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' }, PV = { me: 'op2', op: 'me', op2: 'op' };
let passed = 0, failed = 0;
const check = (label, cond, detail) => { if (cond) { passed++; console.log('  ✓ ' + label); } else { failed++; console.log('  ✗ ' + label + (detail !== undefined ? ' — ' + JSON.stringify(detail) : '')); } };
const fresh = human => mk({ me: ALL, op: ALL, op2: ALL }, { ai: !human, cards });
const life = (H, s) => H.G(s).you.life;
const dmg = (H, s) => { const o = H.ref(s).o; return o ? o.damage || 0 : 'gone'; };
const lands = (H, s, n, k) => { for (let i = 0; i < k; i++) H.put(s + ':' + n); };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: names.map(n => Object.assign({}, cards.find(c => c.name === n), { qty: 1 })) });
const unread = name => { const d = sim.loadDeck(deckOf([name])).unique.find(x => x.name === name); return [...L.partsOf(d)].filter(p => p.startsWith('words')); };

console.log('reading: every card of the three shapes has no unread words part');
for (const n of ['Shaman en-Kor', 'Jade Monolith', 'Reflect Damage', "General's Regalia", 'Persecute', 'Addle', 'Cabal Therapy', 'Crosis, the Purger', 'Practiced Tactics', 'Chaotic Backlash', 'Voracious Dragon', 'Deathforge Shaman', 'Dwarven Shrine'])
  check(n + ': no words part', unread(n).length === 0, unread(n));

// ── 1. source-of-your-choice shields ──
for (const a of S) {
  const d = NX[a], o2 = PV[a];
  console.log(`Reflect Damage (${a}): ${d}'s Lightning Bolt at ${a} is dealt to ${d} instead`);
  { const H = fresh(); H.respondWith(a, 'Reflect Damage'); H.cast(d + ':Lightning Bolt', { aim: 'player:' + a, pool: ['R'], hold: true }); H.settle();
    check(`${a} takes nothing, ${d} takes 3, ${o2} untouched`, life(H, a) === 40 && life(H, d) === 37 && life(H, o2) === 40, H.life());
    check('no gap', H.skips().length === 0, H.skips()); }

  console.log(`General's Regalia (${a}): the next damage to ${a} from ${d}'s Lightning Bolt is dealt to ${a}'s Hill Giant`);
  { const H = fresh(); H.put(a + ":General's Regalia"); H.put(a + ':Hill Giant'); H.put(d + ':Hill Giant'); H.put(o2 + ':Hill Giant');
    H.G(a).pilot.chooseSource = (g, c) => c.find(x => x.def.name === 'Lightning Bolt') || c[0];
    H.resp[a] = (g, v) => { if (!v.top || v.top.g === g) return null; H.resp[a] = null; H.activate(a + ":General's Regalia", 0, { pool: ['C', 'C', 'C'], keepTurn: true, hold: true }); return null; };
    H.cast(d + ':Lightning Bolt', { aim: 'player:' + a, pool: ['R'], hold: true }); H.settle();
    check(`${a} takes nothing, ${a}'s Hill Giant is dealt 3 and dies`, life(H, a) === 40 && H.ref(a + ':Hill Giant').o === null, [H.life(), H.log(/Regalia|dealt|damage/, 5)]);
    check(`the other seats' Hill Giants untouched`, dmg(H, d + ':Hill Giant') === 0 && dmg(H, o2 + ':Hill Giant') === 0);
    check('no gap', H.skips().length === 0, H.skips()); }

  console.log(`Jade Monolith (${a}): the next damage ${d}'s Lightning Bolt would deal to ${a}'s Hill Giant is dealt to ${a}`);
  { const H = fresh(); H.put(a + ':Jade Monolith'); const hg = H.put(a + ':Hill Giant'); H.put(d + ':Hill Giant');
    H.G(a).pilot.chooseSource = (g, c) => c.find(x => x.def.name === 'Lightning Bolt') || c[0];
    H.resp[a] = (g, v) => { if (!v.top || v.top.g === g) return null; H.resp[a] = null; H.activate(a + ':Jade Monolith', 0, { aim: hg, pool: ['C'], keepTurn: true, hold: true }); return null; };
    H.G(d).pilot.chooseAnyTarget = () => ({ obj: hg }); H.cast(d + ':Lightning Bolt', { pool: ['R'], hold: true }); H.settle();
    check(`${a}'s Hill Giant is dealt nothing, ${a} loses 3`, dmg(H, a + ':Hill Giant') === 0 && life(H, a) === 37 && life(H, d) === 40, [H.life(), H.log(/Monolith|dealt|damage/, 5)]);
    check('no gap', H.skips().length === 0, H.skips()); }

  console.log(`Shaman en-Kor (${a}): {0} "the next 1 damage to it is dealt to target creature you control instead" deals no damage of its own`);
  { const H = fresh(); const sk = H.put(a + ':Shaman en-Kor'); H.put(a + ':Hill Giant'); H.put(d + ':Hill Giant');
    check('activated', H.activate(a + ':Shaman en-Kor', 0, { aim: a + ':Hill Giant', keepTurn: true }) === true);
    check(`${a}'s Hill Giant is dealt nothing by the activation`, dmg(H, a + ':Hill Giant') === 0, H.log(null, 4));
    H.G(d).pilot.chooseAnyTarget = () => ({ obj: sk }); H.cast(d + ':Shock', { pool: ['R'], keepTurn: true });
    check(`${d}'s Shock (2) at Shaman en-Kor: 1 to it, 1 to ${a}'s Hill Giant`, dmg(H, a + ':Shaman en-Kor') === 1 && dmg(H, a + ':Hill Giant') === 1, [dmg(H, a + ':Shaman en-Kor'), dmg(H, a + ':Hill Giant'), H.log(/dealt|damage/, 4)]);
    check(`${d}'s Hill Giant untouched`, dmg(H, d + ':Hill Giant') === 0);
    check('no gap', H.skips().length === 0, H.skips()); }

  console.log(`Shaman en-Kor (${a}): {1}{W} the next damage a chosen source would deal to ${a}'s Hill Giant is dealt to Shaman en-Kor`);
  { const H = fresh(); H.put(a + ':Shaman en-Kor'); const hg = H.put(a + ':Hill Giant');
    H.G(a).pilot.chooseSource = (g, c) => c.find(x => x.def.name === 'Shock') || c[0];
    H.resp[a] = (g, v) => { if (!v.top || v.top.g === g) return null; H.resp[a] = null; H.activate(a + ':Shaman en-Kor', 1, { aim: hg, pool: ['C', 'W'], keepTurn: true, hold: true }); return null; };
    H.G(d).pilot.chooseAnyTarget = () => ({ obj: hg }); H.cast(d + ':Shock', { pool: ['R'], hold: true }); H.settle();
    check(`Hill Giant dealt nothing, Shaman en-Kor (2/2) dealt 2 and dies`, dmg(H, a + ':Hill Giant') === 0 && H.ref(a + ':Shaman en-Kor').o === null, [dmg(H, a + ':Hill Giant'), H.log(/dealt|damage|en-Kor/, 6)]);
    check('no gap', H.skips().length === 0, H.skips()); }
}
console.log("General's Regalia at the person's seat: the person chooses the source; the redirect goes to the person's own creature only");
{ const H = fresh(true); H.put("me:General's Regalia"); H.put('me:Hill Giant'); H.put('op:Hill Giant'); H.put('op2:Hill Giant');
  H.ans.targets = 'Lightning Bolt';
  H.resp.me = (g, v) => { if (!v.top || v.top.g === g) return null; H.resp.me = null; H.activate("me:General's Regalia", 0, { pool: ['C', 'C', 'C'], keepTurn: true, hold: true }); return null; };
  H.G('op').pilot.chooseTargetPlayer = () => ({ opp: H.G('op').opps.find(p => p.game === H.G('me')) }); H.G('op').targetOpp = () => H.G('op').opps.find(p => p.game === H.G('me'));
  H.G('op').pilot.chooseAnyTarget = () => ({ opp: H.G('op').opps.find(p => p.game === H.G('me')) });
  H.cast('op:Lightning Bolt', { pool: ['R'], hold: true }); H.settle();
  check('the person was asked for the source, Lightning Bolt among the choices', H.asked.some(x => /source/.test(x) && /Lightning Bolt/.test(x)), H.asked);
  check("the person takes nothing; the person's Hill Giant dies; op's and op2's are untouched", life(H, 'me') === 40 && H.ref('me:Hill Giant').o === null && dmg(H, 'op:Hill Giant') === 0 && dmg(H, 'op2:Hill Giant') === 0, [H.life(), H.asked, H.log(/dealt|damage/, 4)]); }

// ── 2. chosen colour / name discards ──
const handOf = (H, s, names) => { const g = H.G(s); for (const n of names) { const o = H.find(s + ':' + n, ['library']); g.move(o, 'hand'); } };
for (const a of S) {
  const d = NX[a], o2 = PV[a];
  console.log(`Persecute (${a}): chooses a colour, ${d} discards every card of it`);
  { const H = fresh(); handOf(H, d, ['Hill Giant', 'Shock', 'Savannah Lions', 'Wind Drake']); handOf(H, o2, ['Raging Goblin']);
    H.G(a).pilot.chooseColor = () => 'R';
    H.cast(a + ':Persecute', { aim: 'player:' + d, pool: ['B', 'B', 'C', 'C'] });
    const h = H.z(d, 'hand');
    check(`${d} keeps Savannah Lions and Wind Drake, discards Hill Giant and Shock`, h.includes('Savannah Lions') && h.includes('Wind Drake') && !h.includes('Hill Giant') && !h.includes('Shock'), h);
    check(`${o2}'s red card stays`, H.z(o2, 'hand').includes('Raging Goblin'));
    check('no gap', H.skips().length === 0, H.skips()); }

  console.log(`Addle (${a}): chooses a colour, then one card of it from ${d}'s hand`);
  { const H = fresh(); handOf(H, d, ['Hill Giant', 'Shock', 'Savannah Lions']);
    H.G(a).pilot.chooseColor = () => 'W';
    H.cast(a + ':Addle', { aim: 'player:' + d, pool: ['B', 'C', 'C', 'C'] });
    const h = H.z(d, 'hand');
    check(`${d} discards Savannah Lions only`, !h.includes('Savannah Lions') && h.includes('Hill Giant') && h.includes('Shock'), h);
    check('no gap', H.skips().length === 0, H.skips()); }

  console.log(`Cabal Therapy (${a}): names Shock, ${d} discards both Shocks`);
  { const H = fresh(); handOf(H, d, ['Hill Giant']); const g = H.G(d); for (let i = 0; i < 2; i++) { const x = g.you.library.find(o => o.def.name === 'Shock' && o.zone === 'library'); if (x) g.move(x, 'hand'); }
    H.G(a).pilot.chooseCardName = (gg, src, rd) => (rd && rd.nonland ? 'Shock' : null);
    H.cast(a + ':Cabal Therapy', { aim: 'player:' + d, pool: ['B'] });
    check(`${d} keeps Hill Giant, no Shock`, H.z(d, 'hand').includes('Hill Giant') && !H.z(d, 'hand').includes('Shock') && H.z(d, 'graveyard').includes('Shock'), H.z(d, 'hand'));
    check('no gap', H.skips().length === 0, H.skips()); }
}
console.log("Persecute at the person's seat: the person chooses the colour");
{ const H = fresh(true); handOf(H, 'op', ['Hill Giant', 'Savannah Lions']); H.ans.word = 'white';
  H.cast('me:Persecute', { aim: 'player:op', pool: ['B', 'B', 'C', 'C'] });
  const h = H.z('op', 'hand');
  check('a colour question was asked', H.asked.some(x => /colou?r/i.test(x)), H.asked);
  check('op discards the white card only', h.includes('Hill Giant') && !h.includes('Savannah Lions'), [h, H.asked]); }

// ── 3. twice <count> ──
for (const a of S) {
  const d = NX[a], o2 = PV[a];
  console.log(`Chaotic Backlash (${a}): twice the white and/or blue permanents ${d} controls`);
  { const H = fresh(); H.put(d + ':Savannah Lions'); H.put(d + ':Wind Drake'); H.put(d + ':Hill Giant'); H.put(a + ':Savannah Lions'); H.put(a + ':Serra Angel');
    H.cast(a + ':Chaotic Backlash', { aim: 'player:' + d, pool: ['R', 'C', 'C', 'C', 'C'] });
    check(`${d} loses 4 (Lions + Drake), never ${a}'s count`, life(H, d) === 36 && life(H, a) === 40 && life(H, o2) === 40, H.life());
    check('no gap', H.skips().length === 0, H.skips()); }

  console.log(`Deathforge Shaman (${a}): kicked twice, 4 damage to ${d}`);
  { const H = fresh(); lands(H, a, 'Mountain', 8); const ob = H.find(a + ':Deathforge Shaman'); H.G(a).move(ob, 'hand'); H.aim(H.G(a), 'player:' + d);
    const was = H.t.active; H.t.active = H.G(a); const info = H.G(a).castable(ob, 'hand'); if (info) { info.kicks = 2; H.G(a).cast(ob, info); } H.settle(); H.t.active = was;
    check(`${d} loses 4`, life(H, d) === 36 && life(H, o2) === 40, [H.life(), ob.kicked]);
    check('no gap', H.skips().length === 0, H.skips()); }

  console.log(`Voracious Dragon (${a}): devours a Goblin and a non-Goblin, 2 damage to ${d}`);
  { const H = fresh(); H.put(a + ':Raging Goblin'); H.put(a + ':Grizzly Bears');
    H.G(a).pilot.chooseDevour = (g, cands) => cands.filter(o => o.def.name === 'Raging Goblin' || o.def.name === 'Grizzly Bears');
    H.cast(a + ':Voracious Dragon', { aim: 'player:' + d });
    const dr = H.ref(a + ':Voracious Dragon').o;
    check(`it devoured 2`, !!dr && (dr.devoured || []).length === 2, dr && dr.devoured);
    check(`${d} loses 2 (one Goblin), ${o2} untouched`, life(H, d) === 38 && life(H, o2) === 40, H.life());
    check('no gap', H.skips().length === 0, H.skips()); }

  console.log(`Dwarven Shrine (${a}): ${d} casts Shock with a Shock in two graveyards: 4 damage to ${d}`);
  { const H = fresh(); H.put(a + ':Dwarven Shrine'); for (const s of [a, o2]) H.G(s).move(H.find(s + ':Shock', ['library']), 'graveyard');
    H.cast(d + ':Shock', { aim: 'player:' + o2, pool: ['R'] });
    check(`${d} loses 4, ${o2} loses 2 to Shock only`, life(H, d) === 36 && life(H, o2) === 38 && life(H, a) === 40, [H.life(), H.log(/Shrine/, 3)]);
    check('no gap', H.skips().length === 0, H.skips()); }

  console.log(`Practiced Tactics (${a}): only an attacking or blocking creature; twice the party`);
  { const H = fresh(); H.put(a + ':Shaman en-Kor'); const atk = H.put(d + ':Hill Giant'); H.put(d + ':Savannah Lions');
    atk.attacking = true;
    const ob = H.cast(a + ':Practiced Tactics', { aim: atk, pool: ['W', 'C'] });
    check(`the attacking Hill Giant is dealt 2 (party of 1: Shaman en-Kor, a Cleric)`, dmg(H, d + ':Hill Giant') === 2 && dmg(H, d + ':Savannah Lions') === 0, [dmg(H, d + ':Hill Giant'), H.log(/Tactics|damage/, 3)]);
    check('no gap', H.skips().length === 0, H.skips()); }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
