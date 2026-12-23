#!/usr/bin/env node
'use strict';
// The reading check (docs/30-playtest-vs-ai.md, "Reading check"): is a card's data a faithful reading of its printed text?
//
// The card data (card_semantics.ir_json, docs/engine2-ir-spec.md) was written by a model from each card's Oracle text
// and validated for shape, identity, keywords and vocabulary (engine2/validator.js). Nothing compared its details with
// the text. This does, deterministically, for every Commander-legal card, effect by effect, where an effect carries
// its own words (`text`) or is the only effect of its ability:
//
//   WRONG (the data contradicts the text; the card cannot count as verified until it is corrected):
//     modes_count        the number of bullets is not the number of modes in the data
//     modes_choose       "choose two" / "choose one or both" against modes.choose
//     targets_count      "two target …", "up to two target …" against target.n_targets / target.up_to
//     target_lost        the words say "target …" and the data targets nothing (or applies to all)
//     who                "each opponent draws" / "target player discards" … against target.who
//     controller         "target creature you control" / "… an opponent controls" against the filter's controller
//     amount             "draw two cards", "deals 3 damage", "gain 4 life", "create two …" against n
//     pump               "gets +2/+2" against pump.p / pump.t
//     duration           "until end of turn" / "until your next turn" against duration
//     unread_sentence    a sentence of the card that no ability, effect, cost or restriction in the data quotes
//     keyword_unprinted  an evergreen keyword in the face's keyword list that no line prints (only named in a sentence)
//   (added by the P42 audit, scripts/playtest-reading-check-test.js; each is a kind of misreading a hand audit found)
//     effect_type        an op whose verb the words never say ("put two of them into your hand" as draw; destroy for
//                        "put ... into its owner's graveyard"; an ability's own cost reduction filed as its effect)
//     trigger_event      "plays a land" as landfall, "connives" as draw, a static ability ("untap ... during each other
//                        player's untap step", "as this enters") filed as a trigger
//     target_invented    the data targets a player the words never target ("that player", "they", "an opponent")
//     trigger_half       "whenever ~ attacks or blocks / enters or attacks ..." filed as one trigger
//     effect_lost        "becomes a ... creature" / "in addition to its other types" with no type change in the data
//   (added by DET, 11 Dec audit: Norn's Decree, Severance Priest)
//     who_other          the clause doing the effect names another player ("that opponent", "that player", "its controller",
//                        "the exiled card's owner", "defending player", "each opponent") and target.who is controller / you
//                        (or owner, for another card's owner): the engine gives it to the ability's controller
//   (added by DET2, 11 Dec audit: Sentinel of the Eternal Watch, Graveyard Shovel)
//     reflexive_lost     "… When you do, … target …" with no reflexive branch in the data (Ancient Bronze Dragon)
//     trigger_unread     an attack trigger read/trigger_attack.js leaves unread (it never triggers in play)
//     who_chooses        "target creature that player controls" (one player's objects; the filter can only say every
//                        opponent's) or "target player exiles a card from their graveyard" (that player chooses; no field)
//   (added by T37, 12 Dec: Court of Locthwain, Caves of Chaos Adventurer)
//     free_conditional   a play_from_zone permission read as free whose own words do not say so, the ability's "without paying"
//                        sentence being conditional ("If you're the monarch, …"): played for nothing when the condition is false
//   (added by DET4, 11 Dec D4c audit: Raffine, Scheming Seer)
//     attack_as_tapped   a filter whose words say attacking / blocking held as tapped: true with no attacking field (a
//                        vigilance attacker is left out, any tapped creature passes)
//
//   NO FIELD (the text says something the data has no place for, so the engine can only get it from the words; these
//   are counted, not held against the card: they are the work list for the part readers, engine2/sim/read/):
//     optional           "you may …" that engine2/sim/read/optional.js does not read (P37)
//     modes_up_to        "choose up to one —"
//     filter_text        a target filter with a free-text qualifier ("nonland", "with flying", …)
//     target_in_amount   "for each card in target opponent's hand", "equal to target creature's power": a target
//                        inside a quantity or a comparison
//     two_objects        one effect naming two objects ("target creature you control fights another target creature",
//                        "each creature you control deals 1 damage to that creature"): one filter cannot hold both
//     target_aside       a target the effect does not act on ("choose target ...", "target opponent may have you ...",
//                        "you and target opponent each ...")
//     modes_instead      "if this spell was kicked, choose any number instead"
//
//   node scripts/playtest-reading-check.js [--write] [--sample N] [--code <code>] [--card "Name"] [--top N]
//     --write    write engine2/fixtures/reading-flags.json (the WRONG flags by card; scripts/playtest-card-lock.js
//                reads it: a flagged card is never "verified")
//     --sample   print N example cards per code (default 4); --code limits the examples to one code
//     --card     print everything found on one card
//     --top      only the N most played cards (edhrec_rank)
// Read-only on the database.

const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'engine2', 'fixtures', 'reading-flags.json');
const OPTIONAL = require(path.join(ROOT, 'engine2', 'sim', 'read', 'optional'));
const RB = require(path.join(ROOT, 'engine2', 'sim', 'read', 'branch'));   // D7: isReflexive

const args = process.argv.slice(2);
const has = n => args.includes('--' + n);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };

const WORD_N = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, twenty: 20 };
const NUM = '(a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|twenty|\\d+|x)';
const num = w => { const s = String(w).toLowerCase(); return s === 'x' ? 'X' : (WORD_N[s] != null ? WORD_N[s] : (/^\d+$/.test(s) ? +s : null)); };
const norm = s => String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9+\-/{}' ]+/g, ' ').replace(/\s+/g, ' ').trim();
const parse = v => { if (v == null) return null; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch (_) { return null; } };

/** A text's sentences, verbatim: split at line breaks and sentence ends, not inside quotes or reminder text. */
function sentencesOf(text) {
  const out = [];
  for (const line of String(text || '').split(/\n+/)) {
    let cur = '', depth = 0, quote = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]; cur += ch;
      if (ch === '(') depth++; else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === '"' || ch === '“' || ch === '”') quote = !quote;
      else if (/[.!?]/.test(ch) && !depth && !quote && (i === line.length - 1 || line[i + 1] === ' ')) { out.push(cur.trim()); cur = ''; }
    }
    if (cur.trim()) out.push(cur.trim());
  }
  return out.map(s => s.replace(/\([^)]*\)/g, '').trim()).filter(Boolean);
}

const CONTAINERS = new Set(['modal', 'branch', 'repeat_for_each']);
/** Every effect under a list, with its depth. */
function deep(effs, out = [], d = 0) {
  for (const e of effs || []) {
    if (!e || typeof e !== 'object') continue;
    out.push(e);
    for (const k of ['sub', 'then', 'else']) if (Array.isArray(e[k])) deep(e[k], out, d + 1);
    if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) deep(Array.isArray(o) ? o : [o], out, d + 1);
  }
  return out;
}
/** A quoted ability inside the words ("… has '{T}: Draw a card'") is another ability's text: taken out before reading. */
const unquote = t => String(t || '').replace(/"[^"]*"/g, ' ').replace(/“[^”]*”/g, ' ');
/** The effects an effect's words also describe: a grant_ability's (or any effect's) nested sub / then / else effects. */
const tree = e => [e, ...deep([].concat(e.sub || [], e.then || [], e.else || []))];
const targets = x => { const tg = x && x.target, f = tg && tg.object; return !!(tg && (/^target_/.test(tg.who || '') || (f && !f.all) || tg.n_targets)); };
/** "target" inside an amount or a comparison ("for each card in target opponent's hand", "equal to target creature's power"):
 *  the data keeps such a player or object in the quantity (n.of) or the filter, with no place to say it is a target. */
const AMOUNT_TARGET = /\b(?:if|for each|equal to|the number of|cards? in|power of|toughness of|greater than|less than|more than|the difference|damage dealt to)\b[^.;:]*?\btarget\b/g;
/** A target the effect does not act on: chosen first and referred to later ("Choose target creature you control. Each
 *  other creature ... becomes a copy of it"), a player who decides or pays ("target opponent may have you draw", "unless
 *  target opponent sacrifices", "of target opponent's choice"), or a second player beside you ("you and target opponent
 *  each draw"). The data holds the effect's own object or player, with no place for this one. */
