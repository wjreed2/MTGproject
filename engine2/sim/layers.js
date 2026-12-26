'use strict';
// P23: what a permanent IS while effects change its types, colours, abilities or base size (613).
//
// Every such effect is a set of fields (`sp`, read once by read/change_type.js): from a spell or ability that resolved
// (kept on the permanent, `obj.fx`), or from a static ability of a permanent on the battlefield (`def.rdShape`). All of
// them that apply to one permanent are put in timestamp order (613.7: a resolved effect's is when it was made, a static
// ability's is its source's, an Aura's or Equipment's is when it became attached) and applied layer by layer:
//   613.1d  types: card types, subtypes, supertypes (205.1a / 205.1b; a land made a basic land type, 305.7)
//   613.1e  colours
//   613.1f  abilities lost ("loses all abilities": everything it had, and what it was given before that timestamp)
//   613.4b  base power and toughness (after characteristic-defining abilities, 613.4a; before counters and pumps, 613.4c)
// What comes out is the permanent's `def` for as long as the effects hold: a definition derived from its real one
// (`obj.shape.def0`), so everything that reads types, colours, abilities or keywords off `obj.def` sees what it is now.
// Its set base size is `obj.shape.pt` (Game#_chars, layer 7b). Dependency (613.8) is settled by the pass order: a static
// whose source has lost its abilities is no source, and the passes repeat until nothing changes.
const BLANK = require('./blank');
const lc = s => String(s == null ? '' : s).toLowerCase();
const cap = w => (w ? w[0].toUpperCase() + w.slice(1) : w);
const BASIC_MANA = { plains: 'W', island: 'U', swamp: 'B', mountain: 'R', forest: 'G' };
let _ct = null, _F = null;                                   // required on first use (they require this module's users)
const KIND = s => (_ct || (_ct = require('./read/change_type'))).subKind(s);
const FLT = () => _F || (_F = require('./filter'));
const now = h => (h.table ? h.table.turnId() : h.turnKey);

/** Is this resolved effect still running? */
function live(h, o, fx) {
  if (fx.entry !== (o.bfEntries || 0)) return false;
  const u = fx.until;
  if (u === 'perm' || u === 'next_turn') return true;                      // next_turn: ended by Game (the start of that player's turn)
  if (u === 'eot') return fx.tid === now(h);
  if (u && u.k === 'while_src') return !!u.src && u.src.zone === 'battlefield' && (u.src.bfEntries || 0) === u.entry && (u.src.home || h) === u.home;
  if (u && u.k === 'while_counter') return !!(o.counters && o.counters[u.kind] > 0);
  if (u && u.k === 'until_cr_cast') return ((h.table || h).creatureCastSeq || 0) === u.seq;   // t326 (Soul Sculptor): until a player casts a creature spell
  if (u && u.k === 'combat') return fx.tid === now(h) && !!u.c && !!u.cg && u.cg.combat === u.c;   // T326 (Jade Statue): until end of combat
  if (u && u.k === 'while_tapped') return !!u.src && u.src.zone === 'battlefield' && (u.src.bfEntries || 0) === u.entry && !!u.src.tapped;   // T326: "for as long as ~ remains tapped"
  return false;
}

