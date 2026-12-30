'use strict';
// engine2/sim — mana costs, produced mana, and the payment solver. Pure; no DOM, no DB.
//
// A mana UNIT is a string of the colours it can be spent as: 'R', 'C', 'WU' (either),
// 'WUBRG' (any). Any unit pays generic. A PIP is the same shape from the cost side:
// 'R' needs a unit containing R; 'WU' (hybrid) accepts either; 'C' needs colourless.
// (parseCost follows the shape of the old js/engine/engine-mana.js parseMana.)

const COLORS = ['W', 'U', 'B', 'R', 'G'];

function parseCost(str) {
  // Phyrexian pips (107.4f) are listed in `phy` (each the colours it can be paid with) and counted as 2 life each by
  // default; `phyWay(cost, k)` pays the first k with mana instead (the player's choice as the cost is paid, 601.2h).
  const cost = { generic: 0, pips: [], x: 0, life: 0, mv: 0, raw: str || '', phy: [] };
  for (const tok of String(str || '').match(/\{[^}]+\}/g) || []) {
    const t = tok.slice(1, -1).toUpperCase();
    if (/^\d+$/.test(t)) { cost.generic += +t; cost.mv += +t; }
    else if (t === 'X') cost.x++;
    else if (t === 'S') { cost.pips.push('S'); cost.mv++; }   // T119: {S} is paid only with mana from a snow source (107.4h; planOnce)
    else if (/^[WUBRGC]$/.test(t)) { cost.pips.push(t); cost.mv++; }
    else if (/^[WUBRG]\/P$/.test(t)) { cost.life += 2; cost.mv++; cost.phy.push(t[0]); }            // Phyrexian: 2 life unless phyWay
    else if (/^[WUBRG]\/[WUBRG]$/.test(t)) { cost.pips.push(t[0] + t[2]); cost.mv++; }
    else if (/^[WUBRG]\/[WUBRG]\/P$/.test(t)) { cost.life += 2; cost.mv++; cost.phy.push(t[0] + t[2]); }
    else if (/^2\/[WUBRG]$/.test(t)) { cost.pips.push(t[2]); cost.mv += 2; (cost.two = cost.two || []).push(t[2]); }   // twobrid: the colour, or {2} (twoWay)
    else if (/^C\/[WUBRG]$/.test(t)) { cost.pips.push('C' + t[2]); cost.mv++; }
  }
  return cost;
}

function cloneCost(c) { const o = { generic: c.generic, pips: c.pips.slice(), x: c.x, life: c.life, mv: c.mv, raw: c.raw, phy: (c.phy || []).slice() }; if (c.phyMana) o.phyMana = c.phyMana; if (c.two) o.two = c.two.slice(); return o; }
/** Monocoloured hybrid ({2/W}, 107.4e): the cost with k of its twobrid symbols paid as {2} instead of their colour. */
function twoWay(c, k) {
  const o = cloneCost(c), n = Math.max(0, Math.min(k | 0, (c.two || []).length));
  for (let i = 0; i < n; i++) { const j = o.pips.indexOf(o.two[0]); if (j >= 0) o.pips.splice(j, 1); o.generic += 2; o.two.shift(); }
  return o;
}
/** The cost with its first k Phyrexian pips paid with mana (a pip of that colour) instead of 2 life each. */
function phyWay(c, k) {
  const o = cloneCost(c), n = Math.max(0, Math.min(k | 0, (c.phy || []).length));
  for (let i = 0; i < n; i++) { o.pips.push(o.phy[i]); o.life -= 2; }
  o.phy = o.phy.slice(n); o.phyMana = (c.phyMana || 0) + n;
  return o;
}

// What an add_mana effect's mana field produces, as units (the words are read in engine2/sim/read/add_mana.js, `produced`).
// `identity` is the commander's colour identity string (e.g. 'R', 'WUB'); `anyUnit` is the unit a non-fixed field makes
// ('WUBRG' for any colour), else the identity. Effects read on load carry e.rd: use RM.units(e.rd, n, env) for those.
function parseProduced(mana, n, identity, anyUnit) { return require('./read/add_mana').produced(mana, n, identity, anyUnit); }

