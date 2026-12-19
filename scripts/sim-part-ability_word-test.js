#!/usr/bin/env node
'use strict';
// Part test P53: ability words (207.2c) and trigger:saga_chapter (714). An ability word has no rules meaning: each one names
// a condition (read/branch.js), a trigger head (read/trigger_<event>.js) or an amount / keyword action; read/ability_word.js
// checks the words under it are read. Rows (true and false on real cards): scripts/fixtures/parts/ability_word.json, run by
// the shared runner scripts/sim-part-p26-run.js; saga chapters are read by read/trigger_saga_chapter.js (Game#_lore, 714.4).
// Also: the reader's own wordings, every fixture card's ability words read, and the catch-all trigger event the data calls
// gains_ability_word_bonus (read/trigger_gains_ability_word_bonus.js).
const path = require('path');
const { Game } = require('../engine2/sim/game');
const sim = require('../engine2/sim');
const AW = require('../engine2/sim/read/ability_word');
const SC = require('../engine2/sim/read/trigger_saga_chapter');
const GA = require('../engine2/sim/read/trigger_gains_ability_word_bonus');
const fx = require('./fixtures/parts/ability_word-cards.json').cards;
const table = require(process.argv[2] ? path.resolve(process.argv[2]) : './fixtures/parts/ability_word.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}

// chapter abilities put on the stack (Game#_lore calls _ability with ctx.sagaChapter)
let chapters = [];
const ab0 = Game.prototype._ability;
Game.prototype._ability = function (src, label, effs, ctx) { if (ctx && ctx.sagaChapter) chapters.push(ctx.sagaChapter); return ab0.call(this, src, label, effs, ctx); };
const extra = {
  watch() { chapters = []; },
  chapters(c, st) { return { ok: chapters.length === st.chapters, det: chapters.length }; },
  turn(c, st) { const g = c.G(st.seat || 'me'); c.t.active = g; g.pilot.chooseAttackers = () => []; g.yourTurn(false); c.t.active = c.G('me'); },
  loreHold(c, st) { const { g, o } = c.bfRef(st.card); c.t.running = true; (o.home || g)._lore(o); },
  readAhead(c, st) { c.G(st.seat || 'me').pilot.chooseReadAhead = () => st.n; },
  attacked(c, st) { c.G(st.seat || 'me').attackedThisTurn = true; },
  combat(c, st) { const g = c.G(st.seat || 'me'); c.t.active = g; g.pilot.chooseAttackers = (gg) => gg.bf.filter(o => gg.isCreature(o) && !o.sick); g.combatPhase(); c.settle(); },
  roll(c, st) { const g = c.G(st.seat || 'me'); for (let i = 0; i < (st.n || 1); i++) g.emit('die_roll', { amount: 3, controller: 'you' }); c.settle(); },
  // P53b: damage dealt to a creature (enrage), poison counters for an opponent (corrupted), a creature tapped (battalion false)
  dmg(c, st) { const { g, o } = c.bfRef(st.card); (o.home || g).damageCreature(o, st.n || 1, null, {}); c.settle(); },
  poison(c, st) { c.G(st.seat || 'op').you.poison = st.n; },
  tapIt(c, st) { const { o } = c.bfRef(st.card); o.tapped = true; },
  // P53c: a Room's other door unlocked (Game#unlock: fully unlocked, eerie), tokens a seat controls
  unlock(c, st) { const g = c.G(st.seat || 'me'); for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG'); const os = g.unlockOptions(); c.t.active = g; if (!os.length) throw new Error('no door to unlock'); g.unlock(os[0]); g.you.pool.length = 0; c.settle(); c.t.active = c.G('me'); },
  untapNow(c, st) { const { g, o } = c.bfRef(st.card); o.tapped = false; (o.home || g).untappedNow([o]); c.settle(); },   // P53c inspired (P31c trigger_tap)
  // P53d channel: activate the k-th ability the card has in the hand (Game#handActivatable / activateFromHand); st.pool exact mana
  handAct(c, st) {
    const { g, name } = c.split(st.card); const o = g.you.hand.find(x => x.def.name === name || x.def.name.split(' // ')[0] === name);
    if (!o) throw new Error('not in hand: ' + st.card);
    c.aimPilot(g, st); c.t.active = g; g.you.pool.length = 0;
    if (st.pool) g.you.pool.push(...st.pool); else for (let i = 0; i < 10; i++) g.you.pool.push('WUBRG');
    const rec = o.def.handAbilities[st.k || 0], info = g.handActivatable(o, rec);
    g.lastHandAct = !!info;
    if (info) g.activateFromHand(o, rec, info);
    g.you.pool.length = 0;
  },
  handActed(c, st) { const got = !!c.G(st.seat || 'me').lastHandAct; return { ok: got === st.handActed, det: got }; },
  // P53d imprint: the card is linked to its source (607.2a): exiledWith, Game imprinted or linkedExile
  linked(c, st) {
    const out = []; let ok = true;
    for (const [k, src] of Object.entries(st.linked)) {
      const s = c.refOf(src); const name = k.split(':').slice(1).join(':');
      const ex = c.t.games.flatMap(h => h.you.exile).filter(o => o.def.name === name);
      const hit = ex.find(o => o.exiledWith === s || (s && s.imprinted === o) || (s && (s.linkedExile || []).some(x => x.o === o)));
      if (!hit) { ok = false; out.push(k + ' not linked to ' + src + ' (' + ex.length + ' in exile)'); }
    }
    return { ok, det: out.join('; ') };
  },
  // P53d: the start of combat on a seat's turn (lieutenant, formidable) and its second main phase (survival, 505.1a)
  begin(c, st) { const g = c.G(st.seat || 'me'); c.aimPilot(g, st); c.t.active = g; g.emit('begin_combat'); c.settle(); },
  main2(c, st) { const g = c.G(st.seat || 'me'); c.aimPilot(g, st); c.t.active = g; g.emit('postcombat_main', { mainNth: 2 }); c.settle(); },
  anyCounter(c, st) { const o = c.refOf(st.anyCounter); const n = o ? Object.values(o.counters || {}).reduce((a, b) => a + b, 0) : 0; return { ok: n === 1, det: o && o.counters }; },
  ntok(c, st) { const n = c.G(st.seat || 'me').bf.filter(o => o.isToken).length; return { ok: n === st.ntok, det: n }; },
  eot(c, st) { const g = c.G(st.seat || 'me'); c.t.active = g; g.emit('end_step', { controller: 'you' }); c.settle(); },
  pt(c, st) {
    const out = []; let ok = true;
    for (const [k, v] of Object.entries(st.pt)) {
      const o = c.refOf(k); if (!o) { ok = false; out.push(k + ' missing'); continue; }
      const ch = (o.home || c.split(k).g).chars(o);
      const m = /^([=+-])(\d+)\/([+-]?)(\d+)$/.exec(v);
      let wp, wt;
      if (m[1] === '=') { wp = +m[2]; wt = +m[4]; } else { const s = m[1] === '-' ? -1 : 1, s2 = m[3] === '-' || (m[1] === '-' && !m[3]) ? -1 : 1; wp = o.def.basePower + s * m[2]; wt = o.def.baseToughness + s2 * m[4]; }
      if (ch.power !== wp || ch.toughness !== wt) { ok = false; out.push(`${k} ${ch.power}/${ch.toughness} want ${wp}/${wt}`); }
    }
    return { ok, det: out.join('; ') };
  },
  kw(c, st) {
    const out = []; let ok = true;
    for (const [k, ks] of Object.entries(st.kw)) { const o = c.refOf(k); const g = o && (o.home || c.split(k).g); for (const w of ks) if (!o || !g.hasKw(o, w)) { ok = false; out.push(k + ' lacks ' + w); } for (const w of (st.nokw || {})[k] || []) if (o && g.hasKw(o, w)) { ok = false; out.push(k + ' has ' + w); } }
    return { ok, det: out.join('; ') };
  },
  canAct(c, st) {
    const out = []; let ok = true;
    for (const [k, want] of Object.entries(st.canAct)) {
      const o = c.refOf(k), g = o && (o.home || c.split(k).g);
      for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG');
      const rec = o.def.activated[0]; const got = !!g.activatable(o, rec); g.you.pool.length = 0;
      if (got !== want) { ok = false; out.push(k + ' ' + got); }
    }
    return { ok, det: out.join('; ') };
  },
  tapped(c, st) { const o = c.refOf(st.tapped); return { ok: !!(o && o.tapped), det: o ? o.tapped : 'missing' }; },
  shieldOf(c, st) { const out = []; let ok = true; for (const [k, want] of Object.entries(st.shieldOf)) { const o = c.refOf(k), g = o && (o.home || c.split(k).g); const got = !!(o && g.regenShield(o)); if (got !== want) { ok = false; out.push(k + ' ' + got); } } return { ok, det: out.join('; ') }; },
};

console.log('reader: the words under each ability word');
{
  const def = (name, text, kws, more) => Object.assign({ name, text, keywords: new Map(kws.map(k => [k, null])), triggers: [], abilities: [] }, more || {});
  const cases = [
    [def('A', 'Threshold — This creature gets +2/+2 as long as there are seven or more cards in your graveyard.', ['threshold']), 'threshold', true],
    [def('A', 'Delirium — {T}: Add {B}. Activate only if there are four or more card types among cards in your graveyard.', ['delirium']), 'delirium', true],
    [def('A', 'Raid — When this creature enters, if you attacked this turn, draw a card.', ['raid']), 'raid', true],
    [def('A', 'Revolt — At the beginning of your end step, if a permanent left the battlefield under your control this turn, draw.', ['revolt']), 'revolt', true],
    [def('A', 'Coven — At the beginning of combat on your turn, if you control three or more creatures with different powers, draw.', ['coven']), 'coven', true],
    [def('A', 'Hellbent — Skip your upkeep step if you have no cards in hand.', ['hellbent']), 'hellbent', true],
    [def('A', 'Spell mastery — If there are two or more instant and/or sorcery cards in your graveyard, draw a card.', ['spell mastery']), 'spell mastery', true],
    [def('A', 'Domain — This spell costs {1} less to cast for each basic land type among lands you control.', ['domain']), 'domain', true],
    [def('A', 'Metalcraft — {T}: Add {C}. Activate only if you control three or more artifacts and only once each turn.', ['metalcraft']), 'metalcraft', true],
    [def('A', 'Threshold — This creature gets +1/+1 as long as there are seven or more cards in your graveyard and the moon is full.', ['threshold']), 'threshold', false],
    [def('A', 'Morbid — If the moon is full this turn, draw a card.', ['morbid']), 'morbid', false],
    [def('A', 'Heroic — Whenever you cast a spell that targets this creature, draw a card.', ['heroic']), 'heroic', false],   // no trigger record: unread
    [def('A', 'Ferocious — When this creature enters, draw a card.', ['ferocious']), 'ferocious', true],
    [def('A', 'Flying', ['threshold']), 'threshold', false],   // no line under the word
    // P53b
    [def('A', 'Corrupted — This creature has double strike as long as an opponent has three or more poison counters.', ['corrupted']), 'corrupted', true],
    [def('A', 'Corrupted — Unless an opponent has three or more poison counters, this spell costs {2} more.', ['corrupted']), 'corrupted', true],
    [def('A', 'Enrage — Whenever this creature is dealt damage, draw a card.', ['enrage']), 'enrage', false],   // no trigger record: unread
    [def('A', 'Constellation — Whenever an enchantment you control enters, draw a card.', ['constellation'], { triggers: [{ a: { text: 'Constellation — Whenever an enchantment you control enters, draw a card.', trigger: { event: 'dies' } } }] }), 'constellation', false],   // filed under another event
    // P53d
    [def('A', 'Channel \u2014 {1}{G}, Discard this card: Draw a card.', ['channel']), 'channel', false],   // no ability from the hand: unread
    [def('A', 'Imprint \u2014 As this Vehicle enters, exile a creature card from a graveyard.', ['imprint']), 'imprint', false],   // a replacement: unread
    [def('A', 'Formidable \u2014 {G}: Draw. Activate only if creatures you control have total power 8 or greater.', ['formidable']), 'formidable', true],
    [def('A', 'Formidable \u2014 If those creatures have total power 8 or greater, draw.', ['formidable']), 'formidable', false],
    [def('A', 'Lieutenant \u2014 As long as you control your commander, this creature gets +2/+2.', ['lieutenant']), 'lieutenant', true],
    [def('A', 'Undergrowth \u2014 When this creature enters, you gain 1 life for each creature card in your graveyard.', ['undergrowth']), 'undergrowth', true],
    [def('A', 'Undergrowth \u2014 When this creature enters, you gain 1 life for each land card in your graveyard.', ['undergrowth']), 'undergrowth', false],
    [def('A', 'Rally \u2014 Whenever this creature or another Ally you control enters, draw a card.', ['rally']), 'rally', false],   // no trigger record: unread
  ];
  for (const [d, w, want] of cases) { const u = AW.unreadLines(d, w); check(`${w}: "${d.text.slice(0, 80)}" ${want ? 'read' : 'unread'}`, !u === want, u); }
  // revolt and coven: read by the condition reader, not by the WORDS catch-all
  const RB = require('../engine2/sim/read/branch');
  check('revolt condition read as turn left_yours', RB.read({ text: 'if a permanent left the battlefield under your control this turn' }).what === 'left_yours');
  check('corrupted condition read as opp_poison', RB.read({ text: 'if an opponent has three or more poison counters' }).k === 'opp_poison');
  check('revolt "as long as" read as turn left_yours', RB.read({ text: 'as long as a permanent left the battlefield under your control this turn' }).what === 'left_yours');
}

console.log('reader: saga chapter numbers');
{
  const R = (text, cond) => SC.read({ a: { text, trigger: { event: 'saga_chapter', condition: cond ? { text: cond } : null } } });
  const cases = [
    ['I — Destroy target nonland permanent.', 'I', [1]], ['I, II — Create a 2/2 Knight.', 'I, II', [1, 2]], ['III — Draw.', 'chapter III', [3]],
    ['IV — Mega Flare — deals damage.', 'IV', [4]], ['II — Draw.', null, [2]], ['I, II — Mill two cards.', 'II', [2]], ['VI — Win.', 'Chapter VI', [6]],
  ];
  for (const [t, c, want] of cases) { const rd = R(t, c); check(`"${t}" (${c}) -> ${want}`, !rd.unread && JSON.stringify(rd.chapters) === JSON.stringify(want), rd); }
  check('"a chapter ability of a Saga you control triggers" is unread (not a chapter)', !!R('Whenever a chapter ability of a Saga you control triggers, draw.', 'a chapter ability of a Saga you control triggers').unread);
  check('"the final chapter ability of a Saga you control triggers" reads since e2 (Historian\'s Boon: no chapter, saga_final_trig)', (r => !r.unread && r.final === 'you' && r.on === 'trig')(R('Whenever the final chapter ability of a Saga you control triggers, draw.', 'the final chapter ability of a Saga you control triggers')));
}

console.log('reader: the data\'s catch-all event (gains_ability_word_bonus)');
{
  const R = t => GA.read({ a: { text: t, trigger: { event: 'gains_ability_word_bonus' } } });
  check('"Whenever you roll a die" hears die_roll', R('Whenever you roll a die, put a +1/+1 counter on this creature.').hear === 'die_roll');
  for (const [t, need] of [['Whenever you commit a crime, draw a card.', 'crime event'], ['Whenever you expend 4, this creature gets +1/+1 until end of turn.', 'expend (mana spent this turn)'],
    ['Whenever you roll a 2, each opponent loses 1 life.', 'die results (a value, one or more dice, the Nth die)'], ['Visit — Draw a card.', 'Attractions']]) {
    const rd = R(t); check(`"${t.slice(0, 50)}" unread, needs ${need}`, !!rd.unread && rd.needs === need, rd);
  }
}

console.log('fixture cards: every ability word they print is read');
{
  const deck = sim.loadDeck({ name: 'x', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: 1 })) });
  const used = new Set(table.rows.map(r => r.card));
  const un = [];
  for (const d of deck.unique) if (used.has(d.name) || used.has(d.name.split(' // ')[0])) for (const [w, u] of AW.unreadOf(d)) un.push(d.name + ' ' + w + ': ' + u);
  check(`${used.size} table cards, no ability word unread`, !un.length, un);
  const sc = [];
  for (const d of deck.unique) for (const r of d.triggers || []) if (r.a.trigger.event === 'saga_chapter' && SC.read(r).unread) sc.push(d.name);
  check('no saga chapter of a fixture card unread', !sc.length, sc);
}

const { runTable } = require('./sim-part-p26-run');
const f = runTable(table, extra);
console.log(`\nreaders: ${passed} passed, ${failed} failed`);
process.exit(f || failed ? 1 : 0);
