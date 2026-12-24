'use strict';
// P31b trigger:draw. Every wording decision about WHEN a card-draw trigger fires ("whenever you draw a card", "whenever an
// opponent draws a card except the first one they draw in each of their draw steps", "whenever you draw your second card
// each turn", "whenever you draw a card during an opponent's turn") is read here, once, into fields on the trigger
// (rec.a.trigger.rdDraw); Game#_emit decides from those fields only (fits()). The event: Game#draw emits draw for each card
// drawn, with its number this turn for that player (evt.index) and whether it is the draw step's own draw (evt.drawStep);
// an opponent's draw arrives forwarded (Table#forward) as controller 'opp'.
//
//   rd = {
//     whose     'you' | 'opp' | 'any' | 'enchanted' (enchanted player / opponent) | 'chosen' (src.chosenPlayer)
//     chosenName  "a card with the chosen name" (src.chosenName, the drawn card evt.obj)
//     nth       [N, ...]: the Nth card that player draws this turn ("your second card each turn", "first or second")
//     exceptDS  "except the first one they draw in each of their draw steps": not the draw step's own draw
//     onlyDS    "your first card during each of your draw steps": only the draw step's own draw
//     during    'your_turn' | 'opp_turn' (an opponent's turn, from the trigger's controller) | 'their_turn' (the drawer's)
//     condRead  the data's trigger condition only restates the head
//     unread    the words not understood: the trigger never fires and Game#skip records the gap
//   }
const lc = s => String(s || '').toLowerCase();
const ORD = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7 };

function names(def) {
  const out = new Set();
  for (const n of [def && def.name, def && def.frontName, def && def.copyName]) if (n) for (const p of String(n).split(' // ')) { out.add(lc(p)); out.add(lc(p.split(',')[0])); }
  return [...out].filter(Boolean).sort((a, b) => b.length - a.length);
}
function headOf(text, def) {
  for (const l0 of String(text || '').split('\n')) {
    let l = lc(l0).trim().replace(/^(?:[^—|]*[—|]\s*)/, (m) => (/\bwhen(?:ever)?\b/.test(m) ? m : ''));
    for (const n of names(def)) l = l.split(n).join('~');
    l = require('./compound_head').clause(l, /^draws? /) || l;   // T115: "whenever an opponent attacks …, draws …, or casts …"
    const m = /\bwhen(?:ever)? ([^,.]*?\bdraws? [^,.]+)/.exec(l);
    if (m) return m[1].replace(/^(?:this [a-z]+|~) enters and (?:whenever|when) /, '').trim();
  }
  return null;
}
const WHO = [[/^you$/, 'you'], [/^an opponent$/, 'opp'], [/^a player$/, 'any'], [/^enchanted (?:player|opponent)$/, 'enchanted'], [/^the chosen player$/, 'chosen']];   // (T326 Booby Trap: 'chosen', src.chosenPlayer)

