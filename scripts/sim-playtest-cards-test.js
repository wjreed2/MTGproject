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
/** A deck of the named cards (one each, "Name x2" for two, plus filler basics) for one seat. */
const deckOf = (names, commander) => ({ name: 'T', commander: commander || 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });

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

console.log('Jyoti\'s cards');
{
  // Myth Unbound: the commander costs {1} less for each time it has been cast from the command zone.
  const { g, put } = pod([['Myth Unbound', 'Hill Giant'], []]);
  const me = g[0];
  put(me, 'Myth Unbound');
  me.you.commanderCasts = 2;
  const cmd = me.you.command[0] || me.you.library.find(o => o.isCommander);
  const c = cmd && me.spellCost(cmd, 'command');
  check('Myth Unbound: cast twice before, the tax {4} is cut by {2}: the commander costs {2}{G}+{2} - 2 = {2}{G}', !!c && c.generic === 3 && c.pips.length === 1 && !skipsOf(me, 'Myth Unbound').length, { c, skips: skipsOf(me, 'Myth Unbound') });
}
{
  // Chart a Course: no discard if you attacked this turn.
  const { g, put } = pod([['Chart a Course', 'Hill Giant'], []]);
  const me = g[0];
  me.you.hand.length = 0; me.attackedThisTurn = true;
  castNow(me, put, 'Chart a Course', ['Island', 'Island']);
  check('Chart a Course after attacking: draw two, discard none', me.you.hand.length === 2 && !skipsOf(me, 'Chart a Course').length, { hand: me.you.hand.length, skips: skipsOf(me, 'Chart a Course') });
  const { g: g2, put: put2 } = pod([['Chart a Course', 'Hill Giant'], []]);
  g2[0].you.hand.length = 0; g2[0].attackedThisTurn = false;
  castNow(g2[0], put2, 'Chart a Course', ['Island', 'Island']);
  check('…without attacking: draw two, discard one', g2[0].you.hand.length === 1, g2[0].you.hand.length);
}
{
  // Ledger Shredder: connives whenever any player casts their second spell in a turn.
  const { g, put } = pod([['Ledger Shredder'], ['Lightning Bolt', 'Chart a Course']]);
  const ls = put(g[0], 'Ledger Shredder');
  const hand0 = g[0].you.hand.length;
  const rec = ls.def.triggers.findIndex(r => r.a.trigger.event === 'cast_spell');
  fire(g[0], ls, rec, { event: 'cast_spell', controller: 'opp', index: 1 });
  check('Ledger Shredder: an opponent\'s first spell does nothing', g[0].you.hand.length === hand0 && !skipsOf(g[0], 'Ledger Shredder').length, skipsOf(g[0], 'Ledger Shredder'));
  g[0].you.hand.push(...g[0].you.library.splice(0, 1).map(o => (o.zone = 'hand', o)));
  const h1 = g[0].you.hand.length;
  fire(g[0], ls, rec, { event: 'cast_spell', controller: 'opp', index: 2 });
  check('…their second: it connives (draw, then discard: the hand size is the same)', g[0].you.hand.length === h1 && g[0].you.graveyard.length >= 1, { h1, now: g[0].you.hand.length, gy: g[0].you.graveyard.length });
  const gone = g[0].you.graveyard[g[0].you.graveyard.length - 1], ctr = (ls.counters || {})['+1/+1'] || 0;
  check('…a +1/+1 counter exactly when the discarded card is not a land', ctr === (gone && !gone.def.types.has('land') ? 1 : 0) && !skipsOf(g[0], 'Ledger Shredder').length, { gone: gone && gone.def.name, ctr, skips: skipsOf(g[0], 'Ledger Shredder') });
  // a nonland card for certain: only a Hill Giant in hand
  const { g: g2, put: put2 } = pod([['Ledger Shredder', 'Hill Giant'], []]);
  const ls2 = put2(g2[0], 'Ledger Shredder');
  g2[0].you.hand.length = 0; put2(g2[0], 'Hill Giant', 'hand');
  g2[0].you.library.unshift(g2[0].you.hand.pop()); g2[0].you.library[0].zone = 'library';
  fire(g2[0], ls2, rec, { event: 'cast_spell', controller: 'opp', index: 2 });
  check('…it draws the Hill Giant and discards it: a +1/+1 counter', ((ls2.counters || {})['+1/+1'] || 0) === 1, ls2.counters);
}
{
  // Splash Portal: blink one of your creatures; draw if it's a Bird, Frog, Otter or Rat.
  const { g, put } = pod([['Splash Portal', 'Ornithopter', 'Hill Giant'], []]);
  const me = g[0];
  const bird = put(me, 'Ornithopter');
  me.you.hand.length = 0;
  const giant = put(me, 'Hill Giant');
  me.pilot.chooseCreatures = (gg, cands) => [cands.find(o => o.def.name === 'Hill Giant')];
  castNow(me, put, 'Splash Portal', ['Island', 'Island']);
  check('Splash Portal on a Hill Giant: blinked, no card (not a Bird/Frog/Otter/Rat)', giant.zone === 'battlefield' && me.you.hand.length === 0 && !skipsOf(me, 'Splash Portal').length, { hand: me.you.hand.length, skips: skipsOf(me, 'Splash Portal') });
}
{
  // Signature Slam: +1/+1 counter on yours, then each modified creature you control deals its power to a creature you don't control.
  const { g, put } = pod([['Signature Slam', 'Hill Giant', 'Llanowar Elves'], ['Hill Giant', 'Grizzly Bears']]);
  const me = g[0];
  const giant = put(me, 'Hill Giant'); put(me, 'Llanowar Elves');
  const theirs = put(g[1], 'Hill Giant');
  castNow(me, put, 'Signature Slam', ['Forest', 'Forest']);
  check('Signature Slam: the Hill Giant gets a counter (4/4) and its 4 damage kills their Hill Giant', (giant.counters || {})['+1/+1'] === 1 && theirs.zone !== 'battlefield' && !skipsOf(me, 'Signature Slam').length, { c: giant.counters, theirs: theirs.zone, skips: skipsOf(me, 'Signature Slam') });
}
{
  // Bonny Pall: whenever you attack, draw, then you may put a land from hand or graveyard onto the battlefield.
  const { g, put } = pod([['Bonny Pall, Clearcutter'], []]);
  const me = g[0];
  put(me, 'Plains'); put(me, 'Plains');
  const bp = put(me, 'Bonny Pall, Clearcutter');
  const beau = me.bf.find(o => o.isToken && /Beau/.test(o.def.name));
  check('Bonny Pall makes Beau, as big as your lands (two: a 2/2)', !!beau && me.chars(beau).power === 2 && me.chars(beau).toughness === 2, beau && me.chars(beau));
  put(me, 'Plains');
  check('…a third land: Beau is 3/3', !!beau && me.chars(beau).power === 3);
  const gyLand = me.you.library.find(o => o.def.name === 'Plains'); me.move(gyLand, 'graveyard');
  const lands0 = me.bf.filter(o => o.def.isLand).length;
  fire(me, bp, bp.def.triggers.findIndex(r => r.a.trigger.event === 'attack'), { event: 'attack' });
  check('…you attack: a land comes onto the battlefield (from the graveyard first)', me.bf.filter(o => o.def.isLand).length === lands0 + 1 && gyLand.zone === 'battlefield' && !skipsOf(me, 'Bonny Pall, Clearcutter').length, { lands: me.bf.filter(o => o.def.isLand).length - lands0, skips: skipsOf(me, 'Bonny Pall, Clearcutter') });
}
{
  // Conjurer's Closet: at your end step, blink a creature you control.
  const { g, put } = pod([['Conjurer\'s Closet', 'Mulldrifter'], []]);
  const me = g[0];
  const cc = put(me, 'Conjurer\'s Closet'), md = put(me, 'Mulldrifter');
  const hand0 = me.you.hand.length, entries0 = md.bfEntries;
  fire(me, cc, 0, { event: 'end_step' });
  check('Conjurer\'s Closet: the Mulldrifter is blinked (a new entry) and draws two again', md.zone === 'battlefield' && md.bfEntries === entries0 + 1 && me.you.hand.length === hand0 + 2 && !skipsOf(me, 'Conjurer\'s Closet').length, { zone: md.zone, e: [entries0, md.bfEntries], drew: me.you.hand.length - hand0, skips: skipsOf(me, 'Conjurer\'s Closet') });
}
{
  // Imprisoned in the Moon on an opponent's creature: a colorless land that taps for {C}, nothing else.
  const { g, put } = pod([['Imprisoned in the Moon'], ['Elvish Archdruid', 'Llanowar Elves']]);
  const me = g[0];
  const arch = put(g[1], 'Elvish Archdruid'), elf = put(g[1], 'Llanowar Elves');
  castNow(me, put, 'Imprisoned in the Moon', ['Island', 'Island', 'Island']);
  const victim = [arch, elf].find(o => o.neutered);
  check('Imprisoned in the Moon goes on an opponent\'s creature: it is no longer a creature', !!victim && !g[1].isCreature(victim), { arch: !!arch.neutered, elf: !!elf.neutered });
  const src = victim && g[1].sources().find(x => x.obj === victim);
  check('…it taps for {C} only', !!src && src.units.join() === 'C', src && src.units);
  check('…nothing is skipped', !skipsOf(me, 'Imprisoned in the Moon').length, skipsOf(me, 'Imprisoned in the Moon'));
}
{
  // Mirror Box: no legend rule for you; legends +1/+1; nontoken creatures +1/+1 per other creature with the same name.
  const { g, put } = pod([['Mirror Box', 'Llanowar Elves x2', 'Kagha, Shadow Archdruid x2'], []]);
  const me = g[0];
  put(me, 'Mirror Box');
  const e1 = put(me, 'Llanowar Elves');
  check('Mirror Box: one Llanowar Elves is 1/1 (no other of its name)', me.chars(e1).power === 1, me.chars(e1));
  const e2 = put(me, 'Llanowar Elves');
  check('…a second Llanowar Elves: each is 2/2 (+1/+1 for the other of its name)', me.chars(e1).power === 2 && me.chars(e2).power === 2 && me.chars(e2).toughness === 2, [me.chars(e1), me.chars(e2)]);
  const k1 = put(me, 'Kagha, Shadow Archdruid'), base = k1.def.basePower;
  const k2 = put(me, 'Kagha, Shadow Archdruid');
  check('…two copies of a legend both stay (no legend rule), each +1/+1 as a legend and +1/+1 for the other', k1.zone === 'battlefield' && k2.zone === 'battlefield' && me.chars(k1).power === base + 2 && me.chars(k2).power === base + 2, { z: [k1.zone, k2.zone], p: [me.chars(k1).power, me.chars(k2).power], base });
  check('…nothing is skipped', !skipsOf(me, 'Mirror Box').length, skipsOf(me, 'Mirror Box'));
}
{
  // Unnatural Growth / Zopandrel: at each combat, double the power and toughness of each creature you control.
  for (const name of ['Unnatural Growth', 'Zopandrel, Hunger Dominus']) {
    const { g, put } = pod([[name, 'Hill Giant'], []]);
    const me = g[0];
    const src = put(me, name), giant = put(me, 'Hill Giant');
    fire(me, src, src.def.triggers.findIndex(r => r.a.trigger.event === 'begin_combat'), { event: 'begin_combat' });
    check(`${name}: at combat the Hill Giant is 6/6 until end of turn`, me.chars(giant).power === 6 && me.chars(giant).toughness === 6 && !skipsOf(me, name).length, { ch: me.chars(giant), skips: skipsOf(me, name) });
  }
}

console.log("Vraska's cards");
const runEnd = g => { const fs = g.endStep.splice(0); for (const f of fs) f(); g.flush(); };
{
  // Fell the Mighty: aimed at the power that kills the most of theirs for the least of ours.
  const { g, put } = pod([['Fell the Mighty', 'Grizzly Bears'], ['Hill Giant', 'Giant Spider', 'Llanowar Elves']]);
  const me = g[0];
  put(me, 'Grizzly Bears'); for (const n of ['Hill Giant', 'Giant Spider', 'Llanowar Elves']) put(g[1], n);
  castNow(me, put, 'Fell the Mighty', ['Plains', 'Plains', 'Plains', 'Plains', 'Plains']);
  const at = (h, n) => h.bf.some(o => o.def.name === n) ? 'bf' : 'gone';
  check('Fell the Mighty (AI): aimed at its own 2-power Bears, only the 3-power Hill Giant dies', at(me, 'Grizzly Bears') === 'bf' && at(g[1], 'Hill Giant') === 'gone' && at(g[1], 'Giant Spider') === 'bf' && at(g[1], 'Llanowar Elves') === 'bf' && !skipsOf(me, 'Fell the Mighty').length,
    { bears: at(me, 'Grizzly Bears'), giant: at(g[1], 'Hill Giant'), spider: at(g[1], 'Giant Spider'), elves: at(g[1], 'Llanowar Elves'), skips: skipsOf(me, 'Fell the Mighty') });
}
{
  // The Endstone: at your end step your life total becomes 20 (half of 40), up or down.
  const { g, put } = pod([['The Endstone'], []]);
  const me = g[0], es = put(me, 'The Endstone'), k = es.def.triggers.findIndex(r => r.a.trigger.event === 'end_step');
  fire(me, es, k, { event: 'end_step' });
  const high = me.you.life;
  me.you.life = 12; fire(me, es, k, { event: 'end_step' });
  check('The Endstone: life 40 → 20, and 12 → 20', high === 20 && me.you.life === 20 && !skipsOf(me, 'The Endstone').length, { high, low: me.you.life, skips: skipsOf(me, 'The Endstone') });
}
{
  // Urza's Saga: I — it taps for {C}; II — "{2}, {T}: Create a Construct"; III — a {0} or {1} artifact from the library.
  const { g, put } = pod([["Urza's Saga", 'Sol Ring', 'Ornithopter'], []]);
  const me = g[0], us = put(me, "Urza's Saga");
  const ch = () => { me._lore(us); me.flush(); };
  const taps = me.manaRecs(us).length;                       // chapter I as it entered
  ch();
  const acts = me.grantedAbilities(us).filter(r => /Construct/.test(r.a.text)).length;
  ch();
  check("Urza's Saga: I gives it a mana ability, II the Construct ability, III fetches a {0}/{1} artifact", taps === 1 && acts === 1 && me.bf.some(o => o.def.name === 'Sol Ring' || o.def.name === 'Ornithopter') && !skipsOf(me, "Urza's Saga").length,
    { taps, acts, bf: me.bf.map(o => o.def.name), skips: skipsOf(me, "Urza's Saga") });
}
{
  // Sword of Wealth and Power + Draconic Visitor: the Treasure is a 5/5 Dragon; the next instant this turn is copied.
  const { g, put } = pod([['Sword of Wealth and Power', 'Draconic Visitor', 'Hill Giant', 'Opt'], []]);
  const me = g[0];
  put(me, 'Draconic Visitor'); const giant = put(me, 'Hill Giant'), sw = put(me, 'Sword of Wealth and Power');
  sw.attachedTo = giant; me.dirty();
  fire(me, sw, sw.def.triggers.findIndex(r => r.a.trigger.event === 'deal_combat_damage'), { event: 'deal_combat_damage', obj: giant });
  const dragons = me.bf.filter(o => o.isToken && o.def.name === 'Dragon');
  check('Draconic Visitor: the Treasure is created as a 5/5 flying Dragon instead', dragons.length === 1 && me.chars(dragons[0]).power === 5 && me.hasKw(dragons[0], 'flying') && !me.bf.some(o => o.def.name === 'Treasure'), me.bf.map(o => o.def.name));
  const h0 = me.you.hand.length;
  castNow(me, put, 'Opt', ['Island']);
  check('Sword of Wealth and Power: the next instant this turn is copied (Opt, from the library to hand and cast, draws twice)', me.you.hand.length === h0 + 2 && !skipsOf(me, 'Sword of Wealth and Power').length, { drew: me.you.hand.length - h0, skips: skipsOf(me, 'Sword of Wealth and Power') });
}
{
  // Artist's Talent: Level 2 — noncreature spells cost {1} less; Level 3 — noncombat damage to opponents and their permanents +2.
  const { g, put } = pod([["Artist's Talent", 'Shock', 'Lightning Bolt'], ['Giant Spider']]);
  const me = g[0], at = put(me, "Artist's Talent");
  const shock = me.you.library.find(o => o.def.name === 'Shock');
  const c1 = me.spellCost(shock).generic + me.spellCost(shock).pips.length;
  at.level = 2; me.dirty();
  const c2 = me.spellCost(shock).generic + me.spellCost(shock).pips.length;
  at.level = 3; me.dirty();
  const life0 = g[1].you.life;
  me.damageOpp(me.opps[0], 2, { src: shock, damage: true });
  check("Artist's Talent: level 2 cuts Shock's cost by one generic (none to cut: stays 1); level 3 makes its 2 damage to an opponent 4", c1 === 1 && c2 === 1 && life0 - g[1].you.life === 4 && !skipsOf(me, "Artist's Talent").length, { c1, c2, dealt: life0 - g[1].you.life, skips: skipsOf(me, "Artist's Talent") });
  const sp = put(g[1], 'Giant Spider');
  castNow(me, put, 'Shock', ['Mountain']);
  check("…and Shock at their Giant Spider (2/4) deals 4: it dies", sp.zone !== 'battlefield' || g[1].you.life < life0 - 4, { zone: sp.zone, damage: sp.damage });
}
{
  // Voice of Victory: Mobilize 2 — two attacking Warriors, sacrificed at the next end step.
  const { g, put } = pod([['Voice of Victory'], []]);
  const me = g[0], vv = put(me, 'Voice of Victory');
  fire(me, vv, vv.def.triggers.findIndex(r => r.a.trigger.event === 'attack'), { event: 'attack' });
  const w = me.bf.filter(o => o.isToken && o.def.name === 'Warrior').length;
  runEnd(me);
  check('Voice of Victory: two Warriors on attacking, gone at the end step, nothing skipped', w === 2 && !me.bf.some(o => o.def.name === 'Warrior') && !skipsOf(me, 'Voice of Victory').length, { w, after: me.bf.filter(o => o.def.name === 'Warrior').length, skips: skipsOf(me, 'Voice of Victory') });
}
{
  // Brush Off: {1}{U} less while an opponent's instant or sorcery is on the stack.
  const { t, g, put } = pod([['Brush Off'], ['Lightning Bolt']]);
  const me = g[0], bo = me.you.library.find(o => o.def.name === 'Brush Off');
  const c0 = me.spellCost(bo), full = [c0.generic, c0.pips.join('')];
  const bolt = g[1].you.library.find(o => o.def.name === 'Lightning Bolt');
  t.stack.push({ kind: 'spell', g: g[1], obj: bolt, effs: [], ctx: {} });
  const c1 = me.spellCost(bo), cut = [c1.generic, c1.pips.join('')];
  t.stack.length = 0;
  // {2}{U}{U} → {1}{U}: one generic and one blue come off
  check('Brush Off: {2}{U}{U} costs {1}{U} with an opponent\'s instant on the stack (the {U} comes off the blue)', full.join() === '2,UU' && cut.join() === '1,U' && !skipsOf(me, 'Brush Off').length, { full, cut, skips: skipsOf(me, 'Brush Off') });
}

