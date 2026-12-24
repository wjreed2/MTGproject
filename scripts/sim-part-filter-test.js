#!/usr/bin/env node
'use strict';
// Part test P34: the free-text qualifiers of a filter, read once by engine2/sim/read/filter.js (f.rdq) and matched by
// filter.js. Table scripts/fixtures/parts/filter.json, cards scripts/fixtures/parts/p34-cards.json (real cards, no DB).
// Each row takes the card's OWN target filter from its data (so the words are the card's), checks whether the reader reads
// it, and matches it against real objects on both seats of a two-seat table (only the legal ones match, whoever controls
// them). A wording the reader cannot read must mark its effect unread (e.rd.unread) or record a gap: never be ignored.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const F = require('../engine2/sim/filter');
const RF = require('../engine2/sim/read/filter');
const fx = require('./fixtures/parts/p34-cards.json').cards;
const table = require('./fixtures/parts/filter.json').rows;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); } else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Wastes', cards: [...new Set(['Wastes', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })) });
function pod(decks) {
  const seats = decks.map((names, i) => ({ deck: sim.loadDeck(deckOf(names.concat(['Island']))), name: 's' + i, pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: false });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone) => {
    const o = ['library', 'hand', 'command', 'graveyard', 'battlefield'].map(z => g.you[z].find(x => (x.def.name === name || x.def.name.split(' // ')[0] === name) && !x._p34)).find(Boolean);
    if (!o) throw new Error('not in deck: ' + name);
    if ((zone || 'battlefield') !== o.zone) g.move(o, zone || 'battlefield'); o.sick = false; o._p34 = true; g.flush(); return o;
  };
  return { t, g: t.games, put };
}
function effectsOf(def) {
  const out = [];
  const walk = es => { for (const e of es || []) { if (!e || typeof e !== 'object') continue; out.push(e); for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k])); if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk([].concat(o)); } };
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'loyaltyAbilities', 'gyAbilities', 'handAbilities']) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walk(a.effects); }
  return out;
}

let group = null;
for (const r of table) {
  if (r.group !== group) { group = r.group; console.log(group); }
  const objs = r.objs || [];
  const mine = [r.card, ...objs.filter(o => o[1] === 0).map(o => o[0]), ...(r.board || [])], theirs = objs.filter(o => o[1] === 1).map(o => o[0]);
  if (r.src && !mine.includes(r.src)) mine.push(r.src);
  const { g, put } = pod([mine, theirs]);
  const me = g[0];
  for (const b of r.board || []) put(me, b);
  const src = put(me, r.card, r.op === 'pump' && /Blight|Decay|Lightning/.test(r.card) ? 'hand' : 'battlefield');
  const e = effectsOf(src.def).find(x => x.op === r.op && x.target && x.target.object && String(x.target.object.text || '').toLowerCase().includes(r.text));
  if (!e) { check(`${r.card}: has a ${r.op} effect whose filter says "${r.text}"`, false); continue; }
  const f = e.target.object;
  check(`${r.card} [${f.text}]: the reading is stamped on the filter (f.rdq)`, !!f.rdq && f.rdq === RF.read(f));
  check(`${r.card} [${f.text}]: ${r.read ? 'read' : 'unread'}`, !RF.qualifierUnread(f) === r.read, RF.read(f).left);
  if (!r.read) {
    // never ignored: its reader marks the effect, or (no reader for this effect type) matching records a gap and matches nothing
    if (r.ownQual) check(`${r.card}: the ${r.op} effect's own reader reads the qualifier (rd.ownQual)`, !!(e.rd && e.rd.ownQual && !e.rd.unread), e.rd);
    else if (e.rd) check(`${r.card}: the ${r.op} effect is marked unread (${e.rd.unread})`, /qualifier/.test(String(e.rd.unread || '')), e.rd);
    else { const any = me.bf.find(o => o !== src) || src; const was = (me.skips.get(src.def.name) || new Set()).size; const m = F.matches(me, f, any, src);
      check(`${r.card}: matching the unread words matches nothing and records a gap`, m === false && (me.skips.get(src.def.name) || new Set()).size > was, [...(me.skips.get(src.def.name) || [])]); }
    continue;
  }
  let ref = null;
  if (r.src) ref = (me.bf.find(o => o.def.name === r.src && o !== src)) || put(me, r.src);
  if (r.x != null) me._runX = r.x;
  if (r.srcCounters) { src.counters = Object.assign({}, src.counters, { '+1/+1': r.srcCounters }); me.dirty && me.dirty(); }
  const placed = [];
  for (const [name, seat, st, want] of objs) {
    const h = g[seat];
    const o = name === r.card && seat === 0 ? src : put(h, name, st.zone);
    if (!st.entered && o.zone === 'battlefield') o.enteredTurn = h.turn - 1;   // on the battlefield since an earlier turn
    if (st.attacking) o.attacking = true;
    if (st.tapped) o.tapped = true;
    if (st.token) o.isToken = true;
    if (st.entered) o.enteredTurn = h.turn;
    if (st.attacked) o.attackedKey = h.turnKey;
    placed.push([o, seat, want]);
  }
  for (const [o, seat, want] of placed) {
    const s = r.src ? ref : src;
    const got = F.matches(me, f, o, s, r.src ? ref : null);
    check(`${r.card} [${f.text}]: ${o.def.name} (seat ${seat}) ${want ? 'matches' : 'does not match'}`, got === want, got);
  }
  me._runX = null;
  { const gaps = [...(me.skips.get(src.def.name) || [])].filter(x => /^filter/.test(x)); check(`${r.card}: no filter gap recorded`, !gaps.length, gaps); }
}

