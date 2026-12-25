#!/usr/bin/env node
'use strict';
// engine2/sim (VO): the house Volo deck (edhrec-volo-clones), card by card. Each card that was "unproven" in the strict deck
// check is played here sentence by sentence through the kernel at a small table, asserting what its Oracle text says (no
// DB; `npm test`). Rows + CardIRs: scripts/fixtures/playtest-cards-vo.json (then playtest-cards.json for the rest).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const F = require('../engine2/sim/filter');
const fx = require('./fixtures/playtest-cards-vo.json').cards.concat(require('./fixtures/playtest-cards.json').cards);
const skipsOf = (g, n) => [...((g.skips && g.skips.get(n)) || [])];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const lands = (g, put, name, n) => { const out = []; for (let i = 0; i < n; i++) out.push(put(g, name)); return out; };
const tokens = (g, n) => g.bf.filter(o => o.isToken && (!n || o.def.name === n));
const logOf = g => g.log.map(l => l.text || String(l));
const pt = o => { const c = (o.home).chars(o); return c.power + '/' + c.toughness; };
const ctr = (o, k) => ((o.counters || {})[k || '+1/+1'] || 0);
function attackWith(t, ag, pairs, blocks) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => (x !== ag && blocks ? blocks : new Map());
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0);
  ag.flush(); t.settle(); ag.flush();
  ag.phase = 'main2';
}
/** Cast `name` from hand; `aim` = what its own-target / any-target / Aura choice falls on. Returns { o, info, cands }. */
function cast(t, g, put, name, aim, o2) {
  const seen = { own: null, any: null, copy: null };
  const one = c => (aim && c.includes(aim) ? [aim] : []);
  g.pilot.chooseOwnTargets = (gg, c) => { seen.own = c.slice(); return one(c); };
  g.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => { const l = legal ? legal() : c; seen.any = l.slice(); return one(l); };
  g.pilot.chooseCreatures = (gg, c) => { seen.copy = c.slice(); return one(c); };
  g.pilot.chooseAuraHost = () => aim || null;
  // "any target" damage: the AI pilot aims it at a player; with an aim, it goes at that permanent (the live any-target hook)
  const hadAny = Object.prototype.hasOwnProperty.call(g.pilot, 'chooseAnyTarget'), any0 = g.pilot.chooseAnyTarget;
  if (aim && !(o2 && o2.noAny)) g.pilot.chooseAnyTarget = (gg, c, w) => { seen.any = (seen.any || []).concat([aim]); return { obj: aim }; };
  const o = put(g, name, 'hand');
  const was = t.active; if (!(o2 && o2.keepActive)) t.active = g;
  const info = g.castable(o, 'hand'), lib = g.you.library.length;
  if (info) { g.cast(o, info); g.flush(); if (t.run) t.run(); for (const x of t.games) x.flush(); }
  t.active = was;
  if (aim && !(o2 && o2.noAny)) { if (hadAny) g.pilot.chooseAnyTarget = any0; else delete g.pilot.chooseAnyTarget; }
  return { o, info, seen, drew: lib - g.you.library.length };
}
const names = l => (l || []).map(o => o.def.name).sort();
const activate = (t, g, o, k) => { const rec = o.def.activated[k || 0]; const info = g.activatable(o, rec); if (info) { g.activate(o, rec, info); g.flush(); t.run(); } return info; };

console.log('module: VO (Volo house deck)');
const fresh = () => sim.makePilot({ interaction: 'fire' });
const stackTop = (lib, names) => { for (const n of names.slice().reverse()) { const o = lib.find(x => x.def.name === n); lib.splice(lib.indexOf(o), 1); lib.unshift(o); } };
const endStep = (t, h) => { t.active = h; h.emit('end_step'); for (const x of t.games) x.flush(); t.settle(); for (const x of t.games) x.flush(); if (t.run) t.run(); };

