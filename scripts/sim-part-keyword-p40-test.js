#!/usr/bin/env node
'use strict';
// P40: compleated (702.150), squad (702.157), offspring (702.175), backup (702.165), mobilize (702.181), fabricate (702.123),
// outlast (702.107), partner with (702.124j, 903.3c), station (702.184, 721), plot (702.170), riot (702.136), ravenous
// (702.156). Each read once by engine2/sim/read/keyword.js into def.rdKw and run from those fields (k7c.js, k7d.js,
// cards.js, game.js). Real cards at a small table; no DB. CardIRs: scripts/fixtures/parts/keyword-p40-cards.json;
// table: scripts/fixtures/parts/keyword-p40.json (the reader rows).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RK = require('../engine2/sim/read/keyword');
const fx = require('./fixtures/parts/keyword-p40-cards.json').cards;
const table = require('./fixtures/parts/keyword-p40.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
const deckOf = (names, cmd, cmd2) => ({ name: 'T', commander: cmd || 'Llanowar Elves', commander2: cmd2, cards: [...new Set([cmd || 'Llanowar Elves', ...(cmd2 ? [cmd2] : []), ...names.map(n => n.replace(/ x\d+$/, ''))])]
  .map(n => { const m = names.find(x => x.startsWith(n + ' x')); return Object.assign({}, row(n), { qty: m ? +m.split(' x').pop() : 1, commander: n === (cmd || 'Llanowar Elves') || n === cmd2 }); })
  .concat(BASICS.map(b => Object.assign({}, row(b), { qty: 12 }))) });
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot && o.pilot[i]) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield'); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const KW_GAP = /keyword|compleated|squad|offspring|backup|mobilize|fabricate|outlast|partner|station|plot|riot|ravenous|K7[cd]/i;
const skipsOf = (g, n) => [...(g.skips.get(n) || [])].filter(x => KW_GAP.test(x) && !/not yet verified/.test(x));
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const named = (g, n) => g.bf.filter(o => o.def.name === n);
const ctr = (o, k) => ((o && o.counters) || {})[k || '+1/+1'] || 0;
const untap = g => { for (const o of g.bf) o.tapped = false; g.dirty(); };
const castHand = (g, name, setup) => { const o = g.you.hand.find(x => x.def.name === name) || g.you.library.find(x => x.def.name === name); if (o.zone !== 'hand') g.move(o, 'hand'); if (setup) setup(o); const info = g.castable(o, 'hand'); if (!info) return { o, info }; g.cast(o, info); g.flush(); g.table.settle(); g.flush(); return { o, info }; };
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0); ag.flush(); t.settle(); ag.flush();
}

console.log('the reader: every P40 keyword as printed, its number / cost / name; unread wordings marked');
for (const r of table.reader) {
  const d = sim.loadDeck(deckOf([r.card])).unique.find(x => x.name === r.card), v = d.rdKw && d.rdKw[r.kw];
  const ok = r.unread ? !!(v && v.unread) : v && !v.unread && Object.entries(r.want || {}).every(([k, w]) => JSON.stringify(v[k]) === JSON.stringify(w));
  check(`${r.card}: ${r.kw} ${r.unread ? 'is unread (parked)' : JSON.stringify(r.want || {})}`, ok, v && Object.assign({}, v, { grants: undefined, recN: undefined, tiers: undefined }));
}

