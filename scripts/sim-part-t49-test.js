#!/usr/bin/env node
'use strict';
// Part test T49 (12 Dec, effect-level words:restriction): rows played on the three-seat table of scripts/sim-seat-harness.js.
// Real cards; card rows + IR in scripts/fixtures/parts/t49-cards.json.
//   fly lock      lock fly_block_fly "Creatures with flying can block only creatures with flying." (Dense Canopy, Chaosphere;
//                 Table#onlyFliersWhy, canBlock / cantBlockWhy): every player's fliers, its controller's too; non-fliers unbound
//   enchanted     rdr.blockOnlyFliersEnch "Enchanted creature can block only creatures with flying." (Stratus Walk, Air Bladder):
//   fliers only   the host only, gone with the Aura
//   only alone    "can only attack alone" (Master of Cruelties' card rule: otherCard atk.onlyAlone; Errantry's host: rdr.enchAtk,
//                 Table#cardRules) and "Enchanted creature ... can't attack alone" (Sightless Brawler bestowed): Game#attackAllBad,
//                 pruneAttackers (the AI), the person refused with the card's words
//   landwalk loss "loses all landwalk abilities" / "loses forestwalk" until end of turn (Hammerheim, Scarwood Hag: LOSE_KW), "All
//                 creatures lose flying and islandwalk" (Mystic Decree: lose:<kw> after every gain, Lord of Atlantis's too)
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t49-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const unreadOf = d => { const out = []; const w = l => { for (const e of l || []) { if (!e) continue; if (e.rd && e.rd.unread) out.push(e.op + ': ' + e.rd.unread); w(e.sub); if (e.modes && e.modes.options) for (const o of e.modes.options) w([].concat(o)); } };
  for (const k of ['triggers', 'statics', 'activated', 'replacements', 'loyaltyAbilities']) for (const r of d[k] || []) w((r.a || r).effects); return out; };
const attach = (H, aura, host) => { const a = H.put(aura); a.attachedTo = H.ref(host).o; H.G(aura.split(':')[0]).dirty(); if (H.t.crossDirty !== undefined) H.t.crossDirty = true; return a; };

for (const [lock, extra] of [['Dense Canopy', []], ['Chaosphere', ['Giant Spider']]]) {
  console.log(lock + ': creatures with flying can block only creatures with flying');
  row(lock, () => {
    const H = mk({ me: [lock, 'Serra Angel', 'Hill Giant'], op: ['Wind Drake', 'Hill Giant', 'Serra Angel'], op2: ['Wind Drake'] }, { cards });
    check(lock + ': nothing unread', unreadOf(H.def(lock)).length === 0, unreadOf(H.def(lock)));
    const me = H.G('me'), op = H.G('op'), op2 = H.G('op2'), T = H.t;
    const angel = H.put('me:Serra Angel'), giant = H.put('me:Hill Giant');
    const drake = H.put('op:Wind Drake'), ogiant = H.put('op:Hill Giant'), oangel = H.put('op:Serra Angel'), drake2 = H.put('op2:Wind Drake');
    check('without the lock: the opponent\'s Wind Drake may block a Hill Giant', T.canBlock(op, drake, me, giant));
    const c = H.put('me:' + lock);
    check('with it: the opponent\'s Wind Drake can\'t block my Hill Giant', !T.canBlock(op, drake, me, giant));
    check('… nor can the other opponent\'s (WHO: every player\'s fliers)', !T.canBlock(op2, drake2, me, giant));
    check('… nor my own Serra Angel block their Hill Giant (its controller\'s too)', !T.canBlock(me, angel, op, ogiant));
    check('a flier may still block a flier', T.canBlock(op, drake, me, angel));
    check('a creature without flying blocks as before (Hill Giant on Hill Giant)', T.canBlock(op, ogiant, me, giant));
    check('the person is told why, naming the card', new RegExp(lock + ': Creatures with flying can block only').test(T.cantBlockWhy(op, drake, me, giant)), T.cantBlockWhy(op, drake, me, giant));
    if (lock === 'Chaosphere') check('Chaosphere: creatures without flying have reach (Hill Giant blocks Serra Angel)', T.canBlock(op, ogiant, me, angel));
    me.move(c, 'graveyard'); H.settle();
    check('the card gone: the Drake blocks the Giant again', T.canBlock(op, drake, me, giant));
  });
}

