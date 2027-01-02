'use strict';
// trip3: text-changing effects (612): "Change the text of target spell or permanent by replacing all instances of one color
// word with another" (Sleight of Mind), "... one basic land type with another" (Magical Hack), "... one creature type with
// another" (Artificial Evolution), for good or until end of turn (Whim of Volrath).
//
// The object's card is built again (cards.js buildDef) from its data with the words changed: its rules text, its keywords
// ("swampwalk", "protection from black"), the colours its filters name, and (612.2: a word on the type line) the creature
// or basic land types on its type line. Never a card name (612.2), a mana symbol or the card's own colour. The new
// definition's `formBase` is the card as it was, so it is that card again wherever it goes (Game#move, 400.7).
// `o.textFx` = [{ kind, from, to, until }] in order; `o.textBase` the definition under them; `o.textDef` the one shown.

const COLORS = ['white', 'blue', 'black', 'red', 'green'];
const LETTER = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const LANDS = ['plains', 'island', 'swamp', 'mountain', 'forest'];
const IRREG = { elf: 'elves', dwarf: 'dwarves', wolf: 'wolves', werewolf: 'werewolves', mouse: 'mice', fungus: 'fungi', ox: 'oxen', octopus: 'octopuses', sphinx: 'sphinxes', fox: 'foxes', lynx: 'lynxes' };
const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const plural = w => IRREG[w] || (/(?:s|x|ch|sh)$/.test(w) ? w + 'es' : w + 's');
const caseLike = (orig, w) => (orig === orig.toUpperCase() && orig.length > 1 ? w.toUpperCase() : orig[0] === orig[0].toUpperCase() ? w[0].toUpperCase() + w.slice(1) : w);

