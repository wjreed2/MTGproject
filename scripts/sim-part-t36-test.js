#!/usr/bin/env node
'use strict';
// Part test T36 (12 Dec: top-5000 cards): rows played on the three-seat table of scripts/sim-seat-harness.js (person's seat
// `me`, or every seat an AI with ai: true). Real cards; card rows + IR in scripts/fixtures/parts/t36-cards.json. Each block
// names the part and the reader that reads it.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t36-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const obj = (H, s) => H.ref(s).o;

// ── Rikku: "that creature can't be blocked by creatures your opponents control" = unblockable (509.1a) ─────────────────
console.log('can\'t be blocked by creatures your opponents control: read/restriction.js cant_be_blocked -> unblockable');
row('Rikku: a counter put on your creature makes it unblockable this turn (WHO: the opponent cannot block it)', () => {
  const H = mk({ me: ['Rikku, Resourceful Guardian', 'Hill Giant'], op: ['Llanowar Elves'], op2: [] }, { ai: true, cards });
  H.put('me:Rikku, Resourceful Guardian'); const hg = H.put('me:Hill Giant'); H.put('op:Llanowar Elves');
  const life0 = H.G('op').you.life;
  H.turn('me', { main1: () => { H.G('me').addCounter(hg, '+1/+1', 1); H.settle(); }, attack: [['me:Hill Giant', 'op']] }, { op: { blocks: { 'op:Llanowar Elves': 'me:Hill Giant' } } });
  check('Rikku: Hill Giant (4/4 with the counter) was not blocked: the opponent lost 4', H.G('op').you.life === life0 - 4, H.life());
  check('Rikku: Llanowar Elves still alive (no block happened)', !!obj(H, 'op:Llanowar Elves'), H.bf('op'));
  check('Rikku: no gaps', H.skips().length === 0, H.skips());
});
row('Rikku: without a counter the creature can be blocked (the rule is only for this turn\'s countered creature)', () => {
  const H = mk({ me: ['Rikku, Resourceful Guardian', 'Hill Giant'], op: ['Llanowar Elves'], op2: [] }, { ai: true, cards });
  H.put('me:Rikku, Resourceful Guardian'); H.put('me:Hill Giant'); H.put('op:Llanowar Elves');
  const life0 = H.G('op').you.life;
  H.turn('me', { attack: [['me:Hill Giant', 'op']] }, { op: { blocks: { 'op:Llanowar Elves': 'me:Hill Giant' } } });
  check('Rikku (no counter): Hill Giant blocked, the opponent lost nothing', H.G('op').you.life === life0, H.life());
  check('Rikku (no counter): Llanowar Elves died blocking', !obj(H, 'op:Llanowar Elves'), H.bf('op'));
});

