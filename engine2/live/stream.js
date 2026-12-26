'use strict';
// engine2/live — turning engine state changes into operations.
//
// The engine is not instrumented. Instead the driver keeps the picture of the table it has
// published so far (`model`: every card's seat, zone, tapped state, counters, attachment; every
// seat's life, poison and commander damage) and, at each checkpoint, scans the engine and emits
// the difference as operations. Checkpoints: every line the engine narrates (its `note()`, caught
// on the shared log), every spell put on the stack, every prompt, every turn. So whatever path a
// card takes through the kernel — `move`, a direct zone splice, a phase-out, a control change —
// the table sees it, and the batch simulator runs exactly as before (nothing in it changed).
//
// Hidden information: hand and library are hidden zones. A card entering them, or moving between
// them, is published as a count; it is named only when it comes from or goes to a public zone.
// The engine's narration is redacted the same way (see `finishSay`). The person's own hidden cards
// are named only in *private* ops (`private: true`: `drawn`, `hand`), which a table shows to that
// person alone.

const { WEIGHT, HIDDEN } = require('./protocol');

const keyOf = o => (o.stolen && o.stolen.card ? keyOf(o.stolen.card) : (o.home ? o.home.seat : 'x') + ':' + o.id);
const SCAN_ZONES = ['command', 'battlefield', 'graveyard', 'exile', 'hand', 'library'];

const COLOUR_WORD = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };
const STATUS_WORDS = { 'chosen white': 'set to white', 'chosen blue': 'set to blue', 'chosen black': 'set to black', 'chosen red': 'set to red', 'chosen green': 'set to green', goaded: 'goaded', exerted: 'exerted', "doesn't untap": 'kept from untapping', 'no abilities': 'without its abilities', 'ring-bearer': 'the Ring-bearer', 'damage prevented': 'shielded from combat damage this turn', bestowed: 'an Aura (bestowed)', prototyped: 'prototyped' };
/**
 * What the rules say about a permanent that is not printed on it or counted: goaded, exerted, stripped of its abilities,
 * the Ring-bearer, shielded by a fog this turn.
 */
function statusOf(o, g) {
  const out = [];
  if (o.goad && (o.goad.forever || !o.goad.aura || o.goad.aura.zone === 'battlefield')) out.push('goaded');
  if (o.frozen) out.push(o.exerted ? 'exerted' : "doesn't untap");
  if (o.neutered || o.blank) out.push('no abilities');
  if (o.def.bestowed) out.push('bestowed');                    // bestow: an Aura while attached, a creature again when not
  if (o.def.prototyped) out.push('prototyped');                // prototype: the smaller cost, colour and size
  if (o.chosenColor && COLOUR_WORD[o.chosenColor]) out.push('chosen ' + COLOUR_WORD[o.chosenColor]);     // "as this enters, choose a color" (Utopia Sprawl)
  if (g && g.ringBearer === o) out.push('ring-bearer');
  const T = g && g.table, f = T && T.fog;
  if (f && f.key === T.turnId() && g.isCreature(o) && !(f.except && f.except(g, o))) out.push('damage prevented');
  return out.join(',');
}
/** The card a face-down permanent (or a foretold card in exile) really is: the engine's own, never put in what the table says. */
function hiddenFace(o, zone) {
  if (o.faceDown && o.faceDown.def) return { real: o.faceDown.def.name, how: o.faceDown.how || 'morph' };
  if (zone === 'exile' && o.foretold) return { real: o.def.name, how: 'foretell' };
  if (zone === 'exile' && o.exiledFaceDown) return { real: o.def.name, how: 'exiled_face_down' };   // hideaway, "exile … face down"
  return null;
}
function countersOf(o) {
  if (!o.counters) return '';
  const ks = Object.keys(o.counters).filter(k => o.counters[k]).sort();
  return ks.length ? JSON.stringify(ks.map(k => [k, o.counters[k]])) : '';
}
function typeLine(d) {
  const sup = [...(d.supertypes || [])].map(s => s[0].toUpperCase() + s.slice(1));
  const ts = [...(d.types || [])].map(s => s[0].toUpperCase() + s.slice(1));
  const sub = d.subtypes && d.subtypes.length ? ' — ' + d.subtypes.join(' ') : '';
  return [...sup, ...ts].join(' ') + sub;
}
// T239: the keywords a creature's card shows the table (what blocking and combat turn on), in this order. A creature's current
// ones come from the rules (Game#chars: an anthem such as Eldrazi Monument's flying included); its printed ones are the baseline.
const SHOWN_KW = ['flying', 'reach', 'first strike', 'double strike', 'deathtouch', 'lifelink', 'trample', 'vigilance', 'haste', 'menace', 'defender', 'hexproof', 'shroud', 'indestructible', 'protection', 'ward', 'shadow', 'horsemanship', 'fear', 'intimidate', 'skulk', 'infect', 'wither'];
const kwList = set => SHOWN_KW.filter(k => set && set.has(k)).join(',');
const plural = (n, w) => (n === 1 ? 'a ' + w : n + ' ' + w + 's');
function summarise(names) {
  const m = new Map();
  for (const n of names) m.set(n, (m.get(n) || 0) + 1);
  return [...m].map(([n, k]) => (k > 1 ? `${k}× ${n}` : n)).join(', ');
}

