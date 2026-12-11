'use strict';
// Reader for the part tuck (P20, 9 Dec): every wording decision about an effect that puts cards into a library is made
// here, once, when the card is loaded. The handler (effects.js OPS.tuck, removal() for a tuck, and the tuck cases of
// runList) reads only the fields written under `e.rd`:
//
//   key, own, words   what it was read from (its own words, or the ability's clause when the data gave it none)
//   form   'permanent'   permanents on the battlefield into their OWNERS' libraries (a target, several, all of a kind, this
//                        permanent, the event's object): removal() picks them; `pos` says where
//          'rest'        the cards just looked at / revealed that are still in the library (ctx.revealed): "put the rest
//                        on the bottom of your library in a random order / in any order", "… on top in any order"
//          'hand'        cards from a hand: `n` (a number, 'all' = the whole hand, 'any' = any number), `who` 'you' | 'each'
//          'graveyard'   cards from a graveyard: `n` (number, 'all', 'any'), `targeted`, `who` 'you' | 'each' | 'player'
//          'self_spell'  this spell, as it finishes resolving ("Shuffle Blue Sun's Zenith into its owner's library")
//          'self_gy'     this card, from a graveyard ("When Vigor is put into a graveyard from anywhere, shuffle it into its
//                        owner's library")
//          'exiled'      what this ability exiled (ctx.exiled) or exiled with this permanent, into the library
//          'by'          another part's code does this clause (`by`: 'draw' = read/draw.js's wheel; 'counter' = a countered
//                        spell's "instead" destination, runList; 'search' = a search's own shuffle)
//          'unread'      not understood: the handler records a gap and does nothing
//   pos    'top' | 'bottom' | 'shuffle' | 'nth' (`nth`: 2 = second from the top, 3 = third) | 'choice' (the owner chooses
//          the top or the bottom) | 'choice_nth' (the owner chooses `nth` from the top or the bottom)
//   order  'random' | 'any' (the player who puts them there chooses the order, 401.4) | null (one card)
//   may, upTo, n, targeted, who, anaphor, chooser ('owner' | 'you'), gy (form 'hand': the graveyard goes in too)
//   unread   the words, when not understood

const { lc, num, assign, listOf } = require('./clauses');
const VERB = /\blibrar(?:y|ies)\b|\bon the bottom\b|\bon top\b/;
const NTH = { second: 2, third: 3, fourth: 4, fifth: 5 };

function read(e, a, def, cl) {
  if (!e || e.op !== 'tuck') return null;
  const own = lc(e.text).replace(/\.$/, '');
  const f = (e.target && e.target.object) || {};
  const key = own + '|' + lc(a && a.text).length + '|' + ((e.target && e.target.who) || '') + '|' + (f.text || '') + '|' + (e.zone_from || '') + '|' + (e.library_position || '') + '|' + lc(e.condition && e.condition.text) + '|' + (e.rdBy || '');
  if (e.rd && (e.rd.key === key || (e.rd.form && (!own || e.rd.own === own)))) return e.rd;
  if (cl === undefined && a && Array.isArray(a.effects) && listOf(a.effects, []).includes(e)) {
    walkAbility(a, def);
    if (e.rd && e.rd.key === key) return e.rd;
  }
  const words = (VERB.test(own) ? own : lc(cl || own)).replace(/\.$/, '');
  const rd = { key, own, words, form: null };
  e.rd = rd;
  classify(e, rd, words, lc(a && a.text), a, def);
  return rd;
}

const own0 = e => lc(e && e.text).replace(/\.$/, '');

