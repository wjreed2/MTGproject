#!/usr/bin/env node
'use strict';
// Part test P8: restriction ("can't" and "only" effects). Table: scripts/fixtures/parts/restriction.json, one row per real card:
// its set-up and what the Oracle text and the Comprehensive Rules give. Card rows + IR: scripts/fixtures/parts/restriction-cards.json
// (no DB). The reading is engine2/sim/read/restriction.js (e.rd per effect, def.rdr per card); every row also checks that no
// restriction effect of its card is left unread, and what the reader says it binds and how long it lasts.
//
// A row: { v: variation, card, binds, dur, s: scenario, ...the scenario's own fields }. Seats are "me" (0), "op" (1), "op2" (2).
// Every scenario checks the rule on the seat it binds, that a seat it does not bind is free, that the person's seat is refused
// with a plain reason (Game#cantAttackWhy, Table#cantBlockWhy, legal.whyNotCast / whyNotAbility, the AI-free checks) and that
// the AI never tries it (its own pilot's choices).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RS = require('../engine2/sim/read/restriction');
const L = require('../engine2/live/legal');
const fx = require('./fixtures/parts/restriction-cards.json').cards;
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/restriction.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => {
  const qty = new Map();
  for (const n of ['Grizzly Bears', ...names, ...BASICS.map(b => b + ' x8')]) { const m = / x(\d+)$/.exec(n), nm = m ? n.slice(0, m.index) : n; qty.set(nm, Math.max(qty.get(nm) || 0, m ? +m[1] : 1) + (qty.has(nm) && !m ? 1 : 0)); }
  return { name: 'T', commander: 'Grizzly Bears', cards: [...qty].map(([n, q]) => Object.assign({}, row(n), { qty: q })) };
};
const SEATS = ['me', 'op', 'op2'];

function pod(decks) {
  const seats = decks.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: SEATS[i], pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 2; x.turnSeq = 2; x.turnKey = 'y2'; x.phase = 'main1'; x.you.drawnThisTurn = 1; x.combatsBegun = 0; }
  t.active = t.games[0]; t.round = 2;
  const G = s => t.games[SEATS.indexOf(s)];
  const nameIs = (o, name) => { const nm = (o.def || o).name; return nm === name || nm.split(' // ')[0] === name; };
  // put("me:Card", zone, { attach: "seat:Host", tapped, sick }) — a second copy with "#2"
  const put = (ref, zone, opt) => {
    const [seat, nm0] = ref.split(':'), g = G(seat), m = /#(\d+)$/.exec(nm0), name = m ? nm0.slice(0, m.index) : nm0;
    const ob = ['library', 'hand', 'command', 'graveyard', 'exile'].map(z => g.you[z].find(x => nameIs(x, name))).find(Boolean);
    if (!ob) throw new Error('not in deck: ' + ref);
    const mo = {}; if (opt && opt.attach) { const h = bf(opt.attach); mo.attachTo = h; }
    g.move(ob, zone || 'battlefield', mo);
    if (opt && opt.attach && (zone || 'battlefield') === 'battlefield') ob.attachedTo = bf(opt.attach);
    if ((zone || 'battlefield') === 'battlefield') { ob.sick = !!(opt && opt.sick); if (opt && opt.tapped) ob.tapped = true; }
    g.flush(); t.settle(); return ob;
  };
  const bf = ref => { const [seat, nm0] = ref.split(':'), g = G(seat), m = /#(\d+)$/.exec(nm0), name = m ? nm0.slice(0, m.index) : nm0; return g.bf.filter(o => nameIs(o, name))[m ? +m[1] - 1 : 0] || null; };
  for (const g of t.games) g.dirty();
  return { t, G, put, bf };
}
// The AI's own attack declaration for seat g this combat: the creatures it declared.
function aiAttack(t, g) {
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  t.active = g; g.extraCombats = 0; g.phase = 'combat';
  let declared = [];
  const c0 = g.pilot.chooseAttackers; g.pilot.chooseAttackers = (...a) => { const r = c0.apply(g.pilot, a); return r; };
  g.combatPhase(0);
  declared = attackedNow(g);
  g.flush(); t.settle(); g.phase = 'main2';
  return declared;
}
// What attacked this turn (Game#combatPhase clears g.combat at the end of combat).
const attackedNow = g => g.bf.filter(o => o.attackedKey === g.turnKey);
// ag attacks with `pairs` [[attacker, defenderGame]]; blocks are the defenders' pilots' (or `blocks` forced: Map attacker → [blockers]).
function attackWith(t, ag, pairs, blocks) {
  const pOf = h => ag.opps.find(p => p.game === h);
  if (blocks) for (const x of t.games) x.pilot.chooseBlocks = (dg, atts) => new Map([...blocks].filter(([a, bs]) => atts.includes(a) && bs.every(b => b.home === dg || dg.bf.includes(b))));
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  let fights = null; const d0 = t.declareBlocks.bind(t); t.declareBlocks = (g, asg) => { fights = d0(g, asg); return fights; };
  ag.combatPhase(0);
  t.declareBlocks = d0;
  ag.flush(); t.settle(); ag.phase = 'main2';
  return fights || new Map();
}
// The next turn of seat g (untap step and all): round + 1, g active.
function nextTurn(t, g) {
  t.cleanup(); t.round++; t._beginTurn(g); g.turn = t.round;
  const STOP = {}, ph = g._phase; g._phase = function (p) { if (p === 'upkeep') throw STOP; return ph.call(this, p); };
  try { g.yourTurn(false); } catch (e) { if (e !== STOP) throw e; } finally { g._phase = ph; }
  for (const x of t.games) x.phase = 'main1'; g.flush(); t.settle();
}
const cast = (t, g, o, mode, aim) => { const was = t.active; g.you.pool.push(...'WUBRGCCCCC'); g.dirty(); const info = g.castable(o, mode || 'hand'); if (!info) { g.you.pool.length = 0; return null; } if (aim) { g.pilot.chooseOwnTargets = () => [aim]; g.pilot.chooseCreatures = () => [aim]; } if (aim) g.pilot.chooseEnemyTargets = (h, c, n, why, legal) => [aim]; g.cast(o, info); g.flush(); t.run(); t.settle(); g.you.pool.length = 0; t.active = was; return info; };
const activate = (t, g, o, k, aim) => { if (typeof k === 'string') { const kk = k; k = o.def.activated.findIndex(x => (x.a.text || '').includes(kk)); if (k < 0) throw new Error('set-up: no ability "' + kk + '" on ' + o.def.name); } const rec = o.def.activated[k || 0]; g.you.pool.push(...'WUBRGCCCCC'); g.dirty(); const info = g.activatable(o, rec); if (!info) throw new Error('set-up: ' + o.def.name + ' ability ' + (k || 0) + ' not activatable: ' + L.whyNotAbility(g, o, rec)); if (aim) { g.pilot.chooseEnemyTargets = () => [aim]; g.pilot.chooseOwnTargets = () => [aim]; g.pilot.chooseCreatures = () => [aim]; } g.activate(o, rec, info); g.flush(); t.run(); t.settle(); g.you.pool.length = 0; return info; };
// Plenty of mana in g's pool while `f` runs: a refusal is then the restriction's, not the mana's.
const funded = (g, f) => { g.you.pool.push(...'WWUUBBRRGGCCCCCC'); g.dirty(); try { return f(); } finally { g.you.pool.length = 0; g.dirty(); } };
const skipsOf = (g, name) => [...((g.skips && g.skips.get(name)) || [])];

