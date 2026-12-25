'use strict';
// P31d trigger:discard. Every wording decision about WHEN a discard trigger fires ("whenever you discard a card", "whenever an
// opponent discards a land card", "whenever you cycle or discard another card", "when you cycle this card", "whenever a player
// cycles a card", "whenever you discard one or more nonland cards for the first time each turn", "when a spell or ability an
// opponent controls causes you to discard this card") is read here, once, into fields on the trigger (rec.a.trigger.rdDiscard);
// Game#_emit decides from those fields only (fits()). The event: Game#discard emits discard on the discarding player, once per
// card (701.9), with evt.by (the player whose spell or ability made them discard), evt.cycled (cycling, 702.29: a discard as a
// cost), evt.dBatch (the cards one effect or cost discarded together: Game#discardAll) and evt.cycNth (which cycle of that
// player's this turn); other seats hear it forwarded as an opponent's.
//
//   rd = {
//     whose     'you' | 'opp' | 'any'               who discarded
//     self      "this card": the source itself was discarded (it triggers from the graveyard / exile)
//     other     "another card": not the source
//     cycle     "cycle": cycled cards only ("cycle or discard" is any discard: cycling is discarding)
//     byOpp     "a spell or ability an opponent controls causes you to discard"
//     kind      the card's kind (read/discard.js cardKind): types / notTypes / subs ...
//     some      N of "N or more cards": once per batch, when the N-th card of that kind of the batch is discarded;
//               the trigger's evt.amount is how many of that kind the batch discarded (Game#_triggerCtx)
//     first     'turn': the player's first cycle (or first discard batch) this turn
//     condRead  the data's trigger condition only restates the head
//     unread    the words not understood: the trigger never fires and Game#skip records the gap
//   }
const lc = s => String(s || '').toLowerCase();
const EVENTS = new Set(['discard']);
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5 };

function headOf(text, name) {
  for (const l0 of String(text || '').split('\n')) {
    let l = lc(l0).trim().replace(/^(?:[^—|]*[—|]\s*)/, (m) => (/\bwhen(?:ever)?\b/.test(m) ? m : ''));
    const nm = lc(name || '').split(' // ')[0];
    if (nm.length >= 3) { l = l.split(nm).join('this card'); const sh = nm.split(',')[0]; if (sh.length >= 3 && sh !== nm) l = l.split(sh).join('this card'); }
    l = l.replace(/(?<!cards?), (?=(?:or )?[a-z]+(?:, or [a-z]+)? cards?\b)/g, '\u0002');   // "a noncreature, nonland card", "an island, pirate, or vehicle card"
    const m = /\bwhen(?:ever)? ([^,.]*?\b(?:discards?|cycles?)\b[^,.]*)/.exec(l);
    if (m) return m[1].trim().replace(/\u0002/g, ', ');
  }
  return null;
}
function readHead(text, name) {
  let h = headOf(text, name);
  if (!h) return { unread: lc(text).slice(0, 120) || '(no text)' };
  const h0 = h;
  // a pair head the data files as one record per event (Sojourners, Bartered Cow, Lo and Li): the discard half
  h = h.replace(/ and when this (?:creature|card) dies$/, '').replace(/^this creature dies and when /, '').replace(/ or mills one or more cards$/, '');
  const rd = {};
  let m;
  if ((m = /^a spell or ability an opponent controls causes you to discard (this card|a card)$/.exec(h))) { rd.whose = 'you'; rd.byOpp = true; if (m[1] === 'this card') rd.self = true; }
  else if (h === 'you cycle this card or cycle another card while this enchantment is on the battlefield') { rd.whose = 'you'; rd.cycle = true; rd.orSelf = true; }
  else if ((m = /^(you|an opponent|a player|one or more players) (cycle or discard|cycles?|discards?) (.+)$/.exec(h))) {
    rd.whose = m[1] === 'you' ? 'you' : m[1] === 'an opponent' ? 'opp' : 'any';
    if (/^cycles?$/.test(m[2])) rd.cycle = true;
    let r = m[3].trim();
    if (/ for the first time each turn$/.test(r)) { rd.first = 'turn'; r = r.replace(/ for the first time each turn$/, ''); }
    if (r === 'this card') rd.self = true;
    else if (r === 'another card') rd.other = true;
    else if (r === 'a card') {}
    else if ((m = /^(one|two|three|four|five|\d+) or more (?:(.+?) )?cards$/.exec(r))) {
      rd.some = NUM[m[1]] || +m[1];
      if (m[2]) { rd.kind = require('./discard').cardKind(m[2]); if (!rd.kind) return { unread: h0 }; }
    // c5 (Shipwreck Sifters): "a Spirit card or a card with disturb": the subtype, or the keyword (read/discard.js fits orKw)
    } else if ((m = /^an? ([a-z]+) card or a card with (disturb|flashback|cycling|madness)$/.exec(r)) && require('./discard').cardKind(m[1]) && require('./discard').cardKind(m[1]).subs) { rd.kind = Object.assign(require('./discard').cardKind(m[1]), { orKw: m[2] });
    } else if ((m = /^an? (.+?) card$/.exec(r))) { rd.kind = require('./discard').cardKind(m[1]); if (!rd.kind) return { unread: h0 }; }
    else return { unread: h0 };
    if (h.startsWith('one or more players')) rd.some = rd.some || 1;
  } else return { unread: h0 };
  Object.defineProperty(rd, 'head', { value: h0, enumerable: false, configurable: true });
  return rd;
}
function condRestated(tr, head) {
  const c = lc(tr && tr.condition && tr.condition.text).trim().replace(/[.,]$/, '').replace(/^(?:whenever|when) /, '');
  if (!c) return true;
  // each part restates the head, or is a Class level (rec.minLevel: Game#active gates the level's abilities)
  return c.split(/;\s*/).every(p => /^(?:level \d+|class is level \d+(?: or higher)?)$/.test(p) || (!/^(?:if|as long as|unless|only|while)\b/.test(p) && (lc(head).includes(p) || p === 'for the first time each turn')));
}
function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdDiscard && tr.rdDiscard.key === key) return tr.rdDiscard;
  const c = tr.condition && tr.condition.text;
  // T326 (The Ancient One): "When you discard a card this way, …" after the ability's own discard: a reflexive trigger (603.12)
  // OPS.discard queues (effects.js discardOp); never heard as an event (fits); the data's condition "this way" is the head's
  // (T326, Seven of Nine, Tertiary Adjunct: "When you discard a nonland card this way, …": only a nonland card discarded, rd.nonland)
  { const tw = /^when you discard a (nonland )?card this way,/.exec(lc(rec.a.text).trim());
  if (tw && (!c || /^(?:a (?:nonland )?card )?this way$/.test(lc(c).trim()))) {
    const rd = Object.assign({ whose: 'you', thisWay: true, condRead: !!c }, tw[1] ? { nonland: true } : {});
    Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
    Object.defineProperty(tr, 'rdDiscard', { value: rd, enumerable: false, configurable: true, writable: true });
    return rd; } }
  // e2 (Paranormal Analyst): "Whenever you manifest dread, …" (701.62) filed as a discard trigger: no discard event; effects.js
  // manifestOf queues it as manifest dread happens (the card it put into your graveyard: ctx.wentToGy); never heard here (thisWay)
  if (/^whenever you manifest dread,/.test(lc(rec.a.text).trim()) && (!c || /^whenever you manifest dread$/.test(lc(c).trim()))) {
    const rd = { whose: 'you', thisWay: true, dread: true, condRead: !!c };
    Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
    Object.defineProperty(tr, 'rdDiscard', { value: rd, enumerable: false, configurable: true, writable: true });
    return rd; }
  const rd = readHead(rec.a.text, def && (def.frontName || def.name));
  // e2 (Entropic Battlecruiser): a station striation's "N+" is k7d.js's gate (rec.stationN), not a condition of the trigger
  if (c && /^\d+\+$/.test(String(c).trim()) && def && def.keywords && def.keywords.has && def.keywords.has('station')) { Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true }); return rd; }
  // an intervening "if" (603.4) stays the trigger's condition (checked on trigger and on resolution), when it is read
  if (!rd.unread && c && /^if\b/.test(lc(c).trim()) && !require('./branch').isRead(tr.condition)) rd.unread = 'condition: ' + lc(c);
  else if (!rd.unread && c && !/^if\b/.test(lc(c).trim())) { if (condRestated(tr, rd.head)) rd.condRead = true; else rd.unread = 'condition: ' + lc(c); }
  Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
  Object.defineProperty(tr, 'rdDiscard', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
function parse(def) {
  for (const d of [def, def && def.backDef, def && def.frontDef].filter(Boolean)) for (const rec of d.triggers || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event) && !rec.keyword) read(rec, d);
}