console.log("Ingris's cards");
{
  // Alesha: Raid — at your end step, if you attacked, return a creature card with mana value up to her power.
  const { g, put } = pod([['Alesha, Who Laughs at Fate', 'Grizzly Bears', 'Hill Giant'], []]);
  const me = g[0], al = put(me, 'Alesha, Who Laughs at Fate');
  put(me, 'Grizzly Bears', 'graveyard'); put(me, 'Hill Giant', 'graveyard');
  me.attackedThisTurn = true; me.attackedKey = me.turnKey;
  fire(me, al, al.def.triggers.findIndex(r => r.a.trigger.event === 'end_step'), { event: 'end_step' });
  const p = me.chars(al).power;
  check(`Alesha (power ${p}): the Grizzly Bears (mana value 2) come back; the Hill Giant (4) does not`, me.bf.some(o => o.def.name === 'Grizzly Bears') === (p >= 2) && !me.bf.some(o => o.def.name === 'Hill Giant') && !skipsOf(me, 'Alesha, Who Laughs at Fate').length, { p, bf: me.bf.map(o => o.def.name), skips: skipsOf(me, 'Alesha, Who Laughs at Fate') });
}
{
  // Blackbloom Rogue: +3/+0 while an opponent has eight or more cards in their graveyard.
  const { g, put } = pod([['Blackbloom Rogue // Blackbloom Bog'], []]);
  const me = g[0], br = put(me, me.you.library.find(o => /Blackbloom/.test(o.def.name)).def.name);
  const p0 = me.chars(br).power;
  for (const o of g[1].you.library.slice(0, 8)) g[1].move(o, 'graveyard');
  me.dirty();
  check('Blackbloom Rogue: +3/+0 once an opponent has eight cards in their graveyard', me.chars(br).power === p0 + 3 && !skipsOf(me, br.def.name).length, { p0, p: me.chars(br).power, skips: skipsOf(me, br.def.name) });
}
{
  // Deep-Cavern Bat: exiles an opponent's best nonland card from hand until it leaves.
  const { g, put } = pod([['Deep-Cavern Bat'], ['Hill Giant']]);
  const me = g[0];
  g[1].you.hand.length = 0; put(g[1], 'Hill Giant', 'hand'); put(g[1], 'Island', 'hand');
  const bat = put(me, 'Deep-Cavern Bat');
  fire(me, bat, bat.def.triggers.findIndex(r => r.a.trigger.event === 'etb'), { event: 'etb', obj: bat });
  const gone = g[1].you.exile.some(o => o.def.name === 'Hill Giant') && g[1].you.hand.some(o => o.def.name === 'Island');
  me.move(bat, 'graveyard'); me.flush();
  check('Deep-Cavern Bat: their Hill Giant is exiled (not the Island) and returns to their hand when the Bat leaves', gone && g[1].you.hand.some(o => o.def.name === 'Hill Giant') && !skipsOf(me, 'Deep-Cavern Bat').length, { gone, hand: g[1].you.hand.map(o => o.def.name), skips: skipsOf(me, 'Deep-Cavern Bat') });
}
{
  // Far Fortune: at max speed, damage to an opponent is one more.
  const { g, put } = pod([['Far Fortune, End Boss', 'Shock'], []]);
  const me = g[0]; put(me, 'Far Fortune, End Boss');
  const shock = me.you.library.find(o => o.def.name === 'Shock');
  me.speed = 3; me.dirty(); let l0 = g[1].you.life; me.damageOpp(me.opps[0], 2, { src: shock, damage: true }); const d3 = l0 - g[1].you.life;
  me.speed = 4; me.dirty(); l0 = g[1].you.life; me.damageOpp(me.opps[0], 2, { src: shock, damage: true }); const d4 = l0 - g[1].you.life;
  check('Far Fortune: 2 damage is 2 at speed 3 and 3 at max speed', d3 === 2 && d4 === 3 && !skipsOf(me, 'Far Fortune, End Boss').length, { d3, d4, skips: skipsOf(me, 'Far Fortune, End Boss') });
}
{
  // Gev: other creatures enter with a +1/+1 counter for each opponent who lost life this turn.
  const { g, put } = pod([['Gev, Scaled Scorch', 'Grizzly Bears', 'Hill Giant'], [], []]);
  const me = g[0]; put(me, 'Gev, Scaled Scorch');
  const b = put(me, 'Grizzly Bears');
  me.damageOpp(me.opps[0], 1, { damage: true });
  const h = put(me, 'Hill Giant');
  check('Gev: the Bears (no one had lost life) enter plain; after an opponent loses life, the Hill Giant enters with a +1/+1 counter', !((b.counters || {})['+1/+1']) && (h.counters || {})['+1/+1'] === 1 && !skipsOf(me, 'Gev, Scaled Scorch').length, { b: b.counters, h: h.counters, skips: skipsOf(me, 'Gev, Scaled Scorch') });
}
{
  // Grenzo: a creature of yours deals combat damage to a player: a mode (goad one of theirs, or their top card to cast).
  const { g, put } = pod([['Grenzo, Havoc Raiser', 'Grizzly Bears'], ['Hill Giant']]);
  const me = g[0], gz = put(me, 'Grenzo, Havoc Raiser'), b = put(me, 'Grizzly Bears'); put(g[1], 'Hill Giant');
  const ex0 = g[1].you.exile.length;
  fire(me, gz, 0, { event: 'deal_combat_damage', obj: b, amount: 2, opp: me.opps[0] });
  const giant = g[1].bf.find(o => o.def.name === 'Hill Giant');
  check('Grenzo: on combat damage to a player, a mode happens (their creature goaded or their top card exiled), nothing skipped', ((giant && giant.goad) || g[1].you.exile.length > ex0) && !skipsOf(me, 'Grenzo, Havoc Raiser').length, { goad: giant && giant.goad, exiled: g[1].you.exile.length - ex0, skips: skipsOf(me, 'Grenzo, Havoc Raiser') });
}
{
  // Sneak (Raphael) and Ninja Teen's level 3: cast by returning an unblocked attacker; from the graveyard with Ninja Teen.
  const { g, put } = pod([['Raphael, the Nightwatcher', 'Ninja Teen', 'Grizzly Bears', 'Hill Giant'], []]);
  const me = g[0];
  for (let i = 0; i < 7; i++) put(me, 'Mountain');
  put(me, 'Raphael, the Nightwatcher', 'hand');
  const b = put(me, 'Hill Giant');                    // (not the Bears: the deck's commander would go to the command zone)
  me.combat = { attackers: [b], blocked: new Set() }; b.attacking = true;
  let casts = 0; const em = me.emit.bind(me); me.emit = (ev, p) => { if (ev === 'cast_spell') casts++; return em(ev, p); };
  const opts = me.ninjutsuOptions(), ra = opts.find(o => o.obj.def.name === 'Raphael, the Nightwatcher');
  if (ra) me.ninjutsu(ra.obj, b, ra);
  const raph = me.bf.find(o => o.def.name === 'Raphael, the Nightwatcher');
  check('Raphael: sneak returns the unblocked Hill Giant and he enters tapped and attacking, cast', !!ra && !!raph && raph.attacking && raph.tapped && b.zone === 'hand' && casts === 1, { opts: opts.map(o => o.obj.def.name), raph: raph && { a: raph.attacking, t: raph.tapped }, giant: b.zone, casts });
  const nt = put(me, 'Ninja Teen'); me.move(b, 'graveyard'); for (let i = 0; i < 4; i++) put(me, 'Swamp');
  nt.level = 3; me.dirty();
  check('Ninja Teen at level 3: a creature card in the graveyard can be cast by sneak', me.ninjutsuOptions().some(o => o.obj.def.name === 'Hill Giant' && o.sneak) && !skipsOf(me, 'Ninja Teen').length, { opts: me.ninjutsuOptions().map(o => o.obj.def.name), skips: skipsOf(me, 'Ninja Teen') });
}
{
  // Ojer Axonil: a red source's noncombat damage to an opponent is at least Ojer's power.
  const { g, put } = pod([['Ojer Axonil, Deepest Might // Temple of Power', 'Shock'], []]);
  const me = g[0], oj = put(me, me.you.library.find(o => /^Ojer Axonil/.test(o.def.name)).def.name);
  const shock = me.you.library.find(o => o.def.name === 'Shock');
  const l0 = g[1].you.life; me.damageOpp(me.opps[0], 2, { src: shock, damage: true });
  check(`Ojer Axonil (power ${me.chars(oj).power}): Shock's 2 to an opponent becomes ${me.chars(oj).power}`, l0 - g[1].you.life === me.chars(oj).power && !skipsOf(me, oj.def.name).length, { dealt: l0 - g[1].you.life, skips: skipsOf(me, oj.def.name) });
}


