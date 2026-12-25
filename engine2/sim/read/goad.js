'use strict';
// Reader for the part goad (P26c, 10 Dec): what is goaded, by whom and for how long (701.15), read once when the card is
// loaded. effects.js OPS.goad (and Game#_auraLand / Game#mustAttackNow for an Aura's or Equipment's host) read e.rd only:
//
//   form   'target'   "goad [up to N / X] target creature[s] [whose]" (targets chosen as it goes on the stack)
//          'it'       the creature(s) an earlier effect of the ability acted on: "goad it / them / that creature / those
//                     creatures", "tap target creature … and goad it", "untap and goad that creature"
//          'all'      "goad all / each creature[s] [whose]" (each creature at resolution; none is targeted); rd.suspected:
//                     "goad all suspected creatures" (only those suspected)
//          'per_opp'  "for each opponent, goad [up to one] target creature that player controls" (one target per opponent)
//          'host'     "enchanted / equipped creature … is goaded" (rd.attach 'enchanted' | 'equipped'): goaded by the
//                     controller of the Aura or Equipment for as long as it is attached
//          'tokens'   "the token(s) … goaded for the rest of the game" (the tokens the ability just made; forever)
//   whose  'any' | 'opp' (an opponent controls / your opponents control / you don't control) | 'that_player' (the player of
//          the trigger: "that player controls") | 'defending' (defending player controls) | 'target_player' ("each creature
//          target player controls")
//   n      how many targets (form 'target'): a number, or 'x' (the X paid)
//   upTo   "up to"            may   "you may goad"
//   forever  "for the rest of the game" (otherwise until the goading player's next turn, 701.15a)
//   unread the words, when not understood (the handler records a gap and does nothing)

const { lc, num, assign, sentences } = require('./clauses');

