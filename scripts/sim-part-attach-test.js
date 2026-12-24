#!/usr/bin/env node
'use strict';
// Part test P25: attach (701.3, 301.5, 303.4, 704.5m-n). Table scripts/fixtures/parts/attach.json (cards
// scripts/fixtures/parts/p25-cards.json), runner scripts/sim-part-p26-run.js; the reading is engine2/sim/read/attach.js
// (e.rd). Checks are named in the table:
//   "on:<seat>:<Wearer>:<seat>:<Host>"   the Equipment / Aura is attached to that permanent
//   "free:<seat>:<Wearer>"               it is on the battlefield, attached to nothing
//   "onTok:<seat>:<Wearer>"              it is attached to a creature token
//   "onCr:<seat>:<Wearer>"               it is attached to a creature
//   "onFaceDown:<seat>:<Wearer>"         it is attached to a face-down creature (manifest dread)
//   "cant:<seat>:<Card>:<k>"             its k-th activated ability can't be activated now
//   "notCreature:<seat>:<Card>"          it is not a creature (reconfigure while attached)
//   "cursed:<seat>:<Aura>:<seat2>"       the curse enchants that player
// Step "run": "move:<seat>:<Card>" puts it onto the battlefield without casting it (303.4f for an Aura); "curse:<seat>:<Aura>:<seat2>"
// makes the curse enchant that player.
const { runTable } = require('./sim-part-p26-run');
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/attach.json');
const extra = new Proxy({}, { get: (_, k) => {
  const p = String(k).split(':'), kind = p[0];
  const ref = (c, seat, name) => c.bfRef(seat + ':' + name).o;
  if (kind === 'on') return c => { const w = ref(c, p[1], p[2]), h = ref(c, p[3], p[4]); return { ok: !!w && !!h && w.attachedTo === h, det: w ? (w.attachedTo ? w.attachedTo.def.name : 'nothing') : 'gone' }; };
  if (kind === 'free') return c => { const w = ref(c, p[1], p[2]); return { ok: !!w && w.zone === 'battlefield' && !w.attachedTo, det: w ? (w.attachedTo ? w.attachedTo.def.name : w.zone) : 'gone' }; };
  if (kind === 'onTok') return c => { const w = ref(c, p[1], p[2]); return { ok: !!w && !!w.attachedTo && !!w.attachedTo.isToken && w.attachedTo.zone === 'battlefield', det: w && w.attachedTo ? w.attachedTo.def.name : 'nothing' }; };
  if (kind === 'onCr') return c => { const w = ref(c, p[1], p[2]); return { ok: !!w && !!w.attachedTo && w.attachedTo.zone === 'battlefield' && (w.attachedTo.home || c.G(p[1])).isCreature(w.attachedTo), det: w && w.attachedTo ? w.attachedTo.def.name : 'nothing' }; };
  if (kind === 'onFaceDown') return c => { const w = ref(c, p[1], p[2]); return { ok: !!w && !!w.attachedTo && !!w.attachedTo.faceDown && w.attachedTo.zone === 'battlefield', det: w && w.attachedTo ? w.attachedTo.def.name : 'nothing' }; };
  if (kind === 'cant') return c => { const { g, o } = c.bfRef(p[1] + ':' + p[2]); const rec = o && o.def.activated[+p[3] || 0]; return { ok: !!rec && !g.activatable(o, rec), det: o ? 'activatable' : 'gone' }; };
  if (kind === 'notCreature') return c => { const { g, o } = c.bfRef(p[1] + ':' + p[2]); return { ok: !!o && !(o.home || g).isCreature(o), det: o ? 'a creature' : 'gone' }; };
  if (kind === 'cursed') return c => { const w = ref(c, p[1], p[2]); return { ok: !!w && w.enchantsPlayer === c.G(p[3]), det: w && w.enchantsPlayer ? w.enchantsPlayer.name : 'no player' }; };
  if (kind === 'curse') return c => { const w = ref(c, p[1], p[2]); w.enchantsPlayer = c.G(p[3]); };
  if (kind === 'move') return c => { const g = c.G(p[1]); const o = ['hand', 'library', 'graveyard'].map(z => g.you[z].find(x => x.def.name === p[2])).find(Boolean); g.move(o, 'battlefield'); g.flush(); };
  return undefined;
} });
process.exitCode = runTable(table, extra) ? 1 : 0;
