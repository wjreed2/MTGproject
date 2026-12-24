#!/usr/bin/env node
'use strict';
// engine2/sim: cards with another form to cast them in — bestow (702.103), disturb (702.146), prototype (702.160, 718).
// Real rows and CardIRs from scripts/fixtures/playtest-cards.json through the kernel at a small table (no DB; `npm test`).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/playtest-cards.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.cards.find(x => x.name === name); if (!c) throw new Error('not in playtest-cards.json: ' + name); return c; };
/** A deck of the named cards (one each, "Name x2" for two, plus filler basics) for one seat. */
const deckOf = (names, commander) => ({ name: 'T', commander: commander || 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });

/** A table of `n` seats, each with its own named cards; nothing shuffled or drawn, turn 1 of seat 0, main phase. */
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
/** Fire `obj`'s k-th triggered ability now, with `evt`, and let everything resolve. */
function fire(g, obj, k, evt) {
  const rec = obj.def.triggers[k || 0];
  const q = { src: obj, rec, evt: Object.assign({ obj, controller: 'you' }, evt || {}) };
  const ctx = g._triggerCtx(q);
  if (ctx) g._resolveTrigger(q, ctx);
  g.flush();
}
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const castFrom = (g, put, name) => { const o = put(g, name, 'hand'); const info = g.castable(o, 'hand'); if (info) { g.cast(o, info); g.flush(); } return { o, info }; };

/** Hold the stack: cast `o` (mode) and return its stack item; finish() lets everything resolve. */
const held = (t, me, o, mode) => { const info = me.castable(o, mode); if (!info) return null; t.running = true; me.cast(o, info); return t.stack.find(it => it.obj === o) || null; };
const finish = (t, me) => { t.running = false; t.run(); me.flush(); };
const cost = info => info ? info.cost.generic + info.cost.pips.length : null;
const logHas = (g, re) => g.log.some(l => re.test(l.text || ''));

