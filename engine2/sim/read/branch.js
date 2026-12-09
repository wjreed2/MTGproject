'use strict';
// The branch part (P7): the words of a condition ("if you do", "if this spell was kicked", "if you control three or more
// artifacts", "if you gained life this turn", "otherwise", …), read ONCE into plain fields on the condition (cond.rd). The
// evaluator (filter.js condition → evalRd) reads cond.rd only, and effects.js runList reads its flow from it ("otherwise",
// "instead", "if you do" after a "you may pay").
//
// cond.rd = { k, … } where k is one of:
//   may          "you may …" (the may is asked where the effect runs; as a condition it holds)
//   did          "if you do" / "when you do" / "if they do" / "if a player does" (neg: "if you don't" / "if you can't" /
//                "if they don't" …): the action just before it was done (ctx.prevDid). when: a reflexive "when you do" (603.12)
//   otherwise    the other arm of the condition just before it
//   paid         a fact of how this spell was cast: what = kicked | bargained | gift | madness | freerunning | harmonize |
//                impending | offspring | foretold | escaped; neg: "wasn't kicked", "if the gift wasn't promised", "unless it escaped"
//   cast_from    zone = graveyard | exile | hand; neg: "anywhere other than your hand", "if you didn't cast it from your hand"
//   cast_main    "if you cast this spell during your main phase" (addendum)
//   commander    "if you control a commander (as you cast this spell)" (903.3d)
//   mana_spent   n: "if N or more mana was spent to cast it" (neg: "unless …")
//   gy_count     your graveyard: n (none: no), words (card kinds, or: "and/or"): "seven or more cards", "three or more
//                instant and/or sorcery cards", "no cards"
//   gy_types     n card types among cards in your graveyard (delirium: 4)
//   gy_mvs       n mana values among cards in your graveyard
//   opp_gy       an opponent has n or more cards in their graveyard
//   hand         your hand: cmp (>= <= = < >), n
//   control      you control <clause> (counted by the filter part's controlClause)
//   control_or   you control n or more of subtype a and/or b
//   opp_more     an opponent controls more <what> than you (lands)
//   life         your life: cmp, n
//   opp_life     an opponent has n or less life
//   life_start   your life is less than your starting life total; more: at least n more than it
//   turn         this turn's history: what = attacked | died | gained | opp_lost | player_lost | lost_none | no_spell |
//                token | land_entered | sacrificed (word); n (at least); neg ("unless you attacked this turn")
//   your_turn    it's your turn (neg: "unless it's your turn")
//   monarch      who = you | not_you | opp
//   blessing     you have the city's blessing (neg: "unless")
//   party        you have a full party
//   dungeon      you've completed a dungeon
//   x            X: cmp, n ("if X is 5 or more")
//   flip         a coin flip: win (or lose); n: at least that many wins
//   discarded    the card just discarded (ctx.discarded) is a <type> card (neg: a non<type> card); type null: any card
//   card_type    the card this ability just handled is (neg: is not) a <type> card: type
//   pt           its / this creature's / that creature's power or toughness: who (its | this | that), stat, cmp, n
//   text         not one of the above: still read by the older text path in filter.js condition (NOT this part's fields)
// and on every rd: instead (the condition's own words say "instead").
// The flow words of an effect (insteadOf: its words or its lone sub's say "instead") are read here too.

