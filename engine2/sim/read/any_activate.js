'use strict';
// T158 (602.2, 602.5): "Any player may activate this ability [but only during their draw step]" (Ribbon Snake, Zerapa Minotaur,
// Vintara Elephant, Glittering Lynx / Lion, Nullhide Ferox, Saproling Cluster, Land's Edge, Well of Knowledge). The player who
// activates it controls the ability and pays its costs with their own resources; "this creature" is still the permanent.
//   of(a, def)  the ability's rule: { drawStep, upkeep } or null (only its controller may activate it)
//   ofDef(def)  the card's one ability the sentence is about, when the data files the sentence apart from the ability
// T162: "Only your opponents may activate this ability" (Soul Ransom): { oppsOnly } (Game#activatable refuses its controller; its
// effect names "this Aura's controller", read by its own part readers: read/draw.js elided subject).
const SENT = /\bany player may activate this ability( but only during their draw step| but only during any upkeep step)?\b/i;   // ("… during any upkeep step": Armageddon Clock, { upkeep })
const OPPS = /\bonly your opponents may activate this ability\b/i;
const lc = s => String(s || '').toLowerCase();
const acts = def => [].concat(def && def.abilities || []).map(a => a && (a.a || a)).filter(a => a && a.kind === 'activated');
// trip3 (Capricopian): "Only the player this creature is attacking may activate this ability and only during the declare attackers
// step.": { attacked } (Game#activatable: the player it attacks, not a planeswalker's or battle's, in the declare attackers step)
const ATT = /\bonly the player this creature is attacking may activate this ability and only during the declare attackers step\b/i;
// c5c34c (Merseine): "Only the controller of the enchanted creature may activate this ability.": { enchCtl } (Game#activatable: whoever
// controls the creature this Aura enchants, not the Aura's controller unless that is the same player)
const ENCH = /\bonly the controller of the enchanted creature may activate this ability\b/i;
function readDef(def) {
  if (!def) return null;
  if (ENCH.test(String(def.text || '')) && !SENT.test(String(def.text || '')) && !OPPS.test(String(def.text || ''))) {
    const xs = acts(def), own = xs.filter(a => ENCH.test(a.text || '')); const a = own.length === 1 ? own[0] : !own.length && xs.length === 1 ? xs[0] : null;
    return a ? { a, enchCtl: true } : null;
  }
  if (ATT.test(String(def.text || '')) && !SENT.test(String(def.text || '')) && !OPPS.test(String(def.text || ''))) {
    const xs = acts(def), own = xs.filter(a => ATT.test(a.text || '')); const a = own.length === 1 ? own[0] : !own.length && xs.length === 1 ? xs[0] : null;
    return a ? { a, attacked: true } : null;
  }
  if (OPPS.test(String(def.text || '')) && !SENT.test(String(def.text || '')) && (String(def.text || '').match(new RegExp(OPPS.source, 'gi')) || []).length === 1) {
    const xs = acts(def); return xs.length === 1 ? { a: xs[0], drawStep: false, oppsOnly: true } : null;
  }
  const m = SENT.exec(String(def.text || ''));
  if (!m || (String(def.text || '').match(new RegExp(SENT.source, 'gi')) || []).length !== 1) return null;
  const xs = acts(def);
  // the ability whose words carry the sentence, else the card's only activated ability (the data filed the sentence apart)
  const own = xs.filter(a => SENT.test(a.text || ''));
  const a = own.length === 1 ? own[0] : !own.length && xs.length === 1 ? xs[0] : null;
  return a ? { a, drawStep: /draw step/i.test(m[1] || ''), upkeep: /upkeep/i.test(m[1] || '') } : null;
}
const CACHE = new WeakMap();
function ofDef(def) { if (!def || typeof def !== 'object') return null; if (!CACHE.has(def)) CACHE.set(def, readDef(def)); return CACHE.get(def); }
function of(a, def) {
  if (!a || !def) return null;
  const r = ofDef(def);
  if (!r) return null;
  // the same ability: by object, or by its words (a granted copy or a re-read record)
  return r.a === a || lc(r.a.text).trim() === lc(a.text).trim() ? r : null;
}
// T326 (Mana Cache): "Remove a charge counter from this enchantment: Add {C}. Any player may activate this ability but only during their
// turn before the end step." on a mana ability: { a, ownTurn } (Game#sources: each player's own turn before its end step, another
// player's permanent too; its controller's only then as well)
const MANA_SENT = /\bany player may activate this ability but only during their turn before the end step\b/i;
const MCACHE = new WeakMap();
function manaOf(def) {
  if (!def || typeof def !== 'object') return null;
  if (!MCACHE.has(def)) {
    const t = String(def.text || ''), n = (t.match(new RegExp(MANA_SENT.source, 'gi')) || []).length;
    const own = n === 1 ? (def.manaAbilities || []).filter(r => r && r.a && MANA_SENT.test(r.a.text || '')) : [];
    MCACHE.set(def, own.length === 1 ? { a: own[0].a, ownTurn: true } : null);
  }
  return MCACHE.get(def);
}
module.exports = { of, ofDef, manaOf };
