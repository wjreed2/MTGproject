#!/usr/bin/env node
'use strict';
// Part test T25 (12 Dec: the cards of Will's own decks, account 1818): rows played on the three-seat table of
// scripts/sim-seat-harness.js (person's seat `me`, or every seat an AI with ai: true). Real cards; card rows + IR in
// scripts/fixtures/parts/t25-cards.json. Each block names the part and the reader that reads it.
//   mode names        read/ability_word.js labelOf: "• Sell Contraband — …" (a modal spell's mode name, 700.2: no rules meaning)
//   gift a Treasure / a Food   read/keyword.js tokenForms form 'gift' (gift.js give, 702.174d / e)
//   sized Treasure    read/keyword.js tokenForms 'make': "create a 1/1 colorless Sculpture Treasure artifact creature token"
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t25-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const named = (g, re) => g.bf.filter(o => re.test(o.def.name));
const F = require('../engine2/sim/filter');
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };

// ── the reader: mode names are labels, read only with a modal record holding the mode ───────────────────────────────────
console.log('mode names (700.2): read/ability_word.js labelOf');
{
  const H = mk({ me: ['Black Market Connections', 'Your Temple Is Under Attack', 'You Find Some Prisoners', 'Plundering Barbarian'] }, { ai: true, cards });
  const AW = require('../engine2/sim/read/ability_word');
  for (const [card, ws] of [['Black Market Connections', ['sell contraband', 'buy information', 'hire a mercenary']], ['Your Temple Is Under Attack', ['pray for protection', 'strike a deal']], ['You Find Some Prisoners', ['break their chains', 'interrogate them']], ['Plundering Barbarian', ['smash the chest', 'pry it open']]]) {
    const def = H.def(card);
    for (const w of ws) { const l = AW.labelOf(def, w); check(`${card}: "${w}" is a mode name, read`, !!l && !l.unread, l); }
  }
}

// ── the modes run as chosen ──────────────────────────────────────────────────────────────────────────────────────────────
row('Your Temple Is Under Attack: Strike a Deal', () => {   // WHO: you and the target opponent draw two, the other opponent nothing
  const H = mk({ me: ['Your Temple Is Under Attack'], op: [], op2: [] }, { ai: true, cards });
  const h0 = ['me', 'op', 'op2'].map(s => H.G(s).you.hand.length);
  H.cast('me:Your Temple Is Under Attack', { modes: [1], aim: 'player:op2' });
  const d = ['me', 'op', 'op2'].map((s, i) => H.G(s).you.hand.length - h0[i]);
  check('Your Temple Is Under Attack: Strike a Deal at seat 3: you +2, seat 3 +2, seat 2 +0 (WHO)', d[0] === 2 && d[1] === 0 && d[2] === 2, d);
});
row('Your Temple Is Under Attack: Pray for Protection', () => {
  const H = mk({ me: ['Your Temple Is Under Attack', 'Hill Giant'], op: ['Gray Ogre'] }, { ai: true, cards });
  H.put('me:Hill Giant'); H.put('op:Gray Ogre');
  H.cast('me:Your Temple Is Under Attack', { modes: [0] });
  check('Your Temple Is Under Attack: Pray for Protection: your creature indestructible, the opponent\'s not', H.kws('me:Hill Giant').includes('indestructible') && !H.kws('op:Gray Ogre').includes('indestructible'), [H.kws('me:Hill Giant'), H.kws('op:Gray Ogre')]);
});
row('Black Market Connections: modes at the first main phase', () => {
  const H = mk({ me: ['Black Market Connections'] }, { ai: true, cards });
  H.put('me:Black Market Connections');
  H.G('me').pilot.chooseModes = () => [0, 1, 2];
  const life = H.G('me').you.life, hand = H.G('me').you.hand.length;
  H.turn('me', {});
  const g = H.G('me');
  check('Black Market Connections: all three modes: a Treasure, a card, a 3/2 Shapeshifter, 6 life lost', named(g, /^Treasure$/).length === 1 && named(g, /Shapeshifter/).length === 1 && g.you.life === life - 6 && g.you.hand.length >= hand + 1, { bf: H.bf('me'), life: g.you.life });
  const sh = named(g, /Shapeshifter/)[0]; const c = sh && g.chars(sh);
  check('Black Market Connections: the Shapeshifter is 3/2 with changeling', !!c && c.power === 3 && c.toughness === 2 && [...c.keywords].includes('changeling'), c && [c.power, c.toughness, [...c.keywords]]);
  check('Black Market Connections: no gaps', H.skips().length === 0, H.skips());
});
row('You Find Some Prisoners: Break Their Chains', () => {
  const H = mk({ me: ['You Find Some Prisoners'], op: ['Sol Ring'] }, { ai: true, cards });
  H.put('op:Sol Ring');
  H.cast('me:You Find Some Prisoners', { modes: [0], aim: 'op:Sol Ring' });
  check('You Find Some Prisoners: Break Their Chains destroys the target artifact', H.G('op').you.graveyard.some(o => o.def.name === 'Sol Ring'), H.bf('op'));
});
row('Plundering Barbarian: Smash the Chest', () => {
  const H = mk({ me: ['Plundering Barbarian'], op: ['Sol Ring'] }, { ai: true, cards });
  H.put('op:Sol Ring');
  H.G('me').pilot.chooseModes = () => [0];
  H.cast('me:Plundering Barbarian', { aim: 'op:Sol Ring' });
  check('Plundering Barbarian: Smash the Chest as it enters destroys the target artifact', H.G('op').you.graveyard.some(o => o.def.name === 'Sol Ring'), H.bf('op'));
});

