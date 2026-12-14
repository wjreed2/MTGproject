#!/usr/bin/env node
'use strict';
// Part test T221 (top-10000 shard after T215: restrictions, cost changes, prevention, replacement, untap), each a general rule:
//  - read/restriction.js 'no_cast_chosen_mv': "Noncreature spells with mana value equal to the chosen number can't be cast"
//    (Sanctum Prelate): Table#cantCastWhy against the number its permanent chose as it entered; every player is held,
//    creature spells and other mana values are not.
//  - read/replacement.js read_elsewhere: Krark's Thumb (read/flip_coin.js def.coinThumb; rows in sim-part-coin-die-test),
//    "If a player would begin an extra turn, that player skips that turn instead" (read/skip_step.js def.skipStatic; rows in
//    sim-part-skip-step), a buyback line (keyword:buyback, K2): the replacement record is the other part's.
//  - batch 2: untap (you untap up to N; Kiora two targets; Curse of Bounty attacker; Hunting Wilds this way), prevention under a full
//    party and Saga chapter labels, Ugin's Nexus self rider, Grafted Wargear unattach record, Spider-Man 2099 card rule, Silver
//    Scrutiny X cap at instant speed, Strong radiation gain.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t221-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());

// -- Sanctum Prelate: "As this creature enters, choose a number. Noncreature spells with mana value equal to the chosen number can't be cast." --
row('Sanctum Prelate: noncreature spells of the chosen mana value are banned for every player; creatures and other values are not', (H, a, d, e, L) => {
  H.G(a).pilot.chooseNumber = () => 1;
  const sp = H.put(a + ':Sanctum Prelate');
  check(L + ': chose 1', sp.chosenNumber === 1, sp.chosenNumber);
  check(L + ': d cannot cast Shock (MV 1)', !H.cast(d + ':Shock'));
  check(L + ': e cannot cast Opt (MV 1)', !H.cast(e + ':Opt'));
  check(L + ': a (its controller) cannot cast Opt either', !H.cast(a + ':Opt'));
  check(L + ': d casts Llanowar Elves (a creature, MV 1)', !!H.cast(d + ':Llanowar Elves'));
  check(L + ': e casts Divination (MV 3)', !!H.cast(e + ':Divination'));
  H.G(a).sacrifice(sp); H.settle();
  check(L + ': Prelate gone: d casts Shock', !!H.cast(d + ':Shock', { aim: 'player:' + e }));
  noGap(H, L);
});

// -- Capsize: "Buyback {3}. Return target permanent to its owner's hand." --
row('Capsize: with buyback paid it bounces its target and returns to its caster\'s hand; without, it goes to the graveyard', (H, a, d, e, L) => {
  const hg = H.put(d + ':Hill Giant');
  const cap = H.cast(a + ':Capsize', { aim: d + ':Hill Giant' });
  check(L + ': Hill Giant to d\'s hand', hg.zone === 'hand' && H.z(d, 'hand').includes('Hill Giant'), hg.zone);
  check(L + ': buyback paid (plenty of mana): Capsize back in a\'s hand', cap && cap.zone === 'hand' && H.z(a, 'hand').includes('Capsize'), cap && cap.zone);
  H.put(e + ':Hill Giant');
  const cap2 = H.cast(a + ':Capsize', { aim: e + ':Hill Giant', pool: ['U', 'U', 'C'] });
  check(L + ': {1}{U}{U} only: no buyback, e\'s Hill Giant bounced', H.z(e, 'hand').includes('Hill Giant'));
  check(L + ': Capsize in a\'s graveyard', cap2 && cap2.zone === 'graveyard', cap2 && cap2.zone);
  noGap(H, L);
});

