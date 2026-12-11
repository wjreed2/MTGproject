'use strict';
// Reader for the parts reveal and look_at (P45, 10 Dec): every wording decision about a "reveal" or "look at" effect is made
// here, once, when the card is loaded (read/look_at.js reads look_at effects with the same code). The handler (effects.js
// OPS.reveal / OPS.look_at -> peek) reads only the fields written under `e.rd`:
//
//   key, own, words   what it was read from (its own words, or the ability's clause when the data gave it none)
//   pub      true: revealed (701.20a: every player sees it); false: looked at (only the looker sees it)
//   form 'top'     the top N cards of a library: `whose`, `n` (a number; null = the effect's own amount e.n), `back`
//                  ('any': "then put them back in any order", the looker chooses the order), `mayShuffle` ("You may
//                  shuffle"), `toHand` ("reveal the top card and put it into your hand" in one effect), `may`
//        'until'   "reveal cards from the top of your library until you reveal <n> <kind> card(s)": `find` (as
//                  read/search_library.js descOf / fits), `want` (a number, or 'x' / 'qty': the effect's amount),
//                  `whose` ('you' only; another player's is unread)
//        'hand'    a player's whole hand: `whose`
//        'hand_random' "reveals a card at random from their hand": `whose` (the card is ctx.last for what follows)
//        'from_hand' "(you may) reveal a <kind> card from your hand" as a condition ("If you do") or with "any number of":
//                  `find`, `n` (number or 'any'), `may`
//        'shown'   "reveal it / them / that card / those cards": what the effect before found or drew (ctx.last)
//        'pick'    a pick from among the cards just looked at, filed as reveal / look_at: the fields of
//                  read/search_library.js pickWords (form 'among' / 'that' / 'rest' as `pick`, `find`, `n`, `to`, `rest`, ...)
//        'static'  information only, nothing to do when it resolves: `what` 'top_any_time' ("you may look at the top card of
//                  your library any time"), 'top_revealed' ("play with the top card of your library revealed"),
//                  'hands_revealed', 'exiled' ("you may look at cards exiled with ~ / for as long as it remains exiled")
//        'by'      read and done elsewhere: `by` 'search' (the search reveals what it finds, read/search_library.js rd.reveal),
//                  'explore' (OPS.explore), 'cost' (an additional cost / "As this enters, you may reveal ..." enters-tapped
//                  condition: game.js reads read/restriction.js / read/cost.js)
//        'shuffle' "then shuffle" / "that player shuffles" filed as reveal: `whose`
//        'unread'  not understood: the handler records a gap and does nothing
//   whose    'you' | 'aim' (target player / opponent: chosen as it goes on the stack) | 'that' (that player) | 'each'
//            (each player) | 'opps' (each opponent) | 'owner' (its owner / controller: runList's thatOwner)
//   unread   the words, when not understood

const { lc, num, assign, listOf } = require('./clauses');
const RSL = require('./search_library');
const VERB = { reveal: /\breveals?\b|\brevealed\b/, look_at: /\blooks? at\b/ };

const WHOSE = {
  your: 'you', 'target player\'s': 'aim', 'target opponent\'s': 'aim', 'that player\'s': 'that', 'each player\'s': 'each',
  'each opponent\'s': 'opps', 'that opponent\'s': 'that', 'an opponent\'s': 'opp', 'defending player\'s': 'defending', 'its owner\'s': 'owner', 'its controller\'s': 'owner',
};
const SUBJ = { 'target player': 'aim', 'target opponent': 'aim', 'that player': 'that', 'each player': 'each', 'each opponent': 'opps', they: 'that', 'its controller': 'owner', 'its owner': 'owner', "that creature's controller": 'owner', 'an opponent': 'opp', 'defending player': 'defending' };
const SUBJ_RE = '(target player|target opponent|that player|each player|each opponent|they|its controller|its owner|that creature\'s controller|an opponent|defending player)';

function read(e, a, def, cl) {
  if (!e || (e.op !== 'reveal' && e.op !== 'look_at')) return null;
  const own = lc(e.text).replace(/\.$/, '');
  const key = own + '|' + lc(a && a.text).length + '|' + ((e.target && e.target.who) || '') + '|' + (e.zone_to || '');
  if (e.rd && e.rd.key === key) return e.rd;
  if (cl === undefined && a && Array.isArray(a.effects) && listOf(a.effects, []).includes(e)) {
    walkAbility(a, def);
    if (e.rd && e.rd.key === key) return e.rd;
  }
  const at = clean(a && a.text, def);
  const words = clean(VERB[e.op].test(own) || !cl || (own && /\bthe rest\b/.test(own)) ? own : cl, def).replace(/\.$/, '');
  const rd = { key, own, words, form: null, pub: e.op === 'reveal' };
  e.rd = rd;
  classify(e, rd, words, at, a, def);
  return rd;
}

