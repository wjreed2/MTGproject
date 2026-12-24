'use strict';
// "Other creatures you control get +2/+2 and gain vigilance and trample until end of turn" (house playtest 23 Dec, A27).
// The card data marks a whole group with `all`; on 21 cards the keyword half of such a sentence is stored without it, and the
// engine gave the keyword to one creature of the group (End-Raze Forerunners, Reckless Bushwhacker, Syr Vondam, Tyrant Guard).
// When the sentence's subject is a plural group ("creatures you control", "each other creature you control") with no target
// named before the verb, the keyword step is the group's: its object is marked `all`.
const KINDS = ['abilities', 'activated', 'triggers', 'gyAbilities', 'handAbilities', 'loyaltyAbilities'];
const GROUP = /\b((?:other |each other |all )?(?:[a-z-]+ )?creatures you control|each (?:other )?creature you control)\b[^.]*?\bgains?\b/i;
function parse(def) {
  const seen = new Set();
  for (const k of KINDS) for (const r of def[k] || []) {
    const a = r && (r.a || r); if (!a || a.kind === 'static' || !Array.isArray(a.effects) || seen.has(a)) continue; seen.add(a);
    const t = String(a.text || ''), m = GROUP.exec(t);
    if (!m || /\btarget\b/i.test(t.slice(0, m.index + m[0].length))) continue;
    for (const e of a.effects) {
      if (!e || e.op !== 'grant_keyword') continue;
      const tg = e.target || {}, o = tg.object;
      if (!o || typeof o !== 'object' || o.all || o.or_self || o.self || tg.n_targets || e.duration === 'while_condition' || e.duration === 'static') continue;
      if (/\btarget\b|\bit gains?\b|\bthis creature gains?\b/i.test(String(e.text || ''))) continue;
      e.target = Object.assign({}, tg, { object: Object.assign({}, o, { all: true }) });
    }
  }
}
module.exports = { parse };
