'use strict';
// Effect coverage (the deck check's card pass, lib/playtest/card-pass.js, behind its `coverage` option): which of a card's
// IR abilities and effects actually ran while the card was exercised. Off by default; when off, every hook is one
// boolean test.
//
// Keyed by the IR objects themselves: index(def) maps each effect object of each ability (and every sub-effect and mode
// option within) to { card, ability, path }. effects.js runList calls enter/leave around each effect of a list; the OPS
// wrapper (wrapOps) records what each op returned and whether the table changed; game.js tags continuous effects with
// their ability so a static that applied to something counts (staticHit).
//
// Per effect, the outcome of its best run:
//   ran       an op returned true, or the table changed while it ran (a special case in runList set prevDid)
//   nochange  an op returned true but nothing in the picture fp() takes changed (life, zone sizes, counters, epochs, stack,
//             queues): counted as run (scry, look at, a flag set on a spell change nothing fp sees), reported apart
//   noop      an op ran and returned false every time (no target, nothing matched, an unread filter that skipped)
//   skipped   the engine logged a gap (Game#skip) while it ran: already a blocking record of its own
//   gated     reached, never run: its condition was false, a "you may" declined, an "unless" paid, or replaced
//   (absent)  never reached
// `synthetic` marks a run caused by the card pass's stand-in event (step 5), not by the game itself.

const COV = { on: false, skipN: 0, card: null, seat: null, hits: null, stack: [], synthetic: false, natural: null, statics: null };

const INDEX = new WeakMap();     // effect object → { card, ab, path, op }
const DEFS = new WeakMap();      // def → ability list

/** Every effect list under one effect: sub-effects and each mode's list. */
function walkList(list, card, ab, path, out) {
  (list || []).forEach((e, i) => {
    if (!e || typeof e !== 'object') return;
    const p = path + 'e' + i;
    if (!INDEX.has(e)) INDEX.set(e, { card, ab, path: p, op: e.op });
    out.push({ path: p, op: e.op, text: e.text || '', cond: e.condition ? String(e.condition.text || '') : '' });
    if (Array.isArray(e.sub)) walkList(e.sub, card, ab, p + '.s', out);
    if (e.modes && Array.isArray(e.modes.options)) e.modes.options.forEach((o, j) => walkList(Array.isArray(o) ? o : [o], card, ab, p + '.m' + j + '.', out));
  });
}

/** The abilities of a def (and of its other face / prepared spell), indexed. */
function index(def) {
  if (DEFS.has(def)) return DEFS.get(def);
  const card = def.frontName || def.name;
  const out = [];
  const faces = [['f', def], ['b', def.backDef], ['p', def.prepDef]];
  for (const [fk, d] of faces) {
    if (!d || !d.abilities) continue;
    const cat = new Map();
    const put = (list, c) => { for (const rec of list || []) if (rec && rec.a) cat.set(rec.a, c); };
    put(d.triggers, 'trigger'); put(d.activated, 'activated'); put(d.loyaltyAbilities, 'loyalty'); put(d.handAbilities, 'hand');
    put(d.gyAbilities, 'graveyard'); put(d.exileAbilities, 'exile'); put(d.manaAbilities, 'mana'); put(d.replacements, 'replacement');
    put(d.statics, d.isPermanent ? 'static' : 'spell');
    d.abilities.forEach((a, idx) => {
      const ab = fk + ':a' + idx;
      const effects = [];
      walkList(a.effects, card, ab, ab + '.', effects);
      out.push({ ab, face: fk, idx, kind: cat.get(a) || (d.manaBonus && d.manaBonus.length && a.trigger && a.trigger.event === 'tapped_for_mana' ? 'mana' : 'other'), irKind: a.kind,
        event: (a.trigger && a.trigger.event) || null, trigCond: !!(a.trigger && a.trigger.condition), text: String(a.text || '').slice(0, 160), effects });
    });
  }
  DEFS.set(def, out);
  return out;
}

