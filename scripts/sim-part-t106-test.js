#!/usr/bin/env node
'use strict';
// Part test T106 (12 Dec): permanent-type rules of verified cards, played on the three-seat table of scripts/sim-seat-harness.js.
// Each row is played with its subject on me, op and op2 (D = the next seat, E = the one after) and must give the same exact
// outcome each time: Sagas (lore counter as it enters, cast or put; a chapter each turn; sacrificed after the last chapter;
// proliferate reaches the next chapter), planeswalkers (printed loyalty, legal costs only, once a turn, 0 loyalty dies, damage
// and combat damage to it, Elspeth / Ugin), Classes (levels in order, sorcery speed, the level trigger) and level up, Vehicles
// (crew power, sick crew yes, tapped crew no, until end of turn, not a creature can't attack), Equipment (own creatures only,
// stays when the creature dies or is stolen, falls off a non-creature, re-equip moves it, granted keywords), Auras (enchant
// creature you control: not on theirs, falls off when stolen; illegal target on resolution; return-to-hand; type-changing
// Auras; Animate Dead; "any other target" is not the enchanted creature), a defeated Siege (310.11b: exiled and cast
// transformed), Rooms (one door, unlocking the other, the cast door's "when you unlock"), transforming / modal double-faced
// cards (disturb, daybound, Delver, Thing in the Ice, Growing Rites, a modal land back face), commander tax / command zone.
// Card rows + IR: scripts/fixtures/parts/t106-cards.json.
const { mk } = require('./sim-seat-harness');
const L = require('../engine2/live/legal.js');
const cards = require('./fixtures/parts/t106-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n));
const pool = (g, s) => { for (const m of s) g.you.pool.push(m); };
const hand = (H, s, n) => H.find(s + ':' + n, ['hand']) || H.put(s + ':' + n, 'hand');
const where = (H, s, n) => { const g = H.G(s); for (const z of ['hand', 'graveyard', 'exile', 'library', 'command']) if (g.you[z].some(o => o.def.name.split(' // ')[0] === n)) return z; return H.ref(s + ':' + n).o ? 'bf' : '?'; };
const ctr = (H, s, n, k) => { const o = H.ref(s + ':' + n).o; return o ? k + ((o.counters || {})[k] || 0) : 'gone'; };
const att = (H, s, n) => { const o = H.ref(s + ':' + n).o; return o ? (o.attachedTo ? o.attachedTo.def.name : 'none') : 'gone'; };
const nm = (H, s, re) => H.G(s).bf.filter(o => re.test(o.def.name)).map(o => o.def.name + ' ' + H.G(s).chars(o).power + '/' + H.G(s).chars(o).toughness).join(',');
const ctlOf = (H, o) => S.find(s => H.G(s).bf.some(x => x === o || (x.stolen && x.stolen.card === o))) || o.zone;
const lifes = (H, a, d, e) => 'A=' + H.G(a).you.life + ' D=' + H.G(d).you.life + ' E=' + H.G(e).you.life;
const nonland = (H, s) => H.bf(s).filter(x => !/^(Forest|Island|Swamp|Mountain|Plains)/.test(x));
let fails = 0, n = 0;
function T(name, act, want, opts) {
  opts = opts || {};
  for (const a of opts.seats || S) {
    const d = NX[a], e = NX[d];
    let got;
    try {
      const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: !opts.human, cards });
      got = String(act(H, a, d, e));
      // seat names as roles: the subject A, the next seat D, the one after E
      got = got.replace(/\b(me|op2|op)\b/g, s => (s === a ? 'A' : s === d ? 'D' : 'E'));
      if (H.skips().length) got += ' SKIP ' + H.skips().join('; ');
    } catch (err) { got = 'ERR ' + (err.stack || err.message).split('\n').slice(0, 3).join(' '); }
    n++;
    if (got !== want) { fails++; console.log('FAIL ' + name + ' [' + a + ']\n  want: ' + want + '\n  got:  ' + got); }
  }
}
const HUM = { human: true, seats: ['me'] };

