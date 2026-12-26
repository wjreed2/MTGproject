#!/usr/bin/env node
'use strict';
// Prod playtest logs (Manford's Tymna Tokens games, 26 Dec 2026): what the engine misread there. Each row sets a board on the
// three-seat table of scripts/sim-seat-harness.js and checks the outcome the rules give.
// Card rows + IR (prod's card_semantics): scripts/fixtures/parts/prodlogs-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const { parseCost } = require('../engine2/sim/mana');
const cards = require(path.join(__dirname, 'fixtures/parts/prodlogs-cards.json')).cards.filter(c => c && c.row);

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const table = (me, op, op2) => mk({ me, op: op || ['Plains x8'], op2: op2 || ['Plains x8'] }, { ai: true, cards });
const puts = (H, seat, name, n) => { for (let i = 0; i < n; i++) H.put(seat + ':' + name); };

console.log('Tymna the Weaver: X is the number of opponents dealt COMBAT damage this turn, not the opponents left (DT9H8R turns 6, 9, 10)');
row('Tymna the Weaver', () => {
  // [attackers → seats], noncombat damage to op2 first, the X the rules give
  for (const [label, attack, shock, want] of [
    ['Tymna alone hits one opponent', [['me:Tymna the Weaver', 'op']], false, 1],
    ['two attackers, one opponent each', [['me:Tymna the Weaver', 'op'], ['me:Grizzly Bears', 'op2']], false, 2],
    ['Shock to the other opponent is not combat damage', [['me:Tymna the Weaver', 'op']], true, 1],
  ]) {
    const H = table(['Tymna the Weaver', 'Grizzly Bears', 'Shock', 'Mountain x10', 'Swamp x10', 'Plains x10']);
    puts(H, 'me', 'Mountain', 1);
    H.put('me:Tymna the Weaver'); H.put('me:Grizzly Bears');
    if (shock) H.cast('me:Shock', { aim: 'op2' });
    const g = H.G('me'), hand0 = g.you.hand.length, life0 = g.you.life;
    H.turn('me', { attack });
    const drew = g.you.hand.length - hand0 - 1;   // (the draw step's card)
    // lifelink: Tymna's 2 combat damage gives 2 life back, so the life paid is (life0 + 2) − life now
    check(`${label}: draws ${want}`, drew === want, { drew, life0, life: g.you.life, log: H.log(/Tymna/, 10) });
    check(`${label}: pays ${want} life`, life0 + 2 - g.you.life === want, { life0, life: g.you.life });
  }
});

console.log('Tainted lands: "{T}: Add {B} or {R}. Activate only if you control a Swamp." (DT9H8R: Rakdos cast Feed the Swarm off Tainted Peak + Mountain)');
row('Tainted Peak', () => {
  const H = table(['Tainted Peak', 'Mountain x5', 'Swamp x5', 'Feed the Swarm']);
  H.put('me:Tainted Peak'); H.put('me:Mountain');
  const g = H.G('me'), fs = H.put('me:Feed the Swarm', 'hand');
  const tp = () => (g.sources().find(s => s.obj.def.name === 'Tainted Peak') || {}).units;
  check('no Swamp: Tainted Peak makes only {C}', JSON.stringify(tp()) === '["C"]', tp());
  check('no Swamp: {1}{B} cannot be paid', !g.planPay(parseCost('{1}{B}'), fs && (fs.o || fs)), null);
  H.put('me:Swamp');
  const u = (tp() || []).join('');
  check('with a Swamp: Tainted Peak makes {B} or {R} too', /B/.test(u) && /R/.test(u), tp());
});
row('Tainted Wood', () => {
  const H = table(['Tainted Wood', 'Forest x5', 'Swamp x5']);
  H.put('me:Tainted Wood'); H.put('me:Forest');
  const g = H.G('me'), tw = () => (g.sources().find(s => s.obj.def.name === 'Tainted Wood') || {}).units;
  check('no Swamp: Tainted Wood makes only {C}', JSON.stringify(tw()) === '["C"]', tw());
});

