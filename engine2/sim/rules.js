'use strict';
const RM = require('./read/add_mana');
// engine2/sim — recognised "rule-changing" statics and replacement effects: token / counter /
// damage multipliers, extra land drops, playing lands from other zones, and a few more.
// Each is recognised from the IR's structure plus the IR's own formula / text residue.
// Anything not recognised here returns null and the kernel logs it as skipped.

const lc = s => String(s || '').toLowerCase();
const WORD_NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4 };

// A replacement scope the kernel can honour without knowing the source: "you" and nothing else.
const plainScope = s => !s || Object.keys(s).every(k => k === 'controller' || s[k] == null || s[k] === false || (k === 'text' && /^(a |any )?sources? you control$/i.test(s[k])));
const { parseCost, parseProduced } = require('./mana');

// ── Granted abilities the IR left as text ("Enchanted creature has 'Whenever this creature…'") ──
// A small, closed grammar: a trigger or cost the kernel has an event for, and effects made of the
// clauses below. Anything else returns null and stays a logged skip.
const NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 };
const numOf = w => (NUMW[w] != null ? NUMW[w] : /^\d+$/.test(w) ? +w : null);
const SELF = { who: 'you', object: { or_self: true } };
const PREDEF_TOKENS = {
  treasure: '{T}, Sacrifice this token: Add one mana of any color.',
  food: '{2}, {T}, Sacrifice this token: You gain 3 life.',
  clue: '{2}, Sacrifice this token: Draw a card.',
};
function compileEffect(c) {
  let m;
  c = c.trim().replace(/\.$/, '');
  if ((m = /^(?:you )?draw (a|an|one|two|three|\d+) cards?$/.exec(c))) return { op: 'draw', n: { kind: 'fixed', value: numOf(m[1]) }, target: { who: 'you' }, text: c };
  if ((m = /^(?:you )?create (a|an|one|two|three|\d+|that many) (tapped )?(treasure|food|clue) tokens?$/.exec(c))) {
    const n = m[1] === 'that many' ? { kind: 'variable', formula: 'that many' } : { kind: 'fixed', value: numOf(m[1]) };
    const name = m[3][0].toUpperCase() + m[3].slice(1);
    return { op: 'create_token', n, target: { who: 'you' }, zone_to: 'battlefield', token: { name, types: 'Artifact', pt: null, colors: [], abilities_text: PREDEF_TOKENS[m[3]], predefined: true, tapped: !!m[2] }, text: c };
  }
  if ((m = /^put (a|an|one|two|three|\d+|that many) \+1\/\+1 counters? on (?:it|this creature|this permanent)$/.exec(c)))
    return { op: 'put_counter', counter_kind: '+1/+1', n: m[1] === 'that many' ? { kind: 'variable', formula: 'that many' } : { kind: 'fixed', value: numOf(m[1]) }, target: SELF, text: c };
  if ((m = /^(?:it|this creature) gets \+(\d+)\/\+(\d+) until end of turn$/.exec(c))) return { op: 'pump', pump: { p: +m[1], t: +m[2] }, duration: 'eot', target: SELF, text: c };
  if ((m = /^(?:it|this creature) gets \+x\/\+x until end of turn, where x is (.+)$/.exec(c))) return { op: 'pump', n: { kind: 'variable', formula: m[1] }, duration: 'eot', target: SELF, text: c };
  if ((m = /^each opponent loses (\d+) life$/.exec(c))) return { op: 'lose_life', n: { kind: 'fixed', value: +m[1] }, target: { who: 'each_opponent' }, text: c };
  if ((m = /^each opponent loses (\d+) life and you gain (\d+) life$/.exec(c)) && m[1] === m[2]) return { op: 'drain', n: { kind: 'fixed', value: +m[1] }, target: { who: 'each_opponent' }, text: c };
  if ((m = /^(?:it|this creature) deals (\d+) damage to each opponent$/.exec(c))) return { op: 'damage', n: { kind: 'fixed', value: +m[1] }, target: { who: 'each_opponent' }, text: c };
  if ((m = /^you gain (\d+) life$/.exec(c))) return { op: 'gain_life', n: { kind: 'fixed', value: +m[1] }, target: { who: 'you' }, text: c };
  if (/^untap (?:it|this creature|this permanent)$/.test(c)) return { op: 'untap', target: SELF, text: c };
  if (/^proliferate$/.test(c)) return { op: 'proliferate', text: c };
  if ((m = /^(scry|surveil) (\d+)$/.exec(c))) return { op: m[1], n: { kind: 'fixed', value: +m[2] }, text: c };
  if ((m = /^destroy target (permanent|creature|artifact|enchantment|nonland permanent)$/.exec(c)))
    return { op: 'destroy', target: { who: 'any', object: { types: [m[1] === 'nonland permanent' ? 'permanent' : m[1]], nonland: m[1] === 'nonland permanent' || undefined }, n_targets: 1 }, text: c };
  return null;
}
function compileEffects(body) {
  const parts = body.trim().replace(/\.$/, '').split(/\.\s+|,? then |, and (?=untap|put|draw|create)| and (?=put|draw|create|untap)/);
  const out = [];
  for (const p of parts) { if (!p.trim()) continue; const x = compileEffect(p); if (!x) return null; out.push(x); }
  return out.length ? out : null;
}
/** The ability text inside the quotation marks, or the whole text when the IR already stripped them. */
function grantedText(t) {
  t = String(t || '');
  const q = /"([^"]+)"/.exec(t);
  return lc(q ? q[1] : t).trim();
}
/** Compile a granted ability: { trigger, effects, check?, holder? } | { cost, effects } | null. */
function compileGranted(raw) {
  let t = grantedText(raw).replace(/\bthis token\b/g, 'this creature');
  let once = false;
  t = t.replace(/\s*this ability triggers only once each turn\.?$/, () => { once = true; return ''; }).trim();
  let m = /^when(?:ever)? (?:this creature|this permanent|it) (attacks alone|attacks|dies|deals combat damage to a player(?: or planeswalker)?|deals damage to (?:a player|an opponent)|enters)\b,? (.+)$/.exec(t);
  if (m) {
    const effects = compileEffects(m[2]);
    if (!effects) return null;
    const event = /^attacks/.test(m[1]) ? 'attack' : m[1] === 'dies' ? 'dies' : /^deals combat/.test(m[1]) ? 'deal_combat_damage' : /^deals/.test(m[1]) ? 'deals_damage' : 'etb';   // "deals damage": combat or not (damage-events.js)
    const check = m[1] === 'attacks alone' ? (g) => !!(g.combat && g.combat.attackers && g.combat.attackers.length === 1) : null;
    return { trigger: { event, subject: { or_self: true }, controller_scope: 'you', once_each_turn: once }, effects, check };
  }
  // "Whenever you cast a noncreature / an instant or sorcery spell" (the Wizard tokens, granted magecraft-style triggers).
  m = /^whenever you cast an? (noncreature|instant or sorcery|creature|artifact|enchantment) spell,? (.+)$/.exec(t);
  if (m) {
    const effects = compileEffects(m[2]);
    if (!effects) return null;
    const types = m[1] === 'instant or sorcery' ? ['instant', 'sorcery'] : [m[1]];
    const fits = d => types.some(x => x.startsWith('non') ? !d.types.has(x.slice(3)) : d.types.has(x));
    return { holder: true, trigger: { event: 'cast_spell', subject: { types }, controller_scope: 'you', once_each_turn: once }, effects, check: (g, ctx) => !!(ctx.evt && ctx.evt.obj && fits(ctx.evt.obj.def)) };
  }
  // Events about the player, not the creature: every creature that has the ability triggers.
  m = /^whenever you (gain life|cast a spell that shares a creature type with this creature),? (.+)$/.exec(t);
  if (m) {
    const effects = compileEffects(m[2]);
    if (!effects) return null;
    if (m[1] === 'gain life') return { holder: true, trigger: { event: 'lifegain', controller_scope: 'you', once_each_turn: once }, effects };
    const check = (g, ctx) => { const sp = ctx.evt && ctx.evt.obj, me = ctx.src; return !!(sp && me && sp !== me && (sp.def.subLc || []).some(x => (me.def.subLc || []).includes(x))); };
    return { holder: true, trigger: { event: 'cast_spell', controller_scope: 'you', once_each_turn: once }, effects, check };
  }
  m = /^((?:\{[^}]+\}(?:, )?)+): (.+)$/.exec(t);
  if (m) {
    const syms = m[1].match(/\{[^}]+\}/g) || [];
    if (syms.some(x => x === '{q}')) return null;
    const effects = compileEffects(m[2]);
    if (!effects) return null;
    return { cost: { tap: syms.includes('{t}'), mana: syms.filter(x => x !== '{t}').join('').toUpperCase() || null }, effects };
  }
  return null;
}

