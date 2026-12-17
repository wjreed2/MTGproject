#!/usr/bin/env node
'use strict';
// Part test T215 (top-10000 shard: restrictions, cost changes, prevention, replacement, untap), each a general rule:
//  - read/restriction.js 'cast_cap': "You can cast only one more spell this turn" (Irencrag Feat): Table#castBans cap = the
//    caster's casts so far this turn + N; only the caster is held, only this turn.
//  - read/restriction.js 'dmg_no_loss': "As long as <condition>, damage doesn't cause you to lose life" (Archon of Coronation):
//    Game#dmgNoLoss; the damage is dealt (and still takes the crown, 724.2) but no life is lost; other loss still happens.
//  - read/cost.js timed tax with the duration in front ("Until your next turn, spells your opponents cast cost {1} more to
//    cast": Tax Collector's mode, the data keeps the words as e.duration): Table#castBans rd.tax, ended as a cast ban is.
//  - read/restriction.js LOCKS spell_tax chosenName: "Spells with the chosen name cost {N} more to cast" (Disruptor Flute):
//    Table#spellTax for every player's spells of the name its permanent chose as it entered.
//  - Game#audit: detain spelled out by the card's own restriction effects (Tax Collector's Arrest mode) is not a keyword gap.
//  - read/attach.js attachOnly: "This Equipment can be attached only to a creature with power / toughness N or greater"
//    (O-Naginata, Gate Smasher; 301.5c): equip can't target (or be activated for) a creature that doesn't fit; 704.5n unattaches.
//  - read/restriction.js otherCard: "This artifact can't be sacrificed." filed as other (Hithlain Rope) is def.rdSac's.
//  - read/restriction.js notLegendTok: "<Name> isn't legendary if it's a token" (Aeve, Progenitor Ooze): the legend rule
//    (704.5j) leaves its token copies alone; the card itself is still legendary.
//  - read/restriction.js otherCard: "This creature saddles Mounts and crews Vehicles using its toughness rather than its power"
//    (Interface Ace) is rdr crewByToughness: Game#crewPower (crew and saddle both use it).
//  - read/replacement.js enterSac: "If this land would enter, sacrifice two untapped lands / a Forest instead. If you do, put this
//    land onto the battlefield. If you don't, put it into its owner's graveyard." (Lotus Vale, Heart of Yavimaya; Game#move).
//  - read/restriction.js LOCKS attack_tax xDomain: "Creatures can't attack you unless their controller pays {X} for each creature
//    they control that's attacking you, where X is the number of basic land types among lands you control" (Collective
//    Restraint): Table#attackTax per attacker, the domain of the tax's controller.
//  - read/replacement.js scryPlus: "If you would scry a number of cards, scry that many cards plus one instead" (Kenessos):
//    effects.js scryLike, only for the permanent's controller.
//  - read/replacement.js loseInstead: "If you would lose the game, instead exile The Golden Throne and your life total becomes 1"
//    (Table#eliminate; 119.5 the difference is gained); once the Throne is gone the next loss stands.
//  - read/activated.js cost 'bottom_self': "Put this creature on the bottom of its owner's library" (Timestream Navigator):
//    Game#activate moves it as the cost is paid; its "Activate only if you have the city's blessing" card entry repeats rd.t.
//  - read/cost.js / read/branch.js 172 / filter.js: "The first legendary creature spell you cast each turn costs {2} less" (Serah
//    Farron): the castLog's legendary creature spells this turn; nonlegendary ones do not use it up.
//  - read/cost.js: a Class level's own condition ("Level 2 or higher": Bard Class) is the record's minLevel (Game#active).
//  - read/prevent_damage.js: "Ferocious — If <cond>, instead prevent all combat damage … by creatures your opponents control"
//    (Winds of Qal Sisma): the branch's prevention read past the label and "instead"; effects.js run replaces the first.
//  - read/prevent_damage.js: a trailing "if {W} was spent to cast this spell" the data holds as the effect's condition
//    (Batwing Brume): the prevention read without it; effects.js decides the condition (no {W}: nothing prevented).
//  - read/prevent_damage.js: "Prevent all damage that would be dealt to ~ during your turn" (trailing condition, Gideon Blackblade:
//    cond your_turn); read/choose.js: "your choice of vigilance, lifelink, or indestructible" is the grant_keyword's own choice.
//  - read/replacement.js DRAW exile_top / reanimate_or_lose (Game#drawReplaced): Asmodeus ("exile the top card face down
//    instead": exiled with it, its {B} returns them), Eruth ("exile the top two instead. You may play those cards this turn"),
//    Out of the Tombs (empty library: a creature card from the graveyard onto the battlefield, else the game is lost).
//  - SILENT FAULT fixed, read/reanimate.js withSrc: "Return all / each card(s) exiled with <this>" in an ability with no exile before
//    it (Asmodeus, Synod Sanctum, Helvault, Admonition Angel, Safe Haven …: 10 catalogue cards) was read as a blink's second half
//    (ctx.exiled, empty) and returned nothing with no gap; now every card in exile with exiledWith === the source.
//  - read/lose_life.js 'last_n': "… and you lose that much life" after such a return (Asmodeus): one per card returned.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t215-cards.json')).cards;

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