function posOf(w, e) {
  const m = /\b(second|third|fourth|fifth) from the top\b/.exec(w);
  if (m && /\bor (?:on )?the bottom\b|\bor on the bottom\b/.test(w)) return { pos: 'choice_nth', nth: NTH[m[1]] };
  if (m) return { pos: 'nth', nth: NTH[m[1]] };
  if (/\b(?:their|your|its owner'?s|the) choice of the top or bottom\b|\bon the top or bottom\b|\btop or bottom of\b/.test(w)) return { pos: 'choice' };
  if (/\bshuffles?\b[^.]*\binto\b[^.]*\blibrar/.test(w)) return { pos: 'shuffle' };
  if (/\bon (?:the )?bottom\b|\bon the bottom\b/.test(w)) return { pos: 'bottom' };
  if (/\bon top\b|\bon the top\b/.test(w)) return { pos: 'top' };
  if (e.library_position === 'shuffled') return { pos: 'shuffle' };
  if (e.library_position === 'top' || e.library_position === 'bottom') return { pos: e.library_position };
  return null;
}

function classify(e, rd, w0, at, a, def) {
  let w = w0;
  const f = (e.target && e.target.object) || {}, who = (e.target && e.target.who) || null;
  const cond = lc(e.condition && e.condition.text);
  const set = (form, extra) => { rd.form = form; Object.assign(rd, extra || {}); return rd; };
  const unread = why => { rd.unread = why || w || '(no words)'; return set('unread'); };
  if (e.rdBy) return set('by', { by: e.rdBy });
  if (/^if that spell is countered this way\b/.test(cond) || / instead of into (?:that player'?s|its owner'?s|their|his or her) graveyard$/.test(w)) { const p = posOf(w, e); return set('by', Object.assign({ by: 'counter' }, p || { pos: null })); }
  if (!w) return unread('(no words)');
  w = w.replace(/^(?:if you do|when you do|then|and),? /, '');
  if (/^if [^,]+, (?:instead )?(?:you may )?(?:put|shuffle)\b/.test(w)) { w = w.replace(/^if [^,]+, /, ''); rd.branchLead = true; }
  rd.may = /^you may (?:put|shuffle)\b/.test(w);
  rd.upTo = !!(e.target && e.target.up_to) || /\bup to (?:\w+|x) (?:other )?target\b|\bany number of target\b/.test(w);
  rd.targeted = /\btarget\b/.test(w);
  rd.order = /\bin a random order\b/.test(w) ? 'random' : /\bin any order\b/.test(w) ? 'any' : null;
  { const p = posOf(w, e); if (p) Object.assign(rd, p); }
  // a replacement ("If ~ would be put into a graveyard from anywhere, … shuffle it into its owner's library instead")
  if (a && a.kind === 'replacement') return unread('replacement: ' + w);
  if (/\binstead\b/.test(w) && !(e.condition || rd.branchLead)) return unread(w);
  w = w.replace(/^instead /, '').replace(/ instead$/, '');
  rd.words = w;
  // "… into its owner's library just beneath the top X cards of that library, where X is the result" (Underdark Rift): X + 1
  // from the top, X the effect's number (F.quantity: the die's result)
  if (/ just beneath the top x cards of (?:that|its owner'?s|their) library, where x is [^,]+$/.test(w) && e.n && e.n.kind === 'x') { w = w.replace(/ just beneath the top x cards of [^,]+, where x is [^,]+$/, ''); rd.pos = 'nth'; rd.nth = 'x'; }
  // "{5}{B}{B}: Put this card from your graveyard on top of your library" (Champion of Stray Souls)
  { const m = /^put (?:this card|~) from your graveyard on (?:the )?(top|bottom) of your library$/.exec(w); if (m) return set('self_gy', { pos: m[1] }); }
  // "Put one of them into your hand, put one of them on the bottom of your library, and exile one of them" (Expressive
  // Iteration): N of the cards looked at that are left (`n`)
  { const m = /^put (one|two|three) of them on (?:the )?(bottom|top) of your library$/.exec(w); if (m && /\b(?:look at|reveal) the top\b/.test(at)) return set('rest', { n: num(m[1]), pos: m[2], order: null }); }
  if (/\bunless\b|\bfor each\b|\bat random\b|\bchosen\b|\bwhere x is\b|\bpiles?\b|\bnot cast\b|\bweren'?t cast\b|\bthat (?:player|opponent) puts\b|\beach opponent\b|\bexcept\b|\bshares?\b|\bmilled\b/.test(w)) return unread(w);
  // "Shuffle this creature and target creature with a stun counter on it into their owners' libraries" (Floodpits Drowner):
  // the data splits one clause in two; the second piece ("and target creature … into their owners' libraries") takes the
  // clause's place, and the first is only this permanent
  if (!rd.pos && /^target\b/.test(w) && /^and target\b/.test(own0(e))) { const p = posOf(at, e); if (p) Object.assign(rd, p); }
  if (f.or_self && !f.types && !f.sub && /^(?:put|shuffle) (?:this (?:creature|permanent|artifact|enchantment|land)|~)$/.test(own0(e))) rd.targeted = false;
  // "Each player shuffles their hand and graveyard into their library" (Time Reversal, Timetwister): the hand here, the
  // graveyard as its own piece below (`gy`); the data's second piece "and graveyard into their library" is part of this one
  if (/^and graveyard into (?:their|your) librar(?:y|ies)$/.test(own0(e))) return set('by', { by: 'hand_gy' });
  if (!rd.pos) return unread(w);

  // the rest of the cards looked at / revealed
  if (/\b(?:the rest|the others?|the other cards?|all other cards revealed this way|the revealed cards|those cards|the remaining cards|all the cards revealed this way|the cards revealed this way)\b/.test(w)
      || /^the rest$/.test(lc(f.text)) || (e.zone_from === 'library' && !f.types)) {
    if (rd.pos !== 'bottom' && rd.pos !== 'top') return unread(w);
    if (/\bfrom your hand\b|\bgraveyard\b|\bexiled?\b/.test(w)) return unread(w);
    return set('rest', { order: rd.order || (/\band the other\b|\bthe other on\b/.test(w) ? null : null) });
  }
  // this spell
  if (e.zone_from === 'stack' || /^shuffle (?:~|this (?:spell|card)|[a-z',\- ]+?) into its owner'?s library$/.test(w) && (f.or_self) && (e.zone_from === 'stack' || /\b(?:instant|sorcery)\b/.test([...((def && def.types) || [])].join(' ')))) {
    if (f.or_self) return set('self_spell');
    return unread(w);
  }
  // from a hand
  if (e.zone_from === 'hand' || /\bfrom (?:your|their) hands?\b|\b(?:shuffles?|put) (?:the cards from |all the cards in |the cards in )?(?:your|their) hands?\b|\bshuffle your hand\b/.test(w)) {
    const gy = /^(?:each player )?shuffles? (?:your|their) hands? and graveyards? into (?:your|their) librar(?:y|ies)\b/.test(w);
    if (/\bgraveyard\b/.test(w) && !gy) return unread(w);
    if (gy) { const each = who === 'each_player' || /\beach player\b/.test(w + ' ' + at.slice(0, 40)); return set('hand', { n: 'all', who: each ? 'each' : 'you', gy: true }); }
    const each = who === 'each_player' || /\beach player\b/.test(w + ' ' + at.slice(0, 40));
    const m = /\bputs? (\w+|any number of|x) cards? from (?:your|their) hand\b/.exec(w);   // ("target opponent puts a card from their hand": Chittering Rats)
    const all = !m && /\b(?:the cards from|all the cards in|the cards in|cards in) (?:your|their) hands?\b|\bshuffles? (?:your|their) hands?\b|\bput (?:your|their) hands?\b/.test(w);
    const n = all ? 'all' : m ? (m[1] === 'any number of' ? 'any' : m[1] === 'x' ? 'x' : num(m[1])) : (e.n && e.n.kind === 'fixed' ? e.n.value : null);
    if (n == null) return unread(w);
    // "target opponent / target player puts a card from their hand on top of their library" (Chimney Imp): that player's hand,
    // and that player chooses the card (effects.js tuck)
    const tgt = !each && /^target_(?:opponent|player)$/.test(who || '') && /^(?:then )?target (?:opponent|player) puts\b/.test(w);
    return set('hand', { n, who: each ? 'each' : tgt ? 'target' : 'you' });
  }
  // from a graveyard
  if (e.zone_from === 'graveyard' || /\bgraveyards?\b/.test(w)) {
    if (/\bhand\b/.test(w)) return unread(w);
    if (f.or_self && !f.types) return set('self_gy');
    const each = who === 'each_player' || /\beach player\b/.test(w);
    const pl = who === 'target_player' || /\btarget player\b/.test(w) ? 'player' : each ? 'each' : 'you';
    if (/\bfrom a graveyard\b|\bfrom an opponent'?s graveyard\b|\bfrom any graveyard\b/.test(w) && !rd.targeted) return unread(w);
    const all = f.all || /\b(?:shuffles? )?(?:your|their|his or her|its owner'?s) graveyards? into\b|\ball cards from (?:your|their) graveyard\b|\beach card in your graveyard\b/.test(w);
    const m = /\b(?:put|shuffle|shuffles) (?:up to )?(\w+|any number of) (?:other )?target\b/.exec(w) || /\b(?:put|shuffle|shuffles) (?:up to )?(\w+) [a-z ]*?cards? from\b/.exec(w);
    const n = all ? 'all' : (e.target && e.target.n_targets) || (m ? (m[1] === 'any number of' ? 'any' : num(m[1])) : null);
    if (n == null) return unread(w);
    return set('graveyard', { n, who: rd.targeted && pl === 'you' && !/\byour graveyard\b/.test(w) ? 'any' : pl, fromAny: rd.targeted && /\bfrom a graveyard\b/.test(w) });
  }
  // what was exiled
  if (e.zone_from === 'exile' || /\bexiled\b/.test(w)) {
    if (/^(?:put|shuffle) (?:the exiled cards?|all cards exiled with (?:this|~)[a-z ]*?)(?: (?:on the bottom of|into) (?:your|its owner'?s|their owners?'?) librar(?:y|ies))?(?: in a random order)?$/.test(w)
      || /^(?:put|shuffle) (?:the exiled cards?|all cards exiled with [a-z ~]+?) (?:on the bottom|into)/.test(w)) return set('exiled');
    return unread(w);
  }
  // a permanent
  if (/\bspell\b/.test(w) || (f.types || []).includes('spell')) return unread(w);
  const anaphor = /^(?:then )?(?:you may )?(?:put|shuffle) (?:that creature|that land|that artifact|that permanent)\b/.test(w) ? 'that'
    : /^(?:then )?(?:you may )?(?:put|shuffle) (?:it|them)\b/.test(w) ? 'it' : null;
  rd.chooser = /\bowner (?:puts|shuffles)\b|\btheir choice\b|\bits owner'?s choice\b/.test(w) ? 'owner' : 'you';
  { const q = qualifierUnread(f); if (q) return unread('qualifier: ' + q); }
  if (f.types || f.or_self || f.all || f.sub || f.controller || f.text || who === 'any' || anaphor
      || /\b(?:target|another target|up to|all|each|this|enchanted|equipped)\b/.test(w))
    return set('permanent', { anaphor, self: !!(f.or_self && !f.types && !f.sub) });
  return unread(w);
}

function walkAbility(a, def) {
  const map = assign(a, 'tuck', VERB);
  for (const [e, { clause }] of map) read(e, a, def, clause);
}

function parse(def) {
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities']) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walkAbility(a, def); }
}


// What filter.js cannot read in a filter's free text (interpretText leaves words it does not know; those that are not
// subtypes make F.matches skip): the reading marks such a filter unread instead of letting it fail at the table.
let SUBS = null;
function qualifierUnread(f, words) {
  if (!f || !f.text) return null;
  const F = require('../filter');
  const t = F.interpretText(f.text);
  SUBS = SUBS || new Set(require('../subtypes.json'));
  const bad = (t.words || []).filter(w => !SUBS.has(w) && !SUBS.has(w.replace(/s$/, '')) && !SUBS.has(w.replace(/es$/, '')));
  return bad.length ? f.text : null;
}

module.exports = { qualifierUnread, parse, read, VERB };
