'use strict';
/**
 * Ward (CR 702.21). "Ward [cost]" means "Whenever this permanent becomes the target of a spell or ability an opponent
 * controls, counter that spell or ability unless that player pays [cost]." (702.21a). Each instance triggers on its own;
 * an X in the cost is worked out as the ability resolves (702.21b).
 *
 * - The printed instances are read from the card's printed keyword lines (`printed(def)`, cached on the def as
 *   `def.ward`); the card data's own copies of them (ward_like records, "Ward {2}" statics) are removed in cards.js.
 * - Granted instances: statics ("creatures you control have ward {1}", an Equipment's, an Aura's, the opponents'
 *   Auras/Roles through Table#crossEffects) and grants until end of turn (`mods` with `ward`).
 * - Game#becameTargets calls `trigger()`: one WARD_REC per instance on the warded permanent's controller's queue, so the
 *   trigger goes on the stack above the spell or ability (Table#settle) and can be responded to.
 * - On resolution the player who controls the spell or ability (`payer`) decides: the AI with pilot.payWard (the "unless
 *   pays" valuation), the person with a prompt (live/human.js payWard). Unpaid: the spell is countered (Table#counter,
 *   which honours "can't be countered") or the ability is removed from the stack.
 * - A cost the kernel can't pay exactly is `null` and is recorded by `audit(def)` (Game#audit), so the card blocks.
 */
const F = require('./filter');
const { parseCost } = require('./mana');

const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = w => (/^\d+$/.test(w) ? +w : NUM[String(w).toLowerCase()]);

/** A sacrifice filter ("a creature", "two permanents", "three nonland permanents", "a Food", "a legendary artifact or
 * legendary creature", "a permanent with mana value 1 or greater"): { n, what, fits(g, o) } or null. */