// Every restriction effect of the card: none unread; the reader's binds / duration as the row says.
function readCheck(tag, r) {
  const d = sim.loadDeck(deckOf([r.card])).unique.find(x => x.name === r.card || x.name.split(' // ')[0] === r.card);
  const rds = [];
  const walk = effs => { for (const e of effs || []) { if (!e) continue; if (e.op === 'restriction') rds.push(e.rd || {}); walk(e.sub); walk([].concat(e.then || [])); walk([].concat(e.else || [])); if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o)); } };
  for (const a of d.abilities || []) walk(a.effects);
  const un = rds.filter(x => x.unread);
  check(`${tag}no restriction wording of ${r.card} is unread`, !un.length, un.map(x => x.unread));
  if (r.rd) { const hit = rds.find(x => Object.keys(r.rd).every(k => JSON.stringify(x[k]) === JSON.stringify(r.rd[k]))); check(`${tag}read as ${JSON.stringify(r.rd)}`, !!hit, rds.map(x => ({ k: x.k, binds: x.binds, dur: x.dur, kws: x.kws, form: x.form }))); }
  if (r.rdr) { const rr = RS.rdr(d); check(`${tag}printed rules read as ${JSON.stringify(r.rdr)}`, Object.keys(r.rdr).every(k => JSON.stringify(rr[k]) === JSON.stringify(r.rdr[k])), Object.fromEntries(Object.keys(r.rdr).map(k => [k, rr[k]]))); }
}

