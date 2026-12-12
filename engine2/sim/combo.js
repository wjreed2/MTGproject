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
    const rd = require('./read/activated').read(a, rec.def || null);
    const ps = rd.parts.filter(p => p.k !== 'none');
    if (rd.unread || ps.length !== 1) return null;
    const p = ps[0];
    if (p.k === 'counter_self' && p.kind === '-1/-1') m.counterCost = 1;
    else if (p.k === 'tap_others' && p.n > 1 && !p.another && p.f.types.length + p.f.subs.length === 1 && !p.f.colours.length) { m.tapOthers = p.n; m.tapOthersWhat = p.f.subs[0] || p.f.types[0]; }
    else return null;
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
/** "Whenever a creature enters, untap all creatures" (Intruder Alarm). */
function isAlarm(d) {
  return !!d && !d.isCreature && (d.triggers || []).some(r => {
    const t = r.a && r.a.trigger, f = t && t.subject;
    return t && t.event === 'etb' && f && (f.types || []).map(lc).includes('creature') && !f.or_self
      && (r.a.effects || []).some(e => e.op === 'untap' && e.target && e.target.object && e.target.object.all && (e.target.object.types || []).map(lc).includes('creature') && e.target.object.controller !== 'opp');
  });
}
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
  // The same host with an "untap every creature whenever a creature enters" permanent (Intruder Alarm): each token the
  // host (or the token maker itself, on the battlefield) makes untaps everything, so no counter-paid untap is needed.
  // The token maker and the kill must sit on two different creatures (the kill taps its user; the next token untaps it),
  // and the token's mana comes from a mana creature that untaps with the rest.
  for (const host of hosts) {
    const alarms = all.filter(isAlarm);
    if (!alarms.length) continue;
    const what = host.inherits.what;
    const tribe = host.subLc.includes(what) ? what : (host.subLc[0] || null);
    const donors = all.filter(d => d !== host && (d.subLc.includes(what) || d.types.has(what)));
    const models = [];
    for (const d of [host].concat(donors)) for (const rec of d.activated) { const m = modelAbility(rec, false, tribe); if (m && m.tap && (m.role === 'tokens' || m.role === 'kill')) { m.from = d; models.push(m); } }
    const toks = models.filter(m => m.role === 'tokens'), kills = models.filter(m => m.role === 'kill' && (!m.tapOthers || m.tapOthersWhat === tribe));
    if (!toks.length || !kills.length) continue;
    const mana = all.filter(d => d.isCreature && !d.isLand && (d.manaAbilities || []).some(r => r.a && r.a.cost && r.a.cost.tap));
    if (!mana.length) continue;
    const tokMana = Math.min(...toks.map(m => m.mana));
    const line = `${alarms[0].name} on the battlefield: ${host.name} (or the card itself, in play) makes a token with ${toks.map(m => m.from.name).join(' / ')} — every creature untaps — and ${kills.map(m => m.from.name).join(' / ')} kills again and again (${tokMana ? 'the token\'s mana from a mana creature that untaps each lap' : 'no mana needed'})`;
    plans.push({ kind: 'alarm', host, zone: 'graveyard', tribe, alarm: alarms, tokens: toks, kills, manaCreatures: mana, tokMana,
      pieces: { alarm: alarms, tokens: toks.map(m => m.from).filter(d => d !== host), kill: kills.map(m => m.from).filter(d => d !== host) },
      need: ['alarm', 'tokens', 'kill'], elvesNeeded: 1, sol: { kill: kills[0], tokens: toks[0], untap: { from: alarms[0], counterCost: 0, mana: 0 } }, line, commander: host === deck.commander });
  }
  plans.sort((a, b) => (b.commander ? 1 : 0) - (a.commander ? 1 : 0) || (a.kind === 'alarm' ? 1 : 0) - (b.kind === 'alarm' ? 1 : 0) || a.need.length - b.need.length);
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

