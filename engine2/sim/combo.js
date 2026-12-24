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
    // (online mix, Sephiroth, Fabled SOLDIER: transformed on the fourth drain, its emblem "Whenever a creature dies, target opponent
    // loses 1 life …" drains from then on: an emblem's dies trigger about any creature, or one of yours, is a drain of the lap too)
    const emb = (g.emblems || []).map(x => x && x.obj).filter(o => o && (o.def.triggers || []).some(r => r.a && r.a.trigger && r.a.trigger.event === 'dies' && !(r.a.trigger.subject && r.a.trigger.subject.controller === 'opp')));
    let fired = 0;
    for (const d of drainObjs.concat(emb)) { if (d.zone !== 'battlefield' && !d.emblem) continue; const rec = d.def.triggers.find(r => r.a.trigger && r.a.trigger.event === 'dies'); if (rec) { fired++; const rk = 'r' + rec.idx + ':' + g.turnKey; d.used = d.used || {}; const n = d.used[rk] = (d.used[rk] || 0) + 1; g._ability(d, d.def.name, rec.a.effects, { src: d, quiet: true, resolveCount: n }); } }   // (online mix, Sephiroth, Fabled SOLDIER: "the fourth time this ability has resolved this turn": counted as Game#_resolveTrigger counts it)
    if (!fired) break;
    g.flush();   // (online mix: each lap's triggers resolve before the next is announced: piled up, all aimed at one opponent, they fizzled once that player was out)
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
  // pieces that must be on the battlefield (the 'flourish' plan's token maker: detectExtras)
  for (const b of plan.bf || []) if (!g.bf.some(o => b.any.some(d => d.name === o.def.name))) missing.push({ role: b.role, any: b.any, zone: 'battlefield' });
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
    g.flush();   // (online mix: each lap's triggers resolve before the next is announced: piled up, all aimed at one opponent, they fizzled once that player was out)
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
  const nU = g.bf.length;
  const ui = g.activatable(host, untap);
  if (host.tapped && ui) g.activate(host, untap, ui);
  if (host.tapped || host.zone !== 'battlefield') { g.note('    combo: the untap did not work — stopping'); return false; }
  // Tokens from the untap's -1/-1 counter (Flourishing Defenses: detectExtras 'flourish'): the untap just made one.
  if (plan.sol.tokens && plan.sol.tokens.flourish) {
    if (g.bf.length <= nU) { g.note(`    combo: ${plan.sol.tokens.from.name} made no token — stopping`); return false; }
  } else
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
    g.flush();   // (online mix: each lap's triggers resolve before the next is announced: piled up, all aimed at one opponent, they fizzled once that player was out)
    if (g.table) g.table.settle && g.table.settle();
  }
  g.flush();
  return true;
}

// ── more ways the same loops win (Will, 16 Dec: "teach it all the unrecognized ways") ───────────────────────────────
// detectExtras(deck) → plans used only alongside a deck's own host plan (pilot comboState; never by playsCombo, so a deck
// with no host plan plays as before). Each has its own expert switch in the pilot:
//   'flourish'   the host plan with its tokens from "whenever a -1/-1 counter is put on a creature, create a <tribe> token"
//                on the battlefield (Flourishing Defenses): the counter-paid untap makes the token, no token ability needed.
//   'engine'     the host's untap + counters loop with no kill piece (Devoted Druid + Immaculate Magistrate): unbounded
//                untaps, so unbounded +1/+1 counters on any creature and every tap ability the host has (unbounded mana,
//                tokens, pumps). Run once a turn before combat, then the finishers below, then the attack.
//   'alarmwide'  the Intruder Alarm loop with no kill piece: unbounded tokens (and every creature's tap abilities again
//                each lap). Only when the finishers make the attack lethal (the Alarm keeps our creatures tapped after).
// The finishers (finishLoop): an "each opponent blights" on-enter trigger (High Perfect Morcant) fed tokens until every
// opponent's creatures are gone; a sacrifice-a-creature draw (Vampiric Rites) fed tokens to dig; unbounded mana floated
// for the cards that dig finds; +1/+1 counters, a target pump (Timberwatch Elf, Greenhilt Trainee) or a team pump with
// unbounded mana (Tyvar) on every creature able to attack until each is lethal.
const tribeTok = (e, tribe) => e && e.op === 'create_token' && e.token && /^\d+\/\d+$/.test(String(e.token.pt || '').trim())
  && (!tribe || new RegExp('\\b' + tribe + '\\b').test(lc((e.token.name || '') + ' ' + (e.token.types || ''))));