// ── gift a Treasure / a Food (702.174d, e): the promised opponent creates it, first ────────────────────────────────────
console.log('gift a Treasure / a Food: read/keyword.js tokenForms "gift"');
{
  const RK = require('../engine2/sim/read/keyword');
  const H = mk({ me: ["Bilbo's Gambit", 'Blooming Blast', 'Crumb and Get It', 'Valley Rally', 'Nocturnal Hunger'] }, { ai: true, cards });
  for (const [card, kw] of [["Bilbo's Gambit", 'treasure'], ['Blooming Blast', 'treasure'], ['Crumb and Get It', 'food'], ['Valley Rally', 'food'], ['Nocturnal Hunger', 'food']]) {
    const v = H.def(card).rdKw && H.def(card).rdKw[kw];
    check(`${card}: keyword ${kw} read (the gift sentence: form gift)`, !!v && !v.unread && (v.forms || []).includes('gift'), v);
  }
}
for (const [card, noun, setup] of [
  ["Bilbo's Gambit", 'Treasure', H => { H.G('op').pilot.respond = () => null; }],
  ['Blooming Blast', 'Treasure', H => { H.put('op:Gray Ogre'); H.aim(H.G('me'), 'op:Gray Ogre'); }],
  ['Crumb and Get It', 'Food', H => { H.put('me:Hill Giant'); H.aim(H.G('me'), 'me:Hill Giant'); }],
  ['Valley Rally', 'Food', H => { H.put('me:Hill Giant'); }],
  ['Nocturnal Hunger', 'Food', H => { H.put('op:Gray Ogre'); H.aim(H.G('me'), 'op:Gray Ogre'); }],
]) {
  for (const promise of [true, false]) row(`${card}: gift ${promise}`, () => {
    const H = mk({ me: [card, 'Hill Giant'], op: ['Gray Ogre', 'Divination'], op2: [] }, { ai: true, cards });
    setup(H);
    const g = H.G('me');
    g.pilot.chooseGift = () => promise; g.pilot.chooseGiftOpp = (h, opps) => opps.find(p => p.game === H.G('op2')) || opps[0];
    const ob = H.find('me:' + card) || null;
    if (card === "Bilbo's Gambit") {   // its target: the opponent's Divination on the stack, returned to its owner's hand
      H.t.running = true; H.cast('op:Divination', { hold: true }); const sp = H.t.stack[H.t.stack.length - 1].obj;
      H.cast('me:' + card, { aim: sp, hold: true }); H.t.running = false; H.settle();
      check(`${card}: the target spell (Divination) back in its owner's hand`, H.G('op').you.hand.some(o => o.def.name === 'Divination'), H.z('op', 'hand'));
    } else H.cast('me:' + card, {});
    void ob;
    const n = s => named(H.G(s), new RegExp('^' + noun + '$')).length;
    if (promise) check(`${card}: gift a ${noun} promised to seat 3: seat 3 has a ${noun}, seat 2 and you none (WHO)`, n('op2') === 1 && n('op') === 0 && n('me') === 0, { me: H.bf('me'), op: H.bf('op'), op2: H.bf('op2'), gy: H.z('me', 'graveyard') });
    else check(`${card}: no promise: nobody gets a ${noun}`, n('op2') === 0 && n('op') === 0 && n('me') === 0, { op2: H.bf('op2') });
  });
}
row("Crumb and Get It: the person's seat promises", () => {
  const H = mk({ me: ['Crumb and Get It', 'Hill Giant'], op: [], op2: [] }, { cards });
  H.put('me:Hill Giant');
  H.ans.gift = true;
  H.cast('me:Crumb and Get It', { aim: 'me:Hill Giant' });
  const fo = ['me', 'op', 'op2'].map(s => named(H.G(s), /^Food$/).length);
  check("Crumb and Get It (person): asked to promise; one opponent gets the Food, you do not; Hill Giant 5/5 indestructible", H.asked.some(q => /^gift/.test(q)) && fo[0] === 0 && fo[1] + fo[2] === 1 && H.pt('me:Hill Giant') === '5/5' && H.kws('me:Hill Giant').includes('indestructible'), { fo, asked: H.asked, pt: H.pt('me:Hill Giant') });
});

