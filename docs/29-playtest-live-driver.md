# 29 — Playtest pod: the live-play driver (engine2/live)

**Status:** v2. The engine runs the rules for every seat, the person's included. There is a complete terminal client, a scripted-person test over hundreds of games, and a worker wrapper. MTG Archive's Playtest vs AI ([30-playtest-vs-ai.md](./30-playtest-vs-ai.md)) runs on it: the person plays through the tabletop and every prompt reaches them in the engine strip.

The live driver lets a person play one seat of a four-player Commander game against three of the sim engine's AI pilots ([27-goldfish-sim.md](./27-goldfish-sim.md), `engine2/sim/`).

**What v2 changed.** In v1 the person moved their own cards and the engine took their word for it. In v2 the person's seat is a real engine `Game` whose pilot is the person:

- they say what they want to do (an *intent*: play this land, cast this spell, activate that, attack);
- the engine checks timing and cost, taps their mana, asks for targets, modes, X and additional costs, and puts the spell or ability on the stack;
- it resolves under the same rules as the AI seats' spells, and every choice the rules give the person comes to them as a prompt.

## Principles (decided)

- **The AI pilots are ordinary players.** They never look at the person's hidden cards. A test swaps the person's hand and library around every AI decision and checks that the game does not change.
- **Every prompt has a default.** For a choice the rules give, the default is the AI pilot's own pick. Not answering (a closed tab, a timeout, an answer that does not fit) is always safe.
- **The seam is plain JSON**, documented in one file: `engine2/live/protocol.js`.
- **Batch simulation is unchanged.** `simulatePod` and `tracePod` give byte-identical output. `scripts/live-play-test.js` checks this on every `npm test`.
  - Every hook in `engine2/sim` is inert on a batch table: it is gated on a pilot method the AI pilot does not have, or on `table.liveCaps`.
  - The hunks are listed under "engine2/sim hooks" below.
- **The engine stays synchronous.** Blocking points (prompts, waiting for the person) either block on a `SharedArrayBuffer` inside a worker (`runLive`), or call a synchronous adapter directly (`playDirect`, used by the tests).

## Files

