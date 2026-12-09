#!/usr/bin/env node
'use strict';
// engine2/sim (MU): the house muldrotha-graveyard deck, card by card. Each card that was "unproven" in the strict deck
// check is played here sentence by sentence through the kernel at a small table, asserting what its Oracle text says (no
// DB; `npm test`). Rows + CardIRs: scripts/fixtures/playtest-cards-mu.json (then playtest-cards.json for the rest).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const F = require('../engine2/sim/filter');
const fx = require('./fixtures/playtest-cards-mu.json').cards.concat(require('./fixtures/playtest-cards.json').cards);
const skipsOf = (g, n) => [...((g.skips && g.skips.get(n)) || [])];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const lands = (g, put, name, n) => { const out = []; for (let i = 0; i < n; i++) out.push(put(g, name)); return out; };
const tokens = (g, n) => g.bf.filter(o => o.isToken && (!n || o.def.name === n));
const logOf = g => g.log.map(l => l.text || String(l));
const pt = o => { const c = (o.home).chars(o); return c.power + '/' + c.toughness; };
const ctr = (o, k) => ((o.counters || {})[k || '+1/+1'] || 0);
function attackWith(t, ag, pairs, blocks) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => (x !== ag && blocks ? blocks : new Map());
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0);
  ag.flush(); t.settle(); ag.flush();
  ag.phase = 'main2';
}
/** Cast `name` from hand; `aim` = what its own-target / any-target / Aura choice falls on. Returns { o, info, cands }. */
function cast(t, g, put, name, aim, o2) {
  const seen = { own: null, any: null, copy: null };
  const one = c => (aim && c.includes(aim) ? [aim] : []);
  g.pilot.chooseOwnTargets = (gg, c) => { seen.own = c.slice(); return one(c); };
  g.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => { const l = legal ? legal() : c; seen.any = l.slice(); return one(l); };
  g.pilot.chooseCreatures = (gg, c) => { seen.copy = c.slice(); return one(c); };
  g.pilot.chooseAuraHost = () => aim || null;
  // "any target" damage: the AI pilot aims it at a player; with an aim, it goes at that permanent (the live any-target hook)
  const hadAny = Object.prototype.hasOwnProperty.call(g.pilot, 'chooseAnyTarget'), any0 = g.pilot.chooseAnyTarget;
  if (aim && !(o2 && o2.noAny)) g.pilot.chooseAnyTarget = (gg, c, w) => { seen.any = (seen.any || []).concat([aim]); return { obj: aim }; };
  const o = put(g, name, 'hand');
  const was = t.active; if (!(o2 && o2.keepActive)) t.active = g;
  const info = g.castable(o, 'hand'), lib = g.you.library.length;
  if (info) { g.cast(o, info); g.flush(); if (t.run) t.run(); for (const x of t.games) x.flush(); }
  t.active = was;
  if (aim && !(o2 && o2.noAny)) { if (hadAny) g.pilot.chooseAnyTarget = any0; else delete g.pilot.chooseAnyTarget; }
  return { o, info, seen, drew: lib - g.you.library.length };
}
const names = l => (l || []).map(o => o.def.name).sort();
const activate = (t, g, o, k) => { const rec = o.def.activated[k || 0]; const info = g.activatable(o, rec); if (info) { g.activate(o, rec, info); g.flush(); t.run(); } return info; };

console.log('module: MU (Muldrotha house deck)');
const resolveAll = (t, g) => { for (const x of t.games) x.flush(); t.settle(); t.run(); for (const x of t.games) x.flush(); };
const sick0 = g => { for (const o of g.bf) o.sick = false; };
const creatures = g => g.bf.filter(o => g.isCreature(o)).map(o => o.def.name).sort();

const loy = (t, me, j, k) => { const r = j.def.loyaltyAbilities[k]; const ok = me.loyaltyOptions(j).includes(r); if (ok) { me.activateLoyalty(j, r); resolveAll(t, me); } return ok; };
const toLib = (h, o) => { h._remove(o); o.zone = 'library'; o.attachedTo = null; h.you.library.push(o); h.dirty(); };

