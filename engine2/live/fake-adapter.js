'use strict';
// engine2/live — scripted people, as synchronous adapters: for tests and for running a live game
// without a person. Both replay every operation into the reference model (protocol.js `applyOp`)
// and answer only from what a person at that seat could see: the public ops, their private ops
// (`hand`, `drawn`), and the prompts themselves.
//
//   makeRandomHuman      a "legal random" person: every intent and answer is drawn at random from
//                        what the prompt or the legal-actions list offers (now and then something
//                        illegal, to be refused, and now and then a change made by hand).
//   makeReasonableHuman  plays lands, casts the most expensive spell it can, plays loyalty abilities,
//                        counters an opponent's spell when it can, attacks and blocks as the engine
//                        suggests, and takes the default everywhere else.

const { emptyModel, applyOp } = require('./protocol');
const { mulberry32 } = require('../sim/run');

function base(o) {
  const model = emptyModel();
  const A = {
    model, ops: [], prompts: [], events: [], hand: [], seat: o.seat, send: null, opCount: 0,
    attach(s) { A.send = s; },
    emit(op) {
      A.opCount++;
      if (o.keepOps) A.ops.push(op);
      applyOp(model, op);
      if (op.type === 'hand' && op.seat === A.seat) A.hand = op.cards.slice();
      if (op.type === 'game_start' && A.seat == null) { const h = op.seats.find(s => s.human); if (h) A.seat = h.seat; }
      if (o.onOp) o.onOp(op, A);
    },
    ask(p) {
      if (o.onAsk) o.onAsk(p, A);
      A.prompts.push(p.kind);
      const a = A.answer(p);
      if (o.onAnswer) o.onAnswer(p, a, A);
      return a;
    },
    next(ctx) {
      const ev = A.intent(ctx);
      A.events.push(ev ? ev.type : 'default');
      if (o.onNext) o.onNext(ctx, ev, A);
      return ev;
    },
  };
  return A;
}

/** A random subset of `xs` of size between min and max. */
function subset(rng, xs, min, max) {
  const pool = xs.slice(), out = [];
  const hi = Math.max(min, Math.min(max, xs.length));
  const n = min + Math.floor(rng() * (hi - min + 1));
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  return out;
}

/**
 * A legal random person.
 * @param {object} opts { seed, seat?, act (0–1: how eager to act, default 0.6), meddle (0–1: changes by hand, default 0.1),
 *                        illegal (0–1: how often it tries something illegal, default 0.05), keepOps, onOp, onAsk, onAnswer, onNext }
 */
function makeRandomHuman(opts) {
  const o = Object.assign({ seed: 1, act: 0.6, meddle: 0.1, illegal: 0.05 }, opts);
  const rng = mulberry32((o.seed * 7919 + 17) >>> 0);
  const pick = xs => xs[Math.floor(rng() * xs.length)];
  const A = base(o);
  let phaseActs = 0, lastPhase = null;
  const aiSeats = () => A.model.seats.filter(s => s && !s.human && !s.eliminated);
  const aiPermanent = () => { const ks = []; for (const s of aiSeats()) for (const k of s.zones.battlefield.keys()) ks.push(k); return ks.length ? pick(ks) : null; };
  const meddle = () => {
    const r = rng();
    if (r < 0.4) { const k = aiPermanent(); if (k) return { type: 'ai_card', key: k, counters: { '+1/+1': 1 + Math.floor(rng() * 2) } }; }
    if (r < 0.7) { const s = aiSeats(); if (s.length) { const x = pick(s); return { type: 'set_life', seat: x.seat, life: Math.max(1, x.life - 1 - Math.floor(rng() * 3)) }; } }
    if (r < 0.85) { const k = aiPermanent(); if (k) return { type: 'ai_card', key: k, tapped: rng() < 0.5 }; }
    return { type: 'settings', autoPass: rng() < 0.8 };
  };
  const illegalIntent = () => {
    const r = rng();
    if (r < 0.4 && A.hand.length) return { type: 'cast', card: { name: pick(A.hand).name } };
    if (r < 0.7 && A.hand.length) return { type: 'play_land', card: { key: pick(A.hand).key } };
    return { type: 'cast', card: { name: 'Not A Real Card' } };
  };
  const fromAction = a => {
    const ev = { type: a.type, id: a.id };
    if (a.x && rng() < 0.5) ev.x = a.x.min + Math.floor(rng() * (a.x.max - a.x.min + 1));
    if (a.kicker && rng() < 0.5) ev.kick = rng() < 0.5;
    return ev;
  };
  A.intent = ctx => {
    if (ctx.kind === 'manual') return rng() < 0.3 ? meddle() : { type: 'done' };
    if (ctx.kind !== 'turn') return rng() < 0.5 ? { type: 'pass' } : null;
    const ph = ctx.round + ':' + ctx.phase;
    if (ph !== lastPhase) { lastPhase = ph; phaseActs = 0; }
    if (++phaseActs > 14) return { type: 'pass' };
    if (rng() < o.meddle * 0.3) return meddle();
    if (rng() < o.illegal) return illegalIntent();
    const lands = ctx.legal.filter(a => a.type === 'play_land');
    if (lands.length && rng() < 0.85) return fromAction(pick(lands));
    if (ctx.canAttack && rng() < 0.15) return { type: 'attack' };
    if (ctx.legal.length && rng() < o.act) return fromAction(pick(ctx.legal));
    if (rng() < 0.02) return { type: 'pass', until: 'end_of_turn' };
    return { type: 'pass' };
  };
  A.answer = p => {
    if (rng() < 0.05) return null;                                    // no answer (withdrawn / timed out): the default
    switch (p.kind) {
      case 'priority': {
        if (rng() < 0.02) return { type: 'pass', until: 'end_of_turn' };
        if (rng() < o.illegal) return illegalIntent();
        if (p.legal.length && rng() < o.act * 0.5) return fromAction(pick(p.legal));
        return { type: 'pass' };
      }
      case 'choose': {
        if (rng() < o.illegal) return { choose: ['nonsense'] };
        return { choose: subset(rng, p.options, p.min, p.max).map(x => x.key) };
      }
      case 'yesno': return { yes: rng() < 0.5 };
      case 'x': case 'number': return { value: p.min + Math.floor(rng() * (p.max - p.min + 1)) };
      case 'modes': return { modes: subset(rng, p.options, p.min, p.max).map(x => x.index) };
      case 'mulligan': return { keep: rng() < 0.8 };
      case 'attackers': {
        if (rng() < 0.3) return { attacks: [] };
        const atts = subset(rng, p.attackers, 0, p.attackers.length);
        return { attacks: atts.map(a => ({ card: a.key, target: rng() < o.illegal ? 'player:99' : pick(p.defenders).key })) };
      }
      case 'blocks': {
        const out = [], used = new Set();
        for (const a of p.attackers) {
          if (rng() < 0.5) continue;
          const legal = (p.legal[a.key] || []).filter(k => !used.has(k));
          const pool = rng() < o.illegal ? p.blockers.map(b => b.key).filter(k => !used.has(k)) : legal;
          if (!pool.length) continue;
          const n = a.menace ? Math.min(pool.length, 2) : 1;
          const bs = subset(rng, pool, n, n);
          bs.forEach(k => used.add(k));
          out.push({ attacker: a.key, blockers: bs });
        }
        return { blocks: out };
      }
      case 'pay': return { pay: rng() < 0.5 };
      case 'discard_or_life': return { discard: rng() < 0.5 };
      case 'ninjutsu': return rng() < 0.5 && p.ninjas.length ? { ninja: pick(p.ninjas).key, returning: pick(p.unblocked).key } : { ninja: null };
      case 'manual': return p.phase === 'before' ? { mode: rng() < 0.5 ? 'manual' : 'engine' } : { fix: rng() < 0.3 };
      default: return null;
    }
  };
  return A;
}

