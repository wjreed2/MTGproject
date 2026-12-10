'use strict';
// K7d keyword abilities, implemented from the Comprehensive Rules rather than from the card data's spelled-out copies.
//
// Station (702.184, 721): "Station" means "Tap another untapped creature you control: Put a number of charge counters on
// this permanent equal to the tapped creature's power. Activate only as a sorcery." A station symbol "{N+}" is a static
// ability: as long as the permanent has N or more charge counters, it has the abilities of that striation, and with a P/T
// box it is also an artifact creature with that base power and toughness (721.2a-b). Every printed line after the first
// "N+ |" line belongs to the latest striation (the striations run to the bottom of the text box, 721.3).
// parse(def) (cards.js castOptions): the card data's own "Station" record is replaced by STATION_TEXT's; each record of a
// striation gets rec.stationN (Game#active gates it) and loses the data's own counter condition ("9+", "8 or more charge
// counters"). Game#isCreature: def.stationCreatureAt. A line no record covers is recorded (k7dUnread).
//
// audit(def): the reasons a card stays flagged: a wording not read, or a card no kernel scenario has played sentence by
// sentence yet (VERIFIED, scripts/sim-playtest-k7d-test.js).

const STATION_TEXT = 'Station (Tap another creature you control: Put charge counters equal to its power on this permanent. Station only as a sorcery.)';
const stationRec = () => ({ a: { kind: 'activated', cost: { other: 'Tap another creature you control' }, activation_limit: 'sorcery_only',
  effects: [{ op: 'put_counter', counter_kind: 'charge', n: { kind: 'variable', formula: 'its power' }, target: { who: 'you', object: { or_self: true } }, text: 'Put charge counters equal to its power on this permanent' }],
  text: STATION_TEXT }, idx: 'station', station: true });
const RK = require('./read/keyword');
const condN = c => RK.stationCondN(c);   // the data's own reading of a station symbol as a condition (read/keyword.js)

/** Remove the station condition (any N) from an effect list, unwrapping branches it guarded. */
function unguard(list) {
  const out = [];
  for (const e of list || []) {
    if (!e) continue;
    if (e.op === 'branch' && condN(e.condition) != null && (e.sub || []).length) { out.push(...unguard(e.sub)); continue; }
    const x = Object.assign({}, e);
    if (condN(x.condition) != null) delete x.condition;
    if (x.sub) x.sub = unguard(x.sub);
    if (x.modes && x.modes.options) x.modes = Object.assign({}, x.modes, { options: x.modes.options.map(unguard) });
    out.push(x);
  }
  return out;
}
/** Station from read/keyword.js's fields (P40): the striations, which record belongs to which, the creature threshold. */
function stationParse(def) {
  const r = RK.kw(def, 'station');
  // the data's own Station records go; the rules' one is added
  const recN = r ? r.recN : new Map();
  for (const k of ['triggers', 'statics', 'activated', 'replacements', 'manaAbilities']) def[k] = (def[k] || []).filter(x => !/^\s*station\b/i.test(String((x.a && x.a.text) || '')));
  if (!r) { def.k7dUnread = (def.k7dUnread || []).concat('station: not read: ' + String(((def.rdKw || {}).station || {}).unread || '').slice(0, 80)); def.activated.push(stationRec()); return; }
  def.stationCreatureAt = r.creatureAt;
  def.activated.push(stationRec());
  for (const k of ['triggers', 'statics', 'activated', 'replacements', 'manaAbilities']) for (const x of def[k] || []) {
    if (!recN.has(x)) continue;
    x.stationN = recN.get(x);
    x.a = Object.assign({}, x.a, { effects: unguard(x.a.effects) });
    if (x.a.trigger && condN(x.a.trigger.condition) != null) x.a.trigger = Object.assign({}, x.a.trigger, { condition: null });
    if (x.a.condition && condN(x.a.condition) != null) x.a = Object.assign({}, x.a, { condition: null });
  }
  for (const t of r.tiers) if (t.kws) def.statics.push({ a: { kind: 'static', applies_to: { or_self: true }, effects: t.kws.map(k => ({ op: 'grant_keyword', keyword: k, duration: 'while_condition', target: { who: 'you', object: { or_self: true } } })), text: t.n + '+ | ' + t.text }, idx: 'station' + t.n, stationN: t.n });
  // keywords of a striation that the data also listed as the card's own
  for (const t of r.tiers) for (const k of t.kws || []) if (def.keywords.has(k)) def.keywords.delete(k);
  def.stationTiers = r.tiers;
}
const STATION_KW = RK.STATION_KW;

