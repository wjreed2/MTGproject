#!/usr/bin/env node
'use strict';
// engine2/sim: cards a Playtest vs AI deck check blocked, made to work (no DB; wired into `npm test`).
// Real rows and CardIRs live in scripts/fixtures/playtest-cards.json (snapshot form). Each block runs the card's
// real ability through the kernel, at a two- or four-seat table where opponents matter, and asserts what the card says.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/playtest-cards.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.cards.find(x => x.name === name); if (!c) throw new Error('not in playtest-cards.json: ' + name); return c; };
/** A deck of the named cards (one each, plus filler Forests) for one seat. */
const deckOf = (names, commander) => ({ name: 'T', commander: commander || 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });

/** A table of `n` seats, each with its own named cards; nothing shuffled or drawn, turn 1 of seat 0, main phase. */
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
/** Fire `obj`'s k-th triggered ability now, with `evt`, and let everything resolve. */
function fire(g, obj, k, evt) {
  const rec = obj.def.triggers[k || 0];
  const q = { src: obj, rec, evt: Object.assign({ obj, controller: 'you' }, evt || {}) };
  const ctx = g._triggerCtx(q);
  if (ctx) g._resolveTrigger(q, ctx);
  g.flush();
}
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];

console.log('Ancient Gold Dragon — tokens equal to the d20 roll');
{
  const { g, put } = pod([['Ancient Gold Dragon'], []]);
  const dr = put(g[0], 'Ancient Gold Dragon');
  const before = g[0].bf.filter(o => o.isToken).length;
  fire(g[0], dr, 0, { event: 'deal_combat_damage', amount: 7 });
  const made = g[0].bf.filter(o => o.isToken && o.def.name === 'Faerie Dragon').length - before;
  const roll = (g[0].log || []).map(l => l.text || String(l)).reverse().find(l => /rolled \d+ \(d20\)/.test(l));
  const rolled = roll ? +/rolled (\d+)/.exec(roll)[1] : null;
  check('a d20 is rolled and that many 1/1 flying Faerie Dragons are made', rolled != null && made === rolled && made >= 1 && made <= 20, { rolled, made });
  check('…and nothing is skipped', !skipsOf(g[0], 'Ancient Gold Dragon').length, skipsOf(g[0], 'Ancient Gold Dragon'));
}

console.log('Broodguard Elite — its counters go to another creature as it leaves');
{
  const { g, put } = pod([['Broodguard Elite'], []]);
  const bear = put(g[0], 'Grizzly Bears');
  const be = put(g[0], 'Broodguard Elite', 'battlefield', { withCounters: { '+1/+1': 4 } });
  check('it is on the battlefield with its four counters', be.zone === 'battlefield' && be.counters['+1/+1'] === 4, [be.zone, be.counters]);
  g[0].move(be, 'graveyard'); g[0].flush();
  check('it dies with four +1/+1 counters: the other creature gets the four', (bear.counters || {})['+1/+1'] === 4, bear.counters);
  check('…and nothing is skipped', !skipsOf(g[0], 'Broodguard Elite').length, skipsOf(g[0], 'Broodguard Elite'));
}

console.log('Curious Colossus — an opponent\'s creatures lose all abilities and are 1/1');
{
  const { g, put } = pod([['Curious Colossus'], ['Elvish Archdruid', 'Hill Giant', 'Llanowar Elves']]);
  const arch = put(g[1], 'Elvish Archdruid'), giant = put(g[1], 'Hill Giant'), elf = put(g[1], 'Llanowar Elves');
  check('before: the Archdruid pumps the other Elf (2/2) and taps for mana', g[1].chars(elf).power === 2 && g[1].sources().some(x => x.obj === arch), g[1].chars(elf));
  const cc = put(g[0], 'Curious Colossus');
  check('Curious Colossus enters: the Hill Giant is 1/1 now', g[1].chars(giant).power === 1 && g[1].chars(giant).toughness === 1, g[1].chars(giant));
  check('…the Archdruid lost its lord ability: the Elf is 1/1, not 2/2', g[1].chars(elf).power === 1, g[1].chars(elf));
  check('…and its mana ability', !g[1].sources().some(x => x.obj === arch), g[1].sources().filter(x => x.obj === arch).map(x => x.units));
  check('…the Colossus\'s own creatures are untouched', g[0].chars(cc).power === 7, g[0].chars(cc));
  check('…nothing is skipped', !skipsOf(g[0], 'Curious Colossus').length, skipsOf(g[0], 'Curious Colossus'));
  g[1].move(giant, 'hand'); g[1].flush(); g[1].move(giant, 'battlefield'); g[1].flush();
  check('a creature that leaves and comes back is a new object: 3/3 again', g[1].chars(giant).power === 3, g[1].chars(giant));
}