// ───────────────────────────── Plaguecrafter ─────────────────────────────
console.log('Plaguecrafter — "When this creature enters, each player sacrifices a creature or planeswalker of their choice. Each player who can\'t discards a card."');
{
  const { t, g, put } = pod([['Plaguecrafter', 'Memnite', 'Lightning Bolt'], ['Ornithopter', 'Raise Dead'], ['Raise Dead', 'Lightning Bolt'], ['Jace, Wielder of Mysteries', 'Lightning Bolt']]);
  const [me, op, th, fo] = g; lands(me, put, 'Swamp', 3); put(me, 'Memnite'); put(op, 'Ornithopter'); put(op, 'Raise Dead', 'hand'); put(th, 'Raise Dead', 'hand'); put(me, 'Lightning Bolt', 'hand');
  put(fo, 'Jace, Wielder of Mysteries'); put(fo, 'Lightning Bolt', 'hand');
  const r = cast(t, me, put, 'Plaguecrafter'); resolveAll(t, me);
  check('it costs {2}{B} and resolves with nothing skipped', r.info && r.info.cost.mv === 3 && !skipsOf(me, 'Plaguecrafter').length, skipsOf(me, 'Plaguecrafter'));
  check('"each player sacrifices a creature or planeswalker": its controller sacrificed one creature (Memnite or Plaguecrafter itself)', me.bf.filter(o => me.isCreature(o)).length === 1 && me.you.graveyard.filter(o => o.def.isCreature).length === 1, [names(me.bf), names(me.you.graveyard)]);
  check('…an opponent with a creature sacrificed it (Ornithopter) and kept their hand (they could)', op.you.graveyard.some(o => o.def.name === 'Ornithopter') && names(op.you.hand).includes('Raise Dead'), [names(op.you.graveyard), names(op.you.hand)]);
  check('…an opponent with only a planeswalker sacrificed the planeswalker and kept their hand', fo.you.graveyard.some(o => o.def.name === 'Jace, Wielder of Mysteries') && names(fo.you.hand).includes('Lightning Bolt'), [names(fo.you.graveyard), names(fo.you.hand)]);
  check('"Each player who can\'t discards a card": the opponent with no creature or planeswalker discarded', th.you.graveyard.some(o => o.def.name === 'Raise Dead') && !th.you.hand.some(o => o.def.name === 'Raise Dead'), [names(th.you.graveyard), names(th.you.hand)]);
  check('…and the controller (who could sacrifice) did not discard', names(me.you.hand).includes('Lightning Bolt'), names(me.you.hand));
}
{
  // the controller can't either: Plaguecrafter left before its trigger resolved, so "each player who can't" includes them
  const { t, g, put } = pod([['Plaguecrafter', 'Lightning Bolt'], ['Ornithopter', 'Raise Dead']]);
  const [me, op] = g; const pc = put(me, 'Plaguecrafter'); put(op, 'Ornithopter'); put(me, 'Lightning Bolt', 'hand'); put(op, 'Raise Dead', 'hand');
  const rec = pc.def.triggers[0]; me.queue.push({ src: pc, rec, evt: { event: 'etb', obj: pc } }); me.move(pc, 'graveyard'); resolveAll(t, me);
  check('a player with no creature or planeswalker left (Plaguecrafter gone) discards: its controller discarded Lightning Bolt', me.you.graveyard.some(o => o.def.name === 'Lightning Bolt') && !me.you.hand.length, [names(me.you.hand), names(me.you.graveyard)]);
  check('…while the opponent sacrificed and kept their card', op.you.graveyard.some(o => o.def.name === 'Ornithopter') && names(op.you.hand).includes('Raise Dead'), [names(op.you.graveyard), names(op.you.hand)]);
}
{
  // the person chooses what to sacrifice
  const { t, g, put } = pod([['Plaguecrafter', 'Memnite'], ['Ornithopter']]);
  const [me, op] = g; lands(me, put, 'Swamp', 3); const mm = put(me, 'Memnite'); put(op, 'Ornithopter');
  let asked = null; me.pilot.chooseSacrifice = (gg, c, n) => { asked = c.map(o => o.def.name).sort(); return c.filter(o => o.def.name === 'Plaguecrafter').slice(0, n); };
  cast(t, me, put, 'Plaguecrafter'); resolveAll(t, me);
  check('"of their choice": the controller is offered both Memnite and Plaguecrafter, and the chosen one (Plaguecrafter) goes', JSON.stringify(asked) === JSON.stringify(['Memnite', 'Plaguecrafter']) && mm.zone === 'battlefield' && me.you.graveyard.some(o => o.def.name === 'Plaguecrafter'), [asked, names(me.bf)]);
}

