#!/usr/bin/env node
'use strict';
// Part test T247 (shard-T230 one batch), each a general rule:
//  - game.js overloaded: a set_pt / change_type shape's "target" becomes each permanent its filter names (702.96b; Scale Up, Rise and
//    Shine); read/keyword.js OVERLOAD_OK holds set_pt and change_type.
//  - read/cost.js: "Activated abilities of <subtype>s you control cost {N} less to activate" (Sam, Loyal Attendant: Foods), types
//    'sub:food' in Game#groupAbilityCut; read/keyword.js food form 'cut'.
//  - read/keyword.js ownRecord: an empty static record that is only the printed keyword line ("Ravenous", "Flying, soulbond",
//    "Web-slinging {1}{G}{W}", "Partner—Character select") is the keyword's own (Exocrine, Breathkeeper Seraph, Silk, Michelangelo).
//  - cards.js tokenDef: devour N as a creature token's keyword item ("Flying, devour 2.", Dragon Broodmother's Dragons).
//  - keyword:decayed (702.147a): can't block; sacrificed at end of combat after it attacks (Rot-Curse Rakshasa).
// Three seats (me, op, op2): rows marked [a] run with the card's controller on each seat, the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const RKW = require('../engine2/sim/read/keyword');
const cards = require(path.join(__dirname, 'fixtures/parts/t247-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
const DECK = ALL.map(n => (n === 'Hill Giant' ? 'Hill Giant x3' : n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: DECK, op: DECK, op2: DECK }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const obj = (H, s, name) => H.G(s).bf.find(o => o.def.name === name);

// -- Scale Up: "Until end of turn, target creature you control becomes a green Wurm with base power and toughness 6/4." Overload --
row('Scale Up overloaded: each creature you control becomes a 6/4 green Wurm; the other seats\' creatures are unchanged', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); H.put(a + ':Grizzly Bears'); H.put(d + ':Hill Giant'); H.put(e + ':Grizzly Bears');
  const r = H.cast(a + ':Scale Up', { mode: 'overload', keepTurn: true });
  check(L + ': cast with overload', !!r);
  check(L + ': Hill Giant 6/4', H.pt(a + ':Hill Giant') === '6/4', H.pt(a + ':Hill Giant'));
  check(L + ': Grizzly Bears 6/4', H.pt(a + ':Grizzly Bears') === '6/4', H.pt(a + ':Grizzly Bears'));
  const g = H.G(a), hg = obj(H, a, 'Hill Giant');
  check(L + ': a Wurm, green', require('../engine2/sim/filter').hasSub(g, hg, 'wurm') && (hg.def.colors || []).join('') === 'G', hg.def.colors);
  check(L + ': WHO: the next seat\'s Hill Giant is 3/3', H.pt(d + ':Hill Giant') === '3/3', H.pt(d + ':Hill Giant'));
  check(L + ': WHO: the third seat\'s Grizzly Bears is 2/2', H.pt(e + ':Grizzly Bears') === '2/2', H.pt(e + ':Grizzly Bears'));
  noGap(H, L);
});
row('Scale Up for its mana cost: only the target becomes 6/4', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); H.put(a + ':Grizzly Bears');
  H.G(a).pilot.chooseShapeTargets = (gg, c) => c.filter(o => o.def.name === 'Grizzly Bears');
  H.cast(a + ':Scale Up', { keepTurn: true });
  check(L + ': Grizzly Bears 6/4', H.pt(a + ':Grizzly Bears') === '6/4', H.pt(a + ':Grizzly Bears'));
  check(L + ': Hill Giant stays 3/3', H.pt(a + ':Hill Giant') === '3/3', H.pt(a + ':Hill Giant'));
  noGap(H, L);
});

