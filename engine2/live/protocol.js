'use strict';
// engine2/live — the seam between the live-play driver and a table (docs/29-playtest-live-driver.md).
//
// Every seat, the person's included, is run by the engine. Four things cross the seam:
//   • Operations (driver → table): one per state change, in the order the rules make them, each with a
//     plain-English line and a weight the table turns into a pause (and an animation).
//   • Prompts (driver → person → driver): every choice the rules give the person; each has a default.
//   • Inward events (table → driver): what the person wants to do (intents), answers sent unasked,
//     settings, and by-hand corrections (the escape hatch).
//   • The not-read list (driver → archive): what the engine could not read or play, for the sim work queue.
//
// Every shape here is plain JSON (it crosses a worker boundary). Cards are named by `key`, the
// driver's id for a physical card ("<owner seat>:<n>"), stable while the card exists. A card of
// the person's may also carry `ext`, the table's own id for it, once the table has told the driver.
// Players are named "player:<seat>" where a key is wanted (targets, defenders).
//
// This file also holds `applyOp`, a reference model that replays operations into a picture of the
// table. The tests use it to prove the stream is complete; a table adapter may use it too.

/**
 * @typedef {'battlefield'|'graveyard'|'exile'|'command'|'stack'|'hand'|'library'|'phased'|'gone'|null} Zone
 *   'hand' and 'library' are hidden zones: an op that moves a card into or between them never
 *   names the card unless it came from a public zone. 'gone' = the card left the game entirely
 *   (a token leaving the battlefield, a copy ceasing to exist). null = from nowhere.
 *
 * @typedef {object} CardRef
 * @property {string} key        driver id of the physical card
 * @property {string} [name]     omitted when the card is hidden from the other players
 * @property {string} [ext]      the table's id for a card of the person's, when known
 * @property {boolean} [token]
 *
 * @typedef {object} CardOpt     a card offered in a prompt: CardRef & { seat, zone, power?, toughness?, tapped? }
 *
 * @typedef {object} TokenCard
 * @property {string} key
 * @property {string} name
 * @property {string} typeLine   "Creature — Goblin"
 * @property {string|null} pt    "1/1", null for non-creatures
 * @property {string[]} colors   ['R']
 * @property {string} text       rules text, '' when vanilla
 * @property {string|null} from the card that made it (its own token is shown), null when unknown
 * @property {boolean} [copy]  a token copy of a card (Darkstar Augur's copy of itself): shown as that card
 * @property {boolean} tapped
 *
 * @typedef {object} Action      one thing the person may do now (the "legal actions" list; legal.js)
 * @property {string} id         'land:<key>[:back]' | 'cast:<key>:<mode>' | 'act:<key>#<ability>' — send it back as the intent's id
 * @property {'play_land'|'cast'|'activate'} type
 * @property {CardRef} card
 * @property {string} label      "Cast Lightning Bolt", "Krenko, Mob Boss: {T}: Create X 1/1…"
 * @property {string} cost       "{1}{R}", "" for a land
 * @property {'instant'|'sorcery'} speed
 * @property {string} [mode]     cast from: 'hand'|'command'|'back'|'exile'|'flashback'|'evoke'|'dash'|…
 * @property {string} [ability]  activate: the ability's index, 'L<n>' (loyalty), 'crew', 'cycling', 'unlock', 'prepared', 'h<n>', 'g<n>'
 * @property {{min:number,max:number}} [x]   the spell has X; the range they can pay
 * @property {string} [kicker]   the kicker cost, when they could pay it too
 * @property {string} [buyback]  the buyback cost (asked as it is cast: yes/no, what 'buyback')
 * @property {string} [entwine]  the entwine cost (asked as it is cast when every mode has a target: yes/no, what 'entwine')
 * @property {string} [replicate] the replicate cost (asked as it is cast: a number, what 'replicate')
 * @property {string} [offspring] the offspring cost (K7c: asked as it is cast, yes/no, what 'offspring')
 * @property {string} [squad] the squad cost (K7c: asked as it is cast, a number, what 'squad')
 * @property {string[]} [splice] the cards in hand that could be spliced onto it, with their splice costs (asked as it is cast: choose, what 'splice')
 * @property {string} [casualty] its casualty N (asked as it is cast: choose a creature or none, what 'casualty')
 * @property {boolean} [counters] the spell counters a spell (offered on a spell on the stack)
 * @property {boolean} [back]    play_land: the back face (modal double-faced land)
 *
 * Operations. Every op has:
 * @typedef {object} OpBase
 * @property {number} seq        1, 2, 3… in emission order
 * @property {string} type
 * @property {number|null} seat  the seat whose cards / life it changes (null: table-wide)
 * @property {string} text       one line a person can read
 * @property {number} weight     0 = log only, 0.2 a step, 0.5 a P/T or damage change, 1 = small (tap, counter, trigger),
 *                               2 = a card moves, 3–4 = a spell / attack, 5 = elimination
 * @property {boolean} [echo]    already done at the table by the person (an escape-hatch change); the adapter only logs it
 * @property {boolean} [hidden]  a hidden-zone change: only counts are given
 * @property {boolean} [private] for the person's eyes only (their own cards, a refusal); `seat` is the person's
 *
 * Op types and their extra fields:
 *   game_start  { seats: [{ seat, name, human, life, hand, library, commander: CardRef[] }] }
 *   turn        { round }                                   seat = whose turn begins
 *   step        { step, round }                             seat = the active player. Every step and phase of every
 *               turn, in order: untap, upkeep, draw, main1, combat, attackers, blockers, damage, end_combat, main2,
 *               end, cleanup (combat..end_combat only when there is a combat; again for an extra combat; a turn
 *               may stop early when its player is out or the game ends). For animation (a phase strip).
 *   say         { raw? }                                    narration (the engine's own play-by-play); state is never only here.
 *               A private `say` with manual: true, card: { name } marks a part of one of the person's cards the engine does not run.
 *   draw        { count, hidden: true }                     seat draws `count` cards
 *   drawn       { from, cards: CardRef[], private: true }   …which, for the person, are these
 *   hand        { cards: CardRef[], private: true }         the person's whole hand, after any change to it
 *   facedown    { card: { key, name }, how, private: true }  what one of the person's face-down cards (morph, manifest, a
 *               foretold card in exile) really is. Everyone else only ever sees "face-down creature" / "foretold card":
 *               a CardRef of a face-down card carries faceDown: true, how, and `real` (the adapter's own, to find the
 *               physical card; never said, shown or sent to a client), and narration never names it.
 *   hidden      { from, to, count, hidden: true }           cards moved between hand and library unseen (put back, shuffled in)
 *   shuffle     { }                                         seat's library is shuffled (during the game; a mulligan's too)
 *   move        { card: CardRef, from: Zone, to: Zone, fromSeat, toSeat, tapped? }   a card changes zone (and maybe seat)
 *   cast        { card: CardRef, from: Zone, to: 'stack', fromSeat, toSeat, targets: (CardRef|{key:'player:s', player, name})[] }
 *               a spell goes on the stack (with what it points at) — before anyone gets priority
 *   trigger     { card: CardRef|null, targets, ability? }   a triggered ability goes on the stack (seat = its controller;
 *                                                         `ability`: its own rules text, when the card's record has it)
 *   ability     { card: CardRef|null, targets, ability? }           an activated ability goes on the stack
 *   resolve     { item: 'trigger'|'ability', card }         …and comes off it (a spell's resolution is its `move` off the stack)
 *   token       { cards: TokenCard[] }                      tokens created on `seat`'s battlefield
 *   tap         { keys: string[], tapped: boolean, names: string[] }
 *   counters    { card: CardRef, counters: {kind: n} }      absolute: the card's counters are now exactly these (loyalty too)
 *   pt          { card: CardRef, power, toughness }         a creature's current power / toughness (weight 0 when it first appears)
 *   damage      { card: CardRef, damage, delta }            damage marked on a creature now (0 at cleanup)
 *   keywords    { card: CardRef, keywords: string[], granted: string[], lost: string[] }   a creature's keywords changed on the battlefield (current
 *               list; granted = not printed, lost = printed but gone); a face-down creature's never
 *   status      { card: CardRef, status: string[] }         absolute: what the rules say of a permanent beyond its counters
 *                                                            ('goaded', 'exerted', "doesn't untap", 'no abilities', 'ring-bearer',
 *                                                            'damage prevented' — a fog this turn, 'bestowed' — an Aura cast
 *                                                            for its bestow cost, 'prototyped'); [] when none
 *   attach      { card: CardRef, to: CardRef|{ key: 'player:s', player: s }|null }   an Aura / Equipment is now attached to
 *               `to` (a curse: the player it enchants)
 *   transform   { card: CardRef, name, faceUp?, faceDown? }  the card now shows this face / copies this card; faceUp: a
 *               face-down permanent was turned face up (faceDown: the other way)
 *   control     { card: CardRef, fromSeat, toSeat, tapped, counters }   a permanent changes controller (stays on the battlefield; its state as it arrives)
 *   life        { life, delta }
 *   poison      { poison }                                  absolute
 *   player_counters { counters: {kind: n} }                 absolute: energy, experience, rad, … (poison has its own op)
 *   designations { monarch, blessing, initiative, ring, dayNight }   absolute: whether `seat` is the monarch, has the city's
 *               blessing, has the initiative; how far the Ring has tempted them (0–4); dayNight ('day'|'night'|null, on the
 *               person's seat only: it is the table's)
 *   cmd_damage  { fromSeat, total }                          commander damage `seat` has taken from `fromSeat`'s commander
 *   attack      { attackers: [{ card: CardRef, defender: seat, target: { kind: 'player'|'planeswalker', seat, key, name }, power, toughness, keywords }], update? }
 *               seat = the attacking player; `update: true` re-sends the list (a creature put onto the battlefield attacking)
 *   blocks      { attacker: seat, blocks: [{ attacker: CardRef, blockers: CardRef[] }] }    seat = the defending player
 *   combat_damage { attacker: CardRef, blockers?: CardRef[], dealt?: [{ card: CardRef, seat, damage, dies }], through?,
 *                   to?: { kind: 'player', seat } | { kind: 'planeswalker', seat, card: CardRef }, amount? }
 *               one attacker's combat damage: to its blockers (dealt, with trample `through`; first, then each creature's
 *               `damage` op), or to a player or a planeswalker (to / amount; a planeswalker's `counters` op follows).
 *   refused     { intent, card, private: true }             an intent the person sent was refused; text = the one-line reason
 *   eliminated  { reason }
 *   game_over   { winner: seat|null, reason }
 *
 * @typedef {OpBase & object} Op
 */