// ───────────────────────────── The Gitrog Monster ─────────────────────────────
console.log('The Gitrog Monster — "Deathtouch / At the beginning of your upkeep, sacrifice The Gitrog Monster unless you sacrifice a land. / You may play an additional land on each of your turns. / Whenever one or more land cards are put into your graveyard from anywhere, draw a card."');
{
  const { t, g, put } = pod([['The Gitrog Monster'], ['Memnite']]);
  const [me, op] = g; lands(me, put, 'Forest', 2); const gm = put(me, 'The Gitrog Monster');
  check('Deathtouch: it has deathtouch', me.hasKw(gm, 'deathtouch'));
  check('"You may play an additional land on each of your turns": two land plays a turn', me.landPlays() === 2, me.landPlays());
  const rec = gm.def.triggers.find(r => r.a.trigger.event === 'upkeep');
  const lib = me.you.library.length; t.active = me; me.queue.push({ src: gm, rec, evt: { event: 'upkeep' } }); resolveAll(t, me);
  check('upkeep with a land: a land is sacrificed and Gitrog stays', gm.zone === 'battlefield' && me.bf.filter(o => o.def.isLand).length === 1 && me.you.graveyard.filter(o => o.def.isLand).length === 1, [names(me.bf), names(me.you.graveyard)]);
  check('"Whenever one or more land cards are put into your graveyard from anywhere, draw a card": the sacrificed land draws one', lib - me.you.library.length === 1, lib - me.you.library.length);
  const l2 = me.you.library.length; me.you.library.splice(0, 0, ...[0, 1].map(() => { const o = me.you.library.find(x => x.def.isLand); me.you.library.splice(me.you.library.indexOf(o), 1); return o; })); me.mill(2); resolveAll(t, me);
  check('…two land cards milled at once: one draw ("one or more")', l2 - me.you.library.length === 3, l2 - me.you.library.length);
  const l3 = me.you.library.length; const ol = op.you.library.find(x => x.def.isLand); op.move(ol, 'graveyard'); resolveAll(t, me);
  check('…a land card put into an opponent\'s graveyard: no draw', l3 === me.you.library.length, l3 - me.you.library.length);
  const l4 = me.you.library.length; const hl = put(me, 'Forest', 'hand'); me.discard(hl); resolveAll(t, me);
  check('…a land card discarded from hand ("from anywhere"): one draw', l4 - me.you.library.length === 2, l4 - me.you.library.length);
  for (const o of me.bf.filter(o => o.def.isLand)) toLib(me, o);
  me.queue.push({ src: gm, rec, evt: { event: 'upkeep' } }); resolveAll(t, me);
  check('upkeep with no land: The Gitrog Monster is sacrificed', gm.zone === 'graveyard', gm.zone);
}
{
  // the person may decline to sacrifice a land, and then Gitrog goes
  const { t, g, put } = pod([['The Gitrog Monster'], ['Memnite']]);
  const [me] = g; lands(me, put, 'Forest', 2); const gm = put(me, 'The Gitrog Monster');
  let w0 = null; me.pilot.chooseUnless = (gg, ctx, w) => { w0 = w; return false; };
  const rec = gm.def.triggers.find(r => r.a.trigger.event === 'upkeep'); t.active = me; me.queue.push({ src: gm, rec, evt: { event: 'upkeep' } }); resolveAll(t, me);
  check('"unless you sacrifice a land" is the player\'s choice: offered the two Forests (never Gitrog); declined, Gitrog is sacrificed and both lands stay', w0 && w0.sacKind === 'land' && w0.sacrifice.length === 2 && gm.zone === 'graveyard' && me.bf.filter(o => o.def.isLand).length === 2, [w0 && w0.sacrifice && w0.sacrifice.map(o => o.def.name), gm.zone]);
}

