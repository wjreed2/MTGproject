'use strict';
// T227 trigger:counter_removed. "Whenever a time counter is removed from this card while it's exiled" (suspend cards: Dinosaurs
// on a Spaceship, Aeon Chronicler), "whenever you remove a time counter from this card while it's exiled" (Watcher of Hours),
// "whenever a +1/+1 counter is removed from this creature" (Protean Hydra), "whenever one or more loyalty counters are removed
// from Chandra" (Chandra, Fire Artisan), "whenever one or more time counters are removed from this enchantment" (Regenerations
// Restored). The data files these heads under counter_placed or state_trigger; parse() files them under counter_removed, read
// once into rec.a.trigger.rdRem; Game#_emit decides from those fields only (fits()). The event: Game#counterCheck (with the
// state-based actions) compares each permanent's and exiled card's counters with the ones it last saw on that same object
// (o.ctrSeen, kept per zone change: an object that changed zones is new, 400.7) and emits counter_removed on its controller
// (its owner in exile) once per kind that went down, evt.amount = how many.
//   rd = { kind: '+1/+1' | 'time' | 'loyalty' | null, each: a counter (once per counter) | false ("one or more": once),
//          zone: 'exile' ("while it's exiled") | 'battlefield' } | { unread }
const lc = s => String(s || '').toLowerCase();
const EVENTS = new Set(['counter_removed']);
const FILED = new Set(['counter_placed', 'state_trigger']);
function headOf(text, def) {
  let l = lc(String(text || '').split('\n')[0]).replace(/\([^)]*\)/g, '').trim();
  for (const n of [def && def.name, def && def.frontName, def && def.name && String(def.name).split(/,| \/\/ /)[0]].filter(Boolean)) if (String(n).length > 2) l = l.split(lc(n)).join('~');
  const m = /^((?:whenever|when) [^,.]*)/.exec(l);
  return m ? m[1].trim() : l.slice(0, 120);
}
const HEAD = /^whenever (?:(?:one or more|an?) [^,.]*counters? (?:is|are) removed from|you remove an? [^,.]*counter from)\b|^when you remove the last [a-z+\/0-9-]+ counter from\b/;
const SELF = '(?:this card|this creature|this permanent|this enchantment|this artifact|~)';
function readHead(h) {
  let m = new RegExp('^whenever (one or more|an?) (\\+1/\\+1|time|loyalty|[a-z]+) counters? (?:is|are) removed from ' + SELF + "( while it's exiled)?$").exec(h);
  if (!m) { m = new RegExp('^whenever you remove (an?) (\\+1/\\+1|time|[a-z]+) counter from ' + SELF + "( while it's exiled)?$").exec(h); }
  // T326 (Divine Intervention): "When you remove the last intervention counter from this enchantment": the removal that leaves none (fits)
  if (!m) { const l = new RegExp('^when you remove the last (\\+1/\\+1|[a-z]+) counter from ' + SELF + '$').exec(h); if (l) return { kind: l[1], each: false, zone: 'battlefield', last: true }; }
  if (!m || m[2] === 'counter') return { unread: h };
  return { kind: m[2], each: m[1] !== 'one or more', zone: m[3] ? 'exile' : 'battlefield' };
}
function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdRem && tr.rdRem.key === key) return tr.rdRem;
  const h = headOf(rec.a.text, def);
  const rd = readHead(h);
  // the data's condition restates the head ("while it's exiled", "Whenever a +1/+1 counter is removed from this creature")
  const c = lc(tr.condition && tr.condition.text).trim().replace(/[.,]$/, '');
  if (!rd.unread && c) {
    const c2 = headOf(c, def);
    if (h.includes(c) || h === c2 || h.includes(c2) || (c === "while it's exiled" && rd.zone === 'exile') || h.includes(c.replace(/^(?:whenever|when) /, ''))) rd.condRead = true;
    else rd.unread = 'condition: ' + c;
  }
  Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
  Object.defineProperty(tr, 'rdRem', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
/** Counter-removed heads the data filed under another event become counter_removed; every one is read. */
function parse(def) {
  for (const d of [def, def && def.backDef].filter(Boolean)) for (const rec of d.triggers || []) {
    const tr = rec.a && rec.a.trigger;
    if (!tr || rec.keyword) continue;
    if (FILED.has(tr.event) && HEAD.test(headOf(rec.a.text, d))) rec.a.trigger = Object.assign({}, tr, { event: 'counter_removed', subject: null });
    if (EVENTS.has(rec.a.trigger.event)) read(rec, d);
  }
}
function fits(G, rd, evt, src) {
  if (evt.controller === 'opp' || evt.obj !== src) return false;
  if (src.zone !== rd.zone) return false;
  if (rd.kind && lc(evt.kind) !== rd.kind) return false;
  if (rd.last && ((src.counters || {})[rd.kind] || 0) > 0) return false;   // (T326: "the last": none of that kind left)
  return evt.amount > 0;
}
/** How many times one event sets it off: "a time counter is removed" once per counter. */
function times(rd, evt) { return rd.each ? Math.max(1, evt.amount || 1) : 1; }
/** The card pass: one counter of the kind removed from the card where the head says. */
function synth(g, src, rec) {
  const rd = read(rec, src.def);
  if (rd.unread || src.zone !== rd.zone) return null;
  return { h: g, ev: 'counter_removed', payload: { obj: src, kind: rd.kind || '+1/+1', amount: 1, controller: 'you' } };
}
module.exports = { read, parse, fits, times, synth, readHead, headOf, EVENTS, HEAD };