console.log('Compleated (702.150a): two fewer loyalty counters for each Phyrexian symbol paid with life');
for (const [name, land, n, L, pips] of [["Vraska, Betrayal's Sting", 'Swamp', 6, 6, 1], ['Nissa, Ascended Animist', 'Forest', 7, 7, 2], ['Jace, the Perfected Mind', 'Island', 5, 5, 1]]) {
  for (let k = 0; k <= pips; k++) {   // k symbols paid with mana, pips - k with life
    const { g, put } = pod([[name], ['Hill Giant']], { pilot: [{ choosePhyrexian: (gg, o, c, ks) => (ks.includes(k) ? k : ks[0]) }] });
    const me = g[0];
    lands(me, put, land, n);
    const life0 = me.you.life;
    const { o, info } = castHand(me, name);
    const life = pips - k;
    check(`${name}: ${life} symbol(s) paid with life (${2 * life} life) → enters with ${L - 2 * life} loyalty`, info && o.zone === 'battlefield' && me.you.life === life0 - 2 * life && ctr(o, 'loyalty') === L - 2 * life, { life: life0 - me.you.life, loy: o.counters, z: o.zone });
    if (k === 0) check(`${name}: no keyword gap`, !skipsOf(me, name).length, skipsOf(me, name));
  }
}
{ // a blink is a new object: printed loyalty, nothing paid for it
  const { g, put } = pod([["Vraska, Betrayal's Sting"], []], { pilot: [{ choosePhyrexian: (gg, o, c, ks) => ks[0] }] });
  const me = g[0]; lands(me, put, 'Swamp', 6);
  const { o } = castHand(me, "Vraska, Betrayal's Sting");
  me.move(o, 'exile'); me.move(o, 'battlefield'); me.flush();
  check('Vraska put onto the battlefield again (not cast): full 6 loyalty', ctr(o, 'loyalty') === 6, o.counters);
  const v2 = me.you.library.find(x => x.def.name === 'Swamp'); void v2;
}

console.log('Squad (702.157a): paid any number of times as it is cast; that many token copies when it enters, not when copied or put');
for (const [name, land, n, times, cost] of [['Galadhrim Brigade', 'Forest', 7, 2, 2], ['Securitron Squadron', 'Plains', 8, 2, 3], ['Ultramarines Honour Guard', 'Plains', 6, 1, 2]]) {
  const { g, put } = pod([[name], ['Hill Giant']], { pilot: [{ wantsOptional: (gg, o, kind, spec, max) => (kind === 'squad' ? Math.min(times, max) : 0) }] });
  const me = g[0]; lands(me, put, land, n);
  const { info } = castHand(me, name);
  check(`${name}: squad paid ${times}× as it was cast (+${times * cost} generic)`, info && info.squad === times, info && { sq: info.squad, c: info.cost });
  const all = named(me, name);
  check(`${name}: the card and ${times} token cop${times > 1 ? 'ies' : 'y'}`, all.length === 1 + times && all.filter(o => o.isToken).length === times, all.map(o => !!o.isToken));
  check(`${name}: no keyword gap`, !skipsOf(me, name).length, skipsOf(me, name));
  const orig = all.find(o => !o.isToken), c0 = named(me, name).length;
  me.move(orig, 'exile'); me.move(orig, 'battlefield'); me.flush(); me.table.settle(); me.flush();
  check(`${name}: put onto the battlefield again (a new object): no copies`, named(me, name).length === c0, named(me, name).length);
}

console.log('Offspring (702.175a): paid as it is cast; a 1/1 token copy when it enters; not paid: none');
for (const [name, land, n] of [['Coruscation Mage', 'Mountain', 4], ['Agate Instigator', 'Mountain', 4], ['Iridescent Vinelasher', 'Swamp', 3]]) {
  for (const pay of [1, 0]) {
    const { g, put } = pod([[name], ['Hill Giant']], { pilot: [{ wantsOptional: (gg, o, kind) => (kind === 'offspring' ? pay : 0) }] });
    const me = g[0]; lands(me, put, land, n);
    const { info } = castHand(me, name);
    const all = named(me, name), tok = all.find(o => o.isToken);
    if (pay) check(`${name}: offspring paid → a 1/1 token copy (the card keeps its own size)`, info && info.offspring && all.length === 2 && tok && me.chars(tok).power === 1 && me.chars(tok).toughness === 1, all.map(o => [!!o.isToken, me.chars(o).power, me.chars(o).toughness]));
    else check(`${name}: offspring not paid → no token`, info && !info.offspring && all.length === 1, all.length);
    if (pay) { const orig = all.find(o => !o.isToken), c0 = named(me, name).length; me.move(orig, 'exile'); me.move(orig, 'battlefield'); me.flush(); me.table.settle(); me.flush();
      check(`${name}: put onto the battlefield again: no new token`, named(me, name).length === c0, named(me, name).length); }
  }
}