for (const aura of ['Stratus Walk', 'Air Bladder']) {
  console.log(aura + ': enchanted creature has flying and can block only creatures with flying');
  row(aura, () => {
    const H = mk({ me: ['Hill Giant'], op: [aura, 'Hill Giant', 'Wind Drake'] }, { cards });
    check(aura + ': nothing unread', unreadOf(H.def(aura)).length === 0, unreadOf(H.def(aura)));
    const me = H.G('me'), op = H.G('op'), T = H.t;
    const giant = H.put('me:Hill Giant'), ogiant = H.put('op:Hill Giant'), drake = H.put('op:Wind Drake');
    const a = attach(H, 'op:' + aura, 'op:Hill Giant');
    check('the host has flying', op.chars(ogiant).keywords.has('flying'), [...op.chars(ogiant).keywords]);
    check('the host can\'t block a creature without flying', !T.canBlock(op, ogiant, me, giant));
    check('the reason names the Aura', new RegExp(aura + ': enchanted creature can block only').test(T.cantBlockWhy(op, ogiant, me, giant)), T.cantBlockWhy(op, ogiant, me, giant));
    check('another creature of the same player is not bound (Wind Drake blocks the Giant)', T.canBlock(op, drake, me, giant));
    op.move(a, 'graveyard'); H.settle();
    check('the Aura gone: the Giant blocks the Giant', T.canBlock(op, ogiant, me, giant));
  });
}

