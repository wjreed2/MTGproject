#!/usr/bin/env node
'use strict';
// engine2/sim: explore (701.44), exploit (702.110) and "searches their library" (701.23) as real events (task EV2, step 3).
// Explore: cards.js exploreOptions files "it explores" as one op (effects.js OPS.explore); 'explores' { obj, card, land }.
// Exploit: Game#_entered queues EXPLOIT_REC; 'exploits' { obj, other, otherPower }. Search: OPS.search_library emits
// 'searches_library', heard by the other seats. Every card named here is in game.js ACTION_VERIFIED: each sentence of its
// Oracle text is played below. Real rows and CardIRs from scripts/fixtures (playtest-cards-ev2.json first).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const FX = [require('./fixtures/playtest-cards-ev2.json'), require('./fixtures/playtest-cards-ev1.json'), require('./fixtures/playtest-cards-f1.json'), require('./fixtures/playtest-cards-c.json'), require('./fixtures/playtest-cards.json')];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { for (const fx of FX) { const c = fx.cards.find(x => x.name === name); if (c) return c; } throw new Error('not in the fixtures: ' + name); };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }) });
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names.concat(['Plains x12']))), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];
const SK = (g, n) => skipsOf(g, n).filter(r => !/not yet verified/.test(r));
const plus = o => (o.counters && o.counters['+1/+1']) || 0;
const pt = (g, o) => { const c = (o.home || g).chars(o); return c.power + '/' + c.toughness; };
/** Put the named card (from hand or library) on top of the library. */
const onTop = (g, name) => { const o = g.you.library.concat(g.you.hand).find(x => x.def.name === name); if (!o) throw new Error('no ' + name); if (o.zone === 'library') g.you.library.splice(g.you.library.indexOf(o), 1); else g.move(o, 'library'); if (g.you.library[0] !== o) g.you.library.unshift(o); return o; };
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const recOf = (o, text) => { const r = o.def.activated.find(x => String(x.a.text || '').includes(text)); if (!r) throw new Error('no ability: ' + text); return r; };
const act = (me, o, text) => { const rec = recOf(o, text); const info = me.activatable(o, rec); if (!info) return false; me.activate(o, rec, info); me.flush(); return true; };
const castFrom = (g, put, name, opts) => { const o = put(g, name, 'hand'); const info = g.castable(o, 'hand'); if (info) { g.cast(o, info, opts); g.flush(); } return { o, info }; };

console.log('701.44a explore: a land goes to hand; otherwise a +1/+1 counter and the card stays or goes to the graveyard');
{
  // Merfolk Branchwalker: "When this creature enters, it explores."
  const { g, put } = pod([['Merfolk Branchwalker', 'Forest x3', 'Hill Giant'], []]);
  const me = g[0];
  const f = onTop(me, 'Forest');
  const mb = put(me, 'Merfolk Branchwalker');
  check('Merfolk Branchwalker explores a Forest: Forest to hand, no counter (2/1)', f.zone === 'hand' && plus(mb) === 0 && pt(me, mb) === '2/1' && !SK(me, 'Merfolk Branchwalker').length, { z: f.zone, c: plus(mb), sk: SK(me, 'Merfolk Branchwalker') });
}
for (const away of [true, false]) {
  const { g, put } = pod([['Merfolk Branchwalker', 'Hill Giant'], []], { pilot: { chooseExploreGraveyard: () => away } });
  const me = g[0];
  const hg = onTop(me, 'Hill Giant');
  const mb = put(me, 'Merfolk Branchwalker');
  check(`Merfolk Branchwalker explores Hill Giant: a +1/+1 counter (3/2); the player ${away ? 'puts it into the graveyard' : 'keeps it on top'}`,
    plus(mb) === 1 && pt(me, mb) === '3/2' && (away ? hg.zone === 'graveyard' : me.you.library[0] === hg), { c: plus(mb), z: hg.zone });
}
{
  // Jadelight Ranger: "When this creature enters, it explores, then it explores again." (two cards, one after the other)
  const { g, put } = pod([['Jadelight Ranger', 'Forest x2', 'Hill Giant'], []], { pilot: { chooseExploreGraveyard: () => true } });
  const me = g[0];
  const hg = onTop(me, 'Hill Giant'); const f = me.you.library.find(x => x.def.name === 'Forest'); me.you.library.splice(me.you.library.indexOf(f), 1); me.you.library.splice(1, 0, f);
  const jr = put(me, 'Jadelight Ranger');
  check('Jadelight Ranger: first Hill Giant (counter, to graveyard), then the Forest beneath it (to hand): 3/2', plus(jr) === 1 && hg.zone === 'graveyard' && f.zone === 'hand' && pt(me, jr) === '3/2', { c: plus(jr), hg: hg.zone, f: f.zone });
}
{
  // Jadelight Spelunker: "When this creature enters, it explores X times." X as cast.
  const { g, put } = pod([['Jadelight Spelunker', 'Forest x6', 'Hill Giant', 'Gray Ogre', 'Ornithopter'], []], { pilot: { chooseExploreGraveyard: () => true } });
  const me = g[0];
  lands(me, put, 'Forest', 4);
  for (const n of ['Ornithopter', 'Gray Ogre', 'Hill Giant']) onTop(me, n);
  const js = me.you.library.concat(me.you.hand).find(x => x.def.name === 'Jadelight Spelunker'); me.move(js, 'hand');
  const info = me.castable(js, 'hand', { x: 3 });
  if (info) { me.cast(js, Object.assign(info, { x: 3 }), { x: 3 }); me.flush(); }
  check('Jadelight Spelunker cast with X=3: explores three times: three +1/+1 counters (1/1 → 4/4), the three nonland cards to the graveyard', js.zone === 'battlefield' && plus(js) === 3 && me.you.graveyard.filter(o => /Ornithopter|Gray Ogre|Hill Giant/.test(o.def.name)).length === 3, { z: js.zone, c: plus(js), x: js.xPaid, gy: me.you.graveyard.map(o => o.def.name) });
}
{
  // 701.44b: the explorer left the battlefield before its ability resolved: the card is still revealed and handled, no counter,
  // and it has still explored (Wildgrowth Walker hears it). Library empty: it explores, a +1/+1 counter (no land was revealed).
  const { t, g, put } = pod([['Merfolk Branchwalker', 'Wildgrowth Walker', 'Hill Giant'], []], { pilot: { chooseExploreGraveyard: () => true } });
  const me = g[0];
  const ww = put(me, 'Wildgrowth Walker');
  const hg = onTop(me, 'Hill Giant');
  const mb = me.you.library.concat(me.you.hand).find(x => x.def.name === 'Merfolk Branchwalker');
  me.move(mb, 'battlefield');                       // its trigger waits; bounce it before it resolves
  me.move(mb, 'hand');
  const life0 = me.you.life;
  me.flush();
  check('Branchwalker gone before its explore resolved: Hill Giant still revealed and put into the graveyard, no counter anywhere', hg.zone === 'graveyard' && plus(mb) === 0, { hg: hg.zone });
  check('… it still explored: Wildgrowth Walker gets a +1/+1 counter and its controller gains 3 life', plus(ww) === 1 && me.you.life === life0 + 3, { c: plus(ww), life: me.you.life - life0 });
  me.you.library.length = 0;
  const mb2 = put(me, 'Merfolk Branchwalker');
  check('library empty: Branchwalker explores (a +1/+1 counter: no land revealed); Wildgrowth Walker hears it again', plus(mb2) === 1 && plus(ww) === 2, { c: plus(mb2), w: plus(ww) });
}