console.log('Ms. Bumbleflower — second spell, land plays, vows, gift, strive, moved counters, a Gambit');
const turnOf = (t, ag, key) => { t.active = ag; ag.turnKey = key || 'y2'; };
/** `ag` attacks with each [creature, defending game] pair, once; nobody blocks. */
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0;
  for (let c = 0; c <= ag.extraCombats && c < 6; c++) ag.combatPhase(c);
  ag.flush();
}
{
  // Cosmogrand Zenith: "Whenever you cast your second spell each turn" — the second, not the first.
  const { g, put } = pod([['Cosmogrand Zenith', 'Opt', 'Shock'], []]);
  const me = g[0]; put(me, 'Cosmogrand Zenith');
  const toks = () => me.bf.filter(o => o.isToken).length + me.bf.reduce((n, o) => n + ((o.counters || {})['+1/+1'] || 0), 0);
  const t0 = toks(); castNow(me, put, 'Opt', ['Island']); const t1 = toks(); castNow(me, put, 'Shock', ['Mountain']);
  check('Cosmogrand Zenith: nothing on the first spell, a mode (two Soldiers or a counter each) on the second', t1 === t0 && toks() > t1 && !skipsOf(me, 'Cosmogrand Zenith').length, { first: t1 - t0, second: toks() - t1, skips: skipsOf(me, 'Cosmogrand Zenith') });
}
{
  const { g, put } = pod([['Ghirapur Orrery'], []]);
  const me = g[0], l0 = me.landPlays(), o0 = g[1].landPlays();
  put(me, 'Ghirapur Orrery');
  check('Ghirapur Orrery: each player may play an additional land (its controller and the opponent alike)', me.landPlays() === l0 + 1 && g[1].landPlays() === o0 + 1 && !skipsOf(me, 'Ghirapur Orrery').length, { me: [l0, me.landPlays()], opp: [o0, g[1].landPlays()] });
}
{
  // Mangara: two or more of the attacking player's creatures at you — one card; one at you, another elsewhere — none.
  const { t, g, put } = pod([['Mangara, the Diplomat'], ['Hill Giant', 'Grizzly Bears', 'Llanowar Elves'], []]);
  const me = g[0]; put(me, 'Mangara, the Diplomat');
  const a = put(g[1], 'Hill Giant'), b = put(g[1], 'Grizzly Bears'), c = put(g[1], 'Llanowar Elves');
  const h0 = me.you.hand.length; attackWith(t, g[1], [[a, me], [b, me], [c, g[2]]]);
  const two = me.you.hand.length - h0;
  const q = pod([['Mangara, the Diplomat'], ['Hill Giant', 'Grizzly Bears'], []]);
  q.put(q.g[0], 'Mangara, the Diplomat'); const a2 = q.put(q.g[1], 'Hill Giant'), b2 = q.put(q.g[1], 'Grizzly Bears');
  const h2 = q.g[0].you.hand.length; attackWith(q.t, q.g[1], [[a2, q.g[0]], [b2, q.g[2]]]);
  check('Mangara: two attackers at you draws one card (once, not per attacker); one at you draws none', two === 1 && q.g[0].you.hand.length - h2 === 0 && !skipsOf(me, 'Mangara, the Diplomat').length, { two, one: q.g[0].you.hand.length - h2 });
}
{
  // Kutzil: creatures with power above their base power dealing combat damage — one card per combat; unboosted, none.
  const { t, g, put } = pod([['Kutzil, Malamet Exemplar', 'Hill Giant', 'Grizzly Bears'], []]);
  const me = g[0]; put(me, 'Kutzil, Malamet Exemplar');
  const a = put(me, 'Hill Giant'), b = put(me, 'Grizzly Bears'); me.addCounter(a, '+1/+1', 1); me.addCounter(b, '+1/+1', 1);
  const h0 = me.you.hand.length; attackWith(t, me, [[a, g[1]], [b, g[1]]]);
  const q = pod([['Kutzil, Malamet Exemplar', 'Hill Giant'], []]);
  q.put(q.g[0], 'Kutzil, Malamet Exemplar'); const a2 = q.put(q.g[0], 'Hill Giant'); const h2 = q.g[0].you.hand.length;
  attackWith(q.t, q.g[0], [[a2, q.g[1]]]);
  check('Kutzil: two boosted attackers connect — one card; an unboosted one — none', me.you.hand.length - h0 === 1 && q.g[0].you.hand.length - h2 === 0 && !skipsOf(me, 'Kutzil, Malamet Exemplar').length, { boosted: me.you.hand.length - h0, plain: q.g[0].you.hand.length - h2, skips: skipsOf(me, 'Kutzil, Malamet Exemplar') });
}
{
  // Kwain: each player may draw; only those who drew gain 1 life.
  const { g, put } = pod([['Kwain, Itinerant Meddler'], [], []]);
  const me = g[0], k = put(me, 'Kwain, Itinerant Meddler');
  g[2].pilot.declineDraw = () => true;
  const h = g.map(x => x.you.hand.length), l = g.map(x => x.you.life);
  const rec = k.def.activated[0]; me.activate(k, rec, me.activatable(k, rec)); me.flush();
  const dh = g.map((x, i) => x.you.hand.length - h[i]), dl = g.map((x, i) => x.you.life - l[i]);
  check('Kwain: the two who draw gain 1 life each; the one who declines neither draws nor gains', JSON.stringify(dh) === '[1,1,0]' && JSON.stringify(dl) === '[1,1,0]' && !skipsOf(me, 'Kwain, Itinerant Meddler').length, { dh, dl, skips: skipsOf(me, 'Kwain, Itinerant Meddler') });
}
{
  // Long River's Pull: a noncreature spell can be countered only with the gift promised — the opponent draws first.
  const { t, g, put } = pod([["Long River's Pull", 'Island'], ['Opt']]);
  const me = g[0]; put(me, 'Island'); put(me, 'Island');
  const opt = put(g[1], 'Opt', 'hand'); put(g[1], 'Island');
  const pull = put(me, "Long River's Pull", 'hand');
  me.pilot.respond = (h, v) => v.top && v.top.g !== h && pull.zone === 'hand' ? { obj: pull, info: h.castable(pull, 'hand'), aim: v.top } : null;
  const l1 = g[1].you.library.length; t.active = g[1];
  g[1].cast(opt, g[1].castable(opt, 'hand')); g[1].flush();
  check("Long River's Pull at Opt: the gift is promised (the opponent draws one), and Opt is countered (its own draw never happens)", pull.gift === true && opt.zone === 'graveyard' && l1 - g[1].you.library.length === 1 && !skipsOf(me, "Long River's Pull").length, { gift: pull.gift, opt: opt.zone, drew: l1 - g[1].you.library.length });
  const bear = { obj: { def: { types: new Set(['creature']), isCreature: true } }, kind: 'spell', g: g[1] };
  check("…aimed at a creature spell, no gift is needed or promised", me.pilot.chooseGift(me, pull, { aim: bear }) === false);
}
{
  // Promise of Loyalty: each player keeps one creature with a vow counter; the vowed can't attack the caster, only others.
  const { t, g, put } = pod([['Promise of Loyalty', 'Hill Giant'], ['Grizzly Bears', 'Llanowar Elves'], ['Hill Giant']]);
  const me = g[0]; put(me, 'Hill Giant'); put(g[1], 'Grizzly Bears'); put(g[1], 'Llanowar Elves');
  castNow(me, put, 'Promise of Loyalty', ['Plains', 'Plains', 'Plains', 'Plains', 'Plains']);
  const kept = g[1].bf.filter(o => o.def.isCreature);
  check('Promise of Loyalty: each player keeps one creature with a vow counter, the rest are sacrificed', kept.length === 1 && kept[0].counters.vow === 1 && me.bf.filter(o => o.def.isCreature).length === 1 && !skipsOf(me, 'Promise of Loyalty').length, { opp: kept.map(o => o.def.name), skips: skipsOf(me, 'Promise of Loyalty') });
  attackWith(t, g[1], [[kept[0], me]]);
  check('…sent at the caster, the vowed creature attacks another player instead', kept[0].attackedKey === g[1].turnKey && g[1].attackPlan.get(kept[0]).game === g[2] && !g[1].mayAttackAt(kept[0], g[1].opps.find(p => p.game === me)), { to: g[1].attackPlan.get(kept[0]) && g[1].attackPlan.get(kept[0]).name });
}
{
  // Solidarity of Heroes: strive — one extra target per {1}{G} more; the counters double on each target.
  const { g, put } = pod([['Solidarity of Heroes', 'Hill Giant', 'Grizzly Bears', 'Serra Angel'], []]);
  const me = g[0], xs = ['Hill Giant', 'Grizzly Bears', 'Serra Angel'].map(n => put(me, n));
  xs.forEach((o, i) => me.addCounter(o, '+1/+1', i + 1));
  for (let i = 0; i < 5; i++) put(me, 'Forest');
  const so = put(me, 'Solidarity of Heroes', 'hand'), si = me.castable(so, 'hand');
  me.cast(so, si); me.flush();
  check('Solidarity of Heroes with five lands: one extra target ({2}{G}{G} in all), the two with the most counters double', si && si.strive === 1 && si.cost.generic + si.cost.pips.length === 4 && JSON.stringify(xs.map(o => o.counters['+1/+1'])) === '[1,4,6]' && !skipsOf(me, 'Solidarity of Heroes').length, { strive: si && si.strive, counters: xs.map(o => o.counters['+1/+1']) });
}
{
  // Forgotten Ancient: at upkeep its counters move onto a creature that gets through (it has no evasion itself).
  const { g, put } = pod([['Forgotten Ancient', 'Serra Angel'], []]);
  const me = g[0], fa = put(me, 'Forgotten Ancient'), an = put(me, 'Serra Angel');
  me.addCounter(fa, '+1/+1', 3);
  fire(me, fa, 1, { event: 'upkeep' });
  check('Forgotten Ancient: its three counters move onto the flying Serra Angel', !(fa.counters['+1/+1'] > 0) && an.counters['+1/+1'] === 3 && !skipsOf(me, 'Forgotten Ancient').length, { fa: fa.counters, angel: an.counters, skips: skipsOf(me, 'Forgotten Ancient') });
}
{
  // Tamiyo, Field Researcher +1: until your next turn, the chosen creature's combat damage draws a card.
  const { t, g, put } = pod([['Tamiyo, Field Researcher', 'Hill Giant'], []]);
  const me = g[0], tm = put(me, 'Tamiyo, Field Researcher'), a = put(me, 'Hill Giant');
  me.activateLoyalty(tm, tm.def.loyaltyAbilities[0]); me.flush();
  const h0 = me.you.hand.length; attackWith(t, me, [[a, g[1]]]);
  const drew = me.you.hand.length - h0;
  me.turnSeq++; const h1 = me.you.hand.length; a.tapped = false; attackWith(t, me, [[a, g[1]]]);
  check('Tamiyo +1: the Hill Giant connects and draws a card; after Tamiyo\'s controller\'s next turn begins, no more', drew === 1 && me.you.hand.length - h1 === 0 && !skipsOf(me, 'Tamiyo, Field Researcher').length, { drew, later: me.you.hand.length - h1, skips: skipsOf(me, 'Tamiyo, Field Researcher') });
}
{
  // Illusionist's Gambit: only in the declare blockers step of an opponent's turn; their attackers leave combat, untap, and
  // attack someone else in an additional combat.
  const { t, g, put } = pod([["Illusionist's Gambit"], ['Hill Giant', 'Serra Angel'], []]);
  const me = g[0]; for (let i = 0; i < 4; i++) put(me, 'Island');
  const gam = put(me, "Illusionist's Gambit", 'hand');
  check("Illusionist's Gambit can't be cast in your own main phase", !me.castable(gam, 'hand'));
  me.you.life = 6;
  const a = put(g[1], 'Hill Giant'), b = put(g[1], 'Serra Angel'), l2 = g[2].you.life;
  g[1].turnKey = 'y2'; attackWith(t, g[1], [[a, me], [b, me]]);
  check("…facing 7 at 6 life: cast after blockers; no damage to you, and the two attack the third player in the extra combat", gam.zone === 'graveyard' && me.you.life === 6 && l2 - g[2].you.life === 7 && !skipsOf(me, "Illusionist's Gambit").length, { gam: gam.zone, life: me.you.life, third: l2 - g[2].you.life, skips: skipsOf(me, "Illusionist's Gambit") });
}

console.log('Sonic — flash-or-haste, the discarded card, a player\'s second spell, cant-lose, a countered ability');
{
  // Sonic attacks: a +1/+1 counter on each creature you control with flash or haste — not the others. (Its "is dealt
  // damage" trigger is flagged: that event never happens in play.)
  const { t, g, put } = pod([['Sonic the Hedgehog', 'Hearthborn Battler', 'Hill Giant'], []]);
  const me = g[0], so = put(me, 'Sonic the Hedgehog'), hb = put(me, 'Hearthborn Battler'), hg = put(me, 'Hill Giant');
  attackWith(t, me, [[so, g[1]]]);
  const c = o => (o.counters || {})['+1/+1'] || 0;
  check('Sonic attacks: Sonic and the hasty Hearthborn Battler get a counter, the Hill Giant does not', c(so) === 1 && c(hb) === 1 && c(hg) === 0 && skipsOf(me, 'Sonic the Hedgehog').every(r => /^trigger event never happens in play \(dealt_damage\)/.test(r)), { so: c(so), hb: c(hb), hg: c(hg), skips: skipsOf(me, 'Sonic the Hedgehog') });
}
{
  // Grab the Prize: 2 to each opponent only when the card discarded to cast it wasn't a land.
  const run = keep => {
    const { g, put } = pod([['Grab the Prize', 'Hill Giant'], []]);
    const me = g[0]; put(me, 'Mountain'); put(me, 'Mountain');
    for (const o of me.you.hand.splice(0)) { me.you.library.push(o); o.zone = 'library'; }
    put(me, keep, 'hand');
    const l = g[1].you.life; castNow(me, put, 'Grab the Prize');
    return { dealt: l - g[1].you.life, skips: skipsOf(me, 'Grab the Prize') };
  };
  const a = run('Hill Giant'), b = run('Forest');
  check('Grab the Prize: discarding the Hill Giant deals 2 to the opponent; discarding a Forest deals none', a.dealt === 2 && b.dealt === 0 && !a.skips.length && !b.skips.length, { a, b });
}
{
  // Hearthborn Battler: any player's second spell deals 2 to target opponent — the opponent's own second spell too.
  const { t, g, put } = pod([['Hearthborn Battler'], ['Opt', 'Shock']]);
  const me = g[0]; put(me, 'Hearthborn Battler');
  const opp = g[1]; t.active = opp; for (const n of ['Island', 'Mountain']) put(opp, n);
  const l0 = opp.you.life;
  const o1 = put(opp, 'Opt', 'hand'); opp.cast(o1, opp.castable(o1, 'hand')); opp.flush();
  const l1 = opp.you.life;
  const o2 = put(opp, 'Shock', 'hand'); opp.pilot.chooseAnyTarget = () => null; opp.cast(o2, opp.castable(o2, 'hand')); opp.flush();
  check("Hearthborn Battler: nothing on the opponent's first spell; 2 damage to them on their second", l1 === l0 && l1 - opp.you.life >= 2 && !skipsOf(me, 'Hearthborn Battler').length, { first: l0 - l1, second: l1 - opp.you.life, skips: skipsOf(me, 'Hearthborn Battler') });
}
{
  // Horned Loch-Whale: enters tapped unless it's your turn.
  const { t, g, put } = pod([['Horned Loch-Whale // Lagoon Breach'], []]);
  const me = g[0], nm = me.you.library.find(o => /^Horned Loch-Whale/.test(o.def.name)).def.name;
  t.active = me; const a = put(me, nm); const mine = a.tapped;
  me.move(a, 'hand'); me.flush(); t.active = g[1]; me.move(a, 'battlefield'); me.flush();
  check("Horned Loch-Whale: untapped on your turn, tapped on an opponent's", mine === false && a.tapped === true && !skipsOf(me, nm).length, { mine, theirs: a.tapped, skips: skipsOf(me, nm) });
}
{
  // Phelia: the exiled permanent comes back at the next end step under its owner's control; Phelia gets a counter only
  // if it entered under her controller's control.
  const { t, g, put } = pod([['Phelia, Exuberant Shepherd'], ['Serra Angel']]);
  const me = g[0], ph = put(me, 'Phelia, Exuberant Shepherd'), an = put(g[1], 'Serra Angel');
  fire(me, ph, 0, { event: 'attack' });
  const gone = an.zone; runEnd(me);
  const back = g[1].bf.includes(an) ? 'theirs' : me.bf.includes(an) ? 'mine' : an.zone;
  check("Phelia: the opponent's Serra Angel is exiled, returns to its owner at the end step, and Phelia gets no counter", gone === 'exile' && back === 'theirs' && !((ph.counters || {})['+1/+1'] > 0) && !skipsOf(me, 'Phelia, Exuberant Shepherd').length, { gone, back, ph: ph.counters, skips: skipsOf(me, 'Phelia, Exuberant Shepherd') });
}
{
  // Risona: combat damage to a player puts an indestructible counter on her, only if she has none.
  const { t, g, put } = pod([['Risona, Asari Commander'], []]);
  const me = g[0], ri = put(me, 'Risona, Asari Commander');
  fire(me, ri, 0, { event: 'deal_combat_damage', amount: 3 }); fire(me, ri, 0, { event: 'deal_combat_damage', amount: 3 });
  check('Risona: one indestructible counter (not two), and she is indestructible', ri.counters.indestructible === 1 && me.hasKw(ri, 'indestructible') && !skipsOf(me, 'Risona, Asari Commander').length, { c: ri.counters, skips: skipsOf(me, 'Risona, Asari Commander') });
}
{
  // Goro-Goro: castable (its "Activate only if…" belongs to the Dragon ability); the Dragon only with an attacking modified creature.
  const { t, g, put } = pod([['Goro-Goro, Disciple of Ryusei', 'Hill Giant'], []]);
  const me = g[0]; for (let i = 0; i < 7; i++) put(me, 'Mountain');
  const gg = put(me, 'Goro-Goro, Disciple of Ryusei', 'hand');
  const castOk = !!me.castable(gg, 'hand'); me.cast(gg, me.castable(gg, 'hand')); me.flush(); gg.sick = false;
  const rec = gg.def.activated.find(r => /Dragon/.test(r.a.text || ''));
  const hg = put(me, 'Hill Giant'); hg.attacking = true; me.dirty();
  const plain = !!me.activatable(gg, rec);
  me.addCounter(hg, '+1/+1', 1); me.dirty();
  const modified = !!me.activatable(gg, rec);
  check('Goro-Goro: castable; the Dragon ability waits for an attacking modified creature (a +1/+1 counter)', castOk && !plain && modified && !skipsOf(me, 'Goro-Goro, Disciple of Ryusei').length, { castOk, plain, modified, skips: skipsOf(me, 'Goro-Goro, Disciple of Ryusei') });
}
{
  // Herald of Eternal Dawn: at 0 life its controller stays in; once it leaves, they are out.
  const { t, g, put } = pod([['Herald of Eternal Dawn'], [], []]);
  const me = g[0], he = put(me, 'Herald of Eternal Dawn');
  me.loseLife(45); g[1].checkOpp && g[1].checkOpp(g[1].opps.find(p => p.game === me));
  const stayed = !me.eliminated;
  me.move(he, 'graveyard'); me.flush(); me.loseLife(1);
  check('Herald of Eternal Dawn: at -5 life its controller is still in; after it leaves, the next life loss puts them out', stayed && me.eliminated && !skipsOf(me, 'Herald of Eternal Dawn').length, { stayed, out: me.eliminated, skips: skipsOf(me, 'Herald of Eternal Dawn') });
}
{
  // Your Temple Is Under Attack: the named modes are modes, not unknown keywords.
  const { g, put } = pod([['Your Temple Is Under Attack'], []]);
  const me = g[0]; castNow(me, put, 'Your Temple Is Under Attack', ['Plains', 'Plains', 'Plains']);
  check('Your Temple Is Under Attack: cast, one mode happens, nothing skipped', !skipsOf(me, 'Your Temple Is Under Attack').length, skipsOf(me, 'Your Temple Is Under Attack'));
}
{
  // Velomachus Lorehold: of the top seven, an instant or sorcery with mana value up to its power is cast free.
  const { g, put } = pod([['Velomachus Lorehold', 'Brainstorm'], []]);
  const me = g[0], ve = put(me, 'Velomachus Lorehold');
  const bs = me.you.library.find(o => o.def.name === 'Brainstorm'); me.you.library.splice(me.you.library.indexOf(bs), 1); me.you.library.unshift(bs);
  fire(me, ve, 0, { event: 'attack' });
  check('Velomachus Lorehold: Brainstorm from the top seven is cast without paying (it ends in the graveyard)', bs.zone === 'graveyard' && !skipsOf(me, 'Velomachus Lorehold').length, { bs: bs.zone, skips: skipsOf(me, 'Velomachus Lorehold') });
}
{
  // Tishana's Tidebinder: counters an opponent's triggered ability on the stack; its creature loses all abilities while the Tidebinder stays.
  const { t, g, put } = pod([["Tishana's Tidebinder"], ['Mangara, the Diplomat']]);
  const me = g[0], opp = g[1], ma = put(opp, 'Mangara, the Diplomat');
  let resolved = false;
  t.stack.push({ kind: 'ability', trigger: true, g: opp, src: ma, label: ma.def.name, effs: [], ctx: {}, resolve: () => { resolved = true; } });
  const tb = put(me, "Tishana's Tidebinder");
  const left = t.stack.some(it => it.src === ma);
  const lost = !opp.hasKw(ma, 'lifelink');
  me.move(tb, 'graveyard'); me.flush();
  check("Tishana's Tidebinder: Mangara's trigger is countered, Mangara loses lifelink while the Tidebinder stays, and gets it back", !left && !resolved && lost && opp.hasKw(ma, 'lifelink') && !skipsOf(me, "Tishana's Tidebinder").length, { left, resolved, lost, back: opp.hasKw(ma, 'lifelink'), skips: skipsOf(me, "Tishana's Tidebinder") });
}

