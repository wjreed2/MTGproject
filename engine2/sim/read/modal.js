'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// Reader for the part `modal` (700.2): every effect the data files as op 'modal', read ONCE from the ability's words as the
// card is loaded. The handler (effects.js OPS.modal), the announce step (effects.js announce), legalModes, Game#castable
// (escalate) and both choosers (pilot.chooseModes, live/human.js chooseModes) read these fields only.
//
// e.rd.form
//   'modes'   a modal spell or ability (700.2): "Choose one —" and its modes, bulleted (•), spree "+ {cost} —" lines, or
//             written in one line. Chosen as it is put on the stack (700.2a, 601.2b, 603.3c) and never changed.
//   'choice'  not modal: an "A or B" choice in one sentence ("you may tap or untap target permanent", "your choice of
//             flying or lifelink", "+1/-1 or -1/+1", "put a counter on it or remove one"): its controller chooses as it
//             resolves (608.2d); a target it names is chosen as it is put on the stack all the same.
//   'mana'    "Add {U} or {R}" (each option one add_mana): Game#manaOptions reads the options.
//   'by'      another part's reader owns it: the punisher filed as modes (read/damage.js rdUnless), "X unless Y" filed as
//             modes (read/discard.js rdOnly).
//   'unread'  wording this reader does not understand. rd.unread holds the words, rd.part the part it needs. When
//             rd.parked the engine still plays it as before (another part's mechanic filed as modes: learn, fabricate,
//             endure, villainous choice, die tables, "choose odd or even" ...); the card stays unverified (the lock gives it
//             words:modal). Otherwise the handler records a gap and does nothing.
// For form 'modes':
//   min, max  how many modes: "choose one" 1/1, "two" 2/2, "one or both" 1/2, "one or more" 1/n, "up to N" 0/N (zero
//             modes is legal), "any number" 0/n.
//   repeat    "You may choose the same mode more than once" (700.2d): a mode can be picked more than once.
//   unchosen  'ever' "choose one that hasn't been chosen" (for this object), 'turn' "… hasn't been chosen this turn".
//   chooser   'you' | 'opponent' ("An opponent chooses one": the controller names an opponent, who chooses) |
//             'random' ("Choose one at random").
//   cost      null | 'tiered' (702.183: exactly one mode, its "— {cost} —" paid with the cast) | 'spree' (702.172: each mode's "+ {cost}") | 'entwine' (702.42) | 'escalate' (702.120: the cost for
//             each mode beyond the first).
//   may       "you may choose two": no mode, or exactly the count (min 0; one alone is filled up to the count).
//   diffPlayer "Each mode must target a different player": each chosen mode's player target is another player (announce);
//             no more modes than players who can be targeted.
//   more      "If <cond>, [you may] choose two / both / any number / one or more instead": { cond, max, may } with the
//             condition read by read/branch.js (filter.js condition), or { control: '<type>', max, may } for "if you
//             control a Wizard / commander as you cast this spell".
//   modes[i]  each mode's own words and what they say about its targets (readMode).
//   diffNames "tokens with different names" elsewhere on the card (Transmutation Font: make a token it does not have).

const lc = s => String(s == null ? '' : s).toLowerCase();
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5 };

/** The modes' words from an ability's text: the bullets after "choose …", or null when they do not line up with `n` modes. */
function modeWords(text, n) {
  const t = String(text || '');
  const parts = t.split(/\s*•\s*/);
  if (parts.length - 1 !== n) return null;
  return parts.slice(1).map(s => s.replace(/\s+/g, ' ').trim());
}
/** Tiered modes "Fire — {0} — Fire Magic deals 1 damage …": the words after the cost, or null when one does not read so. */
const TIER = /^[^—–{}]+?\s*[—–]\s*((?:\{[^}]+\})+)\s*[—–]\s*/;
function tierWords(ws) { const out = ws.map(w => (TIER.test(w) ? w.replace(TIER, '').trim() : null)); return out.every(Boolean) ? out : null; }
/** Tiered costs from the card's text, in mode order ("{0}", "{3}{W}"), or null. */
function tierCosts(text) {
  const ls = String(text || '').split(/\n/).map(l => /^\s*•\s*[^—–{}]+?\s*[—–]\s*((?:\{[^}]+\})+)\s*[—–]/.exec(l)).filter(Boolean).map(m => m[1]);
  return ls.length ? ls : null;
}
/** Spree lines "+ {2} — Mill four cards." (their costs are Game#spreeCosts'): the words after the dash. */
function plusWords(text, n) {
  const ls = String(text || '').split(/\n/).map(s => s.trim()).filter(s => /^\+\s*(?:\{[^}]+\})+\s*[—–-]\s*/.test(s));
  if (ls.length !== n) return null;
  return { head: String(text || '').split(/\n\s*\+\s*\{/)[0], words: ls.map(s => s.replace(/^\+\s*(?:\{[^}]+\})+\s*[—–-]\s*/, '').trim()) };
}
function readMode(words) {
  const w = lc(words).replace(/\([^)]*\)/g, ' ');
  const all = w.match(/\btargets?\b/g) || [];
  // "that target" / "those targets" refer back; "can't be the target", "becomes the target", "change the target" name none of their own
  const own = (w.replace(/\b(?:that|those|the|its|new|a new|each|any|same|their) targets?\b/g, ' ').match(/\btargets?\b/g) || []).length;
  const upTo = (w.match(/\bup to (?:one|two|three|four|five|six|seven|eight|nine|ten|x|\d+) (?:other |another |more )?targets?\b/g) || []).length
    + (w.match(/\bany number of (?:other )?targets?\b/g) || []).length;
  const pl = (w.match(/\btarget (?:player|opponent)s?\b/g) || []).length + (w.match(/\bany target\b/g) || []).length
    + (w.match(/\btarget (?:[a-z-]+ (?:or |and\/or ))+(?:player|opponent)\b/g) || []).length + (w.match(/\btarget (?:player|opponent) or [a-z]+\b/g) || []).length;
  return { words, targets: all.length > 0, optional: own > 0 && upTo >= own, player: own > 0 && pl >= own, another: /\b(?:another|other) targets?\b/.test(w) };
}

