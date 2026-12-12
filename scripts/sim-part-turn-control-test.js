#!/usr/bin/env node
'use strict';
// Part test T42: turn control (CR 722), the gain_control form 'turn' ("You control target player during that player's next
// turn": Mindslaver, Sorin Markov, Emrakul, the Promised End, The Dominion Bracelet's granted ability), on a three-seat table.
// Each row: the controller (`by`) makes the effect target a seat (`target`); then the target's next turn is played. WHO is
// asserted from every pilot call the engine makes (each seat's pilot is wrapped; a call is logged as owner>seat.method):
//   - before that turn: nothing is controlled (the target's turn has not begun);
//   - during it: every decision for the target goes to the controller's pilot (the person's prompts when the controller is
//     the person's seat), none to the target's own; the third seat's decisions stay its own; the controller's stay its own;
//   - it ends with that turn: the target's next turn is its own again;
//   - extraAfter (Emrakul): "After that turn, that player takes an extra turn": the extra turn follows and is the target's own.
// Table: scripts/fixtures/parts/turn-control.json; card rows + IR: scripts/fixtures/parts/turn-control-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const table = require(path.join(__dirname, 'fixtures/parts/turn-control.json'));
const cards = require(path.join(__dirname, 'fixtures/parts', table.cards)).cards;
const SEATS = ['me', 'op', 'op2'];
const DECK = ['Mindslaver', 'Sorin Markov', 'Emrakul, the Promised End', 'The Dominion Bracelet', 'Hill Giant', 'Divination', 'Llanowar Elves', 'Worst Fears'];

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };

for (const r of table.rows) {
  const label = `${r.card} — ${r.variation}${r.ai ? ' (AI seats)' : ' (person on me)'}`;
  try {
    const H = mk({ me: DECK, op: DECK, op2: DECK }, { ai: !!r.ai, cards, seed: r.seed });
    const G = H.G, by = G(r.by), tg = G(r.target), third = G(SEATS.find(s => s !== r.by && s !== r.target));
    const seatOf = g => SEATS[H.t.games.indexOf(g)];
    const calls = [];
    for (const g of H.t.games) {
      const own = seatOf(g), P = g._pilot;
      g.pilot = new Proxy(P, { get(t, k) { const v = t[k]; if (typeof v !== 'function') return v; return function (...a) { calls.push({ own, seat: a[0] && a[0].you ? seatOf(a[0]) : null, k: String(k) }); return v.apply(t, a); }; } });
    }
    { const st = H.t.seatTurn.bind(H.t); H.t.seatTurn = g => { st(g); calls.push({ mark: 'end' }); }; }   // (the harness settles after it: not the turn)
    { const yt = tg.yourTurn.bind(tg); tg.yourTurn = extra => { calls.push({ mark: extra ? 'extra' : 'turn' }); return yt(extra); }; }
    for (const p of r.put || []) H.put(p);
    // the chosen player: the person is asked (target_player); an AI seat and "target opponent" on the harness seat are scripted
    H.ans.target_player = r.target;
    by.targetOpp = () => by.opps.find(p => p.game === tg);
    const aim = 'player:' + r.target;
    if (r.how === 'activate') check(label + ': activated', H.activate(r.by + ':' + r.card, r.k || 0, { aim, pool: r.pool }) === true);
    else if (r.how === 'loyalty') { H.ref(r.by + ':' + r.card).o.counters.loyalty = r.loyalty; check(label + ': activated', H.activate(r.by + ':' + r.card, r.k, { loyalty: true, aim }) === true); }
    else if (r.how === 'cast') check(label + ': cast', !!H.cast(r.by + ':' + r.card, { aim }));
    else if (r.how === 'granted') {
      const holder = H.put(r.by + ':' + r.holder), eq = H.put(r.by + ':' + r.card);
      eq.attachedTo = holder; by.dirty();
      for (let i = 0; i < r.lands - 1; i++) H.put(r.by + ':Island');
      const rec = by.grantedAbilities(holder)[0];
      check(label + ': the creature has the granted ability', !!rec);
      const pw = by.chars(holder).power;
      check(label + ': {15} less the creature\'s power (' + pw + '): one land short is not enough', !by.activatable(holder, rec), { lands: r.lands - 1, power: pw });
      H.put(r.by + ':Swamp');
      check(label + ': enough lands: activatable', !!by.activatable(holder, rec));
      { const was = H.t.active; H.t.active = tg; check(label + ': only as a sorcery (not in another player\'s turn)', !by.activatable(holder, rec)); H.t.active = was; }
      by.activate(holder, rec, by.activatable(holder, rec)); H.settle();
      check(label + ': every land paid', by.bf.filter(o => o.def.isLand && !o.tapped).length === 0, by.bf.filter(o => o.def.isLand && !o.tapped).length);
    }
    for (const [s, z] of Object.entries((r.expect && r.expect.zone) || {})) { const [seat, nm] = s.split(':'); const g = G(seat); const at = ['battlefield', 'graveyard', 'exile', 'hand', 'library'].find(zz => (zz === 'battlefield' ? g.bf : g.you[zz]).some(o => o.def.name === nm)); check(label + ': ' + s + ' in ' + z, at === z, at); }
    for (const [s, n] of Object.entries((r.expect && r.expect.loyaltyLeft) || {})) check(label + ': ' + s + ' loyalty ' + n, H.ref(s).o && H.ref(s).o.counters.loyalty === n);
    check(label + ': no turn is controlled yet', H.t.games.every(g => !g.turnCtl) && !!(H.t.turnCtlPending || []).find(c => c.target === tg && c.by === by));
    calls.length = 0;
    // the target's next turn; the person's main phase (when the person's pilot is asked for a seat) leaves a mark
    const meScript = { main1: () => calls.push({ mark: 'person main1 for ' + seatOf(H.t.active) }) };
    H.turn(r.target, {}, r.ai || r.target === 'me' ? {} : { me: meScript });
    const iT = calls.findIndex(c => c.mark === 'turn'), iX = calls.findIndex(c => c.mark === 'extra'), iE = calls.findIndex(c => c.mark === 'end');
    const turn = calls.slice(iT + 1, iX >= 0 ? iX : iE).filter(c => !c.mark), extra = iX >= 0 ? calls.slice(iX + 1, iE).filter(c => !c.mark) : [];
    const forT = turn.filter(c => c.seat === r.target);
    check(label + ': during the turn the controller decides for ' + r.target, forT.length > 0 && forT.every(c => c.own === r.by) && forT.some(c => c.k === 'mainPhase'), [...new Set(forT.map(c => c.own + '.' + c.k))]);
    check(label + ': ' + r.target + '\'s own pilot is not asked during it', !turn.some(c => c.own === r.target), [...new Set(turn.filter(c => c.own === r.target).map(c => c.seat + '.' + c.k))]);
    check(label + ': the third seat (' + seatOf(third) + ') decides for itself', turn.filter(c => c.seat === seatOf(third)).every(c => c.own === seatOf(third)) && !third.turnCtl);
    check(label + ': the controller still decides for itself', turn.filter(c => c.seat === r.by).every(c => c.own === r.by));
    if (!r.ai && r.by === 'me') check(label + ': the person\'s main phase ran for ' + r.target, calls.some(c => c.mark === 'person main1 for ' + r.target));
    check(label + ': it ends with that turn', !tg.turnCtl && !H.t.ctlNow && !(H.t.turnCtlPending || []).some(c => c.target === tg));
    if (r.extraAfter) {
      check(label + ': after that turn, an extra turn', iX > iT && H.log(/\(extra turn\)/).length > 0);
      check(label + ': the extra turn is ' + r.target + '\'s own', extra.filter(c => c.seat === r.target).length > 0 && extra.filter(c => c.seat === r.target).every(c => c.own === r.target), [...new Set(extra.map(c => c.own + '>' + c.seat + '.' + c.k))]);
    } else check(label + ': no extra turn', iX < 0);
    calls.length = 0;
    H.turn(r.target, {});
    const next = calls.slice(0, calls.findIndex(c => c.mark === 'end')).filter(c => !c.mark && c.seat === r.target);
    check(label + ': the turn after is ' + r.target + '\'s own', next.length > 0 && next.every(c => c.own === r.target), [...new Set(next.map(c => c.own + '.' + c.k))]);
    check(label + ': no gaps', H.skips().length === 0, H.skips());
  } catch (e) { check(label + ': threw', false, e.stack.split('\n').slice(0, 4).join(' | ')); }
}
console.log(`turn control (T42): ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