console.log("Sami's cards — prevented noncombat damage, a copy until end of turn");
{
  // Crystal Barricade: an opponent's Shock at your Hill Giant is prevented; combat damage is not.
  const { t, g, put } = pod([['Crystal Barricade', 'Hill Giant'], ['Shock']]);
  const me = g[0], cb = put(me, 'Crystal Barricade'), hg = put(me, 'Hill Giant');
  const opp = g[1]; put(opp, 'Mountain'); t.active = opp;
  opp.pilot.chooseAnyTarget = () => ({ obj: hg });
  const sh = put(opp, 'Shock', 'hand'); opp.cast(sh, opp.castable(sh, 'hand')); opp.flush();
  check('Crystal Barricade: Shock at the Hill Giant deals no damage (prevented)', hg.zone === 'battlefield' && hg.damage === 0 && !skipsOf(me, 'Crystal Barricade').length, { zone: hg.zone, dmg: hg.damage, skips: skipsOf(me, 'Crystal Barricade') });
}
{
  // Cursed Mirror: enters as a copy of Serra Angel with haste, and is a Cursed Mirror again after the turn.
  const { t, g, put } = pod([['Cursed Mirror'], ['Serra Angel']]);
  const me = g[0]; put(g[1], 'Serra Angel');
  me.pilot.chooseCreatures = (h, cs) => cs.filter(o => o.def.name === 'Serra Angel').slice(0, 1);
  const cm = put(me, 'Cursed Mirror');
  const as = { name: cm.def.name, haste: me.hasKw(cm, 'haste'), creature: me.isCreature(cm) };
  t.cleanup();
  check('Cursed Mirror: a Serra Angel with haste as it enters; itself again at the cleanup', as.name === 'Serra Angel' && as.haste && as.creature && cm.def.name === 'Cursed Mirror' && !skipsOf(me, 'Cursed Mirror').length, { as, after: cm.def.name, skips: skipsOf(me, 'Cursed Mirror') });
}

console.log('House pool — Vows, Decimate, doubled life, attacking Elves, Fish to Shark');
{
  // Vow of Duty on an opponent's creature: it can't attack the Vow's controller, only someone else.
  const { t, g, put } = pod([['Vow of Duty'], ['Hill Giant'], []]);
  const me = g[0], hg = put(g[1], 'Hill Giant'), vow = put(me, 'Vow of Duty', 'battlefield', { attachTo: hg });
  vow.attachedTo = hg; me.dirty(); g[1].dirty();
  const pOf = h => g[1].opps.find(p => p.game === h);
  check('Vow of Duty: the enchanted Hill Giant may not attack the Vow\'s controller, may attack the third player', !g[1].mayAttackAt(hg, pOf(me)) && g[1].mayAttackAt(hg, pOf(g[2])) && !skipsOf(me, 'Vow of Duty').length, skipsOf(me, 'Vow of Duty'));
}
{
  // Decimate: castable only with an artifact, a creature, an enchantment and a land to aim at.
  const { g, put } = pod([['Decimate'], ['Hill Giant', 'Vow of Duty', 'Twinning Staff']]);
  const me = g[0]; for (const n of ['Forest', 'Forest', 'Mountain', 'Mountain']) put(me, n);
  const dc = put(me, 'Decimate', 'hand');
  const hg1 = put(g[1], 'Hill Giant'); put(g[1], 'Vow of Duty', 'battlefield', { attachTo: hg1 });
  const without = !!me.castable(dc, 'hand');
  put(g[1], 'Twinning Staff');
  check('Decimate: not castable with no artifact anywhere; castable once there is one', !without && !!me.castable(dc, 'hand') && !skipsOf(me, 'Decimate').length, { without, skips: skipsOf(me, 'Decimate') });
}
{
  const { g, put } = pod([['Rhox Faithmender'], []]);
  const me = g[0]; put(me, 'Rhox Faithmender'); const l = me.you.life; me.gainLife(3);
  check('Rhox Faithmender: gaining 3 life gains 6', me.you.life - l === 6 && !skipsOf(me, 'Rhox Faithmender').length, me.you.life - l);
}
{
  const { g, put } = pod([['Elderfang Venom', 'Llanowar Elves'], []]);
  const me = g[0]; put(me, 'Elderfang Venom'); const el = put(me, 'Llanowar Elves');
  const before = me.hasKw(el, 'deathtouch'); el.attacking = true; me.dirty();
  check('Elderfang Venom: an Elf has deathtouch only while attacking', !before && me.hasKw(el, 'deathtouch') && !skipsOf(me, 'Elderfang Venom').length, { before, after: me.hasKw(el, 'deathtouch'), skips: skipsOf(me, 'Elderfang Venom') });
}
{
  // Fisher's Talent at level 2: a Fish token is a 3/3 Shark instead.
  const { g, put } = pod([["Fisher's Talent"], []]);
  const me = g[0], ft = put(me, "Fisher's Talent"); ft.level = 2; me.dirty();
  require('../engine2/sim/effects').run(me, [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: 'Fish', types: 'Creature — Fish', pt: '1/1', colors: ['U'] } }], { src: ft });
  const tk = me.bf.filter(o => o.isToken).map(o => o.def.name + ' ' + me.chars(o).power);
  check("Fisher's Talent level 2: the Fish is a 3/3 Shark", tk.length === 1 && tk[0] === 'Shark 3' && !skipsOf(me, "Fisher's Talent").length, { tk, skips: skipsOf(me, "Fisher's Talent") });
}

console.log('After the Helga merge — Zero Point Ballad, Ancient Brass Dragon, Glyphbridge and craft, Lapis Orb, Hydroelectric Specimen');
{
  // Zero Point Ballad with X = 6: everything with toughness 6 or less dies; one of those cards (an opponent's here) comes back as yours.
  const { g, put } = pod([['Zero Point Ballad', 'Grizzly Bears'], ['Hill Giant']]);
  const me = g[0]; put(me, 'Grizzly Bears'); const hg = put(g[1], 'Hill Giant');
  require('../engine2/sim/effects').run(me, me.you.library.concat(me.you.hand).find(o => o.def.name === 'Zero Point Ballad').def.statics[0].a.effects, { src: me.you.library.find(o => o.def.name === 'Zero Point Ballad'), x: 6, spell: true });
  const mine = me.bf.filter(o => me.isCreature(o)).map(o => o.def.name);
  check('Zero Point Ballad (X = 6): both die, and one creature card put into a graveyard this way returns under its caster\'s control', mine.length === 1 && !g[1].bf.some(o => o.def.name === 'Hill Giant' && o.zone === 'battlefield') && !skipsOf(me, 'Zero Point Ballad').length, { mine, skips: skipsOf(me, 'Zero Point Ballad') });
}
{
  // Ancient Brass Dragon: the d20 result caps the total mana value of creature cards returned from any graveyard.
  const { g, put } = pod([['Ancient Brass Dragon', 'Grizzly Bears'], ['Hill Giant', 'Shivan Dragon']]);
  const me = g[0], ad = put(me, 'Ancient Brass Dragon');
  put(me, 'Grizzly Bears', 'graveyard'); put(g[1], 'Hill Giant', 'graveyard'); put(g[1], 'Shivan Dragon', 'graveyard');
  const bf0 = me.bf.length; fire(me, ad, 0, { event: 'deal_combat_damage', amount: 7 });
  const roll = (me.log || []).map(l => l.text || String(l)).reverse().find(l => /rolled \d+ \(d20\)/.test(l)); const x = roll ? +/rolled (\d+)/.exec(roll)[1] : null;
  const back = me.bf.slice(bf0).filter(o => me.isCreature(o));
  const mv = back.reduce((n, o) => n + o.def.mv, 0);
  check('Ancient Brass Dragon: creature cards from any graveyard come back, total mana value at most the roll', x != null && mv <= x && (x < 2 || back.length > 0) && !skipsOf(me, 'Ancient Brass Dragon').length, { x, back: back.map(o => o.def.name), skips: skipsOf(me, 'Ancient Brass Dragon') });
}
{
  // Unstable Glyphbridge: one creature of power 2 or less per player survives; the rest are destroyed. Craft turns it over.
  const { t, g, put } = pod([['Unstable Glyphbridge // Sandswirl Wanderglyph', 'Grizzly Bears', 'Hill Giant', 'Ornithopter'], ['Llanowar Elves', 'Serra Angel']]);
  const me = g[0], nm = me.you.library.find(o => /^Unstable Glyphbridge/.test(o.def.name)).def.name;
  const gb_ = put(me, 'Grizzly Bears'), hg = put(me, 'Hill Giant'), el = put(g[1], 'Llanowar Elves'), sa = put(g[1], 'Serra Angel');
  const ub = me.you.library.find(o => o.def.name === nm);
  require('../engine2/sim/effects').run(me, ub.def.triggers[0].a.effects, { src: ub, trigger: true });
  check('Unstable Glyphbridge: the Bears and the Elves (power 2 or less, one each) live; the Hill Giant and Serra Angel die', gb_.zone === 'battlefield' && el.zone === 'battlefield' && hg.zone !== 'battlefield' && sa.zone !== 'battlefield' && !skipsOf(me, nm).length, { bears: gb_.zone, elves: el.zone, giant: hg.zone, angel: sa.zone, skips: skipsOf(me, nm) });
  for (let i = 0; i < 5; i++) put(me, 'Plains'); put(me, 'Ornithopter');
  const u = put(me, nm); const rec = u.def.activated.find(r => /craft/i.test(r.a.text || ''));
  const info = me.activatable(u, rec); if (info) { me.activate(u, rec, info); me.flush(); }
  check('…craft with artifact: it and the Ornithopter are exiled, and it returns as Sandswirl Wanderglyph', !!info && u.zone === 'battlefield' && /Wanderglyph/.test(u.def.name) && me.you.exile.some(o => o.def.name === 'Ornithopter'), { info: !!info, zone: u.zone, name: u.def.name });
}
{
  // Lapis Orb of Dragonkind: scry 2 only when its own mana paid for a Dragon.
  const { g, put } = pod([['Lapis Orb of Dragonkind', 'Shivan Dragon', 'Grizzly Bears', 'Hill Giant', 'Ornithopter'], []]);
  const me = g[0], lo = put(me, 'Lapis Orb of Dragonkind'); let looked = 0; const kt = me.pilot.keepOnTop.bind(me.pilot); me.pilot.keepOnTop = (h, o) => { looked++; return kt(h, o); }; for (let i = 0; i < 5; i++) put(me, 'Mountain');
  const sd = put(me, 'Shivan Dragon', 'hand'); const info = me.castable(sd, 'hand'); me.cast(sd, info); me.flush();
  const paidByOrb = (sd.paidWith || []).includes(lo), scried = looked === 2;
  check('Lapis Orb: its mana pays for the Shivan Dragon and it scries 2', paidByOrb && scried && !skipsOf(me, 'Lapis Orb of Dragonkind').length, { paidByOrb, scried, skips: skipsOf(me, 'Lapis Orb of Dragonkind') });
}
{
  // Hydroelectric Specimen: the opponent's Shock at our Hill Giant now targets the Specimen.
  const { t, g, put } = pod([['Hydroelectric Specimen // Hydroelectric Laboratory', 'Hill Giant'], ['Shock']]);
  const me = g[0], opp = g[1], hg = put(me, 'Hill Giant'); put(opp, 'Mountain'); t.active = opp;
  opp.pilot.chooseAnyTarget = () => ({ obj: hg });
  const nm = me.you.library.find(o => /^Hydroelectric Specimen/.test(o.def.name)).def.name;
  me.pilot.respond = (h, v) => null;
  const sh = put(opp, 'Shock', 'hand'); opp.pilot.respond = () => null;
  // cast Shock, then (with it on the stack) the Specimen enters
  const T = t; const origPush = T.push.bind(T); let spec = null;
  T.push = it => { origPush(it); if (it.obj === sh && !spec) spec = put(me, nm); };
  opp.cast(sh, opp.castable(sh, 'hand')); opp.flush(); T.push = origPush;
  check('Hydroelectric Specimen: the Shock aimed at the Hill Giant hits the Specimen instead', !!spec && hg.damage === 0 && (spec.damage === 2 || spec.zone !== 'battlefield') && !skipsOf(me, nm).length, { giant: hg.damage, spec: spec && spec.damage, skips: skipsOf(me, nm) });
}

console.log('House pool — Anger, Swordtooth, Topiary Stomper, Socialite, Hero of Bretagard, Underrealm Lich, Grist, Dune Chanter');
{
  // Anger in the graveyard: your creatures have haste while you control a Mountain — not before.
  const { g, put } = pod([['Anger', 'Grizzly Bears', 'Mountain'], []]);
  const me = g[0], gb = put(me, 'Grizzly Bears'); put(me, 'Anger', 'graveyard'); me.dirty();
  const before = me.hasKw(gb, 'haste'); put(me, 'Mountain'); me.dirty();
  check('Anger: in the graveyard with a Mountain out, creatures you control have haste (and not without the Mountain)', !before && me.hasKw(gb, 'haste') && !skipsOf(me, 'Anger').length, { before, after: me.hasKw(gb, 'haste') });
}
{
  // Wayward Swordtooth can't attack or block until you have the city's blessing (ten permanents); Topiary Stomper until seven lands.
  const { g, put } = pod([['Wayward Swordtooth', 'Topiary Stomper', 'Forest'], []]);
  const me = g[0], ws = put(me, 'Wayward Swordtooth'), ts = put(me, 'Topiary Stomper'); me.dirty();
  const before = [me.hasKw(ws, 'cant_attack'), me.hasKw(ws, 'cant_block'), me.hasKw(ts, 'cant_attack')];
  for (let i = 0; i < 8; i++) { const f = me.you.library.find(o => o.def.name === 'Forest'); if (f) { me.move(f, 'battlefield'); } } me.dirty();
  const after = [me.hasKw(ws, 'cant_attack'), me.hasKw(ws, 'cant_block'), me.hasKw(ts, 'cant_attack')];
  check('Wayward Swordtooth and Topiary Stomper: barred at first; free once there are ten permanents / seven lands', before.every(Boolean) && !after.some(Boolean) && !skipsOf(me, 'Wayward Swordtooth').length && !skipsOf(me, 'Topiary Stomper').length, { before, after, lands: me.bf.filter(o => o.def.isLand).length });
}
{
  // Vampire Socialite: another Vampire enters with a +1/+1 counter only once an opponent has lost life this turn.
  const { g, put } = pod([['Vampire Socialite', 'Vampire Nighthawk', 'Grizzly Bears'], ['Hill Giant']]);
  const me = g[0]; put(me, 'Vampire Socialite'); const gb = put(me, 'Grizzly Bears');
  const quiet = put(me, 'Vampire Nighthawk'); const c0 = (quiet.counters || {})['+1/+1'] || 0;
  me.move(quiet, 'hand'); me.damageOpp(me.livingOpps()[0], 2, { src: gb, damage: true });
  me.move(quiet, 'battlefield'); const c1 = (quiet.counters || {})['+1/+1'] || 0;
  check('Vampire Socialite: no counter before an opponent lost life; one after', c0 === 0 && c1 === 1 && !skipsOf(me, 'Vampire Socialite').length, { c0, c1 });
}
{
  // Hero of Bretagard: five counters — flying and an Angel; fewer — neither.
  const { g, put } = pod([['Hero of Bretagard'], []]);
  const me = g[0], h = put(me, 'Hero of Bretagard'), F = require('../engine2/sim/filter');
  const angel = () => F.matches(me, { types: ['creature'], sub: ['Angel'] }, h);
  const b = [me.hasKw(h, 'flying'), angel()]; me.addCounter(h, '+1/+1', 5); me.dirty();
  check('Hero of Bretagard: with five counters it flies and is an Angel', !b[0] && !b[1] && me.hasKw(h, 'flying') && angel() && !me.hasKw(h, 'indestructible') && !skipsOf(me, 'Hero of Bretagard').length, { before: b, flying: me.hasKw(h, 'flying'), angel: angel() });
}
{
  // Underrealm Lich: a draw becomes look at three, one to hand, two to the graveyard.
  const { g, put } = pod([['Underrealm Lich', 'Grizzly Bears', 'Hill Giant', 'Forest', 'Mountain', 'Island'], []]);
  const me = g[0]; put(me, 'Underrealm Lich');
  const h0 = me.you.hand.length, gy0 = me.you.graveyard.length, l0 = me.you.library.length; me.draw(1);
  check('Underrealm Lich: drawing a card puts one of the top three into hand and two into the graveyard', me.you.hand.length === h0 + 1 && me.you.graveyard.length === gy0 + 2 && me.you.library.length === l0 - 3, { hand: me.you.hand.length - h0, gy: me.you.graveyard.length - gy0, lib: l0 - me.you.library.length });
}
{
  // Grist off the battlefield is a creature card: Raise Dead can return it.
  const { g, put } = pod([['Grist, the Hunger Tide', 'Raise Dead'], []]);
  const me = g[0], gr = put(me, 'Grist, the Hunger Tide', 'graveyard'), F = require('../engine2/sim/filter');
  check('Grist, the Hunger Tide: in the graveyard it is an Insect creature card', F.matches(me, { types: ['creature'], zone: 'graveyard' }, gr) && F.matches(me, { sub: ['Insect'] }, gr) && !skipsOf(me, 'Grist, the Hunger Tide').length, { skips: skipsOf(me, 'Grist, the Hunger Tide') });
}
{
  // Dune Chanter: your lands are Deserts.
  const { g, put } = pod([['Dune Chanter', 'Forest'], []]);
  const me = g[0], fo = put(me, 'Forest'), F = require('../engine2/sim/filter');
  const b = F.matches(me, { types: ['land'], sub: ['Desert'] }, fo); put(me, 'Dune Chanter'); me.dirty();
  check('Dune Chanter: a Forest you control is a Desert once it is out', !b && F.matches(me, { types: ['land'], sub: ['Desert'] }, fo) && !skipsOf(me, 'Dune Chanter').length, { before: b });
}