console.log('Bestow — an Aura spell for the bestow cost; a creature again when it is not attached');
{
  const { g, put } = pod([['Boon Satyr', 'Hill Giant', 'Forest x5'], []]);
  const me = g[0]; lands(me, put, 'Forest', 5);
  const bs = put(me, 'Boon Satyr', 'hand');
  check('Boon Satyr: no creature to enchant, no bestow (the Aura spell needs a target)', !me.castable(bs, 'bestow') && !!me.castable(bs, 'hand'));
  const hg = put(me, 'Hill Giant');
  const info = me.castable(bs, 'bestow');
  check('…with a creature: bestow costs {3}{G}{G}', cost(info) === 5 && info.cost.pips.join('') === 'GG', info && info.cost);
  me.cast(bs, info); me.flush();
  check('…it is an Aura attached to Hill Giant, not a creature; Hill Giant is 7/5', bs.zone === 'battlefield' && bs.attachedTo === hg && !me.isCreature(bs) && bs.def.isAura && me.chars(hg).power === 7 && me.chars(hg).toughness === 5, { z: bs.zone, at: bs.attachedTo && bs.attachedTo.def.name, cr: me.isCreature(bs), p: me.chars(hg) });
  check('…its mana value is still 3 (the card\'s mana cost), and it has no creature types', bs.def.mv === 3 && !bs.def.subLc.includes('satyr') && bs.def.subLc.includes('aura'), [bs.def.mv, bs.def.subLc]);
  me.move(hg, 'graveyard'); me.flush();
  check('Hill Giant dies: Boon Satyr stays on the battlefield as a 4/2 enchantment creature', bs.zone === 'battlefield' && me.isCreature(bs) && !bs.def.isAura && !bs.attachedTo && me.chars(bs).power === 4 && me.chars(bs).toughness === 2 && bs.def.types.has('enchantment'), { z: bs.zone, cr: me.isCreature(bs), ch: me.chars(bs) });
  check('…and nothing is skipped', !skipsOf(me, 'Boon Satyr').length, skipsOf(me, 'Boon Satyr'));
}
{
  // 702.103e: the target is gone as it resolves — it resolves as an enchantment creature, not countered.
  const { t, g, put } = pod([['Hopeful Eidolon', 'Hill Giant', 'Plains x4'], []]);
  const me = g[0]; lands(me, put, 'Plains', 4);
  const hg = put(me, 'Hill Giant'), he = put(me, 'Hopeful Eidolon', 'hand');
  const it = held(t, me, he, 'bestow');
  check('Hopeful Eidolon: cast for bestow, Hill Giant is its target on the stack', !!it && it.ctx.auraPick && it.ctx.auraPick.host === hg && he.def.bestowed);
  me.move(hg, 'graveyard');
  finish(t, me);
  check('…Hill Giant gone in response: it enters as a 1/1 lifelink creature, not into the graveyard', he.zone === 'battlefield' && me.isCreature(he) && !he.def.bestowed && me.chars(he).power === 1 && me.chars(he).keywords.has('lifelink'), { z: he.zone, cr: me.isCreature(he), ch: me.chars(he) });
}
{
  // Countered, it is the card again in the graveyard; Celestial Archon's bonus while attached.
  const { t, g, put } = pod([['Celestial Archon', 'Hill Giant', 'Plains x7'], ['Counterspell', 'Island x2']]);
  const me = g[0], op = g[1]; lands(me, put, 'Plains', 7); lands(op, put, 'Island', 2);
  const hg = put(me, 'Hill Giant'), ca = put(me, 'Celestial Archon', 'hand');
  const info = me.castable(ca, 'bestow');
  check('Celestial Archon: bestow costs {5}{W}{W}', cost(info) === 7, info && info.cost);
  me.cast(ca, info); me.flush();
  const ch = me.chars(hg);
  check('…Hill Giant gets +4/+4, flying and first strike', ch.power === 7 && ch.toughness === 7 && ch.keywords.has('flying') && ch.keywords.has('first strike'), { p: ch.power, t: ch.toughness, kw: [...ch.keywords] });
  me.move(ca, 'hand'); me.flush(); for (const o of me.bf) o.tapped = false;
  const it = held(t, me, ca, 'bestow');
  const cs = put(op, 'Counterspell', 'hand');
  op.cast(cs, Object.assign(op.castable(cs, 'hand'), {}), { aim: it });
  finish(t, me);
  check('…bestowed and countered: it is the creature card in the graveyard', ca.zone === 'graveyard' && ca.def.isCreature && !ca.def.bestowed && !ca.def.isAura, { z: ca.zone, d: ca.def.bestowed });
}
{
  // Eidolon of Countless Battles: "this creature and enchanted creature each get +1/+1 for each creature you control and
  // +1/+1 for each Aura you control": bestowed, only Hill Giant counts the bonus (one creature, one Aura).
  const { g, put } = pod([['Eidolon of Countless Battles', 'Hill Giant', 'Plains x4'], []]);
  const me = g[0]; lands(me, put, 'Plains', 4);
  const hg = put(me, 'Hill Giant'), ei = put(me, 'Eidolon of Countless Battles', 'hand');
  me.cast(ei, me.castable(ei, 'bestow')); me.flush();
  check('Eidolon of Countless Battles bestowed: Hill Giant is 5/5 (one creature, one Aura)', me.chars(hg).power === 5 && me.chars(hg).toughness === 5 && !me.isCreature(ei), me.chars(hg));
  me.move(hg, 'graveyard'); me.flush();
  check('…Hill Giant dies: the Eidolon is a creature, 1/1 (one creature, no Aura)', ei.zone === 'battlefield' && me.isCreature(ei) && me.chars(ei).power === 1, { z: ei.zone, ch: me.chars(ei) });
  check('…nothing is skipped', !skipsOf(me, 'Eidolon of Countless Battles').length, skipsOf(me, 'Eidolon of Countless Battles'));
}
{
  // A commander with bestow (Kestia): the commander tax is owed on the bestow cost too.
  const seats = [{ deck: sim.loadDeck(Object.assign(deckOf(['Hill Giant']), { commander: 'Kestia, the Cultivator', cards: deckOf(['Hill Giant']).cards.concat([Object.assign({}, row('Kestia, the Cultivator'), { qty: 1 })]) })), name: 'P1', pilot: sim.makePilot({ interaction: 'fire' }) },
    { deck: sim.loadDeck(deckOf([])), name: 'P2', pilot: sim.makePilot({ interaction: 'fire' }) }];
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const me = t.games[0], k = me.you.command.find(o => o.def.name === 'Kestia, the Cultivator');
  for (const n of ['Forest', 'Forest', 'Plains', 'Plains', 'Island', 'Island', 'Forest', 'Plains', 'Island']) { const o = me.you.library.find(x => x.def.name === n); me.move(o, 'battlefield'); }
  const hg = me.you.library.find(x => x.def.name === 'Hill Giant'); me.move(hg, 'battlefield'); me.flush();
  me.you.commanderCasts = 1;
  const info = k && me.castable(k, 'bestow');
  check('Kestia from the command zone, cast once before: bestow costs {3}{G}{W}{U} + {2}', cost(info) === 8, info && info.cost);
  if (info) { me.cast(k, info); me.flush(); }
  check('…the commander tax counts the cast, and Kestia enchants Hill Giant (+4/+4)', me.you.commanderCasts === 2 && k.attachedTo === hg && me.chars(hg).power === 7, { casts: me.you.commanderCasts, at: k.attachedTo && k.attachedTo.def.name });
}