/**
 * Prompts: questions the person answers. `adapter.ask(prompt)` returns the answer; null / undefined
 * (or { default: true }) means the prompt's `default`, which every prompt carries — for a choice the
 * rules give, the AI pilot's own pick. An answer that does not fit is replaced by the default
 * (blocks and attackers: asked again with `error`, up to four times).
 * Every prompt also has { id, kind, seat: <the person's seat>, text, default, private? }.
 *
 *   priority  { reason: 'stack'|'step', step, forced, active: seat, stack: [{ kind: 'spell'|'trigger'|'ability', seat, card, label, targets }],
 *               legal: Action[], pool, stops: Stops, item?, source?, card?, targets?, attackers? }
 *             → { type: 'pass', until?: 'end_of_turn' } | an intent (cast / activate / tap_mana)      default: pass
 *             Asked only when they could act (an instant, an ability) or at a step they set a stop for (`forced`);
 *             once per stack item. "until: end_of_turn" passes everything until the next turn.
 *   choose    { what: 'targets'|'bottom'|'discard'|'sacrifice'|'aura_host'|…, purpose?: 'damage'|'player'|'counter_spell'|…,
 *               source?: CardRef, min, max, options: (CardOpt | { key: 'player:s', kind: 'player', seat, name, life })[] }
 *             → { choose: [key | ext | name] }                                                    default: the AI's pick
 *   yesno     { what: 'may'|'pay'|'attack_tax'|'block_tax'|'dredge'|'echo'|…, card?, amount? }  → { yes: boolean }   default: per prompt
 *   x         { what: 'x', card, min, max }               → { value }                              default: max
 *   number    { what, card, min, max }                    → { value }                              default: the AI's pick
 *   modes     { card, min, max, options: [{ index, text }] }   → { modes: [index] }                default: the AI's pick
 *   mulligan  { mulligans, hand: CardOpt[] }               → { keep: boolean }                      default: keep
 *   attackers { attackers: CardOpt[], defenders: [{ key, kind: 'player'|'planeswalker', seat, name, life?, loyalty?, tax }], suggested, error? }
 *             → { attacks: [{ card: key, target: defender key }] }                                default: no attack
 *   blocks    { source: seat, attackers: [CardOpt & { from, target, menace }], blockers: CardOpt[], legal: { [attacker key]: blocker key[] },
 *               suggested, error? }  → { blocks: [{ attacker: key, blockers: [key] }] }           default: no blocks
 *   ninjutsu  { ninjas: [CardOpt & { cost }], unblocked: CardOpt[] }   → { ninja: key|null, returning: key }   default: none
 *   pay       { amount, reason, source: seat }             → { pay: boolean }                       default: no
 *   discard_or_life { cards, life, source: seat }          → { discard: boolean }                   default: lose the life
 *   manual    { phase: 'before'|'after', card, oracle, reason }   the engine cannot (fully) play one of the person's cards
 *             before → { mode: 'engine'|'manual' } (default engine); after → { fix: boolean } (default no).
 *             'manual' / fix: the driver then waits (next ctx kind 'manual') for board / ai_card / set_life events until `done`.
 *
 * @typedef {object} Stops   { mine: step[], theirs: step[], steps: step[] }  steps of 'upkeep','draw','main1','combat',
 *                           'attackers','blockers','damage','main2','end'; all off by default
 */

