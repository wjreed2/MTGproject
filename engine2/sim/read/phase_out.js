'use strict';
// Reader for the part phase_out (P26f, 10 Dec): what phases out (702.26), read once when the card is loaded.
// effects.js OPS.phase_out reads e.rd only:
//
//   what    'self'      this permanent ("this creature phases out", "Vision phases out", "he phases out")
//           'target'    target permanent(s): n (a number, 'x' or 'any'), upTo, other, the filter is e.target.object
//                       (its controller: 'you' / 'opp' / any)
//           'self_and'  "it and up to one target creature you control phase out" (U.S.S. Defiant): itself and the target
//           'all'       every permanent of a kind a player controls: whose 'you' | 'target_player' | 'target_opponent'
//                       ("All permanents you control phase out", "all lands you control", "each creature target player controls")
//           'attached'  the creature this Equipment / Aura is attached to ("Equipped creature phases out", "Enchanted creature")
//           'it'        what the ability's earlier effect acted on ("Put a +1/+1 counter on target creature. It phases out.")
//           'evt'       the permanent the trigger is about ("Whenever ... another Spirit you control becomes the target of a
//                       spell, it phases out")
//           'pair'      "this creature and that creature phase out" (the source and the event's other creature)
//           'proliferated'  any number of the permanents you control the proliferate before it put counters on (T115)
//   until   'source_held'    "it can't phase in for as long as you control this Saga": waits while its source stays yours
//           'source_leaves'  "phases out until this enchantment / ~ leaves the battlefield" (it phases in when the source
//                            leaves, not before: Game#phaseIns); tapIn: "Tap that creature as it phases in this way"
//   unread  the words, when not understood (the handler records a gap and does nothing): phasing in, choices of type,
//           counts from other words, delayed phasing, "can't phase in" durations.

const { lc, sentences } = require('./clauses');

// e3 (Teferi, Timeless Voyager): the -8's whole words (read() below; read/restriction.js marks its "can't phase in" sentence)
const TEF = /^(?:[^:]*: )?each creature target opponent controls phases out\. until the end of your next turn, they can'?t phase in\.?$/;
const UNREAD = [
  /\bphases? in\b/,                                      // phasing in (Time and Tide, The Pandorica): not phasing out
  /\bcan'?t phase in\b/,                                 // a "can't phase in" duration (The Phasing of Zhalfir, The Pandorica, Teferi, Timeless Voyager)
  /\bchooses? (?:artifact|up to|any number)\b/,          // a choice of type or of permanents (Teferi's Realm, Disciple of Caelus Nin, Ripples, Temporal Firestorm, Change of Plans)
  /\bin excess of\b|\brepeat this process\b/,            // Equipoise
  /\bat (?:the beginning of the next end step|end of combat)\b/,   // delayed phasing (Vronos, Teferi's Veil)
  /\buntil you roll\b|\bphased out with this\b/,         // Attractions (Ferris Wheel)
  /\bthat many\b|\bfor each creature that phased out\b/, // counts from other words (Spectral Adversary, Out of Time)
  /\bthose creatures\b|\bthose permanents\b|\bany number of them\b/,
];

function sentenceOf(e, a) {
  const own = lc(e.text).replace(/\.$/, '');
  if (own) return own;
  const hits = sentences(lc(a && a.text)).filter(x => /\bphases? out\b/.test(x));
  return hits.length === 1 ? hits[0].replace(/\.$/, '') : hits.length ? hits.join(' ') : '';
}