/**
 * A reasonable person: plays its lands and its most expensive castable spell each main phase, uses
 * its planeswalkers' plus abilities, counters an opponent's spell when it can, attacks and blocks as
 * the engine suggests (the suggestion comes with the prompt, as advice any player could ask for),
 * and takes the default everywhere else.
 * @param {object} opts { seed?, seat?, counter (default true), keepOps, onOp, onAsk, onAnswer, onNext }
 */
function makeReasonableHuman(opts) {
  const o = Object.assign({ counter: true }, opts);
  const A = base(o);
  const mv = a => { const m = /\{(\d+)\}/.exec(a.cost || ''); return (m ? +m[1] : 0) + ((a.cost || '').match(/\{[WUBRGC]\}/g) || []).length; };
  let attacked = null;
  const used = new Set();
  A.intent = ctx => {
    if (ctx.kind !== 'turn') return { type: 'done' };
    const land = ctx.legal.find(a => a.type === 'play_land' && !a.back) || ctx.legal.find(a => a.type === 'play_land');
    if (land) return { type: 'play_land', id: land.id };
    const loyalty = ctx.legal.find(a => a.type === 'activate' && /^L/.test(String(a.ability)) && /^\+/.test(a.cost));
    if (loyalty) return { type: 'activate', id: loyalty.id };
    const casts = ctx.legal.filter(a => a.type === 'cast' && !a.counters).sort((x, y) => mv(y) - mv(x));
    // A creature's own tap ability (Krenko, a looter) once a turn, after spells: in the second main phase.
    const tapAb = ctx.phase === 'main2' && !casts.length && ctx.legal.find(a => a.type === 'activate' && a.speed === 'instant' && /\{T\}/.test(a.label) && !used.has(ctx.round + a.id));
    if (tapAb) { used.add(ctx.round + tapAb.id); return { type: 'activate', id: tapAb.id }; }
    if (casts.length) { const a = casts[0]; return a.x ? { type: 'cast', id: a.id, x: a.x.max } : { type: 'cast', id: a.id }; }
    if (ctx.phase === 'main1' && ctx.canAttack && attacked !== ctx.round) { attacked = ctx.round; return { type: 'attack' }; }
    return { type: 'pass' };
  };
  A.answer = p => {
    switch (p.kind) {
      case 'priority': {
        if (o.counter && p.reason === 'stack' && p.item === 'spell' && p.source !== A.seat) {
          const c = p.legal.find(a => a.counters);
          if (c) return { type: 'cast', id: c.id };
        }
        return { type: 'pass' };
      }
      case 'attackers': return { attacks: p.suggested || [] };
      case 'blocks': return { blocks: p.suggested || [] };
      default: return null;
    }
  };
  return A;
}

module.exports = { makeRandomHuman, makeReasonableHuman };
