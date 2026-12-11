'use strict';
// P31g trigger:state_trigger. The card data files under "state_trigger" the real state triggers of 603.8 ("When you control
// no Islands, sacrifice this creature") and many heads it had no event for. Read here, once, into rec.a.trigger.rdState;
// Game decides from those fields only:
//   { form: 'state' }                         a 603.8 state trigger: state-triggers.js turns the state into a test, checked by
//                                             Game#stateTriggers after every state-based-action check (never heard by _emit)
//   { form: 'eoc', hear: 'end_combat', fought }  "At end of combat[, if this creature attacked or blocked this combat]" (the
//                                             turn_ends reader's reading: Game#combatPhase emits end_combat, 511.1)
//   { form: 'daynight', hear: 'daynight', to }  "Whenever day becomes night or night becomes day" (to null: either change);
//                                             the data sometimes splits the pair into one record per direction (Brimstone
//                                             Vandal): each record then hears only its own change (to 'night' / 'day')
//   { form: 'room', hear: 'room_unlocked' }   Eerie's "and whenever you fully unlock a Room" (Game#unlock)
//   { unread, foreign: true }                 every other head (coin flips, dice, the Ring, monarch, dungeons, Attractions,
//                                             stickers, phasing, unattach, lose control, cumulative upkeep, ...): the lock
//                                             gives the card words:trigger:state_trigger; Game keeps the old path (aliasOf)
const ST = require('../state-triggers');
const EOC = require('./trigger_turn_ends');
const AWB = require('./trigger_gains_ability_word_bonus');
const lc = s => String(s || '').toLowerCase();
const EVENTS = new Set(['state_trigger']);

function readState(rec, def) {
  const a = rec.a, tr = a.trigger, t = lc(String(a.text || '').split('\n')[0]).replace(/\([^)]*\)/g, '').trim();
  const cond = lc(tr.condition && tr.condition.text).trim().replace(/[.,]$/, '');
  if (ST.read(rec, def || { name: '' })) return ST.condRead(rec) ? { form: 'state', hear: null, condRead: true } : { unread: 'condition: ' + cond, foreign: true };
  if (/^at end of combat\b/.test(t)) { const r = EOC.readEoc(rec); return r.unread ? { unread: r.unread, foreign: true } : Object.assign({ form: 'eoc' }, r); }
  if (/^whenever day becomes night or night becomes day, /.test(t)) {
    if (!cond || /^(?:whenever )?day becomes night or night becomes day$/.test(cond)) return { form: 'daynight', hear: 'daynight', to: null, condRead: true };
    if (/^(?:whenever )?day becomes night$/.test(cond)) return { form: 'daynight', hear: 'daynight', to: 'night', condRead: true };
    if (/^(?:whenever )?night becomes day$/.test(cond)) return { form: 'daynight', hear: 'daynight', to: 'day', condRead: true };
    return { unread: 'condition: ' + cond, foreign: true };
  }
  if (AWB.unlocksRoom(rec)) return { form: 'room', hear: 'room_unlocked', condRead: true };
  return { unread: t.split(',')[0].slice(0, 120), foreign: true };
}
function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdState && tr.rdState.key === key) return tr.rdState;
  const rd = readState(rec, def);
  Object.defineProperty(rd, 'key', { value: key, enumerable: false });
  try { Object.defineProperty(tr, 'rdState', { value: rd, enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
  return rd;
}
function parse(def) { for (const rec of (def && def.triggers) || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event) && !rec.keyword) read(rec, def); }
/** Whether the event fits the reading (the event's name already matched rd.hear). */
function fits(g, rd, evt, src) {
  if (rd.form === 'eoc') return EOC.fought(rd, evt, src);
  if (rd.form === 'daynight') return !rd.to || (evt && evt.to === rd.to);
  if (rd.form === 'room') return !!evt && evt.controller !== 'opp';
  return false;
}
function synth(g, src, rec) {
  const rd = read(rec, src.def);
  if (rd.unread) return null;
  if (rd.form === 'eoc') return { h: g, ev: 'end_combat', payload: { controller: 'you', fought: [src] } };
  if (rd.form === 'daynight') return { h: g, ev: 'daynight', payload: { to: rd.to || 'night' } };
  return null;
}
module.exports = { read, parse, fits, synth, EVENTS };