console.log('"whenever a creature you control explores": the payoffs');
{
  // Wildgrowth Walker: "Whenever a creature you control explores, put a +1/+1 counter on this creature and you gain 3 life."
  // Merfolk Cave-Diver: "Whenever a creature you control explores, this creature gets +1/+0 until end of turn and can't be blocked this turn."
  // Lurking Chupacabra: "Whenever a creature you control explores, target creature an opponent controls gets -2/-2 until end of turn."
  const { t, g, put } = pod([['Wildgrowth Walker', 'Merfolk Cave-Diver', 'Lurking Chupacabra', 'Jadelight Ranger', 'Hill Giant x2'], ['Grizzly Bears', 'Hill Giant']], { pilot: { chooseExploreGraveyard: () => false } });
  const me = g[0], op = g[1];
  const ww = put(me, 'Wildgrowth Walker'), cd = put(me, 'Merfolk Cave-Diver'), lc = put(me, 'Lurking Chupacabra');
  const gb = put(op, 'Hill Giant');
  onTop(me, 'Hill Giant');
  const life0 = me.you.life;
  const jr = put(me, 'Jadelight Ranger');
  check('Jadelight Ranger explores twice (Hill Giant kept on top both times): two counters on it', plus(jr) === 2, plus(jr));
  check('Wildgrowth Walker: two +1/+1 counters, 6 life', plus(ww) === 2 && me.you.life === life0 + 6, { c: plus(ww), life: me.you.life - life0 });
  check('Merfolk Cave-Diver: +2/+0 until end of turn (2/4 → 4/4) and can\'t be blocked this turn', pt(me, cd) === '4/4' && !me.table.canBlock(op, put(op, 'Grizzly Bears'), me, cd), { pt: pt(me, cd) });
  check('Lurking Chupacabra: the opponent\'s Hill Giant (3/3) gets -2/-2 twice: it dies', gb.zone === 'graveyard', { z: gb.zone, pt: gb.zone === 'battlefield' ? pt(op, gb) : null });
  for (const n of ['Wildgrowth Walker', 'Merfolk Cave-Diver', 'Lurking Chupacabra', 'Jadelight Ranger']) check(`${n}: nothing logged`, !SK(me, n).length, SK(me, n));
}
{
  // Nicanzil: "Whenever a creature you control explores a land card, you may put a land card from your hand onto the
  // battlefield tapped. Whenever a creature you control explores a nonland card, put a +1/+1 counter on Nicanzil."
  const { g, put } = pod([['Nicanzil, Current Conductor', 'Merfolk Branchwalker x2', 'Forest x3', 'Hill Giant'], []], { pilot: { chooseExploreGraveyard: () => true } });
  const me = g[0];
  const nz = put(me, 'Nicanzil, Current Conductor');
  const f1 = onTop(me, 'Forest');
  const bf0 = me.bf.filter(o => o.def.isLand).length;
  put(me, 'Merfolk Branchwalker');
  const landsNow = me.bf.filter(o => o.def.isLand);
  check('Nicanzil: a land explored: the Forest to hand, and a land from hand put onto the battlefield tapped; no counter', f1.zone !== 'library' && landsNow.length === bf0 + 1 && landsNow.every(o => o.tapped) && plus(nz) === 0, { n: landsNow.length - bf0, c: plus(nz) });
  onTop(me, 'Hill Giant');
  const mb2 = me.you.library.concat(me.you.hand).find(x => x.def.name === 'Merfolk Branchwalker' && x.zone !== 'battlefield');
  me.move(mb2, 'battlefield'); me.flush();
  check('Nicanzil: a nonland card explored: a +1/+1 counter on Nicanzil; no land put', plus(nz) === 1 && me.bf.filter(o => o.def.isLand).length === bf0 + 1, { c: plus(nz) });
  check('Nicanzil: nothing logged', !SK(me, 'Nicanzil, Current Conductor').length, SK(me, 'Nicanzil, Current Conductor'));
}

