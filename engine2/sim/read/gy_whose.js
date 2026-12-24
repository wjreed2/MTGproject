'use strict';
// Whose graveyard a count of graveyard cards means (house playtest 23 Dec, A2-A4 / A41 / A42 / A55 / A74).
// The card data files "the number of creature cards in target player's graveyard" (Corpse Augur), "… in that player's
// graveyard" (The Mouth of Sauron) and "… in all graveyards" (Nighthowler, Bonehoard, Exoskeletal Armor) as a count of
// graveyard cards with no owner or with its controller's: every one of them counted its controller's graveyard, silently.
// The owner is in the words of the effect (or, for an effect filed without words, of its ability). Read here once:
//   n.gyOf = 'all'   every player's graveyard
//   n.gyOf = 'tp'    the graveyard of the player this ability targets / the earlier step named ("that player")
//   n.gyOf = 'opps'  the opponents' graveyards
// (non-enumerable, on the amount). filter.js quantity0 counts by it; effects.js handCountKey makes the player a target
// of the ability's (n.gyTarget, on the first such amount).
const lc = s => String(s || '').toLowerCase();
const KINDS = ['abilities', 'activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities'];
const NOUN = "(?:[a-z]+(?:,? (?:and|or|and/or) [a-z]+)*(?: and/or [a-z]+)? )?cards?";
const TAIL = new RegExp("\\b(?:the number of|for each|the total number of) " + NOUN + " in (all graveyards|each graveyard|all players'? graveyards|target (player|opponent)'s graveyard|that (?:player|opponent)'s graveyard|their graveyard|(?:your|each) opponents'? graveyards)\\b");
const set = (o, k, v) => { if (o[k] === undefined) Object.defineProperty(o, k, { value: v, enumerable: false, configurable: true, writable: true }); };
function walk(effs, fn) {
  for (const e of effs || []) {
    if (!e || typeof e !== 'object') continue;
    fn(e);
    for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k]), fn);
    if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk([].concat(o), fn);
  }
}
function parse(def) {
  const seen = new Set();
  for (const k of KINDS) for (const r of def[k] || []) {
    const a = r && (r.a || r); if (!a || !Array.isArray(a.effects) || seen.has(a)) continue; seen.add(a);
    let targetsPlayer = false, gaveTarget = false;
    walk(a.effects, e => { if (e.target && /^target_(?:player|opponent)$/.test(e.target.who || '')) targetsPlayer = true; });
    walk(a.effects, e => {
      for (const key of ['n', 'times']) {
        const n = e[key], of = n && n.kind === 'count' && n.of;
        if (!of || of.zone !== 'graveyard' || n.gyOf !== undefined) continue;
        if (of.controller && of.controller !== 'you' && of.controller !== 'any') continue;   // the data named another owner
        const own = lc(of.text);
        if (own && !/\bgraveyards?\b/.test(own) && !/^[a-z, /-]*cards?$/.test(own.trim())) continue;   // other words of its own: their reader's
        // the count's own words when they name a graveyard (and nothing after it: "… that was put there from the battlefield
        // this turn" is another reader's), else the effect's, else its ability's
        const ownGy = !!own && /\bgraveyards?\b/.test(own);
        const m = ownGy ? TAIL.exec('the number of ' + own.replace(/^(?:the number of|for each) /, '')) : TAIL.exec(lc(e.text)) || TAIL.exec(lc(a.text));
        if (!m || (ownGy && !own.trim().endsWith(m[1]))) continue;
        const w = m[1];
        if (/^(?:all|each)\b/.test(w)) { set(n, 'gyOf', 'all'); continue; }
        if (/opponents/.test(w)) { set(n, 'gyOf', 'opps'); continue; }
        if (/^their\b/.test(w) && !targetsPlayer) continue;   // "their graveyard" of an event's player: not read here
        set(n, 'gyOf', 'tp');
        // "target player's graveyard": the player is a target of the ability's (115.1). The first such amount carries it
        // (handCountKey: its step's own target player when the data gave it one, else a target of the amount's own); the
        // ability's later amounts count the same player (filter.js: the player already picked)
        if (m[2] && !gaveTarget) { set(n, 'gyTarget', 'target_' + m[2]); gaveTarget = true; }
      }
    });
  }
}
module.exports = { parse };
