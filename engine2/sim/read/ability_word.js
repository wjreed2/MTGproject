'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// P53 ability words (207.2c: an ability word has no rules meaning). The card data lists them as keywords (threshold,
// delirium, raid, …), so the lock gives each card the part keyword:<word>. What the word names is always one of three
// things another reader already reads: a CONDITION (read/branch.js: "if there are seven or more cards in your graveyard",
// "if you attacked this turn", "as long as you control three or more artifacts"), a TRIGGER head (read/trigger_<event>.js:
// heroic's "whenever you cast a spell that targets ~"), or an AMOUNT / keyword action (domain's "basic land types among
// lands you control", filter.js quantity; connive, read/draw.js form 'connive'). This reader never uses the word itself as a
// shortcut: it finds the printed lines under the word and checks that every condition, head and amount in them is read by
// its own reader. A line with words none of them reads is unread: the lock gives the card words:keyword:<word> (partsOf),
// and the card is never verified by keyword:<word>.
//
//   unreadLines(def, word) -> null (every line under the word is read) | '<the first line, or the words, not read>'
const RB = require('./branch');
const WORDS = ['threshold', 'delirium', 'domain', 'raid', 'heroic', 'connive', 'metalcraft', 'morbid', 'ferocious', 'spell mastery', 'revolt', 'hellbent', 'coven', 'constellation', 'magecraft', 'enrage', 'corrupted', 'battalion', 'alliance',
  // P53c
  'converge', 'strive', 'adamant', 'descend', 'eerie', 'void', 'inspired',
  // P53d (channel and imprint: the data lists them as keywords; each is an ability word naming an activated ability from the
  // hand / a trigger or activated ability, read by its own reader)
  'channel', 'imprint', 'formidable', 'rally', 'lieutenant', 'undergrowth', 'survival',
  // K5 strange new worlds (207.2c): the amount 'the number of differently named lands you control' (filter.js quantity)
  'strange new worlds',
  // K5 seek out (207.2c): "Seek out — Whenever you draw your second card each turn, …" (read/trigger_draw.js nth). The data also
  // names 'seek' on these cards (not the Alchemy keyword action): read as the same lines. jump (207.2c): "Jump — During your
  // turn, ~ has flying." (a static grant read by grant_keyword); the data also names 'jump' on every jump-start card: the
  // printed "Jump-start" line, read by read/keyword.js.
  'seek out', 'seek', 'jump',
  // K8
  'infusion', 'vivid', 'repartee', 'celebration', 'opus', 'kinship', 'flurry', 'cohort', 'addendum', 'pack tactics', 'fateful hour', 'valiant', 'renew',
  // POOLB: grandeur (an activated ability with the cost 'Discard another card named ~', read/activated.js discard_named), fathomless
  // descent (the amount 'the number of permanent cards in your graveyard'), paradox ('whenever you cast a spell from anywhere other
  // than your hand', trigger_cast_spell; or that count as an amount), eminence, chroma (filter.js quantity: mana symbols of a colour)
  'grandeur', 'fathomless descent', 'paradox', 'eminence', 'chroma',
  // POOLA: parley (reveal + 'for each nonland card revealed this way' + each player draws), radiance ('target X and each other X
  // that shares a color with it'): no condition of their own; the lines' effects are read by their own readers
  'parley', 'radiance',
  // POOLA: disappear (condition 'if a permanent left the battlefield under your control this turn'), battlefront (amount 'the
  // number of opponents you attacked this turn')
  'disappear', 'battlefront',
  // POOLA: join forces (Game#joinForces: each player in turn order may pay; X = 'the total amount of mana paid this way')
  'join forces'];
// P53b: the trigger words. Each names a trigger head its event's reader reads (read/trigger_<event>.js read(rec, def)):
// constellation "whenever an enchantment you control enters" and alliance "whenever another creature you control enters"
// (trigger_etb), magecraft "whenever you cast or copy an instant or sorcery spell" (trigger_cast_spell), enrage "whenever
// this creature is dealt damage" (trigger_damage), battalion "whenever this and at least two other creatures attack"
// (trigger_attack). The line's trigger record must exist, be filed under that event and be read by that reader.
// P53d rally "whenever this creature or another Ally you control enters" (trigger_etb); survival "at the beginning of your
// second main phase, if this creature is tapped" (trigger_main_phase).
// K8: repartee / opus / flurry 'whenever you cast …' (trigger_cast_spell), valiant 'whenever this creature becomes the target …'
// (trigger_becomes_target), pack tactics 'whenever this creature attacks, if …' (trigger_attack), kinship 'at the beginning of your upkeep' (trigger_upkeep)
const TRIG = { paradox: ['cast_spell'], 'seek out': ['draw'], repartee: ['cast_spell'], opus: ['cast_spell'], flurry: ['cast_spell'], valiant: ['becomes_target'], 'pack tactics': ['attack'], kinship: ['upkeep'], rally: ['etb'], survival: ['main_phase', 'turn_begins'], inspired: ['becomes_untapped'], eerie: ['etb'], constellation: ['etb'], magecraft: ['cast_spell'], enrage: ['dealt_damage'], battalion: ['attack'], alliance: ['etb'] };
const lc = s => String(s == null ? '' : s).toLowerCase();
const linesOf = def => String((def.faceText || '') + '\n' + (def.text || '')).replace(/\([^)]*\)/g, ' ').split('\n').map(l => l.trim()).filter(Boolean);
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The printed lines a word stands for: "<Word> — …" lines; connive: every line that connives; domain: also the lines that
 * count basic land types (the word is often not printed: Leyline Binding, Gaea's Might). */
function linesUnder(def, word) {
  const head = new RegExp('^' + esc(word) + '(?: \\d+)? — ', 'i');   // P53c: "Descend 4 — "
  if (word === 'seek') return linesUnder(def, 'seek out');
  if (word === 'jump') { const j = linesOf(def).filter(l => head.test(l)); return j.length ? j : linesOf(def).filter(l => /^jump-start$/i.test(l)); }
  return linesOf(def).filter(l => head.test(l) || (word === 'connive' && /\bconniv/i.test(l)) || (word === 'domain' && /\bbasic land types? among lands you control\b/i.test(l)));
}
// Every condition clause: "if …", "as long as …", "unless …", "Activate only if …" up to the next comma / full stop.
const COND = /\b(activate only if|as long as|if|unless) ((?:(?!\bif\b)[^,.;])+)/gi;
// Amounts the words name: "for each basic land type among lands you control", "the number of basic land types among …".
// P53c: converge's amount as filter.js quantity counts it ("for each colour" / "the number of colours" of mana spent to cast it /
// this spell); strive's cost as Game striveCost reads it.
const CONVERGE = /\b(?:for each|the number of) colou?rs? of mana spent to cast (?:it|that spell|this spell)\b/i;
const STRIVE = /costs? (?:\{[^}]+\})+ more to cast for each target beyond the first/i;
const STRIVE_OPS = new Set(['destroy', 'exile', 'bounce', 'tuck', 'put_counter', 'gain_control', 'restriction']);   // (T326 Blinding Flare: restriction, effects.js restrictionTargets)   // (T326 batch K: gain_control, Harness by Force)
const AWB = require('./trigger_gains_ability_word_bonus');
const RA = require('./activated');
const UNDERGROWTH = /\b(?:the number of|for each) creature cards? in your graveyard\b/i;
// The record of one printed line (its first 40 letters, ability word and punctuation aside) in the def's lists.
const keyOf = s => lc(s).replace(MN.HEAD, MN.cut).replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 40);
function recOf(def, line, kinds) {
  const k = keyOf(line); if (!k) return null;
  for (const kind of kinds) for (const r of def[kind] || []) if (r && r.a && keyOf(r.a.text) === k) return { kind, r };
  return null;
}
const DOMAIN = /\bbasic land types? among lands you control\b/i;
const SNW = /\bthe number of differently named lands you control\b/i;   // K5

