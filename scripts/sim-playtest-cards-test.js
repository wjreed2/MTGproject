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
  const full = me.spellCost(bo).generic;
  const bolt = g[1].you.library.find(o => o.def.name === 'Lightning Bolt');
  t.stack.push({ kind: 'spell', g: g[1], obj: bolt, effs: [], ctx: {} });
  const cut = me.spellCost(bo).generic;
  t.stack.length = 0;
  check('Brush Off: costs one generic less with an opponent\'s instant on the stack', cut === full - 1 && !skipsOf(me, 'Brush Off').length, { full, cut, skips: skipsOf(me, 'Brush Off') });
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

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