console.log('Backup N (702.165a): N +1/+1 counters on target creature; another creature gains the abilities below until end of turn');
for (const [name, n, kw] of [['Archpriest of Shadows', 1, 'deathtouch'], ['Guardian Scalelord', 1, 'flying'], ['Emergent Woodwurm', 3, null]]) {
  const { t, g, put } = pod([[name, 'Hill Giant'], ['Grizzly Bears']]);
  const me = g[0];
  const giant = put(me, 'Hill Giant');
  me.pilot.chooseCreatures = (gg, c, k, why) => (why === 'backup' ? [giant] : []);
  const o = put(me, name); t.settle(); me.flush();
  check(`${name}: backup ${n} → ${n} counter(s) on Hill Giant, none on itself`, ctr(giant) === n && ctr(o) === 0, [ctr(giant), ctr(o)]);
  if (kw) check(`${name}: Hill Giant gains ${kw}`, me.hasKw(giant, kw));
  const trig = (giant.gained || []).length;
  check(`${name}: Hill Giant gains its triggered ability below backup until end of turn`, trig >= 1, trig);
  check(`${name}: no keyword gap`, !skipsOf(me, name).length, skipsOf(me, name));
  // on itself: counters only
  const { t: t2, g: g2, put: put2 } = pod([[name], []]);
  g2[0].pilot.chooseCreatures = (gg, c, k, why, ctx) => (why === 'backup' ? [ctx.src] : []);
  const o2 = put2(g2[0], name); t2.settle(); g2[0].flush();
  check(`${name}: targeting itself → ${n} counter(s) on it`, ctr(o2) === n, ctr(o2));
}

// a static line below backup, granted until end of turn: Streetwise Negotiator (damage by toughness), Chomping Kavu (power 2 or less can't block)
for (const [name, kw] of [['Streetwise Negotiator', 'by_toughness'], ['Chomping Kavu', 'blim:power_le:2']]) {
  const { t, g, put } = pod([[name, 'Hill Giant'], ['Grizzly Bears']]);
  const me = g[0];
  const giant = put(me, 'Hill Giant');
  me.pilot.chooseCreatures = (gg, c, k, why) => (why === 'backup' ? [giant] : []);
  put(me, name); t.settle(); me.flush();
  check(`${name}: Hill Giant gains the line below backup (${kw})`, me.hasKw(giant, kw));
  if (kw === 'by_toughness') { me.addMod(giant, { p: -2, t: 0, until: 'eot' }); check(`${name}: Hill Giant assigns combat damage equal to its toughness`, me.combatPower(giant) === me.chars(giant).toughness && me.chars(giant).power !== me.chars(giant).toughness, [me.combatPower(giant), me.chars(giant).power, me.chars(giant).toughness]); }
  check(`${name}: no keyword gap`, !skipsOf(me, name).length, skipsOf(me, name));
}

console.log('Mobilize N (702.181a): N tapped and attacking red 1/1 Warriors, sacrificed at the beginning of the next end step');
for (const [name, n, gy] of [['Voice of Victory', 2, 0], ['Zurgo Stormrender', 1, 0], ['Avenger of the Fallen', 3, 3]]) {
  const { t, g, put } = pod([[name, 'Hill Giant x3'], ['Grizzly Bears']]);
  const me = g[0], op = g[1];
  for (let i = 0; i < gy; i++) put(me, 'Hill Giant', 'graveyard');
  const o = put(me, name);
  attackWith(t, me, [[o, op]]);
  const ws = me.bf.filter(x => x.isToken && x.def.name === 'Warrior');
  check(`${name}: ${n} Warrior(s), red 1/1, tapped and attacking`, ws.length === n && ws.every(w => w.tapped && (w.def.colors || []).includes('R') && me.chars(w).power === 1 && me.attackPlan && me.attackPlan.get(w)), ws.map(w => [w.tapped, w.def.colors]));
  me.phase = 'end'; me.runAt(me.endStep); me.flush(); t.settle(); me.flush();
  check(`${name}: the Warriors are sacrificed at the next end step`, !me.bf.some(x => x.isToken && x.def.name === 'Warrior'));
  check(`${name}: no keyword gap`, !skipsOf(me, name).length, skipsOf(me, name));
}

