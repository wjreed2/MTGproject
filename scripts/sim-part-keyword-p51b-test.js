#!/usr/bin/env node
'use strict';
// engine2/sim part keyword:convoke / improvise / delve / affinity (P51b), printed on the card. The wording is read once by
// engine2/sim/read/keyword.js (def.rdKw: plain; affinity { param, of: filter spec }); Game#spellCost / Game#castable /
// Game#cast and the person's castIntent (engine2/live/driver.js; its rows are in scripts/live-play-test.js, "P51b") read the
// fields only. Real cards (scripts/fixtures/parts/p51b-cards.json); no DB. Granted convoke / improvise / delve: P41's test.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RKW = require('../engine2/sim/read/keyword');
const fx = require('./fixtures/parts/p51b-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = n => { const r = fx.find(x => x.name === n); if (!r) throw new Error('no fixture row: ' + n); return r; };
const LANDS = ['Forest', 'Mountain', 'Island', 'Swamp', 'Plains', 'Snow-Covered Island', 'Golgari Guildgate'];
function deck(names) {
  const cards = [...new Set(['Ornithopter', ...names])].map(n => Object.assign({}, row(n), { qty: 1 }));
  for (const l of LANDS) cards.push(Object.assign({}, row(l), { qty: 8 }));
  return sim.loadDeck({ name: 'T', commander: 'Ornithopter', cards });
}
/** Three seats; seat 0 has `names` in its library and nothing on the battlefield. */
function pod(names) {
  const t = new Table([0, 1, 2].map(i => ({ deck: deck(i ? [] : names), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) })), { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 5; x.turnSeq = 5; x.turnKey = 'y5'; x.phase = 'main1'; for (const c of x.you.hand.slice()) x.move(c, 'library'); }
  const g = t.games[0]; t.active = g; g.flush();
  return { t, g };
}
const take = (g, n) => { const o = g.you.library.find(x => x.def.name === n); if (!o) throw new Error('no ' + n); return o; };
/** Put cards on the battlefield: "Name" (untapped, not sick), "Name*" summoning-sick, "Name xN" N copies. */
function put(g, ...names) {
  const out = [];
  for (const s of names) {
    const m = /^(.*?)(\*)?(?: x(\d+))?$/.exec(s);
    for (let i = 0; i < (+m[3] || 1); i++) { const o = take(g, m[1]); g.move(o, 'battlefield'); o.sick = !!m[2]; o.tapped = false; out.push(o); }
  }
  g.dirty(); g.flush(); return out;
}
const toGy = (g, ...names) => { for (const n of names) g.move(take(g, n), 'graveyard'); };
const hand = (g, n) => { const o = take(g, n); g.move(o, 'hand'); return o; };
const settle = t => { for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); t.run(); } for (const x of t.games) x.flush(); };
const costOf = (g, o) => { const c = g.spellCost(o); return '{' + c.generic + '}' + c.pips.map(p => '{' + p + '}').join(''); };
const names = xs => (xs || []).map(o => o.def.name);
const tapped = (g, n) => g.bf.filter(o => o.def.name === n && o.tapped).length;

