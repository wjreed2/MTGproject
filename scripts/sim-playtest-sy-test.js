#!/usr/bin/env node
'use strict';
// engine2/sim (SY): the house Sythis, Harvest's Hand deck (sythis-enchantress), card by card. Each card that was "unproven" in the strict deck
// check is played here sentence by sentence through the kernel at a small table, asserting what its Oracle text says (no
// DB; `npm test`). Rows + CardIRs: scripts/fixtures/playtest-cards-sy.json (then playtest-cards.json for the rest).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const F = require('../engine2/sim/filter');
const fx = require('./fixtures/playtest-cards-sy.json').cards.concat(require('./fixtures/playtest-cards-vr.json').cards, require('./fixtures/playtest-cards.json').cards);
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

console.log('module: SY (Sythis house deck)');

// ───────────────────────────── Yenna, Redtooth Regent ─────────────────────────────
console.log('Yenna, Redtooth Regent — "{2}, {T}: Choose target enchantment you control that doesn\'t have the same name as another permanent you control. Create a token that\'s a copy of it, except it isn\'t legendary. If the token is an Aura, untap Yenna, then scry 2. Activate only as a sorcery."');
{
  const { t, g, put } = pod([['Yenna, Redtooth Regent', 'Rancor', 'Ghostly Prison', 'Llanowar Elves', "Sythis, Harvest's Hand", 'Sol Ring', 'Shock', 'Lightning Bolt', 'Counterspell'], ['Ghostly Prison', 'Memnite']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Forest', 8);
  const y = put(me, 'Yenna, Redtooth Regent'), elf = put(me, 'Llanowar Elves'), ring = put(me, 'Sol Ring');
  const ran = put(me, 'Rancor', 'hand'); me.move(ran, 'battlefield', { attachTo: elf }); me.flush();
  const opPrison = put(op, 'Ghostly Prison');
  let offered = null, pickT = null, scried = 0;
  me.pilot.chooseCreatures = (gg, c) => { offered = c.slice(); return c.filter(o => o === pickT); };
  me.pilot.chooseAuraHost = (gg, a) => (a.def.name === 'Rancor' ? elf : null);
  const kot = me.pilot.keepOnTop; me.pilot.keepOnTop = (gg, o) => { scried++; return true; };
  const yrec = y.def.activated[0];
  // sorcery speed
  me.phase = 'combat'; check('"Activate only as a sorcery": not during combat', !me.activatable(y, yrec)); me.phase = 'main1';
  t.stack.push({ kind: 'ability', g: op, src: opPrison, label: 'x', effs: [], ctx: {} });
  check('"Activate only as a sorcery": not while the stack is not empty', !me.activatable(y, yrec)); t.stack.pop();
  // Rancor (an Aura): the token is attached to a creature chosen as it enters; Yenna untaps; scry 2
  pickT = ran;
  const lib0 = me.you.library.slice(0, 2);
  let info = activate(t, me, y);
  check('it costs {2} and {T}', info && info.cost && info.cost.mv === 2);
  check('the targets offered are enchantments you control: Rancor (not Sol Ring, not the opponent\'s Ghostly Prison, not Yenna)', offered && offered.includes(ran) && !offered.includes(ring) && !offered.includes(opPrison) && !offered.includes(y), names(offered));
  const rt = tokens(me, 'Rancor');
  check('a token copy of Rancor is created', rt.length === 1);
  check('the Aura token enters attached to a creature its controller chose (303.4f): Llanowar Elves, which now has +4/+0 from two Rancors (1/1 → 5/1)', rt[0] && rt[0].attachedTo === elf && pt(elf) === '5/1' && me.hasKw(elf, 'trample'), pt(elf));
  check('"If the token is an Aura, untap Yenna"', !y.tapped);
  check('"then scry 2": two cards looked at, both kept on top in place', scried === 2 && me.you.library[0] === lib0[0] && me.you.library[1] === lib0[1], scried);
  check('nothing skipped', !skipsOf(me, 'Yenna, Redtooth Regent').length, skipsOf(me, 'Yenna, Redtooth Regent'));
  // "doesn't have the same name as another permanent you control": Rancor now has a twin, so it is no longer a legal target
  pickT = null; info = me.activatable(y, yrec);
  const gp = put(me, 'Ghostly Prison'); pickT = gp; scried = 0;
  activate(t, me, y);
  check('Rancor (now sharing its name with its token) is not offered any more; Ghostly Prison is (the opponent\'s Prison does not count: "you control")', offered && !offered.includes(ran) && !offered.some(o => o.def.name === 'Rancor') && offered.includes(gp), names(offered));
  check('a token copy of Ghostly Prison (not an Aura): Yenna stays tapped and there is no scry', tokens(me, 'Ghostly Prison').length === 1 && y.tapped && scried === 0, { tapped: y.tapped, scried });
  // "except it isn't legendary": a copy of Sythis (a legendary enchantment creature) survives the legend rule
  y.tapped = false; const sy = put(me, "Sythis, Harvest's Hand"); pickT = sy;
  activate(t, me, y); me.sba();
  const st = tokens(me, "Sythis, Harvest's Hand")[0];
  check('"except it isn\'t legendary": a copy of Sythis is not legendary, and both Sythis stay (no legend rule)', st && st.zone === 'battlefield' && sy.zone === 'battlefield' && !(st.def.supertypes && st.def.supertypes.has('legendary')), st && [...(st.def.supertypes || [])]);
  // an Aura copy with nothing it could enchant is not created (303.4f), and Yenna stays tapped
  const { t: t2, g: g2, put: put2 } = pod([['Yenna, Redtooth Regent', 'Rancor'], ['Memnite']]);
  const m2 = g2[0]; lands(m2, put2, 'Forest', 4);
  const y2 = put2(m2, 'Yenna, Redtooth Regent'), r2 = put2(m2, 'Rancor', 'hand'); m2.move(r2, 'battlefield', { attachTo: y2 }); m2.flush();
  m2.pilot.chooseCreatures = (gg, c) => c.filter(o => o === r2);
  m2.pilot.chooseAuraHost = () => null;
  activate(t2, m2, y2);
  check('with no creature its controller will (or can) enchant, the Rancor copy is not created and Yenna stays tapped', !tokens(m2, 'Rancor').length && y2.tapped, { n: tokens(m2, 'Rancor').length, tapped: y2.tapped });
  me.pilot.keepOnTop = kot;
}

// ───────────────────────────── Destiny Spinner ─────────────────────────────
console.log('Destiny Spinner — "Creature and enchantment spells you control can\'t be countered. {3}{G}: Target land you control becomes an X/X Elemental creature with trample and haste until end of turn, where X is the number of enchantments you control. It\'s still a land."');
{
  const { t, g, put } = pod([['Destiny Spinner', 'Ghostly Prison', 'Rancor'], ['Memnite']]);
  const me = g[0], op = g[1];
  const fs = lands(me, put, 'Forest', 6);
  const ds = put(me, 'Destiny Spinner'), gp = put(me, 'Ghostly Prison');
  const rec = ds.def.activated[0];
  const info = activate(t, me, ds);
  check('{3}{G}: it costs four mana, one of it green', info && info.cost && info.cost.mv === 4);
  const made = fs.filter(o => me.isCreature(o)), land = made[0];
  check('one target land you control becomes a creature (the AI\'s pick: a tapped basic)', made.length === 1, made.length);
  check('"an X/X …, where X is the number of enchantments you control" (Destiny Spinner + Ghostly Prison): 2/2', pt(land) === '2/2', pt(land));
  check('"with trample and haste"', me.hasKw(land, 'trample') && me.hasKw(land, 'haste'));
  check('an Elemental creature', F.hasSub(me, land, 'elemental'));
  check('"It\'s still a land"', land.def.isLand && me.isLandObj(land));
  check('nothing skipped', !skipsOf(me, 'Destiny Spinner').length, skipsOf(me, 'Destiny Spinner'));
  // X is counted on resolution: a third enchantment arriving later does not change it
  put(me, 'Rancor', 'hand'); 
  t.turnSeq++; for (const x of t.games) { x.turnKey = 'y2'; x.turnSeq = 2; x.turn = 2; }
  const tid0 = t.turnId(); t.turnId = () => tid0 + '+1';
  check('"until end of turn": next turn the Forest is no creature', !me.isCreature(land));
  // "Creature and enchantment spells you control can't be countered"
  const { t: t2, g: g2, put: put2 } = pod([['Destiny Spinner', 'Ghostly Prison', 'Llanowar Elves', 'Lightning Bolt'], ['Counterspell x3']]);
  const m2 = g2[0], o2 = g2[1]; lands(m2, put2, 'Forest', 3); lands(m2, put2, 'Plains', 3); lands(m2, put2, 'Mountain', 2); lands(o2, put2, 'Island', 6);
  put2(m2, 'Destiny Spinner');
  const counterOn = (name, kind) => {
    const card = put2(m2, name, 'hand'); m2.move(card, 'stack');
    const item = { kind: 'spell', g: m2, obj: card, label: name, ctx: {}, resolve: () => { m2.move(card, card.def.isPermanent ? 'battlefield' : 'graveyard'); } };
    t2.stack.push(item); t2.active = o2;
    const cs = put2(o2, 'Counterspell', 'hand'); const ci = o2.castable(cs, 'hand');
    if (ci) o2.cast(cs, ci, { aim: item }); o2.flush(); if (t2.run) t2.run();
    return card;
  };
  let c = counterOn('Ghostly Prison');
  check('an enchantment spell you control can\'t be countered: Counterspell resolves, Ghostly Prison still resolves onto the battlefield', c.zone === 'battlefield', c.zone);
  c = counterOn('Llanowar Elves');
  check('a creature spell you control can\'t be countered', c.zone === 'battlefield', c.zone);
  c = counterOn('Lightning Bolt');
  check('an instant (neither creature nor enchantment) can be countered', c.zone === 'graveyard' && !t2.stack.length && !logOf(m2).concat(logOf(o2)).slice(-3).some(l => /Lightning Bolt deals/.test(l)), logOf(o2).slice(-4));
}

// ───────────────────────────── Solitary Confinement ─────────────────────────────
console.log('Solitary Confinement — "At the beginning of your upkeep, sacrifice this enchantment unless you discard a card. Skip your draw step. You have shroud. Prevent all damage that would be dealt to you."');
{
  const { t, g, put } = pod([['Solitary Confinement', 'Llanowar Elves', 'Sol Ring', 'Mesa Enchantress', 'Flame of Anor'], ['Lightning Bolt x3', 'Shock', 'Hill Giant'], ['Memnite']]);
  const me = g[0], op = g[1], third = g[2];
  lands(op, put, 'Mountain', 4);
  const sc = put(me, 'Solitary Confinement');
  check('as a static: nothing skipped', !skipsOf(me, 'Solitary Confinement').length, skipsOf(me, 'Solitary Confinement'));
  // upkeep with a card in hand: the AI discards to keep it
  for (const o of me.you.hand.slice()) me.move(o, 'library');
  const elf = put(me, 'Llanowar Elves', 'hand');
  let asked = 0; const cu = me.pilot.chooseUnless, cd = me.pilot.chooseDiscard; me.pilot.chooseDiscard = function (gg, k) { asked = k; return cd.apply(this, arguments); };
  t.active = me; me.emit('upkeep'); me.flush(); t.settle(); me.flush();
  check('upkeep, one card in hand: the AI keeps it by discarding one card', asked === 1, asked);
  check('…the card is discarded and Solitary Confinement stays', elf.zone === 'graveyard' && sc.zone === 'battlefield', { elf: elf.zone, sc: sc.zone });
  // declining: sacrificed
  const ring = put(me, 'Sol Ring', 'hand');
  me.pilot.chooseUnless = (gg, ctx, w) => { asked = w; return false; };
  me.emit('upkeep'); me.flush(); t.settle(); me.flush();
  check('the person\'s seat is asked "discard a card" (chooseUnless with discard 1)', asked && asked.discard === 1, asked);
  check('declining to discard: it is sacrificed, the card stays in hand', sc.zone === 'graveyard' && ring.zone === 'hand', { sc: sc.zone, ring: ring.zone });
  // empty hand: sacrificed (cannot discard)
  const sc2 = put(me, 'Solitary Confinement'); delete me.pilot.chooseUnless;
  for (const o of me.you.hand.slice()) me.move(o, 'library');
  me.emit('upkeep'); me.flush(); t.settle(); me.flush();
  check('with no card in hand it can\'t be kept: sacrificed', sc2.zone === 'graveyard', sc2.zone);
  // Skip your draw step: a whole turn of its controller
  const sc3 = put(me, 'Solitary Confinement');
  const keep = put(me, 'Mesa Enchantress', 'hand');
  check('"You have shroud": an opponent can\'t target you (playerHexproof, targetable opponents)', me.playerShroud() && !op.targetableOpps().some(p => p.game === me), op.targetableOpps().map(p => p.game.name));
  // an opponent's Lightning Bolt goes at the other player, not you
  op.you.life = 40; third.you.life = 40;
  t.active = op; const r = cast(t, op, put, 'Lightning Bolt', null, { keepActive: true });
  check('an opponent\'s "any target" Lightning Bolt cannot be aimed at you: it hits someone else', me.you.life === 40 && (third.you.life < 40 || logOf(op).slice(-4).every(l => !/to P1\b/.test(l))), { me: me.you.life, third: third.you.life, log: logOf(op).slice(-3) });
  // your own "target player" choice: not yourself
  lands(me, put, 'Island', 2); lands(me, put, 'Mountain', 2);
  me.pilot.chooseModes = () => [0]; me.pilot.chooseTargetPlayer = () => ({ self: true });
  const libS = me.you.library.length;
  t.active = me; const fa = cast(t, me, put, 'Flame of Anor', null);
  check('you can\'t target yourself either (shroud, 702.18a): Flame of Anor\'s "Target player draws two cards" aimed at yourself is no legal choice: you draw nothing', fa.info && fa.drew === 0 && fa.o.zone === 'graveyard', { cast: !!fa.info, drew: fa.drew });
  delete me.pilot.chooseModes; delete me.pilot.chooseTargetPlayer;
  // Prevent all damage that would be dealt to you
  me.you.life = 20;
  op.damageOpp(op.opps.find(p => p.game === me), 5, { src: put(op, 'Shock', 'hand'), damage: true });
  check('"Prevent all damage that would be dealt to you": 5 damage from an opponent\'s source → life stays 20', me.you.life === 20, me.you.life);
  me.damageYou(3, put(me, 'Llanowar Elves', 'hand'));
  check('…and from a source of your own (all damage)', me.you.life === 20, me.you.life);
  // combat damage too
  const bears = put(op, 'Hill Giant');
  attackWith(t, op, [[bears, me]]);
  check('combat damage to you is prevented too (Hill Giant attacks you)', me.you.life === 20, me.you.life);
  // a whole turn: no draw
  const hand0 = me.you.hand.length, lib0 = me.you.library.length;
  t.active = me; me.flush();
  me.yourTurn(); t.settle(); me.flush();
  check('"Skip your draw step": its controller\'s turn draws nothing (one card discarded to keep it)', me.you.library.length === lib0 && logOf(me).some(l => /draw step skipped/.test(l)), { lib: lib0 + '→' + me.you.library.length, hand: hand0 + '→' + me.you.hand.length });
  check('nothing skipped', !skipsOf(me, 'Solitary Confinement').length, skipsOf(me, 'Solitary Confinement'));
  if (cu) me.pilot.chooseUnless = cu; me.pilot.chooseDiscard = cd;
}

// ───────────────────────────── Weaver of Harmony ─────────────────────────────
console.log('Weaver of Harmony — "Other enchantment creatures you control get +1/+1. {G}, {T}: Copy target activated or triggered ability you control from an enchantment source. You may choose new targets for the copy. (Mana abilities can\'t be targeted.)"');
{
  const { t, g, put } = pod([['Weaver of Harmony', "Sythis, Harvest's Hand", 'Seal of Cleansing', 'Ghostly Prison', 'Prodigal Sorcerer', 'Sanctum Weaver', 'Llanowar Elves'], ['Ghostly Prison', 'Sol Ring', 'Memnite']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Forest', 6);
  const wv = put(me, 'Weaver of Harmony'), sy = put(me, "Sythis, Harvest's Hand"), sw = put(me, 'Sanctum Weaver'), elf = put(me, 'Llanowar Elves');
  // static
  check('"Other enchantment creatures you control get +1/+1": Sythis 1/2 → 2/3, Sanctum Weaver 0/2 → 1/3', pt(sy) === '2/3' && pt(sw) === '1/3', [pt(sy), pt(sw)]);
  check('…not Weaver itself (2/2), nor a creature that is no enchantment (Llanowar Elves 1/1)', pt(wv) === '2/2' && pt(elf) === '1/1', [pt(wv), pt(elf)]);
  const opPrison = put(op, 'Ghostly Prison'), opRing = put(op, 'Sol Ring');
  // a triggered ability from an enchantment source: Sythis's cast trigger on the stack, copied in response
  const trig = (src, evt) => { const q = { src, rec: src.def.triggers[0], evt: evt || {} }; const ctx = me._triggerCtx(q); const it = { kind: 'ability', trigger: true, q, g: me, src, label: src.def.name, effs: q.rec.a.effects || [], ctx, resolve: () => me._resolveTrigger(q, ctx) }; t.stack.push(it); return it; };
  const gp = put(me, 'Ghostly Prison', 'hand');
  trig(sy, { obj: gp });
  me.you.life = 30; const hand0 = me.you.hand.length;
  let offered = null; me.pilot.chooseCopyAbility = (gg, items) => { offered = items.slice(); return items[0]; };
  const info = activate(t, me, wv);
  check('{G}, {T}: it costs {G} and taps Weaver', info && info.cost && info.cost.mv === 1 && wv.tapped);
  check('Sythis\'s triggered ability (an enchantment source) is copied: the copy and the original each give 1 life and a card (2 life, 2 cards)', me.you.life === 32 && me.you.hand.length === hand0 + 2 && !t.stack.length, { life: me.you.life, cards: me.you.hand.length - hand0 });
  check('nothing skipped', !skipsOf(me, 'Weaver of Harmony').length, skipsOf(me, 'Weaver of Harmony'));
  // an activated ability from an enchantment source, with a new target for the copy
  wv.tapped = false;
  const seal = put(me, 'Seal of Cleansing');
  me.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => { const l = legal ? legal() : c; return l.filter(o => o === opPrison).slice(0, 1); };
  me.pilot.chooseCreatures = me.pilot.chooseEnemyTargets;
  const sealRec = seal.def.activated[0]; const si = me.activatable(seal, sealRec);
  // put Seal's ability on the stack without resolving it, then Weaver's copy (new target: Sol Ring)
  // (Game#activate flushes, which runs the table: held, the ability stays on the stack for a response)
  const hold = fn => { const r0 = t.run; t.run = () => {}; try { fn(); } finally { t.run = r0; } };
  hold(() => { me.activate(seal, sealRec, si); });
  const sealItem = t.stack.find(x => x.src === seal);
  check('Seal of Cleansing (sacrificed: its ability on the stack, aimed at the opponent\'s Ghostly Prison)', !!sealItem && seal.zone === 'graveyard', { onStack: !!sealItem, z: seal.zone });
  me.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => { const l = legal ? legal() : c; return l.filter(o => o === opRing).slice(0, 1); };
  me.pilot.chooseCreatures = me.pilot.chooseEnemyTargets;
  const i2 = me.activatable(wv, wv.def.activated[0]); me.activate(wv, wv.def.activated[0], i2); me.flush(); t.run(); for (const x of t.games) x.flush();
  check('an activated ability from an enchantment source that has left the battlefield (Seal of Cleansing, sacrificed) is copied; "You may choose new targets for the copy": the copy destroys Sol Ring, the original Ghostly Prison', opRing.zone === 'graveyard' && opPrison.zone === 'graveyard', { ring: opRing.zone, prison: opPrison.zone });
  delete me.pilot.chooseEnemyTargets; delete me.pilot.chooseCreatures;
  // not a creature source: Prodigal Sorcerer's ping on the stack is no legal target
  wv.tapped = false;
  const ps = put(me, 'Prodigal Sorcerer');
  me.pilot.chooseAnyTarget = () => ({ opp: me.opps[0] });
  hold(() => { me.activate(ps, ps.def.activated[0], me.activatable(ps, ps.def.activated[0])); });
  delete me.pilot.chooseAnyTarget;
  const psItem = t.stack.find(x => x.src === ps);
  offered = null;
  const sy2 = put(me, 'Ghostly Prison', 'hand');
  trig(sy, { obj: sy2 }); trig(sy, { obj: sy2 });
  const i3 = me.activatable(wv, wv.def.activated[0]); hold(() => { me.activate(wv, wv.def.activated[0], i3); });
  const wvItem = t.stack[t.stack.length - 1];
  const aimed = wvItem && wvItem.ctx && wvItem.ctx.picked && [...wvItem.ctx.picked.values()].flat();
  check('an ability from a creature source that is no enchantment (Prodigal Sorcerer) is not a legal target; Sythis\'s trigger is', !!psItem && aimed && !aimed.includes(psItem) && aimed.some(x => x && x.src === sy), aimed && aimed.map(x => x && x.label));
  check('with two legal abilities on the stack (two Sythis triggers) the choice is offered (chooseCopyAbility): those two, not the Sorcerer\'s', offered && offered.length === 2 && offered.every(x => x.src === sy), offered && offered.map(x => x.label));
  t.run(); for (const x of t.games) x.flush();
  // a copy whose target has left the stack: nothing happens
  wv.tapped = false;
  const sy3 = put(me, 'Ghostly Prison', 'hand'); const ti = trig(sy, { obj: sy3 });
  const i4 = me.activatable(wv, wv.def.activated[0]); hold(() => { me.activate(wv, wv.def.activated[0], i4); });
  t.stack.splice(t.stack.indexOf(ti), 1);          // Sythis's trigger leaves the stack (countered)
  const life4 = me.you.life; t.run(); for (const x of t.games) x.flush();
  check('if the targeted ability has left the stack, the copy does nothing', me.you.life === life4, [life4, me.you.life]);
  delete me.pilot.chooseCopyAbility;
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
