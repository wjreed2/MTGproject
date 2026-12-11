'use strict';
// engine2/sim — Monte Carlo runner: play a deck N times and summarise turns-to-win.

const { buildDef } = require('./cards');
const { Game } = require('./game');
const { makePilot } = require('./pilot');

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Are these two commanders a legal pair by "partner with" (702.124j: each partners with the other's name)? */
function partnersWith(a, b) {
  const RK = require('./read/keyword'), ra = RK.kw(a, 'partner with'), rb = RK.kw(b, 'partner with');
  const nm = d => d.frontName || d.name;
  if (ra && rb && ra.name === nm(b) && rb.name === nm(a)) return true;
  return RK.partnersPlain(a, b);   // P52: both "Partner", or the same "Partner—[text]" (702.124c, 702.124i)
}
/** Build a runnable deck from a sim fixture ({ commander, cards: [{ name, qty, row, ir, commander? }] }). */
function loadDeck(fixture) {
  const defs = [];
  let commander = null, commander2 = null;
  const unique = [];
  for (const entry of fixture.cards) {
    const def = buildDef(entry);
    unique.push(def);
    if (entry.commander || entry.name === fixture.commander || (fixture.commander2 && entry.name === fixture.commander2)) {
      // Two commanders (903.3c): a "partner with" pair (702.124j) — each names the other (read/keyword.js rd.name) — or two partners (P52).
      if (commander && !commander2 && partnersWith(commander, def)) { commander2 = def; continue; }
      if (!commander) { commander = def; continue; }
    }
    for (let i = 0; i < (entry.qty || 1); i++) defs.push(def);
  }
  const idRow = commander && fixture.cards.find(c => c.name === commander.name);
  let identity = ((idRow && idRow.row && idRow.row.color_identity_json) || []).join('');
  if (!identity) identity = [...new Set(unique.flatMap(d => d.colors || []))].join('');
  // "Choose a creature type": assume the tribe the deck is built around.
  const tribe = new Map();
  for (const d of defs) if (d.isCreature) for (const s of d.subLc) tribe.set(s, (tribe.get(s) || 0) + 1);
  const ranked = [...tribe].sort((a, b) => b[1] - a[1]);
  const cmdTribe = commander ? ranked.find(([s]) => commander.subLc.includes(s)) : null;
  const chosenType = ranked.length ? (cmdTribe && cmdTribe[1] >= ranked[0][1] * 0.5 ? cmdTribe[0] : ranked[0][0]) : null;
  if (commander2) { const id2 = fixture.cards.find(c => c.name === commander2.name); identity = [...new Set((identity + ((id2 && id2.row && id2.row.color_identity_json) || []).join('')).split(''))].join(''); }
  return { name: fixture.name, defs, commander, commander2, identity: identity || 'C', chosenType, unique, size: defs.length + (commander ? 1 : 0) + (commander2 ? 1 : 0) };
}

/** engine2 gameplan → which cards are fuel / amplifiers / converters, for the pilot's priorities. */
function planLinks(fixture) {
  try {
    const { inferGoals } = require('../deck-goals');
    const { inferGameplan } = require('../gameplan');
    const cards = fixture.cards.filter(c => c.ir).map(c => ({ name: c.name, qty: c.qty || 1, ir: c.ir }));
    const cmd = cards.find(c => c.name === fixture.commander) || null;
    const deck = cards.filter(c => c !== cmd);
    const goals = inferGoals(deck, cmd, {});
    const plan = inferGameplan({ deckCards: deck, commander: cmd, goals: goals.goals, interactions: goals.interactions });
    const links = new Map();
    if (plan && plan.deckEval) for (const [k, ev] of plan.deckEval) {
      const name = typeof k === 'string' ? k : (k && k.name);
      const ls = (ev && ev.links) || [];
      if (name && ls.length) links.set(name, new Set(ls.map(l => String(l).split(':')[0])));
    }
    // Infinite combos and engines the deck holds (engine2 interactions): the pilot digs for and assembles them.
    const isLand = n => { const c = cards.find(x => x.name === n); const t = c && c.ir.faces && c.ir.faces[0] && c.ir.faces[0].types; return !!(t && (t.card || []).includes('Land')); };
    const combos = (((goals.interactions || {}).combos) || []).map(c => ({ key: c.key, label: c.label, members: (c.members || []).filter(n => !isLand(n)) })).filter(c => c.members.length >= 2);
    return { links, combos, direction: plan && plan.direction && plan.direction.label, commanderCentric: !!(plan && plan.commanderCentric) };
  } catch (e) {
    return { links: null, error: e.message };
  }
}

function playOne(deck, opts, seed, trace) {
  const g = new Game(deck, { rng: mulberry32(seed), pilot: opts.pilot, maxTurns: opts.maxTurns, interaction: opts.interaction, opponents: opts.opponents, opponent: opts.opponent, trace });
  g.play();
  return g;
}

const pctile = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : null);

