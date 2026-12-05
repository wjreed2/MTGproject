'use strict';
// engine2/live — the seam between the live-play driver and a table (docs/29-playtest-live-driver.md).
//
// Three things cross it:
//   • Operations (driver → table): one per visible thing an AI seat does, in order, each with a
//     plain-English line and a weight the table turns into a pause.
//   • Prompts (driver → human → driver): the few questions the human is asked.
//   • Inward events (table → driver): what the human did at the table.
//
// Every shape here is plain JSON (it crosses a worker boundary). Cards are named by `key`, the
// driver's id for a physical card ("<owner seat>:<n>"), stable while the card exists. A card of
// the human's may also carry `ext`, the table's own id for it, once the table has told the driver.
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
 * @property {string} [ext]      the table's id for a human card, when known
 * @property {boolean} [token]
 *
 * @typedef {object} TokenCard
 * @property {string} key
 * @property {string} name
 * @property {string} typeLine   "Creature — Goblin"
 * @property {string|null} pt    "1/1", null for non-creatures
 * @property {string[]} colors   ['R']
 * @property {string} text       rules text, '' when vanilla
 * @property {boolean} tapped
 *
 * Operations. Every op has:
 * @typedef {object} OpBase
 * @property {number} seq        1, 2, 3… in emission order
 * @property {string} type
 * @property {number|null} seat  the seat whose cards / life it changes (null: table-wide)
 * @property {string} text       one line a person can read
 * @property {number} weight     0 = log only, 1 = small (tap, counter), 2 = a card moves, 3–4 = a spell / attack, 5 = elimination
 * @property {boolean} [echo]    already done at the table by the human; the adapter only logs it
 * @property {boolean} [hidden]  a hidden-zone change: only counts are given
 *
 * Op types and their extra fields:
 *   game_start  { seats: [{ seat, name, human, life, hand, library, commander: CardRef[] }] }
 *   turn        { round }                                   seat = whose turn begins
 *   say         { }                                         narration (the engine's own play-by-play)
 *   draw        { count, hidden: true }                     seat draws `count` cards
 *   hidden      { from, to, count, hidden: true }           cards moved between hand and library unseen (put back, shuffled in)
 *   move        { card: CardRef, from: Zone, to: Zone, fromSeat, toSeat, tapped? }   a card changes zone (and maybe seat)
 *   cast        { card: CardRef, from: Zone, to: 'stack', fromSeat, toSeat, targets: CardRef[] }   a spell goes on the stack — pause for responses
 *   token       { cards: TokenCard[] }                      tokens created on `seat`'s battlefield
 *   tap         { keys: string[], tapped: boolean, names: string[] }
 *   counters    { card: CardRef, counters: {kind: n} }      absolute: the card's counters are now exactly these
 *   attach      { card: CardRef, to: CardRef|null }         an Aura / Equipment is now attached to `to`
 *   transform   { card: CardRef, name }                     the card now shows this face / copies this card
 *   control     { card: CardRef, fromSeat, toSeat, tapped, counters }   a permanent changes controller (stays on the battlefield; its state as it arrives)
 *   life        { life, delta }
 *   poison      { poison }
 *   cmd_damage  { fromSeat, total }                          commander damage `seat` has taken from `fromSeat`'s commander
 *   attack      { attackers: [{ card: CardRef, defender: seat, power, toughness, keywords }] }
 *   blocks      { attacker: seat, blocks: [{ attacker: CardRef, blockers: CardRef[] }] }    seat = the defending player
 *   eliminated  { reason }
 *   game_over   { winner: seat|null, reason }
 *
 * @typedef {OpBase & object} Op
 */

/**
 * Prompts: questions the human answers. `adapter.ask(prompt)` returns the answer; null / undefined
 * means "the default" (given per kind). Prompts are asked only when the human seat really has
 * the choice; everything else about the human seat is the human's to do physically.
 *
 *   blocks       { attackers: [{ key, name, power, toughness, keywords, from: seat }], blockers: [{ key, ext, name, power, toughness }] }
 *                → { blocks: [{ attacker: key, blockers: [key|ext|name] }] }          default: no blocks
 *   sacrifice    { n, options: [{ key, ext, name }], source: seat }   → { choose: [key|ext|name] }   default: the engine's pick (least valuable)
 *   discard      { n, source: seat|null }                      → { cards: [name] }             default: "a card of your choice" (names unknown)
 *   pay          { amount, reason, source: seat }              → { pay: boolean }               default: no
 *   discard_or_life { cards, life, source: seat }              → { discard: boolean }           default: lose the life
 *   respond      { card: CardRef, targets: CardRef[], source: seat }   → { respond: boolean }   default: let it resolve
 *                If respond is true the driver waits for inward events (a `cast`, board changes)
 *                until a `cast` or `done`.
 * Every prompt also has { id, kind, seat: <the human seat>, text }.
 */

/**
 * Inward events (the human's side). Card references in events: { key?, id?, name } — `key` if the
 * table knows the driver's key, `id` = the table's own id, `name` always.
 *
 *   board         { life?, poison?, hand?: n, library?: n, battlefield?: BoardCard[], graveyard?: BoardCard[], exile?: BoardCard[], command?: BoardCard[], quiet? }
 *                 The human's zones as they now are (only the zones given are reconciled).
 *                 BoardCard = { id?, key?, name, tapped?, counters?: {kind:n}, token?: boolean, pt?: "2/2", typeLine?, attachedTo?: id|key }
 *   play_land     { card }                       a land from hand to the battlefield
 *   cast          { card, from?: 'hand'|'command'|'graveyard'|'exile', targets?: [key | { seat }], x? }
 *                 the human casts a spell: it goes on the stack, the AI seats may respond; the
 *                 human then does what the card says themselves (moving AI cards they removed with
 *                 `ai_card`, see below).
 *   activate      { card, text? }                narration only (the engine does not run the human's abilities)
 *   attack        { attackers: [{ card, seat }] }        the human attacks: AI seats block, combat is fought by the engine
 *   pass          { }                                    end of the human's turn
 *   done          { }                                    end of a respond window
 *   ai_card       { key, to?: Zone, tapped?, counters?, quiet? }    the human moved / tapped / put counters on an AI seat's card
 *   set_life      { seat, life }                         any seat's life total, set by the human
 *   concede       { }
 */

/**
 * The adapter (a table, the terminal, a test). Methods may return values or promises when the
 * game runs in a worker (`runLive`); with `playDirect` they must answer synchronously.
 *
 * @typedef {object} Adapter
 * @property {(op: Op) => (void|Promise<void>)} emit       show one operation; resolve when the pause is over
 * @property {(prompt: object) => (any|Promise<any>)} ask  answer a prompt (null = default)
 * @property {(ctx: object) => (object|Promise<object>)} [next]   the engine waits for the human: return the next inward event.
 *                                                                ctx = { kind: 'turn'|'respond', seat, round }
 * @property {(name: string) => (object|null|Promise<object|null>)} [lookup]   a card outside the human's deck (snapshot entry shape: { name, row, ir })
 */

const WEIGHT = { game_start: 0, turn: 3, say: 1, draw: 1, hidden: 1, move: 2, cast: 4, token: 2, tap: 1, counters: 1, attach: 1, transform: 2,
  control: 3, life: 1, poison: 1, cmd_damage: 1, attack: 4, blocks: 3, eliminated: 5, game_over: 5 };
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
    case 'cmd_damage': seatOf(m, op.seat).cmd[op.fromSeat] = op.total; break;
    case 'eliminated': {
      const s = seatOf(m, op.seat); s.eliminated = true;
      for (const z of PUBLIC_ZONES) { for (const k of s.zones[z].keys()) m.where.delete(k); s.zones[z].clear(); }
      break;
    }
    case 'game_over': m.over = true; break;
    default: break;      // say, attack, blocks: narration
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
