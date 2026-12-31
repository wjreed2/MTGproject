'use strict';
// The pump part (P2): what "<who> gets +N/+N <until …>" says, read ONCE from the card's words into plain fields on the
// effect (e.rd). The pump handler (effects.js OPS.pump, doublePT) and the static P/T path (game.js continuous / _chars /
// Table#crossEffects) read e.rd only: no regex on card text there.
//
// e.rd = {
//   key        what it was read from (an effect copied with other numbers or words is read again)
//   p, t       [fixed, per]: the change is fixed + per * A, A = F.quantity(e.n) ("+X/+0": [0, 1] / [0, 0]; "-2/-2": [-2, 0] /
//              [-2, 0]; "+1/+0 for each": [0, 1] / [0, 0]). The amount is worked out once, as the effect resolves (608.2h),
//              and kept; a static ability's is worked out again whenever it is applied (611.3a).
//   amount     true when A is needed (an X in the numbers, or "for each")
//   perTarget  'power' | 'toughness': the amount is that of each creature it applies to ("where X is that creature's power")
//   n          the amount to count when the data gave the effect none (else e.n): "where X is …", "for each …", or the X paid
//   double     null | { power, toughness, scope: 'each' | 'each_other' | 'one' } ("double the power [and toughness] of …",
//              701.10e/f: it gets +X/+0 where X is its power)
//   until      'eot' | 'permanent' | 'next_turn' | 'combat' (until end of combat: Game#addMod)
//   onePlayer  "creatures defending player / target opponent / target player controls": that one player's creatures
//   targetWord the words say "target creature" (a shrink aimed at one creature)
//   youControl the words say "you control"
//   aura       null | { p, t, own, clause }: a bestow card's "If it's an Aura, enchanted creature gets +P/+T until end of turn
//              instead" (own: this effect's own words; clause: the effect IS that clause)
//   selfOnlyIf a subtype: "<A>s you control and other <B>s you control get …" — the source gets it only if it is an <A>
//   host       'equipped creature' | 'enchanted creature' | …: the bonus is the host's (the data gave the effect no target)
//   unread     the words when they are not understood: the handler records a gap and does nothing
// }
const PT = /([+\-−–])(\d+|x|y)\/([+\-−–])(\d+|x|y)/ig;
const DOUBLE = /\b(?:double|triple) (?:the )?(power and toughness|power|toughness) of (each other creature you control|each creature you control|each other [a-z]+ you control|each [a-z]+ you control|target creature|it|that creature|this creature)\b|\b(?:double|triple) ([^.,]*?)'s? (power and toughness|power|toughness)\b|\b(?:double|triple) (its) (power and toughness|power|toughness)\b/i;
const AURA_INSTEAD = /if (?:it'?s|this permanent is) an aura, enchanted creature gets ([+-]\d+)\/([+-]\d+) until end of turn instead/i;
const sgn = s => (s === '+' ? 1 : -1);

function untilOf(e, words) {
  // T80: "it gets +2/+0 until end of combat" (Murk Dwellers): ends as this combat ends, not at cleanup (Game#addMod 'combat')
  if (/\buntil end of combat\b/i.test(String(e.text || '')) && !/\buntil end of turn\b/i.test(String(e.text || ''))) return 'combat';
  if (e.duration === 'permanent' || e.duration === 'while_condition') return 'permanent';
  if (e.duration === 'until_your_next_turn') return 'next_turn';
  if (!e.duration && /\buntil your next turn\b/i.test(words)) return 'next_turn';
  return 'eot';
}

// P/T changes in some words, leaving out counter names ("for each +1/+1 counter on it").
// The sentence of `text` around position `at` (-1: the whole text), with quoted abilities that do not hold `at` left out.
function sentenceAt(text, at) {
  const t = String(text || '');
  if (at < 0) return t.replace(/"[^"]*"?/g, ' ');
  let lo = 0, hi = t.length, q = -1;
  for (let i = 0; i < at; i++) if (t[i] === '"') q = q < 0 ? i : -1;                 // inside a quote: q = where it opens
  if (q >= 0) { lo = q + 1; const c = t.indexOf('"', at); hi = c < 0 ? t.length : c; }
  const seg = t.slice(lo, hi), k = at - lo;
  const start = Math.max(seg.lastIndexOf('. ', k) + 1, 0), endRel = seg.slice(k).search(/\.(\s|$)/), end = endRel < 0 ? seg.length : k + endRel;
  return seg.slice(start, end).replace(/"[^"]*"?/g, ' ');
}

function exprs(s) { const t = String(s || ''); return [...t.matchAll(PT)].filter(m => !/^\s*counters?\b/i.test(t.slice(m.index + m[0].length)) && !/\binstead of\s*$/i.test(t.slice(0, m.index))); }

const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5 };
const COLOUR = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G', colorless: null };