const lc = s => String(s == null ? '' : s).toLowerCase();
const WORD = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20 };
const num = w => (WORD[w] != null ? WORD[w] : /^\d+$/.test(w || '') ? +w : null);
// (an ability word before the condition is only a name: "Metalcraft — If you control three or more artifacts", 207.2c)
const norm = t => lc(t).trim().replace(/[.,]$/, '').replace(/^(?!addendum\b)[a-z][a-z' -]*? — (?=if |as long as |unless |there |you )/, '');

// [pattern, builder(match, text) -> rd | null]. First match wins; a builder returning null passes on to the next.
const READ = [
  [/^(?:you may|may )|^may$/, () => ({ k: 'may' })],
  // ---- did / didn't
  [/^(if|when) (you do|a player does|they do|that player does|an opponent does)\b/, m => ({ k: 'did', when: m[1] === 'when', who: m[2].split(' ')[0] })],
  [/^if (they|that player|he or she) (?:don'?t|doesn'?t)\b/, m => ({ k: 'did', neg: true, who: m[1] })],
  [/^if you can'?t$/, () => ({ k: 'did', neg: true, who: 'you', cant: true })],
  [/^if you don'?t\b/, () => ({ k: 'did', neg: true, who: 'you' })],
  [/^if no one does\b/, () => ({ k: 'did', neg: true, who: 'no' })],   // Browbeat, Book Burning (P6): no player had it deal damage to them
  [/^otherwise\b/, () => ({ k: 'otherwise' })],
  // ---- facts of how the spell was cast
  [/^if this spell'?s (freerunning|harmonize|impending) cost was paid$/, m => ({ k: 'paid', what: m[1] })],
  [/^(?:then )?if (?:this spell|it|this creature|[a-z][a-z' ,-]*?) (?:was|is) bargained$|^if it'?s bargained$/, () => ({ k: 'paid', what: 'bargained' })],
  [/^(?:you may promise an opponent a gift as you cast this spell\. if you do|if the gift was promised|if the gift wasn'?t promised)$/, (m, t) => ({ k: 'paid', what: 'gift', neg: /wasn'?t/.test(t) })],
  [/^if (this spell'?s|its) madness cost was paid$/, () => ({ k: 'paid', what: 'madness' })],
  [/^if (?:you paid the offspring cost|it was cast with its offspring cost paid)$/, () => ({ k: 'paid', what: 'offspring' })],
  [/^if this spell was foretold$/, () => ({ k: 'paid', what: 'foretold' })],
  [/^(unless|if) it escaped$/, m => ({ k: 'paid', what: 'escaped', neg: m[1] === 'unless' })],
  [/\bkicked\b/, (m, t) => ({ k: 'paid', what: 'kicked', neg: /\b(?:wasn'?t|was not|not) kicked\b|\bunkicked\b/.test(t) })],
  [/^if this spell was cast from (?:a |your )?(graveyard|exile)$/, m => ({ k: 'cast_from', zone: m[1] })],
  [/^if this spell was cast from your hand$/, () => ({ k: 'cast_from', zone: 'hand' })],
  [/^if this spell was cast from anywhere other than your hand$/, () => ({ k: 'cast_from', zone: 'hand', neg: true })],
  [/^if you didn'?t cast it from your hand$/, () => ({ k: 'cast_from', zone: 'hand', neg: true, own: true })],
  [/^(?:addendum — )?if you cast this spell during your main phase$/, () => ({ k: 'cast_main' })],
  [/^if you control a commander(?: as you cast this spell)?$/, () => ({ k: 'commander' })],
  [/^(if|unless) (?:at least )?(\w+)(?: or more)? mana was spent to cast (?:it|that spell|this spell)$/, m => (num(m[2]) == null ? null : { k: 'mana_spent', n: num(m[2]), neg: m[1] === 'unless' })],
  // ---- what the card or creature is
  // "If it's a land card" (Coiling Oracle), "if it was a creature card", "if that card is a nonland card": the card this
  // ability just handled (or revealed). ("If it's a land" with no "card" is a permanent's type: still the text path.)
  [/^if (it'?s|it was|that card is|it is) an? (non)?(creature|planeswalker|land|artifact|enchantment|instant|sorcery|permanent)( card)?$/, m => (!m[4] && m[1] !== 'it was' ? null : { k: 'card_type', type: m[3], neg: !!m[2] })],
  // "if its power is 3 or greater" (Tribute to the World Tree), "if that creature's toughness is 2 or less", "if it has power 4 or greater"
  [/^(?:if|as long as) (its|this creature'?s|that creature'?s) (power|toughness) is (\w+) or (greater|less)$/, m => (num(m[3]) == null ? null : { k: 'pt', who: m[1] === 'its' ? 'its' : /^this/.test(m[1]) ? 'this' : 'that', stat: m[2], cmp: m[4] === 'greater' ? '>=' : '<=', n: num(m[3]) })],
  [/^if (it|that creature) has (power|toughness) (\w+) or (greater|less)$/, m => (num(m[3]) == null ? null : { k: 'pt', who: 'that', stat: m[2], cmp: m[4] === 'greater' ? '>=' : '<=', n: num(m[3]) })],
  // ---- counts: graveyard, hand, what you control
  // ("card types among" and "mana values among" before the plain count, which would read them as kinds of card)
  [/^delirium$/, () => ({ k: 'gy_types', n: 4 })],
  [/there are (\w+) or more card types among cards in your graveyard$/, m => (num(m[1]) == null ? null : { k: 'gy_types', n: num(m[1]) })],
  [/^(?:(?:if|as long as) )?there are (\w+) or more mana values among cards in your graveyard$/, m => (num(m[1]) == null ? null : { k: 'gy_mvs', n: num(m[1]) })],
  [/^(?:(?:activate )?(?:only )?(?:if|as long as) )?there are (no|\w+)(?: or more)? ((?:[a-z-]+(?: and\/or [a-z-]+)? )*?)cards in your graveyard$/, m => {
    if (m[1] !== 'no' && num(m[1]) == null) return null;
    const or = / and\/or /.test(m[2]), words = m[2].trim() ? m[2].trim().split(/ and\/or | /) : [];
    return { k: 'gy_count', no: m[1] === 'no', n: m[1] === 'no' ? 0 : num(m[1]), words, or };
  }],
  [/^(?:activate )?(?:only )?if there are at least (\w+) ([a-z-]+ )?(creature|land|instant|sorcery|artifact|enchantment) cards in your graveyard$/, m => (num(m[1]) == null ? null : { k: 'gy_count', n: num(m[1]), words: [m[3]].concat(m[2] ? [m[2].trim()] : []), or: false })],
  [/^(?:as long as|if) an opponent has (\w+) or more cards in (?:their|his or her) graveyard$/, m => (num(m[1]) == null ? null : { k: 'opp_gy', n: num(m[1]) })],
  [/you have (no|exactly \w+|\w+ or more|\w+ or fewer|fewer than \w+|more than \w+) cards? in (?:your )?hand$/, m => {
    const w = m[1].split(' ');
    if (m[1] === 'no') return { k: 'hand', cmp: '=', n: 0 };
    if (w[0] === 'exactly' && num(w[1]) != null) return { k: 'hand', cmp: '=', n: num(w[1]) };
    if (w[0] === 'fewer' && num(w[2]) != null) return { k: 'hand', cmp: '<', n: num(w[2]) };
    if (w[0] === 'more' && num(w[2]) != null) return { k: 'hand', cmp: '>', n: num(w[2]) };
    if (w[2] === 'more' && num(w[0]) != null) return { k: 'hand', cmp: '>=', n: num(w[0]) };
    if (w[2] === 'fewer' && num(w[0]) != null) return { k: 'hand', cmp: '<=', n: num(w[0]) };
    return null;
  }],
  [/^if you control (\w+) or more ([a-z]+) and\/or ([a-z]+)$/, m => {
    if (num(m[1]) == null) return null;
    const sg = w => w.replace(/ves$/, 'f').replace(/ies$/, 'y').replace(/s$/, '');
    return { k: 'control_or', n: num(m[1]), a: sg(m[2]), b: sg(m[3]) };
  }],
  [/^(?:activate only )?(?:if|as long as|when|whenever)?\s*you control (.+?)$/, m => (/\bthat\b|same name|for each|more .* than/.test(m[1]) ? null : { k: 'control', clause: m[1] })],
  [/^if an opponent controls more lands than you$/, () => ({ k: 'opp_more', what: 'lands' })],
  // ---- life totals
  [/you have (\w+) or (more|less) life$/, m => (num(m[1]) == null ? null : { k: 'life', cmp: m[2] === 'more' ? '>=' : '<=', n: num(m[1]) })],
  [/^as long as an opponent has (\w+) or less life$/, m => (num(m[1]) == null ? null : { k: 'opp_life', n: num(m[1]) })],
  [/^if your life total is less than your starting life total$/, () => ({ k: 'life_start' })],
  [/^as long as you have at least (\d+) life more than your starting life total$/, m => ({ k: 'life_start', more: +m[1] })],
  // ---- this turn's history
  [/^(unless|if) you attacked(?: with (?:a|one or more) creatures?)? this turn$/, m => ({ k: 'turn', what: 'attacked', neg: m[1] === 'unless' })],
  [/^if a creature died this turn$/, () => ({ k: 'turn', what: 'died', n: 1 })],
  [/^if (\w+) or more creatures died this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'died', n: num(m[1]) })],
  [/^if you gained life this turn$/, () => ({ k: 'turn', what: 'gained', n: 1 })],
  [/^if you gained (\w+) or more life this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'gained', n: num(m[1]) })],
  [/^if an opponent lost life this turn$/, () => ({ k: 'turn', what: 'opp_lost', n: 1 })],
  [/^if an opponent lost (\w+) or more life this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'opp_lost', n: num(m[1]) })],
  [/^if a player lost (\w+) or more life this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'player_lost', n: num(m[1]) })],
  [/^if you (?:didn'?t|haven'?t) (?:lose|lost) life this turn$/, () => ({ k: 'turn', what: 'lost_none' })],
  [/^if you (?:haven'?t|didn'?t) cast a spell this turn$/, () => ({ k: 'turn', what: 'no_spell' })],
  [/^(?:activate only )?if you created a token this turn$/, () => ({ k: 'turn', what: 'token' })],
  [/^if you had a land enter the battlefield under your control this turn$/, () => ({ k: 'turn', what: 'land_entered' })],
  [/^if you sacrificed an? ([a-z]+) this turn$/, m => ({ k: 'turn', what: 'sacrificed', word: m[1] })],
  // ---- coin flips (one flip per resolution, filter.js flipCoins; "flip until you lose" stops at two wins)
  [/^(?:flip a coin\. )?if you (win|lose) (?:the|a|that) (?:coin )?flip$/, m => ({ k: 'flip', win: m[1] === 'win' })],
  [/^(?:flip a coin\. )?if you win (one|two|three) or more (?:coin )?flips$/, m => ({ k: 'flip', win: true, n: num(m[1]) })],
  // ---- connive and its kin: the card the discard just before took
  [/^if you discarded an? (non)?(land|creature|artifact|instant|sorcery|enchantment)? ?card(?: this way)?$/, m => ({ k: 'discarded', neg: !!m[1], type: m[2] || null })],
  // ---- whose turn, designations
  [/^(?:during|as long as it'?s|if it'?s) your turn$/, () => ({ k: 'your_turn' })],
  [/^unless it'?s your turn$/, () => ({ k: 'your_turn', neg: true })],
  [/you'?re not the monarch|you aren'?t the monarch/, () => ({ k: 'monarch', who: 'not_you' })],
  [/an opponent is the monarch/, () => ({ k: 'monarch', who: 'opp' })],
  [/you'?re the monarch|you are the monarch/, () => ({ k: 'monarch', who: 'you' })],
  [/city'?s blessing/, (m, t) => ({ k: 'blessing', neg: /^unless\b/.test(t) })],
  [/^(?:if |as long as )?you have a full party$/, () => ({ k: 'party' })],
  [/^(?:if|as long as) you'?ve completed a dungeon$/, () => ({ k: 'dungeon' })],
  [/^if x is (\w+) or (more|less)$/, m => (num(m[1]) == null ? null : { k: 'x', cmp: m[2] === 'more' ? '>=' : '<=', n: num(m[1]) })],
];

/** Read the words of one condition text (no cache). */
function readText(text) {
  const t = norm(text);
  let rd = null;
  for (const [re, mk] of READ) { const m = re.exec(t); if (!m) continue; rd = mk(m, t); if (rd) break; }
  rd = rd || { k: 'text' };
  rd.instead = /\binstead\b/.test(t);
  return rd;
}
/** A condition's fields: read once and kept on it (cond.rd). A metric-only condition is read as text. */
function read(cond) {
  if (!cond) return null;
  const key = String(cond.text == null ? '' : cond.text);
  if (cond.rd && cond.rd._key === key) return cond.rd;
  const rd = readText(key);
  try { Object.defineProperty(rd, '_key', { value: key, enumerable: false }); cond.rd = rd; } catch (_) { /* frozen: read again next time */ }
  return rd;
}
/** The effect's flow word "instead": its own words, its condition's, or its lone sub-effect's. */
const INSTEAD = new WeakMap();
function insteadOf(e) {
  if (!e || typeof e !== 'object') return false;
  if (INSTEAD.has(e)) return INSTEAD.get(e);
  const one = e.op === 'branch' && e.sub && e.sub.length === 1 ? e.sub[0].text || '' : '';
  const v = /\binstead\b/i.test((e.text || '') + ' ' + ((e.condition && e.condition.text) || '') + ' ' + one);
  INSTEAD.set(e, v);
  return v;
}
const kindOf = cond => { const rd = read(cond); return rd ? rd.k : null; };
const isOtherwise = cond => kindOf(cond) === 'otherwise';
/** "if you do" / "when you do" / "if they do" (not the negative); who: only these subjects ("you", "they", …). */
const isDid = (cond, who) => { const rd = read(cond); return !!rd && rd.k === 'did' && !rd.neg && (!who || who.includes(rd.who)); };
/** A reflexive trigger (603.12): "when you do" / "when they do" / "when that player does", alone. */
const isReflexive = cond => { const rd = read(cond); return !!rd && rd.k === 'did' && rd.when && !rd.neg && ['you', 'they', 'that'].includes(rd.who) && /^when (?:you do|they do|that player does)$/.test(norm(cond.text)); };

/**
 * A branch's own words name what its effects act on when the data gave them none: "If …, put a +1/+1 counter on each of
 * those creatures and they gain vigilance" (Unbreakable Formation): each sub-effect with no target and no words of its own
 * acts on "those creatures", the ones the effect before the branch acted on (effects.js noteThose / thoseOp).
 */
const THOSE = /\b(?:each of )?those (creatures|permanents)\b|\bthey gain\b/i;
function thoseTargets(e, prev) {
  if (!e || e.op !== 'branch' || !Array.isArray(e.sub) || !THOSE.test(e.text || '')) return;
  const kind = /\bthose permanents\b/i.test(e.text) ? 'those permanents' : 'those creatures';
  // the effect before it acted on every creature you control, with no target of its own ("Creatures you control gain
  // indestructible until end of turn."): those are the creatures you control as this resolves
  const all = prev && !prev.target && /^creatures you control\b/i.test(String(prev.text || '').trim());
  for (const x of e.sub) if (x && !x.text && !x.target && /^(?:put_counter|grant_keyword|pump|untap|tap)$/.test(x.op)) x.target = all ? { who: 'you', object: { types: ['creature'], all: true } } : { who: 'you', object: { text: kind } };
}
/** Read every condition on the card once (trigger conditions, effect conditions, nested branches and modes). */
function parse(def) {
  const walk = effs => {
    for (let i = 0; i < (effs || []).length; i++) {
      const e = effs[i];
      if (!e || typeof e !== 'object') continue;
      thoseTargets(e, i ? effs[i - 1] : null);
      if (e.condition) read(e.condition);
      if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk(Array.isArray(o) ? o : [o]);
      for (const k of ['sub', 'subs', 'then', 'else']) if (Array.isArray(e[k])) walk(e[k]);
    }
  };
  for (const a of (def && def.abilities) || []) {
    if (!a) continue;
    if (a.trigger && a.trigger.condition) read(a.trigger.condition);
    walk(a.effects);
  }
}

module.exports = { read, readText, parse, insteadOf, isOtherwise, isDid, isReflexive, kindOf, READ };
