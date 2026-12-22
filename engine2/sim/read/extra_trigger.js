'use strict';
// The part extra_trigger (P55d): "… that ability triggers an additional time" (603.2d: a static ability that makes a triggered
// ability trigger additional times; each instance goes on the stack on its own). Read once here; e.rd.st is what Game#rules
// files (rules.js classifyStatic reads it, nothing else reads these words):
//   { kind: 'read_elsewhere', by }                   Birgi's "can boast twice" (Game#activatable, read/activated.js boastTwice);
//                                                    Hama Pashar's room abilities (read/venture.js def.rdRoomTwice, dungeons.js)
//   { kind: 'attack_trigger_extra', whose }         "a creature [you control] attacking causes …" (Isshin 'any', Wulfgar 'you')
//   { kind: 'cdmg_trigger_extra', whose }           "a creature you control dealing combat damage to a player causes …" (Felix)
//   { kind: 'event_trigger_extra', event }          T326: a player drawing (Krang), turning a face-down permanent face up (Panoptic)
//   { kind: 'spell_trigger_extra', types }          Veyran (read/trigger_cast_spell.js extraOf)
//   { kind: 'src_trigger_extra', attached, f, another, whose }
//                                                    "If a triggered ability of <a permanent> triggers" (Harmonic Prodigy, Delney,
//                                                    Annie Joins Up, Roaming Throne, Wizard's Staff): f is a read/trigger_etb.js
//                                                    filter; another = the alternatives "another" applies to (the source itself
//                                                    is not one of them); srcFits decides.
//   { kind: 'trigger_extra', … }                    a permanent entering / leaving / a creature dying (read/trigger_etb.js extraOf,
//                                                    read/trigger_leave.js dyingExtraOf)
// Anything else (a granted or activated doubler, a condition on the doubling, an event no path doubles) is e.rd.unread: the
// lock gives the card words:extra_trigger and Game#audit records the static as unread.
const TE = require('./trigger_etb');
const lc = s => String(s || '').toLowerCase();

const ADDL = /(?:that ability|it) triggers an additional time/;
const SRC_RE = /^if a triggered ability of (.+?) triggers, (?:that ability|it) triggers an additional time\.?$/;
const ATTACK_RE = /^if a creature( you control)? attacking causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time\.?$/;

const CDMG_RE = /^if a creature( you control)? dealing combat damage to a player causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time\.?$/;

/** The sentence the doubling is printed in: the ability's own words, a Siege's "• Mardu — " prefix dropped (Game#active gates it). */
function sentence(a) { return lc(a && a.text).replace(/^\s*•\s*[a-z][a-z ]*? —\s*/, '').replace(/\s+/g, ' ').trim(); }

/** "a Shaman or another Wizard you control" -> { f, another } | null. */
function subjectOf(s0) {
  const chosen = / you control of the chosen type$/.test(s0);   // Roaming Throne
  const s = s0.replace(/ of the chosen type$/, '');
  if (/^(?:equipped|enchanted) creature$/.test(s)) return { attached: true };
  // Echoes of Eternity: "a colorless spell you control or another colorless permanent you control": each item may name its
  // own "you control"; a "spell" item is read as a permanent and marked (srcFits: its triggers while it is on the stack)
  const spells = [];
  const items = s.replace(/ you control$/, '').split(/,\s*(?:or\s+)?|\s+or\s+(?!less\b|greater\b|more\b)/).map((x, i) => { let y = x.trim().replace(/ you control$/, ''); if (/ spell$/.test(y)) { spells.push(i); y = y.replace(/ spell$/, ' permanent'); } return y; });
  const another = [];
  const clean = items.map(it => { const m = /^(?:an?\s+)?another\s+(.+)$/.exec(it); if (m) { const one = TE.readFilter(m[1]); if (one.unread || !one.alts || one.alts.length !== 1) another.push(null); else another.push(one.alts[0].noun); return m[1]; } return it; });
  if (another.includes(null)) return null;
  const f = TE.readFilter(clean.join(' or ') + (/ you control$/.test(s) ? ' you control' : ''));
  if (!f.unread && f.alts && f.alts.length !== items.length) return null;
  if (f.unread || !f.alts || !f.alts.length) return null;
  if (chosen) f.adj.chosenType = true;
  for (const i of spells) if (f.alts[i]) f.alts[i] = Object.assign({}, f.alts[i], { noun: 'permanent', spell: true });
  // "another" before the first item with no other item named ("another Wolf or battle") is every item
  const all = another.length && items.length > 1 && /^(?:an?\s+)?another\s/.test(items[0]) && items.slice(1).every(x => !/^an?\s/.test(x));
  return { f, another: all ? f.alts.map(x => x.noun) : another };
}