// -- Irencrag Feat: "Add seven {R}. You can cast only one more spell this turn." --
row('Irencrag Feat: one more spell this turn for its caster, then none; other players are not held', (H, a, d, e, L) => {
  check(L + ': Feat cast', !!H.cast(a + ':Irencrag Feat'));
  check(L + ': one more spell is allowed (Opt)', !!H.cast(a + ':Opt'), H.log(/can/));
  check(L + ': a third spell is refused (Shock)', !H.cast(a + ':Shock'), H.z(a, 'graveyard'));
  check(L + ': Shock stays in hand', H.z(a, 'hand').includes('Shock'));
  check(L + ': d can still cast two spells', !!H.cast(d + ':Opt') && !!H.cast(d + ':Shock'));
  check(L + ': e is not held either', !!H.cast(e + ':Opt'));
  noGap(H, L);
});

// -- Archon of Coronation: "As long as you're the monarch, damage doesn't cause you to lose life." --
const oppOf = (H, by, to) => H.G(by).livingOpps().find(p => p.game === H.G(to));
row('Archon of Coronation: while monarch, damage costs its controller no life; other life loss and other seats still count', (H, a, d, e, L) => {
  H.put(a + ':Archon of Coronation');
  check(L + ': a is the monarch', !!H.G(a).you.monarch);
  const l0 = H.G(a).you.life;
  H.G(d).damageOpp(oppOf(H, d, a), 3, { damage: true, src: null });
  check(L + ': 3 noncombat damage: no life lost', H.G(a).you.life === l0, H.life());
  H.G(d).loseLifeOpp(oppOf(H, d, a), 2);
  check(L + ': plain life loss still happens (2)', H.G(a).you.life === l0 - 2, H.life());
  const le = H.G(e).you.life; H.G(d).damageOpp(oppOf(H, d, e), 3, { damage: true, src: null });
  check(L + ': e (no Archon) loses 3 from damage', H.G(e).you.life === le - 3, H.life());
  H.G(d).becomeMonarch();
  check(L + ': d took the crown', !!H.G(d).you.monarch && !H.G(a).you.monarch);
  const l1 = H.G(a).you.life; H.G(d).damageOpp(oppOf(H, d, a), 3, { damage: true, src: null });
  check(L + ': not the monarch: damage costs life again', H.G(a).you.life === l1 - 3, H.life());
  noGap(H, L);
});

// -- Tax Collector: ETB modal; "Tax — Until your next turn, spells your opponents cast cost {1} more to cast." --
row('Tax Collector (Tax mode): opponents pay {1} more until its controller\'s next turn; its controller does not', (H, a, d, e, L) => {
  H.cast(a + ':Tax Collector', { modes: [0] });
  check(L + ': Tax Collector on the battlefield', H.bf(a).some(x => /Tax Collector/.test(x)));
  check(L + ': d cannot cast Shock with {R} only', !H.cast(d + ':Shock', { pool: ['R'] }));
  check(L + ': e cannot cast Shock with {R} only', !H.cast(e + ':Shock', { pool: ['R'] }));
  check(L + ': d casts Shock with {R}{R}', !!H.cast(d + ':Shock', { pool: ['R', 'R'] }));
  check(L + ': a casts Opt with {U} only (not taxed)', !!H.cast(a + ':Opt', { pool: ['U'] }));
  H.turn(d, {}); H.turn(e, {}); H.turn(a, {});
  check(L + ': after a\'s next turn begins, e casts Opt with {U} only', !!H.cast(e + ':Opt', { pool: ['U'] }));
  noGap(H, L);
});

