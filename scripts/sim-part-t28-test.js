#!/usr/bin/env node
'use strict';
// Part test T28 (12 Dec: the last two unverified cards of Will's own decks, account 1818): rows played on the three-seat table
// of scripts/sim-seat-harness.js (person's seat `me`, or every seat an AI with ai: true). Real cards; card rows + IR in
// scripts/fixtures/parts/t28-cards.json.
//   block tax        read/restriction.js lock block_tax (read/cost.js cost_increase scope 'block'): Archangel of Tithes, "As long
//                    as this creature is attacking, creatures can't block unless their controller pays {1} for each of those
//                    creatures" (509.1d-f; Table#blockTaxOf / payBlockTax, pilot + human.js chooseBlockTax, driver declareBlocks)
//   attack tax       the same card's "As long as this creature is untapped, creatures can't attack you …" (lock attack_tax
//                    untapped: its "As long as" line is now a lock, Table#attackTax)
//   graveyard sneak  read/play_from_zone.js form by keyword:sneak: Ninja Teen, "You may cast creature spells from your graveyard
//                    using their sneak abilities" (cards.js def.gySneak, Game#ninjutsuOptions, 702.190a)
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t28-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const tappedLands = (H, s) => H.G(s).bf.filter(o => o.def.isLand && o.tapped).length;
const lands = (H, s, n) => { for (let i = 0; i < n; i++) H.put(s + ':Plains'); };

// ── the reader ───────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('Archangel of Tithes: read/restriction.js locks, read/cost.js');
{
  const H = mk({ me: ['Archangel of Tithes', 'War Cadence', 'Goblin Goon'] }, { ai: true, cards });
  const RS = require('../engine2/sim/read/restriction');
  const d = H.def('Archangel of Tithes'), r = RS.rdr(d);
  check('Archangel of Tithes: locks attack_tax {1} while untapped and block_tax {1} while attacking', r.locks.some(l => l.kind === 'attack_tax' && l.n === 1 && l.untapped) && r.locks.some(l => l.kind === 'block_tax' && l.n === 1 && l.attacking), r.locks);
  check('Archangel of Tithes: its own blocking is not restricted (the block tax is about other creatures)', !r.cantBlockSelf);
  const rds = d.statics.flatMap(x => x.a.effects).map(e => e.rd);
  check('Archangel of Tithes: both cost_increase effects read (scope attack / block)', rds.length === 2 && rds.every(x => x && !x.unread) && rds.some(x => x.scope === 'attack') && rds.some(x => x.scope === 'block'), rds);
  check('War Cadence: its one-shot "This turn, … for each blocking creature" is not this lock', !RS.rdr(H.def('War Cadence')).locks.some(l => l.kind === 'block_tax'));
  check('Goblin Goon: "can\'t block unless you control more creatures" keeps its own reading (no block tax)', !RS.rdr(H.def('Goblin Goon')).locks.some(l => l.kind === 'block_tax'));
}

