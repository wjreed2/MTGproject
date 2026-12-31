'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// P31e trigger:searches_library. "Whenever an opponent searches their library" (701.23): read once into
// rec.a.trigger.rdSrch; Game#_emit decides from it only. The event: OPS.search_library emits searches_library on the
// searching player; other seats hear it forwarded as an opponent's.
//   rd = { whose: 'opp' | 'you' | 'any' } | { unread: '<words>' }
const lc = s => String(s || '').toLowerCase();
const EVENTS = new Set(['searches_library']);
function read(rec) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '');
  if (tr.rdSrch && tr.rdSrch.key === key) return tr.rdSrch;
  const l = lc(key.split('\n')[0]).replace(MN.HEAD, MN.cut);
  const m = /^whenever (an opponent|a player|you) search(?:es)? (?:their|your) library,/.exec(l);
  // T326: a spell's "when you search your library this way, …" (Prishe's Wanderings): a reflexive trigger of its own search
  // (603.12): OPS.search_library queues it; never heard as an event
  const tw = !m && /^when you search your library this way,/.test(l);
  const rd = m ? { whose: m[1] === 'you' ? 'you' : m[1] === 'a player' ? 'any' : 'opp' } : tw ? { whose: 'you', thisWay: true } : { unread: l.slice(0, 120) };
  Object.defineProperty(rd, 'key', { value: key, enumerable: false });
  Object.defineProperty(tr, 'rdSrch', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
function parse(def) { for (const rec of (def && def.triggers) || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event) && !rec.keyword) read(rec); }
function fits(G, rd, evt) { if (evt.own === false) return false; return rd.whose === 'any' || (rd.whose === 'opp' ? evt.controller === 'opp' : evt.controller !== 'opp'); }
module.exports = { read, parse, fits, EVENTS };
