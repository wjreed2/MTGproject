#!/usr/bin/env node
'use strict';
// Part test T37 (12 Dec: top-5000 cards): rows played on the three-seat table of scripts/sim-seat-harness.js (person's seat
// `me`, or every seat an AI with ai: true). Real cards; card rows + IR in scripts/fixtures/parts/t37-cards.json. Each block
// names the part and the reader that reads it.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const L = require('../engine2/live/legal');
const cards = require(path.join(__dirname, 'fixtures/parts/t37-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const offered = (H, seat, name) => L.castCandidates(H.G(seat)).filter(c => c.obj.def.name === name).map(c => c.mode);

// ── An alternative cost a permanent gives for the spells you cast (118.9, 601.2b): read/cost.js by 'granted' ─────────────
console.log("alternative cost granted by a permanent: read/cost.js by 'granted' (Game#grantedAlts, Game#castable 'granted', live/legal.js)");
for (const src of ['Fist of Suns', 'Jodah, Archmage Eternal', 'Leyline of Mutation']) {
  row(src + ': Shivan Dragon ({4}{R}{R}) cast for {W}{U}{B}{R}{G} instead (the person is offered both ways)', () => {
    const H = mk({ me: [src, 'Shivan Dragon'], op: [], op2: [] }, { cards });
    H.put('me:' + src); const sd = H.put('me:Shivan Dragon', 'hand');
    const modes = offered(H, 'me', 'Shivan Dragon');
    check(src + ': the person is offered the granted cost beside the ordinary cast', modes.includes('granted'), modes);
    const g = H.G('me');
    g.you.pool.push('W', 'U', 'B', 'R', 'G');
    check(src + ': five mana of one each colour cannot pay the mana cost', !g.castable(sd, 'hand'));
    g.you.pool.length = 0;
    H.cast('me:Shivan Dragon', { mode: 'granted', pool: ['W', 'U', 'B', 'R', 'G'] });
    check(src + ': Shivan Dragon is on the battlefield', H.bf('me').includes('Shivan Dragon'), H.bf('me'));
    check(src + ': no gaps', H.skips().length === 0, H.skips());
  });
}
row('Fist of Suns: the granted cost needs all five colours (four of them and a colourless do not pay it)', () => {
  const H = mk({ me: ['Fist of Suns', 'Shivan Dragon'], op: [], op2: [] }, { cards });
  H.put('me:Fist of Suns'); H.put('me:Shivan Dragon', 'hand');
  const r = H.cast('me:Shivan Dragon', { mode: 'granted', pool: ['W', 'U', 'B', 'R', 'C'] });
  check('Fist of Suns: not cast without green', r === null && H.z('me', 'hand').includes('Shivan Dragon'), H.z('me', 'hand'));
});
row('Fist of Suns: only its controller\'s spells (WHO: the opponent\'s Shivan Dragon gets no granted cost)', () => {
  const H = mk({ me: ['Fist of Suns'], op: ['Shivan Dragon'], op2: [] }, { cards });
  H.put('me:Fist of Suns'); const sd = H.put('op:Shivan Dragon', 'hand');
  check('Fist of Suns: the opponent has no granted cost', H.G('op').grantedAlts(sd).length === 0 && !H.G('op').castable(sd, 'granted'));
});
row('Fist of Suns: the AI takes the granted cost when it cannot pay the mana cost', () => {
  const H = mk({ me: [], op: ['Fist of Suns', 'Shivan Dragon'], op2: [] }, { ai: true, cards });
  H.put('op:Fist of Suns'); const sd = H.put('op:Shivan Dragon', 'hand'); const g = H.G('op');
  g.you.pool.push('W', 'U', 'B', 'R', 'G');
  const { handCast } = require('../engine2/sim/pilot');
  const info = handCast ? handCast(g, sd) : g.castable(sd, 'granted');
  check('Fist of Suns (AI): the cast it picks is the granted one', info && info.mode === 'granted', info && info.mode);
  g.you.pool.length = 0;
});

console.log("once during each of your turns, cast an <kind> spell for life equal to its mana value: read/cost.js by 'granted' life 'mv'");
row("Demon of Fate's Design: Sigil of the Empty Throne (mana value 5) cast for 5 life, once on your turn", () => {
  const H = mk({ me: ["Demon of Fate's Design", 'Sigil of the Empty Throne', 'Pacifism', 'Hill Giant'], op: [], op2: [] }, { cards });
  H.put("me:Demon of Fate's Design"); H.put('me:Sigil of the Empty Throne', 'hand'); H.put('me:Pacifism', 'hand'); H.put('me:Hill Giant', 'hand');
  const l0 = H.G('me').you.life;
  check("Demon: the person is offered the life cost for an enchantment", offered(H, 'me', 'Sigil of the Empty Throne').includes('granted'));
  check("Demon: not for a creature spell", !offered(H, 'me', 'Hill Giant').includes('granted'));
  H.cast('me:Sigil of the Empty Throne', { mode: 'granted', noMana: true });
  check("Demon: Sigil of the Empty Throne is on the battlefield", H.bf('me').includes('Sigil of the Empty Throne'), H.bf('me'));
  check("Demon: paid 5 life", H.G('me').you.life === l0 - 5, H.life());
  const pac = H.G('me').you.hand.find(o => o.def.name === 'Pacifism');
  check("Demon: a second enchantment the same turn gets no life cost", !H.G('me').castable(pac, 'granted') && !offered(H, 'me', 'Pacifism').includes('granted'));
  check("Demon: no gaps", H.skips().length === 0, H.skips());
});
row("Demon of Fate's Design: not during an opponent's turn, and again on your next turn", () => {
  const H = mk({ me: ["Demon of Fate's Design", 'Pacifism'], op: [], op2: [] }, { cards });
  H.put("me:Demon of Fate's Design"); const pac = H.put('me:Pacifism', 'hand'); const g = H.G('me');
  H.t.active = H.G('op');
  check("Demon: no life cost on an opponent's turn", g.grantedAlts(pac).length === 0);
  H.t.active = g; g.turnKey = 'y9';
  check("Demon: on your turn it is there", g.grantedAlts(pac).length === 1 && g.grantedAlts(pac)[0].cost.life === 2, g.grantedAlts(pac).map(x => x.cost));
});
row("Demon of Fate's Design: only its controller's spells (WHO: the opponent's enchantment gets no life cost)", () => {
  const H = mk({ me: ["Demon of Fate's Design"], op: ['Pacifism'], op2: [] }, { cards });
  H.put("me:Demon of Fate's Design"); const pac = H.put('op:Pacifism', 'hand');
  H.t.active = H.G('op');
  check("Demon: the opponent has no life cost on their own turn", H.G('op').grantedAlts(pac).length === 0);
});

console.log("the first activated ability of an artifact you activate each turn costs {2} less: read/cost.js group first (Game#groupAbilityCut, Game#actTypesNow)");
row('Tezzeret: Burnished Hart ({3}, sacrifice) activated for {1}: the first artifact ability this turn', () => {
  const H = mk({ me: ['Tezzeret, Betrayer of Flesh', 'Burnished Hart', 'Mind Stone'], op: [], op2: [] }, { cards });
  H.put('me:Tezzeret, Betrayer of Flesh'); H.put('me:Burnished Hart'); H.put('me:Mind Stone');
  const r = H.activate('me:Burnished Hart', 0, { pool: ['C'] });
  check('Tezzeret: Burnished Hart activated with one mana', r === true && H.z('me', 'graveyard').includes('Burnished Hart'), [r, H.z('me', 'graveyard')]);
  check('Tezzeret: two basic lands entered tapped', H.bf('me').filter(x => /\(T\)$/.test(x) && /Forest|Plains|Island|Swamp|Mountain/.test(x)).length === 2, H.bf('me'));
  const hand0 = H.G('me').you.hand.length;
  const r2 = H.activate('me:Mind Stone', 0, { pool: [] });
  check('Tezzeret: the second artifact ability this turn is not cut (Mind Stone needs its {1})', r2 === null && H.G('me').you.hand.length === hand0, r2);
  check('Tezzeret: no gaps', H.skips().length === 0, H.skips());
});
row('Tezzeret: a mana ability of an artifact counts as the first (Sol Ring tapped for mana, then Burnished Hart is not cut)', () => {
  const H = mk({ me: ['Tezzeret, Betrayer of Flesh', 'Burnished Hart', 'Sol Ring', 'Hill Giant'], op: [], op2: [] }, { cards });
  H.put('me:Tezzeret, Betrayer of Flesh'); H.put('me:Burnished Hart'); H.put('me:Sol Ring'); H.put('me:Mountain'); H.put('me:Forest');
  H.cast('me:Hill Giant', { noMana: true });
  check('Tezzeret: Hill Giant cast with Sol Ring and two lands', H.bf('me').includes('Hill Giant') && H.bf('me').includes('Sol Ring(T)'), H.bf('me'));
  const r = H.activate('me:Burnished Hart', 0, { pool: ['C'] });
  check('Tezzeret: Burnished Hart is not cut after Sol Ring\'s mana ability', r === null && H.bf('me').includes('Burnished Hart'), [r, H.bf('me')]);
});
row('Tezzeret: next turn the cut is back', () => {
  const H = mk({ me: ['Tezzeret, Betrayer of Flesh', 'Burnished Hart', 'Mind Stone'], op: [], op2: [] }, { cards });
  H.put('me:Tezzeret, Betrayer of Flesh'); H.put('me:Burnished Hart'); H.put('me:Mind Stone');
  H.activate('me:Mind Stone', 0, { pool: [] });
  H.t.round++;
  const r = H.activate('me:Burnished Hart', 0, { pool: ['C'] });
  check('Tezzeret: a new turn: Burnished Hart for {1}', r === true, r);
});
row("Tezzeret: only its controller's artifacts (WHO: an opponent's Burnished Hart costs {3}), not a creature that is no artifact", () => {
  const H = mk({ me: ['Tezzeret, Betrayer of Flesh'], op: ['Burnished Hart'], op2: [] }, { cards });
  H.put('me:Tezzeret, Betrayer of Flesh'); H.put('op:Burnished Hart');
  const r = H.activate('op:Burnished Hart', 0, { pool: ['C'] });
  check("Tezzeret: the opponent's Burnished Hart is not cut", r === null && H.bf('op').includes('Burnished Hart'), r);
});

console.log("you may play cards this way without paying their mana costs (if cast from a graveyard): read/cost.js by play_free (OPS.cost_reduction, ctx.granted)");
const igniteTable = () => {
  const H = mk({ me: ['Ignite the Future', 'Shivan Dragon', 'Hill Giant', 'Pacifism'], op: [], op2: [] }, { cards });
  const g = H.G('me'), lib = g.you.library;
  for (const n of ['Pacifism', 'Hill Giant', 'Shivan Dragon']) { const i = lib.findIndex(o => o.def.name === n); lib.unshift(lib.splice(i, 1)[0]); }
  return H;
};
const totalOf = c => c ? c.generic + c.pips.length : null;
row('Ignite the Future cast from the graveyard (flashback): the three exiled cards are played for nothing until the end of your next turn', () => {
  const H = igniteTable(), g = H.G('me');
  H.put('me:Ignite the Future', 'graveyard');
  const r = H.cast('me:Ignite the Future', { mode: 'flashback', from: 'graveyard' });
  check('Ignite (flashback): cast', !!r, H.z('me', 'graveyard'));
  check('Ignite (flashback): Shivan Dragon, Hill Giant, Pacifism exiled', ['Shivan Dragon', 'Hill Giant', 'Pacifism'].every(n => H.z('me', 'exile').includes(n)), H.z('me', 'exile'));
  const sd = g.you.exile.find(o => o.def.name === 'Shivan Dragon');
  const info = g.castable(sd, 'exile');
  check('Ignite (flashback): Shivan Dragon may be cast from exile for nothing', info && totalOf(info.cost) === 0, info && info.cost);
  g.cast(sd, info); H.settle();
  check('Ignite (flashback): Shivan Dragon is on the battlefield', H.bf('me').includes('Shivan Dragon'), H.bf('me'));
  check('Ignite (flashback): no gaps', H.skips().length === 0, H.skips());
});
row('Ignite the Future cast from the hand: the exiled cards may be played, but their mana costs are paid', () => {
  const H = igniteTable(), g = H.G('me');
  H.cast('me:Ignite the Future');
  const sd = g.you.exile.find(o => o.def.name === 'Shivan Dragon');
  check('Ignite (hand): Shivan Dragon exiled and playable', !!sd && g.exilePlayable(sd), H.z('me', 'exile'));
  g.you.pool.push('R', 'R', 'C', 'C', 'C', 'C');
  const info = g.castable(sd, 'exile');
  check('Ignite (hand): Shivan Dragon costs its full {4}{R}{R}', info && totalOf(info.cost) === 6, info && info.cost);
  g.you.pool.length = 0;
  check('Ignite (hand): no gaps', H.skips().length === 0, H.skips());
});

console.log("this spell costs {7} less if it targets a spell or ability that targets a creature you control with power 7 or greater: read/cost.js targetIf stackPower");
const notTable = (victim, owner) => {
  const H = mk({ me: ['Not of This World', 'Ancient Brontodon', 'Hill Giant'], op: ['Murder', 'Ancient Brontodon'], op2: [] }, { cards });
  const v = H.put(owner + ':' + victim); const nw = H.put('me:Not of This World', 'hand'); const op = H.G('op'), mur = H.find('op:Murder');
  op.move(mur, 'stack');
  const item = { kind: 'spell', g: op, obj: mur, label: 'Murder', ctx: { picked: new Map([['t', [v]]]) }, resolve: () => {} };
  H.t.stack.push(item);
  return { H, item, v, mur, nw };
};
row('Not of This World: Murder aimed at your Ancient Brontodon (9/9): cast for {0} (its cost is {7}) and Murder is countered', () => {
  const { H, mur, nw } = notTable('Ancient Brontodon', 'me'), g = H.G('me');
  const info = g.castable(nw, 'hand');
  check('Not of This World: costs {0} (the {7} is cut)', info && totalOf(info.cost) === 0, info && info.cost);
  H.cast('me:Not of This World', { noMana: true });
  check('Not of This World: Murder countered (in its owner\'s graveyard)', H.z('op', 'graveyard').includes('Murder') && !H.t.stack.some(x => x.obj === mur), H.z('op', 'graveyard'));
  check('Not of This World: Ancient Brontodon still there', H.bf('me').includes('Ancient Brontodon'), H.bf('me'));
  check('Not of This World: no gaps', H.skips().length === 0, H.skips());
});
row('Not of This World: Murder aimed at your Hill Giant (power 3): full cost {7}', () => {
  const { H, nw } = notTable('Hill Giant', 'me'), g = H.G('me');
  g.you.pool.push('C', 'C', 'C', 'C', 'C', 'C', 'C');
  const info = g.castable(nw, 'hand');
  check('Not of This World (Hill Giant): costs 7', info && totalOf(info.cost) === 7, info && info.cost);
  g.you.pool.length = 0;
});
row("Not of This World: Murder aimed at an OPPONENT's Ancient Brontodon (WHO: 'a creature you control'): no cut, and it can't target that Murder at all", () => {
  const { H, nw } = notTable('Ancient Brontodon', 'op'), g = H.G('me');
  g.you.pool.push('U', 'C', 'C', 'C', 'C', 'C', 'C', 'C');
  check('Not of This World (their creature): not castable (no spell that targets a permanent you control)', !g.castable(nw, 'hand'));
  g.you.pool.length = 0;
});

console.log("damage equal to the number of cards that player owns in exile: read/amount.js tpCards zone exile (the target player, ctx.tpNow)");
for (const ai of [false, true]) row(`Kaya, Orzhov Usurper -5 (${ai ? 'AI' : 'person'}): 3 damage to the target opponent who owns 3 cards in exile, Kaya's controller gains 3 (WHO: not the other opponent's exile)`, () => {
  const H = mk({ me: ['Kaya, Orzhov Usurper'], op: ['Hill Giant', 'Murder', 'Pacifism'], op2: ['Shivan Dragon', 'Ancient Brontodon', 'Sol Ring', 'Mind Stone', 'Burnished Hart'] }, { ai, cards });
  const k = H.put('me:Kaya, Orzhov Usurper'); k.counters = Object.assign({}, k.counters || {}, { loyalty: 6 });
  for (const n of ['Hill Giant', 'Murder', 'Pacifism']) H.put('op:' + n, 'exile');
  for (const n of ['Shivan Dragon', 'Ancient Brontodon', 'Sol Ring', 'Mind Stone', 'Burnished Hart']) H.put('op2:' + n, 'exile');
  const l = ['me', 'op', 'op2'].map(s => H.G(s).you.life);
  if (!ai) H.ans.target_player = 'op';
  const r = H.activate('me:Kaya, Orzhov Usurper', 2, { loyalty: true, aim: 'player:op' });
  check('Kaya -5: activated', r === true, r);
  check('Kaya -5: the target opponent lost 3', H.G('op').you.life === l[1] - 3, H.life());
  check('Kaya -5: the other opponent lost nothing', H.G('op2').you.life === l[2], H.life());
  check('Kaya -5: Kaya\'s controller gained 3', H.G('me').you.life === l[0] + 3, H.life());
  check('Kaya -5: no gaps', H.skips().length === 0, H.skips());
});

console.log("granted fabricate (Other nontoken creatures you control have fabricate 1): read/grant_ability.js refiled to read/grant_keyword.js fabricate (k7c.js entered)");
const fab = (H, seat, name) => (H.ctr(seat + ':' + name) || 0) + H.bf(seat).filter(x => /^Servo/.test(x)).length;
for (const ai of [false, true]) row(`Cayth (${ai ? 'AI' : 'person'}): Hill Giant enters and fabricates 1 (a +1/+1 counter on it or one Servo)`, () => {
  const H = mk({ me: ['Cayth, Famed Mechanist', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  H.put('me:Cayth, Famed Mechanist');
  const servo0 = H.bf('me').filter(x => /^Servo/.test(x)).length, cay0 = H.ctr('me:Cayth, Famed Mechanist') || 0;
  H.cast('me:Hill Giant');
  const servos = H.bf('me').filter(x => /^Servo/.test(x)).length - servo0;
  check('Cayth: exactly one fabricate 1 for Hill Giant', (H.ctr('me:Hill Giant') || 0) + servos === 1, [H.ctr('me:Hill Giant'), H.bf('me')]);
  check('Cayth: Cayth itself got nothing more', (H.ctr('me:Cayth, Famed Mechanist') || 0) === cay0, H.ctr('me:Cayth, Famed Mechanist'));
  check('Cayth: no gaps', H.skips().length === 0, H.skips());
});
row('Cayth cast: its own fabricate 1 only (the grant is for OTHER creatures)', () => {
  const H = mk({ me: ['Cayth, Famed Mechanist'], op: [], op2: [] }, { ai: true, cards });
  H.cast('me:Cayth, Famed Mechanist');
  check('Cayth: one fabricate 1 for itself', fab(H, 'me', 'Cayth, Famed Mechanist') === 1, [H.ctr('me:Cayth, Famed Mechanist'), H.bf('me')]);
  check('Cayth (own): no gaps', H.skips().length === 0, H.skips());
});
row("Cayth: an opponent's creature does not fabricate (WHO: 'creatures you control')", () => {
  const H = mk({ me: ['Cayth, Famed Mechanist'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('me:Cayth, Famed Mechanist');
  H.cast('op:Hill Giant');
  check("Cayth: the opponent's Hill Giant has no counter and the opponent no Servo", fab(H, 'op', 'Hill Giant') === 0, H.bf('op'));
});
row('Cayth: a token creature does not fabricate (nontoken)', () => {
  const H = mk({ me: ['Cayth, Famed Mechanist', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const c = H.put('me:Cayth, Famed Mechanist'); const n0 = H.G('me').bf.length;
  const g = H.G('me'); g.createToken(require('../engine2/sim/cards').copyFace(H.def('Hill Giant')), {}); H.settle();
  check('Cayth: the token got no fabricate trigger (no counter on it, no Servo)', H.skips().length === 0 && g.bf.length === n0 + 1 && !g.bf.some(o => o.isToken && o.counters && o.counters['+1/+1']), [H.bf('me'), H.skips()]);
});

console.log("stagger: until your next turn, damage to that player or a permanent that player controls is doubled: read/grant_ability.js that_damage_mod (Game#modDamage that_side)");
const stagger = (person) => {
  const H = mk({ me: ['Lightning, Army of One', 'Lightning Bolt'], op: ['Ancient Brontodon'], op2: ['Hill Giant'] }, { ai: !person, cards });
  H.put('me:Lightning, Army of One'); H.put('op:Ancient Brontodon', 'battlefield'); H.G('op').bf.find(o => o.def.name === 'Ancient Brontodon').tapped = true; H.G('op').dirty();
  const l0 = H.life();
  H.turn('me', { attack: [['me:Lightning, Army of One', 'op']] });
  return { H, l0 };
};
row('Lightning: combat damage to an opponent; then Lightning Bolt deals 6 to that opponent (doubled)', () => {
  const { H } = stagger();
  const lop = H.G('op').you.life, lme = H.G('me').you.life;
  H.cast('me:Lightning Bolt', { aim: 'player:op' });
  check('Lightning: the staggered opponent lost 6 to Lightning Bolt', H.G('op').you.life === lop - 6, H.life());
  check('Lightning: no gaps', H.skips().length === 0, H.skips());
});
row("Lightning: a permanent that player controls takes double too (Lightning Bolt on their Ancient Brontodon, cast by the person: 6 damage)", () => {
  const { H } = stagger(true);
  H.cast('me:Lightning Bolt', { aim: 'op:Ancient Brontodon' });
  const b = H.G('op').bf.find(o => o.def.name === 'Ancient Brontodon');
  check('Lightning: Ancient Brontodon has 6 damage marked', b && b.damage === 6, b && b.damage);
});
row("Lightning: the other opponent is not staggered (WHO: Lightning Bolt deals 3 to them)", () => {
  const { H } = stagger();
  const l2 = H.G('op2').you.life;
  H.cast('me:Lightning Bolt', { aim: 'player:op2' });
  check('Lightning: the other opponent lost 3', H.G('op2').you.life === l2 - 3, H.life());
});
row("Lightning: the doubling lasts through the opponent's turn and ends at its controller's next turn", () => {
  const { H } = stagger();
  H.turn('op', {});
  const l1 = H.G('op').you.life;
  H.G('me').turnSeq = (H.G('me').turnSeq || 0) + 1;
  H.cast('me:Lightning Bolt', { aim: 'player:op' });
  check("Lightning: after its controller's next turn began, Lightning Bolt deals 3", H.G('op').you.life === l1 - 3, H.life());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
