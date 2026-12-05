# 29 — Playtest pod: the live-play driver (engine2/live)

**Status:** v1 is in place: a terminal client, a scripted-human test, and a worker wrapper. The tabletop client is MTG Archive's Playtest vs AI ([30-playtest-vs-ai.md](./30-playtest-vs-ai.md)).

The live driver lets a person play one seat of a four-player Commander game. The other three seats are played by the sim engine's AI pilots ([27-goldfish-sim.md](./27-goldfish-sim.md), `engine2/sim/`).

The person plays as they would at a paper table. They move their own cards, decide their own spells and abilities, and send only a few explicit signals. Every AI action is shown as a narrated operation and paced at human speed.

## Principles (decided)

- The AI bots are ordinary table players. They have no special view of the human's hidden cards.
- The whole feature can be removed. Nothing in `engine2/sim/` was edited for it:
  - `LiveTable` subclasses `Table`;
  - the human seat's `Game` is re-prototyped to `HumanGame`;
  - the engine's narration is captured by patching `table.log.push` on the instance.
  - Batch simulation (`simulatePod`, `tracePod`) is byte-identical. `scripts/live-play-test.js` checks this on every `npm test`.
- Everything a bot does reaches the client as an operation with a one-line English `text`. Its `weight` tells the client how long to pause.
- The engine stays synchronous. The blocking points (prompts, waiting for the human) block on a `SharedArrayBuffer` inside a worker thread (`runLive`), or call a synchronous adapter directly (`playDirect`, used by the tests).

## Files

| File | What it is |
|------|------------|
| `engine2/live/protocol.js` | **The seam, documented in one place:** op types, prompt kinds, inward events, the adapter interface, plus the reference replay model `emptyModel` / `applyOp` / `modelSeat` |
| `engine2/live/driver.js` | `LiveTable`, `playLive(config, port)`, `playDirect(config, adapter)`, `directPort` |
| `engine2/live/stream.js` | `Stream`: diffs the engine state at checkpoints into ops, coalesces them, and redacts hidden names |
| `engine2/live/human.js` | `HumanGame` (the human seat as a mirror of the physical table), `makeHumanPilot`, and reconcile |
| `engine2/live/worker.js` | `runLive(config, adapter)` → `{ done, send(ev), stop() }`. The engine runs in a worker and the adapter may be async |
| `engine2/live/human-table.js` | `HumanTable`: the human's physical cards, used by the two adapters below |
| `engine2/live/fake-adapter.js` | `makeScriptedHuman(snapshot, opts)`: a synchronous scripted human that plays, attacks, meddles with AI cards and answers prompts |
| `engine2/live/terminal-adapter.js` | `makeTerminalAdapter(snapshot, opts)`: a text client with readline and pacing |
| `engine2/live/opponents.js` | `pickOpponents(human, candidates, { seed, count = 3 })` |
| `scripts/playtest-cli.js` | Play a game in the terminal |
| `scripts/live-play-test.js` | The test (part of `npm test`) |

## The seam

### Starting a game

```js
const { runLive } = require('./engine2/live/worker');
const s = runLive({ human, opponents, seed, humanSeat: 0, respond: 'spells', maxTurns: 40 }, adapter);
s.send({ type: 'set_life', seat: 2, life: 30 });   // unasked events, any time
const result = await s.done;  // { winner, winnerName, humanSeat, humanWon, reason, rounds, seats, ops, prompts, unexpected }
```

