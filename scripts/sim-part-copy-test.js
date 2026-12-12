#!/usr/bin/env node
'use strict';
// Part test P25b: copy_permanent and clone (707). Table scripts/fixtures/parts/copy.json (cards
// scripts/fixtures/parts/copy-cards.json), runner scripts/sim-part-p26-run.js; the reading is engine2/sim/read/copy_permanent.js
// (read/clone.js re-exports it). Checks named in the table (k-th permanent of that name: "Name#2"):
//   "pt:<seat>:<Name>:<p>/<t>"        its power and toughness now
//   "noCtr:<seat>:<Name>"             it has no counters
//   "ctr:<seat>:<Name>:<kind>:<n>"    it has n counters of that kind
//   "tok:<seat>:<Name>:<n>"           <seat> controls n tokens named Name
//   "nontok:<seat>:<Name>:<n>"        <seat> controls n nontoken permanents named Name
//   "sub:<seat>:<Name>:<subtype>"     it has that subtype
//   "type:<seat>:<Name>:<type>"       it has that card type
//   "notLegendary:<seat>:<Name>"      it is not legendary
//   "kw:<seat>:<Name>:<keyword>"      it has that keyword
//   "noKw:<seat>:<Name>:<keyword>"    it does not have that keyword
//   "tapped:<seat>:<Name>"            it is tapped
//   "dmg:<seat>:<Name>:<n>"           it has n damage marked (T11)
//   "act:<seat>:<Name>:<n>" / "trig:…" it has n activated / triggered abilities (T11: "except it has this ability")
//   "fdCopy:<seat>"                   <seat> controls a copy of its face-down permanent: a nameless 2/2 with no abilities, face up
// Steps "run": "transform:<seat>:<Name>" transforms it; "faceDown:<seat>:<Name>" turns it face down (manifest);
// "rng:<r1>,<r2>,..." fixes every seat's next random draws (the last repeats; a d20 rolls 1 + floor(r * 20)); "flush" settles.
const { runTable } = require('./sim-part-p26-run');
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/copy.json');
const extra = new Proxy({}, { get: (_, k) => {
  const p = String(k).split(':'), kind = p[0];
  const at = (c, seat, name) => c.bfRef(seat + ':' + name);
  const chars = (c, seat, name) => { const { g, o } = at(c, seat, name); return o ? { o, h: o.home || g, ch: (o.home || g).chars(o) } : null; };
  if (kind === 'pt') return c => { const x = chars(c, p[1], p[2]); const [pw, tg] = p[3].split('/').map(Number); return { ok: !!x && x.ch.power === pw && x.ch.toughness === tg, det: x ? x.ch.power + '/' + x.ch.toughness : 'gone' }; };
  if (kind === 'noCtr') return c => { const { o } = at(c, p[1], p[2]); const n = o ? Object.values(o.counters || {}).reduce((a, b) => a + b, 0) : -1; return { ok: n === 0, det: o ? o.counters : 'gone' }; };
  if (kind === 'ctr') return c => { const { o } = at(c, p[1], p[2]); const n = o && o.counters ? o.counters[p[3]] || 0 : 0; return { ok: n === +p[4], det: o ? o.counters : 'gone' }; };
  if (kind === 'tokMin') return c => { const g = c.G(p[1]); const n = g.bf.filter(o => o.def.name === p[2] && o.isToken).length; return { ok: n >= +p[3], det: n }; };
  if (kind === 'tok' || kind === 'nontok') return c => { const g = c.G(p[1]); const n = g.bf.filter(o => o.def.name === p[2] && !!o.isToken === (kind === 'tok')).length; return { ok: n === +p[3], det: n }; };
  if (kind === 'sub') return c => { const { g, o } = at(c, p[1], p[2]); return { ok: !!o && require('../engine2/sim/filter').hasSub(o.home || g, o, p[3].toLowerCase()), det: o ? o.def.subLc : 'gone' }; };
  if (kind === 'type') return c => { const { o } = at(c, p[1], p[2]); return { ok: !!o && o.def.types.has(p[3]), det: o ? [...o.def.types] : 'gone' }; };
  if (kind === 'legendary') return c => { const { o } = at(c, p[1], p[2]); return { ok: !!o && !!o.def.isLegendary, det: o ? 'not legendary' : 'gone' }; };   // T2
  if (kind === 'notType') return c => { const { g, o } = at(c, p[1], p[2]); const h = o && (o.home || g); return { ok: !!o && !o.def.types.has(p[3]) && !(p[3] === 'creature' && h.isCreature(o)), det: o ? [...o.def.types] : 'gone' }; };   // T2
  if (kind === 'notLegendary') return c => { const { o } = at(c, p[1], p[2]); return { ok: !!o && !o.def.isLegendary && !(o.def.supertypes && o.def.supertypes.has('legendary')), det: o ? 'legendary' : 'gone' }; };
  if (kind === 'kw' || kind === 'noKw') return c => { const { g, o } = at(c, p[1], p[2]); const has = !!o && (o.home || g).hasKw(o, p[3]); return { ok: !!o && has === (kind === 'kw'), det: o ? has : 'gone' }; };
  if (kind === 'act' || kind === 'trig') return c => { const { o } = at(c, p[1], p[2]); const n = o ? (o.def[kind === 'act' ? 'activated' : 'triggers'] || []).length : -1; return { ok: n === +p[3], det: n }; };   // T11: how many activated / triggered abilities it has
  if (kind === 'dmg') return c => { const { o } = at(c, p[1], p[2]); return { ok: !!o && (o.damage || 0) === +p[3], det: o ? o.damage : 'gone' }; };   // T11: damage marked on it
  if (kind === 'ncre') return c => { const g = c.G(p[1]); const n = g.bf.filter(o => g.isCreature(o)).length; return { ok: n === +p[2], det: n }; };   // T11: how many creatures the seat controls
  if (kind === 'tapped') return c => { const { o } = at(c, p[1], p[2]); return { ok: !!o && o.tapped, det: o ? 'untapped' : 'gone' }; };
  if (kind === 'fdCopy') return c => { const g = c.G(p[1]); const fd = g.bf.find(o => o.faceDown); const x = fd && g.bf.find(o => o !== fd && !o.faceDown && o.def.name === fd.def.name && g.chars(o).power === 2 && g.chars(o).toughness === 2 && !(o.def.triggers || []).length); return { ok: !!x, det: g.bf.map(o => o.def.name + ' ' + g.chars(o).power + '/' + g.chars(o).toughness) }; };
  if (kind === 'transform') return c => { const { g, o } = at(c, p[1], p[2]); (o.home || g).transform(o); };
  if (kind === 'faceDown') return c => { const { g, o } = at(c, p[1], p[2]); (o.home || g).putFaceDown(o, 'manifest'); };
  if (kind === 'attacked') return c => { const { g, o } = at(c, p[1], p[2]); o.attackedKey = (o.home || g).turnKey; };   // T11: it attacked this turn
  if (kind === 'rng') return c => { const seq = p[1].split(',').map(Number); for (const h of c.t.games) h.rng = () => (seq.length > 1 ? seq.shift() : seq[0]); };   // T91: the next random draws (a die: 1 + floor(r * sides)), the last repeats
  if (kind === 'flush') return () => {};
  return undefined;
} });
process.exitCode = runTable(table, extra) ? 1 : 0;