/** Word pairs (lowercase) one swap replaces, longest first: the word, its plural / non- / -walk forms. */
function pairsOf(sw) {
  const f = sw.from, t = sw.to;
  if (sw.kind === 'land') return [[f === 'plains' ? 'plains' : f + 's', t === 'plains' ? 'plains' : t + 's'], [f + 'walk', t + 'walk'], [f, t]];
  if (sw.kind === 'creature') return [[plural(f), plural(t)], [f, t]];
  return [[f, t]];
}
/** One string with the swap made, word by word ("nonblack" too), names kept. */
function swapText(s, sw, names) {
  if (typeof s !== 'string' || !s) return s;
  const keep = [];
  let out = s;
  for (const n of names) if (n && n.length > 2) out = out.replace(new RegExp(esc(n), 'gi'), m => { keep.push(m); return '\u0000' + (keep.length - 1) + '\u0000'; });
  const pairs = pairsOf(sw), map = new Map(pairs.map(([a, b]) => [a, b]));
  const re = new RegExp('\\b(non-?)?(' + pairs.map(p => esc(p[0])).join('|') + ')\\b', 'gi');
  out = out.replace(re, (m, non, w) => (non || '') + caseLike(w, map.get(w.toLowerCase())));
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[+i]);
}
/** A deep copy of card data with the swap made in every string, colour list (filters) and keyword. */
function swapDeep(x, sw, names, key) {
  if (typeof x === 'string') return key === 'name' || key === 'face_name' || key === 'mana_cost' || key === 'mana' ? x : swapText(x, sw, names);
  if (Array.isArray(x)) {
    if ((key === 'colors' || key === 'colours') && sw.kind === 'color') return x.map(c => (String(c).toUpperCase() === LETTER[sw.from] ? (String(c).length === 1 ? LETTER[sw.to] : sw.to) : String(c).toLowerCase() === sw.from ? sw.to : c));
    return x.map(y => swapDeep(y, sw, names, key));
  }
  if (!x || typeof x !== 'object') return x;
  const o = {};
  for (const [k, v] of Object.entries(x)) o[k] = /^rd/.test(k) ? undefined : swapDeep(v, sw, names, k);
  return o;
}
/** The card data with one swap made (its faces' rules text, keywords, filters; a type word on the type line). */
function swapEntry(entry, sw) {
  const ir = entry.ir, row = entry.row || {};
  const names = [entry.name].concat(String(entry.name).split(' // ')).concat(((ir && ir.faces) || []).map(f => f.face_name));
  const faces = ((ir && ir.faces) || []).map(f => {
    const nf = Object.assign({}, f);
    for (const k of ['abilities', 'restrictions', 'costs']) if (f[k] != null) nf[k] = swapDeep(f[k], sw, names, k);
    // a basic land type's own mana ability (305.6), printed as its reminder: the new type's
    if (sw.kind === 'land' && Array.isArray(nf.abilities) && f.types && (f.types.sub || []).some(t => String(t).toLowerCase() === sw.from)) {
      const U = { plains: 'W', island: 'U', swamp: 'B', mountain: 'R', forest: 'G' }, a0 = U[sw.from], a1 = U[sw.to];
      nf.abilities = nf.abilities.map(a => (a && a.kind === 'mana' && new RegExp('^\\(?\\{T\\}: Add \\{' + a0 + '\\}\\.\\)?$').test(String(a.text || '').trim())
        ? Object.assign({}, a, { text: String(a.text).replace('{' + a0 + '}', '{' + a1 + '}'), effects: (a.effects || []).map(e => (e && e.mana === a0 ? Object.assign({}, e, { mana: a1 }) : e)) }) : a));
    }
    if (Array.isArray(f.keywords)) nf.keywords = f.keywords.map(k => (k && typeof k === 'object' ? Object.assign({}, k, { name: swapText(k.name, sw, []), param: k.param == null ? k.param : swapText(String(k.param), sw, []) }) : k));
    if ((sw.kind === 'creature' || sw.kind === 'land') && f.types && Array.isArray(f.types.sub)) nf.types = Object.assign({}, f.types, { sub: f.types.sub.map(t => (String(t).toLowerCase() === sw.from ? caseLike(String(t), sw.to) : t)) });
    return nf;
  });
  let fj = row.faces_json;
  if (fj) { const arr = typeof fj === 'string' ? (() => { try { return JSON.parse(fj); } catch (_) { return null; } })() : fj; if (Array.isArray(arr)) fj = arr.map(f => Object.assign({}, f, { oracle_text: swapText(f.oracle_text, sw, names), type_line: sw.kind === 'color' ? f.type_line : swapTypeLine(f.type_line, sw) })); }
  const nrow = Object.assign({}, row, { oracle_text: swapText(row.oracle_text, sw, names), type_line: sw.kind === 'color' ? row.type_line : swapTypeLine(row.type_line, sw), faces_json: fj });
  return Object.assign({}, entry, { row: nrow, ir: Object.assign({}, ir, { faces }) });
}
function swapTypeLine(tl, sw) {
  if (typeof tl !== 'string') return tl;
  const i = tl.indexOf('—'); if (i < 0) return tl;
  return tl.slice(0, i) + tl.slice(i).replace(new RegExp('\\b' + esc(sw.from) + '\\b', 'gi'), m => caseLike(m, sw.to));
}
/** The definition `base` (a face of its card) with the swaps made, or null when its card data is not kept. */
function swapDef(base, swaps) {
  const C = require('./cards');
  const root = base.formBase || base, entry = C.entryOf(root);
  if (!entry) return null;
  let e = entry;
  for (const sw of swaps) e = swapEntry(e, sw);
  const full = C.buildDef(e);
  const faces = [full, full.backDef, full.prepDef].filter(Boolean);
  const nd = faces.find(d => d.name === root.name) || full;
  nd.formBase = root; nd.textChanged = swaps.slice();
  return nd;
}

