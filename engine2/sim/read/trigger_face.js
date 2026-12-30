'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// P47 trigger:transforms and trigger:turned_face_up, one reader (the card data files most "is turned face up" heads under
// 'transforms', and a few other heads too). Read once per trigger (rec.a.trigger.rdFace); Game#_emit decides from it only.
//   rd = { hear: ['transforms'] | ['turned_face_up'] | ['etb', 'turned_face_up'],
//          who: 'self' | 'equipped' | 'enchanted' | 'any',         'self': this object only; 'any': any permanent that fits below
//          self: bool,                                 with who 'any': "this creature or another …" (itself counts)
//          other: bool,                                "another …" (itself does not)
//          ctrl: 'you' | null,                         "… you control" / "whenever you turn a permanent face up"
//          types: ['creature'] | null, sub: '<subtype>' | null, notSub: '<subtype>' | null,
//          into: '<face name>' | null,                 "transforms into Ravager of the Fells": that face only
//          ifCreature: bool,                           "…, if it's a creature," (checked as the trigger fires, 603.4)
//          faceDownOnly: bool,                         "a face-down permanent you control is turned face up" (every one is)
//          main1: bool }                               "… and at the beginning of your first main phase": hears precombat_main too
//   rd = { alias: 'daynight' | 'mutates' }            a head that is another event's (Game aliasOf hears it)
//   rd = { unread: '<head>', needs: '<part>' }         the trigger never fires (Game records the gap); the lock gives the card
//                                                      words:trigger:<event>
const lc = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const TYPE = { creature: 'creature', permanent: null, land: 'land', artifact: 'artifact', enchantment: 'enchantment', equipment: 'artifact' };
const SELF = /^this (creature|land|equipment|permanent|enchantment|artifact|card)$/;
/** "a permanent you control", "another creature you control", "a face-down permanent you control", "a Detective you control". */
function subject(s, rd) {
  let m;
  if (SELF.test(s)) { rd.who = 'self'; return true; }
  if (s === 'equipped creature') { rd.who = 'equipped'; return true; }
  if (s === 'enchanted creature') { rd.who = 'enchanted'; return true; }
  rd.who = 'any';
  if ((m = /^this [a-z]+ or (.+)$/.exec(s))) { rd.self = true; s = m[1].replace(/^another /, 'a '); }
  if ((m = /^another (.+)$/.exec(s))) { rd.other = true; s = 'a ' + m[1]; }
  m = /^(?:a|an) (face-down )?([a-z]+)( you control)?$/.exec(s);
  if (!m) return false;
  rd.faceDownOnly = !!m[1]; rd.ctrl = m[3] ? 'you' : null;
  if (m[2] in TYPE) rd.types = TYPE[m[2]] ? [TYPE[m[2]]] : null;
  else if (/^[a-z]+$/.test(m[2])) rd.sub = m[2].replace(/s$/, '');
  else return false;
  return true;
}
function parseHead(t, names) {
  let h = lc(t).replace(MN.HEAD, MN.cut);
  // a face's own name (it may hold commas: "transforms into Avacyn, the Purifier") is one word here
  (names || []).forEach((n, i) => { h = h.split('transforms into ' + n + ',').join('transforms into \u00a7' + i + ',').split('transforms into ' + n + ' and at ').join('transforms into \u00a7' + i + ' and at ').split('transforms into ' + n + ' or dies,').join('transforms into \u00a7' + i + ' or dies,'); });
  let m;
  if (/^whenever day becomes night or night becomes day\b/.test(h)) return { alias: 'daynight' };
  if (/^whenever this creature mutates\b/.test(h)) return { alias: 'mutates' };
  const rd = { hear: null, who: null, self: false, other: false, ctrl: null, types: null, sub: null, notSub: null, into: null, ifCreature: false, faceDownOnly: false };
  const rest = r => { if (/^if it'?s a creature,/.test(r)) rd.ifCreature = true; return rd; };
  // e2 (King of the Oathbreakers): "Whenever <this> or another Spirit you control phases in, …" (702.26: no enters; Game#phaseIn
  // 'phases_in'); the card's own name is "this creature"
  if ((m = /^whenever (.+?) phases? in, (.*)$/.exec(h))) {
    rd.hear = ['phases_in'];
    let subj = m[1]; for (const n of names || []) { if (n && subj.startsWith(n + ' or ')) { subj = 'this creature' + subj.slice(n.length); break; } if (n && subj === n) { subj = 'this creature'; break; } }
    if (!subject(subj, rd)) return null;
    return rest(m[2]);
  }
  // T326 (Cryptid Inspector): "Whenever a face-down permanent you control enters and whenever this creature or another permanent you
  // control is turned face up, …": the face-up half here; the data's own etb record of the same words is the entering half
  // (read/trigger_etb.js: a face-down permanent of yours)
  if ((m = /^whenever a face-down permanent you control enters and whenever (.+?) is turned face up, (.*)$/.exec(h))) {
    rd.hear = ['turned_face_up'];
    if (!subject(m[1], rd)) return null;
    return rest(m[2]);
  }
  // c5c34c (Projektor Inspector, Perimeter Enforcer): "Whenever [this creature or] another Detective you control enters and whenever a
  // Detective you control is turned face up, …": the face-up half here; the data's own etb record is the entering half
  if ((m = /^whenever (?:this creature or )?another [a-z]+ you control enters and whenever (.+?) is turned face up, (.*)$/.exec(h))) {
    rd.hear = ['turned_face_up'];
    if (!subject(m[1], rd)) return null;
    return rest(m[2]);
  }
  if ((m = /^whenever you turn a permanent face up, (.*)$/.exec(h))) { Object.assign(rd, { hear: ['turned_face_up'], who: 'any', ctrl: 'you' }); return rest(m[1]); }
  if ((m = /^when(?:ever)? (.+?) (enters or )?is turned face up, (.*)$/.exec(h))) {
    rd.hear = m[2] ? ['etb', 'turned_face_up'] : ['turned_face_up'];
    if (!subject(m[1], rd)) return null;
    return rest(m[3]);
  }
  // T326 (Corruption of Towashi): "Whenever a permanent you control transforms or a permanent you control enters transformed, …":
  // both events, the etb only for a permanent that entered with its back face up (rd.entersTf: Game checks evt.obj.frontDef)
  if ((m = /^whenever (.+?) transforms or (.+?) enters transformed, (.*)$/.exec(h)) && m[1] === m[2] && !SELF.test(m[1])) {
    rd.hear = ['transforms', 'etb']; rd.entersTf = true;
    if (!subject(m[1], rd)) return null;
    return rest(m[3]);
  }
  // trip3 (Ashling, Rimebound): "Whenever this creature transforms into <this face> and at the beginning of your first main phase, …":
  // both, the main phase half on its controller's turn (rd.alsoMain; fits: the precombat_main event, which carries no object)
  if ((m = /^whenever (this creature|~) transforms into \u00a7(\d+) and at the beginning of your first main phase, (.*)$/.exec(h))) {
    rd.hear = ['transforms', 'precombat_main']; rd.alsoMain = true;
    if (!subject(m[1], rd) || rd.who !== 'self') return null;
    rd.into = names[+m[2]];
    return rest(m[3]);
  }
  // e3 (Blightreaper Thallid): "When this creature transforms into <face> or dies, …": the transform half here; the data's own dies
  // record of the same words is the dying half (read() checks it is there: rd.orDies)
  if ((m = /^when(?:ever)? (this creature|~) transforms into \u00a7(\d+) or dies, (.*)$/.exec(h))) {
    rd.hear = ['transforms']; rd.orDies = true;
    if (!subject(m[1], rd) || rd.who !== 'self') return null;
    rd.into = names[+m[2]];
    return rest(m[3]);
  }
  if ((m = /^when(?:ever)? (.+?) (enters or )?transforms(?: into ([^,]+))?, (.*)$/.exec(h))) {
    rd.hear = m[2] ? ['etb', 'transforms'] : ['transforms'];
    if (!subject(m[1], rd)) return null;
    const into = m[3];
    if (into) {
      let q;
      if (rd.who === 'self') { const k = /^\u00a7(\d+)$/.exec(into); if (!k) return null; rd.into = names[+k[1]]; }
      else if ((q = /^an? (non-)?([a-z]+)(?: creature)?$/.exec(into))) { if (/ creature$/.test(into)) rd.types = ['creature']; if (q[1]) rd.notSub = q[2]; else rd.sub = q[2]; }
      else return null;
    }
    return rest(m[4]);
  }
  return null;
}
const NEEDS = [[/\bunlock\b/, 'Rooms (unlock event)'], [/\benters transformed\b/, 'enters transformed (a batch of two events)'], [/\band whenever\b/, 'two trigger events in one head']];
function read(rec, def) {
  const a = rec && (rec.a || rec), tr = (a && a.trigger) || {};
  const t = String(a.text || '').trim();
  if (tr.rdFace && tr.rdFace._k === t) return tr.rdFace;
  // "this creature transforms into <name>": a face of this card (this one or its other face)
  const names = def ? [...new Set([def.name, def.frontName, def.backDef && def.backDef.name, def.frontDef && def.frontDef.name].filter(Boolean).map(lc).flatMap(n => n.split(' // ')))].sort((x, y) => y.length - x.length) : [];
  let rd = parseHead(t, names);
  if (rd && rd.orDies && !((def && def.triggers) || []).some(x => x && x.a && x.a.trigger && x.a.trigger.event === 'dies' && String(x.a.text || '').trim() === t)) rd = { unread: t.slice(0, 100), needs: 'the dies half of "transforms … or dies" (no dies record)' };
  if (!rd) { const n = NEEDS.find(([re]) => re.test(lc(t))); rd = { unread: t.slice(0, 100), needs: n ? n[1] : 'its head' }; }
  // house16 (Cult of the Waxing Moon): the data's condition "transforms into a non-Human creature" restates the head's (fits checks it)
  if (!rd.unread && (rd.notSub || rd.sub)) { const m = /^transforms into an? (non-)?([a-z]+)(?: creature)?$/i.exec(String((tr.condition && tr.condition.text) || '').trim().replace(/\.$/, ''));
    if (m && m[2].toLowerCase() === String(m[1] ? rd.notSub : rd.sub).toLowerCase()) rd.condRestated = true; }
  try { Object.defineProperty(rd, '_k', { value: t, enumerable: false }); tr.rdFace = rd; } catch (_) { /* frozen */ }
  return rd;
}
/** Does this event fit the reading? (`event` one of rd.hear; evt.obj the permanent; src the trigger's source.) */
function fits(g, rd, evt, src, F) {
  if (rd.alsoMain && evt && evt.event === 'precombat_main') return evt.controller !== 'opp' && (!g.table || g.table.active === g) && (!rd.into || lc((src.def && src.def.name) || '') === lc(rd.into));   // trip3 (Ashling, Rimebound)
  const o = evt && evt.obj;
  if (!o) return false;
  if (rd.who === 'self') return o === src && (!rd.into || lc((o.def && o.def.name) || '') === lc(rd.into));
  if (rd.who === 'equipped' || rd.who === 'enchanted') return !!src.attachedTo && o === src.attachedTo;
  if (o === src) { if (rd.other) return false; if (!rd.self) { /* "a permanent …" includes this one */ } }
  if (rd.ctrl === 'you' && evt.controller !== 'you') return false;
  const h = o.home || g;
  if (rd.types && !rd.types.every(ty => ty === 'creature' ? h.isCreature(o) : o.def.types.has(ty))) return false;
  if (rd.sub && !F.hasSub(h, o, rd.sub)) return false;
  if (rd.notSub && F.hasSub(h, o, rd.notSub)) return false;
  if (rd.ifCreature && !h.isCreature(o)) return false;
  return true;
}
function parse(def) {
  const trs = (def && def.triggers) || [];
  for (const r of trs) if (r.a.trigger && (r.a.trigger.event === 'transforms' || r.a.trigger.event === 'turned_face_up')) {
    const rd = read(r, def);
    // "Whenever this creature enters or transforms into …" filed twice (Sygg): the etb record of the same words hears both
    // events (read/trigger_etb.js 'transforms', Game#transform rdOrTransforms); this copy hears nothing (one ability: 603.2)
    if (rd && rd.hear && rd.hear.includes('etb') && trs.some(x => x !== r && x.a && x.a.trigger && x.a.trigger.event === 'etb' && String(x.a.text || '').trim() === String(r.a.text || '').trim())) { rd.hear = []; rd.dupOfEtb = true; }
  }
  return def;
}
const EVENTS = new Set(['transforms', 'turned_face_up', 'phases_in']);
module.exports = { read, fits, parse, EVENTS, parseHead };