/**
 * Simulate `games` goldfish games. Returns the win-turn distribution, per-turn curves and
 * the list of card parts the kernel could not execute.
 */
function simulate(fixture, options) {
  const o = Object.assign({ games: 1000, seed: 1, maxTurns: 20, interaction: 'hold', opponents: 'typical', usePlan: true }, options);
  const deck = loadDeck(fixture);
  const plan = o.usePlan ? planLinks(fixture) : { links: null };
  o.pilot = o.pilot || makePilot({ interaction: o.interaction, planLinks: plan.links, combos: plan.combos });
  const t0 = Date.now();
  const winTurns = [];
  const winsBy = new Array(o.maxTurns + 1).fill(0);
  const dmg = new Array(o.maxTurns).fill(0), casts = new Array(o.maxTurns).fill(0), mana = new Array(o.maxTurns).fill(0), played = new Array(o.maxTurns).fill(0);
  const skips = new Map();
  const outcomes = {};
  let mulligans = 0, cmdTurnSum = 0, cmdTurnN = 0, losses = 0;
  const perGame = [];
  for (let i = 0; i < o.games; i++) {
    const g = playOne(deck, o, o.seed * 100003 + i, false);
    perGame.push({ seed: o.seed * 100003 + i, winTurn: g.won ? g.winTurn : null, skipped: g.skips.size });
    if (g.won) { winTurns.push(g.winTurn); winsBy[g.winTurn]++; outcomes[g.winReason] = (outcomes[g.winReason] || 0) + 1; }
    else if (g.over) { losses++; outcomes['LOSS: ' + g.winReason] = (outcomes['LOSS: ' + g.winReason] || 0) + 1; }
    const last = g.won ? g.winTurn : o.maxTurns;
    for (let t = 0; t < last; t++) { played[t]++; dmg[t] += g.stats.damageByTurn[t] || 0; casts[t] += g.stats.castByTurn[t] || 0; mana[t] += g.stats.manaSpentByTurn[t] || 0; }
    mulligans += g.stats.mulligans;
    if (g.stats.commanderTurn != null) { cmdTurnSum += g.stats.commanderTurn; cmdTurnN++; }
    for (const [name, reasons] of g.skips) {
      let s = skips.get(name);
      if (!s) skips.set(name, (s = { games: 0, reasons: new Map() }));
      s.games++;
      for (const r of reasons) s.reasons.set(r, (s.reasons.get(r) || 0) + 1);
    }
  }
  winTurns.sort((a, b) => a - b);
  const cum = []; let acc = 0;
  for (let t = 1; t <= o.maxTurns; t++) { acc += winsBy[t]; cum.push(acc / o.games); }
  const deckNames = new Set(deck.unique.map(d => d.name));
  // A double-faced card's back face is reported under the card itself.
  for (const [n, v] of [...skips]) {
    const m = / \(back face\)$/.exec(n);
    if (!m) continue;
    const front = n.slice(0, m.index);
    const t = skips.get(front) || { games: 0, reasons: new Map() };
    t.games = Math.max(t.games, v.games);
    for (const [r, k] of v.reasons) t.reasons.set(r, (t.reasons.get(r) || 0) + k);
    skips.set(front, t); skips.delete(n);
  }
  const cardSkips = [...skips].filter(([n]) => deckNames.has(n) || deckNames.has(n.replace(/ token$/, '')));
  return {
    deck: fixture.name, commander: fixture.commander, games: o.games, seed: o.seed, maxTurns: o.maxTurns, interaction: o.interaction, opponents: o.opponents,
    wins: winTurns.length, winRate: winTurns.length / o.games, losses,
    median: pctile(winTurns, 0.5), p25: pctile(winTurns, 0.25), p75: pctile(winTurns, 0.75),
    fastest: winTurns[0] || null, mean: winTurns.length ? winTurns.reduce((s, x) => s + x, 0) / winTurns.length : null,
    // Median over ALL games (a game that never wins counts as slower than any turn).
    medianAll: cum.findIndex(p => p >= 0.5) + 1 || null,
    winByTurn: cum,
    avgDamageByTurn: dmg.map((d, t) => (played[t] ? d / played[t] : 0)),
    avgCastsByTurn: casts.map((d, t) => (played[t] ? d / played[t] : 0)),
    avgManaByTurn: mana.map((d, t) => (played[t] ? d / played[t] : 0)),
    avgMulligans: mulligans / o.games,
    avgCommanderTurn: cmdTurnN ? cmdTurnSum / cmdTurnN : null, commanderCastRate: cmdTurnN / o.games,
    outcomes,
    plan: { direction: plan.direction || null, commanderCentric: !!plan.commanderCentric, error: plan.error || null, linked: plan.links ? plan.links.size : 0 },
    uniqueCards: deck.unique.length, deckSize: deck.size,
    unmodelled: cardSkips.map(([name, s]) => ({ name, games: s.games, reasons: [...s.reasons].sort((a, b) => b[1] - a[1]).map(([r]) => r) }))
      .sort((a, b) => b.games - a.games),
    kernelNotes: [...skips].filter(([n]) => n.startsWith('(')).map(([n, s]) => ({ name: n, games: s.games, reasons: [...s.reasons.keys()] })),
    ms: Date.now() - t0,
    ...(o.perGame ? { perGame } : {}),
  };
}

