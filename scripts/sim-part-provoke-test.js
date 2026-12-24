#!/usr/bin/env node
'use strict';
// Part test T4: keyword:provoke (702.39). "Whenever this creature attacks, you may have target creature defending player
// controls untap and block it if able." cards.js keywordTriggers builds the rule's trigger per printed instance (the data's own
// "Provoke" record, where there is one, is dropped): an optional target chosen as the trigger goes on the stack (only a
// creature the DEFENDING player controls), untapped (read/untap.js 'aimed') and required to block this creature
// (read/restriction.js block_req 'evt', Table#blockReqs) in the AI's and the person's block declarations. Real turns on a
// three-seat table (scripts/sim-seat-harness.js); card rows: scripts/fixtures/parts/keyword_provoke-cards.json.
const { mk } = require('./sim-seat-harness');
const L = require('./playtest-card-lock');
const cards = require('./fixtures/parts/keyword_provoke-cards.json').cards;
let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) { passed++; console.log('  ✓ ' + label); } else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const zone = (H, s) => { const [seat, name] = s.split(':'), g = H.G(seat); if (H.t.games.some(h => h.bf.some(o => o.def.name === name && (o.owner || h) === g))) return 'battlefield'; for (const z of ['graveyard', 'hand', 'library', 'exile', 'command']) if (g.you[z].some(o => o.def.name === name)) return z; return 'gone'; };
const life = (H, s) => H.G(s).you.life;

console.log('the trigger: one per printed instance, the data\'s own copy dropped, every part read');
for (const name of ['Brontotherium', 'Crested Craghorn', 'Deftblade Elite', 'Lowland Tracker']) {
  const H = mk({ me: [name] }, { ai: true, cards }); const d = H.def(name);
  const recs = d.triggers.filter(r => /block it this combat if able/.test(r.a.text || '') || /^provoke\b/i.test(r.a.text || ''));
  check(`${name}: one provoke trigger (attack), its block requirement and untap read`, recs.length === 1 && recs[0].a.trigger.event === 'attack' && recs[0].a.effects[0].rd.form === 'block_req' && recs[0].a.effects[0].rd.blockReq === 'evt' && recs[0].a.effects[1].rd.form === 'aimed', recs.map(r => r.a.text));
  const ps = [...L.partsOf(d)];
  check(`…the lock: keyword:provoke, no words:untap / words:restriction from the data's own record`, ps.includes('keyword:provoke') && !ps.some(p => /^words:/.test(p)), ps);
  check('…no gap at load (no "block requirement not modelled")', !H.skips().length || (H.G('me').audit(H.find('me:' + name)), !H.skips().length), H.skips());
}

