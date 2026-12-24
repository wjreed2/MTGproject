#!/usr/bin/env node
'use strict';
// T88 (12 Dec): follow-up on T87's token audit, each played on the three-seat harness (scripts/sim-seat-harness.js):
//   amass with no words of its own   Commence the Endgame ("Draw two cards, then amass Zombies X, where X is the number of
//                                    cards in your hand." filed as draw + no-Army branch + Army counters, none with a text):
//                                    read/keyword.js amassOf reads the ability's words; X is the counters' count, not a cast X
//   amass as its reminder text       Dunland Crebain (branch "If you don't control an Army, create … first" + counters "It's
//                                    also an Orc"), Fearsome Goblin Pair (the same as a create_token)
//   Roles                            Royal Treatment's Royal Role (roles.js): a real Aura on the creature, one Role per
//                                    controller on a permanent (704.5y), another player's Role untouched
//   token keyword items              protection from a colour (Hunted Horror), "can't attack or block alone" (Toby), "At the
//                                    beginning of the end step, sacrifice this token." (Sparkspitter), and a keyword token
//                                    with words no reader builds now records them as it is made (cards.js tokenDef kwRest)
// Card rows: fixtures/parts/t88-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t88-cards.json').cards;
const { tokenDef } = require('../engine2/sim/cards');
const T = require('../engine2/sim/table');

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const names = xs => xs.map(o => o.def.name);
const army = (H, seat) => H.G(seat).bf.filter(o => o.isToken && (o.def.subLc || []).includes('army'));
const run = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const quiet = (H, label, seats) => { for (const s of seats) check(`${label}: ${s} untouched`, H.G(s).you.life === 40 && !H.G(s).you.graveyard.length, { life: H.G(s).you.life, gy: names(H.G(s).you.graveyard) }); };

// Commence the Endgame: no Army -> a 0/0 Zombie Army with X = cards in hand (after the draw); an Army -> its counters; the
// opponent's Army untouched
for (const ai of [true, false]) {
  const who = ai ? 'AI seat' : 'person';
  run(`Commence, no Army (${who})`, () => {
    const label = `Commence the Endgame, no Army (${who})`;
    const H = mk({ me: ['Commence the Endgame', 'Hill Giant', 'Savannah Lions'], op: ['Relentless Advance'], op2: [] }, { cards, ai });
    H.cast('op:Relentless Advance');
    const opArmy = army(H, 'op')[0];
    check(`${label}: op has a 3/3 Army first`, !!opArmy && H.G('op').chars(opArmy).power === 3, H.bf('op'));
    H.put('me:Hill Giant', 'hand');
    const g = H.G('me');
    H.cast('me:Commence the Endgame');
    const a = army(H, 'me');
    check(`${label}: drew two (hand 3)`, g.you.hand.length === 3, g.you.hand.length);
    check(`${label}: one Zombie Army made`, a.length === 1 && (a[0].def.subLc || []).includes('zombie'), H.bf('me'));
    check(`${label}: the Army has X = 3 counters`, a[0] && (a[0].counters || {})['+1/+1'] === 3 && g.chars(a[0]).power === 3, a[0] && a[0].counters);
    check(`${label}: op's Army untouched (3 counters)`, opArmy.zone === 'battlefield' && (opArmy.counters || {})['+1/+1'] === 3 && army(H, 'op').length === 1, opArmy.counters);
    check(`${label}: op2 has no Army`, !army(H, 'op2').length, H.bf('op2'));
    check(`${label}: no gaps`, !H.skips().length, H.skips());
  });
  run(`Commence, my Army (${who})`, () => {
    const label = `Commence the Endgame, an Army already (${who})`;
    const H = mk({ me: ['Commence the Endgame', 'Relentless Advance', 'Hill Giant'], op: [], op2: [] }, { cards, ai });
    H.cast('me:Relentless Advance');
    const mine = army(H, 'me')[0];
    check(`${label}: a 3/3 Army first`, !!mine && (mine.counters || {})['+1/+1'] === 3, H.bf('me'));
    H.put('me:Hill Giant', 'hand');
    H.cast('me:Commence the Endgame');
    check(`${label}: still one Army`, army(H, 'me').length === 1 && army(H, 'me')[0] === mine, H.bf('me'));
    check(`${label}: 3 more counters on it (6)`, (mine.counters || {})['+1/+1'] === 6, mine.counters);
    quiet(H, label, ['op', 'op2']);
    check(`${label}: no gaps`, !H.skips().length, H.skips());
  });
}

