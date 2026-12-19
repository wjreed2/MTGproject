#!/usr/bin/env node
'use strict';
// Part test T288 (14 Dec, T284's 30 undecided "op ran with no effect" cards), rows played on the three-seat table of
// scripts/sim-seat-harness.js. Real cards; card rows + IR in scripts/fixtures/parts/t288-cards.json.
//   exile ctr     read/exile.js rd.withCtr: "exile the other with a silver counter on it" with no put_counter of its own puts
//                 the counter (Karn, Scion of Urza +1; before: no counter)
//   hand ctr      read/draw.js rd.exCtr: "Put a card you own with a silver counter on it from exile into your hand" takes any
//                 such card you own in exile (before: only what this ability exiled: Karn -1 did nothing)
//   tapped all    read/put_counter.js anaphor 'tapped_all': "tap all creatures your opponents control, then put a stun counter
//                 on each of those creatures" (Monstrosity of the Lake; before: a filter gap, no counters)
//   suspect aim   effects.js grant_keyword suspect: the AI aims "suspect target creature" at another player's creature (Nelly
//                 Borca; before: its own, and "goad all suspected creatures" goaded nothing)
//   repeat search read/search_library.js: "Then if …, repeat this process once" is the ability's search again (Claim Jumper)
//   ricochet      read/copy_spell.js rd.retarget: "You may choose new targets for target … spell. Then copy that spell" (Wild
//                 Ricochet; before: nothing, the copy looked for a trigger event)
//   grant each    effects.js grant_ability 'trigger' hostIs 'each' + read/trigger_damage.js "the player who cast <spell>" (Hellish
//                 Rebuke; before: no permanent gained it, and the head was unread)
//   dream ctr     read/exile.js stack_instead { back, ctr } + game.js: "exile that card with a dream counter on it instead …"
//                 (Goliath Daydreamer; before: Feather's return to hand, no counter)
//   self exile    read/exile.js: "then you exile Sail into the West" is the spell itself (before: looked on the battlefield)
//   baral         read/play_from_zone.js mvCap 'evt_lt': "a spell with lesser mana value that shares a card type with it"
//                 (Baral and Kari Zev; before: nothing ever fit)
//   carnage       read/restriction.js detector: "each creature attacks … and attacks a player other than you if able" is unread
//                 (Maximum Carnage; before: applied to your own creatures only, silently)
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t288-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const top = (g, names) => { for (const n of names.slice().reverse()) { const L = g.you.library, o = L.find(x => x.def.name === n); L.splice(L.indexOf(o), 1); L.unshift(o); } };