console.log('who explores: "it" after "a creature enters", "that creature", target creature you control, a Map token');
{
  // Path of Discovery: "Whenever a creature you control enters, it explores."
  const { g, put } = pod([['Path of Discovery', 'Hill Giant x2', 'Gray Ogre'], []], { pilot: { chooseExploreGraveyard: () => false } });
  const me = g[0];
  put(me, 'Path of Discovery');
  onTop(me, 'Hill Giant');
  const go = put(me, 'Gray Ogre');
  check('Path of Discovery: Gray Ogre enters and explores (a counter on the Ogre, 3/3)', plus(go) === 1 && pt(me, go) === '3/3', plus(go));
}
{
  // Captain Kathryn Janeway: "You may play an additional land on each of your turns. Whenever Captain Janeway or another
  // creature you control enters, that creature explores."
  const { g, put } = pod([['Captain Kathryn Janeway', 'Hill Giant x2', 'Gray Ogre'], []], { pilot: { chooseExploreGraveyard: () => false } });
  const me = g[0];
  onTop(me, 'Hill Giant');
  const kj = put(me, 'Captain Kathryn Janeway');
  check('Janeway enters: she explores (a counter on her)', plus(kj) === 1, plus(kj));
  const go = put(me, 'Gray Ogre');
  check('another creature enters: it explores (a counter on Gray Ogre, not Janeway)', plus(go) === 1 && plus(kj) === 1, { go: plus(go), kj: plus(kj) });
  check('Janeway: two land plays a turn', me.landPlays() === 2, { lp: me.landPlays() });
  check('Janeway: nothing logged', !SK(me, 'Captain Kathryn Janeway').length, SK(me, 'Captain Kathryn Janeway'));
}
{
  // Enter the Unknown: "Target creature you control explores. You may play an additional land this turn."
  const { g, put } = pod([['Enter the Unknown', 'Hill Giant x2', 'Gray Ogre', 'Forest x2'], ['Grizzly Bears']], { pilot: { chooseExploreGraveyard: () => false, chooseCreatures: (h, c) => [c.find(o => o.def.name === 'Gray Ogre') || c[0]] } });
  const me = g[0];
  lands(me, put, 'Forest', 1);
  const go = put(me, 'Gray Ogre'); put(me, 'Hill Giant');
  onTop(me, 'Hill Giant');
  const lp0 = me.landPlays();
  const { o, info } = castFrom(me, put, 'Enter the Unknown');
  check('Enter the Unknown: the chosen target (Gray Ogre) explores: a counter on it', !!info && plus(go) === 1, { cast: !!info, c: plus(go) });
  check('Enter the Unknown: one more land play this turn', me.landPlays() === lp0 + 1, { lp: me.landPlays() - lp0 });
  check('Enter the Unknown: nothing logged', !SK(me, 'Enter the Unknown').length, SK(me, 'Enter the Unknown'));
}
{
  // Miner's Guidewing: "Flying, vigilance. When this creature dies, target creature you control explores."
  const { g, put } = pod([["Miner's Guidewing", 'Gray Ogre', 'Hill Giant x2'], []], { pilot: { chooseExploreGraveyard: () => false } });
  const me = g[0];
  const mg = put(me, "Miner's Guidewing"), go = put(me, 'Gray Ogre');
  check("Miner's Guidewing: flying and vigilance", me.hasKw(mg, 'flying') && me.hasKw(mg, 'vigilance'));
  onTop(me, 'Hill Giant');
  me.destroy(mg); me.flush();
  check("Miner's Guidewing dies: Gray Ogre (the creature you control) explores", plus(go) === 1, plus(go));
}
{
  // Seeker of Sunlight: "{2}{G}: This creature explores. Activate only as a sorcery."
  const { t, g, put } = pod([['Seeker of Sunlight', 'Forest x3', 'Hill Giant x2'], []], { pilot: { chooseExploreGraveyard: () => false } });
  const me = g[0];
  lands(me, put, 'Forest', 3);
  const ss = put(me, 'Seeker of Sunlight');
  onTop(me, 'Hill Giant');
  me.phase = 'combat';
  check('Seeker of Sunlight: not outside a main phase (only as a sorcery)', !me.activatable(ss, recOf(ss, 'explores')));
  me.phase = 'main1';
  check('Seeker of Sunlight: {2}{G}: it explores (a counter)', act(me, ss, 'explores') && plus(ss) === 1, plus(ss));
}
{
  // Cartographer's Companion: "When this creature enters, create a Map token." Map: "{1}, {T}, Sacrifice this token: Target
  // creature you control explores. Activate only as a sorcery."
  const { g, put } = pod([["Cartographer's Companion", 'Forest x2', 'Hill Giant x2'], []], { pilot: { chooseExploreGraveyard: () => false } });
  const me = g[0];
  lands(me, put, 'Forest', 1);
  const cc = put(me, "Cartographer's Companion");
  const map = me.bf.find(o => o.def.name === 'Map');
  check("Cartographer's Companion: a Map token", !!map && map.def.types.has('artifact'), me.bf.map(o => o.def.name));
  onTop(me, 'Hill Giant');
  const ok = map && act(me, map, 'explores');
  check('Map: {1}, {T}, sacrifice: the Companion explores (a counter); the Map is gone', ok && plus(cc) === 1 && map.zone !== 'battlefield', { ok, c: plus(cc) });
}