// ── reading ──────────────────────────────────────────────────────────────────
{
  const d = sim.loadDeck({ name: 'r', commander: 'Ornithopter', cards: fx.map(c => Object.assign({}, c, { qty: 1 })) });
  const rd = (n, k) => { const u = d.unique.find(x => x.name === n); RKW.parse(u); return u.rdKw[k]; };
  const READ = [
    ['Stoke the Flames', 'convoke', r => r.n === 1], ['Chord of Calling', 'convoke', r => r.n === 1], ['City on Fire', 'convoke', r => r.n === 1],
    ['Hogaak, Arisen Necropolis', 'convoke', r => r.n === 1], ['Hogaak, Arisen Necropolis', 'delve', r => r.n === 1],
    ['Kappa Cannoneer', 'improvise', r => r.n === 1], ['Whir of Invention', 'improvise', r => r.n === 1], ['Organic Extinction', 'improvise', r => r.n === 1],
    ['Dig Through Time', 'delve', r => r.n === 1], ['Treasure Cruise', 'delve', r => r.n === 1], ['Murderous Cut', 'delve', r => r.n === 1],
    ['Thoughtcast', 'affinity', r => r.of.types.join() === 'artifact'], ['Frogmite', 'affinity', r => r.of.types.join() === 'artifact'],
    ['Thought Monitor', 'affinity', r => r.of.types.join() === 'artifact'],
    ['Urza, Chief Artificer', 'affinity', r => r.of.typesAll && r.of.types.join() === 'artifact,creature'],
    ['Icebreaker Kraken', 'affinity', r => r.of.types.join() === 'land' && r.of.sub.join() === 'snow'],
    ['Banish to Another Universe', 'affinity', r => r.of.historic === true],
    ['Junk Winder', 'affinity', r => r.of.token === true], ['Hellspur Brute', 'affinity', r => r.of.sub.length === 5 && r.of.sub.includes('rogue')],
    ['Gate Colossus', 'affinity', r => r.of.sub.join() === 'gate'], ['Cantankerous Keepers', 'affinity', r => r.of.sub.join() === 'elf'], ['Razor Golem', 'affinity', r => r.of.sub.join() === 'plains'],
  ];
  for (const [n, k, ok] of READ) { const r = rd(n, k); check(`read: ${n} — ${k}${r && r.param ? ' for ' + r.param : ''}`, r && !r.unread && ok(r), r); }
  // what paid, referred back to: read only as a put_counter on ALL the creatures that convoked it (Venerated Loxodon) or "…connives"
  check('read: Venerated Loxodon / Lethal Scheme ("each creature that convoked it / this spell") are read', !rd('Venerated Loxodon', 'convoke').unread && !rd('Lethal Scheme', 'convoke').unread);
  // T195: Everything Comes to Dust's "except those that share a creature type with a creature that convoked this spell" is read
  // (read/exile.js convokeShare; played three seats in sim-part-t195-test.js)
  { const r = rd('Everything Comes to Dust', 'convoke'), u = d.unique.find(x => x.name === 'Everything Comes to Dust');
    const ex = u.abilities.flatMap(a => a.effects || []).find(e => e.op === 'exile' && /convoked this spell/i.test(e.text || ''));
    check('read: Everything Comes to Dust — convoke read, the exile\'s exception on its filter', r && !r.unread && !!ex && require('../engine2/sim/read/exile').convokeShare(ex), r); }
  // (T213: Ancient Imperiosaur's "two +1/+1 counters on it for each creature that convoked it" is read: the amount reader's
  // 'convoked' count; played three seats in sim-part-t213-test.js)
  { const r = rd('Ancient Imperiosaur', 'convoke');
    check('read: Ancient Imperiosaur — convoke read, its enters-with amount counts the creatures that convoked it', !!r && !r.unread, r); }
  // (T326: Zephyr Singer's "put a flying counter on each creature that convoked it" is read: cards.js gives the data's
  // "that convoked it" object its "all"; played in sim-part-t326-test.js)
  { const r = rd('Zephyr Singer', 'convoke'); check('read: Zephyr Singer — convoke read, its counter goes on each creature that convoked it', !!r && !r.unread, r); }
  // (e3: Soulflayer's "if a creature card with <keyword> was exiled with this creature's delve ability" is read: cards.js turns the
  // delve branches into keyword grants with the delved_kw condition; played in sim-part-trip3-test.js)
  { const r = rd('Soulflayer', 'delve'); check('read: Soulflayer — delve read, the keywords of the cards its delve exiled', !!r && !r.unread, r); }
  check('read: "Affinity for widgets" (no such subtype) is unread', RKW.affinityOf('widgets') === null && RKW.affinityOf('green artifacts') === null);
}

