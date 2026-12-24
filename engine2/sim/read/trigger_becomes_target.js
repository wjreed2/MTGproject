'use strict';
// P31b trigger:becomes_target. Every wording decision about WHEN a "becomes the target of" trigger fires ("whenever this
// creature becomes the target of a spell or ability an opponent controls", "whenever you cast a spell that targets this
// creature" (heroic), "when enchanted creature becomes the target of a spell or ability", "whenever a creature you control
// becomes the target of a spell or ability you control for the first time each turn") is read here, once, into fields on
// the trigger (rec.a.trigger.rdTgt); Game#_emit decides from those fields only (fits()). The event: Game#becameTargets
// emits becomes_target on EVERY seat for each permanent or player a spell, an ability or a copy aims at as it is put on the
// stack (115.1, 601.2c, 602.2b, 603.3d), with who controls it (evt.caster) and what it is (evt.spell / evt.ability).
//
//   rd = {
//     self      this permanent itself ("this creature", "~", "this Aura" is not a target holder: see enchanted)
//     enchanted the permanent the source is attached to ("enchanted creature")
//     player    'you' | 'any': a player becomes the target ("you become", "you or a permanent you control", "a player or permanent")
//     perm      a permanent of a kind: { types: [...] any of, subs: [...] any of, whose: 'you'|'opp'|'any', other: true
//               ("another"), orSelf: true ("~ or another Spirit"), counter: '+1/+1' ("with a +1/+1 counter on it") }
//     by        whose spell or ability: 'any' | 'you' | 'opp'
//     what      'spell_or_ability' | 'spell' | 'ability' | 'activated' | 'aura' (an Aura spell) | 'instant_sorcery'
//     cast      "you cast a spell that targets ~" (heroic): a cast spell only, not a copy (707.10)
//     onlyIt    "an ability that targets only it" (Agrus Kos)
//     first     "for the first time each turn": the first time this turn the object becomes the target of such a spell or ability
//     some      "one or more" / "and/or at least one": once for one spell or ability, however many it aims at (603.2c)
//     condRead  the data's trigger condition only restates the head
//     unread    the words not understood (a crime, a backup ability, a named land's ability, a creature spell): never fires
//   }
const SUBS = new Set(require('../subtypes.json'));
const lc = s => String(s || '').toLowerCase();
const TYPES = new Set(['creature', 'permanent', 'planeswalker', 'artifact', 'enchantment', 'land', 'battle']);

function names(def) {
  const out = new Set();
  for (const n of [def && def.name, def && def.frontName, def && def.backDef && def.backDef.name, def && def.copyName]) if (n) for (const p of String(n).split(' // ')) { out.add(lc(p)); out.add(lc(p.split(',')[0])); }
  return [...out].filter(Boolean).sort((a, b) => b.length - a.length);
}

/** The head: "[whenever|when] … becomes the target of …" up to its comma; other events of the same head dropped. */
function headOf(text, def) {
  const lines = String(text || '').split('\n');
  for (const l0 of lines) {
    let l = lc(l0).replace(/^(?:[^—|]*[—|]\s*)/, (m) => (/\bwhen(?:ever)?\b/.test(m) ? m : ''));
    for (const n of names(def)) l = l.split(n).join('~');
    let m = /\bwhen(?:ever)? (you cast an? (?:[a-z]+ )?spell that targets [^,.]+)/.exec(l);
    if (m) return m[1].trim();
    m = /\bwhen(?:ever)? (.*?\bbecomes? the target of [^,.]+)/.exec(l);
    if (m) return m[1].trim();
  }
  return null;
}

const WHAT = [
  [/^a spell or ability$/, 'spell_or_ability'], [/^a spell$/, 'spell'], [/^an ability$/, 'ability'],
  [/^an activated ability$/, 'activated'], [/^a backup ability$/, 'backup'],   // (c5c34c backup: Mirror-Shield Hoplite, the backup keyword's trigger, k7c.js backupRec idx 'backup')
  [/^an aura spell$/, 'aura'], [/^an instant or sorcery spell$/, 'instant_sorcery'],
];

