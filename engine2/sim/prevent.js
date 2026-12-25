'use strict';
// Damage prevention and redirection (CR 615, 614.9), applied from fields only. The words are read once by
// read/prevent_damage.js; this file never looks at card text.
//
//   standing shields   a permanent's own rule (def.rdPrev), for as long as it is on the battlefield
//   turn shields       made as a spell or ability resolves (effects.js OPS.prevent_damage → add()), until the turn ends
//                      or they are used up ("the next 3 damage": `left`; "the next time": once)
//
// apply() is called wherever damage would be dealt (Game#damageCreature / damagePermanent / damageYou / damageOpp and
// Table#duel). Each shield applies at most once to one damage event (614.5: `info.pvApplied` travels with redirected
// damage); when several apply, the player being dealt the damage (or the controller of the permanent) chooses the order
// (616.1: pilot.chooseReplacement). Damage that can't be prevented is still redirected (615.12).

const F = require('./filter');

const seatsOf = g => (g.table ? g.table.games.filter(h => !h.eliminated) : [g]);
const turnOf = g => (g.table ? g.table.turnId() : g.turnKey);
const store = g => g.table || g;
const ctlOf = (g, o) => (o && o.home && o.home.you ? o.home : g);
const coloursOf0 = src => { const h = src.home; if (src.zone === 'battlefield' && h && h.chars) { const c = h.chars(src); if (c && c.colors) return c.colors; } return src.def.colors || []; };
// e3 (Ghostly Flame, read/change_type.js 'dmg_colourless'): a source of a colour some permanent makes "a colorless source of damage"
// has no colour as a source of damage (shields and protection judge the damage, not the permanent)
const dmgColourless = d => { if (!d || !d.statics) return null; if (Object.prototype.hasOwnProperty.call(d, '_dmgCl')) return d._dmgCl; let v = null;
  for (const rec of d.statics) for (const e of (rec.a && rec.a.effects) || []) if (e && e.op === 'change_type') { let r = null; try { r = require('./read/change_type').read(e, rec.a, d); } catch (_) { r = null; } if (r && r.form === 'dmg_colourless') v = (v || []).concat(r.colours); }
  Object.defineProperty(d, '_dmgCl', { value: v, enumerable: false, configurable: true }); return v; };
const dmgColoursOf = src => { const c = coloursOf0(src), h = src && src.home, T = h && h.table;
  if (!c.length) return c;
  for (const s of (T ? T.games : h ? [h] : [])) for (const o of s.bf || []) { if (o.neutered || o.faceDown || o.phasedOut) continue; const cl = dmgColourless(o.def); if (cl && cl.some(k => c.includes(k))) return []; }
  return c; };
const coloursOf = dmgColoursOf;
const typesOf = (h, o) => { if (o.zone === 'battlefield' && h && h.chars) { const c = h.chars(o); if (c && c.types) return c.types; } return o.def.types; };
const hasType = (h, o, t) => (t === 'permanent' ? true : t === 'creature' ? (o.zone === 'battlefield' ? h.isCreature(o) : o.def.types.has('creature')) : !!(typesOf(h, o) && typesOf(h, o).has(t)));
const hasSub = (h, o, s) => (o.zone === 'battlefield' ? F.hasSub(h, o, s) : (o.def.subLc || []).includes(s));

