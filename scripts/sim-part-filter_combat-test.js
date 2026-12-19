#!/usr/bin/env node
'use strict';
// P31j (D13): filters whose words say "attacking" / "blocking" but whose data holds tapped: true with no attacking field
// (read/filter.js combatWord -> f.rdCombat; filter.js matches asks combat, not tapped). A vigilance attacker is attacking
// and untapped; a tapped creature that is not attacking is not. Real cards: Raffine, Scheming Seer (target + count),
// Immolating Glare (target), Master's Guidance (targets), Tegan Jovanka (target); WHO: the count is the attackers only.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const F = require('../engine2/sim/filter');
const fx = require('./fixtures/parts/trigger_gy-cards.json').cards;
let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deck = () => ({ name: 'T', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: BASICS.includes(c.name) ? 8 : c.name === 'Hill Giant' ? 4 : 1 })) });
function pod() {
  const seats = [0, 1, 2].map(i => ({ deck: sim.loadDeck(deck()), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 3; x.turnSeq = 3; x.turnKey = 'y3'; x.phase = 'combat'; }
  t.active = t.games[0];
  const put = (G, name) => { const ob = ['library', 'hand', 'graveyard', 'command'].map(z => G.you[z].find(x => x.def.name === name)).find(Boolean); G.move(ob, 'battlefield'); ob.sick = false; ob.tapped = false; G.flush(); return ob; };
  return { t, g: t.games[0], o: t.games[1], put };
}
const filters = (def) => (def.triggers || []).concat(def.activated || [], def.statics || []).flatMap(r => (r.a || r).effects || []).flatMap(function fl(e) { return [e].concat(e.sub ? [].concat(e.sub).flatMap(fl) : []); })
  .flatMap(e => [e.target && e.target.object, e.n && e.n.of]).filter(f => f && f.tapped === true);
{
  const P = pod();
  const angel = P.put(P.g, 'Serra Angel'), giant = P.put(P.g, 'Hill Giant'), idle = P.put(P.g, 'Hill Giant'), oppG = P.put(P.o, 'Hill Giant');
  angel.attacking = true; angel.tapped = false; giant.attacking = true; giant.tapped = true; idle.tapped = true; oppG.tapped = true;
  P.g.combat = P.g.combat || { attackers: [] }; P.g.combat.attackers = [angel, giant];
  for (const n of ['Raffine, Scheming Seer', 'Immolating Glare', "Master's Guidance", 'Tegan Jovanka']) {
    const d = (n === 'Immolating Glare' ? P.g.you.library.concat(P.g.you.hand) : P.g.you.library).find(x => x.def.name === n).def;
    const fs = filters(d);
    check(`${n}: its "attacking" filter is read as attacking (rdCombat)`, fs.length >= 1 && fs.every(f => f.rdCombat === 'attacking'), fs.map(f => [f.text, f.rdCombat]));
    for (const f of fs.slice(0, n === 'Tegan Jovanka' ? 0 : 1)) {   // (Tegan's is a historic creature: the reading only)
      check(`${n}: the vigilance attacker (untapped) matches`, F.matches(P.g, f, angel, null), f);
      check(`${n}: the tapped attacker matches`, F.matches(P.g, f, giant, null));
      check(`${n}: a tapped creature that is not attacking does not`, !F.matches(P.g, f, idle, null) && !F.matches(P.g, f, oppG, null));
    }
  }
  const raf = P.g.you.library.find(x => x.def.name === 'Raffine, Scheming Seer').def;
  const eff = (raf.triggers[0].a.effects || []).find(e => e.n && e.n.of);
  if (eff) check('Raffine: X = the number of attacking creatures = 2 (the vigilance attacker counted, the tapped idle ones not)', F.quantity(P.g, eff.n, { src: angel }) === 2, F.quantity(P.g, eff.n, { src: angel }));
  else check('Raffine: X read from an attacking count', false);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