- `human` and `opponents` are sim snapshots (`scripts/sim-snapshot-deck.js`).
- `respond` decides which AI spells give the human a chance to respond:
  - `'spells'` (default): every AI spell;
  - `'targeting'`: only spells that target the human's cards;
  - `'able'`: every point a player at a real table gets priority on something an AI seat did: its spell, its activated
    or triggered ability on the stack, and its declare-attackers step (before blockers; the engine picks whom each
    attacker goes at only after this step, so the prompt names the attackers, not the defenders). Each prompt says
    which with `item: 'spell' | 'ability' | 'trigger' | 'combat'`, and `card` (or `attackers` for combat). The adapter
    decides from the table whether the human could respond at all and answers at once, unseen, when not
    (MTG Archive's tabletop adapter does; see docs/30-playtest-vs-ai.md);
  - `'never'`.

### Adapter interface

```
emit(op)          show one operation; resolve when its pause is over
ask(prompt)       answer a prompt; null or undefined means the prompt's default
next?(ctx)        the engine is waiting for the human; return the next inward event.
                  ctx = { kind: 'turn' | 'respond', seat, round }
lookup?(name)     snapshot entry ({ name, row, ir }) for a card outside the human's deck (tokens, conjured cards)
```

- Under `runLive`, any method may return a promise.
- Under `playDirect`, methods must answer synchronously; returning a promise throws.
- Events that nobody asked for go through `session.send(ev)` (worker) or `adapter.poll()` (direct). They are applied at the next checkpoint.

### Operations (driver → client)

Every op carries these base fields:

- `seq`
- `type`
- `seat`
- `text`: a readable line
- `weight`: 0–5
- `echo`: present when the human already did this at the table, so the client only logs it
- `hidden`: present when only counts are given

| type | fields |
|------|--------|
| `game_start` | `seats: [{ seat, name, human, life, hand, library, commander: CardRef[] }]` |
| `turn` | `round` (`seat` = whose turn) |
| `say` | none; this is narration (the engine's own play-by-play, redacted) |
| `draw` | `count`, `hidden: true` |
| `hidden` | `from`, `to`, `count`: unseen moves between hand and library |
| `move` | `card`, `cards?`, `from`, `to`, `fromSeat`, `toSeat`, `tapped?` |
| `cast` | the move fields with `to: 'stack'`, plus `targets: CardRef[]` |
| `token` | `cards: [{ key, name, typeLine, pt, colors, text, tapped }]` |
| `tap` | `keys`, `tapped`, `names` |
| `counters` | `card`, `counters` (absolute: the card's counters are now exactly these) |
| `attach` | `card`, `to` (a CardRef, or null) |
| `transform` | `card`, `name` |
| `control` | `card`, `fromSeat`, `toSeat`, `tapped`, `counters` |
| `life` | `life`, `delta` |
| `poison` | `poison` |
| `cmd_damage` | `fromSeat`, `total` |
| `attack` | `attackers: [{ card, defender, power, toughness, keywords }]` |
| `blocks` | `attacker` (the attacking seat), `blocks: [{ attacker, blockers }]`; `seat` = the defending player |
| `eliminated` | `reason` |
| `game_over` | `winner`, `reason` |

**CardRef** = `{ key, name?, ext?, token?, guess? }`.

- `key` is the driver's stable id: `homeSeat:objectId`. A stolen card keeps its key.
- `name` is left out whenever the card is hidden from the other players.
- `ext` is the table's own id for one of the human's cards, once known.
- `guess` appears only on refs to the human's own cards. It names the mirror's placeholder; see the known gaps.

**Stream behaviour:**

- The stream diffs the engine at these checkpoints: every engine note, every push to the stack, every prompt, every turn, and game end.
- Ops from one checkpoint are ordered draw → move/cast/token/control → counters/attach → tap → life.
- A spell's mana taps are shown after its "cast" line.
- A coalescing buffer merges repeats: "untaps 7× Forest", "creates 5× Goblin", life deltas, and identical says (×N). It flushes at every turn, cast, attack, blocks, prompt and game end.

The stream is replayable. Applying every op with `applyOp` to `emptyModel()` gives exactly the AI seats' public zones, tapped state, counters, life and poison, plus their hand and library counts. The test checks this at every turn end.

### Prompts (driver asks, client answers)

Every prompt has `{ id, kind, seat, text, source }`.

| kind | asked when | answer | default |
|------|-----------|--------|---------|
| `respond` | an AI spell (or, with `'able'`, ability, trigger or attack) gives the human priority; see `respond` config | `{ respond, cast? }`. If `respond` is true, the driver takes events until a `cast` or `done` (a `board` among them is applied first, so a target or source the human removed is gone before the item resolves) | let it resolve |
| `blocks` | AI creatures attack the human | `{ blocks: [{ attacker: key, blockers: [key / ext / name] }] }` | no blocks |
| `sacrifice` | an AI effect makes the human sacrifice | `{ choose: [key / ext / name] }` | the engine's pick |
| `discard` | an AI effect makes the human discard | `{ cards: [name] }` | an unnamed card of the human's choice |
| `pay` | a tax (Rhystic Study style) | `{ pay }` | no |
| `discard_or_life` | a "discard or lose life" punisher | `{ discard }` | lose the life |

### Inward events (client → driver)

A card reference in an event is `{ key?, id?, name }`. `id` is the table's own id, and `name` is always given.

| type | fields | meaning |
|------|--------|---------|
| `board` | `life?, poison?, hand?: n, library?: n, battlefield?, graveyard?, exile?, command?, quiet?` | The human's zones as they are now. Only the zones given are reconciled. A board card is `{ id?, key?, name, tapped?, counters?, token?, pt?, typeLine?, attachedTo? }` |
| `play_land` | `card` | land from hand to the battlefield |
| `cast` | `card, from?, targets?, x?` | the human casts. The AI seats may respond. The human then carries out the effect themselves |
| `activate` | `card, text?` | narration only |
| `attack` | `attackers: [{ card, seat }]` | the AI seats block, and the engine fights the combat |
| `pass` | none | end of the human's turn |
| `done` | none | end of a respond window |
| `ai_card` | `key, to?, tapped?, counters?, quiet?` | the human moved, tapped, or put counters on an AI card. It comes back once as an `echo` op |
| `set_life` | `seat, life` | any seat's life, set at the table |
| `concede` | none | the human concedes |

### Reconcile: the table is the truth

- **The human's mirror.** `HumanGame` keeps a mirror of the human's seat so that the engine's AI pilots have something to look at: blockers, removal targets, threat assessment.
- **`board` events.** The mirror is rewritten to match the report.
  - Cards are matched by table id, then driver key, then name.
  - Unknown cards are conjured from the deck, or from `lookup`.
  - Reporting the same board twice changes nothing.
- **Hidden cards.** The mirror's hand and library hold placeholder cards from the deck list (`known = false`). Their names are never published. When the table names a card, a placeholder is swapped for it.
- **`ai_card` and `set_life`.** These change AI state directly. The driver emits the change once as an `echo` op, so every client's model stays in step.
- **What the driver ignores.** Bot-caused changes to the human's own seat must **not** be sent back. The driver already made them, and the client applies them from the ops.

## The human seat: which pilot calls reach the human

The engine asks a seat's pilot whenever a choice is made. For the human seat, each call is handled in one of three ways.

| (a) the human does it physically (never asked) | (b) prompt | (c) sensible default (falls back to the AI pilot; counted in `result.unexpected`) |
|---|---|---|
| `mainPhase` (their whole turn: lands, spells, abilities) | `chooseBlocks` → `blocks` | `chooseCards` (searches and picks inside the human's own effects that the engine runs) |
| `keepHand` / `chooseBottom` (mulligans at the table) | `chooseSacrifice` → `sacrifice` (AI source) | `chooseCreatures`, `wantsDiscard`, `chooseExileFromGraveyard` |
| `wantsDredge` | `chooseDiscard` → `discard` | `chooseOwnTargets`, `chooseUntap`, `chooseModes`, `chooseAuraHost` |
| `chooseAttackers` / `chooseDefender` (the `attack` event) | `respond` → `respond` | `keepOnTop`, `declineDraw`, `chooseCounter`, `chooseProtection` |
| the human's own triggers (not fired by the engine) | Table `payTax` → `pay` | `chooseEnemyTargets`, `instantAction`, `chooseTrick`, `priority` |
| | Table `discardInstead` → `discard_or_life` | |

**Column (c) in practice.** These calls almost never happen. Across 400 scripted games there were 21 `chooseCards`, 2 `keepOnTop`, 1 `chooseCreatures`, 1 `chooseEnemyTargets` and 1 miracle the engine tried to cast; the miracle was ignored.

**Why they happen.** The engine still runs a few things for the human seat: replacement effects and AI spells that tell the human to search or choose. The prompts are deliberately limited to the six above.

## Running it in a terminal

```
node scripts/playtest-cli.js --deck engine2/sim/fixtures/krenko-goblins.json --seed 11
node scripts/playtest-cli.js --deck my.json --pool <dir of snapshots> --seat 2 --pace 200 --respond targeting
node scripts/playtest-cli.js --deck my.json --auto --pace 0     # watch a scripted human play your seat
```

**Choosing opponents.**

- With no `--opponents a,b,c` and no `--pool dir`, the AI seats play the committed fixtures.
- `pickOpponents` chooses three decks that differ in colour identity, never the human's commander.
- With only three fixtures in the pool, a deck may repeat.

**At your turn:**

- `play <land>`
- `cast <card> [-> target]`
- `attack all -> <player>`
- `kill|exile|bounce <their permanent>`
- `life <player> <n>`
- `draw`, `discard`, `sac`, `tap`, `token`
- `hand`, `board`, `pass`, `concede`, `help`

Prompts are answered inline (`y/n`, blocker lists, card names). Piped stdin works; typed lines are echoed.

## Tests

`node scripts/live-play-test.js` (run by `npm test`; `LIVE_GAMES` and `LIVE_POOL` override the default of 50 games on the fixtures) checks:

- **Whole games.**
  - 50 seeds of a scripted human against three AI seats play to completion without throwing.
  - At every turn end, the op stream replays to each AI seat's public state exactly.
  - No op names a card that has only been in an AI hand or library, or one of the human's unseen placeholders.
  - After every `board` event, the mirror matches the human's table.
- **Reconcile.**
  - The human removes an AI permanent, and it comes back as an echo.
  - The human sets an AI's life.
  - The human's board is replaced, ids are bound, and nothing is published back.
  - The same board twice changes nothing.
- **Opponent picker.** It returns three decks, none with the human's commander, varied, and deterministic for a seed.
- **Worker vs direct.** A game through the worker emits the same ops as in-thread.
- **Batch unchanged.** `tracePod` gives identical traces before and after the live driver is loaded and run.

## Known gaps

- **The engine does not resolve the human's spells or abilities.** A human `cast` goes on the stack so the AIs can respond. When it resolves, it only moves the card to the battlefield or graveyard. The human carries out the effect at the table and reports it with `ai_card`, `set_life` and `board`. `activate` is narration only.
- **The human's own triggered abilities never fire in the engine.** Events are still forwarded, so AI cards still see them.
- **Hidden placeholders.** Until the table names a card, the human's hand and library are placeholders from the deck list. When the engine moves one of them (for example a Path to Exile land search), the op carries a `guess` hint, and the client should replace it with the real card. A later `board` report renames the placeholder.
- **Column (c) picks are the engine's, not the human's.** Examples are which land an AI's Path to Exile fetches for the human, and the human's own madness or miracle. They are rare; a prompt could be added per call later.
- **The game ends when the human is eliminated or concedes.** The remaining AI seats do not play it out. `result.winner` is null in that case.
- **The human's attacks hit players only.** There is no attacking planeswalkers, crew or ninjutsu for the human seat.
- **Counters placed before the engine's narration line show just before that line.**
- **`respond: 'spells'` asks on every AI spell, about 30 prompts a game; `'able'` about 85 (most are triggers).** An adapter using `'able'` must pass for the human when they could not respond, and should let them pass on repeats and on the rest of a turn (the tabletop adapter does both).
- **Clients must not echo bot-caused changes back.** They are already applied, and sending them would double them.
- **The scripted test human is weak.** It won 8 of 400 pool games. It exists to exercise the protocol, not to play well.
- **The tabletop client (piece C)** is MTG Archive's Playtest vs AI: docs/30-playtest-vs-ai.md.
