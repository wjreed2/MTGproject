'use strict';
// T1 (11 Dec): "You may spend mana as though it were mana of any color" (609.4b) and "You can spend mana of any type to cast
// creature spells" (Chromatic Orrery, Mycosynth Lattice, Vizier of the Menagerie, Oath of Nissa, Case File Auditor, Agatha's
// Soul Cauldron). One reading for the three ops the data files these under (grant_ability, restriction, cost_reduction):
//   read(text) -> null (not this wording) | { who, anyType, scope } | { unread }
//     who      'you' (the permanent's controller) | 'all' ("Players may …": every player)
//     anyType  true for "mana of any type" (colorless {C} too); false for "as though it were mana of any color" ({C} still
//              needs colorless mana, 106.1b / 609.4b)
//     scope    { kind: 'all' } every cost (spells and abilities) | { kind: 'spells', types: [..], sub: [..] } spells of those
//              kinds | { kind: 'abilities', of: 'creatures_you_control' } activation costs of abilities of creatures you control
// Game#spendAnyFor(obj, how, src) applies it: a coloured pip of the cost may be paid with any mana (pips -> generic).
const lc = s => String(s || '').toLowerCase().trim().replace(/\.$/, '').trim();
const HEAD = /^(you|players) (?:may|can) spend mana (as though it were mana of any colou?r|of any type)(?: to (.+))?$/;
const TYPES = new Set(['creature', 'artifact', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle', 'land']);
function read(text) {
  const t = lc(text);
  if (!/\bspend mana\b/.test(t)) return null;
  const m = HEAD.exec(t);
  if (!m) return /^(you|players) (?:may|can) spend mana (as though|of any type)/.test(t) ? { unread: String(text || '') } : null;
  const out = { who: m[1] === 'players' ? 'all' : 'you', anyType: /any type/.test(m[2]) };
  const rest = m[3];
  if (!rest) return Object.assign(out, { scope: { kind: 'all' } });
  let s;
  if ((s = /^cast ([a-z]+) spells$/.exec(rest))) {
    const w = s[1];
    if (TYPES.has(w)) return Object.assign(out, { scope: { kind: 'spells', types: [w] } });
    if (/^[a-z]+$/.test(w) && w !== 'spells') return Object.assign(out, { scope: { kind: 'spells', sub: [w] } });   // "Case spells"
  }
  // T190 (Drana and Linvala): "to activate those abilities" after "… has all activated abilities of …": the inherited ones of the
  // permanent that says it (fits: rec.granted on that permanent)
  if (/^activate those abilities$/.test(rest)) return Object.assign(out, { scope: { kind: 'inherited' } });
  // T326 (Nathan Drake, Treasure Hunter): "to cast spells you don't own or to activate abilities of permanents you control but don't
  // own": a spell or a permanent that is another player's card (a stand-in or a stolen permanent: obj.stolen)
  if (/^cast spells you don'?t own or to activate abilities of permanents you control but don'?t own$/.test(rest)) return Object.assign(out, { scope: { kind: 'not_own' } });
  // T326 (Manascape Refractor): "to pay the activation costs of this artifact's abilities": its own abilities, the inherited ones too
  if (/^pay the activation costs of (?:this (?:artifact|creature|permanent)|~)'s abilities$/.test(rest)) return Object.assign(out, { scope: { kind: 'own_abilities' } });
  if (/^activate abilities of creatures you control$/.test(rest)) return Object.assign(out, { scope: { kind: 'abilities', of: 'creatures_you_control' } });
  return { unread: String(text || '') };
}
/** Does the reading let this cost be paid with any mana: how 'cast' (def: the spell) or 'activate' (obj: the permanent whose
 *  ability it is, ctl: its controller's game, g: the payer). */
function fits(sp, how, def, obj, g, src, rec) {
  if (!sp || sp.unread) return false;
  const sc = sp.scope || {};
  if (sc.kind === 'all') return true;
  if (sc.kind === 'spells') {
    if (how !== 'cast' || !def) return false;
    if (sc.types) return sc.types.every(ty => def.types && def.types.has(ty));
    if (sc.sub) return sc.sub.every(s => (def.subLc || []).includes(s) || (def.subLc || []).includes(s.replace(/s$/, '')));
    return false;
  }
  if (sc.kind === 'not_own') return !!obj && !!obj.stolen && (how === 'cast' || (how === 'activate' && (obj.home || g) === g));
  if (sc.kind === 'own_abilities') return how === 'activate' && !!obj && obj === src;
  if (sc.kind === 'inherited') return how === 'activate' && !!obj && obj === src && !!(rec && rec.granted && rec.from);
  if (sc.kind === 'abilities') return how === 'activate' && !!obj && (obj.home || g) === g && g.isCreature(obj);
  return false;
}
/** The cost with the pips any mana may pay turned into generic mana ({C} kept unless any type). */
function widen(cost, anyType) {
  const pips = cost.pips || [];
  const keep = pips.filter(p => p === 'C' && !anyType);
  const moved = pips.length - keep.length;
  if (!moved) return cost;
  const o = Object.assign({}, cost, { pips: keep, generic: (cost.generic || 0) + moved });
  if (o.two) o.two = [];
  return o;
}
module.exports = { read, fits, widen };
