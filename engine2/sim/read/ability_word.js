'use strict';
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
const WORDS = ['threshold', 'delirium', 'domain', 'raid', 'heroic', 'connive', 'metalcraft', 'morbid', 'ferocious', 'spell mastery', 'revolt', 'hellbent', 'coven', 'constellation', 'magecraft', 'enrage', 'corrupted', 'battalion', 'alliance'];
// P53b: the trigger words. Each names a trigger head its event's reader reads (read/trigger_<event>.js read(rec, def)):
// constellation "whenever an enchantment you control enters" and alliance "whenever another creature you control enters"
// (trigger_etb), magecraft "whenever you cast or copy an instant or sorcery spell" (trigger_cast_spell), enrage "whenever
// this creature is dealt damage" (trigger_damage), battalion "whenever this and at least two other creatures attack"
// (trigger_attack). The line's trigger record must exist, be filed under that event and be read by that reader.
const TRIG = { constellation: ['etb'], magecraft: ['cast_spell'], enrage: ['dealt_damage'], battalion: ['attack'], alliance: ['etb'] };
const lc = s => String(s == null ? '' : s).toLowerCase();
const linesOf = def => String((def.faceText || '') + '\n' + (def.text || '')).replace(/\([^)]*\)/g, ' ').split('\n').map(l => l.trim()).filter(Boolean);
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The printed lines a word stands for: "<Word> — …" lines; connive: every line that connives; domain: also the lines that
 * count basic land types (the word is often not printed: Leyline Binding, Gaea's Might). */
function linesUnder(def, word) {
  const head = new RegExp('^' + esc(word) + ' — ', 'i');
  return linesOf(def).filter(l => head.test(l) || (word === 'connive' && /\bconniv/i.test(l)) || (word === 'domain' && /\bbasic land types? among lands you control\b/i.test(l)));
}
// Every condition clause: "if …", "as long as …", "unless …", "Activate only if …" up to the next comma / full stop.
const COND = /\b(activate only if|as long as|if|unless) ((?:(?!\bif\b)[^,.;])+)/gi;
// Amounts the words name: "for each basic land type among lands you control", "the number of basic land types among …".
const DOMAIN = /\bbasic land types? among lands you control\b/i;

/** Is this one line under `word` read? null (read) or the words not read. */
function lineUnread(def, word, line) {
  const body = line.replace(new RegExp('^' + esc(word) + ' — ', 'i'), '');
  const nm = def && def.name ? String(def.name).split(' // ')[0].split(',')[0].trim() : '';
  const nameRe = nm.length >= 3 ? new RegExp('\\b' + esc(nm) + '\\b', 'gi') : null;   // the card's own name is ~ (a name shorter than 3 is no name: P31c)
  // conditions: each read by the branch part (an "unless … pays" punisher is a cost, not a condition: read by its effect's part)
  for (const m of body.matchAll(COND)) {
    const kind = lc(m[1]), words = m[2].trim();
    if (kind === 'unless' && /\bpays?\b/i.test(words)) continue;
    if (/^(?:you do|they do|a player does|you don'?t|they don'?t|able)$/i.test(words)) continue;   // flow of the effect / "attacks each combat if able": not the word's condition
    if (/\bwould\b/i.test(words)) continue;   // "if this permanent would leave the battlefield": a replacement's event (read/replacement.js)
    let t = (kind === 'activate only if' ? 'if' : kind) + ' ' + words.replace(/ and only (?:once\b.*|as a sorcery|during your turn)$/i, '');
    if (nameRe) t = t.replace(nameRe, 'this creature');
    if (!RB.isRead({ text: t })) return t;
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
  if (TRIG[word]) {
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
    if (/^whenever [^,]*\bconnives\b/i.test(body)) return 'a connives trigger: ' + body.slice(0, 80);   // "whenever a creature you control connives": no event read
    const effs = [];
    const walk = es => { for (const e of es || []) { if (!e) continue; effs.push(e); for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k])); if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk([].concat(o)); } };
    for (const a of def.abilities || []) walk(a && a.effects);
    const cs = effs.filter(e => e.op === 'draw' && e.rd && e.rd.form === 'connive');
    if (!cs.length) return 'connive not read as a draw: ' + body.slice(0, 80);
    const bad = cs.find(e => e.rd.unread); if (bad) return String(bad.rd.unread).slice(0, 100);
  }
  // domain: the count of basic land types is filter.js quantity's; any other "for each" / "number of" in the line is its part's
  if (word === 'domain' && !DOMAIN.test(body) && !/^domain — /i.test(line)) return 'domain: ' + body.slice(0, 80);
  return null;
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
module.exports = { WORDS, unreadLines, unreadOf, linesUnder };
