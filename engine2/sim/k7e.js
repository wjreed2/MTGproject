'use strict';
// K7e keyword abilities, implemented from the Comprehensive Rules rather than from the card data's spelled-out copies.
// cards.js castOptions → parse(def); Game#audit → audit(def): a wording not read, or a card no kernel scenario has played
// sentence by sentence yet (VERIFIED, scripts/sim-playtest-k7e-test.js), stays flagged.
//
// Level up (702.87, 711): "Level up [cost]" means "[Cost]: Put a level counter on this permanent. Activate only as a
// sorcery." A level symbol is a static ability: "{LEVEL N1-N2} [Abilities] [P/T]" means "As long as this creature has at
// least N1 level counters on it, but no more than N2, it has base power and toughness [P/T] and has [abilities]"; "N3+"
// has no upper bound (711.2a-b). Below N1 (and off the battlefield) it has its printed (uppermost) P/T (711.5-6).
// levelParse reads the striations from the printed text; the card data's records of them (often one record holding a whole
// striation, often missing its level condition) are replaced: keyword lines become a gated grant_keyword static, every
// other line keeps the data's record of that line with rec.levelBand set (Game#active gates it). The P/T box is applied as
// the base P/T in Game#_chars (levelPT). A line no record covers is recorded unread (the card stays flagged).