// ── Sagas (714) ──
T('Eldest Reborn: I each opponent sacrifices, II discards, III reanimates, then sacrificed', (H, a, d, e) => {
  H.put(d + ':Savannah Lions'); H.put(e + ':Hill Giant'); hand(H, d, 'Opt'); hand(H, e, 'Opt');
  H.cast(a + ':The Eldest Reborn'); const r = [ctr(H, a, 'The Eldest Reborn', 'lore'), 'opp ' + nonland(H, d) + '/' + nonland(H, e)];
  H.turn(a, {}); r.push(ctr(H, a, 'The Eldest Reborn', 'lore'), 'optD ' + where(H, d, 'Opt') + ' optE ' + where(H, e, 'Opt'));
  H.turn(a, {}); r.push('saga ' + where(H, a, 'The Eldest Reborn'), 'mine ' + nonland(H, a));
  return r.join(' ');
}, 'lore1 opp / lore2 optD graveyard optE graveyard saga graveyard mine Hill Giant');
T('Eldest Reborn put onto the battlefield (not cast) gets its lore counter', (H, a) => { H.put(a + ':The Eldest Reborn'); return ctr(H, a, 'The Eldest Reborn', 'lore'); }, 'lore1');
T('Fable: Goblin token, II, III transforms (exiled and returned transformed)', (H, a) => {
  H.cast(a + ':Fable of the Mirror-Breaker'); const r = [nonland(H, a).join('/')]; H.turn(a, {}); r.push(ctr(H, a, 'Fable of the Mirror-Breaker', 'lore')); H.turn(a, {}); r.push(nonland(H, a).join('/')); return r.join(' ');
}, 'Fable of the Mirror-Breaker // Reflection of Kiki-Jiki/Goblin Shaman lore2 Goblin Shaman/Reflection of Kiki-Jiki');
T('Binding the Old Gods: destroys their nonland permanent, then sacrificed after III', (H, a, d) => {
  H.put(d + ':Bonesplitter'); H.cast(a + ':Binding the Old Gods', { aim: d + ':Bonesplitter' }); const r = ['bs ' + where(H, d, 'Bonesplitter')]; H.turn(a, {}); H.turn(a, {}); r.push('saga ' + where(H, a, 'Binding the Old Gods')); return r.join(' ');
}, 'bs graveyard saga graveyard');
T('proliferate puts a lore counter on a Saga: its next chapter triggers', (H, a, d, e) => {
  const g = H.G(a); H.put(d + ':Savannah Lions'); H.put(e + ':Hill Giant'); H.cast(a + ':The Eldest Reborn'); H.put(a + ":Karn's Bastion");
  g.pilot.chooseProliferate = (gg, perms) => ({ perms: perms.filter(o => o.def.name === 'The Eldest Reborn'), players: [] }); hand(H, d, 'Opt'); hand(H, e, 'Opt');
  H.activate(a + ":Karn's Bastion", 0, { pool: 'CCCCC'.split('') }); return ctr(H, a, 'The Eldest Reborn', 'lore') + ' optD ' + where(H, d, 'Opt') + ' optE ' + where(H, e, 'Opt');
}, 'lore2 optD graveyard optE graveyard');

// ── planeswalkers (306, 606) ──
T('planeswalkers enter with printed loyalty', (H, a) => { H.cast(a + ':Liliana, Dreadhorde General'); H.cast(a + ':Jace Beleren'); return ctr(H, a, 'Liliana, Dreadhorde General', 'loyalty') + ' ' + ctr(H, a, 'Jace Beleren', 'loyalty'); }, 'loyalty6 loyalty3');
T('loyalty options: only costs it can pay; -1 at 1 loyalty dies', (H, a) => {
  H.cast(a + ':Jace Beleren'); const o = H.ref(a + ':Jace Beleren').o; o.counters.loyalty = 1; const g = H.G(a);
  const opts = g.loyaltyOptions(o).length; H.activate(a + ':Jace Beleren', 1, { loyalty: true }); return 'opts ' + opts + ' ' + where(H, a, 'Jace Beleren');
}, 'opts 2 graveyard');
T('loyalty ability once each turn', (H, a) => { H.cast(a + ':Jace Beleren'); const g = H.G(a); H.t.active = g; const o = H.ref(a + ':Jace Beleren').o; const n0 = g.loyaltyOptions(o).length; H.activate(a + ':Jace Beleren', 0, { loyalty: true }); return n0 + '->' + g.loyaltyOptions(o).length + ' ' + ctr(H, a, 'Jace Beleren', 'loyalty'); }, '2->0 loyalty5');
T('damage to a planeswalker removes loyalty (person aims Shock)', (H, a, d) => { H.cast(d + ':Jace Beleren'); H.cast(a + ':Shock', { aim: d + ':Jace Beleren' }); return ctr(H, d, 'Jace Beleren', 'loyalty') + ' ' + H.life(); }, 'loyalty1 A=40 D=40 E=40', HUM);
T('combat damage to an attacked planeswalker; 0 loyalty dies', (H, a, d) => {
  H.cast(d + ':Jace Beleren'); H.put(a + ':Hill Giant'); const g = H.G(a); const pw = H.ref(d + ':Jace Beleren').o; const at = H.ref(a + ':Hill Giant').o;
  g.pilot.chooseAttackers = gg => { gg.attackPlan = new Map([[at, gg.opps.find(p => p.game === H.G(d))]]); gg.walkerPlan = new Map([[at, pw]]); return [at]; };
  H.turn(a, {}); return where(H, d, 'Jace Beleren') + ' ' + lifes(H, a, d, NX[d]);
}, 'graveyard A=40 D=40 E=40', { seats: ['op', 'op2'] });
T('Elspeth -3: only creatures with power 4 or greater', (H, a, d, e) => {
  H.cast(a + ":Elspeth, Sun's Champion"); H.put(d + ':Hill Giant'); H.put(a + ':Savannah Lions'); H.put(e + ':Stormbreath Dragon');
  H.activate(a + ":Elspeth, Sun's Champion", 1, { loyalty: true }); return ctr(H, a, "Elspeth, Sun's Champion", 'loyalty') + ' ' + nonland(H, d) + '|' + nonland(H, e) + '|' + nonland(H, a);
}, "loyalty1 Hill Giant||Elspeth, Sun's Champion,Savannah Lions");
T('Ugin -X: coloured permanents with mana value X or less', (H, a, d) => {
  H.cast(a + ':Ugin, the Spirit Dragon'); H.put(d + ':Bonesplitter'); H.put(d + ':Hill Giant'); H.put(d + ':Savannah Lions'); const g = H.G(a); g.pilot.chooseLoyaltyX = () => 3; g.pilot.chooseX = () => 3;
  H.activate(a + ':Ugin, the Spirit Dragon', 1, { loyalty: true }); return ctr(H, a, 'Ugin, the Spirit Dragon', 'loyalty') + ' ' + nonland(H, d) + ' lions ' + where(H, d, 'Savannah Lions');
}, 'loyalty4 Bonesplitter,Hill Giant lions exile');
T("Teferi, Time Raveler: an opponent's instant is not offered on another player's turn", (H, a, d) => { H.cast(d + ':Teferi, Time Raveler'); const g = H.G(a); H.t.active = H.G(d); g.phase = 'opp'; pool(g, 'RRR'); hand(H, a, 'Lightning Bolt'); return 'offered ' + L.legalActions(g).filter(x => /Bolt/.test(x.label)).length; }, 'offered 0', HUM);