/** "Whenever a -1/-1 counter is put on a creature, (you may) create a <tribe> token" (Flourishing Defenses). */
function counterTokenRec(d, tribe) {
  return (d.triggers || []).find(r => { const t = r.a && r.a.trigger; return t && t.event === 'counter_placed' && /-1\/-1/.test(String((t.subject && t.subject.text) || r.a.text || ''))
    && (r.a.effects || []).length === 1 && tribeTok(r.a.effects[0], tribe); }) || null;
}
/** "Whenever this or another <tribe> you control enters, each opponent blights / puts a -1/-1 counter on a creature" (High Perfect Morcant). */
function blightRec(d, tribe) {
  return (d.triggers || []).find(r => { const t = r.a && r.a.trigger, f = t && t.subject; return t && t.event === 'etb' && f && f.controller !== 'opp'
    && ((f.sub || []).map(lc).includes(tribe) || ((f.types || []).map(lc).includes('creature') && !(f.sub || []).length))
    && (r.a.effects || []).some(e => e.op === 'put_counter' && e.counter_kind === '-1/-1' && e.target && e.target.who === 'each_opponent'); }) || null;
}
/** "{cost}, Sacrifice a creature: … draw a card" with no tap (Vampiric Rites). */
function sacDrawRec(d) {
  return (d.activated || []).find(r => { const c = r.a.cost || {}; return !c.tap && c.sacrifice && (c.sacrifice.types || []).map(lc).includes('creature') && !c.sacrifice.or_self
    && (r.a.effects || []).some(e => e.op === 'draw') && (r.a.effects || []).every(e => /^(draw|gain_life)$/.test(e.op)); }) || null;
}
/** What one tap ability does for a finisher: 'tokens', 'counters' (+1/+1 on target creature), 'pump' (target creature), 'mana'. */
function kitRole(r, tribe, isMana) {
  const effs = (r.a && r.a.effects) || [];
  if (isMana) return effs.some(e => e.op === 'add_mana') ? 'mana' : null;
  if (effs.length !== 1) return null;
  const e = effs[0], f = e.target && e.target.object;
  if (tribeTok(e, tribe)) return 'tokens';
  if (e.op === 'put_counter' && (e.counter_kind || '+1/+1') === '+1/+1' && f && (f.types || []).map(lc).includes('creature') && !f.all) return 'counters';
  if (e.op === 'pump' && f && (f.types || []).map(lc).includes('creature') && !f.all && e.duration === 'eot') return 'pump';
  return null;
}
/** "{mana}: creatures you control get +X/+X" with no tap (Tyvar): repeatable with unbounded mana. */
function teamPumpRec(r) {
  const c = (r.a && r.a.cost) || {}, effs = (r.a && r.a.effects) || [];
  return !c.tap && !c.sacrifice && !c.other && c.mana && effs.length === 1 && effs[0].op === 'pump' && effs[0].target && effs[0].target.object && effs[0].target.object.all;
}
/** A permanent that gives our creatures trample (Chronicle of Victory: the chosen type): a lethal attacker can't be chumped. */
const grantsTrample = d => !!d && !d.isCreature && (d.statics || []).some(r => (r.a.effects || []).some(e => e.op === 'grant_keyword' && /^trample$/i.test(e.keyword || '') && !(e.target && e.target.object && e.target.object.controller === 'opp')));
/** Every creature card with a tap ability a finisher uses, a team pump, a blighter, a sacrifice-draw or a trample anthem. */
const finisherCards = (all, tribe) => all.filter(d => blightRec(d, tribe) || sacDrawRec(d) || grantsTrample(d) || (d.activated || []).some(r => (r.a.cost || {}).tap && /^(counters|pump)$/.test(kitRole(r, tribe, false) || '') || teamPumpRec(r)));