console.log('Painlands: "{T}: Add {B} or {R}. This land deals 1 damage to you." (DT9H8R: Sulfurous Springs tapped for {B} with no damage)');
for (const [land, col, cost] of [['Sulfurous Springs', 'Swamp', '{B}'], ['Shivan Reef', 'Island', '{R}'], ['Llanowar Wastes', 'Forest', '{B}'], ['Yavimaya Coast', 'Forest', '{G}']]) row(land, () => {
  const H = table([land, 'Plains x5', 'Feed the Swarm']);
  H.put('me:' + land);
  const g = H.G('me'), life0 = g.you.life;
  const plan = g.planPay(parseCost(cost), null);
  check(`${land}: ${cost} can be paid`, !!plan, null);
  if (plan) { g.pay(plan); if (g.flush) g.flush(); }
  check(`${land}: paying ${cost} deals 1 damage to you`, g.you.life === life0 - 1, { life0, life: g.you.life });
});

row('Yavimaya Coast at 1 life (house: the AI must not pay a painland\'s damage that kills it)', () => {
  const { makePilot } = require('../engine2/sim/pilot');
  for (const [life, forest, cast] of [[1, false, false], [2, false, true], [1, true, true]]) {
    const H = table(['Yavimaya Coast', 'Forest', 'Llanowar Elves', 'Island x30']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    H.put('me:Yavimaya Coast'); if (forest) H.put('me:Forest'); H.put('me:Llanowar Elves', 'hand'); g.you.life = life;
    g.you.library.filter(o => /Forest/.test(o.def.name)).forEach(o => g.move(o, 'exile'));   // (no green source but what the row puts)
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g) });
    const L = H.log(/./, 99999).slice(n0);
    check(`Llanowar Elves at ${life} life off Yavimaya Coast${forest ? ' and a Forest' : ''}: ${cast ? 'cast' : 'held'}, alive`, L.some(x => /cast Llanowar Elves/.test(x)) === cast && g.you.life > 0, [L.filter(x => /cast|damage|out/.test(x)), g.you.life]);
  }
});

console.log('Rakdos, the Showstopper: "flip a coin for each creature that isn\'t a Demon, Devil, or Imp. Destroy each creature whose coin comes up tails."');
row('Rakdos, the Showstopper', () => {
  let destroyed = 0, total = 0, kept = 0;
  for (let seed = 0; seed < 6; seed++) {
    const H = table(['Rakdos, the Showstopper', 'Grizzly Bears', 'Mountain x10', 'Swamp x10'], ['Hill Giant', 'Craw Wurm', 'Plains x10'], ['Grizzly Bears', 'Plains x10']);
    puts(H, 'me', 'Mountain', 3); puts(H, 'me', 'Swamp', 3);
    H.put('me:Grizzly Bears'); H.put('op:Hill Giant'); H.put('op:Craw Wurm'); H.put('op2:Grizzly Bears');
    for (let i = 0; i < seed; i++) H.G('me').rng();
    H.cast('me:Rakdos, the Showstopper');
    const left = H.bf('me').filter(n => n === 'Grizzly Bears').length + H.bf('op').filter(n => /Giant|Wurm/.test(n)).length + H.bf('op2').filter(n => n === 'Grizzly Bears').length;
    total += 4; destroyed += 4 - left;
    if (H.bf('me').includes('Rakdos, the Showstopper')) kept++;
    check(`seed ${seed}: no gap`, H.skips().filter(s => /Showstopper/.test(s)).length === 0, H.skips());
  }
  check('Rakdos (a Demon) never flips for itself', kept === 6, kept);
  check('some creatures are destroyed and some survive over 24 coins', destroyed > 0 && destroyed < total, { destroyed, total });
});

console.log('The table log says where a card from a graveyard went in the library (6M9MC5: Mystic Sanctuary\'s Opt "is shuffled" though it went on top)');
row('graveyard → library caption', () => {
  const { Stream } = require('../engine2/live/stream');
  for (const [where, want] of [['top', /on top of/], ['bottom', /on the bottom of/], ['middle', /is shuffled from/]]) {
    const H = table(['Opt', 'Island x20']); const g = H.G('me');
    const o = g.you.library.find(x => x.def.name === 'Opt'); g.move(o, 'graveyard'); H.settle();
    const ops = []; const st = new Stream(H.t, { emit: x => ops.push(x) }, { human: 0 }); st.live = true; st.sync(); st.flush(); ops.length = 0;
    g.move(o, 'library'); const L = g.you.library; L.splice(L.indexOf(o), 1);
    if (where === 'top') L.unshift(o); else if (where === 'bottom') L.push(o); else L.splice(5, 0, o);
    st.sync(); st.flush();
    const line = (ops.find(x => x.type === 'move' && /Opt/.test(x.text || '')) || {}).text;
    check(`Opt put on the ${where}: "${want.source}"`, want.test(line || ''), line);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