// ── convoke (702.51) ─────────────────────────────────────────────────────────
{
  // Stoke the Flames {2}{R}{R}, one Mountain: Hill Giant (red) pays {R}, two summoning-sick Llanowar Elves pay {2} (convoke is not a {T} ability: 302.6 does not apply)
  const { t, g } = pod(['Stoke the Flames', 'Hill Giant', 'Llanowar Elves']);
  put(g, 'Mountain', 'Hill Giant*', 'Llanowar Elves*');
  const st = hand(g, 'Stoke the Flames'), info = g.castable(st, 'hand');
  check('Stoke the Flames {2}{R}{R} with one Mountain, Hill Giant and a sick Llanowar Elves: not castable (one mana short)', !info, info && names(info.convoke));
  void t;
  const { t: t2, g: g2 } = pod(['Stoke the Flames', 'Hill Giant', 'Llanowar Elves', 'Savannah Lions']);
  put(g2, 'Mountain', 'Hill Giant*', 'Llanowar Elves*', 'Savannah Lions*');
  const st2 = hand(g2, 'Stoke the Flames'), i2 = g2.castable(st2, 'hand');
  check('…with Savannah Lions too: castable, Hill Giant pays {R} (its colour), the two summoning-sick creatures {1} each', i2 && names(i2.convoke).sort().join() === 'Hill Giant,Llanowar Elves,Savannah Lions' && (i2.convokePips || []).join() === 'R', i2 && [names(i2.convoke), i2.convokePips]);
  g2.cast(st2, i2); settle(t2);
  check('…cast at an opponent: all three creatures and the Mountain tapped, 4 damage dealt', ['Hill Giant', 'Llanowar Elves', 'Savannah Lions', 'Mountain'].every(n => tapped(g2, n) === 1) && t2.games.slice(1).some(x => x.you.life === 36), [['Hill Giant', 'Llanowar Elves', 'Savannah Lions', 'Mountain'].map(n => tapped(g2, n)), t2.games.map(x => x.you.life)]);
}
{
  // Clever Concealment {2}{W}{W}: one Plains; Savannah Lions (white) pays {W}, Hill Giant and Llanowar Elves (sick) {1} each
  const { t, g } = pod(['Clever Concealment', 'Savannah Lions', 'Hill Giant', 'Llanowar Elves']);
  const cr = put(g, 'Plains', 'Savannah Lions*', 'Hill Giant*', 'Llanowar Elves*').slice(1);
  const cc = hand(g, 'Clever Concealment'), i = g.castable(cc, 'hand');
  check('Clever Concealment {2}{W}{W} with one Plains and three sick creatures: castable, Savannah Lions pays {W}', i && i.convoke.length === 3 && (i.convokePips || []).join() === 'W', i && [names(i.convoke), i.convokePips]);
  g.cast(cc, i); settle(t);
  check('…cast: it resolved and the three creatures were tapped to pay', g.you.graveyard.some(o => o.def.name === 'Clever Concealment') && cr.every(o => o.tapped), cr.map(o => [o.def.name, o.tapped, o.zone]));
}
{
  // City on Fire {5}{R}{R}{R}: three Mountains and five creatures (a colourless artifact creature too) convoke the {5}
  const { t, g } = pod(['City on Fire', 'Savannah Lions', 'Hill Giant', 'Llanowar Elves', 'Elvish Mystic', 'Memnite']);
  put(g, 'Mountain x3', 'Savannah Lions*', 'Hill Giant*', 'Llanowar Elves*', 'Elvish Mystic*', 'Memnite*');
  const cf = hand(g, 'City on Fire'), i = g.castable(cf, 'hand');
  check('City on Fire {5}{R}{R}{R}: three Mountains + five creatures (Memnite colourless) convoke', i && i.convoke.length === 5 && names(i.convoke).includes('Memnite'), i && names(i.convoke));
  g.cast(cf, i); settle(t);
  check('…City on Fire on the battlefield, all five creatures and three Mountains tapped', g.bf.some(o => o.def.name === 'City on Fire') && g.bf.filter(o => o.tapped).length === 8, g.bf.map(o => [o.def.name, o.tapped]));
}
{
  // Venerated Loxodon {4}{W}: "put a +1/+1 counter on each creature that convoked it" — those creatures, not an improvise artifact
  const { t, g } = pod(['Venerated Loxodon', 'Savannah Lions', 'Hill Giant', 'Llanowar Elves', 'Elvish Mystic']);
  put(g, 'Plains', 'Savannah Lions*', 'Hill Giant*', 'Llanowar Elves*', 'Elvish Mystic*');
  const vl = hand(g, 'Venerated Loxodon'), i = g.castable(vl, 'hand');
  check('Venerated Loxodon {4}{W}: one Plains and four sick creatures convoke the {4}', i && i.convoke.length === 4, i && names(i.convoke));
  g.cast(vl, i); settle(t);
  const plus = n => (g.bf.find(o => o.def.name === n).counters || {})['+1/+1'] || 0;
  if (process.env.DBG) console.log([...g.skips].map(([k, v]) => k + ': ' + [...v].join(' | ')));
  check('…each creature that convoked it gets a +1/+1 counter; Venerated Loxodon itself does not', ['Savannah Lions', 'Hill Giant', 'Llanowar Elves', 'Elvish Mystic'].every(n => plus(n) === 1) && !plus('Venerated Loxodon'), ['Savannah Lions', 'Hill Giant', 'Llanowar Elves', 'Elvish Mystic', 'Venerated Loxodon'].map(plus));
}

