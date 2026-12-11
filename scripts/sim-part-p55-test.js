#!/usr/bin/env node
'use strict';
// Part tables of P55 (keywords the card data names on cards that do something: keyword:explore, ...). Runner
// scripts/sim-part-p26-run.js; card rows scripts/fixtures/parts/p55-cards.json. Extra checks:
//   "kw:<Card>:<keyword>:read|unread"   read/keyword.js's reading of that keyword on the card (def.rdKw)
//   "part:<Card>:<keyword>:has|not"     the card lock gives the card words:keyword:<keyword> (playtest-card-lock.js partsOf)
//   "zone:<seat>:<Card>:<zone>"         where the card is
//   run "map:<seat>:<Creature>"         the seat's first Map token's ability (111.10l), aimed at that creature of the seat
//   run "combat:<seat>[:<blocker seat>:<Blocker>]"  the seat attacks with every untapped non-sick creature; the defenders
//                                       block nothing (or that blocker blocks the first attacker)
//   "poison:<seat>:<n>" / "life:<seat>:<n>"  the player's poison counters / life total
//   run "ninja:<seat>:<Ninja>[:<blocker seat>:<Blocker>]"  combat as above, the seat's pilot activating that ninja's ninjutsu
//                                       (702.49a) for the first unblocked attacker after blockers (mana in the pool)
//   "noninja:<seat>:<Ninja>"            run as ninja, but asserts ninjutsu was NOT offered (no unblocked attacker)
//   "tokens:<seat>:<Name>:<n>"          that many tokens named <Name> on the seat's battlefield
//   run "upkeep:<seat>"                 P55b: that player's "at the beginning of your next upkeep" delayed triggers (rebound)
const { runTable } = require('./sim-part-p26-run');
// the table path is found from the current directory, the repo root or scripts/ (so it runs from either directory)
const tablePath = (() => { const P = require('path'), fs = require('fs'), a = process.argv[2] || 'fixtures/parts/keyword_explore.json'; const tries = [P.resolve(a), P.resolve(__dirname, '..', a), P.resolve(__dirname, a), P.resolve(__dirname, a.replace(/^(\.\/)?scripts\//, ''))]; return tries.find(f => fs.existsSync(f)) || tries[0]; })();
const table = require(tablePath);
const sim = require('../engine2/sim');
const fx = (table.cards && !/p55-cards\.json$/.test(table.cards) ? require(require('path').resolve(__dirname, table.cards)).cards : []).concat(require('./fixtures/parts/p55-cards.json').cards, require('./fixtures/parts/p26-cards.json').cards);   // P55c: a table's own card rows first
const defOf = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return sim.loadDeck({ name: 'T', commander: c.name, cards: [Object.assign({}, c, { qty: 1 })] }).unique.find(d => d.name === name); };
const extra = new Proxy({}, { get: (_, k) => {
  const [kind, a, b, c, d] = String(k).split(':');
  if (kind === 'kw') return () => { const d = defOf(a); const RKW = require('../engine2/sim/read/keyword'); RKW.parse(d); const r = d.rdKw && d.rdKw[b]; const un = !r || !!r.unread; return { ok: c === 'unread' ? un : !un, det: JSON.stringify(r) }; };
  if (kind === 'part') return () => { const L = require('./playtest-card-lock'); const p = L.partsOf(defOf(a)); return { ok: c === 'not' ? !p.has('words:keyword:' + b) : p.has('words:keyword:' + b) && p.has('keyword:' + b), det: [...p].join(', ') }; };
  if (kind === 'zone') return x => { const f = x.find(a + ':' + b); return { ok: !!f && f.z === c, det: f ? f.z : 'nowhere' }; };
  if (kind === 'map') return x => {
    const g = x.G(a), o = g.bf.find(m => m.isToken && m.def.name === 'Map'); if (!o) throw new Error('no Map token: ' + a);
    x.aimPilot(g, { aim: a + ':' + b }); for (let i = 0; i < 4; i++) g.you.pool.push('WUBRG');
    const was = x.t.active; x.t.active = g;   // sorcery speed: on the seat's own turn
    const rec = o.def.activated[0], info = g.activatable(o, rec); if (!info) throw new Error('the Map cannot be activated');
    g.activate(o, rec, info); g.you.pool.length = 0; x.settle(); x.t.active = was;
  };
  if (kind === 'combat') return x => {
    const g = x.G(a), was = x.t.active; x.t.active = g;
    g.pilot.chooseAttackers = gg => gg.bf.filter(o => gg.isCreature(o) && !o.sick && !o.tapped);
    for (const h of x.t.games) if (h !== g) h.pilot.chooseBlocks = (dg, atts) => { const m = new Map(); if (b && dg === x.G(b)) { const { o } = x.bfRef(b + ':' + c); if (o) m.set(atts[0], [o]); } return m; };
    g.combatPhase(); x.settle(); x.t.active = was;
  };
  if (kind === 'ninja' || kind === 'noninja') return x => {
    const g = x.G(a), was = x.t.active; x.t.active = g; let offered = null;
    g.pilot.chooseAttackers = gg => gg.bf.filter(o => gg.isCreature(o) && !o.sick && !o.tapped);
    for (const h of x.t.games) if (h !== g) h.pilot.chooseBlocks = (dg, atts) => { const m = new Map(); if (c && dg === x.G(c)) { const { o } = x.bfRef(c + ':' + d); if (o) m.set(atts[0], [o]); } return m; };
    g.pilot.ninjutsu = gg => {
      for (let i = 0; i < 8; i++) gg.you.pool.push('WUBRG');
      const opt = gg.ninjutsuOptions().find(o => o.obj.def.name === b);
      const back = gg.combat.attackers.find(o => o.zone === 'battlefield' && !(gg.combat.blocked && gg.combat.blocked.has(o)) && o.def.name !== b);
      offered = !!(opt && back);
      if (offered) gg.ninjutsu(opt.obj, back, opt);
      gg.you.pool.length = 0;
    };
    g.combatPhase(); x.settle(); x.t.active = was;
    if (kind === 'noninja' && offered) throw new Error('ninjutsu was offered with no unblocked attacker');
  };
  // P55b: run "upkeep:<seat>": the delayed triggers waiting for that player's next upkeep (Game#atUpkeep: rebound) go on
  // the stack and resolve, with that seat active (the step's aim / aims choose the targets of what is cast then)
  if (kind === 'upkeep') return (x, st) => { const g = x.G(a), was = x.t.active; x.t.active = g; g.phase = 'upkeep'; x.aimPilot(g, st || {}); g.runAt(g.atUpkeep || []); x.settle(); g.phase = 'main1'; x.t.active = was; };
  // P55c: "pt:<seat>:<Card>:<power>:<toughness>" its power and toughness now (Game#chars, negative values as "-2")
  if (kind === 'pt') return x => { const { g, o } = x.bfRef(a + ':' + b); if (!o) return { ok: false, det: 'not on the battlefield' }; const ch = g.chars(o); return { ok: ch.power === +c && ch.toughness === +d, det: ch.power + '/' + ch.toughness }; };
  // P55d (extra_trigger): run "mode:<seat>:<Card>:<mode>" a Siege's chosen mode; run "chosen:<seat>:<Card>:<Type>" its chosen
  // creature type; "wpart:<Card>:<part>:has|not" the lock gives the card words:<part>; "xt:<Card>:<kind>" what Game#rules files
  // for the card's extra_trigger static (rules.js classifyStatic over read/extra_trigger.js)
  if (kind === 'mode') return x => { const { o } = x.bfRef(a + ':' + b); o.chosenMode = c.toLowerCase(); for (const h of x.t.games) h.dirty && h.dirty(); };
  if (kind === 'chosen') return x => { const { o } = x.bfRef(a + ':' + b); o.chosenType = c; for (const h of x.t.games) h.dirty && h.dirty(); };
  if (kind === 'wpart') return () => { const L = require('./playtest-card-lock'); const p = L.partsOf(defOf(a)); return { ok: c === 'not' ? !p.has('words:' + b) : p.has('words:' + b), det: [...p].join(', ') }; };
  if (kind === 'xt') return () => { const d = defOf(a), RU = require('../engine2/sim/rules'); const ks = d.statics.flatMap(rec => (rec.a.effects || []).filter(e => e.op === 'extra_trigger').map(e => RU.classifyStatic(rec, e))); return { ok: ks.length > 0 && ks.every(k => k && k.kind === b), det: JSON.stringify(ks) }; };
  // P55e: run "exert:<seat>:yes|no" the seat's AI pilot exerts (or not) whatever it may as it attacks (pilot.exertWanted);
  // run "hcombat:<seat>:yes|no" the person's seat attacks with every untapped creature, answering the exert question
  // (driver exertOption, as driver exertStep does) yes or no; "exerted:<seat>:<Card>:yes|no" was it exerted this turn;
  // "exertask:<seat>:<Card>:<words>" the person's exert prompt says those words; "target:<caster seat>:<seat>:<Card>:yes|no"
  // may a spell of the caster's target it (effects.legalTarget, 115 / 702.18a)
  // run "untap:<seat>" that player's untap step (Game#untapStep); "tapped:<seat>:<Card>:yes|no"
  if (kind === 'untap') return x => { x.G(a).untapStep(); };
  if (kind === 'tapped') return x => { const { o } = x.bfRef(a + ':' + b); return { ok: !!o && (c === 'yes' ? !!o.tapped : !o.tapped), det: o ? o.tapped : 'gone' }; };
  // "haskw:<seat>:<Card>:<keyword>:yes|no" it has the keyword now (Game#chars); "creature:<seat>:<Card>:yes|no" it is a creature now
  if (kind === 'haskw') return x => { const { g, o } = x.bfRef(a + ':' + b); const h = !!o && g.chars(o).keywords.has(c); return { ok: d === 'yes' ? h : !h, det: o ? [...g.chars(o).keywords] : 'gone' }; };
  if (kind === 'creature') return x => { const { g, o } = x.bfRef(a + ':' + b); const h = !!o && g.isCreature(o); return { ok: c === 'yes' ? h : !h, det: h }; };
  if (kind === 'exert') return x => { x.G(a).pilot.exertWanted = () => b === 'yes'; };
  if (kind === 'hcombat') return x => {
    const g = x.G(a), was = x.t.active, DR = require('../engine2/live/driver'); x.t.active = g;
    g.pilot.chooseAttackers = gg => { const out = gg.bf.filter(o => gg.isCreature(o) && !o.sick && !o.tapped);
      if (b === 'yes') for (const o of out) if (DR.exertOption(gg, o)) { o.frozen = true; o.exerted = true; o.exertedKey = gg.turnKey; o.exertNow = gg.turnKey + ':' + (gg.combat ? gg.combat.index : 0); gg.note(`    ${o.def.name} is exerted`); gg.dirty(); }
      gg.attackPlan = new Map(out.map(o => [o, gg.opps[0]]));   // the person names the player each attacks (driver declareAttackers)
      return out; };
    g._exertGate = q => require('../engine2/live/human').exertGate(g, q);   // HumanGame's gate: the person's answer, not the AI's
    for (const h of x.t.games) if (h !== g) h.pilot.chooseBlocks = () => new Map();
    g.pilot.ninjutsu = () => {};   // (the person's ninjutsu window: driver ninjutsuStep, not in this stub)
    g.combatPhase(); x.settle(); x.t.active = was;
  };
  if (kind === 'exerted') return x => { const { g, o } = x.bfRef(a + ':' + b); const did = !!o && o.exertedKey === g.turnKey && !!o.frozen; return { ok: c === 'yes' ? did : !did, det: o ? { exertedKey: o.exertedKey, frozen: o.frozen } : 'gone' }; };
  if (kind === 'exertask') return x => { const { g, o } = x.bfRef(a + ':' + b); const opt = o && require('../engine2/live/driver').exertOption(g, o); return { ok: !!opt && opt.does.toLowerCase().includes(String(c).toLowerCase()), det: opt }; };
  if (kind === 'target') return x => { const g = x.G(a), { o } = x.bfRef(b + ':' + c); const ok = !!o && require('../engine2/sim/effects').legalTarget(g, o, { src: null }); return { ok: d === 'yes' ? ok : !ok, det: ok }; };
  if (kind === 'poison') return x => { const n = x.G(a).you.poison || 0; return { ok: n === +b, det: n }; };
  // K3: "lifesum:<seat>,<seat>:<n>" the players' life totals added; "lifeboth:<seat>:<n>:<seat>:<n>" each total, either way
  // round (myriad: which opponent the AI attacks is its own choice)
  if (kind === 'lifesum') return x => { const n = a.split(',').reduce((s, q) => s + x.G(q).you.life, 0); return { ok: n === +b, det: n }; };
  if (kind === 'lifeboth') return x => { const l1 = x.G(a).you.life, l2 = x.G(c).you.life; return { ok: (l1 === +b && l2 === +d) || (l1 === +d && l2 === +b), det: [l1, l2] }; };
  if (kind === 'life') return x => { const n = x.G(a).you.life; return { ok: n === +b, det: n }; };
  if (kind === 'tokens') return x => { const n = x.G(a).bf.filter(o => o.isToken && o.def.name === b).length; return { ok: n === +c, det: n }; };
  return undefined;
} });
process.exit(runTable(table, extra) ? 1 : 0);