// ── two-card loops (no host) ────────────────────────────────────────────────
// Read from the deck's semantics, for digging and casting only (the deck keeps its own way of attacking):
//   • 'pair'  — "whenever you gain life, an opponent loses that much" with "whenever an opponent loses life, you gain that
//     much" (Sanguine Bond / Vito with Exquisite Blood / Bloodthirsty Conqueror). Both on the battlefield, any life change
//     starts the loop, and Table.loopShortcut ends it as a kill.
//   • 'altar' — a creature that can be cast from the graveyard, a sacrifice outlet that makes at least its mana back, and a
//     "whenever a creature dies, opponents lose life" drain (Gravecrawler + Phyrexian Altar + Blood Artist): unbounded
//     casts and deaths, so unbounded drain. goOffAltar runs one lap for real and shortcuts the rest.
const thatMuch = e => /that much/i.test(String((e.n && e.n.formula) || e.text || ''));
function detectPairs(deck) {
  if (deck._pairs) return deck._pairs;
  const all = (deck.unique || deck.defs || []).slice();
  if (deck.commander && !all.includes(deck.commander)) all.unshift(deck.commander);
  const out = [];
  const gain = all.filter(d => (d.triggers || []).some(r => r.a.trigger && r.a.trigger.event === 'lifegain' && r.a.trigger.controller_scope !== 'opponent'
    && (r.a.effects || []).some(e => /^(lose_life|damage|drain)$/.test(e.op) && thatMuch(e) && e.target && /opponent|each_opponent|target_player/.test(e.target.who || ''))));
  const loss = all.filter(d => (d.triggers || []).some(r => r.a.trigger && r.a.trigger.event === 'lifeloss' && (r.a.trigger.controller_scope === 'opponent' || (r.a.trigger.subject && r.a.trigger.subject.controller === 'opp'))
    && (r.a.effects || []).some(e => e.op === 'gain_life' && thatMuch(e))));
  if (gain.length && loss.length) out.push({ kind: 'pair', zone: 'battlefield', pieces: { gain, loss }, need: ['gain', 'loss'],
    line: `${gain.map(d => d.name).join(' / ')} with ${loss.map(d => d.name).join(' / ')}: each life gained makes an opponent lose it, which gains it again` });
  const recur = all.filter(d => d.isCreature && (d.statics || []).some(r => (r.a.effects || []).some(e => e.op === 'play_from_zone' && e.zone_from === 'graveyard' && /cast (this card|it|~)/i.test(e.text || r.a.text || ''))));
  const outlets = all.filter(d => (d.manaAbilities || []).some(r => r.a.cost && r.a.cost.sacrifice && ((r.a.cost.sacrifice.types || []).map(lc).includes('creature')) && (r.a.effects || []).some(e => e.op === 'add_mana')));
  const drainsFor = rc => all.filter(d => d !== rc && (d.triggers || []).some(r => r.a.trigger && r.a.trigger.event === 'dies' && r.a.trigger.subject && ((r.a.trigger.subject.types || []).map(lc).includes('creature') || (r.a.trigger.subject.sub || []).map(lc).some(t => rc.subLc.includes(t))) && r.a.trigger.subject.controller !== 'opp' && !r.a.trigger.subject.token
    && (r.a.effects || []).some(e => /^(drain|lose_life|damage)$/.test(e.op) && e.target && /each_opponent|target_player|target_opponent/.test(e.target.who || '') && e.n && e.n.kind === 'fixed' && e.n.value > 0)));
  const outMana = d => { const r = d.manaAbilities.find(x => x.a.cost && x.a.cost.sacrifice); const e = r && r.a.effects.find(x => x.op === 'add_mana'); const RM = require('./read/add_mana'); return e && RM.anyish(e, r.a.text) ? { n: 1, any: true } : { n: e ? RM.perRep(e, r.a.text) : 1, any: false }; };
  for (const rc of recur) {
    const ok = outlets.filter(o => { const om = outMana(o); return om.n >= rc.mv && (om.any || !/[WUBRG]/.test(String(rc.mana_cost || rc.cost && rc.cost.raw || ''))); });
    const drains = drainsFor(rc);
    if (!ok.length || !drains.length) continue;
    out.push({ kind: 'altar', zone: 'battlefield', recur: rc, pieces: { recur: [rc], outlet: ok, drain: drains }, need: ['recur', 'outlet', 'drain'],
      line: `${rc.name} cast from the graveyard again and again, sacrificed to ${ok.map(d => d.name).join(' / ')} for its own mana, each death draining through ${drains.map(d => d.name).join(' / ')}` });
  }
  deck._pairs = out;
  return out;
}
/** Where a two-card plan stands. 'recur' is in place anywhere but the library; the rest on the battlefield. */
function pairState(g, plan) {
  const on = names => g.bf.find(o => names.some(d => d.name === o.def.name));
  const missing = [];
  for (const r of plan.need) {
    const any = plan.pieces[r];
    const here = r === 'recur' ? (on(any) || g.you.graveyard.find(o => any.some(d => d.name === o.def.name)) || g.you.hand.find(o => any.some(d => d.name === o.def.name))) : on(any);
    if (!here) missing.push({ role: r, any, zone: 'battlefield' });
  }
  let ready = !missing.length;
  if (ready && plan.kind === 'altar') {
    // Cast from the graveyard needs its condition ("as long as you control a Zombie") and the first cast's mana.
    const rc = g.bf.find(o => o.def.name === plan.recur.name) || g.you.graveyard.find(o => o.def.name === plan.recur.name);
    const kin = (plan.recur.subLc || []).find(t => new RegExp('control an? ' + t + '\\b', 'i').test(plan.recur.text || ''));
    if (!rc || (kin && !g.bf.some(o => o !== rc && g.isCreature(o) && o.def.subLc.includes(kin)))) ready = false;
    else if (rc.zone !== 'battlefield' && g.available() < plan.recur.mv) ready = false;
  }
  if (plan.kind === 'pair') ready = false;   // nothing to do: the loop runs when life changes (Table.loopShortcut)
  return { ready, missing, kind: plan.kind };
}
/** The altar loop: one real lap (sacrifice for mana, the drain triggers), then the rest as a shortcut. */
function goOffAltar(g, plan) {
  const st = pairState(g, plan);
  if (!st.ready) return false;
  g.note(`combo: ${plan.line}`);
  let rc = g.bf.find(o => o.def.name === plan.recur.name);
  if (!rc) {
    const c = g.you.graveyard.find(o => o.def.name === plan.recur.name);
    const info = c && g.castable(c, 'graveyard');
    if (!info) { g.note('    combo: it cannot be cast from the graveyard — not going off'); return false; }
    g.cast(c, info); if (g.table && g.table.settle) g.table.settle(); g.flush();
    rc = g.bf.find(o => o.def.name === plan.recur.name);
    if (!rc) { g.note('    combo: it did not resolve — stopping'); return false; }
  }
  const drainObjs = g.bf.filter(o => plan.pieces.drain.some(d => d.name === o.def.name));
  const lives0 = (g.livingOpps ? g.livingOpps() : []).map(p => p.life);
  g.sacrifice(rc); g.flush(); if (g.table && g.table.settle) g.table.settle();
  const lives1 = (g.livingOpps ? g.livingOpps() : []).map(p => p.life);
  if (rc.zone !== 'graveyard' || !drainObjs.length || lives1.join() === lives0.join()) { g.note('    combo: the lap drained nothing — stopping'); return false; }
  const opps = g.livingOpps ? g.livingOpps() : [];
  const reps = Math.min(400, opps.reduce((k, p) => k + Math.max(0, p.life), 0));
  g.note(`    combo: the loop repeats (${plan.recur.name} cast from the graveyard with the mana its sacrifice made; ${drainObjs.map(o => o.def.name).join(', ')} drain each time)`);
  g.comboKill = { name: plan.recur.name + ' loop', by: drainObjs[0].def.name };
  for (let i = 0; i < reps && !g.over; i++) {
    if (!(g.livingOpps ? g.livingOpps() : []).length) break;
    for (const d of drainObjs) { if (d.zone !== 'battlefield') continue; const rec = d.def.triggers.find(r => r.a.trigger && r.a.trigger.event === 'dies'); if (rec) g._ability(d, d.def.name, rec.a.effects, { src: d, quiet: true }); }
    if (g.table) g.table.settle && g.table.settle();
  }
  g.flush();
  return true;
}