{
  // Bestow cards that speak of "this creature … if it's an Aura, enchanted creature … instead", "this creature and
  // enchanted creature", counters on "this Aura", and "an enchanted creature you control attacks".
  const { g, put } = pod([['Everflame Eidolon', 'Nighthowler', 'Nyxborn Hydra', 'Kestia, the Cultivator', 'Hill Giant x2', 'Mountain x4', 'Swamp x4', 'Forest x6', 'Plains', 'Island'], []]);
  const me = g[0]; lands(me, put, 'Mountain', 4); lands(me, put, 'Swamp', 4); lands(me, put, 'Forest', 6); put(me, 'Plains'); put(me, 'Island');
  const a = put(me, 'Hill Giant');
  const ev = put(me, 'Everflame Eidolon', 'hand'); me.cast(ev, me.castable(ev, 'bestow')); me.flush();
  const p0 = me.chars(a).power, rec = ev.def.activated[0]; me.activate(ev, rec, me.activatable(ev, rec)); me.flush();
  check('Everflame Eidolon bestowed, {R}: the enchanted Hill Giant gets +1/+0 instead of the Aura', me.chars(a).power === p0 + 1 && !(ev.mods || []).length, { p0, p: me.chars(a).power });
  me.move(a, 'graveyard'); me.flush(); for (const o of me.bf) o.tapped = false;
  const c0 = me.chars(ev).power; me.activate(ev, rec, me.activatable(ev, rec)); me.flush();
  check('…Hill Giant gone, Everflame is a creature: {R} pumps itself', me.isCreature(ev) && me.chars(ev).power === c0 + 1, [c0, me.chars(ev).power]);
  const b = put(me, 'Hill Giant');
  const nh = put(me, 'Nighthowler', 'hand'); me.cast(nh, me.castable(nh, 'bestow')); me.flush();
  const gyc = g.flatMap(h => h.you.graveyard).filter(o => o.def.isCreature).length;
  check('Nighthowler bestowed: the enchanted creature gets +X/+X, X the creature cards in all graveyards', gyc >= 1 && nh.attachedTo === b && me.chars(b).power === 3 + gyc && !me.isCreature(nh), { at: nh.attachedTo && nh.attachedTo.def.name, p: me.chars(b).power, gyc, gy: g.flatMap(h => h.you.graveyard).map(o => o.def.name) });
  const hy = put(me, 'Nyxborn Hydra', 'hand'); const hi = me.castable(hy, 'bestow');
  if (hi) { hi.x = 2; hi.cost.generic = 2; } if (hi) { me.cast(hy, hi); me.flush(); }
  check('Nyxborn Hydra bestowed with X=2: the Aura has two +1/+1 counters and gives +1/+1 for each', !!hi && (hy.counters || {})['+1/+1'] === 2 && hy.attachedTo && me.chars(hy.attachedTo).power >= 5, { c: hy.counters, at: hy.attachedTo && hy.attachedTo.def.name });
}
{
  const { g, put } = pod([['Kestia, the Cultivator', 'Hill Giant', 'Forest x3', 'Plains x2', 'Island x2'], []]);
  const me = g[0]; lands(me, put, 'Forest', 3); lands(me, put, 'Plains', 2); lands(me, put, 'Island', 2); const hg = put(me, 'Hill Giant');
  const k = put(me, 'Kestia, the Cultivator', 'hand'); me.cast(k, me.castable(k, 'bestow')); me.flush();
  const q0 = me.queue.length; me._emit('attack', { obj: hg, controller: 'you' });
  check('Kestia bestowed on Hill Giant: "whenever an enchanted creature you control attacks" hears Hill Giant', me.queue.length - q0 === 1 && k.attachedTo === hg, me.queue.length - q0);
  me.queue.length = q0;
}