// ───────────────────────────── River Kelpie ─────────────────────────────
console.log('River Kelpie — "Whenever this creature or another permanent enters from a graveyard, draw a card. / Whenever a player casts a spell from a graveyard, draw a card. / Persist"');
{
  const { t, g, put } = pod([['River Kelpie', 'Deep Analysis', 'Memnite', 'Lightning Bolt'], ['Ornithopter', 'Deep Analysis']]);
  const [me, op] = g; lands(me, put, 'Island', 6); lands(op, put, 'Island', 6);
  const rk = put(me, 'River Kelpie', 'graveyard'); const l0 = me.you.library.length; me.move(rk, 'battlefield'); resolveAll(t, me);
  check('"this creature … enters from a graveyard": Kelpie returned from the graveyard draws one', l0 - me.you.library.length === 1, l0 - me.you.library.length);
  const mm = put(me, 'Memnite', 'graveyard'), l1 = me.you.library.length; me.move(mm, 'battlefield'); resolveAll(t, me);
  check('"…or another permanent enters from a graveyard": your Memnite back from the graveyard draws one', l1 - me.you.library.length === 1, l1 - me.you.library.length);
  const l2 = me.you.library.length; const orn = put(op, 'Ornithopter', 'graveyard'); op.move(orn, 'battlefield'); resolveAll(t, me);
  check('…an opponent\'s permanent back from their graveyard draws one too', l2 - me.you.library.length === 1, l2 - me.you.library.length);
  const il = me.you.library.find(o => o.def.name === 'Island'); me.move(il, 'exile'); const l3 = me.you.library.length; put(op, 'Island'); me.move(il, 'battlefield'); resolveAll(t, me);
  check('…permanents entering from a library or exile (not a graveyard): no draw', l3 === me.you.library.length, l3 - me.you.library.length);
  const da = put(me, 'Deep Analysis', 'graveyard'); const info = me.castable(da, 'flashback'); const l4 = me.you.library.length;
  if (info) { me.cast(da, info); resolveAll(t, me); }
  check('"Whenever a player casts a spell from a graveyard": your flashback Deep Analysis draws one more (3 in all)', !!info && l4 - me.you.library.length === 3, [!!info, l4 - me.you.library.length]);
  const oda = put(op, 'Deep Analysis', 'graveyard'); const oi = op.castable(oda, 'flashback'); const l5 = me.you.library.length;
  t.active = op; if (oi) { op.cast(oda, oi); resolveAll(t, op); } t.active = me;
  check('…an opponent\'s flashback spell draws you one', !!oi && l5 - me.you.library.length === 1, [!!oi, l5 - me.you.library.length]);
  const l6 = me.you.library.length; cast(t, me, put, 'Lightning Bolt'); resolveAll(t, me);
  check('…a spell cast from hand: no draw', l6 === me.you.library.length, l6 - me.you.library.length);
  check('nothing skipped', !skipsOf(me, 'River Kelpie').length, skipsOf(me, 'River Kelpie'));
  check('Persist: it has persist', me.hasKw(rk, 'persist'));
}

