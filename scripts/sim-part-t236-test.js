#!/usr/bin/env node
'use strict';
// Part test T236 (shard-T232 shared wordings), each a general rule:
//  - read/activated.js: an "Activate only if …" sentence the data files as a cost (cost.other) is no cost to pay when the printed
//    line holds it after the colon: timing() reads it from the line (rd.t.conds, Game#activationCondition) (Sliver Hive, Stella Lee).
//  - subtypes.json: Tentacle, Role, Servo, Naga (creature / enchantment types missing from the list; The Watcher in the Water's
//    "Whenever a Tentacle you control dies" was unread).
//  - read/trigger_cast_spell.js names: the short name before " of " ("When Hraesvelgr enters and whenever you cast …"), as trigger_etb.js.
//  - read/trigger_state_trigger.js: "Whenever the Ring tempts you, [if you chose a creature other than ~ as your Ring-bearer,] …"
//    filed under gains_ability_word_bonus is moved to state_trigger (its 'ring' head) (Galadriel of Lothlorien).
//  - read/damage.js + effects.js: "Target opponent may have ~ deal N damage to them" (Risk Factor): volunteer 'target', only the
//    player chosen as the spell is cast is asked; "If that player doesn't" reads whether they did.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t236-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
const DECK = ALL.map(n => (n === 'Hill Giant' ? 'Hill Giant x2' : n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: DECK, op: DECK, op2: DECK }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const toks = (H, s, name) => H.G(s).bf.filter(o => o.isToken && o.def.name === name).length;
const life = (H, s) => H.G(s).you.life;

// -- Sliver Hive: "{5}, {T}: Create a 1/1 colorless Sliver creature token. Activate only if you control a Sliver." --
row('Sliver Hive: no Sliver -> cannot activate; with its controller\'s Sliver -> a Sliver token; another seat\'s Sliver does not count', (H, a, d, e, L) => {
  H.put(a + ':Sliver Hive'); H.put(d + ':Muscle Sliver');
  const pool = ['C', 'C', 'C', 'C', 'C'];
  check(L + ': not activatable with only an opponent\'s Sliver', H.activate(a + ':Sliver Hive', 0, { pool }) === null);
  check(L + ': no token', toks(H, a, 'Sliver') === 0, H.bf(a));
  H.G(a).you.pool.length = 0;
  H.put(a + ':Muscle Sliver');
  check(L + ': activatable with its own Sliver', H.activate(a + ':Sliver Hive', 0, { pool }) === true);
  check(L + ': one Sliver token for the controller', toks(H, a, 'Sliver') === 1, H.bf(a));
  check(L + ': the token gets both Muscle Slivers\' bonus (a Sliver: 1/1 +1/+1 each, 3/3)', H.pt(a + ':Sliver') === '3/3', H.pt(a + ':Sliver'));
  check(L + ': none for the others', toks(H, d, 'Sliver') + toks(H, e, 'Sliver') === 0);
  check(L + ': the Hive is tapped', H.ref(a + ':Sliver Hive').o.tapped === true);
  noGap(H, L);
});

// -- Stella Lee: "{T}: Copy target instant or sorcery spell you control. ... Activate only if you've cast three or more spells this turn." --
row('Stella Lee: the copy ability needs three spells cast this turn by its controller; then it copies its controller\'s spell', (H, a, d, e, L) => {
  const st = H.put(a + ':Stella Lee, Wild Card');
  const g = H.G(a), rec = st.def.activated[0], seen = [];
  H.t.active = g;
  // its controller's own spell on top of the stack: activate Stella Lee in response when it can be
  H.resp[a] = (gg, v) => { if (!v.top || v.top.g !== gg || v.top.kind !== 'spell' || seen.includes(v.top.obj)) return null; seen.push(v.top.obj); H.aim(gg, 'player:' + d); const info = gg.activatable(st, rec); seen.push(info ? 'yes' : 'no'); return info ? { obj: st, rec, info } : null; };
  H.cast(a + ':Opt', { keepTurn: true });
  const d0 = life(H, d);
  H.cast(a + ':Shock', { keepTurn: true, aim: 'player:' + d });
  check(L + ': two spells cast (Shock on the stack): not activatable', seen.includes('no') && !seen.includes('yes'), seen.map(x => (x.def ? x.def.name : x)));
  check(L + ': Shock alone dealt 2', d0 - life(H, d) === 2, [d0, life(H, d)]);
  H.cast(e + ':Opt');
  H.t.active = g;
  const d1 = life(H, d);
  H.cast(a + ':Lightning Bolt', { keepTurn: true, aim: 'player:' + d });
  check(L + ': third spell (Bolt on the stack): activated', seen.includes('yes'), seen.map(x => (x.def ? x.def.name : x)));
  check(L + ': the Bolt and its copy dealt 6', d1 - life(H, d) === 6, [d1, life(H, d), H.log(/Stella|Bolt|cop/i, 6)]);
  check(L + ': Stella Lee is tapped', st.tapped === true);
  noGap(H, L);
});

// -- The Watcher in the Water: "Whenever a Tentacle you control dies, untap up to one target Kraken and put a stun counter on up to one
//    target nonland permanent." --
row('The Watcher in the Water: its controller\'s Tentacle dies -> untap a Kraken; an opponent\'s Tentacle dying does nothing', (H, a, d, e, L) => {
  const w = H.put(a + ':The Watcher in the Water');
  const wd = H.put(d + ':The Watcher in the Water');
  check(L + ': the Watcher entered tapped with nine stun counters', w.tapped === true && H.ctr(a + ':The Watcher in the Water', 'stun') === 9, [w.tapped, w.counters]);
  // its controller draws during an opponent's turn: a Tentacle token
  H.t.active = H.G(d); H.G(a).draw(1); H.settle();
  check(L + ': a Tentacle token for the controller', toks(H, a, 'Tentacle') === 1, H.bf(a));
  const tent = H.G(a).bf.find(o => o.isToken && o.def.name === 'Tentacle');
  check(L + ': the Tentacle is a Tentacle creature', !!tent && /Tentacle/.test(tent.def.type_line || tent.def.typeLine || JSON.stringify(tent.def.subtypes || tent.def.subs || '')), tent && (tent.def.type_line || tent.def.subtypes));
  H.G(a).sacrifice ? H.G(a).sacrifice(tent) : H.G(a).destroy(tent); H.settle();
  check(L + ': the Tentacle died', toks(H, a, 'Tentacle') === 0, H.bf(a));
  check(L + ': its own Watcher (the Kraken) is untapped: a stun counter is removed instead (9 -> 8, 122.1d)', H.ctr(a + ':The Watcher in the Water', 'stun') === 8 && w.tapped === true, [w.tapped, w.counters]);
  check(L + ': the stun counter goes on the opponent\'s Watcher (the AI\'s enemy nonland permanent): 10', H.ctr(d + ':The Watcher in the Water', 'stun') === 10, wd.counters);
});

// -- Hraesvelgr of the First Brood: "When Hraesvelgr enters and whenever you cast a noncreature spell, target creature gets +1/+0
//    until end of turn and can't be blocked this turn." --
row('Hraesvelgr: its controller\'s noncreature spell -> +1/+0 on a creature; another seat\'s spell does not', (H, a, d, e, L) => {
  const hr = H.put(a + ':Hraesvelgr of the First Brood');
  H.t.active = H.G(a);
  const p0 = H.pt(a + ':Hraesvelgr of the First Brood');
  H.cast(d + ':Opt');
  check(L + ': an opponent\'s Opt: no bonus', H.pt(a + ':Hraesvelgr of the First Brood') === p0, [p0, H.pt(a + ':Hraesvelgr of the First Brood')]);
  H.cast(a + ':Opt', { keepTurn: true, aim: a + ':Hraesvelgr of the First Brood' });
  const [p1] = H.pt(a + ':Hraesvelgr of the First Brood').split('/').map(Number);
  check(L + ': its controller\'s Opt: +1/+0 on Hraesvelgr', p1 === +p0.split('/')[0] + 1, [p0, H.pt(a + ':Hraesvelgr of the First Brood')]);
  void hr;
  noGap(H, L);
});

// -- Galadriel of Lothlorien: "Whenever the Ring tempts you, if you chose a creature other than Galadriel as your Ring-bearer, scry 3." --
row('Galadriel: the Ring tempts its controller and another creature is chosen -> scry 3; another seat tempted -> nothing', (H, a, d, e, L) => {
  H.put(a + ':Galadriel of Lothlórien'); H.put(a + ':Hill Giant');
  const g = H.G(a);
  let looked = 0; const was = g.pilot.chooseScry; g.pilot.chooseRingBearer = (gg, cands) => cands.find(o => o.def.name === 'Hill Giant') || cands[0];
  g.pilot.chooseScry = function (gg, cs) { looked += cs.length; return was ? was.apply(this, arguments) : null; };
  const logN = H.log(/scr/i, 400).length;
  H.put(d + ':Call of the Ring'); H.turn(d, {});
  check(L + ': another seat tempted: no scry for Galadriel\'s controller', looked === 0 && H.log(/scr/i, 400).length === logN, H.log(/scr/i, 5));
  H.put(a + ':Call of the Ring'); H.turn(a, {});
  check(L + ': its controller tempted, Hill Giant chosen: scry 3', looked === 3 || H.log(/scr(y|ies) 3/i, 400).length > 0, [looked, H.log(/scr|ring/i, 8)]);
});

// -- Risk Factor: "Target opponent may have Risk Factor deal 4 damage to them. If that player doesn't, you draw three cards." --
row('Risk Factor: only the targeted opponent is asked; takes it -> 4 damage, no draw; declines -> the caster draws three', (H, a, d, e, L) => {
  const asked = [];
  for (const s of S) H.G(s).pilot.chooseUnlessDamage = (h) => { asked.push(s); return s === d; };
  const hand0 = H.G(a).you.hand.length, d0 = life(H, d), e0 = life(H, e);
  H.cast(a + ':Risk Factor', { aim: 'player:' + d });
  check(L + ': only the target was asked', asked.length === 1 && asked[0] === d, asked);
  check(L + ': the target took 4', d0 - life(H, d) === 4, [d0, life(H, d)]);
  check(L + ': the third seat took none', life(H, e) === e0);
  check(L + ': no cards drawn', H.G(a).you.hand.length === hand0, [hand0, H.G(a).you.hand.length]);
  noGap(H, L);
});
row('Risk Factor: the target declines -> its caster draws three, nobody is dealt damage', (H, a, d, e, L) => {
  const asked = [];
  for (const s of S) H.G(s).pilot.chooseUnlessDamage = () => { asked.push(s); return false; };
  const hand0 = H.G(a).you.hand.length, l0 = S.map(s => life(H, s));
  H.cast(a + ':Risk Factor', { aim: 'player:' + e });
  check(L + ': only the target was asked', asked.length === 1 && asked[0] === e, asked);
  check(L + ': no damage', S.every((s, i) => life(H, s) === l0[i]), S.map(s => life(H, s)));
  check(L + ': the caster drew three (Risk Factor was put into the hand for the cast)', H.G(a).you.hand.length === hand0 + 3, [hand0, H.G(a).you.hand.length]);
  noGap(H, L);
});

console.log(`sim-part-t236: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