function readWords(e, s, def, a) {
  const name = lc(def && def.name), short = name.split(',')[0];
  const at = lc(a && a.text);
  // the trigger head, the cost, a mode's bullet and a lead-in clause are not what phases out
  const body = s.replace(/^[^:"]*:\s*/, '').replace(/^[ivx]+(?:, [ivx]+)* — /, '').replace(/^[•\-\s]+/, '').replace(/^(?:whenever|when|at) [^,]*, /, '').replace(/^(?:then )?/, '');
  const subj = body.replace(/ phases? out.*$/, '').replace(/^.*, (?=[^,]*$)/, (x) => (/\b(?:artifact|creature|or)\b,? ?$/.test(x) ? x : '')).trim();
  const rd = {};
  // T115: "Proliferate, then choose any number of permanents you control that had a counter put on them this way. Those
  // permanents phase out." (Ripples of Potential): the permanents of yours the proliferate before it gave counters (effects.js
  // proliferate ctx.proliferated), any number of them chosen as it resolves
  if (/^choose any number of permanents you control that had a counter put on them this way\. those permanents phase out$/.test(body) && a && (a.effects || []).some(x => x && x.op === 'proliferate' && (a.effects || []).indexOf(x) < (a.effects || []).indexOf(e))) return { what: 'proliferated', whose: 'you' };
  // T326: "Each of X target creatures you control connive. You may have any number of them phase out." (Change of Plans): the
  // creatures the effect before it targeted, any number of them chosen as it resolves (effects.js 'them_choice')
  if (/^you may have any number of them phase out$/.test(body) && /\b(?:x|\w+) target creatures you control\b/.test(at)) return { what: 'them_choice' };
  // c5c34c (Temporal Firestorm): "Choose up to X creatures and/or planeswalkers you control, where X is the number of times this spell was
  // kicked. Those permanents phase out.": its controller's own, chosen as it resolves (effects.js 'own_kicked'; the AI keeps its best)
  if (/^choose up to x creatures and\/or planeswalkers you control, where x is the number of times this spell was kicked\. those permanents phase out$/.test(body)) return { what: 'own_kicked' };
  // e2 (Teferi's Veil): "Whenever a creature you control attacks, it phases out at end of combat.": that attacking creature, at the
  // end of this combat (effects.js: a delayed phasing, the same object still)
  if (/^it phases out at end of combat$/.test(body) && a && a.trigger && a.trigger.event === 'attack') return { what: 'evt', later: 'combat' };
  // e2 (Spectral Adversary): "When you pay this cost one or more times, put that many +1/+1 counters on this creature, then up to
  // that many other target artifacts, creatures, and/or enchantments phase out": that many is the times paid (ctx.amount, the
  // branch read/branch.js paid_times; effects.js phase_out n 'amount')
  { const pm = /^up to that many (other )?target ((?:artifacts|creatures|enchantments|lands|planeswalkers)(?:,? (?:and\/or )?(?:artifacts|creatures|enchantments|lands|planeswalkers))*) phase out$/.exec(body);
    if (pm && /\bwhen you pay this cost one or more times\b/.test(at) && !/ until\b/.test(body.replace(/^.*? phases? out/, ''))) return { what: 'target', n: 'amount', upTo: true, other: !!pm[1] }; }
  // e2 (Vronos, Masked Inquisitor): "Up to two other target planeswalkers you control phase out at the beginning of the next end
  // step.": the targets chosen now, phased out then if still the same objects (effects.js phase_out later 'end')
  if (/^[^.]*\btarget [^.]* phases? out at the beginning of the next end step$/.test(body)) {
    const r = readWords(e, s.replace(/ at the beginning of the next end step(?=\.?$)/, ''), def, a);
    // (when the data files the timing as a condition, runList's flow runs the effect then, its targets already chosen: effects.js
    // phases at once in that delayed run, ctx.carried)
    if (r && !r.unread && r.what === 'target' && !r.until) return Object.assign(r, { later: 'end' });
  }
  // trip3 (The Pandorica): "{1}{W}, {T}: Untap another target nonland permanent, then it phases out. It can't phase in for as long
  // as ~ remains tapped. When ~ becomes untapped or leaves the battlefield, that permanent phases in.": the untap's target phases
  // out (the untap's words hold "then it phases out"), and it stays out while its source is on the battlefield tapped (rd.until
  // 'source_tapped': Game#untapPhasing waits, Game#phaseInLeft brings it back as the source untaps or leaves); the trigger's
  // "that permanent phases in" is that same duration (rd.by, the handler does nothing)
  { const nm = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const held = new RegExp("^it can'?t phase in for as long as (?:~|this [a-z]+" + (nm ? '|' + nm : '') + ') remains tapped$');
    const act = /\buntap another target [a-z ]+, then it phases out\. it can'?t phase in for as long as [^.]+ remains tapped\. when [^.]+ becomes untapped or leaves the battlefield, that permanent phases in\b/;
    if (held.test(body) && act.test(at)) return { what: 'it', until: 'source_tapped' };
    if (/^that permanent phases in$/.test(body) && a && a.kind === 'triggered' && def && [].concat(def.activated || [], (def.abilities || [])).some(r => act.test(lc((r && (r.a || r).text) || '')))) return { what: 'none', by: 'source_tapped' };
  }
  const untapThose = /^untap all creatures, then those creatures phase out until (?:this enchantment|~) leaves the battlefield$/.test(body);
  // e3 (Teferi, Timeless Voyager): "Each creature target opponent controls phases out. Until the end of your next turn, they can't
  // phase in.": they stay out through that player's untap steps until your next turn has begun (rd.until 'after_next_turn':
  // effects.js phaseUntil.seq, Game#untapPhasing waits)
  const afterNext = /^each creature target opponent controls phases out$/.test(body) && TEF.test(at.trim());   // e2 (Out of Time): read below
  // T326 (Disciple of Caelus Nin): "Starting with you, each player chooses up to five permanents they control. All permanents other than
  // this creature that weren't chosen this way phase out.": every permanent but this one and those the choice kept (effects.js
  // phase_out 'unchosen': ctx.keptChosen, read/choose.js keep_n); "Permanents can't phase in" is its static (Game#phaseIn)
  if (/^all permanents other than (?:this creature|~) that weren'?t chosen this way phase out$/.test(body) && /\beach player chooses up to (?:one|two|three|four|five) permanents they control\b/.test(at)) return { what: 'unchosen' };
  // T326 (Time and Tide): "Simultaneously, all phased-out creatures phase in and all creatures with phasing phase out." (effects.js phase_out 'swap')
  if (/^simultaneously, all phased-out creatures phase in and all creatures with phasing phase out$/.test(s.trim().replace(/\.$/, ''))) return Object.assign(rd, { what: 'swap', ownQual: true });
  if (!untapThose && !afterNext) for (const re of UNREAD) if (re.test(body)) return { unread: s };
  // e2 (The Phasing of Zhalfir): "Another target nonland permanent phases out. It can't phase in for as long as you control this
  // Saga.": it stays phased out while this permanent's controller keeps it on the battlefield (rd.until 'source_held': Game#untapPhasing
  // waits; once that ends it phases in at its controller's next untap step, 702.26a)
  if (/^another target [a-z ]+ phases out\. (?:it|that permanent) can'?t phase in for as long as you control (?:this (?:saga|enchantment|artifact|creature)|~)\.?$/.test(at.replace(/^[^—]*— /, '').trim())) rd.until = 'source_held';
  else if (afterNext) rd.until = 'after_next_turn';
  // (The City on the Edge of Forever: "Permanents can't phase in." quoted is the token's own static, cards.js tokenDef: no duration)
  else if (/\bcan'?t phase in\b/.test(at.replace(/"[^"]*"/g, '""'))) return { unread: s + " (can't phase in)" };
  const tail = body.replace(/^.*? phases? out/, '');
  if (/^ until (?:this enchantment|this artifact|~|[a-z' ,.]+) leaves the battlefield\b/.test(tail)) {
    rd.until = 'source_leaves';
    if (/\btap that creature as it phases in this way\b/.test(at)) rd.tapIn = true;
    if (e.condition && /\bleaves the battlefield\b/i.test(String(e.condition.text || ''))) rd.condRead = true;   // the duration is this reading's, not a branch
  } else if (/^ until\b/.test(tail)) return { unread: s };
  if (/\bunless\b/.test(s) || (e.condition && /^unless you pay\b/i.test(String(e.condition.text || '')))) rd.unless = true;   // runList's "unless you pay" (Vaporous Djinn)
  // e2 (Out of Time): "untap all creatures, then those creatures phase out …": every creature on the battlefield (the untap's)
  if (untapThose && /^(?:then )?those creatures$/.test(subj)) return Object.assign(rd, { what: 'all', whose: 'each' });
  if (/^all permanents you control$|^all lands you control$|^all (?:creatures|artifacts) you control$/.test(subj)) return Object.assign(rd, { what: 'all', whose: 'you' });
  // The City on the Edge of Forever (chapter I): "All artifacts and creatures phase out.": every one of those kinds on every battlefield
  { const am = /^all ((?:artifacts|creatures|enchantments|lands|planeswalkers)(?:(?:,| and| or|, and|, or) (?:artifacts|creatures|enchantments|lands|planeswalkers))*)$/.exec(subj);
    if (am) return Object.assign(rd, { what: 'all', whose: 'each', kinds: am[1].match(/[a-z]+s\b/g).filter(w => w !== 'and').map(w => w.replace(/s$/, '')) }); }
  if (/^each creature target player controls$/.test(subj) || /^each creature target player controls\b/.test(s)) return Object.assign(rd, { what: 'all', whose: 'target_player' });
  if (/^each creature target opponent controls$/.test(subj)) return Object.assign(rd, { what: 'all', whose: 'target_opponent' });
  if (/^all nonland permanents target opponent controls$/.test(subj) || (/^all nonland permanents they control$/.test(subj) && /^choose target opponent\. until that player'?s next turn, they gain protection from everything and their life total can'?t change\. all nonland permanents they control phase out\.?/i.test(String((a && a.text) || '').trim()))) return Object.assign(rd, { what: 'all', whose: 'target_opponent', nonland: true });
  if (/^(?:equipped|enchanted) creature$/.test(subj)) return Object.assign(rd, { what: 'attached' });
  if (/^this creature and that creature$/.test(subj)) return Object.assign(rd, { what: 'pair' });
  if (/^it and up to one target creature you control$/.test(subj)) return Object.assign(rd, { what: 'self_and', n: 1, upTo: true });
  if (/^(?:this (?:creature|permanent|artifact|enchantment|land|planeswalker)|he|she|~)$/.test(subj) || (name && (subj === name || subj === short))) return Object.assign(rd, { what: 'self' });
  if (/^it$/.test(subj)) {
    // "it" after a trigger about another permanent ("becomes the target of a spell, it phases out") is the event's; after an
    // effect that targeted ("Untap target creature you control. It phases out ...") it is that effect's
    return Object.assign(rd, { what: a && a.trigger && a.trigger.event === 'becomes_target' ? 'evt' : 'it' });
  }
  const m = /^(up to one|up to (\w+)|any number of(?: other)?|(\w+)|)\s*(other )?target ([a-z ,/-]+?)(?: you control| an opponent controls| you don'?t control)?$/.exec(subj);
  if (m) {
    const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, x: 'x' };
    let n = 1, upTo = false;
    if (m[1] === 'up to one') { upTo = true; n = 1; }
    else if (m[2]) { upTo = true; n = NUM[m[2]]; }
    else if (/^any number/.test(m[1] || '')) { upTo = true; n = 'any'; }
    else if (m[3] === 'another') { n = 1; m[4] = 'other '; }
    else if (m[3]) n = NUM[m[3]];
    if (n == null) return { unread: s };
    return Object.assign(rd, { what: 'target', n, upTo, other: !!m[4] || /\bother\b/.test(m[1] || '') });
  }
  return { unread: s };
}

function read(e, a, def) {
  if (!e || e.op !== 'phase_out') return null;
  // c5c34c (Equipoise): the whole sentence, lands then artifacts then creatures, is one process (effects.js phase_out 'equipoise'); the
  // data's second effect ("Repeat this process …") is the first's
  { const eqA = a && /^at the beginning of your upkeep, for each land target player controls in excess of the number you control, choose a land that player controls, then the chosen permanents phase out\. repeat this process for artifacts and creatures\.?$/i.test(String(a.text || '').trim());
    const eqE = e.target && /^target_(?:player|opponent)$/.test(e.target.who || '') && (/^for each land target player controls in excess of the number you control$/i.test(String((e.n && e.n.formula) || '').trim()) || (/^repeat this process for artifacts and creatures\.?$/i.test(String(e.text || '').trim()) && JSON.stringify((e.target.object || {}).types) === '["artifact","creature"]'));
  if (eqA || eqE) {
    const rq = /^for each land target player controls in excess of the number you control$/i.test(String((e.n && e.n.formula) || '').trim()) && e.target && /^target_(?:player|opponent)$/.test(e.target.who || '') ? { what: 'equipoise', key: 'equipoise' }
      : /^repeat this process for artifacts and creatures\.?$/i.test(String(e.text || '').trim()) ? { what: 'by', key: 'equipoise' } : null;
    if (rq) { Object.defineProperty(e, 'rd', { value: rq, enumerable: false, writable: true, configurable: true }); return rq; } } }
  let s = sentenceOf(e, a);
  const f = (e.target && e.target.object) || null;
  // no words: the data's fields say it (this permanent / a target / all you control)
  if (!s) {
    if (f && f.or_self && !f.types && !f.sub) s = 'this permanent phases out';
    else if (f && f.all && e.target.who === 'you') s = 'all permanents you control phase out';
    else if (f && f.all && e.target.who === 'target_opponent' && /^nonland permanents they control$/i.test(String(f.text || '').trim())) s = 'all nonland permanents target opponent controls phase out';   // a306 g75 (Teferi's Reproach; the data's fields: the target opponent's)
    else if (e.target && e.target.n_targets) s = 'target permanent phases out';
  }
  const key = 'phase_out|' + s + '|' + ((def && def.name) || '');
  if (e.rd && e.rd.key === key) return e.rd;
  // c5c34c (Teferi's Realm): "At the beginning of each player's upkeep, that player chooses artifact, creature, land, or non-Aura
  // enchantment. All nontoken permanents of that type phase out.": the upkeep's player chooses one of the four (effects.js phase_out
  // 'chosen_type'); every player's nontoken permanents of it phase out
  const rd = /^that player chooses artifact, creature, land, or non-aura enchantment\. all nontoken permanents of that type phase out$/.test(s) && a && a.kind === 'triggered' && /^at the beginning of each player'?s upkeep, /i.test(String(a.text || '').trim())
    ? { what: 'chosen_type', kinds: ['artifact', 'creature', 'land', 'enchantment'], nonAura: true, nontoken: true }
    : s ? readWords(e, s, def, a) : { unread: lc(a && a.text) || '(no words)' };
  rd.key = key;
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}

function walk(es, a, def) {
  for (const e of [].concat(es || [])) {
    if (!e || typeof e !== 'object') continue;
    if (e.op === 'phase_out') read(e, a, def);
    walk(e.sub, a, def); walk(e.then, a, def); walk(e.else, a, def);
    if (e.modes && e.modes.options) for (const o of e.modes.options) walk(o, a, def);
  }
}
function parse(def) {
  if (!def) return def;
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (a) walk(a.effects, a, def);
  }
  return def;
}
module.exports = { TEF, read, parse, readWords };
