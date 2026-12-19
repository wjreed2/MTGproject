#!/usr/bin/env node
'use strict';
// K2 keyword tables (entwine, splice, overload, escape, disturb, dash, encore, embalm, blitz): read/keyword.js k2Read reads
// each keyword's printed cost line; the code that casts / activates reads rdKw only. Runner scripts/sim-part-p26-run.js;
// card rows scripts/fixtures/parts/keyword-k2-cards.json. node scripts/sim-part-keyword-k2-test.js <table> (default: all
// nine). Extra steps / checks (run "..." / expect "..."):
//   "kw:<Card>:<keyword>:read|unread|notprinted"   read/keyword.js's reading; "part:<Card>:<keyword>:has|not" words:keyword
//   "cost:<Card>:<keyword>:<mana>[:<parts json kinds>]"  the read cost (mana words, and the kinds of the other parts)
//   run "gycast:<seat>:<Card>:<mode>"   cast it from its owner's graveyard in that mode (escape, disturb) with the row's pool
//                                      ("pool": [...] on the step, else plenty); the check fails if it cannot be cast
//   run "nogycast:<seat>:<Card>:<mode>"  it can NOT be cast that way now (an expect: castable is null)
//   run "gykw:<seat>:<Card>:<kind>"    activate its graveyard keyword (encore, embalm) with the step's pool, then resolve
//   run "want:<seat>:<kind>:yes|no"    the seat's AI pays (or declines) that optional cost (pilot.wantsOptional: entwine, splice)
//   "legal:<seat>:<Card>:<mode>:yes|no[:<field>]"  the person's legal actions (live/legal.js) offer casting it in that mode
//                                      (with that field set, e.g. entwine / splice: the cost words the person is asked about)
//   "haskw:<seat>:<Card>:<keyword>:yes|no"  it has the keyword now (Game#chars); "life:<seat>:<n>"; "hand:<seat>:<n>"
//   "tokens:<seat>:<Name>:<n>"         tokens named <Name> on the seat's battlefield; "tokcolor:<seat>:<Name>:<W>" their colours
//   run "endstep:<seat>"               that player's end step: its delayed triggers (dash, blitz, encore) on the stack, resolved
const P = require('path'), fs = require('fs');
const { runTable } = require('./sim-part-p26-run');
const sim = require('../engine2/sim');
const RKW = require('../engine2/sim/read/keyword');
const fx = require('./fixtures/parts/keyword-k2-cards.json').cards.concat(require('./fixtures/parts/p26-cards.json').cards);
const defOf = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return sim.loadDeck({ name: 'T', commander: c.name, cards: [Object.assign({}, c, { qty: 1 })] }).unique.find(d => d.name === c.name); };
const fill = (g, st) => { g.you.pool.length = 0; if (st && st.pool) g.you.pool.push(...st.pool); else { for (let i = 0; i < 14; i++) g.you.pool.push('WUBRG'); g.you.pool.push('C', 'C'); } };
const extra = new Proxy({}, { get: (_, k) => {
  const [kind, a, b, c, d, e] = String(k).split(':');
  if (kind === 'kw') return () => { const df = defOf(a); RKW.parse(df); const r = df.rdKw && df.rdKw[b]; const st = !r || r.unread ? 'unread' : r.notPrinted ? 'notprinted' : 'read'; return { ok: st === c, det: JSON.stringify(r) }; };
  if (kind === 'part') return () => { const L = require('./playtest-card-lock'); const p = L.partsOf(defOf(a)); return { ok: c === 'not' ? !p.has('words:keyword:' + b) : p.has('words:keyword:' + b) && p.has('keyword:' + b), det: [...p].join(', ') }; };
  if (kind === 'cost') return () => { const kc = RKW.k2Cost(defOf(a), b); const kinds = kc ? kc.parts.map(p => p.kind).join(',') : null; return { ok: !!kc && kc.mana === c && (d == null ? !kc.parts.length : kinds === d), det: JSON.stringify(kc) }; };
  if (kind === 'gycast' || kind === 'nogycast') return (x, st) => {
    const g = x.G(a), f = x.find(a + ':' + b); if (!f || f.z !== 'graveyard') throw new Error(b + ' is not in the graveyard: ' + (f ? f.z : 'nowhere'));
    const was = x.t.active; x.t.active = g; x.aimPilot(g, st || {}); fill(g, st);
    const info = g.castable(f.o, c);
    if (kind === 'nogycast') { g.you.pool.length = 0; x.t.active = was; if (info) throw new Error(b + ' could be cast for ' + c); return; }
    if (!info) { g.you.pool.length = 0; x.t.active = was; throw new Error(b + ' cannot be cast for ' + c); }
    g.cast(f.o, info); g.you.pool.length = 0; x.settle(); x.t.active = was;
  };
  if (kind === 'gykw') return (x, st) => {
    const g = x.G(a), was = x.t.active; x.t.active = g; fill(g, st);
    const o = g.graveyardKeywordOptions().find(o => o.obj.def.name === b && o.kind === c);
    if (!o) { g.you.pool.length = 0; x.t.active = was; throw new Error(b + ': ' + c + ' not offered'); }
    g.useGraveyardKeyword(o); g.you.pool.length = 0; x.settle(); x.t.active = was;
  };
  if (kind === 'want') return x => { const P0 = x.G(a).pilot, w0 = P0.wantsOptional; P0.wantsOptional = function (g, obj, k, ...r) { return k === b ? (c === 'yes' ? (r[1] || 1) : 0) : (w0 ? w0.call(this, g, obj, k, ...r) : 0); }; };
  if (kind === 'legal') return x => {
    const g = x.G(a), L = require('../engine2/live/legal'); fill(g); const was = x.t.active; x.t.active = g; g.isHuman = true;
    const acts = L.legalActions(g).filter(ac => ac.type === 'cast' && ac.card && String(ac.card.name || '').split(' // ')[0] === b.split(' // ')[0] && ac.mode === c);
    g.you.pool.length = 0; x.t.active = was;
    const has = acts.length > 0 && (!e || acts.some(ac => ac[e] != null && [].concat(ac[e]).length));
    return { ok: d === 'yes' ? has : !acts.length, det: JSON.stringify(acts.map(ac => ({ mode: ac.mode, label: ac.label, entwine: ac.entwine, splice: ac.splice }))) };
  };
  if (kind === 'haskw') return x => { const { g, o } = x.bfRef(a + ':' + b); const h = !!o && g.chars(o).keywords.has(c); return { ok: d === 'yes' ? h : !h, det: o ? [...g.chars(o).keywords] : 'gone' }; };
  if (kind === 'life') return x => ({ ok: x.G(a).you.life === +b, det: x.G(a).you.life });
  if (kind === 'hand') return x => ({ ok: x.G(a).you.hand.length === +b, det: x.G(a).you.hand.map(o => o.def.name) });
  if (kind === 'tokens') return x => { const n = x.G(a).bf.filter(o => o.isToken && o.def.name === b).length; return { ok: n === +c, det: n }; };
  if (kind === 'tokcolor') return x => { const ts = x.G(a).bf.filter(o => o.isToken && o.def.name === b); return { ok: ts.length > 0 && ts.every(o => (o.def.colors || []).join('') === c && o.def.subLc.includes('zombie')), det: ts.map(o => [(o.def.colors || []).join(''), o.def.subLc.join(' ')]) }; };
  // "encoreat:<seat>:<Name>" the seat's encore tokens of that name each attack a different living opponent (702.141a)
  if (kind === 'encoreat') return x => { const g = x.G(a), ts = g.bf.filter(o => o.isToken && o.def.name === b), at = ts.map(o => o.encoreAt && o.encoreAt.game); const opps = g.opps.map(p => p.game); return { ok: ts.length === opps.length && opps.every(h => at.includes(h)), det: at.map(h => h ? h.name : null) }; };
  // "backup:<seat>:<Card>" the card is on the battlefield with its back face up (disturb, 702.146b)
  if (kind === 'backup') return x => { const g = x.G(a), o = g.bf.find(m => m.def && m.def.name !== b.split(' // ')[0] && fx.find(c => c.name.split(' // ')[0] === b.split(' // ')[0] && c.name.split(' // ')[1] === m.def.name)); return { ok: !!o, det: g.bf.map(m => m.def.name) }; };
  // "escaped:<seat>:<Card>" an escaped permanent is on the battlefield; an escaped instant or sorcery is back in the graveyard (702.138a)
  if (kind === 'escaped') return x => { const f = x.find(a + ':' + b), perm = defOf(b).isPermanent; return { ok: !!f && f.z === (perm ? 'battlefield' : 'graveyard'), det: f ? f.z : 'gone' }; };
  // "gylegal:<seat>:<Card>:<kind>:yes|no" the person's legal actions offer that graveyard keyword (embalm / encore)
  if (kind === 'gylegal') return x => { const g = x.G(a), L = require('../engine2/live/legal'); fill(g); const was = x.t.active; x.t.active = g; g.isHuman = true; const acts = L.legalActions(g).filter(ac => /#/.test(ac.id || '') && String(ac.id).endsWith('#' + c) && ac.card && String(ac.card.name || '').split(' // ')[0] === b.split(' // ')[0]); g.you.pool.length = 0; x.t.active = was; return { ok: d === 'yes' ? acts.length > 0 : !acts.length, det: JSON.stringify(acts.map(ac => ac.id)) }; };
  // "inexile:<seat>:<Card>" the card itself (not a token) is in its owner's exile
  if (kind === 'inexile') return x => { const g = x.G(a), o = g.you.exile.find(m => !m.isToken && m.def && (m.def.name === b || m.def.name === b.split(' // ')[0])); return { ok: !!o, det: g.you.exile.map(m => m.def.name) }; };
  // "anytokens:<seat>:<n>" tokens of any name on the seat's battlefield
  if (kind === 'anytokens') return x => { const n = x.G(a).bf.filter(o => o.isToken).length; return { ok: n === +b, det: x.G(a).bf.filter(o => o.isToken).map(o => o.def.name) }; };
  // "nogykw:<seat>:<Card>:<kind>" the graveyard keyword is NOT offered now (no mana in the pool)
  if (kind === 'nogykw') return x => { const g = x.G(a); g.you.pool.length = 0; const o = g.graveyardKeywordOptions().find(o => o.obj.def.name === b && o.kind === c); return { ok: !o, det: !!o }; };
  // "pt:<seat>:<Card>:<p>:<t>" its power / toughness now; "tapped:<seat>:<Card>:yes|no"
  if (kind === 'pt') return x => { const { g, o } = x.bfRef(a + ':' + b); if (!o) return { ok: false, det: 'gone' }; const ch = g.chars(o); return { ok: ch.power === +c && ch.toughness === +d, det: ch.power + '/' + ch.toughness }; };
  if (kind === 'tapped') return x => { const { o } = x.bfRef(a + ':' + b); return { ok: !!o && (c === 'yes' ? !!o.tapped : !o.tapped), det: o ? o.tapped : 'gone' }; };
  // "tokpt:<seat>:<Name>:<p>:<t>" every token of that name; "tokkw:<seat>:<Name>:<kw>" every token has it
  if (kind === 'tokpt') return x => { const g = x.G(a), ts = g.bf.filter(o => o.isToken && o.def.name === b); return { ok: ts.length > 0 && ts.every(o => g.chars(o).power === +c && g.chars(o).toughness === +d), det: ts.map(o => g.chars(o).power + '/' + g.chars(o).toughness) }; };
  if (kind === 'tokkw') return x => { const g = x.G(a), ts = g.bf.filter(o => o.isToken && o.def.name === b); return { ok: ts.length > 0 && ts.every(o => g.chars(o).keywords.has(c)), det: ts.map(o => [...g.chars(o).keywords]) }; };
  // "onemode:<seat>:<Goblin>:3" Goblin War Party without entwine: either three 1/1 tokens or none (one mode, not both)
  if (kind === 'onemode') return x => { const g = x.G(a), ts = g.bf.filter(o => o.isToken && o.def.name === b); const both = ts.length === +c && ts.every(o => g.chars(o).power === 2); return { ok: !both, det: ts.map(o => g.chars(o).power) }; };
  // "landplays:<seat>:<n>" land plays allowed this turn
  if (kind === 'landplays') return x => { const g = x.G(a), n = g.you.landPlays; return { ok: n === +b, det: n }; };
  // "logs:<seat>:<regex>" the seat's log has a line matching it
  if (kind === 'logs') return x => { const g = x.G(a), re = new RegExp(String(k).split(':').slice(2).join(':'), 'i'); return { ok: (g.log || []).some(l => re.test(l.text)), det: (g.log || []).slice(-6).map(l => l.text) }; };
  if (kind === 'endstep') return x => { const g = x.G(a), was = x.t.active; x.t.active = g; g.runAt(g.endStep); x.settle(); x.t.active = was; };
  if (kind === 'combat') return x => {
    const g = x.G(a), was = x.t.active; x.t.active = g;
    g.pilot.chooseAttackers = gg => gg.bf.filter(o => gg.isCreature(o) && !o.tapped && (!o.sick || gg.chars(o).keywords.has('haste')));
    for (const h of x.t.games) if (h !== g) h.pilot.chooseBlocks = (dg, atts) => { const m = new Map(); if (b && dg === x.G(b)) { const { o } = x.bfRef(b + ':' + c); if (o) m.set(atts[0], [o]); } return m; };
    g.combatPhase(); x.settle(); x.t.active = was;
  };
  return undefined;
} });
const ALL = ['entwine', 'splice', 'overload', 'escape', 'disturb', 'dash', 'encore', 'embalm', 'blitz'];
const tables = process.argv[2] ? [process.argv[2]] : ALL.map(k => 'fixtures/parts/keyword_' + k + '.json');
let failed = 0;
for (const a of tables) {
  const f = [P.resolve(a), P.resolve(__dirname, a), P.resolve(__dirname, '..', a)].find(x => fs.existsSync(x));
  if (!f) { if (process.argv[2]) { console.log('no table ' + a); failed++; } continue; }
  failed = runTable(require(f), extra);   // (the runner counts across tables)
}
process.exit(failed ? 1 : 0);
