'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// P31e trigger:plotted. "When this card becomes plotted" (702.170): read once into rec.a.trigger.rdPlot; Game#_emit decides
// from it only: Game#plot emits plotted on the card's owner as the card in exile becomes plotted; the card itself triggers,
// from exile.  rd = { self: true } | { unread: '<words>' }
const lc = s => String(s || '').toLowerCase();
const EVENTS = new Set(['plotted']);
function read(rec) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '');
  if (tr.rdPlot && tr.rdPlot.key === key) return tr.rdPlot;
  const l = lc(key.split('\n')[0]).replace(MN.HEAD, MN.cut);
  const rd = /^when this card becomes plotted,/.test(l) ? { self: true } : { unread: l.slice(0, 120) };
  Object.defineProperty(rd, 'key', { value: key, enumerable: false });
  Object.defineProperty(tr, 'rdPlot', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
function parse(def) { for (const rec of (def && def.triggers) || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event) && !rec.keyword) read(rec); }
function fits(G, rd, evt, src) { return !!rd.self && evt.obj === src && src.zone === 'exile' && evt.controller !== 'opp'; }
module.exports = { read, parse, fits, EVENTS };