console.log('Clash — Pulling Teeth, Lash Out');
for (const win of [true, false]) {
  // Pulling Teeth: the clash decides two cards or one. Our top card is a Hill Giant (4) or a Swamp (0); theirs an Island (0) or Serra Angel (5).
  const { g, put } = pod([['Pulling Teeth', 'Hill Giant', 'Swamp'], ['Island', 'Serra Angel', 'Grizzly Bears', 'Llanowar Elves', 'Shock']]);
  const me = g[0], opp = g[1]; for (let i = 0; i < 2; i++) put(me, 'Swamp');
  for (const n of ['Grizzly Bears', 'Llanowar Elves', 'Shock']) put(opp, n, 'hand');
  const top = (h, n) => { const lib = h.you.library, i = lib.findIndex(o => o.def.name === n); lib.unshift(lib.splice(i, 1)[0]); };
  top(me, win ? 'Hill Giant' : 'Swamp'); top(opp, win ? 'Island' : 'Serra Angel');
  const pt = put(me, 'Pulling Teeth', 'hand'), h0 = opp.you.hand.length;
  const info = me.castable(pt, 'hand'); me.cast(pt, info); me.flush();
  const lost = h0 - opp.you.hand.length, said = (me.log || []).map(l => l.text || String(l)).find(l => /clash with/.test(l));
  check(`Pulling Teeth (${win ? 'won' : 'lost'} the clash): the opponent discards ${win ? 'two cards' : 'one'}`, !!info && lost === (win ? 2 : 1) && !!said && !skipsOf(me, 'Pulling Teeth').length, { lost, said, skips: skipsOf(me, 'Pulling Teeth') });
}
{
  // Lash Out: 3 to the creature; a won clash also hits its controller for 3.
  const { g, put } = pod([['Lash Out', 'Hill Giant', 'Mountain', 'Mountain'], ['Island', 'Grizzly Bears']]);
  const me = g[0], opp = g[1]; put(me, 'Mountain'); put(me, 'Mountain'); const sa = put(opp, 'Grizzly Bears');
  const top = (h, n) => { const lib = h.you.library, i = lib.findIndex(o => o.def.name === n); lib.unshift(lib.splice(i, 1)[0]); };
  top(me, 'Hill Giant'); top(opp, 'Island');
  const lo = put(me, 'Lash Out', 'hand'), life0 = me.livingOpps()[0].life;
  me.cast(lo, me.castable(lo, 'hand')); me.flush();
  check('Lash Out (won the clash): the Grizzly Bears die and 3 to its controller', sa.zone !== 'battlefield' && me.livingOpps()[0].life === life0 - 3 && !skipsOf(me, 'Lash Out').length, { bears: sa.zone, life: life0 - me.livingOpps()[0].life, skips: skipsOf(me, 'Lash Out') });
}

console.log('Escape — Uro, Titan of Nature\'s Wrath');
{
  const uroName = "Uro, Titan of Nature's Wrath";
  const { g, put } = pod([[uroName, 'Grizzly Bears', 'Hill Giant', 'Shock', 'Raise Dead', 'Llanowar Elves', 'Serra Angel', 'Forest', 'Forest', 'Island', 'Island'], []]);
  const me = g[0]; for (const n of ['Forest', 'Forest', 'Island', 'Island']) put(me, n);
  const uro = put(me, uroName, 'graveyard'); for (const n of ['Grizzly Bears', 'Hill Giant', 'Shock', 'Raise Dead', 'Llanowar Elves']) put(me, n, 'graveyard');
  const short = me.castable(uro, 'escape');   // five others: just enough
  const life0 = me.you.life, info = me.castable(uro, 'escape'); if (info) { me.cast(uro, info); me.flush(); }
  check('Uro escapes: {G}{G}{U}{U} and five other graveyard cards exiled; it stays (it escaped) and its enter trigger gains 3', !!short && !!info && uro.zone === 'battlefield' && me.you.graveyard.length === 0 && me.you.exile.length >= 4 && me.you.life === life0 + 3 && !skipsOf(me, uroName).length, { info: !!info, zone: uro.zone, exiled: me.you.exile.length, gy: me.you.graveyard.map(o => o.def.name), life: me.you.life - life0, skips: skipsOf(me, uroName) });
}
{
  const uroName = "Uro, Titan of Nature's Wrath";
  const { g, put } = pod([[uroName, 'Forest', 'Island', 'Forest'], []]);
  const me = g[0]; for (const n of ['Forest', 'Island', 'Forest']) put(me, n);
  const uro = put(me, uroName, 'hand'), info = me.castable(uro, 'hand'); me.cast(uro, info); me.flush();
  check('Uro cast from hand: sacrificed as it enters (it did not escape)', uro.zone === 'graveyard' && !uro.escaped, { zone: uro.zone });
  check('…and with four cards in the graveyard it cannot escape', !me.castable(uro, 'escape'));
}

console.log('Reached after the escape/clash batch — Sandswirl Wanderglyph, Restless Vinestalk, Full Throttle, Leyline Tyrant');
{
  // Sandswirl Wanderglyph: an opponent who casts a spell on their own turn can't attack its controller this turn.
  const GB = 'Unstable Glyphbridge // Sandswirl Wanderglyph';
  const { t, g, put } = pod([[GB], ['Shock', 'Mountain', 'Hill Giant'], ['Grizzly Bears']]);
  const me = g[0], opp = g[1], wg = put(me, me.you.library.find(o => o.def.name === GB).def.name);
  wg.frontDef = wg.def; wg.def = wg.def.backDef; me.dirty();
  put(opp, 'Mountain'); const hg = put(opp, 'Hill Giant'); turnOf(t, opp, 'o2');
  const sh = put(opp, 'Shock', 'hand'); opp.cast(sh, opp.castable(sh, 'hand')); opp.flush(); t.settle && t.settle();
  const pMe = opp.opps.find(p => p.game === me), p3 = opp.opps.find(p => p.game === g[2]);
  check('Sandswirl Wanderglyph: the opponent who cast Shock on their turn may not attack its controller, and may attack the other player', /Wanderglyph/.test(wg.def.name) && !opp.mayAttackAt(hg, pMe) && opp.mayAttackAt(hg, p3) && !skipsOf(me, GB).length, { name: wg.def.name, me: opp.mayAttackAt(hg, pMe), other: opp.mayAttackAt(hg, p3), skips: skipsOf(me, GB) });
}
{
  // Restless Vinestalk attacks: the opponents' Serra Angel has base power and toughness 3/3 until end of turn.
  const { t, g, put } = pod([['Restless Vinestalk'], ['Serra Angel']]);
  const me = g[0], rv = put(me, 'Restless Vinestalk'), sa = put(g[1], 'Serra Angel');
  fire(me, rv, 0, { event: 'attack' });
  const ch = g[1].chars(sa);
  check('Restless Vinestalk: the Serra Angel it picks is a 3/3 this turn', ch.power === 3 && ch.toughness === 3 && !skipsOf(me, 'Restless Vinestalk').length, { ch, skips: skipsOf(me, 'Restless Vinestalk') });
}
{
  // Full Throttle: two more combats, and at the start of each, creatures that attacked untap.
  const { t, g, put } = pod([['Full Throttle', 'Grizzly Bears', 'Mountain', 'Mountain', 'Mountain', 'Mountain', 'Mountain', 'Mountain'], ['Hill Giant']]);
  const me = g[0], opp = g[1]; for (let i = 0; i < 6; i++) put(me, 'Mountain'); const gb = put(me, 'Grizzly Bears');
  t.active = me; const ft = put(me, 'Full Throttle', 'hand'); const info = me.castable(ft, 'hand'); me.cast(ft, info); me.flush();
  const life0 = me.livingOpps()[0].life, pOf = h => me.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  me.pilot.chooseAttackers = h => { if (gb.tapped) return []; h.attackPlan = new Map([[gb, pOf(opp)]]); return [gb]; };
  me.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  for (let c = 0; c <= me.extraCombats && c < 6; c++) me.combatPhase(c); me.flush();
  check('Full Throttle: three combats, the Grizzly Bears untapped and attacked in each (6 damage)', !!info && life0 - me.livingOpps()[0].life === 6 && !skipsOf(me, 'Full Throttle').length, { info: !!info, dealt: life0 - me.livingOpps()[0].life, extra: me.extraCombats, skips: skipsOf(me, 'Full Throttle') });
}
{
  // Leyline Tyrant dies with {R}{R}{R} open: 3 damage to any target.
  const { t, g, put } = pod([['Leyline Tyrant', 'Mountain', 'Mountain', 'Mountain'], ['Hill Giant']]);
  const me = g[0]; for (let i = 0; i < 3; i++) put(me, 'Mountain'); const lt = put(me, 'Leyline Tyrant');
  const life0 = me.livingOpps()[0].life; me.destroy ? me.destroy(lt) : me.move(lt, 'graveyard'); me.flush(); t.settle && t.settle(); me.flush();
  const hg = g[1].bf.find(o => o.def.name === 'Hill Giant');
  const dealt = (life0 - me.livingOpps()[0].life) + (hg ? hg.damage : 0);
  check('Leyline Tyrant: dying with three red open, it pays {R}{R}{R} and deals 3 damage', dealt === 3 && me.bf.filter(o => o.def.name === 'Mountain' && o.tapped).length === 3 && !skipsOf(me, 'Leyline Tyrant').length, { dealt, skips: skipsOf(me, 'Leyline Tyrant') });
}

console.log('Sieges and hideaway — Windcrag Siege, Palace Siege, Windbrisk Heights');
for (const want of ['dragons', 'khans']) {
  // Palace Siege: the chosen option's upkeep trigger only.
  const { g, put } = pod([['Palace Siege', 'Hill Giant'], ['Hill Giant']], { pilot: { chooseNamedMode: () => want } });
  const me = g[0]; const gb = put(me, 'Hill Giant', 'graveyard'); const ps = put(me, 'Palace Siege');
  const life0 = me.you.life, opp0 = me.livingOpps()[0].life;
  me.emit('upkeep'); me.flush();
  const drained = me.you.life === life0 + 2 && me.livingOpps()[0].life === opp0 - 2, back = gb.zone === 'hand';
  check(`Palace Siege (${want}): ${want === 'dragons' ? 'drains 2 at upkeep, returns nothing' : 'returns the Hill Giant at upkeep, drains nothing'}`, ps.chosenMode === want && (want === 'dragons' ? drained && !back : back && !drained) && !skipsOf(me, 'Palace Siege').length, { mode: ps.chosenMode, drained, back, skips: skipsOf(me, 'Palace Siege') });
}
{
  // Windcrag Siege, Mardu: attack triggers trigger twice; Jeskai's Goblin does not come.
  const { g, put } = pod([['Windcrag Siege'], []], { pilot: { chooseNamedMode: () => 'mardu' } });
  const me = g[0], ws = put(me, 'Windcrag Siege'); me.dirty();
  const toks0 = me.bf.filter(o => o.isToken).length; me.emit('upkeep'); me.flush();
  check('Windcrag Siege (Mardu): attack triggers doubled, no upkeep Goblin', ws.chosenMode === 'mardu' && (me.rules().attackTrigExtra || 0) === 1 && me.bf.filter(o => o.isToken).length === toks0 && !skipsOf(me, 'Windcrag Siege').length, { extra: me.rules().attackTrigExtra, toks: me.bf.filter(o => o.isToken).length - toks0 });
}
{
  // Windbrisk Heights: hideaway as it enters — one of the top four exiled face down, three to the bottom.
  const { g, put } = pod([['Windbrisk Heights', 'Hill Giant', 'Grizzly Bears', 'Serra Angel', 'Shock', 'Plains', 'Plains'], []]);
  const me = g[0], lib0 = me.you.library.length; const wh = put(me, 'Windbrisk Heights');
  check('Windbrisk Heights: hideaway 4 — a card exiled under it, and it enters tapped', !!wh.hidden && wh.hidden.zone === 'exile' && wh.tapped && me.you.library.length === lib0 - 2 && !skipsOf(me, 'Windbrisk Heights').length, { hidden: wh.hidden && wh.hidden.def.name, tapped: wh.tapped, skips: skipsOf(me, 'Windbrisk Heights') });
}

console.log('Single-blocker house cards — Archetype of Aggression, Mishra, Caretaker\'s Talent');
{
  // Archetype of Aggression: our creatures trample; an opponent's lose it.
  const { g, put } = pod([['Archetype of Aggression', 'Grizzly Bears'], ['Hill Giant']]);
  const me = g[0], gb = put(me, 'Grizzly Bears'); put(me, 'Archetype of Aggression');
  const hg = put(g[1], 'Hill Giant'); hg.mods = [{ kw: 'trample' }]; g[1].dirty(); me.dirty();
  check('Archetype of Aggression: the Grizzly Bears have trample; the opponent\'s Hill Giant can\'t have it', me.hasKw(gb, 'trample') && !g[1].hasKw(hg, 'trample') && !skipsOf(me, 'Archetype of Aggression').length, { bears: me.hasKw(gb, 'trample'), giant: g[1].hasKw(hg, 'trample') });
}
{
  // Mishra, Claimed by Gix attacks with two others: each opponent loses 3, we gain 3; no meld without the Dragon Engine.
  const { t, g, put } = pod([['Mishra, Claimed by Gix', 'Hill Giant', 'Llanowar Elves'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0], mi = put(me, 'Mishra, Claimed by Gix'), hg = put(me, 'Hill Giant'), el = put(me, 'Llanowar Elves');
  const life0 = me.you.life, o0 = me.livingOpps().map(p => p.life);
  attackWith(t, me, [[mi, g[1]], [hg, g[1]], [el, g[2]]]);
  const lost = me.livingOpps().map((p, i) => o0[i] - p.life);
  check('Mishra, Claimed by Gix: three attackers — each opponent loses 3 (plus combat damage), we gain 3; Mishra stays', me.you.life === life0 + 3 && lost.every(x => x >= 3) && mi.zone === 'battlefield' && !skipsOf(me, 'Mishra, Claimed by Gix').length, { gain: me.you.life - life0, lost, zone: mi.zone, skips: skipsOf(me, 'Mishra, Claimed by Gix') });
}
{
  // Caretaker's Talent: level 2 copies a token of ours; level 3 makes creature tokens +2/+2.
  const { g, put } = pod([["Caretaker's Talent", 'Plains', 'Plains', 'Plains', 'Plains', 'Plains'], []]);
  const me = g[0]; for (let i = 0; i < 5; i++) put(me, 'Plains'); const ct = put(me, "Caretaker's Talent");
  require('../engine2/sim/effects').run(me, [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: 'Soldier', types: 'Creature — Soldier', pt: '1/1', colors: ['W'] }, target: { who: 'you' } }], { src: ct }); me.flush();
  const tok = () => me.bf.filter(o => o.isToken && o.def.name === 'Soldier');
  const l2 = ct.def.activated.find(r => r.levelUp === 2), l3 = ct.def.activated.find(r => r.levelUp === 3);
  let i2 = me.activatable(ct, l2); if (i2) { me.activate(ct, l2, i2); me.flush(); }
  const after2 = tok().length;
  let i3 = me.activatable(ct, l3); if (i3) { me.activate(ct, l3, i3); me.flush(); }
  const ch = tok()[0] && me.chars(tok()[0]);
  check("Caretaker's Talent: level 2 copies the Soldier token; level 3 makes it 3/3", after2 === 2 && !!ch && ch.power === 3 && ch.toughness === 3 && !skipsOf(me, "Caretaker's Talent").length, { after2, ch, lv: ct.level, skips: skipsOf(me, "Caretaker's Talent") });
}

