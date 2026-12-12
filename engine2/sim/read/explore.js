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
  const tgt = new RegExp('^target creature you control explores' + TIMES + '\\.$');
  const t = lc(String(r.a.text || '').replace(/\([^)]*\)/g, ' '));
  let body = t;
  if (list === 'triggers') { const h = /^(?:[^—,]+ — )?(?:when|whenever|at)\b[^,]*, (.*)$/.exec(t); if (h) body = h[1]; }
  else if (list === 'activated') { const i = t.indexOf(': '); if (i > 0) body = t.slice(i + 2); body = body.replace(/\s*activate only as a sorcery\.$/, ''); }
  if (!/\bexplores?\b/.test(body)) return null;
  // "each Merfolk creature you control explores" (Hakbal of the Surging Soul): each one that fits explores, one at a time (701.44)
  { const em = /^each (?:([a-z][a-z'-]*) )?creature you control explores\.$/.exec(body);
    if (em && (!em[1] || !/^(?:other|nontoken|token|attacking|tapped|untapped)$/.test(em[1]))) return { who: 'each', sub: em[1] || null, times: 1, body }; }
  const m = self.exec(body), tm = !m && tgt.exec(body);
  // T63: "<an effect on target ...>. It explores." (Seasoned Dungeoneer): the effects before the explore stay; "it" is the
  // creature that effect targeted (who 'it': OPS.explore takes it from ctx.aimed)
  const im = !m && !tm && list === 'triggers' && /^(target [^.]+)\. it explores\.$/.exec(body);
  if (im) return { who: 'it', times: 1, body, keepBefore: 'reveal' };
  if (!m && !tm) return { unread: t };
  const times = /explores again/.test(body) ? 2 : / x times/.test(body) ? 'x' : 1;
  const sub = list === 'triggers' && r.a.trigger && r.a.trigger.subject;
  const who = tm ? 'target' : m[1] === 'that creature' || (m[1] === 'it' && list === 'triggers' && sub && !sub.or_self && /^(?:[^—,]+ — )?whenever (?:a|an|another) [^,]*\benters\b/.test(t)) ? 'evt' : 'self';
  return { who, times, body };
}

function parse(def) {
  if (!def) return def;
  def.exploreUnread = [];
  for (const list of ['triggers', 'activated', 'statics']) for (const r of def[list] || []) {
    const rd = readBody(def, list, r);
    if (!rd) continue;
    if (rd.unread) { def.exploreUnread.push(rd.unread); for (const e of r.a.effects || []) if (e && e.op === 'explore') Object.defineProperty(e, 'rd', { value: { unread: rd.unread }, enumerable: false, writable: true, configurable: true }); continue; }
    const e = { op: 'explore', who: rd.who, times: rd.times === 'x' ? { kind: 'x' } : { kind: 'fixed', value: rd.times }, text: rd.body };
    if (rd.who === 'target') e.target = { who: 'you', object: { types: ['creature'], controller: 'you' }, n_targets: 1 };
    Object.defineProperty(e, 'rd', { value: Object.assign({ who: rd.who, times: rd.times }, rd.who === 'each' ? { sub: rd.sub } : {}), enumerable: false, writable: true, configurable: true });
    if (rd.keepBefore) {
      const effs = [].concat(r.a.effects || []), i = effs.findIndex(x => x && x.op === rd.keepBefore);
      if (effs.some(x => x && x.op === 'explore' && x.rd && x.rd.who === 'it')) continue;   // read already (a def parsed twice)
      if (i < 1) { const un = { unread: lc(r.a.text) }; def.exploreUnread.push(un.unread); continue; }
      e.text = 'it explores';
      r.a.effects = effs.slice(0, i).concat([e]);
      continue;
    }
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
function keywordOf(def) {
  const lines = String((def.faceText || '') + '\n' + (def.text || '')).replace(/\([^)]*\)/g, ' ').split('\n')
    .map(l => lc(l.trim())).filter(l => /\bexplores?\b/.test(l) && !HEAD_ONLY.test(l));
  const { un, seen } = def.exploreUnread ? { un: def.exploreUnread, seen: null } : scan(def);
  if (un.length) return { unread: un[0] };
  const n = seen ? seen.length : [].concat(...['triggers', 'activated', 'statics'].map(k => def[k] || [])).filter(r => r && r.a && [].concat(r.a.effects || []).some(e => e && e.op === 'explore' && e.rd && !e.rd.unread)).length;
  if (lines.length && !n) return { unread: lines[0] };
  return { param: null, restriction: null, cost: null, n };
}
function read(e) { if (!e || e.op !== 'explore') return null; if (e.rd) return e.rd; return e.who ? { who: e.who, times: e.times && e.times.kind === 'fixed' ? e.times.value : 'x' } : { unread: lc(e.text) || '(no words)' }; }
module.exports = { parse, read, keywordOf };