/** A cheap picture of the table: what an op could observably change (a string, so no two changes cancel out). */
function fp(g) {
  const T = g.table, games = T ? T.games : [g];
  let s = T ? (T.epoch || 0) + ',' + T.stack.length + ',' + ((T.nextUpkeep && T.nextUpkeep.length) || 0) : '';
  for (const h of games) {
    const y = h.you;
    s += '|' + (h.epoch || 0) + ',' + y.life + ',' + (y.poison || 0) + ',' + y.hand.length + ',' + y.graveyard.length + ',' + y.library.length + ',' + y.exile.length + ',' + h.bf.length + ',' + h.queue.length +
      ',' + ((h.endStep && h.endStep.length) || 0) + ',' + ((h.atUpkeep && h.atUpkeep.length) || 0) + ',' + ((h.afterCombat && h.afterCombat.length) || 0) + ',' + ((h.delayedCast && h.delayedCast.length) || 0) + ',' + ((y.pool && y.pool.length) || 0);
    if (y.pcounters) for (const k in y.pcounters) s += ',' + k + y.pcounters[k];
  }
  return s;
}

const rank = { gated: 1, skipped: 2, noop: 3, nochange: 4, ran: 5 };
function mark(key, res) {
  let h = COV.hits.get(key);
  if (!h) COV.hits.set(key, (h = { reached: 0, best: null, synth: false, nat: false }));
  h.reached++;
  if (!h.best || rank[res] > rank[h.best]) h.best = res;
  if (res === 'ran' || res === 'nochange') { if (COV.synthetic) h.synth = true; else h.nat = true; }
}

/** runList: an effect of a list is about to be tried. Returns a frame for leave(), or null. */
function enter(g, e, ctx) {
  // (the card under test, controlled now by another player it gave itself to — Akroan Horse — still runs its own abilities)
  if (ctx.announcing || (g !== COV.seat && !(ctx.src && ctx.src.stolen && ctx.src.stolen.from === COV.seat))) return null;
  const meta = INDEX.get(e);
  const top = COV.stack[COV.stack.length - 1];
  const fr = { key: meta && meta.card === COV.card ? meta.path : null, s0: COV.skipN, calls: 0, truthy: false, changed: false, pd0: ctx.prevDid, f0: fp(g), g };
  if (!fr.key && !meta && top) fr.inherit = top;              // a copy of an effect made in runList: its op credits the original
  COV.stack.push(fr);
  return fr;
}
function leave(fr, ctx) {
  COV.stack.pop();
  if (!fr.key) return;
  let res;
  if (COV.skipN !== fr.s0) res = 'skipped';
  else if (fr.calls) res = fr.truthy ? (fr.changed ? 'ran' : 'nochange') : (fr.changed ? 'ran' : 'noop');
  else if (ctx.prevDid === true && (fr.pd0 !== true || fp(fr.g) !== fr.f0)) res = 'ran';
  else res = 'gated';
  mark(fr.key, res);
}

/** Game#cast: an additional cost of the card under test (its kicker line's effect `e`) was paid as it was cast. */
function paid(e, g) {
  const meta = INDEX.get(e);
  if (!COV.on || g !== COV.seat || !meta || meta.card !== COV.card) return;
  mark(meta.path, 'ran');
}
/**
 * An effect with no op of its own in the table was really done (the size half of "becomes an X/X creature", applied with
 * the type half as one effect): credit the frame that is running it, as wrapOps does for an op that changed the table.
 */
function credit() {
  if (!COV.on) return;
  let fr = COV.stack[COV.stack.length - 1];
  while (fr && !fr.key && fr.inherit) fr = fr.inherit;
  if (fr && fr.key) { fr.calls++; fr.truthy = true; fr.changed = true; }
}
/** runList made a copy of effect `orig` to run in its place (an "instead" clause given the replaced effect's target): the copy is that effect. */
function alias(copy, orig) { const meta = INDEX.get(orig); if (meta && !INDEX.has(copy)) INDEX.set(copy, meta); }
/** Wrap every op once: when coverage is on, credit the frame that called it. */
function wrapOps(OPS) {
  for (const k of Object.keys(OPS)) {
    const f = OPS[k];
    if (typeof f !== 'function' || f.covWrapped) continue;
    const w = function (g, e, ctx) {
      if (!COV.on || (ctx && ctx.announcing)) return f.apply(this, arguments);
      let fr = COV.stack[COV.stack.length - 1];
      while (fr && !fr.key && fr.inherit) fr = fr.inherit;
      if (!fr || !fr.key) return f.apply(this, arguments);
      const f0 = fp(fr.g);
      const r = f.apply(this, arguments);
      fr.calls++; if (r) fr.truthy = true; if (fp(fr.g) !== f0) fr.changed = true;
      return r;
    };
    w.covWrapped = true;
    OPS[k] = w;
  }
}

