'use strict';
// T227 trigger:investigates. "Whenever you investigate", "whenever you investigate for the first time each turn" (Erdwal
// Illuminator; 701.16a: to investigate is to create a Clue token; a Clue made another way is no investigating). The data files
// these heads under token_created; parse() files them under investigates, read once into rec.a.trigger.rdInv; Game#_emit decides
// from those fields only (fits()). The event: effects.js create_token emits investigates on the investigating player once per
// Clue an "investigate" sentence made (read/create_token.js rd.investigate).
//   rd = { first: "for the first time each turn" } | { unread }
const RC = require('./trigger_connives');
const EVENTS = new Set(['investigates']);
const FILED = new Set(['token_created']);
const HEAD = /^whenever you investigate\b/;
function readHead(h) {
  const m = /^whenever you investigate( for the first time each turn)?$/.exec(h);
  return m ? { first: !!m[1] } : { unread: h };
}
function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdInv && tr.rdInv.key === key) return tr.rdInv;
  const h = RC.headOf(rec.a.text, def), rd = readHead(h);
  const c = String((tr.condition && tr.condition.text) || '').toLowerCase().trim().replace(/[.,]$/, '');
  if (!rd.unread && c) { if (h.includes(c) || (rd.first && /^(?:the )?first time each turn$/.test(c))) rd.condRead = true; else rd.unread = 'condition: ' + c; }
  Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
  Object.defineProperty(tr, 'rdInv', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
function parse(def) {
  for (const d of [def, def && def.backDef].filter(Boolean)) for (const rec of d.triggers || []) {
    const tr = rec.a && rec.a.trigger;
    if (!tr || rec.keyword) continue;
    if (FILED.has(tr.event) && HEAD.test(RC.headOf(rec.a.text, d))) rec.a.trigger = Object.assign({}, tr, { event: 'investigates', subject: null });
    if (EVENTS.has(rec.a.trigger.event)) read(rec, d);
  }
}
function fits(G, rd, evt) {
  if (evt.controller === 'opp') return false;
  if (rd.first) { const k = G.table ? G.table.turnId() : G.turnKey; if (evt.nth !== 1 || evt.turn !== k) return false; }
  return true;
}
function synth(g, src, rec) {
  const rd = read(rec, src.def);
  if (rd.unread) return null;
  return { h: g, ev: 'investigates', payload: { controller: 'you', nth: 1, turn: g.table ? g.table.turnId() : g.turnKey } };
}
module.exports = { read, parse, fits, synth, readHead, EVENTS, HEAD };