/** Is this one line under `word` read? null (read) or the words not read. */
const destroysIfMv = (def, n) => { const walk = es => (es || []).some(e => e && (e.op === 'destroy' && e.rd && e.rd.ifMv && e.rd.ifMv.n === n && !e.rd.unread || walk([].concat(e.sub || [], e.then || [], e.else || []))));
  return (def.abilities || []).some(a => a && walk(a.effects)); };
/** T326: an effect of the card whose condition is these words and that another reader took whole (e.rdBy). */
// (e2: or a condition the effect's own reading took, rd.condRead: Shadow the Hedgehog's spell_kw artifactMana)
function condOwned(def, t) {
  const want = lc(t).replace(/[.\s]+$/, '').trim();
  const walk = l => (l || []).some(e => e && ((e.condition && (e.rdBy || (e.rd && e.rd.condRead)) && lc(String(e.condition.text || '')).replace(/[.\s]+$/, '').trim() === want) || walk(e.sub) || walk(e.modes && e.modes.options)));
  for (const d of [def, def && def.backDef].filter(Boolean)) for (const a of d.abilities || []) if (a && walk(a.effects)) return true;
  return false;
}
function lineUnread(def, word, line) {
  if (word === 'radiance') return require('./radiance').unread(def);   // POOLA
  // POOLA battlefront: the amount is read (filter.js quantity: Game#attackedByTurn); a target COUNT of X ("up to X target
  // creatures, where X is …", Martok: a filter gap in play) and a mana ability's amount (The Beacon of Kahless) are not
  // (t326 Galvanizing Tenor: "goad up to X target creatures, where X is the number of opponents you attacked this turn" is read/goad.js's, read)
  if (word === 'battlefront' && /\bgoad up to x target creatures, where x is the number of opponents you attacked this turn\.?$/i.test(line)) return null;
  // (e3e415: two forms are read: Martok's "put a +1/+1 counter on each of up to X target creatures you control, where X is …" (read/put_counter.js
  // targets_x) and The Beacon of Kahless's "{T}: Choose a color. Add an amount of mana of that color equal to …" (the mana ability's amount))
  const bfRead = /\bput an? [a-z0-9+/-]+ counter on each of up to x target creatures you control, where x is the number of opponents you attacked this turn\.?$/i.test(line) || /:\s*choose a colou?r\. add an amount of mana of that colou?r equal to the number of opponents you attacked this turn\.?$/i.test(line);
  if (word === 'battlefront' && !bfRead && (/\bup to x target\b/i.test(line) || /:\s*(?:choose a colou?r\. )?add\b/i.test(line))) return 'battlefront: ' + line.slice(0, 80);
  if (word === 'seek') return lineUnread(def, 'seek out', line);
  if (word === 'jump') {
    if (/^jump-start$/i.test(line)) return require('./keyword').kw(def, 'jump-start') ? null : 'jump-start unread';
    const r = recOf(def, line, ['statics']);
    if (!r) return 'jump: no static for: ' + line.slice(0, 80);
    if (!(r.r.a.effects || []).length || (r.r.a.effects || []).some(e => !e || e.op !== 'grant_keyword' || !e.rd || e.rd.unread)) return 'jump: ' + line.slice(0, 80);
  }
  const body = line.replace(new RegExp('^' + esc(word) + '(?: \\d+)? — ', 'i'), '');
  const nm = def && def.name ? String(def.name).split(' // ')[0].split(',')[0].trim() : '';
  const nameRe = nm.length >= 3 ? new RegExp('\\b' + esc(nm) + '\\b', 'gi') : null;   // the card's own name is ~ (a name shorter than 3 is no name: P31c)
  // conditions: each read by the branch part (an "unless … pays" punisher is a cost, not a condition: read by its effect's part)
  for (const m of body.matchAll(COND)) {
    const kind = lc(m[1]), words = m[2].trim();
    if (kind === 'unless' && /\bpays?\b/i.test(words)) continue;
    if (/^(?:you do|they do|a player does|you don'?t|they don'?t|able)$/i.test(words)) continue;   // flow of the effect / "attacks each combat if able": not the word's condition
    // T101: "destroy that creature if it has mana value 4 or less instead" (Fatal Push): the destroy's own limit, checked as it
    // resolves (read/destroy.js rd.ifMv), not a condition of the line
    { const mv = kind === 'if' && /^it has mana value (\d+) or less(?: instead)?$/i.exec(words);
      if (mv && destroysIfMv(def, +mv[1])) continue; }
    if (/\bwould\b/i.test(words)) continue;   // "if this permanent would leave the battlefield": a replacement's event (read/replacement.js)
    // e2 (Springheart Nantuko): "you may pay {1}{G} if this permanent is attached to a creature you control. If you do, …": the
    // may-pay's own gate (effects.js MAY_PAY m[3]; read/copy_permanent.js 'enchanted'), not a branch's condition
    if (kind === 'if' && /^this permanent is attached to a creature you control$/i.test(words) && /\bmay pay (?:\{[^}]+\})+ if this permanent is attached to a creature you control\. if you do\b/i.test(body)) continue;
    // T326 (Vislor Turlough: "If you do, it's goaded for as long as they control it"): the goad's own duration (read/goad.js
    // whileCtl), not a condition of the line
    if (kind === 'as long as' && /^they control it$/i.test(words) && /\bit'?s goaded for as long as they control it\b/i.test(body)
      && [def].concat(def.backDef || []).some(d => (d.triggers || []).concat(d.statics || [], d.activated || []).some(r => r && r.a && (r.a.effects || []).some(e => e && e.op === 'goad' && e.rd && !e.rd.unread && e.rd.whileCtl)))) continue;
    // c5c34c (Chief Montgomery Scott): "It enters with X additional +1/+1 counters on it if it's a creature and X additional charge counters
    // on it if it's a Spacecraft": each counter step's own condition (the data's put_counter conditions, read by the branch part)
    if (kind === 'if' && /^it'?s a creature and x additional charge counters on it$/i.test(words) && /\bit enters with x additional \+1\/\+1 counters on it if it'?s a creature and x additional charge counters on it if it'?s a spacecraft\b/i.test(body)) continue;
    // T97: "You may play that card for as long as it remains exiled" (Valakut Exploration): a play permission's duration, read by
    // read/play_from_zone.js (rd.dur 'exiled'), not a condition
    if (kind === 'as long as' && /^(?:it|they|that card|those cards) remains? exiled$/i.test(words) && /\b(?:play|cast) (?:it|them|that card|those cards|the chosen cards) for as long as\b/i.test(body)) continue;   // (e3 Ensign Pavel Chekov: "the chosen cards")
    // T326 (The Wondrous Wasp: "Wasp's Sting — When ~ enters, tap up to one target creature. It loses all abilities for as long as ~
    // remains on the battlefield."): the loss's own duration, read with it (read/restriction.js loses_abilities), not a condition
    if (kind === 'as long as' && /\bloses all abilities for as long as\b/i.test(body) && (/^this creature remains on the battlefield$/i.test(words) || (nameRe && new RegExp('^' + esc(nm) + ' remains on the battlefield$', 'i').test(words)))) {
      const own = []; const walk = es => { for (const e of es || []) { if (!e) continue; if (e.op === 'restriction' && e.restriction_kind === 'loses_abilities' && /\bfor as long as\b/i.test(String(e.text || ''))) own.push(e); for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k])); } };
      for (const a of def.abilities || []) walk(a && a.effects);
      if (own.length && own.every(e => e.rd && !e.rd.unread)) continue;
    }
    // T326 (Zygon Infiltrator: "Body-print — … This creature becomes a copy of that creature for as long as that creature remains
    // tapped."): the copy's own duration (read/copy_permanent.js until 'tapped'), not a condition
    if (kind === 'as long as' && /^that creature remains tapped$/i.test(words) && /\bbecomes a copy of that creature for as long as that creature remains tapped\b/i.test(body)) {
      const own = []; for (const a of def.abilities || []) for (const e of (a && a.effects) || []) if (e && e.op === 'clone' && /\bfor as long as that creature remains tapped\b/i.test(String(e.text || ''))) own.push([e, a]);
      if (own.length && own.every(([e]) => { if (!e.rd) require('./copy_permanent').parse(def); const rd = e.rd; return rd && !rd.unread && rd.until === 'tapped'; })) continue;
    }
    // T326 (Clara Oswald: "Impossible Girl — If ~ is your commander, choose a color before the game begins. ~ is the chosen color."):
    // the pregame choice's own gate (read/choose.js pregame_colour: only a commander is offered it, Game#openingHandActions)
    if (kind === 'if' && nameRe && new RegExp('^' + esc(nm) + ' is your commander$', 'i').test(words) && (def.statics || []).some(r => r && r.a && (r.a.effects || []).some(e => e && e.op === 'choose' && (e.rd || require('./choose').read(e, r.a, def) || {}).form === 'pregame_colour'))) continue;
    let t = (kind === 'activate only if' ? 'if' : kind) + ' ' + words.replace(/ and only (?:once\b.*|as a sorcery|during your turn)$/i, '');
    if (nameRe) t = t.replace(nameRe, 'this creature');
    // T326 (Biophagus: "Genomic Enhancement — {T}: Add one mana of any color. If this mana is spent to cast a creature spell, …"):
    // a condition another reader took as its own (e.rdBy: read/add_mana.js's rider on the mana's spell), not a branch's
    if (condOwned(def, t)) continue;
    // e2 (Galactus: "Insatiable Hunger — ~ attacks … each combat if able unless you control a creature named …"): the line is a
    // card-level rule read/restriction.js reads whole, its "unless" with it (cardRead's when): not a branch's condition
    if (/^if able unless /i.test(t) && (def.restrictions || []).some(r => r && normKey(String(r.text || '').replace(new RegExp('^' + esc(word) + ' — ', 'i'), '')) === normKey(body) && (() => { const rd = require('./restriction').cardRead(r, def); return !!(rd && !rd.unread && rd.must && rd.must.when); })())) continue;
    // c5c34c (Ultra Magnus, Armored Carrier): "attacking creatures you control gain …. If those creatures have total power 8 or greater":
    // those are the attacking creatures you control (cards.js puts those words in the data's condition)
    if (/^if those creatures have total power \d+ or greater$/i.test(t) && /\battacking creatures you control gain [^.]*\. if those creatures have total power \d+ or greater\b/i.test(body)) t = t.replace(/^if those creatures/i, 'if attacking creatures you control');
    if (!RB.isRead({ text: t })) return t;
  }
  // K8b: "… instead <step>, then <step>" (Precognitive Perception's "instead scry 3, then draw three cards"): the data's branch
  // must hold both steps, or the card does only part of it (scry after the plain draw, no second draw)
  if (/\binstead\b[^.]*,? then\b/i.test(body)) {
    const br = [];
    const walk = es => { for (const e of es || []) { if (!e) continue; if (e.op === 'branch' && lc(e.text || '').includes(lc(body).slice(0, 30))) br.push(e); for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k])); } };
    for (const a of def.abilities || []) walk(a && a.effects);
    // (T183: "instead search your library for any card, put it into your hand, then shuffle" (Demonic Counsel): the shuffle is the
    // search's own last step (read/search_library.js rd.shuffle), not a second step)
    const searchShuffle = e => { const s = [].concat(e.sub || []); return s.length === 1 && s[0] && s[0].op === 'search_library' && s[0].rd && s[0].rd.shuffle === true && !s[0].rd.unread; };
    if (br.length && /\binstead\b[^.]*,? then shuffle\.?$/i.test(body.trim()) && !/\binstead\b[^.]*,? then (?!shuffle\.?$)/i.test(body.trim()) && br.every(searchShuffle)) { /* one step */ }
    // (T326: a restated first step, read/branch.js insteadOf false: the effect before the branch is that step, Cleansing Meditation)
    // (T326: the one step's reader runs the effect before the branch after it, read/scry.js thenPrev: Precognitive Perception)
    else if (br.length && br.every(e => { const s = [].concat(e.sub || []); if (s.length !== 1 || !s[0] || (s[0].op !== 'scry' && s[0].op !== 'surveil')) return false; const ab = (def.abilities || []).find(a => a && (a.effects || []).includes(e)); let r = s[0].rd; if (!r && ab) { try { r = require('./scry').read(s[0], ab, def); } catch (_) { r = null; } } return !!(r && r.thenPrev); })) { /* both steps */ }
    else if (br.length && br.every(e => [].concat(e.sub || []).length < 2) && !br.every(e => RB.insteadOf(e) === false)) return 'instead … then: a step missing in the data: ' + body.slice(0, 80);
  }
  // heroic: "Whenever you cast a spell that targets ~": the cast trigger's (or the becomes-target trigger's) head reader
  if (word === 'heroic') {
    const rec = (def.triggers || []).find(r => lc(r.a.text).replace(/^heroic — /, '') === lc(body) || lc(body).startsWith(lc(r.a.text).replace(/^heroic — /, '').slice(0, 40)));
    if (!rec) return 'no trigger for: ' + body.slice(0, 80);
    const ev = rec.a.trigger && rec.a.trigger.event;
    if (ev === 'cast_spell') { const rd = require('./trigger_cast_spell').read(rec, def); if (rd.unread || !rd.targets || rd.targets.k !== 'self') return 'heroic head: ' + body.slice(0, 80); }
    else if (ev === 'becomes_target') { const rd = require('./trigger_becomes_target').read(rec, def); if (rd.unread || !rd.cast) return 'heroic head: ' + body.slice(0, 80); }
    else return 'heroic filed as ' + ev + ': ' + body.slice(0, 80);
  }
  // (T222: paradox on an instant or sorcery labels the spell's own effect, its amount the cast-log count (read/amount.js castLog,
  // checked by the lock's amount check): no trigger to find)
  if (TRIG[word] && !(word === 'paradox' && !/^when(?:ever)?\b/i.test(body) && /\bfrom anywhere other than your hand\b/i.test(body))) {
    const key = lc(body).replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 40);
    const rec = (def.triggers || []).find(r => { const t = lc(r.a.text).replace(new RegExp('^' + esc(word) + ' — '), '').replace(/[^a-z0-9]+/g, ' ').trim(); return t && (t.slice(0, 40) === key || (nameRe && t.slice(0, 30) === lc(body.replace(nameRe, 'this creature')).replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 30))); });
    if (!rec) return 'no trigger for: ' + body.slice(0, 80);
    const ev = rec.a.trigger && rec.a.trigger.event;
    if (!TRIG[word].includes(ev)) return word + ' filed as ' + ev + ': ' + body.slice(0, 80);
    const rd = require('./trigger_' + ev).read(rec, def);
    if (rd && rd.unread) return word + ' head: ' + String(rd.unread).slice(0, 80);
  }
  // connive (701.50): every effect of the card that connives is read by the draw part as form 'connive'
  if (word === 'connive' && /\bconnives?\b/i.test(body)) {
    if (/^whenever [^,]*\bconnives\b/i.test(body)) {   // T227: "whenever a creature you control connives" is the connives event (read/trigger_connives.js)
      const TC = require('./trigger_connives'), k = lc(body).replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 30);
      const rec = (def.triggers || []).find(r => r.a && r.a.trigger && r.a.trigger.event === 'connives' && lc(r.a.text).replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 30) === k);
      if (!rec) return 'a connives trigger: ' + body.slice(0, 80);
      const rd = TC.read(rec, def); return rd.unread ? 'connives head: ' + String(rd.unread).slice(0, 80) : null;
    }
    const effs = [];
    const walk = es => { for (const e of es || []) { if (!e) continue; effs.push(e); for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k])); if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk([].concat(o)); } };
    for (const a of def.abilities || []) walk(a && a.effects);
    const cs = effs.filter(e => (e.op === 'draw' || e.op === 'discard') && e.rd && e.rd.form === 'connive');   // (T326 day A: a connive filed as a discard, read/discard.js: Unstable Experiment)
    if (!cs.length) return 'connive not read as a draw: ' + body.slice(0, 80);
    const bad = cs.find(e => e.rd.unread); if (bad) return String(bad.rd.unread).slice(0, 100);
  }
  // P53c eerie: the second head, "and whenever you fully unlock a Room", is its own record heard as 'room_unlocked'
  // (read/trigger_gains_ability_word_bonus.js unlocksRoom; Game#unlock emits it)
  if (word === 'eerie' && /\band whenever you fully unlock a room\b/i.test(body) && !(def.triggers || []).some(r => AWB.unlocksRoom(r))) return 'eerie: the unlock head is not read: ' + body.slice(0, 80);
  // P53c converge (the colours of mana spent: filter.js quantity, Game#settleSpent obj.spentAs): the amount must be the form it counts
  // (c5c34c Sundering Archaic: the target's "with mana value less than or equal to the number of colors of mana spent to cast this creature",
  // filter.js eats it against the permanent's own spentAs)
  if (word === 'converge' && !CONVERGE.test(body) && !/\bwith mana value less than or equal to the number of colou?rs of mana spent to cast this creature\b/i.test(body)) return 'converge: ' + body.slice(0, 80);
  // P53c strive (an additional cost per target beyond the first: Game#castable striveCost over def.additional)
  if (word === 'strive' && !(striveOf(def) && STRIVE.test(body))) return 'strive: ' + body.slice(0, 80);
  if (word === 'strive') {   // the targets paid for: only the ops that count ctx.src.striveTargets (effects.js removal, put_counter)
    const tgt = [].concat(...(def.abilities || []).filter(a => a.kind === 'static' || a.kind === 'spell').map(a => a.effects || [])).find(e => e && e.op !== 'cost_increase' && e.target && e.target.object && !e.target.object.all);
    const tpS = [].concat(...(def.abilities || []).map(a => a.effects || [])).some(e => e && e.op === 'create_token' && e.rd && e.rd.tpStrive);   // T184: opponents paid for (Call the Coppercoats)
    if (!tgt && !tpS) return 'strive: no targeted effect';
    // T326: "any number of target creatures each get +1/+1 and gain indestructible" (Ajani's Presence: effects.js ownTargets counts
    // the targets paid for; the grant after it is the pump's own targets, grant_keyword afterPump) and "any number of target
    // creatures each gain '<trigger>'" (Launch the Fleet: grant_ability form 'trigger' on its own targets, ownTargets too)
    const rest = tgt ? [].concat(...(def.abilities || []).filter(a => a.kind === 'static' || a.kind === 'spell').map(a => a.effects || [])).filter(e => e && e !== tgt && e.op !== 'cost_increase' && e.target && e.target.object && !e.target.object.all) : [];
    // (e2, Setessan Tactics: '… each get +1/+1 and gain "{T}: This creature fights another target creature."': a granted ability on
    // "those target creatures", the pump's own targets: effects.js grant hosts priorAim)
    const pumpOk = tgt && tgt.op === 'pump' && rest.every(e => (e.op === 'grant_keyword' && e.rd && e.rd.afterPump && !e.rd.unread) || (e.op === 'grant_ability' && /^those (?:target )?creatures$/i.test(String((e.target.object && e.target.object.text) || '').trim()))
      || (e.op === 'untap' && (() => { let r = null; try { r = require('./untap').read(e, null, def); } catch (_) { r = null; } return !!(r && !r.unread && r.form === 'those' && r.of === 'aimed'); })()));   // t326 (Colossal Heroics: "Untap those creatures.": read/untap.js 'those' of the pump's aimed targets)
    const gaOk = tgt && tgt.op === 'grant_ability' && !rest.length && tgt.rd && tgt.rd.form === 'trigger' && tgt.rd.hostIs === 'target';
    // c5 (Phalanx Formation): "Any number of target creatures each gain double strike until end of turn": a plain grant on its own
    // targets (effects.js grant_keyword through ownTargets, which takes as many as were paid for)
    const gkOk = tgt && tgt.op === 'grant_keyword' && !rest.length && (() => { let r = null; try { r = require('./grant_keyword').read(tgt, null, def); } catch (_) { r = null; } return !!(r && r.form === 'plain' && !r.unread); })();
    if (tgt && !STRIVE_OPS.has(tgt.op) && !pumpOk && !gaOk && !gkOk && !(tgt.op === 'clone' && tgt.rd && (tgt.rd.multi === 'strive' || tgt.rd.form === 'targets_become'))) return 'strive: ' + tgt.op + ' does not count the targets paid for';
  }
  // P53d channel (207.2c): "Channel — {cost}, Discard this card: …" is an activated ability that works from the hand (cards.js
  // def.handAbilities; read/activated.js rd.zone 'hand', its "This ability costs {1} less …" rd.cut; Game#handActivatable)
  if (word === 'channel') {
    const r = recOf(def, line, ['handAbilities']);
    if (!r) return 'channel: no ability from the hand for: ' + body.slice(0, 80);
    const rd = RA.read(r.r.a, def);
    if (rd.unread) return 'channel: ' + String(rd.unread).slice(0, 80);
    if (rd.cut && (rd.cut.each || rd.cut.cond) && !rd.cut.eff && !rd.cut.f && !rd.cut.pc) return 'channel: the cost cut is not read: ' + (rd.cut.each || rd.cut.cond);
  }
  // K8 renew (207.2c): "Renew — {cost}, Exile this card from your graveyard: …" is an activated ability that works from the
  // graveyard (cards.js def.gyAbilities; read/activated.js; Game#graveyardActivatable)
  if (word === 'renew') {
    const r = recOf(def, line, ['gyAbilities']);
    if (!r) return 'renew: no ability from the graveyard for: ' + body.slice(0, 80);
    const rd = RA.read(r.r.a, def);
    if (rd.unread) return 'renew: ' + String(rd.unread).slice(0, 80);
  }
  // P53d imprint (207.2c): the line is a trigger ("When this artifact enters, you may exile …") read by its event's reader, or an
  // activated ability ("Imprint — {T}: Exile target artifact card from a graveyard") read by read/activated.js. What the other
  // lines do with "the exiled card" is their own effects' parts (linked abilities, 607).
  if (word === 'imprint') {
    // (ea806f, Dermotaxi: "Imprint — As this Vehicle enters, exile a creature card from a graveyard": a replacement read/replacement.js
    // classifies (enter_exile_gy))
    { const rr = recOf(def, line, ['replacements']); if (rr) return require('./replacement').classify(rr.r) ? null : 'imprint: replacement not read: ' + body.slice(0, 80); }
    const r = recOf(def, line, ['triggers', 'activated', 'manaAbilities', 'replacements']);
    if (!r) return 'imprint: no ability for: ' + body.slice(0, 80);
    if (r.kind === 'replacements') { const rr = require('./replacement').read(r.r, def); if (rr && rr.unread) return 'imprint: ' + String(rr.unread).slice(0, 80); }   // (trip3 Dermotaxi: "As this Vehicle enters, exile …")
    else if (r.kind === 'triggers') {
      const ev = r.r.a.trigger && r.r.a.trigger.event; let rd = null;
      try { rd = require('./trigger_' + ev).read(r.r, def); } catch (_) { return 'imprint filed as ' + ev + ': ' + body.slice(0, 80); }
      if (rd && rd.unread) return 'imprint head: ' + String(rd.unread).slice(0, 80);
    } else { const rd = RA.read(r.r.a, def); if (rd.unread) return 'imprint: ' + String(rd.unread).slice(0, 80); }
  }
  // P53d formidable / lieutenant: conditions only ("if creatures you control have total power 8 or greater", "if / as long as you
  // control your commander"), read above; the activated or trigger line must itself be read.
  if (word === 'formidable' || word === 'lieutenant') {
    const r = recOf(def, line, ['triggers', 'activated', 'manaAbilities', 'statics']);
    if (r && (r.kind === 'activated' || r.kind === 'manaAbilities')) { const rd = RA.read(r.r.a, def); if (rd.unread) return word + ': ' + String(rd.unread).slice(0, 80); }
    if (r && r.kind === 'triggers') { const ev = r.r.a.trigger && r.r.a.trigger.event; let rd = null; try { rd = require('./trigger_' + ev).read(r.r, def); } catch (_) { return word + ' filed as ' + ev + ': ' + body.slice(0, 80); } if (rd && rd.unread) return word + ' head: ' + String(rd.unread).slice(0, 80); }
  }
  // P53d undergrowth: the amount "the number of creature cards in your graveyard" / "for each creature card in your graveyard"
  // (filter.js quantity); a line that counts nothing else is not the word's
  if (word === 'undergrowth' && !UNDERGROWTH.test(body)) return 'undergrowth: ' + body.slice(0, 80);
  // K5 strange new worlds: the line counts 'differently named lands you control' (filter.js quantity, read/amount.js); its
  // trigger head or activated ability (with its "costs {X} less" cut) is read by its own reader; what the line then does is
  // its effects' parts
  if (word === 'strange new worlds') {
    if (!SNW.test(body)) return 'strange new worlds: ' + body.slice(0, 80);
    const r = recOf(def, line, ['triggers', 'activated', 'manaAbilities', 'statics']);
    if (r && r.kind === 'triggers') { const ev = r.r.a.trigger && r.r.a.trigger.event; let rd = null; try { rd = require('./trigger_' + ev).read(r.r, def); } catch (_) { return 'strange new worlds filed as ' + ev + ': ' + body.slice(0, 80); } if (rd && rd.unread) return 'strange new worlds head: ' + String(rd.unread).slice(0, 80); }
    if (r && (r.kind === 'activated' || r.kind === 'manaAbilities')) { const rd = RA.read(r.r.a, def); if (rd.unread) return 'strange new worlds: ' + String(rd.unread).slice(0, 80); if (rd.cut && (rd.cut.each || rd.cut.cond) && !rd.cut.eff && !rd.cut.f && !rd.cut.pc) return 'strange new worlds: the cost cut is not read: ' + (rd.cut.each || rd.cut.cond); }
  }
  // POOLB grandeur: the line is an activated ability whose cost is read as discard_named (Game#activatable discardOnly)
  if (word === 'grandeur') {
    const r = recOf(def, line, ['activated']);
    if (!r) return 'grandeur: no activated ability for: ' + body.slice(0, 80);
    const rd = RA.read(r.r.a, def);
    if (rd.unread) return 'grandeur: ' + String(rd.unread).slice(0, 80);
    if (!(rd.parts || []).some(p => p.k === 'discard_named')) return 'grandeur: the discard cost is not read: ' + body.slice(0, 80);
  }
  // POOLB eminence: a trigger or static whose condition names 'in the command zone or on the battlefield' (Game#_refresh and the
  // trigger loops run it from the command zone while the card is its owner's commander: isEminence)
  if (word === 'eminence') {
    const r = recOf(def, line, ['triggers', 'statics']);
    if (!r) return 'eminence: no trigger or static for: ' + body.slice(0, 80);
    const tc = (r.r.a.trigger && r.r.a.trigger.condition && r.r.a.trigger.condition.text) || '', ec = (r.r.a.effects || []).map(e => (e && e.condition && e.condition.text) || '').join(' ');
    if (!/in the command zone/i.test(tc + ' ' + ec)) return 'eminence: the command-zone condition is not on the record: ' + body.slice(0, 80);
    if (r.kind === 'triggers') { const ev = r.r.a.trigger && r.r.a.trigger.event; let rd = null; try { rd = require('./trigger_' + ev).read(r.r, def); } catch (_) { return 'eminence filed as ' + ev + ': ' + body.slice(0, 80); } if (rd && rd.unread) return 'eminence head: ' + String(rd.unread).slice(0, 80); }
  }
  // POOLB chroma: only the two counts filter.js quantity reads (mana symbols of a colour in the mana costs of permanents you
  // control / of cards in your graveyard); 'in its mana cost' (per object), 'the revealed cards', 'the sacrificed creature' are unread
  if (word === 'chroma' && !/\b(?:the number of|for each) (?:white|blue|black|red|green) mana symbols? in the mana costs? of (?:permanents you control|cards in your graveyard|the revealed cards)\b/i.test(body) && !/\bthe number of (?:white|blue|black|red|green) mana symbols in the sacrificed creature's mana cost\.?$/i.test(body.trim()) && !/^reveal any number of cards in your hand\. you gain \d+ life for each (?:white|blue|black|red|green) mana symbol in those cards' mana costs\.?$/i.test(body.trim()) && !/^each creature you control gets \+1\/\+1 for each (?:white|blue|black|red|green) mana symbol in its mana cost\.?$/i.test(body.trim())) return 'chroma: ' + body.slice(0, 80);
  if (word === 'fathomless descent' && !/\bthe number of permanent cards in your graveyard\b/i.test(body)) return 'fathomless descent: ' + body.slice(0, 80);
  // a static pump whose X the layers cannot count (Game#statics records 'static pump with a formula' only while playing: Song of
  // Stupefaction's 'Enchanted permanent gets -X/-0'): unread here so the lock sees it (T85: read/amount.js defineX now writes
  // "where X is …" into the bare X, which the layers count: only a bare X with no definition is unread)
  if (word === 'fathomless descent') {
    const r = recOf(def, line, ['statics']);
    if (r) for (const e of r.r.a.effects || []) if (e && e.op === 'pump') { const rd = require('./pump').of(e, r.r.a.text); if (rd.amount && !rd.xs && (!e.n || (e.n.kind === 'x' && !e.n.formula))) return 'fathomless descent: a static -X/-X the layers do not count: ' + body.slice(0, 80); }
  }
  // domain: the count of basic land types is filter.js quantity's; any other "for each" / "number of" in the line is its part's
  if (word === 'domain' && !DOMAIN.test(body) && !/^domain — /i.test(line)) return 'domain: ' + body.slice(0, 80);
  return null;
}

