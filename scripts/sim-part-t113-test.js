#!/usr/bin/env node
'use strict';
// Part test T113 (12 Dec): battles in combat (CR 310). A Siege enters with an opponent of its controller chosen as its
// protector (310.11a / 310.8); creatures of any player but the protector may attack it (310.8b, 508.1b); the protector is the
// defending player (506.2) and only the protector's creatures may block (509.1a); combat damage removes defense counters
// (120.3h), trample assigns the rest to the battle (702.19c); at 0 defense the Siege is defeated (310.11b, T106: exiled and cast
// transformed); a battle whose protector left the game gets a new one (704.5w); an attack tax on attacking a player does not
// apply to an attack on a battle it protects; the AI attacks its own battle when what gets through defeats it; the person's
// seat (engine2/live/driver.js) is offered the battle as an attack target. Rows on the three-seat table of
// scripts/sim-seat-harness.js with the subject on me, op and op2 (A = the battle's controller, D = the next seat, E = the one
// after); every one of the 24 Invasion battles that T106 flagged is cast, attacked and defeated. Card rows:
// scripts/fixtures/parts/t113-cards.json.
const { mk, sim } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t113-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BATTLES = cards.filter(c => /^Battle/.test(c.row.type_line)).map(c => c.name);
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n));
const front = n => n.split(' // ')[0], back = n => n.split(' // ')[1];
let fails = 0, n = 0;
const role = (got, a, d, e) => got.replace(/\b(me|op2|op)\b/g, s => (s === a ? 'A' : s === d ? 'D' : 'E'));
function T(name, act, want, opts) {
  opts = opts || {};
  for (const a of opts.seats || S) {
    const d = NX[a], e = NX[d];
    let got;
    try {
      const H = mk({ me: ALL.concat(['Grizzly Bears x2']), op: ALL.concat(['Grizzly Bears x2']), op2: ALL.concat(['Grizzly Bears x2']) }, { ai: true, cards });
      got = role(String(act(H, a, d, e)), a, d, e);
      if (H.skips().length) got += ' SKIP ' + role(H.skips().join('; '), a, d, e);
    } catch (err) { got = 'ERR ' + (err.stack || err.message).split('\n').slice(0, 3).join(' '); }
    n++;
    if (got !== want) { fails++; console.log('FAIL ' + name + ' [' + a + ']\n  want: ' + want + '\n  got:  ' + got); }
  }
}
const seatOf = (H, g) => S.find(s => H.G(s) === g) || '?';
/** A casts battle `b` with seat `p` chosen as its protector (the controller's choice, Game#chooseProtectorFor). */
const siege = (H, a, b, p) => { H.G(a).pilot.chooseProtector = (g, o, opps) => opps.find(q => q.game === H.G(p)); H.cast(a + ':' + front(b)); return H.ref(a + ':' + front(b)).o; };
/** seat `s` attacks: [[attacker, 'seat' | 'battle:<seat>:<name>'], …] (the battle's protector is the defending player) */
const attack = (H, s, list, blocks) => {
  const g = H.G(s);
  g.pilot.chooseAttackers = gg => { if (gg._t113) return []; gg._t113 = true; gg.attackPlan = new Map(); gg.walkerPlan = new Map(); const out = [];
    for (const [an, to] of list) { const o = H.ref(s + ':' + an).o; const m = /^battle:(\w+):(.+)$/.exec(to);
      if (m) { const b = H.ref(m[1] + ':' + m[2]).o; const pick = gg.battlesToAttack().find(x => x.b === b); if (!pick) continue; gg.attackPlan.set(o, pick.p); gg.walkerPlan.set(o, b); }
      else gg.attackPlan.set(o, gg.opps.find(p => p.game === H.G(to)));
      out.push(o); }
    return out; };
  H.turn(s, {}, blocks ? Object.fromEntries(Object.keys(blocks).map(k => [k, { blocks: blocks[k] }])) : {});
  g._t113 = false;
};
const def = (H, s, nm) => { const o = H.ref(s + ':' + nm).o; return o ? 'def' + ((o.counters || {}).defense || 0) : 'gone'; };
const lifes = (H, a, d, e) => 'A=' + H.G(a).you.life + ' D=' + H.G(d).you.life + ' E=' + H.G(e).you.life;
const IZ = 'Invasion of Zendikar // Awakened Skyclave';