const norm = s => String(s || '').toLowerCase().replace(/\([^)]*\)/g, '').replace(/[“”]/g, '"').replace(/[^a-z0-9+{}\/" -]+/g, ' ').replace(/\s+/g, ' ').trim();
const unread = (def, why) => { def.k7eUnread = (def.k7eUnread || []).concat(why); };

// ── level up ────────────────────────────────────────────────────────────────
const LEVEL_KW = new Set(['flying', 'first strike', 'double strike', 'trample', 'lifelink', 'vigilance', 'haste', 'menace', 'deathtouch', 'reach',
  'indestructible', 'shroud', 'hexproof', 'islandwalk', 'swampwalk', 'forestwalk', 'mountainwalk', 'plainswalk', 'defender']);
const LEVEL_RE = /^level (\d+)(?:\s*-\s*(\d+)|\+)$/i;
const isLevelCond = c => !!c && (/^\s*(?:at )?level \d+(?:\s*-\s*\d+|\+)/i.test(String(c.text || '')) || /^level(?:_counters)?\s*>=/i.test(String(c.metric || '')));
/** Remove the data's level conditions from an effect list, unwrapping the branches they guarded. */
function unguard(list) {
  const out = [];
  for (const e of list || []) {
    if (!e) continue;
    if (e.op === 'branch' && isLevelCond(e.condition)) { out.push(...unguard(e.sub)); continue; }
    const x = Object.assign({}, e);
    if (isLevelCond(x.condition)) delete x.condition;
    if (x.sub) x.sub = unguard(x.sub);
    out.push(x);
  }
  return out;
}
/** Is a line a keyword list the kernel reads as keywords ("Flying, trample", "This creature can't be blocked.")? */
function kwLine(line) {
  const t = String(line || '').toLowerCase().replace(/\([^)]*\)/g, '').replace(/[’]/g, "'").replace(/\.\s*$/, '').replace(/\s+/g, ' ').trim();
  if (t === "this creature can't be blocked") return ['unblockable'];
  if (t === "this creature can't be blocked except by black creatures") return ['blocked_only_by_black'];
  const ws = t.split(/\s*,\s*|\s+and\s+/).filter(Boolean);
  return ws.length && ws.every(w => LEVEL_KW.has(w)) ? ws : null;
}
function levelParse(def) {
  const printed = String(def.faceText || def.text || '');
  const lines = printed.split('\n').map(s => s.trim()).filter(Boolean);
  const lu = lines.findIndex(l => /^level up\b/i.test(l));
  const cm = lu >= 0 && /^level up ((?:\{[^}]+\})+)/i.exec(lines[lu]);
  const LISTS = ['triggers', 'statics', 'activated', 'replacements', 'manaAbilities'];
  if (!cm) { unread(def, 'level up: cost not read'); return; }
  const tiers = []; let cur = null;
  for (const line of lines.slice(lu + 1)) {
    const m = LEVEL_RE.exec(line);
    if (m) { cur = { lo: +m[1], hi: m[2] != null ? +m[2] : Infinity, pt: null, lines: [] }; tiers.push(cur); continue; }
    if (!cur) continue;
    const pt = /^(\d+)\/(\d+)$/.exec(line);
    if (pt && !cur.pt && !cur.lines.length) { cur.pt = { p: +pt[1], t: +pt[2] }; continue; }
    cur.lines.push({ text: line, key: norm(line).replace(/\.$/, ''), kws: kwLine(line), done: false });
  }
  if (tiers.length !== 2) { unread(def, 'level up: striations not read'); return; }
  def.levelUp = { cost: cm[1].toUpperCase(), tiers };
  const band = t => ({ lo: t.lo, hi: t.hi });
  // the data's own records: the level up ability, and the striations (a record whose text starts with "LEVEL")
  for (const k of LISTS) {
    const keep = [];
    for (const r of def[k] || []) {
      const t = String((r.a && r.a.text) || '').trim();
      if (/^level up\b/i.test(t)) continue;
      if (/^level \d/i.test(t)) {
        // a striation record: what it holds beyond the level symbol, the P/T box and keyword lines is one ability line
        const parts = t.split(/\n/).map(s => s.trim()).filter(Boolean);
        let tier = null; const rest = [];
        for (const p of parts) {
          const lm = /^level (\d+)(?:\s*-\s*(\d+)|\+)(?=\s|$)\s*(.*)$/i.exec(p);
          if (lm) { tier = tiers.find(x => x.lo === +lm[1]) || tier; { const r3 = String(lm[3] || '').replace(/^\d+\/\d+\s*/, ''); if (r3) rest.push(r3); } continue; }
          if (/^\d+\/\d+$/.test(p)) continue;
          rest.push(p);
        }
        const abil = tier ? rest.filter(p => !tier.lines.some(l => l.kws && l.key === norm(p).replace(/\.$/, ''))) : rest;
        if (!tier || abil.length > 1) { if (abil.length) unread(def, 'level up: "' + t.replace(/\n/g, ' / ').slice(0, 70) + '" not read'); continue; }
        if (!abil.length) continue;
        const line = tier.lines.find(l => l.key === norm(abil[0]).replace(/\.$/, ''));
        if (!line) { unread(def, 'level up: "' + abil[0].slice(0, 70) + '" not read'); continue; }
        // the effects of that line: the record's effects without the P/T box and the keyword grants
        let effs = unguard(r.a.effects).filter(e => e.op !== 'set_pt' && !(e.op === 'grant_keyword' && tier.lines.some(l => l.kws && l.kws.includes(String(e.keyword || '').toLowerCase()))));
        let a = Object.assign({}, r.a, { effects: effs, text: line.text, condition: isLevelCond(r.a.condition) ? null : r.a.condition });
        let list = k;
        // "{T}: Add {G}{G}." filed as a static granting this creature a mana ability (Joraga Treespeaker): its own mana ability
        if (k === 'statics' && effs.length === 1 && effs[0].op === 'grant_ability' && effs[0].granted && effs[0].target && effs[0].target.object && effs[0].target.object.or_self && /^\{t\}: add\b/i.test(line.text)) {
          a = { kind: 'mana', cost: { tap: true }, effects: unguard(effs[0].sub), text: line.text }; list = 'manaAbilities';
        }
        line.done = true;
        const rec = Object.assign({}, r, { a, levelBand: band(tier) });
        if (list === k) keep.push(rec); else def[list].push(rec);
        continue;
      }
      // a record of one line of a striation (by its text), or one the data gated by a level condition
      const key = norm(t).replace(/\.$/, '');
      if (tiers.some(x => x.lines.some(l => l.kws && l.key === key))) continue;   // a keyword line: rebuilt below
      const tier = tiers.find(x => x.lines.some(l => !l.done && !l.kws && l.key === key));
      if (tier) {
        tier.lines.find(l => !l.done && l.key === key).done = true;
        keep.push(Object.assign({}, r, { a: Object.assign({}, r.a, { effects: unguard(r.a.effects), condition: isLevelCond(r.a.condition) ? null : r.a.condition, trigger: r.a.trigger && isLevelCond(r.a.trigger.condition) ? Object.assign({}, r.a.trigger, { condition: null }) : r.a.trigger }), levelBand: band(tier) }));
        continue;
      }
      if ((r.a.effects || []).some(e => isLevelCond(e.condition))) { unread(def, 'level up: "' + t.slice(0, 70) + '" has a level condition but is no line of a striation'); continue; }
      keep.push(r);
    }
    def[k] = keep;
  }
  // keyword lines: a static of their own, gated by the striation; the keywords are not the card's own
  const own = new Set(lines.slice(0, lu).flatMap(l => kwLine(l) || []));
  for (const t of tiers) for (const l of t.lines) {
    if (/^protection from /i.test(l.text)) { unread(def, 'level up: protection in a striation ("' + l.text + '") not modelled'); continue; }
    if (!l.kws) { if (!l.done) unread(def, 'level up: "' + l.text.slice(0, 70) + '" not read'); continue; }
    def.statics.push({ a: { kind: 'static', applies_to: { or_self: true }, effects: l.kws.map(k => ({ op: 'grant_keyword', keyword: k, duration: 'while_condition', target: { who: 'you', object: { or_self: true } } })), text: 'LEVEL ' + t.lo + (t.hi === Infinity ? '+' : '-' + t.hi) + ' — ' + l.text }, idx: 'level' + t.lo + ':' + l.key, levelBand: band(t) });
    for (const k of l.kws) if (!own.has(k)) { def.keywords.delete(k); if (/walk$/.test(k)) def.keywords.delete('landwalk'); }
  }
  for (const k of ['protection']) if (tiers.some(t => t.lines.some(l => /^protection from /i.test(l.text)))) { def.keywords.delete(k); }
  def.activated.push({ a: { kind: 'activated', cost: { mana: def.levelUp.cost }, activation_limit: 'sorcery_only',
    effects: [{ op: 'put_counter', counter_kind: 'level', n: { kind: 'fixed', value: 1 }, target: { who: 'you', object: { or_self: true } }, text: 'Put a level counter on this permanent' }],
    text: `Level up ${def.levelUp.cost} (${def.levelUp.cost}: Put a level counter on this permanent. Level up only as a sorcery.)` }, idx: 'level up', levelUpKw: true });
}
const levels = obj => ((obj.counters || {}).level || 0);
/** Is a level-gated record switched on (711.2)? */
const inBand = (obj, b) => { const n = levels(obj); return n >= b.lo && n <= b.hi; };
/** The base P/T a leveler has now (711.2, 711.5-6), or null (its printed P/T). */
function levelPT(obj) {
  const L = obj.def.levelUp;
  if (!L || obj.zone !== 'battlefield' || obj.neutered) return null;
  const t = L.tiers.find(x => inBand(obj, x));
  return t && t.pt ? t.pt : null;
}
/** The highest level that still changes something (the AI stops there). */
const levelTop = def => (def.levelUp ? Math.max(...def.levelUp.tiers.map(t => t.lo)) : 0);

