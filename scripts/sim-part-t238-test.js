#!/usr/bin/env node
'use strict';
// Part test T238 (14 Dec, top-10000 words:cost_increase): spell and ability cost increases read as table locks
// (read/restriction.js) and charged by Table#spellTax / #spellFloor / #actTax, on the three-seat table of
// scripts/sim-seat-harness.js. Real cards; card rows + IR in scripts/fixtures/parts/t238-cards.json.
//   turn tax      Tithe Taker: "During your turn, spells your opponents cast cost {1} more to cast and abilities your opponents
//                 activate cost {1} more to activate unless they're mana abilities" (spell_tax onTurn 'lock' + act_tax)
//   ability tax   Suppression Field: "Activated abilities cost {2} more to activate unless they're mana abilities" (act_tax, all
//                 players; loyalty abilities too: Game#loyaltyOptions / #activateLoyalty)
//   floor         Trinisphere: "As long as this artifact is untapped, each spell that would cost less than three mana to cast
//                 costs three mana to cast" (spell_floor, untapped; applied after increases and reductions, 601.2f)
//   per spell     Damping Sphere: "Each spell a player casts costs {1} more to cast for each other spell that player has cast
//                 this turn" (spell_tax perOther) and its land mana replacement (land_mana: Game#sources), with Ritual of
//                 Subdual's "it produces colorless mana instead of any other type"
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t238-cards.json')).cards;
const L = require('../engine2/live/legal');
const RC = require('../engine2/sim/read/cost');
const RR = require('../engine2/sim/read/replacement');

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const pool = (g, s) => { g.you.pool.length = 0; for (const c of s) g.you.pool.push(c); };
const total = c => c ? c.generic + c.pips.length : null;
const costOf = (H, seat, name, mana) => { const g = H.G(seat), ob = H.find(seat + ':' + name, ['hand']) || H.put(seat + ':' + name, 'hand'); pool(g, mana != null ? mana : 'WUBRGWUBRGCCCC'); const i = g.castable(ob, 'hand'); g.you.pool.length = 0; return i ? i.cost : null; };
const gaps = H => H.skips().filter(x => !/: keyword: afterlife$/.test(x));   // (Game#audit's afterlife record: T110's allow, not this part)
const actCost = (H, s, mana) => { const { g, o } = H.ref(s); pool(g, mana != null ? mana : 'CCCCCC'); const i = g.activatable(o, o.def.activated[0]); g.you.pool.length = 0; return i ? i.cost : null; };

console.log('the readers');
row('readers', () => {
  const H = mk({ me: ['Tithe Taker', 'Trinisphere', 'Damping Sphere', 'Suppression Field', 'Ritual of Subdual'] }, { ai: true, cards });
  for (const n of ['Tithe Taker', 'Trinisphere', 'Damping Sphere', 'Suppression Field']) {
    const d = H.def(n), es = d.abilities.flatMap(a => (a.effects || []).filter(e => e.op === 'cost_increase').map(e => RC.read(e, a, d)));
    check(`${n}: its cost increase is read (a table lock)`, es.length && es.every(r => !r.unread && r.scope === 'tax'), es);
  }
  for (const n of ['Damping Sphere', 'Ritual of Subdual']) {
    const d = H.def(n), r = d.abilities.filter(a => a.kind === 'replacement').map(a => RR.read({ a }, d));
    check(`${n}: its land mana replacement is read`, r.length === 1 && !r[0].unread && r[0].by === 'restriction', r);
  }
});

