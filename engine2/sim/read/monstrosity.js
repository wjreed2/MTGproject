'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// Reader for the part monstrosity (P26e, 10 Dec; was cards.js monstrosityOptions, K7): Monstrosity N (701.37), read once when
// the card is loaded. An activated ability "<cost>: Monstrosity N|X[, where X is ...]." runs the one op
// { op: 'monstrosity', n, rd }; effects.js OPS.monstrosity reads e.rd only (if it isn't monstrous: N +1/+1 counters, it becomes
// monstrous, 'becomes_monstrous' with the N). "When this creature [enters or] becomes monstrous" triggers hear
// 'becomes_monstrous' (only once: a monstrous permanent never becomes monstrous again, 701.37a).
//
//   n       'x' (the X paid for the ability, 701.37b) | a number | { formula } (filter.quantity, when it can count it)
//   unread  the words, when not understood: other words in the ability ("This ability costs {1} less to activate for each
//           ...": its own cost reduction), an amount the game cannot count, a cost the activation part cannot pay.
// def.monstrosityRead: false when an ability is unread (Game#audit flags the keyword), true when all are read.

const { lc } = require('./clauses');
const ABIL = /^((?:\{[^}]+\})+(?:,[^:]*)?):\s*monstrosity (\d+|x)(?:, where x is ([^.]+))?\.(.*)$/;
const TRIG = /^when (?:this creature|[^,]+?) (enters or )?becomes monstrous,/;

function readAbility(text) {
  const m = ABIL.exec(lc(text).replace(/\s*\([^)]*\)\s*$/, ''));
  if (!m) return null;
  const n = m[2] === 'x' ? (m[3] ? { kind: 'variable', formula: m[3].trim() } : { kind: 'x' }) : { kind: 'fixed', value: +m[2] };
  const rd = { n: n.kind === 'x' ? 'x' : n.kind === 'fixed' ? n.value : { formula: n.formula } };
  // "This ability costs {1} less to activate for each …" (Grim Giganotosaurus): the ability's own cost cut, read with its cost
  // (read/activated.js cutOf, rd.cut; Game#activatable takes it off); any other words after the keyword are not read
  const cutLine = /^\s*this ability costs \{\d+\} less to activate\b[^.]*\.?\s*$/.test(m[4]) && require('./activated').cutOf(m[4].trim());
  if (cutLine) rd.cut = true;
  else if (m[4].trim()) rd.unread = m[4].trim();
  else if (n.kind === 'variable') {
    const F = require('../filter');
    // (e2 Clay Golem: "{6}, Roll a d8: Monstrosity X, where X is the result": the die the cost rolled, Game#activate obj.costRoll)
    if (/\broll a d\d+\b/.test(m[1]) && /^the result$/.test(n.formula.trim())) rd.n = 'roll';
    else if (/\broll a d\d+\b/.test(m[1]) || !F.countable(n)) rd.unread = 'monstrosity x, where x is ' + n.formula;
  }
  return { rd, n, words: 'Monstrosity ' + m[2].toUpperCase() + (m[3] ? ', where X is ' + m[3].trim() : '') };
}

function parse(def) {
  if (!def) return def;
  def.monstrosityRead = null;
  for (const r of def.activated || []) {
    const x = readAbility(r.a.text);
    if (!x) continue;
    const e = { op: 'monstrosity', n: x.n, text: x.words };
    Object.defineProperty(e, 'rd', { value: x.rd, enumerable: false, writable: true, configurable: true });
    r.a.effects = [e];
    def.monstrosityRead = def.monstrosityRead !== false && !x.rd.unread;
  }
  const add = [];
  for (const r of def.triggers || []) {
    const t = TRIG.exec(lc(r.a.text).replace(MN.HEAD, MN.cut));
    if (!t) continue;
    const tr = Object.assign({}, r.a.trigger, { event: 'becomes_monstrous', subject: { or_self: true }, condition: null, controller_scope: 'you' });
    if (t[1]) add.push(Object.assign({}, r, { a: Object.assign({}, r.a, { trigger: tr }), idx: r.idx + ':m' }));   // the enters one stays as it is
    else r.a.trigger = tr;
  }
  if (add.length) def.triggers = def.triggers.concat(add);
  return def;
}

/** The reading of one monstrosity effect (the lock and the table runner ask for it). */
function read(e, a) {
  if (!e || e.op !== 'monstrosity') return null;
  if (e.rd) return e.rd;
  const x = a && readAbility(a.text);
  const rd = x ? x.rd : { unread: lc(e.text || (a && a.text)) || '(no words)' };
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}
module.exports = { parse, read, readAbility };
