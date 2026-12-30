'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// Reader for the part prevent_damage (P22, 9 Dec): every wording decision about preventing or redirecting damage is made
// here, once, when the card is loaded. The code that applies it (engine2/sim/prevent.js, effects.js OPS.prevent_damage)
// reads only the fields written under `e.rd`:
//
//   form    'shield'   an effect that lasts the turn, made as a spell or ability resolves ("Prevent the next 3 damage that would
//                      be dealt to any target this turn", "Prevent all combat damage that would be dealt this turn")
//           'static'   a standing rule of a permanent ("If a source would deal damage to you, prevent 1 of that damage", "Prevent
//                      all damage that would be dealt to attacking creatures you control")
//           'floor'    "damage that would reduce your life total to less than N reduces it to N instead": `floor`
//           'by'       another reader's clause (`by`)
//           'unread'   not understood: nothing is prevented, the handler records a gap
//   amount  'all' | a number | 'x' (the data's amount, read as it resolves) | { allBut: n } | 'half_up' | 'half_down'
//           (prevent half, rounded up / down)
//   pool    true: "the next N damage" (N is used up across events, 615.7); once: "the next time …" (one event, then gone)
//   combat  true (combat damage only) | false (noncombat only) | null (any)
//   to      who is protected: { k: 'any' } | 'you' | 'self' | 'host' (enchanted / equipped) | 'target' (what: 'any' |
//           'creature' | 'player' | 'permanent', adj: […]) | 'that' (what an earlier effect of the ability chose) | 'players' |
//           'those' (group: the object filter of the earlier effect whose permanents these are) |
//           'divided' (any number of targets, the amount divided) | 'group' (ctl 'you' | 'opp' | 'any', types, subs, colours,
//           other, attacking, blocking, token, you: the player too, pw)
//   from    which sources: null (any) | { chosen } (a source of your choice, chosen as it resolves; + colours / types /
//           creature / chosenColour) | { colours } | { types } | { creature, attacking, blocking, unblocked, notSubs } | { ctl }
//           | { spell } | { self } | { host } | { target } | { that }; qualities: other (not the shield's own source), powMax,
//           kw / noKw (has / lacks a keyword), noCounters (kind), colourless, enchanted, subs, blockedBy ('self': creatures it's blocking)
//   both    "dealt to and dealt by": the same permanent as source too
//   atMost  "would deal 3 or less damage": only an event of that size or less
//   redirect  the damage is dealt to another instead of prevented (614.9): 'self' | 'host' | 'you' | 'source_ctl' |
//           'host_ctl' | 'target' | 'chosen'
//   then    what follows what was prevented: { k: 'remove_counter', kind, n: 1 | 'that' } | { k: 'put_counter', kind,
//           n: 1 | 'that', on: 'self' | 'that' } | { k: 'gain_life' } | { k: 'draw', who: 'source_ctl' } | { k: 'mill', who:
//           'you' | 'each_opponent', mult } | { k: 'exile_top' } | { k: 'damage', who: 'source_ctl' } | { k: 'reflex_damage', other } (T103) (the shield's source deals that
//           much to the prevented source's controller)
//   cond    'counter:<kind>' (only while it has such a counter) | 'untapped' (only while this permanent is untapped) |
//           'monarch' | 'creature' (while you control a creature) | 'your_turn' (during your turn)
//   noAssign  "assigns no combat damage this turn": the same as its combat damage being none (not prevention)
//   dur     'turn' | 'next' (until your next turn: the shield lasts while its maker's turn count is unchanged) | 'static'
//   unread  the words, when not understood

const { lc, num, listOf } = require('./clauses');

const COL = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const COLRE = 'white|blue|black|red|green';
const VERB = /\bprevent\b|\bis dealt to\b|\bdeals? that (?:much )?damage to\b|\bassigns? no combat damage\b|\breduces it to\b|\bdamage dealt to\b/;
const colours = s => [...String(s).matchAll(new RegExp(COLRE, 'g'))].map(m => COL[m[0]]);
const ADJ = new Set(['artifact', 'attacking', 'blocking', 'in_combat', 'legendary', 'multicolored', 'unblocked', 'blocked', 'tapped', 'untapped']);
// T143: a target's other qualities as adj tokens (effects.js pvAdj): creature types ("target Cleric or Wizard creature",
// "target tapped Merfolk or Kithkin creature": 'subs:cleric|wizard'), "with power N or greater" ('pow>=N'), "with flying"
// ('kw:flying'). Words that are none of these leave the target unread.
let _CT = null; const isCT = w => (_CT || (_CT = new Set(require('../data/creature-types.json').map(x => String(x).toLowerCase())))).has(w);
const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
function tgtWords(words) {
  let w = String(words), extra = [], m;
  if ((m = / with power (\d+|one|two|three|four|five|six|seven) or greater$/.exec(w))) { extra.push('pow>=' + (NUMW[m[1]] || +m[1])); w = w.slice(0, m.index); }
  else if ((m = / with (flying|trample|first strike|shadow|reach|defender)$/.exec(w))) { extra.push('kw:' + m[1]); w = w.slice(0, m.index); }
  else if ((m = / with an? ([+-]\d+\/[+-]\d+|[a-z]+) counter on it$/.exec(w))) { extra.push('ctr:' + m[1]); w = w.slice(0, m.index); }   // T326 (Kurbis): "another target creature with a +1/+1 counter on it"
  const t = w.replace('attacking or blocking', 'in_combat').split(' '), noun = t.pop(), adj = [];
  for (let i = 0; i < t.length; i++) {
    const a = t[i];
    if (COL[a] || ADJ.has(a)) { adj.push(a); continue; }
    if (!isCT(a)) return null;
    const subs = [a];
    while (t[i + 1] === 'or' && t[i + 2] && isCT(t[i + 2])) { subs.push(t[i + 2]); i += 2; }
    adj.push('subs:' + subs.join('|'));
  }
  if (extra.length && noun !== 'creature') return null;
  return { noun, adj: adj.concat(extra) };
}
const single = w => w.replace(/ves$/, 'f').replace(/ies$/, 'y').replace(/s$/, '');

/** The ability's words with the card's own name, and "this creature", written "~". */
function norm(text, def) {
  let t = String(text || '').replace(/\([^)]*\)/g, ' ').replace(/[‘’]/g, "'");
  const names = [];
  if (def && def.name) { names.push(def.name); names.push(String(def.name).split(',')[0]); if (def.frontName) names.push(def.frontName, String(def.frontName).split(',')[0]);
  }
  for (const n of [...new Set(names)].filter(Boolean).sort((a, b) => b.length - a.length)) t = t.split(n).join('~');
  // A legendary card is called by its first name ("Rasputin" for Rasputin Dreamweaver), when that word is none of its own types.
  const w1 = def && def.name && /^([A-Z][a-z]+) (?:the )?[A-Z]/.exec(String(def.name).split(',')[0]);   // (e3e415: "Hazduhr" for Hazduhr the Abbot too)
  if (w1 && def.isLegendary && !(def.subLc || []).includes(lc(w1[1]))) t = t.replace(new RegExp('\\b' + w1[1] + '\\b', 'g'), '~');
  // (e3e415 Hazduhr the Abbot: "the next X damage that would be dealt this turn to target white creature …": "this turn" after the noun)
  return lc(t).replace(/\bthis (?:creature|permanent|artifact|enchantment|land|aura|equipment|vehicle|planeswalker|token)\b/g, '~').replace(/ that would be dealt this turn to ([^.]+?) is dealt to /g, ' that would be dealt to $1 this turn is dealt to ');
}

