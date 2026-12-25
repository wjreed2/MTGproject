#!/usr/bin/env node
'use strict';
// Part test T305 (14 Dec, words:grant_ability in real users' decks): rows played on the three-seat table of scripts/sim-seat-harness.js.
// Real cards; card rows + IR in scripts/fixtures/parts/t305-cards.json.
//   gy encore     read/grant_ability.js gy_encore: "Each <kind> creature card in your graveyard has encore {X}, where X is its
//                 mana value" / "… has encore. Its encore cost is equal to its mana cost" (702.141a): Game#graveyardKeywordOptions
//                 offers encore at that cost for the matching creature cards in the holder's graveyard only (Graywater's Fixer,
//                 Wire Surgeons, Sliver Gravemother)
//   partner with  "Partner with <name>" filed as a static grant: the card's own keyword (k7c.js enters trigger), nothing granted
//                 (Pako, Arcane Retriever)
//   next flash    an instant's "The next spell you cast this turn can be cast as though it had flash" filed as a flash grant:
//                 grant_keyword flash_turn next (effects.js g.flashTurn, used up by the first spell; Ride the Avalanche)
//   token grant   'Enchanted land has "{T}: Create a 5/5 green Beast creature token with trample."' with the token on the grant
//                 and no effect under it: the one token, by the create_token part (Spawning Grounds)
//   opp blocks    "Until end of turn, whenever a creature an opponent controls blocks, draw a card" (Benefactor's Draught):
//                 the caster's turn trigger (turn_trigger scope 'opponent'), heard for each opponent's blocker, not its own
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t305-cards.json')).cards;
const GA = require('../engine2/sim/read/grant_ability');

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const gaOf = d => { const out = []; const walk = (es, a) => { for (const e of es || []) { if (!e) continue; if (e.op === 'grant_ability') out.push(GA.of(e, a, d)); for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k]), a); } }; for (const a of d.abilities || []) walk(a.effects, a); return out; };
const costOf = c => '{' + (c.generic || 0) + '}' + (c.pips || []).join('');

const ENC = ["Graywater's Fixer", 'Wire Surgeons', 'Sliver Gravemother'];
console.log('the readers');
row('readers', () => {
  const H = mk({ me: ENC }, { ai: true, cards });
  for (const n of ENC) { const rs = gaOf(H.def(n)); check(`${n}: the encore grant read`, rs.some(r => r && r.st && r.st.kind === 'gy_encore' && !r.unread), rs.map(r => r && (r.unread || r.st))); }
});