console.log('the plain explorers: every sentence ("<keyword>. When this creature enters, it explores.")');
for (const [name, kw, base] of [['River Herald Scout', null, '1/2'], ['Pathfinding Axejaw', null, '4/3'], ["Ixalli's Diviner", null, '0/3'], ["Queen's Agent", 'lifelink', '3/3'],
  ["Tishana's Wayfinder", null, '2/2'], ['Siren Lookout', 'flying', '1/2'], ["Seekers' Squire", null, '1/2'], ["Kinjalli's Dawnrunner", 'double strike', '1/1'],
  ['River Herald Guide', 'vigilance', '3/1'], ['Brazen Buccaneers', 'haste', '2/2'], ['Sunrise Seeker', 'vigilance', '3/3'], ['Emissary of Sunrise', 'first strike', '2/1'],
  ['Cenote Scout', null, '1/1'], ['Dire Fleet Interloper', 'menace', '2/2']]) {
  const { g, put } = pod([[name, 'Hill Giant x2'], []], { pilot: { chooseExploreGraveyard: () => true } });
  const me = g[0];
  const hg = onTop(me, 'Hill Giant');
  const o = put(me, name);
  const [p, tt] = base.split('/').map(Number);
  check(`${name}: explores on entering (${base} → ${p + 1}/${tt + 1}, Hill Giant to the graveyard)${kw ? '; ' + kw : ''}`,
    pt(me, o) === `${p + 1}/${tt + 1}` && hg.zone === 'graveyard' && (!kw || me.hasKw(o, kw)) && !SK(me, name).length, { pt: pt(me, o), z: hg.zone, sk: SK(me, name) });
}