console.log('Karn, Scion of Urza: +1 exiles the other with a silver counter; -1 takes it back');
row('Karn', () => {
  const H = mk({ me: ['Karn, Scion of Urza', 'Hill Giant', 'Divination'], op: [], op2: [] }, { ai: true, cards });
  const me = H.G('me'), k = H.put('me:Karn, Scion of Urza'); k.counters = Object.assign({}, k.counters, { loyalty: 6 });
  top(me, ['Hill Giant', 'Divination']);
  H.activate('me:Karn, Scion of Urza', 0, { loyalty: true });
  const ex = me.you.exile.filter(o => o.def.name === 'Hill Giant' || o.def.name === 'Divination');
  check('one of the two is exiled with a silver counter', ex.length === 1 && (ex[0].counters || {}).silver === 1, ex.map(o => [o.def.name, o.counters]));
  check('WHO: no card of the opponents is exiled', H.G('op').you.exile.length === 0 && H.G('op2').you.exile.length === 0);
  const back = ex[0];
  H.t.round++; me.turn++; me.turnKey = 'k2'; me.turnSeq = (me.turnSeq || 0) + 1;
  H.activate('me:Karn, Scion of Urza', 1, { loyalty: true });
  check('-1: the silver-counter card goes to the hand', back && back.zone === 'hand' && me.you.hand.includes(back), back && back.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Monstrosity of the Lake: tap all opponents\' creatures, a stun counter on each');
row('Monstrosity', () => {
  const H = mk({ me: ['Monstrosity of the Lake', 'Grizzly Bears'], op: ['Hill Giant'], op2: ['Walking Corpse'] }, { ai: true, cards });
  const a = H.put('op:Hill Giant'), b = H.put('op2:Walking Corpse'); b.tapped = true; const mine = H.put('me:Grizzly Bears');
  for (const m of 'CCCCCCC') H.G('me').you.pool.push(m); H.ans.yesno = true;
  H.put('me:Monstrosity of the Lake');
  check('each opponent creature tapped, a stun counter on it (one already tapped too)', a.tapped && (a.counters || {}).stun === 1 && b.tapped && (b.counters || {}).stun === 1, [a.counters, b.counters]);
  check('WHO: your own creature: no tap, no counter', !mine.tapped && !(mine.counters || {}).stun, mine.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Nelly Borca: the AI suspects another player\'s creature, then goads it');
row('Nelly', () => {
  const H = mk({ me: ['Nelly Borca, Impulsive Accuser'], op: ['Hill Giant'], op2: ['Walking Corpse'] }, { ai: true, cards });
  const ne = H.put('me:Nelly Borca, Impulsive Accuser'), a = H.put('op:Hill Giant'), b = H.put('op2:Walking Corpse');
  H.turn('me', { attack: [['me:Nelly Borca, Impulsive Accuser', 'op2']] });
  check('the best opposing creature is suspected and goaded by me', a.suspected && a.goad && a.goad.by === H.G('me'), [a.suspected, !!a.goad]);
  check('WHO: Nelly is not suspected; the other opponent\'s creature is untouched', !ne.suspected && !b.suspected && !b.goad);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Claim Jumper: the search, then again while an opponent still has more lands');
row('Claim Jumper', () => {
  const H = mk({ me: ['Claim Jumper', 'Plains x3'], op: ['Forest x3'], op2: [] }, { ai: true, cards });
  for (let i = 0; i < 3; i++) H.put('op:Forest'); H.ans.yesno = true;
  const s0 = H.def('Claim Jumper').abilities.flatMap(a => a.effects || []).flatMap(e => e.sub || []).filter(e => e.op === 'search_library');
  check('reader: the repeat is the same search', s0.length === 2 && s0[1].rd && s0[1].rd.form === 'search' && s0[1].rd.repeatOf, s0.map(e => e.rd && e.rd.form));
  H.put('me:Claim Jumper');
  const pl = H.G('me').bf.filter(o => o.def.name === 'Plains');
  check('two Plains enter tapped (3 > 1 after the first)', pl.length === 2 && pl.every(o => o.tapped), H.bf('me'));
  check('WHO: the opponents get no land', H.G('op').bf.filter(o => o.def.isLand).length === 3 && H.G('op2').bf.filter(o => o.def.isLand).length === 0);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Claim Jumper: no repeat once the lands are even', () => {
  const H2 = mk({ me: ['Claim Jumper', 'Plains x3'], op: ['Forest x3'], op2: [] }, { ai: true, cards });
  H2.put('op:Forest'); H2.ans.yesno = true;
  H2.put('me:Claim Jumper');
  check('opponent with 1 land: one Plains, no repeat', H2.G('me').bf.filter(o => o.def.name === 'Plains').length === 1, H2.bf('me'));
});

console.log('Wild Ricochet: new targets for the target spell, then a copy');
row('Wild Ricochet', () => {
  const H = mk({ me: ['Wild Ricochet'], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards });
  H.respondWith('me', 'Wild Ricochet');
  H.cast('op:Lightning Bolt', { aim: 'player:me' });
  check('the Bolt no longer hits me', H.G('me').you.life === 40, H.life());
  check('the Bolt and its copy hit an opponent: 6 damage in all', H.G('op').you.life + H.G('op2').you.life === 74, H.life());
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Hellish Rebuke: each opponent permanent gains the trigger; damage to the caster sacrifices it');
row('Hellish Rebuke', () => {
  const H = mk({ me: ['Hellish Rebuke'], op: ['Prodigal Sorcerer'], op2: ['Prodigal Sorcerer'] }, { ai: true, cards });
  const p1 = H.put('op:Prodigal Sorcerer'), p2 = H.put('op2:Prodigal Sorcerer');
  H.t.active = H.G('op'); H.cast('me:Hellish Rebuke', { keepTurn: true });
  check('both opponents\' permanents gained it', (p1.gained || []).length === 1 && (p2.gained || []).length === 1);
  H.activate('op:Prodigal Sorcerer', 0, { aim: 'player:me', keepTurn: true });
  check('damage to the caster: sacrificed, its controller loses 2', p1.zone !== 'battlefield' && H.G('op').you.life === 38, [p1.zone, H.life()]);
  H.activate('op2:Prodigal Sorcerer', 0, { aim: 'player:op', keepTurn: true });
  check('WHO: damage to another player does not trigger it', p2.zone === 'battlefield' && H.G('op2').you.life === 40, [p2.zone, H.life()]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Goliath Daydreamer: the spell is exiled with a dream counter and cast from there on attack');
row('Goliath Daydreamer', () => {
  const H = mk({ me: ['Goliath Daydreamer', 'Divination'], op: [], op2: [] }, { ai: true, cards });
  const me = H.G('me'); H.put('me:Goliath Daydreamer');
  const dv = H.cast('me:Divination');
  check('Divination is in exile with a dream counter (not back in hand)', dv.zone === 'exile' && (dv.counters || {}).dream === 1, [dv.zone, dv.counters]);
  H.turn('me', {}, {});
  check('it stays in exile through the end step', dv.zone === 'exile', dv.zone);
  const h0 = me.you.hand.length;
  H.turn('me', { attack: [['me:Goliath Daydreamer', 'op']] });
  check('attacking: cast it free (drew 2 more than the draw step)', me.you.hand.length >= h0 + 3 && dv.zone !== 'exile', [h0, me.you.hand.length, dv.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Sail into the West: return wins, the spell exiles itself');
row('Sail into the West', () => {
  const H = mk({ me: ['Sail into the West', 'Hill Giant'], op: ['Walking Corpse'], op2: [] }, { ai: true, cards });
  H.put('me:Hill Giant', 'graveyard'); H.put('op:Walking Corpse', 'graveyard');
  const s = H.cast('me:Sail into the West');
  const ret = H.log(/votes for/).filter(l => /return/.test(l)).length >= 2;
  if (ret) {
    check('the spell is exiled', s.zone === 'exile', s.zone);
    check('WHO: each player returned their own card', H.z('me', 'hand').includes('Hill Giant') && H.z('op', 'hand').includes('Walking Corpse'));
  } else check('embark won: the spell goes to the graveyard', s.zone === 'graveyard', s.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Baral and Kari Zev: cast a cheaper spell sharing a type, free');
row('Baral and Kari Zev', () => {
  const H = mk({ me: ['Baral and Kari Zev', 'Divination', 'Ponder', 'Opt'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Baral and Kari Zev'); const pd = H.put('me:Ponder', 'hand'), op = H.put('me:Opt', 'hand');
  H.cast('me:Divination');
  check('Ponder (sorcery, MV 1) was cast free', pd.zone === 'graveyard', pd.zone);
  check('Opt (instant: no shared type) was not', op.zone === 'hand', op.zone);
  check('no Ragavan (a spell was cast)', !H.bf('me').includes('First Mate Ragavan'), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Baral and Kari Zev: nothing fits, Ragavan', () => {
  const H = mk({ me: ['Baral and Kari Zev', 'Divination', 'Opt'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Baral and Kari Zev'); H.put('me:Opt', 'hand');
  H.cast('me:Divination');
  check('an instant does not share a type with a sorcery: Ragavan instead', H.bf('me').includes('First Mate Ragavan') && H.z('me', 'hand').includes('Opt'), H.bf('me'));
});

console.log('Maximum Carnage: chapter I reads now (e2: goad_each, each creature goaded by you until your next turn); no gap');
row('Maximum Carnage', () => {
  const H = mk({ me: ['Maximum Carnage'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const hg = H.put('op:Hill Giant'); H.put('me:Maximum Carnage');
  check('the opponent\'s creature is goaded by me, no gap', !!hg.goad && hg.goad.by === H.G('me') && !H.skips().some(s => /other than you/.test(s)), H.skips());
});

console.log(`sim-part-t288: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
