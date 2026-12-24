'use strict';
// "This creature gets +1/+0 until end of turn." filed as a chosen object (house playtest 23 Dec, A9).
// The card data files a few self-effects as "a creature you control, or this one" ({types:[creature], or_self:true}):
// Scourge of Valkas's {R} pump went to The Ur-Dragon, Torpid Moloch lost defender on another creature. When the step's
// own words have this object as their subject ("This creature gets …", "<its name> loses …") and name no target and no
// group, the object is the source and nothing else: the data's filter is replaced by plain or_self.
const KINDS = ['abilities', 'activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities'];
const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function walk(effs, fn) {
  for (const e of effs || []) {
    if (!e || typeof e !== 'object') continue;
    fn(e);
    for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k]), fn);
    if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk([].concat(o), fn);
  }
}
/** Is this step's subject the source itself, alone? */
function selfAlone(text, name) {
  const t = String(text || '').trim();
  if (/\btarget\b|\beach\b|\ball\b|\banother\b|\bother\b/i.test(t)) return false;
  const re = new RegExp('^(?:this (?:creature|permanent|artifact|enchantment|land|vehicle|equipment|aura|planeswalker|token)|' + esc(String(name || '').split(' // ')[0]) + ') (?!and |or |, )', 'i');
  return re.test(t);
}
function parse(def) {
  const seen = new Set();
  for (const k of KINDS) for (const r of def[k] || []) {
    const a = r && (r.a || r); if (!a || !Array.isArray(a.effects) || seen.has(a) || a.kind === 'static') continue; seen.add(a);
    walk(a.effects, e => {
      const o = e.target && e.target.object;
      if (!o || !o.or_self || !(o.types || o.sub || o.text || o.controller)) return;
      if (!selfAlone(e.text, def.name)) return;
      e.target = Object.assign({}, e.target, { object: { or_self: true } });
    });
  }
}
module.exports = { parse, selfAlone };