/** game.js continuous effects: a static of the card applied to something. */
function staticHit(src, rec, g) {
  if (!src || !rec || g !== COV.seat || (src.def.frontName || src.def.name) !== COV.card) return;
  const ab = (src.def === COV.def || !COV.def ? 'f' : src.def === (COV.def && COV.def.backDef) ? 'b' : 'p') + ':a' + rec.idx;
  COV.statics.add(ab);
}
function staticListed(src, rec, g) {
  if (!src || !rec || g !== COV.seat || (src.def.frontName || src.def.name) !== COV.card) return;
  const ab = (src.def === COV.def || !COV.def ? 'f' : src.def === (COV.def && COV.def.backDef) ? 'b' : 'p') + ':a' + rec.idx;
  COV.listed.add(ab);
}

/** Start recording for one card on one seat. */
function begin(def, seat) {
  index(def);
  Object.assign(COV, { on: true, card: def.frontName || def.name, def, seat, stack: [], synthetic: false });
  if (!COV.hits || COV.keep !== COV.card) { COV.hits = new Map(); COV.statics = new Set(); COV.listed = new Set(); COV.notes = { attempts: new Map() }; COV.keep = COV.card; }
}
function end() { COV.on = false; COV.stack = []; COV.seat = null; }
/** Forget what was recorded (the next begin starts a fresh card). */
function reset() { COV.hits = null; COV.keep = null; COV.statics = null; COV.listed = null; }

/**
 * Parts that have nothing to do in a game the engine plays, so never count as missing: "It can't be regenerated" (the
 * destroy before it already settled it: the kernel's regeneration shields are not removed by it, and a destroyed creature
 * is gone either way).
 */
const NOTHING_TO_DO = e => (e.op === 'restriction' && require('./read/restriction').of(e).form === 'no_regen')
  // read where the cost is worked out (Game#spellCost, activation costs), not by the op as the spell resolves
  || e.op === 'cost_reduction'
  // information only: the card shown is what the search or the effect around it moved
  || e.op === 'reveal' || e.op === 'look_at';
const ACTIVE = new Set(['spell', 'trigger', 'activated', 'loyalty', 'hand', 'graveyard']);
const lastMode = p => { const m = /^.*\.(m\d+)\./.exec(p); return m ? m[1] : null; };

/**
 * What ran of one card: { abilities: [{ ab, kind, event, status, why, synthOnly, missing: [{ path, op, text, why }] }], missing: n, ok }.
 * `rec` = the card pass's record for the card: { hits, statics, listed, attempts }.
 */