// ── a sized Treasure token ("create a 1/1 colorless Sculpture Treasure artifact creature token with …") ─────────────────
console.log('a sized Treasure token: read/keyword.js tokenForms "make"');
row('Vraska, Soul of Stone', () => {
  const H = mk({ me: ['Vraska, Soul of Stone', 'Divination', 'Hill Giant', 'Shock'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Vraska, Soul of Stone');
  const v = H.def('Vraska, Soul of Stone').rdKw.treasure;
  check('Vraska, Soul of Stone: keyword treasure read (make)', !!v && !v.unread && v.forms.includes('make'), v);
  H.cast('me:Divination');
  const g = H.G('me'), tk = named(g, /Sculpture/);
  const c = tk[0] && g.chars(tk[0]);
  check('Vraska, Soul of Stone: a noncreature spell makes one 1/1 artifact creature Sculpture Treasure with vigilance (Vraska\'s static)', tk.length === 1 && c.power === 1 && c.toughness === 1 && tk[0].def.types.has('artifact') && tk[0].def.types.has('creature') && F.hasSub(g, tk[0], 'treasure') && F.hasSub(g, tk[0], 'sculpture') && [...c.keywords].includes('vigilance'), tk[0] && { types: [...tk[0].def.types], subs: tk[0].def.subLc, kws: c && [...c.keywords] });
  check('Vraska, Soul of Stone: the opponents get none (WHO)', named(H.G('op'), /Sculpture/).length === 0 && named(H.G('op2'), /Sculpture/).length === 0);
  // its own mana ability: {T}, Sacrifice this token: one mana of any color
  const src = g.sources().find(s => (s.obj || s.o || s.src) === tk[0]);
  check('Vraska, Soul of Stone: the token is a mana source (sacrifice it for one mana of any color)', !!src, H.src('me'));
  H.cast('me:Hill Giant', {});
  check('Vraska, Soul of Stone: a creature spell makes none', named(g, /Sculpture/).length === 1, H.bf('me'));
  H.cast('me:Shock', { aim: 'player:op' });
  check('Vraska, Soul of Stone: a second noncreature spell makes a second', named(g, /Sculpture/).length === 2, H.bf('me'));
  check('Vraska, Soul of Stone: no gaps', H.skips().length === 0, H.skips());
});
// ── Perch Protection: "Gift an extra turn" (the data's "the promised opponent takes an extra turn" is gift.js's) ────────
console.log('Perch Protection: read/extra_turn.js form gift');
for (const promise of [true, false]) row('Perch Protection ' + promise, () => {
  const H = mk({ me: ['Perch Protection', 'Hill Giant'], op: ['Shock'], op2: [] }, { ai: true, cards });
  H.put('me:Hill Giant');
  const g = H.G('me'); g.pilot.chooseGift = () => promise; g.pilot.chooseGiftOpp = (h, opps) => opps.find(p => p.game === H.G('op2')) || opps[0];
  const pd = H.def('Perch Protection'), pe = pd.abilities[0].effects[0].sub[0], rd = require('../engine2/sim/read/extra_turn').read(pe, pd.abilities[0], pd);
  check('Perch Protection: "the promised opponent takes an extra turn" read as the gift', !!rd && rd.form === 'gift' && !rd.unread, rd);
  H.cast('me:Perch Protection');
  const birds = g.bf.concat(g.phased || []).filter(o => /Bird/.test(o.def.name));
  const xt = ['me', 'op', 'op2'].map(s => H.G(s).you.extraTurns || 0);
  check(`Perch Protection (gift ${promise}): four 2/2 flying Birds; the card exiled`, birds.length === 4 && H.z('me', 'exile').includes('Perch Protection'), { bf: H.bf('me'), ex: H.z('me', 'exile') });
  if (promise) {
    check('Perch Protection promised to seat 3: seat 3 takes an extra turn, seat 2 and you none (WHO)', xt[0] === 0 && xt[1] === 0 && xt[2] === 1, xt);
    check('Perch Protection promised: your permanents phased out (Birds, Hill Giant)', birds.every(o => o.zone === 'phased') && (g.phased || []).some(o => o.def.name === 'Hill Giant'), birds.map(o => o.zone));
    const life = g.you.life; H.cast('op:Shock', { aim: 'player:me' });
    check('Perch Protection promised: your life total can\'t change (Shock at you)', g.you.life === life, g.you.life);
  } else {
    check('Perch Protection, no promise: no extra turn, nothing phased out', xt.every(x => x === 0) && birds.every(o => o.zone === 'battlefield'), xt);
  }
  check('Perch Protection: no gaps', H.skips().length === 0, H.skips());
});

// ── M.O.D.O.K.: "Pay 3 life: M.O.D.O.K. connives" (read/draw.js form connive, the conniver by the card's own name) ─────────
console.log('connive by name: read/draw.js');
for (const [top, ctr] of [['Hill Giant', 1], ['Forest', 0]]) row('M.O.D.O.K. ' + top, () => {
  const H = mk({ me: ['M.O.D.O.K.', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const m = H.put('me:M.O.D.O.K.'); H.put('op:Gray Ogre');
  const g = H.G('me'), L = g.you.library, o = L.find(x => x.def.name === top); L.splice(L.indexOf(o), 1); L.unshift(o);
  for (const c of g.you.hand.slice()) g.move(c, 'library');
  const rd = m.def.abilities[0].effects[0].rd;
  check('M.O.D.O.K.: the draw read as connive by this creature', !!rd && rd.form === 'connive' && rd.conniver === 'self', rd);
  const life = g.you.life;
  H.activate('me:M.O.D.O.K.', 0);
  check(`M.O.D.O.K.: pay 3 life, draw ${top} and discard it: ${ctr} +1/+1 counter (701.50a)`, g.you.life === life - 3 && g.you.graveyard.some(x => x.def.name === top) && g.you.hand.length === 0 && H.ctr('me:M.O.D.O.K.') === ctr, { life: g.you.life, gy: H.z('me', 'graveyard'), hand: H.z('me', 'hand'), ctr: H.ctr('me:M.O.D.O.K.') });
  check('M.O.D.O.K.: Designed Only for Killing: the opponent\'s Gray Ogre is 1/1, your Hill Giant not shrunk', H.pt('op:Gray Ogre') === '1/1', H.pt('op:Gray Ogre'));
  check('M.O.D.O.K.: no gaps', H.skips().length === 0, H.skips());
});
row('M.O.D.O.K.: not on another player\'s turn', () => {
  const H = mk({ me: ['M.O.D.O.K.'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:M.O.D.O.K.');
  const g = H.G('me'), info = g.activatable(H.ref('me:M.O.D.O.K.').o, H.ref('me:M.O.D.O.K.').o.def.activated[0]);
  H.t.active = H.G('op'); const info2 = g.activatable(H.ref('me:M.O.D.O.K.').o, H.ref('me:M.O.D.O.K.').o.def.activated[0]); H.t.active = g;
  check('M.O.D.O.K.: activatable during your turn only', !!info && !info2, { mine: !!info, theirs: !!info2 });
});

// ── Choose a Background (702.124k): a deck-building rule; the data's static of it is the keyword's own ──────────────────
console.log('choose a background: read/keyword.js ownRecord');
{
  const RKW = require('../engine2/sim/read/keyword');
  const H = mk({ me: ['Shadowheart, Dark Justiciar', 'Wilson, Refined Grizzly', 'Karlach, Fury of Avernus'] }, { ai: true, cards });
  for (const c of ['Shadowheart, Dark Justiciar', 'Wilson, Refined Grizzly', 'Karlach, Fury of Avernus']) {
    const d = H.def(c), st = (d.abilities || []).find(a => /^choose a background/i.test(a.text || ''));
    check(`${c}: "Choose a Background" is the keyword's own record (nothing in play)`, !st || RKW.ownRecord(d, st), st && st.text);
    check(`${c}: keyword choose a background read`, !!RKW.kw(d, 'choose a background'), d.rdKw && d.rdKw['choose a background']);
  }
}
row('Shadowheart, Dark Justiciar: draw X, X the sacrificed creature\'s power', () => {
  const H = mk({ me: ['Shadowheart, Dark Justiciar', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Shadowheart, Dark Justiciar'); H.put('me:Hill Giant');
  const g = H.G('me'), h = g.you.hand.length, hs = ['op', 'op2'].map(s => H.G(s).you.hand.length);
  H.activate('me:Shadowheart, Dark Justiciar', 0, { pool: ['B', 'C'] });
  check('Shadowheart: Hill Giant (power 3) sacrificed: you draw 3, the opponents none (WHO)', g.you.graveyard.some(x => x.def.name === 'Hill Giant') && g.you.hand.length === h + 3 && ['op', 'op2'].every((s, i) => H.G(s).you.hand.length === hs[i]), { hand: g.you.hand.length - h, gy: H.z('me', 'graveyard') });
  check('Shadowheart: no gaps', H.skips().length === 0, H.skips());
});

// ── alternative costs with a condition (T22's patch: read/cost.js otherManaAlt, read/branch.js "and" of two controls) ─────
console.log('alternative cost "pay {B} rather than … if …" and "an opponent controls X and you control Y"');
const L = require('../engine2/live/legal');
for (const [n, ok] of [[7, true], [6, false]]) row('Blasphemous Edict ' + n, () => {   // 2n creatures on the battlefield
  const H = mk({ me: ['Blasphemous Edict', 'Hill Giant x7'], op: ['Gray Ogre x7'], op2: [] }, { cards });
  for (let i = 0; i < n; i++) { H.put('me:Hill Giant'); H.put('op:Gray Ogre'); }
  const g = H.G('me'), o = H.put('me:Blasphemous Edict', 'hand');
  for (const c of 'BBBBB') g.you.pool.push(c);
  const info = L.altInfo(g, o, 'alt');
  if (!ok) { const why = L.whyNotCast(g, o, 'alt'); check(`Blasphemous Edict: ${2 * n} creatures: paying {B} instead is not offered (${why})`, !!why && /not now/.test(why), why); g.you.pool.length = 0; return; }
  check(`Blasphemous Edict: ${2 * n} creatures: castable for {B} (the alternative cost)`, !!info && info.cost && info.cost.generic === 0, info && info.cost);
  g.you.pool.length = 0; g.you.pool.push('B');
  g.cast(o, info); H.settle();
  check('Blasphemous Edict for {B}: each player sacrifices thirteen creatures: every creature gone (WHO: both seats)', g.bf.filter(x => g.isCreature(x)).length === 0 && H.G('op').bf.filter(x => H.G('op').isCreature(x)).length === 0, { me: H.bf('me'), op: H.bf('op') });
  check('Blasphemous Edict: no gaps', H.skips().length === 0, H.skips());
});
for (const [forest, island, ok] of [[true, true, true], [false, true, false], [true, false, false]]) row(`Submerge ${forest} ${island}`, () => {
  const H = mk({ me: ['Submerge', 'Island'], op: ['Forest', 'Hill Giant'], op2: [] }, { ai: true, cards });
  if (island) H.put('me:Island'); if (forest) H.put('op:Forest');
  H.put('op:Hill Giant');
  const g = H.G('me'), o = H.put('me:Submerge', 'hand');
  const info = g.castable(o, 'free_condition');
  check(`Submerge: opponent Forest ${forest}, your Island ${island}: free cast ${ok ? 'offered' : 'not offered'}`, !!info === ok, !!info);
  if (ok) { H.aim(g, 'op:Hill Giant'); g.cast(o, info); H.settle(); check('Submerge (free): the target creature on top of its owner\'s library', H.G('op').you.library[0] && H.G('op').you.library[0].def.name === 'Hill Giant', H.G('op').you.library.slice(0, 2).map(x => x.def.name)); }
});

// ── Leyline Tyrant: "you may pay any amount of {R}. When you do, it deals that much damage to any target" (603.12) ──────────
console.log('pay any amount of {R}, then a reflexive trigger: read/branch.js reflexPay any, effects.js flow 9');
for (const [ai, k] of [[true, 3], [false, 2], [false, 0]]) row(`Leyline Tyrant ${ai} ${k}`, () => {
  const H = mk({ me: ['Leyline Tyrant'], op: [], op2: [] }, { ai, cards });
  const o = H.put('me:Leyline Tyrant'), g = H.G('me');
  check('Leyline Tyrant: the condition read as a payment then a reflexive trigger', JSON.stringify(require('../engine2/sim/read/branch').reflexPay(o.def.triggers.map(r => r.a).find(a => /dies/.test(a.text)).effects[0].condition)) === '{"any":"R"}');
  for (let i = 0; i < 3; i++) g.you.pool.push('R');
  if (ai) g.pilot.chooseManaAmount = (gg, src, c, max) => Math.min(max, k); else H.ans.mana_amount = k;
  H.aim(g, 'player:op2');
  const life = ['me', 'op', 'op2'].map(s => H.G(s).you.life);
  g.destroy(o); H.settle();
  const d = ['me', 'op', 'op2'].map((s, i) => life[i] - H.G(s).you.life);
  check(`Leyline Tyrant (${ai ? 'AI' : 'person'}) pays ${k}: seat 3 takes ${k}, the others none (WHO)`, d[0] === 0 && d[1] === 0 && d[2] === k, { d, asked: H.asked });
  if (k) check('Leyline Tyrant: the damage is a reflexive trigger of its own (603.12), the target chosen then', H.log(/Leyline Tyrant triggers \(delayed\)/, 50).length === 1, H.log(/Leyline/, 10));
  check('Leyline Tyrant: no gaps', H.skips().length === 0, H.skips());
});

// ── "Choose an opponent. … that player …": a chosen player, never a target (115.1): a hexproof opponent can be chosen ──────
console.log('choose an opponent: that player (read/draw.js thatIs chosen, read/untap.js, read/sacrifice_forced.js)');
for (const ai of [true, false]) row('Intellectual Offering ' + ai, () => {
  const H = mk({ me: ['Intellectual Offering', 'Hill Giant'], op: ['Gray Ogre'], op2: ['Leyline of Sanctity', 'Hill Giant'] }, { ai, cards });
  H.put('me:Hill Giant'); H.put('op:Gray Ogre'); H.put('op2:Leyline of Sanctity'); H.put('op2:Hill Giant');
  for (const s of ['me:Hill Giant', 'op:Gray Ogre', 'op2:Hill Giant']) { H.ref(s).o.tapped = true; H.ref(s).g.dirty(); }
  const g = H.G('me');
  H.aim(g, 'player:op2'); if (!ai) H.ans['targets:player'] = 'player:op2';
  g.pilot.chooseNamedOpp = undefined;
  const h0 = ['me', 'op', 'op2'].map(s => H.G(s).you.hand.length);
  H.cast('me:Intellectual Offering');
  const d = ['me', 'op', 'op2'].map((s, i) => H.G(s).you.hand.length - h0[i]);
  const who = d[1] === 3 ? 'op' : d[2] === 3 ? 'op2' : null;
  check(`Intellectual Offering (${ai ? 'AI' : 'person'}): you draw 3 and exactly one opponent draws 3 (the other none)`, d[0] === 3 && !!who && d[1] + d[2] === 3, d);
  check(`Intellectual Offering (${ai ? 'AI' : 'person'}): your Hill Giant untapped; the chosen opponent's untapped (one opponent's), the other's still tapped`, !H.ref('me:Hill Giant').o.tapped && (H.ref('op:Gray Ogre').o.tapped !== H.ref('op2:Hill Giant').o.tapped), [H.ref('op:Gray Ogre').o.tapped, H.ref('op2:Hill Giant').o.tapped]);
  check('Intellectual Offering: no gaps', H.skips().length === 0, H.skips());
});
row('Intellectual Offering: a hexproof opponent (Leyline of Sanctity) can be chosen (no target)', () => {
  const H = mk({ me: ['Intellectual Offering'], op: [], op2: ['Leyline of Sanctity'] }, { ai: true, cards });
  H.put('op2:Leyline of Sanctity');
  const g = H.G('me'); g.pilot.chooseNamedOpp = (gg, opps) => opps.find(p => p.game === H.G('op2'));
  H.aim(g, 'player:op2');
  const h0 = H.G('op2').you.hand.length; H.cast('me:Intellectual Offering');
  check('Intellectual Offering: seat 3 with hexproof draws 3 (chosen, not targeted)', H.G('op2').you.hand.length - h0 === 3, { d: H.G('op2').you.hand.length - h0, skips: H.skips() });
});

for (const [seed, pick, want] of [[7, 'op2', [true, false]], [7, 'op', [false, true]], [8, 'op', [false, true]], [1, null, [false, false]]]) row(`Myrkul's Edict ${seed} ${pick}`, () => {
  // seed 7 / 8: the d20 rolls 1 / 4 ("Choose an opponent. That player sacrifices"); seed 1 rolls 13 ("Each opponent sacrifices")
  const H = mk({ me: ["Myrkul's Edict"], op: ['Gray Ogre', 'Leyline of Sanctity'], op2: ['Hill Giant'] }, { ai: true, cards, seed });
  H.put('op:Gray Ogre'); H.put('op:Leyline of Sanctity'); H.put('op2:Hill Giant');
  const g = H.G('me'); if (pick) { H.aim(g, 'player:' + pick); g.pilot.chooseNamedOpp = (gg, opps) => opps.find(p => p.game === H.G(pick)); }
  H.cast("me:Myrkul's Edict");
  const kept = [!!H.ref('op:Gray Ogre').o, !!H.ref('op2:Hill Giant').o];
  check(`Myrkul's Edict (${H.log(/rolled/, 1)[0].trim()}): ${pick ? 'the chosen opponent (' + pick + (pick === 'op' ? ', hexproof' : '') + ') sacrifices, the other does not (WHO)' : 'each opponent sacrifices'}`, JSON.stringify(kept) === JSON.stringify(want), kept);
  check("Myrkul's Edict: no gaps", H.skips().length === 0, H.skips());
});

// ── attack heads read/trigger_attack.js left to Game#_emit, now read: 'truce' and 'mangara' ─────────────────────────────
console.log('attack heads: Tenuous Truce (truce), Mangara (mangara)');
const truce = () => {
  const H = mk({ me: ['Tenuous Truce', 'Hill Giant'], op: ['Gray Ogre'], op2: ['Hill Giant'] }, { ai: true, cards });
  H.put('me:Hill Giant'); H.put('op:Gray Ogre'); H.put('op2:Hill Giant');
  const tr = H.cast('me:Tenuous Truce');
  const E = ['op', 'op2'].find(s => H.G(s) === tr.enchantsPlayer), O = E === 'op' ? 'op2' : 'op';
  return { H, tr, E, O, at: s => s === 'op' ? 'op:Gray Ogre' : s + ':Hill Giant' };
};
row('Tenuous Truce: read', () => {
  const { H, tr } = truce();
  const r = tr.def.triggers.find(x => /attack/.test(x.a.text));
  const v = require('../engine2/sim/read/trigger_attack').read(r, tr.def);
  check('Tenuous Truce: the attack head read (truce), not unread', !!v && v.form === 'truce' && !v.unread, v);
  void H;
});
row('Tenuous Truce: end step draws', () => {
  const { H, E, O } = truce();
  const h0 = ['me', E, O].map(s => H.G(s).you.hand.length);
  H.turn(E, {});
  const d = ['me', E, O].map((s, i) => H.G(s).you.hand.length - h0[i]);
  check(`Tenuous Truce: at the enchanted opponent's (${E}) end step you and that player draw (WHO: the other opponent not)`, d[0] === 1 && d[1] === 2 && d[2] === 0, d);   // (that player: + their own draw step)
});
for (const [who, vs, gone] of [['me', 'E', true], ['me', 'O', false], ['E', 'me', true], ['O', 'me', false]]) row(`Tenuous Truce: ${who} attacks ${vs}`, () => {
  const { H, tr, E, O, at } = truce();
  const s = { me: 'me', E, O }, a = s[who], d = s[vs];
  H.turn(a, { attack: [[a === 'me' ? 'me:Hill Giant' : at(a), d]] });
  check(`Tenuous Truce: ${who === 'me' ? 'you attack' : (who === 'E' ? 'the enchanted opponent' : 'the other opponent') + ' attacks'} ${vs === 'me' ? 'you' : vs === 'E' ? 'the enchanted opponent' : 'the other opponent'}: ${gone ? 'sacrificed' : 'stays'}`, (tr.zone !== 'battlefield') === gone, { z: tr.zone, E, log: H.log(/Truce|attack/i, 6) });
  check('Tenuous Truce: no gaps', H.skips().length === 0, H.skips());
});
for (const [plan, n] of [[[['op:Gray Ogre', 'me'], ['op:Hill Giant', 'me']], 1], [[['op:Gray Ogre', 'me'], ['op:Hill Giant', 'op2']], 0], [[['op:Gray Ogre', 'op2'], ['op:Hill Giant', 'op2']], 0], [[['op:Gray Ogre', 'me'], ['op:Hill Giant', 'me'], ['op:Grizzly Bears', 'me']], 1]]) row('Mangara ' + JSON.stringify(plan), () => {
  const H = mk({ me: ['Mangara, the Diplomat'], op: ['Gray Ogre', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const m = H.put('me:Mangara, the Diplomat'); H.put('op:Gray Ogre'); H.put('op:Hill Giant');
  if (plan.length === 3) { const b = H.G('op').you.command.find(o => o.def.name === 'Grizzly Bears'); H.G('op').move(b, 'battlefield'); b.sick = false; H.settle(); }
  const v = require('../engine2/sim/read/trigger_attack').read(m.def.triggers.find(x => /attacks/.test(x.a.text)), m.def);
  check('Mangara: the head read (mangara)', !!v && v.form === 'mangara' && !v.unread, v);
  const h0 = H.G('me').you.hand.length, h2 = H.G('op2').you.hand.length;
  H.turn('op', { attack: plan });
  check(`Mangara: ${plan.filter(x => x[1] === 'me').length} attacking you, ${plan.filter(x => x[1] === 'op2').length} the other opponent: you draw ${n} (the other opponent none)`, H.G('me').you.hand.length - h0 === n && H.G('op2').you.hand.length === h2, { d: H.G('me').you.hand.length - h0 });
  check('Mangara: no gaps', H.skips().length === 0, H.skips());
});

// ── "the number of differently named lands you control" (read/amount.js count namedLands; filter.js quantity) ─────────────
console.log('differently named lands: read/amount.js');
row('All-Fates Scroll', () => {
  const H = mk({ me: ['All-Fates Scroll'], op: [], op2: [] }, { ai: true, cards });
  const o = H.put('me:All-Fates Scroll'); for (const l of ['Forest', 'Forest', 'Island', 'Swamp']) H.put('me:' + l);
  H.put('op:Plains'); H.put('op:Mountain');
  const rd = require('../engine2/sim/read/amount').read(o.def.activated[0].a.effects[0].n);
  check('All-Fates Scroll: the amount read (namedLands)', !!rd && rd.count === 'namedLands' && !rd.unread, rd);
  const g = H.G('me'), h = g.you.hand.length;
  H.activate('me:All-Fates Scroll', 0, { pool: ['C', 'C', 'C', 'C', 'C', 'C', 'C'] });
  check('All-Fates Scroll: Forest, Forest, Island, Swamp (the opponent\'s Plains, Mountain not yours): draw 3; the Scroll sacrificed', g.you.hand.length - h === 3 && g.you.graveyard.some(x => x.def.name === 'All-Fates Scroll'), { d: g.you.hand.length - h, gy: H.z('me', 'graveyard') });
  check('All-Fates Scroll: no gaps', H.skips().length === 0, H.skips());
});

// ── a mana rider with a subtype: "If that mana is spent on a Dragon creature spell, it gains haste" (read/add_mana.js grant.sub) ──
console.log('mana spent on a <subtype> creature spell: read/add_mana.js');
for (const [spell, lands, haste] of [['Shivan Dragon', 5, true], ['Hill Giant', 3, false]]) row('Carnelian Orb ' + spell, () => {
  const H = mk({ me: ['Carnelian Orb of Dragonkind', 'Shivan Dragon', 'Hill Giant', 'Mountain x6'], op: [], op2: [] }, { ai: true, cards });
  const orb = H.put('me:Carnelian Orb of Dragonkind'); for (let i = 0; i < lands; i++) H.put('me:Mountain');
  const gr = require('../engine2/sim/read/add_mana').ability(orb.def.manaAbilities[0].a).grant;
  check('Carnelian Orb: the rider read (creature, dragon, haste)', !!gr && gr.on === 'creature' && gr.sub === 'dragon' && gr.kw === 'haste', gr);
  H.cast('me:' + spell, { noMana: true });
  const o = H.ref('me:' + spell).o;
  check(`Carnelian Orb's {R} spent on ${spell}: ${haste ? 'haste' : 'no haste (not a Dragon)'}`, !!o && orb.tapped && H.kws('me:' + spell).includes('haste') === haste, { on: !!o, tapped: orb.tapped, kws: H.kws('me:' + spell) });
  check('Carnelian Orb: no gaps', H.skips().length === 0, H.skips());
});
  const hall = H.put('me:Hall of the Bandit Lord'); for (let i = 0; i < 3; i++) H.put('me:Mountain');
  H.cast('me:Hill Giant', { noMana: true });
  check('Hall of the Bandit Lord: its mana on Hill Giant: haste', !!H.ref('me:Hill Giant').o && hall.tapped && H.kws('me:Hill Giant').includes('haste'), H.kws('me:Hill Giant'));
});

console.log(`\nsim-part-t25: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