console.log('count: "for each" over a qualifier (Dead of Winter: X is the number of snow permanents you control)');
{ const { g, put } = pod([['Dead of Winter', 'Boreal Druid', 'Snow-Covered Forest', 'Forest', 'Llanowar Elves'], ['Boreal Druid']]);
  const me = g[0], dw = put(me, 'Dead of Winter', 'hand'); put(me, 'Boreal Druid'); put(me, 'Snow-Covered Forest'); put(me, 'Forest'); put(me, 'Llanowar Elves'); put(g[1], 'Boreal Druid');
  const e = effectsOf(dw.def).find(x => x.op === 'pump');
  const n = F.quantity(me, e.n, { src: dw });
  check('Dead of Winter: X counts the two snow permanents you control (not the opponent\'s, not the Forest)', n === 2, n); }

console.log('a qualifier no reader reads is not ignored: the lock keeps the card out');
{ const { g, put } = pod([['Remove Enchantments', 'Ultimate Price'], []]);   // (t326: Glyph of Reincarnation, the sentinel before, is read: read/destroy.js wall_blocked_all)   // (c5: Celestial Kirin, the one before that, is read: filter.js "with that spell's mana value")
  const ck = put(g[0], 'Remove Enchantments', 'hand'), up = put(g[0], 'Ultimate Price', 'hand');
  // (c5c34c: Remove Enchantments is read now, read/bounce.js remove_ench; no real card is left with an unread qualifier, so the sentinel is a
  // made-up destroy whose qualifier no reader reads)
  const e = effectsOf(ck.def).filter(x => x.op === 'destroy');
  check('Remove Enchantments: read (its destroy is the bounce\'s, remove_ench)', e.length >= 1 && e.every(x => x.rd && !x.rd.unread), e.map(x => x.rd));
  { const fa = { kind: 'spell', effects: [{ op: 'destroy', target: { who: 'any', n_targets: 1, object: { types: ['creature'], text: 'creature wearing a purple hat' } }, text: 'Destroy target creature wearing a purple hat.' }], text: 'Destroy target creature wearing a purple hat.' };
    const fr = require('../engine2/sim/read/destroy').read(fa.effects[0], fa, { name: 'Hat Check', text: fa.text });
    check('a made-up qualifier ("creature wearing a purple hat") is an unread qualifier', !!(fr && /qualifier/.test(fr.unread || '')), fr && fr.unread); }   // (e3: Tribal Forcemage, the sentinel before, is read since cards.js's Karona block)
  const d = effectsOf(up.def).find(x => x.op === 'destroy'); check('Ultimate Price: its destroy is read', !!(d.rd && !d.rd.unread), d.rd); }

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