console.log('AI attacker, three seats: the provoked creature is the DEFENDING player\'s, untaps and blocks; the other opponent is untouched');
for (const [att, pt] of [['Brontotherium', [5, 3]], ['Lowland Tracker', [2, 2]]]) {
  const H = mk({ me: [att], op: ['Hill Giant', 'Llanowar Elves'], op2: ['Memnite'] }, { ai: true, cards });
  H.put('me:' + att); const hg = H.put('op:Hill Giant'); hg.tapped = true; H.put('op:Llanowar Elves'); H.put('op2:Memnite');
  for (const g of H.t.games) g.dirty();
  H.aim(H.G('me'), 'op:Hill Giant');
  H.turn('me', { attack: [['me:' + att, 'op']] });
  const lg = H.log(/must block|untap op's Hill Giant/i, 6);
  check(`${att}: Hill Giant (tapped) was untapped and required to block it`, lg.some(l => /untap op's Hill Giant/.test(l)) && lg.some(l => new RegExp('Hill Giant must block ' + att).test(l)), lg);
  check('…Llanowar Elves did not block; op2\'s Memnite is untouched; op2 lost no life', zone(H, 'op:Llanowar Elves') === 'battlefield' && zone(H, 'op2:Memnite') === 'battlefield' && life(H, 'op2') === 40, [zone(H, 'op:Llanowar Elves'), life(H, 'op2')]);
  if (att === 'Brontotherium') check('…Hill Giant died, 2 trample damage to op (40 -> 38)', zone(H, 'op:Hill Giant') === 'graveyard' && life(H, 'op') === 38, [zone(H, 'op:Hill Giant'), life(H, 'op')]);
  if (att === 'Lowland Tracker') check('…first strike: Lowland Tracker (2/2) deals 2 first, Hill Giant (3/3) survives and kills it', zone(H, 'me:Lowland Tracker') === 'graveyard' && zone(H, 'op:Hill Giant') === 'battlefield' && life(H, 'op') === 40, [zone(H, 'me:Lowland Tracker'), zone(H, 'op:Hill Giant'), life(H, 'op')]);
}

console.log('AI attacker: a creature of the OTHER opponent (not defending) is no legal target');
{
  const H = mk({ me: ['Crested Craghorn'], op: [], op2: ['Hill Giant'] }, { ai: true, cards });
  H.put('me:Crested Craghorn'); const hg = H.put('op2:Hill Giant'); hg.tapped = true; H.G('op2').dirty();
  H.aim(H.G('me'), 'op2:Hill Giant');
  H.turn('me', { attack: [['me:Crested Craghorn', 'op']] });
  check('op2\'s Hill Giant stays tapped and does not block; op takes 4', H.ref('op2:Hill Giant').o && H.ref('op2:Hill Giant').o.tapped === true && life(H, 'op') === 36, [H.ref('op2:Hill Giant').o && H.ref('op2:Hill Giant').o.tapped, life(H, 'op')]);
}

console.log('the person defends: the AI provokes the person\'s tapped creature, which untaps and must block');
{
  const H = mk({ me: ['Hill Giant'], op: ['Crested Craghorn'], op2: [] }, { cards });
  const hg = H.put('me:Hill Giant'); hg.tapped = true; H.G('me').dirty(); H.put('op:Crested Craghorn');
  H.aim(H.G('op'), 'me:Hill Giant');
  H.turn('op', { attack: [['op:Crested Craghorn', 'me']] });
  check('Hill Giant blocked: Crested Craghorn (4/1) and Hill Giant (3/3) both died; my life is 40', zone(H, 'op:Crested Craghorn') === 'graveyard' && zone(H, 'me:Hill Giant') === 'graveyard' && life(H, 'me') === 40, [zone(H, 'op:Crested Craghorn'), zone(H, 'me:Hill Giant'), life(H, 'me'), H.log(/block|provoke/i, 6)]);
}

console.log('the person attacks: picks the target on the stack (only the defending player\'s creatures), then "you may" as it resolves');
for (const yes of [true, false]) {
  const H = mk({ me: ['Brontotherium'], op: ['Hill Giant', 'Llanowar Elves'], op2: ['Memnite'] }, { cards });
  H.put('me:Brontotherium'); const hg = H.put('op:Hill Giant'); hg.tapped = true; H.put('op:Llanowar Elves'); H.put('op2:Memnite'); H.G('op').dirty();
  H.ans.targets = ['Hill Giant']; H.ans.may = yes;
  H.turn('me', { attack: [['me:Brontotherium', 'op']] });
  const tq = H.asked.find(q => /^targets: /.test(q)) || '', mq = H.asked.find(q => /^may: /.test(q));
  check('the target prompt names the block requirement and offers only op\'s creatures (not op2\'s Memnite)', /must block/.test(tq) && /Hill Giant/.test(tq) && /Llanowar Elves/.test(tq) && !/Memnite/.test(tq), tq);
  if (yes) check('"yes": Hill Giant untapped, blocked and died; op 40 -> 38', !!mq && zone(H, 'op:Hill Giant') === 'graveyard' && life(H, 'op') === 38, { asked: H.asked, z: zone(H, 'op:Hill Giant'), life: life(H, 'op') });
  else check('"no": Hill Giant stays tapped, no block; op 40 -> 35', !!mq && zone(H, 'op:Hill Giant') === 'battlefield' && H.ref('op:Hill Giant').o.tapped && life(H, 'op') === 35, { asked: H.asked, life: life(H, 'op') });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