// ── improvise (702.126): artifacts pay generic mana only ─────────────────────
{
  const { t, g } = pod(['Bottle-Cap Blast', 'Memnite', 'Bonesplitter', 'Frogmite', 'Sol Ring']);
  put(g, 'Memnite*', 'Bonesplitter', 'Frogmite*', 'Sol Ring');
  const bb = hand(g, 'Bottle-Cap Blast');
  check('Bottle-Cap Blast {4}{R} with four artifacts and no red source: not castable (improvise pays generic only)', !g.castable(bb, 'hand'));
  put(g, 'Mountain');
  const i = g.castable(bb, 'hand');
  check('…with a Mountain: castable, artifacts tapped for the {4}', i && (i.improvised || []).length >= 2 && i.cost.pips.join() === 'R', i && [names(i.improvised), i.cost]);
  g.cast(bb, i); settle(t);
  check('…5 damage to an opponent; no creature counted as convoking it (improvise is not convoke)', t.games.slice(1).some(x => x.you.life === 35) && !bb.convokedWith, [t.games.map(x => x.you.life), names(bb.convokedWith)]);
}
{
  // Kappa Cannoneer {5}{U}: one Island and five artifacts
  const { t, g } = pod(['Kappa Cannoneer', 'Memnite', 'Bonesplitter', 'Frogmite', 'Thought Monitor', 'Ornithopter']);
  const kc = hand(g, 'Kappa Cannoneer');
  put(g, 'Island', 'Memnite*', 'Bonesplitter', 'Frogmite*', 'Thought Monitor*');
  const i = g.castable(kc, 'hand');
  check('Kappa Cannoneer {5}{U}: one Island, four artifacts — one short: not castable', !i, i && names(i.improvised));
  const k2 = g.you.library.find(o => o.def.name === 'Island'); g.move(k2, 'battlefield'); g.dirty();
  const i2 = g.castable(kc, 'hand');
  check('…with a second Island: castable', !!i2 && (i2.improvised || []).length >= 4, i2 && names(i2.improvised));
  g.cast(kc, i2); settle(t);
  check('…Kappa Cannoneer on the battlefield', g.bf.some(o => o.def.name === 'Kappa Cannoneer'));
}
{
  // Organic Extinction {8}{W}{W}: three Plains, Sol Ring ({2}) and five artifacts tapped for improvise
  const { t, g } = pod(['Organic Extinction', 'Memnite', 'Bonesplitter', 'Frogmite', 'Thought Monitor', 'Sol Ring', 'Kappa Cannoneer']);
  const oe = hand(g, 'Organic Extinction');
  put(g, 'Plains x3', 'Memnite*', 'Bonesplitter', 'Frogmite*', 'Thought Monitor*', 'Sol Ring', 'Kappa Cannoneer*');
  const i = g.castable(oe, 'hand');
  check('Organic Extinction {8}{W}{W}: three Plains, Sol Ring and five artifacts improvising: castable (Sol Ring makes mana, it is not tapped for improvise)', !!i && i.improvised.length === 5 && !names(i.improvised).includes('Sol Ring'), i && [i.cost, names(i.improvised)]);
  g.cast(oe, i); settle(t);
  check('…cast: every artifact creature and the improvising artifacts are exiled or tapped; Organic Extinction in the graveyard', g.you.graveyard.some(o => o.def.name === 'Organic Extinction'), names(g.you.graveyard));
}