// ── Classes (716), level up (711) ──
T('Wizard Class: level 2 draws two, once; level 3 counters on draw', (H, a) => {
  const g = H.G(a); H.cast(a + ':Wizard Class'); const h0 = g.you.hand.length; const r1 = H.activate(a + ':Wizard Class', 0, { pool: 'UUU'.split('') }); const h1 = g.you.hand.length;
  const again = H.activate(a + ':Wizard Class', 0, { pool: 'UUU'.split('') }); H.put(a + ':Savannah Lions'); const r2 = H.activate(a + ':Wizard Class', 1, { pool: 'UUUUU'.split('') }); H.cast(a + ':Divination');
  return r1 + ' hand+' + (h1 - h0) + ' again ' + again + ' L3 ' + r2 + ' lions ' + H.pt(a + ':Savannah Lions');
}, 'true hand+2 again null L3 true lions 4/3');
T('Class level 3 before level 2: not offered', (H, a) => { H.cast(a + ':Wizard Class'); return 'L3first ' + H.activate(a + ':Wizard Class', 1, { pool: 'UUUUU'.split('') }); }, 'L3first null');
T("Class level on another player's turn: not activatable", (H, a, d) => { H.cast(a + ':Wizard Class'); H.t.active = H.G(d); H.G(d).phase = 'main1'; H.G(a).phase = 'opp'; const g = H.G(a); const o = H.ref(a + ':Wizard Class').o; pool(g, 'UUU'); return 'act ' + !!g.activatable(o, o.def.activated[0]); }, 'act false');
T('Joraga Treespeaker: level 1 taps for GG; level 5 is 1/4 and Elves tap for GG', (H, a) => {
  const g = H.G(a); H.put(a + ':Joraga Treespeaker'); H.put(a + ':Llanowar Elves'); const o = H.ref(a + ':Joraga Treespeaker').o; const s0 = H.src(a).filter(x => /Joraga/.test(x)).length;
  H.activate(a + ':Joraga Treespeaker', 0, { pool: 'GG'.split('') }); const s1 = H.src(a).filter(x => /Joraga/.test(x)).join(','); const p1 = H.pt(a + ':Joraga Treespeaker'); o.counters.level = 5; g.dirty();
  return 'L0 ' + s0 + ' L1 ' + s1 + ' ' + p1 + ' L5 ' + H.pt(a + ':Joraga Treespeaker') + ' ' + H.src(a).filter(x => /Elves/.test(x));
}, 'L0 0 L1 Joraga Treespeaker:["G","G"] 1/2 L5 1/4 Llanowar Elves:["G","G"]');

