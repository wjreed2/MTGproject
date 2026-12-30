'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// Reader for the part cant_lose (P26e, 10 Dec): "you can't lose the game", "your opponents can't win the game", "you don't
// lose the game for having 0 or less life" (104.3a-b; 104.3, 704.5a), read once when the card is loaded. Table#cantLose /
// Table#cantWin read the fields of permanents' statics; OPS.cant_lose (a spell: "... this turn") records a ban for the turn.
//
//   form    'static' (a permanent's or a spell's "can't lose") | 'by' (the words are another part's: Worship's "damage that
//           would reduce your life total to less than 1 reduces it to 1 instead" is read by read/prevent_damage.js)
//   who     whose loss is stopped: 'you' | 'opps' | 'all' | null (only the win half)
//   life0   only the loss for having 0 or less life (704.5a), not every way to lose
//   noWin   whose win is stopped: 'you' | 'opps' | 'all' | null
//   turn    "this turn" (a spell's, until the turn ends)
//   cond    the effect's condition holds the "if" / "as long as" (read by the branch part; evaluated where it is applied);
//           condOwn (T243, not enumerable): the words' own condition when the data filed none
//   unread  the words, when not understood (the lock keeps the card unverified; nothing applies).

const { lc, sentences } = require('./clauses');
const VERB = /\b(?:lose|win) the game\b/;
const SUBJ = { you: 'you', 'your opponents': 'opps', players: 'all' };

function readClauses(s) {
  const rd = { form: 'static', who: null, life0: false, noWin: null, turn: false };
  let any = false;
  for (let c of s.split(/,? and (?=(?:you|your opponents|players) )|, (?:and )?/)) {
    c = c.trim();
    if (!/\bthe game\b/.test(c)) continue;          // "you can't lose life this turn", "no maximum hand size": other effects of the data
    let m = /^(you|your opponents|players)(?: [^,]*? and)? (?:can't|don't) (lose|win) the game( or win the game)?( for having 0 or less life)?( this turn)?$/.exec(c);
    if (!m) return null;
    const who = SUBJ[m[1]];
    if (m[2] === 'lose') { if (rd.who && rd.who !== who) return null; rd.who = who; if (m[4]) rd.life0 = true; if (m[3]) rd.noWin = who; }
    else { if (m[4]) return null; rd.noWin = who; }
    if (m[5]) rd.turn = true;
    any = true;
  }
  return any ? rd : null;
}

function read(e, a, def) {
  if (!e || e.op !== 'cant_lose') return null;
  const own = lc(e.text).replace(/\.$/, '');
  const at = lc(a && a.text).replace(/"[^"]*"/g, x => x.slice(1, -1));
  let s = '';
  const hits = sentences(at).map(x => x.replace(/\.$/, '').replace(MN.HEAD, MN.cut)).filter(x => VERB.test(x));
  if (own && VERB.test(own)) s = hits.find(x => x.includes(own)) || own;
  else if (hits.length === 1) s = hits[0];
  const key = s + '|' + own + '|' + ((def && def.name) || '');
  if (e.rd && e.rd.key === key) return e.rd;
  let rd = null;
  if (/^(?:until end of turn, )?damage that would reduce your life total to less than \d+ reduces it to \d+ instead$/.test(own) && a && (a.kind === 'static' || a.kind === 'replacement')) rd = { form: 'by', by: 'prevent_damage' };
  // T326: a trigger's / an activation's "until end of turn, damage that would reduce your life total to less than 1 reduces it to 1
  // instead" (Angel of Grace's enters trigger): the controller's floor for this turn (effects.js cant_lose sets g.floorTurn, prevent.js floor)
  else if ((m0 => m0 && a && (a.kind === 'triggered' || a.kind === 'activated') && m0[1] === m0[2] ? (rd = { form: 'floor_turn', floor: +m0[1] }) : null)(/^until end of turn, damage that would reduce your life total to less than (\d+) reduces it to (\d+) instead$/.exec(own))) {}
  else if (s && !/\bwould lose the game\b/.test(s)) {
    let w = s, cond = false;
    const m = /^(?:if [^,]+|as long as [^,]+), /.exec(w);
    // T243: the data filed no condition for the words' own "As long as …," (Pact Weapon): the words' condition, read by the
    // branch reader (rd.condOwn; Table#_cantStatic evaluates it in place of e.condition)
    let own2 = null;
    if (m && !e.condition) { const c = { text: m[0].replace(/, $/, '') }; if (require('./branch').isRead(c)) own2 = c; }
    if (m && own2) { cond = true; w = w.slice(m[0].length); }
    else if (m) { if (!e.condition || !require('./branch').isRead(e.condition)) w = null; else { cond = true; w = w.slice(m[0].length); } }
    else if (e.condition) w = null;                  // a condition the words do not show
    rd = w && readClauses(w);
    if (rd) { rd.cond = cond; if (own2) Object.defineProperty(rd, 'condOwn', { value: own2, enumerable: false }); }
    if (rd && a && a.kind !== 'static' && !(a.kind == null && rd.turn)) rd = null;    // granted by an activation / a trigger: not this part
  }
  rd = rd || { unread: s || own || at || '(no words)' };
  rd.key = key;
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}

function parse(def) {
  if (!def) return def;
  // a "can't lose" inside a granted ability (Cloudsteel Kirin's equipped creature, The Book of Exalted Deeds' Angel) belongs to
  // the permanent it is granted to: the grant part's, unread here
  const walk = (effs, a, granted) => { for (const e of [].concat(effs || [])) { if (!e || typeof e !== 'object') continue; if (e.op === 'cant_lose') { if (granted) { const rd = /\byou get an emblem with "as long as you control an? [a-z]+ planeswalker, you can'?t lose the game and your opponents can'?t win the game\.?"/.test(lc(a.text)) ? { form: 'by', by: 'grant_ability', key: 'granted' } : { unread: 'granted: ' + lc(e.text || a.text), key: 'granted' };   // (e2 Gideon of the Trials' emblem: read/grant_ability.js how 'cantlose')
 Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); } else read(e, a, def); } walk(e.sub, a, granted || e.op === 'grant_ability'); walk(e.then, a, granted); walk(e.else, a, granted); if (e.modes && e.modes.options) for (const o of e.modes.options) walk(o, a, granted); } };
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    walk(a.effects, k === 'statics' ? a : Object.assign({}, a, { kind: a.kind || k }), false);
  }
  return def;
}

/** The cant_lose readings a permanent's statics give (its own, not granted ones). */
function statics(def) {
  if (!def) return [];
  if (def._rdCantLose) return def._rdCantLose;
  const out = [];
  for (const rec of def.statics || []) for (const e of (rec.a && rec.a.effects) || []) if (e.op === 'cant_lose' && e.rd && e.rd.form === 'static' && !e.rd.turn) out.push({ rd: e.rd, e });
  Object.defineProperty(def, '_rdCantLose', { value: out, enumerable: false, writable: true, configurable: true });
  return out;
}
module.exports = { read, parse, readClauses, statics };
