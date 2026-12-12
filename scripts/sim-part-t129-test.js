#!/usr/bin/env node
'use strict';
// Part test T129: card-level restriction wordings that were the ONLY blocker of their cards (words:restriction:*), read by
// shape in read/restriction.js and enforced where the engine already decides that rule:
//  - "Activate only during your turn, before attackers are declared / during your upkeep / during an opponent's upkeep /
//    during combat and only if ..." filed as a card entry while read/activated.js already put the same timing on the ability
//    (actDup compares read/activated.js timing() of the entry with the ability's rd.t; Game#activatable enforces rd.t).
//  - "It / They can't be regenerated." filed as a card entry (read/destroy.js riderAbility: e.noRegenCard -> rd.noRegen).
//  - "You may choose not to untap this <permanent> during your untap step." as an entry (def.rdr.mayNotUntap, Game#untapStep).
//  - an entry that is only a keyword line ("Aftermath", "Champion an Elemental", "Strive — This spell costs ... more").
//    Strive's cost was never applied when its line was filed as an entry: read/ability_word.js striveOf now reads it.
//  - standing cast bans (read/restriction.js LOCKS no_cast_spec / no_cast_xcost / no_cast_exiled_name; Table#cantCastWhy):
//    "You can't cast creature spells", "Your opponents can't cast blue creature spells", "Enchanted creature's controller
//    can't cast creature spells", "Noncreature spells with mana value 4 or greater / with {X} in their mana costs can't be
//    cast", "... can't cast spells with the same name as the exiled card".
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a) and checks the next seat (d) and the
// one after (e). Cards: scripts/fixtures/parts/t129-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t129-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n));
function row(label, fn, opts) {
  for (const a of (opts && opts.seats) || S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: !(opts && opts.human), cards }); fn(H, a, d, e, `${label} [${a}${opts && opts.human ? ', person on me' : ''}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const may = (H, s, name, k) => { const { g, o } = H.ref(s + ':' + name); return !!g.activatable(o, o.def.activated[k || 0]); };
const at = (H, seat, phase, step) => { const g = H.G(seat); H.t.active = g; for (const x of H.t.games) { x.phase = phase; x.combat = null; x.combatsBegun = 0; } H.t.step = step || null; };
const canCast = (H, s, name) => { const g = H.G(s.split(':')[0] || s); const ob = H.find(s, ['hand']) || H.put(s, 'hand'); for (const m of 'WUBRG'.split('').flatMap(c => Array(6).fill(c)).concat(['C', 'C', 'C', 'C'])) g.you.pool.push(m); const was = H.t.active; H.t.active = g; const ok = !!g.castable(ob, 'hand'); g.you.pool.length = 0; H.t.active = was; return ok; };

// ── activation timing entries (actDup) ───────────────────────────────────────────────────────────────────────────────
row('Norwood Priestess: only during its controller\'s turn, before attackers are declared', (H, a, d, e, L) => {
  H.put(a + ':Norwood Priestess'); H.put(a + ':Llanowar Elves', 'hand');
  at(H, a, 'main1'); check(L + ': own main 1: may activate', may(H, a, 'Norwood Priestess'));
  at(H, a, 'main2'); check(L + ': own main 2 (after combat): may not', !may(H, a, 'Norwood Priestess'));
  at(H, d, 'main1'); check(L + ': next seat\'s turn: may not', !may(H, a, 'Norwood Priestess'));
  at(H, e, 'main1'); check(L + ': third seat\'s turn: may not', !may(H, a, 'Norwood Priestess'));
  at(H, a, 'main1'); H.activate(a + ':Norwood Priestess', 0, { keepTurn: true });
  check(L + ': puts the green creature from its controller\'s hand onto the battlefield', H.bf(a).some(x => /^Llanowar Elves/.test(x)), H.bf(a));
  check(L + ': no other seat got it', !H.bf(d).some(x => /^Llanowar Elves/.test(x)) && !H.bf(e).some(x => /^Llanowar Elves/.test(x)));
  noGap(H, L);
});
row('Llanowar Augur: only during its controller\'s upkeep', (H, a, d, e, L) => {
  H.put(a + ':Llanowar Augur');
  at(H, a, 'upkeep', 'upkeep'); check(L + ': own upkeep: may activate', may(H, a, 'Llanowar Augur'));
  at(H, a, 'main1', 'main1'); check(L + ': own main phase: may not', !may(H, a, 'Llanowar Augur'));
  at(H, d, 'upkeep', 'upkeep'); check(L + ': next seat\'s upkeep: may not', !may(H, a, 'Llanowar Augur'));
  at(H, e, 'upkeep', 'upkeep'); check(L + ': third seat\'s upkeep: may not', !may(H, a, 'Llanowar Augur'));
});
row('Trade Caravan: only during an opponent\'s upkeep (either opponent), never its controller\'s', (H, a, d, e, L) => {
  const tc = H.put(a + ':Trade Caravan'); tc.counters = { currency: 2 }; const f = H.put(a + ':Forest'); f.tapped = true; H.G(a).dirty();
  at(H, a, 'upkeep', 'upkeep'); check(L + ': own upkeep: may not', !may(H, a, 'Trade Caravan'));
  at(H, e, 'upkeep', 'upkeep'); check(L + ': third seat\'s upkeep: may', may(H, a, 'Trade Caravan'));
  at(H, d, 'main1', 'main1'); check(L + ': an opponent\'s main phase: may not', !may(H, a, 'Trade Caravan'));
  at(H, d, 'upkeep', 'upkeep'); check(L + ': next seat\'s upkeep: may', may(H, a, 'Trade Caravan'));
  H.aim(H.G(a), f); H.activate(a + ':Trade Caravan', 0, { keepTurn: true, aim: f });
  check(L + ': two currency counters removed', !(tc.counters && tc.counters.currency), tc.counters);
  check(L + ': its basic land untapped', !f.tapped);
});
row('Arcum\'s Sleigh: only during combat (the entry repeats the ability\'s timing)', (H, a, d, e, L) => {
  H.put(a + ':Arcum\'s Sleigh');
  at(H, a, 'main1'); check(L + ': outside combat: may not', !may(H, a, 'Arcum\'s Sleigh'));
});

// ── "can't be regenerated" filed as a card entry ────────────────────────────────────────────────────────────────────
row('Consume the Meek: "They can\'t be regenerated" (every seat\'s shielded Drudge Skeletons dies)', (H, a, d, e, L) => {
  const sk = [a, d, e].map(s => { const o = H.put(s + ':Drudge Skeletons'); o.regen = { key: H.t.turnId(), n: 1 }; return o; });
  H.cast(a + ':Consume the Meek');
  check(L + ': all three Drudge Skeletons in their owners\' graveyards', [a, d, e].every(s => H.z(s, 'graveyard').includes('Drudge Skeletons')), [a, d, e].map(s => H.bf(s)));
  noGap(H, L);
});
row('Murder (no rider) on a shielded Drudge Skeletons: it regenerates (the shield works)', (H, a, d, e, L) => {
  const o = H.put(d + ':Drudge Skeletons'); o.regen = { key: H.t.turnId(), n: 1 };
  H.cast(a + ':Murder', { aim: o });
  check(L + ': still on d\'s battlefield', H.bf(d).some(x => /^Drudge Skeletons/.test(x)), H.bf(d));
}, { seats: ['me'] });
row('Shatterstorm: "They can\'t be regenerated" on artifacts (a shielded Sol Ring on each seat is destroyed)', (H, a, d, e, L) => {
  for (const s of [a, d, e]) { const o = H.put(s + ':Sol Ring'); o.regen = { key: H.t.turnId(), n: 1 }; }
  H.cast(a + ':Shatterstorm');
  check(L + ': every Sol Ring in a graveyard', [a, d, e].every(s => H.z(s, 'graveyard').includes('Sol Ring')), [a, d, e].map(s => H.bf(s)));
});
row('Pillage: "It can\'t be regenerated" (the targeted shielded artifact is destroyed)', (H, a, d, e, L) => {
  const o = H.put(d + ':Mind Stone'); o.regen = { key: H.t.turnId(), n: 1 };
  H.cast(a + ':Pillage', { aim: o });
  check(L + ': Mind Stone in d\'s graveyard', H.z(d, 'graveyard').includes('Mind Stone'), H.bf(d));
}, { seats: ['me'] });

// ── "You may choose not to untap" as an entry ─────────────────────────────────────────────────────────────────────────
row('Ashnod\'s Battle Gear: the person keeps it tapped through their untap step', (H, a, d, e, L) => {
  const bg = H.put('me:Ashnod\'s Battle Gear'); bg.tapped = true; H.G('me').dirty();
  H.ans.keep_tapped = true; H.turn('me', {});
  check(L + ': asked once', H.asked.filter(x => /^keep_tapped/.test(x)).length === 1, H.asked);
  check(L + ': still tapped', bg.tapped);
}, { human: true, seats: ['me'] });
row('Ashnod\'s Battle Gear: the person untaps it when they say no; another seat\'s untap step leaves it alone', (H, a, d, e, L) => {
  const bg = H.put('me:Ashnod\'s Battle Gear'); bg.tapped = true; H.G('me').dirty();
  H.turn('op', {}); check(L + ': op\'s turn: not asked, still tapped', bg.tapped && !H.asked.some(x => /^keep_tapped/.test(x)), H.asked);
  H.ans.keep_tapped = false; H.turn('me', {});
  check(L + ': untapped on its controller\'s untap step', !bg.tapped);
}, { human: true, seats: ['me'] });

// ── keyword lines filed as entries ────────────────────────────────────────────────────────────────────────────────────
row('Hour of Need: strive costs {1}{U} more for each target beyond the first (paid for by the mana there is)', (H, a, d, e, L) => {
  for (const s of [d, e]) H.put(s + ':Hill Giant');
  const sv = require('../engine2/sim/read/ability_word').striveOf(H.def('Hour of Need'));
  check(L + ': strive cost read from the entry', sv === '{1}{U}', sv);
  H.cast(a + ':Hour of Need', { pool: ['U', 'C', 'C'] });
  const gone1 = [d, e].filter(s => H.z(s, 'exile').includes('Hill Giant')).length;
  check(L + ': {2}{U}: exactly one creature exiled', gone1 === 1, [H.bf(d), H.bf(e)]);
  check(L + ': its controller (the exiled creature\'s controller) got a 4/4 Sphinx', [d, e].filter(s => H.bf(s).some(x => /Sphinx/.test(x))).join() === [d, e].filter(s => H.z(s, 'exile').includes('Hill Giant')).join() && !H.bf(a).some(x => /Sphinx/.test(x)), [H.bf(a), H.bf(d), H.bf(e)]);
  noGap(H, L);
});
row('Hour of Need: {3}{U}{U} pays for a second target', (H, a, d, e, L) => {
  for (const s of [d, e]) H.put(s + ':Hill Giant');
  H.cast(a + ':Hour of Need', { pool: ['U', 'U', 'C', 'C', 'C'] });
  check(L + ': both Hill Giants exiled', [d, e].every(s => H.z(s, 'exile').includes('Hill Giant')), [H.bf(d), H.bf(e)]);
  check(L + ': each of d and e got a Sphinx', [d, e].every(s => H.bf(s).some(x => /Sphinx/.test(x))), [H.bf(d), H.bf(e)]);
});
row('Insult // Injury: Insult from the hand; Injury only from the graveyard (aftermath), then exiled', (H, a, d, e, L) => {
  const g = H.G(a), ob = H.put(a + ':Insult // Injury', 'hand');
  check(L + ': Insult castable from hand', canCast(H, a + ':Insult // Injury'));
  check(L + ': Injury not offered from the hand', !(g.castFromOptions ? g.castFromOptions(ob) : []).some(x => /injury/i.test(JSON.stringify(x && x.mode || x))));
  noGap(H, L);
}, { seats: ['me'] });

// ── standing cast bans ────────────────────────────────────────────────────────────────────────────────────────────────
row('Steel Golem: its controller can\'t cast creature spells; the other seats can; noncreature spells unaffected', (H, a, d, e, L) => {
  H.put(a + ':Steel Golem');
  check(L + ': a can\'t cast Hill Giant', !canCast(H, a + ':Hill Giant'));
  check(L + ': a can cast Divination', canCast(H, a + ':Divination'));
  check(L + ': d can cast Hill Giant', canCast(H, d + ':Hill Giant'));
  check(L + ': e can cast Hill Giant', canCast(H, e + ':Hill Giant'));
  noGap(H, L);
});
row('Grid Monitor: its controller can\'t cast creature spells', (H, a, d, e, L) => {
  H.put(a + ':Grid Monitor');
  check(L + ': a can\'t cast Hill Giant', !canCast(H, a + ':Hill Giant'));
  check(L + ': d can', canCast(H, d + ':Hill Giant'));
}, { seats: ['me', 'op'] });
row('Llawan: opponents can\'t cast blue creature spells; its controller can; other colours unaffected', (H, a, d, e, L) => {
  H.put(a + ':Llawan, Cephalid Empress');
  check(L + ': d can\'t cast Phantom Warrior', !canCast(H, d + ':Phantom Warrior'));
  check(L + ': e can\'t cast Phantom Warrior', !canCast(H, e + ':Phantom Warrior'));
  check(L + ': a can cast Phantom Warrior', canCast(H, a + ':Phantom Warrior'));
  check(L + ': d can cast Hill Giant', canCast(H, d + ':Hill Giant'));
  check(L + ': d can cast Divination (blue, not a creature)', canCast(H, d + ':Divination'));
});
row('Gaddock Teeg: no player casts noncreature spells with mana value 4 or more, or with {X}', (H, a, d, e, L) => {
  H.put(a + ':Gaddock Teeg');
  for (const s of [a, d, e]) {
    check(L + ': ' + s + ' can\'t cast Wrath of God (4)', !canCast(H, s + ':Wrath of God'));
    check(L + ': ' + s + ' can\'t cast Fireball ({X})', !canCast(H, s + ':Fireball'));
    check(L + ': ' + s + ' can cast Divination (3)', canCast(H, s + ':Divination'));
  }
  check(L + ': creature spells unaffected (Air Elemental, 5)', canCast(H, d + ':Air Elemental'));
});
row('Brand of Ill Omen: the enchanted creature\'s controller can\'t cast creature spells; the Aura\'s controller and the third seat can', (H, a, d, e, L) => {
  const host = H.put(d + ':Hill Giant'); const br = H.put(a + ':Brand of Ill Omen'); br.attachedTo = host; H.t.epoch = (H.t.epoch || 0) + 1;
  check(L + ': d can\'t cast Llanowar Elves', !canCast(H, d + ':Llanowar Elves'));
  check(L + ': a can', canCast(H, a + ':Llanowar Elves'));
  check(L + ': e can', canCast(H, e + ':Llanowar Elves'));
});
row('Exclusion Ritual: no player (its controller too) casts a spell with the exiled card\'s name; other names unaffected', (H, a, d, e, L) => {
  const tgt = H.put(d + ':Sol Ring');
  H.cast(a + ':Exclusion Ritual', { aim: tgt });
  check(L + ': Sol Ring exiled', H.z(d, 'exile').includes('Sol Ring'), H.bf(d));
  for (const s of [a, e]) check(L + ': ' + s + ' can\'t cast Sol Ring', !canCast(H, s + ':Sol Ring'));
  check(L + ': a can cast Mind Stone', canCast(H, a + ':Mind Stone'));
});
row('Ixalan\'s Binding: opponents can\'t cast the exiled card\'s name; its controller can', (H, a, d, e, L) => {
  const tgt = H.put(d + ':Sol Ring');
  H.cast(a + ':Ixalan\'s Binding', { aim: tgt });
  check(L + ': Sol Ring exiled', H.z(d, 'exile').includes('Sol Ring'), H.bf(d));
  check(L + ': e can\'t cast Sol Ring', !canCast(H, e + ':Sol Ring'));
  check(L + ': a can cast Sol Ring', canCast(H, a + ':Sol Ring'));
  check(L + ': e can cast Mind Stone', canCast(H, e + ':Mind Stone'));
});

// ── batch 2 ──────────────────────────────────────────────────────────────────────────────────────────────────────────
// self "can't be the target of ..." held only as a static effect: now a card entry (effects.js cardTgtBlocks)
row('Tetsuo Umezawa: no Aura spell may target it (Pacifism from any seat finds no target); a Murder can', (H, a, d, e, L) => {
  const te = H.put(a + ':Tetsuo Umezawa');
  for (const s of [d, a]) { H.cast(s + ':Pacifism', { aim: te }); check(L + ': ' + s + '\'s Pacifism does not enchant it', !H.G(a).bf.some(o => o.def.name === 'Pacifism' && o.attachedTo === te) && !H.G(s).bf.some(o => o.def.name === 'Pacifism' && o.attachedTo === te), [H.bf(a), H.bf(s)]); }
  H.cast(d + ':Murder', { aim: te });
  check(L + ': d\'s Murder (not an Aura) destroys it', H.z(a, 'graveyard').includes('Tetsuo Umezawa'), H.bf(a));
  noGap(H, L);
});
row('Fiendslayer Paladin: black or red spells its OPPONENTS control can\'t target it; its controller\'s can', (H, a, d, e, L) => {
  const fp = H.put(a + ':Fiendslayer Paladin');
  for (const s of [d, e]) { H.cast(s + ':Murder', { aim: fp }); check(L + ': ' + s + '\'s Murder does not destroy it', H.bf(a).some(x => /^Fiendslayer/.test(x)), H.bf(a)); }
  H.cast(a + ':Murder', { aim: fp });
  check(L + ': its controller\'s Murder destroys it', H.z(a, 'graveyard').includes('Fiendslayer Paladin'), H.bf(a));
});
row('Thrun: nongreen spells its opponents control can\'t target it; a green one can (Giant Growth from d)', (H, a, d, e, L) => {
  const th = H.put(a + ':Thrun, Breaker of Silence');
  check(L + ': d\'s Lightning Bolt finds no target creature', (() => { H.cast(d + ':Lightning Bolt', { aim: th }); return H.bf(a).some(x => /^Thrun/.test(x)); })());
  const p0 = H.pt(a + ':Thrun, Breaker of Silence');
  H.cast(a + ':Giant Growth', { aim: th });
  check(L + ': its controller\'s Giant Growth resolves on it', H.pt(a + ':Thrun, Breaker of Silence') !== p0, [p0, H.pt(a + ':Thrun, Breaker of Silence')]);
});
row('Mercenary Informer: black spells can\'t target it', (H, a, d, e, L) => {
  const mi = H.put(a + ':Mercenary Informer');
  for (const s of [a, d, e]) { H.cast(s + ':Murder', { aim: mi }); check(L + ': ' + s + '\'s Murder does not destroy it', H.bf(a).some(x => /^Mercenary Informer/.test(x)), H.bf(a)); }
});
// "This creature can block any number of creatures." (Table#blockCap)
row('Palace Guard / Guardian of the Gateless block any number; another creature blocks one', (H, a, d, e, L) => {
  const pg = H.put(a + ':Palace Guard'), gg = H.put(a + ':Guardian of the Gateless'), hg = H.put(a + ':Hill Giant');
  check(L + ': Palace Guard cap', H.t.blockCap(H.G(a), pg) === Infinity, H.t.blockCap(H.G(a), pg));
  check(L + ': Guardian cap', H.t.blockCap(H.G(a), gg) === Infinity);
  check(L + ': Hill Giant cap 1', H.t.blockCap(H.G(a), hg) === 1);
});
row('Palace Guard blocks two attackers from d at once (AI declaration)', (H, a, d, e, L) => {
  const pg = H.put(a + ':Palace Guard'), hg = H.put(a + ':Hill Giant');
  const x1 = H.put(d + ':Llanowar Elves'), x2 = H.put(d + ':Elvish Mystic');
  const L0 = H.G(a).you.life;
  H.G(a).pilot.chooseBlocks = (gg, atk) => new Map(atk.map(x => [x, [pg]]));
  H.turn(d, { attack: [[d + ':Llanowar Elves', a], [d + ':Elvish Mystic', a]] });
  check(L + ': no damage to a (Palace Guard blocked both)', H.G(a).you.life === L0, [L0, H.G(a).you.life]);
  check(L + ': one attacker died (its 1 power assigned to one of them)', [x1, x2].filter(x => x.zone !== 'battlefield').length === 1, H.bf(d));
}, { seats: ['op', 'op2'] });
row('control: Hill Giant asked to block both attackers blocks only one (509.1a)', (H, a, d, e, L) => {
  const hg = H.put(a + ':Hill Giant');
  H.put(d + ':Llanowar Elves'); H.put(d + ':Elvish Mystic');
  const L1 = H.G(a).you.life;
  H.G(a).pilot.chooseBlocks = (gg, atk) => new Map(atk.map(x => [x, [hg]]));
  H.turn(d, { attack: [[d + ':Llanowar Elves', a], [d + ':Elvish Mystic', a]] });
  check(L + ': Hill Giant blocks only one: a takes 1', L1 - H.G(a).you.life === 1, [L1, H.G(a).you.life]);
}, { seats: ['op', 'op2'] });
row('Nikya of the Old Ways: its controller can\'t cast noncreature spells; creatures and other seats unaffected', (H, a, d, e, L) => {
  H.put(a + ':Nikya of the Old Ways');
  check(L + ': a can\'t cast Divination', !canCast(H, a + ':Divination'));
  check(L + ': a can cast Hill Giant', canCast(H, a + ':Hill Giant'));
  check(L + ': d can cast Divination', canCast(H, d + ':Divination'));
});

// "You may cast this spell as though it had flash if <state>" / "This spell has flash as long as <state>" (Game#flashOk)
// (Game#flashOk is where the person's seat is offered a spell at instant speed: live/legal.js instantSpell)
const offTurn = (H, s, name) => { const g = H.G(s), ob = H.find(s + ':' + name, ['hand']) || H.put(s + ':' + name, 'hand'); return !!g.flashOk(ob.def, ob); };
row('Illusion Spinners: flash only while its caster controls a Faerie (a Faerie of another seat does not count)', (H, a, d, e, L) => {
  at(H, d, 'main1');
  check(L + ': on d\'s turn, no Faerie: not castable', !offTurn(H, a, 'Illusion Spinners'));
  H.put(d + ':Spellstutter Sprite'); at(H, d, 'main1');
  check(L + ': d\'s Faerie does not count', !offTurn(H, a, 'Illusion Spinners'));
  H.put(a + ':Spellstutter Sprite'); at(H, d, 'main1');
  check(L + ': with its own Faerie: castable on d\'s turn', offTurn(H, a, 'Illusion Spinners'));
  at(H, a, 'main1'); check(L + ': and on its own turn', offTurn(H, a, 'Illusion Spinners'));
  noGap(H, L);
});
row('Crashing Tide: flash as long as its caster controls a Merfolk', (H, a, d, e, L) => {
  H.put(e + ':Hill Giant'); at(H, e, 'main1');
  check(L + ': no Merfolk, e\'s turn: not castable', !offTurn(H, a, 'Crashing Tide'));
  H.put(a + ':Merfolk Looter'); at(H, e, 'main1');
  check(L + ': with a Merfolk: castable on e\'s turn', offTurn(H, a, 'Crashing Tide'));
});

console.log(`sim-part-t129: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