/** Play one game with the play-by-play log on. */
function traceGame(fixture, options) {
  const o = Object.assign({ seed: 1, maxTurns: 20, interaction: 'hold', opponents: 'typical', usePlan: true }, options);
  const deck = loadDeck(fixture);
  const plan = o.usePlan ? planLinks(fixture) : { links: null };
  o.pilot = o.pilot || makePilot({ interaction: o.interaction, planLinks: plan.links, combos: plan.combos });
  const g = playOne(deck, o, o.seed, true);
  return { game: g, lines: compress(g.log.map(l => l.text)), won: g.won, winTurn: g.winTurn, skips: [...g.skips].map(([n, r]) => ({ name: n, reasons: [...r] })) };
}

// Collapse runs of identical lines ("↳ Impact Tremors triggers" ×40).
function compress(lines) {
  const out = [];
  for (let i = 0; i < lines.length;) {
    let j = i;
    while (j < lines.length && lines[j] === lines[i]) j++;
    out.push(j - i > 1 ? `${lines[i]}  ×${j - i}` : lines[i]);
    i = j;
  }
  return out;
}

function formatReport(r) {
  const L = [];
  const pct = x => (x * 100).toFixed(0).padStart(3) + '%';
  L.push(`${r.deck}  —  ${r.games} goldfish games (seed ${r.seed}, interaction: ${r.interaction}, opponents: ${r.opponents}, ${r.ms} ms)`);
  if (r.plan.direction) L.push(`plan: ${r.plan.direction}${r.plan.commanderCentric ? ' (commander-led)' : ''}`);
  L.push('');
  if (!r.wins) L.push(`No game was won within ${r.maxTurns} turns — this deck has no goldfish clock the simulator can see.`);
  else {
    L.push(`Wins within ${r.maxTurns} turns: ${pct(r.winRate).trim()}   median turn ${r.winRate >= 0.5 ? r.medianAll : '> ' + r.maxTurns}   (of winning games: fastest ${r.fastest}, 25% by ${r.p25}, median ${r.median}, 75% by ${r.p75})`);
  }
  if (r.losses) L.push(`Games lost outright: ${r.losses}`);
  L.push(`Commander cast in ${pct(r.commanderCastRate).trim()} of games` + (r.avgCommanderTurn != null ? `, on turn ${r.avgCommanderTurn.toFixed(1)} on average` : '') + `   ·   mulligans/game ${r.avgMulligans.toFixed(2)}`);
  L.push('');
  L.push('turn   won by   avg dmg   avg mana spent   avg spells');
  const lastT = Math.min(r.maxTurns, Math.max(8, (r.winByTurn.findIndex(p => p >= 0.99) + 1) || r.maxTurns));
  for (let t = 1; t <= lastT; t++) {
    L.push(`${String(t).padStart(4)}   ${pct(r.winByTurn[t - 1])}   ${r.avgDamageByTurn[t - 1].toFixed(1).padStart(7)}   ${r.avgManaByTurn[t - 1].toFixed(1).padStart(14)}   ${r.avgCastsByTurn[t - 1].toFixed(1).padStart(10)}`);
  }
  L.push('');
  L.push(`Not fully simulated: ${r.unmodelled.length} of ${r.uniqueCards} distinct cards had a part the kernel skipped (share of games affected):`);
  for (const u of r.unmodelled.slice(0, 40)) L.push(`  ${pct(u.games / r.games)}  ${u.name} — ${u.reasons.slice(0, 2).join(' | ').slice(0, 150)}`);
  if (r.unmodelled.length > 40) L.push(`  … and ${r.unmodelled.length - 40} more`);
  for (const k of r.kernelNotes) L.push(`  kernel: ${k.reasons.join('; ')} (${k.games} games)`);
  return L.join('\n');
}

