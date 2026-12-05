'use strict';
// engine2/live — the live-play driver: three AI seats played by the engine against one human seat
// played at a table. See docs/29-playtest-live-driver.md.
//
// The engine stays synchronous and unchanged. A live game is the ordinary `Table.play()` loop with:
//   • a LiveTable (a Table subclass) that publishes casts, attacks and blocks, and asks the human
//     where the table would ask a player (taxes, "discard or lose life");
//   • the human's seat swapped to a HumanGame (human.js), whose turn waits for the human;
//   • a Stream (stream.js) that turns every state change into an operation.
//
// The driver talks to the outside through a *port* with blocking calls — `emit(op)`, `ask(prompt)`,
// `next(ctx)`, `poll()`, `lookup(name)`. `playDirect` gives it a port over a synchronous adapter
// (tests, scripts); `runLive` (worker.js) runs the same driver in a worker thread whose port
// blocks on Atomics.wait while the main thread does asynchronous I/O and pacing.

const { Table } = require('../sim/table');
const { loadDeck, planLinks, mulberry32 } = require('../sim/run');
const { makePilot } = require('../sim/pilot');
const { Stream, keyOf } = require('./stream');
const { HumanGame, makeHumanPilot, defResolver, nameMatches } = require('./human');

const ZONES = ['battlefield', 'graveyard', 'exile', 'command', 'hand', 'library'];
const TURN_ONLY = new Set(['play_land', 'attack', 'pass']);

class LiveTable extends Table {
  constructor(seats, opts, D) { super(seats, opts); this.D = D; }
  /** A spell on the stack: show it (with its targets) before anyone gets priority. */
  push(item) {
    super.push(item);
    const S = this.D.S;
    if (S.live && item.kind === 'spell' && !item.live) { S.castItems.push(item); S.sync(); S.flush(); }
  }
  declareBlocks(ag, assignments) {
    const D = this.D;
    if (!D.S.live) return super.declareBlocks(ag, assignments);
    D.attackOp(ag, assignments);
    const out = super.declareBlocks(ag, assignments);
    D.blocksOp(ag, assignments, out);
    return out;
  }
  eliminate(g, reason) {
    super.eliminate(g, reason);
    // The human is out: the playtest is over (the AI seats do not play on without them).
    if (g.isHuman && g.eliminated && !this.over) { this.over = true; this.reason = 'you are out (' + reason + ')'; for (const x of this.games) x.over = true; }
  }
  payTax(viewer, opp, n, info) {
    if (opp && opp.game && opp.game.isHuman && this.D.S.live) return this.D.askPay(viewer, opp, n, info || {});
    return super.payTax(viewer, opp, n, info);
  }
  discardInstead(viewer, opp, cards, life) {
    if (opp && opp.game && opp.game.isHuman && this.D.S.live) return this.D.askDiscardOrLife(viewer, opp, cards, life);
    return super.discardInstead(viewer, opp, cards, life);
  }
}

/**
 * Play one live game to the end. Blocking; returns the result.
 *
 * @param {object} config
 *   human       the human's deck snapshot ({ name, commander, cards: [{ name, qty, row, ir, commander? }] })
 *   opponents   three deck snapshots for the AI seats (see `pickOpponents`)
 *   humanSeat   0–3, where the human sits in turn order (default 0: the human goes first)
 *   seed        rng seed (shuffles and AI choices)
 *   maxTurns    rounds before the game is called a draw (default 40)
 *   respond     'spells' (ask the human about every AI spell, default) | 'targeting' (only spells aimed at the human's things)
 *               | 'able' (every priority point on something an AI did: its spells, its activated and triggered abilities
 *               on the stack, its declare-attackers step; the adapter answers at once, unseen, when the human could
 *               not respond) | 'never'
 *   params      optional per-opponent pilot settings (as learned by sim-tune), index-aligned with `opponents`
 *   skill       AI pilot skill ('expert' default)
 *   onTable     optional (table, driver) => void, called once the table exists (tests)
 * @param {object} port  blocking: emit(op), ask(prompt) → answer, next(ctx) → event, poll() → event[], lookup(name) → entry|null
 */