// One amount in words → a spec the handler counts with (values()): a formula F.quantity reads, a card's power or toughness
// (an exiled card: the one exiled with this permanent, or by this ability), a count of lands of one kind a player controls.
function amountSpec(w) {
  w = String(w || '').trim().replace(/[.,]$/, '');
  let m;
  if ((m = /^(?:the )?exiled (?:creature )?card's (power|toughness)$/i.exec(w))) return { stat: m[1].toLowerCase(), of: 'exiled' };
  if ((m = /^its (power|toughness)$/i.exec(w))) return { stat: m[1].toLowerCase(), of: 'same' };
  if ((m = /^the number of (snow )?(lands?|[a-z]+s) (defending player|its controller|you) controls?$/i.exec(w))) return { lands: { snow: !!m[1], kind: m[2].toLowerCase().replace(/s$/, '') }, whose: m[3].toLowerCase() };
  return { n: { kind: 'variable', formula: w } };
}
// "+X/+Y, where X is A[,] and Y is B" / "If that creature is attacking, X is A. Otherwise, X is B. Y is equal to X or to enchanted
// creature's toughness minus 1, whichever is smaller."
function twoAmounts(words) {
  let m = /\bwhere x is (.+?),? and y is (.+?)(?:\.|$)/i.exec(words);
  if (m) { const x = amountSpec(m[1]), y = amountSpec(m[2]); if (y.of === 'same' && x.of) y.of = x.of; return { x, y }; }
  m = /\bif that creature is attacking, x is (.+?)\. otherwise, x is (.+?)\. y is equal to x or to (?:enchanted|that) creature's toughness minus 1, whichever is smaller/i.exec(words);
  if (m) return { x: { ifAttacking: amountSpec(m[1]), otherwise: amountSpec(m[2]) }, y: { minX: true, toughnessMinus: 1 } };
  return null;
}

/** Read one pump effect. `abilityText` = the words of the ability it belongs to (used when the effect has none of its own). */
function readOne(e, abilityText) {
  const own = String(e.text || '').trim(), at = String(abilityText || '').trim();
  const words = own || at;
  const rd = { key: keyOf(e), p: [0, 0], t: [0, 0], amount: false, double: null, until: untilOf(e, words), onePlayer: false, targetWord: false, youControl: false, aura: null };
  // tw a30 game 11 (Sylvan Awakening): "Until your next turn, all lands you control become 2/2 Elemental creatures with reach, indestructible,
  // and haste. They're still lands." filed as a pump of lands: what they become is a type change (effects.js pump rd.animate: change_type
  // with the ability's whole sentence; the keyword grants beside it give what it already gives)
  if (/^all lands you control become \d+\/\d+ [a-z ]+ creatures$/i.test(own) && /\bthey'?re still lands\.?$/i.test(at)) { rd.animate = at; return rd; }
  // (Stuffed Bear: "This artifact becomes a 4/4 green Bear artifact creature until end of turn."; Nissa, Sage Animist: "They become 6/6
  // Elemental creatures. They're still lands."): the same, on itself or on the step before's objects
  if (/^(?:this (?:artifact|land|permanent|enchantment)|~) becomes an? \d+\/\d+ [a-z ]*\bcreature(?: with [a-z ,]+)?(?: until end of turn)?\.?$/i.test(own)
    || /^they become \d+\/\d+ [a-z ]+ creatures\. they'?re still lands\.?$/i.test(own)) { rd.animate = own; return rd; }
  /* c5c34c (Joint Assault): "Target creature gets +2/+2 until end of turn. If it's paired with a creature, that creature also gets +2/+2 until
     end of turn.": the target's soulbond mate (702.95), if it has one (effects.js pump rd.pairMate; the condition is this reading's) */
  if (/^that creature also gets \+2\/\+2 until end of turn\.?$/i.test(own) && e.condition && /^if it'?s paired with a creature$/i.test(String(e.condition.text || '').trim()) && /^target creature gets \+2\/\+2 until end of turn\. if it'?s paired with a creature, that creature also gets \+2\/\+2 until end of turn\.?$/i.test(at)) { rd.p = [2, 0]; rd.t = [2, 0]; rd.pairMate = true; rd.condRead = true; return rd; }
  // T326 (Sigardian Zealot): "choose any number of creatures with different powers. Each of them gets +X/+X, where X is this creature's
  // power": chosen as it resolves, no two with the same power (effects.js pump pickDistinct, as grant_keyword pick_distinct); the
  // grant beside it ("and gains vigilance") takes the same creatures (ctx.distinctPicks)
  if (/^choose any number of creatures with different powers\. each of them gets \+x\/\+x, where x is (?:this creature|~)'s power\.?$/i.test(own)) { rd.pickDistinct = 'power'; rd.selfPower = true; rd.ownQual = true; return rd; }
  // T326 (Celebr-8000, cards.js): the two dice and their table: effects.js pump rd.celebr
  if (/^for each result of 1, this creature gets \+1\/\+1 until end of turn\.?$/i.test(own) && /\broll two six-sided dice\. for each result of 1\b[^]*\bif you rolled doubles, it also gains double strike until end of turn\.[^]*• 2 — menace[^]*• 3 — vigilance[^]*• 4 — lifelink[^]*• 5 — flying[^]*• 6 — indestructible/i.test(at)) { rd.celebr = true; if (e.condition && /^for each result of 1$/i.test(String(e.condition.text || '').trim())) rd.condRead = true; return rd; }
  // T326 (Jace, Architect of Thought +1): "Until your next turn, whenever a creature an opponent controls attacks, it gets -1/-0
  // until end of turn": a watch on the opponents' attacks until your next turn (effects.js pump; Game#_emit oppAttackWatch)
  { const wm = /^until your next turn, whenever a creature an opponent controls attacks, it gets ([+\-−–]\d+)\/([+\-−–]\d+) until end of turn\.?$/i.exec(own);
    if (wm) { const n = x => +String(x).replace(/[−–]/, '-'); rd.watchAttack = { p: n(wm[1]), t: n(wm[2]) }; if (e.condition && /^whenever a creature an opponent controls attacks$/i.test(String(e.condition.text || '').trim())) rd.condRead = true; return rd; } }
  rd.onePlayer = (e.target && e.target.who === 'target_opponent') || /defending player|target (opponent|player) controls/i.test(own + ' ' + at);
  rd.targetWord = /\btarget creature\b/i.test(words);
  // (u mix444 g22, Death Match: "that creature's controller may have target creature of their choice get -3/-3", the ability's controller
  // aiming every shrink at the entering creature's side): the entering creature's controller chooses the target, or none (effects.js
  // pump rd.chooser 'evt_ctl')
  if (/^(?:that creature'?s|its) controller may have target creature of their choice get\b/i.test(own)) rd.chooser = 'evt_ctl';
  // c5c34c (Tribute to Urborg): "that creature gets an additional -1/-1 …" with no target of its own: the creature an earlier pump of the spell aimed at (effects.js)
  if (!e.target && /^that creature gets an additional [+-]\d+\/[+-]\d+ until end of turn$/i.test(String(e.text || '').trim())) rd.thatAdd = true;
  // T303 (Jazal Goldmane: "Attacking creatures you control get +X/+X …", filed with no 'all'): a plural subject with no "target"
  // in the words is every creature it names (effects.js pump: as an 'all' object), never one creature chosen
  if (e.target && e.target.object && !e.target.object.all && !e.target.object.or_self && !/\btargets?\b/i.test(own)
    && /^(?:until end of turn, )?(?:(?:other|attacking|blocking|tapped|untapped|nontoken|token|legendary|white|blue|black|red|green|colorless|artifact|enchantment|land|[A-Z][a-z]+) )*creatures (?:you control |your opponents control )?(?:each )?get [+\-−–]/i.test(own)
    && !/^(?:it|they|those|these|that|two|three|up to)\b/i.test(own)) rd.plural = true;
  // T40: "Whenever enchanted creature attacks, each other creature … gets +1/+1" (Martial Impetus): "other" is other than that
  // creature (the Aura's host), not the Aura (effects.js pump leaves the host out: rd.otherHost)
  if (/^whenever (?:enchanted|equipped) creature\b/i.test(at) && /(?<!for )\beach other creature\b[^.]*\bgets? [+\-−–]/i.test(words + ' ' + at)) rd.otherHost = true;
  // "Skeletons you control and other Zombies you control get +1/+1" (Death Baron): "other" is only the second group's, so the
  // source itself gets the bonus only if it is of the first group (the data keeps one subtype list and drops the "other").
  { const so = /^\s*([a-z]+?)(?:e?s)? you control and other ([a-z]+?)(?:e?s)? (?:creatures )?you control (?:each )?get [+\-−–]/i.exec(at || own);
    if (so) rd.selfOnlyIf = so[1].charAt(0).toUpperCase() + so[1].slice(1).toLowerCase(); }
  // "Equipped creature gets +1/+1 for each +1/+1 counter on this Equipment" with no target in the data (Lion Sash): the
  // bonus is the host's, not the Equipment's or Aura's own (a static with no filter falls back to its source).
  { const hm = !(e.target && e.target.object) && (/^(equipped|enchanted|fortified) (creature|permanent|land)\b/i.exec(own) || (!/^(?:this|it|~)(?!\w)/i.test(own) && /^(equipped|enchanted|fortified) (creature|permanent|land) gets\b/i.exec(at)));
    if (hm) rd.host = hm[1].toLowerCase() + ' ' + hm[2].toLowerCase(); }
  // T279: "Each other nonartifact creature gets -X/-X" (Winter, Cursed Rider) filed with no 'all' and no controller: every
  // creature on the table that fits (effects.js pump's table-wide branch), not only the controller's own
  { const o = e.target && e.target.object; if (o && !o.all && !o.controller && e.target.who === 'any' && !e.target.n_targets && /^each (?:other )?(?:non[a-z]+ |[a-z]+ )?creature gets? [+\-−–]/i.test(own) && !/\b(?:you|opponents?|that player|defending player) controls?\b/i.test(own)) rd.eachAll = true; }
  rd.youControl = /\byou control\b/i.test(String((e.target && e.target.object && e.target.object.text) || '') + ' ' + own);
  // c5c34c (Hand of Vecna): "equipped creature or a creature you control named Vecna gets +X/+X …": one of those, chosen as it
  // resolves (no target): the Equipment's host or a creature of yours with that name (effects.js pump hostOrNamed)
  { const hn = /^equipped creature or a creature you control named ([a-z][a-z' ,-]*)$/i.exec(String((e.target && e.target.object && e.target.object.text) || '').trim());
    if (hn) { rd.hostOrNamed = hn[1]; rd.ownQual = true; } }
  // t326 (Mirkwood Trapper): "that player chooses an attacking creature. It gets +2/+0" filed as the target words "attacking creature
  // chosen by that player": the attacking player picks one of their attackers as it resolves (no target; effects.js pump atkChosen)
  if (/^attacking creature chosen by that player$/i.test(String((e.target && e.target.object && e.target.object.text) || '').trim())) rd.atkChosen = true;
  { const m = AURA_INSTEAD.exec(own + ' ' + at);
    if (m) rd.aura = { p: +m[1], t: +m[2], own: AURA_INSTEAD.test(own), clause: !(e.target && e.target.object) && /^enchanted creature gets [^.]* instead\.?$/i.test(own) }; }
  // Doubling (701.10, tripling 701.11) — only from the effect's own words, or the ability's when the effect has none.
  { const m = DOUBLE.exec(words);
    // "double … X times" (Exponential Growth): doubled X times over, i.e. it gets (2^X - 1) times its power (701.10b, repeated)
    const tm = m && /^\s*[^.]*?\b(x|\d+|two|three) times\b/i.exec(words.slice(m.index + m[0].length));
    if (m) {
      const what = (m[1] || m[4] || m[6]).toLowerCase(), who = (m[2] || m[3] || m[5]).toLowerCase().trim();
      // whose: each (other) creature you control / each (other) <type> you control (the data's filter) / one target or "it" /
      // the card itself ("double Tifa Lockhart's power", "this creature's") / the creature it is attached to
      const scope = /^each other /.test(who) ? 'each_other' : /^each /.test(who) ? 'each' : /^(?:target creature|it|that creature|its)$/.test(who) ? 'one'
        : /^(?:equipped|enchanted) creature$/.test(who) ? 'host' : 'self';
      rd.double = { power: /power/.test(what), toughness: /toughness/.test(what), scope, k: /^triple/i.test(m[0]) ? 2 : 1 };   // tripling: +2X (701.11b)
      if (tm) rd.double.times = /^x$/i.test(tm[1]) ? 'x' : (NUMW[tm[1].toLowerCase()] || +tm[1]);
      return rd;
    } }
  // Switching a creature's power and toughness (layer 7d, 613.4d): applied after every other change to them.
  if (!e.pump && /\bswitch\b[^.]*\bpower and toughness\b/i.test(words)) { rd.switch = true; return rd; }
  // A colour change the data filed as a pump ("Target creature becomes the color or colors of your choice", "… become white
  // until end of turn"): layer 5 (613.1e), it replaces the creature's colours for the duration.
  { const cm = /\bbecomes? (?:the colou?r or colou?rs of your choice|(white|blue|black|red|green|colorless)(?: and (white|blue|black|red|green))?)\b/i.exec(words);
    if (!e.pump && cm) { rd.colour = cm[1] ? [cm[1], cm[2]].filter(Boolean).map(c => COLOUR[c.toLowerCase()]).filter(c => c !== undefined) : 'choose'; rd.colourAny = /\bone or more target\b/i.test(words); return rd; } }
  // "… crews Vehicles [and saddles Mounts] as though its power were N greater" (Dynamite Diver): not a pump; read where crew and
  // saddle add up power (Game#crewPower).
  { const cw = /\b(?:saddles mounts and )?crews vehicles(?: and saddles mounts)? as though its power were (\d+) greater\b/i.exec(words);
    // (T211: the data also files it as a +N/+0 pump with the crew words as its condition (Hotshot Mechanic): the same reading
    // when no "gets" is in the words; the condition is this reading's own)
    if (cw && (!e.pump || !/\bgets?\b/i.test(words))) { rd.crewBonus = +cw[1]; if (e.condition && /^crews vehicles|^for purposes of saddling mounts and crewing vehicles$/i.test(String(e.condition.text || '').trim())) rd.condRead = true; return rd; } }   // (T326: Cloudspire Captain's condition)
  // The numbers: this effect's own words first; then the data's; then the ability's words when they hold exactly one.
  let m = exprs(own)[0], from = own;
  if (!m && !e.pump) { const xs = exprs(at), ds = new Set(xs.map(x => x[0].toLowerCase())); if (ds.size === 1) { m = xs[0]; from = at; } }
  // "for each" counts only in the sentence that gives the numbers, and not in another quoted ability ("This ability costs {1}
  // less to activate for each …", Biorganic Carapace's granted "draw a card for each …"); inside a quoted ability that holds the
  // numbers (Veteran's Armaments, an emblem), that quote's sentence.
  let sentence;
  if (m && from === own && own && at.includes(own)) sentence = sentenceAt(at, at.indexOf(own) + m.index);   // the clause inside its sentence (Pyretic Charge: "For each card discarded this way, creatures you control get +1/+0")
  else if (m) sentence = sentenceAt(from, m.index);
  else if (e.pump && !exprs(own).length && exprs(at).length) {
    // the ability's sentence whose numbers are the data's (Lethal Exploit: "-2/-2 …. It gets an additional -1/-1 … for each …")
    const xs = exprs(at), num = x => sgn(x[1]) * +x[2] + '/' + sgn(x[3]) * +x[4];
    const same = xs.filter(x => !/x|y/i.test(x[2] + x[4]) && num(x) === (+e.pump.p || 0) + '/' + (+e.pump.t || 0));
    sentence = sentenceAt(at, (same.length === 1 ? same[0] : xs[0]).index);
  }
  else sentence = sentenceAt(words, -1);
  if (m) {
    const side = (s, v) => { const l = v.toLowerCase(); if (l === 'x') return [0, sgn(s)]; if (l === 'y') return null; return [sgn(s) * +v, 0]; };
    // "+X/+Y" / "-X/-Y": two amounts (Aspect of Wolf, Bioplasm, Phyrexian Ingester, Snowblind)
    if (/^y$/i.test(m[4]) && /^x$/i.test(m[2])) {
      const xy = twoAmounts(own) || twoAmounts(at);
      if (!xy) { rd.unread = words; return rd; }
      rd.p = [0, sgn(m[1])]; rd.t = [0, 0, sgn(m[3])]; rd.amount = true; rd.xs = xy.x; rd.ys = xy.y;
      return rd;
    }
    const p = side(m[1], m[2]), t = side(m[3], m[4]);
    if (!p || !t) { rd.unread = words; return rd; }
    const hasX = p[1] !== 0 || t[1] !== 0;
    if (hasX) { rd.p = p; rd.t = t; rd.amount = true; }
    else if (/\bfor each\b/i.test(sentence)) { rd.p = [0, p[0]]; rd.t = [0, t[0]]; rd.amount = true; rd.byEach = true; }
    else { rd.p = p; rd.t = t; }
  } else if (e.pump) {
    const p = +e.pump.p || 0, t = +e.pump.t || 0;
    if (e.n && /^[a-z]+$/i.test(words)) { rd.p = [0, p]; rd.t = [0, t]; rd.amount = true; }   // a keyword the data spelled out: Melee (702.121a), its count
    else if (/\bfor each\b/i.test(sentence) || /\bfor each\b/i.test(sentenceAt(own, -1))) { rd.p = [0, p]; rd.t = [0, t]; rd.amount = true; rd.byEach = true; }
    else { rd.p = [p, 0]; rd.t = [t, 0]; }
  } else { rd.unread = words || '(no words)'; return rd; }
  // An amount the data gave nothing to count with: the words' own "where X is …" / "for each …", else the X paid (107.3a).
  // "where X is that creature's power" / "its toughness": counted on each creature it gives the bonus to.
  { const f = String(((rd.n || e.n || {}).formula) || (/\bwhere x is ([^.]+)/i.exec(words) || [])[1] || '').trim();
    const pm = /^(?:that creature's|its) (power|toughness)$/i.exec(f); if (rd.amount && pm) rd.perTarget = pm[1].toLowerCase(); }
  // K8 (Prismabasher): "up to X target creatures …, where X is <an amount>": the number of targets is that amount, which no
  // targeting code counts (one target was chosen): unread
  // T326 (Endurance Bobblehead): "up to X target creatures you control get +1/+0, where X is the number of <subtype>s you control"
  // with the data's count of them in e.n and a fixed bonus: X is how many targets (effects.js ownTargets, counted as it is
  // activated), not the bonus
  if (/\bup to x (?:other )?target\b/i.test(words) && /\bwhere x is the number of [a-z]+s? you control$/i.test(words.trim()) && !(e.target && e.target.n_targets) && !rd.amount && e.n && e.n.kind === 'count' && e.n.of && e.n.of.controller === 'you' && (e.n.of.sub || []).length === 1 && !e.n.of.text) rd.nX = true;
  // T326 batch K (Prismabasher): "up to X target creatures you control get +X/+X …, where X is <an amount>": the same X is the number
  // of targets and the bonus (effects.js ownTargets nX counts e.n; the pump's amount is e.n too), when the amount reader reads it
  // mix39 (Campsite Cuisine: "you may sacrifice X Foods. When you do, up to X target attacking creatures each get +3/+3"): a bare X the step
  // before chose (read/sacrifice_forced.js xChoose: ctx.x) counts the targets; the bonus is the words' own
  else if (/\bup to x (?:other )?target\b/i.test(words) && !(e.target && e.target.n_targets) && e.n && e.n.kind === 'x' && !e.n.formula && !rd.amount && /\bsacrifice x [a-z]+\. when you do, /i.test(String(abilityText || ''))) rd.nX = true;
  else if (/\bup to x (?:other )?target creatures? you control get \+x\/\+x\b/i.test(words) && !(e.target && e.target.n_targets) && e.n && e.n.kind === 'x' && (m => m && String(m[1]).toLowerCase().trim() === String(e.n.formula).toLowerCase().trim())(/\bwhere x is ([^.]+?)\.?$/i.exec(words.trim())) && (r => r && !r.unread && r.what !== 'probe')(require('./amount').read({ kind: 'variable', formula: e.n.formula }))) rd.nX = true;
  // e3e415 (Wolf in _____ Clothing): "you may put a name sticker on it. When you do, up to X target creatures each get -1/-1 until end of
  // turn, where X is the number of unique vowels on that sticker": no player brings a sticker sheet (read/put_counter.js 'sticker'), so
  // no sticker is put, there is no "when you do", and X would be 0 (read/amount.js stickerVowels): nothing (effects.js pump stickerNone)
  else if (/\byou may put a name sticker on it\. when you do, up to x target creatures each get [+\-−–]\d+\/[+\-−–]\d+ until end of turn, where x is the number of unique vowels on that sticker\.?$/i.test(String(abilityText || words).trim())) { rd.stickerNone = true; return rd; }
  else if (/\bup to x (?:other )?target\b/i.test(words) && /\bwhere x is\b/i.test(words) && !(e.target && e.target.n_targets)) { rd.unread = words; return rd; }
  // T11: "<it> and that creature each get +2/+0" (two subjects, one of them the creature an earlier effect chose): the data holds
  // one subject, the handler pumps only that one: unread, never half the words
  // T195: the subject "<this card's name> / ~ / this creature and that creature" is read (effects.js selfAndThat: the source and
  // the creature the ability's earlier effect chose); any other first subject stays unread
  if (/\band that (?:creature|permanent) each gets? [+\-−–]/i.test(own || '') && !(e.target && e.target.n_targets)) {
    if (/^(?:~|this creature|[A-Z][\w'-]*(?:,? [A-Z][\w'-]*)*) and that (?:creature|permanent) each gets? /.test(String(own).trim()) && !/^(?:target|another|each|all|that)\b/i.test(String(own).trim())) rd.selfAndThat = true;
    else { rd.unread = words; return rd; }
  }
  if (rd.amount && !e.n) {
    const wx = /\bwhere x is ([^.]+)/i.exec(words), fe = /\bfor each ([^."]+?)\.?"?$/i.exec(sentence) || /\bfor each ([^."]+?)\.?"?$/i.exec(sentenceAt(own, -1));
    if (wx) rd.n = { kind: 'variable', formula: wx[1].trim() };
    else if (fe) rd.n = { kind: 'variable', formula: 'for each ' + fe[1].trim() };
    else if (/[+\-−–]x\//i.test(words) || /\/[+\-−–]x\b/i.test(words)) rd.n = { kind: 'x' };
    else rd.unread = words;
  }
  // T279: an amount counted on each creature it applies to (effects.js pump): "each creature you control attacking a player gets
  // +1/+0 … for each creature that player controls" (Jurin: the player THAT creature attacks), "for each creature chosen before it"
  // (Starlight Spectacular: the order chosen), "X is the number of colors among those creatures" (General Tazri: the group)
  { const f = String(((rd.n || e.n) && (rd.n || e.n).formula) || '').trim().toLowerCase();
    if (rd.amount && /^for each creature that player controls$/.test(f) && /\battacking a player\b/i.test(own)) rd.perObj = 'defender';
    else if (rd.amount && /^for each creatures? chosen before it$/.test(f)) rd.perObj = 'order';
    else if (rd.amount && /^for each [a-z]+ counter its controller has$/.test(f)) rd.perObj = 'controller';   // A51 (Phyresis Outbreak): each creature by its own controller's counters
    else if (rd.amount && /^the number of colou?rs among those creatures$/.test(f)) rd.perObj = 'those'; }
  // T279 (Die Young): "then you may pay any amount of {E}. The creature gets -1/-1 … for each {E} paid this way": the energy is paid
  // as the pump resolves (effects.js pump: pilot.chooseEnergyPay, ctx.energyPaid, as Galvanic Discharge's damage)
  if (rd.amount && /^for each \{e\} paid this way$/i.test(String(((rd.n || e.n) && (rd.n || e.n).formula) || '').trim()) && /\bpay any amount of \{e\}/i.test(at || own)) rd.payE = true;
  // T249 (Clamavus: "Each creature you control gets +1/+1 for each +1/+1 counter on it"): "it" after a plural "each / all …"
  // subject is each creature the static covers (Game#_chars counts on that creature), not the source
  // (T326 Thelon of Havenwood: the data's own n when the words gave none: "Each Fungus creature gets +1/+1 for each spore counter on it")
  if ((rd.n || e.n) && /^for each [a-z0-9+\/-]+ counters? on it$/i.test(String((rd.n || e.n).formula || '').trim()) && /^(?:each|all) (?:other )?[a-z ]*creatures?\b[^.]*\bgets? [+-]\d+\/[+-]\d+ for each /i.test(String(sentence || '').replace(/^[^—]*—\s*/, '').trim())) rd.nOnObj = true;
  // T303 (Coat of Arms, Alpha Status, Stoneforge Masterwork): "<each creature / enchanted / equipped creature> gets +1/+1 for each
  // other creature … that shares (at least one) a creature type with it": "it" is the creature the static pumps, counted on it
  // (Game#_chars nOnObj; filter.js "that shares a creature type with this creature" = the counted-on object). The data's
  // formula may carry the "+1/+1 " in front.
  // (the data holds it as a variable formula or as a count whose filter text is "shares a creature type with it": the sentence's words)
  { const m = /\bgets? [+-]\d+\/[+-]\d+ for each (other creatures?(?: on the battlefield| you control)?) that shares? (?:at least one|a) creature type with it\.?$/i.exec(String(sentence || '').trim());
    if (rd.amount && m && /^(?:each (?:other )?creature|all (?:other )?creatures|creatures you control|(?:enchanted|equipped) creature)\b[^.]*\bgets? [+-]\d+\/[+-]\d+ for each /i.test(String(sentence || '').replace(/^[^—]*—\s*/, '').trim())) { rd.n = { kind: 'variable', formula: 'for each ' + m[1] + ' that shares a creature type with this creature' }; rd.nOnObj = true; } }
  return rd;
}

function keyOf(e) { return String(e.text || '') + '\u0001' + (e.pump ? e.pump.p + '/' + e.pump.t : '') + '\u0001' + (e.n ? e.n.kind : '') + '\u0001' + (e.duration || ''); }

/** The reading of `e` (read now if it was never read, or if the effect was copied with other words or numbers). */
function of(e, abilityText) {
  if (e.rd && e.rd.key === keyOf(e)) return e.rd;
  return readOne(e, abilityText);
}

/**
 * A static "repeat_for_each" that is a pump ("Enchanted creature gets +2/+2 for each other enchantment on the battlefield"):
 * read as a pump with a count (A = the count). null when it is not a pump.
 */
function readEach(e, abilityText) {
  const words = String(e.text || abilityText || '');
  const m = exprs(words)[0];
  if (!m || !/\bfor each\b/i.test(words) || /x|y/i.test(m[2] + m[4])) return null;
  const fe = /\bfor each (.+?)\.?$/i.exec(words);
  const n = e.n && (e.n.kind !== 'variable' || e.n.formula) ? e.n : fe ? { kind: 'variable', formula: 'for each ' + fe[1] } : null;
  if (!n) return null;
  return { n, rd: { key: 'each', p: [0, sgn(m[1]) * +m[2]], t: [0, sgn(m[3]) * +m[4]], amount: true, double: null, until: 'permanent', onePlayer: false, targetWord: false, youControl: false, aura: null } };
}

/** cards.js castOptions: read every pump effect of the card (statics, triggers, activated, other ability lists). */
function parse(def) {
  const seen = new Map();
  const walk = (es, at, inRepeat) => { for (const e of es || []) {
    if (!e || typeof e !== 'object') continue;
    // "Target creature gets -1/-1 until end of turn for each Swamp you control" (Defile) filed as a repeat_for_each with nothing
    // to repeat: it is one pump with a count (608.2h: counted once, as it resolves).
    if (e.op === 'repeat_for_each' && !(e.sub && e.sub.length)) { const pe = readEach(e, at); if (pe) { e.op = 'pump'; e.n = pe.n; e.duration = e.duration || (/\buntil end of turn\b/i.test(e.text || at || '') ? 'eot' : 'while_condition'); } }
    // T326: "Target player creates X 2/2 black Zombie creature tokens, then up to one target creature gets -1/-1 until end of turn
    // for each Zombie that player controls" (Dark Salvation) filed as a repeat over the one pump: one pump with a count, "that
    // player" the player the effect before it targeted (e.tpOfPrev: effects.js run sets ctx.tpNow)
    { const m = e.op === 'repeat_for_each' && e.sub && e.sub.length === 1 && e.sub[0] && e.sub[0].op === 'pump' && !e.sub[0].text && e.sub[0].target && e.sub[0].target.n_targets === 1
        && /^(?:then )?(?:up to one )?target creature gets [+-]\d+\/[+-]\d+ until end of turn for each ([a-z]+ that player controls)\.?$/i.exec(String(e.text || '').trim());
      const prev = m && es[es.indexOf(e) - 1];
      if (m && prev && prev.target && prev.target.who === 'target_player') { const s0 = e.sub[0]; e.op = 'pump'; e.pump = s0.pump; e.target = s0.target; e.duration = 'eot'; e.n = { kind: 'variable', formula: 'for each ' + m[1].toLowerCase() }; e.sub = undefined; e.tpOfPrev = true; } }
    if (e.op === 'pump') {
      e.rd = readOne(e, at);
      // inside "repeat for each" the repeat does the counting: the pump is its fixed amount, once per repetition
      if (inRepeat && e.rd.byEach) { e.rd.p = [e.rd.p[1], 0]; e.rd.t = [e.rd.t[1], 0]; e.rd.amount = false; e.rd.byEach = false; delete e.rd.n; }
      // "Target creature gets -13/-13 until end of turn. If that creature would die this turn, exile it instead." (Bleed Dry,
      // Ob Nixilis's Cruelty): the pump marks what it shrinks (o.exileIfDies), the same replacement read/damage.js gives a damage
      const RD = require('./damage'), nx = RD.dieExileNext(es, es.indexOf(e));   // (T128: past effects that name no creature, and the branch form)
      if (RD.isDieExile(nx)) { e.rd.dieExile = true; nx.rdBy = 'pump'; }
    }
    // Snowblind: the data split "X is A … otherwise X is B" into two pumps; the first, read from the ability's words, holds both
    // and the data's two conditions ("If that creature is attacking" / "Otherwise") are the reading's (xs.ifAttacking)
    if (e.op === 'pump' && e.rd.xs && e.rd.xs.ifAttacking) { if (!seen.has(at)) seen.set(at, e); if (seen.get(at) !== e) e.rd.covered = true; e.condition = null; }
    for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k]), at, inRepeat || (k === 'sub' && e.op === 'repeat_for_each'));
    if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o), at, inRepeat);
  } };
  for (const k of ['statics', 'triggers', 'activated', 'loyaltyAbilities', 'handAbilities', 'gyAbilities', 'replacements']) for (const r of def[k] || []) if (r && r.a) walk(r.a.effects, r.a.text);
  for (const a of def.abilities || []) walk(a.effects, a.text);
  // "Enchanted creature gets -2/-0. It gets -6/-0 instead as long as …" (So Tiny): the conditional static pump replaces the one
  // before it while its condition holds (Game#_chars: rd.insteadBy)
  const sts = (def.statics || []).map(r => r && r.a).filter(Boolean);
  for (let i = 1; i < sts.length; i++) {
    const e = (sts[i].effects || []).find(x => x && x.op === 'pump'), p = (sts[i - 1].effects || []).find(x => x && x.op === 'pump');
    if (e && p && e.condition && !p.condition && e.rd && p.rd && /\binstead\b/i.test((e.text || '') + ' ' + (sts[i].text || ''))) Object.defineProperty(p.rd, 'insteadBy', { value: e, enumerable: false, configurable: true });
  }
  // T46 (So Tiny, Mind Carver, Precipitous Drop): "Enchanted creature gets -2/-0. It gets -6/-0 instead as long as <condition>":
  // the conditional pump REPLACES the plain one before it (same static or the static record before it), it does not add to it.
  // The plain pump is marked rd.replacedBy (non-enumerable: the later effect) and Game#continuous leaves it out while the later
  // condition holds. Asked plainly both applied (So Tiny gave -8/-0).
  const sp = [];
  for (const r of def.statics || []) for (const e of (r && r.a && r.a.effects) || []) if (e && e.op === 'pump') sp.push({ e, a: r.a });
  sp.forEach(({ e, a }, i) => {
    if (!e.condition || !e.condition.text || i === 0 || !/\binstead\b/i.test(String(e.text || '') + ' ' + String(a.text || '').replace(/^.*?(?=\bit gets\b)/i, ''))) return;
    const prev = sp[i - 1].e; if (prev.condition || !prev.rd || prev.rd.replacedBy) return;
    const ft = x => String(((x.a.applies_to || (x.e.target && x.e.target.object)) || {}).text || '').toLowerCase();
    if (sp[i - 1].a !== a && ft(sp[i - 1]) !== ft({ e, a })) return;
    Object.defineProperty(prev.rd, 'replacedBy', { value: e, enumerable: false, configurable: true });
  });
}

/**
 * "This creature gets +X/+Y, where X is the exiled creature card's power" (Phyrexian Ingester, Imprint): a static that counts
 * the card this permanent's own exile put there (607.2a linked abilities), so that exile marks what it exiles as this one's.
 */
function linksExile(def) {
  if (def._exileLinks !== undefined) return def._exileLinks;
  return (def._exileLinks = (def.statics || []).some(r => r && r.a && (r.a.effects || []).some(e => e.op === 'pump' && (() => { const rd = of(e, r.a.text); return !!(rd.xs && rd.xs.of === 'exiled'); })())));
}

/** A doubling or a switch (Twisted Reflection) in an effect's own words that the data filed under another op (set_pt): a pump reading, or null. */
function doubling(e) { const rd = readOne(Object.assign({}, e, { op: 'pump' }), ''); return rd.double || rd.switch ? rd : null; }

/** The change for this reading with amounts A (X) and B (Y): { p, t }. */
function amounts(rd, A, B) { const a = rd.amount ? A : 0, b = rd.amount ? (B == null ? 0 : B) : 0; return { p: rd.p[0] + rd.p[1] * a + (rd.p[2] || 0) * b, t: rd.t[0] + rd.t[1] * a + (rd.t[2] || 0) * b }; }

/**
 * A two-amount reading ("+X/+Y") counted for creature `o`: { p, t }, or null when an amount cannot be counted. ctx: the
 * resolving ability's (one-shot: ctx.exiled holds what it exiled) or { src, obj } for a static ability. Amounts below 0 are 0
 * (107.1b).
 */
function twoValues(g, rd, ctx, o, toughSoFar) {
  const F = require('../filter');
  const src = ctx && ctx.src, h = (o && o.home) || g;
  const one = sp => {
    if (!sp) return null;
    if (sp.ifAttacking) return one(o && o.attacking ? sp.ifAttacking : sp.otherwise);
    if (sp.n) return F.quantity(g, sp.n, ctx, null);
    if (sp.stat) {
      // the exiled card: what this ability exiled as it resolved, else the card exiled with this permanent (607.2a linked)
      const now = ctx && ctx.exiled && ctx.exiled.length ? ctx.exiled[ctx.exiled.length - 1] : null;
      const seats = g.table ? g.table.games : [g];
      const linked = now || (src && seats.map(s => s.you.exile.find(c => c.exiledWith === src)).find(Boolean)) || null;
      if (!linked || !linked.def.isCreature) return 0;
      return sp.stat === 'power' ? (linked.def.basePower || 0) : (linked.def.baseToughness || 0);
    }
    if (sp.lands) {
      const who = sp.whose === 'you' ? g : sp.whose === 'its controller' ? h : F.defendingGame(h, o, o);
      if (!who || who === 'many') return null;
      return who.bf.filter(x => x.def.isLand && (!sp.lands.snow || x.def.supertypes.has('snow')) && (sp.lands.kind === 'land' || F.hasSub(who, x, sp.lands.kind[0].toUpperCase() + sp.lands.kind.slice(1)))).length;
    }
    return null;
  };
  const x = one(rd.xs);
  if (x == null) return null;
  let y;
  if (rd.ys && rd.ys.minX) { const tt = toughSoFar != null ? toughSoFar : (o ? o.def.baseToughness || 0 : 0); y = Math.min(x, tt - rd.ys.toughnessMinus); }
  else y = one(rd.ys);
  if (y == null) return null;
  return amounts(rd, Math.max(0, x), Math.max(0, y));
}

/**
 * A trigger whose "it gets …" is the object the trigger is about, not the source (T326 Beastmaster's Magemark: "Whenever a
 * creature you control becomes blocked, it gets …"): the ability's words are "When(ever) <another object> …, it gets", an
 * intervening "if" (603.4) allowed before it (a4: Trail of Mystery's "Whenever a permanent you control is turned face up, if it's a
 * creature, it gets +2/+2"), and "~ or another creature …" too (Alex Wilder: the one that entered; the source itself when it is
 * the one, Game's evt.obj === src).
 */
function evtIt(abilityText) { return /^(?:when|whenever) (?!(?:~|this creature|it)\b(?! or another))[^,]+,(?: if [^,]+,)? it gets\b/i.test(String(abilityText || '').trim()); }

module.exports = { keyOf, linksExile, parse, of, readEach, amounts, twoValues, doubling, evtIt, DOUBLE, PT };