/**
 * Inward events (the person's side). `adapter.next(ctx)` returns the next one when the engine waits for
 * the person; `session.send(ev)` delivers one unasked (applied at the next moment the engine can).
 * ctx = { kind: 'turn', seat, round, phase, legal: Action[], pool, mana, landsLeft, canAttack, manual, stops }
 *     | { kind: 'manual', seat, round, text }   (the escape hatch: board / ai_card / set_life, then done)
 * Card references in events: { key?, id?, name } — `key` if the table knows the driver's key, `id` = the table's own id.
 *
 * Intents (checked by the rules; refused with a private `refused` op and its reason if not legal now):
 *   play_land     { id? | card, back? }
 *   cast          { id? | card, mode?, targets?: [key | 'player:s' | { name }], x?, kick?, buyback?, fullCost?: bool, entwine?, replicate?: n, offspring?: bool, squad?: n, splice?: [card], casualty?: card | false, modes?: [index], tap?: [card] }
 *                 targets / modes / x named here are used when the spell asks for them; the rest are prompts
 *   activate      { id? | card, ability?, text?, targets?, x? }    abilities, loyalty, crew, cycling, unlock, …
 *   tap_mana      { card | cards, color? }       tap a mana source into the pool ahead of a payment
 *   attack        { attacks?: [{ card, target }] }   from the first main phase: go to combat (no list: the attackers prompt)
 *   pass          { until?: 'end_of_turn' }      end this main phase / pass priority (until the next turn)
 *   done          { }                            end the escape hatch
 *   concede       { }
 * Settings (any time):
 *   settings      { stops?: Stops | step[], stop?: { step, whose: 'mine'|'theirs', on: boolean }, ownStack?, autoPass?, passUntil?: 'end_of_turn'|null,
 *                   main?: boolean, respond?: 'able'|'stops' }   'stops': auto-pass except at stops; a play sent unasked is taken at the next window
 *                 `main` with passUntil 'end_of_turn': the person ended the turn itself (END TURN), so their own main phases are passed too
 * The escape hatch (by-hand corrections; each is recorded in the not-read list; its ops come back as echoes):
 *   board         { life?, poison?, hand?: n, library?: n, battlefield?: BoardCard[], graveyard?: BoardCard[], exile?: BoardCard[], command?: BoardCard[], quiet? }
 *                 the person's zones as they now are (only the zones given are reconciled).
 *                 BoardCard = { id?, key?, name, tapped?, counters?: {kind:n}, token?: boolean, pt?: "2/2", typeLine?, attachedTo?: id|key }
 *   ai_card       { key, to?: Zone, tapped?, counters?, quiet? }    an AI seat's card moved / tapped / given counters by hand
 *   card          { key, to?: Zone, tapped?, counters?, quiet? }    the same for any card, the person's own included
 *   set_life      { seat, life }
 */