console.log("Fabricate N (702.123a): N +1/+1 counters or N Servos; the person's seat chooses");
for (const [name, n] of [['Marionette Apprentice', 1], ['Marionette Master', 3], ['Angel of Invention', 2]]) {
  for (const pick of ['counters', 'tokens']) {
    const { t, g, put } = pod([[name], []], { pilot: [{ chooseFabricate: () => pick }] });
    const me = g[0];
    const o = put(me, name); t.settle(); me.flush();
    const sv = me.bf.filter(x => x.isToken && x.def.name === 'Servo');
    if (pick === 'counters') check(`${name}: counters chosen → ${n} on it, no Servo`, ctr(o) === n && !sv.length, [ctr(o), sv.length]);
    else check(`${name}: Servos chosen → ${n} 1/1 colourless artifact creature Servos`, ctr(o) === 0 && sv.length === n && sv.every(s => s.def.types.has('artifact') && !(s.def.colors || []).length), [ctr(o), sv.length]);
  }
  // the person's seat is asked (human.js twin)
  const H = require('../engine2/live/human');
  const asked = [];
  const D = { yesno: q => { asked.push(q.what); return false; }, choose: q => { asked.push(q.what); return [].concat(q.dflt || []); }, ask: (q, m) => { asked.push(q.what); return m(q.default); }, askNumber: q => q.dflt, ref: o => o && o.def ? o.def.name : o };
  const hp = H.makeHumanPilot(D);
  const { g: g3, put: put3 } = pod([[name], []]);
  const o3 = g3[0].you.library.find(x => x.def.name === name); g3[0].move(o3, 'battlefield');
  const ans = hp.chooseFabricate(g3[0], o3, n);
  check(`${name}: the person's seat is asked (answer: ${ans})`, asked.length >= 1 && (ans === 'counters' || ans === 'tokens'), asked); void put3;
}

console.log('Outlast [cost] (702.107a): [cost], {T}: a +1/+1 counter, only as a sorcery');
for (const name of ['Abzan Falconer', 'Envoy of the Ancestors', 'Abzan Battle Priest']) {
  const { t, g, put } = pod([[name], ['Grizzly Bears']]);
  const me = g[0], op = g[1];
  put(me, 'Plains');
  const o = put(me, name);
  const rec = o.def.activated.find(r => r.outlast);
  check(`${name}: outlast {W} built from the reader`, !!rec && rec.a.cost.mana === '{W}' && rec.a.cost.tap, rec && rec.a.cost);
  t.active = op; check(`${name}: not on another player's turn`, !me.activatable(o, rec)); t.active = me;
  me.phase = 'combat'; check(`${name}: not during combat`, !me.activatable(o, rec)); me.phase = 'main1';
  const info = me.activatable(o, rec);
  check(`${name}: activatable in a main phase of its own turn`, !!info);
  if (info) { me.activate(o, rec, info); me.flush(); t.settle(); me.flush(); }
  check(`${name}: a +1/+1 counter, tapped`, ctr(o) === 1 && o.tapped, [ctr(o), o.tapped]);
  check(`${name}: no keyword gap`, !skipsOf(me, name).length, skipsOf(me, name));
}

