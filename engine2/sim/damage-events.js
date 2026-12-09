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

let F = null;
const lc = s => String(s || '').toLowerCase();
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = w => (NUM[w] != null ? NUM[w] : /^\d+$/.test(w) ? +w : null);
const COLORS = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const TYPES = new Set(['creature', 'planeswalker', 'permanent', 'artifact', 'enchantment', 'land', 'battle']);

/** The trigger head ("this creature deals damage to an opponent") of a triggered ability's text. */
function headOf(text) {
  let t = lc(text).replace(/\([^)]*\)/g, '').trim();
  { const q = /"(when(?:ever)? [^"]+)"/.exec(t); if (q) t = q[1]; }   // a granted trigger: the quoted words
  t = t.replace(/\bthis token\b/g, 'this creature');
  t = t.replace(/^[^—"]*?— (?=when)/, '');
  const m = /^(?:whenever|when) (.+?)(?:,|$)/.exec(t);
  return m ? m[1].trim() : null;
}

/**
 * One side of a damage event: a player or an object. Returns { player, obj, plural, test(g, src, side) } or null.
 * `side` = { obj, pl, ctl } (ctl: the Game controlling obj).
 */
function selector(phrase, def, role) {
  let p = phrase.trim().replace(/^the /, '');
  let plural = false;
  const om = /^(one or more|(\w+) or more)(?: of)? (.+)$/.exec(p);
  if (om) { if (om[1] !== 'one or more') return null; plural = true; p = om[3]; }
  const pl = (test) => ({ player: true, plural, test: (g, src, s) => s.pl != null && test(g, src, s.pl) });
  if (/^(you|your)$/.test(p)) return pl((g, src, x) => x === g);
  if (/^(an opponent|opponents|your opponents|each opponent|one of your opponents|another player)$/.test(p)) { if (/^(opponents|your opponents)$/.test(p)) plural = true; return pl((g, src, x) => x !== g); }
  if (/^(a player|players)$/.test(p)) return pl(() => true);
  if (/^enchanted player$/.test(p)) return pl((g, src, x) => !!src.enchantsPlayer && x === src.enchantsPlayer);
  const names = [def.name, def.frontName, String(def.name || '').split(',')[0], String(def.name || '').split(' // ')[0]].filter(Boolean).map(lc).map(n => n.replace(/^the /, ''));
  if (/^(this (creature|permanent|artifact|enchantment|land|vehicle)|it|~)$/.test(p) || names.includes(p) || names.some(n => n.split(/[ ,]/)[0] === p && p.length > 3)) {
    return { self: true, plural, test: (g, src, s) => s.obj === src };
  }
  if (/^(enchanted|equipped) (creature|planeswalker|permanent)$/.test(p)) return { attached: true, plural, test: (g, src, s) => !!s.obj && s.obj === src.attachedTo };
  // "a source", "a red source you control", "another source you control", "a noncreature source you control", "a source an opponent controls"
  const sm = /^(?:a|an|another) ((?:(?:non-?creature|white|blue|black|red|green|colorless) )*)source(?: (you control|an opponent controls|your opponents control))?(?: other than (?:this [a-z]+|~))?$/.exec(p);
  if (sm) {
    const adj = sm[1].trim().split(/\s+/).filter(Boolean), other = /^another\b|other than/.test(p);
    return { plural, test: (g, src, s) => {
      const o = s.obj; if (!o) return false;
      if (other && o === src) return false;
      if (sm[2] && (sm[2] === 'you control') !== (s.ctl === g)) return false;
      for (const a of adj) {
        if (/^non-?creature$/.test(a) && (o.zone === 'battlefield' ? (s.ctl || g).isCreature(o) : o.def.isCreature)) return false;
        if (COLORS[a] && !(o.def.colors || []).includes(COLORS[a])) return false;
        if (a === 'colorless' && (o.def.colors || []).length) return false;
      }
      return true;
    } };
  }
  // "an instant or sorcery spell you control", "a spell you control", "a spell"
  const sp = /^(?:a|an) ((?:white|blue|black|red|green) )?((?:instant or sorcery|instant|sorcery) )?spell(?: (you control))?$/.exec(p);
  if (sp) {
    const types = sp[2] ? sp[2].trim().split(' or ') : null, col = sp[1] && COLORS[sp[1].trim()];
    return { plural, test: (g, src, s) => {
      const o = s.obj; if (!o || o.zone === 'battlefield' || !o.def) return false;
      if (!(o.def.types.has('instant') || o.def.types.has('sorcery') || o.zone === 'stack')) return false;
      if (types && !types.some(t => o.def.types.has(t))) return false;
      if (col && !(o.def.colors || []).includes(col)) return false;
      return !sp[3] || s.ctl === g;
    } };
  }
  // An object: "a creature you control", "a Dragon you control", "a creature an opponent controls", "a creature you control
  // with flash or haste", "a permanent", "a Human", "a creature or planeswalker an opponent controls", "a blocking creature".
  if (plural && !/^(a|an|another|any) /.test(p)) p = 'a ' + p.replace(/\b(creature|permanent|planeswalker|artifact)s\b/g, '$1').replace(/^([a-z]+?)(e?s)\b/, (w, b, e) => TYPES.has(b) || TYPES.has(b + 'e') ? w : (e === 'es' && !/(ch|sh|x|s|o)$/.test(b) ? b + 'e' : b));
  const gm = /^(?:a|an|another|any) (.+?)(?: (you control|an opponent controls|your opponents control|you don'?t control))?((?: with | that | other than ).+)?$/.exec(p);
  if (gm && !/\b(source|spell|player|opponent|you)\b/.test(gm[1])) {
    const words = gm[1].split(/\s+/), types = [], colors = [], rest = [];
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (w === 'or' || w === 'and/or') continue;
      if (TYPES.has(w)) types.push(w);
      else if (COLORS[w]) colors.push(COLORS[w]);
      else rest.push(w);
    }
    const ctl = gm[2] ? (gm[2] === 'you control' ? 'you' : 'opp') : null;
    const f = {};
    if (types.length) f.types = types;
    if (colors.length) f.colors = colors;
    if (ctl) f.controller = ctl;
    if (/^another\b/.test(p)) f.other = true;
    const txt = (rest.filter(Boolean).join(' ') + (gm[3] || '')).trim();
    if (txt) f.text = txt;
    if (!f.types && !f.text && !f.colors) return null;
    return { plural, test: (g, src, s) => {
      if (!s.obj || !s.obj.def) return false;
      if (!F) F = require('./filter');
      if (ctl && (ctl === 'you') !== (s.ctl === g)) return false;
      if (f.text && /\bblocking\b/.test(f.text)) { if (!s.obj.blocking) return false; }
      const f2 = Object.assign({}, f, { controller: null, text: f.text ? f.text.replace(/\bblocking\b/, '').trim() || null : null });
      return F.matches(g, f2, s.obj, src);
    } };
  }
  return null;
}

/** A side that may be several things: "a creature or opponent", "you or a permanent you control", "a permanent or player". */
function anySelector(phrase, def, role) {
  const whole = selector(phrase, def, role);
  if (whole) return whole;
  const p = phrase.trim();
  // "X and/or Y", "X or Y": try each split point
  const parts = p.split(/ (?:or|and\/or) /);
  for (let i = 1; i < parts.length; i++) {
    let a = parts.slice(0, i).join(' or '), b = parts.slice(i).join(' or ');
    // "a creature or opponent", "a permanent or player": the article carries over
    const art = /^(a|an|one or more) /.exec(a);
    let sb = selector(b, def, role);
    if (!sb && art) sb = selector((/^[aeiou]/.test(b) && art[1] !== 'one or more' ? 'an ' : art[1] + ' ') + b, def, role);
    const sa = selector(a, def, role);
    if (sa && sb) return { plural: sa.plural || sb.plural, player: sa.player && sb.player, test: (g, src, s) => sa.test(g, src, s) || sb.test(g, src, s) };
  }
  return null;
}

/**
 * The reading of a "deals damage" / "is dealt damage" trigger, cached on rec. null = not understood.
 * { form: 'source'|'recipient', from, to (selectors or null), combat (true/false/null), min, exact, perSource, firstTime, head }
 */
function spec(rec, def) {
  if (rec._dmgSpec !== undefined) return rec._dmgSpec;
  return (rec._dmgSpec = readSpec(rec, def));
}
function readSpec(rec, def) {
  const text = String((rec.a && rec.a.text) || '');
  if (/\band whenever\b/i.test(text)) return null;          // Sahir: two triggers in one
  let h = headOf(text);
  if (!h) return null;
  h = h.replace(/^(.+?) becomes tapped or (is dealt)\b/, '$1 $2');    // Cryoshatter: the dealt-damage half (becomes_tapped is its own trigger)
  const out = { head: h, combat: null, min: null, exact: null, firstTime: false, bySource: false, from: null, to: null };
  if (/ for the first time each turn$/.test(h)) { out.firstTime = true; h = h.replace(/ for the first time each turn$/, ''); }
  if (/\b(excess|lethal|fights?)\b/.test(h)) return null;
  const amt = s => { if (!s) return; const e = /^exactly (\w+) $/.exec(s), m = /^(\w+) or more $/.exec(s); if (e) out.exact = num(e[1]); if (m) out.min = num(m[1]); };
  const cmb = s => { if (s) out.combat = s.trim() === 'combat'; };
  let m;
  if ((m = /^((?:non)?combat )?damage is dealt to (.+)$/.exec(h))) {
    cmb(m[1]); out.form = 'recipient'; out.to = anySelector(m[2], def, 'to');
    if (!out.to) return null;
  } else if ((m = /^(.+?)(?:'re| is| are) dealt (exactly \w+ |\w+ or more )?((?:non)?combat )?damage(?: by (.+))?$/.exec(h))) {
    out.form = 'recipient'; out.to = anySelector(m[1], def, 'to'); amt(m[2]); cmb(m[3]);
    if (m[4]) { if (/^a single source$/.test(m[4])) out.bySource = true; else { out.from = anySelector(m[4], def, 'from'); out.bySource = true; if (!out.from) return null; } }
    if (!out.to) return null;
  } else if ((m = /^(.+?) deals? (exactly \w+ |\w+ or more )?((?:non)?combat )?damage(?: to (.+?))?(?: during your turn)?$/.exec(h))) {
    out.form = 'source'; out.from = anySelector(m[1], def, 'from'); amt(m[2]); cmb(m[3]);
    if (/ during your turn$/.test(h)) out.yourTurn = true;
    if (m[4]) { out.to = anySelector(m[4], def, 'to'); if (!out.to) return null; }
    if (!out.from) return null;
  } else return null;
  if ((out.min === null && /\bor more (?:non)?(?:combat )?damage\b/.test(h)) || (out.exact === null && /\bexactly\b/.test(h))) return null;
  return out;
}

/** Does the trigger's condition only restate its head ("deals damage to an opponent", "combat damage")? Then it is read here. */
function condRead(rec, sp) {
  const c = lc(rec.a.trigger && rec.a.trigger.condition && rec.a.trigger.condition.text).trim().replace(/[.,]$/, '');
  if (!c) return true;
  if (/^(if|as long as|unless|only|during|while)\b/.test(c) && !/^during your turn$/.test(c)) return false;
  const h = sp.head;
  return h.includes(c.replace(/^(whenever|when) /, '')) || c.replace(/^(whenever|when) /, '').includes(h) || /^((non)?combat damage|to an? [a-z ]+|deals [a-z0-9 ]+)$/.test(c);
}

/**
 * The instances of this trigger in a batch: [{ amount, obj, src, to, pl, combat }] (empty: it does not trigger).
 * g: the trigger's controller; src: the trigger's source; batch: records of one damage step.
 */
function instances(g, src, rec, batch) {
  const sp = spec(rec, src.def);
  if (!sp) return [];
  const T = g.table;
  if (sp.yourTurn && T && T.active !== g) return [];
  const recs = batch.filter(r => r.amount > 0 && (sp.combat == null || !!r.combat === sp.combat) && (!sp.firstTime || r.first));
  const side = r => ({ obj: r.to || null, pl: r.to ? null : r.pl, ctl: r.to ? (r.to.home || r.by) : null });
  const srcSide = r => ({ obj: r.src || null, pl: null, ctl: r.srcCtl });
  const okFrom = r => !sp.from || sp.from.test(g, src, srcSide(r));
  const okTo = r => !sp.to || sp.to.test(g, src, side(r));
  const hit = recs.filter(r => okFrom(r) && okTo(r));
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
    const amount = rs.reduce((n, r) => n + r.amount, 0);
    if (sp.min != null && amount < sp.min) continue;
    if (sp.exact != null && amount !== sp.exact) continue;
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
    for (const h of games) for (const o of h.you.library) if (o.def.isCreature) sources.push([o, h]);
  }
  const players = games.map(h => h).concat(T ? [] : g.opps);
  const tos = [[src, null], src.attachedTo ? [src.attachedTo, null] : null].filter(Boolean).concat(objs.map(([o]) => [o, null])).concat(players.map(p => [null, p]));
  const amounts = [sp.exact != null ? sp.exact : sp.min != null ? sp.min : 2];
  for (const combat of sp.combat == null ? [false, true] : [sp.combat]) for (const [s, sc] of sources) for (const [to, pl] of tos) {
    if (to === s) continue;
    const r = { src: s, srcCtl: sc, by: sc, to, pl, amount: amounts[0], combat, first: true };
    if (instances(g, src, rec, [r]).length) return [r];
  }
  return null;
}

module.exports = { spec, instances, condRead, synth, headOf, selector, anySelector };