function readHead(text, def) {
  const h = headOf(text, def);
  if (!h) return { unread: lc(text).slice(0, 120) || '(no text)' };
  // T99: "an opponent who controls an artifact named Wedding Ring" (the drawer controls such a permanent as it draws: fits)
  let named = null;
  const hn = /^an opponent who controls an? (artifact|creature|enchantment|land|permanent) named ([a-z0-9~][a-z0-9 ,'~-]*?) (draws? .+)$/.exec(h);
  const m = hn ? [h, 'an opponent', hn[3].replace(/^draws? /, '')] : /^(you|an opponent|a player|enchanted player|enchanted opponent|the chosen player) draws? (.+)$/.exec(h);
  if (hn) named = { type: hn[1], name: hn[2].trim() };
  if (!m) return { unread: h };
  const rd = {};
  if (named) rd.ctlNamed = named;
  for (const [re, k] of WHO) if (re.test(m[1])) rd.whose = k;
  let r = m[2], x;
  if ((x = / during (your|an opponent's|their) turn$/.exec(r))) { rd.during = x[1] === 'your' ? 'your_turn' : x[1] === 'their' ? 'their_turn' : 'opp_turn'; r = r.slice(0, x.index); }
  if (/ except the first one (?:you|they) draw in each of (?:your|their) draw steps$/.test(r)) { rd.exceptDS = true; r = r.replace(/ except the first one .*$/, ''); }
  if (r === 'a card') { /* plain */ }
  else if (r === 'a card with the chosen name' && rd.whose === 'chosen') rd.chosenName = true;   // T326 (Booby Trap): src.chosenName
  else if ((x = /^(?:your|their) ([a-z]+)(?: or ([a-z]+))? card (?:each turn|in a turn|this turn)$/.exec(r)) && ORD[x[1]] && (!x[2] || ORD[x[2]])) rd.nth = [ORD[x[1]]].concat(x[2] ? [ORD[x[2]]] : []);
  else if ((x = /^(?:your|their) ([a-z]+) card$/.exec(r)) && ORD[x[1]] && rd.during === 'their_turn') rd.nth = [ORD[x[1]]];      // "a player draws their second card during their turn"
  else if (/^your first card during each of your draw steps$/.test(r)) rd.onlyDS = true;
  else return { unread: h };
  Object.defineProperty(rd, 'head', { value: h, enumerable: false, configurable: true });
  return rd;
}

function condRestated(tr, head) {
  const c = lc(tr && tr.condition && tr.condition.text).trim().replace(/[.,]$/, '').replace(/^(?:whenever|when) /, '');
  if (!c) return false;
  if (/^(?:if|as long as|unless|only|while)\b/.test(c)) return false;
  return lc(head).includes(c);
}

function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdDraw && tr.rdDraw.key === key) return tr.rdDraw;
  // T326 (Keranos, God of Storms): "Whenever you reveal a land / nonland card this way, …" after its static "Reveal the first card
  // you draw on each of your turns" (read/reveal.js static first_draw): Game#draw runs it (rd.revealWay: the kind); never heard as a
  // draw; the data's condition is the head
  // (e3 Rowen: "a basic land card"; T326 Primitive Etchings: a creature card)
  const rw = /^whenever you reveal an? (land|basic land|nonland|instant or sorcery|creature) card this way,/i.exec(String(rec.a.text || '').trim());
  if (rw && (!tr.condition || /^whenever you reveal an? (?:land|basic land|nonland|instant or sorcery|creature) card this way$/i.test(String(tr.condition.text || '').trim()))) {
    const r0 = { revealWay: lc(rw[1]), whose: 'none', condRead: !!tr.condition };
    Object.defineProperty(r0, 'key', { value: key, enumerable: false, configurable: true });
    Object.defineProperty(tr, 'rdDraw', { value: r0, enumerable: false, configurable: true, writable: true });
    return r0; }
  const rd = readHead(rec.a.text, def);
  if (!rd.unread && condRestated(tr, rd.head)) rd.condRead = true;
  Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
  Object.defineProperty(tr, 'rdDraw', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
/** cards.js castOptions: read every draw trigger of the card (both faces). */
function parse(def) {
  for (const d of [def, def && def.backDef, def && def.frontDef].filter(Boolean)) for (const rec of d.triggers || []) if (rec.a && rec.a.trigger && rec.a.trigger.event === 'draw' && !rec.keyword) read(rec, d);
}

// ---------------------------------------------------------------------------------------------------- deciding (fields only)
/** G: the trigger's controller; evt.controller 'you' = G drew, 'opp' = evt.opp.game drew. */
function fits(G, rd, evt, src) {
  if (rd.revealWay) return false;
  const mine = evt.controller !== 'opp', drawer = mine ? G : (evt.opp && evt.opp.game) || null;
  if (rd.whose === 'you' && !mine) return false;
  if (rd.whose === 'opp' && mine) return false;
  if (rd.whose === 'enchanted' && !(src.enchantsPlayer && src.enchantsPlayer === drawer)) return false;
  if (rd.whose === 'chosen') { const cp = src && src.chosenPlayer, cg = cp && (cp.game || cp); if (!cg || cg !== drawer) return false; }   // T326 (Booby Trap)
  if (rd.chosenName && !(src && src.chosenName && evt.obj && evt.obj.def && String((evt.obj.frontDef || evt.obj.def).name).split(' // ').includes(src.chosenName))) return false;
  if (rd.ctlNamed && !ctlNamedFits(drawer, rd.ctlNamed, src)) return false;   // T99
  if (rd.nth && !rd.nth.includes(evt.index)) return false;
  if (rd.exceptDS && evt.drawStep) return false;
  if (rd.onlyDS && !evt.drawStep) return false;
  if (rd.during) {
    const A = G.table ? G.table.active : G;
    if (rd.during === 'your_turn' && A !== G) return false;
    if (rd.during === 'opp_turn' && A === G) return false;
    if (rd.during === 'their_turn' && A !== drawer) return false;
  }
  return true;
}

/** T99: does player h control a permanent of that type with that name ('~': the trigger source's own name)? */
function ctlNamedFits(h, q, src) {
  if (!h || !h.bf) return false;
  const want = q.name === '~' ? lc(String((src && (src.frontDef || src.def) && (src.frontDef || src.def).name) || '').split(' // ')[0]) : q.name;
  return h.bf.some(o => (q.type === 'permanent' || o.def.types.has(q.type)) && lc(String(o.def.name || '').split(' // ')[0]) === want);
}
module.exports = { read, parse, fits, readHead, ctlNamedFits };