function readSubject(s, rd) {
  // another event of the same head first ("this creature attacks, blocks, or", "this Aura enters or enchanted creature")
  s = s.replace(/^(this [a-z]+|~) (?:(?:enters|attacks|blocks),? )+or$/, '$1').replace(/^this aura enters or (enchanted creature)$/, '$1');
  let m;
  if (/^(?:this (?:creature|permanent|enchantment|land|artifact|planeswalker|token)|~)$/.test(s)) { rd.self = true; return true; }   // (T326: "this token", Jace's Illusion)
  if (/^enchanted (?:creature|permanent)$/.test(s)) { rd.enchanted = true; return true; }
  if (s === 'you') { rd.player = 'you'; return true; }
  if ((m = /^you (?:or|and\/or at least one) (another |a )?permanent you control$/.exec(s))) { rd.player = 'you'; rd.perm = { types: ['permanent'], whose: 'you' }; if (/another/.test(m[1])) rd.perm.other = true; if (/at least one/.test(s)) rd.some = true; return true; }
  if (s === 'a player or permanent') { rd.player = 'any'; rd.perm = { types: ['permanent'], whose: 'any' }; return true; }
  if ((m = /^(?:(~ or another)|(another)|(a|an)|(one or more)) ([a-z ]+?)( you control| an opponent controls)?( with a \+1\/\+1 counter on it)?$/.exec(s))) {
    const words = m[5].trim().split(/\s+/);
    const perm = { types: [], subs: [], whose: m[6] ? (/you/.test(m[6]) ? 'you' : 'opp') : 'any' };
    let or = false;
    for (const w0 of words) {
      const w = TYPES.has(w0) || SUBS.has(w0) ? w0 : w0.replace(/s$/, '');
      if (w === 'or') { or = true; continue; }
      if (TYPES.has(w)) perm.types.push(w); else if (SUBS.has(w)) perm.subs.push(w); else return false;
    }
    // "a Cleric creature": a subtype qualifies the type (both); "a creature or planeswalker": either type; "a wolf or werewolf": either subtype
    if (perm.subs.length && perm.types.length && or) return false;
    if (!perm.types.length && !perm.subs.length) return false;
    if (m[1]) perm.orSelf = true; if (m[2] || m[1]) perm.other = true; if (m[4]) rd.some = true;
    if (m[7]) perm.counter = '+1/+1';
    rd.perm = perm; return true;
  }
  return false;
}

