#!/usr/bin/env node
'use strict';
// Part test T315: words:choose in real users' decks (read/choose.js forms 'planechase', 'reattack', 'lesser_pick', 'by' restriction;
// read/venture.js planechase). Table scripts/fixtures/parts/t315-choose.json (cards t315-cards.json), runner
// scripts/sim-part-p26-run.js. Steps and checks this script adds:
//   run "combat:<seat>"                 <seat> is the active player in its declare attackers step (Table step 'attackers')
//   run "atk:<seat>:<Name>:<at>"        that creature is attacking <at> (a seat, or "<seat>/<Planeswalker name>")
//   expect "at:<seat>:<Name>:<at>"      that creature is attacking <at> now (same form)
//   expect "kw:<seat>:<Name>:<kw>" / "noKw:…"   it has / has not that keyword
//   expect "dmg:<seat>:<Name>:<n>"     it has n damage marked
const { runTable } = require('./sim-part-p26-run');
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/t315-choose.json');
const where = (c, at) => { const [seat, w] = at.split('/'); const g = c.G(seat); return { p: g, w: w ? g.bf.find(o => o.def.name === w) : null }; };
const extra = new Proxy({}, { get: (_, k) => {
  const p = String(k).split(':'), kind = p[0];
  if (kind === 'combat') return c => { const g = c.G(p[1]); c.t.active = g; g.phase = 'combat'; g.combat = g.combat || { attackers: [], index: 0 }; g.attackPlan = g.attackPlan || new Map(); g.walkerPlan = g.walkerPlan || new Map(); c.t.step = 'attackers'; };
  if (kind === 'atk') return c => {
    const { g, o } = c.bfRef(p[1] + ':' + p[2]); const { p: dg, w } = where(c, p[3]);
    o.attacking = true; o.tapped = true; g.combat.attackers.push(o);
    g.attackPlan.set(o, g.opps.find(q => q.game === dg)); if (w) g.walkerPlan.set(o, w); g.noteDefending(o);
  };
  if (kind === 'at') return c => {
    const { g, o } = c.bfRef(p[1] + ':' + p[2]); const { p: dg, w } = where(c, p[3]);
    const cur = o && g.attackPlan.get(o), cw = o && g.walkerPlan && g.walkerPlan.get(o);
    return { ok: !!o && o.attacking && !!cur && cur.game === dg && (cw || null) === (w || null), det: o ? (cur ? cur.game.name : 'none') + (cw ? '/' + cw.def.name : '') : 'gone' };
  };
  if (kind === 'kw' || kind === 'noKw') return c => { const { g, o } = c.bfRef(p[1] + ':' + p[2]); const has = !!o && (o.home || g).hasKw(o, p[3]); return { ok: !!o && has === (kind === 'kw'), det: o ? has : 'gone' }; };
  if (kind === 'dmg') return c => { const { o } = c.bfRef(p[1] + ':' + p[2]); return { ok: !!o && (o.damage || 0) === +p[3], det: o ? o.damage : 'gone' }; };
  return undefined;
} });
process.exitCode = runTable(table, extra) ? 1 : 0;
