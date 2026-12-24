'use strict';
// Reader for the part extra_turn (P26c, 10 Dec): who takes how many extra turns, or how many additional upkeep steps (500.7,
// 500.8), read once when the card is loaded. effects.js OPS.extra_turn reads e.rd only:
//
//   form   'turn'    "[target player / target opponent / you] take(s) [an / two / N] extra turn[s] after this one"; each is
//                    taken right after this turn, the most recently created first (500.7: Table#seatTurn, extraOrder)
//          'upkeep'  "you get an additional upkeep step after this step" / "that many additional upkeep steps after this
//                    phase" (each one an upkeep: its triggers trigger again; after: 'phase' puts them after the current
//                    phase, Game#addPhases)
//   who    'you' | 'target_player' | 'target_opponent'
//   n      a number ("for each coin that comes up heads", "that many", "for each five counters" are unread: counted elsewhere)
//   unread the words, when not understood (the handler records a gap and does nothing): additional beginning phases and
//          end steps, votes, Timesifter.
//   form 'after_control' "after that turn, that player takes an extra turn" (Emrakul): after the controlled turn (T42)

const { lc, num, sentences } = require('./clauses');

const VERB = /\bextra turns?\b|\badditional (?:upkeep|beginning|end|combat)\b/;

function readWords(s, e) {
  let m;
  s = s.replace(/^then /, '').replace(/^if [^,]*, /, '').replace(/^.*\band (?=(?:you )?take an extra turn\b)/, '').trim();
  // T326 day C (Seedtime): "take an extra turn after this one if an opponent cast a blue spell this turn": a trailing condition the
  // condition reader knows (read/branch.js), checked as it resolves (effects.js extra_turn rd.ifCond)
  { const tc = /^(take an extra turn after this one) (if [^,]+)$/.exec(s);
    if (tc) { if (!require('./branch').isRead({ text: tc[2] })) return null; const r = readWords(tc[1], e); return r && !r.unread ? Object.assign(r, { ifCond: tc[2] }) : null; } }
  // T25: "the promised opponent takes an extra turn after this one": the data's copy of "Gift an extra turn" (702.174g); gift.js
  // parse removes that record and give() gives the turn to the opponent chosen as the spell was cast (Perch Protection)
  if (/^the promised opponent takes an extra turn after this one$/.test(s)) return { form: 'gift', who: 'promised', n: 1 };
  // T42: "After that turn, that player takes an extra turn." (Emrakul, the Promised End): after the turn of theirs an earlier
  // effect of the same ability controls (OPS.extra_turn: ctx.turnCtl, Table#_ctlTurn)
  if (/^after that turn, that player takes an extra turn$/.test(s)) return { form: 'after_control', who: 'that', n: 1 };
  // T224: "For each five counters removed this way, take an extra turn after this one" (Sage of Hours): the counters the
  // ability's remove-counter cost really removed (ctx.removedCounters), one turn per whole five
  // e2 (Ral Zarek): "Flip five coins. Take an extra turn after this one for each coin that comes up heads." filed as the one
  // extra_turn effect: the flips are this effect's (effects.js extra_turn n 'flips': no call, one turn per heads)
  if ((m = /^flip (two|three|four|five|six|seven) coins\. take an extra turn after this one for each coin that comes up heads$/.exec(s))) return { form: 'turn', who: 'you', n: 'flips', flips: num(m[1]) };
  if ((m = /^for each (two|three|four|five|six|ten) counters removed this way, take an extra turn after this one$/.exec(s))) return { form: 'turn', who: 'you', n: 'removedPer', per: num(m[1]) };
  if ((m = /^(?:(you|target player|target opponent) )?takes? (an|one|two|three|four|five|\d+) extra turns? after this one(?: for each .+)?$/.exec(s))) {
    const who = !m[1] || m[1] === 'you' ? 'you' : m[1] === 'target player' ? 'target_player' : 'target_opponent';
    if (/ for each /.test(s)) return null;   // counted from coin flips / counters removed: those parts' words
    return { form: 'turn', who, n: num(m[2]) };
  }
  // T15: "there is an additional beginning phase after this phase" (Sphinx / Shadow of the Second Sun, 500.8): untap, upkeep
  // and draw steps right after the current phase of the turn being taken (the reminder in parentheses is not a rule)
  if (/^there is an additional beginning phase after this phase$/.test(s.replace(/\s*\([^)]*\)/g, '').trim().replace(/\.$/, ''))) return { form: 'beginning', who: 'active', n: 1 };   // (c5c34c, Cyclonus: "If you do, …. (reminder)")
  if (/^you get an additional upkeep step after this step$/.test(s)) return { form: 'upkeep', who: 'you', n: 1 };
  // T326 (Y'shtola Rhul): "there is an additional end step after this step" (500.8): Game#yourTurn runs the end step again
  if (/^there is an additional end step after this step$/.test(s)) return { form: 'end_step', who: 'you', n: 1 };
  // Obeka: "you get that many additional upkeep steps after this phase" (that many: the data's count, the damage dealt);
  // they come right after the current phase (500.8, Game#addPhases)
  if ((m = /^you get (an|one|two|three|that many) additional upkeep steps? after this phase$/.exec(s))) {
    if (m[1] === 'that many' && !(e && e.n && e.n.formula)) return null;
    return { form: 'upkeep', who: 'you', n: m[1] === 'that many' ? 'data' : num(m[1]), after: 'phase' };
  }
  return null;
}