function parse(def) {
  if (def.keywords.has('level up') || /(^|\n)\s*level up \{/i.test(String(def.faceText || def.text || ''))) levelParse(def);
}

const KEYS = ['level up'];
// Cards a kernel scenario has played sentence by sentence (scripts/sim-playtest-k7e-test.js).
const VERIFIED = new Set([
  // level up
  'Zulaport Enforcer', 'Student of Warfare', 'Coralhelm Commander', 'Transcendent Master', 'Halimar Wavewatch', 'Ikiral Outrider',
  'Knight of Cliffhaven', 'Nirkana Cutthroat', 'Brimstone Mage', 'Beastbreaker of Bala Ged', 'Hada Spy Patrol', 'Caravan Escort',
  'Joraga Treespeaker', 'Enclave Cryptologist', 'Kabira Vindicator', 'Guul Draz Assassin', 'Skywatcher Adept', 'Null Champion',
  'Kazandu Tuskcaller',
]);
function audit(def) {
  const out = (def.k7eUnread || []).slice();
  const name = def.frontName || def.name;
  const ks = KEYS.filter(k => def.keywords.has(k) || (k === 'level up' && def.levelUp));
  if (ks.length && !VERIFIED.has(name)) out.push('K7e keyword (' + ks.join(', ') + '): not yet verified by a kernel scenario');
  return out;
}

module.exports = { parse, audit, VERIFIED, inBand, levelPT, levelTop, levels };
