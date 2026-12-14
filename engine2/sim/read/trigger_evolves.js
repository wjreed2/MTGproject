'use strict';
// T227 trigger:evolves. "Whenever this creature evolves" (Watchful Radstag, Renegade Krasis), "whenever a creature you control
// evolves" (702.100d: a creature evolves when its evolve ability resolves and puts a +1/+1 counter on it). The data files these
// heads under counter_placed; parse() files them under evolves, read once into rec.a.trigger.rdEvo; Game#_emit decides from
// those fields only (fits()). The event: the evolve keyword trigger (cards.js keywordTriggers) emits evolves on its controller
// with evt.obj = the creature that evolved, when it put the counter.
//   rd = { whose: 'self' | 'you' } | { unread }
const RC = require('./trigger_connives');
const EVENTS = new Set(['evolves']);
const FILED = new Set(['counter_placed', 'state_trigger']);
const HEAD = /^whenever [^,.]*\bevolves\b/;
function readHead(h) {
  if (/^whenever (?:~|this creature) evolves$/.test(h)) return { whose: 'self' };
  if (/^whenever a creature you control evolves$/.test(h)) return { whose: 'you' };
  return { unread: h };
}
function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdEvo && tr.rdEvo.key === key) return tr.rdEvo;
  const h = RC.headOf(rec.a.text, def), rd = readHead(h);
  const c = String((tr.condition && tr.condition.text) || '').toLowerCase().trim().replace(/[.,]$/, '');
  if (!rd.unread && c) { if (h === RC.headOf(c, def) || h.includes(c)) rd.condRead = true; else rd.unread = 'condition: ' + c; }
  Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
  Object.defineProperty(tr, 'rdEvo', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
function parse(def) {
  for (const d of [def, def && def.backDef].filter(Boolean)) for (const rec of d.triggers || []) {
    const tr = rec.a && rec.a.trigger;
    if (!tr || rec.keyword) continue;
    if (FILED.has(tr.event) && HEAD.test(RC.headOf(rec.a.text, d))) rec.a.trigger = Object.assign({}, tr, { event: 'evolves', subject: null });
    if (EVENTS.has(rec.a.trigger.event)) read(rec, d);
  }
}
function fits(G, rd, evt, src) {
  if (evt.controller === 'opp' || !evt.obj) return false;
  return rd.whose === 'self' ? evt.obj === src : G.isCreature(evt.obj);
}
function synth(g, src, rec) {
  const rd = read(rec, src.def);
  if (rd.unread) return null;
  const o = rd.whose === 'self' ? src : g.bf.find(x => g.isCreature(x));
  return o ? { h: g, ev: 'evolves', payload: { obj: o, controller: 'you' } } : null;
}
module.exports = { read, parse, fits, synth, readHead, EVENTS, HEAD };