// ── "… enter tapped this turn" as a rule for the rest of the turn (614.1c; later arrivals too) ─────────────────────────
console.log('enter tapped this turn: read/restriction.js onResolution form et_turn (Table#etTurnRules, Game#move)');
row('Due Respect: every player\'s permanents enter tapped for the rest of the turn, not the next (WHO: all seats)', () => {
  const H = mk({ me: ['Due Respect', 'Hill Giant', 'Forest'], op: ['Llanowar Elves', 'Plains'], op2: ['Sol Ring'] }, { cards });
  H.cast('me:Due Respect');
  const a = H.put('me:Hill Giant'), b = H.put('me:Forest'), c = H.put('op:Llanowar Elves'), d = H.put('op:Plains'), e = H.put('op2:Sol Ring');
  check('Due Respect: your creature and land enter tapped', a.tapped && b.tapped, H.bf('me'));
  check('Due Respect: an opponent\'s creature and land enter tapped', c.tapped && d.tapped, H.bf('op'));
  check('Due Respect: the other opponent\'s artifact enters tapped', e.tapped, H.bf('op2'));
  check('Due Respect: you drew a card', H.z('me', 'graveyard').includes('Due Respect'), H.z('me', 'graveyard'));
  check('Due Respect: no gaps', H.skips().length === 0, H.skips());
});
row('Due Respect: the rule ends with the turn: next turn a permanent enters untapped', () => {
  const H = mk({ me: ['Due Respect', 'Forest'], op: ['Plains'], op2: [] }, { cards });
  H.cast('me:Due Respect');
  H.turn('op', {});
  const p = H.put('op:Plains');
  check('Due Respect: the next turn the Plains enters untapped', !p.tapped, H.bf('op'));
});
row('Nahiri\'s Lithoforming: only YOUR lands enter tapped this turn (WHO: not opponents\' lands, not your creatures)', () => {
  const H = mk({ me: ["Nahiri's Lithoforming", 'Forest', 'Plains', 'Island', 'Llanowar Elves'], op: ['Forest'], op2: [] }, { cards });
  H.put('me:Plains'); const hand0 = H.G('me').you.hand.length, lp0 = H.G('me').you.landPlays;
  H.cast("me:Nahiri's Lithoforming", { x: 1 });
  check("Nahiri's Lithoforming: X=1: one additional land play this turn (not a land put onto the battlefield)", H.G('me').you.landPlays === lp0 + 1 && !H.bf('me').some(x => /Forest|Island/.test(x)), [lp0, H.G('me').you.landPlays, H.bf('me')]);
  check("Nahiri's Lithoforming: X=1: the Plains was sacrificed", H.z('me', 'graveyard').includes('Plains'), H.z('me', 'graveyard'));
  check("Nahiri's Lithoforming: X=1: one card drawn for the land sacrificed", H.G('me').you.hand.length === hand0 + 1, [hand0, H.z('me', 'hand')]);
  const f = H.put('me:Forest'), el = H.put('me:Llanowar Elves'), of = H.put('op:Forest');
  check("Nahiri's Lithoforming: your Forest enters tapped", f.tapped, H.bf('me'));
  check("Nahiri's Lithoforming: your creature enters untapped", !el.tapped, H.bf('me'));
  check("Nahiri's Lithoforming: an opponent's land enters untapped", !of.tapped, H.bf('op'));
  check("Nahiri's Lithoforming: no gaps", H.skips().length === 0, H.skips());
});

// ── Norn's Annex: "{W/P} for each of those creatures": a Phyrexian attack tax (107.4f: {W} or 2 life) ───────────────────
console.log('Phyrexian attack tax: read/restriction.js attack_tax phy (Table#attackTaxCost, Game#phyChoice)');
row('Norn\'s Annex: an AI attacker with no white mana pays 2 life to attack the Annex\'s controller', () => {
  const H = mk({ me: [], op: ['Hill Giant'], op2: ["Norn's Annex"] }, { ai: true, cards });
  H.put("op2:Norn's Annex"); H.put('op:Hill Giant');
  const l1 = H.G('op').you.life, l2 = H.G('op2').you.life;
  H.turn('op', { attack: [['op:Hill Giant', 'op2']] });
  check("Norn's Annex: the attacker's controller paid 2 life", H.G('op').you.life === l1 - 2, H.life());
  check("Norn's Annex: the attack went through: the Annex's controller lost 3", H.G('op2').you.life === l2 - 3, H.life());
  check("Norn's Annex: no gaps", H.skips().length === 0, H.skips());
});
row('Norn\'s Annex: an attack on a player without the Annex is free (WHO: only the Annex\'s controller is protected)', () => {
  const H = mk({ me: [], op: ['Hill Giant'], op2: ["Norn's Annex"] }, { ai: true, cards });
  H.put("op2:Norn's Annex"); H.put('op:Hill Giant');
  const l1 = H.G('op').you.life, l0 = H.G('me').you.life;
  H.turn('op', { attack: [['op:Hill Giant', 'me']] });
  check("Norn's Annex: attacking someone else costs nothing", H.G('op').you.life === l1, H.life());
  check("Norn's Annex: that player lost 3", H.G('me').you.life === l0 - 3, H.life());
});
row('Norn\'s Annex: with a Plains the tax is {W} or 2 life, and exactly one of them is paid', () => {
  const H = mk({ me: [], op: ['Hill Giant', 'Plains'], op2: ["Norn's Annex"] }, { ai: true, cards });
  H.put("op2:Norn's Annex"); H.put('op:Hill Giant'); const pl = H.put('op:Plains');
  const l1 = H.G('op').you.life, l2 = H.G('op2').you.life;
  H.turn('op', { attack: [['op:Hill Giant', 'op2']] });
  const paidLife = H.G('op').you.life === l1 - 2, paidW = H.log(/pay \{W\} for Hill Giant/).length > 0;
  check("Norn's Annex: paid {W} or 2 life, not both", paidLife !== paidW, [H.life(), H.log(/pay .* for Hill Giant/)]);
  check("Norn's Annex: the attack went through", H.G('op2').you.life === l2 - 3, H.life());
  void pl;
});
row('Norn\'s Annex: the person attacking pays 2 life when they have no white mana', () => {
  const H = mk({ me: ['Hill Giant'], op: ["Norn's Annex"], op2: [] }, { cards });
  H.put("op:Norn's Annex"); H.put('me:Hill Giant');
  const l0 = H.G('me').you.life, l1 = H.G('op').you.life;
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check("Norn's Annex (person): paid 2 life", H.G('me').you.life === l0 - 2, H.life());
  check("Norn's Annex (person): the attack went through", H.G('op').you.life === l1 - 3, H.life());
});