/** The turn shields still in force. */
function temp(g) {
  const S = store(g), k = turnOf(g);
  const live = s => !s.gone && (s.whileSrc ? s.whileSrc() : s.untilSeq != null ? (s.h.turnSeq || 0) === s.untilSeq : s.until === k);   // (T326: src_bf, while its source stays)   // 'next': until its maker's next turn
  if (S.shields && S.shields.some(s => !live(s))) S.shields = S.shields.filter(live);
  return S.shields || [];
}
/** A turn shield: { rd, h (who made it), obj (its source), toObj / toPl, fromObj, redirectObj, amt, left }. */
function add(g, sh) {
  const S = store(g);
  sh.until = turnOf(g); sh.temp = true;
  if (sh.rd && sh.rd.dur === 'next') sh.untilSeq = g.turnSeq || 0;
  if (sh.rd && sh.rd.dur === 'src_bf') sh.whileSrc = F.whileFn(g, 'src_bf', sh.obj);
  S.shields = temp(g).concat([sh]);
  return sh;
}
const SH = new WeakMap();
function standing(g) {
  const out = [];
  for (const h of seatsOf(g)) for (const o of h.emblems && h.emblems.some(x => x.prev) ? h.bf.concat(h.emblems.filter(x => x.prev && x.obj).map(x => x.obj)) : h.bf) {   // (T244: an emblem's, 114.4)
    const list = o.def.rdPrev;
    if (!list || o.neutered || o.phasedOut || o.faceDown) continue;
    if (o.prevLostKey != null && o.prevLostKey === (h.table ? h.table.turnId() : h.turnKey)) continue;   // T158: lost until end of turn (Glittering Lynx)
    // one record per rule of the permanent, the same object every time: an event remembers the shields it has been through (614.5)
    // (kept beside the permanent, not on it: the game copies its objects when it looks ahead)
    let rec = SH.get(o);
    if (!rec || rec.def !== o.def) { rec = { def: o.def, list: list.filter(rd => rd.form === 'static').map(rd => ({ rd, obj: o, h })) }; SH.set(o, rec); }
    for (const sh of rec.list) { sh.h = h; out.push(sh); }
  }
  return out;
}
function condOk(sh) {
  const c = sh.rd.cond, o = sh.obj, h = sh.h;
  if (!c) return true;
  if (c === 'untapped') return !!o && !o.tapped;
  if (c === 'self_attacking') return !!o && !!o.attacking && o.zone === 'battlefield';   // c5c34c (Camel)
  if (c === 'monarch') return !!h.you.monarch;
  if (c === 'party') return F.partySize(h) === 4;   // T221: "as long as you have a full party" (Multiclass Baldric, 700.8)
  if (c === 'creature') return h.bf.some(x => h.isCreature(x));
  if (c === 'another_creature') return h.bf.some(x => x !== o && !x.phasedOut && h.isCreature(x));   // c5 (Bronze Horse)
  if (c === 'your_turn') return !h.table || h.table.active === h;
  if (c.startsWith('counter:')) return !!o && !!o.counters && o.counters[c.slice(8)] > 0;
  if (c.startsWith('life>=')) return h.you.life >= +c.slice(6);
  if (c === 'artcre_attacking') return h.bf.some(x => !!x.attacking && h.isCreature(x) && ((h.chars(x).types || x.def.types).has('artifact')));   // e2 (Sanwell, Avenger Ace)
  if (c === 'host_not_ench') { const x = o && o.attachedTo, hh = x && (x.home || h); return !!x && !((hh.chars(x).types || x.def.types).has('enchantment')); }   // c5 (Armament of Nyx)
  if (c === 'each_colour') return ['W', 'U', 'B', 'R', 'G'].every(k => h.bf.some(x => !x.phasedOut && (h.chars(x).colors || x.def.colors || []).includes(k)));   // T326 (Spirit of Resistance)
  return false;
}
/** Is the recipient (rec.obj a permanent, rec.pl a player's game) one this shield protects? */
function toFits(g, sh, rec) {
  const t = sh.rd.to, h = sh.h, o = rec.obj, pl = rec.pl;
  if (sh.temp && (t.k === 'target' || t.k === 'that' || t.k === 'those' || t.k === 'divided' || t.k === 'self' || t.k === 'host' || t.k === 'all_each')) return o ? o === sh.toObj : !!pl && pl === sh.toPl;
  switch (t.k) {
    case 'any': return true;
    case 'you': return !!pl && pl === h;
    case 'self': return !!o && o === sh.obj;
    case 'self_you': return o ? o === sh.obj : !!pl && pl === h;   // tw a26 (Glarecaster: "this creature and/or you")
    case 'self_band': { if (!o || !sh.obj) return false; if (o === sh.obj) return true; const b = (sh.obj.home || h).bandOf ? (sh.obj.home || h).bandOf(sh.obj) : null; return !!b && b.includes(o); }   // c5c34c (Camel: it and creatures banded with it)
    case 'host': return !!sh.obj && (o ? o === sh.obj.attachedTo : !!sh.obj.enchantsPlayer && pl === (sh.obj.enchantsPlayer.game || sh.obj.enchantsPlayer));
    case 'players': return !!pl;
    case 'group': {
      if (pl) return !!t.you && (t.ctl === 'you' ? pl === h : t.ctl === 'opp' ? pl !== h : true);
      if (!o || !t.types || !t.types.length) return false;
      const c = ctlOf(g, o);
      if ((t.ctl === 'you' && c !== h) || (t.ctl === 'opp' && c === h)) return false;
      if (t.other && o === sh.obj) return false;
      if (t.attacking && !o.attacking) return false;
      if (t.blocking && !o.blocking) return false;
      if (t.token && !o.isToken) return false;
      if (!t.types.every(x => hasType(c, o, x))) return false;
      if (t.subs && !t.subs.some(s => hasSub(c, o, s))) return false;
      if (t.colours && !t.colours.some(x => coloursOf0(o).includes(x))) return false;
      if (t.supers && !t.supers.every(x => !!o.def.supertypes && o.def.supertypes.has(x))) return false;
      return true;
    }
  }
  return false;
}
/** Is `src` a source this shield covers? */
function fromFits(g, sh, src) {
  const f = sh.rd.from, h = sh.h;
  if (!f) return true;
  if (!src || !src.def) return false;
  const sc = ctlOf(g, src);
  if (f.except) { if (src === sh.fromObj) return false; }   // T326 (Terrifying Presence): all but the target's
  else if ((f.chosen || f.target || f.that) && src !== sh.fromObj) return false;
  if (f.self && src !== (sh.temp ? sh.fromObj : sh.obj)) return false;
  if (f.host && !(sh.obj && src === sh.obj.attachedTo)) return false;
  if (f.chosen) return true;                                       // its qualities were checked as it was chosen
  if (f.ctl === 'you' && sc !== h) return false;
  if (f.ctl === 'opp' && sc === h) return false;
  if (f.tgtOpp && sc !== sh.fromPl) return false;   // (e3 Encircling Fissure: the target opponent's)
  if (f.spell && src.zone === 'battlefield') return false;
  if (f.colours && !f.colours.some(c => coloursOf(src).includes(c))) return false;
  if (f.colourNow && !(sh.colour && coloursOf(src).includes(sh.colour))) return false;   // T326 (Prismatic Strands: the colour chosen as it resolved)
  if (f.chosenName && !(sh.obj && sh.obj.chosenName && (src.def.name === sh.obj.chosenName || src.def.frontName === sh.obj.chosenName))) return false;   // e3 (Gideon's Intervention)
  if (f.chosenType && !(sh.obj && sh.obj.chosenType && require('./filter').hasSub(sc, src, String(sh.obj.chosenType).toLowerCase()))) return false;   // t326 (Circle of Solace)
  if (f.chosenColour && !(sh.obj && sh.obj.chosenColor && coloursOf(src).includes(sh.obj.chosenColor))) return false;
  if (f.imprintColour && !(sh.obj && sh.obj.imprinted && sh.obj.imprinted.def && (sh.obj.imprinted.def.colors || []).some(c => coloursOf(src).includes(c)))) return false;   // T326 (Mourner's Shield)
  if (f.types && !f.types.some(t => hasType(sc, src, t))) return false;
  if (f.creature && !hasType(sc, src, 'creature')) return false;
  if (f.attacking && !src.attacking) return false;
  if (f.blocking && !src.blocking) return false;
  if (f.unblocked && !(src.attacking && !(sc.combat && sc.combat.blocked && sc.combat.blocked.has(src)))) return false;
  if (f.notSubs && f.notSubs.some(s => hasSub(sc, src, s))) return false;
  if (f.notColourPaid && sh.obj && sh.obj.addPaid && sc.isCreature(src) && coloursOf(src).includes(f.notColourPaid)) return false;   // e3 (Undergrowth)
  if (f.notEnchCr && sc.isCreature(src) && (hasType(sc, src, 'enchantment') || (sc.table ? sc.table.games : [sc]).some(x => x.bf.some(o => o.attachedTo === src && o.def.isAura)))) return false;   // e3 (Inspire Awe)
  // P22b qualities
  const me = sh.temp ? (sh.obj || sh.fromObj) : sh.obj;
  if (f.other && src === me) return false;
  if (f.subs && !f.subs.some(s => hasSub(sc, src, s))) return false;
  if (f.colourless && coloursOf(src).length) return false;
  if (f.enchanted && !(src.zone === 'battlefield' && seatsOf(g).some(h => h.bf.some(x => x.attachedTo === src && hasType(h, x, 'enchantment'))))) return false;
  if (f.powMax != null && !(src.zone === 'battlefield' && sc.chars && sc.chars(src).power <= f.powMax)) return false;
  if (f.kw && !(src.zone === 'battlefield' && sc.hasKw && sc.hasKw(src, f.kw))) return false;
  if (f.noKw && src.zone === 'battlefield' && sc.hasKw && sc.hasKw(src, f.noKw)) return false;
  if (f.noCounters && src.counters && src.counters[f.noCounters] > 0) return false;
  if (f.blockedBy === 'self' && !(me && me.blocking && (me.blockingAtts || []).includes(src))) return false;
  return true;
}
function fits(g, sh, src, rec, combat, n) {
  const rd = sh.rd;
  if (sh.gone) return false;
  if (rd.combat === true && !combat) return false;
  if (rd.combat === false && combat) return false;
  if (rd.atMost != null && n > rd.atMost) return false;
  if (!condOk(sh)) return false;
  if (rd.both) { const me = sh.temp ? sh.toObj : rd.to.k === 'host' ? sh.obj && sh.obj.attachedTo : sh.obj; return !!me && (rec.obj === me || src === me); }
  // c5 (Bronze Horse, from.targetsIt): "spells that target it": the spell dealing it aims at the recipient (its stack item's ctx.picked)
  if (rd.from && rd.from.targetsIt && !spellAims(g, src, rec.obj, rd.from.orAbility)) return false;   // (e3e415 Silhouette: orAbility, a spell or ability)
  // c5c34c (Well-Laid Plans, from.shareColour): the creature dealing it and the creature dealt it share a colour (another creature: not itself)
  if (rd.from && rd.from.shareColour) { const o = rec.obj; if (!o || !src || o === src || !src.def) return false; const sc = coloursOf(src), oc = coloursOf0(o); if (!sc.some(c => oc.includes(c))) return false; }
  return toFits(g, sh, rec) && fromFits(g, sh, src);
}
function spellAims(g, src, o, orAbility) {
  if (!src || !o) return false;
  const T = g.table, items = T ? [T.resolving].concat(T.stack || []) : [];
  const it = items.find(x => x && x.kind === 'spell' && x.obj === src) || (orAbility ? items.find(x => x && x.kind === 'ability' && x.src === src && x.ctx && x.ctx.picked) : null);
  const pk = it && it.ctx && it.ctx.picked;
  return !!pk && [...pk.values()].some(xs => [].concat(xs || []).includes(o));
}
/** How much of `n` this shield takes (prevents or redirects). */
function takes(sh, n) {
  const rd = sh.rd, a = sh.amt != null ? sh.amt : rd.amount;
  if (rd.pool) return Math.min(n, sh.left != null ? sh.left : (typeof a === 'number' ? a : 0));
  if (a === 'all') return n;
  if (typeof a === 'number') return Math.min(n, a);
  if (a && a.allBut != null) return Math.max(0, n - a.allBut);
  if (a && a.count === 'creature') { const h = sh.h; return Math.min(n, h ? h.bf.filter(o => !o.phasedOut && h.isCreature(o)).length : 0); }   // T326 (Shield of the Avatar)
  if (a && /^sub:/.test(a.count || '')) { const h = sh.h, t = a.count.slice(4); return Math.min(n, h ? h.bf.filter(o => !o.phasedOut && h.isCreature(o) && require('./filter').hasSub(h, o, t)).length : 0); }   // T326 (Battletide Alchemist: Clerics)
  // e3 (Cover of Winter): X is the number of counters of that kind on the shield's own permanent
  if (a && /^counter:/.test(a.count || '')) { const o = sh.obj, k = a.count.slice(8); return Math.min(n, (o && o.zone === 'battlefield' && o.counters && o.counters[k]) || 0); }
  if (a === 'half_up') return Math.ceil(n / 2);
  if (a === 'half_down') return Math.floor(n / 2);
  return 0;
}
function used(sh, take) {
  const rd = sh.rd;
  if (rd.pool) { sh.left = (sh.left != null ? sh.left : sh.amt) - take; if (!(sh.left > 0)) sh.gone = true; }
  else if (rd.once) sh.gone = true;
}
const nameOf = (g, rec) => (rec.obj ? rec.obj.def.name : rec.pl ? rec.pl.name : 'it');
function label(sh) {
  const rd = sh.rd, who = sh.obj && sh.obj.def ? sh.obj.def.name : 'a shield';
  const a = sh.amt != null ? sh.amt : rd.amount;
  const amt = rd.pool ? `the next ${sh.left != null ? sh.left : a}` : a === 'all' ? 'all of it' : typeof a === 'number' ? String(a) : a && a.allBut != null ? `all but ${a.allBut}` : a && /^sub:/.test(a.count || '') ? `one for each ${a.count.slice(4)} its controller controls` : a && a.count ? 'one for each creature its controller controls' : 'half';
  return `${who}: ${rd.redirect ? 'deal ' + amt + ' to another instead' : 'prevent ' + amt}`;
}
/** Where a redirecting shield sends the damage: { obj } | { pl } | null. */
function redirectTo(g, sh, src, rec) {
  const r = sh.rd.redirect, o = sh.obj;
  if (r === 'self') return o && o.zone === 'battlefield' ? { obj: o } : null;
  if (r === 'host') return o && o.attachedTo && o.attachedTo.zone === 'battlefield' ? { obj: o.attachedTo } : null;
  if (r === 'you') return { pl: sh.h };
  if (r === 'source_ctl') return src ? { pl: ctlOf(g, src) } : null;
  if (r === 'source') return src && src.zone === 'battlefield' ? { obj: src } : null;   // c5c34c (Shield Dancer): to the source itself
  if (r === 'host_ctl') { const c = rec.obj || (o && o.attachedTo); return c ? { pl: ctlOf(g, c) } : null; }
  if (r === 'host_owner') { const c = rec.obj || o; return c ? { pl: (c.ownerCard && c.ownerCard.h) || (c.stolen && c.stolen.from) || c.owner || ctlOf(g, c) } : null; }   // e3e415 (Personal Incarnation): its owner (effects.js ownerSeat's)
  if (r === 'target' || r === 'chosen') { const t = sh.redirectObj || (o && o.chosenPermanent); return t && t.zone === 'battlefield' ? { obj: t } : sh.redirectPl ? { pl: sh.redirectPl } : null; }
  return null;
}
/** Deal `n` from `src` to a permanent or player (redirected damage: still that source's, still combat damage if it was). */
function deal(g, to, n, src, info, rec) {
  const dealer = ctlOf(g, src);
  const inf = { pvApplied: info.pvApplied, combat: !!info.combat, noPrevent: !!info.noPrevent, redirected: true, damage: true, src };
  // doublers and "+N" apply once to the event (614.5): damage to a permanent has been through them before it gets here
  // (the dealer's code), damage to a player has not (Game#damageOpp / damageYou apply them after prevention)
  if (rec && rec.pl && to.obj) n = dealer.modDamage(n, src, { combat: !!info.combat, perm: true, obj: to.obj });
  if (rec && rec.obj && to.pl) inf.noMod = true;
  if (to.obj) { const h = ctlOf(g, to.obj); return h.isCreature(to.obj) ? dealer.damageCreature(to.obj, n, src, inf) : dealer.damagePermanent(to.obj, n, src, inf); }
  if (to.pl === dealer) return dealer.damageYou(n, src, inf);
  const opp = (dealer.opps || []).find(p => p.game === to.pl);
  if (!opp) return 0;
  const r = dealer.damageOpp(opp, n, inf);
  if (dealer.checkOpp) dealer.checkOpp(opp);
  return r;
}
/** What follows the prevention (the reader's `then`). */
function rider(g, sh, take, src, rec) {
  const t = sh.rd.then, h = sh.h, o = sh.obj;
  if (!t) return;
  const n = t.n === 1 ? 1 : take;
  if (!(n > 0)) return;
  if (t.srcColours) { const cs = src ? (((src.zone === 'battlefield' && (src.home || g).chars) ? (src.home || g).chars(src).colors : null) || (src.def && src.def.colors) || []) : []; if (!t.srcColours.some(c => cs.includes(c))) return; }   // t326 (Samite Ministration)
  if (t.srcColour) { const cs = src ? (((src.zone === 'battlefield' && (src.home || g).chars) ? (src.home || g).chars(src).colors : null) || (src.def && src.def.colors) || []) : []; if (!cs.includes(t.srcColour)) return; }   // T326 (Honorable Passage: only a red source's)
  if (t.k === 'remove_counter') { if (o && o.zone === 'battlefield' && o.counters && o.counters[t.kind] > 0) { const had = o.counters[t.kind]; o.counters[t.kind] = Math.max(0, had - n); const gone = had - o.counters[t.kind]; ctlOf(g, o).dirty(); g.note(`    ${o.def.name} loses ${n === 1 ? 'a' : n} ${t.kind} counter${n === 1 ? '' : 's'}`);
    // e2 (Bloatfly Swarm): then each player gets a rad counter for each counter removed this way
    if (t.radEach && gone > 0) { const c = ctlOf(g, o); for (const p of c.table ? c.table.games.filter(x => !x.eliminated) : [c]) p.givePlayerCounter('rad', gone, { by: c }); } } }
  else if (t.k === 'put_counter' && t.later === 'end') {   // t326 (Scars of the Veteran): the total prevented, put on that creature at the beginning of the next end step
    const on = rec.obj || sh.toObj; if (!on || (t.ifCreature && !ctlOf(g, on).isCreature(on))) return;
    sh.laterN = (sh.laterN || 0) + n;
    if (!sh.laterSet) { sh.laterSet = true; const mv = on.moves || 0, T = g.table, at = (T && T.active) || h;
      at.endStep.push(h.delayed(() => { if (on.zone !== 'battlefield' || (on.moves || 0) !== mv || !(sh.laterN > 0)) return; ctlOf(g, on).addCounter(on, t.kind, sh.laterN); h.note(`    ${sh.laterN} ${t.kind} counter${sh.laterN > 1 ? 's' : ''} on ${on.def.name}`); }, sh.obj, 'put the counters at the beginning of the next end step')); }
  }
  else if (t.k === 'put_counter') { const on = t.on === 'that' ? (rec.obj || sh.toObj) : o; if (on && on.zone === 'battlefield') ctlOf(g, on).addCounter(on, t.kind, n); }
  else if (t.k === 'draw_half_both') {   // trip3 (Sokrates, Athenian Teacher): the source's controller and the player it would have dealt the damage to each draw half, rounded down
    const k = Math.floor(take / 2); if (!(k > 0)) return;
    const c = src ? ctlOf(g, src) : null, p = rec && rec.pl ? (rec.pl.game || rec.pl) : null;
    for (const x of [c, p]) if (x && x.draw && !x.eliminated) { x.note(`    ${x.name} draws ${k}`); x.draw(k); }
  }
  else if (t.k === 'gain_life') h.gainLife(take);
  else if (t.k === 'draw') { const c = src ? ctlOf(g, src) : null; if (c) { c.note(`    ${c.name} draws ${take}`); c.draw(take); } }
  else if (t.k === 'mill') {
    const k = take * (t.mult || 1);
    if (t.who === 'you') h.mill(k);
    else for (const p of h.livingOpps()) { if (p.game) p.game.mill(k); else p.library -= k; h.checkOpp(p); }
  }
  else if (t.k === 'damage' && t.reflex) {   // T326 (New Way Forward): a reflexive trigger: that much to the source's controller, then you draw that many
    const c = src ? ctlOf(g, src) : null; if (!o) return;
    const name = (o.def && o.def.name) || '(shield)';
    h.queueDelayed(o, `${name} — when damage is prevented this way, it deals ${take} damage to that source's controller and you draw ${take}`, { run: () => { if (c && !c.eliminated) deal(g, { pl: c }, take, o, {}); if (t.draw && !h.eliminated) { h.note(`    ${h.name} draws ${take}`); h.draw(take); } } });
  }
  else if (t.k === 'damage' && t.who === 'tgt_creature') {   // e3 (Channel Harm): "you may have ~ deal that much damage to target creature": one its controller chooses then (the AI: an opponent's it kills, else its biggest)
    if (!o || !h || h.eliminated) return;
    const EF = require('./effects'), lt = EF.legalTarget || null;
    const cs = (h.table ? h.table.games.filter(x => !x.eliminated) : [h]).flatMap(x => x.bf.filter(c => c.zone === 'battlefield' && !c.phasedOut && x.isCreature(c) && (!lt || lt(h, c, { src: o }))));
    let pick = null;
    if (h.isHuman) { const ws = cs.length && h.pilot.chooseEnemyTargets ? (h.pilot.chooseEnemyTargets(h, cs, 1, 'damage', () => cs) || []).filter(c => cs.includes(c)) : []; pick = ws[0] || null; if (pick && h.pilot.chooseMay && !h.pilot.chooseMay(h, { src: o }, `${o.def.name}: deal ${take} damage to ${pick.def.name}`)) pick = null; }
    else { const theirs = cs.filter(c => (c.home || h) !== h), kill = theirs.filter(c => (c.home || h).chars(c).toughness <= take), pw = c => (c.home || h).chars(c).power || 0;
      pick = (kill.length ? kill : theirs).sort((x, y) => pw(y) - pw(x))[0] || null; }
    if (pick) { h.note(`    ${o.def.name} deals ${take} damage to ${pick.def.name}`); deal(g, { obj: pick }, take, o, {}); }
  }
  else if (t.k === 'damage') { const c = src ? ctlOf(g, src) : null; if (c && o) deal(g, { pl: c }, take, o, {}); }
  else if (t.k === 'cmd_strike') {   // T326 (Judgment of Alexander): a reflexive trigger for damage from a creature: each commander creature h controls deals damage equal to its power to it
    if (!src || src.zone !== 'battlefield' || !ctlOf(g, src).isCreature(src)) return;
    const name = (o && o.def && o.def.name) || 'Judgment';
    h.queueDelayed(o || null, `${name} — whenever damage from a creature is prevented this way`, { run: () => {
      if (src.zone !== 'battlefield') return;
      for (const c of h.bf.filter(x => x.isCommander && !x.phasedOut && h.isCreature(x))) { if (src.zone !== 'battlefield') break; const p = Math.max(0, h.chars(c).power); if (p > 0) { h.note(`    ${c.def.name} deals ${p} damage to ${src.def.name}`); deal(g, { obj: src }, p, c, {}); } }
    } });
  }
  else if (t.k === 'reflect') {   // T326 (Comeuppance): a creature source is dealt that much; a noncreature source's controller is
    if (!o || !src) return;
    const sh0 = src.zone === 'battlefield' ? ctlOf(g, src) : null;
    if (sh0 && sh0.isCreature(src)) deal(g, { obj: src }, take, o, {}); else { const c = ctlOf(g, src); if (c) deal(g, { pl: c }, take, o, {}); }
  }
  else if (t.k === 'damage_aim') {   // T326 (Acolyte's Reward): the spell's second target, if it is still there
    const a = sh.aimTo; if (!a || !o) return;
    if (a.obj && a.obj.zone !== 'battlefield') return;
    if (a.pl && a.pl.eliminated) return;
    deal(g, a, take, o, {});
  }
  else if (t.k === 'reflex_damage') {
    // T103: "When damage is prevented this way, ~ deals that much damage to any other target": a reflexive trigger of the
    // permanent's controller (603.12) with the card's own damage effect, that much fixed; its target is chosen on the stack
    const x = o && sh.rd.rec && (sh.rd.rec.a.effects || []).find(e => e && e.op === 'damage');
    if (!x || !o) return;
    const words = `this creature deals ${take} damage to any ${t.other ? 'other ' : ''}target`;
    const dmg = Object.assign({}, x, { n: { kind: 'fixed', value: take }, text: words });
    require('./coverage').alias(dmg, x);
    h.queueDelayed(o, `${o.def.name} — when damage is prevented this way, it deals ${take} damage to any ${t.other ? 'other ' : ''}target`, { effects: [dmg] });
  }
  else if (t.k === 'create_token') {   // T115 (Inkshield): the card's own token effect, that many, for the shield's player, now
    if (!t.eff) { h.skip(sh.obj && sh.obj.def ? sh.obj.def.name : '(shield)', 'prevention rider: no token effect'); return; }
    const x = Object.assign({}, t.eff, { n: { kind: 'fixed', value: take }, text: 'create ' + take + ' tokens', condition: null });   // (e2 Ria Ivor: its "if damage is prevented this way" is this)
    require('./coverage').alias(x, t.eff);
    require('./effects').run(h, [x], { src: sh.obj || null, abilityText: '' });
  }
  else if (t.k === 'give_chosen_opp') {   // trip3 (Khârn the Betrayer): the permanent, to an opponent of its controller's choice
    const on = rec.obj || sh.toObj; if (!on || on.zone !== 'battlefield') return;
    const hc = ctlOf(g, on), opps = hc ? hc.livingOpps() : [];
    if (!opps.length) return;
    const p = (opps.length > 1 && hc.pilot.chooseNamedOpp ? hc.pilot.chooseNamedOpp(hc, opps, `gains control of ${on.def.name}`) : null) || opps[0], to = p.game || p;
    if (to && to !== hc && !to.eliminated) { to.takeControl(on, {}); g.note(`    ${to.name} gains control of ${on.def.name}`); }
  }
  else if (t.k === 'shuffle_that') {   // e2 (Weeping Angel): "that creature's owner shuffles it into their library"
    const on = rec.obj || sh.toObj; if (!on || on.zone !== 'battlefield') return;
    const hc = ctlOf(g, on); hc.move(on, 'library');
    const lh = (g.table ? g.table.games : [g]).find(x => x.you.library.includes(on)); if (lh) lh.shuffle(lh.you.library);
    g.note(`    ${on.def.name} is shuffled into its owner's library`);
  }
  else if (t.k === 'counters_on') {   // c5c34c (Temper, Brace for Impact): that many counters on the creature the shield protects
    const on = sh.toObj || rec.obj; if (!on || on.zone !== 'battlefield' || !(take > 0)) return;
    const hc = ctlOf(g, on) || g; hc.addCounter(on, t.kind, take); hc.note(`    ${on.def.name} gets ${take} ${t.kind} counter${take === 1 ? '' : 's'} (${sh.obj && sh.obj.def ? sh.obj.def.name : 'prevention'})`);
  }
  else if (t.k === 'exile_gy') {   // T326 (Immortal Coil): a card from its controller's graveyard per 1 prevented, as many as there are; the person picks, the AI the cheapest
    const gy = h.you.graveyard, k = Math.min(take, gy.length); if (k > 0) {
      let ps = h.isHuman && h.pilot.chooseCards ? (h.pilot.chooseCards(h, gy.slice(), k, 'exile', `${(o && o.def && o.def.name) || 'Prevention'}: choose ${k === 1 ? 'a card' : k + ' cards'} in your graveyard to exile`) || []).filter(x => gy.includes(x)) : [];
      if (new Set(ps).size !== k) ps = gy.slice().sort((a, b) => (a.def.mv || 0) - (b.def.mv || 0)).slice(0, k);
      for (const x of ps) h.move(x, 'exile'); } }
  else if (t.k === 'exile_top') { for (let i = 0; i < take && h.you.library.length; i++) h.move(h.you.library[0], 'exile'); }
}
// the order the AI applies them in: a standing "all" first (nothing is used up), then partial ones, then pools
/* (c5c34c Rock Hydra: a replacement that costs the creature its own counters goes after the free shields: the next-1 shield first) */
const rank = sh => (sh.rd.redirect ? 3 : 0) + (sh.rd.then && sh.rd.then.k === 'remove_counter' && sh.rd.to && sh.rd.to.k === 'self' ? 2.5 : sh.rd.pool || sh.rd.once ? 2 : sh.rd.amount === 'all' && !sh.rd.then ? 0 : 1);