function detectExtras(deck) {
  if (deck._comboX) return deck._comboX;
  const out = [];
  const base = detectCombos(deck);
  const all = (deck.unique || deck.defs || []).slice();
  if (deck.commander && !all.includes(deck.commander)) all.unshift(deck.commander);
  for (const main of base.filter(p => !p.kind)) {
    const host = main.host, tribe = main.tribe;
    // Flourishing: the same plan, tokens from the counter-paid untap
    const fl = all.filter(d => !d.isCreature && counterTokenRec(d, tribe));
    if (fl.length && main.sol.tokens && main.sol.untap.counterCost > 0) {
      const rec = counterTokenRec(fl[0], tribe);
      const syn = { role: 'tokens', tap: false, mana: 0, from: fl[0], flourish: true, rec };
      const pieces = Object.assign({}, main.pieces, { tokens: [] });
      out.push(Object.assign({}, main, { kind: 'flourish', pieces, need: main.need.filter(r => r !== 'tokens'), bf: [{ role: 'tokens', any: fl }], sol: Object.assign({}, main.sol, { tokens: syn }),
        line: main.line.replace(/; tokens: [^;]*?(?=; kill| in the graveyard)/, '').replace(/, [^,]* for unbounded [a-z]+ tokens/, '') + ` (tokens from ${fl.map(d => d.name).join(' / ')} on the battlefield: each untap's -1/-1 counter makes one)` }));
    }
    // Engine: untap + counters with no kill
    if (main.sol.untap.counterCost > 0 && main.sol.counters) {
      const untapBy = main.pieces.untap.length ? main.pieces.untap : [], ctrBy = (main.pieces.counters || []).length ? main.pieces.counters : [];
      const pieces = { untap: untapBy, counters: ctrBy };
      const need = ['untap', 'counters'].filter(r => pieces[r].length);
      const fin = finisherCards(all, tribe);
      out.push({ kind: 'engine', host, zone: 'graveyard', tribe, pieces, need, elvesNeeded: main.elvesNeeded, sol: { untap: main.sol.untap, counters: main.sol.counters, mana: main.sol.mana, infMana: !!main.sol.infMana },
        commander: main.commander, finishers: fin,
        line: `${host.name} on the battlefield, able to tap, with ${need.map(r => r + ': ' + pieces[r].map(d => d.name).join(' / ')).join('; ')} in the graveyard: unbounded untaps — unbounded +1/+1 counters${main.sol.infMana ? ' and mana' : ''}${fin.length ? ', finished by ' + fin.map(d => d.name).join(' / ') : ''}, then the attack` });
    }
  }
  for (const al of base.filter(p => p.kind === 'alarm')) {
    const fin = finisherCards(all, al.tribe);
    if (!fin.length) continue;
    out.push(Object.assign({}, al, { kind: 'alarmwide', kills: [], pieces: { alarm: al.alarm, tokens: al.pieces.tokens }, need: ['alarm', 'tokens'], finishers: fin,
      line: `${al.alarm[0].name} on the battlefield: ${al.host.name} (or the card itself, in play) makes tokens with ${al.tokens.map(m => m.from.name).join(' / ')} — every creature untaps each time — finished by ${fin.map(d => d.name).join(' / ')}, then a lethal attack` }));
  }
  deck._comboX = out;
  return out;
}