console.log('Disturb — cast transformed from the graveyard; the back face exiles itself instead of going to a graveyard');
{
  const { g, put } = pod([['Lunarch Veteran // Luminous Phantom', 'Plains x2'], ['Murder', 'Swamp x3']]);
  const me = g[0], op = g[1]; lands(me, put, 'Plains', 2); lands(op, put, 'Swamp', 3);
  const lv = put(me, 'Lunarch Veteran // Luminous Phantom', 'hand');
  check('Lunarch Veteran: no disturb from hand', !me.castable(lv, 'disturb'));
  me.move(lv, 'graveyard');
  const info = me.castable(lv, 'disturb');
  check('…from the graveyard, disturb costs {1}{W}', cost(info) === 2 && info.cost.pips.join('') === 'W', info && info.cost);
  me.cast(lv, info); me.flush();
  check('…it is Luminous Phantom: a 1/1 flier, mana value 1 (the front face\'s), cast from the graveyard', lv.zone === 'battlefield' && lv.def.name === 'Luminous Phantom' && me.chars(lv).keywords.has('flying') && lv.def.mv === 1 && lv.castFrom === 'graveyard', { n: lv.def.name, mv: lv.def.mv, from: lv.castFrom });
  const l0 = me.you.life; const hgp = put(me, 'Plains');
  me.move(hgp, 'graveyard'); me.flush();
  me.move(lv, 'graveyard'); me.flush();
  check('…it dies: exiled instead, the front face again in exile', lv.zone === 'exile' && lv.def.name === 'Lunarch Veteran // Luminous Phantom' && !me.you.graveyard.includes(lv), { z: lv.zone, n: lv.def.name });
  check('…nothing is skipped', !skipsOf(me, 'Lunarch Veteran // Luminous Phantom').length && !skipsOf(me, 'Luminous Phantom').length, skipsOf(me, 'Lunarch Veteran // Luminous Phantom').concat(skipsOf(me, 'Luminous Phantom')));
  void l0;
}
{
  // Countered on the stack (back face up): exiled instead of put into the graveyard.
  const { t, g, put } = pod([['Malevolent Hermit // Benevolent Geist', 'Island x3'], ['Counterspell', 'Island x2']]);
  const me = g[0], op = g[1]; lands(me, put, 'Island', 3); lands(op, put, 'Island', 2);
  const mh = put(me, 'Malevolent Hermit // Benevolent Geist', 'graveyard');
  const it = held(t, me, mh, 'disturb');
  check('Malevolent Hermit cast with disturb ({2}{U}): Benevolent Geist on the stack, mana value 2', !!it && mh.def.name === 'Benevolent Geist' && mh.def.mv === 2, { n: mh.def.name, mv: mh.def.mv });
  const cs = put(op, 'Counterspell', 'hand');
  op.cast(cs, op.castable(cs, 'hand'), { aim: it });
  finish(t, me);
  check('…countered: exiled instead (its own replacement on the stack), the card front face up', mh.zone === 'exile' && mh.def.name === 'Malevolent Hermit // Benevolent Geist', { z: mh.zone, n: mh.def.name });
}
{
  // A back-face Aura: it targets as it is cast; its creature dies, the Aura goes to exile (704.5m, then its replacement).
  const { g, put } = pod([['Lantern Bearer // Lanterns\' Lift', 'Hill Giant', 'Island x3'], []]);
  const me = g[0]; lands(me, put, 'Island', 3);
  const hg = put(me, 'Hill Giant'), lb = put(me, 'Lantern Bearer // Lanterns\' Lift', 'graveyard');
  const info = me.castable(lb, 'disturb');
  me.cast(lb, info); me.flush();
  const ch = me.chars(hg);
  check('Lantern Bearer with disturb: Lanterns\' Lift enchants Hill Giant: 4/4 flying', lb.def.name === 'Lanterns\' Lift' && lb.attachedTo === hg && ch.power === 4 && ch.toughness === 4 && ch.keywords.has('flying'), { n: lb.def.name, at: lb.attachedTo && lb.attachedTo.def.name, ch });
  me.move(hg, 'graveyard'); me.flush();
  check('…Hill Giant dies: the Aura is put into a graveyard by the rules, and exiled instead', lb.zone === 'exile' && lb.def.name === 'Lantern Bearer // Lanterns\' Lift', { z: lb.zone, n: lb.def.name });
}
{
  const { g, put } = pod([['Twinblade Geist // Twinblade Invocation', 'Hill Giant', 'Plains x3'], []]);
  const me = g[0]; lands(me, put, 'Plains', 3);
  const hg = put(me, 'Hill Giant'), tg = put(me, 'Twinblade Geist // Twinblade Invocation', 'graveyard');
  me.cast(tg, me.castable(tg, 'disturb')); me.flush();
  check('Twinblade Geist with disturb ({2}{W}): Hill Giant has double strike; Twinblade Invocation is no creature', me.chars(hg).keywords.has('double strike') && !me.isCreature(tg) && tg.attachedTo === hg, [...me.chars(hg).keywords]);
  me.move(tg, 'hand'); me.flush();
  check('…returned to hand, it is the front face (Twinblade Geist, mana value 2)', tg.zone === 'hand' && tg.def.name === 'Twinblade Geist // Twinblade Invocation' && tg.def.mv === 2, tg.def.name);
}