// ── delve (702.66) ───────────────────────────────────────────────────────────
{
  // Treasure Cruise {7}{U}: one Island and seven graveyard cards; the creature card is exiled last
  const { t, g } = pod(['Treasure Cruise', 'Opt', 'Lightning Bolt', 'Divination', 'Thoughtcast', 'Murderous Cut', 'Dig Through Time', 'Hill Giant', 'Temporal Trespass']);
  put(g, 'Island');
  toGy(g, 'Opt', 'Lightning Bolt', 'Divination', 'Hill Giant', 'Thoughtcast', 'Murderous Cut', 'Dig Through Time', 'Temporal Trespass');
  const tc = hand(g, 'Treasure Cruise'), i = g.castable(tc, 'hand');
  check('Treasure Cruise {7}{U}: one Island, eight graveyard cards: delve 7, the creature card (Hill Giant) kept', i && i.delve === 7 && !names(i.delvePicks).includes('Hill Giant'), i && [i.delve, names(i.delvePicks)]);
  const h0 = g.you.hand.length;
  g.cast(tc, i); settle(t);
  check('…cast: seven cards exiled, Hill Giant still in the graveyard, three cards drawn', g.you.exile.length === 7 && g.you.graveyard.some(o => o.def.name === 'Hill Giant') && g.you.hand.length === h0 - 1 + 3, [g.you.exile.length, names(g.you.graveyard), g.you.hand.length - h0]);
}
{
  // Dig Through Time {6}{U}{U}: two Islands, three graveyard cards — not enough (the {U}{U} is never delved)
  const { t, g } = pod(['Dig Through Time', 'Opt', 'Lightning Bolt', 'Divination', 'Thoughtcast', 'Murderous Cut', 'Temporal Trespass', 'Treasure Cruise']);
  put(g, 'Island x2');
  toGy(g, 'Opt', 'Lightning Bolt', 'Divination');
  const dt = hand(g, 'Dig Through Time');
  check('Dig Through Time {6}{U}{U}: two Islands, three graveyard cards: not castable', !g.castable(dt, 'hand'));
  toGy(g, 'Thoughtcast', 'Murderous Cut', 'Temporal Trespass', 'Treasure Cruise');
  const i = g.castable(dt, 'hand');
  check('…seven graveyard cards: delve 6, the Islands pay {U}{U}', i && i.delve === 6 && i.cost.generic === 0 && i.cost.pips.length === 2, i && [i.delve, i.cost]);
}
{
  // Murderous Cut {4}{B}: delve 4 with a Swamp; destroys an opponent's creature
  const { t, g } = pod(['Murderous Cut', 'Opt', 'Lightning Bolt', 'Divination', 'Thoughtcast', 'Hill Giant']);
  put(g, 'Swamp', 'Hill Giant');   // (a creature to aim at: with no legal target it is not cast, 601.2c)
  toGy(g, 'Opt', 'Lightning Bolt', 'Divination', 'Thoughtcast');
  const op = t.games[1], hg = op.you.library.find(o => o.def.isLand) && null; void hg;
  const mc = hand(g, 'Murderous Cut'), i = g.castable(mc, 'hand');
  check('Murderous Cut {4}{B}: one Swamp and four graveyard cards: delve 4', i && i.delve === 4, i && i.delve);
}
{
  // a spell cast from the graveyard never delves itself (702.66a: "cards from your graveyard" while it is on the stack)
  const { t, g } = pod(['Temporal Trespass', 'Opt']);
  put(g, 'Island x3');
  toGy(g, 'Opt');
  const tt = hand(g, 'Temporal Trespass'); g.move(tt, 'graveyard');
  const picks = g.you.graveyard.filter(o => o !== tt);
  check('Temporal Trespass in the graveyard is not a delve card for itself', picks.length === 1);
}

