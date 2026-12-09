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

// The same for a static of a permanent (Poppet Factory): "Creature tokens you control lose all abilities and have base power
// and toughness 3/3." Only abilities and base P/T change (types, colours and subtypes stay). The effect's timestamp is the
// source's (613.7a; a transformed permanent gets a new one, 613.7g); it holds while the source is on the battlefield under
// the same controller as the permanent and the permanent still fits. `host.blank.from` is the source.
const STATIC_RE = /^((?:other )?(?:[a-z]+ )*?creature(?: token)?s|tokens) you control lose all abilities and have base power and toughness (\d+)\/(\d+)\.?$/i;

const COL = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const RE = /^enchanted creature loses all abilities and is an? ((?:(?:white|blue|black|red|green|colorless)(?:,? and | ))*)((?:[A-Z][a-z'-]+ )+)creature with base power and toughness (\d+)\/(\d+)(?: named ([^.\n]+))?\.?\s*$/im;

function parse(def) {
  def.blankAura = null; def.blankStatic = null;
  for (const r of def.statics || []) {
    const sm = STATIC_RE.exec(String((r.a && r.a.text) || '').trim());
    if (!sm || !r.a.applies_to) continue;
    r.blank = true;
    def.blankStatic = { rec: r, filter: Object.assign({}, r.a.applies_to, { controller: null, all: null }), other: /^other /i.test(sm[1]), p: +sm[2], t: +sm[3] };
  }
  if (!def.isAura) return;
  const m = RE.exec(String(def.text || '').replace(/\([^)]*\)/g, '').replace(/[ \t]+$/gm, ''));
  if (!m) return;
  const rec = def.statics.find(r => /\bloses all abilities and is an? /i.test(String(r.a.text || '')));
  if (!rec) return;
  rec.blank = true;                                          // Game#continuous lists it and applies nothing of its own
  def.blankAura = {
    colors: m[1].toLowerCase().split(/[^a-z]+/).filter(w => COL[w]).map(w => COL[w]),
    subs: m[2].trim().split(/\s+/), p: +m[3], t: +m[4], named: m[5] ? m[5].trim() : null, rec,
  };
}

const stamp = g => { const T = g.table || g; return (T.tsSeq = (T.tsSeq || 0) + 1); };

/** The plain creature the permanent is while the Aura is on it: one def per (real def, Aura wording). */
function blankDef(base, spec) {
  const key = spec.keep ? '_blankS_' + spec.p + '_' + spec.t : '_blank_' + spec.colors.join('') + '_' + spec.subs.join('_') + '_' + spec.p + '_' + spec.t + (spec.named ? '_n_' + spec.named : '');
  if (Object.prototype.hasOwnProperty.call(base, key)) return base[key];
  const cap = w => w[0].toUpperCase() + w.slice(1);
  const supers = [...(base.supertypes || [])].map(cap).join(' ');
  // (a static's: the permanent's own card types, subtypes and colours stay; only abilities and base P/T change)
  const line = spec.keep ? [...(base.supertypes || []), ...(base.types || [])].map(cap).join(' ') + ((base.subtypes || []).length ? ' — ' + base.subtypes.join(' ') : '')
    : (supers ? supers + ' ' : '') + 'Creature — ' + spec.subs.join(' ');
  const plain = require('./cards').tokenDef({ name: spec.named || base.name, types: line, pt: spec.p + '/' + spec.t, colors: spec.keep ? (base.colors || []).slice() : spec.colors.slice(), abilities_text: '' });
  const d = Object.assign(Object.create(plain), {
    name: spec.named || base.name, isToken: !!base.isToken, cost: base.cost, mv: base.mv, oracleId: base.oracleId || null, qty: base.qty, layout: base.layout,
    frontName: base.frontName, isBack: base.isBack, noCost: base.noCost, keywords: new Map(), text: '', faceText: '', blankOf: base, tokenMana: null, unmodelledText: null,
  });
  Object.defineProperty(base, key, { value: d, enumerable: false });
  return d;
}

/** The Aura `aura` (g's) starts working on `host`. */
function apply(g, aura, host, from) {
  const spec = from ? Object.assign({ keep: true }, from.def.blankStatic) : aura.def.blankAura, hh = host.home || g;
  if (!spec || host.zone !== 'battlefield') return false;
  if (host.blank) lift(g, host);                             // a newer one decides what it is now
  host.blank = { aura, from: from || null, def0: host.def, ts: from ? (from.ts || 0) : stamp(g), entry: host.bfEntries || 0, ctrs: new Set(Object.keys(host.counters || {}).filter(k => host.counters[k] > 0)),
    gained: host.gained || null, gainedActs: host.gainedActs || null, gainedMana: host.gainedMana || null };
  host.gained = host.gainedActs = host.gainedMana = null;    // what it had been given so far is lost with the rest
  host.def = blankDef(host.def, spec);
  if (aura) aura.blanks = host;
  hh.dirty(); g.dirty(); if (g.table) g.table.crossDirty = true;
  return true;
}

/** The effect ends: the permanent is itself again (still the same object). */
function lift(g, host) {
  const b = host.blank, hh = host.home || g;
  if (!b) return;
  host.def = b.def0; host.blank = null;
  if (host.zone === 'battlefield' && (host.bfEntries || 0) === b.entry) for (const k of ['gained', 'gainedActs', 'gainedMana']) if (b[k]) host[k] = b[k].concat(host[k] || []);
  if (b.aura && b.aura.blanks === host) b.aura.blanks = null;
  hh.dirty(); g.dirty(); if (g.table) g.table.crossDirty = true;
}

/** Does this effect still hold: its Aura on the battlefield, attached to this very permanent, with its own text? */
const staticHolds = (src, host) => {
  const h = host.home, bs = src && src.def.blankStatic;
  if (!bs || src.zone !== 'battlefield' || src.phasedOut || src.neutered || src.blank || src.home !== h || host.zone !== 'battlefield') return false;
  if (bs.other && src === host) return false;
  const F = require('./filter'), d0 = host.blank ? host.blank.def0 : host.def, d1 = host.def;
  host.def = d0;
  try { return F.matches(h, bs.filter, host, src); } finally { host.def = d1; }
};
const holds = host => { if (host.blank && host.blank.from) return staticHolds(host.blank.from, host);
  const b = host.blank, a = b && b.aura; return !!(a && a.zone === 'battlefield' && a.attachedTo === host && a.def.blankAura && !a.phasedOut); };

/** State check for seat g (Game#sbaPass): end what no longer holds; start what an attached Aura of g's has not started. */
function sync(g) {
  let changed = false;
  const T = g.table;
  for (const h of T ? T.games : [g]) for (const o of h.bf) if (o.blank && o.blank.aura && (o.blank.aura.home || g) === g && !holds(o)) { lift(g, o); changed = true; }
  // a static's (Poppet Factory): what no longer fits loses it; what fits and has none (no Aura's either) gets it, from the
  // newest such source (613.7a: its timestamp)
  for (const o of g.bf) if (o.blank && o.blank.from && !holds(o)) { lift(g, o); changed = true; }
  const srcs = g.bf.filter(x => x.def.blankStatic && x.zone === 'battlefield' && !x.phasedOut && !x.neutered && !x.blank);
  if (srcs.length) for (const o of g.bf) {
    if (o.blank && !o.blank.from) continue;                  // an Aura's (blank.js above): not mixed with a static's
    const fit = srcs.filter(x => staticHolds(x, o)).sort((a, b) => (b.ts || 0) - (a.ts || 0))[0];
    if (!fit || (o.blank && o.blank.from === fit && o.blank.ts === (fit.ts || 0))) continue;
    if (apply(g, null, o, fit)) changed = true;
  }
  for (const a of g.bf) {
    const host = a.def.blankAura && a.attachedTo;
    if (!host || host.zone !== 'battlefield' || host.blank && holds(host)) continue;
    if (apply(g, a, host)) changed = true;
  }
  return changed;
}

/** Effect coverage: the Aura's sentence applied to something (called from Game#_chars for the permanent it is on). */
const recOf = host => (host.blank && host.blank.from && host.blank.from.def.blankStatic ? host.blank.from.def.blankStatic.rec : host.blank && host.blank.aura && host.blank.aura.def.blankAura ? host.blank.aura.def.blankAura.rec : null);

module.exports = { parse, apply, lift, sync, holds, stamp, recOf, RE };