function clean(t, def) {
  let s = String(t || '');
  if (def && def.name) for (const nm of [def.name].concat(def.name.includes(' // ') ? def.name.split(' // ') : [], def.name.includes(',') ? [def.name.split(',')[0]] : []).filter(Boolean).sort((x, y) => y.length - x.length)) s = s.split(nm).join('~');
  return lc(s.replace(/\([^)]*\)/g, ' '));
}

function classify(e, rd, w0, at, a, def) {
  let w = w0;
  const set = (form, extra) => { rd.form = form; Object.assign(rd, extra || {}); return rd; };
  const unread = why => { rd.unread = why || w || '(no words)'; return set('unread'); };
  if (!w) return unread('(no words)');
  w = w.replace(/^(?:then|and|if you do),? /, '').replace(/^then /, '');
  // the search reveals what it finds (701.23a; read/search_library.js rd.reveal); explore reveals its own card (701.44a)
  if (/\bsearch(?:es)? (?:your|their|its owner's|target player's|that player's) library\b/.test(w) || (/^reveal (?:it|them|that card|those cards)\b/.test(w) && /\bsearch (?:your|their) library\b/.test(at) && !/\btop\b/.test(w))) return set('by', { by: 'search' });
  if (/\bexplores?\b/.test(w)) return set('by', { by: 'explore' });
  // information only
  if (/^(?:you may )?look at the top card of your library (?:at )?any time$/.test(w)) return set('static', { what: 'top_any_time', pub: false });
  if (/^(?:you |players )?play with the top card of (?:your|their) librar(?:y|ies) revealed$/.test(w)) return set('static', { what: 'top_revealed', pub: true });
  if (/^(?:players|your opponents|each player|each opponent) plays? with (?:their|his or her) hands? revealed$/.test(w)) return set('static', { what: 'hands_revealed', pub: true });
  if (/^(?:you may )?look at (?:the )?cards? exiled with (?:this [a-z]+|~)$|^you may look at (?:it|that card|those cards|them) for as long as (?:it|they) remains? exiled$/.test(w)) return set('static', { what: 'exiled', pub: false });
  // an "if it's a <kind> card, ..." the data holds as the effect's condition (the branch reader, P33, reads it)
  if ((e.condition || !rd.own) && /^if [^,]+, (?=(?:you may )?reveal\b)/.test(w)) w = w.replace(/^if [^,]+, /, '');
  // "Then shuffle." / "that player shuffles" filed as reveal (Transmute Artifact)
  if (/^(?:then )?shuffle$/.test(w)) return set('shuffle', { whose: 'you' });
  if (/^(?:then )?that player shuffles$/.test(w)) return set('shuffle', { whose: 'that' });
  // "each opponent reveals cards … until they reveal a land card, then puts those cards into their graveyard": the mill
  // filed beside it does it (effects.js mill, Consuming Aberration)
  if (/^(?:each opponent|target player|target opponent|its controller) reveals cards from the top of their library until they reveal a land card(?:, then puts those cards into their graveyard)?$/.test(w) && listOf(a && a.effects, []).some(x => x.op === 'mill')) return set('by', { by: 'mill' });
  // "As this land enters, you may reveal an Elemental card from your hand. If you don't, it enters tapped": the enters-tapped
  // condition game.js reads (read/restriction.js entersTapped 'reveal')
  if (/^as (?:this [a-z]+|~) enters(?: the battlefield)?, (?:you may )?reveal\b/.test(w)) return set('by', { by: 'cost' });
  // no subject in the words: the data's player ("… then reveals the top card of their library", Chaos Warp)
  if (/^reveals\b/.test(w)) { const who = e.target && e.target.who; const sj = { owner: 'its owner', controller: 'its controller', target_player: 'target player', target_opponent: 'target opponent', each_player: 'each player', each_opponent: 'each opponent' }[who]; if (!sj) return unread(w); w = sj + ' ' + w; }
  rd.may = /^you may\b/.test(w);
  w = w.replace(/^you may /, '');
  let m;
  // "reveal it" / "reveal that card" / "reveal those cards": what the effect before found or drew
  if ((m = /^reveal (it|them|that card|those cards|the card|the cards)( and put (?:it|that card|them) into your hand)?$/.exec(w))) { const L = listOf(a && a.effects, []), nx = L[L.indexOf(e) + 1]; return set('shown', { plural: /them|those|cards/.test(m[1]), toHand: !!m[2] && !(nx && nx.op === 'draw') }); }   // a draw filed after it puts the card (Sarinth Steelseeker)
  // "target opponent reveals a card at random from their hand"
  if ((m = new RegExp('^(?:' + SUBJ_RE + ' )?reveals? a card at random from (?:their|your) hand$').exec(w))) {
    const whose = m[1] ? SUBJ[m[1]] : 'you';
    if (!whose || whose === 'defending' || whose === 'opp') return unread(w);
    return set('hand_random', { whose });
  }
  // a whole hand
  if ((m = new RegExp('^(?:' + SUBJ_RE + ' )?(reveals?|looks? at) (?:their|his or her|your) hand$').exec(w)) || (m = /^(?:()(look at) )(target player's|target opponent's|that player's|an opponent's|each opponent's|its controller's) hand$/.exec(w))) {
    const whose = m[3] ? WHOSE[m[3]] : m[1] ? SUBJ[m[1]] : 'you';
    if (!whose || whose === 'defending') return unread(w);
    return set('hand', { whose: whose === 'opp' ? 'aim' : whose, pub: /reveal/.test(m[2]) });
  }
  // "you may reveal a Dinosaur card from your hand" / "reveal any number of blue cards in your hand"
  if ((m = /^reveal (a|an|one|two|three|any number of) ([a-z ,]+?) cards? (?:from|in) your hand$/.exec(w))) {
    const d = RSL.descOf(m[2]);
    if (!d || d.any) return unread(w);
    if (a && a.kind === 'replacement') return set('by', { by: 'cost' });
    return set('from_hand', { find: { alts: d.alts }, n: m[1] === 'any number of' ? 'any' : num(m[1]) });
  }
  // the top N of a library
  { const re = new RegExp('^(?:' + SUBJ_RE + ' )?(?:(?:shuffles? (?:your|their) library, then )?)(reveals?|looks? at) the top (card|(\\w+) cards) of (your|their|target player\'s|target opponent\'s|that player\'s|that opponent\'s|each player\'s|each opponent\'s|an opponent\'s|defending player\'s|its owner\'s) library(.*)$');
    if ((m = re.exec(w))) {
      let whose = WHOSE[m[5]];
      if (m[5] === 'their') whose = m[1] ? SUBJ[m[1]] : null;
      else if (m[1] && m[5] === 'your') return unread(w);           // another player looks at your library (piles)
      if (!whose || whose === 'defending' || whose === 'opp') return unread(w);
      if (/^shuffle/.test(w.replace(SUBJ_RE, '').trim()) || /\bshuffles? (?:your|their) library, then\b/.test(w)) rd.shuffleFirst = true;
      let n = m[4] ? (m[4] === 'x' ? null : num(m[4])) : 1;
      if (m[4] && n == null && m[4] !== 'x') return unread(w);
      let tail = m[6].trim().replace(/^,\s*/, '');
      if (/^where x is\b/.test(tail)) { if (!e.n) return unread(w); tail = ''; }
      if (n == null && !e.n) return unread(w);
      const extra = {};
      if ((m = /^(?:,? ?then )?(?:put them back in any order|put them back on top of your library in any order)(?:\. you may shuffle(?: your library)?)?$/.exec(tail))) { extra.back = 'any'; extra.mayShuffle = /shuffle/.test(tail); tail = ''; }
      else if (/^and put (?:it|that card) into your hand$/.test(tail)) { extra.toHand = true; tail = ''; }
      if (tail) return unread(w);
      if (whose !== 'you' && whose !== 'each' && extra.toHand) return unread(w);
      return set('top', Object.assign({ whose, n }, extra));
    } }
  if ((m = /^(reveal|look at) that many cards from the top of your library$/.exec(w))) { if (!e.n) return unread(w); return set('top', { whose: 'you', n: null }); }
  // "reveal cards from the top of your library until you reveal a creature card"
  const hitTo = /\. put that card into your hand$/.test(w) ? 'hand' : null;     // "… Put that card into your hand" in the same effect
  w = w.replace(/\. put that card [^.]*$/, '');
  let share = null;
  if (/ cards? that shares a creature type with it$/.test(w)) { share = 'evt'; w = w.replace(/ that shares a creature type with it$/, ''); }
  if ((m = /^(?:shuffle your library, then )?reveal cards from the top of (?:your library|it) until you reveal (a|an|one|two|three|four|five|x) ([a-z ,]+?) cards?$/.exec(w))) {
    const d = RSL.descOf(m[2]);
    if (!d || d.any || / and |,/.test(m[2])) return unread(w);
    const want = m[1] === 'x' ? 'x' : num(m[1]);
    if (want === 'x' && !e.n) return unread(w);
    return set('until', { whose: 'you', find: { alts: d.alts }, want, pub: true, shuffleFirst: /^shuffle/.test(w), share, hitTo });
  }
  // "until you reveal a number of Zombie creature cards equal to the number of Zombies sacrificed this way" (Empty the
  // Laboratory): the number is the amount's words (`wantWords`, worked out by filter.js quantity)
  if ((m = /^reveal cards from the top of your library until you reveal a number of ([a-z ]+?) cards? equal to (.+)$/.exec(w))) {
    const d = RSL.descOf(m[1]);
    if (!d || d.any || / and |,/.test(m[1])) return unread(w);
    return set('until', { whose: 'you', find: { alts: d.alts }, want: 'words', wantWords: m[2], pub: true });
  }
  // a pick from among the cards just looked at (the destinations read/search_library.js reads)
  if (/^(?:and )?(?:put )?the rest on the bottom of your library in (?:a random|any) order$/.test(w)) { const p = RSL.pickWords(w, {}); if (p.form === 'rest' && !p.unread) return set('pick', { pick: 'rest', rest: p.rest, pub: false }); }
  if (/\bfrom among them\b|\bof them\b|\bof those cards\b|\brevealed this way\b|^put that card\b/.test(w) && !/\bopponent\b|\bpiles?\b|\bthat player\b/.test(w)) {
    const chosen = / cards? of the chosen type\b/.test(w);
    const w2 = w.replace(/ (cards?) of the chosen type\b/, ' $1').replace(/ and put the revealed cards into your hand$/, ' and put them into your hand');
    let p; try { p = RSL.pickWords((rd.may ? 'you may ' : '') + w2, {}); } catch (_) { p = { unread: w }; }
    if (chosen && p && !p.unread) { p.chosenType = true; if (p.find && p.find.any) p.find = { alts: [{ types: [], notTypes: [], subs: [], supers: [], notSupers: [], colours: [] }] }; }
    // "put all land cards revealed this way into your hand" (Mulch)
    if ((m = /^put all ([a-z ]+?) cards? revealed this way (into your hand|onto the battlefield|into your graveyard)$/.exec(w))) { const d = RSL.descOf(m[1]); if (d && !d.any) p = { form: 'among', n: 'all', find: { alts: d.alts }, to: /hand/.test(m[2]) ? 'hand' : /graveyard/.test(m[2]) ? 'graveyard' : 'battlefield' }; }
    if (p.unread || !p.form) { const f = e.target && e.target.object; const q = f && f.text ? require('./filter').qualifierUnread(f) : null; return unread(q ? 'qualifier: ' + q : w); }
    // "a noncreature, nonland card": every one of the non- words (descOf reads a comma list as alternatives)
    if ((m = /\b(non[a-z]+(?:, non[a-z]+)+) cards?\b/.exec(w)) && !/ or /.test(m[1]) && p.find && p.find.alts) p.find = { alts: [Object.assign({}, p.find.alts[0], { notTypes: [...new Set(p.find.alts.flatMap(x => x.notTypes))] })] };
    if (rd.may) p.may = true;
    if (p.form === 'among' && !p.to) return unread(w);
    return set('pick', { pick: p.form, find: p.find, n: p.n, to: p.to, rest: p.rest || null, tapped: !!p.tapped, upTo: !!p.upTo, reveal: !!p.reveal || e.op === 'reveal', pickMay: !!p.may, chosenType: !!p.chosenType });
  }
  return unread(w);
}

function walkAbility(a, def) {
  for (const op of ['reveal', 'look_at']) {
    const map = assign(a, op, VERB[op]);
    for (const [e, { clause }] of map) read(e, a, def, clause || '');
  }
}

// The destination of the looked-at set filed as another op: "You may put a creature or enchantment card from among them into
// your hand" filed as draw / bounce (Commune with the Gods). Those readers take any card; a pick of a kind is read here with
// read/search_library.js pickWords and kept on e.rdLook (the handler wrapper in effects.js runs pickLooked with it).
const LOOK_DEST_OPS = new Set(['draw', 'bounce']);
function destinations(a, def) {
  const list = listOf(a.effects, []);
  if (!list.some(e => e.op === 'reveal' || e.op === 'look_at')) return;
  for (const e of list) {
    if (!LOOK_DEST_OPS.has(e.op) || !e.text) continue;
    const w = clean(e.text, def).replace(/\.$/, '');
    if (!/\bfrom among them\b/.test(w)) continue;
    let p; try { p = RSL.pickWords(w, {}); } catch (_) { p = null; }
    if (!p || p.unread || p.form !== 'among' || !p.find || p.find.any || p.to !== (e.op === 'draw' || e.op === 'bounce' ? 'hand' : p.to)) continue;
    e.rdLook = Object.assign({}, p);
  }
}

function parse(def) {
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities']) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) { walkAbility(a, def); destinations(a, def); } }
}

/** For the handler: does card definition d fit an rd.find? (read/search_library.js's matching, so both parts agree) */
const fits = (find, d) => RSL.fits(find, d, {});

module.exports = { parse, read, fits, VERB };
