#!/usr/bin/env node
'use strict';
// Part test P26f: venture (701.49, 309, 704.5t, 726) and phase_out (702.26, 502.1). Tables scripts/fixtures/parts/venture.json
// and phase_out.json (argument), runner scripts/sim-part-p26-run.js, card rows scripts/fixtures/parts/p26f-cards.json;
// the readings are engine2/sim/read/venture.js and read/phase_out.js (e.rd).
//   "run": "pick:<seat>:<dungeon>:<room>,<room>"  the AI seat's choices: that dungeon, then those rooms at the forks
//   "run": "venture:<seat>:<Card>"   the card's first venture effect resolves as its own ability (then the stack settles)
//   "run": "turn:<seat>"             that player plays a whole turn (Table#seatTurn); "upkeep:<seat>" the upkeep's own triggers (the initiative)
//   "run": "untapstep:<seat>"        that player's untap step only (502.1-502.3: phasing, then untap)
//   "run": "eot"                     the end of this turn ("until end of turn" ends)
//   "run": "tap:<seat>:<Card>"       tap it
//   "run": "eff:<seat>:<Card>:<op>[:<creature seat:Card>]"   the card's first <op> effect resolves as its own ability
//   "expect": "room:<seat>:<dungeon>:<room>"  the player's venture marker is there; "nodungeon:<seat>"; "done:<seat>:<n>[:<dungeon>]"
//        "init:<seat>" has the initiative; "hp:<seat>:<n>"; "phased:<seat>:<Card>" phased out (and where it waits)
//        "in:<seat>:<Card>" phased in, on the battlefield; "tapped:<seat>:<Card>:<yes|no>"; "ctl:<seat>:<Card>" controlled by seat
//        "attached:<seat>:<Card>:<seat>:<Host>" attached to that host; "kw:<seat>:<Card>:<keyword>" ("nokw:" has not); "pt:<seat>:<Card>:<p>/<t>"
const { runTable } = require('./sim-part-p26-run');
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/venture.json');
const E = require('../engine2/sim/effects');
const findOp = (v, op) => { if (!v || typeof v !== 'object') return null; if (v.op === op) return v; for (const k of Object.keys(v)) { const r = findOp(v[k], op); if (r) return r; } return null; };
const allOf = x => x.t.games.flatMap(h => h.bf.concat(h.phased || []));
const named = (o, n) => o && o.def && (o.def.name === n || o.def.name.split(' // ')[0] === n);
const extra = new Proxy({}, { get: (_, k) => {
  const [kind, seat, a, b, c] = String(k).split(':');
  if (kind === 'pick') return x => { const P = x.G(seat).pilot; P.chooseDungeon = (g, names) => Math.max(0, names.indexOf(a)); const want = (b || '').split(','); P.chooseRoom = (g, rooms) => { const i = rooms.findIndex(r => want.includes(r.name)); return i >= 0 ? i : 0; }; };
  if (kind === 'venture') return x => { const g = x.G(seat), o = x.find(seat + ':' + a).o; let rec = null; for (const kk of ['statics', 'triggers', 'activated', 'loyaltyAbilities', 'handAbilities']) for (const r of o.def[kk] || []) if (!rec && findOp(r.a.effects, 'venture')) rec = r; E.run(g, [findOp(rec.a.effects, 'venture')], { src: o, rec, trigger: true }); x.settle(); };
  if (kind === 'turn') return x => { x.t.seatTurn(x.G(seat)); };
  if (kind === 'upkeep') return x => { const g = x.G(seat); x.t.active = g; g._upkeepTriggers(); x.settle(); };
  if (kind === 'nokw') return x => { const { g, o } = x.bfRef(seat + ':' + a); return { ok: !!o && !(o.home || g).hasKw(o, b), det: o ? 'has ' + b : 'gone' }; };
  if (kind === 'untapstep') return x => { const g = x.G(seat); x.t.active = g; g.untapPhasing(g.bf.filter(o => !o.neutered && g.hasKw(o, 'phasing'))); g.untapStep(); };
  if (kind === 'eot') return x => { for (const g of x.t.games) { g.runAt(g.endStep); } x.settle(); for (const g of x.t.games) if (g.cleanup) g.cleanup(); };
  if (kind === 'tap') return x => { x.bfRef(seat + ':' + a).o.tapped = true; };
  if (kind === 'eff') return x => { const f = x.find(seat + ':' + a); const o = f.o, g = x.G(seat); let rec = null; for (const kk of ['statics', 'triggers', 'activated', 'replacements', 'loyaltyAbilities']) for (const r of o.def[kk] || []) if (!rec && findOp(r.a.effects, b)) rec = r; const ev = c ? { obj: x.bfRef(c.replace('~', ':')).o, controller: 'you' } : undefined; E.run(g, [findOp(rec.a.effects, b)], { src: o, rec, trigger: true, evt: ev }); x.settle(); };
  if (kind === 'room') return x => { const d = x.G(seat).dungeon; const DG = require('../engine2/sim/dungeons'); const rn = d && DG.maps()[d.name][d.room].name; return { ok: !!d && d.name === a && rn === b, det: d ? d.name + ': ' + rn : 'no dungeon' }; };
  if (kind === 'nodungeon') return x => { const d = x.G(seat).dungeon; return { ok: !d, det: d ? d.name : 'none' }; };
  if (kind === 'done') return x => { const g = x.G(seat), n = g.dungeonsDone || 0; return { ok: n === +a && (!b || (g.dungeonsCompleted || []).includes(b)), det: n + ' ' + JSON.stringify(g.dungeonsCompleted || []) }; };
  if (kind === 'init') return x => ({ ok: x.t.initiative === x.G(seat), det: x.t.initiative ? x.t.initiative.name : 'nobody' });
  if (kind === 'hp') return x => { const l = x.G(seat).you.life; return { ok: l === +a, det: l }; };
  if (kind === 'phased') return x => { const o = allOf(x).find(z => named(z, a) && z.zone === 'phased'); const onBf = allOf(x).some(z => named(z, a) && z.zone === 'battlefield'); return { ok: !!o && !onBf, det: o ? 'phased, waits on ' + (o.phasedWith || o.home).name : onBf ? 'on the battlefield' : 'nowhere' }; };
  if (kind === 'in') return x => { const o = x.G(seat).bf.find(z => named(z, a)); return { ok: !!o && o.zone === 'battlefield', det: o ? o.zone : 'not on ' + seat + "'s battlefield" }; };
  if (kind === 'tapped') return x => { const o = allOf(x).find(z => named(z, a)); return { ok: !!o && !!o.tapped === (b === 'yes'), det: o ? 'tapped ' + !!o.tapped : 'nowhere' }; };
  if (kind === 'ctl') return x => { const o = x.G(seat).bf.find(z => named(z, a) || (z.stolen && named(z.stolen.card, a))); return { ok: !!o, det: x.t.games.map(h => h.name + ':' + h.bf.filter(z => named(z, a)).length).join(' ') }; };
  if (kind === 'attached') return x => { const o = allOf(x).find(z => named(z, a)), h = allOf(x).find(z => named(z, c)); return { ok: !!o && !!h && o.attachedTo === h, det: o ? (o.attachedTo ? o.attachedTo.def.name : 'unattached') + ' / ' + o.zone : 'nowhere' }; };
  if (kind === 'kw') return x => { const { g, o } = x.bfRef(seat + ':' + a); return { ok: !!o && (o.home || g).hasKw(o, b), det: o ? 'no ' + b : 'gone' }; };
  if (kind === 'pt') return x => { const { g, o } = x.bfRef(seat + ':' + a); const ch = o && (o.home || g).chars(o); return { ok: !!ch && ch.power + '/' + ch.toughness === b, det: ch ? ch.power + '/' + ch.toughness : 'gone' }; };
  return undefined;
} });
process.exit(runTable(table, extra) ? 1 : 0);
