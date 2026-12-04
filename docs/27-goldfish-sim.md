# 27 — Goldfish simulator (engine2/sim)

**Status: v1 kernel, headless, no app wiring.** Nothing in the app calls it yet.

## What it is

A rules kernel that plays a Commander deck by itself, many times, and reports **on which turn it wins**. It runs the deck from engine2 CardIR (`card_semantics.ir_json`) alone: there is no per-card code. This is the first step of the simulator described in [engine2-plan.md](./engine2-plan.md) §8.

The game it plays is a *goldfish*: one player against three opponents who start at 40 life and do nothing. Opponents have life, poison, commander damage and a library count, but no hand and no board.

## The one rule that matters

**Anything the kernel cannot read is skipped and logged, never guessed in the deck's favour.** An unreadable filter matches nothing, an unreadable condition is false, an unreadable amount skips the effect, an unmodelled op does nothing. Every skip is recorded per card and shown in the report.

So a turn count is a *floor on what the kernel could see*, and the skip list tells you how much it missed. A deck with half its cards on the skip list has a number you should not trust.

## Files

| File | Role |
|------|------|
| `engine2/sim/mana.js` | Cost parsing, produced-mana parsing, payment planning (pips matched first, then generic) |
| `engine2/sim/cards.js` | CardIR → card definition; token definitions; which keywords are modelled |
| `engine2/sim/filter.js` | ObjectFilter matching, quantities, conditions |
| `engine2/sim/rules.js` | Recognises rule-changing permanents: token / counter / damage doublers, extra land drops, trigger doublers, granted abilities |
| `engine2/sim/game.js` | Zones, turn structure, casting, triggers, state-based actions, combat, win/loss |
| `engine2/sim/effects.js` | One executor per effect op, plus a value estimate the pilot uses |
| `engine2/sim/pilot.js` | Every decision: mulligans, what to cast, attacks, choices |
| `engine2/sim/run.js` | Monte Carlo runner, single-game trace, text report |
| `engine2/sim/fixtures/*.json` | Three deck snapshots (Krenko, Talrand, Sythis) used by the tests |

The kernel makes no decisions. Every choice goes through the `pilot` object, and every state change is narrated through `note()`. That is the seam for a human pilot or the tabletop sim as a front end later.

## What is modelled

- Turn structure, London mulligan (first one free), land drops (extra drops, lands from the graveyard or the top of the library), commander zone and commander tax.
- Mana: lands, mana rocks and dorks, Treasure, Signets and filter lands (sources with an input cost), mana abilities granted by other permanents, coloured costs, cost reductions, X costs, delve, convoke, affinity.
- Triggered abilities in a first-in-first-out queue (there is no stack), activated abilities, static pumps, keyword grants and set-power/toughness.
- Planeswalker loyalty abilities (one a turn; the walker dies at 0), Class levels, Vehicles and crew, ninjutsu (including from the command zone), eminence.
- Double-faced cards: transforming, and modal cards played as either face (the land face when short on lands).
- Tokens, counters, proliferate, copies of your own permanents, clones that enter as a copy, reanimation, tutors, scry/surveil, draw/discard/mill, sacrifice, extra combats, persist and undying, storm.
- Blink and self-bounce of your own permanents (bounce lands, "return a creature you control").
- Rule changers: token, counter and damage doublers ("plus an additional Treasure", "one of each"), trigger doublers (Panharmonicon), the monarch, Laboratory Maniac.
- Combat with no blockers; commander damage, poison, drain and direct damage; alternate win and loss cards.
- Losing by drawing from an empty library.

Conditions and filters are read by a small grammar ("you control six or more lands", "a creature with power 4 or greater", "non-Vampire creature", "+1/+1 for each artifact and/or enchantment you control"). A phrase outside it stays unread and is logged.

## What is not modelled

- **Opponents doing anything.** No blockers, no removal, no counterspells. Real games are slower.
- Anything that needs an opponent's cards: stealing, casting from their library or graveyard, clones of their creatures. Opponents have no cards.
- Sagas, emblems, loyalty abilities with an X cost, copying spells, most triggered or activated abilities granted by Equipment and Auras.
- Sacrificing for value (altars as mana, sacrifice outlets): the pilot never does it.
- Alternative and drawback costs: evoke, dash, blitz, madness, miracle, suspend, dredge, echo, cumulative upkeep, extort (suspend-only cards are uncastable).
- Casting spells from the graveyard or the top of the library (lands from those zones are played).
- Choices an opponent would make ("unless they pay", "if they don't") are not decided for them.
- **Infinite combos.** The kernel does not recognise a loop; a combo deck is reported as far slower than it is.
- The stack, so no responses and no ordering tricks.

## The pilot

A fixed policy, the same for every deck:

1. Play a land.
2. Cast the best castable spell: commander first, then early ramp, then engines and permanents, then other spells. Cards the engine2 gameplan marks as fuel, amplifier or converter get a boost.
3. Use abilities, then cycle.
4. Attack with everything that can, at the opponent it can finish off, else the weakest.

In the default `--interaction hold` mode, removal, counterspells and sweepers are never cast (there is nothing to point them at). `--interaction fire` casts them anyway.

The pilot is the weakest part. It does not plan ahead, hold cards, or sequence around a combo. Known symptom: decks with forced-draw engines sometimes draw their whole library and lose.

## Running it

Fixtures come from the database (read-only) and are then self-contained:

```
npm run sim:snapshot -- --all --out /tmp/decks     # snapshot every fixture deck with its IRs
npm run sim -- krenko-goblins                      # 1000 games, text report
npm run sim -- krenko-goblins --games 5000 --seed 7
npm run sim -- krenko-goblins --trace 100004       # one game, play by play
npm run sim:review -- --dir /tmp/decks --out /tmp/review   # review page for a folder of decks
```

Runs are deterministic for a given seed. About two seconds per 1000 games.

## Reviewing whether it plays sanely

`npm run sim:review` writes a page with, per deck: the numbers, the cumulative win-by-turn curve, **three complete games turn by turn** (faster than 9 in 10, the median, slower than 9 in 10) and the skipped-parts table. Read the typical game for a deck you know. If the plays look wrong, the number is wrong.

## Tests

`scripts/sim-kernel-test.js` (in `npm test`): mana and payment, Krenko doubling, lords, Impact Tremors, cost changes, the skip-don't-guess behaviour, a scripted three-turn game, determinism, and loose sanity bands on the three fixtures. Mechanics the fixtures lack (Signets, planeswalkers, ninjutsu, crew, eminence, doublers, blink, Class levels, double-faced lands, the condition grammar) are tested on a small set of hand-written cards in the same IR shape.

## First results (27 decks, 1000 games each, opponents silent)

Krenko wins on turn 7 at the median. Edgar, Karlach and Yuriko 8; Obeka, Sythis, The Ur-Dragon and Rev 9; most others 10 to 12; Omnath and Treebeard 13; Meren and Muldrotha 14; Phenax 15.

Across the 27 decks, 362 of 2,172 distinct cards (17%) have a part the kernel skipped, down from 736 (34%) in the first version. Per deck it ranges from 5 of 71 (Talrand) to 28 of 83 (Samwise). What remains is a long tail of one-off conditions and keywords rather than any large family.

## Next

- The remaining skips: sagas, spell copying, alternative costs, sacrifice outlets.
- Loop detection for combo decks.
- A smarter pilot (hold-backs, sequencing), then opponents that interact.
- A front end: the tabletop sim driving the kernel through the pilot seam.