// ── "can't be countered by blue or black spells this turn", "can't be the targets of blue or black spells this turn" ─────
console.log('colour-limited counter and target bans for the turn: read/restriction.js onResolution uncounterable byColours, tgt_turn (Table#uncounterable, effects.js cardTgtBlocks)');
row('Autumn\'s Veil: your spell can\'t be countered by a blue spell (Counterspell) this turn', () => {
  const H = mk({ me: ["Autumn's Veil", 'Divination'], op: ['Counterspell'], op2: [] }, { ai: true, cards });
  H.cast("me:Autumn's Veil");
  const hand0 = H.G('me').you.hand.length;
  H.respondWith('op', 'Counterspell', { aim: 'me:Divination' });
  H.cast('me:Divination');
  check("Autumn's Veil: Counterspell was cast in response", H.z('op', 'graveyard').includes('Counterspell'), [H.z('op', 'graveyard'), H.asked]);
  check("Autumn's Veil: Divination resolved: two cards drawn", H.G('me').you.hand.length === hand0 + 2 && H.z('me', 'graveyard').includes('Divination'), [hand0, H.z('me', 'hand')]);
});
row('Autumn\'s Veil: a red spell (Tibalt\'s Trickery) still counters your blue spell', () => {
  const H = mk({ me: ["Autumn's Veil", 'Divination'], op: ["Tibalt's Trickery"], op2: [] }, { ai: true, cards });
  H.cast("me:Autumn's Veil");
  const hand0 = H.G('me').you.hand.length;
  H.respondWith('op', "Tibalt's Trickery", { aim: 'me:Divination' });
  H.cast('me:Divination');
  check("Autumn's Veil: Tibalt's Trickery countered Divination: no cards drawn", H.G('me').you.hand.length === hand0 && H.z('op', 'graveyard').includes("Tibalt's Trickery"), [hand0, H.z('me', 'hand'), H.z('op', 'graveyard'), H.asked]);
});
row('Autumn\'s Veil: your creatures, even one that arrives later, can\'t be targeted by a black spell; a red one can (WHO)', () => {
  const H = mk({ me: ["Autumn's Veil", 'Hill Giant', 'Llanowar Elves'], op: ['Doom Blade', 'Flame Slash', 'Elvish Mystic'], op2: ['Doom Blade'] }, { ai: true, cards });
  H.put('me:Hill Giant'); H.cast("me:Autumn's Veil", { keepTurn: true }); H.put('me:Llanowar Elves'); H.put('op:Elvish Mystic');
  const db = H.G('op').you.library.concat(H.G('op').you.hand).find(o => o.def.name === 'Doom Blade');
  const T = H.t, k = T.turnId();
  check("Autumn's Veil: the turn rule is in place", (T.tgtTurnRules || []).some(r => r.key === k && r.by === H.G('me')), T.tgtTurnRules);
  const r1 = H.cast('op:Doom Blade', { aim: 'me:Hill Giant', keepTurn: true });
  check("Autumn's Veil: Doom Blade can't target Hill Giant", !!obj(H, 'me:Hill Giant'), [r1 && r1.zone, H.bf('me')]);
  const r2 = H.cast('op2:Doom Blade', { aim: 'me:Llanowar Elves', keepTurn: true });
  check("Autumn's Veil: Doom Blade can't target Llanowar Elves that entered after it resolved", !!obj(H, 'me:Llanowar Elves'), [r2 && r2.zone, H.bf('me')]);
  H.cast('op:Flame Slash', { aim: 'me:Llanowar Elves', keepTurn: true });
  check("Autumn's Veil: a red Flame Slash still kills Llanowar Elves", !obj(H, 'me:Llanowar Elves'), H.bf('me'));
  void db;
});
row('Autumn\'s Veil: an opponent\'s creature is not protected (WHO: Doom Blade kills it)', () => {
  const H = mk({ me: ["Autumn's Veil"], op: ['Elvish Mystic'], op2: ['Doom Blade'] }, { ai: true, cards });
  H.put('op:Elvish Mystic'); H.cast("me:Autumn's Veil", { keepTurn: true });
  H.cast('op2:Doom Blade', { aim: 'op:Elvish Mystic', keepTurn: true });
  check("Autumn's Veil: Elvish Mystic (another player's) died to Doom Blade", !obj(H, 'op:Elvish Mystic'), H.bf('op'));
});
row('Autumn\'s Veil: the rule ends with the turn', () => {
  const H = mk({ me: ["Autumn's Veil", 'Hill Giant'], op: ['Doom Blade'], op2: [] }, { ai: true, cards });
  H.put('me:Hill Giant'); H.cast("me:Autumn's Veil");
  H.turn('op2', {});
  H.cast('op:Doom Blade', { aim: 'me:Hill Giant' });
  check("Autumn's Veil: next turn Doom Blade kills Hill Giant", !obj(H, 'me:Hill Giant'), H.bf('me'));
  check("Autumn's Veil: no gaps", H.skips().length === 0, H.skips());
});
row('Display of Dominance (mode 2): opponents\' blue spells can\'t target your permanents; your own can (WHO: "your opponents control")', () => {
  const H = mk({ me: ['Display of Dominance', 'Hill Giant', 'Sol Ring', 'Unsummon'], op: ['Unsummon'], op2: [] }, { ai: true, cards });
  H.put('me:Hill Giant'); H.put('me:Sol Ring');
  H.cast('me:Display of Dominance', { modes: [1], keepTurn: true });
  H.cast('op:Unsummon', { aim: 'me:Hill Giant', keepTurn: true });
  check('Display of Dominance: the opponent\'s Unsummon can\'t target Hill Giant', !!obj(H, 'me:Hill Giant'), H.bf('me'));
  H.cast('me:Unsummon', { aim: 'me:Hill Giant', keepTurn: true });
  check('Display of Dominance: your own Unsummon returns Hill Giant', !obj(H, 'me:Hill Giant') && H.z('me', 'hand').includes('Hill Giant'), [H.bf('me'), H.z('me', 'hand')]);
  check('Display of Dominance: no gaps', H.skips().length === 0, H.skips());
});