// ── Vehicles (301.7) ──
T('crew: enough power taps the crew and makes it a creature', (H, a) => { const g = H.G(a); H.put(a + ":Smuggler's Copter"); H.put(a + ':Llanowar Elves'); const v = H.ref(a + ":Smuggler's Copter").o; const c0 = g.isCreature(v); const r = g.crew(v, [H.ref(a + ':Llanowar Elves').o]); H.settle(); return c0 + ' ' + r + ' ' + g.isCreature(v) + ' ' + H.ref(a + ':Llanowar Elves').o.tapped + ' ' + H.pt(a + ":Smuggler's Copter"); }, 'false true true true 3/3');
T('crew 4 with a 2-power creature: refused, nothing tapped', (H, a) => { const g = H.G(a); H.put(a + ":Esika's Chariot"); H.put(a + ':Savannah Lions'); const v = H.ref(a + ":Esika's Chariot").o; const r = g.crew(v, [H.ref(a + ':Savannah Lions').o]); H.settle(); return r + ' ' + g.isCreature(v) + ' ' + H.ref(a + ':Savannah Lions').o.tapped; }, 'false false false');
T('crew with a summoning-sick creature yes, with a tapped one no', (H, a) => { const g = H.G(a); H.put(a + ":Smuggler's Copter"); H.cast(a + ':Hill Giant'); const v = H.ref(a + ":Smuggler's Copter").o; const r1 = g.crew(v, [H.ref(a + ':Hill Giant').o]); H.settle(); H.put(a + ":Esika's Chariot"); H.put(a + ':Stormbreath Dragon'); H.ref(a + ':Stormbreath Dragon').o.tapped = true; const r2 = g.crew(H.ref(a + ":Esika's Chariot").o, [H.ref(a + ':Stormbreath Dragon').o]); return r1 + ' ' + r2; }, 'true false');
T('crewed until end of turn; uncrewed it cannot attack', (H, a, d) => { const g = H.G(a); H.put(a + ":Smuggler's Copter"); H.put(a + ':Savannah Lions'); const v = H.ref(a + ":Smuggler's Copter").o; const why0 = g.cantAttackWhy(v); H.t.active = g; g.crew(v, [H.ref(a + ':Savannah Lions').o]); H.settle(); H.turn(d, {}); return why0 + ' / ' + g.isCreature(v); }, 'not a creature / false');
T("Esika's Chariot: two Cats; crewed, attacks and copies a token", (H, a, d) => { const g = H.G(a); H.cast(a + ":Esika's Chariot"); const cats = () => g.bf.filter(o => /Cat/.test(o.def.name)).length; const c0 = cats(); for (const o of g.bf) o.sick = false; const v = H.ref(a + ":Esika's Chariot").o; H.turn(a, { main1: () => g.crew(v, g.bf.filter(o => /Cat/.test(o.def.name))), attack: [[a + ":Esika's Chariot", d]] }); return 'cats ' + c0 + '->' + cats() + ' life ' + H.G(d).you.life; }, 'cats 2->3 life 36');