// The reminder text filed in place of "amass Orcs 2" (Dunland Crebain) and "amass Goblins 4" as a create_token (Fearsome Goblin Pair)
for (const ai of [true, false]) run(`Dunland Crebain (${ai ? 'AI' : 'person'})`, () => {
  const label = `Dunland Crebain (${ai ? 'AI seat' : 'person'})`;
  const H = mk({ me: ['Dunland Crebain'], op: ['Relentless Advance'], op2: [] }, { cards, ai });
  H.cast('op:Relentless Advance');
  H.cast('me:Dunland Crebain');
  const a = army(H, 'me');
  check(`${label}: one Orc Army, 2/2`, a.length === 1 && H.G('me').chars(a[0]).power === 2 && H.G('me').chars(a[0]).toughness === 2 && (a[0].def.subLc || []).includes('orc'), H.bf('me'));
  check(`${label}: op's Army untouched`, army(H, 'op').length === 1 && (army(H, 'op')[0].counters || {})['+1/+1'] === 3);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Fearsome Goblin Pair', () => {
  const label = 'Fearsome Goblin Pair dies';
  const H = mk({ me: ['Fearsome Goblin Pair', 'Relentless Advance'], op: [], op2: [] }, { cards, ai: true });
  H.cast('me:Relentless Advance');
  const mine = army(H, 'me')[0];
  const fg = H.put('me:Fearsome Goblin Pair');
  H.G('me').move(fg, 'graveyard'); H.settle();
  check(`${label}: no new Army, 4 counters on mine (7)`, army(H, 'me').length === 1 && (mine.counters || {})['+1/+1'] === 7, { bf: H.bf('me'), c: mine.counters });
  check(`${label}: the Army is also a Goblin`, require('../engine2/sim/filter').hasSub(H.G('me'), mine, 'goblin'));
  quiet(H, label, ['op', 'op2']);
});

// Royal Treatment: the Royal Role on the creature (+1/+1, ward {1}); a second Royal Role I make on it replaces the first
// (704.5y); the opponent's Role on its own creature stays
for (const ai of [true, false]) run(`Royal Treatment (${ai ? 'AI' : 'person'})`, () => {
  const label = `Royal Treatment (${ai ? 'AI seat' : 'person'})`;
  const H = mk({ me: ['Royal Treatment', 'Royal Treatment', 'Hill Giant'], op: ['Royal Treatment', 'Grizzly Bears'], op2: [] }, { cards, ai });
  const hg = H.put('me:Hill Giant'); const gb = H.put('op:Grizzly Bears');
  if (!ai) H.ans.targets = ['Hill Giant'];
  H.cast('me:Royal Treatment', { aim: 'me:Hill Giant' });
  const roles = () => H.G('me').bf.filter(o => o.def.role);
  check(`${label}: a Royal Role attached to Hill Giant`, roles().length === 1 && roles()[0].attachedTo === hg, H.bf('me'));
  check(`${label}: Hill Giant 4/4 with ward`, H.pt('me:Hill Giant') === '4/4' && H.kws('me:Hill Giant').includes('ward'), [H.pt('me:Hill Giant'), H.kws('me:Hill Giant')]);
  H.cast('op:Royal Treatment', { aim: 'op:Grizzly Bears' });
  check(`${label}: op's Bears 3/3 with its own Role`, H.pt('op:Grizzly Bears') === '3/3' && H.G('op').bf.some(o => o.def.role && o.attachedTo === gb));
  H.cast('me:Royal Treatment', { aim: 'me:Hill Giant' });
  check(`${label}: one Role stays on Hill Giant (the newest), 4/4`, roles().length === 1 && H.pt('me:Hill Giant') === '4/4', [H.bf('me'), H.pt('me:Hill Giant')]);
  check(`${label}: the older Role went to my graveyard`, names(H.G('me').you.graveyard).filter(n => n === 'Royal Treatment').length === 2, names(H.G('me').you.graveyard));
  check(`${label}: op's Role untouched`, H.pt('op:Grizzly Bears') === '3/3' && H.G('op').bf.some(o => o.def.role && o.attachedTo === gb));
  check(`${label}: op2 untouched`, !H.G('op2').bf.length && H.G('op2').you.life === 40);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});