// ── the protector (310.11a, 310.8) ──
T('a Siege cast gets an opponent of its controller as protector; the AI picks the one with least to block', (H, a, d, e) => {
  H.put(d + ':Hill Giant');
  H.cast(a + ':Invasion of Zendikar'); const o = H.ref(a + ':Invasion of Zendikar').o;
  return 'protector ' + seatOf(H, o.protector) + ' ' + def(H, a, 'Invasion of Zendikar');
}, 'protector E def3');
T('who may attack it: its controller and the other opponent, never its protector (310.8b)', (H, a, d, e) => {
  const o = siege(H, a, IZ, d);
  const can = s => H.G(s).battlesToAttack().some(x => x.b === o && x.p.game === H.G(d));
  return 'A ' + can(a) + ' D ' + H.G(d).battlesToAttack().some(x => x.b === o) + ' E ' + can(e);
}, 'A true D false E true');

// ── combat damage and defeat ──
T('unblocked: damage removes defense counters, the protector loses no life; defeated at 0 it is exiled and cast transformed', (H, a, d, e) => {
  siege(H, a, IZ, d); H.put(a + ':Hill Giant');
  attack(H, a, [['Hill Giant', 'battle:' + a + ':Invasion of Zendikar']]);
  return def(H, a, 'Invasion of Zendikar') + ' ' + H.bf(a).filter(x => /Skyclave/.test(x)).join(',') + ' ' + lifes(H, a, d, e);
}, 'gone Awakened Skyclave A=40 D=40 E=40');
T('partial damage: the battle stays with its remaining defense', (H, a, d) => {
  siege(H, a, IZ, d); H.put(a + ':Savannah Lions');
  attack(H, a, [['Savannah Lions', 'battle:' + a + ':Invasion of Zendikar']]);
  return def(H, a, 'Invasion of Zendikar') + ' D=' + H.G(d).you.life;
}, 'def1 D=40');
T('the protector blocks with its own creature: no damage to the battle', (H, a, d) => {
  siege(H, a, IZ, d); H.put(a + ':Hill Giant'); H.put(d + ':Savannah Lions');
  attack(H, a, [['Hill Giant', 'battle:' + a + ':Invasion of Zendikar']], { [d]: { [d + ':Savannah Lions']: a + ':Hill Giant' } });
  return def(H, a, 'Invasion of Zendikar') + ' lions ' + (H.ref(d + ':Savannah Lions').o ? 'alive' : 'dead');
}, 'def3 lions dead');
T('a player who is not the protector can not block an attack on the battle', (H, a, d, e) => {
  siege(H, a, IZ, d); H.put(a + ':Hill Giant'); H.put(e + ':Savannah Lions');
  attack(H, a, [['Hill Giant', 'battle:' + a + ':Invasion of Zendikar']], { [e]: { [e + ':Savannah Lions']: a + ':Hill Giant' } });
  return def(H, a, 'Invasion of Zendikar') + ' lions ' + (H.ref(e + ':Savannah Lions').o ? 'alive' : 'dead');
}, 'gone lions alive');
T('trample over the protector\'s blocker: the rest goes to the battle (702.19c)', (H, a, d) => {
  siege(H, a, IZ, d); H.put(a + ':Colossal Dreadmaw'); H.put(d + ':Savannah Lions');
  H.G(d).pilot.chooseMay = () => true;
  attack(H, a, [['Colossal Dreadmaw', 'battle:' + a + ':Invasion of Zendikar']], { [d]: { [d + ':Savannah Lions']: a + ':Colossal Dreadmaw' } });
  return def(H, a, 'Invasion of Zendikar') + ' ' + H.bf(a).filter(x => /Skyclave/.test(x)).join(',') + ' D=' + H.G(d).you.life;
}, 'gone Awakened Skyclave D=40');
T('another opponent attacks the battle (not its controller): defense removed, nobody loses life', (H, a, d, e) => {
  siege(H, a, IZ, d); H.put(e + ':Savannah Lions');
  attack(H, e, [['Savannah Lions', 'battle:' + a + ':Invasion of Zendikar']]);
  return def(H, a, 'Invasion of Zendikar') + ' ' + lifes(H, a, d, e);
}, 'def1 A=40 D=40 E=40');
T('a battle that leaves combat is dealt no damage, and the protector none either (506.4)', (H, a, d) => {
  const o = siege(H, a, IZ, d); H.put(a + ':Hill Giant');
  H.resp[d] = (g, v) => { if (g._bounced || !H.G(a).combat || !H.G(a).walkerPlan || !H.G(a).walkerPlan.size) return null; g._bounced = true; H.G(a).move(o, 'hand'); return null; };
  attack(H, a, [['Hill Giant', 'battle:' + a + ':Invasion of Zendikar']]);
  return 'battle ' + o.zone + ' D=' + H.G(d).you.life;
}, 'battle hand D=40');
T('an attack tax on attacking the protector (Ghostly Prison) is not asked for an attack on the battle', (H, a, d) => {
  siege(H, a, IZ, d); H.put(a + ':Savannah Lions'); H.put(d + ':Ghostly Prison');
  attack(H, a, [['Savannah Lions', 'battle:' + a + ':Invasion of Zendikar']]);
  return def(H, a, 'Invasion of Zendikar');
}, 'def1');
T('...while an attack on that player still pays it (no mana: it stays home)', (H, a, d) => {
  H.put(a + ':Savannah Lions'); H.put(d + ':Ghostly Prison');
  attack(H, a, [['Savannah Lions', d]]);
  return 'D=' + H.G(d).you.life;
}, 'D=40');