// T40: a unit holding NO_GENERIC ('n', never a colour) may pay coloured pips only ("This mana can't be spent to pay generic
// mana costs", Jegantha, the Wellspring): kept on the unit so the restriction follows it into the pool.
const NO_GENERIC = 'n';
const unitPays = (unit, pip) => { for (const c of pip) if (unit.includes(c)) return true; return false; };
// Narrow units first, so flexible mana is kept for later pips.
// T119: a {S} pip (107.4h) takes one unit made by a snow permanent; T122: floating mana only when its unit says it was (tagUnit).
// T122: floating mana keeps where it came from: a unit in the pool is a plain colour string, or (tagUnit) a String object
// with a record: `only` (106.6: "Spend this mana only to …": a test (g, spendOn) -> bool; spendOn is the spell, or
// { abilityOf, rec } for an ability's cost), `snow` (made by a snow source, 107.4h: it may pay {S}), `grant` (a rider for the
// spell it pays for: "that spell can't be countered") and `from` (the permanent that made it). A unit with no record stays a
// plain string. planPayment spends a unit with `only` only where its `poolOk` says so (no poolOk: never).
const isSnowObj = o => !!(o && o.def && o.def.supertypes && o.def.supertypes.has('snow'));
function tagUnit(u, rec) {
  if (!rec || !(rec.only || rec.snow || rec.grant)) return u;
  const t = new String(String(u));
  if (rec.only) t.only = rec.only;
  if (rec.snow) t.snow = true;
  if (rec.grant) t.grant = rec.grant;
  if (rec.from) t.from = rec.from;
  return t;
}
/** The record a unit made by source entry `s` (Game#sources) carries into the pool: its restriction, snow, rider. */
const srcRec = s => (s ? { only: s.only || null, snow: isSnowObj(s.obj), grant: s.grant || null, from: s.obj || null } : null);
const snowUnit = x => (x.src ? isSnowObj(x.src.obj) : !!(x.u && x.u.snow));
const flex = u => (String(u) === 'C' ? 0 : u.length);

/**
 * Plan a payment. `pool` is floating units; `sources` is [{ id, units, oneShot }] of
 * untapped mana sources (tapping one yields ALL its units). Returns null if unpayable,
 * else { tap: [source ids], poolAfter: [units left floating] }.
 */
function planPayment(cost, pool, sources, poolOk) {
  // Sources with an input cost (Signets: "{1}, {T}: Add {B}{R}") add that much generic to
  // the bill when they are tapped; iterate until the bill covers the inputs of what is used.
  let extra = 0, extraPips = [];
  for (let iter = 0; iter < 6; iter++) {
    const c = extra || extraPips.length ? { generic: cost.generic + extra, pips: cost.pips.concat(extraPips) } : cost;
    const r = planOnce(c, pool, sources, poolOk);
    if (!r) return null;
    const usedSrc = sources.filter(s => r.tap.includes(s.id));
    const need = usedSrc.reduce((n, s) => n + (s.input || 0), 0);
    const needPips = usedSrc.flatMap(s => s.inputPips || []);
    if (need <= extra && needPips.length <= extraPips.length) {
      // An input cannot be paid with the source's own mana: something else must start the chain.
      if (need + needPips.length > 0 && pool.length + usedSrc.filter(s => !s.input).reduce((n, s) => n + s.units.length, 0) < 1) return null;
      // e2 (Grinning Ignus: "{R}, Return this creature …: Add {C}{C}{R}"): an input's coloured pips are paid by mana of that colour
      // from the pool or another source used here, never by the source's own output
      for (const s of usedSrc) { if (!(s.inputPips || []).length) continue;
        const rest = pool.map(String).concat(usedSrc.filter(o => o !== s).flatMap(o => o.units.map(String)));
        for (const pip of s.inputPips) { const i = rest.findIndex(u => unitPays(u, String(pip))); if (i < 0) return null; rest.splice(i, 1); } }
      // T342: a source that doubles the pool (Doubling Cube, Game#sources doublePool) made its units from the pool as it is: its
      // input is paid first by mana from other sources tapped for this payment (generic units they paid), so that pool stays whole
      // T342: a cost "Tap X untapped tokens you control" (Hazel, Game#manaVary tapOthers): X of them that this payment does not
      // also use as mana sources of their own (a tapped Treasure is not tapped again for its mana)
      if (usedSrc.some(s => s.tapOthers && s.tapOthers.objs.filter(o => !usedSrc.some(u => u.obj === o)).length < s.tapOthers.k)) return null;
      const dps = usedSrc.filter(s => s.doublePool);
      if (dps.length && (r.spentUnits || []).filter(x => x.pip === null && x.src != null && !dps.some(s => s.id === x.src)).length < need + needPips.length) return null;
      return r;
    }
    extra = Math.max(extra, need); if (needPips.length > extraPips.length) extraPips = needPips;
  }
  return null;
}

