'use strict';
// P31f trigger:turn_ends. The data files "At end of combat" heads here (and the state trigger "When there are no creatures on
// the battlefield", Porphyry Nodes: kept unread, a 603.8 state trigger filed under the wrong event). Read here, once, into
// rec.a.trigger.rdEoc; Game#_emit decides from those fields only. The event: Game#combatPhase emits end_combat as the end of
// combat step begins (511.1), before the creatures stop being attacking / blocking creatures (511.3); every seat hears it
// (forwarded): "at end of combat" triggers in every player's combat.
//   rd = { hear: 'end_combat', fought: "if this creature attacked or blocked this combat" (an intervening if, 603.4: checked as
//          it triggers and as it resolves, Game#eocFought) } | { unread, foreign }
const lc = s => String(s || '').toLowerCase();
const EVENTS = new Set(['turn_ends']);
const FOUGHT = /^if (?:this creature|~) attacked or blocked this combat$/;
function readEoc(rec) {
  const tr = rec.a.trigger, l = lc(String(rec.a.text || '').split('\n')[0]).replace(/\([^)]*\)/g, '').trim();
  const m = /^at end of combat(?:, (if [^,]+))?,/.exec(l);
  if (!m) return /^when /.test(l) ? { unread: l.split(',')[0], foreign: true } : { unread: l.split(',')[0].slice(0, 120) };
  const rd = { hear: 'end_combat', fought: false };
  if (m[1]) { if (!FOUGHT.test(m[1])) return { unread: m[1] }; rd.fought = true; }
  const c = lc(tr.condition && tr.condition.text).trim().replace(/[.,]$/, '');
  if (c && !(c === 'at end of combat' || c === 'at end of combat, ' + (m[1] || '') || (m[1] && c === m[1]))) return { unread: 'condition: ' + c };
  rd.condRead = true;
  return rd;
}
function read(rec) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdEoc && tr.rdEoc.key === key) return tr.rdEoc;
  const rd = readEoc(rec);
  Object.defineProperty(rd, 'key', { value: key, enumerable: false });
  Object.defineProperty(tr, 'rdEoc', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
function parse(def) { for (const rec of (def && def.triggers) || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event) && !rec.keyword) read(rec); }
/** "if this creature attacked or blocked this combat" (the combat the event ends: evt.fought holds its attackers and blockers) */
function fought(rd, evt, src) { return !rd.fought || !!(evt && evt.fought && evt.fought.includes(src)); }
function synth(g, src, rec) { const rd = read(rec); return rd.unread ? null : { h: g, ev: 'end_combat', payload: { controller: 'you', fought: [src] } }; }
module.exports = { read, parse, fought, synth, readEoc, EVENTS };