// ── scenarios ────────────────────────────────────────────────────────────────────────────────────────────────────────
const S = {};
// A creature that can't attack: refused (plain reason), the AI never declares it; a creature the rule does not bind attacks.
S.cant_attack = (tag, r) => {
  const P = pod(r.decks); const { t, G, put, bf } = P;
  for (const p of r.puts || []) put(p.ref, p.zone, p);
  if (r.activate) activate(t, G(r.activate.split(':')[0]), bf(r.activate), r.k, r.aim && bf(r.aim));
  const sub = bf(r.subject), g = sub.home || G(r.subject.split(':')[0]);
  check(`${tag}${sub.def.name} can't attack: the person is told why`, !!g.cantAttackWhy(sub), g.cantAttackWhy(sub));
  if (r.free) { const f = bf(r.free), fg = f.home || G(r.free.split(':')[0]); check(`${tag}${f.def.name} (not bound) may attack`, !fg.cantAttackWhy(f), fg.cantAttackWhy(f)); }
  const dec = aiAttack(t, g);
  check(`${tag}the AI never declares ${sub.def.name}`, !dec.includes(sub), dec.map(o => o.def.name));
  if (r.after) { nextTurn(t, G(r.after)); sub.tapped = false; sub.sick = false; g.dirty(); check(`${tag}after ${r.dur === 'next_turn' ? 'that player\'s next turn begins' : 'the turn'}, ${sub.def.name} may attack again`, !g.cantAttackWhy(sub), g.cantAttackWhy(sub)); }
};
// A creature that can't block the attacker: Table#canBlock refuses it (plain reason for the person); a forced block is dropped.
S.cant_block = (tag, r) => {
  const P = pod(r.decks); const { t, G, put, bf } = P;
  for (const p of r.puts || []) put(p.ref, p.zone, p);
  if (r.activate) activate(t, G(r.activate.split(':')[0]), bf(r.activate), r.k, r.aim && bf(r.aim));
  if (r.castRef) { const [s, n] = r.castRef.split(':'); const o = put(r.castRef, 'hand'); cast(t, G(s), o, 'hand', r.aim && bf(r.aim)); }
  const att = bf(r.attacker), ag = att.home || G(r.attacker.split(':')[0]);
  const bl = bf(r.blocker), dg = bl.home || G(r.blocker.split(':')[0]);
  const why = t.cantBlockWhy(dg, bl, ag, att);
  check(`${tag}${bl.def.name} can't block ${att.def.name}${why}`, !t.canBlock(dg, bl, ag, att) && !!why, why);
  const fights = attackWith(t, ag, [[att, dg]], new Map([[att, [bl]]]));
  const got = fights.get(att);
  check(`${tag}a declared block by ${bl.def.name} is not allowed`, !got || !got.blockers.includes(bl), got && got.blockers.map(o => o.def.name));
  if (r.ok) { const ok = bf(r.ok), og = ok.home || G(r.ok.split(':')[0]); ok.tapped = false; ok.blocking = false; check(`${tag}${ok.def.name} (not bound) may block ${att.def.name}`, t.canBlock(og, ok, ag, att), t.cantBlockWhy(og, ok, ag, att)); }
};
// Must attack: the AI's declaration includes it, the person is told it must; one that is not bound stays free.
S.must_attack = (tag, r) => {
  const P = pod(r.decks); const { t, G, put, bf } = P;
  for (const p of r.puts || []) put(p.ref, p.zone, p);
  const g = G(r.seat || 'me');
  if (r.activate) { t.active = g; activate(t, G(r.activate.split(':')[0]), bf(r.activate), r.k); }
  if (r.combatTrigger) { t.active = g; g.phase = 'combat'; g.emit('begin_combat', {}); g.flush(); t.settle(); }
  const sub = r.subject === 'token' ? g.bf.filter(o => o.isToken && g.isCreature(o)).slice(-1)[0] : bf(r.subject);
  if (!sub) { check(`${tag}the creature that must attack is there`, false); return; }
  sub.sick = sub.isToken && !g.hasKw(sub, 'haste') ? sub.sick : false;
  check(`${tag}${sub.def.name} must attack (the person's declaration is refused without it)`, g.mustAttackNow(sub), null);
  // The AI pilot, left to itself, would keep it home: its forced attack still happens (Game#forceGoaded).
  g.pilot.chooseAttackers = () => [];
  t.active = g; g.extraCombats = 0; g.phase = 'combat';
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  if (!r.combatTrigger) g.combatPhase(0); else { g.combatPhase(0); }
  const dec = attackedNow(g);
  check(`${tag}${sub.def.name} attacks`, dec.includes(sub), dec.map(o => o.def.name));
  g.phase = 'main2';
  if (r.free) { const f = bf(r.free); check(`${tag}${f.def.name} (not bound) need not attack`, !g.mustAttackNow(f) && !dec.includes(f)); }
};
// Must block: blocks an attacker it can block even when its pilot declares no block; the person is refused without it.
S.must_block = (tag, r) => {
  const P = pod(r.decks); const { t, G, put, bf } = P;
  for (const p of r.puts || []) put(p.ref, p.zone, p);
  if (r.setup === 'energy') G(r.activate.split(':')[0]).you.energy = 3;
  if (r.activate) activate(t, G(r.activate.split(':')[0]), bf(r.activate), r.k, r.aim && bf(r.aim));
  if (r.castRef) { const o = put(r.castRef, 'hand'); if (!cast(t, G(r.castRef.split(':')[0]), o, 'hand', r.aim && bf(r.aim))) throw new Error('set-up: ' + o.def.name + ' not castable: ' + L.whyNotCast(G(r.castRef.split(':')[0]), o, 'hand')); }
  const bl = bf(r.blocker), dg = bl.home || G(r.blocker.split(':')[0]);
  check(`${tag}${bl.def.name} must block (the person's blocks are refused without it)`, dg.hasKw(bl, 'must_block'));
  const att = bf(r.attacker), ag = att.home || G(r.attacker.split(':')[0]);
  const fights = attackWith(t, ag, [[att, dg]], new Map());
  const got = fights.get(att);
  check(`${tag}${bl.def.name} blocks ${att.def.name} though no block was declared`, !!got && got.blockers.includes(bl), got && got.blockers.map(o => o.def.name));
};
// Blocked only by some: canBlock refuses the others (plain reason), allows the allowed ones; "by more than N" / "N or more" counts.
S.blocked_by = (tag, r) => {
  const P = pod(r.decks); const { t, G, put, bf } = P;
  for (const p of r.puts || []) put(p.ref, p.zone, p);
  if (r.activate) activate(t, G(r.activate.split(':')[0]), bf(r.activate), r.k, r.aim && bf(r.aim));
  const att = bf(r.attacker), ag = att.home || G(r.attacker.split(':')[0]);
  for (const n of r.cant || []) { const b = bf(n), dg = b.home || G(n.split(':')[0]); const why = t.cantBlockWhy(dg, b, ag, att); check(`${tag}${b.def.name} can't block ${att.def.name}${why}`, !t.canBlock(dg, b, ag, att) && !!why, why); }
  for (const n of r.can || []) { const b = bf(n), dg = b.home || G(n.split(':')[0]); check(`${tag}${b.def.name} may block ${att.def.name}`, t.canBlock(dg, b, ag, att), t.cantBlockWhy(dg, b, ag, att)); }
  if (r.cant && r.cant.length) { const b = bf(r.cant[0]), dg = b.home || G(r.cant[0].split(':')[0]); const f = attackWith(t, ag, [[att, dg]], new Map([[att, [b]]])); const got = f.get(att); check(`${tag}a declared block by ${b.def.name} is dropped`, !got || !got.blockers.includes(b)); }
  if (r.after) { nextTurn(t, G(r.after)); const b = bf(r.cant[0]), dg = b.home || G(r.cant[0].split(':')[0]); att.tapped = false; b.tapped = false; ag.dirty(); check(`${tag}next turn ${b.def.name} may block it again`, t.canBlock(dg, b, ag, att), t.cantBlockWhy(dg, b, ag, att)); }
};
// Doesn't untap: through the bound seat's untap step it stays tapped; an unbound permanent untaps.
S.untap = (tag, r) => {
  const P = pod(r.decks); const { t, G, put, bf } = P;
  for (const p of r.puts || []) put(p.ref, p.zone, p);
  if (r.fire) { const [s] = r.fire.split(':'), g = G(s), o = bf(r.fire); g.pilot.chooseEnemyTargets = () => [bf(r.subject)]; g.pilot.chooseCreatures = () => [bf(r.subject)]; g._ability(o, o.def.name, o.def.triggers[r.k || 0].a.effects, { src: o, trigger: true, abilityText: o.def.triggers[r.k || 0].a.text || '', evt: { obj: o } }); g.flush(); t.run(); t.settle(); }
  const sub = bf(r.subject), g = sub.home || G(r.subject.split(':')[0]);
  sub.tapped = true; if (r.free) bf(r.free).tapped = true;
  nextTurn(t, g);
  check(`${tag}${sub.def.name} stays tapped through ${g.name}'s untap step`, sub.tapped);
  if (r.free) check(`${tag}${bf(r.free).def.name} (not bound) untaps`, !bf(r.free).tapped);
  if (r.dur === 'next_untap') { sub.tapped = true; nextTurn(t, g); check(`${tag}it untaps in the untap step after that one`, !sub.tapped); }
};
// Can't cast: the bound seat is refused (plain reason, legal.whyNotCast), the AI's castable says no; an unbound seat or spell casts.
S.cant_cast = (tag, r) => {
  const P = pod(r.decks); const { t, G, put, bf } = P;
  for (const p of r.puts || []) put(p.ref, p.zone, p);
  if (r.activate) { const g = G(r.activate.split(':')[0]); t.active = g; activate(t, g, bf(r.activate), r.k); }
  if (r.castFirst) { const [s] = r.castFirst.split(':'); const g = G(s); t.active = r.activeSeat ? G(r.activeSeat) : g; const o = put(r.castFirst, 'hand'); check(`${tag}the first spell ${o.def.name} is cast`, !!cast(t, g, o)); }
  if (r.castRef) { const g = G(r.castRef.split(':')[0]); t.active = g; const o = put(r.castRef, 'hand'); cast(t, g, o); }
  t.active = r.activeSeat ? G(r.activeSeat) : t.active; for (const g of t.games) { g.phase = r.phase || 'main1'; g.dirty(); }
  for (const n of r.cant || []) { const [s] = n.split(':'), g = G(s), o = put(n, 'hand'); const why = funded(g, () => L.whyNotCast(g, o, 'hand')); check(`${tag}${s} can't cast ${o.def.name}: ${why}`, !funded(g, () => g.castable(o, 'hand')) && !!why && /can't cast|only/.test(why), why); }
  for (const n of r.can || []) { const [s] = n.split(':'), g = G(s), o = put(n, 'hand'); check(`${tag}${s} may cast ${o.def.name}`, !!funded(g, () => g.castable(o, 'hand')), funded(g, () => L.whyNotCast(g, o, 'hand'))); }
  if (r.after) { nextTurn(t, G(r.after)); for (const g of t.games) g.phase = 'main1'; t.active = G(r.afterActive || r.after); const n = r.cant[0], [s] = n.split(':'), g = G(s), o = g.you.hand.find(x => x.def.name === n.split(':')[1]); check(`${tag}later ${s} may cast ${o.def.name} again`, !!funded(g, () => g.castable(o, 'hand')), funded(g, () => L.whyNotCast(g, o, 'hand'))); }
};
// Can't activate: Game#activatable refuses (and its mana abilities are not mana sources); the person is told why; unbound ones work.
S.cant_activate = (tag, r) => {
  const P = pod(r.decks); const { t, G, put, bf } = P;
  for (const p of r.puts || []) put(p.ref, p.zone, p);
  if (r.activeSeat) t.active = G(r.activeSeat);
  for (const n of r.cant || []) {
    const o = bf(n), g = o.home || G(n.split(':')[0]);
    const isMana = !!(o.def.manaAbilities || []).length;
    const rec = isMana ? o.def.manaAbilities[0] : o.def.activated[0];
    const why = funded(g, () => L.whyNotAbility(g, o, rec));
    const refused = isMana ? !g.sources().some(s => s.obj === o) : !funded(g, () => g.activatable(o, rec));
    check(`${tag}${n.split(':')[0]} can't activate ${o.def.name}${isMana ? "'s mana ability" : ''}: ${why}`, refused && /can't activate|can't be activated/.test(why || ''), why);
  }
  for (const n of r.can || []) {
    const o = bf(n), g = o.home || G(n.split(':')[0]);
    const isMana = !!(o.def.manaAbilities || []).length;
    check(`${tag}${n.split(':')[0]} may activate ${o.def.name}${isMana ? "'s mana ability" : ''}`, isMana ? g.sources().some(s => s.obj === o) : !!funded(g, () => g.activatable(o, o.def.activated[0])), isMana ? 'not a mana source' : funded(g, () => L.whyNotAbility(g, o, o.def.activated[0])));
  }
};
// Can't gain life / draw: the bound seat gains / draws nothing; an unbound seat does.
S.no_gain = (tag, r) => {
  const P = pod(r.decks); const { t, G, put, bf } = P;
  for (const p of r.puts || []) put(p.ref, p.zone, p);
  if (r.activate) { const g = G(r.activate.split(':')[0]); t.active = g; activate(t, g, bf(r.activate), r.k); }
  for (const s of r.cant || []) { const g = G(s), l0 = g.you.life; g.gainLife(3); check(`${tag}${s} gains no life`, g.you.life === l0, g.you.life - l0); }
  for (const s of r.can || []) { const g = G(s), l0 = g.you.life; g.gainLife(3); check(`${tag}${s} gains 3 life`, g.you.life === l0 + 3, g.you.life - l0); }
  if (r.after) { nextTurn(t, G(r.after)); const g = G(r.cant[0]), l0 = g.you.life; g.gainLife(2); check(`${tag}next turn ${r.cant[0]} gains life again`, g.you.life === l0 + 2, { turn: t.turnId(), bans: (t.lifeBans || []).map(b => b.turn), lock: !!t.locked(g, 'no_lifegain'), frozen: g.lifeFrozen() }); }
};
S.no_draw = (tag, r) => {
  const P = pod(r.decks); const { t, G, put, bf } = P;
  for (const p of r.puts || []) put(p.ref, p.zone, p);
  for (const [s, n, want] of r.draws) { const g = G(s); g.you.drawnThisTurn = r.firstDone ? 1 : 0; g.phase = 'main1'; const h0 = g.you.hand.length; g.draw(n); check(`${tag}${s} asked to draw ${n} draws ${want}`, g.you.hand.length - h0 === want, g.you.hand.length - h0); }
};
// "You have no maximum hand size for the rest of the game / until your next turn" cast as a spell (402.2): at cleanup the caster
// keeps every card, another seat discards down to seven; r.after: after the caster's next turn begins, the limit is back for
// 'next_turn' and still gone for 'game'.
S.no_max_hand = (tag, r) => {
  const P = pod(r.decks); const { t, G, put } = P;
  for (const p of r.puts || []) put(p.ref, p.zone, p);
  const g = G(r.castRef.split(':')[0]), o = put(r.castRef, 'hand');
  // libN (T23, Enter the Infinite: "Draw cards equal to the number of cards in your library, then put a card from your hand on
  // top of your library"): the caster's library is cut to N cards first (the rest exiled), so the hand it gives is known: N - 1
  if (r.libN != null) { while (g.you.library.length > r.libN) { g.move(g.you.library[g.you.library.length - 1], 'exile'); } g.flush(); }
  const h0 = g.you.hand.length - 1;
  check(`${tag}${o.def.name} is cast`, !!cast(t, g, o));
  if (r.libN != null) { check(`${tag}it drew the whole library and put one back: hand ${h0 + r.libN - 1}, library 1`, g.you.hand.length === h0 + r.libN - 1 && g.you.library.length === 1, [g.you.hand.length, g.you.library.length]); }
  const fill = h => { if (h === g && r.libN != null) return; while (h.you.hand.length < 10 && h.you.library.length) { h.move(h.you.library[0], 'hand'); h.flush(); } };
  for (const s of ['me', 'op']) { const h = G(s); fill(h); const n = h.cleanupHand().length; const want = s === 'me' ? 0 : 3; check(`${tag}${s} with ${h.you.hand.length + n} cards discards ${want} at cleanup`, n === want, n); }
  if (r.after) {
    nextTurn(t, g); fill(g);
    const n = g.cleanupHand().length, want = r.dur === 'game' ? 0 : r.libN != null ? Math.max(0, h0 + r.libN - 1 - 7) : 3;   // (libN: N - 1 in hand; nextTurn stops at the upkeep, before the draw)
    check(`${tag}after ${g.name}'s next turn begins, 10 cards at cleanup discard ${want}`, n === want, n);
  }
};
// Enters tapped unless: the land enters tapped or untapped as the condition says; the person is asked to pay life.
S.enters_tapped = (tag, r) => {
  const P = pod(r.decks); const { t, G, put, bf } = P;
  for (const p of r.puts || []) put(p.ref, p.zone, p);
  for (const h of r.handCards || []) put(h, 'hand');
  const g = G('me'), o = g.you.library.find(x => x.def.name === r.card) || g.you.hand.find(x => x.def.name === r.card);
  if (r.life != null) g.you.life = r.life;
  if (r.person != null) { g.pilot.choosePayToUntap = (h, obj, n, ai) => { check(`${tag}the person is asked to pay ${n} life`, n === 2); return r.person; }; }
  const l0 = g.you.life;
  g.move(o, 'battlefield'); g.flush();
  check(`${tag}${r.card} enters ${r.tapped ? 'tapped' : 'untapped'}${r.why ? ' (' + r.why + ')' : ''}`, !!o.tapped === r.tapped, o.tapped);
  if (r.paid != null) check(`${tag}${r.paid} life paid`, l0 - g.you.life === r.paid, l0 - g.you.life);
};
// Can't be countered: a counterspell aimed at it does nothing; a spell it does not cover is countered.
S.uncounterable = (tag, r) => {
  const P = pod(r.decks); const { t, G, put, bf } = P;
  for (const p of r.puts || []) put(p.ref, p.zone, p);
  const g = G('me'), op = G('op');
  for (const [name, want] of r.spells) {
    const o = put('me:' + name, 'stack'); const item = { kind: 'spell', g, obj: o, label: name, ctx: {}, resolve() {} };
    t.stack.push(item);
    const did = t.counter(item, op);
    check(`${tag}${name} ${want ? 'is countered' : "can't be countered"}`, did === want, did);
    if (!did) t.stack.splice(t.stack.indexOf(item), 1);
  }
};
// Can't be the target of the opponents' spells or abilities: the AI's targets and the legal check leave it out; its controller may.
S.untargetable = (tag, r) => {
  const P = pod(r.decks); const { t, G, put, bf } = P;
  for (const p of r.puts || []) put(p.ref, p.zone, p);
  if (r.castRef) { const g = G(r.castRef.split(':')[0]); const o = put(r.castRef, 'hand'); if (!cast(t, g, o, 'hand', bf(r.subject))) throw new Error('set-up: ' + o.def.name + ' not castable: ' + L.whyNotCast(g, o, 'hand')); }
  const sub = bf(r.subject), h = sub.home || G(r.subject.split(':')[0]), op = G(r.opp);
  check(`${tag}${sub.def.name} has ${r.kw}`, h.hasKw(sub, r.kw));
  check(`${tag}the opponent's seat can't target ${sub.def.name}`, !L.targetable(op, sub));
  check(`${tag}its controller ${r.kw === 'shroud' ? "can't either (shroud)" : 'still may'}`, !!L.targetable(h, sub) === (r.kw !== 'shroud'));
  // The opponent's AI, with Lightning Bolt and only this creature and its controller to aim at, leaves the creature alone.
  t.active = op; for (const x of t.games) x.phase = 'main1';
  const bolt = put(r.opp + ':Lightning Bolt', 'hand'); const d0 = sub.damage || 0, l0 = h.you.life;
  const info = (op.you.pool.push(...'RRR'), op.castable(bolt, 'hand'));
  if (info) { op.cast(bolt, info); op.flush(); t.run(); t.settle(); }
  op.you.pool.length = 0;
  check(`${tag}the opponent's AI Lightning Bolt never hits ${sub.def.name}`, sub.zone === 'battlefield' && (sub.damage || 0) === d0, { bolt: !!info, life: l0 - h.you.life, dmg: sub.damage, zone: sub.zone });
};

// Printed rules a permanent sets (def.rdr), each played on its own card.
S.printed = (tag, r) => {
  const P = pod(r.decks); const { t, G, put, bf } = P;
  for (const p of r.puts || []) put(p.ref, p.zone, p);
  const g = G('me'), op = G('op');
  if (r.rule === 'no_counters') {
    const o = bf('me:' + r.card); g.putCounters(o, { '+1/+1': 2 });
    check(`${tag}no +1/+1 counters can be put on ${r.card}`, !((o.counters || {})['+1/+1']), o.counters);
    const b = bf('me:Grizzly Bears'); g.putCounters(b, { '+1/+1': 1 });
    check(`${tag}another creature still gets its counter`, (b.counters || {})['+1/+1'] === 1, b.counters);
  } else if (r.rule === 'crew_toughness') {
    const ox = bf('me:Giant Ox'), cop = bf("me:Smuggler's Copter");
    check(`${tag}Giant Ox (0/6) crews with 6, its toughness`, g.crewPower(ox) === g.chars(ox).toughness && g.crewPower(ox) === 6, g.crewPower(ox));
    check(`${tag}it crews Smuggler's Copter (crew 1) alone`, g.crew(cop, [ox]));
    check(`${tag}Grizzly Bears still crews with its power`, g.crewPower(bf('me:Grizzly Bears')) === 2);
  } else if (r.rule === 'no_transform') {
    const vm = bf('me:Village Messenger');
    check(`${tag}Village Messenger (a Human Werewolf) may transform`, g.transform(vm) && vm.def.name !== 'Village Messenger', vm.def.name);
    const back = vm.def.name;
    check(`${tag}${back} (a non-Human Werewolf) can't transform back`, !g.transform(vm) && vm.def.name === back, vm.def.name);
    g.move(bf('me:Immerwolf'), 'graveyard'); g.flush();
    check(`${tag}without Immerwolf it transforms back`, g.transform(vm) && vm.def.name === 'Village Messenger', vm.def.name);
  } else if (r.rule === 'def_attackers') {
    const ws = bf('me:Weathered Sentinels'); ws.sick = false; const pOp = g.opps.find(p => p.game === op);
    check(`${tag}it can't attack while no one attacked you last turn: ${g.cantAttackWhy(ws)}`, g.cantAttackWhy(ws) === 'it has defender', g.cantAttackWhy(ws));
    check(`${tag}…and the AI does not send it`, !aiAttack(t, g).includes(ws));
    // the opponent attacks this player on its turn; then on this player's turn the Sentinels may attack that opponent
    const hg = bf('op:Hill Giant'); hg.sick = false; for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
    nextTurn(t, op); attackWith(t, op, [[hg, g]], new Map());
    nextTurn(t, g); ws.sick = false;
    check(`${tag}after the opponent attacked you, it may attack: ${g.cantAttackWhy(ws)}`, !g.cantAttackWhy(ws) && g.mayAttackAt(ws, pOp), g.cantAttackWhy(ws));
    const op2 = G('op2'), p2 = g.opps.find(p => p.game === op2);
    check(`${tag}…but not a player who did not attack you`, !g.mayAttackAt(ws, p2));
  } else if (r.rule === 'extra_block') {
    // Iona's Blessing on Grizzly Bears (4/4): it blocks Raging Goblin and Goblin Piker; a third block is refused (509.1a).
    const bb = bf('me:Grizzly Bears'), rg = bf('op:Raging Goblin'), gp = bf('op:Goblin Piker'), hg = bf('op:Hill Giant'), cw = bf('me:Craw Wurm');
    for (const o of [rg, gp, hg]) o.sick = false;
    check(`${tag}the enchanted creature may block two attackers, an unenchanted one one`, t.blockCap(g, bb) === 2 && t.blockCap(g, cw) === 1, [t.blockCap(g, bb), t.blockCap(g, cw)]);
    const fights = attackWith(t, op, [[rg, g], [gp, g], [hg, g]], new Map([[rg, [bb]], [gp, [bb]], [hg, [bb]]]));
    const blocked = [rg, gp, hg].filter(a => fights.get(a) && fights.get(a).blockers.includes(bb)).map(a => a.def.name);
    check(`${tag}it blocks the first two attackers, not the third`, blocked.join() === 'Raging Goblin,Goblin Piker', blocked);
    check(`${tag}its 4 damage is divided: both blocked attackers die`, rg.zone === 'graveyard' && gp.zone === 'graveyard', [rg.zone, gp.zone]);
    check(`${tag}it takes 1 + 2 and survives`, bb.zone === 'battlefield' && bb.damage === 3, [bb.zone, bb.damage]);
  } else if (r.rule === 'exhaust_again') {
    const el = bf('me:Elvish Refueler'), rec = el.def.activated.find(x => /exhaust/i.test(x.a.text || ''));
    t.active = g;
    check(`${tag}its exhaust ability is activated once`, !!activate(t, g, el, el.def.activated.indexOf(rec)));
    check(`${tag}a second time this turn is refused`, !funded(g, () => g.activatable(el, rec)));
    nextTurn(t, op); t.active = op;
    check(`${tag}not on an opponent's turn`, !funded(g, () => g.activatable(el, rec)));
    nextTurn(t, g);
    check(`${tag}on your next turn it may be activated again`, !!funded(g, () => g.activatable(el, rec)));
    g.move(bf('me:Elvish Refueler'), 'graveyard'); g.flush();
  }
};
// A lock witness (PLAYBOOK "never saw this work"): the card plays its own ability by name. Elenda, the Dusk Rose: "Whenever
// another creature dies, put a +1/+1 counter on Elenda." (the check-land fix changed edgar-vampires' sparring games)
S.witness_dies_counter = (tag, r) => {
  const P = pod(r.decks); const { t, G, put, bf } = P;
  for (const p of r.puts || []) put(p.ref, p.zone, p);
  const el = bf(r.subject), g = el.home, victim = bf(r.dies), vg = victim.home;
  const c0 = (el.counters && el.counters['+1/+1']) || 0;
  vg.destroy ? vg.destroy(victim) : vg.move(victim, 'graveyard'); vg.flush(); t.run(); t.settle(); g.flush(); t.run(); t.settle();
  check(`${tag}${victim.def.name} died`, victim.zone === 'graveyard', victim.zone);
  check(`${tag}${el.def.name} got a +1/+1 counter`, ((el.counters && el.counters['+1/+1']) || 0) === c0 + 1, el.counters);
};
for (const r of table.rows) {
  const tag = `[${r.v}] ${r.card}: `;
  console.log(`${r.v} — ${r.card}${r.note ? ' (' + r.note + ')' : ''}`);
  // Every "seat:Card" a row names is in that seat's deck.
  r.decks = (r.decks || [[], []]).map(d => d.slice());
  const refs = JSON.stringify(r).match(/"(me|op|op2):[^"#]+/g) || [];
  if (r.s === 'enters_tapped' || r.s === 'printed') refs.push('"me:' + r.card);
  for (const [n] of r.spells || []) refs.push('"me:' + n);
  if (r.opp) refs.push('"' + r.opp + ':Lightning Bolt');
  for (const x of refs) { const [s, n] = x.slice(1).split(':'), i = SEATS.indexOf(s); while (r.decks.length <= i) r.decks.push([]); if (!r.decks[i].includes(n)) r.decks[i].push(n); }
  try { if (r.s.startsWith('witness')) { S[r.s](tag, r); continue; } readCheck(tag, r); if (S[r.s]) S[r.s](tag, r); else check(tag + 'scenario ' + r.s, false); }
  catch (e) { check(`${tag}runs`, false, e.stack.split('\n').slice(0, 3).join(' | ')); }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