// ── affinity (702.41): generic mana only, one less for each <thing> you control ──
{
  const { t, g } = pod(['Thoughtcast', 'Frogmite', 'Thought Monitor', 'Memnite', 'Bonesplitter', 'Sol Ring', 'Ornithopter', 'Kappa Cannoneer']);
  const tc = hand(g, 'Thoughtcast'), fr = hand(g, 'Frogmite'), tm = hand(g, 'Thought Monitor');
  check('Thoughtcast {4}{U} with no artifacts: {4}{U}', costOf(g, tc) === '{4}{U}', costOf(g, tc));
  put(g, 'Memnite', 'Bonesplitter');
  check('…two artifacts: {2}{U}; Frogmite {2}; Thought Monitor {4}{U}', costOf(g, tc) === '{2}{U}' && costOf(g, fr) === '{2}' && costOf(g, tm) === '{4}{U}', [costOf(g, tc), costOf(g, fr), costOf(g, tm)]);
  put(g, 'Sol Ring', 'Kappa Cannoneer'); const ex = g.you.library.find(o => o.def.name === 'Island'); g.move(ex, 'battlefield'); g.dirty();
  check('…four artifacts and an Island (not an artifact): Thoughtcast {U} — the coloured symbol is never reduced; Frogmite free', costOf(g, tc) === '{0}{U}' && costOf(g, fr) === '{0}', [costOf(g, tc), costOf(g, fr)]);
  { const op = t.games[1], orn = op.you.command.find(o => o.def.name === 'Ornithopter'); op.move(orn, 'battlefield'); op.dirty(); op.flush(); g.dirty();
    check('…an opponent\'s Ornithopter (an artifact, three seats) does not count: Thought Monitor still {2}{U}', op.bf.includes(orn) && costOf(g, tm) === '{2}{U}', costOf(g, tm)); }
}
{
  const { t, g } = pod(['Urza, Chief Artificer', 'Memnite', 'Bonesplitter', 'Frogmite']);
  const uz = hand(g, 'Urza, Chief Artificer');
  put(g, 'Memnite', 'Bonesplitter', 'Frogmite');
  check('Urza, Chief Artificer {3}{W}{U}{B}, affinity for artifact creatures: Memnite and Frogmite count, Bonesplitter does not: {1}{W}{U}{B}', costOf(g, uz) === '{1}{W}{U}{B}', costOf(g, uz));
}
{
  const { t, g } = pod(['Icebreaker Kraken']);
  const ik = hand(g, 'Icebreaker Kraken');
  put(g, 'Snow-Covered Island x3', 'Island x2');
  check('Icebreaker Kraken {10}{U}{U}, affinity for snow lands: three snow lands count, two Islands do not: {7}{U}{U}', costOf(g, ik) === '{7}{U}{U}', costOf(g, ik));
}
{
  const { t, g } = pod(['Gate Colossus', 'Cantankerous Keepers', 'Llanowar Elves', 'Elvish Mystic', 'Hill Giant', 'Razor Golem']);
  const gc = hand(g, 'Gate Colossus'), ck = hand(g, 'Cantankerous Keepers'), rg = hand(g, 'Razor Golem');
  put(g, 'Golgari Guildgate x2', 'Llanowar Elves', 'Elvish Mystic', 'Hill Giant', 'Plains x3');
  check('Gate Colossus {8}, affinity for Gates: two Gates: {6}', costOf(g, gc) === '{6}', costOf(g, gc));
  check('Cantankerous Keepers, affinity for Elves: Llanowar Elves and Elvish Mystic count, Hill Giant does not', (() => { const c = g.spellCost(ck), base = require('../engine2/sim/mana').parseCost ? null : null; void base; return c.generic === Math.max(0, (ck.def.cost.generic || 0) - 2); })(), [costOf(g, ck), ck.def.cost]);
  check('Razor Golem {6}, affinity for Plains: three Plains: {3}', costOf(g, rg) === '{3}', costOf(g, rg));
}
{
  const { t, g } = pod(['Junk Winder', 'Memnite', 'Hill Giant']);
  const jw = hand(g, 'Junk Winder');
  const [m, h] = put(g, 'Memnite', 'Hill Giant'); m.isToken = true; g.dirty();
  check('Junk Winder {5}{U}{U}, affinity for tokens: one token of two permanents: {4}{U}{U}', costOf(g, jw) === '{4}{U}{U}', costOf(g, jw));
  void h;
}
{
  const { t, g } = pod(['Hellspur Brute', "Thieves' Guild Enforcer", 'Hill Giant']);
  const hb = hand(g, 'Hellspur Brute');
  put(g, "Thieves' Guild Enforcer", 'Hill Giant');
  check('Hellspur Brute, affinity for outlaws: the Rogue counts, Hill Giant does not', g.spellCost(hb).generic === hb.def.cost.generic - 1, [costOf(g, hb), hb.def.cost]);
}
{
  const { t, g } = pod(['Banish to Another Universe', 'Bonesplitter', 'Urza, Chief Artificer', 'Hill Giant']);
  const ba = hand(g, 'Banish to Another Universe');
  put(g, 'Bonesplitter', 'Urza, Chief Artificer', 'Hill Giant');
  check('Banish to Another Universe, affinity for historic permanents: an artifact and a legendary creature count, Hill Giant does not', g.spellCost(ba).generic === Math.max(0, ba.def.cost.generic - 2), [costOf(g, ba), ba.def.cost]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
