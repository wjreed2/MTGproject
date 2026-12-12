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
const cache = new Map();

function optsOf(w) {
  const m = /^([a-z][a-z' -]*?(?:, [a-z][a-z' -]*?)*),? or ([a-z][a-z' -]*?)$/.exec(w);
  if (!m || /^(?:an?|another|up to|one) /.test(w)) return null;
  return m[1].split(/, /).concat([m[2]]).map(s => s.trim());
}
function objOf(w) {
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
    out = { kind: opts ? 'choice' : f ? 'object' : null, opts, f, voters: m[2] === 'player' ? 'each_player' : 'each_opponent', secret: !!m[3], unread: null };
    if (!out.kind) out.unread = 'voting for ' + w;
    else if (!m[1] && !m[3]) out.unread = 'votes without "starting with you": ' + w;
    else {
      // every other use of the word "vote" must be one the parts read
      let rest = t.replace(m[0], ' ');
      const O = opts ? '(?:' + opts.map(esc).join('|') + ')' : null;
      if (O) {
        rest = rest.replace(new RegExp('\\b(?:for each|the number of|twice the number of) ' + O + ' votes?\\b', 'g'), ' ')
          .replace(new RegExp('\\bif ' + O + ' gets more votes(?: or the vote is tied)?\\b', 'g'), ' ');
      } else rest = rest.replace(/\bwith the most votes or tied for most votes\b/g, ' ');
      const left = /\bvot(?:e|es|ed|ing|er)\b[^.]*/.exec(rest);
      if (left) out.unread = 'votes: ' + left[0].slice(0, 80);
      // every "gets more votes" must have its other arm ("or the vote is tied") for a two-way vote; otherwise a tie does nothing (fine)
    }
  }
  cache.set(t, out);
  return out;
}
/** Additional votes a permanent gives its controller while voting (701.38d): { n, may } or null. */
function extraOf(def) {
  const t = lc(def && def.text);
  if (/\bwhile voting, you may vote an additional time\b/.test(t)) return { n: 1, may: true };
  if (/\bwhile voting, you get an additional vote\b/.test(t)) return { n: 1, may: false };
  return null;
}
module.exports = { of, extraOf, VOTE };