/**
 * Damage `n` from `src` about to be dealt to rec.obj (a permanent) or rec.pl (a player's game): what is left after the
 * shields that apply. info: { combat, noPrevent, peek (predict only: nothing is used up, no rider, nothing redirected),
 * pvApplied (set by this function: the shields this event has been through) }.
 */
function apply(g, n, src, rec, info) {
  info = info || {};
  if (!(n > 0)) return n;
  const peek = !!info.peek, combat = !!info.combat;
  const all = temp(g).concat(standing(g));
  if (!all.length && !guardians(g).length) return n;   // (T326 Guardian Angel: its {1} payments, after the shields)
  // a new event starts with no shield applied; redirected damage carries the set of the event it came from
  const done = peek ? new Set() : info.redirected && info.pvApplied ? info.pvApplied : (info.pvApplied = new Set());
  if (rec.obj && g.table && rec.obj.unprevKey != null && rec.obj.unprevKey === g.table.turnId()) { info.noPrevent = true; info.noRedirect = true; }   // T326 (Whippoorwill: "can't be prevented or dealt instead to another permanent or player")
  const unprev = !!info.noPrevent || !!(g.table && g.table.unpreventable(src && src.home, combat, src));
  const cands = all.filter(sh => !done.has(sh) && fits(g, sh, src, rec, combat, n) && (!unprev || sh.rd.redirect || sh.rd.mirror || (sh.rd.then && sh.rd.then.n === 1)) && !(info.noRedirect && sh.rd.redirect));   // (e3 noRedirect: Lava Burst's damage to a creature)
  const affected = rec.obj ? ctlOf(g, rec.obj) : rec.pl;
  cands.sort((a, b) => rank(a) - rank(b) || (a.h === affected ? 0 : 1) - (b.h === affected ? 0 : 1));   // the affected player's own first
  while (n > 0 && cands.length) {
    let i = 0;
    if (!peek && cands.length > 1 && affected && affected.pilot && affected.pilot.chooseReplacement) {
      const opts = cands.map(label);
      if (new Set(opts).size > 1) { const k = affected.pilot.chooseReplacement(affected, { what: 'damage', n, src, to: rec, text: `${n} damage would be dealt to ${nameOf(g, rec)}: which applies first?` }, opts); if (k >= 0 && k < cands.length) i = k; }
    }
    const sh = cands.splice(i, 1)[0];
    done.add(sh);
    if (!fits(g, sh, src, rec, combat, n)) continue;
    const rd = sh.rd, take = takes(sh, n);
    // T326 (Eye for an Eye): a replacement that prevents nothing: the damage is dealt, and the rider deals that much again (615 no;
    // 614: so "can't be prevented" does not stop it)
    if (rd.mirror) { if (peek) continue; used(sh, n); g.note(`    ${sh.obj && sh.obj.def ? sh.obj.def.name : 'a replacement'}: ${n} damage to ${nameOf(g, rec)}, and that much to the source's controller`); rider(g, sh, n, src, rec); continue; }
    if (rd.redirect) {
      const to = redirectTo(g, sh, src, rec);
      if (!to || !(take > 0) || (to.obj && to.obj === rec.obj) || (to.pl && to.pl === rec.pl)) continue;
      // T326 (Blood of the Martyr: "you may have that damage dealt to you instead"): the shield's maker chooses; the AI takes it only to
      // save a creature of its own the damage would kill, with life to spare (a person is asked)
      if (rd.may) { const ctl = sh.h, o = rec.obj, oh = o && (o.home || g), left = o && oh && oh.chars(o) ? oh.chars(o).toughness - (o.damage || 0) : 0;
        const ai = !!ctl && !!o && oh === ctl && take >= left && ctl.you.life - take >= 10;
        const yes = peek ? ai : ctl && ctl.isHuman && ctl.pilot && ctl.pilot.chooseMay ? !!ctl.pilot.chooseMay(ctl, {}, `have the ${take} damage to ${nameOf(g, rec)} dealt to you instead${sh.obj && sh.obj.def ? ' (' + sh.obj.def.name + ')' : ''}`) : ai;
        if (!yes) continue; }
      if (peek) { n -= take; continue; }
      used(sh, take);
      g.note(`    ${take} damage to ${nameOf(g, rec)} is dealt to ${nameOf(g, to)} instead${sh.obj && sh.obj.def ? ' (' + sh.obj.def.name + ')' : ''}`);
      n -= take;
      deal(g, to, take, src, info, rec);
      continue;
    }
    if (unprev) { if (!peek) rider(g, sh, 0, src, rec); continue; }
    if (!(take > 0)) continue;
    // T326 (Battletide Alchemist: "you may prevent"): the shield's controller chooses; the AI prevents damage to itself and its own
    if (rd.may) { const ctl = sh.h, mine = !!ctl && affected === ctl; const yes = peek || !ctl || !ctl.pilot || !ctl.pilot.chooseMay ? mine : !!ctl.pilot.chooseMay(ctl, {}, `prevent ${take} of the ${n} damage to ${nameOf(g, rec)}${sh.obj && sh.obj.def ? ' (' + sh.obj.def.name + ')' : ''}`); if (!yes) continue; }
    if (peek) { n -= take; continue; }
    used(sh, take);
    g.note(`    ${take === n ? 'the' : take} damage to ${nameOf(g, rec)} is prevented${sh.obj && sh.obj.def ? ' (' + sh.obj.def.name + ')' : ''}`);
    n -= take;
    rider(g, sh, take, src, rec);
    if (rec.pl && !rec.obj && rec.pl.emit) rec.pl.emit('damage_prevented', { controller: 'you', amount: take, src });   // T171: "Whenever damage that would be dealt to you is prevented" (Selfless Squire)
  }
  // T326 (Guardian Angel): "you may pay {1} any time you could cast an instant. If you do, prevent the next 1 damage …": what is left,
  // its payer's {1} each (the AI: to itself or its own, as much as its mana pays; a person is asked how much)
  if (n > 0 && !unprev) for (const gd of guardians(g)) {
    if (!(gd.toObj ? rec.obj === gd.toObj : rec.pl === gd.toPl && !rec.obj)) continue;
    const P = gd.h, mine = affected === P, M = require('./mana');
    const pays = k => { const c = M.parseCost('{' + k + '}'); return P.planPay(c); };
    let k = 0;
    if (P.isHuman && P.pilot.chooseNumber && !peek) k = Math.max(0, Math.min(n, +P.pilot.chooseNumber(P, gd.src, 0, n, `pay {1} for each damage to ${nameOf(g, rec)} to prevent (up to ${n})`) || 0));
    else if (mine) { k = n; while (k > 0 && !pays(k)) k--; }
    if (!(k > 0)) continue;
    if (peek) { n -= k; continue; }
    const plan = pays(k); if (!plan) continue;
    P.pay(plan); n -= k;
    g.note(`    ${P.name} pays {${k}}: ${k} damage to ${nameOf(g, rec)} is prevented${gd.src && gd.src.def ? ' (' + gd.src.def.name + ')' : ''}`);
    if (rec.pl && !rec.obj && rec.pl.emit) rec.pl.emit('damage_prevented', { controller: 'you', amount: k, src });
  }
  return n;
}
/** T326 (Guardian Angel): this turn's "pay {1}: prevent the next 1 damage to that permanent or player" records. */
function guardians(g) { const S = store(g), k = turnOf(g); return (S.guardians || []).filter(x => x.until === k); }
function guardian(g, x) { const S = store(g); S.guardians = guardians(g).concat([Object.assign({ h: g, until: turnOf(g) }, x)]); }
/**
 * Is all damage from `src` to the recipient prevented by a shield that is not used up and does nothing else (a fog, Fog
 * Bank, Dolmen Gate)? Combat is worked out ahead with this (Table#duel, the AI's attacks and blocks).
 */
