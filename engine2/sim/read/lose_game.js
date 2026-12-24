'use strict';
// Reader for the part lose_game (P26e, 10 Dec): who loses the game (104.3), read once when the card is loaded.
// effects.js OPS.lose_game reads e.rd only; the loss goes through Table#eliminate (which "can't lose" statics stop).
//
//   who     'you' | 'that' (the player the event is about: "that player", "the player") | 'target_opponent' |
//           'target_player' | 'opps' (each opponent) | 'all' (each player) | 'attacked_by_src' (T326: each player this creature
//           attacked this turn, Angel of Destiny)
//   notCtl  "each opponent who doesn't control a legendary creature or planeswalker": the types, any of which saves them
//   lifeIs  "each player with exactly 13 life": only those
//   when    null (now) | 'that_turn_end' ("at the beginning of that turn's end step": the extra turn this made) |
//           'your_next_end' ("at the beginning of your next end step")
//   pact    "At the beginning of your next upkeep, pay {2}{G}{G}. If you don't, you lose the game." (the Pacts): the cost. The
//           handler makes the delayed trigger at its controller's next upkeep (pay, or lose). The data files these four ways
//           (a branch under the spell whose condition holds the words, or a trigger of the instant that never fires): parse()
//           puts the one lose_game effect on the spell itself, unconditional, so the spell's resolution makes the trigger.
//   unread  the words, when not understood (the handler records a gap and does nothing).
//
// A condition in front of the clause ("Then if it has no oil counters on it, you lose the game", "If you don't, ...") is the
// branch part's: the reader only checks that the data holds one (on the effect or a branch above it) and leaves the words
// unread when it does not, so a conditional loss is never made unconditional.

const { lc, num } = require('./clauses');
const VERB = /\blose(?:s)? the game\b/;
const TYPES = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle'];

function clauseOf(s) {
  // the words before "lose(s) the game" in its sentence, and what follows it up to the sentence's end
  const m = VERB.exec(s); if (!m) return null;
  const end = s.indexOf('.', m.index), head = s.slice(0, m.index), tail = s.slice(m.index + m[0].length, end < 0 ? undefined : end).trim();
  const cut = Math.max(head.lastIndexOf('. '), head.lastIndexOf('• '), head.lastIndexOf('— '), head.lastIndexOf(': '));
  return { head: (cut < 0 ? head : head.slice(cut + 2)).trim(), tail };
}