// ── four players at a table ───────────────────────────────────────────────────
const { Table } = require('./table');

/** A deck's learned pilot settings: `params[i]` for that deck, else `learned[commander]`, else the defaults. */
function paramsFor(o, fx, i) {
  if (o.params && o.params[i]) return o.params[i];
  const L = o.learned;
  return (L && (L[fx.commander] || L[fx.name])) || null;
}
function seatsFor(fixtures, order, usePlan, skill, opts) {
  return order.map(i => {
    const fx = fixtures[i];
    const plan = usePlan === false ? { links: null } : planLinks(fx);
    return { deck: loadDeck(fx), name: fx.commander || fx.name, pilot: makePilot({ interaction: 'fire', planLinks: plan.links, combos: plan.combos, skill: opts && opts.skills ? opts.skills[i] : skill, params: paramsFor(opts || {}, fx, i) }), index: i };
  });
}

/** One four-player game, play by play. `order` is the seating (indices into fixtures). */
function tracePod(fixtures, options) {
  const o = Object.assign({ seed: 1, maxTurns: 25, order: fixtures.map((f, i) => i) }, options);
  const t = new Table(seatsFor(fixtures, o.order, o.usePlan, o.skill, o), { rng: mulberry32(o.seed), maxTurns: o.maxTurns, trace: true }).play();
  // The same game cut into player turns, each with the table's state after it.
  const text = t.log.map(l => l.text), turns = [];
  let from = t.opening || 0;
  for (const e of t.timeline || []) { turns.push({ round: e.round, seat: e.seat, life: e.life, creatures: e.creatures, power: e.power, hand: e.hand, detail: e.detail, lines: compress(text.slice(from, e.to)) }); from = e.to; }
  if (turns.length && from < text.length) turns[turns.length - 1].lines.push(...compress(text.slice(from)));
  return { table: t, lines: compress(text), opening: compress(text.slice(0, t.opening || 0)), turns, seats: t.games.map(g => g.name), order: o.order,
    winner: t.winner ? t.winner.name : null, winnerSeat: t.winner ? t.winner.seat : null, out: t.games.map(g => (g.eliminated ? g.outTurn : null)), turn: t.round, reason: t.reason };
}

/**
 * Many four-player games between the same four decks, seating rotated so every deck starts
 * in every position equally often. Returns per-deck win rates overall and by seat.
 */