class Stream {
  /**
   * @param {object} table  the LiveTable
   * @param {object} port   { emit(op) } — blocking
   * @param {object} opts   { human: seat }
   */
  constructor(table, port, opts) {
    this.T = table; this.port = port; this.human = opts.human;
    this.model = new Map();          // key → entry as last published
    this.stats = [];                 // seat → { life, poison, cmd: {from: n}, out }
    this.buf = []; this.notes = []; this.seq = 0; this.live = false;
    this.publicEver = new Set();     // names that have been seen in a public zone
    this.deferTaps = false; this.echo = null; this.castItems = []; this.ops = 0;
    this.handSig = null; this.onLine = null;
  }
  // ── reading the engine ────────────────────────────────────────────────────
  entry(g, zone, o) {
    const bf = zone === 'battlefield';
    let pt = '';
    let kw = '', kw0 = '';
    const hf = hiddenFace(o, zone);
    if (bf && g.isCreature(o)) {
      const ch = g.chars(o); pt = ch.power + '/' + ch.toughness;
      // (a face-down creature's real card is hidden: its keywords too)
      if (!hf) { kw = kwList(ch.keywords); kw0 = kwList(o.def && o.def.keywords ? new Set(o.def.keywords.keys()) : null); }
    }
    // a curse: the player it enchants ("player:N")
    const ep = bf && o.enchantsPlayer && o.enchantsPlayer.seat != null && !o.enchantsPlayer.eliminated ? 'player:' + o.enchantsPlayer.seat : null;
    return { seat: g.seat, zone, obj: o, name: hf && hf.how === 'foretell' ? 'foretold card' : hf && hf.how === 'exiled_face_down' ? 'face-down card' : o.def.name, token: !!o.isToken, tapped: bf ? !!o.tapped : false, counters: bf ? countersOf(o) : '', pt, damage: bf ? o.damage || 0 : 0, status: bf ? statusOf(o, g) : '', kw, kw0,
      attachedTo: bf ? (o.attachedTo ? keyOf(o.attachedTo) : o.pacifies && o.pacifies.zone === 'battlefield' ? keyOf(o.pacifies) : ep) : null, fd: hf ? hf.real : null, fdHow: hf ? hf.how : null };
  }
  scan() {
    const cur = new Map();
    for (const g of this.T.games) {
      if (g.eliminated) continue;
      for (const z of SCAN_ZONES) for (const o of g.you[z]) {
        if (o.stolen && z === 'exile' && o.stolen.held) continue;           // a stand-in for another player's exiled card
        cur.set(keyOf(o), this.entry(g, z, o));
      }
      if (g.phased) for (const o of g.phased) if (o.zone === 'phased') cur.set(keyOf(o), this.entry(g, 'phased', o));
    }
    for (const it of this.T.stack) if (it.kind === 'spell' && !it.copy && it.obj && it.obj.zone === 'stack' && !it.g.eliminated) cur.set(keyOf(it.obj), this.entry(it.g, 'stack', it.obj));
    // A spell between being cast and being put on the stack, or resolving (popped off it): still on the stack.
    for (const [k, e] of this.model) if (!cur.has(k) && e.obj && e.obj.zone === 'stack' && this.T.games[e.seat] && !this.T.games[e.seat].eliminated) {
      const it = this.T.stack.find(x => x.obj === e.obj);
      cur.set(k, Object.assign(this.entry(it ? it.g : this.T.games[e.seat], 'stack', e.obj), { pending: !it && e.zone !== 'stack' }));
    }
    return cur;
  }
  seatStats() {
    const pc = g => { const c = g.you.pcounters || {}, o = {}; for (const k of Object.keys(c).sort()) if (c[k]) o[k] = c[k]; return o; };
    const T = this.T;
    const out = this.T.games.map(g => ({ life: g.you.life, poison: g.you.poison || 0, out: !!g.eliminated, cmd: {}, pc: JSON.stringify(pc(g)),
      des: [g.you.monarch ? 'monarch' : '', g.you.blessing ? 'blessing' : '', T.initiative === g ? 'initiative' : '', g.ringLevel ? 'ring' + g.ringLevel : '', g.seat === this.human && T.dayNight ? T.dayNight : ''].filter(Boolean).join(',') }));
    for (const g of this.T.games) for (const p of g.opps) if (p.cmdDmg) out[p.game.seat].cmd[g.seat] = p.cmdDmg;
    return out;
  }
  /** Take the engine's current state as published, without emitting anything (setup; the human's own actions). */
  absorb(filter) {
    const cur = this.scan();
    for (const [k, e] of cur) if (!filter || filter(e, this.model.get(k))) { this.model.set(k, e); if (!HIDDEN.has(e.zone)) this.publicEver.add(e.name); }
    for (const [k, e] of [...this.model]) if (!cur.has(k) && (!filter || filter(null, e))) this.model.delete(k);
    const st = this.seatStats();
    st.forEach((s, i) => { if (!filter || filter({ seat: i, stats: true }, null)) this.stats[i] = s; else if (!this.stats[i]) this.stats[i] = s; });
  }
  absorbSeat(seat) { this.absorb((e, prev) => (e && e.seat === seat) || (!e && prev && prev.seat === seat) || (prev && prev.seat === seat && e && e.seat === seat)); }

  // ── naming ─────────────────────────────────────────────────────────────────
  who(seat) {
    if (seat === this.human) return 'You';
    const g = this.T.games[seat];
    if (!g) return 'Seat ' + (seat + 1);
    const short = g.name.split(',')[0];
    return this.T.games.some(x => x !== g && x.name.split(',')[0] === short) ? `${short} (seat ${seat + 1})` : short;
  }
  whose(seat) { return seat === this.human ? 'your' : this.who(seat) + "'s"; }
  ref(e, key, reveal) {
    const r = { key };
    if (reveal) r.name = e.name;
    if (e.token) r.token = true;
    if (e.obj && e.obj.extId) r.ext = e.obj.extId;
    // Face down: the table lays it face down; `real` is for the adapter to find the card (never said or shown).
    if (e.fd) { r.faceDown = true; r.real = e.fd; r.how = e.fdHow; }
    return r;
  }

