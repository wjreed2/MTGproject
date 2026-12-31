'use strict';
/**
 * The part `activated` (P11): the COST and TIMING of an activated ability, read once from its words.
 *
 * read(a, def) writes `a.rd` (cached on the ability; the same IR ability object always has the same words):
 *   rd.parts   the cost's free-text pieces (a.cost.other, split at ", " and " and "), each { k, … }:
 *              tap_others { n, x, another, f }       "Tap two untapped Elves you control", "Tap another creature you control"
 *              untap_others { n, f }                 "Untap a tapped creature you control"
 *              return_own { n, f }                   "Return a land / a Forest / an Elf you control to its owner's hand"
 *              return_self                           "Return this creature to its owner's hand"
 *              bottom_self                           "Put this creature on the bottom of its owner's library" (T215)
 *              exert                                  "Exert this creature"
 *              counter_self { kind }                  "Put a -1/-1 counter on this creature", "Put a page counter on this artifact"
 *              exile_self                             "Exile this artifact"
 *              sac_self                               "Sacrifice this creature" (also a.cost.sacrifice)
 *              sac_x { kind }                         "Sacrifice X artifacts"
 *              sac_mv_x                               "Sacrifice a creature with mana value X" (X = its mana value; Sidisi)
 *              sac_distinct { n, type }               "Sacrifice three artifact tokens with different names" (in cost.sacrifice.text)
 *              discard_hand | discard_random | discard_kind { n, f }
 *              gy_exile { n, x, kind, self }          "Exile two cards from your graveyard", "Exile X cards …", "… and this creature"
 *              exile_card { zone, f }                 "Exile a creature card from your graveyard / a nonland card from your hand"
 *              gy_top { kind }                        (P11c) "Exile the top [creature] card of your graveyard"
 *              exile_top { n }                        "Exile the top card of your library"
 *              gy_mv_x { kind }                       "Exile an artifact card with mana value X from your graveyard" (T324)
 *              gy_exile_single { n, kind }            "Exile two creature cards from a single graveyard" (T324)
 *              exiled_to_gy { kind }                  "Put a creature card exiled with this permanent into its owner's graveyard" (T324)
 *              mill { n }                             "Mill a card"
 *              roll { sides }                         "Roll a d8" (e2: the result is obj.costRoll)
 *              energy { n }                           "Pay {E}{E}"
 *              life { n } | life_identity             "Pay 2 life" written in the words; War Room's identity count
 *              life_hand                               "Pay 1 life for each card in your hand" (Hand of Vecna)
 *              craft_art | exile_art_x                Craft-with-artifact backs; Fabrication Foundry
 *              exhaust | waterbend | boast            the ability word written as a cost
 *   rd.counter  a.cost.remove_counter read: { n, kind, any, all, energy } (kind 'any' = a counter of any kind) — only from
 *               this permanent; "from a creature you control" is unread
 *   rd.t        timing: { sorcery, instant, yourTurn, oppTurn, step, stepOf, combat, beforeAttackers, beforeBlockers,
 *               afterBlockers, beforeDamage, beforeEndCombat, onceTurn, once, conds: ['if …'] }
 *               (conds are read by the condition reader, read/branch.js, through filter.condition)
 *   rd.boast / rd.exhaust / rd.waterbend   ability words
 *   (equip's qualifier — "Equip commander {3}", "Equip legendary creature {3}", "Equip Halfling {1}" — is read/keyword.js rdKw.equip)
 *   rd.aimAttacking { own }                 the ability's one target is an attacking creature (needs one now, 601.2c)
 *   rd.cut { n, each, cond, colours }       "This ability costs {1} less to activate for each …" / "… if …"
 *          { power }                         "… costs {X} less to activate, where X is this creature's power" (T42)
 *          { selfCtr }                       "… for each pressure counter on this artifact" (T324): counters on the permanent itself
 *   rd.elsewhere 'crew' | 'face_up' | 'level' | 'loyalty' | 'hand' | 'graveyard' | 'ninjutsu' | 'equip'
 *               an ability the engine runs through its own keyword path (not through Game#activatable)
 *   rd.unread   the words not understood (the ability can't be activated; the lock keeps the card unverified)
 *
 * readRow(row) reads an inventory row (tools/p11/inventory.js) the same way, for the catalogue counts.
 */

const WORD_NUM = { a: 1, an: 1, one: 1, another: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50 };
const N = '(a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|x|\\d+)';
const num = w => { w = String(w || '').toLowerCase(); return w === 'x' ? 'x' : WORD_NUM[w] || (/^\d+$/.test(w) ? +w : null); };

