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

// The printed wording is read in read/ward.js (P38b); read/keyword.js puts it on def.rdKw.ward.
const { printed, printedLines, parseCost: parseCost2 } = require('./read/ward');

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
    else if (p.kind === 'waterbend') { mana += Math.max(0, p.n - g.waterHelpers(null).length); }   // tapped helpers pay {1} each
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
      let cands = g.bf.filter(x => p.fits(g, x));
      // (twin-a3 a2306 game 10: Ygra, Eater of All's "Ward—Sacrifice a Food" paid with Trophy Mage, the one creature the payer's own
      // Waterbender's Restoration on the stack aimed at, which then fizzled) the AI keeps what its own spells and abilities aim at, while it can
      if (!g.isHuman && g.table && g.aimedBy) { const aimed = new Set(); for (const it of g.table.stack) if (it && it.g === g && it.ctx) try { for (const o of g.aimedBy(it.ctx)) aimed.add(o); } catch (_) { /* none */ }
        const free = cands.filter(x => !aimed.has(x)); if (free.length >= p.n && free.length < cands.length) cands = free; }
      for (const x of g.pilot.chooseSacrifice(g, cands, p.n, src)) g.sacrifice(x);
    } else if (p.kind === 'poison') { g.you.poison = (g.you.poison || 0) + p.n; g.note(`    gets ${p.n} poison counters (ward)`); g.dirty(); }
    else if (p.kind === 'evidence') {
      const picks = g.pilot.chooseEvidence ? g.pilot.chooseEvidence(g, p.n) : evidencePick(g, p.n);
      for (const c of picks) g.move(c, 'exile');
      g.note(`    collects evidence ${p.n} (ward)`);
    } else if (p.kind === 'waterbend') {
      if (!g.payWaterbend(p.n)) return false;
      g.note(`    waterbends {${p.n}} for ward`);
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
      : p.kind === 'evidence' ? 'collect evidence ' + p.n : p.kind === 'blight' ? 'blight ' + p.n : p.kind === 'waterbend' ? 'waterbend {' + p.n + '}' : '?').join(' and ');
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
    if (caster.table.locked(h, 'no_ward') && h.isCreature(x)) { caster.note(`    ${x.def.name}'s ward doesn't trigger (${caster.table.locked(h, 'no_ward')[0].o.def.name})`); continue; }   // P54k: Nowhere to Run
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
  const info = { item, src: x, by: h, what, cost: evt.ward, alts, payable, uncounterable: T.uncounterable(item) };
  let choice = null;
  if (payable.length) {
    const r = payer.pilot.payWard ? payer.pilot.payWard(payer, payable, info) : payable[0];
    choice = r === true ? payable[0] : (r && payable.includes(r) ? r : null);
  }
  if (choice && pay(payer, choice, x)) { h.note(`    ${payer.name} pays ${words(choice)} for ${x.def.name}'s ward`); return; }
  h.note(`    ${payer.name} does not pay ${evt.ward.alts.map(a => words(a)).join(' or ')} for ${x.def.name}'s ward`);
  if (item.kind === 'spell') T.counter(item, h);
  else if (T.uncounterable(item)) item.g.note(`    ${what} can't be countered`);   // T99: "Spells and abilities can't be countered."
  else { const i = T.stack.indexOf(item); if (i >= 0) { T.stack.splice(i, 1); item.g.note(`    ${what}'s ability is countered (ward)`); } }
}

// ── the AI's view of a target's ward (pilot.js) ────────────────────────────────────────────────────────────────────
/** For `g` choosing to target `o`: [the concrete alternatives of each instance], or null if some instance can't be paid. */
function costFor(g, o, reserve) {
  const h = o.home || g;
  if (h === g) return [];
  // (P54k, Nowhere to Run: "Ward abilities of those creatures don't trigger": no ward to pay, as trigger() above has it)
  try { if (g.table && g.table.locked(h, 'no_ward') && h.isCreature(o)) return []; } catch (_) { /* no lock */ }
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
const GRANT_VERIFIED = new Set(['Hall of Storm Giants', 'Dancing Sword']);   // (e3e415 Dancing Sword: its trigger now makes it a creature, read/change_type.js; sim-part-trip3-test row)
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
      // e2 (Teferi Akosa of Zhalfir: 'You get an emblem with "Knights you control get +1/+0 and have ward {1}."'): an emblem read
      // as a standing static (read/grant_ability.js formOf 'emblem' how 'static'; Game#addEmblem): its ward a continuous grant
      if (/\bemblem\b/i.test(own) && recs.some(r => (r.a.effects || []).some(e => { if (e.op !== 'grant_ability' || !(e.sub || []).some(x => isWard(x) && grantedCost(x, ''))) return false;
        try { const f = require('./read/grant_ability').formOf(r.a, e, d); return !!f && f.form === 'emblem' && f.how === 'static'; } catch (_) { return false; } }))) continue;
      if (/\bemblem\b/i.test(own)) { out.push('ward: granted by an emblem: not modelled'); continue; }
      for (const s of own.split(/(?<=\.)\s+(?=[A-Z•])/)) {
        if (!/\bward\b/i.test(s)) continue;
        // c5 (Shay Cormac): "… lose hexproof, indestructible, protection, shroud, and ward until end of turn": a loss of ward (Game
        // layer 6 lose:ward drops the keyword, so instances() finds none); (Nowhere to Run) "Ward abilities of those creatures don't
        // trigger.": read/restriction.js no_ward, asked by trigger() above
        if (/\blose (?:(?:hexproof|indestructible|protection|shroud|flying|all abilities|[a-z]+),? )*(?:and )?ward until end of turn\.?$/i.test(s) && recs.some(rr => (rr.a.effects || []).some(e => e.op === 'restriction'))) continue;
        if (/^ward abilities of those creatures don'?t trigger\.?$/i.test(s.trim()) && (d.restrictions || []).concat(recs.map(rr => rr.a)).some(x => /ward abilities of those creatures don'?t trigger/i.test(String(x && x.text || '')))) continue;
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
