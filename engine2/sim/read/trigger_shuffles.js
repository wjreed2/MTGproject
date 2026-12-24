'use strict';
// P31f trigger:shuffles. "Whenever an opponent shuffles their library", "whenever a spell or ability causes a player to shuffle
// their library", "… causes its controller to shuffle their library" (701.24). Read here, once, into rec.a.trigger.rdShuf;
// Game#_emit decides from those fields only. The event: Game#shuffle emits shuffles when a player's library is shuffled while
// a spell or ability resolves (Table#resolving), evt.byOwn: that spell or ability is the shuffling player's own; other seats
// hear it forwarded as an opponent's.
//   rd = { whose: 'opp' | 'you' | 'any', own: "causes its controller to shuffle" } | { unread }
const lc = s => String(s || '').toLowerCase();
const EVENTS = new Set(['shuffles']);
function headOf(text) {
  const l = lc(String(text || '').split('\n')[0]).replace(/\([^)]*\)/g, '').trim();
  const m = /^((?:whenever|when) [^,.]*)/.exec(l);
  return m ? m[1].trim() : l.slice(0, 120);
}
function read(rec) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdShuf && tr.rdShuf.key === key) return tr.rdShuf;
  const h = headOf(rec.a.text);
  let m, rd;
  if ((m = /^whenever (an opponent|a player|you) shuffles? (?:their|your) library$/.exec(h))) rd = { whose: m[1] === 'you' ? 'you' : m[1] === 'a player' ? 'any' : 'opp', own: false };
  else if ((m = /^whenever a spell or ability causes (a player|its controller|an opponent|you) to shuffle (?:their|your) library$/.exec(h))) rd = { whose: m[1] === 'you' ? 'you' : m[1] === 'an opponent' ? 'opp' : 'any', own: m[1] === 'its controller' };
  else rd = { unread: h };
  const c = lc(tr.condition && tr.condition.text).trim().replace(/[.,]$/, '').replace(/^(?:whenever|when) /, '');
  if (!rd.unread && c && !h.includes(c)) rd.unread = 'condition: ' + c;
  else if (!rd.unread && c) rd.condRead = true;
  Object.defineProperty(rd, 'key', { value: key, enumerable: false });
  Object.defineProperty(tr, 'rdShuf', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
function parse(def) { for (const rec of (def && def.triggers) || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event) && !rec.keyword) read(rec); }
function fits(G, rd, evt) {
  if (rd.whose === 'you' ? evt.controller === 'opp' : rd.whose === 'opp' ? evt.controller !== 'opp' : false) return false;
  if (rd.own && !evt.byOwn) return false;
  return true;
}
function synth(g, src, rec) {
  const rd = read(rec);
  if (rd.unread) return null;
  const h = rd.whose === 'opp' ? ((g.opps.find(p => p.game && !p.game.eliminated) || {}).game || null) : g;
  return h ? { h, ev: 'shuffles', payload: { controller: 'you', byOwn: true } } : null;
}
module.exports = { read, parse, fits, synth, EVENTS };
