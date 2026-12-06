# 30 — Playtest vs AI (a deck against three engine-driven AI players on the tabletop)

**Status:** v1, run end to end in a browser against the local tabletop. Off unless both sides are configured.

**The engine now runs the person's seat too** (driver v2, [29-playtest-live-driver.md](./29-playtest-live-driver.md)):
their spells, abilities, triggers, combat and priority, with a prompt at every choice and a structured op for every
state change, step by step. This tabletop adapter has not been moved over yet. Until it is, it handles the v1 ops and
prompts it knows, and every new prompt (priority, choose, yes/no, X, modes, attackers, mulligan, manual, ninjutsu)
takes its default: the AI pilot's pick, or pass. The new ops (step, trigger, ability, resolve, combat_damage, pt,
damage, player_counters, designations, refused, drawn, hand) are no-ops here. The places to change are marked
`TODO(tabletop)` in `lib/playtest/tabletop-adapter.js`; the shapes are in `engine2/live/protocol.js`.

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
                           ◀─ { code, aiKey, url } ───────────────────────────────
                           three TableClients (WebSocket, hello with aiKey) ─────▶  three "… (AI)" players sit, import decklists
  ← { url } to the browser; the new tab opens the url ─────────────────────────────▶  the person sits; their deck comes in through
                                                                                    the archive share link (/d/<token>)
  engine2/live runLive (worker)                                                      
     ops ─▶ lib/playtest/tabletop-adapter.js ─▶ ordinary intents + playtest.say ───▶  everyone sees cards move, a caption, a log
     prompts ─▶ playtest.ask ──────────────────────────────────────────────────────▶  a strip / question for the person
     ◀─ events ◀─ the adapter reads the table (patches) ◀──────────────────────────  the person plays with the table's own controls
