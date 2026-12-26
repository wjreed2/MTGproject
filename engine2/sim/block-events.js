'use strict';
// engine2/sim — blocks as trigger events (CR 509.3, 509.4, 603.2c).
//
// When blockers are declared (Game#combatPhase → Game#dispatchBlocks), every "blocks" / "becomes blocked" trigger at the
// table is asked how many times the declaration sets it off (`instances`). The reading comes from the trigger's own text
// (the IR's subject/condition fields are inconsistent here, as for damage): `spec(rec, def)` returns null when a wording is
// not understood, and Game#audit keeps the card blocking.
//
// 509.3a "Whenever [this] blocks": once each combat for that creature, however many creatures it blocks.
// 509.3b "Whenever [this] blocks a creature": once for each attacking creature it blocks (that fits the filter).
// 509.3c "Whenever [this] becomes blocked": once each combat, however many creatures block it.
// 509.3d "Whenever [this] becomes blocked by a creature": once for each creature that blocks it (that fits the filter).
// 509.3e "… by N or more creatures": once, if that many block it / it blocks that many when blockers are declared.
// 509.3f the characteristics are read as blockers are declared only (a filter is tested here, not later).
// "blocks or becomes blocked [by a creature]": the same per side ("by a creature": per pair).
// "one or more <…>" as the subject: once for the whole declaration; "by one or more <…>": once, if any of them fits.
// 509.4 a creature put onto the battlefield blocking never "blocked": only declared blockers are in the declaration.
//
// A trigger filed under 'block' whose text also says "or becomes blocked" (and the other way round) hears the other side
// only when the card has no twin record for it (most cards have one; Gorgon Recluse has not).
//
// Keyword triggers (Game#dispatchBlocks queues them, one per instance): flanking (702.25a), bushido (702.45a),
// rampage (702.23a, the bonus counted as it resolves, 702.23b).

const DE = require('./damage-events');
let F = null;
const lc = s => String(s || '').toLowerCase();
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 };
const COLORS = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const SUBS = new Set(require('./subtypes.json'));
const KW = /^(flying|reach|trample|first strike|double strike|deathtouch|vigilance|menace|haste|defender|lifelink|flanking|horsemanship|shadow|banding)$/;

