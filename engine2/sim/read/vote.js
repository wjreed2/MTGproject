'use strict';
// T69: voting (701.38). "Will of the council —", "Council's dilemma —", "Secret council —" and plain "starting with you, each
// player votes for A or B" abilities, read ONCE from the ability's words:
//
//   of(text) -> null (no vote in these words) | { kind, opts, voters, secret, unread }
//     kind    'choice' (votes for one of the named words: opts, lower case) | 'object' (votes for a permanent: f)
//     voters  'each_player' | 'each_opponent' (in turn order, starting with the ability's controller, 701.38a)
//     f       (object) { types, notYours }: "a nonland permanent you don't control", "a creature you don't control"
//     unread  the words when some use of the votes is not one the engine counts (the votes are still cast; the ability is a gap)
//
// What the other parts read from the votes (effects.js runVote keeps them on ctx.votes = { counts, top, byVoter }):
//   "for each <opt> vote", "the number of <opt> votes"     read/amount.js family 'votes' -> filter.js quantity
//   "if <opt> gets more votes [or the vote is tied]"         read/branch.js k 'votes' -> filter.js evalRd
//   "each permanent with the most votes or tied for most votes"  filter.js interpretText (ctx.votes.top)
// "While voting, you may vote an additional time" / "you get an additional vote" (701.38d): extraOf(def) on a permanent the voter
// controls.
const lc = s => String(s == null ? '' : s).toLowerCase();
const VOTE = /(?:^|[.:—,]\s*)(?:(starting with you), )?each (player|opponent) (secretly )?votes for (.+?)(, then those votes are revealed)?\.(?=\s|$)/;
// T344: "Each opponent chooses fame or fortune." (Seize the Spotlight): a round of choices, not a vote (701.38c): each chooser,
// in turn order starting with the active player (101.4), picks one of the named words; the same tally (round: true). Read uses:
// "For each player who chose <opt>, …" (read/branch.js chose_each: the branch runs once per such player, "that player" bound).
const CHOICE = /(?:^|[.:—,]\s*)each (player|opponent) (secretly )?chooses ([a-z][a-z' -]*?(?:, [a-z][a-z' -]*?)*,? or [a-z][a-z' -]*?)(, then (?:the|those) choices are revealed)?\.(?=\s|$)/;
const cache = new Map();

function optsOf(w) {
  const m = /^([a-z][a-z' -]*?(?:, [a-z][a-z' -]*?)*),? or ([a-z][a-z' -]*?)$/.exec(w);
  if (!m || /^(?:an?|another|up to|one) /.test(w)) return null;
  return m[1].split(/, /).concat([m[2]]).map(s => s.trim());
}
function objOf(w) {
  // T326 (Vault 11: Voter's Dilemma): "up to one creature": any creature, and a voter may vote for none (f.upTo; effects.js voteAt)
  const u = /^up to one (nonland permanent|creature|permanent)$/.exec(w);
  if (u) return { types: [u[1] === 'creature' ? 'creature' : 'permanent'], nonland: /^nonland/.test(u[1]), notYours: false, upTo: true };
  // T326 (Custodi Squire): "an artifact, creature, or enchantment card in your graveyard": a card in the caster's graveyard (f.gy)
  const gy = /^an? ([a-z]+(?:, [a-z]+)*,? (?:or [a-z]+)?) card in your graveyard$/.exec(w);
  if (gy) return { types: gy[1].replace(/,? or /, ', ').split(/, /).map(x => x.trim()).filter(Boolean), gy: true, notYours: false };
  const m = /^an? (nonland permanent|creature|permanent) you don'?t control$/.exec(w);
  return m ? { types: [m[1] === 'creature' ? 'creature' : 'permanent'], nonland: /^nonland/.test(m[1]), notYours: true } : null;
}
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function of(text) {
  const t = lc(text).replace(/\s+/g, ' ').trim();
  if (cache.has(t)) return cache.get(t);
  let out = null;
  const m = VOTE.exec(t);
  if (m) {
    const w = m[4].trim(), opts = optsOf(w), f = opts ? null : objOf(w);
    // e2 (Círdan the Shipwright): "votes for a player": any living player, the voter too (effects.js voteAt ctx.votes.perSeat)
    const pl = !opts && /^(?:a|another) player$/.test(w), another = pl && /^another/.test(w);   // (e2 Mob Verdict: "another player": never the voter)
    out = { kind: opts ? 'choice' : f ? 'object' : pl ? 'player' : null, another, opts, f, voters: m[2] === 'player' ? 'each_player' : 'each_opponent', secret: !!m[3], unread: null };
    if (!out.kind) out.unread = 'voting for ' + w;
    else if (!m[1] && !m[3]) out.unread = 'votes without "starting with you": ' + w;
    else {
      // every other use of the word "vote" must be one the parts read
      let rest = t.replace(m[0], ' ');
      const O = opts ? '(?:' + opts.map(esc).join('|') + ')' : null;
      if (O) {
        // (T344 (Expropriate): "For each money vote, choose a permanent owned by the voter …": the voter of that vote, OPS.branch vote_each)
        rest = rest.replace(new RegExp('(\\bfor each ' + O + ' vote, [^.]*?)\\bowned by the voter\\b', 'g'), '$1 ')
          // T326 (Elrond of the White Council): "For each fellowship vote, the voter chooses a creature they control. You gain control of each
          // creature chosen this way …" (read/gain_control.js vote_chosen)
          .replace(new RegExp('\\bfor each ' + O + ' vote, the voter chooses a creature they control\\b', 'g'), ' ')
          .replace(new RegExp('\\b(?:for each|the number of|twice the number of) ' + O + ' votes?\\b', 'g'), ' ')
          .replace(new RegExp('\\bif ' + O + ' gets more votes(?: or the vote is tied)?\\b', 'g'), ' ')
          .replace(/\beach colou?r with the most votes or tied for (?:the )?most votes\b/g, ' ');   // T326 (Council Guardian: grant_keyword protVotes)
      } else if (pl) rest = rest.replace(/\bfor each vote (?:they|it|that player|an opponent|you) received\b/g, ' ').replace(/\beach player who received no votes\b/g, ' ');
      else rest = rest.replace(/\bfor each (?:creature|permanent) with one or more votes, put that many [a-z]+ counters on it\b/g, ' ').replace(/\bwith the most votes or tied for most votes\b/g, ' ').replace(/\bif no (?:creature|permanent) got votes\b/g, ' ');   // (T326 Vault 11: read/branch.js no_votes)
      const left = /\bvot(?:e|es|ed|ing|er)\b[^.]*/.exec(rest);
      if (left) out.unread = 'votes: ' + left[0].slice(0, 80);
      // every "gets more votes" must have its other arm ("or the vote is tied") for a two-way vote; otherwise a tie does nothing (fine)
    }
  }
  if (!m) {
    const c = CHOICE.exec(t), opts = c ? optsOf(c[3].trim()) : null;
    if (c) {
      out = { kind: opts ? 'choice' : null, opts, voters: c[1] === 'player' ? 'each_player' : 'each_opponent', secret: !!c[2], round: true, unread: null };
      if (!opts) out.unread = 'choosing ' + c[3];
      else if (c[2] && !c[4]) out.unread = 'secret choices never revealed: ' + c[3];
      else {
        // (T344: a secret round is chosen with no one seeing the others' choices, then revealed together: effects.js voteAt;
        // "if each opponent chose O" (read/branch.js chose_all), "each opponent who chose O" (read/damage.js opps_chose))
        const O = '(?:' + opts.map(esc).join('|') + ')';
        const rest = t.replace(c[0], ' ').replace(new RegExp('\\bfor each (?:player|opponent) who chose ' + O + '\\b', 'g'), ' ')
          .replace(new RegExp('\\bif each (?:player|opponent) chose ' + O + '\\b', 'g'), ' ').replace(new RegExp('\\beach opponent who chose ' + O + '\\.?$', 'g'), ' ').replace(new RegExp('\\beach opponent who chose ' + O + '\\.(?=\\s)', 'g'), ' ');
        const left = /\b(?:chose|chooses|choice|choices)\b[^.]*/.exec(rest);
        if (left) out.unread = 'choices: ' + left[0].slice(0, 80);
      }
    }
  }
  cache.set(t, out);
  return out;
}
/** T344: a branch "For each player who chose <opt>, …" of a read choice round is read (e.rd chose_each): the branch op loops it. */
function parse(def) {
  for (const k of ['activated', 'triggers', 'statics', 'replacements']) for (const r of (def && def[k]) || []) {
    const a = r && (r.a || r); if (!a || !a.effects) continue;
    const V = of(a.text); if (!V || V.unread || !V.opts) continue;
    // T344 (Expropriate): "For each time vote, …" of a read vote: once per such vote (OPS.branch vote_each), the voter bound
    if (!V.round) { for (const w of a.effects) for (const e of [w].concat((w && w.op === 'repeat_for_each' && w.sub) || [])) { if (!e || e.op !== 'branch' || !e.condition) continue;
      const m = /^for each ([a-z][a-z' -]*?) vote$/.exec(lc(e.condition.text).trim().replace(/[.,]$/, ''));
      if (m && V.opts.includes(m[1])) try { Object.defineProperty(e, 'rd', { value: { key: 'vote_each|' + m[1], form: 'vote_each', opt: m[1] }, enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } }
      continue; }
    for (const e of a.effects) { if (!e || e.op !== 'branch' || !e.condition) continue;
      const m = /^for each (?:player|opponent) who chose ([a-z][a-z' -]*?)\.?$/.exec(lc(e.condition.text).trim());
      if (m && V.opts.includes(m[1])) try { Object.defineProperty(e, 'rd', { value: { key: 'chose_each|' + m[1], form: 'chose_each', opt: m[1] }, enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } }
    // "If each opponent chose silence, … If each opponent chose snitch, … Otherwise, …" (Prisoner's Dilemma): the Otherwise is the
    // arm where none of those held (effects.js OPS.branch chose_else), not only the one just before it (filter.js 'otherwise')
    const alls = [];
    for (const e of a.effects) { if (!e || e.op !== 'branch' || !e.condition) { alls.length = 0; continue; }
      const c = lc(e.condition.text).trim().replace(/[.,]$/, ''), m = /^if each (?:player|opponent) chose ([a-z][a-z' -]*?)$/.exec(c);
      if (m && V.opts.includes(m[1])) { alls.push(m[1]); continue; }
      if (c === 'otherwise' && alls.length > 1) try { Object.defineProperty(e, 'rd', { value: { key: 'chose_else|' + alls.join('|'), form: 'chose_else', all: alls.slice() }, enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ }
      alls.length = 0; }
  }
}
/** Additional votes a permanent gives its controller while voting (701.38d): { n, may } or null. */
function extraOf(def) {
  const t = lc(def && def.text);
  if (/\bwhile voting, you may vote an additional time\b/.test(t)) return { n: 1, may: true };
  if (/\bwhile voting, you get an additional vote\b/.test(t)) return { n: 1, may: false };
  return null;
}
/**
 * T344: "each opponent who voted for a choice you voted for" / "… a choice you didn't vote for" (Erestor of the Council, Model of
 * Unity, Grudge Keeper): does the player `them` have a vote that `you` also cast (same) / a vote `you` did not cast (diff), in a
 * finished vote's byVoter (effects.js voteAt). A player with several votes can be both (701.38d).
 */
function votedWith(votes, you, them, same) {
  const by = (votes && votes.byVoter) || [], mine = by.filter(x => x.voter === you).map(x => x.vote), theirs = by.filter(x => x.voter === them).map(x => x.vote);
  return same ? theirs.some(v => mine.includes(v)) : theirs.some(v => !mine.includes(v));
}
/** The words "(opponents|opponent) who voted for a choice you (didn't )?vote(d)? for": 'same' | 'diff' | null. */
function votedWords(s) { const m = /\bopponents? who voted for a choice you (didn'?t vote|voted) for\b/.exec(String(s || '').toLowerCase()); return m ? (m[1] === 'voted' ? 'same' : 'diff') : null; }
module.exports = { of, extraOf, parse, VOTE, CHOICE, votedWith, votedWords };