function summarize(def, rec) {
  const abs = index(def), hits = rec.hits || new Map();
  const out = [];
  let missing = 0;
  for (const A of abs) {
    const r = { ab: A.ab, kind: A.kind, event: A.event, text: A.text, status: 'ran', why: null, synthOnly: false, missing: [] };
    out.push(r);
    const hs = A.effects.map(e => hits.get(e.path));
    const reached = hs.some(Boolean);
    if (A.kind === 'static' || A.kind === 'replacement' || A.kind === 'mana' || A.kind === 'other') {
      if ((rec.statics && rec.statics.has(A.ab)) || hs.some(h => h && (h.best === 'ran' || h.best === 'nochange'))) continue;
      if (A.kind === 'static' && rec.listed && rec.listed.has(A.ab)) { r.status = 'missing'; r.why = 'static never applied to anything'; missing++; continue; }
      r.status = 'unmeasured'; continue;
    }
    if (!A.effects.length) { r.status = 'empty'; continue; }
    if (!reached) {
      r.status = 'missing'; missing++;
      if (A.kind === 'trigger') r.why = A.trigCond ? 'trigger condition never true' : 'trigger never fired';
      else if (A.kind === 'spell') r.why = 'spell never resolved';
      else if (A.kind === 'loyalty') r.why = 'loyalty ability never resolved';
      else { const t = rec.attempts && rec.attempts.get(A.kind + ':' + A.idx); r.why = t === false ? 'ability never activatable' : t ? 'ability activated, never resolved' : 'ability never tried'; }
      continue;
    }
    const ranHits = hs.filter(h => h && (h.best === 'ran' || h.best === 'nochange'));
    if (A.kind === 'trigger' && ranHits.length && ranHits.every(h => h.synth && !h.nat)) r.synthOnly = true;
    const byPath = new Map(A.effects.map((e, i) => [e.path, { e, h: hs[i] }]));
    r.unobservable = hs.filter(h => h && h.best === 'nochange').length;
    for (const { e, h } of byPath.values()) {
      if ((h && (h.best === 'ran' || h.best === 'nochange')) || NOTHING_TO_DO(e)) continue;
      let why;
      if (h) why = h.best === 'skipped' ? 'the engine logged a gap here' : h.best === 'gated' ? (e.cond ? 'condition never true' : 'declined, paid or replaced') : h.best === 'noop' ? 'op ran with no effect' : 'op ran with no observable change';
      else {
        // the nearest reached ancestor says why it was never reached
        let p = e.path, anc = null;
        for (let q = p.replace(/\.(s|m\d+\.)e\d+$/, ''); q !== p && byPath.has(q); p = q, q = q.replace(/\.(s|m\d+\.)e\d+$/, '')) { anc = byPath.get(q); if (anc.h) break; }
        const mode = lastMode(e.path);
        if (mode && anc && anc.h && anc.e.op === 'modal') why = 'mode never chosen';
        else if (anc && anc.h && anc.h.best === 'gated') why = anc.e.cond ? 'condition never true' : 'declined, paid or replaced';
        else if (anc && anc.h && anc.h.best !== 'ran' && anc.h.best !== 'nochange') why = 'op ran with no effect';
        else why = 'never reached';
      }
      r.missing.push({ path: e.path, op: e.op, text: (e.text || e.cond || '').slice(0, 120), why });
    }
    if (r.missing.length) { r.status = 'partial'; missing += r.missing.length; }
  }
  return { abilities: out, missing, ok: missing === 0 };
}

/**
 * Engine-wide gaps the whole-catalogue coverage run found (night2/coverage/REPORT.md). A trigger on one of these events only
 * ran on the card pass's stand-in event: the engine itself never sends it, so in a game it never fires.
 * (EV1: dealt_damage / deals_damage are real events: Game#dispatchDamage.)
 */
const NEVER_EMITTED = new Set(['gains_ability_word_bonus']);   // P31f: shuffles (Game#shuffle) and turn_ends ("at end of combat": end_combat) are sent now
/**
 * Keywords listed as handled (cards.js KEYWORDS_MODELLED / KEYWORDS_MOOT) that nothing in engine2 implements and that the
 * card data does not carry as an ability of their own: a card with one does not do what the keyword says.
 */
// (exalted is modelled and flanking / provoke are flagged by Game#audit since F1 part 2; KM1 moved every keyword listed
// here out of KEYWORDS_MOOT, so Game#audit records "keyword: <name>" for them: nothing is left for coverage to add)
const KEYWORDS_UNIMPLEMENTED = new Set([]);

/**
 * The coverage records of one card for the deck check: Map-ready reasons, each starting "not seen working: ".
 * `sum` from summarize (plus `extra`, the further scenarios' new skips, which are engine records as they are).
 */
function records(def, sum) {
  const out = [];
  if (!sum || sum.error) return out;
  for (const a of sum.abilities) {
    if (a.status === 'missing') out.push('not seen working: ' + a.text + ' (' + a.why + ')');
    else if (a.status === 'partial') for (const m of a.missing) out.push('not seen working: ' + (m.text || a.text) + ' (' + m.why + ')');
    if (a.synthOnly && NEVER_EMITTED.has(a.event)) out.push('not seen working: ' + a.text + ' (the engine never sends this event: ' + a.event + ')');
  }
  for (const k of (def && def.keywords ? def.keywords.keys() : [])) if (KEYWORDS_UNIMPLEMENTED.has(k)) out.push('not seen working: ' + k + ' (keyword not implemented)');
  for (const r of sum.extra || []) out.push(r);
  return out;
}

module.exports = { credit, paid, alias, records, NEVER_EMITTED, KEYWORDS_UNIMPLEMENTED, summarize, COV, index, enter, leave, wrapOps, staticHit, staticListed, begin, end, reset, INDEX };