// ───────────────────────────── Kheru Goldkeeper ─────────────────────────────
console.log('Kheru Goldkeeper — "Flying / Whenever one or more cards leave your graveyard during your turn, create a Treasure token. / Renew — {2}{B}{G}{U}, Exile this card from your graveyard: Put two +1/+1 counters and a flying counter on target creature. Activate only as a sorcery."');
{
  const { t, g, put } = pod([['Kheru Goldkeeper', 'Memnite', 'Ornithopter', 'Raise Dead'], ['Memnite']]);
  const [me, op] = g; const kh = put(me, 'Kheru Goldkeeper');
  check('Flying: it has flying', me.hasKw(kh, 'flying'));
  const a = put(me, 'Memnite', 'graveyard'), b = put(me, 'Ornithopter', 'graveyard');
  t.active = me; me.move(a, 'exile'); me.move(b, 'exile'); resolveAll(t, me);
  check('"one or more cards leave your graveyard during your turn": two cards leaving together make one Treasure', tokens(me, 'Treasure').length === 1, tokens(me).map(o => o.def.name));
  const c = put(me, 'Raise Dead', 'graveyard'); t.active = op; me.move(c, 'hand'); resolveAll(t, me); t.active = me;
  check('…on an opponent\'s turn: no Treasure', tokens(me, 'Treasure').length === 1, tokens(me).length);
  const oc = put(op, 'Memnite', 'graveyard'); op.move(oc, 'exile'); resolveAll(t, me);
  check('…a card leaving an opponent\'s graveyard on your turn: no Treasure', tokens(me, 'Treasure').length === 1, tokens(me).length);
}
{
  const { t, g, put } = pod([['Kheru Goldkeeper', 'Memnite', 'Ornithopter'], ['Memnite']]);
  const [me, op] = g; lands(me, put, 'Island', 2); lands(me, put, 'Swamp', 1); lands(me, put, 'Forest', 1);
  const kh = put(me, 'Kheru Goldkeeper', 'graveyard'), mm = put(me, 'Memnite'), on = put(me, 'Ornithopter'), om = put(op, 'Memnite');
  const rec = kh.def.gyAbilities[0];
  check('Renew needs {2}{B}{G}{U}: not with four lands', !me.graveyardActivatable(kh, rec));
  lands(me, put, 'Island', 1);
  t.active = op; me.phase = 'main1';
  check('"Activate only as a sorcery": not on an opponent\'s turn', !me.graveyardActivatable(kh, rec));
  t.active = me; me.phase = 'main1';
  let asks = 0; me.pilot.chooseCreatures = (gg, c) => { asks++; return c.filter(o => o === on); };
  const inf = me.graveyardActivatable(kh, rec);
  if (inf) { me.activateFromGraveyard(kh, rec, inf); resolveAll(t, me); }
  check('"Exile this card from your graveyard" is paid: Kheru is in exile and the five lands are tapped', !!inf && kh.zone === 'exile' && me.bf.filter(o => o.def.isLand && o.tapped).length === 5, [kh.zone, me.bf.filter(o => o.def.isLand && o.tapped).length]);
  check('"Put two +1/+1 counters and a flying counter on target creature": both on the one target (Ornithopter): 2/4, flying counter', ctr(on) === 2 && ctr(on, 'flying') === 1 && pt(on) === '2/4' && me.hasKw(on, 'flying') && !ctr(mm) && !ctr(mm, 'flying'), [on.counters, mm.counters, pt(on)]);
  check('…one target, chosen once (as the ability went on the stack)', asks === 1, asks);
  check('nothing skipped', !skipsOf(me, 'Kheru Goldkeeper').length, skipsOf(me, 'Kheru Goldkeeper'));
}

{
  // the person's seat: "target creature" is any creature on the table
  const { t, g, put } = pod([['Kheru Goldkeeper', 'Memnite'], ['Ornithopter']]);
  const [me, op] = g; lands(me, put, 'Island', 3); lands(me, put, 'Swamp', 1); lands(me, put, 'Forest', 1);
  const kh = put(me, 'Kheru Goldkeeper', 'graveyard'), mm = put(me, 'Memnite'), orn = put(op, 'Ornithopter');
  me.isHuman = true; t.active = me; me.phase = 'main1';
  let offered = null; me.pilot.chooseCreatures = (gg, c) => { offered = c.map(o => o.def.name).sort(); return c.filter(o => o === orn); };
  const rec = kh.def.gyAbilities[0], inf = me.graveyardActivatable(kh, rec);
  if (inf) { me.activateFromGraveyard(kh, rec, inf); resolveAll(t, me); }
  check('the person is offered every creature (theirs and an opponent\'s); chosen, the opponent\'s Ornithopter gets both kinds of counter', JSON.stringify(offered) === JSON.stringify(['Memnite', 'Ornithopter']) && ctr(orn) === 2 && ctr(orn, 'flying') === 1 && op.hasKw(orn, 'flying') && pt(orn) === '2/4' && !ctr(mm), [offered, orn.counters, mm.counters]);
}