/** Creatures that can attack this turn (the host too), untapped or not when `untapAll` (the Alarm untaps them each lap). */
const attackersOf = (g, untapAll) => g.bf.filter(o => g.isCreature(o) && (untapAll || !o.tapped) && (!o.sick || g.hasKw(o, 'haste')) && !g.hasKw(o, 'defender') && !o.def.cantAttack && !o.pacified);
/**
 * The unbounded kit a running loop gives. mode 'host': the host's own and inherited tap abilities (it untaps for free);
 * mode 'alarm': every creature able to tap (all untap with each token) and the host's.
 */
function loopKit(g, plan, mode, host) {
  const tribe = plan.tribe;
  const srcs = [];
  const add = (obj, recs, isMana) => { for (const r of recs) { if (!(r.a && r.a.cost && r.a.cost.tap)) continue; const role = kitRole(r, tribe, isMana); if (role) srcs.push({ obj, rec: r, role }); } };
  if (host && host.zone === 'battlefield' && (!host.sick || g.hasKw(host, 'haste'))) {
    const granted = g.grantedAbilities(host);
    add(host, granted.filter(r => !(r.a.effects || []).some(e => e.op === 'add_mana')).concat(host.def.activated), false);
    const hm = (g.manaRecs ? g.manaRecs(host) : host.def.manaAbilities) || [];
    add(host, [...new Set(granted.filter(r => (r.a.effects || []).some(e => e.op === 'add_mana')).concat(hm))], true);
  }
  if (mode === 'alarm') for (const o of g.bf) if (o !== host && g.isCreature(o) && (!o.sick || g.hasKw(o, 'haste'))) { add(o, o.def.activated || [], false); add(o, (g.manaRecs ? g.manaRecs(o) : o.def.manaAbilities) || [], true); }
  const pick = role => srcs.filter(s => s.role === role);
  let tokens = pick('tokens')[0] || null;
  const fl = mode === 'host' && plan.sol && plan.sol.untap && plan.sol.untap.counterCost > 0 ? g.bf.find(o => !g.isCreature(o) && counterTokenRec(o.def, tribe)) : null;
  if (!tokens && fl) tokens = { obj: fl, rec: counterTokenRec(fl.def, tribe), role: 'tokens', flourish: true };
  const manas = pick('mana');
  let infMana;
  if (mode === 'host') infMana = !!(plan.sol && plan.sol.infMana);
  else { const dorks = new Set(manas.map(s => s.obj)); if (tokens) dorks.delete(tokens.obj); infMana = dorks.size >= (plan.tokMana || 0) + 1 && dorks.size >= 2; }
  const teamPumps = [];
  for (const o of g.bf) for (const r of (o === host ? g.grantedAbilities(host).concat(o.def.activated) : (o.def.activated || []))) if (teamPumpRec(r)) teamPumps.push({ obj: o, rec: r });
  const blighter = g.bf.find(o => blightRec(o.def, tribe));
  const rites = g.bf.map(o => ({ obj: o, rec: sacDrawRec(o.def) })).find(x => x.rec) || null;
  const anyColour = manas.some(s => (s.rec.a.effects || []).some(e => /any colou?r|\{B\}|\bB\b/i.test(String(e.mana || e.text || ''))));
  return { mode, host, tokens, counters: pick('counters')[0] || null, pump: pick('pump')[0] || null, manas, infMana, teamPumps, blighter, rites, anyColour };
}
/** Can the loop's attack kill every opponent? One unblocked lethal attacker each (a pump or counters make any attacker lethal). */
function wideLethal(g, kit, untapAll) {
  const opps = g.livingOpps ? g.livingOpps() : [];
  if (!opps.length) return false;
  const wipe = !!(kit.tokens && kit.blighter);
  const canPump = !!(kit.counters || kit.pump || (kit.teamPumps.length && kit.infMana));
  const att = attackersOf(g, untapAll);
  const maxLife = Math.max(...opps.map(p => p.life));
  const lethal = canPump ? att : att.filter(o => g.combatPower(o) >= maxLife);
  // a lethal attacker with trample kills its player through any blockers (pumped past their toughness: pumpAttackers);
  // without it, a player needs one more lethal attacker than they have blockers
  let tr = lethal.filter(o => g.hasKw(o, 'trample')).length, rest = lethal.length - tr;
  const blk = opps.map(p => wipe ? 0 : p.game.bf.filter(b => p.game.isCreature(b) && p.game.blockReady(b)).length).sort((a, b) => b - a);
  for (const b of blk) { if (tr > 0) { tr--; continue; } if (rest >= b + 1) { rest -= b + 1; continue; } return false; }
  return true;
}
/** Run one ability's effects as a step of the shortcut loop (its costs paid by the loop). */
function runFx(g, obj, rec, label, targetObj) {
  const pick = g.pilot.chooseCreatures;
  if (targetObj) g.pilot.chooseCreatures = (gg, cands, n) => cands.includes(targetObj) ? [targetObj] : pick.call(g.pilot, gg, cands, n);
  try { g._ability(obj, label, rec.a.effects, { src: obj, activated: true, abilityText: rec.a.text || '', quiet: true }); }
  finally { g.pilot.chooseCreatures = pick; }
  // an activated ability goes on the stack: resolve it now (the loop's shortcut)
  g.flush(); if (g.table && g.table.settle) g.table.settle(); g.flush();
}
const labelOf = (s) => s.rec.from || s.obj.def.name;
/** One activation's mana, floated: the units the ability makes (Game#manaUnits), a choice of colours settled as add_mana does. */
function floatOne(g, s) {
  const e = (s.rec.a.effects || []).find(x => x.op === 'add_mana');
  const units = e && g.manaUnits(s.obj, e, 1, s.rec.a.text);
  if (!units || !units.length) return 0;
  for (let u of units) {
    if (typeof u === 'string' && u.length > 1 && /^[WUBRGC]+$/.test(u)) { const c = g.pilot.chooseManaColour ? g.pilot.chooseManaColour(g, s.obj, u, 1) : null; u = c && u.includes(c) ? c : u[0]; }
    g.you.pool.push(u);
  }
  g.dirty();
  return units.length;
}
/** The finishers, in order: wipe, dig, float mana, pump the attack. Returns what was done (for the log and the tests). */
function finishLoop(g, kit) {
  const done = { tokens: 0, wiped: false, drew: 0, mana: 0, pumped: 0 };
  const opps = () => (g.livingOpps ? g.livingOpps() : []);
  const oppCreatures = () => opps().reduce((k, p) => k + p.game.bf.filter(b => p.game.isCreature(b)).length, 0);
  const mkToken = () => { const n0 = g.bf.length; runFx(g, kit.tokens.obj, kit.tokens.rec, labelOf(kit.tokens)); if (g.bf.length > n0) done.tokens++; return g.bf.length > n0; };
  // 1. Blight every opposing creature away, a token at a time.
  if (kit.tokens && kit.blighter && oppCreatures()) {
    for (let i = 0; i < 200 && oppCreatures() && !g.over; i++) if (!mkToken()) break;
    done.wiped = !oppCreatures();
    g.note(`    combo: ${done.tokens} ${kit.tokens.obj.def.name === labelOf(kit.tokens) ? '' : labelOf(kit.tokens) + ' '}tokens, ${kit.blighter.def.name} blights each time — ${done.wiped ? 'every opposing creature is gone' : oppCreatures() + ' opposing creatures left'}`);
  }
  // 2. Dig: a token for each sacrifice-draw, with the mana the loop makes (black from an any-colour source).
  if (kit.tokens && kit.rites && kit.infMana && kit.anyColour && !g.over) {
    const want = Math.min(20, Math.max(0, g.you.library.length - 10));
    for (let i = 0; i < want && !g.over; i++) {
      if (!mkToken()) break;
      const tok = g.bf.slice().reverse().find(o => o.isToken && g.isCreature(o));
      if (!tok || !g.sacrifice(tok)) break;
      runFx(g, kit.rites.obj, kit.rites.rec, kit.rites.obj.def.name);
      done.drew++;
    }
    if (done.drew) g.note(`    combo: ${kit.rites.obj.def.name} ${done.drew} times (a token sacrificed each time): ${done.drew} cards, ${done.drew} life`);
  }
  // 3. Float the loop's mana for what the hand can cast now.
  if (kit.infMana && kit.manas.length && !g.over) {
    const want = Math.min(60, 10 + g.you.hand.filter(o => !o.def.isLand).reduce((k, o) => k + (o.def.mv || 0), 0));
    const p0 = g.you.pool.length;
    for (let i = 0; i < 200 && g.you.pool.length - p0 < want; i++) { const s = kit.manas[i % kit.manas.length]; if (!floatOne(g, s) && i >= kit.manas.length) break; }
    done.mana = g.you.pool.length - p0;
    if (done.mana) g.note(`    combo: ${done.mana} mana floated from the loop (${[...new Set(kit.manas.map(labelOf))].join(', ')})`);
  }
  // 4. The pump waits for the attack (pumpAttackers, from the pilot as it declares attackers): until then the pilot may
  // still tap creatures for mana and abilities, and a pumped creature tapped for mana attacks no one.
  g.flush();
  return done;
}