function playLive(config, port) {
  const c = Object.assign({ humanSeat: 0, seed: 1, maxTurns: 40, respond: 'spells' }, config);
  if (!c.human || !c.opponents || c.opponents.length < 1) throw new Error('playLive: need a human deck and at least one opponent');
  const n = c.opponents.length + 1, hs = Math.max(0, Math.min(n - 1, c.humanSeat | 0));
  const D = makeDriver(c, port, hs);
  const humanDeck = loadDeck(c.human);
  D.defFor = defResolver(humanDeck, name => (port.lookup ? port.lookup(name) : null));
  const seats = [];
  let oi = 0;
  for (let i = 0; i < n; i++) {
    if (i === hs) { seats.push({ deck: humanDeck, name: c.human.commander || c.human.name || 'You', pilot: D.pilot }); continue; }
    const fx = c.opponents[oi], plan = planLinks(fx);
    seats.push({ deck: loadDeck(fx), name: fx.commander || fx.name, pilot: makePilot({ interaction: 'fire', planLinks: plan.links, combos: plan.combos, skill: c.skill, params: (c.params && c.params[oi]) || null }) });
    oi++;
  }
  const T = new LiveTable(seats, { rng: mulberry32(c.seed), maxTurns: c.maxTurns, trace: true }, D);
  D.T = T; D.S = new Stream(T, port, { human: hs });
  const H = D.H = HumanGame.adopt(T.games[hs], D);
  // The engine's narration: every line is a checkpoint for the stream.
  const log = T.log;
  log.push = function (e) { const r = Array.prototype.push.call(this, e); D.S.onNote(e); return r; };
  // Start publishing once every seat has drawn its opening hand.
  const last = T.games[T.games.length - 1];
  const setup = Object.getPrototypeOf(last).setup;
  last.setup = function () { setup.call(this); delete this.setup; D.start(); };
  if (c.onTable) c.onTable(T, D);
  T.play();
  const S = D.S;
  S.deferTaps = false; S.sync();
  const w = T.winner;
  S.push({ type: 'game_over', seat: null, winner: w ? w.seat : null, reason: T.reason || '',
    text: w ? (w === H ? `You win (${T.reason})` : `${S.who(w.seat)} wins (${T.reason})`) : `Game over: ${T.reason || 'no winner'}` });
  S.flush();
  return { winner: w ? w.seat : null, winnerName: w ? w.name : null, humanSeat: hs, humanWon: w === H, reason: T.reason || null, rounds: T.round,
    seats: T.games.map(g => g.name), ops: S.ops, prompts: D.promptCount, unexpected: D.unexpected };
}