const NONCRE = new Set(LANDS.concat(['aura', 'equipment', 'vehicle', 'saga', 'class', 'room', 'case', 'shrine', 'curse', 'cartouche', 'rune', 'background', 'food', 'treasure', 'clue', 'blood', 'gold', 'map', 'powerstone', 'junk', 'incubator', 'fortification', 'contraption', 'attraction', 'lesson', 'trap', 'adventure', 'arcane', 'omen', 'desert', 'gate', 'lair', 'locus', 'mine', 'power-plant', 'tower', "urza's", 'cave', 'sphere', 'spacecraft', 'planet', 'town', 'siege', 'role', 'shard', 'bobblehead', 'stone']));
let CRE = null;
/** Creature types (the subtype list without the other kinds' and the planeswalkers' names), lowercase. */
function creatureTypes() {
  if (CRE) return CRE;
  const pw = new Set(['ajani', 'aminatou', 'angrath', 'arlinn', 'ashiok', 'bahamut', 'basri', 'bolas', 'calix', 'chandra', 'comet', 'dack', 'dakkon', 'daretti', 'davriel', 'dihada', 'domri', 'dovin', 'ellywick', 'elminster', 'elspeth', 'estrid', 'freyalise', 'garruk', 'gideon', 'grist', 'guff', 'huatli', 'jace', 'jared', 'jaya', 'jeska', 'kaito', 'karn', 'kasmina', 'kaya', 'kiora', 'koth', 'liliana', 'lolth', 'lukka', 'minsc', 'mordenkainen', 'nahiri', 'narset', 'niko', 'nissa', 'nixilis', 'oko', 'quintorius', 'ral', 'rowan', 'saheeli', 'samut', 'sarkhan', 'serra', 'sivitri', 'sorin', 'szat', 'tamiyo', 'tasha', 'teferi', 'teyo', 'tezzeret', 'tibalt', 'tyvar', 'ugin', 'urza', 'venser', 'vivien', 'vraska', 'vronos', 'will', 'windgrace', 'wrenn', 'xenagos', 'yanggu', 'yanling', 'zariel']);
  CRE = new Set(require('./subtypes.json').map(x => String(x).toLowerCase()).filter(x => !NONCRE.has(x) && !pw.has(x)));
  return CRE;
}
/** Words of one kind the object's text (and type line, for a type) has now: what a swap can change. */
function wordsIn(o, kind) {
  const d = o.def, names = [d.name, d.frontName].filter(Boolean);
  let t = String(d.text || '');
  for (const n of names) t = t.split(n).join(' ');
  t = t.toLowerCase().replace(/\([^)]*\)/g, ' ');
  const kws = [...(d.keywords || new Map())].map(([k, v]) => k + ' ' + (v || '')).join(' ').toLowerCase();
  const all = t + ' ' + kws;
  if (kind === 'color') return COLORS.filter(c => new RegExp('\\b(?:non-?)?' + c + '\\b').test(all));
  if (kind === 'land') return LANDS.filter(l => new RegExp('\\b' + l + '(?:s|walk)?\\b').test(all) || (d.subLc || []).includes(l));
  const cre = creatureTypes();
  const inText = [...new Set(all.split(/[^a-z'-]+/))].map(w => (cre.has(w) ? w : cre.has(w.replace(/s$/, '')) ? w.replace(/s$/, '') : Object.keys(IRREG).find(k => IRREG[k] === w) || null)).filter(w => w && cre.has(w));
  return [...new Set(inText.concat((d.subLc || []).filter(s => cre.has(s))))];
}

/**
 * The AI's text change on `o` ({ kind, from, to, v }, v > 0 when it helps), or null when its text has no word of the kinds.
 * Its own permanent: a word the opponents' permanents have (landwalk, protection) or, for a creature type, its own creatures'
 * (a lord). Another player's: a word to one no permanent has (its protection, lord or landwalk then does nothing).
 */
function plan(g, o, rd, mine) {
  const games = g.table ? g.table.games.filter(h => !h.eliminated) : [g];
  const all = games.flatMap(h => h.bf), opps = games.filter(h => h !== g).flatMap(h => h.bf), own = g.bf;
  const has = (x, kind, w) => (kind === 'color' ? ((x.home || g).chars ? ((x.home || g).chars(x).colors || x.def.colors || []) : x.def.colors || []).includes(LETTER[w])
    : kind === 'land' ? !!x.def.isLand && (x.def.subLc || []).includes(w) : !!x.def.isCreature && (x.def.subLc || []).includes(w));
  const n = (list, kind, w) => list.filter(x => { try { return has(x, kind, w); } catch (_) { return false; } }).length;
  let best = null;
  for (const kind of rd.kinds || []) {
    const froms = wordsIn(o, kind); if (!froms.length) continue;
    const vocab = kind === 'color' ? COLORS : kind === 'land' ? LANDS : [...new Set(all.flatMap(x => (x.def.isCreature ? x.def.subLc || [] : [])).filter(t => creatureTypes().has(t)).concat(['saproling', 'kithkin', 'homunculus']))];
    for (const from of froms) for (const to of vocab) {
      if (to === from || to === rd.notTo) continue;
      let v = mine ? (kind === 'creature' ? n(own, kind, to) - n(own, kind, from) : n(opps, kind, to) - n(opps, kind, from)) : n(all, kind, from) - n(all, kind, to);
      if (mine && o.def.isLand && kind === 'land') v -= 2;      // its own mana changed
      if (!best || v > best.v) best = { kind, from, to, v };
    }
  }
  return best;
}

/** Makes `sw` ({ kind, from, to }) on `o` for good (until null) or until end of turn ('eot'). False when it cannot. */
function apply(g, o, sw, until) {
  if (!o || !o.def) return false;
  if (o.textFx && o.def !== o.textDef) { o.textFx = null; o.textBase = null; o.textDef = null; }   // left and came back: a new object (400.7)
  const base = o.textFx ? o.textBase : o.def;
  const list = (o.textFx || []).concat([Object.assign({}, sw, { until: until || null })]);
  const nd = swapDef(base, list);
  if (!nd) return false;
  const h = o.home || g;
  o.textBase = base; o.textFx = list; o.textDef = nd; o.def = nd;
  h.dirty(); if (h.table) h.table.crossDirty = true;
  return true;
}
/** The cleanup step (514.2): text changes "until end of turn" end. */
function endTurn(g) {
  for (const h of (g.table ? g.table.games : [g])) for (const o of h.bf || []) {
    if (!o.textFx) continue;
    if (o.def !== o.textDef) { o.textFx = null; o.textBase = null; o.textDef = null; continue; }
    if (!o.textFx.some(x => x.until === 'eot')) continue;
    const keep = o.textFx.filter(x => x.until !== 'eot');
    if (!keep.length) { o.def = o.textBase; o.textFx = null; o.textBase = null; o.textDef = null; }
    else { const nd = swapDef(o.textBase, keep); if (nd) { o.def = nd; o.textDef = nd; o.textFx = keep; } }
    h.note(`    ${o.def.name}: a text change ends`); h.dirty(); if (h.table) h.table.crossDirty = true;
  }
}

/**
 * Exchange of Words: "For as long as this enchantment remains on the battlefield, exchange the text boxes of those creatures."
 * Each creature is its card built again with the other's rules text (its abilities and keywords; not its name, types, cost
 * or size). `o.boxFx` = { base, def, src, entry }; the state-based check (Game#sba, endWhile) puts each back once `src` is gone.
 */
function boxSwap(g, a, b, src, perm) {
  const C = require('./cards');
  const ea = C.entryOf(a.def.formBase || a.def), eb = C.entryOf(b.def.formBase || b.def);
  if (!ea || !eb) return false;
  const faceOf = (e, d) => (e.ir.faces || []).find(f => f.face_name === d.name) || e.ir.faces[0];
  const fa = faceOf(ea, a.def), fb = faceOf(eb, b.def);
  // house5 (Deadpool, Trading Card and Harold and Bob, First Numens): the text names its own object (201.4b: "Harold and Bob" in the
  // text box means the creature that has it), so the moved words name the other one: its full name and its short name (before the comma)
  const leg = new Set([a.def, b.def].filter(d => d && d.isLegendary).map(d => String(d.name || '').trim()));
  const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), short = n => { const t = String(n || '').split(',')[0].trim(); const m = t === String(n || '').trim() && (/^(.+?) (?:of )?the [A-Z]/.exec(t) || (leg.has(t) && /^([A-Z][\w'-]+) of [A-Z]/.exec(t))); return m ? m[1] : t; };   // (tw a104: "Carth the Lion" is "Carth" in its own text; a305 seed-88305 g6: "Loran of the Third Path" is "Loran"; tw a1072 g7: a legend's "Sharae of Numbing Depths" is "Sharae")
  const rename = (str, from, to) => { let t = String(str); if (from && to && from !== to) { t = t.split(from).join(to); const sf = short(from), st = short(to); if (sf && sf !== from) t = t.replace(new RegExp('\\b' + esc(sf) + '\\b', 'g'), st); } return t; };
  // (tw a97 game 4, Henzie "Toolbox" Torre: a name with quotes goes into JSON text escaped, or the clone can't be parsed)
  const jq = n => (n == null ? n : JSON.stringify(String(n)).slice(1, -1));
  const clone = (x, from, to) => (x == null ? x : JSON.parse(rename(JSON.stringify(x), jq(from), jq(to))));
  const textOf = (e, d) => String(d.faceText || d.text || (e.row || {}).oracle_text || '');
  const make = (e, f, d, f2, d2, e2) => {
    const nf = Object.assign({}, f, { abilities: clone(f2.abilities, d2.name, d.name) || [], keywords: clone(f2.keywords) || [], restrictions: clone(f2.restrictions, d2.name, d.name) || [] });
    // (twin-a3 a2338 game 18: Deadpool, Trading Card's text box given to Ojer Kaslem, Deepest Growth, "power/toughness missing from the card
    // data", a 0/0 put into the graveyard): a double-faced card's size is on its face, not the row; the face's own is kept
    let fj = (e.row || {}).faces_json; if (typeof fj === 'string') { try { fj = JSON.parse(fj); } catch (_) { fj = null; } }
    const face = Array.isArray(fj) ? (fj.find(x => x && (x.name === d.name || x.name === d.frontName)) || fj.find(x => x && x.name === String(d.name || '').split(' // ')[0])) : null, row0 = e.row || {};
    const size = face ? Object.assign({}, row0.power == null && face.power != null ? { power: face.power, toughness: face.toughness } : {}, row0.loyalty == null && face.loyalty != null ? { loyalty: face.loyalty } : {}) : {};
    const ne = Object.assign({}, e, { row: Object.assign({}, e.row, { oracle_text: rename(textOf(e2, d2), d2.name, d.name), faces_json: null }, size), ir: Object.assign({}, e.ir, { faces: e.ir.faces.map(x => (x === f ? nf : x)) }) });
    const full = C.buildDef(ne), nd = [full, full.backDef].filter(Boolean).find(x => x.name === d.name) || full;
    nd.formBase = d.formBase || d; nd.textBox = d2.name;
    return nd;
  };
  const na = make(ea, fa, a.def, fb, b.def, eb), nb = make(eb, fb, b.def, fa, a.def, ea);
  for (const [o, nd] of [[a, na], [b, nb]]) { o.boxFx = { base: o.def, def: nd, src, entry: src ? src.bfEntries || 0 : 0 }; if (perm) o.boxFx.perm = true; o.def = nd; const h = o.home || g; h.dirty(); }
  (g.table || g).textWhile = true; if (g.table) g.table.crossDirty = true;
  return true;
}
/** Game#sba: an exchange of text boxes whose source has left the battlefield ends. */
function endWhile(g) {
  let any = false;
  for (const h of (g.table ? g.table.games : [g])) for (const o of h.bf || []) {
    const x = o.boxFx; if (!x) continue;
    if (o.def !== x.def) { o.boxFx = null; continue; }
    any = true;
    if (x.perm || (x.src && x.src.zone === 'battlefield' && (x.src.bfEntries || 0) === x.entry)) continue;   /* perm: Deadpool's exchange lasts */
    o.def = x.base; o.boxFx = null; h.note(`    ${o.def.name}: its own text box again`); h.dirty(); if (h.table) h.table.crossDirty = true;
  }
  if (!any) (g.table || g).textWhile = false;
}

/**
 * e3e415 (Swirl the Mists, read/change_type.js 'mists'): while such a permanent is on the battlefield with a colour chosen, every colour word
 * in the text of each permanent and spell is that one (the latest of them, 613.7): its other colour words swapped to it (o.mists the chosen
 * word; until 'mists' among o.textFx, so the other text changes stay); when none is left, each is its own text again. Game#sba.
 */
const isMists = d => (d.statics || []).some(r => ((r.a && r.a.effects) || []).some(e => e && e.op === 'change_type' && e.rd && e.rd.form === 'mists'));
function mistsSync(g) {
  const T = g.table, games = T ? T.games.filter(h => !h.eliminated) : [g];
  const srcs = games.flatMap(h => h.bf).filter(o => o.zone === 'battlefield' && !o.phasedOut && !o.neutered && o.chosenColor && isMists(o.def)).sort((a, b) => (a.ts || 0) - (b.ts || 0));
  const want = srcs.length ? (FULL[srcs[srcs.length - 1].chosenColor] || String(srcs[srcs.length - 1].chosenColor).toLowerCase()) : null;
  if (!want && !(T || g).mistsOn) return;
  (T || g).mistsOn = !!want;
  const objs = games.flatMap(h => h.bf.filter(o => o.zone === 'battlefield')).concat(T ? T.stack.filter(it => it && it.kind === 'spell' && it.obj).map(it => it.obj) : []);
  for (const o of objs) {
    if (o.textFx && o.def !== o.textDef) { o.textFx = null; o.textBase = null; o.textDef = null; o.mists = null; }
    const has = o.mists || null;
    if (has === want) continue;
    const keep = (o.textFx || []).filter(x => x.until !== 'mists');
    const base = o.textFx ? o.textBase : o.def;
    if (want && !wordsIn({ def: base }, 'color').some(c => c !== want)) { if (has) { /* falls through to drop the old swap */ } else continue; }
    const add = want && wordsIn({ def: base }, 'color').some(c => c !== want) ? COLORS.filter(c => c !== want).map(c => ({ kind: 'color', from: c, to: want, until: 'mists' })) : [];
    const list = keep.concat(add);
    const h = o.home || g;
    if (!list.length) { o.def = base; o.textFx = null; o.textBase = null; o.textDef = null; }
    else { const nd = swapDef(base, list); if (!nd) continue; o.textBase = base; o.textFx = list; o.textDef = nd; o.def = nd; }
    o.mists = add.length ? want : null;
    h.dirty(); if (h.table) h.table.crossDirty = true;
  }
}
const FULL = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };

module.exports = { mistsSync, boxSwap, endWhile, plan, creatureTypes, COLORS, LANDS, LETTER, swapText, swapEntry, swapDef, wordsIn, apply, endTurn, plural };
