'use strict';
// P28 attack triggers: every wording decision about WHEN an "attacks" trigger fires is read here, once, into fields on the trigger
// (rec.a.trigger.rdAtk, non-enumerable); Game#_emit decides from those fields only (fits()). The same reader serves "attacks and
// isn't blocked" (event 'unblocked'; read/trigger_unblocked.js re-exports it for the card lock).
//
//   rd = {
//     hear      the engine event the head is about: 'attack' (one creature declared as an attacker, 508.1, forwarded to the
//               other seats), 'you_attack' (you declared one or more attackers: once per combat), 'player_attacks' (a player
//               declared attackers), 'player_attacked' (one per player attacked this combat, each judged separately),
//               'unblocked' (an attacker no creature blocked, 509.1h)
//     self      "whenever this creature / ~ attacks": only itself
//     attached  'equipped' | 'enchanted': the creature the source is attached to (whoever controls it)
//     orAttached  "this creature or equipped creature"
//     whose     the attacker's controller: 'you' | 'opp' | 'any'
//     alts, adj what attacked (read/trigger_etb.js readFilter), other ("another creature you control")
//     n         1 | 'some' ("one or more": once per combat) | k ("N or more … attack": once, when k fit)
//     exact     "with exactly N creatures"
//     alone     "attacks alone" (508.1, the only creature declared)
//     others    { n, alts, adj }: "this creature and at least N other <creatures> attack"
//     at        what it attacks: 'you' (you, not your planeswalker), 'youOrPw', 'player' (a player, not a planeswalker),
//               'pw' (a planeswalker), 'monarch', 'mostLife' ("the player with the most life or tied for most life"),
//               'enchanted' (the player the source enchants)
//     by        the attacking player for player heads: 'you' | 'opp' | 'any' | 'other' ("another player")
//     first     "for the first time each turn"
//     pair      the other event of a two-event head ("enters or attacks", "attacks or blocks", "attacks or dies", "when you cast
//               this spell and whenever it attacks"): that half is its own record, read by its own reader
//     kw        a keyword's own trigger (melee, annihilator, myriad, exert …): its keyword part decides
//     unread    the words not understood: the trigger never fires and Game#skip records the gap
//   }
// 508.4: a creature put onto the battlefield attacking was never declared and never "attacked" (Game#combatPhase emits for the
// declared attackers only). The defending player an ability means is fixed as it goes on the stack (effects.js pinDefending).

const TE = require('./trigger_etb');
const lc = s => String(s || '').toLowerCase();
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = w => (NUM[w] != null ? NUM[w] : /^\d+$/.test(w) ? +w : null);
const esc = x => x.replace(/[.*+?^${}()|[\]\\!]/g, '\\$&');
const KW = ['melee', 'annihilator', 'myriad', 'dethrone', 'firebending', 'provoke', 'mentor', 'exalted', 'battle cry', 'training',
  'enlist', 'mobilize', 'afflict', 'rampage', 'bushido', 'flanking', 'frenzy', 'raid', 'backup', 'saddle'];

function names(def) {
  const out = new Set();
  for (const n of [def && def.name, def && def.frontName, def && def.faceName, def && def.copyName].concat(String((def && def.name) || '').split(' // '))) {
    if (!n) continue; const l = lc(n).trim(); if (!l) continue;
    out.add(l); out.add(l.split(',')[0].trim()); out.add(l.split(' of ')[0].trim()); out.add(l.split(' the ')[0].trim());
  }
  return [...out].filter(x => x.length > 2).sort((a, b) => b.length - a.length);
}

