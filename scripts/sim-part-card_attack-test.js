#!/usr/bin/env node
'use strict';
// Part test P44d: the card-level restrictions restriction:cant_attack, restriction:must_attack, restriction:must_block and
// restriction:cant_be_targeted (def.restrictions entries the data files on the card itself). The reading is
// engine2/sim/read/restriction.js atkCard / mustCard / mblkCard / tgtCard (r.rd.atk / must / mblk / tgt, fields only);
// Game#cardAttackWhy (each attacker / defending player), Game#attackAllBad (the whole declaration), Game#mustAttackNow /
// cardMust, Table#mustBlockNow / lures and effects.js cardTgtBlocks decide from those fields: for the AI's declaration
// (Game#combatPhase, Table#declareBlocks, target choice) and the person's (driver declareAttackers / declareBlocks show
// Game#cantAttackWhy / cardAttackWhy / attackAllBad and the lure / must-block words as the refusal).
// Table: scripts/fixtures/parts/card_attack.json; card rows + IR: scripts/fixtures/parts/card_attack-cards.json (no DB).
//
// A row: { v, card, k, form, unread?, how: 'read' | 'atk' | 'must' | 'block' | 'tgt',
//   me: [names] (seat 0's battlefield; seat 0 is active for 'atk' / 'must'), op: [names] (seat 1), op2: [names] (a third seat),
//   tap: [names], sick: [names], hand: N (seat 0's hand), opGy: N (seat 1's graveyard), opPoison: N, opMonarch: true,
//   attach: [aura/equipment, host], cast: 'creature' | 'noncreature' (seat 0 cast one this turn), hurt: true (an opponent was
//   dealt damage this turn), lastTurn: [names] (attacked during seat 0's last turn), attackedNow: [[name, 'op']] (already
//   attacked that seat this turn), extra: true (this is an extra turn), owner: [name, 'op'] (that seat owns it: stolen),
//   goad: [name, 'op'] (that seat goaded it)
//   'atk': at: 'op' | 'op2' + ok (may it attack that player); why (words the refusal must hold); ai: true (the AI, told to
//          attack with it there, does not; or does when ok); set: [names] + ok (is the declaration legal), aiOut / aiIn
//   'must': att: name + must (must it attack this combat) + attacks (does it end up attacking when the AI declares nothing)
//          + notAt: 'op' (it attacks someone else)
//   'block': att: name (seat 1 attacks seat 0 with it), must: [names] (seat 0's creatures that must block it) / none (no
//          requirement), blocks: [names] (the AI's declaration, with no blocks of its own, ends with these blocking it)
//   'tgt': by: name (seat 1's spell in hand or permanent with an ability: the source), mine: true (the source is seat 0's),
//          ok (can it target the card); cast: true (the AI casts the spell: the card is not hit)

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RS = require('../engine2/sim/read/restriction');
const EF = require('../engine2/sim/effects');
const fx = require('./fixtures/parts/card_attack-cards.json').cards;
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/card_attack.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const nm = n => String(n).replace(/ x\d+$/, '');
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names.map(nm), ...BASICS])].map(n => Object.assign({}, row(n), { qty: BASICS.includes(n) ? 8 : 4 })) });
const defOf = name => sim.loadDeck(deckOf([name])).unique.find(x => x.name === name || x.name.split(' // ')[0] === name);
const same = (o, n) => o.def.name === n || o.def.name.split(' // ')[0] === n;