function makeDriver(c, port, hs) {
  const D = {
    opts: c, port, human: hs, queue: [], promptN: 0, promptCount: {}, unexpected: {}, T: null, S: null, H: null,
    start() {
      const S = D.S, T = D.T;
      S.absorb(); S.live = true;
      S.push({ type: 'game_start', seat: null, text: `Playtest: ${T.games.map(g => (g.isHuman ? 'you (' + g.name + ')' : g.name)).join(', ')}`,
        seats: T.games.map(g => ({ seat: g.seat, name: g.name, human: !!g.isHuman, life: g.you.life, hand: g.you.hand.length, library: g.you.library.length,
          commander: g.you.command.map(o => ({ key: keyOf(o), name: o.def.name })) })) });
      for (const g of T.games) if (!g.isHuman) S.push({ type: 'say', seat: g.seat, raw: 'keeps', text: `${S.who(g.seat)} keeps ${g.you.hand.length} cards${g.stats.mulligans ? ' (' + g.stats.mulligans + ' mulligan' + (g.stats.mulligans === 1 ? '' : 's') + ')' : ''}`, weight: 0 });
      S.flush();
    },
    pilot: null,
    /** The human did this at the table: apply it to the mirror and publish nothing for the human's own seat. */
    humanDid(fn) {
      const S = D.S;
      S.sync();
      S.hold = (S.hold || 0) + 1;
      try { fn(); } finally { S.hold--; }
      S.absorbSeat(D.human);
    },
    // ── inward events ────────────────────────────────────────────────────────
    /** The next thing the human does (queued events first). */
    next(ctx) {
      if (!D.queue.length && port.poll) for (const e of port.poll() || []) D.queue.push(e);
      if (D.queue.length) return D.queue.shift();
      D.S.sync(); D.S.flush();
      return port.next ? port.next(ctx) : { type: ctx.kind === 'turn' ? 'pass' : 'done' };
    },
    humanTurn(g) {
      const T = D.T;
      for (let guard = 0; guard < 2000 && !g.over && !T.over; guard++) {
        const ev = D.next({ kind: 'turn', seat: D.human, round: T.round, phase: g.phase });
        if (!ev || ev.type === 'pass') break;
        if (ev.type === 'concede') { D.concede(); break; }
        D.apply(g, ev, 'turn');
      }
    },
    apply(g, ev, mode) {
      const S = D.S;
      if (mode !== 'turn' && TURN_ONLY.has(ev.type)) { S.push({ type: 'say', seat: null, raw: 'ignored', text: `(ignored "${ev.type}": it is not your turn)`, weight: 0 }); return; }
      switch (ev.type) {
        case 'board': D.humanDid(() => g.reconcile(ev)); g.flush(); break;
        case 'play_land':
          D.humanDid(() => {
            const o = g.materialize(ev.card || {}, ['hand', 'library', 'graveyard', 'exile', 'command']);
            if (o.zone === 'battlefield') return;
            g.you.landsPlayed++;
            g.note(`play ${o.def.name}`);
            g.move(o, 'battlefield');
          });
          g.flush();
          break;
        case 'cast': g.liveCast(ev); break;
        case 'activate': { const nm = (ev.card && ev.card.name) || 'a permanent'; g.note(`activate ${nm}${ev.text ? ': ' + ev.text : ''}`); S.sync(); break; }
        case 'attack': g.liveAttack(ev); break;
        case 'ai_card': D.aiCard(ev); break;
        case 'set_life': D.setLife(ev); break;
        case 'concede': D.concede(); break;
        case 'done': case 'pass': break;
        default: S.push({ type: 'say', seat: null, raw: 'ignored', text: `(ignored unknown event "${ev.type}")`, weight: 0 });
      }
    },
    /** Apply events the table sent unasked (at a moment the stack is consistent); return the first queued cast, if any. */
    drain(g) {
      if (port.poll) for (const e of port.poll() || []) D.queue.push(e);
      while (D.queue.length) {
        const ev = D.queue[0];
        if (ev.type === 'cast') { D.queue.shift(); return ev; }
        if (TURN_ONLY.has(ev.type) && D.T.active === g) return null;      // the human's own turn loop takes it
        D.queue.shift();
        D.apply(g, ev, 'respond');
      }
      return null;
    },
    /** The human has priority (table.js `run`). Usually a pass; an AI spell may be put to them. */
    humanPriority(g, v) {
      const queued = D.drain(g);
      if (queued) return D.castAction(g, queued);
      const top = v.top;
      if (c.respond === 'never') return null;
      const S = D.S;
      const targetsOf = item => {
        const out = [];
        if (item && item.ctx && item.ctx.picked) for (const xs of item.ctx.picked.values()) for (const x of xs) { const o = x.kind ? x.obj : x; if (o && o.def && !out.includes(o)) out.push(o); }
        return out;
      };
      const aimed = targets => targets.length ? ' targeting ' + targets.map(o => (o.home === g ? 'your ' : o.home && o.home !== (top && top.g) ? S.whose(o.home.seat) + ' ' : '') + o.def.name).join(', ') : '';
      let prompt = null, about = null;
      if (c.respond === 'able') {
        // Every point a player at a real table would get priority on something an AI player did: its spell, its
        // activated or triggered ability on the stack, and its declare-attackers step. The adapter decides from the
        // person's board whether they could respond at all (and passes for them, unseen, when they could not).
        const combat = v.active && v.active !== g && !v.active.isHuman ? v.active.combat : null;
        if (top && top.g !== g && !top.liveAsked) {
          top.liveAsked = true;
          const targets = targetsOf(top);
          const src = top.kind === 'spell' ? top.obj : (top.src && top.src.def ? top.src : null);
          const item = top.kind === 'spell' ? 'spell' : top.trigger ? 'trigger' : 'ability';
          const name = src ? src.def.name : String(top.label || 'an ability');
          const what = item === 'spell' ? `casts ${name}` : item === 'trigger' ? `: ${name} triggers` : `activates ${name}`;
          about = src;
          prompt = { kind: 'respond', item, source: top.g.seat, card: src ? D.cardInfo(src) : null, targets: targets.map(D.cardInfo),
            text: `${S.who(top.g.seat)}${item === 'trigger' ? '' : ' '}${what}${aimed(targets)}.` };
        } else if (!top && v.step === 'attackers' && combat && combat.attackers.length && !combat.liveAsked) {
          combat.liveAsked = true;
          // (the engine picks whom each attacker goes at only after this step: the attack op that shows it comes next)
          const ag = v.active;
          const atk = combat.attackers.filter(o => o.zone === 'battlefield');
          if (!atk.length) return null;
          prompt = { kind: 'respond', item: 'combat', source: ag.seat, card: null, attackers: atk.map(o => Object.assign(D.cardInfo(o), { from: ag.seat })), targets: [],
            text: `${S.who(ag.seat)} goes to combat with ${atk.map(o => o.def.name).join(', ')}. Before blockers:` };
        }
        if (!prompt) return null;
      } else {
        if (!top || top.kind !== 'spell' || top.g === g || top.liveAsked) return null;
        top.liveAsked = true;
        const targets = targetsOf(top);
        if (c.respond === 'targeting' && !targets.some(o => o.home === g)) return null;
        about = top.obj;
        prompt = { kind: 'respond', item: 'spell', source: top.g.seat, card: D.cardInfo(top.obj), targets: targets.map(D.cardInfo),
          text: `${S.who(top.g.seat)} casts ${top.obj.def.name}${aimed(targets)}. Respond, or let it resolve?` };
      }
      const ans = D.ask(prompt);
      if (!ans || !ans.respond) return null;
      if (ans.cast) return D.castAction(g, ans.cast);
      for (let guard = 0; guard < 200 && !D.T.over; guard++) {
        const ev = D.next({ kind: 'respond', seat: D.human, round: D.T.round, to: about ? D.cardInfo(about) : null });
        if (!ev || ev.type === 'done' || ev.type === 'pass') return null;
        if (ev.type === 'cast') return D.castAction(g, ev);
        D.apply(g, ev, 'respond');
      }
      return null;
    },
    castAction(g, ev) {
      let obj = null;
      D.humanDid(() => { obj = g.materialize(ev.card || {}, [ev.from || 'hand', 'hand', 'command', 'graveyard', 'exile', 'library']); });
      if (!obj || obj.zone === 'battlefield' || obj.zone === 'stack') return null;
      return { obj, info: { live: ev }, target: null };
    },
    echoCast(g, obj, from, targets) {
      const S = D.S, ref = { key: keyOf(obj), name: obj.def.name };
      if (obj.extId) ref.ext = obj.extId;
      S.push({ type: 'cast', echo: true, seat: g.seat, card: ref, cards: [ref], from, to: 'stack', fromSeat: g.seat, toSeat: g.seat,
        targets: targets.map(t => { const o = t.kind ? t.obj : t; return { key: keyOf(o), name: o.def.name }; }),
        text: `You cast ${obj.def.name}${targets.length ? ' targeting ' + targets.map(t => { const o = t.kind ? t.obj : t; return (o.home && o.home !== g ? S.whose(o.home.seat) + ' ' : '') + o.def.name; }).join(', ') : ''}` });
      S.flush();
    },
    /** The human moved, tapped or put counters on an AI seat's card. The table is the truth: the engine follows. */
    aiCard(ev) {
      const S = D.S, o = D.findAny(ev.key || (ev.card && ev.card.key));
      if (!o || o.kind || (o.home && o.home.isHuman && !o.stolen)) return;
      const g = D.T.games.find(x => ZONES.some(z => x.you[z].includes(o))) || o.home;
      if (!g || g.eliminated) return;
      S.sync();
      S.echo = new Set([keyOf(o)]);
      if (ev.to && ev.to !== o.zone && ZONES.concat(['gone']).includes(ev.to)) {
        if (ev.quiet || ev.to === 'gone') { g._remove(o); if (o.zone === 'battlefield') { o.tapped = false; o.counters = null; o.attachedTo = null; } o.zone = ev.to === 'gone' ? 'gone' : ev.to; if (ev.to !== 'gone') g.you[ev.to].push(o); g.dirty(); }
        else g.move(o, ev.to);
      }
      if (o.zone === 'battlefield') {
        if (ev.tapped != null) o.tapped = !!ev.tapped;
        if (ev.counters) { const cs = {}; for (const k in ev.counters) if (ev.counters[k]) cs[k] = +ev.counters[k]; o.counters = Object.keys(cs).length ? cs : null; }
        g.dirty();
      }
      S.sync(); S.echo = null;
      D.T.run();
      D.T.settle();
    },
    setLife(ev) {
      const S = D.S, g = D.T.games[ev.seat];
      if (!g || g.eliminated || ev.life == null) return;
      if (g.isHuman) D.humanDid(() => { g.you.life = +ev.life; });
      else { S.sync(); S.echo = new Set(['life:' + g.seat]); g.you.life = +ev.life; S.sync(); S.echo = null; }
      D.T.settle(); S.sync();
    },
    concede() { D.T.eliminate(D.H, 'conceded'); },
    // ── questions ────────────────────────────────────────────────────────────
    ask(prompt) {
      const S = D.S;
      S.deferTaps = false; S.sync(); S.flush();
      prompt.id = ++D.promptN; prompt.seat = D.human;
      D.promptCount[prompt.kind] = (D.promptCount[prompt.kind] || 0) + 1;
      return port.ask(prompt);
    },
    askBlocks(g, attackers, info) {
      const ag = info.attacker, out = new Map(), T = D.T;
      const cands = g.bf.filter(o => g.isCreature(o) && !o.tapped);
      if (!cands.length || !attackers.length) return out;
      const S = D.S;
      const atk = attackers.map(a => Object.assign(D.cardInfo(a), { from: ag.seat }));
      const ans = D.ask({ kind: 'blocks', source: ag.seat, attackers: atk, blockers: cands.map(D.cardInfo),
        text: `${S.who(ag.seat)} attacks you with ${atk.map(a => `${a.name} ${a.power}/${a.toughness}${a.keywords.length ? ' (' + a.keywords.join(', ') + ')' : ''}`).join('; ')}. Declare blockers.` });
      const used = new Set();
      for (const b of (ans && ans.blocks) || []) {
        const a = attackers.find(x => keyOf(x) === b.attacker || (b.attacker && typeof b.attacker === 'object' && keyOf(x) === b.attacker.key) || nameMatches(x, b.attacker));
        if (!a) continue;
        const bl = [];
        for (const r of [].concat(b.blockers || [])) {
          const rr = typeof r === 'string' ? r : (r.key || r.id || r.name);
          const o = cands.find(x => !used.has(x) && (keyOf(x) === rr || x.extId === String(rr) || nameMatches(x, rr)) && T.canBlock(g, x, ag, a));
          if (o) { used.add(o); bl.push(o); }
        }
        if (bl.length) out.set(a, (out.get(a) || []).concat(bl));
      }
      return out;
    },
    askPay(viewer, opp, n, info) {
      const S = D.S;
      const ans = D.ask({ kind: 'pay', amount: n, reason: info.kind || 'tax', source: viewer.seat,
        text: `${S.who(viewer.seat)}: pay {${n}}${info.kind === 'counter' ? ' or your spell is countered' : info.kind === 'cast' ? ' more for your spell' : info.kind === 'draw' ? ' or ' + S.who(viewer.seat) + ' draws a card' : ''}?` });
      const yes = !!(ans && ans.pay);
      viewer.note(`    you ${yes ? 'pay' : 'do not pay'} {${n}}`);
      return yes;
    },
    askDiscardOrLife(viewer, opp, cards, life) {
      const og = opp.game, S = D.S;
      if (og.you.hand.length < cards) return false;
      const ans = D.ask({ kind: 'discard_or_life', cards, life, source: viewer.seat, text: `${S.who(viewer.seat)}: discard ${cards === 1 ? 'a card' : cards + ' cards'}, or lose ${life} life?` });
      if (!ans || !ans.discard) return false;
      for (const o of og.pilot.chooseDiscard(og, cards)) og.discard(o);
      return true;
    },
    // ── combat as operations ─────────────────────────────────────────────────
    attackOp(ag, assignments) {
      const S = D.S;
      S.sync();
      const list = assignments.filter(([, p]) => p && !p.dead).map(([a, p]) => { const ch = ag.chars(a); return { card: D.ref(a), defender: p.game.seat, power: ch.power, toughness: ch.toughness, keywords: [...ch.keywords].filter(k => KW_SHOWN.has(k)) }; });
      if (!list.length) return;
      const by = new Map();
      for (const x of list) { const k = x.defender; if (!by.has(k)) by.set(k, []); by.get(k).push(x.card.name + (x.card.token ? ' token' : '') + ` ${x.power}/${x.toughness}`); }
      // The narrated "attack with …" line says the same thing: drop it.
      for (let i = S.buf.length - 1; i >= 0; i--) if (S.buf[i].type === 'say' && S.buf[i].seat === ag.seat && /^attack with /.test(S.buf[i].raw)) { S.buf.splice(i, 1); break; }
      S.push({ type: 'attack', seat: ag.seat, attackers: list, echo: !!ag.isHuman || undefined,
        text: `${S.who(ag.seat)} ${ag.isHuman ? 'attack' : 'attacks'}: ${[...by].map(([s, ns]) => `${summ(ns)} → ${s === D.human ? 'you' : S.who(s)}`).join('; ')}` });
      S.flush();
    },
    blocksOp(ag, assignments, blocks) {
      const S = D.S;
      S.sync();
      const defenders = [...new Set(assignments.filter(([, p]) => p && !p.dead).map(([, p]) => p.game))];
      for (let i = S.buf.length - 1; i >= 0; i--) if (S.buf[i].type === 'say' && /^block /.test(S.buf[i].raw)) S.buf.splice(i, 1);
      for (const dg of defenders) {
        const bs = [...blocks].filter(([, b]) => b.dg === dg).map(([a, b]) => ({ attacker: D.ref(a), blockers: b.blockers.map(D.ref) }));
        S.push({ type: 'blocks', seat: dg.seat, attacker: ag.seat, blocks: bs, weight: bs.length ? 3 : 1,
          text: bs.length ? `${S.who(dg.seat)} ${dg.isHuman ? 'block' : 'blocks'}: ${bs.map(b => `${b.attacker.name} ← ${b.blockers.map(x => x.name).join(' + ')}`).join('; ')}` : `${S.who(dg.seat)} ${dg.isHuman ? 'do' : 'does'} not block` });
      }
      S.flush();
    },
    // ── helpers ──────────────────────────────────────────────────────────────
    ref(o) { const r = { key: keyOf(o), name: o.def.name }; if (o.isToken) r.token = true; if (o.extId) r.ext = o.extId; return r; },
    cardInfo(o) {
      const g = o.home || D.H, r = D.ref(o);
      if (o.zone === 'battlefield' && g.isCreature && g.isCreature(o)) { const ch = g.chars(o); r.power = ch.power; r.toughness = ch.toughness; r.keywords = [...ch.keywords].filter(k => KW_SHOWN.has(k)); }
      else r.keywords = [];
      if (o.zone === 'battlefield') r.tapped = !!o.tapped;
      return r;
    },
    /** A card anywhere at the table by key (or a spell on the stack, for a counterspell's target). */
    findAny(t) {
      const key = typeof t === 'string' ? t : t && t.key;
      if (!key && t && t.id != null) return D.H.findCard({ id: t.id });
      if (!key) return null;
      for (const it of D.T.stack) if (it.obj && keyOf(it.obj) === key) return it.kind === 'spell' ? it : it.obj;
      for (const g of D.T.games) for (const z of ZONES) for (const o of g.you[z]) if (keyOf(o) === key && !(o.stolen && z === 'exile' && o.stolen.held)) return o;
      return null;
    },
    sourceSeat() { const a = D.S.lastSeat != null ? D.S.lastSeat : D.T.active ? D.T.active.seat : null; return a === D.human ? (D.T.active ? D.T.active.seat : null) : a; },
    sourceName() { const s = D.sourceSeat(); return s == null ? 'An effect' : D.S.who(s); },
  };
  D.pilot = makeHumanPilot(D);
  return D;
}

