'use strict';
// K5 trigger:mill. The card data files every "a card is put into a graveyard" head under the event 'mill'. Read once into
// rec.a.trigger.rdMillT; Game#_emit decides from the fields only (an unread head keeps the older path, and the lock gives
// the card words:trigger:mill, so it is never verified).
//   rd = { hear: 'mill' | 'to_graveyard', whose: 'you' | 'opp' | 'any', kind: null | 'creature' | 'land' | 'nonland' |
//          'permanent' | 'noncreature', some: one or more (once per batch), from: 'library' | 'any' }  |  { unread: '<words>' }
// Read (701.17 mill; 400.7 a card put into a graveyard):
//   "whenever one or more [kind] cards are put into <your | an opponent's | a> graveyard from <your | their | a> library"
//   "whenever a [kind] card is put into <whose> graveyard from <...> library"
//   "whenever <you | an opponent | a player> mill(s) one or more [kind] cards" / "... mills a [kind] card"
//   "whenever one or more [kind] cards are milled" (any player's)
//   "whenever a [kind] card is put into <your | an opponent's> graveyard from anywhere" (one card at a time; a token is no card)
// Not read (each needs more than these fields): "this card is put into your graveyard from your library" (a trigger from the graveyard), colours, "for
// the first time each turn", "during your turn", "other than the battlefield", "into a library", "discards or mills".
const RML = require('./mill');
const lc = s => String(s || '').toLowerCase();
const KIND = '(creature|land|nonland|permanent|noncreature)';
const WHOSE = { your: 'you', "an opponent's": 'opp', "a player's": 'any', 'a': 'any', you: 'you', 'an opponent': 'opp', 'a player': 'any' };
const EVENTS = new Set(['mill']);
function headOf(a) { return lc(a.text).replace(/^[^—]*— /, '').split(',')[0].trim(); }
function read(rec) {
  const a = rec && (rec.a || rec); const tr = a && a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(a.text || '');
  if (tr.rdMillT && tr.rdMillT.key === key) return tr.rdMillT;
  const head = headOf(a);
  let rd = null, m;
  const old = RML.trigger(rec);   // P46's four library / mills forms
  if (old) rd = Object.assign({ from: 'library' }, old);
  else if ((m = new RegExp('^whenever one or more (?:' + KIND + ' )?cards are milled$').exec(head))) rd = { hear: 'mill', whose: 'any', kind: m[1] || null, some: true, from: 'library' };
  else if ((m = new RegExp("^whenever an? (?:" + KIND + " )?card is put into (your|an opponent's) graveyard from anywhere$").exec(head))) rd = { hear: 'to_graveyard', whose: WHOSE[m[2]], kind: m[1] || null, some: false, from: 'any' };
  // T219: "whenever a black card is put into an opponent's graveyard from anywhere" (Compost): one card at a time, of that colour
  // (Game#_emit: rd.colour on the card's colours; a token is no card)
  else if ((m = /^whenever an? (white|blue|black|red|green) card is put into (your|an opponent's) graveyard from anywhere$/.exec(head))) rd = { hear: 'to_graveyard', whose: WHOSE[m[2]], kind: null, colour: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[m[1]], some: false, from: 'any' };
  // T14: "whenever one or more [kind] cards are put into your graveyard from anywhere [during your turn] [for the first time each
  // turn]" with the data's once-each-turn (Crawling Infestation: "This ability triggers only once each turn"; Crawling Sensation):
  // the first card of the first batch fires it and nothing more that turn, so one card at a time is the same trigger
  else if ((m = new RegExp("^whenever one or more (?:" + KIND + " )?cards are put into (your|an opponent's) graveyard from anywhere( during your turn)?( for the first time each turn)?$").exec(head)) && tr.once_each_turn)
    rd = { hear: 'to_graveyard', whose: WHOSE[m[2]], kind: m[1] || null, some: false, from: 'any', once: true, during: m[3] ? 'your_turn' : null };
  // trip3 (Titania, Voice of Gaea): "whenever one or more [kind] cards are put into <your | an opponent's> graveyard from anywhere":
  // once for the cards one mill, one resolving spell or ability or one pass of state-based actions puts there (Game#move anyBatch)
  else if ((m = new RegExp("^whenever one or more (?:" + KIND + " )?cards are put into (your|an opponent's) graveyard from anywhere$").exec(head)))
    rd = { hear: 'to_graveyard', whose: WHOSE[m[2]], kind: m[1] || null, some: true, from: 'any' };
  // T229: "whenever a [subtype] [kind] card is put into <whose> graveyard from anywhere other than the battlefield" (Disa the
  // Restless): one card at a time, any zone but the battlefield (from 'nonbf'); `sub` = the card's creature type
  else if ((m = new RegExp("^whenever an? (?:([a-z]+) )??(?:" + KIND + " )?card is put into (your|an opponent's) graveyard from anywhere other than the battlefield$").exec(head)) && !(m[1] && /^(?:creature|land|nonland|permanent|noncreature|white|blue|black|red|green)$/.test(m[1])))
    rd = { hear: 'to_graveyard', whose: WHOSE[m[3]], kind: m[2] || null, sub: m[1] || null, some: false, from: 'nonbf' };
  // T229: "when this card is put into your graveyard from your library" (Gaea's Blessing, Narcomoeba): the card itself, heard
  // from the graveyard (cards.js sets rec.gy from rd.self)
  // (trip3, Creeping Chill: the card's own name, "When Creeping Chill is put into …": read(rec) has no def to name it; one card's name)
  else if (/^when (?:this card|~|(?!(?:an?|another|one|each|all|any) )[a-z][a-z ,'-]*?) is put into your graveyard from your library$/.test(head)) rd = { hear: 'to_graveyard', whose: 'you', kind: null, self: true, some: false, from: 'library' };
  // T326: "whenever one or more cards are put into a library from anywhere" (Wan Shi Tong, All-Knowing): any player's library, any
  // zone (Game#move emits 'to_library', forwarded to every seat; a token is no card), once for the cards one resolution puts there
  else if (/^whenever one or more cards are put into a library from anywhere$/.test(head)) rd = { hear: 'to_library', whose: 'any', kind: null, some: true, from: 'any' };
  // T326 (Lo and Li, Royal Advisors: "Whenever an opponent discards a card or mills one or more cards, …"): the data files the line
  // twice, a discard trigger (read/trigger_discard.js, the "or mills" taken off) and this one: the mill half, once per batch
  else if ((m = /^whenever (an opponent|a player|you) discards? a card or mills? one or more cards$/.exec(head))) rd = { hear: 'mill', whose: WHOSE[m[1]], kind: null, some: true, from: 'library' };
  // e2 (Desert Warfare: "… and whenever a Desert card is put into your graveyard from your hand or library, …", cards.js splits the
  // line): one card at a time from either zone (from 'hand_library'); a card type is the kind, any other word the card's subtype
  else if ((m = /^whenever an? ([a-z]+) card is put into (your|an opponent's) graveyard from your hand or library$/.exec(head))) rd = Object.assign({ hear: 'to_graveyard', whose: WHOSE[m[2]], kind: null, some: false, from: 'hand_library' }, new RegExp('^' + KIND + '$').test(m[1]) ? { kind: m[1] } : { sub: m[1] });
  if (!rd) rd = { unread: head.slice(0, 120) };
  Object.defineProperty(rd, 'key', { value: key, enumerable: false });
  Object.defineProperty(tr, 'rdMillT', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
function parse(def) { for (const rec of (def && def.triggers) || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event) && !rec.keyword) read(rec); }
module.exports = { read, parse, EVENTS };
