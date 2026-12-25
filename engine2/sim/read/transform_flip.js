'use strict';
// P23: what a "transform / convert / flip / turn face up" instruction says, read once (e.rd on transform_flip effects).
//
//   rd = { form, scope, may, … }
//   form 'transform'  the permanent turns to its other face (701.28; "convert" is the same action, 701.28e)
//        scope: { k: 'self' | 'it' | 'target' | 'each', filter?, n?, any? }      then: 'untap'
//   form 'return'     a card comes (back) onto the battlefield with its back face up (712.14a)
//        from: 'exile' | 'graveyard' | 'moved' (wherever the step before put it), ctl: 'you' | 'owner', tapped,
//        what: 'self' | 'it'
//   form 'flip'       a flip card turns to its other half (710)                  scope self | it
//   form 'face_up' / 'face_down'   a face-down permanent is turned (708)         scope self | it | target
//   form 'daynight'   "it becomes day / night"; day: bool                         (730; daybound is its keyword's)
//   form 'by'         another part's or a keyword's business (prepared, solved, daybound, doors, meld)
//   { unread: '<the words>' }
const lc = s => String(s == null ? '' : s).toLowerCase();
const put = (e, rd) => { Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  // (T326 Showstopping Surprise: "turn it face up if it's face down": the step owns its condition, a face-up one stays as it is)
  if (rd && rd.form === 'face_up' && rd.scope && rd.scope.k === 'aim' && e.condition && /^if it'?s face down\.?$/i.test(String(e.condition.text || '').trim())) try { Object.defineProperty(e, 'rdCond', { value: 'face_down', enumerable: false, writable: true, configurable: true }); } catch (_) {}
  return rd; };

const SELF = "(?:~|this (?:creature|land|artifact|permanent|enchantment|equipment|saga|vehicle|aura|planeswalker|card|battle|siege))";
const RULES = [
  // back onto the battlefield, back face up
  [new RegExp('^(?:exile ' + SELF + ', )?(?:then )?(?:if you do, )?return (' + SELF + '|it|him|her|them) (?:to the battlefield )?(tapped and )?transformed under (your|its owner\'s|his owner\'s|her owner\'s|their owner\'s) control$'),
    (m, c) => ({ form: 'return', from: /^exile /.test(c) ? 'exile' : 'moved', what: /^(it|him|her|them)$/.test(m[1]) ? 'it' : 'self', tapped: !!m[2], ctl: m[3] === 'your' ? 'you' : 'owner' })],
  [new RegExp('^(?:then )?return this card (?:to the battlefield )?(tapped and )?transformed under (your|its owner\'s) control$'), m => ({ form: 'return', from: 'moved', what: 'self', tapped: !!m[1], ctl: m[2] === 'your' ? 'you' : 'owner' })],
  // T66: "Exile this Saga, then return it to the battlefield (front face up)." (a transforming Saga back face's last chapter):
  // a new object, front face up, under its owner's control (712.14, 610.3)
  [new RegExp('^(?:exile (?:' + SELF + '|it), )?(?:then )?return (' + SELF + '|it) to the battlefield \\(front face up\\)$'),
    (m, c) => ({ form: 'return', from: /^exile /.test(c) ? 'exile' : 'moved', what: m[1] === 'it' ? 'it' : 'self', tapped: false, ctl: 'owner', front: true })],
  [/^transformed$/, () => ({ form: 'return', from: 'moved', what: 'it', tapped: false, ctl: 'owner', rider: true })],
  [/^flipped$/, () => ({ form: 'return', from: 'moved', what: 'it', tapped: false, ctl: 'owner', rider: true, flip: true })],   // trip3 (Homura): "return it to the battlefield flipped" (read/reanimate.js flipped: effects.js putBack)
  // e2 (Esper Origins): "exile it, then put it onto the battlefield transformed under its owner's control" (the exile is its own step)
  [new RegExp('^(?:then )?put (' + SELF + '|it) onto the battlefield (tapped and )?transformed under (your|its owner\'s) control$'),
    m => ({ form: 'return', from: 'moved', what: m[1] === 'it' ? 'it' : 'self', tapped: !!m[2], ctl: m[3] === 'your' ? 'you' : 'owner' })],
  // e2 (Aang, at the Crossroads): "transform Aang at the beginning of the next upkeep": a delayed trigger (603.7) about this object
  [new RegExp('^(?:then )?transform ' + SELF + ' at the beginning of the next upkeep$'), () => ({ form: 'transform', may: false, scope: { k: 'self' }, then: null, later: 'upkeep' })],
  // c5 (Ultra Magnus, Tactician; Slicer, High-Speed Antagonist): "convert ~ / it at end of combat": a delayed trigger at the end of this
  // combat about this object ("it": the source of its own trigger)
  [new RegExp('^(?:then )?(?:transform|convert) (?:' + SELF + '|it) at end of combat$'), () => ({ form: 'transform', may: false, scope: { k: 'self' }, then: null, later: 'combat' })],
  // transform / convert
  // c5 (Blaster, Morale Booster): "If ~ has no +1/+1 counters on it, convert it.": "it" is the permanent the condition is about, itself
  [new RegExp('^if ' + SELF + ' has no [a-z+/0-9-]+ counters on it, (?:transform|convert) it$'), () => ({ form: 'transform', may: false, scope: { k: 'self' }, then: null })],
  [new RegExp('^(?:then )?(you may )?(?:transform|convert) (' + SELF + '|it|him|her|that (?:creature|permanent|artifact|land))(?:, then untap it)?$'),
    (m, c) => ({ form: 'transform', may: !!m[1], scope: { k: new RegExp('^' + SELF + '$').test(m[2]) ? 'self' : 'it' }, then: /then untap it$/.test(c) ? 'untap' : null })],
  [/^(?:then )?(you may )?(?:transform|convert) (?:(up to one|any number of|all|each) )?(?:(another|other) )?(target )?([a-z -]+?)( you control)?$/,
    (m, c, e) => (e.target && e.target.object && !e.target.object.or_self ? { form: 'transform', may: !!m[1], scope: { k: m[4] ? 'target' : 'each', filter: e.target.object, n: e.target.n_targets || 1, upTo: m[2] === 'up to one', any: m[2] === 'any number of', other: !!m[3], yours: !!m[6] } } : null)],
  // flip cards (710)
  [new RegExp('^(you may )?flip (' + SELF + '|it|him|her)$'), m => ({ form: 'flip', may: !!m[1], scope: { k: /^(it|him|her)$/.test(m[2]) ? 'it' : 'self' } })],
  // face down / face up (708)
  [/^(you may )?turn (this (?:face-down )?(?:creature|permanent)|it|this) face up$/, m => ({ form: 'face_up', may: !!m[1], scope: { k: m[2] === 'it' ? 'it' : 'self' } })],
  // e2 (Zimone, Mystery Unraveler): "you may turn a permanent you control face up": only a face-down one can be (708.2)
  [/^(you may )?turn (?:(up to one) )?(?:target|a) (?:face-down (attacking )?(creature|permanent)(?: you control)?|(?:()(creature|permanent)) you control) face up$/,   // T41: 'a face-down creature you control' (Ugin's Mastery): the same pick among yours, not a target
  (m, c) => ({ form: 'face_up', may: !!m[1], scope: { k: 'target', attacking: !!m[3], yours: /you control/.test(c), upTo: !!m[2] } })],
  // T326 (Showstopping Surprise): "Choose target creature you control. Turn it face up if it's face down.": the target (any creature
  // of yours; a face-up one stays as it is), the damage after it its (aim_prev); the "if it's face down" is this step's (rdCond)
  // e3 (Break Open): "Turn target face-down creature an opponent controls face up." (708.8; effects.js aim_opp)
  [/^turn target face-down creature an opponent controls face up$/, (m, c, e) => (e.target && e.target.n_targets === 1 ? { form: 'face_up', may: false, scope: { k: 'aim_opp', n: 1 } } : null)],
  [/^choose target (?:creature|permanent) you control\. turn it face up if it'?s face down$/, (m, c, e) => (e.target && e.target.object ? { form: 'face_up', may: false, scope: { k: 'aim', filter: e.target.object, n: 1 } } : null)],
  // T326 day A (Ixidron): "As this creature enters, turn all other nontoken creatures face down." (every player's; 2/2 face-down
  // creatures, 708.2a; a double-faced one can't be, 708.2b)
  [/^turn all other nontoken creatures face down$/, () => ({ form: 'face_down', may: false, scope: { k: 'each', other: true, nontoken: true } })],
  [/^(you may )?turn (this creature|it|this permanent|this enchantment|this artifact|~) face down$/, m => ({ form: 'face_down', may: !!m[1], scope: { k: m[2] === 'it' ? 'it' : 'self' } })],   // (e2 Obscuring Aether: this enchantment)
  // T326: "Turn target creature face down. It's a 2/2 Cyberman artifact creature." (Cyber Conversion): a target turned face down
  // (701.40) with the characteristics the effect gives it (708.2a: those, not the plain 2/2's); it is turned face up only by
  // its own morph / disguise cost (Game#faceUpCost)
  [/^(you may )?turn target (creature|permanent)( an opponent controls| you don't control)? face down\. it's an? (\d+)\/(\d+) ((?:[a-z]+ )*?)(artifact )?creature\.?$/,
    (m, c, e) => (e.target && e.target.object ? { form: 'face_down', may: !!m[1], scope: { k: 'target', filter: e.target.object, n: 1, opp: !!m[3] },
      as: { pt: m[4] + '/' + m[5], subs: m[6].trim() ? m[6].trim().split(' ') : [], artifact: !!m[7] } } : null)],
  // trip3 (Weaver of Lies): "turn any number of target creatures with morph abilities other than this creature face down": targets
  // with morph or megamorph (702.37b), not this one (effects.js face_down 'target', n 'any', morph)
  // e3 (Master of the Veil): "you may turn target creature with a morph ability face down": one such target (effects.js the Weaver form, n 1)
  [/^(you may )?turn target creature with a morph ability face down$/, (m, c, e) => (e.target && e.target.object ? { form: 'face_down', may: !!m[1] || !!e.target.up_to, scope: { k: 'target', filter: { types: ['creature'] }, n: 1, morph: true } } : null)],   // (the data's "you may": up_to)
  [/^turn any number of target creatures with morph abilities other than this creature face down$/, (m, c, e) => (e.target && e.target.object ? { form: 'face_down', may: false, scope: { k: 'target', filter: { types: ['creature'] }, n: 'any', morph: true, other: true } } : null)],
  // T326 (Backslide): "Turn target creature with a morph ability face down." (the same, one target; this creature allowed)
  [/^turn target creature with a morph ability face down$/, (m, c, e) => (e.target && e.target.object ? { form: 'face_down', may: false, scope: { k: 'target', filter: { types: ['creature'] }, n: 1, morph: true, other: false } } : null)],
  // day and night
  [/^(?:it )?becomes? (day|night)$/, m => ({ form: 'daynight', day: m[1] === 'day' })],
];
const BY = [
  [/\b(?:becomes?|is) (?:prepared|unprepared|solved)\b|\bsolve (?:this|the) case\b|\bcase becomes solved\b|\bto solve\b/, 'keyword'],
  [/^daybound$|^nightbound$|\bit becomes (?:day|night) next turn\b/, 'daynight'],
  [/\bunlock\b|\bdoor\b/, 'rooms'],
  [/\bmorph cost\b|\bmegamorph cost\b|\bdisguise cost\b|\bany time for its\b/, 'keyword'],
];

function clauses(text) {
  return String(text || '').replace(/\([^)]*\)/g, ' ').replace(/"[^"]*"/g, ' ').split(/\n+|(?<=[.!])\s+|(?<=:)\s+|,\s+(?=then\b)|\.\s*/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
}
function norm(s, def) {
  let c = lc(s).replace(/[.!]+$/, '').replace(/\s+/g, ' ').trim();
  const nm = def ? lc(def.frontName || def.name).split(' // ')[0] : '', names = [nm, def ? lc(def.name) : ''].filter(Boolean);
  for (const n of names) { c = c.split(n).join('~'); const sh = n.split(/,| the | of /)[0]; if (sh && sh.length > 2 && sh !== n) c = c.replace(new RegExp('\\b' + sh.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g'), '~'); 
    // a legend called by its first name alone ("Transform Henrika.": Henrika Domnathi), the name a word of no other use
    const fw = def && def.isLegendary && /^([a-z][a-z'-]{3,}) [a-z]/.exec(n); if (fw && !/^(?:the|this|that|lord|lady|king|queen|captain|general|sir|elder|great|high|grand)$/.test(fw[1])) c = c.replace(new RegExp('\\b' + fw[1] + '\\b(?!,)', 'g'), '~'); }
  return c;
}
const strip = c => c.replace(/^[^:]*: /, '').replace(/^(?:[ivx]+(?:, [ivx]+)* — )/, '').replace(/^(?:at the beginning of [^,]+|when(?:ever)? [^,]+|if [^,]+), /, '').replace(/^(?:if [^,]+|then if [^,]+), /, '').replace(/^then /, '').trim();

/** The effects of the ability that come before this one (subs included). */
function stepsBefore(a, e) { const flat = []; const walk = es => { for (const x of es || []) { if (!x || typeof x !== 'object') continue; flat.push(x); walk(x.sub); } }; walk(a.effects); const i = flat.indexOf(e); return flat.slice(0, i < 0 ? flat.length : i); }
// the condition text ("if you control four or more artifacts") of the branch effect whose sub holds e, if any
function branchCond(a, e) { let hit = null; const walk = es => { for (const x of es || []) { if (!x || typeof x !== 'object' || hit) continue; if (x.op === 'branch' && (x.sub || []).includes(e) && x.condition && typeof x.condition.text === 'string') hit = lc(x.condition.text).replace(/\.$/, ''); walk(x.sub); } }; walk(a && a.effects); return hit; }
function readOne(e, a, def) {
  const t = (a.text || '').length;
  if (require('./draft').isRule(a)) return { form: 'by', by: 'draft', _t: t };   // e3e415 (Archdemon of Paliano: "… After you draft three cards this way, turn this card face down."): a draft paragraph (read/draft.js)
  const own = norm(e.text || '', def), whole = lc(a.text || '');
  // T326 (Dominating Licid): a Licid's "loses this ability and becomes an Aura enchantment with enchant creature" filed as a transform:
  // read/change_type.js's 'licid' (effects.js transform_flip hands it to change_type's licid)
  { const end = a && a.kind === 'activated' && /^this creature loses this ability and becomes an aura enchantment with enchant creature\.?$/.test(lc(e.text || '').trim()) ? require('./change_type').licidEnd(a) : null;
    if (end) return { form: 'licid', endCost: end, _t: t }; }
  // trip3 (meld, 701.42): "[then] meld them into <name>." after "exile them", with "you both own and control" in the ability: the pair is
  // exiled and melded into one permanent (effects.js transform_flip 'meld', Game#meld); the exile before it is this one's (claimed)
  { const mm = /^(?:then )?meld them into (.+?)\.?$/i.exec(String(e.text || '').trim());
    const pm = mm && /\ban? (creature|artifact|land) named (.+?)(?:, (?:exile them|you may pay)\b| are attacking\b)/i.exec(String(a.text || ''));
    if (mm && pm && /\byou both own and control\b/.test(whole)) {
      walk(a.effects, x => { if (x !== e && x.op === 'exile' && (/^(?:exile them)?$/i.test(String(x.text || '').trim()) || /^if you both own and control\b/i.test(String(x.text || '').trim()))) Object.defineProperty(x, 'rdBy', { value: 'transform_flip', enumerable: false, configurable: true, writable: true }); });
      return { form: 'meld', into: mm[1].trim(), kind: pm[1].toLowerCase(), partner: pm[2].trim(), attacking: /\bare attacking\b/.test(whole), tappedAttacking: /\bit enters tapped and attacking\b/.test(whole), _t: t };
    } }
  if (/^you may turn this creature face down$/.test(own) && /^at the beginning of your upkeep, you may turn this creature face down\.?$/.test(whole.trim())) return { form: 'face_down', upkeepSelf: true, may: /^you may /.test(own), _t: t };   // T326 (Vesuvan Shapeshifter): Game#turnFaceDown
  if (/^this (?:case|~) becomes solved$/.test(own) && def && (def.subtypes || []).includes('Case')) return { form: 'solve', _t: t };   // e2 (the Cases: cards.js's solve record, 719.3b)
  for (const [re, by] of BY) if (re.test(own) || (!own && re.test(whole))) return { form: 'by', by, _t: t };
  // trip3 (Radiant Grace): "When enchanted creature dies, return this card to the battlefield transformed under your control attached to
  // target opponent.": the return (read/reanimate.js attachOpp; effects.js gyReturn 'self') puts it back with its back face up
  if (/^when enchanted creature dies, return this card to the battlefield transformed under your control attached to target opponent\.?$/.test(whole.trim()) && (a.effects || []).some(x => x && x.op === 'return_from_gy')) return { form: 'by', by: 'reanimate', _t: t };
  // T326 (Vengeful Strangler): "return it to the battlefield transformed under your control attached to target …": the return
  // (read/reanimate.js rd.attachedTo 'target') puts the card back with its back face up; nothing of its own
  if (require('./reanimate').dfcAttachTarget(a) && (a.effects || []).some(x => { if (!x || x.op !== 'reanimate') return false; const r = require('./reanimate').readIn(x, a, def); return !!r && r.attachedTo === 'target' && r.transformed; })) return { form: 'by', by: 'reanimate', _t: t };
  // e2 (Ashcloud Phoenix): the bare keyword line "Morph {4}{R}{R}" filed as an activated transform_flip: the keyword's (its own
  // face-up cost, read/keyword.js faceUpKw; Game#faceUpCost)
  { const km = /^(morph|megamorph|disguise) ((?:\{[^}]+\})+)$/i.exec(String(a.text || '').trim().replace(/\.$/, ''));
    if (km && def) { const fu = require('./keyword').faceUpKw(def); if (fu && fu.cost && fu.kind === km[1].toLowerCase() && String(fu.cost).toUpperCase().replace(/\s/g, '') === km[2].toUpperCase()) return { form: 'by', by: 'keyword', _t: t }; } }
  // T39: "This creature enters prepared." filed as a transform_flip holding its reminder (Emeritus of Woe): a prepare card's
  // own designation as it enters (cards.js def.entersPrepared, Game#move; 722.3a)
  if (def && def.prepDef && def.entersPrepared && /^(?:(?:~|this creature) )?enters prepared(?:$|:)/.test(own)) return { form: 'by', by: 'keyword', _t: t };
  // the instruction: the effect's own words, else the clause of the ability that says transform / convert / flip
  const cands = own ? [own] : [];
  for (const s of clauses(a.text)) { const c = norm(s, def); if (/\b(transform(?:ed)?|convert|flip|face up|face down)\b/.test(c)) cands.push(c); }
  for (const c0 of cands) {
    for (const c of [c0, strip(c0), strip(strip(c0))]) for (const [re, fn] of RULES) { const m = re.exec(c); if (m) { const rd = fn(m, c, e); if (rd) { rd._t = t; if (rd.form === 'return' && rd.from === 'moved' && /\bexile (?:~|this [a-z]+), then\b/.test(norm(a.text, def))) rd.from = 'exile'; if (rd.form === 'return' && rd.from === 'exile' && /\bexile (?:~|this [a-z]+), then return (?:it|him|her|~)(?!\w)/.test(norm(a.text, def)) && !stepsBefore(a, e).some(x => x.op === 'exile' || x.op === 'blink')) rd.exileIt = true; if (/\bactivate only once each turn\b/.test(whole)) rd.onceTurn = true; return rd; } } }
  }
  // "…, remove those counters, transform this artifact, and create …": one instruction in a list, said of the card itself
  if (!own || !/\b(transform|convert|flip|face)\b/.test(own)) {
    const hits = [];
    // e2 (Dowsing Device): "Then transform this artifact if you control four or more artifacts.": the trailing "if …" is
    // the condition of the branch this effect sits under (the branch checks it, 608.2c)
    const bc = branchCond(a, e);
    for (const s of clauses(a.text)) { const c = norm(s, def); const re = new RegExp('\\b(you may )?(transform|convert|flip) ' + SELF + '(?=$|,| and | or |\\.' + (bc ? '| ' + bc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\.?$' : '') + ')', 'g'); let m; while ((m = re.exec(c))) hits.push(m); if (/\b(?:transform|convert|flip) (?!~|this )/.test(c.replace(/\btransform(?:ed|s)\b/g, ''))) hits.push(null); }
    // "Then if there are three or more bloodline counters on it, remove those counters and transform it.": "it" is the
    // permanent the counters are on, the one this ability put them on (itself)
    for (const s2 of clauses(a.text)) { const c = norm(s2, def); const mm = /^then if (?:there are [a-z]+ or more [a-z]+ counters on (?:it|~|this [a-z]+)|it has [a-z]+ or more [a-z]+ counters on it), (you may )?remove (?:those counters|all of them|them)(?:,| and) transform it(?:$|,| and )/.exec(c); if (mm && new RegExp('\\bcounter on ' + SELF).test(norm(a.text, def))) return { form: 'transform', may: false, afterMay: !!mm[1], scope: { k: 'self' }, then: null, _t: t }; }
    if (hits.length === 1 && hits[0]) return hits[0][2] === 'flip' ? { form: 'flip', may: !!hits[0][1], scope: { k: 'self' }, _t: t } : { form: 'transform', may: !!hits[0][1], scope: { k: 'self' }, then: null, _t: t };
  }
  // T326 (Azor's Gateway): "…, you gain 5 life, untap ~, and transform it.": "it" is the card the list untapped, itself
  if (!/\btransform (?!it\b)/.test(own)) for (const s2 of clauses(a.text)) { if (/, untap ~,? and transform it$/.test(norm(s2, def))) return { form: 'transform', may: false, scope: { k: 'self' }, then: null, _t: t }; }
  // c5 (Flamewar, Brash Veteran): "Put a +1/+1 counter on ~ and convert it.": "it" is the card the counter went on, itself
  if (!/\b(?:transform|convert) (?!it\b)/.test(own)) for (const s2 of clauses(a.text)) { if (/^put an? \+1\/\+1 counter on ~ and (?:transform|convert) it$/.test(norm(s2, def))) return { form: 'transform', may: false, scope: { k: 'self' }, then: null, _t: t }; }
  // P23c: a "becomes" sentence the card data filed as transform_flip (Liquimetal Coating, Opal Acrolith, Thundersteel
  // Colossus's crew line, Shimmering Mirage): no transform / flip / face words, so it is a type change; read/change_type.js
  // reads it as it reads its own (form 'ct': the change_type reading the handler applies), else it stays unread
  { const words = lc(e.text || a.text || '');
    // the data's spelled-out crew ability (Game#crew does it; read/change_type.js 'crew')
    if (/^crew \d+\b/i.test(String(a.text || '').trim()) && def && def.keywords && def.keywords.has('crew')) return { form: 'ct', ct: { form: 'by', by: 'crew', _t: t }, _t: t };
    if (!/\b(transform(?:s|ed)?|convert(?:s|ed)?|flip(?:s|ped)?|face[- ](?:up|down)|meld)\b/.test(words) && /\b(becomes?|is|are)\b/.test(words)) {
      const sh = Object.assign({}, e, { op: 'change_type' }); delete sh.rd;
      let r = null; try { r = require('./change_type').read(sh, { kind: a.kind || 'activated', text: e.text || a.text || '', effects: [sh], trigger: a.trigger, cost: a.cost }, def); } catch (_) { r = null; }
      if (r && (r.form === 'shape' || (r.form === 'by' && (r.by === 'crew' || r.by === 'station')))) return { form: 'ct', ct: r, _t: t };
    } }
  return { unread: (e.text || a.text || '').slice(0, 120), _t: t };
}

function walk(effs, fn) { for (const e of effs || []) { if (!e) continue; fn(e); walk(e.sub, fn); walk([].concat(e.then || []), fn); walk([].concat(e.else || []), fn); if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o), fn); } }
function readAbility(a, def) { walk(a && a.effects, e => { if (e.op === 'transform_flip' && !(e.rd && e.rd._t === (a.text || '').length)) put(e, readDn(e, a, def)); }); }
function parse(def) {
  for (const d of [def, def && def.backDef].filter(Boolean)) for (const k of ['statics', 'triggers', 'activated', 'replacements', 'loyaltyAbilities', 'manaAbilities', 'gyAbilities', 'handAbilities', 'cmdAbilities']) for (const r of d[k] || []) if (r && r.a) readAbility(r.a, d);
  alsoOnTransform(def);
}
/** An enters trigger that also fires when the permanent transforms into this face ("enters or transforms into ~"). */
function alsoOnTransform(def) {
  for (const d of [def, def && def.backDef].filter(Boolean)) for (const r of d.triggers || []) {
    const tr = r && r.a && r.a.trigger;
    if (tr && tr.event === 'etb' && /^(?:when|whenever) [^,]*\benters or transforms into\b/i.test(String(r.a.text || ''))) Object.defineProperty(tr, 'rdOrTransforms', { value: true, enumerable: false, writable: true, configurable: true });
  }
}
// A49 (Tovolar, Dire Overlord: "it becomes night. Then transform any number of Human Werewolves you control"): the day/night change
// said before the transform is done first (730.2; effects.js transform_flip rd.dnFirst)
function readDn(e, a, def) {
  const rd = readOne(e, a, def);
  const dn = rd && !rd.unread && rd.form !== 'daynight' && /^it becomes (day|night)\. then (?:transform|convert)\b/.exec(lc(e.text || '').trim());
  if (dn) rd.dnFirst = dn[1];
  return rd;
}
function read(e, a, def) { if (!e.rd) put(e, readDn(e, a || { text: e.text || '' }, def)); return e.rd; }

module.exports = { parse, read, of: read, readOne };
