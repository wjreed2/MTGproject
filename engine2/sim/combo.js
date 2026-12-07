'use strict';
// engine2/sim — combo plans, found in the deck's own card semantics (no outside lists).
//
// A combo here is a loop one permanent can run with its own activated abilities plus the ones it
// gains from other cards (Thranduil: "has all activated abilities of all Elf cards in your
// graveyard"). Each ability is reduced to a small resource model — taps, mana in and out, -1/-1
// counters as an untap cost, +1/+1 counters it can put on itself, tokens of its tribe, and life
// taken from each opponent — and the loop is unbounded when one untap plus one tap ability leaves
// every resource where it was and something grows. A win is an unbounded loop with a repeatable
// "each opponent loses N" (or damage to each opponent) whose extra costs the loop can also pay.
//
// detectCombos(deck) → [plan] (cached on the deck). A plan:
//   { host: def, zone: 'graveyard', pieces: { untap, counters, mana, tokens, kill } (each [def…], alternatives),
//     need: [role…], tribe, elvesNeeded, line: 'text', score }
// planState(g, plan) → { ready, missing: [names], hostReady, why }
// goOff(g, plan) → true when it ran the loop and won.

const { parseCost } = require('./mana');
const lc = s => String(s || '').toLowerCase();

// ── one ability → a resource model ──────────────────────────────────────────
function amountOf(n, tribe) {
  if (!n) return { per: 'fixed', k: 1 };
  if (n.kind === 'fixed') return { per: 'fixed', k: +n.value || 0 };
  if (n.kind === 'count' && n.of) {
    const sub = (n.of.sub || []).map(lc);
    if (tribe && sub.includes(tribe)) return { per: 'tribe', k: 1 };
    if (!sub.length && (n.of.types || []).map(lc).includes('creature')) return { per: 'creatures', k: 1 };
  }
  if (n.kind === 'variable' && /^this creature'?s power$/i.test(String(n.formula || '').trim())) return { per: 'power', k: 1 };
  return null;
}
function modelAbility(rec, isMana, tribe) {
  const a = rec.a || {}, c = a.cost || {}, effs = a.effects || [];
  if (!effs.length) return null;
  const m = { rec, text: a.text || '', tap: !!c.tap, mana: c.mana ? parseCost(c.mana).mv : 0, counterCost: 0, tapOthers: 0 };
  if (c.sacrifice || c.discard || c.life || c.remove_counter) return null;
  if (c.other) {
    const o = lc(c.other).trim();
    let t;
    if (/^put an? -1\/-1 counter on (this creature|it|~)$/.test(o)) m.counterCost = 1;
    else if ((t = /^tap (\w+) untapped ([a-z]+) you control$/.exec(o))) {
      const n = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }[t[1]] || +t[1];
      if (!n) return null;
      m.tapOthers = n; m.tapOthersWhat = t[2].replace(/ves$/, 'f').replace(/s$/, '');
    } else return null;
  }
  if (isMana) {
    const e = effs.find(x => x.op === 'add_mana');
    if (!e) return null;
    const amt = amountOf(e.n, tribe);
    if (!amt) return null;
    m.role = 'mana'; m.out = amt;
    return m;
  }
  if (effs.length === 1 && effs[0].op === 'untap') {
    const f = effs[0].target && effs[0].target.object;
    if (!f || (f.or_self && !f.types && !f.sub && !f.text)) { if (m.tap) return null; m.role = 'untap'; return m; }
    return null;
  }
  if (effs.length === 1 && effs[0].op === 'put_counter' && (effs[0].counter_kind || '+1/+1') === '+1/+1') {
    const f = effs[0].target && effs[0].target.object;
    if (f && !(f.types || []).map(lc).includes('creature') && !f.or_self) return null;
    const amt = amountOf(effs[0].n, tribe);
    if (!amt) return null;
    m.role = 'counters'; m.out = amt; return m;
  }
  if (effs.length === 1 && effs[0].op === 'create_token' && effs[0].token) {
    const tk = effs[0].token, words = lc((tk.name || '') + ' ' + (tk.types || ''));
    if (!tribe || !new RegExp('\\b' + tribe + '\\b').test(words) || !/^\d+\/\d+$/.test(String(tk.pt || '').trim())) return null;
    m.role = 'tokens'; m.out = amountOf(effs[0].n, tribe) || { per: 'fixed', k: 1 }; return m;
  }
  if (effs.length === 1 && /^(drain|lose_life|damage)$/.test(effs[0].op) && effs[0].target && effs[0].target.who === 'each_opponent') {
    const amt = amountOf(effs[0].n, tribe);
    if (!amt || amt.per !== 'fixed' || amt.k <= 0) return null;
    m.role = 'kill'; m.out = amt; return m;
  }
  return null;
}
const val = (amt, E, C, P) => amt.per === 'fixed' ? amt.k : amt.per === 'tribe' ? amt.k * E : amt.per === 'creatures' ? amt.k * C : amt.k * P;