function scene(r) {
  const lists = [[...(r.me || [])], [...(r.op || [])].concat(r.by && !r.mine ? [r.by] : [])];
  if (r.op2) lists.push([...r.op2]);
  if (r.by && r.mine) lists[0].push(r.by);
  const seats = lists.map((l, i) => ({ deck: sim.loadDeck(deckOf(l.concat(r.card))), name: ['me', 'op', 'op2'][i], pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 5; x.turnSeq = 5; x.turnKey = 'y5'; x.phase = 'main1'; x.you.drawnThisTurn = 1; }
  const G = t.games, [g, h] = G;
  t.active = r.how === 'block' ? h : g;
  const put = (S, name) => {
    const ob = ['library', 'hand', 'graveyard'].map(z => S.you[z].find(x => same(x, name))).find(Boolean);
    if (!ob) throw new Error('not in deck: ' + name);
    S.move(ob, 'battlefield'); S.flush(); ob.sick = false; ob.tapped = false; return ob;
  };
  const objs = [{}, {}, {}];
  // T344: a card that "enters under the control of an opponent of your choice" (Xantcha, Sleeper Agent; Game#move) is put onto the
  // battlefield by its owner, who chooses this seat: it is then ours to attack with and the owner's card, as the row says
  const underOpp = n => r.owner && r.owner[0] === n && !!(defOf(n).rdReps || {}).enterUnderOpp;
  (r.me || []).forEach(n => { if (!underOpp(n)) { objs[0][n] = put(g, nm(n)); return; }
    const S = G[{ op: 1, op2: 2 }[r.owner[1]]]; S.pilot.chooseNamedOpp = (_, ps) => ps.find(p => p.game === g);
    put(S, nm(n)); const o = g.bf.find(x => same(x, n)); if (o) { o.sick = false; o.tapped = false; } objs[0][n] = o; });
  (r.op || []).forEach(n => { objs[1][n] = put(h, nm(n)); });
  if (r.op2) r.op2.forEach(n => { objs[2][n] = put(G[2], nm(n)); });
  const find = n => objs[0][n] || objs[1][n] || objs[2][n] || G.map(S => S.bf.find(o => same(o, n))).find(Boolean);
  const seatOf = w => G[{ me: 0, op: 1, op2: 2 }[w]];
  const fill = (S, zone, n) => { while (S.you[zone].length > n) S.move(S.you[zone][0], 'library'); while (S.you[zone].length < n) { const c = S.you.library.find(x => !x.def.isLand) || S.you.library[0]; S.move(c, zone); } S.flush(); };
  if (r.hand != null) fill(g, 'hand', r.hand);
  if (r.opGy != null) fill(h, 'graveyard', r.opGy);
  if (r.opPoison) h.you.poison = r.opPoison;
  if (r.opMonarch) h.you.monarch = true;
  for (const n of r.tap || []) find(n).tapped = true;
  for (const n of r.sick || []) find(n).sick = true;
  if (r.attach) { const a = find(r.attach[0]), host = find(r.attach[1]); a.attachedTo = host; if (host.home !== a.home && a.def.isAura) a.pacifies = host; }
  if (r.cast) { g.you.spellsThisTurn = 1; if (r.cast === 'creature') g.you.creatureSpellsThisTurn = 1; g.you.castLog = [{ def: defOf(r.cast === 'creature' ? 'Hill Giant' : 'Giant Growth') }]; }
  if (r.hurt) { const o = h.you; o.hurtKey = g.dmgKey(); o.hurtN = 2; }
  for (const n of r.lastTurn || []) find(n).attackSeqs = [g.turnSeq - 1];
  for (const [n, w] of r.attackedNow || []) find(n).attackedAt = { turn: t.turnId(), seats: [seatOf(w).seat] };
  if (r.extra) g.extraTurnNow = true;
  if (r.owner) { const o = find(r.owner[0]); if (!o.stolen) o.stolen = { from: seatOf(r.owner[1]), card: o }; }
  if (r.goad) find(r.goad[0]).goad = { by: seatOf(r.goad[1]), forever: true };
  for (const S of G) S.dirty();
  return { t, g, h, G, find, seatOf };
}
const oppOf = (g, S) => g.opps.find(p => p.game === S);
// The AI's real combat, with its own choice replaced by `propose` (null: its own choice): who ends up attacking whom.
function aiCombat(g, propose) {
  if (propose) g.pilot.chooseAttackers = G => { G.attackPlan = new Map(propose.map(([o, p]) => [o, p])); G.walkerPlan = new Map(); return propose.map(x => x[0]); };
  const seen = new Map();
  const en = g.enlist; g.enlist = function (atts) { for (const o of atts) seen.set(o, this.attackPlan && this.attackPlan.get(o)); return en.call(this, atts); };
  g.combatPhase(0); if (process.env.TRACE_ONE) console.log(g.log.slice(-25).map(x => typeof x === 'string' ? x : x.text || JSON.stringify(x)).join('\n'));
  g.enlist = en;
  return seen;
}

function runRow(r) {
  const tag = `[${r.v}] ${r.card}${r.note ? ' (' + r.note + ')' : ''}: `;
  const d = defOf(r.card);
  if (r.form) {
    const rs = (d.restrictions || []).filter(x => x.kind === r.k).map(x => RS.cardRead(x, d));
    check(`${tag}read as ${r.form}`, rs.some(x => (x.form + (x.by ? ':' + x.by : '')) === r.form || x.form === r.form), rs.map(x => x.form + (x.by ? ':' + x.by : '')));
    check(`${tag}${r.unread ? 'left unread (a tail)' : 'no entry unread'}`, r.unread ? rs.some(x => x.unread) : rs.every(x => !x.unread), rs.map(x => x.unread));
  }
  if (r.how === 'read' || !r.how) return;
  const { t, g, h, G, find, seatOf } = scene(r);
  if (r.how === 'atk') {
    if (r.set) {
      const all = r.set.map(find), bad = g.attackAllBad(all);
      check(`${tag}${r.set.join(' + ')} attack: ${r.ok ? 'legal' : 'refused'}`, !bad === r.ok, bad && bad.why);
      if (!r.ok) check(`${tag}the person is told why: "${bad && bad.why}"`, !!bad && (!r.why || bad.why.toLowerCase().includes(r.why.toLowerCase())), bad && bad.why);
      if (r.aiOut || r.aiIn) {
        const p = oppOf(g, h), seen = aiCombat(g, all.map(o => [o, p])), names = [...seen.keys()].map(o => o.def.name.split(' // ')[0]);
        check(`${tag}the AI's declaration ends without ${(r.aiOut || []).join(', ') || 'nothing'}${r.aiIn ? ' and keeps ' + r.aiIn.join(', ') : ''}`, (r.aiOut || []).every(n => !names.includes(n)) && (r.aiIn || []).every(n => names.includes(n)), names);
      }
      return;
    }
    const o = find(r.att || r.card), S = seatOf(r.at || 'op'), p = oppOf(g, S);
    const ok = !g.cantAttackWhy(o) && g.mayAttackAt(o, p);
    const why = g.cantAttackWhy(o) || g.cardAttackWhy(o, p) || '';
    check(`${tag}${o.def.name} ${r.ok ? 'may' : "can't"} attack ${r.at || 'op'}${r.when ? ' ' + r.when : ''}`, ok === r.ok, { ok, why });
    if (!r.ok) check(`${tag}the person is told why: "${why}"`, !!why && (!r.why || why.toLowerCase().includes(r.why.toLowerCase())), why);
    if (r.ai !== false) {
      // The AI, told to attack that player with it: it never does when it can't (it goes at another player it may attack, or stays home).
      const seen = aiCombat(g, [[o, p]]), at = seen.get(o);
      if (r.ok) check(`${tag}the AI's attack on ${r.at || 'op'} with it stands`, seen.has(o) && at === p, seen.has(o) ? (at && at.game.name) : 'not attacking');
      else check(`${tag}the AI never attacks ${r.at || 'op'} with it`, !(seen.has(o) && at === p), seen.has(o) ? (at && at.game.name) : 'not attacking');
    }
    return;
  }
  if (r.how === 'must') {
    const o = find(r.att || r.card);
    check(`${tag}${o.def.name} ${r.must ? 'must' : 'need not'} attack this combat`, !!g.mustAttackNow(o) === !!r.must || (r.must && g.cardMust(o).length > 0 && !r.ifOther), g.mustAttackNow(o));
    const seen = aiCombat(g, r.with ? r.with.map(n => [find(n), oppOf(g, h)]) : []);
    check(`${tag}the AI, declaring ${r.with ? r.with.join(', ') : 'nothing'}, ends with ${o.def.name} ${r.attacks ? 'attacking' : 'not attacking'}`, seen.has(o) === !!r.attacks, [...seen.keys()].map(x => x.def.name));
    if (r.notAt && seen.has(o)) check(`${tag}it attacks a player other than ${r.notAt}`, seen.get(o) && seen.get(o).game !== seatOf(r.notAt), seen.get(o) && seen.get(o).game.name);
    if (r.at && seen.has(o)) check(`${tag}it attacks ${r.at}`, seen.get(o) && seen.get(o).game === seatOf(r.at), seen.get(o) && seen.get(o).game.name);
    return;
  }
  if (r.how === 'block') {
    const a = find(r.att); a.attacking = true;
    const opp = oppOf(h, g);
    for (const n of r.must || []) check(`${tag}${n} must block (the person is told so)`, t.mustBlockNow(g, find(n)) || t.lures(a).length > 0, null);
    for (const n of r.free || []) check(`${tag}${n} need not block`, !t.mustBlockNow(g, find(n)) && !t.lures(a).length, null);
    g.pilot.chooseBlocks = () => new Map();
    const out = t.declareBlocks(h, new Map([[a, opp]]));
    const bl = (out.get(a) ? out.get(a).blockers : []).map(b => b.def.name.split(' // ')[0]);
    check(`${tag}the AI declaring no blocks ends with ${(r.blocks || []).join(', ') || 'nothing'} blocking ${r.att}`, (r.blocks || []).length === bl.length && (r.blocks || []).every(n => bl.includes(n)) || (r.nBlocks != null && bl.length === r.nBlocks), bl);
    return;
  }
  if (r.how === 'canblock') {
    // A "can't attack or block if …" card: its cant_block half reads the same condition (Table#canBlock / cardBlockWhy)
    const b = find(r.card), a = find(r.att); a.attacking = true;
    const ok = t.canBlock(g, b, h, a);
    check(`${tag}${r.card} ${r.ok ? 'may' : "can't"} block ${r.att}`, ok === r.ok, t.cardBlockWhy(g, b, h, a));
    return;
  }
  if (r.how === 'tgt') {
    const x = find(r.card), S = r.mine ? g : h;
    let src = S.bf.find(o => same(o, r.by));
    if (!src) { src = S.you.hand.find(o => same(o, r.by)) || S.you.library.find(o => same(o, r.by)); S.move(src, 'stack'); S.flush(); }
    if (r.fought) x.foughtTurn = t.turnId();
    const ok = EF.legalTarget(S, x, { src });
    check(`${tag}${r.by} (${r.mine ? 'its controller' : 'an opponent'}) ${r.ok ? 'can' : "can't"} target ${r.card}`, ok === r.ok, ok);
    if (!r.ok && !r.mine) {
      // The AI, announcing this spell / ability (its real effects): it never picks the card (chosen() drops it, with a note).
      const effs = src.zone === 'stack' ? [].concat(...src.def.abilities.map(a => a.effects || [])) : [].concat(...src.def.activated.map(a => a.a.effects || []));
      const ctx = { announcing: true, picked: new Map(), announced: new Set(), src };
      EF.announce(S, effs, ctx);
      const picked = [].concat(...[...ctx.picked.values()]);
      check(`${tag}the AI announcing ${r.by} never picks ${r.card}`, !picked.includes(x), picked.map(o => (o.def && o.def.name) || o.name));
    }
  }
}

for (const r of table.rows) {
  try { runRow(r); } catch (e) { check(`[${r.v}] ${r.card}: ran`, false, e.stack.split('\n').slice(0, 4).join(' | ')); }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