function planOnce(cost, pool, sources, poolOk) {
  const need = cost.generic + cost.pips.length;
  // T122: floating mana with a spending restriction pays only what its restriction allows (kept in the pool otherwise)
  const kept = pool.filter(u => u && u.only && !(poolOk && poolOk(u)));
  if (kept.length) pool = pool.filter(u => !kept.includes(u));
  let have = pool.length;
  for (const s of sources) have += s.units.length;
  if (have < need) return null;

  // Flat unit list: pool first, then sources ordered so cheap/narrow ones are used first.
  const order = sources.slice().sort((a, b) =>
    (a.punish || 0) - (b.punish || 0) ||   // (house C44: an opponent's permanent punishes this sacrifice, Game#sources)
    (a.oneShot ? 1 : 0) - (b.oneShot ? 1 : 0) ||
    (a.worth || 0) - (b.worth || 0) ||     // (house C52: a sacrificed token before a sacrificed card)
    (a.late || 0) - (b.late || 0) ||   // (house C71: a creature that could still attack this turn, Game#sources)
    (a.life || 0) - (b.life || 0) ||
    ((a.input || 0) + (a.inputPips || []).length) - ((b.input || 0) + (b.inputPips || []).length) ||
    Math.max(...a.units.map(flex), 0) - Math.max(...b.units.map(flex), 0) ||
    a.units.length - b.units.length);
  const units = [];
  pool.forEach(u => units.push({ u, src: null }));
  for (const s of order) for (const u of s.units) units.push({ u, src: s });

  // Coloured pips: bipartite matching (Kuhn), most-constrained pips first.
  const pips = cost.pips.slice().sort((a, b) => a.length - b.length);
  const owner = new Array(units.length).fill(-1);
  const tryPip = (p, seen) => {
    for (let i = 0; i < units.length; i++) {
      // c5c34c (Draugr Necromancer): 'R~S', a coloured symbol also payable with mana from a snow source (Game#spellCost snowAny)
      const pp = String(pips[p]), so = pp.endsWith('~S');
      if (seen[i] || !(pp === 'S' ? snowUnit(units[i]) : so ? snowUnit(units[i]) || unitPays(units[i].u, pp.slice(0, -2)) : unitPays(units[i].u, pp))) continue;
      seen[i] = true;
      if (owner[i] === -1 || tryPip(owner[i], seen)) { owner[i] = p; return true; }
    }
    return false;
  };
  for (let p = 0; p < pips.length; p++) if (!tryPip(p, new Array(units.length).fill(false))) return null;

  // Generic: floating mana, then leftovers of already-tapped sources, then colourless, then narrow.
  const used = new Set();
  owner.forEach((p, i) => { if (p !== -1 && units[i].src) used.add(units[i].src); });
  const spent = owner.map(p => p !== -1);
  let generic = cost.generic;
  const take = pred => { for (let i = 0; i < units.length && generic > 0; i++) {
    if (spent[i] || units[i].u.includes(NO_GENERIC) || !pred(units[i])) continue; spent[i] = true; generic--; if (units[i].src) used.add(units[i].src); } };
  take(x => !x.src);
  take(x => used.has(x.src));
  // Prefer sources that leave no waste: a 2-unit source only when 2+ generic remain.
  for (const s of order) { if (generic <= 0) break; if (used.has(s) || s.oneShot) continue;
    if (s.units.length <= generic && !s.late && s.units.every(u => u === 'C')) take(x => x.src === s); }   // (a late source: Game#sources)
  for (const s of order) { if (generic <= 0) break; if (used.has(s)) continue; if (s.units.length <= generic) take(x => x.src === s); }
  take(() => true);
  if (generic > 0) return null;

  // T122: what a tapped source makes beyond the payment floats with its record (restriction, snow, rider)
  const poolAfter = kept.slice();
  units.forEach((x, i) => { if (!spent[i] && (!x.src || used.has(x.src))) poolAfter.push(x.src ? tagUnit(x.u, srcRec(x.src)) : x.u); });
  // What was spent, unit by unit, as the colours each could have been (a pip's unit only as that pip's colours):
  // "if {G} was spent to cast this spell", "if at least three red mana was spent".
  // spentUnits: each unit spent, with the pip it paid (null: generic) and its source id (null: floating mana). Game#cast
  // settles each into the one colour it was spent as (Game#settleSpent).
  const spentUnits = [];
  units.forEach((x, i) => { if (spent[i]) spentUnits.push({ u: x.u, pip: owner[i] !== -1 ? pips[owner[i]] : null, src: x.src ? x.src.id : null, grant: (x.src ? (x.src.grantNotC && owner[i] !== -1 && pips[owner[i]] === 'C' ? null : x.src.grant) : x.u && x.u.grant) || null }); });   // T122: grant = the unit's rider (tw a91: not a merged Cavern's {C})
  return { tap: [...used].map(s => s.id), poolAfter, spentUnits };
}

