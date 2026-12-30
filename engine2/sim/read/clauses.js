'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// Shared by the P20 readers (bounce, tuck, tap, untap): an ability's text cut into the clauses that do one thing, and each
// effect of one op given the clause it was filed from (its own words, or, when the data gave it none, the next clause of the
// ability with the op's verb that no other effect of that op claimed).

const lc = s => String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20 };
const num = w => (w == null ? null : /^\d+$/.test(w) ? +w : NUM[w] != null ? NUM[w] : null);

function listOf(effs, out) {
  for (const e of effs || []) {
    if (!e || typeof e !== 'object') continue;
    out.push(e);
    listOf(e.sub, out); listOf([].concat(e.then || []), out); listOf([].concat(e.else || []), out);
    if (e.modes && e.modes.options) for (const o of e.modes.options) listOf([].concat(o), out);
  }
  return out;
}

// The sentences of an ability (modes and lines apart), each without its activation cost, chapter number, ability word or
// trigger head.
function sentences(at) {
  const body = lc(at).replace(/\([^)]*\)/g, '');
  // (T326, U.S.S. Enterprise-C: no break after a one-letter abbreviation, "u.s.s. enterprise-c enters"; "scry x." still ends one)
  return body.split(/(?<=\.)(?<!(?:^|[^a-z])[a-wyz]\.)\s+|\s*•\s*|\n|(?<=—)\s+(?=[a-z])/).map(s => s.trim()).filter(Boolean).map(s => s
    .replace(/^[^:"]*?:\s+/, m => (/[{}]|^[+−-]?\d|\b(?:sacrifice|discard|pay|tap|untap|exile|remove|return|put|reveal|collect|forage)\b/.test(m) ? '' : m))
    .replace(/^[ivx]+(?:, [ivx]+)* — /, '').replace(MN.HEAD, MN.cut)
    .replace(/^(?:when|whenever|at the beginning of|at end of|at the end of)\b[^,]*, (?:if [^,]*, )?/, '')
    .trim()).filter(Boolean);
}

// Clauses of `at` that match `verb`; `split` cuts a sentence further where several of this verb's clauses share it.
function clausesOf(at, verb) {
  return sentences(at).filter(s => verb.test(s));
}

// Give each effect of `op` in the ability its clause: own words first, then the unclaimed clauses in order.
function assign(a, op, verb) {
  const list = listOf(a && a.effects, []);
  const es = list.filter(e => e.op === op);
  if (!es.length) return new Map();
  const cl = clausesOf(a.text, verb), used = new Set(), out = new Map();
  for (const e of es) {
    const own = lc(e.text).replace(/\.$/, '');
    if (!own || !verb.test(own)) continue;
    const i = cl.findIndex((c, k) => !used.has(k) && c.includes(own.slice(0, 18)));
    if (i >= 0) used.add(i);
    out.set(e, { own, clause: i >= 0 ? cl[i] : own });
  }
  let k = 0;
  for (const e of es) {
    if (out.has(e)) continue;
    const own = lc(e.text).replace(/\.$/, '');
    while (k < cl.length && used.has(k)) k++;
    let c = null;
    if (k < cl.length) { used.add(k); c = cl[k++]; }
    else if (cl.length === 1) c = cl[0];      // two effects of one clause (the data split "tap X and Y")
    out.set(e, { own, clause: c });
  }
  return out;
}

// T326 (Duelist's Flame): an effect inside a grant_ability's quoted ability ('… gains "Whenever this creature deals combat damage to a
// player, look at that many cards …"'): the ability it belongs to is the quoted one (read/grant_ability.js rec.a: its text, the sub
// effects), not the granting one; null when `e` is no such effect
function grantedAbility(e, a) {
  if (!e || !a || !Array.isArray(a.effects) || !/"/.test(String(a.text || ''))) return null;
  const ga = a.effects.find(x => x && x.op === 'grant_ability' && Array.isArray(x.sub) && x.sub.includes(e) && /^(?:whenever|when|at the beginning of) /i.test(String(x.text || '').trim()));
  return ga ? { kind: 'triggered', text: String(ga.text).trim(), effects: ga.sub } : null;
}
module.exports = { lc, num, NUM, listOf, sentences, clausesOf, assign, grantedAbility };
