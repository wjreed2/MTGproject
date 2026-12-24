'use strict';
// T227 trigger:becomes_attached. "Whenever an Aura you control becomes attached to a creature you control" (Siona), "whenever an
// Aura becomes attached to this creature" (Bramble Elemental, Brood Keeper), "whenever this Equipment becomes attached to a
// creature" (Enormous Energy Blade, Assimilation Aegis, Blade of Shared Souls). The data files these heads under etb,
// state_trigger or becomes_target; parse() files them under becomes_attached, read once into rec.a.trigger.rdAtt; Game#_emit
// decides from those fields only (fits()). The event: Game#attachCheck (with the state-based actions) sees an Aura or Equipment
// whose host is not the one it was last seen on (an Aura entering attached becomes attached too) and emits becomes_attached on
// the host's controller, evt.obj = the host ("that creature"), evt.att = the Aura / Equipment, evt.attBy = the Game that
// controls it; other seats hear it forwarded as an opponent's.
//   rd = { att: 'aura' | 'self', attWhose: 'you' | null, host: 'creature' | 'self', hostWhose: 'you' | null, once? } | { unread }
const lc = s => String(s || '').toLowerCase();
const EVENTS = new Set(['becomes_attached']);
const FILED = new Set(['etb', 'state_trigger', 'becomes_target', 'counter_placed']);
function headOf(text, def) {
  let l = lc(String(text || '').split('\n')[0]).replace(/\([^)]*\)/g, '').trim();
  for (const n of [def && def.name, def && def.frontName, def && def.name && String(def.name).split(/,| \/\/ /)[0]].filter(Boolean)) if (String(n).length > 2) l = l.split(lc(n)).join('~');
  const m = /^((?:whenever|when) [^,.]*)/.exec(l);
  return m ? m[1].trim() : l.slice(0, 120);
}
const HEAD = /^(?:whenever|when) [^,.]*\bbecomes? attached to\b/;
function readHead(h) {
  // T326 (Eriette, the Beguiler): "… to a nonland permanent an opponent controls with mana value less than or equal to that
  // Aura's mana value": host 'nonland', hostWhose 'opp', mvLeAtt
  { const e = /^whenever an aura you control becomes attached to a nonland permanent an opponent controls with mana value less than or equal to that aura'?s mana value$/.exec(h);
    if (e) return { att: 'aura', attWhose: 'you', host: 'nonland', hostWhose: 'opp', mvLeAtt: true }; }
  const m = /^whenever (an aura(?: you control)?|this equipment|~) becomes attached to (a creature(?: you control)?|this creature|~)$/.exec(h);
  if (!m) return { unread: h };
  const rd = { att: /aura/.test(m[1]) ? 'aura' : 'self', attWhose: /you control/.test(m[1]) ? 'you' : null, host: /^a creature/.test(m[2]) ? 'creature' : 'self', hostWhose: /you control/.test(m[2]) ? 'you' : null };
  if (rd.att === 'self' && rd.host === 'self') return { unread: h };
  return rd;
}
function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdAtt && tr.rdAtt.key === key) return tr.rdAtt;
  const h = headOf(rec.a.text, def);
  const rd = readHead(h);
  // the data's condition restates the head ("becomes attached to a creature you control"): read with it
  const c = lc(tr.condition && tr.condition.text).trim().replace(/[.,]$/, '').replace(/^(?:whenever|when) /, '');
  if (!rd.unread && c) {
    const c2 = headOf(c, def).replace(/^(?:whenever|when) /, '');
    if (h.includes(c) || h.includes(c2) || c.replace(/\b(?:this equipment|this creature)\b/g, '~') === h.replace(/^whenever /, '')) rd.condRead = true;
    else rd.unread = 'condition: ' + c;
  }
  Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
  Object.defineProperty(tr, 'rdAtt', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
/** Becomes-attached heads the data filed under another event become becomes_attached; every one is read. */
function parse(def) {
  for (const d of [def, def && def.backDef].filter(Boolean)) for (const rec of d.triggers || []) {
    const tr = rec.a && rec.a.trigger;
    if (!tr || rec.keyword) continue;
    if (FILED.has(tr.event) && HEAD.test(headOf(rec.a.text, d))) rec.a.trigger = Object.assign({}, tr, { event: 'becomes_attached', subject: null });
    if (EVENTS.has(rec.a.trigger.event)) read(rec, d);
  }
}
function fits(G, rd, evt, src) {
  const host = evt.obj, att = evt.att;
  if (!host || !att) return false;
  if (rd.att === 'self' ? att !== src : !att.def.isAura) return false;
  if (rd.attWhose === 'you' && evt.attBy !== G) return false;
  if (rd.host === 'self') return host === src;
  if (rd.host === 'nonland') return !host.def.types.has('land') && (host.home || G) !== G && (!rd.mvLeAtt || (host.def.mv || 0) <= (att.def.mv || 0));
  if (!(host.home || G).isCreature(host)) return false;
  if (rd.hostWhose === 'you' && evt.controller === 'opp') return false;
  return true;
}
/** The card pass: an Aura / this Equipment attached to a creature that fits. */
function synth(g, src, rec) {
  const rd = read(rec, src.def);
  if (rd.unread) return null;
  const host = rd.host === 'self' ? src : g.bf.find(x => x !== src && g.isCreature(x));
  const att = rd.att === 'self' ? src : g.bf.find(x => x.def.isAura) || { def: { isAura: true, name: 'an Aura' } };
  return host ? { h: g, ev: 'becomes_attached', payload: { obj: host, att, attBy: g, controller: 'you' } } : null;
}
module.exports = { read, parse, fits, synth, readHead, headOf, EVENTS, HEAD };