const typeOf = (d, t) => d.types.has(t);
const FZ = new WeakMap();                                    // a static effect's filter without the words this module checks itself
const IDS = new WeakMap(); let idSeq = 0; const idOf = x => IDS.get(x) || (IDS.set(x, ++idSeq), idSeq);
/** A filter's own words this module checks itself (the rest is filter.js's). */
function fits(h, ent, src, o, baseOf) {
  const sc = ent.rd.scope;
  if (sc.k === 'self') return o === src;
  if (sc.k === 'host') return src.attachedTo === o;
  if (sc.k !== 'each') return false;
  if (sc.other && o === src) return false;
  const sh = src.home || h, oh = o.home || h;
  if (sc.whose === 'you' && oh !== sh) return false;
  if (sc.whose === 'opp' && oh === sh) return false;
  // e3 (Illusionary Terrain, read/change_type.js): only a basic land with the first type its source chose, as it is before this change
  if (sc.chosenFirst) { const t = src.chosenLandTypes && src.chosenLandTypes[0], b0 = baseOf(); if (!t || !(b0.supertypes && b0.supertypes.has('basic')) || !(b0.subLc || []).includes(t)) return false; }
  // c5c34c (Rukarumel, Biologist): either of two groups ("Slivers you control and nontoken creatures you control"), on what it is before this change
  if (sc.either) { const b0 = baseOf(); if (!sc.either.some(x => (x.sub ? ((b0.subLc || []).includes(x.sub) || !!b0.changeling) : true) && (x.nontoken ? !o.isToken : true))) return false; }
  let fz = FZ.get(ent);
  if (!fz) { const f = Object.assign({}, sc.filter, { controller: null, all: null, other: null }); fz = { nonbasic: !!f.nonbasic, nonland: !!f.nonland, f }; delete f.nonbasic; delete f.nonland; FZ.set(ent, fz); }
  const f = fz.f, base = baseOf();
  if (fz.nonbasic && base.supertypes.has('basic')) return false;
  if (fz.nonland && base.types.has('land')) return false;
  // what it is as this effect starts to apply (613.6): never with the effect's own change on it (an artifact made a creature
  // is still "each noncreature artifact")
  const d1 = o.def; o.def = base;
  // (T326 scope.anyOf, Rukarumel: "Slivers you control and nontoken creatures you control": either kind)
  try { return FLT().matches(oh, f, o, src) && (!sc.anyOf || sc.anyOf.some(x => FLT().matches(oh, x, o, src))); } finally { o.def = d1; }
}

/** Every shape effect on permanent `o` (controlled by `h`) right now, in timestamp order. */
/** A permanent's own definition, without what continuous effects make of it: what a copy copies (707.2) and what its name is. */
const own = o => (o && o.shape ? o.shape.def0 : o && o.def);
/** The permanents at the table whose static abilities change what others are. */
function sources(h) { const out = []; for (const sg of h.table ? h.table.games : [h]) { for (const src of sg.bf) if (src.def.rdShape || selfLand(src)) out.push(src);
  for (const em of sg.emblems || []) if (em.obj && em.obj.def.rdShape && (!em.until || (sg.emblemLive && sg.emblemLive(em)))) out.push(em.obj); }   // T326 (Titania's Song: its static kept until end of turn, Game#move; trip3 The Capitoline Triad: for good)
  return out; }