/**
 * The not-read list (`result.unread`, `error.unread`, `session.unread()`, and `adapter.unread(rows)` as it grows):
 *   [{ oracle_id, name, text, reason, count, kind: 'skip'|'manual'|'by_hand'|'unrepresentable', seats: [seat] }]
 *   skip             the engine skipped part of a card (any seat)
 *   manual           the person resolved one of their cards by hand, or fixed one up
 *   by_hand          an escape-hatch change (board / ai_card / set_life), named for the card being resolved if any
 *   unrepresentable  a choice or cost the engine could not put to the person (it took a default or refused)
 * One row per kind, card and reason; `count` = how often.
 */

/**
 * The adapter (a table, the terminal, a test). Methods may return values or promises when the
 * game runs in a worker (`runLive`); with `playDirect` they must answer synchronously.
 *
 * @typedef {object} Adapter
 * @property {(op: Op) => (void|Promise<void>)} emit       show one operation; resolve when the pause is over
 * @property {(prompt: object) => (any|Promise<any>)} ask  answer a prompt (null = default)
 * @property {(ctx: object) => (object|Promise<object>)} [next]   the engine waits for the person: return the next inward event
 * @property {(name: string) => (object|null|Promise<object|null>)} [lookup]   a card outside the person's deck (snapshot entry shape: { name, row, ir })
 * @property {(rows: object[]) => void} [unread]          the not-read list so far (not waited for)
 */

