#!/usr/bin/env node
'use strict';
// Play one of your decks against three AI seats in the terminal (engine2/live; docs/29-playtest-live-driver.md).
// The engine runs the rules for your seat as for the AI seats: you say what you want to do, it
// checks timing and cost, taps your mana, asks for targets / modes / X, and puts it on the stack.
//
//   node scripts/playtest-cli.js --deck my-deck.json [--opponents a.json,b.json,c.json | --pool <dir of snapshots>]
//        [--seed N] [--seat 1-4] [--pace ms] [--respond able|never] [--stops upkeep,end,…] [--max-turns N]
//        [--auto reasonable|random] [--no-play-on]
//
// Deck files are sim snapshots (scripts/sim-snapshot-deck.js). Without --opponents or --pool the
// AI seats play the committed sim fixtures. --pace is the pause per unit of an operation's weight
// (default 350 ms; 0 for none). --auto lets a scripted person play your seat while you watch.
// Input may be piped (one command or answer per line; when it runs out, every question takes its
// default). Type `help` at a prompt for the commands.

const fs = require('fs');
const path = require('path');
const { runLive } = require('../engine2/live/worker');
const { pickOpponents } = require('../engine2/live/opponents');
const { makeTerminalAdapter } = require('../engine2/live/terminal-adapter');

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : def; };
const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const FIX = path.join(__dirname, '..', 'engine2', 'sim', 'fixtures');

const deckPath = opt('deck');
if (!deckPath || deckPath === true) {
  console.error('usage: node scripts/playtest-cli.js --deck <snapshot.json> [--opponents a,b,c | --pool dir] [--seed N] [--seat 1-4] [--pace ms] [--respond able|never] [--stops steps] [--auto reasonable|random]');
  process.exit(2);
}
const human = read(deckPath);
const seed = +opt('seed', Date.now() % 100000);
let opponents;
if (opt('opponents')) opponents = String(opt('opponents')).split(',').map(p => read(p.trim()));
else {
  const dir = opt('pool') ? String(opt('pool')) : FIX;
  const pool = fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => read(path.join(dir, f)));
  opponents = pickOpponents(human, pool, { seed });
  const others = pool.filter(d => d.commander !== human.commander);
  while (opponents.length < 3 && pool.length) opponents.push(others[opponents.length % Math.max(1, others.length)] || pool[0]);
}
const seat = Math.max(1, Math.min(4, +opt('seat', 1))) - 1;
const auto = opt('auto') ? (opt('auto') === true ? 'reasonable' : String(opt('auto'))) : false;
const adapter = makeTerminalAdapter({ seat, seed, paceMs: +opt('pace', 350), auto });
const stops = opt('stops') && opt('stops') !== true ? String(opt('stops')).split(',').map(s => s.trim()) : null;
console.log(`seed ${seed} · you are seat ${seat + 1} with ${human.commander} · against ${opponents.map(o => o.commander).join(', ')}`);
const session = runLive({ human, opponents, seed, humanSeat: seat, respond: opt('respond', 'able'), stops, playOn: !opt('no-play-on'), maxTurns: +opt('max-turns', 40) }, adapter);
session.done.then(r => {
  console.log(`\n${r.humanWon ? 'You won' : r.winnerName ? r.winnerName + ' won' : /you are out/.test(r.reason || '') ? 'You lost' : 'No winner'} — ${r.reason} — after ${r.rounds} rounds, ${r.ops} operations, prompts ${JSON.stringify(r.prompts)}${r.gaps.length ? ', engine gaps: ' + r.gaps.join(', ') : ''}`);
  process.exit(0);
}, e => { console.error(e.stack || e); process.exit(1); });
