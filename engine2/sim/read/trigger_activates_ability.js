'use strict';
// P31f trigger:activates_ability. "Whenever you / an opponent / a player activate(s) an ability [of a <kind> (they control)]
// [that isn't a mana ability]", "a loyalty ability of enchanted planeswalker / of a Chandra planeswalker", "an ability of a
// Sarkhan planeswalker / of an Elemental", "an exhaust / boast / ninjutsu / eternalize or embalm ability", "an artifact's
// ability without {T} in its activation cost", and the cycling heads the data files here ("when you cycle this card",
// "whenever you cycle a card", "whenever a player cycles a card": heard as the discard Game#activateFromHand makes, evt.cycled).
// Read here, once, into rec.a.trigger.rdAct; Game#_emit decides from those fields only (fits()). The event: Game#actEvent,
// called as an ability is activated (602.2: after its costs are paid) from the battlefield, a hand, a graveyard (loyalty,
// ninjutsu, embalm / eternalize too), evt = { obj: the source, kind: 'loyalty' | 'exhaust' | 'boast' | 'ninjutsu' | 'embalm' |
// 'eternalize' | 'cycling' | null, mana: a mana ability, tap: {T} in its cost }; forwarded to the other seats as an opponent's.
//
//   rd = {
//     hear    'activates_ability' | 'discard' (a cycling head)
//     who     'you' | 'opp' | 'any'         who activated it
//     kinds   ['exhaust'] ...               the ability's kind (none: any ability)
//     noMana  "that isn't a mana ability"
//     noTap   "without {T} in its activation cost"
//     sacPaid "if one or more permanents were sacrificed to activate it" (T326, evt.sacPaid)
//     src     { types, subs, whose ('you' | 'opp'), enchanted, bf }   the source of the ability
//     self    a cycling head about this card ("when you cycle this card")
//     paidBySrc "when you spend this mana to activate an ability" (T342, cards.js splitSpentRider): the source's own mana paid
//               for it (evt.paidAbil, Game#pay plan.paidAbil); spentText: of that one of its mana abilities (trigger.spentFrom)
//     unread  the words not understood (the trigger never fires; the lock gives words:trigger:activates_ability)
//   }
const lc = s => String(s || '').toLowerCase();
const EVENTS = new Set(['activates_ability']);
const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const TYPES = new Set(['artifact', 'creature', 'land', 'enchantment', 'planeswalker', 'permanent']);
const SUBS = new Set(require('../subtypes.json'));

