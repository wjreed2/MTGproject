#!/usr/bin/env node
'use strict';
// Part test P26c: become_monarch (724) and take_initiative (725). Tables scripts/fixtures/parts/become_monarch.json and
// take_initiative.json, runner scripts/sim-part-p26-run.js; the reading is engine2/sim/read/become_monarch.js (e.rd).
//   "monarch:<seat>"     that player is the monarch, and no one else
//   "init:<seat>"        that player has the initiative
//   "drew:<seat>:<n>"    cards the player drew this turn
//   "pt:<seat>:<Card>:<P>/<T>" its power/toughness
//   "room:<seat>"        that player is in a dungeon (Undercity) room
// Steps: "run": "hit:<seat>:<to>:<Card>" its creature deals 2 combat damage to that player; "run": "crown:<seat>" / "initiative:<seat>" makes that player the monarch / gives them the initiative first.
const { runTable } = require('./sim-part-p26-run');
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/become_monarch.json');
const extra = new Proxy({}, { get: (_, k) => {
  const [kind, seat] = String(k).split(':');
  if (kind === 'turn') return c => { c.t.seatTurn(c.G(seat)); };
  if (kind === 'drew') return c => { const n = c.G(seat).you.drawnThisTurn; return { ok: n === +String(k).split(':')[2], det: n }; };
  // combat damage from a creature of <seat> to player <arg>
  if (kind === 'hit') return c => { const [, , to, who] = String(k).split(':'); const g = c.G(seat), o = c.bfRef(seat + ':' + who).o; g.damageOpp(g.opps.find(p => p.game === c.G(to)), 2, { combat: true, src: o }); };
  // the card's first activated ability's effects, run as it resolves (its cost is the activated part's)
  if (kind === 'runAct') return c => { const nm = String(k).split(':').slice(2).join(':'); const { g, o } = c.bfRef(seat + ':' + nm); require('../engine2/sim/effects').run(g, o.def.activated[0].a.effects, { src: o, activated: true, rec: o.def.activated[0], abilityText: o.def.activated[0].a.text }); };
  // "pt:<seat>:<Card>:<P>/<T>" its power and toughness now
  if (kind === 'pt') return c => { const parts = String(k).split(':'); const want = parts.pop(); const { g, o } = c.bfRef(seat + ':' + parts.slice(2).join(':')); const ch = o && g.chars(o), got = ch && ch.power + "/" + ch.toughness; return { ok: got === want, det: got }; };
  if (kind === 'crown') return c => { c.G(seat).becomeMonarch(); };
  if (kind === 'initiative') return c => { c.t.initiative = c.G(seat); };
  if (kind === 'monarch') return c => { const who = c.t.games.filter(h => h.you.monarch).map(h => c.SEATS[c.t.games.indexOf(h)]); return { ok: who.join() === seat, det: who }; };
  if (kind === 'init') return c => { const h = c.t.initiative; return { ok: h === c.G(seat), det: h ? c.SEATS[c.t.games.indexOf(h)] : null }; };
  if (kind === 'room') return c => { const d = c.G(seat).dungeon; return { ok: !!d, det: d ? (d.name || JSON.stringify(d).slice(0, 60)) : null }; };
  return undefined;
} });
process.exit(runTable(table, extra) ? 1 : 0);
