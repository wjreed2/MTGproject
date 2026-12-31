'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// Reader for the part fight (P26b, 10 Dec): who fights whom (701.14), read once when the card is loaded. effects.js OPS.fight
// reads e.rd only:
//
//   who    the creature of the fight's first half:
//          'self'        this creature ("this creature fights", "~ fights", "it fights" on its own trigger or ability)
//          'target_own'  "target [Bear / attacking / …] creature you control fights" (a target of its own, chosen first;
//                        rd.ownWords the words naming it, read by filter.js)
//          'it'          the creature an earlier effect of the ability acted on ("Target creature you control gets +2/+2. It
//                        fights …", "Put a +1/+1 counter on target creature you control. Then that creature fights …",
//                        "Whenever a creature you control enters, you may have it fight …": the event's creature)
//          'attached'    "enchanted creature fights" / "equipped creature fights" (the host)
//          'target_any'  "target creature fights another target creature" (Clash of Titans)
//   vs     the second creature, a target: 'not_yours' ("you don't control"), 'opp' ("an opponent controls"), 'defending'
//          ("defending player controls"), 'other' ("another target creature": anyone's, not the first), 'other_yours'
//          ("another target creature you control"), 'token' ("target creature token"), 'any' ("target creature")
//   upTo   "up to one target creature" (none may be chosen)
//   may    "you may have it fight"
//   mutual 'fight' (each deals damage equal to its power to the other at once, 701.14b) | 'mutual' ("~ deals damage equal
//          to its power to target creature. That creature deals damage equal to its power to ~", Predatory Urge: the same
//          two damage events)
//   unread the words, when not understood (the handler records a gap and does nothing)

const { lc } = require('./clauses');

