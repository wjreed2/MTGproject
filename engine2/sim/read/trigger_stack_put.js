'use strict';
// T326 trigger:stack_put. "Whenever a spell or ability is put onto the stack[, if it has a single target]" (Grip of Chaos): every
// spell (cast or copied) and every activated or triggered ability as it is put onto the stack (mana abilities never are, 605.3b).
// cards.js files the data's two records (a cast trigger and an activation trigger) as one stack_put trigger. Read here, once, into
// rec.a.trigger.rdStack; Game#_emit decides from those fields only. The event: Table#push and Table#collect emit stack_put to
// every living seat once the item is on the stack with its targets chosen (evt.item; controller 'you' for the item's own seat).
//   rd = { single: "if it has a single target" (603.4: checked as it triggers, and again as it resolves) } | { unread }
const lc = s => String(s || '').toLowerCase();
const EVENTS = new Set(['stack_put']);
function headOf(text) {
  const l = lc(String(text || '').split('\n')[0]).replace(/\([^)]*\)/g, '').trim();
  const m = /^((?:whenever|when) [^,.]*)/.exec(l);
  return m ? m[1].trim() : l.slice(0, 120);
}
function read(rec) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdStack && tr.rdStack.key === key) return tr.rdStack;
  const h = headOf(rec.a.text);
  let rd = /^whenever a spell or ability is put onto the stack$/.test(h) ? { single: false } : { unread: h };
  const c = lc(tr.condition && tr.condition.text).trim().replace(/[.,]$/, '');
  if (!rd.unread && c) { if (c === 'if it has a single target') { rd.single = true; rd.condRead = true; } else rd.unread = 'condition: ' + c; }
  Object.defineProperty(rd, 'key', { value: key, enumerable: false });
  Object.defineProperty(tr, 'rdStack', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
function parse(def) { for (const rec of (def && def.triggers) || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event) && !rec.keyword) read(rec); }
/** One target exactly (objects and players), as effects.js counts a stack item's targets. */
function singleTarget(it) { return !!it && require('../effects').targetCount(it) === 1; }
function fits(G, rd, evt) {
  const it = evt && evt.item;
  if (!it || !G.table || !G.table.stack.includes(it)) return false;
  if (rd.single && !singleTarget(it)) return false;
  return true;
}
function synth(g) { return null; }
module.exports = { read, parse, fits, synth, singleTarget, EVENTS };