function full(g, src, rec, combat) {
  if (g.table && g.table.unpreventable(src && src.home, combat, src)) return false;
  if (rec && rec.obj && g.table && rec.obj.unprevKey != null && rec.obj.unprevKey === g.table.turnId()) return false;   // T326 (Whippoorwill)
  for (const sh of temp(g).concat(standing(g))) {
    const rd = sh.rd;
    if (rd.pool || rd.once || rd.redirect || rd.then || rd.amount !== 'all' || sh.amt != null) continue;
    if (fits(g, sh, src, rec, combat, 1)) return true;
  }
  return false;
}
/** A fog this turn (all combat damage, whoever it is dealt to), for the AI and the table's labels: { key, except } | null. */
function fogOf(T) {
  const g = T.games && T.games[0];
  if (!g) return null;
  const sh = temp(g).find(s => s.rd.combat === true && s.rd.amount === 'all' && !s.rd.pool && !s.rd.once && !s.rd.redirect && s.rd.to.k === 'any' && !s.rd.both && (!s.rd.from || (s.rd.from.creature && !s.rd.from.chosen && !s.rd.from.target && !s.rd.from.that)));
  if (!sh) return null;
  return { key: T.turnId(), except: sh.rd.from ? (sg, src) => !fromFits(sg, sh, src) : null };
}
function clear(g) { store(g).shields = []; }
/** "Damage that would reduce your life total to less than N reduces it to N instead" (Worship, Ali from Cairo): the damage left. */
function floor(pl, n) {
  if (!(n > 0) || !pl || !pl.bf) return n;
  // T92: a spell's floor for this turn (Angel's Grace; effects.js prevent_damage)
  const ft = pl.floorTurn;
  if (ft && pl.table && ft.key === pl.table.turnId()) { const life = pl.you.life; if (life >= ft.floor && life - n < ft.floor) { pl.note(`    ${ft.src ? ft.src.def.name : 'a spell'}: the damage reduces ${pl.name}'s life total to ${ft.floor}`); n = life - ft.floor; } }
  for (const o of pl.bf) {
    const list = o.def.rdPrev;
    if (!list || o.neutered || o.phasedOut || o.faceDown) continue;
    for (const rd of list) {
      if (rd.form !== 'floor' || !condOk({ rd, obj: o, h: pl })) continue;
      const life = pl.you.life;
      if (life >= rd.floor && life - n < rd.floor) { pl.note(`    ${o.def.name}: the damage reduces ${pl.name}'s life total to ${rd.floor}`); n = life - rd.floor; }
    }
  }
  return n;
}

