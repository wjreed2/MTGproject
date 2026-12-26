'use strict';
// One playtest game's engine log: a plain-text file per game, so a report from a game ("Spore Frog went from the
// stack to exile") can be checked against what the engine did. Written on the server only; never sent anywhere.
//
//   <dir>/<yyyy-mm-dd-hhmm>-<table code>.log
//     the seed, the seats and decks; then every operation the engine sent to the table (with its caption), every
//     question put to the person with their answer, every play they made on the table, and how the game ended.
//
// The newest KEEP files are kept. A write that fails turns the log off for that game; the game goes on.

const fs = require('fs');
const path = require('path');

const KEEP = 200;
const clip = (s, n) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const names = list => (list || []).map(o => (o && (o.name || o.key)) || '?').join(', ');

function prune(dir, keep) {
  try {
    const files = fs.readdirSync(dir).filter(f => f.endsWith('.log')).sort();
    for (const f of files.slice(0, Math.max(0, files.length - keep))) fs.unlinkSync(path.join(dir, f));
  } catch { /* nothing to prune */ }
}

class GameLog {
  /**
   * @param {string} dir     where the files go (made if missing)
   * @param {string} code    the table's code (part of the file name)
   * @param {object} header  { seed, humanSeat, human, opponents: [names], engine } — written first
   */
  constructor(dir, code, header, opts = {}) {
    this.t0 = Date.now(); this.fd = null; this.file = null;
    try {
      fs.mkdirSync(dir, { recursive: true });
      prune(dir, (opts.keep || KEEP) - 1);
      const d = new Date(), p2 = n => String(n).padStart(2, '0');
      const stamp = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}`;
      this.file = path.join(dir, `${stamp}-${String(code || 'game').replace(/[^A-Za-z0-9_-]/g, '')}.log`);
      this.fd = fs.openSync(this.file, 'a');
    } catch { this.fd = null; }
    this.raw(`# playtest ${code} — ${new Date(this.t0).toISOString()}`);
    for (const [k, v] of Object.entries(header || {})) this.raw(`# ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
  }
  raw(s) {
    if (this.fd == null) return;
    try { fs.writeSync(this.fd, s + '\n'); } catch { this.close(); }
  }
  line(s) {
    const t = (Date.now() - this.t0) / 1000;
    this.raw(`${t.toFixed(1).padStart(7)}  ${s}`);
  }
  /** An operation from the engine to the table. */
  op(op) {
    if (!op) return;
    const seat = op.seat != null ? `s${op.seat} ` : '';
    let detail = '';
    if (op.type === 'token') detail = ' [' + op.cards.map(c => `${c.name}${c.pt ? ' ' + c.pt : ''}${c.from ? ' from ' + c.from : ''}${c.copy ? ' (copy)' : ''}`).join('; ') + ']';
    else if (op.type === 'move') detail = ` [${(op.card && op.card.name) || '?'}: ${op.fromSeat != null && op.fromSeat !== op.toSeat ? 's' + op.fromSeat + ' ' : ''}${op.from || '—'} → ${op.toSeat != null && op.toSeat !== op.seat ? 's' + op.toSeat + ' ' : ''}${op.to || '—'}${op.tapped ? ' (tapped)' : ''}]`;   // (a land played and tapped for mana at once: no tap op of its own)
    else if (op.type === 'game_start') detail = ' ' + clip(JSON.stringify((op.seats || []).map(s => ({ seat: s.seat, human: !!s.human, commander: names(s.commander) }))), 400);
    else if (!op.text) detail = ' ' + clip(JSON.stringify(op), 300);
    this.line(`${op.type.padEnd(9)} ${seat}${op.text ? clip(op.text, 400) : ''}${detail}`);
  }
  /** A question to the person, written as it is put (a game that stops while it waits shows what it waits on). */
  asked(p) {
    if (!p) return;
    const opts = p.options ? ' | options: ' + clip(names(p.options), 300) : p.legal ? ' | can: ' + clip(p.legal.map(a => a.label || a.id).join('; '), 400) : '';
    const dflt = p.default != null ? ' | default: ' + clip(JSON.stringify(p.default), 160) : '';
    this.line(`? ${p.kind}${p.what ? '/' + p.what : ''}: ${clip(p.text, 300)}${opts}${dflt}`);
  }
  /** What came back (null: they took the default). */
  answered(answer) { this.line(`  → ${answer == null ? '(default)' : clip(JSON.stringify(answer), 300)}`); }
  /** A question and its answer at once. */
  ask(p, answer) { if (!p) return; this.asked(p); this.answered(answer); }
  /** Something the person did on the table (a play, a by-hand correction). */
  person(ev) { this.line(`person    ${clip(JSON.stringify(ev), 300)}`); }
  note(s) { this.line(`--        ${clip(s, 500)}`); }
  close() {
    if (this.fd == null) return;
    try { fs.closeSync(this.fd); } catch { /* gone */ }
    this.fd = null;
  }
}

module.exports = { GameLog, prune };