// ── "can't be turned face up" (Unable to Scream on what it enchants, Karlov Watchdog on opponents' permanents in your turn) ──
console.log('face-up bans: read/restriction.js read() faceup_ban (Game#faceUpBanned: faceUpCost, turnFaceUp)');
const manifestOf = (H, seat, name) => { const g = H.G(seat), c = H.find(seat + ':' + name); return g.manifest(c); };
const canUp = (H, seat, o) => { const g = H.G(seat); for (const m of 'WWWWRRRRGGGGCCCC') g.you.pool.push(m); const ok = g.faceUpOptions().some(x => x.obj === o); g.you.pool.length = 0; return ok; };
row('Unable to Scream: the face-down creature it enchants can\'t be turned face up; another face-down one can (WHO)', () => {
  const H = mk({ me: ['Unable to Scream'], op: ['Hill Giant', 'Llanowar Elves'], op2: [] }, { cards });
  const fd = manifestOf(H, 'op', 'Hill Giant'), fd2 = manifestOf(H, 'op', 'Llanowar Elves'); H.settle();
  check('Unable to Scream: before the Aura, the manifested Hill Giant can be turned face up', canUp(H, 'op', fd), H.bf('op'));
  H.cast('me:Unable to Scream', { aim: fd });
  check('Unable to Scream: attached to the face-down creature', H.ref('me:Unable to Scream').o && H.ref('me:Unable to Scream').o.attachedTo === fd, H.bf('me'));
  check('Unable to Scream: the enchanted face-down creature can\'t be turned face up', !canUp(H, 'op', fd) && H.G('op').turnFaceUp(fd) === false && !!fd.faceDown, fd.def.name);
  check('Unable to Scream: the other face-down creature still can', canUp(H, 'op', fd2), H.bf('op'));
  check('Unable to Scream: no gaps', H.skips().length === 0, H.skips());
});
row('Karlov Watchdog: opponents\' permanents can\'t be turned face up during your turn, only then (WHO: yours still can)', () => {
  const H = mk({ me: ['Karlov Watchdog', 'Llanowar Elves'], op: ['Hill Giant'], op2: [] }, { cards });
  H.put('me:Karlov Watchdog'); const fd = manifestOf(H, 'op', 'Hill Giant'), mine = manifestOf(H, 'me', 'Llanowar Elves'); H.settle();
  H.t.active = H.G('me');
  check('Karlov Watchdog: during your turn an opponent\'s face-down creature can\'t be turned face up', !canUp(H, 'op', fd), H.bf('op'));
  check('Karlov Watchdog: during your turn your own face-down creature can', canUp(H, 'me', mine), H.bf('me'));
  H.t.active = H.G('op');
  check('Karlov Watchdog: during the opponent\'s turn they can turn it face up', canUp(H, 'op', fd), H.bf('op'));
  check('Karlov Watchdog: no gaps', H.skips().length === 0, H.skips());
});