/**
 * Can't damage from `src` (controlled by seat sg) be prevented (615.12, 614.16)? A permanent's rule (def.rdUnprev: Sunspine Lynx
 * any damage; Questing Beast / Frenzied Baloth combat damage; Malignus its own) or a spell's for the turn (unprevTurn: Skullcrack).
 */
function unprev(T, sg, combat, src) {
  if (!T || !T.games) return false;
  if (T.unprevTurn && T.unprevTurn.until === T.turnId() && (!T.unprevTurn.combat || combat)) return true;
  // c5c34c (Alchemist's Gambit): the extra turn that spell made (the first extra turn its caster takes after it resolved)
  { const x = T.unprevExtra; if (x && T.active === x.g && x.g.extraTurnNow && (x.g.turnSeq || 0) > x.after) { if (x.turn == null) x.turn = T.turnId(); if (x.turn === T.turnId()) return true; } }
  for (const g of T.games) {
    if (g.eliminated) continue;
    for (const o of g.bf) {
      const list = o.def.rdUnprev;
      if (!list || o.neutered || o.faceDown || o.phasedOut) continue;
      for (const u of list) {
        if (u.combat && !combat) continue;
        if (u.by === 'self' && src !== o) continue;
        if (u.by === 'you' && !(g === sg && src && src.zone === 'battlefield' && g.isCreature(src))) continue;
        return true;
      }
    }
  }
  return false;
}
/** A spell's "Damage can't be prevented this turn" (Skullcrack, Flaring Pain). */
function unprevForTurn(g) { const T = g.table; if (!T) return; T.unprevTurn = { until: T.turnId(), combat: false }; }

module.exports = { dmgColoursOf, unprev, unprevForTurn, apply, full, add, guardian, guardians, temp, standing, fogOf, clear, floor, fits, label };