// ── the loop ────────────────────────────────────────────────────────────────
// With E members of the tribe on the battlefield (the host counted), is there an unbounded loop
// and a kill? Returns the chosen models per role, or null.
function solve(models, E, P) {
  const C = E;
  const untaps = models.filter(m => m.role === 'untap');
  const counters = models.filter(m => m.role === 'counters' && m.tap);
  const manas = models.filter(m => m.role === 'mana' && m.tap);
  const tokens = models.filter(m => m.role === 'tokens' && m.tap);
  const kills = models.filter(m => m.role === 'kill' && m.tap);
  for (const u of untaps) {
    // Counters per cycle must not run out: a counter-paid untap needs a counter engine with a surplus.
    let ce = null;
    if (u.counterCost) {
      ce = counters.map(m => ({ m, s: val(m.out, E, C, P) - u.counterCost })).filter(x => x.s > 0).sort((a, b) => b.s - a.s)[0];
      if (!ce) continue;
    }
    // Mana per cycle: the best mana engine, after its own untap and (for counter-paid untaps) its share of counter cycles.
    const best = manas.map(m => {
      let net = val(m.out, E, C, P) - u.mana - m.mana;
      if (ce) net -= (u.counterCost / ce.s) * (u.mana + ce.m.mana);
      return { m, net };
    }).sort((a, b) => b.net - a.net)[0];
    const infMana = !!best && best.net > 0;
    const freeUntap = !u.counterCost && !u.mana;
    // The counter cycle alone, when it needs no mana: unbounded size but no mana.
    if (!infMana && !(freeUntap)) {
      if (!(ce && u.mana + ce.m.mana === 0)) continue;
    }
    for (const k of kills) {
      const tribeTaps = k.tapOthers || 0;
      const tok = tokens.sort((a, b) => a.mana - b.mana)[0] || null;
      if (tribeTaps && !(tok && (infMana || (freeUntap && tok.mana === 0)))) continue;   // fresh untapped tribe members each time
      if ((k.mana || u.mana || (tribeTaps && tok && tok.mana)) && !infMana) continue;
      return { untap: u, counters: ce ? ce.m : null, mana: infMana ? best.m : null, tokens: tribeTaps ? tok : null, kill: k, infMana };
    }
  }
  return null;
}