/** The filter on the other creature ("a nonblack creature", "one or more Orcs", "a creature with power 1 or less"). */
function otherFilter(phrase) {
  let p = lc(phrase).trim();
  if (!p) return null;
  const preds = [];
  // trailing clauses
  let m;
  if ((m = /\s+with (power|toughness) (\d+) or (less|greater)$/.exec(p))) {
    const k = m[1], n = +m[2], less = m[3] === 'less'; p = p.slice(0, m.index);
    preds.push((g, o) => { const v = (o.home || g).chars(o)[k]; return less ? v <= n : v >= n; });
  }
  if ((m = /\s+with lesser power$/.exec(p))) { p = p.slice(0, m.index); preds.push((g, o, subj) => !!subj && (o.home || g).chars(o).power < (subj.home || g).chars(subj).power); }
  if ((m = /\s+(?:that has been|that was) dealt damage this turn$/.exec(p))) { p = p.slice(0, m.index); preds.push((g, o) => { const h = o.home || g; return o.hurtKey === (h.dmgKey ? h.dmgKey() : h.turnKey); }); }
  if ((m = /\s+(with|without) ([a-z ]+)$/.exec(p))) {
    const k = m[2].trim(), want = m[1] === 'with';
    if (!KW.test(k)) return null;
    p = p.slice(0, m.index); preds.push((g, o) => !!(o.home || g).hasKw(o, k) === want);
  }
  const words = p.split(/\s+/).filter(Boolean);
  const cols = [], types = [];
  for (let i = 0; i < words.length; i++) {
    let w = words[i];
    if (w === 'or' || w === 'and/or') continue;
    if (/s$/.test(w) && !COLORS[w] && !/(?:ss|us)$/.test(w)) { const sg = w === 'creatures' ? 'creature' : w.replace(/es$/, '').replace(/s$/, ''); if (sg === 'creature' || SUBS.has(sg) || SUBS.has(w.replace(/s$/, ''))) w = SUBS.has(w.replace(/s$/, '')) ? w.replace(/s$/, '') : sg; }
    if (COLORS[w]) { cols.push(COLORS[w]); continue; }
    if (w === 'colorless') { cols.push('C'); continue; }
    const non = /^non-?(.+)$/.exec(w);
    if (non) {
      const x = non[1];
      if (COLORS[x]) { preds.push((g, o) => !(o.def.colors || []).includes(COLORS[x])); continue; }
      if (x === 'artifact' || x === 'enchantment' || x === 'legendary' || x === 'token') { preds.push((g, o) => (x === 'legendary' ? !o.def.isLegendary : x === 'token' ? !o.isToken : !o.def.types.has(x))); continue; }
      if (SUBS.has(x)) { preds.push((g, o) => { if (!F) F = require('./filter'); return !F.hasSub(o.home || g, o, x); }); continue; }
      return null;
    }
    if (w === 'creature') continue;                       // every blocker / attacker is one
    if (w === 'artifact' || w === 'enchantment') { types.push(w); continue; }
    if (w === 'equipped') { preds.push((g, o) => [].concat(...((g.table ? g.table.games : [g]).map(h => h.bf))).some(x => x.attachedTo === o && x.def.isEquipment)); continue; }
    if (w === 'enchanted') { preds.push((g, o) => [].concat(...((g.table ? g.table.games : [g]).map(h => h.bf))).some(x => x.attachedTo === o && x.def.isAura)); continue; }
    if (SUBS.has(w)) { preds.push((g, o) => { if (!F) F = require('./filter'); return F.hasSub(o.home || g, o, w); }); continue; }
    return null;
  }
  if (cols.length) preds.push((g, o) => cols.some(c => (c === 'C' ? !(o.def.colors || []).length : (o.def.colors || []).includes(c))));
  for (const t of types) preds.push((g, o) => o.def.types.has(t));
  return { test: (g, o, subj) => preds.every(f => f(g, o, subj)) };
}

/** "a creature", "a nonblack creature", "one or more Orcs", "two or more creatures" → { per, other, n } or null. */
function readOther(rest) {
  if (!rest) return { per: 'once' };
  const m = /^(a|an|one or more|two or more|three or more) (.+)$/.exec(rest);
  if (!m) return null;
  const other = otherFilter(m[2]);
  if (!other) return null;
  if (m[1] === 'a' || m[1] === 'an') return { per: 'pair', other };
  if (m[1] === 'one or more') return { per: 'any', other };
  return { per: 'count', other, n: NUM[m[1].split(' ')[0]] };
}

/**
 * The reading of a block trigger, cached on rec. null = not understood.
 * { head, subj (damage-events selector), block: reading|null, blocked: reading|null }
 * reading = { per: 'once'|'pair'|'any'|'count', other, n }
 */
