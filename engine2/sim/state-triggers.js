'use strict';
// engine2/sim — state-triggered abilities (CR 603.8): "When you control no Islands, sacrifice this creature."
//
// A state trigger triggers as soon as the game state matches its condition, and does not trigger again until the ability
// has resolved, been countered or otherwise left the stack (Game#stateTriggers checks after every state-based-action check,
// skipping a source whose ability is still waiting or on the stack). `read(rec, def)` turns the condition into a test
// (g, src) → bool, or null when the wording is not understood (Game#audit then keeps the card blocking).

let F = null;
const lc = s => String(s || '').toLowerCase();
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20 };
const num = w => (NUM[w] != null ? NUM[w] : /^\d+$/.test(w) ? +w : null);
const SUBS = new Set(require('./subtypes.json'));
const TYPES = new Set(['creature', 'artifact', 'enchantment', 'land', 'planeswalker']);

/** The state of the trigger's head ("you control no islands"), or null. */
function stateOf(rec) {
  const t = lc(rec.a && rec.a.text).replace(/\([^)]*\)/g, '').trim();
  const m = /^when(?:ever)? (.+?), (?!if\b)/.exec(t);
  return m ? m[1].trim() : null;
}
/** "islands" → test(o) for permanents of that type / subtype. */
function kindTest(w) {
  const sg = w.replace(/s$/, '');
  if (TYPES.has(sg)) return (g, o) => (sg === 'creature' ? (o.home || g).isCreature(o) : sg === 'land' ? !!o.def.isLand : o.def.types.has(sg));
  if (SUBS.has(sg)) return (g, o) => { if (!F) F = require('./filter'); return F.hasSub(o.home || g, o, sg); };
  return null;
}