/** Has this station permanent N or more charge counters (721.2a)? */
const charged = (obj, n) => ((obj.counters || {}).charge || 0) >= n;
/** Is it an artifact creature now (721.2b)? On the battlefield only (721.2c). */
function stationCreature(obj) { const d = obj.def; return d.stationCreatureAt != null && obj.zone === 'battlefield' && charged(obj, d.stationCreatureAt); }

// Craft (702.167): "Craft with [materials] [cost]" means "[Cost], Exile this permanent, Exile [materials] from among permanents
// you control and/or cards in your graveyard: Return this card to the battlefield transformed under its owner's control.
// Activate only as a sorcery." Materials named by a type or subtype alone are permanents or cards (702.167b); "cards" are
// graveyard cards only. matSpec reads the forms printed so far; anything else is recorded unread.
const NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const COLW = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const TYPES = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'instant', 'sorcery', 'battle'];
function matSpec(text) {
  const t = String(text || '').trim().toLowerCase();
  // "a Dinosaur, a Merfolk, a Pirate, and a Vampire": one of each
  if (/^an? [a-z]+(?:, an? [a-z]+)*,? and an? [a-z]+$/.test(t)) return { each: t.split(/,\s*(?:and\s+)?|\s+and\s+/).map(w => w.replace(/^an?\s+/, '').trim()), n: 0, text: t };
  const m = /^(a|an|one|two|three|four|five|six|seven|eight)( or more)?(?:\s+(.*))?$/.exec(t) || ['', 'one', '', t];
  const n = NUMW[m[1]] || 1, orMore = !!m[2]; let rest = (m[3] || '').trim();
  const spec = { n, orMore, text: t, cardsOnly: false, share: false, preds: [] };
  if (/^that share a card type$/.test(rest)) { spec.share = true; return spec; }
  if (/\bcards?$/.test(rest)) { spec.cardsOnly = true; rest = rest.replace(/\s*\bcards?$/, ''); }
  const wa = /\s*with activated abilities$/.exec(rest); if (wa) { spec.activated = true; rest = rest.slice(0, wa.index); }
  const col = /^(white|blue|black|red|green)\s+/.exec(rest); if (col) { spec.color = COLW[col[1]]; rest = rest.slice(col[0].length); }
  if (!rest) return spec;
  const words = rest.split(/\s+and\/or\s+|\s+or\s+/).map(w => w.replace(/s$/, '').trim());
  for (const w of words) { if (w === 'nonland') spec.nonland = true; else if (TYPES.includes(w)) spec.preds.push({ type: w }); else if (/^[a-z]+$/.test(w)) spec.preds.push({ sub: w === 'merfolk' ? 'merfolk' : w }); else return null; }
  return spec;
}
/** Does object o (a permanent you control, or a card in your graveyard) fit material word set `spec` (one of `each` if given)? */
function fits(g, o, spec, word) {
  const d = o.def, onBf = o.zone === 'battlefield';
  const isType = ty => (ty === 'creature' && onBf ? g.isCreature(o) : d.types.has(ty));
  const isSub = w => (onBf ? require('./filter').hasSub(g, o, w) : (d.subLc || []).includes(w));
  if (word) return isSub(word) || isType(word);
  if (spec.nonland && d.types.has('land')) return false;
  if (spec.color && !(d.colors || []).includes(spec.color)) return false;
  if (spec.activated && !((d.activated || []).length || (d.manaAbilities || []).length || (d.loyaltyAbilities || []).length)) return false;
  if (spec.preds.length && !spec.preds.some(p => (p.type ? isType(p.type) : isSub(p.sub)))) return false;
  return true;
}
/** The objects craft may exile (602.2 / 702.167b): other permanents you control and/or cards in your graveyard. */
function craftCands(g, obj, spec) {
  const bf = spec.cardsOnly ? [] : g.bf.filter(o => o !== obj && o.zone === 'battlefield' && !o.stolen);
  return bf.concat(g.you.graveyard).filter(o => (spec.each ? spec.each.some(w => fits(g, o, spec, w)) : fits(g, o, spec)));
}
/** Is `pick` a legal set of materials? */
function craftOk(g, spec, pick) {
  if (spec.each) {
    if (pick.length !== spec.each.length) return false;
    const used = new Set();
    const go = i => { if (i === spec.each.length) return true; for (const o of pick) if (!used.has(o) && fits(g, o, spec, spec.each[i])) { used.add(o); if (go(i + 1)) return true; used.delete(o); } return false; };
    return go(0);
  }
  if (spec.share) return pick.length === 2 && TYPES.some(ty => pick.every(o => o.def.types.has(ty)));
  return spec.orMore ? pick.length >= spec.n : pick.length === spec.n;
}
/** A legal set exists among `cands` (the default pick: graveyard cards, then tokens, then the cheapest). */
function craftDefault(g, spec, cands) {
  const cost = o => (o.zone === 'graveyard' ? 0 : o.isToken ? 1 : 2 + (o.def.mv || 0));
  const xs = cands.slice().sort((a, b) => cost(a) - cost(b));
  if (spec.each) { const out = []; for (const w of spec.each) { const o = xs.find(x => !out.includes(x) && fits(g, x, spec, w)); if (!o) return null; out.push(o); } return craftOk(g, spec, out) ? out : null; }
  if (spec.share) { for (const ty of TYPES) { const ys = xs.filter(o => o.def.types.has(ty)); if (ys.length >= 2) return ys.slice(0, 2); } return null; }
  return xs.length >= spec.n ? xs.slice(0, spec.n) : null;
}
function craftParse(def) {
  const printed = String(def.faceText || def.text || '');
  const m = /(?:^|\n)\s*craft with (.+?) ((?:\{[^}]+\})+)/i.exec(printed);
  for (const k of ['triggers', 'statics', 'activated', 'replacements']) def[k] = (def[k] || []).filter(r => !/^\s*craft with\b/i.test(String((r.a && r.a.text) || '')) && !/^exile this artifact[,.] exile\b/i.test(String((r.a && r.a.cost && r.a.cost.other) || '').trim()));
  if (!m) { def.k7dUnread = (def.k7dUnread || []).concat('craft: printed line not found'); return; }
  const spec = matSpec(m[1]);
  if (!spec) { def.k7dUnread = (def.k7dUnread || []).concat('craft: materials not read: ' + m[1]); return; }
  def.activated.push({ a: { kind: 'activated', cost: { mana: m[2].toUpperCase(), other: 'craft' }, activation_limit: 'sorcery_only',
    effects: [{ op: 'transform_flip', zone_from: 'exile', zone_to: 'battlefield', text: "Return this card transformed under its owner's control." }],
    text: 'Craft with ' + m[1] + ' ' + m[2] }, idx: 'craft', craft: spec });
}