function spec(rec, def) {
  const k = (def && def.name) || '';
  if (rec._blkSpec && rec._blkSpec.k === k) return rec._blkSpec.v;
  const v = readSpec(rec, def || { name: '' });
  rec._blkSpec = { k, v };
  return v;
}
function readSpec(rec, def) {
  const text = String((rec.a && rec.a.text) || '');
  const ev = rec.a && rec.a.trigger && rec.a.trigger.event;
  let h = DE.headOf(text.replace(/\battacks, blocks, or becomes the target of a spell\b/i, 'attacks or blocks or becomes the target of a spell'));
  if (!h) return null;
  h = h.replace(/\bthis (vehicle|token)\b/g, 'this creature');
  h = h.replace(/^(this creature blocks or becomes blocked by a creature) this combat$/, '$1');   // (trip3 Goblin Flotilla's grant: held for that combat, read/grant_ability.js)
  // T326: "Whenever a creature blocks this creature, that creature gets -1/-1" (Extraction Integrant's grant): the same event as
  // "this creature becomes blocked by a creature" (509.3d: once for each creature blocking it), its "that creature" the blocker
  if (ev === 'becomes_blocked') h = h.replace(/^(?:a|an) creature blocks this creature\b/, 'this creature becomes blocked by a creature');
  // T326 (Neyith of the Dire Hunt: "Whenever one or more creatures you control fight or become blocked"): the blocked half here; the data's
  // state_trigger record of the same words is the fight half (read/trigger_state_trigger.js 'fights')
  if (ev === 'becomes_blocked') h = h.replace(/^one or more creatures you control fight or become blocked\b/, 'one or more creatures you control become blocked');
  // the damage head runs on to its 'deals' (Giggling Skitterspike: "…becomes the target of a spell, it deals damage …"): the head ends at the comma
  h = h.replace(/^(.+? (?:attacks or blocks or becomes the target of a spell|attacks or blocks|blocks or becomes blocked)), (?:it|this creature|[a-z]+) (?:deals?|dealt)\b.*$/, '$1');
  // T148: any block head whose effect says "deal" / "dealt" (headOf runs on to it: "this creature becomes blocked by a creature,
  // it deals 2 damage to that creature", "…becomes blocked, you may have it deal …", "…blocks, prevent all combat damage that
  // would be dealt …"): the head ends at its first comma (a head with its own comma was rewritten above)
  if (/, .*\bdeal/.test(h)) h = h.replace(/^([^,]*? (?:blocks or becomes blocked|becomes blocked|become blocked|blocks|block|attacks or blocks)(?: [^,]+)?), .*$/, '$1');
  const m = /^(.+?) (attacks or blocks or becomes the target of a spell|attacks or blocks|attack or block|blocks or becomes blocked|becomes blocked|become blocked|blocks|block)(?: (.+))?$/.exec(h);
  if (!m) return null;
  // the card's name, or the start of it ("Jedit Ojanen" for Jedit Ojanen of Efrava)
  const names = [def.name, def.frontName, String(def.name || '').split(' // ')[0]].filter(Boolean).map(lc);
  const subj = names.some(n => n === m[1] || (n.startsWith(m[1] + ' ') && m[1].length > 5)) ? { self: true, test: (g, src, x) => x.obj === src } : DE.anySelector(m[1], def, 'from');
  if (/^(attack or block|block)$/.test(m[2]) && !(subj && (subj.plural || (subj.self && /&| and /.test(m[1]))))) return null;   // plural verbs: a plural subject only
  if (!subj || subj.player) return null;
  const verb = m[2], rest = (m[3] || '').trim();
  const out = { head: h, subj, block: null, blocked: null };
  if (/^attacks? or block/.test(verb)) {
    // c5c34c (Burning Sun Cavalry): "attacks or blocks while you control a Dinosaur": an intervening condition (read/branch.js), checked as it triggers
    let wc = null; if (rest) { const w = /^while (.+)$/.exec(rest); if (!w || !require('./read/branch').isRead({ text: 'if ' + w[1] })) return null; wc = 'if ' + w[1]; }
    out.block = { per: 'once' }; if (wc) out.whileCond = wc; return ev === 'block' ? out : null; }
  if (verb === 'blocks' || verb === 'block') { const r = readOther(rest); if (!r) return null; out.block = r; }
  else if (verb === 'becomes blocked' || verb === 'become blocked') {
    if (verb === 'become blocked' && !subj.plural) return null;
    const by = /^by (.+)$/.exec(rest); if (rest && !by) return null;
    const r = readOther(by ? by[1] : ''); if (!r) return null; out.blocked = r;
  } else {
    const by = /^by (.+)$/.exec(rest); if (rest && !by) return null;
    const r = readOther(by ? by[1] : ''); if (!r) return null;
    // the side this record is filed under, and the other one only when the card has no twin record for it
    const twin = e => ((def && def.triggers) || []).some(x => x !== rec && x.a && x.a.trigger && x.a.trigger.event === e && x.a.text === rec.a.text);
    if (ev === 'block' || !twin('block')) out.block = r;
    if (ev === 'becomes_blocked' || !twin('becomes_blocked')) out.blocked = r;
    if (ev !== 'block' && ev !== 'becomes_blocked') return null;
  }
  if (ev === 'block' && !out.block && !out.blocked) return null;
  return out;
}

