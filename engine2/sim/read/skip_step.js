'use strict';
// Reader for the part skip_step (P26c, 10 Dec): which step, phase or turn a player skips (500.11, 614.1b, 614.10), read once
// when the card is loaded. effects.js OPS.skip_step, Game#yourTurn and Table#seatTurn read e.rd / def.skipStatic only:
//
//   form   'next'     a one-shot: the player skips their next <step> (rd.n of them): "target opponent skips their next
//                     combat phase", "you skip your next two turns", "skip the untap step of that turn" (the extra turn just
//                     made: the player's next turn)
//          'static'   a permanent's rule: "skip your draw step" (rd.who 'you'), "players skip their untap steps" (rd.who 'all')
//          'extra_upkeep'  "that player gets an additional upkeep step after this step" (Paradox Haze, filed here)
//          'end_combat' "end the combat phase" (T326, Mandate of Peace): attackers and blockers removed, the stack exiled, on to
//                     the second main phase (Game#_endTheCombat)
//          'end_turn' "end the turn" (723, T68): Sundial of the Infinite, Time Stop, Ultima ("if it's your turn, end the turn":
//                     the branch holds the condition). Table#run ends the turn once the spell or ability has resolved.
//   step   'untap' | 'upkeep' | 'draw' | 'combat' (the next combat phase) | 'all_combat' (every combat phase of the next turn)
//          | 'combat_now' (the next combat phase this turn) | 'turn'
//   who    'you' | 'target_player' | 'target_opponent' | 'each_opponent' | 'that_player' | 'all'
//   n      how many (a number)
//   unread the words, when not understood (the handler records a gap and does nothing): "may end the turn" (Obeka), extra-turn
//          replacements ("skips that turn instead"), draw replacements, choices (Fatespinner), conditions.

const { lc, num, assign, sentences } = require('./clauses');

const VERB = /\bskips?\b|\badditional upkeep\b|\bend the (?:turn|combat)\b/;
const STEP = { 'untap step': 'untap', 'upkeep step': 'upkeep', upkeep: 'upkeep', 'draw step': 'draw', 'combat phase': 'combat', turn: 'turn' };
const WHO = [[/^(?:you|)$/, 'you'], [/^target player$/, 'target_player'], [/^target opponent$/, 'target_opponent'], [/^each opponent$/, 'each_opponent'], [/^that player$/, 'that_player']];