function read(rec, def) {
  if (rec._stRead !== undefined) return rec._stRead;
  // t326 (Lurking Jackals, Veiled Crocodile, Hidden Predators, Opal Avenger): "When <state>, if this permanent is an enchantment, …": the
  // state, and the intervening "if" (603.8, 603.4) on what it is now (no longer once it has become a creature without the type)
  const s0 = stateOf(rec), em = s0 && /^(.+), if this permanent is an enchantment$/.exec(s0);
  if (em) { const f = readState(rec, def, em[1].trim()); return (rec._stRead = f ? (g, src) => !!src && ((src.home || g).chars(src).types || src.def.types).has('enchantment') && f(g, src) : null); }
  return (rec._stRead = readState(rec, def));
}
function readState(rec, def, sOver) {
  let s = sOver || stateOf(rec);
  if (!s) return null;
  // T8: the card's own name for "this permanent" ("When Dark Depths has no ice counters on it")
  { const nm = lc(def && (def.frontName || def.name)).split(' // ')[0].trim(); if (nm && s.startsWith(nm + ' ')) s = 'this permanent' + s.slice(nm.length); }
  // (T326 Garruk Relentless: "When Garruk has two or fewer loyalty counters on him": the first word of its name, a planeswalker's)
  { const fw = lc(def && (def.frontName || def.name)).split(' // ')[0].trim().split(/[ ,]/)[0]; if (fw && /^[a-z]+$/.test(fw) && def && def.types && def.types.has && def.types.has('planeswalker') && s.startsWith(fw + ' has ')) s = 'this permanent' + s.slice(fw.length); }
  const all = g => (g.table ? g.table.games.filter(h => !h.eliminated).flatMap(h => h.bf) : g.bf);
  let m;
  // e2 (Olivia, Crimson Bride's grant): "you don't control a legendary Vampire" is "you control no legendary Vampires"
  if ((m = /^you don'?t control an? ((?:snow|basic|legendary|other) )?([a-z]+)$/.exec(s))) s = 'you control no ' + (m[1] || '') + m[2] + 's';
  // e3e415 (Lurebound Scarecrow): "you control no permanents of the chosen color" (src.chosenColor, chosen as it entered); none
  // chosen yet: not true
  if (/^you control no permanents of the chosen colou?r$/.test(s)) return (g, src) => !!(src && src.chosenColor) && !g.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && require('./table').colourNow(o).includes(src.chosenColor));
  // e3 (City in a Bottle): "one or more other nontoken permanents with a name originally printed in the Arabian Nights expansion are on
  // the battlefield" (filter.js origSet)
  { const om = /^one or more other nontoken permanents with a name originally printed in the (arabian nights|antiquities|homelands) expansion are on the battlefield$/.exec(s);
    if (om) { const set = om[1]; return (g, src) => all(g).some(o => o !== src && !o.isToken && !o.phasedOut && require('./filter').origSet(set, o)); } }
  // e3 (Call to Arms): "the chosen color isn't the most common color among nontoken permanents the chosen player controls or is tied
  // for most common": read/branch.js common_colour chosen neg (filter.js; no colour or player chosen: true)
  if (/^the chosen colou?r isn'?t the most common colou?r among nontoken permanents the chosen player controls or is tied for most common$/.test(s)) { const cond = { text: s }; return (g, src) => !!src && require('./filter').condition(g, cond, { src }) === true; }
  // T326 batch K (Phylactery Lich): "you control no permanents with phylactery counters on them"
  if ((m = /^you control no permanents with ([^ ]+) counters on them$/.exec(s))) { const k = m[1]; return g => !g.bf.some(o => !o.phasedOut && ((o.counters || {})[k] || 0) > 0); }
  // "you control no Islands" / "you control no other creatures"
  if ((m = /^you control no (other )?([a-z]+)$/.exec(s))) { const k = kindTest(m[2]); if (!k) return null; const other = !!m[1]; return (g, src) => !g.bf.some(o => (!other || o !== src) && !o.phasedOut && k(g, o)); }
  // T148: "you control no snow lands" (Ronom Serpent): a supertype before the kind
  if ((m = /^you control no (snow|basic|legendary) ([a-z]+)$/.exec(s))) { const k = kindTest(m[2]); if (!k) return null; const sup = m[1]; return g => !g.bf.some(o => !o.phasedOut && k(g, o) && ((o.def.supertypes && o.def.supertypes.has(sup)) || (sup === 'legendary' && !!o.def.isLegendary))); }
  // T148: "you control a Dwarf" (Goblins of the Flarg), "you control a creature with toughness 2 or less" (Endangered Armodon)
  if ((m = /^you control an? ([a-z]+)(?: with (power|toughness) (\w+) or (less|greater))?$/.exec(s)) && m[1] !== 'other') { const k = kindTest(m[1]); if (!k) return null; const n = m[3] != null ? num(m[3]) : null; if (m[2] && n == null) return null;
    return g => g.bf.some(o => !o.phasedOut && k(g, o) && (!m[2] || (() => { const v = (o.home || g).chars(o)[m[2]]; return m[4] === 'less' ? v <= n : v >= n; })())); }
  // T73: "you control seven or more Thrulls" (Endrek Sahr): how many of that kind you control
  if ((m = /^you control (\w+) or more ([a-z]+)$/.exec(s))) { const n = num(m[1]), k = kindTest(m[2]); if (n == null || !k) return null; return g => g.bf.filter(o => !o.phasedOut && k(g, o)).length >= n; }
  // "there are no creatures on the battlefield"
  // (T326 Last Laugh: "no creatures are on the battlefield")
  if ((m = /^(?:there are no|no) ([a-z]+) (?:are )?on the battlefield$/.exec(s))) { const k = kindTest(m[1]); if (!k) return null; return g => !all(g).some(o => !o.phasedOut && k(g, o)); }
  // T326 (Immortal Coil): "there are no cards in your graveyard"
  if (/^there are no cards in your graveyard$/.test(s)) return g => g.you.graveyard.length === 0;
  // "this creature's power is 7 or greater"
  if ((m = /^this creature's (power|toughness) is (\w+) or (greater|less)$/.exec(s))) { const n = num(m[2]); if (n == null) return null; return (g, src) => { const v = g.chars(src)[m[1]]; return m[3] === 'greater' ? v >= n : v <= n; }; }
  // T326 (Bronze Bombshell): "a player other than this creature's owner controls it": it is held under another player's control (Game#takeControl)
  if (/^a player other than this (?:creature|artifact|permanent)'s owner controls it$/.test(s)) return (g, src) => !!(src && src.stolen && src.stolen.from && src.stolen.from !== g);
  // T326 (Floodgate): "this creature has flying": a keyword it has now (its characteristics, granted ones included)
  if ((m = /^this (?:creature|permanent) has (flying|haste|trample|vigilance|reach|deathtouch|lifelink|first strike|double strike|menace|hexproof|indestructible|defender)$/.exec(s))) { const kw = m[1]; return (g, src) => !!src && g.chars(src).keywords.has(kw); }
  // "you have 10 or less life"
  // t326 (Lurking Jackals): "an opponent has 10 or less life"; (Veiled Crocodile) "a player has no cards in hand"; (Hidden Predators)
  // "an opponent controls a creature with power 4 or greater"
  if ((m = /^an opponent has (\w+) or less life$/.exec(s))) { const n = num(m[1]); if (n == null) return null; return g => g.livingOpps().some(p => (p.game ? p.game.you.life : p.life) <= n); }
  if (/^a player has no cards in hand$/.test(s)) return g => (g.table ? g.table.games.filter(h => !h.eliminated) : [g]).some(h => h.you.hand.length === 0);
  if ((m = /^an opponent controls an? ([a-z]+) with (power|toughness) (\w+) or (greater|less)$/.exec(s))) { const k = kindTest(m[1]), n = num(m[3]); if (!k || n == null) return null;
    return g => g.livingOpps().some(p => p.game && p.game.bf.some(o => !o.phasedOut && k(p.game, o) && (() => { const v = p.game.chars(o)[m[2]]; return m[4] === 'greater' ? v >= n : v <= n; })())); }
  if ((m = /^you have (\w+) or (less|more) life$/.exec(s))) { const n = num(m[1]); if (n == null) return null; return g => (m[2] === 'less' ? g.you.life <= n : g.you.life >= n); }
  // "this enchantment has no +1/+1 counters on it"
  if ((m = /^this (?:creature|artifact|enchantment|permanent|land) has no ([^ ]+) counters on it$/.exec(s))) { const k = m[1]; return (g, src) => !((src.counters || {})[k] > 0); }
  // T326 (Garruk Relentless): "this permanent has two or fewer loyalty counters on him / her / it"
  if ((m = /^this (?:creature|artifact|enchantment|permanent|land|planeswalker) has (\w+) or fewer ([^ ]+) counters on (?:it|him|her)$/.exec(s))) { const n = num(m[1]), k = m[2]; if (n == null) return null; return (g, src) => ((src.counters || {})[k] || 0) <= n; }
  // T326 (The Millennium Calendar): "there are 1,000 or more time counters on ~" (the name at the end): the source's counters
  { const nm = lc(def && (def.frontName || def.name)).split(' // ')[0].trim();
    if ((m = /^there are (\w+|\d{1,3}(?:,\d{3})+) or more ([^ ]+) counters on (.+)$/.exec(s)) && (m[3] === nm || m[3] === 'it' || /^this (?:artifact|permanent|creature|enchantment)$/.test(m[3]))) { const n = num(m[1]) != null ? num(m[1]) : (/^\d{1,3}(?:,\d{3})+$/.test(m[1]) ? +m[1].replace(/,/g, '') : null), k = m[2]; if (n == null) return null; return (g, src) => ((src.counters || {})[k] || 0) >= n; } }
  // T326 (Bomb Squad): "a creature has four or more fuse counters on it": a state trigger of each such creature (603.8: once per
  // object, again only after its ability has left the stack); st.each lists them (Game#stateTriggers evt.obj)
  if ((m = /^a creature has (\w+) or more ([^ ]+) counters on it$/.exec(s))) { const n = num(m[1]), k = m[2]; if (n == null) return null;
    const each = g => (g.table ? g.table.games.filter(h => !h.eliminated) : [g]).flatMap(h => h.bf.filter(o => !o.phasedOut && h.isCreature(o) && ((o.counters || {})[k] || 0) >= n));
    const f = (g) => each(g).length > 0; f.each = each; return f; }
  // T8: "this artifact has twenty or more charge counters on it" (Darksteel Reactor)
  if ((m = /^this (?:creature|artifact|enchantment|permanent|land) has (\w+) or more ([^ ]+) counters on it$/.exec(s))) { const n = num(m[1]), k = m[2]; if (n == null) return null; return (g, src) => ((src.counters || {})[k] || 0) >= n; }
  // "there are nine or more incarnation counters on this enchantment"
  if ((m = /^there are (\w+) or more ([^ ]+) counters on this (?:creature|artifact|enchantment|permanent|land)$/.exec(s))) { const n = num(m[1]), k = m[2]; if (n == null) return null; return (g, src) => ((src.counters || {})[k] || 0) >= n; }
  return null;
}
/** The trigger's condition only restates its state (the IR files "When you control no Islands" as the condition). */
function condRead(rec) {
  const c = lc(rec.a.trigger && rec.a.trigger.condition && rec.a.trigger.condition.text).trim().replace(/[.,]$/, '').replace(/^(whenever|when) /, '').replace(/, if this permanent is an enchantment$/, '');
  const s = (stateOf(rec) || '').replace(/, if this permanent is an enchantment$/, '') || null;   // (t326: the enchantment check is read's own)
  // (T326 The Millennium Calendar: the head names the card, the data's condition says "it": "there are N or more K counters on it")
  const on = x => x.replace(/^(there are \S+ or more [^ ]+ counters) on .+$/, '$1 on it');
  return !c || (!!s && (s === c || s.includes(c) || c.includes(s) || on(s) === on(c)) && !/\bif\b/.test(c));
}

// Cards whose state triggers (and every other sentence) a kernel scenario has played (scripts/sim-playtest-ev2-test.js).
const VERIFIED = new Set(['Emperor Crocodile', 'Covetous Dragon', 'Synod Centurion', 'Tethered Griffin', 'Barbarian Outcast']);

module.exports = { VERIFIED, read, condRead, stateOf };
