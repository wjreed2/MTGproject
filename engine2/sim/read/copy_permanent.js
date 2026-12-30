'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// Reader for the parts copy_permanent and clone (P25b, 10 Dec): every wording decision about copying a permanent (707) is
// made here, once, when the card is loaded. The data files the same sentences under either op, so both read the same way
// (read/clone.js re-exports this). effects.js OPS.copy_permanent / OPS.clone, read/replacement.js (the "enter as a copy"
// replacement) and Game#_entered read only the fields written under `e.rd`:
//
//   form   'enter'     "You may have this creature enter as a copy of <what>[, except …]" / "As this enters, you may have it
//                      become a copy of <what> [until end of turn]": a replacement (614.1c); the choice is made as it enters
//                      (Game#_entered), not a target, so hexproof does not stop it
//          'token'     "create a token that's a copy of <what>[, except …]": tokens with the copiable values (707.2) of the
//                      object `copy.of` names (create_token's copy reading, read/create_token.js: of, except, leave, eachOpp)
//          'populate'  populate (701.36a): a copy of a creature token you control; `n` times
//          'each'      "For each <type> you control, create a token that's a copy of it" (Saheeli, the Gifted): `each`
//                      { type, non }, `haste` (those tokens gain haste), `leave` (exiled at the next end step)
//          'one_of_them' "create a token that's a copy of one of them" (Twilight Diviner): one of the permanents that entered
//                      together with the one the trigger is about and meet its head
//   (form 'enter')
//   whose  'you' | 'opp' | 'any'   whose permanents it may copy
//   tapped it enters tapped (Callidus Assassin)
//   untilEot it is a copy only until end of turn (Cursed Mirror)
//   except { notLegendary, pt [p, t] (Quicksilver Gargantuan), addSubs, addTypes, kw [keywords], abilities (quoted: the copier's def.cloneGrants when copies.js took them off the card, else built from the words), counters
//          {kind: n} with `when` 'creature'|'planeswalker' (Spark Double), vehicleCrew }
//   (form 'token')
//   copy, tapped, attacking (create_token's fields); who: 'controller' (the copied permanent's controller creates it)
//   unread the words, when not understood: the handler records a gap (Game#skip) and does nothing, never a guess
//
// parse(def) is called from cards.js; read(e, a, def) is also called lazily (the lock, handlers for effects built at run time).

