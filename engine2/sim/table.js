'use strict';
const EMPTY = new Set();
// engine2/sim — a four-player table. Each seat is a full Game of its own deck with its own
// pilot (the same kernel and pilot the goldfish uses); the Table runs turn order and carries
// what crosses between seats:
//
//   • what a player does is seen by the others' cards (their spells, draws, creatures entering);
//   • life, poison, hand and library of an opponent are the real ones of that seat;
//   • attackers are declared at a player, that player declares blockers, and combat is fought;
//   • removal, sweepers, edicts, discard and mill hit real permanents and cards;
//   • taxes ("unless that player pays {1}") are paid from that player's real mana.
//
//   • one stack for the whole table: spells, activated and triggered abilities wait on it with
//     their targets chosen, every player gets priority in turn order, and the top resolves only
//     when all of them pass;
//   • rules one player's permanents set for the others (attack taxes, "can't cast spells during
//     my turn", "all creatures get…") apply to them.
//
// Not carried across seats (logged honestly in docs/27-goldfish-sim.md): theft and politics.

const { Game } = require('./game');
const F = require('./filter');
const ORGG_DIV = /\byou may assign this creature's combat damage divided as you choose among defending player and\/or any number of creatures they control\b/i;   // c5c34c (Butcher Orgg)
const PV = require('./prevent');
const { makeOpponent } = require('./opponent');
const { planPayment, parseCost } = require('./mana');
const effects = require('./effects');

const MAX_TRIGGERS = 20000;

const FORWARDED = new Set(['play_from_exile' /* online b8 (Rocco, Street Chef: "a player plays a land from exile or casts a spell from exile") */, 'targets_chosen' /* c5c34c (Psychic Battle) */, 'donated' /* tw (Elusen, the Giving) */, 'to_library' /* T326 (Wan Shi Tong) */, 'creature_card_gy', 'player_attacks', 'player_attacked', 'cast_spell', 'etb', 'draw', 'landfall', 'dies', 'attack', 'discard', 'sacrifice',
  'upkeep', 'end_step', 'turn_begins', 'draw_step', 'begin_combat', 'lifegain', 'lifeloss', 'mill', 'becomes_tapped', 'tapped_for_mana', 'becomes_untapped', 'ltb', 'searches_library', 'scry_or_surveil', 'becomes_target', 'to_graveyard', 'precombat_main', 'postcombat_main',
  'turned_face_up', 'transforms', 'counter_placed', 'leaves_gy', 'commits_crime', 'token_created', 'exiled', 'phased_out', 'activates_ability', 'shuffles', 'end_combat', 'becomes_monarch', 'coin_flip', 'becomes_attached']);   // T227: becomes_attached   // P31i   // P31f   // P47: "whenever a permanent is turned face up" hears other players' (Aphetto Runecaster)   // P31e: main phases (each player's first main phase)
const UNBLOCKABLE = ['unblockable'];   // shadow, horsemanship, fear, intimidate: blockable by some creatures (canBlock)

// Rules a permanent sets for other players, read from its text once per card.
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
const COLOUR = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const COLOUR_NAME = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };
/**
 * Combat damage from `src` (controlled by sg) to the creature `victim` (controlled by vg) — or to a
 * player when victim is null — is prevented: a fog this turn (Spore Frog, Moonmist, Arachnogenesis),
 * Fog Bank's "dealt to and dealt by this creature", Dolmen Gate's "attacking creatures you control",
 * or protection from the source.
 */
function preventsCombat(T, sg, src, vg, victim) {
  // a shield that prevents all of it and is not used up (prevent.js: a fog, Fog Bank, Dolmen Gate, a creature's own turn shield)
  if (victim && victim.unprevKey != null && victim.unprevKey === T.turnId()) return false;   // T326 (Whippoorwill: effects.js restriction unprev_obj)
  if (PV.full(sg, src, victim ? { obj: victim } : { pl: vg }, true)) return true;
  if (!victim || T.unpreventable(sg, true, src)) return false;            // Questing Beast, Sunspine Lynx: can't be prevented
  return protectedFrom(vg, victim, src, { damage: true });
}
/** (kept for callers: turn shields by colour are prevent.js shields now) */
function colourShield() { return false; }
/** A source's colours now: on the battlefield its characteristics (chars), elsewhere the card's. */
function colourNow(src) {
  const h = src.home;
  if (src.zone === 'battlefield' && h && h.chars) { const c = h.chars(src); if (c && c.colors) return c.colors; }
  return src.def.colors || [];
}
/** Does `obj` (in game g) have protection from `from`? Its own text and what its Auras and Equipment grant. */
function protectedFrom(g, obj, from, opts) {
  const texts = protTexts(g, obj, opts);
  if (!texts.length || !from || !from.def) return false;
  const fc = opts && opts.damage ? PV.dmgColoursOf(from) : colourNow(from);   // e3 (Ghostly Flame): a damage source's colours
  for (const t of texts) {
    const re = /protection from ([^.\n]+)/ig; let m;
    while ((m = re.exec(t))) if (m[1].toLowerCase().split(/,?\s*(?:and\s+)?from\s+/).some(q => q && protHits(g, q.trim(), from, fc, obj))) return true;
  }
  return false;
}
// a creature type in a protection line, plural ("from Wizards", "from Elves", "from Dwarves")
const singular = w => (/ves$/.test(w) ? w.replace(/ves$/, w === 'elves' ? 'f' : 'f') : w.replace(/s$/, ''));
/** Does the quality `w` ("black and from green", "mana value 3 or less", "planeswalkers and from wizards") cover `from`? */
function protHits(g, w, from, fc, obj) {
  // qualities judged against the protected permanent `obj` and who controls what (read/grant_keyword.js protQuality)
  const ctl = o => (o && (o.home || o.g)) || g;
  // "from the chosen player" (True-Name Nemesis; Game#chars writes 'seat:<name>'): anything that player controls (702.16j)
  { const m = /^seat:(.+)$/i.exec(w); if (m) { const c = ctl(from); return !!c && String(c.name).toLowerCase() === m[1].toLowerCase(); } }
  // "from noncreature permanents" (Wild Ogre Bupkis), "from creatures with two or more creature types" (Notorious Sliver War)
  // T190 (Emrakul, the World Anew): "from spells" — a spell on the stack (its damage, its targets; an ability is not a spell);
  // "from permanents that were cast this turn" — a permanent that entered from the stack this turn (its wasCast, enteredTid)
  if (w === 'spells') return from.zone === 'stack';
  // a669 (Emrakul, the Aeons Torn: "protection from spells that are one or more colors"): a coloured spell on the stack
  if (/^spells that are one or more colou?rs$/.test(w)) return from.zone === 'stack' && (fc || []).length > 0;
  // T326 day B (Geyadrone Dihada): "from permanents with corruption counters on them": a permanent source with that counter now
  { const pc = /^permanents with ([a-z+\/0-9-]+) counters on them$/.exec(w); if (pc) return from.zone === 'battlefield' && ((from.counters || {})[pc[1]] || 0) > 0; }
  if (/^permanents that were cast this turn$/.test(w)) { const fh = (from.home || g); return from.zone === 'battlefield' && !!from.wasCast && from.enteredTid === (fh.table ? fh.table.turnId() : fh.turnKey); }
  if (/^noncreature permanents$/.test(w)) return !from.def.isCreature && !!from.def.isPermanent && from.zone === 'battlefield';
  if (/^creatures with two or more creature types$/.test(w)) return !!from.def.isCreature && (from.def.subLc || []).length >= 2;
  { const m = /^non-([a-z]+) creatures$/.exec(w); if (m) return !!from.def.isCreature && !(from.def.subLc || []).includes(m[1]); }
  if (/^creatures your opponents control$/.test(w)) return !!from.def.isCreature && !!obj && ctl(from) !== ctl(obj);
  if (/^each of your opponents$/.test(w)) return !!obj && ctl(from) !== ctl(obj);
  if (/^its colou?rs$/.test(w)) return !!obj && colourNow(obj).some(c => fc.includes(c));
  if (/^the colou?rs of permanents you control$/.test(w)) return !!obj && ctl(obj).bf.some(o => colourNow(o).some(c => fc.includes(c)));
  { const m = /^(odd|even) mana values$/.exec(w); if (m) return ((from.def.mv || 0) % 2 === 1) === (m[1] === 'odd'); }
  if (/^each mana value other than the chosen number$/.test(w)) return !!obj && obj.chosenNumber != null && (from.def.mv || 0) !== obj.chosenNumber;   // T326 (Haktos the Unscarred)
  if (/^each mana value of the chosen quality$/.test(w)) return !!obj && !!obj.chosenParity && ((from.def.mv || 0) % 2 === 1) === (obj.chosenParity === 'odd');   // c5c34c (Lavabrink Venturer: zero is even)
  if (/^each mana value among artifacts you control$/.test(w)) return !!obj && ctl(obj).bf.some(o => o.def.types.has('artifact') && (o.def.mv || 0) === (from.def.mv || 0));
  // P52: "from legendary creatures" (Tsabo Tavoc), "from God creatures" (Sigrid): a creature with that supertype / subtype
  if (/^legendary creatures$/.test(w)) return !!from.def.isCreature && !!(from.def.supertypes && from.def.supertypes.has('legendary'));
  { const m = /^([a-z]+) creatures$/.exec(w); if (m && m[1] !== 'all') return !!from.def.isCreature && (COLOUR[m[1]] ? fc.includes(COLOUR[m[1]]) : (from.def.subLc || []).includes(m[1])); }
  if (w === 'snow') return !!(from.def.supertypes && from.def.supertypes.has('snow'));
  if (w === 'arcane') return (from.def.subLc || []).includes('arcane');
  if (/everything/.test(w) || (/\bcreatures\b/.test(w) && from.def.isCreature)) return true;
  if (/^colorless\b/.test(w) && !fc.length) return true;
  { const mv = /\bmana value (\d+) or (less|greater)\b/.exec(w); if (mv) { const v = from.def.mv || 0; if (mv[2] === 'less' ? v <= +mv[1] : v >= +mv[1]) return true; } }
  { const ty = /\b(artifacts|enchantments|instants|sorceries|planeswalkers|lands|battles)\b/g; let x;
    while ((x = ty.exec(w))) if (from.def.types && from.def.types.has(({ artifacts: 'artifact', enchantments: 'enchantment', instants: 'instant', sorceries: 'sorcery', planeswalkers: 'planeswalker', lands: 'land', battles: 'battle' })[x[1]])) return true; }
  if (/each color that'?s not in your commander'?s color identity/.test(w)) return fc.some(c => !(g.identity || []).includes(c));
  if (/all colors|each color/.test(w)) return fc.length > 0;
  if (/multicolored/.test(w) && fc.length > 1) return true;
  if (/monocolored/.test(w) && fc.length === 1) return true;
  for (const k in COLOUR) if (new RegExp('\\b' + k + '\\b').test(w) && fc.includes(COLOUR[k])) return true;
  // a creature type ("from Wizards"): the source's subtypes
  const subs = (from.def.subLc || []);
  if (subs.length) for (const word of w.split(/[^a-z-]+/)) if ((/s$/.test(word) && subs.includes(singular(word))) || (word === w && subs.includes(word))) return true;   // (kavu: the plural is the word)
  return false;
}
/**
 * The protection lines `obj` has: its own keyword lines, what its Auras and Equipment say, and every granted quality
 * (Game#chars ch.prot: static grants and grants until end of turn, read by engine2/sim/read/grant_keyword.js).
 */
