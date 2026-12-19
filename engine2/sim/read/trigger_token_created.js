'use strict';
// P31f trigger:token_created. "Whenever one or more tokens you control enter", "whenever a creature token you control enters",
// "whenever a token enters", "whenever you create a token / one or more creature tokens / a Blood token", "for the first time
// each turn", "tokens your opponents control". Read here, once, into rec.a.trigger.rdTok; Game#_emit decides from those fields
// only (fits()). The event: Game#move emits token_created for each token that enters, with evt.tkBatch (the tokens that entered
// under one player's control between two settles of the table: one event, 603.2c); other seats hear it forwarded as an
// opponent's.
//
//   rd = {
//     whose   'you' | 'opp' | 'any'        whose token ("you create": yours)
//     n       1 (each token) | 'some' ("one or more": once per batch) | k ("two or more": once, when k of a batch fit)
//     types   ['creature'] ...             the token's card types (none: any token)
//     named   'blood' ...                  "a Blood token": its subtype
//     first   "for the first time each turn": the first batch of the turn that fits (with the data's once_each_turn flag)
//     unread  the words not understood (the trigger never fires; the lock gives the card words:trigger:token_created)
//     foreign the head is another event's (investigate, a state trigger, a reflexive "when you do"): kept unread
//   }
const lc = s => String(s || '').toLowerCase();
const EVENTS = new Set(['token_created']);
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const TYPES = new Set(['creature', 'artifact', 'enchantment', 'land', 'planeswalker']);
const ANY_TOKEN_SUB = new Set(['blood', 'treasure', 'food', 'clue', 'map', 'powerstone', 'incubator', 'junk', 'gold', 'shard']);

function headOf(text) {
  const l = lc(String(text || '').split('\n')[0]).replace(/\([^)]*\)/g, '').replace(/^[^—]{1,60}—\s*(?=when)/, '').trim();
  const m = /^((?:whenever|when) [^,.]*)/.exec(l);
  return m ? m[1].trim() : l.slice(0, 120);
}
function readHead(h) {
  let x;
  // e2 (Erdwal Illuminator): "whenever you investigate (for the first time each turn)": the Clue an investigate effect made (o.investigated)
  if ((x = /^whenever you investigate( for the first time each turn)?$/.exec(h))) return x[1] ? { whose: 'you', n: 'some', types: null, named: null, investigated: true, first: true } : { whose: 'you', n: 1, types: null, named: null, investigated: true };
  if (/^when you do$/.test(h) || /\binvestigate\b/.test(h) || /^when you control\b/.test(h)) return { unread: h, foreign: true };
  // "whenever one or more tokens you control enter", "whenever a creature token you control enters", "whenever a token enters"
  if ((x = /^whenever (one or more|a|an|two or more|three or more) (?:([a-z]+) )?tokens? (?:(you control|your opponents control|an opponent controls) )?enters?$/.exec(h))) {
    const rd = { whose: !x[3] ? 'any' : x[3] === 'you control' ? 'you' : 'opp', n: x[1] === 'one or more' ? 'some' : /or more/.test(x[1]) ? NUM[x[1].split(' ')[0]] : 1, types: null, named: null };
    if (x[2]) { if (!TYPES.has(x[2])) return { unread: h }; rd.types = [x[2]]; }
    return rd;
  }
  // "whenever you create a token", "… one or more creature tokens", "… a Blood token", "… or sacrifice a token" (the sacrifice half is its own record)
  if ((x = /^whenever you create (?:or sacrifice )?(one or more|a|an|two or more|three or more) (?:([a-z]+) )?tokens?( for the first time each turn)?$/.exec(h))) {
    const rd = { whose: 'you', n: x[1] === 'one or more' ? 'some' : /or more/.test(x[1]) ? NUM[x[1].split(' ')[0]] : 1, types: null, named: null };
    if (x[2]) { if (TYPES.has(x[2])) rd.types = [x[2]]; else if (ANY_TOKEN_SUB.has(x[2])) rd.named = x[2]; else return { unread: h }; }
    if (x[3]) { rd.first = true; if (rd.n === 1) rd.n = 'some'; }
    return rd;
  }
  return { unread: h };
}
function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdTok && tr.rdTok.key === key) return tr.rdTok;
  const h = headOf(rec.a.text);
  // T73: a 603.8 state trigger the data files under token_created ("When you control seven or more Thrulls, sacrifice Endrek
  // Sahr"): state-triggers.js reads the state, Game#stateTriggers checks it after every state-based-action check; never heard
  // as a token event (fits false)
  if (/^when you control\b/.test(h)) { const STR = require('../state-triggers'); if (STR.read(rec, def || { name: '' }) && STR.condRead(rec)) { const rs = { form: 'state', hear: null, condRead: true }; Object.defineProperty(rs, 'key', { value: key, enumerable: false, configurable: true }); Object.defineProperty(tr, 'rdTok', { value: rs, enumerable: false, configurable: true, writable: true }); return rs; } }
  const rd = readHead(h);
  const c = lc(tr.condition && tr.condition.text).trim().replace(/[.,]$/, '').replace(/^(?:whenever|when) /, '');
  if (!rd.unread && c) {
    if (/^if\b/.test(c)) { if (!require('./branch').isRead(tr.condition)) rd.unread = 'condition: ' + c; }   // intervening if: Game checks it on trigger and on resolution (603.4)
    else if (h.includes(c)) rd.condRead = true;
    else rd.unread = 'condition: ' + c;
  }
  Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
  Object.defineProperty(tr, 'rdTok', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
function parse(def) { for (const rec of (def && def.triggers) || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event) && !rec.keyword) read(rec, def); }

/** One token fits the head (not counting how many). */
function objFits(G, rd, o) {
  if (!o || !o.isToken) return false;
  if (rd.types && !rd.types.some(t => (t === 'creature' ? (o.home || G).isCreature(o) : o.def.types.has(t)))) return false;
  if (rd.named && !(o.def.subLc || []).includes(rd.named)) return false;
  if (rd.investigated && !o.investigated) return false;
  return true;
}
function fits(G, rd, evt) {
  if (rd.form === 'state') return false;   // T73: checked by Game#stateTriggers, not heard
  if (rd.whose === 'you' ? evt.controller === 'opp' : rd.whose === 'opp' ? evt.controller !== 'opp' : false) return false;
  return objFits(G, rd, evt.obj);
}
/** How many tokens of the event's batch fit (the count "that many" refers to). */
function batchCount(G, rd, evt) { const b = evt.tkBatch; return b ? b.objs.filter(o => objFits(G, rd, o)).length : 1; }
/** The card pass: a token entering under the right player's control. */
function synth(g, src, rec) {
  const rd = read(rec);
  if (rd.unread || rd.form === 'state') return null;
  const h = rd.whose === 'opp' ? ((g.opps.find(p => p.game && !p.game.eliminated) || {}).game || null) : g;
  if (!h) return null;
  const o = h.bf.find(x => x.isToken && objFits(h, rd, x));
  if (!o) return null;
  const k = typeof rd.n === 'number' ? rd.n : 1;
  return { h, ev: 'token_created', payload: { obj: o, controller: 'you', tkBatch: { key: 'synth:' + (synth.n = (synth.n || 0) + 1), objs: new Array(k).fill(o) } } };
}
module.exports = { read, parse, fits, objFits, batchCount, synth, readHead, EVENTS };