function read(e, a, def) {
  if (!e || e.op !== 'extra_turn') return null;
  const nm = lc(def && def.name);
  const own = lc(e.text).replace(/\.$/, '');
  // the data's own words, else the ability's one sentence about extra turns or steps
  let s = own && VERB.test(own) ? own : '';
  // e2 (Ichormoon Gauntlet): a granted loyalty ability in quotes ('… have "[0]: Proliferate" and "[−12]: Take an extra turn after
  // this one."'): its own words
  if (!s && a && a.text) { const q = [...String(a.text).matchAll(/"\[[+−-]?\d+\]: ([^"]+)"/g)].map(m => lc(m[1]).replace(/\.$/, '')).filter(x => VERB.test(x)); if (q.length === 1) s = q[0]; }
  if (!s && a && a.text) { const hit = sentences(a.text).map(x => x.replace(/\.$/, '')).filter(x => VERB.test(x)); if (hit.length === 1) s = hit[0]; else if (hit.length > 1 && own) s = hit.find(x => x.includes(own)) || ''; }
  if (nm) s = s.split(nm).join('~');
  const key = s + '|' + ((def && def.name) || '');
  if (e.rd && e.rd.key === key) return e.rd;
  // T344 (Expropriate): "For each time vote, take an extra turn after this one": one turn each time its branch runs (read/vote.js
  // vote_each loops the votes)
  { const V = /^for each [a-z][a-z' -]* vote, /.test(s) && a ? require('./vote').of(a.text) : null, m = V && !V.unread && !V.round && /^for each ([a-z][a-z' -]*?) vote, /.exec(s);
    if (m && V.opts && V.opts.includes(m[1])) s = s.slice(m[0].length); }
  // T326: "Then if this enchantment has no time counters on it, exile it. When you do, take an extra turn after this one." (Regenerations
  // Restored): the reflexive turn only when the step before it did (effects.js extra_turn rd.whenDid: ctx.prevDid)
  let whenDid = false; s = s.replace(/^when you do, (?=(?:you )?take an extra turn\b)/, () => { whenDid = true; return ''; });
  const rd = (s && readWords(s, e)) || { unread: s || lc(a && a.text) || '(no words)' };
  if (whenDid && !rd.unread) rd.whenDid = true;
  rd.key = key;
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}

function parse(def) {
  if (!def) return def;
  const { listOf } = require('./clauses');
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    for (const e of listOf(a.effects, [])) if (e.op === 'extra_turn') read(e, a, def);
  }
  return def;
}
module.exports = { read, parse, readWords };
