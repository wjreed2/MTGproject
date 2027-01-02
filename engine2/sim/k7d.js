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
  // (twin-a1 a2303 game 14: Borg Scout Sphere's data kept Station's reminder words, "Tap another creature you control: Put charge counters
  // equal to its power on this Spacecraft.", as an ability of its own: the AI tapped creatures into it 40 times, past its 6+, with no
  // station limits) that record is the keyword's reminder, not another ability (702.184a)
  const REMIND = /^tap another (?:untapped )?creature you control: put (?:a number of )?charge counters (?:equal to its power )?on this (?:spacecraft|planet|permanent|artifact)(?: equal to (?:its|the tapped creature's) power)?\.?(?:\s*station only as a sorcery\.?)?$/i;
  for (const k of ['triggers', 'statics', 'activated', 'replacements', 'manaAbilities']) def[k] = (def[k] || []).filter(x => { const t = String((x.a && x.a.text) || '').trim(); return !/^\s*station\b/i.test(t) && !(k === 'activated' && REMIND.test(t)); });
  if (!r) { def.k7dUnread = (def.k7dUnread || []).concat('station: not read: ' + String(((def.rdKw || {}).station || {}).unread || '').slice(0, 80)); def.activated.push(stationRec()); return; }
  def.stationCreatureAt = r.creatureAt;
  def.activated.push(stationRec());
  for (const k of ['triggers', 'statics', 'activated', 'replacements', 'manaAbilities']) for (const x of def[k] || []) {
    if (!recN.has(x)) continue;
    x.stationN = recN.get(x);
    x.a = Object.assign({}, x.a, { effects: unguard(x.a.effects) });
    // a mana ability's reading made before the station condition came off (read/add_mana.js ability caches a.rdMana): it saw
    // the striation's "N+" as an unread mana condition, so it is read again from the effects as they are now
    delete x.a.rdMana;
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
// matSpec (the materials' words) is read/keyword.js's (P40b): rdKw.craft.spec.
const matSpec = RK.matSpec;
const TYPES = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'instant', 'sorcery', 'battle'];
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
  // c5c34c (Wretched Bonemass, Mastercraft Raptor): "one or more": every graveyard card that fits too (free materials; the back
  // face counts them: total power, keywords), at least n
  if (spec.orMore && xs.length >= spec.n) { const gy = xs.filter(o => o.zone === 'graveyard'); return gy.length >= spec.n ? gy : xs.slice(0, spec.n); }
  return xs.length >= spec.n ? xs.slice(0, spec.n) : null;
}
function craftParse(def) {
  // P40b: the printed line is read by read/keyword.js (rdKw.craft: cost, spec); the card data's own spelled-out craft
  // ability is dropped (RK.craftOwnRecord) and this record runs instead. Unread: Game#audit records the keyword's gap.
  for (const k of ['triggers', 'statics', 'activated', 'replacements']) def[k] = (def[k] || []).filter(r => !RK.craftOwnRecord(r.a));
  const r = RK.kw(def, 'craft');
  if (!r) return;
  def.activated.push({ a: { kind: 'activated', cost: { mana: r.cost, other: 'craft' }, activation_limit: 'sorcery_only',
    effects: [{ op: 'transform_flip', zone_from: 'exile', zone_to: 'battlefield', text: "Return this card transformed under its owner's control." }],
    text: 'Craft with ' + r.spec.text + ' ' + r.cost }, idx: 'craft', craft: r.spec });
}

function parse(def) {
  if (def.keywords.has('craft')) craftParse(def);
  if (def.keywords.has('station')) stationParse(def);
}

const KEYS = ['station', 'craft'];
// Cards a kernel scenario has played sentence by sentence (scripts/sim-playtest-k7d-test.js).
const VERIFIED = new Set([
  "Idol of the Deep King // Sovereign's Macuahuitl",   // c5c34c: scripts/sim-part-c5-test.js (craft with Ornithopter from the graveyard: Macuahuitl, attached on entering)
  'Entropic Battlecruiser',   // e2: scripts/sim-part-e2-test.js (station, its 1+ discard trigger, 8+ flying and attack)
  'Sarcophagus, Ship of the Dead',   // b76: scripts/sim-part-house23-pilot-test.js (station, the dies counter only while no creature, 10+ flying)
  'Visage of Dread // Dread Osseosaur',   // e3e415: craft and back face in scripts/sim-playtest-k7d-test.js; its "you choose an artifact or creature card" discard in scripts/sim-part-trip3-test.js
  "Kaslem's Stonetree // Kaslem's Strider",   // trip3: scripts/sim-part-trip3-test.js (its enter look puts a land tapped; craft with a Cave from the graveyard: a 5/5)
  'Jade Seedstones // Jadeheart Attendant', 'U.S.S. Cerritos, Following Up', "Queen's Diamond", 'Susurian Dirgecraft', 'Borg Scout Sphere', 'Tetzin, Gnome Champion // The Golden-Gear Colossus', "K'Vort-Class Raider", 'U.S.S. Stargazer, Here and There', 'Transwarp Hub', 'U.S.S. Voyager, Lone Wanderer', 'Class-F Shuttlecraft', 'U.S.S. Defiant, Mirror Migrant', 'U.S.S. Defiant, Tough Little Ship', 'U.S.S. Enterprise-E, Sovereign', 'U.S.S. Prometheus, Prototype', 'Shuttlecraft Galileo', 'U.S.S. Discovery, at Black Alert',   // trip3: scripts/sim-part-trip3-test.js (craft with a creature card from the graveyard: 7/7, life; station by Craw Wurm, its two Officers)
  'D-7 Battle Cruiser', 'Oberth-Class Starship', 'U.S.S. Excelsior, Cutting Edge',   // trip3: scripts/sim-part-trip3-test.js (station by Craw Wurm, then Gray Ogre; the 3+ Klingon, the enter search / destroy, flying)
  // c5c34c (rescan-0930): scripts/sim-part-c5-test.js (Kavaron: enters tapped, taps for R, stationed to 12, its Robot / +1/+0 and haste
  // ability; Larval Scoutlander: the enter sacrifice and two basics tapped, 6 not a creature, 8 a flying creature; Infinite Guideline Station:
  // two Robots (itself and Alela multicolored), 12 a flying creature, its attack draws two)
  'Kavaron, Memorial World', 'Larval Scoutlander', 'Infinite Guideline Station',
  'U.S.S. Farragut, Bold Explorer',   // trip3: scripts/sim-part-trip3-test.js (station by Craw Wurm then Gray Ogre: 6, then 8, a 4/4 flying creature; the landfall put, end-step bottom and draw)
  "K't'inga-Class Battle Cruiser",   // online b28: scripts/sim-part-house23-pilot-test.js (station by Craw Wurm: 6, a 5/5 flying artifact creature)
  'Enterprise NX-01', "I.K.S. Negh'Var, Imperial Flagship", 'U.S.S. Enterprise-D, Galaxy-Class', "U.S.S. Reliant, From Hell's Heart",   // online b19: scripts/sim-part-house23-pilot-test.js (the enter tap and stun counter; station by Craw Wurm to 6, flying and vigilance; Negh'Var 6 and 8 not a creature, 10 a flying creature; mix12 Enterprise-D: each turn's first charge counters exile the top card, 8 a flying creature; U.S.S. Reliant: its enter return with a finality counter, 6 not a creature, 12 a flying one)
  'U.S.S. Enterprise-A, Free Spirit', 'Rescue Skiff',   // picard: scripts/sim-part-picard-test.js (station by tapping, the 6+ / 10+ creature, flying, lifelink)
  'Wedgelight Rammer', 'Lumen-Class Frigate', 'Galvanizing Sawship', 'Uthros Scanship', 'Suurok-Class Science Vessel', 'Atmospheric Greenhouse',
  'Pinnacle Kill-Ship', 'Warmaker Gunship', 'Extinguisher Battleship', 'Class-4 Tactical Cube', 'Debris Field Crusher', 'Sledge-Class Seedship',
  // H1 (Helga deck): scripts/sim-playtest-h1-test.js
  'Deep Space 9', 'Evendo, Waking Haven',
  // craft
  'Oteclan Landmark', 'Oteclan Landmark // Oteclan Levitator', 'Tithing Blade', 'Tithing Blade // Consuming Sepulcher',
  // P40b: scripts/sim-part-keyword-p40b-test.js
  'Clay-Fired Bricks // Cosmium Kiln', 'Waterlogged Hulk // Watertight Gondola', 'Ore-Rich Stalactite // Cosmium Catalyst', "Paleontologist's Pick-Axe // Dinosaur Headdress",
  // T96: scripts/sim-playtest-k7d-test.js (more station cards, three seats)
  'Uthros, Titanic Godcore', 'The Eternity Elevator', 'Adagia, Windswept Bastion', 'Uthros Research Craft', 'Susur Secundi, Void Altar',
  'Dawnsire, Sunstar Dreadnought', 'The Seriema', 'Hearthhull, the Worldseed', 'Inspirit, Flagship Vessel', 'Exploration Broodship',
  // T264: scripts/sim-playtest-k7d-test.js (the back face's cast ban, three seats; front and craft: sim-playtest-cards-test.js)
  'Unstable Glyphbridge', 'Unstable Glyphbridge // Sandswirl Wanderglyph',
  // e2: scripts/sim-part-e2-test.js (the Golem, the craft, the back face's Golem and its condition, three seats)
  "Master's Guide-Mural", "Master's Guide-Mural // Master's Manufactory",
  // e2: scripts/sim-part-e2-test.js (the craft with an artifact card from the graveyard, the back face's granted attack trigger)
  'Dire Flail', 'Dire Flail // Dire Blunderbuss',
  // T326: scripts/sim-part-t326-test.js (the discard-then-draw, the craft with Dinosaurs from the battlefield and graveyard, the
  // back face's power from the exiled cards: read/amount.js craftPow; person and AI)
  "Saheeli's Lattice", "Saheeli's Lattice // Mastercraft Raptor",
  // T326: scripts/sim-part-t326-test.js (station by Hill Giant's power, a flying artifact creature at 3+; the enters / dies discard-draw)
  'U.S.S. Enterprise-C, Time-Tossed',
  // T326: scripts/sim-part-t326-test.js (no reminder text: stationed by Craw Wurm then Gray Ogre, 6 then 8, a 3/5 flying artifact
  // creature at 8 (read/keyword.js: the printed P/T beside the highest striation); its tap's linked exiles, the creature cards I own back
  // on combat damage)
  'S.S. Botany Bay',
  // T326: scripts/sim-part-t326-test.js (the craft with two creature cards from the graveyard, the back face's shared-type choice and
  // its free next spell of that type; person and AI)
  'Eye of Ojer Taq', 'Eye of Ojer Taq // Apex Observatory',
  // trip3: scripts/sim-part-trip3-test.js (crafted with four nonlands with activated abilities; Locus has each of their abilities,
  // once each turn, and copies it)
  'The Enigma Jewel', 'The Enigma Jewel // Locus of Enlightenment',
  // c5c34c: scripts/sim-part-c5-test.js (crafted with two creature cards from the graveyard; Bonemass's size and the keywords of the
  // exiled materials, lost when one leaves exile)
  'Altar of the Wretched', 'Altar of the Wretched // Wretched Bonemass',
  // c5c34c: scripts/sim-part-c5-test.js (crafted with three cards of three colours from the graveyard; Effigy's size and its mana of
  // each colour among the materials)
  'Sunbird Standard', 'Sunbird Standard // Sunbird Effigy',
  // c5c34c: scripts/sim-part-c5-test.js (crafted with a Dinosaur, a Merfolk, a Pirate and a Vampire from the graveyard; The Grim
  // Captain's attack returns a crafted creature card tapped and attacking)
  'Throne of the Grim Captain', 'Throne of the Grim Captain // The Grim Captain',
  // T326: scripts/sim-part-t326-test.js (stationed (the AI after combat) or charged; each card's striations and other sentences:
  // Labship's 2/2 flyer, a Spacecraft below its striation too (Game#isCreature: a type-changing effect); Enterprise's landfall charge)
  'Synthesizer Labship', 'Wurmwall Sweeper', 'Fell Gravship', 'Type-03 Borg Vessel', 'Starship Enterprise', 'Specimen Freighter',
  // T326: scripts/sim-part-t326-test.js (the front's enters trigger, crafted with an artifact from the battlefield or graveyard, the back face)
  'Inverted Iceberg', 'Inverted Iceberg // Iceberg Titan', 'Spring-Loaded Sawblades', 'Spring-Loaded Sawblades // Bladewheel Chariot',
  'Lodestone Needle', 'Lodestone Needle // Guidestone Compass',
  'H.M.S. Bounty, Unlikely Timeship',   // c5c34c: scripts/sim-part-c5-test.js (the Whale search, stationed by two Craw Wurms to 8+: flying, the hit's draw and one extra turn a game)
  'Romulan Bird-of-Prey',   // c5c34c: scripts/sim-part-c5-test.js (hexproof while not a creature, charge counters from a noncreature spell, stationed by Craw Wurm to 8: a flying creature)
  'Borg Cube',   // twin a202: scripts/sim-part-twin-a1-test.js (its enters exile, stationed by two Craw Wurms to 12: a 6/6, artifact creatures fly; attack assimilates the card exiled with it)
  'Braided Net', 'Braided Net // Braided Quipu',   // (the net counters' tap and its activation ban, crafted, the Quipu's draw and tuck)
]);
function audit(def) {
  const out = (def.k7dUnread || []).slice();
  const name = def.frontName || def.name;
  const ks = KEYS.filter(k => def.keywords.has(k) || (k === 'station' && def.stationTiers));
  if (ks.length && !VERIFIED.has(name)) out.push('K7d keyword (' + ks.join(', ') + '): not yet verified by a kernel scenario');
  return out;
}

module.exports = { parse, audit, VERIFIED, stationCreature, charged, STATION_TEXT, craftCands, craftOk, craftDefault, matSpec };
