#!/usr/bin/env node
'use strict';
// K8 keyword tables (the K8 keywords and ability words; same step language as sim-part-k7-test.js). Runner
// scripts/sim-part-p26-run.js; card rows scripts/fixtures/parts/keyword-k8-cards.json. Extra checks / steps:
//   "kw:<Card>:<keyword>:read|unread"   read/keyword.js's reading of the keyword on the card (def.rdKw)
//   "part:<Card>:<keyword>:has|not"     the card lock gives the card words:keyword:<keyword>
//   "zone:<seat>:<Card>:<zone>"         where the card is;  "life:<seat>:<n>";  "pt:<seat>:<Card>:<p>:<t>"
//   "canblock:<def seat>:<Blocker>:<att seat>:<Attacker>:yes|no"  Table#canBlock (the AI's blocks and the person's, driver.js)
//   "canattack:<seat>:<Card>:yes|no"    Game#cantAttackWhy is empty
//   run "combat:<seat>[:<blocker seat>:<Blocker>]"  the seat attacks with every untapped non-sick creature (first opponent)
const { runTable } = require('./sim-part-p26-run');
const P = require('path'), fs = require('fs');
const tablePath = (() => { const a = process.argv[2] || 'fixtures/parts/keyword_skulk.json'; const tries = [P.resolve(a), P.resolve(__dirname, '..', a), P.resolve(__dirname, a), P.resolve(__dirname, a.replace(/^(\.\/)?scripts\//, ''))]; return tries.find(f => fs.existsSync(f)) || tries[0]; })();
const table = require(tablePath);
if (!table.cards) table.cards = 'fixtures/parts/keyword-k8-cards.json';
const sim = require('../engine2/sim');
const fx = require('./fixtures/parts/keyword-k8-cards.json').cards.concat(require('./fixtures/parts/p26-cards.json').cards);
const defOf = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return sim.loadDeck({ name: 'T', commander: c.name, cards: [Object.assign({}, c, { qty: 1 })] }).unique.find(d => d.name === name); };
const CAST_OK = { v: null };   // (K8b: the last castfrom step's castable)
const extra = new Proxy({}, { get: (_, k) => {
  const [kind, a, b, c, d, e, ...rest] = String(k).split(':');
  if (kind === 'kw') return () => { let df = defOf(a); if (df.backDef && !(df.keywords && df.keywords.has(b))) df = df.backDef; const RKW = require('../engine2/sim/read/keyword'); RKW.parse(df); const r = df.rdKw && df.rdKw[b]; const un = !r || !!r.unread; return { ok: c === 'unread' ? un : !un, det: JSON.stringify(r) }; };
  if (kind === 'part') return () => { const L = require('./playtest-card-lock'); const p = L.partsOf(defOf(a)); return { ok: c === 'not' ? !p.has('words:keyword:' + b) : p.has('words:keyword:' + b), det: [...p].join(', ') }; };
  if (kind === 'zone') return x => { const f = x.find(a + ':' + b); return { ok: !!f && f.z === c, det: f ? f.z : 'nowhere' }; };
  if (kind === 'life') return x => { const n = x.G(a).you.life; return { ok: n === +b, det: n }; };
  if (kind === 'pt') return x => { const { g, o } = x.bfRef(a + ':' + b); if (!o) return { ok: false, det: 'not on the battlefield' }; const ch = g.chars(o); return { ok: ch.power === +c && ch.toughness === +d, det: ch.power + '/' + ch.toughness }; };
  if (kind === 'canblock') return x => { const dg = x.G(a), ag = x.G(c); const bl = x.bfRef(a + ':' + b).o, at = x.bfRef(c + ':' + d).o; const ok = !!(bl && at) && x.t.canBlock(dg, bl, ag, at); return { ok: e === 'yes' ? ok : !ok, det: ok }; };
  if (kind === 'canattack') return x => { const { g, o } = x.bfRef(a + ':' + b); const why = o && g.cantAttackWhy ? g.cantAttackWhy(o) : 'gone'; const ok = !why; return { ok: c === 'yes' ? ok : !ok, det: why }; };
  if (kind === 'combat') return x => {
    const g = x.G(a), was = x.t.active; x.t.active = g;
    g.pilot.chooseAttackers = gg => { const out = gg.bf.filter(o => gg.isCreature(o) && !o.sick && !o.tapped && !o.k8Stay); if (gg.isHuman) gg.attackPlan = new Map(out.map(o => [o, gg.opps[0]])); return out; };
    if (g.isHuman) g.pilot.ninjutsu = () => {};   // (the person's ninjutsu window: driver ninjutsuStep, not in this stub)
    for (const h of x.t.games) if (h !== g) h.pilot.chooseBlocks = (dg, atts) => { const m = new Map(); if (b && dg === x.G(b)) { const os = String(c).split(',').map(n => x.bfRef(b + ':' + n).o).filter(Boolean); if (os.length) m.set(atts[0], os); } return m; };   // (K8: several blockers, 'A,B')
    g.combatPhase(); x.settle(); x.t.active = was;
  };
  // run "unleash:<seat>:yes|no": the seat's AI pilot's unleash answer (pilot.chooseUnleash)
  if (kind === 'unleash') return x => { x.G(a).pilot.chooseUnleash = () => b === 'yes'; };
  // "ctr:<seat>:<Card>:<kind>:<n>" the counters of that kind on it
  if (kind === 'ctr') return x => { const { o } = x.bfRef(a + ':' + b); const n = o ? ((o.counters || {})[c] || 0) : -1; return { ok: n === +d, det: n }; };
  // "gyok:<seat>:<Card>:yes|no[:<phase>]" Game#graveyardActivatable for its first graveyard ability (the seat active, main 1,
  // or that phase; phase 'opp' = another seat's turn); run "gyact:<seat>:<Card>" activates it (step aim / aims choose the targets)
  if (kind === 'gyok') return x => { const g = x.G(a), f = x.find(a + ':' + b), o = f && f.o; const was = x.t.active, ph = g.phase;
    x.t.active = d === "opp" ? x.t.games.find(h => h !== g) : g; if (d && d !== "opp") g.phase = d; for (let i = 0; i < 8; i++) g.you.pool.push("WUBRG");
    const info = o && o.def.gyAbilities[0] && g.graveyardActivatable(o, o.def.gyAbilities[0]); x.t.active = was; g.phase = ph; g.you.pool.length = 0;
    return { ok: c === 'yes' ? !!info : !info, det: !!info }; };
  if (kind === 'gyact') return (x, st) => { const g = x.G(a), o = x.find(a + ':' + b).o, rec = o.def.gyAbilities[0]; const was = x.t.active; x.t.active = g;
    x.aimPilot(g, st); for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG'); const info = g.graveyardActivatable(o, rec); if (!info) throw new Error('not activatable');
    g.activateFromGraveyard(o, rec, info); g.you.pool.length = 0; x.settle(); x.t.active = was; };
  // "encoded:<seat>:<Card>:<Creature>:yes|no" the card is exiled encoded on that creature (cipher, Game#encodedOn)
  if (kind === 'encoded') return x => { const { g, o } = x.bfRef(a + ':' + c); const f = x.find(a + ':' + b); const on = !!o && !!f && g.encodedOn(o).includes(f.o) && f.z === 'exile'; return { ok: d === 'yes' ? on : !on, det: { zone: f && f.z, on } }; };
  // "tokens:<seat>:<Name>:<n>"; "hand:<seat>:<n>"; "lib:<seat>:<n>"
  if (kind === 'tokens') return x => { const n = x.G(a).bf.filter(o => o.isToken && o.def.name === b).length; return { ok: n === +c, det: n }; };
  // "bfcount:<seat>:<n>" permanents on the seat's battlefield; "ctl:<seat>:<Card>" the card is on the battlefield under that seat (K8)
  // run "stay:<seat>:<Card>" that creature does not attack in the next "combat" (K8: left home to be enlisted)
  if (kind === 'sick') return x => { const o = x.bfRef(a + ':' + b).o; if (o) { o.sick = true; o.k8Stay = true; } };
  if (kind === 'exiled') return x => { const own = x.G(a).you.exile.filter(o => !o.stolen), n = own.length; return { ok: n === +b, det: n + ' ' + own.map(o => o.def.name).join(', ') }; };   // (K8b: the seat's own cards; a stand-in for another player's card exiled by this seat (Game#borrow) is not one)
  if (kind === 'stay') return x => { const o = x.bfRef(a + ':' + b).o; if (o) o.k8Stay = true; };
  if (kind === 'bfcount') return x => { const n = x.G(a).bf.length; return { ok: n === +b, det: n }; };
  if (kind === 'ctl') return x => { const ok = x.G(a).bf.some(o => o.def.name === b); return { ok, det: ok ? 'there' : 'not there' }; };
  if (kind === 'hand') return x => { const n = x.G(a).you.hand.length; return { ok: n === +b, det: n }; };
  // "castmode:<seat>:<Card>:<mode>:yes|no" Game#castable(card, mode) (the AI's path; the card in hand, mana in the pool);
  // "offers:<seat>:<Card>:<mode>:yes|no" the person's seat is offered that cast (engine2/live/legal.js castCandidates)
  if (kind === 'castmode' || kind === 'offers') return x => { const g = x.G(a), f = x.find(a + ':' + b); if (!f) return { ok: false, det: 'no card' };
    if (f.z !== 'hand') x.put(a + ':' + b, 'hand'); for (let i = 0; i < 12; i++) g.you.pool.push('WUBRG'); const was = x.t.active; x.t.active = g; let ok;
    if (kind === 'castmode') ok = !!g.castable(f.o, c); else { const cc = require('../engine2/live/legal').castCandidates(g); ok = cc.some(m => (m.obj || m.o || m.card) === f.o && (m.mode === c || c === '*')); if (!ok) return { ok: d !== 'yes', det: cc.filter(m => (m.obj || m.o || m.card) === f.o).map(m => m.mode) }; }
    g.you.pool.length = 0; x.t.active = was; return { ok: d === 'yes' ? ok : !ok, det: ok }; };
  // run "dealt:<seat>": an Assassin or commander of the seat dealt combat damage to a player this turn (Game#freerunKey, as
  // Game#combatPhase sets it)
  if (kind === 'dealt') return x => { const g = x.G(a); g.freerunKey = g.turnKey; };
  // "handok:<seat>:<Card>:yes|no[:<phase>|opp]" Game#handActivatable for its first hand ability; run "handact:<seat>:<Card>"
  // activates it (st.pick: the card a search finds, by name)
  if (kind === 'handok') return x => { const g = x.G(a), f = x.find(a + ':' + b), o = f && f.o; const was = x.t.active, ph = g.phase;
    x.t.active = d === 'opp' ? x.t.games.find(h => h !== g) : g; if (d && d !== 'opp') g.phase = d; for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG');
    const info = o && o.def.handAbilities[0] && g.handActivatable(o, o.def.handAbilities[0]); x.t.active = was; g.phase = ph; g.you.pool.length = 0;
    return { ok: c === 'yes' ? !!info : !info, det: !!info }; };
  if (kind === 'handact') return (x, st) => { const g = x.G(a), o = x.find(a + ':' + b).o, rec = o.def.handAbilities[0]; const was = x.t.active; x.t.active = g;
    x.aimPilot(g, st); if (st.pick && !g.isHuman) { const P = g.pilot, pk = st.pick; P.chooseSearch = (gg, cands, n) => cands.filter(c => c.def.name === pk).concat(cands).slice(0, n || 1); P.chooseCards = (gg, c, n) => c.filter(z => z.def.name === pk).concat(c).filter((z, i, arr) => arr.indexOf(z) === i).slice(0, n || 1); }
    if (st.pool) g.you.pool.push(...st.pool); else for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG'); const info = g.handActivatable(o, rec); if (!info) throw new Error('not activatable');   // (K8b: st.pool, an exact pool)
    g.activateFromHand(o, rec, info); g.you.pool.length = 0; x.settle(); x.t.active = was; };
  // run "may:<seat>:yes|no": the seat's AI answers every "you may" (pilot.chooseMay) that way
  if (kind === 'may') return x => { x.G(a).pilot.chooseMay = () => b === 'yes'; };
  // "m11:<seat>:<n>" the -1/-1 counters on the seat's permanents, in all (plus those on its creatures that died this row: Game#log)
  if (kind === 'm11') return x => { const g = x.G(a); const n = g.bf.reduce((s, o) => s + ((o.counters || {})['-1/-1'] || 0), 0); return { ok: n === +b, det: n }; };
  // run "ability:<seat>:<Card>:<k>": its k-th activated ability's effects go on the stack as that ability (its cost is
  // another part's: not paid here) and resolve; the step's aim / aims choose its targets
  if (kind === 'ability') return (x, st) => { const g = x.G(a), o = x.bfRef(a + ':' + b).o, rec = o.def.activated[+c || 0]; const was = x.t.active; x.t.active = g;
    x.aimPilot(g, st); g._ability(o, o.def.name, rec.a.effects, { src: o, activated: true, abilityText: rec.a.text || '', rec }); g.flush(); x.settle(); x.t.active = was; };
  // K8: run "gain:<seat>:<n>" the seat gains n life (Game#gainLife); run "emit:<seat>:<event>[:<phase>]" the seat is the
  // active player (in that phase) and the event happens (upkeep, begin_combat, end_step, precombat_main); "aw:<Card>:<word>:read|unread"
  // read/ability_word.js's reading of the card's lines under the word; run "life:<seat>:<n>" via step life
  // "parts:<Card>:<part>:has|not" the card lock gives the card that part (":" in the part written "&": words&reanimate)
  if (kind === 'parts') return () => { const L = require('./playtest-card-lock'); const p = L.partsOf(defOf(a)); const pn = b.replace(/&/g, ':'); return { ok: c === 'not' ? !p.has(pn) : p.has(pn), det: [...p].join(', ') }; };
  // "units:<seat>:<Card>:<units>" the mana the permanent's mana ability offers (Game#sourcesFor, as sim-part-add_mana-test.js), sorted WUBRGC
  if (kind === 'units') return x => { const { g, o } = x.bfRef(a + ':' + b); g.dirty && g.dirty(); const sv = o && g.sourcesFor(null).find(z => z.obj === o); const got = sv ? sv.units.map(u => [...u].sort((p, q) => 'WUBRGC'.indexOf(p) - 'WUBRGC'.indexOf(q)).join('')).sort().join(',') : '-'; return { ok: got === c, det: got }; };
  // "pool:<seat>:<unit>:<n>" how many of that mana unit are in the seat's pool
  if (kind === 'pool') return x => { const n = x.G(a).you.pool.filter(u => u === b).length; return { ok: n === +c, det: x.G(a).you.pool.join('') }; };
  // run "watchpool:<seat>": record every unit added to the seat's pool from now on (the runner empties the pool after a cast;
  // a trigger's mana is gone by the next step); "seen:<seat>:<unit>:<n>" how many of that unit were added since
  if (kind === 'watchpool') return x => { const g = x.G(a); g._seen = []; const wrap = arr => { if (!arr || arr._w) return arr; const push = arr.push; arr.push = function (...u) { g._seen.push(...u); return push.apply(this, u); }; Object.defineProperty(arr, '_w', { value: 1 }); return arr; }; let cur = wrap(g.you.pool); Object.defineProperty(g.you, 'pool', { get: () => cur, set: v => { cur = wrap(v); }, configurable: true, enumerable: true }); };
  if (kind === 'seen') return x => { const n = (x.G(a)._seen || []).filter(u => u === b).length; return { ok: n === +c, det: (x.G(a)._seen || []).join('') }; };
  // "tapped:<seat>:<Card>:yes|no"; "attached:<seat>:<Equipment>:<name of what it is attached to>"
  if (kind === 'tapped') return x => { const { o } = x.bfRef(a + ':' + b); const t = !!(o && o.tapped); return { ok: c === 'yes' ? t : !t, det: o ? t : 'gone' }; };
  if (kind === 'attached') return x => { const { o } = x.bfRef(a + ':' + b); const h = o && o.attachedTo; return { ok: !!h && (h.def.name === c || (h.def.subtypes || []).includes(c)), det: h ? h.def.name : 'nothing' }; };
  // "canact:<seat>:<Card>:yes|no[:<k>[:asis]]" (asis, K8b: the active player is left as it is) Game#activatable for its k-th activated ability (8 mana in the pool)
  // "iscre:<seat>:<Card>:yes|no" it is a creature now (Game#isCreature; reconfigure 702.151b)
  if (kind === 'iscre') return x => { const { g, o } = x.bfRef(a + ':' + b); if (!o) return { ok: false, det: 'gone' }; const h = !!g.isCreature(o); return { ok: c === 'yes' ? h : !h, det: h }; };
  // "canactp:<seat>:<Card>:yes|no:<k>:<n>" (K8b) Game#activatable for its k-th activated ability with exactly n mana in the pool
  if (kind === 'canactp') return x => { const { g, o } = x.bfRef(a + ':' + b); if (!o) return { ok: false, det: 'gone' }; const was = x.t.active; x.t.active = g; g.you.pool.length = 0; for (let i = 0; i < +e; i++) g.you.pool.push('WUBRG'); const info = g.activatable(o, o.def.activated[+d || 0]); g.you.pool.length = 0; x.t.active = was; return { ok: c === 'yes' ? !!info : !info, det: !!info }; };
  if (kind === 'canact') return x => { const { g, o } = x.bfRef(a + ':' + b); if (!o) return { ok: false, det: 'gone' }; const was = x.t.active; if (e !== 'asis') x.t.active = g; for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG'); const info = g.activatable(o, o.def.activated[+d || 0]); g.you.pool.length = 0; x.t.active = was; return { ok: c === 'yes' ? !!info : !info, det: !!info }; };
  // run "phase:<seat>:<phase>" the seat's phase (main1, combat, end …) and it is the active player (b 'opp': another seat is active)
  if (kind === 'phase') return x => { const g = x.G(a); g.phase = b; if (c === 'opp') x.t.active = x.t.games.find(h => h !== g); };
  // "dungeon:<seat>:yes|no" the player is in a dungeon room (venture)
  if (kind === 'dungeon') return x => { const g = x.G(a); const d = !!(g.dungeon || (g.you && g.you.dungeon)); return { ok: b === 'yes' ? d : !d, det: d }; };
  // run "setlife:<seat>:<n>" the seat's life total is n (and its statics are looked at again, as any life change does)
  if (kind === 'setlife') return x => { const g = x.G(a); g.you.life = +b; for (const h of x.t.games) h.dirty && h.dirty(); };
  if (kind === 'gain') return x => { x.G(a).gainLife(+b); x.settle(); };
  // run "esc:<seat>:<n>:<i,j,..>" (K8b): the seat's pilot pays escalate n times and picks those modes (0-based)
  if (kind === 'esc') return x => { const P = x.G(a).pilot, w0 = P.wantsOptional, picks = String(c).split(',').map(Number); P.wantsOptional = function (gg, obj, k, spec, max) { return k === 'escalate' ? Math.min(max, +b) : (w0 ? w0.apply(this, arguments) : 0); }; P.chooseModes = () => picks.slice(); };
  // run "tp:<seat>:<seat2>": the seat's AI targets that opponent ("target opponent", Game#targetOpp)
  if (kind === 'tp') return x => { const g = x.G(a), h = x.G(b); g.targetOpp = () => g.opps.find(p => p.game === h); };
  // run "cas:<seat>:<Card>|none": the seat's AI sacrifices that creature for casualty (pilot.chooseCasualty), or none
  if (kind === 'cas') return x => { const g = x.G(a); g.pilot.chooseCasualty = (gg, obj, cands) => (b === 'none' ? null : cands.find(o => o.def.name === b) || null); };
  // run "tpp:<seat>:<seat2>": the seat's AI picks that player for "target player" (pilot.chooseTargetPlayer)
  if (kind === 'tpp') return x => { const g = x.G(a), h = x.G(b); g.pilot.chooseTargetPlayer = () => (h === g ? { self: true } : { opp: g.opps.find(p => p.game === h) }); };
  // "lib:<seat>:<n>" cards in the seat's library
  if (kind === 'libn') return x => { const n = x.G(a).you.library.length; return { ok: n === +b, det: n }; };
  // "obx:<seat>:<n>": the seat's token planeswalker has loyalty n and is not legendary (casualty X, Ob Nixilis)
  if (kind === 'obx') return x => { const g = x.G(a), o = g.bf.find(y => y.isToken && y.def.isPlaneswalker); const l = o && (o.counters || {}).loyalty; const leg = !!o && o.def.supertypes.has('legendary'); return { ok: !!o && l === +b && !leg, det: { l, leg, sup: o && [...(o.def.supertypes || [])] } }; };
  // run "spree:<seat>:<i,j>": the seat's AI pays for those spree modes (0-based; pilot.chooseSpree), their "+ {cost}" from Game#spreeCosts
  if (kind === 'spree') return x => { const g = x.G(a), picks = String(b).split(',').map(Number); g.pilot.chooseSpree = (gg, obj, e) => { const cs = gg.spreeCosts(obj.def, e), cost = { generic: 0, pips: [] }; for (const i of picks) { cost.generic += cs[i].generic; cost.pips.push(...cs[i].pips); } return { picks: picks.slice(), cost }; }; };
  // "castmode1:<seat>:<Card>:<pool letters>:yes|no": Game#castable from hand with exactly that pool
  if (kind === 'castmode1') return x => { const g = x.G(a), f = x.find(a + ':' + b); if (!f) return { ok: false, det: 'no card' }; if (f.z !== 'hand') x.put(a + ':' + b, 'hand'); g.you.pool.length = 0; g.you.pool.push(...String(c).split(',')); const was = x.t.active; x.t.active = g; const ok = !!g.castable(f.o, 'hand'); g.you.pool.length = 0; x.t.active = was; return { ok: d === 'yes' ? ok : !ok, det: ok }; };
  // run "harm:<seat>:<Card>|none": the creature the seat's AI taps for harmonize (pilot.chooseHarmonize)
  if (kind === 'harm') return x => { const g = x.G(a); g.pilot.chooseHarmonize = (gg, obj, cands) => (b === 'none' ? null : cands.find(o => o.def.name === b) || null); };
  // run "castfrom:<seat>:<Card>:<zone>:<mode>:<pool letters>[:x]": the card put in that zone and cast from it in that mode with exactly that pool
  if (kind === 'castfrom') return x => { const g = x.G(a), f = x.find(a + ':' + b); if (f.z !== c) x.put(a + ':' + b, c); const o = x.find(a + ':' + b).o; g.you.pool.length = 0; g.you.pool.push(...String(e).split(',')); const was = x.t.active; x.t.active = g; const info = g.castable(o, d); if (info) { if (rest[0] != null) info.x = +rest[0]; g.cast(o, info); } g.you.pool.length = 0; x.settle(); x.t.active = was; CAST_OK.v = !!info; };
  if (kind === 'castok') return () => ({ ok: CAST_OK.v === (a === 'yes'), det: CAST_OK.v });
  // run "aimat:<seat>:[<seat2>:]<Card>": the seat's AI aims its next spell at that permanent (the runner's aimPilot)
  if (kind === 'aimat') return x => { const ref = /^(me|op|op2)$/.test(b) && c ? b + ':' + c : a + ':' + b; x.aimPilot(x.G(a), { aim: ref }); };
  // run "kill:<seat>:<Card>": the permanent is destroyed (it dies)
  if (kind === 'kill') return x => { const { g, o } = x.bfRef(a + ':' + b); if (o) g.destroy(o); x.settle(); };
  // run "consp:<seat>:<A>,<B>|none": the two creatures the seat's AI taps for conspire (pilot.chooseConspire)
  if (kind === 'consp') return x => { const g = x.G(a), ns = String(b).split(','); g.pilot.chooseConspire = (gg, obj, cands) => { if (b === 'none') return null; const out = []; for (const n of ns) { const o = cands.find(c => c.def.name === n && !out.includes(c)); if (o) out.push(o); } return out; }; };
  // "dmgsum:<seat>:<Card>:<n>": the seat's life lost from 40 plus the damage on (or the death of) that creature, n in all
  if (kind === 'dmgsum') return x => { const g = x.G(a), o = x.bfRef(a + ':' + b).o; const dmg = o ? (o.damage || 0) : (x.find(a + ':' + b) || {}).z === 'graveyard' ? 99 : 0; const n = (40 - g.you.life) + Math.min(dmg, 99); return { ok: dmg === 99 ? n >= +c : n === +c, det: { life: g.you.life, dmg } }; };
  // "offersany:<seat>:<Card>:yes|no": the seat has any cast of that card (Game#castable, any mode, with mana) wherever it is
  if (kind === 'offersany') return x => { const g = x.G(a); const os = g.you.exile.concat(g.you.hand).filter(o => o.def.name === b); for (let i = 0; i < 6; i++) g.you.pool.push('WUBRG'); const was = x.t.active; x.t.active = g; const ok = os.some(o => ['exile', 'hand', 'free'].some(m => { try { return !!g.castable(o, m); } catch (e) { return false; } })); g.you.pool.length = 0; x.t.active = was; return { ok: c === 'yes' ? ok : !ok, det: ok }; };
  // "offersx:<seat>:<Card>:<mode>:yes|no": the person's seat is offered that cast of the card where it is (not moved to hand)
  if (kind === 'offersx') return x => { const g = x.G(a), f = x.find(a + ':' + b); if (!f) return { ok: false, det: 'no card' }; const was = x.t.active; x.t.active = g; const cc = require('../engine2/live/legal').castCandidates(g); x.t.active = was; const ms = cc.filter(m => (m.obj || m.o || m.card) === f.o).map(m => m.mode); const ok = ms.includes(c); return { ok: d === 'yes' ? ok : !ok, det: { zone: f.z, ms } }; };
  if (kind === 'active') return x => { x.t.active = x.G(a); };   // run "active:<seat>": that seat's turn (K8b: this turn's life loss is keyed by the active player)
  if (kind === 'lose') return x => { x.G(a).loseLife(+b); x.settle(); };
  if (kind === 'emit') return (x, st) => { const g = x.G(a), was = x.t.active; x.t.active = g; if (st && (st.aim || st.aims || st.decline)) x.aimPilot(g, st); if (c) g.phase = c; g.emit(b); g.flush(); x.settle(); x.t.active = was; };
  if (kind === 'aw') return () => { const AW = require('../engine2/sim/read/ability_word'); let df = defOf(a); const u = AW.unreadLines(df, b); return { ok: c === 'unread' ? !!u : !u, det: u }; };
  // "kws:<seat>:<Card>:<keyword>:yes|no" the permanent has the keyword now (Game#hasKw)
  if (kind === 'kws') return x => { const { g, o } = x.bfRef(a + ':' + b); const h = !!o && !!(o.home || g).hasKw(o, c); return { ok: d === 'yes' ? h : !h, det: h }; };
  return undefined;
} });
process.exit(runTable(table, extra) ? 1 : 0);
