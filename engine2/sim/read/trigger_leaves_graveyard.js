'use strict';
// P31e trigger:leaves_graveyard. "Whenever one or more cards leave your graveyard", "one or more creature / artifact cards",
// "during your turn", "whenever a card leaves your graveyard", "whenever a creature card leaves an opponent's graveyard",
// "whenever one or more cards are put into exile from your graveyard". Read here, once, into rec.a.trigger.rdGyL; Game#_emit
// decides from those fields only (fits()). The event: Game#move emits leaves_gy on the graveyard's owner for each card that
// leaves it, with evt.gyBatch (the cards that left between two settles of the table: one event, 603.2c) and evt.to; other
// seats hear it forwarded as an opponent's.
//
//   rd = {
//     whose   'you' | 'opp'               whose graveyard
//     types   ['creature'] ...            the card's types (none: any card)
//     some    "one or more": once per batch; otherwise once per card
//     during  'your_turn'
//     to      'exile': put into exile from it only
//     unread  the words not understood
//   }
const lc = s => String(s || '').toLowerCase();
const EVENTS = new Set(['leaves_graveyard']);
const TYPES = new Set(['creature', 'artifact', 'enchantment', 'land', 'instant', 'sorcery', 'planeswalker', 'battle']);

function readHead(text) {
  const l = lc(String(text || '').split('\n')[0]).replace(/^[^—]*—\s*/, (m) => (/\bwhen(?:ever)?\b/.test(m) ? m : '')).trim();
  const m = /^(?:whenever|when) ([^,.]*)/.exec(l);
  if (!m) return { unread: l.slice(0, 120) || '(no text)' };
  const h = m[1].trim();
  let x;
  if ((x = /^(one or more|a|an) (?:([a-z]+(?: (?:and\/)?or [a-z]+)?) )?cards? (?:leaves?|are put into exile from) (your|an opponent's) graveyard( during your turn)?$/.exec(h))) {
    const rd = { whose: x[3] === 'your' ? 'you' : 'opp', types: null, some: x[1] === 'one or more' };
    if (x[2]) { const ts = x[2].split(/ (?:and\/)?or /);   // (T326, Murktide Regent: "an instant or sorcery card": either type)
       if (!ts.every(t => TYPES.has(t))) return { unread: h }; rd.types = ts; }   // T149: "artifact and/or creature cards"
    if (/are put into exile/.test(h)) rd.to = 'exile';
    if (x[4]) rd.during = 'your_turn';
    if (/are put into exile/.test(h) && !rd.some) return { unread: h };
    return Object.defineProperty(rd, 'head', { value: h, enumerable: false });
  }
  // T326 (Golgari Brownscale): "When this card is put into your hand from your graveyard": this card only, to its owner's hand
  // (Game#move queues it: the card is the source from its new zone)
  if (/^this card is put into your hand from your graveyard$/.test(h) && /^when /.test(l)) return Object.defineProperty({ whose: 'you', types: null, some: false, self: true, to: 'hand' }, 'head', { value: h, enumerable: false });
  return { unread: h };
}
function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdGyL && tr.rdGyL.key === key) return tr.rdGyL;
  const rd = readHead(rec.a.text);
  const c = lc(tr.condition && tr.condition.text).trim().replace(/[.,]$/, '').replace(/^(?:whenever|when) /, '');
  if (!rd.unread && c) {
    if (/^if\b/.test(c)) { if (!require('./branch').isRead(tr.condition)) rd.unread = 'condition: ' + c; }
    else if (rd.head.includes(c) || c === 'during your turn' || /^(?:level \d+|class is level \d+(?: or higher)?)$/.test(c)) rd.condRead = true;   // a Class level: rec.minLevel gates it
    else rd.unread = 'condition: ' + c;
  }
  Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
  Object.defineProperty(tr, 'rdGyL', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
function parse(def) { for (const rec of (def && def.triggers) || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event) && !rec.keyword) read(rec, def); }

function fits(G, rd, evt, src) {
  const o = evt.obj;
  if (!o) return false;
  if (rd.whose === 'you' ? evt.controller === 'opp' : evt.controller !== 'opp') return false;
  if (rd.types && !rd.types.some(t => o.def.types.has(t))) return false;
  if (rd.to && evt.to !== rd.to) return false;
  if (rd.self && o !== src) return false;   // (T326: this card only)
  if (rd.during === 'your_turn' && G.table && G.table.active !== G) return false;
  return true;
}
/** The card pass: a card leaving the right graveyard. */
function synth(g, src, rec) {
  const rd = read(rec, src.def);
  if (rd.unread) return null;
  if (rd.self) return null;   // (T326: the card's own move to its hand; Game#move queues that one itself)
  const h = rd.whose === 'opp' ? ((g.opps.find(p => p.game && !p.game.eliminated) || {}).game || null) : g;
  if (!h) return null;
  const pool = h.you.graveyard.concat(h.you.library);
  const o = pool.find(x => x !== src && (!rd.types || rd.types.some(t => x.def.types.has(t))));
  if (!o) return null;
  return { h, ev: 'leaves_gy', payload: { obj: o, to: rd.to || 'exile', gyBatch: 'synth:' + (h.turnKey || '') + ':' + (synth.n = (synth.n || 0) + 1), controller: 'you' } };
}
module.exports = { read, parse, fits, synth, readHead, EVENTS };
