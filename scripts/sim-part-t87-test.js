#!/usr/bin/env node
'use strict';
// T87 (12 Dec): token abilities engine2/sim/cards.js tokenAbilities used to leave unbuilt (the token then skipped its text in
// play; the card lock's tokenTextGaps flags such cards), each played on the three-seat harness (scripts/sim-seat-harness.js):
//   Blood with its full text   "{1}, {T}, Discard a card, Sacrifice this token: Draw a card." (Bloodtithe Harvester)
//   Junk                       "{T}, Sacrifice this token: Exile the top card of your library. You may play that card this turn.
//                              Activate only as a sorcery." (Boomer Scrapper)
//   hexproof token             TOKEN_KEYWORDS (Deeproot Waters' Merfolk)
//   Pilot                      "This token crews Vehicles as though its power were 2 greater." (Shorikai + Reckoner Bankbuster)
//   Mutagen                    "{1}, {T}, Sacrifice this token: Put a +1/+1 counter on target creature. Activate only as a sorcery."
//   Mercenary                  "{T}: Target creature you control gets +1/+0 until end of turn. Activate only as a sorcery."
//   Munitions                  "When this token leaves the battlefield, it deals 2 damage to any target."
//   Fish                       "This token can't be blocked." (Sleep with the Fishes)
// Card rows: fixtures/parts/t87-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t87-cards.json').cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const names = xs => xs.map(o => o.def.name);
const tok = (H, seat, name) => H.G(seat).bf.find(o => o.isToken && o.def.name === name);
const actTok = (H, seat, o, opts) => { const g = H.G(seat); opts = opts || {}; const was = H.t.active; H.t.active = opts.turn ? H.G(opts.turn) : g; if (opts.aim) H.aim(g, opts.aim);
  for (const m of opts.pool || []) g.you.pool.push(m); const rec = o.def.activated[0]; const info = rec && g.activatable(o, rec);
  if (!info) { g.you.pool.length = 0; H.t.active = was; return null; } g.activate(o, rec, info); g.you.pool.length = 0; H.settle(); H.t.active = was; return true; };
const untouched = (H, label) => { for (const s of ['op', 'op2']) check(`${label}: ${s} untouched`, !H.G(s).you.graveyard.length && H.G(s).you.life === 40, { gy: names(H.G(s).you.graveyard), life: H.G(s).you.life }); };
const run = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };

// Blood (full text in the data): discard a card, draw a card, the token is gone; nothing without a card to discard
for (const ai of [true, false]) run(`Blood (${ai ? 'AI' : 'person'})`, () => {
  const label = `Blood token (${ai ? 'AI seat' : 'person'})`;
  const H = mk({ me: ['Bloodtithe Harvester', 'Hill Giant', 'Savannah Lions'], op: [], op2: [] }, { cards, ai });
  H.put('me:Bloodtithe Harvester');
  const g = H.G('me'), b = tok(H, 'me', 'Blood');
  check(`${label}: a Blood token`, !!b, H.bf('me'));
  check(`${label}: the Blood has its ability`, b && b.def.activated.length === 1 && !b.def.unmodelledText, b && b.def.text);
  check(`${label}: no hand card, no activation`, actTok(H, 'me', b, { pool: ['C'] }) === null && !!tok(H, 'me', 'Blood'));
  H.put('me:Hill Giant', 'hand'); if (!ai) H.ans.cards = ['Hill Giant'];
  const hand0 = g.you.hand.length, lib0 = g.you.library.length;
  check(`${label}: activated with {1}`, actTok(H, 'me', b, { pool: ['C'] }) === true);
  check(`${label}: Hill Giant discarded`, names(g.you.graveyard).includes('Hill Giant'), names(g.you.graveyard));
  check(`${label}: drew one card (hand size kept)`, g.you.hand.length === hand0 && g.you.library.length === lib0 - 1, { hand: g.you.hand.length, hand0 });
  check(`${label}: the Blood is gone`, !tok(H, 'me', 'Blood'), H.bf('me'));
  check(`${label}: no gaps`, !H.skips().length, H.skips());
  untouched(H, label);
});