/**
 * At the declaration of attackers, on a turn the loop ran: every creature able to attack made lethal (the loop is
 * unbounded, so this is its shortcut). On the Alarm route one more token first untaps everything.
 */
function pumpAttackers(g, kit) {
  const done = { pumped: 0 };
  if (kit.mode === 'alarm' && kit.tokens && kit.tokens.obj.zone === 'battlefield') runFx(g, kit.tokens.obj, kit.tokens.rec, labelOf(kit.tokens));
  // the host's loop untaps it (tapped since for an ability of its own): it attacks too
  if (kit.mode === 'host' && kit.untap && kit.host && kit.host.zone === 'battlefield' && kit.host.tapped) runFx(g, kit.host, kit.untap, kit.untap.from || kit.host.def.name);
  const live = g.livingOpps ? g.livingOpps() : [];
  if (live.length && !g.over) {
    const life = Math.max(...live.map(p => p.life));
    // a trampler must also get through every creature that can block it (their toughness, all of them at worst)
    const wall = live.reduce((k, p) => Math.max(k, p.game.bf.filter(b => p.game.isCreature(b) && p.game.blockReady(b)).reduce((t, b) => t + Math.max(0, p.game.chars(b).toughness), 0)), 0);
    const att = attackersOf(g, false);
    const targetOf = o => life + (g.hasKw(o, 'trample') ? wall : 0);
    const target = life;
    for (const o of att) {
      const need = targetOf(o) - g.combatPower(o);
      if (need <= 0) continue;
      if (kit.counters) { g.putCounters(o, { '+1/+1': need }); done.pumped++; continue; }
      if (kit.pump) { for (let i = 0; i < 40 && g.combatPower(o) < targetOf(o); i++) { const p = g.combatPower(o); runFx(g, kit.pump.obj, kit.pump.rec, labelOf(kit.pump), o); if (g.combatPower(o) <= p) break; } if (g.combatPower(o) >= target) done.pumped++; continue; }
    }
    if (!kit.counters && !kit.pump && kit.teamPumps.length && kit.infMana) {
      const tp = kit.teamPumps[0];
      for (let i = 0; i < 8 && att.some(o => g.combatPower(o) < targetOf(o)); i++) runFx(g, tp.obj, tp.rec, tp.rec.from || tp.obj.def.name);
      done.pumped = att.filter(o => g.combatPower(o) >= target).length;
    }
    if (done.pumped) g.note(`    combo: ${done.pumped} attacker${done.pumped > 1 ? 's' : ''} made lethal (${kit.counters ? '+1/+1 counters from ' + labelOf(kit.counters) : kit.pump ? labelOf(kit.pump) + ' again and again' : kit.teamPumps[0].obj.def.name + ' with the loop\'s mana'})`);
  }
  g.flush();
  return done;
}

