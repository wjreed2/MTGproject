'use strict';
// engine2/sim — damage as trigger events (CR 120, 603.2c).
//
// Every place damage is dealt (Game#damageCreature, #damagePermanent, #damageOpp, #damageYou, Table#duel, combat damage
// to a planeswalker) records { src, to | pl, amount, combat, step } into the open damage batch (Game#dmgBatch). Damage
// dealt at the same time is one batch: what one effect (one OPS call) deals, or one combat damage step. When the batch
// closes, Game#dispatchDamage asks every "deals damage" / "is dealt damage" trigger at the table how many times the
// batch sets it off (`instances`), with "that much" = the damage of that instance. Prevented damage (0) is never recorded.
//
// The trigger is read from its own text (the IR's subject/condition fields are inconsistent for these): `spec(rec, def)`
// returns null when a wording is not understood; Game#audit then keeps the card blocking.
//
// Batching (603.2c and the rulings: Boros Reckoner, Spirit Link, Phyrexian Obliterator):
// - "<source> deals damage to <a recipient>": once per source and recipient, that recipient's damage.
// - "<source> deals damage" (no recipient) or to a plural recipient ("your opponents", "one or more …"): once per source.
// - "<recipient> is dealt damage": once per recipient, the damage from all sources together ("by a single source": per source).
// - "one or more <…>" as the subject: once per batch.

// P30: the wording (heads, sides, amounts, combat or not, the restated condition) is read in read/trigger_damage.js;
// this file decides from its fields only.
const TD = require('./read/trigger_damage');
const { headOf, selector, anySelector, condRead } = TD;
/** The reading of a damage trigger, or null when it is unread (or a keyword's: renown, poisonous). */
function spec(rec, def) { const rd = TD.read(rec, def); return rd && !rd.unread && !rd.kw ? rd : null; }

/**
 * The instances of this trigger in a batch: [{ amount, obj, src, to, pl, combat }] (empty: it does not trigger).
 * g: the trigger's controller; src: the trigger's source; batch: records of one damage step.
 */