  // ── narration ──────────────────────────────────────────────────────────────
  /** A line from the engine's log. Held until the next checkpoint so its card names can be checked against what is public by then. */
  onNote(entry) {
    if (!this.live) return;
    const m = /^\[(\d+)\] ([\s\S]*)$/.exec(entry.text);
    const seat = m ? +m[1] - 1 : null, raw = (m ? m[2] : entry.text).trim();
    if (!raw) return;
    // Who is acting (for "Meren: sacrifice a creature"): the seat whose spell, ability or trigger was last announced.
    if (seat != null && entry.phase !== 'table' && /^(↳ .* triggers|cast |activate |responds |attack with |.+ \(loyalty \d+\):|.+ — chapter )/.test(raw)) this.lastSeat = seat;
    if (/^── Turn \d+/.test(raw)) this.deferTaps = false;
    this.sync();
    if (/^── Turn \d+/.test(raw) && !this.hold) { this.push({ type: 'turn', seat, round: this.T.round, text: `Turn ${this.T.round}: ${seat === this.human ? 'your turn' : this.who(seat) + "'s turn"}${/extra/.test(raw) ? ' (extra turn)' : ''}` }); this.flush(); if (this.onTurn) this.onTurn(seat); return; }
    if (/^keep \d+ \(/.test(raw)) return;
    if (/^★ .+ wins on turn \d+/.test(raw)) return;                  // the game_over op says it (once)
    if (this.onLine && seat != null && this.onLine(seat, raw, entry)) return;      // the driver turned it into a structural op
    this.notes.push({ seat, raw, table: entry.phase === 'table' });
    this.deferTaps = true;                        // mana tapped before "cast X" is shown after it
  }
  /** Names that must not be printed right now: cards only ever seen in a hidden zone. */
  forbidden(cur) {
    const out = new Set(), pub = new Set(this.publicEver);
    for (const e of cur.values()) if (!HIDDEN.has(e.zone)) pub.add(e.name);
    for (const e of cur.values()) if (HIDDEN.has(e.zone) && !pub.has(e.name)) out.add(e.name);
    return out;
  }
  finishSay(n, bad) {
    let t = n.raw;
    for (const name of [...bad].sort((a, b) => b.length - a.length)) if (t.includes(name)) t = t.split(name).join('a card');
    t = t.replace(/^↳ /, '');
    // a loop with no end, shortcut: said plainly, and loud enough to be read before the game ends
    if (/^loop: /.test(t)) return { type: 'say', seat: n.seat, raw: t, text: `${n.seat == null ? '' : this.who(n.seat) + ': '}infinite loop — ${t.replace(/^loop: /, '').replace(/ — repeated until each opponent is out$/, '')}. The loop is repeated until every opponent is out of the game.`, weight: 5 };
    if (/^combo: the loop repeats\b/.test(t.trim()) || /^combo: (?!the loop)/.test(t)) return { type: 'say', seat: n.seat, raw: t, text: `${n.seat == null ? '' : this.who(n.seat) + ': '}${t.trim().replace(/^combo: the loop repeats/, 'goes infinite: the loop repeats').replace(/^combo: /, 'combo — ')}`, weight: 5 };
    const who = n.seat == null ? '' : this.who(n.seat) + ': ';
    const w = n.table ? (/^— after turn/.test(t) ? 0 : 5) : /^(cast|activate|attack with|responds|unlock|ninjutsu|crew|play)\b/.test(t) ? 2 : 1;
    return { type: 'say', seat: n.seat, raw: t, text: who + t, weight: w };
  }

  // ── the diff ───────────────────────────────────────────────────────────────
  /** Publish what changed since the last checkpoint. */
  sync() {
    if (!this.live || this.hold) return;
    const cur = this.scan();
    if (this.notes.length) {
      const bad = this.forbidden(cur);
      // what a face-down card or a foretold one really is stays unsaid while it is hidden
      for (const e of cur.values()) if (e.fd) bad.add(e.fd);
      for (const n of this.notes.splice(0)) this.push(this.finishSay(n, bad));
    }
    const deferTaps = this.deferTaps; this.deferTaps = false;
    const prev = this.model, ops = [], taps = new Map(), hidden = new Map(), drawn = [];
    const castBy = new Map(this.castItems.splice(0).map(it => [keyOf(it.obj), it]));
    const echo = this.echo;
    const mark = (op, key) => { if (this.echoAll) op.echo = true; else if (echo && echo.has(key)) { op.echo = true; echo.delete(key); } return op; };
    for (const [k, c] of cur) {
      const p = prev.get(k);
      if (!p) {
        if (c.zone === 'battlefield' && c.token) ops.push(mark(this.tokenOp(c, k), k));
        else ops.push(mark(this.moveOp(k, null, c), k));
        if (c.zone === 'battlefield') { prev.set(k, Object.assign({}, c, { counters: '', attachedTo: null, pt: '', damage: 0, status: '', kw: c.kw0 })); this.after(k, prev.get(k), c, ops, taps, deferTaps, mark); }
        else prev.set(k, c);
        continue;
      }
      if (c.pending && !castBy.has(k)) continue;           // cast but not on the stack yet: shown when it is (with its targets)
      if (p.zone !== c.zone || p.seat !== c.seat) {
        if (HIDDEN.has(p.zone) && HIDDEN.has(c.zone)) {
          const hk = c.seat + ':' + p.zone + '>' + c.zone; hidden.set(hk, (hidden.get(hk) || 0) + 1);
          if (c.seat === this.human && c.zone === 'hand') drawn.push({ key: k, name: c.name, from: p.zone });
        } else if (p.zone === 'battlefield' && c.zone === 'battlefield') {
          ops.push(mark(this.controlOp(k, p, c), k));
          const np = Object.assign({}, p, { seat: c.seat, obj: c.obj, tapped: c.tapped, counters: c.counters });
          prev.set(k, np); this.after(k, np, c, ops, taps, false, mark);
          continue;
        } else ops.push(mark(this.moveOp(k, p, c, castBy.get(k)), k));
        if (c.zone === 'battlefield' && p.zone !== 'battlefield') { prev.set(k, Object.assign({}, c, { tapped: c.tapped, counters: '', attachedTo: null, pt: '', damage: 0, status: '', kw: c.kw0 })); this.after(k, prev.get(k), c, ops, taps, deferTaps, mark); continue; }
        prev.set(k, c);
        continue;
      }
      if (c.zone === 'battlefield') this.after(k, p, c, ops, taps, deferTaps, mark);
      else prev.set(k, Object.assign(p, { obj: c.obj, name: c.name }));
    }
    for (const [k, p] of [...prev]) {
      if (cur.has(k)) continue;
      prev.delete(k);
      if (this.T.games[p.seat] && this.T.games[p.seat].eliminated) continue;
      if (p.zone && !HIDDEN.has(p.zone)) ops.push(mark(this.moveOp(k, p, { seat: p.seat, zone: 'gone', obj: p.obj, name: p.name, token: p.token }), k));
      else if (p.zone) { const hk = p.seat + ':' + p.zone + '>gone'; hidden.set(hk, (hidden.get(hk) || 0) + 1); }
    }
    for (const [hk, n] of hidden) {
      const [s, rest] = hk.split(':'), [from, to] = rest.split('>'), seat = +s;
      if (from === 'library' && to === 'hand') {
        ops.push({ type: 'draw', seat, count: n, hidden: true, text: `${this.who(seat)} ${seat === this.human ? 'draw' : 'draws'} ${plural(n, 'card')}` });
        // The person sees what they drew (or searched for): a private op, for their eyes only.
        const mine = seat === this.human ? drawn.filter(d => d.from === 'library') : [];
        if (mine.length) ops.push({ type: 'drawn', private: true, seat, from: 'library', cards: mine.map(d => ({ key: d.key, name: d.name })), weight: 0, text: `You draw ${summarise(mine.map(d => d.name))}` });
      }
      else ops.push({ type: 'hidden', seat, from, to, count: n, hidden: true, text: `${this.who(seat)} ${seat === this.human ? 'put' : 'puts'} ${plural(n, 'card')} from ${seat === this.human ? 'your' : 'their'} ${from} into ${seat === this.human ? 'your' : 'their'} ${to}` });
    }
    for (const [hk, keys] of taps) {
      const [s, v] = hk.split(':'), seat = +s, tapped = v === '1';
      const names = keys.map(k => prev.get(k).name);
      const text = `${this.who(seat)} ${tapped ? (seat === this.human ? 'tap' : 'taps') : (seat === this.human ? 'untap' : 'untaps')} ${keys.length > 6 && !tapped ? keys.length + ' permanents' : summarise(names)}`;
      ops.push({ type: 'tap', seat, keys, tapped, names, text });
    }
    // Life, poison, commander damage, eliminations.
    const st = this.seatStats(), outs = [];
    st.forEach((s, i) => {
      const p = this.stats[i] || s;
      if (s.out && !p.out) { outs.push({ type: 'eliminated', seat: i, reason: this.T.games[i].winReason || '', text: `${this.who(i)} ${i === this.human ? 'are' : 'is'} out of the game (${this.T.games[i].winReason || 'eliminated'})` }); this.dropSeat(i); }
      if (s.life !== p.life) { const d = s.life - p.life; const op = { type: 'life', seat: i, life: s.life, delta: d, text: `${this.who(i)}: life ${p.life} → ${s.life} (${d > 0 ? '+' : '−'}${Math.abs(d)})` }; if (this.echoAll) op.echo = true; else if (echo && echo.has('life:' + i)) { op.echo = true; echo.delete('life:' + i); } ops.push(op); }
      if (s.poison !== p.poison) ops.push(Object.assign({ type: 'poison', seat: i, poison: s.poison, text: `${this.who(i)}: ${s.poison} poison counter${s.poison === 1 ? '' : 's'}` }, this.echoAll ? { echo: true } : {}));
      if (s.pc !== (p.pc || '{}')) { const cs = JSON.parse(s.pc); ops.push({ type: 'player_counters', seat: i, counters: cs, text: `${this.who(i)}: ${Object.keys(cs).length ? Object.entries(cs).map(([k, v]) => v + ' ' + k).join(', ') : 'no player counters'}` }); }
      if (s.des !== (p.des || '')) {
        const has = w => s.des.split(',').includes(w), ring = +((/ring(\d)/.exec(s.des) || [])[1] || 0), dn = has('day') ? 'day' : has('night') ? 'night' : null;
        const d = { monarch: has('monarch'), blessing: has('blessing'), initiative: has('initiative') };
        const bits = [d.monarch && 'the monarch', d.blessing && "the city's blessing", d.initiative && 'the initiative', ring && `tempted by the Ring (level ${ring})`].filter(Boolean);
        const lost = [p.des && /monarch/.test(p.des) && !d.monarch && 'no longer the monarch', p.des && /initiative/.test(p.des) && !d.initiative && 'no longer has the initiative'].filter(Boolean);
        ops.push({ type: 'designations', seat: i, monarch: d.monarch, blessing: d.blessing, initiative: d.initiative, ring, dayNight: dn, text: `${this.who(i)}: ${bits.concat(lost).join(', ') || 'no designations'}${dn && !(p.des || '').includes(dn) ? ` (it is ${dn})` : ''}` });
      }
      for (const f in s.cmd) if (s.cmd[f] !== (p.cmd[f] || 0)) ops.push({ type: 'cmd_damage', seat: i, fromSeat: +f, total: s.cmd[f], text: `${this.who(i)} ${i === this.human ? 'have' : 'has'} taken ${s.cmd[f]} commander damage from ${this.who(+f)}` });
      this.stats[i] = s;
    });
    ops.push(...outs);                // a player is out after the damage that put them out
    // Cards drawn, then cards moving, then what changed on the cards that stayed, then taps, then life.
    const RANK = { draw: 0, drawn: 0, hidden: 0, move: 1, cast: 1, token: 1, control: 1, transform: 2, counters: 2, attach: 2, status: 2, tap: 3 };
    ops.forEach((op, i) => { op._i = i; });
    ops.sort((a, b) => ((RANK[a.type] != null ? RANK[a.type] : 4) - (RANK[b.type] != null ? RANK[b.type] : 4)) || a._i - b._i);
    for (const op of ops) { delete op._i; this.push(op); }
    for (const [k, e] of cur) if (!HIDDEN.has(e.zone)) this.publicEver.add(e.name);
    // The person knows their own face-down cards: a private line as one goes face down.
    const fdSeen = this.fdSeen || (this.fdSeen = new Set());
    for (const [k, e] of cur) if (e.fd && e.seat === this.human && !HIDDEN.has(e.zone) && !fdSeen.has(k + '|' + e.fd)) {
      fdSeen.add(k + '|' + e.fd);
      this.push({ type: 'facedown', private: true, seat: this.human, card: { key: k, name: e.fd }, how: e.fdHow, weight: 0, text: e.fdHow === 'foretell' ? `Foretold (face down in your exile): ${e.fd}` : `Your face-down ${e.zone === 'stack' ? 'spell' : 'creature'} is ${e.fd} (${e.fdHow})` });
    }
    this.handOp();
  }
  /** The person's hand, by name, whenever it changes: a private op (absolute — the table may just show it). */
  handOp() {
    if (this.human == null || !this.T.games[this.human] || this.T.games[this.human].eliminated) return;
    const hand = this.T.games[this.human].you.hand.map(o => ({ key: keyOf(o), name: o.def.name }));
    const sig = hand.map(c => c.key).join(',');
    if (sig === this.handSig) return;
    this.handSig = sig;
    this.push({ type: 'hand', private: true, seat: this.human, cards: hand, weight: 0, text: `Your hand: ${hand.length ? summarise(hand.map(c => c.name)) : 'empty'}` });
  }
  dropSeat(i) { for (const [k, e] of [...this.model]) if (e.seat === i) this.model.delete(k); }
  /** Battlefield changes to a card that stayed there: tapped, counters, attachment, face. */
  after(k, p, c, ops, taps, deferTaps, mark) {
    if (p.name !== c.name || !!p.fd !== !!c.fd) {
      const W = this.whose(c.seat)[0].toUpperCase() + this.whose(c.seat).slice(1);
      const up = p.fd && !c.fd, down = !p.fd && c.fd;
      ops.push(mark({ type: 'transform', seat: c.seat, card: this.ref(c, k, true), name: c.name, ...(up ? { faceUp: true } : down ? { faceDown: true } : {}),
        text: up ? `${W} face-down creature is turned face up: ${c.name}` : down ? `${W} ${p.name} is turned face down` : `${W} ${p.name} becomes ${c.name}` }, k));
      p.name = c.name; p.fd = c.fd; p.fdHow = c.fdHow;
    }
    if (p.counters !== c.counters) {
      const cs = c.counters ? Object.fromEntries(JSON.parse(c.counters)) : {};
      const desc = Object.keys(cs).length ? Object.entries(cs).map(([kind, n]) => `${n} ${kind} counter${n === 1 ? '' : 's'}`).join(', ') : 'no counters';
      ops.push(mark({ type: 'counters', seat: c.seat, card: this.ref(c, k, true), counters: cs, text: `${c.name}${c.seat === this.human ? ' (yours)' : ''} now has ${desc}` }, k));
      p.counters = c.counters;
    }
    if (p.attachedTo !== c.attachedTo) {
      const host = c.attachedTo ? this.model.get(c.attachedTo) : null, pl = /^player:(\d+)$/.exec(c.attachedTo || '');
      ops.push(mark({ type: 'attach', seat: c.seat, card: this.ref(c, k, true), to: host ? this.ref(host, c.attachedTo, true) : pl ? { key: c.attachedTo, player: +pl[1] } : c.attachedTo ? { key: c.attachedTo } : null,
        text: host ? `${c.name} is attached to ${host.seat === c.seat ? '' : this.whose(host.seat) + ' '}${host.name}` : pl ? `${c.name} enchants ${+pl[1] === this.human ? 'you' : this.who(+pl[1])}` : `${c.name} is no longer attached` }, k));
      p.attachedTo = c.attachedTo;
    }
    if (p.pt !== c.pt && c.pt) {
      const [pw, tg] = c.pt.split('/').map(Number);
      ops.push(mark({ type: 'pt', seat: c.seat, card: this.ref(c, k, true), power: pw, toughness: tg, weight: p.pt ? 0.5 : 0, text: `${this.whose(c.seat)[0].toUpperCase() + this.whose(c.seat).slice(1)} ${c.name} is ${c.pt}${p.pt ? ' (was ' + p.pt + ')' : ''}` }, k));
    }
    p.pt = c.pt;
    // T239: a keyword gained or lost while on the battlefield (a static effect's, an "until end of turn" one, a counter's): said
    // to the table with the full current list, so a blocker's flying from Eldrazi Monument is seen. Printed ones are the baseline.
    if ((p.kw || '') !== (c.kw || '') && !c.fd) {
      const now = c.kw ? c.kw.split(',') : [], was = p.kw ? p.kw.split(',') : [], base = c.kw0 ? c.kw0.split(',') : [];
      const on = now.filter(x => !was.includes(x)), off = was.filter(x => !now.includes(x));
      const W = this.whose(c.seat)[0].toUpperCase() + this.whose(c.seat).slice(1);
      ops.push(mark({ type: 'keywords', seat: c.seat, card: this.ref(c, k, true), keywords: now, granted: now.filter(x => !base.includes(x)), lost: base.filter(x => !now.includes(x)), weight: on.length ? 0.5 : 0.3,
        text: `${W} ${c.name} ${[on.length ? 'has ' + on.join(', ') : '', off.length ? 'no longer has ' + off.join(', ') : ''].filter(Boolean).join('; ')}` }, k));
    }
    p.kw = c.kw;
    if ((p.status || '') !== c.status) {
      const now = c.status ? c.status.split(',') : [], was = p.status ? p.status.split(',') : [];
      const on = now.filter(x => !was.includes(x)), off = was.filter(x => !now.includes(x));
      const who = this.whose(c.seat)[0].toUpperCase() + this.whose(c.seat).slice(1);
      ops.push(mark({ type: 'status', seat: c.seat, card: this.ref(c, k, true), status: now, weight: on.length ? 0.6 : 0,
        text: `${who} ${c.name} ${[on.length ? 'is ' + on.map(x => STATUS_WORDS[x] || x).join(' and ') : '', off.length ? 'is no longer ' + off.map(x => STATUS_WORDS[x] || x).join(' or ') : ''].filter(Boolean).join('; ')}` }, k));
      p.status = c.status;
    }
    if ((p.damage || 0) !== c.damage) {
      ops.push(mark({ type: 'damage', seat: c.seat, card: this.ref(c, k, true), damage: c.damage, delta: c.damage - (p.damage || 0), weight: c.damage > (p.damage || 0) ? 0.5 : 0,
        text: c.damage > (p.damage || 0) ? `${this.whose(c.seat)[0].toUpperCase() + this.whose(c.seat).slice(1)} ${c.name} is dealt ${c.damage - (p.damage || 0)} damage` : `${this.whose(c.seat)[0].toUpperCase() + this.whose(c.seat).slice(1)} ${c.name} has no damage marked` }, k));
      p.damage = c.damage;
    }
    if (p.tapped !== c.tapped && !deferTaps) {
      const hk = c.seat + ':' + (c.tapped ? 1 : 0);
      if (!taps.has(hk)) taps.set(hk, []);
      taps.get(hk).push(k);
      p.tapped = c.tapped;
    }
    p.obj = c.obj; p.seat = c.seat;
  }
  tokenOp(c, k) {
    const d = c.obj.def, pt = d.basePower != null || d.baseToughness != null ? `${d.basePower == null ? '*' : d.basePower}/${d.baseToughness == null ? '*' : d.baseToughness}` : null;
    const t = { key: k, name: d.name, typeLine: 'Token ' + typeLine(d), pt, colors: (d.colors || []).slice(), text: d.text || '', from: c.obj.madeBy || null, ...(d.isToken ? {} : { copy: true }), tapped: !!c.tapped };
    return { type: 'token', seat: c.seat, cards: [t], text: `${this.who(c.seat)} ${c.seat === this.human ? 'create' : 'creates'} ${d.name} token${pt ? ' ' + pt : ''}` };
  }
  controlOp(k, p, c) {
    return { type: 'control', seat: c.seat, card: this.ref(c, k, true), fromSeat: p.seat, toSeat: c.seat, tapped: !!c.tapped, counters: c.counters ? Object.fromEntries(JSON.parse(c.counters)) : {},
      text: c.seat === this.human ? `You gain control of ${this.whose(p.seat)} ${c.name}` : `${this.who(c.seat)} gains control of ${this.whose(p.seat)} ${c.name}` };
  }
  moveOp(k, p, c, castItem) {
    const from = p ? p.zone : null, to = c.zone, fromSeat = p ? p.seat : c.seat, toSeat = c.seat;
    const reveal = !HIDDEN.has(to) || (from && !HIDDEN.has(from));
    const card = this.ref(c.obj ? c : p, k, reveal);
    const nm = card.name ? (card.token ? card.name + ' token' : card.name) : 'a card';
    const yours = fromSeat === this.human, W = this.who(fromSeat), wz = this.whose(fromSeat);
    const op = { type: 'move', seat: fromSeat, card, cards: [card], from, to, fromSeat, toSeat };
    if (to === 'battlefield' && c.obj && c.obj.tapped) op.tapped = true;
    if (castItem && to === 'stack') {
      if (c.obj) c.obj.countered = false;
      op.type = 'cast';
      op.targets = targetsOf(castItem, this);
      const tg = op.targets.length ? ' targeting ' + op.targets.map(t => t.label).join(', ') : '';
      op.text = `${W} ${yours ? 'cast' : 'casts'} ${nm}${from === 'command' ? ' from the command zone' : from && from !== 'hand' ? ' from ' + (yours ? 'your' : 'their') + ' ' + from : ''}${tg}`;
      for (const t of op.targets) delete t.label;
      return op;
    }
    const s = yours ? '' : 's', on = toSeat !== fromSeat ? ` (${this.whose(toSeat)})` : '';
    let text;
    if (!from) text = `${nm} appears in ${this.whose(toSeat)} ${to}`;
    else if (to === 'gone') text = `${wz[0].toUpperCase() + wz.slice(1)} ${nm} ${from === 'battlefield' ? 'leaves the battlefield' : 'leaves the ' + from} (removed from the game)`;
    else if (from === 'stack' && to === 'battlefield') text = `${nm} resolves: onto ${this.whose(toSeat)} battlefield`;
    else if (from === 'stack' && to === 'graveyard') text = c.obj && c.obj.countered ? `${nm} is countered → ${this.whose(toSeat)} graveyard` : `${nm} resolves → ${this.whose(toSeat)} graveyard`;
    else if (from === 'stack') text = `${nm} leaves the stack → ${this.whose(toSeat)} ${to}`;
    else if (from === 'hand' && to === 'battlefield') text = c.obj && c.obj.def.isLand ? `${W} play${s} ${nm}` : `${W} put${s} ${nm} onto the battlefield`;
    else if (from === 'battlefield' && to === 'graveyard') text = `${wz[0].toUpperCase() + wz.slice(1)} ${nm} ${c.obj && c.obj.def && (c.obj.def.isCreature) ? 'dies' : 'goes to the graveyard'}${on}`;
    else if (from === 'battlefield' && to === 'exile') text = `${wz[0].toUpperCase() + wz.slice(1)} ${nm} is exiled${on}`;
    else if (from === 'battlefield' && to === 'hand') text = `${wz[0].toUpperCase() + wz.slice(1)} ${nm} returns to ${this.whose(toSeat)} hand`;
    else if (from === 'battlefield' && to === 'library') text = `${wz[0].toUpperCase() + wz.slice(1)} ${nm} is put into ${this.whose(toSeat)} library`;
    else if (from === 'battlefield' && to === 'command') text = `${nm} returns to the command zone`;
    else if (from === 'library' && to === 'graveyard') text = `${W} mill${s} ${nm}`;
    else if (from === 'library' && to === 'battlefield') text = `${W} put${s} ${nm} from ${yours ? 'your' : 'their'} library onto the battlefield`;
    else if (from === 'library' && to === 'exile') text = `${W} exile${s} ${nm} from ${yours ? 'your' : 'their'} library`;
    else if (from === 'hand' && to === 'graveyard') text = `${W} discard${s} ${nm}${card.name ? '' : ' (your choice)'}`;
    else if (from === 'hand' && to === 'exile') text = `${W} exile${s} ${nm} from ${yours ? 'your' : 'their'} hand`;
    else if (from === 'graveyard' && to === 'battlefield') text = `${nm} returns from ${wz} graveyard to ${this.whose(toSeat)} battlefield`;
    else if (from === 'graveyard' && to === 'hand') text = `${W} return${s} ${nm} from ${yours ? 'your' : 'their'} graveyard to hand`;
    else if (from === 'graveyard' && to === 'exile') text = `${nm} is exiled from ${wz} graveyard`;
    else if (from === 'graveyard' && to === 'library') {
      // prodlogs (Mystic Sanctuary: "put target instant or sorcery card from your graveyard on top of your library"): said where it
      // went (on top, on the bottom), "shuffled" only when it is neither
      const lib = (((this.T.games[toSeat] || {}).you || {}).library) || [], at = c.obj ? lib.indexOf(c.obj) : -1;
      text = at === 0 && lib.length > 1 ? `${nm} is put from ${wz} graveyard on top of ${this.whose(toSeat)} library`
        : at > 0 && at === lib.length - 1 ? `${nm} is put from ${wz} graveyard on the bottom of ${this.whose(toSeat)} library`
        : `${nm} is shuffled from ${wz} graveyard into ${this.whose(toSeat)} library`;
    }
    else if (from === 'exile' && to === 'battlefield') text = `${nm} returns from exile to ${this.whose(toSeat)} battlefield`;
    else if (from === 'exile' && to === 'hand') text = `${W} put${s} ${nm} from exile into ${yours ? 'your' : 'their'} hand`;
    else if (to === 'phased') text = `${wz[0].toUpperCase() + wz.slice(1)} ${nm} phases out`;
    else if (from === 'phased') text = `${wz[0].toUpperCase() + wz.slice(1)} ${nm} phases in`;
    else if (to === 'command') text = `${nm} goes to the command zone`;
    else text = `${wz[0].toUpperCase() + wz.slice(1)} ${nm}: ${from} → ${this.whose(toSeat)} ${to}`;
    op.text = text;
    return op;
  }

  // ── the output buffer ──────────────────────────────────────────────────────
  /** Queue an op, folding it into an earlier one of the same kind where that keeps the stream readable. */
  push(op) {
    if (op.weight == null) op.weight = WEIGHT[op.type] != null ? WEIGHT[op.type] : 1;
    const B = this.buf;
    const touches = (o, keys) => keys.some(k => (o.card && o.card.key === k) || (o.cards && o.cards.some(c => c.key === k)) || (o.keys && o.keys.includes(k)) || (o.to && o.to.key === k));
    // A narrated line the structural op says better ("cast Goblin Chieftain for 3" + the cast itself): keep one.
    const absorb = re => { for (let i = B.length - 1; i >= 0 && i >= B.length - 6; i--) { const s = B[i]; if (s.type === 'say' && s.seat === op.seat && re.test(s.raw)) { B.splice(i, 1); return s; } if (s.type !== 'say' && s.type !== 'tap') return null; } return null; };
    if (op.type === 'cast' && !op.echo) absorb(/^targeting /);
    if (op.type === 'cast' && !op.echo) { const s = absorb(/^cast /); if (s) op.text = this.who(op.seat) + ': ' + s.raw + (op.targets && op.targets.length && !/targeting/.test(s.raw) ? ' — ' + op.text.replace(/^.*?targeting/, 'targeting') : ''); }
    if (op.type === 'move' && op.from === 'hand' && op.to === 'battlefield') absorb(/^play /);
    for (let i = B.length - 1; i >= 0; i--) {
      const o = B[i];
      // a card leaving a hand stays after the draw that may have put it there, and a draw after the cards that left before it
      // (folded back across one another, a replay of the stream would count that hand wrong)
      if (op.type === 'move' && op.from === 'hand' && (o.type === 'draw' || o.type === 'hidden') && o.seat === op.seat) break;
      if ((op.type === 'draw' || op.type === 'hidden') && o.type === 'move' && o.from === 'hand' && o.seat === op.seat) break;
      if (op.type === 'say' && o.type === 'say' && o.seat === op.seat && o.raw === op.raw) { o.count = (o.count || 1) + 1; return; }
      if (op.type === 'counters' && o.type === 'counters' && o.card.key === op.card.key) { o.counters = op.counters; o.text = op.text; return; }
      if (op.type === 'tap' && o.type === 'tap' && o.seat === op.seat && o.tapped === op.tapped) { for (let j = 0; j < op.keys.length; j++) if (!o.keys.includes(op.keys[j])) { o.keys.push(op.keys[j]); o.names.push(op.names[j]); } o.text = op.text.replace(/(taps?|untaps?) .*/, (m0, v) => v + ' ' + (o.keys.length > 6 && !o.tapped ? o.keys.length + ' permanents' : summarise(o.names))); return; }
      if (op.type === 'token' && o.type === 'token' && o.seat === op.seat && o.cards[0].name === op.cards[0].name && o.cards[0].tapped === op.cards[0].tapped) { o.cards.push(...op.cards); o.text = o.text.replace(/(creates?) (\d+× )?/, (m0, v) => `${v} ${o.cards.length}× `); return; }
      if (op.type === 'move' && o.type === 'move' && !op.echo && !o.echo && o.seat === op.seat && o.from === op.from && o.to === op.to && o.toSeat === op.toSeat && o.card.name && o.card.name === op.card.name && !!o.card.token === !!op.card.token && !!o.tapped === !!op.tapped) {
        o.cards.push(op.card); o.text = o.text.replace(/^((?:[A-Z][^ ]*'s |Your )?)(\d+× )?/, (m0, w) => `${w}${o.cards.length}× `); return;
      }
      // a life change is not folded back past a hit on that player: the hits are said first, then the life they cost
      if (op.type === 'life' && o.type === 'combat_damage' && o.to && o.to.kind === 'player' && o.to.seat === op.seat) break;
      if (op.type === 'life' && o.type === 'life' && o.seat === op.seat && !!o.echo === !!op.echo) { o.delta += op.delta; o.life = op.life; o.text = `${this.who(op.seat)}: life ${op.life - o.delta} → ${op.life} (${o.delta >= 0 ? '+' : '−'}${Math.abs(o.delta)})`; return; }
      if (op.type === 'draw' && o.type === 'draw' && o.seat === op.seat) { o.count += op.count; o.text = `${this.who(op.seat)} ${op.seat === this.human ? 'draw' : 'draws'} ${plural(o.count, 'card')}`; return; }
      if ((op.type === 'poison' || op.type === 'cmd_damage') && o.type === op.type && o.seat === op.seat && o.fromSeat === op.fromSeat) { Object.assign(o, op, { weight: o.weight }); return; }
      // Stop at anything that the new op must stay after.
      const keys = op.card ? [op.card.key] : op.keys ? op.keys : op.cards ? op.cards.map(c => c.key) : [];
      if (keys.length && touches(o, keys)) break;
      if (o.type === 'turn' || o.type === 'cast' || o.type === 'attack' || o.type === 'blocks' || o.type === 'eliminated' || (op.type === 'life' && o.seat === op.seat && o.type === 'eliminated')) break;
      if (op.type === 'say' && o.type !== 'say' && o.type !== 'counters' && o.type !== 'token' && o.type !== 'tap') break;
    }
    B.push(op);
    if (B.length > 80) this.flush();
  }
  /** Send the queued ops to the table, one at a time; each call blocks until the table is done with it. */
  flush() {
    while (this.buf.length) {
      const op = this.buf.shift();
      op.seq = ++this.seq;
      if (op.type === 'say') { if (op.count > 1) op.text += `  ×${op.count}`; delete op.raw; delete op.count; }
      this.ops++;
      this.port.emit(op);
    }
  }
}

/** A spell's targets as card references (with a label for the op's text). */
function targetsOf(item, S) {
  const out = [];
  if (item.ctx) for (const m of [item.ctx.anyPick, item.ctx.tpPick]) if (m) for (const p of m.values()) {
    const h = p && (p.opp ? p.opp.game : p.self ? item.g : null);
    if (!h || out.some(t => t.key === 'player:' + h.seat)) continue;
    const s = h.seat; out.push({ key: 'player:' + s, player: s, name: h.name, label: s === S.human ? 'you' : S.who(s) });
  }
  if (!item.ctx || !item.ctx.picked) return out;
  for (const xs of item.ctx.picked.values()) for (const x of xs) {
    const o = x.kind ? x.obj : x;
    if (!o || !o.def) continue;
    const k = keyOf(o), h = o.home ? o.home.seat : null;
    if (out.some(t => t.key === k)) continue;
    const t = { key: k, name: o.def.name, label: (h != null && h !== item.g.seat ? S.whose(h) + ' ' : '') + o.def.name };
    if (o.extId) t.ext = o.extId;
    out.push(t);
  }
  return out;
}

module.exports = { Stream, keyOf, typeLine, summarise };
