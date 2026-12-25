#!/usr/bin/env node
'use strict';
// Part test T142: tokens whose abilities were words:create_token / set_pt / change_type / put_counter only, three seats
// (me, op, op2; scripts/sim-seat-harness.js). Roles (111.10j-r) are made from roles.js roleDef, never from the spec's words:
// the card lock's useGaps flagged a read Role's spec text (tokenTextGaps already skipped it). Rows check the Role lands on the
// right seat's creature and does what the CR says.
// Card rows + IR: scripts/fixtures/parts/t142-cards.json (no DB).
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t142-cards.json').cards;
console.info = () => {};
const ALL = cards.map(c => c.name);
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
let passed = 0, failed = 0;
const check = (label, cond, detail) => { if (cond) { passed++; console.log('  ok ' + label); } else { failed++; console.log('  FAIL ' + label + (detail !== undefined ? ' -- ' + JSON.stringify(detail) : '')); } };
const fresh = () => mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
const roleOn = (H, s, role) => H.G(s).bf.some(o => o.def.role === role);
const ROW = module.exports.ROW = [];

for (const a of S) {
  const d = NX[a], e = NX[d];
  console.log('seat ' + a);
  let H = fresh(); H.put(a + ':Llanowar Elves'); H.put(d + ':Grizzly Bears');
  H.cast(a + ':Monstrous Rage', { aim: a + ':Llanowar Elves' });
  check('Monstrous Rage on ' + a + "'s Elves: 4/2 trample, the Monster Role is " + a + "'s", H.pt(a + ':Llanowar Elves') === '4/2' && H.kws(a + ':Llanowar Elves').includes('trample') && roleOn(H, a, 'monster') && !roleOn(H, d, 'monster') && !roleOn(H, e, 'monster'), [H.pt(a + ':Llanowar Elves'), H.bf(a)]);
  check('Grizzly Bears (' + d + ') untouched', H.pt(d + ':Grizzly Bears') === '2/2');
  H = fresh(); H.put(a + ':Llanowar Elves');
  H.cast(a + ':Royal Treatment', { aim: a + ':Llanowar Elves' });
  check('Royal Treatment: Elves 2/2 with ward {1} and hexproof until end of turn, Royal Role on ' + a, H.pt(a + ':Llanowar Elves') === '2/2' && H.kws(a + ':Llanowar Elves').includes('ward') && roleOn(H, a, 'royal'), [H.pt(a + ':Llanowar Elves'), H.kws(a + ':Llanowar Elves')]);
  H = fresh(); H.cast(a + ':Cursed Courtier');
  check('Cursed Courtier enters with a Cursed Role: 1/1 on ' + a, H.pt(a + ':Cursed Courtier') === '1/1' && roleOn(H, a, 'cursed') && !roleOn(H, d, 'cursed'), [H.pt(a + ':Cursed Courtier'), H.bf(a)]);
  H = fresh(); H.put(a + ':Llanowar Elves'); H.put(d + ':Grizzly Bears');
  H.cast(a + ':Cut In', { aim: d + ':Grizzly Bears' });
  check('Cut In kills ' + d + "'s Bears and gives " + a + "'s Elves a Young Hero Role", !H.bf(d).includes('Grizzly Bears') && roleOn(H, a, 'young hero') && !roleOn(H, d, 'young hero'), [H.bf(a), H.z(d, 'graveyard')]);
  { const el = H.ref(a + ':Llanowar Elves').o; el.sick = false; H.turn(a, { attack: [[a + ':Llanowar Elves', d]] });
    check('the Elves attack: Young Hero puts a +1/+1 counter on them', H.ctr(a + ':Llanowar Elves') === 1, [H.ctr(a + ':Llanowar Elves'), H.log(/Young Hero|attack/i, 6)]); }
  H = fresh(); H.put(a + ':Llanowar Elves'); H.cast(a + ':Ellivere of the Wild Court');
  check('Ellivere enters: a Virtuous Role on ' + a + "'s creature (+1/+1 per enchantment " + a + ' controls)', roleOn(H, a, 'virtuous') && !roleOn(H, d, 'virtuous'), H.bf(a));
  H = fresh(); H.put(a + ':Llanowar Elves'); H.put(d + ':Grizzly Bears');
  H.cast(a + ':Curse of the Werefox', { aim: a + ':Llanowar Elves' });
  check('Curse of the Werefox: Monster Role on ' + a + "'s Elves", roleOn(H, a, 'monster') && H.pt(a + ':Llanowar Elves') === '2/2', [H.bf(a), H.pt(a + ':Llanowar Elves')]);
  // Token abilities in the granted-ability grammar (rules.js compileGranted): landfall and draw triggers of the token itself
  H = fresh(); H.cast(a + ':Gysahl Greens');
  { const bird = H.G(a).bf.find(o => o.def.isToken && o.def.name === 'Bird'), id = bird && a + ':Bird';
    check('Gysahl Greens makes ' + a + ' a 2/2 Bird token', !!bird && H.pt(id) === '2/2', H.bf(a));
    H.put(d + ':Forest');
    check('a land entering under ' + d + ' does not pump ' + a + "'s Bird", H.pt(id) === '2/2', H.pt(id));
    H.put(a + ':Forest');
    check('a land entering under ' + a + ': the Bird is 3/2 until end of turn', H.pt(id) === '3/2', [H.pt(id), H.log(/Bird/, 4)]); }
  H = fresh(); { const tf = H.put(a + ':Teferi, Temporal Pilgrim'); tf.counters = Object.assign(tf.counters || {}, { loyalty: 4 }); }
  H.activate(a + ':Teferi, Temporal Pilgrim', 1, { loyalty: true });
  { const sp = H.G(a).bf.find(o => o.def.isToken && o.def.name === 'Spirit'), id = a + ':Spirit';
    check('Teferi -2 makes ' + a + ' a 2/2 Spirit with vigilance', !!sp && H.pt(id) === '2/2' && H.kws(id).includes('vigilance'), H.bf(a));
    const ctr0 = H.ctr(id);
    H.G(d).draw(1); H.settle();
    check(d + ' drawing a card does not grow ' + a + "'s Spirit", H.ctr(id) === ctr0, H.ctr(id));
    H.G(a).draw(1); H.settle();
    check(a + ' draws a card: the Spirit gets a +1/+1 counter', H.ctr(id) === ctr0 + 1, [H.ctr(id), H.log(/Spirit|counter/, 5)]); }
  // "<size> equal to the number of <noun> the chosen player controls / in the chosen player's hand or graveyard" (filter.js
  // quantity: the player its source chose as it entered, obj.chosenPlayer): counted on that seat only
  H = fresh(); H.put(d + ':Command Tower'); H.put(d + ':Forest'); H.put(e + ':Command Tower'); H.put(e + ':Grizzly Bears'); H.put(e + ':Llanowar Elves');
  H.put(d + ':Lightning Bolt', 'graveyard'); H.put(d + ':Llanowar Elves', 'hand'); H.put(d + ':Grizzly Bears', 'hand');
  H.G(a).pilot.chooseDamagedPlayer = (g, seats) => seats.find(p => p !== g && p.game === H.G(d)) || seats[0];
  const cp = n => { const o = H.ref(a + ':' + n).o; return o && o.chosenPlayer && (o.chosenPlayer.game || o.chosenPlayer) === H.G(d); };
  H.cast(a + ':Skyshroud War Beast');
  check('Skyshroud War Beast chose ' + d + ': 1/1 (one nonbasic land there; ' + e + "'s Command Tower not counted)", cp('Skyshroud War Beast') && H.pt(a + ':Skyshroud War Beast') === '1/1', H.pt(a + ':Skyshroud War Beast'));
  H.cast(a + ':Lost Order of Jarkeld');
  check('Lost Order of Jarkeld: 1 plus ' + d + "'s creatures (none) = 1/1, " + e + "'s two creatures not counted", H.pt(a + ':Lost Order of Jarkeld') === '1/1', H.pt(a + ':Lost Order of Jarkeld'));
  H.put(d + ':Llanowar Elves');
  check('a creature entering under ' + d + ' makes it 2/2', H.pt(a + ':Lost Order of Jarkeld') === '2/2', H.pt(a + ':Lost Order of Jarkeld'));
  H.cast(a + ':Entropic Specter');
  check("Entropic Specter: the cards in " + d + "'s hand", H.pt(a + ':Entropic Specter') === H.G(d).you.hand.length + '/' + H.G(d).you.hand.length && H.G(d).you.hand.length > 0, [H.pt(a + ':Entropic Specter'), H.G(d).you.hand.length]);
  H.cast(a + ':Pallimud');
  check('Pallimud: power = tapped lands ' + d + ' controls (0), then 1 when one taps', H.pt(a + ':Pallimud') === '0/3' && (H.ref(d + ':Forest').o.tapped = true, H.G(d).dirty(), H.G(a).dirty(), H.pt(a + ':Pallimud') === '1/3'), H.pt(a + ':Pallimud'));
  check("no set_pt skip", !H.skips().some(x => /set_pt/.test(x)), H.skips());
  check('no token-ability skip recorded', !H.skips().some(x => /token ability/.test(x)), H.skips());
}
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