/** Does the trigger's condition only restate its head? Then it is read here. */
function condRead(rec) {
  const c = lc(rec.a.trigger && rec.a.trigger.condition && rec.a.trigger.condition.text).trim().replace(/[.,]$/, '').replace(/^(whenever|when) /, '');
  if (!c) return true;
  const h = lc(DE.headOf(rec.a.text || '') || '');
  if (!h) return false;
  if (h.includes(c) || h.replace(/^this creature /, '').includes(c.replace(/^(this creature|it) /, ''))) return true;
  // a condition that repeats part of the head ("blocks a creature" for "blocks or becomes blocked by a creature"): every word is there
  if (/^(if|as long as|unless|only|during|while)\b/.test(c)) return false;
  const hw = new Set(h.split(/[\s,]+/));
  return c.split(/[\s,]+/).every(w => hw.has(w) || /^(a|an|the|by)$/.test(w));
}

/**
 * The instances of this trigger in one declaration of blockers: [evt]. g: the trigger's controller; src: its source.
 * info = { ag (the attacking player's Game), pairs: [{ att, b, dg }] } — declared blocks only (509.4).
 * evt.obj: the other creature for a per-pair trigger about its own source or the creature it is attached to ("destroy that
 * creature"); otherwise the creature the trigger is about. evt.subj: that creature; evt.other / evt.others; evt.blockers
 * (the creatures blocking an attacker); evt.blocked (the creatures a blocker blocks); evt.dg / evt.ag.
 */
function instances(g, src, rec, info) {
  const sp = spec(rec, src.def);
  if (!sp) return [];
  if (sp.whileCond) { if (!F) F = require('./filter'); if (F.condition(g, { text: sp.whileCond }, { src }) !== true) return []; }   // (c5c34c Burning Sun Cavalry)
  const out = [];
  for (const side of ['block', 'blocked']) {
    const r = sp[side];
    if (!r) continue;
    const subjects = [];
    for (const p of info.pairs) {
      const s = side === 'block' ? p.b : p.att;
      if (!subjects.some(x => x.s === s)) subjects.push({ s, ctl: side === 'block' ? p.dg : info.ag });
    }
    for (const { s, ctl } of subjects) {
      if (!sp.subj.test(g, src, { obj: s, ctl })) continue;
      const others = info.pairs.filter(p => (side === 'block' ? p.b === s : p.att === s)).map(p => (side === 'block' ? p.att : p.b));
      const base = { subj: s, side, controller: ctl === g ? 'you' : 'opp', opp: ctl === g ? undefined : (g.opps || []).find(p => p.game === ctl), ag: info.ag, dg: side === 'block' ? ctl : info.pairs.find(p => p.att === s).dg,
        blockers: side === 'blocked' ? others : undefined, blocked: side === 'block' ? others : undefined };
      const selfish = sp.subj.self || sp.subj.attached;
      if (r.per === 'once') out.push(Object.assign({ obj: s, others }, base));
      else if (r.per === 'pair') { for (const o of others) if (r.other.test(g, o, s)) out.push(Object.assign({ obj: selfish ? o : s, other: o, others: [o] }, base)); }
      else {
        const fit = others.filter(o => r.other.test(g, o, s));
        if (r.per === 'any' ? fit.length > 0 : fit.length >= r.n) out.push(Object.assign({ obj: s, others: fit }, base));
      }
    }
  }
  // "one or more creatures you control …": once for the whole declaration.
  if (sp.subj.plural && out.length > 1) return [Object.assign({}, out[0], { subjs: out.map(e => e.subj) })];
  return out;
}