console.log('702.110 exploit: "When this creature enters, you may sacrifice a creature"; "when it exploits a creature"');
{
  // Silumgar Butcher: "Exploit. When this creature exploits a creature, target creature gets -3/-3 until end of turn."
  const { g, put } = pod([['Silumgar Butcher', 'Memnite'], ['Hill Giant']], { pilot: { chooseExploit: (h, s, c) => c.find(o => o.def.name === 'Memnite') || null } });
  const me = g[0], op = g[1];
  const hg = put(op, 'Hill Giant'), mm = put(me, 'Memnite');
  const sb = put(me, 'Silumgar Butcher');
  check('Silumgar Butcher exploits Memnite: Memnite sacrificed; target Hill Giant gets -3/-3 and dies', mm.zone === 'graveyard' && hg.zone === 'graveyard' && sb.zone === 'battlefield' && !SK(me, 'Silumgar Butcher').length, { mm: mm.zone, hg: hg.zone, sk: SK(me, 'Silumgar Butcher') });
}
{
  const { g, put } = pod([['Silumgar Butcher', 'Memnite'], ['Hill Giant']], { pilot: { chooseExploit: () => null } });
  const me = g[0], op = g[1];
  const hg = put(op, 'Hill Giant'), mm = put(me, 'Memnite');
  put(me, 'Silumgar Butcher');
  check('Silumgar Butcher, exploit declined: nothing sacrificed, no -3/-3', mm.zone === 'battlefield' && hg.zone === 'battlefield' && pt(op, hg) === '3/3');
}
{
  // Sidisi, Undead Vizier: "Deathtouch. Exploit. When Sidisi exploits a creature, you may search your library for a card, put it
  // into your hand, then shuffle." Sidisi may exploit itself; its own ability still triggers.
  const { g, put } = pod([['Sidisi, Undead Vizier', 'Lightning Bolt', 'Hill Giant'], []], { pilot: { chooseExploit: (h, s) => s, chooseCards: (h, c) => c.filter(o => o.def.name === 'Lightning Bolt').slice(0, 1) } });
  const me = g[0];
  const sd = put(me, 'Sidisi, Undead Vizier');
  check('Sidisi exploits itself: sacrificed, and its "when Sidisi exploits" still triggers: Lightning Bolt searched into hand', sd.zone === 'graveyard' && me.you.hand.some(o => o.def.name === 'Lightning Bolt'), { z: sd.zone, hand: me.you.hand.map(o => o.def.name) });
  check('Sidisi: deathtouch', me.hasKw(Object.assign({}, sd, { zone: 'battlefield' }), 'deathtouch') || sd.def.keywords.has('deathtouch'));
}
{
  // The creature with exploit gone before its exploit ability resolves: a creature may still be sacrificed, nothing is exploited.
  const { g, put } = pod([['Vulturous Aven', 'Memnite'], []], { pilot: { chooseExploit: (h, s, c) => c.find(o => o.def.name === 'Memnite') || null } });
  const me = g[0];
  const mm = put(me, 'Memnite');
  const va = me.you.library.concat(me.you.hand).find(x => x.def.name === 'Vulturous Aven');
  me.move(va, 'battlefield'); me.move(va, 'hand');
  const h0 = me.you.hand.length, l0 = me.you.life;
  me.flush();
  check('Vulturous Aven bounced before exploit resolved: Memnite may still be sacrificed, but no "exploits" trigger (no draw, no life loss)', mm.zone === 'graveyard' && me.you.hand.length === h0 && me.you.life === l0, { mm: mm.zone, dh: me.you.hand.length - h0, dl: me.you.life - l0 });
}
{
  // Vulturous Aven: "Flying. Exploit. When this creature exploits a creature, you draw two cards and you lose 2 life."
  const { g, put } = pod([['Vulturous Aven', 'Memnite'], []], { pilot: { chooseExploit: (h, s, c) => c.find(o => o.def.name === 'Memnite') || null } });
  const me = g[0];
  put(me, 'Memnite');
  const h0 = me.you.hand.length, l0 = me.you.life;
  const va = put(me, 'Vulturous Aven');
  check('Vulturous Aven exploits Memnite: draws two, loses 2 life; flying', me.you.hand.length === h0 + 2 && me.you.life === l0 - 2 && me.hasKw(va, 'flying'), { dh: me.you.hand.length - h0, dl: me.you.life - l0 });
}
{
  // Skull Skaab: "Exploit. Whenever a creature you control exploits a nontoken creature, create a 2/2 black Zombie creature token."
  const tokens = me => me.bf.filter(o => o.isToken && o.def.name === 'Zombie').length;
  const { g, put } = pod([['Skull Skaab', 'Memnite', 'Rakshasa Gravecaller'], []], { pilot: { chooseExploit: (h, s, c) => c.find(o => o.def.name === 'Memnite') || c.find(o => o.isToken) || null } });
  const me = g[0];
  put(me, 'Memnite');
  const ss = put(me, 'Skull Skaab');
  check('Skull Skaab exploits Memnite (nontoken): a 2/2 Zombie', tokens(me) === 1, tokens(me));
  // Rakshasa Gravecaller: "Exploit. When this creature exploits a creature, create two 2/2 black Zombie creature tokens."
  put(me, 'Rakshasa Gravecaller');
  check('Rakshasa Gravecaller exploits a Zombie token: two Zombies (its own); Skull Skaab does not trigger (a token was exploited)', tokens(me) === 2, tokens(me));
  check('Skull Skaab / Gravecaller: nothing logged', !SK(me, 'Skull Skaab').length && !SK(me, 'Rakshasa Gravecaller').length, SK(me, 'Skull Skaab').concat(SK(me, 'Rakshasa Gravecaller')));
}
{
  // Colonel Autumn: "Lifelink. Exploit. Other legendary creatures you control have exploit. Whenever a creature you control
  // exploits a creature, put a +1/+1 counter on each creature you control."
  const { g, put } = pod([['Colonel Autumn', 'Memnite', 'Ornithopter', 'Nicanzil, Current Conductor'], []], { pilot: { chooseExploit: (h, s, c) => c.find(o => o.def.name === 'Memnite') || c.find(o => o.def.name === 'Ornithopter') || null } });
  const me = g[0];
  put(me, 'Memnite'); put(me, 'Ornithopter');
  const ca = put(me, 'Colonel Autumn');
  check('Colonel Autumn exploits Memnite: a +1/+1 counter on each creature you control; lifelink', plus(ca) === 1 && me.hasKw(ca, 'lifelink'), plus(ca));
  const nz = put(me, 'Nicanzil, Current Conductor');
  check('Nicanzil (legendary) has exploit from Colonel Autumn: exploits Ornithopter; counters again (Autumn 2, Nicanzil 1)', plus(ca) === 2 && plus(nz) === 1 && me.you.graveyard.some(o => o.def.name === 'Ornithopter'), { ca: plus(ca), nz: plus(nz) });
}
{
  // Henry Wu: "Henry Wu and other Human creatures you control have exploit. Whenever a creature you control exploits a
  // non-Human creature, draw a card. If the exploited creature had power 3 or greater, create a Treasure token."
  const { g, put } = pod([['Henry Wu, InGen Geneticist', 'Hill Giant', 'Memnite', 'Raging Goblin'], []], { pilot: { chooseExploit: (h, s, c) => c.find(o => o.def.name === 'Hill Giant') || null } });
  const me = g[0];
  put(me, 'Hill Giant');
  const h0 = me.you.hand.length;
  const hw = put(me, 'Henry Wu, InGen Geneticist');
  check('Henry Wu exploits Hill Giant (non-Human, power 3): draws a card and a Treasure', me.you.hand.length === h0 + 1 && me.bf.some(o => o.def.name === 'Treasure'), { dh: me.you.hand.length - h0, bf: me.bf.map(o => o.def.name) });
  check('Henry Wu: nothing logged', !SK(me, 'Henry Wu, InGen Geneticist').length, SK(me, 'Henry Wu, InGen Geneticist'));
}
{
  const { g, put } = pod([['Henry Wu, InGen Geneticist', 'Memnite'], []], { pilot: { chooseExploit: (h, s, c) => c.find(o => o.def.name === 'Memnite') || null } });
  const me = g[0];
  put(me, 'Memnite');
  const h0 = me.you.hand.length;
  put(me, 'Henry Wu, InGen Geneticist');
  check('Henry Wu exploits Memnite (power 1): draws a card, no Treasure', me.you.hand.length === h0 + 1 && !me.bf.some(o => o.def.name === 'Treasure'));
}
{
  // Qarsi Sadist: "Exploit. When this creature exploits a creature, target opponent loses 2 life and you gain 2 life."
  // Fell Stinger: "Deathtouch. Exploit. When this creature exploits a creature, target player draws two cards and loses 2 life."
  // Minister of Pain: "Exploit. When this creature exploits a creature, creatures your opponents control get -1/-1 until end of turn."
  // Stitched Assistant: "Exploit. When this creature exploits a creature, scry 1, then draw a card."
  const { g, put } = pod([['Qarsi Sadist', 'Fell Stinger', 'Minister of Pain', 'Stitched Assistant', 'Memnite', 'Ornithopter', 'Raging Goblin', 'Gray Ogre'], ['Grizzly Bears', 'Raging Goblin', 'Hill Giant']],
    { pilot: { chooseExploit: (h, s, c) => c.find(o => ['Memnite', 'Ornithopter', 'Raging Goblin', 'Gray Ogre'].includes(o.def.name)) || null, chooseAnyTarget: (h) => ({ self: true }) } });
  const me = g[0], op = g[1];
  for (const n of ['Memnite', 'Ornithopter', 'Raging Goblin', 'Gray Ogre']) put(me, n);
  const gob = put(op, 'Raging Goblin'), hg = put(op, 'Hill Giant');
  let l0 = me.you.life, o0 = op.you.life;
  put(me, 'Qarsi Sadist');
  check('Qarsi Sadist: target opponent loses 2, you gain 2', me.you.life === l0 + 2 && op.you.life === o0 - 2, { me: me.you.life - l0, op: op.you.life - o0 });
  l0 = me.you.life; let h0 = me.you.hand.length;
  const fs = put(me, 'Fell Stinger');
  check('Fell Stinger: target player (you) draws two and loses 2; deathtouch', me.you.hand.length === h0 + 2 && me.you.life === l0 - 2 && me.hasKw(fs, 'deathtouch'), { dh: me.you.hand.length - h0, dl: me.you.life - l0 });
  put(me, 'Minister of Pain');
  check('Minister of Pain: opponents\' creatures -1/-1: Raging Goblin dies, Hill Giant 2/2', gob.zone === 'graveyard' && pt(op, hg) === '2/2', { gob: gob.zone, hg: pt(op, hg) });
  h0 = me.you.hand.length - (me.you.hand.some(o => o.def.name === 'Stitched Assistant') ? 1 : 0);    // (Fell Stinger may have drawn it)
  put(me, 'Stitched Assistant');
  check('Stitched Assistant: scry 1, then draw a card', me.you.hand.length === h0 + 1, me.you.hand.length - h0);
  for (const n of ['Qarsi Sadist', 'Fell Stinger', 'Minister of Pain', 'Stitched Assistant']) check(`${n}: nothing logged`, !SK(me, n).length, SK(me, n));
}
{
  // Sidisi's Faithful: "Exploit. When this creature exploits a creature, return target creature to its owner's hand."
  // Loathsome Curator: "Exploit. Menace. When this creature exploits a creature, destroy target creature you don't control with mana value 3 or less."
  // Rot-Tide Gargantua: "Exploit. When this creature exploits a creature, each opponent sacrifices a creature of their choice."
  const { g, put } = pod([["Sidisi's Faithful", 'Loathsome Curator', 'Rot-Tide Gargantua', 'Memnite', 'Ornithopter', 'Raging Goblin'], ['Hill Giant', 'Gray Ogre', 'Memnite']],
    { pilot: { chooseExploit: (h, s, c) => c.find(o => ['Memnite', 'Ornithopter', 'Raging Goblin'].includes(o.def.name)) || null } });
  const me = g[0], op = g[1];
  for (const n of ['Memnite', 'Ornithopter', 'Raging Goblin']) put(me, n);
  const hg = put(op, 'Hill Giant'), go = put(op, 'Gray Ogre'), gb = put(op, 'Memnite');
  put(me, "Sidisi's Faithful");
  const back = [hg, go, gb].filter(o => o.zone === 'hand');
  check("Sidisi's Faithful: one of the opponent's creatures returned to its owner's hand", back.length === 1, [hg, go, gb].map(o => o.zone));
  const left = [hg, go, gb].filter(o => o.zone === 'battlefield');
  const lc = put(me, 'Loathsome Curator');
  check('Loathsome Curator: destroys a creature you don\'t control with mana value 3 or less; menace', left.filter(o => o.zone === 'graveyard').length === 1 && me.hasKw(lc, 'menace'), left.map(o => o.zone));
  const n0 = op.bf.filter(o => op.isCreature(o)).length;
  put(me, 'Rot-Tide Gargantua');
  check('Rot-Tide Gargantua: each opponent sacrifices a creature', op.bf.filter(o => op.isCreature(o)).length === n0 - 1, { before: n0, now: op.bf.filter(o => op.isCreature(o)).length });
  for (const n of ["Sidisi's Faithful", 'Loathsome Curator', 'Rot-Tide Gargantua']) check(`${n}: nothing logged`, !SK(me, n).length, SK(me, n));
}
{
  // Repository Skaab: "Exploit. When this creature exploits a creature, return target instant or sorcery card from your graveyard to your hand."
  const { g, put } = pod([['Repository Skaab', 'Memnite', 'Lightning Bolt'], []], { pilot: { chooseExploit: (h, s, c) => c.find(o => o.def.name === 'Memnite') || null } });
  const me = g[0];
  put(me, 'Memnite'); const lb = put(me, 'Lightning Bolt', 'graveyard');
  put(me, 'Repository Skaab');
  check('Repository Skaab: Lightning Bolt back from the graveyard to hand', lb.zone === 'hand', lb.zone);
}

