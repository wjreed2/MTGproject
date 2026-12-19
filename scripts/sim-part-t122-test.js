#!/usr/bin/env node
'use strict';
// Part test T122: restricted mana in the pool, three seats (me, op, op2; scripts/sim-seat-harness.js).
// The pool held plain colour units: mana tapped into it by hand (legal.js tapForMana) from a source whose mana has a spending
// restriction (106.6: Cavern of Souls, Ancient Ziggurat, Unclaimed Territory, Secluded Courtyard, Delighted Halfling) came out
// as {C} or not at all, mana an effect added with a restriction (Klauth, Karn, Legacy Reforged) paid for anything, the part of
// a source's mana a payment left floating lost its restriction (Throne of Eldraine, Shang-Chi), and any floating mana paid
// {S} though no snow source made it (107.4h). Now each unit in the pool keeps its record (mana.js tagUnit: colour, `only`,
// `snow`, its rider) and every payment path spends it only where the restriction allows (Game#poolOk: casting, abilities, hand
// abilities, X, convoke; taxes and "unless … pays": never). Rows check who can spend the mana (only the seat whose pool holds
// it) and that a restricted unit cannot pay for the wrong spell or ability.
// Card rows + IR: scripts/fixtures/parts/t122-cards.json (no DB).
const { mk } = require('./sim-seat-harness');
const L = require('../engine2/live/legal');
const cards = require('./fixtures/parts/t122-cards.json').cards;
console.info = () => {};
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n));
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
let passed = 0, failed = 0;
const check = (label, cond, detail) => { if (cond) { passed++; console.log('  ✓ ' + label); } else { failed++; console.log('  ✗ ' + label + (detail !== undefined ? ' — ' + JSON.stringify(detail) : '')); } };
const fresh = () => mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
const hand = (H, s, n) => H.find(s + ':' + n, ['hand']) || H.put(s + ':' + n, 'hand');
const can = (H, s, n) => { const g = H.G(s), was = H.t.active; H.t.active = g; const o = hand(H, s, n); const i = g.castable(o, 'hand'); H.t.active = was; return !!i; };
const castNow = (H, s, n) => { const g = H.G(s), was = H.t.active; H.t.active = g; const o = hand(H, s, n); const i = g.castable(o, 'hand'); if (i) { g.cast(o, i); H.settle(); } H.t.active = was; return i ? o : null; };
const pool = (H, s) => H.G(s).you.pool.map(u => String(u) + (u.only ? '*' : '') + (u.snow ? 's' : '')).join(',');
const tap = (H, s, n, c) => { const o = H.G(s).bf.find(x => x.def.name === n) || H.put(s + ':' + n); o.sick = false; H.G(s).dirty(); return L.tapForMana(H.G(s), o, c); };
const onBf = (H, s, n) => H.G(s).bf.find(x => x.def.name === n);
const offered = (H, s, re) => L.legalActions(H.G(s)).filter(x => /^Cast /.test(x.label) && re.test(x.label)).length > 0;