/**
 * For the card pass: a declaration of blockers at the table that sets this trigger off, or null. The trigger's own creature
 * (or the one it is attached to) blocks / is blocked by another seat's creature (a 2/2 token is made where none fits).
 */
function synth(g, src, rec) {
  const sp = spec(rec, src.def);
  if (!sp || !g.table) return null;
  const T = g.table, others = T.games.filter(h => h !== g && !h.eliminated);
  if (!others.length) return null;
  const { tokenDef } = require('./cards');
  if (sp.subj.attached && !src.attachedTo) { src.attachedTo = g.bf.find(o => g.isCreature(o) && o !== src) || null; g.dirty(); }
  const mine = () => { const c = sp.subj.self ? src : sp.subj.attached ? src.attachedTo : null; if (c && c.zone === 'battlefield') return [c]; return g.bf.filter(o => g.isCreature(o)); };
  const theirs = h => h.bf.filter(o => h.isCreature(o));
  for (const side of ['block', 'blocked']) {
    if (!sp[side]) continue;
    for (const h of others) {
      if (!theirs(h).length) h.createToken(tokenDef({ name: 'Soldier', types: 'Creature — Soldier', pt: '2/2', colors: ['W'] }));
      for (const me of mine()) for (const them of theirs(h)) {
        const info = side === 'block' ? { ag: h, pairs: [{ att: them, b: me, dg: g }] } : { ag: g, pairs: [{ att: me, b: them, dg: h }] };
        if (instances(g, src, rec, info).length) return info;
      }
    }
  }
  return null;
}