console.log('Kindred Judgment — choose a creature type, destroy all creatures that aren\'t of it');
{
  const { g, put } = pod([['Kindred Judgment', 'Llanowar Elves', 'Elvish Archdruid'], ['Hill Giant', 'Llanowar Elves']], { pilot: { chooseCreatureType: () => 'elf' } });
  const e0 = put(g[0], 'Llanowar Elves'), bear = put(g[0], 'Grizzly Bears');
  const giant = put(g[1], 'Hill Giant'), e1 = put(g[1], 'Llanowar Elves');
  for (let i = 0; i < 6; i++) put(g[0], 'Plains');
  const kj = ['library', 'hand'].map(z => g[0].you[z].find(x => x.def.name === 'Kindred Judgment')).find(Boolean);
  g[0].move(kj, 'hand');
  const info = g[0].castable(kj, 'hand');
  check('castable with six Plains', !!info);
  g[0].cast(kj, info); g[0].flush();
  check('the caster chose Elf: every Elf survives, on both sides', e0.zone === 'battlefield' && e1.zone === 'battlefield', [e0.zone, e1.zone]);
  check('…every other creature is destroyed, on both sides (the commander goes home)', bear.zone !== 'battlefield' && giant.zone === 'graveyard', [bear.zone, giant.zone]);
  check('…nothing is skipped', !skipsOf(g[0], 'Kindred Judgment').length, skipsOf(g[0], 'Kindred Judgment'));
}

console.log('Kagha, Shadow Archdruid — once a turn, a land or permanent spell milled this turn, from the graveyard');
{
  const { g, put } = pod([['Kagha, Shadow Archdruid', 'Llanowar Elves', 'Hill Giant'], []]);
  const me = g[0];
  put(me, 'Kagha, Shadow Archdruid');
  for (let i = 0; i < 3; i++) put(me, 'Forest');
  const old = me.you.library.find(o => o.def.name === 'Plains');
  me.move(old, 'graveyard'); old.fromLibKey = 'earlier';               // milled on an earlier turn
  const elf = me.you.library.find(o => o.def.name === 'Llanowar Elves'), forest = me.you.library.find(o => o.def.name === 'Forest');
  me.move(elf, 'graveyard'); me.move(forest, 'graveyard'); me.flush();    // milled now
  me.you.landsPlayed = 0;
  const gl = me.gyLands();
  check('a land milled this turn may be played from the graveyard; one milled earlier may not', gl.includes(forest) && !gl.includes(old), gl.map(o => o.def.name));
  const opts = me.castFromOptions().map(x => x.obj);
  check('…and a permanent spell milled this turn may be cast from there (Llanowar Elves)', opts.includes(elf), opts.map(o => o.def.name));
  me.playLand(forest);
  check('play the Forest from the graveyard: it is on the battlefield', forest.zone === 'battlefield');
  check('…that was the once this turn: no more lands or spells from the graveyard through Kagha', !me.gyLands().length && !me.castFromOptions().some(x => x.obj === elf), { lands: me.gyLands().map(o => o.def.name), spells: me.castFromOptions().map(x => x.obj.def.name) });
  check('…nothing is skipped', !skipsOf(me, 'Kagha, Shadow Archdruid').length, skipsOf(me, 'Kagha, Shadow Archdruid'));
}

