#!/usr/bin/env node
'use strict';
// Part tables of the K6 keyword batch (keyword:miracle, assist, retrace, replicate, boast, umbra armor, dredge, bloodrush,
// battle cry, eternalize, fuse). Runner scripts/sim-part-p26-run.js; card rows scripts/fixtures/parts/keyword-k6-cards.json
// (tools/k6/mkfx.js). Checks ("expect") and steps ("run") of these tables:
//   "kw:<Card>:<keyword>:read|unread"      read/keyword.js's reading of that keyword on the card (def.rdKw)
//   "part:<Card>:<keyword>:has|not"        the card lock gives the card words:keyword:<keyword> (playtest-card-lock.js partsOf)
//   "zone:<seat>:<Card>:<zone>"            where the card is (its owner's zones)
//   "tokens:<seat>:<Name>:<n>"             that many tokens named <Name> on the seat's battlefield
//   "life:<seat>:<n>" / "hand:<seat>:<n>" / "gy:<seat>:<n>" / "lib:<seat>:<n>" / "ex:<seat>:<n>"   life total, cards in hand / graveyard / library / exile
//   "haskw:<seat>:<Card>:<keyword>:yes|no"  it has the keyword now (Game#chars)
//   "pt:<seat>:<Card>:<power>:<toughness>"  its power and toughness now (Game#chars); "#2" after the name: the second one
//   "tokpt:<seat>:<Name>:<power>:<toughness>:<colour letters>:<mv>"   the first token named <Name>: P/T, colours, mana value
//   "offer:<seat>:<Card>:<word>:yes|no"    the person's legal actions (live/legal.js legalActions) hold one for the card whose
//                                         label or mode says <word> (pool: twelve WUBRG)
//   "nogap:<Card>"                         no gap recorded for the card in any seat
//   run "draw:<seat>:<n>[:first]"           the seat draws n cards (first: none drawn yet this turn), then the stack resolves
//   run "dredge:<seat>:yes|no"              the AI seat's answer to "dredge instead of drawing?" (pilot.wantsDredge)
//   run "gykw:<seat>:<Card>:<kind>"         the seat activates the card's graveyard keyword <kind> (Game#graveyardKeywordOptions)
//   run "nogykw:<seat>:<Card>:<kind>"       as gykw, but asserts the option is NOT there (throws if it is)
//   run "gycast:<seat>:<Card>:<mode>"       the card goes to the graveyard and is cast from there that way (twelve WUBRG)
//   run "nogycast:<seat>:<Card>:<mode>"     asserts Game#castable refuses that cast (throws if it is castable)
//   run "optional:<seat>:<kind>:<n>"        the AI seat pays an optional cost <kind> n times (pilot.wantsOptional)
//   run "combat:<seat>[:<blocker seat>:<Blocker>]"  the seat attacks with every untapped non-sick creature at its first opponent
//   run "attacked:<seat>:<Card>"            the creature attacked this turn (boast's condition)
//   run "boast:<seat>:<Card>[:yes|no]"      activate its boast ability (activated[k], k from step.k); no: asserts it is refused
//   run "handact:<seat>:<Card>"             activate its first hand ability (bloodrush) with twelve WUBRG
//   run "nohandact:<seat>:<Card>"           asserts Game#handActivatable refuses it (no legal target)
//   run "flip:<seat>:<Card>"                the permanent transforms (T67)
//   run "destroy:<seat>:<Card>"             destroy it (Game#destroy)
//   run "lethal:<seat>:<Card>:<n>"          it is dealt n damage by nothing in particular, then state-based actions
//   run "speed:<seat>:<n>" / check "speedis:<seat>:<n>"   set / check the seat's speed
//   check "canact:<seat>:<Card>:<k>|g<k>:yes|no"   its k-th activated (g: graveyard) ability may be activated now
//   check "manasrc:<seat>:<Card>:yes|no"   Game#sources lists it
//   run "loselife:<seat>:<opp seat>:<n>[:notmine]"   the seat makes that opponent lose n (notmine: on the opponent's turn)
//   run "discard:<seat>:<Card>"   the card goes to hand and is discarded (Game#discard)
//   run "combat:…" with step.sneak "<Card>><Attacker>" / step.nosneak "<Card>": the ninjutsu window uses that sneak option; check "sneakseen:yes|no"
//   check "merged:<seat>:<Top>:<Card>"   the permanent named <Top> is a merged one holding <Card>, which is not a permanent of its own
//   check "fired:<seat>:<Card>|*:<event>[:<n>]"   the log says "<Card> triggers (<event>)" (n times; *: any card)
//   run "attachto:<seat>:<Aura>:<seat2>:<Creature>"  the Aura (on the battlefield) is attached to that creature
const { runTable } = require('./sim-part-p26-run');
const P = require('path'), fs = require('fs');
const tablePath = (() => { const a = process.argv[2] || 'fixtures/parts/keyword_miracle.json'; const tries = [P.resolve(a), P.resolve(__dirname, '..', a), P.resolve(__dirname, a), P.resolve(__dirname, a.replace(/^(\.\/)?scripts\//, ''))]; return tries.find(f => fs.existsSync(f)) || tries[0]; })();
const table = require(tablePath);
const sim = require('../engine2/sim');
const fx = require(require('path').resolve(__dirname, table.cards || 'fixtures/parts/keyword-k6-cards.json')).cards.concat(require('./fixtures/parts/keyword-k6-cards.json').cards);
const defOf = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return sim.loadDeck({ name: 'T', commander: c.name, cards: [Object.assign({}, c, { qty: 1 })] }).unique.find(d => d.name === c.name); };
const pool = (g, n) => { for (let i = 0; i < (n || 12); i++) g.you.pool.push('WUBRG'); };
const nm = s => { const m = /#(\d+)$/.exec(s); return m ? { n: s.slice(0, m.index), k: +m[1] - 1 } : { n: s, k: 0 }; };
const extra = new Proxy({}, { get: (_, key) => {
  const [kind, a, b, c, d, e, f] = String(key).split(':');
  if (kind === 'kw') return () => { const df = defOf(a); require('../engine2/sim/read/keyword').parse(df); const r = df.rdKw && df.rdKw[b]; const un = !r || !!r.unread; return { ok: c === 'unread' ? un : !un, det: JSON.stringify(r && Object.assign({}, r, { recs: undefined })) }; };
  if (kind === 'part') return () => { const L = require('./playtest-card-lock'); const p = L.partsOf(defOf(a)); return { ok: c === 'not' ? !p.has('words:keyword:' + b) : p.has('words:keyword:' + b) && p.has('keyword:' + b), det: [...p].join(', ') }; };
  if (kind === 'zone') return x => { const fd = x.find(a + ':' + b); return { ok: !!fd && fd.z === c, det: fd ? fd.z : 'nowhere' }; };
  if (kind === 'tokens') return x => { const n = x.G(a).bf.filter(o => o.isToken && o.def.name === b).length; return { ok: n === +c, det: n }; };
  if (kind === 'life') return x => { const n = x.G(a).you.life; return { ok: n === +b, det: n }; };
  if (kind === 'haskw') return x => { const { g, o } = x.bfRef(a + ':' + b); const h = !!o && g.chars(o).keywords.has(c); return { ok: d === 'yes' ? h : !h, det: o ? [...g.chars(o).keywords] : 'gone' }; };
  if (kind === 'hand' || kind === 'gy' || kind === 'lib' || kind === 'ex') return x => { const z = { hand: 'hand', gy: 'graveyard', lib: 'library', ex: 'exile' }[kind]; const n = x.G(a).you[z].length; return { ok: n === +b, det: n + ' (' + x.G(a).you[z].map(o => o.def.name).join(', ').slice(0, 200) + ')' }; };
  if (kind === 'pt') return x => { const { g, o } = x.bfRef(a + ':' + b); if (!o) return { ok: false, det: 'not on the battlefield' }; const ch = g.chars(o); return { ok: ch.power === +c && ch.toughness === +d, det: ch.power + '/' + ch.toughness }; };
  if (kind === 'tokpt') return x => { const g = x.G(a), o = g.bf.find(t => t.isToken && t.def.name === b); if (!o) return { ok: false, det: 'no token' }; const ch = g.chars(o); const cols = (o.def.colors || []).join(''); const ok = ch.power === +c && ch.toughness === +d && cols === e && (o.def.mv || 0) === +f && g.chars(o).subtypes ? true : ch.power === +c && ch.toughness === +d && cols === e && (o.def.mv || 0) === +f; return { ok, det: { pt: ch.power + '/' + ch.toughness, cols, mv: o.def.mv, subs: o.def.subLc } }; };
  if (kind === 'offer') return x => { const g = x.G(a); pool(g); let acts; try { acts = require('../engine2/live/legal').legalActions(g); } finally { g.you.pool.length = 0; } const hit = acts.filter(t => t.card && (t.card.name === b || String(t.card.name).split(' // ')[0] === b) && new RegExp(c, 'i').test(JSON.stringify(Object.assign({}, t, { _: undefined, card: undefined })))); return { ok: d === 'no' ? !hit.length : hit.length > 0, det: acts.filter(t => t.card && String(t.card.name).startsWith(b.split(' ')[0])).map(t => t.label || t.mode) }; };
  if (kind === 'nogap') return x => { const got = x.t.games.flatMap(h => [...(h.skips || new Map())].filter(([n]) => n === a || n === a.split(' // ')[0]).flatMap(([, v]) => [...v])); return { ok: !got.length, det: got }; };
  if (kind === 'draw') return x => { const g = x.G(a), was = x.t.active; x.t.active = g; if (c === 'first') g.you.drawnThisTurn = 0; g.draw(+b); x.settle(); x.t.active = was; };
  if (kind === 'dredge') return x => { x.G(a).pilot.wantsDredge = () => b === 'yes'; };
  if (kind === 'gykw' || kind === 'nogykw') return x => {
    const g = x.G(a), was = x.t.active; x.t.active = g; pool(g);
    const opt = g.graveyardKeywordOptions().find(o => o.obj.def.name === b && o.kind === c);
    if (kind === 'nogykw') { g.you.pool.length = 0; x.t.active = was; if (opt) throw new Error(c + ' was offered'); return; }
    if (!opt) { g.you.pool.length = 0; x.t.active = was; throw new Error('no ' + c + ' option for ' + b); }
    g.useGraveyardKeyword(opt); g.you.pool.length = 0; x.settle(); x.t.active = was;
  };
  if (kind === 'gycast' || kind === 'nogycast') return (x, st) => {
    const g = x.G(a), was = x.t.active; x.t.active = g; x.aimPilot(g, st || {});
    const o = ['library', 'hand', 'graveyard', 'exile'].map(z => g.you[z].find(q => q.def.name === b || q.def.name.split(' // ')[0] === b)).find(Boolean);
    if (!o) throw new Error('not in deck: ' + b);
    if (o.zone !== 'graveyard') g.move(o, 'graveyard');
    pool(g); const info = g.castable(o, c);
    if (kind === 'nogycast') { g.you.pool.length = 0; x.t.active = was; if (info) throw new Error(b + ' is castable that way'); return; }
    if (!info) { g.you.pool.length = 0; x.t.active = was; throw new Error(b + ' cannot be cast that way'); }
    g.cast(o, info); g.you.pool.length = 0; x.settle(); x.t.active = was;
  };
  if (kind === 'optional') return x => { x.G(a).pilot.wantsOptional = (gg, o, k, spec, max) => (k === b ? Math.min(+c, max) : 0); };
  if (kind === 'combat') return (x, st) => {
    const g = x.G(a), was = x.t.active; x.t.active = g;
    // K6b: step.sneak "<Card>><Returning>" the seat's ninjutsu window uses that sneak / ninjutsu option (none there: the row fails);
    // step.nosneak "<Card>": asserts no option for it in that window
    if (st && (st.sneak || st.nosneak)) g.pilot.ninjutsu = gg => { const [cn, rn] = String(st.sneak || st.nosneak).split('>'); pool(gg, st.pool);
      const opt = gg.ninjutsuOptions().find(o => o.obj.def.name === cn); x.t.sneakSeen = !!opt;
      if (st.nosneak) { gg.you.pool.length = 0; return; }
      const back = gg.combat.attackers.find(o => o.def.name === rn);
      if (opt && back) { x.aimPilot(gg, st); gg.ninjutsu(opt.obj, back, opt); } gg.you.pool.length = 0; };
    g.pilot.chooseAttackers = gg => { const out = gg.bf.filter(o => gg.isCreature(o) && !o.sick && !o.tapped); gg.attackPlan = new Map(out.map(o => [o, gg.opps[0]])); return out; };
    for (const h of x.t.games) if (h !== g) h.pilot.chooseBlocks = (dg, atts) => { const m = new Map(); if (b && dg === x.G(b)) { const { o } = x.bfRef(b + ':' + c); if (o) m.set(atts[0], [o]); } return m; };
    if (g.isHuman && !(st && (st.sneak || st.nosneak))) g.pilot.ninjutsu = () => {};   // (the person's ninjutsu window: driver ninjutsuStep, not in this stub)
    g.combatPhase(); x.settle(); x.t.active = was;
  };
  if (kind === 'attacked') return x => { const { g, o } = x.bfRef(a + ':' + b); o.attackedKey = g.turnKey; };
  if (kind === 'boast') return (x, st) => {
    const { g, o } = x.bfRef(a + ':' + b); if (!o) throw new Error(b + ' is not on the battlefield');
    const was = x.t.active; x.t.active = g; x.aimPilot(g, st || {}); pool(g, st && st.pool);
    const rec = o.def.activated[(st && st.k) || 0], info = g.activatable(o, rec);
    if (c === 'no') { g.you.pool.length = 0; x.t.active = was; if (info) throw new Error('boast was allowed'); return; }
    if (!info) { g.you.pool.length = 0; x.t.active = was; throw new Error('boast refused: ' + (g.activationWhy ? g.activationWhy(o, rec) : '')); }
    g.activate(o, rec, info); g.you.pool.length = 0; x.settle(); x.t.active = was;
  };
  if (kind === 'handact') return (x, st) => {
    const g = x.G(a), was = x.t.active; x.t.active = g; x.aimPilot(g, st || {});
    const o = ['library', 'hand', 'graveyard'].map(z => g.you[z].find(q => q.def.name === b)).find(Boolean); if (!o) throw new Error('not in deck: ' + b);
    if (o.zone !== 'hand') g.move(o, 'hand');
    pool(g); const rec = o.def.handAbilities[0], info = rec && g.handActivatable(o, rec);
    if (!info) { g.you.pool.length = 0; x.t.active = was; throw new Error('hand ability refused'); }
    g.activateFromHand(o, rec, info); g.you.pool.length = 0; x.settle(); x.t.active = was;
  };
  if (kind === 'nohandact') return x => {
    const g = x.G(a), was = x.t.active; x.t.active = g;
    const o = ['library', 'hand', 'graveyard'].map(z => g.you[z].find(q => q.def.name === b)).find(Boolean); if (!o) throw new Error('not in deck: ' + b);
    if (o.zone !== 'hand') g.move(o, 'hand');
    pool(g); const rec = o.def.handAbilities[0], info = rec && g.handActivatable(o, rec); g.you.pool.length = 0; x.t.active = was;
    if (info) throw new Error('the hand ability was allowed');
  };
  // T67: run "flip:<seat>:<Card>"  the transforming permanent turns to its back face (Game#transform)
  if (kind === 'flip') return x => { const { g, o } = x.bfRef(a + ':' + b); if (!o) throw new Error(b + ' is not on the battlefield'); (o.home || g).transform(o); x.settle(); };
  if (kind === 'destroy') return x => { const { g, o } = x.bfRef(a + ':' + b); if (!o) throw new Error(b + ' is not on the battlefield'); (o.home || g).destroy(o); x.settle(); };
  if (kind === 'lethal') return x => { const { g, o } = x.bfRef(a + ':' + b); if (!o) throw new Error(b + ' is not on the battlefield'); o.damage = (o.damage || 0) + +c; (o.home || g).dirty(); for (const h of x.t.games) h.sba(); x.settle(); };
  if (kind === 'attachto') return x => { const { o: au } = x.bfRef(a + ':' + b), { o: cr } = x.bfRef(c + ':' + d); if (!au || !cr) throw new Error('attach: not found'); au.attachedTo = cr; for (const h of x.t.games) h.dirty(); };
  // K6b: run "speed:<seat>:<n>" set the player's speed (0: none); "speedis:<seat>:<n>"; "canact:<seat>:<Card>:<k>:yes|no" may its
  // k-th activated ability (or 'g<k>': graveyard ability, from the graveyard) be activated now (twelve WUBRG);
  // "manasrc:<seat>:<Card>:yes|no" does Game#sources list it as a mana source now
  if (kind === 'speed') return x => { const g = x.G(a); g.speed = +b || 0; g.dirty(); };
  if (kind === 'sneakseen') return x => ({ ok: (b === 'no') !== !!x.t.sneakSeen, det: x.t.sneakSeen });
  if (kind === 'discard') return x => { const g = x.G(a), o = ['library', 'hand', 'graveyard'].map(z => g.you[z].find(q => q.def.name === b)).find(Boolean); if (!o) throw new Error('not in deck: ' + b); if (o.zone !== 'hand') g.move(o, 'hand'); g.discard(o); x.settle(); };
  if (kind === 'merged') return x => { const { o } = x.bfRef(a + ':' + b); const ms = o && o.merged ? o.merged.map(m => m.def.name) : []; const under = o && o.def.mutatedFrom ? o.def.mutatedFrom.map(d => d.name) : []; return { ok: !!o && (ms.includes(c) || under.includes(c)) && x.G(a).bf.filter(q => q.def.name === c && q !== o).length === 0, det: { ms, under } }; };
  if (kind === 'fired') return x => { const g = x.G(a), n = (g.log || []).filter(l => (b === '*' ? new RegExp(' triggers \\(' + c + '\\)') : { test: t => t.includes(b + ' triggers (' + c + ')') }).test(String(l.text || l))).length; return { ok: d != null && d !== '' ? n === +d : n > 0, det: n }; };
  if (kind === 'speedis') return x => { const n = x.G(a).speed || 0; return { ok: n === +b, det: n }; };
  if (kind === 'canact') return x => {
    const g = x.G(a); pool(g); let ok;
    try { if (/^g/.test(c)) { const o = g.you.graveyard.find(q => q.def.name === b); ok = !!o && !!g.graveyardActivatable(o, o.def.gyAbilities[+c.slice(1)]); }
      else { const { o } = x.bfRef(a + ':' + b); ok = !!o && !!g.activatable(o, o.def.activated[+c]); } } finally { g.you.pool.length = 0; }
    return { ok: d === 'no' ? !ok : ok, det: ok };
  };
  if (kind === 'manasrc') return x => { const g = x.G(a), { o } = x.bfRef(a + ':' + b); const has = !!o && g.sources().some(s => s.obj === o); return { ok: c === 'no' ? !has : has, det: has }; };
  if (kind === 'loselife') return x => { const g = x.G(a), was = x.t.active; const opp = g.opps.find(p => p.game === x.G(b)); x.t.active = d ? opp.game : g; g.damageOpp(opp, +c, {}); x.t.active = was; };
  return undefined;
} });
process.exit(runTable(table, extra) ? 1 : 0);