console.log('Tithe Taker: during its controller\'s turn, opponents pay {1} more');
row('Tithe Taker spells', () => {
  const H = mk({ me: ['Opt'], op: ['Tithe Taker', 'Opt'], op2: ['Opt'] }, { ai: true, cards });
  H.put('op:Tithe Taker'); H.t.active = H.G('op');
  check('WHO: seat 1 (an opponent) pays {1}{U} for Opt on op\'s turn', total(costOf(H, 'me', 'Opt')) === 2, costOf(H, 'me', 'Opt'));
  check('WHO: seat 3 (an opponent) pays {1}{U} too', total(costOf(H, 'op2', 'Opt')) === 2, costOf(H, 'op2', 'Opt'));
  check('WHO: its controller pays {U}', total(costOf(H, 'op', 'Opt')) === 1, costOf(H, 'op', 'Opt'));
  check('AI: with only {U} seat 1 cannot start Opt on op\'s turn', costOf(H, 'me', 'Opt', 'U') === null);
  check('with {U}{C} it can', total(costOf(H, 'me', 'Opt', 'UC')) === 2);
  H.t.active = H.G('me');
  check('not op\'s turn: seat 1 pays {U}', total(costOf(H, 'me', 'Opt', 'U')) === 1, costOf(H, 'me', 'Opt', 'U'));
  check('no gaps', gaps(H).length === 0, gaps(H));
});
row('Tithe Taker abilities', () => {
  const H = mk({ me: ['Prodigal Sorcerer', 'Llanowar Elves', 'Jace Beleren'], op: ['Tithe Taker', 'Prodigal Sorcerer'], op2: [] }, { ai: true, cards });
  H.put('op:Tithe Taker'); H.put('me:Prodigal Sorcerer'); H.put('me:Llanowar Elves'); H.put('op:Prodigal Sorcerer'); H.t.active = H.G('op');
  check('WHO: seat 1\'s Prodigal Sorcerer costs {1} and {T} on op\'s turn', total(actCost(H, 'me:Prodigal Sorcerer')) === 1, actCost(H, 'me:Prodigal Sorcerer'));
  const elf = () => H.G('me').bf.find(o => o.def.name === 'Llanowar Elves');
  elf().tapped = true; H.G('me').dirty();
  check('AI: with no mana it cannot activate it', actCost(H, 'me:Prodigal Sorcerer', '') === null, [actCost(H, 'me:Prodigal Sorcerer', ''), H.src('me')]);
  elf().tapped = false; H.G('me').dirty();
  check('WHO: op\'s own Prodigal Sorcerer costs nothing more', total(actCost(H, 'op:Prodigal Sorcerer', '')) === 0);
  check('a mana ability is not taxed: Llanowar Elves still makes {G}', H.src('me').some(s => /^Llanowar Elves:\["G"\]$/.test(s)), H.src('me'));
  const g = H.G('me'), j = H.put('me:Jace Beleren');
  g.you.pool.length = 0; H.G('me').bf.find(o => o.def.name === 'Llanowar Elves').tapped = true; g.dirty();
  check('a loyalty ability is taxed too: none offered with no mana', g.loyaltyOptions(j).length === 0);
  H.G('me').bf.find(o => o.def.name === 'Llanowar Elves').tapped = false; g.dirty();
  check('with Llanowar Elves untapped the loyalty abilities are offered', g.loyaltyOptions(j).length > 0);
  g.activateLoyalty(j, j.def.loyaltyAbilities[0]); H.settle();
  check('activating one pays {1}: Llanowar Elves tapped', H.G('me').bf.find(o => o.def.name === 'Llanowar Elves').tapped, H.bf('me'));
  check('no gaps', gaps(H).length === 0, gaps(H));
});
row('Tithe Taker: the person\'s seat sees the cost', () => {
  const H = mk({ me: ['Opt', 'Prodigal Sorcerer', 'Jace Beleren'], op: ['Tithe Taker'], op2: [] }, { cards });
  H.put('op:Tithe Taker'); H.put('me:Prodigal Sorcerer'); const g = H.G('me'); H.find('me:Opt') && H.put('me:Opt', 'hand'); H.put('me:Jace Beleren');
  H.t.active = H.G('op'); g.phase = 'main1'; pool(g, 'UUUU');
  const acts = L.legalActions(g);
  const opt = acts.find(a => a.type === 'cast' && /Opt/.test(a.label)), ps = acts.find(a => a.type === 'activate' && /Prodigal Sorcerer/.test(a.label));
  check('person: Opt shown as {1}{U}', opt && opt.cost === '{1}{U}', opt && opt.cost);
  check('person: Prodigal Sorcerer shown as {1}', ps && ps.cost === '{1}', ps && ps.cost);
  H.t.active = g;
  const acts2 = L.legalActions(g), jl = acts2.find(a => a.type === 'activate' && /Jace Beleren \(/.test(a.label));
  check('person, own turn: Opt shown as {U}', (acts2.find(a => a.type === 'cast' && /Opt/.test(a.label)) || {}).cost === '{U}');
  check('person, own turn: no tax on loyalty', jl && !/\{1\}/.test(jl.cost), jl && jl.cost);
  g.you.pool.length = 0;
});

console.log('Suppression Field: every player\'s non-mana abilities cost {2} more');
row('Suppression Field', () => {
  const H = mk({ me: ['Prodigal Sorcerer', 'Llanowar Elves', 'Jace Beleren'], op: ['Suppression Field', 'Prodigal Sorcerer'], op2: ['Prodigal Sorcerer'] }, { ai: true, cards });
  H.put('op:Suppression Field'); for (const s of ['me', 'op', 'op2']) H.put(s + ':Prodigal Sorcerer'); H.put('me:Llanowar Elves');
  for (const s of ['me', 'op', 'op2']) check(`WHO: ${s}'s Prodigal Sorcerer costs {2}`, total(actCost(H, s + ':Prodigal Sorcerer')) === 2, actCost(H, s + ':Prodigal Sorcerer'));
  H.G('me').bf.find(o => o.def.name === 'Llanowar Elves').tapped = true; H.G('me').dirty();
  check('AI: with {1} it cannot activate', actCost(H, 'me:Prodigal Sorcerer', 'C') === null);
  H.G('me').bf.find(o => o.def.name === 'Llanowar Elves').tapped = false; H.G('me').dirty();
  check('mana ability untaxed', H.src('me').some(s => /^Llanowar Elves:\["G"\]$/.test(s)), H.src('me'));
  const g = H.G('me'), j = H.put('me:Jace Beleren'); g.you.pool.length = 0;
  check('loyalty: {2} needed, only {G} there: not offered', g.loyaltyOptions(j).length === 0);
  pool(g, 'C');
  check('loyalty: {C} pool + {G}: offered', g.loyaltyOptions(j).length > 0);
  g.you.pool.length = 0;
  check('no gaps', gaps(H).length === 0, gaps(H));
});

console.log('Trinisphere: no spell costs less than three mana (601.2f: last)');
row('Trinisphere', () => {
  const H = mk({ me: ['Opt', 'Think Twice', 'Blaze', 'Hill Giant', 'Sapphire Medallion'], op: ['Trinisphere', 'Opt', 'Tithe Taker'], op2: ['Opt'] }, { ai: true, cards });
  const tri = H.put('op:Trinisphere');
  check('WHO: seat 1 Opt costs three ({2}{U})', JSON.stringify(costOf(H, 'me', 'Opt')) && costOf(H, 'me', 'Opt').generic === 2 && total(costOf(H, 'me', 'Opt')) === 3, costOf(H, 'me', 'Opt'));
  check('WHO: its controller too', total(costOf(H, 'op', 'Opt')) === 3, costOf(H, 'op', 'Opt'));
  check('WHO: seat 3 too', total(costOf(H, 'op2', 'Opt')) === 3);
  check('Think Twice {1}{U}: {2}{U}', total(costOf(H, 'me', 'Think Twice')) === 3);
  check('Hill Giant ({3}{R}) unchanged', total(costOf(H, 'me', 'Hill Giant')) === 4);
  check('AI: {U}{U} cannot start Opt', costOf(H, 'me', 'Opt', 'UU') === null);
  check('{U}{C}{C} can', total(costOf(H, 'me', 'Opt', 'UCC')) === 3);
  H.put('me:Sapphire Medallion');
  check('reduction then floor: Think Twice with Sapphire Medallion ({U}) still three', total(costOf(H, 'me', 'Think Twice')) === 3, costOf(H, 'me', 'Think Twice'));
  check('Blaze {X}{R} with {R}{R}: X = 1 makes two, the floor makes three: not startable', costOf(H, 'me', 'Blaze', 'RR') === null, costOf(H, 'me', 'Blaze', 'RR'));
  { const c = costOf(H, 'me', 'Blaze', 'RRR'); check('Blaze with {R}{R}{R}: X = 2, three in all, no floor added', c && total(c) === 3 && !c.floorAdd, c); }
  H.put('op:Tithe Taker'); H.t.active = H.G('op');
  check('tax and floor: Opt {U}+{1} = 2, raised to 3 (not 4)', total(costOf(H, 'me', 'Opt')) === 3, costOf(H, 'me', 'Opt'));
  H.t.active = H.G('me');
  tri.tapped = true; H.G('op').dirty();
  check('tapped Trinisphere: Opt back to {U}', total(costOf(H, 'me', 'Opt')) === 1, costOf(H, 'me', 'Opt'));
  tri.tapped = false; H.G('op').dirty();
  const me = H.G('me'); H.put('me:Opt', 'hand'); me.phase = 'main1'; pool(me, 'UUU');
  check('no gaps', gaps(H).length === 0, gaps(H));
});
row('Trinisphere: the person\'s seat sees {2}{U}', () => {
  const H = mk({ me: ['Opt'], op: ['Trinisphere'], op2: [] }, { cards });
  H.put('op:Trinisphere'); const g = H.G('me'); H.put('me:Opt', 'hand'); pool(g, 'UUU');
  const a = L.legalActions(g).find(x => x.type === 'cast' && /Opt/.test(x.label));
  check('person: Opt shown as {2}{U}', a && a.cost === '{2}{U}', a && a.cost);
  pool(g, 'UU');
  check('person: with two mana Opt is not offered', !L.legalActions(g).some(x => x.type === 'cast' && /Opt/.test(x.label)));
  g.you.pool.length = 0;
});

row('Trinisphere: an AI turn with two Islands never starts Opt', () => {
  const H = mk({ me: ['Opt', 'Island x2'], op: ['Trinisphere'], op2: [] }, { ai: true, cards });
  H.put('op:Trinisphere'); const g = H.G('me');
  for (const o of g.you.library.filter(o => o.def.name === 'Island').slice(0, 2)) { g.move(o, 'battlefield'); }
  for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile');
  const opt = H.put('me:Opt', 'hand'); H.settle();
  check('two Islands: Opt not castable', g.castable(opt, 'hand') === null);
  const tri = H.G('op').bf.find(o => o.def.name === 'Trinisphere'); tri.tapped = true; H.G('op').dirty();
  check('control: Trinisphere tapped, Opt castable from the Islands', !!g.castable(opt, 'hand'));
  tri.tapped = false; H.G('op').dirty();
  H.turn('me', {});
  check('Opt still in hand', H.z('me', 'hand').includes('Opt'), H.z('me', 'hand'));
  check('no gaps', gaps(H).length === 0, gaps(H));
});

console.log('Damping Sphere: {1} more for each other spell that player cast this turn');
row('Damping Sphere tax', () => {
  const H = mk({ me: ['Opt', 'Think Twice', 'Sapphire Medallion', 'Hill Giant'], op: ['Damping Sphere', 'Opt'], op2: ['Opt'] }, { ai: true, cards });
  H.put('op:Damping Sphere');
  check('first spell: Opt {U}', total(costOf(H, 'me', 'Opt')) === 1);
  H.cast('me:Hill Giant');
  check('WHO: seat 1 after one spell: Opt {1}{U}', total(costOf(H, 'me', 'Opt')) === 2, costOf(H, 'me', 'Opt'));
  check('WHO: seat 3, no spell yet: Opt {U}', total(costOf(H, 'op2', 'Opt')) === 1);
  check('WHO: its controller, no spell yet: Opt {U}', total(costOf(H, 'op', 'Opt')) === 1);
  check('AI: with {U} seat 1 cannot start Opt', costOf(H, 'me', 'Opt', 'U') === null);
  H.cast('me:Sapphire Medallion');
  check('two spells, Sapphire Medallion: Think Twice {1}{U} +2 -1 = {2}{U}', total(costOf(H, 'me', 'Think Twice')) === 3, costOf(H, 'me', 'Think Twice'));
  check('Opt: {U} +2 -1 = {1}{U} (increases first, then reductions)', total(costOf(H, 'me', 'Opt')) === 2, costOf(H, 'me', 'Opt'));
  H.cast('op:Opt', { keepTurn: true });
  check('its controller after one spell: {1}{U}', total(costOf(H, 'op', 'Opt')) === 2, costOf(H, 'op', 'Opt'));
  check('no gaps', gaps(H).length === 0, gaps(H));
});
row('Damping Sphere / Ritual of Subdual land mana', () => {
  const H = mk({ me: ['Ancient Tomb', 'Llanowar Elves'], op: ['Damping Sphere', 'Ancient Tomb', 'Ritual of Subdual'], op2: ['Ancient Tomb'] }, { ai: true, cards });
  for (const s of ['me', 'op', 'op2']) H.put(s + ':Ancient Tomb'); H.put('me:Island'); H.put('me:Llanowar Elves');
  check('before: Ancient Tomb makes {C}{C}', H.src('me').some(s => /^Ancient Tomb:\["C","C"\]/.test(s)), H.src('me'));
  H.put('op:Damping Sphere');
  for (const s of ['me', 'op', 'op2']) check(`WHO: ${s}'s Ancient Tomb now makes one {C}`, H.src(s).some(x => /^Ancient Tomb:\["C"\]/.test(x)), H.src(s));
  check('Island (one mana) unchanged', H.src('me').some(s => /^Island:\["U"\]/.test(s)), H.src('me'));
  check('a creature\'s mana unchanged (lands only)', H.src('me').some(s => /^Llanowar Elves:\["G"\]/.test(s)), H.src('me'));
  H.put('op:Ritual of Subdual');
  check('Ritual of Subdual: Island makes {C}', H.src('me').some(s => /^Island:\["C"\]/.test(s)), H.src('me'));
  check('Ritual of Subdual: a creature\'s mana unchanged', H.src('me').some(s => /^Llanowar Elves:\["G"\]/.test(s)), H.src('me'));
  check('no gaps', gaps(H).length === 0, gaps(H));
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
