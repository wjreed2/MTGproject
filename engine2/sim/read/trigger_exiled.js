'use strict';
// P31f trigger:exiled. "When ~ dies or is put into exile (from the battlefield)" (the exile half: the data files the dies half
// as its own record, read by read/trigger_leave.js), "whenever a creature is exiled from the battlefield", "whenever a creature
// other than ~ is exiled from the battlefield", "when ~ is put into exile from the battlefield", and the card batches "whenever
// one or more cards are put into exile [from your hand / from your library and/or your graveyard / from graveyards and/or the
// battlefield] [during your turn]". Read here, once, into rec.a.trigger.rdExl; Game#_emit decides from those fields only.
// The event: Game#move emits exiled for each card put into exile from another zone (evt.from; evt.exBatch: the cards exiled
// between two settles of the table, one event, 603.2c); other seats hear it forwarded as an opponent's.
//
//   rd = {
//     form   'obj'   a permanent leaving the battlefield for exile: rd.lv is read/trigger_leave.js's reading of the same head
//                    as a dies head (self / other / whose / what / attached), checked by its fits() on the object as it left
//            'cards' one or more cards: rd.from (zones it came from, null: anywhere), rd.whose ('you': your hand / library /
//                    graveyard; 'opp': cards an opponent owns), rd.during ('your_turn'); once per batch; rd.alt { by: 'you',
//                    kind }: "or a spell or ability you control exiles one or more <kind>s from the battlefield" (T256);
//                    "that many": batchCount, the batch's cards that fit; rd.dup: the data's second record of the same head
//     unread the words not understood; foreign: another event's head (foretell: Game's foretold event)
//   }
const lc = s => String(s || '').toLowerCase();
const EVENTS = new Set(['exiled']);
let TLV = null;

