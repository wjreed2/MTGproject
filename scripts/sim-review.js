#!/usr/bin/env node
'use strict';
/**
 * Build the pod-sim REVIEW page: four-player games between the decks in a folder.
 *
 *   node scripts/sim-review.js --dir /path/to/fixtures            # every deck against random threes
 *   node scripts/sim-review.js --dir /tmp/decks --pods 500 --out /tmp/review
 *
 * For each deck: win rate against the field, when it wins, its win rate against each
 * archetype, the combos it assembled, and its bracket (estimated from the list) next to the
 * bracket its speed implies. Plus a number of complete games as timelines, and everything the
 * kernel skipped. Writes <out>/index.html + <out>/review-data.js.
 *
 * The bracket estimate needs the Game Changers list: --game-changers <file.json> (an array
 * of names), else it is fetched from Scryfall once and cached in the temp folder. Without it
 * the bracket column says "unknown" rather than guessing.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const sim = require('../engine2/sim');

const argv = process.argv.slice(2);
const val = (name, dflt) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] != null ? argv[i + 1] : dflt; };
const dir = val('--dir', path.join(__dirname, '..', 'engine2', 'sim', 'fixtures'));
const out = val('--out', path.join(os.tmpdir(), 'sim-review'));
const pods = parseInt(val('--pods', '400'), 10), perPod = parseInt(val('--games', '4'), 10), seed = parseInt(val('--seed', '1'), 10);
// --learned <file>: per-deck pilot settings from scripts/sim-tune.js; decks play with what they learned.
const learnedFile = val('--learned', null);
const LEARN = learnedFile && fs.existsSync(learnedFile) ? JSON.parse(fs.readFileSync(learnedFile, 'utf8')) : null;
const learned = LEARN ? LEARN.learned : null;
const maxTurns = parseInt(val('--turns', '25'), 10), nSamples = parseInt(val('--samples', '12'), 10);

// ── archetypes ────────────────────────────────────────────────────────────────
// The deck's plan (engine2 gameplan) folded into a few families, so "against tribal decks"
// has enough games behind it to mean something.
const FAMILIES = [
  ['Tribal', /tribal/i],
  ['Go-wide tokens', /token swarm/i],
  ['Aristocrats', /aristocrats/i],
  ['Lands and big mana', /lands|landfall|big creatures|ramp/i],
  ['Counters and lifegain', /poison|counters|lifegain/i],
  ['Voltron and equipment', /voltron|artifacts matter|equipment/i],
  ['Control and graveyard', /control|mill|graveyard|reanimat/i],
  ['Value engines', /./],
];
const familyOf = plan => (FAMILIES.find(([, re]) => re.test(plan || '')) || FAMILIES[FAMILIES.length - 1])[0];

// ── brackets ──────────────────────────────────────────────────────────────────
// Turns a player should expect to play before winning or losing (Wizards, October 2025).
const BRACKET_TURNS = { 1: 9, 2: 8, 3: 6, 4: 4, 5: 1 };
const BRACKET_NAMES = { 1: 'Exhibition', 2: 'Core', 3: 'Upgraded', 4: 'Optimized', 5: 'cEDH' };

function getJson(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'MTGproject-sim/1.0', Accept: 'application/json' } }, res => {
      let s = ''; res.on('data', d => (s += d)); res.on('end', () => { try { resolve(JSON.parse(s)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}
async function gameChangers() {
  const given = val('--game-changers', null);
  if (given) return new Set(JSON.parse(fs.readFileSync(given, 'utf8')));
  const cache = path.join(os.tmpdir(), 'sim-game-changers.json');
  try { if (Date.now() - fs.statSync(cache).mtimeMs < 7 * 864e5) return new Set(JSON.parse(fs.readFileSync(cache, 'utf8'))); } catch (e) { /* no cache */ }
  try {
    const names = [];
    let url = 'https://api.scryfall.com/cards/search?q=' + encodeURIComponent('is:gamechanger') + '&unique=cards';
    while (url) { const j = await getJson(url); for (const c of j.data || []) names.push(c.name); url = j.has_more ? j.next_page : null; }
    if (!names.length) return null;
    fs.writeFileSync(cache, JSON.stringify(names));
    return new Set(names);
  } catch (e) { return null; }
}