// ── the protector leaves the game (704.5w) ──
T('the protector loses the game: the other opponent becomes the protector', (H, a, d, e) => {
  const o = siege(H, a, IZ, d);
  H.G(d).you.life = 0; H.settle(); H.G(a).sba(); H.settle();
  return 'protector ' + (o.protector ? seatOf(H, o.protector) : 'none') + ' ' + o.zone;
}, 'protector E battlefield');

// ── the AI attacks its battle when it can defeat it ──
T('AI: its own Siege at 3 defense, a 3/3 the protector cannot block: it attacks the battle and defeats it', (H, a, d) => {
  siege(H, a, IZ, d); H.put(a + ':Hill Giant'); H.put(d + ':Serra Angel'); H.ref(d + ':Serra Angel').o.tapped = true;
  for (const s of S) H.G(s).you.life = 40;
  const P = sim.makePilot({ interaction: 'fire' }); H.G(a).pilot.chooseAttackers = P.chooseAttackers; H.G(a).pilot.chooseMay = () => true;
  H.turn(a, {});
  return def(H, a, 'Invasion of Zendikar') + ' ' + H.bf(a).filter(x => /Skyclave/.test(x)).join(',');
}, 'gone Awakened Skyclave');
T('AI: the protector has an untapped blocker that stops the only attacker: it does not throw it at the battle', (H, a, d) => {
  siege(H, a, IZ, d); H.put(a + ':Hill Giant'); H.put(d + ':Colossal Dreadmaw');
  const P = sim.makePilot({ interaction: 'fire' }); const g = H.G(a);
  const atts = P.chooseAttackers(g);
  return 'at battle ' + atts.filter(x => g.walkerPlan && g.walkerPlan.get(x)).length;
}, 'at battle 0');