{
  // Departed Soulkeeper: "This creature can block only creatures with flying." (printed text, not in the face's data)
  const { t, g, put } = pod([['Devoted Grafkeeper // Departed Soulkeeper', 'Island x2', 'Plains x2'], ['Hill Giant', 'Wind Drake']]);
  const me = g[0], op = g[1]; lands(me, put, 'Island', 2); lands(me, put, 'Plains', 2);
  const ds = put(me, 'Devoted Grafkeeper // Departed Soulkeeper', 'graveyard');
  me.cast(ds, me.castable(ds, 'disturb')); me.flush();
  const hg = put(op, 'Hill Giant'), wd = put(op, 'Wind Drake');
  check('Devoted Grafkeeper with disturb: Departed Soulkeeper blocks Wind Drake (flying), not Hill Giant', ds.def.name === 'Departed Soulkeeper' && t.canBlock(me, ds, op, wd) && !t.canBlock(me, ds, op, hg), { n: ds.def.name });
}
{
  // Brinebound Gift: "Whenever this Aura enters or enchanted creature becomes the target of an Aura spell, create a 1/1 Spirit."
  const { g, put } = pod([['Brine Comber // Brinebound Gift', 'Lantern Bearer // Lanterns\' Lift', 'Hill Giant', 'Island x4', 'Plains x2'], []]);
  const me = g[0]; lands(me, put, 'Island', 4); lands(me, put, 'Plains', 2);
  const hg = put(me, 'Hill Giant');
  const spirits = () => me.you.battlefield.filter(o => o.def.isToken && o.def.subLc.includes('spirit')).length;
  const bg = put(me, 'Brine Comber // Brinebound Gift', 'graveyard');
  me.cast(bg, me.castable(bg, 'disturb')); me.flush();
  check('Brine Comber with disturb: Brinebound Gift enchants Hill Giant and makes a Spirit as it enters', bg.attachedTo === hg && spirits() === 1, { at: bg.attachedTo && bg.attachedTo.def.name, n: spirits() });
  for (const o of me.you.battlefield) o.tapped = false;
  const lb = put(me, 'Lantern Bearer // Lanterns\' Lift', 'graveyard');
  me.cast(lb, me.castable(lb, 'disturb')); me.flush();
  check('…an Aura spell targets Hill Giant: another Spirit', lb.attachedTo === hg && spirits() === 2, spirits());
}
{
  // Back faces this engine does not play whole: never cast with disturb, and named in the not-read list.
  const { g, put } = pod([['Binding Geist // Spectral Binding', 'Faithbound Judge // Sinner\'s Judgment', 'Hill Giant', 'Island x3', 'Plains x7'], ['Hill Giant']]);
  const me = g[0]; lands(me, put, 'Island', 3); lands(me, put, 'Plains', 7); put(me, 'Hill Giant'); put(g[1], 'Hill Giant');
  const bgz = put(me, 'Binding Geist // Spectral Binding', 'graveyard'), fj = put(me, 'Faithbound Judge // Sinner\'s Judgment', 'graveyard');
  me.audit(bgz); me.audit(fj);
  // (e3e415 band64: Spectral Binding's "Enchanted creature gets -2/-0" is read now: cast with disturb, sim-part-trip3-test plays it)
  check('Spectral Binding (an Aura that weakens): castable with disturb, no disturb skip', !!me.castable(bgz, 'disturb') && !skipsOf(me, 'Binding Geist // Spectral Binding').some(r => /disturb face not read/.test(r)), [skipsOf(me, 'Binding Geist // Spectral Binding')]);
  // (e2: Sinner's Judgment's "enchanted player loses the game" is read now under its branch: cast with disturb, sim-part-e2-test plays it)
  check('Sinner\'s Judgment: castable with disturb, no disturb skip', !!me.castable(fj, 'disturb') && !skipsOf(me, 'Faithbound Judge // Sinner\'s Judgment').some(r => /disturb face not read/.test(r)), [skipsOf(me, 'Faithbound Judge // Sinner\'s Judgment')]);
}

