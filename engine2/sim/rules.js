'use strict';
const RM = require('./read/add_mana');
const RPC = require('./read/put_counter');
const RCT = require('./read/create_token');
const RDMG = require('./read/damage');
// engine2/sim — recognised "rule-changing" statics and replacement effects: token / counter /
// damage multipliers, extra land drops, playing lands from other zones, and a few more.
// Each is recognised from the IR's structure plus the IR's own formula / text residue.
// Anything not recognised here returns null and the kernel logs it as skipped.

const lc = s => String(s || '').toLowerCase();
const WORD_NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4 };

// A replacement scope the kernel can honour without knowing the source: "you" and nothing else.
const plainScope = s => !s || Object.keys(s).every(k => k === 'controller' || s[k] == null || s[k] === false || (k === 'text' && /^(a |any )?sources? you control$/i.test(s[k])));
const { parseCost } = require('./mana');

// ── Granted abilities the IR left as text ("Enchanted creature has 'Whenever this creature…'") ──
// A small, closed grammar: a trigger or cost the kernel has an event for, and effects made of the
// clauses below. Anything else returns null and stays a logged skip.
const NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20 };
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
  if (/^(?:you )?draw cards equal to its base power$/.test(c)) return { op: 'draw', n: { kind: 'variable', formula: 'its base power' }, target: { who: 'you' }, text: c };   // e2 (Curie's copy: read/amount.js basePow)
  // T326: "Whenever this token attacks, you may mill a card." (Return of the Mole Man's token): read/mill.js reads its words ("you may")
  if ((m = /^(?:you (?:may )?)?mill (a|an|one|two|three|\d+) cards?$/.exec(c))) return { op: 'mill', n: { kind: 'fixed', value: numOf(m[1]) }, target: { who: 'you' }, text: c };
  if ((m = /^(?:you )?create (a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty|\d+|that many) (tapped )?(treasure|food|clue) tokens?$/.exec(c))) {
    const n = m[1] === 'that many' ? { kind: 'variable', formula: 'that many' } : { kind: 'fixed', value: numOf(m[1]) };
    const name = m[3][0].toUpperCase() + m[3].slice(1);
    return { op: 'create_token', n, target: { who: 'you' }, zone_to: 'battlefield', token: { name, types: 'Artifact', pt: null, colors: [], abilities_text: PREDEF_TOKENS[m[3]], predefined: true, tapped: !!m[2] }, text: c };
  }
  if ((m = /^put (a|an|one|two|three|\d+|that many) \+1\/\+1 counters? on (?:it|this creature|this permanent)$/.exec(c)))
    return { op: 'put_counter', counter_kind: '+1/+1', n: m[1] === 'that many' ? { kind: 'variable', formula: 'that many' } : { kind: 'fixed', value: numOf(m[1]) }, target: SELF, text: c };
  // T181: "put a loyalty counter on each Garruk you control" (Garruk, Cursed Huntsman's Wolves): every permanent of that subtype you control
  if ((m = /^put (a|an|one|two|three) (loyalty|\+1\/\+1) counters? on each ([a-z]+) you control$/.exec(c)) && !/^(?:creature|permanent|artifact|enchantment|land|planeswalker|other)$/.test(m[3]))
    return { op: 'put_counter', counter_kind: m[2], n: { kind: 'fixed', value: numOf(m[1]) }, target: { who: 'you', object: { sub: [m[3][0].toUpperCase() + m[3].slice(1)], controller: 'you', all: true } }, text: c };
  if ((m = /^(?:it|this creature) gets \+(\d+)\/\+(\d+) until end of turn$/.exec(c))) return { op: 'pump', pump: { p: +m[1], t: +m[2] }, duration: 'eot', target: SELF, text: c };
  // T178: "put a loyalty counter on each Garruk you control" (Garruk, Cursed Huntsman's Wolves): every permanent of that subtype you control
  if ((m = /^put (a|an|one|two|three|\d+) (loyalty|\+1\/\+1) counters? on each ([a-z]+) you control$/.exec(c))) return { op: 'put_counter', counter_kind: m[2], n: { kind: 'fixed', value: numOf(m[1]) }, target: { who: 'you', object: { sub: [m[3].charAt(0).toUpperCase() + m[3].slice(1)], controller: 'you', all: true } }, text: c };
  if ((m = /^(?:it|this creature) gets \+x\/\+x until end of turn, where x is (.+)$/.exec(c))) return { op: 'pump', n: { kind: 'variable', formula: m[1] }, duration: 'eot', target: SELF, text: c };
  // T216: "target attacking creature gains flying until end of turn" (Gwaihir's Bird): the card data's own shape for the words
  if ((m = /^target (attacking |blocking )?creature gains (flying|first strike|double strike|deathtouch|lifelink|vigilance|trample|haste|menace|indestructible|hexproof) until end of turn$/.exec(c)))
    return { op: 'grant_keyword', keyword: m[2][0].toUpperCase() + m[2].slice(1), duration: 'eot', target: { who: 'any', object: Object.assign({ types: ['creature'] }, m[1] ? { text: m[1].trim() + ' creature' } : {}), n_targets: 1 }, text: c + '.' };
  // T220: "gain control of target artifact that player controls" (Wake the Dragon's Dragon, after its combat damage to a player):
  // read/gain_control.js reads the words (whose 'that': the damaged player)
  if ((m = /^gain control of target (artifact|creature|permanent|nonland permanent) that player controls$/.exec(c)))
    return { op: 'gain_control', duration: 'permanent', target: { who: 'any', object: { types: [m[1] === 'nonland permanent' ? 'permanent' : m[1]] }, n_targets: 1 }, text: c + '.' };
  if ((m = /^each opponent loses (\d+) life$/.exec(c))) return { op: 'lose_life', n: { kind: 'fixed', value: +m[1] }, target: { who: 'each_opponent' }, text: c };
  if ((m = /^each opponent loses (\d+) life and you gain (\d+) life$/.exec(c)) && m[1] === m[2]) return { op: 'drain', n: { kind: 'fixed', value: +m[1] }, target: { who: 'each_opponent' }, text: c };
  // T216: "it deals 1 damage to target player" (Wildfire Awakener's Elementals)
  if ((m = /^(?:it|this creature) deals (\d+) damage to target player$/.exec(c))) return { op: 'damage', n: { kind: 'fixed', value: +m[1] }, target: { who: 'target_player', n_targets: 1 }, text: c };
  // e2 (Goblin Kaboomist's Land Mine): "this token deals 2 damage to target attacking creature without flying"
  if ((m = /^(?:it|this creature|this token|this artifact) deals (\d+) damage to target ((?:attacking |blocking |tapped )?creature(?: without flying| with flying)?)$/.exec(c))) return { op: 'damage', n: { kind: 'fixed', value: +m[1] }, target: { who: 'any', n_targets: 1, object: { types: ['creature'], text: m[2] } }, text: c + '.' };
  // T304: "this creature deals N damage to any target" (Pink Horror's / Triskelavus's tokens): the card data's shape (Mogg Fanatic)
  if ((m = /^(?:it|this creature) deals (\d+) damage to any target$/.exec(c))) return { op: 'damage', n: { kind: 'fixed', value: +m[1] }, target: { who: 'any', n_targets: 1 }, text: c + '.' };
  // T304: "counter target noncreature spell unless its controller pays {N}" (Mage's Attendant's Cat): the card data's shape (Spell Pierce)
  if ((m = /^counter target (noncreature )?spell unless its controller pays (\{\d+\})$/.exec(c)))
    return { op: 'counter_spell', target: { who: 'any', object: Object.assign({ types: ['spell'] }, m[1] ? { text: 'noncreature spell' } : {}), n_targets: 1 }, condition: { text: 'unless its controller pays ' + m[2] }, text: c.charAt(0).toUpperCase() + c.slice(1) + '.' };
  // T304: "return target <type or subtype> card from your graveyard to the battlefield [tapped]" (Everquill Phoenix's Feather): the card
  // data's shape (Zombify); read/reanimate.js reads "tapped" from the words
  if ((m = /^return target ([a-z]+) card from your graveyard to the battlefield( tapped)?$/.exec(c))) {
    const TY = ['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'permanent'], w = m[1];
    return { op: 'reanimate', zone_from: 'graveyard', zone_to: 'battlefield', target: { who: 'you', object: Object.assign(TY.includes(w) ? { types: [w] } : { sub: [w.charAt(0).toUpperCase() + w.slice(1)] }, { zone: 'graveyard', controller: 'you' }), n_targets: 1 }, text: c.charAt(0).toUpperCase() + c.slice(1) + '.' };
  }
  if ((m = /^(?:it|this creature) deals (\d+) damage to you$/.exec(c))) return { op: 'damage', n: { kind: 'fixed', value: +m[1] }, target: { who: 'you' }, text: c + '.' };   // T304 (Relic Robber's Goblin: the card data's shape, Juzám Djinn)
  if ((m = /^target creature gets -(\d+)\/-(\d+) until end of turn$/.exec(c))) return { op: 'pump', pump: { p: -m[1], t: -m[2] }, duration: 'eot', target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 }, text: c };   // T132
  if ((m = /^(?:it|this creature) deals (\d+) damage to each opponent$/.exec(c))) return { op: 'damage', n: { kind: 'fixed', value: +m[1] }, target: { who: 'each_opponent' }, text: c };
  if ((m = /^you gain (\d+) life$/.exec(c))) return { op: 'gain_life', n: { kind: 'fixed', value: +m[1] }, target: { who: 'you' }, text: c };
  if (/^untap (?:it|this creature|this permanent)$/.test(c)) return { op: 'untap', target: SELF, text: c };
  if (/^proliferate$/.test(c)) return { op: 'proliferate', text: c };
  if ((m = /^(scry|surveil) (\d+)$/.exec(c))) return { op: m[1], n: { kind: 'fixed', value: +m[2] }, text: c };
  if ((m = /^destroy target (permanent|creature|artifact|enchantment|land|nonland permanent)$/.exec(c)))   // (T132: land, Galactus)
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
  let t = grantedText(raw).replace(/\bthis token\b/g, 'this creature').replace(/^[a-z][a-z' -]* — (?=when|whenever|at )/, '');   // (T132: an ability word, "Landfall — ")
  let once = false;
  t = t.replace(/\s*this ability triggers only once each turn\.?$/, () => { once = true; return ''; }).trim();
  let m = /^when(?:ever)? (?:this creature|this permanent|it) (attacks alone|attacks|dies|deals combat damage to a player(?: or planeswalker)?|deals damage to (?:a player|an opponent)|enters|becomes tapped)\b,? (.+)$/.exec(t);
  if (m) {
    const effects = compileEffects(m[2]);
    if (!effects) return null;
    const event = /^attacks/.test(m[1]) ? 'attack' : m[1] === 'becomes tapped' ? 'becomes_tapped' : m[1] === 'dies' ? 'dies' : /^deals combat/.test(m[1]) ? 'deal_combat_damage' : /^deals/.test(m[1]) ? 'deals_damage' : 'etb';   // "deals damage": combat or not (damage-events.js)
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
  // T304: "At the beginning of your upkeep, …" (Relic Robber's Goblin): the card data's shape (Juzám Djinn)
  m = /^at the beginning of your upkeep,? (.+)$/.exec(t);
  if (m) {
    const effects = compileEffects(m[1]);
    if (!effects) return null;
    return { trigger: { event: 'upkeep', controller_scope: 'you', once_each_turn: once }, effects };
  }
  // T326 (Ashiok, Wicked Manipulator's Nightmares): "At the beginning of combat on your turn, [if <condition>,] …": the card data's
  // shape (Rootha), the intervening "if" (603.4) as the trigger's condition, only when read/branch.js reads it
  m = /^at the beginning of combat on your turn,? (?:(if [^,]+), )?(.+)$/.exec(t);
  if (m) {
    if (m[1] && !require('./read/branch').isRead({ text: m[1] })) return null;
    const effects = compileEffects(m[2]);
    if (!effects) return null;
    return { trigger: Object.assign({ event: 'begin_combat', subject: {}, controller_scope: 'you', once_each_turn: once }, m[1] ? { condition: { text: m[1] } } : {}), effects };
  }
  // Events about the player, not the creature: every creature that has the ability triggers.
  // T181: "Whenever you draw a card, …" (Teferi, Temporal Pilgrim's Spirit) and "Whenever a land you control enters, …" (Summon:
  // Fat Chocobo's Bird; landfall, 207.2c): events about the player / their lands; every permanent that has the ability triggers
  m = /^whenever (you draw a card|a land (?:you control enters|enters(?: the battlefield)? under your control)),? (.+)$/.exec(t);
  if (m) {
    const effects = compileEffects(m[2]);
    if (!effects) return null;
    return { holder: true, trigger: /draw/.test(m[1]) ? { event: 'draw', subject: { controller: 'you' }, controller_scope: 'you', once_each_turn: once } : { event: 'landfall', subject: { types: ['land'], controller: 'you' }, controller_scope: 'you', once_each_turn: once }, effects };
  }
  // T178: "Whenever a land you control enters, this token gets +1/+0 until end of turn" (Chocobo Racetrack's Birds), "Whenever you
  // draw a card, put a +1/+1 counter on this token" (Teferi, Temporal Pilgrim's Spirit): events about the player, each holder triggers
  m = /^whenever (a land you control enters|you draw a card),? (.+)$/.exec(t);
  if (m) {
    const effects = compileEffects(m[2]);
    if (!effects) return null;
    return m[1] === 'you draw a card' ? { holder: true, trigger: { event: 'draw', controller_scope: 'you', once_each_turn: once }, effects }
      : { holder: true, trigger: { event: 'landfall', subject: { types: ['land'], controller: 'you' }, controller_scope: 'you', once_each_turn: once }, effects };
  }
  m = /^whenever you (gain life|cast a spell that shares a creature type with this creature),? (.+)$/.exec(t);
  if (m) {
    const effects = compileEffects(m[2]);
    if (!effects) return null;
    if (m[1] === 'gain life') return { holder: true, trigger: { event: 'lifegain', controller_scope: 'you', once_each_turn: once }, effects };
    const check = (g, ctx) => { const sp = ctx.evt && ctx.evt.obj, me = ctx.src; return !!(sp && me && sp !== me && (sp.def.subLc || []).some(x => (me.def.subLc || []).includes(x))); };
    return { holder: true, trigger: { event: 'cast_spell', controller_scope: 'you', once_each_turn: once }, effects, check };
  }
  // T304: a cost that sacrifices the token itself ("{1}, Sacrifice this token: …", "Sacrifice this token: …"; 602.1a)
  m = /^((?:\{[^}]+\}, )*)sacrifice this creature: (.+)$/.exec(t);
  if (m) {
    const syms = m[1].match(/\{[^}]+\}/g) || [];
    if (syms.some(x => x === '{q}')) return null;
    const effects = compileEffects(m[2]);
    if (!effects) return null;
    return { cost: { tap: syms.includes('{t}'), mana: syms.filter(x => x !== '{t}').join('').toUpperCase() || null, sacrifice: { or_self: true } }, effects };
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
// Every restriction wording is read once by engine2/sim/read/restriction.js (P8): e.rd.kws (the pseudo-keywords a restriction
// amounts to), e.rd.st (how a static one is honoured). These two read the fields.
const RS = require('./read/restriction');
const CHOICES_ASSUMED = new Set(['color', 'creature_type', 'basic_land_type', 'card_type']);
function restrictionKeywords(e, a) { return e && e.op === 'restriction' && (e.restriction_kind || RS.kwsFor(e, a)) ? RS.of(e, a).kws : null; }
/** A static restriction with a kind: how the kernel reads it, or null (a logged skip). */
function classifyRestriction(rec, e) { return e && e.op === 'restriction' && e.restriction_kind && e.restriction_kind !== 'other' ? RS.of(e, rec.a, 'static').st : null; }
/** "You don't lose unspent green mana …" / "… that mana becomes colorless instead": { colors, into } | null (read/add_mana.js persists). */
function manaPersists(rec, e) { return RM.persists(lc(e.text) + ' ' + lc(rec.a.text), e.restriction_kind); }
/** (kept for callers) standing prevention is read by read/prevent_damage.js (def.rdPrev) and applied by prevent.js. */
function staticShields() { return []; }
function lockKinds(text) { return RS.lockKinds(text); }

// Granted abilities (the part grant_ability, P24) are read once by read/grant_ability.js: e.rd.st is what a static one gives.
const GA = require('./read/grant_ability');

/** Classify a replacement ability → { kind, … } | null: the reader's (read/replacement.js). */
function classifyReplacement(rec) { return require('./read/replacement').read(rec, null).cls || null; }

/** Classify one effect of a static ability → { kind, … } | null. */
// T189: is `ge` (a grant_ability effect) the "If you do, it gains …" rider of a standing permission filed beside it as modes
// (read/modal.js form 'by' play_from_zone with st.gains: Serra Paragon)?
function gainOf(a, ge) {
  // T326 day D (Galea, Kindler of Hope): "When you cast an Equipment spell this way, it gains "…"": the grant beside a standing
  // permission whose reading holds these words (read/play_from_zone.js st.gains / st.gainSub)
  if (ge && ge.op === 'grant_ability' && !ge.condition) { const gst = GA.of(ge, a).st;
    const fm = gst && gst.kind === 'grant_trigger' && gst.rec && /^([a-z]+) spell cast this way$/i.exec(String((gst.filter && gst.filter.text) || '').trim());
    if (fm) return (a.effects || []).some(y => { if (!y || y.op !== 'play_from_zone') return false; let r = null; try { r = require('./read/play_from_zone').read(y, a, null); } catch (_) { return false; }
      return !!(r && r.st && r.st.gains && r.st.gainSub === lc(fm[1]) && lc(r.st.gains) === lc(String(ge.text || '')).replace(/\.$/, '')); }); }
  if (!ge || ge.op !== 'grant_ability' || !/^if you do$/i.test(String((ge.condition && ge.condition.text) || '').trim())) return false;
  const gst = GA.of(ge, a).st;
  if (!gst || gst.kind !== 'grant_trigger' || !gst.rec || !/^the permanent played or cast this way$/i.test(String((gst.filter && gst.filter.text) || ''))) return false;
  return (a.effects || []).some(y => { if (!y || y.op !== 'modal') return false; let r = null; try { r = require('./read/modal').read(y, a, null); } catch (_) { return false; }
    return !!(r && r.form === 'by' && r.by === 'play_from_zone' && r.st && r.st.gains && lc(r.st.gains) === lc(String(ge.text || '')).replace(/\.$/, '')); });
}
function classifyStatic(rec, e) {
  const a = rec.a;
  // T189: the ability granted "if you do" to what a standing permission beside it played or cast (Serra Paragon): that
  // permission's (st.gainRec below; Game#_entered), never a standing grant of its own
  if (e.op === 'grant_ability' && gainOf(a, e)) return { kind: 'moot' };
  // c5c34c (The Eighth Doctor): the exile rider of the permission beside it (read/play_from_zone.js leaveExile)
  if (e.op === 'grant_ability' && /^if this permanent would leave the battlefield, exile it instead of putting it anywhere else\.?$/i.test(String(e.text || '').trim()) && (a.effects || []).some(y => y && y.op === 'play_from_zone' && ((require('./read/play_from_zone').read(y, a, null) || {}).st || {}).leaveExile)) return { kind: 'moot' };
  if (e.op === 'grant_ability') return GA.of(e, a).st || null;   // P24: read once (read/grant_ability.js)
  // trip3 (Niv-Mizzet, Supreme): a keyword the grant gives cards in your graveyard (read/grant_keyword.js 'gy_kw'): Game#gyKw
  if (e.op === 'grant_keyword' && require('./read/grant_keyword').read(e, a) && e.rd.form === 'gy_beam') return { kind: 'read_elsewhere' };   // c5c34c (Scotty, Miracle Worker): Game#returnAltKw
  if (e.op === 'grant_keyword' && e.rd && e.rd.form === 'gy_kw' && !e.rd.unread) return Object.assign({ kind: 'gy_kw', kw: e.rd.kw, n: null, words: e.rd.words, yourTurn: false }, e.rd.nColors ? { nColors: e.rd.nColors } : {});
  // T283: "If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost" filed as a lose_life beside the
  // permission it rides on (Valgavoth): that permission's st.life (read/play_from_zone.js; Game#exilePlayable charges the life)
  if (e.op === 'lose_life' && /^pay life equal to its mana value rather than pay(?:ing)? its mana cost\.?$/i.test(String(e.text || '').trim()) && (a.effects || []).some(x => { if (!x || x === e || x.op !== 'play_from_zone') return false; let r = null; try { r = require('./read/play_from_zone').read(x, a, null); } catch (_) { r = null; } return !!(r && r.st && r.st.life); })) return { kind: 'read_elsewhere' };
  if (e.op === 'choose' && e.rd && e.rd.form === 'vote_extra') return { kind: 'read_elsewhere' };   // T69: 701.38d, effects.js voteAt (read/vote.js extraOf)
  const text = lc(e.text) + ' ' + lc(a.text);
  const f = (e.target && e.target.object) || a.applies_to || {};
  const types = (f.types || []).map(lc);
  // Read where they apply: granted prowl (Game#prowlCost), doubled room abilities (effects venture),
  // Ranar's free foretell (castable 'foretell_exile').
  if (/\bspells you cast have prowl \{|room abilities of dungeons you own trigger an additional time|the first card you foretell each turn costs \{0\}/.test(text)) return { kind: 'read_elsewhere' };
  // "You may play an additional land on each of your turns" — filed under restriction, grant_ability or (v7) play_from_zone.
  // ── a restriction in a static ability: read once (read/restriction.js e.rd.st) ──
  if (e.op === 'restriction') { const st = RS.of(e, a, 'static').st; if (st) return st; }
  if (e.op === 'choose') return CHOICES_ASSUMED.has(e.choice) ? { kind: 'moot' } : null;   // the deck's own colour / tribe is assumed (run.loadDeck)
  if (e.op === 'prevent_damage') return e.rd && e.rd.form && !e.rd.unread ? { kind: 'read_elsewhere' } : null;   // read/prevent_damage.js; prevent.js applies it
  if (e.op === 'goad') return e.rd && e.rd.form === 'host' ? { kind: 'read_elsewhere' } : null;   // read/goad.js: the Aura (Game#_auraLand) or Equipment (Game#mustAttackNow) goads its host
  // What a permanent is or becomes (change_type, set_pt): read once (read/change_type.js, read/set_pt.js); layers.js applies
  // a shape, Game#_chars a characteristic-defining ability. An unread wording stays a gap.
  if (e.op === 'change_type' || e.op === 'set_pt') { const rd = e.rd; return rd && (rd.form || rd.parked) && !(rd.unread && !rd.parked) ? { kind: 'read_elsewhere' } : null; }
  // "If an artifact or creature entering causes a triggered ability of a permanent you control to trigger, it triggers an additional time."
  if (/creatures you control can boast twice during each of your turns rather than once/.test(text)) return { kind: 'read_elsewhere' };   // Game#activatable (Birgi)
  // P55d: extra_trigger is read once by read/extra_trigger.js (e.rd.st, or e.rd.unread: a gap at Game#audit)
  if (e.op === 'extra_trigger') { const rd = require('./read/extra_trigger').read(e, a); return rd.st ? Object.assign({}, rd.st) : null; }
  if (e.op === 'branch') {
    const ct = lc(e.condition && e.condition.text) + ' ' + text + ' ' + (e.sub || []).map(x => lc(x.text)).join(' ');
    if (/if a creature attacking causes a triggered ability of a permanent you control to trigger/.test(ct)) return { kind: 'attack_trigger_extra' };   // Isshin
    // Veyran: "If you casting or copying an instant or sorcery spell causes a triggered ability of a permanent you control to trigger, …"
    { const x = require('./read/trigger_cast_spell').extraOf(ct); if (x) return x; }      // Veyran (P29)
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
    // P27: Teysa Karlov's "a creature dying causes a triggered ability … to trigger" is read by read/trigger_leave.js dyingExtraOf.
    if (/dying causes a triggered ability/.test(ct)) { const x = require('./read/trigger_leave').dyingExtraOf(ct); if (x) return x; }
    // P12: Panharmonicon's family is read by read/trigger_etb.js extraOf (what enters, whose).
    if (/entering(?: the battlefield)?(?: under your control)?(?: or leaving the battlefield)? causes a triggered ability of a permanent you control to trigger/.test(ct)) { const x = require('./read/trigger_etb').extraOf(ct); return x && !x.unread ? x : null; }
    // v7 extra_trigger with the entering types in target.object: { types: ['artifact', 'creature'] } + condition "entering … causes …".
    if (e.op === 'extra_trigger') {
      const ts = (((e.target && e.target.object) || {}).types || []).map(lc);
      if (/\benter(s|ing)\b/.test(ct) && /causes a triggered ability of a permanent you control to trigger/.test(ct) && ts.length) { const x = require('./read/trigger_etb').extraOf('if a ' + ts.join(' or ') + ' entering causes a triggered ability of a permanent you control to trigger, additional time'); return x && !x.unread ? x : null; }
      return null;
    }
  }
  // T112: "If a spell cast this way would be put into your graveyard, exile it instead" filed as an exile effect beside the
  // permission it belongs to (Maestros Ascendancy): the permission's st.exileAfter does it (Game#castFromOptions)
  if (e.op === 'exile' && /^if a spell cast this way would be put into your graveyard\.?$/i.test(String((e.condition && e.condition.text) || '').trim()) && /^exile it instead\.?$/i.test(String(e.text || '').trim())
    && (a.effects || []).some(y => y && y.op === 'play_from_zone' && ((require('./read/play_from_zone').read(y, a, null) || {}).st || {}).exileAfter)) return { kind: 'moot' };
  // T130: the counter rider "[If you cast a spell this way, ]that <kind> enters with a finality / an additional +1/+1 counter on it"
  // filed as a put_counter (or a branch holding one) beside the permission it belongs to (Overflow Submatrix, Mikey & Don): the
  // permission's st.castCounters does it (Game#castFromOptions stamps the cast spell, Game#_entered puts the counter)
  if ((e.op === 'put_counter' || e.op === 'branch') && /^(?:if you cast an? (?:[a-z]+ )?spell this way, )?that [a-z]+(?: [a-z]+)? enters with an? (?:additional )?(?:finality|\+1\/\+1|shield) counter on it\.?$/i.test(String(e.text || '').trim())
    && (e.op === 'put_counter' || (e.sub || e.then ? [].concat(e.sub || [], e.then || []).every(y => y && y.op === 'put_counter') : true))
    && (a.effects || []).some(y => y && y.op === 'play_from_zone' && ((require('./read/play_from_zone').read(y, a, null) || {}).st || {}).castCounters)) return { kind: 'moot' };
  // T225: the same rider filed as a branch with no words of its own, only its condition "If you cast a spell this way" and a
  // put_counter under it (Intrepid Paleontologist): the permission's st.castCounters does it
  if (e.op === 'branch' && !String(e.text || '').trim() && /^if you cast an? (?:[a-z]+ )?spell this way\.?$/i.test(String((e.condition && e.condition.text) || '').trim())
    && [].concat(e.sub || [], e.then || []).length && [].concat(e.sub || [], e.then || []).every(y => y && y.op === 'put_counter') && !e.else
    && (a.effects || []).some(y => y && y.op === 'play_from_zone' && ((require('./read/play_from_zone').read(y, a, null) || {}).st || {}).castCounters)) return { kind: 'moot' };
  // P15: a standing permission, read once by read/play_from_zone.js (rd.st); this only turns its words into tests
  // T177: a standing permission the data filed as modes (One with the Multiverse: read/modal.js form 'by', rd.st)
  const mst = e.op === 'modal' ? (() => { try { const r = require('./read/modal').read(e, a, null); return r && r.form === 'by' && r.by === 'play_from_zone' ? r.st : null; } catch (_) { return null; } })() : null;
  if (e.op === 'play_from_zone' || mst) {
    const rd = mst ? { st: mst } : require('./read/play_from_zone').read(e, a, null) || {};
    const st = rd.st;
    if (rd.form === 'by' && rd.by === 'cast_self') return { kind: 'moot' };   // read at load: def.castSelfFrom
    if (rd.form === 'by' && rd.by === 'cost:alternative') return { kind: 'moot' };   // T130: the Legates' restated free alternative cost (read/cost.js; Game#castable 'free_condition')
    if (!st) return null;
    if (st.kind !== 'cast_from') return Object.assign({}, st);
    let gainRec = null;
    if (st.gains) { const ge = (a.effects || []).find(y => y && y.op === 'grant_ability' && gainOf(a, y)); gainRec = ge && ((GA.of(ge, a).st || {}).rec || null); if (!gainRec) return null; }
    const words = st.words;
    const hist = d => !!(d.isLegendary || d.types.has('artifact') || (d.subtypes || []).includes('Saga'));
    const typeTest = d => !words || words.some(w => /^non(creature|land|artifact|enchantment)$/.test(w) ? !d.types.has(w.slice(3)) : w === 'permanent' ? d.isPermanent : w === 'colorless' ? !(d.colors || []).length : w === 'historic' ? hist(d) : w === 'snow' ? !!(d.supertypes && d.supertypes.has('snow')) : (d.types.has(w) || d.subLc.includes(w) || d.types.has(w.replace(/s$/, '')) || d.subLc.includes(w.replace(/s$/, ''))));
    const cmp = (v, c) => (c.op === '>=' ? v >= c.n : v <= c.n);
    const mvOk = d => (st.mvMax == null || (d.mv || 0) <= st.mvMax) && (!st.mvCmp || cmp(d.mv || 0, st.mvCmp)) && (!st.powCmp || (d.basePower != null && cmp(d.basePower, st.powCmp))) && (!st.kws || st.kws.some(k => d.keywords && d.keywords.has(k)))
      && (!st.cycling || !!(d.keywords && [...d.keywords.keys()].some(k => /cycling$/.test(k)))) && (!st.also || d.types.has(st.also)) && (st.ptMax == null || (d.basePower != null && d.basePower <= st.ptMax) || (d.baseToughness != null && d.baseToughness <= st.ptMax));   // T130: "an artifact creature spell" (both), "with power or toughness N or less" (Leonardo)
    // P15b: "of the chosen type" (Realmwalker): the source's chosen creature type (a changeling is every type)
    const objTest0 = st.milled === 'mill' ? (o, g) => o.milledKey === g.turnKey : st.milled === 'surveil' ? (o, g) => o.surveilKey === g.turnKey : st.milled === 'nonbf' ? (o, g) => o.gyNonBfKey === g.turnKey : st.milled === 'lib' ? (o, g) => { const h = g.table ? g.table.games.find(x => x.you.graveyard.includes(o)) || g : g; return !!o.fromLibKey && o.fromLibKey === h.turnKey; } : st.milled ? (o, g) => o.fromLibKey === g.turnKey : st.landSub ? o => o.def.subLc.includes(st.landSub) : st.chosen ? (o, g, src) => { const t = src && src.chosenType; return !!t && (o.def.subLc.includes(String(t).toLowerCase()) || !!o.def.changeling); } : null;
    // (Cemetery Illuminator: it shares a card type with a card exiled with the source, st.sharesExiled)
    const CT = ['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'land', 'planeswalker', 'sorcery'];
    // e2 (Arcade Gannon): "with mana value less than or equal to <amount>", the amount counted from the source as it is cast (st.mvAmt)
    const objTestA = !st.mvAmt ? objTest0 : (o, g, src) => { if (objTest0 && !objTest0(o, g, src)) return false; if (!src) return false;
      const n = require('./filter').quantity(src.home || g, { kind: 'variable', formula: st.mvAmt }, { src, g: src.home || g }, null); return Number.isFinite(n) && (o.def.mv || 0) <= n; };
    const objTest = !st.sharesExiled ? objTestA : (o, g, src) => { if (objTest0 && !objTest0(o, g, src)) return false; if (!src) return false;
      const ex = (g.table ? g.table.games : [g]).flatMap(h => h.you.exile).filter(c => c.exiledWith === src);
      return ex.some(c => CT.some(t => c.def.types.has(t) && o.def.types.has(t))); };
    const landTest = st.landWords ? d => st.landWords.every(w => w === 'historic' ? hist(d) : w === 'snow' ? !!(d.supertypes && d.supertypes.has('snow')) : d.subLc.includes(w)) : null;
    return Object.assign({}, st, { test: d => (!words || words.length > 0) && typeTest(d) && mvOk(d) && (!st.permOnly || !!d.isPermanent), objTest, landTest }, gainRec ? { gainRec } : {});   // (c5c34c permOnly: The Eighth Doctor's "historic permanent spell")
  }
  return null;
}

module.exports = { staticShields, classifyReplacement, classifyStatic, compileGranted, restrictionKeywords, classifyRestriction, manaPersists, CHOICES_ASSUMED };
