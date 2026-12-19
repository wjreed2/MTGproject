'use strict';
// P31e trigger:main_phase / trigger:turn_begins. "At the beginning of your first main phase", "at the beginning of your second
// main phase", "at the beginning of each of your postcombat main phases", "at the beginning of each player's first main phase",
// "at the beginning of each of your main phases", "at the beginning of each of enchanted player's postcombat main phases".
// The card data files these heads under main_phase or turn_begins (the start of the turn, which is not a main phase); both
// are read here, once, into fields on the trigger (rec.a.trigger.rdMain), and Game#_emit decides from those fields only (fits()).
// The events: Game#takeTurn emits precombat_main at the start of the first main phase and postcombat_main at the start of
// each later main phase with evt.mainNth (2 = the second main phase, 505.1a); other seats hear them forwarded as an opponent's.
//
//   rd = {
//     hear      ['precombat_main'] | ['postcombat_main'] | both ("each of your main phases")
//     which     'first' | 'second' (the second main phase only) | 'post' (every postcombat main phase) | 'any'
//     whose     'you' | 'each' | 'opp' | 'enchanted_player' ... (read/trigger_phase.js whoseOf)
//     cond      the intervening "if" (603.4) left after the head's restatement: checked on trigger and on resolution
//     condRead  the data's trigger condition only restates the head
//     unread    the words not understood: the trigger never fires and Game#skip records the gap
//   }
const lc = s => String(s || '').toLowerCase();
const EVENTS = new Set(['main_phase', 'turn_begins']);
const { whoseOf, activeOf } = require('./trigger_phase');

const PH = '(first|precombat|second|postcombat)?\\s*main phases?';
function readHead(text) {
  let cl = null;
  for (const l of String(text || '').split('\n')) {
    const m = /^(?:[^—|\n]*[—|]\s*)?(?:when [^,]*? and )?at the beginning of ([^,.]+)/i.exec(l.trim());
    if (m) { cl = lc(m[1]).trim().replace(/\s+/g, ' '); break; }
  }
  if (cl == null) return { unread: lc(text).replace(/^[^—]*—\s*/, '').slice(0, 120) || '(no text)' };
  let m, w = null, k = null;
  if ((m = new RegExp('^each of (.+?) ' + PH + '$').exec(cl))) { w = whoseOf(m[1]); k = m[2] || ''; }
  else if ((m = new RegExp('^each ' + PH + '$').exec(cl))) { w = 'each'; k = m[1] || ''; }
  else if ((m = new RegExp('^(.+?) ' + PH + '$').exec(cl))) { w = whoseOf(m[1]); k = m[2] || ''; if (!k) w = null; }
  if (!w) return { unread: 'at the beginning of ' + cl };
  const which = k === 'first' || k === 'precombat' ? 'first' : k === 'second' ? 'second' : k === 'postcombat' ? 'post' : 'any';
  const rd = { which, whose: w, hear: which === 'first' ? ['precombat_main'] : which === 'any' ? ['precombat_main', 'postcombat_main'] : ['postcombat_main'] };
  Object.defineProperty(rd, 'head', { value: 'at the beginning of ' + cl, enumerable: false, configurable: true });
  return rd;
}
/** The data's condition: the head restated (any tail of it), then perhaps ", if …". Returns { restated, ifText } or null. */
function splitCond(c, head) {
  let s = lc(c).trim().replace(/[.]$/, '');
  if (!s) return { restated: true, ifText: null };
  let rest = s;
  const i = s.search(/(?:^|,\s*)if\b/);
  const pre = i < 0 ? s : s.slice(0, i).replace(/,\s*$/, '').trim();
  rest = i < 0 ? '' : s.slice(i).replace(/^,\s*/, '');
  if (pre && !(lc(head).endsWith(pre) || lc(head).includes(pre))) return null;
  return { restated: !rest, ifText: rest ? String(c).trim().replace(/[.]$/, '').slice(i).replace(/^,\s*/, '') : null };
}
function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdMain && tr.rdMain.key === key) return tr.rdMain;
  // "Untap each creature you control … during each other player's untap step" filed as a turn_begins trigger: a static rule
  // (502.3) that read/untap.js moves to the statics (Game#_othersUntap): not a trigger at all
  // T326 (Chancellor of the Tangle): "You may reveal this card from your opening hand. If you do, at the beginning of your first
  // main phase of the game, …": a delayed trigger made before the game (Game#openingHandActions rd.opening, g.atMain), never a
  // main phase trigger of its own (it hears nothing); the data's condition is the head itself
  if (/^you may reveal this card from your opening hand\. if you do, at the beginning of your first main phase of the game, /i.test(String(rec.a.text || '').trim())) {
    const rd = { opening: true, hear: [], whose: 'you', condRead: true };
    Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
    Object.defineProperty(tr, 'rdMain', { value: rd, enumerable: false, configurable: true, writable: true });
    return rd;
  }
  const rd = /^untap [^.]* during each other player's untap step\.?$/i.test(String(rec.a.text || '').trim()) ? { staticRule: true } : readHead(rec.a.text);
  let c = tr.condition && tr.condition.text;
  // T326: a Siege's mode record ("• Khans — At the beginning of each of your main phases, …", Frontier Siege): the data's
  // "Khans chosen; <the head restated> (precombat and postcombat)" — the mode is Game's (obj.chosenMode, its "Khans —" label)
  { const lab = /^\s*(?:•\s*)?([a-z][a-z ]*?) —/i.exec(rec.a.text || ''), m = c && /^([a-z]+) (?:was |is )?chosen;\s*(.+)$/i.exec(c);
    if (lab && m && lc(lab[1]) === lc(m[1])) c = m[2].replace(/\s*\((?:precombat and postcombat|precombat or postcombat)\)\s*$/i, ''); }
  if (!rd.unread && !rd.staticRule) {
    const sp = splitCond(c, rd.head);
    if (!sp) rd.unread = 'condition: ' + lc(c);
    else if (sp.ifText) { if (require('./branch').isRead({ text: sp.ifText })) rd.cond = { text: sp.ifText }; else rd.unread = 'condition: ' + lc(sp.ifText); }
    else rd.condRead = true;
  }
  Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
  Object.defineProperty(tr, 'rdMain', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
function parse(def) {
  for (const d of [def, def && def.backDef, def && def.frontDef].filter(Boolean)) for (const rec of d.triggers || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event) && !rec.keyword) read(rec, d);
}
/** The condition Game checks on trigger and on resolution (603.4): the "if" part, or none. */
function condOf(rec) { const rd = rec && rec.a && rec.a.trigger && rec.a.trigger.rdMain; return rd && !rd.unread ? (rd.cond || null) : undefined; }

// ---------------------------------------------------------------------------------------------------- deciding (fields only)
function fits(G, rd, evt, src, event) {
  if (!rd.hear.includes(event)) return false;
  if (rd.which === 'second' && event === 'postcombat_main' && (evt.mainNth || 2) !== 2) return false;
  const A = activeOf(G, evt);
  if (!A) return false;
  switch (rd.whose) {
    case 'you': return A === G;
    case 'opp': return A !== G;
    case 'each': return true;
    case 'enchanted_player': return !!src.enchantsPlayer && src.enchantsPlayer === A;
    default: return false;
  }
}
/** The card pass: the event that sets the trigger off on its controller's turn. */
function synthEvent(rec, def) { const rd = read(rec, def); return rd.unread || rd.staticRule ? null : rd.hear[0]; }

module.exports = { read, parse, fits, condOf, synthEvent, readHead, EVENTS };