// -- Dragonshift: "Until end of turn, target creature you control becomes a blue and red Dragon with base power and toughness 4/4,
//    loses all abilities, and gains flying." Overload --
row('Dragonshift overloaded: each creature you control is a 4/4 flying Dragon with no other abilities; others unchanged', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); H.put(a + ':Llanowar Elves'); H.put(d + ':Llanowar Elves');
  const r = H.cast(a + ':Dragonshift', { mode: 'overload', keepTurn: true });
  check(L + ': cast with overload', !!r);
  const g = H.G(a);
  for (const n of ['Hill Giant', 'Llanowar Elves']) {
    const o = obj(H, a, n);
    check(L + ': ' + n + ' 4/4 flying Dragon', H.pt(a + ':' + n) === '4/4' && g.chars(o).keywords.has('flying') && require('../engine2/sim/filter').hasSub(g, o, 'dragon'), [H.pt(a + ':' + n), H.kws(a + ':' + n)]);
  }
  check(L + ': Llanowar Elves lost its mana ability', !g.sources().some(x => (x.obj || x.o || x.src) === obj(H, a, 'Llanowar Elves')), H.src(a));
  check(L + ': WHO: the next seat\'s Llanowar Elves is 1/1 with no flying', H.pt(d + ':Llanowar Elves') === '1/1' && !H.kws(d + ':Llanowar Elves').includes('flying'));
  noGap(H, L);
});

// -- Rise and Shine: "Target noncreature artifact you control becomes a 0/0 artifact creature. Put four +1/+1 counters on each
//    artifact that became a creature this way." Overload --
row('Rise and Shine overloaded: each noncreature artifact you control becomes a 0/0 creature with four +1/+1 counters', (H, a, d, e, L) => {
  H.put(a + ':Sol Ring'); H.put(a + ':Mind Stone'); H.put(d + ':Sol Ring');
  const r = H.cast(a + ':Rise and Shine', { mode: 'overload', keepTurn: true });
  check(L + ': cast with overload', !!r);
  const g = H.G(a);
  for (const n of ['Sol Ring', 'Mind Stone']) {
    const o = obj(H, a, n);
    check(L + ': ' + n + ' is a creature', o && g.isCreature(o));
    check(L + ': ' + n + ' 4/4 (four counters)', H.pt(a + ':' + n) === '4/4' && H.ctr(a + ':' + n) === 4, [H.pt(a + ':' + n), H.ctr(a + ':' + n)]);
  }
  const os = obj(H, d, 'Sol Ring');
  check(L + ': WHO: the next seat\'s Sol Ring is not a creature, no counters', os && !H.G(d).isCreature(os) && H.ctr(d + ':Sol Ring') === 0);
  noGap(H, L);
});

// -- Sam, Loyal Attendant: "Activated abilities of Foods you control cost {1} less to activate." --
row('Sam: your Food\'s {2} ability costs {1}; another player\'s Food still costs {2}', (H, a, d, e, L) => {
  H.put(a + ':Sam, Loyal Attendant'); H.put(a + ':Hill Giant'); H.put(d + ':Hill Giant');
  H.cast(a + ':Bake into a Pie', { aim: d + ':Hill Giant', keepTurn: true });
  H.cast(d + ':Bake into a Pie', { aim: a + ':Hill Giant', keepTurn: true });
  check(L + ': Sam still there', !!obj(H, a, 'Sam, Loyal Attendant'), H.bf(a));
  const fa = H.G(a).bf.find(o => o.def.name === 'Food'), fd = H.G(d).bf.find(o => o.def.name === 'Food');
  check(L + ': both players have a Food', !!fa && !!fd, [H.bf(a), H.bf(d)]);
  if (!fa || !fd) return;
  const rd = RKW.kw(H.def('Sam, Loyal Attendant'), 'food');
  check(L + ': the food keyword reads the sentence', !!rd && (rd.forms || []).includes('cut'), rd);
  const ga = H.G(a), gd = H.G(d);
  ga.you.pool.push('C', 'C', 'C'); gd.you.pool.push('C', 'C', 'C');
  const ia = ga.activatable(fa, fa.def.activated[0]), id = gd.activatable(fd, fd.def.activated[0]);
  check(L + ': yours costs {1}', ia && ia.cost.generic === 1, ia && ia.cost);
  check(L + ': WHO: the other player\'s costs {2} (Sam is not theirs)', id && id.cost.generic === 2, id && id.cost);
  ga.you.pool.length = 0; gd.you.pool.length = 0;
  const life = ga.you.life;
  const r = H.activate(a + ':Food', 0, { pool: ['C'], keepTurn: true });
  check(L + ': activated with one mana: gains 3 life', r === true && ga.you.life === life + 3, [r, ga.you.life]);
  noGap(H, L);
});

