'use strict';
// D2 (DET, 10 Dec audit): words with no handler. Three shapes whose rule the card data holds, the engine reads without a
// complaint, and nothing in play applies, so the card did nothing and said nothing:
//   (a) a static "can't attack you …" restriction (restriction_kind cant_attack, the whom only in the words: Sandwurm
//       Convergence's "Creatures with flying can't attack you or planeswalkers you control") that gives no pseudo-keyword,
//       sets no table rule (read/restriction.js locksIn) and is not a Vow-like Aura (Game#mayAttackAt reads those);
//   (b) a granted mana ability with a sacrifice cost (Minimus Containment): Game#sources left it unused (taken out, T1 11 Dec:
//       Game#sources offers it, oneShot, as a printed one);
//   (c) a mana ability whose cost sacrifices something that cannot be a creature (Gilded Goose's "Sacrifice a Food",
//       "Sacrifice an artifact", "Sacrifice a land"): Game#sources leaves it to Game#sacOutlets, which only feeds creatures.
// cardGaps(def) lists them; the card lock gives the card the part words:<part>, so it is never verified. (Game#audit
// recording each as a gap made five house-deck cards lock regressions on 11 Dec: held back for a decision, QUEUE.md D2.) A shape the engine learns to play is taken out here with it.
const RS = require('./restriction');
const GA = require('./grant_ability');
let _CT = null;
const creatureTypes = () => _CT || (_CT = new Set(require('../data/creature-types.json').map(s => String(s).toLowerCase())));
const lc = s => String(s || '').toLowerCase();

