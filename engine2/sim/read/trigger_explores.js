'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// POOLB trigger:explores. "Whenever a creature you control explores[ a land card | a nonland card], ..." (Wildgrowth Walker,
// Merfolk Cave-Diver, Lurking Chupacabra, Shadowed Caravel, Nicanzil) and "Whenever this creature explores, ...". 701.44a: a
// creature explores (effects.js explore emits 'explores' { obj: the creature, card: the revealed card, land } on its
// controller). Read once into rec.a.trigger.rdExplores; Game#_emit decides from it only (fits).
//   rd = { self: true } | { yours: true } plus land: null | true | false, cond: '<the head's words the data also filed as the
//   trigger's condition>' | { unread: '<words>' }
const lc = s => String(s || '').toLowerCase();
const EVENTS = new Set(['explores']);
const HEAD = /^when(?:ever)? (.+?) explores(?: (an? (non)?land card))?,/;
function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const text = String(rec.a.text || ''), key = text + '\u0001' + (def && def.name ? def.name : '');
  if (tr.rdExplores && tr.rdExplores.key === key) return tr.rdExplores;
  const l = lc(text.split('\n')[0]).replace(MN.HEAD, MN.cut);
  const m = HEAD.exec(l);
  const nm = lc(def && def.name ? String(def.name).split(' // ')[0] : ''), short = nm.split(',')[0].trim();
  let rd;
  if (!m) rd = { unread: l.slice(0, 120) };
  else {
    const who = m[1];
    const self = who === 'this creature' || (!!nm && (who === nm || who === short));
    const yours = who === 'a creature you control';
    if (!self && !yours) rd = { unread: l.slice(0, 120) };
    else rd = Object.assign(self ? { self: true } : { yours: true }, { land: m[2] ? !m[3] : null, cond: m[2] ? 'explores ' + m[2] : null });
  }
  Object.defineProperty(rd, 'key', { value: key, enumerable: false });
  Object.defineProperty(tr, 'rdExplores', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
function parse(def) { for (const rec of (def && def.triggers) || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event) && !rec.keyword) read(rec, def); }
/** Does the 'explores' event `evt` (on seat G, the explorer's controller) trigger `src`'s ability read as `rd`? */
function fits(G, rd, evt, src) {
  if (!evt || evt.controller !== 'you' || !evt.obj) return false;
  if (rd.self && evt.obj !== src) return false;   // "a creature you control": it explored even if it has since left (701.44, last known information)
  if (rd.land != null && (!evt.card || !!evt.land !== rd.land)) return false;   // the revealed card (none: neither)
  return true;
}
module.exports = { read, parse, fits, EVENTS };
