#!/usr/bin/env node
'use strict';
// P38c: the keywords enchant and equip printed on a card (parts keyword:enchant, keyword:equip), read once by
// engine2/sim/read/keyword.js (rdKw.enchant: the object it names and its qualifiers; rdKw.equip: cost and qualifier), and
// what each does in the game: an Aura spell targets an object its line allows (303.4a), is refused with none (601.2c),
// falls off when its object stops being legal or leaves (704.5m), is put onto the battlefield without targeting (303.4f);
// equip at sorcery speed, its cost paid, onto a creature you control its qualifier allows, unattached when the creature
// stops being one or leaves (704.5n). Real cards at a small table; no DB.
// CardIRs: scripts/fixtures/parts/keyword-p38c-cards.json; table: scripts/fixtures/parts/keyword-p38c.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const K = require('../engine2/sim/read/keyword');
const legal = require('../engine2/live/legal');
const fx = require('./fixtures/parts/keyword-p38c-cards.json').cards;
const table = require('./fixtures/parts/keyword-p38c.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names.filter(n => !BASICS.includes(n))])].map(n => Object.assign({}, row(n), { qty: 1, commander: n === 'Grizzly Bears' }))
  .concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) });
function pod(mine, theirs) {
  const seats = [mine, theirs].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.pilot.respond = () => null; }
  t.active = t.games[0];
  const [g, op] = t.games;
  const put = (h, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); h.move(ob, zone || 'battlefield'); ob.sick = false; h.flush(); if (ob.zone === 'battlefield') ob.tapped = false; return ob; };
  const lands = (h, list, n) => { for (const l of list) for (let i = 0; i < n; i++) put(h, l); };
  return { t, g, op, put, lands };
}
const resolveAll = t => { for (let i = 0; i < 3; i++) { for (const x of t.games) x.flush(); t.settle(); t.run(); } for (const x of t.games) x.flush(); };
const ref = (g, o) => (o.home && o.home !== g ? 'op:' : 'me:') + o.def.name;
const sameSet = (a, b) => { a = [...new Set(a)]; b = [...new Set(b)]; return a.length === b.length && a.every(x => b.includes(x)); };
const summary = rd => !rd ? 'unread' : rd.player ? (rd.opp ? 'opponent' : 'player') : rd.card ? 'card:' + rd.types.join(',') : rd.alts.map(a => (a.type || 'sub:' + a.sub) + (a.tapped ? '+tapped' : '') + (a.colors.length ? '+' + a.colors.join(',') : '') + (a.otherAura ? '+otherAura' : '')).join('|') + (rd.who ? '/' + rd.who : '');
const isEquipRec = x => /(?:^|— )equip\b/i.test(x.a.text || '');
const equipOffers = (g, name) => legal.legalActions(g).filter(x => x.type === 'activate' && x.card && x.card.name === name && /(?:^|— )equip\b/i.test(String(x.label || '').replace(/^[^:]*:\s*/, '')));
const defOf = name => sim.loadDeck(deckOf([name])).unique.find(x => x.name === name);

console.log('enchant: the reader (the object each printed "Enchant …" line names)');
for (const [card, want] of table.enchantReader) {
  const d = defOf(card), rd = K.enchantOf(d);
  check(`${card}: enchant ${want}`, summary(rd) === want, summary(rd));
}
{ const d = defOf('Rancor'); check('Rancor\'s rdKw.enchant is not unread (no gap)', !K.unreadOf(d).length); }
{ // the printed line wins over the data's shorter parameter (Super State: param "creature", line "Enchant creature you control")
  const d = { keywords: new Map([['enchant', 'creature']]), text: 'Enchant creature you control\nEnchanted creature gets +1/+1.', isAura: true };
  check('the printed line is read, not the data\'s parameter ("Enchant creature you control" with param "creature")', summary(K.enchantOf(d)) === 'creature/you', summary(K.enchantOf(d)));
  const u = { keywords: new Map([['enchant', 'creature']]), text: 'Enchant creature that dreams of being a Wall\nEnchanted creature gets +1/+1.', isAura: true };
  check('an enchant wording it does not understand is unread (no guess)', K.enchantOf(u) === null && K.unreadOf(u).some(([k]) => k === 'enchant'), K.unreadOf(u));
}