function readWords(s, kind, e) {
  let m;
  s = s.replace(/^then /, '').replace(/^.*\band (?=(?:you|target player|target opponent|that player) skips?\b)/, '').trim();
  if (/^that player gets an additional upkeep step after this step$/.test(s)) return { form: 'extra_upkeep', who: 'that_player' };
  if (kind === 'static') {
    if ((m = /^skip your (untap|upkeep|draw) steps?$/.exec(s))) return { form: 'static', who: 'you', step: m[1] };
    // hellbent (Gibbering Descent): "Skip your upkeep step if you have no cards in hand" — checked as the step would begin (Game#skipsStep)
    if ((m = /^skip your (untap|upkeep|draw) steps? if you have no cards in hand$/.exec(s))) return { form: 'static', who: 'you', step: m[1], emptyHand: true };
    if ((m = /^(?:players|each player) skips? their (untap|upkeep|draw) steps?$/.exec(s))) return { form: 'static', who: 'all', step: m[1] };
  }
  // a replacement (614.10): "if a player / an opponent would begin an extra turn, that player skips that turn instead"
  if ((m = /^if (a player|an opponent) would begin an extra turn, that player skips that turn instead$/.exec(s))) return { form: 'skip_extra', who: m[1] === 'a player' ? 'all' : 'opp' };
  // e2 (Obeka, Brute Chronologist): "The player whose turn it is may end the turn." — that player chooses (effects.js activeMay)
  if (/^the player whose turn it is may end the turn$/.test(s)) return { form: 'end_turn', activeMay: true };
  if (/^if it'?s a combat phase, you may end the combat phase$/.test(s)) return { form: 'end_combat', may: true };   // e3 (Merciful Mandate): only during combat, its caster's choice (effects.js)
  if (/^end the combat phase$/.test(s)) return { form: 'end_combat' };   // T326 (Mandate of Peace): Table#run ends it after this resolves (Game#_endTheCombat)
  if ((m = /^(if it'?s your turn, )?end the turn$/.exec(s))) return m[1] ? { form: 'end_turn', yourTurn: true } : { form: 'end_turn' };   // (the condition: a branch, read again by the handler)
  // e2 (Fatespinner): "that player chooses draw step, main phase, or combat phase. the player skips each instance of the chosen step
  // or phase this turn" (500.11): that player's choice as it resolves (effects.js; Game#skipsStep / skipsCombat / the main phases: skipThis)
  { const c = /^that player chooses ((?:[a-z]+ (?:step|phase), )+or [a-z]+ (?:step|phase))\. the player skips each instance of the chosen step or phase this turn$/.exec(s);
    if (c) { const ST = { 'draw step': 'draw', 'main phase': 'main', 'combat phase': 'combat', 'upkeep step': 'upkeep' }, steps = c[1].replace(/,? or /, ', ').split(', ').map(x => ST[x]);
      return steps.every(Boolean) ? { form: 'chosen', who: 'that_player', steps } : null; } }
  if (/^skip the untap step of that turn$/.test(s)) return { form: 'next', who: 'you', step: 'untap', n: 1 };
  // e2 (Ral Zarek, Guest Lecturer): "Target opponent skips their next X turns, where X is the number of coins that came up heads" (the flip before it: ctx.coinHeads)
  if (/^target opponent skips their next x turns, where x is the number of coins that came up heads$/.test(s)) return { form: 'next', who: 'target_opponent', step: 'turn', n: 'heads' };
  if ((m = /^(?:(.*?) )?skips? (?:their|your) next (?:(two|three|four|five|\d+) )?(untap step|upkeep|draw step|combat phase|turn)s?( this turn)?$/.exec(s))) {
    const who = WHO.find(([re]) => re.test(m[1] || '')); if (!who) return null;
    let step = STEP[m[3]]; if (m[4]) { if (step !== 'combat') return null; step = 'combat_now'; }
    return { form: 'next', who: who[1], step, n: m[2] ? num(m[2]) : 1 };
  }
  if ((m = /^(?:(.*?) )?skips? all combat phases of (?:their|your) next turn$/.exec(s))) {
    const who = WHO.find(([re]) => re.test(m[1] || '')); if (!who) return null;
    return { form: 'next', who: who[1], step: 'all_combat', n: 1 };
  }
  return null;
}

function read(e, a, def, clause) {
  if (!e || e.op !== 'skip_step') return null;
  const nm = lc(def && def.name);
  // no clause given (a copy of the effect, which loses e.rd): the ability's sentence that holds its words
  if (clause == null && a && a.text) { const own = lc(e.text).replace(/\.$/, ''); const hit = sentences(a.text).filter(x => VERB.test(x) && (!own || x.includes(own))); if (hit.length === 1) clause = hit[0]; }
  let s = lc(clause != null ? clause : e.text).replace(/\.$/, '');
  if (nm) s = s.split(nm).join('~');
  // the data splits the X off at its comma ("... skips their next x turns"): the ability's own "where x is ..." finishes it
  { const wx = /, where x is the number of coins that came up heads\b/.exec(lc(a && a.text)); if (wx && /\bnext x turns$/.test(s)) s += wx[0]; }
  const kind = (a && a.kind) || '';
  const key = s + '|' + kind + '|' + ((def && def.name) || '');
  if (e.rd && e.rd.key === key) return e.rd;
  const isPerm = !!(def && def.isPermanent);
  let rd = (s && readWords(s, kind === 'static' && isPerm ? 'static' : kind, e)) || { unread: s || lc(a && a.text) || '(no words)' };
  // T326 (Possessed Portal): "If a player would draw a card, that player skips that draw instead": the replacement's own (read/
  // replacement.js effect 'skip', Game#drawReplaced)
  if (rd.unread && kind === 'replacement' && /^(?:if (?:a player|you) would draw a card, )?(?:that player skips|you may skip) that draw instead$/.test(s) && /^if (?:a player|you) would draw a card, (?:that player skips|you may skip) that draw instead\.?$/.test(lc(a && a.text).trim())) rd = { form: 'by', by: 'replacement' };
  // T326 (Living Conundrum): "If you would draw a card while your library has no cards in it, skip that draw instead.": a draw
  // from an empty library does not happen (no loss, 704.5b; Game#draw)
  if (rd.unread && kind === 'replacement' && /^(?:if you would draw a card while your library has no cards in it, )?skip that draw instead$/.test(s) && /^if you would draw a card while your library has no cards in it, skip that draw instead\.?$/.test(lc(a && a.text).trim())) rd = { form: 'empty_draw', who: 'you', condRead: true };
  // T326 batch K (Elfhame Sanctuary): "At the beginning of your upkeep, … If you do, you skip your draw step this turn": made in
  // your upkeep, this turn's draw step is your next one
  if (rd.unread && /^(?:if you do, )?(?:you )?skip your draw step this turn$/.test(s) && /^at the beginning of your upkeep, /.test(lc(a && a.text))) rd = { form: 'next', who: 'you', step: 'draw', n: 1 };
  // e3e415 (Fasting): "If you would begin your draw step, you may skip that step instead. If you do, you gain 2 life.": a permanent's
  // optional skip of each of your draw steps (def.skipStatic may; Game#skipsStep asks, then the life)
  if (rd.unread && kind === 'replacement' && /^(?:if you would begin your draw step, )?you may skip that step instead$/.test(s)) {
    const gm = /^if you would begin your draw step, you may skip that step instead\. if you do, you gain (\w+) life\.?$/.exec(lc(a && a.text).trim());
    if (gm && num(gm[1]) != null) rd = { form: 'static', who: 'you', step: 'draw', may: true, gain: num(gm[1]) };
  }
  rd.key = key;
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}

/** T326: a card restriction "Skip your draw / untap / upkeep step." → { who, step }, or null. */
function restrictionSkip(r) { const m = /^skip your (untap|upkeep|draw) step\.?$/i.exec(String((r && r.text) || '').trim()); return m ? { who: 'you', step: m[1].toLowerCase() } : null; }
function parse(def) {
  if (!def) return def;
  def.skipStatic = null;
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    const m = assign(a, 'skip_step', VERB);
    for (const [e, c] of m) {
      // the data's own words are often a fragment ("untap steps", "draw step"): the ability's clause says it whole
      const own = c.own, cl = c.clause || own;
      read(e, a, def, cl && VERB.test(cl) ? cl : own);
      if (k === 'statics' && e.rd && e.rd.form === 'static') (def.skipStatic = def.skipStatic || []).push(Object.assign({ who: e.rd.who, step: e.rd.step }, e.rd.emptyHand ? { emptyHand: true } : {}));
      if (k === 'replacements' && e.rd && e.rd.form === 'static' && e.rd.may) (def.skipStatic = def.skipStatic || []).push({ who: e.rd.who, step: e.rd.step, may: true, gain: e.rd.gain || 0 });   // e3e415 (Fasting)
      if (e.rd && e.rd.form === 'skip_extra') (def.skipStatic = def.skipStatic || []).push({ who: e.rd.who, step: 'extra_turn' });
    }
  }
  // "Skip your draw step." filed as a card restriction (Taigam, Sidisi's Hand): the same rule (read/restriction.js genCard 'skip_static')
  for (const r of def.restrictions || []) { const m = restrictionSkip(r); if (m) (def.skipStatic = def.skipStatic || []).push(m); }
  return def;
}
module.exports = { restrictionSkip, read, parse, readWords };