// -- Gerrard's Hourglass Pendant: "{4}, {T}, Exile ~: Return to the battlefield tapped all artifact, creature, enchantment, and land
//    cards in your graveyard that were put there from the battlefield this turn." --
row('Gerrard\'s Hourglass Pendant: returns, tapped, only its controller\'s cards that went to the graveyard from the battlefield this turn', (H, a, d, e, L) => {
  const g = H.G(a); g.table.active = g;
  H.put(a + ':Gerrard\'s Hourglass Pendant');
  const hg = H.put(a + ':Hill Giant'), sr = H.put(a + ':Sol Ring');
  const le = H.find(a + ':Llanowar Elves'); g.move(le, 'graveyard'); H.settle();
  const dg = H.put(d + ':Hill Giant'); H.G(d).sacrifice(dg); H.settle();
  g.sacrifice(hg); g.sacrifice(sr); H.settle();
  check(L + ': activated', H.activate(a + ':Gerrard\'s Hourglass Pendant', 0, { pool: ['C', 'C', 'C', 'C'] }) === true);
  check(L + ': Hill Giant and Sol Ring back, tapped', H.bf(a).includes('Hill Giant(T)') && H.bf(a).includes('Sol Ring(T)'), H.bf(a));
  check(L + ': Llanowar Elves (from the library) stays in the graveyard', H.z(a, 'graveyard').includes('Llanowar Elves'), H.z(a, 'graveyard'));
  check(L + ': d\'s Hill Giant stays in d\'s graveyard', H.z(d, 'graveyard').includes('Hill Giant') && !H.bf(a).some(x => /Hill Giant/.test(x) && x !== 'Hill Giant(T)'), H.z(d, 'graveyard'));
  check(L + ': Pendant exiled', H.z(a, 'exile').includes('Gerrard\'s Hourglass Pendant'));
  noGap(H, L);
});

// -- Time Spiral: "Exile Time Spiral. Each player shuffles their hand and graveyard into their library, then draws seven cards. You untap up to six lands." --
row('Time Spiral: every player draws seven from a reshuffled library; only its caster untaps lands (up to six)', (H, a, d, e, L) => {
  const lands = [];
  for (const n of ['Forest', 'Island', 'Swamp', 'Mountain', 'Plains']) { const o = H.put(a + ':' + n); o.tapped = true; lands.push(o); }
  const df = H.put(d + ':Forest'); df.tapped = true;
  H.G(a).move(H.find(a + ':Shock'), 'graveyard'); H.settle();
  const ts = H.cast(a + ':Time Spiral');
  check(L + ': Time Spiral exiled', ts && ts.zone === 'exile', ts && ts.zone);
  check(L + ': a, d and e each hold seven cards', [a, d, e].every(s => H.z(s, 'hand').length === 7), [a, d, e].map(s => H.z(s, 'hand').length));
  check(L + ': a\'s graveyard emptied into the library (Shock gone from it)', !H.z(a, 'graveyard').includes('Shock'), H.z(a, 'graveyard'));
  check(L + ': a\'s five tapped lands untapped', lands.every(o => !o.tapped), lands.map(o => o.tapped));
  check(L + ': d\'s Forest stays tapped', df.tapped === true);
  noGap(H, L);
});

// -- Kiora, Master of the Depths: "+1: Untap up to one target creature and up to one target land." --
row('Kiora +1: untaps one creature and one land, each its own target', (H, a, d, e, L) => {
  H.put(a + ':Kiora, Master of the Depths');
  const hg = H.put(a + ':Hill Giant'), fo = H.put(a + ':Forest'), sr = H.put(a + ':Sol Ring'); hg.tapped = fo.tapped = sr.tapped = true;
  check(L + ': +1 activated', H.activate(a + ':Kiora, Master of the Depths', 0, { loyalty: true }) === true);
  check(L + ': Hill Giant untapped', !hg.tapped);
  check(L + ': Forest untapped', !fo.tapped);
  check(L + ': Sol Ring (neither a creature nor a land) stays tapped', sr.tapped === true);
  noGap(H, L);
});

// -- Curse of Bounty: "Whenever enchanted player is attacked, untap all nonland permanents you control. Each opponent attacking that player untaps all nonland permanents they control." --
row('Curse of Bounty: when the enchanted player is attacked, the Curse\'s controller and the attacking opponent untap their nonland permanents', (H, a, d, e, L) => {
  check(L + ': cast on d', !!H.cast(a + ':Curse of Bounty', { aim: 'player:' + d }));
  const cu = H.G(a).bf.find(o => o.def.name === 'Curse of Bounty');
  check(L + ': enchants d', cu && cu.enchantsPlayer === H.G(d));
  const as = H.put(a + ':Sol Ring'), af = H.put(a + ':Forest'), ds = H.put(d + ':Sol Ring'); as.tapped = af.tapped = ds.tapped = true;
  H.put(e + ':Hill Giant'); const es = H.put(e + ':Sol Ring'), ef = H.put(e + ':Forest');
  H.turn(e, { main1: () => { es.tapped = ef.tapped = true; }, attack: [[e + ':Hill Giant', d]] });
  check(L + ': a\'s Sol Ring untapped', !as.tapped);
  check(L + ': a\'s Forest (a land) stays tapped', af.tapped === true);
  check(L + ': e (attacking d) untapped its Sol Ring', !es.tapped);
  check(L + ': e\'s Forest stays tapped', ef.tapped === true);
  check(L + ': d\'s Sol Ring stays tapped', ds.tapped === true);
  check(L + ': the attacker Hill Giant was untapped too', !H.G(e).bf.find(o => o.def.name === 'Hill Giant').tapped);
  noGap(H, L);
});

