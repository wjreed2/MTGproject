'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// P31e trigger:commits_crime. "Whenever you commit a crime", "whenever you commit a crime during your turn", "whenever an
// opponent commits a crime" (701.?: a player commits a crime as a spell or ability they control targets an opponent,
// anything an opponent controls, or a card in an opponent's graveyard). The data files some of these heads under
// becomes_target or gains_ability_word_bonus: parse() files them under commits_crime (as read/monstrosity.js does for its
// heads). Read once into rec.a.trigger.rdCrime; Game#_emit decides from it only. The event: Game#becameTargets emits
// commits_crime on the player whose spell or ability targets such a thing, once per spell or ability; other seats hear it
// forwarded as an opponent's.
//   rd = { whose: 'you' | 'opp', during: 'your_turn'? } | { unread: '<words>' }
const lc = s => String(s || '').toLowerCase();
const EVENTS = new Set(['commits_crime']);
const HEAD = /^whenever (you|an opponent) commits? a crime( during your turn)?,/;
const headOf = text => lc(String(text || '').split('\n')[0]).replace(MN.HEAD, MN.cut);
function read(rec) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '');
  if (tr.rdCrime && tr.rdCrime.key === key) return tr.rdCrime;
  const m = HEAD.exec(headOf(key));
  const rd = m ? { whose: m[1] === 'you' ? 'you' : 'opp' } : { unread: headOf(key).slice(0, 120) };
  if (m && m[2]) rd.during = 'your_turn';
  Object.defineProperty(rd, 'key', { value: key, enumerable: false });
  Object.defineProperty(tr, 'rdCrime', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
/** Crime heads the data filed under another event become commits_crime; every crime trigger is read. */
function parse(def) {
  for (const d of [def, def && def.backDef].filter(Boolean)) for (const rec of d.triggers || []) {
    const tr = rec.a && rec.a.trigger;
    if (!tr || rec.keyword) continue;
    if (tr.event !== 'commits_crime' && (tr.event === 'becomes_target' || tr.event === 'gains_ability_word_bonus') && HEAD.test(headOf(rec.a.text))) {
      rec.a.trigger = Object.assign({}, tr, { event: 'commits_crime', condition: null, subject: null });
    }
    if (rec.a.trigger.event === 'commits_crime') read(rec);
  }
}
function fits(G, rd, evt) {
  if (rd.whose === 'you' ? evt.controller === 'opp' : evt.controller !== 'opp') return false;
  if (rd.during === 'your_turn' && G.table && G.table.active !== G) return false;
  return true;
}
module.exports = { read, parse, fits, EVENTS, HEAD };