// -- Dragon Broodmother: "At the beginning of each upkeep, create a 1/1 red and green Dragon creature token with flying and devour 2." --
row('Dragon Broodmother: its Dragon token devours 2 (sacrifice Hill Giant: two +1/+1 counters)', (H, a, d, e, L) => {
  H.put(a + ':Dragon Broodmother'); H.put(a + ':Hill Giant');
  const g = H.G(a); g.pilot.chooseDevour = (gg, cands) => cands.filter(o => o.def.name === 'Hill Giant');
  H.turn(a, {});
  const tok = g.bf.find(o => o.isToken && o.def.name === 'Dragon');
  check(L + ': a Dragon token was made on its controller\'s upkeep', !!tok, H.bf(a));
  if (!tok) return;
  const rd = RKW.kw(tok.def, 'devour');
  check(L + ': the token has devour 2, read', !!rd && rd.param === 2, rd);
  check(L + ': Hill Giant devoured', !g.bf.some(o => o.def.name === 'Hill Giant'), H.bf(a));
  check(L + ': two +1/+1 counters, 3/3 flying', (tok.counters || {})['+1/+1'] === 2 && g.chars(tok).power === 3 && g.chars(tok).keywords.has('flying'), [tok.counters, g.chars(tok).power]);
  noGap(H, L);
});
row('Dragon Broodmother: another player\'s upkeep makes ITS controller a Dragon too (each upkeep)', (H, a, d, e, L) => {
  H.put(a + ':Dragon Broodmother');
  H.turn(d, {});
  check(L + ': its controller has a Dragon token', H.G(a).bf.some(o => o.isToken && o.def.name === 'Dragon'), H.bf(a));
  check(L + ': WHO: the active player has none', !H.G(d).bf.some(o => o.isToken && o.def.name === 'Dragon'), H.bf(d));
});