// -- Multiclass Baldric: "Equipped creature has lifelink if you control a Cleric, … As long as you have a full party, prevent all damage that would be dealt to equipped creature." --
row('Multiclass Baldric: damage to the equipped creature is prevented only while its controller has a full party', (H, a, d, e, L) => {
  H.put(a + ':Multiclass Baldric'); const hg = H.put(a + ':Hill Giant');
  check(L + ': equipped', H.activate(a + ':Multiclass Baldric', 0, { pool: ['C', 'C'], aim: a + ':Hill Giant' }) === true && H.G(a).bf.find(o => o.def.name === 'Multiclass Baldric').attachedTo === hg);
  H.put(a + ':Soul Warden'); H.put(a + ':Merfolk Looter'); H.put(a + ':Elvish Warrior');
  H.cast(d + ':Shock', { aim: a + ':Hill Giant' });
  check(L + ': three of four party roles: Shock deals 2 (no prevention)', (hg.damage || 0) === 2, hg.damage);
  check(L + ': lifelink with a Cleric, haste with a Warrior, deathtouch with a Rogue', ['lifelink', 'haste', 'deathtouch'].every(k => H.kws(a + ':Hill Giant').includes(k)) && !H.kws(a + ':Hill Giant').includes('flying'), H.kws(a + ':Hill Giant'));
  H.put(a + ':Prodigal Sorcerer');
  H.cast(e + ':Lightning Bolt', { aim: a + ':Hill Giant' });
  check(L + ': full party: Lightning Bolt\'s 3 is prevented (Hill Giant survives with 2 damage)', hg.zone === 'battlefield' && (hg.damage || 0) === 2, [hg.zone, hg.damage]);
  check(L + ': flying with a Wizard', H.kws(a + ':Hill Giant').includes('flying'));
  const sw = H.G(a).bf.find(o => o.def.name === 'Soul Warden'); H.cast(d + ':Shock', { aim: a + ':Soul Warden' });
  check(L + ': an unequipped party member is not shielded (Soul Warden dies to Shock)', sw.zone !== 'battlefield', sw.zone);
  noGap(H, L);
});

// -- Hunting Wilds: "Kicker {3}{G}. Search your library for up to two Forest cards, put them onto the battlefield tapped, then shuffle.
//    If this spell was kicked, untap all Forests put onto the battlefield this way. They become 3/3 green creatures with haste that are still lands." --
row('Hunting Wilds: kicked, the Forest it put onto the battlefield untaps and is a 3/3 haste creature land; other Forests are untouched', (H, a, d, e, L) => {
  const old = H.put(a + ':Forest'); old.tapped = true;
  H.G(a).move(old, 'library'); H.settle();
  const f0 = H.put(d + ':Forest'); f0.tapped = true;
  H.cast(a + ':Hunting Wilds', { kicked: true });
  const fo = H.G(a).bf.find(o => o.def.name === 'Forest');
  check(L + ': a Forest found and put onto the battlefield', !!fo, H.bf(a));
  check(L + ': untapped (kicked)', fo && !fo.tapped);
  check(L + ': a 3/3 creature land with haste', fo && H.G(a).isCreature(fo) && H.pt(a + ':Forest') === '3/3' && H.kws(a + ':Forest').includes('haste') && (H.G(a).chars(fo).types || fo.def.types).has('land'), fo && [H.pt(a + ':Forest'), H.kws(a + ':Forest')]);
  check(L + ': d\'s tapped Forest is untouched', f0.tapped === true && !H.G(d).isCreature(f0));
  noGap(H, L);
});
row('Hunting Wilds: not kicked, the Forest stays tapped and is only a land', (H, a, d, e, L) => {
  H.cast(a + ':Hunting Wilds', { pool: ['G', 'C', 'C', 'C'] });
  const fo = H.G(a).bf.find(o => o.def.name === 'Forest');
  check(L + ': Forest on the battlefield, tapped', !!fo && fo.tapped === true, H.bf(a));
  check(L + ': not a creature', fo && !H.G(a).isCreature(fo));
  noGap(H, L);
});