console.log('Prototype — the smaller cost, colour and size on the stack and battlefield; the card elsewhere');
{
  const { g, put } = pod([['Steel Seraph', 'Plains x6'], []]);
  const me = g[0]; lands(me, put, 'Plains', 3);
  const ss = put(me, 'Steel Seraph', 'hand');
  check('Steel Seraph with three lands: not castable for {6}, castable prototyped for {1}{W}{W}', !me.castable(ss, 'hand') && cost(me.castable(ss, 'prototype')) === 3);
  me.cast(ss, me.castable(ss, 'prototype')); me.flush();
  const ch = me.chars(ss);
  check('…a 3/3 white flier with mana value 3', ss.zone === 'battlefield' && ch.power === 3 && ch.toughness === 3 && ch.keywords.has('flying') && ss.def.colors.join('') === 'W' && ss.def.mv === 3, { ch, c: ss.def.colors, mv: ss.def.mv });
  check('…it has no vigilance of its own (only the choice it offers)', !ch.keywords.has('vigilance'), [...ch.keywords]);
  me.move(ss, 'graveyard'); me.flush();
  check('…in the graveyard it is the card: colourless, mana value 6, 5/4', ss.def.mv === 6 && !ss.def.colors.length && ss.def.basePower === 5 && ss.def.baseToughness === 4 && !ss.def.prototyped, { mv: ss.def.mv, c: ss.def.colors });
}
{
  const { g, put } = pod([['Boulderbranch Golem', 'Forest x7'], []]);
  const me = g[0]; lands(me, put, 'Forest', 7);
  const bg = put(me, 'Boulderbranch Golem', 'hand');
  let l0 = me.you.life;
  me.cast(bg, me.castable(bg, 'prototype')); me.flush();
  check('Boulderbranch Golem prototyped ({3}{G}, 3/3): gain 3 life', me.you.life - l0 === 3 && me.chars(bg).power === 3, me.you.life - l0);
  me.move(bg, 'hand'); me.flush();
  for (const o of me.bf) o.tapped = false;
  l0 = me.you.life;
  me.cast(bg, me.castable(bg, 'hand')); me.flush();
  check('…back in hand it is the card; cast for {7}, a 6/5: gain 6 life', me.you.life - l0 === 6 && me.chars(bg).power === 6 && bg.def.mv === 7, me.you.life - l0);
}
{
  // Copies keep the prototype (718.3c): Skitterbeam Battalion's token copies are 2/2s; Clone copying a prototyped Fleshgorger is a 3/3.
  const { g, put } = pod([['Skitterbeam Battalion', 'Mountain x5'], []]);
  const me = g[0]; lands(me, put, 'Mountain', 5);
  const sb = put(me, 'Skitterbeam Battalion', 'hand');
  me.cast(sb, me.castable(sb, 'prototype')); me.flush();
  const toks = me.bf.filter(o => o.isToken && o.def.name === 'Skitterbeam Battalion');
  check('Skitterbeam Battalion prototyped: two token copies, each a prototyped 2/2 with mana value 5', toks.length === 2 && toks.every(o => me.chars(o).power === 2 && me.chars(o).toughness === 2 && o.def.mv === 5), toks.map(o => [me.chars(o).power, o.def.mv]));
  check('…nothing is skipped', !skipsOf(me, 'Skitterbeam Battalion').length, skipsOf(me, 'Skitterbeam Battalion'));
}
{
  const { g, put } = pod([['Phyrexian Fleshgorger', 'Clone', 'Swamp x3', 'Island x4'], []]);
  const me = g[0]; lands(me, put, 'Swamp', 3); lands(me, put, 'Island', 4);
  const pf = put(me, 'Phyrexian Fleshgorger', 'hand');
  me.cast(pf, me.castable(pf, 'prototype')); me.flush();
  const cl = put(me, 'Clone', 'hand'); me.cast(cl, me.castable(cl, 'hand')); me.flush();
  check('Clone copying a prototyped Phyrexian Fleshgorger: a 3/3 with mana value 3, menace and lifelink', cl.zone === 'battlefield' && me.chars(cl).power === 3 && cl.def.mv === 3 && me.chars(cl).keywords.has('lifelink'), { z: cl.zone, ch: me.chars(cl), mv: cl.def.mv });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