/** (a) the static restriction's words hold a "can't attack you" no rule applies. */
function restrictionWordsOnly(e, a, def) {
  if (!e || e.op !== 'restriction' || !/^cant_attack/.test(e.restriction_kind || '')) return null;
  if (def && def.isPermanent === false) return null;                                    // a spell's words run as it resolves (Promise of Loyalty's vow)
  let rd; try { rd = RS.of(e, a, 'static'); } catch (_) { return null; }
  if (!rd || rd.unread || rd.kws || (rd.form && rd.form !== 'vow')) return null;
  const words = [a && a.text, e.text, e.target && e.target.object && e.target.object.text].filter(Boolean).join(' ');
  if (!/can'?t attack you\b/i.test(words)) return null;
  if (RS.locksIn(a && a.text).length) return null;                                       // a table rule (Elephant Grass's tax)
  if (def && def.isAura) { let r = null; try { r = RS.rdr(def); } catch (_) { r = null; } if (r && r.vow) return null; }   // Vow of Duty: Game#mayAttackAt
  if (def && !def.isAura) { let r = null; try { r = RS.rdr(def); } catch (_) { r = null; } if (r && r.vowEquip) return null; }   // T33: Assault Suit (Equipment): Game#mayAttackAt
  return { part: 'words:restriction', reason: "static restriction (cant_attack) held only in words, no rule applies: " + String((a && a.text) || e.text || '').slice(0, 90) };
}
/** (b) a granted mana ability with a sacrifice cost. */
function grantedSacMana(e, a, def) {
  if (!e || e.op !== 'grant_ability' || !e.granted || e.granted.kind !== 'mana') return null;
  let st = null; try { st = (GA.of(e, a, def) || {}).st; } catch (_) { st = null; }
  if (!st || st.kind !== 'grant_mana' || !st.sac) return null;
  return { part: 'words:grant_ability', reason: 'granted mana ability with a sacrifice cost, never used: ' + String((a && a.text) || '').slice(0, 90) };
}
/** (c) a mana ability whose sacrifice cost cannot be paid with a creature. */
function sacManaUnused(a) {
  if (!a || a.kind !== 'mana') return null;
  const c = a.cost || {}, sac = c.sacrifice;
  if (!sac || !(sac.types || sac.sub) || /^this\b/i.test(sac.text || '') || /\bsacrifice this\b/i.test(a.text || '')) return null;   // Game#sources: a sacrifice outlet
  const types = (sac.types || []).map(lc), subs = (sac.sub || []).map(lc);
  const creature = types.length ? types.includes('creature') || types.includes('permanent') : !subs.length || subs.some(s => creatureTypes().has(s));
  if (creature) return null;                                                             // Game#sacOutlets feeds it creatures
  // T23: one permanent of a non-creature kind ("Sacrifice an artifact", "Sacrifice a Food", "Sacrifice a Forest") is paid by
  // Game#sources (sacFodder: chosen as the mana is used); more than one, or a cost with other parts beside it, is not
  if (sacFodder(a)) return null;
  return { part: 'words:add_mana', reason: 'mana ability with a sacrifice cost nothing pays: ' + String(a.text || '').slice(0, 90) };
}
/** T23: a mana ability whose only non-mana cost is sacrificing ONE permanent of a non-creature kind (Krark-Clan Ironworks,
 *  Gilded Goose, Orcish Lumberjack): Game#sources offers it, the permanent chosen as the mana is used. */
function sacFodder(a) {
  if (!a || a.kind !== 'mana') return false;
  const c = a.cost || {}, sac = c.sacrifice;
  if (!sac || !(sac.types || sac.sub) || sac.or_self || /^this\b/i.test(sac.text || '') || /\bsacrifice this\b/i.test(a.text || '')) return false;
  if (c.other || c.discard || c.remove_counter || c.untap_symbol || +c.life || c.x) return false;
  const types = (sac.types || []).map(lc), subs = (sac.sub || []).map(lc);
  if (types.includes('creature') || types.includes('permanent') || (!types.length && (!subs.length || subs.some(s => creatureTypes().has(s))))) return false;
  let rd = null; try { rd = require('./activated').read(a); } catch (_) { return false; }
  if (!rd || rd.unread || rd.sacN || (rd.parts || []).some(p => p.k !== 'none')) return false;
  // the cost words name exactly one sacrifice ("Sacrifice a Food", not "Sacrifice two artifacts" / "a Swamp and a Forest")
  const m = /\bsacrifice (an?|one) ([a-z' -]+?)(?=[:,.]|$)/i.exec(String(a.text || '').split(':')[0]);
  return !!m && !/\band\b|\bor\b/i.test(m[2]);
}
/** Every such gap on a card: [{ part, reason }]. */
/**
 * (d) T265: a delayed trigger the ability makes ("When you next cast a creature spell this turn, it gains haste until end of
 * turn": Summon: Brynhildr; "Until your next turn, whenever …"; "Whenever … this turn, …") whose head the card data dropped:
 * no effect holds those words (as its condition, its own words or its object's), so the effect after it runs at once, on
 * whatever it finds, or does nothing, and says nothing. The card lock gives such a card words:condition.
 */
const DELAYED = /(?:^|[.:—•]\s*|, )((?:when you next|whenever) [^,.]+? this turn|until (?:end of turn|your next turn|the end of your next turn), whenever [^,.]+?), /g;
function delayedHeadLost(a) {
  const at = lc(a && a.text).replace(/\([^)]*\)/g, '').replace(/"[^"]*"/g, '""');
  if (!/\b(?:when you next|whenever)\b/.test(at)) return null;
  const held = [];
  const walk = es => { for (const e of [].concat(es || [])) { if (!e || typeof e !== 'object') continue;
    for (const x of [e.condition && e.condition.text, e.text, e.target && e.target.object && e.target.object.text, e.granted && e.granted.text, typeof e.ability === 'string' ? e.ability : null]) if (x) held.push(lc(x));
    for (const k of ['sub', 'then', 'else']) if (e[k]) walk(e[k]); if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk(o); } };
  walk(a.effects);
  // T326: an effect read/grant_keyword.js reads as the delayed "when you next cast … this turn, it gains <kw>" (form next_gains:
  // Narset Transcendent's −2) holds that head itself (effects.js sets up the delayed cast trigger)
  for (const e of a.effects || []) if (e && e.op === 'grant_keyword') { let r = null; try { r = require('./grant_keyword').read(e, a, null); } catch (_) { r = null; } if (r && r.form === 'next_gains') return null; }
  if (a.trigger && a.trigger.condition && a.trigger.condition.text) held.push(lc(a.trigger.condition.text));
  const all = held.join(' | ');
  for (const m of at.matchAll(DELAYED)) {
    const head = m[1].replace(/^until (?:end of turn|your next turn|the end of your next turn), /, '').replace(/ this turn$/, '');
    // (the head as the condition holds it, with or without its duration and "this turn")
    if (all.includes(head)) continue;
    // the clause opens the ability's own trigger ("Whenever a creature attacks this turn" never; a granted ability's words are quoted)
    if (a.kind === 'triggered' && at.replace(/^[^—]*— /, '').startsWith(m[1])) continue;
    return { part: 'words:condition', reason: 'delayed trigger "' + m[1] + '" not in the card data: its effect runs without it' };
  }
  return null;
}
function cardGaps(def) {
  const out = [];
  for (const a of (def && def.abilities) || []) {
    if (!a) continue;
    { const d = delayedHeadLost(a); if (d) out.push(d); }
    const m = sacManaUnused(a); if (m) out.push(m);
    if (a.kind !== 'static') continue;
    // ((b) taken out (T1, 11 Dec): Game#sources now uses a granted mana ability whose cost sacrifices the permanent itself)
    for (const e of a.effects || []) { const r = restrictionWordsOnly(e, a, def); if (r) out.push(r); }
  }
  return out;
}
const isCreatureType = w => creatureTypes().has(String(w || "").toLowerCase());
module.exports = { cardGaps, delayedHeadLost, restrictionWordsOnly, grantedSacMana, sacManaUnused, sacFodder, isCreatureType };