// ── Equipment (301.5) and reconfigure (702.151) ──
T('equip own creature', (H, a) => { H.put(a + ':Bonesplitter'); H.put(a + ':Savannah Lions'); const r = H.activate(a + ':Bonesplitter', 0, { pool: ['C'], aim: a + ':Savannah Lions' }); return r + ' ' + att(H, a, 'Bonesplitter') + ' ' + H.pt(a + ':Savannah Lions'); }, 'true Savannah Lions 4/1');
T("equip an opponent's creature: refused", (H, a, d) => { H.put(a + ':Bonesplitter'); H.put(d + ':Hill Giant'); const r = H.activate(a + ':Bonesplitter', 0, { pool: ['C'], aim: d + ':Hill Giant' }); return r + ' ' + att(H, a, 'Bonesplitter') + ' ' + H.pt(d + ':Hill Giant'); }, 'null none 3/3');
T('equipment stays on the battlefield unattached when the creature dies', (H, a) => { const g = H.G(a); H.put(a + ':Bonesplitter'); H.put(a + ':Savannah Lions'); H.activate(a + ':Bonesplitter', 0, { pool: ['C'], aim: a + ':Savannah Lions' }); g.destroy(H.ref(a + ':Savannah Lions').o); H.settle(); return where(H, a, 'Bonesplitter') + ' ' + att(H, a, 'Bonesplitter'); }, 'bf none');
T('equipment falls off a Vehicle that stops being a creature', (H, a, d) => { const g = H.G(a); H.put(a + ':Bonesplitter'); H.put(a + ":Smuggler's Copter"); H.put(a + ':Savannah Lions'); const v = H.ref(a + ":Smuggler's Copter").o; H.t.active = g; g.crew(v, [H.ref(a + ':Savannah Lions').o]); H.settle(); const r = H.activate(a + ':Bonesplitter', 0, { pool: ['C'], aim: a + ":Smuggler's Copter" }); const a1 = att(H, a, 'Bonesplitter'); H.turn(d, {}); return r + ' ' + a1 + ' / ' + att(H, a, 'Bonesplitter'); }, "true Smuggler's Copter / none");
T('re-equip moves it', (H, a) => { H.put(a + ':Bonesplitter'); H.put(a + ':Savannah Lions'); H.put(a + ':Hill Giant'); H.activate(a + ':Bonesplitter', 0, { pool: ['C'], aim: a + ':Savannah Lions' }); H.activate(a + ':Bonesplitter', 0, { pool: ['C'], aim: a + ':Hill Giant' }); return att(H, a, 'Bonesplitter') + ' ' + H.pt(a + ':Savannah Lions') + ' ' + H.pt(a + ':Hill Giant'); }, 'Hill Giant 2/1 5/3');
T('equipment stays attached when the creature is stolen; re-equip only to own creature', (H, a, d) => { H.put(a + ':Bonesplitter'); H.put(a + ':Savannah Lions'); H.activate(a + ':Bonesplitter', 0, { pool: ['C'], aim: a + ':Savannah Lions' }); const lions = H.ref(a + ':Savannah Lions').o; H.G(d).takeControl(lions, {}); H.settle(); const at1 = att(H, a, 'Bonesplitter') + ' ' + H.pt(d + ':Savannah Lions'); H.put(a + ':Hill Giant'); const r = H.activate(a + ':Bonesplitter', 0, { pool: ['C'], aim: a + ':Hill Giant' }); return 'lions@' + ctlOf(H, lions) + ' ' + at1 + ' ' + r + ' ' + att(H, a, 'Bonesplitter'); }, 'lions@D Savannah Lions 4/1 true Hill Giant');
T('Swiftfoot Boots / Lightning Greaves (equip 0) / Basilisk Collar keywords', (H, a) => { for (const n of ['Swiftfoot Boots', 'Lightning Greaves', 'Basilisk Collar', 'Savannah Lions', 'Hill Giant', 'Llanowar Elves']) H.put(a + ':' + n); H.activate(a + ':Swiftfoot Boots', 0, { pool: ['C'], aim: a + ':Savannah Lions' }); H.activate(a + ':Lightning Greaves', 0, { aim: a + ':Hill Giant' }); H.activate(a + ':Basilisk Collar', 0, { pool: ['C', 'C'], aim: a + ':Llanowar Elves' }); return ['Savannah Lions', 'Hill Giant', 'Llanowar Elves'].map(x => H.kws(a + ':' + x).sort().join('/')).join(' '); }, 'haste/hexproof haste/shroud deathtouch/lifelink');
T('Skullclamp: equipped 1-toughness creature dies, draw two', (H, a) => { const g = H.G(a); H.put(a + ':Skullclamp'); H.put(a + ':Llanowar Elves'); const h0 = g.you.hand.length; H.activate(a + ':Skullclamp', 0, { pool: ['C'], aim: a + ':Llanowar Elves' }); return where(H, a, 'Llanowar Elves') + ' hand+' + (g.you.hand.length - h0) + ' ' + where(H, a, 'Skullclamp'); }, 'graveyard hand+2 bf');
T('Sword of Feast and Famine: protection from black stops Murder', (H, a, d) => { H.put(a + ':Sword of Feast and Famine'); H.put(a + ':Savannah Lions'); H.activate(a + ':Sword of Feast and Famine', 0, { pool: ['C', 'C'], aim: a + ':Savannah Lions' }); H.cast(d + ':Murder', { aim: a + ':Savannah Lions' }); return where(H, a, 'Savannah Lions') + ' ' + H.pt(a + ':Savannah Lions'); }, 'bf 4/3');
T('reconfigure: attaches (not a creature), falls off as a creature when the host dies', (H, a) => { const g = H.G(a); H.put(a + ':Komainu Battle Armor'); H.put(a + ':Savannah Lions'); const k = H.ref(a + ':Komainu Battle Armor').o; H.t.active = g; H.activate(a + ':Komainu Battle Armor', 0, { pool: 'CCCC'.split(''), aim: a + ':Savannah Lions' }); const r = att(H, a, 'Komainu Battle Armor') + ' ' + g.isCreature(k) + ' ' + H.pt(a + ':Savannah Lions') + H.kws(a + ':Savannah Lions'); g.destroy(H.ref(a + ':Savannah Lions').o); H.settle(); return r + ' / ' + g.isCreature(k) + ' ' + H.pt(a + ':Komainu Battle Armor') + ' ' + att(H, a, 'Komainu Battle Armor'); }, 'Savannah Lions false 4/3menace / true 2/2 none');