const CHOSEN_TARGET = /\bchoose (?:two |any )?target\b|\btarget (?:opponent|player)(?:'s)? (?:may|chooses)\b|\bchooses target\b|\bof target (?:opponent|player)'s choice\b|\bunless target\b|\btarget spell's controller\b|\byou and target (?:opponent|player)\b/;
/** Words naming two different objects (a source and a victim, a thing and its host): one effect's one filter cannot hold both. */
const CTRL = '(?:you control|you don\'t control|an opponent controls|your opponents control|opponents control)';
const twoObjects = tl => (tl.match(/\b(?:target|each|all)\b/g) || []).length >= 2
  || new RegExp(CTRL + ' (?:with [^.]*?)?(?:deals?|fights?|each deal)\\b').test(tl) || /\babilities of\b|\bthat targets\b/.test(tl);

/** Keyword abilities a card has only when a line prints them (the data's keyword list also names keyword actions,
 *  "Treasure", "Mill", "Scry", which no line need print). */
const EVERGREEN = new Set(['flying', 'first strike', 'double strike', 'deathtouch', 'haste', 'hexproof', 'indestructible', 'lifelink', 'menace', 'reach', 'trample', 'vigilance', 'defender', 'flash', 'shroud', 'fear', 'intimidate', 'prowess', 'horsemanship', 'skulk', 'shadow', 'changeling', 'infect', 'wither', 'flanking', 'banding']);
// rf1 (11 Dec): in a triggered ability, "that player" / "that opponent" / "they" / "them" / "defending player" / "enchanted
// player" is the player the event names (or the enchanted player), not a target (115.1: only "target" makes one). The engine
// never targets it (effects.js playerTargeted needs "target player / opponent" in the effect's words; the op's reader takes the
// event's player, thatOppOf): a target_* who on such an effect is not an invented target. Read only after the trigger's head
// ("Whenever an opponent draws a card, they ..."); "each opponent / each player" and a chosen player ("choose an opponent")
// stay flagged. Proven: scripts/sim-part-event_player-test.js (three seats, the event's player only, through hexproof).
const EVENT_PLAYER = /\b(?:that player|that opponent|(?:the )?defending player|enchanted player|they|them)\b/;
// e2 (19 Dec), target_invented: "For each player, choose friend or foe. Each friend …. Each foe …." (Battlebond): the data files
// each friend's / foe's steps as targeting a player; engine2/sim/cards.js rewrites them as yours and each opponent's (the AI's
// choice: itself the friend, each opponent a foe). Proven: scripts/sim-part-e2-test.js (Khorvath's Fury, three seats).
function friendFoe(a) { return /^for each player, choose friend or foe\. each friend [^.]+\. (?:each foe [^.]+|[^.]+ deals damage to each foe [^.]+)\.?$/i.test(String((a && a.text) || '').trim()); }
function eventPlayer(a, e) {
  if (!a || a.kind !== 'triggered' || !a.trigger) return false;
  // trip3 (Flameblade Angel): "deal 1 damage to that source's controller": the controller of the event's source (read/damage.js
  // player 'src_ctl'), no target. Proven: scripts/sim-part-trip3-test.js.
  if (e && e.op === 'damage' && /\bto that source's controller\b/.test(String(e.text || '').toLowerCase()) && (() => { try { const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'damage')).read(JSON.parse(JSON.stringify(e)), a, {}); return !!rd && !rd.unread && rd.player === 'src_ctl'; } catch (_) { return false; } })()) return true;
  // e3 (Gloom Sower): "Whenever this creature becomes blocked by a creature, that creature's controller loses 2 life and you gain 2
  // life": the blocker's controller (effects.js drain who 'controller' of the event's creature), no target. Proven: scripts/sim-part-trip3-test.js.
  if (e && e.op === 'drain' && /^whenever this creature becomes blocked by a creature, that creature's controller loses \d+ life and you gain \d+ life\.?$/.test(String(a.text || '').toLowerCase().trim()) && a.trigger.event === 'becomes_blocked') return true;
  // e3e415 (Shapeshifter's Marrow): "At the beginning of each opponent's upkeep, that player reveals the top card of their library. If
  // it's a creature card, the player puts the card into their graveyard …": "the player" is the same upkeep's player (effects.js: the
  // revealed card's owner mills it), no target. Proven: scripts/sim-part-trip3-test.js (Shapeshifter's Marrow).
  if (e && e.op === 'mill' && a.trigger.event === 'upkeep' && /^the player puts the card into their graveyard$/.test(String(e.text || '').toLowerCase().trim()) && /^at the beginning of each opponent's upkeep, that player reveals the top card of their library\. if it's a creature card, the player puts the card into their graveyard\b/.test(String(a.text || '').toLowerCase().trim())) return true;
  const bodyOf = t => unquote(String(t || '')).toLowerCase().replace(/^[^—]*—\s*(?=when|whenever|at\b)/, '').replace(/^(?:when|whenever|at)\b[^,]*,\s*/, '');
  const body = bodyOf((e && e.text) || a.text), all = bodyOf(a.text);   // the effect's clause; the whole ability after its head
  // T202: an effect's OWN words "… to defending player" (Iron Mastiff's d20 rows: "10—19 | … to defending player", "20 | … to
  // each opponent") is the attacked player whatever another row of the ability says: the "each opponent" is that other row's.
  // Only an attack trigger, the effect's own text, no "each"/"choose" in that text. Proven: scripts/sim-part-t202-test.js.
  if (e && e.text && /\bdefending player\b/.test(body) && !/\beach (?:opponent|player)\b|\bchooses? (?:an? )?(?:opponent|player)\b/.test(body) && /^whenever\b[^,]*\battacks\b/i.test(unquote(String(a.text || '')).replace(/^[^—]*—\s*(?=whenever)/i, ''))) return true;
  // T237: "their library / hand / graveyard" when the head names one player the event is about ("deals combat damage to a
  // player", Kotis, Dream-Thief's Bandana): read/reveal.js evtPlayerHead and read/exile.js 'that' take the event's player.
  // Proven: scripts/sim-part-t237-test.js (three seats, the damaged player's library only).
  const head = /^(?:when|whenever)\b([^,]*),/.exec(unquote(String(a.text || '')).toLowerCase().replace(/^[^—]*—\s*(?=when|whenever)/, ''));
  // e2 (Robber of the Rich): "Whenever this creature attacks, if defending player has …, exile the top card of their library":
  // the intervening "if" names the attacked player, so "their" is that player (read/exile.js; effects.js the attack's defender).
  // Proven: scripts/sim-part-e2-test.js (three seats, the attacked player's library only).
  if (e && e.text && /\btheir (?:library|hand|graveyard)\b/.test(body) && /^whenever\b[^,]*\battacks, if defending player\b/i.test(unquote(String(a.text || '')).replace(/^[^—]*—\s*(?=whenever)/i, '')) && !/\beach (?:opponent|player)\b|\bchooses? (?:an? )?(?:opponent|player)\b/.test(all)) return true;
  const theirOf = /\btheir (?:library|hand|graveyard)\b/.test(body) && !!head && /\b(?:to a player|to an opponent|an opponent|a player)\b/.test(head[1]) && !/\b(?:each|one or more|target)\b/.test(head[1]);
  return (EVENT_PLAYER.test(body) || theirOf) && !/\beach (?:opponent|player)\b|\bchooses? (?:an? )?(?:opponent|player)\b|\bof your choice\b/.test(body + ' ' + all);
}
// T200 (13 Dec), target_invented: an effect inside a granted triggered ability (an emblem or a grant_ability whose granted
// kind is triggered: "You get an emblem with \"Whenever an opponent is dealt combat damage ..., they lose life ...\"") that
// its reader reads as the granted trigger's event player (rd.who 'that'). The granted trigger's own words say who, as
// eventPlayer does for a printed trigger. Lolth, Spider Queen (the emblem is played by scripts/sim-part-t191-test.js).
const RLL = require(path.join(ROOT, 'engine2', 'sim', 'read', 'lose_life'));
function grantedLoseLife(e, a) {   // (train: renamed from T200's grantedEventPlayer: T170/T202 define one too)
  if (!e || e.op !== 'lose_life') return false;
  const g = deep((a && a.effects) || []).find(x => x && x.op === 'grant_ability' && x.granted && x.granted.kind === 'triggered' && deep([].concat(x.sub || [])).includes(e));
  if (!g || !eventPlayer({ kind: 'triggered', trigger: g.granted, text: g.text }, null)) return false;
  try { const rd = RLL.read(JSON.parse(JSON.stringify(e)), { kind: 'triggered', text: g.text }, {}); return !!rd && !rd.unread && rd.who === 'that'; } catch (_) { return false; }
}
// t14 (11 Dec), target_invented:
//  - "that player" said once, then "it" / "their" ("look at the top card of that player's library, then exile it face down"):
//    the later effect of the same triggered ability, with no "target" in the ability, is the same player: the engine never
//    targets it (playerTargeted: wordsSayNoTarget) and the op takes the event's player. Only when an EARLIER effect's own
//    words name the event's player (eventPlayer's words) and the effect names no other player. Proven:
//    scripts/fixtures/parts/who-t14.json (Thief of Sanity, Rev, Tithe Extractor, Edward Kenway: three seats, the damaged
//    player has hexproof and loses the cards, the other opponent nothing).
//  - "an opponent gains control of it / this artifact": read/gain_control.js form 'give' to 'chosen_opp': the controller
//    chooses an opponent as it resolves (effects.js OPS.gain_control, chooseNamedOpp; the person is asked), never a target.
//    Proven: scripts/fixtures/parts/who-t14.json (Akroan Horse, Wishclaw Talisman; person and AI seats).
function eventFollow(a, e, all) {
  if (!a || a.kind !== 'triggered' || !a.trigger || /\btarget/i.test(String(a.text || ''))) return false;
  const i = all.indexOf(e);
  if (i <= 0) return false;
  let own = String(e.text || '').toLowerCase();
  // T202: "that player reveals their hand and you choose a nonland card from it. Exile that card." (Biting-Palm Ninja): "you
  // choose … from it" right after the event player's own reveal of their hand picks from THAT hand (read/exile.js form 'hand'),
  // the chooser is no other player. Only when the effect just before is that reveal. Proven: scripts/sim-part-t202-test.js.
  const prevE = all[i - 1];
  if (prevE && prevE.op === 'reveal' && /^(?:when you do, )?that player reveals their hand\b/.test(String(prevE.text || '').toLowerCase()) && eventPlayer(a, prevE)) own = own.replace(/^(?:and )?you choose an? [a-z -]*?card from it\b/, '');
  if (!own || /\b(?:you|your|each|opponents?|players?|controller|owner)\b/.test(own.replace(/\byou may\b/g, ''))) return false;
  return all.slice(0, i).some(x => x && x.text && eventPlayer(a, x));
}
const RGC = require(path.join(ROOT, 'engine2', 'sim', 'read', 'gain_control'));
function giveChosen(e, a) {
  if (!e || e.op !== 'gain_control' || !e.text || /\btarget\b/i.test(e.text)) return false;
  try { const b = JSON.parse(JSON.stringify(a)), x = (b.effects || []).find(y => y.op === 'gain_control' && y.text === e.text);
    const rd = RGC.read(x, b, {}); return !!rd && !rd.unread && rd.form === 'give' && rd.to === 'chosen_opp'; } catch (_) { return false; }
}
// rf1 (11 Dec), effect_type: two wordings the engine reads from the words, whatever the op says.
//  - "Put one of them into your hand" filed as draw: read/draw.js reads it as cards moved, not drawn (form to_hand / piles:
//    effects.js drawToHand / drawPiles move them, no draw event, 121.1 / 121.6): not a draw in play. Only "into your hand"
//    (the reader's who 'you'): "that player puts it into their hand" (Goblin Guide) stays flagged.
//  - "This ability costs {N} less to activate ..." filed as the ability's own cost_reduction effect: read/activated.js cutOf
//    reads it as the ability's cost (Game#abilityCost, 602.2b / 601.2f), and OPS.cost_reduction does nothing on resolution.
//    Only the cut cutOf reads ({N} less, for each / if / during your turn): "{4}{B} less", "{X} less" stay flagged.
// Proven in play: scripts/sim-part-draw-test.js (to_hand rows: no draw event) and scripts/sim-part-activated-test.js (channel cuts).
const RA = require(path.join(ROOT, 'engine2', 'sim', 'read', 'activated'));
// T37 (12 Dec), free_conditional: a play_from_zone permission the reader reads as free (rd.free) while its own words do not say
// "without paying" and every "without paying" sentence of the ability is a conditional "If <condition>, …" other than "If you do" /
// "If you cast a spell this way" (Court of Locthwain: "If you're the monarch, … you may cast a spell from among cards exiled with
// this enchantment without paying its mana cost"; Caves of Chaos Adventurer: "If you've completed a dungeon, …"): the free part is
// the condition's, so the plain permission would be played for nothing (a silent fault: no gap).
function freeFromCondition(e, a, face, oracle) {
  try {
    if (/without paying/i.test(String(e.text || ''))) return false;
    const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'play_from_zone')).read(JSON.parse(JSON.stringify(e)), a && JSON.parse(JSON.stringify(a)), { name: face && face.face_name, text: oracle || '' });
    if (!rd || rd.unread || !rd.free) return false;
    const sents = String((a && a.text) || '').split(/(?<=\.)\s+/).filter(x => /without paying/i.test(x));
    return sents.length > 0 && sents.every(x => /^if\b/i.test(x.trim()) && !/^if you do\b|^if you cast (?:a|the) (?:spell|card|copy) this way\b/i.test(x.trim()));
  } catch (_) { return false; }
}
function drawMoves(e, a, face, oracle) {
  try { const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'draw')).read(JSON.parse(JSON.stringify(e)), a && JSON.parse(JSON.stringify(a)), { name: face && face.face_name, text: oracle || '' });
    const w = String(e.text || (a && a.text) || '').toLowerCase();   // into YOUR hand: drawToHand moves to the controller's hand
    // (T326, 18 Dec: Conundrum Sphinx "each player chooses a card name. Then each player reveals the top card … that player puts it
    // into their hand … on the bottom": read/reveal.js name_top_each reads all of it, the branches after it 'by' reveal)
    // e2 (Duskmantle Seer): "each player reveals the top card of their library, loses life equal to that card's mana value, then puts
    // it into their hand": the reveal before it reads all of it (read/reveal.js top_each_lose_hand; scripts/sim-part-e2-test.js)
    if (a && (a.effects || []).some(x => x && x.op === 'reveal')) { try { const b = JSON.parse(JSON.stringify(a)), rv = b.effects.find(x => x && x.op === 'reveal');
      const r2 = require(path.join(ROOT, 'engine2', 'sim', 'read', 'reveal')).read(rv, b, { name: face && face.face_name, text: oracle || '' }); if (r2 && (r2.form === 'top_each_lose_hand' || (r2.form === 'name_top_each' && !r2.unread))) return true; } catch (_) { /* flagged */ } }
    if (rd && !rd.unread && rd.form === 'by' && rd.by === 'reveal') return true;   // T175: the reveal that holds it puts them into the hand, not a draw (read/reveal.js each_top_pick)
    // T326 (Goblin Guide: "defending player reveals the top card … that player puts it into their hand"): the card into its owner's
    // hand (toOwner), the revealing player's (scripts/sim-part-t326-test.js)
    // T326 (Riddles in the Dark, Fortune's Favor): the look_at before it reads the piles and claims this step (read/reveal.js piles_down)
    if (a && (a.effects || []).some(x => x && x.op === 'look_at')) { try { const b = JSON.parse(JSON.stringify(a)), i = (a.effects || []).indexOf(e), lk = b.effects.find(x => x && x.op === 'look_at');
      const lr = require(path.join(ROOT, 'engine2', 'sim', 'read', 'reveal')).read(lk, b, { name: face && face.face_name, text: oracle || '' });
      if (lr && lr.form === 'piles_down' && (lr.who === 'opp_picks' || lr.who === 'target_opponent') && i >= 0 && b.effects[i] && b.effects[i].rdBy === 'reveal') return true; } catch (_) { /* flagged */ } }
    if (rd && !rd.unread && rd.form === 'to_hand' && rd.toOwner && rd.zone === 'library' && /^that player puts (?:it|that card) into their hand\.?$/.test(w.trim())) return true;
    // trip3 (20 Dec, Jace, Architect of Thought −2): "An opponent separates those cards into two piles. Put one pile into your hand and the
    // other on the bottom of your library in any order.": the branch's condition separates them (read/branch.js opp_piles: effects.js
    // runList, ctx.pileTake) and this step moves the pile taken into the hand, not a draw (effects.js drawPiles). Proven:
    // scripts/sim-part-trip3-test.js (Jace, Architect of Thought: no card drawn, the other pile on the bottom).
    if (rd && !rd.unread && rd.form === 'piles' && rd.who === 'you' && a && (a.effects || []).some(x => x && x.op === 'branch' && (x.sub || []).includes(e) && x.condition && /^put one pile into your hand and the other on the bottom of your library\b/i.test(String(x.text || '').trim()) && (() => { try { return require(path.join(ROOT, 'engine2', 'sim', 'read', 'branch')).read(JSON.parse(JSON.stringify(x.condition))).k === 'opp_piles'; } catch (_) { return false; } })())) return true;
    return !!rd && !rd.unread && (rd.form === 'to_hand' || (rd.form === 'piles' && (rd.shape === 'fof' || rd.shape === 'opp_picks' || rd.shape === 'opp_picks_one'))) && rd.who === 'you' && /\binto your hand\b/.test(w) && !/\b(?:their|its owner's|that player's) hand\b/.test(w); } catch (_) { return false; }
}
// t14 (11 Dec), trigger_event: two wordings the engine reads from the words, whatever the data's event says.
//  - "Whenever <you | an opponent | a player> plays a land" filed as landfall: read/trigger_landfall.js reads it as `played`
//    and fits() lets only a land PLAYED (305.1) fire it, never one put onto the battlefield. Only when the reader reads the
//    head (no unread). Proven: scripts/sim-part-trigger_landfall-test.js (Burgeoning, Dirtcowl Wurm, Horn of Greed, The
//    Endstone: played fires, put does not) and scripts/fixtures/parts/draw.json (Horn of Greed: "that player", three seats).
//  - "Untap ... during each other player's untap step" filed as a turn_begins trigger: read/untap.js reads it as form 'step'
//    and moves the record to the statics (Game#_othersUntap, 502.3: no trigger, nothing on the stack). Only when EVERY effect
//    of the ability is such an untap. Proven: scripts/fixtures/parts/untap.json (Seedborn Muse, Murkfiend Liege, Drumbellower,
//    Unwinding Clock, Bender's Waterskin; three seats: another player's permanents stay tapped; nothing on the stack).
const TLAND = require(path.join(ROOT, 'engine2', 'sim', 'read', 'trigger_landfall'));
const RUNTAP = require(path.join(ROOT, 'engine2', 'sim', 'read', 'untap'));
// T227: a "whenever ... connives" head the data files under draw is heard as the connives event (read/trigger_connives.js parse,
// cards.js): exempt only when that reader reads the head.
function conniveHeard(a, face) {
  const TC = require('../engine2/sim/read/trigger_connives');
  return !TC.readHead(TC.headOf(a.text, { name: (face && (face.face_name || face.name)) || '' })).unread;
}
function landPlayed(a) {
  try { const rd = TLAND.read({ a: JSON.parse(JSON.stringify(a)) }, {}); return !!rd && !rd.unread && rd.played === true; } catch (_) { return false; }
}
function untapStep(a) {
  try { const b = JSON.parse(JSON.stringify(a)), es = b.effects || [];
    return es.length > 0 && es.every(e => e && e.op === 'untap') && es.every(e => { const rd = RUNTAP.read(e, b, {}); return !!rd && !rd.unread && rd.form === 'step'; }); } catch (_) { return false; }
}
// T326 (Undiscovered Paradise): "during your next untap step, as you untap your permanents, return this land" is a delayed
// trigger the tap for mana sets up; trigger_tap reads it as bounceUntap (Game#manaTapped / Game#untapStep do it)
const RTTAP = require(path.join(ROOT, 'engine2', 'sim', 'read', 'trigger_tap'));
// T326 (Coin of Fate: "An opponent chooses one of the exiled cards. You put that card on the bottom of your library and return the
// other to the battlefield tapped."): read/reanimate.js coin_split does the whole sentence, the opponent chosen, not targeted
// (effects.js coin_split); the data's target_opponent on the "chooses" step is its words only
// T326 (Allure of the Unknown, Death or Glory): an opponent the engine chooses, never targets: read/exile.js 'allure' and
// read/play_from_zone.js 'allure_cast' ("an opponent exiles … That opponent may cast …"); "Exile the pile of an opponent's choice"
// read by read/reanimate.js 'gy_piles' (the exile its words only)
function oppChosenWhole(e, a) {
  if (!e || !e.target || e.target.who !== 'target_opponent') return false;
  const R = n => require(path.join(ROOT, 'engine2', 'sim', 'read', n));
  try { const b = JSON.parse(JSON.stringify(a)), i = (a.effects || []).indexOf(e), x = i >= 0 ? b.effects[i] : JSON.parse(JSON.stringify(e));
    if (x.op === 'exile') { const rd = R('exile').read(x, b, {}); if (rd && !rd.unread && rd.form === 'allure') return true;
      if (rd && !rd.unread && rd.form === 'by' && rd.by === 'reanimate' && (b.effects || []).some(y => y && y.op === 'reanimate' && (() => { const r2 = R('reanimate').read(y, b, {}); return !!r2 && !r2.unread && r2.form === 'gy_piles'; })())) return true; }
    if (x.op === 'play_from_zone') { const rd = R('play_from_zone').read(x, b, {}); if (rd && !rd.unread && rd.form === 'allure_cast') return true; }
  } catch (_) { /* flagged as before */ }
  return false;
}
function coinSplitChoose(e, a) {
  if (!e || e.op !== 'choose' || !/^an opponent chooses one of the exiled cards\.?$/i.test(String(e.text || '').trim())) return false;
  try { const b = JSON.parse(JSON.stringify(a)), RR = require(path.join(ROOT, 'engine2', 'sim', 'read', 'reanimate'));
    return (b.effects || []).some(x => x && x.op === 'reanimate' && (() => { const rd = RR.read(x, b, {}); return !!rd && !rd.unread && rd.form === 'coin_split'; })()); } catch (_) { return false; }
}
function bounceUntap(a, face, oracle) {
  try { if (!a.trigger || a.trigger.event !== 'becomes_untapped') return false; const ab = Array.isArray(face && face.abilities) ? face.abilities : [], def = { text: oracle || '', manaAbilities: ab.filter(x => x && (x.kind === 'mana' || /^\s*\{t\}: add\b/i.test(String(x.text || '')))) }; const rd = RTTAP.read({ a: JSON.parse(JSON.stringify(a)) }, def); return !!rd && !rd.unread && rd.bounceUntap === true; } catch (_) { return false; }
}
const RCT = require(path.join(ROOT, 'engine2', 'sim', 'read', 'create_token'));
const RPC = require(path.join(ROOT, 'engine2', 'sim', 'read', 'put_counter'));
function pcSourceCtl(e, a) {
  try { const b = JSON.parse(JSON.stringify(a)), i = (a.effects || []).indexOf(e), x = i >= 0 ? b.effects[i] : JSON.parse(JSON.stringify(e));
    const rd = RPC.read(x, b, {}, 'triggered'); return !!rd && !rd.unread && rd.players === 'source_ctl'; } catch (_) { return false; }
}
// t19 (11 Dec), target_invented: "choose a player. They put two +1/+1 counters on a creature they control. Choose a second
// player to draw a card. Then choose a third player to create two Treasure tokens." (Gluntch): the data files each as a target
// player; the readers say a chosen player (read/draw.js who 'chosen_player', read/put_counter.js form 'chosen_puts',
// read/create_token.js who 'chosen_player'; effects.js chosenSeat: not a target, a different player for "second / third").
// Proven: scripts/fixtures/parts/who-t19.json (three seats, person and AI, a hexproof player chosen).
// t19 (11 Dec), target_invented: an ability one handler reads whole (read/sacrifice_forced.js form 'braids', effects.js
// braidsEnd: "each opponent may sacrifice a permanent that shares a card type with it. For each opponent who doesn't, that
// player loses 2 life and you draw a card": each opponent in turn, not a target). Proven: scripts/fixtures/parts/who-t19.json
// (Braids, Arisen Nightmare: three seats, a hexproof opponent loses the life, one at 2 life sacrifices instead).
const RSF = require(path.join(ROOT, 'engine2', 'sim', 'read', 'sacrifice_forced'));
// Also a draw replacement read whole by read/replacement.js (effect 'share': "If an opponent would draw two or more cards,
// instead you and that player each draw a card", Alms Collector; Game#draw: the drawing opponent, not a target). Proven:
// scripts/fixtures/parts/who-t19.json (three seats: Divination by one opponent; a one-card draw and your own are not replaced).
// t19 (11 Dec), trigger_event: "Whenever enchanted player is attacked, create a Gold token. Each opponent attacking that player
// does the same." (Curse of Opulence): the data files the second sentence as a trigger of its own; Game#emit's
// player_attacked event runs it for the attack and read/create_token.js rd.sameForAttackers gives the token to each attacking
// opponent. Proven: scripts/fixtures/parts/who-t19.json (three seats: an opponent attacks, you attack).
// t19: "enters or attacks" with the attack half missing from the data: cards.js adds it (read/trigger_etb.js missingAttackHalf).
// T126: likewise "attacks or becomes the target of a spell" (read/trigger_becomes_target.js missingTargetHalf, T97: Tectonic Giant,
// scripts/fixtures/parts/t97.json) and "attacks or blocks" (block-events.js missingBlockHalf: Sapphire Dragon, scripts/sim-part-t126-test.js).
// Proven: scripts/fixtures/parts/who-t19.json (Kefka, Court Mage attacks: each player discards, you draw).
const TETB = require(path.join(ROOT, 'engine2', 'sim', 'read', 'trigger_etb'));
// e2 (18 Dec): "When a player casts a spell or a creature attacks, exile Norin. Return it ..." filed as the whole ability under the
// first event and a headless fragment ("a creature attacks, exile Norin.") under the second: cards.js gives each event its own
// ability with the head word and the whole effect (603.2), the same split here. Returns the head-worded text, or null.
// Proven: scripts/sim-part-e2-test.js (Norin the Wary: a cast and an attack each exile it).
// e2 (18 Dec): "As this creature enters, choose two players." filed as an enters trigger of its own (Sower of Discord): read/
// trigger_etb.js asEnters 'choose_player', the choice made as it enters (Game#_entered, 614.12), never a trigger. Proven:
// scripts/sim-part-e2-test.js (two players chosen; damage to one makes the other lose life).
function asEntersChoice(a) {
  if (!a || a.kind !== 'triggered') return false;
  try { const rd = TETB.read({ a: JSON.parse(JSON.stringify(a)) }, {}); return !!rd && rd.asEnters === 'choose_player'; } catch (_) { return false; }
}
// trip3 (20 Dec), trigger_event: two lines the data files as triggers that the engine plays as what they are, never as triggers:
//  - "As this creature enters, mill three cards for each time it was kicked." (Urborg Lhurgoyf): read/trigger_etb.js asEnters
//    'run', done by Game#_enter as it enters (614.12). Proven: scripts/sim-part-e2-test.js (kicked 0, 1, 2 times; its P/T).
//  - "If this enchantment leaves the battlefield, this effect continues until end of turn." (Titania's Song): the static's own
//    duration (read/change_type.js lingerStatics; Game#move keeps an until-end-of-turn copy). Proven: scripts/sim-part-t326-test.js.
//  - "If ~ and a creature named … are attacking, …, then meld them into …" (Mishra, Claimed by Gix): the second half of the line's
//    "Whenever you attack" trigger; cards.js ifTriggerJoin makes it a branch of that trigger. Proven: scripts/sim-part-trip3-test.js.
function notATrigger(a, abilities, oracle) {
  if (!a || a.kind !== 'triggered') return false;
  try { if (oracle && !require(path.join(ROOT, 'engine2', 'sim', 'cards')).ifTriggerJoin(abilities || [], oracle).includes(a)) return true; } catch (_) { /* flagged */ }
  try { const rd = TETB.read({ a: JSON.parse(JSON.stringify(a)) }, {}); if (rd && rd.asEnters === 'run') return true; } catch (_) { /* flagged */ }
  // e3e415 (Tyrannical Pitlord): "As this creature enters, choose another creature you control. / The chosen creature gets +3/+3 and has flying.":
  // read/trigger_etb.js asEnters 'chosen_buff' (Game#_entered: the choice as it enters, the buff a static while both stay). Proven:
  // scripts/sim-part-trip3-test.js (Tyrannical Pitlord: the Bears 5/5 flying, back to 2/2 when the Pitlord leaves).
  try { const rd = TETB.read({ a: JSON.parse(JSON.stringify(a)) }, { text: String(oracle || ''), name: '\u0000' }); if (rd && rd.asEnters === 'chosen_buff') return true; } catch (_) { /* flagged */ }
  try { const recs = k => (abilities || []).filter(b => b && b.kind === k).map(b => ({ a: b }));
    const CT = require(path.join(ROOT, 'engine2', 'sim', 'read', 'change_type'));
    if (/^if this (?:enchantment|artifact|creature|permanent|land) leaves the battlefield, this effect continues until end of turn\.?$/i.test(String(a.text || '').trim()) && CT.lingerStatics({ triggers: recs('triggered'), statics: recs('static') }).length) return true; } catch (_) { /* flagged */ }
  return false;
}
function headlessHalf(a, abilities) {
  const tb = String((a && a.text) || '').trim(), k = tb.indexOf(', ');
  if (!a || a.kind !== 'triggered' || !a.trigger || /^when(?:ever)?\b/i.test(tb) || k < 0) return null;
  const c2 = tb.slice(0, k).toLowerCase();
  for (const b of abilities || []) {
    const ta = String((b && b.text) || '').trim(), mw = /^(when(?:ever)?) /i.exec(ta);
    if (!b || b === a || b.kind !== 'triggered' || !mw || !b.trigger || b.trigger.event === a.trigger.event) continue;
    const at = ta.toLowerCase().indexOf(' or ' + c2 + ', ');
    if (at < 0) continue;
    const rest = ta.slice(at + 4 + c2.length + 2);
    if (rest.toLowerCase().startsWith(tb.slice(k + 2).replace(/\.$/, '').toLowerCase())) return mw[1] + ' ' + tb.slice(0, k) + ', ' + rest;
  }
  return null;
}
function curseRider(a) {
  if (!/^each opponent attacking that player does the same\.?$/i.test(String(a.text || '').trim())) return false;
  try { const b = JSON.parse(JSON.stringify(a)); return (b.effects || []).length > 0 && b.effects.every(x => { const rd = x.op === 'create_token' ? RCT.read(x, b, {}) : null; return !!rd && !rd.unread && rd.sameForAttackers; }); } catch (_) { return false; }
}
const RREP = require(path.join(ROOT, 'engine2', 'sim', 'read', 'replacement'));
// T326 (18 Dec): "If ~ would deal combat damage to a player, instead put that many +1/+1 counters on ~ and that player mills that
// many cards" (Szadek, Lord of Secrets): read/replacement.js dmg_to_counters (Game's combat damage step: "that player" is the one
// it would have damaged, no target). Proven: scripts/sim-part-t326-test.js (unblocked: no life lost, counters, mill).
function dmgToCounters(a, face) {
  try { if (a.kind !== 'replacement') return false; const rd = RREP.read({ a: JSON.parse(JSON.stringify(a)) }, { name: (face && (face.face_name || face.name)) || '', isPermanent: true }); return !!rd && rd.form === 'dmg_to_counters'; } catch (_) { return false; }
}
function wholeRead(a) {
  // T344 (14 Dec): "Xantcha enters under the control of an opponent of your choice": read/replacement.js enter_under_opp (Game#move:
  // the opponent is chosen as it would enter, the person asked; no target). Proven: scripts/sim-part-t344-test.js (three seats).
  try { if (a.kind === 'replacement') { const rd = RREP.read({ a: JSON.parse(JSON.stringify(a)) }, null); return !!rd && ((rd.form === 'draw' && rd.draw && rd.draw.effect === 'share') || rd.form === 'enter_under_opp'); } } catch (_) { return false; }
  try { const b = JSON.parse(JSON.stringify(a)), x = (b.effects || [])[0];
    // (e2, 17 Dec: "for each opponent, you create a 2/2 black Zombie creature token unless that player sacrifices a creature of
    // their choice", Acererak the Archlich: read/repeat_for_each.js form 'opp_unless_sac', effects.js: each opponent in turn
    // chooses, no target; scripts/sim-part-e2-test.js, three seats, one sacrifices and one does not)
    if (x && x.op === 'repeat_for_each') { const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'repeat_for_each')).read(x, b, {}); return !!rd && rd.form === 'opp_unless_sac'; }
    if (!x || x.op !== 'sacrifice_forced') return false; const rd = RSF.read(x, b, {}); return !!rd && rd.form === 'braids'; } catch (_) { return false; }
}
const RDRAW = require(path.join(ROOT, 'engine2', 'sim', 'read', 'draw'));
function chosenPlayer(e, a) {
  try { const b = JSON.parse(JSON.stringify(a)), i = (a.effects || []).indexOf(e), x = i >= 0 ? b.effects[i] : JSON.parse(JSON.stringify(e));
    // (T344, 15 Dec: Sauron's Ransom "Choose an opponent. They look at the top four cards of your library and separate them …":
    // read/reveal.js piles_down, who chosen_opp: chosen as it resolves, no target; scripts/sim-part-t344-test.js, three seats)
    const rd = e.op === 'draw' ? RDRAW.read(x, b, {}) : e.op === 'put_counter' ? RPC.read(x, b, {}, a.kind) : e.op === 'create_token' ? RCT.read(x, b, {}, undefined, undefined, i > 0 ? b.effects[i - 1] : null) : e.op === 'look_at' ? require(path.join(ROOT, 'engine2', 'sim', 'read', 'reveal')).read(x, b, {}) : null;
    if (!!rd && !rd.unread && (rd.who === 'chosen_player' || rd.who === 'chosen_opponent' || rd.form === 'chosen_puts' || rd.who === 'chosen_opp')) return true;
    // (T326, 17 Dec: Ingenious Mastery "then an opponent creates two Treasure tokens and they scry 2"; Fervent Mastery "an opponent
    // discards any number of cards, then draws that many cards": read/create_token.js who 'chosen_opp', read/discard.js who
    // 'chosen_opp', read/scry.js / read/draw.js thatIs 'chosen' (the same opponent, effects.js chooseOppNow); each read on the
    // effect's own copy inside the ability copy (its clause found by identity); scripts/sim-part-t326-test.js)
    if (e.op === 'scry' || e.op === 'draw' || e.op === 'discard') { const twin = (es, bs) => { for (let k = 0; k < (es || []).length; k++) { if (es[k] === e) return bs[k]; for (const f of ['sub', 'then', 'else']) { const r = Array.isArray(es[k] && es[k][f]) ? twin(es[k][f], bs[k][f]) : null; if (r) return r; } } return null; };
      const y = twin(a.effects, b.effects) || x, rs = require(path.join(ROOT, 'engine2', 'sim', 'read', e.op)).read(y, b, {});
      if (!!rs && !rs.unread && ((rs.who === 'that' && rs.thatIs === 'chosen') || (e.op === 'discard' && rs.who === 'chosen_opp'))) return true; }
    // (T326, 18 Dec: Multiple Choice "you may choose a player. They return a creature they control to its owner's hand":
    // read/bounce.js chosenPl, effects.js bounce: named as it resolves, no target; scripts/sim-part-t326-test.js)
    if (e.op === 'bounce') { const rb = require(path.join(ROOT, 'engine2', 'sim', 'read', 'bounce')).read(x, b, null); if (rb && !rb.unread && rb.chosenPl) return true; }
    // (T326, 18 Dec: Infernal Offering "Choose an opponent. You and that player each sacrifice a creature": read/sacrifice_forced.js
    // who 'you_and_chosen', effects.js chooseOppNow: named as it resolves, no target; scripts/sim-part-t326-test.js)
    if (e.op === 'sacrifice_forced') { const rs = RSF.read(x, b, null); if (rs && !rs.unread && rs.who === 'you_and_chosen') return true; }
    // (the same card's "then that player returns a creature card from their graveyard": read/reanimate.js opp_own, chosen as it resolves)
    if (e.op === 'reanimate') { const rr = require(path.join(ROOT, 'engine2', 'sim', 'read', 'reanimate')).readIn(x, b, null); if (rr && !rr.unread && rr.form === 'opp_own') return true; }
    return chosenOpp(e, a, b, x); } catch (_) { return false; }
}
// t34 (12 Dec), target_invented: "Choose an opponent. You and that player each create an X/X green Treefolk creature token."
// (Sylvan Offering): the data's word-less twin at target_opponent after "your" token is read/create_token.js who 'chosen_opp'
// (effects.js chooseOppNow as it resolves: each "Choose an opponent." its own choice, never a target). Proven:
// scripts/sim-part-t34-test.js (three seats, the chosen opponent has hexproof and gets its tokens, the other nothing).
// t25 (12 Dec), target_invented: "Choose an opponent. You and that player each draw three cards. … Untap all nonland
// permanents you control and all nonland permanents that player controls." (Intellectual Offering), "Choose an opponent. That
// player sacrifices a creature of their choice." (Myrkul's Edict): the readers read the player as chosen as it resolves (read/draw.js
// thatIs 'chosen'; read/untap.js whose 'opp' with no "target" in the ability; read/sacrifice_forced.js who 'chosen_opp':
// effects.js chooseOppNow), never a target. Only when the ability's words choose an opponent and say no "target". Proven:
// scripts/sim-part-t25-test.js (three seats: one opponent only; a hexproof opponent chosen).
const RUNT = require(path.join(ROOT, 'engine2', 'sim', 'read', 'untap'));
function chosenOpp(e, a, b, x) {
  const at = String((a && a.text) || '').toLowerCase();
  if (!/\bchoose an opponent\b/.test(at) || /\btarget\b/.test(at)) return false;
  if (e.op === 'draw') { const rd = RDRAW.read(x, b, {}); return !!rd && !rd.unread && rd.thatIs === 'chosen'; }
  if (e.op === 'untap') { const rd = RUNT.read(x, b, {}); return !!rd && !rd.unread && rd.whose === 'opp'; }
  if (e.op === 'sacrifice_forced') { const rd = RSF.read(x, b, {}); return !!rd && !rd.unread && rd.who === 'chosen_opp'; }
  // T202: "… that player gains 2 life for each creature they control" after "Choose an opponent." (Benevolent Offering):
  // read/gain_life.js thatIs 'chosen' (effects.js thatSeat -> chooseOppNow). Proven: scripts/sim-part-t202-test.js (three seats).
  if (e.op === 'gain_life') { const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'gain_life')).read(x, b, {}); return !!rd && !rd.unread && rd.who === 'that' && rd.thatIs === 'chosen'; }
  return false;
}
// t34 (12 Dec), target_invented: "{T}: A player of your choice adds {C}." (Victory Chimes): read/add_mana.js rd.to 'chosen'
// (no target: a mana ability, 605.1a); the person tapping it by hand is asked who adds it (live/legal.js tapForMana), paying
// their own costs it is theirs. Proven: scripts/sim-part-t34-test.js (three seats: the chosen opponent's pool gets {C}).
// t34 (12 Dec), target_invented: "At the beginning of your end step, choose an opponent. At the beginning of that player's next
// end step, …" (Faramir, Prince of Ithilien): effects.js laterChosen runs the ability whole: the opponent is chosen as it
// resolves (chooseOppNow: the person is asked), the rest is a delayed trigger with that player. Proven: scripts/sim-part-t34-test.js
// (three seats: a hexproof opponent chosen; attacked you: three Soldiers, did not: a card; the other opponent's attack does not count).
const EFF = () => require(path.join(ROOT, 'engine2', 'sim', 'effects'));
// t34 (12 Dec), reflexive_lost: "… you may exile it. When you do, for each opponent, exile up to one target creature that player
// controls." (The Balrog of Moria): read/repeat_for_each.js reads the repeat as the reflexive trigger itself (rd.whenDo, after
// the action: effects.js reflexLeaf / announce stops before it, runList queues it once the exile was done, its targets chosen
// then). Proven: scripts/sim-part-t34-test.js (three seats: asked to exile first, then a target per opponent; declined: nothing).
// T326 day A, reflexive_lost: "you may pay {X}. When you do, you may cast target instant or sorcery card with mana value X from a
// graveyard …" (Halo Forager): read/play_from_zone.js mvX reads the X paid into the target (effects.js castNow; the AI pays the
// largest X with a target, Game#targetsAvailable). Proven: scripts/sim-part-t326-test.js (AI X = 3; the person's X offers only that card).
function mvXCast(x, a, face) {
  try { const b = JSON.parse(JSON.stringify(a)); const i = (a.effects || []).indexOf(x); const bx = b.effects[i];
    // e2 (17 Dec): "you may pay {X}. When you do, return target creature card with mana value X from your graveyard …" (Isareth the
    // Awakener) filed as the reanimate itself: read/reanimate.js payX (X paid first, then only a card of that mana value is
    // offered). Proven: scripts/sim-part-t326-test.js (AI and person rows: X=3 offers only the Ogre).
    // trip3 (21 Dec): "you may pay {X}. When you do, put any number of target creature cards with total mana value X or less from that
    // player's graveyard onto the battlefield under your control" (Fire Lord Sozin): the payment is the effect's own condition
    // (effects.js runList rp.x: X chosen and paid as the ability resolves, the AI the largest X with a target), then the reflexive
    // step picks within the total X (rd.totalMv 'x'). Proven: scripts/sim-part-trip3-test.js (Fire Lord Sozin: X 7 returns both, X 3 only the Ogre).
    if (bx && bx.op === 'reanimate' && /^you may pay \{x\}\. when you do$/i.test(String((bx.condition && bx.condition.text) || '').trim())) { const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'reanimate')).read(bx, b, { name: face && face.face_name }); if (rd && !rd.unread && rd.totalMv === 'x' && rd.targeted) return true; }
    if (bx && bx.op === 'reanimate') { const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'reanimate')).read(bx, b, { name: face && face.face_name }); if (rd && !rd.unread && rd.payX === true) return true; }
    return (bx && bx.sub || []).some(y => y.op === 'play_from_zone' && (() => { const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'play_from_zone')).of(y, b, { name: face && face.face_name }); return !!rd && rd.mvX === true; })()); } catch (_) { return false; }
}
// t326 (23 Dec, Nihiloor: "for each opponent, tap up to one untapped creature you control. When you do, gain control of target creature
// that player controls with power less than or equal to the tapped creature's power …"): read/repeat_for_each.js 'tap_steal' does the
// whole sentence per opponent as it resolves (effects.js: the tap first, then the target among that opponent's creatures, its power at
// most the tapped one's). Proven: scripts/sim-part-c5-test.js (Nihiloor: each opponent's creature taken for a creature of mine tapped;
// nothing to take: nothing tapped)
function rfeTapSteal(a, face) {
  try { const b = JSON.parse(JSON.stringify(a)), es = b.effects || [];
    return es.some(x => x && x.op === 'repeat_for_each' && (() => { const rd = RRFE.read(x, b, { name: face && face.face_name }); return !!rd && !rd.unread && rd.form === 'tap_steal'; })()); } catch (_) { return false; }
}
function rfeWhenDo(a, face) {
  try { const b = JSON.parse(JSON.stringify(a)), es = b.effects || [];
    return es.some((x, i) => i > 0 && x && x.op === 'repeat_for_each' && (() => { const rd = RRFE.read(x, b, { name: face && face.face_name }); return !!rd && !rd.unread && rd.whenDo === true; })()); } catch (_) { return false; }
}
// t34 (12 Dec), reflexive_lost: "−2: Sacrifice a creature. When you do, Minsc & Boo deals X damage to any target …" with the
// sacrifice filed as the ability's cost: read/branch.js reflexCost marks the effects from "When you do" on as the reflexive
// trigger (effects.js runList: done once ctx.sacrificed holds the creature; targets chosen then). Proven: scripts/sim-part-t34-test.js
// (the person chooses the creature, then the target; X its power; a Hamster draws X).
// t33 (12 Dec), target_invented: two players the engine never targets.
//  - "for each opponent, create a tapped token that's a copy of the exiled card attacking that opponent" (Mardu Siegebreaker):
//    read/create_token.js copy.eachOpp 'attacking' makes one token per opponent, each attacking that opponent (508.4): the
//    data's target_opponent is never chosen. Only when the reader reads it so (no unread).
//  - "Gift an extra turn" filed as extra_turn at target_opponent "the promised opponent takes an extra turn": read/extra_turn.js
//    form 'gift' gives it to the opponent promised as the spell was cast (702.174a, gift.js), never a target.
// Proven: scripts/sim-part-t33-test.js (Mardu Siegebreaker, three seats: one copy attacking each opponent, sacrificed at the
// end step) and scripts/sim-part-t25-test.js (Perch Protection, three seats: the promised opponent only).
const RXT = require(path.join(ROOT, 'engine2', 'sim', 'read', 'extra_turn'));
const RMANA = require(path.join(ROOT, 'engine2', 'sim', 'read', 'add_mana'));
// trip3 (20 Dec), target_invented: "enchanted permanent's controller sacrifices a nonland permanent of their choice, then that
// player loses 1 life" (Strangling Grasp): the data targets a player in both steps; read/sacrifice_forced.js reads the first as the
// enchanted permanent's controller (who 'controller', of 'host') and read/lose_life.js the second as that player (thatIs
// 'host_ctl'): no target. Proven: scripts/sim-part-t326-test.js (my upkeep: op, who controls the enchanted Hill Giant, sacrifices it
// and loses 1 life).
function hostCtlNotTarget(e, a) {
  try { const b = JSON.parse(JSON.stringify(a)), x = JSON.parse(JSON.stringify(e)), at = String(a.text || '').toLowerCase();
    if (!/\benchanted (?:permanent|creature)'s controller sacrifices [^,.]+, then that player loses (?:\w+|x) life\b/.test(at)) return false;
    if (e.op === 'sacrifice_forced' && /^enchanted (?:permanent|creature)'s controller sacrifices\b/i.test(String(e.text || ''))) { const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'sacrifice_forced')).read(x, b, { name: '' }); return !!rd && !rd.unread; }
    if (e.op === 'lose_life') { const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'lose_life')).read(x, b, { name: '' }); return !!rd && !rd.unread && rd.thatIs === 'host_ctl'; }
  } catch (_) { /* flagged */ }
  return false;
}
// trip3 (20 Dec), target_invented: a mode "Your life total becomes 4." / "Discard your hand." of a "choose one that hasn't been chosen"
// trigger (Captive Audience): the data files a target player, the words say "your"; read/lose_life.js and read/discard.js read the
// subject as the ability's controller (rd.who 'you'), which is what the handlers act on. Proven: scripts/sim-part-trip3-test.js
// (Captive Audience under an opponent's control: that player's life becomes 4, that player discards).
// trip3 (20 Dec), target_invented: "choose an opponent at random. Exile the top card of that player's library" (The Ruinous Powers): the
// data files a target opponent; read/exile.js reads the opponent as chosen at random as it resolves (whose 'random_opp'), never a
// target, and effects.js exile picks one with the game's rng. Proven: scripts/sim-part-trip3-test.js (The Ruinous Powers: "chooses
// op2 at random", nothing targeted).
function randomOppNotTarget(e, a) {
  if (!e || !a || e.op !== 'exile' || !/\bchoose an opponent at random\b/i.test(String(a.text || ''))) return false;
  try { const b = JSON.parse(JSON.stringify(a)), x = JSON.parse(JSON.stringify(e));
    const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'exile')).read(x, b, { name: '' }); return !!rd && !rd.unread && rd.whose === 'random_opp';
  } catch (_) { /* flagged */ }
  return false;
}
// trip3 (20 Dec), trigger_half: "Whenever a creature you control dies or is put into the command zone, …" (Reyhan, Last of the Abzan):
// one trigger record (dies) that read/trigger_leave.js reads as both (rd.orCommand: the dying, and a leaving for the command zone that
// was no dying, heard on ltb evt.to 'command'). Proven: scripts/sim-part-t326-test.js (Reyhan).
function orCommandHalf(a, face) {
  if (!a || a.kind !== 'triggered' || !a.trigger || a.trigger.event !== 'dies') return false;
  if (!/^whenever a creature you control dies or is put into the command zone,/i.test(String(a.text || '').trim())) return false;
  try { const b = JSON.parse(JSON.stringify(a)); const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'trigger_leave')).read({ a: b, idx: 0 }, { name: (face && face.face_name) || '', text: '' }); return !!rd && !rd.unread && !!rd.orCommand; } catch (_) { return false; }
}
// trip3 (20 Dec), target_invented: "Exile Zuko, then return him to the battlefield under an opponent's control." (Zuko, Conflicted): the
// data's return files a target opponent; read/gain_control.js gives the return to the exile before it (rd.by 'exile'), which
// read/exile.js reads as self_to_opp: an opponent chosen as it resolves, never a target. Proven: scripts/sim-part-t326-test.js (Zuko).
function selfToOppNotTarget(e, a) {
  if (!e || !a || e.op !== 'gain_control' || !/^return (?:him|her|it|them) to the battlefield under an opponent'?s control\.?$/i.test(String(e.text || '').trim())) return false;
  try { const b = JSON.parse(JSON.stringify(a)), x = JSON.parse(JSON.stringify(e));
    const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'gain_control')).read(x, b, { name: '' }); return !!rd && !rd.unread && rd.form === 'by' && rd.by === 'exile';
  } catch (_) { /* flagged */ }
  return false;
}
function yourModeNotTarget(e, a) {
  if (!e || !a || !(e.op === 'lose_life' || e.op === 'discard')) return false;
  if (!/^your life total becomes \d+\.?$|^discard your hand\.?$/i.test(String(e.text || '').trim())) return false;
  try { const b = JSON.parse(JSON.stringify(a)), x = JSON.parse(JSON.stringify(e));
    const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', e.op)).read(x, b, { name: '' }); return !!rd && !rd.unread && rd.who === 'you';
  } catch (_) { /* flagged */ }
  return false;
}
// trip3 (20 Dec), effect_type: "It costs {4} less to cast this way." inside a quoted granted "When the last refine counter is removed
// from this card, if it's exiled, you may cast it." (Uvilda, Dean of Perfection): the reduction is the granted ability's (the check's
// words drop quoted text); read/cost.js reads it with read/grant_ability.js TICK_CAST (effects.js exile_tick_cast). Proven:
// scripts/sim-part-t326-test.js (Uvilda).
function grantedTickReduction(e, a) {
  if (!e || e.op !== 'cost_reduction' || !a) return false;
  try { const b = JSON.parse(JSON.stringify(a));
    for (const g of b.effects || []) for (const x of (g && g.op === 'grant_ability' && g.sub) || []) if (x && x.op === 'cost_reduction' && x.text === e.text) {
      const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'cost')).read(x, b, { name: '' }); return !!rd && !rd.unread; }
  } catch (_) { /* flagged */ }
  return false;
}
function notATarget(e, a) {
  try { const b = JSON.parse(JSON.stringify(a)), x = JSON.parse(JSON.stringify(e));
    // T326 (18 Dec): "As this artifact enters, look at an opponent's hand, then choose any card name" (Sorcerous Spyglass): an
    // opponent chosen as it enters (a replacement: nothing goes on the stack, nothing is targeted); Game's enters replacement
    // looks at that hand and names a card (o.chosenName). Proven: scripts/sim-part-t326-test.js (three seats; the named card's
    // ability can't be activated, a mana ability still can).
    // c5c34c (Zur's Weirding): "If a player would draw a card, they reveal it instead. Then any other player may pay 2 life. …": the
    // drawing player, no target (read/reveal.js 'by' replacement; Game#draw pay_mill). Proven: scripts/sim-part-t326-test.js
    // (three seats: the next player in turn order pays, a person is asked)
    if ((e.op === 'reveal' || e.op === 'draw') && a.kind === 'replacement' && /^if a player would draw a card, they reveal it instead\. then any other player may pay 2 life\b/i.test(String(a.text || '').trim())) return true;
    // c5c34c (Lynde, Cheerful Tormentor): "you may attach a Curse attached to you to one of your opponents": read/attach.js
    // curse_to_opp chooses an opponent, no target (hexproof does not stop it). Proven: scripts/sim-part-c5-test.js (both
    // opponents under Leyline of Sanctity: the Curse still moves)
    if (e.op === 'attach' && /^you may attach a curse attached to you to one of your opponents$/i.test(String(e.text || '').trim().replace(/\.$/, ''))) return true;
    if (e.op === 'look_at' && a.kind === 'replacement' && /^as (?:this [a-z]+|~) enters(?: the battlefield)?, look at an opponent's hand, then choose any card name\.?$/i.test(String(a.text || '').trim())) return true;
    // e3e415 (Null Chamber): "As this enchantment enters, you and an opponent each choose a card name other than a basic land card name.":
    // the opponent chooses as it enters (a replacement: nothing targeted); read/choose.js pairs the two names, Game#_entered asks the
    // first living opponent's pilot (obj.chosenNames). Proven: scripts/sim-part-trip3-test.js (Null Chamber).
    // e3e415 (released to e3e415 by t326 / c5c34c, 23 Dec): opponents chosen, not targeted, each proven in scripts/sim-part-trip3-test.js:
    //  - Booby Trap: the opponent chosen as it enters (obj.chosenPlayer) reveals the cards they draw; the named card drawn: 10 damage to them
    //  - Darigaaz, the Igniter: "that player" is the player it dealt combat damage to (the event's player)
    //  - Wormfang Crab: "an opponent chooses a permanent you control …": the opponent chooses as it resolves
    //  - Rogue Skycaptain: "an opponent gains control of it": chosen as it resolves
    //  - Arachne, Psionic Weaver: "As Arachne enters, look at an opponent's hand": chosen as it enters (a replacement)
    { const at0 = String(a.text || '').toLowerCase().trim();
      if ((e.op === 'reveal' || e.op === 'damage') && /^(?:the chosen player reveals each card they draw|when the chosen player draws a card with the chosen name, sacrifice this artifact\. if you do, this artifact deals 10 damage to that player)\.?$/.test(at0)) return true;
      if ((e.op === 'reveal' || e.op === 'damage') && a.kind === 'triggered' && a.trigger && a.trigger.event === 'deal_combat_damage' && /\bdeals combat damage to a player, you may pay \{2\}\{r\}\. if you do, choose a colou?r, then that player reveals their hand and [a-z ,'-]+ deals damage to the player equal to the number of cards of that colou?r revealed this way\.?$/.test(at0)) return true;
      if (e.op === 'choose' && /^when this creature enters, an opponent chooses a permanent you control other than this creature and exiles it\.?$/.test(at0)) return true;
      if (e.op === 'gain_control' && /\bremove all wage counters from this creature and an opponent gains control of it\.?$/.test(at0)) return true;
      if (e.op === 'look_at' && a.kind === 'replacement' && /^as [a-z ,'-]+ enters, look at an opponent'?s hand, then choose a card type other than creature\.?$/.test(at0)) return true; }
    // e3e415 (Search for Survivors): "Reorder your graveyard at random. An opponent chooses a card at random in your graveyard. …": a card
    // at random (read/choose.js 'survivors', c5c34c), no target. Proven: scripts/sim-part-trip3-test.js (Search for Survivors: a creature onto the
    // battlefield, a noncreature exiled).
    if (e.op === 'choose' && /^reorder your graveyard at random\. an opponent chooses a card at random in your graveyard\.?$/i.test(String(e.text || '').trim())) return true;
    // e3e415 (Cursed Rack): "As this artifact enters, choose an opponent. / The chosen player's maximum hand size is four.": the
    // opponent chosen as it enters (obj.chosenPlayer), no target. Proven: scripts/sim-part-trip3-test.js (Cursed Rack: op's maximum
    // hand size 4, mine and op2's 7; op discards down to 4 at its cleanup).
    if (e.op === 'restriction' && a.kind === 'static' && /^the chosen player'?s maximum hand size is (?:four|\d+)\.?$/i.test(String(a.text || '').trim())) return true;
    // e3e415 (Misfortune): "An opponent chooses one — … • You put a -1/-1 counter on each creature that player controls and Misfortune
    // deals 4 damage to that player.": that player is the opponent who chose the mode (effects.js pickModes ctx.modeChooser; filter.js
    // "(the choosing opponent)"), no target. Proven: scripts/sim-part-trip3-test.js (Misfortune: op chooses; op's Ogre 1/1, op 36, op2 untouched).
    if ((e.op === 'put_counter' || e.op === 'damage') && /\(the choosing opponent\)/.test(String((e.target && e.target.object && e.target.object.text) || '')) && /^an opponent chooses one\b/i.test(String(a.text || '').trim())) return true;
    // e3e415 (Fickle Efreet): "Whenever this creature attacks or blocks, flip a coin at end of combat. If you lose the flip, an opponent
    // gains control of this creature.": an opponent chosen as the delayed trigger resolves, no target. Proven: scripts/sim-part-trip3-test.js
    // (Fickle Efreet: won, it stays; lost, op takes it).
    if (e.op === 'gain_control' && /^whenever (?:this creature|~) attacks or blocks, flip a coin at end of combat\. if you lose the flip, an opponent gains control of (?:this creature|~)\.?$/i.test(String(a.text || '').trim())) return true;
    if (e.op === 'choose' && a.kind === 'replacement' && /^as (?:this [a-z]+|~) enters(?: the battlefield)?, you and an opponent each choose a card name(?: other than a basic land card name)?\.?$/i.test(String(a.text || '').trim())) return true;
    // e2 (17 Dec): a static ability of an Aura with "Enchant player" about "creatures enchanted player controls" (Curse of the
    // Nightly Hunt): filter.js reads the words as the permanents of the player the Aura enchants (src.enchantsPlayer), chosen as
    // it was attached, never a target. Proven: scripts/sim-part-e2-test.js (three seats: only that player's creature must attack).
    // e2 (17 Dec): "Put one of them onto the battlefield tapped under an opponent's control if the {3}{G} cost was paid" (Verdant
    // Mastery): read with the search before it (read/search_library.js oppGive, effects.js: the searcher chooses the opponent as
    // it resolves), never a target. Proven: scripts/sim-part-e2-test.js (three seats, the alternative cost paid and not).
    if (e.op === 'search_library' && /\bunder an opponent'?s control\b/i.test(String(e.text || '')) && !/\btarget\b/i.test(String(a.text || ''))) { const s0 = (b.effects || []).find(y => y && y.op === 'search_library'); const rd = s0 && require(path.join(ROOT, 'engine2', 'sim', 'read', 'search_library')).read(s0, b, {}); return !!rd && !rd.unread && !!rd.oppGive; }
    // e2 (18 Dec): "Whenever damage is dealt to one of the chosen players, the other chosen player also loses that much life" with
    // "As this creature enters, choose two players" (Sower of Discord): read/gain_life.js thatIs 'chosen_other' (of the two its
    // source chose as it entered, Game#_entered), never a target. Proven: scripts/sim-part-e2-test.js (Shock at one: the other loses 2).
    if (e.op === 'lose_life' && /\bthe other chosen player\b/i.test(String(e.text || a.text || ''))) { const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'gain_life')).read(x, b, {}); if (rd && !rd.unread && rd.who === 'that' && rd.thatIs === 'chosen_other') return true; }
    // e2 (18 Dec): "Then choose an opponent. They put one on the bottom of your library." (Memories Returning): read/tuck.js
    // 'opp_revealed_bottom', the opponent chosen as it resolves (ctx.chosenOpp, effects.js tuck), never a target. Proven:
    // scripts/sim-part-e2-test.js (three seats: one opponent chosen, no target announced, that opponent picks both bottom cards).
    // (e2 18 Dec: "An opponent chooses one of those cards. Shuffle that card into your library." (Emergent Ultimatum): read/tuck.js
    // 'opp_found_shuffle', the same chosen opponent. Proven: scripts/sim-part-e2-test.js (three seats: no target announced, the
    // chosen opponent picks; the other cards cast free)
    if (e.op === 'tuck') { const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'tuck')).read(x, b, {}); if (rd && !rd.unread && (rd.form === 'opp_revealed_bottom' || rd.form === 'opp_found_shuffle')) return true; }
    // e2 (18 Dec): "{T}: The player whose turn it is may end the turn." (Obeka, Brute Chronologist): read/skip_step.js end_turn
    // activeMay, the active player asked as it resolves (effects.js), never a target. Proven: scripts/sim-part-e2-test.js (my turn:
    // I end it; an opponent's turn: that opponent is asked, both answers).
    if (e.op === 'skip_step' && /^the player whose turn it is may end the turn\.?$/i.test(String(e.text || '').trim())) { const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'skip_step')).read(x, b); if (rd && !rd.unread && rd.activeMay) return true; }
    // e2 (18 Dec): "Whenever one or more Devils you control attack one or more players, you and those players each draw a card, then
    // discard a card at random" (Zurzoth, Chaos Rider): the players attacked (read/trigger_attack.js; read/discard.js who 'those'),
    // never a target. Proven: scripts/sim-part-t326-test.js (op attacked: me and op draw and discard; op2 nothing; AI and person).
    if (['draw', 'discard'].includes(e.op) && a.kind === 'triggered' && /^whenever one or more [a-z]+ you control attack one or more players, you and those players each draw a card, then discard a card at random\.?$/i.test(String(a.text || '').trim())) return true;
    // e2 (18 Dec): "If a Zombie you control would deal combat damage to a player, instead that player mills that many cards" (Undead
    // Alchemist): read/replacement.js 'dmg_mill_sub', the player the damage would be dealt to (Game's combat damage step), never a
    // target. Proven: scripts/sim-part-e2-test.js (three seats).
    if (e.op === 'mill' && a.kind === 'replacement' && /^if an? [a-z]+ you control would deal combat damage to a player, instead that player mills that many cards\.?$/i.test(String(a.text || '').trim())) return true;
    // e2 (18 Dec): "That player shuffles, then draws a card for each card exiled from their hand this way" (Deadly Cover-Up): the
    // search before it draws for the player whose card it exiled (read/search_library.js drawHand, whose 'exiledNow'), never a
    // target. Proven: scripts/sim-part-e2-test.js (three seats, a copy in hand: one card drawn).
    if (e.op === 'draw' && /^that player shuffles, then draws a card for each card exiled from their hand this way\.?$/i.test(String(e.text || '').trim())) { const xs = []; const fl = ys => { for (const y of ys || []) if (y) { xs.push(y); fl(y.sub); } }; fl(b.effects); const s0 = xs.find(y => y.op === 'search_library'); const rd = s0 && require(path.join(ROOT, 'engine2', 'sim', 'read', 'search_library')).read(s0, b, {}); return !!rd && !rd.unread && !!rd.drawHand; }
    // e2 (18 Dec): "An opponent chooses two of those cards. Put the chosen cards into your graveyard and the rest onto the battlefield
    // tapped" (Elemental Teachings): read with the search before it (read/search_library.js oppSplit anyOpp: an opponent chosen as it
    // resolves), never a target. Proven: scripts/sim-part-e2-test.js (three seats).
    if (/\ban opponent chooses (?:one|two|three|four|five) of (?:them|those cards)\b/i.test(String(a.text || '')) && !/\btarget\b/i.test(String(a.text || ''))) { const s0 = (b.effects || []).find(y => y && y.op === 'search_library'); const rd = s0 && require(path.join(ROOT, 'engine2', 'sim', 'read', 'search_library')).read(s0, b, {}); return !!rd && !rd.unread && rd.to === 'oppSplit' && !!rd.oppSplit && !!rd.oppSplit.anyOpp; }
    // e2 (17 Dec): "Clash with an opponent." (Research the Deep): read/reveal.js form 'clash', Game#clash chooses the opponent
    // as it resolves (701.30, the person asked: chooseNamedOpp), never a target. Proven: scripts/sim-part-e2-test.js (three seats).
    if (e.op === 'reveal' && /\bclash with an opponent\b/i.test(String(e.text || ''))) { const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'reveal')).read(x, b, {}); return !!rd && !rd.unread && rd.form === 'clash'; }
    if (a.kind === 'static' && /\b(?:creatures?|permanents?|lands?|artifacts?) enchanted player controls\b/i.test(String(a.text || '')) && !/\btarget\b/i.test(String(a.text || ''))) return true;
    // e2 (18 Dec): the same for "Spells with the chosen name enchanted player casts cost {2} more to cast" (Curse of Silence): read/restriction.js
    // spell_tax enchanted (Table#locksOn: the enchanted player only). Proven: scripts/sim-part-e2-test.js (three seats).
    if (a.kind === 'static' && /\bspells with the chosen name enchanted player casts cost \{\d+\} more to cast\b/i.test(String(a.text || '')) && !/\btarget\b/i.test(String(a.text || ''))) return true;

    if (e.op === 'create_token' && a.kind === 'triggered' && /^whenever (?:this creature|~) attacks, for each opponent, you create [^.]*\btoken that'?s tapped and attacking that opponent\.?$/i.test(String(a.text || '').trim())) { const rd = RCT.read(x, b, {}); return !!rd && !rd.unread && !!rd.attacking; }
    if (e.op === 'create_token') { const rd = RCT.read(x, b, {}); return !!rd && !rd.unread && !!rd.copy && rd.copy.eachOpp === 'attacking' && /\bfor each opponent\b[^.]*\battacking that opponent\b/i.test(String(a.text || '')); }
    // T202: "choose an opponent at random. ~ deals damage … to that player or a planeswalker that player controls" (Vial Smasher):
    // read/damage.js player 'random_opp' (effects.js dmgPlayerRef: the game's rng as it resolves), never a target. Proven:
    // scripts/sim-part-t202-test.js (three seats, either opponent, a planeswalker of the chosen one).
    if (e.op === 'damage' && /\bchoose an opponent at random\b/i.test(String(a.text || ''))) { const rd = RDMG.read(x, b, {}, a.kind, null, String(a.text || '').toLowerCase(), null, ''); return !!rd && !rd.unread && rd.player === 'random_opp'; }
    if (e.op === 'extra_turn') { const rd = RXT.read(x, b, {}); return !!rd && !rd.unread && rd.form === 'gift'; }
    // T326: "Whenever this creature is dealt combat damage, you gain that much life and attacking player loses that much life"
    // (Souls of the Faultless): read/lose_life.js thatIs 'combat_attacker', the active player in combat (effects.js thatSeat).
    // "Whenever an opponent casts a green spell, you may pay {B}{B}. If you do, look at that player's hand and choose a card from
    // it. The player discards that card." (Leshrac's Sigil): read/discard.js caster form, the player is the caster the event
    // names (effects.js discardOp ofPick). "Whenever this creature attacks, for each opponent, you create a … token that's
    // tapped and attacking that opponent" (Stampede Surfer): each opponent in turn, never a target.
    // Proven: scripts/sim-part-t326-test.js (three seats: the other opponent is never the one).
    if (e.op === 'lose_life') { const rd = RLL.read(x, b, {}); return !!rd && !rd.unread && rd.who === 'that' && rd.thatIs === 'combat_attacker'; }
    if (e.op === 'discard' && a.kind === 'triggered' && /^whenever an opponent casts an? [a-z ]*spell, you may pay (?:\{[^}]+\})+\. if you do, look at that player'?s hand and choose a card from it\. the player discards that card\.?$/i.test(String(a.text || '').trim())) { const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'discard')).read(x, b, {}); return !!rd && !rd.unread && !!rd.caster; }
    // T326: "As this creature enters, an opponent chooses a creature type." (Callous Oppressor): read/choose.js enterChoices byOpp,
    // the controller names the opponent who picks (Game#_entered), never a target. Proven: scripts/sim-part-t326-test.js.
    if (e.op === 'choose' && /^as (?:this creature|~) enters, an opponent chooses a creature type\.?$/i.test(String(a.text || '').trim())) return require('../engine2/sim/read/choose').enterChoices({ name: '\u0000', text: String(a.text || '') }).some(c => c.byOpp);
    if (EFF().laterChosenText(a.text) && a.kind === 'triggered') return true;
    if (e.op === 'add_mana') { const rd = RMANA.read(x, String(a.text || '')); return !!rd && !rd.unread && rd.to === 'chosen' && !/\btarget\b/i.test(String(a.text || '')); }
  } catch (_) { return false; }
  return false;
}
// T170 (12 Dec), target_invented:
//  - a granted trigger 'Whenever this creature deals [combat] damage to a player / an opponent, that player …' (an Aura's or a
//    spell's / loyalty ability's quoted ability: Helm of the Ghastlord, Driven // Despair, Vraska, Scheming Gorgon): the granted
//    ability is a triggered ability once it is on the creature (read/grant_ability.js st.kind 'grant_trigger'), and "that
//    player" is the player its event names, as rf1 reads for a printed trigger. Only when the quoted head is that damage event
//    and the effect's clause names that player (no each / chosen player).
//  - "<each opponent / that player> faces a villainous choice — A, or B" (701.56; read/modal.js form 'villain'): each player
//    facing it chooses as it resolves and is "that player" / "that opponent" in the option (effects.js modal 'villain'); never
//    a target (Missy, Dr. Eggman). Only when the reader reads the modal as 'villain'.
//  Proven: scripts/sim-part-t170-test.js (three seats: only the damaged / facing player discards, takes the damage, loses).
const GRANT_DMG_HEAD = /^(?:when|whenever) (?:this creature|enchanted creature|equipped creature|it) deals (?:combat )?damage to (?:a player|an opponent)\b,\s*(.*)$/;
function grantedEventPlayer(e, a) {
  for (const gr of deep(a.effects || [])) {
    if (!gr || gr.op !== 'grant_ability' || !gr.granted || gr.granted.kind !== 'triggered' || !deep(gr.sub || []).includes(e)) continue;
    const m = GRANT_DMG_HEAD.exec(String(gr.text || '').toLowerCase().trim());
    if (m && /^(?:that player|they)\b/.test(m[1]) && !/\beach (?:opponent|player)\b|\bchooses? (?:an? )?(?:opponent|player)\b|\btarget\b/.test(m[1])) return true;
  }
  return false;
}
const RMOD = require(path.join(ROOT, 'engine2', 'sim', 'read', 'modal'));
function villainFace(e, a) {
  try {
    const b = JSON.parse(JSON.stringify(a));
    return (a.effects || []).some((m, i) => m && m.op === 'modal' && m.modes && (m === e || deep([].concat(...m.modes.options.map(o => [].concat(o)))).includes(e)) && (() => { const rd = RMOD.read(b.effects[i], b, {}); return !!rd && rd.form === 'villain'; })());
  } catch (_) { return false; }
}
// t33 (12 Dec), effect_type: "If you cast a spell this way, you may spend mana as though it were mana of any type to cast it"
// / "mana of any type can be spent to cast those spells" filed as a cost_reduction: read/cost.js reads it as the rider of the
// same ability's play_from_zone permission (rd.anyMana; Game#spendAnyFor at cast time, 609.4b), not a cut. Only when that
// permission reads (no unread) and says anyMana. Proven: scripts/fixtures/parts/play_from_zone.json (Brainstealer Dragon,
// Outrageous Robbery, Rakdos, the Muscle: the opponent's exiled Serra Angel cast with red or black mana only).
const RPFZ = require(path.join(ROOT, 'engine2', 'sim', 'read', 'play_from_zone'));
function anyManaRider(e, a) {
  if (!e || e.op !== 'cost_reduction' || !/^(?:and )?(?:(?:if you cast a spell this way, )?you may spend mana as though it were mana of any (?:colou?r|type) to cast (?:it|that spell|them|those spells)|mana of any type can be spent to cast (?:it|that spell|them|those spells))\.?$/i.test(String(e.text || '').trim())) return false;
  try { const b = JSON.parse(JSON.stringify(a)), pz = []; const walk = l => { for (const x of l || []) { if (!x) continue; if (x.op === 'play_from_zone') pz.push(x); if (x.sub) walk(x.sub); } }; walk(b.effects);
    return pz.some(x => { const rd = RPFZ.read(x, b, {}); return !!rd && !rd.unread && rd.anyMana; }); } catch (_) { return false; }
}
// T202, effect_type: "You may spend mana as though it were mana of any color to cast planeswalker spells." (Oath of Nissa) filed
// as a cost_reduction: read/cost.js reads it as a spend permission (rd.by 'spend_any': Game#spendAnyFor at cast time, 609.4b),
// not a cut. Only that whole sentence on a static ability and that reading. Proven: scripts/sim-part-t202-test.js (three seats:
// Liliana of the Veil cast with green mana only, a creature not; another player's planeswalker not).
// T326 day A, effect_type: a target tax the card grants in quotes ('Creatures and enchantments you control have "Spells your
// opponents cast that target this permanent cost {1} more to cast."', Callaphe): the words are inside the quote the check strips.
// Game#targetCostRecs reads the grant's sub (read/cost.js scope 'target'). Proven: scripts/sim-part-t213-test.js (Callaphe row).
function grantedTargetTax(e, a) {
  if (!e || e.op !== 'cost_increase') return false;
  const gr = deep((a && a.effects) || []).find(x => x && x.op === 'grant_ability' && deep([].concat(x.sub || [])).includes(e));
  return !!gr && /\bspells your opponents cast that target this (?:permanent|creature) cost \{\d+\} more to cast\b/i.test(String(gr.text || '') + ' ' + String(a.text || ''));
}
function spendAnyStatic(e, a) {
  if (!e || e.op !== 'cost_reduction' || !a || a.kind !== 'static' || !/^you may spend mana as though it were mana of any colou?r to cast [a-z ]+ spells\.?$/i.test(String(e.text || '').trim())) return false;
  try { const b = JSON.parse(JSON.stringify(a)), x = b.effects[(a.effects || []).indexOf(e)]; const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'cost')).read(x, b, {}); return !!rd && !rd.unread && rd.by === 'spend_any' && !!rd.spend && rd.spend.who === 'you'; } catch (_) { return false; }
}
function pfzOwnerExiled(e, a) {   // (a copy: reading the clone never caches on the card's own effect)
  try { const b = JSON.parse(JSON.stringify(a)), i = (a.effects || []).indexOf(e), x = i >= 0 ? b.effects[i] : JSON.parse(JSON.stringify(e));
    const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'play_from_zone')).read(x, b, {}); return !!rd && !rd.unread && rd.pool === 'owner_exiled_with'; } catch (_) { return false; }
}
function ctExiledOwner(e, a) {
  try { const b = JSON.parse(JSON.stringify(a)), i = (a.effects || []).indexOf(e), x = i >= 0 ? b.effects[i] : JSON.parse(JSON.stringify(e));
    const rd = RCT.read(x, b, {}); return !!rd && !rd.unread && rd.who === 'exiled_owner'; } catch (_) { return false; }
}
// t14 (11 Dec), effect_lost: "This land becomes a 1/1 Phyrexian Blinkmoth artifact creature with flying and infect until end
// of turn. It's still a land." filed as a set_pt alone: read/change_type.js reads the set_pt in its "becomes" sentence, whole
// (types, subtypes, keywords, size: rd.form 'shape' with sp.types). Only when that reading names the card types the words
// add. Proven: scripts/fixtures/parts/change_type.json (Inkmoth Nexus, Celestial Colonnade, Mutavault: types, subtypes,
// keywords until end of turn, gone after cleanup).
const RCTY = require(path.join(ROOT, 'engine2', 'sim', 'read', 'change_type'));
function ctShape(all, a) {
  try { const b = JSON.parse(JSON.stringify(a));
    return (b.effects || []).some(e => e && e.op === 'set_pt' && (() => { const rd = RCTY.read(e, b, {}); const ty = rd && rd.sp && rd.sp.types; return !!rd && !rd.unread && rd.form === 'shape' && !!ty && [].concat(ty.add || [], ty.set || []).includes('creature'); })()); } catch (_) { return false; }
}
// t14 (11 Dec), effect_type: an effect of a GRANTED ability ("All Slivers have \"When this permanent enters, destroy target
// artifact or enchantment.\""): its verb is inside the quotes the check strips. Not a misreading when the grant_ability's
// own quoted words say it (the granted ability is grant_ability's part). Proven: scripts/fixtures/parts/who-t14.json
// (Harmonic Sliver, Necrotic Sliver: the granted enters trigger destroys the target, three seats).
function grantedSays(e, a, verb) {
  const inGrant = (es) => (es || []).some(g => g && g.op === 'grant_ability' && Array.isArray(g.sub) && (g.sub.includes(e) || inGrant(g.sub)));
  return inGrant(a && a.effects) && /"[^"]*"|“[^”]*”/.test(String(a.text || '')) && (String(a.text).match(/"[^"]*"|“[^”]*”/g) || []).some(q => verb.test(q.toLowerCase()));
}
// t14 (11 Dec), target_invented: a damage replacement ("If a source would deal damage to an opponent, it deals double that
// damage to that player instead") filed as a damage effect at target_opponent: read/damage.js reads it as rd.form 'replace'
// with a `mod` (to whom, from what, how much; Game#modDamage applies it) and the op never runs on its own (614.1a): its
// target field is never used. Proven: scripts/fixtures/parts/who-t14.json (Fiendish Duo, Twinflame Tyrant, Ojer Axonil:
// three seats, your Shock at one opponent changed, an opponent's Shock at you not).
const RDMG = require(path.join(ROOT, 'engine2', 'sim', 'read', 'damage'));
function damageMod(e, a) {
  if (!a || a.kind !== 'replacement' || !e || e.op !== 'damage' || !(a.effects || []).every(x => x && x.op === 'damage')) return false;
  try { const b = JSON.parse(JSON.stringify(a)), x = b.effects[(a.effects || []).indexOf(e)];
    const rd = RDMG.read(x, b, {}, 'replacement', null, String(a.text || '').toLowerCase(), null, ''); return !!rd && !rd.unread && rd.form === 'replace' && !!rd.mod; } catch (_) { return false; }
}
// t14 (11 Dec), target_invented: "it deals that much damage to the chosen player" with "As this creature enters, choose a
// player" on the card: read/damage.js reads the player as 'chosen' (the player chosen as it entered, Game#_entered; never a
// target: the chosen player with hexproof still takes it). Proven: scripts/fixtures/parts/who-t14.json (Stuffy Doll, person
// and AI; Saskia the Unyielding).
function damageChosen(e, a, face, oracle) {
  if (!e || e.op !== 'damage' || !/\bas (?:this|~|[a-z ,'-]+?) enters(?: the battlefield)?, choose (?:a player|an opponent)\b/.test(String(oracle || '').toLowerCase())) return false;
  try { const b = JSON.parse(JSON.stringify(a)), x = b.effects[(a.effects || []).indexOf(e)];
    const rd = RDMG.read(x, b, { name: face && face.face_name }, 'triggers'); return !!rd && !rd.unread && rd.player === 'chosen'; } catch (_) { return false; }
}
// T126 (12 Dec), target_invented: "deals 1 damage to the player or planeswalker it's / that creature is attacking" (Scorch Spitter,
// Cavalcade of Calamity) filed as damage at target_opponent / target_player: read/damage.js reads the recipient as 'attacked' (what
// the attacking creature was declared to attack, 506.2 / 508.1b: effects.js dmgPlayerRef), never a target. Only in an attack
// trigger, when the reader reads it so. Proven: scripts/sim-part-t126-test.js (three seats: the attacked opponent, not the other,
// through hexproof).
function damageAttacked(e, a, face) {
  if (!e || e.op !== 'damage' || !a || a.kind !== 'triggered' || !a.trigger || a.trigger.event !== 'attack') return false;
  try { const b = JSON.parse(JSON.stringify(a)), x = b.effects[(a.effects || []).indexOf(e)];
    RDMG.parse({ name: face && face.face_name, text: String(a.text || ''), triggers: [{ a: b }] });   // read as cards.js does: by clause
    const rd = x.rd; return !!rd && !rd.unread && rd.player === 'attacked'; } catch (_) { return false; }
}
/** Check one face: { wrong: [{code, detail}], nofield: [{code, detail}] }. */
// D3 (DET): the clause words that say who an effect is done to / by, against target.who (see checkFace).
const WHO_OTHER = /^(?:then\s+)?(that opponent|that player|its owner|its controller|(?:the|that) (?:exiled |sacrificed |destroyed |returned )?(?:card|creature|permanent|spell)'s (?:owner|controller)|the attacking player|(?:the )?defending player|each opponent)\b(?!'s)/;
const WHO_VERB = { draw: /\bdraws?\b/, discard: /\bdiscards?\b/, mill: /\bmills?\b/, lose_life: /\blos(?:e|es)\b[^.]*\blife\b/, gain_life: /\bgains?\b[^.]*\blife\b/, drain: /\blos(?:e|es)\b/, sacrifice_forced: /\bsacrifices?\b/, create_token: /\bcreates?\b|\bmanifests?\b/, put_counter: /\bgets?\b[^.]*\bcounters?\b|\bputs?\b[^.]*\bcounters?\b/, add_mana: /\badds?\b/, search_library: /\bsearch(?:es)?\b/, damage: /\bdeals?\b|\bdamage\b/, reanimate: /\breturns?\b|\bputs?\b/, exile: /\bexiles?\b/, play_from_zone: /\bcast\b|\bplay\b/, untap: /\buntaps?\b/ };
function whoClauses(t) {
  return String(t || '').replace(/\([^)]*\)/g, '').trim().split(/(?<=\.)\s+/)
    .map(x => x.replace(/^(?:when|whenever|at)\b[^,]*,\s*/i, '').replace(/^if\b[^,]*,\s*/i, '').replace(/^[^"]*?:\s+/, '').trim().toLowerCase());
}
function whoOther(e, a, leaves) {
  const who = e.target && e.target.who;
  if (!who || !(who === 'controller' || who === 'you' || who === 'owner')) return null;
  // T326 (Drain Power: "Then that player loses all unspent mana and you add the mana lost this way"): read/add_mana.js drain_lands,
  // that player's lands tapped and the mana yours ("you add"): the data's own who
  if (e.op === 'add_mana' && who === 'you') { try { const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'add_mana')).read(JSON.parse(JSON.stringify(e)), String(a.text || e.text || '')); if (rd && !rd.unread && rd.colours === 'drain_lands') return null; } catch (_) { /* flagged as before */ } }
  const n = leaves.length;
  const words = e.text && n > 1 ? [String(e.text).toLowerCase()] : whoClauses(n === 1 ? (a.text || e.text) : e.text);
  const V = WHO_VERB[e.op];
  for (const c of V ? words.filter(x => V.test(x)) : words) {
    if (/^(?:then\s+)?[a-z' ]+? may (?:have|pay)\b|^(?:then\s+)?[a-z' ]+? chooses\b/.test(c)) continue;   // a choice aside, not the doer
    const m = WHO_OTHER.exec(c);
    if (!m) continue;
    if (who === 'owner' && !/'s owner$/.test(m[1])) continue;                                          // "its owner": the data's owner
    // rf2 (11 Dec): who 'controller' in the data is the controller of the object the ability acts on or the event is about,
    // not the ability's own (effects.js resolveWho 'controller' -> 'that' for an opponent's event; runList thatController for
    // the object just removed / countered: Swords to Plowshares, Beast Within, Swan Song, Wild Growth, Massacre Wurm, ...).
    // So "its controller" / "that creature's controller" agree with it anywhere, and "that player" in a triggered ability.
    if (who === 'controller' && (/(?:^its|'s) controller$/.test(m[1]) || (m[1] === 'that player' && a.kind === 'triggered'))) continue;
    // t14 (11 Dec): "the exiled card's owner creates …" read by read/create_token.js as who 'exiled_owner' (the owner of the card
    // exiled with this permanent; Skyclave Apparition, scripts/fixtures/parts/who-t14.json, three seats). Not when the
    // effect's own words lost the subject (Severance Priest: "where X is …" only, the token goes to its controller).
    if (who === 'owner' && e.op === 'create_token' && /^the exiled card's owner$/.test(m[1]) && ctExiledOwner(e, a)) continue;
    // T326 day C (Spell Queller): "the exiled card's owner may cast that card …" read by read/play_from_zone.js as pool
    // 'owner_exiled_with' (P15d: the owner of the card exiled with the source casts it). Proven: scripts/sim-part-t326-test.js
    if (who === 'owner' && e.op === 'play_from_zone' && /^the exiled card's owner$/.test(m[1]) && pfzOwnerExiled(e, a)) continue;
    // t19 (11 Dec): "the attacking player draws a card" in a trigger on any player's attack (Norn's Decree): who 'controller'
    // is the attack event's player (effects.js side 'controller' -> 'that' for an opponent's attack, you for yours).
    // "… deal combat damage to you, that opponent gets a poison counter": read/put_counter.js players 'source_ctl' (the
    // damage source's controller, damage-events.js evt.sourceCtl). Proven: scripts/fixtures/parts/who-t19.json (three seats).
    if (who === 'controller' && a.kind === 'triggered' && a.trigger && a.trigger.event === 'attack' && m[1] === 'the attacking player') continue;
    // T126: a spell or activated ability with no player target whose earlier sentence targets a permanent or spell: "that player /
    // that opponent" is its controller ("Goad target creature an opponent controls. That player draws a card", Red Death; "Gain
    // control of target nonland permanent an opponent controls. That opponent draws three cards", Rules of Acquisition; "Target
    // creature's controller sacrifices it, then that player creates …", Sarkhan the Mad; "Counter target spell unless its controller
    // pays {1}. That player discards a card", Frightful Delusion). effects.js reads it so: ctx.thatController after a removal or a
    // sacrifice, else thatSeat's targeted permanent's controller (before this ability took it). Only for the ops proven:
    // scripts/sim-part-t126-test.js (three seats: the targeted object's controller, not the other opponent, not you).
    if (who === 'controller' && a.kind !== 'triggered' && /^that (?:player|opponent)$/.test(m[1]) && ['draw', 'discard', 'search_library', 'create_token', 'reveal'].includes(e.op)) {
      const at = (String(a.text || '').toLowerCase().replace(/\([^)]*\)/g, ' ').split(/\n|•/).find(x => x.includes(c.slice(0, 40))) || ''), i = at.indexOf(m[1]);   // (a mode: its own bullet)
      // (the earlier words name that object's controller: "… an opponent controls", "target …'s controller", "its controller")
      const pre = at.slice(0, Math.max(0, i));
      if (i > 0 && !/\btarget (?:player|opponent)\b/.test(at) && /\btarget (?:[a-z,'-]+ ){0,4}?(?:creature|permanent|artifact|enchantment|land|planeswalker|spell)\b/.test(pre) && /\ban opponent controls\b|\btarget [a-z ,'-]*?'s controller\b|\bits controller\b/.test(pre)) continue;
    }
    if (who === 'controller' && e.op === 'put_counter' && /^that (?:opponent|player)$|(?:^its|'s) controller$/.test(m[1]) && pcSourceCtl(e, a)) continue;
    // e3e415 (Spellshift): "Counter target instant or sorcery spell. Its controller reveals cards … until they reveal an instant or sorcery
    // card. That player may cast that card without paying its mana cost.": that player is the countered spell's controller (effects.js
    // ctx.thatController after the counter; the reveal-until casts from that player's library). Proven: scripts/sim-part-trip3-test.js
    // (Spellshift: the opponent reveals down to Shock and casts it free).
    if (who === 'controller' && e.op === 'play_from_zone' && m[1] === 'that player' && /^counter target instant or sorcery spell\. its controller reveals cards from the top of their library until they reveal an instant or sorcery card\. that player may cast that card without paying its mana cost\b/.test(String(a.text || '').toLowerCase().trim())) continue;
    // e3e415 (Swindler's Scheme): "Whenever an opponent casts a spell from their hand, you may reveal the top card of your library. If it
    // shares a card type with that spell, counter that spell and that opponent may cast the revealed card without paying its mana cost.":
    // that opponent is the caster (the event's player). Proven: scripts/sim-part-trip3-test.js (op's Shock countered, op casts my Bolt free).
    if (who === 'controller' && e.op === 'play_from_zone' && m[1] === 'that opponent' && /^whenever an opponent casts a spell from their hand, you may reveal the top card of your library\. if it shares a card type with that spell, counter that spell and that opponent may cast the revealed card without paying its mana cost\.?$/.test(String(a.text || '').toLowerCase().trim())) continue;
    // e3e415 (Land Equilibrium): "If an opponent who controls at least as many lands as you do would put a land onto the battlefield, that
    // player instead puts that land onto the battlefield then sacrifices a land of their choice.": that player is the land's controller
    // (the replacement's event). Proven: scripts/sim-part-trip3-test.js (Land Equilibrium: op plays a third Mountain, sacrifices one).
    if (who === 'controller' && e.op === 'sacrifice_forced' && m[1] === 'that player' && /^if an opponent who controls at least as many lands as you do would put a land onto the battlefield, that player instead puts that land onto the battlefield then sacrifices a land of their choice\.?$/.test(String(a.text || '').toLowerCase().trim())) continue;
    // e3e415 (Meletis Charlatan): "The controller of target instant or sorcery spell copies it. That player may choose new targets for the
    // copy.": that player is the copying controller (read/copy_spell.js). Proven: scripts/sim-part-trip3-test.js (Meletis Charlatan: op
    // copies its own Shock at me).
    if (who === 'controller' && e.op === 'copy_spell' && m[1] === 'that player' && /\bthe controller of target instant or sorcery spell copies it\. that player may choose new targets for the copy\.?$/.test(String(a.text || '').toLowerCase().trim())) continue;
    // c5c34c (Bronze Bombshell): "when a player other than this creature's owner controls it, that player sacrifices it": the
    // controller is that player (a state trigger the data files as a static; read/sacrifice_forced.js 'that' of evt). Proven: scripts/sim-part-c5-test.js (three seats)
    if (who === 'controller' && e.op === 'sacrifice_forced' && m[1] === 'that player' && /^when a player other than (?:this creature|~)'s owner controls it, that player sacrifices it\b/.test(String(a.text || '').toLowerCase())) continue;
    // c5c34c (Tahngarth's Glare): "Look at the top three cards of target player's library, then put them back in any order. That player looks at
    // the top three cards of your library, then puts them back in any order.": who 'you' is the library (yours), the doer that target player
    // (read/reveal.js orders it by that player's pilot). Proven: scripts/sim-part-c5-test.js "Tahngarth's Glare" (that player orders my top three)
    if (who === 'you' && e.op === 'look_at' && m[1] === 'that player' && /\bthat player looks at the top three cards of your library, then puts them back in any order\b/.test(String(a.text || '').toLowerCase())) continue;
    return `"${m[1]} …" but who is ${who} (${e.op}): ${c.slice(0, 90)}`;
  }
  return null;
}
// D8 (DET2, 11 Dec audit: Sentinel of the Eternal Watch, Graveyard Shovel): who chooses, and whose objects.
//   (a) "target <noun> that player controls" / "… they control" bound to ONE player of the ability (the trigger's
//       opponent, the targeted player): the data's filter can only say controller 'opp' and filter.js reads "that player
//       controls" as any opponent's, so at a three-seat table the other opponents' objects are offered too. Not when the
//       words give one target per player ("for each opponent / player, … that player controls": repeat_for_each per_opp).
//   (b) "target player / target opponent / that player exiles / returns / puts a card … from their <zone>": that player
//       chooses (the card is not targeted); the data has no field for the chooser, and the handlers of these ops pick for
//       the ability's controller (Relic of Progenitus: the activator is asked). "Each player / each opponent …" is done
//       seat by seat, each choosing its own (Exhume), and is left out.
const WHO_THAT = /\btarget (?:(?!opponent|player|sacrifices?|the|half)[a-z,'-]+ ){0,4}?(?:creature|permanent|artifact|enchantment|land|planeswalker|card|spell)s? (?:that player|they) controls?\b/;
const WHO_CHOOSER = /^(?:then\s+)?(target player|target opponent|that player)\s+(exiles|returns|puts)\s+(?:a|an|one|two|three|x|up to (?:one|two|three|x)|that many)\s[^.]*?\b(?:from (?:their|his or her) (?:graveyard|hand|library)|they (?:control|own))\b/;
const CHOOSER_OPS = new Set(['exile', 'reanimate', 'return_from_gy', 'bounce', 'tuck', 'put_on_library', 'gain_control', 'mill']);
// t19 (11 Dec): "For any number of opponents, destroy target nonland permanent that player controls" (Windgrace's Judgment):
// read/repeat_for_each.js form 'per_opp' with anyOpps: up to one target among each opponent's own (effects.js, T6). Proven:
// scripts/fixtures/parts/who-t19.json (three seats: one of op's two, op2's one; person asked per opponent; AI seat).
const RRFE = require(path.join(ROOT, 'engine2', 'sim', 'read', 'repeat_for_each'));
function perOppAny(a) {
  try { const b = JSON.parse(JSON.stringify(a)); return (b.effects || []).some(x => { if (x.op !== 'repeat_for_each') return false; const rd = RRFE.read(x, b, {}); return !!rd && !rd.unread && rd.form === 'per_opp' && (rd.anyOpps || /^choose up to one target [a-z ]+ they control\b/i.test(String(rd.subText || ''))); }); } catch (_) { return false; }
}
// (e2, 17 Dec: "for each opponent, choose up to one target creature they control with a rejection counter on it. …" (Tolarian
// Contempt): per_opp, each opponent's own creature (effects.js perOppSubs pred). Proven: scripts/sim-part-e2-test.js, three seats)
// T126: read/filter.js walk marks "that player controls" (thatBound) in every nested list of the ability (a branch's sub:
// "you may sacrifice it. If you do, destroy target creature that player controls", Blind Zealot), not only the top one.
function thatHitsDeep(a) {
  const RF = require('../engine2/sim/read/filter'), out = [];
  const walk = l => { out.push(...RF.thatHits(l, a)); for (const e of l || []) { if (!e || typeof e !== 'object') continue; for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k])); if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk([].concat(o)); } };
  walk(a.effects || []); return out;
}
// trip3 (Strax, Sontaran Nurse): "Choose a player at random. When you do, ~ fights another target creature that player controls.": one
// reading (read/fight.js vs 'random_player'): the player chosen as it resolves, then the target among that player's (the reflexive
// trigger's own pick, 603.12). Proven: scripts/sim-part-trip3-test.js.
function randomFight(e, a) {
  if (!e || e.op !== 'fight') return false;
  const t = String(e.text || '').toLowerCase().trim();
  return /^choose a player at random\. when you do, [^.]+ fights another target creature that player controls\.?$/.test(t);
}
function whoChooses(e, a, leaves) {
  if (randomFight(e, a)) return null;
  // e3e415 (Linessa, Zephyr Mage's grandeur): "Target player returns a creature they control to its owner's hand, then repeats this process
  // for an artifact, an enchantment, and a land.": that player chooses each (read/bounce.js; the AI returns its least valuable). Proven:
  // scripts/sim-part-trip3-test.js (Linessa: op returns its Bears, Juggernaut and Forest, keeps Serra Angel).
  if (e.op === 'bounce' && e.target && e.target.who === 'target_player' && /\btarget player returns a creature they control to its owner'?s hand, then repeats this process for an artifact, an enchantment, and a land\.?$/i.test(String(a.text || '').trim())) return null;
  const own = String(e.text || (leaves.length === 1 ? a.text || '' : '')).toLowerCase();
  const at = String(a.text || '').toLowerCase();
  if (e.target && (e.target.object || e.target.n_targets) && !/^(?:for each (?:opponent|player)|each opponent|each player)\b/.test(own.trim()) && !/\bfor each (?:opponent|player)\b[^.]*\bthat player controls\b/.test(at) && !perOppAny(a)) {
    const m = WHO_THAT.exec(own);
    // RF3: a trigger about the player a creature dealt combat damage to: the target is chosen among that player's objects
    // (read/filter.js thatHits gives the filter a test, effects.js announce / runList bind g.thatBound to the event's
    // player; a damage aim's filter is a copy of it, effects.js aimFits). Not activated abilities or spells.
    // (T326: "whenever equipped creature attacks the monarch, destroy target tapped nonland permanent that player controls", The
    // Spear of Bashenga: the attacked monarch; proven by scripts/sim-part-t326-test.js, the other opponent's permanent is never a choice)
    if (m && a.kind === 'triggered' && a.trigger && (/^(deal_combat_damage|deals_damage|upkeep|draw_step|begin_combat|end_step|precombat_main|postcombat_main|end_combat)$/.test(a.trigger.event) || (a.trigger.event === 'attack' && /\battacks? (?:a player|an opponent|the monarch)\b/i.test(at)) || (a.trigger.event === 'becomes_target' && /\bbecomes? the target of a spell or ability an opponent controls\b/i.test(at))) && (thatHitsDeep(a).includes(e) || /\b(?:that player|they) controls?\b/i.test(String((e.target.object && e.target.object.text) || '')))) return null;   // (in the filter's own text: filter.js reads the same binding)
    // T126: the same for "whenever ~ becomes the target of a spell or ability an opponent controls, … target X that player controls"
    // (Scalelord Reckoner, Black Bolt): effects.js thatOppOf binds the player whose spell or ability it was (aimerOpp: Game#becameTargets
    // entry.caster). Proven: scripts/sim-part-t126-test.js (three seats: the targeting player's permanent, not the other opponent's bigger one).
    // RF3: "target player … target X that player controls" (Yosei): an earlier effect of the ability targets the player;
    // effects.js chosenPlayer binds g.thatBound to that pick as the ability is announced, and thatOppOf to ctx.tpLast after
    if (m && (require('../engine2/sim/read/filter').thatHits(a.effects, a).includes(e) || /\b(?:that player|they) controls?\b/i.test(String((e.target.object && e.target.object.text) || ''))) && (a.effects || []).slice(0, (a.effects || []).indexOf(e)).some(x => x && x.target && /^target_(?:player|opponent)$/.test(x.target.who || ''))) return null;
    // RF3: the same inside a granted trigger ('gains "Whenever this creature deals damage to an opponent, … that player
    // controls"': Arm with Aether, Commando Raid): Game#_damageTriggers / _emit run it with the damaged player bound
    if (m && (a.effects || []).some(g => g && g.op === 'grant_ability' && g.granted && g.granted.kind === 'triggered' && /^(deal_combat_damage|deals_damage)$/.test(g.granted.event || '') && (g === e || (g.sub || []).includes(e)) && /\bdeals? (?:combat )?damage to (?:a player|an opponent)\b/i.test(g.text || '') && (g.sub || []).some(x => x && x.target && x.target.object && /\b(?:that player|they) controls?\b/i.test(String(x.target.object.text || '') + ' ' + (g.text || ''))))) return null;
    // T326 (Mutiny): "target creature an opponent controls deals damage … to another target creature that player controls": read/damage.js
    // aim.srcCtl, the source target's controller's (effects.js dmgAims). Proven: scripts/sim-part-t326-test.js (three seats)
    if (m && e.op === 'damage') { try { const b = JSON.parse(JSON.stringify(a)), x = b.effects[(a.effects || []).indexOf(e)]; RDMG.parse({ text: String(a.text || ''), [{ static: 'statics', triggered: 'triggers', activated: 'activated' }[a.kind] || 'statics']: [{ a: b }] }); const rd = x.rd; if (rd && !rd.unread && rd.aim && rd.aim.srcCtl) return null; } catch (_) { /* flagged below */ } }
    // c5c34c (Garland, Royal Kidnapper): "whenever an opponent becomes the monarch, gain control of target creature that player controls":
    // read/gain_control.js whose 'that', the new monarch's. Proven: scripts/sim-part-c5-test.js (three seats: op2's creature is no choice)
    if (m && e.op === 'gain_control' && a.kind === 'triggered' && /^whenever an opponent becomes the monarch, gain control of target creature that player controls\b/.test(at)) return null;
    // t326 (23 Dec, Keeper of the Dead): "{B}, {T}: Choose target opponent who has at least two fewer creature cards in their graveyard than
    // you do as you activate this ability. Destroy target nonblack creature that player controls.": read/branch.js choose_opp
    // 'gy_cr_fewer2' chooses the opponent as it is activated (effects.js announce ctx.chooseOpp, bound as "that player", g.thatBound).
    // Proven: scripts/sim-part-t326-test.js (Keeper of the Dead: op's Bears destroyed, op2's Hill Giant, not two behind, stays)
    if (m && e.op === 'gain_control' && (a.effects || []).some(x => x && x.op === 'repeat_for_each' && (x.sub || []).includes(e)) && rfeTapSteal(a, null)) return null;   // t326 (Nihiloor: rfeTapSteal)
    if (m && e.op === 'destroy' && a.kind === 'activated' && e.condition && /^choose target opponent who has at least two fewer creature cards in their graveyard than you do as you activate this ability\.?$/i.test(String(e.condition.text || '').trim())) return null;
    if (m) return `"${m[0]}": one player's, but the filter is ${(e.target.object && e.target.object.controller) || 'any'} (every opponent's at a table)`;
  }
  if (CHOOSER_OPS.has(e.op)) {
    const w = whoClauses(e.text || a.text).map(c => WHO_CHOOSER.exec(c)).find(Boolean);   // no words of its own: the ability's clause with that verb
    // RF3: exile's reader names the chooser: "target player exiles a card from their graveyard / hand" (rd.chooser 'owner':
    // that player picks, effects.js) and "target opponent exiles a creature they control" (form 'edict': that player picks)
    if (w && e.op === 'exile' && w[2] === 'exiles') { const rx = (() => { try { const RX = require('../engine2/sim/read/exile'), r = RX.read(JSON.parse(JSON.stringify(e)), a, null);
        if (r && ((r.chooser === 'owner' && (r.form === 'graveyard' || r.form === 'hand')) || r.form === 'edict')) return r;
        // T126: an effect with no words of its own (Graveyard Shovel) is read as cards.js reads it, by the ability's clause
        // (read/exile.js parse: rd.words "target player exiles a card from their graveyard", chooser 'owner')
        const b = JSON.parse(JSON.stringify(a)), i = (a.effects || []).indexOf(e); if (i < 0) return r;
        RX.parse({ [a.kind === 'triggered' ? 'triggers' : a.kind === 'activated' ? 'activated' : 'statics']: [{ a: b }] }); return b.effects[i].rd || r; } catch (_) { return null; } })();
      if (rx && ((rx.chooser === 'owner' && (rx.form === 'graveyard' || rx.form === 'hand')) || rx.form === 'edict')) return null; }
    // RF3: "choose an opponent. That player returns a card from their graveyard" (read/reanimate.js form 'opp_own': the
    // controller chooses the opponent, that player picks the card, effects.js gyReturn)
    // (T326, 18 Dec: Infernal Offering "Choose an opponent. Return a creature card from your graveyard to the battlefield, then
    // that player returns a creature card from their graveyard to the battlefield": the same opp_own read on a reanimate, the
    // chosen opponent picks theirs; scripts/sim-part-t326-test.js, AI and person, under the opponent's own control)
    if (w && e.op === 'reanimate') { const rx = (() => { try { return require('../engine2/sim/read/reanimate').readIn(JSON.parse(JSON.stringify(e)), a, null); } catch (_) { return null; } })();
      if (rx && !rx.unread && rx.form === 'opp_own') return null; }
    if (w && e.op === 'return_from_gy') { const rx = (() => { try { return require('../engine2/sim/read/reanimate').readIn(JSON.parse(JSON.stringify(e)), a, null); } catch (_) { return null; } })();
      if (rx && rx.form === 'opp_own') return null;
      // T126: "target player returns a creature card from their graveyard to their hand" (read/reanimate.js form 'pick', from 'that',
      // who 'target_player', the card not targeted): effects.js gives the choice to that player. Proven: scripts/sim-part-t126-test.js
      // (Obscura Confluence, Donnie & April: three seats, the targeted person is asked, an AI target picks its own card)
      if (rx && rx.form === 'pick' && rx.from === 'that' && rx.who === 'target_player' && !rx.targeted && /^target (?:player|opponent) returns\b/.test(rx.words || '')) return null; }
    // T326 (18 Dec): "Target opponent puts a creature card of their choice from their graveyard onto the battlefield under your
    // control" (Visions of Dread): read/reanimate.js form 'opp_choose', oppChoose 'target'; effects.js asks that player (chooseCards
    // 'gift'). Proven: scripts/sim-part-t326-test.js (three seats, two creature cards: the target opponent gives the weaker one).
    if (w && e.op === 'reanimate') { const rx = (() => { try { return require('../engine2/sim/read/reanimate').readIn(JSON.parse(JSON.stringify(e)), JSON.parse(JSON.stringify(a)), null); } catch (_) { return null; } })();
      if (rx && rx.form === 'opp_choose' && rx.oppChoose === 'target') return null; }
    // RF3: "target opponent puts a card from their hand on top of their library" (read/tuck.js who 'target': that player's
    // hand, that player picks, effects.js tuck)
    // RF3: "that player returns a land they control" on a trigger about a player (read/bounce.js thatPlayer, no target):
    // that player picks from their own side (effects.js: the person is asked; Mana Breach, Overburden, Sunken Hope)
    // (e2, 17 Dec: also who target_player on a combat-damage trigger, "That player returns a permanent they control" (Blizzard
    // Specter): effects.js bounce dmgThat, the damaged player (thatOppOf). Proven: scripts/sim-part-e2-test.js, three seats)
    // (T326, 18 Dec: also who each_player on an upkeep trigger, "At the beginning of each player's upkeep, that player returns a
    // permanent they control" (Blood Clock): effects.js bounce upkThat, the player whose upkeep it is. Proven: sim-part-t326-test.js)
    if (w && e.op === 'bounce' && a.kind === 'triggered' && e.target && (e.target.who === 'controller' || (e.target.who === 'target_player' && a.trigger && /^(?:deal_combat_damage|deals_damage)$/.test(a.trigger.event || '')) || (e.target.who === 'each_player' && a.trigger && a.trigger.event === 'upkeep'))) { const rx = (() => { try { const a2 = JSON.parse(JSON.stringify(a)), i = (a.effects || []).indexOf(e); return require('../engine2/sim/read/bounce').read(i >= 0 ? a2.effects[i] : JSON.parse(JSON.stringify(e)), i >= 0 ? a2 : a, null); } catch (_) { return null; } })();
      if (rx && rx.thatPlayer && !rx.targets) return null; }
    if (w && e.op === 'tuck') { const rx = (() => { try { const a2 = JSON.parse(JSON.stringify(a)), i = (a.effects || []).indexOf(e); return require('../engine2/sim/read/tuck').read(i >= 0 ? a2.effects[i] : JSON.parse(JSON.stringify(e)), i >= 0 ? a2 : a, null); } catch (_) { return null; } })();
      if (rx && rx.form === 'hand' && rx.who === 'target') return null;
      // t326 (23 Dec, Widespread Panic: "Whenever a spell or ability causes its controller to shuffle their library, that player puts a
      // card from their hand on top of their library."): read/tuck.js who 'that', the shuffling player's hand, that player picks
      // (effects.js tuck). Proven: scripts/sim-part-t326-test.js (Widespread Panic: op's Evolving Wilds, op puts its own pick on top)
      if (rx && rx.form === 'hand' && rx.who === 'that' && a.kind === 'triggered' && a.trigger && a.trigger.event === 'shuffles') return null; }
    if (w) return `"${w[1]} ${w[2]} …": that player chooses, the data has no chooser (${e.op}, who ${(e.target && e.target.who) || 'none'})`;
  }
  return null;
}
// D13 (DET4, D4c audit: Raffine, Scheming Seer): "attacking" / "blocking" stored as tapped. A filter with tapped: true and no
// attacking / blocking field whose words say attacking or blocking (and not tapped): filter.js checks f.tapped as well as the
// words, so a vigilance attacker (untapped) is left out and any tapped creature passes the field. Not for untap (an untapped
// attacker needs no untapping).
function attackAsTapped(e, a) {
  if (!e || e.op === 'untap') return null;
  const fs = [['target', e.target && e.target.object], ['count', e.n && e.n.of]];
  for (const [where, f] of fs) {
    if (!f || typeof f !== 'object' || f.tapped !== true || f.attacking != null || f.blocking != null) continue;
    if (require('../engine2/sim/read/filter').combatWord(f, e, a)) continue;   // P31j: read as combat (f.rdCombat), not tapped
    const words = String(f.text || '') || String(e.text || a.text || '');
    const m = /\b(attacking|blocking)\b/i.exec(words);
    if (m && !/\btapped\b/i.test(words)) return `"${m[1]}" but the ${where} filter has tapped: true and no ${m[1]} field (${e.op}): ${words.slice(0, 80)}`;
  }
  return null;
}
const TATK = require('../engine2/sim/read/trigger_attack');
function checkFace(face, oracle, kwNames) {
  const wrong = [], nofield = []; let effects = 0, worded = 0;
  // e3e415 (23 Dec): an Unfinity sticker sheet (type line "Stickers") and an Attraction card have no abilities the engine runs (cards.js
  // stickerSheet / attractionCard: no sticker is put, no Attraction deck is brought, 717.2), so what their data says of those abilities
  // plays no part: nothing to compare. Proven: scripts/sim-part-trip3-test.js (sticker sheets; Attractions: no abilities, never cast).
  { const ty = face && face.types; if (ty && ((Array.isArray(ty.card) && ty.card.length === 1 && String(ty.card[0]).toLowerCase() === 'stickers') || (Array.isArray(ty.sub) && ty.sub.some(x => String(x).toLowerCase() === 'attraction')))) return { wrong, nofield, effects, worded }; }
  let cur = null; // the effect being read: each WRONG flag carries it (non-enumerable) for scripts/semantics-backfill-reading.js
  const W = (code, detail) => { const w = { code, detail: String(detail).slice(0, 200) }; Object.defineProperty(w, 'effect', { value: cur }); wrong.push(w); };
  const NF = (code, detail) => nofield.push({ code, detail: String(detail).slice(0, 120) });
  const blobParts = [];
  const abilities = Array.isArray(face.abilities) ? face.abilities : [];
  for (const a of abilities) {
    if (!a) continue;
    blobParts.push(a.text || '');
    if (a.cost_text) blobParts.push(a.cost_text);
    if (a.cost && typeof a.cost === 'object') blobParts.push([a.cost.mana, a.cost.other].filter(x => typeof x === 'string').join(', '));
    const all = deep(a.effects);
    for (const e of all) { blobParts.push(e.text || ''); if (e.condition && e.condition.text) blobParts.push(e.condition.text); if (e.token && e.token.abilities_text) blobParts.push(e.token.abilities_text); }
    const leaves = all.filter(e => !CONTAINERS.has(e.op));
    const atext = String(a.text || '');
    // RF3: an attack trigger the engine's reader (read/trigger_attack.js) leaves unread never triggers in play (Game#_emit skips
    // it): the card is not verified while its trigger is not read (a head naming two events is trigger_half's)
    // (T326 Savior of Ollenbock: "whenever this creature trains" needs the card's keywords: read/trigger_attack.js trains)
    if (a.kind === 'triggered' && a.trigger && TATK.EVENTS.has(a.trigger.event)) { let rd = null; try { const hh = headlessHalf(a, abilities); rd = TATK.read({ a: Object.assign(JSON.parse(JSON.stringify(a)), hh ? { text: hh } : {}) }, { name: face.face_name || face.name || '', keywords: new Set((kwNames || []).concat((face.keywords || []).map(k => k && k.name)).filter(Boolean).map(k => String(k).toLowerCase())) }); } catch (_) {}
      if (rd && !rd.kw && !rd.legacy && rd.unread && !/\battacks? or (?:becomes|blocks|is)\b/.test(rd.unread)) W('trigger_unread', `attack trigger not read: ${String(rd.unread).slice(0, 120)}`); }
    const textUses = new Map(); for (const e of all) if (e.text) textUses.set(e.text, (textUses.get(e.text) || 0) + 1);

    for (const e of all) {
      cur = e;
      // the words this effect is read from: its own, else its ability's when it is the ability's only effect
      const own = e.text ? String(e.text) : (leaves.length === 1 && !CONTAINERS.has(e.op) && all.length === 1 ? atext : '');
      const t = unquote(own), tl = t.toLowerCase();
      if (!CONTAINERS.has(e.op)) { effects++; if (t) worded++; }

      if (e.op === 'modal' && e.modes && Array.isArray(e.modes.options)) {
        const src = unquote(e.text || atext);
        const bullets = (src.match(/•/g) || []).length;
        if (bullets && bullets !== e.modes.options.length) W('modes_count', `${bullets} bullets, ${e.modes.options.length} modes in the data: ${src.slice(0, 90)}`);
        const head = src.split('•')[0].toLowerCase();
        const up = /choose up to (one|two|three|four)\b/.exec(head);
        if (up) NF('modes_up_to', head.trim().slice(-60));
        let want = null;
        if (up) want = num(up[1]);
        else if (/\binstead\b/.test(head) && /choose (?:one or more|any number|both)/.test(head)) NF('modes_instead', head.trim().slice(-60)); // "if this spell was kicked, choose any number instead"
        else if (/choose one or both/.test(head)) want = 2;
        else if (/choose (one or more|any number)/.test(head)) want = e.modes.options.length;
        else if (!/\binstead\b/.test(head)) { const m = /choose (one|two|three|four)\b(?! or)/.exec(head); if (m) want = num(m[1]); }
        if (want != null && bullets && e.modes.choose !== want) W('modes_choose', `"${head.trim().slice(-50)}" but choose is ${e.modes.choose}`);
        continue;
      }
      if (!t && !CONTAINERS.has(e.op)) { const wc = whoChooses(e, a, leaves); if (wc) W('who_chooses', wc); }   // D8: an effect with no words of its own (Graveyard Shovel)
      if (!t && !CONTAINERS.has(e.op)) { const at = attackAsTapped(e, a); if (at) W('attack_as_tapped', at); }   // D13: no words of its own (Raffine's connive target)
      if (!t || CONTAINERS.has(e.op)) continue;
      // words shared by several effects describe more than this one; an ability's words also describe its trigger and cost
      const shared = !!e.text && textUses.get(e.text) > 1, ownWords = !!e.text && !shared;

      // P37: a "you may" the shared reader engine2/sim/read/optional.js reads (who decides, what it gates) has its field there
      if (/\byou may\b/.test(tl)) { const m = OPTIONAL.read(e, a); if (!m || m.unread) NF('optional', (/\byou may [a-z ]{0,40}/.exec(tl) || [''])[0]); }
      const tg = e.target || null, f = (tg && tg.object) || null;
      if (f && f.text) NF('filter_text', String(f.text).toLowerCase().trim());

      // targets
      const multi = new RegExp('\\b(up to )?' + NUM + ' (?:other |another )?target\\b').exec(tl);
      const anyTarget = /\btarget\b/.test(tl);
      if (multi && tg && twoObjects(tl)) NF('two_objects', multi[0]); // "target creature you control fights up to one target creature": two counts, one field
      else if (multi && tg && tree(e).length > 1 && tree(e).slice(1).some(x => x.target && (x.target.n_targets || 1) === (num(multi[2]) || 1) && !!x.target.up_to === !!multi[1])) { /* a nested effect's target holds it */ }
      else if (multi && tg) {
        const n = num(multi[2]);
        const have = tg.n_targets == null ? 1 : tg.n_targets;
        if (typeof n === 'number' && n > 1 && have !== n) W('targets_count', `"${multi[0]}" but n_targets is ${tg.n_targets == null ? 'not set' : tg.n_targets}: ${t.slice(0, 80)}`);
        if (multi[1] && !tg.up_to) W('targets_count', `"${multi[0]}" but up_to is not set: ${t.slice(0, 80)}`);
      }
      const tlBare = tl.replace(AMOUNT_TARGET, ' ');
      if (anyTarget && !/\btarget\b/.test(tlBare)) NF('target_in_amount', (tl.match(AMOUNT_TARGET) || [''])[0].slice(0, 60));
      else if (anyTarget && !tree(e).some(targets) && CHOSEN_TARGET.test(tl)) NF('target_aside', (CHOSEN_TARGET.exec(tl) || [''])[0].slice(0, 60));
      else if (anyTarget && !tree(e).some(targets) && (!f || f.all) && twoObjects(tl)) NF('two_objects', 'target and ' + (/\b(?:each|all)\b[^.,;]{0,40}/.exec(tl) || [''])[0]);
      else if (anyTarget && e.op !== 'grant_keyword' && !shared && !/\b(that|the|those|chosen|each|new|other|its) targets?\b/.test(tl) && !/\btargets\b|'s target\b/.test(tl)) {
        if (!tree(e).some(targets)) W('target_lost', `the words target something, the data ${tg ? (f && f.all ? 'applies to all' : 'has no target object') : 'has no target'}: ${t.slice(0, 90)}`);
      }

      // who the effect is done to
      if (['draw', 'discard', 'mill', 'lose_life', 'gain_life', 'sacrifice_forced'].includes(e.op)) {
        const m = /^(?:then )?(each opponent|each player|target opponent|target player)\b(?! may| who| chooses| on your team)/.exec(tl.trim());
        if (m && !shared) {
          const want = m[1].replace(' ', '_'), got = (tg && tg.who) || 'you';
          if (got !== want) W('who', `"${m[1]} …" but who is ${got}: ${t.slice(0, 80)}`);
        }
      }

      // D3 (DET): who gets it. The clause that does this effect names a player other than the ability's own ("that opponent gets a
      // poison counter", "the exiled card's owner creates …", "its controller adds …") and the data's who is the ability's
      // controller ('controller' / 'you', or 'owner' for another card's owner): the engine gives it to the wrong player.
      { const ow = whoOther(e, a, leaves); if (ow) W('who_other', ow); }
      { const wc = whoChooses(e, a, leaves); if (wc) W('who_chooses', wc); }   // D8
      { const at = attackAsTapped(e, a); if (at) W('attack_as_tapped', at); }   // D13
      // whose permanents
      if (f && ownWords && !/\b(whenever|when|if|for each|as long as|unless|where x)\b/.test(tl)) {
        const m = /\b(?:target|each|all)\b[^.,;:]{0,60}?\b(you control|you don't control|an opponent controls|your opponents control|opponents control)\b/.exec(tl);
        const kinds = new Set((tl.match(/you don't control|an opponent controls|your opponents control|opponents control|you control/g) || []).map(x => x === 'you control' ? 'you' : 'opp'));
        const ctx = m ? tl.slice(Math.max(0, m.index - 30), m.index + m[0].length) : '';
        if (m && kinds.size === 1 && /\b(?:number of|for each|equal to)\b/.test(ctx)) { /* the phrase counts things; it does not choose them */ }
        else if (m && kinds.size === 1) {
          const want = [...kinds][0], got = f.controller || null;
          const held = tree(e).some(x => { const xf = x.target && x.target.object; return xf && (xf.controller === want || (want === 'you' && x.target.who === 'you') || (xf.text && String(xf.text).toLowerCase().includes(m[1]))); });
          if (held) { /* the filter holds it (a nested effect's, the "you" player's, or the filter's own words) */ }
          else if (twoObjects(tl)) NF('two_objects', m[0].slice(0, 60));
          else if (got && got !== 'any' && got !== want) W('controller', `"${m[1]}" but the filter's controller is ${got}: ${t.slice(0, 80)}`);
          else if (!got || got === 'any') W('controller', `"${m[1]}" but the filter has no controller: ${t.slice(0, 80)}`);
        }
      }

      // how many / how much
      const AMOUNT = {
        draw: new RegExp('\\bdraws? ' + NUM + ' (?:additional )?cards?\\b'), mill: new RegExp('\\bmills? ' + NUM + ' cards?\\b'),
        scry: new RegExp('\\bscry ' + NUM + '\\b'), surveil: new RegExp('\\bsurveil ' + NUM + '\\b'),
        gain_life: new RegExp('\\bgains? ' + NUM + ' life\\b'), lose_life: new RegExp('\\bloses? ' + NUM + ' life\\b'),
        damage: new RegExp('\\bdeals? ' + NUM + ' damage\\b'), discard: new RegExp('\\bdiscards? ' + NUM + ' cards?\\b'),
        create_token: new RegExp('\\bcreates? ' + NUM + ' (?!number)'),
      }[e.op];
      if (AMOUNT) {
        const hits = tl.match(new RegExp(AMOUNT.source, 'g')) || [];
        const m = AMOUNT.exec(tl);
        // words that are not this effect's amount: a keyword's reminder (connive, cumulative upkeep), a repeated process,
        // or "each X deals 1 damage" (the data may count the sources)
        const notAmount = /\bconnive|\bcumulative upkeep|\brepeats? this process|^each [^.]*? deals? /.test(tl);
        if (m && hits.length === 1 && !shared && !notAmount && !(e.op === 'create_token' && /\bx\/x\b/.test(tl))) {
          const want = num(m[1]), n = e.n || null;
          const fixed = n && n.kind === 'fixed' ? n.value : (n == null ? 1 : null);
          if (typeof want === 'number' && fixed != null && fixed !== want) W('amount', `"${m[0]}" but n is ${n ? n.value : 'not set (one)'}: ${t.slice(0, 80)}`);
          else if (typeof want === 'number' && n && n.kind !== 'fixed' && !/\bfor each\b|\bequal to\b|\bplus\b|\btimes\b|\bthat many\b|\btwice\b/.test(tl + ' ' + String(n.formula || '').toLowerCase()) && !new RegExp('\\bfor each [^.]*, ' + m[0].trim()).test(atext.toLowerCase())) W('amount', `"${m[0]}" but n is not a fixed number (${n.kind}): ${t.slice(0, 80)}`);
          else if (want === 'X' && n && n.kind === 'fixed') W('amount', `"${m[0]}" but n is fixed at ${n.value}: ${t.slice(0, 80)}`);
        }
      }
      if (e.op === 'pump' && e.pump) {
        const hits = tl.match(/gets? [+-](?:\d+|x)\/[+-](?:\d+|x)/g) || [];
        const m = /gets? ([+-]\d+)\/([+-]\d+)/.exec(tl);
        if (m && hits.length === 1 && (+m[1] !== e.pump.p || +m[2] !== e.pump.t)) W('pump', `"${m[0]}" but pump is ${e.pump.p}/${e.pump.t}`);
      }

      // how long
      const durs = new Set(tree(e).map(x => x.duration).filter(Boolean));
      // "until end of turn" that is not this effect's: a choice of ends ("or until any player rolls a 1, whichever comes
      // first"), a payment's window ("may pay {2} ... to ignore this effect until end of turn")
      const otherEnd = /\bor until\b|whichever comes first|\bpay\b[^.]*\buntil end of turn/.test(tl);
      if (e.duration) {
        if (/until end of turn/.test(tl) && !shared && !otherEnd && !/until your next turn|for as long as|as long as/.test(tl) && !durs.has('eot')) W('duration', `"until end of turn" but duration is ${e.duration}: ${t.slice(0, 80)}`);
        if (/until your next turn/.test(tl) && !durs.has('until_your_next_turn') && !(/until end of turn/.test(tl) && durs.has('eot'))) W('duration', `"until your next turn" but duration is ${e.duration}: ${t.slice(0, 80)}`);
      } else if (/until your next turn/.test(tl) && ['pump', 'grant_keyword', 'grant_ability', 'gain_control', 'restriction', 'set_pt'].includes(e.op)) W('duration', `"until your next turn" but no duration: ${t.slice(0, 80)}`);
    }
  }
  // ability-level readings (P42 audit, docs in the head comment): the effect type, the trigger event, a target the words
  // never name, a half of the trigger or of the effect that the data lost
  for (const a of abilities) {
    if (!a || !Array.isArray(a.effects)) continue;
    const at = unquote(String(a.text || '')).replace(/\([^)]*\)/g, ' '), al = at.toLowerCase();
    if (!al.trim()) continue;
    const all = deep(a.effects);
    cur = null;
    const kwLine = (kwNames || []).concat((face.keywords || []).map(k => k && k.name)).filter(Boolean).some(k => al.trim().startsWith(String(k).toLowerCase()));
    // the effect type: an op whose verb the words never say
    for (const e of all) {
      cur = e;
      if (e.op === 'draw' && !kwLine && !/\bdraws?\b|\bdrawn\b|\bconniv|\bcycl/.test(al) && /\binto (?:your|their|its owner's) hand\b/.test(al) && !drawMoves(e, a, face, oracle)) W('effect_type', `draw, but the words put cards into a hand without drawing: ${at.trim().slice(0, 90)}`);
      if (e.op === 'play_from_zone' && freeFromCondition(e, a, face, oracle)) W('free_conditional', `a permission read as free (without paying its mana cost) whose own words do not say so; the ability's "without paying" is conditional: ${at.trim().slice(0, 90)}`);
      // (T326 day B: "Put target face-up exiled card into its owner's graveyard" read by read/destroy.js as 'exiled_to_gy': Pull from Eternity)
      const exToGy = e.op === 'destroy' && (() => { try { const r = require('../engine2/sim/read/destroy').read(JSON.parse(JSON.stringify(e)), a, null); return !!r && !r.unread && (r.form === 'exiled_to_gy' || r.form === 'linked_to_gy'); } catch (_) { return false; } })();   // (e2 18 Dec: 'linked_to_gy', "target card with mana value X exiled with this creature": Bronzebeak Foragers, proven in scripts/sim-part-t326-test.js)
      // trip3 (21 Dec, Nevinyrral, Urborg Tyrant): the data splits "When ~ dies, you may pay {1}. When you do, destroy all …" into the
      // pay (its branch holding the destroy) and a record "When you do, destroy all …" right after it: the destroy's words are that
      // next record's, and the engine plays one trigger (pay, then one destroy). Proven: scripts/sim-part-trip3-test.js (Nevinyrral
      // with and without {1}: one destroy or none).
      const nextSays = verb => { const nx = abilities[abilities.indexOf(a) + 1]; return /^you may pay (?:\{[^}]+\})+\.?$/i.test(at.replace(/^when [^,]+, /i, '').trim()) && !!nx && verb.test(String(nx.text || '').toLowerCase()) && /^when you do, /i.test(String(nx.text || '').trim()); };
      if (e.op === 'destroy' && !exToGy && !/\bdestroy/.test(al) && !grantedSays(e, a, /\bdestroy/) && !kwLine && !nextSays(/\bdestroy/)) W('effect_type', `destroy, but the words never destroy: ${at.trim().slice(0, 90)}`);
      if ((e.op === 'cost_reduction' || e.op === 'cost_increase') && a.kind === 'activated' && /\bthis ability costs\b/.test(al) && !(e.op === 'cost_reduction' && RA.cutOf(a.text)) && !(e.op === 'cost_increase' && RA.moreOf(a.text) && !RA.moreOf(a.text).unread)) W('effect_type', `${e.op} as an effect of the ability whose own cost it changes: ${at.trim().slice(0, 90)}`);
      // (T326 day C, The Dominion Bracelet: a granted ability's own "This ability costs {X} less to activate" inside the quotes this
      // check drops: read/activated.js T42 { power }, proven in scripts/sim-part-turn-control-test.js)
      if ((e.op === 'cost_reduction' || e.op === 'cost_increase') && !anyManaRider(e, a) && !grantedTickReduction(e, a) && !spendAnyStatic(e, a) && !grantedTargetTax(e, a) && !(/\bcosts? \{[0-9x]+\} (?:less|more) to cast\b/i.test(String(e.text || '')) && String(a.text || '').toLowerCase().includes('"' + String(e.text || '').toLowerCase().replace(/\.$/, '')))   /* c5c34c (Saheeli, Filigree Master: an emblem's quoted cost line, its own effect) */ && !(e.op === 'cost_reduction' && /\bthis ability costs \{x\} less to activate\b/i.test(String(e.text || '')) && /"[^"]*\bthis ability costs \{x\} less to activate\b/i.test(String(a.text || ''))) && !/\bcosts?\b|\bless\b|\bmore\b|\baffinity\b|\bconvoke\b|\bimprovise\b|\bdelve\b|\bundaunted\b|\bpays?\b|\bkicker\b|\bentwine\b|\bescalate\b|\bbuyback\b|\boffering\b/.test(al)) W('effect_type', `${e.op}, but the words change no cost: ${at.trim().slice(0, 90)}`);
    }
    cur = a.effects[0] || null;
    // D7 (DET2, 11 Dec audit: Ancient Bronze Dragon): "… When you do, <… target …>" is a reflexive trigger (603.12), its target
    // chosen after the action; with no "when you do" branch in the data (read/branch.js isReflexive) the target is chosen as the
    // ability goes on the stack and the effect runs whether or not the action was done. Exert ("you may exert …") is Game#_exertGate's.
    { const rm = /\bwhen (?:you|they|that player) (?:do|does)\b,?\s*([^.]*)/.exec(al);
      // RF3: the engine also plays as a reflexive trigger an effect (not a branch) whose condition is "When you do", a condition
      // "you may pay {N}. When you do" (RB.reflexPay: mana and life, paid first) and, with no condition at all, the split
      // RB.reflexSplit reads from the verbs on both sides (effects.js reflexLeaf; Game#targetsAvailable)
      // (X paid this way bounds the trigger's amounts; an X inside a target's words ("card with mana value X": Halo Forager) is not
      // read into the target filter, so that form stays flagged)
      const rfx = all.some(x => x.condition && (RB.isReflexive(x.condition) || (RB.reflexPayEff(x, a) && !(RB.reflexPayEff(x, a).x && /\btarget\b[^.]*\b(?:mana value|power|toughness) x\b/.test(al) && !mvXCast(x, a, face))))) || all.some(x => !!RB.reflexAct(x)) || RB.reflexSplit(a) > 0 || rfeWhenDo(a, face) || RB.reflexCost(a) || !!RB.joinWhenYouDoAt(abilities, abilities.indexOf(a)) || all.some(x => x.op === 'branch' && x.condition && (() => { const r = RB.read(x.condition); return !!r && r.k === 'kwact' && r.when; })()) || (/\bwhen you do, choose up to one target [a-z ]*card exiled this way\b/.test(al) && all.some((x, i) => { if (i === 0 || !x || x.op !== 'clone' || (a.effects || [])[i] !== x) return false; try { const b = JSON.parse(JSON.stringify(a)); const rd = require(path.join(ROOT, 'engine2', 'sim', 'read', 'clone')).read(b.effects[i], b, {}); return !!rd && !rd.unread && rd.exiledThisWay === true; } catch (_) { return false; } }));   // (T202: Espers to Magicite: the only cards it can choose are the ones the action exiled, picked from them on resolution: read/clone.js exiledThisWay; scripts/sim-part-t202-test.js)   // (T202: a keyword-like action in the branch's condition, "you may sacrifice an artifact or creature. When you do": effects.js asks, does it (kwaction.js), then queues the reflexive trigger; scripts/sim-part-t202-test.js)   // (T126: cards.js joins a "When you do" filed as its own trigger to the one before)
      // T326 (17 Dec, Back for More "Return target creature card … When you do, it fights up to one target creature you don't
      // control"): read/reanimate.js whenFight; effects.js reanimate runs the data's fight sub only when a card came back, its
      // target picked as it resolves. Read on a JSON copy. Proven: scripts/sim-part-t326-test.js (removed in response: no fight).
      const rfxFight = all.some(x => { if (!x || x.op !== 'reanimate' || !(x.sub || []).some(y => y && y.op === 'fight')) return false; try { const b = JSON.parse(JSON.stringify(a)), i = (a.effects || []).indexOf(x); if (i < 0) return false; const r = require(path.join(ROOT, 'engine2', 'sim', 'read', 'reanimate')).read(b.effects[i], b, {}); return !!r && !r.unread && r.whenFight === true; } catch (_) { return false; } });
      // e2 (17 Dec): two shapes cards.js / read/branch.js rebuild into the reflexive branch the engine plays (603.12): the one effect
      // whose own words begin "you may pay {N}. When you do, …" (cards.js payWhenBranch: Weapons Vendor), and a branch whose
      // condition is only the action ("you may blight 1") while the ability's words go on ". When you do," (read/branch.js
      // actWhen: Warren Torchmaster). Read on JSON copies. Proven: scripts/sim-part-e2-test.js (the target chosen after the action).
      const rfxBuilt = all.some(x => x && x.op !== 'branch' && !x.condition && /^you may pay ((?:\{[^}]+\})+)\. when you do, /i.test(String(x.text || '').trim()) && !/\{x\}/i.test(String(x.text || '').split('.')[0]))
        || all.some(x => { if (!x || x.op !== 'branch') return false; try { const c = JSON.parse(JSON.stringify(x)); return RB.actWhen(c, a) && !!RB.reflexAct(c); } catch (_) { return false; } });
      // T326 (18 Dec, Blood Spatter Analysis "Then sacrifice it if it has five or more bloodstain counters on it. When you do, return
      // target creature card …"): read/branch.js subReflex marks the branch's "When you do," step the action's reflexive trigger
      // (effects.js runList queues it after the sacrifice, its target chosen then). Read on a JSON copy. Proven: sim-part-t326-test.js
      // trip3 (20 Dec, Hawkeye, Master Marksman: "you may pay {1} up to three times. When you do, choose up to that many —" filed as the
      // modal itself): read/modal.js paysOwn; effects.js pays as it resolves, then queues the reflexive step with the modes, their
      // targets chosen then (603.12). Proven: scripts/sim-part-trip3-test.js (paid, then the Net target chosen) and sim-part-t326-test.js.
      const rfxPays = all.some(x => { if (!x || x.op !== 'modal' || !/\byou may pay (?:\{[^}]+\})+ up to (?:two|three|four|five) times\. when you do, choose up to that many\b/i.test(String(x.text || ''))) return false;
        try { const c = JSON.parse(JSON.stringify(x)); const r = require(path.join(ROOT, 'engine2', 'sim', 'read', 'modal')).of(c, String(a.text || ''), { name: face && face.face_name }); return !!r && !!r.paysOwn; } catch (_) { return false; } });
      const rfxSub = (() => { try { return RB.subReflex(JSON.parse(JSON.stringify(a.effects || []))) > 0; } catch (_) { return false; } })();
      // trip3 (20 Dec, Slight Malfunction: "Roll a six-sided die. When you do, … deals 1 damage to each of up to X target creatures, where
      // X is the result."): the step's condition (read/branch.js roll_reflex) is false while the spell is announced, so no target is
      // chosen then; effects.js runList rolls as the step comes up and its targets are chosen after the roll (603.12). Proven:
      // scripts/sim-part-trip3-test.js (Slight Malfunction: rolled 2, then the targets).
      const rfxRoll = all.some(x => { if (!x || x.op === 'branch' || !x.condition) return false; try { return RB.kindOf(JSON.parse(JSON.stringify(x.condition))) === 'roll_reflex'; } catch (_) { return false; } });
      // trip3 (21 Dec, Grishnákh, Brash Instigator: "When Grishnákh enters, amass Orcs 2. When you do, until end of turn, gain control of
      // target nonlegendary creature an opponent controls with power less than or equal to the amassed Army's power."): the amass is not
      // optional, so the reflexive trigger always happens; its only tie to the action is the Army's power, which filter.js 'amassed'
      // counts with the amass included (read/keyword.js amass 'amassed'), so the target chosen as the ability goes on the stack is
      // one the reflexive trigger could choose. Proven: scripts/sim-part-trip3-test.js (Grishnákh: the 2-power Bear taken, the 4-power Angel not).
      const rfxAmass = /^when [^,]+ enters, amass [a-z]+ (?:\d+|one|two|three|four|five)\. when you do, [^.]*\bwith power less than or equal to the amassed army'?s power\b/.test(al)
        && all.some(x => x && x.op === 'gain_control');
      // t326 (23 Dec, Nimble Hobbit: "Whenever this creature attacks, you may sacrifice a Food or pay {2}{W}. When you do, tap target creature
      // an opponent controls."): the step's condition (read/branch.js sac_or_pay) is effects.js runList's: asked and paid as the ability
      // resolves, the step's target chosen after (nothing is announced for it). Proven: scripts/sim-part-t326-test.js (Nimble Hobbit: paid
      // {2}{W} then the Giant tapped; a Food sacrificed; nothing to pay: declined, nothing tapped)
      const rfxSacPay = all.some(x => { if (!x || !x.condition) return false; try { return RB.kindOf(JSON.parse(JSON.stringify(x.condition))) === 'sac_or_pay'; } catch (_) { return false; } });
      if (rm && !rfx && !rfxFight && !all.some(x => randomFight(x, a)) && !rfxBuilt && !rfxSub && !rfxPays && !rfxRoll && !rfxAmass && !rfxSacPay && !rfeTapSteal(a, null) && /\btarget\b|\bany target\b/.test(rm[1]) && !/\bexert\b/.test(al) && !all.some(x => x.op === 'branch' && ((x.condition && RB.isReflexive(x.condition)) || /\bwhen (?:you|they|that player) do/i.test(x.text || ''))) && !(a.trigger && a.trigger.condition && RB.isReflexive(a.trigger.condition)))
        W('reflexive_lost', `"when you do, ${rm[1].slice(0, 60)}" but the data has no "when you do" branch: its target is chosen as the ability goes on the stack, before the action (603.12)`); }
    // the trigger event
    const ev = a.trigger && a.trigger.event;
    if (a.kind === 'triggered' && ev === 'landfall' && /\bplays? a land\b/.test(al) && !landPlayed(a)) W('trigger_event', `landfall (a land entering), but the words say "plays a land": ${at.trim().slice(0, 90)}`);
    if (a.kind === 'triggered' && ev === 'draw' && /\bconnives?\b/.test(al) && !/\bdraws?\b/.test(al) && !conniveHeard(a, face)) W('trigger_event', `draw, but the words say "connives": ${at.trim().slice(0, 90)}`);
    if (a.kind === 'triggered' && ev && !['saga_chapter'].includes(ev) && !kwLine && !/^\s*to solve\b/.test(al) && !/\b(?:when|whenever|at the beginning|at end|at the end|after)\b/.test(al) && !untapStep(a) && !bounceUntap(a, face, oracle) && !curseRider(a) && !headlessHalf(a, abilities) && !asEntersChoice(a) && !notATrigger(a, abilities, oracle) && !/^\s*this [a-z]+ escapes with "/i.test(String(a.text || ""))) W('trigger_event', `a triggered ability (${ev}), but the words have no "when", "whenever" or "at": ${at.trim().slice(0, 90)}`);
    // a target the words never name
    // trip3 (21 Dec, Mesmeric Sliver: All Slivers have "When this permanent enters, you may fateseal 1."): fateseal (701.29a) looks at
    // "an opponent's library", the opponent chosen as it resolves; the data files its look and bottom as target_opponent, which
    // read/look_at.js and read/tuck.js read as that one opponent (rd.whose 'aim', rd.theirs). Proven: scripts/sim-part-trip3-test.js
    // (a Sliver enters: the opponent's top card is looked at and put on the bottom).
    const fatesealOpp = e => e && (e.op === 'look_at' || e.op === 'tuck') && e.target.who === 'target_opponent' && /\bfateseal (?:\d+|x)\b/.test(String(a.text || '').toLowerCase()) && /^fateseal |\bthat (?:card|library)\b/i.test(String(e.text || ''));
    if (!/\btarget/.test(String(a.text || '').toLowerCase()) && !kwLine && all.some(e => e.target && /^target_/.test(e.target.who || '') && !fatesealOpp(e) && !eventPlayer(a, e) && !coinSplitChoose(e, a) && !oppChosenWhole(e, a) && !grantedLoseLife(e, a) && !eventFollow(a, e, all) && !giveChosen(e, a) && !chosenPlayer(e, a) && !wholeRead(a) && !damageMod(e, a) && !damageChosen(e, a, face, oracle) && !damageAttacked(e, a, face) && !notATarget(e, a) && !hostCtlNotTarget(e, a) && !yourModeNotTarget(e, a) && !randomOppNotTarget(e, a) && !selfToOppNotTarget(e, a) && !grantedEventPlayer(e, a) && !villainFace(e, a) && !dmgToCounters(a, face) && !friendFoe(a))) W('target_invented', `the data targets a player, the words target nothing: ${at.trim().slice(0, 90)}`);
    // half a trigger: "whenever ~ attacks or becomes the target of a spell" filed as one event, with no second ability
    const two = /^(?:[^—]*—\s*)?(?:when|whenever) [^,]*?\b(attacks|blocks|enters|dies|becomes blocked|becomes tapped) or (becomes the target|attacks|blocks|dies|enters|is put into)/.exec(al.trim());
    const headOf = x => String((x && x.text) || '').toLowerCase().replace(/^[^—]*—\s*(?=when)/, '').split(',')[0];
    // (T326, Arni Metalbrow: "attacks or enters attacking" is one attack trigger that also hears a creature put onto the battlefield
    // attacking, read/trigger_attack.js entersAttacking; not an enters half)
    const entersAtk = /\battacks or enters attacking\b/.test(al) && a.trigger && a.trigger.event === 'attack';
    if (a.kind === 'triggered' && two && !entersAtk && abilities.filter(b => b && b.kind === 'triggered' && headOf(b) === headOf(a)).length < 2 && !TETB.missingAttackHalf(a, abilities) && !require(path.join(ROOT, 'engine2', 'sim', 'read', 'trigger_becomes_target')).missingTargetHalf(a, abilities) && !require(path.join(ROOT, 'engine2', 'sim', 'block-events')).missingBlockHalf(a, abilities) && !orCommandHalf(a, face) && !require(path.join(ROOT, 'engine2', 'sim', 'cards')).attackDiesHalf(a)) W('trigger_half', `"${two[1]} or ${two[2]}", but the data has one trigger (${ev}): ${at.trim().slice(0, 90)}`);
    // half an effect: a type the words give that the data never changes
    if (/\bbecomes? (?:a|an) (?:\d+\/\d+ |x\/x )?[a-z ,]*\bcreature\b|\bin addition to its other (?:creature )?types\b/.test(al) && !/\bcopy\b/.test(al) && !/\bearthbend/.test(al) && !all.some(e => ['change_type', 'animate', 'clone', 'copy_permanent', 'transform_flip'].includes(e.op) || e.becomes || /\bbecomes?\b|\bin addition to its other\b/i.test(e.text || '')) && !ctShape(all, a) && !RCTY.lostAddition(a) && !(/\bit becomes an aura with enchant creature\b/.test(al) && all.some(e => e.op === 'attach' && /^attach this enchantment to it\b/i.test(e.text || ''))) /* e3 (Lightform): read/attach.js asAura makes it the Aura as it attaches */) { /* T202: cards.js adds the lost clause as its own change_type (read/change_type.js lostAddition: Paladin's Arms; scripts/sim-part-t202-test.js) */ cur = all[0] || null; W('effect_lost', `the words change a type, no effect of the data does: ${at.trim().slice(0, 90)}`); }
  }
  cur = null;
  for (const r of face.restrictions || []) blobParts.push((r && r.text) || '');
  for (const k of ['additional', 'alternative']) for (const c of ((face.costs || {})[k]) || []) blobParts.push((c && (c.text || c.cost_text || c.name)) || '', JSON.stringify(c || ''), c && c.condition && c.condition.text ? c.condition.text + ', ' + (c.text || '') : '');
  if (face.cdf) blobParts.push(typeof face.cdf === 'string' ? face.cdf : (face.cdf.text || JSON.stringify(face.cdf)));
  for (const k of face.keywords || []) blobParts.push(`${k.name} ${k.param || ''}`);

  // a keyword the data lists that the card does not have: only named in a sentence ("search for a creature card with
  // deathtouch, hexproof, reach, or trample", "Other Elves you control have trample") or a token's
  const lines = String(oracle || '').split(/\n+/).map(l => l.replace(/\([^)]*\)/g, '').trim().toLowerCase()).filter(Boolean);
  const itemsOf = l => l.split(/[,;]\s*/).map(x => x.trim());
  for (const k of face.keywords || []) {
    const kn = String((k && k.name) || '').toLowerCase().trim();
    if (!kn || !lines.length || !EVERGREEN.has(kn)) continue;
    const printed = lines.some(l => !/\.$/.test(l) && itemsOf(l).some(x => x === kn || x.startsWith(kn + ' ') || x.startsWith(kn + '—') || x.startsWith(kn + ' —') || x.startsWith(kn + ':')) || l.startsWith(kn));
    if (!printed) { cur = null; W('keyword_unprinted', `the data lists the keyword ${k.name}, no line of the card prints it`); }
  }

  // every sentence of the card is quoted somewhere in the data
  // the same words said another way: the card's own name or "this card" for "this creature"; the frame of an additional cost
  const name = String(face.face_name || '').toLowerCase(), short = name.split(/,| of the | the /)[0].trim();
  const SELF = new RegExp('\\bthis (?:card|creature|permanent|land|artifact|enchantment|equipment|aura|vehicle|spell)\\b' + (name ? '|' + [name, short].filter(x => x.length > 2).map(x => norm(x).replace(/[^a-z0-9 ]/g, '.')).join('|') : ''), 'g');
  const said = x => norm(x).replace(/^as an additional cost to cast this spell /, '').replace(SELF, 'this')
    .replace(/\bas long as\b/g, 'if').replace(/\b(enter(?:s|ed)?) the battlefield\b/g, '$1');
  const blob = said(blobParts.join(' \n '));
  const bag = x => x.split(' ').sort().join(' ');
  const bags = new Set(blobParts.flatMap(x => [x, ...sentencesOf(x)]).map(x => bag(said(x))));
  const kws = [...new Set([...(kwNames || []), ...((face.keywords || []).map(k => k && k.name).filter(Boolean))].map(k => String(k).toLowerCase()))];
  let inReminder = false;
  for (const line of String(oracle || '').split(/\n+/)) {
    // reminder text that runs over several lines ("(As this Saga enters and after your draw" / "step, add a lore counter.")
    const lt = line.trim();
    if (inReminder) { if (/\)\s*$/.test(lt)) inReminder = false; continue; }
    if (/^\(/.test(lt) && !/\)\s*$/.test(lt)) { inReminder = true; continue; }
    // a period inside a name ("U.S.S. Reliant", "Lt. Arex", "Black Waltz No. 3") does not end a sentence
    const bare = line.replace(/^[A-Z][^—.:•|]{0,40}?\s+—\s+(?=When|Whenever|At |As |If |Target |Each |You |\{)/, '').replace(/\b(?:[A-Z]|Lt|No|Dr|Mr|Mrs|Ms|St|Jr)\.(?= )/g, m => m.slice(0, -1)).replace(/\([^)]*\)/g, '').trim();
    if (!bare) continue;
    const bl = bare.toLowerCase();
    // a keyword line: "Flying, vigilance", "Equip {2}", "Ward—Pay 2 life.", "Flashback {2}{U}"
    if (kws.some(k => bl === k || bl.startsWith(k + ' ') || bl.startsWith(k + ',') || bl.startsWith(k + '—') || bl.startsWith(k + ' —') || bl.startsWith(k + ';'))) continue;
    for (const s of sentencesOf(bare)) {
      const ns = said(s);
      if (ns.length < 12) continue;
      if (blob.includes(ns)) continue;
      // a sentence of joined clauses ("X and Y", "X, then Y") the data quotes clause by clause, or a list in another order
      const parts = ns.split(/ and | then | or /).filter(x => x.split(' ').length >= 3);
      if (parts.length > 1 && parts.every(x => blob.includes(x))) continue;
      if (bags.has(bag(ns))) continue;
      // quoted piecewise: at least 80% of its words, in runs of four, appear in the data
      const ws = ns.split(' '); let hit = 0, tot = 0;
      for (let i = 0; i + 4 <= ws.length; i++) { tot++; if (blob.includes(ws.slice(i, i + 4).join(' '))) hit++; }
      if (tot && hit / tot >= 0.8) continue;
      W('unread_sentence', s);
    }
  }
  return { wrong, nofield, effects, worded };
}

function checkCard(row, ir) {
  const faces = Array.isArray(ir && ir.faces) ? ir.faces : [];
  const rowFaces = parse(row.faces_json) || [];
  const kw = parse(row.keywords_json) || [];
  const wrong = [], nofield = []; let effects = 0, worded = 0;
  faces.forEach((face, i) => {
    let oracle = row.oracle_text || '';
    if (faces.length > 1 || !oracle) {
      const rf = rowFaces.find(f => f && face.face_name && f.name === face.face_name) || rowFaces[i];
      if (rf && rf.oracle_text != null) oracle = rf.oracle_text; else if (faces.length > 1) oracle = '';
    }
    const r = checkFace(face, oracle, kw);
    wrong.push(...r.wrong); nofield.push(...r.nofield); effects += r.effects; worded += r.worded;
  });
  return { wrong, nofield, effects, worded };
}

async function main() {
  require('dotenv').config({ path: path.join(ROOT, '.env'), quiet: true });
  const db = await require('mysql2/promise').createConnection({ host: process.env.DB_HOST || '127.0.0.1', port: +process.env.DB_PORT || 3306, user: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME });
  const one = opt('card');
  const [rows] = await db.query(
    `SELECT o.name, o.oracle_text, o.faces_json, o.keywords_json, o.edhrec_rank, s.ir_json
       FROM scryfall_oracle_cards o JOIN card_semantics s ON s.oracle_id = o.oracle_id
      WHERE (o.legal_commander = 1 OR o.commander_legal = 1) AND o.type_line NOT LIKE 'Basic%' ${one ? 'AND o.name = ?' : ''}
      ORDER BY o.name`, one ? [one] : []);
  await db.end();
  const top = +opt('top', 0);
  const cards = {}, counts = {}, nf = {}, nfCards = {}, examples = {}, filterText = new Map();
  let n = 0, flagged = 0, topN = 0, topFlagged = 0, effects = 0, worded = 0, fully = 0;
  for (const row of rows) {
    const rank = row.edhrec_rank || 99999;
    if (top && rank > top) continue;
    const ir = parse(row.ir_json); if (!ir) continue;
    n++; const isTop = rank <= 5000; if (isTop) topN++;
    let r; try { r = checkCard(row, ir); } catch (e) { r = { wrong: [{ code: 'check_failed', detail: String(e.message).slice(0, 120) }], nofield: [] }; }
    if (one) { console.log(JSON.stringify(r, null, 1)); return; }
    effects += r.effects || 0; worded += r.worded || 0; if ((r.effects || 0) === (r.worded || 0)) fully++;
    if (r.wrong.length) {
      flagged++; if (isTop) topFlagged++;
      cards[row.name] = r.wrong;
      for (const c of new Set(r.wrong.map(w => w.code))) { counts[c] = (counts[c] || 0) + 1; (examples[c] = examples[c] || []).push({ name: row.name, rank, detail: r.wrong.find(w => w.code === c).detail }); }
    }
    for (const c of new Set(r.nofield.map(w => w.code))) nfCards[c] = (nfCards[c] || 0) + 1;
    for (const w of r.nofield) { nf[w.code] = (nf[w.code] || 0) + 1; if (w.code === 'filter_text') filterText.set(w.detail, (filterText.get(w.detail) || 0) + 1); }
  }
  console.log(`${n} cards read${top ? ' (the ' + top + ' most played)' : ''}; ${flagged} have data that contradicts or misses their text (${topFlagged} of the ${topN} most-played 5,000)`);
  console.log(`reach of the check: ${worded} of ${effects} effects carry words of their own to compare (${Math.round(100 * worded / Math.max(1, effects))}%); on ${fully} cards every effect does. An effect without its own words is only covered by the sentence check, so a card not listed is NOT proven faithful.`);
  console.log('WRONG, by cards:');
  const sample = +opt('sample', 4), only = opt('code');
  for (const [c, k] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${String(k).padStart(6)}  ${c}`);
    if (only && only !== c) continue;
    for (const x of examples[c].sort((a, b) => a.rank - b.rank).slice(0, only ? Math.max(sample, 25) : sample)) console.log(`            ${x.name}: ${x.detail}`);
  }
  console.log('NO FIELD for it in the data (the engine reads the words), by cards / by uses:');
  for (const c of Object.keys(nf).sort((a, b) => nf[b] - nf[a])) console.log(`  ${String(nfCards[c]).padStart(6)} / ${String(nf[c]).padStart(6)}  ${c}`);
  console.log(`  filter qualifiers kept as free text: ${filterText.size} distinct; the most common: ` + [...filterText].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([t, k]) => `${t} (${k})`).join('; '));
  if (has('write')) {
    const sorted = {}; for (const k of Object.keys(cards).sort()) sorted[k] = cards[k].map(w => `${w.code}: ${w.detail}`);
    fs.writeFileSync(OUT, JSON.stringify({ note: 'Reading check (scripts/playtest-reading-check.js): cards whose data contradicts or misses their printed text. A card listed here is never "verified" by scripts/playtest-card-lock.js. Regenerate after card data is corrected.', read: n, flagged, effects, effects_compared: worded, cards_fully_compared: fully, counts, cards: sorted }, null, 0).replace(/\],"/g, '],\n"') + '\n');
    console.log(`written: ${OUT}`);
  }
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { checkCard, checkFace, sentencesOf };