```

The tabletop knows no rules. The AI players are ordinary seated players that send the same intents a person's browser
sends, plus a few playtest messages (announce, ask, a free spot, read a public pile, arrange their own hidden cards).
The tabletop side is documented in `docs/playtest-bots.md` there.

## Files

| File | What it is |
|------|------------|
| `lib/playtest/routes.js` | `GET /api/playtest/status`, `POST /api/playtest/start`; `playtestConfig(env)` |
| `lib/playtest/decks.js` | Load a deck (owner only), coverage checks with plain reasons, opponent choice, decklist text |
| `lib/playtest/session.js` | `Session` (one table, three bots, one game) and `SessionManager` (a cap, one per account) |
| `lib/playtest/table-client.js` | One bot's socket: welcome + patches → its copy of the table, private replies, reconnect, 4410 |
| `lib/playtest/tabletop-adapter.js` | The adapter between `engine2/live` and the table: ops → intents and says, prompts → questions, the table → events |
| `lib/sim-snapshot.js` | `snapshotDeck(db, deck)` (was in `scripts/sim-snapshot-deck.js`, which now uses it) |
| `js/playtest-ai.js` | The deck menu entry: progress tab, then the table |
| `scripts/playtest-vs-ai-test.js` | Tests (part of `npm test`): the adapter against a fake tabletop, the endpoints, the session cap |

## From the click to game over

1. **Click.** The deck menu's Playtest section shows **Playtest vs AI** (only when `/api/playtest/status` says the
   feature is on). The click opens a new tab at once, so no popup blocker stops it, and shows "Preparing your table".
2. **Checks** (`POST /api/playtest/start`, signed-in owner only, 6 a minute):
   - the deck must be the caller's own (404 otherwise; another user's decks are never loaded);
   - Commander format, a commander set, at least 60 cards (422 with a plain reason);
   - the AI players must be able to read it: at least 80% of its non-land cards have semantics and at most 5 cards are
     unknown (422, naming a few of the cards they cannot read yet);
   - the deck's share link: made if the deck has none; 409 if the owner switched it off ("turn the link on in Share");
   - a free table: at most `PLAYTEST_MAX_SESSIONS` (default 4) at once, one per account (a new one replaces the old).
3. **Opponents.** First the same user's other Commander decks the engine can play (at least 97% of non-land cards with
   semantics, nothing unknown, the commander readable; up to 12 are checked), then the house pool (the public
   EDHREC-average lists in `engine2/fixtures/decks`, snapshotted from the catalogue), then the committed sim fixtures.
   Picked by `engine2/live/opponents.js` with a random seed. No deck list is committed or sent anywhere but the table.
4. **The table.** The archive makes a four-seat long table, the three bots join, sit and load their decks (decklist
   text), and the tab is sent to the table's URL. The person's seat is 0 (near left). Their deck comes in through the
   share link, imported by the tabletop page itself.
5. **The game.** Once the person sits with their deck on the table, a welcome line asks them to draw 7 (mulligan from
   their own button row), and the engine starts. The person's engine seat is never first, so an AI player opens. Every
   AI action happens on the table (cards move, tap, get counters; dials turn) followed by one caption line, with a ring
   round the cards it is about. On the person's turn the caption says "Your turn. Untap, draw and play; press Pass turn
   when you are done."
6. **Game over.** When the person is out (or it is called after 40 rounds) the result is said; the table stays up for
   10 minutes for a look, then the bots leave. If the person leaves, the tabletop closes the bots' sockets with 4410
   after 15 minutes and the session ends at once.

## The not-read list

At the end of a game, however it ends (game over, an error, the person leaving), the session hands the driver's
not-read list to `recordUnread(rows)` in `lib/playtest/session.js`, once. A row is `{ oracle_id, name, text, reason,
count }` (plus `kind` and `seats`): what the engine skipped for any seat, what the person did by hand, and choices it
could not represent. For now it logs a count; `TODO(sim-unread)`: store the rows through `lib/sim-unread.js` (upsert)
once that branch is merged, for the sim work queue.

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

The panel's **Pause** holds the AI players after their current action; **Step** lets one more visible action through.
A question waits for the person whatever the pace.

## Ops on the table

| op | what the table shows |
|----|----------------------|
| `game_start` | each AI player draws its opening hand from its own library; commanders bound to the engine's keys |
| `turn` | the table's turn marker moves to that player (`turn.pass` from the AI whose turn it was) |
| `draw` / `hidden` (AI) | `pile.draw` / `hand.toPile`; nothing for the person (they draw themselves; the line says so) |
| `cast`, `move` from an AI hand or library | `playtest.arrange` (the physical card becomes the one the engine means), then `hand.play` / `pile.take` to a free spot (`playtest.spot`: land, creature, other, or the stack strip) |
| `move` to graveyard / exile / hand / command | `card.toZone` / `card.toHand`; out of a graveyard or exile, `playtest.read` then `pile.take` |
| `token` | `card.spawn` with the token's picture from the tabletop's card search |
| `tap` | one `card.tap` for all the cards of the op |
| `counters` | `counter.add` by the difference |
| `attach` | the aura or equipment tucked under its host |
| `transform` | `card.transform` |
| `control` | the card moved to its new controller's side |
| `life`, `cmd_damage` | the life / commander-damage dial turned |
| `attack`, `blocks` | no move: the attackers and blockers are ringed and the line says who goes at whom |
| `poison`, `eliminated`, `game_over`, `say` | a line only (the tabletop has no poison dial). Engine lines another op already shows are dropped |

Engine keys map to table ids for every seat: by the card's own id when the engine knows it, else by the key the adapter
bound when it placed the card, else by name on that seat's side. In the browser runs nothing went unmapped except one
card the engine named by its back face before the name matching learnt faces (fixed).

## What the person does, and what they are asked

**They play their own cards** with the table's controls: drag a land or spell from the hand, tap with E, Shift+U to
untap all, hover the library and press a number to draw. The adapter reads the table: a card out of the hand is a land
play or a cast (from the hand or the command zone), and a `board` report keeps the engine's copy of their side right.
Changes they make to AI players' things (tap, counters, a card moved off the table, a life dial) reach the engine as
`ai_card` / `set_life`; changes the bots made themselves are never echoed back.

**Signals** from the panel: **Pass turn** (or the table's own end-turn), **Attack…** (pick creatures and whom each
attacks; a commander in its command zone is not offered), **Done** (end of a response).

**Chances to respond** (driver mode `respond: 'able'`). At every point a player at a real table would get priority on
something an AI player did:

| priority point | asked |
|----------------|-------|
| an AI spell on the stack | yes |
| an AI activated ability on the stack | yes |
| an AI triggered ability on the stack | yes |
| an AI player's declare-attackers step (before blockers) | yes; the engine chooses whom each attacker goes at only after this step, so the strip names the attackers |
| an AI player's declare-blockers step, end step, upkeep with an empty stack | not yet |
| the person's own spells and abilities | no (it is their own move; the AIs may respond to them) |

It is asked only when the person could plausibly respond, read off the table: an untapped land or mana source with at
least one card in hand, or a permanent with an activated ability they could use now (not a mana ability; a {T}
ability only while untapped; not loyalty or sorcery-speed ones). The person's hand is only a count to the bots, so
free spells in hand cannot be seen. Otherwise nothing is shown: the announcement plays at normal pace.

It appears as a strip on the caption (top left), never a dialog: **Pass** (Space or Enter, instant), **Respond**, and
**Pass this turn**. There is no timer. **Respond** holds the AI players; the strip says "Your response: do it on the
table, then press Done". What the person did is read as a board report before the AI's spell or ability resolves, so a
target or source they removed is gone first. **Pass this turn** passes on everything until the next turn. A trigger or
ability passed on once is passed again for them for the rest of that turn (a landfall chain would otherwise ask dozens
of times).

**Questions that need an answer** sit under the caption, above the panel, in the asker's colour:

| prompt | when | how |
|--------|------|-----|
| blockers | AI creatures attack the person and they have an untapped creature | a row per attacker; or click their creature on the table (with several attackers, Shift-click the attacker too); 120 s, then no blocks |
| sacrifice (choose) | an AI effect makes them sacrifice | the options ringed; click them on the table or in the grid; 90 s |
| discard / pay / discard-or-life (yes/no) | an AI effect asks | Yes / No; they move or tap their own cards; 90 s |

## Environment

**MTG Archive**

| var | meaning |
|-----|---------|
| `TABLETOP_URL` | the tabletop's base URL the archive server calls (e.g. `http://localhost:3100`) |
| `PLAYTEST_SECRET` | shared with the tabletop; at least 16 characters |
| `APP_URL` | the archive's public URL (the share link the tabletop fetches is built from it) |
| `PLAYTEST_MAX_SESSIONS` | tables at once (default 4) |
| `PLAYTEST_DEBUG_OPS` | log every op and board report (development) |

