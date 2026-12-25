'use strict';
// T227 trigger:connives. "Whenever a creature you control connives", "whenever this creature / ~ connives" (701.50). The data
// files these heads under discard or draw (the reminder text's words); parse() files them under connives, read once into
// rec.a.trigger.rdConn; Game#_emit decides from those fields only (fits()). The event: effects.js connive emits connives on
// the conniving creature's controller, evt.obj = that creature (a creature that left still connives: 701.50c, evt.obj is it).
//   rd = { whose: 'you' (a creature you control) | 'self' (this creature) } | { unread: '<words>' }
const lc = s => String(s || '').toLowerCase();
const EVENTS = new Set(['connives']);
const FILED = new Set(['discard', 'draw']);
const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function headOf(text, def) {
  let l = lc(String(text || '').split('\n')[0]).replace(/\([^)]*\)/g, '').trim();
  for (const n of [def && def.name, def && def.frontName, def && def.name && String(def.name).split(/,| \/\/ /)[0]].filter(Boolean)) l = l.split(lc(n)).join('~');
  const m = /^((?:whenever|when) [^,.]*)/.exec(l);
  return m ? m[1].trim() : l.slice(0, 120);
}
const HEAD = /^whenever [^,.]*\bconnives\b/;
function readHead(h) {
  if (/^whenever a creature you control connives$/.test(h)) return { whose: 'you' };
  if (/^whenever (?:~|this creature) connives$/.test(h)) return { whose: 'self' };
  return { unread: h };
}
function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdConn && tr.rdConn.key === key) return tr.rdConn;
  const h = headOf(rec.a.text, def);
  const rd = readHead(h);
  // the data's condition restates the head ("connives", "a creature you control connives"): read with it
  const c = lc(tr.condition && tr.condition.text).trim().replace(/[.,]$/, '').replace(/^(?:whenever|when) /, '');
  if (!rd.unread && c) { if (h.includes(c)) rd.condRead = true; else rd.unread = 'condition: ' + c; }
  Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
  Object.defineProperty(tr, 'rdConn', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
/** Connive heads the data filed under discard / draw become connives; every connives trigger is read. */
function parse(def) {
  for (const d of [def, def && def.backDef].filter(Boolean)) for (const rec of d.triggers || []) {
    const tr = rec.a && rec.a.trigger;
    if (!tr || rec.keyword) continue;
    if (FILED.has(tr.event) && HEAD.test(headOf(rec.a.text, d))) rec.a.trigger = Object.assign({}, tr, { event: 'connives', subject: null });
    if (EVENTS.has(rec.a.trigger.event)) read(rec, d);
  }
}
function fits(G, rd, evt, src) {
  if (evt.controller === 'opp') return false;
  if (rd.whose === 'self') return evt.obj === src;
  return !!(evt.obj && (evt.obj.zone !== 'battlefield' || G.isCreature(evt.obj)));   // emitted on the conniver's controller: ours
}
/** The card pass: a creature of ours conniving. */
function synth(g, src, rec) {
  const rd = read(rec, src.def);
  if (rd.unread) return null;
  const o = rd.whose === 'self' ? src : g.bf.find(x => g.isCreature(x));
  return o ? { h: g, ev: 'connives', payload: { obj: o, controller: 'you', nonland: 1, amount: 1 } } : null;
}
module.exports = { read, parse, fits, synth, readHead, headOf, EVENTS, HEAD };