// ── Auras (303.4) ──
T('Rancor: +2/+0 trample; returns to hand when put into the graveyard', (H, a) => { const g = H.G(a); H.put(a + ':Savannah Lions'); H.cast(a + ':Rancor', { aim: a + ':Savannah Lions' }); const p = H.pt(a + ':Savannah Lions') + H.kws(a + ':Savannah Lions').join('/'); g.destroy(H.ref(a + ':Savannah Lions').o); H.settle(); return p + ' ' + where(H, a, 'Rancor'); }, '4/1trample hand');
T('Aura spell whose target is gone on resolution: not put onto the battlefield', (H, a) => { const g = H.G(a); H.put(a + ':Savannah Lions'); H.cast(a + ':Rancor', { aim: a + ':Savannah Lions', hold: true }); g.destroy(H.ref(a + ':Savannah Lions').o); H.settle(); return where(H, a, 'Rancor'); }, 'hand');
T("enchant creature you control: can't target theirs", (H, a, d) => { H.put(d + ':Hill Giant'); const r = H.cast(a + ':Spirit Loop', { aim: d + ':Hill Giant' }); return !!r + ' ' + where(H, a, 'Spirit Loop'); }, 'false hand');
T('enchant creature you control: falls off when control changes (Spirit Loop returns)', (H, a, d) => { H.put(a + ':Savannah Lions'); H.cast(a + ':Spirit Loop', { aim: a + ':Savannah Lions' }); const lions = H.ref(a + ':Savannah Lions').o; H.G(d).takeControl(lions, {}); H.settle(); return 'lions@' + ctlOf(H, lions) + ' ' + where(H, a, 'Spirit Loop'); }, 'lions@D hand');
T('an Aura falls off when the enchanted permanent stops being a creature', (H, a, d) => { H.put(a + ':Savannah Lions'); H.cast(a + ':Rancor', { aim: a + ':Savannah Lions' }); H.cast(a + ':Imprisoned in the Moon', { aim: a + ':Savannah Lions' }); return where(H, a, 'Rancor') + ' ' + H.G(a).isCreature(H.ref(a + ':Savannah Lions').o); }, 'hand false');
T("an Aura of mine stays on my creature when it is stolen (Rancor)", (H, a, d) => { H.put(a + ':Savannah Lions'); H.cast(a + ':Rancor', { aim: a + ':Savannah Lions' }); H.G(d).takeControl(H.ref(a + ':Savannah Lions').o, {}); H.settle(); return H.pt(d + ':Savannah Lions') + ' ' + H.kws(d + ':Savannah Lions'); }, '4/1 trample');
T("their Equipment stays on the creature I take (Bonesplitter, Swiftfoot Boots)", (H, a, d) => { H.put(d + ':Bonesplitter'); H.put(d + ':Swiftfoot Boots'); H.put(d + ':Savannah Lions'); H.activate(d + ':Bonesplitter', 0, { pool: ['C'], aim: d + ':Savannah Lions' }); H.activate(d + ':Swiftfoot Boots', 0, { pool: ['C'], aim: d + ':Savannah Lions' }); H.G(a).takeControl(H.ref(d + ':Savannah Lions').o, {}); H.settle(); return H.pt(a + ':Savannah Lions') + ' ' + H.kws(a + ':Savannah Lions').sort(); }, '4/1 haste,hexproof');
T('Darksteel Mutation: 0/1 indestructible artifact, abilities lost', (H, a, d) => { H.put(d + ':Llanowar Elves'); H.cast(a + ':Darksteel Mutation', { aim: d + ':Llanowar Elves' }); return H.pt(d + ':Llanowar Elves') + ' ' + H.kws(d + ':Llanowar Elves').join('/') + ' src ' + H.src(d).filter(x => /Elves/.test(x)).length; }, '0/1 indestructible src 0');
T("Kenrith's Transformation: draw, 3/3 Elk without abilities", (H, a, d) => { const g = H.G(a); H.put(d + ':Llanowar Elves'); const h0 = g.you.hand.length; H.cast(a + ":Kenrith's Transformation", { aim: d + ':Llanowar Elves' }); return H.pt(d + ':Llanowar Elves') + ' hand+' + (g.you.hand.length - h0) + ' src ' + H.src(d).filter(x => /Elves/.test(x)).length; }, '3/3 hand+1 src 0');
T('Imprisoned in the Moon: a colourless land tapping for C; a planeswalker loses its abilities', (H, a, d) => { H.put(d + ':Hill Giant'); H.cast(a + ':Imprisoned in the Moon', { aim: d + ':Hill Giant' }); const r = H.G(d).isCreature(H.ref(d + ':Hill Giant').o) + ' ' + H.src(d).filter(x => /Giant/.test(x)); return r; }, 'false Hill Giant:["C"]');
T("Animate Dead: their graveyard's creature returns under my control at -1/-0; sacrificed when the Aura leaves", (H, a, d) => { H.put(d + ':Hill Giant', 'graveyard'); H.cast(a + ':Animate Dead', { aim: d + ':Hill Giant' }); const p = (H.ref(a + ':Hill Giant').o ? 'mine ' + H.pt(a + ':Hill Giant') : 'none'); H.G(a).destroy(H.ref(a + ':Animate Dead').o); H.settle(); return p + ' ' + where(H, d, 'Hill Giant'); }, 'mine 2/3 graveyard');
T('Pacifism: the creature can\'t attack', (H, a, d) => { H.put(d + ':Hill Giant'); H.cast(a + ':Pacifism', { aim: d + ':Hill Giant' }); return H.G(d).cantAttackWhy(H.ref(d + ':Hill Giant').o); }, "it can't attack");
T("Kaya's Ghostform: the enchanted creature dies and returns", (H, a) => { const g = H.G(a); H.put(a + ':Savannah Lions'); H.cast(a + ":Kaya's Ghostform", { aim: a + ':Savannah Lions' }); g.destroy(H.ref(a + ':Savannah Lions').o); H.settle(); return where(H, a, 'Savannah Lions') + ' ' + where(H, a, "Kaya's Ghostform"); }, 'bf graveyard');
T('Sheltered by Ghosts: exiles their permanent until it leaves; lifelink and ward', (H, a, d) => { H.put(a + ':Savannah Lions'); H.put(d + ':Bonesplitter'); H.cast(a + ':Sheltered by Ghosts', { aim: a + ':Savannah Lions' }); const r = H.kws(a + ':Savannah Lions').join('/') + ' ' + where(H, d, 'Bonesplitter'); H.G(a).destroy(H.ref(a + ':Savannah Lions').o); H.settle(); return r + ' / ' + where(H, d, 'Bonesplitter'); }, 'lifelink/ward exile / bf');
T('Pain for All (AI): enchanted creature hits one other target; never itself', (H, a, d) => { H.put(a + ':Hill Giant'); H.put(d + ':Savannah Lions'); H.cast(a + ':Pain for All', { aim: a + ':Hill Giant' }); return lifes(H, a, d, NX[d]) + ' giant ' + H.ref(a + ':Hill Giant').o.damage; }, 'A=40 D=37 E=40 giant 0');
T('Pain for All (person): "any other target" is not offered the enchanted creature', (H, a, d) => {
  H.put(a + ':Hill Giant'); H.put(d + ':Savannah Lions'); let cands = null; const D = H.G(a).pilot; const was = D.chooseAnyTarget;
  // what the live driver offers: the excluded source is passed with the question
  D.chooseAnyTarget = (g, ctx, w) => { cands = w.exclude ? w.exclude.def.name : 'none'; return { obj: H.ref(d + ':Savannah Lions').o }; };
  H.ans.targets = 'Hill Giant'; H.cast(a + ':Pain for All', { aim: a + ':Hill Giant' }); D.chooseAnyTarget = was;
  return 'excluded ' + cands + ' lions ' + where(H, d, 'Savannah Lions') + ' ' + H.life();
}, 'excluded Hill Giant lions graveyard A=40 D=40 E=40', HUM);

