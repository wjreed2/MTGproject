'use strict';
// Shared reader (P37): is an effect optional, who decides, and what the choice gates. Read once per effect at load
// (parse(def), after every part reader) and handed to the handlers as one field:
//
//   e.rdMay (and e.rd.may when the effect has a part reading; the part readers' own boolean `may` stays truthy) =
//   { who, gates, words, verb, upTo, any, ifDo, ifDont, min, max, unread }
//     who     'you'       "you may …", "you may have …" (the controller decides)
//             'that'      "that player / its controller / its owner / they / defending player may …"
//             'each_opp'  "each opponent may …";  'an_opp' "an opponent may …";  'each' "each player may …"
//             'target'    "target opponent / target player may …";  'any' "any player may …"
//     gates   'effect'    the whole effect ("you may return target creature …")
//             'step'      one step of several ("draw a card, then you may discard a card")
//             'cost'      a payment the rest hangs on ("you may pay {2}. If you do, …"; paid by runList's mayPay)
//             'cast'      a permission to cast / play ("you may cast it without paying its mana cost": timing and
//                         legality stay the cast's, play_from_zone / copy_spell ask)
//             'retarget'  "you may choose new targets for the copy" (copy_spell's own choice)
//             'targets'   "up to N target …" / "any number of target …": chosen on announce (601.2c), zero allowed
//             'amount'    "up to N" / "any number of" on a quantity ("put up to two … into your hand")
//             'modes'     "choose up to N —" (read/modal.js reads the modes; min/max come from it)
//     words   the card's own words from "may" on (the person's prompt)
//     ifDo / ifDont  the ability goes on with "if / when you do" / "if you don't" after this choice (608.2c: the real answer)
//     unread  the words say "may" and no subject above was found: the lock keeps the card out of "verified"
//
// The handlers' decisions all go through one method: Game-side runList asks `who: 'you', gates: 'effect' | 'step'` once
// as the effect resolves (608.2d), the person with pilot.chooseMay (the card's words), the AI with pilot.chooseOptional.

const NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const SUBJ = [
  [/^you may\b/, 'you'],
  [/^(?:that player|that opponent|they|its controller|its owner|that creature's controller|that permanent's controller|that spell's controller|defending player|enchanted player|the chosen player|that card's owner|its owner)\s+may\b/, 'that'],
  [/^each opponent may\b/, 'each_opp'],
  [/^an opponent may\b/, 'an_opp'],
  [/^each player may\b/, 'each'],
  [/^target (?:opponent|player) may\b/, 'target'],
  [/^any player may\b/, 'any'],
  [/^any (?:other )?opponent may\b/, 'any_opp'],
  [/^(?:each other player|any other player|players|each player (?:who|on your team)\b[^,.]*?|each of [a-z' ]+? opponents|you and each opponent\b[^,.]*?) may\b/, 'each'],
  [/^(?:the first player|the player(?: whose turn it is| who exiled it)?|that attacking player|another player of your choice|an opponent of your choice|target opponent whose turn it is|[a-z' -]+?'s (?:controller|owner)|the controller of [a-z ]+?|that player or that planeswalker's controller) may\b/, 'that'],
  [/^may\b/, 'you', true],   // the data dropped the subject: the card's controller ("may search their library …")
];
const lc = s => String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/"[^"]*"/g, ' ').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();

/** The words an effect is read from: its own, or (a lone effect of a trigger) the trigger's words after its head. */
function wordsOf(e, a) {
  if (e && e.text) return String(e.text);
  // K7: a wordless branch whose condition is the choice ("you may blight 1" + [put_counter, create_token], Scuzzback
  // Scrounger): the condition's words (before, the "may" was never asked and the AI and the person always did it)
  if (e && e.op === 'branch' && e.condition && /^you may\b/i.test(String(e.condition.text || '').trim()) && Array.isArray(e.sub) && e.sub.length >= 2) return String(e.condition.text);
  const at = String((a && a.text) || '').trim().replace(/^[^—.:]{1,40}\s—\s*/, '');   // an ability word / chapter / sticker cost before a dash
  if (!a || (a.effects || []).length !== 1 || a.effects[0] !== e || e.op === 'modal' || e.op === 'branch') return '';
  if (a.kind === 'triggered') return /^(?:whenever|when|at the beginning of)\b/i.test(at) ? at.replace(/^[^,]*,\s*(?:if [^,]*,\s*)?/, '') : at;
  // an ability's only effect: its words after the cost ("{T}: You may put a creature card from your hand onto the battlefield")
  if (a.kind === 'activated' || a.kind === 'mana' || a.kind === 'loyalty' || a.cost) return at.replace(/^[^:"]*:\s*/, '');
  return at;
}

/** Read one effect's optional words. null: nothing optional is said. */
function read(e, a, def) {
  if (!e || typeof e !== 'object') return null;
  if (e.op === 'modal') {
    const rd = e.rd || {};
    return rd.min != null && rd.max != null && rd.min < rd.max ? { who: 'you', gates: 'modes', words: '', min: rd.min, max: rd.max } : null;
  }
  const raw = wordsOf(e, a), w = lc(raw);
  if (!w) return null;
  // only reminder text says it ("Offspring {2} (You may pay an additional {2} as you cast this spell …)", "becomes prepared
  // (while prepared, you may cast a copy …)"): the keyword's own cost or permission, read by that keyword's part
  if (!/\bmay\b|\bup to\b|\bany number of\b/.test(w) && /\([^)]*\byou may\b[^)]*\)/i.test(raw)) return { who: 'you', gates: /\byou may pay\b/i.test(raw) ? 'cost' : 'permission', words: raw, reminder: true };
  const at = lc(a && a.text);
  const after = (() => { const i = at.indexOf(w.slice(0, 30)); return i >= 0 ? at.slice(i + w.length) : ''; })();
  const ifDo = /^[^a-z]*(?:if|when) (?:you|they|that player|he or she) do\b/.test(after) || /\.\s*(?:if|when) (?:you|they|that player) do\b/.test(w);
  const ifDont = /^[^a-z]*if (?:you|they|that player) (?:don't|do not)\b/.test(after) || /\bif (?:you|they|that player) (?:don't|do not)\b/.test(w);
  // where the "may" stands: at the head of the effect (after "then" / an "if …," clause) or later (one step of several)
  const head = w.replace(/^(?:then|and|also|otherwise),?\s+/, '').replace(/^if [^,]*,\s*/, '').replace(/^(?:instead|this way),?\s+/, '');
  const mi = /\bmay\b/.exec(w);
  if (mi) {
    let who = null, start = false;
    let implied = false;
    for (const [re, k, imp] of SUBJ) if (re.test(head)) { who = k; start = true; implied = !!imp; break; }
    if (!who) {   // later in the words: "draw a card, then you may discard a card"
      const tail = w.slice(Math.max(0, w.lastIndexOf(' ', mi.index - 2) - 40));
      for (const [re, k] of SUBJ) { const m = new RegExp(re.source.replace(/^\^/, '\\b')).exec(w); if (m) { who = k; break; } }
      if (!who && /\bmay\b/.test(tail) && /(?:^|[,.;] )(?:then )?(?:you|they) may\b/.test(w)) who = 'you';
    }
    if (!who) return { unread: raw.slice(0, 120), words: raw };
    const m = /\bmay ((?:have )?[a-z']+)(?: ([a-z']+))?/.exec(w) || [];
    const verb = m[1] || '';
    const rest = w.slice(mi.index);
    let gates = start ? 'effect' : 'step';
    // a static's "may" is a permission or a rule ("you may play an additional land", "may choose not to untap", "only your
    // opponents may activate this ability"): nothing to ask as an effect resolves
    if ((a && a.kind === 'static' && !(def && (def.isInstant || def.isSorcery || (def.types && (def.types.has('instant') || def.types.has('sorcery')))))) || /\bmay (?:be cast|be turned|be activated|activate|choose not to untap|assign|attack only|spend|play an additional|be a second)\b/.test(w) || /^only\b/.test(head)) gates = 'permission';
    if (gates === 'permission') { /* kept */ }
    else if (/^may (?:pay|exert|reveal this card)\b/.test(rest) && /\b(?:if|when) (?:you|they|that player) do\b/.test(w + ' ' + after.slice(0, 40))) gates = 'cost';
    else if (/^may (?:cast|play)\b/.test(rest)) gates = 'cast';
    else if (/^may (?:choose new targets|change the targets?)\b/.test(rest)) gates = 'retarget';
    const out = { who, gates, words: raw.slice(Math.max(0, raw.toLowerCase().indexOf('may') - (who === 'you' ? 4 : 0))).trim(), verb, ifDo, ifDont };
    if (implied) out.implied = true;   // (the data's words have no subject: the handler's own reading decides who)
    { const pe = payEither(raw); if (pe && who === 'you' && gates === 'effect' && ifDo) out.payEither = pe; }   // T193
    const up = /\bup to (one|two|three|four|five|six|seven|eight|nine|ten|x|\d+)\b/.exec(w);
    if (up) out.upTo = up[1] === 'x' ? 'x' : NUMW[up[1]] || +up[1];
    if (/\bany number of\b/.test(w)) out.any = true;
    return out;
  }
  const up = /\bup to (one|two|three|four|five|six|seven|eight|nine|ten|x|\d+)( (?:other |another |more )?targets?\b)?/.exec(w);
  if (up) return { who: 'you', gates: up[2] ? 'targets' : 'amount', words: raw, upTo: up[1] === 'x' ? 'x' : NUMW[up[1]] || +up[1], ifDo, ifDont };
  const an = /\bany number of( target\b)?/.exec(w);
  if (an) return { who: 'you', gates: an[1] ? 'targets' : 'amount', words: raw, any: true, ifDo, ifDont };
  return null;
}

/**
 * T193: "you may sacrifice a <type> or discard a [<type>] card. If you do, …" (Contract Hero, Crypt Lurker, Highway Robbery):
 * one optional payment made in either of two ways (608.2d); the rest happens only if one was made (608.2c). Returns the ways
 * [{ act: 'sacrifice' | 'discard', types: [<card type>] (none: any card), kind: '<the words>' }], or null. A type other than a
 * plain card type (or "another", "two", "a nontoken ...") is not this reading.
 */
const PE_TYPE = '(?:artifact|creature|land|enchantment|planeswalker|permanent)';
const PE_WAY = '(sacrifice|discard) (?:an?|one) (' + PE_TYPE + '(?: card)?|(?:nonland )?card)';   // (T326 Bullseye, Death Dealer: "discard a nonland card": effects.js payEither)
const PE_RE = new RegExp('(?:^|[,.:] )you may ' + PE_WAY + ' or ' + PE_WAY + '(?:\\.|$)');
// T326: "sacrifice a permanent unless you discard a card" (Bebop & Rocksteady): the same two ways, one of them REQUIRED (no
// declining: effects.js payEither ways.must); the "unless" way first
const PU_RE = new RegExp('(?:^|[,.:] )' + PE_WAY + ' unless you ' + PE_WAY + '(?:\\.|$)');
function payUnless(text) {
  const m = PU_RE.exec(lc(text));
  if (!m) return null;
  return payEither('you may ' + m[3] + ' a ' + m[4] + ' or ' + m[1] + ' a ' + m[2] + '.');
}
function payEither(text) {
  const m = PE_RE.exec(lc(text));
  if (!m) return null;
  const way = (act, n) => {
    const card = /\bcard$/.test(n), t = n.replace(/ ?card$/, '');
    if (act === 'discard' ? !card : card) return null;   // you sacrifice a permanent and discard a card
    return { act, types: t && t !== 'permanent' ? [t] : [], kind: n };
  };
  const a = way(m[1], m[2]), b = way(m[3], m[4]);
  return a && b && a.act !== b.act ? [a, b] : null;
}

/** Stamp e.rdMay (and e.rd.may) on every effect of the card. Runs at the end of buildDef, after every part reader. */
function parse(def) {
  const seen = new Set();
  const walk = (effs, a) => { for (const e of effs || []) {
    if (!e || typeof e !== 'object' || seen.has(e)) continue;
    seen.add(e);
    const m = read(e, a, def);
    if (m) {
      Object.defineProperty(e, 'rdMay', { value: m, enumerable: false, configurable: true, writable: true });
      // a part reading that left `may` unset or true gets the field; one that decided `may: false` keeps its decision
      if (e.rd && typeof e.rd === 'object' && e.rd.may !== false && !m.unread && m.gates === 'effect' && m.who === 'you') e.rd.may = Object.assign({}, m);
    }
    for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k]), a);
    if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk([].concat(o), a);
  } };
  const abil = new Set();
  for (const a of (def && def.abilities) || []) if (a) { walk(a.effects, a); abil.add(a); }
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities']) {
    for (const r of (def && def[k]) || []) { const a = r && (r.a || r); if (a && a.effects) { walk(a.effects, a); abil.add(a); } }
  }
  for (const a of abil) lostMay(a);
}