function instances(g, src, rec, batch) {
  const sp = spec(rec, src.def);
  if (!sp) return [];
  const T = g.table;
  if (sp.yourTurn && T && T.active !== g) return [];
  const recs = batch.filter(r => r.amount > 0 && (sp.combat == null || !!r.combat === sp.combat) && (!sp.firstTime || r.first) && (!sp.excess || r.excess > 0) && (!sp.fight || r.fight));
  const side = r => ({ obj: r.to || null, pl: r.to ? null : r.pl, ctl: r.to ? (r.to.home || r.by) : null, dealer: r.src || null });   // (dealer: T326 "to its owner", read/trigger_damage.js)
  const srcSide = r => ({ obj: r.src || null, pl: null, ctl: r.srcCtl });
  const okFrom = r => !sp.from || sp.from.test(g, src, srcSide(r));
  const okTo = r => !sp.to || sp.to.test(g, src, side(r));
  const hit = recs.filter(r => okFrom(r) && okTo(r) && (!sp.onlyTarget || onlyTargetOk(g, r)));
  if (!hit.length) return [];
  const keyTo = r => r.to || r.pl;
  const groups = new Map();
  const add = (k, r) => { let x = groups.get(k); if (!x) groups.set(k, (x = [])); x.push(r); };
  const allOne = (sp.form === 'source' && sp.from && sp.from.plural) || (sp.form === 'recipient' && sp.to && sp.to.plural);
  for (const r of hit) {
    if (allOne) add(sp.form === 'source' && sp.to && !sp.to.plural ? keyTo(r) : 'all', r);
    else if (sp.form === 'source') add(sp.to && !sp.to.plural ? pairKey(r) : srcKey(r), r);
    else add(sp.bySource ? pairKey(r) : keyTo(r), r);
  }
  const out = [];
  for (const rs of groups.values()) {
    const amount = rs.reduce((n, r) => n + (sp.excess ? r.excess : r.amount), 0);   // (excess: "that much" is the excess)
    if (sp.min != null && amount < sp.min) continue;
    if (sp.exact != null && amount !== sp.exact) continue;
    if (sp.eqTough && !(rs[0].to && rs[0].tough != null && amount === rs[0].tough)) continue;
    // b26 (Matoc, Lavamancer): "if at least one permanent or player was dealt exactly 2 of that damage": one recipient's share
    if (sp.monarch && !(g.you && g.you.monarch) && !rs.some(r => r.wasMonarch)) continue;   // tw a33 (Tamiyo, Upriser Crowned): "while you're the monarch" as the damage was dealt (r.wasMonarch: the combat hit that takes the crown is its own trigger, 724.2)
    if (sp.anyExact != null) { const per = new Map(); for (const r of rs) per.set(keyTo(r), (per.get(keyTo(r)) || 0) + r.amount); if (![...per.values()].some(v => v === sp.anyExact)) continue; }
    if (sp.anyBy && !rs.some(r => sp.anyBy.test(g, src, srcSide(r)))) continue;   // T281: "if any of that damage was dealt by <a source>"
    const r0 = rs[0];
    // "it" / "that creature": the other object for a trigger about its own source ("whenever this creature deals damage
    // to a creature, destroy that creature"); the source for "a creature deals damage to you, destroy it"; the creature dealt
    // damage for "whenever a creature you control is dealt damage, put a counter on it".
    let obj;
    if (sp.form === 'recipient') obj = r0.to || null;
    else if (sp.from && (sp.from.self || sp.from.attached)) obj = r0.to || r0.src;
    else obj = r0.src;
    const pl = r0.to ? null : r0.pl;
    out.push({ amount, obj, source: r0.src, sourceCtl: r0.srcCtl, to: r0.to || null, victim: pl, opp: pl && pl !== g ? oppRec(g, pl) : undefined,
      combat: !!r0.combat, records: rs, controller: 'you' });
  }
  return out;
}
/** T326 (Imodane): the spell that dealt this damage (resolving, or still on the stack) has exactly one target, the creature dealt it. */
function onlyTargetOk(g, r) {
  const T = g.table; if (!T || !r.src || !r.to) return false;
  const it = (T.resolving && T.resolving.obj === r.src && T.resolving) || (T.stack || []).find(x => x.obj === r.src);
  if (!it || !it.ctx || !it.ctx.picked) return false;
  const all = [...new Set([...it.ctx.picked.values()].flat())];
  return all.length === 1 && all[0] === r.to && (r.to.home || g).isCreature(r.to);
}
const ids = new WeakMap(); let nid = 0;
const idOf = o => { if (!o || typeof o !== 'object') return String(o); let k = ids.get(o); if (!k) ids.set(o, (k = ++nid)); return k; };
function pairKey(r) { return idOf(r.src) + '>' + idOf(r.to || r.pl); }
function srcKey(r) { return 's' + idOf(r.src); }
function oppRec(g, pl) { return (g.opps || []).find(p => p === pl || p.game === pl) || undefined; }

/**
 * For the card pass: a one-record batch that sets this trigger off (a real event of its kind, among the objects at the
 * table), or null when none can be made.
 */
