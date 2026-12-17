# Pod sim — to-do list from the AI judge

Source: `scripts/sim-judge.js`, 24 judged four-player games (772 player-turns, 36-deck pool,
judge model `sonnet`, 2026-12-04). Mean turn score 7.8 / 10, 535 notes.

Only items that showed up in **at least two different decks** are listed, because every deck is
played by the same pilot and the same rules engine: one fix here helps all of them. Deck-specific
leftovers are for per-deck lessons (`sim-judge.js --learn`), not this list.

Counts are judge notes, not verified bugs. "Decks" is how many different decks the judge raised it in.
`[done]` = fixed on `feature/engine2-sim`; `[part]` = partly fixed.

## A. Pilot (how the players choose)

### Mana and land drops
- [x] **A1. Pick the land that lets you cast something this turn.** Leads a colourless/utility land or the
  wrong basic and strands a one- or two-drop; plays a tapped land on a turn it had a play, and an untapped
  one on a turn it had none. *14 decks* (Rakdos, Sram, Grazilaxx, Treebeard, Muldrotha, Xyris, Winter,
  Korvold, Sythis, Ulalek, Kalamax, Kozilek, Titania, Omnath).
- [x] **A2. Don't pay life for an untapped shock land with nothing to spend the mana on.** *4 decks.*
- [ ] **A3. Fetch before you spend, and fetch the colour you are missing.** Cracks fetch lands after casting;
  land searches take a basic that leaves green/blue cards stranded. *5 decks.*
- [ ] **A4. Use extra land drops** (Exploration, Azusa, Dryad of the Ilysian Grove). *2 decks, 14 notes.*
- [x] **A5. Mana rocks and cost reducers first.** Sol Ring, Medallions, Nightscape Familiar cast after the
  spells they would have paid for. *8 decks.*
- [ ] **A6. Spend the mana you have.** `[part]` — "hold mana up for responses" is now off by default (+2.0 pts for the deck that switches, 22 of 32 decks up); commander-in-zone, cheap leftovers and mana sinks still open. 71 notes in 21 decks, three shapes:
  - commander affordable and left in the command zone (*10 decks*);
  - one to three mana floating with a cheap card in hand (*8 decks*);
  - spare mana with a useful ability on the table: Scavenging Ooze, Burnished Hart, Voltaic Key,
    Karn's Bastion, Food, the commander's own ability (*6 decks*).
- [ ] **A7. Stop paying optional taxes that cost more than they deny** (Smothering Tithe, Rhystic Study,
  Mystic Remora, echo) when the mana would have deployed a real card. *5 decks.*

### Ordering within a turn
- [ ] **A8. Payoff before the thing that triggers it.** Landfall creature before the land drop; Purphoros /
  Impact Tremors before the token maker; Puresteel Paladin before the equipment; Chulane before the
  creatures. *7 decks* — several judged as missed wins (Krenko + Purphoros).
- [ ] **A9. Before or after combat, on purpose.** Anthems, equips and damage boosters before attacking
  (*3 decks*); instants and mana-making attackers after or during combat when that is what pays
  (Kalamax, Korvold; *2 decks*).

### Sweepers and removal
- [ ] **A10. Cast the sweeper when behind.** `[part]` — the pilot now counts what the sweeper kills on each side (one-sided sweeps go sooner); −X/−X sweepers (Toxic Deluge, Massacre Wurm) are still not recognised as sweepers. Toxic Deluge, Winds of Rath, Divine Reckoning, Starfall
  Invocation, Massacre Wurm, All Is Dust, Blasphemous Act held (or discarded) while facing a wide board,
  including one-sided cases. *9 decks* — the single most costly pattern the judge found.
- [ ] **A11. Use the bigger mode when it is affordable:** overload (Cyclonic Rift), kicker (Thieving
  Skydiver), X > 0 (Everflowing Chalice). *4 decks.*
- [ ] **A12. Aim removal at what is winning the game.** Premium removal on a harmless or recastable
  commander; artifact removal on a mana rock instead of the engine; burn to the face instead of the
  engine creature. *9 decks.*
- [ ] **A13. Don't cast a spell that can do nothing.** No target, empty graveyard, nothing to copy or
  counter, anthem with no creatures. *9 decks.* `[part]` — graveyard-return spells and abilities now
  need a card to return (Reanimate, Victimize, Goblin Welder, Hall of Heliod's Generosity).
- [ ] **A14. Hold instants and flash creatures for the right moment** rather than main phase. *3 decks.*

### Combat
- [ ] **A15. Attack the open player; take lethal when it is there.** `[part]` — swarm attacks added (far more attackers than blockers); the judge's missed-attack rate has not dropped yet. Large armies stay home against a
  player with no untapped blockers or at single-digit life. *10 decks.*
- [ ] **A16. Finish one player instead of spreading damage**, and prefer the real threat over the weakest
  seat. *6 decks.*
- [x] **A17. Attack planeswalkers.** Nobody does; a 1-loyalty walker survived repeatedly. *5 decks.*
- [ ] **A18. Don't swing the last blocker (or the only flyer) for 1–3 damage when facing lethal.** *10 decks.*
- [ ] **A19. Don't attack the commander / engine creature into untapped blockers for nothing.** `[part]` — double-block guard added; bad-attack rate unchanged so far. *7 decks.*

### Permanents with choices
- [ ] **A20. Equipment.** Free or cheap equips ignored; Boots/Greaves never moved to the commander;
  equip before attacking. *6 decks* (Sram scored lowest in the pool because of this).
- [ ] **A21. Planeswalkers.** Take the minus that wipes a board or wins; don't minus for nothing. *4 decks.*
  `[part]` — a minus that needs a graveyard card now waits for one.
- [ ] **A22. Don't activate an ability that cannot do anything** (Mana Vault's untap when untapped, Tomb of
  the Spirit Dragon for 0, Spinerock Knoll before damage). *6 decks.* `[part]` as A13.
- [ ] **A23. Optional "you may sacrifice / discard" costs** taken when they hurt (Braids, Arisen Nightmare
  eating lands while land-light). *2 decks.*

### Card selection
- [ ] **A24. Discard the worst card, not the best.** Sweepers, removal, counterspells and Sol Ring thrown
  away to hand size or a loot while uncastable cards are kept; cast what you can before cleanup. *6 decks.*
- [ ] **A25. Tutor for something that matters** (Demonic Tutor for Lotus Petal, Stoneforge for Paradise
  Mantle). *2 decks.*
