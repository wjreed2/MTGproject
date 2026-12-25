'use strict';
// P31e trigger:counter_placed. Every wording decision about WHEN a counter trigger fires ("whenever one or more +1/+1 counters
// are put on this creature", "whenever you put one or more counters on a creature you don't control", "whenever a +1/+1
// counter is put on this creature", "when the fourth plan counter is put on this enchantment", "whenever an opponent puts one
// or more counters on a creature they control", "whenever you proliferate") is read here, once, into fields on the trigger
// (rec.a.trigger.rdCtr); Game#_emit decides from those fields only (fits()). The event: Game#putCounters emits counter_placed
// on the permanent's controller once per kind of counter put in one event (122.6), with evt.amount, evt.first (the event's
// first kind) and evt.by (the Game of the player who put them); other seats hear it forwarded as an opponent's.
//
//   rd = {
//     hear      'counter_placed' | 'proliferated' | 'energy' (T159: "whenever you get one or more {E}"; yourTurn: "during your turn") | ("whenever you proliferate": effects.js emits it on the proliferating seat)
//     kind      the counter kind named ('+1/+1', '-1/-1', 'loyalty', 'time', 'plan' ...) or null (any kind)
//     each      "a +1/+1 counter is put": once per counter (the amount), not once per event
//     reach     "the fourth plan counter is put on this": only the event that takes the count from below N to N or more
//     who       'you' | 'opp' | null: who put them ("you put", "an opponent puts")
//     self      on this permanent (its name, a short form of it, "this creature")
//     subj      { alts, adj, whose } (read/trigger_etb.js readFilter): the permanent they were put on; whose 'they' = the putter's
//     first     'turn': the first such event on that permanent this turn
//     condRead  the data's trigger condition only restates the head
//     unread    the words not understood: the trigger never fires and Game#skip records the gap
//   }
const lc = s => String(s || '').toLowerCase();
const EVENTS = new Set(['counter_placed']);
const ORD = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, twelfth: 12 };
let TE = null;