/** The engine plan: the host's counters + untap loop with no kill piece. Ready once a turn, before combat. */
function engineState(g, plan) {
  const gyNames = new Set(g.you.graveyard.map(o => o.def.name));
  const missing = [];
  for (const r of plan.need) if (!plan.pieces[r].some(d => gyNames.has(d.name))) missing.push({ role: r, any: plan.pieces[r] });
  const host = g.bf.find(o => o.def === plan.host || o.def.name === plan.host.name);
  const tribeCount = g.bf.filter(o => g.isCreature(o) && (o.def.subLc.includes(plan.tribe) || o.def.types.has(plan.tribe))).length;
  const hostReady = !!host && !host.tapped && g.canTapForCost(host);
  const enough = tribeCount >= plan.elvesNeeded;
  const ready = !missing.length && hostReady && enough && g.phase === 'main1' && g._engineTurn !== g.turnKey;
  return { ready, missing, host, hostReady, tribeCount, enough, kind: 'engine' };
}
function goOffEngine(g, plan) {
  const st = engineState(g, plan);
  if (!st.ready) return false;
  g._engineTurn = g.turnKey;
  const host = st.host;
  const recs = g.grantedAbilities(host).concat(host.def.activated);
  const find = m => recs.find(r => r.from === m.from.name || (r.a && r.a.text === m.rec.a.text));
  const untap = find(plan.sol.untap), ctr = find(plan.sol.counters);
  if (!untap || !ctr) { g.note(`    combo: ${plan.host.name} lacks a piece it should have — not going off`); return false; }
  g.note(`combo: ${plan.line}`);
  // One real cycle: counters on the host, untap for its -1/-1 counter.
  const info = g.activatable(host, ctr);
  if (!info) { g.note('    combo: the counter ability cannot be activated'); return false; }
  const before = ((host.counters || {})['+1/+1'] || 0);
  const pick = g.pilot.chooseCreatures;
  g.pilot.chooseCreatures = (gg, cands, n) => cands.includes(host) ? [host] : pick.call(g.pilot, gg, cands, n);
  try { g.activate(host, ctr, info); } finally { g.pilot.chooseCreatures = pick; }
  if (((host.counters || {})['+1/+1'] || 0) <= before) { g.note('    combo: no counters came — stopping'); return false; }
  const ui = g.activatable(host, untap);
  if (host.tapped && ui) g.activate(host, untap, ui);
  if (host.tapped || host.zone !== 'battlefield') { g.note('    combo: the untap did not work — stopping'); return false; }
  const kit = loopKit(g, plan, 'host', host);
  kit.counters = kit.counters || { obj: host, rec: ctr, role: 'counters' };
  kit.untap = untap;
  const done = finishLoop(g, kit);
  g._loopTurn = g.turnKey; g._loopKit = kit;
  g.comboValue = done;
  return true;
}

