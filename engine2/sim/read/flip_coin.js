'use strict';
// Reader for the part flip_coin (P26c, 10 Dec): how a coin is flipped (705), read once when the card is loaded.
// effects.js OPS.flip_coin and filter.js flipCoins read e.rd / def.coinThumb only:
//
//   form   'one'    "flip a coin" (the effects under it are the win's; "if you lose the flip" is a branch of its own)
//          'until'  "flip a coin until you lose a flip" (ctx.coin.w: the flips won, for "for each flip you won")
//          'thumb'  Krark's Thumb: "if you would flip a coin, instead flip two coins and ignore one" (def.coinThumb: a win is
//                   3 in 4, the player keeping the better coin)
//   may    "you may flip a coin" (the AI flips; the person is asked)
//   unread the words, when not understood (the handler records a gap and does nothing): several coins ("flip five coins",
//          "flip a coin for each …"), each player flips, "a number of times", Edgar's two-headed coin.

const { lc, sentences } = require('./clauses');
const VERB = /\bflips? (?:a|two|three|four|five|that many|\d+) coins?\b|\bflip a coin\b/;

function readWords(s, at) {
  s = s.replace(/^.*?\.["”] then (?=flip a coin\b)/, '').replace(/^then /, '').replace(/^.*?(?:,|\band) then (?=flip a coin\b)/, '').replace(/^.*?, (?=flip a coin\b)/, '').trim();
  if (/^if you would flip a coin, instead flip two coins and ignore one$/.test(s)) return { form: 'thumb' };
  // e2 (Edgar, King of Figaro): "Two-Headed Coin — The first time you flip one or more coins each turn, those coins come up heads and
  // you win those flips." (def.coinFirstHeads: filter.js flipCoins wins this player's first flip each turn)
  if (/^(?:[a-z' -]+ — )?the first time you flip one or more coins each turn, those coins come up heads and you win those flips$/.test(s)) return { form: 'first_heads' };
  if (/^flip a coin(?:\. (?:if you (?:win|lose) the flip|for each flip you won).*)?$/.test(s)) return { form: 'one', may: false };
  if (/^you may flip a coin$/.test(s)) return { form: 'one', may: true };
  // e3e415 (Fickle Efreet): "flip a coin at end of combat. If you lose the flip, …": the flip and the branch after it at end of combat
  // (effects.js flip_coin rd.later: a delayed trigger of this ability, 603.7)
  if (/^flip a coin at end of combat$/.test(s) && /\bflip a coin at end of combat\. if you (?:win|lose) the flip\b/.test(String(at || '').toLowerCase())) return { form: 'one', may: false, later: 'combat' };
  if (/^choose a source you control and flip a coin$/.test(s)) return { form: 'one', may: false };   // trip3 (Desperate Gambit: the choice is the choose effect's, read/choose.js source_pick)
  if (/^flip a coin until you lose a flip$/.test(s)) return { form: 'until', may: false };
  // e2 (Ral Zarek, Guest Lecturer): "Flip five coins. Target opponent skips their next X turns, where X is the number of coins that came up heads" (no call: ctx.coinHeads)
  { const hm = /^flip (two|three|four|five|six|seven) coins$/.exec(s); if (hm && /\bwhere x is the number of coins that came up heads\b/.test(String(at || ''))) return { form: 'heads', may: false, n: { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 }[hm[1]] }; }
  // e2 (Squee's Revenge): "Choose a number. Flip a coin that many times or until you lose a flip, whichever comes first" (the chosen number caps the wins)
  if (/^flip a coin that many times or until you lose a flip, whichever comes first$/.test(s)) return { form: 'until', may: false, max: 'chosen' };
  if (/^flip a coin for each opponent you have$/.test(s)) return { form: 'one', may: false, perOpp: true };
  if (/^flip a coin for each creature that isn'?t an? [a-z]+(?:, [a-z]+)*,? or (?:an? )?[a-z]+$/.test(s)) return { form: 'one', may: false, perCreature: true };   // e2 (Rakdos, the Showstopper: read/repeat_for_each.js 'coin_destroy' flips once per creature)   // T326 (Mutalith Vortex Beast: read/repeat_for_each.js 'flip_per_opp' flips once per opponent)
  return null;
}

const CLASH = /^you and target opponent each flip a coin\. [^.]+? deals (\d+|one|two|three) damage to each player whose coin comes up tails\. repeat this process until both players'? coins come up heads on the same flip\.?$/;
const PER_FLIP = /^whenever [^,]+ attacks, choose a number between 1 and 5\. flip that many coins\. for each flip you win, draw a card\. for each flip you lose, [^.]+? deals (\d+) damage to you\. if you won five flips this way, you may cast spells from your hand this turn without paying their mana costs\.?$/;
function read(e, a, def) {
  if (!e || e.op !== 'flip_coin') return null;
  const own = lc(e.text).replace(/\.$/, '');
  let s = own && VERB.test(own) ? own : '';
  if (!s && a && a.text) { const hit = sentences(a.text).map(x => x.replace(/\.$/, '')).filter(x => VERB.test(x)); if (hit.length === 1) s = hit[0]; }
  if (a && a.kind === 'replacement' && a.text) s = lc(a.text).replace(/\.$/, '');
  if (!s && !lc(a && a.text) && !own) s = 'flip a coin';                      // no words anywhere: the data's fields alone
  const key = s + '|' + ((def && def.name) || '');
  if (e.rd && e.rd.key === key) return e.rd;
  let rd = (s && readWords(s, lc(a && a.text))) || null;
  // T326 (Mana Clash): "You and target opponent each flip a coin. ~ deals 1 damage to each player whose coin comes up tails. Repeat
  // this process until both players' coins come up heads on the same flip.": the whole loop (effects.js flip_coin 'clash'); the
  // damage and the repeat after it are its words (rdBy)
  if (!rd && a) { const m = CLASH.exec(lc(a.text).trim());
    if (m) { rd = { form: 'clash', n: +m[1] || ({ one: 1, two: 2, three: 3 })[m[1]] || 1 }; const i = Array.isArray(a.effects) ? a.effects.indexOf(e) : -1;
      if (i >= 0) for (const x of a.effects.slice(i + 1, i + 3)) if (x && (x.op === 'damage' || x.op === 'branch')) try { Object.defineProperty(x, 'rdBy', { value: 'flip_coin', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ } } }
  // trip3 (Yusri, Fortune's Flame): "choose a number between 1 and 5. Flip that many coins. For each flip you win, draw a card. For each
  // flip you lose, ~ deals 2 damage to you. If you won five flips this way, you may cast spells from your hand this turn without paying
  // their mana costs.": the whole run of flips (effects.js flip_coin 'per_flip'); the draw, the repeat with its damage and the branch
  // with its permission after it are its words (rdBy)
  if (a && (!rd || rd.unread)) { const m = PER_FLIP.exec(lc(a.text).replace(/\s+/g, ' ').trim());
    if (m) { rd = { form: 'per_flip', dmg: +m[1], allN: 5 };
      const claim = x => { if (!x || typeof x !== 'object') return; try { Object.defineProperty(x, 'rdBy', { value: 'flip_coin', enumerable: false, configurable: true, writable: true }); } catch (_) {} for (const y of [].concat(x.sub || [])) claim(y); };
      for (const y of [].concat(e.sub || [])) claim(y);
      const i = Array.isArray(a.effects) ? a.effects.indexOf(e) : -1;
      if (i >= 0) for (const x of a.effects.slice(i + 1)) if (x && (x.op === 'repeat_for_each' || x.op === 'branch')) claim(x); } }
  rd = rd || { unread: s || lc(a && a.text) || '(no words)' };
  rd.key = key;
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}

function parse(def) {
  if (!def) return def;
  const { listOf } = require('./clauses');
  def.coinThumb = false; if (def.coinFirstHeads) def.coinFirstHeads = false;   // (no new key on every card: the lock's reading signatures)
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    for (const e of listOf(a.effects, [])) if (e.op === 'flip_coin') { const rd = read(e, a, def); if (rd && rd.form === 'thumb') def.coinThumb = true; if (rd && rd.form === 'first_heads') def.coinFirstHeads = true; }
  }
  return def;
}
module.exports = { read, parse, readWords };