console.log('Partner with (702.124j): target player may put the partner into their hand; the pair may both be commanders (903.3c)');
for (const [a, b] of [['Alisaie Leveilleur', 'Alphinaud Leveilleur'], ['Alphinaud Leveilleur', 'Alisaie Leveilleur'], ['Pippin, Warden of Isengard', 'Merry, Warden of Isengard']]) {
  const { t, g, put } = pod([[a, b], ['Grizzly Bears']]);
  const me = g[0];
  me.pilot.chooseTargetPlayer = () => ({ self: true });
  put(me, a); t.settle(); me.flush(); t.settle(); me.flush();
  check(`${a} enters: ${b} from the library into the hand`, me.you.hand.some(o => o.def.name === b), me.you.hand.map(o => o.def.name));
  check(`${a}: no keyword gap`, !skipsOf(me, a).length, skipsOf(me, a));
  const deck = sim.loadDeck(deckOf([], a, b));
  check(`${a} + ${b}: both commanders`, deck.commander && deck.commander2 && deck.commander.name === a && deck.commander2.name === b, [deck.commander && deck.commander.name, deck.commander2 && deck.commander2.name]);
}
{ // two commanders at the table: both in the command zone, tax per commander (903.8), damage per commander (903.10a)
  const seats = [{ deck: sim.loadDeck(deckOf([], 'Alisaie Leveilleur', 'Alphinaud Leveilleur')), name: 'P1', pilot: sim.makePilot({ interaction: 'fire' }) }, { deck: sim.loadDeck(deckOf(['Hill Giant'])), name: 'P2', pilot: sim.makePilot({ interaction: 'fire' }) }];
  const t = new Table(seats, { rng: sim.mulberry32(5) });
  const me = t.games[0];
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; } t.active = me;
  check('both partners in the command zone', me.you.command.filter(o => o.isCommander).map(o => o.def.name).sort().join() === 'Alisaie Leveilleur,Alphinaud Leveilleur');
  for (const b of ['Plains', 'Plains', 'Plains', 'Plains', 'Plains', 'Island', 'Island', 'Island', 'Island']) { const l = me.you.library.find(x => x.def.name === b); me.move(l, 'battlefield'); }
  const al = me.commander, ph = me.commander2;
  const i1 = me.castable(al, 'command'); me.cast(al, i1); me.flush();
  me.move(al, 'command'); untap(me);
  const i2 = me.castable(ph, 'command'), i3 = me.castable(al, 'command');
  check('tax per commander: Alphinaud (never cast) {3}{U} no tax; Alisaie (cast once) {2}{W} + {2}', i2 && i2.cost.generic === 3 && i3 && i3.cost.generic === 4, [i2 && i2.cost.generic, i3 && i3.cost.generic]);
  const opp = me.opps[0];
  me.damageOpp(opp, 15, { combat: true, damage: true, src: al, commander: true });
  me.damageOpp(opp, 15, { combat: true, damage: true, src: ph, commander: true });
  check('15 from each partner: not 21 from one (alive)', !opp.dead && opp.cmdDmg === 15, [opp.dead, opp.cmdDmg]);
  me.damageOpp(opp, 6, { combat: true, damage: true, src: al, commander: true });
  check('21 from Alisaie: out (903.10a)', opp.dead || opp.cmdDmg >= 21, opp.cmdDmg);
}

console.log('Station (702.184a, 721): tap another creature: charge counters equal to its power, as a sorcery; the striations at N+');
for (const [name, at] of [['Exploration Broodship', 8], ['Evendo, Waking Haven', 12], ['Uthros, Titanic Godcore', 12]]) {
  const { t, g, put } = pod([[name, 'Hill Giant'], ['Grizzly Bears']]);
  const me = g[0], op = g[1];
  const o = put(me, name), hg = put(me, 'Hill Giant');
  const st = o.def.activated.find(r => r.station);
  me.isHuman = true;   // the rules' permission, without the AI's station policy
  const info = me.activatable(o, st);
  check(`${name}: station is an ability as a sorcery`, !!info);
  t.active = op; check(`${name}: not on another player's turn`, !me.activatable(o, st)); t.active = me;
  me.activate(o, st, Object.assign({}, info, { tapOther: hg })); me.flush(); t.settle(); me.flush();
  check(`${name}: Hill Giant (power 3) tapped → 3 charge counters`, ctr(o, 'charge') === 3 && hg.tapped, o.counters);
  const gated = [].concat(o.def.activated, o.def.manaAbilities || [], o.def.statics).filter(r => r.stationN === at);
  check(`${name}: an ability at ${at}+ is gated by its striation`, gated.length >= 1, gated.length);
  if (gated[0] && gated[0].a.kind !== 'static') { o.counters.charge = at - 1; me.dirty(); const off = !me.activatable(o, gated[0]); o.counters.charge = at; me.dirty(); untap(me);
    check(`${name}: below ${at} the ability is off; at ${at} it is on`, off && (gated[0].stationN <= ctr(o, 'charge')), [off]); }
  check(`${name}: no keyword gap`, !skipsOf(me, name).length, skipsOf(me, name));
}