console.log('encore granted to creature cards in your graveyard');
const CASES = [
  { src: "Graywater's Fixer", yes: [['Zulaport Cutthroat', '{2}']], no: ['Grizzly Bears', 'Hill Giant'] },
  { src: 'Wire Surgeons', yes: [['Esper Sentinel', '{0}W'], ['Steel Overseer', '{2}']], no: ['Grizzly Bears'] },
  { src: 'Sliver Gravemother', yes: [['Muscle Sliver', '{2}']], no: ['Grizzly Bears'] },
];
for (const C of CASES) for (const seat of ['me', 'op']) row(`${C.src} on seat ${seat}`, () => {
  const other = seat === 'me' ? 'op' : 'me';
  const gyCards = C.yes.map(x => x[0]).concat(C.no);
  const lands = ['Plains', 'Plains', 'Swamp', 'Forest', 'Island'];
  const H = mk({ [seat]: [C.src].concat(gyCards, lands), [other]: gyCards.concat(lands), op2: [] }, { ai: true, cards });
  H.put(seat + ':' + C.src);
  for (const s of [seat, other]) { for (const n of gyCards) H.put(s + ':' + n, 'graveyard'); for (const l of lands) { const o = H.find(s + ':' + l); if (o) H.put(s + ':' + l); } }
  const g = H.G(seat); g.dirty && g.dirty();
  const opts = g.graveyardKeywordOptions().filter(o => o.kind === 'encore');
  for (const [n, c] of C.yes) { const o = opts.find(x => x.obj.def.name === n); check(`${n}: encore offered at ${c}`, !!o && costOf(o.cost) === c, o && costOf(o.cost)); }
  for (const n of C.no) check(`${n}: no encore`, !opts.some(x => x.obj.def.name === n), opts.map(x => x.obj.def.name));
  const og = H.G(other); og.dirty && og.dirty();
  check(`WHO: seat ${other}'s graveyard gets no encore`, !og.graveyardKeywordOptions().some(o => o.kind === 'encore'), og.graveyardKeywordOptions().map(o => o.obj.def.name));
  // played: encore the first one; a token copy for each opponent, with haste; the card is exiled
  const first = C.yes[0][0], o = opts.find(x => x.obj.def.name === first);
  if (o) {
    const was = H.t.active; H.t.active = g; g.phase = 'main1';
    g.useGraveyardKeyword(o); H.settle();
    H.t.active = was;
    check(`${first}: exiled`, H.z(seat, 'exile').includes(first), { gy: H.z(seat, 'graveyard'), ex: H.z(seat, 'exile') });
    const toks = g.bf.filter(x => x.def.name === first && x.isToken);
    check(`${first}: one token copy for each opponent (2), with haste`, toks.length === 2 && toks.every(t => H.G(seat).chars(t).keywords.has("haste")), { bf: H.bf(seat) });
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log('Partner with filed as a grant: the keyword plays');
for (const seat of ['me', 'op']) row(`Pako on seat ${seat}`, () => {
  const H = mk({ [seat]: ['Pako, Arcane Retriever', 'Haldan, Avid Arcanist', 'Grizzly Bears'], op2: ['Haldan, Avid Arcanist'] }, { ai: true, cards, humanMe: false });
  const rs = gaOf(H.def('Pako, Arcane Retriever')).filter(r => r && r.st && r.st.kw === 'partner with');
  check('the Partner with line read as the own keyword', rs.length === 1 && !rs[0].unread, rs);
  H.ans.yesno = true; H.ans.target_player = seat;
  H.put(seat + ':Pako, Arcane Retriever'); H.settle();
  check('Haldan, Avid Arcanist put into hand from the library', H.z(seat, 'hand').includes('Haldan, Avid Arcanist'), { hand: H.z(seat, 'hand'), log: H.log(/partner|Haldan/i, 6) });
  check("WHO: seat op2's Haldan stays in its library", H.z('op2', 'library').includes('Haldan, Avid Arcanist'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Ride the Avalanche: the next spell this turn as though it had flash');
for (const seat of ['me', 'op']) row(`Ride the Avalanche on seat ${seat}`, () => {
  const other = seat === 'me' ? 'op' : 'me';
  const H = mk({ [seat]: ['Ride the Avalanche', 'Hill Giant', 'Grizzly Bears'], [other]: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G(seat), og = H.G(other);
  H.t.active = og; og.phase = 'combat'; g.phase = 'combat';
  for (const n of ['Hill Giant', 'Grizzly Bears']) g.move(H.find(seat + ':' + n), 'hand');
  const giant = H.find(seat + ':Hill Giant', ['hand']), bears = H.find(seat + ':Grizzly Bears', ['hand']);
  check('before: no flash for Hill Giant', !g.sorceryOk() && !g.flashOk(giant.def, giant));
  H.cast(seat + ':Ride the Avalanche', { keepTurn: true });
  check('after: Hill Giant and Grizzly Bears may be cast as though they had flash', g.flashOk(giant.def, giant) && g.flashOk(bears.def, bears));
  check('Ride the Avalanche resolved', H.z(seat, 'graveyard').includes('Ride the Avalanche'), H.z(seat, 'graveyard'));
  H.cast(seat + ':Hill Giant', { keepTurn: true });
  check('Hill Giant cast on another player\'s turn', H.bf(seat).some(x => /^Hill Giant/.test(x)), { bf: H.bf(seat), hand: H.z(seat, 'hand') });
  check('the permission is used up: no flash for Grizzly Bears', !g.flashOk(bears.def, bears));
  const og1 = H.find(other + ':Hill Giant');
  check(`WHO: seat ${other} gets no flash`, !og.flashOk(og1.def, og1));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Spawning Grounds: the enchanted land makes a 5/5 Beast with trample');
for (const seat of ['me', 'op']) row(`Spawning Grounds on seat ${seat}`, () => {
  const other = seat === 'me' ? 'op' : 'me';
  const H = mk({ [seat]: ['Spawning Grounds', 'Forest', 'Island'], [other]: ['Forest'], op2: [] }, { ai: true, cards });
  const g = H.G(seat), fo = H.put(seat + ':Forest'), is = H.put(seat + ':Island'), ofo = H.put(other + ':Forest');
  H.put(seat + ':Spawning Grounds', 'battlefield', { attachTo: fo }); g.dirty && g.dirty(); H.settle();
  const gr = g.grantedAbilities(fo);
  check('the enchanted Forest has one granted ability', gr.length === 1, gr.length);
  check('the Island has none', g.grantedAbilities(is).length === 0);
  check(`WHO: seat ${other}'s Forest has none`, H.G(other).grantedAbilities(ofo).length === 0);
  if (gr[0]) { const was = H.t.active; H.t.active = g; const info = g.activatable(fo, gr[0]); check('activatable', !!info); if (info) { g.activate(fo, gr[0], info); H.settle(); } H.t.active = was; }
  const b = g.bf.filter(o => o.def.name === 'Beast' && o.isToken);
  check('one 5/5 green Beast token with trample; the Forest tapped', b.length === 1 && H.pt(seat + ':Beast') === '5/5' && H.kws(seat + ':Beast').includes('trample') && fo.tapped, { bf: H.bf(seat), pt: H.pt(seat + ':Beast'), k: H.kws(seat + ':Beast') });
  check(`WHO: seat ${other} gets no Beast`, !H.bf(other).some(x => /Beast/.test(x)));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Benefactor's Draught: draw when an opponent's creature blocks this turn");
for (const seat of ['me', 'op']) row(`Benefactor's Draught on seat ${seat}`, () => {
  const other = seat === 'me' ? 'op' : 'me';
  const H = mk({ [seat]: ["Benefactor's Draught", 'Hill Giant', 'Grizzly Bears'], [other]: ['Grizzly Bears', 'Hill Giant'], op2: ['Grizzly Bears'] }, { ai: true, cards });
  for (const n of ['Hill Giant', 'Grizzly Bears']) { H.put(seat + ':' + n); H.put(other + ':' + n); }
  H.put('op2:Grizzly Bears');
  const g = H.G(seat), og = H.G(other); let h1 = null, oh0 = null, d0 = null;
  H.turn(seat, { main1: () => { const h0 = g.you.hand.length; H.cast(seat + ":Benefactor's Draught", { keepTurn: true }); h1 = g.you.hand.length; d0 = h1 - h0; oh0 = og.you.hand.length; },
    attack: [[seat + ':Hill Giant', other]] }, { [other]: { blocks: { [other + ':Grizzly Bears']: seat + ':Hill Giant' } } });
  check('the Draught resolved', H.z(seat, 'graveyard').includes("Benefactor's Draught"), H.z(seat, 'graveyard'));
  check("an opponent's creature blocked: the caster drew one more", g.you.hand.length === h1 + 1, { d0, h1, now: g.you.hand.length, log: H.log(/block|draw|Draught/i, 12) });
  check(`WHO: seat ${other} drew nothing`, og.you.hand.length === oh0, { oh0, now: og.you.hand.length });
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
