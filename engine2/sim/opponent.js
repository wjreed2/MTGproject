'use strict';
// engine2/sim — the default opponent: a stand-in for "a typical player at the table".
//
// Opponents here still do not attack, block or interact. What they do is take an ordinary
// turn (draw, usually play a land, cast spells off a typical curve) and make the choices
// your cards put to them: pay {2} for Smothering Tithe or hand over a Treasure, pay {1}
// for Rhystic Study, discard or lose life. The kernel calls only the functions returned by
// `makeOpponent`, so a different table (stingier, greedier, a human, a model) drops in.
//
// The policy is deliberately simple and readable. It is a judgement about how people play,
// not a rule of the game — see docs/27-goldfish-sim.md.

// Mana value of the next spell an opponent wants to cast, and what kind of spell it is.
const CURVE = [[1, 0.15], [2, 0.25], [3, 0.25], [4, 0.17], [5, 0.10], [6, 0.08]];
const TYPES = [['creature', 0.45], ['artifact', 0.15], ['enchantment', 0.10], ['instant', 0.15], ['sorcery', 0.15]];

function pick(rng, table) {
  let r = rng();
  for (const [v, p] of table) { if (r < p) return v; r -= p; }
  return table[table.length - 1][0];
}

function makeOpponent(options) {
  const opt = Object.assign({ keepForOwnTurn: 3 }, options);
  return {
    /** Land drop this turn? Always early; later only when they still have one. */
    playsLand(g, opp) { return opp.lands < 4 || g.rng() < 0.6; },

    /** The next spell they cast this turn, or null when they are done. */
    nextSpell(g, opp) {
      const cost = pick(g.rng, CURVE);
      if (cost > opp.mana) return null;
      return { cost, type: pick(g.rng, TYPES) };
    },

    /**
     * Pay a tax of `n` mana, or let the effect happen? `info.kind` is 'cast' (a tax on the
     * spell they are casting), 'draw', or 'other'.
     *  - Never when they cannot afford it; always, when it saves their spell from a counterspell.
     *  - On their own turn, before they have cast anything, they keep enough mana to
     *    develop: a tax is paid only out of what is left over.
     *  - A tax on a spell is paid from what is left after the spell; big taxes ({4} for
     *    Mystic Remora) only when there is plenty to spare.
     */
    payTax(g, opp, n, info) {
      if (n <= 0) return true;
      if (n > opp.mana) return false;
      if (info.kind === 'counter') return true;               // their spell is countered otherwise
      const ownTurnEarly = g.actingOpp === opp && opp.spellsTurn === 0 && info.kind !== 'cast';
      if (ownTurnEarly) return opp.mana - n >= opt.keepForOwnTurn;
      if (n > 2) return opp.mana - n >= 2;
      return true;
    },

    /** "Loses `life` unless they discard `cards`": discard spare cards, or when life is short. */
    discardInstead(g, opp, cards, life) {
      if (opp.hand < cards) return false;
      return opp.hand - cards >= 3 || opp.life <= life * 3;
    },
  };
}

module.exports = { makeOpponent };