/** Which sources: a spec, or undefined when the words are not understood. */
function readFrom(s) {
  s = String(s || '').trim().replace(/^(?:a|an|any) /, '').replace(/\bsources\b/, 'source').replace(/\bspells\b/, 'spell');
  let m;
  if (!s || s === 'source') return null;
  if (s === 'source you control') return { ctl: 'you' };
  if (s === 'source an opponent controls' || s === 'source your opponents control' || s === "source you don't control") return { ctl: 'opp' };   // (e3 Channel Harm: "you don't control")
  if (/^source of the colou?r of your choice$/.test(s)) return { colourNow: true };   // T326 (Prismatic Strands): a colour chosen as it resolves (effects.js sh.colour)
  if (s === 'source of your choice') return { chosen: true };
  if (s === 'source of your choice that shares a color with the mana spent on this activation cost') return { chosen: true, spentShare: true };   // e3 (Protective Sphere): effects.js ctx.actColours
  if (s === 'source with the chosen name') return { chosenName: true };
  if (s === 'creature of the chosen type') return { types: ['creature'], chosenType: true };   // t326 (Circle of Solace): the creature type its permanent chose (prevent.js fromFits)   // e3 (Gideon's Intervention): the name its permanent chose (prevent.js fromFits)
  if (s === 'source of your choice of the chosen color') return { chosen: true, chosenColour: true };
  if (s === 'source of the last chosen color') return { chosenColour: true };   // t326 (Chromatic Armor): the colour its permanent chose last (obj.chosenColor; prevent.js fromFits)
  if (/^source of the chosen colou?r$/.test(s)) return { chosenColour: true };   // c5 (Prismatic Ward): any source of the colour its permanent chose as it entered (prevent.js fromFits sh.obj.chosenColor)
  if (s === 'source of your choice that shares a color with the exiled card') return { chosen: true, imprintColour: true };   // T326 (Mourner's Shield): a colour of the card its imprint exiled (prevent.js fromFits)
  if ((m = new RegExp('^((?:' + COLRE + ')(?:(?:,? and/or |,? or |, |,? and )(?:' + COLRE + '))*) source( of your choice)?$').exec(s))) return Object.assign({ colours: colours(m[1]) }, m[2] ? { chosen: true } : {});
  if ((m = /^(artifact|creature|land|enchantment|instant or sorcery) source( of your choice)?$/.exec(s))) return Object.assign({ types: m[1].split(' or ') }, m[2] ? { chosen: true } : {});
  if (s === 'artifact' || s === 'artifacts') return { types: ['artifact'] };   // (e3e415 Martyrs of Korlis: "by artifacts")
  if (s === 'spell') return { spell: true };
  if (s === 'spell you control') return { spell: true, ctl: 'you' };
  if (s === 'spell that target it') return { spell: true, targetsIt: true };   // c5 (Bronze Horse): a spell aimed at the protected creature (prevent.js fits)
  if (s === 'instant or sorcery spell' || s === 'instant and sorcery spell') return { spell: true, types: ['instant', 'sorcery'] };   // (t326 Energy Storm: 'instant and sorcery spells')
  if (/^instant or sorcery spell of the chosen colou?r$/.test(s)) return { spell: true, types: ['instant', 'sorcery'], chosenColour: true };   // c5c34c (Harsh Judgment): the colour its permanent chose as it entered
  if (s === '~' || s === 'it') return { self: true };
  if (s === 'enchanted creature' || s === 'equipped creature') return { host: true };
  // T59: "target spell" / "target instant or sorcery spell" (Hallow, Shieldmage Elder, Dromoka's Command, Hidden Retreat): a spell on
  // the stack chosen as the shield is announced (effects.js OPS.prevent_damage f.spell)
  if (s === 'target spell') return { target: true, spell: true };
  if (s === 'target instant or sorcery spell') return { target: true, spell: true, types: ['instant', 'sorcery'] };
  // (T326 Old Fat Spider Can't See Me: "up to one target creature": none chosen, nothing prevented)
  if (s === 'x target creatures') return { target: true, what: 'creature', adj: [], xN: true };   // e3 (Serene Sunset): X of them, one shield each (effects.js)
  if (s === 'one or two target creatures') return { target: true, what: 'creature', adj: [], xN: true, nMax: 2 };   // e3 (Soul Parry): up to two of them, one shield each
  if (s === 'target creature you control') return { target: true, what: 'creature', adj: [], ctl: 'you' };
  if (s === 'another target creature') return { target: true, what: 'creature', adj: [], other: true };   // T326 (Falling Timber kicked): the spell's second target (e.target.object.other)   // e3 (Kry Shield): your own creature (effects.js f.ctl)
  if ((m = /^(up to one )?target (.+?)$/.exec(s))) { const tw = tgtWords(m[2]); if (tw && (tw.noun === 'creature' || tw.noun === 'permanent')) return Object.assign({ target: true, what: tw.noun, adj: tw.adj }, m[1] ? { upTo: true } : {}); return undefined; }
  if (s === 'that creature') return { that: true };
  if (s === 'that creature and each creature blocking it') return { that: true, andBlockers: true };   // c5c34c (Feint): one shield more per creature blocking it (effects.js)
  if (s === 'it and each creature it is blocking') return { that: true, andBlocked: true };   // c5c34c (Sewers of Estark): one shield more per attacker it blocks (effects.js)
  if (s === 'creature of your choice') return { chosen: true, creature: true };
  if ((m = /^creature of your choice with (shadow|flying|horsemanship)$/.exec(s))) return { chosen: true, creature: true, kw: m[1] };   // c5c34c (Circle of Protection: Shadow): chosen among those with it (effects.js fitsS, prevent.js f.kw)
  if (s === 'unblocked creature of your choice') return { chosen: true, creature: true, unblocked: true };   // e2 (Forcefield): chosen among the unblocked attackers (effects.js fitsS)
  if (s === 'creature' || s === 'creatures') return { creature: true };
  if (s === 'creatures your opponents control' || s === 'creature an opponent controls') return { creature: true, ctl: 'opp' };
  if (s === 'creatures target opponent controls') return { creature: true, tgtOpp: true };   // e3 (Encircling Fissure): that opponent's (effects.js sh.fromPl; prevent.js fromFits)
  if ((m = /^(attacking|blocking|unblocked) creatures?$/.exec(s))) return { creature: true, [m[1]]: true };
  if (s === 'creatures blocking it') return { creature: true, blocking: true };
  if ((m = /^non-?([a-z]+) creatures$/.exec(s))) return { creature: true, notSubs: [m[1]] };
  // T326: "…dealt by creatures other than target creature" (Terrifying Presence): every creature's but the target's
  if (s === 'creatures other than target creature') return { creature: true, target: true, what: 'creature', except: true };
  if ((m = /^creatures other than ([a-z]+(?: and [a-z]+)*)$/.exec(s))) return { creature: true, notSubs: m[1].split(' and ').map(single) };
  if ((m = new RegExp('^(' + COLRE + '|artifact) creatures?$').exec(s))) return COL[m[1]] ? { creature: true, colours: [COL[m[1]]] } : { creature: true, types: ['artifact'] };
  // P22b: more source qualities
  if (s === "source you don't control" || s === "sources you don't control") return { ctl: 'opp' };
  if (s === 'colorless source') return { colourless: true };
  if ((m = /^non-?([a-z]+) source$/.exec(s))) return { notSubs: [m[1]] };
  if ((m = new RegExp('^((?:' + COLRE + ') (?:sources?|creatures?)(?: and (?:' + COLRE + ') (?:sources?|creatures?))+)$').exec(s))) return Object.assign({ colours: colours(m[1]) }, /creature/.test(m[1]) ? { creature: true } : {});
  if (s === 'other creatures') return { creature: true, other: true };
  if (s === "creatures it's blocking") return { creature: true, blockedBy: 'self' };
  if (s === 'enchanted creatures') return { creature: true, enchanted: true };
  if ((m = /^(deserts|walls|dragons)$/.exec(s))) return { subs: [single(m[1])] };
  if ((m = /^(attacking )?creatures? (with|without) (flying|trample|first strike|shadow|reach)$/.exec(s))) return Object.assign({ creature: true }, m[1] ? { attacking: true } : {}, m[2] === 'with' ? { kw: m[3] } : { noKw: m[3] });
  if ((m = /^creatures with power (\w+) or less$/.exec(s)) && num(m[1]) != null) return { creature: true, powMax: num(m[1]) };
  if ((m = new RegExp('^creatures with no ' + KIND + ' counters on them$').exec(s))) return { creature: true, noCounters: m[1] };
  return undefined;
}