function sacFilter(t) {
  let m = /^(a|an|one|two|three|four|five) (.+)$/i.exec(t.trim());
  if (!m) return null;
  const n = num(m[1]), what = m[2].toLowerCase().replace(/s$/, '');
  const TYPES = ['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'battle'];
  if (what === 'permanent') return { n, what: n > 1 ? m[2] : 'permanent', fits: () => true };
  if (what === 'nonland permanent') return { n, what: m[2], fits: (g, o) => !o.def.isLand };
  if (TYPES.includes(what)) return { n, what, fits: (g, o) => (what === 'creature' ? g.isCreature(o) : o.def.types.has(what)) };
  if (/^legendary artifact or legendary creature$/.test(what)) return { n, what, fits: (g, o) => o.def.isLegendary && (o.def.types.has('artifact') || g.isCreature(o)) };
  const mv = /^permanent with mana value (\d+) or greater$/.exec(what);
  if (mv) { const k = +mv[1]; return { n, what, fits: (g, o) => (o.def.mv || 0) >= k }; }
  if (/^[a-z]+$/.test(what) && !/^(card|spell|player)$/.test(what)) return { n, what: m[2], fits: (g, o) => F.hasSub(g, o, what) };   // "a Food"
  return null;
}
/** A discard filter ("a card", "a card at random", "an enchantment, instant, or sorcery card"). */
function discardSpec(t) {
  t = t.trim().toLowerCase();
  if (t === 'a card') return { kind: 'discard', n: 1 };
  if (t === 'a card at random') return { kind: 'discard', n: 1, random: true };
  const m = /^an? ((?:[a-z]+, )*[a-z]+,? or [a-z]+) card$/.exec(t);
  if (m) {
    const types = m[1].split(/,\s*(?:or\s+)?|\s+or\s+/).map(s => s.trim()).filter(Boolean);
    if (types.every(x => /^(artifact|creature|enchantment|instant|sorcery|land|planeswalker)$/.test(x))) return { kind: 'discard', n: 1, types, what: m[1] + ' card' };
  }
  return null;
}
/** One cost part ("{2}", "Pay 3 life", "Discard a card", "Sacrifice two permanents", …) or null. */
function part(t, where) {
  t = String(t || '').trim().replace(/\.$/, '');
  let m;
  if ((m = /^((?:\{\d+\})+)$/.exec(t))) return { kind: 'mana', mana: m[1] };
  if (/^\{x\}$|^x$/i.test(t)) {
    const w = /where x is (.+?)\.?$/i.exec(where || '');
    return w ? { kind: 'manaX', formula: w[1].trim() } : null;
  }
  if ((m = /^pay (\d+) life$/i.exec(t))) return { kind: 'life', n: +m[1] };
  if (/^pay life equal to (?:this creature|[a-z0-9 ,'-]+?)'s power$/i.test(t)) return { kind: 'lifePower' };
  if ((m = /^discard (.+)$/i.exec(t))) return discardSpec(m[1]);
  if ((m = /^sacrifice (.+)$/i.exec(t))) { const s = sacFilter(m[1]); return s ? Object.assign({ kind: 'sacrifice' }, s) : null; }
  if ((m = /^get (\w+) poison counters?$/i.exec(t)) && num(m[1])) return { kind: 'poison', n: num(m[1]) };
  if ((m = /^collect evidence (\d+)$/i.exec(t))) return { kind: 'evidence', n: +m[1] };
  if ((m = /^blight (\d+)$/i.exec(t))) return { kind: 'blight', n: +m[1] };
  return null;      // waterbend (the payer's choice of what to tap is not offered to the person), anything else
}
/**
 * A ward cost from the words after "ward" ("{2}", "—Pay 3 life.", "Pay 2 life", "—{2}, Pay 2 life.", "—Discard a card
 * or pay {2}."). `where`: the sentence, for "where X is …". Returns { text, alts: [[part, …], …] } (one alternative unless
 * the cost says "or"), or null when it is not read.
 */
function parseCost2(raw, where) {
  let t = String(raw || '').replace(/^\s*[—–-]\s*/, '').replace(/^"|"$/g, '').trim().replace(/[."]+$/, '').trim();
  if (!t) return null;
  const text = t;
  // "Discard a card or pay {2}": two ways to pay (the payer picks one).
  const orM = /^(discard a card) or (pay (?:\{\d+\})+)$/i.exec(t);
  const alts = orM ? [[orM[1]], [orM[2].replace(/^pay /i, '')]] : [t.split(/,\s*(?=pay\b|\{)/i)];
  const out = [];
  for (const words of alts) {
    const parts = words.map(w => part(w.replace(/^pay (\{)/i, '$1'), where));
    if (parts.some(p => !p)) return null;
    out.push(parts);
  }
  return { text, alts: out };
}

/**
 * The printed ward instances of one face: from its keyword lines ("Ward {2}", "Flying, ward {1}", "Ward—Pay 3 life.",
 * "Menace, ward {2}, haste"), reminder text removed. [{ text, alts } | { text, unread: true }].
 */
const KW_SEG = /^[a-z][a-z' -]*?(?: (?:\{[^}]+\})+| \d+)?$/i;
function printedLines(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    const l = line.replace(/\s*\([^)]*\)/g, '').trim();
    const m = /(^|,\s*)ward(?=\s*[{—–-]|\s+\d)/i.exec(l);
    if (!m) continue;
    const pre = l.slice(0, m.index).split(/,\s*/).filter(Boolean);
    if (!pre.every(s => KW_SEG.test(s.trim()) && !/\b(has|have|gets?|gains?|is|are|with)\b/i.test(s))) continue;
    let rest = l.slice(m.index + m[0].length).trim();
    let cost;
    if (/^[—–-]/.test(rest)) { cost = rest; rest = ''; }
    else { const c = /^((?:\{[^}]+\})+|\d+)(.*)$/.exec(rest); if (!c) continue; cost = /^\d+$/.test(c[1]) ? '{' + c[1] + '}' : c[1]; rest = c[2].trim(); }
    if (rest && !rest.replace(/^,\s*/, '').split(/,\s*/).every(s => KW_SEG.test(s.trim().replace(/\.$/, '')))) continue;
    out.push(cost);
  }
  return out;
}
function printed(def) {
  if (def.ward !== undefined) return def.ward;
  const text = def.faceText || def.text || '';
  let raws = printedLines(text);
  // A def with no printed text but the keyword (a face-down permanent's ward {2}, a token "with ward {2}").
  if (!raws.length && def.keywords && def.keywords.has('ward') && (!text || def.isToken)) {
    const p = def.keywords.get('ward') || (/\bward (\{\d+\})/i.exec(text) || [])[1];
    if (p) raws = [p];
  }
  def.ward = raws.map(r => parseCost2(r, text) || { text: String(r).replace(/^\s*[—–-]\s*/, ''), unread: true });
  return def.ward;
}

/** The cost of a granted instance: the effect's parameter, else the ward words of its ability's text. */
function grantedCost(e, recText) {
  const t = String(recText || '');
  let raw = e.keyword_param != null && String(e.keyword_param).trim() ? String(e.keyword_param).trim() : null;
  if (raw && /^x$/i.test(raw)) raw = '{X}';
  if (!raw || !/^(\{|[—–-]|pay|discard|sacrifice|get|collect|blight)/i.test(raw)) {
    const m = /\bward\s*((?:\{[^}]+\})+|[—–-][^"(\n]+?)(?=["(\n]|,? and\b|\.\s|\.?$)/i.exec(t);
    raw = m ? m[1] : raw;
  }
  return raw ? parseCost2(raw, t) : null;
}
const isWard = e => e && (e.op === 'grant_keyword' || e.op === 'grant_ability') && /^ward$/i.test(String(e.keyword || '').trim());

/**
 * The ward instances `o` has now, as its controller `h` sees it: [{ cost: {text, alts} | null, src }]. Printed ones (not if
 * it lost its abilities), each static of any player that gives it ward, each grant until end of turn.
 */
function instances(h, o) {
  if (!o || o.zone !== 'battlefield' || !o.def) return [];
  h = o.home || h;
  if (!h.hasKw(o, 'ward')) return [];
  const out = [];
  if (!o.neutered) for (const w of printed(o.def)) out.push({ cost: w.unread ? null : w, text: w.text, src: o });
  for (const ce of h.continuous()) {
    const e = ce.e;
    if (!isWard(e)) continue;
    if (ce.self ? ce.src !== o : !F.matches(h, ce.filter, o, ce.src, null, { basePT: true })) continue;
    if (e.condition && F.condition(h, e.condition, { src: ce.src, obj: o }) !== true) continue;
    out.push({ cost: grantedCost(e, ce.rec && ce.rec.a && ce.rec.a.text), text: String(e.keyword_param || ''), src: ce.src });
  }
  if (h.table) for (const { sg, ce } of h.table.crossEffects(h)) {
    const e = ce.e;
    if (!isWard(e) || !F.matches(sg, ce.filter, o, ce.src, null, { basePT: true })) continue;
    if (e.condition && F.condition(sg, e.condition, { src: ce.src, obj: o }) !== true) continue;
    out.push({ cost: grantedCost(e, ce.rec && ce.rec.a && ce.rec.a.text), text: String(e.keyword_param || ''), src: ce.src });
  }
  for (const m of o.mods || []) if (m.kw === 'ward') out.push({ cost: m.ward ? parseCost2(m.ward, m.wardText || '') : null, text: m.ward || '', src: o });
  if (!out.length) out.push({ cost: null, text: 'ward from a source not read', src: o });   // it has ward, but from where is not known
  return out;
}

// ── paying ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** How much an alternative asks right now (the X, the warded creature's power): concrete parts, or null if not readable. */
function concrete(h, o, parts) {
  const out = [];
  for (const p of parts) {
    if (p.kind === 'manaX') {
      const x = F.quantity(h, { kind: 'variable', formula: p.formula }, { src: o }, null);
      if (x == null || !Number.isFinite(x)) return null;
      out.push({ kind: 'mana', mana: '{' + Math.max(0, x) + '}' });
    } else if (p.kind === 'lifePower') {
      const pw = o.zone === 'battlefield' ? h.chars(o).power : (o.lastPower != null ? o.lastPower : null);
      if (pw == null) return null;
      out.push({ kind: 'life', n: Math.max(0, pw) });
    } else out.push(p);
  }
  return out;
}
/** Can `g` pay all these parts now? (119.4 life; 701.59b evidence; 701.68b blight.) */
function canPay(g, parts, reserve) {
  let mana = 0, life = 0;
  for (const p of parts) {
    if (p.kind === 'mana') mana += parseCost(p.mana).generic;
    else if (p.kind === 'life') life += p.n;
    else if (p.kind === 'discard') { if (g.you.hand.filter(c => !p.types || p.types.some(t => c.def.types.has(t))).length < p.n) return false; }
    else if (p.kind === 'sacrifice') { if (g.bf.filter(x => p.fits(g, x)).length < p.n) return false; }
    else if (p.kind === 'evidence') { if (g.you.graveyard.reduce((s, c) => s + (c.def.mv || 0), 0) < p.n) return false; }
    else if (p.kind === 'blight') { if (!g.bf.some(x => g.isCreature(x))) return false; }
  }
  if (life > 0 && (g.you.life < life || g.lifeFrozen())) return false;            // 119.4, 119.8: paying life needs that much, and life that can be lost
  if (mana > 0 && (g.available() - (reserve || 0) < mana || !g.planPay(parseCost('{' + mana + '}')))) return false;
  return true;
}
/** Pay the parts (choices by the payer's pilot: which card, which permanent). Returns true when everything was paid. */
function pay(g, parts, src) {
  const mana = parts.filter(p => p.kind === 'mana').reduce((s, p) => s + parseCost(p.mana).generic, 0);
  if (mana > 0) {
    const cost = parseCost('{' + mana + '}');
    const plan = g.pilot.planWardMana ? g.pilot.planWardMana(g, cost) : g.planPay(cost);
    if (!plan) return false;
    g.pay(plan); g.note(`    pays {${mana}} for ward`);
  }
  for (const p of parts) {
    if (p.kind === 'life') { if (p.n > 0) { g.loseLife(p.n); g.note(`    pays ${p.n} life for ward`); } }
    else if (p.kind === 'discard') {
      const only = p.types ? c => p.types.some(t => c.def.types.has(t)) : null;
      if (p.random) { const hand = g.you.hand; const c = hand[Math.floor(g.rng() * hand.length)]; if (c) { g.note(`    discards ${c.def.name} at random (ward)`); g.discard(c); } }
      else for (const c of g.pilot.chooseDiscard(g, p.n, null, only ? { only } : undefined)) g.discard(c);
    } else if (p.kind === 'sacrifice') {
      const cands = g.bf.filter(x => p.fits(g, x));
      for (const x of g.pilot.chooseSacrifice(g, cands, p.n, src)) g.sacrifice(x);
    } else if (p.kind === 'poison') { g.you.poison = (g.you.poison || 0) + p.n; g.note(`    gets ${p.n} poison counters (ward)`); g.dirty(); }
    else if (p.kind === 'evidence') {
      const picks = g.pilot.chooseEvidence ? g.pilot.chooseEvidence(g, p.n) : evidencePick(g, p.n);
      for (const c of picks) g.move(c, 'exile');
      g.note(`    collects evidence ${p.n} (ward)`);
    } else if (p.kind === 'blight') {
      const cands = g.bf.filter(x => g.isCreature(x));
      const [c] = g.pilot.chooseBlight ? g.pilot.chooseBlight(g, cands, p.n) : g.pilot.chooseSacrifice(g, cands, 1, src);
      if (c) { g.addCounter(c, '-1/-1', p.n); g.note(`    puts ${p.n} -1/-1 counter${p.n > 1 ? 's' : ''} on ${c.def.name} (blight)`); g.sba(); }
    }
  }
  return true;
}
/** The fewest, cheapest graveyard cards whose mana values add up to n (collect evidence for the AI). */
function evidencePick(g, n) {
  const gy = g.you.graveyard.slice().sort((a, b) => (b.def.mv || 0) - (a.def.mv || 0));
  const out = []; let s = 0;
  for (const c of gy) { if (s >= n) break; out.push(c); s += c.def.mv || 0; }
  // drop the biggest picks that are not needed, smallest-first replacement is not worth it here
  return out;
}
/** Words for a cost the payer sees ("{2}", "3 life", "discard a card"). */
function words(parts) {
  return parts.map(p => p.kind === 'mana' ? p.mana : p.kind === 'manaX' ? '{X}, where X is ' + p.formula : p.kind === 'lifePower' ? "life equal to its power" : p.kind === 'life' ? p.n + ' life' : p.kind === 'discard' ? 'discard ' + (p.random ? 'a card at random' : p.what ? 'an ' + p.what : p.n === 1 ? 'a card' : p.n + ' cards')
    : p.kind === 'sacrifice' ? 'sacrifice ' + (p.n === 1 ? (/^[aeiou]/i.test(p.what) ? 'an ' : 'a ') + p.what : p.n + ' ' + p.what) : p.kind === 'poison' ? p.n + ' poison counters'
      : p.kind === 'evidence' ? 'collect evidence ' + p.n : p.kind === 'blight' ? 'blight ' + p.n : '?').join(' and ');
}

// ── the trigger ─────────────────────────────────────────────────────────────────────────────────────────────────────
const WARD_REC = { a: { kind: 'triggered', trigger: { event: 'becomes_target', controller_scope: 'you' }, effects: [], text: 'Ward' }, idx: 'ward', keyword: true,
  run: (h, ctx) => resolve(h, ctx) };

/**
 * `caster` (a Game) controls a spell or ability whose announced targets are `objs`; `ictx` is its ctx (the stack item is
 * found by it on resolution). Queue one ward trigger per instance on each targeted permanent an opponent of `caster`
 * controls.
 */
function trigger(caster, objs, ictx) {
  if (!caster.table || !ictx) return;
  for (const x of new Set(objs)) {
    if (!x || x.kind || x.zone !== 'battlefield' || !x.def) continue;
    const h = x.home || caster;
    if (h === caster || h.eliminated) continue;
    for (const w of instances(h, x)) {
      if (!w.cost) { h.skip(x.def.frontName || x.def.name, 'ward: cost not read (' + (w.text || 'none') + ')'); continue; }
      h.queue.push({ src: x, rec: WARD_REC, evt: { obj: x, controller: 'you', event: 'becomes_target', ward: w.cost, payer: caster, itemCtx: ictx } });
    }
  }
}
function resolve(h, ctx) {
  const evt = ctx.evt || {}, T = h.table, x = evt.obj, payer = evt.payer;
  const item = T && T.stack.find(it => it.ctx === evt.itemCtx);
  if (!item || !payer || payer.eliminated) { h.note(`    ${x ? x.def.name : 'ward'}: the spell or ability is gone`); return; }
  const what = item.kind === 'spell' ? item.obj.def.name : (item.label || 'that ability');
  const alts = evt.ward.alts.map(a => concrete(h, x, a)).filter(Boolean);
  if (!alts.length) { h.skip(x.def.frontName || x.def.name, 'ward: cost not read (' + evt.ward.text + ')'); return; }
  const payable = alts.filter(a => canPay(payer, a));
  const info = { item, src: x, by: h, what, cost: evt.ward, alts, payable, uncounterable: item.kind === 'spell' && T.uncounterable(item) };
  let choice = null;
  if (payable.length) {
    const r = payer.pilot.payWard ? payer.pilot.payWard(payer, payable, info) : payable[0];
    choice = r === true ? payable[0] : (r && payable.includes(r) ? r : null);
  }
  if (choice && pay(payer, choice, x)) { h.note(`    ${payer.name} pays ${words(choice)} for ${x.def.name}'s ward`); return; }
  h.note(`    ${payer.name} does not pay ${evt.ward.alts.map(a => words(a)).join(' or ')} for ${x.def.name}'s ward`);
  if (item.kind === 'spell') T.counter(item, h);
  else { const i = T.stack.indexOf(item); if (i >= 0) { T.stack.splice(i, 1); item.g.note(`    ${what}'s ability is countered (ward)`); } }
}

// ── the AI's view of a target's ward (pilot.js) ────────────────────────────────────────────────────────────────────
/** For `g` choosing to target `o`: [the concrete alternatives of each instance], or null if some instance can't be paid. */
function costFor(g, o, reserve) {
  const h = o.home || g;
  if (h === g) return [];
  const out = [];
  for (const w of instances(h, o)) {
    if (!w.cost) return null;
    const alts = w.cost.alts.map(a => concrete(h, o, a)).filter(a => a && canPay(g, a, reserve));
    if (!alts.length) return null;
    out.push(alts);
  }
  return out;
}

// ── the deck check ──────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * What of this card's ward the kernel does not play: [reason]. Every sentence that names ward (reminder text aside) must be
 * a printed keyword line read here, or a static/ability of the card data granting ward with a cost read here, or a Role
 * (Role tokens). Anything else is recorded, so a card with an unmodelled ward variant does not pass.
 */
// Cards whose ward is granted by an activated or triggered ability (grant_keyword → a mod with the cost), each played in
// scripts/sim-playtest-w1-test.js.
const GRANT_VERIFIED = new Set(['Hall of Storm Giants']);   // Dancing Sword: its trigger does not make it a creature (left flagged)
function audit(def) {
  const out = [];
  for (const d of [def, def.backDef].filter(Boolean)) {
    const text = String(d.faceText || d.text || '');
    for (const w of printed(d)) if (w.unread) out.push('ward: cost not read (' + w.text.slice(0, 50) + ')');
    const recs = [].concat(d.statics, d.triggers, d.activated, d.replacements, d.loyaltyAbilities || []);
    const grants = recs.filter(r => (r.a.effects || []).some(function deep(e) { return isWard(e) || (e.sub || []).some(deep) || (e.modes && e.modes.options || []).some(o => o.some(deep)); }));
    for (const line of text.split('\n')) {
      const own = line.replace(/\s*\([^)]*\)/g, '').trim();
      if (!/\bward\b/i.test(own)) continue;
      if (printedLines(own).length) continue;                             // a keyword line (read above)
      if (/\bRole token\b/i.test(own)) continue;                         // Role tokens (their own reading)
      if (/\bemblem\b/i.test(own)) { out.push('ward: granted by an emblem: not modelled'); continue; }
      for (const s of own.split(/(?<=\.)\s+(?=[A-Z•])/)) {
        if (!/\bward\b/i.test(s)) continue;
        // "Create a 1/1 … token with ward {2}" (Fugitive of the Judoon): the token's own text, read by tokenDef.
        const deepTok = list => (list || []).some(e => (e.op === 'create_token' && e.token && printedLines(e.token.abilities_text || '').some(x => parseCost2(x, ''))) || deepTok(e.sub));
        if (/\btokens? with ward\b/i.test(s) && recs.some(rr => deepTok(rr.a.effects))) continue;
        const r = grants.find(rr => { const t = String(rr.a.text || ''); return t && (s.includes(t.replace(/\s*\([^)]*\)/g, '').trim().slice(0, 40)) || t.includes(s.slice(0, 40))); });
        if (!r) { out.push('ward: not read: ' + s.slice(0, 80)); continue; }
        const e = (function find(list) { for (const e of list || []) { if (isWard(e)) return e; const f = find(e.sub) || (e.modes && e.modes.options || []).map(find).find(Boolean); if (f) return f; } return null; })(r.a.effects);
        if (!grantedCost(e, r.a.text)) out.push('ward: cost not read: ' + s.slice(0, 80));
        else if (!d.statics.includes(r) && !(e.op === 'grant_keyword' && GRANT_VERIFIED.has(def.frontName || def.name))) out.push('ward: granted by an ability, not verified by a kernel scenario: ' + s.slice(0, 80));
      }
    }
  }
  return [...new Set(out)];
}

module.exports = { WARD_REC, trigger, instances, printed, printedLines, parseCost: parseCost2, grantedCost, costFor, canPay, concrete, pay, words, audit, isWard };