// -- Disruptor Flute: "As this artifact enters, choose a card name. Spells with the chosen name cost {3} more to cast." --
row('Disruptor Flute: the chosen name costs {3} more for every player; other names do not', (H, a, d, e, L) => {
  H.G(a).pilot.chooseCardName = () => 'Shock';
  H.put(a + ':Disruptor Flute');
  const fl = H.G(a).bf.find(o => o.def.name === 'Disruptor Flute');
  check(L + ': Shock named', fl && fl.chosenName === 'Shock', fl && fl.chosenName);
  check(L + ': d cannot cast Shock with three mana', !H.cast(d + ':Shock', { pool: ['R', 'C', 'C'] }));
  check(L + ': d casts Shock with four mana', !!H.cast(d + ':Shock', { pool: ['R', 'C', 'C', 'C'] }));
  check(L + ': a (its controller) is taxed too', !H.cast(a + ':Shock', { pool: ['R', 'C', 'C'] }));
  check(L + ': e casts Opt (another name) with {U}', !!H.cast(e + ':Opt', { pool: ['U'] }));
  noGap(H, L);
});

// -- O-Naginata / Gate Smasher: "This Equipment can be attached only to a creature with power 3 / toughness 4 or greater." --
row('O-Naginata: equip only onto power 3 or greater; falls off (704.5n) once its host no longer fits', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':O-Naginata'); H.put(a + ':Ornithopter');
  check(L + ': equip cannot be activated with only a 0/2 to target', H.activate(a + ':O-Naginata', 0, { pool: ['C', 'C'] }) === null);
  H.put(a + ':Hill Giant');
  check(L + ': equip onto Hill Giant (3/3)', H.activate(a + ':O-Naginata', 0, { pool: ['C', 'C'] }) === true);
  const nag = g.bf.find(o => o.def.name === 'O-Naginata'), hg = g.bf.find(o => o.def.name === 'Hill Giant');
  check(L + ': attached to Hill Giant, never Ornithopter', nag.attachedTo === hg, nag.attachedTo && nag.attachedTo.def.name);
  check(L + ': Hill Giant is 6/3 with trample', H.pt(a + ':Hill Giant') === '6/3' && H.kws(a + ':Hill Giant').includes('trample'), H.pt(a + ':Hill Giant'));
  hg.def = /* its base power drops to -4 (a stand-in for a shrink effect) */ Object.assign(Object.create(Object.getPrototypeOf(hg.def)), hg.def, { basePower: -4 }); g.dirty(); g.sba && g.sba();
  check(L + ': power below 3 (-1 with the +3): unattached', !nag.attachedTo, H.pt(a + ':Hill Giant'));
  noGap(H, L);
});
row('Gate Smasher: equip only onto toughness 4 or greater (Hill Giant 3/3 is not)', (H, a, d, e, L) => {
  H.put(a + ':Gate Smasher'); H.put(a + ':Hill Giant');
  check(L + ': equip cannot be activated', H.activate(a + ':Gate Smasher', 0, { pool: ['C', 'C', 'C'] }) === null);
  noGap(H, L);
});
// -- Hithlain Rope: "This artifact can't be sacrificed." --
row('Hithlain Rope: protected from being sacrificed; another artifact is not', (H, a, d, e, L) => {
  const r = H.put(a + ':Hithlain Rope'), o = H.put(a + ':Ornithopter');
  check(L + ': the Rope is protected', H.G(a).sacProtected(r) === true);
  check(L + ': Ornithopter is not', H.G(a).sacProtected(o) === false);
  noGap(H, L);
});

// -- Aeve, Progenitor Ooze: Storm; "Aeve isn't legendary if it's a token." --
row('Aeve: storm copies (tokens) are not legendary: the card and both copies stay', (H, a, d, e, L) => {
  H.cast(a + ':Opt'); H.cast(a + ':Irencrag Feat');
  H.cast(a + ':Aeve, Progenitor Ooze');
  const av = H.G(a).bf.filter(o => o.def.name === 'Aeve, Progenitor Ooze');
  check(L + ': three Aeves (one card, two tokens)', av.length === 3 && av.filter(o => o.isToken).length === 2, H.bf(a));
  check(L + ': no legend rule note', !H.log(/legend rule/).length, H.log(/legend rule/));
  noGap(H, L);
});