{
  // Kaito, Bane of Nightmares: a 3/4 Ninja creature with hexproof during its controller's turn only.
  const KA = 'Kaito, Bane of Nightmares';
  const { t, g, put } = pod([[KA], ['Hill Giant']]);
  const me = g[0], k = put(me, KA); k.counters = { loyalty: 4 }; me.dirty();
  const F = require('../engine2/sim/filter');
  const mine = [me.isCreature(k), me.chars(k).power, me.chars(k).toughness, me.hasKw(k, 'hexproof'), F.matches(me, { sub: ['Ninja'] }, k)];
  turnOf(t, g[1], 'o2'); me.dirty();
  const theirs = [me.isCreature(k), me.hasKw(k, 'hexproof')];
  check('Kaito, Bane of Nightmares: on our turn a 3/4 Ninja creature with hexproof; on theirs a planeswalker only', mine.join() === 'true,3,4,true,true' && theirs.join() === 'false,false' && !skipsOf(me, KA).length, { mine, theirs, skips: skipsOf(me, KA) });
}

{
  // Temple Altisaur: the Shock at our other Dinosaur deals 1; at the Altisaur itself, all 2.
  const { g, put } = pod([['Temple Altisaur', 'Regisaur Alpha'], ['Shock']]);
  const me = g[0], ta = put(me, 'Temple Altisaur'), ra = put(me, 'Regisaur Alpha');
  const a = g[1].shieldCreature(ra, 2), b = g[1].shieldCreature(ta, 2);
  check('Temple Altisaur: 2 damage to the Regisaur Alpha becomes 1; to the Altisaur itself stays 2', a === 1 && b === 2 && !skipsOf(me, 'Temple Altisaur').length, { a, b });
}
{
  // Nyxbloom Ancient: a Forest makes three green.
  const { g, put } = pod([['Nyxbloom Ancient', 'Forest', 'Forest'], []]);
  const me = g[0]; put(me, 'Forest'); put(me, 'Forest'); const a0 = me.available(); put(me, 'Nyxbloom Ancient'); me.dirty();
  check('Nyxbloom Ancient: two Forests make six mana', a0 === 2 && me.available() === 6 && !skipsOf(me, 'Nyxbloom Ancient').length, { before: a0, after: me.available() });
}

{
  // Expel the Interlopers: the AI chooses 3 — the opponent's Serra Angel and Hill Giant die, our Grizzly Bears live.
  const { g, put } = pod([['Expel the Interlopers', 'Llanowar Elves', 'Plains', 'Plains', 'Plains', 'Plains', 'Plains', 'Plains'], ['Serra Angel', 'Hill Giant']]);
  const me = g[0]; for (let i = 0; i < 6; i++) put(me, 'Plains'); const el = put(me, 'Llanowar Elves');
  const sa = put(g[1], 'Serra Angel'), hg = put(g[1], 'Hill Giant');
  const ex = put(me, 'Expel the Interlopers', 'hand'), info = me.castable(ex, 'hand'); me.cast(ex, info); me.flush();
  check('Expel the Interlopers: chooses 2 or 3; the Serra Angel and Hill Giant die, the Llanowar Elves live', !!info && [2, 3].includes(ex.chosenNumber) && sa.zone !== 'battlefield' && hg.zone !== 'battlefield' && el.zone === 'battlefield' && !skipsOf(me, 'Expel the Interlopers').length, { n: ex.chosenNumber, angel: sa.zone, giant: hg.zone, elves: el.zone, skips: skipsOf(me, 'Expel the Interlopers') });
}

console.log('Every card tried — owner-deck cards the per-card pass found');
{
  // Redirect Lightning: the opponent's Shock at our Hill Giant; we answer, paying {2} (cheaper than 5 life), and it hits their Grizzly Bears.
  const { t, g, put } = pod([['Redirect Lightning', 'Hill Giant', 'Mountain'], ['Shock', 'Grizzly Bears']]);
  const me = g[0], opp = g[1], hg = put(me, 'Hill Giant'); for (let i = 0; i < 3; i++) put(me, 'Mountain');
  const gb = put(opp, 'Grizzly Bears'); put(opp, 'Mountain'); t.active = opp;
  opp.pilot.chooseAnyTarget = () => ({ obj: hg }); opp.pilot.respond = () => null;
  const rl = put(me, 'Redirect Lightning', 'hand'), life0 = me.you.life;
  const sh = put(opp, 'Shock', 'hand');
  opp.cast(sh, opp.castable(sh, 'hand')); t.settle(); opp.flush();
  check('Redirect Lightning: cast in answer for {R}+{2}; the Shock kills their Grizzly Bears, our Hill Giant unhurt', rl.zone === 'graveyard' && hg.damage === 0 && gb.zone !== 'battlefield' && me.you.life === life0 && me.bf.filter(o => o.def.name === 'Mountain' && o.tapped).length === 3 && !skipsOf(me, 'Redirect Lightning').length, { rl: rl.zone, giant: hg.damage, bears: gb.zone, life: me.you.life - life0, skips: skipsOf(me, 'Redirect Lightning') });
  // short of mana: 5 life instead
  const b = pod([['Redirect Lightning', 'Mountain'], []]); const m2 = b.g[0]; b.put(m2, 'Mountain');
  const r2 = b.put(m2, 'Redirect Lightning', 'hand'), i2 = m2.castable(r2, 'hand');
  check('…with only {R} it is castable for 5 life', !!i2 && !i2.lifeOr && i2.cost.generic === 0, i2 && { lifeOr: !!i2.lifeOr, cost: i2.cost });
}
{
  // Water Wings: our Grizzly Bears is a 4/4 flier with hexproof until end of turn.
  const { g, put } = pod([['Water Wings', 'Grizzly Bears', 'Island'], ['Hill Giant']]);
  const me = g[0]; put(me, 'Island'); put(me, 'Island'); const gb = put(me, 'Grizzly Bears'); put(g[1], 'Hill Giant');
  const ww = put(me, 'Water Wings', 'hand'); me.cast(ww, me.castable(ww, 'hand')); me.flush();
  const ch = me.chars(gb);
  check('Water Wings: the Grizzly Bears is a 4/4 with flying and hexproof', ch.power === 4 && ch.toughness === 4 && me.hasKw(gb, 'flying') && me.hasKw(gb, 'hexproof') && !skipsOf(me, 'Water Wings').length, { ch: [ch.power, ch.toughness], skips: skipsOf(me, 'Water Wings') });
}
{
  // Jolrael: {4}{G}{G}: creatures we control are X/X, X = cards in hand (3).
  const { g, put } = pod([['Jolrael, Mwonvuli Recluse', 'Grizzly Bears', 'Forest', 'Hill Giant', 'Serra Angel', 'Shock'], []]);
  const me = g[0]; for (let i = 0; i < 6; i++) put(me, 'Forest'); const jo = put(me, 'Jolrael, Mwonvuli Recluse'), gb = put(me, 'Grizzly Bears');
  for (const n of ['Hill Giant', 'Serra Angel', 'Shock']) put(me, n, 'hand');
  const rec = jo.def.activated[0], info = me.activatable(jo, rec); if (info) { me.activate(jo, rec, info); me.flush(); }
  const a = me.chars(gb), b = me.chars(jo);
  check('Jolrael: with 3 cards in hand, the Grizzly Bears and Jolrael are 3/3', !!info && a.power === 3 && a.toughness === 3 && b.power === 3 && !skipsOf(me, 'Jolrael, Mwonvuli Recluse').length, { bears: [a.power, a.toughness], jo: [b.power, b.toughness], skips: skipsOf(me, 'Jolrael, Mwonvuli Recluse') });
}
{
  // Rites of Flourishing: each player draws one more in their draw step — we and an opponent.
  const { t, g, put } = pod([['Rites of Flourishing'], ['Hill Giant']]);
  const me = g[0], opp = g[1]; put(me, 'Rites of Flourishing');
  const h0 = me.you.hand.length, o0 = opp.you.hand.length;
  t.active = me; me.emit('draw_step'); me.flush(); t.settle();
  t.active = opp; opp.emit('draw_step'); opp.flush(); t.settle(); me.flush(); opp.flush();
  check('Rites of Flourishing: our draw step and the opponent\'s each draw that player one more card', me.you.hand.length === h0 + 1 && opp.you.hand.length === o0 + 1 && !skipsOf(me, 'Rites of Flourishing').length, { me: me.you.hand.length - h0, opp: opp.you.hand.length - o0, skips: skipsOf(me, 'Rites of Flourishing') });
}
{
  // Ghirapur Orrery: an opponent's upkeep with an empty hand — they draw three; with cards in hand, nothing.
  const { t, g, put } = pod([['Ghirapur Orrery', 'Shock'], ['Hill Giant']]);
  const me = g[0], opp = g[1]; put(me, 'Ghirapur Orrery'); put(me, 'Shock', 'hand');
  for (const o of opp.you.hand.slice()) opp.move(o, 'graveyard');
  t.active = opp; opp.emit('upkeep'); opp.flush(); t.settle(); me.flush();
  const got = opp.you.hand.length, mine0 = me.you.hand.length;
  t.active = me; me.emit('upkeep'); me.flush();
  check('Ghirapur Orrery: the opponent with no cards draws three in their upkeep; we, with cards, draw none', got === 3 && me.you.hand.length === mine0 && !skipsOf(me, 'Ghirapur Orrery').length, { got, mine: me.you.hand.length - mine0, skips: skipsOf(me, 'Ghirapur Orrery') });
}

{
  // Risona: two of the opponent's creatures hit us in one combat — one indestructible counter comes off (once per combat).
  const { t, g, put } = pod([['Risona, Asari Commander'], ['Hill Giant', 'Grizzly Bears']]);
  const me = g[0], opp = g[1], ri = put(me, 'Risona, Asari Commander'); ri.counters = { indestructible: 2 }; me.dirty();
  const hg = put(opp, 'Hill Giant'), gb = put(opp, 'Grizzly Bears');
  attackWith(t, opp, [[hg, me], [gb, me]]); t.settle(); me.flush();
  check('Risona: combat damage dealt to us takes one indestructible counter off it', (ri.counters.indestructible || 0) === 1 && !skipsOf(me, 'Risona, Asari Commander').length, { counters: ri.counters, skips: skipsOf(me, 'Risona, Asari Commander') });
}

{
  // Flourishing Defenses: a -1/-1 counter on the opponent's Hill Giant makes an Elf Warrior; a +1/+1 counter on ours does not.
  const { g, put } = pod([['Flourishing Defenses', 'Grizzly Bears'], ['Hill Giant']]);
  const me = g[0]; put(me, 'Flourishing Defenses'); const gb = put(me, 'Grizzly Bears'), hg = put(g[1], 'Hill Giant');
  const elves = () => me.bf.filter(o => o.isToken && o.def.name === 'Elf Warrior').length;
  me.addCounter(hg, '-1/-1', 1); me.flush(); const a = elves();
  me.addCounter(gb, '+1/+1', 1); me.flush(); const b = elves();
  check('Flourishing Defenses: a -1/-1 counter on a creature makes an Elf Warrior; a +1/+1 counter does not', a === 1 && b === 1 && !skipsOf(me, 'Flourishing Defenses').length, { a, b, skips: skipsOf(me, 'Flourishing Defenses') });
}

{
  // Ajani Unrelenting: each loyalty ability makes a Cadet; −3 deals 4 to each creature but our tokens.
  const { g, put } = pod([['Ajani Unrelenting', 'Grizzly Bears'], ['Hill Giant']]);
  const me = g[0], aj = put(me, 'Ajani Unrelenting'); aj.counters = { loyalty: 6 }; const gb = put(me, 'Grizzly Bears'), hg = put(g[1], 'Hill Giant');
  const cadets = () => me.bf.filter(o => o.isToken && o.def.name === 'Cadet');
  me.activateLoyalty(aj, aj.def.loyaltyAbilities.find(r => r.loyalty === 1)); me.flush();
  const a = cadets().length; aj.used = {};
  me.activateLoyalty(aj, aj.def.loyaltyAbilities.find(r => r.loyalty === -3)); me.flush(); g[1].flush();
  const b = cadets();
  check('Ajani Unrelenting: +1 makes a Cadet; −3 makes another and kills the Hill Giant and Grizzly Bears, not the Cadets', a === 1 && b.length === 2 && b.every(o => o.zone === 'battlefield') && gb.zone !== 'battlefield' && hg.zone !== 'battlefield' && !skipsOf(me, 'Ajani Unrelenting').length, { a, b: b.length, bears: gb.zone, giant: hg.zone, skips: skipsOf(me, 'Ajani Unrelenting') });
}

{
  // Flame of Anor: with a Wizard (Talrand) two modes — 5 to their Hill Giant and destroy their Sol Ring; without one, one mode.
  const cast = wizard => {
    const { g, put } = pod([['Flame of Anor', 'Talrand, Sky Summoner', 'Mountain', 'Island'], ['Hill Giant', 'Sol Ring']]);
    const me = g[0]; put(me, 'Mountain'); put(me, 'Island'); put(me, 'Mountain'); if (wizard) put(me, 'Talrand, Sky Summoner');
    const hg = put(g[1], 'Hill Giant'), sr = put(g[1], 'Sol Ring');
    me.pilot.chooseModes = (h, e) => [2, 1].slice(0, e.modes.choose || 1);      // as a person would: the Hill Giant, then the Sol Ring
    const fl = put(me, 'Flame of Anor', 'hand'); me.cast(fl, me.castable(fl, 'hand')); me.flush(); g[1].flush();
    return { n: [hg, sr].filter(o => o.zone !== 'battlefield').length, skips: skipsOf(me, 'Flame of Anor') };
  };
  const a = cast(true), b = cast(false);
  check('Flame of Anor: with a Wizard two modes — the Hill Giant and the Sol Ring both go; without, one mode', a.n === 2 && b.n === 1 && !a.skips.length && !b.skips.length, { a, b });
}

{
  // Suplex: 3 damage to their Hill Giant — it dies, so it is exiled, not put into the graveyard.
  const { g, put } = pod([['Suplex', 'Mountain'], ['Hill Giant', 'Sol Ring']]);
  const me = g[0]; for (let i = 0; i < 2; i++) put(me, 'Mountain'); const hg = put(g[1], 'Hill Giant'); put(g[1], 'Sol Ring');
  me.pilot.chooseModes = () => [0];
  const sx = put(me, 'Suplex', 'hand'); me.cast(sx, me.castable(sx, 'hand')); me.flush(); g[1].flush();
  check('Suplex: the Hill Giant it kills is exiled instead', hg.zone === 'exile' && !skipsOf(me, 'Suplex').length, { zone: hg.zone, skips: skipsOf(me, 'Suplex') });
}
{
  // Shadowspear {1}: the opponent's indestructible, hexproof creature loses both until end of turn — a Shock can then target and kill it.
  const { g, put } = pod([['Shadowspear', 'Mountain'], ['Grizzly Bears']]);
  const me = g[0]; put(me, 'Mountain'); const sp = put(me, 'Shadowspear'); const gb = put(g[1], 'Grizzly Bears');
  gb.mods = [{ kw: 'hexproof', until: 'permanent' }, { kw: 'indestructible', until: 'permanent' }]; g[1].dirty();
  const rec = sp.def.activated.find(r => /lose hexproof/i.test(r.a.text || '')), info = me.activatable(sp, rec);
  if (info) { me.activate(sp, rec, info); me.flush(); }
  check('Shadowspear: the opponent\'s Grizzly Bears loses hexproof and indestructible', !!info && !g[1].hasKw(gb, 'hexproof') && !g[1].hasKw(gb, 'indestructible') && g[1].destroy(gb) && !skipsOf(me, 'Shadowspear').length, { hex: g[1].hasKw(gb, 'hexproof'), ind: g[1].hasKw(gb, 'indestructible'), skips: skipsOf(me, 'Shadowspear') });
}
{
  // All-Fates Scroll: {7}, {T}, sacrifice: draw one card per differently named land (Forest, Island, Mountain: 3).
  const { g, put } = pod([['All-Fates Scroll', 'Forest x3', 'Island x3', 'Mountain x3'], []]);
  const me = g[0]; for (const n of ['Forest', 'Forest', 'Forest', 'Island', 'Island', 'Island', 'Mountain', 'Mountain']) put(me, n); const sc = put(me, 'All-Fates Scroll');
  const h0 = me.you.hand.length, rec = sc.def.activated[0], info = me.activatable(sc, rec);
  if (info) { me.activate(sc, rec, info); me.flush(); }
  check('All-Fates Scroll: three land names — draw three', !!info && me.you.hand.length === h0 + 3 && !skipsOf(me, 'All-Fates Scroll').length, { drew: me.you.hand.length - h0, info: !!info, skips: skipsOf(me, 'All-Fates Scroll') });
}