const WEIGHT = { game_start: 0, turn: 3, say: 1, draw: 1, hidden: 1, move: 2, cast: 4, token: 2, tap: 1, counters: 1, attach: 1, transform: 2,
  control: 3, life: 1, poison: 1, cmd_damage: 1, attack: 4, blocks: 3, eliminated: 5, game_over: 5,
  step: 0.2, shuffle: 1, trigger: 1, ability: 1, resolve: 0.5, combat_damage: 2, pt: 0.5, damage: 0.5, status: 0.6, player_counters: 1, designations: 1, drawn: 0, hand: 0, facedown: 0, refused: 0 };
const HIDDEN = new Set(['hand', 'library']);
const PUBLIC_ZONES = ['battlefield', 'graveyard', 'exile', 'command', 'stack', 'phased'];

// ── reference model ──────────────────────────────────────────────────────────
/** An empty picture of the table. */
function emptyModel() { return { seats: [], where: new Map(), round: 0, over: false }; }
function seatOf(m, s) {
  let x = m.seats[s];
  if (!x) x = m.seats[s] = { seat: s, name: '', human: false, life: 40, poison: 0, hand: 0, library: 0, eliminated: false, cmd: {}, zones: Object.fromEntries(PUBLIC_ZONES.map(z => [z, new Map()])) };
  return x;
}
function take(m, key, fromSeat, from) {
  const at = m.where.get(key);
  if (at) { const c = seatOf(m, at.seat).zones[at.zone].get(key); seatOf(m, at.seat).zones[at.zone].delete(key); m.where.delete(key); return c || { key }; }
  if (from === 'hand' || from === 'library') { const s = seatOf(m, fromSeat); s[from] = Math.max(0, s[from] - 1); }
  return { key };
}
function put(m, card, seat, zone, extra) {
  if (zone === 'hand' || zone === 'library') { seatOf(m, seat)[zone]++; return; }
  if (!zone || zone === 'gone') return;
  const c = Object.assign({}, card, extra || {});
  if (zone !== 'battlefield' && zone !== 'phased') { c.tapped = false; c.counters = {}; c.attachedTo = null; }
  seatOf(m, seat).zones[zone].set(card.key, c);
  m.where.set(card.key, { seat, zone });
}