/**
 * The bracket a list belongs to by its contents (docs/bracket-estimation-plan.md): a floor
 * raised by each restriction it breaks. 2–4 only; 1 is intent and 5 is metagame.
 */
function estimateBracket(fixture, gc, combos) {
  if (!gc) return null;
  const text = c => String((c.row && c.row.oracle_text) || '');
  const mv = name => { const c = fixture.cards.find(x => x.name === name); return (c && c.row && c.row.cmc) || 0; };
  const changers = fixture.cards.filter(c => gc.has(c.name) || gc.has(String(c.name).split(' // ')[0])).map(c => c.name);
  const extraTurns = fixture.cards.filter(c => /take an extra turn/i.test(text(c))).map(c => c.name);
  const landDenial = fixture.cards.filter(c => /destroy all lands|each player sacrifices all lands|destroy all nonbasic lands|lands don'?t untap/i.test(text(c))).map(c => c.name);
  const twoCard = (combos || []).filter(c => c.members.length === 2);
  const early = twoCard.filter(c => c.members.reduce((n, m) => n + mv(m), 0) <= 6);
  let floor = 2; const why = [];
  if (changers.length > 3) { floor = 4; why.push(`${changers.length} Game Changers`); } else if (changers.length) { floor = Math.max(floor, 3); why.push(`${changers.length} Game Changer${changers.length > 1 ? 's' : ''}`); }
  if (landDenial.length) { floor = 4; why.push('mass land denial: ' + landDenial[0]); }
  if (extraTurns.length >= 3) { floor = 4; why.push(`${extraTurns.length} extra-turn cards`); }
  if (early.length) { floor = 4; why.push('early two-card combo: ' + early[0].members.join(' + ')); } else if (twoCard.length) { floor = Math.max(floor, 3); why.push('two-card combo: ' + twoCard[0].members.join(' + ')); }
  if (!why.length) why.push('nothing restricted');
  return { bracket: floor, why, changers };
}
/** The bracket whose turn expectation the deck's own wins fit: nine in ten of them come on or after that turn. */
function bracketBySpeed(winTurns) {
  if (winTurns.length < 10) return null;
  const s = winTurns.slice().sort((a, b) => a - b), early = s[Math.floor(s.length * 0.1)];
  const b = early >= 9 ? 1 : early >= 8 ? 2 : early >= 6 ? 3 : early >= 4 ? 4 : 5;
  return { bracket: b, early, fastest: s[0], median: s[s.length >> 1] };
}

// ── the run ───────────────────────────────────────────────────────────────────
(async function main() {
  const slugs = fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => f.replace(/\.json$/, '')).sort();
  if (!slugs.length) { console.error('no deck fixtures in ' + dir); process.exit(1); }
  const fixtures = slugs.map(s => JSON.parse(fs.readFileSync(path.join(dir, s + '.json'), 'utf8')));
  const gc = await gameChangers();
  if (!gc) console.warn('Game Changers list unavailable: brackets will read "unknown".');

  const decks = fixtures.map((fx, i) => {
    const plan = sim.planLinks(fx);
    return { slug: slugs[i], name: fx.name, commander: fx.commander || fx.name, plan: plan.direction || 'Unknown', family: familyOf(plan.direction),
      combos: (plan.combos || []).map(c => ({ label: c.label, members: c.members })), missingIR: fx.missing_ir || [],
      listBracket: estimateBracket(fx, gc, plan.combos),
      games: 0, wins: 0, outFirst: 0, comboGames: 0, winTurns: [], bySeat: [0, 1, 2, 3].map(() => ({ games: 0, wins: 0 })), vs: {}, skips: new Map() };
  });
  const families = FAMILIES.map(f => f[0]).filter(f => decks.some(d => d.family === f));

  // Random pods of four different decks (a deck repeats only when the folder holds fewer than four).
  const rng = sim.mulberry32(seed * 7717 + 3);
  const draw = () => { const a = decks.map((d, i) => i); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } while (a.length < 4) a.push(a[a.length % decks.length]); return a.slice(0, 4); };
  const seatWins = [0, 0, 0, 0], lengths = [];
  let games = 0, noWinner = 0;
  const podList = [];
  const t0 = Date.now();
  for (let p = 0; p < pods; p++) {
    const ix = draw();
    podList.push(ix);
    const r = sim.simulatePod(ix.map(i => fixtures[i]), { games: perPod, seed: seed * 1000 + p, maxTurns, learned });
    games += r.games; noWinner += r.draws; lengths.push(r.medianLength);
    r.bySeat.forEach((s, i) => (seatWins[i] += s.wins));
    r.decks.forEach((rd, k) => {
      const d = decks[ix[k]];
      d.games += rd.games; d.wins += rd.wins; d.outFirst += Math.round(rd.outFirst * rd.games); d.comboGames += rd.comboGames; d.winTurns.push(...rd.winTurns);
      rd.bySeat.forEach((s, i) => { d.bySeat[i].games += s.games; d.bySeat[i].wins += s.wins; });
      // Against each archetype: games with at least one such deck in another seat.
      for (const fam of new Set(ix.filter((x, j) => j !== k).map(x => decks[x].family))) { const v = d.vs[fam] = d.vs[fam] || { games: 0, wins: 0 }; v.games += rd.games; v.wins += rd.wins; }
      for (const s of rd.skips) { let e = d.skips.get(s.name); if (!e) d.skips.set(s.name, e = { games: 0, reasons: s.reasons }); e.games += s.games; }
    });
    if ((p + 1) % 50 === 0) console.log(`${p + 1}/${pods} pods, ${games} games, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }

  // Complete games for the timelines, from the first pods.
  const samples = [];
  for (let k = 0; k < Math.min(nSamples, podList.length); k++) {
    const ix = podList[k];
    const t = sim.tracePod(ix.map(i => fixtures[i]), { seed: seed * 1000 + k, maxTurns, order: [0, 1, 2, 3].map(i => (i + k) % 4), learned });
    samples.push({ seed: seed * 1000 + k, seats: t.order.map(i => { const d = decks[ix[i]]; return { commander: d.commander, plan: d.plan, family: d.family }; }),
      winnerSeat: t.winnerSeat, reason: t.reason, rounds: t.turn, out: t.out, opening: t.opening,
      turns: t.turns.map(u => ({ r: u.round, s: u.seat, life: u.life, cr: u.creatures, pw: u.power, hand: u.hand, lines: u.lines })) });
  }

  const med = a => (a.length ? a.slice().sort((x, y) => x - y)[a.length >> 1] : null);
  const data = {
    generated: new Date().toISOString().slice(0, 10), pods, perPod, games, noWinner, seed, maxTurns, medianLength: med(lengths),
    seatShare: seatWins.map(w => w / games), families, bracketTurns: BRACKET_TURNS, bracketNames: BRACKET_NAMES, haveBrackets: !!gc,
    decks: decks.map(d => ({
      slug: d.slug, name: d.name, commander: d.commander, plan: d.plan, family: d.family, combos: d.combos, missingIR: d.missingIR,
      games: d.games, wins: d.wins, winRate: d.wins / Math.max(1, d.games), outFirst: d.outFirst / Math.max(1, d.games), comboRate: d.comboGames / Math.max(1, d.games),
      medianWinTurn: med(d.winTurns), winTurnHist: Array.from({ length: maxTurns + 1 }, (_, t) => d.winTurns.filter(x => x === t).length),
      bySeat: d.bySeat.map(s => s.wins / Math.max(1, s.games)),
      vs: families.map(f => (d.vs[f] ? { games: d.vs[f].games, rate: d.vs[f].wins / d.vs[f].games } : null)),
      listBracket: d.listBracket, speedBracket: bracketBySpeed(d.winTurns),
      skips: [...d.skips].map(([name, s]) => ({ name, share: s.games / Math.max(1, d.games), reasons: s.reasons })).sort((a, b) => b.share - a.share).slice(0, 40),
    })).sort((a, b) => b.winRate - a.winRate),
    samples,
    learning: LEARN ? { defaults: LEARN.defaults, decks: LEARN.report.map(r => ({ commander: r.commander, params: r.params, kept: r.kept, tried: r.tried, holdout: r.holdout, steps: r.steps })) } : null,
  };
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'review-data.js'), 'window.SIM_REVIEW = ' + JSON.stringify(data) + ';\n');
  fs.copyFileSync(path.join(__dirname, 'sim-review.template.html'), path.join(out, 'index.html'));
  console.log(`\n${games} games in ${((Date.now() - t0) / 1000).toFixed(0)} s. Review page → ${path.join(out, 'index.html')}`);
})();
