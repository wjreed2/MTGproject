#!/usr/bin/env node
'use strict';
// T175: top-2500 cards still unverified after T172, each played by name at three seats (me, op, op2: each seat the caster
// once), with a person-seat row where a choice is asked. Rows: scripts/fixtures/parts/t175-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t175-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' }, N3 = { me: 'op2', op: 'me', op2: 'op' };
const HELP = ['Hill Giant', 'Serra Angel', 'Wind Drake', 'Lightning Bolt', 'Divination', 'Llanowar Elves', 'Sol Ring', 'Shivan Dragon', 'Counterspell', 'Lava Spike', 'Glacial Ray', "Kodama's Reach"];
const ALL = cards.map(c => c.name).filter(n => !/^(?:Grizzly Bears|Island|Swamp|Forest|Mountain|Plains)$/.test(n));
const pool = (H, a) => H.G(a).you.pool.join('');
// the caster's library is Lord of the Pit, Shivan Dragon, Serra Angel; with delirium four card types go to its graveyard first
const counselLib = (H, a, del) => { if (del) for (const n of ['Lightning Bolt', 'Divination', 'Hill Giant', 'Sol Ring']) H.put(a + ':' + n, 'graveyard');
  H.put(a + ':Demonic Counsel', 'hand'); for (const s of S) H.G(s).you.hand = H.G(s).you.hand.filter(o => o.def.name === 'Demonic Counsel');
  const g = H.G(a); g.you.library = g.you.library.filter(o => ['Lord of the Pit', 'Shivan Dragon', 'Serra Angel'].includes(o.def.name)); return () => g.you.library.length; };
