'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// P31e trigger:becomes_monstrous. "When this creature becomes monstrous", "when <its name> becomes monstrous", "when this
// creature enters or becomes monstrous" (read/monstrosity.js gives the enters half its own record). Read once into
// rec.a.trigger.rdMon; Game#_emit decides from it only: the event is the source itself becoming monstrous (OPS.monstrosity
// emits becomes_monstrous on its controller, once: a monstrous permanent never becomes monstrous again, 701.37a), and the
// trigger's X is the monstrosity X (701.37b, Game#_triggerCtx).
//   rd = { self: true } | { unread: '<words>' }
const lc = s => String(s || '').toLowerCase();
const EVENTS = new Set(['becomes_monstrous']);
function names(def) {
  const out = new Set();
  for (const n of [def && def.name, def && def.frontName, def && def.copyName].concat(String((def && def.name) || '').split(' // '))) { if (!n) continue; const l = lc(n).trim(); out.add(l); out.add(l.split(',')[0].trim()); out.add(l.split(' the ')[0].trim()); }
  return [...out].filter(x => x.length > 2);
}
function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '');
  if (tr.rdMon && tr.rdMon.key === key) return tr.rdMon;
  const l = lc(String(rec.a.text || '').split('\n')[0]).replace(MN.HEAD, MN.cut);
  const m = /^when (.+?) (?:enters or )?becomes monstrous,/.exec(l);
  const rd = m && (m[1] === 'this creature' || m[1] === '~' || names(def).includes(m[1])) ? { self: true } : { unread: (m ? m[0] : l).slice(0, 120) };
  Object.defineProperty(rd, 'key', { value: key, enumerable: false });
  Object.defineProperty(tr, 'rdMon', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
function parse(def) { for (const rec of (def && def.triggers) || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event) && !rec.keyword) read(rec, def); }
function fits(G, rd, evt, src) { return !!rd.self && evt.obj === src && evt.controller !== 'opp'; }
module.exports = { read, parse, fits, EVENTS };
