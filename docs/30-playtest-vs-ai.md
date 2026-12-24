# 30 — Playtest vs AI (a deck against three engine-driven AI players on the tabletop)

**Status:** v2, run end to end in a browser against the local tabletop. Off unless both sides are configured.

**The engine runs the person's seat too** (driver v2, [29-playtest-live-driver.md](./29-playtest-live-driver.md)): their
library order and hand, what they may play now, their spells, abilities, triggers, combat and priority. The person plays
through the table (drag a card out of the hand, click a permanent, click targets) and the engine checks every play.
The physical cards follow the engine through a **controller**: one more socket at the table, keyed to the person's seat,
that sees and arranges only that seat's hand and library, and talks to the person privately (the engine strip).

From a deck's menu, **Playtest vs AI** opens a four-seat Commander table on the tabletop app (TableTopSim). The person
sits at one seat with the open deck. Three AI players sit at the others. They are played by the sim engine
([29-playtest-live-driver.md](./29-playtest-live-driver.md)) and move real cards on the table at human speed.

## How it fits

```
MTG Archive (this repo)                                      Tabletop (wjreed2/TableTopSim)
──────────────────────                                      ──────────────────────────────
deck menu → POST /api/playtest/start {deckId}
  lib/playtest/routes.js   owner + deck checks, share link
  lib/playtest/decks.js    snapshots, opponents
  lib/playtest/session.js  ── POST /api/playtest/rooms (Bearer PLAYTEST_SECRET) ──▶  a 4-seat "long" table, playtest on
                           ◀─ { code, aiKey, ctlKey, url } ───────────────────────
                           three TableClients (WebSocket, hello with aiKey) ─────▶  three "… (AI)" players sit, import decklists
                           one more (hello with ctlKey) ─────────────────────────▶  "Rules engine": never sits, plays seat 0's cards
  ← { url } to the browser; the page shows the url in an overlay (an iframe) ──────▶  the person sits; their deck comes in through
                                                                                    the archive share link (/d/<token>)
  engine2/live runLive (worker)                                                      
     ops ─▶ lib/playtest/tabletop-adapter.js ─▶ ordinary intents + playtest.say ───▶  everyone sees cards move, a caption, a log
                                              ─▶ playtest.show ──────────────────▶  whose turn, which step, poison / counters
     prompts, legal actions ─▶ playtest.engine (controller → the person only) ─────▶  the engine strip, cues on playable cards
     ◀─ intents, answers ◀─ playtest.act, and the person's gestures read off the table ◀  the person plays with the table's controls
```

The tabletop knows no rules. The AI players are ordinary seated players that send the same intents a person's browser
sends, plus a few playtest messages (announce, ask, a free spot, read a public pile, arrange their own hidden cards).
The tabletop side is documented in `docs/playtest-bots.md` there.

## Files

| File | What it is |
|------|------------|
| `lib/playtest/routes.js` | `GET /api/playtest/status`, `POST /api/playtest/start` (`deckId`, `opponents` 1–3, `bracket` 1–4 or none); `playtestConfig(env)` |
| `lib/playtest/decks.js` | Load a deck (owner only), the structural checks, the judged opponent pool and choice, decklist text; `listHash` |
| `lib/playtest/deck-check.js` | The deck check: can the engine process every card (static pass + every card exercised once + short sweep), cached in `playtest_deck_checks`; plain reasons per card |
| `lib/playtest/card-pass.js` | The deck check's per-card pass: each distinct card of the deck cast, activated and triggered once on a stocked table, whether or not a game would draw it |
| `engine2/fixtures/judged-decks.json` | The judged house decks (by fixture basename): only these sit as opponents |
| `lib/playtest/session.js` | `Session` (one table, three bots and the controller, one game) and `SessionManager` (a cap, one per account); the not-read list to `lib/sim-unread.js` |
| `lib/playtest/game-log.js` | One game's engine log: the seed and decks, every op with its caption, every question to the person and the answer, the person's plays. To check a report from a game against what the engine did |
| `lib/playtest/table-client.js` | One bot's socket: welcome + patches → its copy of the table, private replies, reconnect, 4410 |
| `lib/playtest/tabletop-adapter.js` | The adapter between `engine2/live` and the table: ops → intents, says and show updates; prompts → engine waits for the person; the person's gestures and answers → intents and events |
| `lib/sim-snapshot.js` | `snapshotDeck(db, deck)` (was in `scripts/sim-snapshot-deck.js`, which now uses it) |
| `js/playtest-ai.js` | The deck menu entry: progress tab, then the table |
| `scripts/playtest-vs-ai-test.js` | Tests (part of `npm test`): the adapter against a fake tabletop, the endpoints, the session cap |

## From the click to game over

1. **Click.** The deck menu's Playtest section shows **Playtest vs AI** (only when `/api/playtest/status` says the
   feature is on). After the setup's **Start**, the table opens inside the Archive's own page: a full-screen overlay (`js/playtest-ai.js`,
   `.pta-table`) with a slim bar (**Back to deck**, the deck and its opponents) over an iframe of the table, and
   "Preparing your table" until the table's page says it is ready (`postMessage` `{ source: 'tabletop-lite', type: 'ready' }`).
   No new tab. **Back to deck** asks first, then removes the iframe: the person has left, so the game ends.