/** P53c strive (702.? ability word, 207.2c): "This spell costs {2}{G} more to cast for each target beyond the first." The data
 * holds it as an additional cost, as a static line ("Strive — …", op cost_increase) or only as the keyword with the cost as its
 * parameter (Twinflame). Returns the cost per extra target ('{2}{G}') or null. Game striveCost / castable pay it. */
function striveOf(def) {
  if (!def) return null;
  // (T129: or the line filed as a card-level restriction, Hour of Need / Nature's Panoply)
  const texts = (def.additional || []).map(x => String(x.text || '')).concat((def.statics || []).map(r => String((r.a && r.a.text) || '')), (def.restrictions || []).map(r => String((r && r.text) || '')));
  for (const t of texts) { const m = /^(?:strive\b.*?|this spell )costs? ((?:\{[^}]+\})+) more to cast for each target beyond the first/i.exec(t.trim()); if (m) return m[1]; }   // (T29: Fireball has the same cost with no strive word)
  const kp = def.keywords && def.keywords.get && String(def.keywords.get('strive') || '').trim();
  return kp && /^(?:\{[^}]+\})+$/.test(kp) ? kp : null;
}
/** The first line under `word` that is not read (or null). Read once per def and word (def.rdAw). */
function unreadLines(def, word) {
  if (!def) return null;
  const w = lc(word);
  if (!WORDS.includes(w)) return null;
  const cache = def.rdAw || (def.rdAw = {});
  if (w in cache) return cache[w];
  const ls = linesUnder(def, w);
  let out = ls.length ? null : '(no printed line under ' + w + ')';
  if (ls.length && def.kwStub) out = null;
  for (const l of ls) { const u = lineUnread(def, w, l); if (u) { out = u; break; } }
  if (!ls.length && def.kwStub) out = null;
  cache[w] = out;
  return out;
}
/** Every unread ability word of the card: [word, words] pairs (the lock: words:keyword:<word>). */
function unreadOf(def) {
  const out = [];
  if (!def || !def.keywords || typeof def.keywords.keys !== 'function') return out;
  for (const k of def.keywords.keys()) { const w = lc(k); if (!WORDS.includes(w)) continue; const u = unreadLines(def, w); if (u) out.push([w, u]); }
  return out;
}
// T4 label words (207.2c ability words and 207.2d flavor words that are not in WORDS): "Exterminate! — When this creature enters,
// …", "Eminence — Whenever you cast …", "Smear Campaign — {1}, {T}: …". The word has no rules meaning; the line under it is an
// ordinary ability the card data holds as its own record, whose parts the lock counts like any other. A word is a label only
// when EVERY printed line that names it starts "<word> — " (a keyword with rules of its own is printed on its own line or with
// a cost or number: "Banding", "Provoke", "Job select"), and it is not a keyword the engine runs (read/keyword.js DONE,
// cards.js KEYWORDS_MODELLED / KEYWORDS_SPELLED / KEYWORDS_UNREAD) nor one of WORDS above (read by unreadLines).
// LABEL_RULES: words in that form that DO have rules (Cases: "Solved —" works only once the Case is solved, 719.3c: Game#active, cards.js solve record).
const LABEL_RULES = new Set(['solved', 'to solve', 'visit', 'companion']);   // companion (702.139): a deck-building condition and the companion's own play from outside the game
const kwSets = () => { const C = require('../cards'), K = require('./keyword'); return [new Set(K.DONE), C.KEYWORDS_MODELLED, C.KEYWORDS_SPELLED, C.KEYWORDS_UNREAD]; };
const REC_KINDS = ['triggers', 'activated', 'statics', 'manaAbilities', 'replacements', 'handAbilities', 'gyAbilities', 'loyaltyAbilities'];
const normKey = s => lc(s).replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 40);
// T326 (Searing Blaze): a k-step "instead" (k >= 2) the engine replaces step for step (effects.js insteadSteps: each step of the
// branch the op of the step k before it, which has a target; no new target in the branch's words)
function manySteps(es, i) {
  const b = es[i], k = [].concat(b.sub || []).length;
  if (k < 2 || i < k || /\btarget\b/.test(lc(b.text).replace(lc(b.condition && b.condition.text), ''))) return false;
  for (let j = 0; j < k; j++) { const x = es[i - k + j], y = b.sub[j]; if (!x || !y || x.op !== y.op || x.condition || x.op === 'branch' || !x.target || !x.target.n_targets || !y.target) return false; }
  return true;
}
/** Is keyword k of this card a label word? false (not one: its own part), or { unread: null | '<words>' }. Cached on def.rdLabel. */
function labelOf(def, k) {
  if (!def) return false;
  const w = lc(k);
  const cache = def.rdLabel || (Object.defineProperty(def, 'rdLabel', { value: {}, enumerable: false, writable: true }), def.rdLabel);
  if (w in cache) return cache[w];
  const no = () => (cache[w] = false);
  if (!w || WORDS.includes(w) || LABEL_RULES.has(w) || kwSets().some(s => s.has(w))) return no();
  // T25: a mode's name ("\u2022 Sell Contraband \u2014 Create a Treasure token. You lose 1 life.", Black Market Connections; "\u2022 Pray for
  // Protection \u2014 \u2026", Your Temple Is Under Attack): a label of a modal spell's mode (700.2: the mode is chosen as any other;
  // the name has no rules meaning). Read only when a modal record of the card holds that mode's words.
  const head = new RegExp('^(?:[\u2022*] *)?' + esc(w) + ' \u2014 ', 'i');
  const named = new RegExp('(?:^|[^a-z])' + esc(w) + '(?![a-z])', 'i');
  const all = linesOf(def);
  // (T326, Typhoid Mary, Fractured: "• Mary — …", "• Typhoid Mary — …", "• Bloody Mary — …": another mode's label holding the
  // word, and the card's own name in a line ("Whenever Typhoid Mary attacks"), are not this label's)
  const cn = lc(def.name || '').split(/,| \/\/ /)[0].trim();
  const elsewhere = l => { const hm = /^(?:[\u2022*] *)?([^\u2014]+?) \u2014 /.exec(l); let r = hm && lc(hm[1]) !== w && /^[\u2022*]/.test(l) ? l.slice(hm[0].length) : l; if (cn && cn.includes(w)) r = lc(r).split(cn).join(' '); return named.test(r); };
  const ls = all.filter(l => head.test(l) || elsewhere(l));
  if (!ls.length || !ls.every(l => head.test(l))) return no();
  let unread = null;
  const fullKey = s => lc(s).replace(/[^a-z0-9]+/g, ' ').trim();
  const modalHolds = (body) => { const k = fullKey(body); if (!k) return false;
    for (const d of [def, def.backDef].filter(Boolean)) for (const a of d.abilities || []) {
      if (!a || !(a.effects || []).some(e => e && e.op === 'modal' && e.modes && Array.isArray(e.modes.options))) continue;
      // the modes of a "Choose one / two / one or more / any number —" (700.2); a Siege's "choose Mardu or Jeskai" (a choice
      // as it enters, its options static abilities) is not a mode
      // (e2 Murdock's Crusade: "Choose one. If this spell was cast using teamwork, choose both instead." with the modes after it)
      if (!/\bchoose (?:one|two|three|one or more|one or both|any number|up to (?:one|two|three|that many))(?: of them| that hasn't been chosen(?: this turn)?)?(?: at random)? ?—/i.test(String(a.text || ''))
        && !/\bchoose one\. if this spell was cast using [a-z]+, choose (?:both|two) instead\.?/i.test(String(a.text || ''))
        && !/\bchoose one at random\. if [^.]+, you choose one instead\.?/i.test(String(a.text || ''))) continue;   // (T326 Typhoid Mary)
      if (fullKey(a.text).includes(fullKey(w) + ' ' + k)) return true;
    }
    return false; };
  for (const line of ls) {
    const body = line.replace(head, '');
    if (/^[\u2022*]/.test(line)) {
      if (/\bvot(?:e|es|ed|ing)\b/i.test(body)) { unread = w + ': voting is not modelled: ' + body.slice(0, 80); break; }
      const u = lineUnread(def, w, line.replace(/^[\u2022*] */, ''));
      if (u) { unread = w + ': ' + u; break; }
      if (!modalHolds(body)) { unread = w + ': no modal record for the mode: ' + body.slice(0, 80); break; }
      continue;
    }
    // 701.38 voting: read/vote.js reads the vote and every use of it; anything else about votes is a silent wrong card otherwise
    // T69: a vote read whole by read/vote.js (effects.js voteAt casts it); any other voting words stay a gap
    if (/\bvot(?:e|es|ed|ing)\b/i.test(body)) { const V = require('./vote').of(body); if (!V || V.unread) { unread = w + ': voting is not modelled: ' + (V && V.unread ? V.unread : body).slice(0, 80); break; } }
    // trip3 (Tolabow, Loch Rascal: "Rulebreaker — If ~ is your commander, …, and your deck can have any basic land cards"): a
    // deck-building rule (read/restriction.js DECK_RULE), nothing in play
    if (require('./restriction').selfStaticRead(line, def)) continue;
    const u = lineUnread(def, w, line);   // every condition in the line read by read/branch.js
    if (u) { unread = w + ': ' + u; break; }
    const key = normKey(body);
    let hit = false;
    for (const d of [def, def.backDef].filter(Boolean)) {
      for (const kind of REC_KINDS) for (const r of d[kind] || []) if (r && r.a && normKey(String(r.a.text || '').replace(head, '')) === key) hit = true;
      // T326 (Groundswell, Rest for the Weary, Searing Blaze: "Landfall — If you had a land enter … this turn, … instead."): the
      // spell's one record holds the line after its first one, as a step of its own with the line's words (a branch: read/branch.js)
      // (after a newline or a sentence's end: Groundswell's record is one line; an "instead" of more than one step is not one the
      // engine replaces whole (effects.js runList: one step for one step): not read, unless each step replaces its own (manySteps))
      for (const a2 of d.abilities || []) { const at2 = String((a2 && a2.text) || ''); if ((a2 && a2.effects || []).some((e, i, es) => e && e.op === 'branch' && e.text && !(/\binstead\.?$/i.test(String(e.text)) && [].concat(e.sub || []).length !== 1 && !manySteps(es, i)) && normKey(String(e.text).replace(head, '')) === key && at2.length > String(e.text).length && new RegExp('(?:\\n|[.!] )' + esc(String(e.text)) + '$').test(at2))) hit = true; }
      // (T326 Mysteries of the Deep: the branch filed with no words of its own: its condition and its one step, "…, draw three cards instead")
      for (const a2 of d.abilities || []) { const at2 = String((a2 && a2.text) || ''); if ((a2 && a2.effects || []).some(e => { if (!e || e.op !== 'branch' || e.text || !e.condition || !e.condition.text || [].concat(e.sub || []).length !== 1 || !e.sub[0] || !e.sub[0].text) return false;
        const t2 = String(e.condition.text).trim() + ', ' + String(e.sub[0].text).trim().replace(/\.$/, ''); return normKey(t2) === key && new RegExp('\\n' + esc(w) + ' \u2014 ' + esc(t2) + '\\.?$', 'i').test(at2); })) hit = true; }
      // T326 (Nothic: "Weird Insight — When this creature dies, roll a d20." over its result rows): the record holds the line
      // and the die rows under it (read/roll_die.js reads them)
      for (const kind of REC_KINDS) for (const r of d[kind] || []) { const ls = String((r && r.a && r.a.text) || '').split('\n'); if (ls.length > 1 && normKey(ls[0].replace(head, '')) === key && /\broll a d\d+\.?$/i.test(ls[0].trim()) && ls.slice(1).every(x => require('./roll_die').rangeOf(x))) hit = true; }
      for (const a of d.abilities || []) if (a && normKey(String(a.text || '').replace(head, '')) === key) hit = true;
      for (const r of d.restrictions || []) if (r && normKey(String(r.text || '').replace(head, '')) === key) hit = true;   // a card-level rule ("Wraith can't be blocked"): read/restriction.js
      // T326 (Seven of Nine, Tertiary Adjunct: "That Is Irrelevant — {T}: Draw a card, then discard a card. When you discard a nonland
      // card this way, …"): the line held as two records in a row, an ability and its reflexive trigger (each read on its own)
      if (!hit) { const fb = fullKey(body), ts = (d.abilities || []).map(a => fullKey(String((a && a.text) || '').replace(head, ''))).filter(Boolean);
        for (let i = 0; i + 1 < ts.length && !hit; i++) if (fb === ts[i] + ' ' + ts[i + 1]) hit = true; }
    }
    if (!hit) { unread = w + ': no ability record for: ' + body.slice(0, 80); break; }
  }
  return (cache[w] = { unread });
}
module.exports = { WORDS, unreadLines, unreadOf, linesUnder, striveOf, labelOf, LABEL_RULES };