// ───────────────────────────── Command Beacon ─────────────────────────────
console.log('Command Beacon — "{T}: Add {C}. / {T}, Sacrifice this land: Put your commander into your hand from the command zone."');
{
  const { t, g, put } = pod([['Command Beacon'], ['Memnite']]);
  const [me] = g; const cb = put(me, 'Command Beacon');
  const mr = cb.def.manaAbilities && cb.def.manaAbilities[0];
  check('"{T}: Add {C}": a colourless mana ability', !!mr && /\{T\}: Add \{C\}/.test(mr.a.text), mr && mr.a.text);
  const bears = me.commander; bears.castCount = 1; me.you.cmdCasts = 1;
  const rec = cb.def.activated[0]; const inf = me.activatable(cb, rec);
  if (inf) { me.activate(cb, rec, inf); resolveAll(t, me); }
  check('"{T}, Sacrifice this land: Put your commander into your hand from the command zone": Beacon in the graveyard, the commander in hand', !!inf && cb.zone === 'graveyard' && bears.zone === 'hand', [cb.zone, bears.zone]);
  lands(me, put, 'Forest', 2);
  const ci = me.castable(bears, 'hand');
  check('…cast from hand it costs its mana cost only (no commander tax: that is paid only from the command zone)', ci && ci.cost.mv === 2, ci && ci.cost.mv);
  check('nothing skipped', !skipsOf(me, 'Command Beacon').length, skipsOf(me, 'Command Beacon'));
}
{
  const { t, g, put } = pod([['Command Beacon'], ['Memnite']]);
  const [me] = g; const cb = put(me, 'Command Beacon'); const bears = me.commander; lands(me, put, 'Forest', 2);
  const bi = me.castable(bears, 'command'); me.cast(bears, bi); resolveAll(t, me);
  const rec = cb.def.activated[0]; const inf = me.activatable(cb, rec); if (inf) { me.activate(cb, rec, inf); resolveAll(t, me); }
  check('…with the commander on the battlefield (not in the command zone) nothing moves', bears.zone === 'battlefield' && !me.you.hand.includes(bears), bears.zone);
}