2. **Checks** (`POST /api/playtest/start`, signed-in owner only, 6 a minute):
   - the deck must be the caller's own (404 otherwise; another user's decks are never loaded);
   - Commander format, a commander set and known to the catalogue, a full deck of 100 cards (422 with a plain reason);
   - **no deck check** (Will, 23 Dec: the cards are verified by the card lock, so any deck may play). A start never
     runs `lib/playtest/deck-check.js` and never answers 422 `reason: 'cards'`; neither is a house deck or the
     person's other decks checked to be an opponent. The check is on request only, from the deck menu (**Check for
     Playtest vs AI**, `POST /api/playtest/check`), and its result is advice: "N cards may not play right", and the
     table can still start. What follows describes that check. A card
     is raised when the catalogue does not know it, it has no semantics ("no card data yet"), or the engine
     skips or cannot resolve any of its text ("the engine can't yet do: <the card's own sentence, verbatim>"). Three
     passes: a static one (everything `Game#audit` records for the card, and every effect op nothing in
     `engine2/sim/effects.js` reads); the **per-card pass** (`lib/playtest/card-pass.js`): every distinct card but the
     basic lands, on its own fresh 4-seat table with every side stocked (lands, creatures, a permanent, cards in hand and
     graveyard), is cast (for its cost, else without paying it with X = 3) or played, its activated, loyalty, hand and
     graveyard abilities used once, its other ways to cast tried, a round of turns played, and every trigger that did not
     happen set off once with an event of its kind — so a filter, quantity, condition, choice or cost that only shows
     when the card resolves is found even when no game draws the card (the static pass never runs a handler); and a
     short headless sweep (24 fast games, 12 turns, the deck in a pod of
     approved opponents, or of every house deck the engine reads when fewer than three are approved; the deck's own
     seat's `Game#skip` records, a throw, or a loop the kernel stopped). The sweep is steady: its seed comes from the
     list hash, the sparring decks are taken in name order, and the game count does not depend on the clock (a 120 s
     guard only stops a runaway, with a log line), so one deck version always gets the same verdict. Approximations
     made on purpose (token and copy caps, a halved pile), the kept P/T table, and the engine's own safety caps (mana
     from one source, the permanent count, multipliers, repeat counts) do not block; a cap is logged as a note. A
     trigger loop still blocks. A card whose only record is "the deck check never saw this work" does not block when it
     works in another deck (its pass again in a sparring deck with the card added) or is proven by a play test
     (`engine2/fixtures/card-lock-proven.json`, read through `lib/playtest/proven.js` as the card lock reads it: a test in
     `npm test` that names the card); the result lists it as waived. Every "can't yet do" reason is a whole sentence of the card's oracle text (a double-
     faced card's from its faces): an engine record's fragment gives the sentence that holds it, and a record with no
     matching sentence gives the card's whole text, never an engine label. 422 `{ reason: 'cards', problems:
     [{ card, reasons }] }`; the deck menu lists every card with its reasons. Each blocking record also goes to the
     not-read worklist (`lib/sim-unread.js`, source `playtest`). The result is kept in `playtest_deck_checks` per
     (account, deck) with the deck's list hash (`listHash`: sha1 of its sorted "qty name" lines and commander) and the
     engine revision (`engineRev`: a hash of `engine2/sim`, `engine2/live`, `deck-check.js`, `card-pass.js`, `proven.js` and the proven list), so it
     runs once per deck version and again after an engine change: about 3–4 s for a 100-card deck (the per-card pass
     about 1–1.7 s of it, the sweep about 1.4–2.5 s). The sweep stays: it finds what only happens over whole games
     (combat between many creatures, long turn sequences, loops) that one card on a stocked table does not. The same check runs alone from the deck menu,
     **Check for Playtest vs AI** (`POST /api/playtest/check`); the browser keeps that verdict two minutes per deck
     version and shows it again without asking (the setup dialog never runs a check);
   - limits, per account and in memory (`limits` in `lib/playtest/routes.js`): 6 tables a minute and 20 deck checks a
     minute that really run. The reads (`GET status`, `GET pool`), refusals and a stored verdict cost nothing. Over a
     limit: 429 `{ reason: 'rate' }` with `Retry-After`, shown as "Too many tries for now … Nothing is wrong with your
     deck", never as a deck problem. (The old shared per-IP limiter on the whole router is gone.);
   - the deck's share link: made if the deck has none; 409 if the owner switched it off ("turn the link on in Share");
   - a free table: at most `PLAYTEST_MAX_SESSIONS` (default 4) at once, one per account (a new one replaces the old).
3. **Opponents.** Before the table is made, the deck menu asks how many AI opponents (1, 2 or 3; default 3) and of
   which bracket (Any, or 1–4; default Any), remembered in that browser. They are drawn at random from one pool: the
   same user's other Commander decks that are **judged** — a `playtest_deck_checks` row with `judged_at` set and
   `list_hash` equal to the deck's current list hash, so editing a deck un-judges it — (up to
   12) and the **judged** house pool: a house deck sits at a table only with an entry with a `judged` date in
   `engine2/fixtures/judged-decks.json` (`{ "version": 1, "decks": { "<fixture basename>": { "swept", "judged",
   "round" } } }`, kept outside `engine2/fixtures/decks/`, which is read as decks) that the static pass reads (no games are played to
   seat one: until 23 Dec each also needed the whole deck check, 91 decks at minutes each on the server's own thread
   after every engine change, which froze a starting server for hours). The pool is read in the background as the
   server starts. The committed sim fixtures stand in only
   when the DB gives no house deck at all. Never is a
   seat filled with an un-judged deck: with fewer approved decks than asked for, the table has fewer AI players and the
   reply says so (`note`); with none, the start is refused ("No opponent decks have been checked and approved …",
   503 `reason: 'pool'`). The setup dialog shows how many approved opponents there are (`GET /api/playtest/pool`). The
   house pool (the public lists in
   `engine2/fixtures/decks`: EDHREC-average lists and printed precons, the sim judge's pools minus anyone's own decks,
   88 lists of which 86 play; snapshotted from the catalogue, the committed sim fixtures when the catalogue has none).
   The person's own decks are not preferred: they used to be taken first, so the same two decks sat at every table.
   A deck's bracket is read from Game Changers (`bracketOf`: none 2, one to three 3, four or more 4; the house lists
   weakened on purpose, `weak-*.json`, with none are 1 and come to the table only at bracket 1 or 2), from the same
   cached Scryfall list as `/api/scryfall/game-changers`. Mass land denial, extra turns and early combos are not read,
   so it is a floor. With a bracket, decks of it come first, then the nearest brackets when there are too few; if the
   Game Changer list cannot be fetched, the opponents are of any bracket. Picked by `engine2/live/opponents.js` with a
   random seed. No deck list is committed or sent anywhere but the table.
4. **The table.** The archive asks the tabletop for its **lite table** (`lite: true` in the room request; see the
   tabletop's `docs/playtest-bots.md`, "The lite table"): the Archive's look, far fewer controls, an Arena-like stack
   and combat, and no lobby (the page joins and sits at once under the archive's name for the person, so the name,
   colour and backup-email form described below is skipped). Two to four seats (the person and one seat per
   opponent): four players sit two facing two, three sit one to a side, two face each other. The reply's `seats` (where each seat is)
   goes to the adapter as `frames`, so cards are placed right on either table shape. The bots join, sit and load
   their decks (decklist text), and the overlay is sent to the table's URL. **Printings:** the person's deck, and an
   opponent that is one of their own decks, is dealt in the printings the deck holds. The share link's decklist is
   asked for with `?ids=1`, which ends each line with `^sf:<Scryfall card id>^` (`lib/deck-decklist-text.js`), and
   `decklistText` writes the same for an own-deck opponent from `loadDeck`'s `printings`; the tabletop looks those
   cards up by id. A house deck has no printings and gets the tabletop's pick. The person's seat is 0 (nearest the
   screen). `new Session({ lite: false })` still makes the full table (a long one, with the lobby form). Their deck comes in through the
   share link, imported by the tabletop page itself. The table's URL opens the tabletop's own lobby in its playtest
   form first (`&playtest=1`): the person's name (prefilled with their archive display name, else username), their
   colour (the tabletop's colour picker), and, when the tabletop has emailed backups on, the same optional backup email
   as making a table; then **Sit down**. The form lives in the tabletop because the tabletop owns these fields (its
   colours, its 24-character name rule, its backup email and where that address is kept); the archive sends only the
   name to prefill. No AI player wears the person's colour (the tabletop moves it), and AI captions that mention the
   person use the name they chose ("Krenko attacks: Goblin 1/1 → Ana"), coloured as their seat.
5. **The game.** Once the person sits with their deck on the table, the engine starts. Their controller shuffles their
   library and deals their opening hand where they see it; the mulligan is asked in the strip. **Who goes first is
   rolled for** (`Session.rollForFirst`): a d20 for every player lies in the middle of the table, the person throws
   them all (the strip's **Roll**, Space, or by hand; real physics on their page, and the table itself decides each
   number as the die comes to rest, `fairDice`), highest goes first, those tied for highest roll again, and a person
   who does not throw within 90 seconds gets the table's own roll. The winner becomes the engine's seat 0 (so the
   person may go first) and the AI players keep their chairs. Without the roll (the full table, a tabletop that
   does not say where its seats are, or `roll: false`) the person's engine seat is never first. Every action, the person's own included, happens on the table through the
   tabletop's own moves (a card played, drawn, moved to a pile, a pile shuffled, a card tapped or flipped, a dial
   turned), followed by one caption line with a ring round the cards it is about.
6. **Game over.** When one player is left (or it is called after 40 rounds) the result is said. If the person is out
   first, the AI players play on to the end. The table stays up for 10 minutes for a look, then the bots leave. If the
   person leaves, the tabletop closes the bots' sockets with 4410 after 15 minutes and the session ends at once.

## The not-read list

At the end of a game, however it ends (game over, an error, the person leaving), the session hands the driver's
not-read list to `recordUnread(rows)` in `lib/playtest/session.js`, once. A row is `{ oracle_id, name, text, reason,
count }` (plus `kind` and `seats`): what the engine skipped for any seat, what the person did by hand, and choices it
could not represent. It logs a count and stores the rows through `lib/sim-unread.js` (`upsertUnread`, table
`sim_unread_effects`) with source `playtest` and the engine's git short sha, merged by card and reason. No user or
deck goes in. `node scripts/sim-unread-report.js` lists them for the sim work queue.

## Pacing

Each op waits `2000 ms × factor × the table's speed` after it is shown (speed: Slower 1.75, Normal 1, Faster 0.45, from
the panel). Weightless ops (bookkeeping lines) do not wait.

