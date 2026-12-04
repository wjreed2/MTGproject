'use strict';
// engine2/sim — ObjectFilter matching, quantities and conditions against live game state.
// Free-text residue is interpreted through a small phrase table; anything left over is
// treated as NOT matching and logged, so an unreadable filter can never speed a deck up.

const lc = s => String(s || '').toLowerCase();

const NEUTRAL = /\b(a|an|the|target|targets|card|cards|spell|spells|permanent|permanents|creature|creatures|you control|you own|your|up to (one|two|three|four|five|x|\d+)|one|two|three|another|each|all|any|number of|of|that|this|it|its|on the battlefield|from your graveyard|in your graveyard|from your hand|in your library|land|lands|artifact|artifacts|enchantment|enchantments|token|tokens|player|players|planeswalker|planeswalkers|or|and|with|other)\b/g;

const textCache = new Map();
function interpretText(text) {
  const key = lc(text).trim();
  if (textCache.has(key)) return textCache.get(key);
  let rest = key;
  const preds = [];
  const eat = (re, fn) => { if (re.test(rest)) { rest = rest.replace(re, ' '); if (fn) preds.push(fn); return true; } return false; };
  eat(/\b(equipped|enchanted|fortified) (creature|permanent|land|artifact)\b/g, (g, o, src) => !!src && src.attachedTo === o);
  eat(/\b(an opponent controls|you don'?t control|that player controls|your opponents control|they control)\b/g, () => false);
  eat(/\bnon-?legendary\b/g, (g, o) => !o.def.isLegendary);
  eat(/\blegendary\b/g, (g, o) => o.def.isLegendary);
  eat(/\bnon-?land\b/g, (g, o) => !o.def.isLand);
  eat(/\bnon-?creature\b/g, (g, o) => !o.def.isCreature);
  eat(/\bnon-?artifact\b/g, (g, o) => !o.def.types.has('artifact'));
  eat(/\bnon-?basic\b/g, (g, o) => !o.def.supertypes.has('basic'));
  eat(/\bbasic\b/g, (g, o) => o.def.supertypes.has('basic'));
  eat(/\bnon-?token\b/g, (g, o) => !o.isToken);
  eat(/\bhistoric\b/g, (g, o) => o.def.isLegendary || o.def.types.has('artifact') || o.def.subtypes.includes('Saga'));
  eat(/\bother attacking\b/g, (g, o, src, ref) => !!o.attacking && o !== (ref || src));
  eat(/\battacking\b/g, (g, o) => !!o.attacking);
  eat(/\buntapped\b/g, (g, o) => !o.tapped);
  eat(/\btapped\b/g, (g, o) => !!o.tapped);
  eat(/\b(shares?|sharing) (a|at least one) creature type with (it|that creature|your commander)\b/g, (g, o, src, ref) => {
    const r = /commander/.test(key) ? g.commander : (ref || src);
    return !!r && r.def.subLc.some(s => o.def.subLc.includes(s)); });
  eat(/\bof the chosen type\b|\bchosen type\b/g, (g, o) => !!g.chosenType && o.def.subLc.includes(g.chosenType));
  eat(/\bof the chosen colou?r\b|\bchosen colou?r\b/g, (g, o) => o.def.colors.some(c => g.identity.includes(c)));
  const kw = /\bwith (flying|haste|trample|menace|reach|vigilance|defender|lifelink|deathtouch|first strike|double strike|flash|infect)\b/g;
  let m;
  while ((m = kw.exec(key))) { const k = m[1]; preds.push((g, o) => g.hasKw(o, k)); }
  rest = rest.replace(kw, ' ');
  const kwNo = /\bwithout (flying|haste|defender)\b/g;
  while ((m = kwNo.exec(key))) { const k = m[1]; preds.push((g, o) => !g.hasKw(o, k)); }
  rest = rest.replace(kwNo, ' ');
  rest = rest.replace(NEUTRAL, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  const out = { preds, unknown: rest.length > 0 };
  textCache.set(key, out);
  return out;
}

const cmp = (v, c) => c.op === '<=' ? v <= c.n : c.op === '>=' ? v >= c.n : c.op === '<' ? v < c.n : c.op === '>' ? v > c.n : v === c.n;

/**
 * Does `obj` satisfy ObjectFilter `f`? `src` is the card bearing the ability, `ref` the
 * event object ("it"). opts.basePT uses printed P/T (to avoid recursion from statics).
 */
function matches(g, f, obj, src, ref, opts) {
  if (!f) return true;
  if (f.or_self && obj === src) return true;
  // A bare "this card" filter matches nothing else.
  if (f.or_self && !f.types && !f.sub && !f.text && !f.named && f.token == null && !f.colors && !f.mv_cmp && !f.power_cmp && !f.toughness_cmp) return false;
  if (f.controller === 'opp') return false;                       // opponents have no board in a goldfish
  if (f.other && obj === src) return false;
  const d = obj.def;
  const types = (f.types || []).map(lc).filter(t => t !== 'spell' && t !== 'card');
  if (types.length) {
    let ok = false;
    for (const t of types) {
      if (t === 'permanent') ok = ok || d.isPermanent;
      else if (t === 'token') ok = ok || !!obj.isToken;
      else if (t.startsWith('non')) { if (d.types.has(t.replace(/^non-?/, ''))) return false; ok = true; }
      else if (t === 'creature') ok = ok || (obj.zone === 'battlefield' ? g.isCreature(obj) : d.isCreature);
      else ok = ok || d.types.has(t);
    }
    if (!ok) return false;
  }
  if (f.sub && f.sub.length) {
    const want = f.sub.map(lc);
    if (!want.some(s => d.subLc.includes(s) || d.types.has(s))) return false;
  }
  if (f.tapped != null && !!obj.tapped !== !!f.tapped) return false;
  if (f.token != null && !!obj.isToken !== !!f.token) return false;
  if (f.named && lc(f.named) !== lc(d.name)) return false;
  if (f.colors && f.colors.length) {
    const cols = d.colors || [];
    if (!f.colors.some(c => (c === 'C' ? cols.length === 0 : cols.includes(c)))) return false;
  }
  if (f.mv_cmp && !cmp(d.mv, f.mv_cmp)) return false;
  if (f.power_cmp || f.toughness_cmp) {
    if (!d.isCreature) return false;
    const ch = opts && opts.basePT ? { power: (d.basePower || 0) + ((obj.counters && obj.counters['+1/+1']) || 0), toughness: (d.baseToughness || 0) + ((obj.counters && obj.counters['+1/+1']) || 0) } : g.chars(obj);
    if (f.power_cmp && !cmp(ch.power, f.power_cmp)) return false;
    if (f.toughness_cmp && !cmp(ch.toughness, f.toughness_cmp)) return false;
  }
  if (f.text) {
    const t = interpretText(f.text);
    if (t.unknown) { g.skip(src ? src.def.name : d.name, 'filter: ' + f.text); return false; }
    for (const p of t.preds) if (!p(g, obj, src, ref)) return false;
  }
  return true;
}

// Objects a filter ranges over (by its zone; battlefield by default).
function zoneOf(g, f, dflt) {
  const z = (f && f.zone) || dflt || 'battlefield';
  return g.you[z === 'stack' || z === 'command' ? 'battlefield' : z] || g.you.battlefield;
}
function select(g, f, src, ref, dfltZone) { return zoneOf(g, f, dfltZone).filter(o => matches(g, f, o, src, ref)); }

const WORD_NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

/** Resolve an IR quantity to a number, or null when it cannot be read (caller skips + logs). */
function quantity(g, n, ctx, dflt) {
  if (!n) return dflt === undefined ? 1 : dflt;
  if (n.kind === 'fixed') return n.value == null ? (dflt === undefined ? 1 : dflt) : n.value;
  if (n.kind === 'x') return ctx && ctx.x != null ? ctx.x : null;
  if (n.kind === 'count') return select(g, n.of || {}, ctx && ctx.src, ctx && ctx.evt && ctx.evt.obj).length;
  const f = lc(n.formula);
  const src = ctx && ctx.src;
  if (/cards? in your hand/.test(f)) return g.you.hand.length;
  if (/cards? in your graveyard/.test(f)) return g.you.graveyard.length;
  if (/your life total/.test(f)) return g.you.life;
  if (/any number/.test(f)) return Infinity;
  if (/^one mana\b/.test(f.trim())) return 1;
  if (/\bthat (many|much)\b|damage dealt this way|the damage dealt/.test(f) && ctx && ctx.evt && ctx.evt.amount != null) return ctx.evt.amount;
  if (/(that card'?s|its|the revealed card'?s|the exiled card'?s) mana value/.test(f) && ctx && ctx.last && ctx.last[0]) return ctx.last[0].def.mv;
  if (/^all( of them)?$/.test(f.trim())) return Infinity;
  if (src && /(\bits|'s|this creature'?s?|~'s) power\b/.test(f) && !/greatest|total|equipped|enchanted|sacrificed|target/.test(f)) return Math.max(0, g.chars(src).power);
  if (/number of creatures you control/.test(f)) return g.bf.filter(o => o.def.isCreature).length;
  if (/number of lands you control/.test(f)) return g.bf.filter(o => o.def.isLand).length;
  if (/number of artifacts you control/.test(f)) return g.bf.filter(o => o.def.types.has('artifact')).length;
  if (/number of opponents/.test(f)) return g.opps.filter(o => !o.dead).length;
  const m = /^\s*(\d+)\s*$/.exec(f) || /^\s*(a|an|one|two|three|four|five|six|seven|eight|nine|ten)\s*$/.exec(f);
  if (m) return WORD_NUM[m[1]] != null ? WORD_NUM[m[1]] : +m[1];
  return null;
}

const DEVOTION = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G', w: 'W', u: 'U', b: 'B', r: 'R', g: 'G' };
function metricValue(g, name, src) {
  const bf = g.bf;
  switch (name) {
    case 'creatures_you_control': return bf.filter(o => o.def.isCreature).length;
    case 'lands_you_control': return bf.filter(o => o.def.isLand).length;
    case 'artifacts_you_control': return bf.filter(o => o.def.types.has('artifact')).length;
    case 'enchantments_you_control': return bf.filter(o => o.def.types.has('enchantment')).length;
    case 'permanents_you_control': return bf.length;
    case 'tokens_you_control': return bf.filter(o => o.isToken).length;
    case 'cards_in_hand': case 'hand_size': return g.you.hand.length;
    case 'cards_in_graveyard': case 'graveyard_size': return g.you.graveyard.length;
    case 'life': case 'life_total': case 'your_life': return g.you.life;
    default: break;
  }
  let m = /^devotion_(?:to_)?([a-z]+)$/.exec(name);
  if (m && DEVOTION[m[1]]) { const c = DEVOTION[m[1]]; return bf.reduce((s, o) => s + o.def.cost.pips.filter(p => p.includes(c)).length, 0); }
  m = /^(.+)_counters?(?:_on_(?:this|self|it))?$/.exec(name);
  if (m && src) { const kind = m[1].replace(/_/g, ' '); const cs = src.counters || {};
    if (cs[kind] != null) return cs[kind];
    if (kind === 'plus1' || kind === '+1/+1') return cs['+1/+1'] || 0;
    if (Object.keys(cs).length === 0) return 0;
    return cs[kind] || 0; }
  return null;
}

/** true / false, or null when the condition cannot be evaluated (caller skips + logs). */
function condition(g, cond, ctx) {
  if (!cond) return true;
  const src = ctx && ctx.src;
  const metric = lc(cond.metric).replace(/\s+/g, '');
  const mm = /^([a-z0-9_+\/]+)(>=|<=|==|=|>|<)(\d+)$/.exec(metric);
  if (mm) { const v = metricValue(g, mm[1], src); if (v != null) return cmp(v, { op: mm[2] === '==' ? '=' : mm[2], n: +mm[3] }); }
  const t = lc(cond.text);
  if (/^(you may|may )/.test(t)) return true;
  if (/^if you do\b/.test(t)) return !!(ctx && ctx.prevDid);
  if (/\bkicked\b/.test(t)) return false;
  if (/unless (its controller|that player|they|any player|an opponent) pays?/.test(t)) return true;
  if (/enters untapped/.test(t)) return !!src && !src.tapped;
  const last = ctx && ctx.last && ctx.last[0];
  let m = /if it'?s an? ([a-z]+)(?: (creature|permanent))? card/.exec(t);
  if (m && last) {
    if (m[1] === 'permanent') return last.def.isPermanent;
    if (m[1] === 'land' || m[1] === 'creature' || m[1] === 'artifact' || m[1] === 'instant' || m[1] === 'sorcery' || m[1] === 'enchantment') return last.def.types.has(m[1]) && (!m[2] || last.def.types.has(m[2]) || m[2] === 'permanent');
    return last.def.subLc.includes(m[1]) && (!m[2] || m[2] === 'permanent' || last.def.types.has(m[2]));
  }
  m = /(?:it|this [a-z]+|~) has (\w+) or more ([a-z0-9+\/-]+) counters? on it/.exec(t);
  if (m && src) { const need = WORD_NUM[m[1]] != null ? WORD_NUM[m[1]] : parseInt(m[1], 10); if (Number.isFinite(need)) return ((src.counters || {})[m[2]] || 0) >= need; }
  m = /^(?:if|as long as) you control (?:a|an|another) ([a-z]+)$/.exec(t);
  if (m) return g.bf.some(o => o !== src && (o.def.subLc.includes(m[1]) || o.def.types.has(m[1])));
  if (/^(?:if|as long as) you control your commander$/.test(t)) return !!g.commander && g.commander.zone === 'battlefield';
  return null;
}

module.exports = { matches, select, quantity, condition, interpretText };
