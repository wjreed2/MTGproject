'use strict';
// P31 step triggers: "at the beginning of <whose> <step>" (upkeep, draw step, combat, end step). The shared reading
// behind read/trigger_upkeep.js, trigger_draw_step.js, trigger_begin_combat.js and trigger_end_step.js: each of those
// gives the words of its own step and the possessives it knows; this file finds the step clause in the trigger's text,
// reads whose step it is into fields (rec.a.trigger.rdStep), and Game#_emit decides from those fields only (fits()).
//
//   rd = {
//     step      the event: 'upkeep' | 'draw_step' | 'begin_combat' | 'end_step'
//     whose     'you' | 'opp' (each opponent / each other player) | 'each' (each / the / each player's) |
//               'enchanted_player' (enchanted player's) | 'attached_ctrl' (enchanted / equipped permanent's controller's) |
//               'chosen' (the chosen player's) | 'monarch' (the monarch's)
//     first     "enchanted player's first upkeep each turn" (Paradox Haze): only the first such step of a turn
//     keyword   a keyword's trigger (echo, cumulative upkeep, vanishing, fading, impending): run by its own code
//     condRead  the data's trigger condition only restates the head: not evaluated again
//     unread    the words not understood (a "next" / "first" step is a delayed trigger, "at end of combat" another event,
//               a different event filed under this one): the trigger never fires and Game#skip records the gap
//   }
const lc = s => String(s || '').toLowerCase();
// A keyword's own step trigger as the data spells it (the card's keyword line): run by keywordTriggers (cards.js), not read here.
const KW_LINE = /^(?:cumulative upkeep|echo|vanishing|fading|impending)\b/i;

// The possessive before (or the "of …" after) the step's name. Order matters: specific first.
const WHOSE = [
  [/^your$/, 'you'],
  [/^(?:each|the)$/, 'each'],
  [/^each player's$/, 'each'],
  [/^(?:each opponent's|each other player's|an opponent's)$/, 'opp'],
  [/^enchanted (?:player|opponent)'s$/, 'enchanted_player'],
  [/^(?:enchanted|equipped) (?:creature|artifact|land|permanent|enchantment|planeswalker)'s controller's$/, 'attached_ctrl'],
  [/^the chosen player's$/, 'chosen'],
  [/^the monarch's$/, 'monarch'],
];
function whoseOf(w) { for (const [re, k] of WHOSE) if (re.test(w)) return k; return null; }

/**
 * spec = { step, names: regex source of the step's name ("upkeep", "draw step", "end step"), combat: true for combat }
 * Returns rd.
 */
function readText(text, spec) {
  const lines = String(text || '').split('\n');
  // the clause: from "at the beginning of" to its comma, on the line that has it; ability words / striations before it are dropped
  let cl = null;
  for (const l of lines) { const m = /^(?:[^—|\n]*[—|]\s*)?(?:when [^,]*? and )?at the beginning of ([^,.]+)/i.exec(l.trim()); if (m) { cl = lc(m[1]).trim(); break; } }
  if (cl == null) return { unread: lc(lines[0]).replace(/^[^—]*—\s*/, '').slice(0, 120) || '(no text)' };
  cl = cl.replace(/\s+and (?:whenever|when)\b.*$/, '').replace(/\s+/g, ' ');
  let w = null, first = false;
  if (spec.combat) {
    // "combat on your turn" / "each combat" / "combat on each opponent's turn" / "combat on enchanted opponent's turn"
    let m;
    if (/^each combat$/.test(cl)) w = 'each';
    else if ((m = /^combat on (.+?) turn$/.exec(cl))) w = whoseOf(m[1]);
    else return { unread: 'at the beginning of ' + cl };
  } else {
    const N = spec.names;
    let m;
    if ((m = new RegExp('^(.+?) (first )?' + N + '(?: each turn)?$').exec(cl))) { w = whoseOf(m[1]); first = !!m[2]; if (first && !/each turn$/.test(cl)) w = null; }
    else if ((m = new RegExp('^the ' + N + ' of (.+?)$').exec(cl))) w = whoseOf(m[1] + "'s");
    else if (new RegExp('^' + N + '$').test(cl)) w = 'each';
  }
  if (!w) return { unread: 'at the beginning of ' + cl };
  const rd = { step: spec.step, whose: w };
  Object.defineProperty(rd, 'head', { value: 'at the beginning of ' + cl, enumerable: false, configurable: true });
  if (first) rd.first = true;
  return rd;
}

/** The data's trigger condition is a piece of the head ("enchanted player's first upkeep each turn"), not an "if". */
function condRestated(tr, head) {
  const c = lc(tr && tr.condition && tr.condition.text).trim().replace(/[.,]$/, '');
  if (!c) return false;
  if (/^(?:if|as long as|unless|only|during|while)\b/.test(c)) return false;
  return lc(head).includes(c);
}

function read(rec, def, spec) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = spec.step + '\u0001' + String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdStep && tr.rdStep.key === key) return tr.rdStep;
  let rd;
  if (rec.keyword || KW_LINE.test(String(rec.a.text || '').trim())) rd = { step: spec.step, keyword: true };
  else rd = readText(rec.a.text, spec);
  if (!rd.unread && !rd.keyword && condRestated(tr, rd.head)) rd.condRead = true;
  Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
  Object.defineProperty(tr, 'rdStep', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}

// ---------------------------------------------------------------------------------------------------- deciding (fields only)
/** The player whose step it is: this seat (its own step) or the opponent the event came from. */
function activeOf(G, evt) { return evt.controller === 'opp' ? (evt.opp && evt.opp.game) || null : G; }
function fits(G, rd, evt, src) {
  const A = activeOf(G, evt);
  if (!A) return false;
  let ok;
  switch (rd.whose) {
    case 'you': ok = A === G; break;
    case 'opp': ok = A !== G; break;
    case 'each': ok = true; break;
    case 'enchanted_player': ok = !!src.enchantsPlayer && src.enchantsPlayer === A; break;
    case 'attached_ctrl': { const h = src.attachedTo; ok = !!h && h.zone === 'battlefield' && (h.home || G) === A; break; }
    case 'chosen': { const p = src.chosenPlayer; ok = !!p && (p.game || p) === A; break; }
    case 'monarch': ok = !!(A.you && A.you.monarch); break;
    default: ok = false;
  }
  if (!ok) return false;
  if (rd.first) {     // "first upkeep each turn": extra upkeeps that turn do not trigger it again
    const T = G.table, now = T ? T.turnId() : G.turnKey;
    src.used = src.used || {};
    const k = 'fs' + rd.step + (rd.key || '');
    if (src.used[k] === now) return false;
    src.used[k] = now;
  }
  return true;
}

module.exports = { read, readText, fits, activeOf, whoseOf };
