# 31 — Playtest Table (the Archive's own table for the rules engine)

**Status:** v1. Played end to end in a browser on the dev server and on the real server with a local database;
soaked over real deck snapshots (see Testing). On unless `PLAYTABLE=off`.

From a deck's menu, **Playtest Table (preview)** opens `playtable.html` in a new tab: the open deck against one to
three AI players, at a table drawn by the Archive itself. It is the same game as
[Playtest vs AI](./30-playtest-vs-ai.md), the same engine and the same questions, without the tabletop app
(TableTopSim): no physics, no second service, no sockets. Every card is a page element that is moved to its place.

## What the person sees

The look is the tabletop's: a felt table with a wooden rim in a dark room. The bar and the side panels are the
Archive's own.

- **Mats.** Each player has a cloth playmat in their seat's colour, their commander's art faint under it. The
  person's is the large one at the bottom; the opponents' are side by side along the top, so all boards are always
  on screen. A mat has three rows: creatures at the front, artifacts / enchantments / planeswalkers in the middle,
  **lands at the back**. Beside the rows are the piles: command zone, library, graveyard, exile. Identical cards
  stack with a ×N badge. Life is a counter chip.
- **The hand** is a straight row of large cards along the near edge, under a name plate; the card under the pointer
  rises into full view.
- **Combat.** No arrows. Attackers leave their mat and stand in the lane between the boards, at the edge of the mat
  of the player they attack, under a label ("Edgar Markov attacks you", "You attack Sythis"). A blocker steps out and
  stands on its attacker. An attack on a planeswalker or battle is tagged on the card.
- **Animation.** Cards are dealt from the library, fly to the stack when cast and to the battlefield when they
  resolve, flip when revealed, lunge when they deal combat damage, fade when they die. A shuffle riffles the library.
  Life changes float off the life chip. Slow / Normal / Fast sets the pace.
- **The turn** is a tracker in the bar: seven arrow-shaped steps with an icon and a colour each; passed steps stay
  lit low, the current one is bright and named.
- **The stack** is a pile of cards in the side panel: the newest in front and whole, older ones behind it, each
  tagged with its controller (a trigger or ability is its source card, tagged); under the pile, what the front one
  does and what it targets.
- **The game log** starts closed, as one line with the latest action; a click opens it. Every line starts with who
  acted, in their colour.
- **Playing.** Cards the person may play are lit; a click plays them (a menu when there is more than one way).
  Targets, modes, costs, X, mulligans, attackers and blockers are asked in the prompt panel and answered on the
  table. Space or Enter takes the main button; Esc backs out. Stops, Auto-pass, End turn and Concede are in the bar.
- **Looking.** Hover any card for a copy with its rules text; **hold Alt** over a card to read it large; click a
  graveyard or exile pile to read it.

## How it works

```
browser (playtable.html, js/playtable.js)
   │  GET  /api/playtable/:id/events?from=N     Server-Sent Events: every engine event, in order
   │  POST /api/playtable/:id/act               { reply, value } | { send: settings | concede }
   ▼
lib/playtable/routes.js   → start, events, act, leave, status
lib/playtable/session.js  → TableSession: the adapter between engine2/live and the event log
   ▼
engine2/live (runLive)    → the game, in a worker thread ([29](./29-playtest-live-driver.md))
```

- **The session keeps a log.** Every operation, question (`ask`), turn context (`next`) and answer goes into one
  ordered list, each with its index. The page reads the list as a stream and can ask for it again from any index, so
  a reload or a dropped connection resumes the same game (`?t=<table id>` in the address).
- **The page keeps the pace.** The server sends events as the engine makes them; the page plays them one at a time,
  each for as long as its animation takes. Events the page has already shown (after a reload) are applied at once.
- **Card details travel once.** Type line, cost, text and picture ride on the first event that names a card, so an
  opponent's hand is never described before it is shown. A face-down card's real name is stripped.
- **Pictures** come from the Archive's catalogue, in the printing the deck holds. Cards the catalogue has no picture
  for (or whose picture will not load) are asked of Scryfall from the browser, all the names in one request, and
  remembered in the browser; a token is looked up as Scryfall's token of that name, colour and size.
- **A game that goes wrong stops cleanly.** An engine error, or an engine that says nothing for two minutes while it
  is not waiting for the person, ends the game with one message on the page and stops its worker at once.