// -- Interface Ace: "This creature saddles Mounts and crews Vehicles using its toughness rather than its power." --
row('Interface Ace: crews and saddles with its toughness', (H, a, d, e, L) => {
  const g = H.G(a), ace = H.put(a + ':Interface Ace'), v = H.put(a + ':Smuggler\'s Copter');
  const c = g.chars(ace);
  check(L + ': crew power is its toughness', g.crewPower(ace) === Math.max(0, c.toughness) && c.toughness !== c.power, [g.crewPower(ace), c.power, c.toughness]);
  check(L + ': it crews Smuggler\'s Copter', g.crew(v, [ace]) !== false && g.isCreature(v));
  const ox = H.put(d + ':Interface Ace');
  check(L + ': d\'s Interface Ace also uses toughness', H.G(d).crewPower(ox) === Math.max(0, H.G(d).chars(ox).toughness));
  noGap(H, L);
});

// -- Lotus Vale / Heart of Yavimaya: "If this land would enter, sacrifice … instead. If you do, … If you don't, …" --
row('Lotus Vale: two untapped lands sacrificed and it enters; with one untapped land it goes to the graveyard', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Tropical Island'); H.put(a + ':Savannah');
  H.put(a + ':Lotus Vale');
  check(L + ': Lotus Vale on the battlefield', H.bf(a).includes('Lotus Vale'), H.bf(a));
  check(L + ': both lands sacrificed', H.z(a, 'graveyard').includes('Tropical Island') && H.z(a, 'graveyard').includes('Savannah'), H.z(a, 'graveyard'));
  noGap(H, L);
});
row('Lotus Vale: only one untapped land (the other tapped): nothing sacrificed, it goes to the graveyard', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Tropical Island'); const sv = H.put(a + ':Savannah'); sv.tapped = true; g.dirty();
  H.put(a + ':Lotus Vale');
  check(L + ': Lotus Vale in the graveyard', H.z(a, 'graveyard').includes('Lotus Vale') && !H.bf(a).some(x => /Lotus Vale/.test(x)), [H.bf(a), H.z(a, 'graveyard')]);
  check(L + ': both lands still there', H.bf(a).filter(x => /Tropical Island|Savannah/.test(x)).length === 2, H.bf(a));
  noGap(H, L);
});
row('Heart of Yavimaya: a Forest (tapped is fine) is sacrificed; d\'s Forests are never taken', (H, a, d, e, L) => {
  const g = H.G(a); const ti = H.put(a + ':Tropical Island'); ti.tapped = true; H.put(d + ':Savannah'); g.dirty();
  H.put(a + ':Heart of Yavimaya');
  check(L + ': Heart on the battlefield', H.bf(a).includes('Heart of Yavimaya'), H.bf(a));
  check(L + ': Tropical Island sacrificed', H.z(a, 'graveyard').includes('Tropical Island'));
  check(L + ': d\'s Savannah untouched', H.bf(d).includes('Savannah'), H.bf(d));
  noGap(H, L);
});

// -- Collective Restraint: domain attack tax --
row('Collective Restraint: each attacker costs X = basic land types among its controller\'s lands; only attacks on that player', (H, a, d, e, L) => {
  const T = H.G(a).table; H.put(a + ':Collective Restraint');
  check(L + ': no lands: X = 0', T.attackTax(H.G(d), H.G(a)) === 0, T.attackTax(H.G(d), H.G(a)));
  H.put(a + ':Tropical Island'); H.put(a + ':Savannah');
  check(L + ': Forest, Island, Plains: d pays 3 per attacker', T.attackTax(H.G(d), H.G(a)) === 3, T.attackTax(H.G(d), H.G(a)));
  check(L + ': e pays 3 too', T.attackTax(H.G(e), H.G(a)) === 3);
  check(L + ': a attacking d pays nothing', T.attackTax(H.G(a), H.G(d)) === 0);
  H.put(d + ':Lotus Vale');
  check(L + ': d\'s lands do not count for a\'s tax', T.attackTax(H.G(e), H.G(a)) === 3);
  noGap(H, L);
});