// ───────────────────────────── Jace, Wielder of Mysteries ─────────────────────────────
console.log('Jace, Wielder of Mysteries — "If you would draw a card while your library has no cards in it, you win the game instead. / +1: Target player mills two cards. Draw a card. / −8: Draw seven cards. Then if your library has no cards in it, you win the game."');
{
  const { t, g, put } = pod([['Jace, Wielder of Mysteries'], ['Memnite']]);
  const [me, op] = g; const j = put(me, 'Jace, Wielder of Mysteries'); t.active = me; me.phase = 'main1';
  const opl = op.you.library.length, myl = me.you.library.length, myg = me.you.graveyard.length;
  let tp = null; const ca0 = me.pilot.chooseAnyTarget; me.pilot.chooseAnyTarget = (gg, ctx, w) => { tp = w; return { opp: me.opps[0] }; };
  const ok = loy(t, me, j, 0);
  check('"+1: Target player mills two cards": the opponent mills two', ok && opl - op.you.library.length === 2 && op.you.graveyard.length === 2, opl - op.you.library.length);
  check('"Draw a card": you draw one and mill none; loyalty 5', myl - me.you.library.length === 1 && me.you.graveyard.length === myg && j.counters.loyalty === 5, [myl - me.you.library.length, j.counters]);
}
{
  const { t, g, put } = pod([['Jace, Wielder of Mysteries'], ['Memnite']]);
  const [me, op] = g; const j = put(me, 'Jace, Wielder of Mysteries'); t.active = me; me.phase = 'main1';
  j.counters.loyalty = 8; while (me.you.library.length > 10) me.move(me.you.library[0], 'exile');
  const ok = loy(t, me, j, 1);
  check('"−8: Draw seven cards": seven drawn from ten', ok && me.you.library.length === 3, me.you.library.length);
  check('"Then if your library has no cards in it, you win the game": three left, no win', !t.over && !me.won, [t.over, me.won]);
}
{
  const { t, g, put } = pod([['Jace, Wielder of Mysteries'], ['Memnite']]);
  const [me, op] = g; const j = put(me, 'Jace, Wielder of Mysteries'); t.active = me; me.phase = 'main1';
  j.counters.loyalty = 8; while (me.you.library.length > 7) me.move(me.you.library[0], 'exile');
  loy(t, me, j, 1);
  check('…exactly seven in library: all drawn and you win', me.you.library.length === 0 && t.over && me.won, [me.you.library.length, t.over, me.won]);
}
{
  const { t, g, put } = pod([['Jace, Wielder of Mysteries'], ['Memnite']]);
  const [me, op] = g; const j = put(me, 'Jace, Wielder of Mysteries');
  while (me.you.library.length) me.move(me.you.library[0], 'exile');
  me.draw(1); resolveAll(t, me);
  check('"If you would draw a card while your library has no cards in it, you win the game instead": a draw from an empty library wins (not a loss)', t.over && me.won && !me.eliminated, [t.over, me.won, me.eliminated]);
}
{
  const { t, g, put } = pod([['Jace, Wielder of Mysteries'], ['Memnite']]);
  const [me] = g; const j = put(me, 'Jace, Wielder of Mysteries', 'hand');
  const lib = me.you.library.length; me.draw(1);
  check('…only while Jace is on the battlefield: from hand, a normal draw', me.you.library.length === lib - 1 && !me.won, me.won);
}

// ───────────── shared fixes: "one or more" batches, "enters from a graveyard" read ─────────────
console.log('Batches (603.2c) and "enters from a graveyard" (cards changed by the fixes above)');
{
  const { t, g, put } = pod([['Sidisi, Brood Tyrant', 'Memnite x3'], ['Ornithopter']]);
  const [me] = g; put(me, 'Sidisi, Brood Tyrant'); resolveAll(t, me);      // (its own "enters" mill has resolved)
  const ms = me.you.library.concat(me.you.graveyard).filter(o => o.def.name === 'Memnite'); for (const o of ms) { const z = me.you[o.zone]; z.splice(z.indexOf(o), 1); o.zone = 'library'; } me.you.library.unshift(...ms);
  const z0 = tokens(me).length; me.mill(3); resolveAll(t, me);
  check('Sidisi, Brood Tyrant: "Whenever one or more creature cards are put into your graveyard from your library": three creature cards milled together make one Zombie', tokens(me).length - z0 === 1, tokens(me).length - z0);
}
{
  const { t, g, put } = pod([['Teval, the Balanced Scale', 'Memnite', 'Ornithopter'], ['Ornithopter']]);
  const [me] = g; put(me, 'Teval, the Balanced Scale'); const a = put(me, 'Memnite', 'graveyard'), b = put(me, 'Ornithopter', 'graveyard');
  t.active = me; me.move(a, 'exile'); me.move(b, 'exile'); resolveAll(t, me);
  check('Teval: "Whenever one or more cards leave your graveyard": two cards leaving together make one Zombie Druid', tokens(me).length === 1, tokens(me).map(o => o.def.name));
  const c = me.you.library.find(o => o.def.isLand); me.move(c, 'graveyard'); me.move(c, 'exile'); resolveAll(t, me);
  check('…a later, separate card leaving makes another', tokens(me).length === 2, tokens(me).length);
}
{
  const { t, g, put } = pod([['Triarch Praetorian'], ['Ornithopter']]);
  const [me] = g; const tp = put(me, 'Triarch Praetorian'); resolveAll(t, me);
  const l0 = me.you.library.length, life0 = me.you.life;
  me.move(tp, 'graveyard'); me.move(tp, 'battlefield'); resolveAll(t, me);
  check('Triarch Praetorian: entered from the library, no draw; "When this creature enters from a graveyard, you draw two cards and you lose 2 life": from the graveyard, two drawn and 2 life lost', l0 - me.you.library.length === 2 && life0 - me.you.life === 2 && !skipsOf(me, 'Triarch Praetorian').length, [l0 - me.you.library.length, life0 - me.you.life, skipsOf(me, 'Triarch Praetorian')]);
}
{
  const { t, g, put } = pod([['Flayer of the Hatebound', 'Hill Giant'], ['Ornithopter']]);
  const [me, op] = g; put(me, 'Flayer of the Hatebound'); resolveAll(t, me);
  const life0 = op.you.life, hg = put(me, 'Hill Giant'); resolveAll(t, me);
  check('Flayer of the Hatebound: a creature entering from the library deals nothing', op.you.life === life0, life0 - op.you.life);
  me.move(hg, 'graveyard'); me.move(hg, 'battlefield'); resolveAll(t, me);
  check('…"Whenever this creature or another creature enters from your graveyard, that creature deals damage equal to its power to any target": Hill Giant from your graveyard deals 3', life0 - op.you.life === 3 && !skipsOf(me, 'Flayer of the Hatebound').length, [life0 - op.you.life, skipsOf(me, 'Flayer of the Hatebound')]);
}