// -- the printed keyword line filed as an empty static: the keyword runs --
row('Exocrine (Ravenous line): X = 2: enters with two counters and deals 2 to each player and each other creature', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); H.put(d + ':Grizzly Bears');
  const def = H.def('Exocrine');
  check(L + ': the "Ravenous" static record is the keyword\'s own', def.statics.concat(def.abilities || []).some(x => /^ravenous$/i.test(String((x.a || x).text || '').trim()) && RKW.ownRecord(def, x.a || x)));
  const lives = S.map(s => H.G(s).you.life);
  H.cast(a + ':Exocrine', { x: 2, keepTurn: true });
  check(L + ': two +1/+1 counters', H.ctr(a + ':Exocrine') === 2, H.ctr(a + ':Exocrine'));
  check(L + ': each player lost 2', S.every((s, i) => H.G(s).you.life === lives[i] - 2), H.life());
  check(L + ': Grizzly Bears died, Hill Giant (3/3) lives', !obj(H, d, 'Grizzly Bears') && !!obj(H, a, 'Hill Giant'), [H.bf(a), H.bf(d)]);
  noGap(H, L);
});
row('Doom Weaver / Breathkeeper Seraph: the soulbond pair\'s dies grant is read (T268: Game#snapLeaveGrants looks back, 603.10a; played in sim-part-t268-test.js)', (H, a, d, e, L) => {
  const GA = require('../engine2/sim/read/grant_ability');
  for (const n of ['Doom Weaver', 'Breathkeeper Seraph']) {
    const def = H.def(n), ex = def.statics.flatMap(r => (r.a.effects || []).map(x => [x, r.a])).find(([x]) => x.op === 'grant_ability');
    const rd = ex && GA.read(ex[0], ex[1], def, 'statics');
    check(L + ': ' + n + ' grant read', !!rd && !rd.unread && rd.st && rd.st.kind === 'grant_trigger' && rd.st.event === 'dies', rd && (rd.unread || (rd.st && rd.st.kind)));
  }
});
row('Sam, Loyal Attendant (partner with Frodo): enters, its controller may put Frodo from the library into the hand', (H, a, d, e, L) => {
  const g = H.G(a); g.pilot.chooseTargetPlayer = () => ({ self: true });
  H.cast(a + ':Sam, Loyal Attendant', { keepTurn: true });
  check(L + ': Frodo in its controller\'s hand', g.you.hand.some(o => o.def.name === 'Frodo, Adventurous Hobbit'), H.z(a, 'hand'));
  check(L + ': WHO: the next seat\'s Frodo stays in its library', H.G(d).you.library.some(o => o.def.name === 'Frodo, Adventurous Hobbit'));
  noGap(H, L);
});
row('Breathkeeper Seraph, Silk, Michelangelo: the keyword-line static records are the keywords\' own; nothing else unread', (H, a, d, e, L) => {
  for (const [n, re] of [['Breathkeeper Seraph', /^flying, soulbond$/i], ['Silk, Web Weaver', /^web-slinging \{1\}\{g\}\{w\}$/i], ['Michelangelo, the Heart', /^partner—character select$/i], ['Rebbec, Architect of Ascension', /^partner$/i]]) {
    const def = H.def(n), recs = (def.abilities || []).filter(x => x && x.kind === 'static' && re.test(String(x.text || '').replace(/\s*\([^)]*\)/g, '').trim()));
    check(L + ': ' + n + ' record found and its own', recs.length === 1 && RKW.ownRecord(def, recs[0]), recs.map(x => x.text));
  }
  // a sentence is not a keyword line: the reading stays the effect's
  check(L + ': a sentence static is not taken (Sam\'s cut)', !RKW.ownRecord(H.def('Sam, Loyal Attendant'), H.def('Sam, Loyal Attendant').statics[0].a));
});
row('Silk: cast with web-slinging, returning a tapped creature you control', (H, a, d, e, L) => {
  const hg = H.put(a + ':Hill Giant'); hg.tapped = true; H.G(a).dirty();
  const g = H.G(a), ob = H.put(a + ':Silk, Web Weaver', 'hand');
  for (const m of ['G', 'W', 'C']) g.you.pool.push(m);
  const info = g.castable(ob, 'web-slinging');
  check(L + ': castable for {1}{G}{W} with web-slinging', !!info, info);
  if (!info) return;
  g.cast(ob, info); H.settle();
  check(L + ': Silk on the battlefield, Hill Giant back in hand', !!obj(H, a, 'Silk, Web Weaver') && g.you.hand.some(o => o.def.name === 'Hill Giant'), [H.bf(a)]);
  noGap(H, L);
});

// -- Rot-Curse Rakshasa: Decayed (can't block; when it attacks, sacrifice it at end of combat) --
row('Rot-Curse Rakshasa (decayed) can\'t block', (H, a, d, e, L) => {
  const rk = H.put(a + ':Rot-Curse Rakshasa'), hg = H.put(d + ':Hill Giant');
  check(L + ': not a legal blocker', H.t.canBlock(H.G(a), rk, H.G(d), hg) === false);
  const hg2 = H.put(a + ':Hill Giant');
  check(L + ': its controller\'s Hill Giant can block', H.t.canBlock(H.G(a), hg2, H.G(d), hg) === true);
});
{
  const L = 'Rot-Curse Rakshasa attacks: deals 5 trample damage, sacrificed at end of combat';
  try {
    const H = mk({ me: DECK, op: DECK, op2: DECK }, { cards });
    H.put('me:Rot-Curse Rakshasa'); H.put('op:Grizzly Bears');
    H.turn('me', { attack: [['me:Rot-Curse Rakshasa', 'op']] });
    check(L + ': op took damage', H.G('op').you.life < 40, H.life());
    check(L + ': sacrificed (in the graveyard)', !obj(H, 'me', 'Rot-Curse Rakshasa') && H.z('me', 'graveyard').includes('Rot-Curse Rakshasa'), [H.bf('me'), H.z('me', 'graveyard')]);
    check(L + ': WHO: the third seat untouched', H.G('op2').you.life === 40, H.life());
  } catch (err) { check(L + ': ran', false, err.stack.split('\n').slice(0, 3).join(' ')); }
}

console.log(`\nsim-part-t247: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
