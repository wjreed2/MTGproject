'use strict';
// Auras that say "Enchanted creature loses all abilities and is a <colour> <Type> creature with base power and toughness
// N/N" (Amphibian Downpour, Eaten by Piranhas, Frogify, Kenrith's Transformation …), on anyone's creature.
//
// What the rules make of that sentence while the Aura is attached:
//   - 205.1a: "is a … creature" sets its card types (creature only: an artifact or land creature is no longer an artifact
//     or a land, and the subtypes that went with those types go too) and its creature types (only the ones named);
//     supertypes stay (it is still legendary).
//   - 105.3: it is the colour named and no other.
//   - 613.1f (layer 6): it loses every ability it has when the Aura's effect starts — its own, and any it was given by an
//     effect with an earlier timestamp (a counter, an Equipment, an until-end-of-turn grant). An ability it is given
//     afterwards (a later timestamp) it has.
//   - 613.4b (layer 7b): its base power and toughness are N/N; counters and other changes to its size still apply.
//   - It keeps its name, mana cost, counters, damage, controller and owner; a copy of it copies none of this (707.2).
//
// How: while the Aura is on it the permanent's `def` is a plain creature def with only those characteristics (so every
// reader of types, colours, abilities and keywords sees the 1/1 it is), the real one kept in `obj.blank.def0`. The Aura
// is attached for real, on its controller's battlefield, whoever controls the creature. Game#sbaPass keeps the two in
// step (sync): the Aura leaves, the creature leaves (a new object when it returns, 400.7), or the Aura moves.

// P23: the wording is read by read/change_type.js and applied by layers.js (every layer, any number of effects in
// timestamp order). What stays here is the timestamp counter and the record a permanent that lost its abilities carries
// (`obj.blank`: when, and what it had been given until then), which layers.js makes and ends.
function parse(def) { def.blankAura = null; def.blankStatic = null; }

const stamp = g => { const T = g.table || g; return (T.tsSeq = (T.tsSeq || 0) + 1); };

/** The effect ends: the permanent is itself again (still the same object). */
function lift(g, host) {
  const b = host.blank, hh = host.home || g;
  if (!b) return;
  host.def = b.def0; host.blank = null;
  if (host.zone === 'battlefield' && (host.bfEntries || 0) === b.entry) for (const k of ['gained', 'gainedActs', 'gainedMana']) if (b[k]) host[k] = b[k].concat(host[k] || []);
  if (b.aura && b.aura.blanks === host) b.aura.blanks = null;
  hh.dirty(); g.dirty(); if (g.table) g.table.crossDirty = true;
}

const holds = host => !!(host.blank && host.blank.lay);
/** State check: layers.js keeps these in step (Game#sbaPass calls it next). */
function sync() { return false; }
const apply = () => false;
const recOf = () => null;

module.exports = { parse, apply, lift, sync, holds, stamp, recOf };
