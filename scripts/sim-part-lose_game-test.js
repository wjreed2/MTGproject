#!/usr/bin/env node
'use strict';
// Part test P26e: lose_game, win_game, cant_lose (104.2-104.3, 104.3a-c, 704.5a). Tables scripts/fixtures/parts/lose_game.json
// (and win_game.json, cant_lose.json: the same steps), runner scripts/sim-part-p26-run.js; the readings are
// engine2/sim/read/lose_game.js, read/win_game.js, read/cant_lose.js (e.rd).
//   "run": "turn:<seat>"            that player plays a whole turn (Table#seatTurn)
//   "run": "life:<seat>:<n>"        set the player's life total (no event)
//   "run": "ctr:<seat>:<Card>:<kind>:<n>"  set the counters of that kind on it (no event: the card's own entering counters replaced)
//   "run": "sba"                    the state-based check (Table#settle)
//   "run": "fire:<seat>:<Card>:<k>:<event>:<other seat>"  the card's k-th trigger, the event naming that other player
//   "run": "eff:<seat>:<Card>:<op>" the card's first <op> effect resolves as its own ability (a trigger / spell part)
//   "run": "emptyLib:<seat>" / "draw:<seat>" / "nextTurn" / "poison:<seat>:<n>" / "untap:<seat>:<Card>"
//   "run": "eff:<seat>:<Card>:<op>:-:<creature>" the event is about that creature; "topcard:<seat>:<Card>" put it on top of the library
//   "q": "zone:<seat>:<Card>:<zone>" where the card is; "mon:<seat>:<Card>" it is monstrous; "lands:<seat>:<n>" lands on the battlefield; "hp:<seat>:<n>" life total; "draw" the game ended in a draw; "out:<seat>"  the player has lost; "in:<seat>" still in the game; "won:<seat>" the game is won by them; "over:no"
const { runTable } = require('./sim-part-p26-run');
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/lose_game.json');
const E = require('../engine2/sim/effects');
const findOp = (v, op) => { if (!v || typeof v !== 'object') return null; if (v.op === op) return v; for (const k of Object.keys(v)) { const r = findOp(v[k], op); if (r) return r; } return null; };
const extra = new Proxy({}, { get: (_, k) => {
  const [kind, seat, a, b, c, d] = String(k).split(':');
  if (kind === 'turn') return x => { x.t.seatTurn(x.G(seat)); };
  if (kind === 'life') return x => { x.G(seat).you.life = +a; };
  if (kind === 'ctr') return x => { const { o } = x.bfRef(seat + ':' + a); o.counters = Object.assign({}, o.counters, { [b]: +c }); };
  if (kind === 'untap') return x => { x.bfRef(seat + ':' + a).o.tapped = false; };     // (Door to Nothingness enters tapped)
  if (kind === 'poison') return x => { x.G(seat).you.poison = +a; };
  if (kind === 'emptyLib') return x => { const g = x.G(seat); for (const o of g.you.library.slice()) g.move(o, 'exile'); };
  if (kind === 'draw' && seat) return x => { x.G(seat).draw(1); x.t.settle(); };
  if (kind === 'nextTurn') return x => { x.t.round = (x.t.round || 0) + 1; for (const g of x.t.games) { g.turnSeq = (g.turnSeq || 0) + 1; g.turnKey = 'y' + g.turnSeq; } };
  if (kind === 'sba') return x => { x.t.settle(); };
  if (kind === 'eff') return x => { const f = x.find(seat + ':' + a); const o = f.o, g = x.G(seat); let rec = null; for (const kk of ['statics', 'triggers', 'activated', 'replacements', 'loyaltyAbilities']) for (const r of o.def[kk] || []) if (!rec && findOp(r.a.effects, b)) rec = r; const ev = c && c !== '-' ? { controller: 'opp', opp: g.opps.find(p => p.game === x.G(c)) } : d ? { obj: x.bfRef(seat + ':' + d).o, controller: 'you' } : undefined; E.run(g, [findOp(rec.a.effects, b)], { src: o, rec, trigger: true, evt: ev }); x.t.settle(); };
  if (kind === 'topcard') return x => { const g = x.G(seat); const c0 = x.find(seat + ':' + a).o; g.move(c0, 'library'); const L = g.you.library; L.splice(L.indexOf(c0), 1); L.unshift(c0); };
  if (kind === 'zone') return x => { const f = x.find(seat + ':' + a); return { ok: !!f && f.z === b, det: f ? f.z : 'nowhere' }; };
  if (kind === 'out') return x => { const g = x.G(seat); return { ok: !!g.eliminated, det: g.eliminated ? g.winReason : 'still in, life ' + g.you.life }; };
  if (kind === 'in') return x => { const g = x.G(seat); return { ok: !g.eliminated, det: g.eliminated ? 'out: ' + g.winReason : 'in' }; };
  if (kind === 'won') return x => { const w = x.t.winner; return { ok: !!w && w === x.G(seat), det: w ? w.name + ' (' + x.t.reason + ')' : 'no winner' }; };
  if (kind === 'draw' && !seat) return x => ({ ok: !!x.t.over && !x.t.winner && /^draw/.test(x.t.reason || ''), det: x.t.over ? (x.t.winner ? x.t.winner.name + ' won' : x.t.reason) : 'going on' });
  if (kind === 'hp') return x => { const l = x.G(seat).you.life; return { ok: l === +a, det: l }; };
  if (kind === 'mon') return x => { const { o } = x.bfRef(seat + ':' + a); return { ok: !!o && !!o.monstrous, det: o ? String(!!o.monstrous) : 'gone' }; };
  if (kind === 'lands') return x => { const n = x.G(seat).bf.filter(o => o.def.isLand).length; return { ok: n === +a, det: n }; };
  if (kind === 'over') return x => ({ ok: !x.t.over, det: x.t.over ? 'over: ' + x.t.reason : 'going on' });
  return undefined;
} });
process.exit(runTable(table, extra) ? 1 : 0);
