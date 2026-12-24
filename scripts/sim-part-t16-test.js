#!/usr/bin/env node
'use strict';
// T16 tables (new engine mechanisms for top-5000 condition wordings: delayed "this turn" triggers, ...; the step language of sim-part-poola-test.js, which this copies). Card rows scripts/fixtures/parts/t5-cards.json (+ the table's own cards file).
// card rows scripts/fixtures/parts/keyword-poola-cards.json. Extra checks (expect) and steps (run):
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
//   "canblock:<seat>:<Blocker>:<seat>:<Attacker>:yes|no"  run "fight:<seat>:<Attacker>:<seat>:<Blocker>|none" (one combat)
//   run "handact:<seat>:<Card>" / "gyact:<seat>:<Card>" (its first hand / graveyard ability), expect "handok" / "gyok" / "hand:<seat>:<Card>:yes|no"
//   run "pad:<seat>:<n>"                n Ornithopter tokens onto the seat's battlefield (permanents to count)
const { runTable } = require('./sim-part-p26-run');
const tablePath = (() => { const P = require('path'), fs = require('fs'), a = process.argv[2]; const tries = [P.resolve(a), P.resolve(__dirname, '..', a), P.resolve(__dirname, a), P.resolve(__dirname, a.replace(/^(\.\/)?scripts\//, ''))]; return tries.find(f => fs.existsSync(f)) || tries[0]; })();
const table = require(tablePath);
const sim = require('../engine2/sim');
const fx = require('./fixtures/parts/t16-cards.json').cards.concat(require('./fixtures/parts/t5-cards.json').cards, require('./fixtures/parts/p26-cards.json').cards);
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
  // "canblock:<seat>:<Blocker>:<seat>:<Attacker>:yes|no"  Table#canBlock
  if (kind === 'canblock') { const e = String(k).split(':')[5]; return x => { const B = x.bfRef(a + ':' + b), A = x.bfRef(c + ':' + d); if (!B.o || !A.o) return { ok: false, det: 'missing' }; const can = !!x.t.canBlock(B.g, B.o, A.g, A.o); return { ok: e === 'yes' ? can : !can, det: can }; }; }
  // run "fight:<seat>:<Attacker>:<seat>:<Blocker>|none"  one combat: the attacker attacks that seat, blocked by the blocker
  if (kind === 'fight') return x => {
    const A = x.bfRef(a + ':' + b), ag = A.g, dg = x.G(c), p = ag.opps.find(q => q.game === dg), B = d === 'none' ? null : x.bfRef(c + ':' + d).o;
    for (const y of x.t.games) y.pilot.chooseBlocks = () => new Map(B ? [[A.o, [B]]] : []);
    let once = true;
    ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map([[A.o, p]]); return [A.o]; };
    ag.pilot.chooseDefender = (h, o) => h.attackPlan && h.attackPlan.get(o);
    A.o.sick = false; A.o.tapped = false;
    const was = x.t.active; x.t.active = ag; ag.extraCombats = 0; ag.phase = 'combat'; ag.combatPhase(0); x.settle(); ag.phase = 'main1'; x.t.active = was;
  };
  // run "curse:<seat>:<Aura>:<seat>"  the seat's Aura on the battlefield enchants that player
  if (kind === 'curse') return x => { const A = x.bfRef(a + ':' + b); A.o.enchantsPlayer = x.G(c); x.settle(); };
  // expect "mayatk:<seat>:<Creature>:<seat>:yes|no"  Game#mayAttackAt: may that creature attack that player
  if (kind === 'mayatk') { const e = String(k).split(':')[4]; return x => { const A = x.bfRef(a + ':' + b); if (!A.o) return { ok: false, det: 'missing' }; const p = A.g.opps.find(q => q.game === x.G(c)); const may = !!A.g.mayAttackAt(A.o, p); return { ok: e === 'yes' ? may : !may, det: may }; }; }
  // run "handact:<seat>:<Card in hand>"  activate its first hand ability (Game#handActivatable / #activateFromHand), plenty of mana
  // expect "handok:<seat>:<Card in hand>:yes|no"  may it be activated now
  if (kind === 'handact' || kind === 'handok') return x => { const g = x.G(a), o = g.you.hand.find(y => y.def.name === b); if (!o) return { ok: false, det: 'not in hand' }; for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG'); const rec = o.def.handAbilities[0], info = rec && g.handActivatable(o, rec); if (kind === 'handok') { g.you.pool.length = 0; return { ok: c === 'yes' ? !!info : !info, det: !!info }; } if (info) g.activateFromHand(o, rec, info); g.you.pool.length = 0; x.settle(); };
  // run "gyact:<seat>:<Card in graveyard>"  activate its first graveyard ability; expect "gyok:<seat>:<Card>:yes|no"
  if (kind === 'gyact' || kind === 'gyok') return x => { const g = x.G(a), o = g.you.graveyard.find(y => y.def.name === b); if (!o) return { ok: false, det: 'not in graveyard' }; for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG'); const rec = o.def.gyAbilities[0], info = rec && g.graveyardActivatable(o, rec); if (kind === 'gyok') { g.you.pool.length = 0; return { ok: c === 'yes' ? !!info : !info, det: !!info }; } if (info) g.activateFromGraveyard(o, rec, info); g.you.pool.length = 0; x.settle(); };
  // expect "hand:<seat>:<Card>:yes|no"  the card is in the seat's hand
  if (kind === 'hand') return x => { const h = x.G(a).you.hand.some(y => y.def.name === b); return { ok: c === 'yes' ? h : !h, det: x.G(a).you.hand.map(y => y.def.name).join(', ') }; };
  // run "altcast:<seat>:<Card in graveyard>:<mode>" cast it from the graveyard that way (Game#castable(o, mode)); expect
  // "altok:<seat>:<Card>:<mode>:yes|no"
  if (kind === 'altcast' || kind === 'altok') { const e = String(k).split(':')[4]; return x => { const g = x.G(a), o = g.you.graveyard.find(y => y.def.name === b); if (!o) return { ok: false, det: 'not in graveyard' }; for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG'); const info = g.castable(o, c); if (kind === 'altok') { g.you.pool.length = 0; return { ok: e === 'yes' ? !!info : !info, det: !!info }; } const was = x.t.active; x.t.active = g; if (info) g.cast(o, info); g.you.pool.length = 0; x.settle(); x.t.active = was; }; }
  // run "draws:<seat>:<n>"  the player draws n cards, one at a time
  if (kind === 'draws') return x => { const g = x.G(a); for (let i = 0; i < +b; i++) { g.draw(1); x.settle(); } };
  // expect "nocond:<Card>"  the lock gives the card neither words:condition nor words:branch
  if (kind === 'nocond') return () => { const p = require('./playtest-card-lock').partsOf(defOf(a)); return { ok: !p.has('words:condition') && !p.has('words:branch'), det: [...p].filter(x => /words/.test(x)).join(', ') }; };
  if (kind === 'handmax') return x => { const n = x.G(a).you.hand.length; return { ok: n >= 1 && n <= +b, det: n }; };   // expect "handmax:<seat>:<n>" (1..n)
  if (kind === 'handn') return x => { const n = x.G(a).you.hand.length; return { ok: n === +b, det: n }; };   // expect "handn:<seat>:<n>"
  if (kind === 'pad') return x => { const dd = defOf('Ornithopter'); for (let i = 0; i < +b; i++) x.G(a).createToken(dd); x.settle(); };
  // POOLA: run "attack2:<seat>:<A1>:<opp seat>:<A2>:<opp seat>"  one combat, two attackers, each at the seat named (no blocks)
  if (kind === 'attack2') { const [, , , , , e2, f2] = String(k).split(':'); return x => {
    const g = x.G(a), A1 = x.bfRef(a + ':' + b).o, A2 = x.bfRef(a + ':' + d).o, p1 = g.opps.find(q => q.game === x.G(c)), p2 = g.opps.find(q => q.game === x.G(e2));
    for (const y of x.t.games) y.pilot.chooseBlocks = () => new Map();
    let once = true; g.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map([[A1, p1], [A2, p2]]); return [A1, A2]; };
    g.pilot.chooseDefender = (h, o) => h.attackPlan && h.attackPlan.get(o);
    for (const o of [A1, A2]) { o.sick = false; o.tapped = false; }
    const was = x.t.active; x.t.active = g; g.extraCombats = 0; g.phase = 'combat'; g.combatPhase(0); x.settle(); g.phase = 'main1'; x.t.active = was; }; }
  // POOLA: expect "ctr2:<seat>"  exactly two +1/+1 counters in all on the seat's creatures
  if (kind === 'ctr2') return x => { const n = x.G(a).bf.reduce((s, o) => s + ((o.counters || {})['+1/+1'] || 0), 0); return { ok: n === 2, det: n }; };
  // POOLA join forces: run "zmark:<zone>" remembers every seat's zone size; expect "zsame:<zone>:<min>" every seat's growth since
  // is the same and at least min (the caster's own spell card aside: "zsame:graveyard:1:me" takes one off that seat)
  if (kind === 'zmark') return x => { x.t.zmark = x.t.games.map(h => h.you[a].length); };
  if (kind === 'zsame') return x => { const ds = x.t.games.map((h, i) => h.you[a].length - x.t.zmark[i] - (c && x.G(c) === h ? 1 : 0)); return { ok: ds.every(v => v === ds[0]) && ds[0] >= +b, det: ds }; };
  if (kind === 'tokall') return x => { const ns = x.t.games.map(h => h.bf.filter(o => o.isToken && o.def.name === a).length); return { ok: ns.every(v => v === ns[0]) && ns[0] >= +b, det: ns }; };
  if (kind === 'zcount') { const e5 = String(k).split(':')[4]; return x => { const n = x.G(a).you[b].filter(o => o.def.name === c).length; return { ok: n === +e5, det: n }; }; }   // expect "zcount:<seat>:<zone>:<Card>:<n>"
  // "castmode:<seat>:<Card>:<mode>:yes|no" Game#castable(card, mode) (the AI's path; the card in hand, mana in the pool);
  // "offers:<seat>:<Card>:<mode>:yes|no" the person's seat is offered that cast (engine2/live/legal.js castCandidates)
  // (POOLA: a beam me up card stays in the graveyard, where the row put it)
  if (kind === 'castmode' || kind === 'offers') return x => { const g = x.G(a), f = x.find(a + ':' + b); if (!f) return { ok: false, det: 'no card' };
    if (f.z !== 'hand' && !(f.z === 'graveyard' && c === 'beam me up')) x.put(a + ':' + b, 'hand'); for (let i = 0; i < 12; i++) g.you.pool.push('WUBRG'); const was = x.t.active; x.t.active = g; let ok;
    if (kind === 'castmode') ok = !!g.castable(f.o, c); else { const cc = require('../engine2/live/legal').castCandidates(g); ok = cc.some(m => (m.obj || m.o || m.card) === f.o && (m.mode === c || c === '*')); if (!ok) return { ok: d !== 'yes', det: cc.filter(m => (m.obj || m.o || m.card) === f.o).map(m => m.mode) }; }
    g.you.pool.length = 0; x.t.active = was; return { ok: d === 'yes' ? ok : !ok, det: ok }; };
  if (kind === 'notcreature') return x => { const { g, o } = x.bfRef(a + ':' + b); return { ok: !!o && !(o.home || g).isCreature(o), det: o ? 'creature' : 'gone' }; };   // expect "notcreature:<seat>:<Card>"
  // POOLA demonstrate: expect "tokall2:<seat>:<Name>:<n>" the seat's token copies named so; "tokmin:<seat>:<Name>:<n>" at least n tokens
  if (kind === 'tokall2') return x => { const n = x.G(a).bf.filter(o => o.isToken && o.def.name === b).length; return { ok: n === +c, det: n }; };
  if (kind === 'tokmin') return x => { const n = x.G(a).bf.filter(o => o.isToken && o.def.name === b).length; return { ok: n >= +c, det: n }; };
  // POOLA ripple: expect "libbottom:<seat>:<Card>" the card is among the bottom 4 of the library; "libtop:<seat>:<Card>" it is on top
  if (kind === 'libbottom') return x => { const L = x.G(a).you.library, i = L.findIndex(o => o.def.name === b); return { ok: i >= 0 && i >= L.length - 4, det: i + '/' + L.length }; };
  if (kind === 'libtop') return x => { const L = x.G(a).you.library; return { ok: !!L[0] && L[0].def.name === b, det: L[0] && L[0].def.name }; };
  // POOLA: run "end:<seat>"  that player's end step as Game#yourTurn has it: 'end_step' triggers (each other seat sees it as an
  // opponent's), then the delayed ones
  if (kind === 'end') return x => { const g = x.G(a), was = x.t.active; x.t.active = g; g._phase('end'); g.emit('end_step'); g.flush();
    for (const h of x.t.games) if (h !== g && !h.eliminated) { const opp = h.opps.find(p => p.game === g); h.emit('end_step', { controller: 'opp', opp }); h.flush(); }
    g.runAt(g.endStep); x.settle(); g.phase = 'main1'; x.t.active = was; };
  // POOLA: expect "dmg:<seat>:<Card>:<n>" damage marked on it; "untapped:<seat>:<Card>"
  if (kind === 'dmg') return x => { const { o } = x.bfRef(a + ':' + b); const n = o ? (o.damage || 0) : -1; return { ok: n === +c, det: n }; };
  if (kind === 'tappedc') return x => { const { o } = x.bfRef(a + ':' + b); return { ok: !!o && !!o.tapped, det: o ? o.tapped : 'gone' }; };
  if (kind === 'untapped') return x => { const { o } = x.bfRef(a + ':' + b); return { ok: !!o && !o.tapped, det: o ? o.tapped : 'gone' }; };
  // T5: run "drawn:<seat>:<n>"  the player's cards drawn this turn
  if (kind === 'drawn') return x => { x.G(a).you.drawnThisTurn = +b; };
  // T5: expect "srcunits:<seat>:<Card>:<units>:yes|no"  Game#sources holds an entry of that permanent making those units
  // (joined, e.g. "WUBRG" for one mana of any colour, "B"), a spend-restricted pick (entry.limited) included
  if (kind === 'srcunits') return x => { const g = x.G(a), es = g.sources().filter(s => s.obj && s.obj.def && s.obj.def.name === b); const all = es.concat(...es.map(s => (s.limited || []).map(l => Object.assign({ lim: true }, l.pick || {})))); const has = all.some(s => (s.units || []).join('|') === c); return { ok: d === 'yes' ? has : !has, det: all.map(s => (s.units || []).join('|') + (s.lim ? ' (spend restricted)' : '')) }; };
  // T5: run "forget:<seat>"  the seat's record of this turn is dropped (what entered / died happened on an earlier turn)
  if (kind === 'forget') return x => { x.G(a)._tl = null; };
  // T5: run "phase:<seat>:<phase>"  the seat's current phase (main1, combat, …); expect "xcombat:<seat>:<n>" additional combats added
  if (kind === 'phase') return x => { x.G(a).phase = b; };
  if (kind === 'xcombat') return x => { const n = x.G(a).extraCombats || 0; return { ok: n === +b, det: n }; };
  // T5: expect "gapnot:<Card>:<words>"  no use-time gap of the card's (the lock's useGaps) names those words (a card with
  // another, still unread wording)
  if (kind === 'gapnot') { const w = String(k).split(':').slice(2).join(':').toLowerCase(); return () => { const gs = require('./playtest-card-lock').useGaps(defOf(a)).map(y => y.reason); return { ok: !gs.some(r => r.toLowerCase().includes(w)), det: gs }; }; }
  // T5: run "monarch:<seat>"  that player is the monarch (and no one else)
  if (kind === 'monarch') return x => { for (const h of x.t.games) h.you.monarch = h === x.G(a); };
  // T5: expect "face:<seat>:<name start>:<face name>"  the seat's permanent whose name starts so shows that face (def.name)
  if (kind === 'face') return x => { const o = x.G(a).bf.find(y => String(y.def.name).startsWith(b) || String((y.frontDef || y.def).name).startsWith(b)); const n = o ? o.def.name : 'none'; return { ok: n === c || String(n).split(' // ').includes(c), det: n }; };
  // T5: run "endstep:<seat>"  that player's end step as Game#yourTurn has it: one 'end_step' event (Table forwards it to the
  // other seats, END_EVENTS), then the delayed ones ("end:<seat>" above emits to the others a second time)
  if (kind === 'endstep') return x => { const g = x.G(a), was = x.t.active; x.t.active = g; g._phase('end'); g.emit('end_step'); g.flush(); g.runAt(g.endStep); x.settle(); g.phase = 'main1'; x.t.active = was; };
  if (kind === 'gapis') { const w = String(k).split(':').slice(2).join(':').toLowerCase(); return () => { const gs = require('./playtest-card-lock').useGaps(defOf(a)).map(y => y.reason); return { ok: gs.some(r => r.toLowerCase().includes(w)), det: gs }; }; }   // T5: the reverse of gapnot
  // T5: run "anyaim:<seat>:<owner seat>:<Card>"  the seat's AI aims "any target" damage at that permanent (it never does by itself)
  if (kind === 'anyaim') return x => { const { o } = x.bfRef(b + ':' + c); x.G(a).pilot.chooseAnyTarget = () => ({ obj: o }); };
  // T16: run "nextturn"  the table moves to the next round (a "this turn" trigger has ended)
  if (kind === 'nextturn') return x => { x.t.round++; for (const h of x.t.games) h.turnKey = 'y' + x.t.round; };
  // T16: expect "monarchis:<seat>|none"  who is the monarch
  if (kind === 'monarchis') return x => { const w = x.t.games.filter(h => h.you.monarch).map(h => x.SEATS[x.t.games.indexOf(h)]); return { ok: a === 'none' ? !w.length : w.length === 1 && w[0] === a, det: w }; };
  // T16: expect "tokpt:<seat>:<Name>:<p>:<t>"  exactly one token of that name, with that power / toughness
  if (kind === 'tokpt') return x => { const g = x.G(a), ts = g.bf.filter(o => o.isToken && o.def.name === b); const ch = ts[0] && g.chars(ts[0]); return { ok: ts.length === 1 && ch.power === +c && ch.toughness === +d, det: ts.length + (ch ? ' ' + ch.power + '/' + ch.toughness : '') }; };
  // T16: run "opening:<seat>:start|notstart"  the seat's opening-hand actions after mulligans (Game#openingHandActions)
  if (kind === 'opening') return x => { x.G(a).openingHandActions(b === 'start'); };
  // T16: expect "pool:<seat>:<units>"  the seat's mana pool is exactly those units (joined, e.g. "RR"; "-" for empty)
  if (kind === 'pool') return x => { const got = x.G(a).you.pool.slice().sort().join(''); const want = b === '-' ? '' : b.split('').sort().join(''); return { ok: got === want, det: got }; };
  return undefined;
} });
process.exit(runTable(table, extra) ? 1 : 0);