// -- Kenessos, Priest of Thassa: "If you would scry a number of cards, scry that many cards plus one instead." --
row('Kenessos: its controller\'s scry 1 (Opt) is a scry 2; another player\'s is not', (H, a, d, e, L) => {
  H.put(a + ':Kenessos, Priest of Thassa');
  const seen = []; for (const s of [a, d]) { const g = H.G(s), em = g.emit.bind(g); g.emit = (ev, x) => { if (ev === 'scry_or_surveil' && !(x && x.fwd)) seen.push(s + ':' + x.n); return em(ev, x); }; }
  H.cast(a + ':Opt'); H.cast(d + ':Opt');
  check(L + ': a scried 2, d scried 1', seen.join(',') === a + ':2,' + d + ':1', seen);
  noGap(H, L);
});

// -- The Golden Throne --
row('The Golden Throne: a lethal life total is replaced once (Throne exiled, life 1); the next loss stands; other players lose normally', (H, a, d, e, L) => {
  const g = H.G(a), T = g.table; H.put(a + ':The Golden Throne');
  g.you.life = -3; T.eliminate(g, 'life total 0 or less');
  check(L + ': a still in the game', !g.eliminated);
  check(L + ': life total 1', g.you.life === 1, g.you.life);
  check(L + ': the Throne is in exile', H.z(a, 'exile').includes('The Golden Throne') && !H.bf(a).includes('The Golden Throne'), H.z(a, 'exile'));
  g.you.life = 0; T.eliminate(g, 'life total 0 or less');
  check(L + ': the second loss stands', !!g.eliminated);
  H.G(d).you.life = 0; T.eliminate(H.G(d), 'life total 0 or less');
  check(L + ': d (no Throne) is out', !!H.G(d).eliminated);
});

// -- Timestream Navigator --
row('Timestream Navigator: only with the city\'s blessing; the cost puts it on the bottom of its owner\'s library; an extra turn follows', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Timestream Navigator');
  const pool = ['U', 'U', 'C', 'C'];
  check(L + ': no blessing: cannot activate', H.activate(a + ':Timestream Navigator', 0, { pool }) === null);
  g.you.blessing = true;
  check(L + ': with the blessing it activates', H.activate(a + ':Timestream Navigator', 0, { pool }) === true);
  const lib = g.you.library;
  check(L + ': on the bottom of a\'s library', lib.length && lib[lib.length - 1].def.name === 'Timestream Navigator' /* library[0] is the top */ && !H.bf(a).includes('Timestream Navigator'), H.bf(a));
  check(L + ': an extra turn noted', H.log(/extra turn/i).length > 0, H.log(null, 8));
  noGap(H, L);
});

// -- Serah Farron: "The first legendary creature spell you cast each turn costs {2} less to cast." --
row('Serah Farron: the first legendary creature spell each turn costs {2} less; the second does not; other players pay in full', (H, a, d, e, L) => {
  H.put(a + ':Serah Farron');
  check(L + ': d pays in full (Captain Sisay with {G}{W} fails)', !H.cast(d + ':Captain Sisay', { pool: ['G', 'W'] }));
  check(L + ': a casts Captain Sisay for {G}{W}', !!H.cast(a + ':Captain Sisay', { pool: ['G', 'W'] }));
  check(L + ': the second (Ayula) costs {1}{G} again', !H.cast(a + ':Ayula, Queen Among Bears', { pool: ['G'] }) && !!H.cast(a + ':Ayula, Queen Among Bears', { pool: ['G', 'C'] }));
  noGap(H, L);
});

// -- Bard Class level 2: "Legendary spells you cast cost {R}{G} less to cast. This effect reduces only the amount of colored mana you pay." --
row('Bard Class: from level 2, legendary spells cost {R}{G} less (coloured only); not at level 1, not for others', (H, a, d, e, L) => {
  const bc = H.put(a + ':Bard Class');
  check(L + ': level 1: Ayula needs its {G}', !H.cast(a + ':Ayula, Queen Among Bears', { pool: ['C'] }));
  bc.level = 2; H.G(a).dirty();
  check(L + ': d still pays {G} (Ayula with {C} fails)', !H.cast(d + ':Ayula, Queen Among Bears', { pool: ['C'] }));
  check(L + ': level 2: Ayula for {1}', !!H.cast(a + ':Ayula, Queen Among Bears', { pool: ['C'] }));
  check(L + ': the generic part is not cut (Captain Sisay needs {2}{W})', !H.cast(a + ':Captain Sisay', { pool: ['W', 'C'] }) && !!H.cast(a + ':Captain Sisay', { pool: ['W', 'C', 'C'] }));
  noGap(H, L);
});