function synth(g, src, rec) {
  const sp = spec(rec, src.def);
  if (!sp) return null;
  const first = synthTry(g, src, rec, sp, false);
  if (first) return first;
  // Nothing at the table fits: an unattached Aura / Equipment is put on a creature of its controller's, every seat gets a 2/2
  // creature token, a red instant stands in for "a spell", creature cards in the libraries for a typed source.
  const { tokenDef } = require('./cards');
  const T = g.table, games = T ? T.games.filter(h => !h.eliminated) : [g];
  for (const h of games) if (!h.bf.some(o => h.isCreature(o))) h.createToken(tokenDef({ name: 'Soldier', types: 'Creature — Soldier', pt: '2/2', colors: ['W'] }));
  // P30: and one with a +1/+1 counter (power above its base): "a creature you control with a +1/+1 counter on it" (Bred for the
  // Hunt), "each with power greater than its base power" (Kutzil)
  for (const h of games) { const tk = h.createToken(tokenDef({ name: 'Soldier', types: 'Creature — Soldier', pt: '2/2', colors: ['W'] })); const o = (tk && tk.def ? tk : null) || h.bf[h.bf.length - 1]; if (o && h.isCreature(o)) h.addCounter(o, '+1/+1', 1); }
  if ((src.def.isAura || src.def.isEquipment) && !src.attachedTo) src.attachedTo = g.bf.find(o => g.isCreature(o) && o !== src) || null;
  g.dirty();
  return synthTry(g, src, rec, sp, true);
}
function synthTry(g, src, rec, sp, wide) {
  const T = g.table, games = T ? T.games.filter(h => !h.eliminated) : [g];
  const opp = g.opps.find(p => p.game && !p.game.eliminated);
  const objs = [];
  for (const h of games) for (const o of h.bf) objs.push([o, h]);
  const sources = [[src, src.home || g], src.attachedTo ? [src.attachedTo, src.attachedTo.home || g] : null].filter(Boolean).concat(objs);
  for (const h of games) for (const o of h.you.hand.concat(h.you.library.slice(0, 30))) if (o.def.types.has('instant') || o.def.types.has('sorcery')) { sources.push([o, h]); break; }
  if (wide) {
    const { tokenDef } = require('./cards');
    sources.push([{ id: 'synth-spell', home: g, zone: 'stack', def: tokenDef({ name: 'Shock', types: 'Instant', colors: ['R'] }) }, g]);
    // c5c34c: a stand-in source of the kinds heads name (never on the battlefield, like the Shock): a colorless 2/2 artifact creature
    // Vampire Ally Spider Pirate Vehicle with deathtouch and skulk, renowned, its controller's commander
    { const sd = tokenDef({ name: 'Stand-in', types: 'Artifact Creature — Vampire Ally Spider Pirate Vehicle', pt: '2/2', colors: [], abilities_text: 'Deathtouch' }); if (sd.keywords && !sd.keywords.has('skulk')) sd.keywords.set('skulk', null);   // (a token's words give no skulk)
      for (const h of games) sources.push([{ id: 'synth-standin-' + h.seat, home: h, zone: 'battlefield', def: sd, counters: null, isCommander: true, renowned: true, turnedUpKey: h.turnKey, standIn: true }, h]); }   /* (house lock, Kaust: "that was turned face up this turn") */
    for (const h of games) for (const o of h.you.library) if (o.def.isCreature) sources.push([o, h]);
  }
  // (c5c34c, Hoard Hauler "deals combat damage to a player, create a Treasure token for each artifact they control": an opponent
  // first; a source's own controller only when no other player fits)
  const players = games.filter(h => h !== g).concat(games.includes(g) ? [g] : []).concat(T ? [] : g.opps);
  const tos = [[src, null], src.attachedTo ? [src.attachedTo, null] : null].filter(Boolean).concat(objs.map(([o]) => [o, null])).concat(players.map(p => [null, p]));
  // c5c34c (Spider-Slayer "deals damage to a Spider"): the stand-in creatures as recipients too
  if (wide) for (const [o] of sources) if (o && o.standIn) tos.push([o, null]);
  // c5c34c (Hooded Blightfang "deals damage to a planeswalker"): a stand-in planeswalker on each seat (never on the battlefield)
  if (wide) { const { tokenDef } = require('./cards'); const pd = tokenDef({ name: 'Stand-in Walker', types: 'Legendary Planeswalker — Standin', colors: [] });
    for (const h of games) tos.push([{ id: 'synth-walker-' + h.seat, home: h, zone: 'battlefield', def: pd, counters: { loyalty: 5 }, standIn: true }, null]); }
  const amounts = [sp.exact != null ? sp.exact : sp.min != null ? sp.min : 2];
  for (const combat of sp.combat == null ? [false, true] : [sp.combat]) for (const [s, sc] of sources) for (const [to, pl] of tos) {
    if (to === s) continue;
    const r = { src: s, srcCtl: sc, by: sc, to, pl, amount: amounts[0], combat, first: true };
    if (sp.excess && to) r.excess = 1;   // t326 (Aegar, the Freezing Flame): "is dealt excess damage": a record with some excess
    // c5c34c: "damage to a creature equal to that creature's toughness" (r.tough)
    if (wide && to && sp.eqTough) { const tt = (to.home || g).chars(to).toughness; if (Number.isFinite(tt) && tt > 0) { r.amount = tt; r.tough = tt; } }
    if (instances(g, src, rec, [r]).length) return [r];
  }
  return null;
}

module.exports = { spec, instances, condRead, synth, headOf, selector, anySelector };