const SUBJ = /(?:^|, |\band |\bthen )(you|its owner|(?:that|the) player|enchanted player|target (?:opponent|player)|each player (?:this creature|~) attacked this turn|each (?:opponent|player)(?: who doesn't control an? [a-z ,]+?| with exactly (?:\d+|[a-z]+) life)?)$/;

function readWords(c, hasCond) {
  let s = c.head, m, when = null;
  if ((m = /^at the beginning of (that turn's|your next) end step, /.exec(s))) { when = m[1] === 'your next' ? 'your_next_end' : 'that_turn_end'; s = s.slice(m[0].length); }
  // (T326 Etrata: "That player loses the game if they own three or more exiled cards with hit counters on them": the data's
  // condition holds the "if", read/branch.js owns_exiled_ctr)
  if (c.tail && !/^,? then each player (?:gains|loses) \d+ life$/.test(c.tail) && !(hasCond && /^if they own (?:\w+) or more exiled cards with [a-z]+ counters on them$/.test(c.tail)) && !(hasCond && /^if the ring has tempted you \w+ or more times this game$/.test(c.tail))) return null;
  if (!(m = SUBJ.exec(s))) return null;
  const subj = m[1], before = s.slice(0, m.index + m[0].length - m[1].length);
  // a condition before the subject ("if you don't, ", "then if it has no oil counters on it, ", an intervening "if"): the data
  // must hold it, or the loss would be unconditional
  if (/\bif\b/.test(before) && !hasCond) return null;
  if (before && !/^(?:[^"]*?\b(?:gains?|has|have) (?=(?:when|whenever|at) ))?(?:(?:when|whenever|at) [^,]+, )?(?:[^,]+?,? then )?(?:(?:then )?if [^,]+, |when you do, |otherwise, )?(?:[^,]+ and )?$/.test(before)) return null;
  let rd = null;
  if (subj === 'you') rd = { who: 'you' };
  else if (/^(?:that|the) player$/.test(subj)) rd = { who: 'that' };
  else if (subj === 'enchanted player') rd = { who: 'enchanted' };
  else if (subj === 'its owner' && hasCond) rd = { who: 'owner_it' };   // T326 (The Deck of Many Things: "When that creature dies, its owner loses the game": the dead creature's owner, effects.js)   // e2 (Sinner's Judgment): the player this Aura enchants (effects.js)
  else if ((m = /^target (opponent|player)$/.exec(subj))) rd = { who: 'target_' + m[1] };
  else if (/^each player (?:this creature|~) attacked this turn$/.test(subj)) rd = { who: 'attacked_by_src' };   // T326 (Angel of Destiny): Game#combatPhase records o.atkOpps
  else if ((m = /^each (opponent|player)$/.exec(subj))) rd = { who: m[1] === 'opponent' ? 'opps' : 'all' };
  else if ((m = /^each (opponent|player) who doesn't control an? ([a-z ,]+)$/.exec(subj))) {
    let ts = m[2].split(/,? or |, /).map(x => x.trim());
    if (/^legendary /.test(ts[0])) ts = ts.map(x => (/^legendary /.test(x) ? x : 'legendary ' + x));    // "legendary creature or planeswalker"
    if (ts.every(x => TYPES.includes(x.replace(/^legendary /, '')))) rd = { who: m[1] === 'opponent' ? 'opps' : 'all', notCtl: ts };
  } else if ((m = /^each player with exactly (\d+|[a-z]+) life$/.exec(subj)) && num(m[1]) != null) rd = { who: 'all', lifeIs: num(m[1]) };
  if (rd) rd.when = when;
  return rd;
}

function read(e, a, def, hasCond) {
  if (!e || e.op !== 'lose_game') return null;
  if (e.rd && e.rd.pact) return e.rd;
  const pm = def && def.types && (def.types.has('instant') || def.types.has('sorcery')) ? PACT.exec(lc(def.text)) : null;
  if (pm) { const rd = { who: 'you', when: 'your_next_upkeep', pact: pm[1].toUpperCase(), key: 'pact|' + pm[1] + '|' + def.name }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  const own = lc(e.text);
  let s = VERB.test(own) ? own : '';
  // c5c34c (Frodo, Sauron's Bane): a granted "Whenever …, that player loses the game if the Ring has tempted you four or more times
  // this game. Otherwise, …" (the data files the loss with no words, under the grant): the quoted ability's own words
  if (!s && a && a.text) { const qm = /"(whenever [^"]*?\blose(?:s)? the game if the ring has tempted you \w+ or more times this game\.[^"]*)"/.exec(lc(a.text)); if (qm) s = qm[1]; }
  if (!s && a && a.text) { const t = lc(a.text).replace(/"[^"]*"/g, x => (VERB.test(lc(own)) ? x : x.slice(1, -1))); s = t; }
  const cond = !!hasCond || !!e.condition || !!(a && ((a.trigger && a.trigger.condition) || a.condition)) || !!(a && (a.effects || []).some(x => x && x.op === 'branch' && x.condition && (x.sub || []).includes(e)));   // (e2 Sinner's Judgment: the branch it is under holds the "if")
  const key = s + '|' + cond + '|' + ((def && def.name) || '');
  if (e.rd && (e.rd.key === key || e.rd.pact)) return e.rd;
  // trip3 (Vessel of the All-Consuming): "Whenever this creature deals damage to a player, if it has dealt 10 or more damage to that
  // player this turn, they lose the game.": they are that player (the trigger's condition: read/branch.js self_dealt_pl)
  if (/^they lose the game\.?$/.test(own) && a && a.trigger && a.trigger.event === 'deals_damage' && /^whenever (?:this creature|~) deals damage to a player, if it has dealt \w+ or more damage to that player this turn, they lose the game\.?$/.test(lc(a.text).trim())) {
    const rd = { who: 'that', when: null, key };
    Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd;
  }
  // c5c34c (Alchemist's Gambit): "Take an extra turn after this one. During that turn, damage can't be prevented. [At the beginning of
  // that turn's end step, you lose the game.]" with the loss in a cleave card's square brackets: those words (cast for its cleave
  // cost, cards.js cleaveDef removes them: no loss, rd.cleavedOut)
  if (!VERB.test(own) && def && (def.alternative || []).some(x => x && x.name === 'cleave')) {
    const bm = /\[(at the beginning of that turn's end step, you lose the game)\.?\]/.exec(s);
    if (bm) s = bm[1];
  }
  if (!VERB.test(own) && def && def.cleaved && /\btake an extra turn after this one\./.test(s) && !/\blose the game\b/.test(s)) { const rd0 = { who: 'you', cleavedOut: true, key }; Object.defineProperty(e, 'rd', { value: rd0, enumerable: false, writable: true, configurable: true }); return rd0; }
  const c = s ? clauseOf(s + (/\.$/.test(s) ? '' : '.')) : null;
  // the same words twice in one ability (two modes): one reading
  const rd = (c && readWords(c, cond)) || { unread: s || lc(a && a.text) || '(no words)' };
  rd.key = key;
  // a "condition" the data made of words this reader reads itself (the delayed trigger's moment, "who doesn't control ...",
  // "with exactly 13 life"): the handler applies it, so it is not a condition for runList
  if (!rd.unread && e.condition && /^(?:at the beginning of (?:that turn's|your next) end step|who doesn't control |each player with exactly )/i.test(String(e.condition.text || '').trim())) e.condition = null;
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}

const PACT = /\bat the beginning of your next upkeep, pay ((?:\{[^}]+\})+)\. if you don't, you lose the game\b/;

function parse(def) {
  if (!def) return def;
  const pact = (def.types && (def.types.has('instant') || def.types.has('sorcery'))) ? PACT.exec(lc(def.text)) : null;
  if (pact) readPact(def, pact[1].toUpperCase());
  const walk = (effs, a, cond) => { for (const e of [].concat(effs || [])) { if (!e || typeof e !== 'object') continue; const c = cond || !!e.condition || e.op === 'branch'; if (e.op === 'lose_game' && !(e.rd && e.rd.pact)) read(e, a, def, cond || !!e.condition); walk(e.sub, a, c); walk(e.then, a, c); walk(e.else, a, c); if (e.modes && e.modes.options) for (const o of e.modes.options) walk(o, a, cond); } };
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    walk(a.effects, a, false);
  }
  return def;
}

// The Pacts: one lose_game effect, on the spell's own (static) ability, read as the pact.
function readPact(def, cost) {
  const has = es => [].concat(es || []).some(e => e && (e.op === 'lose_game' || has(e.sub)));
  let le = null;
  const take = es => { for (const e of [].concat(es || [])) { if (!e) continue; if (e.op === 'lose_game') return e; const x = take(e.sub); if (x) return x; } return null; };
  // a trigger of the instant ("At the beginning of your next upkeep" filed as the card's own trigger): never fires from a graveyard
  def.triggers = (def.triggers || []).filter(r => { if (!r || !r.a || !has(r.a.effects)) return true; le = le || take(r.a.effects); return false; });
  const st = (def.statics || []).find(r => r && r.a && has(r.a.effects));
  if (st) {
    le = take(st.a.effects);
    // the branch that holds it: its "condition" is the pact's own words, not a condition of the spell
    st.a.effects = st.a.effects.map(e => (e && e.op === 'branch' && has(e.sub) ? le : e));
  } else if (le && def.statics && def.statics.length) def.statics[def.statics.length - 1].a.effects.push(le);
  if (!le) return;
  le.condition = null;                  // "If you don't": the pact's own payment, made by the handler
  const rd = { who: 'you', when: 'your_next_upkeep', pact: cost, key: 'pact|' + cost + '|' + def.name };
  Object.defineProperty(le, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
}
module.exports = { read, parse, readWords };