function readHead(text, def) {
  const h = headOf(text, def);
  if (!h) return { unread: lc(text).slice(0, 120) || '(no text)' };
  const rd = { by: 'any' };
  let m;
  if ((m = /^you cast an? (?:([a-z]+) )?spell that targets (.+)$/.exec(h))) {
    if (m[1]) return { unread: h };
    rd.cast = true; rd.by = 'you'; rd.what = 'spell';
    if (!readSubject(m[2], rd) || rd.player) return { unread: h };
  } else {
    m = /^(.*?) becomes? the target of (.+)$/.exec(h);
    if (!m) return { unread: h };
    // "a creature you control or a creature spell you control" (Surrak, Elusive Hunter): the creature spell on the stack too
    // (Game emits becomes_target for a spell a spell or ability targets; whoFits rd.perm.orSpell)
    let orSpell = null; { const sm = /^(a creature you control) or a creature spell you control$/.exec(m[1]); if (sm) { m[1] = sm[1]; orSpell = 'creature'; } }
    if (!readSubject(m[1], rd)) return { unread: h };
    if (orSpell) { if (!rd.perm) return { unread: h }; rd.perm.orSpell = orSpell; }
    let o = m[2];
    if (/ for the first time each turn$/.test(o)) { rd.first = true; o = o.replace(/ for the first time each turn$/, ''); }
    if (/ that targets only it$/.test(o)) { rd.onlyIt = true; o = o.replace(/ that targets only it$/, ''); }
    // e3 (Skophos Maze-Warden): "… the target of an ability of a land you control named Labyrinth of Skophos": that land's ability only (byFits rd.srcLand)
    { const nm = /^an ability of a land you control named ([a-z0-9' ,-]+)$/.exec(o); if (nm) { rd.what = 'ability'; rd.by = 'you'; rd.srcLand = nm[1]; o = 'an ability'; } }
    const w = / (you control|an opponent controls)$/.exec(o);
    if (w) { rd.by = /you/.test(w[1]) ? 'you' : 'opp'; o = o.slice(0, w.index); }
    for (const [re, k] of WHAT) if (re.test(o)) rd.what = k;
    if (!rd.what) return { unread: h };
  }
  Object.defineProperty(rd, 'head', { value: h, enumerable: false, configurable: true });
  return rd;
}

function condRestated(tr, head) {
  const c = lc(tr && tr.condition && tr.condition.text).trim().replace(/[.,]$/, '').replace(/^(?:whenever|when) /, '');
  if (!c) return false;
  if (/^(?:if|as long as|unless|only|while)\b/.test(c)) return false;
  return lc(head).includes(c) || lc(head).includes(c.replace(/^this creature /, '').replace(/^becomes /, ''));
}

function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdTgt && tr.rdTgt.key === key) return tr.rdTgt;
  const rd = readHead(rec.a.text, def);
  if (!rd.unread && tr.condition && tr.condition.text) { if (condRestated(tr, rd.head)) rd.condRead = true; else rd.unread = 'condition: ' + lc(tr.condition.text); }
  Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
  Object.defineProperty(tr, 'rdTgt', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
/** cards.js castOptions: read every becomes_target trigger of the card (both faces). */
function parse(def) {
  for (const d of [def, def && def.backDef, def && def.frontDef].filter(Boolean)) for (const rec of d.triggers || []) if (rec.a && rec.a.trigger && rec.a.trigger.event === 'becomes_target' && !rec.keyword) read(rec, d);
}

// ---------------------------------------------------------------------------------------------------- deciding (fields only)
/** Does this spell or ability (evt.spell / evt.ability) fit rd.what / rd.by / rd.cast? */
function byFits(G, rd, evt) {
  const sp = evt.spell, ab = evt.ability;            // ab: 'activated' | 'triggered' when no spell
  if (rd.what === 'spell' && !sp) return false;
  if (rd.what === 'ability' && sp) return false;
  if (rd.what === 'activated' && (sp || ab !== 'activated')) return false;
  if (rd.what === 'backup' && (sp || !(c => c && ((c.rec && c.rec.idx === 'backup') || (c.triggerRec && c.triggerRec.idx === 'backup')))(evt.itemCtx))) return false;   // c5c34c (Mirror-Shield Hoplite)
  if (rd.what === 'aura' && !(sp && sp.def && sp.def.isAura)) return false;
  if (rd.what === 'instant_sorcery' && !(sp && sp.def && (sp.def.types.has('instant') || sp.def.types.has('sorcery')))) return false;
  if (rd.cast && (!sp || evt.copy)) return false;
  if (rd.by === 'you' && evt.caster !== G) return false;
  if (rd.by === 'opp' && evt.caster === G) return false;
  if (rd.onlyIt && !(evt.aimed && evt.aimed.length === 1)) return false;
  if (rd.srcLand) { const s = evt.itemCtx && evt.itemCtx.src; if (!s || !s.def || !s.def.isLand || lc(s.def.name) !== rd.srcLand) return false; }   // e3 (Skophos Maze-Warden)
  return true;
}
/** Is the object (a permanent, or a player's Game when evt.player) one the head names? G is the trigger's controller. */
function whoFits(G, rd, evt, src, F) {
  if (evt.player) return (rd.player === 'you' && evt.player === G) || rd.player === 'any';
  const o = evt.obj;
  if (!o) return false;
  // a spell on the stack: only a head that names one ("or a creature spell you control", Surrak)
  if (o.zone === 'stack') return !!(rd.perm && rd.perm.orSpell && (o.home || G) === G && o.def && o.def.types && o.def.types.has(rd.perm.orSpell));
  if (rd.self) return o === src;
  if (rd.enchanted) return !!src.attachedTo && src.attachedTo === o;
  const p = rd.perm;
  if (!p) return false;
  const mine = (o.home || G) === G;
  if (p.whose === 'you' && !mine) return false;
  if (p.whose === 'opp' && mine) return false;
  if (o === src) { if (p.orSelf) return true; if (p.other) return false; }
  const H = o.home || G, d = o.def;
  const typeOk = !p.types.length || p.types.some(t => t === 'permanent' || (d.types && d.types.has(t)) || (t === 'creature' && H.isCreature && H.isCreature(o)));
  const subOk = !p.subs || !p.subs.length || p.subs.some(s => F.hasSub(H, o, s));
  if (!typeOk || !subOk) return false;
  if (p.counter && !((o.counters && o.counters['+1/+1']) > 0)) return false;
  return true;
}
function fits(G, rd, evt, src, F) { return byFits(G, rd, evt) && whoFits(G, rd, evt, src, F); }
/** "for the first time each turn": has this object already been the target of such a spell or ability this turn (before this one)? */
function firstFits(G, rd, evt) {
  const log = evt.log || [];
  return !log.some(x => x !== evt.entry && byFits(G, rd, x));
}

/**
 * The card pass (lib/playtest/card-pass.js): an event at the table that sets this trigger off: something its head names,
 * aimed at by a spell or ability of the kind and controller it names. Returns { h, ev, payload } or null.
 */
function synth(g, src, rec, F) {
  const rd = read(rec, src.def);
  if (rd.unread) return null;
  const opp = (g.opps || []).map(p => p.game).find(x => x && !x.eliminated) || null;
  const caster = rd.by === 'you' ? g : rd.by === 'opp' ? opp : (opp || g);
  if (!caster) return null;
  const types = rd.what === 'instant_sorcery' ? ['instant'] : [];
  const spell = /spell|aura|instant/.test(rd.what) && rd.what !== 'spell_or_ability' || rd.cast ? { def: { name: 'a spell', isAura: rd.what === 'aura', types: new Set(types) } } : null;
  const entry = { spell, ability: spell ? null : 'activated', caster, copy: false, aimed: [] };
  let obj = null, player = null;
  if (rd.self) obj = src;
  else if (rd.enchanted) obj = src.attachedTo || null;
  else if (rd.perm) for (const h of [g, opp].filter(Boolean)) for (const o of h.bf) if (!obj && whoFits(g, rd, { obj: o }, src, F)) obj = o;
  if (!obj && rd.player) player = g;
  if (!obj && !player) return null;
  entry.aimed = [obj || player];
  const h = player || (obj.home || g);
  return { h, ev: 'becomes_target', payload: Object.assign({ obj, player, controller: 'you', entry, log: [entry] }, entry) };
}

/** T97: the missing "becomes the target" half of "whenever ~ attacks or becomes the target of a spell [an opponent controls]"
 *  (Tectonic Giant: the data holds only the attack trigger; Goldspan Dragon has both). A copy of the attack record. */
function missingTargetHalf(a, abilities) {
  if (!a || a.kind !== 'triggered' || !a.trigger || a.trigger.event !== 'attack' || !(a.trigger.subject && a.trigger.subject.or_self)) return null;
  const t = String(a.text || '').replace(/^[^—,]*— (?=whenever\b)/i, '').trim().toLowerCase();
  if (!/^whenever [^,]+? attacks or becomes the target of a spell(?: an opponent controls)?, /.test(t)) return null;
  if ((abilities || []).some(b => b && b !== a && b.kind === 'triggered' && b.trigger && b.trigger.event === 'becomes_target' && String(b.text || '').trim() === String(a.text || '').trim())) return null;
  const c = JSON.parse(JSON.stringify(a));
  c.trigger = { event: 'becomes_target', subject: { or_self: true }, controller_scope: 'any' };
  return c;
}
/** c5c34c (Bill Potts): "Whenever you cast an instant or sorcery spell that targets only Bill Potts or activate an ability that targets
 *  only Bill Potts, copy that spell or ability. You may choose new targets for the copy. This ability triggers only once each turn.": the
 *  data files one cast trigger. Its record becomes the spell half (its words, read/trigger_cast_spell.js "that targets only this creature");
 *  the ability half is a becomes_target record (an activated ability of yours that targets only it, as Agrus Kos's: the event's item is
 *  copied, read/copy_spell.js). The two share the once each turn (rec.onceWith, Game#_trigCtx). Returns the new record, or null. */
function abilityHalf(rec, def) {
  const a = rec && rec.a;
  if (!a || a.kind !== 'triggered' || !a.trigger || a.trigger.event !== 'cast_spell' || !def) return null;
  const nm = String(def.name || '').toLowerCase(), t = String(a.text || '').trim().toLowerCase().split(nm).join('~');
  if (!/^whenever you cast an instant or sorcery spell that targets only ~ or activate an ability that targets only ~, copy that spell or ability\. you may choose new targets for the copy\. this ability triggers only once each turn\.?$/.test(t)) return null;
  if (!(a.effects || []).length || a.effects[0].op !== 'copy_spell') return null;
  a.text = 'Whenever you cast an instant or sorcery spell that targets only this creature, copy that spell. You may choose new targets for the copy. This ability triggers only once each turn.';
  a.trigger = Object.assign({}, a.trigger, { subject: { types: ['spell'], text: 'instant or sorcery spell that targets only this creature' }, once_each_turn: true });
  a.effects = [Object.assign({}, a.effects[0], { text: 'copy that spell. You may choose new targets for the copy.' })]; delete a.effects[0].rd;
  const idx = rec.idx + ':ability';
  rec.onceWith = idx;
  return { a: { kind: 'triggered', trigger: { event: 'becomes_target', subject: { or_self: true }, controller_scope: 'you', once_each_turn: true }, effects: [{ op: 'copy_spell', text: 'copy that ability. You may choose new targets for the copy.' }], text: 'Whenever this creature becomes the target of an activated ability you control that targets only it, copy that ability. You may choose new targets for the copy. This ability triggers only once each turn.' }, idx, onceWith: rec.idx };
}
module.exports = { missingTargetHalf, abilityHalf, read, parse, fits, firstFits, readHead, synth };
