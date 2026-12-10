#!/usr/bin/env node
'use strict';
// Part test P45: reveal and look_at (701.20: reveal; looking at cards). Table scripts/fixtures/parts/reveal.json, runner
// scripts/sim-part-p26-run.js; the reading is engine2/sim/read/reveal.js (+ read/look_at.js), e.rd. Revealed cards are known
// to every player (o.knownTo 'all'), looked-at cards only to the looker (o.knownTo, a Set of seats).
const { runTable } = require('./sim-part-p26-run');
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/reveal.json');
const names = cs => cs.map(o => o.def.name);
const extra = {
  // the last N cards of a seat's library are st.bottom (as a set; in that order, top to bottom, with st.ordered)
  bottom: (c, st) => { const L = c.G(st.seat || 'me').you.library; const got = names(L.slice(L.length - st.bottom.length)); const ok = st.ordered ? JSON.stringify(got) === JSON.stringify(st.bottom) : got.slice().sort().join() === st.bottom.slice().sort().join(); return { ok, det: got }; },
  // the first N cards of a seat's library are st.topIs, in that order
  topIs: (c, st) => { const L = c.G(st.seat || 'me').you.library; const got = names(L.slice(0, st.topIs.length)); return { ok: JSON.stringify(got) === JSON.stringify(st.topIs), det: got }; },
  // who knows the named cards: 'all' (revealed) or the seats in st.knows (looked at), and no one else
  knows: (c, st) => {
    const out = [];
    for (const [k, want] of Object.entries(st.knows)) {
      const f = c.find(k); const o = f && f.o; const kt = o && o.knownTo;
      const got = kt === 'all' ? 'all' : kt instanceof Set ? [...kt].map(s => c.SEATS[c.t.games.findIndex(g => g.seat === s)]).sort().join(',') : 'none';
      out.push([k, got, want]);
    }
    return { ok: out.every(([, g, w]) => g === w), det: out };
  },
  // a seat's whole hand is known as st.hand says ('all' / 'me' / 'none')
  handKnown: (c, st) => { const g = c.G(st.seat); const got = g.you.hand.map(o => (o.knownTo === 'all' ? 'all' : o.knownTo instanceof Set ? [...o.knownTo].map(s => c.SEATS[c.t.games.findIndex(h => h.seat === s)]).join(',') : 'none')); return { ok: got.length > 0 && got.every(x => x === st.hand), det: got }; },
  // the top card of a seat's library may be cast / played from there (a permission read by play_from_zone, P15)
  topPlayable: (c, st) => { const g = c.G(st.seat || 'me'); const o = g.you.library[0]; for (let i = 0; i < 12; i++) g.you.pool.push('WUBRG'); let info = null; try { info = o && g.castFromOptions().some(x => x.obj === o); } catch (e) { info = null; } g.you.pool.length = 0; return { ok: !!info === st.playable, det: o && o.def.name + ' ' + !!info }; },
  two: c => { const g = c.G('me'); const keep = ['Opt', 'Hill Giant']; for (const o of g.you.library.slice()) if (!keep.includes(o.def.name) || g.you.library.filter(x => x.def.name === o.def.name).indexOf(o) > 0) { g.you.library.splice(g.you.library.indexOf(o), 1); o.zone = 'void'; } },
  untappedFV: c => { const o = c.bfRef('me:Flamekin Village').o; return { ok: !!o && !o.tapped, det: o && o.tapped }; },
  chooseElf: c => { const o = c.bfRef('me:Icon of Ancestry').o; o.chosenType = 'Elf'; },
  noBasics: c => { const g = c.G('me'); for (const o of g.you.library.slice()) if (o.def.supertypes && o.def.supertypes.has('basic')) { g.you.library.splice(g.you.library.indexOf(o), 1); o.zone = 'void'; } },
  upkeep: (c, st) => { const g = c.G('me'); const o = c.bfRef('me:' + st.card).o; g.queue.push({ src: o, rec: o.def.triggers[st.k || 0], evt: { event: 'upkeep', controller: 'you' } }); },
};
process.exit(runTable(table, extra) ? 1 : 0);
