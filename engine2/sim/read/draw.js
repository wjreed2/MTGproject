'use strict';
// Reader for the part draw (P4, 9 Dec): every wording decision about "<who> [may] draw(s) <amount>", the keyword actions
// that draw (connive 701.50, learn 701.48, recruit), and the effects the data files as op draw that are not draws at all
// ("put N of them into your hand": 121.1, only a draw is a draw) is made here, once, when the card is loaded. The handler
// (effects.js OPS.draw) reads only the fields written under `e.rd`:
//
//   key      the words it was read from (an effect copied with other words is read again)
//   form     'draw'      a player draws (121.2: one card at a time, each its own event: Game#draw)
//            'to_hand'   "put N of them / that card / one of those cards into your hand": cards an earlier look, reveal or
//                        mill picked go to the hand. NOT a draw (no "whenever you draw" trigger, no replacement, 121.1).
//                        `anaphor` 'it' when it is the one card a reveal found ("put that card into your hand")
//            'piles'     "An opponent separates those cards into two piles. Put one pile into your hand" (Fact or Fiction)
//            'lesson'    learn's other choice, "reveal a Lesson card you own from outside the game": a Commander game has no
//                        cards outside the game (no sideboard), so there is never one to reveal
//            'connive'   "<it> connives [N]" (701.50a): the permanent's controller draws N, then discards N, and puts a +1/+1
//                        counter on it for each nonland card discarded this way. `conniver` 'self' | 'target' | 'aimed' (T315: the
//                        ability's earlier target, "target … . It connives.") | 'it' (the
//                        object the event or an earlier part named) | 'targets' (each of the targets) | 'convoked' (each
//                        creature that convoked the spell). The data's own discard / counter / branch effects that spell the
//                        same connive out are marked `rdBy = 'connive'` and do nothing on their own
//            'recruit'   "recruit": draw a card, then discard a card; if a nonland card was discarded, the data's
//                        create_token after it (marked rdBy) is made
//            'learn'     "learn" (701.48a) with no cards outside the game: you may discard a card; if you do, draw a card
//            'replace'   the draw is what a replacement does instead (Thought Reflection's "draw two cards instead"): rules.js
//                        reads the replacement; the op never runs on its own
//   who      'you' | 'target_player' | 'target_opponent' (chosen as it goes on the stack, runList tpPick) | 'each_player' |
//            'each_opponent' | 'that' (the player the event or an earlier part named: "that player", "defending player",
//            "the chosen player") | 'controller' (a permanent's controller: "its controller", "enchanted creature's
//            controller", "the source's controller") | 'owner' (its owner) | 'you_and_that' ("you and that player each draw")
//            | 'each_other' (each player other than you; `otherThan 'that'` other than the event's player) | 'opps_of' (each opponent of `of` 'that' player / the permanent's
//            'controller') | 'chosen_opponent' ("an opponent draws": you choose one, not a target) | 'chosen_player' ("choose
//            a second player to draw a card") | 'target_players' (several targets: `count` { n, upTo, any, opps, other })
//            | 'you_and' (you and `also` 'that' | 'controller' | 'those' | 'target' | 'opps' each draw; when the data split
//            the clause into two effects, the first reads 'you' and the second the other player: 'that' | 'controller' |
//            'those' | 'target_player' | 'target_opponent' | 'opps') | 'those' (the players an attack was aimed at)
//   fewest   "each player with fewer cards in hand than the player with the most …" (with diff { vs: 'most' })
//   steal_draws (form) "until end of turn, if target player would draw a card, instead that player skips that draw and you
//            draw a card" (Plagiarize): a replacement for the rest of the turn
//   watch 'discarded'|'sacrificed': the op before it is rdWatch'd (runList snapshots); wheel {gy}: each player may shuffle
//            their hand (and graveyard) into their library, who does draws; landDrop: each player may put a land from hand
//   whoDid   with who 'each_player' / 'each_opponent': only some of them: 'discarded' | 'sacrificed' | 'did' | 'didnt' (the
//            players the step before recorded in ctx.didWho: "each player who discarded a card this way draws", "each player
//            who does draws seven") | 'controls' (each one who controls a permanent matching `controls`, a filter)
//   thatIs   'chosen': "that player" is the opponent the ability's "Choose an opponent." named (chosen as it resolves)
//   subIfDrew the data's sub under this draw starts "If you do": it runs only if a card was drawn
//   may      true when the drawing player chooses whether to draw ("you may draw", "each player may draw", "that player may
//            draw"). A "may" that belongs to something else ("you may discard a card. If you do, draw") is not this
//   chooserPick {tgt:'opponent'}: the deciding player is a target of its own ("target opponent may have you draw")
//   chooser  who decides a `may` other than the drawer: 'self' ("you may have target opponent draw") | 'other' ("target
//            opponent may have you draw a card", "defending player may have you draw")
//   n        the amount when the words give it and the data's own n is missing or only a name ("Cycling", "a card")
//   upTo     "draw up to N cards": the player chooses 0..N
//   diff     "draw cards equal to the difference": { vs: 'k', k } (fewer than K cards in hand) | { vs: 'that' } (that
//            player's hand minus yours) | { vs: 'discarded', k } (K minus the cards discarded this way) | { vs: 'most' }
//   half 'library': half the drawer's library, rounded up; fromAmount 'most': the most any player discarded (ctx.amountBy)
//   diff {vs: 'that', tgt: 'opponent'}: the hand compared is a target of its own ("if target opponent has more …"), chosen on announce
//   shortfall {k, life}: each player gains `life` for each card fewer than k they drew this way (Truce)
//   delay {whose, when}: drawn at the beginning of the next upkeep / end step (the words' own timing)
//   rest (to_hand): "the rest" (every card still looked at)
//   fromAmount 'last' when "draw that many" reads what the part before it counted (ctx.amount); `plus` "that many plus K"
//   ifDiscarded true for learn's spelled-out "discard a card to draw a card": no draw unless a card was discarded
//   unread   the words not understood: the handler records a gap (Game#skip) and does nothing, never a guess
//
// parse(def) is called from cards.js; read(e, a, def) is also called lazily by the handler for effects built at run time.

const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20 };
const norm = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const lc = s => norm(s).toLowerCase();
const numOf = w => (w == null ? null : NUM[w] != null ? NUM[w] : /^\d+$/.test(w) ? +w : null);
const NW = '(a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|\\d+|x)';

