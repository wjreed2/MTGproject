'use strict';
// Reader for the part life (P14, 9 Dec): gain_life, lose_life and drain (CR 119). Every wording decision about a life effect
// is made here (and in read/lose_life.js, read/drain.js, which use these helpers), once, when the card is loaded. The
// handlers (effects.js OPS.gain_life / lose_life / drain, through lifeOp) and Game#gainLife / Game#loseLife / Game#damageOpp
// read only the fields written under `e.rd`:
//
//   key      the words it was read from (an effect copied with other words is read again)
//   form     'gain'        the player(s) gain the amount (119.3)
//            'lose'        the player(s) lose the amount (119.3); damage is not this (120.3a), so nothing prevents it and
//                          lifelink has nothing to do with it
//            'drain'       `who` lose the amount, and the controller gains `gain` (below)
//            'pay'         "you may pay N life": a payment (119.4: only with that much life, never while the life total
//                          can't change); the payment is a loss of life; ctx.prevDid is whether it was paid
//            'any_amount'  "pay any amount of life": the payer names the amount (0 up to the life total)
//            'set'         "<player>'s life total becomes N" (119.5: that player gains or loses the difference)
//            'exchange'    two players exchange life totals (119.5: each gains or loses the difference); `with` 'aim' (you
//                          and the target player / opponent)
//            'exchange_stat' your (or the target opponent's) life total and this creature's toughness / power swap (`stat`)
//            'double'      "double <player>'s life total": that player gains life equal to their life total
//            'replace'     what a replacement does instead (616): `mod` is read by Game#gainLife / Game#lossOf; the op never
//                          runs on its own
//            'part'        read by another effect (the op does nothing)
//   who      'you' | 'opps' (each opponent) | 'all' (each player) | 'aim' (the target player or opponent chosen as the spell
//            or ability went on the stack; runList hands the op that pick) | 'that' (the player the event or the earlier
//            part is about: "that player", "they", "defending player", "enchanted player") | 'controller' ("its controller":
//            of the permanent or spell the ability acted on or the event's object) | 'owner' ("its owner")
//   amount   null: the data's own n (filter.quantity: fixed, X, counts, "equal to its power", "for each" …);
//            'half' (half the affected player's life, `up` true = rounded up), 'third' (a third, `up`);
//            'life' (the affected player's own life total); 'lost_way' (the life the loss before it in the ability actually
//            took: "you gain life equal to the life lost this way")
//   to       (form 'set') a number | 'start' (the starting life total) | 'half_start' (`up`) | 'lowest' | 'highest' (among
//            all players) | 'n' (the data's own n, counted per player for "each player's")
//   gain     (form 'drain') 'n' (you gain the amount, once: "and you gain 1 life") | 'lost' (you gain the life actually
//            lost: "you gain life equal to the life lost this way", "you gain that much life")
//   may      the player may decline ("you may gain", "you may have target player lose")
//   unlessDiscard  "… loses N life unless they discard N cards": each player chooses (Game#oppDiscardsInstead)
//   mod      (form 'replace') { on: 'gain'|'loss', twice, plus: N, none (gains no life), lose (loses that much instead),
//            whose: 'you'|'opps'|'all', yourTurn (only during your turn), lifeAtMost: N (only while you have N or less life) }
//   unread   the words not understood: the handler records a gap (Game#skip) and does nothing, never a guess
//
// parse(def) is called from cards.js; read(e, a, def) is also called lazily by the handler for effects built at run time.

const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20 };
const norm = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const lc = s => norm(s).toLowerCase();
const numOf = w => (w == null ? null : NUM[w] != null ? NUM[w] : /^\d+$/.test(w) ? +w : null);
const LIFE_OPS = new Set(['gain_life', 'lose_life', 'drain']);