function headOf(text) {
  const l = lc(String(text || '').split('\n')[0]).replace(/\([^)]*\)/g, '').replace(/^[^—]{1,60}—\s*(?=when)/, '').trim();
  if (!/^when(?:ever)? /.test(l)) return l.slice(0, 160);
  // the head ends at the first comma not inside a list of kinds ("an artifact, creature, or land")
  const ps = l.split(/,\s/); let h = ps[0];
  for (let i = 1; i < ps.length && /^(?:or )?(?:artifact|creature|land|enchantment|planeswalker)\b/.test(ps[i]); i++) h += ', ' + ps[i];
  return h.replace(/\.$/, '').trim();
}
/** "an artifact, creature, or land", "a Chandra planeswalker", "an Elemental", "a permanent" -> { types, subs } or null */
function kindOf(s) {
  const out = { types: [], subs: [] };
  for (const w0 of s.replace(/^(?:a|an) /, '').replace(/,? or /g, ', ').split(/,\s*/)) {
    const ws = w0.trim().split(' ');
    for (const w of ws) { if (TYPES.has(w)) out.types.push(w); else if (SUBS.has(w)) out.subs.push(w); else return null; }
  }
  return out.types.length || out.subs.length ? out : null;
}
function readHead(h) {
  let x;
  // "whenever (enchanted) artifact becomes tapped or a player activates …": the tapped half is its own record (read/trigger_tap.js)
  h = h.replace(/^whenever (?:enchanted artifact|an artifact) becomes tapped or /, 'whenever ');
  // cycling: the discard Game#activateFromHand makes (read the cycle half of "when you cycle this card and when this creature dies")
  if (/^when you cycle (?:this card|~)(?: and when [a-z ~]+ dies)?$/.test(h)) return { hear: 'discard', who: 'you', self: true };
  if ((x = /^whenever (you|a player|an opponent) cycles? (?:a|another) card$/.exec(h))) return { hear: 'discard', who: x[1] === 'you' ? 'you' : x[1] === 'a player' ? 'any' : 'opp', self: false };
  // T29: "whenever an ability of equipped / enchanted creature is activated" (Illusionist's Bracers): whoever activates it, the
  // creature this permanent is attached to is its source
  if (/^when you spend this mana to activate an ability$/.test(h)) return { hear: 'activates_ability', who: 'you', kinds: null, noMana: false, noTap: false, src: null, paidBySrc: true };
  if (/^whenever an ability of (?:equipped|enchanted) creature is activated$/.test(h)) return { hear: 'activates_ability', who: 'any', kinds: null, noMana: false, noTap: false, src: { enchanted: true } };
  // "whenever you cast an instant or sorcery spell or activate an ability" (Unbound Flourishing): the cast half is the data's
  // cast_spell record of the same words (read/trigger_cast_spell.js pair)
  // (mix23 Glava, Five-Advents Mage: "whenever you cast a permanent spell with {X} in its mana cost or activate an ability with {X} in its
  // activation cost that isn't a mana ability": the activation half with its own words)
  { const cm = /^whenever you cast (?:an? )?[a-z ]*?spells?(?: with \{x\} in its mana cost)? or activate (an ability(?: with \{x\} in its activation cost)?(?: that isn't a mana ability)?)$/.exec(h); if (cm) h = 'whenever you activate ' + cm[1]; }
  // c5c34c (Marvel Boy, Noh-Varr): "whenever another creature you control enters and whenever you activate a power-up ability": the
  // enters half is the data's etb record of the same words (read/trigger_etb.js)
  h = h.replace(/^whenever another creature you control enters and (?=whenever you activate )/, '');
  // e3e415 (Kai Winn, Faithless Leader): "whenever an opponent casts a spell with the chosen name or activates an ability of a source with
  // the chosen name": the activation half (the cast half is the data's cast_spell record: read/trigger_cast_spell.js)
  { const kw = /^whenever an opponent casts a spell with the chosen name or (activates an ability of a source with the chosen name)$/.exec(h); if (kw) h = 'whenever an opponent ' + kw[1]; }
  x = /^whenever (you|an opponent|a player) activates? (.+)$/.exec(h);
  if (!x) return { unread: h };
  const rd = { hear: 'activates_ability', who: x[1] === 'you' ? 'you' : x[1] === 'a player' ? 'any' : 'opp', kinds: null, noMana: false, noTap: false, src: null };
  let s = x[2], y;
  // T326 (Dynaheir's delayed trigger): "… by spending four or more mana to activate it" (Game#actEvent evt.spent)
  if ((y = / by spending (one|two|three|four|five|six|seven|eight|\d+) or more mana to activate it$/.exec(s))) { rd.minSpent = NUMW[y[1]] || +y[1]; s = s.slice(0, y.index); }
  if ((y = / that isn't a mana ability$/.exec(s))) { rd.noMana = true; s = s.slice(0, y.index); }
  if ((y = / without \{t\} in its activation cost$/.exec(s))) { rd.noTap = true; s = s.slice(0, y.index); }
  if ((y = /^(?:a|an) (exhaust|boast|ninjutsu|loyalty|power-up|eternalize or embalm) ability$/.exec(s))) { rd.kinds = y[1] === 'eternalize or embalm' ? ['eternalize', 'embalm'] : [y[1]]; return rd; }
  if ((y = / with \{x\} in its activation cost$/.exec(s))) { rd.xCost = true; s = s.slice(0, y.index); }   // (Magus Lucea Kane's delayed trigger: Game#actEvent evt.xCost)
  // e2 (Ertha Jo, Frontier Mentor): "an ability that targets a creature or player": an ability whose targets are of those kinds
  // (read from its words: the trigger is heard as the ability is activated, Game#actEvent evt.abilText)
  if ((y = /^an ability that targets (?:a |an )?((?:creature|player|planeswalker|permanent)(?:(?:, | or )(?:a |an )?(?:creature|player|planeswalker|permanent))*)$/.exec(s))) { rd.tgtKinds = y[1].split(/, | or /).map(x => x.replace(/^an? /, '')); return rd; }
  if (/^an ability$/.test(s)) return rd;
  // c5c34c (Leori, Sparktouched Hunter's delayed trigger): "an ability of a planeswalker of the chosen type": the type its maker chose (src.chosenType)
  if (/^an ability of a source with the chosen name$/.test(s)) { rd.src = { types: [], subs: [], chosenName: true }; return rd; }   // e3e415 (Kai Winn: src.chosenName)
  if (/^an ability of a planeswalker of the chosen type$/.test(s)) { rd.src = { types: ['planeswalker'], subs: [], chosenType: true }; return rd; }
  if ((y = /^a loyalty ability of (enchanted planeswalker|a ([a-z]+) planeswalker)$/.exec(s))) {
    rd.kinds = ['loyalty'];
    if (y[2]) { if (!SUBS.has(y[2])) return { unread: h }; rd.src = { types: ['planeswalker'], subs: [y[2]] }; } else rd.src = { enchanted: true };
    return rd;
  }
  if ((y = /^an? ([a-z]+)'s ability$/.exec(s))) s = 'an ability of a ' + y[1];
  if ((y = /^an ability of (?:a |an )?(.+?)( they control| you control)?( on the battlefield)?$/.exec(s))) {
    if (/^enchanted artifact$/.test(y[1])) { rd.src = { enchanted: true }; return rd; }
    const k = kindOf(y[1].replace(/^(a|an) /, ''));
    if (!k) return { unread: h };
    rd.src = Object.assign(k, { whose: y[2] ? (/they/.test(y[2]) ? 'actor' : 'you') : null });
    return rd;
  }
  return { unread: h };
}
function read(rec) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdAct && tr.rdAct.key === key) return tr.rdAct;
  const h = headOf(rec.a.text);
  // e2 (Mighty Servant of Leuk-o): "whenever this Vehicle becomes crewed …" filed here: read/keyword.js crewedTriggers files the record that runs on becomes_crewed (Game#crew)
  // e3e415 (Jett Reno, Problem Solver): "Whenever you face a dilemma, …" filed here: Game#faceDilemma's event (as read/trigger_cast_spell.js dilemma)
  const dil = /^whenever you face a dilemma,/i.test(String(rec.a.text || '').trim());
  const rd = dil ? { hear: 'dilemma', who: 'you', dilemma: true } : require('./keyword').BECOMES_CREWED.test(String(rec.a.text || '').trim()) ? { hear: 'becomes_crewed', refiled: true } : readHead(h);
  if (dil && tr.condition && /^whenever you face a dilemma(?: \(as you choose one or more modes for a spell or ability\))?$/i.test(String(tr.condition.text || '').trim())) { rd.condRead = true; Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true }); Object.defineProperty(tr, 'rdAct', { value: rd, enumerable: false, configurable: true, writable: true }); return rd; }
  const c = lc(tr.condition && tr.condition.text).trim().replace(/[.,]$/, '').replace(/^(?:whenever|when) /, '');
  if (!rd.unread && c) {
    if (c === "if it isn't a mana ability") { rd.noMana = true; rd.condRead = true; }
    // T326 (Ashnod the Uncaring): "if one or more permanents were sacrificed to activate it": its costs sacrificed one (Game#actEvent
    // evt.sacPaid; a mana source sacrificed for the mana does not count)
    else if (c === 'if one or more permanents were sacrificed to activate it') { rd.sacPaid = true; rd.condRead = true; }
    else if (h.includes(c) || /^when you cycle this card$/.test(c)) rd.condRead = true;
    else if (/^if\b/.test(c)) { if (require('./branch').isRead(tr.condition)) {} else rd.unread = 'condition: ' + c; }
    else rd.unread = 'condition: ' + c;
  }
  if (rd.paidBySrc) rd.spentText = tr.spentFrom || null;
  Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
  Object.defineProperty(tr, 'rdAct', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
function parse(def) { for (const rec of (def && def.triggers) || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event) && !rec.keyword) read(rec); }

function fits(G, rd, evt, src, F, event) {
  if (event !== rd.hear) return false;
  const mine = evt.controller !== 'opp';
  if (rd.dilemma) return mine;
  if (rd.who === 'you' ? !mine : rd.who === 'opp' ? mine : false) return false;
  if (rd.hear === 'discard') { if (!evt.cycled) return false; return rd.self ? evt.obj === src && mine : true; }
  if (rd.kinds && !rd.kinds.includes(evt.kind)) return false;
  if (rd.noMana && evt.mana) return false;
  if (rd.noTap && evt.tap) return false;
  if (rd.sacPaid && !evt.sacPaid) return false;
  if (rd.xCost && !evt.xCost) return false;
  if (rd.minSpent && !((evt.spent || 0) >= rd.minSpent)) return false;
  if (rd.tgtKinds) { const t = String(evt.abilText || '').toLowerCase().replace(/"[^"]*"/g, '').replace(/^[^:]*:/, '');
    const K = { creature: /\b(?:any target|target (?:[a-z-]+ )*?creature|target (?:[a-z-]+ )*?(?:permanent|planeswalker) or creature)\b/, player: /\b(?:any target|target (?:[a-z-]+ )*?(?:player|opponent))\b/, planeswalker: /\b(?:any target|target (?:[a-z-]+ )*?planeswalker)\b/, permanent: /\btarget (?:[a-z-]+ )*?(?:permanent|creature|artifact|enchantment|land|planeswalker)\b/ };
    if (!rd.tgtKinds.some(k => K[k] && K[k].test(t))) return false; }
  if (rd.paidBySrc && !(evt.paidAbil || []).some(p => p.obj === src && (!rd.spentText || p.text === rd.spentText))) return false;
  const s = rd.src, o = evt.obj;
  if (s) {
    if (!o) return false;
    if (s.enchanted) return src.attachedTo === o;
    if (s.chosenName) return !!(src && src.chosenName && o.def && o.def.name === src.chosenName);   // (e3e415 Kai Winn)
    // the source as it is, or as it last was on the battlefield (a sacrifice cost: Mind Stone, 602.2 / 113.7a)
    const H = o.home || (mine ? G : (evt.opp && evt.opp.game) || G);
    if (s.whose === 'you' && H !== G) return false;
    if (s.whose === 'actor' && H !== (mine ? G : (evt.opp && evt.opp.game))) return false;
    const ty = t => (t === 'permanent' ? true : t === 'creature' ? (o.zone === 'battlefield' ? H.isCreature(o) : !!o.def.isCreature) : t === 'land' ? !!(o.def.isLand || (H.isLandObj && H.isLandObj(o))) : o.def.types.has(t));
    const okT = !s.types.length || s.types.some(ty), okS = !s.subs.length || s.subs.some(x => F.hasSub(H, o, x));
    if (!(okT && okS)) return false;
    if (s.chosenType) { const t = src && src.chosenType; if (!t || !F.hasSub(H, o, String(t).toLowerCase())) return false; }   // c5c34c (Leori)
  }
  return true;
}
/** The card pass: an activation (or a cycle) its head hears, by the player it names, of a source it names. */
function synth(g, src, rec) {
  const rd = read(rec);
  if (rd.unread) return null;
  const opp = (g.opps.find(p => p.game && !p.game.eliminated) || {}).game || null;
  const h = rd.who === 'opp' ? opp : g;
  if (!h) return null;
  if (rd.hear === 'discard') { const o = rd.self ? src : h.you.hand[0] || src; return { h, ev: 'discard', payload: { obj: o, cycled: true, controller: 'you' } }; }
  const F = require('../filter');
  const ok = o => fits(g, rd, h === g ? { obj: o, controller: 'you', kind: rd.kinds ? rd.kinds[0] : null } : { obj: o, controller: 'opp', opp: { game: h }, kind: rd.kinds ? rd.kinds[0] : null }, src, F, 'activates_ability');
  const o = rd.src && rd.src.enchanted ? src.attachedTo : h.bf.find(x => x !== src && ok(x)) || (ok(src) ? src : null);
  if (!o) return null;
  return { h, ev: 'activates_ability', payload: { obj: o, kind: rd.kinds ? rd.kinds[0] : null, mana: false, tap: false, controller: 'you', paidAbil: rd.paidBySrc ? [{ obj: src, text: rd.spentText }] : undefined } };
}
module.exports = { read, parse, fits, synth, readHead, EVENTS };