// The ability's effect words: without its trigger head ("Whenever you draw …, "), activation cost or ability word.
function body(at, kind) {
  let t = String(at || '');
  t = t.replace(/^[^—\n"]{1,40} — (?=[A-Z])/, '');
  if (kind === 'triggered') { const m = /^(?:whenever|when|at)\b(?:[^,"]|"[^"]*")*?,\s*/i.exec(t); if (m) t = t.slice(m[0].length); }
  if (kind === 'activated') { const i = t.indexOf(': '); if (i > 0 && i < 200 && !/\.\s/.test(t.slice(0, i))) t = t.slice(i + 2); }
  return t;
}

// Every "draw" verb in an ability's effect words, in order, with the words in front of it back to the clause boundary.
// A verb that is not an action ("would draw", "drawn", "draw step", "your first draw", inside a quoted ability) is skipped.
function clauses(text) {
  const out = [], t = String(text || '').replace(/"[^"]*"/g, m => ' '.repeat(m.length)).replace(/“[^”]*”/g, m => ' '.repeat(m.length)).replace(/\([^)]*\)/g, m => ' '.repeat(m.length));
  const re = /\b(draws?)\b/gi; let m;
  while ((m = re.exec(t))) {
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 90), before = t.slice(Math.max(0, m.index - 120), m.index);
    if (/^\s+step\b/i.test(after) || (/\b(?:would|could|you'?ve|they'?ve|first|second|third|cards? you|have you|has|had|can'?t|cannot|didn'?t)\s*$/i.test(before) && !/\bmay have you\s*$/i.test(before))) continue;   // (e3e415 Tell Me What You See: "target opponent may have you draw a card" is a draw)
    if (/^\s+(?:more than|no cards)\b/i.test(after)) continue;
    const b = before.split(/[.;:•\n|]|\bthen\b|\binstead\b/i).pop();
    const end = after.search(/[.;•\n]|,\s*then\b|\bthen\b|, and\b(?! lose)/i);
    out.push({ pre: lc(b), words: lc('draw' + (m[1].length === 5 ? 's' : '') + (end < 0 ? after : after.slice(0, end))), at: m.index });
  }
  return out;
}

// Who draws, from the words in front of the verb. null: nothing said ("draw a card", "you draw"): the data's own who.
// undefined: words naming no player we know.
function whoOf(pre) {
  let p = lc(pre).replace(/ \(of [^)]*\)/g, '').replace(/\bmay\s*$/, '').replace(/\b(?:also|each turn|this turn)\b/g, ' ').replace(/\s+/g, ' ').trim();
  // "<chooser> may have <player> draw": the chooser decides, the other player draws
  { const m = /^(.*?)\bmay have (.+)$/.exec(p);
    if (m) { const d = whoOf(m[2]) || { who: 'you' }; if (!d.who) return undefined; const c = lc(m[1]).split(/,|\bor\b|\band\b|—/).pop().trim();
      return Object.assign({}, d, { may: true, chooser: /^(?:you|if you do)?$/.test(c) || /\byou$/.test(c) ? 'self' : /^(?:target opponent|defending player|that player|an opponent)$/.test(c) ? 'other' : undefined }, c === 'target opponent' ? { chooserPick: { tgt: 'opponent' } } : {}); } }
  { const m = /\byou and (that|target|the chosen|defending|the attacking|another target|the controller of|those|each other|each) ?(player|opponent|players|creatures?|those creatures)?[a-z ]*?(?: each)?$/.exec(p);
    if (m) { const k = m[1]; return { who: 'you_and', also: k === 'those' ? 'those' : k === 'the controller of' ? 'controller' : k === 'another target' || k === 'target' ? 'target' : k === 'each other' || k === 'each' ? 'opps' : 'that' }; } }
  { const m = /(?:^|, |\. )(?:then )?each (player|opponent) who ([^,]+)$/.exec(p);   // (twin a8 Anax and Cymede & Kynaios and Tiro: ", then each opponent who didn't")
    if (m) return { who: m[1] === 'player' ? 'each_player' : 'each_opponent', whoDid: m[2].trim() }; }
  // the subject is the last phrase: after a comma, "and", "or", an "if …," clause
  p = p.split(/,|\band\b(?! (?:that|target|each) (?:player|opponent) each\b)|\bor\b|\(|—|\|/).pop().trim();
  p = p.replace(/^(?:if you do|if they do|if that player does|if the player does|when you do|otherwise|then|instead|only)\s*/, '').replace(/\s*(?:then|only)$/, '').trim();
  p = p.replace(/ \(of [^)]*\)$/, '');
  if (/^each player who\b/.test(p)) return { who: 'each_player', whoDid: p.replace(/^each player who /, '') };
  if (/^each opponent who\b/.test(p)) return { who: 'each_opponent', whoDid: p.replace(/^each opponent who /, '') };
  if (/^each player with fewer cards in hand than the player with the most cards in hand$/.test(p)) return { who: 'each_player', fewest: true };
  if (/^each of (?:that player'?s|its controller'?s|their) opponents$/.test(p)) return { who: 'opps_of', of: /^each of its/.test(p) ? 'controller' : 'that' };
  if (/^(?:each )?(?:other )?player other than (?:you|that player)$|^each other player$/.test(p)) return { who: 'each_other' };
  if (/^each player$|^all players$|^players each$|^each of those players$/.test(p)) return { who: 'each_player' };
  if (/^each opponent$|^your opponents each$/.test(p)) return { who: 'each_opponent' };
  if (/^an opponent$|^an opponent of your choice$|^the chosen opponent$/.test(p)) return { who: 'chosen_opponent' };
  if (/^choose a (?:second |third )?player to$/.test(p)) return { who: 'chosen_player', distinct: /^choose a (?:second|third) /.test(p) || undefined };   // t19: a different player
  { const m = /^(?:(any number of|up to (one|two|three|\d+)|(two|three|\d+)|another) )?target (players?|opponents?)(?: other than (that player|you))?(?: each)?$/.exec(p);
    if (m) { if (!m[1] && /s$/.test(m[4])) return undefined;
      if (!m[1] || m[2] === 'one' || m[1] === 'another') return { who: /^opponent/.test(m[4]) ? 'target_opponent' : 'target_player', upToOne: m[2] === 'one' || undefined, other: m[1] === 'another' || undefined };
      return { who: 'target_players', count: { n: m[3] ? numOf(m[3]) : m[2] ? numOf(m[2]) : null, upTo: !!m[2], any: m[1] === 'any number of', opps: /^opponent/.test(m[4]), other: m[5] === 'that player' ? 'that' : m[5] === 'you' ? 'you' : null } }; } }
  if (/^(?:its|their) owners?$|^(?:that|the|this) [a-z ,'-]*?'s? owners?$|^(?:the )?owner of [a-z ]+$/.test(p)) return { who: 'owner' };
  if (/^(?:its|their) controllers?$|^(?:enchanted|equipped|that|target|the|this) [a-z ,'-]*?'s? controllers?$|^the source'?s controller$|^(?:the )?controller of [a-z ]+$/.test(p)) return { who: 'controller' };
  if (/^(?:that|defending|attacking|the chosen|the damaged|the attacking|the target|the active|the) (?:player|opponent)$|^the monarch$|^that attacking player$|^they$|^he or she$|^that player's controller$/.test(p)) return { who: 'that' };
  if (/^you$/.test(p) || p === '') return null;
  if (/^if\b|^as long as\b|^unless\b|^for each\b|^where\b/.test(p)) return null;
  return undefined;
}

function amountOf(words) {
  const w = words.replace(/^draws?\s+/, 'draw ');
  let m;
  if ((m = new RegExp('^draw up to ' + NW + ' cards?\\b').exec(w))) return { upTo: numOf(m[1]) == null ? 'x' : numOf(m[1]) };
  if ((m = /^draw that many(?: cards)? plus (one|two|three|\d+)\b/.exec(w))) return { fromAmount: 'last', plus: numOf(m[1]) };
  if (/^draw that many\b|^draw cards equal to that number\b|^draw that much\b/.test(w)) return { fromAmount: 'last' };
  if (/^draw cards? equal to the difference\b|^draw the difference\b/.test(w)) return { diff: true };
  if (/^draw (?:a|one) card for each\b|^draw cards equal to\b|^draw a number of cards equal to\b|^draw x cards\b|^draw (?:that|this) number of cards\b|^draw cards\b/.test(w)) return { counted: true };
  if ((m = new RegExp('^draw ' + NW + ' (?:additional )?cards?\\b').exec(w))) return { n: m[1] === 'x' ? { kind: 'x' } : { kind: 'fixed', value: numOf(m[1]) } };
  if (/^draws?$/.test(w)) return { n: { kind: 'fixed', value: 1 } };
  return null;
}

// Effects the data files as draw that put chosen cards into the hand (not draws, 121.1).
const TO_HAND = /\binto (?:your|its owner'?s|their(?: owner'?s)?|that player'?s) hands?\b/;

function parse(def) {
  const W = { activated: 'activated', triggers: 'triggered', statics: 'static', replacements: 'replacement', gyAbilities: 'activated', handAbilities: 'activated', loyaltyAbilities: 'activated', manaAbilities: 'activated' };
  for (const k of Object.keys(W)) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walkAbility(a.effects, a.text, a, def, W[k]); }
}

// The draw effects of one ability in reading order (sub, then/else, modes too; a granted ability's are its own), so the n-th
// effect without words of its own is matched with the n-th draw clause of the ability's text.
function drawsOf(effs, out, granted) {
  for (const e of [].concat(effs || [])) {
    if (!e || typeof e !== 'object') continue;
    if (e.op === 'grant_ability' && e.granted) { granted.push(e); continue; }
    if (e.op === 'draw') out.push(e);
    drawsOf(e.sub, out, granted); drawsOf(e.then, out, granted); drawsOf(e.else, out, granted);
    if (e.modes && e.modes.options) for (const o of e.modes.options) drawsOf(o, out, granted);
  }
  return out;
}
function walkAbility(effs, text, a, def, where) {
  const granted = [], list = drawsOf(effs, [], granted);
  for (const g of granted) {
    const q = /"([^"]+)"/.exec(String(g.text || '')) || [null, String(g.text || '')];
    walkAbility(g.sub, q[1], { kind: g.granted.kind, text: q[1], effects: g.sub }, def, g.granted.kind === 'triggered' ? 'triggered' : g.granted.kind === 'activated' ? 'activated' : 'static');
  }
  if (!list.length) return;
  const bodyText = body(text || '', where);
  const cl = clauses(bodyText);
  const used = new Set();
  // effects with their own words claim the clause those words start; the rest take the remaining clauses in order
  for (const e of list) {
    const own = lc(e.text).replace(/\.$/, '');
    if (!own) continue;
    const i = cl.findIndex((c, k) => !used.has(k) && (own.includes(c.words.slice(0, 14)) || c.words.startsWith(own.replace(/^(?:then |and |you may |if you do, )+/, '').slice(0, 14))));
    if (i >= 0) { used.add(i); e._cl = cl[i]; }
  }
  let k = 0;
  for (const e of list) if (!e._cl && !lc(e.text)) { while (k < cl.length && used.has(k)) k++; if (k < cl.length) { used.add(k); e._cl = cl[k++]; } }
  // "You and that player each draw …": the data most often files it as two effects (yours, then the other player's). The
  // first keeps the clause as yours, the one after it with no clause of its own is the other player's half.
  for (let i = 0; i + 1 < list.length; i++) {
    const a1 = list[i], w1 = a1._cl && whoOf(a1._cl.pre);
    if (!w1 || w1.who !== 'you_and') continue;
    const b1 = list.slice(i + 1).find(x => !x._cl && sameList(a1, x, effs));
    if (b1) { a1._cl = Object.assign({}, a1._cl, { half: 'you' }); b1._cl = Object.assign({}, a1._cl, { half: 'other' }); }
  }
  for (const e of list) { const c = e._cl; delete e._cl; read(e, a, def, where, c || null, lc(bodyText), effs); }
}

// The keyword action a clause is (connive / learn / recruit), and what it acts on.
const CONNIVE = /\b(?:(you may have) )?(this creature|it|he|she|they|~|each of x target creatures you control|each creature that convoked this spell|target [a-z ]+?|[a-z0-9 ,'-]+?) connives?(?: (x|\d+|one|two|three))?\b/;
function conniverOf(subj, def) {
  const s = lc(subj);
  if (/^(?:this creature|~)$/.test(s) || (def && (s === lc(def.name) || s === lc(String(def.name).split(',')[0]) || s === lc(String(def.name).split(' // ')[0])))) return 'self';
  if (/^each of x target creatures you control$/.test(s)) return 'targets';
  if (/^each creature that convoked this spell$/.test(s)) return 'convoked';
  if (/^target\b/.test(s)) return 'target';
  if (/^(?:it|he|she|they)$/.test(s)) return 'it';
  return null;
}

function read(e, a, def, where, cl, bw, effs) {
  if (!e || e.op !== 'draw') return null;
  const text = norm(e.text), at = norm(a && a.text);
  const key = text + '|' + JSON.stringify(e.n || null) + '|' + ((e.target && e.target.who) || '') + '|' + (e.zone_from || '') + '|' + at.length;
  if (/^and draw three cards$/.test(text.trim()) && /\bthat player chooses target player who has more cards in hand than they do and is their opponent\. the first player may discard their hand and draw three cards\b/.test(at.toLowerCase()))   /* (D4f: the ability's text is not lowercased here) */ return (e.rd = { key, form: 'by', by: 'oath', who: null, may: false, n: null });   // c5 (Oath of Scholars: read/discard.js oath_hand draws)
  if (e.rdBy === 'search_library') return (e.rd = { key, form: 'by', by: e.rdBy, who: null, may: false, n: null });
  if (/^you draw a card for each land card put into a graveyard this way\.?$/.test(text.trim()) && require('./modal').WASTEWAKER.test(at.replace(/\s+/g, ' '))) return (e.rd = { key, form: 'by', by: 'modal', who: null, may: false, n: null });   // e2 (Eumidian Wastewaker: the modal 'disc_or_sac_both' draws)
  if (e.rdBy === 'tuck') return (e.rd = { key, form: 'by', by: e.rdBy, who: null, may: false, n: null });   // e2 (Vendilion Clique: read/tuck.js hand_pick draws for that player only when a card went)   // T101: a search's split did it (read/search_library.js)
  if (e.rd && e.rd.key === key) return e.rd;
  // T175: "Each player puts the cards they revealed this way into their hand" (Explore the Vastlands): read/reveal.js each_top_pick does it
  // T217: "Then they each put the card they revealed into their hand" after "two target players each reveal the top card …"
  // (Parker Luck; Keen Duelist): read/reveal.js 'duel' does it (claimed)
  if (/^(?:then )?(?:you|they) each put the card (?:you|they) revealed into (?:your|their) hands?$/.test(text.toLowerCase().replace(/\.$/, '')) && require('./reveal').DUEL.test(at.toLowerCase())) return (e.rd = { key, form: 'by', by: 'reveal', who: null, may: false, n: null });
  if (/^each player puts the cards they revealed this way into their hand$/.test(text.toLowerCase().replace(/\.$/, '')) && require('./reveal').VASTLANDS.test(at.toLowerCase())) return (e.rd = { key, form: 'by', by: 'reveal', who: null, may: false, n: null });
  where = where || (a && a.kind) || '';
  if (cl === undefined) {                        // read lazily: the ability's other draws decide which clause is this one's
    const list = drawsOf(a ? a.effects : [], [], []);
    if (a && list.includes(e)) { walkAbility(a.effects, a.text, a, def, where); if (e.rd && e.rd.key === key) return e.rd; }
    cl = null; bw = lc(body(at, where));
  }
  const rd = e.rd = { key, form: 'draw', who: null, may: false, n: null };
  const t = lc(text).replace(/\.$/, '');
  // T219: "Any number of target opponents each discard their hands, then draw seven cards" (Wheel and Deal): the players the
  // discard chose as it went on the stack draw (e.rdTpOf, as read/mill.js and read/sacrifice_forced.js do), not one new target
  { const L = (a && a.effects) || [], i = L.indexOf(e), p = i > 0 ? L[i - 1] : null;
    if (/^then draw (?:a card|\w+ cards)$/.test(t) && p && p.op === 'discard' && /^any number of target (?:opponents|players) each discard their hands$/.test(lc(p.text).replace(/\.$/, ''))) {
      Object.defineProperty(e, 'rdTpOf', { value: p, enumerable: false, configurable: true, writable: true });
      rd.who = 'target_players'; rd.count = { any: true, opps: /opponents/.test(lc(p.text)) }; return rd;
    } }
  // T326 (Goliath Hatchery): "choose a creature you control, then draw cards equal to its total toxic value" (702.164b): the
  // controller chooses one as it resolves (pilot chooseCreatures 'stat_toxic'), the count its Game#toxicTotal (effects.js drawCount)
  // c5 (Baleful Stare): "Target opponent reveals their hand. You draw a card for each Mountain and red card in it.": each card in the
  // revealed hand that is a Mountain or is red, counted once (effects.js drawCount rd.mtnRed: the reveal's target player, ctx.tpNow)
  // (c5: Withering Gaze, "each Forest and green card in it": rd.mtnRed holds the land and colour, ['forest', 'G'])
  { const bs = /^target opponent reveals their hand\. you draw a card for each (mountain and red|forest and green) card in it\.?$/.exec(lc(at).trim());
    if (bs && (t === '' || t === 'you draw a card for each ' + bs[1] + ' card in it')) { rd.who = 'you'; rd.mtnRed = bs[1] === 'forest and green' ? ['forest', 'G'] : true; return rd; } }
  if (t === 'choose a creature you control, then draw cards equal to its total toxic value') { rd.who = 'you'; rd.chooseToxic = true; return rd; }
  // T326 (Pain's Reward): "… The high bidder loses life equal to the high bid and draws four cards.": the high bidder of the auction
  // the lose_life before it ran (read/lose_life.js 'bid_any', effects.js ctx.bidWinner)
  if (/^and draws (?:a card|\w+ cards)$/.test(t) && /each player may bid life\. you start the bidding with a bid of any number\. in turn order, each player may top the high bid\. the bidding ends if the high bid stands\. the high bidder loses life equal to the high bid and draws (?:a card|\w+ cards)\.?/.test(lc(at).trim())) { rd.who = 'bidder'; return rd; }
  const dataWho = (e.target && e.target.who) || 'you';
  const formula = lc(e.n && e.n.formula);
  bw = bw || '';

  // ── a replacement's own "draw … instead": rules.js reads the replacement ──
  if (where === 'replacement' || (a && a.kind === 'replacement')) {
    rd.form = 'replace'; rd.who = dataWho;
    // a tail (M1 replacement effects): only the draw replacements rules.js applies are read; the rest stay unread so the lock
    // keeps those cards out of "verified"
    // "You draw cards from the bottom of your library rather than the top" (River Song): Game#draw takes the bottom card
    if (/^(?:[^—]+ — )?you draw cards from the bottom of your library rather than the top\.?$/.test(lc(at).trim())) { rd.bottom = true; return rd; }
    // T326 (Leader, Super-Genius): "If a creature you control would connive, instead you draw a card, then that creature connives.":
    // effects.js connive draws one for each such permanent its controller has first (connivePre)
    if (CONNIVE_PRE.test(lc(at).trim())) { rd.form = 'by'; rd.by = 'connive'; return rd; }
    if (cryptOf(at)) { rd.form = 'by'; rd.by = 'crypt'; return rd; }
    if (a && !require('../rules').classifyReplacement({ a })) rd.unread = 'draw replacement not modelled (M1): ' + lc(at).slice(0, 80);
    return rd;
  }
  // tails parked with other parts: the draw is read, but it can never happen until they exist
  if (/\bif the \{[^}]+\}(?:\{[^}]+\})* cost was paid\b/.test(bw) && /\brather than pay this spell'?s mana cost\b/.test(lc(def && def.text)) && (def.alternative || []).some(x => /rather than pay/i.test(x.text || '') && require('./cost').alternative(x, def).unread)) { rd.unread = 'alternative cost not modelled (casting): ' + bw.slice(0, 60); return rd; }
  if (/\beach opponent chooses\b/.test(lc(a && a.text)) && /\bfor each player who chose\b/.test(lc(a && a.text)) && !((a.effects || []).some(x => x && x.op === 'branch' && (x.sub || []).includes(e) && /^for each (?:player|opponent) who chose\b/i.test(String((x.condition && x.condition.text) || '')) || x && x.op === 'modal' && x.modes && (x.modes.options || []).some(o => [].concat(o).includes(e)) && /^for each (?:player|opponent) who chose\b/i.test(String(e.text || '').trim())) && (V => V && V.round && !V.unread)(require('./vote').of(a && a.text)))) {   /* (T344: read when the draw sits in a "for each player who chose X" branch and read/vote.js reads the choice round: the branch loops it) */ rd.unread = 'modes chosen by each opponent (modal): ' + lc(a.text).slice(0, 60); return rd; }

  // ── keyword actions ──
  const kwWords = [t, bw].join(' | ');
  // T25: the card's own name as the conniver, read as "this creature" (a name with periods, "M.O.D.O.K. connives", is no
  // subject word)
  const selfName = (x) => { const nm = lc(def && String(def.name || '').split(' // ')[0]); return nm && nm.length >= 3 && /[^a-z0-9 ,'-]/.test(nm) ? String(x).split(nm).join('this creature') : x; };
  const cm = CONNIVE.exec(selfName(t)) || ((!cl || /^connives?$/.test(t)) && CONNIVE.exec(selfName(bw)));   // T25: the data's bare "connives": the ability's words say who
  if (cm || (e.keyword && /^connive$/i.test(e.keyword)) || /^connive\b/.test(t)) {
    rd.form = 'connive';
    const m = cm || CONNIVE.exec(selfName(bw)) || [];
    if (m[1]) rd.may = true;
    rd.conniver = conniverOf(m[2] || '', def) || (e.target && e.target.object && e.target.object.or_self ? 'self' : e.target && e.target.n_targets ? 'target' : null);
    // T315: "… target attacking creature can't be blocked this turn. It connives." (Kamiz, Doctor Doom): "it" is the target the
    // sentence before chose (the ability's target), not the trigger's event object
    if (rd.conniver === 'it' && /\btarget [^.]*\. (?:it|they) connives?\b/i.test(at)) rd.conniver = 'aimed';
    if (!rd.conniver) { rd.unread = 'what connives: ' + (m[0] || t || bw).slice(0, 80); return rd; }
    const nw = m[3];
    rd.n = nw && nw !== 'x' ? { kind: 'fixed', value: numOf(nw) } : (e.n && (e.n.kind === 'fixed' ? e.n : e.n.kind === 'x' ? e.n : nw === 'x' ? e.n : null)) || (nw === 'x' ? null : { kind: 'fixed', value: 1 });
    if (nw === 'x' && !rd.n) { rd.unread = 'connive X: ' + bw.slice(0, 100); return rd; }
    if (rd.conniver === 'targets' && !nw) rd.n = { kind: 'fixed', value: 1 };   // T326 (Change of Plans): e.n is how many targets (effects.js connive); each connives once
    markSiblings(e, effs || (a && a.effects), 'connive');
    return rd;
  }
  if (/^recruit$/.test(t) || (!cl && /(?:^|[.,] )recruit\b/.test(bw) && !/\bdraw\b/.test(bw.replace(/\([^)]*\)/g, '')))) { rd.form = 'recruit'; markSiblings(e, effs || (a && a.effects), 'recruit'); return rd; }
  if (t === 'learn' && e.op === 'draw' && !e.n) { rd.form = 'learn'; return rd; }   // T10: the effect IS the keyword action (cards.js turns the data's learn modal into it)
  if (/\breveal a lesson card\b|\bfrom outside the game\b/.test(t)) { rd.form = 'lesson'; return rd; }
  if (/(?:^|[.,] |^)learn\b/.test(bw) && !cl) {
    // learn: the data's own "discard a card" (a modal option) before this draw makes it "discard a card to draw a card"
    const sib = siblings(e, effs || (a && a.effects));
    if (sib && sib.some(x => x.op === 'discard')) { rd.form = 'draw'; rd.who = 'you'; rd.n = { kind: 'fixed', value: 1 }; rd.ifDiscarded = true; return rd; }
    rd.form = 'learn'; return rd;
  }

  // ── not a draw: chosen cards put into the hand ──
  if (/\bseparates? (?:those cards|them|the revealed cards) into two piles\b/.test(kwWords) || /\bpiles?\b/.test(formula + ' ' + t)) { rd.form = 'piles'; rd.who = 'you';
    // T19: "An opponent separates those cards into two piles. Put one pile into your hand and the other into your graveyard"
    // (Fact or Fiction): effects.js drawPiles asks the separating opponent and you (rd.shape 'fof'); other pile wordings keep
    // the old one-sided split and stay flagged by the reading check
    if (/\ban opponent separates (?:those cards|them|the revealed cards) into two piles\. put one pile into your hand and the other into your graveyard\b/.test(lc(at))) rd.shape = 'fof';
    // T326: "… separate them into two piles. An opponent chooses one of those piles. Put that pile into your hand and the other
    // into your graveyard" (Steam Augury): you separate, an opponent picks the pile for your hand (rd.shape 'opp_picks')
    if (/\bseparate them into two piles\. an opponent chooses one of those piles\. put that pile into your hand and the other into your graveyard\b/.test(lc(at))) rd.shape = 'opp_picks';
    // e2 (Truth or Tale): "… An opponent chooses one of those piles. Put a card from the chosen pile into your hand, then put all other
    // cards revealed this way on the bottom of your library in any order.": one card of that pile (you choose); the rest stay revealed
    // for the tuck after it
    if (/\bseparate them into two piles\. an opponent chooses one of those piles\. put a card from the chosen pile into your hand, then put all other cards revealed this way on the bottom of your library\b/.test(lc(at))) rd.shape = 'opp_picks_one';
    return rd; }
  // T19: a wordless draw after "look at the top card of your library. If it's a <kind> card, you may reveal it and put it into
  // your hand" (Sarinth Steelseeker): that card, put into the hand, not drawn
  if (!t && e.n && e.n.kind === 'fixed' && e.n.value === 1 && /\blook at the top card of your library\. if (?:it'?s an? [a-z ]+? card|it shares a card type with that permanent), you may reveal (?:it|that card) and put it into your hand\b/.test(lc(at))) { rd.form = 'to_hand';   /* (c5c34c: Amareth, the Lustrous's shares-a-type check) */ rd.who = 'you'; rd.zone = 'library'; rd.anaphor = 'it'; rd.afterReveal = true; return rd; }
  // T326 (Believe): a wordless draw after "Look at the top card of your library. You may put it onto the battlefield if it's a <kind>
  // card. If you don't, put it into your hand.": that card (still on top: the look's ctx.revealed), put into the hand, not drawn
  if (!t && e.n && e.n.kind === 'fixed' && e.n.value === 1 && /\blook at the top card of your library\. you may put it onto the battlefield if it'?s an? [a-z ]+? card\. if you don'?t, put it into your hand\b/.test(lc(at))) { rd.form = 'to_hand'; rd.who = 'you'; rd.zone = 'library'; return rd; }
  // T326 (Manifold Insights): "Starting with the next opponent in turn order, each opponent chooses a different nonland card from
  // among them. Put the chosen cards into your hand and the rest on the bottom of your library in a random order." (effects.js
  // drawToHand eachOppPick: one card each, opponents in turn order; the rest to the bottom, shuffled)
  // c5 (Sword-Point Diplomacy): "For each of those cards, put that card into your hand unless any opponent pays 3 life.": card by
  // card, the opponents in turn order may pay (the first who does keeps it out; it stays for "the rest") (effects.js eachUnlessLife)
  { const sm = /^for each of those cards, put that card into your hand unless any opponent pays (\w+) life$/.exec(t);
    const num = require('./clauses').num;
    if (sm && num(sm[1]) != null && e.condition && /^unless any opponent pays \w+ life$/i.test(String(e.condition.text || '').trim())) { rd.form = 'to_hand'; rd.who = 'you'; rd.zone = 'library'; rd.eachUnlessLife = num(sm[1]); rd.condRead = true; return rd; } }
  if (/^starting with the next opponent in turn order, each opponent chooses a different nonland card from among them\. put the chosen cards into your hand and the rest on the bottom of your library in a random order$/.test(t)) {
    rd.form = 'to_hand'; rd.who = 'you'; rd.zone = 'library'; rd.eachOppPick = 'nonland'; return rd; }
  if (e.zone_from === 'library' || e.zone_from === 'exile' || TO_HAND.test(t) || /^(?:the rest|one pile|that pile)$/.test(formula)) {
    rd.form = 'to_hand'; rd.who = 'you'; rd.zone = e.zone_from || 'library';
    // T326 (lock hole, Goblin Guide: "defending player reveals the top card of their library. If it's a land card, that player
    // puts it into their hand"): the card goes to its owner's hand (before: into yours)
    if (/^(?:that player|they) puts? (?:it|that card) into their hand$/.test(t)) rd.toOwner = true;
    if (/^put that many cards from the top of your library into your hand$/.test(t) && e.n && /^that many$/i.test(String(e.n.formula || '').trim())) rd.top = true;   // T69 (Scroll Rack): the top cards, not looked at first
    if (formula === 'the rest') rd.rest = true;                    // "put the rest into your hand": every card left
    if (/^all cards revealed this way$/.test(formula)) rd.rest = true;
    if (/^all creature cards of the chosen type revealed this way$/.test(formula)) { rd.rest = true; rd.ofChosenType = true; }   // T326 (Brass Herald): those of them (effects.js draw to_hand)   // "put all cards revealed this way into your hand" (Treasure Hunt)
    if (/^each of those cards$/.test(formula) && /\bput each of those cards into your hand\b/.test(lc(at))) rd.rest = true;   // T326 (Accumulate Wisdom): every card still looked at
    // T326: "Put an artifact card revealed this way into your hand and the rest into your graveyard" (Glint Raker): one card of
    // that type among those revealed, chosen (effects.js draw to_hand rd.oneOf), none when there is none
    { const ok = /^an? (artifact|creature|land|enchantment|instant|sorcery|planeswalker|nonland) card revealed this way$/.exec(formula); if (ok) rd.oneOf = ok[1]; }
    // T326 day B (Niv-Mizzet Reborn): "For each color pair, choose a card that's exactly those colors from among them. Put the chosen
    // cards into your hand": one card per pair of the five colors (ten pairs) whose colors are exactly that pair (effects.js drawToHand)
    if (formula === 'a card for each color pair' && /^for each colou?r pair, choose a card that'?s exactly those colou?rs from among them\. put the chosen cards into your hand$/.test(t.replace(/\.$/, ''))) rd.colorPairs = true;
    if (/^(?:then |if you don'?t, )?put (?:it|that card) into your hand\b/.test(t)) rd.anaphor = 'it';   // T20: "If you don't, put it into your hand" (Songbirds' Blessing)
    // T120: "An opponent chooses one of them. Put that card into your hand" (Karn, Scion of Urza): an opponent picks, not you
    if (/^an opponent chooses (?:one|two|three) of (?:them|those cards)\. put (?:that card|those cards) into your hand$/.test(t)) rd.chooser = 'opp';
    // T288: "Put a card you own with a silver counter on it from exile into your hand" (Karn, Scion of Urza): any such card
    // you own in exile (not only what this ability exiled)
    { const m = /^put (?:a|one) card you own with an? ([a-z+\/-]+) counter on it from exile into your hand$/.exec(t.replace(/\.$/, '')); if (m && rd.zone === 'exile') rd.exCtr = m[1]; }
    return rd;
  }

  // ── "Until end of turn, if target player would draw a card, instead that player skips that draw and you draw a card"
  // (Plagiarize): a replacement this spell sets up for the rest of the turn (614.1a); Game#draw applies it ──
  if (/^until end of turn, if target (player|opponent) would draw a card, instead that player skips that draw and you draw a card$/.test(t)) { rd.form = 'steal_draws'; rd.who = 'target_' + /target (player|opponent)/.exec(t)[1]; rd.until = 'eot'; return rd; }

  // ── a draw ──
  // a sentence boundary inside the effect's own words ("Roll two d8 and choose one result. Draw cards equal …")
  const own = t.replace(/^(?:then |and )/, '').split(/[.:;|•]\s*|—\s*/).filter(x => /\bdraws?\b/.test(x)).pop() || t;
  let pre = cl ? cl.pre : '', words = cl ? cl.words : '';
  if (!cl && own) { const m = /^(.*?)\b(draws?\b.*)$/.exec(own); if (m) { pre = m[1]; words = m[2]; } else words = own; }
  // the clause's own subject inside e.text when the ability's words had none for it ("target player draws two cards")
  if (cl && !pre.trim() && own) { const m = /^(.*?)\bdraws?\b/.exec(own); if (m && m[1]) pre = m[1]; }
  // cycling's draw (702.29a): the ability is only the keyword and its cost
  const cycling = /^[a-z]*cycling\b/.test(lc(at)) && !cl;
  let w = cycling ? null : whoOf(pre);
  // twin a8 (Anax and Cymede & Kynaios and Tiro: the draw filed with no words, its "each opponent who didn't" as the condition): the subject
  if (!w && !pre.trim() && !e.text && e.condition && /^each (?:player|opponent) who\b/i.test(String(e.condition.text || '').trim())) w = whoOf(String(e.condition.text).trim());
  // T2: "that player puts the cards in their hand on the bottom of their library in any order, then draws that many cards"
  // (Teferi's Puzzle Box): the draw's subject is the sentence's, elided after "then"; the data gives it a target player the
  // words never name (115.1: an ability that never says "target" targets nobody)
  if (!w && !pre.trim() && /^draws\b/.test(words.trim()) && /^target_/.test(dataWho) && !/\btarget\b/.test(lc(at))) {
    const m = /(?:^|[.,—] )(that player|that opponent|each player|each opponent|its controller|its owner) [a-z]+s\b[^.—]*?,? then draws\b/.exec(lc(at));   // (that opponent: Sycorax Commander's villainous choice)
    if (m) w = whoOf(m[1]);
  }
  // T162: "This Aura's controller sacrifices it, then draws two cards" (Soul Ransom): the elided subject after "then" is the
  // sentence's own named controller (an ability another player may activate: not "you")
  if (!w && !pre.trim() && /^draws\b/.test(words.trim())) {
    const m = /(?:^|[.,:] )(this (?:aura|creature|artifact|enchantment|permanent)'s controller) [a-z]+s\b[^.]*?,? then draws\b/.exec(lc(at));
    if (m) w = whoOf(m[1]);
  }
  // T79: "At the beginning of each player's upkeep, that player loses 2 life and draws two cards" (Seizan): an elided subject
  // after "and" / "then" is the sentence's own, whatever player the data gave the split-off draw (it gave each_player: every
  // player drew)
  if (!w && /^draws\b/.test(words.trim()) && (dataWho === 'each_player' || dataWho === 'each_opponent')) {
    const m = pre.trim() ? /^(that player|each player|each opponent|target player|target opponent) (?!draws\b)[a-z]+s\b[^.]*?,? (?:and|then)$/.exec(lc(pre).trim()) : /(?:^|[.,—] )(that player|that opponent|each player|each opponent|target player|target opponent) (?!draws\b)[a-z]+s\b[^.—]*?,? (?:and|then) draws\b/.exec(lc(at));
    if (m) { const w2 = whoOf(m[1]); if (w2) w = w2; }
  }
  // T284: "Draw cards equal to the number of cards in target opponent's hand" (Recurring Insight): an imperative draw with no
  // subject is yours; the data's target player is the amount's (before: that opponent drew)
  if (!w && !pre.trim() && /^draw\b/.test(words.trim()) && /^target_/.test(dataWho || '') && /\btarget (?:player|opponent)\b/.test(words) && !/\btarget (?:player|opponent)\b/.test(lc(at).split(/\bdraw\b/)[0])) w = { who: 'you' };
  // T326 (Hold for Ransom: an Aura's granted '{7}: Hold for Ransom's controller sacrifices it and draws a card'): the elided subject
  // is the Aura's controller, not whoever activates it (effects.js: ctx.granter's controller)
  { const nm = String((def && def.name) || '').toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (nm && /^this (?:aura|equipment)'s controller draws\b/.test(lc(text).trim()) && new RegExp('(?:^|: )' + nm + "'s controller sacrifices it,? (?:and|then) draws\\b").test(lc(at))) w = { who: 'granter_ctl' }; }
  // house playtest 23 Dec (Corpse Augur: "you draw X cards and you lose X life, where X is the number of creature cards in target
  // player's graveyard"): the subject is "you"; the data's target player is named only in the amount, so it is the amount's
  // (read/gy_whose.js, effects.js handCountKey), not the one who draws (before: that player drew)
  if (/^target_/.test(dataWho || '') && /\byou\s*$/.test(lc(pre).trim()) && !/\btarget (?:player|opponent)\b/.test(lc(pre)) && /\b(?:where x is|equal to|for each)\b[^.]*\btarget (?:player|opponent)'s (?:graveyard|hand|library)\b/.test(lc(at))) w = { who: 'you' };
  // house playtest 23 Dec (A20, Tataru Taru: "you draw a card and target opponent may draw a card"; Willie Lumpkin: "… and that
  // player may draw a card"): the data's first draw has its own words, "you draw a card", and its own player, you; it was read
  // with the sentence's other clause (the opponent drew twice, its controller nothing)
  const ownYou = dataWho === 'you' && /^you draw (?:a card|\w+ cards)\.?$/.test(lc(own).trim());
  if (ownYou) w = { who: 'you' };
  if (w === undefined) { rd.unread = 'who draws: ' + (pre + ' ' + words).trim().slice(0, 100); return rd; }
  rd.who = (w && w.who) || (dataWho === 'any' ? 'you' : dataWho);
  for (const k of ['whoDid', 'also', 'count', 'of', 'fewest', 'upToOne', 'other', 'distinct']) if (w && w[k] != null) rd[k] = w[k];
  // T326 (King Solomon's Frogs): "For each permanent exiled this way, its controller draws a card": the controller of EACH
  // object the step before removed, as it was removed (ctx.removedCtls; effects.js drawSeats), not the last one's alone
  if (rd.who === 'controller' && /^for each (?:[a-z]+ )?(?:permanent|creature|artifact|enchantment|land|planeswalker)s? (?:exiled|destroyed|returned|sacrificed) this way, its controller draws (?:a|one) card$/.test(lc(own).trim().replace(/\.$/, ''))) rd.perRemoved = true;
  // the two halves of a "you and <that player> each draw" the data split in two
  if (rd.who === 'you_and' && cl && cl.half === 'you') { rd.who = 'you'; delete rd.also; }
  else if (rd.who === 'you_and' && cl && cl.half === 'other') { rd.who = rd.also === 'target' ? (dataWho === 'target_opponent' ? 'target_opponent' : 'target_player') : rd.also; delete rd.also; }
  rd.may = !!(w && w.may) || /\bmay\s*$/.test(pre.trim()) || /^(?:you |that player |each player |target player |they )?may draw\b/.test(own);
  if (ownYou) rd.may = false;
  if (w && w.chooser) rd.chooser = w.chooser;
  // "Target opponent may have you draw a card" (Bane): that opponent is a target, chosen on announce (chooserPick); the data's
  // condition holding those words is this reading's own (condRead)
  if (w && w.chooserPick) rd.chooserPick = w.chooserPick;
  if (rd.chooser && e.condition && /\bmay have (?:you|them|that player|target \w+) draw\b/.test(lc(e.condition.text))) rd.condRead = true;
  // the amount: the data's n, unless it is missing or only a name
  const addOne = !!(e.n && e.n.kind === 'variable' && formula === 'an additional card' && /\bdraw an additional card\b/.test(lc(at)));   // (T326, Monastery Siege)
  const named = !e.n || (e.n.kind === 'variable' && /^(?:cycling|[a-z]*cycling|draw a card|a card|draw|draws a card)$/.test(formula)) || addOne;
  let amt = cycling ? { n: { kind: 'fixed', value: 1 } } : amountOf(words || own);
  if (!amt && named && formula) amt = amountOf('draw ' + formula.replace(/^draw /, ''));
  // T326 (Monastery Siege): "draw an additional card" in the draw step, filed as a variable amount: one card more, the trigger's draw
  if (!amt && addOne) amt = { n: { kind: 'fixed', value: 1 } };
  if (amt && amt.upTo != null) rd.upTo = amt.upTo;
  if (amt && amt.diff || /^(?:cards )?equal to the difference$|^the difference$/.test(formula)) {
    const ab = bw + ' ' + lc(at);
    let m;
    if ((m = /\bfewer than (\w+) cards in (?:your |their )?hand\b/.exec(ab)) && numOf(m[1]) != null) rd.diff = { vs: 'k', k: numOf(m[1]) };
    else if ((m = /\bif fewer than (\w+) cards were discarded this way\b/.exec(ab)) && numOf(m[1]) != null) rd.diff = { vs: 'discarded', k: numOf(m[1]) };
    else if ((m = /\bif (that player|target opponent|target player) has more cards in hand than you\b/.exec(ab))) rd.diff = m[1] === 'that player' ? { vs: 'that' } : { vs: 'that', tgt: m[1].split(' ')[1] };
    else if (rd.fewest) rd.diff = { vs: 'most' };
    else { rd.unread = 'draw the difference: ' + bw.slice(0, 100); return rd; }
  }
  // "draws cards equal to half the number of cards in their library … Round up" (Peer into the Abyss): the drawer's own library
  if (/^half the number of cards in (?:their|your|that player'?s) library$/.test(formula)) rd.half = 'library';
  // "Each player discards their hand, then draws cards equal to the greatest number of cards a player discarded this way" (Windfall)
  else if (/^the greatest number of cards a player discarded this way$/.test(formula)) rd.fromAmount = 'most';
  // "Target player discards two cards, then draws as many cards as they discarded this way" (Forget): the drawer's own count
  else if (/^as many cards as (?:they|you|that player) discarded(?: this way)?$/.test(formula)) rd.fromAmount = 'last';
  else if (e.n && e.n.kind === 'variable' && /^(?:that many|that many cards)(?: (?:plus|minus) (one|two|three|\d+))?$/.test(formula)) { rd.fromAmount = 'last'; const m = /(plus|minus) (\w+)$/.exec(formula); if (m) rd.plus = (m[1] === 'minus' ? -1 : 1) * numOf(m[2]); }   // P35: "that many cards minus one" (Dark Deal), each player's own count
  else if (amt && amt.fromAmount && named) { rd.fromAmount = 'last'; if (amt.plus) rd.plus = amt.plus; }
  // T36: "Sacrifice X lands. For each land sacrificed this way, draw a card." (Nahiri's Lithoforming): the count of the
  // sacrifice just before (ctx.amount), only when you sacrificed and you draw; any other shape stays unread
  else if (/^for each [a-z ]+? sacrificed this way$/.test(formula)) {
    const sib = (effs && siblings(e, effs)) || [], prev = sib[sib.indexOf(e) - 1];
    if (rd.who === 'you' && prev && prev.op === 'sacrifice_forced' && prev.target && prev.target.who === 'you') rd.fromAmount = 'last';
    else { rd.unread = 'draw amount: ' + formula.slice(0, 100); return rd; }
  }
  // "Each player shuffles the cards from their hand into their library, then draws that many cards" (Molten Psyche): when the
  // data's shuffle before the draw lost its zone, the words name it: the whole hand
  if (rd.fromAmount && effs) {
    const sib = siblings(e, effs) || [], prev = sib[sib.indexOf(e) - 1];
    if (prev && prev.op === 'tuck' && !prev.zone_from && /\b(?:the cards|all the cards) (?:from|in) (?:their|your) hands?\b/.test(lc(prev.text))) {
      prev.zone_from = 'hand'; prev.target = Object.assign({}, prev.target, { object: { zone: 'hand', all: true } });
    }
  }
  if (named && !rd.fromAmount && !rd.diff && !rd.half && rd.upTo == null) {
    if (amt && amt.n) rd.n = amt.n;
    else { rd.unread = 'draw amount: ' + (words || formula || t || bw).slice(0, 100); return rd; }
  }
  // "Choose an opponent. You and that player each draw …" (Intellectual Offering): "that player" is the opponent chosen as
  // it resolves (not a target; the data files it as target_opponent)
  if (/(?:^|\. )choose an opponent\b/.test(bw) && !/\btarget (?:player|opponent)\b/.test(bw) && (rd.who === 'that' || rd.who === 'target_opponent' || (rd.who === 'you_and' && rd.also === 'that'))) { if (rd.who !== 'you_and') rd.who = 'that'; rd.thatIs = 'chosen'; }
  // T326 day D (Fervent Mastery: "an opponent discards any number of cards, then draws that many cards"): the opponent chosen as
  // it resolves for the discard (read/discard.js who 'chosen_opp'; effects.js thatSeat -> chooseOppNow), not a target
  if (rd.who === 'target_opponent' && rd.fromAmount === 'last' && /\ban opponent discards [^.]*?, then draws that many cards\b/.test(bw) && !/\btarget\b/.test(bw)) { rd.who = 'that'; rd.thatIs = 'chosen'; }
  // "Whenever a player casts their first multicolored spell each turn, each other player draws a card" (Zenith Chronicler):
  // other than the player the event is about; "each other player" of your own action (Words of Wisdom) is other than you
  if (rd.who === 'each_other' && (/\bplayer other than that player\b/.test(bw) || (where === 'triggered' && /^(?:whenever|when) (?:a|another) player\b/.test(lc(a && a.text))))) rd.otherThan = 'that';
  // T34: "draw X cards" whose X a sentence before defines ("… deals X damage to any target, where X is that creature's power. If
  // the sacrificed creature was a Hamster, draw X cards.", Minsc & Boo): the data's bare formula "X" is that amount
  if (!rd.n && e.n && e.n.kind === 'variable' && formula.trim() === 'x') { const wx = lc(at).match(/\bwhere x is ([^.]+)/g); if (wx && wx.length === 1) rd.n = { kind: 'variable', formula: wx[0].replace(/^where x is /, '').trim() }; }
  // "You may draw a card. If you do, discard a card." (Smuggler's Copter): the data hangs the rest under the draw
  if ((e.sub || []).length && /^if you do\b/.test(lc(e.sub[0] && e.sub[0].text))) rd.subIfDrew = true;
  // "Its controller may draw up to two cards at the beginning of the next turn's upkeep" (Arcane Denial): a delayed draw, when
  // the data kept the timing in the words only (runList's delayed path reads rd.delay)
  // (c5c34c, Horn of Plenty: "they may pay {1}. If the player does, they draw a card at the beginning of the next end step": paid now, drawn then)
  { const dm = (!e.condition || /^(?:that player|they) may pay (?:\{[^}]+\})+\. if the player does$/i.test(String(e.condition.text || '').trim())) && /\bat the beginning of (the|your) next (turn'?s upkeep|upkeep|end step)\.?$/.exec(t); if (dm) rd.delay = { whose: dm[1], when: dm[2] }; }
  // "Choose an opponent. If that player has more cards in hand than you, draw … the difference" (Sandstone Oracle): the chosen one
  if (rd.diff && rd.diff.vs === 'that' && !rd.diff.tgt && /(?:^|\. )choose an opponent\b/.test(bw)) rd.diff.chosen = true;
  // "Each player may draw up to two cards. For each card less than two a player draws this way, that player gains 2 life"
  // (Truce): the life is counted from each player's own draw, so the draw does it (rd.shortfall; the data's gain_life is rdBy)
  if (rd.upTo != null && effs) {
    const sib = siblings(e, effs) || [], nx = sib[sib.indexOf(e) + 1];
    const m = nx && nx.op === 'gain_life' && /\bfor each card less than (\w+) (?:a player|they|you) draws? this way\b/.exec(lc(nx.text) + ' ' + lc(nx.n && nx.n.formula));
    const lm = m && /\bgains? (\w+) life\b|\b(\w+) life for each\b/.exec(lc(nx.text) + ' ' + lc(nx.n && nx.n.formula));
    if (m && lm && numOf(m[1]) != null && numOf(lm[1] || lm[2]) != null) { rd.shortfall = { k: numOf(m[1]), life: numOf(lm[1] || lm[2]) }; nx.rdBy = 'draw'; rd.covers = (rd.covers || []).concat(nx); }
  }
  // T16: "Each player may discard their hand and draw seven cards" (Ruin Grinder, Snort): the draw is part of the same choice,
  // so only each player who discarded draws (whoDid 'discarded': the discard before it is watched)
  if (!rd.whoDid && (rd.who === 'each_player' || rd.who === 'each_opponent') && effs && /^(?:and )?draws? /.test(lc(e.text).trim())) {
    const sib = siblings(e, effs) || [], pv = sib[sib.indexOf(e) - 1];
    if (pv && pv.op === 'discard' && /^each (?:player|opponent) may discard their hands?$/.test(lc(pv.text).trim().replace(/\.$/, ''))) rd.whoDid = 'discarded cards';
  }
  // The condition the data filed for "each player who …" or "if … more / fewer cards … the difference" is this reading's own
  // (whoDid, diff): the handler applies it (condRead), and a branch holding only this draw under it is passed through (rdCond)
  if (rd.whoDid || rd.diff) {
    if (e.condition) rd.condRead = true;
    const par = parentOf(e, effs || (a && a.effects));
    if (par && par.op === 'branch' && par.condition && (par.sub || []).filter(x => x && x.op === 'draw').length === 1 && /\b(?:more|fewer) (?:cards|than)\b/.test(lc(par.condition.text))) par.rdCond = true;
  }
  // the filter of "each player who controls <…>" (Depopulate, Shatter the Sky, Bonder's Ornament)
  if (rd.whoDid && /^controls? /.test(rd.whoDid)) {
    const q = rd.whoDid.replace(/^controls? (?:a|an) /, '');
    let m;
    if ((m = /^permanent named (.+)$/.exec(q))) { const nm = /named (.+?)(?: draws?\b|$)/i.exec(norm(e.text) || at); rd.controls = { named: nm ? nm[1] : m[1] }; }
    else if ((m = /^creature with power (\d+) or greater$/.exec(q))) rd.controls = { types: ['creature'], power_cmp: { op: '>=', n: +m[1] } };
    else if ((m = /^(multicolored|monocolored|colorless|legendary|white|blue|black|red|green) (creature|permanent|artifact|enchantment)$/.exec(q))) rd.controls = { types: m[2] === 'permanent' ? null : [m[2]], text: m[1] };
    else { rd.unread = 'each player who controls: ' + q.slice(0, 80); return rd; }
    rd.whoDid = 'controls';
  } else if (rd.whoDid) {
    const d = rd.whoDid.replace(/\s+(?:then\s+)?$/, '');
    rd.whoDid = /^discarded (?:a card|cards)(?: this way)?$/.test(d) ? 'discarded' : /^sacrificed (?:a creature|a permanent)(?: this way)?$/.test(d) ? 'sacrificed' : /^(?:does|did)$/.test(d) ? 'did' : /^didn'?t$/.test(d) ? 'didnt' : null;
    if (!rd.whoDid) { rd.unread = 'each player who: ' + d.slice(0, 80); return rd; }
    // what "who did" is measured by: the discard / sacrifice before it is watched (runList snapshots every seat as it starts,
    // the draw compares: rdWatch); "each player may shuffle their hand [and graveyard] into their library … who does" and
    // "each player may put a land card from their hand onto the battlefield, then each opponent who didn't" have no op that
    // asks each player, so the draw asks them (rd.wheel, rd.landDrop) and the data's own op is the draw's (rdBy)
    const list = effs ? siblings(e, effs) || [] : [], at = list.indexOf(e), par = parentOf(e, effs || (a && a.effects));
    const before = at > 0 ? list.slice(0, at).reverse() : [];
    if (rd.whoDid === 'discarded' || rd.whoDid === 'sacrificed') {
      const op = rd.whoDid === 'discarded' ? 'discard' : 'sacrifice_forced';
      const ws = []; for (const x of before) { if (x && x.op === op) ws.unshift(x); else if (ws.length) break; }
      if (!ws.length) { rd.unread = 'each player who ' + rd.whoDid + ': nothing before it does that'; return rd; }
      for (const x of ws) x.rdWatch = rd.whoDid;
      rd.watch = rd.whoDid;
    } else if (rd.whoDid === 'did' || rd.whoDid === 'didnt') {
      const prev = before[0], pc = par && par.op === 'branch' && par.condition ? lc(par.condition.text) : '';
      const wm = /\beach player may shuffle their hand( and graveyard)? into their library\b/;
      if (prev && prev.op === 'tuck' && wm.test(lc(prev.text))) { rd.wheel = { gy: !!wm.exec(lc(prev.text))[1] }; prev.rdBy = 'draw'; rd.covers = [prev]; }
      else if (wm.test(pc)) { rd.wheel = { gy: !!wm.exec(pc)[1] }; par.rdCond = true; }
      else if (prev && prev.op === 'play_from_zone' && /\beach player may put a land card from their hand onto the battlefield\b/.test(lc(prev.text))) { rd.landDrop = true; prev.rdBy = 'draw'; rd.covers = [prev]; }
      else { rd.unread = 'each player who ' + rd.whoDid + ': what they did'; return rd; }
    }
  }
  // T5: a curse's rider "Each opponent attacking that player does the same." (Curse of Verbosity): the attacking opponent draws
  // as you did (effects.js runList: rd.sameForAttackers); the sentence is its own condition
  if (e.condition && /^each opponent attacking that player does the same\.?$/i.test(String(e.condition.text || '').trim())) { rd.sameForAttackers = true; rd.condRead = true; }
  return rd;
}

// Is the second effect later in the same list as the first (not inside a branch the first is not in)?
function sameList(a1, b1, effs) { const sib = siblings(a1, effs); return !!sib && sib.indexOf(b1) > sib.indexOf(a1); }
// The effects of the list an effect sits in (the same ability, modal option or sub).
function parentOf(e, effs) {
  const find = (list, par) => { for (const x of [].concat(list || [])) { if (!x || typeof x !== 'object') continue; if (x === e) return par; for (const k of ['sub', 'then', 'else']) { const r = find(x[k], x); if (r) return r; } } return null; };
  return find(effs, null);
}
function siblings(e, effs) {
  const find = list => { list = [].concat(list || []); if (list.includes(e)) return list; for (const x of list) { if (!x || typeof x !== 'object') continue; for (const k of ['sub', 'then', 'else']) { const r = find(x[k]); if (r) return r; } if (x.modes && x.modes.options) for (const o of x.modes.options) { const r = find(o); if (r) return r; } } return null; };
  return find(effs);
}
// The data's own spelled-out discard / counter / token of a connive or recruit: done by the draw's keyword action. They are
// marked `rdBy` (runList skips them) and listed in rd.covers (the handler credits them to coverage); a recruit's token is
// rd.recruitToken, a connive's target filter when the data hung it on its counter is rd.tgt.
function markSiblings(e, effs, kw) {
  const rd = e.rd, sib = siblings(e, effs) || [];
  const at = sib.indexOf(e);
  rd.covers = [];
  const mark = x => { x.rdBy = kw; rd.covers.push(x); for (const y of [].concat(x.sub || [])) if (y && typeof y === 'object') { y.rdBy = kw; rd.covers.push(y); } };
  for (const x of [].concat(e.sub || [])) if (x && /^(?:discard|put_counter|create_token|branch)$/.test(x.op)) { mark(x); if (x.op === 'create_token') rd.recruitToken = x; }
  for (let i = at + 1; i < sib.length; i++) {
    const x = sib[i];
    if (!x || typeof x !== 'object') break;
    if (x.op === 'discard') { mark(x); continue; }
    if (kw === 'connive' && (x.op === 'put_counter' || (x.op === 'branch' && (x.sub || []).every(y => y && y.op === 'put_counter')))) {
      mark(x);
      const pc = x.op === 'put_counter' ? x : x.sub[0];
      if (!(e.target && e.target.object && (e.target.object.types || e.target.object.sub)) && pc && pc.target && pc.target.object && pc.target.n_targets) rd.tgt = pc.target.object;
      continue;
    }
    if (kw === 'recruit' && x.op === 'create_token') { mark(x); rd.recruitToken = x; continue; }
    // "If you discarded a nonland card, create a 1/1 …" filed as a branch holding the token (Celebrate the Mountain-king)
    if (kw === 'recruit' && x.op === 'branch' && (x.sub || []).length === 1 && x.sub[0] && x.sub[0].op === 'create_token') { mark(x); rd.recruitToken = x.sub[0]; continue; }
    break;
  }
}


// "that attacking player [may discard a card. If the player does, they draw a card]" (Curse of Chaos): the player whose
// creatures attack, not the enchanted player (effects.js thatSeat, rd.thatIs 'attacker')
function markAttacker(def) {
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities', 'cmdAbilities']) for (const r of def[k] || []) {
    const a = r && (r.a || r);
    if (!a || !/\bthat attacking player\b/i.test(String(a.text || ''))) continue;
    const walk = es => { for (const e of [].concat(es || [])) { if (!e || typeof e !== 'object') continue; if (e.op === 'draw' && e.rd && ['that_player', 'that'].includes(e.rd.who)) e.rd.thatIs = 'attacker'; walk(e.sub); walk(e.then); walk(e.else); } };
    walk(a.effects);
  }
}
const parse0 = parse;
// c5c34c (Breathstealer's Crypt): each player's draw, revealed; a creature card is discarded unless its drawer pays N life (Game#draw cryptOf)
const CRYPT = /^if a player would draw a card, instead they draw a card and reveal it\. if it'?s a creature card, that player discards it unless they pay (\d+) life\.?$/;
const cryptOf = at => { const m = CRYPT.exec(String(at || '').toLowerCase().trim()); return m ? { life: +m[1] } : null; };
const CONNIVE_PRE = /^if a creature you control would connive, instead you draw a card, then that creature connives\.?$/;
/** T326: how many "If a creature you control would connive, instead you draw a card, then …" a permanent has (0 or 1). */
function connivePre(def) {
  if (!def) return 0;
  if (def._connivePre === undefined) { let n = 0; for (const r of def.replacements || []) if (r && r.a && CONNIVE_PRE.test(lc(r.a.text).trim())) n++; try { Object.defineProperty(def, '_connivePre', { value: n, enumerable: false }); } catch (_) { return n; } }
  return def._connivePre;
}
module.exports = { parse: def => { const r = parse0(def); markAttacker(def); return r; }, read, clauses, body, whoOf, connivePre, cryptOf };