// Junk: exile the top card, it may be played this turn; only as a sorcery
for (const ai of [true, false]) run(`Junk (${ai ? 'AI' : 'person'})`, () => {
  const label = `Junk token (${ai ? 'AI seat' : 'person'})`;
  const H = mk({ me: ['Boomer Scrapper', 'Savannah Lions'], op: [], op2: [] }, { cards, ai });
  H.put('me:Boomer Scrapper');
  const g = H.G('me'), j = tok(H, 'me', 'Junk');
  check(`${label}: a Junk token and 1 life lost`, !!j && g.you.life === 39, { bf: H.bf('me'), life: g.you.life });
  check(`${label}: not at instant speed (an opponent's turn)`, actTok(H, 'me', j, { turn: 'op' }) === null && !!tok(H, 'me', 'Junk'));
  const lions = H.find('me:Savannah Lions', ['library']); g.you.library = [lions].concat(g.you.library.filter(o => o !== lions));
  check(`${label}: activated in my main phase`, actTok(H, 'me', j) === true);
  check(`${label}: Savannah Lions exiled`, lions.zone === 'exile', lions.zone);
  check(`${label}: the Junk is gone`, !tok(H, 'me', 'Junk'), H.bf('me'));
  check(`${label}: Scrapper got a +1/+1 counter (a token left)`, H.ctr('me:Boomer Scrapper') === 1, H.ctr('me:Boomer Scrapper'));
  g.you.pool.push('W');
  const info = g.castable(lions, 'exile');
  check(`${label}: Savannah Lions castable from exile this turn`, !!info);
  if (info) { g.cast(lions, info); g.you.pool.length = 0; H.settle(); check(`${label}: Savannah Lions cast`, !!H.ref('me:Savannah Lions').o, H.bf('me')); }
  check(`${label}: no gaps`, !H.skips().length, H.skips());
  untouched(H, label);
});

// Merfolk with hexproof: an opponent's Lightning Bolt can't target it
run('Deeproot Waters', () => {
  const label = 'Deeproot Waters Merfolk (hexproof)';
  const H = mk({ me: ['Deeproot Waters', 'Silvergill Adept'], op: ['Lightning Bolt'], op2: [] }, { cards, ai: true });
  H.put('me:Deeproot Waters'); H.cast('me:Silvergill Adept');
  const m = tok(H, 'me', 'Merfolk');
  check(`${label}: a Merfolk token`, !!m, H.bf('me'));
  check(`${label}: it has hexproof`, m && (m.home || H.G('me')).hasKw(m, 'hexproof'), m && H.kws('me:Merfolk'));
  H.cast('op:Lightning Bolt', { aim: m });
  check(`${label}: the opponent's Bolt did not kill it`, !!tok(H, 'me', 'Merfolk') && !(tok(H, 'me', 'Merfolk').damage), H.bf('me'));
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});

// Pilot: crews Vehicles as though its power were 2 greater (a 1/1 crews Crew 3 alone)
run('Pilot', () => {
  const label = 'Shorikai Pilot crews Reckoner Bankbuster (crew 3)';
  const H = mk({ me: ['Shorikai, Genesis Engine', 'Reckoner Bankbuster', 'Savannah Lions'], op: [], op2: [] }, { cards, ai: true });
  H.put('me:Shorikai, Genesis Engine'); H.put('me:Reckoner Bankbuster');
  H.activate('me:Shorikai, Genesis Engine', 0, { pool: ['C'] });
  const g = H.G('me'), p = tok(H, 'me', 'Pilot'), bb = H.ref('me:Reckoner Bankbuster').o;
  check(`${label}: a Pilot token`, !!p, H.bf('me'));
  check(`${label}: it crews with 3`, p && g.crewPower(p) === 3, p && g.crewPower(p));
  check(`${label}: it crews the Bankbuster alone`, p && g.crew(bb, [p]) !== false && g.isCreature(bb), bb && g.isCreature(bb));
  check(`${label}: no gaps`, !H.skips().length, H.skips());
  untouched(H, label);
});

// Mutagen (Ooze Spill): +1/+1 counter on target creature, only as a sorcery
run('Mutagen', () => {
  const label = 'Ooze Spill Mutagen';
  const H = mk({ me: ['Ooze Spill', 'Savannah Lions'], op: ['Lightning Bolt'], op2: [] }, { cards, ai: true });
  H.put('me:Savannah Lions');
  H.respondWith('me', 'Ooze Spill');
  H.cast('op:Lightning Bolt', { aim: 'player:me' });
  const g = H.G('me'), mu = tok(H, 'me', 'Mutagen');
  check(`${label}: the Bolt was countered`, g.you.life === 40, g.you.life);
  check(`${label}: a Mutagen token`, !!mu, H.bf('me'));
  H.resp = {};
  check(`${label}: not on an opponent's turn`, actTok(H, 'me', mu, { pool: ['C'], turn: 'op', aim: 'me:Savannah Lions' }) === null);
  check(`${label}: activated`, actTok(H, 'me', mu, { pool: ['C'], aim: 'me:Savannah Lions' }) === true);
  check(`${label}: Savannah Lions got a +1/+1 counter`, H.ctr('me:Savannah Lions') === 1 && H.pt('me:Savannah Lions') === '3/2', H.pt('me:Savannah Lions'));
  check(`${label}: the Mutagen is gone`, !tok(H, 'me', 'Mutagen'), H.bf('me'));
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});