| File | What it is |
|------|------------|
| `engine2/live/protocol.js` | **The seam:** every op, prompt, intent, setting and the not-read row, plus the reference replay model (`emptyModel` / `applyOp` / `modelSeat`) |
| `engine2/live/driver.js` | `LiveTable`, `playLive(config, port)`, `playDirect(config, adapter)`; the person's turn, priority, stops, combat prompts, the by-hand hatch, the not-read list |
| `engine2/live/human.js` | `HumanGame` (the person's seat) and `makeHumanPilot`: every pilot call becomes a prompt whose default is the AI's pick |
| `engine2/live/legal.js` | What the person may do now (`legalActions`), why not (`whyNot`), how they pay (`payPlan`, `tapForMana`) |
| `engine2/live/stream.js` | `Stream`: diffs the engine state at checkpoints into ops, coalesces them, redacts hidden names |
| `engine2/live/worker.js` | `runLive(config, adapter)` → `{ done, send(ev), stop(), unread() }`. The engine runs in a worker; the adapter may be async |
| `engine2/live/fake-adapter.js` | `makeRandomHuman` (legal random play, some illegal tries, some by-hand changes) and `makeReasonableHuman` (plays to win, simply) |
| `engine2/live/terminal-adapter.js` | `makeTerminalAdapter`: a text client with readline and pacing |
| `engine2/live/opponents.js` | `pickOpponents(human, candidates, { seed, count = 3 })` |
| `scripts/playtest-cli.js` | Play a game in the terminal |
| `scripts/live-play-test.js` | The test (part of `npm test`) |

## Starting a game

```js
const { runLive } = require('./engine2/live/worker');
const s = runLive({ human, opponents, seed, humanSeat: 0 }, adapter);
s.send({ type: 'settings', stop: { step: 'end', whose: 'theirs', on: true } });   // unasked events, any time
const r = await s.done;
// r = { winner, winnerName, humanSeat, humanWon, humanOut, humanOutReason, reason, rounds, seats, ops, prompts, refused, gaps, unread }
```

| config | default | meaning |
|--------|---------|---------|
| `human`, `opponents` | | sim snapshots (`scripts/sim-snapshot-deck.js`) |
| `humanSeat` | 0 | where the person sits in turn order |
| `seed`, `maxTurns` | 1, 40 | |
| `respond` | `'able'` | `'never'` turns every priority window off |
| `stops` | none | `{ mine: [step…], theirs: [step…] }`: steps to stop at even with nothing to do (below) |
| `ownStack` | true | priority on their own spells and abilities too |
| `autoPass` | true | pass for them on a trigger identical to one they passed this turn |
| `playOn` | true | after the person is out, the AI seats play on to the end |
| `caps` | | overrides of the live caps |

## Adapter interface

```
emit(op)          show one operation; resolve when its pause is over
ask(prompt)       answer a prompt; null / undefined = the prompt's default
next?(ctx)        the engine waits for the person: return their next intent.
                  ctx = { kind: 'turn', phase, legal, pool, mana, landsLeft, canAttack, manual, stops }
                      | { kind: 'manual', text }   (the by-hand hatch)
lookup?(name)     a snapshot entry for a card outside the person's deck
unread?(rows)     the not-read list so far (fire and forget)
```

- Under `runLive`, any method may return a promise. Under `playDirect` they must answer synchronously.
- Events sent unasked (`session.send`) are applied at the next moment the engine can.

## The person's seat

### Their turn

The engine runs the turn: untap, upkeep (triggers), draw. In each main phase it calls `next({ kind: 'turn', legal, … })` until they pass.

`legal` is every land drop, spell and activated ability they could start now. Each entry has:

- an `id` to send back;
- a `label`, the `cost` and the `speed`;
- the X range and kicker, when the spell has them;
- `counters: true` on a counterspell;
- `face: 'back' | 'front'` on a modal double-faced card's plays, so a table can show the face;
- `faceDown: true` on a way that puts the card face down (morph, foretell), `faceUp: true` on turning one up.

One card can have several entries: a modal double-faced card's spell and its land side, both lands of a pathway, a
spell and its evoke, a spell with a "free if …" alternative whose condition holds (`mode: 'free'`), a spell with a
conditional alternative mana cost whose condition holds (the Traps: `mode: 'alt'`, labelled with the condition; the
conditions read are in `legal.js` `altCondition`), a cost paid instead of the mana cost (`mode: 'subst'`: "sacrifice a
nontoken blue creature / exile a blue card from your hand / pay 1 life and … / return an Island you control / discard a
Plains card / tap an untapped creature you control rather than pay this spell's mana cost", with its "If …"
condition; `legal.js` `substOf`). The structured form (IR p15: `substitute_cost` with `pay[]`) is read first:
`pay[].kind` `sacrifice`, `exile_from_hand`, `return_to_hand`, `discard`, `tap_untapped` and `pay_life`, with the
`what` filters types, colour, token, subtype (and any mana still owed in `cost`); any other kind or filter (graveyard
exile, "with mana value X", keywords) is not offered. Older rows (`free_condition` / `other` worded "… rather than pay
this spell's mana cost") are read from their text. A `substitute_cost` with an empty `pay[]` is a Trap: its mana cost
is `alt`, a `{0}` / no cost with a condition is `free`, and with neither it is not offered. It is offered only when every part is read and can be paid now (the spell never pays
for itself; nontoken and colour are checked), the person picks what pays each part when there is a choice
(`what: 'sacrifice' | 'exile' | 'return' | 'discard' | 'tap'`, `purpose: 'alternative_cost'`; exile and discard are
private), and it is paid as the spell is cast. A substitute cost that is not read, or an unread condition, is never
offered, and `mode: 'free'` is only "cast it without paying its mana cost" / "pay {0}". (The sim's own pilots never
cast with these alternative costs at all.) Then emerge (`mode: 'emerge'`, when a creature could be sacrificed; the
intent may name it as `sacrifice`, else the person is asked, `what: 'sacrifice'`, `purpose: 'emerge'`; the cost is
the emerge cost less that creature's mana value), warp (`mode: 'warp'`: the card is exiled at the next end step and
is then `mode: 'exile'`, castable for its mana cost from exile on a later turn), a modal
commander's front and back from the command zone (`command_back`, commander tax on both), a morph / megamorph /
disguise card face down for {3} (`facedown`, sorcery speed), foretelling it for {2} on their own turn
(`foretell_exile`, a special action) and casting a foretold card on a later turn (`foretell`), prowl (`prowl`). Turning
a face-down permanent face up is an `activate` with `ability: 'faceup'` at instant speed (a special action, no stack);
unearth, encore, eternalize and embalm are `activate` actions from the graveyard at sorcery speed. The table offers the
choice from this list; nothing else decides what a card can do.

**Intents** (shapes in `protocol.js`):

- `play_land`, `cast`, `activate` and `tap_mana`;
- `attack`, from the first main phase;
- `pass`, optionally `until: 'end_of_turn'`.

A cast or activation may name its targets, modes, X, kicker and the lands to tap. Anything not named is asked.

An intent that is not legal now is **refused**: a private `refused` op carrying a one-line reason, and nothing changes. For example:

- "You can play a land only in a main phase with an empty stack"
- "Wrath of God is a sorcery-speed spell: only in your own main phase"
- "needs {2}{W}{W}; …" when they cannot pay

**Mana and costs:**

- **Payment.** It is colour-aware. Lands they tapped beforehand (`tap_mana`) go first. Then the engine picks sources that keep the rest of their hand castable.
- **Additional and alternative costs.** Kicker, X, flashback, evoke, dash, blitz, overload, commander tax and sacrifice costs go through the engine's own cost code.
- **Echo and cumulative upkeep.** These ask yes/no.

### Combat

- **Attackers.** `attack` (or the first main phase ending with creatures able to attack) gives an `attackers` prompt. It lists:
  - the able creatures;
  - every defender: each opponent, and each opponent's planeswalker with loyalty;
  - each defender's attack tax;
  - the engine's suggestion.
- **Refused attacks.** An illegal declaration (a creature that can't attack, a bad target) is refused with the reason and asked again.
- **Attack taxes.** Taxes such as Ghostly Prison are asked per attacker (`yesno`, `what: 'attack_tax'`).
- **Crew.** Crew is an action in `legal`. The person chooses which creatures crew.
- **Ninjutsu.** A `ninjutsu` prompt is offered after blockers when they have a ninja and an unblocked attacker.
- **Blocks.** The `blocks` prompt carries a `legal` matrix: attacker → the blockers that may block it (flying, reach, menace, "can't block", and so on), `why` (attacker → blocker → the reason it can't, "Grizzly Bears can't block Serra Angel (it has flying)") and `menace` (the attackers that need two or more blockers).
  - An illegal block is refused with the reason and asked again, up to four times. After that it falls back to no blocks.
- **Blocking information.** The before-blockers information (`attack` op, `blocks` prompt, priority at declare-attackers) names each attacker's target.

### Triggers and choices

- **Triggers.** The person's triggers fire and resolve like anyone's.
- **When the person is asked.** Only where the rules give them a choice:
  - targets;
  - "may" (yes/no);
  - modes;
  - X and "pay any amount" numbers;
  - which cards to discard, sacrifice, put on the bottom or search for;
  - mulligans (London; the first in a multiplayer game is free) and the cards to bottom;
  - who to damage: "any target" offers every living player, the person included (`{ self: true }`), and the
    creatures, planeswalkers and battles its wording allows (`anyTargetKinds`: "player or planeswalker", "creature or
    player", "an opponent controls", hexproof, shroud, protection); damage to "target creature" alone is asked the
    same way, among every legal creature;
  - which player, for "target player draws / mills / loses life / gains life / discards / sacrifices"
    (`chooseTargetPlayer`);
  - the order of their own triggers that trigger together, when they differ (`orderTriggers`, `what: 'order'`);
  - which legendary permanent to keep under the legend rule (`chooseLegend`, `what: 'legend'`);
  - whether their commander goes to the command zone instead of the graveyard, exile, hand or library
    (`what: 'commander_zone'`);
  - the colour (`chooseColor`) or creature type (`chooseCreatureType`, the types of their deck first) a permanent
    names as it enters: a `modes` prompt with one word per option;
  - which player their curse enchants (`choosePlayerForAura`, `purpose: 'enchant_player'`: each opponent or themselves);
  - their Ring-bearer (`chooseRingBearer`, `what: 'ring_bearer'`), the card to manifest (`chooseManifest`), the
    face-down creature to turn up (`chooseFlip`); a card with madness as they discard it (`mayCast`, as before);
  - exert as a creature attacks ("you may exert this creature as it attacks"): a `yesno` per such attacker
    (`what: 'exert'`, default no) once attackers are declared; or `exert: [card refs]` on the `attack` intent. Exerted,
    its "when you do" trigger happens (and only then) and it does not untap in its controller's next untap step;
  - which creature "goad target creature" goads (`chooseGoad`, `purpose: 'goad'`, the AI's pick as the default);
  - venture into the dungeon (`venture`, `dungeons.js`): which dungeon to enter (`modes`, `what: 'dungeon'`: Lost Mine
    of Phandelver, Tomb of Annihilation, Dungeon of the Mad Mage; the initiative always enters Undercity) and which
    room at each fork (`what: 'room'`). The default is the engine's own path;
  - their own loop with no end (`confirmLoop`, `what: 'loop'`): repeat it until every opponent is out (the default),
    or keep resolving the triggers one at a time (then it is not asked again for that loop).
  A "choose a card from your hand" with a filter (behold) offers only the matching cards (`chooseDiscard`'s `only`).
- **Prompt kinds.** `choose`, `yesno`, `x`, `number`, `modes`, `mulligan`, `pay` and `discard_or_life`, each with `what` and `purpose` saying why it is asked. A target prompt says in words what the target is for ("choose a target to destroy"); engine op names never reach the person.
- **Prompts from AI effects.** These go to the person too: a sacrifice, a discard, a tax (Rhystic Study), "discard or lose life".

### Priority

A `priority` prompt opens whenever a player at a real table would get priority, **and** either:

- the person could act there (`legal`, at instant speed, is not empty); or
- they set a stop at that step (`forced: true`).

Otherwise they pass, unseen. That is counted as `priority_skip`. A land's own ability (a fetch land, a utility land)
does not open a window by itself, or a deck with fetch lands would stop at every step; it is offered in any window that
opens, and a stop opens one.

- **Where windows open.** On every spell, activated ability and trigger on the stack (theirs too, unless `ownStack: false`), once per item. On empty-stack steps: upkeep, draw, beginning of combat, declare attackers, declare blockers, combat damage and end step.
- **What the prompt carries.** The whole stack (top first, with what each item points at), `legal` and the mana pool. It also carries the stops and, at declare attackers, each attacker's target.
- **Answers.**
  - `pass`.
  - `pass` with `until: 'end_of_turn'`: nothing more is asked until the next turn, except a choice the rules force.
  - An intent: an instant, an ability, `tap_mana`.
- **Countering.** A counterspell aims at the spell they choose (`choose`, `purpose: 'counter_spell'`). The default is the top of the stack.
- **Auto-pass.** With `autoPass`, a trigger identical to one they passed this turn is passed again for them. This avoids a landfall chain asking dozens of times. It is counted as `priority_autopass`.

### Stops

The person can ask to stop at any step, separately for their own turn and for opponents' turns:

- steps: upkeep, draw, main1, combat, attackers, blockers, damage, main2, end;
- all are off by default;
- set them with the `stops` config, or mid-game with the `settings` event: `{ stops: { mine, theirs } }`, or `{ stop: { step, whose: 'mine'|'theirs', on } }`.

A stop opens a priority window at that step even when they have nothing to do (`forced: true`). The current stops are in every turn context and priority prompt (`stops: { mine, theirs, steps }`).

### The by-hand hatch

Some cards the engine cannot fully play: no rules data, or an effect it skips. When one of the person's spells or abilities would resolve, the person is asked (`manual`):

- **before** resolving: let the engine do what it can, or resolve it by hand;
- **after** the engine skipped part: fix it up by hand, or not.

By hand, the driver waits for corrections until `done`. Corrections are:

- `board`: the person's own zones as they should be;
- `ai_card`: move, tap or add counters to an AI seat's card;
- `set_life`: any seat's life.

Their ops come back marked `echo`.

These corrections can also be sent at any time. Every use goes into the not-read list.

### After the person is out

With `playOn` (the default), the AI seats play on to the end. The result says `humanOut`, `humanOutReason` and the real `winner`. With `playOn: false`, the game ends there.

## Operations

Every state change is an op, in the order the rules make them. Each op has a plain-English `text` and a `weight` (the pause).

- **Op types.** The full list is in `protocol.js`.
- **Steps.** Every step and phase of every seat's turn is a `step` op: untap, upkeep, draw, main1, combat, attackers, blockers, damage, end_combat, main2, end, cleanup. Each has weight 0.2, so a table can animate a phase strip.
- **Movement.**
  - `move` and `cast` name the card, from and to (zone and seat).
  - `cast` names what the spell targets, players included.
  - `trigger` and `ability` (on the stack, with targets) and `resolve` (off it) bracket every triggered and activated ability.
- **Combat.**
  - `attack` names each attacker's target (a player or a planeswalker).
  - `blocks` names the blocker placement.
  - The declare-attackers `step` op comes before the person is asked to declare attackers.
  - `combat_damage` gives, per attacker, the damage to each blocker (and whether it dies) and any trample through, or the damage to a player or a planeswalker. A fight's op comes first, then the `damage` op of each creature; a planeswalker's op comes before its `counters` (loyalty) op.
- **Creatures.** `pt` gives a creature's current power and toughness (on entering, and on every change). `damage` gives its marked damage.
- **Status.** `status` gives, absolutely, what the rules say of a permanent beyond its counters: `goaded`, `exerted`, `doesn't untap`, `no abilities`, `ring-bearer`, `damage prevented` (a fog this turn; an empty list when none).
- **Face down.** A face-down permanent or spell (morph, manifest, cloak) is published as "face-down creature", a
  foretold card in exile as "foretold card"; its ref carries `faceDown`, `how` and `real` (the adapter's own, to find
  the physical card: never said or shown), and narration never names it while it is hidden. A private `facedown` op
  tells the person what theirs is. Turned face up, a `transform` op with `faceUp: true`.
- **Curses.** An Aura that enchants a player is `attach`ed to `{ key: 'player:N', player: N }`.
- **Loops.** An AI's loop or combo that goes infinite is said plainly at weight 5 before the game ends ("infinite loop —
  … The loop is repeated until every opponent is out of the game.").
- **Players.** Every player value is absolute:
  - `life`;
  - `poison`;
  - `player_counters` (energy, experience, …);
  - `designations` (monarch, city's blessing, initiative, the Ring's level; day or night on the person's seat);
  - `cmd_damage`.
- **Private ops.** These are for the person only: `drawn`, `hand` and `facedown` (their own cards) and `refused`.

**Stream behaviour:**

- The stream diffs the engine at checkpoints: every engine note, every push to the stack, every prompt, every step and turn, and game end.
- A coalescing buffer merges repeats ("untaps 7× Forest"). It flushes at every turn, cast, attack, blocks, prompt and game end.
- The stream is replayable. Applying every op with `applyOp` gives every seat's public zones, tapped state, counters, life and poison, plus hand and library counts, for the person's seat as well. The test checks this at every turn.

**What is still narration only** (a `say` line, no structured op):

- **Other rules-changing statics.** "Can't block", "can't attack" and the like show up through their results (and an Aura that does it sits on its host).
- **Mana pool.** Mana added to a pool shows in the person's turn and priority prompts (`pool`, shown in the strip), not as an op.

## The not-read list

Everything the engine could not read or play in a game is returned as one merged list. Each row is `{ oracle_id, name, text, reason, count, kind, seats }`.

| kind | what |
|------|------|
| `skip` | the engine skipped part of a card, for any seat |
| `manual` | the person resolved one of their cards by hand, or fixed one up |
| `by_hand` | an escape-hatch change (named for the card being resolved, if any) |
| `unrepresentable` | a choice or cost the engine could not put to the person |

Where the list turns up:

- **Normal end:** `result.unread`.
- **Abnormal end:** on the rejection (`error.unread`) and from `session.unread()`.
- **During play:** to `adapter.unread(rows)` as the list grows.

The archive session hands it to `recordUnread(rows)` (`lib/playtest/session.js`), which logs a count and stores the rows through `lib/sim-unread.js` with source `playtest` (table `sim_unread_effects`).

## Live caps

A live table raises a few batch safety caps:

| cap | value |
|-----|-------|
| permanents | 500 |
| copies of a triggering card | 128 |
| spell copies | 100 |
| token copies | 100 |
| actions a turn | 300 |

When a cap bites there is an op line ("… (a live-play limit)"). Batch tables keep their caps.

## engine2/sim hooks

Each is inert on a batch table:

- **`effects.js`.**
  - `capOf` (live caps).
  - The `anyTargetDamage` hook, so "any target" damage is asked of the person (players, the person included, and planeswalkers and battles), and single "target creature / planeswalker / battle" damage too.
  - `livePlayerTarget`: "target player" draws, mills, life and discards asked (`chooseTargetPlayer`).
  - The `chooseEnemyTargets` legal thunk (removal that is not "an opponent's" also lists the caster's own permanents).
  - `chooseMay` / `mayCast` / `chooseMayPay` / `chooseUnless` (optional effects asked).
  - Kicked filters.
  - The any-target and players-only conditions read the effect text.
- **`game.js`.**
  - `capOf`.
  - Miracle and madness casts asked (`mayCast`).
  - `chooseLifeX`.
  - `exerted` is set beside `frozen` (and cleared with it) so the stream can say "exerted".
  - The legend rule asks `chooseLegend` when the pilot has it (else the first one stays, as before). Since the sim's
    one-pass state-based checks, it is asked inside that pass; the batch keeps the first one, as before.
- **`table.js`.** The actions cap; `orderTriggers` before the queue is put on the stack, when the pilot has it;
  `confirmLoop` before a trigger loop is shortcut, when the pilot has it (declined: not asked again for that loop).
- **`filter.js`.** `kicked`.
- **Mana from the rules (not live-only: the batch sim plays the same).** `cards.js` reads each "whenever … is tapped
  for mana, add …" trigger into `def.manaBonus` (scope: enchanted / a land / a basic land / a land type, whose: you /
  opponent / any; mana: fixed, chosen colour, any colour, a type the land produced; Vorinclex's "doesn't untap" as
  `freeze`), "twice / three times as much" into `def.manaMult`, and a land Aura's enchant restriction into
  `def.enchantLand`. `game.js` `manaBonuses()` (every seat's permanents, cached on the table epoch) and
  `manaBonusFor()` add that mana to the tapped permanent's own in `sources()`, so the estimate, the payment plan and
  `tapForMana` agree; `manaTapped()` notes it and sets `frozen`. The old shortcut that made a land Aura a mana source of
  its own is gone. `pilot.js` puts a land Aura on its least-loaded matching land and does not cast one with no host;
  a goldfish curse no longer reads an imaginary opponent's board.
- **`cards.js`.** Echo and cumulative upkeep asked (`chooseMayPay`), and paid from the person's plan.

## Running it in a terminal

```
node scripts/playtest-cli.js --deck engine2/sim/fixtures/krenko-goblins.json --seed 11
node scripts/playtest-cli.js --deck my.json --pool <dir of snapshots> --seat 2 --pace 200 --stops end
node scripts/playtest-cli.js --deck my.json --auto reasonable --pace 0     # watch a scripted person play your seat
```

Flags:

- `--opponents a,b,c` or `--pool dir`. Without either, the fixtures are used.
- `--seed`, `--seat 1-4`, `--pace ms`.
- `--respond able|never`.
- `--stops a,b`: these steps on both sides.
- `--max-turns`, `--auto reasonable|random`, `--no-play-on`.

Commands:

- **Playing:** `<n>` (an action from the list), `play <land>`, `cast <card> [x=N] [kick] [-> target, …] [tap source, …]`, `activate <card> [n]`, `crew <vehicle>`, `tap <land> [colour]`, `attack`.
- **Passing:** `pass`, `pass turn`.
- **Stops:** `stop <step> [mine|theirs] [off]`, `stops`.
- **Looking:** `hand`, `board`, `legal`.
- **Leaving:** `concede`.
- **By hand:** `kill|exile|bounce <theirs>`, `life <player> <n>`, `token <name> [p/t]`, `done`.

Prompts are answered inline. Enter takes the default. Piped stdin works, and the default is used once it runs out.

## Tests

`node scripts/live-play-test.js` runs as part of `npm test`. `LIVE_GAMES` (default 200), `LIVE_REASONABLE`, `LIVE_SCRAMBLE` and `LIVE_POOL` set the sizes and the deck pool. The whole games are played in `LIVE_SHARDS` child processes (default: one per CPU, at most 6) while the main process runs the rules cases; `LIVE_SHARDS=1` keeps everything in one process. It checks the following.

- **Random games.** A legal random person plays against three AI seats.
  - Every game plays to the end without throwing.
  - At every turn, the op stream replays every seat exactly, invariants hold, and no op or prompt names a hidden card.
  - Private ops go to the person only, and every prompt has a default.
  - Priority is never offered with nothing to do, unless at a stop, and never after "pass until end of turn".
  - Every attack op names a target.
  - Steps come in rules order.
  - Trigger, ability, resolve, combat-damage, P/T and damage ops occur.
  - The not-read list has well-formed rows.
- **Reasonable games.** A reasonable person wins some.
- **No peeking.** The person's hidden cards are scrambled around every AI decision, and the games play out identically.
- **Rules cases** on staged tables with made-up cards:
  - refusals with reasons;
  - Lightning Bolt aimed at a player;
  - countering an AI spell;
  - an ETB trigger's target asked;
  - an attack tax answered yes and no;
  - attacking a planeswalker;
  - crew;
  - an illegal block refused and re-asked;
  - a card without rules data resolved by hand;
  - play-on after elimination (and off);
  - poison and player counters;
  - live caps.
- **Priority settings.**
  - Stops force windows at exactly the chosen steps.
  - A mid-game `settings` event turns one on.
  - No window is forced by default.
  - `respond: 'never'` opens no window.
- **Escape hatch.** A by-hand token and life change come back as echoes.
- **Opponent picker.**
- **Worker vs direct.**
  - A game through the worker emits the same ops as in-thread.
  - The not-read list comes back the same.
  - On an abnormal end it is on the error and in `session.unread()`.
- **Batch unchanged.** `tracePod` gives identical traces before and after the live driver runs.

## Live-only rules

These run on a live table only (the driver wraps the games; batch simulation is untouched):

- **No legal target, no cast.** A spell whose effect needs one permanent target (destroy, exile, bounce, tap, pump, …
  "target creature") is not in `legalActions` and is refused with "there is no legal target for it" when nothing on
  any battlefield can be targeted (shroud; an opponent's hexproof or protection).
- **Ward.** A spell or ability that targets an opponent's permanent with ward {N} or "ward—pay N life" is countered
  unless its controller pays: the person is asked (yes/no, default pay when they can); an AI pays when it can. The
  ward trigger is shown going on the stack and resolving.
- **Auras without a creature** go to the graveyard (state-based action), so "when this is put into a graveyard from
  the battlefield" (Rancor) triggers.
- **A goad Aura** is offered on the opponents' creatures too, as a "can't attack" Aura is.

**Hooks in `engine2/sim`** (inert in batch play: they run only for a pilot that has the method, which only the live
pilot has): `effects.js` `OPS.goad` calls `pilot.chooseGoad` (and "goad target creature" filed as a keyword grant,
an ability grant or a restriction is routed to `OPS.goad`); `effects.js` `venture` hands over to `pilot.venture`.
Emerge, warp, the Traps' alternative costs and attack-exert are live-only (`legal.js`, `driver.js`, `human.js`): the
sim's own pilots never cast or exert that way.

## Known gaps

- **Ward** resolves at once, with no priority window between its trigger and its resolution; ward costs other than mana
  or life go on the not-read list.
- **Narration-only changes.** See "What is still narration only" above.
- **Protection from creatures checks the printed card type.** `protectedFrom` (sim/table.js) asks `from.def.isCreature`,
  so a source that is a creature only for now (an animated land, a manifest) does not count as a creature source.
- **Exile-X / manifest targeting is general-purpose code.** The Talrand work (a09e885) changed shared paths:
  `costFor` (increases before reductions, X costs may go negative until X is chosen), `move` (`commanderExile`),
  `fizzles`, and the exile op. Every X spell and every commander goes through them, so a regression there will not
  look like a Talrand bug.