const GOAD = /\bgoad(?:s|ed)?\b/;
const WHOSE = [
  [/^$/, 'any'], [/^(?:an opponent controls|your opponents control|you don'?t control)$/, 'opp'],
  [/^(?:that player|that opponent) controls$/, 'that_player'], [/^defending player controls$/, 'defending'],
  [/^target player controls$/, 'target_player'],
];
const whoseOf = w => { for (const [re, k] of WHOSE) if (re.test(w)) return k; return null; };

function readWords(s, xOk) {
  let m, may = false;
  s = s.replace(/^then /, '').replace(/^you may /, () => { may = true; return ''; }).trim();
  const forever = /\bfor the rest of the game$/.test(s);
  // "goad up to one target creature you don't control and put a +1/+1 counter on this creature": the other half is put_counter's
  s = s.replace(/^(goad (?:up to one )?target creature[a-z' ]*?) and put .+$/, '$1');
  // "goad each creature that had a double strike counter / counters put on it this way": the creatures the counter effect
  // before it acted on (its target, or each player's choice)
  if (/^(?:.*?,? then )?goad each creature that had (?:an? [a-z0-9+/ -]+ counter|counters) put on it this way$/.test(s)) return { form: 'it', whose: 'any', may, forever, counterWay: true };   // (house A22: counterWay, every creature the put reached, an overloaded one too)
  // T326 (Fell Beast's Shriek): "Tap and goad the chosen creatures." the tap's picks (read/tap.js 'opp_choice', ctx.last)
  if (/^tap and goad the chosen creatures$/.test(s)) return { form: 'it', whose: 'any', may, forever };
  // T326: "Other creatures with the same name as this creature are goaded" (Mocking Doppelganger's copy exception, 707.9a):
  // while it is on the battlefield, by its controller (Game#sameNameGoader; set on the copy by Game#_entered, def.goadsSameName)
  if (/^other creatures with the same name as this creature are goaded$/.test(s)) return { form: 'same_name', whose: 'any', forever: false };
  // T326: "Choose a creature card name, then goad all creatures with a name chosen for this enchantment." (Day of the Moon): each
  // chapter adds a name to the Saga's list (obj.namesChosen); every creature with any of them is goaded
  if (/^choose a creature card name, then goad all creatures with a name chosen for this (?:enchantment|saga|permanent)$/.test(s)) return { form: 'named', whose: 'any', may: false, forever: false, ownQual: true };
  // T326: "Creatures your opponents control with power less than ~'s power are goaded" (Baeloth Barrityl): while it is on the
  // battlefield, by its controller, each opposing creature whose power is less than its own (Game#sameNameGoader, def.goadsLessPower)
  if (/^creatures your opponents control with power less than (?:~|this creature)'s power are goaded$/.test(s)) return { form: 'less_power', whose: 'opp', forever: false };
  // T326 (Koloth, Tribble Hunter): "All Tribbles get +1/+0 and are goaded": every creature of that type, each player's own included
  // (701.15b), while the source is on the battlefield, by its controller (Game#sameNameGoader, def.goadsType); the pump is pump's
  if ((m = /^all ([a-z]+?)s (?:get [+-]\d+\/[+-]\d+ and )?are goaded$/.exec(s))) return { form: 'type_all', type: m[1], whose: 'any', forever: false };
  // the Aura's or Equipment's host
  if ((m = /^(enchanted|equipped) creature\b(?:[^.]*?,)?(?:[^.]*? and)? is goaded$/.exec(s))) return { form: 'host', attach: m[1], whose: 'any', forever: false };
  // T326 (Jon Irenicus, Shattered One): "It's goaded for the rest of the game and it gains "This creature can't be sacrificed."": the creature
  // just given (ctx.last), forever; the quoted ability is read/grant_ability.js's no_sac
  if (/^it'?s goaded for the rest of the game and it gains "this creature can'?t be sacrificed\.?"$/.test(s)) return { form: 'it', whose: 'any', may: false, forever: true };
  // tw (Dack Fayden, Helping Hand: "Put those creature cards onto the battlefield, then shuffle. They're goaded for the rest of the game."): what the step before put there
  if (/^(?:they'?re|they are) goaded for the rest of the game$/.test(s)) return { form: 'it', whose: 'any', may: false, forever: true };
  if (/^the tokens? (?:are|is) goaded for the rest of the game$/.test(s)) return { form: 'tokens', whose: 'any', forever: true };
  // T326 (The War Games): "The tokens are goaded for as long as this Saga remains on the battlefield.": every token the chapter made, each
  // player's (701.15b: yours too), while the Saga stays (effects.js: goad.aura = the Saga, as an Aura's goad: Game#mustAttackNow)
  // T326 (Hot Pursuit): "As long as this enchantment remains on the battlefield, that creature is also goaded.": what the step before it
  // suspected (ctx.last), goaded while this permanent stays (goad.aura = it)
  if (/^as long as this (?:enchantment|artifact|creature|permanent) remains on the battlefield, that creature is also goaded$/.test(s)) return { form: 'it', whose: 'any', may: false, forever: false, whileSrc: true, condRead: true };
  if (/^the tokens? (?:are|is) goaded for as long as (?:this (?:saga|enchantment|permanent)|~) remains on the battlefield$/.test(s)) return { form: 'tokens', whose: 'any', forever: false, whileSrc: true, condRead: true };
  // T326 (Vislor Turlough): "you may have an opponent gain control of it. If you do, it's goaded for as long as they control it": what the
  // give before it moved (ctx.last), goaded by you while that player controls it (goad.whileCtl: Game#mustAttackNow, table.js)
  // T326 (Immortal Obligation): "For as long as that creature has a duty counter on it, it is goaded, can't attack you or a permanent you
  // control, and can't block creatures you control.": what the reanimate before it returned (ctx.last), goaded by you while the counter
  // stays (goad.whileCtr), and bound to you (o.duty: Game#lockAttackWhy, Table#noBlockYours) for as long
  if ((m = /^for as long as that creature has an? ([a-z]+) counter on it, it is goaded, can'?t attack you or a permanent you control, and can'?t block creatures you control$/.exec(s))) return { form: 'it', whose: 'any', may: false, forever: false, whileCtr: m[1], duty: true, condRead: true };
  if (/^(?:if you do, )?it'?s goaded for as long as they control it$/.test(s)) return { form: 'it', whose: 'any', forever: false, whileCtl: true, condRead: true };
  // c5c34c (Kang, Suspicious Captain): "When ~ enters, choose target creature an opponent controls. ~ and that creature are goaded for as
  // long as you control ~.": the target and this creature, while this creature stays on the battlefield under your control
  // (effects.js goad alsoSelf / whileYouSrc: goad.aura + goad.auraCtl)
  if (/^~ and that creature are goaded for as long as you control ~$/.test(s)) return { form: 'target', whose: 'opp', n: 1, upTo: false, may: false, forever: false, alsoSelf: true, whileYouSrc: true, condRead: true };
  // tw (Reverend Mother Jessica): "for each opponent, tap up to one target creature that player controls with lesser power and goad it": what the tap took
  if (/^for each opponent, tap up to one target creature that (?:player|opponent) controls(?: with lesser power)? and goad it$/.test(s)) return { form: 'it', whose: 'any', may, forever };
  if ((m = /^for each opponent, goad (up to one )?target creature that (?:player|opponent) controls$/.exec(s))) return { form: 'per_opp', whose: 'that_player', upTo: !!m[1], n: 1, may, forever };
  if ((m = /^goad (?:(up to) (one|two|three|four|five|x|\d+) )?target creatures?(?: (.+))?$/.exec(s))) {
    const whose = whoseOf(m[3] || ''); if (!whose || whose === 'target_player') return null;
    if (m[2] === 'x' && !xOk) return null;   // X from words elsewhere (Galvanizing Tenor)
    if (m[2] === 'x') return { form: 'target', whose, n: 'x', upTo: !!m[1], may, forever };   // T60: the monstrosity X (701.37b; Game ctx.x from evt.monstrousX): Death Kiss
    const n = m[2] ? num(m[2]) : 1;
    // e2: "target creature that player controls" read whole here (the handler's whoseOk); the data's rewording of it ("creature
    // that damaged player controls") is this reading's own qualifier, not one filter.js must read
    if (whose === 'that_player' && m[3]) return { form: 'target', whose, n, upTo: !!m[1], may, forever, ownQual: true };
    return { form: 'target', whose, n, upTo: !!m[1], may, forever };
  }
  // c5 (Slicer, Hired Muscle): "if you do, untap ~, goad it, and it can't be sacrificed this turn": the source itself, given to that
  // player just before (the untap and the sacrifice ban are read/untap.js's and read/restriction.js's)
  if (/^if you do, untap ~, goad it, and it can'?t be sacrificed this turn$/.test(s)) return { form: 'self', whose: 'any', may: false, forever: false };
  if (/^goad (?:it|them|that creature|those creatures)$/.test(s) || /^(?:tap|untap|put a \+1\/\+1 counter on) (?:(?:up to one )?target creature(?: [a-z' ]+)?|that creature) and goad (?:it|them)$/.test(s)
    || /^untap and goad (?:that creature|it)$/.test(s) || /^untap all attacking creatures and goad them$/.test(s)) return { form: 'it', whose: 'any', may, forever };
  // "Then goad all suspected creatures" (701.60): each suspected creature at resolution, whoever controls it (Nelly Borca)
  // T326 (Kaima, the Fractured Calm): "goad each creature your opponents control that's enchanted by an Aura you control"
  if (/^goad (?:all|each) creatures? your opponents control that'?s enchanted by an aura you control$/.test(s)) return { form: 'all', whose: 'opp', encYourAura: true, ownQual: true, may, forever };
  if (/^goad (?:all|each) suspected creatures?$/.test(s)) return { form: 'all', whose: 'any', suspected: true, ownQual: true, may, forever };
  if ((m = /^goad (?:all|each) creatures?(?: (.+))?$/.exec(s))) {
    const whose = whoseOf(m[1] || ''); if (!whose || whose === 'defending') return null;
    return { form: 'all', whose, may, forever };
  }
  // Kardur, Doomscourge: the same requirement as goading each of them (701.15b), until your next turn
  if (/^(?:until your next turn, )?creatures your opponents control attack each combat if able and attack a player other than you if able$/.test(s)) return { form: 'all', whose: 'opp', may: false, forever: false };
  return null;
}

// No words of its own and none in the ability (engine-made effects, Arena's dungeon room): the IR's fields say it.
function fieldsOnly(e, a) {
  if (a && lc(a.text)) return null;
  const t = e.target || {}, o = t.object || {};
  const whose = o.controller === 'opp' || t.who === 'each_opponent' ? 'opp' : 'any';
  if (o.all) return { form: 'all', whose: 'opp', may: false, forever: e.duration === 'permanent' };
  if (t.n_targets) return { form: 'target', whose, n: t.n_targets, upTo: !!t.up_to, may: false, forever: e.duration === 'permanent' };
  return null;
}

function read(e, a, def, clause) {
  if (!e || e.op !== 'goad') return null;
  const nm = lc(def && def.name), short = nm.split(/,| \/\/ /)[0].trim();
  let s = lc(clause != null ? clause : e.text).replace(/\.$/, '');
  // a granted ability ('Sliver creatures you control have "When this creature enters, goad target creature …"'): its own
  // words, read as the ability the grant gives (its trigger head cut)
  { const q = /^[^"]* (?:have|has|gain|gains) "([^"]+)"\.?$/.exec(s); if (q) { const inner = sentences(q[1]).map(x => x.replace(/\.$/, '')).filter(x => GOAD.test(x)); if (inner.length === 1) s = inner[0]; } }
  // T326: a sentence that ends in a quoted one ('… creates a 4/2 Pirate token with "This token can't block." The token is goaded
  // for the rest of the game', Nettling Nuisance): the split clauses missed the end at '." ': the goad's own sentence after it
  if (/\.["”]\s+/.test(s)) { const ps = s.split(/(?<=\.["”])\s+/).slice(1).filter(x => GOAD.test(x)); if (ps.length === 1 && !/["“”]/.test(ps[0])) s = ps[0].replace(/\.$/, ''); }
  if (nm) s = s.split(nm).join('~'); if (short && short.length > 3) s = s.split(short).join('~');
  const monX = !!(a && /^when (?:this creature|~) becomes monstrous, /i.test(String(a.text || '').replace(nm ? new RegExp(nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : /$^/, '~')) && /\bmonstrosity x\b/i.test(String(def && def.text || '')));
  const key = s + '|' + ((def && def.name) || '') + (monX ? '|monX' : '');
  if (e.rd && e.rd.key === key) return e.rd;
  // T60: "When this creature becomes monstrous, goad up to X target …" on a card with Monstrosity X: X is the monstrosity X
  // t326 (Galvanizing Tenor): "…, where x is the number of opponents you attacked this turn": X counted as it resolves (effects.js goad n 'opps_attacked')
  let oppsX = false; { const bx = /, where x is the number of opponents you attacked this turn$/; if (bx.test(s)) { s = s.replace(bx, ''); oppsX = true; } }
  const rd = (s ? readWords(s, monX || oppsX) : fieldsOnly(e, a)) || { unread: s || lc(a && a.text) || '(no words)' };
  if (oppsX && rd.n === 'x') rd.n = 'opps_attacked';
  rd.key = key;
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}

/** The goad effects of one ability, each read from its clause. */
function readAbility(a, def) {
  if (!a) return;
  const m = assign(a, 'goad', GOAD);
  for (const [e, c] of m) read(e, a, def, c.clause || c.own);
}

function parse(def) {
  if (!def) return def;
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) readAbility(rec && (rec.a || rec), def);
  // an Aura or Equipment whose host is goaded (Game#_auraLand, Game#mustAttackNow)
  def.goadsHost = null;
  for (const rec of def.statics || []) for (const e of (rec.a && rec.a.effects) || []) if (e && e.op === 'goad' && e.rd && e.rd.form === 'host') def.goadsHost = e.rd.attach;
  // the data sometimes leaves the goad out of an Aura's or Equipment's static ("Enchanted creature gets +2/+2 and is goaded"
  // filed as the pump only): its own sentence still says so
  def.goadsType = undefined;
  for (const rec of def.statics || []) for (const e of (rec.a && rec.a.effects) || []) if (e && e.op === 'goad' && e.rd && e.rd.form === 'type_all') def.goadsType = e.rd.type;
  def.goadsLessPower = (def.statics || []).some(rec => ((rec.a && rec.a.effects) || []).some(e => e && e.op === 'goad' && e.rd && e.rd.form === 'less_power')) || undefined;
  if (!def.goadsHost) for (const rec of def.statics || []) for (const sx of sentences(rec.a && rec.a.text)) { const r = /\bgoaded$/.test(sx.replace(/\.$/, '')) ? readWords(sx.replace(/\.$/, '')) : null; if (r && r.form === 'host') def.goadsHost = r.attach; }
  return def;
}
module.exports = { read, parse, readWords, readAbility };