| op | factor | why |
|----|--------|-----|
| cast | 1.5 | the thing to read and maybe answer: longest of the ordinary ones |
| attack | 1.6 | who attacks whom needs a look across the table |
| eliminated, game_over | 2.0 | the end of something |
| game_start | 1.2, turn 1.1 | a breath between turns |
| control | 1.0, blocks 1.0 | a card changes sides; combat outcome |
| move | 0.8, token 0.8 | a card arrives or leaves |
| transform 0.7, attach 0.6 | | |
| say, life, poison | 0.5 | a line or a dial turn |
| draw 0.45, counters 0.45 | | |
| tap 0.4, hidden 0.35, cmd_damage 0.35 | | small and frequent: untaps and mana taps are one batched `card.tap` each |
| trigger 0.7, ability 0.8, combat_damage 0.8, shuffle 0.6, status 0.5 | | |
| step 0.05, resolve 0.15 | | the turn and step text changes; nothing moves |
| pt, damage, drawn, hand, refused | 0 | bookkeeping, or private to the person |

The person's own ops wait a third as long (×0.35): they did it, they need no time to take it in.

**Runs of one trigger** (Shared Animosity once per attacking goblin, the same creature's trigger for each token): every
trigger is still its own op, going on and coming off the stack in order, but a repeat of the one just shown (in the same
step: going on the stack, resolving, or the engine's "X triggers" line) waits `REPEAT_PACE` (0.12) of its pause and is
not said. When the run ends one line says how many ("You: Shared Animosity trigger ×9 on the stack"), with every card
it is about ringed.

The panel's **Pause** holds the AI players after their current action; **Step** lets one more visible action through.
A question waits for the person whatever the pace.

## Ops on the table

Every move goes through the tabletop's own intents, so it plays the tabletop's own animation; nothing teleports. AI
seats act through their bot; the person's seat and table-wide things through the controller.

| op | what the table shows |
|----|----------------------|
| `game_start` | each seat's library shuffled and its opening hand drawn; commanders bound to the engine's keys |
| `turn`, `step` | the table's turn marker moves to that player; the panel's Game section says whose turn and which step |
| `draw` / `hidden` | `pile.draw` / `hand.toPile`. For the person, the private `drawn` op names the cards: their controller arranges the top of their library so exactly those cards are drawn |
| `hand` (private) | the person's physical hand is made to match the engine's (cards it lacks drawn by name, extra ones put back) |
| `shuffle` | `pile.shuffle` of that library |
| `cast`, `move` from a hand or library | `playtest.arrange` (the physical card becomes the one the engine means), then `hand.play` / `pile.take` to a free spot (`playtest.spot`: land, creature, other, or the stack strip) |
| `move` to graveyard / exile / hand / command | `card.toZone` / `card.toHand`; out of a graveyard or exile, `playtest.read` then `pile.take`. Off the battlefield, the card is marked first where it lies (a flash): a creature or planeswalker to a graveyard **dies** (red burst; other permanents go quietly, a Treasure cracked is no event), anything to exile is **exiled** (a pale lift), to a hand or library **returned**; then `LEAVE_LEAD` (0.28 × the pace) before it moves, so the mark is seen on the card |
| `token` | `card.spawn` with the token's picture from the tabletop's card search |
| `tap` | one `card.tap` for all the cards of the op |
| `counters` | `counter.add` by the difference |
| `status` | goaded, exerted, "doesn't untap", no abilities, Ring-bearer, "damage prevented" (a fog this turn): a labelled counter each on the card (never read back as a counter) |
| `attach` | the aura or equipment tucked under its host; a curse (an Aura that enchants a player) beside that player's life dial |
| `transform` | `card.transform`; a face-down permanent turned face up (`faceUp`) is flipped where it lies (`card.flip`) |
| face down | a card cast face down (morph, megamorph, disguise) or manifested is played face down (`hand.play` with `faceUp: false`, or flipped after `pile.take`); a foretold card is laid face down beside its owner's other cards instead of going into the exile pile (where its face would show), and flipped up when it is cast. The tabletop sends a face-down card's face to nobody but the person seated at its owner's seat (the rules let a player look at their own face-down cards): their card has the gold "only you see this" edge and holding Alt over it shows its face. The AI sockets, the rules engine and anyone else get a card back. Ops name it "face-down creature" / "foretold card"; the card's real name rides only in the ref's `real` field, for the adapter to find the physical card, and is never said or shown. The person is told privately what theirs are (a line in the strip: "Your face-down creature is Hooded Hydra (morph)") |
| `control` | the card moved to its new controller's side |
| `life`, `cmd_damage` | the life / commander-damage dial turned; a life change is also a number rising off the dial (red down, green up) |
| `poison`, `player_counters`, `designations` | the panel's Game section, per seat (the tabletop has no poison dial): poison, player counters, the monarch, the initiative, the Ring's level ("the Ring (2 of 4)"), the city's blessing; day or night for the table ("It is night") |
| `trigger`, `ability`, `resolve` | a line, with its source and targets ringed; `cast`, `trigger`, `ability`, `resolve` and moves off the stack also keep `playtest.show {stack}` (top first: spell or ability, controller, its text, targets; an ability's text is its own rules text, the op's `ability`, which the driver takes from the card's record, else what the log line says of it), which the table draws as a stack panel and arrows from the top item to its targets |
| `attack`, `blocks`, `combat_damage` | no move: the attackers, blockers, defending planeswalker or life dial are ringed and the line says who goes at whom. The combat is also the table's `playtest.show {combat}` (kept by engine key in `trackShow`, so a card that reaches the table later still shows; a creature leaving the battlefield drops out): an arrow from each attacker to what it attacks and a link from each blocker, and the combat panel with every card in the fight as its picture, for every seat to read. It is cleared when combat's steps end (and at a new turn). `combat_damage` marks each creature or planeswalker hit with its number |
| `eliminated`, `game_over`, `say` | a line only. Engine lines another op already shows are dropped |
| `pt`, `damage` | nothing on the table (the line, when it has weight) |

Engine keys map to table ids for every seat: by the card's own id when the engine knows it, else by the key the adapter
bound when it placed the card, else by name on that seat's side.

## What the person does, and what they are asked

Everything is in the **engine strip** (bottom right, over the wood, never a dialog) and on the table itself.

| to | the person |
|----|------------|
| play a land | drags it (or double-clicks it) out of the hand onto the table: `play_land`. A card dragged out of the hand becomes the engine's legal play for it, with that action's id. With one legal play it just happens (a modal card whose only legal play is its land face is played as the land, a spell castable only another way is cast that way). With more than one (a modal double-faced card's spell or its land side, a pathway's two lands, a spell or its evoke or free alternative), the card stays where it was put and the strip asks which, one chip per way with the face's picture and cost, plus **Put it back** (`state.how`; the act `unplay`). The engine's legal-actions list is the only source of the ways |
| cast a spell | drags it out of the hand, the commander out of the command zone (a modal double-faced commander: either face, the tax on both), or a flashback card out of the graveyard: `cast`. Payment is chosen by the engine and the lands it taps are shown tapping; mana already floating goes first. The ways to play a card include **Cast X face down (morph / megamorph / disguise)** for {3}, **Foretell X (exile it face down)** for {2} on their own turn, **Cast X (prowl)**, **Cast X (emerge: sacrifice a creature)** (then which creature, in the strip; the cost
is less its mana value), **Cast X (warp)** (exiled at the next end step, then castable from exile on a later turn from
its menu) when its condition holds, a Trap's **Cast X (three or more creatures are attacking)**, and, when it can be paid, a
cost paid instead of the mana cost: **Cast Flare of Denial (sacrifice a nontoken blue creature instead of its mana
cost)**, **Cast Force of Will (pay 1 life and exile a blue card from your hand instead of its mana cost)** (which card,
in the strip); a foretold card is cast on a later turn from the table (it lies there face down) as **Cast X (foretold)**. A card put down face down means its face-down way |
| turn a card face up | clicks their face-down creature: **Turn X face up (morph)** in its menu, any time they have priority (a special action: no stack) |
| use the graveyard | unearth, encore, eternalize and embalm are actions at sorcery speed in the strip (**Eternalize X**) |
| tap for mana | double-clicks a land of theirs on the table: `tap_mana` (the mana floats; the strip shows it) |
| activate | clicks a permanent: a menu of its abilities in the strip (crew among them); ninjutsu is asked in the strip when an attacker is unblocked |
| target, choose | clicks a ringed card on the table, or a name chip in the strip (players, cards off the table). "Any target" offers every living player, the person too (as **You**), and every creature, planeswalker and battle the wording and hexproof, shroud and protection allow; "target player or planeswalker" offers no creatures, "target creature or player" no planeswalkers, "target creature an opponent controls" only theirs. "Target player draws / mills / loses life / gains life / discards / sacrifices" asks which player (the person included) |
| attack | **Attack** in the strip, a defender chip or a planeswalker on the table, then their creatures (on the table, or their chips in the strip) |
| block | clicks an attacker (on the table, or its chip), then one of their creatures on the table or its chip in the strip. A creature that may not block that attacker is a marked chip whose hover text says why, and picking it says why ("Grizzly Bears can't block Serra Angel (it has flying)") without taking it. A menace attacker with one blocker holds **Block** back with a line saying two are needed. **No blocks** in one click |
| pass | Space, or **Pass**; **Pass until end of turn** in the strip or the panel |
| be asked for priority, or not | **Ask me for priority** in the panel (on by default: priority wherever they could act). Off (**Auto-pass**, also in the strip at a priority question), the engine passes for them except at their stops (driver `respond: 'stops'`); they switch it on again when they may want to do something. A spell or ability they start while nothing is asked goes to the engine and is taken at its next window |
| respond | just acts: casting an instant or activating while an AI spell or ability is on the stack is the response |
| stop at a step | the panel's **Stops** popover: per step, on their own turn and on the others', all off by default, changeable at any time |
| fix something by hand | when the engine cannot play a card it asks "engine or by hand"; by hand, they move the cards and turn the dials, then **Done** |

Other questions the person is asked, each with the AI's own answer as the default: the order of their triggers that
trigger together (when they differ; identical ones are one choice, "Shared Animosity … (×9)", and go on together), which legendary permanent to keep under the legend rule, whether their commander
goes to the command zone instead of the graveyard, exile, hand or library, mulligans (London; the first in a
multiplayer game is free) and which cards go to the bottom, the cleanup discard, "you may" (default: the AI's choice),
the colour or creature type a permanent names as it enters (a list in the strip; for a type, the types in their deck
first), which player their curse enchants (each opponent or themselves), their Ring-bearer when the Ring tempts them,
whether to cast a card with madness as they discard it, which card to manifest, which face-down creature to turn up,
whether to exert each attacker that may be exerted (**Exert** / **Don't exert**, with what exerting does), which
creature "goad target creature" goads, and on venturing, which dungeon to enter and which room at each fork.
The AI seats at a live table also emerge (when the reduced cost brings a spell down now and the creature sacrificed is
worth less), warp (a creature with an enters or attack ability, or haste, a turn early; cast again from exile later),
exert as they attack (when the attack can be lethal or nobody can punish the open board) and pick their dungeon and
rooms by value (the shortest dungeon for a deck that cares about completing one). Each is said on the table ("emerge:
sacrifice …", "… is exerted as it attacks", "ventures into …"), and each is an ablation key (`expert-emerge`,
`expert-warp`, `expert-exert`, `expert-venture`). An AI's "when you do" exert bonus applies only when it exerted.
"Sacrifice a creature or discard a card" (Bone Shards) is a choice of one: the person picks, the AI pays the cheaper.
A spell whose effect needs a target is neither offered nor cast by an AI with none there (Pitfall Trap with no
attacker). Extraplanar Lens asks which land to imprint; lands of that name then make one more of the type they made,
for every player. "One mana of any type that land produced" and Mana Reflection's doubling are of the one type the land
made on that tap ({W}{W} or {U}{U} from a {W}/{U} land, never {W}{U}).
A land Aura (Utopia Sprawl, Wild Growth, Fertile Ground…) asks which of their lands it enchants (only lands of the
kind it names: "Enchant Forest" offers Forests) and, for Utopia Sprawl, the colour once as it enters; the colour then
shows on the card as a "Chosen: green" label. It stays attached, never taps, and goes to the graveyard when the land
leaves. Each time that land is tapped for mana (by a payment or by a double-click) the extra mana goes straight into
the pool. The same holds for every "whenever … is tapped for mana, add …" rule on any seat (Mirari's Wake, Zendikar
Resurgent, Crypt Ghast, Nissa, Heartbeat of Spring / Mana Flare / Dictate of Karametra for every player, Gauntlet of
Power and Caged Sun for the chosen colour, Market Festival's two of any colours) and for Mana Reflection / Nyxbloom
Ancient (twice / three times); an opponent's Vorinclex keeps the land from untapping. "You have N mana available"
counts all of it.
A fog is an instant like any other: offered in the priority strip once attackers are declared, and the creatures it
shields carry a "Damage prevented" label for the turn. When the person's own triggers loop with no end (Sanguine Bond
and Exquisite Blood), they are asked: **Repeat to the end** (each opponent loses until they are out) or **One at a
time**. When an AI's combo or loop goes infinite, the table says so plainly before the game ends ("Krenko: infinite
loop — … The loop is repeated until every opponent is out of the game.").
Prompt texts say what a target is for in words ("choose a target to destroy"), never an engine op name.

A play the rules refuse is put back where it came from and the reason shows above the strip ("Serra Angel needs
{3}{W}{W}; you have 2 mana available"). Cards in hand that can be played now have a short green bar along the top of the part of
the card that shows (an outline round each whole card stacked up where the hand overlaps); permanents with an ability
usable now have a thin outline. AI sockets never see the person's hand, library or engine messages.

## Environment

**MTG Archive**

| var | meaning |
|-----|---------|
| `TABLETOP_URL` | the tabletop's base URL the archive server calls (e.g. `http://localhost:3100`) |
| `PLAYTEST_SECRET` | shared with the tabletop; at least 16 characters |
| `APP_URL` | the archive's public URL (the share link the tabletop fetches is built from it) |
| `PLAYTEST_MAX_SESSIONS` | tables at once (default 4) |
| `PLAYTEST_DEBUG_OPS` | log every op and board report (development) |
| `PLAYTEST_LOG_DIR` | where each game's engine log goes (default `logs/playtest` in the checkout, gitignored; `off` for none). One file per game, the newest 200 kept |

Without `TABLETOP_URL` or a 16+ character `PLAYTEST_SECRET`, every `/api/playtest` route answers 404 (status says
`enabled: false`) and the menu entry stays hidden.

**Tabletop:** `PLAYTEST_SECRET` (the same value), `PUBLIC_URL` (the page the person is sent to),
`ARCHIVE_HOSTS` (hosts the tabletop may fetch deck links from, and the only origins allowed to show the tabletop in
a frame: include the archive's host, or the table will not appear inside the Archive's page). See its
`docs/playtest-bots.md`.

## Running it locally

```sh
# the tabletop (its own checkout, feat/playtest-pod or later)
PORT=3100 SERVER_PORT=3100 CLIENT_PORT=5180 PLAYTEST_SECRET=<16+ chars> PUBLIC_URL=http://localhost:5180 \
  ARCHIVE_HOSTS=localhost:3001 NODE_EXTRA_CA_CERTS="$(mkcert -CAROOT)/rootCA.pem" npm run dev
# the archive
PORT=3001 APP_URL=https://localhost:3001 TABLETOP_URL=http://localhost:3100 PLAYTEST_SECRET=<same> node server.js
```

`NODE_EXTRA_CA_CERTS` lets the tabletop fetch the deck link from the archive's mkcert HTTPS. Open a Commander deck,
open its menu, **Playtest vs AI**.

## Switching it off, removing it

- **Off (archive):** unset `TABLETOP_URL` or `PLAYTEST_SECRET`; the menu entry disappears on the next page load.
  Running sessions end when the server restarts.
- **Off (tabletop):** unset `PLAYTEST_SECRET` there; making a table fails and the archive answers 502.
- **Remove (archive):** delete `lib/playtest/`, `js/playtest-ai.js`, `scripts/playtest-vs-ai-test.js` and this doc; the
  block "Playtest vs AI" in `server.js`; the `#deckPlaytestAiBtn` button in `index.html`; `js/playtest-ai.js` in
  `scripts/build-bundle.js`; the test in `package.json`'s `test`; the row in `docs/README.md`. `engine2/live` and
  `lib/sim-snapshot.js` stay (the driver and the snapshot script use them).
- **Remove (tabletop):** `docs/playtest-bots.md` ends with how to remove the playtest module there.

## Card lock, parts and "verified" (2026-12-09)

A deck check that passes says every part of every card did something in a test. It does not say the card did the right
thing, and it only holds for the engine it ran on: a later change to shared engine code can turn a clean card unclean
without anyone seeing it. Two scripts make both visible.

**The card lock** (`scripts/playtest-card-lock.js`, `npm run playtest:lock`). For every house deck it runs the deck
check's static pass, card pass and effect coverage card by card (no sweep games, so the result does not depend on what a
game draws) and compares with the committed baseline `engine2/fixtures/card-lock.json`: per deck, the list hash and the
cards that have a problem. A card that was clean and has a problem now is a regression and the script exits 1. A card
that became clean is an improvement; `--update` rewrites the baseline (refused while there is a regression, unless
`--force`). `--ready` limits it to the house decks reported playable; `--owner <accountId>` adds that account's
decks, compared with a baseline kept outside the repo (`PLAYTEST_OWNER_LOCK`), because the lists are private and the
repo is public. All 88 house decks take about three minutes at six processes. Run it before every push to the branch.

**Parts.** A card's parts are each effect type it uses (at any depth), `trigger:<event>` for each triggered ability,
`activated` for each activated ability, and `keyword:<name>` for each keyword. A part is verified when a
table-driven kernel test asserts its outcome across its variations on real cards and it is listed in
`engine2/sim/parts-verified.json`. The lock gives every card one of three states:

- **problem**: the deck check raises something on it, or a part of it never ran;
- **ran**: clean, but it uses a part nobody has verified, or the reading check flags it;
- **verified**: clean, every part verified, and not flagged by the reading check.

`--catalog` skips the card pass and counts, over every Commander-legal card, how many have every part verified, and
which single missing part would complete the most cards.

**The reading check** (`scripts/playtest-reading-check.js`, `npm run playtest:reading`). The card data was written by
a model from each card's Oracle text and validated for shape, identity, keywords and vocabulary; nothing compared its
details with the text. This script does, deterministically, effect by effect where an effect carries its own words:
the number of modes and how many to choose, the number of targets and "up to", a target the data lost, who an effect
is done to, whose permanents a filter means, amounts, +N/+N, durations, and any sentence of the card that nothing in
the data quotes. Cards with a contradiction are written to `engine2/fixtures/reading-flags.json` (`--write`) and can
never be "verified" until their data is corrected. It also counts wording the data has no field for ("you may",
"choose up to one", free-text filter qualifiers such as "nonland"): the engine can only get those from the words, so
they are the work list for the part readers (`engine2/sim/read/`), not a fault of the card.

Limits, stated plainly: the reading check compares only what it can compare exactly. About a quarter of effects carry
no words of their own and are covered only by the sentence check; it does not judge whether the right effect type or
trigger event was chosen. A card it does not list is not proven faithful. A hand-audited sample is still needed to
measure what it misses.

Tests: `scripts/playtest-lock-test.js` (no database).

## Tests

`node scripts/playtest-vs-ai-test.js` (in `npm test`):

- the adapter against a fake tabletop (an in-process room behind a fake WebSocket, with the controller): op → intents
  → say and show; batched taps; life dials; turn hand-off; shuffles; counters and status labels; no echo of the
  adapter's own moves; the person's draws arranged and drawn by the controller; their gestures (land, cast, commander,
  tap for mana, an ability picked on the table) to intents; refusals put back with the reason; every wait kind
  (turn, priority, choose, yes/no, pay, X, modes, mulligan, attackers, blocks, manual / fix) and its answer; stops and
  "pass until end of turn"; pacing, pause and step; reconnect with the resume token; 4410 ends it;
- the endpoints: signed out, someone else's deck, not Commander, no commander, link off, the cap, the tabletop failing
  (502, the server stays up), the feature off; a deck the check would refuse still starts (no check is run); the
  deck menu's check; fewer approved opponents (fewer AI seats, said) and none (refused); the pool count;

`node scripts/playtest-deck-check-test.js` (in `npm test`): the list hash; a card with no semantics and an unknown card
are named ("no card data yet"); an effect the engine cannot do is quoted from the card, with no op names, and reaches
the worklist; a clean deck passes; the cache is used on a second start and dropped by a list change or a new engine
revision; over 60 seeds an un-judged house deck is never picked and a judged one is; an own deck edited after judging,
or judged but not playable, is not picked; one judged for its current list is.
- the session manager: one per account, a cap;
- the not-read list: logged, handed on once however the game ends, and stored with source `playtest`;
- two ways to play one card (the strip's choice, a pick, put back); a block's reasons and menace passed to the strip;
- face down: a morph found in an AI's hand and played face down, its face received by no other socket, never said,
  turned face up by a flip; a foretold card laid face down and flipped up when cast; a curse beside its player's life
  dial; the initiative, the Ring's level and day / night in the show; Ring-bearer and "damage prevented" labels.

`scripts/live-play-test.js` covers the driver: whole random games against the stream, the AIs never reading the
person's hidden cards, the rules cases (refusals, targets, ward, auras, combat order, planeswalkers, crew, blocks and
their reasons, menace, the by-hand hatch, elimination), modal double-faced cards, pathways, evoke and free casts, a
modal commander's back face with tax, four-seat "any target" and "target player" wordings, status ops (exerted,
doesn't untap, goaded) set and cleared on time, the commander-zone choice, the legend rule, trigger order, London
mulligans, the cleanup discard, summoning sickness and haste, the mana pool emptying between steps, priority with
their own spell on the stack, land abilities not opening priority windows by themselves, stops and settings through
the worker, and that batch simulation is byte-identical. The newer rules for the person: casting face down and turning
face up (and that no public op or line names a face-down or foretold card), foretell and casting the foretold card,
a colour and a creature type chosen as a permanent enters, a curse's player, the Ring-bearer (with its status and the
seat's Ring level), madness, eternalize, a fog cast in the priority strip and its status, the person's own loop asked
about, an AI's loop said plainly; emerge (the sacrifice asked, the cost reduced), warp (exiled at the end step, cast
from exile on a later turn), exert as it attacks (asked; the bonus and the skipped untap only when exerted), the goad
target chosen, a Trap's conditional cost offered only when its condition holds, and venture (the dungeon and the room
at a fork chosen), and substitute costs (a Flare not offered without a nontoken creature of its colour, offered and
paid with one; Force of Will's card picked, exiled, and its life paid; an unread substitute never offered). `playtest-vs-ai-test.js` also checks that an AI's caption about the person uses their chosen name.

The tabletop side has its own tests (`server/src/playtest.test.ts`) and `scripts/playtest-shots.mjs` there.

## Unassisted browser games (2026-12-06)

A scripted player drove 28 whole games through the real UI only (deck menu, drags from the hand, clicks on the table,
the strip, Space), at Faster pace, four at a time, to their natural end: 8 person decks (Krenko, Talrand, Omnath,
Sythis, Isshin, Lathril, Pantlaza, Winter) against fixture AIs. It plays sensibly, not well: a land a turn, the biggest
spell it can cast, the commander, the engine's suggested attacks and blocks, "you may" yes, otherwise pass.

- Results: 3 wins, 25 losses; 6 to 19 rounds, 9 to 37 minutes. No stalls, no crashes, no page errors.
- Fixed from them: fetch lands opened a priority window at every step (148 in one game); "play a land" was offered
  with no land in hand; target prompts showed engine op names ("(grant_keyword)"); the winner was announced twice;
  the log came unstuck on a resize; the strip covered the hand in narrow windows; attackers and blockers on a crowded
  board (a pile of tokens) could not be clicked reliably (now also chips in the strip); tap-for-mana by name picked a
  tapped land.
- Refusals seen (30, all in early games) were the player grabbing the wrong card in a crowded hand (the refusal was
  right each time); none after it aimed with the hand's own hit test.
- Not-read rows stored: about 60 distinct card effects, all engine coverage (replacement effects, clones, set P/T,
  morph and megamorph, bestow, "choose a color", some filters and conditions), on AI and person cards alike.

### After the engine's newer rules (games 31–49)

19 more games, the same way, with pool decks chosen for the new mechanics as the person's deck or the AIs' (Kaust
disguise, Ranar foretell, Temmet eternalize, Anje madness, Sauron Ring, Marchesa monarch, Sefris venture, Nelly goad,
Edgar, Tovolar day/night), and five with a stacked test deck of public cards (curses, Holy Day, Take the Bait, Timeless
Dragon) to reach curses and fogs on purpose. The player now also takes a card's face-down or foretell way every other
time it is offered, casts from exile through the card's menu, turns face-down creatures face up, uses the graveyard
actions, and keeps a fog for an opponent's combat.

- Results: 2 wins, 17 losses; 6 to 12 rounds, 8 to 20 minutes. No stalls, crashes, refusals or page errors.
- Seen working for the person: casting face down (disguise, megamorph) with the private "your face-down spell is …"
  line, a face-down card turned face up from its menu, foretell (laid face down, the private "Foretold …" line), the
  colour (Thriving Moor) and creature type (Maskwood Nexus, Cavern of Souls) questions, the Ring-bearer, madness, the
  curse's player (the two curses lie by that player's life counter), Holy Day cast from the priority strip in an AI's
  combat. AIs' face-down cards showed as card backs with no name to the person; monarch, the Ring's level and day/night
  showed in the panel.
- Fixed from them: an ability that turns a face-down attacking creature face up (Kaust) was offered with no such
  creature; a curse lay under the commander-damage dials beside the life counter; a "you may" question ended in ".?".
- Not reached in a browser (covered by `live-play-test`): eternalize/embalm (no such card reached a graveyard), a loop
  prompt, an engine-driven exert. Once, the suggested blocks against one attacker were not set by the player (the
  attacker had been turned face up that combat; the adapter maps such a card correctly, tested, and it did not recur).
- The curse's player is asked as the curse enters, not as it is cast (how the engine models auras that enchant a player).

## Known gaps

- **Ward** is resolved as it triggers (the trigger is shown going on the stack and resolving), with no priority window
  in between. Ward costs other than mana or life are not read (they go on the not-read list).
- **Combat choreography and damage flashes** are not drawn: combat is arrows, rings and lines (cards do not move to
  attack); P/T changes and damage marked are lines only.
- **Long games are not tidy:** a big AI board overflows its mat's rows.
- **Single server process:** sessions live in the archive process. A restart ends them, and the cap is per process. An
  abandoned table holds its slot until the tabletop's 15-minute rule closes it.
- **"Free if …" conditions the engine does not read are not offered**, to the person or the AI seats.
- **AI exert** goes through `Game._exertGate` (the batch sim too): the pilot's `exertWanted` decides (ablation key
  `exert`), the "when you do" trigger happens only in a combat the creature was exerted in, and the person's
  "Exert / Don't exert" answer goes through the same gate (HumanGame). Before it, an AI's Combat Celebrant took an extra
  combat every combat up to the sim's cap of six, because nothing was exerted and every extra combat untapped every
  creature; an extra combat now untaps only what its card says. This changes batch results for decks with exert cards.
- **The person's choices the engine cannot offer** (some costs it does not model) are refused with "cast it by hand"
  and go on the not-read list; the by-hand hatch is the way through.