for (const a of S) {
  const d = NX[a];
  console.log('seat ' + a);
  // Delighted Halfling: "Spend this mana only to cast a legendary spell, and that spell can't be countered."
  let H = fresh(); H.t.active = H.G(a); H.G(a).phase = 'main1';
  check('Delighted Halfling tapped by hand for {G}: one restricted {G} in the pool (no {C})', tap(H, a, 'Delighted Halfling', 'G') === null && pool(H, a) === 'G*');
  check('that {G} does not pay for Llanowar Elves (not legendary)', !can(H, a, 'Llanowar Elves') && pool(H, a) === 'G*');
  check('the person is not offered Llanowar Elves with it', !offered(H, a, /Llanowar Elves/));
  H.G(a).you.pool.push('C'); hand(H, a, 'Ayula, Queen Among Bears');
  check('with {C} beside it, Ayula (legendary {1}{G}) is offered and cast; the pool is empty', offered(H, a, /Ayula/) && !!castNow(H, a, 'Ayula, Queen Among Bears') && pool(H, a) === '' && H.bf(a).some(x => /^Ayula/.test(x)));
  check('Ayula, paid with that mana, can\'t be countered', !!(onBf(H, a, 'Ayula, Queen Among Bears') || {}).uncounterable || H.log(/can't be countered/).length > 0, H.log(/Ayula/, 5));
  check(d + ' (another seat) has no mana in its pool and cannot cast Ayula from it', pool(H, d) === '' && !can(H, d, 'Ayula, Queen Among Bears'));
  // Ancient Ziggurat: "Spend this mana only to cast a creature spell." (its only ability: before, it could not be tapped by hand)
  H = fresh(); H.t.active = H.G(a);
  check('Ancient Ziggurat tapped by hand for {R}: a restricted {R} floats', tap(H, a, 'Ancient Ziggurat', 'R') === null && pool(H, a) === 'R*');
  H.put(d + ':Llanowar Elves');
  check('that {R} does not pay for Lightning Bolt (not a creature spell)', !can(H, a, 'Lightning Bolt'));
  H.G(a).you.pool.push('G');
  check('with {G} it does not pay for Fireball X=1 either', !can(H, a, 'Fireball'));
  check('it pays for Siege Wurm with convoke (creature spell): restricted {R} + {G} + creatures tapped', (() => { H.G(a).phase = 'main2'; for (const n of ['Llanowar Elves', 'Birds of Paradise', 'Elvish Archdruid', 'Kitchen Finks', 'Tireless Tracker']) H.put(a + ':' + n); return !!castNow(H, a, 'Siege Wurm') && pool(H, a) === ''; })(), pool(H, a));
  // Cavern of Souls / Unclaimed Territory: "a creature spell of the chosen type"
  H = fresh(); H.t.active = H.G(a);
  { const cv = H.put(a + ':Cavern of Souls'); cv.chosenType = 'elf'; }
  check('Cavern of Souls (Elf) tapped by hand for {G}: restricted {G}', tap(H, a, 'Cavern of Souls', 'G') === null && pool(H, a) === 'G*');
  check('it pays for Llanowar Elves (Elf) and not for Ayula (Bear)', (() => { const ay = can(H, a, 'Ayula, Queen Among Bears'); return !ay && !!castNow(H, a, 'Llanowar Elves'); })());
  H = fresh(); H.t.active = H.G(a);
  { const ut = H.put(a + ':Unclaimed Territory'); ut.chosenType = 'bear'; }
  check('Unclaimed Territory (Bear) tapped by hand: restricted unit; Llanowar Elves (Elf) refused', tap(H, a, 'Unclaimed Territory', 'G') === null && pool(H, a) === 'G*' && !can(H, a, 'Llanowar Elves'));
  check('Cavern of Souls tapped for {C} stays plain mana: it pays for Mind Stone', (() => { const H2 = fresh(); H2.t.active = H2.G(a); const cv = H2.put(a + ':Cavern of Souls'); cv.chosenType = 'elf'; tap(H2, a, 'Cavern of Souls', 'C'); tap(H2, a, 'Snow-Covered Forest'); return pool(H2, a) === 'C,Gs' && !!castNow(H2, a, 'Mind Stone'); })());
  // Secluded Courtyard: "… a creature spell of the chosen type or activate an ability of a creature source"
  H = fresh(); H.t.active = H.G(a);
  { const sc = H.put(a + ':Secluded Courtyard'); sc.chosenType = 'dragon'; }
  H.put(a + ':Shivan Dragon'); H.put(a + ':Mind Stone');
  check('Secluded Courtyard (Dragon) tapped by hand for {R}: restricted', tap(H, a, 'Secluded Courtyard', 'R') === null && pool(H, a) === 'R*');
  { const g = H.G(a), ms = onBf(H, a, 'Mind Stone'), rec = ms.def.activated.find(r => /draw/i.test(r.a.text || ''));
    check('that {R} does not pay Mind Stone\'s {1} ability (an artifact\'s)', !g.activatable(ms, rec)); }
  { const g = H.G(a), sd = onBf(H, a, 'Shivan Dragon'), rec = sd.def.activated[0];
    const info = g.activatable(sd, rec);
    check('it pays Shivan Dragon\'s {R}: +1/+0 (an ability of a Dragon creature source)', !!info && (g.activate(sd, rec, info), H.settle(), pool(H, a) === '') && H.pt(a + ':Shivan Dragon') === '6/5', H.pt(a + ':Shivan Dragon')); }
  // Throne of Eldraine: "Add four mana of any one color. Spend this mana only to cast monocolored spells of the chosen color."
  H = fresh(); H.t.active = H.G(a);
  { const th = H.put(a + ':Throne of Eldraine'); th.chosenColor = 'G'; }
  check('Throne of Eldraine (green) pays Llanowar Elves; the other three {G} float restricted', !!castNow(H, a, 'Llanowar Elves') && pool(H, a) === 'G*,G*,G*', pool(H, a));
  H.put(d + ':Grizzly Bears');
  check('the floating {G}{G}{G} does not pay for Mind Stone (colourless) nor Lightning Bolt', !can(H, a, 'Mind Stone') && !can(H, a, 'Lightning Bolt'));
  check('it pays for Ayula (monocolored green)', !!castNow(H, a, 'Ayula, Queen Among Bears') && pool(H, a) === 'G*');
  H.G(a)._phase('main2');
  check('the restricted mana left empties as the step ends', pool(H, a) === '');
  // Shang-Chi: "Add two mana of any one color. Spend this mana only to activate abilities of creature sources."
  H = fresh(); H.t.active = H.G(a);
  H.put(a + ':Shang-Chi, Master of Kung Fu'); H.put(a + ':Shivan Dragon');
  { const g = H.G(a), sd = onBf(H, a, 'Shivan Dragon'), rec = sd.def.activated[0], info = g.activatable(sd, rec);
    if (info) { g.activate(sd, rec, info); H.settle(); }
    check('Shang-Chi pays Shivan Dragon\'s {R}; the other unit floats restricted', !!info && pool(H, a) === 'R*', pool(H, a));
    check('that unit does not pay for Lightning Bolt', !can(H, a, 'Lightning Bolt')); }
  // Klauth: "Whenever Klauth attacks, add X mana in any combination of colors … Spend this mana only to cast spells. Until end of
  // turn, you don't lose this mana" (an effect adds it): a real turn, the checks made in main phase 2
  H = fresh();
  { const g = H.G(a); H.put(a + ':Klauth, Unrivaled Ancient'); H.put(a + ':Mind Stone'); hand(H, a, 'Llanowar Elves'); for (const o of g.bf) if (g.isLandObj && g.isLandObj(o)) o.tapped = true;
    const seen = {};
    H.turn(a, { attack: [[a + ':Klauth, Unrivaled Ancient', d]], main2: () => {
      if (seen.done) return; seen.done = true;
      seen.pool = pool(H, a); seen.dpool = pool(H, d);
      const ms = onBf(H, a, 'Mind Stone'), mrec = ms.def.activated.find(r => /draw/i.test(r.a.text || ''));
      seen.stone = !!g.activatable(ms, mrec);
      seen.elves = !!castNow(H, a, 'Llanowar Elves');
      seen.after = pool(H, a);
      seen.dcan = can(H, d, 'Llanowar Elves');
    } });
    check('Klauth\'s attack trigger adds four restricted units that last into main phase 2', (seen.pool || '').split(',').length === 4 && seen.pool.split(',').every(u => /\*/.test(u)), seen.pool);
    check('they do not pay Mind Stone\'s ability', seen.stone === false);
    check('they pay for Llanowar Elves (a spell); three are left', seen.elves === true && (seen.after || '').split(',').length === 3, seen.after);
    check(d + '\'s pool is empty and ' + d + ' cannot spend ' + a + '\'s mana', seen.dpool === '' && seen.dcan === false);
    check('the skip "the mana is not restricted" is gone', !H.skips().some(x => /not restricted/.test(x)), H.skips()); }
  // Karn, Legacy Reforged: "add {C} for each artifact you control. This mana can't be spent to cast nonartifact spells."
  H = fresh(); H.t.active = H.G(a);
  { const g = H.G(a), kn = H.put(a + ':Karn, Legacy Reforged'); H.put(a + ':Sol Ring'); H.put(a + ':Mind Stone');
    const E = require('../engine2/sim/effects'); const rec = kn.def.triggers[0];
    E.run(g, rec.a.effects, { src: kn, rec, ability: rec.a, abilityText: rec.a.text, trigger: true, evt: {} });
    check('Karn\'s upkeep trigger adds {C} for each of its three artifacts (itself, Sol Ring, Mind Stone): only artifact spells may spend it', pool(H, a) === 'C*,C*,C*', pool(H, a));
    check('it does not pay for Llanowar Elves', (() => { g.you.pool.push('G'); const r = !can(H, a, 'Fireball'); g.you.pool.pop(); return r; })() && !can(H, a, 'Llanowar Elves'));
    check('it pays for Coldsteel Heart (an artifact spell)', !!castNow(H, a, 'Coldsteel Heart') && pool(H, a) === 'C*', pool(H, a)); }
  // Snow: {S} is paid only by mana a snow source made (107.4h), floating or not
  H = fresh(); H.t.active = H.G(a);
  check('a Forest tapped into the pool does not pay Icehide Golem\'s {S}', tap(H, a, 'Forest') === null && pool(H, a) === 'G' && !can(H, a, 'Icehide Golem'));
  H = fresh(); H.t.active = H.G(a);
  check('a Snow-Covered Forest tapped into the pool pays it', tap(H, a, 'Snow-Covered Forest') === null && pool(H, a) === 'Gs' && !!castNow(H, a, 'Icehide Golem'));
  H = fresh(); H.t.active = H.G(a); H.G(a).you.pool.push('G');
  check('plain floating mana does not pay {S}', !can(H, a, 'Icehide Golem'));
  check(d + ': a snow unit in ' + a + '\'s pool pays nothing for ' + d, (() => { tap(H, a, 'Snow-Covered Forest'); return !can(H, d, 'Icehide Golem'); })());
  // Who: taxes and "unless … pays" never take restricted mana
  H = fresh(); H.t.active = H.G(a); tap(H, a, 'Ancient Ziggurat', 'G');
  check('restricted mana does not pay a generic tax (planPayment with no spend test)', !require('../engine2/sim/mana').planPayment({ generic: 1, pips: [] }, H.G(a).you.pool, []));
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
