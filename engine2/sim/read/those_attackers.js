'use strict';
// "Whenever one or more creatures attack …, those creatures gain menace" (house playtest 23 Dec, A16).
// The card data files "those creatures" of an attack trigger as plain "creatures" (Frontier Warmonger: its controller's
// creatures got menace and the attackers got nothing; Love on the Battlefield the same). When the step's own words open
// with "those creatures" and the data names no group of its own, the step is filed the way Frenzied Gorespawn's is:
// all of "those creatures", which effects.js reads as the attackers of the trigger's event (read/trigger_attack.js).
const KINDS = ['triggers', 'abilities'];
function parse(def) {
  const seen = new Set();
  for (const k of KINDS) for (const r of def[k] || []) {
    const a = r && (r.a || r); if (!a || a.kind !== 'triggered' || !a.trigger || a.trigger.event !== 'attack' || !Array.isArray(a.effects) || seen.has(a)) continue; seen.add(a);
    if (!/^(?:[^—]*— )?whenever (?:one or more|you attack with)\b/i.test(String(a.text || ''))) continue;
    for (const e of a.effects) {
      const o = e && e.target && e.target.object;
      if (!o || o.text || o.all || o.among || (e.target.n_targets)) continue;
      if (!/^those creatures (?:gain|get|have|each get)\b/i.test(String(e.text || '').trim())) continue;
      e.target = Object.assign({}, e.target, { who: 'any', object: { types: ['creature'], all: true, text: 'those creatures' } });
    }
  }
}
module.exports = { parse };