/** Replay one operation into the model. */
function applyOp(m, op) {
  switch (op.type) {
    case 'game_start':
      for (const s of op.seats) {
        const x = seatOf(m, s.seat);
        Object.assign(x, { name: s.name, human: !!s.human, life: s.life, hand: s.hand, library: s.library });
        for (const c of s.commander || []) put(m, { key: c.key, name: c.name, token: false, tapped: false, counters: {}, attachedTo: null }, s.seat, 'command');
      }
      break;
    case 'turn': m.round = op.round; break;
    case 'draw': { const s = seatOf(m, op.seat); s.hand += op.count; s.library = Math.max(0, s.library - op.count); break; }
    case 'hidden': { const s = seatOf(m, op.seat); s[op.from] = Math.max(0, s[op.from] - op.count); if (HIDDEN.has(op.to)) s[op.to] += op.count; break; }
    case 'move': case 'cast':
      for (const ref of op.cards || [op.card]) {
        const c = take(m, ref.key, op.fromSeat, op.from);
        put(m, { key: ref.key, name: ref.name || c.name || null, token: !!(ref.token || c.token), tapped: !!op.tapped, counters: {}, attachedTo: null }, op.toSeat, op.to);
      }
      break;
    case 'token':
      for (const t of op.cards) put(m, { key: t.key, name: t.name, token: true, tapped: !!t.tapped, counters: {}, attachedTo: null }, op.seat, 'battlefield');
      break;
    case 'tap': for (const k of op.keys) { const at = m.where.get(k); if (at) { const c = seatOf(m, at.seat).zones[at.zone].get(k); if (c) c.tapped = op.tapped; } } break;
    case 'counters': { const at = m.where.get(op.card.key); if (at) seatOf(m, at.seat).zones[at.zone].get(op.card.key).counters = Object.assign({}, op.counters); break; }
    case 'attach': { const at = m.where.get(op.card.key); if (at) seatOf(m, at.seat).zones[at.zone].get(op.card.key).attachedTo = op.to ? op.to.key : null; break; }
    case 'transform': { const at = m.where.get(op.card.key); if (at) seatOf(m, at.seat).zones[at.zone].get(op.card.key).name = op.name; break; }
    case 'control': {
      const c = take(m, op.card.key, op.fromSeat, 'battlefield');
      put(m, Object.assign({}, c, { key: op.card.key, name: op.card.name || c.name, tapped: !!op.tapped, counters: Object.assign({}, op.counters || {}) }), op.toSeat, 'battlefield');
      break;
    }
    case 'life': seatOf(m, op.seat).life = op.life; break;
    case 'poison': seatOf(m, op.seat).poison = op.poison; break;
    case 'player_counters': seatOf(m, op.seat).counters = Object.assign({}, op.counters); break;
    case 'cmd_damage': seatOf(m, op.seat).cmd[op.fromSeat] = op.total; break;
    case 'eliminated': {
      const s = seatOf(m, op.seat); s.eliminated = true;
      for (const z of PUBLIC_ZONES) { for (const k of s.zones[z].keys()) m.where.delete(k); s.zones[z].clear(); }
      break;
    }
    case 'game_over': m.over = true; break;
    default: break;      // reveal, say, step, attack, blocks, trigger, ability, resolve, combat_damage, pt, damage, status, refused, drawn, hand: shown, not tracked here
  }
  return m;
}

/** A model seat as comparable plain data. */
function modelSeat(m, s) {
  const x = seatOf(m, s), out = { life: x.life, poison: x.poison, hand: x.hand, library: x.library, zones: {} };
  const sorted = o => Object.fromEntries(Object.keys(o || {}).sort().map(k => [k, o[k]]));
  for (const z of PUBLIC_ZONES) out.zones[z] = [...x.zones[z].values()].map(c => ({ key: c.key, name: c.name, tapped: z === 'battlefield' ? !!c.tapped : false, counters: z === 'battlefield' ? sorted(c.counters) : {}, attachedTo: z === 'battlefield' ? c.attachedTo || null : null })).sort((a, b) => (a.key < b.key ? -1 : 1));
  return out;
}

module.exports = { WEIGHT, HIDDEN, PUBLIC_ZONES, emptyModel, applyOp, modelSeat };