// Hunted Horror: its opponent's two Centaurs have protection from black (the token's own text, table.js protTexts)
run('Hunted Horror', () => {
  const label = 'Hunted Horror Centaurs';
  const H = mk({ me: ['Hunted Horror'], op: [], op2: [] }, { cards, ai: true });
  H.cast('me:Hunted Horror');
  const cs = H.G('op').bf.filter(o => o.isToken), hh = H.G('me').bf.find(o => o.def.name === 'Hunted Horror');
  check(`${label}: two Centaurs for one opponent`, cs.length === 2 && !H.G('op2').bf.length && !H.G('me').bf.some(o => o.isToken), [H.bf('op'), H.bf('op2')]);
  check(`${label}: protected from the black Hunted Horror`, cs.every(c => T.protectedFrom(H.G('op'), c, hh)), cs.map(c => T.protTexts(H.G('op'), c)));
  check(`${label}: not protected from a green creature`, cs.every(c => !T.protectedFrom(H.G('op'), c, cs.find(x => x !== c))));
  check(`${label}: no gaps (protection is built)`, !H.skips().length, H.skips());
});

// Toby's Beast: "This token can't attack or block alone." (Game#attackAllBad / Table#blockAllBad, a card rule)
run('Toby', () => {
  const label = "Toby's Beast";
  const H = mk({ me: ['Toby, Beastie Befriender', 'Hill Giant'], op: ['Grizzly Bears'], op2: [] }, { cards, ai: true });
  H.cast('me:Toby, Beastie Befriender');
  const g = H.G('me'), b = g.bf.find(o => o.isToken && o.def.name === 'Beast');
  check(`${label}: a 4/4 Beast`, !!b && H.pt('me:Beast') === '4/4', H.bf('me'));
  check(`${label}: can't attack alone`, !!g.attackAllBad([b]), g.attackAllBad([b]));
  const toby = g.bf.find(o => o.def.name === 'Toby, Beastie Befriender');
  check(`${label}: can attack with another creature`, !g.attackAllBad([b, toby]), g.attackAllBad([b, toby]));
  check(`${label}: can't block alone`, !!H.t.blockAllBad(g, H.G('op'), [b]));
  check(`${label}: can block with another`, !H.t.blockAllBad(g, H.G('op'), [b, toby]));
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});

