#!/usr/bin/env node
'use strict';
// Part test P54b: effect-level restrictions (read/restriction.js read(): e.rd). restriction:cant_activate ("its activated
// abilities can't be activated" on an Aura's host, a target, detain: pseudo-keywords no_activate / no_activate_nonmana, read
// by Table#actBanWhy) and the cost ban "Players can't pay life [or sacrifice creatures] to cast spells or activate abilities"
// (lock no_pay, Table#costBanWhy). Each row: the AI (activatable / castable) and the person's seat (legal.js whyNotAbility /
// whyNotCast, refused with the card's own words); "this turn" / "until your next turn" ending at the right time; 101.2;
// players / your opponents / you at a four-player table.
// Table: scripts/fixtures/parts/restriction_effect.json; cards: scripts/fixtures/parts/restriction_effect-cards.json (no DB).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const L = require('../engine2/live/legal');
const { makeHumanPilot } = require('../engine2/live/human');
const fx = require('./fixtures/parts/restriction_effect-cards.json').cards;
const table = require('./fixtures/parts/restriction_effect.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names, ...BASICS])].map(n => Object.assign({}, row(n), { qty: BASICS.includes(n) ? 8 : 4 })) });
const same = (o, n) => o.def.name === n || o.def.name.split(' // ')[0] === n;

function scene(names, seats) {
  const t = new Table([0, 1, 2, 3].slice(0, seats || 2).map(i => ({ deck: sim.loadDeck(deckOf(names)), name: 's' + i, pilot: sim.makePilot({ interaction: 'fire' }) })), { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 5; x.turnSeq = 5; x.turnKey = 'y5'; x.phase = 'main1'; x.you.drawnThisTurn = 1; }
  t.active = t.games[0];
  return t;
}
const put = (G, name) => {
  const ob = ['library', 'hand', 'graveyard'].map(z => G.you[z].find(x => same(x, name))).find(Boolean);
  if (!ob) throw new Error('not in deck: ' + name);
  G.move(ob, 'battlefield'); G.flush(); ob.sick = false; ob.tapped = false; G.dirty(); return ob;
};
const inHand = (G, name) => { const o = ['library', 'hand'].map(z => G.you[z].find(x => same(x, name))).find(Boolean); if (o.zone !== 'hand') { G.move(o, 'hand'); G.flush(); } return o; };
const lands = (G, n, land) => { for (let i = 0; i < n; i++) { const o = G.you.library.find(x => x.def.name === land); G.move(o, 'battlefield'); G.flush(); o.tapped = false; o.sick = false; } };
const recOf = (o, r) => r.mana ? o.def.manaAbilities[0] : (o.def.activated || [])[r.ab || 0];
// The ability can (not) be activated: the AI's activatable, and the person's whyNotAbility (mana abilities: Game#sources).
function canAct(tag, G, o, r, ok) {
  if (r.mana) {
    const has = G.sources().some(s => s.obj === o);
    check(`${tag}mana ability ${ok ? 'can' : "can't"} be activated`, has === ok);
    return;
  }
  const rec = recOf(o, r), info = G.activatable(o, rec), why = L.whyNotAbility(G, o, rec);
  check(`${tag}AI: ${ok ? 'can' : "can't"} activate ${o.def.name}`, !!info === ok, why);
  check(`${tag}person: ${ok ? 'not refused' : 'refused with the card\'s words' + (r.why ? ' "' + r.why + '"' : '')}`, ok ? !why || !/can't activate/.test(why) : !!why && (!r.why || why.includes(r.why)), why);
}

function runRow(r) {
  const tag = `[${r.v}] ${r.card}${r.note ? ' (' + r.note + ')' : ''}: `;
  if (r.how === 'who') {
    const t = scene([r.card], 4), [g] = t.games; put(g, r.card);
    const bound = t.games.map((x, i) => t.locked(x, r.kind) ? i : -1).filter(i => i >= 0);
    check(`${tag}binds seats ${r.bound.join(',')} of four`, JSON.stringify(bound) === JSON.stringify(r.bound), bound);
    return;
  }
  if (r.how === 'lure') return lureRow(r, tag);
  if (r.how === 'block_req') return blockReqRow(r, tag);
  if (r.how === 'block_req2') return blockReq2Row(r, tag);
  if (r.how === 'noblock') return noBlockRow(r, tag);
  if (r.how === 'unblk') return unblkRow(r, tag);
  if (r.how === 'suspect') return suspectRow(r, tag);
  if (r.how === 'lose') return loseRow(r, tag);
  if (r.how === 'land') return landRow(r, tag);
  if (r.how === 'untap') return untapRow(r, tag);
  if (r.how === 'hand') return handRow(r, tag);
  if (r.how === 'permit') return permitRow(r, tag);
  if (r.how === 'maxn') return maxnRow(r, tag);
  if (r.how === 'onlyby') return onlyByRow(r, tag);
  if (r.how === 'cap') return capRow(r, tag);
  if (r.how === 'crew') return crewRow(r, tag);
  if (r.how === 'attack_at') return attackAtRow(r, tag);
  if (r.how === 'noatk') return noAtkRow(r, tag);
  if (r.how === 'unb') return unbRow(r, tag);
  if (r.how === 'xblk') return xblkRow(r, tag);
  if (r.how === 'walk') return walkRow(r, tag);
  if (r.how === 'deck') return deckRow(r, tag);
  if (r.how === 'enter') return enterRow(r, tag);
  if (r.how === 'legend') return legendRow(r, tag);
  if (r.how === 'nowin') return nowinRow(r, tag);
  if (r.how === 'ctr') return ctrRow(r, tag);
  if (r.how === 'pctr') return pctrRow(r, tag);
  if (r.how === 'pw2') return pw2Row(r, tag);
  if (r.how === 'pwinst') return pwInstRow(r, tag);
  if (r.how === 'equipflash') return equipFlashRow(r, tag);
  if (r.how === 'gamegain') return gameGainRow(r, tag);
  if (r.how === 'hex') return hexRow(r, tag);
  const t = scene([r.card, r.victim, 'Prodigal Sorcerer']), [g, h] = t.games;
  if (r.how === 'aura' || r.how === 'aura_none' || r.how === 'haste') {
    const v = put(h, r.victim);
    if (r.how === 'haste') v.sick = true;
    if (r.how !== 'aura_none') {
      const au = inHand(g, r.card);
      g.move(au, 'battlefield', { attachTo: v }); g.flush(); for (const x of t.games) x.dirty(); t.crossDirty = true; t.epoch = (t.epoch || 0) + 1;
      check(`${tag}${r.card} enchants ${r.victim}`, au.zone === 'battlefield' && au.attachedTo === v, au.attachedTo && au.attachedTo.def.name);
    }
    if (r.how === 'haste') {
      t.active = h; h.phase = 'main1';
      const why = h.cantAttackWhy(v);
      check(`${tag}a haste creature under the Aura can't attack (can't beats can, 101.2)`, !!why || h.chars(v).keywords.has('cant_attack'), why);
      return;
    }
    canAct(tag, h, v, r, r.ok);
    return;
  }
  if (r.how === 'trap' || r.how === 'dovin' || r.how === 'spell') {
    const v = put(h, r.victim);
    if (r.victimMana) lands(h, r.victimMana, 'Island');
    if (r.how === 'trap') { const o = put(g, r.card); g.you.pcounters = Object.assign(g.you.pcounters || {}, { energy: 2 }); const rec = o.def.activated[0], info = g.activatable(o, rec); check(`${tag}activatable`, !!info); g.activate(o, rec, info); }
    else if (r.how === 'dovin') { const o = put(g, r.card); o.counters = Object.assign(o.counters || {}, { loyalty: 5 }); const rec = g.loyaltyOptions(o).find(x => x.loyalty === 1); check(`${tag}+1 can be activated`, !!rec); g.activateLoyalty(o, rec); }
    else { lands(g, 6, 'Island'); lands(g, 2, 'Plains'); const o = inHand(g, r.card); const info = g.castable(o, 'hand'); check(`${tag}castable`, !!info); g.cast(o, info); }
    t.settle && t.settle(); if (t.resolveStack) t.resolveStack();
    canAct(tag, h, v, Object.assign({}, r, { ab: 0 }), false);
    if (r.noAttack) check(`${tag}detained: can't attack or block`, h.chars(v).keywords.has('cant_attack') && h.chars(v).keywords.has('cant_block'));
    // durations: "this turn" ends at cleanup; "until your next turn" survives the opponent's turn and ends as the caster's begins
    v.tapped = false;
    if (r.ends === 'eot') { t.cleanup(); canAct(tag + 'next turn: ', h, v, Object.assign({}, r, { ab: 0 }), true); }
    else {
      t.cleanup(); h.endNextTurnMods();
      canAct(tag + "during the opponent's turn: ", h, v, Object.assign({}, r, { ab: 0 }), false);
      g.endNextTurnMods();
      canAct(tag + "the caster's next turn: ", h, v, Object.assign({}, r, { ab: 0 }), true);
    }
    return;
  }
  if (r.how === 'cost' || r.how === 'cost_none') {
    if (r.how === 'cost') put(h, r.card);
    const v = put(g, r.victim); lands(g, 4, 'Swamp');
    if (r.victim === 'Carrion Feeder' || r.victim === 'Viscera Seer') put(g, 'Prodigal Sorcerer');
    canAct(tag, g, v, r, r.ok);
    return;
  }
  if (r.how === 'castsac') {
    put(h, r.card); put(g, 'Prodigal Sorcerer'); lands(g, 4, 'Swamp');
    const o = inHand(g, r.victim), info = g.castable(o, 'hand'), why = L.whyNotCast(g, o, 'hand');
    check(`${tag}AI: can't cast ${r.victim} (its sacrifice can't be paid)`, !info);
    check(`${tag}person: refused with "${r.why}"`, !!why && why.includes(r.why), why);
  }
}

// P54c lures (509.1c; pseudo-keywords lure_all / lure_one, Table#lures): the AI's blocks are moved onto the lured attacker
// (Table#declareBlocks) and the person's are refused with the card's words (driver.js reads Table#lures); "this turn" ends at
// cleanup, a static lure ends when its Aura / Equipment leaves.
function lureRow(r, tag) {
  const blockers = ['Llanowar Elves', 'Prodigal Sorcerer'];
  const t = scene([r.card, r.att || r.card, 'Craw Wurm', ...blockers]), [g, h] = t.games;
  for (const b of blockers) put(h, b);
  const att = put(g, r.att || r.card);
  let src = null;
  if (r.src === 'aura' || r.src === 'equip') { src = inHand(g, r.card); g.move(src, 'battlefield', { attachTo: att }); g.flush(); if (src.attachedTo !== att) src.attachedTo = att; for (const x of t.games) x.dirty(); t.crossDirty = true; t.epoch = (t.epoch || 0) + 1; }
  else if (r.src === 'spell') { lands(g, 6, 'Forest'); lands(g, 2, 'Plains'); const o = inHand(g, r.card), info = g.castable(o, 'hand'); check(`${tag}castable`, !!info); g.cast(o, info); t.settle && t.settle(); if (t.resolveStack) t.resolveStack(); }
  else if (r.src === 'act') { lands(g, 6, 'Forest'); const rec = att.def.activated[0], info = g.activatable(att, rec); check(`${tag}activatable`, !!info); g.activate(att, rec, info); t.settle && t.settle(); if (t.resolveStack) t.resolveStack(); }
  const L1 = t.lures(att);
  check(`${tag}${att.def.name} is lured (${r.lure})`, L1.some(x => x.x.lure === r.lure), L1);
  check(`${tag}person: a refused block names "${r.why || r.card}"`, L1.some(x => x.text.includes(r.why || r.card)), L1.map(x => x.text));
  const blocks = () => { for (const b of h.bf) { b.blocking = null; b.blockingAtts = null; } const out = t.declareBlocks(g, new Map([[att, g.opps.find(p => p.game === h)]])); const x = out.get(att); return x ? x.blockers.map(b => b.def.name).sort() : []; };
  const got = blocks();
  if (r.lure === 'all') check(`${tag}AI: every creature able to block it does`, JSON.stringify(got) === JSON.stringify(blockers.slice().sort()), got);
  else check(`${tag}AI: at least one creature blocks it`, got.length >= 1, got);
  // the lure ends: cleanup ("this turn"), or its Aura / Equipment leaves
  if (r.src === 'aura' || r.src === 'equip') { g.move(src, 'graveyard'); g.flush(); for (const x of t.games) x.dirty(); t.crossDirty = true; t.epoch = (t.epoch || 0) + 1; }
  else if (r.src === 'spell' || r.src === 'act') t.cleanup();
  if (r.src !== 'self') check(`${tag}${r.src === 'spell' || r.src === 'act' ? 'next turn' : 'after it leaves'}: no lure`, !t.lures(att).length, t.lures(att));
}

// P54e restriction:must_block, one attacker named (509.1c): "Target creature blocks this creature this turn if able" (an
// activation: Torchling; the card's own name: Sisters of Stone Death), "… blocks it this combat if able" in an attack trigger
// (Impetuous Devils, Fighter Class: the attacking creature), after a spell's first target (Monstrous Step: 'prev'), "you may
// have target creature block it" (Giant Ambush Beetle). Three seats: only the targeted creature of the defending seat is bound.
// The AI's declaration puts it on that attacker; the person's refusal names the card; cleanup ends it; can't beats can.
function blockReqRow(r, tag) {
  const blockers = ['Llanowar Elves', 'Prodigal Sorcerer'];
  const t = scene([r.card, r.att || r.card, 'Craw Wurm', ...blockers], 3), [g, h, k] = t.games;
  for (const b of blockers) { put(h, b); put(k, b); }
  const att = r.src === 'spell' ? put(g, r.att) : r.src === 'etb' ? null : put(g, r.att || r.card);
  const go = () => { t.settle && t.settle(); if (t.resolveStack) t.resolveStack(); };
  if (r.src === 'act') { lands(g, 6, 'Forest'); lands(g, 4, 'Mountain'); const rec = att.def.activated[r.ab || 0], info = g.activatable(att, rec); check(`${tag}activatable`, !!info); g.activate(att, rec, info); go(); }
  else if (r.src === 'attack' || r.src === 'attack_eq') { if (r.src === 'attack_eq') { const q = inHand(g, r.card); g.move(q, 'battlefield', { attachTo: att }); g.flush(); if (q.attachedTo !== att) q.attachedTo = att; } else if (r.att) put(g, r.card); att.attacking = true; att.defending = { turn: t.turnId(), game: h }; g.emit('attack', { obj: att, opp: g.opps.find(p => p.game === h) }); g.flush(); go(); }
  else if (r.src === 'spell') { lands(g, 6, 'Forest'); lands(g, 2, 'Plains'); const o = inHand(g, r.card), info = g.castable(o, 'hand'); check(`${tag}castable`, !!info); g.cast(o, info); go(); }
  if (r.src === 'land') { lands(g, 1, 'Forest'); go(); }
  let a = att;
  if (r.src === 'etb') { lands(g, 3, 'Forest'); lands(g, 3, 'Swamp'); lands(g, 3, 'Mountain'); const o = inHand(g, r.card), info = g.castable(o, 'hand'); check(`${tag}castable`, !!info); g.cast(o, info); go(); a = g.bf.find(x => same(x, r.card)); }
  if (process.env.DBG) console.log(g.log.slice(-(+process.env.DBG||14)).map(x => typeof x === 'string' ? x : JSON.stringify(x)).join('\n'), [...g.skips]);
  check(`${tag}no gap recorded`, ![...g.skips.values()].some(v => [...v].some(x => /restriction/.test(x))), [...g.skips]);
  if (!a) { check(`${tag}attacker there`, false); return; }
  a.attacking = true;
  const bound = t.games.map(x => x.bf.filter(b => t.blockReqs(x, b).some(q => q.a === a)));
  check(`${tag}WHO: one creature of the defending seat 1 must block ${a.def.name}, none of seat 2's or seat 0's`, bound[1].length === 1 && !bound[2].length && !bound[0].length, bound.map(x => x.map(b => b.def.name)));
  if (!bound[1].length) return;
  const b = bound[1][0];
  check(`${tag}person: a refused block names "${r.card}"`, t.blockReqs(h, b)[0].src === (r.card.split(' // ')[0]), t.blockReqs(h, b));
  const blocks = () => { for (const x of h.bf) { x.blocking = null; x.blockingAtts = null; } const out = t.declareBlocks(g, new Map([[a, g.opps.find(p => p.game === h)]])); const x = out.get(a); return x ? x.blockers : []; };
  check(`${tag}AI: ${b.def.name} blocks ${a.def.name}`, blocks().includes(b), blocks().map(x => x.def.name));
  // 101.2: a "can't block" beats the requirement
  h.addMod(b, { kw: 'cant_block', until: 'eot' }); h.dirty(); t.crossDirty = true;
  check(`${tag}can't beats can: with "can't block" it does not block`, !blocks().includes(b));
  b.mods = b.mods.filter(m => m.kw !== 'cant_block'); h.dirty();
  t.cleanup();
  check(`${tag}"this turn": no requirement after cleanup`, !t.blockReqs(h, b).length, t.blockReqs(h, b));
}

// P54i restriction:must_block, two targets in one effect: "Target creature blocks target creature this turn if able" (Hunt Down
// as a sorcery, Rimehorn Aurochs as an activation paid with snow mana). The AI aims an opponent's creature at its own attacker;
// the person's seat picks both (the person is asked twice; the first pick must block the second). Four seats: only the chosen
// blocker is bound, no creature of the caster's or the other seats; an illegal target on resolution does nothing; cleanup ends it.
function blockReq2Row(r, tag) {
  const blockers = ['Llanowar Elves', 'Prodigal Sorcerer'];
  const t = scene([r.card, 'Craw Wurm', 'Snow-Covered Forest', ...blockers], 4), [g, h, k, l] = t.games;
  const human = r.seat === 'person';
  for (const b of blockers) { put(h, b); }
  put(k, 'Llanowar Elves'); put(l, 'Prodigal Sorcerer');
  const wurm = put(g, 'Craw Wurm');
  const want = h.bf.find(x => same(x, 'Prodigal Sorcerer'));
  const asked = [];
  if (human) { g.pilot = makeHumanPilot({ yesno: () => true, priority: () => null, choose: q => { asked.push(q.text); return q.cands.includes(want) ? [want] : q.cands.includes(wurm) ? [wurm] : []; } }); g.isHuman = true; }
  const go = () => { t.settle && t.settle(); if (t.resolveStack) t.resolveStack(); };
  let src;
  if (r.src === 'act') { src = put(g, r.card); for (let i = 0; i < 3; i++) lands(g, 1, 'Snow-Covered Forest'); const rec = src.def.activated[r.ab || 0], info = g.activatable(src, rec); check(`${tag}activatable with snow mana`, !!info, L.whyNotAbility(g, src, rec)); if (!info) return; g.activate(src, rec, info); }
  else { lands(g, 2, 'Forest'); const o = inHand(g, r.card), info = g.castable(o, 'hand'); check(`${tag}castable`, !!info); if (!info) return; g.cast(o, info); }
  if (r.gone) { want.zone === 'battlefield' && h.move(want, 'graveyard'); h.flush(); }
  go();
  check(`${tag}no gap recorded`, ![...g.skips.values()].some(v => [...v].some(x => /restriction|block requirement/.test(x))), [...g.skips]);
  const bound = t.games.map(x => x.bf.filter(b => t.blockReqs(x, b).length || (b.mods || []).some(m => m.blockReq)));
  if (r.gone) { check(`${tag}a target gone on resolution: nobody is bound`, bound.every(x => !x.length), bound.map(x => x.map(b => b.def.name))); return; }
  const n = bound.reduce((s, x) => s + x.length, 0);
  check(`${tag}WHO: exactly one creature of an opponent is bound, none of the caster's`, n === 1 && !bound[0].length, bound.map(x => x.map(b => b.def.name)));
  const si = bound.findIndex(x => x.length); if (si < 1) return;
  const d = t.games[si], b = bound[si][0], m = (b.mods || []).find(x => x.blockReq);
  if (human) check(`${tag}person: chose the blocker and the attacker (${asked.length} questions)`, b === want && m.att === wurm, asked);
  check(`${tag}the second target is the caster's creature`, m.att && m.att.home === undefined ? g.bf.includes(m.att) : g.bf.includes(m.att), m.att && m.att.def.name);
  const a = m.att; a.attacking = true;
  check(`${tag}person: a refused block names "${r.card}"`, t.blockReqs(d, b)[0] && t.blockReqs(d, b)[0].src === r.card, t.blockReqs(d, b));
  const blocks = () => { for (const x of d.bf) { x.blocking = null; x.blockingAtts = null; } const out = t.declareBlocks(g, new Map([[a, g.opps.find(p => p.game === d)]])); const x = out.get(a); return x ? x.blockers : []; };
  check(`${tag}AI: ${b.def.name} blocks ${a.def.name}`, blocks().includes(b), blocks().map(x => x.def.name));
  d.addMod(b, { kw: 'cant_block', until: 'eot' }); d.dirty(); t.crossDirty = true;
  check(`${tag}can't beats can: with "can't block" it does not block`, !blocks().includes(b));
  b.mods = b.mods.filter(x => x.kw !== 'cant_block'); d.dirty();
  t.cleanup();
  check(`${tag}"this turn": no requirement after cleanup`, !t.blockReqs(d, b).length, t.blockReqs(d, b));
}

// P54i restriction:cant_block, the lock "<creatures> can't block creatures you control" (Bower Passage, Heat Wave's blue line,
// Storm, Windrider): four seats. Seat 1's creatures in r.cant can't block seat 0's attacker (the AI does not declare them, the
// person is refused naming the card), those in r.can can; the same creatures may still block seat 2's attacker (only "creatures
// YOU control"); a lure on the attacker does not make them block (101.2); with the card gone they can block again.
function noBlockRow(r, tag) {
  const t = scene([r.card, 'Craw Wurm', ...r.cant, ...r.can], 4), [g, h, k] = t.games;
  const src = put(g, r.card), att = put(g, 'Craw Wurm'), other = put(k, 'Craw Wurm');
  const cant = r.cant.map(n => put(h, n)), can = r.can.map(n => put(h, n));
  for (const x of t.games) x.dirty(); t.crossDirty = true; t.epoch = (t.epoch || 0) + 1;
  for (const b of cant) {
    check(`${tag}AI: ${b.def.name} can't block ${r.card}'s controller's attacker`, !t.canBlock(h, b, g, att));
    const why = t.cantBlockWhy(h, b, g, att);
    check(`${tag}person: refused with the card's words`, why.includes(r.card) && why.includes("can't"), why);
    check(`${tag}WHO: ${b.def.name} may still block seat 2's attacker`, t.canBlock(h, b, k, other));
  }
  for (const b of can) check(`${tag}${b.def.name} (not named) can block`, t.canBlock(h, b, g, att), t.cantBlockWhy(h, b, g, att));
  check(`${tag}the card's controller's own creatures are not bound`, !t.noBlockYours(g, att, k));
  att.attacking = true; g.addMod(att, { kw: 'lure_all', until: 'eot', src: 'test' }); g.dirty(); t.crossDirty = true;
  const out = t.declareBlocks(g, new Map([[att, g.opps.find(p => p.game === h)]])), bl = (out.get(att) || { blockers: [] }).blockers;
  check(`${tag}can't beats can: a lure does not make ${cant.map(b => b.def.name).join(', ')} block`, !cant.some(b => bl.includes(b)), bl.map(b => b.def.name));
  g.move(src, 'graveyard'); g.flush(); for (const x of t.games) x.dirty(); t.crossDirty = true; t.epoch = (t.epoch || 0) + 1;
  check(`${tag}with ${r.card} gone they can block`, cant.every(b => t.canBlock(h, b, g, att)));
}

// P54e: suspect filed as menace + cant_block (the restriction half read 'by' the grant's suspect form): the creature is
// suspected, has menace and can't block (Table#canBlock), on the right seat (three seats: Nelly Borca suspects another's).
function suspectRow(r, tag) {
  const t = scene([r.card, 'Craw Wurm', 'Llanowar Elves'], 3), [g, h, k] = t.games;
  const mine = put(g, 'Craw Wurm'), theirs = put(h, 'Llanowar Elves'), third = put(k, 'Llanowar Elves');
  const go = () => { t.settle && t.settle(); if (t.resolveStack) t.resolveStack(); };
  let src;
  if (r.src === 'attack') { src = put(g, r.card); src.attacking = true; g.emit('attack', { obj: src, opp: g.opps.find(p => p.game === h) }); g.flush(); go(); }
  else { lands(g, 3, 'Forest'); lands(g, 3, 'Swamp'); lands(g, 3, 'Mountain'); lands(g, 3, 'Island'); lands(g, 3, 'Plains'); const o = inHand(g, r.card), info = g.castable(o, 'hand'); check(`${tag}castable`, !!info); g.cast(o, info); go(); src = g.bf.find(x => same(x, r.card)); }
  const want = r.who === 'self' ? src : r.who === 'mine' ? mine : r.who === 'one' ? [mine, theirs, third, src].find(x => x && x.suspected) : theirs;
  check(`${tag}no gap recorded`, ![...g.skips.values()].some(v => [...v].some(x => /restriction|suspect(?!ed creatures)/.test(x))), [...g.skips].map(([n, v]) => n + ': ' + [...v].join('; ')));
  const sus = [mine, theirs, third, src].filter((x, i, a) => x && a.indexOf(x) === i && x.suspected).map(x => x.def.name);
  check(`${tag}WHO: only ${want && want.def.name} is suspected`, want && want.suspected && sus.length === 1, sus);
  if (!want || !want.suspected) return;
  const wg = want.home || t.games.find(x => x.bf.includes(want)), og = t.games.find(x => x !== wg);
  const foe = put(og, 'Craw Wurm'); foe.attacking = true;
  check(`${tag}it has menace`, wg.chars(want).keywords.has('menace'));
  check(`${tag}it can't block (refused: "${t.cantBlockWhy(wg, want, og, foe).trim()}")`, !t.canBlock(wg, want, og, foe));
  t.cleanup();
  check(`${tag}still suspected after the turn ends`, want.suspected && !t.canBlock(wg, want, og, foe));
}

// P54e restriction:cant_be_blocked, wordings the data kept only the tail of: "can't be blocked by artifact creatures / by
// creatures with power 2 or less" (the ability's words, blim:), "<it> can't be blocked this combat" in an attack trigger
// (unblockable until cleanup), and a landwalk filed as a restriction (read by the keyword: blocked only while the defender
// controls that land). Each blocker in r.blk: can it block (r.can)? The person's refusal reason is Table#cantBlockWhy.
function unblkRow(r, tag) {
  const t = scene([r.card, ...r.blk, ...(r.lands || []), ...(r.other ? [r.other] : [])], 3), [g, h, k] = t.games;
  const bs = r.blk.map(n => put(h, n));
  for (const l of r.lands || []) put(h, l);
  const att = put(g, r.card); att.attacking = true; att.defending = { turn: t.turnId(), game: h };
  if (r.src === 'attack') {
    const other = r.other ? put(g, r.other) : null;
    if (other) { other.attacking = true; other.defending = { turn: t.turnId(), game: k }; }
    g.combat = { declared: [att].concat(other ? [other] : []), attackers: [att].concat(other ? [other] : []), index: 0 }; g.attackPlan = new Map([[att, g.opps.find(p => p.game === h)]].concat(other ? [[other, g.opps.find(p => p.game === k)]] : []));
    g.emit('attack', { obj: att, opp: g.opps.find(p => p.game === h) }); if (other) g.emit('attack', { obj: other, opp: g.opps.find(p => p.game === k) }); g.flush(); t.settle && t.settle(); if (t.resolveStack) t.resolveStack();
  }
  for (const x of t.games) x.dirty(); t.crossDirty = true;
  check(`${tag}no gap recorded`, ![...g.skips.values()].some(v => [...v].some(x => /restriction|block/.test(x))), [...g.skips].map(([n, v]) => n + ': ' + [...v].join('; ')));
  bs.forEach((b, i) => { const ok = t.canBlock(h, b, g, att); check(`${tag}${b.def.name} ${r.can[i] ? 'can' : "can't"} block ${att.def.name}${r.can[i] ? '' : ' (refused:' + t.cantBlockWhy(h, b, g, att) + ')'}`, ok === r.can[i] && (r.can[i] || !!t.cantBlockWhy(h, b, g, att))); });
  if (r.src === 'attack') { g.combat = null; t.cleanup(); for (const x of t.games) x.dirty(); t.crossDirty = true; const again = r.after !== false; check(`${tag}"this combat": after cleanup ${bs[0].def.name} ${again ? 'can block it again' : "still can't (" + t.cantBlockWhy(h, bs[0], g, att).trim() + ')'}`, t.canBlock(h, bs[0], g, att) === again); }
}

// P54g restriction:blocked_only_by with a blocker filter (blim:only:<spec> / blim:no:<spec>, read/restriction.js blockerSpec):
// "can't be blocked except by Slivers / black creatures / legendary creatures / creatures with defender / artifact creatures
// and/or red creatures", "can't be blocked by Humans / Vampires or Zombies / creatures with defender / creatures the monarch
// controls". Source: the attacker's own line (self), a lord (static), an Aura / Equipment, an activation or a spell (this
// turn: gone after cleanup). WHO: seat 2's copy of the attacker is not touched (unless the line is its own). The person's
// refusal is Table#cantBlockWhy with the card's words (r.why).
function onlyByRow(r, tag) {
  const an = r.att || r.card, t = scene([r.card, an, ...r.blk, ...(r.hand || [])], 3), [g, h, k] = t.games;
  const dirty = () => { for (const x of t.games) x.dirty(); t.crossDirty = true; t.epoch = (t.epoch || 0) + 1; };
  lands(g, 3, 'Mountain'); lands(g, 2, 'Island'); lands(g, 2, 'Swamp');
  const bs = r.blk.map(n => put(h, n));
  const att = put(g, an), theirs = put(k, an);
  if (r.monarch) { for (const x of t.games) x.you.monarch = false; h.you.monarch = true; }   // after the Admiral's own 'you become the monarch'
  for (const n of r.hand || []) inHand(g, n);
  att.attacking = true; att.defending = { turn: t.turnId(), game: h };
  let src = r.src === 'self' ? att : null;
  const go = () => { t.settle && t.settle(); if (t.resolveStack) t.resolveStack(); };
  if (r.src === 'static') src = put(g, r.card);
  if (r.src === 'aura' || r.src === 'equip') { src = inHand(g, r.card); g.move(src, 'battlefield', { attachTo: att }); g.flush(); if (src.attachedTo !== att) src.attachedTo = att; }
  dirty();
  if (r.src === 'act' || r.src === 'spell') {
    check(`${tag}before: ${bs[0].def.name} can block ${an}`, t.canBlock(h, bs[0], g, att));
    if (r.src === 'act') { src = src || (r.card === an ? att : put(g, r.card)); const rec = src.def.activated[r.ab || 0], info = g.activatable(src, rec); check(`${tag}activatable`, !!info, L.whyNotAbility(g, src, rec)); if (!info) return; g.activate(src, rec, Object.assign({}, info, { aim: att })); }
    else { const sp = inHand(g, r.card), info = g.castable(sp, 'hand'); check(`${tag}castable`, !!info, L.whyNotCast ? L.whyNotCast(g, sp) : ''); if (!info) return; g.cast(sp, info, { aim: att }); }
    go(); dirty();
  }
  check(`${tag}no gap recorded`, ![...g.skips.values()].some(v => [...v].some(x => /restriction|block/.test(x))), [...g.skips].map(([n, v]) => n + ': ' + [...v].join('; ')));
  bs.forEach((b, i) => { const ok = t.canBlock(h, b, g, att), why = t.cantBlockWhy(h, b, g, att); check(`${tag}AI and person: ${b.def.name} ${r.can[i] ? 'can' : "can't"} block ${an}${r.can[i] ? '' : ' (refused:' + why + ')'}`, ok === r.can[i] && (r.can[i] || (!!why && (!r.why || why.includes(r.why)))), why); });
  const b0 = bs[r.can.indexOf(false)];
  if (!b0) return;
  const tb = t.canBlock(h, b0, k, theirs);
  check(`${tag}WHO: ${b0.def.name} ${r.src === 'self' || r.all ? "can't block seat 2's " + an + ' either (' + (r.all ? 'the line names every one' : 'its own line') + ')' : "can block seat 2's " + an}`, r.src === 'self' || r.all ? !tb : tb);
  if (r.src === 'act' || r.src === 'spell') { t.cleanup(); dirty(); check(`${tag}"this turn": after cleanup ${b0.def.name} can block it again`, t.canBlock(h, b0, g, att)); }
  else if (r.src !== 'self') { g.move(src, 'graveyard'); g.flush(); dirty(); check(`${tag}gone when ${r.card} leaves`, t.canBlock(h, b0, g, att)); }
}

// P54g restriction:cant_attack attack caps (lock attack_cap / one_attacker): "No more than two creatures can attack you each
// combat" (Crawlspace: only creatures attacking its controller count; the AI sends the rest at another player), "No more than
// two creatures can attack each combat" (Caverns of Despair: every player, its controller too), "No more than one creature can
// attack each combat" (Silent Arbiter). Four seats; the person is refused with the card's name; gone when the card leaves.
function capRow(r, tag) {
  const ns = ['Llanowar Elves', 'Craw Wurm', 'Savannah Lions', 'Serra Angel'], t = scene([r.card, ...ns], 4), [g, h, k] = t.games;
  const dirty = () => { for (const x of t.games) x.dirty(); t.crossDirty = true; t.epoch = (t.epoch || 0) + 1; };
  const src = put(h, r.card), atts = ns.map(n => put(g, n)), mine = ns.slice(0, 3).map(n => put(h, n));
  dirty();
  const oppOf = (x, y) => x.opps.find(p => p.game === y);
  const planAt = (x, list, y) => new Map(list.map(o => [o, oppOf(x, y)]));
  const why = t.attackCapWhy(g, planAt(g, atts, h));
  check(`${tag}person: four attackers at seat 1 refused with the card's name`, !!why && why.includes(r.card), why);
  check(`${tag}person: ${r.n} attackers at seat 1 allowed`, !t.attackCapWhy(g, planAt(g, atts.slice(0, r.n), h)));
  g.attackPlan = planAt(g, atts, h); g.walkerPlan = new Map();
  const kept = t.capAttackers(g, atts), atH = kept.filter(o => g.attackPlan.get(o) && g.attackPlan.get(o).game === h);
  check(`${tag}AI: at most ${r.n} attack seat 1`, atH.length <= r.n, atH.map(o => o.def.name));
  if (r.atYou) check(`${tag}AI: the rest attack another player (WHO: only attacks at its controller count)`, kept.length === atts.length && kept.length - atH.length === atts.length - r.n, kept.map(o => o.def.name + '>' + g.attackPlan.get(o).game.name));
  else check(`${tag}AI: at most ${r.n} attack in all (every player)`, kept.length <= r.n, kept.length);
  const own = t.attackCapWhy(h, planAt(h, mine, g));
  check(`${tag}WHO: its controller's three attackers ${r.atYou ? 'are not capped' : 'are capped too'}`, r.atYou ? !own : !!own, own);
  if (r.atYou) check(`${tag}WHO: four attackers at seat 2 are not capped`, !t.attackCapWhy(g, planAt(g, atts, k)));
  h.move(src, 'graveyard'); h.flush(); dirty();
  check(`${tag}gone when ${r.card} leaves`, !t.attackCapWhy(g, planAt(g, atts, h)), t.attackCapWhy(g, planAt(g, atts, h)));
}

// P54g restriction:cant_attack_or_block "can't attack, block, or crew Vehicles" (Revoke Privileges, Intercessor's Arrest, Bound
// in Gold: cant_crew, Game#crew / crewPower, so neither the AI nor the person's crew action can use it) and "can't attack, block,
// or transform" (Bound by Moonsilver: cant_transform, Game#transform). WHO: the same creature on the same seat without the Aura
// is untouched. Gone when the Aura leaves.
function crewRow(r, tag) {
  const t = scene([r.card, r.victim, 'Smuggler\'s Copter', 'Llanowar Elves'], 3), [g, h] = t.games;
  const dirty = () => { for (const x of t.games) x.dirty(); t.crossDirty = true; t.epoch = (t.epoch || 0) + 1; };
  const v = put(h, r.victim), twin = put(h, r.victim), cop = put(h, 'Smuggler\'s Copter'), foe = put(g, 'Llanowar Elves');
  foe.attacking = true; foe.defending = { turn: t.turnId(), game: h };
  const au = inHand(g, r.card); g.move(au, 'battlefield', { attachTo: v }); g.flush(); if (au.attachedTo !== v) au.attachedTo = v; dirty();
  check(`${tag}no gap recorded`, ![...g.skips.values(), ...h.skips.values()].some(x => [...x].some(y => /restriction/.test(y))), [...g.skips, ...h.skips]);
  check(`${tag}AI and person: it can't attack`, !!h.cantAttackWhy(v), h.cantAttackWhy(v));
  check(`${tag}it can't block (refused${t.cantBlockWhy(h, v, g, foe)})`, !t.canBlock(h, v, g, foe) && !!t.cantBlockWhy(h, v, g, foe));
  check(`${tag}WHO: the other ${r.victim} may attack`, !h.cantAttackWhy(twin), h.cantAttackWhy(twin));
  if (r.what === 'crew') {
    check(`${tag}it crews with no power (the person's crew action and the AI's crew count it out)`, h.crewPower(v) === 0 && h.crewPower(twin) > 0, [h.crewPower(v), h.crewPower(twin)]);
    check(`${tag}can't crew: Game#crew refuses it`, h.crew(cop, [v]) === false && !v.tapped);
    check(`${tag}WHO: the other ${r.victim} crews`, h.crew(cop, [twin]) === true);
  } else {
    check(`${tag}can't transform`, h.transform(v) === false && !v.frontDef, v.def.name);
    check(`${tag}WHO: the other ${r.victim} transforms`, h.transform(twin) === true, twin.def.name);
  }
  g.move(au, 'graveyard'); g.flush(); dirty();
  check(`${tag}gone when ${r.card} leaves`, !h.cantAttackWhy(v) && (r.what === 'crew' ? h.crewPower(v) > 0 : true), h.cantAttackWhy(v));
}

// P54g restriction:must_attack ONE player (o.attackAt, Game#attackAtNow): "This creature attacks that player this combat if
// able" after "choose an opponent at random" (Raving Dead, Knight Rampager, Ruhan, Ursine Monstrosity) and "Target creature an
// opponent controls attacks you this turn if able" (Alluring Siren). Four seats: the AI's declaration sends it at that player
// (Game#forceGoaded); the person's must name that player (driver refusal, the card's name). "this combat" ends with the next
// combat, "this turn" at cleanup; "can't attack" beats the requirement (101.2).
function attackAtRow(r, tag) {
  const t = scene([r.card, r.victim || r.card, 'Llanowar Elves'], 4), [g, h] = t.games;
  const dirty = () => { for (const x of t.games) x.dirty(); t.crossDirty = true; t.epoch = (t.epoch || 0) + 1; };
  const go = () => { t.settle && t.settle(); if (t.resolveStack) t.resolveStack(); };
  let o, cg;
  if (r.src === 'combat') {
    o = put(g, r.card); cg = g; t.active = g; g.phase = 'combat'; g.combatsBegun = 1;
    g.emit('begin_combat'); g.flush(); go(); dirty();
  } else {
    lands(g, 2, 'Island'); const s0 = put(g, r.card); o = put(h, r.victim); cg = h;
    const rec = s0.def.activated[0], info = g.activatable(s0, rec); check(`${tag}activatable`, !!info, L.whyNotAbility(g, s0, rec)); if (!info) return;
    g.activate(s0, rec, Object.assign({}, info, { aim: o })); go(); dirty();
  }
  check(`${tag}no gap recorded`, ![...g.skips.values()].some(v => [...v].some(x => /restriction|attack/.test(x))), [...g.skips]);
  const at = cg.attackAtNow(o);
  check(`${tag}it must attack one player${r.src === 'combat' ? ' (an opponent at random)' : ' (you: the Siren\'s controller)'}`, !!at && at.game !== cg && (r.src === 'combat' || at.game === g), at && at.game.name);
  if (!at) return;
  check(`${tag}the requirement names its source (the person's refusal: "${o.attackAt.by}")`, o.attackAt.by === (r.src === 'combat' ? r.card : r.card));
  check(`${tag}AI and person: it must attack (Game#mustAttackNow)`, cg.mustAttackNow(o));
  cg.attackPlan = new Map(); cg.walkerPlan = new Map();
  const out = cg.forceGoaded([]);
  check(`${tag}AI: declared, at ${at.game.name}`, out.includes(o) && cg.attackPlan.get(o) && cg.attackPlan.get(o).game === at.game, cg.attackPlan.get(o) && cg.attackPlan.get(o).game.name);
  const other = t.games.filter(x => x !== cg && x !== at.game)[0], elf = put(other, 'Llanowar Elves');
  check(`${tag}WHO: another seat's creature has no requirement`, !other.attackAtNow(elf));
  cg.addMod(o, { kw: 'cant_attack', until: 'eot' }); cg.dirty();
  cg.attackPlan = new Map(); check(`${tag}101.2: "can't attack" beats it (not declared)`, !cg.forceGoaded([]).includes(o));
  o.mods = (o.mods || []).filter(m => m.kw !== 'cant_attack'); cg.dirty();
  if (r.src === 'combat') { cg.combatsBegun = 2; check(`${tag}"this combat": no requirement in the next combat`, !cg.attackAtNow(o)); cg.combatsBegun = 1; }
  t.cleanup(); t.turnSeq = (t.turnSeq || 0) + 1; for (const x of t.games) { x.turnKey = 'y6'; x.turn = 6; } dirty();
  const k0 = o.attackAt.key; o.attackAt.key = k0;   // the mod keeps its turn
  check(`${tag}a later turn: no requirement`, !(() => { const T = t, real = T.turnId; T.turnId = () => 'later'; try { return cg.attackAtNow(o); } finally { T.turnId = real; } })());
}

// P54d restriction:loses_abilities (named keywords): a static's "loses flying" (Equipment / Aura host, "creatures your opponents
// control lose X and can't have or gain X": pseudo-keyword lose:<kw>, removed after every gain in Game#chars, so a later grant
// does not bring it back: can't beats can, 101.2) and a resolved "<it> loses <kw> until end of turn" (mod loseKw, ends at
// cleanup / the caster's next turn). Four seats: "your opponents" binds the three others, not the controller.
function loseRow(r, tag) {
  const t = scene([r.card, ...r.victims, 'Serra Angel'], r.seats || 2), [g, h] = t.games;
  const vs = r.victims.map((n, i) => put(r.mine && r.mine[i] ? g : t.games[r.on ? r.on[i] : 1], n));
  const dirty = () => { for (const x of t.games) x.dirty(); t.crossDirty = true; t.epoch = (t.epoch || 0) + 1; };
  const seatOf = v => v.home || t.games.find(x => x.bf.includes(v)) || h;
  const has = (v, kw) => seatOf(v).chars(v).keywords.has(kw);
  // T18: r.protFrom: a card (in seat 0's deck) the victims' protection stops; "loses protection" lets it through (table.js protTexts)
  const pf = r.protFrom && g.you.library.find(x => x.def.name === r.protFrom), prot = v => require('../engine2/sim/table').protectedFrom(seatOf(v), v, pf);
  for (const [i, v] of vs.entries()) check(`${tag}${v.def.name} has ${r.kw} before`, pf ? prot(v) : has(v, r.kw));
  let src = null;
  if (r.src === 'attach') { src = inHand(g, r.card); g.move(src, 'battlefield', { attachTo: vs[0] }); g.flush(); if (src.attachedTo !== vs[0]) src.attachedTo = vs[0]; dirty(); }
  else if (r.src === 'static') { src = put(g, r.card); dirty(); }
  else if (r.src === 'spell') { lands(g, 6, 'Mountain'); lands(g, 2, 'Plains'); const o = inHand(g, r.card), info = g.castable(o, 'hand'); check(`${tag}castable`, !!info); g.cast(o, info); t.settle && t.settle(); if (t.resolveStack) t.resolveStack(); dirty(); }
  else if (r.src === 'act') { src = r.victims[0] === r.card ? vs[0] : put(g, r.card); lands(g, 6, 'Island'); const rec = src.def.activated[r.ab || 0], info = src.def.activated[r.ab || 0] && g.activatable(src, rec); check(`${tag}activatable`, !!info); g.activate(src, rec, info); t.settle && t.settle(); if (t.resolveStack) t.resolveStack(); dirty(); }
  if (process.env.DBG) console.log(g.log.slice(-12).map(x => typeof x === 'string' ? x : JSON.stringify(x)).join('\n'), [...g.skips]);
  for (const [i, v] of vs.entries()) { const want = r.loses[i]; if (v.zone !== 'battlefield') { check(`${tag}${v.def.name} still there`, false); continue; } check(`${tag}${v.def.name} (seat ${t.games.indexOf(seatOf(v))}) ${want ? 'loses' : 'keeps'} ${r.kw}`, (pf ? prot(v) : has(v, r.kw)) === !want); }
  if (r.regrant) { const v = vs[r.loses.indexOf(true)]; seatOf(v).addMod(v, { kw: r.kw, until: 'eot' }); dirty(); check(`${tag}a later "gains ${r.kw}" does not bring it back (can't have or gain)`, !has(v, r.kw)); v.mods = (v.mods || []).filter(m => m.kw !== r.kw); dirty(); }
  if (r.src === 'attach' || r.src === 'static') { g.move(src, 'graveyard'); g.flush(); dirty(); check(`${tag}after ${r.card} leaves: ${r.kw} is back`, has(vs[0], r.kw)); }
  else { t.cleanup(); dirty(); check(`${tag}next turn: ${r.kw} is back`, vs.every(v => v.zone !== 'battlefield' || (pf ? prot(v) : has(v, r.kw)))); }
}

// P54d restriction:cant_play_lands: "Players can't play lands" / "You can't play lands" (lock no_land) and "Target player can't
// play lands this turn" (Table landBans): Game#landPlays is 0 for a bound seat (the AI plays none; legal.js offers the person
// none, and driver.js refuses with Game#landBanWhy, the card's name); "this turn" ends at cleanup. Four seats.
function landRow(r, tag) {
  const t = scene([r.card, 'Forest'], r.src === 'static' || r.src === 'none' ? 4 : 2), [g] = t.games;
  if (r.src === 'spell' || r.src === 'act') { t.active = t.games[1]; t.games[1].phase = 'main1'; g.phase = 'main1'; }   // an instant on the opponent's turn: the ban matters this turn
  for (const x of t.games) { const o = x.you.library.find(c => c.def.name === 'Forest'); x.move(o, 'hand'); x.flush(); }
  if (r.src === 'static') put(g, r.card);
  else if (r.src === 'spell' || r.src === 'act') {
    lands(g, 5, 'Mountain'); lands(g, 2, 'Swamp');
    if (r.src === 'spell') { const o = inHand(g, r.card), info = g.castable(o, 'hand'); check(`${tag}castable`, !!info); if (info) g.cast(o, info); }
    else { const o = put(g, r.card), rec = o.def.activated[0], info = g.activatable(o, rec); check(`${tag}activatable`, !!info); if (info) g.activate(o, rec, info); }
    t.settle && t.settle(); if (t.resolveStack) t.resolveStack();
  }
  t.epoch = (t.epoch || 0) + 1;
  const bound = t.games.map((x, i) => x.landPlays() === 0 ? i : -1).filter(i => i >= 0);
  if (r.bound) check(`${tag}binds seats ${r.bound.join(',') || 'none'} of four`, JSON.stringify(bound) === JSON.stringify(r.bound), bound);
  else check(`${tag}binds exactly the target opponent (two seats)`, bound.length === 1 && bound[0] !== 0, bound);
  for (const i of bound) {
    const x = t.games[i]; if (r.src === 'static' || r.src === 'none') { t.active = x; x.phase = 'main1'; }
    if (t.active === x) { t.stack.length = 0; check(`${tag}seat ${i}: person offered no land (legal.js)`, !L.legalActions(x).some(a => a.type === 'play_land'), L.legalActions(x).filter(a => a.type === 'play_land').map(a => a.label)); }
    check(`${tag}seat ${i}: refused with the card's name`, (x.landBanWhy() || '').includes(r.card), x.landBanWhy());
  }
  if (r.src === 'none') { const x = t.games[0]; t.active = x; x.phase = 'main1'; check(`${tag}the person is offered the Forest`, L.legalActions(x).some(a => a.type === 'play_land')); }
  if (r.src !== 'static' && r.src !== 'none') { t.cleanup(); t.round = (t.round || 0) + 1; t.epoch++; check(`${tag}next turn: every seat may play a land`, t.games.every(x => x.landPlays() >= 1)); }
}

// P54d "You may choose not to untap this <permanent> during your untap step" (502.3; printed rule mayNotUntap, Game#untapStep): the
// AI keeps it tapped while a "for as long as it remains tapped" control effect would end (Vedalken Shackles, Rubinia, Hivis) and
// untaps it otherwise; the person is asked (human.js chooseKeepTapped) and their answer is what happens.
function untapRow(r, tag) {
  const t = scene([r.card, r.victim, 'Island']), [g, h] = t.games;
  const o = put(g, r.card); lands(g, 6, 'Island');
  const v = put(h, r.victim);
  // the hold itself: a control effect lasting while the card stays tapped (the gain_control part's src_tapped duration; these
  // cards' own 'for as long as ... remains tapped' is filed as an unread condition: a gain_control tail, see QUEUE TAILS)
  o.tapped = true;
  if (r.steal) g.takeControl(v, { while: () => o.zone === 'battlefield' && !!o.tapped });
  const mine = () => g.bf.some(x => x.def.name === r.victim);
  if (r.steal) check(`${tag}${r.victim} taken`, mine() && o.tapped);
  if (r.person != null) { const asked = []; g.pilot = makeHumanPilot({ yesno: q => { asked.push(q); return r.person; }, choose: () => [] }); g.untapStep(); check(`${tag}person: asked "${r.card}: ... Keep it tapped?"`, asked.length === 1 && asked[0].what === 'keep_tapped' && asked[0].text.includes(r.card), asked.map(q => q.text)); }
  else g.untapStep();
  check(`${tag}${r.keep ? 'stays tapped' : 'untaps'}`, o.tapped === !!r.keep);
  if (r.steal) { g.sba && g.sba(); check(`${tag}${r.keep ? 'still controls' : 'gives back'} ${r.victim}`, mine() === !!r.keep); }
}

// P54d "Your maximum hand size is N / reduced by N / increased by N" (402.2; printed maxHand / maxHandDelta, Game#maxHandSize): the
// latest set size, then the changes; only its controller's (the other seat keeps seven); the cleanup discard goes down to it.
function handRow(r, tag) {
  const t = scene([...r.cards, 'Island']), [g, h] = t.games;
  for (const c of r.cards) put(g, c);
  check(`${tag}maximum hand size ${r.max}`, g.maxHandSize() === r.max, g.maxHandSize());
  check(`${tag}the other seat keeps seven`, h.maxHandSize() === 7, h.maxHandSize());
  if (r.max < 10) { while (g.you.hand.length < r.max + 2) { const o = g.you.library[0]; g.move(o, 'hand'); } g.flush(); t.active = g; const n0 = g.you.hand.length; g.cleanupHand(); check(`${tag}cleanup discards down to ${r.max}`, g.you.hand.length === r.max, [n0, g.you.hand.length]); }
}

// P54f combat permissions in restriction words (other): "can attack [this turn] as though it didn't have defender" (defender_ok,
// Game#defenderMayAttack / cantAttackWhy) and "assigns combat damage equal to its toughness rather than its power"
// (by_toughness, Game#combatPower). r.on: the creature it should (r.ok) or should not apply to; r.src: 'static' (the card on
// the battlefield), 'aura' (attached to r.on), 'act' (activate r.ab of r.card, aimed at r.on), 'counter' (a counter on r.on
// meets the condition). Three seats: the other seat's creature of the same name is never touched (WHO); "this turn" ends at
// cleanup; a static ends when the card leaves; can't beats can (101.2: "can't attack" still refuses it).
function permitRow(r, tag) {
  const t = scene([r.card, r.on, 'Island'], 3), [g, h] = t.games;
  lands(g, 4, 'Forest'); lands(g, 2, 'Plains'); lands(g, 2, 'Island');
  const on = r.on === r.card ? put(g, r.card) : put(g, r.on), theirs = put(h, r.on);
  const go = () => { t.settle && t.settle(); if (t.resolveStack) t.resolveStack(); };
  let src = r.on === r.card ? on : null;
  if (r.src === 'static' && !src) src = put(g, r.card);
  if (r.src === 'aura') { src = inHand(g, r.card); g.move(src, 'battlefield', { attachTo: on }); g.flush(); if (src.attachedTo !== on) src.attachedTo = on; }
  if (r.src === 'counter' && r.ok) { on.counters = Object.assign(on.counters || {}, { '+1/+1': 1 }); }
  if (r.energy) g.you.pcounters = Object.assign(g.you.pcounters || {}, { energy: r.energy });
  for (const x of t.games) x.dirty(); t.crossDirty = true; t.epoch = (t.epoch || 0) + 1;
  const has = o => r.kw === 'defender_ok' ? !(o.home || g).cantAttackWhy(o) : (o.home || g).combatPower(o) === (o.home || g).chars(o).toughness && (o.home || g).chars(o).toughness !== (o.home || g).chars(o).power;
  if (r.src === 'act') {
    check(`${tag}before: ${r.kw === 'defender_ok' ? 'refused "it has defender"' : 'assigns its power'}`, !has(on), r.kw === 'defender_ok' ? g.cantAttackWhy(on) : g.combatPower(on));
    if (!src) src = put(g, r.card);
    const rec = src.def.activated[r.ab || 0], info = g.activatable(src, rec); check(`${tag}activatable`, !!info, L.whyNotAbility(g, src, rec));
    if (!info) return;
    g.activate(src, rec, Object.assign({}, info, r.aim ? { aim: on } : {})); go();
  }
  check(`${tag}no gap recorded`, ![...g.skips.values()].some(v => [...v].some(x => /restriction/.test(x))), [...g.skips]);
  const why = g.cantAttackWhy(on);
  if (r.kw === 'defender_ok') check(`${tag}AI and person: ${r.ok ? 'may attack' : 'refused "it has defender"'}`, r.ok ? !why : why === 'it has defender', why);
  else check(`${tag}assigns combat damage ${r.ok ? 'equal to its toughness' : 'equal to its power'}`, has(on) === !!r.ok, [g.combatPower(on), g.chars(on)]);
  if (!r.ok) return;
  check(`${tag}WHO: seat 1's ${r.on} ${r.all ? 'too (every one)' : 'is not touched'}`, has(theirs) === !!r.all, r.kw === 'defender_ok' ? h.cantAttackWhy(theirs) : h.combatPower(theirs));
  if (r.kw === 'defender_ok') { g.addMod(on, { kw: 'cant_attack', until: 'eot' }); g.dirty(); check(`${tag}can't beats can: "can't attack" still refuses it`, !!g.cantAttackWhy(on)); on.mods = on.mods.filter(m => m.kw !== 'cant_attack'); g.dirty(); }
  if (r.src === 'act') { t.cleanup(); for (const x of t.games) x.dirty(); check(`${tag}"this turn": gone after cleanup`, !has(on), r.kw === 'defender_ok' ? g.cantAttackWhy(on) : g.combatPower(on)); }
  else if (src !== on) { g.move(src, 'graveyard'); g.flush(); for (const x of t.games) x.dirty(); t.crossDirty = true; t.epoch = (t.epoch || 0) + 1; check(`${tag}gone when ${r.card} leaves`, !has(on)); }
}

// P54f "can't be blocked by more than one creature" filed as other (blim:max_n:1: Table#declareBlocks keeps one blocker, the
// person's extra blockers are refused by driver.js from the same keyword). r.src: 'self' | 'static' (r.card beside r.att) |
// 'aura' | 'equip'. Three seats: seat 1's creature of the same name is not limited (WHO); without the card, two block.
function maxnRow(r, tag) {
  const blockers = ['Llanowar Elves', 'Prodigal Sorcerer'], an = r.att || r.card;
  const t = scene([r.card, an, ...blockers], 3), [g, h, k] = t.games;
  for (const b of blockers) put(h, b);
  const att = put(g, an), theirs = put(k, an);
  let src = r.src === 'self' ? att : null;
  if (r.src === 'static') src = put(g, r.card);
  if (r.src === 'aura' || r.src === 'equip') { src = inHand(g, r.card); g.move(src, 'battlefield', { attachTo: att }); g.flush(); if (src.attachedTo !== att) src.attachedTo = att; }
  for (const x of t.games) x.dirty(); t.crossDirty = true; t.epoch = (t.epoch || 0) + 1;
  check(`${tag}no gap recorded`, ![...g.skips.values()].some(v => [...v].some(x => /restriction/.test(x))), [...g.skips]);
  const lim = o => (o.home || g).chars(o).keywords.has ? (o.home || g).chars(o).keywords.has('blim:max_n:1') : [...(o.home || g).chars(o).keywords].includes('blim:max_n:1');
  check(`${tag}${an} can't be blocked by more than one creature`, lim(att));
  if (r.src === 'self') check(`${tag}seat 2's ${an} has its own rule too`, lim(theirs)); else check(`${tag}WHO: seat 2's ${an} is not limited`, !lim(theirs));
  const blocks = () => { for (const b of h.bf) { b.blocking = null; b.blockingAtts = null; } const out = t.declareBlocks(g, new Map([[att, g.opps.find(p => p.game === h)]])); const x = out.get(att); return x ? x.blockers.length : 0; };
  check(`${tag}AI: at most one blocker`, blocks() <= 1, blocks());
  if (src !== att) { g.move(src, 'graveyard'); g.flush(); for (const x of t.games) x.dirty(); t.crossDirty = true; t.epoch = (t.epoch || 0) + 1; check(`${tag}gone when ${r.card} leaves`, !lim(att)); }
}

// P54h restriction:cant_attack "<creatures> can't attack you [or planeswalkers you control]" (lock no_attack_you, Game#lockAttackWhy):
// four seats, the card on seat 1. Each attacker of seat 0 in r.bar is barred from seat 1 (the AI's Game#mayAttackAt, and the
// person's refusal in the card's words), r.ok are not; WHO: seats 2 and 3 are not protected, and seat 1's own creature may
// attack seat 0. pw: its planeswalker too (or not). The AI's attack aimed at seat 1 goes elsewhere (fixAttackTargets). 101.2: a
// goaded creature barred from its only opponent does not attack. Gone when the card leaves.
function noAtkRow(r, tag) {
  const ns = [...new Set([...r.bar, ...r.ok])], t = scene([r.card, ...ns, 'Jace Beleren', 'Rancor'], 4), [g, h, k] = t.games;
  const dirty = () => { for (const x of t.games) x.dirty(); t.crossDirty = true; t.epoch = (t.epoch || 0) + 1; };
  const src = put(h, r.card);
  if (r.colour) src.chosenColor = r.colour;
  if (r.monarch != null) { for (const x of t.games) x.you.monarch = false; h.you.monarch = r.monarch; }
  const atts = new Map(ns.map(n => [n, put(g, n)]));
  if (r.aura) { const au = inHand(h, 'Rancor'); h.move(au, 'battlefield', { attachTo: atts.get(r.aura) }); h.flush(); if (au.attachedTo !== atts.get(r.aura)) au.attachedTo = atts.get(r.aura); }
  const jace = put(h, 'Jace Beleren'); jace.counters.loyalty = 3;
  dirty();
  const opp = y => g.opps.find(p => p.game === y);
  const gaps = [...h.skips.values()].flatMap(v => [...v].map(String)).filter(x => /restriction|no rule applies/.test(x));
  if (r.blockUnread) check(`${tag}its block half stays unread (a gap), the attack half is read`, gaps.length > 0 && gaps.every(x => /block/i.test(x)), gaps);
  else check(`${tag}no gap recorded`, !gaps.length, gaps);
  for (const n of r.bar) {
    const o = atts.get(n), why = g.lockAttackWhy(o, opp(h));
    check(`${tag}AI: ${n} can't attack seat 1`, !g.mayAttackAt(o, opp(h)));
    check(`${tag}person: ${n} refused with the card's words`, why.includes(r.card) && /can't attack you/.test(why), why);
    check(`${tag}WHO: ${n} may attack seats 2 and 3`, g.mayAttackAt(o, opp(k)) && g.mayAttackAt(o, opp(t.games[3])));
    check(`${tag}${n} ${r.pw ? "can't" : 'may'} attack seat 1's planeswalker`, g.mayAttackAt(o, opp(h), jace) === !r.pw);
    g.attackPlan = new Map([[o, opp(h)]]); g.walkerPlan = new Map();
    const kept = g.fixAttackTargets([o]);
    check(`${tag}AI: an attack aimed at seat 1 goes at another player`, kept.length === 1 && g.attackPlan.get(o).game !== h, kept.map(x => g.attackPlan.get(x).game.name));
  }
  for (const n of r.ok) check(`${tag}${n} may attack seat 1`, g.mayAttackAt(atts.get(n), opp(h)), g.lockAttackWhy(atts.get(n), opp(h)));
  if (r.bar.length) {
    const n = r.bar[0], mine = put(h, n); dirty();
    check(`${tag}WHO: seat 1's own ${n} may attack seat 0`, h.mayAttackAt(mine, h.opps.find(p => p.game === g)));
  }
  if (r.monarch) { h.you.monarch = false; dirty(); check(`${tag}not the monarch: ${r.bar[0]} may attack seat 1`, g.mayAttackAt(atts.get(r.bar[0]), opp(h))); h.you.monarch = true; dirty(); }
  h.move(src, 'graveyard'); h.flush(); dirty();
  for (const n of r.bar) check(`${tag}gone when ${r.card} leaves: ${n} may attack seat 1`, g.mayAttackAt(atts.get(n), opp(h)));
  if (r.goad) {   // 101.2 at a two-player table
    const t2 = scene([r.card, r.goad], 2), [a, b] = t2.games, s2 = put(b, r.card), o = put(a, r.goad);
    if (r.colour) s2.chosenColor = r.colour;
    o.goad = { by: b, forever: true }; for (const x of t2.games) x.dirty(); t2.epoch = (t2.epoch || 0) + 1;
    check(`${tag}101.2: goaded ${r.goad} must attack, but can't: it does not`, a.mustAttackNow(o) && !!a.cantAttackWhy(o) && !a.forceGoaded([]).includes(o), a.cantAttackWhy(o));
  }
}

// P54j as_unblocked (510.1c): "you may have this creature assign its combat damage as though it weren't blocked". r.src: self /
// aura / spell / act / grant. The AI says yes (all damage to the player it attacks, none to the blocker); the person is asked
// and a "no" sends it to the blocker; seat 2's copy is not touched (WHO); "this turn" ends at cleanup.
function unbRow(r, tag) {
  const on = r.on || r.card, t = scene([r.card, on, 'Craw Wurm', 'Hill Giant'], 3), [g, h, k] = t.games;
  lands(g, 4, 'Forest'); lands(g, 2, 'Plains'); lands(g, 2, 'Mountain');
  const att = put(g, on), theirs = put(k, on), go = () => { t.settle && t.settle(); if (t.resolveStack) t.resolveStack(); };
  const dirty = () => { for (const x of t.games) x.dirty(); t.crossDirty = true; t.epoch = (t.epoch || 0) + 1; };
  let src = on === r.card ? att : null;
  if (r.src === 'aura') { src = inHand(g, r.card); g.move(src, 'battlefield', { attachTo: att }); g.flush(); if (src.attachedTo !== att) src.attachedTo = att; }
  if (r.src === 'grant' && !src) src = put(g, r.card);
  dirty();
  if (r.srcAttacks) {   // T231 "as long as this creature is attacking" (Siege Behemoth): nothing until the source attacks
    check(`${tag}${r.card} not attacking: no permission`, !(att.home || g).chars(att).keywords.has('as_unblocked'));
    src.attacking = true; src.defending = { turn: t.turnId(), game: h }; dirty();
  }
  const has = o => (o.home || g).chars(o).keywords.has('as_unblocked');
  if (r.src === 'spell' || r.src === 'act') {
    check(`${tag}before: no permission`, !has(att));
    if (r.src === 'act') { if (r.discard) inHand(g, r.discard); const rec = src.def.activated[r.ab || 0], info = g.activatable(src, rec); check(`${tag}activatable`, !!info, L.whyNotAbility(g, src, rec)); if (!info) return; g.activate(src, rec, info); }
    else { const sp = inHand(g, r.card), info = g.castable(sp, 'hand'); check(`${tag}castable`, !!info); if (!info) return; g.cast(sp, info, {}); }
    go(); dirty();
  }
  check(`${tag}no gap recorded`, ![...g.skips.values()].some(v => [...v].some(x => /restriction/.test(x))), [...g.skips]);
  check(`${tag}has the permission`, has(att) === (r.ok !== false));
  if (r.ok === false) return;
  check(`${tag}WHO: seat 2's ${on} ${r.all ? 'too (its own line)' : 'is not touched'}`, has(theirs) === !!r.all);
  const fight = pilotAns => {
    const b = put(h, 'Craw Wurm'); b.damage = 0; att.damage = 0; att.attacking = true; att.defending = { turn: t.turnId(), game: h };
    let asked = null; if (pilotAns != null) { g.pilot = makeHumanPilot({ yesno: q => { asked = q; return pilotAns; }, choose: () => [], priority: () => null }); g.isHuman = true; }
    const thr = t.fight(g, att, { dg: h, blockers: [b] }, null); const res = { thr, bd: b.damage || 0, asked };
    h.move(b, 'graveyard'); h.flush(); g.pilot = sim.makePilot({ interaction: 'fire' }); g.isHuman = false; return res;
  };
  const p = g.combatPower(att), life0 = h.you.life; h.you.life = p; const ai = fight(null); h.you.life = life0;   // (the AI goes for the player within reach)
  check(`${tag}AI (player within reach): all ${p} damage to the player, none to the blocker`, ai.thr === p && ai.bd === 0, ai);
  if (att.zone !== 'battlefield') return;
  const no = fight(false);
  check(`${tag}person: asked, and "no" assigns it to the blocker`, !!no.asked && no.asked.what === 'as_unblocked' && no.thr === 0 && no.bd > 0, no);
  if (r.src === 'spell' || r.src === 'act') { t.cleanup(); dirty(); check(`${tag}"this turn": gone after cleanup`, !has(att)); }
  else if (src && src !== att) { g.move(src, 'graveyard'); g.flush(); dirty(); check(`${tag}gone when ${r.card} leaves`, !has(att)); }
}
// P54j extra_block / block_any filed as other ("can block an additional creature / any number of creatures this turn"):
// Table#blockCap; ends at cleanup; seat 2's creature is not touched.
function xblkRow(r, tag) {
  const on = r.on || r.card, t = scene([r.card, on, 'Craw Wurm'], 3), [g, h, k] = t.games;
  lands(g, 4, 'Plains'); lands(g, 2, 'Forest'); lands(g, 2, 'Island');
  const b = put(g, on), theirs = put(k, on), go = () => { t.settle && t.settle(); if (t.resolveStack) t.resolveStack(); };
  check(`${tag}before: blocks one`, t.blockCap(g, b) === 1);
  if (r.src === 'act') { const rec = b.def.activated[r.ab || 0], info = g.activatable(b, rec); check(`${tag}activatable`, !!info, L.whyNotAbility(g, b, rec)); if (!info) return; g.activate(b, rec, info); }
  else { const sp = inHand(g, r.card), info = g.castable(sp, 'hand'); check(`${tag}castable`, !!info); if (!info) return; g.cast(sp, info, { aim: b }); }
  go(); for (const x of t.games) x.dirty();
  check(`${tag}no gap recorded`, ![...g.skips.values()].some(v => [...v].some(x => /restriction/.test(x))), [...g.skips]);
  check(`${tag}blocks ${r.n === 'any' ? 'any number' : r.n}`, t.blockCap(g, b) === (r.n === 'any' ? Infinity : r.n), t.blockCap(g, b));
  check(`${tag}WHO: seat 2's ${on} still blocks one`, t.blockCap(k, theirs) === 1);
  g.addMod(b, { kw: 'cant_block', until: 'eot' }); g.dirty(); check(`${tag}can't beats can: "can't block" still refuses it`, !t.canBlock(g, b, h, put(h, 'Craw Wurm')));
  t.cleanup(); for (const x of t.games) x.dirty(); check(`${tag}"this turn": one again after cleanup`, t.blockCap(g, b) === 1);
}
// P54j walk_ok (lock): "Creatures with <x>walk can be blocked as though they didn't have <x>walk" binds every seat's blocks,
// the card's controller's too; other landwalks still evade; the person's refusal names the walk; gone when the card leaves.
function walkRow(r, tag) {
  const t = scene([r.card, r.walker, r.land, 'Craw Wurm', ...(r.other ? [r.other, r.otherLand] : [])], 4), [g, h, k] = t.games;
  const dirty = () => { for (const x of t.games) x.dirty(); t.crossDirty = true; t.epoch = (t.epoch || 0) + 1; };
  const att = put(g, r.walker), b = put(h, 'Craw Wurm'), b2 = put(k, 'Craw Wurm'); put(h, r.land); put(k, r.land);
  dirty();
  check(`${tag}before: ${r.walker} can't be blocked (refused: ${t.cantBlockWhy(h, b, g, att).trim()})`, !t.canBlock(h, b, g, att) && /walk/.test(t.cantBlockWhy(h, b, g, att)));
  const src = put(r.mine ? g : h, r.card); dirty();
  check(`${tag}AI and person: Craw Wurm can block it`, t.canBlock(h, b, g, att) && !/walk/.test(t.cantBlockWhy(h, b, g, att)));
  check(`${tag}WHO: every player's blocks (seat 2 too)`, t.canBlock(k, b2, g, att));
  if (r.other) { const o = put(g, r.other); put(h, r.otherLand); dirty(); check(`${tag}another landwalk (${r.other}) still evades`, !t.canBlock(h, b, g, o)); }
  src.home.move(src, 'graveyard'); src.home.flush(); dirty();
  check(`${tag}gone when ${r.card} leaves`, !t.canBlock(h, b, g, att));
}
// P54j deck-building rules filed on an ability ("can be your commander", "any number of cards named ~", partner variants): read
// 'by deck' (no part in a game), no gap at load.
function deckRow(r, tag) {
  const t = scene([r.card], 2), [g] = t.games, o = put(g, r.card);
  const rds = []; const walk = l => { for (const e of l || []) { if (!e) continue; if (e.op === 'restriction' && e.rd) rds.push(e.rd); walk(e.sub); } };
  for (const a of o.def.abilities || []) walk(a && a.effects);
  check(`${tag}read by deck, nothing unread`, rds.some(x => x.by === 'deck') && !rds.some(x => x.unread), rds.map(x => [x.form, x.by, x.unread]));
  check(`${tag}no gap recorded`, ![...g.skips.values()].some(v => [...v].some(x => /restriction|commander|deck/.test(x))), [...g.skips]);
}

// P54k: "<cards> in graveyards [and libraries] can't enter the battlefield" (lock no_enter, Table#enterBanWhy, Game#move): every
// seat of four, from each zone the words name (refused, the card stays, the reason carries the card's words) and from a zone they
// don't (enters); and once the lock leaves, the same card enters. r.victim: the card tried; r.zones {zone: true (barred) | false}.
function enterRow(r, tag) {
  const t = scene([r.card, r.victim, 'Zombify'], 4), [g] = t.games;
  put(g, r.card); t.epoch = (t.epoch || 0) + 1;
  for (const [i, x] of t.games.entries()) for (const [z, barred] of Object.entries(r.zones)) {
    const o = x.you.library.find(c => same(c, r.victim)); if (z !== 'library') { x.move(o, z); x.flush(); }
    const why = t.enterBanWhy(x, o, z), ok = x.move(o, 'battlefield'); x.flush();
    check(`${tag}seat ${i}: ${r.victim} from ${z} ${barred ? "can't enter" : 'enters'}`, barred ? ok === false && o.zone === z : o.zone === 'battlefield', o.zone);
    if (barred) check(`${tag}seat ${i}: the reason is the card's words`, !!why && why.includes(r.card) && why.includes(r.words), why);
  }
  // the AI's reanimation spell resolves and does nothing while the lock is there (seat 1 casts Zombify on its own creature card)
  if (r.zombify) {
    const h = t.games[1]; t.active = h; h.phase = 'main1';
    const v = h.you.library.find(c => same(c, r.victim)); h.move(v, 'graveyard'); h.flush(); lands(h, 4, 'Swamp');
    const z = h.you.library.find(c => same(c, 'Zombify')); h.move(z, 'hand'); h.flush();
    const info = h.castable(z, 'hand'); check(`${tag}AI can cast Zombify`, !!info); if (info) { h.cast(z, info); t.settle && t.settle(); if (t.resolveStack) t.resolveStack(); }
    check(`${tag}Zombify's creature stays in the graveyard (${r.zombify})`, v.zone === r.zombify, v.zone);
  }
  // false: the lock gone, the same move succeeds
  const lock = g.bf.find(o => same(o, r.card)); g.move(lock, 'graveyard'); g.flush(); t.epoch = (t.epoch || 0) + 1;
  const z0 = Object.keys(r.zones).find(z => r.zones[z]); if (!z0) return;
  const o = g.you[z0].find(c => same(c, r.victim)) || g.you.library.find(c => same(c, r.victim));
  if (o.zone !== z0) { g.move(o, z0); g.flush(); }
  check(`${tag}false: with ${r.card} gone, ${r.victim} enters from the ${z0}`, g.move(o, 'battlefield') !== false && o.zone === 'battlefield', o.zone);
}
// P54k: 'The "legend rule" doesn't apply [to <x> you control]' (rdr.noLegendRule, Game#sba, 704.5j). r.copies: the legendary
// card put twice on seat r.seat (r.token: both tokens); r.keeps: how many stay after state-based actions.
function legendRow(r, tag) {
  const t = scene([r.card, r.legend], 4), [g] = t.games;
  put(g, r.card); const x = t.games[r.seat || 0];
  const two = [0, 1].map(() => { const o = put(x, r.legend); if (r.token) o.isToken = true; return o; });
  for (const y of t.games) { y.dirty(); y.sba(); }
  const n = two.filter(o => o.zone === 'battlefield').length;
  check(`${tag}seat ${r.seat || 0}: ${r.keeps} of two ${r.token ? 'token ' : ''}${r.legend} stay${r.keeps === 2 ? ' (legend rule does not apply)' : ' (legend rule)'}`, n === r.keeps, n);
}
// P54k: "<who> can't win the game [this turn]" filed as a restriction beside its cant_lose effect (read by read/cant_lose.js,
// Table#cantWin): on seat 0 of four, which seats can't win (r.bound), and a spell's "this turn" over when the turn changes.
function nowinRow(r, tag) {
  const t = scene([r.card], 4), [g] = t.games;
  if (r.life != null) g.you.life = r.life;
  const o = r.src === 'static' ? put(g, r.card) : (() => { lands(g, 3, 'Plains'); const c = inHand(g, r.card), info = g.castable(c, 'hand'); check(`${tag}castable`, !!info); if (info) { g.cast(c, info); t.settle && t.settle(); if (t.resolveStack) t.resolveStack(); } return c; })();
  const rd = (o.def.abilities || []).flatMap(a => a.effects || []).find(e => e.op === 'restriction' && /win the game/i.test(e.text || ''));
  check(`${tag}the restriction is read (by cant_lose)`, rd && rd.rd && !rd.rd.unread && rd.rd.by === 'cant_lose', rd && rd.rd);
  const bound = t.games.map((x, i) => t.cantWin(x) ? i : -1).filter(i => i >= 0);
  check(`${tag}seats ${r.bound.join(',') || 'none'} of four can't win`, JSON.stringify(bound) === JSON.stringify(r.bound), bound);
  if (r.src !== 'static') {
    const real = t.turnId; t.turnId = () => 'later';
    try { check(`${tag}"this turn": every seat can win on a later turn`, t.games.every(x => !t.cantWin(x))); } finally { t.turnId = real; }
  } else { g.move(o, 'graveyard'); g.flush(); t.epoch = (t.epoch || 0) + 1; check(`${tag}false: with ${r.card} gone, every seat can win`, t.games.every(x => !t.cantWin(x))); }
}
// P54k: counter bans (lock no_counters, Blossombind's Aura; Table#counterBanWhy, Game#putCounters): r.card on seat 0 (an Aura:
// on seat 0's... r.host seat's r.victim), r.victim on every seat of four, one r.ckind counter put on each by its controller;
// r.barred: the seats where none lands. Then the card leaves and the counter lands (false).
function ctrRow(r, tag) {
  const t = scene([r.card, r.victim], 4), [g] = t.games;
  const vs = t.games.map(x => put(x, r.victim));
  if (r.aura) { const au = inHand(g, r.card); g.move(au, 'battlefield', { attachTo: vs[r.aura] }); g.flush(); } else put(g, r.card);
  for (const x of t.games) x.dirty(); t.epoch = (t.epoch || 0) + 1;
  const barred = [];
  vs.forEach((v, i) => { const why = t.counterBanWhy(v, r.ckind); (v.home || t.games[i]).addCounter(v, r.ckind, 1); const n = (v.counters || {})[r.ckind] || 0; if (!n) barred.push(i); if (!n) check(`${tag}seat ${i}: the reason is the card's own words`, !!why && why.includes(r.card), why); });
  check(`${tag}no ${r.ckind} counter on seats ${r.barred.join(',') || 'none'} of four`, JSON.stringify(barred) === JSON.stringify(r.barred), barred);
  const src = [].concat(...t.games.map(x => x.bf)).find(o => same(o, r.card)); (src.home || g).move(src, 'graveyard'); for (const x of t.games) x.flush(); t.epoch = (t.epoch || 0) + 1;
  if (r.barred.length) { const v = vs[r.barred[0]], before = (v.counters || {})[r.ckind] || 0; (v.home || g).addCounter(v, r.ckind, 1); check(`${tag}false: with ${r.card} gone, the counter is put`, ((v.counters || {})[r.ckind] || 0) === before + 1); }
}
// T24: "[During your turn, ]you may activate equip abilities any time you could cast an instant" (Forge Anew 'turn', Leonin Shikari
// 'any': Game#equipFlashNow, rdr.equipFlash): seat 0's Bonesplitter equips in its end step (not a main phase); on seat 1's turn
// only with the 'any' card; seat 2 (no such card) not, in its own end step (WHO); the person on seat 0 is offered it (legal.js).
function equipFlashRow(r, tag) {
  const t = scene([r.card, 'Bonesplitter', 'Hill Giant'], 3), [g, h, k] = t.games;
  if (r.with !== false) put(g, r.card);
  const eq = { g: put(g, 'Bonesplitter'), k: put(k, 'Bonesplitter') }; put(g, 'Hill Giant'); put(k, 'Hill Giant'); lands(g, 2, 'Plains'); lands(k, 2, 'Plains');
  const rec = o => o.def.activated.find(q => /^equip\b/i.test(String(q.a.text || '')));
  const can = (x, o) => { try { return !!x.activatable(o, rec(o)); } catch (_) { return false; } };
  t.active = g; g.phase = 'end'; h.phase = k.phase = 'opp';
  check(`${tag}seat 0 ${r.with === false ? "can't equip" : 'equips'} in its end step`, can(g, eq.g) === (r.with !== false), can(g, eq.g));
  t.active = h; h.phase = 'main1'; g.phase = k.phase = 'opp';
  check(`${tag}seat 0 ${r.any ? 'equips' : "can't equip"} on seat 1's turn`, can(g, eq.g) === !!r.any, can(g, eq.g));
  t.active = k; k.phase = 'end'; g.phase = h.phase = 'opp';
  check(`${tag}WHO: seat 2 (no such card) can't equip in its end step`, !can(k, eq.k));
}
// T18: Teferi, Temporal Archmage's −10 emblem "You may activate loyalty abilities of planeswalkers you control on any player's turn
// any time you could cast an instant" (Game#instantLoyalty, live/legal.js): on seat 1's turn the person on seat 0 is offered Jace's
// loyalty abilities (once that turn: 606.3), seat 2 (no emblem) is not (WHO); without the emblem, none.
function pwInstRow(r, tag) {
  const t = scene([r.card, 'Jace Beleren'], 3), [g, h, k] = t.games;
  const tf = put(g, r.card); tf.counters = { loyalty: 10 };
  const jace = [g, k].map(x => { const o = put(x, 'Jace Beleren'); o.counters = { loyalty: 5 }; return o; });
  t.active = g;
  if (r.emblem) { const ult = tf.def.loyaltyAbilities.find(q => q.loyalty === -10); g.activateLoyalty(tf, ult); t.settle && t.settle(); if (t.resolveStack) t.resolveStack(); check(`${tag}the emblem was made`, g.instantLoyalty(), (g.emblems || []).map(e => e.text)); }
  t.active = h; h.phase = 'main1'; for (const x of [g, k]) x.phase = 'opp'; t.stack.length = 0;
  const offered = x => L.legalActions(x).filter(a => a.type === 'activate' && /^Jace Beleren \(/.test(a.label || '')).length;
  check(`${tag}seat 0 ${r.emblem ? 'is' : 'is not'} offered Jace's loyalty abilities on seat 1's turn`, (offered(g) > 0) === !!r.emblem, offered(g));
  check(`${tag}WHO: seat 2 (no emblem) is not`, offered(k) === 0, offered(k));
  if (r.emblem) { const o = g.loyaltyOptions(jace[0]); g.activateLoyalty(jace[0], o.find(q => q.loyalty >= 0) || o[0]); t.settle && t.settle(); check(`${tag}once that turn (606.3)`, offered(g) === 0, offered(g)); }
}
// T18: "that player / they can't gain life for the rest of the game" (form life_ban, rd.game, rd.that; Table lifeBans turn 'game',
// Game#noGain): r.card on seat 0 of three; r.how2 'dealt' deals 2 damage to it (Screaming Nemesis: it deals that much to another
// target, the AI's pick), 'deals' has it deal 2 damage to seat 1 (Stigma Lasher's trigger). The seats that lost life can't gain
// life now and on a later turn; every other seat can (WHO).
function gameGainRow(r, tag) {
  const t = scene([r.card, 'Hill Giant'], 3), [g, h, k] = t.games;
  const o = put(g, r.card); for (const x of t.games) x.dirty();
  for (const x of [h, k]) { for (const c of x.bf.filter(c => x.isCreature(c))) x.move(c, 'graveyard'); x.flush(); }   // nothing else to hit: a player
  const l0 = t.games.map(x => x.you.life);
  if (r.how2 === 'dealt') { g.damageCreature(o, 2, h.bf[0] || o); g.flush(); }
  else { const opp = g.opps.find(p => p.game === h); g.damageOpp(opp, 2, { damage: true, src: o }); g.flush(); }
  for (let i = 0; i < 3; i++) { for (const x of t.games) x.flush(); t.settle && t.settle(); if (t.resolveStack) t.resolveStack(); }
  const hit = t.games.map((x, i) => x.you.life < l0[i] ? i : -1).filter(i => i >= 0);
  check(`${tag}a player was dealt the damage`, hit.length === 1 && hit[0] !== 0, hit);
  const gains = () => t.games.map(x => { const b = x.you.life; x.gainLife(3); const d = x.you.life - b; return d; });
  const now = gains();
  check(`${tag}WHO: the damaged seat gains no life, the others do`, now.every((d, i) => (hit.includes(i) ? d === 0 : d === 3)), now);
  t.cleanup(); t.turnSeq = (t.turnSeq || 0) + 5; const real = t.turnId; t.turnId = () => 'much-later';
  try { const later = gains(); check(`${tag}"for the rest of the game": still none on a later turn`, later.every((d, i) => (hit.includes(i) ? d === 0 : d === 3)), later); } finally { t.turnId = real; }
}
// T18 (606.3): "You may activate the loyalty abilities of planeswalkers you control twice each turn / this turn rather than only
// once" (Oath of Teferi: printed rule rdr.pwTwice; Urza Assembles the Titans' chapter III: form pw_twice, g.pwTwiceKey). r.card on
// seat 0 (r.src 'static') or its r.ch-th trigger resolved (r.src 'chapter'); Jace Beleren on seats 0 and 1: seat 0 may activate a
// second time and not a third (Game#loyaltyOptions, the AI's and legal.js's list), seat 1 only once (WHO); r.card none: once.
function pw2Row(r, tag) {
  const t = scene([r.card || 'Sol Ring', 'Jace Beleren'], 3), [g, h] = t.games;
  if (r.src === 'static') put(g, r.card);   // (before the planeswalkers: Oath of Teferi's own enter trigger exiles another permanent)
  const pws = [g, h].map(x => { const o = put(x, 'Jace Beleren'); o.counters = { loyalty: 5 }; return o; });
  if (r.src === 'chapter') { const o = put(g, r.card), rec = o.def.triggers[r.ch]; require('../engine2/sim/effects').run(g, rec.a.effects, { src: o, rec, abilityText: rec.a.text }); }
  for (const x of t.games) x.dirty(); t.epoch = (t.epoch || 0) + 1;
  if (r.src === 'act') {   // The Chain Veil: activated after the first loyalty ability ("as though none ... have been activated")
    t.active = g; const o0 = g.loyaltyOptions(pws[0]); g.activateLoyalty(pws[0], o0.find(q => q.loyalty >= 0) || o0[0]); t.settle && t.settle();
    check(`${tag}after one activation, none left`, !g.loyaltyOptions(pws[0]).length);
    const o = put(g, r.card); lands(g, 4, 'Island'); const rec = o.def.activated[0], info = g.activatable(o, rec); check(`${tag}${r.card} activatable`, !!info);
    if (info) { g.activate(o, rec, info); t.settle && t.settle(); if (t.resolveStack) t.resolveStack(); }
  }
  const n = (x, o) => { let k = 0; for (let i = 0; i < 4; i++) { const opts = x.loyaltyOptions(o); if (!opts.length) break; x.activateLoyalty(o, opts.find(q => q.loyalty >= 0) || opts[0]); t.settle && t.settle(); k++; } return k; };
  t.active = g; const a = n(g, pws[0]);
  check(`${tag}seat 0 activates Jace ${r.twice ? 'twice' : 'once'}${r.src === 'act' ? ' more' : ''} this turn`, a === (r.src === 'act' ? 1 : r.twice ? 2 : 1), a);
  t.active = h; h.phase = 'main1'; const b = n(h, pws[1]);
  check(`${tag}WHO: seat 1's Jace only once`, b === 1, b);
  if (r.src === 'chapter') { g.turnKey = 'y6'; pws[0].used = {}; t.active = g; const c = n(g, pws[0]); check(`${tag}"this turn": once on a later turn`, c === 1, c); }
}
// T18: "Players can't get counters." (lock no_player_counters, Game#playerCounterBan): r.card on seat 0 of four; every seat is
// given one r.ckind counter (Game#givePlayerCounter) and dealt 2 infect damage by the next seat (Game#damageOpp: poison counters,
// 120.3b) and gets none; then the card leaves and both land (false).
function pctrRow(r, tag) {
  const t = scene([r.card], 4), [g] = t.games;
  const src = put(g, r.card); for (const x of t.games) x.dirty(); t.epoch = (t.epoch || 0) + 1;
  const got = () => t.games.map(x => ((x.you.pcounters || {})[r.ckind] || 0) + (x.you.poison || 0));
  const hit = () => t.games.forEach((x, i) => { const y = t.games[(i + 1) % 4], opp = y.opps.find(p => p.game === x); x.givePlayerCounter(r.ckind, 1); if (opp) y.damageOpp(opp, 2, { damage: true, infect: true }); });
  hit();
  check(`${tag}no seat of four gets a counter (${r.ckind}, infect's poison)`, got().every(n => n === 0), got());
  check(`${tag}the reason is the card's own words`, (t.games[2].playerCounterBan() || '').includes(r.card), t.games[2].playerCounterBan());
  g.move(src, 'graveyard'); g.flush(); t.epoch = (t.epoch || 0) + 1;
  hit();
  check(`${tag}false: with ${r.card} gone, every seat gets them (1 ${r.ckind} + 2 poison)`, got().every(n => n === 3), got());
}
// P54k: "... can be the targets of spells and abilities [you control] as though they didn't have hexproof" (lock hex_ok,
// Table#hexOk): r.card on seat 0 (or none), the hexproof creature on seat 1; which seats can target it (the AI's Murder
// castable with no other creature on the table; the person's legal.targetable), r.can: seat indexes. r.ward: Nowhere to Run's
// "Ward abilities of those creatures don't trigger" (Kappa Cannoneer: Murder resolves with no ward payment).
function hexRow(r, tag) {
  const t = scene([r.card || 'Sol Ring', r.victim, 'Murder'].filter(Boolean), 4), [g, h] = t.games;
  if (r.card) put(g, r.card);
  const v = put(h, r.victim); for (const x of t.games) x.dirty(); t.epoch = (t.epoch || 0) + 1;
  if (r.ward) {
    lands(g, 3, 'Swamp'); const m = inHand(g, 'Murder'), info = g.castable(m, 'hand'); check(`${tag}Murder castable at ${r.victim}`, !!info);
    if (info) { g.cast(m, info); t.settle && t.settle(); if (t.resolveStack) t.resolveStack(); }
    check(`${tag}${r.ward === 'off' ? "ward doesn't trigger: it dies" : 'ward unpaid: it lives'}`, r.ward === 'off' ? v.zone !== 'battlefield' : v.zone === 'battlefield', v.zone);
    return;
  }
  // each seat in its own scene: the AI casts Murder (its pick: effects.js legalTarget) and the hexproof creature dies or not;
  // the person's legal.targetable says the same
  const can = [];
  for (const i of [0, 2, 3]) {
    const t2 = scene([r.card || 'Sol Ring', r.victim, 'Murder'], 4), x = t2.games[i], h2 = t2.games[1];
    if (r.card) put(t2.games[0], r.card);
    const v2 = put(h2, r.victim); for (const y of t2.games) y.dirty(); t2.epoch = (t2.epoch || 0) + 1; t2.active = x; x.phase = 'main1';
    const person = L.targetable(x, v2);
    lands(x, 3, 'Swamp'); const m = inHand(x, 'Murder'), info = x.castable(m, 'hand');
    if (info) { x.cast(m, info); t2.settle && t2.settle(); if (t2.resolveStack) t2.resolveStack(); }
    const ai = v2.zone !== 'battlefield';
    check(`${tag}seat ${i}: the AI's Murder ${ai ? 'destroys' : "can't target"} ${r.victim}, the person's seat agrees`, ai === person, { ai, person }); if (ai) can.push(i);
  }
  check(`${tag}seats ${r.can.join(',') || 'none'} can target ${r.victim}`, JSON.stringify(can) === JSON.stringify(r.can), can);
}
for (const r of table.rows) { try { runRow(r); } catch (e) { check(`[${r.v}] ${r.card}: row runs`, false, e.stack.split('\n').slice(0, 3).join(' | ')); } }
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