// Cards whose block abilities a kernel scenario has played sentence by sentence (scripts/sim-playtest-ev2-test.js).
const VERIFIED = new Set([
  // c5c34c: flanking on a blocker (it dies as a 1/1), its regeneration replacement, and the opponents-only {2}: scripts/sim-part-c5-test.js
  'Knight of the Holy Nimbus',
  'Zhalfirin Crusader',   // c5c34c: flanking on a 2/1 blocker (it dies as a 1/0): scripts/sim-part-c5-test.js
  'Bogardan Lancer',   // b76: flanking makes its Hill Giant blocker a 2/2: scripts/sim-part-house23-pilot-test.js
  "Telim'Tor", 'Burning Shield Askari', 'Searing Spear Askari',   // b92: flanking with Telim'Tor's attack pump, the Askaris' first strike / menace: scripts/sim-part-house23-pilot-test.js
  'Sidar Jabari', 'Gustcloak Cavalier', 'Riftmarked Knight',   // b80: flanking shrinks the blocker; Gustcloak leaves combat untapped: scripts/sim-part-house23-pilot-test.js
  'Toshiro Umezawa',   // mix25: bushido 1 makes it a 3/3 that kills its Hill Giant blocker: scripts/sim-part-house23-pilot-test.js
  'Sokenzan Spellblade',   // mix24: bushido 1 makes it a 3/4 that kills its Hill Giant blocker and lives: scripts/sim-part-house23-pilot-test.js
  'Wall of Frost', 'Jareth, Leonine Titan', 'Ichorclaw Myr', 'Engulfing Slagwurm', 'Infiltration Lens', 'Grazilaxx, Illithid Scholar',
  'Goblin Cadets', 'Gorgon Recluse', 'Elder Gargaroth', 'Liberty Prime, Recharged', 'Wand of Orcus', "Smuggler's Copter", 'Tide of War',
  'Mana-Charged Dragon',
  // c5c34c (rescan-0930): flanking on a reach blocker (Giant Spider, -1/-1), and its no-flying-or-reach can't-block on power 2 or less: scripts/sim-part-c5-test.js
  'Sidar Kondo of Jamuraa',
  // t326: flanking on an attacker blocked by Hill Giant, then {1}{W} once each turn on that blocker (a second activation refused): scripts/sim-part-t326-test.js
  'Knight of Valor',
  // online b18: flanking on an attacker blocked by Grizzly Bears (1/1, dies), then {U}{U} phases it out: scripts/sim-part-house23-pilot-test.js
  "Teferi's Honor Guard",
  // trip3: scripts/sim-part-trip3-test.js (bushido 2 as it blocks; {2}: regenerate target Samurai / bushido 1 blocking, flash /
  // bushido 2 blocked, attacks each combat)
  'Isao, Enlightened Bushi', 'Silverstorm Samurai', 'Battle-Mad Ronin',
  // trip3: scripts/sim-part-trip3-test.js (flanking on a flier blocked by Ornithopter / bushido 1 blocking, its enter tap)
  'Knight of Sursi', 'Sensei Golden-Tail', 'Konda, Lord of Eiganjo', 'Samurai of the Pale Curtain', 'Outrider en-Kor', 'Kitsune Dawnblade', "Kuro's Taken", 'Ronin Cliffrider', 'Iizuka the Ruthless', 'Indebted Samurai', "Konda's Hatamoto", 'Pentarch Paladin', "Opal-Eye, Konda's Yojimbo", 'Nagao, Bound by Honor',
  // vanilla flanking / bushido / rampage creatures (every keyword of each)
  'Benalish Cavalry', 'Mtenda Herder', 'Shadow Rider', "Suq'Ata Lancer", 'Nezumi Ronin', 'Jade Avenger', 'Kitsune Blademaster',
  'Mothrider Samurai', 'Devoted Retainer', 'Ronin Cavekeeper', 'Ronin Houndmaster', 'Samurai Enforcers', 'Araba Mothrider',
  'Hand of Cruelty', 'Inner-Chamber Guard', 'Hand of Honor', 'Craw Giant', 'Balduvian War-Makers', 'Frost Giant', 'Aerathi Berserker',
  'Horrible Hordes', 'Marhault Elsdragon', 'Wolverine Pack', 'Hunding Gjornersen',
  // T279: Bushido 2 when it blocks, and its other-Samurai bonus (scripts/sim-part-t279-test.js)
  'Takeno, Samurai General',
  // T326: Bushido 1 when it blocks (scripts/sim-part-t326-test.js, Kentaro row)
  'Kentaro, the Smiling Cat',
  // T326: Bushido 1 when it blocks and when it becomes blocked (scripts/sim-part-t326-test.js, Brothers Yamazaki rows)
  'Brothers Yamazaki',
  // c5c34c: Bushido 1 when it blocks (scripts/sim-part-c5-test.js, Takeno's Cavalry rows)
  "Takeno's Cavalry",
  // c5c34c: Bushido 1 when it blocks and when it becomes blocked (scripts/sim-part-c5-test.js, Sokenzan Renegade row)
  'Sokenzan Renegade',
]);

/** T126: the missing block half of "whenever ~ attacks or blocks" (Sapphire Dragon: the data holds only the attack trigger). A copy
 *  of the attack record on the 'block' event; readSpec reads its head ("attacks or blocks": once per block, 509.3). */
function missingBlockHalf(a, abilities) {
  if (!a || a.kind !== 'triggered' || !a.trigger || a.trigger.event !== 'attack' || !(a.trigger.subject && a.trigger.subject.or_self)) return null;
  const t = String(a.text || '').replace(/^[^—,]*— (?=whenever\b)/i, '').trim().toLowerCase();
  if (!/^whenever (?:this creature|~|this vehicle) attacks or blocks, /.test(t)) return null;
  if ((abilities || []).some(b => b && b !== a && b.kind === 'triggered' && b.trigger && b.trigger.event === 'block' && String(b.text || '').trim() === String(a.text || '').trim())) return null;
  const c = JSON.parse(JSON.stringify(a));
  c.trigger = { event: 'block', subject: { or_self: true }, controller_scope: 'you' };
  return c;
}
module.exports = { missingBlockHalf, VERIFIED, spec, instances, condRead, synth, otherFilter };
