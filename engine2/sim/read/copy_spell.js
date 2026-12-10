'use strict';
// Reader for copy_spell, FIRST SLICE ONLY (known gap, 9 Dec): whose spell a "copy target … spell" effect may copy. The
// rest of the part (how many copies, new targets or not, "except", copies of abilities) is still decided in the handler
// and belongs to part task P21, which should move it here. The handler (effects.js OPS.copy_spell) reads:
//
//   e.rd.key     the words it was read from
//   e.rd.whose   'you'  only a spell you control ("Copy target instant or sorcery spell you control", Increasing Vengeance)
//                'any'  any player's spell ("Copy target instant or sorcery spell", Twincast, Reverberate, Fork)
//   e.rd.onStack true when the target is given only as "something on the stack" (Fork): it is a target spell all the same
//
// A copy is controlled by the player who made it (707.10), whoever controls the original.

const lc = s => String(s == null ? '' : s).toLowerCase();

function read(e, a) {
  const words = lc(e && e.text) + ' ' + lc(a && a.text);
  if (e.rd && e.rd.key === words) return e.rd;
  const obj = (e.target && e.target.object) || {};
  const own = obj.controller === 'you' || /\btarget\b[^.]*\bspell you control\b/.test(words);
  // The data sometimes keeps only the tail of the sentence as the effect's words (Fork: "except that the copy is red. You
  // may choose new targets for the copy."); its target then says where the thing is: a spell is what is on the stack.
  const onStack = !!(e.target && e.target.n_targets && obj.zone === 'stack');
  e.rd = { key: words, whose: own ? 'you' : 'any', onStack };
  return e.rd;
}

/** Called once per card as it is loaded (cards.js castOptions), like the other readers. */
function parse(def) {
  for (const a of (def && def.abilities) || []) {
    const walk = effs => { for (const e of effs || []) { if (!e) continue; if (e.op === 'copy_spell') read(e, a); for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k])); if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk([].concat(o)); } };
    walk(a.effects);
  }
}

module.exports = { read, parse };