// ── a deck's combo plans ────────────────────────────────────────────────────
function detectCombos(deck) {
  if (deck._combos) return deck._combos;
  const plans = [];
  const all = (deck.unique || deck.defs || []).slice();
  if (deck.commander && !all.includes(deck.commander)) all.unshift(deck.commander);
  const hosts = all.filter(d => d.inherits && d.isCreature);
  for (const host of hosts) {
    const what = host.inherits.what;
    const tribe = host.subLc.includes(what) ? what : (host.subLc[0] || null);
    const donors = all.filter(d => d !== host && (d.subLc.includes(what) || d.types.has(what)));
    const models = [];
    for (const rec of host.activated) { const m = modelAbility(rec, false, tribe); if (m) { m.from = host; models.push(m); } }
    for (const rec of host.manaAbilities) { const m = modelAbility(rec, true, tribe); if (m) { m.from = host; models.push(m); } }
    for (const d of donors) {
      for (const rec of d.activated) { const m = modelAbility(rec, false, tribe); if (m) { m.from = d; models.push(m); } }
      for (const rec of d.manaAbilities) { const m = modelAbility(rec, true, tribe); if (m) { m.from = d; models.push(m); } }
    }
    const P = host.basePower || 0;
    // The fewest tribe members on the battlefield the loop needs (the host counts as one).
    let sol = null, E = 1;
    for (; E <= 4 && !sol; E++) sol = solve(models, E, P);
    E--;
    if (!sol) continue;
    const alt = role => models.filter(m => m.role === role && (role === 'untap' || m.tap) && (!sol[role] || m.rec === sol[role].rec || (role === 'mana' && val(m.out, E, E, P) > sol.untap.mana + m.mana))).map(m => m.from).filter((d, i, a) => a.indexOf(d) === i);
    const roles = ['untap', 'counters', 'mana', 'tokens', 'kill'].filter(r => sol[r]);
    const pieces = {};
    for (const r of roles) pieces[r] = alt(r).filter(d => d !== host).length ? alt(r).filter(d => d !== host) : [];
    // A role another role's only card already fills is no extra piece (Devoted Druid untaps and makes mana too).
    roles.forEach((r, ri) => { if (roles.some((q, qi) => qi < ri && pieces[q].length === 1 && pieces[r].includes(pieces[q][0]))) pieces[r] = []; });
    if (sol.mana && !pieces.mana.length) { const own = models.find(m => m.role === 'mana' && m.tap && m.from === sol.untap.from); if (own) sol.mana = own; }
    const need = roles.filter(r => pieces[r].length);          // roles the host does not cover itself
    const plural = w => !w ? 'creatures' : /f$/.test(w) ? w.slice(0, -1) + 'ves' : w + 's';
    const line = `${host.name} on the battlefield, able to tap, with ${need.map(r => r + ': ' + pieces[r].map(d => d.name).join(' / ')).join('; ')} in the graveyard`
      + ` and ${E} ${E > 1 ? plural(tribe) : (tribe || 'creature')} in play: ${sol.untap.from.name}'s untap`
      + (sol.counters ? ` paid by ${sol.counters.from.name}'s counters (+${val(sol.counters.out, E, E, P) - sol.untap.counterCost} net each)` : '')
      + (sol.mana ? `, ${sol.mana.from.name} for unbounded mana` : '')
      + (sol.tokens ? `, ${sol.tokens.from.name} for unbounded ${tribe || 'creature'} tokens` : '')
      + `, then ${sol.kill.from.name} again and again`;
    plans.push({ host, zone: 'graveyard', tribe, pieces, need, elvesNeeded: E, sol, line, commander: host === deck.commander });
  }
  plans.sort((a, b) => (b.commander ? 1 : 0) - (a.commander ? 1 : 0) || a.need.length - b.need.length);
  deck._combos = plans;
  return plans;
}

/**
 * Does the deck win by combat? Few efficient attackers (power 3 or more for 3 or less mana, or
 * evasive) and a low creature count read as "no": a deck with a plan then plays as a combo deck.
 */
function playsCombo(deck) {
  if (deck._playsCombo != null) return deck._playsCombo;
  const plans = detectCombos(deck);
  let r = false;
  if (plans.length) {
    const cr = (deck.defs || []).filter(d => d.isCreature && !d.isLand);
    const beaters = cr.filter(d => (d.basePower || 0) >= 4 || ((d.basePower || 0) >= 3 && d.mv <= 3) || (((d.basePower || 0) >= 2) && (d.keywords.has('flying') || d.keywords.has('menace') || d.keywords.has('trample'))));
    r = beaters.length < 10;
    deck._beaters = beaters.length;
  }
  deck._playsCombo = r;
  return r;
}

/** Where the game stands on a plan: what is missing, and can it go off now. */
function planState(g, plan) {
  const gyNames = new Set(g.you.graveyard.map(o => o.def.name));
  const missing = [];
  for (const r of plan.need) if (!plan.pieces[r].some(d => gyNames.has(d.name))) missing.push({ role: r, any: plan.pieces[r] });
  const host = g.bf.find(o => o.def === plan.host || o.def.name === plan.host.name);
  const tribeCount = g.bf.filter(o => g.isCreature(o) && (o.def.subLc.includes(plan.tribe) || o.def.types.has(plan.tribe))).length;
  const hostReady = !!host && !host.tapped && g.canTapForCost(host);
  const enough = tribeCount >= plan.elvesNeeded || (plan.sol.tokens && g.available() >= plan.sol.tokens.mana);
  return { ready: !missing.length && hostReady && enough, missing, host, hostReady, tribeCount, enough };
}