// ── the head: "choose …" before the modes ─────────────────────────────────────────────────────────────────────────
/** How many: the words after "choose" up to the dash / full stop. Null: not understood. */
function count(w, n) {
  let m;
  if ((m = /^(one|two|three|four|five)$/.exec(w))) return { min: NUM[m[1]], max: NUM[m[1]] };
  if (/^one or both$/.test(w)) return { min: 1, max: 2 };
  if (/^one or more$/.test(w)) return { min: 1, max: n };
  if (/^any number$/.test(w)) return { min: 0, max: n };
  if ((m = /^up to (one|two|three|four|five)$/.exec(w))) return { min: 0, max: NUM[m[1]] };
  if (/^one at random$/.test(w)) return { min: 1, max: 1, chooser: 'random' };
  if (/^one that hasn'?t been chosen this turn$/.test(w)) return { min: 1, max: 1, unchosen: 'turn' };
  if (/^one that hasn'?t been chosen$/.test(w)) return { min: 1, max: 1, unchosen: 'ever' };
  // T326 day B (Doomsday Confluence): "Choose X." exactly X modes, X as the spell was cast (107.3m; effects.js modeCount)
  if (/^x$/.test(w)) return { min: 0, max: n, xExact: true };
  if (/^up to (?:x|that many)\b/.test(w)) return { min: 0, max: n, maxX: true };
  return null;
}
const MORE = /^if (.+?), (you may )?choose (two|both|any number|one or more) instead$/;
const CONTROL = /^you control an? ([a-z]+) as you cast this spell$/;
/**
 * The head of a modal ability: the text before its modes. Returns the count fields plus chooser / repeat / more, or
 * { unread, part } for words it does not know.
 */
function readHead(head, n) {
  // the clause holding "choose": after the trigger / cost / ability word ("When this creature enters, choose one —"), on
  // the last line that has it (a keyword line before it: "Escalate {2} (…)\nChoose one or more —")
  const lines = String(head || '').split(/\n/).filter(l => /\bchooses?\b/i.test(l.replace(/\([^)]*\)/g, ' ')));
  let h = lc(lines.length ? lines[lines.length - 1] : head).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().replace(/\s*[—–:]\s*$/, '').replace(/\.$/, '');
  const at = h.search(/(?:^|[,.:—–]\s*|\bthen\s+)(?:(?:an|each|target) opponent chooses|(?:you may )?choose)\b(?! (?:a|an|target|new|odd|creature|artifact|land)\b)/);
  if (at < 0) return { unread: head };
  h = h.slice(at).replace(/^[,.:—–]\s*|^then\s+/, '');
  const out = { chooser: 'you', repeat: false, unchosen: null, more: null };
  // "you may choose two" (Shadrix Silverquill): none, or exactly the count (rd.may)
  if (/^you may choose /.test(h)) { out.may = true; h = h.replace(/^you may /, ''); }
  let m = /^(an|each|target) opponent chooses (.*)$/.exec(h);
  if (m) { if (m[1] !== 'an') return { unread: head, part: 'modal: ' + m[1] + ' opponent chooses' }; out.chooser = 'opponent'; h = 'choose ' + m[2]; }
  // sentences after the count: "You may choose the same mode more than once." / "If …, choose both instead." / "Activate only …"
  const ss = h.replace(/^choose\s+/, '').split(/\.\s+/).map(s => s.trim()).filter(Boolean);
  // T326 (Glorfindel, Dauntless Rescuer): "choose one and Glorfindel gets +1/+1 until end of turn": the pump is the data's own
  // effect beside the modal (read/pump.js); the count is the words before it
  let c0 = (ss[0] || '').replace(/\s*[—–]$/, '');
  { const am = /^(.+?) and [a-z0-9 ,'-]+ gets [+-]\d+\/[+-]\d+ until end of turn$/.exec(c0); if (am && count(am[1], n)) { c0 = am[1]; out.andPump = true; } }
  // T326 (Zuko, Conflicted): "choose one that hasn't been chosen and you lose 2 life": the life loss is the data's own effect beside the modal
  { const al = /^(.+?) and you lose (?:\d+|one|two|three|four|five) life$/.exec(c0); if (al && count(al[1], n)) { c0 = al[1]; out.andLose = true; } }
  const c = count(c0, n);
  if (!c) return { unread: head };
  Object.assign(out, c);
  for (const s of ss.slice(1)) {
    if (/^you may choose the same mode more than once$/.test(s)) { out.repeat = true; continue; }
    if (/^activate only\b/.test(s)) continue;
    // T326 (Gnostro, Voice of the Crags): "Choose one. X is the number of spells you've cast this turn.": the modes' X, counted as the
    // mode is chosen (read/amount.js; effects.js pickModes ctx.x)
    if ((m = /^x is (the (?:number|amount) of .+)$/.exec(s))) { const q = { kind: 'variable', formula: m[1] }, A = require('./amount').read(q); if (A && !A.unread) { out.xIs = q; continue; } }
    // e2 (Call Damage Control): "Choose up to two. Return those cards from your graveyard to your hand." the modes are the cards
    // ("• Target artifact card."); the data files each mode as that return (checked by the caller: out.returnThose)
    if (/^return those cards from your graveyard to your hand$/.test(s)) { out.returnThose = true; continue; }
    // T326 day A (Outlaws' Merriment): "Create a red and white creature token with those characteristics." the modes are the
    // tokens' characteristics; the data's modes are those create_token effects, each whole (colours included)
    if (/^create an?(?: [a-z ]+)? creature token with those characteristics$/.test(s)) continue;   // (c5c34c Genku, Future Shaper: no colours named)
    // trip3 (Wild Shape): "Until end of turn, target creature you control has that base power and toughness, becomes that creature
    // type, and gains that ability." the modes are the shapes ("• 1/3 Turtle with hexproof."); cards.js gives each mode that
    // creature's change (change_type shape) and the keyword on that same creature
    if (/^until end of turn, target creature you control has that base power and toughness, becomes that creature type, and gains that ability$/.test(s)) continue;
    // "Each mode must target a different player." (Balor, Shadrix Silverquill): announce keeps each mode's player apart
    if (/^each mode must target a different player$/.test(s)) { out.diffPlayer = true; continue; }                                    // the activated reader's (read/activated.js)
    // T326 (Typhoid Mary, Fractured): "Choose one at random. If you discarded a card this turn, you choose one instead." the random
    // choice is the controller's while the condition holds (effects.js modes: rd.youIf, read by read/branch.js)
    if (out.chooser === 'random' && (m = /^if (.+?), you choose one instead$/.exec(s))) {
      if (!require('./branch').isRead({ text: 'if ' + m[1] })) return { unread: head, part: 'condition (P33): ' + m[1] };
      out.youIf = 'if ' + m[1]; continue; }
    if ((m = MORE.exec(s))) {
      // (T326 Wail of the Forgotten: "If there are eight or more permanent cards in your graveyard as you cast this spell": the modes
      // are chosen as it is cast (601.2b), so the condition is checked then anyway)
      if (!CONTROL.exec(m[1])) m[1] = m[1].replace(/ as you cast this spell$/, '');   // ("if you control a commander as you cast this spell": CONTROL's own)
      const max = m[3] === 'two' || m[3] === 'both' ? 2 : n, min = m[3] === 'any number' ? 0 : m[3] === 'one or more' ? 1 : max;
      const cm = CONTROL.exec(m[1]);
      out.more = cm ? { control: cm[1], min, max, may: !!m[2] } : { cond: 'if ' + m[1], min, max, may: !!m[2] };
      // the condition is read by the condition reader (read/branch.js), or the whole head is unread
      if (!cm && !require('./branch').isRead({ text: 'if ' + m[1] })) return { unread: head, part: 'condition (P33): ' + m[1] };
      continue;
    }
    return { unread: head, part: 'modal' };
  }
  // e2 (Tranquil Frillback): "When you pay this cost one or more times, choose up to that many": the times paid (effects.js modeCount)
  if (out.maxX && /(?:^|[.] )when you pay this cost one or more times, choose up to that many\s*[—–]?\s*$/i.test(String(head || "").trim())) { delete out.maxX; out.maxPaid = true; }
  // T326 (Hawkeye, Master Marksman): "you may pay {1} up to three times. When you do, choose up to that many —": the same count,
  // the payment read as it resolves (effects.js: the modal's own payment, then the reflexive step)
  if (out.maxX && /\byou may pay (?:\{[^}]+\})+ up to (?:two|three|four|five) times\. when you do, choose up to that many\s*[—–]?\s*$/i.test(String(head || "").trim())) { delete out.maxX; out.maxPaid = true; out.paysOwn = true; }
  // c5c34c (Riku of Many Paths): "choose up to X, where X is the number of times you chose a mode for that spell": the triggering
  // spell's modes chosen as it was cast (Game#cast obj.castModes; effects.js modeCount)
  if (out.maxX && /\bchoose up to x, where x is the number of times you chose a mode for that spell\s*[—–]?\s*$/i.test(String(head || "").trim())) { delete out.maxX; out.maxSpellModes = true; }
  // T326 (Bumi, King of Three Trials): "choose up to X, where X is the number of Lesson cards in your graveyard —": X counted as the modes
  // are chosen (read/amount.js; effects.js modeCount maxQ)
  if (out.maxX) { const xm = /\bchoose up to x, where x is ([^—–]+?)\s*[—–]?\s*$/i.exec(String(head || '').trim());
    if (xm) { const q = { kind: 'variable', formula: xm[1].trim() }; if (require('./amount').read(q) && !require('./amount').read(q).unread) { delete out.maxX; out.maxQ = q; } } }
  // e3 (The Ruinous Wrecking Crew): "When ~ enters, choose up to X —": X as the permanent was cast (107.3m; effects.js modeCount
  // the source's xPaid)
  if (out.maxX && /^when (?:~|[^,]+?) enters, choose up to x\s*[—–]?\s*$/i.test(String(head || '').trim())) { delete out.maxX; out.maxXPaid = true; }
  if (out.maxX) return { unread: head, part: 'amounts (P35): choose up to X' };
  return out;
}

/** Non-bulleted "A or B" choices filed as modes (no modal head): what it is, or null. */
function readChoice(e, words) {
  const w = lc(words).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const opts = e.modes.options;
  if (opts.every(o => Array.isArray(o) && o.length === 1 && o[0] && o[0].op === 'add_mana')) return { form: 'mana' };
  // c5c34c (Curse of Inertia): "that attacking player may tap or untap target permanent of their choice": the attacking player's pick (effects.js atk_toggle)
  if (opts.length === 2 && /^that attacking player may tap or untap target permanent of their choice\.?$/.test(w)) return { form: 'atk_toggle', asksMay: true };
  if (opts.length === 2 && /\btap or untap\b/.test(w) && !/\b(?:that|attacking) player may\b/.test(w)) return { form: 'choice' };
  // e3 (Cloak and Dagger, Entwined): "You may exile a nonland card from their hand or the chosen creature until ~ leave the battlefield."
  // filed as two exiles (each read/exile.js 'leaves'): one of them, or neither (rd.may), chosen as it resolves
  if (opts.length === 2 && /^you may exile a nonland card from their hand or the chosen creature until [a-z' ,]+ leaves? the battlefield\.?$/.test(w) && opts.every(o => [].concat(o).length === 1 && [].concat(o)[0] && [].concat(o)[0].op === 'exile')) return { form: 'choice', may: true };
  // "Choose artifact, creature, or land. Tap all untapped permanents of the chosen type target player controls, or untap all tapped
  // permanents of that type that player controls." (Turnabout): the card type first (src.chosenCardType, filter.js "of the chosen
  // type"), then one of the two
  { const TY = '(?:artifact|battle|creature|enchantment|land|planeswalker)', m = new RegExp('^choose (' + TY + '(?:, ' + TY + ')*),? or (' + TY + ')\\.?$').exec(w);
    if (m && opts.length === 2 && opts.every(o => [].concat(o).some(x => x && /\b(?:of the chosen type|of that type)\b/i.test(String(x.text || ''))))) return { form: 'choice', chooseType: m[1].split(/,\s*/).concat([m[2]]) }; }
  if (/\byour choice of\b/.test(w) && !/\bchooses?\b/.test(w)) return { form: 'choice' };
  // c5 (Lava Storm): "~ deals 2 damage to each attacking creature or ~ deals 2 damage to each blocking creature": one of the two
  if (opts.length === 2 && /^([a-z' ,~-]+) deals (\d+) damage to each attacking creature or \1 deals \2 damage to each blocking creature\.?$/.test(w) && opts.every(o => [].concat(o).length === 1 && [].concat(o)[0] && [].concat(o)[0].op === 'damage')) return { form: 'choice' };
  // e2 (Ghostly Dancers): "return an enchantment card from your graveyard to your hand or unlock a locked door of a Room you control"
  if (opts.length === 2 && /\breturn an? [a-z]+ card from your graveyard to your hand or unlock a locked door of a room you control\.?$/.test(w) && [].concat(opts[0])[0] && [].concat(opts[0])[0].op === 'return_from_gy' && [].concat(opts[1])[0] && [].concat(opts[1])[0].op === 'transform_flip') return { form: 'choice' };
  if (opts.length === 2 && /\bgets? [+-](?:\d+|x)\/[+-](?:\d+|x) or [+-](?:\d+|x)\/[+-](?:\d+|x)\b/.test(w)) return { form: 'choice' };
  // c5c34c (Nature's Blessing): "Put a +1/+1 counter on target creature or that creature gains banding, first strike, or trample.": one of
  // the four, chosen as it resolves
  if (opts.length === 4 && /^(?:(?:\{[^}]+\})+, discard a card: )?put a \+1\/\+1 counter on target creature or that creature gains [a-z ]+, [a-z ]+, or [a-z ]+\.?$/.test(w)
    && [].concat(opts[0]).length === 1 && [].concat(opts[0])[0] && [].concat(opts[0])[0].op === 'put_counter' && opts.slice(1).every(o => [].concat(o).length === 1 && [].concat(o)[0] && [].concat(o)[0].op === 'grant_keyword')) return { form: 'choice' };
  if (opts.length === 2 && /\bput an? [a-z+\/0-9-]+ counter on [a-z ]+ or remove (?:one|an? [a-z+\/0-9-]+ counter) from it\b/.test(w)) return { form: 'choice' };
  if (opts.length === 2 && /\bput an? (?:[+\-0-9\/]+|loyalty) counter or an? (?:[+\-0-9\/]+|loyalty) counter on\b/.test(w)) return { form: 'choice' };   // (T185: "a +1/+1 counter or a loyalty counter on it", Elspeth Conquers Death)
  if (opts.length === 2 && /\bcreate an? [a-z]+ token or an? [a-z]+ token\b/.test(w)) return { form: 'choice' };
  // t326 (Done for the Day): "you may get {TK} or create a Treasure token": a ticket counter or the token, one of the two
  if (opts.length === 2 && /\byou may get (?:\{tk\})+ or create an? [a-z]+ token\b/.test(w) && [].concat(opts[0]).length === 1 && [].concat(opts[0])[0] && [].concat(opts[0])[0].op === 'put_counter' && [].concat(opts[1])[0] && [].concat(opts[1])[0].op === 'create_token') return { form: 'choice' };
  // e3e415 (Flowstone Sculpture): "Put a +1/+1 counter on this creature or this creature gains flying, first strike, or trample.": one of
  // the four, chosen as it resolves (each its own put_counter / grant_keyword)
  { const km = /^[^:]*: put a \+1\/\+1 counter on this creature or this creature gains ([a-z ]+(?:, [a-z ]+)*),? or ([a-z ]+)\.?$/.exec(w);
    if (km && opts.length === km[1].split(/, /).length + 2 && [].concat(opts[0]).length === 1 && [].concat(opts[0])[0].op === 'put_counter' && opts.slice(1).every(o => [].concat(o).length === 1 && [].concat(o)[0] && [].concat(o)[0].op === 'grant_keyword')) return { form: 'choice' }; }
  // T326: "then put two cards from your hand both on top of your library or both on the bottom of your library" (Dream Cache)
  if (opts.length === 2 && /\bput (?:two|three|\d+) cards from your hand both on top of your library or both on the bottom of your library\b/.test(w) && opts.every(o => [].concat(o).length === 1 && [].concat(o)[0] && [].concat(o)[0].op === 'tuck')) return { form: 'choice' };
  if (opts.length === 2 && /^(?:destroy|exile) all [a-z ]+ or all [a-z ]+\./.test(w)) return { form: 'choice' };
  // T326: "tap all untapped creatures that share a creature type with it or untap all tapped creatures that share a creature type
  // with it" (Faces of the Past): one of the two, chosen as it resolves
  if (opts.length === 2 && /\btap all untapped ([a-z ]+?) or untap all tapped \1\.?$/.test(w) && [].concat(opts[0]).length === 1 && [].concat(opts[0])[0].op === 'tap' && [].concat(opts[1]).length === 1 && [].concat(opts[1])[0].op === 'untap') return { form: 'choice' };
  // T217: "Choose odd or even. <Destroy / Exile / Return> each creature with mana value / power of the chosen quality." filed as
  // two modes, one per quality (Extinction Event, Mutinous Massacre, Zimone's Hypothesis): the choice is made as it resolves
  if (opts.length === 2 && /^(?:then )?choose odd or even\. (?:destroy|exile|return) each creature with (?:mana value|power) of the chosen quality\b/.test(w)
      && opts.every(o => Array.isArray(o) && o.length === 1 && o[0] && /\b(?:odd|even)\b/.test(lc(o[0].target && o[0].target.object && o[0].target.object.text)))) {
    const q = opts.map(o => /\bodd\b/.test(lc(o[0].target.object.text)) ? 'Odd' : 'Even');
    if (q[0] === q[1]) return null;
    const what = /\bwith power of\b/.test(w) ? 'power' : 'mana value';
    return { form: 'choice', modes: q.map(x => ({ words: x + ' (each creature with ' + x.toLowerCase() + ' ' + what + ')' })) }; }
  // "target creature loses first strike or swampwalk until end of turn" (Urborg): one target, the lost ability chosen on resolution
  if (opts.length === 2 && /\bloses [a-z]+(?: [a-z]+)? or [a-z]+(?: [a-z]+)? until end of turn\b/.test(w)
    && opts.every(o => [].concat(o).length === 1 && [].concat(o)[0] && [].concat(o)[0].op === 'restriction' && [].concat(o)[0].restriction_kind === 'loses_abilities')) return { form: 'choice' };
  // "The owner of target nonland permanent puts it on their choice of the top or bottom of their library" filed as two tucks,
  // each read by read/tuck.js as the owner's choice (pos 'choice'): one tuck, the owner chooses there (Moonsnare Prototype)
  if (opts.length === 2 && opts.every(o => [].concat(o).length === 1 && [].concat(o)[0] && [].concat(o)[0].op === 'tuck') && /\bputs it on their choice of the top or bottom of their library\b/.test(w)) return { form: 'by', first: true };
  // "Choose creature or land. Reveal ... Put all cards of the chosen type ..." filed as one option per type (Winding Way)
  if (opts.length === 2 && /^choose [a-z]+ or [a-z]+\. [^]*\bthe chosen type\b/.test(w)) return { form: 'choice' };
  // "Choose first strike, vigilance, or lifelink. Creatures you control gain that ability" (Angelic Skirmisher)
  { const m = /^(?:[^.:]*: )?(?:[^.]*?, )?choose ([a-z ]+?(?:, [a-z ]+?)*,? or [a-z0-9 ]+)\. [^.]*\bthat ability\b/.exec(w);
    if (m && m[1].split(/,\s*(?:or\s+)?|\s+or\s+/).filter(Boolean).length === opts.length) return { form: 'choice' }; }
  // "target player or planeswalker", "target creature or Aura spell" filed as two modes: ONE target of either kind, chosen
  // as it is put on the stack (the mode is which kind): announce chooses it.
  if (opts.length === 2 && (w.match(/\bor\b/g) || []).length === 1 && /\btarget [a-z]+ or [a-z]+(?: spell| card)?\b/.test(w)) return { form: 'target', at: 'cast' };
  return null;
}
/** Words that belong to another part (the engine plays them as before): the part's name. */
function otherPart(w) {
  const t = lc(w);
  const P = [
    [/\blearn\b/, 'learn'], [/\bfabricate\b/, 'keyword:fabricate'], [/\bendures?\b/, 'endure'], [/villainous choice/, 'villainous choice'],
    [/\bunless\b/, 'branch: unless'], [/\broll (?:a|two) (?:d\d+|six-sided di(?:c)?e)/, 'roll_die'], [/(?:^|\n)\s*(?:[ivx]+(?:, [ivx]+)*)\s+—/, 'saga chapter'],
    [/\bchooses? (?:odd or even|friend or foe|money|a number|draw step|artifact, creature, or land|creature or land|land or nonland|a counter on|two cards in your hand)/, 'choose'],
    [/\btiered\b/, 'keyword:tiered'], [/\{p\}/, 'modal: pawprint costs (Seasons)'], [/\bmodes that total\b/, 'modal: modes that total N'],
    [/\bif (?:you|they|that player) (?:don'?t|doesn'?t)\b|\botherwise\b|\bif (?:a|the) player (?:does|doesn'?t)\b|\bif you do\b/, 'branch: if you do / don\'t'],
    [/\bor\b/, 'choose'],
  ];
  for (const [re, p] of P) if (re.test(t)) return p;
  return 'modal';
}

/** Read one modal effect (once). `text`: the ability's text; `def`: the card (keywords, text). Returns the modes. */
function readModal(e, text, def) {
  if (!e || !e.modes || !Array.isArray(e.modes.options)) return null;
  if (def && require('./replacement').gyExileEnterText(String(text || '').toLowerCase().trim()) && require('./replacement').gyExileEnter(def)) { e.rd = { form: 'by', by: 'replacement', modes: null }; return null; }   // e3 (Frankenstein's Monster): Game#_entered chooses each counter
  // (T15: a reading made before read/discard.js claimed the modal as one effect (rdOnly: Painful Quandary) is read again)
  if (e.rd && e.rd.form && !(e.rd.form === 'unread' && (e.rdUnless || e.rdOnly != null))) return e.rd.modes;
  if (e.rd && e.rd.form === 'unread') for (const k of ['form', 'modes', 'unread', 'part', 'parked']) delete e.rd[k];
  const rd = readAll(e, String(text || ''), def);
  // T5: the data filed the "If …, you may choose both instead." sentence as the modal's own condition too (Will of the Jeskai,
  // Will of the Temur): it is rd.more (read with the head), not a gate on the whole spell
  if (rd.more && e.condition && MORE_BRANCH.test(String(e.condition.text || '').trim())) rd.condRead = true;
  // T5: and the head's "choose one that hasn't been chosen [this turn]" (Galadriel, Light of Valinor): rd.unchosen
  if (rd.unchosen && e.condition && /^choose one that hasn'?t been chosen(?: this turn)?\.?$/i.test(String(e.condition.text || '').trim())) rd.condRead = true;
  try { e.rd = Object.assign(e.rd || {}, rd); } catch (_) { /* frozen: read again next time */ }
  return rd.modes;
}
const WASTEWAKER = /\bwhenever this creature attacks, you and defending player each discard a card or sacrifice a permanent\. you draw a card for each land card put into a graveyard this way\b/;
const REVEAL_HAND_TOP = /\breveal a card from your hand or the top card of your library\. if you reveal a creature card this way, put it onto the battlefield\./;
function readAll(e, text, def) {
  const n = e.modes.options.length;
  const kws = def && def.keywords && typeof def.keywords.has === 'function' ? def.keywords : new Map();
  const diffNames = !!(def && /tokens with different names/i.test(def.text || ''));
  if (e.rdUnless || e.rdOnly != null) return { form: 'by', modes: null, by: e.rdUnless ? 'damage' : 'discard' };
  const et = String(e.text || '');
  // e2 (Master of Ceremonies): "Each opponent chooses money, friends, or secrets. For each player who chose money, you and that
  // player each create a Treasure token. …" filed as one mode per option: a choice round (read/vote.js, effects.js voteAt), then
  // each option's mode for you and once more for each player who chose it (effects.js modal 'chose_modes')
  { const V = require('./vote').of(text), ls = e.modes.options.map(o => [].concat(o));
    const RE = /^for each (?:player|opponent) who chose ([a-z][a-z' -]*?), you and that player each (?=create |draw |gain |put |scry |investigate)/i;
    if (V && V.round && !V.unread && V.opts && V.opts.length === n && ls.every((l, i) => l.length === 1 && l[0] && (m => m && lc(m[1]) === V.opts[i])(RE.exec(String(l[0].text || '').trim()))))
      return { form: 'chose_modes', opts: V.opts, modes: null, at: 'resolve', chooser: 'you',
        each: ls.map(l => { const t = String(l[0].text || '').trim().replace(RE, ''); return Object.assign({}, l[0], { target: { who: 'you' }, text: t.charAt(0).toUpperCase() + t.slice(1) }); }) }; }
  // T326 (Choice of Damnations): "Target opponent chooses a number. You may have that player lose that much life. If you don't, that
  // player sacrifices all but that many permanents of their choice." filed as two modes: that opponent names a number as it resolves,
  // then you choose the life loss or the sacrifice (effects.js modal 'damnation'); the target is chosen as it is cast (faces 'target')
  if (n === 2 && /^target opponent chooses a number\. you may have that player lose that much life\. if you don'?t, that player sacrifices all but that many permanents of their choice\.?$/.test(lc(et).trim())) {
    for (const o of e.modes.options) for (const x of [].concat(o)) if (x && !x.rdBy) Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true });
    return { form: 'damnation', faces: 'target', modes: null };
  }
  // T115: "Choose two cards in your hand drawn this turn. For each of those cards, pay 4 life or put the card on top of your
  // library." (Sylvan Library) filed as two modes (lose_life, tuck): one choice per card, made as it resolves (effects.js modal
  // 'pay_or_top'; Game#draw marks drawnTid). The modes are this reading's (rdBy).
  { const m = /^choose (one|two|three) cards? in your hand drawn this turn\. for each of those cards, pay (\d+) life or put (?:the|that) card on top of your library\.?$/.exec(lc(et).trim());
    const o = e.modes.options;
    if (m && n === 2 && [].concat(o[0]).length === 1 && [].concat(o[0])[0].op === 'lose_life' && [].concat(o[1]).length === 1 && [].concat(o[1])[0].op === 'tuck') {
      for (const x of [[].concat(o[0])[0], [].concat(o[1])[0]]) if (!x.rdBy) Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true });
      return { form: 'pay_or_top', modes: null, n: NUM[m[1]], life: +m[2] };
    } }
  // e2 (Illuna, Apex of Wishes): "exile cards from the top of your library until you exile a nonland permanent card. Put that card onto
  // the battlefield or into your hand." filed as two modes (play_from_zone, bounce): the card the exile stopped on (effects.js 'hit_bf_or_hand')
  { const o = e.modes.options.map(x => [].concat(x));
    if (/\bexile cards from the top of your library until you exile an? [a-z ]+? card\. put that card onto the battlefield or into your hand\.?$/.test(lc(et || text).trim()) && n === 2
      && o.flat().length === 2 && o.flat().some(x => x && x.op === 'play_from_zone') && o.flat().some(x => x && x.op === 'bounce')) {
      for (const x of o.flat()) if (x && !x.rdBy) Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true });
      return { form: 'hit_bf_or_hand', modes: null }; } }
  // e2 (Elspeth Resplendent): "Put a +1/+1 counter and a counter from among flying, first strike, lifelink, or vigilance on it."
  // filed as one mode per keyword counter, each a put_counter: one kind chosen as it resolves, on the creature the +1/+1 counter
  // went on (effects.js 'kw_counter_on_it')
  { const o = e.modes.options.map(x => [].concat(x)), m = /^and a counter from among ((?:[a-z ]+, )+)or ([a-z ]+) on it\.?$/.exec(lc(et || text).trim());
    const kinds = m ? m[1].split(/,\s*/).filter(Boolean).concat([m[2]]).map(x => x.trim()) : null;
    if (kinds && n === kinds.length && o.every((l, i) => l.length === 1 && l[0] && l[0].op === 'put_counter' && lc(l[0].counter_kind || '') === kinds[i])) {
      for (const x of o.flat()) if (x && !x.rdBy) Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true });
      return { form: 'kw_counter_on_it', kinds, modes: null }; } }
  // trip3 (Lavabrink Floodgates): "At the beginning of each player's upkeep, that player may put a doom counter on this artifact or
  // remove a doom counter from it." filed as a put mode and a remove mode: the upkeep's player chooses one or neither (effects.js
  // 'ctr_toggle')
  { const o = e.modes.options.map(x => [].concat(x)), m = /^that player may put an? ([a-z]+) counter on (?:this [a-z]+|~) or remove an? ([a-z]+) counter from it\.?$/.exec(lc(et || text).trim());
    if (m && m[1] === m[2] && n === 2 && o[0].length === 1 && o[1].length === 1 && o[0][0] && o[0][0].op === 'put_counter' && o[1][0] && o[1][0].op === 'remove_counter' && o.every(l => lc(l[0].counter_kind || '') === m[1])) {
      for (const x of o.flat()) if (x && !x.rdBy) Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true });
      return { form: 'ctr_toggle', kind: m[1], modes: null, mayWords: 'that player may put or remove a ' + m[1] + ' counter' }; } }
  // trip3 (Marina Vendrell): "Lock or unlock a door of target Room you control." filed as a lock mode (tap) and an unlock mode (untap):
  // not modes, one target Room; which door is locked or unlocked is chosen as it resolves (effects.js 'room_door'; 709.5)
  { const o = e.modes.options.map(x => [].concat(x));
    if (/^lock or unlock a door of target room you control\.?$/.test(lc(et || text).trim()) && n === 2 && o.every(l => l.length === 1 && l[0] && (l[0].op === 'tap' || l[0].op === 'untap'))) {
      for (const x of o.flat()) if (x && !x.rdBy) Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true });
      return { form: 'room_door', modes: null }; } }
  // e2 (Staff Room): "Whenever a creature you control deals combat damage to a player, turn that creature face up or put a +1/+1
  // counter on it." filed as two modes (transform_flip, put_counter): the creature of the event (effects.js 'faceup_or_counter')
  { const o = e.modes.options.map(x => [].concat(x));
    if (/^whenever a creature you control deals combat damage to a player, turn that creature face up or put a \+1\/\+1 counter on it\.?$/.test(lc(et || text).trim()) && n === 2
      && o.flat().length === 2 && o.flat().some(x => x && x.op === 'transform_flip') && o.flat().some(x => x && x.op === 'put_counter')) {
      for (const x of o.flat()) if (x && !x.rdBy) Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true });
      return { form: 'faceup_or_counter', modes: null }; } }
  // e2 (Whiskervale Forerunner): "You may put it onto the battlefield if it's your turn. If you don't put it onto the battlefield, put
  // it into your hand." after read/reveal.js 'pick_show': the card shown (ctx.revealPick), the same form from the library
  { const o = e.modes.options.map(x => [].concat(x));
    if (/^you may put it onto the battlefield if it'?s your turn\. if you don'?t put it onto the battlefield, put it into your hand\.?$/.test(lc(et).trim()) && n === 2 && o.flat().length === 2
      && /\byou may reveal an? [a-z]+ card with mana value \d+ or less from among them\. you may put it onto the battlefield if it'?s your turn\./.test(lc(text))) {
      for (const x of o.flat()) if (x && !x.rdBy) Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true });
      return { form: 'hit_bf_or_hand', modes: null, from: 'pick', yourTurn: true }; } }
  // e2 (Sin Prodder): "reveal the top card of your library. Any opponent may have you put that card into your graveyard. If a player
  // does, this creature deals damage to that player equal to that card's mana value. Otherwise, put that card into your hand." filed
  // as two modes (mill + damage, hand): each opponent in turn order may; the first who does is dealt it (effects.js 'opp_gy_dmg')
  { const o = e.modes.options.map(x => [].concat(x));
    if (/^any opponent may have you put that card into your graveyard\. if a player does, this creature deals damage to that player equal to that card'?s mana value\. otherwise, put that card into your hand\.?$/.test(lc(et).trim()) && n === 2
      && o.flat().length === 3 && o.flat().some(x => x && x.op === 'mill') && o.flat().some(x => x && x.op === 'damage') && o.flat().some(x => x && x.op === 'draw')) {
      for (const x of o.flat()) if (x && !x.rdBy) Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true });
      return { form: 'opp_gy_dmg', modes: null, asksMay: true }; } }
  // e2 (Eumidian Wastewaker): "Whenever this creature attacks, you and defending player each discard a card or sacrifice a permanent. You
  // draw a card for each land card put into a graveyard this way." filed as two modals (one for you, one for the defending player),
  // each discard / sacrifice: each player's own choice as it resolves, then the draw (effects.js modal 'disc_or_sac_both' does both
  // players and the draw: read/draw.js marks the draw 'by'); the second modal is the first's
  { const o = e.modes.options, at = lc(text).replace(/\s+/g, ' ');
    if (WASTEWAKER.test(at) && n === 2 && [].concat(o[0]).length === 1 && [].concat(o[0])[0].op === 'discard' && [].concat(o[1]).length === 1 && [].concat(o[1])[0].op === 'sacrifice_forced') {
      for (const x of [[].concat(o[0])[0], [].concat(o[1])[0]]) if (!x.rdBy) Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true });
      return { form: 'disc_or_sac_both', modes: null, second: !/^you\b/.test(lc(et).trim()) }; } }
  // T326 (Zoyowa Lava-Tongue): "each opponent may discard a card or sacrifice a permanent of their choice. ~ deals 3 damage to each
  // opponent who didn't." filed as two modes (discard, sacrifice_forced): each opponent's own choice, made as it resolves (effects.js
  // modal 'opp_punish', the damage too: cards.js claims the damage effect); the modes are this reading's (rdBy)
  { const o = e.modes.options;
    if (/^each opponent may discard a card or sacrifice a permanent of their choice\.?$/.test(lc(et).trim()) && n === 2 && [].concat(o[0]).length === 1 && [].concat(o[0])[0].op === 'discard' && [].concat(o[1]).length === 1 && [].concat(o[1])[0].op === 'sacrifice_forced') {
      const dm = /\. [a-z' ,-]+ deals (\d+) damage to each opponent who didn'?t\.?/.exec(lc(text));
      if (dm) { for (const x of [[].concat(o[0])[0], [].concat(o[1])[0]]) if (!x.rdBy) Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true });
        return { form: 'opp_punish', modes: null, dmg: +dm[1] }; } } }
  // T326 day A (Osseous Sticktwister): "each opponent may sacrifice a nonland permanent of their choice or discard a card. Then this
  // creature deals damage equal to its power to each opponent who didn't sacrifice a permanent or discard a card this way." the
  // same punisher (modes sacrifice, discard), the damage its power as it resolves (dmg 'power'); cards.js claims the damage effect
  { const o = e.modes.options;
    if (/^each opponent may sacrifice a nonland permanent of their choice or discard a card\.?$/.test(lc(et).trim()) && n === 2 && [].concat(o[0]).length === 1 && [].concat(o[0])[0].op === 'sacrifice_forced' && [].concat(o[1]).length === 1 && [].concat(o[1])[0].op === 'discard'
      && /\. then (?:this creature|~) deals damage equal to its power to each opponent who didn'?t sacrifice a permanent or discard a card this way\.?/.test(lc(text))) {
      for (const x of [[].concat(o[0])[0], [].concat(o[1])[0]]) if (!x.rdBy) Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true });
      return { form: 'opp_punish', modes: null, dmg: 'power', nonland: true }; } }
  // T190 (Eladamri, Korvecdal): "Reveal a card from your hand or the top card of your library. If you reveal a creature card this
  // way, put it onto the battlefield." filed as two reveal modes and a branch after them: one choice (a card in hand or the top
  // card), made as it resolves (effects.js 'reveal_hand_or_top'); the modes and the branch are this reading's (rdBy, parse)
  if (n === 2 && REVEAL_HAND_TOP.test(lc(text).replace(/\s+/g, ' ')) && e.modes.options.every(o => [].concat(o).length === 1 && [].concat(o)[0].op === 'reveal')) {
    for (const o of e.modes.options) { const x = [].concat(o)[0]; Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true }); Object.defineProperty(x, 'rd', { value: { key: x.rd && x.rd.key, form: 'by', by: 'modal' }, enumerable: false, writable: true, configurable: true }); }
    return { form: 'reveal_hand_or_top', modes: null };
  }
  // T326 (Ziatora's Envoy): "look at the top card of your library. You may play a land from the top of your library or cast a spell
  // with mana value less than or equal to the damage dealt from the top of your library without paying its mana cost. If you don't,
  // put that card into your hand." filed as three modes: one choice as it resolves (effects.js 'top_play_or_hand'); the modes are
  // this reading's (rdBy)
  if (n === 3 && /\byou may play a land from the top of your library or cast a spell with mana value less than or equal to the damage dealt from the top of your library without paying its mana cost\. if you don'?t, put that card into your hand\.?$/.test(lc(text).replace(/\s+/g, ' ').trim())
    && [].concat(e.modes.options[0])[0].op === 'play_from_zone' && [].concat(e.modes.options[1])[0].op === 'play_from_zone' && [].concat(e.modes.options[2])[0].op === 'draw') {
    for (const o of e.modes.options) { const x = [].concat(o)[0]; Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true }); Object.defineProperty(x, 'rd', { value: { key: x.rd && x.rd.key, form: 'by', by: 'modal' }, enumerable: false, writable: true, configurable: true }); }
    return { form: 'top_play_or_hand', modes: null };
  }
  // the modes' words: bullets in the effect's own text or the ability's, whichever lines up
  let ws = null, head = '', cost = null;
  for (const t of [text, et]) { if (!ws && /•/.test(t)) { ws = modeWords(t, n); if (ws) head = t.split(/\s*•/)[0]; } }
  // T326 (Cemetery Desecrator): the data files "When this creature enters or dies, …" twice, the bullets only on the enters copy: the
  // card's text, when it holds one bulleted block and the effect's words start with that block's "choose …" head
  if (!ws && def && def.text && (String(def.text).match(/\bchoose (?:one|two|one or both|one or more|up to one)\s*—/gi) || []).length === 1) {
    const hm = /\b(choose (?:one|two|one or both|one or more|up to one)\s*—)/i.exec(String(def.text));
    if (hm && lc(et).trim().startsWith(lc(hm[1]))) { const t = String(def.text).slice(hm.index); const w = /•/.test(t) ? modeWords(t, n) : null; if (w) { ws = w; head = t.split(/\s*•/)[0]; } } }
  if (!ws) for (const t of [text, et, def && def.text]) { const p = !ws && plusWords(t, n); if (p) { ws = p.words; head = p.head; cost = kws.has('tiered') || /\btiered\b/i.test(p.head) ? 'tiered' : 'spree'; } }
  // Seasons (pawprints): "Choose up to five {P} worth of modes. You may choose the same mode more than once." then "{P}{P} — …" lines
  if (!ws) { for (const t of [text, et, def && def.text]) { if (ws) break; const ls = String(t || '').split(/\n/).map(x => x.trim()).filter(x => /^(?:\{P\})+\s*[—–-]\s*/i.test(x)); const hm = /choose up to (one|two|three|four|five|six|seven|eight) \{P\} worth of modes\. you may choose the same mode more than once\./i.exec(String(t || ''));
    if (hm && ls.length === n) return { form: 'modes', modes: ls.map(x => readMode(x.replace(/^(?:\{P\})+\s*[—–-]\s*/i, ''))), paw: ls.map(x => (x.match(/\{P\}/gi) || []).length), budget: NUM[lc(hm[1])] || { six: 6, seven: 7, eight: 8 }[lc(hm[1])], min: 0, max: n * 8, repeat: true, chooser: 'you', unchosen: null, more: null, cost: null, at: 'cast', diffNames }; } }
  // "Choose any number of modes that total exactly 4. You may choose the same mode more than once." then "[1] …", "[2] …" lines
  // (Pick Your Poison): each mode costs its bracketed number; the chosen modes add up to the total exactly (rd.exact)
  if (!ws) { for (const t of [text, et, def && def.text]) { if (ws) break; const ls = String(t || '').split(/\n/).map(x => x.trim()).filter(x => /^\[\d+\]\s*\S/.test(x)); const hm = /choose any number of modes that total exactly (one|two|three|four|five|six|seven|eight|\d+)\. you may choose the same mode more than once\./i.exec(String(t || ''));
    if (hm && ls.length === n) return { form: 'modes', modes: ls.map(x => readMode(x.replace(/^\[\d+\]\s*/, ''))), paw: ls.map(x => +/^\[(\d+)\]/.exec(x)[1]), budget: /^\d+$/.test(hm[1]) ? +hm[1] : (NUM[lc(hm[1])] || { six: 6, seven: 7, eight: 8 }[lc(hm[1])]), exact: true, min: 1, max: n * 8, repeat: true, chooser: 'you', unchosen: null, more: null, cost: null, at: 'cast', diffNames }; } }
  if (!ws) {
    // "Choose one — A. — B." written in one line (Entomber Exarch's data): the dash- or slash-separated sentences after the head
    const m = /^(.*?\bchoose (?:one|two|one or both|one or more|up to one)\s*—)\s*(.+)$/is.exec(et);
    if (m) { const parts = m[2].split(/\s+(?:—|\/)\s+/).map(s => s.trim()).filter(Boolean); if (parts.length === n) { ws = parts; head = m[1]; } }
  }
  // T3: "Search your library for a creature card, reveal it, put it into your hand or graveyard, then shuffle" (Dina's Guidance)
  // filed as two modes, each the whole search: not modal (no "choose"); one search whose found card goes where its searcher
  // chooses, after it is found (read/search_library.js to 'choice'; OPS.modal runs the first option only)
  if (!ws && n === 2 && e.modes.options.every(o => { const l = [].concat(o); return l.length === 1 && l[0] && l[0].op === 'search_library'; })
    && /\bput (?:it|that card) into your hand or (?:into your )?graveyard\b/i.test(et || text) && !/\bchoose\b/i.test(et || text)) return { form: 'by', by: 'search_library', first: true, modes: null };
  // T326: "You may put a creature card and/or a land card from among them into your hand" (Relentless Pursuit) filed as two
  // modes, each one kind of card: not modal; the first option's search reads the whole sentence (read/search_library.js 'among',
  // find.each: up to one card of each kind)
  if (!ws && n === 2 && /^you may put an? [a-z]+ card and\/or an? [a-z]+ card from among them into your hand\.?$/i.test(String(et || text || '').trim()) && e.modes.options.every(o => { const l = [].concat(o); return l.length === 1 && l[0] && l[0].op === 'search_library'; })
    && (() => { try { const r = require('./search_library').read(JSON.parse(JSON.stringify([].concat(e.modes.options[0])[0])), { text: String(text || et || '') }, def); return !!r && !r.unread && r.form === 'among' && r.find && Array.isArray(r.find.each) && r.find.each.length === 2; } catch (_) { return false; } })()) return { form: 'by', by: 'search_library', first: true, modes: null };
  // POOLB endure (701.63): "<it> endures N" = put N +1/+1 counters on it or create an N/N white Spirit token, chosen as it
  // resolves by its controller (608.2d): the data's two options, one a +1/+1 put_counter and one a white Spirit token
  if (!ws && n === 2 && /\bendures? (?:\d+|x)\b/i.test(et || text) && !/\bendures? (?:\d+|x)\b[^.]*\bendures?\b/i.test(et || text)) {
    const o = e.modes.options.map(x => [].concat(x));
    const pc = o.findIndex(l => l.length === 1 && l[0] && l[0].op === 'put_counter' && l[0].counter_kind === '+1/+1');
    const tk = o.findIndex(l => l.length === 1 && l[0] && l[0].op === 'create_token' && l[0].token && /spirit/i.test(String(l[0].token.name || '') + ' ' + String(l[0].token.types || '')) && (l[0].token.colors || []).join('') === 'W');
    if (pc >= 0 && tk >= 0 && pc !== tk) return { form: 'choice', modes: null, at: 'resolve', chooser: 'you', endure: true, diffNames };
  }
  // T20: "You may <A>. If you don't, <B>." filed as two modes (Gilraen, Dúnedain Protector; Songbirds' Blessing): not modal,
  // one "may" asked of the controller as it resolves (608.2d): yes runs the first option, no the second (rd.mayElse, pickModes)
  // T58: the same with "If you do, B. Otherwise, C." / "If you don't, C.", the may's own action first in option 0 (its
  // "If you do" step after it) and C first in option 1, each option's words the sentence's own (Giant Opportunity,
  // Ostrich-Horse, Gutsplitter Gang, Kellan, the Kid). The yes runs the may's action; if it did nothing (no land among
  // the milled cards, no creature to blight), you did not, and C happens (rd.orElse, OPS.modal).
  // T184: punisher (608.2d): "target opponent may have you draw N cards. If the player doesn't, B." (Combustible Gearhulk): one
  // yes / no of THAT opponent's as it resolves (effects.js pickModes, chooser 'target': the opponent the option's own target
  // names, chosen as it went on the stack); yes runs the draw, no runs B
  if (!ws && n === 2) {
    const o = e.modes.options.map(x => [].concat(x)), sw = lc(et || text).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    const pm = /(?:^|[.,] )target opponent may have you (draw (?:a|one|two|three|four|five|\d+) cards?)\. if (?:the|that) player doesn'?t, ([^.]+)\./.exec(sw);
    if (pm && o[0].length === 1 && o[0][0] && o[0][0].op === 'draw' && o[1].some(x => x && x.target && x.target.who === 'target_opponent' && x.target.n_targets === 1))
      return { form: 'choice', mayElse: true, chooser: 'target', mayWords: 'have you ' + pm[1], modes: null, at: 'resolve', diffNames };
  }
  if (!ws && n === 2) {
    const o = e.modes.options.map(x => [].concat(x)), sw = lc(et || text).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    const norm = s => lc(s).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().replace(/\.$/, '').replace(/^(?:if you do|otherwise|if you don'?t),\s*/, '').replace(/^you may /, '');
    // an option with no words of its own (the data left them out) is taken when its op is the sentence's verb
    const VERB = { lose_life: /^you lose (?:\d+|x) life$/, put_counter: /^(?:put|get) .*(?:counters?\b|\{e\})|^blight \d+$/, return_from_gy: /^put .* into your hand$/, create_token: /^create /, draw: /^draw /, gain_life: /^you gain (?:\d+|x) life$/ };
    const same = (x, w) => (x && String(x.text || '').trim() ? norm(x.text) === norm(w) : !!(x && VERB[x.op] && VERB[x.op].test(norm(w))));
    const mm = /(?:^|[.,:] )you may ([^.]+)\. (?:if you do, ([^.]+)\. )?(?:if you don'?t|otherwise), ([^.]+)\./.exec(sw);
    if (mm && (sw.match(/\byou may\b/g) || []).length <= 1 + (/^you may /.test(mm[3]) ? 1 : 0) && o[0][0] && o[1][0]
      && same(o[0][0], mm[1]) && same(o[1][0], mm[3]) && (mm[2] ? o[0].length === 2 && same(o[0][1], mm[2]) : o[0].length === 1)
      && (mm[2] || !/^if you do\b/.test(sw.slice(mm.index + mm[0].length).trim())))
      return { form: 'choice', mayElse: true, orElse: true, mayWords: 'you may ' + mm[1], modes: null, at: 'resolve', chooser: 'you', diffNames };
  }
  // T326 day A (Contamination): "sacrifice this enchantment unless you sacrifice a creature" filed as two modes (the creature's
  // sacrifice, then this permanent's): the controller may sacrifice the creature; if they don't (or can't), this one goes
  // (608.2d; the may-else of T20: yes runs the first option, nothing done there runs the second)
  if (!ws && n === 2) {
    const o = e.modes.options.map(x => [].concat(x)), w = lc(et || text).replace(/\.$/, '').trim();
    const um = /(?:^|, )sacrifice (?:this [a-z]+|~) unless you sacrifice (an? [a-z]+)$/.exec(w);
    if (um && o.every(l => l.length === 1 && l[0] && l[0].op === 'sacrifice_forced') && o[1][0].target && o[1][0].target.object && o[1][0].target.object.or_self && !(o[0][0].target && o[0][0].target.object && o[0][0].target.object.or_self)) {
    { const x = o[0][0]; if (!String(x.text || '').trim()) { try { x.text = 'Sacrifice ' + um[1] + '.'; } catch (_) { /* frozen */ } if (x.rd) try { delete x.rd; } catch (_) { /* frozen */ } } }   // (the data gave the creature's sacrifice no words: read/sacrifice_forced.js read the line's own, "sacrifice this enchantment")
      return { form: 'choice', mayElse: true, orElse: true, mayWords: 'sacrifice ' + um[1], modes: null, at: 'resolve', chooser: 'you', diffNames };
    }
  }
  // T27: "Each opponent loses 3 life unless that player sacrifices a nonland permanent of their choice or discards a card"
  // filed as three modes (Torment of Hailfire, Nicol Bolas, the Deceiver): not modal; the life loss, each player choosing
  // a way out (effects.js lose_life with rd.punish: Table#punishInstead)
  if (!ws && n === 3) {
    const o = e.modes.options.map(x => [].concat(x)), w = lc(et || text);
    const m = /\bloses? \d+ life unless (?:they|that player) sacrifices? (?:a|an) (nonland permanent|permanent)(?: of their choice)? or discards? (?:a|one) cards?\b/.exec(w);
    if (m && o.every(l => l.length === 1 && l[0]) && o[0][0].op === 'lose_life' && o[1][0].op === 'sacrifice_forced' && o[2][0].op === 'discard') return { form: 'by', first: true, punish: { sac: { n: 1, what: m[1], other: false }, discard: 1 }, modes: null };
  }
  // T144: "<each opponent / that player> faces a villainous choice — A, or B." (701.56): not modal; each player facing it chooses
  // one of the two as it resolves (each opponent in turn order), "that player" / "they" in the options being that player
  if (!ws && n === 2) {
    // (Sycorax Commander: the whole trigger's words, an ability word and the trigger head before the choice)
    const vw = lc(et || text).trim().replace(MN.head(/(?:when|whenever) [^,—]+, (?=(?:each opponent|that player|defending player) faces a villainous choice — )/), '');
    // c5c34c (Hunted by The Family): "Choose up to four target creatures you don't control. For each of them, that creature's controller
    // faces a villainous choice — That creature becomes …, or you create a token that's a copy of it.": each target's controller faces
    // it, "that creature" / "it" that target (effects.js faces 'each_target'); the becomes step read with its own words (read/change_type.js)
    if (e.target && e.target.n_targets && /^choose up to (?:one|two|three|four|five) target creatures you don'?t control\. for each of them, that creature'?s controller faces a villainous choice — [^.]*?, or [^.]*?\.?$/.test(lc(et || text).trim())) {
      const CT = require('./change_type'); let ok = true;
      for (const o of e.modes.options) for (const x of [].concat(o)) if (x && x.op === 'set_pt') {
        const r = CT.read(x, { text: x.text || '', effects: [x], kind: 'activated' }, def); if (!r || r.unread || r.form !== 'shape' || !r.scope || r.scope.k !== 'it') ok = false; }
      if (ok) return { form: 'villain', faces: 'each_target', modes: null };
    }
    // T326 (Midnight Crusader Shuttle): "defending player faces …" with a sentence after the choice ("If you gain control of a creature this
    // way, …"): the attacker's defending player (effects.js faces 'defending')
    if (/^defending player faces a villainous choice — [^.]*?, or [^.]*?\.(?: if you gain control of a creature this way, [^.]*\.)?$/.test(vw) && e.modes.options.every(o => [].concat(o).length && [].concat(o).every(x => x && x.op))) return { form: 'villain', faces: 'defending', modes: null };
    const m = /^(?:then )?(each opponent|that player) faces a villainous choice — (?:[^.]*?), or (?:[^.]*?)\.?$/.exec(vw);
    if (m && !/\btarget\b/.test(lc(et || text)) && e.modes.options.every(o => [].concat(o).length && [].concat(o).every(x => x && x.op))) return { form: 'villain', faces: m[1] === 'each opponent' ? 'each_opp' : 'that', modes: null };
    // T198: "Then target opponent faces …" (Great Intelligence's Plan: the opponent is a target, chosen as the spell is cast), "each
    // opponent who lost N or more life this turn faces …" (Davros), "<Target creature's owner shuffles it …>, then faces …" (This
    // Is How It Ends: no subject of its own, the owner of what the effect before it targeted, maybe yourself)
    const w2 = lc(et || text).trim().replace(/^[ivx]+(?:, [ivx]+)* — /, ''), opts = e.modes.options.every(o => [].concat(o).length && [].concat(o).every(x => x && x.op));
    const m2 = opts && /^(?:then )?(target opponent|each opponent who lost (\d+) or more life this turn|faces) (?:faces )?a villainous choice — (?:[^.]*?), or (?:[^.]*?)\.?$/.exec(w2.replace(/^then faces /, 'faces '));
    // T326 (The Master, Gallifrey's End): "choose an opponent with the most life among your opponents. That player faces …": that one (a tie: you choose)
    if (opts && /^(?:you may )?(?:then )?choose an opponent with the most life among your opponents\. that player faces a villainous choice — (?:[^.]*?), or (?:[^.]*?)\.?$/.test(w2) && !/\btarget\b/.test(w2)) return { form: 'villain', faces: 'most_life', modes: null };
    if (m2 && m2[1] === 'target opponent') return { form: 'villain', faces: 'target', modes: null };
    if (m2 && m2[2]) return { form: 'villain', faces: 'each_opp', lostMin: +m2[2], modes: null };
    if (m2 && m2[1] === 'faces' && /^target creature's owner shuffles it into their library,? then faces a villainous choice\b/.test(lc(String(text || '')).trim())) return { form: 'villain', faces: 'owner', modes: null };
  }
  // T177: "Once during each of your turns, you may cast a spell from your hand or the top of your library without paying its
  // mana cost" (One with the Multiverse) filed as two modes (hand / library): not modal; a standing permission
  // (read/play_from_zone.js onceFree; rules.js classifyStatic reads rd.st)
  if (!ws && n === 2) { const st = require('./play_from_zone').onceFree(lc(et || text).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim());
    if (st && st.zone === 'hand_top') {
      for (const o of e.modes.options) for (const x of [].concat(o)) if (x && x.op === 'play_from_zone') { try { Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true }); Object.defineProperty(x, 'rd', { value: { key: 'by:modal', form: 'by', by: 'modal' }, enumerable: false, writable: true, configurable: true }); } catch (_) {} }
      return { form: 'by', by: 'play_from_zone', st, modes: null }; } }
  // T189: "Once during each of your turns, you may play a land from your graveyard or cast a permanent spell with mana value 3 or
  // less from your graveyard. If you do, it gains …" (Serra Paragon) filed as two modes (land / spell): not modal; one standing
  // permission (read/play_from_zone.js onceLandOrCast)
  if (!ws && n === 2 && e.modes.options.every(o => [].concat(o).length === 1 && [].concat(o)[0] && [].concat(o)[0].op === 'play_from_zone')) {
    const st = require('./play_from_zone').onceLandOrCast(lc(text || et).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim());
    if (st) {
      for (const o of e.modes.options) for (const x of [].concat(o)) { try { Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true }); Object.defineProperty(x, 'rd', { value: { key: 'by:modal', form: 'by', by: 'modal' }, enumerable: false, writable: true, configurable: true }); } catch (_) {} }
      return { form: 'by', by: 'play_from_zone', st, modes: null }; } }
  // T193: "You may sacrifice an artifact or discard a card. If you do, draw a card." filed as two modes, each the payment
  // (sometimes with the "if you do" steps after it: Highway Robbery): not modal; one optional payment made either way
  // (effects.js runList 'pay_either'; read/optional.js payEither). The payment ops are this reading's (rdBy); an option's
  // later steps run after its payment; the steps after the modal ride on it (608.2c).
  if (!ws && n === 2) {
    const OPT = require('./optional'), w0 = OPT.payEither(et || text), wu = w0 ? null : OPT.payUnless(et || text), o = e.modes.options.map(x => [].concat(x));
    const OP = { sacrifice: 'sacrifice_forced', discard: 'discard' };
    // (T326 "unless": Bebop & Rocksteady; the ways in the data's option order, and no declining: rd.must)
    let ways = w0 || wu; if (ways && !ways.every((w, i) => o[i][0] && o[i][0].op === OP[w.act]) && wu) ways = ways.slice().reverse();
    if (ways && ways.every((w, i) => o[i][0] && o[i][0].op === OP[w.act])) {
      for (const l of o) { const x = l[0]; try { Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true }); } catch (_) {} }
      return Object.assign({ form: 'pay_either', ways, modes: null, at: 'resolve', chooser: 'you' }, wu ? { must: true } : {});
    }
  }
  // T326 (The Biblioplex; cards.js lookKeepRefile): "you may reveal it and put it into your hand. If you don't put the card into
  // your hand, you may put it into your graveyard." after a look at the top card, the kind its own condition (e.keepIf): not modal;
  // effects.js look_keep asks for the hand when the card is that kind, then for the graveyard when it stayed; the two ways are its own
  // T326 (Zur's Weirding): the draw replacement's "If a player does, put that card into its owner's graveyard. Otherwise, that player
  // draws a card." filed as two modes: Game#drawReplaced 'pay_mill' (read/replacement.js PAY_MILL_DRAW); the two ways are its own
  if (!ws && n === 2 && require('./replacement').PAY_MILL_DRAW.test(lc(text || '').trim().replace(/\s+/g, ' '))) {
    for (const o of e.modes.options) for (const x of [].concat(o)) if (x) try { Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true }); } catch (_) {}
    return { form: 'by', by: 'replacement', modes: null };
  }
  if (!ws && n === 2 && e.keepIf) {
    for (const o of e.modes.options) for (const x of [].concat(o)) if (x) try { Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true }); } catch (_) {}
    return { form: 'look_keep', cond: e.keepIf, modes: null, at: 'resolve', chooser: 'you' };
  }
  if (!ws) {
    // not a modal ability: an "A or B" choice, or another part's words
    const words = et || text;
    const ch = readChoice(e, words);
    if (ch) return Object.assign({ modes: null, at: 'resolve', chooser: 'you', diffNames }, ch);
    // T326 (Corpseberry Cultivator): a lone "you may forage" (701.61a) filed as two modes (exile three / sacrifice a Food): the keyword
    // action, asked and performed (effects.js modal 'kwact', engine2/sim/kwaction.js); its two ways are the action's (rdBy)
    if (/^you may forage\.?$/.test(lc(words || '').trim()) && n === 2) {
      for (const o of e.modes.options) for (const x of [].concat(o)) if (x) try { Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true }); } catch (_) {}
      return { form: 'kwact', act: 'forage', words: 'you may forage', modes: null, at: 'resolve', chooser: 'you' };
    }
    // e2 (Jinnie Fay, Jetmir's Second): "If you would create one or more tokens, you may instead create that many <A> or that many <B>."
    // filed as two modes: a token replacement (read/replacement.js token_choose; effects.js makeTokens), its two tokens the options
    if (n === 2 && /^if you would create one or more tokens, you may instead create that many .+ or that many .+\.?$/.test(lc(words || '').trim()) && e.modes.options.every(o => [].concat(o).length === 1 && [].concat(o)[0] && [].concat(o)[0].op === 'create_token' && [].concat(o)[0].token)) {
      for (const o of e.modes.options) for (const x of [].concat(o)) try { Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true }); Object.defineProperty(x, 'rd', { value: { key: 'by:modal', form: 'by', by: 'modal' }, enumerable: false, writable: true, configurable: true }); } catch (_) {}
      return { form: 'by', by: 'replacement', modes: null };
    }
    // c5 (Quarry Hauler): "for each kind of counter on target permanent, put another counter of that kind on it or remove one from it"
    // filed as two modes "chosen separately for each kind of counter": the first mode's put_counter is read/put_counter.js another_kind
    // with orRemove (the add-or-remove choice per kind, effects.js anotherKind); it alone runs (form 'run_first'), the second is its words
    if (n === 2 && /^chosen separately for each kind of counter\.?$/.test(lc(words || '').trim()) && [].concat(e.modes.options[0]).length === 1 && [].concat(e.modes.options[1]).length === 1) {
      const a0 = [].concat(e.modes.options[0])[0], b0 = [].concat(e.modes.options[1])[0];
      let r0 = null; try { r0 = a0 && a0.op === 'put_counter' ? require('./put_counter').read(a0, { text }, def) : null; } catch (_) { r0 = null; }
      if (r0 && r0.form === 'another_kind' && r0.orRemove && b0 && b0.op === 'remove_counter' && /^or remove one from it\.?$/i.test(String(b0.text || '').trim())) {
        try { Object.defineProperty(b0, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true }); } catch (_) {}
        return { form: 'run_first', modes: null, at: 'resolve', chooser: 'you' };
      }
    }
    /* c5c34c (Worms of the Earth): "At the beginning of each upkeep, any player may sacrifice two lands of their choice or have this
       enchantment deal 5 damage to that player. If a player does either, destroy this enchantment.": each player in turn may do one; the
       first who does ends it (effects.js modal 'any_player_pay'; the branch after it is its words) */
    { const wm = /^at the beginning of each upkeep, any player may sacrifice (two|three|\d+) lands of their choice or have (?:this enchantment|~) deal (\d+) damage to that player\. if a player does either, destroy (?:this enchantment|~)\.?$/.exec(lc(words || '').trim());
      if (n === 2 && wm) { for (const o of e.modes.options) for (const x of [].concat(o)) if (x) try { Object.defineProperty(x, 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true }); } catch (_) {}
        return { form: 'any_player_pay', sac: { two: 2, three: 3 }[wm[1]] || +wm[1], dmg: +wm[2], modes: null, at: 'resolve', chooser: 'any' }; } }
    const part = otherPart(words);
    // modal wordings of its own the engine would play wrong (Seasons' pawprints, "modes that total N"): a gap, not a guess
    return { form: 'unread', modes: null, unread: words || '(no words)', part, parked: !/^modal: /.test(part) };
  }
  // Tiered (702.183): "• Fire — {0} — Fire Magic deals 1 damage …": exactly one mode, its cost paid with the cast
  if ((!cost || cost === 'tiered') && (kws.has('tiered') || /^\s*tiered\b/i.test(head))) {
    const tw = tierWords(ws);
    // c5c34c (Vincent's Limit Break): "… and has the chosen base power and toughness. • Galian Beast — {0} — 3/2.": each tier is
    // only a size; the mode's set_pt reads it (read/set_pt.js tier_pt: the head's target, until end of turn)
    const tierPt = tw && tw.every(w => /^\d+\/\d+\.?$/.test(w)) && /\bhas the chosen base power and toughness\.?\s*$/i.test(head.replace(/\([^)]*\)/g, ' ').trim());
    if (tw && (tierPt || !/\bchosen\b/i.test(head.replace(/\([^)]*\)/g, ' ')))) return { form: 'modes', modes: tw.map(readMode), min: 1, max: 1, chooser: 'you', repeat: false, unchosen: null, more: null, cost: 'tiered', at: 'cast', diffNames };
    return { form: 'unread', modes: ws.map(readMode), unread: head || text, part: 'keyword:tiered', parked: false };
  }
  const modes = ws.map(readMode);
  if (cost === 'spree') return { form: 'modes', modes, min: 1, max: n, chooser: 'you', repeat: false, unchosen: null, more: null, cost: 'spree', at: 'cast', diffNames };
  const hd = readHead(head || text, n);
  if (hd.unread) return { form: 'unread', modes, unread: hd.unread, part: hd.part || 'modal', parked: false };
  if (hd.returnThose) { delete hd.returnThose;
    if (!e.modes.options.every(o => { const l = [].concat(o); return l.length === 1 && l[0] && l[0].op === 'return_from_gy' && l[0].zone_to === 'hand' && l[0].target && l[0].target.n_targets === 1 && /^target [a-z]+ card\.?$/i.test(String(l[0].text || '').trim()); }))
      return { form: 'unread', modes, unread: head || text, part: 'modal', parked: false }; }
  // an escalate cost whose words cards.js could not read (def.optUnread): one mode only would be a guess
  if (kws.has('escalate') && def && def.opt && !def.opt.escalate) return { form: 'unread', modes, unread: 'escalate cost: ' + String((def.optUnread || []).find(x => /^escalate/.test(x)) || ''), part: 'cost: escalate', parked: false };
  return Object.assign({ form: 'modes', modes, at: 'cast', diffNames, cost: kws.has('escalate') ? 'escalate' : kws.has('entwine') ? 'entwine' : null }, hd);
}

