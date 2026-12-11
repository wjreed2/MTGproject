#!/usr/bin/env node
'use strict';
// K5 keyword part tables (keyword:split second, vanishing, soulbond, ascend, bargain, ...). Runner scripts/sim-part-p26-run.js;
// card rows scripts/fixtures/parts/keyword-k5-cards.json. Extra checks (expect) and steps (run):
//   "kw:<Card>:<keyword>:read|unread"   read/keyword.js's reading of that keyword on the card (def.rdKw)
//   "part:<Card>:<keyword>:has|not"     the card lock gives the card words:keyword:<keyword> (playtest-card-lock.js partsOf)
//   "trig:<Card>:<event>:read|unread"   its trigger heads of that event (read/trigger_<event>.js) and the lock's words:trigger:<event>
//   "aw:<Card>:<word>:read|unread"      read/ability_word.js's reading of an ability word on the card
//   "cancast:<seat>:<Card in hand>:yes|no[:<pool>]"   may the seat cast it now (Game#castable), with that mana (default plenty)
//   "canact:<seat>:<Card>:yes|no"       may the seat activate its first non-mana ability now (Game#activatable)
//   "manaok:<seat>:<Card>:yes|no"       may the seat tap it for mana now (a mana ability, 702.61b)
//   "legal:<seat>:cast|none"            the person's legal actions (legal.js) hold a cast / hold nothing but mana and lands
//   "life:<seat>:<n>"  "tokens:<seat>:<Name>:<n>"  "pt:<seat>:<Card>:<p>:<t>"  "haskw:<seat>:<Card>:<kw>:yes|no"
//   "blessing:<seat>:yes|no"            the player has the city's blessing (702.131)
//   "paired:<seat>:<Card>:<Card>|none"  soulbond: who it is paired with (702.95)
//   "zone:<seat>:<Card>:<zone>"
//   run "upkeep:<seat>"                 that player's upkeep triggers go on the stack and resolve
//   run "pad:<seat>:<n>"                n Ornithopter tokens onto the seat's battlefield (permanents to count)
const { runTable } = require('./sim-part-p26-run');
const tablePath = (() => { const P = require('path'), fs = require('fs'), a = process.argv[2]; const tries = [P.resolve(a), P.resolve(__dirname, '..', a), P.resolve(__dirname, a), P.resolve(__dirname, a.replace(/^(\.\/)?scripts\//, ''))]; return tries.find(f => fs.existsSync(f)) || tries[0]; })();
const table = require(tablePath);
const sim = require('../engine2/sim');
const fx = require('./fixtures/parts/keyword-k5-cards.json').cards;
const defOf = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); const ds = sim.loadDeck({ name: 'T', commander: c.name, cards: [Object.assign({}, c, { qty: 1 })] }).unique; return ds.find(d => d.name === name); };
const extra = new Proxy({}, { get: (_, k) => {
  const [kind, a, b, c, d] = String(k).split(':');
  if (kind === 'kw') return () => { const dd = defOf(a); const RKW = require('../engine2/sim/read/keyword'); RKW.parse(dd); const r = dd.rdKw && dd.rdKw[b]; const un = !r || !!r.unread; return { ok: c === 'unread' ? un : !un, det: JSON.stringify(r) }; };
  if (kind === 'part') return () => { const L = require('./playtest-card-lock'); const p = L.partsOf(defOf(a)); return { ok: c === 'not' ? !p.has('words:keyword:' + b) : p.has('words:keyword:' + b) && p.has('keyword:' + b), det: [...p].join(', ') }; };
  if (kind === 'aw') return () => { const AW = require('../engine2/sim/read/ability_word'); const un = AW.unreadOf(defOf(a)).filter(([w]) => w === b); return { ok: c === 'unread' ? un.length > 0 : !un.length, det: JSON.stringify(un) }; };
  // "trig:<Card>:<event>:read|unread"  its <event> trigger heads as read/trigger_<event>.js reads them, and the lock's words:trigger:<event>
  if (kind === 'trig') return () => { const dd = defOf(a), R = require('../engine2/sim/read/trigger_' + b), L = require('./playtest-card-lock'); const recs = dd.triggers.filter(r => r.a.trigger && r.a.trigger.event === b && !r.keyword); const un = recs.some(r => R.read(r, dd).unread); const w = L.partsOf(dd).has('words:trigger:' + b); return { ok: recs.length > 0 && (c === 'unread' ? un && w : !un && !w), det: JSON.stringify(recs.map(r => R.read(r, dd))) }; };
  if (kind === 'cancast') return x => {
    const g = x.G(a), o = g.you.hand.find(y => y.def.name === b); if (!o) return { ok: false, det: 'not in hand' };
    if (d) g.you.pool.push(...d.split('')); else for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG');
    const can = !!g.castable(o, 'hand') && !(x.t.cantCast && x.t.cantCast(g, o)); g.you.pool.length = 0;
    return { ok: c === 'yes' ? can : !can, det: can };
  };
  if (kind === 'canact') return x => {
    const { g, o } = x.bfRef(a + ':' + b); if (!o) return { ok: false, det: 'not on the battlefield' };
    for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG');
    const can = !!g.activatable(o, o.def.activated[0]); g.you.pool.length = 0;
    return { ok: c === 'yes' ? can : !can, det: can };
  };
  if (kind === 'manaok') return x => { const { g, o } = x.bfRef(a + ':' + b); const can = !!o && !o.tapped && (g.sources ? g.sources().some(s => s.obj === o || s === o || s.o === o) : true); return { ok: c === 'yes' ? can : !can, det: can }; };
  if (kind === 'legal') return x => {
    const g = x.G(a), L = require('../engine2/live/legal');
    for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG');
    const acts = L.legalActions(g, { instantOnly: true }); g.you.pool.length = 0;
    const casts = acts.filter(y => y.type !== 'play_land' && y.type !== 'mana' && !/mana/.test(y.type));
    return { ok: b === 'none' ? !casts.length : casts.length > 0, det: acts.map(y => y.type + ' ' + y.label).join('; ') };
  };
  if (kind === 'life') return x => { const n = x.G(a).you.life; return { ok: n === +b, det: n }; };
  if (kind === 'tokens') return x => { const n = x.G(a).bf.filter(o => o.isToken && o.def.name === b).length; return { ok: n === +c, det: n }; };
  if (kind === 'pt') return x => { const { g, o } = x.bfRef(a + ':' + b); if (!o) return { ok: false, det: 'not on the battlefield' }; const ch = g.chars(o); return { ok: ch.power === +c && ch.toughness === +d, det: ch.power + '/' + ch.toughness }; };
  if (kind === 'haskw') return x => { const { g, o } = x.bfRef(a + ':' + b); const h = !!o && g.chars(o).keywords.has(c); return { ok: d === 'yes' ? h : !h, det: o ? [...g.chars(o).keywords] : 'gone' }; };
  if (kind === 'blessing') return x => { const g = x.G(a); if (g.ascendCheck) g.ascendCheck(); const h = !!g.you.blessing; return { ok: b === 'yes' ? h : !h, det: h }; };
  if (kind === 'paired') return x => { const { o } = x.bfRef(a + ':' + b); const m = o && o.pairedWith && o.pairedWith.zone === 'battlefield' ? o.pairedWith.def.name : 'none'; return { ok: m === c, det: m }; };
  if (kind === 'zone') return x => { const f = x.find(a + ':' + b); return { ok: !!f && f.z === c, det: f ? f.z : 'nowhere' }; };
  if (kind === 'upkeep') return x => { const g = x.G(a), was = x.t.active; x.t.active = g; g.phase = 'upkeep'; g.emit('upkeep'); if (g._upkeepTriggers) g._upkeepTriggers(); g.runAt(g.atUpkeep || []); x.settle(); g.phase = 'main1'; x.t.active = was; };
  // run "mill:<seat>:<n>" the player mills n cards (Game#mill, one event); "millc:<seat>:<n>" the same with n creature cards on top
  if (kind === 'mill' || kind === 'millc') return x => { const g = x.G(a); if (kind === 'millc') { const cs = g.you.library.filter(o => o.def.isCreature).slice(0, +b); const rest = g.you.library.filter(o => !cs.includes(o)); g.you.library.length = 0; g.you.library.push(...cs, ...rest); } g.mill(+b); x.settle(); };
  if (kind === 'pad') return x => { const dd = defOf('Ornithopter'); for (let i = 0; i < +b; i++) x.G(a).createToken(dd); x.settle(); };
  return undefined;
} });
process.exit(runTable(table, extra) ? 1 : 0);