function protTexts(g, obj, opts) {
  const texts = [], keepersOut = !!(opts && opts.keepersOut);
  { const h0 = obj.home || g; if (obj.zone === 'battlefield' && h0.chars && h0.chars(obj).noProt) return texts; }   // T18: "loses protection" (Shay Cormac): every protection it has
  // Its own protection is a keyword line ("Flying, protection from red"), not an ability that merely says the words (Hell-Bent Raider's "gains protection from white").
  // P52: read once by read/keyword.js (protFrom); a card with no keyword data keeps the plain line
  { const pf = RKW.protFrom(obj.def);
    if (pf) for (const q of pf) texts.push('protection from ' + q);
    else for (const line of String(obj.def.text || '').split('\n')) if (/^(?:[a-z' -]+,\s*)*protection from /i.test(line) && !/:/.test(line.split(/protection from/i)[0])) texts.push(line); }
  // (keepersOut: an attachment whose protection "doesn't remove" Auras/Equipment is left out of the 704.5m/n check)
  const keeps = a => RS.rdr(a.def).keepsAura;
  for (const a of g.bf) if (a.attachedTo === obj && !(keepersOut && keeps(a))) for (const line of String(a.def.text || '').split('\n')) if (/^(equipped|enchanted) creature/i.test(line)) texts.push(a.chosenColor ? line.replace(/the chosen colou?r/i, COLOUR_NAME[a.chosenColor]) : line);
  const h = obj.home || g;
  if (obj.zone === 'battlefield' && h.chars) { const ch = h.chars(obj); for (let i = 0; i < (ch.prot || []).length; i++) if (!(keepersOut && ch.protSrc && ch.protSrc[i] && keeps(ch.protSrc[i]))) texts.push('protection ' + ch.prot[i]); }   // granted (static or until end of turn)
  if (obj.zone === 'battlefield' && h.chars) { const nf = h.chars(obj).noProtFrom; if (nf && nf.length) return texts.filter(t => !nf.some(c => new RegExp('\\bprotection from ' + c + '\\s*\\.?$', 'i').test(String(t).trim()))); }   // c5 (Cephalid Snitch): loses protection from one colour (Game#chars noProtFrom)
  return texts;
}
// The table-wide rules a permanent's printed words set are read once by engine2/sim/read/restriction.js (def.rdr.locks).
const RS = require('./read/restriction');
const RKW = require('./read/keyword');   // P52: landwalks, protection (walkBlocked, protFrom)
const lockKinds = RS.lockKinds;
/** Does a card (def) fit lock words ['noncreature'], ['nonartifact'], ['nonphyrexian'], ['creature'] ([] = every spell)? */
function typesOk(d, types) { return !types || !types.length || types.every(t => { const neg = t.startsWith('non'), w = neg ? t.slice(3) : t; const has = w === 'permanent' ? !!d.isPermanent : (d.types && d.types.has(w)) || (d.subLc || []).includes(w);  /* c5c34c (Codie: permanent spells) */ return neg ? !has : has; }); }
const WCAP = new WeakMap();
function walkerCapOf(def) {   // b13 (Tomik): the cap a static grant_ability gives its controller's planeswalkers, or 0
  if (!def || !def.statics || !def.statics.length) return 0; if (WCAP.has(def)) return WCAP.get(def);
  let n = 0; const GA = require('./read/grant_ability'); for (const rec of def.statics) for (const e of (rec.a && rec.a.effects) || []) if (e.op === 'grant_ability') { const r = GA.of(e, rec.a, def); if (r && r.by === 'walker_cap') n = r.n; }
  WCAP.set(def, n); return n;
}
function locksOf(def) { return def.isPermanent && !def.isToken ? RS.rdr(def).locks : []; }

// What a reviewer needs to judge a turn (trace only): what the player still held and could pay for,
// and every board as the turn ended.
function turnDetail(table, g) {
  const group = names => { const m = new Map(); for (const n of names) m.set(n, (m.get(n) || 0) + 1); return [...m].map(([n, c]) => (c > 1 ? c + '× ' + n : n)); };
  const board = x => group(x.bf.filter(o => !o.def.isLand).map(o => {
    const c = x.isCreature(o) ? x.chars(o) : null;
    return o.def.name + (o.isToken ? ' token' : '') + (c ? ' ' + c.power + '/' + c.toughness : '') + (o.tapped ? ' (tapped)' : '');
  }));
  let mana = 0, saved = 0;
  const colours = new Set();
  try {
    mana = g.eliminated ? 0 : g.available();
    if (!g.eliminated) for (const s of g.sources()) { if (s.oneShot) saved += s.units.length; for (const u of s.units || []) for (const c of String(u)) if ('WUBRGC'.includes(c)) colours.add(c); }
  } catch (_) { mana = 0; }
  // Instants and flash cards are marked: mana kept up for them on the other players' turns is a choice, not waste.
  const fast = o => o.def.types.has('instant') || require('./read/keyword').hasFlash(o.def);
  return {
    mana, saved, colours: 'WUBRGC'.split('').filter(c => colours.has(c)).join(''), lands: g.bf.filter(o => o.def.isLand).length,
    hand: g.eliminated ? [] : g.you.hand.map(o => o.def.name + (o.def.isLand ? ' (land)' : ' (' + (fast(o) ? 'instant, ' : '') + o.def.mv + ')')),
    command: g.eliminated ? [] : g.you.command.map(o => o.def.name),
    boards: table.games.map(x => (x.eliminated ? null : { lands: x.bf.filter(o => o.def.isLand).length, permanents: board(x), graveyard: x.you.graveyard.length })),
  };
}

// T57 (read/restriction.js TAX_GROUPS): a spell tax's colour / type groups (any one group: any of its colours and any of its
// types) and its "with mana value N or greater"
function taxFits(l, obj) {
  const d = obj.def;
  if (l.mvMin != null && (d.mv || 0) < l.mvMin) return false;
  if (!l.groups) return true;
  const cs = d.colors || [];
  return l.groups.some(gr => (!gr.colors.length || gr.colors.some(c => cs.includes(c))) && (!gr.types.length || gr.types.some(t => (t.startsWith('non') ? !d.types.has(t.slice(3)) : d.types.has(t)))));
}
// c5c34c ("bands with other creatures named Wolves of the Hunt", 702.22c): these creatures all bear the name one of them bands with
// (the keyword 'bands with other named:<name>', cards.js token def)
function bandNamed(ks) { for (const k of ks || []) if (String(k).startsWith('bands with other named:')) return String(k).slice(23); return null; }
function namedBand(h, xs) { return xs.length > 1 && xs.some(a => { const n = bandNamed(h.chars(a).keywords); return !!n && xs.every(b => String(b.def.name).toLowerCase() === n); }); }

class Table {
  /** seats: [{ deck, pilot, name }] in turn order. opts: { rng, maxTurns, trace }. */
  constructor(seats, opts) {
    this.opts = Object.assign({ maxTurns: 25, trace: false }, opts);
    this.rng = this.opts.rng;
    this.log = [];
    this.policy = makeOpponent();
    this.nextUpkeep = [];                                    // "at the beginning of the next upkeep", whoever's it is
    this.stack = []; this.running = false; this.holder = null; this.step = null; this.fights = null; this.triggers = 0;
    this.epoch = 0;                                          // bumped whenever any seat's board changes
    this.round = 0; this.active = null; this.winner = null; this.over = false; this.reason = null;
    this.order = [];                                         // seats in the order they were eliminated
    this.games = seats.map((s, i) => {
      const g = new Game(s.deck, { rng: this.rng, pilot: s.pilot, maxTurns: this.opts.maxTurns, interaction: 'fire', trace: this.opts.trace });
      g.table = this; g.seat = i; g.name = s.name || s.deck.name || ('seat ' + (i + 1));
      g.tag = `[${i + 1}] `; g.log = this.log; g.eliminated = false; g.you.poison = 0;
      return g;
    });
    for (const g of this.games) {
      g.opps = [];
      for (let k = 1; k < this.games.length; k++) g.opps.push(this.proxy(g, this.games[(g.seat + k) % this.games.length]));
    }
  }
  /** This turn, for "this turn" table-wide effects (fogs). */
  /** Can't damage from seat sg's sources be prevented? Sunspine Lynx (any damage, anyone's), Questing Beast (combat, its controller's). */
  unpreventable(sg, combat, src) { return PV.unprev(this, sg, combat, src); }   // read/prevent_damage.js readUnprev (P22b)
  prevents(sg, src, vg, victim) { return preventsCombat(this, sg, src, vg, victim); }
  /** A fog this turn ({ key, except } | null), from the turn shields (prevent.js); setting it to null ends them. */
  get fog() { return PV.fogOf(this); }
  set fog(v) { if (!v && this.games && this.games[0]) PV.clear(this.games[0]); }
  // T123: an extra turn is a turn of its own (500.7): turnX numbers the extra turns taken after a round's seat turn (0: the turn itself)
  turnId() { return this.round + ':' + (this.active ? this.active.seat : -1) + (this.turnX ? 'x' + this.turnX : ''); }
  note(text) { if (this.opts.trace) this.log.push({ turn: this.round, phase: 'table', text }); }

  // An opponent as one seat sees another: the real numbers, read and written through.
  proxy(viewer, other) {
    const table = this;
    return {
      i: other.seat, game: other, cmdDmg: 0, lostTurn: 0, lostKey: null, drawnTurn: 0, spellsTurn: 0,
      get life() { return other.you.life; }, set life(v) { if (!other.lifeFrozen()) { if (v < other.you.life) other.markLoss(other.you.life - v); other.you.life = v; if (v <= 0) other.lifeZero(); } },   // (T326 Enduring Angel: Game#lifeZero)
      get poison() { return other.you.poison || 0; }, set poison(v) { other.you.poison = v; },
      get library() { return other.you.library.length; },
      set library(v) { for (let k = other.you.library.length - v; k > 0 && other.you.library.length; k--) other.move(other.you.library[0], 'graveyard'); },
      get hand() { return other.you.hand.length; },
      set hand(v) { const k = other.you.hand.length - Math.max(0, v); if (k > 0) for (const o of other.pilot.chooseDiscard(other, k)) other.discard(o); },
      get dead() { return other.eliminated; }, set dead(v) { if (v) table.eliminate(other, 'by ' + viewer.name); },
      get creatures() { return other.bf.filter(o => other.isCreature(o)).length; },
      get lands() { return other.bf.filter(o => o.def.isLand).length; },
      get mana() { return other.available(); }, set mana(v) { /* paid through payTax */ },
    };
  }
  living() { return this.games.filter(g => !g.eliminated); }

  eliminate(g, reason) {
    if (g.eliminated || this.over) return;
    // "You can't lose the game and your opponents can't win the game" (Herald of Eternal Dawn, Platinum Angel): while it
    // stays, a lethal life total, poison, commander damage or an empty library does not put them out (a concession does).
    if (!/conced/i.test(String(reason || '')) && this.cantLose(g, reason)) {
      if (g.cantLoseNoted !== this.turnId()) { g.cantLoseNoted = this.turnId(); this.note(`  ${g.name} can't lose the game (${this.cantLose(g, reason).def.name})`); }
      return;
    }
    // T215: "If you would lose the game, instead exile The Golden Throne and your life total becomes 1" (read/replacement.js
    // loseInstead): a permanent its controller controls; a concession is not replaced (104.3a)
    // e2 (Stunning Reversal, Game#cast loseNext): this turn's one-shot "the next time you would lose the game this turn, instead draw
    // seven cards and your life total becomes 1", used up as it applies
    if (!/conced/i.test(String(reason || '')) && g.loseNext && g.loseNext.key === this.turnId()) {
      const ln = g.loseNext; g.loseNext = null; this.note(`  ${g.name} would lose the game (${reason}): ${ln.by ? ln.by.def.name : 'a replacement'} instead`);
      g.draw(ln.draw); const dl = ln.life - g.you.life; if (dl > 0) g.gainLife(dl); else if (dl < 0) g.loseLife(-dl); g.dirty(); return;
    }
    if (!/conced/i.test(String(reason || ''))) { const th = g.bf.find(o => o.def.rdReps && o.def.rdReps.loseInstead && !o.neutered && !o.phasedOut);
      // T326 (Lich's Mirror): its owner's hand, graveyard and every permanent they own (wherever controlled) into their library, shuffled,
      // then seven cards drawn and the life total 20 (119.5)
      if (th && th.def.rdReps.loseInstead.mirror) {
        const li = th.def.rdReps.loseInstead; this.note(`  ${g.name} would lose the game (${reason}): ${th.def.name} instead`);
        const owned = [].concat(...this.games.map(h => h.bf.filter(o => (h === g && !(o.stolen && o.stolen.from && o.stolen.from !== g)) || (h !== g && o.stolen && o.stolen.from === g))));
        for (const o of owned) (o.home || g).move(o, 'library');
        for (const o of g.you.hand.slice().concat(g.you.graveyard.slice())) g.move(o, 'library');
        g.shuffle(g.you.library); g.flush && g.flush();
        g.draw(li.draw); const dl = li.life - g.you.life; if (dl > 0) g.gainLife(dl); else if (dl < 0) g.loseLife(-dl);
        g.dirty(); return;
      }
      if (th) { this.note(`  ${g.name} would lose the game (${reason}): ${th.def.name} is exiled instead and their life total becomes ${th.def.rdReps.loseInstead.life}`); g.move(th, 'exile'); const dl = th.def.rdReps.loseInstead.life - g.you.life; if (dl > 0) g.gainLife(dl); else if (dl < 0) g.loseLife(-dl); g.dirty(); return; } }   // (119.5: the difference is gained or lost)
    // a306 g36 (Miss Highwater, effects.js contract_wheel): "For as long as they have a contract counter, when they lose the game, for each
    // artifact and creature they controlled, create a token that's a copy of it": what they control now, copied for each contract's holder
    const contracts = (g.contracts || []).filter(c => c && c.by && c.by !== g && !c.by.eliminated);
    const cDefs = contracts.length ? effects.contractDefs(g) : [];
    g.eliminated = true; g.over = true; g.won = false; g.winReason = reason; g.outTurn = this.round;
    this.stack = this.stack.filter(x => x.g !== g); g.queue.length = 0;       // their spells and abilities leave with them
    this.order.push(g.seat);
    // 800.4a: control-changing effects that gave this player control end (what they took goes back), and what this player
    // owns leaves the game with them, wherever another player controls it
    for (const n of g.bf.slice()) if (n.stolen && n.stolen.back && !n.stolen.held) n.stolen.back();
    for (const h of this.games) if (h !== g) for (const n of h.bf.slice()) if (n.stolen && n.stolen.from === g && !n.stolen.held) { h._remove(n); n.zone = 'gone'; n.stolen = null; if (n.exileUntil) h.exileUntilBack(n); h.dirty(); for (const hh of this.games) for (const x of hh.bf) if (x.attachedTo === n) { x.attachedTo = null; x.lastHost = n; x.lastHostKey = null; hh.dirty(); } }
    // what they still control that another player owns (no control effect to end: Hostage Taker's creature they cast) is exiled, into
    // its owner's exile (800.4a)
    for (const n of g.bf.slice()) if (n.stolen && n.stolen.from && n.stolen.from !== g && !n.stolen.from.eliminated && g.bf.includes(n)) g.move(n, 'exile');
    // tw r3 game 108 (Stasis of a player who left kept every other player's untap step skipped): what they control and own leaves too
    for (const n of g.bf.slice()) { if (n.stolen) continue; g._remove(n); n.zone = 'gone'; if (n.exileUntil) g.exileUntilBack(n); for (const hh of this.games) for (const x of hh.bf) if (x.attachedTo === n) { x.attachedTo = null; x.lastHost = n; x.lastHostKey = null; hh.dirty(); } }
    // a card of theirs that another player may play from exile (Hostage Taker, Gonti, Praetor's Grasp: Game#borrow's stand-in in that
    // player's exile) leaves too, and a spell of theirs that another player cast is no longer on the stack
    for (const h of this.games) if (h !== g) for (const n of h.you.exile.slice()) if (n.stolen && n.stolen.from === g) { h._remove(n); n.zone = 'gone'; n.stolen = null; h.dirty(); }
    this.stack = this.stack.filter(x => !(x.obj && x.obj.stolen && x.obj.stolen.from === g));
    // (u mix200 g28: The Darkness Crystal's "Put target creature card exiled with it onto the battlefield" picked Angel of Vitality from
    // the exile of a player who had left, and put nothing): a card they own in exile has left the game, so it is no longer "exiled with"
    // anything (the zone list stays for the log and for what reads it after)
    for (const n of g.you.exile || []) if (n.exiledWith && !(n.stolen && n.stolen.from && n.stolen.from !== g)) n.exiledWith = null;
    // (what one of them exiled "until it leaves the battlefield" comes back at once, 610.3c: Game#exileUntilBack)
    // (an Aura of another player's on what left with them is attached to nothing: lastHost, into its owner's graveyard at the next
    // state-based check, 704.5m; an Equipment just becomes unattached, 704.5n)
    g.dirty();
    this.note(`✗ ${g.name} is out (${reason})`);
    for (const c of contracts) { const h = c.by; if (h.eliminated || h.over || !cDefs.length) continue;
      let k = 0; for (const d of cDefs) if (h.createToken(d, {})) k++;
      h.note(`    ${h.name}'s contract with ${g.name} (${c.src}): ${k} token cop${k === 1 ? 'y' : 'ies'} of their artifacts and creatures`); h.dirty(); }
    // 724.4 / 725.4: the monarch, or the player with the initiative, leaving the game: the active player becomes the monarch / takes the
    // initiative (and ventures into Undercity, 725.2); the next player in turn order when the one leaving is the active player
    if ((g.you.monarch || this.initiative === g) && this.living().length > 1) {
      const heir = this.active && this.active !== g && !this.active.eliminated ? this.active : this.nextLiving(g);
      if (g.you.monarch) { g.you.monarch = false; if (heir) heir.becomeMonarch(); }
      if (this.initiative === g) { this.initiative = null; if (heir) effects.takeInitiative(heir, { src: null }); }
    }
    // T326 (Blood Tyrant, cards.js player_lost): "Whenever a player / an opponent loses the game": each seat still in the game hears it
    for (const h of this.games) if (h !== g && !h.eliminated && !h.over) h.emit('player_lost', { controller: 'opp', player: g });
    const left = this.living();
    if (left.length === 1 && !this.lossBatch) this.declare(left[0], 'last player standing');
  }
  /** The state-based losses of one check (704.5a, 704.5c, 704.5u: 21 combat damage from one commander, Game#damageOpp) happen at once: the last of them to be put out does not win (r: Earthquake X=3
   *  with every player at 3 named the last seat looked at the winner); every player still in the game losing is a draw (104.4a). */
  stateLosses() {
    this.lossesOnce(() => { for (const g of this.living()) { if (g.you.life <= 0) this.eliminate(g, 'life total reached 0'); if (!g.eliminated && (g.you.poison || 0) >= 10) this.eliminate(g, 'ten poison counters'); if (!g.eliminated && g.cmdTaken && [...g.cmdTaken.values()].some(v => v >= 21)) this.eliminate(g, 'by ' + (g.cmdLethalBy ? g.cmdLethalBy.name : 'commander damage')); } });
  }
  /** Runs `fn` (one state-based check: an empty library's draw, 704.5b, is put out in a seat's own pass) with the players it puts out
   *  leaving together: then one player left wins, none left is a draw (104.4a). */
  lossesOnce(fn) {
    if (this.lossBatch || this.over) return fn();
    const live = this.living(); this.lossBatch = true;
    try { fn(); } finally { this.lossBatch = false; }
    if (this.over || !live.length) return;
    const left = this.living();
    if (left.length === 1 && left.length < live.length) this.declare(left[0], 'last player standing');
    else if (!left.length) this.drawGame('every player still in the game lost at once');
  }
  /** The cleanup step: damage and "until end of turn" effects wear off everywhere (a copy until end of turn: Cursed Mirror). */
  cleanup() {
    for (const v of this.games) if (v.sacLateFlash) v.sacLateFlash();      // Necromancy cast at instant speed (Game#noteFlashCast)
    for (const v of this.games) if (v.atCleanup && v.atCleanup.length) { v.runAt(v.atCleanup); v.flush(); }   // T326: "at the beginning of the next cleanup step" (Thawing Glaciers; 514.3a)
    for (const v of this.games) { for (const o of v.bf) { if (!(!o.neutered && !o.faceDown && RS.rdr(o.def).keepsDamage)) o.damage = 0; v.expireMods(o, m => m.until === 'eot'); if (o.shapeCrew) { o.shapeCrew = undefined; o.crewedKey = null; } } v.dirty(); }   // (T326 batch 12: a Vehicle made a creature until end of turn, effects.js shapeCrew)
    if (this.games[0]) require('./copy-fx').endTurn(this.games[0]);        // T234: copies until end of turn (707.2 with a duration)
    if (this.games[0]) require('./text-fx').endTurn(this.games[0]);        // trip3: text changes until end of turn (612)
    if (this.games[0]) require('./layers').endTurn(this.games[0]);        // "until end of turn" changes of type, colour and base size (514.2)
    this.settle();
  }
  /**
   * What stops `g` losing the game (104.3a-b), if anything: a permanent's static, read by read/cant_lose.js ("you can't lose
   * the game", "your opponents can't lose the game", "you don't lose the game for having 0 or less life": only a loss for
   * 0 or less life, 704.5a) or a spell's ban for this turn (OPS.cant_lose). Returns that permanent (or { def: { name } }).
   */
  cantLose(g, reason) {
    const life = /^life total\b/.test(String(reason || ''));
    for (const b of this.loseBans || []) if (b.turn === this.turnId() && b.lose.has(g.seat)) return { def: { name: b.name } };
    return this._cantStatic(g, x => x.who, x => !x.life0 || life);
  }
  /** Something says `g` can't win the game: an opponent's "your opponents can't win", its own "you can't win", or a ban. */
  cantWin(g) {
    for (const b of this.loseBans || []) if (b.turn === this.turnId() && b.win.has(g.seat)) return true;
    return !!this._cantStatic(g, x => x.noWin, () => true);
  }
  _cantStatic(g, whoOf, ok) {
    const RCL = require('./read/cant_lose'), F = require('./filter');
    for (const h of this.games) {
      if (h.eliminated) continue;
      // e2 (Gideon of the Trials' emblem): "As long as you control a <subtype> planeswalker, you can't lose the game and your
      // opponents can't win the game": its holder is "you"
      for (const em of h.emblems || []) {
        if (!em.cantLose || !em.obj || !h.bf.some(o => !o.phasedOut && o.def.types.has('planeswalker') && (o.def.subLc || []).includes(em.cantLose.pwSub))) continue;
        const cl = { who: 'you', noWin: 'opps', life0: false };
        const w = whoOf(cl);
        if ((w === 'all' || (w === 'you' && h === g) || (w === 'opps' && h !== g)) && ok(cl)) return em.obj;
      }
      for (const o of h.bf) {
        if (o.neutered || o.phasedOut || o.faceDown) continue;
        for (const { rd, e } of RCL.statics(o.def)) {
          const w = whoOf(rd);
          if (!(w === 'all' || (w === 'you' && h === g) || (w === 'opps' && h !== g)) || !ok(rd)) continue;
          if (rd.cond && F.condition(h, rd.condOwn || e.condition, { src: o, obj: o }) !== true) continue;
          return o;
        }
        // T186: a granted "you can't lose the game and your opponents can't win the game" (read/grant_ability.js form 'cantlose'),
        // held by this permanent since it last entered the battlefield; its controller is "you"
        // T213: an Aura or Equipment of any player attached to this permanent that grants it that static (read/grant_ability.js
        // staticOf 'grant_cantlose'); "you" is this permanent's controller
        for (const x of this.games) for (const k of x.grants('grantCantLose')) {
          if (k.src.attachedTo !== o || k.src.neutered || !x.bf.includes(k.src)) continue;
          const w = whoOf(k.cl);
          if ((w === 'all' || (w === 'you' && h === g) || (w === 'opps' && h !== g)) && ok(k.cl)) return o;
        }
        for (const r of o.gainedCantLose || []) {
          if (r.entry !== (o.bfEntries || 0)) continue;
          const w = whoOf(r.rd);
          if ((w === 'all' || (w === 'you' && h === g) || (w === 'opps' && h !== g)) && ok(r.rd)) return o;
        }
      }
    }
    return null;
  }
  /** The game is a draw (104.4a): nobody wins. */
  drawGame(reason) {
    if (this.over) return;
    this.over = true; this.winner = null; this.reason = 'draw: ' + reason;
    for (const x of this.games) { x.over = true; x.won = false; }
    this.note(`= the game is a draw (${reason})`);
  }
  declare(g, reason) {
    if (this.over) return;
    if (reason !== 'last player standing' && this.cantWin(g)) { g.note(`  ${g.name} can't win the game (an opponent's permanent says so)`); return; }
    this.over = true; this.winner = g; this.reason = reason;
    for (const x of this.games) { x.over = true; x.won = x === g; if (x === g) { x.winTurn = this.round; x.winReason = reason; } }
    this.note(`★ ${g.name} wins on turn ${this.round} (${reason})`);
  }

  /** One seat's event, shown to the others as an opponent's. */
  /** A creature was exiled from `game`'s side this turn ("the number of creatures exiled under your opponents' control this turn"). */
  noteExiled(game) {
    const key = this.turnId();
    if (this.exKey !== key) { this.exKey = key; this.exMap = new Map(); }
    this.exMap.set(game, (this.exMap.get(game) || 0) + 1);
  }
  exiledFromOthers(game) {
    if (this.exKey !== this.turnId() || !this.exMap) return 0;
    let n = 0; for (const [h, k] of this.exMap) if (h !== game) n += k;
    return n;
  }
  forward(from, name, evt) {
    if (this.over || !FORWARDED.has(name)) return;
    for (const v of this.games) {
      if (v === from || v.eliminated) continue;
      const opp = v.opps.find(p => p.game === from);
      v.emit(name, Object.assign({}, evt, { controller: 'opp', opp, victim: evt.opp && evt.opp.game ? evt.opp.game : evt.victim, fwd: true, index: name === 'cast_spell' ? from.you.spellsThisTurn : evt.index }));
    }
  }
  /** After something crossed seats: everyone checks state-based actions and resolves what triggered. */
  settle() {
    if (this.dmgOpen) { this.sbaWanted = true; return; }     // Game#dmgBatch: after the damage's triggers
    if (this.resolveOpen) { this.sbaWanted = true; return; } // 704.3: a spell or ability is resolving; checked as it finishes (run)
    if (this.settling) return;
    this.settleSeq = (this.settleSeq || 0) + 1;              // permanents that enter between two of these entered together (Game#move: entryBatch)
    this.settling = true; this.crossDirty = false;
    try { this._settle(); } finally { this.settling = false; }
  }
  /** Each seat's own state-based check, one after another, as one check (704.3): lethal damage at every seat is looked at once,
   *  before the first seat's deaths (A52, Game#markLethal: an Ascendant Evincar dying does not save the creature it shrank). */
  sbaAll(dirty) { this.lossesOnce(() => this._sbaAll(dirty)); }
  _sbaAll(dirty) {
    const g0 = this.games.find(g => !g.eliminated); if (g0) g0.markLethal(true);
    const was = this.lethalMarked, lb = this.lookBack, tok = this.sbaTok; this.lethalMarked = true;
    // the first pass at every seat is one batch (603.10a, lookBack): what dies anywhere in it dies at the same time ("whenever one or more
    // creatures die" once: r, Wildfire killing creatures at two seats put two rev counters on Chainsaw); each seat's later passes follow
    try {
      if (!lb) { this.lookBack = []; this.sbaTok = {}; try { for (const h of this.games) if (!h.eliminated) { if (dirty) h.dirty(); h.sbaPass(); } } finally { this.lookBack = null; this.sbaTok = tok; } }
      for (const h of this.games) if (!h.eliminated) { if (dirty) h.dirty(); h.sba(); }
    } finally { this.lethalMarked = was; this.clearZeroMarks(); }
  }
  clearZeroMarks() { for (const h of this.games) for (const x of h.bf) if (x.zeroMark) x.zeroMark = false; }
  _settle() { this.lossesOnce(() => this._settle1()); }
  _settle1() {
    // Each check of the state-based actions is one event for every player (704.3): what dies in it dies at the same time.
    for (let guard = 0; guard < 50; guard++) {
      let any = false;
      this.lookBack = [];
      { const g0 = this.games.find(g => !g.eliminated); if (g0) g0.markLethal(true); }   // A52: every seat's lethal damage and 0 toughness, looked at once
      try { for (const g of this.games) { if (g.eliminated) continue; g.dirty(); if (g.sbaPass()) any = true; } } finally { this.lookBack = null; this.clearZeroMarks(); }
      if (!any) break;
    }
    this.stateLosses();   // each its own loss (704.5a, 704.5c): "don't lose for having 0 or less life" stops only the first
    for (const g of this.living()) g.stateTriggers();                // 603.8, checked with the state-based actions
  }

  /** "Unless that player pays {n}": the player decides with, and pays from, their real mana. */
  payTax(viewer, opp, n, info) {
    const og = opp.game;
    if (og.eliminated) return false;
    const have = og.available();
    const state = { mana: have, spellsTurn: og.you.spellsThisTurn, i: og.seat };
    const fake = { actingOpp: this.active === og ? state : null, rng: this.rng };
    // An AI seat's own decision (pilot.payUnless: what it loses against the mana's best other use); else the silent policy.
    // trip3 (Thrull Wizard, read/counter_spell.js rd.unless.orPip): "{B} or {3}": the one coloured mana when it can be paid, else the generic
    const pipPlan = info && info.orPip ? planPayment({ generic: 0, pips: [info.orPip] }, og.you.pool, og.sourcesFor(null)) : null, nOwe = pipPlan ? 1 : n, says = pipPlan ? info.orPip : info && info.cost && info.says ? info.says : String(n);   // (e3e415 Heroism: info.cost, a coloured cost)
    // c5c34c (Ayesha Tanaka, read/counter_spell.js rd.unless.pip): "unless … pays {W}": that one coloured mana, or nothing paid
    if (info && info.pip) { const pp = planPayment({ generic: 0, pips: [info.pip] }, og.you.pool, og.sourcesFor(null)); if (!pp) { viewer.note(`    ${og.name} cannot pay {${info.pip}}`); return false; }
      const ok = og.pilot.payUnless ? og.pilot.payUnless(og, 1, Object.assign({ who: 'opp' }, info)) : undefined; const yes1 = ok !== undefined ? ok : this.policy.payTax(fake, state, 1, info);
      if (!yes1) { viewer.note(`    ${og.name} does not pay {${info.pip}}`); return false; }
      og.pay(pp); og.you.pool = pp.poolAfter; viewer.note(`    ${og.name} pays {${info.pip}}`); return true; }
    if (info && info.pipOnly && !pipPlan) { viewer.note(`    ${og.name} cannot pay {${info.orPip}}`); return false; }   // e3e415 (Quenchable Fire): the pip only, never generic
    const mine = og.pilot.payUnless ? og.pilot.payUnless(og, nOwe, Object.assign({ who: 'opp' }, info || {})) : undefined;
    const yes = mine !== undefined ? mine : this.policy.payTax(fake, state, nOwe, info || {});
    const life = (info && info.life) || 0;   // c5 (Mundungu: "pays {1} and 1 life"): both or neither (119.4: only with that much life)
    if (life && (og.you.life < life || (og.lifeFrozen && og.lifeFrozen()))) { viewer.note(`    ${og.name} cannot pay ${life} life`); return false; }
    if (!yes) { viewer.note(`    ${og.name} does not pay {${says}}${life ? ' and ' + life + ' life' : ''}`); return false; }
    const plan = pipPlan || planPayment(info && info.cost ? info.cost : { generic: n, pips: [] }, og.you.pool, og.sourcesFor(null));
    if (!plan) { viewer.note(`    ${og.name} cannot pay {${n}}`); return false; }
    // (a675 g8, Rhystic Study's {1} paid at 1 life off a City of Brass: dead): an AI seat does not pay a tax with mana whose sources'
    // damage (Game#planHurt) and the life it pays would take the rest of its life
    if (!og.isHuman && !(og.lifeFrozen && og.lifeFrozen())) { let hurt = 0; try { hurt = og.planHurt(plan, og.sourcesFor(null)) || 0; } catch (_) { hurt = 0; }
      if (hurt > 0 && hurt + life >= og.you.life) { viewer.note(`    ${og.name} does not pay {${says}}: the mana would cost the rest of its life`); return false; } }
    og.pay(plan); og.you.pool = plan.poolAfter;
    if (life) og.loseLife(life, { pay: true });
    viewer.note(`    ${og.name} pays {${says}}${life ? ' and ' + life + ' life' : ''}`);
    return true;
  }
  /**
   * "Any opponent may sacrifice a creature of their choice. If a player does, …" (Clackbridge Troll): does `opp` sacrifice
   * one (and which)? An AI seat gives up a creature it can spare: a token or a creature with mana value 2 or less and power
   * 1 or less, never its commander. Returns whether it did.
   */
  oppMaySacrifice(viewer, opp, what, src) {
    const og = opp.game;
    if (!og || og.eliminated) return false;
    const kind = String(what || 'creature').replace(/s$/, '');
    const cands = og.bf.filter(o => (kind === 'creature' ? og.isCreature(o) : o.def.types.has(kind) || F.hasSub(og, o, kind)) && !o.phasedOut);
    if (!cands.length) return false;
    const spare = cands.filter(o => !o.isCommander && (o.isToken || (o.def.mv <= 2 && og.chars(o).power <= 1)));
    if (!spare.length) return false;
    const pick = og.pilot.chooseSacrifice(og, spare, 1)[0];
    if (!pick) return false;
    og.sacrifice(pick); og.flush();
    viewer.note(`    ${og.name} sacrifices ${pick.def.name}${src ? ' to ' + src.def.name : ''}`);
    return true;
  }
  /**
   * "<player> loses `life` life unless they sacrifice `n` <what> of their choice" (Archfiend of Spite, Tomb Blade): one
   * becomes the other's choice. An AI seat sacrifices when the loss would put it out, or when it has `n` to spare (tokens,
   * cheap small creatures, never its commander); the person is asked (pilot.chooseMay). Returns whether it sacrificed.
   */
  sacInstead(viewer, opp, n, what, life, ctx, excl) {   // (c5 excl: "another", Unnatural Hunger: the source and its host left out)
    const og = opp.game;
    if (!og || og.eliminated || !(n > 0)) return false;
    const kind = String(what || 'permanent').replace(/^nontoken /, ''), nonTok = /^nontoken /.test(String(what || ''));   // (T326: "a nontoken creature", Bellowing Mauler)
    const fitsK = (o, k) => k === 'permanent' || (k === 'creature' ? og.isCreature(o) : o.def.types.has(k));   // (tw: 'creature|artifact|land', Sandfall Cell: any of them)
    const cands = og.bf.filter(o => !o.phasedOut && !(excl && excl.includes(o)) && !(nonTok && o.isToken) && kind.split('|').some(k => fitsK(o, k)));
    if (cands.length < n) return false;
    // (tw: a land is mana value 0 but no spare one, to keep a few life, unless there are eight or more: Sandfall Cell had every seat sacrifice one at 40 life)
    const nLands = og.bf.filter(o => o.def.types.has('land')).length;
    const spare = cands.filter(o => !o.isCommander && (o.isToken || (o.def.mv <= 2 && (!og.isCreature(o) || og.chars(o).power <= 1))) && (!o.def.types.has('land') || o.isToken || og.isCreature(o) || nLands >= 8));
    const src = ctx && ctx.src;
    const yes = og.isHuman ? (og.pilot.chooseMay ? og.pilot.chooseMay(og, { src }, `you may sacrifice ${n} ${kind.split('|').join(' or ')}${n > 1 ? 's' : ''} instead of losing ${life} life`) : false)
      : (og.you.life <= life || spare.length >= n);
    if (!yes) return false;
    const picks = og.pilot.chooseSacrifice(og, (spare.length >= n && !og.isHuman ? spare : cands), n).slice(0, n);
    if (picks.length < n) return false;
    for (const o of picks) og.sacrifice(o);
    og.flush();
    viewer.note(`    ${og.name} sacrifices ${picks.map(o => o.def.name).join(', ')} instead of losing ${life} life`);
    return true;
  }
  /**
   * T27: "… loses N life unless they sacrifice a nonland permanent of their choice or discard a card" (read/lose_life.js
   * rd.unlessEither): the player who would lose the life (og) chooses one way out it can take, or the life loss (the person
   * is asked: human.js choosePunish). True when a way out was taken.
   */
  punishInstead(viewer, og, life, p, ctx) {
    if (!og || og.eliminated || !p) return false;
    // ("another nonland permanent", Torment of Venom: other than this and than the creature it targeted)
    const src = ctx && ctx.src, kind = String((p.sac && p.sac.what) || 'permanent');
    let cands = p.sac ? og.bf.filter(o => !o.phasedOut && !(p.sac.other && (o === src || (ctx && ctx.picked && [...ctx.picked.values()].flat().includes(o)))) && (kind === 'permanent' ? true : kind === 'nonland permanent' ? !(o.def.isLand || (og.isLandObj && og.isLandObj(o))) : kind === 'creature' ? og.isCreature(o) : kind === 'creature or planeswalker' ? (og.isCreature(o) || (og.chars(o).types || o.def.types).has('planeswalker')) : o.def.types.has(kind))) : [];   // (T326 Remorseless Punishment: creature or planeswalker)
    if (p.sac && p.sac.only) cands = cands.filter(o => o === p.sac.only);   // T326: "unless that player sacrifices it" (that permanent only)
    const ways = ['life'];
    if (cands.length >= ((p.sac && p.sac.n) || 1)) ways.push('sacrifice');
    if (p.discard && og.you.hand.length >= p.discard) ways.push('discard');
    if (ways.length === 1) return false;
    // the AI: a spare permanent (a token, a cheap one), else a card when the table's policy would discard, else the life
    // unless it is lethal (then any way out)
    // (tw: a land is mana value 0 but no spare one, to keep a few life, unless there are eight or more: Sandfall Cell had every seat sacrifice one at 40 life)
    const nLands = og.bf.filter(o => o.def.types.has('land')).length;
    const spare = cands.filter(o => !o.isCommander && (o.isToken || (o.def.mv <= 2 && (!og.isCreature(o) || og.chars(o).power <= 1))) && (!o.def.types.has('land') || o.isToken || og.isCreature(o) || nLands >= 8));
    const disc = ways.includes('discard') && !!this.policy.discardInstead(null, { hand: og.you.hand.length, life: og.you.life }, p.discard, life);
    const dflt = ways.includes('sacrifice') && spare.length ? 'sacrifice' : disc ? 'discard' : og.you.life <= life ? ways[ways.length - 1] : 'life';
    const pick = og.pilot.choosePunish ? og.pilot.choosePunish(og, ways, { life, sac: p.sac && p.sac.only ? p.sac.only.def.name : kind, it: !!(p.sac && p.sac.only), dmg: !!p.dmg, other: !!(p.sac && p.sac.other), discard: p.discard, src }, dflt) : dflt;
    if (pick === 'sacrifice') {
      const n = (p.sac && p.sac.n) || 1, picks = og.pilot.chooseSacrifice(og, (spare.length >= n && !og.isHuman ? spare : cands), n).filter(o => cands.includes(o)).slice(0, n);
      if (picks.length < n) return false;
      for (const o of picks) og.sacrifice(o);
      og.flush();
      viewer.note(`    ${og.name} sacrifices ${picks.map(o => o.def.name).join(', ')} instead of ${p.dmg ? 'being dealt ' + life + ' damage' : 'losing ' + life + ' life'}`);
      return true;
    }
    if (pick === 'discard') {
      const picks = og.pilot.chooseDiscard(og, p.discard).filter(o => og.you.hand.includes(o)).slice(0, p.discard);
      if (picks.length < p.discard) return false;
      for (const o of picks) og.discard(o);
      viewer.note(`    ${og.name} discards ${picks.map(o => o.def.name).join(', ')} instead of losing ${life} life`);
      return true;
    }
    return false;
  }
  /**
   * T151: the countered spell's controller (og) may discard n cards / exile all cards from their graveyard instead (Game#oppActs).
   * The AI does it to keep its spell (pilot.chooseUnlessAct; a discard only with the cards in hand); the person is asked.
   */
  unlessAct(viewer, og, act, info) {
    if (!og || og.eliminated) return false;
    if (act.act === 'discard' && og.you.hand.length < act.n) { viewer.note(`    ${og.name} has no card to discard`); return false; }
    if (act.act === 'life' && !(og.you.life >= act.n)) { viewer.note(`    ${og.name} can't pay ${act.n} life`); return false; }   // (119.4: only with that much life)
    const yes = og.pilot.chooseUnlessAct ? og.pilot.chooseUnlessAct(og, act, info) : true;
    if (!yes) { viewer.note(`    ${og.name} does not ${act.act === 'discard' ? 'discard' : act.act === 'discard_hand' ? 'discard their hand' : act.act === 'damage' ? 'take the damage' : act.act === 'life' ? `pay ${act.n} life` : 'exile their graveyard'}`); return false; }
    if (act.act === 'life') { og.loseLife(act.n, { pay: true }); viewer.note(`    ${og.name} pays ${act.n} life instead`); og.flush && og.flush(); return true; }   // T326 (Parnesse)
    // T326 (Molten Influence): the counter's source deals that much damage to them (as the counter resolves; its controller is the viewer)
    if (act.act === 'damage') {
      const opp = viewer.opps.find(p => p.game === og);
      if (!opp) { viewer.note(`    ${og.name} keeps nothing: the damage would be the counter's own controller's`); return false; }
      viewer.damageOpp(opp, act.n, { damage: true, src: info.src || null }); viewer.note(`    ${og.name} takes ${act.n} damage instead`); og.flush && og.flush(); return true;
    }
    if (act.act === 'discard_hand') { for (const o of og.you.hand.slice()) og.discard(o); og.flush && og.flush(); viewer.note(`    ${og.name} discards their hand instead`); return true; }   // T225: Perplex
    if (act.act === 'discard') { const picks = og.pilot.chooseDiscard(og, act.n).filter(o => og.you.hand.includes(o)).slice(0, act.n); if (picks.length < act.n) return false; for (const o of picks) og.discard(o); }
    else { for (const o of og.you.graveyard.slice()) og.move(o, 'exile'); og.dirty(); }
    og.flush && og.flush();
    viewer.note(`    ${og.name} ${act.act === 'discard' ? 'discards ' + (act.n === 1 ? 'a card' : act.n + ' cards') : 'exiles all cards from their graveyard'} instead`);
    return true;
  }
  discardInstead(viewer, opp, cards, life) {
    const og = opp.game;
    if (og.you.hand.length < cards) return false;                     // nothing to discard: the life is lost
    // T15: the player who would lose the life chooses (the person is asked: human.js chooseDiscardInstead)
    const ai = !!this.policy.discardInstead(null, { hand: og.you.hand.length, life: og.you.life }, cards, life);
    if (!(og.pilot.chooseDiscardInstead ? og.pilot.chooseDiscardInstead(og, cards, life, ai) : ai)) return false;
    for (const o of og.pilot.chooseDiscard(og, cards)) og.discard(o);
    return true;
  }

  // ── rules one player's permanents set for the others ───────────────────────
  /** Every such rule that binds seat `g` right now: [{ l, s (whose), o (which permanent) }]. */
  locksOn(g) {
    if (!this._lk || this._lk.epoch !== this.epoch) this._lk = { epoch: this.epoch, by: new Map() };
    let out = this._lk.by.get(g);
    if (out) return out;
    out = [];
    for (const s of this.games) {
      if (s.eliminated) continue;
      // T244: an emblem's cast ban (114.4; read/grant_ability.js how 'lock'): its owner's opponents, or every player for `all`
      for (const em of s.emblems || []) for (const l of em.locks || []) if (em.obj && (l.you ? s === g : l.all || s !== g)) out.push({ l, s, o: em.obj });
      // b13 (Tomik, Orzhov Lawmage; read/grant_ability.js by 'walker_cap'): its planeswalkers each have the cap of one at themselves
      for (const o of s.bf) { if (o.neutered || o.faceDown || o.phasedOut || s === g) continue; const n = walkerCapOf(o.def); if (n) for (const w of s.bf) if (w.def.types.has('planeswalker') && !w.phasedOut && (w.home || s) === s) out.push({ l: { kind: 'attack_cap', n, atSelf: true, all: false }, s, o: w }); }
      for (const o of s.bf) for (const l of locksOf(o.def)) {
        if (o.neutered || o.faceDown) continue;
        if (l.enchanted) { if (o.enchantsPlayer === g) out.push({ l, s, o }); continue; }   // a Curse: only the enchanted player
        if (l.chosen) { const cp = o.chosenPlayer, cg = cp && (cp.game || cp); if (cg === g) out.push({ l, s, o }); continue; }   // c5 (Cursed Rack): the player its controller chose
        if (l.you) { if (s === g) out.push({ l, s, o }); continue; }                         // P44c: Moderation binds its controller only
        if (l.enchCtl) { const at = o.attachedTo; if (at && this.games.some(x => x === g && x.bf.includes(at))) out.push({ l, s, o }); continue; }   // T129: Brand of Ill Omen
        if (l.whileAttacking) continue;   // T150: Table#cantCastWhy asks it directly (attacking changes without an epoch bump)
        if (l.attached && !o.attachedTo) continue;   // T73: "as long as this Equipment is attached to a creature" (read/restriction.js)
        if (s === g && !l.all) continue; if (l.untapped && o.tapped) continue; if (l.tapped && !o.tapped) continue; out.push({ l, s, o });
      }
    }
    this._lk.by.set(g, out);
    return out;
  }
  /** P54k: why `obj` can't enter the battlefield from zone `from` under seat `g` ("Creature cards in graveyards can't enter the
   * battlefield": lock no_enter, read/restriction.js), or null. */
  enterBanWhy(g, obj, from) {
    const d = obj && obj.def; if (!d) return null;
    for (const { l, o } of this.locksOn(g)) {
      if (l.kind !== 'no_enter' || (l.from && (obj.isToken || !l.from.includes(from)))) continue;
      if (l.types.some(t => t === 'permanent' ? d.isPermanent : t === 'nonland' ? d.isPermanent && !d.isLand : t === 'land' ? d.isLand : d.types.has(t))) return `${o.def.name}: ${l.words}`;
    }
    return null;
  }
  /** P54k: why no `kind` counter can be put on permanent `obj` (lock no_counters; an Aura's noCountersEnchanted), or null. */
  counterBanWhy(obj, kind) {
    const ctl = obj.home || this.games.find(h => h.bf.includes(obj)); if (!ctl || !obj.def) return null;
    for (const { l, o } of this.locksOn(ctl)) {
      if (l.kind !== 'no_counters' || (l.ckind && l.ckind !== kind)) continue;
      if (l.types.some(t => t === 'creature' ? ctl.isCreature(obj) : obj.def.types.has(t))) return `${o.def.name}: ${l.words}`;
    }
    { const b = (obj.counterBans || []).find(x => x.by.zone === 'battlefield' && (x.by.bfEntries || 0) === x.entry && (obj.bfEntries || 0) === x.oEntry); if (b) return `${b.by.def.name}: it can't have counters put on it`; }   // e3 (Suncleanser, effects.js no_counters_while)
    for (const h of this.games) for (const a of h.bf) if (a.attachedTo === obj && !a.neutered && require('./read/restriction').rdr(a.def).noCountersEnchanted) return `${a.def.name}: enchanted creature can't have counters put on it`;
    return null;
  }
  /** P54k: may seat `g`'s spells and abilities target `x` though it has hexproof (lock hex_ok on x's controller)? */
  hexOk(g, x) { const xh = x.home || g; return (xh !== g && xh.isCreature(x) && this.hexOkTurn(g)) || this.locksOn(xh).some(({ l, s }) => l.kind === 'hex_ok' && (!l.mine || s === g)); }
  /** T36: "Until end of turn, your opponents and creatures your opponents control with hexproof can be the targets of spells and
   *  abilities you control as though they didn't have hexproof" (Detection Tower; read/restriction.js form hex_ok_turn) for `g`. */
  hexOkTurn(g) { return !!(this.hexOkTurns && this.hexOkTurns.some(r => r.key === this.turnId() && r.by === g)); }
  locked(g, kind) { const ls = this.locksOn(g); if (!ls.length) return null; const f = ls.filter(x => x.l.kind === kind); return f.length ? f : null; }
  /**
   * Split second (702.61a): the topmost spell on the stack with split second (a copy of one has it too, 707.10), or null.
   * While there is one, no player casts spells or activates abilities that aren't mana abilities (Table#cantCast,
   * Game#activatable …); triggered abilities still trigger and resolve, special actions are still taken (702.61b).
   */
  splitSecond() {
    for (let i = this.stack.length - 1; i >= 0; i--) {
      const it = this.stack[i];
      if (it.kind === 'spell' && it.obj && it.obj.def && RKW.kw(it.obj.def, 'split second')) return it;
      // e2 (Shadow the Hedgehog): split second its controller's statics give it (read/grant_keyword.js spell_kw, Game#spellKw)
      if (it.kind === 'spell' && it.obj && it.obj.def && it.g && it.g.spellKw && it.g.spellKw(it.obj, 'split second', 'stack')) return it;   // K5: read/keyword.js (an unread wording is a gap, never a guess)
      // T326: "If this spell was kicked, it has split second" (read/grant_keyword.js form 'spell_self')
      if (it.kind === 'spell' && it.obj && it.obj.def && it.obj.kicked > 0 && (it.obj.def.statics || []).some(r => ((r.a && r.a.effects) || []).some(e => e.op === 'grant_keyword' && e.rd && e.rd.form === 'spell_self' && e.rd.kw === 'split second' && e.rd.when === 'kicked'))) return it;
    }
    return null;
  }
  /** T93: the highest mana value seat `g` may cast `obj` with under a mana-value lock (Lavinia: lands that player controls), or Infinity. */
  /** e3e415 (Brisela): the lowest mana value seat `g` may cast an X spell `obj` with under a "mana value N or less" lock (N + 1), or 0. */
  mvFloor(g, obj) { let fl = 0; for (const { l } of this.locksOn(g)) if (l.kind === 'no_cast_spec' && l.mvLe != null && typesOk(obj.def, l.types) && (!l.colors.length || l.colors.every(c => (obj.def.colors || []).includes(c)))) fl = Math.max(fl, l.mvLe + 1); return fl; }
  mvCap(g, obj) { let cap = Infinity; for (const { l } of this.locksOn(g)) { if (l.kind === 'mv_lands' && typesOk(obj.def, l.types)) cap = Math.min(cap, g.bf.filter(x => x.def && x.def.isLand).length); if (l.kind === 'no_cast_spec' && l.mvGe && typesOk(obj.def, l.types) && (!l.colors.length || l.colors.every(c => (obj.def.colors || []).includes(c)))) cap = Math.min(cap, l.mvGe - 1); } return cap; }
  /** Is seat `g` barred from casting this right now? (Grand Abolisher, Teferi, Void Winnower, Rule of Law, a split second spell.) */
  cantCast(g, obj) { return !!this.cantCastWhy(g, obj); }
  /** The plain reason seat `g` can't cast `obj` right now, or null (read/restriction.js locks; cast bans from resolved spells). */
  cantCastWhy(g, obj) {
    { const ss = this.splitSecond(); if (ss) return `${ss.obj.def.name} has split second: no spells while it is on the stack`; }
    if (g.epicLock) return 'epic: you can\'t cast spells for the rest of the game';   // (POOLA, 702.50a)
    const d = obj.def, ls = this.locksOn(g);
    // T150: Wardscale Dragon, "As long as this creature is attacking, defending player can't cast spells" (508.5a: the player it attacks)
    for (const s of this.games) if (!s.eliminated && s !== g) for (const o of s.bf) if (o.attacking && o.defending && o.defending.game === g && !o.neutered && !o.faceDown && locksOf(o.def).some(l => l.kind === 'no_cast_defending')) return `${o.def.name}: you can't cast spells while it attacks you`;
    { const hb = ls.find(x => x.l.kind === 'no_hand_play'); if (hb && obj.zone === 'hand') return `${hb.o.def.name}: you can't cast spells from your hand`; }   // T326 Experimental Frenzy
    for (const { l, s, o } of ls) {
      if (l.kind === 'silence' && this.active === s && s !== g) return `${o.def.name}: you can't cast spells during ${s.name}'s turn`;
      if (l.kind === 'cast_from' && (l.notFrom ? obj.zone !== l.notFrom : l.from.includes(obj.zone)) && typesOk(d, l.types)) return `${o.def.name}: you can't cast ${l.types && l.types.length ? l.types.join(' ') + ' ' : ''}spells from ${l.notFrom ? 'anywhere other than your hand' : l.from.map(z => (z === 'library' ? 'libraries' : z === 'exile' ? 'exile' : 'graveyards')).join(' or ')}`;   // T73 (T93: types, exile)
      if (l.kind === 'no_combat_cast' && typesOk(d, l.types) && this.active && (this.active.combat || this.active.phase === 'combat')) return `${o.def.name}: you can't cast ${l.types && l.types.length ? l.types.join(' ') + ' ' : ''}spells during combat`;   // T93 (T150: types, Hand to Hand)
      if (l.kind === 'no_cast_attacked' && s !== g && this.active === g && g.attackedThisTurn) return `${o.def.name}: you attacked with a creature this turn, so you can't cast spells`;   // T326 (Angelic Arbiter)
      if (l.kind === 'no_cast_attacked_you' && s !== g && this.active === g && s.attackedByTurn && s.attackedByTurn[g.seat] === g.turnSeq) return `${o.def.name}: you attacked ${s.name} this turn, so you can't cast spells`;   // T264 (Sandswirl Wanderglyph)
      if (l.kind === 'no_cast_recent_colour' && this.lastCast && this.lastCast.key === this.turnId() && (d.colors || []).some(c => this.lastCast.colors.includes(c))) return `${o.def.name}: it shares a color with the spell most recently cast this turn`;   // T326 (Mana Maze)
      if (l.kind === 'no_play_most' && l.types.some(t => (d.types && d.types.has(t)) || (t === 'creature' && d.isCreature)) && g.mostPermsLocks().some(x => x.o === o)) return `${o.def.name}: you control more permanents than each other player, so you can't cast artifact, creature, or enchantment spells`;   // t326 (Damping Engine)
      if (l.kind === 'no_cast_more' && s !== g) { const n = (h, t) => h.bf.filter(x => !x.phasedOut && (t === 'creature' ? h.isCreature(x) : x.def.types.has(t))).length; const t = l.types.find(t => (t === 'creature' ? d.isCreature || d.types.has('creature') : d.types.has(t)) && n(g, t) > n(s, t)); if (t) return `${o.def.name}: you control more ${t}s than ${s.name}, so you can't cast ${t} spells`; }   // T326 (Ward of Bones)
      if (l.kind === 'own_turn' && this.active && this.active !== g) return `${o.def.name}: you can cast spells only during your own turn`;   // T150 (Dosan, City of Solitude)
      if (l.kind === 'mv_lands' && typesOk(d, l.types) && (d.mv || 0) > g.bf.filter(x => x.def && x.def.isLand).length) return `${o.def.name}: you can't cast noncreature spells with mana value greater than the number of lands you control`;   // T93
      if (l.kind === 'sorcery_only' && (this.active !== g || (this.depth || 0) > 0 || !!g.combat || g.phase === 'end')) return `${o.def.name}: you can cast spells only when you could cast a sorcery`;
      if (l.kind === 'no_cast_perm_name' && this.games.some(h => !h.eliminated && h.bf.some(x => !x.isToken && !x.phasedOut && x.def && x.def.name === d.name))) return `${o.def.name}: a nontoken permanent named ${d.name} is on the battlefield`;   // t326 (Cornered Market)
      if (l.kind === 'no_even' && d.mv % 2 === 0) return `${o.def.name}: you can't cast spells with even mana values`;
      if (l.kind === 'no_cast_chosen_mv' && o.chosenNumber != null && typesOk(d, l.types) && (d.mv || 0) === o.chosenNumber) return `${o.def.name}: ${l.types.length ? l.types.join(' ') + ' ' : ''}spells with mana value ${o.chosenNumber} can't be cast`;   // T215 (Sanctum Prelate)
      if (l.kind === 'no_cast_origset' && require('./filter').origSet(l.set, obj)) return `${o.def.name}: spells with a name originally printed in ${l.set.replace(/\b[a-z]/g, c => c.toUpperCase())} can't be cast`;   // e3 (City in a Bottle)
      if (l.kind === 'no_cast_chosen_colour' && o.chosenColor && (d.colors || []).includes(o.chosenColor)) return `${o.def.name}: spells of the chosen color can't be cast`;   // tw a27 (Iona, Shield of Emeria)
      if (l.kind === 'no_cast_named' && (o.chosenNames ? o.chosenNames.includes(d.name) : o.chosenName && d.name === o.chosenName)) return `${o.def.name}: spells named ${d.name} can't be cast`;   // P48 (e3 Null Chamber: o.chosenNames)
      if (l.kind === 'no_cast_chosen_type' && o.chosenCardType && d.types.has(o.chosenCardType)) return `${o.def.name}: ${o.chosenCardType} spells can't be cast`;   // P48b
      if (l.kind === 'no_cast_xcost' && typesOk(d, l.types) && (!l.colors.length || l.colors.every(c => (d.colors || []).includes(c))) && d.cost && d.cost.x) return `${o.def.name}: ${l.types.join(' ')}${l.types.length ? ' ' : ''}spells with {X} in their mana costs can't be cast`;   // T129 (Gaddock Teeg)
      if (l.kind === 'no_cast_spec' && typesOk(d, l.types) && (!l.colors.length || l.colors.every(c => (d.colors || []).includes(c))) && (l.mvLe != null ? !(d.cost && d.cost.x) && (d.mv || 0) <= l.mvLe : l.mvGe ? (d.mv || 0) >= l.mvGe : l.xCost ? !!(d.cost && d.cost.x) : true)) return `${o.def.name}: ${[l.colors.map(c => ({ W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' })[c]).join(' '), l.types.join(' ')].filter(Boolean).join(' ')}${l.colors.length || l.types.length ? ' ' : ''}spells${l.mvGe ? ' with mana value ' + l.mvGe + ' or greater' : l.xCost ? ' with {X} in their mana costs' : ''} can't be cast`;   // T129
      if (l.kind === 'no_cast_exiled_name' && this.games.some(h => h.you.exile.some(c => (c.exiledWith === o || o.imprinted === c) && c.def && c.def.name === d.name))) return `${o.def.name}: spells with the same name as a card exiled with it can't be cast`;   // T129
      if (l.kind === 'max_one' && typesOk(d, l.types) && g.castsThisTurn(x => typesOk(x, l.types)) >= (l.n || 1)) return `${o.def.name}: you can't cast more than ${l.n === 2 ? 'two' : 'one'} ${l.types.length ? l.types.join(' ').replace(/^non/, 'non') + ' ' : ''}spell${(l.n || 1) > 1 ? 's' : ''} each turn`;
    }
    // Single Combat, Silence, Ranger-Captain of Eos: a ban for a while, not a permanent's rule.
    if (this.castBans) for (const b of this.castBans) {
      if (b.turn && b.turn !== this.turnId()) continue;                            // "this turn" only
      if (b.nextOf && !(b.live && this.active === b.nextOf)) continue;               // T326 (Azor): only during that player's next turn
      if (b.tax) continue;                                                          // T185: a tax for a while (Table#spellTax)
      if (b.seats ? !b.seats.has(g.seat) : b.only ? b.only !== g : (b.opps && b.by === g)) continue;   // (seats: Aurelia's Fury, the players dealt damage)
      if (b.notFromHand && obj.zone === 'hand') continue;   // T326: Avatar's Wrath
      if (b.hand && obj.zone !== 'hand') continue;   // T326: Memory Vessel (from their hand only)
      if (b.name && d.name !== b.name) continue;   // T326: Reflector Mage (that name only)
      if (b.obj && obj !== b.obj) continue;   // c5c34c (Firestorm Phoenix): that card only
      if (b.mv != null && (d.mv || 0) !== b.mv) continue;   // T326: Living Breakthrough (that mana value only)
      if (b.cap != null) { if (g.castsThisTurn() >= b.cap) return `${b.src || 'a spell'}: you can't cast more spells this turn`; continue; }   // T215 (Irencrag Feat)
      if (!b.types || !b.types.length || b.types.some(t => (t.startsWith('non') ? !d.types.has(t.slice(3)) : d.types.has(t)))) return `${b.src || 'a spell'}: you can't cast ${b.types && b.types.length ? b.types.join(' or ') + ' ' : ''}spells ${b.turn ? 'this turn' : 'now'}`;
    }
    return null;
  }
  /**
   * The plain reason seat `g` can't activate this ability of `obj` right now, or null: "Activated abilities of artifacts your
   * opponents control can't be activated" (Karn, the Great Creator; Linvala, Keeper of Silence; Collector Ouphe; Cursed Totem),
   * Grand Abolisher's "…or activate abilities of artifacts, creatures, or enchantments" during its controller's turn. Mana
   * abilities are activated abilities too (605.1a).
   */
  cantActivateWhy(g, obj, a) {
    { const w = this.playerActBanWhy(g, a); if (w) return w; }
    { const w = this.actBanWhy(g, obj, a); if (w) return w; }
    if (a && obj && obj.def && obj.def.loyaltyAbilities && obj.def.loyaltyAbilities.some(r => r.a === a)) for (const b of this.actBans || []) if (b.loyalty && b.turn === this.turnId() && b.seat === g.seat) return `${b.src}: ${g.name} can't activate planeswalkers' loyalty abilities this turn`;   // T326 (Revel in Silence)
    const ls = this.locksOn(g); if (!ls.length || !obj || !obj.def) return null;
    const h = obj.home || g, is = t => (t === 'creature' ? h.isCreature(obj) : t === 'land' ? obj.def.isLand : obj.def.types.has(t));
    for (const { l, s, o } of ls) {
      if (l.kind === 'no_loyalty' && a && obj.def.loyaltyAbilities && obj.def.loyaltyAbilities.some(r => r.a === a)) return `${o.def.name}: ${l.words}`;   // T32 (The Immortal Sun)
      if (l.kind === 'no_activate' && l.types.some(is) && !(l.nonmana && (!a || require('./cards').isManaAbility(a))) && (!l.kw || h.chars(obj).keywords.has(l.kw)) && (!l.tapCost || !!(a && a.cost && a.cost.tap))) return `${o.def.name}: activated abilities of ${l.types.map(t => t + 's').join(' and ')}${l.all ? '' : ' your opponents control'} can't be activated`;
      if (l.kind === 'no_activate_named' && o.chosenName && obj.def.name === o.chosenName && !(l.nonmana && (!a || a.kind === 'mana'))) return `${o.def.name}: activated abilities of sources named ${o.chosenName} can't be activated${l.nonmana ? ' unless they are mana abilities' : ''}`;   // P48
      if (l.kind === 'no_act_nonmana' && a && !require('./cards').isManaAbility(a) && !(l.loyaltyOk && obj.def.loyaltyAbilities && obj.def.loyaltyAbilities.some(r => r.a === a))) return `${o.def.name}: ${g.name} can't activate abilities that aren't mana abilities${l.loyaltyOk ? ' or loyalty abilities' : ''}`;   // T326 (Overwhelming Splendor)
      if (l.kind === 'own_turn' && l.acts && this.active && this.active !== g) return `${o.def.name}: you can activate abilities only during your own turn`;   // T150 (City of Solitude; mana abilities too, 605.1a)
      if (l.kind === 'no_combat_cast' && l.acts === 'nonmana' && a && !require('./cards').isManaAbility(a) && this.active && (this.active.combat || this.active.phase === 'combat')) return `${o.def.name}: you can't activate abilities that aren't mana abilities during combat`;   // T150 (Hand to Hand)
      if (l.kind === 'silence' && l.acts && this.active === s && s !== g && l.acts.some(is)) return `${o.def.name}: you can't activate abilities of ${l.acts.map(t => t + 's').join(', ')} during ${s.name}'s turn`;
    }
    return null;
  }
  /** T150: why seat `g` can't activate abilities of card `obj` in the zone it is in (lock actsFrom: "activate abilities of cards in
   *  graveyards", Ashes of the Abhorrent), or null. Battlefield permanents are cantActivateWhy's. */
  /** T155: a player's activation ban this turn (Abeyance: T.actBans, effects.js act_ban); `a` none = a mana ability. */
  playerActBanWhy(g, a, notMana) {
    for (const b of this.actBans || []) if (!b.loyalty && b.turn === this.turnId() && b.seat === g.seat && !(b.nonmana && !notMana && (!a || require('./cards').isManaAbility(a)))) return `${b.src}: ${g.name} can't activate abilities${b.nonmana ? " that aren't mana abilities" : ''} this turn`;
    return null;
  }
  zoneActBanWhy(g, obj) {
    if (!obj || !obj.zone) return null;
    { const w = this.playerActBanWhy(g, null, true); if (w) return w; }   // T155: an ability from hand / graveyard is never a mana ability here
    for (const { l, o } of this.locksOn(g)) if (l.kind === 'no_act_nonmana') return `${o.def.name}: ${g.name} can't activate abilities that aren't mana abilities`;   // T326 (Overwhelming Splendor)
    for (const { l, o } of this.locksOn(g)) if (l.actsFrom && l.actsFrom === obj.zone) return `${o.def.name}: you can't activate abilities of cards in ${obj.zone === 'graveyard' ? 'graveyards' : obj.zone}`;
    return null;
  }
  /**
   * P54b: "its activated abilities can't be activated" on this permanent (an Aura on it: Arrest, Pacifism-likes; a resolved
   * effect: detain, Deadlock Trap, Dovin Baan): the pseudo-keywords no_activate / no_activate_nonmana (read/restriction.js
   * actBanKw). `a` the ability (none: a mana ability, Game#sources). The reason names the card that says so.
   */
  actBanWhy(g, obj, a) {
    if (!obj || !obj.def || obj.zone !== 'battlefield') return null;
    // T326 (Scheming Fence, read/restriction.js chosen_perm): "Activated abilities of the chosen permanent can't be activated."
    for (const s of this.games) for (const x of s.bf) if (x.chosenPerm && x !== obj && RS.lockChosenOf(x.def) && !x.neutered && !x.phasedOut && x.chosenPerm && x.chosenPerm.o === obj && (obj.moves || 0) === x.chosenPerm.moves) return `${x.def.name}: ${obj.def.name}'s activated abilities can't be activated`;
    const h = obj.home || g, kw = h.chars(obj).keywords;
    const all = kw.has('no_activate'), nm = kw.has('no_activate_nonmana');
    // e3 (Serra Bestiary): only abilities with {T} in their costs; a mana source (no ability named) is banned when its mana
    // abilities tap it
    const tapA = x => !!(x && x.cost && x.cost.tap);
    const tp = !all && kw.has('no_activate_tap') && (a ? tapA(a) : (obj.def.abilities || []).some(x => x && x.kind === 'activated' && tapA(x) && require('./cards').isManaAbility(x)));
    if (!all && !tp && !(nm && a && !require('./cards').isManaAbility(a))) return null;
    const want = all ? 'no_activate' : tp ? 'no_activate_tap' : 'no_activate_nonmana';
    let src = (obj.mods || []).find(m => m.kw === want && m.src);
    src = src ? src.src : null;
    if (!src) for (const s of this.games) for (const o of s.bf) if (o.attachedTo === obj && RS.actBanOf(o.def) === want) src = o.def.name;
    return `${src || 'an effect'}: ${obj.def.name}'s activated abilities${tp ? ' with {T} in their costs' : ''} can't be activated${all || tp ? '' : " unless they're mana abilities"}`;
  }
  /**
   * P54b: a rule that makes a cost unpayable (118.12a-like; 101.2 "can't" wins): `what` 'life' | 'sac' (sacrificing a creature),
   * `mana` true for a mana ability. The plain reason with the card's words, or null.
   */
  costBanWhy(g, what, mana) {
    for (const { l, o } of this.locksOn(g)) {
      if (l.kind !== 'no_pay' || (mana && l.nonmana) || !(what === 'life' ? l.life : l.sac)) continue;
      return `${o.def.name}: players can't ${what === 'life' ? 'pay life' : l.sacKind === 'nonland' ? 'sacrifice nonland permanents' : 'sacrifice creatures'} to cast spells or activate abilities${l.nonmana ? " that aren't mana abilities" : ''}`;
    }
    return null;
  }
  /** P54b / T326: why permanent `x` may not be sacrificed to pay a cost (a creature: Karn's Sylex; a nonland permanent: Yasharn), or null. */
  sacBanWhy(g, x, mana) {
    for (const { l, o } of this.locksOn(g)) {
      if (l.kind !== 'no_pay' || !l.sac || (mana && l.nonmana)) continue;
      if (!(l.sacKind === 'nonland' ? !g.isLandObj(x) : g.isCreature(x))) continue;
      return `${o.def.name}: players can't ${l.sacKind === 'nonland' ? 'sacrifice nonland permanents' : 'sacrifice creatures'} to cast spells or activate abilities${l.nonmana ? " that aren't mana abilities" : ''}`;
    }
    return null;
  }
  /** The same for a cost that sacrifices one of `types` (a nonland lock: any type but land; a creature lock: creature), or null. */
  sacTypesBanWhy(g, types, mana) {
    for (const { l, o } of this.locksOn(g)) {
      if (l.kind !== 'no_pay' || !l.sac || (mana && l.nonmana)) continue;
      const ts = types || [];
      if (!(l.sacKind === 'nonland' ? ts.length > 0 && ts.every(t => t !== 'land' && t !== 'permanent') : ts.includes('creature'))) continue;   // (a cost a land may pay is not banned)
      return this.costBanWhy(g, 'sac', mana);
    }
    return null;
  }
  /** Extra generic mana seat `g` pays for this spell (Aura of Silence, Thalia). */
  spellTax(g, obj) {
    const ls = this.locksOn(g); let n = 0;
    for (const { l, s, o } of ls) {
      if (l.kind !== 'spell_tax') continue;
      if (l.chosenName && !(o && o.chosenName && obj.def.name === o.chosenName)) continue;   // T215: Disruptor Flute
      if (l.chosenCardType && !(o && o.chosenCardType && obj.def.types.has(o.chosenCardType))) continue;   // c5c34c (Arachne, Psionic Weaver)
      if (l.onTurn === 'lock' && this.active !== s) continue;          // "during your turn": the lock's controller's turn
      if (l.onTurn === 'not_caster' && this.active === g) continue;    // "except during its controller's turn"
      if (l.from && !l.from.includes(obj.zone)) continue;               // "cast from graveyards or from exile" (asked before it moves)
      const d = obj.def, ts = l.types;
      if (ts.length && !ts.some(t => (t.startsWith('non') ? !d.types.has(t.slice(3)) : d.types.has(t)))) continue;
      if (!taxFits(l, obj)) continue;
      n += l.perOther ? l.per * g.castsThisTurn() : l.perCtl ? l.per * g.bf.filter(x => x.zone === 'battlefield' && (l.perCtl === 'creature' ? g.isCreature(x) : x.def.types.has(l.perCtl))).length : l.n;   // (T326 Hum of the Radix: perCtl)   // T238: Damping Sphere, {1} for each other spell the caster cast this turn
    }
    // T185: a tax for a while (effects.js cost_increase scope 'timed': "until your next turn" / "this turn")
    if (this.castBans) for (const b of this.castBans) {
      if (!b.tax || (b.turn && b.turn !== this.turnId()) || (b.opps && b.by === g) || (b.only && b.only !== g) || (b.seats && !b.seats.has(g.seat))) continue;
      const d = obj.def;
      if (b.types.length && !b.types.some(t => (t.startsWith('non') ? !d.types.has(t.slice(3)) : d.types.has(t)))) continue;
      n += b.tax;
    }
    return n;
  }
  /** T238: the floor on a spell's total cost (Trinisphere: "each spell that would cost less than three mana to cast costs three
   *  mana to cast"), 0 for none; Game#_castable applies it after every increase and reduction (601.2f). */
  spellFloor(g) { let f = 0; for (const { l } of this.locksOn(g)) if (l.kind === 'spell_floor') f = Math.max(f, l.n); return f; }
  /** T238: generic mana seat `g` pays more to activate ability `a` (read/restriction.js act_tax: Suppression Field, Tithe Taker
   *  during its controller's turn). Every form read spares mana abilities (605.1a). */
  actTax(g, a, obj) {
    if (!a) return 0;
    const mana = require('./cards').isManaAbility(a);
    let n = 0;
    for (const { l, s, o } of this.locksOn(g)) { if (l.kind !== 'act_tax' || (l.onTurn === 'lock' && this.active !== s) || (mana && !l.mana)) continue;   // (T326 Skyseer's Chariot: l.mana reaches mana abilities)
      if (l.loyaltyOnly && !(obj && (((obj.home || g).loyaltyAbilitiesOf ? (obj.home || g).loyaltyAbilitiesOf(obj) : (obj.def && obj.def.loyaltyAbilities)) || []).some(r => r && (r.a || r) === a))) continue;   // c5 (Eidolon of Obstruction): loyalty abilities only
      if (l.chosenName && !(obj && o && o.chosenName && obj.def.name === o.chosenName)) continue;   // T326 (Anointed Peacekeeper): sources with the chosen name only
      if (l.colour) { const h = (obj && obj.home) || g, c = obj && h.chars ? h.chars(obj) : null; if (!obj || !((c && c.colors) || obj.def.colors || []).includes(l.colour) || (l.ofType !== 'permanent' && !(l.ofType === 'creature' ? h.isCreature(obj) : ((c && c.types) || obj.def.types).has(l.ofType)))) continue; }   // c5 (Gloom)
      n += l.n; }
    return n;
  }
  /** e3 (Brutal Suppression, read/restriction.js act_sac_land): whether seat `g` must also sacrifice a land to activate an ability
   *  of `obj` (a nontoken permanent of the named subtype). */
  actSacLand(g, a, obj) {
    if (!a || !obj || obj.isToken) return false;
    const h = obj.home || g, c = h.chars ? h.chars(obj) : null, subs = [...((c && c.subtypes) || obj.def.subtypes || [])].map(x => String(x).toLowerCase());
    for (const { l } of this.locksOn(g)) if (l.kind === 'act_sac_land' && subs.includes(l.sub)) return true;
    return false;
  }
  /** c5c34c (Drought, read/restriction.js spell_sac_swamp / act_sac_swamp): how many Swamps seat `g` must also sacrifice: one for each black
   *  mana symbol (hybrid and Phyrexian ones too) in the spell's mana cost / the ability's activation cost, for each such lock. */
  sacSwampsFor(g, kind, costStr) {
    const k = this.locksOn(g).filter(({ l }) => l.kind === kind).length; if (!k) return 0;
    const pips = require('./mana').parseCost(String(costStr || '')).pips.concat(require('./mana').parseCost(String(costStr || '')).phy || []);
    return k * pips.filter(p => String(p).includes('B')).length;
  }
  spellSacSwamps(g, obj) { return obj && obj.def ? this.sacSwampsFor(g, 'spell_sac_swamp', obj.def.cost && obj.def.cost.raw) : 0; }
  actSacSwamps(g, a) { return a && a.cost ? this.sacSwampsFor(g, 'act_sac_swamp', a.cost.mana) : 0; }
  /** T57: the coloured symbols spell taxes add ("White spells you cast cost {W} more to cast", the Leeches). */
  spellTaxPips(g, obj) {
    const out = [];
    for (const { l, s } of this.locksOn(g)) {
      if (l.kind !== 'spell_tax' || !(l.pips || []).length || !taxFits(l, obj)) continue;
      if (l.onTurn === 'lock' && this.active !== s) continue;
      if (l.onTurn === 'not_caster' && this.active === g) continue;
      if (l.from && !l.from.includes(obj.zone)) continue;
      out.push(...l.pips);
    }
    return out;
  }
  /** Mana per creature seat `ag` must pay to attack seat `dg` (Propaganda, Ghostly Prison). */
  attackTax(ag, dg, onWalker, a) { let n = 0; for (const { l, s, o } of this.locksOn(ag)) if (l.kind === 'attack_tax' && s === dg && (!l.pwOnly || onWalker)) n += l.n + this.taxX(l, s, o, a) + (l.phy || []).length; for (const t of this.taxesTurn(dg)) n += t.n + (t.life ? 1 : 0); return n; }
  /** e2 (War Tax, Sivitri; effects.js attack_tax_turn): the attack costs made by abilities still in force, on attacks against `dg`. */
  taxLive(t) { return t.turn ? t.turn === this.turnId() : !!t.vs && !t.vs.eliminated && (t.vs.turnSeq || 0) === t.seq; }
  taxesTurn(dg) { return (this.attackTaxTurn || []).filter(t => this.taxLive(t) && (!t.vs || t.vs === dg)); }
  /** e2: the life per attacker those cost (Sivitri: "pays 2 life for each of those creatures"). */
  attackTaxLife(ag, dg) { return this.taxesTurn(dg).reduce((a, t) => a + (t.life || 0), 0); }
  /** T45: a tax's X counted on the lock owner's side ("where X is the number of enchantments you control", Sphere of Safety). */
  /** T326 (Nils): the part of the tax that is the attacker `a`'s own (xCounters: its counters), for the pilot's budget. */
  attackTaxEach(ag, dg, a, onWalker) { let n = 0; for (const { l, s, o } of this.locksOn(ag)) if (l.kind === 'attack_tax' && l.xCounters && s === dg && (!l.pwOnly || onWalker)) n += this.taxX(l, s, o, a); return n; }
  taxX(l, s, o, a) { if (l.xCounters) return a ? Object.values(a.counters || {}).reduce((k, v) => k + (v > 0 ? v : 0), 0) : 0;   // T326 (Nils): the attacker's counters
    if (l.xDomain) return ['plains', 'island', 'swamp', 'mountain', 'forest'].filter(t => s.bf.some(b => s.isLandObj(b) && F.hasSub(s, b, t))).length;   // T215: domain (Collective Restraint)
    return l.xCount ? s.bf.filter(b => F.matches(s, { types: [l.xCount] }, b, o)).length : 0; }
  /** T34: the tax per attacker as a cost: generic {N}s and Phyrexian pips (Norn's Annex {W/P}: Game#phyChoice, {W} or 2 life). */
  attackTaxCost(ag, dg, onWalker, a) { let s = ''; for (const { l, s: o, o: x } of this.locksOn(ag)) if (l.kind === 'attack_tax' && o === dg && (!l.pwOnly || onWalker)) { const n = l.n + this.taxX(l, o, x, a); if (n) s += '{' + n + '}'; for (const c of l.phy || []) s += '{' + c + '/P}'; } for (const t of this.taxesTurn(dg)) if (t.n) s += '{' + t.n + '}'; return parseCost(s); }
  /**
   * T28: mana seat `dg` pays for each creature it blocks with (509.1d): Archangel of Tithes' "As long as this creature is
   * attacking, creatures can't block unless their controller pays {1} for each of those creatures" (lock block_tax, read/
   * restriction.js), from every other seat's permanent that is attacking now. { n, srcs: [the permanents] }.
   */
  blockTaxOf(dg) {
    let n = 0; const srcs = [];
    for (const s of this.games) { if (s === dg || s.eliminated) continue; for (const o of s.bf) { if (o.neutered || o.faceDown || !o.attacking) continue; for (const l of locksOf(o.def)) if (l.kind === 'block_tax' && l.attacking) { n += l.n; srcs.push(o); } } }
    // T326 (War Cadence): "This turn, creatures can't block unless their controller pays {X} for each blocking creature", every player's
    for (const t of this.blockTaxTurn || []) if (t.turn === this.turnId()) { n += t.n; if (t.src) srcs.push(t.src); }
    return { n, srcs };
  }
  blockTax(dg) { return this.blockTaxOf(dg).n; }
  /**
   * T28: pay the block tax for a legal block plan [[attacker, blockers]] of `dg` (509.1d-f): the defending player chooses which
   * blockers it pays for (pilot / human.js chooseBlockTax); a creature not paid for does not block; what that leaves illegal
   * (menace, "can't block alone") is taken out too; then the total is paid at once (no partial payment). The plan kept.
   */
  payBlockTax(dg, ag, plan) {
    const { n, srcs } = this.blockTaxOf(dg);
    if (!n || !plan.length) return plan;
    const all = [...new Set([].concat(...plan.map(p => p[1])))];
    let keep = dg.pilot.chooseBlockTax ? dg.pilot.chooseBlockTax(dg, all, n, { attacker: ag, table: this, srcs }) : [];
    keep = all.filter(b => (keep || []).includes(b));
    const fix = () => {
      let out = plan.map(([a, bl]) => [a, bl.filter(b => keep.includes(b))]).filter(([a, bl]) => bl.length && !this.blockSetWhy(ag, a, bl));
      for (let guard = 0; guard < 20; guard++) {
        const x = this.blockAllBad(dg, ag, [...new Set([].concat(...out.map(p => p[1])))]); if (!x) break;
        out = out.map(([a, bl]) => [a, bl.filter(b => b !== x.b)]).filter(([a, bl]) => bl.length && !this.blockSetWhy(ag, a, bl));
      }
      return out;
    };
    const name = srcs.map(o => o.def.name).filter((v, i, xs) => xs.indexOf(v) === i).join(', ');
    for (let guard = 0; guard < 40; guard++) {
      const out = fix(), used = [...new Set([].concat(...out.map(p => p[1])))];
      for (const b of all) if (!used.includes(b) && keep.includes(b)) keep = keep.filter(y => y !== b);
      if (!used.length) { for (const b of all) dg.note(`  ${b.def.name} does not block: {${n}} not paid (${name})`); return []; }
      const pp = planPayment({ generic: n * used.length, pips: [] }, dg.you.pool, dg.sourcesFor(null).filter(x => !used.includes(x.obj)));
      if (!pp) { keep = keep.slice(0, -1); continue; }
      dg.pay(pp); dg.dirty();
      dg.note(`  pay {${n * used.length}} to block with ${used.map(b => b.def.name).join(', ')} (${name})`);
      for (const b of all) if (!used.includes(b)) dg.note(`  ${b.def.name} does not block: {${n}} not paid (${name})`);
      return out;
    }
    return [];
  }
  /**
   * T155: each blocker's own tax to block (read/restriction.js selfTaxOf: "This creature can't attack or block unless you pay
   * {2}"), a cost of the declaration (509.1d): blocker by blocker the defending player pays it (pilot.payUnless where it has
   * one, else whenever it can) or the creature does not block; what that leaves illegal is taken out too. The plan kept.
   */
  payBlockSelfTax(dg, ag, plan) {
    const vsPow = b => { const ps = plan.filter(p => p[1].includes(b)).map(p => { const h = p[0].home || ag; return h.isCreature(p[0]) ? h.chars(p[0]).power : 0; }); return ps.length ? Math.max(...ps) : null; };   // (t326 Hipparion)
    const all = [...new Set([].concat(...plan.map(p => p[1])))].filter(b => RS.selfTaxOf(b.def, 'blk', b, vsPow(b)) + this.hostTaxOf(b, 'blk') > 0);
    if (!all.length && !plan.some(p => p[1].some(b => b.def.selfAtkSac && b.def.selfAtkSac.blk))) return plan;
    const drop = new Set();
    for (const b of all) {
      const n = RS.selfTaxOf(b.def, 'blk', b, vsPow(b)) + this.hostTaxOf(b, 'blk'), pp = planPayment({ generic: n, pips: [] }, dg.you.pool, dg.sourcesFor(null).filter(x => x.obj !== b));
      const want = pp && (dg.pilot.payBlockSelfTax ? dg.pilot.payBlockSelfTax(dg, b, n) !== false : true);
      if (!want) { drop.add(b); dg.note(`  ${b.def.name} does not block: {${n}} not paid (its own rule)`); continue; }
      dg.pay(pp); dg.dirty(); dg.note(`  pay {${n}} to block with ${b.def.name} (its own rule)`);
    }
    let out = plan.map(([a, bl]) => [a, bl.filter(b => !drop.has(b))]).filter(([a, bl]) => bl.length && !this.blockSetWhy(ag, a, bl));
    // e3e415 (Hollow Warrior, cards.js def.selfAtkSac blk): "can't block unless you tap an untapped creature you control not declared as a
    // blocking creature": each such blocker taps one of the defending player's other untapped creatures that is not blocking, or does not block
    { const bls = new Set([].concat(...out.map(p => p[1]))), tapDrop = new Set();
      for (const b of bls) { const sa = !b.neutered && b.def.selfAtkSac; if (!sa || !sa.blk || sa.act !== 'tap') continue;
        const ls = dg.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && (o.home || dg) === dg && o !== b && !o.tapped && dg.isCreature(o) && !bls.has(o));
        const pay = ls.length && (!dg.isHuman || !dg.pilot.chooseMay || dg.pilot.chooseMay(dg, `tap an untapped creature for ${b.def.name} to block`, b) !== false);
        if (!pay) { tapDrop.add(b); dg.note(`  ${b.def.name} does not block: no creature tapped (its own rule)`); continue; }
        const pk = ls.slice().sort((x, y) => (dg.chars(x).power || 0) - (dg.chars(y).power || 0))[0];
        pk.tapped = true; dg.tappedNow(pk); dg.note(`  tap ${pk.def.name} for ${b.def.name} to block`); }
      if (tapDrop.size) out = out.map(([a, bl]) => [a, bl.filter(b => !tapDrop.has(b))]).filter(([a, bl]) => bl.length && !this.blockSetWhy(ag, a, bl)); }
    for (let guard = 0; guard < 20; guard++) {
      const x = this.blockAllBad(dg, ag, [...new Set([].concat(...out.map(p => p[1])))]); if (!x) break;
      out = out.map(([a, bl]) => [a, bl.filter(b => b !== x.b)]).filter(([a, bl]) => bl.length && !this.blockSetWhy(ag, a, bl));
    }
    return out;
  }
  /** T326 (Oppressive Rays; read/restriction.js 'host_tax'): what an Aura on creature `a` makes its controller pay to attack
   *  (`what` 'atk') or block ('blk') with it, 0 for none. */
  hostTaxOf(a, what) {
    let n = 0;
    for (const m of (a && a.mods) || []) if (m && m.grantTax) { const per = m.grantTax.per; let k = 0; for (const s of this.games) if (!s.eliminated) k += s.bf.filter(o => !o.phasedOut && F.hasSub(o.home || s, o, per)).length; n += m.grantTax.n * k; }   // c5c34c (Whipgrass Entangler: effects.js grant_ability 'tax_eot', attack and block alike)
    for (const s of this.games) if (!s.eliminated) for (const o of s.bf) if (o.attachedTo === a && !o.neutered && !o.phasedOut)
      for (const ab of (o.def.abilities || [])) if (ab && ab.kind === 'static') for (const e of ab.effects || []) if (e && e.op === 'restriction') { const rd = RS.of(e, ab, 'static'); if (rd && rd.form === 'host_tax' && rd.hostTax[what]) n += rd.hostTax.perHand ? rd.hostTax.n * s.you.hand.length : rd.hostTax.n; }
    return n;
  }
  /** T326 (Skyseer's Chariot): the tax on `obj`'s mana abilities seat `g` pays (act_tax locks that reach mana abilities, l.mana). */
  manaActTax(g, obj) {
    let n = 0;
    for (const { l, s, o } of this.locksOn(g)) { if (l.kind !== 'act_tax' || !l.mana || (l.onTurn === 'lock' && this.active !== s)) continue;
      if (l.chosenName && !(obj && o && o.chosenName && obj.def.name === o.chosenName)) continue;
      n += l.n; }
    return n;
  }
  /** T326 (Oppressive Rays; read/cost.js scope 'enchanted_act'): generic mana more to activate any ability of `obj`, mana ones too. */
  hostActTax(obj) {
    let n = 0;
    for (const s of this.games) if (!s.eliminated) for (const o of s.bf) if (o.attachedTo === obj && !o.neutered && !o.phasedOut)
      for (const ab of (o.def.abilities || [])) if (ab && ab.kind === 'static') for (const e of ab.effects || []) if (e && e.op === 'cost_increase' && e.rd && e.rd.scope === 'enchanted_act') n += e.rd.n;
    return n;
  }
  /** e2 (Awesome Presence; read/restriction.js 'blocked_tax'): the mana per blocker to block attacker `a`, and what asks it. */
  blockedTaxOf(a) {
    let n = 0; const srcs = [];
    const RSx = require('./read/restriction');
    const look = (o, who) => { for (const ab of (o.def.abilities || [])) if (ab && ab.kind === 'static') for (const e of ab.effects || []) if (e && e.op === 'restriction') { const rd = RSx.of(e, ab, 'static'); if (rd && rd.form === 'blocked_tax' && rd.who === who) { n += rd.n; srcs.push(o); } } };
    if (!a.neutered) look(a, 'self');
    for (const s of this.games) if (!s.eliminated) for (const o of s.bf) if (o.attachedTo === a && !o.neutered && !o.phasedOut) look(o, o.def.subLc && o.def.subLc.includes('equipment') ? 'equipped' : 'enchanted');
    return { n, srcs };
  }
  /** e2: the defending player pays it for each creature blocking such an attacker (509.1d), or those blockers do not block it. */
  /** t326 (Heat Wave; read/restriction.js block_life_yours): N life for each of `dg`'s blockers not of that colour that block the attacking
   *  player's creatures (509.1d), all paid or none of those block (the AI pays while it keeps more than 10 life). The plan kept. */
  payBlockLifeTax(dg, ag, plan) {
    const ls = this.locksOn(dg).filter(x => x.l.kind === 'block_life_yours' && x.s === ag);
    if (!ls.length || !plan.length) return plan;
    const col = b => colourNow(b);
    const taxed = [...new Set([].concat(...plan.map(p => p[1])))].map(b => ({ b, n: ls.filter(x => !col(b).includes(x.l.notColour)).reduce((s, x) => s + x.l.n, 0) })).filter(x => x.n > 0);
    if (!taxed.length) return plan;
    const total = taxed.reduce((s, x) => s + x.n, 0), name = ls.map(x => x.o.def.name).filter((v, i, xs) => xs.indexOf(v) === i).join(', ');
    const can = dg.you.life >= total && !(this.costBanWhy && this.costBanWhy(dg, 'life')) && !(dg.lifeFrozen && dg.lifeFrozen());
    const want = can && (dg.isHuman && dg.pilot.chooseMay ? !!dg.pilot.chooseMay(dg, null, 'pay ' + total + ' life to block (' + name + ')', { life: total }) : dg.you.life - total > 10);
    if (want) { dg.loseLife(total, { pay: true }); dg.note(`  pay ${total} life to block with ${taxed.map(x => x.b.def.name).join(', ')} (${name})`); return plan; }
    const drop = new Set(taxed.map(x => x.b)); for (const b of drop) dg.note(`  ${b.def.name} does not block: ${name}'s life not paid`);
    let out = plan.map(([a, bl]) => [a, bl.filter(b => !drop.has(b))]).filter(([a, bl]) => bl.length && !this.blockSetWhy(ag, a, bl));
    for (let guard = 0; guard < 20; guard++) { const x = this.blockAllBad(dg, ag, [...new Set([].concat(...out.map(p => p[1])))]); if (!x) break; out = out.map(([a, bl]) => [a, bl.filter(b => b !== x.b)]).filter(([a, bl]) => bl.length && !this.blockSetWhy(ag, a, bl)); }
    return out;
  }
  payBlockedTax(dg, ag, plan) {
    let out = plan;
    for (const [a, bl] of plan) {
      const { n, srcs } = this.blockedTaxOf(a); if (!n || !bl.length) continue;
      const pp = planPayment({ generic: n * bl.length, pips: [] }, dg.you.pool, dg.sourcesFor(null).filter(x => !bl.includes(x.obj)));
      const want = pp && (dg.pilot.payBlockSelfTax ? dg.pilot.payBlockSelfTax(dg, a, n * bl.length) !== false : true);
      const name = srcs.map(o => o.def.name).join(', ');
      if (want) { dg.pay(pp); dg.dirty(); dg.note(`  pay {${n * bl.length}} to block ${a.def.name} (${name})`); continue; }
      dg.note(`  ${bl.map(b => b.def.name).join(', ')} do${bl.length > 1 ? '' : 'es'} not block ${a.def.name}: {${n * bl.length}} not paid (${name})`);
      out = out.filter(p => p[0] !== a);
    }
    if (out === plan) return plan;
    for (let guard = 0; guard < 20; guard++) {
      const x = this.blockAllBad(dg, ag, [...new Set([].concat(...out.map(p => p[1])))]); if (!x) break;
      out = out.map(([a, bl]) => [a, bl.filter(b => b !== x.b)]).filter(([a, bl]) => bl.length && !this.blockSetWhy(ag, a, bl));
    }
    return out;
  }
  /** Pay the attack taxes, attacker by attacker; a creature whose tax cannot be paid stays home. */
  /**
   * P54g: attack caps (read/restriction.js lock attack_cap): "No more than N creatures can attack [you] each combat". `plan`
   * Map(attacker -> the opp entry it attacks). The first cap the declaration breaks, in the card's words, or ''.
   */
  attackCapWhy(g, plan, walkers) {
    const wk = walkers || g.walkerPlan || new Map();   // T179: attacker -> the planeswalker / battle it attacks
    for (const x0 of (this.locked(g, 'attack_cap') || []).concat(this.locked(g, 'one_attacker') || [])) {
      const x = x0.l.kind === 'one_attacker' ? { s: x0.s, o: x0.o, l: { n: 1, all: true } } : x0;
      if (x.l.atSelf) { const k = [...plan.keys()].filter(a => wk.get(a) === x.o).length; if (k > x.l.n) return `no more than ${x.l.n} creature can attack ${x.o.def.name} each combat`; continue; }
      const n = x.l.atYou ? [...plan.values()].filter(p => p && p.game === x.s).length : plan.size;
      if (n > x.l.n) return `no more than ${x.l.n} creature${x.l.n === 1 ? '' : 's'} can attack ${x.l.atYou ? (x.s.name || 'that player') : ''} each combat (${x.o.def.name})`.replace('  ', ' ');
    }
    return '';
  }
  /** P54g: the AI keeps its declaration inside every attack cap: an attacker over a player's cap goes at another player, else stays home (weakest first). */
  capAttackers(g, attackers) {
    const caps = (this.locked(g, 'attack_cap') || []).concat(this.locked(g, 'one_attacker') || []).map(x => x.l.kind === 'one_attacker' ? { s: x.s, o: x.o, l: { n: 1, all: true } } : x);
    if (!caps.length || !attackers.length) return attackers;
    // house playtest A73 (508.1d): under a cap the declaration obeys as many "attacks if able" requirements as it can, so a creature
    // that must attack (Toski, Juggernaut, a goaded one: Game#forceGoaded) is the last to stay home, whatever the pilot chose
    const forced = g._forcedAtk || new Set();
    let out = attackers.slice().sort((a, b) => (forced.has(b) ? 1 : 0) - (forced.has(a) ? 1 : 0) || g.chars(b).power - g.chars(a).power);
    const plan = () => new Map(out.map(o => [o, g.attackPlan && g.attackPlan.get(o)]));
    for (let guard = 0; guard < 40 && this.attackCapWhy(g, plan()); guard++) {
      // T179: too many at a capped planeswalker: the extra one attacks its controller instead
      const ws = caps.find(x => x.l.atSelf && out.filter(a => g.walkerPlan && g.walkerPlan.get(a) === x.o).length > x.l.n);
      if (ws) { const o = out.filter(a => g.walkerPlan.get(a) === ws.o).pop(); g.walkerPlan.delete(o); g.note(`    ${o.def.name} attacks the player instead: no more than ${ws.l.n} creature can attack ${ws.o.def.name}`); continue; }
      const pl = plan(), over = caps.find(x => x.l.atYou && [...pl.values()].filter(p => p && p.game === x.s).length > x.l.n);
      const o = over ? out.filter(a => pl.get(a) && pl.get(a).game === over.s).pop() : out[out.length - 1];
      const alt = over && g.livingOpps().find(q => q.game !== over.s && g.mayAttackAt(o, q) && !caps.some(x => x.l.atYou && x.s === q.game && [...pl.values()].filter(p => p && p.game === q.game).length + 1 > x.l.n));
      if (alt) { g.attackPlan.set(o, alt); if (g.walkerPlan) g.walkerPlan.delete(o); continue; }
      g.note(`    ${o.def.name} does not attack: ${this.attackCapWhy(g, pl)}`);
      out = out.filter(a => a !== o); if (g.attackPlan) g.attackPlan.delete(o); if (g.walkerPlan) g.walkerPlan.delete(o);
    }
    return attackers.filter(o => out.includes(o));
  }
  payAttackTax(g, attackers) {
    const out = [];
    // T326 (Flooded Woodlands, read/restriction.js attack_sac): a land sacrificed per lock for each attacker of its colour, paid as
    // attackers are declared (508.1g/h); one its controller can't or won't pay for does not attack
    // c5c34c (Leviathan, cards.js def.selfAtkSac): "can't attack unless you sacrifice two Islands": its own cost, paid as it is declared
    { const kept = [];
      for (const a of attackers) { const sa = !a.neutered && a.def.selfAtkSac; if (!sa) { kept.push(a); continue; }
        // (e3e415 Floodtide Serpent: sa.act 'return', sa.type: a permanent of that card type, returned to its owner's hand)
        const ls = g.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && (o.home || g) === g && o !== a && (sa.sub === 'land' ? g.isLandObj(o) : sa.type ? (sa.sub === 'creature' ? g.isCreature(o) : o.def.types.has(sa.sub)) : F.hasSub(g, o, sa.sub)) && (sa.act !== 'tap' || (!o.tapped && !attackers.includes(o))));
        // (e3e415 Hollow Warrior: sa.act 'tap', an untapped creature of yours that is not attacking)
        const verb = sa.act === 'return' ? 'return' : sa.act === 'tap' ? 'tap' : 'sacrifice';
        const pay = ls.length >= sa.n && (!g.isHuman || !g.pilot.chooseMay || g.pilot.chooseMay(g, `${verb} ${sa.n} ${sa.sub}s for ${a.def.name} to attack`, a) !== false);
        if (!pay) { g.note(`  ${a.def.name} does not attack: ${sa.n} ${sa.sub}s not ${verb === 'return' ? 'returned' : verb === 'tap' ? 'tapped' : 'sacrificed'}`); if (g.attackPlan) g.attackPlan.delete(a); if (g.walkerPlan) g.walkerPlan.delete(a); continue; }
        const picks = (g.pilot.chooseSacrifice(g, ls, sa.n, a) || []).filter(o => ls.includes(o)).slice(0, sa.n); for (const o of ls) { if (picks.length >= sa.n) break; if (!picks.includes(o)) picks.push(o); }
        g.note(`  ${verb} ${picks.map(o => o.def.name).join(', ')} for ${a.def.name} to attack`); for (const o of picks) { if (verb === 'return') g.move(o, 'hand'); else if (verb === 'tap') { o.tapped = true; g.tappedNow(o); } else g.sacrifice(o); }
        kept.push(a); }
      attackers = kept; }
    const sacLs = this.locksOn(g).filter(x => x.l.kind === 'attack_sac');
    if (sacLs.length) {
      const kept = [];
      for (const a of attackers) {
        const cs = ((a.home || g).chars(a).colors || a.def.colors || []), n = sacLs.filter(x => cs.includes(x.l.colour)).length;
        if (!n) { kept.push(a); continue; }
        const lands = g.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && o.def.isLand && (o.home || g) === g);
        const pay = lands.length >= n && (g.isHuman ? (g.pilot.chooseMay ? g.pilot.chooseMay(g, `sacrifice ${n} land${n > 1 ? 's' : ''} for ${a.def.name} to attack`, a) !== false : true) : (g.pilot.payAttackSac ? g.pilot.payAttackSac(g, a, n, lands) : false));
        if (!pay) { g.note(`  ${a.def.name} does not attack: ${n} land${n > 1 ? 's' : ''} not sacrificed`); if (g.attackPlan) g.attackPlan.delete(a); if (g.walkerPlan) g.walkerPlan.delete(a); continue; }
        const picks = (g.pilot.chooseSacrifice(g, lands, n, a) || []).filter(o => lands.includes(o)).slice(0, n); for (const o of lands) { if (picks.length >= n) break; if (!picks.includes(o)) picks.push(o); }
        g.note(`  sacrifice ${picks.map(o => o.def.name).join(', ')} for ${a.def.name} to attack`); for (const o of picks) g.sacrifice(o);
        kept.push(a);
      }
      attackers = kept;
    }
    for (const a of attackers) {
      // T113: a creature attacking a battle is not attacking its protector (a tax on attacking a player does not apply)
      const w = g.walkerPlan && g.walkerPlan.get(a), p = g.attackPlan && g.attackPlan.get(a), n = p && !(w && w.def.types.has('battle')) ? this.attackTax(g, p.game, !!w, a) : 0;   // (e2: !!w, a planeswalker-only tax, Onakke Oathkeeper)
      // T155: the creature's own "can't attack unless you pay {N} [for each +1/+1 counter on it]" (read/restriction.js selfTaxOf)
      const self = p ? RS.selfTaxOf(a.def, 'atk', a) + this.hostTaxOf(a, 'atk') : 0;   // (T326: an Aura's on it too, Oppressive Rays)
      if (!n && !self) { out.push(a); continue; }
      const srcs = g.sourcesFor(null).filter(x => x.obj !== a), withSelf = c => c && self ? Object.assign({}, c, { generic: (c.generic || 0) + self }) : c;
      const cost = withSelf(n ? g.phyChoice(this.attackTaxCost(g, p.game, !!w, a), a, c => planPayment(withSelf(c), g.you.pool, srcs)) : { generic: 0, pips: [] });
      const lifeTax = n ? this.attackTaxLife(g, p.game) : 0;   // e2 (Sivitri): life, payable only with that much (119.4)
      if (lifeTax && cost) { cost.life = (cost.life || 0) + lifeTax; if (g.you.life < cost.life || g.lifeFrozen()) { g.note(`  ${a.def.name} does not attack: ${cost.life} life not paid`); g.attackPlan.delete(a); if (g.walkerPlan) g.walkerPlan.delete(a); continue; } }
      const plan = cost && planPayment(cost, g.you.pool, srcs);
      if (!plan) { if (self) g.note(`  ${a.def.name} does not attack: {${self}} not paid (its own rule)`); g.attackPlan.delete(a); if (g.walkerPlan) g.walkerPlan.delete(a); continue; }
      g.pay(plan);
      if (cost.life) g.loseLife(cost.life, { pay: true });
      g.note(`  pay ${cost.generic ? '{' + cost.generic + '}' : ''}${cost.pips.map(c => '{' + c + '}').join('')}${cost.life ? ' and ' + cost.life + ' life' : ''} for ${a.def.name} to attack ${p.game.name}`);
      out.push(a);
    }
    return out;
  }
  /** Continuous effects of the other seats that reach `g`'s permanents ("all creatures have haste"). */
  crossEffects(g) {
    if (!this._cx || this._cx.epoch !== this.epoch) this._cx = { epoch: this.epoch, by: new Map() };
    let out = this._cx.by.get(g);
    if (out) return out;
    out = [];
    for (const s of this.games) { if (s === g || s.eliminated) continue; for (const ce of s.continuous()) if (ce.cross) out.push({ sg: s, ce }); }
    this._cx.by.set(g, out);
    return out;
  }

  // ── the stack and priority ─────────────────────────────────────────────────
  // Spells, activated abilities and triggered abilities wait on one shared stack. Whenever a
  // player would get priority: state-based actions are checked, new triggers go on the stack
  // (active player's first, then in turn order, so the active player's resolve last), and
  // priority passes around the table starting with whoever last acted — or the active player
  // after something resolves. A player who acts gets priority again. When everyone passes in a
  // row the top of the stack resolves; with an empty stack the step ends.
  // (T326, Aeon Engine: turn order runs the other way once reversed, this.dir -1 (effects.js 'reverse_turns'); APNAP and "the next
  // player" follow it (101.4); left and right do not change)
  nextLiving(g) { const n = this.games.length, d = this.dir || 1; for (let k = 1; k < n; k++) { const v = this.games[(((g.seat + d * k) % n) + n) % n]; if (!v.eliminated) return v; } return null; }
  orderFrom(g) { const n = this.games.length, s = g ? g.seat : 0, d = this.dir || 1, out = []; for (let k = 0; k < n; k++) { const v = this.games[(((s + d * k) % n) + n) % n]; if (!v.eliminated) out.push(v); } return out; }
  push(item) { this.stack.push(item); this.holder = item.g; this._lastQ = null; this.stackPut(item); }   // (_lastQ: loopShortcut's cause of the next triggers: a spell or ability put on the stack is no trigger)
  /** T326 (Grip of Chaos; read/trigger_stack_put.js): a spell or ability was put onto the stack, its targets chosen: every living
   *  seat hears stack_put (controller 'you' for the item's own seat). Only while some permanent listens for it (none: no cost). */
  stackPut(item) {
    if (!item || !item.g || !this.games.some(h => !h.eliminated && h.bf.some(o => (o.def.triggers || []).some(r => r.a && r.a.trigger && r.a.trigger.event === 'stack_put')))) return;
    for (const h of this.games) if (!h.eliminated) h.emit('stack_put', { item, obj: item.obj || item.src || null, controller: h === item.g ? 'you' : 'opp' });
  }
  /** State-based actions everywhere, then pending triggers onto the stack in turn order from the active player. */
  collect() {
    for (let pass = 0; pass < 20 && !this.over; pass++) {
      this.lossesOnce(() => { this.sbaAll(true); this.stateLosses(); });   // each its own loss (704.5a, 704.5c): "don't lose for having 0 or less life" stops only the first
      this.crossDirty = false;
      let any = false;
      for (const g of this.orderFrom(this.active)) {
        if (g.queue.length > 1 && g.pilot.orderTriggers) g.pilot.orderTriggers(g, g.queue);      // live play: the person orders their own triggers
        while (g.queue.length && !this.over) {
          const q = g.queue.shift();
          if (q && q._cause === undefined) q._cause = this._lastQ || null;
          if (++this.triggers > MAX_TRIGGERS) { for (const x of this.games) x.queue.length = 0; const again = this.loopCapTurn === this.turnId(); this.loopCapTurn = this.turnId(); /* (tw: pilot.mainPhase stops this turn: a15 game 165, Pitiless Plunderer's 0/0 Treasures, re-run by each Kibo activation; the loop starting again the same turn is one no player can stop: a draw, 104.4b) */ if (again) { this.drawGame('a loop of mandatory actions that never ends (104.4b)'); break; } g.skip('(kernel)', 'trigger cap reached — possible infinite loop'); this.note('  (stopped: more than ' + MAX_TRIGGERS + ' triggers without a pause — a loop the sim does not resolve)'); break; }
          const ctx = g._triggerCtx(q);
          if (!ctx) continue;
          // 704.3 / 117.5: the life a loop's shortcut takes is checked before anyone gets priority again: one more pass, its state-based
          // actions first (mix980 g001: a player at 0 life cast Gift of Growth after Exquisite Blood and Marauding Blight-Priest's loop)
          if (this.loopShortcut(g, q)) { any = true; break; }
          // 603.3d: a triggered ability that needs a target and has no legal one is removed from the stack (P36)
          { const ew = q.src && q.src.etbWant && q.rec.a.trigger && q.rec.a.trigger.event === 'etb' ? q.src.etbWant : null; if (ew) q.src.etbWant = null;
            const w0 = g.wantTarget; if (ew && ew.zone === 'battlefield') g.wantTarget = ew;
            try { effects.announce(g, q.rec.a.effects, ctx); } finally { if (ew) g.wantTarget = w0; } }
          // (only when nothing was chosen: the announce step is the judge of what it could pick)
          if (!(ctx.picked && [...ctx.picked.values()].some(xs => xs && xs.length)) && !(ctx.tpPick && ctx.tpPick.size) && !(ctx.anyPick && ctx.anyPick.size) && !ctx.aim && g.targetsAvailable && !g.targetsAvailable(q.rec.a.effects || [], q.src)) { g.note(`    ${q.src.def.name}'s trigger has no legal target: removed from the stack`); continue; }
          g.becameTargets(g.aimedBy(ctx), null, ctx);
          this.stack.push({ kind: 'ability', trigger: true, q, g, src: q.src, label: q.src.def.name, effs: q.rec.a.effects || [], ctx, resolve: () => g._resolveTrigger(q, ctx) });
          this.stackPut(this.stack[this.stack.length - 1]);   // (T326 Grip of Chaos)
          any = true;
        }
      }
      if (!any) break;
    }
  }
  /**
   * Triggers that set each other off with no end (Sanguine Bond and Exquisite Blood): when the same short cycle of
   * triggers has come round six times in a row, each trigger of it set off by the resolution of one of the cycle's own
   * (a row of triggers from one event, eight Snakes under Impact Tremors, is a fixed number and is not a loop), and every
   * lap took life from an opponent while the controller lost none, the loop is a kill of the opponents it reaches —
   * taken as a player would ("I repeat this"), not run trigger by trigger. (House playtest 23 Dec, A10: the cause was
   * never checked, and a loop that reached one opponent took out all of them.)
   */
  loopShortcut(g, q) {
    const sig = (this._loop = this._loop || []);
    sig.push({ k: g.seat + ':' + q.src.id + ':' + q.rec.idx, lives: new Map(g.livingOpps().map(p => [p, Math.max(0, p.life)])), me: g.you.life, g, q, cause: q._cause || null });
    if (sig.length > 64) sig.splice(0, sig.length - 64);
    for (let p = 1; p <= 4; p++) {
      const laps = 6, w = p * laps;
      if (sig.length < w) break;
      const tail = sig.slice(-w);
      if (tail.some(x => x.g !== g)) continue;
      let periodic = true;
      for (let i = p; i < w; i++) if (tail[i].k !== tail[i - p].k) { periodic = false; break; }
      if (!periodic) continue;
      // each trigger came from the resolution of one of the lap before it: the cycle feeds itself
      let fed = true;
      for (let i = p; i < w; i++) { const c = tail[i].cause; if (!c || !tail.slice(i - p, i).some(x => x.q === c)) { fed = false; break; } }
      if (!fed) continue;
      let held = true;
      for (let l = 1; l < laps; l++) if (tail[l * p].me < tail[(l - 1) * p].me) { held = false; break; }
      if (!held) continue;
      // the opponents whose life fell on every lap
      const hit = g.livingOpps().filter(o => { for (let l = 1; l < laps; l++) { const a = tail[(l - 1) * p].lives.get(o), b = tail[l * p].lives.get(o); if (a === undefined || b === undefined || !(b < a)) return false; } return true; });
      if (!hit.length) continue;
      const names = [...new Set(tail.slice(0, p).map(x => x.k))].map(k => { const id = +k.split(':')[1]; const o = g.bf.find(b => b.id === id); return o ? o.def.name : '?'; });
      // Live play: the person's own loop is theirs to shortcut (or to keep resolving one trigger at a time).
      if (g.pilot.confirmLoop) {
        const lk = names.join('|');
        if (this._loopDeclined === lk) return false;
        if (!g.pilot.confirmLoop(g, names)) { this._loopDeclined = lk; return false; }
      }
      const all = hit.length === g.livingOpps().length;
      this.note(`[${this.games.indexOf(g) + 1}] loop: ${names.join(' and ')} trigger each other with no end — repeated until ${all ? 'each opponent is' : hit.map(o => o.game ? o.game.name : 'that opponent').join(' and ') + (hit.length > 1 ? ' are' : ' is')} out`);
      if (all) g.comboKill = { name: names.join(' + '), by: 'loop' };
      for (const p2 of hit) g.loseLifeOpp(p2, Math.max(0, p2.life));
      if (all) { for (const x of this.games) x.queue.length = 0; this.stack.length = 0; }
      this._loop = [];
      return all;   // (some opponent is still in: this trigger goes on the stack as usual, and the loop goes on at them)
    }
    return false;
  }
  /** Run the stack until it is empty and every player has passed. */
  run() {
    if (this.running || this.over) return;
    this.running = true; this.triggers = 0; this._loop = [];
    let actions = 0;
    try {
      for (let guard = 0; guard < 200000 && !this.over; guard++) {
        this.collect();
        if (this.over) break;
        let acted = false;
        for (const v of this.orderFrom(this.holder && !this.holder.eliminated ? this.holder : this.active)) {
          if (actions >= ((this.liveCaps && this.liveCaps.actions) || 60) || !v.pilot.respond) continue;
          const act = v.pilot.respond(v, { stack: this.stack, top: this.stack[this.stack.length - 1] || null, active: this.active, step: this.step, fights: this.fights });
          if (!act) continue;                                // passes priority
          // 307.1 / 304.1 / 702.8a: a priority response is a cast at instant speed; a sorcery-speed spell (not an instant,
          // no flash, no permission like Vedalken Orrery) only in its controller's own main phase with an empty stack. (The
          // person's choices come checked by live/legal.js, as info.liveAct: cycling a sorcery card is not a cast.)
          if (!act.rec && !(act.info && act.info.liveAct) && act.obj && act.obj.def && !(act.obj.def.types.has('instant') || RKW.hasFlash(act.obj.def) || (v.flashOk && v.flashOk(act.obj.def, act.obj, false, act.info && act.info.mode)) || v.sorceryOk())) {
            continue;
          }
          actions++;
          const top = this.stack[this.stack.length - 1];
          v.note(top ? `responds to ${top.g === v ? 'their own' : top.g.name + "'s"} ${top.kind === 'spell' ? top.obj.def.name : top.label + (top.trigger ? ' trigger' : ' ability')}:`
            : this.step === 'attackers' ? `after ${this.active.name} declares attackers:` : this.step === 'blockers' ? 'after blockers are declared:' : this.step === 'end' ? `at the end of ${this.active === v ? 'their own' : this.active.name + "'s"} turn:` : 'at instant speed:');
          if (act.etbWant && act.obj) act.obj.etbWant = act.etbWant;   // (pilot instantAction: what its enters-trigger is aimed at)
          if (act.rec && act.hand) v.activateFromHand(act.obj, act.rec, act.info); else if (act.rec) v.activate(act.obj, act.rec, act.info); else v.cast(act.obj, act.info, { target: act.target || null, aim: act.aim || null });
          this.holder = v; acted = true;
          break;
        }
        if (acted) continue;
        if (!this.stack.length) break;
        if (effects.stackActs(this, this.stack[this.stack.length - 1])) { this.holder = null; continue; }   // e3e415 (Lightning Storm): its on-the-stack ability, then priority again
        const item = this.stack.pop();
        const was = this.resolving; this.resolving = item;   // P31f: what is resolving (Game#shuffle: "a spell or ability causes")
        this.resolveOpen = (this.resolveOpen || 0) + 1;      // 704.3: no state-based actions while it resolves (Game#sba, settle wait)
        try { item.resolve(); } finally { this.resolving = was; this.resolveOpen--; this._lastQ = (item.trigger && item.q) || null; }   // (the trigger that just resolved: what the triggers found next came from, loopShortcut)
        // "End the turn" (723.1, OPS.skip_step 'end_turn'): out of the turn's steps to its cleanup (Game#yourTurn catches it)
        if (this.endTurnReq && !this.resolveOpen) {
          const r = this.endTurnReq; this.endTurnReq = null; const err = Object.assign(new Error('end the turn'), { endTurn: r, item });
          if (this.inTurn) throw err;
          // no Game#yourTurn running (a cast outside the turn loop, as part tests do): end it here, nothing to unwind
          (this.active || r.by)._endTheTurn(err); break;
        }
        // T326 "End the combat phase" (OPS.skip_step 'end_combat'): out of the combat phase (Game#_turnSteps catches it)
        if (this.endCombatReq && !this.resolveOpen) {
          const r = this.endCombatReq; this.endCombatReq = null; const err = Object.assign(new Error('end the combat phase'), { endCombat: r, item });
          if (this.inTurn && this.active && this.active.combat) throw err;
          (this.active || r.by)._endTheCombat(err); break;
        }
        if (!this.resolveOpen && this.sbaWanted) { this.sbaWanted = false; this.sbaAll(true); this.settle(); }
        this.holder = null;                                  // the active player gets priority next
      }
    } finally { this.running = false; this.holder = null; }
  }
  /** "Can't be countered", on the card itself or granted by its controller's permanents (Destiny Spinner). */
  uncounterable(item, bySpell) {
    // T99: "Spells and abilities can't be countered." (Spider-Punk): any player's permanent, any spell or ability
    for (const h of this.games) if (!h.eliminated && h.bf.some(o => !o.neutered && !o.faceDown && RS.rdr(o.def).allUncounterable)) return true;
    // the rest is about spells: a stack item of another kind (an ability) stops here; a spell item may come without a kind
    // (callers asking about a card: { obj, g }), so only a kind that is not 'spell' is an ability
    if ((item.kind && item.kind !== 'spell') || !item.obj) return false;
    const d = item.obj.def;
    // T36: "Spells you control can't be countered by blue or black spells this turn" (Autumn's Veil): only a spell of those colours
    { const u = item.g.uncounterableBy; if (u && u.key === this.turnId() && bySpell && bySpell.def && (bySpell.def.colors || []).some(c => u.colours.includes(c))) return true; }
    if (item.obj.uncounterable || (item.g.uncounterableKey && item.g.uncounterableKey === this.turnId())) return true;   // a v7 one-shot cant_be_countered
    if (RS.rdr(d).uncounterable) return true;
    // T326: "Hellbent — If you have no cards in hand, this spell can't be countered …" (Demonfire): its condition as the counter tries it
    { const c = RS.rdr(d).uncounterableIf; if (c) { let ok = null; try { ok = F.condition(item.g, { text: c }, { src: item.obj }); } catch (_) { ok = null; } if (ok === true) return true; } }
    for (const o of item.g.bf) {
      const ts = RS.rdr(o.def).spellsUncounterable;
      if (!ts || ts.unread || o.neutered || o.faceDown) continue;
      if (uncFits(ts, d, item)) return true;
    }
    // "Creature spells can't be countered" (Leyline of Lifeforce): any player's permanent, any player's spell (P44).
    for (const h of this.games) {
      if (h.eliminated) continue;
      for (const o of h.bf) {
        const ts = RS.rdr(o.def).spellsUncounterableAll;
        if (!ts || ts.unread || o.neutered || o.faceDown) continue;
        if (uncFits(ts, d, item)) return true;
      }
    }
    return false;
  }
  /** Counter a spell on the stack. Returns false if it cannot be countered. */
  /** A player discarded this turn ("if an opponent discarded a card this turn"). */
  markDiscard(g) { const k = this.turnId(); if (this.discardKey !== k) { this.discardKey = k; this.discarders = new Set(); } this.discarders.add(g.seat); }
  discardedThisTurn(g, other) { const k = this.turnId(); return this.discardKey === k && [...this.discarders].some(s => !other || s !== g.seat); }
  /**
   * Counter a spell on the stack (701.6): it leaves the stack for its owner's graveyard, or where the counter's words send
   * it (`opts.dest`: exile, hand, top / bottom of the library, 'choice' = top or bottom, the counter's controller chooses).
   * A commander goes there first; its owner may then move it to the command zone (903.9a/b: Game#move commanderChoice).
   * `opts.notCounter`: an exile filed as a counter (Mindbreak Trap) — "can't be countered" does not stop it, no counter
   * event. A copy just ceases to exist (707.10a). Returns false if it cannot be countered.
   */
  counter(item, by, opts) {
    const i = this.stack.indexOf(item);
    if (i < 0 || item.kind !== 'spell') return false;
    const g = item.g, obj = item.obj, nc = !!(opts && opts.notCounter);
    if (!nc && this.uncounterable(item, opts && opts.bySpell)) { (by || g).note(`    ${obj.def.name} can't be countered`); return false; }
    this.stack.splice(i, 1);
    // T326 (Guile: "If a spell or ability you control would counter a spell, instead exile that spell and you may play that card without
    // paying its mana cost"; read/replacement.js counterExilePlay): the counter's controller's permanent; not countered (no counter
    // event), exiled, then that player may cast it free (another player's card through a stand-in, Game#borrow)
    const gu = by && !nc && by.bf.find(o => !o.neutered && !o.faceDown && o.def.rdReps && o.def.rdReps.counterExilePlay);
    if (gu) {
      g.note(`    ${obj.def.name} is exiled instead of countered (${gu.def.name})`);
      if (item.copy) return true;                                 // a copy just ceases to exist
      g.move(obj, 'exile');
      if (obj.zone !== 'exile' || obj.def.isLand) return true;
      // (twin-a1 a723 g22, Guile beside our own Grandmother Goby, "Whenever you cast a noncreature spell, counter that spell": Gifts
      // Ungiven exiled, cast free, countered again, without end, out of memory): the AI plays a card this way once a turn; the same card
      // back here again the same turn stays in exile (the play is optional, 608.2d)
      const tk = this.turnId(), nm = obj.def.name;
      if (!by.isHuman) { if (!by.guileSeen || by.guileSeen.key !== tk) by.guileSeen = { key: tk, names: new Set() };
        if (by.guileSeen.names.has(nm)) { g.note(`    ${by.name} does not play ${nm} again (${gu.def.name})`); return true; } }
      const may = by.pilot.mayCast ? by.pilot.mayCast(by, obj, 'free') : by.pilot.priority(by, obj) > 0;
      if (!may) return true;
      if (!by.isHuman) by.guileSeen.names.add(nm);
      const p = by === g ? obj : by.borrow(g, obj, 'quiet');
      if (p && !(effects.castFreeNow(by, [p], 1, { force: true }) > 0) && p !== obj && p.zone === 'exile' && p.stolen) {
        const j = by.you.exile.indexOf(p); if (j >= 0) by.you.exile.splice(j, 1); p.zone = 'gone';
        if (!g.you.exile.includes(obj)) { obj.zone = 'exile'; g.you.exile.push(obj); } by.dirty(); g.dirty();
      }
      return true;
    }
    g.note(`    ${obj.def.name} is ${nc ? 'exiled' : 'countered'}`);
    if (by && !nc) by._emit('countered_spell', { obj, controller: 'you' });
    if (!nc && !item.copy) g._emit('my_spell_countered', { obj, controller: 'you' });   // c5 (Multani's Presence): the caster hears its own spell countered
    // trip3 (Summoning Trap): "if a creature spell you cast this turn was countered by a spell or ability an opponent controlled": noted
    // on the caster, this turn (filter.js turn 'opp_countered_cr')
    if (by && !nc && by !== g && !item.copy && obj.def && obj.def.isCreature) g.oppCounteredCrKey = this.turnId();
    if (item.copy) return true;                                   // a copy just ceases to exist
    const dest = (opts && opts.dest) || 'graveyard';
    // T326 (Desertion): "put that card onto the battlefield under your control instead": the counterspell's controller's, a
    // permanent card only (a copy is gone above); another player's card comes over as Game#borrow's stand-in
    if (dest === 'bf_you' && by && obj.def.isPermanent) {
      if (by === g) g.move(obj, 'battlefield'); else { const p = by.borrow(g, obj, 'quiet'); if (p) by.move(p, 'battlefield'); }
      g.note(`    ${obj.def.name} enters the battlefield under ${by.name}'s control instead`);
      return true;
    }
    let to = dest === 'bf_you' ? 'graveyard' : dest, bottom = false;
    if (dest === 'top' || dest === 'bottom' || dest === 'choice') { to = 'library'; bottom = dest === 'bottom' || (dest === 'choice' && !(by && by.pilot.tuckOnTop ? by.pilot.tuckOnTop(by, obj, g) : by === g)); }
    // a commander: to the graveyard first, its owner then chooses (903.9a, commanderChoice); to exile, a hand or a library its
    // owner may put it into the command zone instead (903.9a/b: Game#move, commanderInstead)
    g.move(obj, to, to === 'graveyard' ? { commanderChoice: true, bottom } : { bottom });
    if (to !== 'graveyard') g.note(`    ${obj.def.name} goes to ${to === 'library' ? (bottom ? 'the bottom of ' : 'the top of ') + "its owner's library" : to === 'hand' ? "its owner's hand" : 'exile'} instead${obj.zone === 'command' ? ' (its owner puts it into the command zone)' : ''}`);
    return true;
  }

  // ── combat ─────────────────────────────────────────────────────────────────
  /**
   * Day and night: once a daybound permanent appears it is day. As a turn begins, day becomes night if
   * the previous turn's player cast no spells that turn, and night becomes day if they cast two or more.
   * Daybound permanents are their front faces by day, nightbound ones their back faces by night.
   */
  dayNightStep(prev) {
    // Spells cast last turn, by anyone ("if no spells were cast last turn"): nobody's count is reset yet.
    if (prev) this.lastTurnSpells = this.games.reduce((n, g) => n + (g.eliminated ? 0 : g.you.spellsThisTurn || 0), 0);
    if (prev) this.lastTurnMax = this.games.reduce((n, g) => Math.max(n, g.eliminated ? 0 : g.you.spellsThisTurn || 0), 0);     // "if a player cast two or more spells last turn" (P29)
    // Goad "until your next turn" ends as the goading player's turn begins.
    if (!this.dayNight || !prev) return;
    const n = prev.you.spellsThisTurn || 0;
    if (this.dayNight === 'day' && n === 0) this.setDayNight('night');
    else if (this.dayNight === 'night' && n >= 2) this.setDayNight('day');
  }
  setDayNight(x) {
    if (this.dayNight === x) return;
    const was = this.dayNight;
    this.dayNight = x;
    this.note(`  it becomes ${x}`);
    if (was) for (const g of this.games) if (!g.eliminated) { g.emit('daynight', { to: x }); g.flush(); }
    for (const g of this.games) for (const o of g.bf.slice()) {
      const kw = o.def.keywords;
      if (x === 'night' && kw.has('daybound') && RKW.kw(o.def, 'daybound') && o.def.backDef && !o.frontDef) g.transform(o);
      else if (x === 'day' && kw.has('nightbound') && RKW.kw(o.def, 'nightbound') && o.frontDef) g.transform(o);
    }
  }
  canBlock(dg, blocker, ag, attacker) {
    if (!dg.blockReady(blocker) || !dg.isCreature(blocker) || blocker.zone !== 'battlefield') return false;
    if (blocker.def.mv % 2 === 0 && this.locked(dg, 'no_even_block')) return false;
    if (this.noBlockAll(dg, blocker)) return false;                 // T150: "Black creatures can't block" (Razorjaw Oni)
    if (this.noBlockYours(dg, blocker, ag)) return false;          // P54i: "Creatures with flying can't block creatures you control"
    { const pb = this.locked(dg, 'power_block'); if (pb && pb.some(x => x.s === ag && !x.o.neutered && !x.o.phasedOut && dg.chars(blocker).power < x.s.chars(x.o).power)) return false; }
    const a = ag.chars(attacker).keywords, b = dg.chars(blocker).keywords;
    if (UNBLOCKABLE.some(k => a.has(k))) return false;
    if (b.has('decayed')) return false;                         // decayed: can't block
    if (b.has('unleash') && ((blocker.counters || {})['+1/+1'] || 0) > 0) return false;   // unleash (702.98b)
    if (b.has('cant_block')) return false;                      // a v7 restriction (rules.js restrictionKeywords)
    if (blocker.pacified) return false;
    if (attacker.river && attacker.river.key === this.turnId() && attacker.river.h === dg && !dg.hasKw(blocker, 'flying') && !attacker.river.ok.has(blocker)) return false;   // e3e415 (Raging River): only flying and the chosen pile
    if (this.sectorBlock != null && this.sectorBlock === this.turnId() && dg.sectorOf(blocker) !== ag.sectorOf(attacker)) return false;   // c5 (Space Beleren +1)
    if (blocker.suspected) return false;                                   // suspected: menace, and can't block
    if ((blocker.coward || F.hasSub(dg, blocker, 'coward')) && F.hasSub(ag, attacker, 'warrior') && ag.bf.some(o => RS.rdr(o.def).cowards)) return false;
    if (protectedFrom(ag, attacker, blocker)) return false;
    if ((attacker.mods || []).some(m => m.noBlockColor && (blocker.def.colors || []).includes(m.noBlockColor))) return false;
    if ((attacker.mods || []).some(m => m.noBlockBy && m.noBlockBy === dg)) return false;   // T175: The Black Gate's chosen player   // Skrelv: "can't be blocked by creatures of that color"
    if (ag.ringBearer === attacker && ag.ringLevel >= 1 && dg.chars(blocker).power > ag.chars(attacker).power) return false;   // the Ring, level 1
    if (RS.rdr(blocker.def).cantBlockSelf) return false;
    if (this.cardBlockWhy(dg, blocker, ag, attacker)) return false;          // the cards' own blocking rules (P44b)
    if (RS.rdr(attacker.def).unblockableSelf) return false;   // (a leveler's is a level-gated keyword, k7e.js)
    if (a.has('blocked_only_by_black') && !(blocker.def.colors || []).includes('B')) return false;           // "can't be blocked except by black creatures" (Zulaport Enforcer)
    // "can't be blocked by creatures with power 2 or less / except by Walls / by creatures with flying …" (read/restriction.js blockLimit)
    for (const k of a) if (k.startsWith('blim:')) {
      const { rule, n } = RS.blimOf(k), bp = dg.chars(blocker).power;
      if (rule === 'power_le' && bp <= n) return false;
      if (rule === 'power_ge' && bp >= n) return false;
      if (rule === 'greater_power' && bp > ag.chars(attacker).power) return false;
      if (rule === 'atk_owner' && dg !== ((attacker.stolen && attacker.stolen.from) || ag.ownerOf(attacker))) return false;   // T326: it can be blocked only while it attacks its owner or its owner's permanent
      if (rule === 'except_haste' && !b.has('haste')) return false;
      if (rule === 'except_walls' && !F.hasSub(dg, blocker, 'wall')) return false;
      if (rule === 'except_flying' && !b.has('flying')) return false;
      if (rule === 'no_flying' && b.has('flying')) return false;
      if (rule === 'no_walls' && F.hasSub(dg, blocker, 'wall')) return false;
      if (rule === 'no_colour' && (blocker.def.colors || []).includes(n)) return false;
      if (rule === 'no_artifact' && (dg.isArtifact ? dg.isArtifact(blocker) : blocker.def.types.has('artifact'))) return false;
      if (rule === 'only' || rule === 'no') {   // P54g: a blocker filter (read/restriction.js blockerSpec)
        const fit = RS.blimFits(n, (k, v) => k === 'sub' ? F.hasSub(dg, blocker, v) : k === 'kw' ? b.has(v) : k === 'col' ? colourNow(blocker).includes(String(v).toUpperCase())
          : k === 'sup' ? (v === 'legendary' ? !!blocker.def.isLegendary : !!(blocker.def.supertypes && blocker.def.supertypes.has(v))) : k === 'type' ? (dg.isArtifact ? dg.isArtifact(blocker) : blocker.def.types.has(v))
          : k === 'token' ? !!blocker.isToken : k === 'monarch' ? !!dg.you.monarch : k === 'abil' ? F.hasAbilities(dg, blocker) : k === 'mono' ? colourNow(blocker).filter(c => 'WUBRG'.includes(c)).length === 1 : false);
        if (rule === 'only' ? !fit : fit) return false;
      }
    }
    // "This creature can't be blocked by creatures with power N or less" (Elegant Edgecrafters, Rust-Shield Rampager): printed on the attacker.
    { const n = attacker.neutered ? null : RS.rdr(attacker.def).blockedPowerLe; if (n != null && dg.chars(blocker).power <= n) return false; }
    if (blocker.noBlockOf && blocker.noBlockOf.key === this.turnId() && blocker.noBlockOf.objs.includes(attacker)) return false;   // c5c34c (Fearsome Temper: effects.js cant_block_src)
    if (a.has('flying') && !b.has('flying') && !b.has('reach') && !(blocker.def.reachVs && F.hasSub(ag, attacker, blocker.def.reachVs))) return false;   // (c5c34c Dragon Hunter: def.reachVs)
    // "This creature can block only creatures with flying." (Departed Soulkeeper, Cloud Sprite)
    if (!a.has('flying') && RS.rdr(blocker.def).blockOnlyFliers) return false;
    if (!a.has('flying') && this.onlyFliersWhy(dg, blocker)) return false;   // T49: Dense Canopy / Chaosphere, Stratus Walk's host
    // Sidar Kondo: "Creatures your opponents control without flying or reach can't block creatures with power 2 or less."
    if (!b.has('flying') && !b.has('reach') && ag.chars(attacker).power <= 2 && ag._rdFlag('sidar')) return false;
    if (a.has('horsemanship') && !b.has('horsemanship')) return false;           // 702.31b
    // Landwalk (islandwalk, desertwalk…), fear, intimidate, skulk, shadow.
    // nonbasic / snow / legendary landwalk (702.14c): a land of that kind (Trailblazer's Boots, Barbarian Guides, Livonya Silone)
    // P52: each landwalk read by read/keyword.js (walksOf: the named ones, and the data's umbrella 'landwalk' from the card's own items)
    if (!this.walkIgnored(dg, blocker) && RKW.walkBlocked(dg, attacker.def, a, this.walkOk(dg))) return false;
    const bc = colourNow(blocker), isArt = dg.isArtifact ? dg.isArtifact(blocker) : blocker.def.types.has('artifact');
    if (a.has('fear') && !isArt && !bc.includes('B')) return false;                          // 702.36b
    if (a.has('intimidate') && !isArt && !bc.some(x => colourNow(attacker).includes(x))) return false;   // 702.13b
    if (a.has('skulk') && dg.chars(blocker).power > ag.chars(attacker).power) return false;
    if (a.has('shadow') !== b.has('shadow') && !(a.has('shadow') && !blocker.neutered && RS.rdr(blocker.def).blockShadow)) return false;   // (c5 Aetherflame Wall: blocks shadow as though it had none)
    return true;
  }
  /** P54j: the landwalks dg's blockers may ignore (lock walk_ok: Undertow, Staff of the Ages): a test on a walk's name, or null. */
  /** e3e415 (Street Savvy): "Enchanted creature … can block creatures with landwalk abilities as though they didn't have those abilities": an Aura on `b` says so. */
  walkIgnored(dg, b) { return !!b && dg.bf.some(x => x.attachedTo === b && x.zone === 'battlefield' && !x.phasedOut && !x.neutered && x.def.isAura && /\benchanted creature\b[^.]*\bcan block creatures with landwalk abilities as though they didn'?t have those abilities\b/i.test(String(x.def.text || ''))); }
  walkOk(dg) { const ls = this.locked(dg, 'walk_ok'); if (!ls) return null; const ws = new Set(ls.flatMap(x => x.l.walks || [])); return name => ws.has('*') || ws.has(name); }
  /** Why `blocker` (dg's) can't block `attacker` (ag's), for the person: ' (the plain reason)' or ''. */
  /** P54i: the "<creatures> can't block creatures you control" lock of ag's that stops `b` (dg's) blocking ag's attackers, or null. */
  noBlockYours(dg, b, ag) {
    if (b.duty && b.duty.by === ag && ((b.counters || {})[b.duty.ctr] || 0) > 0) return { o: { def: { name: b.duty.name } }, l: { words: "it can't block creatures you control" } };   // T326 (Immortal Obligation, read/goad.js duty)
    const ls = this.locked(dg, 'no_block_yours');
    return (ls && ls.find(x => x.s === ag && !x.o.phasedOut && RS.fitsSpec(x.l.spec, dg, b, null, null, { src: x.o, s: x.s }))) || null;
  }
  /** T150: the "<colour> creatures can't block" lock (any seat's) that stops `b` (dg's) blocking at all, or null. */
  noBlockAll(dg, b) {
    const ls = this.locked(dg, 'no_block_all');
    return (ls && ls.find(x => !x.o.phasedOut && RS.fitsSpec(x.l.spec, dg, b, null, null, { src: x.o, s: x.s }))) || null;
  }
  /** T49 (509.1b): why blocker `b` (dg's) may block only creatures with flying: a "creatures with flying can block only creatures
   *  with flying" lock (Dense Canopy, Chaosphere: every player's fliers) or an Aura on it (Stratus Walk, Air Bladder); '' if none. */
  onlyFliersWhy(dg, b) {
    const lk = dg.chars(b).keywords.has('flying') && this.locked(dg, 'fly_block_fly');
    if (lk) return `${lk[0].o.def.name}: ${lk[0].l.words}`;
    for (const h of this.games) for (const x of h.bf) if (x.attachedTo === b && !x.neutered && RS.rdr(x.def).blockOnlyFliersEnch) return `${x.def.name}: enchanted creature can block only creatures with flying`;
    return '';
  }
  cantBlockWhy(dg, b, ag, a) {
    const A = ag.chars(a).keywords, B = dg.chars(b).keywords;
    if (!A.has('flying')) { const w = this.onlyFliersWhy(dg, b); if (w) return ` (${w})`; }
    if (A.has('flying') && !B.has('flying') && !B.has('reach') && !(b.def.reachVs && F.hasSub(ag, a, b.def.reachVs))) return ' (it has flying)';
    for (const k of ['unblockable', 'shadow', 'horsemanship', 'fear', 'intimidate']) if (A.has(k) && (k === 'unblockable' || !this.canBlock(dg, b, ag, a))) return ` (${k === 'unblockable' ? "it can't be blocked" : k})`;
    { const w = !this.walkIgnored(dg, b) && RKW.walkBlocked(dg, a.def, A, this.walkOk(dg)); if (w) return ` (${w})`; }
    if (b.tapped) return ' (tapped)';
    { const x = this.noBlockAll(dg, b); if (x) return ` (${x.o.def.name}: ${x.l.words})`; }
    { const x = this.noBlockYours(dg, b, ag); if (x) return ` (${x.o.def.name}: ${x.l.words})`; }
    { const w = this.cardBlockWhy(dg, b, ag, a); if (w) return ` (${w})`; }
    if (B.has('cant_block') || RS.rdr(b.def).cantBlockSelf || b.pacified) return " (it can't block)";
    if (B.has('unleash') && ((b.counters || {})['+1/+1'] || 0) > 0) return ' (unleash: it has a +1/+1 counter)';
    if (A.has('skulk') && dg.chars(b).power > ag.chars(a).power) return ' (skulk: greater power)';
    if (RS.rdr(a.def).unblockableSelf) return " (it can't be blocked)";
    for (const k of A) if (k.startsWith('blim:')) { const { rule, n } = RS.blimOf(k); const w = { power_le: `by creatures with power ${n} or less`, power_ge: `by creatures with power ${n} or greater`, greater_power: 'by creatures with greater power', atk_owner: 'unless it attacks its owner', except_haste: 'except by creatures with haste', except_walls: 'except by Walls', except_flying: 'except by creatures with flying', no_flying: 'by creatures with flying', no_walls: 'by Walls', no_colour: 'by creatures of that colour', no_artifact: 'by artifact creatures', only: 'except by ' + RS.blimWords(n), no: 'by ' + RS.blimWords(n) }[rule]; if (w && !this.canBlock(dg, b, ag, a)) return ` (it can't be blocked ${w})`; }
    { const pb = this.locked(dg, 'power_block'); if (pb && pb.some(x => x.s === ag)) return ` (${pb[0].o.def.name}: creatures with power less than its power can't block)`; }
    if (b.def.mv % 2 === 0 && this.locked(dg, 'no_even_block')) return ` (${this.locked(dg, 'no_even_block')[0].o.def.name}: no blocks with even mana value creatures)`;
    if (protectedFrom(ag, a, b)) return ' (protection)';
    return '';
  }
  /** Ask each defending player how they block. Returns Map(attacker → [blockers]). */
  /** How many attackers this creature may block (509.1a): one, plus "can block an additional creature" (Iona's Blessing), or any number. */
  blockCap(dg, b) {
    let n = 1;
    if (!b.neutered && !b.faceDown && RS.rdr(b.def).blockAnySelf) return Infinity;   // T129: its own printed rule
    for (const k of dg.chars(b).keywords) { if (k === 'block_any') return Infinity; const m = /^extra_block:(\d+)$/.exec(k); if (m) n += +m[1]; }
    return n;
  }
  /**
   * A creature blocking several attackers divides its combat damage among them (510.1d): its controller chooses, as the
   * damage is dealt (pilot.chooseBlockSplit; the person is asked). A prediction (apply false) uses the AI's division and asks
   * no one. Returns the damage it deals to `att`.
   */
  /** trip3 (banding): Table bandSplit for the pilot (pilot.bandingBlock) */
  bandSplitOf(h, objs, power, dt) { return bandSplit(h, objs, power, false, dt ? objs.map(() => ({ t: 1, dmg: 0, dt: true })) : null); }
  blockShare(dg, b, att, power, apply) {
    const atts = (b.blockingAtts || []).filter(a => a.zone === 'battlefield' && a.attacking);
    if (atts.length < 2) return power;
    const key = b.blocking + ':' + atts.length + ':' + power;
    if (apply && b.blockSplit && b.blockSplit.key === key) return b.blockSplit.map.get(att) || 0;
    // trip3 (banding, 702.22k): blocking a creature with banding, its damage is divided by the attacking player (bandSplit: as few
    // of theirs die as can be)
    const ag = this.games.find(h => h.bf.includes(atts[0]));
    const legBand = ag && atts.length > 1 && ((atts.every(a => a.def.supertypes && a.def.supertypes.has('legendary')) && atts.some(a => ag.chars(a).keywords.has('bands with other legendary'))) || namedBand(ag, atts));   // (c5c34c namedBand: Wolves of the Hunt)   // (e3: bands with other legendary creatures)
    if (ag && (legBand || atts.some(a => ag.chars(a).keywords.has('banding')))) {
      const parts = bandSplit(ag, atts, power, true);
      const map = new Map(atts.map((a, i) => [a, parts[i]]));
      if (apply && !(b.blockSplit && b.blockSplit.key === key)) { b.blockSplit = { key, map }; ag.note(`    ${ag.name} divides ${b.def.name}'s ${power} damage (banding): ${atts.map((a, i) => a.def.name + ' ' + parts[i]).join(', ')}`); }
      return map.get(att) || 0;
    }
    const ai = splitLethal(dg, atts, power);
    let parts = ai;
    if (apply && dg.pilot.chooseBlockSplit) { const got = dg.pilot.chooseBlockSplit(dg, b, atts, power, ai); if (Array.isArray(got) && got.length === atts.length && got.every(x => x >= 0) && got.reduce((s, x) => s + x, 0) === power) parts = got; }
    const map = new Map(atts.map((a, i) => [a, parts[i]]));
    if (apply) { b.blockSplit = { key, map }; dg.note(`    ${b.def.name} divides its ${power} damage: ${atts.map((a, i) => a.def.name + ' ' + parts[i]).join(', ')}`); }
    return map.get(att) || 0;
  }
  /**
   * Why this set of blockers can't block `att` as a group (509.1b-c), '' when it can: menace (702.111b) needs two or more.
   * The AI seat (declareBlocks) and the person's seat (driver declareBlocks) both ask here.
   */
  blockSetWhy(ag, att, blockers) {
    if (blockers.length && blockers.length < 2 && ag.hasKw(att, 'menace')) return `${att.def.name} has menace: block it with two or more creatures`;
    // P44b: "can't be blocked except by three or more creatures" / "by more than one creature" printed on the attacker
    if (blockers.length) for (const { x, text } of this.cardRules(att, 'att')) {
      if (!this.ruleOn(x, att, ag, blockers[0] && blockers[0].home)) continue;
      if (x.min && blockers.length < x.min) return `${att.def.name}: ${text}`;
      if (x.max && blockers.length > x.max) return `${att.def.name}: ${text}`;
      if (x.allDef) { const dg = blockers[0].home, mine = dg ? dg.bf.filter(o => dg.isCreature(o)) : []; if (mine.some(o => !blockers.includes(o))) return `${att.def.name}: ${text}`; }   // T97: every creature defending player controls blocks it
    }
    return '';
  }
  /**
   * P44b: the whole block declaration (509.1c): "can't block alone", "can't block unless at least two other creatures block",
   * "unless a creature with greater power also blocks". `all` = every creature dg declares as a blocker. '' when legal.
   */
  blockAllWhy(dg, ag, all) { const x = this.blockAllBad(dg, ag, all); return x ? x.why : ''; }
  /** The first creature in `all` whose rule the declaration breaks: { b, why }, or null. */
  blockAllBad(dg, ag, all) {
    for (const b of all) for (const { x, text } of this.cardRules(b, 'blk')) {
      if (!this.ruleOn(x, b, dg, ag)) continue;
      const others = all.filter(o => o !== b);
      if (x.alone && !others.length) return { b, why: `${b.def.name}: ${text}` };
      if (x.others && others.length < x.others) return { b, why: `${b.def.name}: ${text}` };
      if (x.greater && !others.some(o => dg.chars(o).power > dg.chars(b).power)) return { b, why: `${b.def.name}: ${text}` };
    }
    return null;
  }
  /** The read card-level blocking rules (read/restriction.js blkCard / attCard) that bind `o`: its own, and its Auras'. side 'blk' | 'att'. */
  cardRules(o, side) {
    const out = [];
    const take = (src, who) => {
      if (!src || !src.def || src.neutered) return;
      for (const r of src.def.restrictions || []) { const rd = RS.cardRead(r, src.def); const x = rd && !rd.unread && rd[side]; if (x && x.who === who) out.push({ x, src, text: String(r.text || '').replace(/\.$/, '') }); }
    };
    take(o, 'self');
    for (const g of this.games) for (const a of g.bf) if (a !== o && (a.attachedTo === o || a.pacifies === o)) take(a, 'enchanted');
    // T49: an Aura's printed "enchanted creature can only attack alone / can't attack alone" with no card rule in the data (Errantry)
    if (side === 'blk') for (const g of this.games) for (const a of g.bf) if (a !== o && a.attachedTo === o && !a.neutered) { const rr = RS.rdr(a.def); for (const x of [rr.enchBlk, rr.enchBlkPow]) if (x) out.push({ x, src: a, text: x.text.replace(/\.$/, '') }); const bb = rr.burdenBlk; if (bb && !((o.home || a.home) === a.home && F.hasSub(o.home || a.home, o, bb.hostSubYou))) out.push({ x: bb, src: a, text: a.def.name + ': ' + bb.text }); }   // (c5c34c Burden of Proof: off while the host is a Detective the Aura's controller controls)   // T326 (Spectral Grasp); e3e415 (Ironclaw Curse)
    if (side === 'atk') for (const g of this.games) for (const a of g.bf) if (a !== o && a.attachedTo === o && !a.neutered) { const x = RS.rdr(a.def).enchAtk; if (x) out.push({ x, src: a, text: x.text.replace(/\.$/, '') }); }
    return out;
  }
  /** Is a rule switched on now (x.when; fields only)? `o` the creature it binds, `og` its controller, `vg` the other side's player. */
  ruleOn(x, o, og, vg) {
    const c = x.when; if (!c) return true;
    let v;
    if (c.branch) v = F.condition(og, { text: c.branch }, { src: o }) === true;
    else if (c.defCtl) {
      const d = c.defCtl;
      const fits = p => (!d.type || (d.type === 'creature' ? vg.isCreature(p) : p.def.types.has(d.type))) && (!d.untapped || !p.tapped) && (!d.snow || (p.def.supertypes && p.def.supertypes.has('snow')))
        && (!d.sub || F.hasSub(vg, p, d.sub)) && (!d.colour || (p.def.colors || []).includes(d.colour)) && (!d.kw || vg.hasKw(p, d.kw))
        && (!d.power || (d.power[0] === '>=' ? vg.chars(p).power >= d.power[1] : vg.chars(p).power <= d.power[1]))
        && (!d.enchOrEnchanted || (vg.chars(p).types || p.def.types).has('enchantment') || this.games.some(h => h.bf.some(x => x.attachedTo === p && x.def.isAura)));   // (c5c34c Godhunter Octopus)
      v = !!vg && vg.bf.filter(fits).length >= d.n;
    }
    else if (c.defIs) { const d = c.defIs; v = !!vg && (d.poisoned ? (vg.you.poison || 0) > 0 : d.monarch ? !!vg.you.monarch : d.gy != null ? vg.you.graveyard.length >= d.gy : false); }   // P44d
    else if (c.onBf) { const d = c.onBf; v = this.games.reduce((n, h) => n + h.bf.filter(p => (!d.other || p !== o) && (!d.sub || F.hasSub(h, p, d.sub)) && (!d.type || (d.type === 'creature' ? h.isCreature(p) : p.def.types.has(d.type)))).length, 0) >= d.n; }
    else if (c.defShare) { const cs = vg ? vg.bf.filter(p => !p.phasedOut && vg.isCreature(p)) : [], subs = new Set(cs.flatMap(p => F.subsOf(vg, p))); v = [...subs].some(t => cs.filter(p => F.hasSub(vg, p, t)).length >= c.defShare); }   // e3e415 (Graxiplon)
    else if (c.defMost) { const n = h => h.bf.filter(p => !p.phasedOut && (c.defMost === 'creature' ? h.isCreature(p) : h.isLandObj ? h.isLandObj(p) : p.def.types.has(c.defMost))).length; v = !!vg && n(vg) >= Math.max(0, ...this.games.filter(h => !h.eliminated).map(n)); }   // T326: the most, or tied for it
    else if (c.oppHurt) v = og.oppDamagedThisTurn();
    else if (c.fought) v = o.foughtTurn === this.turnId();                         // it attacked or blocked this turn (Lurker)
    else if (c.more) { const n = h => h.bf.filter(p => c.more === 'creature' ? h.isCreature(p) : p.def.types.has(c.more)).length; v = !!vg && n(og) > n(vg); }
    else if (c.enchanted || c.equipped) { const sub = c.enchanted ? 'aura' : 'equipment'; v = this.games.some(h => h.bf.some(p => (p.attachedTo === o || p.pacifies === o) && (p.def.subLc || []).includes(sub))); }
    else if (c.powerLe != null) v = og.chars(o).power <= c.powerLe;
    else if (c.ctrGe) v = ((o.counters || {})[c.ctrGe.kind] || 0) >= c.ctrGe.n;   // e2 (Slumbering Dragon)
    else if (c.pairedKw) { const mt = require('./read/keyword').pairedMate(o); v = !!mt && og.hasKw(mt, c.pairedKw); }   // e3e415 (Flowering Lumberknot)
    else return false;
    return c.on ? v : !v;
  }
  /**
   * P44d: must `b` (dg's) block this combat if able (509.1c)? The pseudo-keyword (a granted "blocks each combat if able"), its
   * printed rule (rd.mblk who 'self', or rd.must.block: "attacks or blocks each combat if able"), or a printed "All creatures
   * block each combat if able" anywhere (Grand Melee).
   */
  mustBlockNow(dg, b) {
    if (dg.hasKw(b, 'must_block')) return true;
    if (this.cardRules(b, 'mblk').length) return true;
    if (this.cardRules(b, 'must').some(({ x }) => x.block && this.ruleOn(x, b, dg, null))) return true;
    for (const h of this.games) for (const s of h.bf) if (!s.neutered) for (const r of s.def.restrictions || []) { const rd = RS.cardRead(r, s.def); if (rd && !rd.unread && rd.mblk && rd.mblk.who === 'all') return true; }
    return false;
  }
  /** P54e: the attackers `b` (dg's) must block this turn if able, one each (509.1c; OPS.restriction form 'block_req'): [{ a, src }]. */
  blockReqs(dg, b) {
    return (b.mods || []).filter(m => m.blockReq && m.att && m.att.zone === 'battlefield' && m.att.attacking).map(m => ({ a: m.att, src: m.src }));
  }
  /** P44d: the lures printed on attacker `a` (rd.mblk.lure 'one' | 'all', spec): [{ x, text }]. */
  lures(a) {
    if (!a || !a.def || a.neutered) return [];
    const out = [];
    for (const r of a.def.restrictions || []) { const rd = RS.cardRead(r, a.def); if (rd && !rd.unread && rd.mblk && rd.mblk.lure) out.push({ x: rd.mblk, text: String(r.text || '').replace(/\.$/, '') }); }
    // T326 bestow (Noble Quarry): "this creature or enchanted creature": the Aura's rule binds the creature it enchants
    for (const h of this.games) for (const o of h.bf) if (o !== a && o.attachedTo === a && !o.neutered) for (const r of o.def.restrictions || []) { const rd = RS.cardRead(r, o.def); if (rd && !rd.unread && rd.mblk && (rd.mblk.orEnchanted || (rd.mblk.enchOnly && (!rd.mblk.gyMin || ((o.home || h).you.graveyard || []).length >= rd.mblk.gyMin)))) out.push({ x: rd.mblk, text: `${o.def.name}: ${String(r.text || '').replace(/\.$/, '')}` }); }
    // P54c: a lure granted or given by an effect (pseudo-keywords lure_all / lure_one, read/restriction.js lureKw)
    const ag = a.home || this.games.find(h => h.bf.includes(a));
    if (ag) for (const [kw, lure] of [['lure_all', 'all'], ['lure_one', 'one']]) if (ag.hasKw(a, kw) && !out.some(o => o.x.lure === lure && !o.x.spec)) {
      const m = (a.mods || []).find(y => y.kw === kw && y.src), on = this.games.map(h => h.bf.find(o => o !== a && o.attachedTo === a && !o.neutered)).find(Boolean);
      out.push({ x: { lure }, text: `${m ? m.src : on ? on.def.name : a.def.name}: ${lure === 'all' ? 'all creatures able to block it do so' : 'it must be blocked if able'}` });
    }
    // T326: "must be blocked by a <Subtype> if able" (Ace's Baseball Bat): one blocker of that subtype (read/restriction.js lureKw)
    if (ag) for (const k of ag.chars(a).keywords) if (typeof k === 'string' && k.startsWith('lure_one_by:')) { const sb = k.slice(12), m = (a.mods || []).find(y => y.kw === k && y.src), on = this.games.map(h => h.bf.find(o => o !== a && o.attachedTo === a && !o.neutered)).find(Boolean); out.push({ x: { lure: 'one', spec: { any: [{ sub: sb }] } }, text: `${m ? m.src : on ? on.def.name : a.def.name}: it must be blocked by a ${sb} if able` }); }
    return out;
  }
  /** Why blocker b (dg's) can't block attacker a (ag's) by the cards' own printed blocking rules: the rule's words, or ''. */
  cardBlockWhy(dg, b, ag, a) {
    for (const { x, src, text } of this.cardRules(b, 'blk')) {
      if (!this.ruleOn(x, b, dg, ag)) continue;
      if (x.never) return text;
      const by = src ? { src, s: src.home || this.games.find(h => h.bf.includes(src)) || null } : null;   // (T326: the rule's card and its seat, ctlSrc)
      if (x.only && !RS.fitsSpec(x.only, ag, a, dg, b, by)) return text;
      if (x.not && RS.fitsSpec(x.not, ag, a, dg, b, by)) return text;
    }
    for (const { x, text } of this.cardRules(a, 'att')) {
      if (!this.ruleOn(x, a, ag, dg)) continue;
      if (x.never) return `${a.def.name}: ${text}`;
      if (x.only && !RS.fitsSpec(x.only, dg, b, ag, a)) return `${a.def.name}: ${text}`;
      if (x.not && RS.fitsSpec(x.not, dg, b, ag, a)) return `${a.def.name}: ${text}`;
    }
    return '';
  }
  /** trip3 (Invasion Plans): "The attacking player chooses how each creature blocks each combat" on any battlefield (read/restriction.js 'attacker_blocks'). */
  attackerBlocks() {
    return this.games.some(h => !h.eliminated && h.bf.some(src => !src.neutered && !src.phasedOut && (src.def.statics || []).some(rec => h.active(src, rec) && (rec.a.effects || []).some(e => e && e.op === 'restriction' && e.rd && e.rd.form === 'attacker_blocks'))));
  }
  declareBlocks(ag, assignments) {
    const out = new Map();
    try { return this._declareBlocks(ag, assignments, out); } finally { if (this.blockChooser && this.blockChooser.by === ag && !this.blockChooser.turn) this.blockChooser = null; }   // T36: one combat
  }
  _declareBlocks(ag, assignments, out) {
    const byDef = new Map();
    for (const [att, opp] of assignments) { if (!opp || opp.dead) continue; if (!byDef.has(opp.game)) byDef.set(opp.game, []); byDef.get(opp.game).push(att); }
    for (const [dg, atts] of byDef) {
      const cmd = new Map(atts.map(a => [a, a.isCommander ? (ag.opps.find(p => p.game === dg).cmdDmg || 0) : null]));
      // T36: "you choose which creatures block this combat and how" (Odric; Table#blockChooser): the attacking player declares the
      // defender's blocks. The AI declares none; the person is asked for each defending player. Requirements below still apply.
      const anyBc = this.blockChooser && this.blockChooser.any && this.blockChooser.key === this.turnId() && !this.blockChooser.by.eliminated ? this.blockChooser.by : null;   // (trip3 Master Warcraft: anyone's blocks)
      const bc = anyBc ? (anyBc === dg ? null : anyBc) : (this.blockChooser && this.blockChooser.key === this.turnId() && this.blockChooser.by === ag) || this.attackerBlocks() ? ag : null;
      const blocks = bc ? (bc.isHuman && bc.pilot.chooseBlocks ? bc.pilot.chooseBlocks(dg, atts, { attacker: ag, table: this, cmdDmg: cmd, chooser: bc }) : new Map()) : dg.pilot.chooseBlocks(dg, atts, { attacker: ag, table: this, cmdDmg: cmd });
      // c5c34c (Melee, blockChooser.kills): an AI chooser that removes every unblocked attacker from combat has each defending creature
      // block an attacker that kills it and survives (the defender loses creatures, the attacker none)
      if (bc && !bc.isHuman && this.blockChooser && this.blockChooser.kills && this.blockChooser.key === this.turnId() && this.blockChooser.by === bc) {
        for (const b of dg.bf) { if (!dg.isCreature(b) || !dg.blockReady(b) || [...blocks.values()].some(v => v.includes(b))) continue;
          const B = dg.chars(b), a = atts.find(x => !blocks.has(x) && this.canBlock(dg, b, ag, x) && Math.max(0, ag.combatPower(x)) >= B.toughness - (b.damage || 0) && Math.max(0, dg.combatPower(b)) < ag.chars(x).toughness - (x.damage || 0));
          if (a) blocks.set(a, [b]); } }
      if (bc) dg.note(`  ${bc.name} chooses how ${dg.name}'s creatures block`);
      let one = !!this.locked(dg, 'one_blocker');                    // Silent Arbiter: one blocker each combat, for anyone
      // c5 (Caverns of Despair): no more than N creatures block this combat (each creature counted once, whatever it blocks)
      let capLeft = (() => { const bl = this.locked(dg, 'block_cap'); return bl ? Math.min(...bl.map(x => x.l.n)) : Infinity; })(); const capUsed = new Set();
      // Block requirements (509.1c): a creature of the defender's that must block blocks if it can (the pilot's choice is kept
      // where it already blocks; else the first attacker it can block).
      { const used = new Set([].concat(...[...blocks.values()]));
        for (const b of dg.bf) if (this.mustBlockNow(dg, b) && !used.has(b) && dg.isCreature(b) && dg.blockReady(b)) {
          const att = atts.find(a => this.canBlock(dg, b, ag, a));
          if (att) { blocks.set(att, (blocks.get(att) || []).concat(b)); used.add(b); dg.note(`  ${b.def.name} must block`); }
        }
        // P54e: "target creature blocks this creature this turn if able": it blocks that attacker if it can (509.1c)
        for (const b of dg.bf) for (const { a } of this.blockReqs(dg, b)) {
          if (!atts.includes(a) || (blocks.get(a) || []).includes(b) || !dg.isCreature(b) || !dg.blockReady(b) || !this.canBlock(dg, b, ag, a)) continue;
          if ([...blocks].some(([k, v]) => v.includes(b) && this.blockReqs(dg, b).some(r => r.a === k))) continue;
          for (const [k, v] of blocks) if (v.includes(b)) blocks.set(k, v.filter(y => y !== b));
          blocks.set(a, (blocks.get(a) || []).concat(b)); used.add(b); dg.note(`  ${b.def.name} must block ${a.def.name}`);
        }
        // P44d lures (509.1c; read/restriction.js mblkCard rd.mblk): "all creatures able to block it do so" moves every creature
        // able to block it onto it; "must be blocked if able" takes one (an idle one first, else one blocking something else).
        for (const a of atts) for (const { x } of this.lures(a)) {
          const able = dg.bf.filter(b => dg.isCreature(b) && dg.blockReady(b) && this.canBlock(dg, b, ag, a) && (!x.spec || RS.fitsSpec(x.spec, dg, b, ag, a)));
          const take = b => { for (const [k, v] of blocks) if (k !== a && v.includes(b)) blocks.set(k, v.filter(y => y !== b)); if (!(blocks.get(a) || []).includes(b)) blocks.set(a, (blocks.get(a) || []).concat(b)); used.add(b); };
          if (x.lure === 'all') { for (const b of able) if (!(blocks.get(a) || []).includes(b) && !this.lures([...blocks].filter(([, v]) => v.includes(b)).map(([k]) => k)[0] || null).length) { take(b); dg.note(`  ${b.def.name} must block ${a.def.name}`); } }
          else if (x.lure === 'one' && !(blocks.get(a) || []).length && able.length) { const b = able.find(y => !used.has(y)) || able[0]; take(b); dg.note(`  ${a.def.name} must be blocked: ${b.def.name} blocks it`); }
          // T326 (Gorm the Great): "must be blocked by two or more creatures if able": more blockers up to x.n, idle ones first
          if (x.lure === 'one' && x.n) while ((blocks.get(a) || []).length < x.n) { const on = blocks.get(a) || [], b = able.find(y => !on.includes(y) && !used.has(y)) || able.find(y => !on.includes(y)); if (!b) break; take(b); dg.note(`  ${a.def.name} must be blocked by ${x.n} or more: ${b.def.name} blocks it`); }
        } }
      // c5c34c (Camouflage, effects.js restriction 'camouflage'): instead of declaring blockers, the creatures the defending player
      // chose (the AI: the ones it would block with) are dealt into one pile per attacker attacking it, and the piles are assigned to
      // those attackers at random; each creature in a pile that can block its attacker does so (empty piles are allowed)
      if (this.camoKey && this.camoKey === this.turnId() && atts.length) {
        const chosen = [...new Set([].concat(...[...blocks.values()]))].filter(b => b.zone === 'battlefield' && dg.isCreature(b) && dg.blockReady(b));
        // (the AI also adds each creature no attacker can kill: whichever attacker it gets, the block costs nothing)
        if (!dg.isHuman) { const maxP = Math.max(0, ...atts.map(a => ag.chars(a).power || 0)); for (const b of dg.bf) if (!chosen.includes(b) && b.zone === 'battlefield' && !b.phasedOut && dg.isCreature(b) && dg.blockReady(b) && (dg.chars(b).toughness || 0) > maxP && !atts.some(a => ag.hasKw(a, 'deathtouch'))) chosen.push(b); }
        const piles = atts.map(() => []); chosen.forEach((b, i) => piles[i % piles.length].push(b));
        const order = atts.slice(); for (let i = order.length - 1; i > 0; i--) { const j = Math.floor((this.rng ? this.rng() : Math.random()) * (i + 1)); const t = order[i]; order[i] = order[j]; order[j] = t; }
        blocks.clear();
        order.forEach((a, i) => { const p = piles[i].filter(b => this.canBlock(dg, b, ag, a)); if (p.length) blocks.set(a, p); });
        dg.note(`  Camouflage: ${dg.name} puts ${chosen.length} creature${chosen.length === 1 ? '' : 's'} into ${piles.length} pile${piles.length === 1 ? '' : 's'}, assigned at random`);
      }
      const nBlocked = new Map(), plan = [];                        // attackers each creature blocks (Table#blockCap)
      for (const b of dg.bf) if (b.blockingAtts) b.blockingAtts = null;
      for (const [att, bl] of blocks) {
        if (one === 'used') break;
        let legal = bl.filter(b => this.canBlock(dg, b, ag, att) && (nBlocked.get(b) || 0) < this.blockCap(dg, b));
        // "can't be blocked by more than N creatures" / "except by N or more creatures" (read/restriction.js 'blim:')
        { const A = ag.chars(att).keywords; for (const k of A) if (k.startsWith('blim:')) { const { rule, n } = RS.blimOf(k); if (rule === 'max_n' && legal.length > n) legal = legal.slice(0, n); if (rule === 'min_n' && legal.length < n) legal = []; }
          for (const { x } of this.cardRules(att, 'att')) if (x.max && legal.length > x.max && this.ruleOn(x, att, ag, dg)) legal = legal.slice(0, x.max);
          for (const { x } of this.lures(att)) if (x.exact && legal.length > x.exact) { dg.note(`  ${att.def.name} must be blocked by exactly ${x.exact}: ${legal.slice(x.exact).map(b => b.def.name).join(', ')} don't block`); legal = legal.slice(0, x.exact); } }   // e2 (Nacatl War-Pride, mblk.exact)
        if (one && legal.length) { legal = legal.slice(0, 1); one = 'used'; }
        if (capLeft !== Infinity && legal.length) { const fresh = legal.filter(b => !capUsed.has(b)); if (fresh.length > capLeft) legal = legal.filter(b => capUsed.has(b)).concat(fresh.slice(0, Math.max(0, capLeft))); for (const b of legal) if (!capUsed.has(b)) { capUsed.add(b); capLeft--; } }
        if (legal.length && this.blockSetWhy(ag, att, legal)) { dg.note(`  block of ${att.def.name} refused: ${this.blockSetWhy(ag, att, legal)}`); legal = []; }
        if (legal.length) { plan.push([att, legal]); for (const b of legal) nBlocked.set(b, (nBlocked.get(b) || 0) + 1); }
      }
      // The whole declaration (509.1c, Table#blockAllWhy): a creature that can't block alone / without two others / without a
      // stronger one beside it is taken out until the rest is legal (the AI never declares an illegal block).
      for (let guard = 0; guard < 20; guard++) {
        const all = [...new Set([].concat(...plan.map(p => p[1])))], x = this.blockAllBad(dg, ag, all);
        if (!x) break;
        const bad = x.b;
        dg.note(`  ${bad.def.name} does not block: ${x.why}`);
        for (const p of plan) p[1] = p[1].filter(o => o !== bad);
        for (let i = plan.length - 1; i >= 0; i--) if (!plan[i][1].length || this.blockSetWhy(ag, plan[i][0], plan[i][1])) plan.splice(i, 1);
      }
      // trip3 (banding, 702.22h): a creature blocking one creature of a band blocks the whole band
      if (ag.combat && ag.combat.bands && ag.combat.bands.length) for (const band of ag.combat.bands) {
        const mem = band.filter(a => atts.includes(a) && a.zone === 'battlefield' && a.attacking);
        const by = [...new Set([].concat(...plan.filter(p => mem.includes(p[0])).map(p => p[1])))];
        if (!by.length || mem.length < 2) continue;
        for (const a of mem) { const p = plan.find(x => x[0] === a); if (p) p[1] = by.slice(); else plan.push([a, by.slice()]); }
        dg.note(`  ${by.map(b => b.def.name).join(', ')} block${by.length === 1 ? 's' : ''} the band (${mem.map(a => a.def.name).join(', ')})`);
      }
      // T28: costs to block (509.1d-f, Archangel of Tithes): paid once the declaration is legal; unpaid blockers do not block
      { const kept = this.payBlockTax(dg, ag, plan); if (kept !== plan) { plan.length = 0; plan.push(...kept); } }
      // T155: a blocker's own "can't block unless you pay {N} [for each +1/+1 counter on it]" (Qal Sisma Behemoth, Myr Prototype)
      { const kept = this.payBlockSelfTax(dg, ag, plan); if (kept !== plan) { plan.length = 0; plan.push(...kept); } }
      { const kept = this.payBlockedTax(dg, ag, plan); if (kept !== plan) { plan.length = 0; plan.push(...kept); } }
      { const kept = this.payBlockLifeTax(dg, ag, plan); if (kept !== plan) { plan.length = 0; plan.push(...kept); } }
      // (e3e415 Wiitigo: o.blkSeqs, its controller's turn count as it blocks or becomes blocked; filter.js blk_since_up)
      for (const [att, legal] of plan) if (legal.length) for (const o of [att].concat(legal)) { const ch = o.home || (o === att ? ag : dg); (o.blkSeqs = o.blkSeqs || []).push(ch.turnSeq || 0); if (o.blkSeqs.length > 8) o.blkSeqs.shift(); }
      for (const [att, legal] of plan) { out.set(att, { dg, blockers: legal }); for (const b of legal) { b.blocking = ag.turnKey; b.foughtTurn = this.turnId(); b.foughtTick = this.fTick = (this.fTick || 0) + 1; (b.blockingAtts = b.blockingAtts || []).push(att); { const tid = this.turnId(); if (!b.blockedThisTurn || b.blockedThisTurn.turn !== tid) b.blockedThisTurn = { turn: tid, atts: [] }; b.blockedThisTurn.atts.push(att); } b.blockSplit = null; }   /* (T326 Triton Tactics: what it blocked this turn, kept past combat) */ dg.dirty(); dg.note(`  block ${att.def.name} with ${legal.map(b => b.def.name).join(', ')}`); }
    }
    return out;
  }
  /**
   * A blocked attacker and its blockers deal combat damage: first strike, then regular damage,
   * with whatever died in the first step dealing none in the second. With `apply` false nothing
   * changes and the outcome is only predicted. Returns { attDies, killed, through } — `through`
   * is trample damage that reaches the defending player.
   */
  duel(ag, att, block, apply, only) {
    const dg = block.dg;
    const A = ag.chars(att), ak = A.keywords;
    const strikesFirst = k => k.has('first strike') || k.has('double strike');
    // Wither and infect: damage to a creature is -1/-1 counters (120.3d), which lower power and toughness for the
    // regular damage step after first strike; `wc` counts them, `dmg` is marked damage.
    const allW = ag.damageAsWither ? ag.damageAsWither() : false;   // T326: Everlasting Torment
    const asCounters = k => allW || k.has('infect') || k.has('wither');
    const a = { p: Math.max(0, ag.combatPower(att)), t: A.toughness, dmg: att.damage, wc: 0, dt: false, dead: false, dealt: 0 };
    const bs = block.blockers.filter(b => b.zone === 'battlefield').map(b => { const B = dg.chars(b); return { b, p: this.blockShare(dg, b, att, Math.max(0, dg.combatPower(b)), apply), t: B.toughness, k: B.keywords, dmg: b.damage, wc: 0, dt: false, dead: false, dealt: 0, safe: preventsCombat(this, ag, att, dg, b) }; });
    let through = 0;
    // P54j (510.1c): "you may have this creature assign its combat damage as though it weren't blocked" (keyword flag
    // as_unblocked): its controller chooses once per combat (block.asUnb); then all of its damage goes to the player or
    // planeswalker it attacks and none to its blockers, which still deal theirs. A prediction never asks the person.
    const asUnb = ak.has('as_unblocked_must') || ak.has('as_unblocked') && (block.asUnb != null ? block.asUnb : (apply ? (block.asUnb = !!(ag.pilot && ag.pilot.chooseAsUnblocked ? ag.pilot.chooseAsUnblocked(ag, att, block) : true)) : true));
    if (asUnb && apply) ag.note(`    ${att.def.name} assigns its combat damage as though it weren't blocked`);
    // c5c34c (Butcher Orgg, read/damage.js orgg_divide): "You may assign this creature's combat damage divided as you choose among defending
    // player and/or any number of creatures they control": blocked, lethal damage to each blocker and the rest to the player (a legal division)
    const divAny = !att.neutered && !att.blank && ORGG_DIV.test(String(att.def.text || ''));
    const thr = { first: 0, regular: 0 }, dealt = [];       // trample damage and damage dealt, per combat damage step (damage events)
    // Shield counters (122.1c): all damage dealt to that permanent in one combat damage step is prevented and one counter is
    // removed (as the result is applied, below).
    const shields = o => (o.counters && o.counters.shield) || 0;
    a.sh = shields(att); a.shUsed = 0; for (const x of bs) { x.sh = shields(x.b); x.shUsed = 0; }
    const step = first => {
      const st = first ? 'first' : 'regular';
      // `only` (a real combat damage step, Game#combatPhase): the second step's hitters are those that had neither first nor
      // double strike as the first step began (ag.combat.firstSet) and those with double strike now (510.4, 702.7c, 702.4d)
      const FS = only === 'regular' && ag.combat && ag.combat.firstSet;
      const second = (o, k) => FS ? (!FS.has(o) || k.has('double strike')) : (!strikesFirst(k) || k.has('double strike'));
      const aHits = !a.dead && (first ? strikesFirst(ak) : second(att, ak));
      const hitters = bs.filter(x => !x.dead && (first ? strikesFirst(x.k) : second(x.b, x.k)));
      let back = 0, backC = 0, dt = false;
      const aShield = a.sh > 0 && hitters.some(x => x.p > 0 && !preventsCombat(this, dg, x.b, ag, att));
      if (aShield) { a.sh--; a.shUsed++; }
      // P55c: damage replacements (701.10g doubling, Game#modDamage) apply to combat damage between creatures too
      for (const x of hitters) { if (x.p <= 0 || aShield || preventsCombat(this, dg, x.b, ag, att)) continue; const n = dg.modDamage(PV.apply(dg, x.p, x.b, { obj: att }, { combat: true, peek: !apply }), x.b, { combat: true, perm: true, obj: att, peek: !apply }); if (asCounters(x.k)) backC += n; else back += n; x.dealt += n; if (n > 0) dealt.push([dg, x.b, att, n, st]); if (x.k.has('deathtouch') && n > 0) dt = true; }
      const toX = new Map();
      if (aHits) {
        let power = a.p;
        const live = asUnb ? [] : bs.filter(x => !x.dead);
        // trip3 (banding, 702.22j): blocked by a creature with banding, the attacker's damage is divided among its blockers by the
        // defending player (bandSplit: as few of theirs die as can be); with trample each still takes lethal damage before any goes
        // through (702.19c), so that order stands
        const defBand = !ak.has('trample') && live.length > 1 && (live.some(x => x.k.has('banding')) || (live.every(x => x.b.def.supertypes && x.b.def.supertypes.has('legendary')) && live.some(x => x.k.has('bands with other legendary'))) || namedBand(dg, live.map(x => x.b)));   // (e3: or legendary blockers, one with "bands with other legendary creatures")
        // c5c34c (Defensive Formation): "Rather than the attacking player, you assign the combat damage of each creature attacking you. You
        // can divide that creature's combat damage as you choose among any of the creatures blocking it.": the defending player divides
        // it among the blockers as banding's rule does (bandSplit); not a creature attacking a planeswalker (that is not attacking you)
        const defForm = !defBand && !ak.has('trample') && live.length > 1 && (() => { const tg = ag.attackPlan && ag.attackPlan.get(att); if (tg && tg.def) return false;
          return dg.bf.some(o => o.zone === 'battlefield' && !o.neutered && !o.phasedOut && (o.def.statics || []).some(r => /^rather than the attacking player, you assign the combat damage of each creature attacking you\.?$/i.test(String((r.a && r.a.text) || '').trim()))); })();
        const gives = defBand || defForm ? bandSplit(dg, live.map(x => x.b), power, false, live.map(x => ({ t: x.t, dmg: x.dmg, dt: ak.has('deathtouch') }))) : null;
        if ((defBand || defForm) && apply && first === strikesFirst(ak)) dg.note(`    ${dg.name} divides ${att.def.name}'s ${power} damage (${defForm ? 'Defensive Formation' : 'banding'}): ${live.map((x, i) => x.b.def.name + ' ' + gives[i]).join(', ')}`);
        live.forEach((x, i) => {
          // lethal damage (702.19c): its toughness (already lowered by counters) less the damage marked on it
          const need = ak.has('deathtouch') ? 1 : Math.max(1, x.t - x.dmg);
          const give = gives ? gives[i] : i === live.length - 1 && !ak.has('trample') && !divAny ? power : Math.min(power, need);
          if (give > 0 && !x.safe && x.sh > 0) { power -= give; x.sh--; x.shUsed++; return; }   // prevented by a shield counter
          if (give > 0) { power -= give; if (!x.safe) { const n = ag.modDamage(PV.apply(ag, give, att, { obj: x.b }, { combat: true, peek: !apply }), att, { combat: true, perm: true, obj: x.b, peek: !apply }); toX.set(x, n); a.dealt += n; if (n > 0) dealt.push([ag, att, x.b, n, st]); if (ak.has('deathtouch') && n > 0) x.dt = true; } }
        });
        if ((ak.has('trample') || asUnb || divAny) && power > 0 && !preventsCombat(this, ag, att, dg, null)) { if (divAny && !ak.has('trample') && !asUnb && apply) ag.note(`    ${att.def.name} assigns the rest of its combat damage (${power}) to the defending player`); through += power; thr[st] += power; }
      }
      // all of this step's damage is dealt at once, then its results apply
      for (const [x, n] of toX) { if (asCounters(ak)) { x.wc += n; x.t -= n; x.p = Math.max(0, x.p - n); } else x.dmg += n; }
      if (back > 0) a.dmg += back;
      if (backC > 0) { a.wc += backC; a.t -= backC; a.p = Math.max(0, a.p - backC); }
      if (dt) a.dt = true;
      for (const x of bs) if (!x.dead && (x.t <= 0 || ((x.dmg >= x.t || x.dt) && !x.k.has('indestructible')))) x.dead = true;
      if (!a.dead && (a.t <= 0 || ((a.dmg >= a.t || a.dt) && !ak.has('indestructible')))) a.dead = true;
    };
    if (only === 'first') step(true);
    else if (only === 'regular') step(false);
    else { if (strikesFirst(ak) || bs.some(x => strikesFirst(x.k))) step(true); step(false); }
    const out = { attDies: a.dead, killed: bs.filter(x => x.dead).map(x => x.b), through, throughSteps: [[thr.first, 'first'], [thr.regular, 'regular']].filter(p => p[0] > 0) };
    if (!apply) return out;
    for (const [h, src, to, n, st] of dealt) if (to.zone === 'battlefield') h.noteDealt(src, to, null, n, true, st);
    // A planeswalker that is a creature (Kaito) loses that much loyalty as well.
    const toAtt = a.dmg - (att.damage || 0) + a.wc;
    if (att.counters && att.counters.loyalty != null && toAtt > 0) att.counters.loyalty = Math.max(0, att.counters.loyalty - toAtt);
    // Game#markDamage: marked damage or -1/-1 counters; deathtouch destroys at the next state-based check.
    for (const x of bs) if (x.dmg > (x.b.damage || 0) || x.wc > 0) ag.noteDamage(x.b, att);          // the attacker dealt damage to each blocker it hurt
    if (a.dmg > (att.damage || 0) || a.wc > 0) for (const x of bs) if (x.dealt > 0) dg.noteDamage(att, x.b);   // …and each blocker that hit it
    const unshield = (h, o, k) => { if (k > 0 && o.counters && o.counters.shield > 0) { o.counters.shield = Math.max(0, o.counters.shield - k); h.note(`    ${o.def.name}: the combat damage is prevented and a shield counter is removed`); } };
    unshield(ag, att, a.shUsed); for (const x of bs) unshield(dg, x.b, x.shUsed);
    ag.markDamage(att, a.dmg - (att.damage || 0), null);
    ag.markDamage(att, a.wc, { counters: true, by: dg });   // the blockers' controller puts them (122.6a)
    if (a.dt) att.deathtouched = true;
    for (const x of bs) {
      dg.markDamage(x.b, x.dmg - (x.b.damage || 0), null);
      dg.markDamage(x.b, x.wc, { counters: true, by: ag });
      if (x.dt) x.b.deathtouched = true;
    }
    ag.dirty(); dg.dirty();
    // lifelink (702.15b): per combat damage step, one gain per source (Game#linkGain joins it with damage to the player)
    for (const [h, src, , n, st] of dealt) if (n > 0 && (src === att ? ak : (bs.find(x => x.b === src) || { k: EMPTY }).k).has('lifelink')) h.linkGain(src, n, st);
    ag.dirty(); dg.dirty();
    return out;
  }
  /** A blocked attacker: damage both ways. Returns trample damage that reaches the player. */
  fight(ag, att, block, only) { const out = this.duel(ag, att, block, true, only); this.lastFight = out; return out.through; }   // lastFight.throughSteps: trample damage per step

  // ── the game ───────────────────────────────────────────────────────────────
  /** One player's turn (and any extra turns), then the cleanup everywhere: the body of play()'s round loop. */
  seatTurn(g) {
    this._beginTurn(g);
    if (!g.skipsTurn()) this._ctlTurn(g, false);
    // Extra turns (500.7): each is taken right after the turn it was made in, the most recently created first. Own extra turns
    // (g.you.extraTurns) as before; another player's ("the promised opponent takes an extra turn after this one", gift
    // 702.174g) is that player's turn: the turn begins for them at the table (Table#_beginTurn), then play resumes with the
    // player after g in turn order.
    for (let guard = 0; guard < 50 && !this.over; guard++) {
      const q = this.extraOrder || [];
      let h = null;
      while (q.length && !h) { const x = q.pop(); if (!x.eliminated && x.you.extraTurns > 0) h = x; }
      if (!h && !g.eliminated && g.you.extraTurns > 0) h = g;
      if (!h) break;
      h.you.extraTurns--;
      // (T123: an own extra turn too: the cleanup is everyone's (514.3a), and "until your next turn" / "this turn" end as it begins)
      this.cleanup(); this._endCtl(); this._beginTurn(h, true);
      if (h.you.noPowerUpQ > 0) { h.you.noPowerUpQ--; this.noPowerUpTid = this.turnId(); h.note("power-up abilities can't be activated this turn"); }   // T326 (Kang the Conqueror: read/restriction.js powerup_ban_extra)
      // "If an opponent would begin an extra turn, that player skips that turn instead" (Stranglehold, Ugin's Nexus: 614.10)
      const stop = this.games.find(x => !x.eliminated && x.bf.some(o => !o.neutered && (o.def.skipStatic || []).some(r => r.step === 'extra_turn' && (r.who === 'all' || x !== h))));
      if (stop) { h.note(`extra turn skipped (${stop.bf.find(o => (o.def.skipStatic || []).some(r => r.step === 'extra_turn')).def.name})`); continue; }
      if (!h.skipsTurn()) this._ctlTurn(h, true);
    }
    this.extraOrder = [];
    // Cleanup: damage and "until end of turn" effects wear off everywhere.
    this.cleanup();
    this._endCtl();
  }
  /**
   * CR 722 (T42): "You control target player during that player's next turn". controlNextTurn records it (by: the controlling
   * seat); the next turn h actually takes (a skipped turn is not taken: 614.10b; an extra turn is a turn) is made by
   * the controller's decisions (Game#pilot / Game#isHuman read h.turnCtl). Several for the same turn: the most recent one
   * wins (timestamp order), all are used up. afterExtra: "After that turn, that player takes an extra turn" (Emrakul, the Promised End).
   */
  controlNextTurn(h, by) {
    const c = { target: h, by, afterExtra: 0 };
    (this.turnCtlPending = this.turnCtlPending || []).push(c);
    return c;
  }
  _ctlTurn(h, extra) {
    const mine = (this.turnCtlPending || []).filter(c => c.target === h);
    if (mine.length) this.turnCtlPending = this.turnCtlPending.filter(c => c.target !== h);
    const c = mine.length ? mine[mine.length - 1] : null;
    const on = c && c.by !== h && !c.by.eliminated ? c : null;
    this._endCtl();                                          // (a turn before it, with no cleanup between: own extra turns)
    if (on) { h.turnCtl = on; this.ctlNow = h; h.note(`${on.by.name} controls ${h.name} during this turn`); }
    h.yourTurn(extra);
    if (h.eliminated && !this.over) this._turnWithoutPlayer(h);
    // "After that turn, that player takes an extra turn" (500.7: taken right after it, Table#seatTurn's extraOrder)
    for (const x of mine) if (x.afterExtra > 0 && !h.eliminated) { h.you.extraTurns += x.afterExtra; for (let i = 0; i < x.afterExtra; i++) (this.extraOrder = this.extraOrder || []).push(h); h.note(`${h.name} takes an extra turn after this one`); }
  }
  /**
   * house playtest A36: the active player left the game during their own turn. The turn goes on without an active player (800.4i):
   * its end step still begins, so the other players' "at the beginning of each end step" abilities trigger and what waits for
   * "the next end step" happens (the turn used to stop where the player died: Bloodchief Ascension and Y'shtola got no end step).
   */
  _turnWithoutPlayer(h) {
    if (this._twp === this.turnId()) return; this._twp = this.turnId();
    for (const v of this.games) { if (v.eliminated) continue; v.note(`  ${h.name} has left the game: the turn goes on to its end step`); break; }
    for (const v of this.games) {
      if (v.eliminated || this.over) continue;
      v.emit('end_step', { controller: 'opp', opp: v.opps.find(p => p.game === h), fwd: true });
      v.flush();
    }
    if (!this.over && h.endStep && h.endStep.length) {
      for (const fn of h.endStep.splice(0)) { const d = fn.delayedBy; if (d && d.g && d.g.eliminated) continue; if (d && d.src) d.g.queueDelayed(d.src, d.text, { run: () => fn() }); else if (!d || !d.g.eliminated) fn(); }
      for (const v of this.games) if (!v.eliminated && !this.over) v.flush();
    }
    if (!this.over) this.settle();
  }
  /** The controlled turn is over (its cleanup step done, or another turn begins): the seat's own pilot decides again. */
  _endCtl() {
    const h = this.ctlNow; if (!h) return;
    this.ctlNow = null;
    if (h.turnCtl) { h.note(`${h.name}'s turn is no longer controlled by ${h.turnCtl.by.name}`); h.turnCtl = null; }
  }
  /** A player's turn begins at the table: day/night, goad and cast bans wear off, the other seats see it as an opponent's turn. */
  _beginTurn(g, extra) {
    this.dayNightStep(this.active);
    { const was = this._turnIdNow; for (const v of this.games) { v.lostLastTurn = was && v.lossKey === was ? v.lossTurn : 0; v.ncHurtLast = !!was && v.ncHurtKey === was; v.crEnteredLast = was && v._tl && v._tl.k === was ? v._tl.entered.map(x => x.obj) : []; } }   // (+ Ephara: creatures that entered under each player's control last turn, Game#turnLog)   // P33d: "if you lost life last turn" (Game#markLoss)
    for (const v of this.games) for (const o of v.bf) if (o.goad && o.goad.by === g && !o.goad.forever && !o.goad.aura && !o.goad.whileCtl && !o.goad.whileCtr) o.goad = null;
    this.active = g; this.turnX = extra ? (this.turnX || 0) + 1 : 0; this._turnIdNow = this.turnId();
    for (const h of this.games) if (h.dirty) h.dirty();   // (c5 Angry Mob, Kaito: a size that holds only during its controller's turn is redone when the turn changes)
    this.monarchAtTurn = this.games.find(v => !v.eliminated && v.you.monarch) || null;
    for (const v of this.games) v.lifeTurnStart = v.you.life;   // T326 day D (Sengir, the Dark Baron: "that player's life total as the turn began", filter.js)   // P31i: "if you were the monarch as the turn began" (Knights of the Black Rose)
    if (this.castBans) this.castBans = this.castBans.filter(b => !(b.nextOf ? b.nextOf === g && b.live : b.ends === 'start' ? b.by === g : b.ends === 'end' ? (b.by.turnSeq || 0) > b.seq : b.by === g && this.round >= b.round + 2) && !b.by.eliminated && !(b.turn && b.turn !== this.turnId()));   // T80: 'start' ends as its maker's next turn begins, 'end' once that turn is over (turnSeq), not by rounds (seat order)
    if (this.castBans) for (const b of this.castBans) if (b.nextOf === g) b.live = true;   // T326 (Azor): that player's next turn has begun
    g.you.protected = false;                                 // "protection from everything until your next turn" ends here
    // T326 (Power Surge: "the number of untapped lands they controlled at the beginning of this turn"): each player's count as
    // the turn begins, before its untap step (filter.js quantity)
    for (const v of this.games) if (!v.eliminated) v.landsAtStart = { key: this._turnIdNow, untapped: v.bf.filter(o => o.zone === 'battlefield' && v.isLandObj(o) && !o.tapped).length };
    for (const v of this.games) if (!v.eliminated) v.handAtStart = { key: this._turnIdNow, n: v.you.hand.length };   // T326 (Mindstorm Crown: filter.js hand_at_start)
    for (const v of this.games) {
      v.turn = this.round;
      if (v === g || v.eliminated) continue;
      v.turnKey = 'o' + g.seat + ':' + this.round; v._phase('opp');
      v.actingOpp = v.opps.find(p => p.game === g);
      v.you.drawnThisTurn = 0; v.you.spellsThisTurn = 0; v.you.instSorcSpellsThisTurn = 0; v.you.castLog = []; v.you.creatureSpellsThisTurn = 0; v.diedThisTurn = 0; v.attackedThisTurn = false; v.oppLossTurn = 0; v.tokensThisTurn = 0; v.lifeGainTurn = 0;
    }
    g.actingOpp = null;
  }
  play() {
    this.timeline = [];
    for (const g of this.games) { g.turn = 0; g.setup(); }
    for (const g of this.games) g.openingHandActions(g === this.games[0]);     // Gemstone Caverns, Leylines: the first seat starts
    const opening = this.log.length;
    // each round is one turn slot per seat; the next seat is the one after the last in turn order (T326 Aeon Engine: this.dir, set
    // as a turn is taken, so the order can reverse mid-round; unreversed this is seat 0, 1, 2, … every round)
    let at = 0;
    for (this.round = 1; this.round <= this.opts.maxTurns; this.round++) {
      for (let slot = 0; slot < this.games.length; slot++) {
        const g = this.games[at], n = this.games.length;
        at = (((g.seat + (this.dir || 1)) % n) + n) % n;
        if (this.over) break;
        if (g.eliminated) continue;
        this.seatTurn(g);
        at = (((g.seat + (this.dir || 1)) % n) + n) % n;   // (the order as it stands after this turn: reversed during it, the seat before is next)
        // One entry per player turn, for the review timeline: where its log ends and how the table stands.
        if (this.opts.trace) this.timeline.push({ round: this.round, seat: g.seat, to: this.log.length,
          life: this.games.map(x => (x.eliminated ? null : x.you.life)),
          creatures: this.games.map(x => (x.eliminated ? 0 : x.bf.filter(o => x.isCreature(o)).length)),
          power: this.games.map(x => (x.eliminated ? 0 : x.bf.reduce((n, o) => n + (x.isCreature(o) ? Math.max(0, x.chars(o).power) : 0), 0))),
          hand: this.games.map(x => (x.eliminated ? 0 : x.you.hand.length)), detail: turnDetail(this, g) });
      }
      if (this.over) break;
      this.note(`   — after turn ${this.round}: ${this.games.map(x => `${x.name.split(',')[0]} ${x.eliminated ? 'out' : x.you.life}`).join(' · ')}`);
    }
    if (!this.over) { this.round = this.opts.maxTurns; this.reason = 'no winner by turn ' + this.opts.maxTurns; }
    this.opening = opening;
    return this;
  }
}

/** The AI's division of a multi-blocker's damage (510.1d): lethal damage to each attacker in turn, the rest to the last. */
/** trip3 (banding, 702.22j-k): `power` damage divided among `objs` by the player `h` controlling them, so that as few die as can
 *  be: each takes what it survives first (the toughest first), the rest on the one of least worth (lowest mana value). `st`: the
 *  creatures' toughness / marked damage as the fight has them (else now); `attackers`: theirs are attacking creatures. */
function bandSplit(h, objs, power, attackers, st) {
  const S = objs.map((o, i) => { const x = st && st[i]; const t = x ? x.t : h.chars(o).toughness, dmg = x ? x.dmg : o.damage || 0; return { i, o, room: x && x.dt ? 0 : Math.max(0, t - dmg - 1), worth: (o.def.mv || 0) + (h.isCreature(o) ? h.chars(o).power : 0) }; });
  const parts = objs.map(() => 0); let left = Math.max(0, power | 0);
  for (const x of S.slice().sort((p, q) => q.room - p.room)) { const g = Math.min(left, x.room); parts[x.i] += g; left -= g; }
  if (left > 0) { const dump = S.slice().sort((p, q) => p.worth - q.worth)[0]; parts[dump.i] += left; }
  return parts;
}
function splitLethal(dg, atts, power) {
  const out = []; let left = power;
  atts.forEach((a, i) => { const h = a.home || dg, c = h.chars(a); const need = Math.max(0, c.toughness - (a.damage || 0)); const give = i === atts.length - 1 ? left : Math.min(left, need); out.push(give); left -= give; });
  return out;
}
/** "This creature / <its name> can block only creatures with flying." on the card's own text. */

module.exports = { bandNamed, typesOk, protHits, colourNow, Table, preventsCombat, lockKinds, protectedFrom, protTexts, colourShield };
// Whether a spell is one a "<kind> spells … can't be countered" static names (read/restriction.js uncSpec): its types, colours and
// creature types (c5c34c, Goldbug); A86: a comma list is any one of its kinds (Taigam), and the spell may be picked out by flash,
// mana value or power (Cunning Nightbonder, Thryx, Spellbreaker Behemoth).
function uncFits(ts, d, item) {
  const tyHit = ts.types.some(t => (t.startsWith('non') ? !d.types.has(t.slice(3)) : d.types.has(t)));
  const sbHit = !!ts.subs && ts.subs.some(t => (d.subLc || []).includes(t) || !!d.changeling);
  const co = !ts.colours.length || ts.colours.some(c => (d.colors || []).includes(c));
  const kind = ts.anyOf ? (tyHit || sbHit) : ((!ts.types.length || tyHit) && (!ts.subs || sbHit));
  if (!kind || !co) return false;
  if (ts.flash && !d.keywords.has('flash')) return false;
  const cmp = (c, v) => (c.op === '>=' ? v >= c.n : v <= c.n);
  if (ts.mv) { const v = (d.mv || 0) + (item.obj.castX || 0); if (!Number.isFinite(v) || !cmp(ts.mv, v)) return false; }
  if (ts.pow) { const v = +d.basePower; if (!Number.isFinite(v) || !cmp(ts.pow, v)) return false; }
  return true;
}
