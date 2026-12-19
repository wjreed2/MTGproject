#!/usr/bin/env node
'use strict';
// Part test P26c: extra_combat (500.8, 505.1a). Table scripts/fixtures/parts/extra_combat.json, runner
// scripts/sim-part-p26-run.js; the reading is engine2/sim/read/extra_combat.js (e.rd), the turn's phases Game#addPhases.
//   "run": "at:<seat>:<phase>:<combat index>:<phases still to come, by commas>"  that player's turn, now in that phase
//   "q:<seat>:<phases>"   the phases still to come in that player's turn, in order ('-' for none)
//   "run": "turn:<seat>"  plays the turn (Table#seatTurn); "phases:<seat>:<list>" the combat / main phases it had after main 1
const { runTable } = require('./sim-part-p26-run');
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/extra_combat.json');
let seen = [];
const extra = new Proxy({}, { get: (_, k) => {
  const [kind, seat, a, b, c] = String(k).split(':');
  if (kind === 'at') return x => { const g = x.G(seat); x.t.active = g; g.phase = a; g.combat = a === 'combat' ? { attackers: [], index: +b } : null; g.phaseQ = c && c !== '-' ? c.split(',') : []; };
  if (kind === 'q') return x => { const got = (x.G(seat).phaseQ || []).join(',') || '-'; return { ok: got === a, det: got }; };
  if (kind === 'turn') return x => { const g = x.G(seat); seen = []; const ph = g._phase.bind(g); g._phase = p => { if (p === 'combat' || p === 'main2') seen.push(p === 'main2' ? 'main' : 'combat'); return ph(p); }; x.t.seatTurn(g); g._phase = ph; };
  // "att:<seat>:<Equipment>:<creature>" the Equipment is attached to that creature (lock witness: Commander's Plate)
  if (kind === 'att') return x => { const { o } = x.bfRef(seat + ':' + a); const h = o && o.attachedTo; return { ok: !!h && h.def.name === b, det: h ? h.def.name : null }; };
  // lock witness (Cryoshatter): "tapIt:<seat>:<Card>" it becomes tapped (Game#tappedNow), "hurt:<seat>:<Card>" 1 damage
  // to it, "gone:<seat>:<Card>" it is no longer on the battlefield
  if (kind === 'tapIt') return x => { const { g, o } = x.bfRef(seat + ':' + a); o.tapped = true; g.tappedNow(o); };
  if (kind === 'hurt') return x => { const { g, o } = x.bfRef(seat + ':' + a); g.damageCreature(o, 1, null); g.sba(); };
  if (kind === 'gone') return x => { const { o } = x.bfRef(seat + ':' + a); const au = x.t.games.flatMap(h => h.bf).find(y => y.attachedTo === o); return { ok: !o, det: o ? 'on the battlefield' + (au ? ' with ' + au.def.name : ', no Aura') + (o.tapped ? ', tapped' : '') + ', damage ' + o.damage : 'gone' }; };
  if (kind === 'phases') return () => ({ ok: seen.join(',') === a, det: seen.join(',') });
  // the card's extra_combat effect run as its ability resolves (a Visit, or a trigger gated on 'first time each turn')
  if (kind === 'runEff') return x => { const { g, o } = x.bfRef(seat + ':' + a); const find = v => { if (!v || typeof v !== 'object') return null; if (v.op === 'extra_combat') return v; for (const k of Object.keys(v)) { const r = find(v[k]); if (r) return r; } return null; }; require('../engine2/sim/effects').run(g, [find(o.def)], { src: o, trigger: true }); };
  // the card's extra_combat effect resolves in that player's first main phase of the turn played next
  if (kind === 'inMain') return x => { const g = x.G(seat), mp = g.pilot.mainPhase, { o } = x.bfRef(seat + ':' + a), def = o.def; g.move(o, 'graveyard'); let done = false; const find = v => { if (!v || typeof v !== 'object') return null; if (v.op === 'extra_combat') return v; for (const k of Object.keys(v)) { const r = find(v[k]); if (r) return r; } return null; }; g.pilot.mainPhase = gg => { if (!done && gg.phase === 'main1') { done = true; require('../engine2/sim/effects').run(gg, [find(def)], { src: null }); } return mp.call(g.pilot, gg); }; };
  return undefined;
} });
process.exit(runTable(table, extra) ? 1 : 0);
