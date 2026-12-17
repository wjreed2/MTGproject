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
const FOUGHT = /^if (?:this creature|this vehicle|~) attacked or blocked this combat$/;   // (T326: "this Vehicle", Daredevil Dragster)
function readEoc(rec) {
  const tr = rec.a.trigger, l = lc(String(rec.a.text || '').split('\n')[0]).replace(/\([^)]*\)/g, '').trim().replace(/^[a-z' -]+ \u2014 /, '');   // T186: an ability word ("Raid — ") is not the head
  // T186: "at end of combat on your turn" (Rose, Cutthroat Raider): only the combat of your own turn (rd.yours)
  const m = /^at (?:the )?end of combat( on your turn)?(?:, (if [^,]+))?,/.exec(l);   // ("at the end of combat on your turn", Sidequest: Play Blitzball)
  if (!m) return /^when /.test(l) ? { unread: l.split(',')[0], foreign: true } : { unread: l.split(',')[0].slice(0, 120) };
  const rd = { hear: 'end_combat', fought: false, yours: !!m[1] };
  const c = lc(tr.condition && tr.condition.text).trim().replace(/[.,]$/, '');
  if (m[2] && !FOUGHT.test(m[2])) {
    // T186: another intervening if ("if you attacked this turn") that the data holds as the trigger's own read condition: the
    // general trigger-condition path checks it as it triggers and as it resolves (603.4; a condition it cannot read records a gap
    // there, and the condition reader's own words:condition part holds the card back); condRead stays false for that
    if (c === m[2] || c === 'at end of combat, ' + m[2]) return rd;   // (T326 Kytheon: the data's condition holds the head too)
    return { unread: m[2] };
  }
  if (m[2]) rd.fought = true;
  if (c && !(c === 'at end of combat' || c === 'at end of combat, ' + (m[2] || '') || (m[2] && c === m[2]))) return { unread: 'condition: ' + c };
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
// T186: the data files some "At end of combat ..." heads under end_step (Rose, Cutthroat Raider's "Raid — At end of combat on your
// turn, ..."): an end-of-combat head is this event (511.1), never the end step's; re-filed here before either reader reads it
const EOC_HEAD = /^(?:[a-z' -]+ \u2014 )?at (?:the )?end of combat\b/;
function parse(def) {
  for (const d of [def, def && def.backDef, def && def.frontDef].filter(Boolean)) for (const rec of d.triggers || []) {
    const tr = rec.a && rec.a.trigger;
    // (T326 Daredevil Dragster: also filed under begin_combat)
    if (tr && (tr.event === 'end_step' || tr.event === 'begin_combat') && !rec.keyword && EOC_HEAD.test(lc(String(rec.a.text || '').split('\n')[0]).trim())) { tr.event = 'turn_ends'; if (tr.rdStep) delete tr.rdStep; }
  }
  for (const rec of (def && def.triggers) || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event) && !rec.keyword) read(rec);
}
/** "if this creature attacked or blocked this combat" (the combat the event ends: evt.fought holds its attackers and blockers);
 *  "on your turn": the combat of the turn of the player who controls the source (g) */
function fought(rd, evt, src, g) { if (rd.yours && g && g.table && g.table.active !== g) return false; return !rd.fought || !!(evt && evt.fought && evt.fought.includes(src)); }
function synth(g, src, rec) { const rd = read(rec); return rd.unread ? null : { h: g, ev: 'end_combat', payload: { controller: 'you', fought: [src] } }; }
module.exports = { read, parse, fought, synth, readEoc, EVENTS };