// "a creature you control", "another Dragon you control", "one or more Goblins", "two or more creatures an opponent controls"
function readSubject(s, rd) {
  let x;
  if (/^(?:this(?: [a-z]+)?|~|it)$/.test(s)) { rd.self = true; return true; }
  if ((x = /^(equipped|enchanted) creature$/.exec(s))) { rd.attached = x[1]; return true; }
  if (/^(?:this(?: [a-z]+)?|~) or (?:equipped|enchanted) creature$/.test(s)) { rd.self = true; rd.orAttached = /equipped/.test(s) ? 'equipped' : 'enchanted'; return true; }
  // (c5c34c, Goldbug, Scrappy Scout: "~ and at least one Human attack": 'other' left out, the same count of the others)
  if ((x = /^(this(?: [a-z]+)?|~|equipped creature|enchanted creature) and at least (\w+) (?:other )?(.+)$/.exec(s)) && num(x[2])) {
    if (/^(equipped|enchanted) creature$/.test(x[1])) rd.attached = x[1].split(' ')[0]; else rd.self = true;
    x = [x[0], x[2], x[3]]; const f = TE.readFilter(x[2].replace(/\bcreature\b/, 'creatures')); if (f.unread || f.whose) return false;
    rd.others = { n: num(x[1]), alts: f.alts, adj: f.adj }; return true;
  }
  // c5c34c (Canal Courier: "this creature and another creature attack different players"): one other attacker (the players: rd.diffPlayers)
  if (/^(?:this creature|~) and another creature$/.test(s)) { rd.self = true; rd.others = { n: 1, alts: [{ noun: 'creature', all: [] }], adj: {} }; return true; }
  if (/^(?:this(?: [a-z]+)?|~) or a commander you control$/.test(s)) { rd.self = true; rd.orCommander = true; return true; }
  if (/^your commander$/.test(s)) { rd.alts = [{ noun: 'creature', all: [] }]; rd.adj.commander = true; rd.whose = 'you'; return true; }
  // T326 (Jon Irenicus, Shattered One): "a creature you own but don't control": an opponent's attacker whose owner is this player (fits ownedByYou)
  if (/^a creature you own but don'?t control$/.test(s)) { rd.alts = [{ noun: 'creature', all: [] }]; rd.whose = 'opp'; rd.ownedByYou = true; return true; }
  if ((x = /^another (.+)$/.exec(s))) { rd.other = true; s = x[1]; }
  else if ((x = /^(?:a|an) (.+)$/.exec(s))) s = x[1];
  else if ((x = /^one or more (other )?(.+)$/.exec(s))) { rd.n = 'some'; if (x[1]) rd.other = true; s = x[2]; }
  else if ((x = /^(\w+) or more (other )?(.+)$/.exec(s)) && num(x[1])) { rd.n = num(x[1]); if (x[2]) rd.other = true; s = x[3]; }
  else return false;
  if ((x = /^(.+) (?:your opponents control|an opponent controls)$/.exec(s))) { rd.whose = 'opp'; s = x[1]; }
  // K5: "a goaded creature" (701.15), "one or more modified creatures you control" (700.9: counters, Equipment or your Auras on
  // it), "a creature you control that's enchanted or equipped"
  // trip3 (Rhuk, Hexgold Nabber): "an equipped creature you control other than ~": another one (rd.other)
  if ((x = /^(.+?) other than ~$/.exec(s))) { rd.other = true; s = x[1]; }
  // trip3 (Balthier and Fran): "a Vehicle crewed by ~ this turn": a Vehicle this creature crewed this turn (Game#crew crewersTurn)
  if ((x = /^(.+?) crewed by ~ this turn$/.exec(s))) { rd.crewedBySrc = true; s = x[1]; }
  // c5c34c (Pick Up the Pace): "a creature you control that entered this turn"
  if ((x = /^(.+?) that entered this turn$/.exec(s))) { rd.adj.enteredTurn = true; s = x[1]; }
  if ((x = /^goaded (.+)$/.exec(s))) { rd.adj.goaded = true; s = x[1]; }
  if ((x = /^modified (.+)$/.exec(s))) { rd.adj.modified = true; s = x[1]; }
  if ((x = /^suspected (.+)$/.exec(s))) { rd.adj.suspected = true; s = x[1]; }
  if ((x = /^saddled (.+)$/.exec(s))) { rd.adj.saddled = true; s = x[1]; }   // t326 (Jandor, Fortuned Traveler): saddled this turn (702.171b, Game#isSaddled)   // c5c34c (Clandestine Meddler: "one or more suspected creatures you control", 701.60)
  if ((x = /^(.+?) that'?s enchanted or equipped$/.exec(s))) { rd.adj.enchOrEquip = true; s = x[1]; }
  // "an enchanted creature or enchantment creature you control" (Kestia): an Aura is attached to it, or it is an enchantment
  if ((x = /^enchanted creature or enchantment creature( you control)?$/.exec(s))) { rd.adj.enchOrEnchantment = true; s = 'creature' + (x[1] || ''); }
  // "creatures that are enchanted by an Aura you control" (Killian): an Aura whose controller is the trigger's controller
  if ((x = /^(.+?) that are enchanted by an aura you control$/.exec(s))) { rd.adj.byYourAura = true; s = x[1]; }
  if (/^(?:your commander|commanders? you control|your commanders)$/.test(s)) { rd.alts = [{ noun: 'creature', all: [] }]; rd.adj.commander = true; rd.whose = 'you'; return true; }
  // qualifiers read/trigger_etb.js readFilter does not know: "equipped", "with a +1/+1 counter on it", "without flying"
  if ((x = /^equipped (.+)$/.exec(s))) { rd.adj.equipped = true; s = x[1]; }
  if ((x = /^enchanted (creature.*)$/.exec(s))) { rd.adj.enchanted = true; s = x[1]; }   // e2 (Mazzy, Truesword Paladin): an Aura (anyone's) is attached to it
  if ((x = /^(.+) with (?:a|an|one or more) (?:([+-]\d\/[+-]\d|[a-z]+) )?counters? on (?:it|them)( you control)?$/.exec(s))) { rd.adj.counter = x[2] || 'any'; s = x[1] + (x[3] || ''); }   /* (c5c34c Magnetic Web: a named kind, "a magnet counter") */
  // e2 (Raggadragga, Goreguts Boss): "a creature you control with a mana ability": one of its mana abilities, granted ones included
  if ((x = /^(.+?)( you control)? with a mana ability$/.exec(s))) { rd.adj.manaAb = true; s = x[1] + (x[2] || ''); }
  if ((x = /^(.+) without (flying|trample|haste|reach|vigilance|deathtouch|lifelink|menace|defender)( you control)?$/.exec(s))) { rd.adj.notKws = [x[2]]; s = x[1] + (x[3] || ''); }
  if (/\bmodified\b|\bsuspected\b|\bgoaded\b|\bthat\b|\bwith (?:a|an|one or more) .*counter/.test(s)) return false;
  const f = TE.readFilter(s);
  if (f.unread) return false;
  rd.alts = f.alts; Object.assign(rd.adj, f.adj);
  if (rd.adj.other) { rd.other = true; delete rd.adj.other; }
  if (f.whose === 'you' || f.whose === 'opp') rd.whose = f.whose;
  else if (f.whose) return false;
  if (!rd.whose) rd.whose = 'any';
  return true;
}

// what a creature attacks: "you", "a player", "a planeswalker", "the monarch" …
const AT = [
  [/^you$/, 'you'], [/^you or a planeswalker you control$/, 'youOrPw'], [/^(?:a player|an opponent)$/, 'player'],
  [/^a planeswalker$/, 'pw'], [/^a battle$/, 'battle'], [/^the monarch$/, 'monarch'],   // (c5c34c Thrashing Frontliner: a battle, attacked through walkerPlan as a planeswalker is)
  [/^the player with the most life or tied for (?:the )?most life$/, 'mostLife'],
  [/^enchanted player$/, 'enchanted'], [/^one of your opponents$/, 'yourOpp'], [/^one of your opponents or a planeswalker (?:they control|an opponent controls)$/, 'yourOpp'],
  [/^you or one or more planeswalkers you control$/, 'youOrPw'],
  [/^(?:one or more planeswalkers|a planeswalker) you control$/, 'pwYou'],   // T326 (Mila, Crafty Companion; batch K Oath of Kaya: "an opponent attacks a planeswalker you control"): a planeswalker of yours, not you
  [/^one or more players$/, 'player'], [/^the player who has the initiative$/, 'initiative'],
  [/^a player who has more life than you$/, 'moreLife'],   // T326 batch 11 (Namor, Atlantean King)
  [/^one or more of your opponents$/, 'yourOpp'], [/^another one of your opponents$/, 'yourOpp'],   // K5 (Jolene, Karazikar)
];
const atOf = s => { for (const [re, v] of AT) if (re.test(s)) return v; return null; };

function readHead(text, def, ev, keyword) {
  let t = String(text || '').replace(/\s*\([^)]*\)?/g, '').trim();
  { const ls = t.split('\n'); t = ls.find(x => /\bwhen(?:ever)?\b/i.test(x)) || ls[0]; }
  let l = lc(t).trim();
  if (keyword) return { kw: true, n: 1, adj: {} };
  for (const k of KW) if (new RegExp('^' + k + '(?:\\s+(?:\\d+|x|\\{.*)|\\s*$|\\s*—)').test(l)) return { kw: k, n: 1, adj: {} };
  if (/\bexert(?:ed|s)?\b/.test(l.split(/,\s/)[0])) return { kw: 'exert', n: 1, adj: {} };   // exert (701.43): the keyword action's part
  l = l.replace(/^\d+(?:\+|—\d+)? \|\s*/, '').replace(/^[^—]{1,60}—\s*(?=when)/, '');   // striations "N+ |", ability words
  // T218: the whole name first ("Whenever Aang and Katara enter or attack": the capitalised run below would stop at "and")
  for (const n of names(def)) if (/ and /.test(n)) l = l.replace(new RegExp('^(when(?:ever)? )' + esc(n) + '(?![a-z])'), '$1~');
  // "When Captain America attacks": a run of capitalised words sharing a word with the card's name is the card itself
  { const cm = /^(?:[^—]{1,60}—\s*)?(?:When|Whenever) ((?:[A-ZÀ-Þ][\p{L}\w'".&-]*)(?: (?:[A-ZÀ-Þ][\p{L}\w'".&-]*|of|the|and|&))*) (attacks|enters|and )/u.exec(t);
    const nw = new Set(lc(def && def.name).split(/[^\p{L}0-9'"]+/u).filter(w => w.length > 0 && !/^(?:the|of|and|a)$/.test(w)));
    if (cm && lc(cm[1]).split(/[^\p{L}0-9'"]+/u).some(w => nw.has(w))) l = l.replace(lc(cm[1]), '~'); }
  for (const n of names(def)) l = l.replace(new RegExp('^(when(?:ever)? )' + esc(n) + '(?![a-z])'), '$1~');
  for (const n of names(def)) l = l.replace(new RegExp('\\b(crewed by|other than) ' + esc(n) + '(?![a-z])'), '$1 ~');   // trip3 (Balthier and Fran; Rhuk, Hexgold Nabber)
  // wordings the older generic path in Game#_emit still decides (Tenuous Truce's player pair, Mangara's "attacks with creatures,
  // if two or more of those …", Mishra's "if … are attacking"; Kestia's is read now, readSubject enchOrEnchantment):
  // left to it (rd.legacy), and unread for the card lock, so those cards are never counted verified (parked in TAILS)
  // T25: two of them are read (their play: Game#_emit, proven by scripts/sim-part-t25-test.js on three seats):
  //   'truce'    "When you attack enchanted opponent or a planeswalker they control or when they attack you or a planeswalker
  //              you control" (Tenuous Truce): player_attacked between you and the enchanted player only
  //   'mangara'  "Whenever an opponent attacks with creatures" with the data's condition "if two or more of those creatures
  //              are attacking you and/or planeswalkers you control" (read/branch.js 89, filter.js: once, on the first)
  // T326 (Aegis of the Legion: "Whenever equipped creature mentors a creature, put a shield counter on that creature."): the mentor
  // trigger of the creature this Equipment is on resolving with its counter (effects.js mentor emits 'mentors': obj the mentored one)
  if (/^whenever equipped creature mentors a creature, /.test(l)) return { hear: ['mentors'], n: 1, adj: {}, mentorsHost: true, condRead: true };
  // T326 (Savior of Ollenbock: "Whenever this creature trains, …"): its own training trigger resolving with the counter put on it
  // (702.149c; Game TRAINING_REC emits 'trains')
  if (/^whenever (?:this creature|~) trains, /.test(l) && def && def.keywords && def.keywords.has('training')) return { hear: ['trains'], n: 1, adj: {}, trains: true, condRead: true };
  if (/^when you attack enchanted opponent or a planeswalker they control or when they attack you or a planeswalker you control$/.test(l.split(/,\s/)[0])) return { legacy: true, form: 'truce', n: 1, adj: {} };
  if (/^whenever an opponent attacks with creatures, if two or more of those creatures are attacking you(?: and\/or planeswalkers you control)?,/.test(l)) return { legacy: true, form: 'mangara', n: 1, adj: {} };
  if (/^when you attack enchanted opponent or a planeswalker they control or when they attack you\b|^whenever an opponent attacks with creatures\b|^if .* (?:are|is) attacking\b/.test(l))
    return { legacy: true, unread: l.split(/,\s/)[0] };
  // T178: "Whenever a creature you control attacking causes a triggered ability of that creature to trigger" (Firebender
  // Ascension): not an attack head of its own (hear none); Game#_emit queues it beside each trigger of your attacking creature
  // that its attack caused (evt.watch: that creature and that trigger's record; copy_spell 'copy that ability' finds it)
  if (/^whenever a creature you control attacking causes a triggered ability of that creature to trigger,/.test(l)) return { watch: 'own_attack_trigger', hear: [], n: 1, adj: {}, condRead: true };
  const rd = { n: 1, adj: {} };
  let m;
  // two-event heads: the other half is its own record
  if ((m = /^when you cast this spell and whenever (?:it|this [a-z]+|~) attacks(.*)$/.exec(l))) { rd.pair = 'cast_spell'; l = 'whenever ~ attacks' + m[1]; }
  if ((m = /^when (?:this [a-z]+|~) enters and whenever (?:it|this [a-z]+|~) attacks(.*)$/.exec(l))) { rd.pair = 'etb'; l = 'whenever ~ attacks' + m[1]; }
  // T218: "When this enchantment enters and whenever an Army you control attacks" (March from the Black Gate): any attack head after it
  else if ((m = /^when (?:this [a-z]+|~) enters and (whenever .*\battacks?\b.*)$/.exec(l))) { rd.pair = 'etb'; l = m[1]; }
  // T326 (Kratos, Stoic Father: "Whenever you attack with one or more Gods and whenever a God dies, …"): the dies half is its own record
  if ((m = /^(whenever you attack with .+?) and whenever (?:a|an|another) [a-z]+ dies(,.*)$/.exec(l))) { rd.pair = 'dies'; l = m[1] + m[2]; }
  // T218: a plural name ("Whenever Aang and Katara enter or attack", 201.5: the name is one object): its attack half
  if ((m = /^whenever ~ enter or attack(,.*)$/.exec(l))) { rd.pair = 'etb'; l = 'whenever ~ attacks' + m[1]; }
  if ((m = /^whenever ~ attack(,.*)$/.exec(l))) l = 'whenever ~ attacks' + m[1];   // T326 (The Neutrinos: a plural name, one object)
  // the head ends at the first comma after its verb ("whenever a Samurai, Warrior, or Knight you control attacks, …")
  let head; { const ps = l.split(/,\s/); let i = 0; head = ps[0]; while (!/\battacks?\b|\battacked\b/.test(head) && i + 1 < ps.length) head += ', ' + ps[++i]; if (!/\battack/.test(head)) head = ps[0];
    // T326 (Path of Mettle): "… creatures that have first strike, double strike, vigilance, and/or haste, transform …": a keyword list
    // is the head's own, not the effect's
    else if (/\b(?:that have|with) (?:first strike|double strike|vigilance|haste|flying|trample|reach|menace|lifelink|deathtouch)$/.test(head)) while (i + 1 < ps.length && /^(?:(?:and\/or|or|and) )?(?:first strike|double strike|vigilance|haste|flying|trample|reach|menace|lifelink|deathtouch)$/.test(ps[i + 1])) head += ', ' + ps[++i]; }
  head = head.replace(/\.$/, '').replace(/\band\/or\b/g, 'or').trim();
  if ((m = /^(.*) for the first time each turn$/.exec(head))) { rd.first = true; head = m[1]; }
  // "whenever this creature attacks while saddled" (702.171c, Game#isSaddled): the Mount was saddled this turn
  if ((m = /^(.*\battacks) while saddled$/.exec(head))) { rd.saddled = true; head = m[1]; }
  // K5: "whenever ~ attacks while you control a creature with power 4 or greater", "whenever an opponent attacks you while
  // you're the monarch": a condition on the trigger (an intervening one: checked as it triggers), read by read/branch.js
  // (c5c34c Burning Sun Cavalry: "attacks or blocks while …")
  else if ((m = /^(.*\battacks?(?: you| or blocks)?) while (.+)$/.exec(head))) { const c = 'if ' + m[2].replace(/^you have the most life or are tied for most life$/, 'you have the most life or are tied for the most life'); if (!require('./branch').isRead({ text: c })) return { unread: head }; rd.whileCond = c; head = m[1]; }
  // T326 (Arni Metalbrow): "whenever a creature you control attacks or enters attacking": put onto the battlefield attacking too (508.4;
  // Game#enteredAttacking 'enters_attacking')
  if ((m = /^(.*\battacks?) or enters? attacking$/.exec(head))) { rd.entersAttacking = true; head = m[1]; }
  if ((m = /^(.*\battacks?) or (enters?|blocks?|dies|becomes the target of a spell(?: an opponent controls)?)$/.exec(head))) {
    rd.pair = /^enter/.test(m[2]) ? 'etb' : /^block/.test(m[2]) ? 'block' : m[2] === 'dies' ? 'dies' : 'becomes_target'; head = m[1];
  } else if ((m = /^(when(?:ever)? .+?) (?:enters?|blocks?) or (attacks?)$/.exec(head))) { rd.pair = 'etb'; head = m[1] + ' ' + m[2]; }
  // "and isn't blocked": the unblocked event (509.1h)
  // c5c34c (Melee): "whenever a creature attacks and isn't blocked this combat": the spell's own trigger for the rest of this combat (effects.js
  // block_chooser makes it an emblem's as the spell resolves), any player's creature
  if ((m = /^(whenever a creature attacks and isn't blocked) this combat$/.exec(head))) { rd.thisCombat = true; head = m[1]; }
  if ((m = /^(.*\battacks?(?: [a-z ]+?)?) and (?:isn't|aren't) blocked$/.exec(head))) { rd.unblocked = true; head = m[1]; }
  // c5c34c (Nihiloor): "whenever you attack with a creature an opponent owns": once for each such attacker (the creature is the
  // event's object; "that player" its owner): a creature you control that attacks, taken from its owner (o.stolen; objOk oppOwns)
  if (head === 'whenever you attack with a creature an opponent owns') { if (!readSubject('a creature you control', rd)) return { unread: head }; rd.oppOwns = true; rd.hear = ['attack']; return rd; }
  // T326 (Mob Mentality): "whenever all non-Wall creatures you control attack": your attack, when every creature of yours that fits
  // is among the attackers (one you control that fits stays home: no trigger)
  if ((m = /^whenever all (.+?) you control attack$/.exec(head))) {
    const f = TE.readFilter(m[1]); if (f.unread || f.whose || !(f.alts || []).every(x => x.noun === 'creature')) return { unread: head };
    rd.by = 'you'; rd.hear = ['you_attack']; rd.allOf = { alts: f.alts, adj: f.adj }; return rd;
  }
  // ---- players: "whenever you attack …"
  if ((m = /^when(?:ever)? you attack(?: (.+))?$/.exec(head))) {
    // "you attack a player or planeswalker with …" (Rigo): any attack but a battle's, the same as "you attack with …"
    const rest = (m[1] || '').replace(/^a player or planeswalker (?=with )/, '');
    rd.by = 'you';
    if (!rest) { rd.hear = ['you_attack']; return rd; }
    let x;
    if ((x = /^with (?:(\w+) or more|at least (\w+)|exactly (\w+)) (.+?)$/.exec(rest)) && num(x[1] || x[2] || x[3])) {
      // T326 batch K (Metropolis Angel): "with one or more creatures with counters on them": attackers with any counter (objOk adj.counter)
      let fw = x[4].replace(/^creatures that have (.+)$/, 'creatures with $1'), ctr = null;
      { const cm = /^(.+?) with (?:(?:a|an|one or more) )?(?:([+-]\d\/[+-]\d) )?counters? on (?:it|them)$/.exec(fw); if (cm) { ctr = cm[2] || 'any'; fw = cm[1]; } }
      const f = TE.readFilter(fw);
      if (f.unread || f.whose) return { unread: head };
      if (ctr) rd.adj.counter = ctr;
      rd.hear = ['you_attack']; rd.n = num(x[1] || x[2] || x[3]); if (x[3]) rd.exact = true; rd.alts = f.alts; Object.assign(rd.adj, f.adj); return rd;
    }
    let r2 = rest; for (const n of names(def)) r2 = r2.replace(new RegExp('^with ' + esc(n) + '(?![a-z])'), 'with ~');
    if ((x = /^with ~ and another (.+)$/.exec(r2))) {
      const f = TE.readFilter(x[1]); if (f.unread || f.whose) return { unread: head };
      rd.hear = ['you_attack']; rd.withSelf = true; rd.alts = f.alts; Object.assign(rd.adj, f.adj); return rd;
    }
    if (/^with (?:this creature|~) or your commander$/.test(r2)) { rd.hear = ['you_attack']; rd.selfOrCommander = true; return rd; }   // K5 (Ainok Strike Leader)
    if ((x = /^with creatures with total power (\w+) or greater$/.exec(rest)) && num(x[1])) { rd.hear = ['you_attack']; rd.totalPower = num(x[1]); return rd; }   // K5 (Ugin's Mastery)
    if ((x = /^a player with one or more equipped creatures$/.exec(rest))) { rd.hear = ['player_attacked']; rd.at = 'player'; rd.n = 1; rd.alts = [{ noun: 'creature', all: [] }]; rd.adj.equipped = true; return rd; }   // K5 (Akiri)
    if (rest === 'with your commander' || rest === 'with one or more commanders') { rd.hear = ['you_attack']; rd.n = 'some'; rd.alts = [{ noun: 'creature', all: [] }]; rd.adj.commander = true; return rd; }
    const at = atOf(rest);
    if (at && at !== 'you' && at !== 'youOrPw' && at !== 'pw') { rd.hear = ['player_attacked']; rd.at = at; return rd; }
    if ((x = /^(a player|an opponent) with (\w+) or more (.+?)$/.exec(rest)) && num(x[2])) {
      const f = TE.readFilter(x[3]); if (f.unread || f.whose) return { unread: head };
      rd.hear = ['player_attacked']; rd.at = 'player'; rd.n = num(x[2]); rd.alts = f.alts; Object.assign(rd.adj, f.adj); return rd;
    }
    return { unread: head };
  }
  // T326 day C (Party Dude): "whenever one or more of your opponents are attacked": once per combat (player_attacks), any player's
  // attack with a creature attacking one of your opponents (not a planeswalker of theirs: the player is not attacked, 506.3c)
  if (/^whenever one or more of your opponents are attacked$/.test(head)) { rd.hear = ['player_attacks']; rd.by = 'any'; rd.oppAttacked = true; return rd; }
  // ---- "whenever enchanted player is attacked"
  // the curse's rider "Each opponent attacking that player does the same" (filed as a trigger of its own): the same event
  if (/^each opponent attacking that player does the same\.?$/.test(head)) { rd.hear = ['player_attacked']; rd.at = 'enchanted'; rd.by = 'any'; rd.share = true; return rd; }
  if (/^when(?:ever)? enchanted (?:player|opponent) is attacked$/.test(head)) { rd.hear = ['player_attacked']; rd.at = 'enchanted'; rd.by = 'any'; return rd; }
  // ---- "whenever a player / an opponent attacks [you | enchanted player] [with N or more creatures]"
  if ((m = /^when(?:ever)? (a player|an opponent|another player|each opponent) attacks(?: (?!with )(.+?))?(?: with (\w+) or more creatures| with creatures)?$/.exec(head)) && (!m[3] || num(m[3]))) {
    rd.by = m[1] === 'a player' ? 'any' : m[1] === 'another player' ? 'other' : 'opp';
    if (m[3]) rd.n = num(m[3]);
    if (!m[2]) { rd.hear = ['player_attacks']; return rd; }
    const at = atOf(m[2]);
    if (!at || at === 'player' || at === 'pw' || at === 'monarch' || at === 'mostLife') return { unread: head };
    if (at === 'yourOpp' && rd.by === 'opp' && !/^another one of your opponents$/.test(m[2])) return { unread: head };
    rd.hear = ['player_attacked']; rd.at = at; return rd;
  }
  // ---- a creature: "whenever <subject> attacks [what]"
  if ((m = /^when(?:ever)? (.+?) (attacks|attack)(?: (.+))?$/.exec(head))) {
    const subj = m[1], rest = (m[3] || '').trim(); let x0;
    if (!readSubject(subj, rd)) return { unread: head };
    if (m[2] === 'attack' && !(rd.n !== 1 || rd.others || (rd.self && /&| and /.test(lc(def && def.name))))) return { unread: head };   // a plural verb: a plural subject only
    if (rest === 'different players' && rd.self && rd.others && rd.others.n === 1) rd.diffPlayers = true;   // c5c34c (Canal Courier)
    else if (rest === 'alone') { if (rd.n !== 1) return { unread: head }; rd.alone = true; }
    else if ((x0 = /^(a player|an opponent) alone$/.exec(rest))) { if (rd.n !== 1) return { unread: head }; rd.alone = true; rd.at = atOf(x0[1]); }   // b28 (Yuriko, Blade of the Mighty): the only attacker, attacking a player
    else if ((x0 = /^(?:a player|an opponent) who controls (\w+) or more (lands|creatures|artifacts|enchantments)$/.exec(rest)) && num(x0[1])) { rd.at = 'ctrlN'; rd.atN = num(x0[1]); rd.atType = x0[2].slice(0, -1); }   // T228 (Owlbear Cub): what the attacked player controls, as declared
    else if (rest) { const at = atOf(rest); if (!at) return { unread: head }; rd.at = at; if (at === 'yourOpp' && /\bor a planeswalker\b/.test(rest)) rd.pwToo = true; }
    rd.hear = [rd.unblocked ? 'unblocked' : 'attack'];
    if (rd.entersAttacking && !rd.unblocked) rd.hear.push('enters_attacking');
    // (not forwarded: only your own attackers; T180: an opponent's attackers that attack YOU are heard by the defending player,
    // Game#combat's 'unblocked' to the defender: "Whenever one or more creatures an opponent controls attack you and aren't
    // blocked", Coveted Jewel)
    // (c5c34c, Melee rd.thisCombat: cast only in combat on your turn, so every attacker this combat is yours: heard on your own game)
    if (rd.unblocked && !rd.thisCombat && !(rd.whose === 'opp' && rd.at === 'you') && (rd.n !== 1 || (!rd.self && !rd.attached && rd.whose !== 'you'))) return { unread: head };
    return rd;
  }
  return { unread: head };
}

const RDKEY = 'rdAtk';
function read(rec, def) {
  const tr = rec.a.trigger || (rec.a.trigger = {});
  const k = String(rec.a.text || '') + '|' + ((def && def.name) || '');
  if (tr[RDKEY] && tr[RDKEY].k === k) return tr[RDKEY].v;
  let v;
  // T326 (Marvo, Deep Operative): "Whenever you win a clash, …" the data files under attack: Game#clash runs it (clashWon); never
  // heard as an attack (no hear); the data's condition is the head
  if (/^whenever you win a clash,/i.test(String(rec.a.text || '').trim()) && (!tr.condition || /^whenever you win a clash$/i.test(String(tr.condition.text || '').trim()))) v = { clashWon: true, hear: [], condRead: !!tr.condition, n: 1, adj: {} };
  // T326 (Guardian of New Benalia): "Whenever this creature enlists a creature, …" the data files under attack: Game#enlist runs it as
  // it enlists (enlistsSelf); never heard as an attack; the data's condition is the head
  else if (/^whenever (?:this creature|~) enlists a creature,/i.test(String(rec.a.text || '').trim()) && (!tr.condition || /^whenever (?:this creature|~) enlists a creature$/i.test(String(tr.condition.text || '').trim()))) v = { enlistsSelf: true, hear: [], condRead: !!tr.condition, n: 1, adj: {} };
  else try { v = readHead(rec.a.text, def, tr.event, !!rec.keyword); } catch (e) { v = { unread: 'reader error: ' + e.message }; }

  // the data often files the head again as the trigger's condition ("attacks alone", "this creature and at least two other
  // creatures attack"): read here when every word of it is in the head (a real "if …" never is)
  if (v && !v.unread && !v.kw && tr.condition && tr.condition.text) {
    const c = lc(tr.condition.text).trim().replace(/[.,]$/, '').replace(/^(?:whenever|when) /, '');
    const h = lc(String(rec.a.text || '').replace(/\s*\([^)]*\)/g, '')).split(/,\s/)[0];
    const hw = new Set(h.split(/[\s,—]+/));
    if (v.saddled && /^while saddled$/.test(c)) v.condRead = true;
    { const nt = x => String(x).replace(/\btied for the most life\b/, 'tied for most life');   // (T23: the head's copy says "the most life" for the reader)
      if (v.whileCond && /^while /.test(c) && nt(v.whileCond).endsWith(nt(c.slice(6)))) v.condRead = true; }   // K5: the data's copy of the head's "while …" (read into rd.whileCond)
    if (c && !/^(?:if|as long as|unless|only|during|while)\b/.test(c) && (h.includes(c) || c.split(/\s+/).every(w => hw.has(w) || /^(?:a|an|the|it|this|creature)$/.test(w)))) v.condRead = true;
  }
  // "attacks while <condition>" is a condition (P33): the head reads only when the data files it as the trigger's condition
  if (v && !v.unread && v.whileCond && !v.condRead) v = { unread: 'attack trigger with an unfiled "while" condition: ' + v.whileCond.slice(3) };
  Object.defineProperty(tr, RDKEY, { value: { k, v }, enumerable: false, configurable: true, writable: true });
  return v;
}
const EVENTS = new Set(['attack', 'unblocked']);
/** cards.js castOptions: read every attack trigger of the card (both faces). */
function parse(def) {
  for (const d of [def, def && def.backDef, def && def.frontDef].filter(Boolean)) for (const rec of d.triggers || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event)) read(rec, d);
}

// ------------------------------------------------------------------------------------------------------------- deciding
const pwOf = (ag, o) => !!(ag && ag.walkerPlan && ag.walkerPlan.get(o));
const defOf = (ag, o) => { const p = ag && ag.attackPlan && ag.attackPlan.get(o); return p && p.game ? p.game : null; };
function atFits(g, rd, ag, o, D, src) {
  if (!rd.at) return true;
  const pw = o ? pwOf(ag, o) : false;
  if (!D) return false;
  switch (rd.at) {
    case 'you': return D === g && !pw;
    case 'youOrPw': return D === g;
    case 'pwYou': return D === g && pw;
    case 'player': return !pw;
    case 'pw': return pw;
    case 'battle': { const w = o && ag && ag.walkerPlan && ag.walkerPlan.get(o); return !!w && !!w.def && w.def.types.has('battle'); }   // c5c34c (Thrashing Frontliner)
    case 'monarch': return !pw && !!D.you.monarch;
    case 'mostLife': { if (pw) return false; const T = g.table, ps = T ? T.games.filter(h => !h.eliminated) : [g]; return ps.every(h => h.you.life <= D.you.life); }
    case 'enchanted': return D === src.enchantsPlayer;
    case 'ctrlN': return !pw && D.bf.filter(x => x.zone === 'battlefield' && (rd.atType === 'land' ? D.isLandObj(x) : rd.atType === 'creature' ? D.isCreature(x) : !!(x.def.types && x.def.types.has(rd.atType)))).length >= rd.atN;
    case 'yourOpp': return D !== g;
    case 'initiative': return !pw && !!g.table && g.table.initiative === D;
    case 'moreLife': return !pw && D !== g && D.you.life > g.you.life;
  }
  return false;
}
// the attackers declared this combat by the attacking player (508.1; not those put onto the battlefield attacking, 508.4)
const declared = ag => ((ag && ag.combat && (ag.combat.declared || ag.combat.attackers)) || []).filter(x => x.zone === 'battlefield');
function objOk(G, rd, o, src, F) {
  if (rd.other && o === src) return false;
  const a = rd.adj || {};
  if (rd.oppOwns && !(o.stolen && o.stolen.from)) return false;   // c5c34c (Nihiloor)
  if (a.equipped && !(G.bf || []).some(x => x.attachedTo === o && x.def.isEquipment)) return false;
  if (a.manaAb && !(G.manaRecs ? G.manaRecs(o) : o.def.manaAbilities || []).length) return false;   // e2 (Raggadragga)
  if (a.enchanted && !(G.table ? G.table.games.flatMap(h => h.bf) : G.bf || []).some(x => x.attachedTo === o && x.def.isAura)) return false;   // e2
  if (a.enteredTurn && !(o.enteredTid != null && o.enteredTid === (G.table ? G.table.turnId() : G.turnKey))) return false;   // c5c34c (Pick Up the Pace)
  if (a.suspected && !o.suspected) return false;   // c5c34c (Clandestine Meddler)
  if (a.saddled && !((o.home || G).isSaddled ? (o.home || G).isSaddled(o) : false)) return false;   // t326 (Jandor)
  if (a.goaded && !(o.goad && o.goad.by !== G && (o.goad.forever || !o.goad.aura || o.goad.aura.zone === 'battlefield'))) return false;   // K5
  if (a.modified && !((o.counters && Object.values(o.counters).some(v => v > 0)) || (G.bf || []).some(x => x.attachedTo === o && (x.def.isEquipment || x.def.isAura)))) return false;   // 700.9
  if (a.enchOrEquip && !(G.table ? G.table.games.flatMap(h => h.bf) : G.bf || []).some(x => x.attachedTo === o && (x.def.isEquipment || x.def.isAura))) return false;
  if (a.counter && !(a.counter === 'any' ? Object.values(o.counters || {}).some(v => v > 0) : (o.counters || {})[a.counter] > 0)) return false;
  if (a.enchOrEnchantment && !((o.def.types && o.def.types.has('enchantment')) || (G.table ? G.table.games.flatMap(h => h.bf) : G.bf || []).some(x => x.attachedTo === o && x.def.isAura))) return false;
  if (a.byYourAura && !((G.table ? G.table.games : [G]).find(h => (h.bf || []).includes(src)) || { bf: [] }).bf.some(x => x.attachedTo === o && x.def.isAura)) return false;
  if (a.notKws && a.notKws.some(k => G.hasKw(o, k))) return false;
  return TE.objFits(G, { alts: rd.alts, adj: rd.adj }, o, src, F);
}

/**
 * Game#_emit: does this event set off this attack trigger of src (controlled by g)? evt is the event as g sees it
 * (controller 'opp' = another seat's; evt.opp.game the attacking player there; evt.victim the defending player).
 * The once-per-combat rules ("one or more", "N or more", player heads) are kept on src.used here.
 */
function fits(g, rd, evt, src, F, event) {
  if (!rd.hear || !rd.hear.includes(event)) return false;
  if (rd.trains) return !!evt.obj && evt.obj === src;
  if (rd.mentorsHost) return !!evt.by && !!src.attachedTo && evt.by === src.attachedTo;   // T326 (Aegis of the Legion)   // T326 (Savior of Ollenbock): this creature trained
  if (rd.whileCond && F && F.condition(g, { text: rd.whileCond }, { src }) !== true) return false;   // K5: "… attacks while <condition>"
  const mine = evt.controller !== 'opp';
  const ag = mine ? g : ((evt.opp && evt.opp.game) || null);         // the attacking player
  if (!ag) return false;
  const once = key => { src.used = src.used || {}; const v = ag.seat + ':' + (ag.combatsBegun || 0); if (src.used[key] === v) return false; src.used[key] = v; return true; };
  if (event === 'attack' || event === 'unblocked' || event === 'enters_attacking') {
    const o = evt.obj; if (!o) return false;
    if (rd.saddled && !(ag.isSaddled && ag.isSaddled(o))) return false;
    if (rd.crewedBySrc && !(o.crewersKey === ag.turnKey && (o.crewersTurn || []).includes(src))) return false;
    const D = mine ? (evt.opp && evt.opp.game) || defOf(ag, o) : (evt.victim || defOf(ag, o));
    if (rd.self || rd.orAttached) {
      const isSelf = o === src && mine;
      const isAtt = (rd.orAttached && src.attachedTo === o) || (rd.orCommander && mine && !!o.isCommander);
      if (!isSelf && !isAtt) return false;
    } else if (rd.attached) {
      if (src.attachedTo !== o) return false;
    } else {
      if (rd.whose === 'you' && !mine) return false;
      if (rd.whose === 'opp' && mine) return false;
      if (rd.ownedByYou && ag.ownerSeat(o) !== g) return false;   // T326 (Jon Irenicus)
      if (!objOk(ag, rd, o, src, F)) return false;
    }
    if (rd.first && (o.attacksTurn || 0) > 1) return false;
    if (rd.alone) { const d = declared(ag); if (!(d.length === 1 && d[0] === o)) return false; }
    // (c5c34c, Canal Courier: rd.diffPlayers: the other attacks a player, and not the player this one attacks; a planeswalker is no player)
    if (rd.others) { const me = rd.diffPlayers ? (pwOf(ag, o) ? null : defOf(ag, o)) : null; if (rd.diffPlayers && !me) return false;
      const n = declared(ag).filter(x => x !== o && TE.objFits(ag, { alts: rd.others.alts, adj: rd.others.adj }, x, src, F) && (!rd.diffPlayers || (!pwOf(ag, x) && !!defOf(ag, x) && defOf(ag, x) !== me))).length; if (n < rd.others.n) return false; }
    if (!atFits(g, rd, ag, o, D, src)) return false;
    if (rd.n === 'some') return once('oa' + (src.def && src.def.name) + rd.hear[0] + JSON.stringify(rd.alts || ''));
    if (typeof rd.n === 'number' && rd.n > 1) {
      const fit = declared(ag).filter(x => (rd.whose !== 'you' || mine) && objOk(ag, rd, x, src, F) && atFits(g, rd, ag, x, mine ? defOf(ag, x) : defOf(ag, x), src));
      if (fit.length < rd.n) return false;
      return once('on' + (src.def && src.def.name) + JSON.stringify(rd.alts || ''));
    }
    return true;
  }
  if (event === 'you_attack') {
    if (!mine) return false;
    if (rd.withSelf) { const d = declared(ag); return d.includes(src) && d.some(x => x !== src && objOk(ag, rd, x, src, F)); }
    if (rd.selfOrCommander) return declared(ag).some(x => x === src || !!x.isCommander);   // K5
    if (rd.allOf) { const d = declared(ag); return d.length > 0 && ag.bf.filter(x => x.zone === 'battlefield' && !x.phasedOut && (x.home || ag) === ag && ag.isCreature(x) && TE.objFits(ag, rd.allOf, x, src, F)).every(x => d.includes(x)); }   // T326 (Mob Mentality)
    if (rd.totalPower) return declared(ag).reduce((s, x) => s + Math.max(0, ag.chars(x).power), 0) >= rd.totalPower;   // K5
    if (rd.n === 1 && !rd.alts) return true;
    const fit = declared(ag).filter(x => objOk(ag, rd, x, src, F)).length;
    return rd.exact ? fit === rd.n : fit >= (rd.n === 'some' ? 1 : rd.n);
  }
  if (event === 'player_attacks') {
    if (rd.by === 'you' && !mine) return false;
    if ((rd.by === 'opp' || rd.by === 'other') && mine) return false;
    if (typeof rd.n === 'number' && rd.n > 1 && (evt.amount || declared(ag).length) < rd.n) return false;
    if (rd.oppAttacked && !declared(ag).some(x => !pwOf(ag, x) && defOf(ag, x) && defOf(ag, x) !== g)) return false;   // T326 day C
    return true;
  }
  if (event === 'player_attacked') {
    const D = mine ? evt.opp && evt.opp.game : evt.victim;          // the player attacked (once per player per combat, 603.2c)
    if (!D) return false;
    if (rd.by === 'you' && !mine) return false;
    if ((rd.by === 'opp' || rd.by === 'other') && mine) return false;
    const atD = declared(ag).filter(x => defOf(ag, x) === D);
    if (rd.at === 'enchanted') { if (D !== src.enchantsPlayer) return false; }
    else if (rd.at === 'you') { if (D !== g || !atD.some(x => !pwOf(ag, x))) return false; }
    else if (rd.at === 'youOrPw') { if (D !== g) return false; }
    else if (rd.at === 'pwYou') { if (D !== g || !atD.some(x => pwOf(ag, x))) return false; }
    else if (rd.at === 'player') { if (!atD.some(x => !pwOf(ag, x))) return false; }
    else if (rd.at === 'yourOpp') { if (D === g) return false; }
    else if (rd.at === 'initiative') { if (!(g.table && g.table.initiative === D) || !atD.some(x => !pwOf(ag, x))) return false; }
    else if (rd.at === 'monarch') { if (!D.you.monarch || !atD.some(x => !pwOf(ag, x))) return false; }
    else if (rd.at === 'mostLife' || rd.at === 'moreLife') { if (!atFits(g, rd, ag, atD.find(x => !pwOf(ag, x)), D, src)) return false; }
    if ((typeof rd.n === 'number' && rd.n > 1) || rd.alts) {   // (K5: "with one or more equipped creatures": n 1 with a filter)
      const n = atD.filter(x => (rd.at === 'you' || rd.at === 'player' ? !pwOf(ag, x) : true) && (!rd.alts || objOk(ag, rd, x, src, F))).length;
      if (n < (typeof rd.n === 'number' ? rd.n : 1)) return false;
    }
    return true;
  }
  return false;
}

// T326 day D (Frenzied Gorespawn: "Whenever one or more creatures attack one of your opponents, those creatures gain menace"):
// the creatures declared attacking g's opponents (players, not planeswalkers) this combat, the attacking player's (evt)
function attackersAtOpps(g, rd, evt) {
  if (!rd || rd.at !== 'yourOpp' || rd.n !== 'some' || !evt) return null;
  const ag = evt.controller !== 'opp' ? g : ((evt.opp && evt.opp.game) || null);
  if (!ag) return null;
  return declared(ag).filter(x => (rd.pwToo || !pwOf(ag, x)) && defOf(ag, x) && defOf(ag, x) !== g);   // (rd.pwToo: "or a planeswalker they control", Frontier Warmonger)
}
// (twin-a3 a2248 game 10, Sabotage Strategist: "Whenever one or more creatures attack you, those creatures get -1/-0 until end of
// turn"): "those creatures" of a "one or more … attack <whom>" trigger: the attacking player's declared attackers that fit it
function attackersAt(g, rd, evt, src, F) {
  if (!rd || rd.n !== 'some' || !rd.at || rd.at === 'yourOpp' || rd.self || rd.attached || !rd.alts || !evt) return null;
  const mine = evt.controller !== 'opp', ag = mine ? g : ((evt.opp && evt.opp.game) || null);
  if (!ag || (rd.whose === 'you' && !mine) || (rd.whose === 'opp' && mine)) return null;
  return declared(ag).filter(x => objOk(ag, rd, x, src, F) && atFits(g, rd, ag, x, defOf(ag, x), src));
}
/** trip3 (Gideon, the Oathsworn): "whenever you attack with two or more non-Gideon creatures, … each of those creatures": your
 *  declared attackers the trigger's words name (null when it is not that shape) */
function attackersYours(g, rd, src, F) {
  if (!rd || rd.by !== 'you' || typeof rd.n !== 'number' || rd.at) return null;
  if (!rd.alts) return declared(g);   // (house A16, Love on the Battlefield: "you attack with exactly two creatures, those creatures …")
  return declared(g).filter(x => objOk(g, rd, x, src, F));
}
module.exports = { read, parse, fits, EVENTS, attackersAtOpps, attackersAt, attackersYours };