{
  // Tamiyo, Field Researcher −7: the emblem — the Hill Giant is cast from hand with no land at all.
  const { g, put } = pod([['Tamiyo, Field Researcher', 'Hill Giant'], []]);
  const me = g[0], tm = put(me, 'Tamiyo, Field Researcher'); tm.counters = { loyalty: 8 };
  me.activateLoyalty(tm, tm.def.loyaltyAbilities.find(r => /emblem/i.test(r.a.text || ''))); me.flush();
  const hg = put(me, 'Hill Giant', 'hand'), info = me.castable(hg, 'hand');
  check('Tamiyo, Field Researcher: after the emblem the Hill Giant is castable for nothing', !!info && info.cost.generic + info.cost.pips.length === 0 && !skipsOf(me, 'Tamiyo, Field Researcher').length, { info: info && info.cost, skips: skipsOf(me, 'Tamiyo, Field Researcher') });
}
{
  // Ral, Crackling Wit −10: instants and sorceries have storm — Opt, then Shock: the Shock resolves twice.
  const { g, put } = pod([['Ral, Crackling Wit', 'Opt', 'Shock', 'Mountain', 'Island'], ['Hill Giant']]);
  const me = g[0], rl = put(me, 'Ral, Crackling Wit'); rl.counters = { loyalty: 11 }; put(me, 'Mountain'); put(me, 'Island');
  me.activateLoyalty(rl, rl.def.loyaltyAbilities.find(r => /emblem/i.test(r.a.text || ''))); me.flush();
  const life0 = g[1].you.life;
  me.pilot.chooseAnyTarget = () => ({ opp: me.opps[0] });
  const op = put(me, 'Opt', 'hand'); me.cast(op, me.castable(op, 'hand')); me.flush();
  const sh = put(me, 'Shock', 'hand'); me.cast(sh, me.castable(sh, 'hand')); me.flush();
  check('Ral, Crackling Wit: with the emblem the Shock after the Opt deals 2 twice', life0 - g[1].you.life === 4 && !skipsOf(me, 'Ral, Crackling Wit').length, { lost: life0 - g[1].you.life, skips: skipsOf(me, 'Ral, Crackling Wit') });
}

{
  // Flashback (the card): the Shock in our graveyard gains flashback; cast from there for {R}, then exiled.
  const { g, put } = pod([['Flashback', 'Shock x2', 'Mountain'], []]);
  const me = g[0]; put(me, 'Mountain'); put(me, 'Mountain'); const sh = put(me, 'Shock', 'graveyard');
  const fb = put(me, 'Flashback', 'hand'); me.cast(fb, me.castable(fb, 'hand')); me.flush();
  const info = me.castable(sh, 'flashback');
  if (info) { me.cast(sh, info); me.flush(); }
  check('Flashback: the Shock gains flashback, is cast from the graveyard for {R} and exiled', !!info && info.cost.pips.length === 1 && sh.zone === 'exile' && !skipsOf(me, 'Flashback').length, { info: info && info.cost, zone: sh.zone, skips: skipsOf(me, 'Flashback') });
  check('…and the grant lasts this turn only', (() => { const s2 = put(me, 'Shock', 'graveyard'); s2.fbGrant = 'old'; return !me.castable(s2, 'flashback'); })());
}

{
  // Ketria Triome: cycling {3} from hand draws a card (its IR files the amount as "Cycling").
  const { g, put } = pod([['Ketria Triome', 'Island x3', 'Shock'], []]);
  const me = g[0]; for (let i = 0; i < 3; i++) put(me, 'Island'); const kt = put(me, 'Ketria Triome', 'hand');
  const h0 = me.you.hand.length, rec = kt.def.handAbilities[0], info = rec && me.handActivatable(kt, rec);
  if (info) { me.activateFromHand(kt, rec, info); me.flush(); }
  check('Ketria Triome: cycled for {3}, it goes to the graveyard and a card is drawn', !!info && kt.zone === 'graveyard' && me.you.hand.length === h0 && !skipsOf(me, 'Ketria Triome').length, { info: !!info, zone: kt.zone, hand: me.you.hand.length - h0, skips: skipsOf(me, 'Ketria Triome') });
}

{
  // Caustic Caterpillar / Seal of Cleansing: "Sacrifice this creature / enchantment" read as the sacrifice-itself cost.
  for (const [nm, lands] of [['Caustic Caterpillar', ['Forest', 'Forest']], ['Seal of Cleansing', []]]) {
    const { g, put } = pod([[nm, 'Forest x2'], ['Pacifism']]);
    const me = g[0]; for (const l of lands) put(me, l); const cc = put(me, nm); const pa = put(g[1], 'Pacifism');
    const rec = cc.def.activated[0], info = rec && me.activatable(cc, rec);
    if (info) { me.activate(cc, rec, info); me.flush(); }
    check(nm + ': sacrificed as the cost, it destroys the opponent\'s Pacifism', !!info && cc.zone === 'graveyard' && pa.zone === 'graveyard' && !skipsOf(me, nm).length, { info: !!info, me: cc.zone, pa: pa.zone, skips: skipsOf(me, nm) });
  }
}
{
  // Winds of Rath: our enchanted Grizzly Bears lives; the opponent's Hill Giant, wearing nothing, is destroyed.
  const { g, put } = pod([['Winds of Rath', 'Grizzly Bears', 'Pacifism', 'Plains x5'], ['Hill Giant']]);
  const me = g[0]; for (let i = 0; i < 5; i++) put(me, 'Plains'); const gb = put(me, 'Grizzly Bears'); const pa = put(me, 'Pacifism', 'battlefield', { attachTo: gb });
  const hg = put(g[1], 'Hill Giant'); const w = put(me, 'Winds of Rath', 'hand'), info = me.castable(w, 'hand');
  if (info) { me.cast(w, info); me.flush(); }
  check('Winds of Rath: the enchanted Bears stays, the bare Hill Giant dies', !!info && gb.zone === 'battlefield' && hg.zone === 'graveyard' && !skipsOf(me, 'Winds of Rath').length, { info: !!info, gb: gb.zone, hg: hg.zone, skips: skipsOf(me, 'Winds of Rath') });
}
{
  // Poison the Cup: cast from hand it only destroys; foretold and cast on a later turn it also scries 2.
  const scried = me => me.scryLooks > 0, spy = me => { me.scryLooks = 0; const k = me.pilot.keepOnTop; me.pilot.keepOnTop = function () { me.scryLooks++; return k.apply(this, arguments); }; };
  { const { g, put } = pod([['Poison the Cup', 'Swamp x3'], ['Hill Giant']]);
    const me = g[0]; for (let i = 0; i < 3; i++) put(me, 'Swamp'); const hg = put(g[1], 'Hill Giant'); const pc = put(me, 'Poison the Cup', 'hand'); spy(me);
    me.cast(pc, me.castable(pc, 'hand')); me.flush();
    check('Poison the Cup from hand: the Hill Giant dies, no scry', hg.zone === 'graveyard' && !scried(me) && !skipsOf(me, 'Poison the Cup').length, { hg: hg.zone, skips: skipsOf(me, 'Poison the Cup') }); }
  { const { g, put } = pod([['Poison the Cup', 'Swamp x3', 'Island x3'], ['Hill Giant']]);
    const me = g[0]; for (let i = 0; i < 3; i++) put(me, 'Swamp'); const hg = put(g[1], 'Hill Giant'); const pc = put(me, 'Poison the Cup', 'hand'); spy(me);
    const fx = me.castable(pc, 'foretell_exile'); if (fx) { me.cast(pc, fx); me.flush(); }
    me.turnKey = 'y2'; me.untapAll ? me.untapAll() : me.bf.forEach(o => { o.tapped = false; });
    const info = me.castable(pc, 'foretell'); if (info) { me.cast(pc, info); me.flush(); }
    check('Poison the Cup foretold: the Hill Giant dies and we scry 2', !!fx && !!info && hg.zone === 'graveyard' && scried(me) && !skipsOf(me, 'Poison the Cup').length, { fx: !!fx, info: !!info, hg: hg.zone, skips: skipsOf(me, 'Poison the Cup') }); }
}
{
  // Tribute to the World Tree: a 2/2 entering gets two +1/+1 counters; a 3/3 entering draws a card instead.
  const { g, put } = pod([['Tribute to the World Tree', 'Grizzly Bears', 'Hill Giant', 'Forest'], []]);
  const me = g[0]; put(me, 'Tribute to the World Tree');
  const gb = put(me, 'Grizzly Bears'); const h0 = me.you.hand.length; const hg = put(me, 'Hill Giant');
  check('Tribute to the World Tree: the Bears gets two +1/+1 counters, the Hill Giant draws a card', ((gb.counters || {})['+1/+1'] || 0) === 2 && !((hg.counters || {})['+1/+1']) && me.you.hand.length === h0 + 1 && !skipsOf(me, 'Tribute to the World Tree').length, { gb: gb.counters, hg: hg.counters, drew: me.you.hand.length - h0, skips: skipsOf(me, 'Tribute to the World Tree') });
}
{
  // Vicious Shadows: a creature dies — the opponent holding three cards takes 3.
  const { g, put } = pod([['Vicious Shadows', 'Grizzly Bears', 'Llanowar Elves'], ['Hill Giant', 'Swamp', 'Plains', 'Forest']]);
  const me = g[0]; put(me, 'Vicious Shadows'); const gb = put(me, 'Llanowar Elves');
  for (const n of ['Swamp', 'Plains', 'Forest']) put(g[1], n, 'hand');
  const k = g[1].you.hand.length, life0 = g[1].you.life;
  me.destroy(gb); me.flush();
  check('Vicious Shadows: a creature dies, the opponent takes damage equal to their hand', k >= 3 && life0 - g[1].you.life === k && !skipsOf(me, 'Vicious Shadows').length, { k, lost: life0 - g[1].you.life, skips: skipsOf(me, 'Vicious Shadows') });
}

{
  // Animate Dead: the opponent's Hill Giant comes back under our control, a 2/3 with the Aura on it; the Aura leaving
  // takes the Giant with it.
  const { g, put } = pod([['Animate Dead', 'Swamp x2', 'Grizzly Bears'], ['Hill Giant', 'Llanowar Elves']]);
  const me = g[0]; put(me, 'Swamp'); put(me, 'Swamp'); const hg = put(g[1], 'Hill Giant', 'graveyard');
  const ad = put(me, 'Animate Dead', 'hand'), info = me.castable(ad, 'hand');
  if (info) { me.cast(ad, info); me.flush(); }
  const mine = me.bf.find(o => o.def.name === 'Hill Giant');
  check('Animate Dead: their Hill Giant returns under our control as a 2/3, with Animate Dead attached', !!info && !!mine && ad.attachedTo === mine && me.chars(mine).power === 2 && me.chars(mine).toughness === 3 && !skipsOf(me, 'Animate Dead').length, { info: !!info, mine: !!mine, att: ad.attachedTo && ad.attachedTo.def.name, pt: mine && me.chars(mine), skips: skipsOf(me, 'Animate Dead') });
  if (mine) { me.destroy(ad); me.flush(); }
  check('…the Aura destroyed, the Giant is sacrificed', !!mine && mine.zone !== 'battlefield', mine && mine.zone);
}

{
  // Loot, Exuberant Explorer: {4}{G}{G}, {T} with six lands — of the top six, the Hill Giant (4) comes onto the battlefield,
  // the Craw Wurm (6) could too but one is the limit; the rest go to the bottom.
  const { g, put } = pod([['Loot, Exuberant Explorer', 'Forest x6', 'Hill Giant', 'Llanowar Elves', 'Craw Wurm'], []]);
  const me = g[0]; for (let i = 0; i < 6; i++) put(me, 'Forest'); const lt = put(me, 'Loot, Exuberant Explorer');
  const top = ['Hill Giant', 'Island', 'Llanowar Elves', 'Island', 'Craw Wurm', 'Island'].map(n => { const o = me.you.library.find(x => x.def.name === n && !x._top); o._top = 1; return o; });
  me.you.library = top.concat(me.you.library.filter(o => !top.includes(o)));
  const rec = lt.def.activated[0], info = rec && me.activatable(lt, rec);
  if (info) { me.activate(lt, rec, info); me.flush(); }
  const onto = top.filter(o => o.zone === 'battlefield').map(o => o.def.name);
  check('Loot, Exuberant Explorer: one creature (mana value ≤ six lands) from the top six onto the battlefield, the rest to the bottom', !!info && onto.length === 1 && !me.you.library.slice(0, 5).some(o => top.includes(o)) && !skipsOf(me, 'Loot, Exuberant Explorer').length, { info: !!info, onto, skips: skipsOf(me, 'Loot, Exuberant Explorer') });
}

{
  // Serpent's Soul-Jar: our Llanowar Elves and Elvish Mystic die and are exiled with it; {T}, pay 2 life: one of them may be
  // cast from exile this turn — the second is not.
  const { g, put } = pod([["Serpent's Soul-Jar", 'Llanowar Elves', 'Elvish Mystic', 'Forest x2'], []]);
  const me = g[0]; put(me, 'Forest'); put(me, 'Forest'); const sj = put(me, "Serpent's Soul-Jar");
  const le = put(me, 'Llanowar Elves'), em = put(me, 'Elvish Mystic');
  me.destroy(le); me.flush(); me.destroy(em); me.flush();
  const life0 = me.you.life, rec = sj.def.activated.find(r => /cast a creature spell/i.test(r.a.text || '')), info = rec && me.activatable(sj, rec);
  if (info) { me.activate(sj, rec, info); me.flush(); }
  const c1 = me.castable(le, 'exile'); if (c1) { me.cast(le, c1); me.flush(); }
  check("Serpent's Soul-Jar: the dead Elves are exiled with it; for 2 life the Llanowar Elves is cast from exile", le.zone === 'battlefield' && em.zone === 'exile' && !!info && !!c1 && life0 - me.you.life === 2 && !skipsOf(me, "Serpent's Soul-Jar").length, { le: le.zone, em: em.zone, info: !!info, c1: !!c1, life: life0 - me.you.life, skips: skipsOf(me, "Serpent's Soul-Jar") });
  check('…and the Elvish Mystic, the second, may not be cast now (the one creature spell is used)', em.zone === 'exile' && !(em.playableUntil >= me.turnSeq), { zone: em.zone, until: em.playableUntil });
}
{
  // Serpent's Soul-Jar: an Elf of an opponent's that we control dies — their card, from their graveyard, is exiled with the
  // Jar and we may cast it (the card stays theirs: a stand-in on our side, as for any borrowed card).
  const { g, put } = pod([["Serpent's Soul-Jar", 'Forest x2'], ['Llanowar Elves']]);
  const me = g[0], op = g[1]; put(me, 'Forest'); put(me, 'Forest'); const sj = put(me, "Serpent's Soul-Jar");
  const theirs = put(op, 'Llanowar Elves'); const n = me.takeControl(theirs, {}); me.flush();
  me.destroy(n); me.flush();
  const ex = me.you.exile.find(o => o.def.name === 'Llanowar Elves');
  const rec = sj.def.activated.find(r => /cast a creature spell/i.test(r.a.text || '')), info = rec && me.activatable(sj, rec);
  if (info) { me.activate(sj, rec, info); me.flush(); }
  const c1 = ex && me.castable(ex, 'exile'); if (c1) { me.cast(ex, c1); me.flush(); }
  check("Serpent's Soul-Jar: an opponent's Elf we controlled dies — their card is exiled with the Jar and we cast it", !!ex && ex.exiledWith === sj && theirs.zone === 'limbo' && !!c1 && me.bf.some(o => o.def.name === 'Llanowar Elves') && !skipsOf(me, "Serpent's Soul-Jar").length,
    { ex: !!ex, mark: !!(ex && ex.exiledWith === sj), theirs: theirs.zone, c1: !!c1, skips: skipsOf(me, "Serpent's Soul-Jar") });
}

