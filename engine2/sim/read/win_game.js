'use strict';
// Reader for the part win_game (P26e, 10 Dec): who wins the game (104.2), read once when the card is loaded. effects.js
// OPS.win_game reads e.rd only; the win goes through Table#declare (which "can't win" statics stop).
//
//   who     'you' (every "you win the game") | 'highest' ("the player with the highest life total wins the game. If two or
//           more players are tied for highest life total, the game is a draw": 104.4a)
//   instead "you win the game instead" (a draw replacement: Laboratory Maniac; Game#draw's own path, rules().labman)
//   unread  the words, when not understood (the handler records a gap and does nothing).
//
// A condition in front ("if you control twenty or more artifacts, you win the game", "Then if ...") is the branch part's: the
// reader only checks that the data holds one (on the effect, a branch above it, or the trigger), else leaves it unread.

const { lc } = require('./clauses');
const VERB = /\bwins? the game\b/;

function readWords(head, tail, hasCond) {
  let m;
  if ((m = /(?:^|, |\bthen )the player with the highest life total $/.exec(head)) && /^\. if two or more players are tied for highest life total, the game is a draw/.test(tail)) return { who: 'highest' };
  if (!(m = /(?:^|, |\bthen |\. )you $/.exec(head))) return null;
  const before = head.slice(0, m.index + m[0].length - 4);
  const t = tail.replace(/^\..*$/, '');
  if (t && !/^instead$/.test(t.trim()) && !(/^ if /.test(t) && hasCond)) return null;      // "you win the game if ..." needs the data's condition
  if (/\bif\b/.test(before) && !hasCond) return null;
  return { who: 'you', instead: /^ ?instead/.test(t) };
}

function read(e, a, def, hasCond, pc) {
  if (!e || e.op !== 'win_game') return null;
  const own = lc(e.text);
  const s = VERB.test(own) && !/^you win the game\.?$/.test(own) ? own : lc(a && a.text);
  const cond = !!hasCond || !!e.condition || !!(a && ((a.trigger && a.trigger.condition) || a.condition));
  const key = s + '|' + cond + '|' + ((def && def.name) || '');
  if (e.rd && e.rd.key === key) return e.rd;
  const m = VERB.exec(s);
  let rd = null;
  // "Whenever a player loses the game, if ..." (Ramses): the data files the head as another event; a trigger on a player
  // losing is not modelled (a tail)
  if (m && /^whenever a player loses the game\b/.test(lc(a && a.text)) && !(a.trigger && a.trigger.event === 'player_lost')) rd = null;
  else if (m && s.indexOf(m[0], m.index + 1) < 0) {
    const sent = s.slice(0, m.index), cut = Math.max(sent.lastIndexOf('. '), sent.lastIndexOf(': '), sent.lastIndexOf('— '));
    rd = readWords(cut < 0 ? sent : sent.slice(cut + 2), s.slice(m.index + m[0].length).replace(/\.$/, ''), cond);
  }
  // a condition of the effect itself the branch part cannot read yet: the win would never be decided (a tail, the branch part's)
  if (rd && e.condition && e.condition.text && !require('./branch').isRead(e.condition) && !/\b(?:if you would draw a card|while your library has no cards in it)\b/i.test(e.condition.text)) rd = null;
  if (rd && pc && pc.text && !require('./branch').isRead(pc)) rd = null;     // the branch above it, likewise
  rd = rd || { unread: s || '(no words)' };
  rd.key = key;
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}

function parse(def) {
  if (!def) return def;
  const walk = (effs, a, cond, pc) => { for (const e of [].concat(effs || [])) { if (!e || typeof e !== 'object') continue; const c = cond || !!e.condition || e.op === 'branch', p2 = e.op === 'branch' && e.condition ? e.condition : pc; if (e.op === 'win_game') read(e, a, def, cond || !!e.condition, pc); walk(e.sub, a, c, p2); walk(e.then, a, c, p2); walk(e.else, a, c, p2); if (e.modes && e.modes.options) for (const o of e.modes.options) walk(o, a, cond, pc); } };
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    walk(a.effects, a, false, null);
  }
  return def;
}
module.exports = { read, parse, readWords };