const SELFW = "(?:this creature|~|it|he|she|they)";
const VS = [
  [/^target creature you don'?t control$/, 'not_yours'],
  [/^target creature an opponent controls$/, 'opp'],
  [/^target creature defending player controls$/, 'defending'],
  [/^target creature the opponent to your left controls$/, 'left_opp'],   // T326 (Barroom Brawl): the next player in turn order (play passes to the left)
  [/^another target creature$/, 'other'],
  [/^(?:one )?other target creature$/, 'other'],
  [/^another target creature you control$/, 'other_yours'],
  [/^target creature token$/, 'token'],
  [/^target creature$/, 'any'],
];

function vsOf(w) {
  let up = false, same = false;
  w = w.replace(/ with the same mana value$/, () => { same = true; return ''; });   // T326 batch 11 (Boxing Ring): the fighter's mana value (effects.js fight)
  if (same) { const v = vsOf(w); return v ? Object.assign(v, { sameMv: true }) : null; }
  // T326 (The Curse of Fenric): "another target creature named Fenric": only a creature with that name now (effects.js fight)
  { const nm = /^((?:up to one )?(?:another|other) target creature) named ([a-z][a-z' -]*)$/.exec(w); if (nm) { const v = vsOf(nm[1]); return v ? Object.assign(v, { vsNamed: nm[2] }) : null; } }
  // T326 (Ulrich, Uncontested Alpha): "target non-Werewolf creature you don't control": that creature type excluded (effects.js fight)
  { const nm = /^(up to one )?target non-([a-z]+) creature\b(.*)$/.exec(w); if (nm && !/^(?:token|legendary|artifact|enchantment|land)$/.test(nm[2])) { const v = vsOf((nm[1] || '') + 'target creature' + nm[3]); return v ? Object.assign(v, { notSub: nm[2] }) : null; } }
  // T326 (Sawblade Slinger): "target Zombie an opponent controls": a creature of that type (effects.js fight vsSub)
  { const nm = /^(up to one )?target ([a-z]+) (an opponent controls|you don'?t control|defending player controls)$/.exec(w); if (nm && !/^(?:creature|token|legendary|artifact|enchantment|land|planeswalker|permanent|nonland|other|another)$/.test(nm[2])) { const v = vsOf((nm[1] || '') + 'target creature ' + nm[3]); return v ? Object.assign(v, { vsSub: nm[2] }) : null; } }
  // c5 (Hunt the Hunter): "target green creature an opponent controls": a creature of that colour now (effects.js fight vsColour)
  { const cm = /^target (white|blue|black|red|green) creature\b(.*)$/.exec(w); if (cm) { const v = vsOf('target creature' + cm[2]); return v ? Object.assign(v, { vsColour: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[cm[1]] }) : null; } }
  w = w.replace(/^up to one /, () => { up = true; return ''; }).replace(/^(?:up to one )?other target/, 'other target');
  if (/^up to one other target creature$/.test(w)) return { vs: 'other', upTo: true };
  for (const [re, k] of VS) if (re.test(w)) return { vs: k, upTo: up };
  return null;
}

// The fight sentence of the ability: its own words, else the ability's one sentence with "fight".
function wordsOf(e, a, def) {
  const nm = lc(def && def.name), short = nm.split(/,| \/\/ /)[0].trim();
  // (whole words only: T326, Prepare // Fight's back face is named Fight, and "fights" is not its name)
  const wre = x => new RegExp('(?<![a-z])' + x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![a-z])', 'g');
  const norm = s => { let t = lc(s); if (nm) t = t.replace(wre(nm), '~'); if (short && short.length > 3) t = t.replace(wre(short), '~'); return t.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim(); };
  const own = norm(e.text).replace(/\.$/, '');
  if (own && /\bfights?\b|\bfight\b/.test(own) && !/^fights\b/.test(own)) return own;
  const ss = norm(a && a.text).split(/(?<=\.)\s+|\n|\s*•\s*/).map(s => s.replace(/\.$/, '').trim())
    .map(s => s.replace(/^[^:"]*?:\s+/, m => (/[{}]|^[+−-]?\d|\b(?:sacrifice|discard|pay|tap|untap|exile|remove)\b/.test(m) ? '' : m)).replace(/^[a-z!' ]+ — /, '').replace(/^[ivx]+(?:, [ivx]+)* — /, ''))
    .filter(s => /\bfights?\b|\bfight\b/.test(s));
  // T99: the fight lives only in a quoted ability the card grants ('creatures you control gain "{1}: This creature fights target
  // creature you don't control."': The Grand Evolution): that ability's own sentence, its cost aside (the granted ability, not
  // the granting one, is what fights; it is read with its own words when it is activated)
  if (!own && ss.length && ss.every(x => /["\u201c]/.test(x))) {
    const outside = norm(a && a.text).replace(/["“][^"”]*["”]/g, ' ');
    const qs = (norm(a && a.text).match(/["“][^"”]*["”]/g) || []).map(q => q.slice(1, -1).replace(/\.$/, '').trim()).filter(q => /\bfights?\b/.test(q));
    if (!/\bfights?\b/.test(outside) && qs.length === 1) { const q = qs[0].replace(/^[^:]*:\s+/, m => (/[{}]/.test(m) ? '' : m)); if (!/[.:]/.test(q)) return q; }
  }
  if (ss.length === 1) return ss[0];
  return own.replace(/^fights\b/, 'it fights');
}

function readWords(s) {
  let m;
  s = s.replace(/^[a-z!' ]+ — /, '').replace(/^(?:when|whenever|at the beginning of)\b.*?, (?=(?:if [^,]*, )?(?:you may have |then )?(?:this creature|~|it|he|she|they|that creature|target|enchanted|equipped|up to)(?!\w))/, '').replace(/^if [^,]*, /, '').replace(/^when you do, /, '').replace(/^then /, '').replace(/^and fights\b/, 'it fights').trim();
  // "X deals damage equal to its power to target creature. That creature deals damage equal to its power to X"
  // (filed whole as one fight by the data: both directions; Predatory Urge, Karplusan Yeti)
  if ((m = /^(this creature|~|enchanted creature) deals damage equal to its power to (another target creature|target creature(?: you don'?t control| an opponent controls)?)\. that creature deals damage equal to its power to (?:this creature|~|that creature|enchanted creature)$/.exec(s))) {
    const v = vsOf(m[2]); if (!v) return null;
    return Object.assign({ who: m[1] === 'enchanted creature' ? 'attached' : 'self', mutual: 'mutual' }, v);
  }
  // T326 (Kraul Harpooner: "choose up to one target creature you don't control with flying. This creature gets +X/+0 …, then you may
  // have this creature fight that creature." filed with the middle elided): the target chosen as the trigger goes on the stack, the
  // fight a may at the end (rd.vsKw: the keyword the target has, effects.js fight)
  if ((m = /^choose (up to one )?target creature (you don'?t control|an opponent controls) with (flying|reach|trample|deathtouch) \.\.\. then you may have (?:this creature|~) fight that creature$/.exec(s)))
    return { who: 'self', mutual: 'fight', may: true, vs: /opponent/.test(m[2]) ? 'opp' : 'not_yours', upTo: !!m[1], vsKw: m[3] };
  let may = false;
  if ((m = /^you may have (.+?) fight (.+)$/.exec(s))) { may = true; s = m[1] + ' fights ' + m[2]; }
  // T326 (Strax, Sontaran Nurse): "Choose a player at random. When you do, ~ fights another target creature that player controls."
  // (the player is chosen as it resolves, then the reflexive trigger's target among that player's creatures: effects.js)
  if (/^choose a player at random\. when you do, (?:~|this creature) fights another target creature that player controls$/.test(s)) return { who: 'self', mutual: 'fight', may: false, vs: 'random_player', upTo: false };
  /* c5c34c (Dissension in the Ranks): "Target blocking creature fights another target blocking creature.": two creatures blocking now,
     anyone's (effects.js fight bothBlocking) */
  if (/^target blocking creature fights another target blocking creature$/.test(s)) return { who: 'target_any', mutual: 'fight', may: false, vs: 'other', upTo: false, bothBlocking: true };
  if (!(m = /^(.+?) fights? (.+)$/.exec(s))) return null;
  const head = m[1], v = vsOf(m[2]);
  if (!v) return null;
  let who = null, ownWords = null;
  if (new RegExp('^' + SELFW + '$').test(head)) who = /^(?:it|he|she|they)$/.test(head) ? 'it' : 'self';
  else if (/^that creature$/.test(head)) who = 'it';
  else if (/^(?:enchanted|equipped) creature$/.test(head)) who = 'attached';
  else if ((m = /^target ((?:[a-z]+ )*?)(?:creature )?you control( with a \+1\/\+1 counter on it)?$/.exec(head))) { who = 'target_own'; ownWords = (m[1] + (m[2] || '')).trim() || null; }
  // T326 day A (Earth Rumble): "up to one target creature you control fights target creature an opponent controls" (none may be chosen: no fight)
  else if ((m = /^up to one target ((?:[a-z]+ )*?)(?:creature )?you control$/.exec(head))) { who = 'target_own'; ownWords = m[1].trim() || null; return Object.assign({ who, mutual: 'fight', may, ownUpTo: true }, ownWords ? { ownWords } : {}, v); }
  // T326 (Tovolar's Packleader): "Another target Wolf or Werewolf you control fights target creature you don't control": not the source
  else if ((m = /^another target ((?:[a-z]+ )*?)(?:creature )?you control$/.exec(head))) { who = 'target_own'; ownWords = m[1].trim() || null; return Object.assign({ who, mutual: 'fight', may, otherOwn: true }, ownWords ? { ownWords } : {}, v); }
  else if (/^target creature$/.test(head) && v.vs === 'other') { who = 'target_any'; }
  // T326 (The Curse of Fenric): "target Mutant fights another target creature …": a creature of that type, anyone's
  else if ((m = /^target ([a-z]+)$/.exec(head)) && v.vs === 'other' && new Set(require('../subtypes.json')).has(m[1])) { who = 'target_any'; ownWords = m[1]; }
  if (!who) return null;
  return Object.assign({ who, mutual: 'fight', may }, ownWords ? { ownWords } : {}, v);
}

// T63: "Choose target creature you control and target creature you don't control. [...] Then those creatures fight each
// other." (Tail Swipe, Blizzard Brawl, Longstalk Brawl, Hog-Monkey Rampage, Malamet Battle Glyph): the two targets named
// in the ability's first sentence are the fight's own target and its second target.
function readThose(s, a) {
  // trip3 (Time to Feed): "Choose target creature an opponent controls. … Target creature you control fights that creature.": the
  // creature chosen first is the fight's second target
  { const tm = /^target ((?:[a-z]+ )*?)creature you control fights that creature$/.exec(s), cm = /^choose (target creature (?:you don'?t control|an opponent controls))\./.exec(lc(a && a.text));
    if (tm && cm) { const v = vsOf(cm[1]); if (v) return Object.assign({ who: 'target_own', mutual: 'fight', may: false }, tm[1].trim() ? { ownWords: tm[1].trim() } : {}, v); } }
  if (!/^(?:then )?(?:those|the chosen) creatures fight each other$/.test(s)) return null;   // (T326: "the chosen creatures", Duel for Dominance)
  // e2 (Arena): "Tap target creature you control and target creature of an opponent's choice they control. Those creatures fight
  // each other.": you choose an opponent, that player chooses the second target among their creatures; the fight taps both (the taps
  // are read as the fight's, read/tap.js)
  if (/^tap target creature you control and target creature of an opponent's choice they control\. those creatures fight each other\.$/.test(lc(a && a.text).replace(/^\{[^:]*: /, ''))) return { who: 'target_own', mutual: 'fight', may: false, those: true, vs: 'opp_choice', tapBoth: true, upTo: false };
  // T326 (Rivals' Duel): "Choose two target creatures that share no creature types. Those creatures fight each other.": any two
  // creatures, the second sharing no creature type with the first (effects.js fight rd.noShare)
  if (/^choose two target creatures that share no creature types\. those creatures fight each other\.?/.test(lc(a && a.text))) return { who: 'target_any', vs: 'other', mutual: 'fight', may: false, noShare: true, upTo: false };
  const m = /^choose target ((?:[a-z]+ )*?)creature you control and (target creature (?:you don'?t control|an opponent controls))\./.exec(lc(a && a.text).replace(MN.HEAD, MN.cut));   // (T326: an ability word first, "Coven — ")
  if (!m) return null;
  // the other effects must be ones that are known to act on the fight's own target as "the creature you control" (pump,
  // grant_keyword: rows in fight.json); a put_counter there (Hog-Monkey Rampage: "if it has power 4 or greater") did nothing,
  // so the fight stays unread for those
  const okOp = x => x && (x.op === 'fight' || ((x.op === 'pump' || x.op === 'grant_keyword' || x.op === 'put_counter') && x.target && (x.target.who === 'you' || (x.target.object && x.target.object.controller === 'you')))
    || (x.op === 'branch' && (x.sub || []).length && x.sub.every(okOp)));
  if (!(a.effects || []).every(okOp)) return null;
  const v = vsOf(m[2]); if (!v) return null;
  return Object.assign({ who: 'target_own', mutual: 'fight', may: false, those: true }, m[1].trim() ? { ownWords: m[1].trim() } : {}, v);
}

function read(e, a, def) {
  if (!e || e.op !== 'fight') return null;
  const s = wordsOf(e, a, def);
  const key = s + '|' + ((def && def.name) || '');
  if (e.rd && e.rd.key === key) return e.rd;
  /* c5c34c (T'Pring, Never Parted): "choose another target creature you control and target creature an opponent controls. You may have the
     chosen creatures fight each other. Whenever a creature that fought this way dies this turn, you draw a card.": the fight with its second
     target (vs 'opp'), optional; each fighter that dies this turn draws a card (effects.js fight rd.diesDraw); the data's second fight and
     the draw are its words */
  if (/^choose another target creature you control and target creature an opponent controls\. you may have the chosen creatures fight each other$/.test(lc(s || '').trim().replace(/\.$/, '')) && /\bwhenever a creature that fought this way dies this turn, you draw a card\.?$/.test(lc(a && a.text).trim())) {
    for (const x of (a.effects || [])) if (x && x !== e && (x.op === 'fight' || (x.op === 'draw' && x.condition && /^whenever a creature that fought this way dies this turn$/i.test(String(x.condition.text || '').trim())))) try { Object.defineProperty(x, 'rdBy', { value: 'fight', enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ }
    const rd = { who: 'target_own', mutual: 'fight', may: true, otherOwn: true, vs: 'opp', upTo: false, diesDraw: true, key }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  // T175: "Each of those tokens fights a different one of those creatures" (Ezuri's Predation): read/repeat_for_each.js
  // 'token_fight_each' makes the tokens and the fights (OPS.repeat_for_each); this fight is never run on its own
  // T326 batch K (Grim Contest): "Choose target creature you control and target creature an opponent controls. Each of those creatures
  // deals damage equal to its toughness to the other.": the fight's two damage events with toughness (effects.js fight rd.stat; not
  // a fight by name, 701.14: nothing that hears a fight hears it)
  // T326 (Hans Eriksson; cards.js thisWayFight): "When you do, it fights ~": the creature just put onto the battlefield fights this one
  // (no target: effects.js fight vs 'self')
  if (/^it fights ~$/.test(lc(s || '').trim()) && e.condition && /^when you do$/i.test(String(e.condition.text || '').trim())) { const rd = { who: 'it', vs: 'self', mutual: 'fight', may: false, key }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  // e3 (Skophos Maze-Warden): "Whenever another creature becomes the target of …, you may have this creature fight that creature.": the
  // event's creature (no target: effects.js fight vs 'evt')
  if (/^you may have (?:this creature|~) fight that creature$/.test(lc(s || '').trim()) && a && a.trigger && a.trigger.event === 'becomes_target' && /^whenever another creature becomes the target of /i.test(String(a.text || '').trim())) { const rd = { who: 'self', vs: 'evt', mutual: 'fight', may: true, key }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  // trip3 (Grothama, All-Devouring): 'Other creatures have "Whenever this creature attacks, you may have it fight <Grothama>."': the
  // holder fights the creature that grants the ability (no target: effects.js fight vs 'grantor', ctx.grantor)
  if (e.target && e.target.object && /\bfight the granting creature$/.test(lc(e.target.object.text || '')) && /^(?:whenever this creature attacks, )?you may have it fight [^.]+$/.test(lc(s || '').trim())) { const rd = { who: 'self', vs: 'grantor', mutual: 'fight', may: true, key }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  // c5 (Cyclops Gladiator): "Whenever this creature attacks, you may have it deal damage equal to its power to target creature defending
  // player controls. If you do, that creature deals damage equal to its power to this creature.": each deals damage equal to its power
  // to the other (no fight by name, 701.14; effects.js fight mutual 'mutual'), optional
  if (/^you may have it deal damage equal to its power to target creature defending player controls\. if you do, that creature deals damage equal to its power to this creature\.?$/.test(lc(s || '').trim()) && a && a.trigger && a.trigger.event === 'attack') { const rd = { who: 'self', vs: 'defending', upTo: false, mutual: 'mutual', may: true, stat: 'power', key }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  // c5 (Scab-Clan Giant): "When this creature enters, it fights target creature an opponent controls chosen at random.": the target is
  // picked at random among the legal ones (effects.js fight rd.random)
  if (/^when this creature enters, it fights target creature an opponent controls chosen at random\.?$/.test(lc(s || '').trim()) && a && a.trigger && a.trigger.event === 'etb') { const rd = Object.assign(readWords('it fights target creature an opponent controls'), { random: true, key }); Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  const gc = /^choose target creature you control and (target creature (?:you don'?t control|an opponent controls))\. each of those creatures deals damage equal to its (toughness|power) to the other\.?$/.exec(lc(s || '').trim());
  const gcA = !e.text && /^choose target creature you control and target creature (?:you don'?t control|an opponent controls)\. each of those creatures deals damage equal to its (?:toughness|power) to the other\.?$/.test(lc(a && a.text).trim());
  const rd = gcA ? { form: 'by', by: 'fight' } : gc && vsOf(gc[1]) ? Object.assign({ who: 'target_own', mutual: 'mutual', may: false, stat: gc[2] }, vsOf(gc[1])) : /^each of those tokens fights a different one of those creatures$/.test(s || '') ? { form: 'by', by: 'repeat_for_each' } : (s && (readWords(s) || readThose(s, a))) || { unread: s || lc(a && a.text) || '(no words)' };
  rd.key = key;
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}

function parse(def) {
  if (!def) return def;
  const { listOf } = require('./clauses');
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    const L = listOf(a.effects, []);
    for (const e of L) if (e.op === 'fight') {
      const rd = read(e, a, def);
      // T128: "… fights up to one target creature an opponent controls. If that creature would die this turn, exile it instead."
      // (Mawloc): the fight marks its target (o.exileIfDies), as a damage spell does (read/damage.js dieExile)
      if (rd && !rd.unread && Array.isArray(a.effects)) { const RD = require('./damage'), nx = RD.dieExileNext(a.effects, a.effects.indexOf(e)); if (RD.isDieExile(nx)) { rd.dieExile = true; nx.rdBy = 'fight'; } }
      // T86: the effects before a "those creatures" fight act on the creature you control that the fight names as its own
      // target (one target, chosen once: effects.js runList follows e.fightOwn to the fight's own pick)
      if (rd && rd.those) { const stamp = x => { if (!x || x === e) return; if (x.op === 'branch') (x.sub || []).forEach(stamp); Object.defineProperty(x, 'fightOwn', { value: e, enumerable: false, writable: true, configurable: true }); };
        listOf(a.effects, []).forEach(stamp); }
      // T326 (Savage Punch): "Ferocious — The creature you control gets +2/+2 until end of turn before it fights if …": the effect before
      // a "target creature you control fights …" fight is on that fight's own target (no target of its own)
      if (rd && rd.who === 'target_own' && !rd.those && Array.isArray(a.effects)) { const i = a.effects.indexOf(e);
        for (const x of a.effects.slice(0, Math.max(0, i))) if (x && /^the creature you control gets [+-]\d+\/[+-]\d+ until end of turn before it fights\b/i.test(String(x.text || '').trim())) {
          const stamp = y => { if (!y || y === e) return; if (y.op === 'branch') (y.sub || []).forEach(stamp); else { Object.defineProperty(y, 'fightOwn', { value: e, enumerable: false, writable: true, configurable: true }); if (y.target && y.target.n_targets) y.target = Object.assign({}, y.target, { n_targets: undefined, object: Object.assign({}, y.target.object, { text: 'the creature you control' }) }); } };   // (one target: the fight's own)
          stamp(x); } }
    }
  }
  return def;
}
module.exports = { read, parse, readWords, wordsOf };