// ───────────────────────────── Reef Worm ─────────────────────────────
console.log('Reef Worm — "When this creature dies, create a 3/3 blue Fish creature token with "When this token dies, create a 6/6 blue Whale creature token with \'When this token dies, create a 9/9 blue Kraken creature token.\'""');
{
  const { t, g, put } = pod([['Reef Worm'], ['Memnite']]);
  const me = g[0];
  const w = put(me, 'Reef Worm');
  me.destroy(w); me.flush(); t.settle(); me.flush();
  const fish = tokens(me);
  check('the Worm dies: one 3/3 blue Fish creature token', fish.length === 1 && fish[0].def.name === 'Fish' && pt(fish[0]) === '3/3' && fish[0].def.colors.join('') === 'U' && me.isCreature(fish[0]), fish.map(o => o.def.name + ' ' + pt(o)));
  check('the Fish has its dies ability (nothing skipped)', fish[0] && fish[0].def.triggers.length === 1 && !skipsOf(me, 'Fish').length && !skipsOf(me, 'Reef Worm').length, skipsOf(me, 'Fish'));
  me.destroy(fish[0]); me.flush(); t.settle(); me.flush();
  const whale = tokens(me);
  check('the Fish dies: one 6/6 blue Whale creature token (the Fish is gone)', whale.length === 1 && whale[0].def.name === 'Whale' && pt(whale[0]) === '6/6' && whale[0].def.colors.join('') === 'U', whale.map(o => o.def.name + ' ' + pt(o)));
  me.destroy(whale[0]); me.flush(); t.settle(); me.flush();
  const kraken = tokens(me);
  check('the Whale dies: one 9/9 blue Kraken creature token', kraken.length === 1 && kraken[0].def.name === 'Kraken' && pt(kraken[0]) === '9/9' && kraken[0].def.colors.join('') === 'U', kraken.map(o => o.def.name + ' ' + pt(o)));
  check('the Kraken has no abilities', kraken[0] && !kraken[0].def.triggers.length && !kraken[0].def.activated.length);
  me.destroy(kraken[0]); me.flush(); t.settle(); me.flush();
  check('the Kraken dies: no further token', tokens(me).length === 0);
}

// ───────────────────────────── Tribute to the World Tree ─────────────────────────────
console.log('Tribute to the World Tree — "Whenever a creature you control enters, draw a card if its power is 3 or greater. Otherwise, put two +1/+1 counters on it."');
{
  const { t, g, put } = pod([['Tribute to the World Tree', 'Hill Giant', 'Llanowar Elves', 'Memnite'], ['Memnite']]);
  const me = g[0], op = g[1];
  put(me, 'Tribute to the World Tree');
  const giant = put(me, 'Hill Giant', 'hand'), elf = put(me, 'Llanowar Elves', 'hand');
  let lib = me.you.library.length;
  me.move(giant, 'battlefield'); me.flush(); t.settle(); me.flush();
  check('a 3-power creature enters: you draw a card', lib - me.you.library.length === 1, lib - me.you.library.length);
  check('…and it gets no counters', ctr(giant) === 0);
  lib = me.you.library.length;
  me.move(elf, 'battlefield'); me.flush(); t.settle(); me.flush();
  check('a 1-power creature enters: two +1/+1 counters on it', ctr(elf) === 2 && pt(elf) === '3/3', pt(elf));
  check('…and no card drawn', lib - me.you.library.length === 0, lib - me.you.library.length);
  const hand = me.you.hand.length; const mm = put(op, 'Memnite');
  check("an opponent's creature entering does nothing", ctr(mm) === 0 && me.you.hand.length === hand);
}