console.log('Lluwen — "{2}{B/G}{B/G}{B/G}, {T}, Discard a land card": a Worm for each land card in your graveyard');
{
  const { g, put } = pod([['Lluwen, Imperfect Naturalist', 'Thranduil, the Elvenking'], []]);
  const me = g[0];
  for (let i = 0; i < 5; i++) put(me, 'Forest');
  const ll = put(me, 'Lluwen, Imperfect Naturalist');
  for (const o of me.you.hand.splice(0)) me.you.library.push(o), o.zone = 'library';
  const giant = me.you.library.find(o => o.def.name === 'Grizzly Bears') || null;
  const swamp = me.you.library.find(o => o.def.name === 'Swamp'); me.move(swamp, 'hand');
  const p1 = me.you.library.find(o => o.def.name === 'Plains'); me.move(p1, 'graveyard');
  const rec = ll.def.activated.find(r => /Worm/.test(r.a.text || ''));
  me.dirty();
  const info = me.activatable(ll, rec);
  check('activatable with a land card in hand', !!info, skipsOf(me, 'Lluwen, Imperfect Naturalist'));
  const worms0 = me.bf.filter(o => o.isToken).length;
  if (info) { me.activate(ll, rec, info); me.flush(); }
  const landsInGy = me.you.graveyard.filter(o => o.def.isLand).length;
  check('…the Swamp is discarded as the cost, then a Worm for each land card in the graveyard (the Swamp counts)', swamp.zone === 'graveyard' && landsInGy >= 2 && me.bf.filter(o => o.isToken && o.def.name === 'Worm').length - worms0 === landsInGy, { swamp: swamp.zone, landsInGy, worms: me.bf.filter(o => o.isToken).length - worms0 });
  const bear = me.you.library.find(o => o.def.name === 'Grizzly Bears'); if (bear) me.move(bear, 'hand');
  ll.tapped = false; me.dirty();
  check('…with no land card in hand, it can\'t be activated (a nonland card is no use)', !me.activatable(ll, rec));
  check('…nothing is skipped', !skipsOf(me, 'Lluwen, Imperfect Naturalist').length, skipsOf(me, 'Lluwen, Imperfect Naturalist'));
}

console.log('Thranduil, the Elvenking — has the activated abilities of Elf cards in your graveyard (Lluwen\'s, with its discard cost)');
{
  const { g, put } = pod([['Lluwen, Imperfect Naturalist', 'Thranduil, the Elvenking'], []]);
  const me = g[0];
  for (let i = 0; i < 6; i++) put(me, 'Forest');
  const th = put(me, 'Thranduil, the Elvenking');
  const ll = ['library', 'hand'].map(z => me.you[z].find(o => o.def.name === 'Lluwen, Imperfect Naturalist')).find(Boolean); me.move(ll, 'graveyard');
  for (const o of me.you.hand.filter(o => !o.def.isLand)) { me.you.hand.splice(me.you.hand.indexOf(o), 1); me.you.library.push(o); o.zone = 'library'; }
  const sw = me.you.library.find(o => o.def.name === 'Swamp'); me.move(sw, 'hand');
  me.dirty();
  const recs = me.grantedAbilities(th).filter(r => /Worm/.test(r.a.text || ''));
  check('with Lluwen in the graveyard, Thranduil has her Worm ability', recs.length === 1 && recs[0].from === 'Lluwen, Imperfect Naturalist', me.grantedAbilities(th).map(r => r.a.text));
  const inf = recs[0] && me.activatable(th, recs[0]);
  const worms0 = me.bf.filter(o => o.isToken).length;
  if (inf) { me.activate(th, recs[0], inf); me.flush(); }
  check('…activated: the Swamp is discarded as its cost and Worms come', !!inf && sw.zone === 'graveyard' && me.bf.filter(o => o.isToken && o.def.name === 'Worm').length > worms0, { inf: !!inf, sw: sw.zone, skips: skipsOf(me, 'Thranduil, the Elvenking') });
}