/** The doubling a static's words give, or { unread }. */
function readWords(a, e, def) {
  let t = sentence(a);
  const why = String((a && a.text) || (e && e.text) || '').slice(0, 160);
  if (/^commander creatures you own have "room abilities of dungeons you own trigger an additional time\.?"\.?$/.test(t)) return { st: { kind: 'read_elsewhere', by: 'venture' } };   // e2 (Dungeon Delver)
  // T326 (The Valeyard): "If an opponent would face a villainous choice, they face that choice an additional time." (701.56):
  // effects.js villain runs each facing opponent's choice once more per such permanent (Game#rules villainExtra);
  // "While voting, you may vote an additional time." is read by read/vote.js extraOf (effects.js voteAt)
  if (/^if an opponent would face a villainous choice, they face that choice an additional time\.?$/.test(t)) return { st: { kind: 'villain_extra' } };
  if (/^while voting, you (?:may vote an additional time|get an additional vote)\.?$/.test(t)) return { st: { kind: 'read_elsewhere', by: 'vote' } };
  if (a && a.kind !== 'static') return { unread: why };                                  // granted, activated (Lwaxana), replacement (Valeyard)
  if (/^creatures you control can boast twice during each of your turns rather than once\.?$/.test(t)) return { st: { kind: 'read_elsewhere', by: 'boast' } };
  if (/^room abilities of dungeons you own trigger an additional time\.?$/.test(t)) return { st: { kind: 'read_elsewhere', by: 'venture' } };
  let m = ATTACK_RE.exec(t);
  if (m) return { st: { kind: 'attack_trigger_extra', whose: m[1] ? 'you' : 'any' } };
  // T191: "If a creature you control dealing combat damage to a player causes a triggered ability of a permanent you control to
  // trigger, …" (Felix Five-Boots): Game#emit doubles your permanents' deal_combat_damage triggers (and poisonous) for a hit player
  m = CDMG_RE.exec(t);
  if (m) return { st: { kind: 'cdmg_trigger_extra', whose: m[1] ? 'you' : 'any' } };
  // T326: "If a player drawing a card causes a triggered ability of a permanent you control to trigger, …" (Krang, the
  // All-Powerful): Game#emit doubles your permanents' draw triggers; "If turning a face-down permanent face up causes …"
  // (Panoptic Projektor): their turned_face_up triggers
  if (/^if a player drawing a card causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time\.?$/.test(t)) return { st: { kind: 'event_trigger_extra', event: 'draw' } };
  // trip3 (Wayta, Trainer Prodigy): "If a creature you control being dealt damage causes a triggered ability of a permanent you control
  // to trigger, …": Game#_damageTriggers repeats your permanents' dealt_damage triggers set off by damage to your creature
  if (/^if a creature you control being dealt damage causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time\.?$/.test(t)) return { st: { kind: 'dmgd_trigger_extra' } };
  // t326 (Dr. Beverly Crusher): "If you gaining life causes a triggered ability of a permanent you control to trigger, …": Game#emit
  // doubles your permanents' lifegain triggers for your own life gain (never an opponent's, evt.controller 'opp')
  if (/^if you gaining life causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time\.?$/.test(t)) return { st: { kind: 'event_trigger_extra', event: 'lifegain', you: true } };
  if (/^if turning a face-down permanent face up causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time\.?$/.test(t)) return { st: { kind: 'event_trigger_extra', event: 'turned_face_up' } };
  { const x = require('./trigger_cast_spell').extraOf(t); if (x && /^if you casting or copying an instant or sorcery spell causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time\.?$/.test(t)) return { st: x }; }
  // T103: "As long as Cloud is equipped, if a triggered ability of …": the condition is read by read/branch.js (its printed
  // words, case kept for the name check); Game#rules checks k.condition. A condition it cannot read stays unread.
  let condition = null;
  // c5c34c (Bifur): 'As long as you have an enduring story, if a triggered ability of a Dwarf you control triggers, …': the rule's condition (Game#rules k.condition)
  let asLong = false;
  { const cm = /^as long as ([^,]+), (if a triggered ability of .+)$/.exec(t);
    if (cm) { const raw = String(a.text || '').replace(/\s+/g, ' ').trim(), cut = raw.indexOf(','); condition = { text: raw.slice(0, cut) };
      const rd = require('./branch').read(condition); if (!rd || rd.k === 'text' || rd.unread) return { unread: why }; t = cm[2]; asLong = rd.k === 'story'; } }
  // e2 (Sanctum of All): "If a triggered ability of another Shrine you control triggers while you control six or more Shrines, that
  // ability triggers an additional time.": the "while" is the rule's condition (read/branch.js 'control', Game#rules k.condition)
  let whileCond = false;
  { const wm = /^(if a triggered ability of .+?) triggers while (you control (?:one|two|three|four|five|six|seven|eight|\d+) or more [a-z]+), ((?:that ability|it) triggers an additional time\.?)$/.exec(t);
    if (wm && !condition) { const raw = String(a.text || '').replace(/\s+/g, ' ').trim(), i = raw.toLowerCase().indexOf(wm[2]); condition = { text: i >= 0 ? raw.slice(i, i + wm[2].length) : wm[2] };
      const rd = require('./branch').read(condition); if (!rd || rd.k === 'text' || rd.unread) return { unread: why }; t = wm[1] + ' triggers, ' + wm[3]; whileCond = true; } }
  m = SRC_RE.exec(t);
  if (m) {
    // "Cloud or an Equipment attached to it": the source itself or an Aura / Equipment attached to it
    const so = /^(.+?) or an? (equipment|aura) attached to (?:it|him|her|them)$/.exec(m[1]);
    if (so && (so[1] === '~' || so[1] === 'this creature' || (def && lc(def.name).split(',')[0] === so[1]))) return { st: Object.assign({ kind: 'src_trigger_extra', attached: false, selfOr: so[2], f: null, another: [] }, condition ? { condition } : {}) };
    if (condition && !whileCond && !asLong) return { unread: why };
    // t326 (Jabs, Mistress of Mockery): "a permanent you control but don't own": srcFits also wants a source another player owns
    const notOwn = / you control but (?:don't|do not) own$/.test(m[1]);
    const sj = subjectOf(notOwn ? m[1].replace(/ but (?:don't|do not) own$/, '') : m[1]);
    if (!sj) return { unread: why };
    if (sj.attached) return whileCond || asLong ? { unread: why } : { st: { kind: 'src_trigger_extra', attached: true, f: null, another: [] } };
    return { st: Object.assign({ kind: 'src_trigger_extra', attached: false, f: { alts: sj.f.alts, adj: sj.f.adj }, whose: sj.f.whose || 'any', another: sj.another }, notOwn ? { notOwn: true } : {}, whileCond || asLong ? { condition } : {}) };
  }
  if (/^if an? .+? entering(?: the battlefield)?(?: under your control)?(?: or leaving the battlefield)? causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time\.?$/.test(t)) {
    const x = TE.extraOf(t); return x && !x.unread ? { st: x } : { unread: why };
  }
  if (/^if an? .+? dying causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time\.?$/.test(t)) {
    const x = require('./trigger_leave').dyingExtraOf(t); return x ? { st: x } : { unread: why };
  }
  return { unread: why };
}

/** e.rd for one extra_trigger effect: { st } or { unread }. */
function read(e, a, def) {
  if (e.rd && e.rd.part === 'extra_trigger') return e.rd;
  // T326 (Lwaxana Troi, Charming Guest): "{2}, {T}: Choose another target creature you control. For as long as ~ remains tapped, if a
  // triggered ability of that creature triggers, that ability triggers an additional time.": the target's triggers, while this source stays
  // tapped (effects.js extra_trigger 'tapped_target': obj.trigExtraWhile; Game#tapLinkExtra); the condition is that duration (condRead)
  { const nm = def && def.name ? lc(def.name).split(' // ')[0] : '', sh = nm.split(', ')[0];
    const at = nm ? lc(a && a.text).split(nm).join('~').split(sh).join('~') : '';
    if (a && a.kind === 'activated' && e.target && e.target.n_targets === 1 && /:\s*choose another target creature you control\. for as long as ~ remains tapped, if a triggered ability of that creature triggers, that ability triggers an additional time\.?$/.test(at)) {
      e.rd = { part: 'extra_trigger', form: 'tapped_target', condRead: true }; return e.rd; } }
  const r = readWords(a, e, def);
  e.rd = Object.assign({ part: 'extra_trigger' }, r);
  return e.rd;
}

function parse(def) {
  const walk = (effs, a, nested) => { for (const e of effs || []) { if (!e || !e.op) continue; if (e.op === 'extra_trigger') read(e, nested ? { kind: 'granted', text: a.text } : a, def); for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k]), a, nested || e.op === 'grant_ability'); } };
  for (const a of def.abilities || []) walk(a.effects, a, false);
}

/** Does a src_trigger_extra doubler x (on x.src) apply to a triggered ability of src (g = the doubler's controller)? */
function srcFits(g, x, src, F) {
  if (x.attached) return x.src.attachedTo === src;
  if (x.selfOr) return !!src && src.zone === 'battlefield' && (src === x.src || (src.attachedTo === x.src && (x.selfOr === 'aura' ? src.def.isAura : src.def.isEquipment)));
  if (!src) return false;
  const onStack = src.zone === 'stack';   // a spell's own triggers ("when you cast this spell"): the spell alternatives only
  if (!onStack && src.zone !== 'battlefield') return false;
  if (x.whose === 'you' && !onStack && !g.bf.includes(src)) return false;
  if (x.notOwn && !src.stolen && !src.borrowed && g.ownerOf(src) === g) return false;   // t326 (Jabs): owned by another player (taken: o.stolen, Game#takeControl)
  let alts = x.f.alts.filter(al => !!al.spell === onStack);
  if (src === x.src) alts = alts.filter(al => !(x.another || []).some(n => n === al.noun || al.all.includes(n)) && !al.anotherItem);
  if (!alts.length) return false;
  return TE.objFits(g, { alts, adj: x.f.adj }, src, x.src, F);
}

module.exports = { read, parse, readWords, srcFits };
