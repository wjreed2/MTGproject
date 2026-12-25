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
- **The stack and priority.** There is one stack for the table. A spell, an activated ability or a triggered ability goes on it with its targets already chosen. Whenever a player would get priority, state-based actions are checked everywhere and new triggers go on the stack — the active player's first, then the others' in turn order, so the active player's resolve last. Priority starts with whoever just acted (the active player after something resolves) and passes around the table in turn order; a player who acts gets priority again. Only when every player passes in a row does the top of the stack resolve, and with an empty stack the step ends. This happens in every step that has priority: upkeep, draw, each main phase, beginning of combat, declare attackers, declare blockers, combat damage, end step.
- **Keyword triggers.** Evolve, dethrone, extort, echo, vanishing and cumulative upkeep are written out as triggered abilities and run like any other (extort is paid when the mana would sit idle; cumulative upkeep is paid up to two mana a turn, then the permanent is let go).
- **Targets and fizzling.** On resolution an effect uses the targets it announced that are still legal (on the battlefield, not given hexproof or shroud against an opponent, the spell still on the stack). If every target is gone or illegal the spell or ability does nothing.
- **What players do with priority.** Counter a spell worth countering (and counter back a counterspell aimed at their own); answer removal aimed at their permanent, or a sweeper, with protection, or a pump against damage; otherwise pass. "Unless its controller pays {3}" is paid when the mana is there.
- **Holding mana.** With a counterspell, a useful protection spell, cheap instant removal or a combat trick in hand and four lands in play, the pilot leaves that much mana up (at most three) instead of tapping out. Counterspells, protection and tricks are never cast in a main phase; cheap instant removal is, but only at something that cannot wait.
- **Instant speed on other players' turns.** With priority on an empty stack: *in the declare-attackers step*, a player being attacked may kill or bounce the attacker that matters (five or more power, a commander, or lethal damage) or cast a flash creature that makes a good blocker. *In an end step*, the player whose turn is next may fire held removal at the best target worth a card, or cast a flash permanent; anyone may if the target is a must-answer.
- **Combat tricks.** *In the declare-blockers step*, the attacking player and each blocking player may cast a pump or keyword instant on a creature in a fight when that changes who dies, or on an unblocked attacker for real extra damage (or lethal). Ninjutsu happens here too, on unblocked attackers only.
- **Combat damage** is dealt in two steps when anything has first strike or double strike; what dies in the first step deals no damage in the second.
- **Rules one player sets for the others.** Read from the card's text and applied to the other seats: attack taxes (Propaganda, Ghostly Prison — paid per attacker or the creature stays home), spell taxes (Aura of Silence), "your opponents can't cast spells during your turn" (Grand Abolisher) and "only as a sorcery" (Teferi, Time Raveler), which shut off every response above, "can't gain life", "can't draw more than one card each turn" (Narset), "can't search libraries", reduced hand size, Void Winnower's even-mana-value locks, and Elesh Norn stopping enters-triggers. "All creatures…" and "creatures your opponents control…" pumps and keywords reach the other players' creatures.
- A player is out at 0 life, ten poison, 21 commander damage or an empty library. Last one standing wins; alternate-win cards win.

Seating is rotated so every deck starts in every position equally often, which is what gives the start-order numbers.

Not carried between seats, so read results with this in mind:

- **Limits of the stack model.** The order is exact; the players' use of it is a policy. Nobody holds priority to chain their own spells, nothing counters an ability, modes and the targets of nested "then" clauses are chosen on resolution rather than on announcement, first-strike damage has no priority step of its own, and delayed "at the beginning of the next end step" effects happen without using the stack. Instant-speed card draw and tutors are cast on their owner's own turn. The goldfish (one deck alone) still resolves everything at once: with no other player there is nobody to respond.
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
npm run sim:review -- --dir /tmp/decks --out /tmp/review   # pod review page for a folder of decks
```

Runs are deterministic for a given seed. About two seconds per 1000 games.

## Reviewing whether it plays sanely

`npm run sim:review -- --dir <decks>` writes a page from four-player games only (random tables of four from the folder, seating rotated). The solo numbers are no longer on it. Per deck:

- win rate against the field (25% is par), the turn it wins on, and how often it is out first;
- **win rate against each archetype**: the deck's plan (engine2 gameplan) folded into eight families, counted over games with at least one deck of that family in another seat;
- **bracket by list against bracket by speed**. By list follows `docs/bracket-estimation-plan.md` (Game Changers from Scryfall, two-card combos, extra-turn chains, land denial; 2–4 only, "unknown" when the Game Changers list cannot be loaded). By speed is the bracket whose published turn expectation the deck's own wins meet: nine in ten of them on or after turn 9 / 8 / 6 / 4 for brackets 1 / 2 / 3 / 4;
- how often it had every piece of one of its combos on the battlefield;
- the skipped-parts table.

A dozen complete games are drawn as **timelines**: one lane per player, one dot per turn in turn order, a branch from the acting player's dot to another lane for life taken from that player, a cross where a player goes out. Hovering a turn shows its log and the table's state after it. Read a game with a deck you know. If the plays look wrong, the number is wrong.

On the first 28 decks the two brackets agree for 5, the deck is slower than its list for 21 and faster for 1. Slower is the expected direction: the pilot is weaker than a person, and several fast-mana and tutor lines are among the skipped parts.

### Combos

`planLinks` passes the pilot the deck's combos from engine2's interactions (axis-signature rules and detected loops). A combo piece is cast ahead of other spells, more so the more of the combo is already in hand or on the battlefield, and a tutor fetches the missing piece. The log says `combo assembled` when every piece is out. Nothing is declared a win: the loop has to actually run under the rules the kernel models (drain loops do; loops that need a sequence of activations mostly do not yet).

### Expert pilots

`makePilot({ skill })` — `'expert'` is the default; `'basic'` is the earlier pilot, kept so the two can be compared. `simulatePod(decks, { skills: [...] })` sets it per deck. `'expert-attack'`, `'expert-mull-counter'` and so on are expert with those parts switched back to basic, for measuring what each part is worth (parts: `attack`, `kill`, `crack`, `lead`, `trade`, `dork`, `dblock`, `chump`, `threat`, `pthreat`, `counter`, `mull`, `mana`, `sweep`, `target`; at a live playtest table only: `emerge`, `warp`, `exert`, `venture` — docs/30).

What an expert does differently:

- **Attacks.** First looks for a player who dies this turn (through that player's best blocks, or to 21 commander damage) and commits exactly what that takes, the most dangerous such player first. The rest go where they get through, leaning on the most dangerous player. Then it checks the swing back: if any one surviving opponent would kill it through the blockers left home, it pulls back the least useful attackers until that is no longer true — unless blocking would not save it anyway, in which case it races. Mana creatures and tap-ability engines do not attack for one or two.
- **Who is dangerous.** A player is ranked on board, cards in hand, mana, engines and combo pieces out, not only life. A permanent is ranked on what it does (triggers, engine roles, being part of its owner's combo) as well as its size; removal goes to the best target, with a lean towards the leading player's.
- **Blocks.** Two smaller creatures double-block a big attacker when that kills it for less than it is worth. Spare tokens chump big attackers when the hit would leave the player in range of the rest of the table, not only when it is lethal.
- **Counterspells.** A spell is judged on what it does: a sweeper into our board, an extra turn, the piece that completes its caster's combo, or removal aimed at something of ours that matters. A big body alone needs to cost six or more.
- **Mulligans.** The first is free, so a seven-card hand must do something: three or four lands with an early play, two lands only with ramp or two cheap spells, five only with enough to cast.
- **Mana.** When the first-choice spell would strand mana nothing else fits into, a nearly-as-good spell that spends more is cast instead. A sweeper is also cast to survive a board that would kill next turn.

Measured over 1,600 four-player games with two expert and two basic seats on the same decks, expert seats won 52.8%. Nearly all of that is the attack logic (expert against expert-without-it: 56.6% over 480 games); the other parts are each within noise at that sample. Deck strength decides far more games here than these decisions do.

### Learning

The pilot's judgment calls are numbers (`PARAM_DEFAULTS` in `pilot.js`): how hard to lean on the most dangerous player, how seriously to take the swing back, how willing to trade in attacks and blocks, how hard to dig for combo pieces, how picky to be with removal, when to sweep, whether to hold mana up, how strict to be with opening hands, when to cast the commander, where ramp sits, and when to chump. `makePilot({ params })` overrides them; `simulatePod` and `tracePod` take `params` per deck or a `learned` map keyed by commander.

`scripts/sim-tune.js` learns them per deck by self-play. For one deck it plays pods against the rest of the pool, varies one call at a time, and keeps a change only when it wins at least 1.5 points more of the tuning games **and** at least 1 point more of a second, fresh set. Both sides of every comparison play the same pods and shuffles. A third set that nothing was chosen on gives the reported gain; a deck whose learned settings do not beat the defaults there keeps the defaults. Opponents always play the defaults, so every deck learns against the same field.

    node scripts/sim-tune.js --dir <decks> --out <learned.json> --jobs 6
    node scripts/sim-review.js --dir <decks> --learned <learned.json>

The review page then plays each deck with what it learned and lists the changes in words. The gains are small — deck strength decides most games — and with 28 decks tested on a dozen calls each, some accepted changes are luck: read the holdout column, not the tuning numbers.

### The sampled-turn audit

A second check, independent of the tests: 200 seat-turns were drawn at random from four-player games (the board before, the log of the turn, the board after, and the oracle text of every card involved) and each was checked by hand against the rules. 99 were clean, 65 had at least one rule broken, 16 were suspect and 20 only showed a card doing less than its text.

The broken rules came from a small number of causes, all fixed and each now covered by a kernel test:

- A permanent with two mana abilities (pain lands, Talismans, Cavern of Souls) paid for two mana. "Spend this mana only…" was ignored.
- A cost inside a trigger ("you may pay {3}. If you do", "you may sacrifice this land. If you do", "sacrifice this unless you discard a card", cumulative upkeep) was not charged but the effect happened.
- "Whenever one or more creatures…" fired once per creature.
- Effects went to the wrong player or zone: tutors that put the card on top, Cultivate, "that player's library", a tucked creature going to the caster's library (which left a commander in two zones).
- "Attach it" attached the card with the ability, not the Equipment.
- "…instead" did both things (Scute Swarm). "Enchantment creatures" meant either type. Creatures sized by a count entered as 0/0.
- "Creatures your opponents control enter tapped", "can't be countered" granted by another permanent, "skip your draw step", protection from a colour when blocking, and "for each creature on the battlefield" were not applied across the table.
- Token copies that should leave at end of combat stayed. A reconfigure Equipment attacked while attached.
- Pilot: a bounce land played as the only land returned itself every turn; players fed Desecration Demon on their own turn; fetch lands were never used.

Added since: phasing out everything you control (Teferi's Protection: life total locked, permanents out of reach until your next turn, held for a sweeper), annihilator, and mill doubling (Bruvac).

Still open from the audit, and so still visible in results: phasing a single permanent, pain-land damage (only lands whose single mana ability deals damage, such as Ancient Tomb, charge it), cast triggers that draw "the difference", Auras with no legal host staying on the battlefield, and several one-card effects listed in the skipped-parts table. The pilot still sometimes passes with castable spells, and does not always attack with a lethal board.

Boards that double without limit are stopped at 1,000 permanents, and at 64 token copies of a card that triggers itself; both are logged as skipped parts.

## Rules added after the audit

- **Modes and targets on announcement.** A modal spell's modes are chosen as it is cast, with the targets of the chosen modes and of nested effects; a spell whose every target is gone fizzles.
- **Chaining on the stack.** A player keeps priority after casting and may respond to their own spell; `copy_spell` puts a copy above the original (Zada-style "copy it for each other creature" included). Countering a copy just removes it.
- **Alternative costs.** Evoke, dash, blitz, spectacle, suspend (time counters come off each upkeep), madness (cast as it is discarded), miracle (cast as the first card drawn in a turn).
- **From the graveyard.** Unearth (haste, exiled at the end step or if it would leave), encore (a hasty token copy per opponent, sacrificed at the end step), dredge (replaces a draw when the pilot would cast the card again).
- **Prepared and paradigm** (the two-part cards from the 2026 sets), token abilities read from token text (mana, life, draw, Lander search, role Auras, equip), phasing all of a player's permanents with a locked life total, annihilator, mill doubling.

- **Sacrifice engines.** `sacOutlets()` lists abilities, mana or not, whose cost sacrifices another creature (Ashnod's Altar, Viscera Seer). The pilot feeds one a creature that comes straight back (persist, undying), one it can buy back while deaths pay, or spare tokens into a drain when that kills someone. It is played one activation at a time, so a loop that is truly unbounded runs until it wins and one that is not stops when its fuel does — there is no "declare it infinite" shortcut.
- **Sagas.** A lore counter as it enters and after each draw step; the chapter reached triggers; sacrificed after the last one (by end of turn).
- **Two halves.** Either half of a split card may be cast; aftermath halves only from the graveyard. An adventure resolves, the card waits in exile and its creature half is cast from there. A Room enters with one door open and the other can be unlocked for its cost.
- **Other players' permanents.** `gain_control` (for good, or until end of turn with untap and haste when the card says so — the card returns to its owner's zones when it leaves), `fight` and one-way "bites", tap-down (with "doesn't untap"), graveyard hate, clones and token copies of opposing permanents, removal Auras (can't attack or block; "loses all abilities" blanks the creature and sets its size), phasing one permanent out until its controller's next untap.
- **Copies of abilities** on the stack, triggers granted in quotation marks by Equipment, Auras and lords, "untap … during each other player's untap step" (Seedborn Muse), and every creature, land and artifact subtype in the catalog as a known word (`engine2/sim/subtypes.json`).

- **Other players' cards.** `borrow()` leaves the card exiled on its owner's side and puts a stand-in in the borrower's exile; cast or played it is the borrower's, and it goes to its owner's graveyard, hand or library when it leaves. Used by "exile the top card of each player's library… you may cast/play" (Etali, Brainstealer Dragon, Gonti, Grenzo, Nashi, Plargg and Nassari), casting from a player's hand or graveyard (Silent-Blade Oni, Tinybones), free casts from your own graveyard (Dreadhorde Arcanist) and the command zone (Geode Golem, Hellkite Courser). "Mana of any type" is honoured.
- **Standing permissions.** `castFromOptions()`: spells from the top of the library (Conspicuous Snoop, Case of the Locked Hothouse, Bolas's Citadel for life), from the graveyard once a turn or once per permanent type (Rivaz, Muldrotha), and "you may cast this card from your graveyard" (Squee).
- **Amounts by formula.** Devotion, counters on the source, mana spent to cast it, X paid for a permanent, the sacrificed creature's power, total attacking power, colours among your permanents, a removed or returned card's mana value, life a player lost this turn, cards drawn this turn, poison counters, outlaws, "for each opponent", d20 results, and counted static pumps ("+2/+2 for each other enchantment on the battlefield").

Still not modelled: morph, bestow, prototype, meld, soulbond, hideaway, boast, devour; abilities whose cost is something other than mana, tap, sacrifice, discard, life or a counter; lands that become creatures; a tail of one-card conditions, filters and granted abilities (about 160 cards across the 28 decks have one such part — the review page lists them).

## Tests

`scripts/sim-kernel-test.js` (in `npm test`): mana and payment, Krenko doubling, lords, Impact Tremors, cost changes, the skip-don't-guess behaviour, a scripted three-turn game, determinism, and loose sanity bands on the three fixtures. Mechanics the fixtures lack (Signets, planeswalkers, ninjutsu, crew, eminence, doublers, blink, Class levels, double-faced lands, the condition grammar, opponents' choices) are tested on a small set of hand-written cards in the same IR shape.

## First results (27 decks, 1000 games each, opponents silent)

Krenko wins on turn 7 at the median. Edgar, Karlach and Yuriko 8; Obeka, Sythis, The Ur-Dragon and Rev 9; most others 10 to 12; Omnath and Treebeard 13; Meren and Muldrotha 14; Phenax 15.

Across the 27 decks, 362 of 2,172 distinct cards (17%) had a part the kernel skipped at that point, down from 736 (34%) in the first version; with a 28th deck added it is now 352 of 2,265 (16%). Per deck it ranges from 5 of 71 (Talrand) to 28 of 83 (Samwise). What remains is a long tail of one-off conditions and keywords rather than any large family.

## Next

- The remaining skips: sagas, spell copying, alternative costs, sacrifice outlets.
- Loop detection for combo decks.
- A smarter pilot (hold-backs, sequencing).
- At the table: players who use priority better (holding it, instant-speed card draw at end step, countering abilities), more cross-table statics, hold-back and threat assessment worth the name.
- A front end: the tabletop sim driving the kernel through the pilot seam.

### The judge

`scripts/sim-judge.js` plays traced pods and hands each game to Claude one player-turn at a time — the log,
the cards still in hand, the unspent mana, every board — through the `claude` CLI on the logged-in
subscription (the same runner the semantics extraction uses). It returns a 0–10 score per turn and a list of
misplays in a fixed vocabulary (`unspent_mana`, `should_have_cast`, `sequencing`, `bad_attack`,
`missed_attack`, `bad_target`, `pointless_cast`, `wasted_activation`, `missed_land_drop`, …), plus
`engine_suspect` for anything that looks like a rules error rather than a choice.

    node scripts/sim-judge.js --dir <decks> --out judge.json --games 24 --jobs 6
    node scripts/sim-judge.js --learn judge.json --dir <decks> --out learned.json [--learned learned.json]

`--learn` turns repeated complaints into candidate lessons per deck: a pilot setting, or a card note
(`params.cards = { 'Card': { cast: ±n, activate: false } }`, read by the pilot). A lesson is kept only if
self-play does not contradict it — a setting must win more, a card note must not lose — because the judge is
reading a terse log and can be wrong.

Every deck is played by the same pilot, so complaints that recur across decks are fixed once in the pilot or
the rules, not learned per deck. That list is [`28-sim-judge-todo.md`](28-sim-judge-todo.md). The first
98 judged games found, among others, flashback cards being recast without limit and land searches fetching
any card; both are fixed and covered by kernel tests.