// ───────────────────────────── Double Major ─────────────────────────────
console.log('Double Major — "Copy target creature spell you control, except it isn\'t legendary if the spell is legendary. (A copy of a creature spell becomes a token.)"');
{
  const { t, g, put } = pod([['Double Major', 'Krenko, Mob Boss', 'Hill Giant', 'Lightning Bolt', 'Opt'], ['Hill Giant', 'Memnite']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Island', 6); lands(me, put, 'Mountain', 6); lands(me, put, 'Forest', 4);
  lands(op, put, 'Mountain', 4);
  const dm = put(me, 'Double Major', 'hand'), kr = put(me, 'Krenko, Mob Boss', 'hand'), bolt = put(me, 'Lightning Bolt', 'hand'), opt = put(me, 'Opt', 'hand');
  const ohg = put(op, 'Hill Giant', 'hand');
  check('no spell on the stack: it cannot be cast (601.2c)', !me.castable(dm, 'hand'));
  t.running = true;
  t.active = op; op.cast(ohg, op.castable(ohg, 'hand')); t.active = me;
  check("only an opponent's creature spell on the stack: it cannot be cast", !me.castable(dm, 'hand'));
  me.cast(opt, me.castable(opt, 'hand'));
  check('only an instant of yours (and their creature) on the stack: it cannot be cast', !me.castable(dm, 'hand'));
  t.running = false; t.run(); me.flush(); op.flush();
  t.running = true;
  me.cast(kr, me.castable(kr, 'hand'));
  const info = me.castable(dm, 'hand');
  check('your creature spell on the stack: it can be cast', !!info);
  me.cast(dm, info);
  const dmItem = t.stack.find(x => x.obj === dm);
  check('it targets your Krenko spell as it is cast', !!dmItem && [...(dmItem.ctx.picked || new Map()).values()].flat().some(x => x && x.obj === kr), dmItem && [...dmItem.ctx.picked.values()].flat().map(x => x && (x.label || (x.obj && x.obj.def.name))));
  // resolve only Double Major: its copy goes on the stack above Krenko
  const top = t.stack.pop(); top.resolve(); me.flush();
  const copyItem = t.stack[t.stack.length - 1];
  check('the copy is a spell on the stack (above the original)', !!copyItem && copyItem.copy && copyItem.obj.def.name === 'Krenko, Mob Boss' && t.stack.some(x => x.obj === kr), t.stack.map(x => x.label || x.obj.def.name));
  t.running = false; t.run(); me.flush(); t.settle(); me.flush();
  const ks = me.bf.filter(o => o.def.name === 'Krenko, Mob Boss');
  check('the copy becomes a token; Krenko itself resolves too', ks.length === 2 && ks.filter(o => o.isToken).length === 1, ks.map(o => o.isToken));
  const tk = ks.find(o => o.isToken);
  check('the token copy is not legendary (both stay: no legend rule)', tk && !tk.def.isLegendary && !tk.def.supertypes.has('legendary'));
  check('the original keeps its supertype', ks.some(o => !o.isToken && o.def.isLegendary));
}
{
  // a nonlegendary creature spell: a plain token copy
  const { t, g, put } = pod([['Double Major', 'Hill Giant'], ['Memnite']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Mountain', 4); lands(me, put, 'Island', 3); lands(me, put, 'Forest', 3);
  const hg = put(me, 'Hill Giant', 'hand'), dm = put(me, 'Double Major', 'hand');
  t.running = true;
  me.cast(hg, me.castable(hg, 'hand')); me.cast(dm, me.castable(dm, 'hand'));
  t.running = false; t.run(); me.flush(); t.settle();
  const gs = me.bf.filter(o => o.def.name === 'Hill Giant');
  check('Hill Giant: the Giant and one token copy of it', gs.length === 2 && gs.filter(o => o.isToken).length === 1 && gs.every(o => pt(o) === '3/3'));
}

// ───────────────────────────── Twinning Staff ─────────────────────────────
console.log('Twinning Staff — "If you would copy a spell one or more times, instead copy it that many times plus an additional time. You may choose new targets for the additional copy. / {7}, {T}: Copy target instant or sorcery spell you control. You may choose new targets for the copy."');
{
  const { t, g, put } = pod([['Twinning Staff', 'Lightning Bolt', 'Double Major', 'Hill Giant'], ['Memnite']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Mountain', 8); lands(me, put, 'Swamp', 6); lands(me, put, 'Island', 3); lands(me, put, 'Forest', 3);
  const st = put(me, 'Twinning Staff');
  const rec = st.def.activated.find(r => /Copy target/.test(r.a.text));
  check('{7}, {T}: no instant or sorcery of yours on the stack: no activation (602.2b)', !me.activatable(st, rec));
  const b = put(me, 'Lightning Bolt', 'hand');
  const l0 = op.you.life;
  t.running = true;
  me.cast(b, me.castable(b, 'hand'));
  const info = me.activatable(st, rec);
  check('your Lightning Bolt on the stack: it can be activated', !!info);
  const run0 = t.run; t.run = () => {};
  me.activate(st, rec, info);
  t.run = run0;
  check('the Staff is tapped (cost)', st.tapped);
  t.running = false; t.run(); me.flush(); t.settle();
  check('copy of the Bolt, plus the additional one: 3 + 3 + 3 = 9 damage', l0 - op.you.life === 9, l0 - op.you.life);
  check('the log names the copies (×2)', logOf(me).some(l => /copy Lightning Bolt ×2/.test(l)));
  // the replacement on another copy effect: Double Major makes two token copies
  for (const o of me.bf) o.tapped = false;
  const hg = put(me, 'Hill Giant', 'hand'), dm = put(me, 'Double Major', 'hand');
  t.running = true; me.cast(hg, me.castable(hg, 'hand')); me.cast(dm, me.castable(dm, 'hand'));
  t.running = false; t.run(); me.flush(); t.settle();
  const gs = me.bf.filter(o => o.def.name === 'Hill Giant');
  check('with Double Major: "that many times plus an additional time" = two token copies', gs.length === 3 && gs.filter(o => o.isToken).length === 2, gs.map(o => o.isToken));
}
{
  // "You may choose new targets for the copy": the copies' targets are chosen anew (here: the opponent's creature)
  const { t, g, put } = pod([['Twinning Staff', 'Lightning Bolt'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Mountain', 10);
  const st = put(me, 'Twinning Staff'), giant = put(op, 'Hill Giant');
  const rec = st.def.activated.find(r => /Copy target/.test(r.a.text));
  const b = put(me, 'Lightning Bolt', 'hand');
  const l0 = op.you.life;
  t.running = true;
  me.pilot.chooseAnyTarget = () => ({ opp: me.opps.find(p => p.game === op) });   // the original: at the opponent
  me.cast(b, me.castable(b, 'hand'));
  let asked = 0;
  me.pilot.chooseAnyTarget = () => { asked++; return { obj: giant }; };
  me.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => { asked++; const l = legal ? legal() : c; return l.includes(giant) ? [giant] : l.slice(0, n); };
  const run0 = t.run; t.run = () => {};
  me.activate(st, rec, me.activatable(st, rec));
  t.run = run0;
  t.running = false; t.run(); me.flush(); op.flush(); t.settle();
  check('the copies chose a new target: the Giant dies', giant.zone === 'graveyard' && asked > 0, giant.zone);
  check('…and the original Bolt still hit the opponent', l0 - op.you.life >= 3, l0 - op.you.life);
}

// ───────────────────────────── Mosswort Bridge ─────────────────────────────
console.log('Mosswort Bridge — "Hideaway 4 (When this land enters, look at the top four cards of your library, exile one face down, then put the rest on the bottom in a random order.) / This land enters tapped. / {T}: Add {G}. / {G}, {T}: You may play the exiled card without paying its mana cost if creatures you control have total power 10 or greater."');
{
  const { t, g, put } = pod([['Mosswort Bridge', 'Craterhoof Behemoth', 'Hill Giant', 'Lightning Bolt', 'Sol Ring', 'Opt'], ['Memnite']]);
  const me = g[0];
  lands(me, put, 'Forest', 6);
  const top4 = ['Opt', 'Lightning Bolt', 'Sol Ring', 'Craterhoof Behemoth'];
  let hidePick = null, offered = null;
  me.pilot.chooseHideaway = (gg, top) => { offered = top.map(o => o.def.name); return top.find(o => o.def.name === 'Sol Ring'); };
  const mb = put(me, 'Mosswort Bridge', 'hand');
  stackTop(me.you.library, top4);
  const lib0 = me.you.library.length;
  me.move(mb, 'battlefield'); me.flush(); t.settle(); me.flush();
  check('it enters tapped', mb.tapped);
  check('hideaway 4: the top four cards are looked at', offered && offered.length === 4 && top4.every(n => offered.includes(n)), offered);
  const ring = me.you.exile.find(o => o.def.name === 'Sol Ring');
  check('one is exiled (face down, under the Bridge)', !!ring && mb.hidden === ring && me.you.library.length === lib0 - 1);
  const bottom3 = me.you.library.slice(-3).map(o => o.def.name).sort();
  check('the rest go to the bottom of the library', JSON.stringify(bottom3) === JSON.stringify(['Craterhoof Behemoth', 'Lightning Bolt', 'Opt']), bottom3);
  check('the data\'s extra "put the rest on the bottom" clause is not run again (still three at the bottom, none on top)', !top4.includes(me.you.library[0].def.name));
  mb.tapped = false;
  const mana = me.sources().some(s => s.obj === mb);
  check('{T}: Add {G} — it is a mana source', mana);
  const rec = mb.def.activated.find(r => /exiled card/.test(r.a.text));
  const hg = put(me, 'Hill Giant');
  let info = me.activatable(mb, rec);
  check('{G}, {T}: can be activated at total power 3', !!info);
  me.activate(mb, rec, info); me.flush(); t.run();
  check('…power under 10: nothing is played, the card stays exiled', ring.zone === 'exile' && mb.hidden === ring && mb.tapped);
  hg.counters = { '+1/+1': 7 }; mb.tapped = false;
  me.activate(mb, rec, me.activatable(mb, rec)); me.flush(); t.run();
  check('total power 10: Sol Ring is cast without paying its mana cost', ring.zone === 'battlefield' && logOf(me).some(l => /cast Sol Ring without paying its mana cost/.test(l)));
  check('…and the Bridge has nothing hidden any more', !mb.hidden);
}
{
  // a hidden land is played: it counts as the land for the turn (305.2a), and only with a land play left (305.2b)
  const { t, g, put } = pod([['Mosswort Bridge', 'Hill Giant', 'Forest x6'], ['Memnite']]);
  const me = g[0];
  me.pilot.chooseHideaway = (gg, top) => top.find(o => o.def.name === 'Forest');
  const mb = put(me, 'Mosswort Bridge', 'hand');
  stackTop(me.you.library, ['Forest']);
  me.move(mb, 'battlefield'); me.flush(); t.settle(); me.flush();
  const hid = mb.hidden;
  check('a land can be hidden', hid && hid.def.name === 'Forest' && hid.zone === 'exile');
  lands(me, put, 'Island', 1);
  const hg = put(me, 'Hill Giant'); hg.counters = { '+1/+1': 7 };
  me.you.landsPlayed = 1; mb.tapped = false;
  const rec = mb.def.activated.find(r => /exiled card/.test(r.a.text));
  me.pilot.payPlanHook = null;
  me.you.pool = ['G']; me.activate(mb, rec, me.activatable(mb, rec)); me.flush(); t.run();
  check('no land play left this turn: the land is not played (305.2b)', hid.zone === 'exile' && mb.hidden === hid);
  me.you.landsPlayed = 0; mb.tapped = false; me.you.pool = ['G'];
  me.activate(mb, rec, me.activatable(mb, rec)); me.flush(); t.run();
  check('a land play left: the Forest is played', hid.zone === 'battlefield' && me.you.landsPlayed === 1, hid.zone + ' ' + me.you.landsPlayed);
}
{
  // the Bridge leaves and comes back: a new object, it cannot play what the old one hid (400.7)
  const { t, g, put } = pod([['Mosswort Bridge', 'Sol Ring', 'Hill Giant'], ['Memnite']]);
  const me = g[0];
  me.pilot.chooseHideaway = (gg, top) => top.find(o => o.def.name === 'Sol Ring') || top[0];
  const mb = put(me, 'Mosswort Bridge', 'hand');
  stackTop(me.you.library, ['Sol Ring']);
  me.move(mb, 'battlefield'); me.flush(); t.settle(); me.flush();
  const ring = me.you.exile.find(o => o.def.name === 'Sol Ring');
  me.move(mb, 'hand'); me.flush();
  check('it leaves the battlefield: the hidden card stays in exile, no longer tied to it', ring && ring.zone === 'exile' && !mb.hidden);
  me.move(mb, 'battlefield'); me.flush(); t.settle(); me.flush();
  const hg = put(me, 'Hill Giant'); hg.counters = { '+1/+1': 7 };
  const hid2 = mb.hidden; mb.hidden = null; if (hid2) me.move(hid2, 'library');     // a Bridge with nothing exiled under it
  mb.tapped = false; me.you.pool = ['G'];
  const rec = mb.def.activated.find(r => /exiled card/.test(r.a.text));
  me.activate(mb, rec, me.activatable(mb, rec)); me.flush(); t.run();
  check('…a Bridge with nothing hidden: the ability does nothing (the old card is not played, no gap)', ring.zone === 'exile' && !skipsOf(me, 'Mosswort Bridge').length, skipsOf(me, 'Mosswort Bridge'));
}

// ───────────────────────────── Octomancer ─────────────────────────────
console.log('Octomancer — "Gift an Octopus (You may promise an opponent a gift as you cast this spell. If you do, when it enters, they create an 8/8 blue Octopus creature token.) / At the beginning of each end step, create a token that\'s a copy of target creature token that entered the battlefield this turn."');
for (const promise of [true, false]) {
  const { t, g, put } = pod([['Octomancer', 'Krenko, Mob Boss'], ['Memnite'], ['Memnite']]);
  const me = g[0], op = g[1], op2 = g[2];
  lands(me, put, 'Island', 4); lands(me, put, 'Forest', 4);
  op.you.life = 30; op2.you.life = 10;
  me.pilot.chooseGift = () => promise;
  const r = cast(t, me, put, 'Octomancer');
  me.pilot.chooseCreatures = fresh().chooseCreatures;
  const octos = [op, op2].flatMap(h => tokens(h).map(o => [h, o]));
  if (promise) {
    check('gift promised: the chosen opponent (AI: least life) creates an 8/8 blue Octopus creature token', octos.length === 1 && octos[0][0] === op2 && pt(octos[0][1]) === '8/8' && octos[0][1].def.colors.join('') === 'U' && op2.isCreature(octos[0][1]) && F.hasSub(op2, octos[0][1], 'octopus'), octos.map(([h, o]) => h.name + ' ' + o.def.name));
    check('…when it enters (a trigger), not as it is cast', logOf(me).some(l => /Octomancer triggers \(delayed\)/.test(l)));
    check('you get nothing from the gift', tokens(me).length === 0);
  } else check('no gift promised: nobody gets an Octopus', octos.length === 0 && tokens(me).length === 0);
  check('Octomancer is on the battlefield', !!r.info && r.o.zone === 'battlefield');
  if (!promise) continue;
  const octo = octos[0][1];
  endStep(t, me);
  const mine = tokens(me);
  check("your end step: a token copy of the opponent's Octopus (a token that entered this turn) for you", mine.length === 1 && mine[0].def.name === 'Octopus' && pt(mine[0]) === '8/8' && mine[0].def.colors.join('') === 'U', mine.map(o => o.def.name));
  check('…the target was chosen on the stack', logOf(me).some(l => /targeting P3's Octopus|targeting .*Octopus/.test(l)));
  endStep(t, op);
  check("an opponent's end step is another turn: it triggers, and no token entered this turn — no copy", tokens(me).length === 1, tokens(me).length);   // (house playtest A25: "this turn" is one player's turn, not the round)
  for (const x of t.games) { x.turn = 2; x.turnSeq = 2; x.turnKey = 'y2'; }
  const n0 = tokens(me).length;
  const kr = put(me, 'Krenko, Mob Boss');
  endStep(t, me);
  check('next turn: no creature token entered this turn — no copy (a nontoken creature that entered is not a legal target)', tokens(me).length === n0 && octo.zone === 'battlefield', tokens(me).length - n0);
}
{
  // the target chosen: the person picks among the tokens that entered this turn
  const { t, g, put } = pod([['Octomancer', 'Krenko, Mob Boss'], ['Memnite']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Island', 4); lands(me, put, 'Forest', 4);
  me.pilot.chooseGift = () => true;
  cast(t, me, put, 'Octomancer');
  let offered = null;
  me.pilot.chooseCreatures = (gg, c) => { offered = c.slice(); return c.slice(0, 1); };
  const old = put(op, 'Memnite');
  endStep(t, me);
  check('only creature tokens that entered this turn are offered (not a nontoken creature)', offered && offered.length === 1 && offered[0].def.name === 'Octopus', offered && offered.map(o => o.def.name));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