// -- Ugin's Nexus: "If Ugin's Nexus would be put into a graveyard from the battlefield, instead exile it and take an extra turn after this one." --
row('Ugin\'s Nexus: destroyed, it is exiled instead and its controller (only) gets an extra turn', (H, a, d, e, L) => {
  const un = H.put(a + ':Ugin\'s Nexus');
  const x0 = [a, d, e].map(s => H.G(s).you.extraTurns || 0);
  H.cast(d + ':Naturalize', { aim: a + ':Ugin\'s Nexus' });
  check(L + ': Nexus exiled, not in the graveyard', un.zone === 'exile' && !H.z(a, 'graveyard').includes('Ugin\'s Nexus'), un.zone);
  check(L + ': a has one more extra turn', (H.G(a).you.extraTurns || 0) === x0[0] + 1, H.G(a).you.extraTurns);
  check(L + ': d and e have none', (H.G(d).you.extraTurns || 0) === x0[1] && (H.G(e).you.extraTurns || 0) === x0[2]);
  noGap(H, L);
});
row('Ugin\'s Nexus: bounced to its owner\'s hand (not a graveyard), no extra turn', (H, a, d, e, L) => {
  const un = H.put(a + ':Ugin\'s Nexus');
  H.cast(d + ':Capsize', { aim: a + ':Ugin\'s Nexus', pool: ['U', 'U', 'C'] });
  check(L + ': Nexus in a\'s hand', un.zone === 'hand', un.zone);
  check(L + ': no extra turn', !(H.G(a).you.extraTurns > 0));
  noGap(H, L);
});

// -- Grafted Wargear: "Equipped creature gets +3/+2. Whenever this Equipment becomes unattached from a permanent, sacrifice that permanent. Equip {0}" --
row('Grafted Wargear: moved to another creature, the creature it left is sacrificed; the new host gets +3/+2', (H, a, d, e, L) => {
  const g = H.G(a); g.table.active = g; H.put(a + ':Grafted Wargear'); const hg = H.put(a + ':Hill Giant'), ew = H.put(a + ':Elvish Warrior');
  check(L + ': equip onto Hill Giant', H.activate(a + ':Grafted Wargear', 0, { aim: a + ':Hill Giant' }) === true);
  check(L + ': Hill Giant 6/5', H.pt(a + ':Hill Giant') === '6/5', H.pt(a + ':Hill Giant'));
  check(L + ': equip onto Elvish Warrior', H.activate(a + ':Grafted Wargear', 0, { aim: a + ':Elvish Warrior' }) === true);
  check(L + ': Hill Giant sacrificed', hg.zone === 'graveyard', hg.zone);
  check(L + ': Elvish Warrior (2/3) is 5/5 and stays', ew.zone === 'battlefield' && H.pt(a + ':Elvish Warrior') === '5/5', H.pt(a + ':Elvish Warrior'));
  noGap(H, L);
});

// -- Spider-Man 2099: "From the Future — You can't cast Spider-Man 2099 during your first, second, or third turns of the game." --
row('Spider-Man 2099: not castable during its caster\'s first three turns, castable from the fourth', (H, a, d, e, L) => {
  const g = H.G(a);
  g.turn = 3; check(L + ': turn 3: refused', !H.cast(a + ':Spider-Man 2099'));
  H.G(d).turn = 5; g.turn = 3; check(L + ': another player\'s late turn count does not matter', !H.cast(a + ':Spider-Man 2099'));
  g.turn = 4; check(L + ': turn 4: cast', !!H.cast(a + ':Spider-Man 2099') && H.bf(a).includes('Spider-Man 2099'), H.bf(a));
  noGap(H, L);
});