// P48b: "This land is the chosen type" (Multiversal Passage): the land loses its rules text by its own type change (305.7),
// and that effect, applied in the type layer, is not ended by that loss (613.6): it keeps the setting effect itself.
function selfLand(src) { const d0 = own(src); if (d0 === src.def || !d0 || !d0.rdShape) return null; const l = d0.rdShape.filter(ent => ent.rd.scope.k === 'self' && ent.rd.sp.landSet); return l.length ? l : null; }
/** Does this effect say what type, subtype or supertype a permanent is (613.1d)? */
const typeLayer = sp => !!(sp.types || sp.subs || sp.subs2 || sp.loseSubs || sp.everyCreature || sp.loseTypes || sp.loseOtherTypes || sp.loseCreatureTypes || sp.loseLandTypes || sp.supers || sp.landSet);
/** The static effects that may apply to something right now, oldest first (the same list for every permanent of a pass). */
function candidates(h, srcs) {
  const cands = [];
  for (const src of srcs || sources(h)) {
    const list = src.def.rdShape || selfLand(src), sg = src.home || h;
    if (!list || (src.zone !== 'battlefield' && !(src.emblem && src.zone === 'command')) || src.phasedOut || src.faceDown) continue;
    for (const ent of list) {
      if (sg.active && !sg.active(src, ent.rec)) continue;
      cands.push({ ts: src.ts || 0, sp: ent.rd.sp, src, ent, sg });
    }
  }
  return cands.sort((a, b) => a.ts - b.ts);
}
function collect(h, o, base, srcs, cands0) {
  const out = [];
  if (o.fx) { o.fx = o.fx.filter(x => live(h, o, x)); if (!o.fx.length) o.fx = null; else for (const x of o.fx) out.push({ ts: x.ts, sp: x.sp, src: x.src || null, fx: x }); }
  const cands = cands0 || candidates(h, srcs);
  if (!cands.length) return out.sort((a, b) => a.ts - b.ts);
  // Whom a static ability's effect applies to is settled as it starts to apply (613.6): a type-changing one sees the type
  // changes with an earlier timestamp; one of a later layer (colour, abilities, size) sees every type change (613.1d first).
  // (one definition per distinct set of earlier effects: a board of sixty tokens asks the same question sixty times over)
  const stage = list => {
    if (!list.length) return base;
    const sorted = list.slice().sort((a, b) => a.ts - b.ts);
    const k = sorted.map(x => (x.fx ? 'f' + idOf(x.fx) : 'e' + idOf(x.ent) + '.' + idOf(x.src)) + '@' + x.ts + (x.sp.chosen || x.sp.chosenL ? '$' + ((x.src && (x.src.chosenType || x.src.chosenLandType)) || '') : '')).join(',');
    let m = o._layStage; if (!m || m.base !== base || m.by.size > 24) { m = { base, by: new Map() }; Object.defineProperty(o, '_layStage', { value: m, enumerable: false, writable: true, configurable: true }); }
    let d = m.by.get(k); if (!d) { d = defFor(base, compute(base, sorted)); m.by.set(k, d); }
    return d;
  };
  const test = (c, baseOf) => {
    if (!fits(c.sg, c.ent, c.src, o, baseOf)) return false;
    if (c.ent.cond) { let ok; const d1 = o.def; try { ok = FLT().condition(c.sg, c.ent.cond, { src: c.src, obj: o }); } finally { o.def = d1; } if (ok !== true) { if (ok == null) c.sg.skip(c.src.def.frontName || c.src.def.name, c.ent.e.op + ': condition not read: ' + (c.ent.cond.text || '(no words)')); return false; } }
    return true;
  };
  for (const c of cands) if (typeLayer(c.sp) && test(c, () => stage(out.filter(x => typeLayer(x.sp) && x.ts <= c.ts)))) out.push(c);
  let d4 = null; const after = () => d4 || (d4 = stage(out.filter(x => typeLayer(x.sp))));
  for (const c of cands) if (!typeLayer(c.sp) && test(c, after)) out.push(c);
  return out.sort((a, b) => a.ts - b.ts);
}

function prune(st) {
  const cr = st.types.has('creature') || st.types.has('kindred') || !!st.asCreature;
  st.subs = st.subs.filter(s => { const k = KIND(s); return k === 'creature' ? cr : k === 'land' ? st.types.has('land') : k === 'artifact' ? st.types.has('artifact') : st.types.has('enchantment'); });
  if (!cr) st.every = false;
}
const addSub = (st, s) => { if (!st.subs.includes(s)) st.subs.push(s); };

// P23b: "the chosen type / color" of a static ability is its source's choice as it entered (Game#_entered: obj.chosenType,
// chosenColor, chosenLandType); none chosen: nothing ('$type' and the like never reach a type line).
const CH = { $type: 'chosenType', $land: 'chosenLandType' };
function chosenSubs(sb, src) {
  const list = sb.set || sb.add; if (!list.some(x => CH[x])) return sb;
  const out = list.map(x => (CH[x] ? lc(src && src[CH[x]]) : x)).filter(Boolean);
  if (sb.set && !out.length) return { add: [], kind: sb.kind };
  return sb.set ? Object.assign({}, sb, { set: out }) : Object.assign({}, sb, { add: out });
}
function chosenCols(c, src) {
  const list = c.set || c.add; if (!list.includes('$color')) return c;
  const out = list.map(x => (x === '$color' ? (src && /^[WUBRG]$/.test(src.chosenColor || '') ? src.chosenColor : null) : x)).filter(Boolean);
  if (c.set && !out.length) return { add: [] };
  return c.set ? { set: out } : { add: out };
}