function simulatePod(fixtures, options) {
  const o = Object.assign({ games: 200, seed: 1, maxTurns: 25 }, options);
  const n = fixtures.length, t0 = Date.now();
  const decks = fixtures.map(fx => ({ name: fx.name, commander: fx.commander, wins: 0, games: 0, bySeat: Array.from({ length: n }, () => ({ games: 0, wins: 0 })), winTurns: [], outFirst: 0, outTurns: [], comboGames: 0, skips: new Map() }));
  const loaded = fixtures.map(fx => { const pl = o.usePlan === false ? { links: null } : planLinks(fx); return { deck: loadDeck(fx), plan: pl.links, combos: pl.combos, name: fx.commander || fx.name }; });
  let draws = 0; const lengths = [];
  const unread = new Map(), exercised = new Map();      // what the engine did not read, and which cards had the chance to run
  for (let gi = 0; gi < o.games; gi++) {
    const rng = mulberry32(o.seed * 100003 + gi);
    // Rotate the seating, and shuffle who sits next to whom every n games.
    const base = fixtures.map((f, i) => i);
    const perm = mulberry32(o.seed * 7919 + Math.floor(gi / n));
    for (let i = base.length - 1; i > 0; i--) { const j = Math.floor(perm() * (i + 1)); [base[i], base[j]] = [base[j], base[i]]; }
    const order = base.map((x, i) => base[(i + gi) % n]);
    const seats = order.map(i => ({ deck: loaded[i].deck, name: loaded[i].name, pilot: makePilot({ interaction: 'fire', planLinks: loaded[i].plan, combos: loaded[i].combos, skill: o.skills ? o.skills[i] : o.skill, params: paramsFor(o, fixtures[i], i) }) }));
    const t = new Table(seats, { rng, maxTurns: o.maxTurns, trace: false }).play();
    order.forEach((di, seat) => { decks[di].games++; decks[di].bySeat[seat].games++; });
    if (t.winner) { const di = order[t.winner.seat]; decks[di].wins++; decks[di].bySeat[t.winner.seat].wins++; decks[di].winTurns.push(t.round); } else draws++;
    if (t.order.length) decks[order[t.order[0]]].outFirst++;
    t.games.forEach((x, seat) => {
      const d = decks[order[seat]];
      if (x.combosOut && x.combosOut.size) d.comboGames++;
      for (const [name, reasons] of x.skips) { let s = d.skips.get(name); if (!s) d.skips.set(name, s = { games: 0, reasons: new Set() }); s.games++; for (const r of reasons) if (s.reasons.size < 3) s.reasons.add(r); }
      const u = x.unread();
      for (const r of u.rows) { const k = r.name + '\u0001' + r.reason; const a = unread.get(k); if (a) { a.count += r.count; a.games++; if (!a.oracle_id) a.oracle_id = r.oracle_id; } else unread.set(k, Object.assign({}, r, { games: 1 })); }
      for (const e of u.exercised) { const a = exercised.get(e.name); if (a) a.games++; else exercised.set(e.name, { name: e.name, oracle_id: e.oracle_id, games: 1 }); }
    });
    lengths.push(t.round);
  }
  const med = a => (a.length ? a.slice().sort((x, y) => x - y)[a.length >> 1] : null);
  return {
    games: o.games, seed: o.seed, maxTurns: o.maxTurns, draws, medianLength: med(lengths), ms: Date.now() - t0,
    unread: { rows: [...unread.values()], exercised: [...exercised.values()] },
    bySeat: Array.from({ length: n }, (_, s) => { const w = decks.reduce((a, d) => a + d.bySeat[s].wins, 0); return { seat: s + 1, wins: w, rate: w / o.games }; }),
    decks: decks.map(d => ({ name: d.name, commander: d.commander, games: d.games, wins: d.wins, winRate: d.wins / Math.max(1, d.games), medianWinTurn: med(d.winTurns), winTurns: d.winTurns, comboGames: d.comboGames,
      skips: [...d.skips].map(([name, s]) => ({ name, games: s.games, reasons: [...s.reasons] })), outFirst: d.outFirst / Math.max(1, d.games), bySeat: d.bySeat.map(s => ({ games: s.games, wins: s.wins, rate: s.wins / Math.max(1, s.games) })) })),
  };
}

module.exports = {
  Table, tracePod, simulatePod, simulate, traceGame, loadDeck, planLinks, formatReport, mulberry32 };