console.log('701.23 "whenever an opponent searches their library"');
{
  // Archivist of Oghma: "Flash. Whenever an opponent searches their library, you gain 1 life and draw a card."
  // Wan Shi Tong, Librarian: "Flash. Flying, vigilance. When Wan Shi Tong enters, put X +1/+1 counters on him. Then draw half X
  // cards, rounded down. Whenever an opponent searches their library, put a +1/+1 counter on Wan Shi Tong and draw a card."
  // Ob Nixilis, Unshackled: "Flying, trample. Whenever an opponent searches their library, that player sacrifices a creature of
  // their choice and loses 10 life. Whenever another creature dies, put a +1/+1 counter on Ob Nixilis."
  const { t, g, put } = pod([['Rampant Growth', 'Forest x4', 'Hill Giant'], ['Archivist of Oghma', 'Wan Shi Tong, Librarian', 'Ob Nixilis, Unshackled']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Forest', 2);
  const hg = put(me, 'Hill Giant');
  const ar = put(op, 'Archivist of Oghma'), ws = put(op, 'Wan Shi Tong, Librarian'), ob = put(op, 'Ob Nixilis, Unshackled');
  const ol = op.you.life, oh = op.you.hand.length, ml = me.you.life;
  const { info } = castFrom(me, put, 'Rampant Growth');
  check('Rampant Growth searched: a basic land onto the battlefield', !!info && me.bf.filter(o => o.def.isLand).length === 3, me.bf.filter(o => o.def.isLand).length);
  check('Archivist of Oghma: its controller gains 1 life and draws (with Wan Shi Tong: two cards in all)', op.you.life === ol + 1 && op.you.hand.length === oh + 2, { dl: op.you.life - ol, dh: op.you.hand.length - oh });
  check('Wan Shi Tong: a +1/+1 counter', plus(ws) === 1, plus(ws));
  check('Ob Nixilis: the searching player sacrifices a creature (Hill Giant) and loses 10 life; Ob Nixilis gets a counter (another creature died)', hg.zone === 'graveyard' && me.you.life === ml - 10 && plus(ob) === 1, { hg: hg.zone, dl: me.you.life - ml, c: plus(ob) });
  check('Archivist, Wan Shi Tong, Ob Nixilis: flash / flying, vigilance / flying, trample', op.hasKw(ws, 'flying') && op.hasKw(ws, 'vigilance') && op.hasKw(ob, 'flying') && op.hasKw(ob, 'trample') && ar.def.keywords.has('flash') && ws.def.keywords.has('flash'));
  // (Wan Shi Tong was put onto the battlefield, not cast: its "half X" has no X here; the cast below checks it)
  for (const n of ['Archivist of Oghma', 'Wan Shi Tong, Librarian', 'Ob Nixilis, Unshackled']) check(`${n}: nothing logged`, !SK(op, n).filter(r => !/half X/.test(r)).length, SK(op, n));
}
{
  // Their own search is not "an opponent searches": the Archivist's controller searching does nothing.
  const { g, put } = pod([['Archivist of Oghma', 'Rampant Growth', 'Forest x4'], []]);
  const me = g[0];
  lands(me, put, 'Forest', 2);
  put(me, 'Archivist of Oghma');
  const l0 = me.you.life;
  castFrom(me, put, 'Rampant Growth');
  check('Archivist of Oghma: its own controller searching: no trigger', me.you.life === l0, me.you.life - l0);
}
{
  // Wan Shi Tong cast for X=4: four +1/+1 counters, then draw two.
  const { g, put } = pod([['Wan Shi Tong, Librarian', 'Island x8'], []]);
  const me = g[0];
  lands(me, put, 'Island', 6);
  const ws = me.you.library.concat(me.you.hand).find(x => x.def.name === 'Wan Shi Tong, Librarian'); me.move(ws, 'hand');
  const h0 = me.you.hand.length - 1;
  const info = me.castable(ws, 'hand', { x: 4 });
  if (info) { me.cast(ws, Object.assign(info, { x: 4 }), { x: 4 }); me.flush(); }
  check('Wan Shi Tong, X=4: enters with four +1/+1 counters and draws two', ws.zone === 'battlefield' && plus(ws) === 4 && me.you.hand.length === h0 + 2, { z: ws.zone, c: plus(ws), dh: me.you.hand.length - h0 });
}


console.log('T96: Hakbal of the Surging Soul (each Merfolk explores at the beginning of combat; attacks: a land from hand or a card), three seats');
{
  const { t, g, put } = pod([['Hakbal of the Surging Soul', 'Merfolk Branchwalker', 'Forest x3', 'Hill Giant x2'], ['Raging Goblin'], ['Raging Goblin']], { pilot: { chooseExploreGraveyard: () => false } });
  const me = g[0], op = g[1];
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  const hk = put(me, 'Hakbal of the Surging Soul'), mb = put(me, 'Merfolk Branchwalker');
  // the library: Hill Giant on top (explore: a counter, kept on top), then a Forest
  const f = onTop(me, 'Forest'); const hg = onTop(me, 'Hill Giant'); void f;
  const handF = me.you.hand.filter(o => o.def.name === 'Forest').length;
  let once = true; const pOf = h => me.opps.find(p => p.game === h);
  me.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map([[hk, pOf(op)]]); return [hk]; };
  me.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  const lands0 = me.bf.filter(o => o.def.types.has('land')).length, hand0 = me.you.hand.length;
  t.active = me; me.extraCombats = 0; me.phase = 'combat'; me.combatPhase(0); me.flush(); t.settle(); me.flush();
  check('Hakbal: no gap of its own', !SK(me, 'Hakbal of the Surging Soul').length, SK(me, 'Hakbal of the Surging Soul'));
  // two Merfolk explore: the first reveals Hill Giant (counter, kept on top), the second reveals Hill Giant again (counter)
  check('beginning of combat: each Merfolk you control explores (Hakbal and Branchwalker each get a +1/+1 counter from the nonland Hill Giant)', plus(hk) === 1 && plus(mb) === 1, [plus(hk), plus(mb), hg.zone]);
  const lands1 = me.bf.filter(o => o.def.types.has('land')).length;
  check('Hakbal attacks: a land card from the hand onto the battlefield (the AI puts one), else a card is drawn', (handF > 0 && lands1 === lands0 + 1) || (handF === 0 && me.you.hand.length === hand0 + 1), [handF, lands1 - lands0, me.you.hand.length - hand0]);
}
{
  // no land in hand: draw a card instead
  const { t, g, put } = pod([['Hakbal of the Surging Soul', 'Hill Giant x3'], ['Raging Goblin'], ['Raging Goblin']], { pilot: { chooseExploreGraveyard: () => false } });
  const me = g[0], op = g[1];
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  for (const o of me.you.hand.filter(o => o.def.types.has('land'))) me.move(o, 'library');
  const hk = put(me, 'Hakbal of the Surging Soul'); onTop(me, 'Hill Giant');
  let once = true; const pOf = h => me.opps.find(p => p.game === h);
  me.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map([[hk, pOf(op)]]); return [hk]; };
  me.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  const hand0 = me.you.hand.length, l0 = me.bf.filter(o => o.def.types.has('land')).length;
  t.active = me; me.extraCombats = 0; me.phase = 'combat'; me.combatPhase(0); me.flush(); t.settle(); me.flush();
  check('Hakbal attacks with no land in hand: "If you don\'t, draw a card" (one card, no land put)', me.you.hand.length === hand0 + 1 && me.bf.filter(o => o.def.types.has('land')).length === l0, [me.you.hand.length - hand0]);
}
console.log('T104: Overcharged Amalgam (flash, flying, exploit: when it exploits a creature, counter target spell, activated ability, or triggered ability), three seats');
for (const take of [true, false]) {
  const { t, g, put } = pod([['Overcharged Amalgam', 'Memnite', 'Island x6'], ['Hill Giant', 'Lightning Bolt'], ['Hill Giant']], { pilot: { chooseExploit: (h, s, c) => (take ? c.find(o => o.def.name === 'Memnite') || null : null) } });
  const me = g[0], op = g[1];
  const mm = put(me, 'Memnite'); lands(me, put, 'Island', 6);
  const bolt = put(op, 'Lightning Bolt', 'hand');
  const am = put(me, 'Overcharged Amalgam', 'hand'); const info = me.castable(am, 'hand');
  op.move(bolt, 'stack'); let resolved = false;
  t.stack.push({ kind: 'spell', g: op, obj: bolt, label: 'Lightning Bolt', ctx: {}, resolve: () => { resolved = true; op.move(bolt, 'graveyard'); } });
  if (info) { me.cast(am, info); me.flush(); t.settle(); me.flush(); }
  if (take) check('Overcharged Amalgam cast in response (flash) exploits Memnite: the opponent\'s Lightning Bolt is countered (never resolves, in its owner\'s graveyard); flying; no gap', !!info && am.zone === 'battlefield' && mm.zone === 'graveyard' && !resolved && bolt.zone === 'graveyard' && op.you.graveyard.includes(bolt) && me.hasKw(am, 'flying') && !SK(me, 'Overcharged Amalgam').length, { info: !!info, mm: mm.zone, resolved, sk: SK(me, 'Overcharged Amalgam') });
  else check('…exploit declined: nothing sacrificed, Lightning Bolt resolves', mm.zone === 'battlefield' && resolved, { mm: mm.zone, resolved });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