// Mercenary (Angelic Sell-Sword): {T}: target creature you control gets +1/+0 until end of turn
run('Mercenary', () => {
  const label = 'Angelic Sell-Sword Mercenary';
  const H = mk({ me: ['Angelic Sell-Sword', 'Savannah Lions'], op: ['Hill Giant'], op2: [] }, { cards, ai: true });
  H.put('me:Savannah Lions'); H.put('op:Hill Giant'); H.put('me:Angelic Sell-Sword');
  const me = tok(H, 'me', 'Mercenary');
  check(`${label}: a Mercenary token`, !!me, H.bf('me'));
  me.sick = false;
  check(`${label}: activated`, actTok(H, 'me', me, { aim: 'me:Savannah Lions' }) === true);
  check(`${label}: Savannah Lions is 3/1`, H.pt('me:Savannah Lions') === '3/1', H.pt('me:Savannah Lions'));
  check(`${label}: the opponent's creature untouched`, H.pt('op:Hill Giant') === '3/3', H.pt('op:Hill Giant'));
  check(`${label}: the Mercenary is tapped`, me.tapped);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});

// Munitions (Weapons Manufacturing): when it leaves the battlefield, 2 damage to any target
run('Munitions', () => {
  const label = 'Weapons Manufacturing Munitions';
  const H = mk({ me: ['Weapons Manufacturing', 'Ornithopter'], op: [], op2: [] }, { cards, ai: true });
  H.put('me:Weapons Manufacturing'); H.put('me:Ornithopter');
  const g = H.G('me'), mu = tok(H, 'me', 'Munitions');
  check(`${label}: a Munitions token`, !!mu, H.bf('me'));
  g.destroy(mu); H.settle();
  const lost = 80 - H.G('op').you.life - H.G('op2').you.life;
  check(`${label}: it left and dealt 2 damage to an opponent`, !tok(H, 'me', 'Munitions') && lost === 2 && g.you.life === 40, H.life());
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});

// Fish (Sleep with the Fishes): can't be blocked
run('Fish', () => {
  const label = "Sleep with the Fishes Fish (can't be blocked)";
  const H = mk({ me: ['Sleep with the Fishes'], op: ['Hill Giant', 'Savannah Lions'], op2: [] }, { cards, ai: true });
  H.put('op:Hill Giant'); H.put('op:Savannah Lions');
  H.cast('me:Sleep with the Fishes', { aim: 'op:Hill Giant' });
  const f = tok(H, 'me', 'Fish');
  check(`${label}: a Fish token`, !!f, H.bf('me'));
  check(`${label}: Hill Giant tapped`, H.ref('op:Hill Giant').o.tapped);
  f.sick = false;
  H.turn('me', { attack: [['me:Fish', 'op']] }, { op: { blocks: { 'op:Savannah Lions': 'me:Fish' } } });
  check(`${label}: unblocked, 1 damage to the opponent`, H.G('op').you.life === 39 && !!tok(H, 'me', 'Fish'), H.life());
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});

// From Under the Floorboards: the token words "enters tapped" (read/create_token.js rd.tapped), both the cast and the madness branch
run('Floorboards', () => {
  const label = 'From Under the Floorboards';
  const H = mk({ me: ['From Under the Floorboards'], op: [], op2: [] }, { cards, ai: true });
  H.cast('me:From Under the Floorboards');
  const z = H.G('me').bf.filter(o => o.isToken && o.def.name === 'Zombie');
  check(`${label}: three tapped 2/2 Zombies, 3 life`, z.length === 3 && z.every(o => o.tapped) && H.G('me').you.life === 43, { bf: H.bf('me'), life: H.G('me').you.life });
  check(`${label}: no gaps`, !H.skips().length, H.skips());
  const rd = require('../engine2/sim/read/create_token');
  const effs = []; const walk = es => { for (const e of es || []) { if (!e) continue; if (e.op === 'create_token') effs.push(e); walk(e.sub); walk([].concat(e.then || [])); walk([].concat(e.else || [])); } };
  for (const a of H.def('From Under the Floorboards').abilities) walk(a.effects);
  check(`${label}: every create (the madness X one too) is tapped`, effs.length >= 2 && effs.every(e => rd.read(e, {}, null).tapped), effs.map(e => e.rd && e.rd.tapped));
  untouched(H, label);
});

// Firebender Ascension: its Soldier has firebending 1 ({R} when it attacks)
run('Firebending token', () => {
  const label = 'Firebender Ascension Soldier';
  const H = mk({ me: ['Firebender Ascension'], op: [], op2: [] }, { cards, ai: true });
  H.put('me:Firebender Ascension');
  const s = tok(H, 'me', 'Soldier');
  check(`${label}: a Soldier with firebending`, !!s && (s.home || H.G('me')).hasKw(s, 'firebending') && !s.def.unmodelledText, s && H.kws('me:Soldier'));
  check(`${label}: firebending 1`, s && JSON.stringify(H.G('me').kwParams(s, 'firebending')) === '[1]', s && H.G('me').kwParams(s, 'firebending'));
  s.sick = false;
  H.turn('me', { attack: [['me:Soldier', 'op']] });
  check(`${label}: attacked, 2 damage`, H.G('op').you.life === 38, H.life());
  check(`${label}: firebending added {R}`, H.log(/firebending 1: add \{R\}/).length === 1, H.log(/firebend/));
});

console.log(`\nsim-part-t87: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