// ── vocab v7: structured restriction kinds ─────────────────────────────────────
// A restriction the kernel reads as a (pseudo-)keyword on what it restricts: "can't be blocked" is the
// 'unblockable' keyword Table#canBlock already honours, "can't block" / "can't attack" are pseudo-keywords
// read there and in the attack declaration, "can't be destroyed" is indestructible, "can't be the target"
// hexproof (shroud when no "opponents" qualifier). Partial forms ("can't be blocked by Walls", "can't attack
// you") return null and stay logged skips.
const CHOICES_ASSUMED = new Set(['color', 'creature_type', 'basic_land_type', 'card_type']);
function restrictionKeywords(e, a) {
  const k = e && e.op === 'restriction' && e.restriction_kind;
  if (!k) return null;
  const t = lc(e.text || (a && a.text));
  const tail = '(?:\\s*(?:this turn|until end of turn|until your next turn|until [^.,]+|each combat|as long as [^.]+|for as long as [^.]+|if [^.]+|unless [^.]+))?(?:[.,;"]|\\s+and\\b|$)';
  switch (k) {
    case 'cant_be_blocked': return !t || new RegExp("can'?t be blocked" + tail).test(t) ? ['unblockable'] : null;
    case 'cant_block': return !t || new RegExp("can'?t block" + tail).test(t) ? ['cant_block'] : null;
    case 'cant_attack': return !t || new RegExp("can'?t attack" + tail).test(t) ? ['cant_attack'] : null;
    case 'cant_attack_or_block': return !t || new RegExp("can'?t attack or block" + tail).test(t) ? ['cant_attack', 'cant_block'] : null;
    case 'cant_be_destroyed': return ['indestructible'];
    case 'cant_be_targeted': return [!t || /opponent/.test(t) ? 'hexproof' : 'shroud'];
    default: return null;
  }
}
/** A static restriction with a kind: how the kernel reads it, or null (a logged skip). */
function classifyRestriction(rec, e) {
  const a = rec.a, k = e.restriction_kind;
  const at = lc(a.text), et = lc(e.text), t = (et + ' ' + at).trim();
  if (restrictionKeywords(e, a)) return { kind: 'kw_restriction' };                 // Game#continuous
  if (lockKinds(a.text).length) return { kind: 'read_elsewhere' };
  // The Vows: "Enchanted creature … can't attack you or planeswalkers you control" — Game#mayAttackAt.
  if ((k === 'cant_attack' || k === 'cant_attack_or_block') && /enchanted creature [^.]*can'?t attack you(?: or planeswalkers you control)?\./.test(lc(a.text) + '.') && !/can'?t block/.test(t)) return { kind: 'read_elsewhere' };                   // a rule for the table (table.js LOCKS): Silent Arbiter, Void Winnower…
  switch (k) {
    // Game#_untapLocks reads the card's text: itself, what its Aura enchants, or a table-wide lock.
    case 'cant_untap':
      return /(?:this [a-z]+|~|it) doesn'?t untap during your untap step|enchanted (?:creature|permanent|artifact|land) doesn'?t untap during its controller'?s untap step|(?:creatures|artifacts|lands|permanents)(?: and (?:creatures|artifacts|lands))? don'?t untap during their controllers'? untap steps?/.test(t) ? { kind: 'read_elsewhere' } : null;
    case 'cant_be_countered': return /can'?t be countered/.test(t) ? { kind: 'read_elsewhere' } : null;   // Table#uncounterable
    case 'no_max_hand_size': return { kind: 'read_elsewhere' };                         // Game#_entered
    case 'mana_persists': return manaPersists(rec, e) ? { kind: 'mana_persists', colors: manaPersists(rec, e).colors } : null;
    case 'loses_abilities':
      if (/^creatures your opponents control lose ([a-z ]+) and can'?t have or gain \1\.?$/.test(at.trim()) && /^trample$/.test((/lose ([a-z ]+) and/.exec(at) || [])[1] || '')) return { kind: 'read_elsewhere' };   // Game#_chars (Archetype of Aggression)
      return /^enchanted creature\b/.test(at.trim()) && /loses all (other )?abilities/.test(t) ? { kind: 'read_elsewhere' } : null;   // Game#cast: the Aura neuters its host
    case 'enters_tapped':
      if (/^(this \w+|it) enters? (the battlefield )?tapped/.test(at.trim())) return { kind: 'read_elsewhere' };    // Game#_entersTapped
      return lockKinds(at).includes('enter_tapped') ? { kind: 'read_elsewhere' } : null;
    default: return null;
  }
}
/** "You don't lose unspent green mana as steps and phases end": { colors } (null colours = every colour) | null. */
function manaPersists(rec, e) {
  const t = lc(e.text) + ' ' + lc(rec.a.text);
  if (!(e.restriction_kind === 'mana_persists' || /don'?t lose (this|unspent [a-z ]*)?\s*mana as steps and phases end/.test(t))) return null;
  if (/converts?|becomes? colorless/.test(t)) return null;                            // Kruphix: the mana turns colourless
  const COL = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
  const m = /don'?t lose unspent ([a-z]+) mana/.exec(t);
  return { colors: m && COL[m[1]] ? [COL[m[1]]] : null };
}
let _lockKinds = null;
// "Prevent all [combat] damage that would be dealt to <permanents> you control." as a static ability (615.1a): read in
// Game#staticShield / table.js preventsCombat. Only plain filters (the fields filter.js matches exactly) and no
// condition; anything else ("other", "attacking", "noncombat", a source) stays a logged skip or another reader's.
const SHIELD_KEYS = new Set(['types', 'token', 'controller', 'all', 'sub', 'colors']);
function shieldOf(rec, e) {
  const t = lc(String(rec.a.text || '').trim());
  const m = /^prevent all (combat )?damage that would be dealt to ([a-z ]+?) you control\.?$/.exec(t);
  const o = e.target && e.target.object;
  if (!m || e.condition || !o || o.controller !== 'you' || Object.keys(o).some(k => !SHIELD_KEYS.has(k))) return null;
  if (/\b(other|attacking|blocking|noncombat|another)\b/.test(m[2])) return null;
  return { combat: !!m[1], filter: o };
}
function staticShields(def) {
  if (def._shields) return def._shields;
  const out = [];
  for (const rec of def.statics || []) for (const e of rec.a.effects || []) if (e.op === 'prevent_damage') { const sh = shieldOf(rec, e); if (sh) out.push(sh); }
  return (def._shields = out);
}
function lockKinds(text) { if (!_lockKinds) _lockKinds = require('./table').lockKinds; return _lockKinds(text); }

/** Kernel trigger events a granted trigger can use (vocab event → the event the kernel emits). */
const GRANT_OBJECT_EVENTS = { etb: 'etb', dies: 'dies', ltb: 'ltb', attack: 'attack', block: 'block', becomes_blocked: 'becomes_blocked', deal_combat_damage: 'deal_combat_damage', deals_damage: 'deals_damage', dealt_damage: 'dealt_damage', becomes_tapped: 'becomes_tapped' };
const GRANT_PLAYER_EVENTS = new Set(['upkeep', 'end_step', 'lifegain', 'turn_begins', 'begin_combat', 'draw_step']);
/**
 * A granted ability in the v7 shape: grant_ability { granted: { kind, event, cost_* }, sub: [effects] }.
 * Returns the same kinds the text path does (grant_trigger, grant_activated, grant_mana) plus grant_static
 * (read in Game#continuous), or null when the shape is one the kernel cannot run.
 */
function structuredGrant(rec, e, f, text) {
  const gr = e.granted, sub = e.sub || [];
  if (!gr || !gr.kind) return null;
  const a = rec.a;
  const before = lc(String(a.text || '').split('"')[0]);
  const attached = /\b(enchanted|equipped) (creature|permanent|land|artifact)\b/.test(before) || /\b(enchanted|equipped) (creature|land|permanent|artifact)\b/.test(lc(f.text));
  const filter = attached ? null : (Object.keys(f).length ? f : null);
  if (!attached && !filter) return null;
  const qt = grantedText(e.text || a.text);
  const cond = e.condition || null;                                   // "As long as you control six or more lands, lands you control have …": Game#rules checks it
  if (gr.kind === 'static') {
    if (!sub.length || (e.condition && sub.some(x => x.condition))) return null;
    return sub.every(x => x.op === 'pump' && x.pump || x.op === 'grant_keyword' && x.keyword || restrictionKeywords(x, a)) ? { kind: 'grant_static' } : null;
  }
  if (!sub.length) return null;
  if (gr.kind === 'triggered') {
    const ev = GRANT_OBJECT_EVENTS[gr.event];
    if (ev) return { kind: 'grant_trigger', filter, attached, event: ev, condition: cond, rec: { granted: true, idx: 'gs:' + qt.slice(0, 60), a: { trigger: { event: ev, subject: { or_self: true }, controller_scope: 'you' }, effects: sub, text: e.text || a.text } } };
    if (GRANT_PLAYER_EVENTS.has(gr.event)) return { kind: 'grant_trigger', filter, attached, event: gr.event, holder: true, condition: cond, rec: { granted: true, idx: 'gs:' + qt.slice(0, 60), a: { trigger: { event: gr.event, controller_scope: 'you' }, effects: sub, text: e.text || a.text } } };
    return null;
  }
  if (gr.kind === 'activated' || gr.kind === 'mana') {
    const other = lc(gr.cost_other).trim();
    const sac = /^sacrifice (this|it)\b/.test(other);
    if (other && !sac) return null;
    if (/\{q\}/i.test(gr.cost_mana || '')) return null;
    const mana = String(gr.cost_mana || '').replace(/\{T\}/gi, '').toUpperCase() || null;
    if (gr.kind === 'mana' || sub.every(x => x.op === 'add_mana')) {
      const am = sub.find(x => x.op === 'add_mana');
      if (!am || mana) return null;
      if (sub.some(x => x.op === 'restriction') || /spend this mana only|can'?t be spent/.test(qt)) return null;   // restricted mana: not granted as free mana
      const w = lc(am.mana);
      const n = am.n && am.n.kind === 'fixed' ? am.n.value : 1;
      const units = parseProduced(/any|chosen/.test(w) ? 'any' : String(am.mana || '').toUpperCase(), n, null);
      return units ? { kind: 'grant_mana', filter, attached, tap: gr.cost_tap !== false, sac, any: /any|chosen/.test(w), anyColour: RM.colours(am.mana, am.text || qt) === 'any', units, n, condition: cond } : null;
    }
    if (sac) return null;
    return { kind: 'grant_activated', filter, attached, cost: { tap: !!gr.cost_tap, mana }, effects: sub, text: e.text || a.text, condition: cond };
  }
  return null;
}

/** Classify a replacement ability → { kind, … } | null. */
function classifyReplacement(rec) {
  const a = rec.a, effs = a.effects || [], e = effs[0] || {};
  const ev = lc(a.replaces && a.replaces.event);
  const scope = a.replaces && a.replaces.scope;
  const text = lc(a.text) + ' ' + lc(e.text);
  if (/if you would copy a spell one or more times, instead copy it that many times plus an additional time/.test(text)) return { kind: 'read_elsewhere' };
  if (/if you would gain life, you gain twice that much life instead/.test(text)) return { kind: 'read_elsewhere' };
  // The keyword itself extracted as a replacement ("Infect" on Blight Mamba): Game#damageCreature / damageOpp read the
  // keyword (Game#audit keeps the card blocking if its keyword list lacks it).
  if (/^(infect|wither)\.?$/.test(lc(a.text).trim())) return { kind: 'read_elsewhere', keyword: lc(a.text).trim().replace(/\.$/, '') };   // Game#gainLife (Rhox Faithmender)   // effects copy_spell (Twinning Staff)
  const formula = lc(e.n && e.n.formula);
  if (scope && scope.controller === 'opp') return { kind: 'moot' };           // changes only what opponents do
  // "As Morophon enters, choose a creature type": the deck's own tribe is assumed chosen (run.loadDeck chosenType).
  if ((/as (this|~|it)[a-z ]* enters, choose a (creature type|colou?r)/.test(text) || /^as [a-z0-9 ,'-]+ enters(?: the battlefield)?, choose a (creature type|colou?r)\.?$/.test(lc(a.text).split('\n')[0].trim())) && effs.every(x => x.op === 'restriction' || (x.op === 'choose' && CHOICES_ASSUMED.has(x.choice)) || (x.op === 'reveal' && /choose a colou?r/i.test(x.text || '')) || /chosen colou?r/i.test((x.keyword_param || '') + ' ' + (x.text || '')))) return { kind: 'moot' };
  // v7: "As this enters, choose a colour / creature type / basic land type" as op choose: the kernel assumes the deck's own.
  if (effs.length && effs.every(x => x.op === 'choose' && CHOICES_ASSUMED.has(x.choice))) return { kind: 'moot' };
  // v7: "This creature enters tapped" as a restriction: Game#_entersTapped reads the text.
  if (effs.length && effs.every(x => x.op === 'restriction' && x.restriction_kind === 'enters_tapped') && /enters? (the battlefield )?tapped/.test(lc(a.text)) && !/\b(opponents?|players?) control enter/.test(lc(a.text))) return { kind: 'read_elsewhere' };
  if (ev === 'etb' && scope && (scope.types || []).map(lc).join() === 'land' && /lands you control enter untapped/.test(text)) return { kind: 'lands_untapped' };
  if (/^if you would proliferate, proliferate twice instead/.test(lc(a.text))) return { kind: 'proliferate_mult', k: 2 };
  // "You may have this enter as a copy of a creature you control."
  // "As this artifact enters, you may have it become a copy of any creature on the battlefield until end of turn, except it has haste" (Cursed Mirror).
  if (ev === 'etb' && (e.op === 'clone' || e.op === 'copy_permanent') && (/enter as a copy of/.test(text) || /as (?:this|~|it)[a-z ]* enters, you may have it become a copy of/.test(text))) {
    const filter = (e.target && e.target.object) || { types: ['creature'] };
    // Whose permanents it may copy: yours (the default), an opponent's, or any on the battlefield.
    const whose = filter.controller === 'opp' || /a copy of (a|an) [a-z ]+ an opponent controls/.test(text) ? 'opp' : /a copy of any [a-z ]+ on the battlefield|a copy of (a|an) [a-z ]+ on the battlefield/.test(text) ? 'any' : 'you';
    // "…except it's a Vehicle artifact with crew 3 and it loses all other card types" (Imposter Mech).
    const veh = /except it'?s a vehicle artifact with crew (\d+) and it loses all other card types/.exec(text);
    // "…except it's a Shapeshifter Rogue in addition to its other types" (Visage Bandit): those creature types added.
    const add = /except it'?s an? ((?:[A-Z][a-z]+ ?)+) in addition to its other types\.?$/.exec(String(a.text || '').trim());
    return { kind: 'clone', filter, whose, vehicleCrew: veh ? +veh[1] : null, notLegendary: /isn'?t legendary|not legendary/.test(text), untilEot: /become a copy of[^.]*until end of turn/.test(text), haste: /except it has haste/.test(text),
      addSubs: add ? add[1].trim().split(/\s+/) : null };
  }
  // Fog Bank: "Prevent all combat damage that would be dealt to and dealt by this creature" — read in combat (table.js preventsCombat).
  if (/^prevent all combat damage that would be dealt (to and dealt by|by) (this creature|~)\.?$/.test(lc(a.text).trim())) return { kind: 'combat_prevent' };
  if (/^if you would gain life, you gain that much life plus (\d+|one|two) instead/.test(lc(a.text))) return { kind: 'read_elsewhere' };   // Game#gainLife
  if (/^if a source would deal damage to another [a-z]+ you control, prevent all but 1 of that damage\.?$/.test(lc(a.text).trim())) return { kind: 'read_elsewhere' };   // Game#allButOne (Temple Altisaur), Table#duel
  if (/^if you tap a permanent for mana, it produces (twice|three times) as much of that mana instead\.?$/.test(lc(a.text).trim())) return { kind: 'read_elsewhere' };   // cards.js manaMult (Nyxbloom Ancient, Mana Reflection)
  if (/^as this [a-z]+ enters(?: the battlefield)?, choose [a-z]+ or [a-z]+\.?$/.test(lc(a.text).trim())) return { kind: 'read_elsewhere' };   // Game#move (the Sieges' "choose Mardu or Jeskai"), Game#active
  if (/^if this [a-z]+ would enter(?: the battlefield)?, you may discard a land card instead/.test(lc(a.text))) return { kind: 'read_elsewhere' };   // Game#move (Mox Diamond)
  if (/^if it'?s neither day nor night, it becomes day as /.test(lc(a.text))) return { kind: 'read_elsewhere' };   // Game#move (Vadrik, The Celestus)
  if (/\beach other (non-?[a-z]+ )?([a-z]+ )?creature you control( of the chosen type)? enters with an additional \+1\/\+1 counter on it/.test(text)) return { kind: 'read_elsewhere' };   // Game#move
  if (/^as long as an opponent lost life this turn, each other [a-z]+ you control enters with an additional \+1\/\+1 counter on it\.?$/.test(lc(a.text).trim())) return { kind: 'read_elsewhere' };   // Game#move (Vampire Socialite)
  if (/\bother creatures you control enter with an additional \+1\/\+1 counter on them for each opponent who lost life this turn\b/.test(text)) return { kind: 'read_elsewhere' };   // Game#move (Gev)
  // Read where damage is dealt to a player (game.js preventedTo / damageOpp).
  if (/^(if a source you control would deal damage to an opponent, prevent that damage and each opponent mills|if a source would deal damage to you or a permanent you control, prevent half that damage)/.test(lc(a.text))) return { kind: 'damage_prevent' };
  // Damage prevention only ever protects you or your creatures from opponents who do nothing.
  if (/^prevent all (combat )?damage that would be dealt to /.test(lc(a.text)) && !/dealt by/.test(lc(a.text))) return { kind: 'moot' };
  // "If one or more artifact tokens would be created under your control, that many 5/5 red Dragon creature tokens with
  // flying are created instead" (Draconic Visitor): tokens of that type become those.
  { const tr = /^if one or more ([a-z]+) tokens would be created under your control, that many .+ are created instead\.?$/.exec(lc(a.text).trim());
    if (tr && effs.length === 1 && e.op === 'create_token' && e.token) return { kind: 'token_replace', type: tr[1], token: e.token }; }
  // "If you would create a Fish token, create a 3/3 blue Shark creature token instead" (Fisher's Talent, by Class level).
  { const tr = /^if you would create an? ([a-z]+) token, create an? .+ token instead\.?$/.exec(lc(a.text).trim());
    if (tr && effs.length === 1 && e.op === 'create_token' && e.token) return { kind: 'token_replace', type: tr[1], token: e.token }; }
  // "If you would create a Treasure, instead create those tokens plus an additional Treasure." — only for that kind of token.
  if (/token/.test(ev) && effs.length > 0 && effs.every(x => x.op === 'create_token' && x.token && (!x.n || x.n.kind === 'fixed'))) {
    const head = text.split('instead')[0];
    const would = /if you would create ([^,]+),/.exec(head);
    const named = would ? effs.map(x => lc(x.token.name)).filter(n => new RegExp('\\b' + n + '\\b').test(would[1])) : [];
    const subScope = ((scope && scope.sub) || []).map(lc);
    const only = named.length ? named : subScope;
    if (only.length && (effs.length > 1 || /plus an? additional|instead create/.test(text))) {
      return { kind: 'token_set', only, tokens: effs.map(x => x.token), plus: /plus an? additional/.test(text) };
    }
  }
  // "…to an opponent or a permanent an opponent controls" (Artist's Talent, Hawkeye, Thor): their permanents too;
  // "noncombat damage": not combat damage; "another source": not this one; "plus X, where X is <its> power".
  // Ojer Axonil: "If a red source you control would deal an amount of noncombat damage less than Ojer Axonil's power to an
  // opponent, that source deals damage equal to Ojer Axonil's power instead."
  if (/^if a (white|blue|black|red|green) source you control would deal an amount of noncombat damage less than [a-z' ,-]+'s power to an opponent, that source deals damage equal to [a-z' ,-]+'s power instead\.?$/.test(lc(a.text).trim()))
    return { kind: 'damage_mod', mult: 1, add: 0, floorPower: true, noncombat: true, colors: [{ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[/^if a ([a-z]+)/.exec(lc(a.text).trim())[1]]] };
  const OPP_PERM = /^(?:noncombat )?damage to an opponent or a permanent an opponent controls$|^a source you control dealing damage to an opponent or a permanent an opponent controls$/i;
  if (/damage/.test(ev) && e.op === 'damage' && scope && Object.keys(scope).every(k => k === 'controller' || k === 'colors' || k === 'other' || scope[k] == null || (k === 'text' && (/sources? you control/i.test(scope[k]) || OPP_PERM.test(String(scope[k]).trim()))))) {
    const colors = scope.colors && scope.colors.length ? scope.colors : null;
    const extra = { noncombat: /\bnoncombat damage\b/.test(text), perms: /permanent an opponent controls/.test(text), other: !!scope.other || /\banother source\b/.test(text), maxSpeed: /^max speed\b/.test(lc(a.text).trim()) || /max speed/.test(lc(e.condition && e.condition.text)) };
    let m;
    if (/triple/.test(formula)) return Object.assign({ kind: 'damage_mod', mult: 3, add: 0, colors }, extra);
    if (/double|twice/.test(formula)) return Object.assign({ kind: 'damage_mod', mult: 2, add: 0, colors }, extra);
    if ((m = /that (?:much|damage)(?: damage)? plus (\d+)/.exec(formula))) return Object.assign({ kind: 'damage_mod', mult: 1, add: +m[1], colors }, extra);
    if (/that (?:much|damage)(?: damage)? plus x, where x is [a-z' ,-]+'s power/.test(formula)) return Object.assign({ kind: 'damage_mod', mult: 1, add: 0, addPower: true, colors }, extra);
  }
  // "…on a creature, Spacecraft, or Planet you control": creatures are what the kernel puts counters on.
  if (/counter/.test(ev) && e.op === 'put_counter' && scope && scope.controller === 'you' && (scope.types || []).map(lc).includes('creature') && /twice that many/.test(formula)) return { kind: 'counter_mult', k: 2 };
  // "If one or more creature tokens would be created under your control, three times that many …" (Ojer Taq): only creature
  // tokens when the scope names creatures (Game#tokenMultFor).
  if (/token/.test(ev) && e.op === 'create_token' && scope && scope.controller === 'you' && /^three times that many$/.test(formula.trim())) return { kind: 'token_mult', k: 3, creatures: (scope.types || []).map(lc).includes('creature') };
  // Hardened Scales, Ozolith: "that many plus one" on your creatures (and artifacts).
  if (/counter/.test(ev) && e.op === 'put_counter' && scope && scope.controller === 'you' && /^that many plus (one|1)$/.test(formula.trim())) return { kind: 'counter_add', k: 1 };
  if (!plainScope(scope)) return null;
  if (/token/.test(ev) && e.op === 'create_token') {
    if (/twice that many|double/.test(formula)) return { kind: 'token_mult', k: 2 };
    if (e.token && /^that many$/.test(formula.trim())) return { kind: 'token_extra', token: e.token, per: true };
    if (e.token && e.n && e.n.kind === 'fixed' && /plus an? additional|plus a /.test(text)) return { kind: 'token_extra', token: e.token, n: e.n.value || 1 };
    return null;
  }
  if (/counter/.test(ev) && e.op === 'put_counter') {
    if (/twice that many|double/.test(formula)) return { kind: 'counter_mult', k: 2 };
    if (/that many plus (one|1)|one more|an additional/.test(formula)) return { kind: 'counter_add', k: 1 };
    return null;
  }
  // "If you would draw a card except the first one you draw in each of your draw steps, draw two cards instead."
  if (ev === 'draw' && e.op === 'draw' && effs.length === 1 && e.n && e.n.kind === 'fixed' && /instead/.test(text) && /except the first (one|card) you draw (in|during) each of your draw steps/.test(text + ' ' + lc(e.condition && e.condition.text))) {
    return { kind: 'draw_instead', n: e.n.value, firstEachTurn: /the first time you would draw a card each turn/.test(text + ' ' + lc(e.condition && e.condition.text)) };
  }
  // Underrealm Lich: "If you would draw a card, instead look at the top three cards of your library, then put one into your hand and the rest into your graveyard."
  { const dg = /^if you would draw a card, instead look at the top (two|three|four|five|\d+) cards of your library, then put one into your hand and the rest into your graveyard\.?$/.exec(lc(a.text).trim()); if (ev === 'draw' && dg) return { kind: 'draw_dig', n: WORD_NUM[dg[1]] || +dg[1] }; }
  if (ev === 'draw' && e.op === 'win_game' && /library has no cards/.test(text + ' ' + lc(e.condition && e.condition.text))) return { kind: 'labman' };
  return null;
}

/** Classify one effect of a static ability → { kind, … } | null. */
function classifyStatic(rec, e) {
  const a = rec.a;
  const text = lc(e.text) + ' ' + lc(a.text);
  const f = (e.target && e.target.object) || a.applies_to || {};
  const types = (f.types || []).map(lc);
  // Read where they apply: granted prowl (Game#prowlCost), doubled room abilities (effects venture),
  // Ranar's free foretell (castable 'foretell_exile').
  if (/\bspells you cast have prowl \{|room abilities of dungeons you own trigger an additional time|the first card you foretell each turn costs \{0\}/.test(text)) return { kind: 'read_elsewhere' };
  // "You may play an additional land on each of your turns" — filed under restriction, grant_ability or (v7) play_from_zone.
  if (e.op === 'restriction' || e.op === 'grant_ability' || e.op === 'play_from_zone') { const m = /play (an?|one|two|three|four) additional lands? on each of your turns/.exec(text); if (m) return { kind: 'extra_land', n: WORD_NUM[m[1]] || 1 }; }
  // "This creature can't be blocked by creatures with power N or less": Table#canBlock reads the printed line.
  if (e.op === 'restriction' && /^this creature can'?t be blocked by creatures with power \d+ or less\.?$/.test(lc(a.text).trim())) return { kind: 'read_elsewhere' };
  // ── vocab v7 ops in a static ability ──
  if (e.op === 'restriction' && e.restriction_kind && e.restriction_kind !== 'other') {
    const k = classifyRestriction(rec, e);
    if (k) return k;
  }
  if (e.op === 'restriction' && !e.restriction_kind && manaPersists(rec, e)) return { kind: 'mana_persists', colors: manaPersists(rec, e).colors };   // old form, read from the text
  if (e.op === 'choose') return CHOICES_ASSUMED.has(e.choice) ? { kind: 'moot' } : null;   // the deck's own colour / tribe is assumed (run.loadDeck)
  if (e.op === 'prevent_damage') {
    const at = lc(a.text);
    if (shieldOf(rec, e)) return { kind: 'read_elsewhere' };                       // Game#staticShield
    // Read where damage is dealt: game.js preventedTo (to you), table.js preventsCombat (this creature / attacking creatures).
    if (/prevent all damage that would be dealt to you\.|prevent all noncombat damage that would be dealt to you\b|prevent half that damage/.test(at)) return { kind: 'read_elsewhere' };
    if (/prevent all combat damage that would be dealt (to and dealt by|by|to) this creature|prevent all (?:combat )?damage that would be dealt to attacking (?:artifact )?creatures you control/.test(at)) return { kind: 'read_elsewhere' };
    return null;
  }
  if (e.op === 'goad') return /enchanted creature [^.]*\bis goaded\b/.test(lc(a.text)) ? { kind: 'read_elsewhere' } : null;   // Game#cast: the Aura goads its host
  if (e.op === 'change_type') {
    const b = e.becomes || {}, at = lc(a.text), subs = (b.sub || []).map(lc);
    const BASIC = { plains: 'W', island: 'U', swamp: 'B', mountain: 'R', forest: 'G' };
    if (/nontoken creatures you control are forest lands in addition/.test(text)) return { kind: 'creature_forests' };
    const lm = /each land is an? (plains|island|swamp|mountain|forest) in addition/.exec(text);
    if (lm) return { kind: 'land_type', unit: BASIC[lm[1]] };
    if (b.in_addition && subs.length && subs.every(x => BASIC[x]) && (types.includes('land') || /\blands\b/.test(at)) && (f.all || /^(all |each )?lands\b/.test(at.trim())) && f.controller !== 'opp') return { kind: 'land_type', units: subs.map(x => BASIC[x]) };
    // Hero of Bretagard ("as long as this creature has five or more counters on it, it has flying and is an Angel"), Grist
    // (a 1/1 Insect creature off the battlefield): filter.js extraSubs / offBfCreature.
    if (b.in_addition && subs.length && e.condition && /^as long as this creature\b/.test(lc(e.condition.text)) && /^as long as this creature\b[^,]*, it (?:has [a-z ]+ and )?is an? [a-z]+ in addition to its other types/.test(at.trim())) return { kind: 'read_elsewhere' };
    if (/^as long as [^,.]+ isn'?t on the battlefield, it'?s an? \d+\/\d+ [a-z]+ creature in addition to its other types/.test(at.trim())) return { kind: 'read_elsewhere' };
    if (/^during your turn, as long as [^,]+ has one or more loyalty counters on (?:him|her|it), (?:he|she|it)'?s an? \d+\/\d+ [a-z]+ creature\b/.test(at.trim())) return { kind: 'read_elsewhere' };   // Game#isCreature / #_chars, filter.js yourTurnCreature (Kaito)
    // Dune Chanter: "Lands you control and land cards you own that aren't on the battlefield are Deserts in addition to their other types."
    { const ls = /^lands you control(?: and land cards you own that aren'?t on the battlefield)? are ([a-z]+?)s? in addition to their other types/.exec(at.trim()); if (ls && !BASIC[ls[1]]) return { kind: 'land_subtype', sub: ls[1] }; }
    // "… is the chosen type in addition to its other types" (Metallic Mimic) is not modelled: falls through to the audit skip.
    if (/\b(this (creature|card|token) )?is every creature type\b/.test(at)) return { kind: 'read_elsewhere' };   // cards.js finishDef: changeling
    if (/^enchanted creature\b/.test(at.trim()) && (b.loses_abilities || /loses all (other )?abilities/.test(at))) return { kind: 'read_elsewhere' };   // Game#cast: the Aura neuters its host
    return null;
  }
  // "If an artifact or creature entering causes a triggered ability of a permanent you control to trigger, it triggers an additional time."
  if (/creatures you control can boast twice during each of your turns rather than once/.test(text)) return { kind: 'read_elsewhere' };   // Game#activatable (Birgi)
  if (e.op === 'grant_ability' || e.op === 'branch' || e.op === 'extra_trigger') {
    const ct = lc(e.condition && e.condition.text) + ' ' + text + ' ' + (e.sub || []).map(x => lc(x.text)).join(' ');
    if (/if a creature attacking causes a triggered ability of a permanent you control to trigger/.test(ct)) return { kind: 'attack_trigger_extra' };   // Isshin
    // Veyran: "If you casting or copying an instant or sorcery spell causes a triggered ability of a permanent you control to trigger, …"
    if (/if you casting or copying an instant or sorcery spell causes a triggered ability of a permanent you control to trigger/.test(ct)) return { kind: 'spell_trigger_extra' };
    // "If a triggered ability of a Shaman or another Wizard you control / equipped creature / a creature you control with
    // power 2 or less triggers, that ability triggers an additional time" (Harmonic Prodigy, Wizard's Staff, Delney).
    { const sm = /if a triggered ability of (.+?) triggers, that ability triggers an additional time/.exec(lc(a.text) + ' ' + lc(e.text));
      if (sm) {
        const attached = /\b(equipped|enchanted) creature\b/.test(sm[1]);
        const base = Object.assign({}, a.applies_to || (e.target && e.target.object) || {});
        if (!attached && !base.types && !base.sub && !base.colors && !base.power_cmp) return null;
        if (base.text && (base.types || base.sub || base.colors || base.power_cmp)) delete base.text;
        delete base.all;
        return { kind: 'src_trigger_extra', attached, filter: attached ? null : base, another: /\banother\b/.test(sm[1]) };
      } }
    const tm = /if an? ([a-z ]+?) entering(?: the battlefield)?(?: under your control)? causes a triggered ability of a permanent you control to trigger/.exec(ct);
    if (tm && /additional time/.test(ct)) {
      const words = tm[1].split(/\s+or\s+(?:an? )?/).map(w => w.trim());
      if (words.every(w => ['artifact', 'creature', 'land', 'enchantment', 'permanent', 'planeswalker'].includes(w))) return { kind: 'trigger_extra', types: words };
      return null;
    }
    // v7 extra_trigger with the entering types in target.object: { types: ['artifact', 'creature'] } + condition "entering … causes …".
    if (e.op === 'extra_trigger') {
      const ts = (((e.target && e.target.object) || {}).types || []).map(lc);
      if (/\benter(s|ing)\b/.test(ct) && /causes a triggered ability of a permanent you control to trigger/.test(ct) && ts.length && ts.every(w => ['artifact', 'creature', 'land', 'enchantment', 'permanent', 'planeswalker'].includes(w))) return { kind: 'trigger_extra', types: ts };
      return null;
    }
  }
  // The extraction files "you may play an additional land" under more than one op (Exploration arrives as a restriction).
  if (e.op === 'restriction') { const m = /play (an?|one|two|three|four) additional lands? on each of your turns/.exec(text); if (m) return { kind: 'extra_land', n: WORD_NUM[m[1]] || 1 }; }
  if (e.op === 'grant_ability') {
    let m = /play (an?|one|two|three|four) additional lands? on each of your turns/.exec(text);
    if (m) return { kind: 'extra_land', n: WORD_NUM[m[1]] || 1 };
    if (types.length === 1 && types[0] === 'land' && /\{t\}: add one mana of any colou?r/.test(text)) return { kind: 'lantern' };
    if ((f.sub || []).map(lc).includes('treasure') && /add two mana of any one colou?r/.test(text)) return { kind: 'treasure_double' };
    // Nothing a sorcery-speed pilot with no blockers to face can use.
    if (/as though (it|they) had flash|any time you could cast an instant|can block an additional creature|have "?ward|has "?ward/.test(text)) return { kind: 'moot' };
    // "If a creature attacking causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time" (Isshin).
    if (/if a creature attacking causes a triggered ability of a permanent you control to trigger/.test(lc(e.condition && e.condition.text) + ' ' + text)) return { kind: 'attack_trigger_extra' };
    // "Each land is a Swamp in addition to its other land types."
    // "Nontoken creatures you control are Forest lands in addition to their other types" (Ashaya).
    if (/nontoken creatures you control are forest lands in addition/.test(text)) return { kind: 'creature_forests' };
    m = /each land is an? (plains|island|swamp|mountain|forest) in addition/.exec(text);
    if (m) return { kind: 'land_type', unit: { plains: 'W', island: 'U', swamp: 'B', mountain: 'R', forest: 'G' }[m[1]] };
    // "If an artifact or creature entering causes a triggered ability of a permanent you control to trigger, it triggers an additional time."
    const ct = lc(e.condition && e.condition.text) + ' ' + text;
    m = /if an? ([a-z ]+?) entering(?: the battlefield)?(?: under your control)? causes a triggered ability of a permanent you control to trigger/.exec(ct);
    if (m && /additional time/.test(ct)) {
      const words = m[1].split(/\s+or\s+(?:an? )?/).map(w => w.trim());
      if (words.every(w => ['artifact', 'creature', 'land', 'enchantment', 'permanent', 'planeswalker'].includes(w))) return { kind: 'trigger_extra', types: words };
      return null;
    }
    // v7: the granted ability's shape and effects are structured — prefer them to the quoted words.
    if (e.granted) { const sg = structuredGrant(rec, e, f, text); if (sg) return sg; }
    // A granted ability the IR left as text: compiled from the quoted words (compileGranted).
    if (!(e.sub && e.sub.length) && !/\bsacrifice\b/.test(lc(e.text))) {
      const cg = compileGranted(e.text || a.text);
      if (cg) {
        const before = lc(String(a.text || '').split('"')[0]);
        const attached = /\b(enchanted|equipped) (creature|permanent|land|artifact)\b/.test(before) || /\b(enchanted|equipped) (creature|land|permanent|artifact)\b/.test(lc(f.text));
        const filter = attached ? null : (Object.keys(f).length ? f : null);
        if (attached || filter) {
          if (cg.trigger) return { kind: 'grant_trigger', filter, attached, event: cg.trigger.event, holder: !!cg.holder, rec: { granted: true, idx: 'gt:' + grantedText(e.text || a.text).slice(0, 60), check: cg.check || undefined, a: { trigger: cg.trigger, effects: cg.effects, text: grantedText(e.text || a.text) } } };
          if (cg.cost) return { kind: 'grant_activated', filter, attached, cost: cg.cost, effects: cg.effects, text: grantedText(e.text || a.text) };
        }
      }
    }
    // A granted trigger: 'has "Whenever this creature attacks, create a Treasure token."'
    {
      const q = /(?:^|")\s*(?:has |have |gains? )?"?when(?:ever)? (?:this creature|this permanent|it) (attacks|dies|deals combat damage to a player(?: or planeswalker)?|deals damage to a player|enters|blocks)\b/.exec(lc(e.text) || '');
      if (q && e.sub && e.sub.length) {
        const attached = /^(enchanted|equipped) /.test(text.trim()) || /\b(enchanted|equipped) (creature|land|permanent|artifact)\b/.test(lc(f.text));
        const filter = attached ? null : (Object.keys(f).length ? f : null);
        if (attached || filter) {
          const event = /^attacks/.test(q[1]) ? 'attack' : /^dies/.test(q[1]) ? 'dies' : /^deals combat/.test(q[1]) ? 'deal_combat_damage' : /^deals/.test(q[1]) ? 'deals_damage' : /^enters/.test(q[1]) ? 'etb' : 'block';
          return { kind: 'grant_trigger', filter, attached, event, rec: { granted: true, idx: 'gt', a: { trigger: { event, subject: { or_self: true }, controller_scope: 'you' }, effects: e.sub, text: e.text || a.text } } };
        }
      }
    }
    // Granted abilities: 'have "{T}: Add {G}."' / 'have "{T}: Target player mills X cards…"'
    m = /"?((?:\{[^}]+\}(?:, )?)+)(, sacrifice this (?:artifact|token|creature|permanent))?: ([^"]+?)\.?"?\s*$/.exec(lc(e.text) || lc(a.text));
    if (m) {
      const syms = m[1].match(/\{[^}]+\}/g) || [];
      const tap = syms.includes('{t}');
      const mana = syms.filter(x => x !== '{t}').join('').toUpperCase();
      if (syms.some(x => x === '{q}')) return null;
      const attached = /^(enchanted|equipped) /.test(text.trim()) || /\b(enchanted|equipped) (creature|land|permanent|artifact)\b/.test(lc(f.text));
      const filter = attached ? null : (Object.keys(f).length ? f : null);
      if (!attached && !filter) return null;
      const add = /^add (.+)$/.exec(m[3].trim());
      if (add && !mana) {
        const two = /^two mana of any one colou?r/.test(add[1]);
        const units = parseProduced(/any|chosen/.test(add[1]) ? 'any' : add[1].toUpperCase(), two ? 2 : 1, null);
        if (units) return { kind: 'grant_mana', filter, attached, tap, sac: !!m[2], any: /any/.test(add[1]), anyColour: RM.colours(add[1], '') === 'any', units, n: two ? 2 : 1 };
        return null;
      }
      if (!m[2] && e.sub && e.sub.length) return { kind: 'grant_activated', filter, attached, cost: { tap, mana: mana || null }, effects: e.sub, text: e.text || a.text };
    }
    return null;
  }
  if (e.op === 'play_from_zone') {
    const t = lc(e.text) || lc(a.text);
    const typeTest = words => d => words.some(w => w === 'permanent' ? d.isPermanent : (d.types.has(w) || d.subLc.includes(w)));
    let m;
    if (/^you may play lands from your graveyard\.?$/.test(t)) return { kind: 'lands_from_graveyard' };
    // "You may cast Goblin spells from the top of your library." / "…play lands and cast creature and enchantment spells from the top…"
    if ((m = /(?:you may |^)(play lands and )?cast ([a-z, ]+?) spells from the top of your library/.exec(t))) {
      const words = m[2].split(/,? and |, | or /).map(w => w.trim()).filter(Boolean);
      return { kind: 'cast_from', zone: 'library', lands: !!m[1], test: typeTest(words) };
    }
    if ((m = /you may (play lands and )?cast spells from the top of your library/.exec(t))) return { kind: 'cast_from', zone: 'library', lands: !!m[1], test: () => true, life: /pay life equal to its mana value rather than/.test(lc(a.text) + ' ' + t) };
    // "Once during each of your turns, you may cast a Dragon creature spell from your graveyard."
    if ((m = /you may cast an? ([a-z]+)(?: (creature|permanent))? spell from your graveyard/.exec(t))) return { kind: 'cast_from', zone: 'graveyard', once: /once (during )?each/.test(lc(a.text) + ' ' + t), yourTurn: true, test: typeTest([m[1]]) };
    // "Once during each of your turns, you may play a land or cast a permanent spell from among cards in your graveyard
    // that were put there from your library this turn" (Kagha, Shadow Archdruid): one card a turn, land or spell, and only
    // a card milled this turn (Game#move stamps it, fromLibKey).
    if (/once during each of your turns, you may play a land or cast a permanent spell from among cards in your graveyard that were put there from your library this turn/.test(lc(a.text) + ' ' + t))
      return { kind: 'cast_from', zone: 'graveyard', once: true, yourTurn: true, lands: true, landsOwn: true, test: d => d.isPermanent, objTest: (o, g) => o.fromLibKey === g.turnKey };
    // Muldrotha: a land, and one permanent spell of each permanent type, from the graveyard each turn.
    if (/cast a permanent spell of each permanent type from your graveyard/.test(lc(a.text) + ' ' + t)) return { kind: 'cast_from', zone: 'graveyard', perType: true, yourTurn: true, lands: true, test: d => d.isPermanent };
    if (/you may cast this card from your graveyard/.test(t) || (e.target == null && /^(graveyard|exile)$/.test(e.zone_from || '') && /this card/.test(lc(a.text)))) return { kind: 'moot' };   // read at load: def.castSelfFrom
  }
  if (e.op === 'play_from_zone' && types.length === 1 && types[0] === 'land' && (!e.target || e.target.who == null || e.target.who === 'you')) {
    if (e.zone_from === 'graveyard') return { kind: 'lands_from_graveyard', once: /\bplay a land from your graveyard\b/.test(lc(e.text)) };   // Muldrotha: one a turn; Crucible: any
    if (e.zone_from === 'library') return { kind: 'lands_from_top' };
  }
  return null;
}

module.exports = { staticShields, classifyReplacement, classifyStatic, compileGranted, restrictionKeywords, classifyRestriction, structuredGrant, manaPersists, CHOICES_ASSUMED };