/**
 * T81: an ability whose words say "you may …" while no effect of it carries the choice (the may sits in the ability's words and
 * the data split its sentence over several effects: "you may have target creature get +2/+0 and gain deathtouch", "you may move
 * a counter from this artifact onto that creature", "you may add {C}{C}"). Before, every effect ran as if forced, and the
 * person was never asked. One sentence that starts with the choice: the first effect carries it with span 'all' (runList asks
 * once; no, the whole ability does nothing). Anything else: unread (the lock keeps the card out of "verified").
 */
const HANDLED_MAY = /\bmay (?:cast|play|exert|activate|choose new targets|change the targets?|spend|be\b|have (?:this|~|it|[a-z' ,-]+?) enter|put (?:a|an|one|that|it|the|those)\b[^.]*?\bonto the battlefield\b|search\b|reveal\b|pay\b|sacrifice\b|discard\b|draw\b|return\b|repeat\b)/;
function hasMayField(effs) {
  for (const e of effs || []) {
    if (!e || typeof e !== 'object') continue;
    const m = e.rdMay; if (m && !m.reminder) return true;
    const rd = e.rd; if (rd && typeof rd === 'object' && (rd.may || rd.youMay || rd.mayElse || rd.mayCaster || rd.mayShuffle || rd.mayWords || rd.mayThat || (rd.sp && rd.sp.may))) return true;
    if (e.may || /\bmay\b/i.test(String((e.condition && e.condition.text) || ''))) return true;
    if (hasMayField(e.sub) || hasMayField(e.then && [].concat(e.then)) || hasMayField(e.else && [].concat(e.else))) return true;
    if (e.modes && Array.isArray(e.modes.options) && e.modes.options.some(o => hasMayField([].concat(o)))) return true;
  }
  return false;
}
function lostMay(a) {
  if (!a || !Array.isArray(a.effects) || !a.effects.length || !['triggered', 'activated', 'loyalty'].includes(a.kind)) return;
  const at = lc(a.text);
  if (!/\bmay\b/.test(at) || HANDLED_MAY.test(at) || /\b(?:any player|only [a-z ]+?) may\b/.test(at) || hasMayField(a.effects)) return;
  // a modal whose own reading asks the choice itself (read/modal.js rd.asksMay: "any opponent may have you …") already holds the ability's may
  if (a.effects.some(x => x && x.op === 'modal' && x.rd && x.rd.asksMay && !x.rd.unread)) return;
  const e0 = a.effects[0];
  if (!e0 || typeof e0 !== 'object') return;
  let head = at.replace(/^[^—.:]{1,40}\s—\s*/, '');
  if (a.kind === 'triggered') head = head.replace(/^(?:whenever|when|at the beginning of)\b[^,]*,\s*(?:if [^,]*,\s*)?/, '');
  else head = head.replace(/^[^:"]*:\s*/, '');
  // the mulligan-time ability (read/activated.js elsewhere 'mulligan', Serum Powder): its head is when it may be done, the reminder after
  if (a.kind === 'activated') head = head.replace(/^any time you could mulligan and this card is in your hand,\s*(?=you may )/, '').replace(/\s*\(you can do this in addition to taking mulligans\.\)$/, '');
  // trip3 (_____ Goblin): "you may put a name sticker on it": no player brings a sticker sheet (read/attach.js sticker), so there is no
  // choice to make; what rides on the sticker counts none (read/amount.js stickerVowels)
  if (/^you may put an? (?:name |art |ability )?sticker on (?:it|~|this creature)\. /.test(head)) return;
  // later sentences that only ride on the choice: declining it leaves them nothing to do
  const RIDER = /^(?:(?:if|when) (?:you|they) do\b|if you (?:win|lose) the flip\b|this mana\b|it's still a land\b)/;
  const sents = head.split(/\.\s+/);
  const one = /^you may [^.]+/.test(head) && sents.slice(1).every(x => RIDER.test(x));
  // (e2 Chaotic Goo: "you may flip a coin. If you win the flip, … If you lose the flip, …": the data's first effect is the win
  // branch; the choice covers the whole ability (span 'all': declined, neither branch runs, no coin is flipped)
  if (one && e0.op === 'branch' && e0.condition && /^you may flip a coin$/.test(sents[0].replace(/\.$/, '')) && sents.slice(1).every(x => /^if you (?:win|lose) the flip\b/.test(x)) && a.effects.every(x => x && x.op === 'branch' && x.condition && /^if you (?:win|lose) the flip$/i.test(String(x.condition.text || '').trim()))) {
    Object.defineProperty(e0, 'rdMay', { value: { who: 'you', gates: 'effect', words: 'you may flip a coin', verb: 'flip', ifDo: false, span: 'all' }, enumerable: false, configurable: true, writable: true });
    return; }
  // T326 (Reyhan, Last of the Abzan: "Whenever …, if it had one or more +1/+1 counters on it, you may put that many …"): the data's
  // branch holds the intervening if (603.4) and the one effect under it; the choice is that effect's
  if (one && a.kind === 'triggered' && sents.length === 1 && e0.op === 'branch' && e0.condition && a.effects.length === 1 && [].concat(e0.sub || []).length === 1) {
    const iff = /^(?:whenever|when)\b[^,]*,\s*(if [^,]*),\s*you may\b/.exec(at.replace(/^[^—.:]{1,40}\s—\s*/, '')), s0 = [].concat(e0.sub)[0];
    if (iff && lc(e0.condition.text).replace(/[.,]+$/, '').trim() === iff[1].trim() && s0 && typeof s0 === 'object' && s0.op !== 'branch') {
      Object.defineProperty(s0, 'rdMay', { value: { who: 'you', gates: 'effect', words: sents[0].replace(/\.$/, ''), verb: (/^you may ((?:have )?[a-z']+)/.exec(head) || [])[1] || '', ifDo: false }, enumerable: false, configurable: true, writable: true });
      return; } }
  const m = one && !(e0.op === 'branch' && e0.condition) ? { who: 'you', gates: 'effect', words: sents[0].replace(/\.$/, ''), verb: (/^you may ((?:have )?[a-z']+)/.exec(head) || [])[1] || '', ifDo: sents.length > 1 && /^(?:if|when) (?:you|they) do\b/.test(sents[1]), ifDont: false, span: 'all' }
    : { unread: 'may not placed on an effect: ' + head.slice(0, 100), words: head };
  Object.defineProperty(e0, 'rdMay', { value: m, enumerable: false, configurable: true, writable: true });
}

/** The field of an effect (read now when the effect was built at run time). */
function of(e, a, def) {
  if (!e || typeof e !== 'object') return null;
  if (Object.prototype.hasOwnProperty.call(e, 'rdMay')) return e.rdMay;
  const m = read(e, a, def);
  try { Object.defineProperty(e, 'rdMay', { value: m, enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
  return m;
}

/**
 * Does runList ask this choice itself (once, on resolution)? The handlers that decide their own "may" with their own
 * choices keep it: draw (mayDraw), discard (wantsDiscard), sacrifice (chooseMaySacrifice), casting (mayCast), paying (mayPay).
 */
const OWN_VERB = /^(?:pay|draw|discard|sacrifice|cast|play)\b/;
function askedByRun(m) {
  return !!m && !m.unread && !m.implied && m.who === 'you' && (m.gates === 'effect') && (m.span === 'all' || !OWN_VERB.test(m.verb || ''));
}

module.exports = { payEither, payUnless, read, parse, of, wordsOf, askedByRun };