/** The words of mode `i`, or '' when the modes were not read. */
function wordsOf(e, i) { const m = e && e.rd && e.rd.modes && e.rd.modes[i]; return m ? m.words : ''; }
/** True when mode `i` says "another target": its own card is not a target for it. */
function another(e, i) { const m = e && e.rd && e.rd.modes && e.rd.modes[i]; return !!(m && m.another); }
/** True: mode `i` can be chosen whatever is on the table. Null: it has a required target of its own (or was not read): look. */
function legal(e, i) {
  const m = e && e.rd && e.rd.modes && e.rd.modes[i];
  if (!m) return null;
  return !m.targets || m.optional || m.player ? true : null;
}
/** The read of a modal effect (reading it now if the loader did not). */
function of(e, text, def) { readModal(e, text, def); return (e && e.rd) || {}; }
/** Wording left unread that the engine must not play (a gap, nothing happens). */
function blocked(e) { return !!(e && e.rd && e.rd.form === 'unread' && !e.rd.parked); }
/** The modal effect whose escalate cost is paid for each mode beyond the first (702.120a), or null. */
function escalates(def) {
  for (const a of (def && def.abilities) || []) for (const e of (a && a.effects) || []) if (e && e.op === 'modal' && e.rd && e.rd.cost === 'escalate') return e;
  return null;
}
function parse(def) {
  const walk = (effs, text) => {
    for (const e of effs || []) {
      if (!e || typeof e !== 'object') continue;
      if (e.op === 'modal') { readModal(e, text, def); if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk(Array.isArray(o) ? o : [o], text); }
      for (const k of ['sub', 'then', 'else']) if (Array.isArray(e[k])) walk(e[k], text);
    }
  };
  for (const a of (def && def.abilities) || []) if (a) walk(a.effects, a.text || '');
  // T190: the branch after a 'reveal_hand_or_top' modal ("If you reveal a creature card this way, put it onto the battlefield") is its
  for (const a of (def && def.abilities) || []) { const L = (a && a.effects) || []; for (let i = 0; i + 1 < L.length; i++) if (L[i] && L[i].op === 'modal' && L[i].rd && L[i].rd.form === 'reveal_hand_or_top' && L[i + 1] && L[i + 1].op === 'branch' && /^if you reveal a creature card this way$/i.test(String((L[i + 1].condition || {}).text || '').trim())) Object.defineProperty(L[i + 1], 'rdBy', { value: 'modal', enumerable: false, writable: true, configurable: true }); }
}
/**
 * Is this branch the "If …, [you may] choose two / both / any number instead" sentence after the modes (the data files it
 * as a branch after the modal, sometimes with only its "if" half as the condition)? It is read with the modes (rd.more).
 */
const MORE_BRANCH = /\bchoose (?:two|both|any number|one or more) instead\.?$/i;
function moreBranch(br) {
  if (!br || br.op !== 'branch' || !br.condition) return false;
  return MORE_BRANCH.test(String(br.condition.text || '').trim()) || MORE_BRANCH.test(String(br.text || '').trim());
}
/** The card lock's reader protocol: read(e, a, def). */
function read(e, a, def) { readModal(e, (a && a.text) || '', def); return e.rd; }

module.exports = { WASTEWAKER, tierCosts, moreBranch, modeWords, plusWords, readMode, readHead, readModal, read, of, legal, another, wordsOf, blocked, escalates, parse };