// ── block tax: who pays (the defending player), whose creatures (its blockers), whose are protected (the Archangel's side) ──
row('block tax paid by the defending seat', () => {
  const H = mk({ me: ['Archangel of Tithes', 'Hill Giant'], op: ['Gray Ogre'], op2: ['Memnite'] }, { ai: true, cards });
  H.put('me:Archangel of Tithes'); H.put('me:Hill Giant'); H.put('op:Gray Ogre'); H.put('op2:Memnite'); lands(H, 'op', 2); lands(H, 'op2', 2); lands(H, 'me', 2);
  H.turn('me', { attack: [['me:Archangel of Tithes', 'op'], ['me:Hill Giant', 'op']], blocks: { 'op:Gray Ogre': 'me:Hill Giant' } });
  check('Archangel attacking: seat 2 pays {1} (one land tapped) and Gray Ogre blocks Hill Giant (dies)', tappedLands(H, 'op') === 1 && H.z('op', 'graveyard').includes('Gray Ogre'), { tapped: tappedLands(H, 'op'), gy: H.z('op', 'graveyard'), log: H.log(/block|pay/) });
  check('WHO: seat 3 and the attacking seat pay nothing', tappedLands(H, 'op2') === 0 && tappedLands(H, 'me') === 0, { op2: tappedLands(H, 'op2'), me: tappedLands(H, 'me') });
  check('only the Archangel got through: seat 2 lost 3', H.G('op').you.life === 37, H.life());
  check('no gaps', H.skips().length === 0, H.skips());
});
row('block tax unpaid: no mana, no block', () => {
  const H = mk({ me: ['Archangel of Tithes', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  H.put('me:Archangel of Tithes'); H.put('me:Hill Giant'); H.put('op:Gray Ogre');
  H.turn('me', { attack: [['me:Archangel of Tithes', 'op'], ['me:Hill Giant', 'op']], blocks: { 'op:Gray Ogre': 'me:Hill Giant' } });
  check('seat 2 has no mana: Gray Ogre does not block; Archangel and Hill Giant deal 6', H.G('op').bf.some(o => o.def.name === 'Gray Ogre') && H.G('op').you.life === 34, { life: H.life(), log: H.log(/block|pay/) });
});
row('block tax: two blockers, mana for one', () => {
  const H = mk({ me: ['Archangel of Tithes', 'Hill Giant'], op: ['Gray Ogre', 'Memnite'], op2: [] }, { ai: true, cards });
  H.put('me:Archangel of Tithes'); H.put('me:Hill Giant'); H.put('op:Gray Ogre'); H.put('op:Memnite'); lands(H, 'op', 1);
  H.turn('me', { attack: [['me:Archangel of Tithes', 'op'], ['me:Hill Giant', 'op']], blocks: { 'op:Gray Ogre': 'me:Hill Giant', 'op:Memnite': 'me:Archangel of Tithes' } });
  const gy = H.z('op', 'graveyard');
  check('{1} for each blocker, one land: exactly one of the two blocks (the other pays nothing, no partial payment)', tappedLands(H, 'op') === 1 && (gy.includes('Gray Ogre') !== gy.includes('Memnite')), { gy, tapped: tappedLands(H, 'op'), life: H.life(), log: H.log(/block|pay/) });
});
row('block tax off while the Archangel does not attack', () => {
  const H = mk({ me: ['Archangel of Tithes', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  H.put('me:Archangel of Tithes'); H.put('me:Hill Giant'); H.put('op:Gray Ogre'); lands(H, 'op', 2);
  H.turn('me', { attack: [['me:Hill Giant', 'op']], blocks: { 'op:Gray Ogre': 'me:Hill Giant' } });
  check('Archangel at home: Gray Ogre blocks for free', H.z('op', 'graveyard').includes('Gray Ogre') && tappedLands(H, 'op') === 0, { gy: H.z('op', 'graveyard'), tapped: tappedLands(H, 'op') });
});
row("block tax on the person's seat", () => {
  for (const yes of [true, false]) {
    const H = mk({ me: ['Gray Ogre'], op: ['Archangel of Tithes', 'Hill Giant'], op2: [] }, { cards });
    H.put('op:Archangel of Tithes'); H.put('op:Hill Giant'); H.put('me:Gray Ogre'); lands(H, 'me', 2);
    H.ans.block_tax = yes;
    H.turn('op', { attack: [['op:Archangel of Tithes', 'me'], ['op:Hill Giant', 'me']], blocks: { 'me:Gray Ogre': 'op:Hill Giant' } });
    const asked = H.asked.some(q => /^block_tax: .*\{1\}.*Gray Ogre/.test(q));
    if (yes) check('person says yes: asked to pay {1}, pays it, Gray Ogre blocks Hill Giant', asked && tappedLands(H, 'me') === 1 && H.z('me', 'graveyard').includes('Gray Ogre') && H.G('me').you.life === 37, { asked: H.asked, life: H.life() });
    else check('person says no: Gray Ogre does not block, nothing paid, 6 damage', asked && tappedLands(H, 'me') === 0 && H.G('me').bf.some(o => o.def.name === 'Gray Ogre') && H.G('me').you.life === 34, { asked: H.asked, life: H.life() });
  }
});
// ── attack tax (its "As long as this creature is untapped" line) and its own blocking ───────────────────────────────────
row('attack tax while untapped; the Archangel blocks', () => {
  const H = mk({ me: ['Archangel of Tithes'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  H.put('me:Archangel of Tithes'); H.put('op:Hill Giant'); H.put('op:Gray Ogre'); lands(H, 'op', 1); lands(H, 'op2', 2);
  H.turn('op', { attack: [['op:Hill Giant', 'me'], ['op:Gray Ogre', 'me']], blocks: { 'me:Archangel of Tithes': 'op:Hill Giant' } });
  const atk = H.log(/pay \{1\} for .* to attack/);
  check('seat 2 attacks you: {1} for each attacker, one land: one attacker attacks, one stays home', atk.length === 1 && tappedLands(H, 'op') === 1, { atk, log: H.log(/attack|pay/) });
  check('WHO: seat 3 pays nothing', tappedLands(H, 'op2') === 0);
  check('Hill Giant (paid first) attacks, Gray Ogre stays home; the Archangel blocks Hill Giant (no block tax: it is not attacking); you lose nothing', /Hill Giant/.test(atk[0] || '') && H.log(/block Hill Giant with Archangel of Tithes/).length === 1 && H.G('me').you.life === 40, { log: H.log(/block/), life: H.life() });
});

// ── Ninja Teen level 3: creature cards in your graveyard have sneak, cast from there ────────────────────────────────────
console.log('Ninja Teen: read/play_from_zone.js (keyword:sneak), Game#ninjutsuOptions');
{
  const H = mk({ me: ['Ninja Teen'] }, { ai: true, cards });
  const d = H.def('Ninja Teen'), pf = d.statics.flatMap(x => x.a.effects).find(e => e.op === 'play_from_zone');
  check('Ninja Teen: "You may cast creature spells from your graveyard using their sneak abilities" read (by keyword:sneak), the granted sneak cost {3}{B}', pf && pf.rd && !pf.rd.unread && pf.rd.by === 'keyword:sneak' && d.gySneak && d.gySneak.cost.generic === 3, { rd: pf && pf.rd, gs: d.gySneak });
}
for (const lvl of [2, 3]) row('Ninja Teen level ' + lvl, () => {
  const H = mk({ me: ['Ninja Teen', 'Memnite', 'Craw Wurm'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const nt = H.put('me:Ninja Teen'); H.put('me:Memnite'); for (let i = 0; i < 6; i++) H.put('me:Swamp');
  H.put('me:Craw Wurm', 'graveyard');
  const g = H.G('me');
  for (let L = 2; L <= lvl; L++) { const rec = nt.def.activated.find(r => r.levelUp === L); check(`Ninja Teen: Level ${L} activated (the stack, 716.2a)`, H.activate('me:Ninja Teen', nt.def.activated.indexOf(rec), { pool: ['B', 'B', 'C'] }) === true && nt.level === L, nt.level); }
  const lives = ['me', 'op', 'op2'].map(s => H.G(s).you.life);
  H.turn('me', { attack: [['me:Memnite', 'op']] });
  const wurm = g.bf.find(o => o.def.name === 'Craw Wurm');
  if (lvl === 3) {
    check('level 3: the AI casts Craw Wurm from its graveyard with sneak {3}{B}; Memnite back to hand; Craw Wurm on the battlefield', !!wurm && H.z('me', 'hand').includes('Memnite') && !H.z('me', 'graveyard').includes('Craw Wurm'), { bf: H.bf('me'), hand: H.z('me', 'hand'), gy: H.z('me', 'graveyard'), log: H.log(/sneak|ninjutsu/) });
    const d = ['me', 'op', 'op2'].map((s, i) => lives[i] - H.G(s).you.life);
    check('WHO: Memnite leaving (the sneak cost) makes each opponent lose 1 (Ninja Teen); Craw Wurm (6, +1 level 2) hits seat 2; you lose nothing', d[0] === 0 && d[2] === 1 && d[1] === 1 + 7, { d, life: H.life() });
  } else {
    check('level 2: no graveyard sneak; Craw Wurm stays in the graveyard', !wurm && H.z('me', 'graveyard').includes('Craw Wurm'), { bf: H.bf('me'), log: H.log(/sneak/) });
  }
  check('Ninja Teen: no gaps', H.skips().length === 0, H.skips());
});
row("Ninja Teen: the graveyard sneak offered on the person's seat", () => {
  const H = mk({ me: ['Ninja Teen', 'Memnite', 'Craw Wurm'], op: [], op2: [] }, { cards });
  const nt = H.put('me:Ninja Teen'); const m = H.put('me:Memnite'); for (let i = 0; i < 6; i++) H.put('me:Swamp');
  const wurm = H.put('me:Craw Wurm', 'graveyard'); nt.level = 3;
  const g = H.G('me');
  g.phase = 'combat'; g.combat = { attackers: [m], blocked: new Set() }; m.attacking = true; g.attackPlan = new Map([[m, g.opps[0]]]);
  const opt = g.ninjutsuOptions().find(o => o.obj === wurm);
  check('person, level 3: Craw Wurm in the graveyard is a sneak option ({3}{B}, cast)', !!opt && opt.sneak && opt.cost.generic === 3, opt && opt.cost);
  g.combat = null; m.attacking = false;
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