// Gaps of other parts that show while these play (each card stays out of verified for its own part, not for battles):
const GAPS = {
  'Invasion of Kylem': 'Warrior token: token ability: Whenever this token and at least one other creature token attack, put a +1/+1 counter on this token.',
};
// ── every battle T106 flagged: cast, attacked, defeated (the back face is cast) ──
for (const b of BATTLES) {
  T(front(b) + ': cast with its printed defense and a protector, attacked and defeated, ' + back(b) + ' cast', (H, a, d) => {
    const o = siege(H, a, b, d); if (!o) return 'not cast';
    const r = [def(H, a, front(b)) === 'def' + o.def.defense, 'prot ' + seatOf(H, o.protector)];
    o.counters.defense = 2;   // (the combat is the same at any defense: the attacker's damage is what is removed)
    H.put(a + ':Hill Giant'); H.G(a).pilot.chooseMay = () => true;
    attack(H, a, [['Hill Giant', 'battle:' + a + ':' + front(b)]]);
    const bk = back(b), here = S.find(s => H.G(s).bf.some(x => x.def.name === bk)) || ['graveyard', 'exile', 'hand'].find(z => H.G(a).you[z].some(x => x.def.name === bk || x.def.name === b)) || '?';
    r.push(o.zone === 'battlefield' && o.def.name !== bk ? 'still ' + def(H, a, front(b)) : 'back ' + here);
    return r.join(' ');
  }, 'true prot D back ' + (/Sorcery|Instant/.test(cards.find(c => c.name === b).row.type_line.split(' // ')[1]) ? 'graveyard' : 'A') + (GAPS[front(b)] ? ' SKIP A ' + GAPS[front(b)] : ''), { seats: ['me', 'op'] });
}

// T113: Ashen Reaper (Invasion of Azgol's back face): "At the beginning of your end step, if a permanent was put into a graveyard
// from the battlefield this turn, put a +1/+1 counter on this creature" (read/branch.js gy_bf, any permanent; was a gap in play)
T('Ashen Reaper: a permanent (a land) went to a graveyard this turn: +1/+1 counter at the end step; none on a quiet turn', (H, a, d) => {
  H.put(a + ':Invasion of Azgol'); const o = H.ref(a + ':Invasion of Azgol').o; const g = H.G(a); g.transform ? g.transform(o) : null; H.settle();
  const r = [o.def.name];
  H.turn(a, {}); r.push('quiet ' + ((o.counters || {})['+1/+1'] || 0));
  H.turn(a, { main1: () => { const f = H.ref(d + ':Forest').o || H.put(d + ':Forest'); H.G(d).move(f, 'graveyard'); } }); r.push('died ' + ((o.counters || {})['+1/+1'] || 0));
  return r.join(' ');
}, 'Ashen Reaper quiet 0 died 1');

// ── the lock (scripts/playtest-card-lock.js): battles judged by their own parts; a token made with an ability its maker cannot
// build (Invasion of Kylem's back face: the Warriors' "Whenever this token and at least one other creature token attack") is
// words:create_token before the token ever exists (it was a gap only in play)
T('lock: no battle has words:battle; Kylem\'s unbuildable token ability is words:create_token, Zendikar\'s plain land search is not', (H) => {
  const LK = require('./playtest-card-lock.js'), ps = nm => [...LK.partsOf(H.def(nm))];
  return BATTLES.filter(b => ps(front(b)).includes('words:battle')).length + ' ' + ps('Invasion of Kylem').includes('words:create_token') + ' ' + ps('Invasion of Zendikar').includes('words:create_token');
}, '0 true false', { seats: ['me'] });