function parse(def) {
  if (def.keywords.has('craft') || /(^|\n)\s*craft with /i.test(String(def.faceText || def.text || ''))) craftParse(def);
  if (def.keywords.has('station')) stationParse(def);
}

const KEYS = ['station', 'craft'];
// Cards a kernel scenario has played sentence by sentence (scripts/sim-playtest-k7d-test.js).
const VERIFIED = new Set([
  'Wedgelight Rammer', 'Lumen-Class Frigate', 'Galvanizing Sawship', 'Uthros Scanship', 'Suurok-Class Science Vessel', 'Atmospheric Greenhouse',
  'Pinnacle Kill-Ship', 'Warmaker Gunship', 'Extinguisher Battleship', 'Class-4 Tactical Cube', 'Debris Field Crusher', 'Sledge-Class Seedship',
  // H1 (Helga deck): scripts/sim-playtest-h1-test.js
  'Deep Space 9', 'Evendo, Waking Haven',
  // craft
  'Oteclan Landmark', 'Oteclan Landmark // Oteclan Levitator', 'Tithing Blade', 'Tithing Blade // Consuming Sepulcher',
]);
function audit(def) {
  const out = (def.k7dUnread || []).slice();
  const name = def.frontName || def.name;
  const ks = KEYS.filter(k => def.keywords.has(k) || (k === 'station' && def.stationTiers));
  if (ks.length && !VERIFIED.has(name)) out.push('K7d keyword (' + ks.join(', ') + '): not yet verified by a kernel scenario');
  return out;
}

module.exports = { parse, audit, VERIFIED, stationCreature, charged, STATION_TEXT, craftCands, craftOk, craftDefault, matSpec };