// Token words: keyword items and the rest
{
  const d = (t, kw) => tokenDef({ name: 'T88 ' + t.slice(0, 12), types: 'Creature — Spirit', pt: '1/1', abilities_text: t });
  const sp = d('trample, haste, "At the beginning of the end step, sacrifice this token."');
  check('end-step sacrifice built (Sparkspitter)', sp.keywords.has('haste') && sp.keywords.has('trample') && !sp.unmodelledText && sp.triggers.length === 1 && sp.triggers[0].a.trigger.event === 'end_step', [sp.unmodelledText, sp.triggers.length]);
  const fl = d('Flying. Whenever this token attacks, you may mill a card.');
  // (T326: "you may mill a card" is built now (rules.js compileEffect, Return of the Mole Man's Moloid): an attack trigger)
  check('keyword + attack trigger "you may mill a card": built', fl.keywords.has('flying') && !fl.unmodelledText && fl.triggers.length === 1 && fl.triggers[0].a.trigger.event === 'attack', [fl.unmodelledText, fl.triggers.length]);
  const ub = d('Flying. Whenever this token attacks, you may scry and surveil and explore twice.');
  check('keyword + unbuilt words: the words are unbuilt text', ub.keywords.has('flying') && ub.unmodelledText === 'Whenever this token attacks, you may scry and surveil and explore twice.', ub.unmodelledText);
  const pr = d('Flanking, protection from white, haste');
  // t326 (Riftmarked Knight): flanking is a token keyword now (cards.js TOKEN_KEYWORDS), nothing of these words left unbuilt
  check('flanking is a token keyword: nothing unbuilt', !pr.unmodelledText && pr.keywords.has('flanking') && pr.keywords.has('haste'), [pr.unmodelledText, [...pr.keywords.keys()]]);
  const kw = d('Flying, vigilance');
  check('keywords only: nothing unbuilt', !kw.unmodelledText && kw.keywords.has('flying') && kw.keywords.has('vigilance'));
  const tx = d("Toxic 1, this token can't block.");
  check("toxic + can't block: nothing unbuilt", !tx.unmodelledText, tx.unmodelledText);
  const et = d('Haste, When this token enters, it deals 1 damage to any target.');
  check("enters-damage built (Outlaws' Merriment)", !et.unmodelledText && et.triggers.length === 1 && et.triggers[0].a.trigger.event === 'etb', et.unmodelledText);
  const eq = d('Equipped creature gets +1/+1 and has vigilance, trample, and haste. Equip {2}');
  // T199: built now as an Equipment card's statics (cards.js tokenAbilities): +1/+1, three granted keywords, equip {2}; the token itself has none of them
  const eqS = (eq.statics || []).flatMap(r => r.a.effects || []), eqA = eq.activated || [];
  check('equipment words built: pump +1/+1 and grants vigilance, trample, haste to the equipped creature, equip {2}, none its own',
    !eq.unmodelledText && eqS.some(e => e.op === 'pump' && e.pump.p === 1 && e.pump.t === 1) && ['Vigilance', 'Trample', 'Haste'].every(k => eqS.some(e => e.op === 'grant_keyword' && e.keyword === k && /equipped creature/.test(e.target.object.text)))
      && eqA.some(r => r.a.cost && r.a.cost.mana === '{2}' && r.a.effects[0].op === 'attach') && !['vigilance', 'trample', 'haste'].some(k => eq.keywords.has(k)), [eq.unmodelledText, eqS.map(e => e.op + (e.keyword || '')), [...eq.keywords.keys()]]);
}
// Sparkspitter's Elemental is sacrificed at the end step
run('Sparkspitter', () => {
  const label = "Sparkspitter's Elemental";
  const H = mk({ me: ['Sparkspitter', 'Hill Giant'], op: [], op2: [] }, { cards, ai: true });
  const sp = H.put('me:Sparkspitter'); H.put('me:Hill Giant', 'hand');
  const g = H.G('me');
  const rec = sp.def.activated[0]; H.t.active = g; g.you.pool.push('R'); const info = g.activatable(sp, rec);
  check(`${label}: activatable`, !!info);
  if (info) { g.activate(sp, rec, info); g.you.pool.length = 0; H.settle(); }
  const e = g.bf.find(o => o.isToken);
  check(`${label}: a 3/1 Elemental with haste`, !!e && g.hasKw(e, 'haste'), H.bf('me'));
  H.turn('me', {});
  check(`${label}: gone after the end step`, !g.bf.some(o => o.isToken), H.bf('me'));
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});

// T102: Warg Rider ("At the beginning of combat on your turn, amass Orcs 2." filed as the no-Army branch + Army counters): on
// each seat, the first combat makes a 2/2 Orc Army, the second puts two more counters on it; the other seats untouched
for (const seat of ['me', 'op', 'op2']) run(`Warg Rider (${seat})`, () => {
  const label = `Warg Rider on ${seat}`;
  const H = mk({ me: ['Warg Rider'], op: ['Warg Rider'], op2: ['Warg Rider'] }, { cards, ai: true });
  H.put(`${seat}:Warg Rider`);
  const g = H.G(seat); H.t.active = g;
  g.emit('begin_combat'); H.settle();
  const a = army(H, seat);
  check(`${label}: one 2/2 Orc Army`, a.length === 1 && g.chars(a[0]).power === 2 && g.chars(a[0]).toughness === 2 && (a[0].def.subLc || []).includes('orc'), H.bf(seat));
  g.emit('begin_combat'); H.settle();
  check(`${label}: still one Army, 4/4`, army(H, seat).length === 1 && a[0] && (a[0].counters || {})['+1/+1'] === 4, a[0] && a[0].counters);
  for (const s of ['me', 'op', 'op2'].filter(s => s !== seat)) check(`${label}: ${s} has no Army`, !army(H, s).length, H.bf(s));
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});

console.log(`T88 rows: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