/** Apply the effects to the real definition's characteristics, layer by layer. */
function compute(base, effs) {
  const st = { types: new Set(base.types), supers: new Set(base.supertypes), subs: [...new Set((base.subtypes || []).map(lc))], every: !!base.changeling, colors: (base.colors || []).slice(), lost: null, landSet: false, mana: null, named: null, pt: null };
  // 613.1d
  for (const ef of effs) {
    const sp = ef.sp;
    if (sp.types) {
      if (sp.types.set || sp.loseOtherTypes) { st.types = new Set(sp.types.set || sp.types.add); prune(st); }
      else for (const t of sp.types.add) st.types.add(t);
    }
    if (sp.loseTypes) { for (const t of sp.loseTypes) st.types.delete(t); prune(st); }
    if (sp.loseCreatureTypes) { st.subs = st.subs.filter(s => KIND(s) !== 'creature'); st.every = false; }
    if (sp.loseLandTypes) st.subs = st.subs.filter(s => KIND(s) !== 'land');
    if (sp.loseSubs) st.subs = st.subs.filter(s => !sp.loseSubs.includes(s));   // (e3 Haunted Plate Mail: "no longer an Equipment")
    for (let sb of [sp.subs, sp.subs2]) {
      if (!sb) continue;
      sb = chosenSubs(sb, ef.src);
      // (T326 Lifecraft Engine: "Vehicle creatures you control are the chosen creature type …": a group of creatures, so what it applies to
      // was a creature as it was matched (filter.js, Game#isCreature: a crewed Vehicle, a creature by Game#crew and no type of layers.js):
      // the creature types it adds stay (prune))
      if (sb.kind === 'creature' && ef.ent && ef.ent.rd && ef.ent.rd.scope && ef.ent.rd.scope.k === 'each' && ((ef.ent.rd.scope.filter || {}).types || []).includes('creature')) st.asCreature = true;
      if (sb.set) { st.subs = st.subs.filter(s => KIND(s) !== sb.kind); if (sb.kind === 'creature') st.every = false; for (const s of sb.set) addSub(st, s); if (sb.kind === 'land' && sp.landSet) st.landSet = Math.max(st.landSet || 0, ef.ts) || true; }
      else for (const s of sb.add) addSub(st, s);
    }
    if (sp.everyCreature && (st.types.has('creature') || st.types.has('kindred'))) st.every = true;
    if (sp.supers) { for (const s of sp.supers.add || []) st.supers.add(s); for (const s of sp.supers.lose || []) st.supers.delete(s); }
    if (sp.allNames) st.allNames = true;   // t326 (Spy Kit, read/change_type.js)
    if (sp.named) st.named = sp.named === '$name' ? ((ef.src && ef.src.chosenName) || st.named) : sp.named;   // (trip3 Psychic Paper: the name its source chose)
  }
  prune(st);
  // 613.1e
  for (const ef of effs) { let c = ef.sp.colors; if (!c) continue; c = chosenCols(c, ef.src); if (c.set) st.colors = c.set.slice(); else for (const x of c.add) if (!st.colors.includes(x)) st.colors.push(x); }
  // 613.1f
  for (const ef of effs) if (ef.sp.loseAbilities) { st.lost = Math.max(st.lost || 0, ef.ts) || 1; if (ef.sp.mana) st.mana = ef.sp.mana; st.treasure = !!ef.sp.treasure; }
  // (T326 The Irencrag: what it gains with the loss, "it gains equip {3} and "…" and loses all other abilities" (read/change_type.js
  // sp.gains): the text of the new definition, built after the loss)
  for (const ef of effs) if (ef.sp.loseAbilities && typeof ef.sp.gains === 'string' && ef.ts >= (st.lost || 0)) st.gains = ef.sp.gains;
  if (st.landSet && st.types.has('land')) st.lost = Math.max(st.lost || 0, st.landSet === true ? 1 : st.landSet) || 1;
  // …and the keywords a change brings with it ("becomes a 3/3 creature with haste"): had if given after the loss
  { const ks = []; for (const ef of effs) if (ef.sp.kws && !(st.lost && ef.ts < st.lost)) for (const k of ef.sp.kws) if (!ks.includes(k)) ks.push(k); st.kws = ks.sort(); }
  // 613.4b
  for (const ef of effs) { const pt = ef.sp.pt; if (!pt) continue; st.pt = st.pt || { p: null, t: null }; if (pt.p != null) { st.pt.p = pt.p; st.pt.pSrc = ef.src; } if (pt.t != null) { st.pt.t = pt.t; st.pt.tSrc = ef.src; } }
  st.key = [[...st.types].sort().join(','), [...st.supers].sort().join(','), st.subs.join(','), st.every ? '*' : '', st.colors.join(''), st.lost ? 'L' + (st.treasure ? 'T' : '') : '', (st.mana || []).join(''), st.named || '', st.allNames ? 'N' : '', st.kws.join(','), st.gains || ''].join('|');
  // trip3 (Bludgeon Brawl, read/change_type.js sp.equipMv): an Equipment by this change, with equip {its mana value} and "Equipped creature
  // gets +N/+0" (defFor), once for each such effect; not after it lost its abilities
  { let n = 0; for (const ef of effs) if (ef.sp.equipMv && !(st.lost && ef.ts < st.lost)) n++; if (n && st.subs.includes('equipment') && !st.lost) { st.equipMv = n; st.key += '|E' + n; } }
  return st;
}
const baseKey = d => [[...d.types].sort().join(','), [...d.supertypes].sort().join(','), [...new Set((d.subtypes || []).map(lc))].join(','), d.changeling ? '*' : '', (d.colors || []).join(''), '', '', '', '', ''].join('|');

