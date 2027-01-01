'use strict';
// Three-seat table with scripted seats on the real engine (RF3, 11 Dec; adapted from the audit rig tools/audit/h.js).
// mk({ me: [...], op: [...], op2: [...] }, { ai, cards }) -> H: the person's seat is `me` unless ai: true (scripted answers in
// H.ans by question `what`, every question asked in H.asked), H.put / H.cast / H.activate / H.turn, H.skips() for gaps.
// opts.cards: the card rows (snapshot rows + IR) the decks are built from.
const path = require('path');
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
const SEATS = ['me', 'op', 'op2'];
console.info = () => {}; console.warn = () => {};
function mk(decks, opts) {
  opts = opts || {};
  const fx = opts.cards;
  const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no card row: ' + name); return c; };
  const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: Object.entries(['Grizzly Bears', 'Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].concat(names).reduce((m, n) => { const x = / x(\d+)$/.exec(n); const k = x ? n.slice(0, x.index) : n; m[k] = (m[k] || 0) + (x ? +x[1] : 1); return m; }, {})).map(([n, q]) => Object.assign({}, row(n), { qty: /^(Forest|Plains|Island|Swamp|Mountain)$/.test(n) ? 12 : q })) });
  const HS = { asked: [], ans: {}, aimObj: null, aimPlayer: null, resp: {}, scripts: {} };
  const nm = c => (c && c.def ? c.def.name : c && c.game ? 'player:' + c.game.name : c && c.self ? 'player:self' : typeof c === 'object' ? JSON.stringify(c, (k, v) => (v && v.def ? v.def.name : v && v.you ? 'G' : v)).slice(0, 60) : String(c));
  const pick = (q, d) => { HS.asked.push(q.what + ': ' + (q.text || '') + (q.cands ? ' [' + q.cands.map(nm).join(', ') + ']' : '')); if (!Object.prototype.hasOwnProperty.call(HS.ans, q.what)) return d; const v = HS.ans[q.what]; return v && Array.isArray(v.seq) ? (v.seq.length ? v.seq.shift() : d) : v; };   // t19: { seq: [...] } one answer per question
  const D = {
    ref: o => (o && o.def ? o.def.name : o), resolving: null,
    yesno: q => !!pick(q, q.dflt),
    askNumber: q => { const v = pick(q, q.dflt); return Math.max(q.min, Math.min(q.max, +v)); },
    ask: (q, map) => { const key = q.what || q.kind; HS.asked.push('ask ' + q.kind + '/' + (q.what || '') + ': ' + (q.text || '') + (q.options ? ' {' + q.options.map(o => o.text || o.name).join(' | ') + '}' : '')); const has = k => Object.prototype.hasOwnProperty.call(HS.ans, k); let v = has(key) ? HS.ans[key] : has(q.kind) ? HS.ans[q.kind] : null; if (v && Array.isArray(v.seq)) v = v.seq.length ? v.seq.shift() : null; /* t19: { seq: [a, b, …] } one answer per question */ if (v == null) return map(q.default); return map(q.kind === 'modes' ? { modes: [].concat(v) } : q.kind === 'yesno' ? { yes: !!v } : q.kind === 'number' || q.kind === 'x' ? { value: v } : { choose: [].concat(v) }); },
    opt: o => ({ name: o && o.def ? o.def.name : String(o) }), note: () => {}, S: null,
    pickOne: spec => { const v = pick({ what: spec.what || 'word', text: (spec.text || '') + ' {' + spec.options.join(' | ') + '}' }, null); if (v == null) return spec.dflt; const i = typeof v === 'number' ? v : spec.options.map(String).indexOf(String(v)); return i >= 0 ? i : spec.dflt; },
    choose: q => { const v = pick(q, null); if (HS.aimObj && q.cands.includes(HS.aimObj)) return [HS.aimObj]; if (v == null) return [].concat(q.dflt || []); return q.cands.filter(c => [].concat(v).some(x => x === (c.def ? c.def.name : c))); },
    chooseTargetPlayer: (g, ctx, e) => { const v = pick({ what: 'target_player' }, null); if (typeof v === 'string') return playerOf(g, v); return HS.aimPlayer || { opp: g.opps[0] }; },   // t26: ans.target_player 'seat' (or { seq: [...] })
    chooseAnyTarget: (g, ctx, w) => { const v = pick({ what: 'any_target', text: JSON.stringify(w && w.aim), cands: (w && w.cands) || undefined }, null); if (typeof v === 'string' && w && w.cands) { const o = w.cands.find(c => c && c.def && c.def.name === v); return o ? { obj: o } : null; } if (HS.aimObj) return { obj: HS.aimObj }; return HS.aimPlayer || null; },   // e2: ans.any_target a card name among w.cands
    chooseDamageTargets: (g, ctx, spec) => { const v = pick({ what: 'damage_targets', text: JSON.stringify(spec, (k, v) => (v && v.def ? v.def.name : v && v.you ? 'G' : v)).slice(0, 200) }, null);
      // T326: ans.damage_targets ['Hill Giant', …]: those candidates by card name (none answered: null, as before)
      if (v == null) return null; const want = [].concat(v); return (spec.cands || []).filter(c => c && c.obj && c.obj.def && want.includes(c.obj.def.name)); },
    chooseStack: list => { HS.asked.push('stack: [' + list.map(x => nm(x.it && (x.it.obj || x.it.src))) + ']'); const f = HS.stackPick; return f ? f(list) : list[list.length - 1] || null; },
    priority: (g, v) => (HS.resp.me ? HS.resp.me(g, v) : null),
    mainPhase: g => { const sc = HS.scripts.me; const f = sc && (g.phase === 'main1' ? sc.main1 : sc.main2); if (f) f(); },
    declareAttackers: g => { const sc = HS.scripts.me; if (!sc || !sc.attack || sc._atk) return []; sc._atk = true; const pairs = sc.attack.map(([a, d]) => [ref(a).o, g.opps.find(p => p.game === G(split1(d)[0]))]); g.attackPlan = new Map(pairs); const ws = sc.attack.filter(([, d]) => split1(d)[1]).map(([a, d]) => [ref(a).o, ref(d).o]); g.walkerPlan = new Map(ws); return pairs.map(x => x[0]); },   // (T326: 'op:<planeswalker>' attacks that planeswalker, as P.chooseAttackers)
    declareBlocks: (g, attackers) => { const m = new Map(); for (const sc of Object.values(HS.scripts)) for (const [b, a] of Object.entries((sc && sc.blocks) || {})) { const B = ref(b), A = ref(a); if (B.g === g && B.o && A.o) m.set(A.o, (m.get(A.o) || []).concat(B.o)); } return m; },
    orderTriggers: () => {}, ninjutsuStep: () => {},
  };
  const humanMe = !opts.ai;
  const seats = SEATS.map((s, i) => ({ deck: sim.loadDeck(deckOf(decks[s] || [])), name: s, pilot: humanMe && i === 0 ? makeHumanPilot(D) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(opts.seed || 5), trace: true });
  const H = HS; H.t = t; H.sim = sim; if (humanMe) t.games[0].isHuman = true;
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.you.drawnThisTurn = 1; }
  t.active = t.games[0]; t.round = 1;
  const G = H.G = s => t.games[SEATS.indexOf(s)];
  const seatOf = g => SEATS[t.games.indexOf(g)];
  for (const g of t.games) {
    if (humanMe && g === t.games[0]) continue;
    const P = g.pilot;
    P.mainPhase = gg => { const s = H.scripts[seatOf(gg)]; const f = s && (gg.phase === 'main1' ? s.main1 : s.main2); if (f) f(); };
    P.chooseAttackers = gg => { const s = H.scripts[seatOf(gg)]; if (!s || !s.attack || s._atk) return []; s._atk = true; const pairs = s.attack.map(([a, d]) => [ref(a).o, gg.opps.find(p => p.game === G(split1(d)[0]))]); gg.attackPlan = new Map(pairs); const ws = s.attack.filter(([, d]) => split1(d)[1]).map(([a, d]) => [ref(a).o, ref(d).o]); gg.walkerPlan = new Map(ws); return pairs.map(x => x[0]); };   // (T326: 'me:<planeswalker>' attacks that planeswalker)
    P.chooseDefender = (gg, a) => gg.attackPlan && gg.attackPlan.get(a);
    P.chooseBlocks = (gg, attackers) => { const m = new Map(); for (const s of Object.values(H.scripts)) for (const [b, a] of Object.entries((s && s.blocks) || {})) { const B = ref(b), A = ref(a); if (B.g === gg && B.o && A.o) m.set(A.o, (m.get(A.o) || []).concat(B.o)); } return m; };
    P.respond = (gg, v) => { const f = H.resp[seatOf(gg)]; return f ? f(gg, v) : null; };
  }
  const nameIs = (o, name) => { const nm = (o.def || o).name; return nm === name || nm.split(' // ')[0] === name || nm.split(' // ')[1] === name || (!!o.faceDown && !!o.faceDown.def && o.faceDown.def.name === name); };   // t41: a face-down permanent by its real name
  const split1 = s => { const i = s.indexOf(':'); return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 1)]; };   // T93: card names with a colon (Ultimate Magic: Holy)
  const ref = H.ref = s => { const [seat, rest] = split1(s), g = G(seat); const m = /#(\d+)$/.exec(rest), name = m ? rest.slice(0, m.index) : rest; return { g, o: g.bf.filter(o => nameIs(o, name))[m ? +m[1] - 1 : 0] || null }; };
  const settle = H.settle = () => { for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); } };
  H.find = (s, zones) => { const [seat, name] = split1(s), g = G(seat); return (zones || ['library', 'hand', 'command', 'graveyard', 'exile']).map(z => g.you[z].find(x => nameIs(x, name))).find(Boolean); };
  H.put = (s, zone, mo) => { const g = G(s.split(':')[0]); const ob = H.find(s); if (!ob) throw new Error('not in deck: ' + s); g.move(ob, zone || 'battlefield', mo); ob.sick = false; settle(); return ob; };
  const playerOf = (g, seat) => (G(seat) === g ? { self: true } : { opp: g.opps.find(p => p.game === G(seat)) });
  const aimPilot = H.aim = (g, aim) => {
    const P = g.pilot; H.aimObj = null; H.aimPlayer = null; if (!aim) return;
    if (/^player:/.test(aim)) H.aimPlayer = playerOf(g, aim.slice(7)); else H.aimObj = typeof aim === 'string' ? (ref(aim).o || H.find(aim)) : aim;
    if (humanMe && g === t.games[0]) return;
    // (z-10) an aimed player is also the one target of an "any target" damage (chooseDamageTargets), which may aim at a creature it kills
    if (/^player:/.test(aim)) { const p = playerOf(g, aim.slice(7)); P.chooseTargetPlayer = () => p; g.targetOpp = () => p.opp || g.opps[0]; P.chooseAnyTarget = undefined;
      if (!P._dmgT0) P._dmgT0 = P.chooseDamageTargets;
      P.chooseDamageTargets = (gg, ctx, spec) => { const hit = spec.n === 1 && (spec.cands || []).find(c => (p.self && c.self) || (p.opp && c.opp === p.opp)); return hit ? [hit] : P._dmgT0 ? P._dmgT0.call(P, gg, ctx, spec) : []; };
      return; }
    const o = typeof aim === 'string' ? (ref(aim).o || H.find(aim)) : aim;
    const one = c => (o && c.includes(o) ? [o] : c.slice(0, 1));
    // T166: one target of any kind ("deals 3 damage to any target": Lightning Bolt, Shock) goes through chooseDamageTargets,
    // where the AI keeps its aim at the player; an aimed permanent among the candidates is taken instead.
    if (!P._dmgT0) P._dmgT0 = P.chooseDamageTargets;
    P.chooseDamageTargets = (gg, ctx, spec) => { const hit = o && spec.n === 1 && (spec.cands || []).find(p => p.obj === o); return hit ? [hit] : P._dmgT0 ? P._dmgT0.call(P, gg, ctx, spec) : []; };
    P.chooseOwnTargets = (gg, c) => one(c); P.chooseEnemyTargets = (gg, c, n, why, legal) => one(legal ? legal() : c); P.chooseCreatures = (gg, c, n) => (o && c.includes(o) ? [o] : c.slice(0, n || 1));
  };
  // The acting seat is made the active one for the action and the first put back after it: to the harness this is all one turn, so
  // what entered "this turn" under the one turn id carries to the other ("entered this turn" compares the table's turn id).
  const turnOf = to => { const a = t.turnId(); t.active = to; const b = t.turnId(); if (a !== b) for (const h of t.games) for (const x of h.bf) if (x.enteredTid === a) x.enteredTid = b; };
  H.cast = (s, o) => {
    o = o || {}; const g = G(s.split(':')[0]); aimPilot(g, o.aim);
    if (o.modes) g.pilot.chooseModes = () => o.modes.slice();
    const ob = (o.from ? H.find(s, [o.from]) : null) || H.find(s, ['hand']) || H.put(s, 'hand');
    const was = t.active; if (!o.keepTurn) turnOf(g);
    const pool = o.pool || 'WUBRG'.split('').flatMap(c => Array(6).fill(c)).concat(['C', 'C']);
    if (!o.noMana) for (const m of pool) g.you.pool.push(m);
    const info = g.castable(ob, o.mode || 'hand');
    if (!info) { g.you.pool.length = 0; turnOf(was); return null; }
    if (o.x != null) info.x = o.x; if (o.kicked) info.kicks = 1;
    if (o.kickedWith) { info.kicks = o.kickedWith.length; info.kickedWith = o.kickedWith; }   // two kicker costs: which (read/keyword.js costs)
    g.cast(ob, info); if (!o.keepPool) g.you.pool.length = 0; if (!o.hold) settle(); if (!o.keepTurn) turnOf(was); return ob;
  };
  H.activate = (s, k, o) => {
    o = o || {}; const { g, o: ob } = ref(s); if (!ob) return 'not on battlefield'; aimPilot(g, o.aim);
    const was = t.active; if (!o.keepTurn) turnOf(g);
    if (o.loyalty) { const r = g.activateLoyalty(ob, ob.def.loyaltyAbilities[k || 0]); settle(); turnOf(was); return r === false ? null : true; }
    for (const m of (o.pool || [])) g.you.pool.push(m);
    const rec = ob.def.activated[k || 0]; const info = g.activatable(ob, rec, o.x);
    if (!info) { turnOf(was); return null; }
    if (o.x != null) info.x = o.x;
    g.activate(ob, rec, info); if (!o.keepPool) g.you.pool.length = 0; if (!o.hold) settle(); turnOf(was); return true;
  };
  // a full real turn for one seat: untap, upkeep, draw, main1 (script), combat (script), main2, end, cleanup
  H.turn = (seat, script, others) => { H.scripts = Object.assign({ [seat]: Object.assign({}, script) }, others || {}); t.round++; t.seatTurn(G(seat)); settle(); H.scripts = {}; };
  H.pt = s => { const { g, o } = ref(s); if (!o) return 'gone'; const h = o.home || g; const c = h.chars(o); return c.power + '/' + c.toughness; };
  H.kws = s => { const { g, o } = ref(s); return o ? [...(o.home || g).chars(o).keywords] : 'gone'; };
  H.ctr = (s, k) => { const { o } = ref(s); return o ? (o.counters && o.counters[k || '+1/+1']) || 0 : 'gone'; };
  H.z = (seat, zone) => G(seat).you[zone].map(o => o.def.name);
  H.bf = seat => G(seat).bf.map(o => o.def.name + (o.tapped ? '(T)' : ''));
  H.life = () => SEATS.map(s => s + '=' + G(s).you.life).join(' ');
  H.log = (re, n) => (t.log || []).map(l => l.text).filter(x => !re || re.test(x)).slice(-(n || 40));
  H.skips = () => t.games.flatMap((g, i) => [...(g.skips || new Map()).entries()].map(([k, v]) => SEATS[i] + ' ' + k + ': ' + [...v].join(' | ')));
  H.def = name => { for (const g of t.games) for (const z of ['library', 'hand', 'graveyard', 'exile', 'command']) { const o = g.you[z].find(x => nameIs(x, name)); if (o) return o.def; } for (const g of t.games) { const o = g.bf.find(x => nameIs(x, name)); if (o) return o.def; } };
  H.src = seat => G(seat).sources().map(s => (s.obj || s.o || s.src || {def:{name:'?'}}).def.name + ':' + JSON.stringify(s.units) + (s.input ? ' in' + s.input : ''));
  H.respondWith = (seat, card, o) => { let used = false; H.resp[seat] = (g, v) => { if (used || !v.top || v.top.g === g) return null; o = o || {}; aimPilot(g, o.aim); const ob = H.find(seat + ':' + card, ['hand']) || (g.move(H.find(seat + ':' + card), 'hand'), H.find(seat + ':' + card, ['hand'])); for (const m of 'WUBRG'.split('').flatMap(c => Array(4).fill(c))) g.you.pool.push(m); const info = g.castable(ob, 'hand'); used = true; if (!info) { H.asked.push('RESPONSE NOT CASTABLE: ' + card); g.you.pool.length = 0; return null; } return { obj: ob, info }; }; };
  return H;
}
module.exports = { mk, sim };