{
  // Goldspan Dragon: our Giant Growth on it makes a Treasure (an opponent's spell at it: scripts/live-play-test.js).
  const { g, put } = pod([['Goldspan Dragon', 'Giant Growth', 'Forest'], []]);
  const me = g[0]; put(me, 'Forest'); const gd = put(me, 'Goldspan Dragon');
  const tre = () => me.bf.filter(o => o.def.subLc && o.def.subLc.includes('treasure')).length;
  const gg = put(me, 'Giant Growth', 'hand'); me.cast(gg, me.castable(gg, 'hand')); me.flush();
  const t1 = tre();
  check('Goldspan Dragon: our Giant Growth on it makes a Treasure', t1 === 1 && !skipsOf(me, 'Goldspan Dragon').length, { t1, skips: skipsOf(me, 'Goldspan Dragon') });
}
{
  // Goldspan Dragon: a copy of the spell aimed at it targets it too (707.10c): Swarm Intelligence copies our Giant Growth, two Treasures.
  const { g, put } = pod([['Goldspan Dragon', 'Giant Growth', 'Swarm Intelligence', 'Forest'], []]);
  const me = g[0]; put(me, 'Forest'); put(me, 'Swarm Intelligence'); put(me, 'Goldspan Dragon');
  const tre = () => me.bf.filter(o => o.def.subLc && o.def.subLc.includes('treasure')).length;
  const gg = put(me, 'Giant Growth', 'hand'); me.cast(gg, me.castable(gg, 'hand')); me.flush();
  check('Goldspan Dragon: a copy of the Giant Growth aimed at it is a second targeting (two Treasures)', tre() === 2 && !skipsOf(me, 'Goldspan Dragon').length, { t: tre(), skips: skipsOf(me, 'Goldspan Dragon') });
}
{
  // Rishkar's Expertise: draw for the greatest power (the Hill Giant's 3), then cast the Craw Wurm (6) — no: only mana value
  // 5 or less, so the Hill Giant from hand is cast free.
  const { g, put } = pod([["Rishkar's Expertise", 'Hill Giant', 'Craw Wurm', 'Llanowar Elves', 'Forest x6'], []]);
  const me = g[0]; for (let i = 0; i < 6; i++) put(me, 'Forest'); put(me, 'Hill Giant');
  const cw = put(me, 'Craw Wurm', 'hand'), le = put(me, 'Llanowar Elves', 'hand');
  const re = put(me, "Rishkar's Expertise", 'hand'), info = me.castable(re, 'hand');
  const h0 = me.you.hand.length;
  if (info) { me.cast(re, info); me.flush(); }
  check("Rishkar's Expertise: draws 3, and a spell of mana value 5 or less is cast free — never the Craw Wurm (6)", !!info && cw.zone === 'hand' && me.you.hand.length - h0 === 3 - 1 - 1 && me.log.some(l => /without paying its mana cost/.test(l.text || '')) && !skipsOf(me, "Rishkar's Expertise").length,
    { info: !!info, cw: cw.zone, le: le.zone, hand: me.you.hand.length - h0, log: me.log.map(l => l.text).slice(-6), skips: skipsOf(me, "Rishkar's Expertise") });
}
{
  // Kari Zev's Expertise: take their Hill Giant until end of turn, then cast the Llanowar Elves (mana value 1) from hand free.
  const { g, put } = pod([["Kari Zev's Expertise", 'Llanowar Elves', 'Mountain x3'], ['Hill Giant']]);
  const me = g[0]; for (let i = 0; i < 3; i++) put(me, 'Mountain'); put(g[1], 'Hill Giant');
  const le = put(me, 'Llanowar Elves', 'hand'), kz = put(me, "Kari Zev's Expertise", 'hand'), info = me.castable(kz, 'hand');
  if (info) { me.cast(kz, info); me.flush(); }
  check("Kari Zev's Expertise: the Llanowar Elves is cast from hand without paying", !!info && le.zone === 'battlefield' && !skipsOf(me, "Kari Zev's Expertise").length, { info: !!info, le: le.zone, skips: skipsOf(me, "Kari Zev's Expertise") });
}

{
  // Bident of Thassa {1}{U}, {T}: the opponent's Hill Giant (which their pilot would keep home) must attack this turn.
  const { t, g, put } = pod([['Bident of Thassa', 'Island x2'], ['Hill Giant']]);
  const me = g[0]; put(me, 'Island'); put(me, 'Island'); const bd = put(me, 'Bident of Thassa'); const hg = put(g[1], 'Hill Giant');
  const rec = bd.def.activated[0], info = rec && me.activatable(bd, rec);
  if (info) { me.activate(bd, rec, info); me.flush(); }
  const gb = put(g[1], 'Grizzly Bears');   // arrives after the ability resolved: bound too (611.2c)
  const forced = g[1].forceGoaded([]);
  check('…a creature of theirs arriving later this turn must attack too', forced.includes(gb), forced.map(o => o.def.name));
  check('Bident of Thassa: their Hill Giant attacks this turn (forced), at a player', !!info && forced.includes(hg) && !!g[1].attackPlan.get(hg) && !skipsOf(me, 'Bident of Thassa').length, { info: !!info, forced: forced.map(o => o.def.name), skips: skipsOf(me, 'Bident of Thassa') });
  t.turnId = () => 'later';
  check('…on a later turn it is free again', !g[1].forceGoaded([]).includes(hg));
}

{
  // High Tide: three Islands make six mana this turn (one Island pays for the Tide); next turn three again. The opponent's Islands too.
  const { t, g, put } = pod([['High Tide', 'Island x4'], ['Island']]);
  const me = g[0]; for (let i = 0; i < 4; i++) put(me, 'Island'); put(g[1], 'Island');
  const a0 = me.available(), o0 = g[1].available();
  const ht = put(me, 'High Tide', 'hand'); me.cast(ht, me.castable(ht, 'hand')); me.flush();
  const a1 = me.available(), o1 = g[1].available();
  check('High Tide: our three untapped Islands make six', a0 === 4 && a1 === 6 && !skipsOf(me, 'High Tide').length, { a0, a1, skips: skipsOf(me, 'High Tide') });
  check('…a player\'s Island too (the opponent\'s makes two)', o0 === 1 && o1 === 2, { o0, o1 });
  const tid = t.turnId; t.turnId = () => 'next';
  check('…and next turn it is over', me.available() === 3, me.available());
  t.turnId = tid;
}

{
  // Baral, Chief of Compliance: our Counterspell (costs {U}{U}, one generic less does nothing) counters their Hill Giant: we
  // may draw, then discard.
  const { t, g, put } = pod([['Baral, Chief of Compliance', 'Counterspell', 'Island x2'], ['Hill Giant', 'Mountain x4']]);
  const me = g[0]; put(me, 'Island'); put(me, 'Island'); put(me, 'Baral, Chief of Compliance');
  const op = g[1]; for (let i = 0; i < 4; i++) put(op, 'Mountain');
  const cs = put(me, 'Counterspell', 'hand');
  const hg = put(op, 'Hill Giant', 'hand'); t.active = op;
  op.move(hg, 'stack'); const item = { kind: 'spell', g: op, obj: hg, label: 'Hill Giant', ctx: {}, resolve: () => op.move(hg, 'battlefield') }; t.stack.push(item);   // their Hill Giant on the stack
  const h0 = me.you.hand.length, g0 = me.you.graveyard.length;
  const info = me.castable(cs, 'hand'); if (info) { me.cast(cs, info, { aim: item }); me.flush(); }
  t.settle && t.settle(); op.flush(); me.flush();
  check('Baral: our Counterspell counters the Hill Giant; Baral draws a card and discards one (looted)', !!info && hg.zone === 'graveyard' && me.log.some(l => /Baral, Chief of Compliance triggers/.test(l.text || '')) && !skipsOf(me, 'Baral, Chief of Compliance').length,
    { info: !!info, hg: hg.zone, hand: me.you.hand.length - h0, gy: me.you.graveyard.length - g0, log: me.log.map(l => l.text).slice(-6), skips: skipsOf(me, 'Baral, Chief of Compliance') });
}

{
  // Hermit Druid {G}, {T}: Hill Giant, Shock, then a Forest on top — the Forest to hand, the other two to the graveyard.
  const { g, put } = pod([['Hermit Druid', 'Hill Giant', 'Shock', 'Forest x2'], []]);
  const me = g[0]; put(me, 'Forest'); const hd = put(me, 'Hermit Druid');
  const lib = me.you.library, top = ['Hill Giant', 'Shock', 'Forest'].map(n => lib.find(o => o.def.name === n));
  me.you.library = top.concat(lib.filter(o => !top.includes(o)));
  const rec = hd.def.activated[0], info = rec && me.activatable(hd, rec);
  if (info) { me.activate(hd, rec, info); me.flush(); }
  check('Hermit Druid: reveals to the Forest; the Forest to hand, the Hill Giant and Shock to the graveyard', !!info && top[2].zone === 'hand' && top[0].zone === 'graveyard' && top[1].zone === 'graveyard' && !skipsOf(me, 'Hermit Druid').length, { info: !!info, zones: top.map(o => o.zone), skips: skipsOf(me, 'Hermit Druid') });
}
{
  // The Gitrog Monster: at upkeep a land is sacrificed (and draws a card, a land put into the graveyard); with no land, the Monster goes.
  const { g, put } = pod([['The Gitrog Monster', 'Swamp x2'], []]);
  const me = g[0]; const sw = put(me, 'Swamp'); const gm = put(me, 'The Gitrog Monster');
  const h0 = me.you.hand.length;
  const up = gm.def.triggers.findIndex(r => r.a.trigger.event === 'upkeep');
  fire(me, gm, up, { controller: 'you' });
  check('The Gitrog Monster: at upkeep the Swamp is sacrificed, the Monster stays, and a card is drawn', sw.zone === 'graveyard' && gm.zone === 'battlefield' && me.you.hand.length === h0 + 1 && !skipsOf(me, 'The Gitrog Monster').length, { sw: sw.zone, gm: gm.zone, drew: me.you.hand.length - h0, skips: skipsOf(me, 'The Gitrog Monster') });
  fire(me, gm, up, { controller: 'you' });
  check('…next upkeep, no land: the Monster is sacrificed', gm.zone === 'graveyard', gm.zone);
}

{
  // Ruthless Technomancer {2}{B}, sacrifice X artifacts, with two artifacts: the Llanowar Elves (power 1) for one; the Hill
  // Giant (power 3) would need three.
  const { g, put } = pod([['Ruthless Technomancer', 'Sol Ring', 'Mind Stone', 'Llanowar Elves', 'Hill Giant', 'Swamp x3'], []]);
  const me = g[0]; for (let i = 0; i < 3; i++) put(me, 'Swamp'); const rt = put(me, 'Ruthless Technomancer'); const sr = put(me, 'Sol Ring'), ms = put(me, 'Mind Stone');
  const le = put(me, 'Llanowar Elves', 'graveyard'), hg = put(me, 'Hill Giant', 'graveyard');
  const rec = rt.def.activated.find(r => /sacrifice x artifacts/i.test(r.a.text || '')), info = rec && me.activatable(rt, rec);
  if (info) { me.activate(rt, rec, info); me.flush(); }
  check('Ruthless Technomancer: X=1 — one artifact sacrificed, the Llanowar Elves (power 1) returns; the Hill Giant (3) stays', !!info && le.zone === 'battlefield' && hg.zone === 'graveyard' && [sr, ms].filter(o => o.zone === 'graveyard').length === 1 && !skipsOf(me, 'Ruthless Technomancer').length,
    { info: !!info, le: le.zone, hg: hg.zone, arts: [sr.zone, ms.zone], skips: skipsOf(me, 'Ruthless Technomancer') });
}

{
  // Clavileño: whenever we attack, our attacking Vampire Nighthawk becomes a Demon too and gains "when this dies, draw a card
  // and create a tapped 4/3 Vampire Demon with flying". A second attack does not pick it again (it is a Demon now).
  const { g, put } = pod([['Clavileño, First of the Blessed', 'Vampire Nighthawk'], []]);
  const me = g[0]; const cl = put(me, 'Clavileño, First of the Blessed'); const vn = put(me, 'Vampire Nighthawk');
  vn.attacking = true;
  fire(me, cl, 0, { obj: vn, controller: 'you' });
  const F = require('../engine2/sim/filter');
  const demon = F.matches(me, { sub: ['Demon'] }, vn, cl);
  const h0 = me.you.hand.length;
  me.destroy(vn); me.flush();
  const tok = me.bf.find(o => o.isToken && /Vampire Demon/.test(o.def.name));
  check('Clavileño: the attacking Nighthawk becomes a Demon; when it dies, a card is drawn and a tapped 4/3 flying Vampire Demon is made', demon && me.you.hand.length === h0 + 1 && !!tok && tok.tapped && me.chars(tok).power === 4 && me.hasKw(tok, 'flying') && !skipsOf(me, 'Clavileño, First of the Blessed').length,
    { demon, drew: me.you.hand.length - h0, tok: tok && [me.chars(tok).power, tok.tapped], skips: skipsOf(me, 'Clavileño, First of the Blessed') });
}

{
  // New Blood (tap an untapped Vampire as an extra cost): we take their Llanowar Elves (an Elf Druid); one of its types
  // becomes Vampire.
  const { g, put } = pod([['New Blood x2', 'Vampire Nighthawk', 'Swamp x4'], ['Llanowar Elves']]);
  const me = g[0]; for (let i = 0; i < 4; i++) put(me, 'Swamp'); const vn = put(me, 'Vampire Nighthawk'); put(g[1], 'Llanowar Elves');
  const nb = put(me, 'New Blood', 'hand'), info = me.castable(nb, 'hand');
  if (info) { me.cast(nb, info); me.flush(); }
  const el = me.bf.find(o => o.def.name === 'Llanowar Elves');
  const F = require('../engine2/sim/filter');
  check('New Blood: the Llanowar Elves are ours and a Vampire, the Nighthawk tapped to pay', !!info && !!el && F.matches(me, { sub: ['Vampire'] }, el, nb) && vn.tapped && !skipsOf(me, 'New Blood').length,
    { info: !!info, el: !!el, vamp: el && F.matches(me, { sub: ['Vampire'] }, el, nb), tapped: vn.tapped, skips: skipsOf(me, 'New Blood') });
  // Its type line reads Vampire everywhere, costs included: a second New Blood taps the Elves (the Nighthawk is tapped).
  const swapped = el && el.subSwap && el.subSwap.from;
  for (const o of me.bf) if (o.def.isLand) o.tapped = false;
  const nb2 = put(me, 'New Blood', 'hand'), info2 = el && me.castable(nb2, 'hand');
  check('…its type line has Vampire for the replaced type, and a second New Blood can tap it as its untapped Vampire', !!swapped && !F.hasSub(me, el, swapped) && F.hasSub(me, el, 'vampire') && !!info2,
    { swapped, subs: el && F.subsOf(me, el), info2: !!info2 });
}

{
  // Volo: enters with Volo's Journal; the Llanowar Elves (Elf Druid) notes Elf, the Elvish Mystic (Elf Druid) the one left,
  // Druid; {2}, {T} draws two.
  const { g, put } = pod([['Volo, Itinerant Scholar', 'Llanowar Elves', 'Elvish Mystic', 'Forest x6'], []]);
  const me = g[0]; for (let i = 0; i < 6; i++) put(me, 'Forest'); const vo = put(me, 'Volo, Itinerant Scholar');
  const jr = me.bf.find(o => o.def.name === "Volo's Journal");
  for (const n of ['Llanowar Elves', 'Elvish Mystic']) { const c = put(me, n, 'hand'); me.cast(c, me.castable(c, 'hand')); me.flush(); }
  vo.sick = false;
  const h0 = me.you.hand.length, rec = vo.def.activated[0], info = rec && me.activatable(vo, rec);
  if (info) { me.activate(vo, rec, info); me.flush(); }
  check("Volo: the Journal notes Elf and Druid from two Elf Druids; {2}, {T} draws two", !!jr && (jr.noted || []).length === 2 && !!info && me.you.hand.length === h0 + 2 && !skipsOf(me, 'Volo, Itinerant Scholar').length && !skipsOf(me, "Volo's Journal token").length,
    { jr: !!jr, noted: jr && jr.noted, info: !!info, drew: me.you.hand.length - h0, skips: [...me.skips.keys()] });
}

{
  // A spell on the stack aimed at an ability (not a spell): the AI's counterspell check reads it without throwing.
  const { t, g, put } = pod([['Counterspell', 'Island x2'], ['Hill Giant']]);
  const me = g[0]; put(me, 'Island'); put(me, 'Island'); put(me, 'Counterspell', 'hand');
  const hg = put(g[1], 'Hill Giant', 'hand');
  let threw = null; try { me.pilot.chooseCounter(me, { kind: 'spell', g: g[1], obj: hg, ctx: {}, aim: { kind: 'ability', g: me } }); } catch (e) { threw = e.message; }
  check('a counterspell check on a spell aimed at an ability does not throw (Vraska sweep crash)', !threw, threw);
}

{
  // Coloured cost reductions take coloured pips, never generic: Edgewalker makes Vivisection Evangelist {3}{W}{B} → {3}.
  const { g, put } = pod([['Edgewalker', 'Vivisection Evangelist'], []]);
  const me = g[0]; put(me, 'Edgewalker');
  const ve = put(me, 'Vivisection Evangelist', 'hand'), c = me.spellCost(ve);
  check('Edgewalker: Vivisection Evangelist {3}{W}{B} costs {3}', c.generic === 3 && c.pips.length === 0 && !skipsOf(me, 'Edgewalker').length, { c: [c.generic, c.pips], skips: skipsOf(me, 'Edgewalker') });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