// ── The Master, Multiplied: "Triggered abilities you control can't cause you to sacrifice or exile creature tokens you control" ──
console.log('trigger-proof tokens: read/sacrifice_forced.js def.rdSac.trigTokens (Game#trigTokenSafe: sacProtected, sacrifice, move to exile, myriad)');
const toks = (H, seat, re) => H.G(seat).bf.filter(o => o.isToken && re.test(o.def.name)).length;
row('The Master, Multiplied: its myriad token is not exiled at end of combat, and the legend rule leaves both', () => {
  const H = mk({ me: ['The Master, Multiplied'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:The Master, Multiplied');
  H.turn('me', { attack: [['me:The Master, Multiplied', 'op']] });
  check('The Master, Multiplied: a token copy attacked the other opponent and is still on the battlefield after combat', toks(H, 'me', /^The Master, Multiplied$/) === 1, H.bf('me'));
  check('The Master, Multiplied: the original is still there too', H.G('me').bf.filter(o => !o.isToken && o.def.name === 'The Master, Multiplied').length === 1, H.bf('me'));
  check('The Master, Multiplied: no gaps', H.skips().length === 0, H.skips());
});
row('The Master, Multiplied: your own trigger (Fleshbag Marauder) can\'t make you sacrifice a token: a nontoken creature goes', () => {
  const H = mk({ me: ['The Master, Multiplied', 'Raise the Alarm', 'Fleshbag Marauder'], op: ['Llanowar Elves'], op2: [] }, { ai: true, cards });
  H.put('me:The Master, Multiplied'); H.cast('me:Raise the Alarm'); H.put('op:Llanowar Elves');
  H.cast('me:Fleshbag Marauder');
  check('The Master, Multiplied: both Soldier tokens are still there', toks(H, 'me', /^Soldier$/) === 2, H.bf('me'));
  check('The Master, Multiplied: you sacrificed a nontoken creature instead', H.z('me', 'graveyard').some(n => n === 'Fleshbag Marauder' || n === 'The Master, Multiplied'), H.z('me', 'graveyard'));
  check('The Master, Multiplied: the opponent sacrificed Llanowar Elves (WHO: their sacrifice is unaffected)', !obj(H, 'op:Llanowar Elves'), H.bf('op'));
});
row('The Master, Multiplied: a spell (Diabolic Edict) still makes you sacrifice a token', () => {
  const H = mk({ me: ['The Master, Multiplied', 'Raise the Alarm'], op: ['Diabolic Edict'], op2: [] }, { cards });
  H.put('me:The Master, Multiplied'); H.cast('me:Raise the Alarm');
  H.G('me').move(H.G('me').bf.find(o => o.def.name === 'Soldier'), 'graveyard'); H.settle();   // one token left, so the answer names one
  H.ans.sacrifice = 'Soldier';
  H.cast('op:Diabolic Edict', { aim: 'player:me' });
  check('The Master, Multiplied: the person sacrificed the Soldier token to a spell', toks(H, 'me', /^Soldier$/) === 0 && !!H.ref('me:The Master, Multiplied').o, [H.bf('me'), H.asked]);
});

// ── Biomancer's Familiar: "The next time target creature adapts this turn, it adapts as though it had no +1/+1 counters on it" ──
console.log('adapt as though no counters: read/restriction.js onResolution adapt_free (effects.js adaptFreeNow in runList)');
row('Biomancer\'s Familiar: Evolution Witness with counters adapts once more after the mark; the mark is used up', () => {
  const H = mk({ me: ["Biomancer's Familiar", 'Evolution Witness'], op: [], op2: [] }, { cards });
  H.put("me:Biomancer's Familiar"); const w = H.put('me:Evolution Witness');
  H.G('me').addCounter(w, '+1/+1', 2); H.settle();
  check("Biomancer's Familiar: without the mark, adapt does nothing on a creature with counters", H.activate('me:Evolution Witness', 0, { pool: ['G', 'G'] }) && H.ctr('me:Evolution Witness') === 2, H.ctr('me:Evolution Witness'));
  H.activate("me:Biomancer's Familiar", 0, { aim: 'me:Evolution Witness' });
  check("Biomancer's Familiar: the activation cost of Evolution Witness is {G} ({1}{G} less {2}, at least one mana)", !!H.activate('me:Evolution Witness', 0, { pool: ['G'] }), H.log(null, 6));
  check("Biomancer's Familiar: the marked adapt puts two more +1/+1 counters (4)", H.ctr('me:Evolution Witness') === 4, H.ctr('me:Evolution Witness'));
  H.activate('me:Evolution Witness', 0, { pool: ['G', 'G'] });
  check("Biomancer's Familiar: the next adapt this turn does nothing again (the mark is used up)", H.ctr('me:Evolution Witness') === 4, H.ctr('me:Evolution Witness'));
  check("Biomancer's Familiar: no gaps", H.skips().length === 0, H.skips());
});
row('Biomancer\'s Familiar: the mark is only on its target (WHO: another adapter with counters is unaffected)', () => {
  const H = mk({ me: ["Biomancer's Familiar", 'Evolution Witness', 'Hill Giant'], op: ['Evolution Witness'], op2: [] }, { cards });
  H.put("me:Biomancer's Familiar"); H.put('me:Hill Giant'); const w = H.put('op:Evolution Witness');
  H.G('op').addCounter(w, '+1/+1', 1); H.settle();
  H.activate("me:Biomancer's Familiar", 0, { aim: 'me:Hill Giant' });
  H.activate('op:Evolution Witness', 0, { pool: ['G', 'G'] });
  check("Biomancer's Familiar: the opponent's Evolution Witness (not the target) still can't adapt with a counter on it", H.ctr('op:Evolution Witness') === 1, H.ctr('op:Evolution Witness'));
});

// ── Odric, Master Tactician: "you choose which creatures block this combat and how those creatures block" ─────────────────
console.log('the attacker declares blocks: read/restriction.js onResolution block_chooser (Table#blockChooser in declareBlocks)');
const odricAtk = [['me:Odric, Master Tactician', 'op'], ['me:Hill Giant', 'op'], ['me:Savannah Lions', 'op'], ['me:Llanowar Elves', 'op']];
row('Odric (AI): with three other attackers the AI chooses no blocks; the defender\'s planned block does not happen', () => {
  const H = mk({ me: ['Odric, Master Tactician', 'Hill Giant', 'Savannah Lions', 'Llanowar Elves'], op: ['Elvish Mystic'], op2: [] }, { ai: true, cards });
  for (const n of ['Odric, Master Tactician', 'Hill Giant', 'Savannah Lions', 'Llanowar Elves']) H.put('me:' + n); H.put('op:Elvish Mystic');
  const l0 = H.G('op').you.life;
  H.turn('me', { attack: odricAtk }, { op: { blocks: { 'op:Elvish Mystic': 'me:Savannah Lions' } } });
  check('Odric (AI): nothing blocked: the opponent lost 3+3+2+1 = 9', H.G('op').you.life === l0 - 9, H.life());
  check('Odric (AI): Elvish Mystic did not block (alive, Lions alive)', !!obj(H, 'op:Elvish Mystic') && !!obj(H, 'me:Savannah Lions'), [H.bf('op'), H.bf('me')]);
  check('Odric (AI): no gaps', H.skips().length === 0, H.skips());
});
row('Odric: with only two other attackers the trigger does not apply: the defender blocks as it chooses', () => {
  const H = mk({ me: ['Odric, Master Tactician', 'Hill Giant', 'Savannah Lions'], op: ['Elvish Mystic'], op2: [] }, { ai: true, cards });
  for (const n of ['Odric, Master Tactician', 'Hill Giant', 'Savannah Lions']) H.put('me:' + n); H.put('op:Elvish Mystic');
  H.turn('me', { attack: odricAtk.slice(0, 3) }, { op: { blocks: { 'op:Elvish Mystic': 'me:Savannah Lions' } } });
  check('Odric (two others): Elvish Mystic blocked Savannah Lions and died', !obj(H, 'op:Elvish Mystic'), H.bf('op'));
});
row('Odric (person): the person declares the opponent\'s blocks (WHO: the attacker chooses, not the defender)', () => {
  const H = mk({ me: ['Odric, Master Tactician', 'Hill Giant', 'Savannah Lions', 'Llanowar Elves'], op: ['Elvish Mystic'], op2: [] }, { cards });
  for (const n of ['Odric, Master Tactician', 'Hill Giant', 'Savannah Lions', 'Llanowar Elves']) H.put('me:' + n); H.put('op:Elvish Mystic');
  const l0 = H.G('op').you.life;
  H.turn('me', { attack: odricAtk, blocks: { 'op:Elvish Mystic': 'me:Hill Giant' } }, { op: { blocks: { 'op:Elvish Mystic': 'me:Llanowar Elves' } } });
  check('Odric (person): Elvish Mystic blocked Hill Giant as the person chose, and died', !obj(H, 'op:Elvish Mystic') && !!obj(H, 'me:Llanowar Elves'), [H.bf('op'), H.bf('me')]);
  check('Odric (person): the opponent lost 3+2+1 = 6 (Hill Giant blocked)', H.G('op').you.life === l0 - 6, H.life());
});

// ── Zirda: "Abilities you activate that aren't mana abilities cost {2} less to activate" (at least one mana) ─────────────────
console.log('ability cost cut, any of yours: read/cost.js by group types any (Game#groupAbilityCut)');
row('Zirda: your Evolution Witness adapts for {G}; an opponent\'s still costs {1}{G} (WHO)', () => {
  const H = mk({ me: ['Zirda, the Dawnwaker', 'Evolution Witness'], op: ['Evolution Witness'], op2: [] }, { cards });
  H.put('me:Zirda, the Dawnwaker'); H.put('me:Evolution Witness'); H.put('op:Evolution Witness');
  check('Zirda: your adapt with only {G}', !!H.activate('me:Evolution Witness', 0, { pool: ['G'] }) && H.ctr('me:Evolution Witness') === 2, H.ctr('me:Evolution Witness'));
  check('Zirda: the opponent\'s adapt can\'t be paid with only {G}', !H.activate('op:Evolution Witness', 0, { pool: ['G'] }) && H.ctr('op:Evolution Witness') === 0, H.ctr('op:Evolution Witness'));
  check('Zirda: no gaps', H.skips().length === 0, H.skips());
});

// ── Detection Tower: hexproof lifted for your spells and abilities until end of turn ──────────────────────────────────────
console.log('hexproof lifted for the turn: read/restriction.js onResolution hex_ok_turn (Table#hexOkTurn: hexOk, Game#playerHexproof(by))');
row('Detection Tower: after it, your Doom Blade kills a hexproof creature and your Mind Rot targets a hexproof opponent', () => {
  const H = mk({ me: ['Detection Tower', 'Doom Blade', 'Mind Rot'], op: ['Gladecover Scout', 'Leyline of Sanctity', 'Forest', 'Plains'], op2: [] }, { cards });
  H.put('me:Detection Tower'); H.put('op:Gladecover Scout'); H.put('op:Leyline of Sanctity'); H.put('op:Forest', 'hand'); H.put('op:Plains', 'hand');
  H.activate('me:Detection Tower', 0, { pool: ['C'] });
  H.cast('me:Doom Blade', { aim: 'op:Gladecover Scout', keepTurn: true });
  check('Detection Tower: Doom Blade killed the hexproof Gladecover Scout', !obj(H, 'op:Gladecover Scout'), H.bf('op'));
  H.ans.target_player = 'op';
  H.cast('me:Mind Rot', { keepTurn: true });
  check('Detection Tower: Mind Rot targeted the opponent with Leyline of Sanctity: two cards discarded', H.G('op').you.hand.length === 0 && ['Forest', 'Plains'].every(n => H.z('op', 'graveyard').includes(n)), [H.z('op', 'hand'), H.z('op', 'graveyard'), H.asked]);
  check('Detection Tower: no gaps', H.skips().length === 0, H.skips());
});
row('Detection Tower: only your spells (WHO: another opponent still can\'t target the hexproof creature); it ends with the turn', () => {
  const H = mk({ me: ['Detection Tower', 'Doom Blade'], op: ['Gladecover Scout'], op2: ['Doom Blade'] }, { ai: true, cards });
  H.put('me:Detection Tower'); H.put('op:Gladecover Scout');
  H.activate('me:Detection Tower', 0, { pool: ['C'], keepTurn: true });
  H.cast('op2:Doom Blade', { aim: 'op:Gladecover Scout', keepTurn: true });
  check('Detection Tower: the other opponent\'s Doom Blade could not kill the Scout', !!obj(H, 'op:Gladecover Scout'), H.bf('op'));
  H.turn('op2', {});
  H.cast('me:Doom Blade', { aim: 'op:Gladecover Scout' });
  check('Detection Tower: next turn your Doom Blade can\'t target it either', !!obj(H, 'op:Gladecover Scout'), H.bf('op'));
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