console.log('Master of Cruelties / Errantry: can only attack alone; Sightless Brawler: can\'t attack alone');
row('alone', () => {
  const H = mk({ me: ['Master of Cruelties', 'Hill Giant', 'Errantry', 'Wind Drake', 'Sightless Brawler', 'Serra Angel'], op: ['Hill Giant'] }, { cards });
  for (const n of ['Errantry', 'Sightless Brawler']) check(n + ': nothing unread', unreadOf(H.def(n)).length === 0, unreadOf(H.def(n)));
  check('Master of Cruelties: only its combat-damage rider stays unread', unreadOf(H.def('Master of Cruelties')).every(x => /assigns no combat damage/.test(x)), unreadOf(H.def('Master of Cruelties')));
  const me = H.G('me');
  const mc = H.put('me:Master of Cruelties'), giant = H.put('me:Hill Giant'), drake = H.put('me:Wind Drake'), angel = H.put('me:Serra Angel');
  check('Master alone: legal', !me.attackAllBad([mc]));
  const bad = me.attackAllBad([mc, giant]);
  check('Master with the Giant: refused, naming Master of Cruelties', bad && bad.o === mc && /Master of Cruelties: This creature can only attack alone/.test(bad.why), bad && bad.why);
  check('the AI\'s declaration drops Master and keeps the Giant', me.pruneAttackers([mc, giant]).map(o => o.def.name).join() === 'Hill Giant');
  attach(H, 'me:Errantry', 'me:Wind Drake');
  check('Errantry: the host gets +3/+0', H.pt('me:Wind Drake') === '5/2', H.pt('me:Wind Drake'));
  const b2 = me.attackAllBad([drake, giant]);
  check('the enchanted Drake with the Giant: refused, naming the Drake and the words', b2 && b2.o === drake && /can only attack alone/.test(b2.why), b2 && b2.why);
  check('the enchanted Drake alone: legal', !me.attackAllBad([drake]));
  const br = attach(H, 'me:Sightless Brawler', 'me:Serra Angel');
  const b3 = me.attackAllBad([angel]);
  check('Sightless Brawler on Serra Angel: the Angel alone is refused', b3 && b3.o === angel && /can't attack alone/.test(b3.why), b3 && b3.why);
  check('… the Angel with the Giant: legal', !me.attackAllBad([angel, giant]));
  check('the Aura itself is not an attacker bound by its own line', br.attachedTo === angel);
});

console.log('Hammerheim / Scarwood Hag: target creature loses landwalk until end of turn');
row('walk loss', () => {
  const H = mk({ me: ['Hammerheim', 'Scarwood Hag', 'Hill Giant', 'Swamp', 'Forest'], op: ['Bog Wraith', 'Shanodin Dryads'], op2: ['Bog Wraith'] }, { cards });
  for (const n of ['Hammerheim', 'Scarwood Hag']) check(n + ': nothing unread', unreadOf(H.def(n)).length === 0, unreadOf(H.def(n)));
  const me = H.G('me'), op = H.G('op'), T = H.t;
  H.put('me:Hill Giant'); H.put('me:Swamp'); H.put('me:Forest');
  const wraith = H.put('op:Bog Wraith'), dry = H.put('op:Shanodin Dryads'), wraith2 = H.put('op2:Bog Wraith');
  const giant = H.ref('me:Hill Giant').o;
  check('before: my Hill Giant can\'t block Bog Wraith (I control a Swamp)', !T.canBlock(me, giant, op, wraith));
  H.put('me:Hammerheim');
  check('Hammerheim activated at the opponent\'s Bog Wraith', H.activate('me:Hammerheim', 0, { aim: wraith }) === true, H.skips());
  check('Bog Wraith lost swampwalk', !op.chars(wraith).keywords.has('swampwalk'), [...op.chars(wraith).keywords]);
  check('… my Giant may block it now', T.canBlock(me, giant, op, wraith));
  check('the other Bog Wraith keeps it (WHO: the target only)', H.G('op2').chars(wraith2).keywords.has('swampwalk'));
  H.put('me:Scarwood Hag');
  check('Scarwood Hag activated at Shanodin Dryads', H.activate('me:Scarwood Hag', 1, { aim: dry }) === true, H.skips());
  check('the Dryads lost forestwalk', !op.chars(dry).keywords.has('forestwalk') && T.canBlock(me, giant, op, dry), [...op.chars(dry).keywords]);
  H.turn('op', {});
  check('after end of turn: both walk again', op.chars(wraith).keywords.has('swampwalk') && op.chars(dry).keywords.has('forestwalk'));
});

console.log('Mystic Decree: all creatures lose flying and islandwalk');
row('decree', () => {
  const H = mk({ me: ['Mystic Decree', 'Wind Drake'], op: ['Lord of Atlantis', 'Merfolk of the Pearl Trident', 'Serra Angel'] }, { cards });
  check('Mystic Decree: nothing unread', unreadOf(H.def('Mystic Decree')).length === 0, unreadOf(H.def('Mystic Decree')));
  const me = H.G('me'), op = H.G('op');
  const drake = H.put('me:Wind Drake'); H.put('op:Lord of Atlantis'); const mf = H.put('op:Merfolk of the Pearl Trident'), sa = H.put('op:Serra Angel');
  check('before: the Merfolk has islandwalk from the Lord', op.chars(mf).keywords.has('islandwalk'), [...op.chars(mf).keywords]);
  H.put('me:Mystic Decree');
  check('the opponent\'s Merfolk loses the Lord\'s islandwalk', !op.chars(mf).keywords.has('islandwalk'), [...op.chars(mf).keywords]);
  check('the opponent\'s Serra Angel loses flying', !op.chars(sa).keywords.has('flying'));
  check('my own Wind Drake loses flying too (all creatures)', !me.chars(drake).keywords.has('flying'));
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