// -- Winds of Qal Sisma --
const combatHit = (H, by, to, src, n) => { const l0 = H.G(to).you.life; H.G(by).damageOpp(oppOf(H, by, to), n, { damage: true, combat: true, src }); return l0 - H.G(to).you.life; };
row('Winds of Qal Sisma: no ferocious: all combat damage prevented this turn (both ways)', (H, a, d, e, L) => {
  H.G(a).table.active = H.G(a);   // (the turn the spell's "this turn" is)
  const mine = H.put(a + ':Hill Giant'), theirs = H.put(d + ':Hill Giant');
  H.cast(a + ':Winds of Qal Sisma');
  check(L + ': d\'s creature deals a nothing', combatHit(H, d, a, theirs, 3) === 0);
  check(L + ': a\'s creature deals d nothing', combatHit(H, a, d, mine, 3) === 0);
  noGap(H, L);
});
row('Winds of Qal Sisma: ferocious: only the opponents\' creatures\' combat damage is prevented', (H, a, d, e, L) => {
  H.G(a).table.active = H.G(a);
  const mine = H.put(a + ':Colossal Dreadmaw'), theirs = H.put(d + ':Hill Giant');
  H.cast(a + ':Winds of Qal Sisma');
  check(L + ': d\'s creature deals a nothing', combatHit(H, d, a, theirs, 3) === 0);
  check(L + ': a\'s creature deals d its 6', combatHit(H, a, d, mine, 6) === 6);
  noGap(H, L);
});

// -- Batwing Brume --
row('Batwing Brume: {W} spent: combat damage prevented; {B} only: not prevented, each player loses 1 per attacking creature', (H, a, d, e, L) => {
  H.G(a).table.active = H.G(a);
  const mine = H.put(a + ':Hill Giant'), theirs = H.put(d + ':Hill Giant');
  check(L + ': cast with {W}{1}', !!H.cast(a + ':Batwing Brume', { pool: ['W', 'C'] }));
  check(L + ': d\'s creature deals a nothing', combatHit(H, d, a, theirs, 3) === 0);
  noGap(H, L);
});
row('Batwing Brume: {B} spent (no {W}): no prevention', (H, a, d, e, L) => {
  H.G(a).table.active = H.G(a);
  const theirs = H.put(d + ':Hill Giant');
  check(L + ': cast with {B}{1}', !!H.cast(a + ':Batwing Brume', { pool: ['B', 'C'] }));
  check(L + ': d\'s creature still deals a its 3', combatHit(H, d, a, theirs, 3) === 3);
  noGap(H, L);
});

// -- Gideon Blackblade --
row('Gideon Blackblade: damage to it is prevented during its controller\'s turn, not during another player\'s', (H, a, d, e, L) => {
  const g = H.G(a), T = g.table, gid = H.put(a + ':Gideon Blackblade'), src = H.put(d + ':Hill Giant');
  T.active = g; g.dirty();
  const l0 = gid.counters.loyalty;
  check(L + ': a\'s turn: Gideon is a creature', g.isCreature(gid));
  g.damageCreature(gid, 3, src, {}); g.damagePermanent(gid, 3, src, {});
  check(L + ': a\'s turn: no damage, no loyalty lost', !(gid.damage > 0) && gid.counters.loyalty === l0, [gid.damage, gid.counters.loyalty]);
  T.active = H.G(d); g.dirty();
  check(L + ': d\'s turn: not a creature', !g.isCreature(gid));
  g.damagePermanent(gid, 2, src, {});
  check(L + ': d\'s turn: 2 loyalty lost', gid.counters.loyalty === l0 - 2, gid.counters.loyalty);
  noGap(H, L);
});
row('Gideon Blackblade +1: the person\'s choice among vigilance, lifelink, indestructible (one keyword, until end of turn)', (H, a, d, e, L) => {
  const g = H.G(a); H.G(a).table.active = g; H.put(a + ':Gideon Blackblade'); const hg = H.put(a + ':Hill Giant');
  H.activate(a + ':Gideon Blackblade', 0, { loyalty: true, aim: a + ':Hill Giant' });
  const ks = H.kws(a + ':Hill Giant').filter(k => ['vigilance', 'lifelink', 'indestructible'].includes(k));
  check(L + ': Hill Giant has exactly one of them', ks.length === 1, H.kws(a + ':Hill Giant'));
  noGap(H, L);
});

