'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// P53 trigger:gains_ability_word_bonus. The card data files under this one event every trigger head it had no event for
// (vocab.js: "ability-word style" triggers): you commit a crime, you expend 4, the Ring tempts you, you roll a die, players
// finish voting, you discover, you forage, you give a gift, you complete a dungeon, an exhaust ability, a Vehicle becomes
// crewed, an echo cost is paid, Attractions' "Visit", Eerie's "you fully unlock a Room". The engine never emits the event
// itself (coverage.js NEVER_EMITTED); a head is heard only through the event it really is (rd.hear, Game aliasOf).
//
//   rd = { hear: 'die_roll' }                "whenever you roll a die" (one trigger per die rolled, 706.2)
//   rd = { unread: '<head>', needs: '<part>' }  every other head: the trigger never fires (Game#audit records the gap) and the
//                                             lock gives the card words:trigger:gains_ability_word_bonus
const lc = s => String(s || '').toLowerCase();
const NEEDS = [
  [/\bcommits? a crime\b/, 'crime event'], [/\bexpend \d+\b/, 'expend (mana spent this turn)'], [/\bthe ring tempts you\b/, 'the Ring tempts you (with a condition, or from a graveyard)'],
  [/\broll\b/, 'die results (a value, one or more dice, the Nth die)'], [/\bvoting\b/, 'voting'], [/\bdiscover\b/, 'discover event'], [/\bforage\b/, 'forage event'],
  [/\bgive a gift\b/, 'gift event'], [/\bcomplete a dungeon\b/, 'dungeon (graveyard trigger)'], [/\bexhaust ability\b/, 'exhaust event'], [/\bbecomes crewed\b/, 'crew event'],
  [/\becho cost is paid\b/, 'echo paid event'], [/^visit\b/, 'Attractions'], [/\bunlock a room\b/, 'Rooms'], [/\bsecond main phase\b/, 'main phase step trigger'],
];
/** P53c: Eerie's second head, "… and whenever you fully unlock a Room" (709.5): the data files it under this event or
 * state_trigger with the head as its condition. Heard as 'room_unlocked' (Game#unlock emits it when a Room's last door opens). */
function unlocksRoom(rec) {
  const a = rec && (rec.a || rec), tr = (a && a.trigger) || {};
  if (tr.event !== 'gains_ability_word_bonus' && tr.event !== 'state_trigger') return false;
  const c = lc(tr.condition && tr.condition.text).trim();
  return /^(?:whenever )?you fully unlock a room(?:; this card is in your graveyard)?$/.test(c) &&   // (T326, Fear of Infinity: from the graveyard, cards.js rec.gy)
    /^eerie — whenever .* and whenever you fully unlock a room, /.test(lc(a.text));
}
function read(rec) {
  const a = rec && (rec.a || rec), tr = (a && a.trigger) || {};
  const t = String(a.text || '').trim();
  if (tr.rdAwb && tr.rdAwb._k === t) return tr.rdAwb;
  let rd;
  const h = lc(t).replace(MN.HEAD, MN.cut);
  if (/^whenever you roll a die,/.test(h)) rd = { hear: 'die_roll' };
  else if (/^whenever you give a gift,/.test(h)) rd = { hear: 'gives_gift' };
  else if (/^whenever you forage,/.test(h)) rd = { hear: 'forages' };
  else if (/^whenever you collect evidence,/.test(h)) rd = { hear: 'collects_evidence' };   // t326 (Surveillance Monitor; kwaction.js)
  else if (/^whenever you activate an exhaust ability,/.test(h)) rd = { hear: 'exhaust_activated' };
  else if (/^when this creature'?s echo cost is paid,/.test(h)) rd = { hear: 'echo_paid', self: true };   // c5c34c (Shah of Naar Isle): cards.js payOrSacrifice emits it with the creature   // c5c34c (Rangers' Aetherhive): Game#activate emits it   // T326 (Corpseberry Cultivator): kwaction.js perform emits it (701.61a)   // T326 (Jolly Gerbils): gift.js give emits it as the promised opponent gets the gift (702.174)
  else if (unlocksRoom(rec)) rd = { hear: 'room_unlocked' };
  // e3e415 (Dungeon Crawler): dungeons.js completes emit it; a graveyard trigger (rec.gy) hears it from there
  else if (/^whenever you complete a dungeon,/.test(h)) rd = { hear: 'dungeon_completed' };
  // (T326 batch 12, Ghost Ark: "Repair Barge — Whenever this Vehicle becomes crewed, …": P51 read/keyword.js crewedTriggers files it on
  // 'becomes_crewed', which Game#crew emits)
  else if (require('./keyword').BECOMES_CREWED.test(t)) rd = { hear: 'becomes_crewed' };   // P53c: Eerie's "whenever you fully unlock a Room" (Game#unlock)
  else { const n = NEEDS.find(([re]) => re.test(h) || re.test(lc(t))); rd = { unread: t.slice(0, 100), needs: n ? n[1] : 'its own event' }; }
  try { Object.defineProperty(rd, '_k', { value: t, enumerable: false }); tr.rdAwb = rd; } catch (_) { /* frozen */ }
  return rd;
}
function parse(def) { for (const r of (def && def.triggers) || []) if (r.a.trigger && r.a.trigger.event === 'gains_ability_word_bonus') read(r); return def; }
module.exports = { read, parse, unlocksRoom };