console.log('Selfless Safewright — choose a creature type; other permanents of it gain hexproof and indestructible');
{
  const { g, put } = pod([['Selfless Safewright', 'Llanowar Elves', 'Hill Giant'], []], { pilot: { chooseCreatureType: () => 'elf' } });
  const me = g[0];
  const elf = put(me, 'Llanowar Elves'), giant = put(me, 'Hill Giant');
  const sw = put(me, 'Selfless Safewright');
  check('Elf chosen: the Llanowar Elves gains hexproof and indestructible', me.hasKw(elf, 'hexproof') && me.hasKw(elf, 'indestructible'), [...me.chars(elf).keywords]);
  check('…the Hill Giant (a Giant) does not', !me.hasKw(giant, 'hexproof') && !me.hasKw(giant, 'indestructible'));
  check('…nothing is skipped', !skipsOf(me, 'Selfless Safewright').length, skipsOf(me, 'Selfless Safewright'));
}

/** Cast `name` from `who`'s hand now (moved there first), with the lands given put onto the battlefield. */
function castNow(g, put, name, lands) {
  for (const l of lands || []) put(g, l);
  const o = ['library', 'hand', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name)).find(Boolean);
  g.move(o, 'hand');
  const info = g.castable(o, 'hand');
  if (!info) return null;
  g.cast(o, info); g.flush();
  return o;
}

console.log('Fake Your Own Death — the creature gains a dies trigger until end of turn: back tapped, and a Treasure');
{
  const { g, put } = pod([['Fake Your Own Death', 'Hill Giant'], ['Lightning Bolt']]);
  const me = g[0];
  const giant = put(me, 'Hill Giant');
  const fy = castNow(me, put, 'Fake Your Own Death', ['Swamp', 'Swamp']);
  check('cast on the Hill Giant: 5/3 until end of turn, and it has the trigger', !!fy && me.chars(giant).power === 5 && (giant.gained || []).length === 1, { cast: !!fy, ch: me.chars(giant), gained: giant.gained && giant.gained.length });
  const tr0 = me.bf.filter(o => o.isToken && /Treasure/.test(o.def.name)).length;
  me.move(giant, 'graveyard'); me.flush();
  check('…it dies: it returns to the battlefield tapped', giant.zone === 'battlefield' && giant.tapped, { zone: giant.zone, tapped: giant.tapped });
  check('…and its controller creates a Treasure', me.bf.filter(o => o.isToken && /Treasure/.test(o.def.name)).length === tr0 + 1);
  check('…a new object: the trigger is gone, and so is the +2/+0', !(giant.gained || []).some(k => k.entry === giant.bfEntries) && me.chars(giant).power === 3, { ch: me.chars(giant) });
  check('…nothing is skipped', !skipsOf(me, 'Fake Your Own Death').length && !skipsOf(me, 'Hill Giant').length, skipsOf(me, 'Fake Your Own Death').concat(skipsOf(me, 'Hill Giant')));
}
{
  const { g, put } = pod([['Fake Your Own Death', 'Hill Giant'], []]);
  const me = g[0];
  const giant = put(me, 'Hill Giant');
  castNow(me, put, 'Fake Your Own Death', ['Swamp', 'Swamp']);
  me.table.round++; if (me.table.turnId) me.turnKey = 'later';
  const later = me.table.turnId();
  giant.gained.forEach(k => { k.until = 'some earlier turn'; });
  me.move(giant, 'graveyard'); me.flush();
  check('Fake Your Own Death: after the turn it ends, a death is a death', giant.zone === 'graveyard', giant.zone);
}

