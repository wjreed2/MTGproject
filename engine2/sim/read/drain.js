'use strict';
// Reader for drain (P14; fields at the top of read/gain_life.js): "<players> lose N life and you gain N life" as one effect.
// rd.who is who loses; rd.gain says what the controller gains: 'n' (the amount, once: "and you gain 1 life", whatever the
// opponents really lost) or 'lost' (the life actually lost: "you gain life equal to the life lost this way", "you gain that
// much life"; extort 702.101a).
const G = require('./gain_life');
const { lc } = G;

function read(e, a, def, where) {
  const at = (a && a.text) || '', f = lc(e.n && e.n.formula);
  // the effect's own words, else the ability's sentence(s) that hold the loss and the gain
  let w = lc(e.text);
  if (!w || !/\bgains?\b/.test(w)) {
    const cs = G.lifeClauses(at), i = cs.findIndex(s => /\bloses?\b/.test(s));
    if (i >= 0) w = cs[i] + (/\bgains?\b/.test(cs[i]) || !cs[i + 1] ? '' : ' ' + cs[i + 1]);
    else if (!w) w = cs[0] || '';
  }
  const key = [e.text || '', f, e.target && e.target.who, at.length, where || ''].join('|');
  if (e.rd && e.rd.key === key) return e.rd;
  const rd = { key, dw: e.target ? e.target.who : undefined, form: 'drain', amount: null, gain: 'n' };
  // house playtest A13 (Bloodchief Ascension: "you may have that player lose 2 life. If you do, you gain 2 life."): the gain
  // hangs on the loss; with no player to lose it (that player has left the game) nothing is gained
  if (/\bif you do, you gain\b/i.test(String(e.text || ''))) rd.ifDo = true;
  // "Exchange life totals with target opponent" filed as a drain (Magus of the Mirror)
  if (/\bexchange (?:your )?life totals? with\b/.test(w + ' ' + lc(at))) return G.gainWords(e, a, def, Object.assign(rd, { form: 'gain', gain: undefined }), w + ' ' + lc(at).split('\n').find(l => /exchange/.test(l)), f, at);
  // who loses: the subject of "loses" (the words), else the data
  const lm = /(?:^|\. |, |and |then )((?:up to one )?(?:each|all|target|that|the|defending|enchanted|its|their|they|[a-z ,'-]*?'s) ?[a-z' ]*?) loses? \w+ life\b/.exec(w);
  rd.who = (lm && G.subjectOf(lm[1].trim())) || G.dataWho(e);
  // c5c34c (Nihiloor): "Whenever you attack with a creature an opponent owns, you gain 2 life and that player loses 2 life": that
  // player is the attacker's owner (effects.js ownerSeat: a taken creature's stolen.from), not the player it attacks
  if (rd.who === 'that' && /^whenever you attack with a creature an opponent owns, you gain \w+ life and that player loses \w+ life\.?$/.test(lc(at).trim())) rd.who = 'owner';
  if (/^you may have\b/.test(w)) rd.may = true;
  // T69: "Whenever you gain life this turn, each opponent loses that much life." (Vizkopa Guildmage) filed as a drain: runList makes
  // the delayed trigger (read/branch.js turn_when, effects.js turnWhen); its effect, "each opponent loses that much life" (the life
  // gained, the event's amount), is a loss with no gain (form 'lose')
  { const own = lc(e.text).trim().replace(/\.$/, '');
    const delayed = /^whenever you gain life this turn, each opponent loses that much life$/.test(own) && e.condition && require('./branch').read(e.condition).k === 'turn_when';
    const fired = /^each opponent loses that much life$/.test(own) && !e.condition && /^whenever you gain life, each opponent loses that much life\.?$/.test(lc(at).trim());
    if (delayed || fired) { rd.form = 'lose'; rd.who = 'opps'; delete rd.gain; return rd; } }
  if (/\bwhenever you gain life\b|\bthis turn, each opponent loses\b/.test(w)) { rd.unread = 'a delayed trigger: ' + w.slice(0, 60); return rd; }
  // T326: "~ deals 2 damage to each other player. You gain life equal to the damage dealt this way." (Syphon Soul): damage, not a
  // loss (prevention, redirection and infect apply: Game#damageOpp); the gain is the damage really dealt (effects.js drain rd.dmg)
  if (/^[^.]*\bdeals (?:\w+|x) damage to each (?:other player|opponent)\. you gain life equal to the damage dealt this way\.?$/.test(lc(at).trim())) {
    rd.dmg = true; rd.gain = 'lost'; rd.who = 'opps'; return rd; }
  if (/\byou gain (?:life equal to the life lost this way|that much life|life equal to the total life lost)\b/.test(w)) rd.gain = 'lost';
  else if (!/\byou (?:draw a card and )?gain (?:\w+|x) life\b|\bgain (?:\w+|x) life\b/.test(w)) { rd.unread = 'drain gain: ' + w.slice(0, 60); return rd; }
  if (!rd.who) { rd.unread = 'who loses: ' + w.slice(0, 60); return rd; }
  if (rd.who === 'you') { rd.unread = 'drain of yourself: ' + w.slice(0, 60); return rd; }
  const p = G.partOfLife(f, at); if (p) { if (p.unread) rd.unread = p.unread; else Object.assign(rd, p); }
  return rd;
}

module.exports = { read, parse: def => G.parse(def) };