/** The ability's words after its cost or trigger head (the part that does things). */
function body(at) {
  let t = lc(at).replace(/\([^)]*\)/g, '').trim();
  const colon = /^[^"]*?:\s/.exec(t); if (colon && !/^(?:when|whenever|at|if)\b/.test(t)) t = t.slice(colon[0].length);
  const head = /^(?:when|whenever|at)\b[^,]*,\s*/.exec(t); if (head) t = t.slice(head[0].length);
  return t;
}
/** The sentences of an ability's words that speak about life, in order. */
function lifeClauses(at) {
  const out = [];
  for (let line of lc(at).replace(/\([^)]*\)/g, '').split(/\n+/)) {
    line = line.trim().replace(/^(?:•|-)\s*/, '').replace(/^[a-z0-9 ,'!-]+ — /, '');
    const q = /^[^"]*\bha(?:s|ve) "(.+?)"?\.?$/.exec(line); if (q) line = q[1];                  // a granted ability's own words
    for (let s of body(line).split(/(?<=\.)\s+/)) {
      s = s.trim().replace(/^(?:•|-)\s*/, '');   // T71: a mode's bullet after the modal line (Will of the Abzan: one line once normalised)
      // an intervening or leading condition ("if you control your commander, each opponent loses 3 life"; "if you do, …")
      s = s.replace(/^if [^,]+, (?=(?:then )?(?:you|each|target|that|its|they|defending|enchanted|all|players|your)\b)/, '');
      if (/\blife\b/.test(s)) out.push(s);
    }
  }
  return out;
}
const TP_MULTI = /^(?:and |then )?(?:any number of|(?:each of )?up to (?:two|three|four|five|\d+)|two|three|four) target (?:players|opponents)\b/;
const TP_NUM = { two: 2, three: 3, four: 4, five: 5 };
/** rd.count for several target players (read/draw.js's shape): { n, upTo, any, opps }. */
function tpCount(t) {
  const m = /(any number of|up to (two|three|four|five|\d+)|\b(two|three|four)) target (players|opponents)\b/.exec(t); if (!m) return null;
  const k = m[2] || m[3]; return { n: m[1] === 'any number of' ? null : TP_NUM[k] || +k, upTo: !!m[2], any: m[1] === 'any number of', opps: m[4] === 'opponents', other: null };
}
// Who, from the words that start a clause (the subject of "gains" / "loses" / "life total becomes").
const SUBJECTS = [
  [/^(?:and |then )?you(?: each)?\b/, 'you'],
  // T79: "each of its controller's opponents draws a card and gains 2 life" (Bounty Board): every player but that controller
  [/^(?:and |then )?each of (?:its|that (?:creature|permanent)'s) controller'?s opponents\b/, 'opps_of_ctl'],
  [/^(?:and |then )?(?:each|all) (?:of )?(?:your )?opponents?\b/, 'opps'],
  [/^(?:and |then )?your opponents\b/, 'opps'],
  [/^(?:and |then )?(?:each|all) players?\b/, 'all'],
  [/^(?:and |then )?players\b/, 'all'],
  // T71: "any number of target players each" / "(each of) up to two target players" / "two target players each": several
  // players chosen as it goes on the stack (rd.count; effects.js announceTargetPlayers), not one aimed player
  [TP_MULTI, 'target_players'],
  [/^(?:and |then )?(?:up to one )?target (?:player|opponent)\b/, 'aim'],
  [/^(?:and |then )?the other chosen player\b/, 'that'],   // e2 (Sower of Discord): effects.js thatSeat thatIs 'chosen_other'
  [/^(?:and |then )?(?:that|the) (?:player|opponent)\b/, 'that'],
  [/^(?:and |then )?(?:they|he or she)\b/, 'that'],
  [/^(?:and |then )?(?:defending|enchanted) player\b/, 'that'],
  [/^(?:and |then )?(?:its|that (?:creature|permanent|spell|card|land|artifact|source)'s|enchanted creature's|equipped creature's|the creature's|[a-z ,'-]+?'s) controller\b/, 'controller'],
  [/^(?:and |then )?(?:its|that (?:creature|permanent|card)'s) owner\b/, 'owner'],
];
function subjectOf(t) { for (const [re, w] of SUBJECTS) if (re.test(t)) return w; return null; }
/** The subject of the clause's first life verb ("… and defending player loses 4 life"): the words since the last clause break. */
function subjectBefore(t, verb) {
  const m = verb.exec(t); if (!m) return subjectOf(t);
  const before = t.slice(0, m.index), parts = before.split(/, (?:and |then )?| and (?=[a-z' ]+$)|; /);
  return subjectOf(parts[parts.length - 1].trim()) || subjectOf(t);
}
/** Who, from the data's own field (when the words name nobody). */
function dataWho(e) {
  switch (e.target && e.target.who) {
    case 'you': return 'you';
    case 'each_opponent': return 'opps';
    case 'each_player': return 'all';
    case 'target_opponent': case 'target_player': return 'aim';
    case 'controller': return 'controller';
    case 'owner': return 'owner';
    default: return null;
  }
}
/** The clause of the ability that holds this effect: its own words, else the first life clause of the ability's words whose
 *  verb is this op's (`verb`: a pattern), else the first life clause. */
function clauseOf(e, at, verb) {
  const t = lc(e.text);
  if (t) return t;
  const cs = lifeClauses(at);
  return (verb && cs.find(s => verb.test(s))) || cs[0] || '';
}
/** The ability's own clause holding these words (for "you may" said before the data's cut-off text). */
function fullClause(at, w) { if (!w) return ''; const cs = lifeClauses(at); return cs.find(s => s.includes(w)) || w; }

// "half their life, rounded up" / "a third of their life, rounded up" / "life equal to your life total"
function partOfLife(w, at) {
  let m;
  if ((m = /\b(half|a third of) (?:their|your|his or her|that player's|its controller's|target player's|target opponent's) life(?! total)(?:, rounded (up|down))?/.exec(w))) {
    let up = m[2];
    if (!up) { const r = new RegExp(m[1] + ' [a-z\' ]*life, rounded (up|down)').exec(lc(at)) || /\bround (up|down) each time\b/.exec(lc(at)); up = r && r[1]; }
    if (!up) return { unread: 'rounding: ' + w.slice(0, 60) };
    return { amount: m[1] === 'half' ? 'half' : 'third', up: up === 'up' };
  }
  if (/^(?:life )?equal to (?:your|their) life total$/.test(w)) return { amount: 'life' };
  // "you gain life equal to the life lost this way" (Blood Tribute, Blood Tithe): what the loss before it really took
  // (the data may drop the article: "life lost this way", Blood Tithe)
  if (/^(?:life )?(?:equal to )?(?:the )?(?:total )?life lost this way$/.test(w)) return { amount: 'lost_way' };
  // T326 (Soulgorger Orgg): "you lose all but 1 life" (the affected player's life down to N), and "you gain life equal to the
  // life you lost when it entered" (what its own enters trigger took: effects.js lifeOp records it on the source, src.lostEntered)
  { const ab = /^all but (\d+)(?: life)?$/.exec(w); if (ab) return { amount: 'all_but', allBut: +ab[1] }; }
  if (/^(?:life )?(?:equal to )?the life you lost when (?:it|this creature) entered(?: the battlefield)?$/.test(w)) return { amount: 'lost_entered' };
  return null;
}

// "<player>'s life total becomes …" (119.5)
function setOf(w) {
  const m = /\blife totals? becomes? (.+?)\.?$/.exec(w) || /\bhave your life total become (.+?)\.?$/.exec(w);
  if (!m) return null;
  const v = m[1].replace(/\s*\(.*$/, '').trim();
  let x;
  if ((x = numOf(v)) != null) return { to: x };
  if (/^(?:the number of|the total toughness of|that number)\b/.test(v)) return { to: 'n' };
  if (/^(?:equal to )?(?:your|their) starting life total$/.test(v)) return { to: 'start' };
  if ((x = /^half (?:your|their) starting life total, rounded (up|down)$/.exec(v))) return { to: 'half_start', up: x[1] === 'up' };
  { const m = /^the (lowest|highest) life total among (?:all )?players$/.exec(v); if (m) return { to: m[1] }; }
  if (/^(?:that number|the number of [a-z ]+ (?:they|you) control|n)$/.test(v)) return { to: 'n' };
  return { unread: 'life total becomes: ' + v.slice(0, 50) };
}

// Replacement words (616): "If you would gain life, you gain twice that much life instead" (Rhox Faithmender), "… that much
// life plus 1 instead" (Angel of Vitality), "If a player would gain life, that player gains no life instead" (Sulfuric Vortex),
// "If an opponent would gain life, that player loses that much life instead" (Tainted Remedy), "If an opponent would lose
// life during your turn, they lose twice that much life instead" (Bloodletter of Aclazotz).
function modOf(at) {
  const t = lc(at).replace(/^[a-z ,'-]+ — /, '');
  // T326 (Rain of Gore): "If a spell or ability would cause its controller to gain life, that player loses that much life instead":
  // every player's gain from a spell or an ability (not lifelink: Game#lifeMods info.link)
  if (/^if a spell or ability would cause its controller to gain life, that player loses that much life instead\.?$/.test(t)) return { mod: { on: 'gain', whose: 'all', lose: true, spellOnly: true } };
  // (a404 g33, Selenia's Curse: "If enchanted player would lose life, they lose twice that much life instead"): the player the Aura
  // enchants (Game#lifeMods 'enchanted')
  const m = /^if (you|an opponent|a player|enchanted player) would (gain|lose) life( during your turn)?( while you have (\w+) or less life)?, (.+?)\.?$/.exec(t);
  if (!m) return { unread: 'life replacement: ' + t.slice(0, 70) };
  const whose = m[1] === 'you' ? 'you' : m[1] === 'an opponent' ? 'opps' : m[1] === 'enchanted player' ? 'enchanted' : 'all', on = m[2] === 'gain' ? 'gain' : 'loss';
  const mod = { on, whose };
  if (m[3]) mod.yourTurn = true;
  if (m[4]) { const n = numOf(m[5]); if (n == null) return { unread: 'life replacement: ' + t.slice(0, 70) }; mod.lifeAtMost = n; }
  const r = m[6];
  let x;
  if (/^(?:you|they|that player) (?:gain|lose)s? twice that much life instead$/.test(r)) mod.twice = true;
  else if ((x = /^you gain that much life plus (\w+) instead$/.exec(r)) && on === 'gain' && numOf(x[1]) != null) mod.plus = numOf(x[1]);
  else if (/^that player gains no life instead$/.test(r) && on === 'gain') mod.none = true;
  else if (/^that player loses that much life instead$/.test(r) && on === 'gain') mod.lose = true;
  else return { unread: 'life replacement: ' + t.slice(0, 70) };
  return { mod };
}

/** Every life replacement a card's rules hold ({ mod } per replacement record), cached on the def. */
function mods(def) {
  if (!def) return [];
  if (def._lifeMods) return def._lifeMods;
  const out = [];
  for (const r of def.replacements || []) { const a = r && (r.a || r); for (const e of (a && a.effects) || []) if (e && LIFE_OPS.has(e.op) && e.rd && e.rd.form === 'replace' && e.rd.mod) out.push(e.rd.mod);
    if (a && /^if you would gain life, draw that many cards instead\.?$/i.test(String(a.text || '').trim())) out.push({ on: 'gain', whose: 'you', draw: true }); }
  if (def.tokLifeMod) { const r = modOf(def.tokLifeMod); if (r && r.mod) out.push(r.mod); }   // a3636 (Selenia's Curse: cards.js tokenDef)   // T326 (Nefarious Lich: Game#gainLife draws)
  Object.defineProperty(def, '_lifeMods', { value: out, enumerable: false, configurable: true });
  return out;
}

/** The fields every life op shares: who and may, from the clause's words, else the data. */
function common(e, w, rd, at) {
  // an effect with no words of its own: the data's field says who (its clause only fills in when the data names nobody)
  // words that start at the verb ("and loses 10 life"): the subject is earlier in the clause (Ob Nixilis, Unshackled)
  const verbFirst = /^(?:and |then )?(?:gains?|loses?|lose|pays?)\b/.test(String(w || '').trim());
  const subj = subjectBefore(verbFirst && at ? fullClause(at, String(w).trim().replace(/\.$/, '')) : w, /\b(?:gains?|loses?|lose|pays?)\b[^.]*?\blife\b/);
  // an effect with no words of its own: the data's field says who, unless the data names a target and the clause speaks of
  // "that player" / "they" (Quietus Spike: the player the creature dealt damage to)
  const dw = dataWho(e);
  // (Ob Nixilis, Unshackled: "that player sacrifices … and loses 10 life", filed as its controller)
  const clauseWins = subj && ((dw === 'aim' && subj !== 'aim' && !/\btarget\b/.test(w)) || (dw === 'controller' && subj === 'that'));
  rd.who = !e.text && dw && !clauseWins ? dw : subj || dw;
  if (!e.text && at) w = fullClause(at, w);
  // "you may have target player lose 3 life", "you may gain 2 life"
  if (/^(?:and |then )?you may (?:gain|have|pay)\b/.test(w) || /^(?:and |then )?you may\b/.test(w)) { rd.may = true; const m = /^(?:and |then )?you may have (.+?) (?:lose|gain)\b/.exec(w); if (m) rd.who = subjectOf(m[1]) || rd.who; }
  if (rd.who === 'target_players') { rd.count = tpCount(w) || tpCount(lc(at || '')); if (!rd.count) rd.unread = 'which target players: ' + String(w).slice(0, 60); }
  // e2 (Sower of Discord): "the other chosen player also loses that much life": of the two players its source chose as it
  // entered (Game#_entered obj.chosenPlayers), the one the event is not about (effects.js thatSeat)
  if (rd.who === 'that' && /^(?:and |then )?the other chosen player\b/.test(String(w || '').trim())) rd.thatIs = 'chosen_other';
  if (rd.who == null) rd.unread = 'who: ' + (w || JSON.stringify(e.target || null)).slice(0, 60);
  return rd;
}

/**
 * One gain_life effect: its fields (see the top of the file). `a` is its ability (for its words), `def` the card.
 * where: 'replacement' when the effect is what a replacement does.
 */
function read(e, a, def, where) {
  if (e.op === 'lose_life') return require('./lose_life').read(e, a, def, where);
  if (e.op === 'drain') return require('./drain').read(e, a, def, where);
  const at = (a && a.text) || '', f = lc(e.n && e.n.formula); let w = clauseOf(e, at, /\bgains?\b[^.]*\blife\b|\blife totals? becomes?\b|\bexchange\b|\bdouble\b/);
  // T326 (Herald of Hadar's d20 row: "Each opponent loses 2 life and you gain 2 life." as the gain's own words): the gain is the
  // clause after "and", its subject "you", not the loss's
  if (e.op === 'gain_life') { const ga = /^([a-z ,']+?) loses? (?:\d+|x|that much) life and (you gain (?:\d+|x|that much) life)\.?$/.exec(w); if (ga) w = ga[2]; }
  const key = [e.text || '', f, e.target && e.target.who, at.length, where || ''].join('|');
  if (e.rd && e.rd.key === key) return e.rd;
  const rd = { key, dw: e.target ? e.target.who : undefined, form: 'gain', amount: null };
  if (where === 'replacement' && /\bwould (?:gain|lose) life\b/.test(lc(at))) { const m = modOf(at); rd.form = 'replace'; if (m.unread) rd.unread = m.unread; else rd.mod = m.mod; return rd; }
  const out = gainWords(e, a, def, rd, w, f, at);
  // trip3 (Avenge): "Destroy all creatures. You gain 1 life for each creature destroyed this way.": the data counts the creatures
  // left on the battlefield; it is the ones the destroy before it destroyed (filter.js destroyed_way: ctx.died)
  { const dw = e.op === 'gain_life' && e.n && e.n.kind === 'count' && !e.text && /\byou gain 1 life for each (creature|permanent) destroyed this way\.?$/.exec(lc(at).trim()); if (dw && out && !out.unread) { out.amount = 'destroyed_way'; out.dwNoun = dw[1]; } }
  return out;
}
function gainWords(e, a, def, rd, w, f, at) {
  let m;
  // "Exchange your life total with this creature's toughness" (Tree of Redemption), "… with Evra's power"
  if ((m = /\bexchange (your|target opponent's) life total with (?:this creature|~|[a-z ,'-]+?)'s (toughness|power)\b/.exec(w + ' ' + f + ' ' + lc(at)))) { rd.form = 'exchange_stat'; rd.who = m[1] === 'your' ? 'you' : 'aim'; rd.stat = m[2]; return rd; }
  if (/\bexchange (?:your )?life totals? with (?:target opponent|target player|that player)\b/.test(w + ' ' + f)) { rd.form = 'exchange'; rd.who = 'you'; rd.with = 'aim'; if (/^you may\b/.test(w)) rd.may = true; return rd; }
  if (/^redistribute any number of players'? life totals\.?$/.test(w.trim())) { rd.form = 'redistribute'; return rd; }   // T326 (Reverse the Sands): each chosen player gets one of their totals (effects.js; the pilots' chooseRedistribute)
  // T326: "Two target players exchange life totals" (Soul Conduit), "you may have two target players exchange life totals" (Axis
  // of Mortality): two target players chosen as it goes on the stack (effects.js announceTargetPlayers), then 119.5 as below
  if (/^(?:you may have )?two target players exchange life totals\.?$/.test(w.trim())) { rd.form = 'exchange'; rd.who = 'target_players'; rd.count = { n: 2 }; rd.with = 'two'; if (/^you may\b/.test(w)) rd.may = true; return rd; }
  if (/\bexchange life totals\b|\blife totals?\b.*\bredistribute\b|\bredistribute\b/.test(w + ' ' + f)) { rd.form = 'exchange'; rd.unread = 'two target players exchange life totals: ' + (w || f).slice(0, 50); return rd; }
  // "Double target player's life total" (Beacon of Immortality), "double its controller's life total" (Celestial Mantle)
  if ((m = /\bdouble (your|target player's|its controller's|that player's) life total\b/.exec(w + ' ' + f))) { rd.form = 'double'; rd.who = { your: 'you', "target player's": 'aim', "its controller's": 'controller', "that player's": 'that' }[m[1]]; return rd; }
  // "Your life total becomes 7" (Elderscale Wurm), "Each player's life total becomes the highest …" (Arbiter of Knollridge)
  // (c5, Blessed Wind: the data splits "<player>'s life total becomes N" into this gain under a "life<N" metric of the caster's and a
  // loss under "life>N" (read/lose_life.js 'part'); the set counts the difference itself (119.5), so that metric is no condition)
  if (/\blife totals? becomes?\b|\bhave your life total become\b/.test(w + ' ' + f)) { setWords(e, rd, w, f);
    if (!rd.unread && e.condition && /\blife totals? becomes?\b/i.test(String(e.condition.text || '')) && /^life[<>]=?\d+$/.test(String(e.condition.metric || '').replace(/\s+/g, '')) && ((a && a.effects) || []).some(x => x && x !== e && x.op === 'lose_life')) rd.condRead = true;
    return rd; }
  // T326: "if your life total is less than your starting life total, it becomes equal to your starting life total" (Resolute
  // Archangel): "it" is your life total (119.5, the branch's condition decides when); the data files a gain of no words
  if (!lc(e.text).trim() && /^your starting life total$/.test(f.trim()) && /\bif your life total is less than your starting life total, it becomes equal to your starting life total\b/.test(lc(at))) { Object.assign(rd, { form: 'set', to: 'start', who: 'you' }); return rd; }
  common(e, w, rd, at);
  if (rd.unread) return rd;
  // T202: "Choose an opponent. You gain 2 life for each creature you control and that player gains 2 life for each creature they
  // control." (Benevolent Offering): "that player" is the opponent the ability's "Choose an opponent." named, chosen as it
  // resolves (effects.js thatSeat -> chooseOppNow), never a target; the data files it as target_opponent (read/draw.js likewise)
  if (rd.who === 'that' && /(?:^|\. )choose an opponent\b/.test(lc(at)) && !/\btarget (?:player|opponent)\b/.test(lc(at))) rd.thatIs = 'chosen';
  const p = partOfLife(f, at); if (p) { if (p.unread) rd.unread = p.unread; else Object.assign(rd, p); }
  // T326: "You gain life equal to target creature's power" (Soul's Grace, Dazzling Reflection): the data files only the player, the
  // amount names it: chosen as the spell is cast, counted as it resolves, "that creature" after it (effects.js lifeOp aim_stat)
  { const as = !(e.target && Object.keys(e.target).some(k => k !== 'who')) && rd.form === 'gain' && rd.who === 'you' && /^(?:life )?(?:equal to )?target creature's (power|toughness)\.?$/.exec(f.trim()); if (as) Object.assign(rd, { amount: 'aim_stat', stat: as[1] }); }
  // tw (Predator's Rapport): "Choose target creature you control. You gain life equal to that creature's power plus its toughness.": the
  // data files no target; the same aimed creature (aim_stat), one of yours, its power and toughness summed
  if (!(e.target && Object.keys(e.target).some(k => k !== 'who')) && rd.form === 'gain' && rd.who === 'you' && /^(?:life )?(?:equal to )?that creature'?s power plus its toughness\.?$/.test(f.trim()) && /^choose target creature you control\. you gain life equal to that creature'?s power plus its toughness\.?$/.test(lc(at).trim())) Object.assign(rd, { amount: 'aim_stat', stat: 'sum', mine: true });
  if (/\bgains? no life\b/.test(w)) rd.unread = 'gains no life: ' + w.slice(0, 50);
  // T155: "You gain life equal to the damage dealt, but not more life than the player's life total / the creature's toughness"
  // (Drain Life, Soul Burn): the cap is not modelled (the handler would gain the full amount)
  // T162: exactly the victim cap (no other limit, e.g. Soul Burn's "{B} spent on X" stays unread) is read: rd.cap 'victim'
  if (!rd.unread && /\bgain life equal to the damage dealt, but not more life than the player's life total before the damage was dealt, the planeswalker's loyalty before the damage was dealt, or the creature's toughness\b/.test(lc(at))) rd.cap = 'victim';
  // c5c34c (Soul Burn): "… but not more than the amount of {B} spent on X, the player's life total before the damage was dealt, …": the
  // victim cap and the {B} that paid X (Game#cast obj.xColourSpent; effects.js 'victim_xb')
  else if (!rd.unread && /\bgain life equal to the damage dealt, but not more than the amount of \{b\} spent on x, the player's life total before the damage was dealt, the planeswalker's loyalty before the damage was dealt, or the creature's toughness\b/.test(lc(at))) rd.cap = 'victim_xb';
  else if (!rd.unread && /\bgains? life equal to [^.]*\bbut not more\b/.test(lc(at))) rd.unread = 'life gain cap: ' + lc(at).slice(lc(at).indexOf('but not more'), lc(at).indexOf('but not more') + 60);
  return rd;
}
function setWords(e, rd, w, f) {
  rd.form = 'set';
  const s = setOf(/\blife totals? becomes?\b|\blife total become\b/.test(w) ? w : f) || setOf(f);
  if (!s || s.unread) { rd.unread = (s && s.unread) || 'life total becomes: ' + (w || f).slice(0, 50); return rd; }
  Object.assign(rd, s);
  if (rd.to === 'n' && !e.n) { rd.unread = 'life total becomes: ' + (w || f).slice(0, 50); return rd; }
  // whose: "each player's" / "target player's" / "that player's" / "your" (the data's field when the words don't say)
  if (/^you may have your life total become\b/.test(w)) rd.may = true;
  const ws = /^(?:up to one )?(each player|target player|target opponent|that player|your|their)(?:'s)?\b/.exec((w || f).replace(/^you may have /, ''));
  rd.who = ws ? { 'each player': 'all', 'target player': 'aim', 'target opponent': 'aim', 'that player': 'that', your: 'you', their: 'that' }[ws[1]] : dataWho(e) || 'you';
  if (/^up to one\b/.test(w)) rd.upTo = true;
  return rd;
}

/** Read every life effect of a card (each ability's effects, nested ones too). */
function parse(def) {
  const W = { activated: null, triggers: null, statics: null, replacements: 'replacement', gyAbilities: null, handAbilities: null, loyaltyAbilities: null, manaAbilities: null, cmdAbilities: null };
  const walk = (effs, a, where) => { for (const e of effs || []) { if (!e) continue;
    if (LIFE_OPS.has(e.op)) { try { e.rd = read(e, a, def, where); } catch (err) { e.rd = { key: null, form: 'unread', unread: 'reader error: ' + err.message }; } }
    walk(e.sub, a, where); walk([].concat(e.then || []), a, where); walk([].concat(e.else || []), a, where);
    if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o), a, where); } };
  for (const k of Object.keys(W)) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walk(a.effects, a, W[k]); }
  if (def._lifeMods) delete def._lifeMods;
}

module.exports = { parse, read, mods, common, fullClause, subjectBefore, gainWords, partOfLife, setOf, setWords, modOf, subjectOf, dataWho, clauseOf, lifeClauses, body, lc, norm, numOf, LIFE_OPS };