// -- Crystal Fragments // Summon: Alexander: "{5}{W}{W}: Exile this Equipment, then return it to the battlefield transformed …" / "I, II — Prevent all damage that would be dealt to creatures you control this turn." --
row('Summon: Alexander chapter I: damage to its controller\'s creatures is prevented this turn; other players\' creatures are not shielded', (H, a, d, e, L) => {
  const g = H.G(a); g.table.active = g; H.put(a + ':Crystal Fragments'); const hg = H.put(a + ':Hill Giant'), dh = H.put(d + ':Hill Giant');
  check(L + ': transformed', H.activate(a + ':Crystal Fragments', 0, { pool: ['W', 'W', 'C', 'C', 'C', 'C', 'C'] }) === true && H.bf(a).some(x => /Summon: Alexander|Crystal Fragments/.test(x)), H.bf(a));
  const sa = g.bf.find(o => /Crystal Fragments/.test(o.def.name) || /Alexander/.test(o.def.name));
  check(L + ': a Saga with one lore counter', sa && (sa.counters || {}).lore === 1, sa && sa.counters);
  H.cast(d + ':Shock', { aim: a + ':Hill Giant', keepTurn: true });
  check(L + ': Shock to a\'s Hill Giant prevented', (hg.damage || 0) === 0, hg.damage);
  H.cast(e + ':Lightning Bolt', { aim: d + ':Hill Giant', keepTurn: true });
  check(L + ': Lightning Bolt still kills d\'s Hill Giant', dh.zone === 'graveyard', dh.zone);
  noGap(H, L);
});

// -- Silver Scrutiny: "You may cast this spell as though it had flash if X is 3 or less. Draw X cards." --
row('Silver Scrutiny: on another player\'s turn X is at most 3; on its caster\'s own main phase X is what the mana pays', (H, a, d, e, L) => {
  H.t.active = H.G(d);
  const h0 = H.z(a, 'hand').length;
  check(L + ': cast during d\'s turn with eight mana', !!H.cast(a + ':Silver Scrutiny', { keepTurn: true, pool: ['U', 'U', 'C', 'C', 'C', 'C', 'C', 'C'] }));
  check(L + ': drew 3 (X capped at 3)', H.z(a, 'hand').length === h0 + 3, H.z(a, 'hand').length - h0);
  const ss = H.find(a + ':Silver Scrutiny', ['graveyard']); H.G(a).move(ss, 'hand'); H.settle();
  const g = H.G(a); H.t.active = g;
  const h1 = H.z(a, 'hand').length;
  check(L + ': cast in a\'s own main phase', !!H.cast(a + ':Silver Scrutiny', { keepTurn: true, pool: ['U', 'U', 'C', 'C', 'C', 'C', 'C', 'C'] }));
  check(L + ': drew 6 (X = 6)', H.z(a, 'hand').length === h1 - 1 + 6, H.z(a, 'hand').length - h1);
  noGap(H, L);
});

// -- Strong, the Brutish Thespian: "Enrage — Whenever Strong is dealt damage, you get three rad counters and put three +1/+1 counters on Strong.
//    You gain life rather than lose life from radiation." --
row('Strong: dealt damage, three rad counters and three +1/+1 counters; its controller gains the life radiation would take, others still lose it', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Strong, the Brutish Thespian');
  H.cast(d + ':Shock', { aim: a + ':Strong, the Brutish Thespian', keepTurn: true });
  check(L + ': three rad counters', (g.you.pcounters || {}).rad === 3, g.you.pcounters);
  check(L + ': three +1/+1 counters on Strong', H.ctr(a + ':Strong, the Brutish Thespian') === 3);
  const l0 = g.you.life, gy0 = g.you.graveyard.length; g.radStep();
  const nl = g.you.graveyard.slice(gy0).filter(o => !o.def.isLand).length;
  check(L + ': a gains 1 life per nonland card milled', g.you.life === l0 + nl, [l0, g.you.life, nl]);
  check(L + ': a\'s rad counters drop by that many', (g.you.pcounters.rad || 0) === 3 - nl);
  const h = H.G(d); h.givePlayerCounter('rad', 3, { by: h }); const dl = h.you.life, dg = h.you.graveyard.length; h.radStep();
  const dn = h.you.graveyard.slice(dg).filter(o => !o.def.isLand).length;
  check(L + ': d (no Strong) loses 1 life per nonland card milled', h.you.life === dl - dn, [dl, h.you.life, dn]);
  noGap(H, L);
});

console.log(`sim-part-t221: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