/** The Alarm loop with no kill: ready when its finishers make the attack lethal. */
function alarmWideState(g, plan) {
  const s = alarmState(g, Object.assign({}, plan, { kills: plan.tokens, pieces: Object.assign({}, plan.pieces, { kill: plan.pieces.tokens }) }));
  const missing = s.missing.filter(m => m.role !== 'kill');
  // the token maker and a mana creature (the kill's slot is not needed)
  const tu = s.pair ? s.pair.tok : null;
  let tok = tu;
  if (!tok) {
    const gyNames = new Set(g.you.graveyard.map(o => o.def.name));
    for (const m of plan.tokens) {
      if ((m.from === plan.host || gyNames.has(m.from.name)) && s.hostReady) { tok = { obj: s.host, m }; break; }
      const o = g.bf.find(x => x.def.name === m.from.name && x !== s.host && !x.tapped && g.canTapForCost(x));
      if (o) { tok = { obj: o, m }; break; }
    }
  }
  const dork = g.bf.find(o => g.isCreature(o) && (!tok || o !== tok.obj) && !o.tapped && g.canTapForCost(o) && (g.manaRecs ? g.manaRecs(o) : o.def.manaAbilities).some(r => r.a && r.a.cost && r.a.cost.tap));
  const manaOk = !plan.tokMana || !!dork;
  const castOk = !!s.alarmOn || (!!s.alarmHand && g.available() >= s.alarmHand.def.mv + plan.tokMana && !!g.castable(s.alarmHand, 'hand'));
  let lethal = false;
  if (!missing.length && tok && manaOk && castOk && g.phase === 'main1') {
    const kit = loopKit(g, plan, 'alarm', s.host);
    kit.tokens = kit.tokens || { obj: tok.obj, rec: { a: tok.m.rec.a, from: tok.m.from.name }, role: 'tokens' };
    lethal = wideLethal(g, kit, true);
  }
  return { ready: !missing.length && !!tok && manaOk && castOk && lethal, missing, host: s.host, hostReady: s.hostReady, tribeCount: 0, enough: manaOk, tok, dork, alarmOn: s.alarmOn, alarmHand: s.alarmHand, kind: 'alarmwide' };
}
function goOffAlarmWide(g, plan) {
  let st = alarmWideState(g, plan);
  if (!st.ready) return false;
  g.note(`combo: ${plan.line}`);
  if (!st.alarmOn) {
    const info = g.castable(st.alarmHand, 'hand');
    if (!info) { g.note('    combo: the Alarm cannot be cast — not going off'); return false; }
    g.cast(st.alarmHand, info);
    if (g.table && g.table.settle) g.table.settle();
    g.flush();
    if (!g.bf.some(o => plan.alarm.some(d => d.name === o.def.name))) { g.note('    combo: the Alarm did not resolve — stopping'); return false; }
  }
  const tok = st.tok;
  const recs = tok.obj === st.host ? g.grantedAbilities(tok.obj).concat(tok.obj.def.activated) : tok.obj.def.activated;
  const tr = recs.find(r => r.from === tok.m.from.name || (r.a && r.a.text === tok.m.rec.a.text));
  const ti = tr && g.activatable(tok.obj, tr);
  if (!ti) { g.note('    combo: the token ability cannot be activated'); return false; }
  const n0 = g.bf.length;
  g.activate(tok.obj, tr, ti);
  if (g.table && g.table.settle) g.table.settle();
  g.flush();
  if (g.bf.length <= n0) { g.note('    combo: no token came — stopping'); return false; }
  if (tok.obj.tapped) { g.note('    combo: the Alarm did not untap the token maker — stopping'); return false; }
  const kit = loopKit(g, plan, 'alarm', st.host);
  kit.tokens = kit.tokens || { obj: tok.obj, rec: tr, role: 'tokens' };
  const done = finishLoop(g, kit);
  g._loopTurn = g.turnKey; g._loopKit = kit;
  g.comboValue = done;
  return true;
}

function extraState(g, plan) {
  if (plan.kind === 'engine') return engineState(g, plan);
  if (plan.kind === 'alarmwide') return alarmWideState(g, plan);
  return planState(g, plan);
}
function goOffExtra(g, plan) {
  if (plan.kind === 'engine') return goOffEngine(g, plan);
  if (plan.kind === 'alarmwide') return goOffAlarmWide(g, plan);
  return goOff(g, plan);
}

module.exports = { detectCombos, playsCombo, planState, goOff, modelAbility, solve, isAlarm, detectPairs, pairState, goOffAltar,
  detectExtras, extraState, goOffExtra, loopKit, finishLoop, pumpAttackers, grantsTrample, wideLethal, counterTokenRec, blightRec, sacDrawRec };