function nameForms(def) {
  const out = new Set();
  for (const n of [def && def.name, def && def.frontName, def && def.faceName, def && def.copyName].concat(String((def && def.name) || '').split(' // '))) {
    if (!n) continue; const l = lc(n).trim(); if (!l) continue;
    out.add(l); out.add(l.split(',')[0].trim()); out.add(l.split(' of ')[0].trim()); out.add(l.split(' the ')[0].trim()); out.add(l.split(' and ')[0].trim());
  }
  return [...out].filter(x => x.length > 2);
}
function headOf(text, def) {
  let l0 = String(text || '').split('\n')[0];
  // (mix12 U.S.S. Enterprise-D, Galaxy-Class: "are put on U.S.S. Enterprise-D for the first time each turn": a name with full stops
  // in it is the card itself (~), or the head would end at its first stop)
  for (const n of [def && def.name, def && def.frontName, def && def.copyName].filter(x => x && x.includes('.'))) for (const f of [n, n.split(',')[0].trim()]) if (f.includes('.')) l0 = l0.split(f).join('~');
  // (T243: a reminder in parentheses inside the head, "whenever you get one or more {E} (energy counters)", Fabrication Module,
  // is not part of it)
  const l = lc(l0).trim().replace(/^[^—]*—\s*/, (m) => (/\bwhen(?:ever)?\b/.test(m) ? m : '')).replace(/\s*\([^)]*\)/g, '');
  // the head ends at the comma that does not continue a list ("a Goblin, Orc, or Army you control, ~ deals ...")
  const m = /^(?:whenever|when) ([^.]*?)(?:, (?![a-z-]+(?:,| or ))(?!or [a-z-]+ )|\.|$)/.exec(l);
  return m ? m[1].trim() : null;
}
const KIND = '(\\+1\\/\\+1|-1\\/-1|[a-z]+)';
function readSubj(s, def, rd) {
  if (/^(?:this (?:creature|permanent|artifact|enchantment|land|planeswalker)|it|~)$/.test(s) || nameForms(def).includes(s)) { rd.self = true; return true; }
  let w = s.replace(/^one or more /, 'a ').replace(/^another /, 'a other ');
  if (/\bthey control$/.test(w)) { if (rd.who !== 'opp') return false; w = w.replace(/\s+they control$/, ''); rd.theirOwn = true; }
  if (!TE) TE = require('./trigger_etb');
  const f = TE.readFilter(w.replace(/^(?:a|an) /, ''));
  if (f.unread) return false;
  rd.subj = f;
  return true;
}
// heads of other events the data files under counter_placed: not this part's; Game keeps its older path for them (rd.foreign),
// and the lock keeps the card unverified (unread)
const FOREIGN = /^(?:you get\b|.*\bremoved?\b|.*\bremove\b|this creature evolves|.*\bsticker\b|you win a coin flip|you roll\b|the ring tempts you|you put one or more counters on a permanent or player|.+ (?:has|have) (?:no|\w+ or (?:more|fewer)) [^ ]+ counters on (?:it|him|her|them)$|there are \S+ or more [^ ]+ counters on .+|you control no permanents with [^ ]+ counters on them)/;   // the last three: state triggers (603.8)
function readHead(h, def) {
  if (!h) return { unread: '(no head)' };
  // T159: "whenever you get one or more {E} [during your turn]" (Aether Revolt, Brotherhood Scribe): energy is a player's counter
  // (122.1); Game#givePlayerCounter emits 'energy' on the seat that got it with evt.amount (that much)
  { const em = /^you get one or more \{e\}( during your turn)?$/.exec(h); if (em) return Object.assign({ hear: 'energy', who: 'you' }, em[1] ? { yourTurn: true } : {}); }
  // T175: "Whenever you put one or more counters on a permanent or player" (All Will Be One): once per counter event on a
  // permanent (counter_placed, put by this player) and once per player-counter event (Game#givePlayerCounter emits
  // 'player_counter' on the seat that put them), evt.amount the counters put
  if (/^you put one or more counters on a permanent or player$/.test(h)) return { hear: 'counter_placed', who: 'you', kind: null, orPlayer: true };
  if (FOREIGN.test(h)) return { unread: h, foreign: true };
  if (/^you proliferate$/.test(h)) return { hear: 'proliferated', who: 'you' };
  let m, rd = { hear: 'counter_placed', kind: null, who: null };
  let cnt, subj;
  if ((m = new RegExp('^(?:one or more|an?) (?:' + KIND + ' )?counters? (?:is|are) put on (.+?)$').exec(h))) { cnt = m[0]; rd.kind = m[1] || null; subj = m[2]; }
  else if ((m = new RegExp('^(you|an opponent) puts? (?:one or more|an?) (?:' + KIND + ' )?counters? on (.+?)$').exec(h))) { rd.who = m[1] === 'you' ? 'you' : 'opp'; rd.kind = m[2] || null; subj = m[3]; cnt = m[0]; }
  else if ((m = new RegExp('^the (' + Object.keys(ORD).join('|') + ') ' + KIND + ' counter is put on (.+?)$').exec(h))) { rd.reach = ORD[m[1]]; rd.kind = m[2]; subj = m[3]; cnt = m[0]; }
  else return { unread: h };
  if (rd.kind === 'counter' || rd.kind === 'counters') rd.kind = null;
  if (rd.kind && /^(?:one|more|a|an|any|the|of|those|that|these|or)$/.test(rd.kind)) return { unread: h };
  if (!/one or more/.test(cnt) && !rd.reach) rd.each = true;
  let first = false;
  subj = subj.replace(/ for the first time each turn$/, () => { first = true; return ''; });
  if (first) rd.first = 'turn';
  if (/\bplayer\b/.test(subj) || !readSubj(subj, def, rd)) return { unread: h };
  if (rd.reach && !rd.self) return { unread: h };
  if (rd.kind === '+1/+1' || rd.kind === '-1/-1') {} else if (rd.kind && !/^[a-z]+$/.test(rd.kind)) return { unread: h };
  return rd;
}
function condRestated(c, head) {
  const s = lc(c).trim().replace(/[.,]$/, '').replace(/^(?:whenever|when) /, '');
  return !s || (!/^(?:if|as long as|unless|only|while)\b/.test(s) && lc(head).includes(s));
}
function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '') + '\u0001' + lc(def && def.name);
  if (tr.rdCtr && tr.rdCtr.key === key) return tr.rdCtr;
  const h = headOf(rec.a.text, def);
  // T8: a 603.8 state trigger the data files under counter_placed ("When Dark Depths has no ice counters on it", "When this
  // artifact has twenty or more charge counters on it"): state-triggers.js reads the state, Game#stateTriggers checks it
  // after every state-based-action check; never heard as a counter event (hear null)
  const STR = require('../state-triggers');
  // T181: "Whenever the Ring tempts you, …" the data files under counter_placed (Sauron, the Dark Lord): Game hears it as its
  // alias ring_tempts (game.js aliasOf: a foreign reading is passed by); read/trigger_state_trigger.js reads that head (form
  // 'ring'). Only the plain head: a chosen-bearer rider ("if you chose a creature other than …") stays unread here.
  // T326: "When this creature becomes renowned" / "Whenever a creature you control becomes renowned" (Relic Seeker, Valeron Wardens)
  // the data files under counter_placed: cards.js (read/keyword.js renownTriggers) runs them on 'becomes_renowned', emitted by renown
  if (/^(?:this creature|~|a creature you control) becomes renowned$/.test(h || '')) { const r0 = { form: 'renowned', foreign: true, hear: null }; Object.defineProperty(r0, 'key', { value: key, enumerable: false, configurable: true }); Object.defineProperty(tr, 'rdCtr', { value: r0, enumerable: false, configurable: true, writable: true }); return r0; }
  // T326 (Watchful Radstag): "Whenever this creature evolves, …" (702.100d: its evolve ability resolved and put a counter on it):
  // cards.js evolve runs it (form 'evolves'); never heard as a counter event (hear null); the data's condition restates the head
  if (/^(?:this creature|~) evolves$/.test(h || '') && (!tr.condition || /^whenever (?:this creature|~) evolves$/i.test(String(tr.condition.text || '').trim()))) { const r0 = { form: 'evolves', hear: null, condRead: !!tr.condition }; Object.defineProperty(r0, 'key', { value: key, enumerable: false, configurable: true }); Object.defineProperty(tr, 'rdCtr', { value: r0, enumerable: false, configurable: true, writable: true }); return r0; }
  // T326 (Mr. House, President and CEO): "Whenever you roll a 4 or higher, …" filed under counter_placed: a die-roll head that
  // read/trigger_state_trigger.js reads (form 'dice'); Game#_emit's foreign path hears it on die_roll (never a counter event here)
  if (/^you roll\b/.test(h || '')) { let S = null; try { S = require('./trigger_state_trigger').read(rec, def); } catch (_) { S = null; }
    if (S && S.form === 'dice' && !S.unread && S.condRead) { const r0 = { form: 'dice', foreign: true, hear: null };   /* (no condRead: Game checks the head's "roll a 4 or higher" as the trigger's condition, filter.js) */ Object.defineProperty(r0, 'key', { value: key, enumerable: false, configurable: true }); Object.defineProperty(tr, 'rdCtr', { value: r0, enumerable: false, configurable: true, writable: true }); return r0; } }
  if (/^the ring tempts you$/.test(h || '')) { let S = null; try { S = require('./trigger_state_trigger').read(rec, def); } catch (_) { S = null; }
    if (S && S.form === 'ring' && !S.bearer && !S.unread && !(tr.condition && tr.condition.text && !/^whenever the ring tempts you$/i.test(String(tr.condition.text).trim()))) { const r0 = { form: 'ring', foreign: true, hear: null, condRead: true }; Object.defineProperty(r0, 'key', { value: key, enumerable: false, configurable: true }); Object.defineProperty(tr, 'rdCtr', { value: r0, enumerable: false, configurable: true, writable: true }); return r0; } }
  // c5c34c (Veiling Oddity): "When the last time counter is removed from this card while it's exiled, …": a suspended card's own trigger
  // beside suspend's cast trigger (702.62a): Game#lastTimeOff queues both; never heard as a counter event (hear null); the data's
  // condition restates the head
  if (/^the last time counter is removed from this card while it'?s exiled$/.test(h || '') && (!tr.condition || /^when the last time counter is removed from this card while it'?s exiled$/i.test(String(tr.condition.text || '').trim()))) { const r0 = { form: 'last_time', hear: null, condRead: !!tr.condition }; Object.defineProperty(r0, 'key', { value: key, enumerable: false, configurable: true }); Object.defineProperty(tr, 'rdCtr', { value: r0, enumerable: false, configurable: true, writable: true }); return r0; }
  // e3e415 (Unlawful Entry, Make a _____ Splash, Tusk and Whiskers): "Whenever you put an [art / name / ability] sticker on a creature /
  // on this enchantment": no player here brings a sticker sheet (read/put_counter.js 'sticker'), so no sticker is put and it never
  // fires (hear null); a data condition that restates the head is read
  if (/^you put an? (?:art |name |ability )?sticker on (?:a creature|this [a-z]+|~)$/.test(h || '') && (!tr.condition || condRestated(tr.condition.text, h))) { const r0 = { form: 'sticker', foreign: true, hear: null, condRead: !!tr.condition }; Object.defineProperty(r0, 'key', { value: key, enumerable: false, configurable: true }); Object.defineProperty(tr, 'rdCtr', { value: r0, enumerable: false, configurable: true, writable: true }); return r0; }
  const rd = FOREIGN.test(h || '') && STR.read(rec, def || { name: '' }) ? (STR.condRead(rec) ? { form: 'state', hear: null, condRead: true } : { unread: 'condition: ' + lc(tr.condition && tr.condition.text) }) : readHead(h, def);
  if (rd.form === 'state') { Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true }); Object.defineProperty(tr, 'rdCtr', { value: rd, enumerable: false, configurable: true, writable: true }); return rd; }
  const c = tr.condition && tr.condition.text;
  if (!rd.unread && c) {
    if (/^if it'?s the first time (?:\+1\/\+1 )?counters have been put on (?:that|this) (?:creature|permanent) this turn$/.test(lc(c).trim())) rd.first = 'turn';
    // P31j: cards.js marks a self_in_gy trigger rec.gy, so Game keeps the card as a source there and its gate checks the if
    else if (/^if this card is in your graveyard$/.test(lc(c).trim())) { if (!rec.gy && !((def && def.triggers) || []).some(r => r.a === rec.a && r.gy)) rd.unread = 'condition: ' + lc(c) + ' (a graveyard trigger the source list does not reach)'; }
    else if (/^if\b/.test(lc(c).trim())) { if (!require('./branch').isRead(tr.condition)) rd.unread = 'condition: ' + lc(c); }
    else if (require('./branch').read(tr.condition).k === 'named_mode') rd.condRead = true;   // POOLA: a Siege's "Sultai chosen" (Game#active gates the record)
    else if (condRestated(c, h) || (rd.first && /^for the first time each turn$/.test(lc(c).trim()))) rd.condRead = true;
    else rd.unread = 'condition: ' + lc(c);
  }
  Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
  Object.defineProperty(tr, 'rdCtr', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
function parse(def) {
  for (const d of [def, def && def.backDef, def && def.frontDef].filter(Boolean)) for (const rec of d.triggers || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event) && !rec.keyword) read(rec, d);
}

// ---------------------------------------------------------------------------------------------------- deciding (fields only)
/** G: the trigger's controller; evt.controller 'you' = the permanent is G's, 'opp' = evt.opp.game's. */
function fits(G, rd, evt, src, F, event) {
  if (rd.orPlayer && event === 'player_counter') return evt.by === G && evt.amount > 0;
  if (event !== rd.hear) return false;
  if (rd.hear === 'proliferated') return evt.controller !== 'opp';
  if (rd.hear === 'energy') return evt.controller !== 'opp' && (!rd.yourTurn || (G.table ? G.table.active === G : true));
  const o = evt.obj;
  if (!o) return false;
  if (rd.kind && lc(evt.kind) !== rd.kind) return false;
  if (!rd.kind && !rd.each && evt.first === false) return false;           // one or more counters of any kind: once per event
  const owner = evt.controller === 'opp' ? (evt.opp && evt.opp.game) || null : G;
  const by = evt.by || owner;
  if (rd.who === 'you' && by !== G) return false;
  if (rd.who === 'opp' && (by === G || !by)) return false;
  if (rd.theirOwn && by !== owner) return false;
  if (rd.self) { if (o !== src) return false; }
  else if (rd.subj) {
    const w = rd.subj.whose;
    if (w === 'you' && owner !== G) return false;
    if (w === 'opp' && owner === G) return false;
    if (rd.subj.adj && rd.subj.adj.other && o === src) return false;
    if (!require('./trigger_etb').objFits(owner || G, rd.subj, o, src, F)) return false;
  }
  if (rd.reach) { const now = (o.counters || {})[evt.kind] || 0; if (!(now >= rd.reach && now - (evt.amount || 0) < rd.reach)) return false; }
  if (rd.first) {
    const T = G.table, k = (T ? T.turnId() : G.turnKey);
    o.ctrFirst = o.ctrFirst || {};
    const id = 'c' + (rd.key || '');
    if (o.ctrFirst[id] === k) return false;
    o.ctrFirst[id] = k;
  }
  return true;
}
/** How many times one event sets it off: "a +1/+1 counter is put" once per counter. */
/** The card pass: a counter event at the table that sets it off (or null). */
function synth(g, src, rec, F) {
  const rd = read(rec, src.def);
  if (rd.unread) return null;
  if (rd.hear === 'proliferated') return { h: g, ev: 'proliferated', payload: { controller: 'you' } };
  if (rd.hear === 'energy') return { h: g, ev: 'energy', payload: { controller: 'you', amount: 2 } };
  const opp = (g.opps.find(p => p.game && !p.game.eliminated) || {}).game || null;
  let h = g, o = null;
  if (rd.self) o = src;
  else {
    // no subj ("a permanent or player"): any permanent, as fits() reads it
    const seats = rd.theirOwn || (rd.subj && rd.subj.whose === 'opp') ? [opp] : rd.subj && rd.subj.whose === 'you' ? [g] : [g, opp];
    for (const s of seats.filter(Boolean)) { o = s.bf.find(x => x !== src && (!rd.subj || require('./trigger_etb').objFits(s, rd.subj, x, src, F))); if (o) { h = s; break; } }
  }
  if (!o) return null;
  h = o.home || h;
  const kind = rd.kind || '+1/+1', amount = 1;
  if (rd.reach) { o.counters = Object.assign({}, o.counters, { [kind]: rd.reach }); }
  const by = rd.who === 'you' ? g : rd.who === 'opp' ? (rd.theirOwn ? h : opp) : h;
  return { h, ev: 'counter_placed', payload: { obj: o, kind, amount, bundle: { [kind]: amount }, first: true, by, controller: 'you' } };
}
function times(rd, evt) { return rd.each && rd.hear === 'counter_placed' ? Math.max(1, evt.amount || 1) : 1; }

module.exports = { read, parse, fits, times, synth, readHead, EVENTS };