/**
 * Run the loop. Every step is taken once through the engine (the abilities must be there and do
 * what the plan says), then the loop is shortcut — as a player would: "I do this N times" — and the
 * kill is repeated until every opponent is out.
 */
function goOff(g, plan) {
  const st = planState(g, plan);
  if (!st.ready) return false;
  const host = st.host;
  const recs = g.grantedAbilities(host).concat(host.def.activated);
  const find = m => recs.find(r => r.from === m.from.name || (r.a && r.a.text === m.rec.a.text));
  const untap = find(plan.sol.untap), ctr = plan.sol.counters ? find(plan.sol.counters) : null, kill = find(plan.sol.kill);
  if (!untap || !kill || (plan.sol.counters && !ctr)) { g.note(`    combo: ${plan.host.name} lacks a piece it should have — not going off`); return false; }
  g.note(`combo: ${plan.line}`);
  // One real cycle: tap for counters (on the host), untap with the counter cost.
  if (ctr) {
    const info = g.activatable(host, ctr);
    if (!info) { g.note('    combo: the counter ability cannot be activated'); return false; }
    const before = ((host.counters || {})['+1/+1'] || 0);
    const pick = g.pilot.chooseCreatures;
    g.pilot.chooseCreatures = (gg, cands, n) => cands.includes(host) ? [host] : pick.call(g.pilot, gg, cands, n);
    try { g.activate(host, ctr, info); } finally { g.pilot.chooseCreatures = pick; }
    if (((host.counters || {})['+1/+1'] || 0) <= before) { g.note('    combo: no counters came — stopping'); return false; }
  }
  const ui = g.activatable(host, untap);
  if (host.tapped && ui) g.activate(host, untap, ui);
  if (host.tapped || host.zone !== 'battlefield') { g.note('    combo: the untap did not work — stopping'); return false; }
  // One token, made for real, then untapped again (the kill needs fresh tribe members each time).
  if (plan.sol.tokens) {
    const tok = find(plan.sol.tokens), ti = tok && g.activatable(host, tok);
    const n0 = g.bf.length;
    if (ti) { g.activate(host, tok, ti); const ui2 = g.activatable(host, untap); if (host.tapped && ui2) g.activate(host, untap, ui2); }
    if (ti && g.bf.length <= n0) { g.note('    combo: no token came — stopping'); return false; }
    if (host.tapped) { g.note('    combo: the second untap did not work — stopping'); return false; }
  }
  // The rest is the same cycle again: shortcut.
  const each = plan.sol.kill.out.k;
  const opps = g.livingOpps ? g.livingOpps() : [];
  const reps = Math.max(1, ...opps.map(p => Math.ceil((p.life || p.game && p.game.you.life || 0) / each)));
  g.note(`    combo: the loop repeats (${plan.sol.untap.from.name} + ${plan.sol.counters ? plan.sol.counters.from.name : 'free'}${plan.sol.mana ? ' + ' + plan.sol.mana.from.name + ' for mana' : ''}${plan.sol.tokens ? ' + ' + plan.sol.tokens.from.name + ' for tokens' : ''}); ${plan.sol.kill.from.name} ${reps} time${reps > 1 ? 's' : ''}`);
  g.comboKill = { name: plan.host.name, by: plan.sol.kill.from.name };
  const effs = plan.sol.kill.rec.a.effects;
  for (let i = 0; i < reps && !g.over; i++) {
    if (!(g.livingOpps ? g.livingOpps() : []).length) break;
    g._ability(host, plan.sol.kill.from.name, effs, { src: host, activated: true, abilityText: plan.sol.kill.rec.a.text || '', quiet: true });
    if (g.table) g.table.settle && g.table.settle();
  }
  g.flush();
  return true;
}

module.exports = { detectCombos, playsCombo, planState, goOff, modelAbility, solve };