const CT = require('./create_token');
const norm = s => String(s == null ? '' : s).replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
const lc = s => norm(s).toLowerCase();
const OPS = new Set(['copy_permanent', 'clone']);
const NUM = { once: 1, one: 1, twice: 2, two: 2, three: 3, four: 4, five: 5 };
const TYPES = new Set(['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'permanent', 'equipment', 'vehicle', 'aura']);

/** The "enter as a copy" sentence of a replacement → the enter reading, or { unread }. */
function enterOf(text, def) {
  let s = lc(text).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().replace(/\.$/, '');
  s = s.replace(MN.HEAD, MN.cut);                                       // an ability word (Callidus Assassin's "Polymorphine —")
  const rd = { form: 'enter' };
  // ea806f (The Fourteenth Doctor): "… enter as a copy of <what>. If you do, it gains haste until end of turn": haste for this turn
  // only (Game#_entered: an until-end-of-turn mod), and only when it did copy something
  s = s.replace(/\. if you do, it gains haste until end of turn$/, () => { rd.hasteEot = true; return ''; });
  // T326 (Superior Spider-Man): "… enter as a copy of any creature card in a graveyard, except …. When you do, exile that card.": the
  // card copied is exiled once it has entered (Game#_entered rd.exileCopied)
  s = s.replace(/\. when you do, exile that card$/, () => { rd.exileCopied = true; return ''; });
  // twin (Dominion Saboteur): "… If you do, it enters with additional counters on it equal to the same number and kinds of counters the
  // copied permanent has on it": the copied permanent's counters as it enters (Game#_entered rd.sameCounters)
  s = s.replace(/\. if you do, it enters with additional counters on it equal to the same number and kinds of counters the copied permanent has on it$/, () => { rd.sameCounters = true; return ''; });
  let m = /^(?:you may have )?(?:this [a-z]+|~|it|[a-z0-9' ,.-]+?) enters?( tapped)? as a copy of (.+)$/.exec(s.replace(/^you may have /, ''))
    || /^as (?:this [a-z]+|~|it|[a-z0-9' ,.-]+?) enters(?: the battlefield)?, you may have it become a copy of (.+)$/.exec(s);
  if (!m) return { form: 'enter', unread: 'enter as a copy: ' + s.slice(0, 100) };
  let tail = m.length === 3 ? m[2] : m[1];
  if (m.length === 3 && m[1]) rd.tapped = true;
  if (/^as /.test(s)) { const u = /^(.+?) until end of turn(.*)$/.exec(tail); if (u) { rd.untilEot = true; tail = u[1] + u[2]; } }
  const ex = /^(.+?),? except (.+)$/.exec(tail);
  const what = ex ? ex[1] : tail;
  // what it may copy: "any creature on the battlefield", "a creature you control", "a creature an opponent controls",
  // "an artifact or creature you control", "any artifact or enchantment on the battlefield"
  let wh = what;
  // ea806f (Activated Sleeper, The Fourteenth Doctor): "… card in a graveyard that was put there from the battlefield this turn" /
  // "… from your library this turn": rd.gyBf / rd.gyLib (Game#_entered: the card's gyFromBf / fromLibKey marks)
  { const o = / card in (?:a|your) graveyard that was put there from (the battlefield|your library) this turn$/.exec(wh); if (o) { rd[o[1] === 'the battlefield' ? 'gyBf' : 'gyLib'] = true; wh = wh.slice(0, o.index) + wh.slice(o.index).replace(/ that was put there from .*$/, ''); } }
  if (/ that entered this turn$/.test(wh)) { rd.thisTurn = true; wh = wh.replace(/ that entered this turn$/, ''); }   // Sakashima's Protege
  // T2: "a creature you control with power 4 or greater" (Deceptive Frostkite); "any creature on the battlefield with mana value
  // less than or equal to the amount of mana spent to cast this creature" (Mockingbird): Game#_entered's candidates
  { const pm = / with power (\d+) or greater$/.exec(wh); if (pm) { rd.powerMin = +pm[1]; wh = wh.slice(0, pm.index); } }
  if (/ with mana value less than or equal to the amount of mana spent to cast (?:this creature|~)$/.test(wh)) { rd.mvSpent = true; wh = wh.replace(/ with mana value less than or equal to the amount of mana spent to cast (?:this creature|~)$/, ''); }
  // T178: "any land card in a graveyard" (Echoing Deeps): a CARD in a graveyard is copied (707.2: its copiable values); rd.gy
  // 'any' | 'you' names which graveyards Game#_entered offers
  { const g = / card in (a|your) graveyard$/.exec(wh); if (g) { rd.gy = g[1] === 'your' ? 'you' : 'any'; wh = wh.slice(0, g.index); } }
  // ea806f (The Fourteenth Doctor): "a Doctor card in your graveyard": a card of that subtype, whatever its card type
  { const sg = rd.gy && /^(?:a|an|any) ([a-z]+)$/.exec(wh);
    if (sg && !TYPES.has(sg[1]) && require('./filter').isSub(sg[1])) {
      rd.filter = { sub: [sg[1].charAt(0).toUpperCase() + sg[1].slice(1)] }; rd.whose = 'any';
      if (ex) { const e = exceptEnter(ex[2], def); if (e.unread) return Object.assign(rd, { unread: e.unread }); rd.except = e; }
      return rd;
    } }
  // T326 (The Master, Formed Anew): "a creature card in exile with a takeover counter on it": a CARD in any exile with that counter (rd.exCtr)
  { const x = / card in exile with an? ([a-z]+) counter on it$/.exec(wh); if (x && !rd.gy) { rd.exCtr = x[1]; wh = wh.slice(0, x.index); } }
  // T326 (Jwari Shapeshifter): "any Ally creature on the battlefield": a creature of that subtype
  { const sm = /^(?:a|an|any|another) ([a-z]+) creature ?(on the battlefield|you control|an opponent controls)?$/.exec(wh);
    if (sm && !rd.gy && !TYPES.has(sm[1]) && !/^non/.test(sm[1]) && require('./filter').isSub(sm[1])) {
      rd.filter = { types: ['creature'], sub: [sm[1].charAt(0).toUpperCase() + sm[1].slice(1)] };
      rd.whose = sm[2] === 'you control' ? 'you' : sm[2] === 'an opponent controls' ? 'opp' : 'any';
      if (ex) { const e = exceptEnter(ex[2], def); if (e.unread) return Object.assign(rd, { unread: e.unread }); rd.except = e; }
      return rd;
    } }
  const w = /^(?:a|an|any|another) ((?:non[a-z]+ )*)((?:[a-z]+(?:, | or |, or ))*[a-z]+) ?(on the battlefield|you control|an opponent controls)?$/.exec(wh);
  if ((rd.gy || rd.exCtr) && w && w[3]) return Object.assign(rd, { unread: 'enter as a copy of: ' + what.slice(0, 80) });
  if (!w || !w[2].split(/, or |, | or /).every(x => TYPES.has(x))) return Object.assign(rd, { unread: 'enter as a copy of: ' + what.slice(0, 80) });
  const ts = w[2].split(/, or |, | or /), CARD = ['creature', 'artifact', 'enchantment', 'land', 'planeswalker'];
  rd.filter = ts.includes('permanent') ? { types: ['permanent'] } : Object.assign({ types: ts.filter(x => CARD.includes(x)) }, ts.some(x => !CARD.includes(x)) ? { sub: ts.filter(x => !CARD.includes(x)).map(x => x.charAt(0).toUpperCase() + x.slice(1)) } : {});
  if (!rd.filter.types.length) delete rd.filter.types;
  if (w[1]) rd.non = w[1].trim().split(' ').map(x => x.slice(3));               // "any nonland permanent" (Clever Impersonator)
  rd.whose = w[3] === 'you control' ? 'you' : w[3] === 'an opponent controls' ? 'opp' : 'any';
  if (ex) {
    const e = exceptEnter(ex[2], def);
    if (e.unread) return Object.assign(rd, { unread: e.unread });
    rd.except = e;
  }
  return rd;
}

/** "except …" of a clone (707.9b) → fields Game#_entered applies, or { unread }. */
function exceptEnter(x, def) {
  let t = x.trim();
  const out = {};
  // Imposter Mech: "it's a Vehicle artifact with crew 3 and it loses all other card types"
  { const v = /^it'?s a vehicle artifact with crew (\d+) and it loses all other card types(?:\. \(.*)?$/.exec(t); if (v) { out.vehicleCrew = +v[1]; return out; } }
  // Spark Double: "it enters with an additional +1/+1 counter on it if it's a creature, it enters with an additional loyalty
  // counter on it if it's a planeswalker, and it isn't legendary"
  t = t.replace(/(?:^|,? (?:and )?)it enters with an additional ([+\-\d/a-z]+) counter on it if it'?s an? (creature|planeswalker)/g, (_, k, when) => { (out.counters = out.counters || []).push({ kind: k, when }); return ''; }).replace(/^,?\s*(?:and )?/, '').trim();
  if (!t) return out;
  // "it has Sakashima's other abilities" (Sakashima of a Thousand Faces): the copier keeps its own other abilities
  if (/^it has [a-z0-9' ,.-]+'s other abilities$/.test(t)) { out.keepOwn = true; return out; }
  // Vizier of Many Faces: "if this creature was embalmed, the token has no mana cost, it's white, and it's a Zombie …": only
  // an embalmed token's exception (Game#_entered never makes a token a clone); a cast Vizier has none
  if (/^if this creature was embalmed, the token\b/.test(t)) { out.ifEmbalmed = true; return out; }
  // e2 (Undercover Operative): "it enters with a shield counter on it if you control that creature": only when the creature it
  // copies is yours (Game#_entered counters when 'yours')
  t = t.replace(/(?:^|,? (?:and )?)it enters with an? ([+\-\d/a-z]+) counter on it if you control that creature/, (_, k) => { (out.counters = out.counters || []).push({ kind: k, when: 'yours' }); return ''; }).replace(/^,?\s*(?:and )?/, '').trim();
  if (!t) return out;
  // e2 (Moritte of the Frost): "…, and, if it's a creature, it enters with two additional +1/+1 counters on it and has changeling":
  // the counters and changeling only for a creature (Game#_entered counters when 'creature' n, changelingIfCreature)
  t = t.replace(/,? and, if it'?s a creature, it enters with (an?|two|three) additional ([+\-\d/a-z]+) counters? on it( and has changeling)?$/, (_, n, k, ch) => { (out.counters = out.counters || []).push({ kind: k, when: 'creature', n: { a: 1, an: 1, two: 2, three: 3 }[n] }); if (ch) out.changelingIfCreature = true; return ''; }).trim();
  if (!t) return out;
  // T2: "it enters with X additional +1/+1 counters on it" (Altered Ego): X as it was cast (Game#cast obj.paidX)
  t = t.replace(/(?:^|,? (?:and )?)it enters with x additional ([+\-\d/a-z]+) counters on it/, (_, k) => { out.xCounters = k; return ''; }).replace(/^,?\s*(?:and )?/, '').trim();
  if (!t) return out;
  // ea806f (Vesuvan Doppelganger): "it doesn't copy that creature's color[ and …]": the copy keeps the copier's own colours (707.9b;
  // Game#_entered keepColor)
  t = t.replace(/^it doesn'?t copy that creature'?s colou?r(?:,? and |$)/, () => { out.keepColor = true; return ''; }).trim();
  if (!t) return out;
  // ea806f (Hulking Metamorph): "…, and its power and toughness are equal to this creature's power and toughness": the copier's own
  // P/T as it was cast (prototyped or not; Game#_entered ptOwn)
  t = t.replace(/,? and its power and toughness are equal to this creature's power and toughness$/, () => { out.ptOwn = true; return ''; }).trim();
  if (!t) return out;
  // T2: "his name is …" (Chameleon), an elided subject after a comma ("it isn't legendary, is an artifact …, and has myriad":
  // Auton Soldier)
  t = t.replace(/^(?:his|her) name is /, 'its name is ').replace(/, (?=(?:is|has) )/g, ', it ');
  t = t.replace(/ and (?:he|she)'?s /, " and it's ").replace(/ in addition to (?:his|her) other types$/, ' in addition to its other types');   // T326 (Superior Spider-Man)
  // e3e415 (Voq, Torchbearer: "except he's a Klingon Spy in addition to his other types and has menace"): the pronouns at the start, before "and has"
  t = t.replace(/^(?:he|she)'?s /, "it's ").replace(/ in addition to (?:his|her) other types(?= and has )/, ' in addition to its other types');
  // T178: "it has vanishing 3 if that creature doesn't have vanishing" (Flesh Duplicate): the keyword with its number, only when
  // the copied creature lacks it (Game#_entered kwIfNot: the keyword's triggers and its time counters as it enters)
  { const v = /^it has (vanishing) (\d+) if that creature doesn'?t have \1$/.exec(t); if (v) { out.kwIfNot = { kw: v[1], n: +v[2] }; return out; } }
  // "it has "…": the quoted ability is the copy's (copies.js took it off the card as def.cloneGrants)
  const r = CT.exceptOf(t);
  if (r.unread) return r;
  // (T2: its name, legendary, and card types that replace its own: "it's an artifact" with "(It's not a creature.)", Machine
  // God's Effigy; Game#_entered applies them)
  if (r.addSubs && r.addSubs.includes('snow')) { r.addSubs = r.addSubs.filter(x => x !== 'snow'); if (!r.addSubs.length) delete r.addSubs; r.snow = true; }   // e2 (Moritte): "snow in addition to its other types" (a supertype)
  for (const k of Object.keys(r)) if (!['notLegendary', 'addSubs', 'addTypes', 'kw', 'abilities', 'pt', 'name', 'legendary', 'types', 'snow', 'addColors'].includes(k)) return { unread: 'except: ' + t.slice(0, 80) };   // (ea806f addColors: Lazotep Convert's "4/4 black Zombie in addition to its other colors and types")
  if (r.types && (r.subs || r.colors)) return { unread: 'except: ' + t.slice(0, 80) };
  if (r.addSubs && r.addSubs.includes('legendary')) { r.addSubs = r.addSubs.filter(x => x !== 'legendary'); if (!r.addSubs.length) delete r.addSubs; r.legendary = true; }   // "it's legendary in addition to its other types" (a supertype)
  return Object.assign(out, r);
}

function read(e, a, def, where, ptext, prev, effs) {
  if (!e || !OPS.has(e.op)) return null;
  const text = norm(e.text), at = norm(a && a.text);
  const key = e.op + '|' + text + '|' + at.length + '|' + ((e.target && e.target.who) || '');
  if (e.rd && e.rd.key === key) return e.rd;
  const rd = e.rd = { key, form: null };
  // e3e415 (Volatile Chimera: "Choose a card at random you exiled with cards named ~. This creature becomes a copy of that card, …"):
  // that exile is the draft paragraph's (read/draft.js); the sim drafts nothing, so no card was exiled and nothing is copied
  if (require('./draft').noted(e.text || (a && a.text))) { rd.form = 'by'; rd.by = 'draft'; return rd; }
  let t = lc(text).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:then |and )/, '').replace(/\.$/, '');
  const aw = lc(at).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  // T326 (Jace, Cunning Castaway): the data's words hold only the exception ("except they're not legendary") of the ability's one
  // sentence "create two tokens that are copies of <this>, except …": the whole sentence is this copy's (707.9b)
  if (/^except\b/.test(t)) { const m = /^(?:[^:]*: )?(create (?:a|an|one|two|three|four|five|x) tokens? that(?:'s| are) (?:a )?cop(?:y|ies) of [^,.]+), (except [^.]+)\.?$/.exec(aw); if (m && m[2] === t) { t = m[1] + ', ' + m[2]; rd.wide = t; } }
  const unread = w => { rd.unread = String(w).slice(0, 140); return rd; };
  where = where || (a && a.kind === 'replacement' ? 'replacement' : a && a.kind === 'triggered' ? 'triggered' : a ? a.kind : '');
  // ── e2 (Assimilation Aegis): "Whenever this Equipment becomes attached to a creature, for as long as this Equipment remains
  //    attached to it, that creature becomes a copy of a creature card exiled with this Equipment": the creature it is attached to,
  //    a copy while it stays attached (copy-fx.js until.attachedBy); the data's condition is the duration (condRead) ──
  if (/^that creature becomes a copy of a creature card exiled with (?:this equipment|~)$/.test(t) && /^whenever (?:this equipment|~) becomes attached to a creature, for as long as (?:this equipment|~) remains attached to it, that creature becomes a copy\b/.test(aw)) {
    rd.form = 'become_attached'; rd.condRead = true; return rd; }
  // c5c34c (Dinosaur Headdress): "As this Equipment becomes attached to a creature, choose an exiled creature card used to craft this
  // Equipment. Equipped creature is a copy of the chosen card.": as it becomes attached (Game#attachCheck runs it), the creature it is
  // attached to, a copy of one of its craft materials while it stays attached (rd.crafted: the cards obj.craftedWith in exile)
  if (/^as (?:this equipment|~) becomes attached to a creature, choose an exiled creature card used to craft (?:this equipment|~)\. equipped creature is a copy of the (?:last )?chosen card\.?$/.test(aw.replace(/\s+/g, ' ').trim())) {
    rd.form = 'become_attached'; rd.crafted = true; rd.asAttach = true; return rd; }
  // (e2 Blade of Shared Souls: "…, for as long as this Equipment remains attached to it, you may have that creature become a copy
  // of another target creature you control": the same duration, of the effect's own target (chosen as the trigger goes on the
  // stack; 115.1), the creature it is attached to asked first)
  if (/^for as long as (?:this equipment|~) remains attached to it, you may have that creature become a copy of another target creature you control$/.test(t) && /^whenever (?:this equipment|~) becomes attached to a creature,/.test(aw) && e.target && e.target.n_targets === 1) {
    rd.form = 'become_attached'; rd.condRead = true; rd.ofTarget = true; rd.may = true; return rd; }
  // ── T169: "[As long as this Equipment is attached to a creature, ]the first time you would create one or more tokens each turn,
  //    you may instead create that many tokens that are copies of equipped creature / enchanted permanent" (Mirrormind Crown,
  //    Moonlit Meditation; 614.1a): form 'first_tokens' (Game#rules tokenCopyFirst, effects.js makeTokens) ──
  { const ft = a && a.kind === 'replacement' && /^(as long as this equipment is attached to a creature, )?the first time you would create one or more tokens each turn, you may instead create that many tokens that are copies of (equipped creature|enchanted permanent)\.?$/.exec(aw);
    if (ft) { rd.form = 'first_tokens'; rd.may = true; rd.hostCreature = !!ft[1] || ft[2] === 'equipped creature'; return rd; } }
  // T326 (Esix, Fractal Bloom): "The first time you would create one or more tokens during each of your turns, you may instead choose a
  // creature other than Esix and create that many tokens that are copies of that creature.": the same replacement, only in its
  // controller's turns, the creature chosen as it applies (any creature but the source; rd.choose, rd.myTurn)
  if (a && a.kind === 'replacement' && /^the first time you would create one or more tokens during each of your turns, you may instead choose a creature other than [^,.]+? and create that many tokens that are copies of that creature\.?$/.test(aw)) {
    rd.form = 'first_tokens'; rd.may = true; rd.choose = true; rd.myTurn = true; return rd; }
  // ── T326 (Infinite Reflection): "When this Aura enters attached to a creature, each other nontoken creature you control becomes a copy
  //    of that creature." (effects.js others_into_host: the creature it is attached to, 707.2 for good) and "Nontoken creatures you control
  //    enter as a copy of enchanted creature." (614.1c on every other nontoken creature of yours entering: Game#_entered, othersEnterHost) ──
  // ── ea806f (Secret Invasion): "When this Aura enters, exile up to one target creature other than enchanted creature until this Aura
  //    leaves the battlefield. Enchanted creature becomes a copy of that creature until this Aura leaves the battlefield.": the creature
  //    the exile took (608.2h: as it last existed), on the Aura's host, for as long as the Aura stays on the battlefield: form 'aura_host'
  if (t === 'enchanted creature becomes a copy of that creature until this aura leaves the battlefield' && prev && prev.op === 'exile' && prev.target && prev.target.n_targets) { rd.form = 'aura_host'; return rd; }
  if (a && a.kind === 'triggered' && t === 'each other nontoken creature you control becomes a copy of that creature' && /^when (?:this aura|~) enters attached to a creature, /.test(aw)) { rd.form = 'others_into_host'; return rd; }
  // ── c5 (Essence of the Wild): "Creatures you control enter as a copy of this creature." (614.1c on every creature of yours entering,
  //    tokens too: Game#_entered othersEnterSelf) ──
  if (a && a.kind === 'replacement' && t === 'enter as a copy of this creature' && aw.replace(/\.$/, '') === 'creatures you control enter as a copy of this creature') { rd.form = 'others_enter_self'; return rd; }
  if (a && a.kind === 'replacement' && t === 'enter as a copy of enchanted creature' && aw.replace(/\.$/, '') === 'nontoken creatures you control enter as a copy of enchanted creature') { rd.form = 'others_enter_host'; return rd; }
  // ── T326 (Vesuvan Shapeshifter): "As this creature enters or is turned face up, you may choose another creature on the battlefield. If
  //    you do, until this creature is turned face down, it becomes a copy of that creature, except it has "…"": the enter copy's reading
  //    of those words (Game#_entered), the same choice as it is turned face up (rd.faceUp: Game#turnFaceUp faceUpCopy); the copy lasts
  //    until it is turned face down (Game#turnFaceDown ends it) ──
  { const VS = /^as this creature enters or is turned face up, you may choose another creature on the battlefield\. if you do, until this creature is turned face down, it becomes a copy of that creature(, except .+)?\.?$/.exec(aw);
    if (a && a.kind === 'replacement' && VS) { const r = enterOf('as this creature enters, you may have it become a copy of another creature on the battlefield' + (VS[1] || ''), def);
      Object.assign(rd, r, { key, faceUp: true }); return rd; } }
  // ── "enter as a copy of" (a replacement, 614.1c) ──
  if ((a && a.kind === 'replacement') && /\benters? (?:tapped )?as a copy of\b|\bas [^,]+ enters[^,]*, you may have it become a copy of\b/.test(aw)) {
    const line = String(a.text || '').split('\n').find(l => /\benters? (?:tapped )?as a copy of\b|you may have it become a copy of\b/i.test(l)) || a.text;
    const r = enterOf(line, def);
    Object.assign(rd, r, { key });
    return rd;
  }
  // ── T326 (Metamorphic Alteration): "As this Aura enters, choose a creature. Enchanted creature is a copy of the chosen creature."
  //    the choice made as it enters (read/choose.js any_creature: obj.chosenCopyBase, its copiable values then); Game#sba makes the
  //    enchanted creature a copy while the Aura stays attached to it (copy-fx.js attachedBy) ──
  if (a && a.kind === 'static' && t === 'enchanted creature is a copy of the chosen creature' && require('./choose').enterChoices(def).some(c => c && c.kind === 'any_creature')) { rd.form = 'aura_chosen'; return rd; }
  if (/\benters? (?:tapped )?as a copy of\b/.test(t || aw)) return unread('enter as a copy (not a replacement of this card): ' + (t || aw));
  // ── T178: "Choose target nonlegendary creature. The next time one or more creatures or planeswalkers enter this turn, they
  //    enter as copies of the chosen creature." (Mystic Reflection; 614.1c, 707.2): form 'next_enter', rd.types what entering is
  //    replaced; the condition is this sentence's own timing (condRead). effects.js copyPermanent sets Table#nextEnterCopy,
  //    Game#_entered applies it to everything entering in that one event (Table#settleSeq batch) ──
  { const ne = /^choose target ((?:non[a-z]+ )?creature)\. the next time one or more ((?:creatures|planeswalkers|artifacts|enchantments)(?:(?:,| or|, or) (?:creatures|planeswalkers|artifacts|enchantments))*) enter this turn, they enter as copies of the chosen creature$/.exec(t);
    if (ne && e.target && e.target.n_targets === 1) { rd.form = 'next_enter'; rd.types = ne[2].split(/, or |, | or /).map(x => x.replace(/s$/, '')); rd.condRead = true; return rd; } }
  // ── T326: "that creature becomes a copy of this creature" (Permeating Mass: the creature the trigger's damage was dealt to) /
  //    "it becomes a copy of this creature" (The Flood of Mars: what the effect before it chose); 707.2, no duration: for good ──
  { const ib = /^(that creature|it) becomes a copy of (?:this creature|~)$/.exec(t.split(lc(def && def.name || '\u0000')).join('~'));
    if (ib) {
      const tr = a && a.kind === 'triggered' && a.trigger, dmg = tr && /^(?:deal_combat_damage|deals_damage)$/.test(tr.event) && /\bdeals (?:combat )?damage to a creature\b/.test(aw);
      if (ib[1] === 'that creature' && dmg) { rd.form = 'into_this'; rd.who = 'dealt'; return rd; }
      if (prev && prev.target && prev.target.n_targets) { rd.form = 'into_this'; rd.who = 'prev'; return rd; }
      return unread('becomes a copy of this creature: no creature named before: ' + t);
    } }
  // ── populate (701.36a) ──
  { const p = /^(?:then )?populate(?: (once|twice|two times|three times|\d+ times|n times|x times))?\b/.exec(t) || (!t && /^(?:then )?populate(?: (once|twice|two times|three times|\d+ times|x times))?\.?$/.exec(aw)) || (String(e.keyword || '').toLowerCase() === 'populate' ? [] : null);
    if (p) {
      rd.form = 'populate';
      const k = p[1] ? p[1].replace(/ times$/, '') : null;
      rd.n = k == null ? 1 : /^\d+$/.test(k) ? +k : k === 'x' ? 'x' : NUM[k] || null;   // K3: 'Populate X times' (Full Flowering): X as cast
      if (rd.n == null) return unread('populate: ' + t);
      return rd;
    } }
  // ── T326 (Kaya, Spirits' Justice): "you may choose a creature card from among them. Until end of turn, target token you control
  //    becomes a copy of it[, except it has flying]" after an exile batch trigger (read/trigger_exiled.js): one creature card of the
  //    batch (in exile now), chosen as it resolves; the target token becomes a copy of it until end of turn (707.2, 707.9b); the
  //    exception is the data's next effect (grant_keyword lastRef) or this one's (form 'batch_card_token') ──
  if (/^you may choose a creature card from among them\. until end of turn, target token you control becomes a copy of it$/.test(t) && a && a.trigger && a.trigger.event === 'exiled') {
    rd.form = 'batch_card_token'; rd.until = 'eot'; rd.may = true;
    const xm = /, except (it has [a-z ]+)\.?$/.exec(lc(a.text || '')); if (xm) { const x = CT.exceptOf(xm[1]); if (x.unread || Object.keys(x).some(k => k !== 'kw')) return unread('becomes a copy, except: ' + xm[1]); rd.except = x; }
    return rd;
  }
  // ── "this creature becomes a copy of [another] target <type> [you control] [until end of turn][, except its name is ~ and it
  //    has this ability]" (707.2 on itself: Sunfrill Imitator, Mirage Mirror, Shameless Charlatan): form 'become' ──
  // c5c34c (Mindlink Mech): "until end of turn, this Vehicle becomes a copy of target nonlegendary creature that crewed it this turn, except …":
  // the duration first, and the target's "that crewed it this turn" (filter.js, Game#crew crewersTurn) left to the target's own filter
  { let lead = false; let bt = t.replace(/^\{[^:]*:\s*/, '').replace(/^(?:[^:]*: )/, '');
    if (/^until end of turn, this vehicle becomes a copy of target /.test(bt)) { bt = bt.replace(/^until end of turn, /, ''); lead = true; }
    // c5c34c (Tilonalli's Skinshifter): "Whenever this creature attacks, it becomes a copy of another target nonlegendary attacking
    // creature until end of turn.": the attack trigger's head set aside; "attacking" is the target's own filter word (filter.js)
    if (a && a.kind === 'triggered' && a.trigger && a.trigger.event === 'attack' && (!bt || /^whenever this creature attacks, it becomes a copy\b/.test(bt)) && /^whenever this creature attacks, it becomes a copy of another target nonlegendary attacking creature until end of turn\.?$/.test(aw)) bt = 'it becomes a copy of another target nonlegendary creature until end of turn';
    if (/ that crewed it this turn(?=,|$)/.test(bt) && e.target && /\bthat crewed it this turn$/.test(lc((e.target.object || {}).text || ''))) bt = bt.replace(/ that crewed it this turn(?=,|$)/, '');
    const b = /^(?:you may have )?(?:this (?:creature|artifact|land|enchantment|vehicle)|it|~)(?: become|( becomes)) a copy of (another )?target ((?:non[a-z]+ )?(?:[a-z]+(?:, | or |, or ))*[a-z]+)( you control)?( until end of turn)?(?:, except (.+))?$/.exec(bt);
    if (b && e.target && e.target.n_targets) {
      rd.form = 'become'; rd.may = /^you may\b/.test(bt); rd.other = !!b[2]; rd.until = b[5] || lead ? 'eot' : null;
      if (b[6] && /"/.test(b[6])) { const bw = becomeOf(t, def, e, prev, text + '\n' + at); if (bw && !bw.unread) { Object.assign(rd, bw); return rd; } return unread((bw && bw.unread) || 'becomes a copy, except: ' + b[6]); }   // T240: a quoted ability (Aurora Shifter)
      if (b[6]) { const parts = b[6].split(/,? and (?=it has |its name )/);
        for (const x of parts) { if (/^its name is [a-z0-9' ,-]+$/.test(x)) rd.keepName = true; else if (/^it has this ability$/.test(x)) rd.thisAbility = true; else if (/^it doesn'?t copy that creature'?s colou?r$/.test(x)) rd.keepColor = true; else {   // (ea806f keepColor: Vesuvan Doppelganger)
          // (T326: a type exception, "except it isn't legendary and it's a Robot artifact in addition to its other types" (Shore
          // Leave Planet): the wider reading's (create_token.js exceptOf, 707.9b))
          const bw = becomeOf(t, def, e, prev, text + '\n' + at); if (bw && !bw.unread) { delete rd.keepName; delete rd.thisAbility; Object.assign(rd, bw); return rd; }
          return unread((bw && bw.unread) || 'becomes a copy, except: ' + x); } } }
      return rd;
    } }
  // ── c5c34c (Cytoshape): "Choose a nonlegendary creature on the battlefield. Target creature becomes a copy of that creature until end
  //    of turn.": the target chosen on the stack, the creature it copies chosen as it resolves (no target; 707.2) (effects.js
  //    become_chosen) ──
  if (/^(?:choose a nonlegendary creature on the battlefield\. )?target creature becomes a copy of that creature until end of turn\.?$/.test(t) && /^choose a nonlegendary creature on the battlefield\. target creature becomes a copy of that creature until end of turn\.?$/.test(lc(at || text || '').trim()) && e.target && e.target.n_targets === 1) {
    rd.form = 'become_chosen'; rd.until = 'eot'; rd.nonlegendary = true; return rd; }
  // ── c5c34c (The Myriad Pools): "Whenever you cast a permanent spell using mana produced by The Myriad Pools, up to one other target
  //    permanent you control becomes a copy of that spell until end of turn.": the spell's copiable values (707.2, 707.10: a copy of a
  //    permanent spell becomes a copy of that card) on the target until end of turn (effects.js become_spell) ──
  if (/^up to one other target permanent you control becomes a copy of that spell until end of turn$/.test(t) && a && a.kind === 'triggered' && a.trigger && a.trigger.event === 'cast_spell') {
    rd.form = 'become_spell'; rd.until = 'eot'; return rd; }
  // ── c5c34c (The Animus): "{T}: Until your next turn, target legendary creature you control becomes a copy of target creature card in
  //    exile with a memory counter on it. Activate only as a sorcery.": the second target a card in any exile with that counter (effects.js
  //    become_target rd.second.exCtr; 707.2, 611.2b) ──
  if (/^target legendary creature you control becomes a copy of target creature card in exile with a memory counter on it$/.test(t) && /^\{t\}: until your next turn, target legendary creature you control becomes a copy of target creature card in exile with a memory counter on it\. activate only as a sorcery\.?$/.test(aw)) {
    rd.form = 'become_target'; rd.first = { types: ['creature'], you: true, legendary: true }; rd.second = { types: ['creature'], exCtr: 'memory' }; rd.until = 'next_turn'; return rd; }
  // ── T178: "Target artifact you control becomes a copy of another target artifact or creature you control until end of turn,
  //    except it's an artifact in addition to its other types" (Saheeli, Sublime Artificer; 707.2, 707.9b): two targets, the
  //    first becomes a copy of the second: form 'become_target' (first { types, you }, second { types, you }, until, except) ──
  // (T234: "Target Shapeshifter becomes a copy of target creature until your next turn" (Shapesharer): a creature type for the
  //  first target, "target" without "another" (115.3: the same object may be chosen for both words; a copy of itself changes
  //  nothing, so the pick avoids it), and the duration "until your next turn" (611.2b))
  // (T326: "a second target" (Shuri, Wakandan Inventor), a first target of two types "target artifact or creature" (True
  //  Polymorph: the data counts both targets on the one effect))
  // ── T326 (Gwyndala, the Progeny): "{2}: Each Equipment token you control becomes a copy of target Equipment you control until end of
  //    turn.": every Equipment token of this player's copies the one target (707.2; effects.js become_each_tok) ──
  if (/^each equipment token you control becomes a copy of target equipment you control(?: until end of turn)?\.?$/.test(t) && e.target && e.target.n_targets === 1 && (e.duration === 'eot' || / until end of turn\.?$/.test(t))) {
    rd.form = 'become_each_tok'; rd.until = 'eot'; return rd; }
  { const bt = /^target ((?:non[a-z]+ )?[a-z]+(?: or [a-z]+)?)( you control)? becomes a copy of (another |a second )?target ((?:[a-z]+(?:, | or |, or ))*[a-z]+)( you control)?( until end of turn| until your next turn)?(?:, except (.+))?$/.exec(t);
    if (bt && e.target && (e.target.n_targets === 1 || e.target.n_targets === 2)) {
      const ty = x => x.split(/, or |, | or /), ok = x => ['artifact', 'creature', 'enchantment', 'land', 'permanent'].includes(x);
      const SUB = /^[a-z]+$/;   // any other one-word noun is a subtype (a creature type: F.hasSub, changeling included)
      if (/ or /.test(bt[1]) && !ty(bt[1]).every(ok)) return unread('becomes a copy of another target: ' + t);
      if (!(ok(bt[1]) || SUB.test(bt[1]) || / or /.test(bt[1])) || !ty(bt[4]).every(ok)) return unread('becomes a copy of another target: ' + t);
      rd.form = 'become_target'; rd.first = / or /.test(bt[1]) ? { types: ty(bt[1]), you: !!bt[2] } : ok(bt[1]) ? { types: [bt[1]], you: !!bt[2] } : { types: ['creature'], sub: bt[1], you: !!bt[2] }; rd.second = { types: ty(bt[4]), you: !!bt[5] };
      rd.until = !bt[6] ? null : bt[6] === ' until end of turn' ? 'eot' : 'next_turn';
      if (bt[7]) { const x = CT.exceptOf(bt[7]); if (x.unread || Object.keys(x).some(k => !['addTypes', 'notLegendary', 'kw'].includes(k))) return unread('becomes a copy, except: ' + bt[7]); rd.except = x; }
      return rd;
    } }
  // c5c34c (Volrath's Shapeshifter): "As long as the top card of your graveyard is a creature card, this creature has the full text of that
  // card and has the text "{2}: Discard a card."": Game#gyTopShapes keeps it a copy of that card (its "{2}: Discard a card." added) while
  // it is the top one (copy-fx.js until.gyTop); the data's condition is that duration
  if (/^this creature has the full text of that card$/.test(t) && a && a.kind === 'static' && e.condition && /^as long as the top card of your graveyard is a creature card$/i.test(String(e.condition.text || '').trim())) { rd.form = 'gy_top_text'; rd.condRead = true; return rd; }
  // c5c34c (Olag, Ludevic's Hubris): "As this creature transforms into Olag, it becomes a copy of a creature card exiled with it, except its
  // name is Olag, …, it's 4/4, and it's a legendary blue and black Zombie in addition to its other colors and types": as it turns up
  // (Game#transform), a copy of one of the cards exiled with it (effects.js clone 'become_exiled')
  { const bx = /^it becomes a copy of a creature card exiled with it, except (.+)$/.exec(t);
    if (bx && a && a.kind === 'replacement' && /^as (?:this creature|~) transforms into /.test(aw)) {
      const x = CT.exceptOf(bx[1]); if (x.unread) return unread('becomes a copy, except: ' + bx[1]);
      if (x.addSubs && x.addSubs.includes('legendary')) { x.addSubs = x.addSubs.filter(y => y !== 'legendary'); if (!x.addSubs.length) delete x.addSubs; x.legendary = true; }
      if (Object.keys(x).some(k => !['name', 'pt', 'addColors', 'addSubs', 'legendary'].includes(k))) return unread('becomes a copy, except: ' + bx[1]);
      rd.form = 'become_exiled'; rd.except = x; return rd; } }
  // ── T11: the wider "becomes a copy" family (707.2 on itself): the ability's own words when the effect has none (Thespian's
  //    Stage), the card's name as the subject (Irma, Gogo, Sarkhan), "up to one other target", a card in your graveyard
  //    (Shifting Woodland; "with mana value X": Likeness Looter), "a copy of it" (the trigger's object: Sarkhan; the effect's own
  //    target: Court of Vantress), and exceptions (its name, this ability, keywords, types: 707.9b) ──
  // (T11: an effect whose own words are only the target phrase, "target nontoken artifact you control with mana value X" (The
  // Mycosynth Gardens): the ability's sentence)
  // (T326: the data cut the sentence's exception off the effect ("this creature becomes a copy of that card until end of turn"
  // + ", except it has flying", Vesuvan Drifter): the ability's own sentence, to its end)
  { const ex = t && /\bbecomes? a copy of\b/.test(t) && aw.indexOf(t + ', except ') >= 0 ? aw.slice(aw.indexOf(t)).split(/\.(?:\s|$)/)[0] : null;
    let tx = ex && !/\bexcept\b[^.]*\bbecomes? a copy of\b/.test(ex.slice(t.length)) ? ex : t;
    // (T326: the data cut the subject off ("becomes a copy of up to one target artifact, …", Absorbing Man): the ability's sentence)
    if (tx && /^becomes? a copy of\b/.test(tx) && aw.includes(tx) && !/\bbecomes? a copy of\b[^.]*\bbecomes? a copy of\b/.test(aw)) tx = oneSentence(aw);
    // (and a duration the data cut off the front: "{1}: Until end of turn, this artifact becomes a copy of …" (Mirror of the
    // Forebears): without it the copy would last for good)
    if (tx && /\bbecomes? a copy of\b/.test(tx) && !/^until /.test(tx)) { const i = aw.indexOf(tx), du = i > 0 ? /(?:^|[.:]\s*)(until (?:end of turn|your next turn), )$/.exec(aw.slice(0, i)) : null; if (du) tx = du[1] + tx; }
    const bw = becomeOf(tx && /\bbecomes? a copy of\b/.test(tx) ? tx : (/\bbecomes? a copy of\b/.test(aw) && !/\bbecomes? a copy of\b[^.]*\bbecomes? a copy of\b/.test(aw) ? oneSentence(aw) : t), def, e, prev, text + '\n' + at);
    if (bw) { if (bw.unread) return unread(bw.unread); Object.assign(rd, bw);
      // a "you may have ~ become …" branch around this one effect (Sarkhan): runList asks no branch with one step, so the copy asks
      if (!rd.may && ptext && /^you may have\b/i.test(norm(ptext)) && lc(ptext).includes(t.slice(0, 30))) rd.may = true;
      return rd; } }
  // ── T11: "each other creature [you control] becomes a copy of that creature [until end of turn][, except it isn't legendary]"
  //    (Nanogene Conversion, Naga Fleshcrafter: the creature an effect before it chose); "you may choose a token you control. if
  //    you do, each other token you control becomes a copy of that token" (Brudiclad: chosen as it resolves) ──
  { const eb = /^(?:(you may )?choose a token you control\. if you do, )?each other (creature|token)( you control)? becomes? a copy of that (?:creature|token)( until end of turn)?(?:, except (it isn't legendary))?$/.exec(t);
    if (eb && (eb[2] === 'token') === !!(/^(?:you may )?choose a token/.test(t))) {
      rd.form = 'each_become'; rd.scope = { you: !!eb[3], token: eb[2] === 'token' }; rd.until = eb[4] ? 'eot' : null;
      if (eb[5]) rd.except = { notLegendary: true };
      if (/^(?:you may )?choose a token/.test(t)) { rd.choose = true; rd.may = !!eb[1]; }
      else if (!prev || !prev.target || !prev.target.n_targets) return unread('becomes a copy of that creature: no creature chosen before: ' + t);
      return rd;
    }
    // T234: the same rule over other kinds of permanent, with the creature chosen in the same effect (707.2 for each of them):
    //   "Choose target artifact you control. Each other artifact you control becomes a copy of that artifact until end of turn."
    //   (Masterful Replication: a target); "Choose a creature you control. Each other creature you control becomes a copy of that
    //   creature until end of turn." (Sakashima's Will: chosen as it resolves); "Each nonland permanent you control becomes a copy
    //   of target non-Aura permanent." (Mirrorform); "Shards you control become copies of it until the next end step." (Niko,
    //   Light of Hope: what the effect before it chose, as it last existed if it has left: 608.2h)
    const K = '(creature|artifact|enchantment|land|permanent)';
    // (e2 Augmenter Pugilist // Echoing Equation: "… becomes a copy of it until end of turn, except those creatures aren't legendary
    // [if the chosen creature is legendary]": not legendary (when the chosen one is not, the copies are not either))
    const ca = new RegExp('^choose (target|an?) ' + K + ' you control\\. each other \\2 you control becomes a copy of (?:that \\2|it)( until end of turn)?(, except those [a-z]+s aren\'t legendary(?: if the chosen [a-z]+ is legendary)?)?$').exec(t);
    const scopeOnly = !!(e.target && !e.target.n_targets && e.target.object && e.target.object.all && e.target.object.other);   // (Echoing Equation: the data filed the "each other" scope as the target; the chosen one is the effect's own target)
    if (ca && (ca[1] === 'target' ? !!(e.target && (e.target.n_targets === 1 || scopeOnly)) : !(e.target && e.target.n_targets === 1))) {
      rd.form = 'each_become'; rd.scope = { you: true, types: [ca[2]] }; rd.until = ca[3] ? 'eot' : null;
      if (ca[4]) rd.except = { notLegendary: true };
      if (ca[1] === 'target') rd.ownTarget = { types: [ca[2]] }; else rd.choose = { types: [ca[2]] };
      return rd;
    }
    // (e2 March from Velis Vel: "Choose a nonbasic land type. Each land you control of that type becomes a copy of target creature
    // you control until end of turn": the type chosen as it resolves (effects.js scope.landType), the copies' haste the next
    // effect's (read/grant_keyword.js lastRef))
    const mv = /^choose a nonbasic land type\. each land you control of that type becomes a copy of target creature you control( until end of turn)?$/.exec(t);
    if (mv && e.target && e.target.n_targets === 1) { rd.form = 'each_become'; rd.scope = { you: true, types: ['land'], landType: 'nonbasic' }; rd.until = mv[1] ? 'eot' : null; rd.ownTarget = { types: ['creature'] }; return rd; }
    const cm = new RegExp('^each ((?:non[a-z]+ )*)' + K + ' you control becomes a copy of target ((?:non-?[a-z]+ )*)' + K + '( until end of turn)?$').exec(t);
    if (cm && e.target && e.target.n_targets === 1) {
      rd.form = 'each_become'; rd.scope = { you: true, types: [cm[2]], non: cm[1].trim() ? cm[1].trim().split(' ').map(x => x.slice(3)) : [], self: true }; rd.until = cm[5] ? 'eot' : null;
      rd.ownTarget = { types: [cm[4]], non: cm[3].trim() ? cm[3].trim().split(' ').map(x => x.replace(/^non-?/, '')) : [] };
      return rd;
    }
    // (T326: "Each other creature becomes a copy of target nonlegendary creature until end of turn" (Mirrorweave): every player's,
    //  the target's own controller's included; the data filed the target as the group)
    const cw = new RegExp('^each other ' + K + ' becomes a copy of target ((?:non-?[a-z]+ )*)' + K + '( until end of turn)?$').exec(t);
    if (cw && e.target && e.target.object && (e.target.n_targets === 1 || e.target.object.all)) {
      rd.form = 'each_become'; rd.scope = { you: false, types: [cw[1]], non: [] }; rd.until = cw[4] ? 'eot' : null;
      rd.ownTarget = { types: [cw[3]], non: cw[2].trim() ? cw[2].trim().split(' ').map(x => x.replace(/^non-?/, '')) : [] };
      return rd;
    }
    // (T326: "Choose target creature you control. Each creature you control other than the chosen creature becomes a copy of that
    //  creature until end of turn, except it isn't legendary" (Loki, Lord of Misrule))
    const lk = /^choose target creature you control\. each creature you control other than the chosen creature becomes a copy of that creature( until end of turn)?(?:, except (it isn't legendary))?$/.exec(t);
    if (lk) { rd.form = 'each_become'; rd.scope = { you: true, types: ['creature'] }; rd.until = lk[1] ? 'eot' : null; rd.ownTarget = { types: ['creature'] }; if (lk[2]) rd.except = { notLegendary: true }; return rd; }
    // (T326: "You may have Shapeshifters you control become copies of that creature until end of turn" (Absorb Identity: the
    // creature the step before returned to its owner's hand, as it last existed))
    // (ea806f, Deceiver of Form: "reveal the top card of your library. If a creature card is revealed this way, you may have creatures you
    // control other than this creature become copies of that card until end of turn": the revealed card, still on top (rd.ofRevealed))
    if (/^(?:you may have )?creatures you control other than (?:this creature|~) become copies of that card until end of turn$/.test(t) && /\breveal the top card of your library\. if a creature card is revealed this way, /.test(aw)) {
      rd.form = 'each_become'; rd.scope = { you: true, types: ['creature'], notSelf: true }; rd.until = 'eot'; rd.ofRevealed = true; if (/^you may\b/.test(t)) rd.mayAsk = true; return rd; }
    const cn = /^(?:(you may have) )?([a-z]+?)s you control become copies of (?:it|that creature)( until end of turn| until the next end step)?$/.exec(t);
    if (cn && prev && prev.target && prev.target.n_targets) {
      const w = cn[2], card = ['creature', 'artifact', 'enchantment', 'land', 'permanent'].includes(w);
      rd.form = 'each_become'; rd.scope = card ? { you: true, types: [w] } : { you: true, subs: [w] }; rd.until = !cn[3] ? null : cn[3] === ' until end of turn' ? 'eot' : 'next_end';
      if (cn[1]) rd.may = true;
      rd.ofPrev = true; return rd;
    }
    // "Choose target creature you control." before such an effect: the pick only
    const nx = (effs || [])[(effs || []).indexOf(e) + 1];
    if (/^choose target (?:[a-z]+ )?creature(?: you control)?$/.test(t) && e.target && e.target.n_targets && nx && /\beach other creature(?: you control)? becomes? a copy of that creature\b/i.test(nx.text || '')) { rd.form = 'pick'; return rd; } }
  // T82: "Whenever you attack a player, choose target nontoken creature that's attacking that player. Create a token that's a
  // copy of that creature, …" (Echoing Assault): only the target, which the next effect (create_token, copy of 'chosen') copies
  { const nx = (effs || [])[(effs || []).indexOf(e) + 1];
    if (/^choose target (?:nontoken )?creature that'?s attacking that player$/.test(t) && e.target && e.target.n_targets && nx && nx.op === 'create_token' && /^create a token that'?s a copy of that creature\b/i.test(nx.text || '')) { rd.form = 'pick'; rd.forToken = true; return rd; } }
  // e3 (Polymorphous Rush): strive, "Choose a creature on the battlefield. Any number of target creatures you control each become a copy
  // of that creature until end of turn.": the targets paid for (ctx.src.striveTargets), the creature chosen as it resolves (any
  // player's; effects.js clone 'targets_become')
  { const pr = /^choose a creature on the battlefield\. any number of target creatures you control each become a copy of that creature( until end of turn)?$/.exec(t);
    if (pr && e.target && e.target.object && def && require('./ability_word').striveOf(def) && (pr[1] || e.duration === 'eot')) { rd.form = 'targets_become'; rd.until = 'eot'; return rd; } }
  // ── other "becomes a copy of" wordings: not read yet (a tail) ──
  if (/\b(?:becomes?|become) (?:a )?cop(?:y|ies) of\b|\bis a copy of\b/.test(t || aw)) return unread('becomes a copy: ' + (t || aw));
  // ── a spell copy is copy_spell's ──
  // T326 (Nashi, Moon's Legacy): "exile up to one target … card from your graveyard and copy it. You may cast the copy.": the copy is
  // the one the next clause casts (read/play_from_zone.js copyAfter: the card is cast as a copy and stays in exile)
  if (/^(?:and )?copy it$/.test(t) && /\bexile [^.]*\bcard from your graveyard and copy it\. you may cast the copy\b/.test(aw)
    && require('./clauses').listOf((a && a.effects) || [], []).some(x => x && x !== e && x.op === 'play_from_zone' && /\bcast the copy\b/i.test(String(x.text || '')))) { rd.form = 'by'; rd.by = 'cast_copy'; return rd; }
  if (/^copy target [a-z ]*spell\b|^(?:and )?copy it$/.test(t)) return unread('copies a spell: ' + t);
  // ── Saheeli's ultimate: "For each artifact you control, create a token that's a copy of it. Those tokens gain haste. Exile
  //    those tokens at the beginning of the next end step." / Parallel Evolution: "For each creature token on the battlefield, its
  //    controller creates a token that's a copy of that creature." (the data files these as a repeat_for_each around this) ──
  { const FE = /\bfor each (non[a-z]+ )?([a-z]+) you control, create a token that'?s a copy of it\b/, PE = /\bfor each creature token on the battlefield, its controller creates a token that'?s a copy of that creature\b/;
    const sw = FE.test(t) || PE.test(t) ? t : aw;                          // the effect's own words, else the ability's
    const fe = FE.exec(sw), pe = PE.exec(sw);
    if (fe || pe) {
      rd.form = 'each';
      rd.each = fe ? { type: fe[2], non: fe[1] ? fe[1].trim().slice(3) : null } : { type: 'creature', token: true, all: true, byController: true };
      const m = fe || pe;
      const rest = sw.slice(sw.indexOf(m[0]) + m[0].length).replace(/^\.\s*/, '');
      // what follows the copy in the sentence is done here
      let left = rest;
      if (/^those tokens gain haste\.?\s*/.test(left)) { rd.haste = true;   /* the data's grant_keyword on "those tokens" gives nothing (no referent): the copy does it */ left = left.replace(/^those tokens gain haste\.?\s*/, ''); }
      if (/^exile those tokens at the beginning of the next end step\.?\s*/.test(left)) { rd.leave = { act: 'exile', when: 'end' };   /* the data's exile effect with only a condition does nothing at the end step (create_token's lesson): the copy does it */ left = left.replace(/^exile those tokens at the beginning of the next end step\.?\s*/, ''); }
      if (left.trim()) return unread('for each … copy: ' + left);
      return rd;
    } }
  // ── T240: "Choose a creature type. For each creature you control of the chosen type, create a token that's a copy of that
  //    creature." (Kindred Charge): the type the choose effect before it chose (ctx.chosenType); its "Those tokens gain haste" and
  //    "Exile them at the beginning of the next end step" are their own effects, on the tokens made (ctx.last) ──
  { const m = /^for each (creature|artifact|permanent) you control of the chosen type, create a token that'?s a copy of that \1$/.exec(t);
    if (m) { if (!(prev && prev.op === 'choose' && /^choose a creature type$/.test(lc(norm(prev.text)).replace(/\.$/, '')))) return unread('token copy for each of the chosen type: no type chosen before: ' + t);
      rd.form = 'each'; rd.each = { type: m[1], chosen: true }; return rd; } }
  // ── T38: "For each creature target player controls, create a token that's a copy of that creature" (Clone Legion): the
  //    player is the target (runList ctx.tpNow); you create one copy of each creature that player controls as it resolves ──
  { const m = /^for each (creature|artifact|permanent) target (player|opponent) controls, create a token that[’']?s a copy of that \1$/.exec(t);
    if (m) { if ((e.target && e.target.who) !== 'target_' + m[2]) return unread('token copy for each: ' + t);
      rd.form = 'each'; rd.each = { type: m[1], tp: true }; return rd; } }
  // c5c34c (Mirror Universe Intrusion): "If this spell was kicked, instead for each creature target opponent controls, create a token that's
  // a copy of that creature, except it has menace.": the kicked branch (read/branch.js paid), each with the exception (effects.js exceptDef)
  { const m = /^instead for each creature target opponent controls, create a token that[’']?s a copy of that creature, except (.+)$/.exec(t);
    if (m) { const ex = require('./create_token').exceptOf(m[1]); if (!ex || ex.unread) return unread('token copy for each: ' + t);
      rd.form = 'each'; rd.each = { type: 'creature', tp: true, except: ex }; return rd; } }
  /* c5c34c (Dominion Infiltration): "Choose X target creatures your opponents control. For each of them, create a token that's a copy of
     that creature, except it has changeling.": X targets chosen as it is cast, one copy of each still legal (effects.js each.xTargets) */
  { const m = /^choose x target creatures your opponents control\. for each of them, create a token that[’']?s a copy of that creature, except (.+)$/.exec(t);
    if (m) { const ex = require('./create_token').exceptOf(m[1]); if (!ex || ex.unread) return unread('token copy for each: ' + t);
      rd.form = 'each'; rd.each = { type: 'creature', xTargets: true, ctl: 'opp', except: ex }; return rd; } }
  // ── "a copy of one of them" (Twilight Diviner) ──
  if (/\bcreate a token that'?s a copy of one of them\.?$/.test(t)) { rd.form = 'one_of_them'; return rd; }
  // ── "choose an artifact or creature you control. create a token that's a copy of it" (Season of Weaving): chosen as it
  //    resolves, not a target ──
  { const c = /^(?:\{[^}]+\}(?:\{[^}]+\})* — )?choose an? ((?:[a-z]+(?:, | or ))*[a-z]+) you control\. create a token that'?s a copy of it$/.exec(t);
    if (c) { rd.form = 'token'; rd.choose = { types: c[1].split(/, | or /) }; rd.copy = { of: 'chosen', except: null }; rd.tapped = false; rd.attacking = null; return rd; } }
  // T326 (Zndrsplt's Judgment, the friend's half): "create a token that's a copy of a creature you control": one chosen as it resolves,
  // not a target (the Season of Weaving form)
  { const c = /^create a token that'?s a copy of an? (creature|artifact|enchantment|permanent) you control$/.exec(t);
    if (c) { rd.form = 'token'; rd.choose = { types: [c[1]] }; rd.copy = { of: 'chosen', except: null }; rd.tapped = false; rd.attacking = null; return rd; } }
  // ── "choose up to N target creatures you don't control. for each of those creatures, create a token that's a copy of that
  //    creature. exile those tokens at the beginning of the next end step" (Hate Mirage): one copy of each target ──
  { const h = /^choose up to (one|two|three|\d+) target ([a-z' ]+?)\. for each of (?:those creatures|them), create a token that'?s a copy of (?:that creature|it)(?:\. exile (?:those tokens|them) at the beginning of the next end step)?$/.exec(t);
    if (h && e.target && e.target.n_targets) { rd.form = 'token'; rd.multi = NUM[h[1]] || +h[1] || (h[1] === 'one' ? 1 : null); rd.copy = { of: 'target', except: null }; if (/exile (?:those tokens|them) at the beginning of the next end step/.test(t)) rd.copy.leave = { act: 'exile', when: 'end', unless: null }; rd.tapped = false; rd.attacking = null; return rd; } }
  // ── T326 (March of Progress): "Choose target artifact creature you control. For each creature chosen this way, create a token
  //    that's a copy of it": one copy of the one target (overloaded, "each": one of each, game.js overloaded target.object.all) ──
  { const h = /^choose target ([a-z' ]+?)\. for each (?:creature|permanent|artifact) chosen this way, create a token that'?s a copy of it$/.exec(t);
    if (h && e.target && e.target.object) { rd.form = 'token'; rd.multi = 1; rd.copy = { of: 'target', except: null }; rd.tapped = false; rd.attacking = null; return rd; } }
  // ── T184: strive (207.2c): "Choose any number of target creatures you control. For each of them, create a token that's a copy
  //    of that creature" (Twinflame): as many targets as were paid for (ctx.src.striveTargets, Game#castable / the person's count) ──
  { const h = /^choose any number of target ([a-z' ]+?)\. for each of (?:those creatures|them), create a token that'?s a copy of (?:that creature|it)$/.exec(t);
    if (h && e.target && e.target.object && def && require('./ability_word').striveOf(def)) { rd.form = 'token'; rd.multi = 'strive'; rd.copy = { of: 'target', except: null }; rd.tapped = false; rd.attacking = null; return rd; } }
  // ── T38: "For each of X target permanents, create X tokens that are copies of that permanent" (Doppelgang): exactly X targets
  //    (601.2c), X copies of each (create_token's count, e.n) ──
  { const m = /^for each of x target (permanent|creature|artifact)s, create x tokens that are copies of that \1$/.exec(t);
    if (m && e.n && e.n.kind === 'x') { rd.form = 'token'; rd.multi = 'x'; rd.exact = true; rd.copy = { of: 'target', except: null }; rd.tapped = false; rd.attacking = null; return rd; } }
  // ── "when you do, choose up to one target creature card exiled this way. create a token that's a copy of that card[, except
  //    …]" (Espers to Magicite): one of the cards the effect before it exiled ──
  { const x = /^(?:when you do, )?choose up to one target creature card exiled this way\. create a token that'?s a copy of that card(?:, except (.+))?$/.exec(t);
    if (x) { const ex = x[1] ? CT.exceptOf(x[1]) : null; if (ex && ex.unread) return unread(ex.unread); rd.form = 'token'; rd.exiledThisWay = true; rd.copy = { of: 'chosen', except: ex }; rd.tapped = false; rd.attacking = null; return rd; } }
  // ── a die result "N—M | Create one of those tokens. You may roll again." (Delina, Wild Mage): the copy the other result makes,
  //    once more, then the controller may roll the die again ──
  // (T326: read/roll_die.js fromModal keeps the row's range on the roll and takes it off the row's words)
  if (/^(?:\d+—\d+ \| )?create one of those tokens\. you may roll again$/.test(t)) { rd.form = 'again'; return rd; }
  // ── a token copy: create_token's copy reading ──
  if (/\btokens? (?:that'?s|that are|which is) (?:a |an )?(?:tapped (?:and attacking )?)?cop(?:y|ies) of\b|\btoken cop(?:y|ies)\b|\bcopy of (?:it|that|this)\b/.test(t || aw) || (!t && /\bcreates? .*\bcop(?:y|ies)\b/.test(aw))) {
    const sh = Object.assign({}, e, { op: 'create_token' }, rd.wide ? { text: rd.wide } : {});
    delete sh.rd; delete rd.wide;
    // T82: "Create a token that's a copy of target creature you control, except it has haste and "At the beginning of the end
    // step, sacrifice this token."" (Electroduplicate) with the exception filed as the effects after this one (a grant_keyword,
    // a sacrifice_forced of the quoted words): the whole sentence is this copy's (707.9b: the exception is part of the copy),
    // the quoted ability's effect is read here
    let exSibs = null;
    { const full = String((a && a.text) || ''), first = (/^(?:[^".]|"[^"]*")*\.?/.exec(full) || [''])[0], fl = lc(first);
      if (t && !/\bexcept\b/.test(t) && fl.startsWith(t + ', except ') && /"[^"]*"/.test(first)) {
        const later = (effs || []).slice((effs || []).indexOf(e) + 1), qs = (first.match(/"[^"]*"/g) || []).map(q => lc(q).replace(/^"|[.]?"$/g, ''));
        exSibs = later.filter(x => x && x.op === 'sacrifice_forced' && qs.some(q => lc(x.text || '').includes(q)));   // (its keyword, filed as a grant_keyword on the token, is that part's)
        if (exSibs.some(x => x.op === 'sacrifice_forced')) sh.text = first; else exSibs = null; } }
    // online b40 (Saheeli, Radiant Creator): "…, except it's a 5/5 artifact creature in addition to its other types and has haste." with the
    // exception filed as the set_pt / grant_keyword after this one: the sentence's words are this copy's (707.9b); those steps are its
    let exRest = null;
    if (!exSibs && t && !/\bexcept\b/.test(t)) { const full = lc((a && a.text) || ''), at0 = full.indexOf(t + ', except ');
      const xm = at0 >= 0 ? /^, except ([^."]+)\./.exec(full.slice(at0 + t.length)) : null;
      const home = (function find(es) { for (const x of es || []) { if (x === e) return es; const r = x && typeof x === 'object' && (find(x.sub) || find(x.else)); if (r) return r; } return null; })((effs && effs.includes(e)) ? effs : (a && a.effects) || []);
      if (xm && home) { const later = home.slice(home.indexOf(e) + 1), sib = [];
        for (const x of later) { const xt = lc((x && x.text) || '').trim(); if (x && /^(?:set_pt|grant_keyword|change_type)$/.test(x.op) && xt && xm[1].includes(xt.replace(/^except /, ''))) sib.push(x); else break; }
        if (sib.some(x => x.op === 'set_pt' || x.op === 'change_type')) { sh.text = t + ', except ' + xm[1]; exRest = sib; } } }   // (a keyword alone, Kiki-Jiki's "except it has haste", was read before)
    let r = null;
    try { r = CT.read(sh, a, def, where, ptext, prev, (effs || []).map(x => (x === e ? sh : x))); } catch (err) { return unread('token copy: ' + err.message); }
    if (!r) return unread('token copy: ' + (t || aw));
    if (r.form === 'populate') { rd.form = 'populate'; rd.n = 1; return rd; }
    // T326 (Three Dog, Galaxy News DJ): "create a token that's a copy of that Aura attached to that creature" in its repeat: the repeat's own
    // (read/repeat_for_each.js sac_aura_each: the Aura sacrificed, as it last existed)
    if (r.unread && /^create a token that'?s a copy of that aura attached to that creature\.?$/.test(lc(e.text || '').trim()) && require('./repeat_for_each').SAC_AURA.test(lc((a && a.text) || ''))) { rd.form = 'by'; rd.by = 'repeat_for_each'; return rd; }
    if (r.unread) return unread(r.unread);
    if (r.form !== 'copy' || !r.copy) return unread('token copy: ' + (t || aw));
    rd.form = 'token'; rd.copy = r.copy;
    if (exRest) { if (!rd.copy.except) return unread('token copy, exception: ' + sh.text);
      for (const x of exRest) { Object.defineProperty(x, 'rdBy', { value: 'copy_permanent', enumerable: false, writable: true, configurable: true });
        Object.defineProperty(x, 'rd', { value: { form: 'by', by: 'copy_permanent', key: 'copy-except' }, enumerable: false, writable: true, configurable: true }); } }
    if (exSibs) { if (!rd.copy.except || !(rd.copy.except.abilities || []).length) return unread('token copy, exception: ' + sh.text);
      for (const x of exSibs) { Object.defineProperty(x, 'rdBy', { value: 'copy_permanent', enumerable: false, writable: true, configurable: true });
        Object.defineProperty(x, 'rd', { value: { form: 'by', by: 'copy_permanent', key: 'copy-except' }, enumerable: false, writable: true, configurable: true }); } }
    // T326: "if it targets one or more other permanents you control, create a token that's a copy of one of those permanents"
    // (Orvar, the All-Form): one of the cast spell's targets you control (effects.js, filter.js spellOwnTargets), not a new target
    if (/\bcopy of one of those permanents$/.test(t) && /\bif it targets one or more other permanents you control\b/.test(lc((a && a.text) || ''))) rd.copy = Object.assign({}, rd.copy, { of: 'spell_yours' });
    // a die result "1—14 | Create … a copy of that creature" (Delina): the creature the roll's ability targeted
    if (rd.copy.of === 'chosen' && (/^\d+—\d+ \|/.test(t) || (a && /\broll a d\d+\b/i.test(String(a.text || '')) && /\n\d+—\d+ \| /.test(String(a.text || ''))))) rd.rollTarget = true;   // (T326: the row's range is the roll's now)
    // "Choose target enchantment you control …. Create a token that's a copy of it" (Yenna): "it" is that target
    if (rd.copy.of === 'evt' && /^choose target\b/.test(t) && e.target && e.target.n_targets) rd.copy = Object.assign({}, rd.copy, { of: 'target' });
    // e2 (Springheart Nantuko): "you may pay {1}{G} if this permanent is attached to a creature you control. If you do, create a token
    // that's a copy of that creature": the creature this Aura enchants (a landfall's land is not "that creature")
    if (rd.copy.of === 'evt' && /\bcopy of that creature$/.test(t) && /\bif this permanent is attached to a creature you control\. if you do\b/.test(lc((a && a.text) || ''))) rd.copy = Object.assign({}, rd.copy, { of: 'enchanted' });
    // house (Vesuvan Duplimancy: "Whenever you cast a spell that targets only a single artifact or creature you control, create a
    // token that's a copy of that artifact or creature"): "that <permanent>" is the one permanent the spell targets, never the
    // spell (the token was a copy of Giant Growth)
    if (rd.copy.of === 'evt' && a && a.trigger && a.trigger.event === 'cast_spell' && /\bcopy of that (?:artifact or creature|creature or artifact|creature|artifact|permanent)\b/.test(t) && /\bwhenever you cast (?:a|an) [a-z, ]*spell that targets only (?:a single |one )?/.test(lc((a && a.text) || ''))) rd.copy = Object.assign({}, rd.copy, { of: 'spell_target' });
    rd.tapped = !!r.tapped || /\bcreate (?:a|\w+) tapped (?:and attacking )?token\b/.test(t); rd.attacking = r.attacking || null;
    if (/\btapped and attacking\b/.test(t) && !rd.attacking) { rd.tapped = true; rd.attacking = 'src'; }
    // who creates them
    if (/^its controller creates\b/.test(t)) rd.who = 'controller';
    // T326 (Lucy MacLean, Positively Armed): "you may have target player other than its controller create a token that's a copy of it":
    // a player other than the entering token's controller makes the copy (effects.js tokenCopies 'target_other'; the AI: see there)
    else if (/^you may have target player other than its controller create a token that'?s a copy of it\b/.test(t) && rd.copy.of === 'evt') { rd.who = 'target_other'; rd.may = true; }
    // T326 (Imperial Mask): "each of your teammates creates a token that's a copy of this enchantment": a free-for-all game has no teammates (810): no one
    else if (/^each of your teammates creates a token that'?s a copy of this (?:enchantment|artifact|creature)$/.test(t.replace(/\.$/, ''))) { rd.form = 'by'; rd.by = 'no_teammates'; return rd; }
    else if (/^(?:each opponent|target opponent|target player|each player|each of your teammates|each friend|you may have target player)\b/.test(t) && !['each_opponent', 'target_opponent', 'target_player', 'each_player'].includes(e.target && e.target.who)) return unread('who creates the copy: ' + t);
    else if (/^(?:each of your teammates|each friend|you may have target player other than)\b/.test(t) && rd.who !== 'target_other') return unread('who creates the copy: ' + t);
    // words create_token's copy reading leaves to other effects of the ability ("attached to …", "that attacks …")
    // T326 (Stangg, Echo Warrior): "For each Aura and Equipment attached to ~, create a token that's a copy of it attached to <the token
    // made before>.": the repeat's own (read/repeat_for_each.js copy_attached_made; Three Dog: SAC_AURA, sac_aura_each)
    if (/\battached to\b/.test(t) && (require('./repeat_for_each').COPY_ATTACHED.test(lc((a && a.text) || '')) || require('./repeat_for_each').SAC_AURA.test(lc((a && a.text) || '')))) { rd.form = 'by'; rd.by = 'repeat_for_each'; return rd; }
    if (/\battached to\b/.test(t)) return unread('token copy attached: ' + t);
    // trip3 (March of Progress): "Choose target artifact creature you control. For each creature chosen this way, create a token that's a
    // copy of it.": a copy of the target (of each, overloaded: effects.js tokenCopies 'target' with target.object.all)
    if (/^choose target [a-z ]+? you control\. for each (?:creature|permanent|artifact) chosen this way, create a token that'?s a copy of it$/.test(t) && e.target && e.target.n_targets) rd.copy = Object.assign({}, rd.copy, { of: 'target', chosenEach: true });
    if (/\bfor each (?:creature|opponent|of)\b/.test(t) && !rd.copy.eachOpp && !rd.copy.chosenEach) return unread('token copy for each: ' + t);
    // T144: "a copy of up to one target creature" with one target the data marks up to one (Elminster's Simulacrum): none chosen, no copy
    const upOne = rd.copy.of === 'target' && /\bcopy of up to one target\b/.test(t) && !/\bup to (?:\w+) target\b[^]*\bup to\b/.test(t) && e.target && e.target.up_to && (e.target.n_targets || 1) === 1;
    // T326 batch E (Mythos of Illuna): "If {R}{G} was spent to cast this spell, instead create a token that's a copy of that
    // permanent, except …": the replacing copy (the branch's "instead", effects.js replaceNext) of the target the copy before it chose
    // (samePick: no new target)
    if (/^instead create a token that'?s a copy of that permanent\b/.test(t) && !/\binstead\b/.test(t.slice(8)) && ((a && a.effects) || []).some(x => x && x.op === 'copy_permanent' && x !== e && x.target && x.target.n_targets && /^create a token that'?s a copy of target permanent\.?$/.test(lc(x.text || '').trim()))) { rd.copy = Object.assign({}, rd.copy, { of: 'target' }); rd.samePick = true; return rd; }
    if (/\bn of (?:them|those)\b|\binstead\b|\bthat many\b|\bwhere n is\b/.test(t) || (!upOne && /\bup to (?:\w+) target\b/.test(t))) return unread('token copy: ' + t);
    return rd;
  }
  return unread('copy: ' + (t || aw || '(no words)'));
}

/** T11: "<self> becomes a copy of <what> [until end of turn][, except …]" → become fields, { unread }, or null (not this shape). */
/** T326: the one sentence of an ability's words that says "becomes a copy of", when the ability goes on after it ("0: Until end of
 *  turn, Oko becomes a copy of target creature you control. Prevent all damage …": the prevention is its own effect). */
function oneSentence(aw) {
  const ss = String(aw).split(/\.\s+(?=[a-z0-9{+−-])/).map(x => x.replace(/\.$/, ''));
  const hit = ss.filter(x => /\bbecomes? a copy of\b/.test(x));
  return hit.length === 1 && ss.length > 1 ? hit[0] : aw;
}
function becomeOf(s0, def, e, prev, src) {
  let s = String(s0 || '');
  const nm = lc(def && def.name), short = nm.split(/,| \/\/ /)[0].trim();
  const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (nm) s = s.split(nm).join('~');
  if (short && short.length > 2) s = s.replace(new RegExp('\\b' + esc(short) + '\\b', 'g'), '~');
  s = s.replace(MN.head(/(?:\{[^:]*|[−+]?\d+): /), '')                  // an ability word and the cost
    .replace(/\. activate only (?:as a sorcery|if [^.]*|once each turn)\.?$/, '').replace(/\.$/, '');
  // T234: the trigger's own head when the effect has no words of its own ("At the beginning of combat on your turn, you may
  // have this creature become …": Cephalid Facetaker), and a duration before the subject ("until your next turn, ~ becomes …")
  s = s.replace(MN.head(/(?:at the beginning of|whenever|when) [^,]+, (?=(?:you may have |until (?:end of turn|your next turn), )?(?:this [a-z]+|it|~) become)/), '');
  if (/^if you do, /.test(s) && ((e && e.condition && /^if you do$/i.test(String(e.condition.text || '').trim().replace(/[.,]$/, ''))) || (prev && /^you may /i.test(String(prev.text || '').trim())))) s = s.slice(11);   // (T326: Identity Thief, the branch's "if you do")
  let pre = null; { const u = /^until (end of turn|your next turn), /.exec(s); if (u) { pre = u[1]; s = s.slice(u[0].length); } }
  if (e && e.target && /\bthat crewed it this turn$/.test(lc((e.target.object || {}).text || ''))) s = s.replace(/ that crewed it this turn(?=,|$)/, '');   // c5c34c (Mindlink Mech): the target's own filter (filter.js)
  // T326 (Zygon Infiltrator): "… becomes a copy of that creature for as long as that creature remains tapped": until 'tapped'
  // (copy-fx.js endUntapped: it ends once that creature untaps or leaves the battlefield, 611.2b)
  let tapDur = false; { const u = / for as long as that creature remains tapped$/.exec(s); if (u && /\bcopy of that creature for/.test(s)) { tapDur = true; s = s.slice(0, u.index); } }
  // ea806f (Taskmaster, Mercenary Mimic): "up to one target creature on the battlefield or creature card in a graveyard": either
  // (effects.js bfOrGy: the battlefield's creatures and every graveyard's creature cards)
  let bfOrGy = false; s = s.replace(/ target creature on the battlefield or creature card in a graveyard\b/, () => { bfOrGy = true; return ' target creature'; });
  // (T234: "you may have ~ become a copy of that creature" after an effect that chose it: Kimahri)
  const m = /^(?:then )?(?:you may have )?(this (?:creature|artifact|land|enchantment|vehicle|permanent)|it|~) becomes? a copy of (up to one )?(?:(another |other )?target ((?:non-?[a-z]+ )?(?:(?:non-?[a-z]+ )?[a-z]+(?:, | or |, or ))*[a-z]+?)( card in your graveyard)?( you control)?( with mana value x)?(?: of the chosen (?:creature )?type| with an? counter on it)?|(it|that creature|that card|another creature you control|the sacrificed creature|the exiled creature|an? (?:[a-z]+ or )?[a-z]+ card from among those cards|an? (?:[a-z]+ )?card exiled with (?:it|~)|target [a-z]+ card exiled with (?:it|~)|the exiled card))( until end of turn| until your next turn)?(?:, except (.+))?$/.exec(s);
  if (!m) return null;
  const dur = pre || (m[9] ? m[9].trim().replace(/^until /, '') : null);
  const rd = { form: 'become', bfOrGy: bfOrGy || undefined, may: /^(?:then )?you may\b/.test(s), other: !!m[3], until: tapDur ? (dur ? 'unread' : 'tapped') : dur === 'end of turn' ? 'eot' : dur === 'your next turn' ? 'next_turn' : null, upTo: !!m[2] };
  if (rd.until === 'unread') return { unread: 'two durations: ' + s };
  // (ea806f, Taskmaster: "At the beginning of your first main phase, until your next turn, Taskmaster becomes …": the duration ahead of
  // the subject, outside the effect's words; the data's duration with the ability's words saying it)
  if (!rd.until && !dur && e && e.duration === 'until_your_next_turn' && /\buntil your next turn, (?:~|this [a-z]+|it) becomes? a copy\b/.test(lc(src || '').split(nm).join('~').replace(new RegExp('\\b' + esc(short) + '\\b', 'g'), '~'))) rd.until = 'next_turn';
  if (tapDur && m[8] !== 'that creature') return { unread: 'for as long as that creature remains tapped: ' + s };
  // T326: "you may exile another target nontoken creature. If you do, this creature becomes a copy of that creature" (Identity
  // Thief): the creature the exile took, now a card in exile (608.2h: its copiable values as it last existed): 'moved'
  if (m[8] === 'that creature' && prev && prev.op === 'exile' && prev.target && prev.target.n_targets) rd.of = 'moved';
  else if (m[8] === 'that creature') {
    // (T326: "Whenever another creature you control enters, you may have this creature become a copy of that creature" (Renegade
    // Doppelganger): with no creature chosen before, the creature the trigger is about)
    // ("Whenever a creature dies, you may pay {1}. If you do, this creature becomes a copy of that creature, except it has this
    // ability" (Cemetery Puca): the creature that died, as it last existed (608.2h))
    if (prev && prev.target && prev.target.n_targets) rd.of = 'prev';
    // (T326, Zygon Infiltrator: "Tap another target creature and put a stun counter on it. This creature becomes a copy of that
    // creature": the counter step names the target again ("on it"); the ability's one target)
    else if (prev && prev.op === 'put_counter' && /\bon it\.?$/.test(lc(prev.text || '')) && String(src || '').split('\n').map(lc).some(l => (l.match(/\btarget\b/g) || []).length === 1 && /^(?:[a-z' -]+ — )?(?:\{[^:]*: )?tap (?:another )?target creature and put an? [^ ]+ counter on it\. /.test(l))) rd.of = 'prev';
    else if (/\bwhenever (?:another|a) (?:nontoken )?creature(?: you control)? (?:enters|dies)\b/.test(lc(src || ''))) rd.of = 'evt';
    else return { unread: 'becomes a copy of that creature: no creature chosen before: ' + s }; }
  // (T326: "Then you may have it become a copy of another creature you control until end of turn" (Deepfathom Echo): not a target,
  // chosen as it resolves)
  else if (m[8] === 'another creature you control') rd.of = 'own_other';
  // (e2 Spirit of Resilience: "Whenever one or more cards leave your graveyard, … you may have this creature become a copy of an
  // artifact or creature card from among those cards until end of turn": one of the cards that left in the trigger's batch
  // (evt.gyList), chosen as it resolves, as it last existed (608.2h))
  else if (/ card from among those cards$/.test(m[8] || '')) {
    if (!/\bwhenever one or more cards leave your graveyard\b/.test(lc(src || ''))) return { unread: 'becomes a copy of a card from among those cards: no batch of cards: ' + s };
    const ts = m[8].replace(/^an? /, '').replace(/ card from among those cards$/, '').split(' or ');
    if (!ts.every(x => TYPES.has(x))) return { unread: 'becomes a copy of: ' + m[8] };
    rd.of = 'gyList'; rd.gyTypes = ts; }
  // (T326: "{1}, Sacrifice another creature: ~ becomes a copy of the sacrificed creature, except it has this ability" (The
  // Ever-Changing 'Dane): the creature the cost sacrificed, as it last existed (608.2h))
  else if (m[8] === 'the sacrificed creature') { if (!/\bsacrifice (?:another|a) creature\b/.test(lc(src || ''))) return { unread: 'becomes a copy of the sacrificed creature: no sacrifice: ' + s }; rd.of = 'sacrificed'; }
  // e2 (Curie, Emergent Intelligence): "{1}{U}, Exile another nontoken artifact creature you control: ~ becomes a copy of the exiled
  // creature": the creature the cost exiled, now a card in exile (608.2h; Game#activate ctx.exiledWay)
  // trip3 (Lazav, Wearer of Faces): "you may have ~ become a copy of a creature card exiled with it until end of turn": one of the
  // cards this permanent exiled (607.2a, o.exiledWith; read/exile.js marks), chosen as it resolves
  // trip3 (Mimeoplasm, Revered One): "~ becomes a copy of target creature card exiled with it": the same, one of the cards it exiled
  // (the AI's pick as it resolves: a card in exile has no ward or hexproof to stop the target)
  else if (/^target [a-z]+ card exiled with (?:it|~)$/.test(m[8] || '')) { const ty = /^target ([a-z]+) card/.exec(m[8])[1]; if (!TYPES.has(ty)) return { unread: 'becomes a copy of: ' + m[8] }; rd.of = 'exiledWith'; rd.gyTypes = [ty]; }
  else if (/^an? [a-z]+ card exiled with (?:it|~)$/.test(m[8] || '')) { const ty = /^an? ([a-z]+) card/.exec(m[8])[1]; if (!TYPES.has(ty)) return { unread: 'becomes a copy of: ' + m[8] }; rd.of = 'exiledWith'; rd.gyTypes = [ty]; }
  // (trip3 Dermotaxi: "Imprint — As this Vehicle enters, exile a creature card from a graveyard. / …: this Vehicle becomes a copy of
  // the exiled card, …": the card its imprint exiled (607.2a, o.exiledWith))
  else if (m[8] === 'the exiled card') { if (!(def && def.keywords && def.keywords.has && def.keywords.has('imprint'))) return { unread: 'becomes a copy of the exiled card: no imprint: ' + s }; rd.of = 'exiledWith'; rd.gyTypes = ['permanent']; }
  else if (m[8] === 'the exiled creature') { if (!/\bexile another (?:nontoken )?(?:[a-z]+ )?creature you control:/.test(lc(src || ''))) return { unread: 'becomes a copy of the exiled creature: no exile cost: ' + s }; rd.of = 'exiledWay'; }
  // ea806f (Lazav, Wearer of Faces): "you may have Lazav become a copy of a creature card exiled with it until end of turn": one of the
  // cards this permanent's own exiles marked (read/exile.js marks, 607.2a), chosen as it resolves
  // ea806f (Dermotaxi): "this Vehicle becomes a copy of the exiled card": the card its own imprint exiled (read/exile.js marks; obj.imprinted)
  else if (m[8] === 'the exiled card') { if (!require('./exile').cardFacts(def).marks) return { unread: 'becomes a copy of the exiled card: nothing of its own exiles: ' + s }; rd.of = 'imprinted'; }
  else if (/ card exiled with (?:it|~)$/.test(m[8] || '')) { const ty = /^an? (?:([a-z]+) )?card exiled/.exec(m[8]); if (ty[1] && !TYPES.has(ty[1])) return { unread: 'becomes a copy of: ' + m[8] }; rd.of = 'exiledWith'; rd.gyTypes = [ty[1] || 'permanent']; }
  else if (m[8] === 'that card') {
    // T240: "If you do, ~ becomes a copy of that card" (Scion of the Ur-Dragon, Shadow Kin): the card the effect before it put
    // into a graveyard or exile (a search, an exile), as it is now or as it last existed (608.2h)
    // (T326: "you may reveal the top card of your library. If you reveal a creature card this way, this creature becomes a copy of
    // that card" (Vesuvan Drifter): the revealed card, still on top of the library; the branch around it checks its type)
    if (prev && prev.op === 'reveal' && /\bif you reveal an? (?:[a-z]+ )?card this way\b/.test(lc(src || '')) && /\breveal the top card of your library\b/.test(lc(src || ''))) { rd.of = 'revealed'; const ty = /\bif you reveal an? ([a-z]+) card this way\b/.exec(lc(src || '')); if (ty) { if (!TYPES.has(ty[1])) return { unread: 'becomes a copy of the revealed card: ' + ty[1] }; rd.revType = ty[1]; } }
    // (T326: "Whenever a creature card is put into an opponent's graveyard from anywhere, you may have ~ become a copy of that
    // card" (Lazav, Dimir Mastermind): the card the trigger is about, in that graveyard)
    // (T326 Nascent Metamorph: "target opponent reveals cards … until they reveal a creature card. This creature becomes a copy of that
    // card until end of turn": the card the reveal found, still in that library (effects.js ctx.revealHit))
    else if (prev && prev.op === 'reveal' && /\breveals cards from the top of their library until they reveal a creature card\. this creature becomes a copy of that card until end of turn\b/.test(lc(src || ''))) rd.of = 'revealHit';
    // T326 (Valki, God of Lies): "{X}: Choose a creature card exiled with ~ with mana value X. ~ becomes a copy of that card.": one of
    // the cards this permanent's own exile marked (607.2a), of that type, its mana value the X paid (effects.js exiledWith mvX)
    else if (prev && prev.op === 'choose' && /(?:^|\. )(?:\{x\}: )?choose an? ([a-z]+) card exiled with [^.]+ with mana value x\. [^.]+ becomes a copy of that card\.?$/.test(lc(src || '').trim()) && TYPES.has(/choose an? ([a-z]+) card/.exec(lc(src))[1])) { rd.of = 'exiledWith'; rd.gyTypes = [/choose an? ([a-z]+) card/.exec(lc(src))[1]]; rd.mvX = true; }
    else if (!prev && /\bwhenever an? (?:[a-z]+ )?card is put into (?:an opponent's|a|your) graveyard\b/.test(lc(src || ''))) rd.of = 'evt';
    else {
    // (e3e415 Shapeshifter's Marrow: "the player puts the card into their graveyard and this enchantment becomes a copy of that card": the mill before it)
    if (!(prev && ((prev.op === 'search_library' && /^(?:graveyard|exile)$/.test(prev.zone_to || '')) || prev.op === 'exile' || (prev.op === 'mill' && /\bputs? the card into their graveyard\b/i.test(String(prev.text || '')))))) return { unread: 'becomes a copy of that card: no card moved before: ' + s };
    rd.of = 'moved'; }
  }
  else if (m[8]) { rd.of = e && e.target && e.target.n_targets ? 'target' : 'evt'; }
  else {
    if (!(e && e.target && e.target.n_targets)) return { unread: 'becomes a copy, no target in the data: ' + s };
    const ts = m[4].split(/, or |, | or /).map(x => x.replace(/^non-?[a-z]+ /, ''));
    if (!ts.every(x => TYPES.has(x))) return { unread: 'becomes a copy of: ' + m[4] };
    if (m[5]) { rd.gy = true; rd.gyTypes = ts; }
    if (m[7]) rd.mvX = true;
  }
  if (m[10]) {
    let x = m[10].replace(/\b(?:her|his) name is /g, 'its name is ').replace(/\b(?:she|he) has /g, 'it has ').replace(/\b(?:she|he)'s /g, "it's ").replace(/\b(?:her|his) other types\b/g, 'its other types');
    x = x.replace(/(?:^|,? and )its name is ~(?=$|,| and )/, () => { rd.keepName = true; return ''; }).replace(/^,?\s*(?:and )?/, '');
    x = x.replace(/^(it's \d+\/\d+) and has this ability$/, (_, p) => { rd.thisAbility = true; return p; });   // (trip3 Mimeoplasm, Revered One: "it's 0/0 and has this ability")
    x = x.replace(/(?:^|,? and |(?<=it has [a-z ]+) and )(?:it has )?this ability$/, () => { rd.thisAbility = true; return ''; }).replace(/^,?\s*(?:and )?/, '').trim();
    // (T240: "it has this ability and "<quoted>"" (Aurora Shifter): this ability, and the quoted one as "it has "…"")
    x = x.replace(/^it has this ability and (?="[^"]*"$)/, () => { rd.thisAbility = true; return 'it has '; });
    if (x) {
      // (T234: a quoted ability keeps the card's own case: its words are read as an ability)
      const qs = String(src || '').match(/"[^"]*"/g) || [];
      x = x.replace(/"[^"]*"/g, q => qs.find(o => o.toLowerCase() === q) || q);
      const r = CT.exceptOf(x);
      if (r.unread) return { unread: 'becomes a copy, except: ' + x };
      // (ea806f, Taskmaster: "he's a legendary Human Mercenary Villain creature": a whole type line, not "in addition" (707.9b): its
      // card types and subtypes replace the copy's; "legendary" among the words is the supertype)
      if (r.types && r.subs && !r.addTypes && !r.addSubs && /^it'?s an? [a-z ]+$/.test(x)) { if (r.subs.includes('legendary')) { r.legendary = true; r.subs = r.subs.filter(y => y !== 'legendary'); } r.onlyTypes = true; if (!r.subs.every(y => require('./filter').isSub(y))) return { unread: 'becomes a copy, except: ' + x }; }
      // (T234: its base size "it's 1/4" and quoted abilities "and has "…"": Cephalid Facetaker; exceptDef applies them, 707.9b)
      for (const k of Object.keys(r)) if (!['notLegendary', 'addSubs', 'addTypes', 'kw', 'pt', 'abilities'].concat(r.onlyTypes ? ['types', 'subs', 'legendary', 'onlyTypes'] : []).includes(k)) return { unread: 'becomes a copy, except: ' + x };
      if (r.addSubs && r.addSubs.includes('legendary')) { r.addSubs = r.addSubs.filter(y => y !== 'legendary'); if (!r.addSubs.length) delete r.addSubs; r.legendary = true; }
      rd.except = r;
    }
  }
  return rd;
}

function walk(effs, a, def, where, ptext, before) {
  // (T240: the first step inside a branch ("If you do, ~ becomes a copy of that card") follows the effect before the branch)
  let prev = before || null;
  for (const e of effs || []) {
    if (!e) continue;
    if (OPS.has(e.op)) read(e, a, def, where, ptext, prev, effs);
    const pt = e.text || ptext;
    walk(e.sub, a, def, where, pt, e.op === 'branch' ? prev : null);
    prev = e; walk([].concat(e.then || []), a, def, where, pt); walk([].concat(e.else || []), a, def, where, pt);
    if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o), a, def, where);
  }
}

function parse(def) {
  const W = { activated: 'activated', triggers: 'triggered', statics: 'static', replacements: 'replacement', gyAbilities: 'activated', handAbilities: 'activated', loyaltyAbilities: 'activated', manaAbilities: 'activated' };
  for (const k of Object.keys(W)) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walk(a.effects, a, def, W[k]); }
}

/** The reading of an effect (lazily, for effects made at run time). */
function of(e, a, def) { return (e.rd && e.rd.form !== undefined && e.rd.key && e.rd.key.startsWith(e.op + '|')) ? e.rd : read(e, a, def); }

/** T326 (Infinite Reflection): does this permanent say "Nontoken creatures you control enter as a copy of enchanted creature"? */
function othersEnterHost(def) {
  if (!def) return false;
  if (def._oeh === undefined) Object.defineProperty(def, '_oeh', { value: (def.replacements || []).some(r => { const a = r && (r.a || r); return a && a.kind === 'replacement' && (a.effects || []).some(e => e && e.op === 'clone' && (read(e, a, def) || {}).form === 'others_enter_host'); }), enumerable: false, configurable: true, writable: true });
  return def._oeh;
}
/** c5 (Essence of the Wild): does this permanent say "Creatures you control enter as a copy of this creature"? */
function othersEnterSelf(def) {
  if (!def) return false;
  if (def._oes === undefined) Object.defineProperty(def, '_oes', { value: (def.replacements || []).some(r => { const a = r && (r.a || r); return a && a.kind === 'replacement' && (a.effects || []).some(e => e && e.op === 'clone' && (read(e, a, def) || {}).form === 'others_enter_self'); }), enumerable: false, configurable: true, writable: true });
  return def._oes;
}
module.exports = { parse, read, of, enterOf, othersEnterHost, othersEnterSelf };