const KW_SHOWN = new Set(['flying', 'first strike', 'double strike', 'deathtouch', 'lifelink', 'trample', 'vigilance', 'menace', 'reach', 'indestructible', 'hexproof', 'haste', 'infect', 'unblockable', 'shadow', 'fear', 'intimidate']);
function summ(names) { const m = new Map(); for (const n of names) m.set(n, (m.get(n) || 0) + 1); return [...m].map(([n, k]) => (k > 1 ? `${k}× ${n}` : n)).join(', '); }

/** A port over a synchronous adapter (no worker): tests and scripts. `send(event)` queues an event the human did unasked. */
function directPort(adapter) {
  const q = [];
  const sync = (v, what) => { if (v && typeof v.then === 'function') throw new Error(`adapter.${what} returned a promise: asynchronous adapters need runLive (worker.js)`); return v; };
  return {
    emit: op => sync(adapter.emit(op), 'emit'),
    ask: p => sync(adapter.ask ? adapter.ask(p) : null, 'ask'),
    next: ctx => (q.length ? q.shift() : sync(adapter.next ? adapter.next(ctx) : null, 'next')),
    poll: () => { const out = q.splice(0); if (adapter.poll) out.push(...(sync(adapter.poll(), 'poll') || [])); return out; },
    lookup: name => sync(adapter.lookup ? adapter.lookup(name) : null, 'lookup'),
    send: ev => { q.push(ev); },
  };
}
/** Play a live game in this thread against a synchronous adapter. */
function playDirect(config, adapter) {
  const port = directPort(adapter);
  if (adapter.attach) adapter.attach(port.send);
  return playLive(config, port);
}

module.exports = { playLive, playDirect, directPort, LiveTable };