// ── the person's seat (engine2/live/driver.js): the battle is offered and attacked ──
{
  const { playDirect } = require('../engine2/live/driver');
  const { emptyModel, applyOp } = require('../engine2/live/protocol');
  const row = (nm, q, cmd) => Object.assign({}, cards.find(c => c.name === nm || front(c.name) === nm), { qty: q || 1, commander: !!cmd });
  const deck = (xs, land) => ({ name: 't', commander: 'Grizzly Bears', cards: [row('Grizzly Bears', 1, true)].concat(xs.map(x => row(x)), [row(land, 60)]) });
  for (const want of ['battle', 'block']) {
    let offered = null, blockAsk = null;
    const A = { ops: [], prompts: [], model: emptyModel(), attach(s) { A.send = s; }, emit(op) { applyOp(A.model, op); A.ops.push(op); },
      ask(p) { A.prompts.push(p);
        if (p.kind === 'attackers' && !offered) { offered = p.defenders; const b = p.defenders.find(x => x.kind === 'battle'); return b ? { attacks: [{ card: p.attackers.find(x => /Hill Giant/.test(x.name)).key, target: b.key }] } : { attacks: [] }; }
        if (p.kind === 'blocks') { blockAsk = blockAsk || p; return { blocks: [] }; }
        return null; },
      next(ctx) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.att && want === 'battle') { A.att = true; return { type: 'attack' }; } return { type: ctx.kind === 'turn' ? 'pass' : 'done' }; } };
    let T0 = null;
    const stage = T => { const last = T.games[T.games.length - 1], setup = last.setup; last.setup = function () { setup.call(this);
      const g0 = T.games[0], g1 = T.games[1];
      const take = (g, nm) => { const o = g.you.library.find(x => front(x.def.name) === nm) || g.you.hand.find(x => front(x.def.name) === nm); g._remove(o); o.zone = 'battlefield'; g.you.battlefield.push(o); o.sick = false; return o; };
      if (want === 'battle') { const z = take(g0, 'Invasion of Zendikar'); z.counters = { defense: 3 }; z.protector = g1; take(g0, 'Hill Giant'); }
      else { const z = take(g1, 'Invasion of Zendikar'); z.counters = { defense: 3 }; z.protector = g0; take(g1, 'Hill Giant'); take(g1, 'Colossal Dreadmaw'); take(g0, 'Savannah Lions'); }
      for (const g of T.games) g.dirty(); }; };
    playDirect({ human: deck(['Invasion of Zendikar', 'Hill Giant', 'Savannah Lions'], 'Mountain'), opponents: [deck(['Invasion of Zendikar', 'Hill Giant', 'Colossal Dreadmaw', 'Savannah Lions'], 'Mountain')], seed: 11, humanSeat: 0, maxTurns: want === 'battle' ? 1 : 2,
      onTable: (t) => { T0 = t; stage(t); } }, A);
    n++;
    if (want === 'battle') {
      const z = [...T0.games[0].you.battlefield, ...T0.games[0].you.exile].find(o => /Zendikar/.test(o.def.name) || /Skyclave/.test(o.def.name));
      const op = A.ops.find(x => x.type === 'attack' && x.seat === 0);
      const ok = offered && offered.some(x => x.kind === 'battle' && x.defense === 3 && x.seat === 1) && op && op.attackers[0].target && op.attackers[0].target.kind === 'battle' && T0.games[1].you.life === 40 && z && !(z.zone === 'battlefield' && /Zendikar/.test(z.def.name));
      if (!ok) { fails++; console.log('FAIL person: battle offered and attacked', JSON.stringify({ offered, op: op && op.text, life: T0.games[1].you.life, z: z && z.def.name + ' ' + z.zone + ' ' + JSON.stringify(z.counters) })); }
    } else {
      // the AI attacks its own battle that the person protects: the person is asked to block it (as its protector)
      const ok = blockAsk && blockAsk.attackers.some(x => x.target && x.target.kind === 'battle' && x.target.seat === 0);
      if (!ok) { fails++; console.log('FAIL person: protector asked to block an attack on the battle', JSON.stringify(blockAsk && blockAsk.attackers)); }
    }
  }
}

console.log(`sim-part-t113: ${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