function headOf(text) {
  const l = lc(String(text || '').split('\n')[0]).replace(/\([^)]*\)/g, '').replace(/^[^—]{1,60}—\s*(?=when)/, '').trim();
  const m = /^((?:whenever|when) [^,.]*)/.exec(l);
  return m ? m[1].trim() : l.slice(0, 160);
}
function readHead(text, def) {
  let h = headOf(text);
  let x;
  // T326 (Dream Devourer): "Whenever you foretell a card": Game#foretell's own event (foretold), the listener's controller foretelling
  if (/^whenever you foretell a card$/.test(h)) return { form: 'foretold', hearAs: 'foretold' };
  if (/^whenever you foretell\b/.test(h)) return { unread: h, foreign: true };
  // the card batches
  // T256: "... or a spell or ability you control exiles one or more <permanents / creatures / ...> from the battlefield" (Hero of
  // Bretagard, Ranar): a second half, permanents (tokens too) exiled by what the listener controls (evt.by, Game#emitExiled)
  let alt = null;
  if ((x = /^(.+?) or a spell or ability you control exiles one or more (permanents|creatures|artifacts|enchantments|lands|nonland permanents) from the battlefield$/.exec(h))) { alt = { by: 'you', kind: x[2].replace(/s$/, '') }; h = x[1]; }
  // T256: "one or more cards an opponent owns" (The Heron Moon): whose 'opp'
  if ((x = /^whenever one or more cards an opponent owns are put into exile$/.exec(h))) return { form: 'cards', from: null, whose: 'opp', during: null, alt };
  if ((x = /^whenever one or more cards are put into exile(?: from (your hand|your graveyard|your library and\/or your graveyard|graveyards and\/or the battlefield))?( during your turn)?$/.exec(h))) {
    const rd = { form: 'cards', from: null, whose: 'any', during: x[2] ? 'your_turn' : null, alt };
    if (x[1] === 'your hand') { rd.from = ['hand']; rd.whose = 'you'; }
    else if (x[1] === 'your library and/or your graveyard') { rd.from = ['library', 'graveyard']; rd.whose = 'you'; }
    else if (x[1] === 'your graveyard') { rd.from = ['graveyard']; rd.whose = 'you'; }
    else if (x[1]) rd.from = ['graveyard', 'battlefield'];
    return rd;
  }
  // T326 (Kaya, Spirits' Justice): "whenever one or more creatures you control and/or creature cards in your graveyard are put into exile":
  // one batch (603.2c) of creatures from your battlefield (tokens too) and creature cards from your graveyard (rd.kind)
  if (!alt && /^whenever one or more creatures you control and\/or creature cards in your graveyard are put into exile$/.test(h)) return { form: 'cards', from: ['battlefield', 'graveyard'], whose: 'you', during: null, alt: null, kind: 'creature' };
  // trip3 (The War Doctor): "whenever one or more other permanents phase out and whenever one or more other cards are put into exile
  // from anywhere": two batches, each once (603.2c): the exile batches, and the phasing batches (Game#phaseOutWith 'phased_out',
  // evt.phased); other: not the listener itself; cards: no token is a card
  if (!alt && /^whenever one or more other permanents phase out and whenever one or more other cards are put into exile from anywhere$/.test(h)) return { form: 'cards', from: null, whose: 'any', during: null, alt: null, other: true, cards: true, phased: true };
  if (alt) return { unread: h };
  // e2 (Market Gnome): "… is exiled from the battlefield while you're activating a craft ability": the trigger's condition (Game checks it, evt.crafting)
  h = h.replace(/ while you'?re activating a craft ability$/, '');
  // a permanent leaving for exile: the same head as a dies head, read by read/trigger_leave.js
  let as = null;
  if ((x = /^(when(?:ever)? .+?) dies or is put into exile(?: from the battlefield)?( while its power is \w+ or (?:greater|less))?$/.exec(h))) as = x[1] + ' dies' + (x[2] || '');   // (T179: Syr Vondam's "while its power is N or greater", the data's lk_power condition, checked by Game)
  else if ((x = /^(when(?:ever)? .+?) is (?:put into exile|exiled) from the battlefield$/.exec(h))) as = x[1] + ' dies';
  if (!as) return { unread: h };
  if (!TLV) TLV = require('./trigger_leave');
  const raw = String(text || '').split('\n')[0];
  // keep the card's own name as written (read/trigger_leave.js turns it into ~); swap only the verb
  const src = raw.replace(/\b(a|an) ([a-z]+) other than [^,]+?(?= (?:dies|is (?:put into exile|exiled)))/i, 'another $2').replace(/\s+(?:dies or is put into exile(?: from the battlefield)?|is (?:put into exile|exiled) from the battlefield)(?=,)/i, ' dies');
  const lv = TLV.readHead(src === raw ? as : src, def, 'dies');
  if (!lv || lv.unread || lv.kw || lv.delayed || lv.later || lv.n !== 1 || (lv.hear || []).join() !== 'dies') return { unread: h };
  return { form: 'obj', lv };
}
function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdExl && tr.rdExl.key === key) return tr.rdExl;
  let rd = readHead(rec.a.text, def);
  const h = headOf(rec.a.text);
  // T256: the data files each half of an "X or Y" batch head as its own record with the same words: the first reads the whole
  // head (one trigger, 603.2c), the others are that same ability (rd.dup: never heard; the card pass makes the first's event)
  if (rd.alt && !rd.unread) { const first = ((def && def.triggers) || []).find(r => r.a && r.a.trigger && EVENTS.has(r.a.trigger.event) && !r.keyword && r.a.text === rec.a.text); if (first && first !== rec) rd = Object.assign({}, rd, { dup: first }); }
  const c = lc(tr.condition && tr.condition.text).trim().replace(/[.,]$/, '').replace(/^(?:whenever|when) /, '');
  if (!rd.unread && c) {
    if (/^if\b/.test(c)) { if (!require('./branch').isRead(tr.condition)) rd.unread = 'condition: ' + c; }   // intervening if (603.4): Game checks it
    else if (/^while its power is\b/.test(c) && rd.lv && rd.lv.whilePower) {}
    else if (/^while you'?re activating a craft ability$/.test(c) && require('./branch').isRead(tr.condition)) {}   // e2 (Market Gnome): Game checks it   // T179: a real condition (lk_power): Game checks it
    else if (h.includes(c) || c === 'from the battlefield' || (c === 'during your turn' && rd.during)) rd.condRead = true;
    else rd.unread = 'condition: ' + c;
  }
  Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
  Object.defineProperty(tr, 'rdExl', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
function parse(def) { for (const rec of (def && def.triggers) || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event) && !rec.keyword) read(rec, def); }

function fits(G, rd, evt, src, F) {
  const o = evt.obj;
  if (rd.form === 'foretold') return !!o && evt.controller !== 'opp';   // T326 (Dream Devourer)
  if (!o || rd.dup) return false;
  if (rd.form === 'obj') {
    if (evt.from !== 'battlefield') return false;
    if (!TLV) TLV = require('./trigger_leave');
    return TLV.fits(G, rd.lv, evt, src, F, 'dies');
  }
  if (rd.other && o === src) return false;
  if (evt.phased) return !!rd.phased;
  if (rd.cards && o.isToken) return false;
  return cardFits(G, rd, evt);
}
// one card of a batch: the main half (zone, whose card, whose turn), or the alt half (a permanent of that kind exiled from the
// battlefield by a spell or ability the listener controls)
function cardFits(G, rd, evt) {
  if (rd.during === 'your_turn' && G.table && G.table.active !== G) return false;
  if (rd.alt && evt.from === 'battlefield' && evt.by === G && altKind(rd.alt.kind, evt.obj)) return true;
  if (rd.from && !rd.from.includes(evt.from)) return false;
  if (rd.kind && !altKind(rd.kind, evt.obj)) return false;   // (T326 Kaya, Spirits' Justice: creatures only)
  if (rd.whose === 'you' && evt.controller === 'opp') return false;
  if (rd.whose === 'opp' && evt.controller !== 'opp') return false;
  return true;
}
function altKind(k, o) {
  const t = o && o.def && o.def.types;
  if (k === 'permanent') return true;
  if (!t || !t.has) return false;
  return k === 'nonland permanent' ? !t.has('land') : t.has(k);
}
/** "that many": the cards of this batch that fit, as the listener G sees them (Game#emitExiled's list). */
function batchCount(G, rd, evt) {
  const T = G.table || G, L = T.exList && T.exList.key === evt.exBatch ? T.exList.list : null;
  if (!L) return 1;
  const n = L.filter(e => cardFits(G, rd, { obj: e.obj, from: e.from, by: e.by, controller: e.g === G ? 'you' : 'opp' })).length;
  return n || 1;
}
/** The card pass: a card of the right kind put into exile from the right zone. */
function synth(g, src, rec) {
  const rd = read(rec, src.def);
  if (rd.unread) return null;
  if (rd.dup) return synth(g, src, rd.dup);
  if (rd.form === 'cards') {
    if (rd.whose === 'opp' && g.table) { for (const h of g.table.games) if (h !== g && !h.eliminated) { const o = h.you.graveyard[0] || h.you.library[0]; if (o) return { h, ev: 'exiled', payload: { obj: o, from: o.zone, controller: 'you', exBatch: 'synth:' + (synth.n = (synth.n || 0) + 1) } }; } return null; }
    const from = rd.from ? rd.from[0] : 'graveyard', pool = from === 'battlefield' ? g.bf : g.you[from] || [];
    const o = pool.find(x => x !== src && (!rd.kind || altKind(rd.kind, x))) || (rd.kind ? null : g.you.graveyard[0] || g.you.library[0]);
    return o ? { h: g, ev: 'exiled', payload: { obj: o, from, controller: 'you', exBatch: 'synth:' + (synth.n = (synth.n || 0) + 1) } } : null;
  }
  // a permanent at the table the head names, as if put into exile from the battlefield (seen as it is)
  const F = require('../filter');
  if (rd.lv.self) return { h: g, ev: 'exiled', payload: { obj: src, from: 'battlefield', controller: 'you' } };
  if (rd.lv.attached) return src.attachedTo ? { h: src.attachedTo.home || g, ev: 'exiled', payload: { obj: src.attachedTo, from: 'battlefield', controller: 'you' } } : null;
  for (const h of g.table ? g.table.games.filter(x => !x.eliminated) : [g]) for (const o of h.bf) {
    if (o === src) continue;
    const evt = h === g ? { obj: o, from: 'battlefield', controller: 'you' } : { obj: o, from: 'battlefield', controller: 'opp', opp: { game: h } };
    if (fits(g, rd, evt, src, F)) return { h, ev: 'exiled', payload: { obj: o, from: 'battlefield', controller: 'you' } };
  }
  return null;
}
module.exports = { cardFits, read, parse, fits, synth, readHead, batchCount, EVENTS };
