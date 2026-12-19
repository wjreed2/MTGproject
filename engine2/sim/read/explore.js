'use strict';
// Reader for the part explore (P26e, 10 Dec; was cards.js exploreOptions, EV2): who explores and how many times (701.44), read
// once when the card is loaded. An ability whose whole effect is "<it|he|she|this creature|that creature|its name> explores
// [, then it explores again | X times]." or "target creature you control explores[ ...]." runs the one op
// { op: 'explore', rd }, whatever the data filed for it; effects.js OPS.explore reads e.rd only.
//
//   who     'each' (each creature you control, of subtype sub if given, one at a time) | 'self' (the source) | 'evt' (the creature the trigger is about: "that creature", or "it" after "whenever a
//           creature ... enters") | 'target' (chosen on the stack)
//   times   a number | 'x' (the X of the trigger's source)
// Any other ability that has something explore is not read: def.exploreUnread (Game#audit flags it), the lock's words:explore.

const { lc } = require('./clauses');
const TIMES = '(?:, then (?:it|he|she) explores again| x times)?';
const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function readBody(def, list, r) {
  const nm = lc(String(def.name || '').split(' // ')[0]), first = nm.split(/,| of | the /)[0].trim();
  const self = new RegExp('^(it|he|she|this creature|this permanent|that creature|' + esc(nm) + (first && first !== nm ? '|' + esc(first) : '') + ') explores' + TIMES + '\\.$');
  const tgt = new RegExp('^target creature (you control|that crewed it this turn) explores' + TIMES + '\\.$');   // T326: "that crewed it this turn" (Subterranean Schooner; filter.js eats it, Game#crew)
  const t = lc(String(r.a.text || '').replace(/\([^)]*\)/g, ' '));
  let body = t;
  if (list === 'triggers') { const h = /^(?:[^—,]+ — )?(?:when|whenever|at)\b[^,]*, (.*)$/.exec(t); if (h) body = h[1]; }
  else if (list === 'activated') { const i = t.indexOf(': '); if (i > 0) body = t.slice(i + 2); body = body.replace(/\s*activate only as a sorcery\.$/, ''); }
  if (list === 'statics') body = body.replace(QUOTED_SELF, '""');   // (T326: grant_ability's)
  if (!/\bexplores?\b/.test(body)) return null;
  // "each Merfolk creature you control explores" (Hakbal of the Surging Soul): each one that fits explores, one at a time (701.44)
  { const em = /^each (?:([a-z][a-z'-]*) )?creature you control explores\.$/.exec(body);
    if (em && (!em[1] || !/^(?:other|nontoken|token|attacking|tapped|untapped)$/.test(em[1]))) return { who: 'each', sub: em[1] || null, times: 1, body }; }
  // T222: "Choose one — • … • Target creature you control explores, then it explores again." (Over the Edge): a mode whose whole
  // effect is an explore (rd.modal: the option index, who, times); every bullet that says "explores" must be one
  { const bs = /^choose one —\s*•/.test(body) ? body.split(/\s*•\s*/).slice(1).map(x => x.trim()) : null;
    if (bs && bs.length >= 2) { const modes = [];
      for (let i = 0; i < bs.length; i++) { if (!/\bexplores?\b/.test(bs[i])) continue; const sm = self.exec(bs[i]), tq = !sm && tgt.exec(bs[i]); if ((!sm || sm[1] !== 'this creature') && !tq) return { unread: t };
        modes.push({ i, who: tq ? 'target' : 'self', times: /explores again/.test(bs[i]) ? 2 : / x times/.test(bs[i]) ? 'x' : 1, body: bs[i] }); }
      if (modes.length) return { modal: modes, body }; } }
  // T222: "<its name> explores. Then <another effect>." (Amalia Benavides Aguirre): the explore, then the effects after it as filed
  if (list === 'triggers') { const k = /^([^.]*? explores(?:, then (?:it|he|she) explores again)?\.) (then [^]+)$/.exec(body), sm = k && self.exec(k[1]);
    if (sm && sm[1] !== 'that creature' && !(sm[1] === 'it' && r.a.trigger && r.a.trigger.subject && !r.a.trigger.subject.or_self && /^(?:[^—,]+ — )?whenever (?:a|an|another) [^,]*\benters\b/.test(t)) && !/\bexplores?\b/.test(k[2]))
      return { who: 'self', times: /explores again/.test(k[1]) ? 2 : 1, body: k[1], keepAfter: true }; }
  const m = self.exec(body), tm = !m && tgt.exec(body);
  // T63: "<an effect on target ...>. It explores." (Seasoned Dungeoneer): the effects before the explore stay; "it" is the
  // creature that effect targeted (who 'it': OPS.explore takes it from ctx.aimed)
  const im = !m && !tm && list === 'triggers' && /^(target [^.]+)\. it explores\.$/.exec(body);
  if (im) return { who: 'it', times: 1, body, keepBefore: 'reveal' };
  // T326 (Defossilize): "Return target creature card from your graveyard to the battlefield. That creature explores, then it explores
  // again.": the creature that return put onto the battlefield (who 'returned': OPS.explore takes it from ctx.last); the return stays
  { const rm = list === 'statics' && /^return target creature card from your graveyard to the battlefield\. that creature explores(, then it explores again)?\.$/.exec(body);
    if (rm && (r.a.effects || []).some(x => x && x.op === 'reanimate')) return { who: 'returned', times: rm[1] ? 2 : 1, body: 'that creature explores' + (rm[1] || ''), keepBefore: 'reveal' }; }
  // T326 batch K (Deadeye Tracker): "{1}{B}, {T}: Exile two target cards from an opponent's graveyard. This creature explores.": the
  // effects before it stay; the source explores after them
  if (!m && !tm && list === 'activated' && /^[^.]+\. (?:this creature|~|it) explores\.$/.test(body.replace(new RegExp(esc(nm), 'g'), '~')) && !/\bexplores?\b/.test(body.replace(/[^.]+\.\s*$/, '').replace(/\. [^.]*$/, ''))) return { who: 'self', times: 1, body: 'this creature explores', keepBefore: 'reveal' };
  if (!m && !tm) return { unread: t };
  const times = /explores again/.test(body) ? 2 : / x times/.test(body) ? 'x' : 1;
  const sub = list === 'triggers' && r.a.trigger && r.a.trigger.subject;
  const who = tm ? 'target' : m[1] === 'that creature' || (m[1] === 'it' && list === 'triggers' && sub && !sub.or_self && /^(?:[^—,]+ — )?whenever (?:a|an|another) [^,]*\benters\b/.test(t)) ? 'evt' : 'self';
  return Object.assign({ who, times, body }, tm && tm[1] === 'that crewed it this turn' ? { crewed: true } : {});
}

function parse(def) {
  if (!def) return def;
  def.exploreUnread = [];
  for (const list of ['triggers', 'activated', 'statics']) for (const r of def[list] || []) {
    const rd = readBody(def, list, r);
    if (!rd) continue;
    if (rd.modal) {   // T222: each explore mode's option becomes the one op
      const md = (r.a.effects || []).find(x => x && x.op === 'modal' && x.modes && Array.isArray(x.modes.options));
      const bad = !md || rd.modal.some(q => { const o = [].concat(md.modes.options[q.i] || []); return o.length !== 1 || !/\bexplores?\b/i.test(String(o[0] && o[0].text || '')); });
      if (bad) { const un = lc(r.a.text); def.exploreUnread.push(un); continue; }
      for (const q of rd.modal) { if (md.modes.options[q.i][0] && md.modes.options[q.i][0].op === 'explore' && md.modes.options[q.i][0].rd) continue;
        const x = { op: 'explore', who: q.who, times: q.times === 'x' ? { kind: 'x' } : { kind: 'fixed', value: q.times }, text: q.body };
        if (q.who === 'target') x.target = { who: 'you', object: { types: ['creature'], controller: 'you' }, n_targets: 1 };
        Object.defineProperty(x, 'rd', { value: { who: q.who, times: q.times }, enumerable: false, writable: true, configurable: true });
        md.modes.options[q.i] = [x]; }
      continue; }
    if (rd.unread) { def.exploreUnread.push(rd.unread); for (const e of r.a.effects || []) if (e && e.op === 'explore') Object.defineProperty(e, 'rd', { value: { unread: rd.unread }, enumerable: false, writable: true, configurable: true }); continue; }
    const e = { op: 'explore', who: rd.who, times: rd.times === 'x' ? { kind: 'x' } : { kind: 'fixed', value: rd.times }, text: rd.body };
    if (rd.who === 'target') e.target = rd.crewed ? { who: 'any', object: { types: ['creature'], text: 'that crewed it this turn' }, n_targets: 1 } : { who: 'you', object: { types: ['creature'], controller: 'you' }, n_targets: 1 };
    Object.defineProperty(e, 'rd', { value: Object.assign({ who: rd.who, times: rd.times }, rd.who === 'each' ? { sub: rd.sub } : {}), enumerable: false, writable: true, configurable: true });
    if (rd.keepBefore) {
      const effs = [].concat(r.a.effects || []), i = effs.findIndex(x => x && x.op === rd.keepBefore);
      if (effs.some(x => x && x.op === 'explore' && x.rd && (x.rd.who === 'it' || x.rd.who === 'returned' || (list === 'activated' && x.rd.who === 'self')))) continue;   // read already (a def parsed twice)
      if (i < 1) { const un = { unread: lc(r.a.text) }; def.exploreUnread.push(un.unread); continue; }
      e.text = rd.who === 'returned' || rd.who === 'self' ? rd.body : 'it explores';
      r.a.effects = effs.slice(0, i).concat([e]);
      continue;
    }
    if (rd.keepAfter) {   // T222: the first effect (the explore as filed) becomes the op; the ones after it stay
      const effs = [].concat(r.a.effects || []);
      if (effs[0] && effs[0].op === 'explore' && effs[0].rd) continue;
      if (effs.length < 2 || !/\bexplores?\b/i.test(String(effs[0] && effs[0].text || '')) || effs.slice(1).some(x => /\bexplores?\b/i.test(String(x && x.text || '')))) { def.exploreUnread.push(lc(r.a.text)); continue; }
      r.a.effects = [e].concat(effs.slice(1)); continue; }
    r.a.effects = [e];
  }
  if (def.keywords && typeof def.keywords.has === 'function' && def.keywords.has('explore')) { def.rdKw = def.rdKw || {}; def.rdKw.explore = keywordOf(def); }
  return def;
}
// P55: keyword:explore. The card data names the keyword on every card whose text says "explores" (or makes a Map token,
// whose reminder says it). It is read when every ability that has something explore is read above (no exploreUnread) and
// every printed line that says "explores" outside a trigger head ("whenever a creature you control explores": that is
// trigger:explores, its own part) belongs to such an ability. Map tokens' own explore is cards.js's Map ability (111.10l).
const HEAD_ONLY = /^(?:[^—,]+ — )?(?:when|whenever)\b[^,]*\bexplores?\b[^,]*,(?![^]*\bexplores?\b)/;
function scan(def) {
  const un = [], seen = [];
  for (const list of ['triggers', 'activated', 'statics']) for (const r of def[list] || []) {
    const rd = r && r.a ? readBody(def, list, r) : null;
    if (!rd) continue;
    if (rd.unread) un.push(rd.unread); else seen.push(rd.body);
  }
  return { un, seen };
}
// e2 (Topography Tracker): "If a creature you control would explore, instead it explores, then it explores again." (614.1a):
// each explore of a creature its controller controls becomes two; each such replacement applies once per explore (614.5), so
// two of them make four. TWICE is the line; Game's explore (effects.js) counts them on the explorer's controller's battlefield.
const TWICE = /^if a creature you control would explore, instead it explores, then it explores again\.?$/i;
// T326 (Twists and Turns): "If a creature you control would explore, instead you scry 1, then that creature explores.": effects.js explore
// scries first for each one its controller has (614.5: each applies once to each explore)
// T326 (Glowcap Lantern): a quoted granted "Whenever this creature attacks, it explores." is read/grant_ability.js's (the granted trigger)
const QUOTED_SELF = /"whenever this creature [a-z ]+, it explores\."/g;
const SCRY_FIRST = /^if a creature you control would explore, instead you scry (\d+|one|two), then that creature explores\.?$/i;
function keywordOf(def) {
  const lines = String((def.faceText || '') + '\n' + (def.text || '')).replace(/\([^)]*\)/g, ' ').split('\n')
    .map(l => lc(l.trim()).replace(QUOTED_SELF, '""')).filter(l => /\bexplores?\b/.test(l) && !HEAD_ONLY.test(l) && !TWICE.test(l) && !SCRY_FIRST.test(l));   // TWICE: effects.js explore
  const { un, seen } = def.exploreUnread ? { un: def.exploreUnread, seen: null } : scan(def);
  if (un.length) return { unread: un[0] };
  const n = seen ? seen.length : [].concat(...['triggers', 'activated', 'statics'].map(k => def[k] || [])).filter(r => r && r.a && [].concat(r.a.effects || []).some(e => (e && e.op === 'explore' && e.rd && !e.rd.unread) || (e && e.op === 'modal' && e.modes && Array.isArray(e.modes.options) && e.modes.options.some(o => [].concat(o).some(x => x && x.op === 'explore' && x.rd && !x.rd.unread))))).length;   // (T222: a mode's explore too)
  if (lines.length && !n) return { unread: lines[0] };
  return { param: null, restriction: null, cost: null, n };
}
function read(e) { if (!e || e.op !== 'explore') return null; if (e.rd) return e.rd; return e.who ? { who: e.who, times: e.times && e.times.kind === 'fixed' ? e.times.value : 'x' } : { unread: lc(e.text) || '(no words)' }; }
module.exports = { parse, read, keywordOf, TWICE, SCRY_FIRST };
