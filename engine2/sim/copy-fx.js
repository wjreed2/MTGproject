'use strict';
// T234: copy effects on a permanent already on the battlefield (707.2, layer 1: 613.2a), each with its own duration.
//
// A permanent that "becomes a copy of" something keeps a list `o.copyFx` of the copy effects on it, in timestamp order
// (613.7): { def, base, until, by, tid }. Its definition is the newest one's (`def`, which carries its 707.9b exceptions;
// `base` is what a copy of it copies: copiableOf). `o.copyUnder` is what it was before the first of them (its own card, or the
// copy it entered as: 707.4 / 614.1c), and comes back when the last one ends. When one that is not the newest ends, the newer
// ones still apply (Shapesharer copied until your next turn, then a copy until end of turn on top: at cleanup it is the first
// copy again).
//
// until: null (for good), 'eot' (the cleanup step, 514.2), 'next_turn' (the start of player `by`'s next turn, 611.2b),
// 'next_end' (the beginning of the next end step: Niko, Light of Hope).
// The permanent leaving the battlefield ends them all (400.7: Game#move clears copyFx / copyUnder with frontDef / cloneOf).

const LAY = require('./layers');

/** `self` becomes a copy: definition `nd` (with its exceptions), copiable values `base`, for `until` made by player `by`. */
function apply(g, self, nd, base, until, by) {
  const h = self.home || g;
  LAY.lift(h, self);
  if (!self.copyFx || !self.copyFx.length) {
    // an "enter as a copy until end of turn" (Game#_entered, cloneUntil true) is the first entry of the list
    if (self.cloneOf && self.frontDef && self.cloneUntil === true) {
      self.copyUnder = { def: self.frontDef, frontDef: null, cloneOf: null };
      self.copyFx = [{ def: self.def, base: self.cloneOf, until: 'eot', by: null, tid: null }];
    } else { self.copyUnder = { def: self.def, frontDef: self.frontDef || null, cloneOf: self.cloneOf || null }; self.copyFx = []; }
  }
  const T = g.table;
  self.copyFx.push({ def: nd, base, until: until || null, by: by || g, tid: T && T.turnId ? T.turnId() : g.turnKey, ph: (T && T.step) || g.phase });
  // the card under every copy, which Game#move puts back as it leaves (its front face if it has one; a clone's own card)
  if (!self.frontDef) self.frontDef = LAY.own(self);
  show(self);
  h.dirty(); LAY.sync(h);
}

/** Its definition from the list (the newest copy effect), or back to what it was under them. */
function show(o) {
  const top = o.copyFx[o.copyFx.length - 1];
  if (top) { o.def = top.def; o.cloneOf = top.base; o.cloneUntil = o.copyFx.some(x => x.until) ? top.until || 'perm' : null; return; }
  const u = o.copyUnder;
  o.def = u.def; o.frontDef = u.frontDef; o.cloneOf = u.cloneOf; o.cloneUntil = null;
  o.copyFx = null; o.copyUnder = null;
}

/** Ends the copy effects on `o` that `gone(entry)` says are over. True when what it is changed. */
function end(h, o, gone) {
  if (!o.copyFx || !o.copyFx.length) {
    // an "enter as a copy until end of turn" with nothing on top of it (Game#_entered)
    if (o.cloneUntil === true && o.frontDef && gone({ until: 'eot', by: null })) { LAY.lift(h, o); o.def = o.frontDef; o.frontDef = null; o.cloneUntil = null; o.cloneOf = null; h.note(`    ${o.def.name} is itself again`); h.dirty(); return true; }
    return false;
  }
  if (!o.copyFx.some(gone)) return false;
  const was = o.def.name;
  LAY.lift(h, o);
  o.copyFx = o.copyFx.filter(x => !gone(x));
  show(o);
  h.note(`    ${was}: a copy effect ends; it is ${o.def.name}${o.cloneOf ? ' (a copy)' : ''} again`);
  h.dirty(); if (h.table) h.table.crossDirty = true;
  return true;
}

/** Every permanent at the table: end what `gone` says. */
function sweep(g, gone) {
  let any = false;
  for (const h of g.table ? g.table.games : [g]) { let mine = false; for (const o of h.bf) if (end(h, o, gone)) mine = true; if (mine) { any = true; h.dirty(); } }
  if (any) LAY.sync(g);
  return any;
}

const endTurn = g => sweep(g, x => x.until === 'eot');
const endNextTurn = g => sweep(g, x => x.until === 'next_turn' && x.by === g);
/** The beginning of an end step: "until the next end step" made before this end step began ends. */
function endStep(g) {
  const T = g.table, tid = T && T.turnId ? T.turnId() : g.turnKey;
  return sweep(g, x => x.until === 'next_end' && !(x.tid === tid && x.ph === 'end'));
}

/** e2 (Assimilation Aegis): "for as long as this Equipment remains attached to it": ends once it is not (left, or moved on). */
const endUnattached = g => sweep(g, x => !!(x.until && x.until.attachedBy) && (x.until.attachedBy.zone !== 'battlefield' || (x.until.attachedBy.bfEntries || 0) !== x.until.entry || (!x.until.whileOnBf && x.until.attachedBy.attachedTo !== x.until.host)));   // (ea806f whileOnBf, Secret Invasion: "until this Aura leaves the battlefield", wherever it is attached)
/** T326 (Zygon Infiltrator): "for as long as that creature remains tapped": ends once it untaps or leaves the battlefield. */
const endUntapped = g => sweep(g, x => !!(x.until && x.until.tappedOf) && (x.until.tappedOf.zone !== 'battlefield' || (x.until.tappedOf.bfEntries || 0) !== x.until.entry || !x.until.tappedOf.tapped));
module.exports = { apply, end, sweep, endTurn, endNextTurn, endStep, endUnattached, endUntapped };