const ROWS = [
  // Desperate Ritual: "Add {R}{R}{R}. Splice onto Arcane {1}{R}": spliced onto Lava Spike (Arcane), the host adds {R}{R}{R}
  ['Desperate Ritual spliced onto Lava Spike: the caster gets {R}{R}{R}, the target loses 3, the Ritual stays in hand', (H, a, d, e) => {
    H.put(a + ':Desperate Ritual', 'hand'); H.cast(a + ':Lava Spike', { aim: 'player:' + d, pool: ['R', 'C', 'R'], keepPool: true });
    return 'pools ' + S.map(s => s + '=' + pool(H, s)).join(' ') + ' | ' + d + ' ' + H.G(d).you.life + ' ' + e + ' ' + H.G(e).you.life + ' | hand ' + H.z(a, 'hand').filter(n => n === 'Desperate Ritual').length; },
    (a, d, e) => 'pools ' + S.map(s => s + '=' + (s === a ? 'RRR' : '')).join(' ') + ' | ' + d + ' 37 ' + e + ' 40 | hand 1'],
  // Demonic Counsel: "Search your library for a Demon card ... Delirium — If there are four or more card types among cards in
  // your graveyard, instead search your library for any card, put it into your hand, then shuffle."
  ['Demonic Counsel without delirium: a Demon to the caster\'s hand, no one else\'s', (H, a, d, e) => { const lib = counselLib(H, a, false); H.cast(a + ':Demonic Counsel');
    return 'hands ' + S.map(s => s + '=' + H.z(s, 'hand').join(',')).join(' ') + ' lib ' + lib(); },
    a => 'hands ' + S.map(s => s + '=' + (s === a ? 'Lord of the Pit' : '')).join(' ') + ' lib 2'],
  // (twin 27 Dec: no Demon left in the library, so the card found proves "any card": which of the two the AI takes is its own choice)
  ['Demonic Counsel with delirium (instant, sorcery, creature, artifact in the graveyard): one card of any kind instead, not the Demon too', (H, a, d, e) => { const lib = counselLib(H, a, true); const g = H.G(a); g.you.library = g.you.library.filter(o => o.def.name !== 'Lord of the Pit'); H.cast(a + ':Demonic Counsel');
    return 'hands ' + S.map(s => s + '=' + H.z(s, 'hand').map(n => (n === 'Serra Angel' || n === 'Shivan Dragon' ? 'non-Demon' : n)).join(',')).join(' ') + ' lib ' + lib(); },
    a => 'hands ' + S.map(s => s + '=' + (s === a ? 'non-Demon' : '')).join(' ') + ' lib 1'],
  // Ugin, the Ineffable: "+1: Exile the top card of your library face down and look at it. Create a 2/2 colorless Spirit creature
  // token. When that token leaves the battlefield, put the exiled card into your hand." / "−3: Destroy target permanent that's
  // one or more colors." / "Colorless spells you cast cost {2} less to cast."
  ['Ugin +1: the top card exiled face down, a Spirit; when an opponent bolts the Spirit the card goes to the caster\'s hand (not before)', (H, a, d) => {
    const u = H.put(a + ':Ugin, the Ineffable'); u.counters = { loyalty: 4 }; const g = H.G(a); const top = g.you.library[0];
    H.activate(a + ':Ugin, the Ineffable', 0, { loyalty: true });
    const r0 = 'exiled face down ' + (top.zone === 'exile' && !!top.exiledFaceDown) + ' spirits ' + g.bf.filter(o => o.def.name === 'Spirit').length + ' inHand ' + g.you.hand.includes(top);
    H.cast(d + ':Lightning Bolt', { aim: a + ':Spirit' });
    return r0 + ' | after bolt: spirits ' + g.bf.filter(o => o.def.name === 'Spirit').length + ' inHand ' + g.you.hand.includes(top) + ' (' + S.filter(s => H.G(s).you.hand.includes(top)).join(',') + ')'; },
    a => 'exiled face down true spirits 1 inHand false | after bolt: spirits 0 inHand true (' + a + ')'],
  ['Ugin +1 twice: each Spirit returns its own card (the second Spirit leaving brings back only the second card)', (H, a, d) => {
    const u = H.put(a + ':Ugin, the Ineffable'); u.counters = { loyalty: 4 }; const g = H.G(a);
    const c1 = g.you.library[0]; H.activate(a + ':Ugin, the Ineffable', 0, { loyalty: true }); const c2 = g.you.library[0]; u.used = {}; H.activate(a + ':Ugin, the Ineffable', 0, { loyalty: true });
    const sp = g.bf.filter(o => o.def.name === 'Spirit'); g.move(sp[1], 'graveyard'); H.settle();
    return 'c1 ' + c1.zone + ' c2 ' + c2.zone; },
    () => 'c1 exile c2 hand'],
  ['Ugin −3: destroys an opponent\'s Hill Giant (one or more colors); Sol Ring (colorless) is no legal target', (H, a, d) => {
    const u = H.put(a + ':Ugin, the Ineffable'); u.counters = { loyalty: 4 }; H.put(d + ':Sol Ring'); H.put(d + ':Hill Giant');
    H.activate(a + ':Ugin, the Ineffable', 1, { loyalty: true, aim: d + ':Sol Ring' });
    return 'bf ' + H.bf(d).filter(n => n !== 'Forest').join(',') + ' loyalty ' + u.counters.loyalty; },
    () => 'bf Sol Ring loyalty 1'],
  ['Ugin static: the controller\'s Sol Ring costs {2} less (free), an opponent\'s does not', (H, a, d) => {
    H.put(a + ':Ugin, the Ineffable'); const mine = !!H.cast(a + ':Sol Ring', { pool: [] }), theirs = !!H.cast(d + ':Sol Ring', { pool: [] });
    return 'mine ' + mine + ' theirs ' + theirs; },
    () => 'mine true theirs false'],
  // All Will Be One: "Whenever you put one or more counters on a permanent or player, this enchantment deals that much damage to
  // target opponent, creature an opponent controls, or planeswalker an opponent controls."
  ['All Will Be One: a +1/+1 counter on my creature (1), {E} I get (1): 1 damage each time to the target opponent; an opponent\'s counters do not trigger it', (H, a, d) => {
    H.put(a + ':All Will Be One'); H.put(a + ':Hill Giant'); H.aim(H.G(a), 'player:' + d);
    H.cast(a + ':Battlegrowth', { aim: a + ':Hill Giant' }); const r1 = H.life(); H.put(a + ':Aether Hub'); const r2 = H.life();
    H.put(d + ':Hill Giant'); H.cast(d + ':Battlegrowth', { aim: d + ':Hill Giant' });
    return r1 + ' | ' + r2 + ' | ' + H.life(); },
    (a, d) => { const L = n => S.map(s => s + '=' + (s === d ? 40 - n : 40)).join(' '); return L(1) + ' | ' + L(2) + ' | ' + L(2); }],
  ['All Will Be One: my infect attacker gives the defending player a poison counter: 1 damage to the target opponent', (H, a, d, e) => {
    H.put(a + ':All Will Be One'); H.put(a + ':Glistener Elf'); H.aim(H.G(a), 'player:' + e);
    H.turn(a, { attack: [[a + ':Glistener Elf', d]] });
    return 'poison ' + d + '=' + (H.G(d).you.poison || 0) + ' | ' + H.life(); },
    (a, d, e) => 'poison ' + d + '=1 | ' + S.map(s => s + '=' + (s === e ? 39 : 40)).join(' ')],
  // Grafted Exoskeleton: "Equipped creature gets +2/+2 and has infect. Whenever this Equipment becomes unattached from a permanent,
  // sacrifice that permanent. Equip {2}"
  ['Grafted Exoskeleton: equipped Giant 5/5 infect; re-equipped to the Angel, the Giant is sacrificed; the Exoskeleton destroyed, the Angel is sacrificed; other seats\' creatures stay', (H, a, d) => {
    H.put(a + ':Hill Giant'); H.put(a + ':Serra Angel'); H.put(d + ':Hill Giant'); const ex = H.put(a + ':Grafted Exoskeleton'); H.G(a).phase = 'main1';
    H.activate(a + ':Grafted Exoskeleton', 0, { pool: ['C', 'C'], aim: a + ':Hill Giant' }); const r0 = (ex.attachedTo && ex.attachedTo.def.name) + ' ' + H.pt(a + ':Hill Giant') + ' ' + H.kws(a + ':Hill Giant').includes('infect');
    H.activate(a + ':Grafted Exoskeleton', 0, { pool: ['C', 'C'], aim: a + ':Serra Angel' }); const r1 = (ex.attachedTo && ex.attachedTo.def.name) + ' giant ' + (H.ref(a + ':Hill Giant').o ? 'here' : 'gone');
    H.G(a).move(ex, 'graveyard'); H.settle();
    return r0 + ' | ' + r1 + ' | angel ' + (H.ref(a + ':Serra Angel').o ? 'here' : 'gone') + ' | ' + d + ' giant ' + (H.ref(d + ':Hill Giant').o ? 'here' : 'gone'); },
    (a, d) => 'Hill Giant 5/5 true | Serra Angel giant gone | angel gone | ' + d + ' giant here'],
  // Stitcher's Graft: "... Whenever this Equipment becomes unattached from a permanent, sacrifice that permanent." (the same rule, by name in its text)
  ['Stitcher\'s Graft: equipped Giant 6/6; the Graft destroyed, the Giant is sacrificed', (H, a) => {
    H.put(a + ':Hill Giant'); const ex = H.put(a + ":Stitcher's Graft"); H.G(a).phase = 'main1';
    H.activate(a + ":Stitcher's Graft", 0, { pool: ['C', 'C'], aim: a + ':Hill Giant' }); const r0 = H.pt(a + ':Hill Giant');
    H.G(a).move(ex, 'graveyard'); H.settle(); return r0 + ' giant ' + (H.ref(a + ':Hill Giant').o ? 'here' : 'gone'); },
    () => '6/6 giant gone'],
  // Timely Ward: "You may cast this spell as though it had flash if it targets a commander. Enchant creature. Enchanted creature has indestructible."
  ['Timely Ward in a main phase: on the caster\'s Hill Giant, indestructible (a Lightning Bolt does not kill it)', (H, a, d) => {
    H.put(a + ':Hill Giant'); H.cast(a + ':Timely Ward', { aim: a + ':Hill Giant' }); const w = H.find(a + ':Timely Ward', ['battlefield']) || H.G(a).bf.find(o => o.def.name === 'Timely Ward');
    H.cast(d + ':Lightning Bolt', { aim: a + ':Hill Giant' }); H.cast(d + ':Lightning Bolt', { aim: a + ':Hill Giant' });
    return 'on ' + (w && w.attachedTo && w.attachedTo.def.name) + ' indestructible ' + H.kws(a + ':Hill Giant').includes('indestructible') + ' giant ' + (H.ref(a + ':Hill Giant').o ? 'alive' : 'dead'); },
    () => 'on Hill Giant indestructible true giant alive'],
  // The Black Gate: "{1}{B}, {T}: Choose a player with the most life or tied for most life. Target creature can't be blocked by
  // creatures that player controls this turn."
  ['The Black Gate: the player with the most life (not the other opponent) can\'t block the caster\'s Hill Giant this turn; next turn they can', (H, a, d, e) => {
    H.put(a + ':The Black Gate'); H.put(a + ':Hill Giant'); H.put(d + ':Serra Angel'); H.put(e + ':Wind Drake');
    H.G(a).you.life = 30; H.G(d).you.life = 35; H.G(e).you.life = 20;
    H.activate(a + ':The Black Gate', 0, { pool: ['C', 'B'], aim: a + ':Hill Giant' });
    const T = H.t, gi = H.ref(a + ':Hill Giant').o, cb = s => T.canBlock(H.G(s), H.ref(s + (s === d ? ':Serra Angel' : ':Wind Drake')).o, H.G(a), gi);
    const r0 = d + ' ' + cb(d) + ' ' + e + ' ' + cb(e); H.turn(d, {}); return r0 + ' | next turn ' + d + ' ' + cb(d); },
    (a, d, e) => d + ' false ' + e + ' true | next turn ' + d + ' true'],
  ['The Black Gate: the caster alone at the top of life chooses itself: opponents\' creatures still block', (H, a, d, e) => {
    H.put(a + ':The Black Gate'); H.put(a + ':Hill Giant'); H.put(d + ':Serra Angel'); H.G(a).you.life = 50;
    H.activate(a + ':The Black Gate', 0, { pool: ['C', 'B'], aim: a + ':Hill Giant' });
    return 'blocks ' + H.t.canBlock(H.G(d), H.ref(d + ':Serra Angel').o, H.G(a), H.ref(a + ':Hill Giant').o); },
    () => 'blocks true'],
  // Ezuri's Predation: "For each creature your opponents control, create a 4/4 green Phyrexian Beast creature token. Each of those
  // tokens fights a different one of those creatures."
  ['Ezuri\'s Predation: three opposing creatures (two seats), three Beasts; Giant and Angel die, the Dragon lives; the caster\'s own Drake is not fought', (H, a, d, e) => {
    H.put(d + ':Hill Giant'); H.put(d + ':Serra Angel'); H.put(e + ':Shivan Dragon'); H.put(a + ':Wind Drake');
    const nl = s => H.bf(s).filter(n => !/^(?:Forest|Plains|Island|Swamp|Mountain)/.test(n)).join(',');
    H.cast(a + ":Ezuri's Predation");
    return a + ' ' + nl(a) + ' | ' + d + ' ' + nl(d) + ' | ' + e + ' ' + nl(e) + ' dragon damage ' + (H.ref(e + ':Shivan Dragon').o || {}).damage; },
    (a, d, e) => a + ' Wind Drake,Phyrexian Beast | ' + d + '  | ' + e + ' Shivan Dragon dragon damage 4'],
  // Tergrid, God of Fright: "Whenever an opponent sacrifices a nontoken permanent or discards a permanent card, you may put that
  // card from a graveyard onto the battlefield under your control."
  ['Tergrid: an opponent sacrifices Hill Giant to my Diabolic Edict, then discards Sol Ring and Lightning Bolt to Mind Rot: Giant and Sol Ring are mine, the Bolt stays', (H, a, d) => {
    H.put(a + ':Tergrid, God of Fright'); H.put(d + ':Hill Giant'); H.cast(a + ':Diabolic Edict', { aim: 'player:' + d });
    const r1 = 'giant ' + (H.ref(a + ':Hill Giant').o ? 'mine' : 'not mine');
    H.G(d).you.hand = []; H.put(d + ':Sol Ring', 'hand'); H.put(d + ':Lightning Bolt', 'hand'); H.cast(a + ':Mind Rot', { aim: 'player:' + d });
    return r1 + ' | sol ring ' + (H.ref(a + ':Sol Ring').o ? 'mine' : 'not mine') + ' bolt in ' + d + ' graveyard ' + H.z(d, 'graveyard').includes('Lightning Bolt'); },
    (a, d) => 'giant mine | sol ring mine bolt in ' + d + ' graveyard true'],
  ['Tergrid: the controller\'s own sacrifice and discard do not trigger it', (H, a, d) => {
    H.put(a + ':Tergrid, God of Fright'); H.put(a + ':Hill Giant'); H.cast(d + ':Diabolic Edict', { aim: 'player:' + a });
    H.G(a).you.hand = []; H.put(a + ':Sol Ring', 'hand'); H.cast(d + ':Mind Rot', { aim: 'player:' + a });
    return 'giant ' + H.G(a).you.graveyard.some(o => o.def.name === 'Hill Giant') + ' sol ring ' + H.G(a).you.graveyard.some(o => o.def.name === 'Sol Ring') + ' ' + H.bf(d).filter(n => /Giant|Sol Ring/.test(n)).length; },
    () => 'giant true sol ring true 0'],
  // Wandering Archaic: "Whenever an opponent casts an instant or sorcery spell, they may pay {2}. If they don't, you may copy that spell."
  ['Wandering Archaic: an opponent bolts with no mana to spare: the Archaic\'s controller copies it (6 damage dealt in all); the controller\'s own bolt is not copied', (H, a, d, e) => {
    H.put(a + ':Wandering Archaic'); const tot = () => S.reduce((n, s) => n + H.G(s).you.life, 0), t0 = tot();
    H.cast(d + ':Lightning Bolt', { aim: 'player:' + e, pool: ['R'] }); const r1 = t0 - tot();
    H.cast(a + ':Lightning Bolt', { aim: 'player:' + e, pool: ['R'] });
    return 'opp bolt lost ' + r1 + ' | own bolt lost ' + (t0 - r1 - tot()); },
    () => 'opp bolt lost 6 | own bolt lost 3'],
  // Explore the Vastlands (back): "Each player looks at the top five cards of their library and may reveal a land card and/or an
  // instant or sorcery card from among them. Each player puts the cards they revealed this way into their hand and the rest on
  // the bottom of their library in a random order. Each player gains 3 life."
  ['Explore the Vastlands: each player takes a land and an instant or sorcery from their top five, the other three go to the bottom; each gains 3', (H, a) => {
    for (const s of S) { const g = H.G(s), cs = ['Hill Giant', 'Forest', 'Lightning Bolt', 'Divination', 'Sol Ring'].map(n => g.you.library.find(o => o.def.name === n)); for (const c of cs) g.you.library.splice(g.you.library.indexOf(c), 1); g.you.library.unshift(...cs); g.you.hand = []; }
    H.put(a + ':Wandering Archaic', 'hand'); H.cast(a + ':Wandering Archaic', { mode: 'back' });
    return S.map(s => s + ' ' + H.G(s).you.life + ' ' + H.z(s, 'hand').join('/') + ' bottom3 ' + H.G(s).you.library.slice(-3).map(o => o.def.name).sort().join('/')).join(' | '); },
    a => S.map(s => s + ' 43 Forest/Lightning Bolt' + (s === a ? '' : '') + ' bottom3 Divination/Hill Giant/Sol Ring').join(' | ')],
];
const PERSON = [
  ['Desperate Ritual (person): I splice it onto Lava Spike and get {R}{R}{R}', () => {
    const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); const dr = H.put('me:Desperate Ritual', 'hand'); const ls = H.put('me:Lava Spike', 'hand'); const g = H.G('me');
    for (const m of ['R', 'C', 'R']) g.you.pool.push(m); H.aim(g, 'player:op'); H.t.active = g;
    // (as the live driver's castIntent does: the person picks the card, its splice cost is added and the payment planned again)
    const offered = g.spliceCands(ls).includes(dr), info = g.castable(ls, 'hand');
    const sc = dr.def.splice.cost.mana; info.cost.generic += sc.generic; info.cost.pips.push(...sc.pips); info.plan = g.planPay(info.cost, ls); info.splice = [dr];
    g.cast(ls, info); H.settle();
    return 'offered ' + offered + ' pool ' + g.you.pool.join('') + ' op ' + H.G('op').you.life + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : '');
  }, 'offered true pool RRR op 37'],
];
PERSON.push(['Demonic Counsel (person) with delirium: I choose Shivan Dragon', () => {
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); counselLib(H, 'me', true); H.ans.cards = 'Shivan Dragon'; H.ans.search = 'Shivan Dragon';
  H.cast('me:Demonic Counsel');
  return 'hand ' + H.z('me', 'hand').join(',') + ' lib ' + H.G('me').you.library.length + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : '') + ' | ' + H.asked.filter(q => /Shivan/.test(q)).length;
}, 'hand Shivan Dragon lib 2 | 1']);
PERSON.push(['All Will Be One (person): my counter; I am asked for the target and pick op2\'s Hill Giant (3 counters: 3 damage)', () => {
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); H.put('me:All Will Be One'); const giant = H.put('op2:Hill Giant'); H.put('me:Serra Angel');
  H.aimObj = giant; const g = H.G('me'); g.addCounter(H.ref('me:Serra Angel').o, '+1/+1', 3, { by: g }); H.settle();
  return 'giant ' + giant.zone + ' ' + H.life() + ' asked ' + H.asked.filter(q => /All Will Be One|damage|target/i.test(q)).length + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : '');
}, 'giant graveyard me=40 op=40 op2=40 asked 1']);
// Timely Ward at the person's seat on an opponent's turn: instant speed only with a commander to target, and then only a commander
PERSON.push(['Timely Ward (person) on op\'s turn: no commander on the battlefield, not castable then; my commander out, cast at instant speed onto it (not my Hill Giant)', () => {
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); const g = H.G('me'), L = require('../engine2/live/legal'); H.put('me:Hill Giant'); H.t.active = H.G('op');
  const tw = H.put('me:Timely Ward', 'hand'); const before = L.instantSpell(g, tw.def, tw);
  const cmd = g.you.command[0]; g.move(cmd, 'battlefield'); cmd.sick = false; H.settle(); const after = L.instantSpell(g, tw.def, tw);
  for (const m of ['W', 'W', 'C']) g.you.pool.push(m); H.ans.aura_host = 'Hill Giant';
  g.cast(tw, g.castable(tw, 'hand')); H.settle();
  return 'before ' + before + ' after ' + after + ' on ' + (tw.attachedTo && tw.attachedTo.def.name) + ' commander indestructible ' + g.hasKw(cmd, 'indestructible') + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : '');
}, 'before false after true on Grizzly Bears commander indestructible true']);
PERSON.push(['Timely Ward (person) in my main phase: I choose my Hill Giant (not the commander)', () => {
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); const g = H.G('me'); H.put('me:Hill Giant'); const cmd = g.you.command[0]; g.move(cmd, 'battlefield'); H.settle();
  H.ans.aura_host = 'Hill Giant'; const tw = H.cast('me:Timely Ward');
  return 'on ' + (tw && tw.attachedTo && tw.attachedTo.def.name) + ' asked ' + H.asked.filter(q => /^aura_host/.test(q)).length;
}, 'on Hill Giant asked 1']);
PERSON.push(['The Black Gate (person): op and op2 tied at 40, I choose op2; my Hill Giant can\'t be blocked by op2\'s creatures, op\'s still can', () => {
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); H.put('me:The Black Gate'); H.put('me:Hill Giant'); H.put('op:Serra Angel'); H.put('op2:Wind Drake'); H.G('me').you.life = 30;
  H.ans.targets = 'player:' + H.G('op2').seat;
  H.activate('me:The Black Gate', 0, { pool: ['C', 'B'], aim: 'me:Hill Giant' });
  const T = H.t, gi = H.ref('me:Hill Giant').o;
  return 'asked ' + H.asked.filter(q => /The Black Gate: choose an opponent \{op \| op2\}/.test(q)).length + ' op ' + T.canBlock(H.G('op'), H.ref('op:Serra Angel').o, H.G('me'), gi) + ' op2 ' + T.canBlock(H.G('op2'), H.ref('op2:Wind Drake').o, H.G('me'), gi) + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : '');
}, 'asked 1 op true op2 false']);
PERSON.push(['Tergrid (person): op sacrifices Hill Giant to my Edict; I am asked and decline: it stays in op\'s graveyard', () => {
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); H.put('me:Tergrid, God of Fright'); H.put('op:Hill Giant'); H.ans.yesno = false; H.ans.may = false; H.ans.reanimate = false;
  H.cast('me:Diabolic Edict', { aim: 'player:op' });
  return 'giant in op graveyard ' + H.z('op', 'graveyard').includes('Hill Giant') + ' asked ' + H.asked.filter(q => /Tergrid|Hill Giant/.test(q)).length + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : '');
}, 'giant in op graveyard true asked 1']);
PERSON.push(['Wandering Archaic (person as the caster opponent): op\'s Archaic; I pay {2} for my Bolt: no copy', () => {
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); H.put('op:Wandering Archaic'); H.ans.yesno = true; H.ans.may_pay = true;
  H.cast('me:Lightning Bolt', { aim: 'player:op2', pool: ['R', 'C', 'C'] });
  return H.life() + ' asked ' + H.asked.filter(q => /pay/i.test(q)).length + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : '');
}, 'me=40 op=40 op2=37 asked 1']);
PERSON.push(['Explore the Vastlands (person): I take only the Forest (no instant or sorcery)', () => {
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); const g = H.G('me'), cs = ['Hill Giant', 'Forest', 'Lightning Bolt', 'Divination', 'Sol Ring'].map(n => g.you.library.find(o => o.def.name === n)); for (const c of cs) g.you.library.splice(g.you.library.indexOf(c), 1); g.you.library.unshift(...cs); g.you.hand = [];
  H.ans.cards = { seq: ['Forest', []] }; H.put('me:Wandering Archaic', 'hand'); H.cast('me:Wandering Archaic', { mode: 'back' });
  return 'hand ' + H.z('me', 'hand').join('/') + ' asked ' + H.asked.filter(q => /^cards: .*reveal a/.test(q)).length + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : '');
}, 'hand Forest asked 2']);
const only = process.env.ROW;
let fails = 0, n = 0;
for (const [name, act, want] of ROWS) {
  if (only && !name.includes(only)) continue;
  for (const a of S) {
    let got; n++;
    try {
      const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
      got = String(act(H, a, NX[a], N3[a]));
      if (H.skips().length) got += ' SKIP ' + H.skips().join('; ');
    } catch (e) { got = 'ERR ' + e.message; }
    const w = want(a, NX[a], N3[a]);
    if (got !== w) { fails++; console.log(`FAIL ${name} [caster ${a}]\n  want: ${w}\n  got:  ${got}`); }
  }
}
for (const [name, act, want] of PERSON) {
  if (only && !name.includes(only)) continue;
  let got; n++;
  try { got = String(act()); } catch (e) { got = 'ERR ' + e.stack; }
  if (got !== want) { fails++; console.log(`FAIL ${name}\n  want: ${want}\n  got:  ${got}`); }
}
console.log(`sim-part-t175: ${n} checks, ${fails} failures`);
process.exit(fails ? 1 : 0);