const COLOURS = ['white', 'blue', 'black', 'red', 'green'];
const TYPES = ['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'permanent', 'instant', 'sorcery', 'battle', 'card'];
// Plural creature/land subtypes whose singular is not the word minus "s".
const PLURAL = { elves: 'elf', dwarves: 'dwarf', wolves: 'wolf', thieves: 'thief', faeries: 'faerie', mercenaries: 'mercenary', allies: 'ally', fungi: 'fungus', octopi: 'octopus', sphinxes: 'sphinx', foxes: 'fox' };
let SUBS_LC = null;   // (D4f Cryptbreaker: "Zombies" is "zombie", not "zomby": an -ies word whose -s cut is a known subtype)
const sing = w => PLURAL[w] || (w.endsWith('ies') && !(SUBS_LC = SUBS_LC || new Set(require('../subtypes.json').map(x => String(x).toLowerCase()))).has(w.slice(0, -1)) ? w.slice(0, -3) + 'y' : w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);

/**
 * "untapped white and/or blue creatures", "nontoken artifacts", "legendary creature", "Elves", "artifact or creature",
 * "creature with flying": a filter { types, subs, colours, nontoken, legendary, kw, anyOf } or null when a word is unknown.
 */
function filterWords(words) {
  let w = String(words || '').toLowerCase().trim().replace(/^untapped /, '').replace(/^other /, '');
  const f = { types: [], subs: [], colours: [], nontoken: false, token: false, legendary: false, kw: null, anyOf: false, notTypes: [] };
  // "six creatures named Shadowborn Apostle", "five untapped attacking creatures you control named Templar Knight": the source's
  // name (readWith sets f.name; fits compares)
  { const nm = / named this permanent$/.exec(w); if (nm) { f.namedSelf = true; w = w.slice(0, nm.index); } }
  const kw = /\s+with (flying|haste|defender)$/.exec(w); if (kw) { f.kw = kw[1]; w = w.slice(0, kw.index); }
  if (/(,| and\/or | or )/.test(w)) f.anyOf = true;
  for (let t of w.split(/,\s*(?:and\/or\s+|or\s+)?|\s+and\/or\s+|\s+or\s+|\s+/).filter(Boolean)) {
    if (t === 'nontoken') { f.nontoken = true; continue; }
    if (t === 'token' || t === 'tokens') { f.token = true; continue; }
    if (t === 'legendary') { f.legendary = true; continue; }
    if (t === 'snow') { f.snow = true; continue; }
    if (t === 'attacking') { f.attacking = true; continue; }   // (T326 Templar Knight: "five untapped attacking creatures")
    if (/^non/.test(t)) { const b = sing(t.slice(3)); if (TYPES.includes(b)) { f.notTypes.push(b); continue; } return null; }
    if (COLOURS.includes(t)) { f.colours.push(t); continue; }
    const s = sing(t);
    if (TYPES.includes(s)) { if (s !== 'card' && s !== 'permanent') f.types.push(s); continue; }
    if (/^[a-z][a-z'-]+$/.test(s) && !['you', 'control', 'the', 'that', 'with', 'of', 'and', 'from', 'among'].includes(s)) { f.subs.push(s); continue; }
    return null;
  }
  return f;
}

const GY_EXILE_COST = /^exile (a|an|one|another|two|three|four|five|six|seven|eight|nine|ten|x|\d+)( other)? ?(creature|artifact|land|enchantment|instant|sorcery|planeswalker|legendary)? ?cards? from your graveyard( and this (?:creature|artifact|enchantment|permanent))?$/i;
const GY_KINDS = new Set(['creature', 'artifact', 'land', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'legendary']);

/** One piece of a free-text cost. { k, … } or null (unread). */
function costPart(p, selfName) {
  // (P24) a granted ability's cost naming the permanent that gives it (read/grant_ability.js abilityOf words it so)
  if (/^sacrifice the granting permanent$/.test(String(p).trim())) return { k: 'sac_granter' };
  // e3e415 (Back from the Brink): "Exile a creature card from your graveyard and pay its mana cost": that card's mana cost added to
  // the ability's (Game#activatable gyPay: the AI the costliest it can afford), the card exiled as it is paid (ctx.exiledWay)
  { const gp = /^exile an? (creature|artifact|enchantment|land|planeswalker) card from your graveyard and pay its mana cost$/i.exec(String(p).trim()); if (gp) return { k: 'gy_paycost', kind: gp[1].toLowerCase() }; }
  if (/^unattach the granting permanent$/.test(String(p).trim())) return { k: 'unattach_granter' };
  // t326 (Damping Engine): "may be done only by the affected player": not an ability its controller activates; the lock's way out
  // (read/restriction.js no_play_most, Game#mostPermsSac), never offered by Game#activatable (lock_only)
  if (/^may be done only by the affected player$/i.test(String(p).trim())) return { k: 'lock_only' };
  // t326 (Phyrexian Splicer): "Choose flying, first strike, trample, or shadow" in the cost: nothing paid; the keyword is the one the
  // first target has, picked as it resolves (effects.js restriction lose_kw rd.splice, grant_keyword 'splice')
  if (/^choose flying, first strike, trample, or shadow$/i.test(String(p).trim())) return { k: 'none' };
  // c5c34c (Merseine): "Pay enchanted creature's mana cost": that creature's mana cost added to the ability's (Game#activatable enchPay)
  if (/^pay enchanted creature's mana cost$/i.test(String(p).trim())) return { k: 'pay_ench_cost' };
  // e2 (Captain America, First Avenger): "Unattach an Equipment from <this creature>": one Equipment attached to it (Game#activatable;
  // the effect's "that Equipment" is it: ctx.unattachedEq)
  { const um = /^unattach an equipment from (.+)$/i.exec(String(p).trim()); if (um) { const w = um[1].toLowerCase(), nm = String(selfName || '').toLowerCase(); if (w === '~' || w === 'this creature' || w === 'this permanent' || (nm && (w === nm || w === nm.split(',')[0].trim()))) return { k: 'unattach_eq' }; } }
  // T326 (Sunforger): "Unattach this Equipment": the cost is that it is attached now and comes off (Game#activatable unattachSelf)
  if (/^unattach (?:this equipment|~)$/i.test(String(p).trim()) || (selfName && String(p).trim().toLowerCase() === 'unattach ' + String(selfName).toLowerCase())) return { k: 'unattach_self' };
  if (/^exile the granting permanent$/.test(String(p).trim())) return { k: 'exile_granter' };
  if (/^tap the granting permanent$/.test(String(p).trim())) return { k: 'tap_granter' };   // T326 (Fishing Pole: "Tap Fishing Pole")   // T42: The Dominion Bracelet
  const s = p.toLowerCase().replace(/[.]+$/, '').trim();
  let m;
  if (!s) return { k: 'none' };
  if (s === 'craft') return { k: 'none' };
  // T324: the ability's own cost cut filed as a cost ("This ability costs {1} less to activate for each pressure counter on this
  // artifact": Exploding Barrel): read from the printed line as rd.cut (cutOf), nothing to pay
  if (/^this ability costs \{\d+\} less to activate\b/.test(s) && cutOf(s)) return { k: 'none' };
  // T15: an X paid in energy, life or cards ("Pay X {E}": Chthonian Nightmare, HELIOS One; "Pay X life" beside {X}: Krumar
  // Initiate; "Discard X cards": Gix): X chosen as the cost is paid (602.2b), the effect reads it (ctx.x)
  if (/^pay x \{e\}$/.test(s)) return { k: 'energy_x' };
  if (/^pay x life$/.test(s)) return { k: 'life_x' };
  if (/^discard x cards$/.test(s)) return { k: 'discard_x' };
  // T54: processors (Void Attendant, Oracle of Dust, Cryptic Cruiser): "Put a card an opponent owns from exile into that player's
  // graveyard": any card in an opponent's exile goes to its owner's graveyard as the cost is paid (the controller picks)
  if (/^put a card an opponent owns from exile into that player's graveyard$/.test(s)) return { k: 'process_opp' };
  // T344: "Reveal the player you chose" / "Reveal the creature type you chose" (Stalking Leonin, Guardian Archon, A Killer Among
  // Us): the choice this permanent made (obj.chosenPlayer / chosenType / chosenNumber) is shown to every player; with no such
  // choice the cost can't be paid (Game#activatable). No longer secret once shown (obj.secret).
  if ((m = /^reveal the (player|opponent|creature type|number|card name|colou?r) you chose$/.exec(s))) return { k: 'reveal_choice', key: { player: 'chosenPlayer', opponent: 'chosenPlayer', 'creature type': 'chosenType', number: 'chosenNumber', 'card name': 'chosenName', color: 'chosenColor', colour: 'chosenColor' }[m[1]] };
  // T54: "Reveal X white cards from your hand" (the Martyrs of Coldsnap): X cards of that colour from hand shown as the cost is
  // paid (602.2b, X chosen then; 0 allowed), the effect reads X (ctx.x)
  // T326 (Sasaya, Orochi Ascendant): "Reveal your hand": every card in it shown to every player (always payable, an empty hand too)
  if (/^reveal your hand$/.test(s)) return { k: 'reveal_hand' };
  // c5 (Illuminated Folio): "Reveal two cards from your hand that share a color": two other cards in hand with a colour in common,
  // shown (they stay in hand; Game#activate 'reveal_share')
  if (/^reveal two cards from your hand that share a colou?r$/.test(s)) return { k: 'reveal_share', n: 2 };
  if ((m = /^reveal x (white|blue|black|red|green) cards from your hand$/.exec(s))) return { k: 'reveal_x', colour: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[m[1]] };
  // T15: "Discard a card with mana value X" (Kozilek, the Great Distortion; Knollspine Invocation): X announced, then a card of
  // that mana value discarded (the data may split it into discard: 1 and the words "a card with mana value X")
  if (/^(?:discard )?a card with mana value x$/.test(s)) return { k: 'discard_mv_x' };
  // T10: the keyword actions as a cost (engine2/sim/kwaction.js): "Forage" (701.61a), "Collect evidence N" (701.59a)
  if (s === 'forage') return { k: 'kwact', act: 'forage' };
  if ((m = /^collect evidence (\d+)$/.exec(s))) return { k: 'kwact', act: 'evidence', n: +m[1] };                           // k7d.js's craft record (rec.craft pays it)
  if (/^(exhaust|exhaust \(activate only once\))$/.test(s)) return { k: 'exhaust' };
  // (K8b: the data also writes it "Waterbend {N}" beside mana {N}, or with its reminder; the mana part carries the N)
  if (/^waterbend(?: \{\d+\}|: you can tap your artifacts and creatures to help; each one pays for \{1\})?$/.test(s)) return { k: 'waterbend' };
  if (/^activate only if this creature attacked this turn$/.test(s)) return { k: 'boast' };
  if ((m = /^exert(?: this (land|creature|artifact|permanent))?$/.exec(s))) return { k: 'exert' };   // (e2: the data's bare "exert", Angel of Condemnation)
  if ((m = /^put an? -1\/-1 counter on (this creature|it|this)$/.exec(s))) return { k: 'counter_self', kind: '-1/-1' };
  if ((m = /^put an? ([a-z]+) counter on this (creature|artifact|enchantment|permanent|land)$/.exec(s))) return { k: 'counter_self', kind: m[1] };
  // T8: "Put a -0/-1 counter on this creature" (Wall of Roots): any P/T counter kind (122.1a)
  if ((m = /^put an? ([+-]\d+\/[+-]\d+) counter on this (creature|permanent)$/.exec(s))) return { k: 'counter_self', kind: m[1] };
  if ((m = /^exile this (creature|artifact|enchantment|permanent|card|land)$/.exec(s))) return { k: 'exile_self' };
  if ((m = /^sacrifice this (creature|artifact|enchantment|permanent|land|aura|equipment|vehicle)$/.exec(s))) return { k: 'sac_self' };
  if ((m = /^return (?:this (creature|artifact|enchantment|permanent|land|aura)|it) to its owner'?s hand$/.exec(s))) return { k: 'return_self' };   // (T326 Magosi: "… and return it to its owner's hand")
  // T215: "Put this creature on the bottom of its owner's library" (Timestream Navigator): Game#activate moves it there as the cost is paid
  if (/^put this (creature|artifact|enchantment|permanent|land) on the bottom of its owner'?s library$/.test(s)) return { k: 'bottom_self' };
  // T15: "Blight N" (put N -1/-1 counters on a creature you control; the reminder may follow), and the same written out
  // ("Put a -1/-1 counter on a creature you control": Hatchet Bully, Wandering Mage): any creature of yours, this one included
  if ((m = /^blight (\d+)(?: \(to blight \d+, put (?:an?|\w+) -1\/-1 counters? on a creature you control\.?\)| \(put (?:an?|\w+) -1\/-1 counters? on a creature you control\))?$/.exec(s))) return { k: 'blight', n: +m[1] };
  if ((m = new RegExp('^put ' + N + ' -1\\/-1 counters? on a creature you control$').exec(s))) { const n = num(m[1]); if (!n || n === 'x') return null; return { k: 'blight', n }; }
  if (s === 'discard your hand') return { k: 'discard_hand' };
  if (s === 'discard a card at random') return { k: 'discard_random' };
  { const dm = /^discard (two|three|four) cards at random$/.exec(s); if (dm) return { k: 'discard_random', n: num(dm[1]) }; }   // e3e415 (Meteor Storm): that many, each at random (Game#activate)
  if ((m = new RegExp('^discard ' + N + ' ?((?:non)?[a-z]+(?: or [a-z]+)?)? cards?$').exec(s))) {
    const n = num(m[1]); if (!n || n === 'x') return null;
    const words = (m[2] || '').split(/\s+or\s+/).filter(Boolean);
    return { k: 'discard_kind', n, words };
  }
  // T326: "Discard a legendary card with the same name as a legendary permanent you control" (Key to the Side-Door): a duplicate of a
  // legend you have out (Game#activatable discard_kind sameLegend)
  // c5 (Sphinx of the Chimes): "Discard two nonland cards with the same name": a pair of one name (Game#activatable discard_kind sameName)
  if (s === 'discard two nonland cards with the same name') return { k: 'discard_kind', n: 2, words: ['nonland'], sameName: true };
  if (s === 'discard a legendary card with the same name as a legendary permanent you control') return { k: 'discard_kind', n: 1, words: ['legendary'], sameLegend: true };
  // (P11c) "Discard a Mountain card or a red card", "Discard a land card or Shrine card": one card that is either
  if ((m = /^discard (?:an?|one) ([a-z]+) card or (?:an? )?([a-z]+) card$/.exec(s))) return { k: 'discard_kind', n: 1, words: [m[1], m[2]] };
  // (P11c) "Exile the top card of your graveyard" (Alms), "…the top creature card …" (Necratog): the last card put there of that kind
  if ((m = /^exile the top (?:(creature|land|artifact|instant|sorcery|enchantment) )?card of your graveyard$/.exec(s))) return { k: 'gy_top', kind: m[1] || '' };
  // T326 batch 12: "Exile cards from your graveyard equal to the number of opponents you have" (Araumi): n is counted as it is
  // activated (Game#activatable gy_exile oppsN)
  // c5c34c (Battlefield Scrounger): "Put three cards from your graveyard on the bottom of your library": as gy_exile, to the library's bottom
  if ((m = /^put (two|three|four|five|six|\d+) cards from your graveyard on the bottom of your library$/.exec(s))) return { k: 'gy_exile', n: num(m[1]), kind: '', self: false, bottom: true };
  if (/^exile cards from your graveyard equal to the number of opponents you have$/.test(s)) return { k: 'gy_exile', n: 1, kind: '', self: false, oppsN: true };
  // c5c34c (Say Its Name): "Exile this card and two other cards named Say Its Name from your graveyard": the card and that many of its namesakes
  if ((m = /^exile this card and (two|three|four|five|six|\d+) other cards named (?:this permanent|~|this card) from your graveyard$/.exec(s))) return { k: 'gy_exile', n: num(m[1]), kind: '', self: true, named: true };
  // c5 (Corpseweft): "Exile one or more creature cards from your graveyard": at least one, as many as the payer chooses (the AI: all
  // of them; Game#activate gyExile oneOrMore; "the cards exiled this way" are these, ctx.exiledWay)
  if ((m = /^exile one or more (?:(creature|artifact|land|enchantment|instant|sorcery|planeswalker|legendary) )?cards from your graveyard$/.exec(s))) return { k: 'gy_exile', n: 1, kind: m[1] || '', self: false, oneOrMore: true };
  if ((m = GY_EXILE_COST.exec(s))) {
    const w = m[1].toLowerCase(), kind = (m[3] || '').toLowerCase();
    if (kind && !GY_KINDS.has(kind)) return null;
    return w === 'x' ? { k: 'gy_exile', x: true, n: 0, kind, self: !!m[4] } : { k: 'gy_exile', n: num(w), kind, self: !!m[4] };
  }
  // (e3 Cadaverous Bloom: "Exile a card from your hand": any card, words [])
  if ((m = /^exile (?:an?|one) (?:([a-z ]+?) )?cards? from your (graveyard|hand)$/.exec(s))) {
    const words = (m[1] || '').split(/\s+or\s+|\s+/).filter(w => w && w !== 'card');
    if (!words.every(w => w === 'nonland' || TYPES.includes(w) || /^[a-z]+$/.test(w))) return null;
    return { k: 'exile_card', zone: m[2], words };
  }
  // T324: "Exile an artifact card with mana value X from your graveyard" (Osgir, the Reconstructor): X is that card's mana value
  // (with {X} in the mana cost the same X); "the exiled card" is that card (ctx.exiledWay)
  if ((m = /^exile an? (?:(creature|artifact|land|enchantment|instant|sorcery|planeswalker) )?card with mana value x from your graveyard$/.exec(s))) return { k: 'gy_mv_x', kind: m[1] || '' };
  // T326: "Exile a Fungus card from a graveyard" (Thelon of Havenwood): one card of that creature type from any graveyard (the
  // single-graveyard cost with n 1; Game gyKindOk 'sub:<type>')
  if ((m = /^exile an? ([a-z]+) card from a graveyard$/.exec(s)) && require('../subtypes.json').includes(m[1])) return { k: 'gy_exile_single', n: 1, kind: 'sub:' + m[1] };
  // T324: "Exile two creature cards from a single graveyard" (Night Soil): n cards of that kind, all from one player's graveyard
  if ((m = new RegExp('^exile ' + N + ' (?:(creature|artifact|land|enchantment|instant|sorcery|planeswalker) )?cards? from a single graveyard$').exec(s))) { const n = num(m[1]); if (!n || n === 'x') return null; return { k: 'gy_exile_single', n, kind: m[2] || '' }; }
  // T324: "Put a creature card exiled with this permanent into its owner's graveyard" (Shelob, Dread Weaver): a card this permanent
  // exiled (607.2a), moved to its owner's graveyard as the cost is paid
  if ((m = /^put an? (?:(creature|artifact|land|enchantment|instant|sorcery|planeswalker) )?card exiled with this (?:permanent|creature|artifact|enchantment) into its owner'?s graveyard$/.exec(s))) return { k: 'exiled_to_gy', kind: m[1] || '' };
  if ((m = new RegExp('^exile the top ' + '(?:' + N + ' )?cards? of your library$').exec(s))) { const n = m[1] ? num(m[1]) : 1; if (!n || n === 'x') return null; return { k: 'exile_top', n }; }
  // e2 (Clay Golem: "{6}, Roll a d8: Monstrosity X, where X is the result"): a die rolled as the cost is paid (706; the result kept
  // on the permanent for the ability, Game#activate costRoll)
  if ((m = /^roll a d(4|6|8|10|12|20)$/.exec(s))) return { k: 'roll', sides: +m[1] };
  if ((m = new RegExp('^mill ' + N + ' cards?$').exec(s))) { const n = num(m[1]); if (!n || n === 'x') return null; return { k: 'mill', n }; }
  // T324: the data may drop the word "pay" ("Pay {E}{E}{E}{E}" filed as "{E}{E}{E}{E}": Scurry of Gremlins)
  if ((m = /^(?:pay )?((?:\{e\})+)$/.exec(s))) return { k: 'energy', n: m[1].length / 3 };
  // (P11b) "Pay six {E}" / "Pay eight {E}" (Aetherworks Marvel, Aethersquall Ancient): energy, written with a number
  if ((m = new RegExp('^pay ' + N + ' \\{e\\}$').exec(s))) { const n = num(m[1]); if (!n || n === 'x') return null; return { k: 'energy', n }; }
  // (P11b) "Pay half your life, rounded up" (Murderous Betrayal, Lurking Evil): half the life total as the cost is paid (119.4)
  if (/^pay half your life,? rounded up$/.test(s)) return { k: 'life_half' };
  // (P11b) grandeur, "Discard another card named <this>" (Korlash, Baru, Oriss): a card in hand with this permanent's name
  if (/^(?:discard )?another card named this permanent$/.test(s)) return { k: 'discard_named' };
  // c5c34c (Jandor's Ring): "Discard the last card you drew this turn": that card, still in hand (Game#lastDrawn)
  if (s === 'discard the last card you drew this turn') return { k: 'discard_last' };
  // (P11b) "Put a card from your hand on top of your library" (Penance, Leashling, Hidden Retreat)
  if (/^put a card from your hand on top of your library$/.test(s)) return { k: 'hand_top', n: 1 };
  // (P11b) "Exile this card from your hand" (Glamorous Outlaw; Simian Spirit Guide's mana): the ability works from the hand
  if (/^exile this (?:card|creature) from your hand$/.test(s)) return { k: 'hand_exile' };
  // T15: "Reveal this card from your hand" (forecast, 702.57; Tetzimoc): the ability works from the hand and the card stays there
  if (/^reveal this (?:card|creature) from your hand$/.test(s)) return { k: 'hand_reveal' };
  // (P11b) "Exile a creature you control" (The Soul Stone, Altar of Bhaal, City of Shadows), "…another nontoken artifact creature you control"
  // T326 (Synthesis Pod): "Exile a spell you control": a spell of yours on the stack (Game#activatable 'exile_spell'; it leaves the stack, not countered)
  if (/^exile a spell you control$/.test(s)) return { k: 'exile_spell', n: 1 };
  if ((m = /^exile (an?|another) (.+?) you control$/.exec(s))) { const f = filterWords(m[2]); if (!f || f.kw || !f.types.length && !f.subs.length) return null; return { k: 'exile_own', n: 1, f, another: m[1] === 'another' }; }
  if ((m = new RegExp('^pay ' + N + ' life$').exec(s))) { const n = num(m[1]); if (!n || n === 'x') return null; return { k: 'life', n }; }
  if (/^pay life equal to the number of colou?rs in your commanders?'? colou?r identity$/.test(s)) return { k: 'life_identity' };
  if (/^pay 1 life for each card in your hand$/.test(s)) return { k: 'life_hand' };
  /* c5c34c (Tornado): "Pay 3 life for each velocity counter on this enchantment" (Game#activatable life_ctr) */
  { const lm = /^pay (\d+) life for each ([a-z]+) counter on (?:this (?:enchantment|creature|artifact|permanent)|~)$/.exec(s); if (lm) return { k: 'life_ctr', n: +lm[1], kind: lm[2] }; }
  // c5c34c (Skeleton Scavengers): "Pay {1} for each +1/+1 counter on this creature": generic mana per counter on it now (Game#activatable)
  { const m = /^pay \{(\d+)\} for each ([+\-]\d+\/[+\-]\d+|[a-z]+) counter on this creature$/.exec(s); if (m) return { k: 'mana_per_counter', n: +m[1], kind: m[2] }; }
  if ((m = /^x is the number of ([a-z+\/0-9-]+) counters on (?:this (?:aura|artifact|creature|enchantment|permanent)|~)$/.exec(s))) return { k: 'x_self_ctr', kind: m[1] };   // c5c34c (Voodoo Doll): X is set by its counters, not chosen (Game#activatable xSelfCtr)   // (t326 Chromatic Armor: this Aura)
  if (/^x is the number of cards in an opponent'?s hand$/.test(s)) return { k: 'x_opp_hand' };   // c5c34c (Bargaining Table): X is set, not chosen; the opponent is chosen (Game#activatable)   // c5c34c (Hand of Vecna's equip): the hand counted as it is paid (Game#activatable)
  if ((m = /^sacrifice x ([a-z]+?)s$/.exec(s))) return { k: 'sac_x', kind: m[1] };
  if ((m = new RegExp('^sacrifice ' + N + ' (.+)$').exec(s)) && num(m[1]) > 1) { const f = filterWords(m[2]); if (!f || f.kw) return null; return { k: 'sac_n', n: num(m[1]), f }; }
  if (/^exile this artifact, exile another artifact you control or an artifact card from your graveyard$/.test(s)) return { k: 'craft_art' };
  if (/^exile one or more other artifacts you control with total mana value x$/.test(s)) return { k: 'exile_art_x' };
  // c5c34c (Baron Helmut Zemo): "Exile any number of black cards from your graveyard with fifteen or more black mana symbols among
  // their mana costs" (Game#activatable exileGyPips: cards of that colour whose cost symbols of it add up to N or more)
  if ((m = /^exile any number of (white|blue|black|red|green) cards from your graveyard with ([a-z]+|\d+) or more \1 mana symbols among their mana costs$/.exec(s)) && num(m[2]) > 0) return { k: 'exile_gy_pips', color: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[m[1]], min: num(m[2]) };
  // trip3 (The Book of Vile Darkness): "Exile ~ and artifacts you control named A and B": this permanent and one artifact you control of
  // each name (Game#activatable exileNamed; the exiled cards are ctx.exiledWay)
  if ((m = /^exile (.+?) and artifacts you control named (.+?) and (.+)$/.exec(s)) && (m[1] === '~' || m[1] === 'this artifact' || m[1] === 'this permanent' || (selfName && m[1] === String(selfName).toLowerCase()))) return { k: 'exile_named', names: [m[2], m[3]] };
  // trip3 (The Capitoline Triad): "Exile any number of historic cards from your graveyard with total mana value 30 or greater": cards of
  // the graveyard whose mana values add up to at least N (Game#activatable exileGyMv; the AI exiles the fewest, highest first)
  // e3e415 (Painbringer): "Exile any number of cards from your graveyard": as many as its controller chooses (Game#activate: info.x and
  // ctx.exiledWay, "X is the number of cards exiled this way")
  if (/^exile any number of cards from your graveyard$/.test(s)) return { k: 'exile_gy_any' };
  if ((m = /^exile any number of (historic|artifact|creature|legendary) cards from your graveyard with total mana value (\d+) or greater$/.exec(s))) return { k: 'exile_gy_mv', what: m[1], n: +m[2] };
  // Tapping other permanents you control as a cost (no summoning sickness for them: 302.6 applies only to {T}/{Q}).
  if ((m = /^tap (an untapped|another untapped|another) (creature) you control$/.exec(s))) return { k: 'tap_others', n: 1, another: true, f: filterWords('creature'), station: false };
  // trip3 (Karn, Living Legacy's emblem): "Tap an untapped artifact you control": any untapped artifact of yours (302.6: not {T}, so no summoning sickness)
  // T326 (Impelled Giant): "Tap an untapped red creature you control other than this creature" (its power: amount.js tappedStat)
  if ((m = /^tap an untapped (white|blue|black|red|green) creature you control other than (?:this creature|~)$/.exec(s))) return { k: 'tap_others', n: 1, another: true, f: filterWords(m[1] + ' creature'), station: false };
  if (/^tap an untapped artifact you control$/.test(s)) return { k: 'tap_others', n: 1, another: false, f: filterWords('artifact'), station: false };
  // T326 (Radiant, Serra Archangel): "Tap another untapped creature you control with flying": the same, of those with the keyword (fits f.kw)
  if ((m = /^tap (an|another) untapped creature you control with (flying|haste|defender)$/.exec(s))) return { k: 'tap_others', n: 1, another: m[1] === 'another', f: filterWords('creature with ' + m[2]) };
  // T326: "Tap any number of untapped creatures you control other than this creature with total power 10 or greater" (Mossbridge
  // Troll): other creatures, together that much power (Game#activatable: the AI's fewest, strongest first; live: the person's pick)
  if ((m = /^tap any number of untapped creatures you control other than (?:this creature|~) with total power (\d+) or (?:greater|more)$/.exec(s))) return { k: 'tap_others', n: 0, power: +m[1], another: true, f: filterWords('creature') };
  // (P11b) "Tap X untapped artifacts you control" (Secluded Starforge, Necron Overlord, Merchant's Dockhand): X chosen as it is activated
  if ((m = /^tap x untapped (.+?) you control$/.exec(s))) { const f = filterWords(m[1]); if (!f || f.kw || f.token && f.nontoken) return null; return { k: 'tap_others', x: true, n: 0, another: false, f }; }
  // (P11b) "Tap enchanted creature" / "Tap enchanted land" (Veteran's Voice, Earthlore): the permanent this Aura is attached to
  if ((m = /^tap enchanted (creature|land|permanent|artifact)$/.exec(s))) return { k: 'tap_host', type: m[1] };
  // c5 (Weight of Conscience): "Tap two untapped creatures you control that share a creature type": two that have a creature type
  // in common (Game#activatable tap_others shareType)
  if ((m = new RegExp('^tap ' + N + ' untapped creatures you control that share a creature type$').exec(s)) && num(m[1]) > 1 && num(m[1]) !== 'x') return { k: 'tap_others', n: num(m[1]), another: false, f: filterWords('creature'), shareType: true };
  const sT = s.replace(/^(tap \S+ (?:other )?untapped .+?) you control named this permanent$/, '$1 named this permanent you control');   // (Templar Knight: the name after "you control")
  if ((m = new RegExp('^tap ' + N + '( other)? untapped (.+?) you control$').exec(sT)) || (m = /^tap (another)( )?untapped (.+?) you control$/.exec(s))) {
    const n = num(m[1]); const f = filterWords(m[3]);
    if (!n || n === 'x' || !f || f.kw || f.token && f.nontoken) return null;
    return { k: 'tap_others', n, another: !!(m[2] && m[2].trim()) || m[1] === 'another', f };
  }
  // c5c34c (Benthic Explorers): "Untap a tapped land an opponent controls": one of an opponent's tapped lands, chosen as the mana is used
  // (Game#manaVary: one option per kind of mana such a land could make)
  if (/^untap a tapped land an opponent controls$/.test(s)) return { k: 'untap_opp_land', n: 1 };
  if ((m = new RegExp('^untap ' + N + ' tapped (.+?) you control$').exec(s))) {
    const n = num(m[1]); const f = filterWords(m[2]);
    if (!n || n === 'x' || !f) return null;
    return { k: 'untap_others', n, f };
  }
  if ((m = new RegExp('^return ' + N + ' (.+?) you control to (?:its|their) owners?\'?s? hands?$').exec(s))) {
    const n = num(m[1]); const f = filterWords(m[2]);
    if (!n || n === 'x' || !f || f.anyOf && f.types.length + f.subs.length > 1 && !f.anyOf) return null;
    return { k: 'return_own', n, f };
  }
  return null;
}

/** The keyword paths that are not run through Game#activatable. */
function elsewhereOf(a, other) {
  const o = other.toLowerCase(), t = String(a.text || '').trim();
  if (/^crew \d+$/.test(o)) return 'crew';
  if (/face[- ]?down .* face up|turn (this )?face[- ]?(up|down)|^turn face up|^morph\b|special action/.test(o)) return 'face_up';
  // T326 (Ruthless Ripper: "Morph—Reveal a black card in your hand." filed as an activated ability with that cost): the keyword's own
  // face-up cost (read/keyword.js faceUpKw parts; Game#faceUpOptions), turned face up as a special action
  if (/^(?:mega)?morph\s*[—–-]|^disguise\s*[—–-]/i.test(t) && (a.effects || []).some(e => e && e.op === 'transform_flip')) return 'face_up';
  if (/^level \d+$/.test(o)) return 'level';
  if (/^[+\-−–]?\s*(\d+|x)$/.test(o)) return 'loyalty';
  if (o === 'discard this card' || o === 'discard this card (from hand)') return 'hand';
  if (o === 'exile this card from your graveyard' || o === 'put this card from your graveyard on the bottom of your library') return 'graveyard';
  if (/unblocked attack/.test(o) || /^(commander )?ninjutsu\b/i.test(t)) return 'ninjutsu';
  if (o === 'equip') return 'equip';
  // "Any time you could mulligan and this card is in your hand, you may exile all the cards from your hand, then draw that many
  // cards" (Serum Powder): no ability on the battlefield; done at the opening hand (Game#setup, before each keep-or-mulligan)
  if (/^any time you could mulligan and this card is in your hand$/.test(o)) return 'mulligan';
  return null;
}

// ── timing ("Activate only …") ──────────────────────────────────────────────────────────────────────────────────────
/** Each clause of "Activate only X and only Y[, and only Z]" read into rd.t; returns the clauses not read. */
function timingClause(t, c) {
  const s = c.trim().replace(/^this ability /, '').replace(/\.$/, '');
  let m;
  if (s === 'as a sorcery') return (t.sorcery = true);
  if (s === 'as an instant') return (t.instant = true);
  if (s === 'once each turn' || s === 'once per turn') return (t.onceTurn = true);
  if (s === 'once') return (t.once = true);
  if (s === 'during your turn') return (t.yourTurn = true);
  if (s === "during an opponent's turn" || s === "if it's not your turn") return (t.oppTurn = true);
  if ((m = /^during (your|an opponent's|each opponent's|any|each) upkeep(?: step)?$/.exec(s))) { t.step = 'upkeep'; t.stepOf = m[1] === 'your' ? 'you' : /opponent/.test(m[1]) ? 'opp' : 'any'; return true; }
  if (s === 'during combat') return (t.combat = true);
  if (s === 'during your turn, before attackers are declared') { t.yourTurn = true; return (t.beforeAttackers = true); }
  if (s === "during an opponent's turn, before attackers are declared") { t.oppTurn = true; return (t.beforeAttackers = true); }
  if (s === 'before attackers are declared' || s === 'before combat') return (t.beforeAttackers = true);
  if (s === 'before blockers are declared') return (t.beforeBlockers = true);
  if (s === 'during combat after blockers are declared') { t.combat = true; return (t.afterBlockers = true); }
  if (s === 'during the declare blockers step') { t.step = 'declare_blockers'; return (t.stepOf = 'any'); }
  if (s === 'during the declare attackers step') { t.step = 'declare_attackers'; return (t.stepOf = 'any'); }
  if (s === 'during the end of combat step') { t.step = 'end_combat'; return (t.stepOf = 'any'); }
  if (s === 'before the combat damage step') return (t.beforeDamage = true);
  if (s === 'before the end of combat step') return (t.beforeEndCombat = true);
  if (/^if /.test(s)) { t.conds.push(s); return true; }
  return false;
}
const ONLY_SENTENCE = /\b(?:activate (?:this ability |these abilities |each of these abilities )?only\b([^.]*)\.?|\band only (?:once each turn|as a sorcery|during your turn)[^.]*\.?)/i;
/** The timing of a printed line; returns { t, unread }. */
function timing(line, limit) {
  const t = { sorcery: false, instant: false, onceTurn: false, once: false, yourTurn: false, oppTurn: false, step: null, stepOf: null, combat: false,
    beforeAttackers: false, beforeBlockers: false, afterBlockers: false, beforeDamage: false, beforeEndCombat: false, conds: [] };
  const bad = [];
  // Boast's reminder text holds its own limit (read as rd.boast); quoted abilities are another object's.
  const own = String(line || '').replace(/"[^"]*"/g, '').replace(/\((?:[^()]*)\)/g, '');
  const m = /\bactivate (?:this ability |these abilities |each of these abilities )?only ([^.]*)\.?/i.exec(own);
  const extra = /(?:^|[.:]\s*)[^.]*?\band only (once each turn|as a sorcery)\b/i.exec(own);
  if (m) {
    // "only if A and only B", "only during X, only if Y, and only Z": split at the "only"s.
    const parts = ('only ' + m[1]).split(/,?\s*(?:and\s+)?\bonly\s+/i).map(x => x.trim()).filter(Boolean);
    for (const p of parts) if (!timingClause(t, p.toLowerCase())) bad.push('activate only ' + p);
  } else if (extra) timingClause(t, extra[1].toLowerCase());
  // T326: "You can't activate this ability during combat." (Djinn of Infinite Deceits): any time but combat (Game#activatable)
  if (/\byou can'?t activate this ability during combat\b/i.test(own)) t.notCombat = true;
  // t326 (Soul Kiss): "Activate no more than three times each turn.": at most N activations of this ability of this object each turn (Game#actTimingWhy, obj.used n<idx>)
  { const mx = /\bactivate (?:this ability )?no more than (once|twice|(\w+) times) each turn\b/i.exec(own); if (mx) { const n = mx[1].toLowerCase() === 'once' ? 1 : mx[1].toLowerCase() === 'twice' ? 2 : num(mx[2].toLowerCase()); if (n > 0) t.maxTurn = n; } }
  // The data's own limit (sorcery_only, once_each_turn): trusted only where the words do not say otherwise — the data
  // files "Activate only during your turn" as sorcery-only too (Tomb Tyrant), which it is not.
  if (limit === 'sorcery_only' && !(t.instant || t.yourTurn || t.oppTurn || t.step || t.combat || t.beforeAttackers || t.beforeBlockers || t.afterBlockers)) t.sorcery = true;
  if (limit === 'once_each_turn' && !t.once) t.onceTurn = true;
  return { t, unread: bad.length ? bad.join('; ') : null };
}

// ── the remove-counter cost ────────────────────────────────────────────────────────────────────────────────────────
/** a.cost.remove_counter: "charge counter", "two +1/+1 counters", "a counter from this creature", "{E}{E}", "all …". */
function counterCost(spec, selfName) {
  let s = String(spec || '').trim().toLowerCase().replace(/\.$/, '');
  if (/^(\{e\})+$/.test(s)) return { energy: s.length / 3 };
  let m = new RegExp('^' + N + ' \\{e\\}$').exec(s) || /^(\w+) energy(?: counters?)?$/.exec(s);
  if (m && num(m[1]) && num(m[1]) !== 'x') return { energy: num(m[1]) };
  if ((m = /^(eight|fifty) \{e\}$/.exec(s))) return { energy: num(m[1]) || 50 };
  // the source named by name or "this X" / "it": from this permanent
  const from = /\s+from (it|this [a-z]+|~|[a-z0-9' ,-]+)$/.exec(s);
  // e3 (Hankyu, read/grant_ability.js): "from the granting permanent": paid from it (Game#activatable rec.granter)
  if (from && from[1] === 'the granting permanent') { const r = counterCost(s.slice(0, from.index), selfName); return r.unread || r.energy || r.from ? { unread: 'remove ' + s } : Object.assign(r, { granter: true }); }
  if (from) {
    const w = from[1];
    const nm = String(selfName || '').toLowerCase(), first = nm.split(',')[0].trim();
    const short = nm.split(/,| of | the /)[0].trim();
    if (!(w === 'it' || w === '~' || w === 'this' || /^this [a-z]+$/.test(w) || (nm && (w === nm || w === first || w === short)))) {
      // (P11b) "from a creature you control", "from among creatures you control", "from another permanent you control": the
      // counters are removed from other permanents of yours (rd.counter.from { f, another, among }); the rest of the words as below.
      // T326 (Rift Elemental): "from a permanent you control or suspended card you own": also a suspended card of yours in exile (Game#counterPay)
      { const sm = /^an? ([a-z ]+?) you control or suspended card you own$/.exec(w); const sf = sm && filterWords(sm[1]);
        if (sm && sf && !sf.kw) { const r = counterCost(s.slice(0, from.index), selfName); if (!r.unread && !r.energy && !r.all) return Object.assign(r, { from: { f: sf, another: false, among: false, suspended: true } }); } }
      const o = /^(?:(an?|another) |among (other )?)(.+?) you control$/.exec(w);
      const f = o && filterWords(o[3].replace(/,\s*and\s+/g, ', ').replace(/^other /, ''));
      if (!o || !f || f.kw) return { unread: 'remove counters from ' + w };
      const head = s.slice(0, from.index);
      const r = counterCost(head, selfName);
      if (r.unread || r.energy || r.all) return { unread: 'remove counters from ' + w };
      // "a +1/+1 counter or a charge counter" read below as kinds
      return Object.assign(r, { from: { f, another: o[1] === 'another' || !!o[2] || /^other /.test(o[3]), among: !o[1] } });
    }
    s = s.slice(0, from.index);
  }
  { const two = /^an? (\+1\/\+1|-1\/-1|[a-z]+) counter or an? (\+1\/\+1|-1\/-1|[a-z]+) counter$/.exec(s); if (two) return { n: 1, kind: 'any', kinds: [two[1], two[2]] }; }
  if ((m = /^any number of (\+1\/\+1|-1\/-1|[a-z]+) counters?$/.exec(s))) return { any: true, kind: m[1], n: 0 };
  // T324: "Remove one or more +1/+1 counters from among creatures you control" (Ooze Flux): how many is chosen as it is paid, at
  // least one (602.2b); only with a "from" (the effect reads the number removed, ctx.removedCounters)
  if ((m = /^one or more (\+1\/\+1|-1\/-1|[a-z]+) counters?$/.exec(s))) return { oneOrMore: true, kind: m[1], n: 1 };
  // T324: "Remove X counters from an artifact or creature you control" (Moxite Refinery): X counters of any kinds
  if (s === 'x counters') return { x: true, kind: 'any', n: 0 };
  if ((m = /^x (\+1\/\+1|-1\/-1|[a-z]+) counters?$/.exec(s))) return { x: true, kind: m[1], n: 0 };
  if ((m = /^x ([a-z]+)$/.exec(s)) && !/^(?:energy|counters?)$/.test(m[1])) return { x: true, kind: m[1], n: 0 };   // c5c34c (Mercadian Lift: the data's "X winch")
  if ((m = /^all (\+1\/\+1|-1\/-1|[a-z]+) counters?$/.exec(s))) return { all: true, kind: m[1], n: 0 };
  m = new RegExp('^(?:' + N + ' )?(?:([+-]\\d+\\/[+-]\\d+|[a-z]+) )?counters?$').exec(s) || new RegExp('^(?:' + N + ' )?([+-]\\d+\\/[+-]\\d+|[a-z]+)$').exec(s);   // (c5 Balduvian Hydra: any P/T counter kind, "+1/+0")
  if (!m) return { unread: 'remove ' + s };
  const n = m[1] ? num(m[1]) : 1;
  if (!n || n === 'x') return { unread: 'remove ' + s };
  const kind = m[2] && m[2] !== 'counter' && m[2] !== 'counters' ? m[2] : 'any';
  return { n, kind };
}

// ── a cost reduction of the ability's own ──────────────────────────────────────────────────────────────────────────
// (rf1: "… for each Equipment you control. Activate only as a sorcery." — a sentence after it on the same line ends it too)
const CUT = /\bthis ability costs \{(\d+)\} less to activate(?: (for each [^.]+?|if [^.]+?|during your turn))?(?:\.?(?:$|\n|\s{2})|\.(?=\s+activate only\b))/i;
function cutOf(line) {
  // T42: "This ability costs {X} less to activate, where X is this creature's power" (The Dominion Bracelet's granted ability):
  // the power of the permanent that has the ability (Game#abilityCutOf)
  if (/\bthis ability costs \{x\} less to activate, where x is this creature's power\b/i.test(String(line || ''))) return { power: true };
  // T126: "This ability costs {X} less to activate, where X is the number of differently named lands you control" (strange new
  // worlds: Survey Mechan, Warp Speed, Suus Mahna Practitioner, Astute Terraformer): the distinct names among your lands (Game#abilityCutOf)
  if (/\bthis ability costs \{x\} less to activate, where x is the number of differently named lands you control\b/i.test(String(line || ''))) return { landNames: true };
  // T326: "This ability costs {4}{B} less to activate if you've drawn three or more cards this turn" (Kami of Jealous Thirst): a
  // generic part and coloured symbols (pips), each symbol off one equal symbol of the cost (Game#activatable), only with "if …"
  { const cm = /\bthis ability costs \{(\d+)\}((?:\{[wubrg]\})+) less to activate (if [^.]+?)(?:\.|$)/i.exec(String(line || '').replace(/\s*\([^()]*\)/g, ''));
    if (cm && +cm[1] > 0) return { n: +cm[1], pips: cm[2].toUpperCase().match(/[WUBRG]/g), cond: cm[3].toLowerCase() }; }
  // (c5 Wayta, Trainer Prodigy: "This ability costs {2} less to activate if it targets two creatures you control": Game#activatable
  // takes the cut only with both targets ours (obj.abTargetOnly, as Professor Hojo's))
  { const om = /\bthis ability costs \{(\d+)\} less to activate if it targets two creatures you control\b/i.exec(String(line || ''));
    if (om) return { n: +om[1], ownPair: true }; }
  // t326 (Raft Security Officer): "This ability costs {1} less to activate if it targets a creature with power 3 or less": Game#activatable
  // takes the cut when no opponent's creature is bigger, and then only such a creature may be targeted (obj.abTargetOnly)
  { const pm = /\bthis ability costs \{(\d+)\} less to activate if it targets a creature with power (\d+) or less\b/i.exec(String(line || ''));
    if (pm) return { n: +pm[1], aimPowLe: +pm[2] }; }
  const m = CUT.exec(String(line || '').replace(/\s*\([^()]*\)/g, ''));   // (rf1) reminder text after it: Voldaren Estate's Blood token
  if (!m) return null;
  const tail = (m[2] || '').toLowerCase();
  if (!tail) return { n: +m[1] };
  if (tail === 'during your turn') return { n: +m[1], yourTurn: true };
  if (/^for each colou?r of the creature it targets$/.test(tail)) return { n: +m[1], colours: true };
  // (a850, Warrior's Blades: "Equip {3}. This ability costs {1} less to activate for each +1/+1 counter on the creature it targets"):
  // the target's counters of that kind, counted on the host as the colours are (Game#activatable, Game#equipHostCost: hostCtr)
  { const hm = /^for each (\+1\/\+1|-1\/-1|[a-z]+) counter on the creature it targets$/.exec(tail); if (hm) return { n: +m[1], colours: true, hostCtr: hm[1] }; }
  if (/^for each /.test(tail)) {
    const each = tail.replace(/^for each /, '');
    // "for each legendary creature you control" (channel), "…other artifact you control": counted by its own words (the card
    // data's amount for the channel lands counts every creature).
    // "for each rad counter you have" (Mariposa Military Base): the player's own counters.
    { const pc = /^(\w+) counters? you have$/.exec(each); if (pc) return { n: +m[1], each, pc: pc[1] }; }
    // T324: "for each pressure counter on this artifact" (Exploding Barrel): the counters of that kind on the permanent itself
    { const sc = /^(\+1\/\+1|-1\/-1|[a-z]+) counter on (?:this (?:artifact|creature|enchantment|land|permanent)|it)$/.exec(each); if (sc) return { n: +m[1], each, selfCtr: sc[1] }; }
    const own = /^(other )?(.+?) you control$/.exec(each), f = own ? filterWords(own[2]) : null;
    return { n: +m[1], each, f: f && !f.kw ? f : null, other: !!(own && own[1]) };
  }
  return { n: +m[1], cond: tail };
}

// T319: "This ability costs {1} more to activate for each card in your hand" (Loreseeker's Stone): the ability's own tax, { n, hand }
// (Game#activatable adds it, 601.2f via 602.2b); any other "more to activate" wording on the ability's own line: { unread }
function moreOf(line) {
  const t = String(line || '').replace(/\s*\([^()]*\)/g, '');
  if (!/\bthis ability costs \{[^}]+\} more to activate\b/i.test(t)) return null;
  const m = /\bthis ability costs \{(\d+)\} more to activate for each card in your hand\.?(?:$|\n|\s)/i.exec(t + ' ');
  return m ? { n: +m[1], hand: true } : { unread: (/\bthis ability costs [^.]+/i.exec(t) || [''])[0] };
}

// ── the whole ability ───────────────────────────────────────────────────────────────────────────────────────────────
/** The printed line of an ability: the data's text, or the face's own Oracle line when the data cut a sentence off. */
function printedLine(a, def) {
  const t = String(a.text || '').trim();
  if (!def) return t;
  const lines = String(((def.faceText || '') + '\n' + (def.text || ''))).split('\n').map(l => l.trim()).filter(Boolean);
  const k = t.slice(0, 40);
  return (k && lines.find(l => l.startsWith(k) && l.length > t.length)) || t;
}

function readWith(a, line, selfName) {
  const c = a.cost || {};
  const rd = { parts: [], counter: null, t: null, boast: false, exhaust: false, waterbend: false, aimAttacking: null, cut: null, elsewhere: null, unread: null };
  const bad = [];
  let other = String(c.other || '').trim();
  // "Equip commander {2}": the data files the equip qualifier as a cost ("commander only"), and Novel Nunchaku its reminder
  // ("Equip only as a sorcery"); read by read/keyword.js (rdKw.equip qual) and the equip timing below, not paid
  if (/^(?:(?:commander|legendary creature) only|equip only as a sorcery\.?)$/i.test(other) && /^(?:[A-Z][^—.]{0,40} — )?equip\b/i.test(String(a.text || '').trim())) other = '';
  // T54: power-up's reminder (702.191: "Activate each power-up ability only once. Reduce the cost by its mana cost if it entered
  // this turn") filed as a cost: it is the keyword's own rule, read as rd.powerup below (Game#activatable / #activate)
  if (/^power-up\s*[—-]/i.test(String(a.text || '').trim()) && /^(?:power-up:\s*)?activate (?:each power-up ability )?only once[.;]\s*(?:reduce the cost|costs? (?:reduced|less)) by (?:its|his|her|their|this creature's) mana cost if (?:it|he|she|they) entered this turn\.?$/i.test(other)) other = '';
  // T236: the data files an "Activate only …" sentence as a cost (Sliver Hive, Stella Lee): when the printed line holds that
  // sentence after its colon, timing() below reads it from the line (rd.t, conds), so it is no cost to pay
  if (/^activate (?:this ability )?only\b[^.]*\.?$/i.test(other)) { const ln = String(line || a.text || ''), at = ln.indexOf(':');
    if (at >= 0 && ln.slice(at).toLowerCase().includes(other.toLowerCase().replace(/\.$/, ''))) other = ''; }
  // c5c34c (Aether Storm): "Any player may activate this ability." filed as a cost: read/any_activate.js reads it from the line
  if (/^any player may activate this ability\.?$/i.test(other)) { const ln = String(line || a.text || ''), at = ln.indexOf(':');
    if (at >= 0 && /\bany player may activate this ability\b/i.test(ln.slice(at))) other = ''; }
  // "Spend only black mana on X" (Crypt Rats; 107.3 / T155 as a spell's, read/restriction.js x_colour): filed as a cost, it is
  // how the {X} is paid (Game#activationCost pays X with that colour's pips; the live driver lowers those for a smaller X)
  { const xm = /^spend only (white|blue|black|red|green) mana on x\.?$/i.exec(other);
    if (xm && /\{x\}/i.test(String(c.mana || ''))) { rd.xColour = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[xm[1].toLowerCase()]; other = ''; } }
  // e3 (Detention Vortex): "Only your opponents may activate this ability and only as a sorcery." filed as a cost: who may activate
  // it (read/any_activate.js oppsOnly; Game#activatable) and when (timing: "and only as a sorcery"), nothing to pay
  { const om = /^only your opponents may activate this ability( and only as a sorcery)?\.?$/i.exec(other);
    if (om && /\bonly your opponents may activate this ability\b/i.test(String(line || a.text || ''))) other = ''; }
  // e3e415 (Personal Incarnation): "Only this creature's owner may activate this ability." filed as a cost: nothing to pay; while
  // another player controls it nobody may (Game#activatable: rd.ownerOnly)
  if (/^only (?:this creature'?s?|~'s|its) owner may activate this ability\.?$/i.test(other)) { rd.ownerOnly = true; other = ''; }
  const nm = String(selfName || '').toLowerCase(), first = nm.split(',')[0].trim();
  /* c5c34c (Urborg Panther): "Sacrifice a creature named Feral Shadow, a creature named Breathstealer, and this creature" whole in the words
     and in the data's sacrifice: read once, from the sacrifice (the FIX5 pieces below: namedOther, sac_self) */
  if (other && c.sacrifice && c.sacrifice.text && other.toLowerCase().trim().replace(/\.$/, '') === 'sacrifice ' + String(c.sacrifice.text).toLowerCase().trim().replace(/\.$/, '') && /,/.test(String(c.sacrifice.text))) other = '';
  // (q mix842 g3, Ashcloud Phoenix: the bare keyword line "Morph {4}{R}{R}" filed as an activated transform_flip with that mana cost,
  // activated face up for nothing): a morph, megamorph or disguise cost of mana alone is the keyword's face-up cost (read/keyword.js
  // faceUpKw; Game#faceUpOptions), no ability of its own
  if (!other && /^(?:(?:mega)?morph|disguise) (?:\{[^}]+\})+\.?$/i.test(String(a.text || '').trim()) && (a.effects || []).some(e => e && e.op === 'transform_flip')) rd.elsewhere = 'face_up';
  if (other) {
    rd.elsewhere = elsewhereOf(a, other);
    if (!rd.elsewhere) {
      // Own name for "this": "Exile Karn's Sylex", "Sacrifice Mount Doom and a legendary artifact".
      let o = other.toLowerCase();
      if (nm) for (const x of [nm, first]) if (x && o.includes(x)) o = o.split(x).join('this permanent');
      // T218: a name's short form before "the"/"of" as the object of exile / sacrifice ("Exile Balthor", Balthor the Defiled)
      { const short = nm.split(/,| the | of /)[0].trim(); if (short.length > 3 && short !== nm) o = o.replace(new RegExp('\\b(exile|sacrifice) ' + short.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=,|$| and )', 'g'), '$1 this permanent'); }
      const pieces = o.split(/,\s*(?:and\s+)?|\s+and\s+(?=(?:sacrifice|exile|tap|untap|discard|pay|put|remove|return|reveal|mill)\b)/).map(x => x.trim()).filter(Boolean);
      for (let p of pieces) {
        // (P11c) the data splits "Discard a creature card" into discard: 1 and the words "a creature card" (Tortured Existence,
        // Seismic Assault): the words are the discarded card's kind
        if (c.discard && /^(?:an?|one) [a-z]+ card(?: or (?:an? )?[a-z]+ card)?$/.test(p)) p = 'discard ' + p;
        // T15: the data sometimes files "Remove any number of storage counters from this land" (Mage-Ring Network) in the
        // words instead of cost.remove_counter, or the kind alone there ("spore") with the count in the words ("Remove three
        // spore counters from this creature": Thorn Thallid): the words are the counter cost (rd.counter), read by counterCost
        if (!rd.counter && /^remove .*\bcounters?\b.* from (?:this [a-z]+|it)$/.test(p) && (!c.remove_counter || p.includes(String(c.remove_counter).toLowerCase().trim()))) {
          const rc = counterCost(p.replace(/^remove /, ''), selfName);
          if (rc && !rc.unread) { rd.counter = rc; continue; }
        }
        // c5 (Jetfire, Ingenious Scientist): the data's cost.remove_counter also left whole in the words ("Remove one or more +1/+1
        // counters from among artifacts you control"): the same cost, read once from remove_counter below (rd.counter)
        if (c.remove_counter && p === 'remove ' + String(c.remove_counter).toLowerCase().trim()) continue;
        // T190: "Sacrifice Mount Doom and a legendary artifact" filed in the words (no data sacrifice): this permanent, and one other
        // permanent of that kind (602.2b: two different permanents; the same pieces FIX5 builds from a data sacrifice)
        { const sm2 = !c.sacrifice && /^sacrifice this (?:permanent|land|artifact|creature|enchantment) and (?:an?|another) ([a-z ]+)$/.exec(p), f2 = sm2 && filterWords(sm2[1].replace(/ you control$/, ''));   // (e2: "this land and a creature you control", Great Hall of Starnheim: a sacrifice is always your own)
          if (f2 && !f2.kw && (f2.types.length || f2.subs.length)) { f2.other = true; rd.parts.push({ k: 'sac_self', paidHere: true }, { k: 'sac_n', n: 1, f: f2 }); continue; } }
        // e2 (Mechtitan Core): "Exile this Vehicle and four other artifact creatures and/or Vehicles you control": this permanent and
        // N others of those kinds (exile_self + exile_own; "A and/or B": either, f.alts)
        { const em = /^exile this (?:creature|artifact|vehicle|permanent) and (a|an|one|two|three|four|five|six|\d+) other (.+?) you control$/.exec(p);
          if (em) { const N2 = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 }[em[1]] || +em[1];
            const alts = em[2].split(/,?\s+and\/or\s+|,\s+/).map(x => filterWords(x.replace(/s$/, '').replace(/ies$/, 'y')));
            if (N2 > 0 && alts.length && alts.every(f => f && !f.kw && !f.anyOf && (f.types.length || f.subs.length))) { rd.parts.push({ k: 'exile_self' }, { k: 'exile_own', n: N2, another: true, f: { types: [], subs: [], colours: [], notTypes: [], alts } }); continue; } } }
        // T326 (Helm of Obedience): "X can't be 0." filed in the cost's words with a mana {X}: Game#activatable never takes X = 0
        // for a mana X (read/restriction.js 'by' activated); not a cost to pay
        if (/^x can'?t be 0\.?$/.test(p) && /\{x\}/i.test(String(c.mana || ''))) continue;
        // c5 (Quest for the Gemblades): "Remove a quest counter from this enchantment and sacrifice it": "it" is this permanent (the
        // data's own or_self sacrifice), after the counter cost on it
        if (p === 'sacrifice it' && c.sacrifice && c.sacrifice.or_self && !c.sacrifice.types && !c.sacrifice.sub && rd.counter && /^remove .* from this [a-z]+ and sacrifice it$/i.test(o)) { rd.parts.push({ k: 'sac_self' }); continue; }
        // e3e415 (Viscerid Drone): the data's own sacrifice repeated whole in the words ("Sacrifice a creature and a Swamp"): read once,
        // from the data's sacrifice (the FIX5 pieces below)
        if (c.sacrifice && c.sacrifice.text && p === 'sacrifice ' + String(c.sacrifice.text).toLowerCase().trim().replace(/\.$/, '')) continue;
        let r = costPart(p, selfName);
        if (r && r.k === 'sac_self' && !c.sacrifice) r = { k: 'sac_self', paidHere: true };
        if (r) rd.parts.push(r); else bad.push(p);
      }
      // The whole "other" as one piece (a comma inside a part's own words: Craft with artifact).
      if (bad.length) { const whole = costPart(o, selfName); if (whole) { rd.parts = [whole]; bad.length = 0; } }
    }
  }
  // twin (Trade Routes: "{1}, Discard a land card: Draw a card."): the data holds discard: 1 and no words for the card's kind: the
  // kind is the printed cost's (the words before the colon), read as the same discard_kind part
  if (typeof c.discard === 'number' && c.discard > 0 && !other && !rd.parts.some(x => /^discard_/.test(x.k))) {
    const ln = String(line || a.text || ''), at = ln.indexOf(':');
    const dm = at > 0 && /(?:^|, )(discard (?:an?|one|two|three) (?:non)?[a-z]+(?: or [a-z]+)? cards?)(?=,|$)/i.exec(ln.slice(0, at).trim());
    const r = dm ? costPart(dm[1].toLowerCase(), selfName) : null;
    if (r && r.k === 'discard_kind' && r.words.length && r.n === c.discard) rd.parts.push(r);
  }
  if (c.untap_symbol) rd.parts.push({ k: 'untap_self' });
  // Where the ability works from (cards.js files it there): the hand ("Discard this card", cycling, channel), the graveyard
  // ("Exile this card from your graveyard", "Return this card from your graveyard …"), the command zone (Derevi: an effect
  // that puts this card onto the battlefield from the command zone), else the battlefield.
  { const head = String(line || a.text || "").split(':')[0].toLowerCase(), o = other.toLowerCase();
    rd.zone = 'battlefield';
    if (rd.parts.some(p => p.k === 'hand_exile')) { rd.zone = 'hand'; rd.handExile = true; }
    else if (rd.parts.some(p => p.k === 'hand_reveal')) { rd.zone = 'hand'; rd.handStay = true; rd.handReveal = true; }
    else if (o === 'discard this card' || o === 'discard this card (from hand)' || (c.discard === 1 && !o && (/cycling\b/i.test(String(a.text || "")) || /\bdiscard this card\b/.test(head)))) rd.zone = 'hand';
    else if (o === 'exile this card from your graveyard') { rd.zone = 'graveyard'; rd.gyManaSelf = true; }
    else if (rd.parts.some(p => p.k === 'gy_exile' && p.named)) rd.zone = 'graveyard';   // c5c34c (Say Its Name): the card and its namesakes, from the graveyard (Game#graveyardActivatable namedEx)
    else if (/\b(return|put) this card (?:and (?:up to one other )?target [a-z]+ card )?from your graveyard\b/i.test(String(a.text || "")) && !(c.sacrifice && (c.sacrifice.or_self || /^this\b/i.test(c.sacrifice.text || '')))) {
      // P19: a sacrifice of another permanent ("Sacrifice a land", Earthquake Dragon) is paid from the battlefield; the ability still works here.
      const m = /^exile (?:an?|one|another) ((?:[a-z]+)(?: or [a-z]+)?) card from your graveyard$/.exec(o);   // (trip3 Scrapheap Scrounger: "another creature card")
      const sacOther = (c.sacrifice && /^sacrifice (?:an?|another|one|two|three) [a-z ]+$/.test(o) && !/\bthis\b/.test(o))
        || /^return (?:an?|one|two|three) [a-z ]+ you control to (?:its|their) owners?'?s? hands?$/.test(o);   // Multani: return two lands you control
      const blightOnly = /^blight \d+(?: \(.*\))?$/.test(o);   // T15: "{1}{W}, Blight 2: Return this card from your graveyard" (Evershrike's Gift): a creature on the battlefield pays
      // T291: "Tap three untapped Clerics you control: Return this card from your graveyard to your hand" (Gangrenous Goliath,
      // Otharri, Deathless Ancient): the creatures tapped are on the battlefield; the ability works from the graveyard
      const tapOthers = rd.parts.some(p => p.k === 'tap_others');
      // trip3 (Despoiler of Souls): "Exile two other creature cards from your graveyard": that many of that kind, never this card
      const mN = /^exile (two|three|four|five|six|seven) (?:other )?(?:([a-z]+(?: or [a-z]+)?) )?cards from your graveyard$/.exec(o);   // (trip3 Bone Dragon: "seven other cards", any card)   // (trip3 Salvage Titan: "three artifact cards", this card not among them)
      if (!o || m || mN || sacOther || blightOnly || tapOthers) { rd.zone = 'graveyard'; rd.gyKeep = true; if (m) rd.gyExileKinds = m[1].split(/\s+or\s+/); if (mN) { rd.gyExileKinds = mN[2] ? mN[2].split(/\s+or\s+/) : ['card']; rd.gyExileN = ['two', 'three', 'four', 'five', 'six', 'seven'].indexOf(mN[1]) + 2; } }
    }
    else if ((a.effects || []).some(e => e && e.op === 'play_from_zone' && e.zone_from === 'command' && e.target && e.target.object && e.target.object.or_self)) { rd.zone = 'command'; rd.gyKeep = true; }
    else if (a.emblemAct) { rd.zone = 'command'; rd.gyKeep = true; }   // trip3 (Karn, Living Legacy): an emblem's activated ability works from the command zone (Game#addEmblem cmdAbilities)
    // T3 (Torrent Elemental): "{3}{B/G}{B/G}: Put this card from exile onto the battlefield tapped. Activate only as a sorcery.": it
    // works from exile (def.exileAbilities; Game#graveyardActivatable, pilot graveyardAbilityOption)
    else if ((a.effects || []).some(e => e && e.op === 'play_from_zone' && e.zone_from === 'exile') && /^\{[^}]*\}(?:\{[^}]*\})*: put this card from exile onto the battlefield(?: tapped)?\.(?: activate only as a sorcery\.)?$/i.test(String(a.text || '').trim())) { rd.zone = 'exile'; rd.gyKeep = true; }
    // P15d: "{4}: Put this card from your hand onto the battlefield" (Talon Gates of Madara): activated from the hand
    else if ((a.effects || []).some(e => e && e.op === 'play_from_zone' && e.zone_from === 'hand' && e.target && e.target.object && e.target.object.or_self) && /^\{[^}]*\}: put this card from your hand onto the battlefield\.?$/i.test(String(a.text || ''))) { rd.zone = 'hand'; rd.handStay = true; }   // not discarded: the effect moves it
    // t326 (Red Herring): "{1}{U}: Exchange ~ from your hand with a permanent you control on the battlefield or a spell you control on
    // the stack. …": activated from the hand; the effect moves it (effects.js bounce 'herring')
    { const hm = /^\{1\}\{u\}: exchange ([^.]+?) from your hand with a permanent you control on the battlefield or a spell you control on the stack\. if that permanent or spell was the target of a spell or ability, change that target to \1\.?$/i.exec(String(a.text || '').trim()); if (hm && selfName && hm[1].toLowerCase() === String(selfName).split(' // ')[0].toLowerCase()) { rd.zone = 'hand'; rd.handStay = true; } }
    if (rd.zone === 'hand' && rd.elsewhere === 'hand') rd.elsewhere = null;
    if (rd.zone === 'graveyard' && rd.elsewhere === 'graveyard') rd.elsewhere = null;
    if (rd.zone !== 'battlefield') rd.parts = rd.parts.filter(p => p.k !== 'none' && p.k !== 'hand_exile' && p.k !== 'hand_reveal'); }
  // T319: the data files the counter kind alone ("storage") where the printed cost says how many ("{1}, Remove X storage counters
  // from this land:", Fungal Reaches): the printed cost's own words, when they name that kind, are the counter cost
  let rcSpec = c.remove_counter;
  if (rcSpec && /^(?:[+-]\d+\/[+-]\d+|[a-z]+)$/i.test(String(rcSpec).trim())) {   // (c5 Balduvian Hydra: any P/T counter, "+1/+0")
    const head = String(line || a.text || '').replace(/^[^—:]{1,40} — /, '').split(':')[0].toLowerCase(), kd = String(rcSpec).trim().toLowerCase();
    const wm = /(?:^|,\s*)remove ((?:x|any number of|all|an?|one|two|three|four|five|six|seven|eight|nine|ten) (\S+) counters? from (?:it|this [a-z]+|~))(?=,|$)/.exec(head);
    if (wm && wm[2] === kd) rcSpec = wm[1];
  }
  // T324: "Pay X {E}" filed as remove_counter "X energy" (Sphinx of the Revelation): the energy_x piece (X chosen as it is paid)
  if (c.remove_counter && !rd.counter && /^x (?:\{e\}|energy(?: counters?)?)$/i.test(String(c.remove_counter).trim()) && !rd.parts.some(p => p.k === 'energy_x')) rd.parts.push({ k: 'energy_x', fromRc: true });
  else if (c.remove_counter && !rd.counter) { rd.counter = counterCost(rcSpec, selfName); if (rd.counter.unread) bad.push(rd.counter.unread); }
  // house lock (Grim Hireling: "{B}, Sacrifice X Treasures: Target creature gets -X/-X"): the X in the sacrifice's own text, sac_x of that kind
  { const xm = c.sacrifice && /^x ([a-z]+?)s$/i.exec(String(c.sacrifice.text || '').trim());
    if (xm && !rd.parts.some(p => /^sac_(?:n|x|distinct)$/.test(p.k))) rd.parts.push({ k: 'sac_x', kind: xm[1].toLowerCase() }); }
  // "Sacrifice three artifact tokens with different names" (Transmutation Font) is in the sacrifice's own text.
  { const dn = c.sacrifice && /^(two|three|four|five) (artifact |creature )?tokens with different names$/i.exec(String(c.sacrifice.text || '').trim());
    if (dn) rd.parts.push({ k: 'sac_distinct', n: num(dn[1]), type: dn[2] ? dn[2].trim().toLowerCase() : null });
    // T263: "Sacrifice one or more artifacts" (Radiant Lotus): any number from 1 (602.2b: chosen as it is paid), this one too when it is
    // of that kind; sac_x with oneOrMore (Game#activate passes them as ctx.removedAll: "for each artifact sacrificed this way")
    else if (c.sacrifice && /^one or more (artifact|creature|land|enchantment|permanent)s$/i.test(String(c.sacrifice.text || '').trim()) && !rd.parts.some(p => /^sac_(?:n|x|distinct)$/.test(p.k))) rd.parts.push({ k: 'sac_x', kind: /^one or more ([a-z]+)s$/i.exec(String(c.sacrifice.text).trim())[1].toLowerCase(), oneOrMore: true });
    /* c5c34c (Sword of the Ages): "Sacrifice this artifact and any number of creatures you control": itself (sacSelf) and any number of
       creatures from none up (sac_x upTo, anyPow: the AI's number, Game#activatable; "sacrificed this way": ctx.sacrificedAll) */
    else if (c.sacrifice && c.sacrifice.or_self && /^this (?:artifact|permanent) and any number of creatures you control$/i.test(String(c.sacrifice.text || '').trim()) && !rd.parts.some(p => /^sac_(?:n|x|distinct)$/.test(p.k))) rd.parts.push({ k: 'sac_self', paidHere: true }, { k: 'sac_x', kind: 'creature', upTo: Infinity, anyPow: true });
    // t326 (Krav, the Unredeemed): "{B}, Sacrifice X creatures:" filed as the sacrifice's own text: sac_x (X chosen as it is paid,
    // Game#activatable sacX), as the same words in the cost's free text are
    else if (c.sacrifice && /^sacrifice x (artifact|creature|land|enchantment|permanent)s$/i.test(String(c.sacrifice.text || '').trim()) && !rd.parts.some(p => /^sac_(?:n|x|distinct)$/.test(p.k))) rd.parts.push({ k: 'sac_x', kind: /^sacrifice x ([a-z]+)s$/i.exec(String(c.sacrifice.text).trim())[1].toLowerCase() });
    // t326 (Insatiable Frugivore): "Sacrifice X Foods:" filed as the sacrifice's text "X Foods" with the subtype: sac_x of that subtype
    else if (c.sacrifice && /^(?:sacrifice )?x [a-z]+s$/i.test(String(c.sacrifice.text || '').trim()) && Array.isArray(c.sacrifice.sub) && c.sacrifice.sub.length === 1 && !c.sacrifice.types && !rd.parts.some(p => /^sac_(?:n|x|distinct)$/.test(p.k))) rd.parts.push({ k: 'sac_x', kind: String(c.sacrifice.sub[0]).toLowerCase() });
    // T326: "Sacrifice up to three permanents" (Baba Lysaga, Night Witch): any number from 0 to that many, this one too (sac_x upTo;
    // Game#activate passes them as ctx.sacrificedAll)
    else if (c.sacrifice && /^up to (two|three|four|five) (artifact|creature|land|enchantment|permanent)s$/i.test(String(c.sacrifice.text || '').trim()) && !rd.parts.some(p => /^sac_(?:n|x|distinct)$/.test(p.k))) { const um = /^up to (\w+) ([a-z]+)s$/i.exec(String(c.sacrifice.text).trim()); rd.parts.push({ k: 'sac_x', kind: um[2].toLowerCase(), upTo: num(um[1]) }); }
    // "Sacrifice a creature you control with mana value X other than Sidisi" (Sidisi, Regent of the Mire): one permanent, X its mana value
    // (online 24 Dec, Scrap Welder: the data may keep the noun, "an artifact with mana value X")
    else if (c.sacrifice && /^(?:an? (?:artifact|creature|enchantment|land|permanent) (?:you control )?)?with mana value x(?: other than [a-z0-9 ,'-]+)?$/i.test(String(c.sacrifice.text || '').trim()) && !rd.parts.some(p => /^sac_(?:n|x|distinct|mv_x)$/.test(p.k))) rd.parts.push({ k: 'sac_mv_x' });
    // FIX5 (D17): a count or several permanents in the sacrifice's own words ("two other creatures": Priest of Forgotten Gods;
    // "a Swamp and a Forest": Jarad; "this creature and another green creature": Magus of the Order; "a red creature, a green
    // creature, and a white creature": Behemoth's Herald): one sac_n part per piece, each paid with a different permanent
    // (602.2b, 118.3); the data's single sacrifice is replaced (rd.sacN). Words of a piece no filter reads: unread.
    else if (c.sacrifice && !rd.parts.some(p => /^sac_(?:n|x|distinct)$/.test(p.k))) {
      // (the printed cost before ':', the card's own name read as "this permanent": the data's sacrifice text may hold only
      // part of it, "three" (Teysa, Orzhov Scion), or nothing, "Sacrifice three Foods" (Peregrin Took))
      let head = String(line || a.text || '').split(/:\s/)[0].replace(/\([^)]*\)/g, '').toLowerCase();
      if (nm) for (const x of [nm, first]) if (x && head.includes(x)) head = head.split(x).join('this permanent');
      const sm = /\bsacrifice ((?:(?!,\s*(?:pay|tap|untap|exile|discard|remove|return|put|mill|reveal|\{)).)+)/.exec(head);
      const w = sm ? sm[1].replace(/\s*(?:,|and)\s*(?=(?:pay|tap|untap|exile|discard|remove|return|put|mill|reveal)\b).*$/, '').trim().replace(/\.$/, '') : '';
      const pieces = w.split(/,\s*(?:and\s+)?|\s+and\s+(?!\/)/).map(x => x.trim()).filter(Boolean);
      const NUMW = { a: 1, an: 1, one: 1, another: 1 };
      const lead = p => { const m = /^(\w+)\s+(.+)$/.exec(p); if (!m) return null; if (m[1] === 'this') return { self: true }; const n = NUMW[m[1]] || num(m[1]); return n && n !== 'x' ? { n, words: m[1] === 'another' ? 'other ' + m[2] : m[2] } : null; };
      const ls = pieces.map(lead);
      const total = ls.reduce((k, l) => k + (l ? (l.self ? 1 : l.n) : 0), 0);
      if (ls.every(Boolean) && total > 1) {
        const out = [];
        for (const l of ls) {
          if (l.self) { out.push({ k: 'sac_self', paidHere: true }); continue; }
          let f = /\bnamed\b/.test(l.words) && !/^[a-z]+ named this permanent$/.test(l.words) ? null : filterWords(l.words);   // ("six creatures named Shadowborn Apostle": filterWords namedSelf)
          // e3e415 (Kyscu Drake: "Sacrifice this creature and a creature named Spitting Drake"): another card's name (f.namedOther; fits)
          { const on = !f && /^([a-z]+) named ([a-z0-9][a-z0-9 ,'-]*)$/.exec(l.words); if (on && on[2] !== 'this permanent') { f = filterWords(on[1]); if (f) f.namedOther = on[2].trim(); } }
          if (!f || f.kw) { bad.push('sacrifice ' + w); out.length = 0; break; }
          if (/^other\b/.test(l.words) || ls.some(x => x.self)) f.other = true;   // "other": not this permanent
          out.push({ k: 'sac_n', n: l.n, f });
        }
        rd.parts.push(...out);
      }
    } }
  const text = String(a.text || '');
  rd.exhaust = /^exhaust\s*—/i.test(text) || rd.parts.some(p => p.k === 'exhaust');
  // c5 (Mild-Mannered Librarian): "… Activate only once." printed on the ability: once for this object (400.7), as exhaust is
  // (Game#activatable obj.exhausted), but no exhaust ability word (Elvish Refueler does not reopen it)
  if (!rd.exhaust && /\.\s*activate only once(?: and only if [^.]+)?\.?$/i.test(text.trim())) rd.onceOnly = true;   // (only when true: a field on every reading changes every card's precheck fingerprint)
  rd.powerup = /^power-up\s*[\u2014-]/i.test(text);   // K4: "Power-up — [cost]: [effect]" (Game#activatable: once per object; its mana cost off if it entered this turn)
  rd.waterbend = /^(?:exhaust — )?waterbend \{/i.test(text) || rd.parts.some(p => p.k === 'waterbend');
  // e2 (Heirloom Epic): "For each mana in this ability's activation cost, you may tap an untapped creature you control rather than pay that mana"
  if (/\bfor each mana in this ability'?s activation cost, you may tap an untapped creature you control rather than pay that mana\b/i.test(text)) rd.convokeAct = true;
  rd.boast = /^boast\b|\(activate only if this creature attacked this turn/i.test(text) || rd.parts.some(p => p.k === 'boast');

  // (equip's qualifier: read/keyword.js rdKw.equip; a flavor word before a keyword ability, 207.2d: "Murasame — Equip {5}")
  const kwText = text.trim().replace(/^[A-Z][^—.]{0,40} — (?=(?:equip|reconfigure|level up|craft with|station)\b)/i, '');
  { const tm = /\btarget attacking creature( you control)?\b/i.exec(text); if (tm) rd.aimAttacking = { own: !!tm[1] }; }
  // (T326, Simic Manipulator: "Remove one or more +1/+1 counters from this creature" is paid from this permanent, Game#counterPay)
  const tm = timing(line, a.activation_limit);
  rd.t = tm.t;
  if (tm.unread) bad.push(tm.unread);
  // c5c34c (Hakim, Loreweaver: "Activate only … if Hakim isn't enchanted"): the card's own name (full or short) in a condition is
  // this creature (the clause was lowercased above, so the condition reader cannot tell it is a name)
  if (selfName && rd.t.conds.length) {
    const full = String(selfName || '').split(' // ')[0].toLowerCase(), short = full.split(',')[0].trim();
    const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (short) { const re = new RegExp('^if (?:' + esc(full) + '|' + esc(short) + ') (?=is |isn\'t )'); rd.t.conds = rd.t.conds.map(c => c.replace(re, 'if this creature ')); }
  }
  if (rd.boast) rd.t.onceTurn = true;
  // T15: forecast (702.57b): "Activate only during your upkeep and only once each turn" is the keyword's own rule (the reminder
  // may be missing from the data's text)
  if (/^forecast\s*[\u2014-]/i.test(text.trim())) { rd.forecast = true; rd.t.step = 'upkeep'; rd.t.stepOf = 'you'; rd.t.onceTurn = true; }
  // Keyword abilities that are sorcery-speed by their own rules: equip 702.6a, reconfigure 702.151a, level up 702.87a, craft 702.167a, station 702.184a.
  if (/^(equip|reconfigure|level up|craft with|station|scavenge|transmute)\b/i.test(kwText) && !rd.t.instant) rd.t.sorcery = true;   // K7: scavenge 702.97a, transmute 702.53a                    // boast: "Activate only if this creature attacked this turn and only once each turn" (702.142a)
  rd.cut = cutOf(line);
  { const mo = moreOf(line); if (mo) { if (mo.unread) bad.push(mo.unread); else rd.more = mo; } }   // T319
  rd.equip = /^equip\b/i.test(kwText);
  // (v, mix737 g8: U.S.S. Enterprise-D, Galaxy-Class, whose data gives the station ability as its reminder words only, "Tap another
  // creature you control: Put charge counters equal to its power on this Spacecraft. Station only as a sorcery.": stationed with a
  // 0-power creature, twice a turn): those words are station too
  rd.station = /^station\b/i.test(text.trim()) || /\bstation only as a sorcery\.?$/i.test(text.trim());
  rd.cycling = /^(?:[a-z]+|basic land)?cycling\b/i.test(text.trim());   // P31d: basic landcycling is cycling too (702.29e)
  // The sacrifice in a.cost.sacrifice is this permanent itself ("Sacrifice this land" even when the data also names its type).
  { const f = c.sacrifice; rd.sacSelf = !!f && !!(f.or_self || /^this\b/i.test(f.text || '')) && ((!f.types && !f.sub) || /\bsacrifice this\b/i.test(text)); }
  // A sacrifice of several written in the words replaces the data's single sacrifice (Sai: "Sacrifice two artifacts").
  rd.sacN = rd.parts.some(p => p.k === 'sac_n');
  // Timing the engine has no step for (there is no end-of-combat step and no combat-damage boundary in Table): unread.
  // (T326: the end of combat step is one: Game#combatPhase opens its priority when a seat has such an ability, Game#actTimingWhy)
  // (T326: "before the combat damage step" (Angus Mackenzie) is read: Game#actTimingWhy refuses it from the combat damage step on)
  // (c5c34c: "before the end of combat step" (Dwarven Sea Clan) is read the same way: Game#actTimingWhy refuses it from the end of combat step on)
  // (P11b) "Tap X untapped …" on a mana ability (Hazel of the Rootbloom) is not a plain mana source; an X that must match a target's
  // mana value (Resonance Technician: "…spell you control with mana value X") is not chosen to fit it: both unread.
  // (T342: a mana ability that adds X mana, "Tap X untapped tokens you control: Add X mana …" (Hazel), is one Game#sources option per X
  // (Game#manaVary): read; a mana ability whose amount is not that X stays unread)
  if (rd.parts.some(p => p.k === 'tap_others' && p.x) && ((a.kind === 'mana' && !(a.effects || []).some(e => e && e.op === 'add_mana' && e.n && e.n.kind === 'x' && !e.n.formula)) || (/\bwith mana value x\b/i.test(text) && !/: copy target instant or sorcery spell you control with mana value x\b/i.test(text)))) bad.push('tap x untapped (x must fit ' + (a.kind === 'mana' ? 'a mana ability' : 'a target\'s mana value') + ')');
  for (const p of rd.parts) if (p && p.f && p.f.namedSelf) p.f.name = nm;   // (filterWords "named this permanent")
  if (bad.length) rd.unread = bad.join('; ');
  return rd;
}

/** The index in `effs` of the target whose words ask mana value exactly X ("target creature card with mana value X"), on the
 *  battlefield or in a graveyard, none of it "exiled with" (Game#activatable / #castable fit the AI's X to such a target), or -1. */
function mvXTarget(effs) {
  return (effs || []).findIndex(e => e && e.target && e.target.n_targets && e.target.object && !e.target.object.all && !e.condition
    && (!e.target.object.zone || e.target.object.zone === 'battlefield' || e.target.object.zone === 'graveyard') && /(?:^|\bwith )mana value x\b(?! or (?:less|greater|more))(?! (?:plus|minus)\b)/i.test(String(e.target.object.text || '')) && !/\bexiled with\b/i.test(String(e.target.object.text || '') + ' ' + String(e.text || '')));
}
/** The target whose words ask power or toughness exactly X ("target creature with power X") on the battlefield: { i, stat } or null. */
function statXTarget(effs) {
  for (let i = 0; i < (effs || []).length; i++) { const e = effs[i];
    if (!e || !e.target || !e.target.n_targets || !e.target.object || e.target.object.all || e.condition || (e.target.object.zone && e.target.object.zone !== 'battlefield')) continue;
    const m = /^(?:that has |with )?(power|toughness) x$/i.exec(String(e.target.object.text || '').trim());
    if (m) return { i, stat: m[1].toLowerCase() }; }
  return null;
}
/** a.rd for an ability of `def` (cached). */
function read(a, def) {
  if (!a) return null;
  if (a.rd && a.rd._k === String(a.text || '') + '|' + JSON.stringify(a.cost || {})) return a.rd;
  const rd = readWith(a, printedLine(a, def), def && (def.frontName || def.name));
  rd._k = String(a.text || '') + '|' + JSON.stringify(a.cost || {});
  // online mix (Throne of Eldraine: "{3}, {T}: Draw two cards. Spend only mana of the chosen color to activate this ability.", filed as
  // a spend_only restriction among the effects): the cost is paid in that colour (Game#activationCost: its generic as the colour's pips)
  if ((a.effects || []).some(e => e && e.op === 'restriction' && e.restriction_kind === 'spend_only' && /^spend only mana of the chosen colou?r to activate this ability\.?$/i.test(String(e.text || '').trim()))) rd.chosenColourCost = true;
  // b78 (Atalya, Samite Master: "{X}, {T}: Choose one — … Spend only white mana on X." in each mode, filed as a spend_only restriction
  // among the effects): X is paid in that colour, as Crypt Rats' sentence filed as a cost (rd.xColour, Game#activationCost)
  if (!rd.xColour && /\{x\}/i.test(String((a.cost && a.cost.mana) || ''))) for (const e of (a.effects || []).flatMap(f => f && f.op === 'modal' && f.modes ? [].concat(...(f.modes.options || [])) : [f])) { const xm = e && e.op === 'restriction' && e.restriction_kind === 'spend_only' && /^spend only (white|blue|black|red|green) mana on x\.?$/i.exec(String(e.text || '').trim());
    if (xm) { rd.xColour = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[xm[1].toLowerCase()]; break; } }
  // mix114 (Netherborn Altar: "{T}, Put a soul counter on this artifact: … Then you lose 3 life for each soul counter on this artifact."):
  // the data repeats a cost piece as the first effect; the cost puts it (counterSelfKind), the effect would put a second one. An
  // effect whose words are a cost piece's words and that the words after the colon don't say is the cost's echo (Game#activate skips it).
  { const other = String((a.cost && a.cost.other) || '').toLowerCase(), t = String(a.text || ''), ci = t.indexOf(': '), after = ci >= 0 ? t.slice(ci + 2).toLowerCase() : '';
    const norm = x => String(x || '').trim().toLowerCase().replace(/\.$/, '');
    if (other && ci >= 0) { const pieces = other.split(/, | and /).map(norm); const echo = (a.effects || []).filter(e => e && e.op === 'put_counter' && norm(e.text) && pieces.includes(norm(e.text)) && !after.includes(norm(e.text))); if (echo.length) rd.costEcho = echo; } }
  // (u mix498 g18, Geth, Lord of the Vault: "{X}{B}: Put target artifact or creature card with mana value X from an opponent's
  // graveyard …" activated five times for the most X the mana paid, with no card of that mana value, doing nothing; Gorilla Shaman,
  // Linessa, Hearth Kami, Sequence Engine, Lazav, Likeness Looter the same words): an {X} cost whose target must have mana value
  // exactly X (rd.tgtMvX): Game#activatable sets X to the most it pays that some legal target has
  if (/\{x\}/i.test(String((a.cost && a.cost.mana) || ''))) { const ti = mvXTarget(a.effects); if (ti >= 0) rd.tgtMvX = ti + 1; }
  // (v, mix626 g16: Ent-Draught Basin's "{X}, {T}: Put a +1/+1 counter on target creature with power X" activated for the most X with
  // no creature of that power): the same for a target creature with power (or toughness) exactly X (rd.tgtStatX: index, stat)
  if (/\{x\}/i.test(String((a.cost && a.cost.mana) || '')) && !rd.tgtMvX) { const ti = statXTarget(a.effects); if (ti) rd.tgtStatX = ti; }
  try { Object.defineProperty(a, 'rd', { value: rd, writable: true, configurable: true, enumerable: false }); } catch (_) { a.rd = rd; }
  return rd;
}
/** cards.js castOptions: read every activated ability of the def (and its mana abilities: their costs are this part's too). */
function parse(def) {
  const all = (def && def.abilities) || [];
  for (const a of all) if (a && (a.kind === 'activated' || (a.kind === 'mana' && a.cost))) {
    const rd = read(a, def);
    // "This ability costs {1} less to activate for each …": the amount is the card data's own cost_reduction effect (in the
    // ability's effects or a static of its line); none found, the cut is not read.
    // (c5: the "if it targets two creatures you control" cut is Game#activatable's own: the data's condition is that)
    if (rd.cut && rd.cut.ownPair) for (const e of a.effects || []) if (e && e.op === 'cost_reduction' && e.condition && /^if it targets two creatures you control\.?$/i.test(String(e.condition.text || '').trim())) e.rdBy = 'activated';
    if (rd.cut && (rd.cut.each || rd.cut.cond) && !rd.cut.eff && !rd.cut.f && !rd.cut.pc && !rd.cut.selfCtr) {
      const own = (a.effects || []).find(e => e && e.op === 'cost_reduction');
      // (T326, Thaumaton Torpedo: the data's effect holds "This ability costs {3} less to activate" and its condition the "if …":
      // the static's whole line is matched)
      const st = own || all.filter(x => x && x !== a && x.kind !== 'activated').flatMap(x => (x.effects || []).map(e => [e, x])).filter(([e, x]) => e && e.op === 'cost_reduction' && /^this ability costs/i.test(String(e.text || '') || String(x.text || '')) && (String(e.text || '') + ' ' + String((e.condition && e.condition.text) || '') + ' ' + String(x.text || '')).toLowerCase().includes((rd.cut.each || rd.cut.cond).slice(0, 20))).map(([e]) => e)[0];
      if (st) rd.cut.eff = st;
      else if (!rd.unread) rd.unread = 'this ability costs less: ' + (rd.cut.each || rd.cut.cond);
    }
  }
}
/** An inventory row ({ text, line, cost, limit, c }) read the same way. */
function readRow(row) { return readWith({ kind: row.kind, text: row.text, cost: row.cost, activation_limit: row.limit }, row.line || row.text, row.c); }

/** filterWords' filter against a permanent (g = its controller's Game, F = filter.js). */
function fits(g, F, f, o) {
  if (!f) return false;
  if (f.alts) return f.alts.some(x => fits(g, F, x, o));   // e2: "artifact creatures and/or Vehicles": either kind
  if (f.nontoken && o.isToken) return false;
  if (f.token && !o.isToken) return false;
  if (f.legendary && !o.def.isLegendary) return false;
  if (f.namedSelf && (!f.name || ![o.def.name, o.def.frontName].some(x => x && String(x).toLowerCase() === f.name))) return false;
  if (f.namedOther && ![o.def.name, o.def.frontName].some(x => x && String(x).toLowerCase() === f.namedOther)) return false;   // e3e415 (Kyscu Drake: "a creature named Spitting Drake")
  if (f.attacking && !o.attacking) return false;
  if (f.snow && !(o.def.supertypes && (o.def.supertypes.has ? o.def.supertypes.has('snow') : o.def.supertypes.includes('snow')))) return false;
  if (f.kw && !g.hasKw(o, f.kw)) return false;
  for (const t of f.notTypes) if (t === 'land' ? g.isLandObj(o) : t === 'creature' ? g.isCreature(o) : o.def.types.has(t)) return false;
  const isT = t => t === 'creature' ? g.isCreature(o) : t === 'land' ? g.isLandObj(o) : o.def.types.has(t);
  const col = c => (g.colorsOf ? g.colorsOf(o) : (o.def.colors || [])).map(x => String(x).toLowerCase()).some(x => x === c || x === { white: 'w', blue: 'u', black: 'b', red: 'r', green: 'g' }[c]);
  const kinds = f.types.map(t => () => isT(t)).concat(f.subs.map(s => () => F.hasSub(g, o, s) || o.def.types.has(s)));
  if (f.anyOf) {
    // "artifacts and/or creatures", "white and/or blue creatures", "advisors, artificers, and/or monks"
    const typeOk = kinds.length ? kinds.some(k => k()) : true;
    const colOk = f.colours.length ? f.colours.some(col) : true;
    return typeOk && colOk;
  }
  return kinds.every(k => k()) && f.colours.every(col);
}

// ── words of other cards that change how abilities are activated (read here so game.js holds no regex on them) ────────
/** "Counter target activated or triggered ability" (Stifle): a counter_spell aimed at an ability, not a spell. */
const aimsAtAbility = e => /activated or triggered ability|target (?:activated|triggered) ability/i.test(String((e.target && e.target.object && e.target.object.text) || e.text || ''));
/** The effect's own words name a target (an effect the data gave a target object without the word is not targeted). */
const saysTarget = e => /\btarget\b/i.test(String(e.text || ''));
/** T326 (Wonder Man, Hollywood Hero): "Each power-up ability of permanents you control can be activated an additional time." */
const powerUpMore = d => d._puMore !== undefined ? d._puMore : (d._puMore = /(?:^|\n)\s*each power-up ability of permanents you control can be activated an additional time\.?\s*(?:\n|$)/i.test(d.text || ''));
/** Birgi, God of Storytelling: "Creatures you control can boast twice during each of your turns rather than once." */
const boastTwice = d => d._boast2 !== undefined ? d._boast2 : (d._boast2 = /creatures you control can boast twice during each of your turns/i.test(d.text || ''));
/** Forge Anew: "pay {0} rather than pay the equip cost of the first equip ability you activate during each of your turns". */
/**
 * "<Kind> abilities you activate cost {N} less to activate" on a permanent (Bureau Headmaster, Fluctuator, Éowyn): [{ kind, n }]
 * for Game#abilityCut. Only these plain forms; one that names a target ("…that target this creature") is not read here.
 */
function othersCuts(d) {
  if (d._actCuts) return d._actCuts;
  const out = [];
  for (const rec of d.statics || []) for (const e of rec.a.effects || []) {
    if (e.op !== 'cost_reduction') continue;
    const m = /^(equip|cycling|boast|exhaust|ninjutsu) abilities you activate cost \{(\d+)\} less to activate\.?$/i.exec(String(e.text || rec.a.text || '').trim().replace(/^equip costs you pay cost (\{\d+\}) less\.?$/i, 'equip abilities you activate cost $1 less to activate.'));   // (Auriok Steelshaper's words)
    if (m) out.push({ kind: m[1].toLowerCase(), n: +m[2] });
    // T201: "Equip abilities you activate of other Equipment cost {1} less to activate" (Bladehold War-Whip): not its own equip
    const mo = /^equip abilities you activate of other equipment cost \{(\d+)\} less to activate\.?$/i.exec(String(e.text || rec.a.text || '').trim());
    if (mo) out.push({ kind: 'equip', n: +mo[1], other: true });
    // T312: "Boast abilities you activate cost {1} less to activate for each Dragon you control" (Dragonkin Berserker): n for each
    // permanent the data's count names (e.n, filter.js quantity; Game#abilityCut)
    const mp = /^(boast|exhaust) abilities you activate cost \{(\d+)\} less to activate for each [a-z]+ you control\.?$/i.exec(String(e.text || rec.a.text || '').trim());
    if (mp && e.n && e.n.kind === 'count' && e.n.of && e.n.of.controller === 'you') out.push({ kind: mp[1].toLowerCase(), n: +mp[2], per: e.n });
    // T326 (Hulk, Gamma Goliath): "Power-up abilities of other creatures you control cost {3} less to activate."
    const mh = /^power-up abilities of other creatures you control cost \{(\d+)\} less to activate\.?$/i.exec(String(e.text || rec.a.text || '').trim());
    if (mh) out.push({ kind: 'power-up', n: +mh[1], other: true, creature: true });
    // e3e415 (Advancing the Spirit): the first power-up ability of each of your turns for {0} (Game#activatable puFreeTid)
    if (/^you may pay \{0\} rather than pay the power-up cost of the first power-up ability you activate during each of your turns\.?$/i.test(String(rec.a.text || '').trim())) out.push({ kind: 'power-up', n: 0, free: true });
    // c5 (Boom Scholar): "Exhaust abilities of other permanents you control cost {2} less to activate." (not its own)
    const mx = /^exhaust abilities of other permanents you control cost \{(\d+)\} less to activate\.?$/i.exec(String(rec.a.text || '').trim());   // (the data's effect words drop "of other permanents you control")
    if (mx) out.push({ kind: 'exhaust', n: +mx[1], other: true });
  }
  return (d._actCuts = out);
}
const COLOUR_LETTER = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
/** A card in hand against a discard cost's words ("a land card", "a creature card", "a red card", "a nonland card"). */
function cardWordsOk(words, o) {
  if (!words || !words.length) return true;
  return words.some(w => w === 'nonland' ? !o.def.isLand : w === 'land' ? o.def.isLand : w === 'legendary' ? !!o.def.isLegendary :   // (T326 'legendary': Key to the Side-Door)
    /^non/.test(w) && COLOUR_LETTER[w.slice(3)] ? !(o.def.colors || []).includes(COLOUR_LETTER[w.slice(3)])
    : COLOUR_LETTER[w] ? (o.def.colors || []).includes(COLOUR_LETTER[w]) : o.def.types.has(w) || o.def.subLc.includes(w) || (w === 'historic' && (o.def.isLegendary || o.def.types.has('artifact') || o.def.subLc.includes('saga'))));
}

/**
 * (P11b) The default way to pay a remove-counter cost from other permanents (Game#counterPay's rc with rc.from): [[obj, kind, n]…].
 * Counters that hurt their permanent first (-1/-1, stun, time …), then ordinary kinds, +1/+1 next, loyalty last (and never a
 * planeswalker's last); "a counter from a creature" (not "among") takes them all from one permanent.
 */
const COST_BAD = new Set(['-1/-1', 'stun', 'time', 'bounty', 'doom', 'ice']);
function counterPlan(rc) {
  const ok = k => rc.kinds ? rc.kinds.includes(k) : rc.kind === 'any' || k === rc.kind;
  const rank = (o, k, c) => COST_BAD.has(k) ? 0 : k === 'loyalty' ? (c <= 1 ? 9 : 5) : k === 'lore' ? 7 : k === '+1/+1' ? 3 : 1;   // (a Saga's lore counters: its later chapters wait)
  const units = o => Object.entries(o.counters || {}).filter(([k, c]) => c > 0 && ok(k)).sort((a, b) => rank(o, a[0], a[1]) - rank(o, b[0], b[1]) || b[1] - a[1]);
  const take = (list, n) => { const out = []; for (const [o, k, c] of list) { if (n <= 0) break; const m = Math.min(c, n); out.push([o, k, m]); n -= m; } return n > 0 ? null : out; };
  const score = plan => plan.reduce((s, [o, k, m]) => s + m * rank(o, k, (o.counters || {})[k] || 0), 0);
  if (rc.from.among) return take(rc.cands.flatMap(o => units(o).map(([k, c]) => [o, k, c])).sort((a, b) => rank(a[0], a[1], a[2]) - rank(b[0], b[1], b[2])), rc.n) || [];
  const plans = rc.cands.map(o => take(units(o).map(([k, c]) => [o, k, c]), rc.n)).filter(Boolean).sort((a, b) => score(a) - score(b));
  return plans[0] || [];
}

/** A cost filter in words for the person ("Elves", "artifact or creature"). */
function fwords(f, n) {
  const pl = w => n === 1 ? w : (Object.keys(PLURAL).find(k => PLURAL[k] === w) || (w.endsWith('y') ? w.slice(0, -1) + 'ies' : w + 's'));
  const nouns = f.subs.concat(f.types).map(pl);
  return [f.nontoken ? 'nontoken' : '', f.legendary ? 'legendary' : '', f.colours.join(' or ')].concat(nouns.length ? [nouns.join(f.anyOf ? ' or ' : ' ')] : [pl('permanent')]).filter(Boolean).join(' ');
}
module.exports = { mvXTarget, counterPlan, fwords, othersCuts, aimsAtAbility, saysTarget, boastTwice, powerUpMore, cardWordsOk, read, parse, readRow, timing, counterCost, costPart, cutOf, moreOf, filterWords, fits, printedLine };