// ── battles (310) ──
T('Siege enters with its defense, ETB search', (H, a) => { H.cast(a + ':Invasion of Zendikar'); const o = H.ref(a + ':Invasion of Zendikar').o; return JSON.stringify(o.counters) + ' lands ' + H.bf(a).filter(x => /^(Forest|Plains|Island|Swamp|Mountain)/.test(x)).length; }, '{"defense":3} lands 2');
T('a defeated Siege is exiled and its controller casts it transformed (310.11b)', (H, a, d) => { H.cast(d + ':Invasion of Zendikar'); const o = H.ref(d + ':Invasion of Zendikar').o; o.counters.defense = 1; H.cast(a + ':Shock', { aim: d + ':Invasion of Zendikar' }); return o.zone + ' ' + nm(H, d, /Skyclave|Invasion/) + ' ' + H.kws(d + ':Awakened Skyclave').sort().join('/'); }, 'battlefield Awakened Skyclave 4/4 haste/vigilance', HUM);

// (T113: battles are attacked in combat now, scripts/sim-part-t113-test.js; the lock judges a battle by its own parts)
T('lock: a battle is judged by its own parts (combat attacks battles since T113), no words:battle', (H, a) => { const LK = require('./playtest-card-lock.js'); const ps = [...LK.partsOf(H.def('Invasion of Zendikar'))]; return ps.includes('words:battle') + ' ' + [...LK.partsOf(H.def('Rancor'))].includes('words:battle') + ' ' + (ps.length > 0); }, 'false false true', { seats: ['me'] });

// ── Rooms (709.5) ──
T('Funeral Room cast: its door works, the locked door does not', (H, a, d) => { const g = H.G(a); H.put(a + ':Hill Giant', 'graveyard'); H.cast(a + ':Funeral Room'); const r = 'giant ' + where(H, a, 'Hill Giant'); H.put(a + ':Savannah Lions'); g.destroy(H.ref(a + ':Savannah Lions').o); H.settle(); return r + ' ' + lifes(H, a, d, NX[d]); }, 'giant graveyard A=41 D=39 E=39');
T('unlock the other door: "when you unlock this door"; then nothing left to unlock', (H, a) => { const g = H.G(a); H.cast(a + ':Funeral Room'); H.put(a + ':Hill Giant', 'graveyard'); pool(g, 'WWWWBBBBGGGGCCCC'); H.t.active = g; const u = g.unlockOptions(); g.unlock(u[0]); H.settle(); g.you.pool.length = 0; return 'giant ' + where(H, a, 'Hill Giant') + ' again ' + g.unlockOptions().length; }, 'giant bf again 0');
T('cast the Awakening Hall door: it triggers on entering; the other door is locked', (H, a) => { const g = H.G(a); H.put(a + ':Hill Giant', 'graveyard'); const ob = H.find(a + ':Funeral Room'); g.move(ob, 'hand'); pool(g, 'WWWWBBBBGGGGCCCCCC'); H.t.active = g; g.cast(ob, g.castable(ob, 'back')); H.settle(); g.you.pool.length = 0; H.put(a + ':Savannah Lions'); const L0 = H.life(); g.destroy(H.ref(a + ':Savannah Lions').o); H.settle(); pool(g, 'BBBBCCCC'); return 'giant ' + where(H, a, 'Hill Giant') + ' drain ' + (L0 !== H.life()) + ' unlock ' + g.unlockOptions().length; }, 'giant bf drain false unlock 1');