console.log('Swarmyard Massacre — two Squirrels, then -1/-1 per Insect/Rat/Spider/Squirrel to each creature that is none of those');
{
  const { g, put } = pod([['Swarmyard Massacre', 'Giant Spider', 'Hill Giant'], ['Llanowar Elves', 'Hill Giant']]);
  const me = g[0];
  const spider = put(me, 'Giant Spider'), giant = put(me, 'Hill Giant');
  const elf = put(g[1], 'Llanowar Elves'), giant1 = put(g[1], 'Hill Giant');
  castNow(me, put, 'Swarmyard Massacre', ['Swamp', 'Swamp', 'Swamp', 'Forest', 'Forest']);
  const sq = me.bf.filter(o => o.isToken && o.def.subLc.includes('squirrel'));
  check('two Squirrel tokens', sq.length === 2, sq.length);
  check('…the Spider and the Squirrels are spared', spider.zone === 'battlefield' && me.chars(spider).power === 2 && sq.every(o => me.chars(o).power === 1), me.chars(spider));
  check('…three of them (Spider + two Squirrels): the Elves die, both Hill Giants are 0/0 and die', elf.zone !== 'battlefield' && giant.zone !== 'battlefield' && giant1.zone !== 'battlefield', [elf.zone, giant.zone, giant1.zone]);
  check('…nothing is skipped', !skipsOf(me, 'Swarmyard Massacre').length, skipsOf(me, 'Swarmyard Massacre'));
}

console.log('Clackbridge Troll — at combat, any opponent may sacrifice a creature: if one does, the Troll taps, you gain 3 and draw');
{
  const { g, put } = pod([['Clackbridge Troll'], ['Hill Giant'], []]);
  const me = g[0];
  const tr = put(me, 'Clackbridge Troll');
  const goats = g[1].bf.filter(o => o.isToken && /goat/i.test(o.def.name)).length + g[2].bf.filter(o => o.isToken && /goat/i.test(o.def.name)).length;
  check('it enters: a target opponent gets three 0/1 Goats', goats === 3, goats);
  const holder = g[1].bf.some(o => /goat/i.test(o.def.name)) ? g[1] : g[2];
  const life0 = me.you.life, hand0 = me.you.hand.length, goats0 = holder.bf.filter(o => /goat/i.test(o.def.name)).length;
  const rec = tr.def.triggers.findIndex(r => r.a.trigger.event === 'begin_combat');
  fire(me, tr, rec, { event: 'begin_combat' });
  check('…at combat the player with Goats sacrifices one (a token it can spare)', holder.bf.filter(o => /goat/i.test(o.def.name)).length === goats0 - 1, holder.bf.filter(o => /goat/i.test(o.def.name)).length);
  check('…so the Troll is tapped, its controller gains 3 life and draws a card', tr.tapped && me.you.life === life0 + 3 && me.you.hand.length === hand0 + 1, { tapped: tr.tapped, life: me.you.life - life0, drew: me.you.hand.length - hand0 });
  check('…nothing is skipped', !skipsOf(me, 'Clackbridge Troll').length, skipsOf(me, 'Clackbridge Troll'));
}
{
  const { g, put } = pod([['Clackbridge Troll'], ['Hill Giant'], []]);
  const me = g[0];
  const tr = put(me, 'Clackbridge Troll');
  for (const p of [g[1], g[2]]) for (const o of p.bf.filter(x => x.isToken)) p.move(o, 'graveyard');
  put(g[1], 'Hill Giant');
  const life0 = me.you.life;
  fire(me, tr, tr.def.triggers.findIndex(r => r.a.trigger.event === 'begin_combat'), { event: 'begin_combat' });
  check('Clackbridge Troll: an opponent with only a Hill Giant keeps it: the Troll stays untapped, no life', !tr.tapped && me.you.life === life0 && g[1].bf.some(o => o.def.name === 'Hill Giant'));
}

