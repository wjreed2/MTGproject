# 27 — Goldfish simulator (engine2/sim)

**Status: v1 kernel, headless, no app wiring.** Nothing in the app calls it yet. Two modes: the goldfish (one deck, how fast it kills a table that does not fight back) and the [four-player table](#four-players-at-a-table) (four real decks playing each other).

## What it is

A rules kernel that plays a Commander deck by itself, many times, and reports **on which turn it wins**. It runs the deck from engine2 CardIR (`card_semantics.ir_json`) alone: there is no per-card code. This is the first step of the simulator described in [engine2-plan.md](./engine2-plan.md) §8.

The game it plays is close to a *goldfish*: one player against three opponents who start at 40 life and never attack, block or interact. They do take ordinary turns and make the choices your cards put to them (see [Opponents](#opponents)). Opponents have life, poison, commander damage, a library count, a hand size and a land count, but no actual cards.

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
| `engine2/sim/opponent.js` | The opponents' decisions: land drops, what they cast, whether to pay a tax, discard or lose life |
| `engine2/sim/table.js` | Four real players: turn order, what crosses between seats, blocks and combat |
| `engine2/sim/run.js` | Monte Carlo runner, single-game trace, text report; `simulatePod` / `tracePod` |
| `engine2/sim/fixtures/*.json` | Three deck snapshots (Krenko, Talrand, Sythis) used by the tests |

The kernel makes no decisions. Your choices go through the `pilot` object, the opponents' through the `opponent` object, and every state change is narrated through `note()`. That is the seam for a human pilot or the tabletop sim as a front end later.

## What is modelled

- Turn structure, London mulligan (first one free), land drops (extra drops, lands from the graveyard or the top of the library), commander zone and commander tax.
- Mana: lands, mana rocks and dorks, Treasure, Signets and filter lands (sources with an input cost), mana abilities granted by other permanents, coloured costs, cost reductions, X costs, delve, convoke, affinity.
- Triggered abilities in a first-in-first-out queue (there is no stack), activated abilities, static pumps, keyword grants and set-power/toughness.
- Planeswalker loyalty abilities (one a turn; the walker dies at 0), Class levels, Vehicles and crew, ninjutsu (including from the command zone), eminence.
- Double-faced cards: transforming, and modal cards played as either face (the land face when short on lands).
- Draw replacements ("draw two cards instead"), doubling the counters on a permanent, keyword counters, land Auras that add mana (Utopia Sprawl), dice rolls.
- Tokens, counters, proliferate, copies of your own permanents, clones that enter as a copy, reanimation, tutors, scry/surveil, draw/discard/mill, sacrifice, extra combats, persist and undying, storm.
- Blink and self-bounce of your own permanents (bounce lands, "return a creature you control").
- Rule changers: token, counter and damage doublers ("plus an additional Treasure", "one of each"), trigger doublers (Panharmonicon), the monarch, Laboratory Maniac.
- Combat with no blockers; commander damage, poison, drain and direct damage; alternate win and loss cards.
- Losing by drawing from an empty library.

Conditions and filters are read by a small grammar ("you control six or more lands", "a creature with power 4 or greater", "non-Vampire creature", "+1/+1 for each artifact and/or enchantment you control"). A phrase outside it stays unread and is logged.

## What is not modelled

- **Opponents fighting back.** No attackers, no blockers, no removal, no counterspells. Real games are slower.
- Anything that needs an opponent's actual cards or permanents: stealing, casting from their library or graveyard, clones of their creatures, "sacrifices a permanent unless". Opponents have no cards.
- Sagas, emblems, loyalty abilities with an X cost, copying spells, most triggered or activated abilities granted by Equipment and Auras.
- Sacrificing for value (altars as mana, sacrifice outlets): the pilot never does it.
- Alternative and drawback costs: evoke, dash, blitz, madness, miracle, suspend, dredge, echo, cumulative upkeep, extort (suspend-only cards are uncastable).
- Casting spells from the graveyard or the top of the library (lands from those zones are played).
- **Infinite combos.** The kernel does not recognise a loop; a combo deck is reported as far slower than it is. A trigger loop is cut off after 20,000 triggers, logged, and noted in the game trace.
- The stack, so no responses and no ordering tricks.

## The pilot

A fixed policy, the same for every deck:

1. Play a land.
2. Cast the best castable spell: commander first, then early ramp, then engines and permanents, then other spells. Cards the engine2 gameplan marks as fuel, amplifier or converter get a boost.
3. Use abilities, then cycle.
4. Attack with everything that can, at the opponent it can finish off, else the weakest.

In the default `--interaction hold` mode, removal, counterspells and sweepers are never cast (there is nothing to point them at). `--interaction fire` casts them anyway.

The pilot is the weakest part. It does not plan ahead, hold cards, or sequence around a combo.

**Not decking itself.** The pilot counts the draws (and self-mill) its permanents force each turn, per attacker that connects, and per spell, creature or land, and keeps enough library for this turn and the next:

- "You may draw" is declined when the library is short, or when the hand is already full and the cards would only be discarded.
- A permanent that forces draws every turn (Jin-Gitaxias) is not cast into a library that cannot take three turns of it.
- It stops casting spells and playing lands when the draws they set off (including from the tokens they make) would empty the library.
- It attacks with fewer creatures when "whenever a creature you control deals combat damage, draw a card" would draw the rest, unless the attack wins.
- It does not activate draw or self-mill abilities with 20 or fewer cards left.

Mandatory triggers it cannot avoid (an opponent's spell making tokens that each draw a card) can still deck it. In the 28-deck set that is 0–3% of games for most decks, and still 13–15% for Grazilaxx and Muldrotha, whose whole plan is drawing or milling.

## Opponents

Each opponent is a count of things, not a deck: life, library, hand (starts at 7), lands and the mana those lands give each turn. On their turn they draw, usually play a land, and cast spells off a typical cost curve (45% creatures) while mana and cards last. Those draws, casts and creatures entering are real events, so Rhystic Study, Smothering Tithe, Esper Sentinel and Authority of the Consuls see them.

When one of your cards gives an opponent a choice, the `opponent` policy in `opponent.js` decides:

- **Pay a mana tax** ("unless that player pays {1}", "that player may pay {2}. If the player doesn't"): never if they cannot afford it; on their own turn before casting anything they pay only if three mana are left to develop with; a tax above {2} only with two mana to spare; otherwise they pay. Paying spends their mana, so a table under several taxes runs short.
- **Discard or lose life**: discard when three cards would be left, or when life is low.

These are judgements about how people play, not rules. They live in one small file so they can be argued with and replaced; `new Game(deck, { opponent })` takes any object with the same four functions.

`--opponents silent` turns all of it off: opponents draw and nothing else, and no tax is ever paid or triggered.

## Four players at a table

`engine2/sim/table.js` seats four decks. **Each seat is a complete game of its own deck with its own pilot** (the same kernel and the same pilot as the goldfish), and the table carries what crosses between them:

- What a player does is seen by the others' cards: Rhystic Study triggers on real spells, Smothering Tithe on real draws.
- An opponent's life, poison, hand and library are that player's real ones. Discard and mill move real cards.
- Taxes are paid from that player's real untapped mana, by the policy in `opponent.js`.
- **Combat.** Each attacker is sent at one opponent, who declares blocks: take a block that kills the attacker and survives, trade when the attacker is worth more, chump only to stay alive. Flying/reach, menace, first and double strike, deathtouch, trample and lifelink are honoured.
- **Attacking.** A creature attacks where it gets through or survives a block; it stays home if it would just die, and the better blockers stay home when an opponent could kill you within two turns. It leans on whoever is furthest ahead and finishes a player who is nearly dead.
- **Removal** is cast when an opponent controls something worth a card and is aimed at the most dangerous legal target; sweepers when the opponents' boards far outweigh yours; edicts make each opponent choose.
- **Responses.** When a spell is cast, each other player in turn order may counter it, if they hold a counterspell that can hit it, have the mana untapped, and the spell is worth it (mana value, commander, sweeper against their board, extra turns). That counterspell can be countered in turn by the player it would stop. "Unless its controller pays {3}" is paid when the mana is there. When removal or a sweeper is about to hit, the owner may answer with a protection instant (hexproof, indestructible) on a permanent worth saving.
- **Holding mana.** With a counterspell, a useful protection spell, cheap instant removal or a combat trick in hand and four lands in play, the pilot leaves that much mana up (at most three) instead of tapping out. Counterspells, protection and tricks are never cast in a main phase; cheap instant removal is, but only at something that cannot wait.
- **Instant speed on other players' turns.** There are two fixed windows. *After attackers are declared*, a player being attacked may kill or bounce the attacker that matters (five or more power, a commander, or lethal damage) or cast a flash creature that makes a good blocker. *At an end step*, the player whose turn is next may fire held removal at the best target worth a card, or cast a flash permanent; anyone may if the target is a must-answer. Each player casts at most two spells per window.
- **Combat tricks.** *After blockers are declared*, the attacking player and then each blocking player may cast a pump or keyword instant on a creature in a fight when that changes who dies, or on an unblocked attacker for real extra damage (or lethal). A pump also answers damage-based removal when it makes the creature big enough.
- **Combat damage** is dealt in two steps when anything has first strike or double strike; what dies in the first step deals no damage in the second.
- **Rules one player sets for the others.** Read from the card's text and applied to the other seats: attack taxes (Propaganda, Ghostly Prison — paid per attacker or the creature stays home), spell taxes (Aura of Silence), "your opponents can't cast spells during your turn" (Grand Abolisher) and "only as a sorcery" (Teferi, Time Raveler), which shut off every response above, "can't gain life", "can't draw more than one card each turn" (Narset), "can't search libraries", reduced hand size, Void Winnower's even-mana-value locks, and Elesh Norn stopping enters-triggers. "All creatures…" and "creatures your opponents control…" pumps and keywords reach the other players' creatures.
- A player is out at 0 life, ten poison, 21 commander damage or an empty library. Last one standing wins; alternate-win cards win.

Seating is rotated so every deck starts in every position equally often, which is what gives the start-order numbers.

Not carried between seats, so read results with this in mind:

- **No general stack.** Responses happen only at the windows above: a spell being cast, removal about to hit, attackers declared, blockers declared, an end step. Nobody responds to a triggered or activated ability except by protecting what it would remove, nothing counters an ability, and nobody acts in an upkeep or draw step. Instant-speed card draw and tutors are cast on their owner's own turn. Control decks are still somewhat under-rated.
- Cross-table rules are read from a fixed list of phrasings (above). A stax piece worded another way still does nothing to the other seats, and "lose" effects such as Archetype of Aggression taking trample away are not applied.
- No theft, no copying opponents' permanents, no fight, no tapping down, no graveyard hate.
- No politics: nobody makes deals or holds back out of fear of retaliation.
- The pilot is still the weakest part, now on both sides of every decision.

```
npm run sim:pod -- krenko-goblins talrand-spellslinger sythis-enchantress krenko-goblins --games 200
npm run sim:pod -- A B C D --trace 7                    # one game, play by play
npm run sim:pod -- --focus my-deck --pods 60 --dir /tmp/decks   # one deck against random threes
```

About 30 four-player games a second.

## Running it

Fixtures come from the database (read-only) and are then self-contained:

```
npm run sim:snapshot -- --all --out /tmp/decks     # snapshot every fixture deck with its IRs
npm run sim -- krenko-goblins                      # 1000 games, text report
npm run sim -- krenko-goblins --games 5000 --seed 7
npm run sim -- krenko-goblins --trace 100004       # one game, play by play
npm run sim -- atraxa-counters --opponents silent  # opponents do nothing at all
npm run sim:review -- --dir /tmp/decks --out /tmp/review   # review page for a folder of decks
```

Runs are deterministic for a given seed. About two seconds per 1000 games.

## Reviewing whether it plays sanely

`npm run sim:review` writes a page with, per deck: the numbers, the cumulative win-by-turn curve, **three complete games turn by turn** (faster than 9 in 10, the median, slower than 9 in 10) and the skipped-parts table. Read the typical game for a deck you know. If the plays look wrong, the number is wrong.

## Tests

`scripts/sim-kernel-test.js` (in `npm test`): mana and payment, Krenko doubling, lords, Impact Tremors, cost changes, the skip-don't-guess behaviour, a scripted three-turn game, determinism, and loose sanity bands on the three fixtures. Mechanics the fixtures lack (Signets, planeswalkers, ninjutsu, crew, eminence, doublers, blink, Class levels, double-faced lands, the condition grammar, opponents' choices) are tested on a small set of hand-written cards in the same IR shape.

## First results (27 decks, 1000 games each, opponents silent)

Krenko wins on turn 7 at the median. Edgar, Karlach and Yuriko 8; Obeka, Sythis, The Ur-Dragon and Rev 9; most others 10 to 12; Omnath and Treebeard 13; Meren and Muldrotha 14; Phenax 15.

Across the 27 decks, 362 of 2,172 distinct cards (17%) had a part the kernel skipped at that point, down from 736 (34%) in the first version; with a 28th deck added it is now 352 of 2,265 (16%). Per deck it ranges from 5 of 71 (Talrand) to 28 of 83 (Samwise). What remains is a long tail of one-off conditions and keywords rather than any large family.

## Next

- The remaining skips: sagas, spell copying, alternative costs, sacrifice outlets.
- Loop detection for combo decks.
- A smarter pilot (hold-backs, sequencing).
- At the table: a real stack (responding to abilities, instant-speed card draw at end step), more cross-table statics, hold-back and threat assessment worth the name.
- A front end: the tabletop sim driving the kernel through the pilot seam.