- [ ] **A26. Symmetrical effects that help the table more than you** (wheels, Braids, Conjurer Adept, extra
  draws into an opponent's punisher). *3 decks.*
- [ ] **A27. "Each player/any target" effects pointed at yourself by mistake** (Contagion Engine on own
  board, Jace milling the wrong library). *2 decks.*

## B. Rules engine (what the cards do)

Judge-reported; each needs a look before it is called a bug. Grouped by mechanism, since one mechanism
covers many cards.

- [x] **B1. Flashback cards recast for their normal cost, any number of times.** Reminder text was read as
  "cast this from your graveyard". Confirmed and fixed (Faithless Looting, Think Twice, Viral Spawning). `[done]`
- [x] **B2. Land searches with no filter fetched any card, for the wrong player** (Path to Exile, Ghost
  Quarter, Assassin's Trophy, Boseiju: an artifact, a creature and a planeswalker were "fetched").
  Confirmed and fixed: the text's "basic land card" is honoured and the permanent's controller searches. `[done]`
- [x] **B3. Runaway mana crashed a game** (stack overflow in Omnath). Capped. `[done]`
- [ ] **B4. "Sacrifice, then search" fetches nothing:** Scapeshift (sacrificed every land), Springbloom Druid,
  Entish Restoration, Solemn Simulacrum. *4 cards, 3 decks.*
- [ ] **B5. Effects that resolve and do nothing:** Reanimate, Incite Rebellion, Braids' life loss, living
  weapon's Germ, An Offer You Can't Refuse's Treasures, Syr Konrad, Meren's end-step return, Kozilek's draw,
  Formless Genesis, Inscription of Abundance, Ring of Evos Isle. *11 cards, 8+ decks.*
- [ ] **B6. Triggers firing when they should not, or too often:** once per creature instead of once
  (General Kreat), once per player (Epochrasite), on the wrong zone (Secrets of the Dead and Melek on casts
  from hand), on itself (Zada). *5 cards, 5 decks.*
- [ ] **B7. Static "can't" rules ignored:** Solitary Confinement (damage to its controller), Silent Arbiter
  (one attacker), shroud vs equip. *3 cards, 3 decks.*
- [ ] **B8. Auras and removal attached to illegal things:** Darksteel Mutation on an Equipment, Animate Dead
  on a creature already on the battlefield, Lignify with no target. *3 cards, 3 decks.*
- [ ] **B9. Mana accounting:** more mana spent than existed (Destiny Spinner seven times on eight lands, a
  summoning-sick Dryad Arbor tapped), Equipment cast for 0 under Cid, lands that seem to make nothing
  (Fortified Village, Twilight Mire). *6 cards, 5 decks.*
- [ ] **B10. A permanent that is cast and never arrives** (Avatar Aang, Consuming Aberration; Edgar, Charmed
  Groom "dying" on cast). *3 cards, 3 decks.*
- [ ] **B11. Effects that hit the wrong player** (Mana Breach bounced an opponent's land). *1 card, seen
  from 2 decks.*
- [ ] **B12. A commander whose own text is skipped drags the deck far below par** (Kalamax, Winter, Yuma;
  plus the four Avatar bending mechanics). *4 decks.*

## C. Tooling
- [ ] **C1. Skipped-parts report charges the skip to the wrong card and deck** (one Elf filter listed against
  ~40 cards). The "cards with a skipped part" count is overstated until this is fixed.
- [ ] **C2. Quiet log lines.** 271 of 484 activations printed no effect; some are real no-ops (A22), many are
  effects that simply do not log. The judge can only be as good as the log.
- [ ] **C3. Judge sample is uneven:** 1–5 games per deck. Re-judge after the fixes above, more games on the
  decks with one game (Yuriko, Edgar, Ur-Dragon, Atraxa, Phenax, Kotori, Aang, Rev).

## Update: 98 games (3,115 player-turns)

Three more judging sets (74 games, 18 judges at once) were run on the engine with B1–B3 and the
graveyard-target check fixed. Mean turn score 7.88. Every pattern in section A held up, in more decks:

| Category | Notes | Decks (of 36) |
|---|---|---|
| Wrong order (A1, A3, A5, A8, A9) | 321 | 36 |
| Held a card it should have cast (A6, A10) | 318 | 36 |
| Unspent mana (A6) | 214 | 36 |
| Bad attack (A18, A19) | 152 | 35 |
| Missed attack (A15–A17) | 142 | 31 |
| Pointless cast (A13, A11) | 116 | 29 |
| Bad target (A12, A27) | 111 | 30 |
| Wasted activation (A22) | 55 | 20 |
| Missed land drop (A4) | 51 | 7 |
| Suspected rules error (B) | 390 over 197 cards | 35 |

Lowest mean scores: Kozilek 6.9, Sram 7.0, Omnath 7.2, Daretti 7.4, Chulane 7.4. Highest: Atraxa 8.6,
Edgar 8.5, Gornog 8.5, Rakdos 8.5.

**Fixes the judge confirmed.** In the 74 games after the fixes it raised Path to Exile's search 0 times
(was 2), repeated flashback casts 0 times (was 3+), Goblin Welder with no target 0 times (was 3), Reanimate
doing nothing once (was 3).

**New or sharper items (two or more decks):**
- [ ] **A28. Everflowing Chalice (and other X/multikicker spells) cast for X = 0.** 10 notes, 4 decks. (Extends A11.)
- [ ] **A29. Bojuka Bog / Evolving Wilds / Terramorphic Expanse timing:** Bog spent on an empty graveyard,
  fetch-tapped lands not played on the idle turn. 18 notes, 4 decks each. (Extends A1.)
- [ ] **A30. Cards worth holding until they do something** — Dualcaster Mage with nothing to copy, Crop
  Rotation, rituals with nothing to ramp into. 13 notes, 2–3 decks each. (Extends A13.)
- [ ] **B13. Solitary Confinement does not prevent damage** — now 7 notes from 6 decks. Promote within B7.
- [ ] **B14. Silent Arbiter's one-attacker / one-blocker limit ignored** — 8 notes, 3 decks.
- [ ] **B15. Animate Dead attaches to the wrong creature** (a creature already on the battlefield) — 11 notes, 2 decks.
- [ ] **B16. Darksteel Mutation: the creature keeps its abilities; can land on non-creatures** — 7 notes, 4 decks.
- [ ] **B17. Mana Breach bounces the wrong player's land** — 9 notes, 4 decks.
- [ ] **B18. Tutors that log no search** (Demonic Tutor, 5 notes, 3 decks) — may be logging only (C2); check.
- [ ] **B19. Reality Shift: no manifest for the creature's controller** — 3 notes, 3 decks.
- [ ] **B20. Maximum hand size not enforced in some state** (30 cards held) — 3 notes, 3 decks.
- [ ] **B21. Mana sources that never untap or make mana they should not** (Arcane Signet staying tapped,
  Exotic Orchard with no opposing lands, Thieving Varmint) — 2 decks each.

## D. Loud single-deck items

Each of these shows up in one deck only, but so often that it decides how that deck plays. They are on
the list in their own right. Notes are counts across the 98 judged games.

- [ ] **D1. Meren of Clan Nel Toth — end-step trigger returns nothing** (12 notes). The commander's whole
  engine; Meren sits at ~10% wins.
- [ ] **D2. Daretti, Scrap Savant — the −2 prints no sacrifice and no returned artifact** (11 notes). Either
  the "sacrifice an artifact; if you do" clause never completes or it is not logged. Daretti wins ~1%.
- [ ] **D3. Edgar, Charmed Groom — "dies" and transforms the moment it is cast** (7 notes), with no removal
  or sacrifice in the log.
- [ ] **D4. Avatar Aang — the commander is cast and never appears on the battlefield** (6 notes). Transforming
  double-faced commander; the deck wins ~4%.
- [ ] **D5. Zada, Hedron Grinder — triggers on its own casting** (6 notes); it should only trigger on an
  instant or sorcery that targets only Zada.
- [ ] **D6. General Kreat, the Boltbringer — attack trigger fires once per Goblin** (5 notes) instead of once
  per attack.
- [ ] **D7. Thieving Varmint — its restricted mana pays for the player's own spells** (5 notes).
- [ ] **D8. Fortified Village — seems to make no mana** (4 notes).
- [ ] **D9. Rupture Spire — stays without paying {1}** (4 notes).
- [ ] **D10. Eater of the Dead — dozens of untap activations with no payoff** (4 notes; a loop the pilot
  should not start).
- [ ] **D11. The Darkness Crystal — activation does nothing and it stays tapped** (4 notes).
- [ ] **D12. The Ur-Dragon — attack trigger repeats several times in one combat; Miirym copies Dragons other
  than the one entering** (3 notes).
- [ ] **D13. Coat of Arms — pumped Goblins deal almost no damage** (3 notes).
- [ ] **D14. Yenna, Redtooth Regent — the token copy is created and then missing** (3 notes); likewise
  **Formless Genesis** (3 notes).
- [ ] **D15. Catalyst Stone — discounts spells that are not flashback** (3 notes).
- [ ] **D16. Wreck and Rebuild — returns no land** (3 notes); **Lignify** leaves the creature unchanged (3 notes).
- [ ] **D17. Idol of Oblivion — activated with no token created this turn** (3 notes).
- [ ] **D18. Sram, Senior Edificer — free equips never used** (pilot; the reason Sram scores 7.0). Covered by
  A20, listed here because it is this deck's whole plan.
- [ ] **D19. Yuriko, the Tiger's Shadow — ninjutsu not used; hard-casts Ninjas instead** (pilot; 6 notes).
- [ ] **D20. Titania / Omnath — extra land drops unused** (pilot; 51 notes across the landfall decks). Covered by A4.

## Suggested order
1. A10, A15, A17, A18 — sweepers and attack/no-attack decisions; these are the ones judged as lost games.
2. A1, A5, A6, A8 — land choice, rocks first, spend the mana, payoff first; the most frequent.
3. D1–D6 — the commander-level ones (Meren, Daretti, Edgar, Aang, Zada, Kreat); each cripples a whole deck.
4. B4–B21 — verify each, fix the real ones.
5. A20, A24, A12 — equipment, discards, removal targets.
6. Re-judge (C3) and compare the mean turn score and win rates before and after.

## Measured so far
- Reserve off by default: baseline 25.1% → 27.1% for the switching deck over 32 decks × 240 games.
- Sweeper toll and land choice (A1, A2, A10): 50.6% over 480 games and 49.7% over 4,800 games against the pilot
  without them — no win-rate effect either way. Win rate is too blunt for these; whether they worked is a
  question for the next re-judge (do the "wrong land" and "held sweeper" notes drop?).
- Attack bundle (A15 swarm, A17 planeswalkers, A19 double-block guard): 49.9% over 2,880 games; swarm alone 49.7%
  over 1,920; mana rocks first (A5) 49.8% over 640. No win-rate effect.
- **Re-judge of the same 24 pods** (seed 2) after A1, A2, A5, A6-reserve, A10, A15, A17, A19: mean turn score
  7.80 → 7.93. Per 100 turns: unspent mana 9.2 → 7.0, held a card it should have cast 9.7 → 6.9, wasted
  activation 2.7 → 2.0, planeswalker mentions 1.9 → 0.8. **Not improved:** wrong order 9.5 → 9.1, bad attack
  4.7 → 5.0, missed attack 4.0 → 4.2, bad target 3.4 → 4.8, suspected rules errors 13.1 → 13.2. One batch of
  24 games each side, so differences of a point or so are within the judge's own noise.
- **Third judge round, same 24 pods**, after the attack discipline, payoff-first ordering and the rules fixes
  (Meren, Daretti, Edgar/Aang P/T, Zada, Kreat, basic-land searches, Scapeshift, Silent Arbiter, Solitary
  Confinement, Animate Dead, Darksteel Mutation/Lignify):

  | per 100 turns | first | second | third |
  |---|---|---|---|
  | mean turn score | 7.80 | 7.93 | 8.05 |
  | all notes | 69.3 | 64.4 | 58.4 |
  | suspected rules errors | 13.1 | 13.2 | 9.9 |
  | wrong order | 9.5 | 9.1 | 8.2 |
  | unspent mana | 9.2 | 7.0 | 6.5 |
  | pointless cast | 3.4 | 3.7 | 1.8 |
  | bad attack | 4.7 | 5.0 | 3.9 |
  | missed attack | 4.0 | 4.2 | 4.1 |
  | held a card it should have cast | 9.7 | 6.9 | 9.9 |

  Done since the list was written: B4, B6, B7 (Arbiter, Confinement), B8, B13–B16, D1–D6. Daretti 1% → 7% wins,
  Avatar Aang 4% → 10%.
- **Fourth judge round, same 24 pods**, after sweeper timing, overload, shrink effects reaching opponents, and the
  commander text for Gornog, Lathril, Kalamax, Winter and Yuma:

  | per 100 turns | first | second | third | fourth |
  |---|---|---|---|---|
  | mean turn score | 7.80 | 7.93 | 8.05 | 8.16 |
  | all notes | 69.3 | 64.4 | 58.4 | 56.1 |
  | suspected rules errors | 13.1 | 13.2 | 9.9 | 9.9 |
  | wrong order | 9.5 | 9.1 | 8.2 | 7.0 |
  | unspent mana | 9.2 | 7.0 | 6.5 | 6.3 |
  | wasted activation | 2.7 | 2.0 | 1.9 | 1.0 |
  | held a card it should have cast | 9.7 | 6.9 | 9.9 | 6.9 |
  | bad attack | 4.7 | 5.0 | 3.9 | 3.8 |
  | missed attack | 4.0 | 4.2 | 4.1 | 4.6 |
  | bad target | 3.4 | 4.8 | 3.9 | 4.2 |

## Found in the fourth round (fixed after it was judged)

Two mana bugs the judge kept describing as "cast with too little mana" and "this land never makes mana". Both were
real, and both had been dismissed earlier as misreads:

- **A land or rock whose mana is written as a choice of modes made no mana at all** — Temples, check and filter
  lands, the coloured half of pain lands and Talismans. 52 cards across 20 of the 36 decks. A Temple was a land
  that never tapped; a pain land was colourless only.
- **A tri-land written `{U}/{B}/{R}` made all three at once** (Xander's Lounge in the Obeka deck: three mana from
  one land, which is how a four-mana commander came down on turn two).

Every win rate and every judge round above was measured with those two bugs in place, so the per-deck numbers
need re-measuring; decks heavy in Temples and pain lands were playing short on mana and colours.

Also fixed in this pass, each checked in a trace before and after:

- "Gets -N/-N" and "-X/-X" never reached an opponent's creature (Massacre Wurm, Toxic Deluge, Deluge of Doom,
  Drown in Ichor, Silumgar), and a spell worded "-X/-X" pumped the caster's own creatures instead.
- Overload was not a cast mode: Cyclonic Rift only ever bounced one thing.
- "Search your library for a card" found nothing (Demonic Tutor) — a regression from the text-derived search filter.
- "Each player creates…" gave tokens to nobody but the caster (Rendmaw).
- Kozilek's draw-to-seven, Goblin Welder's swap, Reanimate's life loss, Noxious Gearhulk's life gain, "tap N
  untapped X" costs, attack triggers that need to know the defending player.
- Mana Vault paid {4} to untap for three mana; Reanimate was spent on a one-drop.
- Tooling: `scripts/sim-judge.js --dump <dir>` writes each game exactly as the judge reads it, without judging
  (this is how the tri-land bug was found); mass removal and multi-card draws now print a line (C2); a filter
  with no source no longer blames the card being tested (C1).

**Checked and not reproduced** (the judge's reading, not the pilot's play): "Exploration's extra land drop is
never used" (it is — 13 two-land turns in 161 Titania turns, no unused drops found), "commander castable but not
cast" (two cases in 40 pods; the rest were the commander being cast later in the same turn).

Three more, found the same way:

- **Extra land drops did nothing** for Exploration, Azusa, The Gitrog Monster, Aesi, Dryad of the Ilysian Grove,
  Loot, Mina and Denn — the extraction files that sentence under two different ops and only one was read — and
  "you may play an additional land this turn" (Explore, Escape to the Wilds) was not modelled at all. Titania's
  two-land turns went from 13 to 36 in 167. The earlier "not reproduced" verdict on this was wrong: the check
  that found no unused drops was itself asking the broken rule how many drops there were.
- **A spell cast from exile went back to exile and stayed castable**, so one impulse-drawn spell could be cast
  again and again in a turn (Zada recasting a Treasure-making spell without end; one game ran for minutes).
- A self-sacrifice ramp permanent was never cashed in: Sakura-Tribe Elder, Wayfarer's Bauble, Burnished Hart.

Combat, measured against the pilot without each rule: a real card that a blocker would eat for free stays out of
a swarm attack (50.9% over 1,600 games); a commander whose abilities trigger on attacking is not held back as
"too precious" (51.1% over 1,600); keeping free-damage attackers home when the swing back is close to lethal
(49.8% over 1,200). None is a large effect; the first two are in the right direction.

Safety caps: 300 permanents per player (was 1,000) and 40 copies of one spell — a board past that decides
nothing and made single turns take minutes.

- **Fifth judge round, same 24 pods**, after the mana, land-drop and exile-recast fixes:

  | per 100 turns | first | fourth | fifth |
  |---|---|---|---|
  | mean turn score | 7.80 | 8.16 | 8.32 |
  | all notes | 69.3 | 56.1 | 50.0 |
  | unspent mana | 9.2 | 6.3 | 4.0 |
  | missed land drop | 1.8 | 2.9 | 0.0 |
  | held a card it should have cast | 9.7 | 6.9 | 5.7 |
  | wrong order | 9.5 | 7.0 | 7.0 |
  | suspected rules errors | 13.1 | 9.9 | 9.8 |
  | bad attack | 4.7 | 3.8 | 4.0 |
  | missed attack | 4.0 | 4.6 | 4.5 |
  | bad target | 3.4 | 4.2 | 3.9 |

  Combat and targeting have not moved across five rounds. Rules suspects are now a long tail: 46 different cards
  in this round, none named more than three times.

  Fixed after this round was judged: Massacre Wurm's "that player loses 2 life" hit its own controller (any
  "that player" effect on an opponent's event did); Mana Breach bounced an opponent's land whoever cast the
  spell; Braids's second half was missing and it sacrificed lands; Dispel countered creature spells; Sword of
  Feast and Famine made its own controller discard; Miirym copied the best Dragon out, not the one entering;
  Thought Vessel; Extravagant Replication copying a legendary; Eater of the Dead untapping with nothing to exile;
  Tireless Provisioner taking Food over Treasure.

Combat and timing, after the fifth round (each against the pilot without the rule):

- The stay-home guard now asks who can block what. It used to count heads: every creature kept home was assumed to
  stop the opponent's biggest attacker, so a ground 7/7 stayed back against a sky full of Drakes, and a player
  already dead on board never raced. Now an attacker is only pulled back if its staying home lowers the worst
  swing back. 50.5% over 1,600 games.
- A mana creature or a creature with abilities is not swarm fodder (Fyndhorn Elves into a 3/3, Baral into a
  deathtouch blocker); tokens and plain bodies are. 50.9% over 1,600.
- An attacker nobody on that side can block may be sent at an opponent's planeswalker instead of another
  player's face. 49.9% over 1,920 — no win-rate effect; it is here because five rounds of notes asked for it.
- The pilot asks the rules whether a land would enter tapped (Temples, tri-lands and check lands were invisible
  to the old text check); Lotus Field is not one of the first three lands; a fog or a flash creature whose
  enters-effect needs a spell on the stack is not cast in its own main phase; Whitemane Lion is not cast just to
  return itself. Together 50.7% over 1,920.

- **Sixth judge round**, the same 24 pods and a fresh set of 24 (seed 5) the pilot had never been tuned against:

  | per 100 turns | fifth | sixth | sixth, fresh pods |
  |---|---|---|---|
  | mean turn score | 8.32 | 8.36 | 8.23 |
  | all notes | 50.0 | 49.3 | 53.2 |
  | bad attack | 4.0 | 2.0 | 4.6 |
  | missed attack | 4.5 | 4.1 | 3.6 |
  | bad target | 3.9 | 4.1 | 3.4 |
  | suspected rules errors | 9.8 | 8.6 | 7.6 |
  | held a card it should have cast | 5.7 | 8.0 | 8.6 |
  | wrong order | 7.0 | 6.1 | 6.4 |
  | unspent mana | 4.0 | 4.8 | 3.7 |
  | pointless cast | 3.0 | 2.9 | 5.9 |

  The fresh pods score within a tenth of the tuned ones, so the gains are not fitted to those 24 games. Bad
  attacks halved on the tuned set but not on the fresh one. "Held a card it should have cast" went up in both —
  the next thing to reproduce.

## Bending (Avatar: The Last Airbender cards)

None of the four bending mechanics did anything; a deck built on them had about thirty-five dead cards.

- **Earthbend N**: a land becomes a 0/0 creature with haste, still a land, with N +1/+1 counters; it comes back
  tapped when it dies or is exiled. The data spells it four ways (a keyword on a counter effect, a granted
  ability, bare text, a keyword with no effect at all on Earthbending Lesson) — all four are read.
- **Airbend**: exile, and the owner may cast it for {2}. Works on your own permanents (Appa) and on opponents'.
  Avatar's Wrath keeps your own best creature.
- **Firebending N**: N red mana on attack.
- **Waterbend {N}**: artifacts and idle creatures may be tapped to help pay; "unless you waterbend {2}" and an
  optional waterbend additional cost are paid when affordable. Exhaust abilities are once per game.
- "Whenever you waterbend, earthbend, firebend, or airbend" triggers, and "if you've done all four this turn".
- Yue's free noncreature spell from hand.

The Aang deck went from 9.4% to 11.3% over 480 games. Still unread in that deck: Momo's cost reduction, Katara
the Fearless doubling Ally triggers, Toph making artifacts lands, Team Avatar's "attacks alone".

## Found in the sixth round (fixed after it was judged)

Each was reproduced from a trace before it was changed.

- **A creature's own "when this dies" trigger fired once for every player at the table** (Myr Sire gave all four
  players a token). The dying object was offered as a trigger source in each opponent's game too.
- **The monarchy never moved.** Becoming the monarch did not take it from the old monarch, and combat damage to
  the monarch did not take the crown.
- Whip of Erebos's "exile it at the beginning of the next end step" exiled an opponent's creature instead of the
  one it brought back.
- "Activate only if…" was never checked (Sea Gate Wreckage with a full hand, Idol of Oblivion with no token).
- Everflowing Chalice was cast for {0} with no kicks. Multikicker now takes as many kicks as spare mana pays for
  (two at most while there are other cards to cast), and a card that is nothing unkicked waits.
- Curse of the Swine exiled one creature whatever X was; X is also capped at the creatures there are to exile.
- Chord of Calling and Eldritch Evolution found nothing ("mana value X or less" was unread).
- Bojuka Bog exiled one card, not the graveyard. Eldrazi Monument stayed with no creature to sacrifice ("if you
  can't"). Gempalm Incinerator's cycling trigger fired on any discard. Bloodletter of Aclazotz did not double.
  Incite Rebellion dealt nothing. Well of Lost Dreams drew for free. Charismatic Conqueror's opponents never
  tapped the permanent.
- Pilot: a commander taxed {4} or more is no longer the automatic first cast (four notes about recasting for
  eight over a strong card in hand). 50.2% over 1,920 games — no win-rate effect.

- The One Ring's "protection from everything until your next turn" did nothing: its controller now takes no
  damage and is not attacked until their next turn.
- Living weapon and For Mirrodin! made no token (they were listed as needing no model).
- Braids, Conjurer Adept put nothing onto the battlefield; Archfiend of Depravity made nobody sacrifice;
  Epochrasite came back from the graveyard without its counters.
- Pilot: a ritual (Dark Ritual, Battle Hymn, Brightstone Ritual) is cast only when its mana, in its colours,
  brings a card in hand or the commander within reach. 49.9% over 1,920 games.

Still open from this round: Stensia Masquerade's counter on the wrong Vampire, mobilize tokens, Surgehacker Mech,
Traitorous Greed's target, Nahiri's ultimate, Rupture Spire, High Tide, Finale of Devastation, Zada not copying
Ancestors' Aid, Muldrotha playing more than one land a turn from the graveyard, Return of the Wildspeaker,
Emrakul's turn control, Urza's Saga.

- **Seventh judge round**, after bending and the sixth-round fixes:

  | per 100 turns | sixth | seventh | sixth, fresh | seventh, fresh |
  |---|---|---|---|---|
  | mean turn score | 8.36 | 8.39 | 8.23 | 8.33 |
  | all notes | 49.3 | 48.3 | 53.2 | 46.1 |
  | suspected rules errors | 8.6 | 7.5 | 7.6 | 5.9 |
  | held a card it should have cast | 8.0 | 9.1 | 8.6 | 7.8 |
  | wrong order | 6.1 | 4.5 | 6.4 | 7.4 |
  | bad attack | 2.0 | 3.5 | 4.6 | 4.4 |
  | missed attack | 4.1 | 4.4 | 3.6 | 3.8 |
  | bad target | 4.1 | 4.4 | 3.4 | 3.0 |
  | unspent mana | 4.8 | 4.0 | 3.7 | 2.8 |
  | pointless cast | 2.9 | 2.8 | 5.9 | 3.5 |

  The fresh pods moved more than the tuned ones. Combat notes are flat again, and "held a card it should have
  cast" is now the largest pilot category on the tuned set — almost all of it is one card judged better than
  the one cast, not mana left unused.

  Fixed after this round: Curse of the Swine gave no Boars. Checked and left alone: Sram's equipment "cast for
  0" is four cost reducers in that deck stacking, which is legal.

## Seven more decks (43 in the pool)

Two of Will's own lists (Vren, the Relentless; Ingris Stingerquill — not committed) and five EDHREC average
decks chosen for archetypes the pool lacked: Prosper (play from exile), Isshin (attack triggers), Wilhelt
(Zombies), Pantlaza (Dinosaurs), Tergrid (discard). Six of their cards had no card data and were extracted.

What they showed, all fixed:

- Isshin's "triggers an additional time" on attack was unread — 8% to 24%.
- Vren: creatures an opponent controls are exiled instead of dying, and the end-step Rats count them.
- Decayed (can't block, sacrificed after attacking) and Wilhelt's "if it didn't have decayed".
- Edicts were never cast: "each opponent sacrifices a creature" sits inside a mode or a die-roll table in the
  data, so the pilot saw no target and discarded them at hand size. They are now valued at what each opponent
  would give up. A one-opponent edict with no filter in the data did nothing, and is now aimed at the opponent
  with the fewest creatures to choose from.
- "You may sacrifice a Zombie. If you do, draw a card" sacrificed the commander offering it.

- Prosper's "whenever you play a card from exile" never fired (lands count too) — 12% to 24%.

- Vren's Rat tokens were 1/1 for ever: "this token gets +1/+1 for each other Rat you control" was unread.
  6% to 27.5% over 240 games.
- Call the Spirit Dragons won the game with fewer than five Dragons (the judge had flagged it; a Wilhelt game
  ended on turn 6 to it). It now needs a different Dragon for each colour. The Ur-Dragon: 50% to 45%.

Still weak: Wilhelt (about 12%).

- **Eighth judge round, on the 43-deck pool** (different pods from the earlier rounds, so not a like-for-like
  comparison): mean 8.38, 50.2 notes per 100 turns, suspected rules errors 10.5 — up, because the new decks
  brought new cards. Thirteen of those notes were one card: Tergrid, a double-faced creature, was a 0/0.

  Fixed after it was judged: power and toughness for five more double-faced creatures (Tergrid, Birgi, Poppet
  Stitcher, Ojer Axonil, Echo of Death's Wail); amass; discover (Pantlaza); "whenever a player attacks with
  three or more creatures" (Aurelia, the Law Above); "for each experience counter you have" (Otharri);
  Kinjalli's Sunwing entering tapped because of its own "creatures your opponents control enter tapped".

  Tried and dropped: keeping decayed tokens home as sacrifice fodder (6.8% against 6.0% for Wilhelt over 600
  games — no effect). Wilhelt stays low (about 7%) with nothing obviously misread left in his list.

  Closed afterwards (all nine that were left open from this round):
  - Animate Dead no longer sits on a living creature when cast; it is only cast with a creature card to raise.
  - Consuming Aberration counts the real opposing graveyards (it was a 0/0), and its trigger turns each
    opponent's library over down to the first land.
  - Opponents' mills go through the milled seat's own `mill`, so Bruvac and The Water Crystal (+4) apply.
  - Syr Konrad never triggered at all — his "or a creature card is put into a graveyard…" clause was read as
    an unreadable condition. He now sees deaths, creature cards reaching any graveyard from elsewhere
    (`creature_card_gy`, forwarded) and creature cards leaving his controller's graveyard.
  - Aluren: creature spells of mana value 3 or less are free for every seat (commander tax still owed).
  - Darksteel Monolith: once a turn a colourless spell of mana value 3+ from hand costs {0}.
  - Contagion Engine: "When this artifact enters" fires for itself only, and puts the counters on the
    creatures of the opponent with the most.
  - Divine Reckoning: every seat keeps its best creature (the commander first), the rest are destroyed.
  - Tokens made "tapped and attacking" attack the player their maker is attacking (one each for "for each
    opponent"); the wording is also read off the token's own text.

## Tenth round: unread card text, six more decks, a stored worklist (2026-12-06)

### Six more decks (49 in the pool)

Will's Thranduil, the Elvenking list (production, read-only; not committed) and five EDHREC average decks
picked for mechanics the pool lacked: Tovolar (day/night werewolves), Satya (energy), Otrimi (mutate),
Tom Bombadil (Sagas), Maelstrom Wanderer (cascade). Of their nonbasic cards, 35–60% were already in the pool
(Tovolar 35%, Satya 41%, Otrimi 46%, Tom Bombadil 56%, Maelstrom 60%; Thranduil 39 of 80 new); 258 distinct
cards were new. One card had no semantics and was extracted locally (Marwyn, the Preserver, run
`sim-newdecks-1206`). Not pushed to production semantics.

### The worklist: `sim_unread_effects`

Everything the engine skips is now stored, one row per card and normalised reason, so the list can be worked
down instead of re-measured each time.

- `Game#skip(name, reason)` counts every call; `Game#unread()` returns `{ rows: [{ name, oracle_id, reason,
  count }], exercised: [{ name, oracle_id }] }` for a seat at the end of a game. `exercised` is every card that
  had the chance to run its text: cast, entered the battlefield, or one of its abilities resolved.
  `simulatePod()` merges both as `result.unread`. Caps that bite are recorded the same way (below), and so are
  cards with no semantics in a snapshot.
- `lib/sim-unread.js`: `ensureSimUnreadTable(db)` (additive `CREATE TABLE IF NOT EXISTS`, also run at server
  boot), `upsertUnread(db, rows, { source: 'batch'|'playtest', engineVersion })`, `listOpen(db, { limit })`,
  `counts(db)`, `setStatus(db, keys, status, note)` and `fixedCandidates(openRows, seenKeys, exercised, min)`.
  The key is sha1 of the lower-cased card name and the normalised reason (case, spacing, dashes, quotes and a
  trailing full stop do not matter); the oracle id is stored beside it. No user ids, no deck contents.
- The live playtest calls, at the end of each game, for each seat:
  `await upsertUnread(db, game.unread().rows.map(r => ({ ...r, games: 1 })), { source: 'playtest', engineVersion })`.
  Seeing a `fixed` row again reopens it; `wontfix` rows stay closed.
- `node scripts/sim-unread-report.js --dir <snapshots> [--pods 100] [--seed 1] [--min-games 5]` plays pods,
  upserts, marks rows fixed and prints the top of the open list. A row is marked fixed only when its card was
  exercised in at least `--min-games` games of that run and the reason did not recur once; a card that was
  never drawn proves nothing. Kernel-wide rows (`(kernel)`) are never auto-closed. Local DB unless
  `--allow-remote-db`.

### What is read now that was skipped

Kernel checks cover each new mechanic (`scripts/sim-kernel-test.js`, 264 → 319 checks).

- Keywords: retrace, jump-start, rebound, myriad, devour, boast, hideaway, changeling (every creature type),
  soulbond, improvise, landwalk / fear / intimidate / skulk / shadow when blocking, start your engines! and
  max speed, spree, cascade (also "Cascade, cascade" and Averna's land), mutate (merge, "whenever this creature
  mutates", all cards leave together, commander tax when cast from the command zone), daybound / nightbound
  with day and night on the table, buyback, goad (attacks each combat, not the goader; Rendmaw's Birds; the
  Impetus Auras on an opponent's creature), offspring (a 1/1 token copy) and kicker.
- **Kicker was never paid**: it sat in the moot list and every "if it was kicked" read false. It is now paid
  when the spare mana allows it.
- Additional costs: "reveal a <kind> card from your hand [or pay {N}]" (Thunderherd Migration, Titan's
  Presence and its revealed-power cap), "tap an untapped <kind> you control" (New Blood).
- Mana abilities that remove counters (Runaway Steam-Kin, Tendo Ice Bridge, Ramos) or tap other untapped
  permanents (Jaspera Sentinel, The Cabbage Merchant).
- Clones: "enter as a copy of" a permanent an opponent controls or any on the battlefield (Masterwork of
  Ingenuity), Imposter Mech's Vehicle copy, "create a tapped and attacking token that's a copy of" (Satya,
  with its pay-energy-or-sacrifice).
- "Has all activated abilities of all Elf cards in your graveyard" (Thranduil, Mirran Safehouse).
- Emblems belong to a player (a Chandra emblem had been a token on each opponent's battlefield).
- Shock lands: "If you don't, it enters tapped" is read with the sentence before it (they were always tapped).
- About sixty condition / quantity / filter phrasings: first or second spell, discarded this turn, Treasure
  mana spent, dealt damage this way, attacked alone or for the first time, cards in graveyard, milled this way
  (two sharing a type or a colour), N or more Wolves and/or Werewolves, lore counters among Sagas, no spells
  last turn, Selvala's greatest power, "attacks you or a planeswalker you control", Aclazotz's "each opponent
  who can't", Voice of Many, Moraug's attacks this turn, and others.

Bugs found on the way: Marauding Raptor's damage hit an opponent's creature; Urban Burgeoning untapped itself;
**three pool cards were art-series rows** in the snapshots (Yuriko's Clearwater Pathway and Sea Gate
Restoration, Edgar's Bloodline Keeper), so Yuriko never played that land — `sim-snapshot-deck.js` now prefers
a real card over art, token and emblem rows with the same name. Back faces now carry their own face name.

### Simplifications replaced

- Darksteel Monolith: the free cast goes to the best colourless spell in hand (most mana saved, one the pilot
  would cast), not the first of mana value 3+.
- Divine Reckoning: each seat's own pilot chooses what it keeps (`chooseKeep`): an indestructible creature
  survives anyway, so the choice goes to the best of the rest; commander and engines count above raw size.
- Fact or Fiction: the opponent splits the five cards into the piles that make the better pile as poor as
  possible (all 32 splits tried, valued with the caster's own card values); the caster takes the better pile.
- Caps: every cap that bites is now recorded as unread instead of passing silently — the permanent cap when a
  token is not made, mana from one source (60), repeat (200), spell copies (now 40, was a hard-coded 20 for
  counted copies), and the token / counter / proliferate / damage multipliers (64 / 64 / 8 / 64). The caps stay:
  each is far above what a game can use except Scute Swarm, which reaches the token-copy cap (64 triggering
  copies) and the 300-permanent cap (28 of 1,200 measured games over the whole pool); by then it has already won or the board
  is decided, and raising them only makes those games slow. MAX_TRIGGERS (20,000) and MAX_TRIGGERS_PER_FLUSH
  are loop guards and are recorded as `(kernel)` rows when hit (none in the measured runs).
- Sweep of "simplif / approximat / TODO / for now" in `engine2/sim`: what is left is the chosen creature type
  (the deck's own tribe, justified: the deck is built for it) and the conditional enters-tapped fallback for
  wordings not yet read (recorded as unread when used).

### Measured

- **Skipped text** (the 43 original decks with face stats, 400 games, seed 17): 341 cards / 389 card×reason
  pairs / 157.5 skip calls a game before this round, **227 / 258 / 60.0 after**; 126 cards gone, 12 new. The
  new ones are not regressions: back faces now named for themselves (Temple of the Dead, Jurassic Park), caps
  now recorded (Helga's mana, a Soldier token), Thieving Skydiver's "mana value X or less" (seen now that kicker
  is paid), and a few one-game rarities.
- **`sim_unread_effects`** (local, 49 decks, 150 pods = 600 games, seed 17, each run on a newer commit):

  | run | engine | card×reason rows seen | cards | open after | marked fixed (run / total) |
  |---|---|---|---|---|---|
  | 1 | 6614ad8 | 429 | 380 | 429 | — |
  | 2 | 5f9c5d6 | 419 | 350 | 433 | 46 / 46 |
  | 3 | aef3cdf | 424 | 354 | 443 | 32 / 77 |
  | 4 | e4c11d9 | 417 | 348 | 439 (365 cards) | 7 / 84 |

  "Open" grows across runs because cards drawn for the first time add rows; the fixed column is the work done.
- **New decks** (240 games each, before → after the round's fixes): Maelstrom Wanderer 15.0% → 40.8% (cascade
  now read), Tovolar 10.8% → 15.8%, Thranduil 6.3% → 7.9%, Otrimi 8.3% → 8.3% (mutate read; the deck's plan is
  slow), Satya 12.5%, Tom Bombadil 10.0%. Crash sweeps: 0 throws on both pools throughout.
- **Wilhelt** (7.0% over 400 games, out first in 43% of games against 25% expected): not an engine bug. Its
  end-step sacrifice-and-draw fires and draws (240 of 583 triggers sacrificed a Zombie); decayed Zombies,
  Endless Ranks (now read) and the commander's tokens all work. It is a list of 2/2s that attacks out and
  dies to the first sweeper or blocker wall — a pilot-defence and list problem. Its remaining unread cards
  (Zombie Master's regenerate grant, Zul Ashur, Empty the Laboratory, Distant Melody, Farmer Cotton's X) are
  each rare in its games.
- **Pilot A/B** — sacrifice choice by value (`sacval`: counters worth 2 each, decayed creatures −3), 6 shards ×
  40 pods = 1,920 games: with 961 wins, without 959. Neutral; kept for the sounder choice.
- **Speed** (200 pods = 800 games on the 43 decks, two alternating pairs against b2bb5fd): 13.82 / 13.31
  games/s before, 12.08 / 13.29 after — between 0% and 12% slower, about 6% on average. Game length is
  unchanged (median 10.1 rounds); the cost is spread over reading more text (`_chars`, state checks, casting),
  with no single hotspot.

### Judge rounds 12 and 13

24 games each, sonnet, new seeds (1206 on 5179010, 1207 on aef3cdf), compared with round 11. Different pods
each round, so these are not paired.

| per 100 turns | r11 | r12 | r13 |
|---|---|---|---|
| mean turn score | 8.38 | 7.53 | 7.68 |
| all misplays | 50.2 | 30.2 | 29.3 |
| engine_suspect | 10.5 | 0.0 | 0.7 |
| unspent_mana | 2.4 | 12.3 | 10.0 |
| should_have_cast | 5.4 | 5.2 | 6.3 |
| bad_attack | 2.1 | 3.3 | 3.4 |
| sequencing | 6.7 | 1.1 | 1.1 |

Read honestly: misplay notes fell by about 40% and engine suspicions nearly vanished, but the mean score
fell too, so the judge scored more harshly per note in 12 and 13 — the two are not on the same scale. The
largest category is now unspent mana (holding instants, a turn with nothing cast); many samples are
judgement calls (instants kept up, bounce lands entering tapped).

Round 12 found the art-series snapshot rows (Yuriko never playing Clearwater Pathway) — fixed. Round 13's
engine suspicion ("cast for 4 with only 2 lands") was real: IR that writes `{B}{R}` with `n = 2` was read as
two repeats, so Shadowblood Ridge, Orzhov Signet and Selesnya Sanctuary made four mana. Fixed in
`parseProduced` (e4c11d9), with a kernel check.

### Still unread, and why (top of the open list after run 4)

- **Morph / megamorph** (Gudul Lurker, Birchlore Rangers, Grim Haruspex): face-down casting is a whole
  subsystem (face-down 2/2s, turning up, hidden identity); they are cast face up for now.
- **Eternalize** (Fanatic of Rhonas), **foretell** (Dream Devourer), **prowl** (Hunting Velociraptor),
  **venture** (Kick in the Door), **doctor's companion** (Barbara Wright): one card each in the pool.
- **Enchant player** (Curse of Opulence): Auras attach to permanents only.
- **"Creatures are Forest lands"** (Ashaya): type-changing that would make creatures tap for mana; one card.
- **Prevention and colour choice** (Fog Bank, Flickering Ward), **Gev's enter-with-counters for each…**,
  **Destiny Spinner** animating lands, **The Reaver Cleaver** granted trigger, **Birgi** boasting twice,
  **Rishkar's Expertise** free cast, **Theater of Horrors** condition, **Mortuary Mire**, **Pox** (thirds),
  **Rith** (excess damage), **Ivy**, **Apothecary White** (tap X Foods), **Temple of the Dead** activation
  limits.
- **Caps**: Scute Swarm (above).
- **Foraging Wickermaw**: "{1}: add one mana of any colour" with no tap — a filter that nets no mana, so
  unused on purpose.

### IR to re-extract

- Shadowblood Ridge, Orzhov Signet, Selesnya Sanctuary: `add_mana` `{B}{R}` with `n = 2` (now read as one
  pair; the IR should say `n = 1`).
- Thieving Skydiver: "mana value X or less" with X from kicker, not bound in the filter.
- Dance of the Manse and HELIOS One: "mana value X" filters left unbound.
- Tovolar: the transform effect names only itself, not "each creature you control".
- Rendmaw: goad written as `grant_ability` "Goad" (read by an intercept).
- Agate Instigator's offspring filed as a kicker additional cost (read by name).
- Catalog: art-series rows share names with real cards (`sim-snapshot-deck.js` now skips them).

Note: on 2026-12-06 an accidental `semantics-extract.js --help` started a full local extraction; it was
stopped and marked aborted, but 79 staples (Sol Ring, Command Tower, Arcane Signet, the shock and fetch lands,
Rhystic Study, Cyclonic Rift, Swords to Plowshares, Demonic Tutor, Counterspell, …) were re-extracted in the
LOCAL `card_semantics` only. The deck snapshots used here predate that and are unaffected.

## Eleventh round: ten more decks, the open rules list, two covered judge rounds (2026-12-06)

### Ten more decks (59 in the pool)

Five official precons and five EDHREC average decks, picked for commanders and mechanics the pool lacked.
Lists live in the scratchpad only (not committed); every list was checked at 100 cards.

| deck | source | plan | cards new to the pool | win rate before → after (240 games) |
|---|---|---|---|---|
| Kaust, Eyes of the Glade | precon, Deadly Disguise (MKM Commander 2024) | face-down creatures | 48 | 4.6% → 6.3% |
| Sefris of the Hidden Ways | precon, Dungeons of Death (AFR Commander 2021) | venture, reanimation | 49 | 8.8% → 11.3% |
| Ranar the Ever-Watchful | precon, Phantom Premonition (Kaldheim Commander 2021) | foretell, Spirits | 53 | 14.6% → 16.3% |
| Temmet, Naktamun's Will | precon, Eternal Might (Aetherdrift Commander 2025) | Zombies, eternalize | 42 | 20.0% → 17.9% |
| Anje Falkenrath | precon, Merciless Rage (Commander 2019) | madness, rummaging | 57 | 2.1% → 4.6% |
| Y'shtola, Night's Blessed | EDHREC average | noncreature spells, drain | 33 | 37.9% → 37.1% |
| Giada, Font of Hope | EDHREC average | Angels, counters | 45 | 49.6% → 50.8% |
| Sauron, the Dark Lord | EDHREC average | the Ring, amass | 36 | 11.3% → 22.1% |
| Kaalia of the Vast | EDHREC average | creatures put in attacking | 19 | 32.1% → 34.2% |
| The Wise Mothman | EDHREC average | rad counters, mill | 38 | 7.1% → 27.9% |
| Thranduil (user deck, already in the pool) | | behold, blight | | 8.3% → 6.7% |
| Otrimi, the Ever-Playful (already in the pool) | | mutate | | 7.1% → 7.9% |

"Before" is the engine at the start of the round; "after" is af75a8c, before the round-15 fixes (`wrall.sh`, 60 pods each,
fixed seeds). At 240 games one standard error is about ±3 points, so only the moves of 5 points or more
mean anything: Sauron (the Ring), Mothman (rad counters).

- **Low** (under 12%): Kaust (a weak precon; mana-screwed in the games read), Sefris (slow; its d20 Revivify and Rod of Absorption are still unread), Anje (rummages now,
  but the list is a precon built around a commander that discards its hand), Thranduil and Otrimi (below).
- **High** (over 45%): Giada. An EDHREC average Angel deck with a strong commander; its skipped cards (Folk
  Hero's grant, Metropolis Reformer, Herald of War's cost reduction) would make it stronger, not weaker. Read
  as plausible.

400 distinct cards were new to the pool. Two had no semantics and were extracted locally (Lyra, Archangel of
Dawn and Niko Defies Destiny, run `sim-newdecks-1206b`, `--cards-from-decks` on a directory holding only the
missing names, dry run first). The 49 earlier decks were re-snapshotted from the local DB (106 cards' IR
changed; none had to be kept from the old snapshot).

### Closed from the open list

Each mechanic is handled generically, with a kernel check (`scripts/sim-kernel-test.js`, 384 → 410 checks
this round).

- **Face-down permanents** — morph, megamorph, disguise, manifest, cloak, manifest dread. Cast face down for
  {3} (plus table taxes) as a nameless, colourless 2/2 (ward {2} for disguise and cloak); turned face up for the
  printed cost at any time it pays to (attackers flipped before blocks, Kaust's free flip), megamorph's
  counter, "when turned face up" triggers and face-up replacements. Manifest and cloak from library or hand
  (Ugin's Mastery, Mastery of the Unseen, Veiled Ascension). A face-down card that leaves the battlefield is
  itself again.
- **Enchant player (curses)** — the Aura attaches to a player the pilot picks; "whenever enchanted player …"
  triggers check that player; Curse of Opulence's "each opponent attacking that player does the same";
  Paradox Haze's extra upkeep. A curse on an eliminated player goes to the graveyard.
- **Ashaya** — nontoken creatures you control are Forest lands: they tap for G (not while summoning sick),
  count as lands and cause landfall.
- **Damage prevention** — fogs (Spore Frog, Moonmist and Arachnogenesis with their creature-type exceptions)
  prevent combat damage for the turn, and the pilot casts or activates one on another player's turn when the
  damage coming at it is lethal or most of its life; Fog Bank, Dolmen Gate and protection prevent combat
  damage in a fight; damage to a player: Solitary Confinement, The Wanderer (noncombat), Gisela (half),
  The Mindskinner (damage becomes mill). "Prevent the next N damage": no card in the pool has it.
- **"As this enters, choose a colour"** — remembered on the permanent: protection from the chosen colour
  (Flickering Ward) takes the colour most other players' permanents are, anything else the deck's main colour.
- **Creature-type choice** (was: one tribe per deck) — chosen per permanent from the creatures still to come.
- **Conditional enters-tapped** (was: always tapped) — "you may have this land enter tapped" enters untapped;
  other "unless" clauses go through the condition reader; only an unreadable one falls back to tapped.
- **Eternalize / embalm** — a Zombie token copy from the graveyard at sorcery speed (4/4 black / white).
- **Foretell** — exiled face down for {2} (Ranar: the first each turn for {0}); cast on a later turn for the
  foretell cost; Ranar's "cards put into exile from your hand" trigger.
- **Prowl** — the card's own or granted (Hunting Velociraptor), after a creature sharing a type dealt combat
  damage to a player.
- **Venture into the dungeon / the initiative** — a fixed, sensible path through Lost Mine of Phandelver
  (Undercity for the initiative); room abilities run at once rather than on the stack (simplification);
  completing a dungeon counts and triggers; Hama Pashar doubles rooms; the initiative ventures at its holder's
  upkeep and passes on combat damage.
- **Doctor's companion** — deck building only.
- **The Ring tempts you** — levels 1–4 with a Ring-bearer the pilot picks (best attacker): evasion from bigger
  blockers, loot on attack, blockers sacrificed, 3-life drain on combat damage.
- **Madness** — "if it has madness" / "if its madness cost was paid"; the pilot now rummages (Anje) when the
  card discarded is a madness card it can cast or a spare land (A/B below).
- **Rad counters** — given to the players the effect names; milled at each precombat main phase.
- **Behold / blight** (Thranduil's deck) — behold an Elf as a cost (exiled and returned for Champions of the
  Perfect); blight N as -1/-1 counters on a creature that player chooses.
- **Scute Swarm caps** — the outcome is unchanged (copies stop at 64, permanents at 300) but each cap is now
  recorded once a game (a note in the log and one worklist row), not once per token: 52,466 skip calls in one
  run became one row per game. The swarm hits the copy cap in about 9 of 400 games (seed 17); those games are
  already decided.
- **Re-extraction leftovers handled in the engine** — Tovolar's "it becomes night, then transform any number
  of Human Werewolves" (night, then every one); "mana value X (or less)" filters read the X of what resolves or
  the X its source was cast with (Dance of the Manse, Thieving Skydiver's kicker {X}, which now picks X for
  the best artifact it can take).
- **Also from the worklist** — exile until the source leaves (White Auracite, Phantom Steed); Mortuary Mire
  and graveyard-into-library; Cataclysmic Gearhulk (a judge engine suspicion, real); life lost this turn per
  player ("if you didn't lose life this turn", "an opponent lost 2 or more"); Angel of Vitality; Righteous
  Valkyrie; mutate counts; more trigger conditions.

### Re-extracted locally (await a production push)

Nine cards with wrong stored semantics were re-extracted in the LOCAL DB (run `sim-reextract-1206`, then
`sim-reextract-1206-tov`). Each result was read:

- **Fixed at the source**: Shadowblood Ridge, Orzhov Signet, Selesnya Sanctuary (`add_mana` no longer has
  `n = 2`); Tovolar, Dire Overlord (the transform names Human Werewolves). Push these four.
- **Extractor reproduced or worsened the error — old rows restored, engine handling kept**: Agate Instigator
  (lost its offspring trigger), Thieving Skydiver (`mv_cmp <= 0`), Rendmaw (lost its cast trigger), HELIOS One
  (flagged, X still unbound), Dance of the Manse (X still unbound). Nothing to push.
- **Incident**: the first Tovolar re-extraction resolved the front-face name to the art-series row
  "Tovolar, Dire Overlord // Tovolar, Dire Overlord" and wrote a semantics row for it; that row was deleted
  and the real card re-extracted by its full name.
- **New cards extracted locally**: Lyra, Archangel of Dawn; Niko Defies Destiny. Push with the four above.

### Art-series rows

`semantics-extract.js` (`--cards-from-decks`) and `semantics-deck-sweep.js` resolved a front-face name with
`LIKE 'Name // %' LIMIT 1` and could land on an art-series "Card // Card" row (the Tovolar incident). Both now
sort real cards first, and an exact-name match prefers the real card. The other name lookups: the snapshot
script was fixed last round; `server.js` `/api/decks/suggest-types` already orders art series last;
`/api/deck-map`, `/api/decks/analyze` and `analyze-wizard` (`name = ? OR name LIKE ?`, colour identity only)
and `scripts/lib/edhrec-stats-core.js` / `seed-test-decks-account.js` still use the bare `LIKE … LIMIT 1`.
There is no shared resolver: each query carries its own fix. A shared helper would be the right place.

### Measured

- **Skips** (`skm`, pool of 59, 400 games, seed 17): before the round 420 cards with a skip, 495
  card×reason rows, 72.2 skip calls per game; after (af75a8c) 342 cards, 397 rows, 46.8 calls per game.
- **Worklist** (local `sim_unread`, `sim-unread-report.js`, 300 pods, seed 21): first run of the round on
  17a9942: open 443 → 547 (new decks add rows), 78 marked fixed. Final run on 64c3da1: open 553 → 503,
  58 marked fixed, fixed in total 212. Then 15 rows marked wontfix by hand: the 14 "permanent cap reached"
  rows (the deliberate safety caps) and Foraging Wickermaw (a colour filter). Open after that: 488.
- **Thranduil** (6.7%): behold (the Elf cost of Champions of the Perfect) and blight were not read; now they
  are. The rate did not move, inside noise. In the games read it attacks aggressively; its remaining unread text
  is rare. A pilot and list problem, not a rules gap.
- **Otrimi** (7.9%): the mutate text gaps ("if it has mutate", mutate counts) are read now. The games read show
  colour screw (a four-colour mana base with few fixers) and a slow plan. Not an engine bug.
- **Unspent mana** (`unspent.js`, end-of-turn breakdown): 1.28 mana unspent per turn on the final engine,
  1.24 on the base. 8% of turns end with a castable card in hand, 6 of those 8 points instants or flash
  held up. The judge's high unspent-mana counts were mostly holding instants and one-use mana (Treasure)
  kept, which the judge could not see. The judge's end-of-turn line now marks held instants, `saved` one-use
  mana and the colours the unspent mana can make, and the rule tells it that held instant mana is not waste.
- **Pilot A/B** (6 shards × 40 pods × 8 games = 1,920 games, expert against expert without the feature):
  - `loot` + `madness` (rummage with spare lands or castable madness cards; madness cards are worth nothing
    to keep): 953 with, 962 without — neutral, kept (Anje 2.1% → 4.6%).
  - `walkerminus` (a planeswalker with only minus abilities uses them): 957 with, 961 without — neutral,
    kept (Ashiok was never activated).
- **Speed** (200 pods = 800 games, base and final run side by side, three pairs, the machine loaded by
  other work): 10.42 / 10.42 / 10.68 games/s base, 10.06 / 9.98 / 10.24 final — 4.0% slower, inside the 5%
  limit. Profile: `_chars` 8%, `F.matches` 5%, state-based actions 4%. Cheap win taken: the state-based
  checks did five loops over five copies of the battlefield; now one (about 1% faster, four side-by-side
  pairs).
- **Checks**: kernel 410 passed (was 384), crash sweep `crash.js 300` on the 59 decks 0 throws, full
  `npm test` passed.

### Judge rounds 14 and 15

36 games each, sonnet, `--cover` (new `lib/sim-cover.js`: every one of the 59 decks seated two or three
times, no deck twice in a pod), seeds 41 and 42. Different pods, so not paired with rounds 12 and 13.

| per 100 turns | r12 | r13 | r14 | r15 |
|---|---|---|---|---|
| mean turn score | 7.53 | 7.68 | 7.88 | 7.86 |
| all misplays | 30.2 | 29.3 | 23.4 | 25.8 |
| engine_suspect | 0.0 | 0.7 | 0.2 | 0.3 |
| unspent_mana | 12.3 | 10.0 | 6.7 | 8.3 |
| should_have_cast | 5.2 | 6.3 | 5.1 | 5.3 |
| bad_attack | 3.3 | 3.4 | 2.3 | 2.9 |
| sequencing | 1.1 | 1.1 | 1.2 | 1.5 |

Rounds 14 and 15 already had the new end-of-turn line (held instants, one-use mana), so their unspent-mana
rate is not on the same footing as 12 and 13.

Engine suspicions, each reproduced from the dumped game (`--dump`):
- r14: Cataclysmic Gearhulk sacrificed everything (twice) — real, fixed (3f45a3c). Muldrotha attacking the
  turn it came down — false: Concordant Crossroads gives haste.
- r15: Single Combat sacrificed every creature, the caster's commander too — real, fixed. Reconnaissance
  activated 40 times with nothing attacking — real, fixed (an ability that targets an attacking creature
  needs one). Commander's Plate's "equip commander" put on a non-commander — real, fixed. Kernel checks for
  each; "equip legendary creature" (Blackblade Reforged) gets the same activation check.
- Several should-have-cast notes (Omnath, Otrimi, Avacyn's Pilgrim) were colour screw on inspection: the card
  could not be cast with the colours in play.

The most frequent pilot notes are still scattered single cases: unspent mana with an empty or uncastable
hand, a two-drop not cast while colour-screwed, a huge board not attacking into Propaganda taxes. None repeats
often enough to justify a pilot change beyond the two A/B-tested above.

### Still open, and why

- **Single Combat's "players can't cast creature or planeswalker spells until the end of your next turn"**:
  not read (the sacrifice is).
- **Destiny Spinner** animating lands (set_pt on a land), **Syphon Mind** "card discarded this way",
  **Ripples of Potential** "had a counter put on them this way": the top open rows by games after the final
  run; each needs a new "this way" tracker or land animation.
- **Revivify** (d20 with a count of creatures that died this turn), **Rod of Absorption** (exile instead of
  graveyard for every spell), **Necrotic Sliver** and other granted activated abilities: one card each.
- **Static grants of abilities** (Drana and Linvala, Dancer's Chakrams, Maskwood Nexus, Rhet-Tomb Mystic's
  cycling): the largest skip class left (111 calls in 400 games, 28 cards); each is its own subsystem.
- **Room abilities** run at once rather than on the stack, and the dungeon path is fixed, not chosen.
- **Thranduil and Otrimi**: pilot and list, not rules (above).
- **Art-series lookups**: fixed in the two extraction scripts; four other queries still use a bare
  `LIKE … LIMIT 1` (listed above). A shared resolver would close them all.
- **Production**: the four re-extracted cards and the two new ones are in the LOCAL DB only and wait for a
  production push (not done this round; production was off limits).

## Eleventh round, second part: five more decks, granted abilities, combo plans, judge round 16 (2026-12-06)

### Five more decks (64 in the pool)

Picked for mechanics the pool lacked and little overlap with it. Lists live in the scratchpad only.

| deck | source | why | cards new to the pool | win rate before → final (240 games) |
|---|---|---|---|---|
| Nelly Borca, Impulsive Accuser | precon, Blame Game (MKM Commander 2024) | goad, suspect | 45 | 7.9% → 6.7% |
| Light-Paws, Emperor's Voice | EDHREC average (12.8k decks) | Aura tutoring chains | 39 | 19.6% → 72.9% |
| Queen Marchesa | EDHREC average (21.8k decks) | the monarch | 25 | 13.8% → 15.4% |
| Veyran, Voice of Duality | EDHREC average (11.7k decks) | magecraft, trigger doubling | 27 | 15.4% → 26.7% |
| Marina Vendrell | EDHREC average (13.4k decks) | Rooms (unlock) | 42 | 10.8% → 10.4% |

168 distinct cards were new. One had no semantics and was extracted locally (Shadow Rift, run
`sim-newdecks-1206c`, `--cards-from-decks` on a directory holding only that name, dry run first: 1 card).
"Final" is 6c3d9d1 (`wrall5.sh`, 60 pods each, fixed seeds; one standard error is about ±3 points).

- **Light-Paws at 73% is high.** The jump is the search fix below: each Aura cast fetches an Aura with
  mana value up to the cast one's, and that one triggers again. The constraint was checked in traces (All That
  Glitters, mana value 2, fetches Daybreak Coronet, 2) and Light-Paws does get removed in some games. The chain
  is how the deck is built; the opponents in random pods rarely answer a lone 3/3 before it is suited up.
  Plausible, but the highest rate in the pool: watch it.
- **Veyran** (+11 points): Veyran's doubling and the Wizards' text are read now.
- **Nelly, Marina**: low, inside noise. Nelly is a goad precon with little to win with itself; Marina's Rooms were
  already read.

### Closed

- **Single Combat's cast ban** — "players can't cast creature or planeswalker spells until the end of your
  next turn" (and "your opponents can't cast X spells"): a table-wide ban that ends after the caster's next turn
  or when the caster leaves.
- **Static grants of abilities, read from their text** (the largest skip class). A granted ability in
  quotation marks is compiled from its text: triggers (this creature attacks / attacks alone / dies / enters /
  deals combat damage to a player; whenever you cast a kind of spell, gain life, cast a spell sharing a creature
  type; "only once each turn"), costs (mana, {T}) and the common effects (draw, Treasure / Food / Clue, +1/+1
  counters, pump, drain, damage to each opponent, gain life, untap, proliferate, scry, surveil, destroy target).
  Token abilities that the token table did not know (the Wizards Veyran's deck makes) use the same reader.
  Measured (pool of 64, 400 games, seed 17): grant rows 58 → 47, skip calls 388 → 224.
- **Trigger doublers** — Veyran (an instant or sorcery cast or copied), Harmonic Prodigy, Wizard's Staff,
  Delney (a source's triggers happen again).
- **Suspect** — menace and can't block until the next suspicion ends; "goad all suspected creatures".
- **Searches** — "with mana value less than or equal to that Aura's" and "with a different name than each
  Aura you control" (Light-Paws); "attached to Light-Paws".
- **Conditions** — "if an opponent is the monarch" (Marchesa); "if you cast it" reads the permanent that
  entered, not the source.
- **Found while measuring and judging**:
  - *Mizzix's Mastery* "copy it, and you may cast the copy" copied the Mastery itself (the spell on the stack)
    rather than the exiled card, and every copy did the same: a game that never ended (an A/B shard hung).
    Thousand-Year Storm did the same when its spell had already resolved. Fixed; copies cast this way leave the
    card in exile.
  - *Sigurd, Jarl of Ravensthorpe* triggered on any counter on a Saga, so its own +1/+1 counter on a Saga
    creature set it off up to the 20,000-trigger cap (a 2 MB judge log). Counter triggers now read the kind;
    boast is read from the reminder text.
  - *Escape Tunnel, Krosan Verge, Esper Panorama, Wight of the Reliquary* name the land they fetch only in
    text; the pilot never cracked them.

Kernel checks: 410 → 449.

### Combo plans (pilot key `combo`)

The owner, on Thranduil: "you really just want to wait till you get all combo pieces in the gy and then cast
him and go infinite. single combats aren't really worth it."

**The line.** Thranduil, the Elvenking has the activated abilities of every Elf card in the graveyard. With
Devoted Druid, Immaculate Magistrate, Imperious Perfect and Lathril, Blade of the Elves there, and Thranduil plus
one other Elf on the battlefield:
1. Thranduil taps for {G} (Druid) and untaps by taking a -1/-1 counter (Druid);
2. Magistrate's ability puts a +1/+1 counter per Elf (2 or more) on Thranduil, more than the -1/-1 it pays —
   every lap nets mana and toughness: unbounded mana;
3. Perfect's {G}, {T}: an Elf token each lap: unbounded Elves;
4. Lathril's {T}, tap ten untapped Elves: each opponent loses 10 and you gain 10 — repeat until the table is dead.

**What the engine needed.** Inherited mana abilities (Druid's {T}: add {G} on Thranduil); "put a -1/-1 counter
on this creature" as a payable, repeatable cost (not once a turn, not when it would kill); a loop that is
recognised and taken as a kill rather than run thousands of times.

**Detection** (`engine2/sim/combo.js`, at game start, from the deck's own semantics — no external lists).
Commander-centred first: a creature that inherits abilities, and the deck's cards of that type. Each ability
is modelled as a role (untap, mana, counters, tokens, kill) and a small solver looks for an untapper paid for by
a counter engine with surplus (or a mana engine with net mana), plus a kill; a kill that taps creatures needs a
token maker. The plan records the state it needs (each role's pieces in the graveyard, the host ready to tap,
enough of the tribe). A deck "plays combo" when it has a plan and fewer than 10 efficient attackers.

**The pilot on a plan.** Wanted pieces go to the graveyard (discarded to loot and rummage costs, sacrificed,
chosen first by tutors and loot, kept out of hand); attacks only when free (no possible blocker, or it finishes a
player), the host never attacks; graveyard hate is the first removal target; it goes off at the first turn the
state is met: the first laps run for real, then the kill as a shortcut ("combo: … the loop repeats"). The host is
held until it can go off, unless it is the deck's best setup engine (`combohost`: its own draw-and-discard trigger
plus two or more legendary Elves to set it off) — then it comes down early to dig. The trace notes once a turn
"combo plan: assembling … still wanted in the graveyard: …; holding …".

**Loops between triggers** (`Table.loopShortcut`): the same cycle of one player's triggers six times in a row,
each lap taking life from every opponent and none from its controller, ends the game (Sanguine Bond with
Exquisite Blood in Edgar's deck now ends in six laps instead of the trigger cap).

**Measured** (final commit):
- Flagged decks: Thranduil only, for the line above. Over the 64 decks there were no false positives.
- Misses (decks with a known combo that the detector does not plan for): Edgar (Sanguine Bond or Vito or
  Bloodthirsty Conqueror with Exquisite Blood — the loop resolves when it happens, but the pilot does not dig
  for it), Wilhelt (Gravecrawler with Phyrexian Altar — infinite mana that still needs an outlet), Veyran
  (Thousand-Year Storm with Mizzix's Mastery — big, not infinite). The detector reads only one shape (an
  inheriting host); two-card trigger loops are the next shape to add.
- A/B, 1,920 random-pod games (6 × 40 pods × 8), expert against expert without `combo`: 958 against 960 —
  neutral (only one deck changes its play).
- Thranduil, 400 games each: without combo play 8.8%, with it 14.0%; holding the commander strictly until
  the pieces are in (`expert-combohost`) 7.3% — so the commander comes down early to dig, against the
  owner's first instinct; its own loot trigger is the deck's best way to bin pieces.
- How often it goes off (100 traced games): all pieces in the graveyard in 8, gone off in 7 (all 7 won), at
  round 9.0 on average; Thranduil cast in 92 games, round 5.0 on average. Games end around round 8.
- What stops it: Devoted Druid not in the graveyard in 65 of the 93 games without a go-off, then Immaculate
  Magistrate (25). At game end the Druid was still in the library in 43 of 100 games and in hand in 10: four
  single copies in 99 cards seldom all reach the graveyard by round 8. More self-mill would be a list change.

### Measured (final commit 6c3d9d1)

- **Skips** (`skm`, pool of 64, 400 games, seed 17): before this part 404 cards, 474 rows, 185.5 calls a game;
  final 387 cards, 455 rows, 152.7 calls a game.
- **Speed** (150 pods = 600 games a run, f89ac35 and final side by side): on the 59 decks the first part
  ended with, 13.19 / 13.98 games/s at f89ac35 and 13.32 / 13.93 final — unchanged (the limit was 2% beyond
  the first part's end). On the 64 decks the final engine is 16–20% faster (8.67 / 8.86 / 10.16 against
  10.34 / 11.56 / 12.15), because games that used to run to the trigger cap (Sigurd, trigger loops) now end.
- **Checks**: kernel 449 passed; crash sweep `crash.js 300` on the 64 decks 0 throws; full `npm test` passed.

### Judge round 16

40 games, sonnet, `--cover` over the 64 decks (each seated two or three times), seed 44. A first run was
stopped by a 2 MB game log (Sigurd, above); the judge now skips such a game with a note, and the round was
rerun after the fix.

| per 100 turns | r14 | r15 | r16 |
|---|---|---|---|
| mean turn score | 7.88 | 7.86 | 7.46 |
| all misplays | 23.4 | 25.8 | 31.6 |
| engine_suspect | 0.2 | 0.3 | 0.0 |
| unspent_mana | 6.7 | 8.3 | 12.2 |
| should_have_cast | 5.1 | 5.3 | 4.7 |
| bad_attack | 2.3 | 2.9 | 2.8 |

Different pods and five new decks, so not paired with 14 and 15. The rise in unspent mana is concentrated in
Xyris (11 of 15 turns), Rakdos and Vren; read in the dumps, Xyris's were colour screw (no red source with an
all-red hand), and Rakdos's in one game were a two-land hand (the others were not read). No engine suspicions were raised. One note led to a fix (Nelly
on four lands making two mana: Escape Tunnel never cracked).

Thranduil was seated in two games. The judge did not mark holding the commander or keeping creatures home
as misplays; its notes were about Ripples of Undeath paying 3 life a turn while under pressure. Neither game
assembled the pieces.
New decks: Light-Paws scored 8.9 (one note, about the opponents not answering it); Veyran 6.5 (attacks into
open boards); Marina's notes asked for blockers over Rooms; Marchesa and Nelly few notes.

### Re-extracted locally (await a production push)

- Shadow Rift (new; no semantics before). Push with the six from the first part.

### Still open

- **Combo shapes beyond an inheriting host**: two-card trigger loops (Edgar), infinite mana plus an outlet
  (Wilhelt). The loop shortcut resolves them when they happen; the pilot does not yet dig for them.
- **Grant rows left** (47): Ichormoon Gauntlet's loyalty abilities, Birgi's boast twice, conspire and replicate
  grants, type grants (Angelic Destiny) — each its own subsystem.
- **Light-Paws at 73%**: watch it (above).

## Twelfth round — night batch 1: ten new decks as their own pod group (2026-12-06)

Ten decks not in any pool, drawn into pods only with each other (`sim4/b1`, scratchpad only; lists are not
committed). "% new" is the share of each deck's nonbasic cards not in the 64-deck pool. Win rates are within
the batch (60 pods × 4 games each, fixed seeds, par 25%, one standard error about ±3 points); "before" is the
start-of-night engine (3636279), "after" is this commit.

| deck | source | archetype | % new | win rate before → after |
|---|---|---|---|---|
| Hakbal of the Surging Soul | EDHREC average | Merfolk explore | 54.3 | 31.7% → 30.4% |
| Kinnan, Bonder Prodigy | EDHREC average | mana engines | 49.5 | 19.2% → 11.7% |
| Krark, the Thumbless | EDHREC average | coin flips, spell copies | 47.1 | 5.0% → 10.8% |
| Magda, Brazen Outlaw | EDHREC average | Dwarves, Treasure | 67.9 | 12.9% → 12.1% |
| Sisay, Weatherlight Captain | EDHREC average | five-colour legends | 44.1 | 5.0% → 5.0% |
| Felothar the Steadfast | precon, Abzan Armor (Tarkir: Dragonstorm Commander 2025) | defenders | 57.3 | 54.2% → 55.0% |
| Sliver Gravemother | precon, Sliver Swarm (Commander Masters 2023) | Slivers, encore | 58.4 | 38.8% → 39.2% |
| Szarekh, the Silent King | precon, Necron Dynasties (Warhammer 40,000 2022) | artifact mill/recursion | 70.0 | 41.3% → 37.5% |
| Zedruu the Greathearted | precon, Political Puppets (Commander 2011) | donate, politics | 66.7 | 23.8% → 27.5% |
| Jyoti, Moag Ancient | the owner's own list | clones, land creatures | 68.1 | 10.4% → 13.3% |

438 distinct cards were new. Twenty had no semantics and were extracted locally, run `sim-night-b1`
(`--cards-from-decks` on a directory holding only those names, dry run first: 20 = 20; all layout `normal`):
Mox Diamond, Tropical Island, Bayou, Savannah, Scrubland, Taiga, Tundra, Underground Sea, Volcanic Island,
Transmute Artifact, Samut Hazoret's Champion, Court Hussar, Jötun Grunt, Plumeveil, Lash Out, Murmurs from
Beyond, Crescendo of War, Death by Dragons, Trade Secrets, Gardenize. They await a production push.

- **Felothar at 55%** (over the 45% line): read in traces. Defenders attack and deal damage by toughness
  (Felothar's own text, now read), so the deck's walls are its army; Tree of Redemption was doubling its
  life every turn (fixed below, it barely moved the rate) and Sidar Kondo's block restriction was missing
  (fixed). What is left looks like the deck: big walls the batch's decks cannot block profitably.
- **Kinnan fell** 19 → 12: Mox Amber made mana with no legend and Mental Misstep countered anything; both
  fixed. **Sisay at 5%**: she does tutor, but mostly legendary lands (her power is low early); the deck's
  real lines (Sisay into the five-colour legends that grow her) are slow here. Open.

### Fixed (each with a kernel check)

- **Untap locks.** Intruder Alarm, Mana Vault, Basalt Monolith and "doesn't untap during its controller's
  untap step" auras: `Game#_untapLocks`, across seats. "Untap all creatures" untaps every player's.
- **Coin flips** (Krark and others): "if you win/lose the flip", "flip until you lose", two-coins-ignore-one.
  Krark's lost flip returns the spell to hand (it used to bounce an opponent's creature).
- **Spell copies**: a copy of a copier no longer copies itself forever (Reverberate chains), with a 300-a-turn
  guard; storm counts every player's spells this turn, and a storm counterspell's copies tax the same spell
  (Flusterstorm).
- Counts and filters: Sisay's "legendary, counted by color" and "mana value less than Sisay's power",
  "half X rounded down/up", "times you've cast your commander", "the total toughness of other creatures",
  "milled this way" for Szarekh, Mirror Box's "same name", Lotho's "second spell each turn", "blocking",
  "attacking you", Crescendo of War counting its own strife counters.
- **Granted encore** (Sliver Gravemother), and each encore token attacks its own opponent.
- "Each other [type] creature you control enters with an additional +1/+1 counter"; Mox Diamond's discard;
  Chrome Mox's imprint and colours; Mox Amber's colours from your legends.
- **Defenders**: "can attack as though it didn't have defender", "assigns combat damage equal to its
  toughness" (Felothar, Arcades-style), used by the pilot's attack/block maths too. Shang-Chi / Tyvar's
  "activate abilities as though those creatures had haste".
- **Lands that become creatures** (`set_pt` on a land: Tatyova, Embodiment of Insight, Destiny Spinner):
  until end of turn or for good, with their keywords.
- **Magda**: "whenever a Dwarf you control becomes tapped" now fires (attacks, crew, {T} costs, convoke,
  mana).
- **Tree of Redemption** exchanged nothing and gained life equal to its life total (40 → 80 → 160…): a real
  exchange now, used only when the toughness is higher.
- **Blinking your own commander** (Displacer Kitten, Planar Incision) sent it to the command zone; it comes
  back now. **Rite of Replication**'s "Copy" token was a 0/0 that died; it copies the creature (and the kicked
  five). **The Enduring cycle** comes back as an enchantment, not a creature.
- **Mindbreak Trap** exiled permanents: it exiles spells. **Mental Misstep** checks mana value 1. **Swan Song**
  gives the spell's controller the Bird. **Vow of Duty** ("can't attack you") was cast on opponents as a
  Pacifism; it is a pump aura. **Reins of Power** took every opponent's creatures; one opponent's now.
- **Lazotep Sliver**'s amass, split by the extraction into a 0/0 token plus counters, made a token that died.
- **Starnheim Aspirant** lost its "if you had another Angel enter this turn" clause (Giada's deck): read.

### Thranduil: the owner's notes, and the Intruder Alarm route

The owner's play: hold Thranduil until the pieces are set, then cast him with haste (boots) or a turn ahead
of the expected assembly; other lines are Elves into Lathril's tap-ten, or a big trample Thranduil; and
Intruder Alarm with Imperious Perfect is a second route. All built from the cards' semantics, none by name:

- **Commander timing** (`expert-early` turns it off): the owner's rule — hold while far, cast one turn ahead
  of the expected assembly, or on the go-off turn with a haste source (boots preferred). Measured 400 games
  each in random pods on the 64-deck pool: casting early (the old behaviour) **12.5%** wins, 41 go-offs;
  the owner's rule **6.8%**, 20 go-offs, Thranduil cast in only 70 of 400 games. The owner's rule is worse here,
  plainly: Thranduil's own attack/loot trigger is the deck's main digger (Devoted Druid was in the library
  in 46 of 100 sampled endings), so holding him starves the dig. Casting early stays the default.
- **Digging for the bottleneck** (`expert-selfbin`): a wanted piece in hand that can bin itself (Devoted Druid
  with its -1/-1 untap) is cast and killed. 12.5% vs 12.0% off; Druid-missing endings 229 → 179 of 400.
- **Alternative lines** (`expert-altline`): Elves + Lathril's tap-ten, and the commander attacking when
  lethal with trample/unblockable. Rarely fire (0–1 tap-ten wins, 4–8 lethal attacks per 400): no measurable
  change.
- **Intruder Alarm route** (`expert-alarm`): Intruder Alarm (read in full: no creature untaps normally, for
  every player; any creature entering untaps all) plus Imperious Perfect inherited from the graveyard plus a
  mana creature paying {G} each lap, finished by Lathril. Detected from semantics as a second piece set; the
  pilot counts whichever route is closer, digs for Alarm, and goes off as a shortcut win (kernel check: it
  kills without hitting a cap). In 400 games it **never assembled**: 12.0% without it vs 12.5% with it,
  inside noise. The route needs Alarm (one card) plus most of the first route's pieces.

### Two-card loops

Detected from semantics, no names: lifegain → opponent loses "that much" + opponent loses → gain "that much"
(Sanguine Bond / Vito with Exquisite Blood / Bloodthirsty Conqueror), and a creature castable from the
graveyard + a creature-sac mana outlet making its colour + a death drain that sees it (Gravecrawler +
Phyrexian Altar + Diregraf Captain). Flagged in the 64-deck pool: Edgar (pair), Wilhelt (altar); Thranduil
(inherit + alarm); nothing else in the pool or batch 1 (no false positives found in either). Edgar 43.5% →
46.3% with the digging on, Wilhelt 8.8% → 10.3% (400 games each, `expert-pairs` off vs on).

### Measured

- Skips in the batch (400 games, seed 17): 186 cards / 230 card×reason rows / 4,016 skip calls a game →
  153 / 188 / 88.5. (Sisay's unread count formula alone was 1.2M calls.)
- Crash sweeps: 64-deck pool 400 games, batch 240 games: 0 throws.
- Pilot A/B on the 64-deck pool (1,920 games, all new keys off vs on): 957 vs 959 wins, neutral.
- Speed on the 64-deck pool: 13.16 games/s at the start of the night, 12.97 now (−1.4%).
- Kernel checks 449 → 496.
- **Judge** (10 covered games, every deck ≥ 4, sonnet): mean turn score 7.83 over 351 turns, 56 engine
  suspicions. Read against the dumps: 36 were real and are fixed above (Tree of Redemption 7, Magda 7, Sidar
  Kondo 4, blinked commanders 3, Swan Song 2, Mindbreak Trap 2, Vow 2, Mox Amber 2, encore targets 2, Rite of
  Replication 2, Mental Misstep, Flusterstorm, Reins, Towering Titan, Lazotep amass, Enduring). The other 20
  are open (below) or were the judge misreading the log.

### Still open (batch 1)

- Prime Speaker Zegana's counters; Finale of Devastation X=2 found nothing; Jötun Grunt's cumulative upkeep
  (cards from graveyards) is never paid; Metallic Mimic's chosen type with Merfolk Sovereign; Derevi's
  command-zone ability while on the battlefield; Reins of Power's exchange (only the taking half is read);
  Sisay's tutoring choices.
- Umbra armor is listed as a keyword but not applied; damage redirection (Pariah, With Great Power) unread —
  both would cut Light-Paws, still the pool's top deck.

## Twelfth round — night batch 2: ten more decks (2026-12-07)

Same method as batch 1 (own pod group `sim4/b2`, lists in the scratchpad only; "% new" against the 64-deck
pool and batch 1; 60 pods × 4 games per deck, par 25%). "Before" is c41730d (batch 1's commit), "after" this commit.

| deck | source | archetype | % new | win rate before → after |
|---|---|---|---|---|
| Caesar, Legion's Emperor | precon, Hail, Caesar (Fallout 2024) | tokens, sacrifice modes | 61.6 | 19.6% → 7.9% |
| Éowyn, Shieldmaiden | precon, Riders of Rohan (LotR 2023) | Humans, attack triggers | 53.1 | 26.7% → 37.1% |
| Brimaz, Blight of Oreskos | precon, Growing Threat (March of the Machine 2023) | incubate, battles | 49.4 | 16.3% → 16.7% |
| Terra, Herald of Hope | precon, Revival Trance (Final Fantasy 2025) | reanimation, mill | 46.7 | 25.4% → 18.8% |
| Mr. House, President and CEO | EDHREC average | dice | 44.0 | 10.0% → 12.5% |
| Aragorn, the Uniter | EDHREC average | four-colour spells | 41.4 | 26.3% → 25.8% |
| Feather, the Redeemed | EDHREC average | heroic, recast spells | 40.5 | 18.3% → 36.7% |
| Anim Pakal, Thousandth Moon | EDHREC average | Gnome go-wide aggro | 35.9 | 75.8% → 67.5% |
| Rhys the Redeemed | EDHREC average | token doubling | 35.4 | 31.7% → 28.3% |
| Jhoira of the Ghitu | EDHREC average | suspend | 34.6 | 12.9% → 15.4% |

330 distinct cards were new. One had no semantics and was extracted locally, run `sim-night-b2` (dry run
first: 1 = 1; layout `normal`): Bandage. It awaits a production push.

- **Anim Pakal at 68%** (over 45%): read in traces. Its trigger is read as printed (a counter, then that many
  tapped-and-attacking Gnomes, only for non-Gnome attacks), and Rosie Cotton / Reckless Fireweaver / Arabella
  do what they say. The batch's other decks are slow and rarely block a wide board early. Plausible; watch it.
- **Caesar fell** 20 → 8: his attack trigger made two modes for free — the "you may sacrifice another
  creature. When you do" was ignored (fixed). **Feather** doubled: its recursion and heroic were missing.

### Fixed (each with a kernel check)

- **This-turn logs**: "if another Human entered the battlefield under your control this turn" (Éowyn), "if a
  Phyrexian died under your control this turn" (Brimaz) — `Game#turnLog`.
- **Incubate**: one Incubator with N counters (the extraction sometimes wrote N tokens — Brimaz made seven
  Germs' worth), and "{2}: Transform" makes a 0/0 Phyrexian artifact creature.
- **Suspend from Jhoira**: "{2}, exile a nonland card from your hand: four time counters, it gains suspend" —
  the pilot suspends a card it cannot cast soon; it is cast free when the counters run out.
- **Squad** (Fallout): paid from spare mana (at most twice); that many token copies. Cards with squad were
  never cast before.
- **Dice**: "roll a six-sided die", "roll X dice", "for each Bobblehead", "for each even/odd result", "if you
  rolled 6 exactly seven times", Barbarian Class / Wyll's extra die, and "whenever you roll a 4 or higher"
  (Mr. House) for d6 and d20 rolls.
- **Heroic and Feather**: "whenever you cast a spell that targets this creature / a creature you control"
  fired for every spell; it checks the spell's targets now. Feather's spells are exiled as they resolve and
  return at the end step.
- "You may … When you do" stops when the first part is declined (Caesar).
- **Omniscience**; **Mirari's Wake / Zendikar Resurgent** land mana doubling; **Ojer Taq**'s tripled tokens;
  **Shared Animosity**; **Millikin** ("{T}, mill a card"); "your second card each turn" (Prince Imrahil).
- A transforming card's land back (Ojer Taq // Temple of Civilization) is no longer played from hand.
- Exiling from an opponent's graveyard tells "if it was a creature card" what was exiled (General's Enforcer
  made Soldiers off sorceries).
- **New trigger events (prompt p13)**: `exiled` (emitted on any move to exile), `put_into_graveyard` (as the
  kernel's `to_graveyard`), `leaves_graveyard` (as `leaves_gy`), `main_phase` (first main phase; both with
  "each main phase"); `turned_face_up` and `mutates` were already emitted under those names. Left unmapped:
  `exploits` (exploit itself is not modelled), `explores` (explore is read through its effects, no event),
  `level_up`, `activates_ability`, `state_trigger`, `commits_crime`.

### Measured

- Skips (400 games, seed 17): 133 cards / 171 rows / 49.2 calls a game → 117 / 149 / 32.0.
- Crash sweeps: batch 320 games, 64-deck pool 320, batch 1 160: 0 throws.
- Speed on the 64-deck pool, same session: start-of-night engine 12.92 games/s, this commit 12.6 (−2.4%;
  the `listens()` gate and a per-deck check in `combatPower` won back about a point).
- Kernel checks 496 → 524.
- **Judge** (10 covered games, every deck ≥ 4): mean turn score 8.29 over 343 turns, 60 engine suspicions.
  37 were real and are fixed above (Feather's recursion 8, incubate 5, Mr. House's d20 rolls 5, Caesar 4,
  Shared Animosity 4, Omniscience 3, Mirari's Wake 3, General's Enforcer 2, heroic, Blasphemous Act counted as
  targeting, Ojer Taq's land back).

### Still open (batch 2)

- Zealous Conscripts / exchange-of-control effects keep the creature home; Victimize cast with one target;
  spells cast with no legal creature target; Augury Adept-style free casts charged; Nezahal not chosen;
  Manufactor's extra tokens; Champion of Lambholt's block restriction; a dice spell's own result text.
- Three cards in batch 3 have no semantics (see there).

## Twelfth round — night batch 3: ten more decks (2026-12-07)

Four precons (Tyranid Swarm, Exquisite Invention, Party Time, Peace Offering) and six user lists
(Greasefang, Gwenna, Lonis, Vadrik, Volo, Satsuki): 324 distinct cards new to the engine, 27–60% per deck.
Putrid Imp, Searing Touch and Seething Anger have no semantics; they were left unextracted on the
coordinator's instruction and run as vanilla cards.

| Deck | Win rate before → after (240 games, 4-player) |
|---|---|
| Swarmlord (precon) | 16.7% → 10.8% |
| Saheeli, the Gifted (precon) | 35.4% → 51.3% |
| Nalia (precon) | 15.0% → 26.3% |
| Ms. Bumbleflower (precon) | 52.5% → 35.0% |
| Greasefang | 6.3% → 7.5% |
| Gwenna | 50.0% → 37.9% |
| Lonis | 3.3% → 2.9% |
| Vadrik | 12.1% → 6.7% |
| Volo | 32.1% → 42.1% |
| Satsuki | 27.1% → 25.0% |

### Fixed (each with a kernel check, 524 → 538)

- Party: `partySize`, "full party" condition, party-count quantities; Nalia's top-of-library casts.
- Swarmlord: counters for each time you've cast your commander.
- Hardened Scales / Ozolith-style "that many plus one" counter replacement (your +1/+1 counters only).
- Nyxbloom Ancient triples mana; day/night "if it's neither day nor night, it becomes day".
- Sagas: lore counters (Satsuki, proliferate) fire chapters per counter; the last-chapter sacrifice
  checks the permanent is still a Saga.
- Greasefang: haste and the end-step return apply only to the vehicle it revived.
- Saheeli's ultimate: one token copy per artifact, haste, exiled at end step (and only once when the
  IR splits the ability into several effects; the first version doubled 4 → 8 → 16 → 32).
- Volo: "doesn't share a creature type" predicate and condition; copies confirmed in traces.

### Measured

- Skips over 400 games: 140 cards / 158 rows / 94.3 calls a game → 180 / 202 / 90.6 (more cards
  now reach the engine, so more distinct skips show up).
- Crash sweeps (b1, b2, b3, pool7, 240 games each): 0 throws.
- Judge, seed 303 (before fixes): mean 8.31, 71 engine suspicions; most fixed above.
  Seed 304 (after): mean 8.3 over 316 turns, 43 engine suspicions.

### Still open (batch 3)

- Ravenous / X-counter creatures (Aberrant, Sporocyst, Tervigon, Mawloc) enter with no counters and die;
  modular on cast X; adapt with no counters; Skulker squids; Fanatic of Rhonas-style ETB counters.
- Cost reduction per creature type and for the first creature spell; Vadrik's X reduction by power;
  Nexos's X-only mana; Gwenna's mana restriction; spree and gift costs unread; Bone Shards paid both costs.
- Cascade granting, Raid Champion, "sacrifice all but one" (party-keeping), Rise and Shine overload,
  Tribute to the World Tree counters, Terastodon, offspring tokens.
- Modal DFC lands transformed into creatures vanish (Branch of Boseiju-style); Spark Double copying Scute Swarm.
- "Each player loses a third of their life" ETB; Juggernaut must attack; one copy per prior spell (storm-like
  copy counts); Wild Growth-style aura mana; Avenger of Zendikar not returned from flicker exile.
- Batch 4 was not run: the usage limit and then the coordinator's stop instruction came first.
  Decks through the sim: 64 pool + 30 night = 94 of the 100 target.

## Thirteenth round — vocab v7 structured effects (2026-12-07)

Vocab v7 / prompt p14 (commit 8efa687) moved text-only catch-alls into structured forms. The sim now
reads them; rows extracted before p14 keep running through the old text paths, which stay as the fallback.

### Read structurally

- **Restriction kinds.** `cant_be_blocked`, `cant_block`, `cant_attack`, `cant_attack_or_block`,
  `cant_be_destroyed`, `cant_be_targeted` become keywords (unblockable, cant_block, cant_attack,
  indestructible, hexproof/shroud) on whatever the static or the one-shot covers — but only when the text
  has no "unless / except / by creatures with …" tail. Combat (`canBlock`), the pilot's attack choice,
  goad and the pilot's protection check honour them. `cant_untap` goes through the untap locks (a one-shot
  freezes the target, or locks it while its source stays). `cant_be_countered` (static or "this turn"),
  `cant_cast` (one-shot bans with a turn, a player and a type), `mana_persists` (Kruphix-style statics
  and Birgi-style one-shots: the named colours survive the step change), `no_max_hand_size`,
  `enters_tapped` and the table-lock texts (Silent Arbiter, Void Winnower …) are
  read where the old text paths read them. `spend_only` on a mana ability still restricts that mana.
- **prevent_damage**: "prevent all (combat) damage this turn" fogs; "dealt by target creature" and "to
  target creature you control" one-turn shields; "prevent all damage that would be dealt to you" for the
  turn. Static Fog Bank / Dolmen Gate / protection-from-damage texts stay on their old readers.
- **change_type**: land → creature animation (Destiny Spinner, manlands; the following `set_pt` merges in),
  "is every basic land type" (Leyline of the Guildpact: every unit), single-type land statics, Auras that
  blank their host, gods' "isn't a creature".
- **goad** (aura "is goaded", one-shots on a target, "each creature your opponents control"),
  **become_monarch**, **take_initiative**, **venture** (Undercity when named), **regenerate** (a
  shield used by destroy and lethal damage), **choose** (colour / creature type / basic land type / card
  type / player are assumed choices; "the Ring tempts you"; choose-then-"the rest" sacrifices like
  Single Combat), **roll_die** (sides and result tables from the options), **flip_coin** (sub on a win),
  **extra_trigger** (statics: Panharmonicon / Veyran / Isshin family).
- **grant_ability with `granted`**: static grants become granted keywords; triggered grants with a known
  object or player event become grant triggers; mana grants (Cryptolith Rite, Chromatic Lantern) become
  granted mana abilities unless the mana is spend-restricted; `{T}`/mana-cost activated grants. A grant's
  "as long as …" condition is checked. One-shot static grants run their sub effects on the target.
- Analysis side: `ir-lints.js` self-only-protection counts `prevent_damage` / `regenerate` on others and
  the protective restriction kinds. `gameplan.js`, `rules.js` (engine2), `interactions.js` and the rules
  backfill / audit scripts match on oracle text or ops that v7 kept, so nothing stopped matching; the one
  loss is that an old-form monarch filed as a triggered `grant_ability` no longer counts as "borrowed".

### Explicit skips (logged, not silent)

`blocked_only_by`, `must_attack` / `must_block` / `must_be_blocked`, `cant_activate`, `cant_search`,
`cant_draw`, `cant_play_lands`, `max_one_spell`, `cast_timing`, `players_cant`, `loses_abilities`
(except Aura neuters), `cant_lose_life`, `cant_be_sacrificed`, `other`; any restriction with an
"unless / except" tail; prevention shields of a set amount; static `prevent_damage` outside the known
texts; `change_type` that changes colour or non-land types (Blood Moon, Starfield of Nyx, Biotransference,
Maskwood Nexus, "is the chosen type" — Metallic Mimic, Roaming Throne); one-shot `extra_trigger`;
choices of other kinds (`other`, card name); granted triggers on unknown events (dealt damage, cast a
spell); granted activated abilities with a non-mana, non-tap cost (Necrotic Sliver); granted loyalty
abilities; granted triggered / mana / activated abilities given on resolution (Urza's Saga chapters,
Fake Your Own Death, Tamiyo).

### Measured (100 pods crash seed 21, 100 pods skip seed 17, 240 games per deck WR; 124 decks)

Pools rebuilt with the 1,423 p14 rows present at the time (1,367 of 10,293 pool entries, 574 cards).

| Run | Throws | Skip cards (sum of 5 pools) | card×reason |
|---|---|---|---|
| A: old code, old IR | 0 | 819 | 959 |
| B: new code, old IR | 0 | 818 | 958 |
| D: old code, v7 IR | 0 | 1,032 | 1,251 |
| C: new code, v7 IR | 0 | 933 | 1,129 |

- A → B: identical win rates (mean |ΔWR| ≤ 0.1): the text fallback is intact.
- D → C: three decks moved more than 10 points, all back toward A: Isshin 17.1 → 32.1 (A 27.1), Obeka
  9.2 → 19.6 (A 20.8), Titania lands 29.6 → 40.0 (A 37.5). Old code dropped extra-trigger and
  extra-land statics once v7 refiled them.
- A → C: no deck moved more than 10 points (largest Sram +9.6, Muldrotha −8.8; mean |ΔWR| 1.9–2.7 per pool).
- C still has more skips than A: mostly reworded filter / condition text in the new rows and
  restrictions that used to be silently moot and are now logged. The call count grows because of new
  filter texts (Dream Devourer "nonland card without foretell", Triarch Stalker, Tribute to the World Tree).
- After the runs: the filter now reads "with +1/+1 counters on them" without an article (Herald of Secret
  Streams, 6,225 skip calls in b1 run C). Checked with a 40-pod crash sweep on b1 and pool7 (0 throws);
  the tables above were not re-run.

### Still open

- Chosen-type change_type; Blood Moon-style land type replacement; colour changes.
- `must_attack` (Legion Warboss, Chaos Dragon) and `blocked_only_by` (Delney, Shifting Sliver) in combat.
- `cant_activate` (Linvala), conditional restrictions ("unless you control seven or more lands").
- Granted abilities with sacrifice costs, on unknown events, loyalty abilities, and grants on resolution.
- Vocab gaps reported, not changed: no restriction kind for "loses <keyword>" (Colossus Hammer files it
  as `loses_abilities`), no field for a restriction's "unless" condition, no structured "chosen type".

## Fourteenth round — house pool (2026-12-07)

Every deck that can be an AI opponent in Playtest vs AI was put through the sim's checks: the 88 house lists
(`engine2/fixtures/decks` on the playtest branch: 27 here plus 61 added there) and the owner's nine decks.
Pools are in the scratchpad only (owner lists are never committed). The manifest of which house decks have been
judged is `engine2/fixtures/judged-decks.json`.

### Already judged?

A house deck counts as judged when a deck with the same commander and ≥95% of the same list sat in an earlier
judged pool (snap3, the 64-deck pool of judge round 16, night batches 1–3). **All 88 match at 100%**, so no house
deck needed a first judge round. The owner's Thranduil, Jyoti, Vren, Ingris and Helga lists also match at 100%;
owner decks A–D (four others) had never been judged (owner deck A shares its commander with a precon, 73% overlap).

### Step 1–2 on all 97: crash sweep, unread report, coverage, win rates

- **Coverage (the playtest `opponentOk` rule).** 86 house decks pass. Two fail and are not marked judged
  (listed under `excluded` in the manifest): `weak-gornog-warriors` has 92 cards (91 + commander; needs 95), and
  `edhrec-vadrik-spells` is at 96.9% (Searing Touch and Seething Anger have no semantics; needs 97%). Owner decks:
  seven pass; owner deck D has 93 cards (left out at the owner's request as an incomplete deck) and owner deck C
  has one card the catalogue does not know (its list names "Hallowed Fountain // Hallowed Fountain").
- **Sweeps** (coverage-balanced pods of four from all 97, four games a pod, seeds fixed):

| sweep | engine | games | throws | loops (kernel caps) | slow pods (>20 s) |
|---|---|---|---|---|---|
| 1 (seeds 41–48) | b56709e | 6,400 | 0 | 1 (Kaya's Ghostform) | 1 (Hallowed Haunting) |
| 2 (seeds 51–58) | b56709e + first fixes | 4,792 | 2 (Room clone) | 3 (Tergrid + Enduring Curiosity, Thousand-Year Storm, Yedora) | 1 |
| 3 (seeds 61–66) | 8f63168 | 6,000 | 0 | 0 | 0 |
| 2 again (51–58) | 8f63168 | 4,800 | 0 | 0 | 0 |
| 4 (seeds 71–78) | 8f63168 + batch fixes | 4,800 | 0 | 0 | 1 (Scute Swarm at the permanent cap, below) |
| 5 (seeds 81–88) | this commit | 4,800 | 0 | 0 | 0 |

  Sweep 1 having no throw was luck of the seeds: the Room crash was there before this round.
- **Unread text**: summed over decks, 1,441 distinct skipped cards / 1,758 card×reason rows in sweep 1 →
  1,326 / 1,607 in sweep 5 (fewer games in sweep 5, so not a like-for-like count).
- **Win rates** (sweep 1 before the fixes, sweep 5 after; about 260 and 200 games per deck, par about 25%, one
  standard error 3 points; pods are drawn from all 97 decks, the weakened `weak-*` lists included):

| deck | cov % | opponentOk | judged (round) | WR before → after | skipped cards | flag |
|---|---|---|---|---|---|---|
| atraxa-counters | 100 | yes | 2026-12-06 (r16) | 59.6 → 68.4 | 6 | high |
| chulane-blink | 100 | yes | 2026-12-06 (r16) | 36.9 → 37.7 | 4 |  |
| edgar-vampires | 100 | yes | 2026-12-06 (r16) | 48.1 → 53 | 5 | high |
| edhrec-animpakal-gnomes | 100 | yes | 2026-12-07 (n2) | 52.7 → 56.6 | 8 | high |
| edhrec-aragorn-uniter | 100 | yes | 2026-12-07 (n2) | 28.8 → 25 | 12 |  |
| edhrec-feather-heroic | 100 | yes | 2026-12-07 (n2) | 38.1 → 37.5 | 12 |  |
| edhrec-giada-angels | 100 | yes | 2026-12-06 (r16) | 59.2 → 49.5 | 13 | high |
| edhrec-greasefang-vehicles | 98.4 | yes | 2026-12-07 (n3) | 6.9 → 7 | 17 | low |
| edhrec-gwenna-counters | 100 | yes | 2026-12-07 (n3) | 36.3 → 37.5 | 12 |  |
| edhrec-hakbal-explore | 100 | yes | 2026-12-06 (n1) | 20.8 → 23.5 | 15 |  |
| edhrec-isshin-attacks | 100 | yes | 2026-12-06 (r16) | 24.6 → 23 | 16 |  |
| edhrec-jhoira-suspend | 100 | yes | 2026-12-07 (n2) | 12.7 → 12.8 | 18 |  |
| edhrec-kaalia-cheat | 100 | yes | 2026-12-06 (r16) | 33.6 → 33.9 | 11 |  |
| edhrec-kinnan-mana | 100 | yes | 2026-12-06 (n1) | 8.1 → 8.5 | 25 |  |
| edhrec-krark-coinflip | 100 | yes | 2026-12-06 (n1) | 4.9 → 3.4 | 16 | low |
| edhrec-lightpaws-auras | 100 | yes | 2026-12-06 (r16) | 78.1 → 85.5 | 13 | high |
| edhrec-lonis-clues | 100 | yes | 2026-12-07 (n3) | 3.1 → 3.6 | 20 | low |
| edhrec-maelstrom-cascade | 100 | yes | 2026-12-06 (r16) | 40.9 → 40.3 | 28 |  |
| edhrec-magda-outlaws | 100 | yes | 2026-12-06 (n1) | 6.5 → 7 | 17 | low |
| edhrec-marchesa-monarch | 100 | yes | 2026-12-06 (r16) | 24.2 → 19.5 | 18 |  |
| edhrec-marina-rooms | 100 | yes | 2026-12-06 (r16) | 8.5 → 8.9 | 11 |  |
| edhrec-mothman-rad | 100 | yes | 2026-12-06 (r16) | 36.2 → 26.6 | 19 |  |
| edhrec-mrhouse-dice | 100 | yes | 2026-12-07 (n2) | 13.6 → 13.7 | 30 |  |
| edhrec-otrimi-mutate | 100 | yes | 2026-12-06 (r16) | 12.3 → 12.5 | 16 |  |
| edhrec-pantlaza-dinosaurs | 100 | yes | 2026-12-06 (r16) | 40.4 → 34 | 15 |  |
| edhrec-prosper-exile | 100 | yes | 2026-12-06 (r16) | 25.8 → 25.5 | 26 |  |
| edhrec-rhys-tokens | 100 | yes | 2026-12-07 (n2) | 32.6 → 30.1 | 16 |  |
| edhrec-satsuki-sagas | 100 | yes | 2026-12-07 (n3) | 30.6 → 34.2 | 26 |  |
| edhrec-satya-energy | 100 | yes | 2026-12-06 (r16) | 21.5 → 14.1 | 30 |  |
| edhrec-sauron-ring | 100 | yes | 2026-12-06 (r16) | 27.3 → 21.5 | 13 |  |
| edhrec-sisay-legends | 100 | yes | 2026-12-06 (n1) | 3 → 3.1 | 12 | low |
| edhrec-tergrid-discard | 100 | yes | 2026-12-06 (r16) | 26.9 → 17.7 | 5 |  |
| edhrec-tom-bombadil-sagas | 100 | yes | 2026-12-06 (r16) | 14.9 → 11.5 | 20 |  |
| edhrec-tovolar-werewolves | 100 | yes | 2026-12-06 (r16) | 22.8 → 26.5 | 24 |  |
| edhrec-vadrik-spells | 96.9 | **no** | — | 10.3 → 10.3 | 11 |  |
| edhrec-veyran-magecraft | 100 | yes | 2026-12-06 (r16) | 26.9 → 28.4 | 6 |  |
| edhrec-volo-clones | 100 | yes | 2026-12-07 (n3) | 39 → 40.3 | 14 |  |
| edhrec-wilhelt-zombies | 100 | yes | 2026-12-06 (r16) | 13.8 → 10.2 | 6 |  |
| edhrec-yshtola-drain | 100 | yes | 2026-12-06 (r16) | 45.4 → 55.9 | 14 | high |
| grazilaxx-scholar | 100 | yes | 2026-12-06 (r16) | 34.9 → 35.2 | 4 |  |
| guff-superfriends | 100 | yes | 2026-12-06 (r16) | 25 → 21.1 | 13 |  |
| korvold-aristocrats | 100 | yes | 2026-12-06 (r16) | 14.6 → 20 | 1 |  |
| kozilek-eldrazi | 100 | yes | 2026-12-06 (r16) | 22 → 23 | 14 |  |
| krenko-goblins | 100 | yes | 2026-12-06 (r16) | 50 → 52.6 | 12 | high |
| meren-reanimator | 100 | yes | 2026-12-06 (r16) | 27.3 → 31.1 | 1 |  |
| muldrotha-graveyard | 100 | yes | 2026-12-06 (r16) | 21.6 → 23.5 | 4 |  |
| obeka-upkeep | 100 | yes | 2026-12-06 (r16) | 23.1 → 20.4 | 34 |  |
| omnath-landfall | 100 | yes | 2026-12-06 (r16) | 49.2 → 45.4 | 16 | high |
| phenax-mill | 100 | yes | 2026-12-06 (r16) | 14.2 → 16.1 | 7 |  |
| precon-anje-madness | 100 | yes | 2026-12-06 (r16) | 7.6 → 10.3 | 12 |  |
| precon-brimaz-battles | 100 | yes | 2026-12-07 (n2) | 14.6 → 15.3 | 7 |  |
| precon-bumbleflower-grouphug | 100 | yes | 2026-12-07 (n3) | 29.6 → 28 | 13 |  |
| precon-caesar-legion | 100 | yes | 2026-12-07 (n2) | 9.1 → 9.8 | 22 |  |
| precon-daretti-artifacts | 100 | yes | 2026-12-06 (r16) | 5.3 → 5.2 | 6 | low |
| precon-eowyn-rohan | 100 | yes | 2026-12-07 (n2) | 31.6 → 34.6 | 15 |  |
| precon-felothar-defenders | 100 | yes | 2026-12-06 (n1) | 23.1 → 29.6 | 10 |  |
| precon-gravemother-slivers | 100 | yes | 2026-12-06 (n1) | 20.1 → 21.1 | 15 |  |
| precon-kalamax-copy | 100 | yes | 2026-12-06 (r16) | 6.7 → 6.6 | 18 | low |
| precon-kaust-disguise | 100 | yes | 2026-12-06 (r16) | 8.3 → 9.2 | 12 |  |
| precon-kotori-vehicles | 100 | yes | 2026-12-06 (r16) | 17.3 → 14.8 | 14 |  |
| precon-lathril-elves | 100 | yes | 2026-12-06 (r16) | 30.4 → 31.4 | 2 |  |
| precon-nalia-party | 100 | yes | 2026-12-07 (n3) | 30.3 → 25.5 | 20 |  |
| precon-nelly-goad | 100 | yes | 2026-12-06 (r16) | 11.4 → 9.2 | 30 |  |
| precon-ranar-foretell | 100 | yes | 2026-12-06 (r16) | 19.7 → 22.5 | 10 |  |
| precon-saheeli-artifacts | 100 | yes | 2026-12-07 (n3) | 21.1 → 14 | 12 |  |
| precon-sefris-venture | 100 | yes | 2026-12-06 (r16) | 10.2 → 9.4 | 23 |  |
| precon-swarmlord-tyranids | 100 | yes | 2026-12-07 (n3) | 10.2 → 8.5 | 15 |  |
| precon-szarekh-necrons | 100 | yes | 2026-12-06 (n1) | 21.9 → 27.5 | 17 |  |
| precon-temmet-eternalize | 100 | yes | 2026-12-06 (r16) | 24.3 → 18 | 10 |  |
| precon-terra-revival | 100 | yes | 2026-12-07 (n2) | 16.5 → 12.5 | 28 |  |
| precon-ulalek-eldrazi | 100 | yes | 2026-12-06 (r16) | 24.6 → 31.1 | 12 |  |
| precon-winter-delirium | 100 | yes | 2026-12-06 (r16) | 45.4 → 49 | 8 | high |
| precon-yuma-deserts | 100 | yes | 2026-12-06 (r16) | 15.9 → 21.4 | 6 |  |
| precon-zedruu-politics | 100 | yes | 2026-12-06 (n1) | 10.5 → 10 | 25 |  |
| rakdos-chaos | 100 | yes | 2026-12-06 (r16) | 31.1 → 33.3 | 6 |  |
| sram-voltron | 100 | yes | 2026-12-06 (r16) | 27.7 → 28.1 | 4 |  |
| sythis-enchantress | 100 | yes | 2026-12-06 (r16) | 60.2 → 61.7 | 1 | high |
| talrand-spellslinger | 100 | yes | 2026-12-06 (r16) | 31.3 → 31 | 2 |  |
| ur-dragon-dragons | 100 | yes | 2026-12-06 (r16) | 45.7 → 45.6 | 9 | high |
| weak-gornog-warriors | 100 | **no** | — | 1.2 → 1.5 | 9 | low |
| weak-karlach-combat | 100 | yes | 2026-12-06 (r16) | 29.5 → 29.6 | 10 |  |
| weak-rev-theft | 100 | yes | 2026-12-06 (r16) | 26.4 → 27.6 | 53 |  |
| weak-samwise-food | 100 | yes | 2026-12-06 (r16) | 5.8 → 10.6 | 9 |  |
| weak-titania-lands | 100 | yes | 2026-12-06 (r16) | 41.5 → 29.7 | 13 |  |
| weak-treebeard-lifegain | 100 | yes | 2026-12-06 (r16) | 17.9 → 12.5 | 4 |  |
| xyris-wheels | 100 | yes | 2026-12-06 (r16) | 45.8 → 46.9 | 3 | high |
| yuriko-ninjas | 100 | yes | 2026-12-06 (r16) | 34.8 → 31.7 | 15 |  |
| zada-copy | 100 | yes | 2026-12-06 (r16) | 10.2 → 21.9 | 11 |  |

  Read in traces (12 traced games each, the deck in seat 1 of random pods):
  - **Low.** Sisay, Lonis, Krark, Magda, Greasefang, Daretti and Kalamax lose by turns 6–11 without a working
    plan: their commander is cast on curve and recast often (Magda 29 times in 12 games) but the payoffs are slow
    or unread (Sisay's legend tutoring, Lonis's clue engine, Daretti's −2 loop, Kalamax copying). Already on the
    open list from earlier rounds; nothing new broke. `weak-gornog-warriors` and `weak-samwise-food` are weak on
    purpose (bracket 1–2 only). Owner deck B is the weakest owner deck (2–4%); owner deck D (8%) is out.
  - **High.** Light-Paws (78–86%) wins on turns 6–8 by commander damage: it tutors an Aura per Aura cast and the
    pilots rarely remove an enchanted commander; umbra armor and damage redirection are still unread (open since
    batch 1). Atraxa, Sythis, Giada, Y'shtola, Anim Pakal, Krenko, Edgar, Omnath, Winter, Xyris and The Ur-Dragon
    sit at 45–68%; their traces show the decks' own plans working (counters + proliferate, enchantress draw, Angels,
    drain, go-wide Goblins/Gnomes, landfall). Nothing in their traces was a rules error; the gap is the weak half
    of the pool (pilots that do not interact enough) more than these decks.

### Fixed from the sweeps (each with a kernel check)

- **Kaya's Ghostform loop**: an Aura or Equipment kept seeing "its" creature die after the card had come back as a
  new object (same turn). `Game#move` counts battlefield entries (`bfEntries`); `lastHost` must match it.
- **Room clones crashed** in `Game#unlock`: a clone of a Room (Clever Impersonator) keeps its own card in
  `frontDef`, which unlock read as a Room half. Clones are no longer offered as doors.
- **Enduring Curiosity** filed as `return_from_gy` (not `reanimate`) came back as a creature: with Fleshbag
  Marauder and Tergrid it looped 20,000 triggers. The Enduring text now goes through the same path either way.
- **Tergrid** returned its controller's best creature from their own graveyard when an opponent sacrificed:
  "that card" in the target text only now means the event's card; an opponent's card is a logged skip
  (cross-player reanimation is not modelled).
- **Thousand-Year Storm** copied 300 times (the count read every instant and sorcery on the stack); it counts
  the instants and sorceries you cast before it this turn (`you.instSorcSpellsThisTurn`).
- **Yedora, Grave Gardener** returned the creature as itself; Sakura-Tribe Elder was sacrificed 13,000 times in a
  turn. It comes back face down as a Forest land (`putFaceDown(obj, 'forest')`).
- **Speed**: a static condition about the controller's board only ("as long as you control seven or more
  enchantments") is cached per epoch and source; one Sythis game went from 30 s to 3 s.

### Judge round (batch 1 of this round)

No house deck needed one, so the batch was owner decks A, B, C (never judged) and D (already running when the
owner asked to leave it out; its findings are not used), with Vren, Tergrid, Marina, Sythis, Kaust and Veyran
(decks touched by the fixes above) to fill the pods. `sim-judge.js --games 10 --cover --seed 1401`, sonnet.

- Mean turn score **8.09** over 341 turns; **50** engine suspicions (42 outside owner deck D).
  Per deck: Sythis 9.2, owner deck B 8.5, Kaust 8.5, Marina 8.3, Veyran 8.0, owner deck A 7.9, owner deck C 7.7,
  Tergrid 7.5, Vren 7.0.
- Fixed from it (kernel checks):
  - **Braids, Cabal Minion** made a chosen opponent sacrifice on every upkeep: "that player" on an upkeep
    trigger is the player whose upkeep it is (5 suspicions).
  - **Composer of Spring**'s "instead" branch, filed before the effect it replaces, ran both (two permanents a
    trigger; 3 suspicions). An "instead" branch now replaces the plain effect that follows it.
  - From the sweep's unread report: "as long as it's equipped" (Merry, Esquire of Rohan) and "if <name>'s power is
    N or greater" (Jor Kadeen) are read.
- Read and judged wrong: Vren's lone Rat at 3/3 (Vren is a Rat, and another Rat was in play).
- Open from the batch: Overgrowth / Wild Growth-style Aura mana; Marina's lands animated as X/X for
  enchantments (0/0, they die); Mirror Room's token copy and the enchantment return on unlock; Kaust's turned-up
  land search; Dark Deal discarding whole hands; Swan Song-style exile until end step (owner deck B); Ral's damage and
  Veyran's magecraft pump with copies; Reflecting Pool / Exotic Orchard producing mana with no source; a
  Wicked Role unattached; Akroan Horse's control exchange on ETB; Floodpits Drowner's stun ignored by a tap
  ability; Reversal-style "return to hand" with a copy; ward not charged on one target; an additional cost
  charged twice (In Garruk's Wake); Shadow Rift cast with no creature to target.

### Still open (this round)

- Scute Swarm grows to the 300-permanent cap and the pod stalls to turn 25 (10 s a game, combat checks over
  ~300 creatures): not a loop, but slow; a cheaper `canBlock` / `protectedFrom` would fix the time.
- The two excluded house decks need their lists fixed (Gornog: 8 cards short) or semantics for Searing Touch and
  Seething Anger (not extracted: no extraction this round).
- Card clauses still unread from the sweep's unread report (owner decks included): Crystal Barricade (static "prevent all noncombat damage"),
  Cursed Mirror (enters as a copy), Parting Gust (gift), Sword of Wealth and Power ("when you next cast an
  instant or sorcery this turn"), The Dominion Bracelet (granted {15} ability), Unstable Glyphbridge // Sandswirl
  Wanderglyph (per-player choice, exile-two cost), Your Temple Is Under Attack (pray for protection / strike a
  deal modes).
- Light-Paws stays the pool's top deck by a wide margin (open since batch 1).

### Measured

- Kernel checks 590 → 609. `npm test`, smoke and integration tests pass.

## Fifteenth round — cards the AI never casts, and a Thranduil judge round (2026-12-16)

The playtest dashboard counts, per owner deck, how often a card is cast once it is in hand. Cards cast in under ~10% of
the games that drew them were traced: every main phase they sat in hand (could the mana pay, the pilot's priority), every
response window, and how each left the hand. Most were the pilot's valuation, not the rules. Each fix has an
`expert-<key>` switch and was measured in 400 games against random threes of the eleven house decks the playtest
server seats (seeds 1–4, 25 pods each, seat 0 switched, the same pods both arms; one standard error is about 1.5 points
at 10%, 2.1 at 25%, 2.5 at 50%).

| key | what was wrong | deck | wins, off → on |
|---|---|---|---|
| `gytutor` | Buried Alive / Entomb priority 78, under every 4-drop creature (84–85): held for turns while the plan waited on the pieces they fetch | Thranduil | 39 → 41 |
| `spareprot` | protection instants were cast only against targeted removal; the rest sat in hand and went to hand size. Now, at the end of the turn before ours, a spare one whose effect lasts (+1/+1 counter, Role token, life) goes on our best creature; one is kept unless the hand is full | Helga | 92 → 96 |
| `edictmax` | "sacrifices … with the greatest mana value among …" read the choice as a filter: it matched nothing, so the edict was worth 0 (Flare of Malice never cast) | Vren | |
| `shrink` | "Target creature gets -5/-5" read as a combat trick of ours (Dismember held for combat, never cast) | Vren | |
| `wrath1` | a one-sided sweeper was left out of the sweeper logic and nothing else picked it up (In Garruk's Wake never cast) | Vren | |
| `undying` | "When this creature dies, return it" was no answer to removal (Undying Malice, Not Dead After All) | Vren | |
| (four together) | | Vren | 200 → 204 |
| `fetchcol` | a land searched for was the first that fit (all lands scored 75): Elven Passage fetched a third Swamp with green cards waiting | Thranduil | 40 → 41 |

All are inside noise on these decks, and none loses; they are kept as correct play. The engine resolved every one of
these cards right (Flare of Malice takes the greatest mana value; Dismember kills the creature it is aimed at).

Measured and dropped (no effect): casting a combo piece held in hand with spare mana once no discard outlet is left
(38 → 38), and a priority bonus for legendary Elves while Thranduil is out (his loot trigger digs; 39 → 39).

### Thranduil judge round (18 games read inline, seeds 5 and 9)

- Won games went off as planned (round 9, the four pieces binned by Entomb, Buried Alive and the loot trigger).
- Misplays: Buried Alive held behind creatures (game 1: three turns; game 2: never cast, Thranduil held "until the
  pieces are in" with the card that bins them in hand) → `gytutor`; Elven Passage fetching the wrong colour → `fetchcol`.
- Not misplays: Lathril, Immaculate Magistrate and Imperious Perfect "stuck in hand" are held on purpose (wanted in
  the graveyard); Intruder Alarm waits for the go-off turn.
- What limits the deck is speed, not play: in 200 traced losses Thranduil is out at round 8.3 with three or four
  pieces still in the library; the combo plan still beats fair play (41 vs 35 wins without it).

### Not fixed

- Helga's Shore Up / Biosynthic Burst untapping Helga for a second tap of her X mana.
- Zero Point Ballad (an X sweeper) and Blasphemous Edict (each player sacrifices thirteen): left to the sweeper rule.
- Sephiroth's Exsanguinate and Hero's Downfall: cast late by choice (creatures first, a larger X).

Tests: `scripts/sim-pilot-strategy-test.js` (fixtures in `scripts/fixtures/parts/pilot-strategy-cards.json`), each rule
on and switched off.

### The loops' other wins (16 Dec, later)

The combo planner knew two Thranduil routes, both ending in Lathril's "each opponent loses 10". The list has more, now
plans of their own (engine2/sim/combo.js `detectExtras`, considered only next to a deck's own host plan, so no deck that
had no plan changes):

| key | what it plays | when |
|---|---|---|
| `flourish` | the host loop with its tokens from Flourishing Defenses on the battlefield (each counter-paid untap makes one), no Imperious Perfect | as the main plan |
| `engine` | Devoted Druid + Immaculate Magistrate with no kill piece: unbounded untaps, so the finishers below, then the attack | once a turn, precombat |
| `alarmwide` | the Intruder Alarm loop with no kill piece, the same finishers | only when they make the attack lethal (the Alarm keeps our creatures tapped after) |
| `spread` | lethal attackers go to opponents not yet covered (fewest blockers first), not all at the lowest life | any combo deck's attack |

Finishers (`finishLoop`, `pumpAttackers`): tokens into an "each opponent blights" trigger (High Perfect Morcant) until
no opposing creature is left; tokens into a sacrifice-draw (Vampiric Rites) to dig, with black from an any-colour Elf;
the loop's mana floated for what the dig finds (Game#manaUnits, so a tutor for Lathril can follow and the kill plan go
off the same turn); at the declaration of attackers every creature able to attack made lethal (+1/+1 counters, a target
pump again and again, or a team pump with unbounded mana), the host untapped by its own loop first.

Thranduil (Will's prod list, unmodified), 400 games each arm, same pods: all four off 41 wins → on 49; a new loop ran in
54 games, 27 of them won. Tests: scripts/sim-pilot-strategy-test.js (45 checks, each rule on and off).

`trample` (Will: "when attacking is the plan Chronicle of Victory helps"): a permanent that gives our creatures trample
(Chronicle of Victory, chosen Elf) is cast ahead of bodies (91) when a loop that ends in an attack is a piece away; with
it a pumped attacker is lethal through chump blockers — pumpAttackers sizes a trampler past life plus every blocker's
toughness, wideLethal counts one trampler per opponent whatever they block with, and `spread` treats such a player as
covered. 400 games each arm on the unmodified list: identical (49 / 49) — in 200 traced games Chronicle (one copy, six
mana) was never on the battlefield when a loop attacked (0 of 28). The tests (scripts/sim-pilot-strategy-test.js) show
the line itself.

## Sixteenth round — five more house decks that play differently (2026-12-17)

Five EDHREC-average lists whose plans the 88 house decks do not cover, added to the house pool
(`engine2/fixtures/decks`, `judged-decks.json`), each with every card VERIFIED in the catalogue (the tracker's count at
439f949b) and passing the whole playtest deck check (static, per-card pass, sweep, works-elsewhere waiver) against the
house pool as it is with them in it.

| deck | plan | win rate (60 pods × 4, par 25%) | judge (rounds 1 → 2) |
|---|---|---|---|
| `edhrec-ygra-food` (Ygra, Eater of All) | other creatures are Food: sacrifice, counters | 23% → 21% | 7.4 → 7.3 |
| `edhrec-chatterfang-squirrels` (Chatterfang, Squirrel General) | Squirrel tokens, forage, sacrifice | 26% → 25% | 7.3 → 7.4 |
| `edhrec-atla-eggs` (Atla Palani, Nest Tender) | eggs that die into creatures off the top | 19% → 18% | 8.0 → 7.0 |
| `edhrec-glarb-toplibrary` (Glarb, Calamity's Augur) | lands and big spells off the top of the library | 13% → 13% | 7.3 → 7.5 |
| `edhrec-ghyrson-pingers` (Ghyrson Starn, Kelermorph) | 1-damage pingers, each doubled | 13% → **46%** (high) | 7.3 → 7.0 |

"Before" is the start of the round, "after" this commit. Ghyrson's jump is the fix below (it had been shooting its own
pingers); 46% is inside the pool's range (Lonis 4% to Light-Paws 85%) but over the 45% line the fourteenth round flagged: watch it.

### Choosing them

The EDHREC top commanders (year, month, week: 130), minus the 33 already in the pool: 97 average lists, scored against
the catalogue's per-card state (the card lock's `--catalog` rule, dumped per card). 34 lists were VERIFIED in full. Every
one was then put through the whole deck check: **only Ygra passed as fetched**. The rest stopped on one to six cards,
nearly all "the deck check never saw this work". The same holds for the house pool itself: on the current engine only
12 of the 91 lock-checked house decks have no problem card, so with the strict coverage gate on, the judged pool that
actually seats is about a dozen decks (`playtest_deck_checks`, account 0). Adding decks that pass is worth more than it
looked.

Where a list stopped only on a coverage line, the card was played on the seat harness; when it played right, it was
swapped for the commander's most-included card of the same type (EDHREC commander page, VERIFIED, not already in the
list). Each fixture lists its swap under `changed`:

- Atla Palani: Marauding Raptor → Hulking Raptor
- Glarb: Thassa's Oracle → Loot, Exuberant Explorer
- Ghyrson Starn: Smash to Dust → Fierce Guardianship, Spikefield Hazard → Consider, Urabrask // The Great Work → Young Pyromancer
  (Scalding Viper → Firespitter Whelp at first; Viper went back in after the fixes below)
- Chatterfang: Verdant Command → Tear Asunder
- Ygra: Mirkwood Bats → Warren Soultrader (Ygra passed as fetched while the 27 trial lists were in the folder; with the
  pool as it ships the sweep no longer reaches Mirkwood Bats' trigger)

Not taken: Zaxara (X spells: Unbound Flourishing is the deck), Animar (Temur Sabertooth is the deck), Bello, Voja (Elves
again), Gishath and The First Sliver (tribes already in the pool).

### Played wrong although VERIFIED (fixed, rows in `scripts/sim-part-house5-test.js`)

- **Ghyrson Starn, Kelermorph** dealt its 2 damage to the *source* of the 1 damage, so it shot its own Electrostatic
  Field, Kessig Flamebreather and Chandra's Incinerator on every ping (seen in judge round 1's traces, not flagged by
  the judge). "to that permanent or player" after a "deals damage to a permanent or player" trigger is now the one dealt
  the damage (`read/damage.js` `it: 'dealt'`; effects.js takes `evt.to`, else `evt.victim`).
- **Primordial Hydra**: "double the number of +1/+1 counters on this creature" was filed as the player's own counters
  (Aetheric Amplifier's form) and doubled nothing (`read/put_counter.js`: not `players` when the words name the permanent).
- **Neverwinter Hydra**: "roll X d6 … the total of those results" was unread; the Hydra entered as a 0/0 and died
  (`filter.js`: rolled once through `rollDiceN`, X as paid, 0 when not cast).
- **The Goose Mother**: "half X, rounded up" was a gap when it was not cast (reanimated, cheated in): X is 0 (107.3m), as
  bare X already was (`filter.js`, both half-X paths).
- **A once-each-turn trigger that moves its own source** (Pantlaza's discover into a sweeper) crashed the game
  (`src.used` reset by the zone change, 400.7): the old object's state is marked.

### Pilot misplays the judge found (fixed)

- **Decking itself on purpose.** Ygra cast Season of Gathering for "draw cards equal to the greatest power" with Ygra at
  132 power and lost on the spot; Glarb did the same with mandatory draws. `effects.estimate` scores a draw of more cards
  than the library holds at −100 (704.5b), so no mode chooser or cast decision takes it.
- **Eating its lands.** Ghyrson flashed back Lava Dart ("Sacrifice a Mountain") on two lands, three times in two rounds.
  An alternative cost that sacrifices a land is not used under six lands.

### Judge rounds

`sim-judge.js --dir <the five + Chulane, Korvold, Talrand> --games 12 --cover --model sonnet`, seeds 1501 and 1502 (round
2 on this commit's engine). Mean turn score 7.30 (435 turns) → 7.30 (424 turns); **no `engine_suspect`** either round. Every
`other`, `wasted_activation` and `pointless_cast` note was read against the trace: the Ghyrson error above was found
that way. Also checked and right: Manabarbs with Ghyrson (a land tapped costs 1 + 2: Manabarbs is a source its controller
controls), Marauding Raptor, Thassa's Oracle, Spikefield Hazard, Smash to Dust, Nyxborn Hydra, Torment of Hailfire, Chimil,
Glorious Sunrise, Unbound Flourishing, Sunbird's Invocation, Mirkwood Bats (each played on the seat harness).

### Still open

- Frantic Search discarding the creatures it then had mana to cast.

### Fixed after the round (17 Dec, Will: "cards proven by tests shouldn't block decks … fix these")

- **The deck check honours `card-lock-proven.json`** (`lib/playtest/proven.js`, shared with the card lock): a proven
  card's "never saw this work" no longer blocks a deck (it shows as waived, "in a play test (<script>)"); any other kind
  of record still blocks. The proven file is part of the deck check's engine revision, so a new proof re-checks decks.
  Marauding Raptor, Thassa's Oracle, Temur Sabertooth, Mirkwood Bats and Spikefield Hazard are proven by the house5 rows.
- **Temur Sabertooth**: the AI never used the ability (its effects estimate to 0); the "pays and declines" seen was a
  forced activation on a table with no lands. An ability that returns your own permanent is now worth the best one it
  would return (its enters-trigger, less half its mana value; nothing if you could not recast it): it returns Wall of
  Omens and leaves a vanilla creature alone. Same scorer as the target pick (pilot.js rebuyWorth).
- **Scalding Viper is back in the Ghyrson list** (Firespitter Whelp out). It is "Scalding Viper // Steam Clean", an
  Adventure; the precheck's record ("Return target nonland permanent …") was Steam Clean's own, not a misattribution as
  first reported here. The card pass cast Steam Clean at an opponent's Apex Altisaur, which the deck's own pingers and
  the Altisaur's fights killed before it resolved, so it fizzled every time. The card pass now casts an other-face spell
  that lost its target once more, at a noncreature permanent (card-pass.js, "other faces as spells").
- **Skyclave Shade** (Will's Sephiroth list): "Landfall — … if this card is in your graveyard and it's your turn, you may
  cast it from your graveyard this turn" was never seen. The card pass now puts a card with a graveyard landfall trigger
  (cards.js rec.gy) into the graveyard and plays a land on its owner's turn. The prod Sephiroth list (17 Dec, with
  Pitiless Plunderer, Midnight Reaper and Zulaport Cutthroat added) passes the whole deck check, every card verified;
  the three new cards have play rows in the house5 test.
- **Draw punishers**: a draw's worth counts the life an opponent's "whenever an opponent draws a card" trigger takes
  (fixed damage or life loss to that player: Razorkin Needlehead, Sheoldred). A draw that would kill is never made; one
  that leaves 5 life or less is not worth it. Activated draws, may-draws and draw spells all go through the estimate.
- Testing note: a pool snapshot written after a deck was loaded carries the old readings (`e.rd` is kept on the IR);
  re-snapshot after any reader change before sweeping or judging.