console.log('Gemstone Caverns — not the starting player: begin the game with it (a luck counter), exile a card from hand');
{
  const fxA = deckOf(['Gemstone Caverns', 'Hill Giant']), fxB = deckOf(['Gemstone Caverns']);
  const seats = [fxA, fxB].map((fx, i) => ({ deck: sim.loadDeck(fx), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const g of t.games) {                                   // both open with Gemstone Caverns in hand
    const gc = g.you.library.find(o => o.def.name === 'Gemstone Caverns'); g.move(gc, 'hand');
    g.draw(6, { silent: true });
  }
  const [a, b] = t.games;
  const handB = b.you.hand.length;
  a.openingHandActions(true); b.openingHandActions(false);
  const gcA = a.bf.find(o => o.def.name === 'Gemstone Caverns'), gcB = b.bf.find(o => o.def.name === 'Gemstone Caverns');
  check('the starting player keeps it in hand', !gcA && a.you.hand.some(o => o.def.name === 'Gemstone Caverns'));
  check('the other player begins with it on the battlefield, with a luck counter', !!gcB && (gcB.counters || {}).luck === 1, gcB && gcB.counters);
  check('…and exiles a card from hand (one fewer besides the Caverns)', b.you.hand.length === handB - 2 && b.you.exile.length === 1, { hand: b.you.hand.length, was: handB, exile: b.you.exile.length });
  b.dirty();
  const src = b.sources().find(x => x.obj === gcB);
  check('…with the luck counter it taps for one mana of any colour of the deck (green here), not {C}', !!src && src.units.length === 1 && src.units[0] !== 'C' && src.units[0].includes('G'), src && src.units);
  check('…nothing is skipped', !skipsOf(b, 'Gemstone Caverns').length, skipsOf(b, 'Gemstone Caverns'));
}

console.log('Necrodominance — your cards are exiled instead of going to the graveyard; pay life at end step, draw that many; hand size five');
{
  const { g, put } = pod([['Necrodominance', 'Hill Giant', 'Lightning Bolt'], ['Hill Giant']]);
  const me = g[0];
  put(me, 'Necrodominance');
  const giant = put(me, 'Hill Giant');
  me.move(giant, 'graveyard'); me.flush();
  check('its controller\'s creature that would die is exiled instead', giant.zone === 'exile', giant.zone);
  const bolt = me.you.library.find(o => o.def.name === 'Lightning Bolt'); me.move(bolt, 'hand'); me.discard(bolt);
  check('…a discarded card too', bolt.zone === 'exile', bolt.zone);
  const theirs = put(g[1], 'Hill Giant'); g[1].move(theirs, 'graveyard'); g[1].flush();
  check('…an opponent\'s creature still goes to its graveyard', theirs.zone === 'graveyard', theirs.zone);
  check('…maximum hand size five', me.maxHandSize() === 5 && g[1].maxHandSize() === 7);
  me.you.hand.length = 0;
  const life0 = me.you.life, nd = me.bf.find(o => o.def.name === 'Necrodominance');
  fire(me, nd, nd.def.triggers.findIndex(r => r.a.trigger.event === 'end_step'), { event: 'end_step' });
  const paid = life0 - me.you.life;
  check('end step with an empty hand at 40 life: pays 5 life and draws 5 (fills the hand to five)', paid === 5 && me.you.hand.length === 5, { paid, hand: me.you.hand.length });
  check('…nothing is skipped', !skipsOf(me, 'Necrodominance').length, skipsOf(me, 'Necrodominance'));
}

console.log('Crippling Fear — choose a creature type; creatures not of it get -3/-3');
{
  let asked = 0;
  const { g, put } = pod([['Crippling Fear', 'Llanowar Elves', 'Hill Giant'], ['Hill Giant', 'Elvish Archdruid']], { pilot: { chooseCreatureType: () => { asked++; return 'elf'; } } });
  const me = g[0];
  const elf = put(me, 'Llanowar Elves'), giant = put(me, 'Hill Giant'), giant1 = put(g[1], 'Hill Giant'), arch = put(g[1], 'Elvish Archdruid');
  castNow(me, put, 'Crippling Fear', ['Swamp', 'Swamp', 'Swamp', 'Swamp']);
  check('the type is chosen as it resolves (asked once): Elf', asked === 1, asked);
  check('…both Hill Giants are 0/0 and die; the Elves stay', giant.zone !== 'battlefield' && giant1.zone !== 'battlefield' && elf.zone === 'battlefield' && arch.zone === 'battlefield', [giant.zone, giant1.zone, elf.zone, arch.zone]);
  check('…nothing is skipped', !skipsOf(me, 'Crippling Fear').length, skipsOf(me, 'Crippling Fear'));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