/** Where the game stands on a plan: what is missing, and can it go off now. */
function planState(g, plan) {
  if (plan.kind === 'alarm') return alarmState(g, plan);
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
 * The Intruder Alarm variant: the Alarm in play (or in hand with the mana to cast it and still make the first token),
 * a token maker and a kill on two different untapped creatures able to tap (the host's from the graveyard, or the card
 * itself on the battlefield), and a mana creature able to tap for the token's mana each lap.
 */
function alarmState(g, plan) {
  const gyNames = new Set(g.you.graveyard.map(o => o.def.name));
  const host = g.bf.find(o => o.def === plan.host || o.def.name === plan.host.name);
  const hostReady = !!host && !host.tapped && g.canTapForCost(host);
  const alarmOn = g.bf.find(o => plan.alarm.some(d => d.name === o.def.name));
  const alarmHand = !alarmOn && g.you.hand.find(o => plan.alarm.some(d => d.name === o.def.name));
  const users = role => {
    const ms = role === 'tokens' ? plan.tokens : plan.kills, out = [];
    for (const m of ms) {
      if (m.from === plan.host || gyNames.has(m.from.name)) { if (hostReady) out.push({ obj: host, m }); }
      for (const o of g.bf) if (o.def.name === m.from.name && o !== host && !o.tapped && g.canTapForCost(o)) out.push({ obj: o, m });
    }
    return out;
  };
  const tu = users('tokens'), ku = users('kill');
  let pair = null;
  for (const t of tu) { for (const k of ku) if (k.obj !== t.obj) { pair = { tok: t, kill: k }; break; } if (pair) break; }
  const used = pair ? [pair.tok.obj, pair.kill.obj] : [];
  const dork = g.bf.find(o => g.isCreature(o) && !used.includes(o) && !o.tapped && g.canTapForCost(o) && (g.manaRecs ? g.manaRecs(o) : o.def.manaAbilities).some(r => r.a && r.a.cost && r.a.cost.tap));
  const missing = [];
  if (!alarmOn && !alarmHand) missing.push({ role: 'alarm', any: plan.alarm, zone: 'hand' });
  const hostOk = !!host || g.you.command.some(o => o.def.name === plan.host.name) || g.you.hand.some(o => o.def.name === plan.host.name);
  // Pieces the host can use from the graveyard, or the cards themselves on the battlefield.
  const have = (ms) => ms.some(m => (m.from === plan.host ? hostOk : gyNames.has(m.from.name) || g.bf.some(o => o.def.name === m.from.name)));
  if (!have(plan.tokens)) missing.push({ role: 'tokens', any: plan.pieces.tokens, zone: 'graveyard' });
  if (!have(plan.kills)) missing.push({ role: 'kill', any: plan.pieces.kill, zone: 'graveyard' });
  const manaOk = !plan.tokMana || !!dork;
  const castOk = !!alarmOn || (!!alarmHand && g.available() >= alarmHand.def.mv + plan.tokMana && !!g.castable(alarmHand, 'hand'));
  const ready = !missing.length && !!pair && manaOk && castOk;
  return { ready, missing, host, hostReady, tribeCount: 0, enough: manaOk, pair, dork, alarmOn, alarmHand, kind: 'alarm' };
}

/** Run the Alarm loop: cast the Alarm if needed, one real token (everything untaps), then the kill as a shortcut. */
function goOffAlarm(g, plan) {
  let st = alarmState(g, plan);
  if (!st.ready) return false;
  g.note(`combo: ${plan.line}`);
  if (!st.alarmOn) {
    const info = g.castable(st.alarmHand, 'hand');
    if (!info) { g.note('    combo: the Alarm cannot be cast — not going off'); return false; }
    g.cast(st.alarmHand, info);
    if (g.table && g.table.settle) g.table.settle();
    g.flush();
    st = alarmState(g, plan);
    if (!st.alarmOn || !st.pair) { g.note('    combo: the Alarm did not resolve — stopping'); return false; }
  }
  const { tok, kill } = st.pair;
  const recOf = (u) => { const recs = u.obj === st.host ? g.grantedAbilities(u.obj).concat(u.obj.def.activated) : u.obj.def.activated; return recs.find(r => r.from === u.m.from.name || (r.a && r.a.text === u.m.rec.a.text)); };
  const tr = recOf(tok), kr = recOf(kill);
  if (!tr || !kr) { g.note('    combo: a piece lacks its ability — not going off'); return false; }
  const ti = g.activatable(tok.obj, tr);
  if (!ti) { g.note('    combo: the token ability cannot be activated'); return false; }
  const n0 = g.bf.length;
  g.activate(tok.obj, tr, ti);
  if (g.table && g.table.settle) g.table.settle();
  g.flush();
  if (g.bf.length <= n0) { g.note('    combo: no token came — stopping'); return false; }
  if (tok.obj.tapped) { g.note('    combo: the Alarm did not untap the token maker — stopping'); return false; }
  const each = kill.m.out.k;
  const opps = g.livingOpps ? g.livingOpps() : [];
  const reps = Math.max(1, ...opps.map(p => Math.ceil((p.life || p.game && p.game.you.life || 0) / each)));
  g.note(`    combo: the loop repeats (${tok.m.from.name} makes a token, ${plan.alarm[0].name} untaps everything, ${st.dork ? st.dork.def.name + ' pays the mana, ' : ''}${kill.m.from.name} fires); ${kill.m.from.name} ${reps} time${reps > 1 ? 's' : ''}`);
  g.comboKill = { name: plan.host.name + ' + ' + plan.alarm[0].name, by: kill.m.from.name };
  for (let i = 0; i < reps && !g.over; i++) {
    if (!(g.livingOpps ? g.livingOpps() : []).length) break;
    g._ability(kill.obj, kill.m.from.name, kill.m.rec.a.effects, { src: kill.obj, activated: true, abilityText: kill.m.rec.a.text || '', quiet: true });
    if (g.table) g.table.settle && g.table.settle();
  }
  g.flush();
  return true;
}

/**
 * Run the loop. Every step is taken once through the engine (the abilities must be there and do
 * what the plan says), then the loop is shortcut — as a player would: "I do this N times" — and the
 * kill is repeated until every opponent is out.
 */
function goOff(g, plan) {
  if (plan.kind === 'alarm') return goOffAlarm(g, plan);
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

module.exports = { detectCombos, playsCombo, planState, goOff, modelAbility, solve, isAlarm, detectPairs, pairState, goOffAltar };