const COLOUR_WORD = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G', colorless: 'C' };
const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
/**
 * What a card's text wants the mana spent on it to be: "if {G} was spent to cast this spell" → [{ c: 'G', n: 1 }], "if at
 * least three red mana was spent" (adamant) → [{ c: 'R', n: 3 }], "at least three mana of the same color" → [{ same: 3 }].
 * Each entry is one condition. Cached on the def.
 */
function spentNeeds(def) {
  if (!def) return [];
  if (def._spentNeeds) return def._spentNeeds;
  const t = String(def.text || '').toLowerCase(), out = [];
  for (const m of t.matchAll(/if ((?:\{[wubrgc]\})+) (?:was|were) spent to cast (?:it|this spell)/g)) { const cs = m[1].match(/[wubrgc]/g).map(c => c.toUpperCase()); out.push({ all: cs }); }
  for (const m of t.matchAll(/at least (\w+) (white|blue|black|red|green|colorless) mana was spent to cast (?:it|this spell)/g)) { const n = NUMW[m[1]] || +m[1]; if (n) out.push({ c: COLOUR_WORD[m[2]], n }); }
  for (const m of t.matchAll(/at least (\w+) mana of the same colou?r was spent to cast (?:it|this spell)/g)) { const n = NUMW[m[1]] || +m[1]; if (n) out.push({ same: n }); }
  def._spentNeeds = out;
  return out;
}
/** `cost` made stricter so a payment of it meets `need` (generic and hybrid turned into that colour), or null. */
function costFor(cost, need) {
  const want = need.all ? need.all.reduce((m, c) => (m[c] = (m[c] || 0) + 1, m), {}) : { [need.c]: need.n };
  const c = cloneCost(cost);
  for (const col of Object.keys(want)) {
    let have = c.pips.filter(p => p === col).length;
    for (let i = 0; i < c.pips.length && have < want[col]; i++) if (c.pips[i].length > 1 && c.pips[i].includes(col)) { c.pips[i] = col; have++; }
    while (have < want[col] && c.generic > 0) { c.generic--; c.pips.push(col); have++; }
    if (have < want[col]) return null;
  }
  return c;
}
/** Stricter versions of `cost` to try first so the payment meets the card's own mana-spent conditions (all of them, then each). */
function costsFor(def, cost) {
  const needs = spentNeeds(def), out = [];
  if (!needs.length) return out;
  const expand = n => n.same ? ['W', 'U', 'B', 'R', 'G'].map(c => ({ c, n: n.same })) : [n];
  if (needs.length > 1) { let c = cost; for (const n of needs) { if (!c) break; c = n.same ? null : costFor(c, n); } if (c) out.push(c); }
  for (const n of needs) for (const v of expand(n)) { const c = costFor(cost, v); if (c) out.push(c); }
  return out;
}

module.exports = { tagUnit, srcRec, isSnowObj, NO_GENERIC, COLORS, parseCost, cloneCost, phyWay, twoWay, parseProduced, planPayment, unitPays, spentNeeds, costsFor };