{
  const { t, g, put } = pod([['Mahadi, Emporium Master', 'Memnite'], ['Ornithopter', 'Hill Giant']]);
  const [me, op] = g; const mh = put(me, 'Mahadi, Emporium Master'); const mm = put(me, 'Memnite'), on = put(op, 'Ornithopter'), hg = put(op, 'Hill Giant');
  me.destroy(mm); op.destroy(on); op.destroy(hg); resolveAll(t, me);
  const tr0 = tokens(me, 'Treasure').length; t.active = me; me.emit('end_step'); resolveAll(t, me);
  check('Mahadi, Emporium Master: "create a Treasure token for each creature that died this turn" counts every player\'s creatures (one of yours, two of an opponent\'s: three)', tokens(me, 'Treasure').length - tr0 === 3, tokens(me, 'Treasure').length - tr0);
}

{
  const { t, g, put } = pod([['Stalking Vengeance', 'Hill Giant'], ['Ornithopter']]);
  const [me, op] = g; put(me, 'Stalking Vengeance'); const hg = put(me, 'Hill Giant'); resolveAll(t, me);
  const life0 = op.you.life; me.destroy(hg); resolveAll(t, me);
  check('Stalking Vengeance: "Whenever another creature you control dies, it deals damage equal to its power to target player": Hill Giant (as it last was, 3) deals 3', life0 - op.you.life === 3 && !skipsOf(me, 'Stalking Vengeance').length, [life0 - op.you.life, skipsOf(me, 'Stalking Vengeance')]);
}
for (const [card, who] of [['Warstorm Surge', 'any target']]) {
  // "Whenever a creature you control enters, it deals damage equal to its power …": the entering creature's power, not the source's
  const { t, g, put } = pod([[card, 'Hill Giant'], ['Ornithopter']]);
  const [me, op] = g; put(me, card); resolveAll(t, me);
  const life0 = op.you.life; me.pilot.chooseAnyTarget = () => ({ opp: me.opps[0] });
  put(me, 'Hill Giant'); resolveAll(t, me);
  check(`${card}: "it deals damage equal to its power" (${who}): Hill Giant entering deals 3 to the opponent`, life0 - op.you.life === 3 && !skipsOf(me, card).length, [life0 - op.you.life, skipsOf(me, card)]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