/** Who is protected: a spec, or undefined when the words are not understood. */
function readTo(s) {
  s = String(s || '').trim();
  let m;
  if (!s || s === 'a permanent or player' || s === 'any permanent or player') return { k: 'any' };
  if (s === 'you') return { k: 'you' };
  if (/^(?:~|this creature) and\/or you$/.test(s)) return { k: 'self_you' };   // tw a26 (Glarecaster): this creature, you, or both in one event (prevent.js toFits)
  if (s === '~' || s === 'it' || s === 'him' || s === 'her' || s === 'them') return { k: 'self' };
  if (s === 'any target' || s === 'target creature or player' || s === 'target permanent or player' || s === 'target creature, planeswalker, or player') return { k: 'target', what: 'any' };   // (trip3 Martyrdom: 'target creature, planeswalker, or player')
  if (s === 'any number of targets, divided as you choose' || s === 'any number of targets') return { k: 'divided' };
  // e3e415 (Wojek Apothecary, radiance): "target creature and each other creature that shares a color with it": the target, and as it
  // resolves each other creature on every battlefield sharing a colour with it gets a shield of its own (effects.js prevent radiance)
  if (s === 'target creature and each other creature that shares a color with it') return { k: 'target', what: 'creature', adj: [], radiance: true };
  if (s === 'target player or planeswalker') return { k: 'target', what: 'player_pw' };
  if (s === 'up to two target creatures') return { k: 'target', what: 'creature', adj: [], nMax: 2, upTo: true };   // c5 (Redeem): one shield each (effects.js t.nMax)
  // T326: "target player, planeswalker, or Sliver creature" (Cautery Sliver): a player, a planeswalker, or a creature of that subtype
  if ((m = /^target player, planeswalker, or ([a-z]+) creature$/.exec(s)) && !/^(?:attacking|blocking|tapped|untapped|legendary|token)$/.test(m[1])) return { k: 'target', what: 'player_pw', crSub: m[1] };
  if ((m = /^(another )?target (.+?)( you control| an opponent controls)?$/.exec(s))) {
    const tw = tgtWords(m[2]); if (!tw) return undefined;
    const noun = tw.noun, adj = tw.adj;
    const what = noun === 'creature' ? 'creature' : noun === 'player' || noun === 'opponent' ? 'player' : noun === 'permanent' ? 'permanent' : noun === 'planeswalker' ? 'planeswalker' : null;
    if (!what || (what !== 'creature' && what !== 'permanent' && adj.length)) return undefined;
    return Object.assign({ k: 'target', what, adj }, m[1] ? { other: true } : {}, m[3] ? { ctl: / you /.test(m[3]) ? 'you' : 'opp' } : {}, noun === 'opponent' ? { ctl: 'opp' } : {});
  }
  if (s === 'that creature' || s === 'that permanent' || s === 'that player' || s === 'that planeswalker') return { k: 'that' };
  if (s === 'enchanted creature' || s === 'equipped creature' || s === 'enchanted permanent') return { k: 'host' };
  if (s === 'those permanents' || s === 'those creatures') return { k: 'those' };   // the group an earlier effect of the ability named (read() finds it)
  if (s === 'each creature and each player') return { k: 'all_each' };   // t326 (Kitsune Palliator): one shield on every creature and every player (effects.js)
  if (s === 'players' || s === 'a player' || s === 'each player' || s === 'one or more players') return { k: 'players' };   // (e2 Ria Ivor: "one or more players")
  if (s === 'creatures' || s === 'a creature' || s === 'any creature' || s === 'each creature') return { k: 'group', ctl: 'any', types: ['creature'] };
  if ((m = new RegExp('^(artifact|snow|' + COLRE + ') creatures$').exec(s))) return Object.assign({ k: 'group', ctl: 'any', types: ['creature'] }, COL[m[1]] ? { colours: [COL[m[1]]] } : m[1] === 'artifact' ? { types: ['creature', 'artifact'] } : { supers: [m[1]] });
  if (s === 'an opponent') return { k: 'group', ctl: 'opp', you: true, types: [] };
  if (s === 'an opponent or a permanent an opponent controls') return { k: 'group', ctl: 'opp', you: true, types: ['permanent'] };
  // "you and [other] permanents you control", "you or a [creature / planeswalker / Hero] you control"
  if ((m = /^you (?:and|or|and\/or) (?:an? |each |one or more )?(other |another )?([a-z]+?)s? you control$/.exec(s))) return Object.assign({ k: 'group', ctl: 'you', you: true, other: !!m[1] }, nounSpec(m[2]));
  // "[other] [attacking] creatures you control", "another Dinosaur you control", "creature tokens you control", "a Cleric creature you control"
  if ((m = /^(?:an? |each )?(other |another )?(attacking |blocking |nontoken )?(?:(artifact|[a-z]+) )?([a-z]+?)s?( tokens?)? you control$/.exec(s))) {
    if (m[4] === 'token' && !m[5]) { m[4] = m[3] || 'permanent'; m[3] = undefined; m[5] = ' token'; }
    const sp = nounSpec(m[4]); if (!sp) return undefined;
    const out = Object.assign({ k: 'group', ctl: 'you', other: !!m[1] }, sp);
    if (m[2]) out[m[2].trim()] = true;
    if (m[5]) out.token = true;
    if (m[3]) { if (m[3] === 'artifact') out.types = out.types.concat(['artifact']); else if (COL[m[3]]) out.colours = [COL[m[3]]]; else if (sp.types.includes('creature') && !sp.subs) out.subs = [m[3]]; else return undefined; }
    return out;
  }
  return undefined;
}
function nounSpec(n) {
  if (n === 'creature' || n === 'permanent' || n === 'planeswalker' || n === 'artifact' || n === 'land' || n === 'enchantment') return { types: [n] };
  if (/^[a-z]+$/.test(n) && !/^(source|spell|player|target|that|this|the|damage|turn)$/.test(n)) return { types: ['permanent'], subs: [n] };
  return null;
}
function readRedirect(s) {
  s = String(s || '').trim();
  if (s === '~' || s === 'it') return 'self';
  if (s === 'enchanted creature' || s === 'equipped creature') return 'host';
  if (s === 'you') return 'you';
  if (s === "that source's controller" || s === "the source's controller") return 'source_ctl';
  if (s === 'its controller' || s === "that creature's controller") return 'host_ctl';
  if (s === 'its owner') return 'host_owner';   // e3e415 (Personal Incarnation): the protected creature's owner (prevent.js)
  if (/^target creature(?: you control)?$/.test(s)) return 'target';
  if (s === "target creature of an opponent's choice") return 'target';   // e3e415 (Nova Pentacle): an opponent picks it (rd.redirectOppPick, effects.js)
  if (s === 'target attacking creature') return 'target';   // c5c34c (Turn the Tables): the target's qualifier is on the effect's own target (e.target)
  if (s === 'another target creature') return 'target';
  if (s === 'itself') return 'source';   // c5c34c (Shield Dancer: "that creature deals that damage to itself instead"): back to the source (prevent.js)   // e3 (Carom): not the protected one (rd.redirectOther; effects.js)
  if (s === 'the chosen permanent' || s === 'that creature' || s === 'the chosen creature') return 'chosen';
  return undefined;
}
const KIND = "([+-]\\d+\\/[+-]\\d+|[a-z]+)";
/** What follows the prevention ("Remove a +1/+1 counter from ~", "Put a +1/+1 counter on that creature for each 1 damage prevented this way"). */
function readThen(r) {
  r = String(r || '').trim().replace(/^[.,]\s*/, '').replace(/^and /, '').replace(/^then /, '').replace(/\.$/, '').trim();
  let m;
  if (!r) return null;
  if ((m = new RegExp('^remove an? ' + KIND + ' counter from (?:~|it|him|her)$').exec(r))) return { k: 'remove_counter', kind: m[1], n: 1 };
  if ((m = new RegExp('^remove that many ' + KIND + ' counters from (?:~|it|him|her)$').exec(r))) return { k: 'remove_counter', kind: m[1], n: 'that' };
  // e2 (Bloatfly Swarm): "remove that many +1/+1 counters from it, then give each player a rad counter for each +1/+1 counter removed this way"
  if ((m = new RegExp('^remove that many ' + KIND + ' counters from (?:~|it|him|her),? then give each player a rad counter for each ' + KIND + ' counter removed this way$').exec(r)) && m[1] === m[2]) return { k: 'remove_counter', kind: m[1], n: 'that', radEach: true };
  if ((m = new RegExp('^put an? ' + KIND + ' counter on (~|it|him|her|that creature) for each 1 damage prevented this way$').exec(r))) return { k: 'put_counter', kind: m[1], n: 'that', on: m[2] === 'that creature' ? 'that' : 'self' };
  // t326 (Scars of the Veteran): "If it's a creature, put a +0/+1 counter on it for each 1 damage prevented this way at the beginning of the next end step" (prevent.js rider: summed, put then)
  if ((m = new RegExp('^if it\'?s a creature, put an? ' + KIND + ' counter on it for each 1 damage prevented this way at the beginning of the next end step$').exec(r))) return { k: 'put_counter', kind: m[1], n: 'that', on: 'that', later: 'end', ifCreature: true };
  // T326 (Test of Faith): "For each 1 damage prevented this way, put a +1/+1 counter on that creature": the same, the count first
  if ((m = new RegExp('^for each 1 damage prevented this way, put an? ' + KIND + ' counter on (~|it|him|her|that creature)$').exec(r))) return { k: 'put_counter', kind: m[1], n: 'that', on: m[2] === 'that creature' ? 'that' : 'self' };
  if ((m = new RegExp('^put that many ' + KIND + ' counters on (~|it|him|her|that creature)$').exec(r))) return { k: 'put_counter', kind: m[1], n: 'that', on: m[2] === 'that creature' ? 'that' : 'self' };
  if ((m = new RegExp('^put an? ' + KIND + ' counter on (~|it|him|her)$').exec(r))) return { k: 'put_counter', kind: m[1], n: 1, on: 'self' };
  if (/^you gain life equal to the damage prevented this way$/.test(r) || /^you gain that much life$/.test(r)) return { k: 'gain_life' };
  // e3e415 (Shadowbane): "If damage from a black source is prevented this way, you gain that much life": only from a source of that colour
  { const cm = /^if damage from an? (white|blue|black|red|green) source is prevented this way, you gain that much life$/.exec(r); if (cm) return { k: 'gain_life', srcColour: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[cm[1]] }; }
  if (/^the source's controller draws cards equal to the damage prevented this way$/.test(r)) return { k: 'draw', who: 'source_ctl' };
  if (/^that creature's owner shuffles it into their library$/.test(r)) return { k: 'shuffle_that', n: 1 };
  // trip3 (Khârn the Betrayer): "If damage would be dealt to ~, prevent that damage and an opponent of your choice gains control of it"
  // (prevent.js rider: the permanent the damage would be dealt to, to an opponent its controller chooses; the data's gain_control is this)
  if (/^an opponent of your choice gains control of (?:it|~)$/.test(r)) return { k: 'give_chosen_opp' };   // e2 (Weeping Angel): the creature the damage would be dealt to (prevent.js rider)
  if (/^mill twice that many cards$/.test(r)) return { k: 'mill', who: 'you', mult: 2 };
  if (/^each opponent mills that many cards$/.test(r)) return { k: 'mill', who: 'each_opponent', mult: 1 };
  // T326 (Immortal Coil): "Exile a card from your graveyard for each 1 damage prevented this way" (prevent.js rider: as many as it has)
  if (/^exile a card from your graveyard for each 1 damage prevented this way$/.test(r)) return { k: 'exile_gy' };
  // c5c34c (Temper, Brace for Impact): "For each 1 damage prevented this way, put a +1/+1 counter on that creature": the shielded creature, as
  // the damage is prevented (prevent.js rider; the data's put_counter is the shield's, rdBy)
  if (/^for each 1 damage prevented this way, put a \+1\/\+1 counter on that creature$/.test(r)) return { k: 'counters_on', kind: '+1/+1' };
  if (/^exile that many cards from the top of your library$/.test(r) || /^exile cards from the top of your library equal to the damage prevented this way$/.test(r)) return { k: 'exile_top' };
  if (/^if damage is prevented this way, ~ deals that much damage to that source's controller$/.test(r)) return { k: 'damage', who: 'source_ctl' };
  // T326 (Honorable Passage): "If damage from a red source is prevented this way, ~ deals that much damage to the source's controller": the same,
  // only for a source of that colour (prevent.js rider srcColour)
  { const cm = /^if damage from an? (white|blue|black|red|green) source is prevented this way, ~ deals that much damage to (?:that|the) source's controller$/.exec(r); if (cm) return { k: 'damage', who: 'source_ctl', srcColour: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[cm[1]] }; }
  // t326 (Samite Ministration): "Whenever damage from a black or red source is prevented this way this turn, you gain that much life.": the
  // gain, only for a source of one of those colours (prevent.js rider srcColours)
  { const C = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }, gm = /^whenever damage from an? (white|blue|black|red|green) or (white|blue|black|red|green) source is prevented this way this turn, you gain that much life$/.exec(r); if (gm) return { k: 'gain_life', srcColours: [C[gm[1]], C[gm[2]]] }; }
  if (/^if damage is prevented this way, you may have ~ deal that much damage to target creature$/.test(r)) return { k: 'damage', who: 'tgt_creature', may: true };   // e3 (Channel Harm: prevent.js rider, a creature chosen each time)
  // T326 (New Way Forward): "When damage is prevented this way, ~ deals that much damage to that source's controller and you draw that
  // many cards": a reflexive trigger (603.12) of the two; the data's damage and draw effects under that condition are this rider's
  if (/^when damage is prevented this way, ~ deals that much damage to that source's controller and you draw that many cards$/.test(r)) return { k: 'damage', who: 'source_ctl', draw: true, reflex: true };
  // T115: "For each 1 damage prevented this way, create a 2/1 … creature token with flying" (Inkshield): the ability's own
  // create_token effect, that many tokens, made as the damage is prevented (prevent.js rider; not a trigger)
  if (/^for each 1 damage prevented this way, create an? [^.]*\btokens?\b[^.]*$/.test(r)) return { k: 'create_token', n: 'that' };
  // e3 (Hostility): "Create a 3/1 red Elemental Shaman creature token with haste for each 1 damage prevented this way": the same, the count last
  if (/^create an? [^.]*\btoken\b[^.]* for each 1 damage prevented this way$/.test(r)) return { k: 'create_token', n: 'that' };
  if (/^if damage is prevented this way, create that many [^.]*\btokens\b.*$/.test(r)) return { k: 'create_token', n: 'that' };   // e2 (Ria Ivor): the same, its words
  // T103: "When damage is prevented this way, ~ deals that much damage to any [other] target" (Phyrexian Vindicator): a
  // reflexive trigger (603.12), its target chosen as it goes on the stack (prevent.js rider queues it)
  if ((m = /^when damage is prevented this way, ~ deals that much damage to any (other )?target$/.exec(r))) return { k: 'reflex_damage', other: !!m[1] };
  // T326 (Acolyte's Reward): "If damage is prevented this way, ~ deals that much damage to any target": the spell's second
  // target, chosen as it is cast (effects.js prevent_damage sh.aimTo; prevent.js rider)
  if (/^if damage is prevented this way, ~ deals that much damage to any target$/.test(r)) return { k: 'damage_aim' };
  if (/^if damage is prevented this way, (?:~|this creature) deals that much damage to target player or planeswalker$/.test(r)) return { k: 'damage_aim', pp: true };   // c5 (Vengeful Archon: a player or planeswalker)
  // T326 (Judgment of Alexander): "Whenever damage from a creature is prevented this way, each commander creature you control deals damage
  // equal to its power to that creature": a reflexive trigger (603.12) each time, for a creature source only (prevent.js rider)
  if (/^whenever damage from a creature is prevented this way, each commander creature you control deals damage equal to its power to that creature$/.test(r)) return { k: 'cmd_strike', reflex: true };
  return undefined;
}
const AMT = /^(?:that damage|(\w+) of that damage|all but (\w+) of that damage|half that damage, rounded (up|down))$/;
function readAmount(s) {
  const m = AMT.exec(String(s || '').trim());
  if (!m) return undefined;
  if (m[1]) { const n = num(m[1]); return n == null ? (m[1] === 'x' ? 'x' : undefined) : n; }
  if (m[2]) { const n = num(m[2]); return n == null ? undefined : { allBut: n }; }
  if (m[3]) return m[3] === 'up' ? 'half_up' : 'half_down';
  return 'all';
}

/**
 * Read one sentence (and what follows it in the ability) into fields, or null when it is not understood. `s` is normalised
 * (norm), `rest` the ability's later sentences.
 */
function readSentence(s0, rest) {
  let s = s0.replace(/\.$/, '').trim();
  // e2 (Suppressor Skyguard): "prevent all combat damage that would be dealt to you this combat" in an attack trigger: the turn's
  // shield (this combat's damage is the turn's combat damage but for an extra combat, which is rare)
  if (/^prevent all combat damage that would be dealt to you this combat$/.test(s)) s = s.replace(/ this combat$/, ' this turn');
  // e3 (Plated Pegasus): "prevent 1 damage that spell would deal to that permanent or player": the same as "prevent 1 of that damage"
  s = s.replace(/^(if a spell would deal damage to a permanent or player, prevent (\w+)) damage that spell would deal to that permanent or player$/, '$1 of that damage');
  /* c5c34c (Cloak of Confusion): "you may have it assign no combat damage this turn": the trigger's creature assigns none (the may is
     the effect's own, read/may.js; "If you do" follows) */
  s = s.replace(/^you may have it assign no combat damage this turn$/, 'it assigns no combat damage this turn');
  /* c5c34c (Farrel's Mantle): "the attacking creature assigns no combat damage this turn" in an attack trigger: the trigger's creature, as "it" */
  s = s.replace(/^the attacking creature assigns no combat damage this turn$/, 'it assigns no combat damage this turn');
  const out = { amount: 'all', pool: false, once: false, combat: null, to: { k: 'any' }, from: null, both: false, redirect: null, then: null, cond: null, dur: 'static' };
  let m;
  const turn = /\bthis turn\b/.test(s) || /^until end of turn, /.test(s);
  if (turn) { out.dur = 'turn'; s = s.replace(/^until end of turn, /, '').replace(/ this turn\b/g, '').trim(); }
  if (/^until your next turn, /.test(s)) { out.dur = 'next'; s = s.replace(/^until your next turn, /, ''); }
  // T326 (Old Fat Spider Can't See Me): "… for as long as this Saga remains on the battlefield": a shield while its source stays (prevent.js, F.whileFn src_bf)
  { const SB = / for as long as (?:this (?:saga|creature|artifact|enchantment|permanent)|~) remains on the battlefield$/; if (SB.test(s)) { out.dur = 'src_bf'; s = s.replace(SB, ''); } }
  // e2 (Ria Ivor): "the next time … would deal combat damage … this combat": a once shield that ends with the turn's combat (the
  // turn, here: it is used up by that combat's damage event, and a later combat this turn is rare)
  if (/^the next time .+ would deal combat damage .*\bthis combat, /.test(s)) { out.dur = 'turn'; s = s.replace(/ this combat\b/, ''); }
  // T326 (Shield of the Avatar): "…, prevent X of that damage, where X is the number of creatures you control": X counted as the
  // damage would be dealt (prevent.js takes: amount { count })
  let xCount = null;
  // (T326, Battletide Alchemist: "… you may prevent X of that damage, where X is the number of Clerics you control": the creatures
  // of that subtype, count 'sub:cleric'; "you may": the shield's controller chooses each time, rd.may)
  { const xm = /^(if .+?, (?:you may )?prevent x of that damage), where x is the number of (creatures|[a-z]+s) you control$/.exec(s); if (xm) { xCount = xm[2] === 'creatures' ? 'creature' : 'sub:' + xm[2].replace(/s$/, ''); s = xm[1]; } }
  /* c5c34c (Rock Hydra): "for each 1 damage that would be dealt to ~, if it has a +1/+1 counter on it, remove a +1/+1 counter from it and
     prevent that 1 damage": one point prevented per counter it has, that many counters removed (prevent.js count 'counter:+1/+1', then n 'that') */
  { const rh = new RegExp('^for each 1 damage that would be dealt to ~, if it has an? ' + KIND + ' counter on it, remove an? ([+-]\\d+\\/[+-]\\d+|[a-z]+) counter from it and prevent that 1 damage$').exec(s);
    if (rh && rh[1] === rh[2]) { xCount = 'counter:' + rh[1]; s = 'if damage would be dealt to ~, prevent x of that damage and remove that many ' + rh[1] + ' counters from it'; } }
  // e3 (Cover of Winter): "…, prevent X of that damage, where X is the number of age counters on ~": the source's counters (prevent.js count 'counter:<kind>')
  { const xm = /^(if .+?, prevent x of that damage), where x is the number of ([a-z]+) counters on ~$/.exec(s); if (xm) { xCount = 'counter:' + xm[2]; s = xm[1]; } }
  // T326 (Plated Pegasus): "if a spell would deal damage to a permanent or player, prevent 1 damage that spell would deal to that permanent
  // or player": the same as "… prevent 1 of that damage" (each recipient's damage from the spell, one less)
  s = s.replace(/^(if a spell would deal damage to a permanent or player), prevent (\w+) damage that spell would deal to that permanent or player$/, '$1, prevent $2 of that damage');
  // e3 (Sunfire Balm's cycling trigger): "you may prevent the next 1 damage that would be dealt to any target this turn": the shield, taken (the AI always wants it)
  if (/^you may prevent the next \w+ damage that would be dealt to /.test(s)) { out.may = true; s = s.slice('you may '.length); }
  if (/^if [^,]+ would deal damage to a player, you may prevent x of that damage$/.test(s) && xCount) { out.may = true; s = s.replace(', you may prevent ', ', prevent '); }
  // c5 (Armament of Nyx: "Enchanted creature has double strike as long as it's an enchantment. Otherwise, prevent all damage that
  // would be dealt by enchanted creature."): the prevention holds while the host is not an enchantment (prevent.js condOk)
  if (/^otherwise, prevent all damage that would be dealt by enchanted creature$/.test(s)) { out.cond = 'host_not_ench'; s = s.slice('otherwise, '.length); }
  const cm = /^as long as ~ is untapped, /.exec(s) || /^as long as you'?re the monarch, /.exec(s) || /^as long as you have a full party, /.exec(s) || /^during your turn, /.exec(s) || new RegExp('^as long as ~ has an? ' + KIND + ' counter on it, ').exec(s) || /^as long as you control a permanent of each color, /.exec(s) || /^as long as an artifact creature you control is attacking, /.exec(s) || /^as long as you control another creature, /.exec(s);
  // (c5, Bronze Horse: "as long as you control another creature": prevent.js condOk 'another_creature')
  // (T326, Spirit of Resistance: "as long as you control a permanent of each color": prevent.js condOk 'each_colour')
  if (cm) { out.cond = /another creature/.test(cm[0]) ? 'another_creature' : /each color/.test(cm[0]) ? 'each_colour' : /artifact creature you control is attacking/.test(cm[0]) ? 'artcre_attacking' : /untapped/.test(cm[0]) ? 'untapped' : /monarch/.test(cm[0]) ? 'monarch' : /full party/.test(cm[0]) ? 'party' : /^during your turn/.test(cm[0]) ? 'your_turn' : 'counter:' + cm[1]; s = s.slice(cm[0].length); }
  else if (/ during your turn$/.test(s)) { out.cond = 'your_turn'; s = s.replace(/ during your turn$/, ''); }   // T215: the same at the end (Gideon Blackblade)
  const comb = w => (w ? (/noncombat/.test(w) ? false : true) : null);
  const fail = () => null;
  const setTo = w => { const t = readTo(w); if (t === undefined) return false; out.to = t; return true; };
  const setFrom = w => { const f = readFrom(w); if (f === undefined) return false; out.from = f; return true; };
  const tail = w => { const t = readThen((w || '') + (rest ? ' ' + rest : '')); if (t === undefined) return false; out.then = t; return true; };
  const noTail = () => !rest || !/\bprevented this way\b|\bwhen damage is prevented\b|\bif damage is prevented\b/.test(rest);
  // P22b: a whole-damage prevention followed by a sentence about the damage prevented this way (Chant of Vitu-Ghazi, Bone Mask)
  const restThen = () => { if (noTail()) return out;
    // T326: "If damage from a creature source is prevented this way, ~ deals that much damage to that creature. If damage from a
    // noncreature source is prevented this way, ~ deals that much damage to the source's controller." (Comeuppance): k 'reflect'
    if (/^if damage from a creature source is prevented this way, ~ deals that much damage to that creature\. if damage from a noncreature source is prevented this way, ~ deals that much damage to (?:the|that) source's controller\.?$/.test(rest.trim())) { out.then = { k: 'reflect' }; return out; }
    const ss = rest.split(/(?<=\.)\s+/); if (ss.length !== 1) return null; const t = readThen(ss[0]); if (!t) return null; out.then = t; return out; };

  // ── life can't go below N ──
  if ((m = /^(?:if you control a creature, |as long as you have (\w+) or more life, )?damage that would reduce your life total to less than (\w+) reduces it to \2 instead$/.exec(s))) {
    return { form: 'floor', floor: num(m[2]), cond: /^if you control a creature/.test(s) ? 'creature' : m[1] ? 'life>=' + num(m[1]) : null, dur: out.dur };
  }
  // ── "assigns no combat damage this turn" ──
  if ((m = /^(~|target creature|that creature|it) assigns no combat damage$/.exec(s))) { out.combat = true; out.noAssign = true; out.from = m[1] === '~' ? { self: true } : m[1] === 'target creature' ? { target: true } : { that: true }; return noTail() ? out : null; }

  // ── redirection (614.9) ──
  if ((m = /^all (combat |noncombat )?damage that would be dealt to (.+?)(?: by (.+?))? is dealt to (.+?) instead$/.exec(s))) {
    out.combat = comb(m[1]); out.redirect = readRedirect(m[4]); if (/ you control$/.test(m[4])) out.redirectYou = true;
    if (m[4] === 'target attacking creature') out.redirectAttacking = true;   // c5c34c (Turn the Tables): effects.js picks among attackers only
    if (!out.redirect || !setTo(m[2]) || !setFrom(m[3] || '')) return fail();
    // T326: "… by target unblocked creature is dealt to its controller instead" (Mirror Strike): "its" is that source's
    if (out.redirect === 'host_ctl' && m[4] === 'its controller' && out.from && out.from.target) out.redirect = 'source_ctl';
    if (m[4] === 'another target creature') out.redirectOther = true;   // T326 (Kor Chant): not the protected one, as Carom
    return noTail() ? out : null;
  }
  // T326 (Blood of the Martyr): "if damage would be dealt to any creature, you may have that damage dealt to you instead" (the shield's
  // maker chooses for each damage event: prevent.js rd.may on a redirect)
  if ((m = /^if damage would be dealt to (any creature|a creature you control), you may have that damage dealt to (you) instead$/.exec(s))) {
    out.redirect = 'you'; out.may = true;
    if (!setTo(m[1] === 'any creature' ? 'creatures' : 'creatures you control')) return fail();
    return noTail() ? out : null;
  }
  // c5c34c (Shining Shoal): "The next X damage that a source of your choice would deal to you and/or creatures you control this turn is
  // dealt to any target instead": a pool shield from one chosen source, sent to a player or creature chosen as it resolves (effects.js redirectAny)
  if ((m = /^the next (\w+) damage that (a source of your choice) would deal to (.+?) is dealt to any target instead$/.exec(s))) {
    out.pool = true; out.amount = num(m[1]) != null ? num(m[1]) : m[1] === 'x' ? 'x' : undefined; out.redirect = 'target'; out.redirectAny = true;
    if (out.amount === undefined || !setFrom(m[2]) || !setTo(m[3])) return fail();
    return noTail() ? out : null;
  }
  // e3e415 (Mirrorwood Treefolk): "The next time damage would be dealt to this creature this turn, that damage is dealt to any target
  // instead": one damage event (once), sent where Shining Shoal's goes (effects.js redirectAny)
  if ((m = /^the next time damage would be dealt to (.+?), that damage is dealt to any target instead$/.exec(s))) {
    out.once = true; out.redirect = 'target'; out.redirectAny = true;
    if (!setTo(m[1])) return fail();
    return noTail() ? out : null;
  }
  if ((m = /^the next (\w+) damage that would be dealt to (.+?) is dealt to (.+?) instead$/.exec(s))) {
    out.pool = true; out.amount = num(m[1]) != null ? num(m[1]) : m[1] === 'x' ? 'x' : undefined; out.redirect = readRedirect(m[3]); if (/ you control$/.test(m[3])) out.redirectYou = true;
    // c5c34c (Zhalfirin Crusader): "… dealt to this creature this turn is dealt to any target instead": as Shining Shoal's (effects.js redirectAny)
    if (m[3] === 'any target' && out.dur === 'turn') { out.redirect = 'target'; out.redirectAny = true; }
    if (m[3] === 'another target creature') out.redirectOther = true;
    if (out.amount === undefined || !out.redirect || !setTo(m[2])) return fail();
    return noTail() ? out : null;
  }
  if ((m = /^the next time (.+?) would deal (combat |noncombat )?damage(?: to (.+?))?, (?:that damage is dealt to|it deals that damage to|that source deals that damage to|that creature deals that damage to|that spell deals that damage to) (.+?) instead$/.exec(s))) {
    out.once = true; out.combat = comb(m[2]); out.redirect = readRedirect(m[4]); if (/ you control$/.test(m[4])) out.redirectYou = true;
    if (/ of an opponent'?s choice$/.test(m[4])) out.redirectOppPick = true;
    if (!out.redirect || !setFrom(m[1]) || !setTo(m[3] || '')) return fail();
    // e3 (Aegis of Honor): "… that spell deals that damage to its controller instead": "its" is the spell's
    if (out.redirect === 'host_ctl' && m[4] === 'its controller' && out.from && out.from.spell) out.redirect = 'source_ctl';
    return noTail() ? out : null;
  }
  if ((m = /^if (.+?) would deal (combat |noncombat )?damage to (.+?), (?:it|that source|that spell) deals that damage to (.+?) instead$/.exec(s))) {
    out.combat = comb(m[2]); out.redirect = readRedirect(m[4]); if (/ you control$/.test(m[4])) out.redirectYou = true;
    if (!out.redirect || !setFrom(m[1]) || !setTo(m[3])) return fail();
    if (out.redirect === 'host_ctl' && m[4] === 'its controller' && out.from && out.from.spell) out.redirect = 'source_ctl';   // c5c34c (Harsh Judgment): "its" is the spell's, as Aegis of Honor's
    return noTail() ? out : null;
  }

  // ── a standing "if … would deal damage to …, prevent …" ──
  if ((m = /^if (.+?) would deal (combat |noncombat )?(?:(\w+) or less )?damage to (.+?), prevent ([^.]*?damage(?:, rounded (?:up|down))?)((?: and |\. |, ).+)?$/.exec(s))) {
    out.combat = comb(m[2]); out.amount = readAmount(m[5]);
    if (out.amount === 'x') { if (!xCount) return fail(); out.amount = { count: xCount }; }
    if (m[3]) { out.atMost = num(m[3]); if (out.atMost == null) return fail(); }
    if (out.amount === undefined || !setFrom(m[1]) || !setTo(m[4]) || !tail(m[6])) return fail();
    return out;
  }
  if ((m = /^if (combat |noncombat )?damage would be dealt to (.+?)( while (?:it|he|she) has an? ([+-]\d+\/[+-]\d+|[a-z]+) counter on (?:it|him|her)| while you'?re the monarch)?(?: by (.+?))?, prevent ([^.]*?damage(?:, rounded (?:up|down))?)((?: and |\. |, ).+)?$/.exec(s))
    || (m = /^if ()(~|equipped creature|enchanted creature) would be dealt damage()()(), prevent ([^.]*?damage)((?: and |\. |, ).+)?$/.exec(s))) {
    out.combat = comb(m[1]); out.amount = readAmount(m[6]);
    if (out.amount === 'x') { if (!xCount) return fail(); out.amount = { count: xCount }; }   // (c5c34c Rock Hydra: its counters)
    if (m[3]) out.cond = /monarch/.test(m[3]) ? 'monarch' : 'counter:' + m[4];   // (T326 Jared Carthalion: "while you're the monarch")
    if (out.amount === undefined || !setTo(m[2]) || !setFrom(m[5] || '') || !tail(m[7])) return fail();
    // T316: "If equipped creature would be dealt damage, prevent that damage and put that many +1/+1 counters on it" (Panther
    // Habit): "it" is the creature the damage would be dealt to (the host), not the Equipment
    if (out.to && out.to.k === 'host' && out.then && out.then.k === 'put_counter' && out.then.on === 'self') { if (!/ on it$/.test(String(m[7] || '').replace(/\.$/, '').trim())) return fail(); out.then.on = 'that'; }
    return out;
  }

  // ── "Prevent all [combat] damage that would be dealt [to …] [and dealt by … / by …]" ──
  // e3 (Inspire Awe): "Prevent all combat damage that would be dealt this turn except combat damage that would be dealt by enchanted
  // creatures and enchantment creatures": every source but those (from.notEnchCr; prevent.js fromFits)
  // c5c34c (Well-Laid Plans): "Prevent all damage that would be dealt to a creature by another creature if they share a color.": a creature
  // source and a creature recipient that share a colour, as the damage is dealt (prevent.js from.shareColour)
  if (/^prevent all damage that would be dealt to a creature by another creature if they share a colou?r$/.test(s)) { out.to = { k: 'group', types: ['creature'] }; out.from = { creature: true, shareColour: true, notSelf: true }; return out; }
  if (/^prevent all combat damage that would be dealt except combat damage that would be dealt by enchanted creatures and enchantment creatures$/.test(s)) { out.combat = true; out.from = { notEnchCr: true }; return restThen(); }
  // c5c34c (Sewers of Estark): "[if it's blocking, ]prevent all combat damage that would be dealt this combat by it and each creature it's
  // blocking": the turn's shield on the target and each attacker it blocks (the condition is the branch's)
  if ((m = /^(?:if it'?s blocking, )?(prevent all combat damage that would be dealt) this combat by it and each creature it'?s blocking$/.exec(s))) { out.dur = 'turn'; s = m[1] + ' by it and each creature it is blocking'; }
  if ((m = /^prevent all (combat |noncombat )?damage that would be dealt(?: (to and dealt by|to|by) (.+?))?(?: by (.+))?$/.exec(s))) {
    out.combat = comb(m[1]);
    if (m[2] === 'to and dealt by') { out.both = true; if (!setTo(m[3])) return fail(); }
    else if (m[2] === 'by') { if (m[4] || !setFrom(m[3])) return fail(); }
    else if (m[2] === 'to') { if (!setTo(m[3]) || !setFrom(m[4] || '')) return fail(); }
    return restThen();
  }
  // "Prevent all [combat] damage target creature would deal this turn", "…a source of your choice would deal [to you]",
  // "…that black and/or red sources would deal to creatures you control"
  // e3 (Kry Shield): "prevent all damage that would be dealt [this turn] by target creature you control": the same as "… target creature you control would deal"
  s = s.replace(/^prevent all (combat |noncombat )?damage that would be dealt (?:this turn )?by (target .+?)(?: this turn)?(\.?)$/, 'prevent all $1damage $2 would deal$3');
  if ((m = /^prevent all (combat |noncombat )?damage (?:that )?(.+?) would deal(?: to (.+))?$/.exec(s))) {
    out.combat = comb(m[1]);
    if (!setFrom(m[2]) || !setTo(m[3] || '')) return fail();
    return restThen();
  }
  // ── "Prevent the next N damage that would be dealt to …" ──
  // T326 (Acolyte's Reward): "…, where X is your devotion to white": X is the data's amount (e.n), read as it resolves
  if (/^prevent the next x /.test(s)) s = s.replace(/, where x is [^,]+$/, '');
  if ((m = /^prevent the next (\w+) (?:(combat |noncombat ))?damage that would be dealt to (.+?)(?: by (.+))?$/.exec(s)) || (m = /^prevent the next (\w+) (?:(combat |noncombat ))?damage that would be dealt()()$/.exec(s))) {
    m = [m[0], m[1], m[3], m[4]]; out.combat = comb(/^prevent the next \w+ (combat |noncombat )/.exec(s) && /^prevent the next \w+ (combat |noncombat )/.exec(s)[1]);
    out.pool = true; out.amount = num(m[1]) != null ? num(m[1]) : m[1] === 'x' ? 'x' : undefined;
    if (out.amount === undefined || !setTo(m[2]) || !setFrom(m[3] || '')) return fail();
    if (rest && /\bprevented this way\b/.test(rest)) { const t = readThen(rest.split(/(?<=\.)\s+/).find(x => /prevented this way/.test(x))); if (!t) return fail(); out.then = t; }
    return out;
  }
  // T326: "Prevent the next 1 damage that would be dealt by this artifact this turn" (Barbed Wire): a pool on what that source deals
  if ((m = /^prevent the next (\w+) damage that would be dealt by (.+)$/.exec(s))) {
    out.pool = true; out.amount = num(m[1]) != null ? num(m[1]) : m[1] === 'x' ? 'x' : undefined;
    if (out.amount === undefined || !setFrom(m[2]) || !setTo('')) return fail();
    return noTail() ? out : null;
  }
  if ((m = /^prevent the next (\w+) damage (?:that )?(.+?) would deal(?: to (.+))?$/.exec(s))) {
    out.pool = true; out.amount = num(m[1]) != null ? num(m[1]) : m[1] === 'x' ? 'x' : undefined;
    if (out.amount === undefined || !setFrom(m[2]) || !setTo(m[3] || '')) return fail();
    // c5c34c (Refraction Trap): "… If damage is prevented this way, ~ deals that much damage to any target.": as the "dealt to" form above
    if (rest && /\bprevented this way\b/.test(rest)) { const t = readThen(rest.split(/(?<=\.)\s+/).find(x => /prevented this way/.test(x))); if (!t) return fail(); out.then = t; return out; }
    return noTail() ? out : null;
  }
  // ── "The next time … would deal damage [to …] this turn, prevent that damage" ──
  if ((m = /^the next time (.+?) would deal (combat |noncombat )?damage(?: to (.+?))?, prevent ([^.]*?damage(?:, rounded (?:up|down))?)((?: and |\. |, ).+)?$/.exec(s))) {   // (e2 Dark Sphere: "half that damage, rounded down")
    out.once = true; out.combat = comb(m[2]); out.amount = readAmount(m[4]);
    if (out.amount === undefined || !setFrom(m[1]) || !setTo(m[3] || '') || !tail(m[5])) return fail();
    return out;
  }
  return null;
}

/** The ability's sentences (normalised), without its cost or trigger head. */
function sentencesOf(at, def) {
  const body = norm(at, def).replace(/"[^"]*"/g, q => q.replace(/\./g, ';'));
  return body.split(/(?<=\.)\s+|\s*•\s*|\n/).map(x => x.trim()).filter(Boolean).map(x => x
    .replace(/^[^:"]*?:\s+/, m => (/[{}]|^[+−-]?\d|\b(?:sacrifice|discard|pay|tap|untap|exile|remove|return|put|reveal)\b/.test(m) ? '' : m))
    .replace(MN.HEAD, MN.cut).replace(/^[ivx]+(?:, [ivx]+)+ — /, '')   // T221: a Saga's chapters "I, II — " (Summon: Alexander)
    .replace(/^(?:when(?! damage is prevented this way\b)|whenever(?! damage from a creature is prevented this way\b)(?! damage from an? [a-z]+ or [a-z]+ source is prevented this way this turn\b)|at the beginning of|at end of)\b[^,]*, (?:if [^,]*, )?/, '')   // (T103: a reflexive "when damage is prevented this way" is the shield's own rider; T326 Judgment of Alexander: "whenever damage from a creature is prevented this way" too)
    .trim()).filter(Boolean);
}

function read(e, a, def) {
  if (!e || e.op !== 'prevent_damage') return null;
  const key = lc(e.text) + '|' + lc(a && a.text).length + '|' + ((def && def.name) || '');
  if (e.rd && e.rd.key === key) return e.rd;
  // e3e415 (Heroism): "For each attacking red creature, prevent all combat damage that would be dealt by that creature this turn unless its
  // controller pays {2}{R}.": as it resolves, each such attacker's controller may pay; for each one not paid for, a shield on that
  // creature's combat damage this turn (effects.js prevent eachUnless; Table#payTax cost)
  { const hm = /^for each attacking (white|blue|black|red|green) creature, prevent all combat damage that would be dealt by that creature this turn unless its controller pays ((?:\{[0-9wubrgc]\})+)\.?$/.exec((lc(e.text).trim() || (a && a.kind === 'activated' ? lc(a.text).replace(/^[^:]*: /, '') : '')).trim());
    if (hm) { const r = readSentence('prevent all combat damage that would be dealt by target creature this turn', '');
      if (r && !r.unread) { const c = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[hm[1]], cost = { generic: 0, pips: [] };
        for (const x of hm[2].match(/\{([^}]+)\}/g)) { const v = x.slice(1, -1).toUpperCase(); if (/^\d+$/.test(v)) cost.generic += +v; else cost.pips.push(v); }
        const rd = { form: 'shield', eachUnless: { colour: c, cost, says: hm[2] }, each: r, condRead: true, key, to: { k: 'any' }, from: null };
        Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; } } }
  // e3e415 (Silhouette): "Choose target creature. If a spell or ability that targets that creature would cause a source to deal damage to
  // that creature this turn, prevent that damage.": a shield on the target this turn, only for damage from a spell or ability aimed at it
  // (prevent.js from.targetsIt with orAbility: the resolving or stacked item whose targets hold the creature)
  if (/^choose target creature\. if a spell or ability that targets that creature would cause a source to deal damage to that creature this turn, prevent that damage\.?$/.test(lc(a && a.text).trim()) && e.target && e.target.object && (e.target.object.types || []).includes('creature')) {
    const r = readSentence('prevent all damage that would be dealt to target creature this turn', '');
    if (r && !r.unread) { if (!r.form) r.form = 'shield'; r.from = { targetsIt: true, orAbility: true }; r.condRead = true; r.key = key; Object.defineProperty(e, 'rd', { value: r, enumerable: false, writable: true, configurable: true }); return r; } }
  // c5c34c (Errant Minion): "Prevent X of that damage, where X is the amount of mana that player paid this way." after "that player may pay
  // any amount of mana. This Aura deals 2 damage to that player.": the damage effect's own (read/damage.js payPrevent)
  if (/^prevent x of that damage$/.test(lc(e.text).trim().replace(/\.$/, '')) && /\bthat player may pay any amount of mana\. this aura deals \d+ damage to that player\. prevent x of that damage, where x is the amount of mana that player paid this way\.?$/.test(lc(a && a.text).trim())) {
    const r = { key, form: 'by', by: 'damage' }; Object.defineProperty(e, 'rd', { value: r, enumerable: false, writable: true, configurable: true }); return r; }
  // trip3 (Desperate Gambit): "If you lose the flip, the next time it would deal damage this turn, prevent that damage.": a once shield on
  // the source the spell chose (read/choose.js source_pick: ctx.chosenSrc), this turn
  if (e.target && e.target.object && /^the chosen source, the next time it would deal damage$/i.test(String(e.target.object.text || '').trim()) && /^choose a source you control and flip a coin\. if you win the flip, the next time that source would deal damage this turn, it deals double that damage instead\. if you lose the flip, the next time it would deal damage this turn, prevent that damage\.?$/.test(lc(a && a.text).trim())) { e.rd = { key, amount: 'all', pool: false, once: true, combat: null, to: { k: 'any' }, from: { chosenSrc: true }, both: false, redirect: null, then: null, cond: null, dur: 'turn', form: 'shield' }; return e.rd; }
  // T326 (Pollen Remedy): "If this spell was kicked, prevent the next 6 damage this way instead.": the card's own prevention sentence
  // with this amount, on what that one chose (runList's instead, samePick)
  { const im = /^prevent the next (\w+) damage this way instead$/.exec(lc(e.text).trim().replace(/\.$/, ''));
    const fm = im && /\bprevent the next \w+ damage (that would be dealt this turn to [^.]+)\./.exec(norm((def && def.text) || '', def));
    if (im && fm && e.target) { const r = readSentence('prevent the next ' + im[1] + ' damage ' + fm[1], '');
      if (r && !r.unread) { if (!r.form) r.form = 'shield'; r.samePick = true; r.key = key; Object.defineProperty(e, 'rd', { value: r, enumerable: false, writable: true, configurable: true }); return r; } } }
  const all = listOf((a && a.effects) || [e], []).filter(x => x.op === 'prevent_damage');
  const ss = sentencesOf((a && a.text) || e.text || '', def).filter(x => !/^any player may activate this ability\.?$/.test(x));   // (c5c34c, Mercenaries: who may activate it is read/any_activate.js's)
  const mine = ss.map((x, i) => ({ x, i })).filter(o => VERB.test(o.x));
  // its own words first; else the k-th prevention sentence of the ability for the k-th prevention effect
  const own = norm(e.text, def).replace(/\.$/, '');
  let pick = own && VERB.test(own) ? mine.find(o => o.x.includes(own.slice(0, 24))) : null;
  if (!pick) { const k = Math.max(0, all.indexOf(e)); pick = mine[Math.min(k, mine.length - 1)] || null; }
  let rd = null;
  if (pick) { const rest = ss.slice(pick.i + 1).join(' '); rd = readSentence(pick.x, rest); if (!rd && own && VERB.test(own) && !/\bprevented this way\b|\bis prevented\b/.test(rest)) rd = readSentence(own, ''); }
  else if (own && VERB.test(own)) rd = readSentence(own, '');
  // e2 (Blinding Powder): a granted activated ability's sentence carries its cost ("unattach ~: prevent all combat damage that
  // would be dealt to ~ this turn"): the prevention is the words after the cost
  if (!rd && pick && a && a.kind === 'activated') { const cm = /^[^:.]{1,80}: (prevent .+)$/.exec(pick.x); if (cm) rd = readSentence(cm[1], ss.slice(pick.i + 1).join(' ')); }
  // T93: "If this spell was cast from exile, prevent all damage ..." (Ultimate Magic: Holy): the leading condition is the
  // branch's own (the data files the prevention under a branch with that condition text): read the rest of the sentence
  if (!rd && pick) { const cm = MN.head(/(if [^,]+), (?:instead (?=prevent\b))?(.+)$/).exec(pick.x)   /* T215: an ability word's label; "…, instead prevent …" (Winds of Qal Sisma: the branch's instead, effects.js run) */, conds = []; (function walk(l) { for (const x of l || []) { if (!x) continue; if (x.op === 'branch' && x.condition && x.condition.text && (x.sub || []).includes(e)) conds.push(lc(x.condition.text).trim()); walk(x.sub); } })((a && a.effects) || []);
    if (cm && conds.includes(cm[1])) rd = readSentence(cm[2], ss.slice(pick.i + 1).join(' ')); }
  // T326 (Woolly Razorback): "As long as ~ has an ice counter on it, prevent all combat damage it would deal and it has defender.":
  // the keyword is the ability's grant_keyword (same condition); the prevention is the rest, "it" this permanent
  if (!rd && pick && a) { const km = /^(.+) and (?:it|~) has ([a-z ]+)$/.exec(pick.x.replace(/\.$/, ''));
    if (km && listOf(a.effects || [], []).some(x => x && x.op === 'grant_keyword' && lc(x.keyword) === km[2])) rd = readSentence(km[1].replace(/ damage it would deal$/, ' damage ~ would deal'), ss.slice(pick.i + 1).join(' ')); }
  // T215: a trailing condition the data holds as the effect's own (Batwing Brume: "… this turn if {W} was spent to cast this
  // spell"): effects.js run decides e.condition; the rest of the sentence is the prevention
  if (!rd && pick && e.condition && e.condition.text) { const ct = lc(e.condition.text).trim().replace(/\.$/, ''), x = pick.x.replace(/\.$/, '');
    if (/^if /.test(ct) && x.endsWith(' ' + ct)) rd = readSentence(x.slice(0, x.length - ct.length - 1), ss.slice(pick.i + 1).join(' ')); }
  // T326: "put a +1/+1 counter on ~ and prevent all damage that would be dealt to it this turn" (Favored Hoplite): the first half is
  // the effect before it (a put_counter of the same ability); the prevention is the rest
  if (!rd && pick && a) { const m = /^put an? [+\-0-9\/a-z ]+ counter on ~ and (prevent .+)$/.exec(pick.x), sib = listOf(a.effects || [], []);
    if (m && sib.indexOf(e) > 0 && sib[sib.indexOf(e) - 1].op === 'put_counter') { rd = readSentence(m[1].replace(/\bdealt to it\b/, 'dealt to ~'), ss.slice(pick.i + 1).join(' ')); if (rd && !rd.form) rd.form = rd.dur === 'turn' || rd.dur === 'next' || a.kind === 'activated' || a.kind === 'triggered' ? 'shield' : 'static'; } }
  // T326 (Fighting Chance): "For each blocking creature, flip a coin. If you win the flip, prevent all combat damage that would be
  // dealt by that creature this turn.": the prevention for one creature whose flip was won (read/repeat_for_each.js coin_prevent
  // runs it with that creature as ctx.last)
  if (!rd && pick && a && /^for each blocking creature, flip a coin\./.test(lc(a.text))) { const m = /^if you win the flip, (prevent all combat damage that would be dealt by that creature this turn)\.?$/.exec(pick.x);
    if (m) rd = readSentence(m[1], ''); }
  // c5c34c (Delirium): "Tap target creature that player controls. That creature deals damage equal to its power to the player. Prevent
  // all combat damage that would be dealt to and dealt by the creature this turn.": "the creature" is the target, "that creature"
  if (!rd && pick && a && /^tap target creature that player controls\. that creature deals damage equal to its power to the player\. /.test(norm(a.text, def)) && /^prevent all combat damage that would be dealt to and dealt by the creature this turn\.?$/.test(pick.x))
    rd = readSentence(pick.x.replace(/\bthe creature\b/, 'that creature'), '');
  // e3 (Elvish Healer): "Prevent the next 1 damage … any target this turn. If it's a green creature, prevent the next 2 damage instead.": the
  // branch's sub raises the shield the step before made (effects.js 'bump': ctx.lastShield), when its condition holds
  // (e3 Orim's Touch: "If this spell was kicked, prevent the next 4 damage that would be dealt to that permanent or player this turn instead")
  if (!rd && /^prevent the next (\w+) damage(?: that would be dealt to that permanent or player this turn)? instead$/.test(own) && num(/^prevent the next (\w+)/.exec(own)[1]) != null) rd = { form: 'bump', amount: num(/^prevent the next (\w+)/.exec(own)[1]) };
  if (!rd && a && /^as long as ~ is attacking, prevent all damage deserts would deal to ~ and to creatures banded with ~\.?$/.test(norm(a.text, def).trim())) rd = readLine(a.text, def);   // c5c34c (Camel: readLine)
  if (!rd) rd = { form: 'unread', unread: (pick && pick.x) || own || lc(a && a.text) || '(no words)' };
  else if (!rd.form) rd.form = rd.dur === 'turn' || rd.dur === 'next' || rd.dur === 'src_bf' || (a && (a.kind === 'activated' || a.kind === 'triggered' || (def && def.isPermanent === false))) ? 'shield' : 'static';
  // (e2 Dark Sphere: the data's condition is the shield's own "The next time … would deal damage …" head, read with the shield)
  if (rd && rd.once && !rd.unread && e.condition && /^the next time .+ would deal (?:combat |noncombat )?damage\b/i.test(String(e.condition.text || '').trim()) && lc(a && a.text).includes(lc(String(e.condition.text).trim().replace(/[.,]$/, '')))) rd.condRead = true;
  // "to those permanents" (Mutational Advantage): the group is the one the effect before it was filed with
  if (rd.to && rd.to.k === 'those') {
    const sib = listOf((a && a.effects) || [], []), at = sib.indexOf(e);
    const prev = sib.slice(0, Math.max(0, at)).reverse().find(x => x.target && x.target.object && x.target.object.all && !/^those\b/.test(lc(x.target.object.text)));
    // T326: "Untap any number of target creatures. Prevent all combat damage that would be dealt to and dealt by those creatures
    // this turn." (Energy Arc): "those" are the targets of the effect just before it (effects.js prevent_damage: its picks)
    const pa = !prev && at > 0 ? sib[at - 1] : null;
    if (pa && pa.target && pa.target.object && (pa.target.n_targets || pa.target.up_to) && /\btarget\b/.test(lc(pa.target.object.text || pa.text || '')) && !pa.target.object.all) { rd.to = { k: 'those', aimed: true }; Object.defineProperty(rd.to, 'src', { value: pa, enumerable: false }); }
    else if (prev) rd.to = { k: 'those', group: prev.target.object }; else { rd.unread = (pick && pick.x) || own || 'those permanents'; rd.form = 'unread'; }
  }
  // an effect of a spell or of an ability that resolves is for the turn only when its words say so
  // (the duration the data also filed as the effect's condition is this reading's: "for as long as this Saga remains on the battlefield")
  if (rd.dur === 'src_bf' && e.condition && /^for as long as (?:this [a-z]+|~) remains on the battlefield\.?$/i.test(String(e.condition.text || '').trim())) rd.condRead = true;
  if (rd.from && rd.from.spentShare && e.condition && /^by a source of your choice that shares a colou?r with the mana spent on this activation cost\.?$/i.test(String(e.condition.text || '').trim())) rd.condRead = true;   // e3 (Protective Sphere): the data's copy of the source words
  if (rd.cond === 'host_not_ench' && e.condition && /^otherwise\b/i.test(String(e.condition.text || '').trim())) rd.condRead = true;   // c5 (Armament of Nyx)
  if (rd.cond === 'artcre_attacking' && e.condition && /^as long as an artifact creature you control is attacking\.?$/i.test(String(e.condition.text || '').trim())) rd.condRead = true;   // e2 (Sanwell, Avenger Ace)
  if (rd.form === 'shield' && rd.dur !== 'turn' && rd.dur !== 'next' && rd.dur !== 'src_bf' && !rd.pool && !rd.once) { rd.unread = (pick && pick.x) || own; rd.form = 'unread'; }
  // the data's free words on the target ("attacking creature; damage dealt by it"): the part after ';' is this reader's
  if (!rd.unread && e.target && e.target.object && typeof e.target.object.text === 'string' && e.target.object.text.includes(';')) e.target.object.text = e.target.object.text.split(';')[0].trim();
  // e3 (Undergrowth): "Prevent all combat damage that would be dealt this turn. If this spell's additional cost was paid, this effect
  // doesn't affect combat damage that would be dealt by red creatures.": that colour's creatures excepted when it was paid
  // (prevent.js notColourPaid, the spell's addPaid); the restriction after it is this one's (read/restriction.js)
  { const um = rd && !rd.unread && rd.combat && !rd.from && /\bif this spell'?s additional cost was paid, this effect doesn'?t affect combat damage that would be dealt by (white|blue|black|red|green) creatures\b/.exec(lc(a && a.text));
    if (um) rd.from = { notColourPaid: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[um[1]], creature: false }; }
  rd.key = key;
  if (rd.then && a && Array.isArray(a.effects)) for (const x of listOf(a.effects, [])) if (x !== e && (x.op === 'remove_counter' || x.op === 'put_counter' || x.op === 'gain_life' || x.op === 'draw' || x.op === 'mill') && !x.rdBy) Object.defineProperty(x, 'rdBy', { value: 'prevent_damage', enumerable: false, writable: true });
  // T115: the token rider's create_token is the shield's (rd.then.eff), never run by itself
  if (rd.then && rd.then.k === 'give_chosen_opp' && a && Array.isArray(a.effects)) for (const x of listOf(a.effects, [])) if (x !== e && x.op === 'gain_control' && /^an opponent of your choice gains control of it\.?$/i.test(String(x.text || '').trim())) { Object.defineProperty(x, 'rdBy', { value: 'prevent_damage', configurable: true, writable: true, enumerable: false }); x.rd = { key: x.rd && x.rd.key, form: 'by', by: 'prevent_damage' }; }
  if (rd.then && rd.then.k === 'create_token' && a && Array.isArray(a.effects)) { const xs = listOf(a.effects, []).filter(x => x !== e && x.op === 'create_token' && !x.rdBy); if (xs.length === 1) { Object.defineProperty(xs[0], 'rdBy', { value: 'prevent_damage', enumerable: false, writable: true }); Object.defineProperty(rd.then, 'eff', { value: xs[0], enumerable: false, writable: true }); } else { rd.unread = 'token rider: ' + ((pick && pick.x) || own); rd.form = 'unread'; } }
  // T326 (Comeuppance): the two conditioned damage effects are the reflect rider's
  if (rd.then && rd.then.k === 'reflect' && a && Array.isArray(a.effects)) for (const x of listOf(a.effects, [])) if (x !== e && x.op === 'damage' && !x.rdBy && x.condition && /^if damage from a (?:non)?creature source is prevented this way$/i.test(String(x.condition.text || '').trim())) Object.defineProperty(x, 'rdBy', { value: 'prevent_damage', enumerable: false, configurable: true });
  // e3 (Channel Harm): the data's own damage effect under "If damage is prevented this way" is the shield's rider (rd.then tgt_creature)
  if (rd.then && rd.then.who === 'tgt_creature' && a && Array.isArray(a.effects)) for (const x of listOf(a.effects, [])) if (x !== e && x.op === 'damage' && !x.rdBy && x.condition && /^if damage is prevented this way$/i.test(String(x.condition.text || '').trim())) Object.defineProperty(x, 'rdBy', { value: 'prevent_damage', enumerable: false, writable: true });
  // T5 (Deflecting Palm): the data files the "then" as a branch "If damage is prevented this way" around the damage; rd.then is it
  if (rd.then && rd.then.k === 'damage' && a && Array.isArray(a.effects)) for (const x of listOf(a.effects, [])) if (x !== e && x.op === 'branch' && !x.rdBy && x.condition && /^if damage is prevented this way$/i.test(String(x.condition.text || '').trim()) && (x.sub || []).length === 1 && x.sub[0].op === 'damage') Object.defineProperty(x, 'rdBy', { value: 'prevent_damage', enumerable: false, writable: true });
  if (rd.then && rd.then.reflex && a && Array.isArray(a.effects)) for (const x of listOf(a.effects, [])) if (x !== e && (x.op === 'damage' || x.op === 'draw') && !x.rdBy && x.condition && /^when damage is prevented this way$/i.test(String(x.condition.text || '').trim())) Object.defineProperty(x, 'rdBy', { value: 'prevent_damage', enumerable: false, writable: true, configurable: true });
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}

/**
 * A replacement ability that prevents or redirects damage although the data filed no prevent_damage effect for it ("If a
 * source would deal damage to you, prevent 1 of that damage" as a damage effect; "All damage that would be dealt to you is
 * dealt to enchanted creature instead"): the same fields, or null when its words are not a prevention or redirection.
 */
function readLine(text, def) {
  // T326 (Eye for an Eye): "The next time a source of your choice would deal damage to you this turn, instead that source deals that
  // much damage to you and ~ deals that much damage to that source's controller.": Deflecting Palm's shield that prevents nothing
  // (mirror: the damage is dealt, and the rider deals that much again; prevent.js apply)
  if (/^the next time a source of your choice would deal damage to you this turn, instead that source deals that much damage to you and ~ deals that much damage to that source's controller\.?$/.test(norm(text, def).trim())) {
    const r = readLine("The next time a source of your choice would deal damage to you this turn, prevent that damage. If damage is prevented this way, ~ deals that much damage to that source's controller.", def);
    return r ? Object.assign(r, { mirror: true }) : null;
  }
  // c5c34c (Camel): "As long as ~ is attacking, prevent all damage Deserts would deal to ~ and to creatures banded with ~.": Desert sources
  // (from.subs), to it and its band (prevent.js toFits 'self_band', Game#bandOf), while it attacks (condOk 'self_attacking')
  if (/^as long as ~ is attacking, prevent all damage deserts would deal to ~ and to creatures banded with ~\.?$/.test(norm(text, def).trim())) {
    const r = readLine('Prevent all damage that would be dealt to ~.', def);
    return r ? Object.assign(r, { to: { k: 'self_band' }, from: { subs: ['desert'] }, cond: 'self_attacking' }) : null;
  }
  const ss = sentencesOf(text, def);
  const i = ss.findIndex(x => VERB.test(x));
  if (i < 0) return null;
  const rd = readSentence(ss[i], ss.slice(i + 1).join(' '));
  if (!rd) return null;
  if (!rd.form) rd.form = 'static';
  return rd;
}

/** Every standing prevention / redirection of a card (its statics and replacements), read once: def.rdPrev = [fields]. */
function parse(def) {
  if (!def) return def;
  const out = [];
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec.a; if (!a) continue;
    const es = listOf(a.effects, []).filter(e => e.op === 'prevent_damage');
    for (const e of es) { const rd = read(e, a, def); if ((k === 'statics' || k === 'replacements') && def.isPermanent !== false && (rd.form === 'static' || rd.form === 'floor')) out.push(Object.assign({ rec }, rd)); }
    if (!es.length && k === 'replacements' && def.isPermanent !== false && VERB.test(norm(a.text, def)) && /\bdamage\b/.test(lc(a.text))) { const rd = readLine(a.text, def); if (rd && (rd.form === 'static' || rd.form === 'floor')) { out.push(Object.assign({ rec, line: true }, rd)); for (const x of listOf(a.effects, [])) if (x.op === 'damage' || x.op === 'restriction' || x.op === 'remove_counter' || x.op === 'put_counter' || x.op === 'mill' || x.op === 'gain_life' || x.op === 'draw') { Object.defineProperty(x, 'rd', { value: { key: x.rd && x.rd.key, form: 'by', by: 'prevent_damage' }, enumerable: false, writable: true, configurable: true }); if (!x.rdBy) Object.defineProperty(x, 'rdBy', { value: 'prevent_damage', enumerable: false, writable: true }); } } }
  }
  // T24: an Equipment / Aura's granted 'Prevent all damage that would be dealt to this creature.' (Caduceus, Staff of Hermes, "As long
  // as you have 30 or more life, equipped creature … has \"Prevent all damage …\""): a standing shield on the host (to 'host'),
  // while the grant's condition holds (cond 'life>=N', prevent.js condOk); read/grant_ability.js staticOf files it here
  if (def.isPermanent !== false) for (const rec of def.statics || []) for (const e of listOf(rec.a && rec.a.effects, [])) {
    const g = grantedShield(e); if (!g) continue;
    const rd = readLine('prevent all damage that would be dealt to ' + g.host + '.', def);
    if (rd && rd.form === 'static' && rd.to && rd.to.k === 'host') out.push(Object.assign({ rec, granted: true }, rd, { cond: g.cond }));
  }
  // a spell's own effects (def.abilities): read with the whole ability, so "those permanents" finds the effect before it
  for (const a of def.abilities || []) if (a && a.effects) for (const e of listOf(a.effects, []).filter(x => x.op === 'prevent_damage')) if (!e.rd) read(e, a, def);
  def.rdPrev = out.length ? out : null;
  parseUnprev(def);
  return def;
}

/** T24: a static grant_ability of 'Prevent all damage that would be dealt to this creature.' to the enchanted / equipped creature,
 *  plain or under 'as long as you have N or more life' → { host, cond } or null. */
function grantedShield(e) {
  if (!e || e.op !== 'grant_ability' || !e.granted || e.granted.kind !== 'static') return null;
  if (!/^prevent all damage that would be dealt to this creature\.?$/.test(lc(e.text).trim())) return null;
  const f = (e.target && e.target.object) || {}, hm = /^(enchanted|equipped) creature$/.exec(lc(f.text).trim());
  if (!hm) return null;
  const c = e.condition, crd = c && c.rd;
  if (c && !(crd && crd.k === 'life' && crd.cmp === '>=' && crd.n > 0 && !crd.instead)) return null;
  return { host: hm[0], cond: c ? 'life>=' + crd.n : null };
}

/** tools/p22/inventory.js: one dumped row read the same way. */
function readRow(row) {
  const def = { name: row.c, isPermanent: !/\b(instant|sorcery)\b/i.test(row.types || '') };
  const a = row.a || { kind: row.akind, text: row.text, effects: [row.e] };
  const e = (listOf(a.effects, []).filter(x => x.op === 'prevent_damage')[0]) || row.e;
  delete e.rd;
  return read(e, a, def);
}

/**
 * P22b: "Damage can't be prevented [this turn]" and its forms (615.12 / 614.16: prevention is switched off). One sentence, or
 * null: { dur: 'turn' (a spell's or ability's effect: the rest of this turn) | 'static' (a permanent's rule) | 'this' (the damage
 * this effect deals: read/damage.js noPrevent), combat: true | null, by: null (any source) | 'self' (this permanent) | 'you'
 * (creatures you control) }.
 */
function readUnprev(text, def) {
  const t = norm(text, def).replace(MN.HEAD, MN.cut).replace(/\.$/, '').trim();
  let m;
  if ((m = /^(combat )?damage can'?t be prevented( this turn)?$/.exec(t))) return { dur: m[2] ? 'turn' : 'static', combat: m[1] ? true : null, by: null };
  if (/^(?:the|that|this) damage can'?t be prevented$/.test(t)) return { dur: 'this', combat: null, by: null };
  if ((m = /^(combat )?damage that would be dealt by (~|creatures you control) can'?t be prevented$/.exec(t))) return { dur: 'static', combat: m[1] ? true : null, by: m[2] === '~' ? 'self' : 'you' };
  return null;
}
/** A permanent's standing "can't be prevented" rules: def.rdUnprev = [fields] (Table#unpreventable via prevent.js unprev). */
function parseUnprev(def) {
  const out = [];
  if (def && def.isPermanent !== false) {
    const lines = [].concat((def.restrictions || []).map(r => r && r.text), ['statics', 'replacements'].flatMap(k => (def[k] || []).map(r => r && r.a && r.a.text)));
    for (const l of lines) for (const x of String(l || '').split(/(?<=\.)\s+|\n/)) { const u = readUnprev(x, def); if (u && u.dur === 'static' && !out.some(o => o.combat === u.combat && o.by === u.by)) out.push(u); }
  }
  def.rdUnprev = out.length ? out : null;
  return def;
}

module.exports = { grantedShield, readUnprev, parseUnprev, read, readLine, parse, readRow, norm, sentencesOf, readSentence, readTo, readFrom, VERB };