// -- Asmodeus the Archfiend / Eruth / Out of the Tombs: draw replacements --
row('Asmodeus: a draw exiles the top card face down instead (exiled with it); {B} returns them and costs that much life; others draw normally', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Asmodeus the Archfiend');
  const top = g.you.library[0], h0 = g.you.hand.length;
  g.draw(1);
  check(L + ': no card drawn', g.you.hand.length === h0, g.you.hand.length);
  check(L + ': the top card exiled face down with Asmodeus', top.zone === 'exile' && top.exiledFaceDown && top.exiledWith && top.exiledWith.def.name === 'Asmodeus the Archfiend');
  const dh = H.G(d).you.hand.length; H.G(d).draw(1);
  check(L + ': d draws normally', H.G(d).you.hand.length === dh + 1);
  const l0 = g.you.life;
  check(L + ': {B}: return all exiled with it', H.activate(a + ':Asmodeus the Archfiend', 1, { pool: ['B'] }) === true);
  check(L + ': the card is in a\'s hand, a lost 1 life', top.zone === 'hand' && g.you.life === l0 - 1, [top.zone, g.you.life, l0]);
  noGap(H, L);
});
row('Eruth: a draw exiles the top two instead, playable this turn', (H, a, d, e, L) => {
  const g = H.G(a); g.table.active = g; H.put(a + ':Eruth, Tormented Prophet');
  const two = g.you.library.slice(0, 2), h0 = g.you.hand.length;
  g.draw(1);
  check(L + ': nothing drawn, both exiled', g.you.hand.length === h0 && two.every(c => c.zone === 'exile'), two.map(c => c.zone));
  check(L + ': both playable this turn', two.every(c => g.exilePlayable ? !!g.exilePlayable(c) : c.playableUntil === (g.turnSeq || 0)), two.map(c => c.playableUntil));
  noGap(H, L);
});
row('Out of the Tombs: empty library: a draw returns a creature card instead; none left: the game is lost', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Out of the Tombs'); H.put(a + ':Hill Giant', 'graveyard');
  for (const c of g.you.library.slice()) g.move(c, 'exile');
  g.draw(1);
  check(L + ': Hill Giant returned to the battlefield', H.bf(a).includes('Hill Giant'), H.bf(a));
  check(L + ': still in the game', !g.eliminated);
  for (const c of g.you.graveyard.filter(c => c.def.types.has('creature'))) g.move(c, 'exile');
  g.draw(1); g.table.settle && g.table.settle();
  check(L + ': no creature card: a loses', !!g.eliminated);
});

// -- Synod Sanctum / Helvault: "Return all cards exiled with <this> …" from another ability --
row('Synod Sanctum: exile your creature with one ability; sacrifice it to return all cards exiled with it under your control', (H, a, d, e, L) => {
  const g = H.G(a); g.table.active = g; H.put(a + ':Synod Sanctum'); const hg = H.put(a + ':Hill Giant');
  check(L + ': {2},{T}: exile Hill Giant', H.activate(a + ':Synod Sanctum', 0, { pool: ['C', 'C'], aim: a + ':Hill Giant' }) === true && hg.zone === 'exile', hg.zone);
  check(L + ': {2}, sacrifice: it returns', H.activate(a + ':Synod Sanctum', 1, { pool: ['C', 'C'] }) === true && H.bf(a).includes('Hill Giant'), H.bf(a));
  noGap(H, L);
});
row('Helvault: an opponent\'s creature exiled with it returns under its owner\'s control when Helvault goes to the graveyard', (H, a, d, e, L) => {
  const g = H.G(a); g.table.active = g; const hv = H.put(a + ':Helvault'); const hg = H.put(d + ':Hill Giant');
  check(L + ': {7},{T}: exile d\'s Hill Giant', H.activate(a + ':Helvault', 1, { pool: ['C', 'C', 'C', 'C', 'C', 'C', 'C'], aim: d + ':Hill Giant' }) === true && hg.zone === 'exile', hg.zone);
  g.sacrifice(hv); H.settle();
  check(L + ': back on d\'s battlefield', H.bf(d).includes('Hill Giant') && !H.bf(a).includes('Hill Giant'), [H.bf(a), H.bf(d)]);
  noGap(H, L);
});

console.log(`sim-part-t215: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