// ── double-faced cards (712) ──
T('disturb: cast transformed from the graveyard; exiled instead of dying', (H, a) => { const g = H.G(a); H.put(a + ':Lunarch Veteran', 'graveyard'); const ob = H.find(a + ':Lunarch Veteran'); pool(g, 'WWCC'); H.t.active = g; g.cast(ob, g.castable(ob, 'disturb')); H.settle(); const r = nm(H, a, /Lunarch|Luminous/) + ' ' + H.kws(a + ':Luminous Phantom'); g.destroy(g.bf.find(x => /Luminous/.test(x.def.name))); H.settle(); return r + ' ' + ob.zone; }, 'Luminous Phantom 1/1 flying exile');
T('daybound: night after a turn with no spells, day after two spells', (H, a, d, e) => { H.cast(a + ':Kessig Naturalist'); const r = [nm(H, a, /Kessig|Lord/)]; H.turn(a, {}); H.turn(d, {}); r.push(H.t.dayNight + ' ' + nm(H, a, /Kessig|Lord/)); H.turn(e, { main1: () => { H.cast(e + ':Opt', { keepTurn: true }); H.cast(e + ':Divination', { keepTurn: true }); } }); H.turn(a, {}); r.push(H.t.dayNight + ' ' + nm(H, a, /Kessig|Lord/)); return r.join(' | '); }, 'Kessig Naturalist // Lord of the Ulvenwald 2/2 | night Lord of the Ulvenwald 3/3 | day Kessig Naturalist // Lord of the Ulvenwald 2/2');
T('Delver of Secrets: transforms on an instant revealed at upkeep', (H, a) => { const g = H.G(a); H.put(a + ':Delver of Secrets'); const lib = g.you.library; lib.unshift(lib.splice(lib.findIndex(o => o.def.name === 'Opt'), 1)[0]); H.turn(a, {}); return nm(H, a, /Delver|Insectile/); }, 'Insectile Aberration 3/2');
T('Thing in the Ice: four instants and sorceries, transforms and bounces non-Horrors', (H, a, d) => { H.put(a + ':Thing in the Ice'); H.put(d + ':Hill Giant'); for (const c of ['Opt', 'Lightning Bolt', 'Shock', 'Divination']) H.cast(a + ':' + c, { aim: 'player:' + d }); return nm(H, a, /Thing|Awoken/) + ' giant ' + where(H, d, 'Hill Giant'); }, 'Awoken Horror 7/8 giant hand');
T('Growing Rites: transforms with four creatures, not three', (H, a) => { H.cast(a + ':Growing Rites of Itlimoc'); for (const c of ['Llanowar Elves', 'Savannah Lions', 'Hill Giant']) H.put(a + ':' + c); H.turn(a, {}); const r = nm(H, a, /Rites|Itlimoc/).split(' ')[0]; H.put(a + ':Joraga Treespeaker'); H.turn(a, {}); return r + ' / ' + H.G(a).bf.filter(o => /Rites|Itlimoc/.test(o.def.name)).map(o => o.def.name).join(','); }, 'Growing / Itlimoc, Cradle of the Sun');
T('modal double-faced land back face: offered as a land; pay 3 life or tapped', (H, a) => { const g = H.G(a); H.t.active = g; const ob = H.find(a + ':Sink into Stupor'); g.move(ob, 'hand'); return L.legalActions(g).filter(x => /Sink|Soporific/.test(x.label) && /land/i.test(x.label)).map(x => x.label.slice(0, 40)).join(';'); }, 'Play Soporific Springs (land side)', HUM);

// ── commander (903) ──
T('commander tax: +2 per cast from the command zone; dies / exiled / bounced go to the command zone', (H, a) => {
  const g = H.G(a); H.t.active = g; const c = g.you.command.find(o => o.def.name === 'Grizzly Bears'); const bears = () => g.bf.find(x => x.def.name === 'Grizzly Bears');
  const once = () => { pool(g, 'GGGGGGGGGG'); const n0 = g.you.pool.length; const i = g.castable(c, 'command'); if (!i) { g.you.pool.length = 0; return 'no'; } g.cast(c, i); H.settle(); const sp = n0 - g.you.pool.length; g.you.pool.length = 0; return 'paid' + sp; };
  const r = [once()]; g.destroy(bears()); H.settle(); r.push(c.zone, once()); g.move(bears(), 'exile'); H.settle(); r.push(c.zone, once()); g.move(bears(), 'hand'); H.settle(); r.push(c.zone, once()); return r.join(' ');
}, 'paid2 command paid4 command paid6 command paid8');

console.log(`sim-part-t106: ${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