console.log('enchant: what an Aura spell may target as it is cast (303.4a; hexproof, shroud, protection)');
for (const r of table.hosts) {
  const mine = r.mine.concat(r.gyMine || []), theirs = r.theirs.filter(n => !/#/.test(n)).concat(r.gyTheirs || []);
  const { t, g, op, put, lands } = pod([r.aura, ...mine], theirs.concat((r.theirs.some(n => /#op/.test(n)) ? [] : [])));
  const L = (r.lands || '').split(',').filter(Boolean);
  if (L.length) lands(g, L, 3);
  for (const n of r.theirs) { if (/#op$/.test(n)) put(op, n.replace(/#op$/, '')); else put(op, n); }
  for (const n of r.mine) put(g, n);
  for (const n of r.gyMine || []) put(g, n, 'graveyard');
  for (const n of r.gyTheirs || []) put(op, n, 'graveyard');
  for (const x of r.tapped || []) { const [s, n] = x.split(':'); const h = s === 'me' ? g : op; h.bf.find(o => o.def.name === n).tapped = true; }
  const a = put(g, r.aura, 'hand');
  const hs = g.enchantHosts(a).map(o => ref(g, o));
  check(`${r.aura}: may target ${r.hosts.join(', ')}${r.why ? ' (' + r.why + ')' : ''}`, sameSet(hs, r.hosts), hs);
  // cast for real (mana from every basic): the AI puts it on one of them
  if (!L.length || r.aura === 'Utopia Sprawl') {
    lands(g, BASICS.filter(b => !L.includes(b)), 2);
    const hs2 = g.enchantHosts(a).map(o => ref(g, o)).filter(x => !/^(?:me|op):(?:Plains|Island|Swamp|Mountain|Forest)$/.test(x) || r.hosts.includes(x));
    // (T326: the host as an object too: an Aura that renames it, Honest Work's "named Humble Merchant", leaves it the same creature)
    const hostObjs = g.enchantHosts(a).filter(o => r.hosts.includes(ref(g, o)));
    const info = g.castable(a, 'hand');
    if (!info) { check(`${r.aura}: castable with mana and a legal object`, false); continue; }
    g.cast(a, info); resolveAll(t);
    const on = a.zone === 'battlefield' ? (a.enchantsCard ? ref(g, a.enchantsCard) : a.attachedTo ? ref(g, a.attachedTo) : a.pacifies ? ref(g, a.pacifies) : a.goads ? ref(g, a.goads) : null) : null;
    const raised = r.gyMine || r.gyTheirs ? t.games.flatMap(h => h.bf).find(o => o !== a && o.raisedBy === a || (a.attachedTo === o)) : null;
    check(`${r.aura}: cast by the AI, it enchants one of those (${on || (raised && ref(g, raised)) || a.zone})`, (on && hs2.concat(r.hosts).includes(on)) || (raised && r.hosts.map(x => x.split(':')[1]).includes(raised.def.name)) || (a.zone === 'battlefield' && a.attachedTo && (r.hosts.map(x => x.split(':')[1]).includes(a.attachedTo.def.name) || hostObjs.includes(a.attachedTo))), { zone: a.zone, on });
  }
}

console.log('enchant: an Aura with no legal object is not cast (601.2c): the AI never tries, the person is told why');
for (const r of table.refused) {
  const { g, op, put, lands } = pod([r.aura, ...r.mine, ...(r.gyMine || [])], r.theirs);
  const L = r.lands ? r.lands.split(',') : BASICS;
  lands(g, L, 3);
  for (const n of r.theirs) put(op, n);
  for (const n of r.mine) put(g, n);
  for (const n of r.gyMine || []) put(g, n, 'graveyard');
  const a = put(g, r.aura, 'hand');
  const why = legal.noTargetReason(g, a.def, a);
  check(`${r.aura}: not castable (${r.why || r.aura + ' has nothing to enchant'}); the person's seat says "${why}"`, !g.castable(a, 'hand') && !!why && !/undefined|null/.test(why), { castable: !!g.castable(a, 'hand'), why });
  check(`${r.aura}: not offered to the person's seat`, !legal.legalActions(g).some(x => x.type === 'cast' && x.card && x.card.name === r.aura));
}
{ // Tenuous Truce: "Enchant opponent" — only an opponent, never its controller; an "Enchant player" curse may go on anyone
  for (const n of ['Tenuous Truce', 'Overencumbered', 'Psychic Possession']) {
    const { t, g, op, put, lands } = pod([n], []); lands(g, BASICS, 3);
    const a = put(g, n, 'hand'); g.pilot.choosePlayerForAura = () => g;   // a pilot that asks for itself is not allowed it
    const info = g.castable(a, 'hand'); if (info) { g.cast(a, info); resolveAll(t); }
    check(`${n}: "Enchant opponent" enchants an opponent, never its controller`, a.zone === 'battlefield' && a.enchantsPlayer === op, { zone: a.zone, who: a.enchantsPlayer && a.enchantsPlayer.name });
  }
  for (const n of ['Curse of Opulence', 'Fraying Sanity', 'Paradox Haze']) {
    const { t, g, op, put, lands } = pod([n], []); lands(g, BASICS, 3);
    const a = put(g, n, 'hand'); const want = n === 'Paradox Haze' ? g : op; g.pilot.choosePlayerForAura = () => want;
    const info = g.castable(a, 'hand'); if (info) { g.cast(a, info); resolveAll(t); }
    check(`${n}: "Enchant player" enchants the player chosen (${want === g ? 'its controller' : 'an opponent'})`, a.zone === 'battlefield' && a.enchantsPlayer === want, { zone: a.zone });
  }
}
{ // the target gains hexproof before the Aura spell resolves: it does not resolve (608.3b)
  for (const n of ['Pacifism', 'Darksteel Mutation', 'Curiosity']) {
    const { t, g, op, put, lands } = pod([n], ['Memnite']); lands(g, BASICS, 3);
    const m = put(op, 'Memnite'), a = put(g, n, 'hand');
    const info = g.castable(a, 'hand'); const r0 = t.run.bind(t); let hit = false;
    t.run = function () { if (!hit && a.zone === 'stack') { hit = true; m.mods = (m.mods || []).concat({ kw: 'hexproof', until: 'eot' }); op.dirty(); } return r0.apply(this, arguments); };
    g.cast(a, info); resolveAll(t); t.run = r0;
    check(`${n}: its target gains hexproof while it is on the stack, so it does not resolve: into the graveyard (608.3b)`, hit && a.zone === 'graveyard' && !a.attachedTo, { hit, zone: a.zone });
  }
}

console.log('enchant: an Aura falls off when its object leaves or stops being legal (704.5m)');
for (const r of table.falloff) {
  const [side, hn] = r.host.split(':');
  const { t, g, op, put, lands } = pod([r.aura, 'Song of the Dryads', ...(side === 'me' ? [hn] : [])], side === 'op' ? [hn] : []);
  lands(g, BASICS, 2);
  const hh = side === 'me' ? g : op, host = put(hh, hn);
  if (/tapped/i.test(r.aura) || r.how === 'untap') host.tapped = true;
  const a = put(g, r.aura, 'hand');
  g.move(a, 'battlefield'); g._auraLand(a, { auraPick: { host } }); if (!a.attachedTo && !a.pacifies) a.attachedTo = host; g.flush(); g.sba();
  const on = () => a.zone === 'battlefield' && (a.attachedTo || a.pacifies);
  if (!on()) { check(`${r.aura}: attached to ${r.host} to start with`, false, a.zone); continue; }
  let now = host;
  if (r.how === 'leaves') hh.move(host, 'graveyard');
  else if (r.how === 'untap') { host.tapped = false; hh.dirty(); }
  else if (r.how === 'dryads') { const s = put(g, 'Song of the Dryads', 'hand'); g.move(s, 'battlefield'); g._auraLand(s, { auraPick: { host } }); g.flush(); }
  else if (r.how === 'control') { const to = side === 'me' ? op : g; now = to.takeControl(host, {}); }
  for (let i = 0; i < 3; i++) { for (const x of t.games) { x.sba(); x.flush(); } }
  resolveAll(t);
  const gone = a.zone !== 'battlefield';
  check(`${r.aura} on ${r.host}: ${r.how === 'leaves' ? 'the object leaves' : r.how === 'dryads' ? 'Song of the Dryads makes it a Forest land' : r.how === 'untap' ? 'it untaps' : 'its controller changes'} — the Aura leaves the battlefield${r.why ? ' (' + r.why + ')' : ''}`,
    gone && (r.aura === 'Rancor' ? true : a.zone === 'graveyard' || (r.aura === 'Curiosity' && a.zone === 'graveyard')), { zone: a.zone, hostZone: now && now.zone, isCreature: now && (now.home || g).isCreature(now) });
}
{ // a plain "Enchant creature" Aura stays on through a change of control (not a zone change)
  for (const n of ['Rancor', 'Curiosity', 'Pacifism']) {
    const { t, g, op, put, lands } = pod([n, 'Hill Giant'], []); lands(g, BASICS, 2);
    const host = put(g, 'Hill Giant'), a = put(g, n, 'hand'); g.move(a, 'battlefield', { attachTo: host }); g.flush();
    const nn = op.takeControl(host, {}); for (const x of t.games) x.sba();
    check(`${n} (enchant creature): its creature changes controller and it stays attached`, a.zone === 'battlefield' && a.attachedTo === nn && nn.zone === 'battlefield', { zone: a.zone, on: a.attachedTo && a.attachedTo.def.name });
  }
}

{ // Daybreak Coronet: "Enchant creature with another Aura attached to it" — only such a creature; falls off when the other Aura goes
  const { t, g, put, lands } = pod(['Daybreak Coronet', 'Rancor', 'Hill Giant', 'Llanowar Elves'], []); lands(g, BASICS, 3);
  const hg = put(g, 'Hill Giant'), el = put(g, 'Llanowar Elves'), dc = put(g, 'Daybreak Coronet', 'hand');
  check('Daybreak Coronet: no creature with an Aura, not castable', !g.castable(dc, 'hand'));
  const r = put(g, 'Rancor', 'hand'); g.move(r, 'battlefield', { attachTo: hg }); g.flush();
  check('Daybreak Coronet: may target only Hill Giant (it wears Rancor)', sameSet(g.enchantHosts(dc).map(o => o.def.name), ['Hill Giant']));
  const p0 = g.chars(hg).power; g.cast(dc, g.castable(dc, 'hand')); resolveAll(t);
  check('Daybreak Coronet: cast, it enchants Hill Giant: +3/+3, first strike, vigilance, lifelink', dc.attachedTo === hg && g.chars(hg).power === p0 + 3 && g.hasKw(hg, 'first strike') && g.hasKw(hg, 'vigilance') && g.hasKw(hg, 'lifelink'), { on: dc.attachedTo && dc.attachedTo.def.name, p: g.chars(hg).power });
  g.move(r, 'graveyard'); for (let i = 0; i < 2; i++) g.sba(); resolveAll(t);
  check('Daybreak Coronet: Rancor leaves, so it falls off (704.5m)', dc.zone !== 'battlefield', dc.zone);
}

console.log('enchant: put onto the battlefield without being cast, an Aura chooses its object without targeting (303.4f)');
for (const r of table.untargeted) {
  const [, hn] = r.host.split(':');
  const { g, op, put } = pod([r.aura], [hn]);
  const host = put(op, hn), a = put(g, r.aura, 'hand');
  g.pilot.chooseAuraHost = (gg, aura) => gg.enchantHosts(aura).find(o => o === host) || null;
  const pick = g.auraHostUntargeted(a);
  check(`${r.aura}: not cast, it may go on ${r.host} (${r.why || 'hexproof / protection do not stop it'})`, pick === host && !g.enchantHosts(a).includes(host), { pick: pick && pick.def.name, targeted: g.enchantHosts(a).map(o => o.def.name) });
  g.move(a, 'battlefield'); g._auraLand(a, {}); g.flush(); g.sba();
  check(`${r.aura}: …and it is put onto the battlefield attached to it, and stays (704.5m: still a legal object)`, a.zone === 'battlefield' && (a.attachedTo === host || a.pacifies === host), { zone: a.zone });
}
{ // nothing it could enchant: it stays where it was (303.4f)
  for (const n of ['Rancor', 'Sheltered by Ghosts', 'Power Artifact']) {
    const { g, put } = pod([n], []); const a = put(g, n, 'hand');
    check(`${n}: with nothing it could enchant, no object is chosen (it is not put onto the battlefield, 303.4f)`, g.auraHostUntargeted(a) === null);
  }
}

console.log('equip: sorcery speed, its cost paid, onto a creature you control, moving between creatures');
for (const r of table.equip) {
  const extra = r.kind === 'sacrifice' ? ['Memnite'] : r.kind === 'sacrifice_artifact' ? ['Ornithopter'] : r.kind === 'discard' ? ['Opt'] : [];
  const { t, g, op, put, lands } = pod([r.eq, 'Hill Giant', 'Troll Ascetic', ...extra], ['Memnite']);
  lands(g, BASICS, 2);
  // (P47: the creatures first: Dissection Tools now manifests dread as it enters, from the top of the library)
  const A = put(g, 'Hill Giant'), B = put(g, 'Troll Ascetic');
  for (const n of extra) put(g, n, r.kind === 'discard' ? 'hand' : 'battlefield');
  const e = put(g, r.eq), theirs = put(op, 'Memnite');
  const rec = (e.def.activated || []).find(x => isEquipRec(x));
  // only at sorcery speed: not on another player's turn, not with something on the stack
  t.active = op; g.phase = 'opp';
  check(`${r.eq}: equip is not offered on another player's turn`, !equipOffers(g, r.eq).length);
  t.active = g; g.phase = 'main1';
  const offered = equipOffers(g, r.eq);
  check(`${r.eq}: equip offered to the person on their main phase (${offered.length})`, offered.length >= 1);
  const life0 = g.you.life, hand0 = g.you.hand.length, avail0 = g.available();
  g.pilot.chooseCreatures = (gg, c) => c.filter(o => o === A);
  const info = g.activatable(e, rec);
  if (!info) { check(`${r.eq}: activatable`, false); continue; }
  g.activate(e, rec, info); resolveAll(t);
  check(`${r.eq}: equipped to Hill Giant`, e.attachedTo === A, e.attachedTo && e.attachedTo.def.name);
  if (r.kind === 'mana') check(`${r.eq}: its cost {${r.cost}} is paid`, avail0 - g.available() === r.cost, [avail0, g.available()]);
  if (r.kind === 'life') check(`${r.eq}: its cost (pay ${r.n} life) is paid`, life0 - g.you.life === r.n, [life0, g.you.life]);
  if (r.kind === 'discard') check(`${r.eq}: its cost (discard a card) is paid`, g.you.hand.length === hand0 - 1, [hand0, g.you.hand.length]);
  if (r.kind === 'sacrifice') check(`${r.eq}: its cost (sacrifice a creature) is paid`, g.bf.filter(o => g.isCreature(o) && !o.faceDown).length === 2 && A.zone === 'battlefield', g.bf.filter(o => g.isCreature(o)).map(o => o.def.name));
  if (r.kind === 'sacrifice_artifact') check(`${r.eq}: its cost (sacrifice an artifact) is paid`, !g.bf.some(o => o.def.name === 'Ornithopter'));
  // the opponent's creature is never a candidate
  const seen = []; g.pilot.chooseCreatures = (gg, c) => { seen.push(...c); return c.filter(o => o === B); };
  if (/once each turn/i.test(rec.a.text || '')) { check(`${r.eq}: "Activate only once each turn": not again this turn`, !g.activatable(e, rec)); g.turnKey = 'y2'; }
  for (const n of extra) if (r.kind !== 'life' && r.kind !== 'mana') put(g, n, r.kind === 'discard' ? 'hand' : 'battlefield');
  lands(g, BASICS, 2);
  const info2 = g.activatable(e, rec);
  if (info2) { g.activate(e, rec, info2); resolveAll(t); }
  check(`${r.eq}: moved from Hill Giant to Troll Ascetic (hexproof: only against opponents); only creatures you control were offered`, e.attachedTo === B && !seen.includes(theirs), { on: e.attachedTo && e.attachedTo.def.name, seen: seen.map(o => ref(g, o)) });
  // a spell on the stack: no equip (sorcery speed)
  t.stack.push({ kind: 'spell', g: op, obj: theirs, label: 'x', ctx: {}, resolve: () => {} });
  check(`${r.eq}: not offered while something is on the stack`, !equipOffers(g, r.eq).length && !!legal.whyNotAbility(g, e, rec));
  t.stack.pop();
}
for (const n of ['Swiftfoot Boots', 'Skullclamp', 'Bonesplitter']) {
  // the creature leaves: the Equipment stays on the battlefield, unattached (704.5n); it stops being a creature: unattached
  const { t, g, put, lands } = pod([n, 'Hill Giant', 'Black Knight', 'Song of the Dryads'], []); lands(g, BASICS, 2);
  const e = put(g, n), A = put(g, 'Hill Giant'), B = put(g, 'Black Knight');
  e.attachedTo = A; g.dirty(); g.move(A, 'graveyard'); resolveAll(t); g.sba();
  check(`${n}: its creature dies — the Equipment stays on the battlefield, attached to nothing`, e.zone === 'battlefield' && !e.attachedTo, { zone: e.zone, on: e.attachedTo && e.attachedTo.def.name });
  e.attachedTo = B; g.dirty();
  const s = put(g, 'Song of the Dryads', 'hand'); g.move(s, 'battlefield'); g._auraLand(s, { auraPick: { host: B } }); g.flush(); g.sba(); resolveAll(t);
  check(`${n}: its creature becomes a Forest land (not a creature) — it becomes unattached and stays (704.5n)`, e.zone === 'battlefield' && !e.attachedTo && !g.isCreature(B), { on: e.attachedTo && e.attachedTo.def.name, creature: g.isCreature(B) });
  // no other creature: equip is not offered, and the person is told why
  const rec = e.def.activated.find(x => /^equip\b/i.test(x.a.text || ''));
  check(`${n}: with no creature to equip, it is not activatable and the person's seat says why ("${legal.whyNotAbility(g, e, rec)}")`, !g.activatable(e, rec) && /no other creature/.test(legal.whyNotAbility(g, e, rec) || ''));
}

{ // T20 (was a tail, read by T15's counter costs): Sigil of Distinction, "Equip—Remove a charge counter from this Equipment";
  // "Equipped creature gets +1/+1 for each charge counter on this Equipment": the cost is paid from its own counters, only
  // onto a creature its controller controls, and not at all once the counters are gone
  const { t, g, op, put, lands } = pod(['Sigil of Distinction', 'Hill Giant', 'Troll Ascetic'], ['Memnite']);
  lands(g, BASICS, 2);
  const A = put(g, 'Hill Giant'), B = put(g, 'Troll Ascetic'), theirs = put(op, 'Memnite'), e = put(g, 'Sigil of Distinction');
  g.addCounter(e, 'charge', 2); g.flush();
  const rec = (e.def.activated || []).find(x => isEquipRec(x));
  check('Sigil of Distinction: equip is read (not unread)', !K.unreadOf(e.def).some(([k]) => k === 'equip'), K.unreadOf(e.def));
  const seen = []; g.pilot.chooseCreatures = (gg, c) => { seen.push(...c); return c.filter(o => o === A); };
  const p0 = g.chars(A).power; let info = rec && g.activatable(e, rec);
  check('Sigil of Distinction: equip can be activated with charge counters on it', !!info);
  if (info) { g.activate(e, rec, info); resolveAll(t); }
  check('Sigil of Distinction: equipped to Hill Giant, one charge counter removed as the cost', e.attachedTo === A && (e.counters.charge || 0) === 1, { on: e.attachedTo && e.attachedTo.def.name, c: e.counters });
  check('Sigil of Distinction: Hill Giant gets +1/+1 for the one counter left', g.chars(A).power === p0 + 1, [p0, g.chars(A).power]);
  check('Sigil of Distinction: the opponent\'s Memnite is never offered (WHO: a creature you control)', !seen.includes(theirs), seen.map(o => o.def.name));
  g.pilot.chooseCreatures = (gg, c) => c.filter(o => o === B);
  info = g.activatable(e, rec); if (info) { g.activate(e, rec, info); resolveAll(t); }
  check('Sigil of Distinction: moved to Troll Ascetic with the last counter; Hill Giant back to its own power', e.attachedTo === B && (e.counters.charge || 0) === 0 && g.chars(A).power === p0, { on: e.attachedTo && e.attachedTo.def.name, c: e.counters });
  check('Sigil of Distinction: no charge counter left, equip can\'t be activated', !g.activatable(e, rec));
}

console.log('equip: the qualifier ("Equip legendary creature", "Equip <subtype>", "Equip creature token", "Equip commander")');
for (const r of table.qualified) {
  const fitsCmd = r.fits === 'commander', fitsTok = r.fits === 'token';
  const { t, g, put, lands } = pod([r.eq, r.not, ...(fitsCmd || fitsTok ? [] : [r.fits])], []); lands(g, BASICS, 3);
  const e = put(g, r.eq), plain = put(g, r.not);
  const recs = e.def.activated.filter(x => /^equip\b/i.test(x.a.text || ''));
  const qrec = recs.find(x => { const q = K.equipQualOf(e.def, x.a.text); return q && (q.legendary || q.commander || q.token || q.subs.length); });
  const prec = recs.find(x => x !== qrec);
  check(`${r.eq}: the qualified equip (${r.qual}) is read`, !!qrec, recs.map(x => x.a.text));
  if (!qrec) continue;
  check(`${r.eq}: with only ${r.not}, the qualified equip is not activatable and is refused with a reason ("${legal.whyNotAbility(g, e, qrec)}")`, !g.activatable(e, qrec) && !!legal.whyNotAbility(g, e, qrec));
  if (prec) check(`${r.eq}: …its plain equip still is`, !!g.activatable(e, prec));
  const fit = fitsCmd ? put(g, 'Grizzly Bears', 'battlefield') : fitsTok ? g.createToken(require('../engine2/sim/cards').tokenDef({ name: 'Soldier', types: 'Creature — Soldier', pt: '1/1' }), {}) : put(g, r.fits);
  if (fit) fit.sick = false;
  const seen = []; g.pilot.chooseCreatures = (gg, c) => { seen.push(...c); return c.filter(o => o === fit); };
  const info = g.activatable(e, qrec);
  if (info) { g.activate(e, qrec, info); resolveAll(t); }
  check(`${r.eq}: the qualified equip goes onto ${fitsCmd ? 'the commander' : fitsTok ? 'a creature token' : r.fits}, and ${r.not} was never a choice`, !!info && e.attachedTo === fit && !seen.includes(plain), { info: !!info, on: e.attachedTo && e.attachedTo.def.name, seen: seen.map(o => o.def.name) });
}

console.log('equip planeswalker (T76, Luxior): onto a planeswalker you control, which then is a creature and not a planeswalker');
{
  const { t, g, op, put, lands } = pod(["Luxior, Giada's Gift", 'Jace Beleren', 'Hill Giant'], ['Chandra, Torch of Defiance']);
  lands(g, BASICS, 2);
  const jace = put(g, 'Jace Beleren'), giant = put(g, 'Hill Giant'), chandra = put(op, 'Chandra, Torch of Defiance');
  const lux = put(g, "Luxior, Giada's Gift");
  const pwRec = lux.def.activated.find(x => /^equip planeswalker/i.test(x.a.text || '')), crRec = lux.def.activated.find(x => /^equip \{3\}/i.test(x.a.text || ''));
  check('Luxior: "Equip planeswalker {1}" is read (no words:keyword:equip)', !K.unreadOf(lux.def).some(([x]) => x === 'equip'), K.unreadOf(lux.def));
  const offered = equipOffers(g, "Luxior, Giada's Gift");
  check('Luxior: both equips offered to the person on their main phase', offered.length >= 2, offered.length);
  const seen = []; g.pilot.chooseCreatures = (gg, c) => { seen.push(...c); return c.filter(o => o === jace); };
  const avail0 = g.available(), loy0 = (jace.counters || {}).loyalty || 0;
  const info = g.activatable(lux, pwRec);
  if (info) { g.activate(lux, pwRec, info); resolveAll(t); }
  check('Luxior: equip planeswalker offers only your own planeswalker (not Hill Giant, not the opponent\'s Chandra)', sameSet(seen, [jace]), seen.map(o => ref(g, o)));
  check('Luxior: attached to Jace Beleren, {1} paid', lux.attachedTo === jace && avail0 - g.available() === 1, { on: lux.attachedTo && lux.attachedTo.def.name, paid: avail0 - g.available() });
  const ch = g.chars(jace);
  check(`Luxior: Jace is a creature, +1/+1 for each counter on it (${loy0} loyalty: ${ch.power}/${ch.toughness})`, g.isCreature(jace) && ch.power === loy0 && ch.toughness === loy0, { cr: g.isCreature(jace), p: ch.power, t: ch.toughness });
  check('Luxior: chandra (the opponent\'s) is untouched', !g.isCreature(chandra) && !op.bf.some(o => o.attachedTo === chandra));
  // "Equip {3}" is a creature equip: Hill Giant and the now-creature Jace are the choices; it moves to Hill Giant
  lands(g, BASICS, 2);
  const seen2 = []; g.pilot.chooseCreatures = (gg, c) => { seen2.push(...c); return c.filter(o => o === giant); };
  const info2 = g.activatable(lux, crRec);
  if (info2) { g.activate(lux, crRec, info2); resolveAll(t); }
  check('Luxior: "Equip {3}" moves it to Hill Giant (creatures you control only)', lux.attachedTo === giant && !seen2.includes(chandra), { on: lux.attachedTo && lux.attachedTo.def.name, seen: seen2.map(o => ref(g, o)) });
  check('Luxior: Jace is a planeswalker again, not a creature', !g.isCreature(jace) && jace.zone === 'battlefield');
}

console.log('tails: equip wordings left unread (the lock gives these cards words:keyword:equip)');
for (const [card, k] of table.tails) {
  const d = defOf(card);
  check(`${card}: ${k} is unread (${(K.unreadOf(d).find(([x]) => x === k) || [])[1]})`, K.unreadOf(d).some(([x]) => x === k));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
