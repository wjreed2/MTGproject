# 31 — Playtest Table (the Archive's own table for the rules engine)

**Status:** proof of concept. Played end to end in a browser, on the dev server (fixture decks) and on the real
server with a local database. On unless `PLAYTABLE=off`. Not released.

From a deck's menu, **Playtest Table (preview)** opens `playtable.html` in a new tab: the open deck against one to
three AI players, at a table drawn by the Archive itself. It is the same game as
[Playtest vs AI](./30-playtest-vs-ai.md), the same engine and the same questions, without the tabletop app
(TableTopSim): no physics, no second service, no sockets. Every card is a page element that is moved to its place.

## What the person sees

- **Mats.** Each player has a playmat with their commander's art under it. The person's is the large one at the
  bottom; the opponents' are side by side along the top, so all four boards are always on screen. A mat has three
  rows: creatures at the front, artifacts / enchantments / planeswalkers in the middle, **lands at the back**. Beside
  the rows are the piles: command zone, library, graveyard, exile. Identical cards stack with a ×N badge.
- **Combat.** No arrows. Attackers leave their mat and stand in the lane between the boards, at the edge of the mat
  of the player they attack, under a label ("Edgar Markov attacks you", "You attack Sythis"). A blocker steps out and
  stands on its attacker. An attack on a planeswalker or battle is tagged on the card. After combat, survivors walk
  back.
- **Animation.** Cards are dealt from the library, fly to the stack when cast and to the battlefield when they
  resolve, flip when revealed, lunge when they deal combat damage, fade when they die. A shuffle riffles the library.
  Life changes float off the life total. Slow / Normal / Fast sets the pace.
- **The sidebar.** The stack (each spell and ability, who controls it, what it targets), the game log, and the
  question the engine is asking.
- **Playing.** Cards the person may play are lit; a click plays them (a menu when there is more than one way).
  Targets, modes, costs, X, mulligans, attackers and blockers are asked in the prompt panel and answered on the
  table. Space or Enter takes the main button; Esc backs out. Stops, Auto-pass, End turn and Concede are in the bar.
- **Looking.** Hover any card for a large copy with its rules text; click a graveyard or exile pile to read it.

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
- **Pictures** come from the Archive's catalogue, in the printing the deck holds. A card the catalogue has no picture
  for, and every token, is asked of Scryfall by name from the browser, one request at a time.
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

## Running it

```
node scripts/playtable-dev.js            # http://localhost:3111/playtable.html?deck=krenko-goblins&name=Krenko
node scripts/playtable-test.js
```

With the real server, open a Commander deck and use the deck menu. `?debug=1` on the page exposes `window.__pt`
(`S`, `feed`, `layout`) for staging a board by hand.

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