// ---------------------------------------------------------------------------------------------------- deciding (fields only)
const kindFits = (rd, o) => !rd.kind || require('./discard').fits(o, rd.kind);
/** How many cards of the trigger's kind the event's batch holds (so far). */
function batchCount(rd, evt) { const b = evt.dBatch; return b ? b.objs.filter(o => kindFits(rd, o)).length : (evt.obj && kindFits(rd, evt.obj) ? 1 : 0); }
/** G: the trigger's controller; evt.controller 'you' = G discarded, 'opp' = evt.opp.game did. */
function fits(G, rd, evt, src) {
  if (!evt.obj || rd.thisWay) return false;
  const mine = evt.controller !== 'opp', who = mine ? G : (evt.opp && evt.opp.game) || null;
  if (rd.whose === 'you' && !mine) return false;
  if (rd.whose === 'opp' && mine) return false;
  if (rd.cycle && !evt.cycled) return false;
  if (rd.byOpp && !(evt.by && evt.by !== who)) return false;
  if (rd.self && evt.obj !== src) return false;
  if (rd.other && evt.obj === src) return false;
  if (rd.orSelf && evt.obj !== src && src.zone !== 'battlefield') return false;
  if (!kindFits(rd, evt.obj)) return false;
  if (rd.some && batchCount(rd, evt) !== rd.some) return false;
  if (rd.first === 'turn' && (rd.cycle ? evt.cycNth !== 1 : !(evt.dBatch && evt.dBatch.nth === 1))) return false;
  return true;
}
/** Off the battlefield the trigger is heard only for the card itself (cycled / discarded from the hand). */
const offField = (rd, evt, src) => (rd.self || rd.orSelf) && evt.obj === src;

/** The card pass's event: a card of the kind the head names, discarded the way it says. */
function synth(g, src, rec) {
  const rd = read(rec, src.def);
  if (rd.unread) return null;
  const h = rd.whose === 'opp' ? ((g.opps || []).map(p => p.game).find(x => x && !x.eliminated) || g) : g;
  const obj = rd.self || rd.orSelf ? src : (h.you.hand.find(o => o !== src && kindFits(rd, o)) || null);
  if (!obj) return null;
  const objs = []; for (let i = 0; i < (rd.some || 1); i++) objs.push(obj);
  const opp = (g.opps || []).find(p => p.game && p.game !== h);
  return { h, ev: 'discard', payload: { obj, controller: 'you', cycled: !!rd.cycle, by: rd.byOpp && opp ? opp.game : null, dBatch: { objs, nth: 1 }, cycNth: 1 } };
}

module.exports = { read, parse, fits, offField, batchCount, synth, readHead, EVENTS };