- **Layout is computed.** `layout()` in `js/playtable.js` gives every card a place from the game state (row, pile,
  hand fan, stack, combat lane); CSS transitions do the moving. There is no drag and no collision.
- **Decks and opponents** are loaded exactly as for Playtest vs AI (`lib/playtest/decks.js`): the person's deck must
  be a full Commander deck, opponents are drawn from the judged pool, a bracket may be asked for.

One table per account, `PLAYTABLE_MAX_SESSIONS` tables in all (default 4), six starts a minute per account. A table
nobody reads is closed after a while. Only its owner can read or answer it.

## Files

| File | What |
| --- | --- |
| `playtable.html`, `js/playtable.js`, `styles/playtable.css` | the page (not in the bundle; it loads `styles/main.css` for the Archive's tokens and controls) |
| `lib/playtable/session.js` | `TableSession`, `TableSessions`, `cardInfoMap` |
| `lib/playtable/routes.js` | the `/api/playtable` router |
| `server.js` | mounts the router and serves the page |
| `index.html`, `js/playtest-ai.js` | the deck menu's entry (`#deckPlaytableBtn`, `openPlaytable`) |
| `scripts/playtable-test.js` | session and endpoint tests (no database, no network); in `npm test` |
| `scripts/playtable-dev.js` | a dev server with fixture decks and no sign-in |
| `scripts/playtable-soak.js` | many whole games through the session (see Testing) |

## Testing

- `scripts/playtable-test.js` (in `npm test`): the session and the endpoints, 68 checks, no database or network.
- `scripts/playtable-soak.js --pool <dir of deck snapshots> --games N [--out <dir>]`: whole games through the session
  with the engine's scripted people (random and reasonable) at the table; prints which operations and questions came
  up and how each game ended, and with `--out` keeps every game's event log. Not in `npm test`.
- By hand, with Playwright, before the first release (30 Dec 2026): 24 soak games over real deck snapshots, all
  ended normally; their event logs (430 to 12,703 events each) replayed through the page 25 events at a time with no
  page error and matching life totals; 12 games clicked through the page by a random clicker with no page error, no
  stuck question and (after one fix: "Tap for mana" was offered on permanents that are not mana sources) no refused
  play; and the answer the page sends for each kind of question (30 cases: yes/no, pay, discard or life, X, number,
  modes, mulligan, ninjutsu, choose on the table and from a sheet, attackers, blocks, pass, manual, an unknown kind)
  compared with `engine2/live/protocol.js`.
- After a merge that changes `engine2/sim` or `engine2/live`, run the soak again.

## Running it

```
node scripts/playtable-dev.js            # http://localhost:3111/playtable.html?deck=krenko-goblins&name=Krenko
node scripts/playtable-test.js
PLAYTABLE_DECKS=<dir of deck snapshots> node scripts/playtable-dev.js   # the same, with those decks (a deck's id is its file name)
```

With the real server, open a Commander deck and use the deck menu. `?debug=1` on the page exposes `window.__pt`
(`S`, `feed`, `layout`, `reply`) for staging a board by hand.

## Environment

| Variable | Default | |
| --- | --- | --- |
| `PLAYTABLE` | on | `off` hides the menu entry and answers every route 404 |
| `PLAYTABLE_MAX_SESSIONS` | 4 | tables at once (each is a worker thread) |

## Known gaps

- **One person a table.** The other seats are AI. Two to four people at one table needs seats keyed to accounts and
  a per-seat view of the log (hands are private); the log-and-stream design allows it, nothing is built.
- **No by-hand corrections.** When the engine cannot do something it says so in the log and carries on with its
  default; the tabletop's manual escape hatch has no equivalent here yet.
- **Click, not drag.** Cards are played by clicking.
- **Desktop, landscape.** Not laid out for a phone.
- **Tokens** are Scryfall's token of the same name, colour and size when it has one, else a drawn card.
- **Setup can take a while** the first time: opponents' decks are read from the database before the first card.

## Removing it

Delete the files in the table above that are its own, the block in `server.js` headed "Playtest table" and the
`/playtable.html` route, the button in `index.html`, the two functions in `js/playtest-ai.js`, and the test's line in
`scripts/run-tests.js`; rebuild the bundle.
