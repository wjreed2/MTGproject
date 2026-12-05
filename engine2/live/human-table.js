'use strict';
// engine2/live — the human's own cards as they lie on a physical table.
//
// The driver does not know the human's hand or library. Something on the table side does: the
// tabletop itself, or for the terminal and the tests this small model. It applies the operations
// that touch the human's seat (an AI destroys their creature, makes them draw or discard, deals
// them damage), carries out the human's own actions (play a land, cast, attack), and reports the
// human's zones back as a `board` event.

const ZONES = ['library', 'hand', 'battlefield', 'graveyard', 'exile', 'command', 'stack', 'away'];

class HumanTable {
  /** @param {object} snapshot the human's deck; opts: { seat, rng } */
  constructor(snapshot, opts) {
    this.seat = opts.seat; this.rng = opts.rng || Math.random;
    this.cards = new Map(); this.z = {}; for (const z of ZONES) this.z[z] = [];
    this.life = 40; this.poison = 0; this.n = 0; this.idOf = new Map(); this.round = 0;
    for (const e of snapshot.cards) {
      const row = e.row || {}, tl = String(row.type_line || '');
      const isCmd = !!e.commander || e.name === snapshot.commander;
      for (let i = 0; i < (isCmd ? 1 : e.qty || 1); i++) {
        const c = this.make({ name: e.name, typeLine: tl, mv: +row.cmc || 0, text: String(row.oracle_text || ''), pt: row.power != null && row.toughness != null ? `${row.power}/${row.toughness}` : null, commander: isCmd });
        this.z[isCmd ? 'command' : 'library'].push(c.id); c.zone = isCmd ? 'command' : 'library';
      }
    }
  }
  make(info) {
    const c = Object.assign({ id: 'h' + (++this.n), key: null, tapped: false, counters: {}, token: false, zone: null, entered: -1 }, info);
    c.isLand = /\bLand\b/.test(c.typeLine || ''); c.isCreature = /\bCreature\b/.test(c.typeLine || '');
    this.cards.set(c.id, c);
    return c;
  }
  shuffle() { const a = this.z.library; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } }
  start() { this.shuffle(); this.draw(7); }
  draw(n) { for (let i = 0; i < n && this.z.library.length; i++) this.put(this.z.library[0], 'hand'); }
  put(id, zone, opts) {
    const c = this.cards.get(id);
    if (!c) return null;
    if (c.zone) { const a = this.z[c.zone]; const i = a.indexOf(id); if (i >= 0) a.splice(i, 1); }
    if (c.zone === 'battlefield' && zone !== 'battlefield') { c.tapped = false; c.counters = {}; }
    if (zone === 'gone' || (c.token && zone !== 'battlefield' && zone !== 'away')) { c.zone = null; this.cards.delete(id); if (c.key) this.idOf.delete(c.key); return c; }
    c.zone = zone;
    if (zone === 'battlefield') { c.entered = this.round; c.tapped = !!(opts && opts.tapped); }
    if (opts && opts.bottom) this.z[zone].push(id); else if (zone === 'library') this.z[zone].unshift(id); else this.z[zone].push(id);
    return c;
  }
  bind(key, id) { if (!key || !id) return; const c = this.cards.get(id); if (!c) return; if (c.key && c.key !== key) this.idOf.delete(c.key); c.key = key; this.idOf.set(key, id); }
  inZone(zone) { return this.z[zone].map(id => this.cards.get(id)); }
  /** Which of my cards an op means. */
  resolve(ref, from) {
    if (!ref) return null;
    if (ref.ext && this.cards.has(ref.ext)) return ref.ext;
    if (ref.key && this.idOf.has(ref.key) && this.cards.has(this.idOf.get(ref.key))) return this.idOf.get(ref.key);
    const z = from && this.z[from] ? from : null;
    if (z && !ref.name && ref.guess) { const id = this.z[z].find(i => this.cards.get(i).name === ref.guess && !this.cards.get(i).key); if (id) return id; }
    if (z && ref.name) { const id = this.z[z].find(i => this.cards.get(i).name === ref.name && !this.cards.get(i).key); if (id) return id; const id2 = this.z[z].find(i => this.cards.get(i).name === ref.name); if (id2) return id2; }
    if (z === 'hand' && this.z.hand.length) return this.z.hand[this.z.hand.length - 1];        // "discard a card": the human's choice — here the last one
    if (z === 'library' && this.z.library.length) return this.z.library[0];                     // mill: the top card
    return null;
  }

  /** Apply an operation, if it touches this seat. */
  applyOp(op) {
    const me = this.seat;
    switch (op.type) {
      case 'game_start':
        for (const s of op.seats) if (s.seat === me) for (const cm of s.commander || []) { const id = this.z.command.find(i => this.cards.get(i).name === cm.name); this.bind(cm.key, id); }
        break;
      case 'turn': this.round = op.round; break;
      case 'move': case 'cast': {
        if (op.fromSeat !== me && op.toSeat !== me) break;
        for (const ref of op.cards || [op.card]) {
          let id = op.fromSeat === me ? this.resolve(ref, op.from) : null;
          if (!id && op.fromSeat === me && op.echo) continue;
          if (!id && op.toSeat === me && op.fromSeat !== me) id = this.make({ name: ref.name || 'Unknown card', typeLine: '', token: !!ref.token }).id;
          if (!id) continue;
          this.bind(ref.key, id);
          if (op.echo) continue;                                // something the human did: already on the table
          if (op.toSeat === me) this.put(id, op.to, { tapped: op.tapped });
          else this.put(id, op.to === 'battlefield' || op.to === 'stack' ? 'away' : 'away');
        }
        break;
      }
      case 'draw': if (op.seat === me) this.draw(op.count); break;
      case 'hidden':
        if (op.seat !== me) break;
        for (let i = 0; i < op.count; i++) {
          if (op.from === 'hand' && op.to === 'library' && this.z.hand.length) this.put(this.z.hand[this.z.hand.length - 1], 'library', { bottom: true });
          else if (op.from === 'library' && op.to === 'hand') this.draw(1);
          else if (op.to === 'gone' && this.z[op.from].length) this.put(this.z[op.from][0], 'gone');
        }
        break;
      case 'token':
        if (op.seat !== me) break;
        for (const t of op.cards) { const c = this.make({ name: t.name, typeLine: t.typeLine, pt: t.pt, token: true, text: t.text }); this.z.battlefield.push(c.id); c.zone = 'battlefield'; c.tapped = !!t.tapped; c.entered = this.round; this.bind(t.key, c.id); }
        break;
      case 'tap': if (op.seat === me && !op.echo) for (const k of op.keys) { const c = this.cards.get(this.idOf.get(k)); if (c) c.tapped = op.tapped; } break;
      case 'counters': if (op.seat === me) { const c = this.cards.get(this.resolve(op.card)); if (c) c.counters = Object.assign({}, op.counters); } break;
      case 'transform': if (op.seat === me) { const c = this.cards.get(this.resolve(op.card)); if (c) c.name = op.name; } break;
      case 'control':
        if (op.fromSeat === me) { const id = this.resolve(op.card); if (id) this.put(id, 'away'); }
        else if (op.toSeat === me) { let id = this.resolve(op.card); if (!id) id = this.make({ name: op.card.name || 'Unknown card', typeLine: 'Creature' }).id; this.bind(op.card.key, id); this.put(id, 'battlefield'); }
        break;
      case 'life': if (op.seat === me && !op.echo) this.life = op.life; break;
      case 'poison': if (op.seat === me) this.poison = op.poison; break;
      default: break;
    }
  }
  /** The human's zones as a `board` event. */
  board() {
    const card = c => { const o = { id: c.id, name: c.name }; if (c.key) o.key = c.key; if (c.token) { o.token = true; if (c.pt) o.pt = c.pt; if (c.typeLine) o.typeLine = c.typeLine; } return o; };
    const bf = c => Object.assign(card(c), { tapped: !!c.tapped, counters: Object.assign({}, c.counters) });
    return { type: 'board', life: this.life, poison: this.poison, hand: this.z.hand.length, library: this.z.library.length,
      battlefield: this.inZone('battlefield').map(bf), graveyard: this.inZone('graveyard').map(card), exile: this.inZone('exile').map(card), command: this.inZone('command').map(card) };
  }
  ref(c) { const r = { id: c.id, name: c.name }; if (c.key) r.key = c.key; return r; }
  // ── the human's own actions (each returns the inward event) ───────────────
  findIn(zone, name) { const n = String(name || '').toLowerCase(); return this.inZone(zone).find(c => c.name.toLowerCase() === n) || this.inZone(zone).find(c => c.name.toLowerCase().startsWith(n)) || null; }
  untappedLands() { return this.inZone('battlefield').filter(c => c.isLand && !c.tapped); }
  tapLands(n) { const ls = this.untappedLands().slice(0, n); for (const c of ls) c.tapped = true; return ls.length; }
  untapAll() { for (const c of this.inZone('battlefield')) c.tapped = false; }
  playLand(c) { this.put(c.id, 'battlefield'); return { type: 'play_land', card: this.ref(c) }; }
  cast(c, targets) {
    const from = c.zone;
    if (c.mv) this.tapLands(c.mv);
    this.put(c.id, 'stack');
    const ev = { type: 'cast', card: this.ref(c), from };
    if (targets && targets.length) ev.targets = targets;
    return ev;
  }
  attack(list) {
    for (const a of list) { const c = this.cards.get(a.card.id); if (c && !/vigilance/i.test(c.text || '')) c.tapped = true; }
    return { type: 'attack', attackers: list };
  }
  canAttack(c) { return c.zone === 'battlefield' && c.isCreature && !c.tapped && (c.entered < this.round || /haste/i.test(c.text || '')); }
}

module.exports = { HumanTable };