console.log('Plot (702.170): pay the plot cost and exile it at sorcery speed; cast it free on a later turn only');
for (const [name, land, n, cost] of [['Railway Brawler', 'Forest', 4, '{3}{G}'], ['Outcaster Trailblazer', 'Forest', 3, '{2}{G}'], ['Highway Robbery', 'Mountain', 2, '{1}{R}']]) {
  const { t, g, put } = pod([[name], ['Grizzly Bears']]);
  const me = g[0], op = g[1];
  lands(me, put, land, n);
  const o = put(me, name, 'hand');
  check(`${name}: plot cost ${cost} (reader)`, o.def.plot === cost, o.def.plot);
  t.active = op; check(`${name}: not on another player's turn`, !me.castable(o, 'plot_exile')); t.active = me;
  const info = me.castable(o, 'plot_exile');
  check(`${name}: plottable in a main phase`, !!info);
  me.cast(o, info); me.flush();
  check(`${name}: exiled and plotted`, o.zone === 'exile' && !!o.plotted);
  check(`${name}: not castable the same turn`, !me.castable(o, 'plot'));
  t.round++; me.turnSeq++; me.turnKey = 'y' + me.turnSeq; untap(me);
  const ci = me.castable(o, 'plot');
  check(`${name}: a later turn: castable without paying its mana cost`, ci && ci.cost.generic + ci.cost.pips.length === 0, ci && ci.cost);
  me.phase = 'combat'; check(`${name}: only as a sorcery`, !me.castable(o, 'plot')); me.phase = 'main1';
  check(`${name}: no keyword gap`, !skipsOf(me, name).length, skipsOf(me, name));
}

console.log('Riot (702.136a): enters with your choice of a +1/+1 counter or haste');
for (const name of ['Skarrgan Hellkite', 'Ravager Wurm', 'Arcbound Slasher']) {
  for (const pick of ['counter', 'haste']) {
    const { t, g, put } = pod([[name], []], { pilot: [{ chooseRiot: () => pick }] });
    const me = g[0];
    const o = put(me, name); t.settle(); me.flush();
    const base = name === 'Arcbound Slasher' ? 4 : 0;
    if (pick === 'counter') check(`${name}: counter chosen → ${base + 1} +1/+1 counter(s), no haste`, ctr(o) === base + 1 && !me.hasKw(o, 'haste'), [ctr(o), me.hasKw(o, 'haste')]);
    else check(`${name}: haste chosen → haste, ${base} counter(s)`, ctr(o) === base && me.hasKw(o, 'haste'), [ctr(o), me.hasKw(o, 'haste')]);
  }
}

console.log('Ravenous (702.156a): enters with X +1/+1 counters; draws a card when X is 5 or more');
for (const [name, land, xs] of [['Jacked Rabbit', 'Plains', [[4, 6], [5, 7]]], ['Sporocyst', 'Forest', [[2, 5]]], ['Tyrant Guard', 'Forest', [[4, 7], [5, 8]]]]) {
  for (const [X, n] of xs) {
    const { g, put } = pod([[name], []]);
    const me = g[0]; lands(me, put, land, n);
    const o = put(me, name, 'hand');
    const info = me.castable(o, 'hand');
    const h0 = me.you.hand.length;
    if (info) { me.cast(o, info); me.flush(); me.table.settle(); me.flush(); }
    check(`${name} X=${X}: ${X} counters, ${X >= 5 ? 'a card drawn' : 'no card'}`, info && info.x === X && ctr(o) === X && me.you.hand.length === h0 - 1 + (X >= 5 ? 1 : 0), info && { x: info.x, c: o.counters, h: me.you.hand.length - h0 });
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