/** A definition that is `proto` with these characteristics its own (a frozen or read-only one on the prototype is no bar). */
function derive(proto, props) { const d = Object.create(proto); for (const k of Object.keys(props)) Object.defineProperty(d, k, { value: props[k], writable: true, enumerable: true, configurable: true }); return d; }

/** The definition a permanent has under those characteristics: one per (real definition, outcome). */
function defFor(base, st) {
  if (st.key === baseKey(base)) return base;
  if (!Object.prototype.hasOwnProperty.call(base, '_shapes')) Object.defineProperty(base, '_shapes', { value: new Map(), enumerable: false });
  let d = base._shapes.get(st.key);
  if (d) return d;
  const C = require('./cards');
  const isC = st.types.has('creature');
  const subsCap = st.subs.map(s => s.split('-').map(cap).join('-').replace(/^Urza's$/i, "Urza's"));
  if (st.lost) {
    const line = [...st.supers, ...st.types].map(cap).join(' ') + (subsCap.length ? ' — ' + subsCap.join(' ') : '');
    const pt = isC && base.basePower != null && base.baseToughness != null ? base.basePower + '/' + base.baseToughness : isC ? '0/0' : null;
    const plain = C.tokenDef({ name: st.named || base.name, types: line, pt, colors: st.colors.slice(), abilities_text: st.gains || '' });
    d = derive(plain, {
      name: st.named || base.name, isToken: !!base.isToken, cost: base.cost, mv: base.mv, oracleId: base.oracleId || null, qty: base.qty, layout: base.layout,
      frontName: base.frontName, isBack: base.isBack, noCost: base.noCost, keywords: st.gains ? new Map(plain.keywords) : new Map(), text: st.gains || '', faceText: '', blankOf: base, shapeOf: base, unmodelledText: null,
      backDef: base.backDef || null, rdShape: null, rdCda: null,
      subtypes: subsCap, subLc: st.subs.slice(),   // T181: tokenDef names a subtype-less line after its name ("Forest" losing every land type stayed a Forest)
    });
    if (st.every) { d.subLc = C.everyType(d.subLc); d.changeling = true; }
    for (const k of st.kws) d.keywords.set(k, true);
    if (d.isLand) d.intrinsicMana = st.subs.filter(s => BASIC_MANA[s]).map(s => BASIC_MANA[s]).concat(st.mana || []);
    else if (st.mana) d.intrinsicMana = st.mana.slice();
    if (!d.isLand && !(subsCap.includes('Treasure'))) d.tokenMana = null;
    if (st.treasure) d.tokenMana = { units: null, oneShot: true, tap: true };   // (b95: the Treasure ability's {T})   // T180: the Treasure ability it was given with its new types (read/change_type.js sp.treasure)
  } else {
    let subLc = st.subs.slice(); if (st.every) subLc = C.everyType(subLc);
    const isLand = st.types.has('land');
    const mana = isLand ? [...new Set((base.isLand ? base.intrinsicMana || [] : []).concat(st.subs.filter(s => BASIC_MANA[s]).map(s => BASIC_MANA[s])))] : [];
    d = derive(base, {
      types: st.types, supertypes: st.supers, subtypes: subsCap, subLc, changeling: st.every,
      isLand, isCreature: isC, isPermanent: true, isLegendary: st.supers.has('legendary'), isAura: st.subs.includes('aura'), isEquipment: st.subs.includes('equipment'),
      isVehicle: st.subs.includes('vehicle') && !isC, isPlaneswalker: st.types.has('planeswalker'), colors: st.colors.slice(), intrinsicMana: mana, shapeOf: base,
      hasPT: !!base.hasPT || isC,
    });
    if (st.named) d.name = st.named;
    if (st.allNames) d.allNames = true;
    if (st.equipMv) {   // trip3 (Bludgeon Brawl): its equip and its "Equipped creature gets +N/+0", read from those words (cards.js tokenDef)
      const N = base.mv || 0, gd = C.tokenDef({ name: base.name, types: 'Artifact — Equipment', abilities_text: Array(st.equipMv).fill(`Equipped creature gets +${N}/+0.\nEquip {${N}}`).join('\n') });
      const tag = (rs, k) => rs.map((r, i) => Object.assign({}, r, { idx: 'eqmv:' + k + i, eqMv: true }));
      for (const [k, v] of [['activated', (base.activated || []).concat(tag(gd.activated, 'a'))], ['statics', (base.statics || []).concat(tag(gd.statics, 's'))], ['abilities', (base.abilities || []).concat(gd.abilities || [])]]) Object.defineProperty(d, k, { value: v, writable: true, enumerable: true, configurable: true });
    }
    if (st.kws.length) { const km = new Map(base.keywords); for (const k of st.kws) if (!km.has(k)) km.set(k, true); Object.defineProperty(d, 'keywords', { value: km, writable: true, enumerable: true, configurable: true }); }
    // (T326 Goddric, Cloaked Reveler: a keyword the data lists but the card names only in the sentence of this change
    // (read/keyword.js notPrinted) is the change's own while it applies: Game#chars keeps it)
    if (st.kws.length && base.rdKw && st.kws.some(k => base.rdKw[k] && base.rdKw[k].notPrinted)) {
      const rk = Object.assign({}, base.rdKw); for (const k of st.kws) if (rk[k] && rk[k].notPrinted) rk[k] = { param: null, restriction: null, cost: null, n: 1 };
      Object.defineProperty(d, 'rdKw', { value: rk, writable: true, enumerable: true, configurable: true }); }
  }
  base._shapes.set(st.key, d);
  return d;
}

/** The effects stop holding: the permanent is itself again (the same object). */
function lift(h, o) {
  const s = o.shape;
  if (!s) return false;
  o.def = s.def0; o.shape = null;
  if (o.blank && o.blank.lay) {
    const b = o.blank; o.blank = null;
    if (o.zone === 'battlefield' && (o.bfEntries || 0) === b.entry) for (const k of ['gained', 'gainedActs', 'gainedMana']) if (b[k]) o[k] = b[k].concat(o[k] || []);
  }
  (o.home || h).dirty(); h.dirty(); if (h.table) h.table.crossDirty = true;
  return true;
}

const same = (a, b) => { if (!a || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) { const x = a[i], y = b[i]; if (x.sp.chosen || x.sp.chosenC || x.sp.chosenL || x.ts !== y.ts || x.sp !== y.sp || (x.fx || null) !== (y.fx || null) || (x.ent || null) !== (y.ent || null) || (x.src || null) !== (y.src || null)) return false; } return true; };
/** Bring one permanent in step with the effects on it. True when what it is changed. */
function refresh(h, o, srcs, cands) {
  if (o.zone !== 'battlefield' || o.faceDown || (o.blank && !o.blank.lay)) return o.shape ? lift(h, o) : false;
  const base = o.shape ? o.shape.def0 : o.def;
  const effs = collect(h, o, base, srcs, cands);
  if (!effs.length) return o.shape ? lift(h, o) : false;
  // the same effects as last time on the same card give the same thing (the usual case: nothing to work out again)
  if (o.shape && o.shape.def0 === base && same(o.shape.effs, effs)) { o.shape.effs = effs; return false; }
  const st = compute(base, effs);
  if (o.shape && o.shape.key === st.key && (o.shape.lost || 0) === (st.lost || 0)) { o.shape.pt = st.pt; o.shape.effs = effs; return false; }
  const d = defFor(base, st);
  if (o.blank && o.blank.lay && !st.lost) { const b = o.blank; o.blank = null; for (const k of ['gained', 'gainedActs', 'gainedMana']) if (b[k]) o[k] = b[k].concat(o[k] || []); }
  o.shape = { def0: base, key: st.key, pt: st.pt, lost: st.lost, effs };
  o.def = d;
  if (st.lost) {
    if (!(o.blank && o.blank.lay)) { o.blank = { lay: true, aura: null, from: null, def0: base, ts: st.lost, entry: o.bfEntries || 0, ctrs: new Set(Object.keys(o.counters || {}).filter(k => o.counters[k] > 0)), gained: o.gained || null, gainedActs: o.gainedActs || null, gainedMana: o.gainedMana || null }; o.gained = o.gainedActs = o.gainedMana = null; }
    else o.blank.ts = st.lost;
  }
  (o.home || h).dirty(); h.dirty(); if (h.table) { h.table.crossDirty = true; h.table.epoch = (h.table.epoch || 0) + 1; }
  return true;
}

/** Is there anything for this module to do at this table? */
function busy(h) {
  for (const g of h.table ? h.table.games : [h]) for (const o of g.bf) if (o.fx || o.shape || o.def.rdShape) return true;
  for (const g of h.table ? h.table.games : [h]) for (const em of g.emblems || []) if (em.obj && em.obj.def.rdShape) return true;   // trip3 (The Capitoline Triad)
  return false;
}

/** State check (Game#sbaPass, and whenever a turn-long effect may have ended): every permanent at the table. */
function sync(h) {
  const T = h.table || h;
  if (!busy(h)) { T._layEot = false; return false; }
  let changed = false;
  for (let pass = 0; pass < 4; pass++) {
    let any = false; const srcs = sources(h), cands = candidates(h, srcs);
    for (const g of h.table ? h.table.games : [h]) for (const o of g.bf.slice()) if ((o.fx || o.shape || srcs.length) && refresh(g, o, srcs, cands)) any = true;
    if (!any) break;
    changed = true;
  }
  let eot = false; for (const g of h.table ? h.table.games : [h]) for (const o of g.bf) if (o.fx && o.fx.some(x => x.until === 'eot')) { eot = true; break; }
  T._layEot = eot;
  return changed;
}
/**
 * Before anything reads what a permanent is: bring every permanent up to date if the game state moved on since the last
 * time (Game#dirty counts), or the turn did while a "until end of turn" change is running.
 */
function fresh(g) {
  const T = g.table || g;
  if (T._laying) return;
  if (T._layEp === T.epoch && (!T._layEot || T._layTid === now(g))) return;
  T._laying = true;
  try { if (sync(g)) T._layMoved = true; } finally { T._laying = false; T._layEp = T.epoch; T._layTid = T._layEot ? now(g) : null; }
}

/**
 * The state check's call (Game#sbaPass): every seat runs it in turn, so it works only when the table's state moved on since
 * the last time anybody brought the permanents up to date (a 5,000-trigger stack would otherwise redo the whole table four
 * times per trigger). True when what something is changed.
 */
function settle(g) {
  const T = g.table || g;
  if (T._laying) return false;
  // a read since the last state check may already have done the work (LAY.fresh): the check still hears that things changed
  let changed = !!T._layMoved; T._layMoved = false;
  if (T._layEp === T.epoch && (!T._layEot || T._layTid === now(g))) return changed;
  T._laying = true;
  try { if (sync(g)) changed = true; } finally { T._laying = false; T._layEp = T.epoch; T._layTid = T._layEot ? now(g) : null; }
  return changed;
}

/** A spell or ability that resolved changes what `o` is. `until`: 'eot' | 'perm' | 'next_turn' | { k: 'while_src' | 'while_counter', … }. */
function add(g, o, sp, until, src) {
  const h = o.home || g;
  (o.fx = o.fx || []).push({ sp, ts: BLANK.stamp(g), until: until || 'perm', tid: now(h), entry: o.bfEntries || 0, by: g, src: src || null });
  Object.defineProperty(o.fx[o.fx.length - 1], 'by', { value: g, enumerable: false });
  Object.defineProperty(o.fx[o.fx.length - 1], 'src', { value: src || null, enumerable: false });
  if (o.fx[o.fx.length - 1].until && o.fx[o.fx.length - 1].until.src) Object.defineProperty(o.fx[o.fx.length - 1].until, 'src', { value: o.fx[o.fx.length - 1].until.src, enumerable: false });
  sync(h);
  return true;
}
/** The cleanup step (514.2): every "until end of turn" change ends, at once, at the whole table. */
function endTurn(g) {
  let any = false;
  for (const h of g.table ? g.table.games : [g]) for (const o of h.bf) if (o.fx && o.fx.some(x => x.until === 'eot')) { o.fx = o.fx.filter(x => x.until !== 'eot'); if (!o.fx.length) o.fx = null; any = true; }
  if (any) { g.dirty(); sync(g); }
  return any;
}
/** "Until your next turn" effects of player g end (the start of g's turn). */
function endNextTurn(g) {
  let any = false;
  for (const h of g.table ? g.table.games : [g]) for (const o of h.bf) if (o.fx && o.fx.some(x => x.until === 'next_turn' && x.by === g)) { o.fx = o.fx.filter(x => !(x.until === 'next_turn' && x.by === g)); any = true; }
  if (any) sync(g);
}
/** The permanent leaves the battlefield or turns to another face: its real definition back first (400.7; 712.8). */
function leave(h, o) { o.fx = null; return lift(h, o); }

/** A set base power / toughness (613.4b) as numbers, or null. `q` values are counted as they are now. */
function basePT(h, o) {
  const s = o.shape; if (!s || !s.pt) return null;
  const val = (v, src) => {
    if (v == null || typeof v === 'number') return v;
    if (v.q) {
      if (/^its mana value$/.test(v.q)) return s.def0.mv || 0;
      if (v.cda) src = o;   // T190: the creature's own characteristic-defining ability ("This creature's power and toughness are each equal to …"): its controller's count
      const sh = (src && src.home) || h;
      const n = FLT().quantity(sh, { kind: 'variable', formula: v.q }, { src: src || o, obj: o }, null);
      if (n == null || !Number.isFinite(n)) { h.skip((src || o).def.frontName || (src || o).def.name, 'set_pt: amount not read: ' + v.q); return null; }
      return n;
    }
    return null;
  };
  return { p: val(s.pt.p, s.pt.pSrc), t: val(s.pt.t, s.pt.tSrc) };
}

/**
 * 614.12: the replacement effects that apply to a permanent entering are those of the permanent as it will be, under the
 * continuous effects that already exist. A nonbasic land entering under Blood Moon is a Mountain with no other abilities:
 * its own "enters tapped" does not apply (Bojuka Bog, 10 Dec audit). True when the static effects at the table take every
 * ability of `o` (controlled by `h`) as it enters.
 */
function lostAsEnters(h, o) {
  if (!busy(h)) return false;
  const cands = candidates(h); if (!cands.length) return false;
  const base = o.shape ? o.shape.def0 : o.def, T = h.table || h, was = T._laying;
  T._laying = true;                         // no table-wide re-layering from inside (it would mark the table fresh too early)
  try { const effs = collect(h, o, base, null, cands).filter(x => !x.fx); return effs.length ? !!compute(base, effs).lost : false; }
  finally { T._laying = was; }
}

module.exports = { lostAsEnters, own, fresh, settle, endTurn, add, sync, refresh, lift, leave, endNextTurn, basePT, compute, defFor, collect, busy };