Without `TABLETOP_URL` or a 16+ character `PLAYTEST_SECRET`, every `/api/playtest` route answers 404 (status says
`enabled: false`) and the menu entry stays hidden.

**Tabletop:** `PLAYTEST_SECRET` (the same value), `PUBLIC_URL` (the page the person is sent to),
`ARCHIVE_HOSTS` (hosts the tabletop may fetch deck links from: include the archive's host). See its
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

## Tests

`node scripts/playtest-vs-ai-test.js` (in `npm test`):

- the adapter against a fake tabletop (an in-process room behind a fake WebSocket): op → intents → say; batched taps;
  life dials; turn hand-off; no echo of the bots' own moves; the person's changes to AI cards and life detected;
  pacing, pause and step; respond asked only when the person could respond, waiting with no timer, "Pass this turn",
  repeats passed; blockers mapped back to engine keys; reconnect with the resume token; 4410 ends it;
- the endpoints: signed out, someone else's deck, not Commander, no commander, link off, the cap, the tabletop failing
  (502, the server stays up), the feature off;
- the session manager: one per account, a cap;
- the not-read list: `recordUnread` logs a count, and a failed game hands its list on once.

`scripts/live-play-test.js` covers the driver, including the `'able'` respond mode (spells, abilities, triggers,
attacks, the human responding) and that batch simulation is byte-identical.

## Known gaps

- **The adapter is still v1** (see the status above): the person plays their own cards by hand and the engine's new
  prompts take their defaults.
- **Priority points not asked yet:** an AI player's declare-blockers step, its end step and upkeep with an empty stack.
  Free spells in the person's hand cannot be seen by the bots, so they do not make a respond strip appear.
- **The engine picks whom each attacker goes at after the combat window**, so the before-blockers strip names attackers
  only.
- **Attack taxes on the person's attacks** (Propaganda-likes) are paid by the engine from their untapped lands without
  asking; the table shows the lands tapped and a line says so.
- **Blockers are not filtered for legality** in the picker (a creature without flying or reach can be picked against a
  flyer; the engine then ignores that block).
- **Instants and sorceries the person casts** are read as casts when they leave the hand. A cast in the same moment as
  a draw can be missed and is then picked up as a board change only.
- **The panel log** does not always scroll to its last line at the end of a game.
- **Long games are not tidy:** a big AI board overflows its mat's rows.
- **The person's hidden hand:** the bots see its size only. The engine's view of the person's hand is its own guess.
- **Single server process:** sessions live in the archive process. A restart ends them, and the cap is per process.
