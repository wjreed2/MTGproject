'use strict';
// engine2/live — a scripted human, as a synchronous adapter: for tests and for running a live
// game without a person. It keeps its cards in a HumanTable, replays every operation into the
// reference model (protocol.js `applyOp`), and on its turn plays a land, casts what it can pay
// for, now and then removes an AI permanent or changes an AI life total "by hand", attacks with
// what can attack, reports its board and passes. It answers every prompt.

const { HumanTable } = require('./human-table');
const { emptyModel, applyOp } = require('./protocol');
const { mulberry32 } = require('../sim/run');

/**
 * @param {object} snapshot  the human's deck
 * @param {object} opts { seat, seed, meddle (0–1: how often it moves AI cards / life by hand, default 0.25),
 *                        respondRate (default 0.08), onOp(op, adapter), onAsk(prompt)?, onAnswer(prompt, answer)? }
 */
function makeScriptedHuman(snapshot, opts) {
  const o = Object.assign({ seed: 1, meddle: 0.25, respondRate: 0.08 }, opts);
  const rng = mulberry32((o.seed * 7919) >>> 0);
  const table = new HumanTable(snapshot, { seat: o.seat, rng });
  const model = emptyModel();
  let send = null, plan = null;
  const A = {
    table, model, events: [], prompts: [], opCount: 0,
    attach(s) { send = s; },
    emit(op) {
      A.opCount++;
      applyOp(model, op);
      table.applyOp(op);
      if (op.type === 'game_start') table.start();
      if (o.onOp) o.onOp(op, A);
      // Things the human does without being asked, applied at the next moment they can be.
      if (send && op.type === 'turn' && op.seat !== o.seat) {
        if (rng() < 0.15) send(Object.assign({}, table.board()));
        if (rng() < o.meddle * 0.3) { const k = pickAi(c => c.zone === 'battlefield'); if (k) send({ type: 'ai_card', key: k.key, counters: { '+1/+1': 1 + Math.floor(rng() * 2) } }); }
      }
    },
    ask(p) {
      if (o.onAsk) o.onAsk(p);
      const a = A._ask(p);
      if (o.onAnswer) o.onAnswer(p, a);
      return a;
    },
    _ask(p) {
      A.prompts.push(p.kind);
      switch (p.kind) {
        case 'blocks': {
          const used = new Set(), out = [];
          const inc = p.attackers.reduce((n, a) => n + Math.max(0, a.power), 0);
          for (const a of p.attackers.slice().sort((x, y) => y.power - x.power)) {
            const b = p.blockers.find(x => !used.has(x.key) && x.toughness > a.power) || (table.life - inc <= 6 ? p.blockers.find(x => !used.has(x.key)) : null);
            if (b) { used.add(b.key); out.push({ attacker: a.key, blockers: [b.ext || b.key] }); }
          }
          return { blocks: out };
        }
        case 'sacrifice': return { choose: p.options.slice().sort((x, y) => (y.token ? 1 : 0) - (x.token ? 1 : 0)).slice(0, p.n).map(x => x.ext || x.key) };
        case 'discard': return rng() < 0.7 ? { cards: table.inZone('hand').slice().sort((x, y) => x.mv - y.mv).slice(0, p.n).map(c => ({ id: c.id, name: c.name })) } : null;
        case 'pay': if (table.untappedLands().length >= p.amount && rng() < 0.7) { table.tapLands(p.amount); return { pay: true }; } return { pay: false };
        case 'discard_or_life': return { discard: rng() < 0.5 };
        case 'respond': {
          if (rng() >= o.respondRate) return { respond: false };
          const inst = table.inZone('hand').find(c => /\bInstant\b/.test(c.typeLine) && c.mv <= table.untappedLands().length);
          if (inst) return { respond: true, cast: table.cast(inst, p.card ? [p.card.key] : []) };
          return { respond: true };
        }
        default: return null;
      }
    },
    next(ctx) {
      if (ctx.kind === 'respond') return { type: 'done' };
      if (!plan || plan.round !== ctx.round) {
        plan = { round: ctx.round, steps: ['board', 'land', 'cast', 'cast', 'cast', 'meddle', 'attack', 'cast', 'board', 'pass'] };
        table.untapAll(); table.draw(1);            // untap and draw: the human does these at the table
      }
      for (;;) {
        const step = plan.steps.shift() || 'pass';
        const ev = act(step);
        if (ev) { A.events.push(ev.type); return ev; }
      }
    },
    lookup() { return null; },
  };
  const ais = () => model.seats.filter(s => s && !s.human && !s.eliminated);
  function pickAi(filter) {
    const cands = [];
    for (const s of ais()) for (const [k, c] of s.zones.battlefield) if (filter(Object.assign({ zone: 'battlefield' }, c))) cands.push({ key: k, seat: s.seat, card: c });
    return cands.length ? cands[Math.floor(rng() * cands.length)] : null;
  }
  function act(step) {
    switch (step) {
      case 'board': return table.board();
      case 'land': { const c = table.inZone('hand').find(x => x.isLand); return c ? table.playLand(c) : null; }
      case 'cast': {
        const mana = table.untappedLands().length;
        const cmd = table.inZone('command').find(x => x.mv <= mana);
        const c = cmd || table.inZone('hand').filter(x => !x.isLand && x.mv <= mana).sort((a, b) => b.mv - a.mv)[0];
        if (!c) return null;
        let targets = null;
        if (/(destroy|exile) target (creature|nonland permanent|permanent|artifact|enchantment)/i.test(c.text || '')) { const t = pickAi(() => true); if (t) { targets = [t.key]; plan.steps.unshift({ kill: t.key }); } }
        return table.cast(c, targets);
      }
      case 'meddle': {
        if (rng() < o.meddle) { const t = pickAi(() => true); if (t) return { type: 'ai_card', key: t.key, to: rng() < 0.5 ? 'graveyard' : 'exile' }; }
        if (rng() < o.meddle * 0.4) { const s = ais()[Math.floor(rng() * ais().length)]; if (s) return { type: 'set_life', seat: s.seat, life: s.life - 3 }; }
        return null;
      }
      case 'attack': {
        const atk = table.inZone('battlefield').filter(c => table.canAttack(c));
        const live = ais();
        if (!atk.length || !live.length || rng() < 0.2) return null;
        const target = live[Math.floor(rng() * live.length)].seat;
        return table.attack(atk.map(c => ({ card: table.ref(c), seat: target })));
      }
      case 'pass': return { type: 'pass' };
      default:
        if (step && step.kill) { const at = model.where.get(step.kill); return at && at.zone === 'battlefield' ? { type: 'ai_card', key: step.kill, to: 'graveyard' } : null; }
        return null;
    }
  }
  return A;
}

module.exports = { makeScriptedHuman };
