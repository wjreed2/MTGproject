'use strict';
// P30: the damage trigger events, read once (CR 120, 510, 603.2c): "deals combat damage" (deal_combat_damage), "deals damage"
// (deals_damage), "is dealt damage" (dealt_damage). read/trigger_deal_combat_damage.js, trigger_deals_damage.js and
// trigger_dealt_damage.js are this reader under the names the card lock looks for. Every one of them is decided by
// damage-events.js instances() over a damage batch (Game#dmgBatch: one combat damage step, or what one effect deals) from the
// fields read here; nothing there reads card text.
//
// read(rec, def) -> rd, cached on rec.a.trigger (non-enumerable rdDmg):
//   form      'source' ("<from> deals damage [to <to>]") | 'recipient' ("<to> is dealt damage [by <from>]")
//   from, to  sides (selector(): { self, attached, player, plural, count, test(g, src, side) }); null = any
//   combat    true (combat damage) / false (noncombat) / null (any damage)
//   min, exact  the amount ("N or more damage", "exactly N damage"); firstTime ("for the first time each turn"); yourTurn
//   bySource  "is dealt damage by a single source": per source
//   pair      the other half of a two-event head ("enters or deals combat damage to a player"): its own record's
//   condRead  the data's trigger condition only restates the head (read here)
//   kw        a keyword's own trigger (renown): the keyword part's
//   unread    the words this reader does not understand: the trigger never fires (a gap), the lock marks the card

let F = null;
const lc = s => String(s || '').toLowerCase();
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = w => (NUM[w] != null ? NUM[w] : /^\d+$/.test(w) ? +w : null);
const COLORS = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const TYPES = new Set(['creature', 'planeswalker', 'permanent', 'artifact', 'enchantment', 'land', 'battle']);

/** The trigger head ("this creature deals damage to an opponent") of a triggered ability's text. */
function headOf(text) {
  let t = lc(text).replace(/\([^)]*\)/g, '').trim();
  { const q = /"(when(?:ever)? [^"]+)"/.exec(t); if (q) t = q[1]; }   // a granted trigger: the quoted words
  t = t.replace(/\bthis token\b/g, 'this creature');
  t = t.replace(/^[^—"]*?— (?=when)/, '');
  const m = /^(?:whenever|when) (.+?)(?:,|$)/.exec(t);
  // the head ends at the first comma after its damage verb: a list of subtypes ("Mutants, Ninjas, and/or Turtles") or a name
  // ("Gregor, Shrewd Magistrate") has commas of its own
  if (m && !/\b(?:deals?|dealt|damage)\b/.test(m[1])) { const ps = t.replace(/^(?:whenever|when) /, '').split(/,\s/); let h = ps[0], i = 0; while (!/\b(?:deals?|dealt)\b/.test(h) && i + 1 < ps.length) h += ', ' + ps[++i]; if (/\b(?:deals?|dealt)\b/.test(h)) return h.trim(); }
  return m ? m[1].trim() : null;
}

/**
 * One side of a damage event: a player or an object. Returns { player, obj, plural, test(g, src, side) } or null.
 * `side` = { obj, pl, ctl } (ctl: the Game controlling obj).
 */
function selector(phrase, def, role) {
  let p = phrase.trim().replace(/^the /, '');
  // tw a929 game 100 (Chandra's Phoenix: "Whenever an opponent is dealt damage by a red instant or sorcery spell you control or by a red
  // planeswalker you control"): "<source> or by <source>" is either of them
  if (role === 'from') { const ob = /^(.+?) or by (an? .+)$/.exec(p);
    if (ob) { const x = selector(ob[1], def, role), y = selector(ob[2], def, role);
      if (x && y && !x.player && !y.player) return { plural: false, test: (g, src, sd) => !!(x.test(g, src, sd) || y.test(g, src, sd)) }; } }
  let plural = false;
  const om = /^(one or more|(\w+) or more)(?: of)? (.+)$/.exec(p);
  if (om) { if (om[1] !== 'one or more') return null; plural = true; p = om[3]; }
  const pl = (test) => ({ player: true, plural, test: (g, src, s) => s.pl != null && test(g, src, s.pl) });
  if (/^(you|your)$/.test(p)) return pl((g, src, x) => x === g);
  if (/^(an opponent|opponents|your opponents|each opponent|one of your opponents|another player|defending player)$/.test(p)) { if (/^(opponents|your opponents)$/.test(p)) plural = true; return pl((g, src, x) => x !== g); }
  if (/^(a player|players)$/.test(p)) return pl(() => true);
  // T326 day D (The Beast, Deathless Prince: "Whenever a creature deals combat damage to its owner"): the player who owns the
  // creature that dealt it (a stolen one's owner: stolen.from; damage-events.js side's dealer)
  if (role === 'to' && /^its owner$/.test(p)) return { player: true, plural: false, test: (g, src, s) => { const d = s.dealer; if (s.pl == null || !d) return false; const ow = d.owner || (d.stolen && d.stolen.from) || d.home || g; return s.pl === ow || s.pl.game === ow || (ow && ow.game === s.pl); } };
  // e2 (Sower of Discord): "one of the chosen players": the two its source chose as it entered (Game#_entered obj.chosenPlayers)
  if (/^one of the chosen players$/.test(p)) return pl((g, src, x) => (src.chosenPlayers || []).includes(x));
  // T23 (Cartographer's Hawk): "a player who controls more lands than you"
  if (/^(?:a player|an opponent) who controls more lands than you$/.test(p)) { const lands = h => (h && h.bf ? h.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && o.def.isLand).length : 0); return pl((g, src, x) => x !== g && lands(x.game || x) > lands(g)); }
  // a306 g36 (Miss Highwater): "a player who doesn't have a contract counter" (effects.js contract_wheel: Game#contracts)
  if (/^a player who doesn'?t have a contract counter$/.test(p)) return pl((g, src, x) => x !== g && !(((x && x.game) || x).contracts || []).length && !((((x && x.game) || x).you || {}).pcounters || {}).contract);
  // u mix401 g11 (Miss Highwater: "Whenever ~ deals combat damage to a player who doesn't have a contract counter"): a player by
  // the counters they have (Game#givePlayerCounter: poison on you.poison, others on you.pcounters); unread, the trigger never fired
  { const cm = /^(a player|an opponent) who (doesn't have|has|has no) (?:an? )?([a-z]+) counters?(?: on (?:them|that player))?$/.exec(p);
    if (cm) { const k = cm[3], has = x => { const r = (x && x.game ? x.game : x).you; return ((k === 'poison' ? r.poison : (r.pcounters || {})[k]) || 0) > 0; };
      const want = cm[2] === 'has'; return pl((g, src, x) => (cm[1] === 'a player' || x !== g) && has(x) === want); } }
  // T288: 'permanents your opponents control gain "When this permanent deals damage to the player who cast <spell>, …"' (Hellish
  // Rebuke): the player whose spell gave the holder this trigger (the grant's `by`, effects.js grant_ability 'trigger')
  if (/^player who cast [a-z0-9 ,'-]+$/.test(p)) return pl((g, src, x) => (src.gained || []).some(k => k.by === x && /\bthe player who cast\b/i.test(String((k.rec && k.rec.a && k.rec.a.text) || ''))));
  if (/^enchanted player$/.test(p)) return pl((g, src, x) => !!src.enchantsPlayer && x === src.enchantsPlayer);
  const faces = [def.name, def.frontName, def.copyName].filter(Boolean).flatMap(n => String(n).split(' // '));   // P30: either face's name
  const names = faces.concat(faces.map(n => n.split(',')[0])).filter(Boolean).map(lc).map(n => n.replace(/^the /, ''));
  if (/^(this (creature|permanent|artifact|enchantment|land|vehicle)|it|~)$/.test(p) || names.includes(p) || names.some(n => n.split(/[ ,]/)[0] === p && p.length > 3) || names.some(n => n.startsWith(p + ' ') && p.length > 5)) {
    return { self: true, plural, test: (g, src, s) => s.obj === src };
  }
  if (/^your commander$/.test(p)) return { plural, test: (g, src, s) => !!s.obj && (s.obj.isCommander || !!(s.obj.stolen && s.obj.stolen.card && s.obj.stolen.card.isCommander)) && (s.ctl || g) === g };   // P30
  if (/^(enchanted|equipped) (creature|planeswalker|permanent)$/.test(p)) return { attached: true, plural, test: (g, src, s) => !!s.obj && s.obj === src.attachedTo };
  // T326 (Circle of Affliction): "a source of the chosen color": a source of the colour its permanent chose as it entered (obj.chosenColor)
  if (/^a source of the chosen colou?r$/.test(p)) return { plural, test: (g, src, s) => { const o = s.obj, c = src && src.chosenColor; return !!o && !!c && (o.def.colors || []).includes(String(c).length === 1 ? c : COLORS[lc(c)]); } };
  // "a source", "a red source you control", "another source you control", "a noncreature source you control", "a source an opponent controls"
  const sm = /^(?:a|an|another) ((?:(?:non-?creature|white|blue|black|red|green|colorless) )*)source(?: (you control|an opponent controls|your opponents control))?(?: other than (?:this [a-z]+|~))?$/.exec(p);
  if (sm) {
    const adj = sm[1].trim().split(/\s+/).filter(Boolean), other = /^another\b|other than/.test(p);
    return { plural, test: (g, src, s) => {
      const o = s.obj; if (!o) return false;
      if (other && o === src) return false;
      if (sm[2] && (sm[2] === 'you control') !== (s.ctl === g)) return false;
      for (const a of adj) {
        if (/^non-?creature$/.test(a) && (o.zone === 'battlefield' ? (s.ctl || g).isCreature(o) : o.def.isCreature)) return false;
        if (COLORS[a] && !(o.def.colors || []).includes(COLORS[a])) return false;
        if (a === 'colorless' && (o.def.colors || []).length) return false;
      }
      return true;
    } };
  }
  // "an instant or sorcery spell you control", "a spell you control", "a spell"
  const sp = /^(?:a|an) ((?:white|blue|black|red|green) )?((?:instant or sorcery|instant|sorcery) )?spell(?: (you control))?$/.exec(p);
  if (sp) {
    const types = sp[2] ? sp[2].trim().split(' or ') : null, col = sp[1] && COLORS[sp[1].trim()];
    return { plural, test: (g, src, s) => {
      const o = s.obj; if (!o || o.zone === 'battlefield' || !o.def) return false;
      if (!(o.def.types.has('instant') || o.def.types.has('sorcery') || o.zone === 'stack')) return false;
      if (types && !types.some(t => o.def.types.has(t))) return false;
      if (col && !(o.def.colors || []).includes(col)) return false;
      return !sp[3] || s.ctl === g;
    } };
  }
  // An object: "a creature you control", "a Dragon you control", "a creature an opponent controls", "a creature you control
  // with flash or haste", "a permanent", "a Human", "a creature or planeswalker an opponent controls", "a blocking creature".
  if (plural && !/^(a|an|another|any) /.test(p)) p = 'a ' + p.replace(/\b(creature|permanent|planeswalker|artifact)s\b/g, '$1').replace(/^([a-z]+?)(e?s)\b/, (w, b, e) => TYPES.has(b) || TYPES.has(b + 'e') ? w : (e === 'es' && !/(ch|sh|x|s|o)$/.test(b) ? b + 'e' : b));
  const gm = /^(?:a|an|another|any) (.+?)(?: (you control|an opponent controls|your opponents control|you don'?t control))?((?: each with | with | that | other than ).+)?$/.exec(p);   // (Kutzil: "each with power greater than its base power")
  if (gm && !/\b(source|spell|player|opponent|you)\b/.test(gm[1])) {
    const words = gm[1].replace(/,/g, ' ').split(/\s+/).filter(Boolean), types = [], colors = [], rest = [], subs = []; let tok = null;
    const SUBS = new Set(require('../subtypes.json'));
    const subOf = w => { for (const c of [w, w.replace(/s$/, ''), w.replace(/es$/, ''), w.replace(/ies?$/, 'y')]) {   /* (t326 Invasion Tactics: "Allies", singularized above as "allie") */ const C = c.charAt(0).toUpperCase() + c.slice(1); if (SUBS.has(C)) return C; } for (const c of [w.replace(/ies?$/, 'y')]) if (c !== w && require('./filter').isSub(c)) return c.charAt(0).toUpperCase() + c.slice(1); return null; };   /* (subtypes.json has no Ally: read/filter.js isSub) */
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (w === 'or' || w === 'and/or' || w === 'and') continue;
      // a subtype ("Kraken, Leviathan, Octopus, or Serpent"; plural "Scouts, Pirates, and/or Rogues")
      if (!TYPES.has(w) && !COLORS[w] && subOf(w) && !/^non/.test(w)) { subs.push(subOf(w)); continue; }
      if (TYPES.has(w)) types.push(w);
      else if (w === 'token' || w === 'nontoken') tok = w === 'token';   // A43 (Curiosity Crafter: "a creature token you control")
      else if (COLORS[w]) colors.push(COLORS[w]);
      else rest.push(w);
    }
    const ctl = gm[2] ? (gm[2] === 'you control' ? 'you' : 'opp') : null;
    const f = {};
    if (tok != null) f.token = tok;
    if (types.length) f.types = types;
    if (types.length > 1 && !words.some(w => w === 'or' || w === 'and/or')) f.typesAll = true;   // D6: "an artifact creature" is both types, not either (filter.matches typesAll)
    if (subs.length) f.sub = subs;
    if (colors.length) f.colors = colors;
    if (ctl) f.controller = ctl;
    if (/^another\b/.test(p)) f.other = true;
    const txt = (rest.filter(Boolean).join(' ') + (gm[3] || '')).trim();
    if (txt) f.text = txt;
    if (!f.types && !f.text && !f.colors && !f.sub && f.token == null) return null;
    return { plural, test: (g, src, s) => {
      if (!s.obj || !s.obj.def) return false;
      if (!F) F = require('../filter');
      if (ctl && (ctl === 'you') !== (s.ctl === g)) return false;
      if (f.text && /\bblocking\b/.test(f.text)) { if (!s.obj.blocking) return false; }
      const f2 = Object.assign({}, f, { controller: null, text: f.text ? f.text.replace(/\bblocking\b/, '').trim() || null : null });
      return F.matches(g, f2, s.obj, src);
    } };
  }
  return null;
}

/** A side that may be several things: "a creature or opponent", "you or a permanent you control", "a permanent or player". */
function anySelector(phrase, def, role) {
  const whole = selector(phrase, def, role);
  if (whole) return whole;
  const p = phrase.trim();
  // T326 (Beastmaster's Magemark): "a creature you control that's enchanted": the selector, and an Aura (Equipment) attached to it now
  { const em = /^(.+?) that'?s (enchanted|equipped|enchanted or equipped)$/.exec(p);
    const sb = em && selector(em[1], def, role);
    if (sb && !sb.player) { const want = em[2];
      const on = (g, o) => { const all = (g.table ? g.table.games : [g]).flatMap(h => h.bf); return all.some(x => x.attachedTo === o && ((want !== 'equipped' && x.def.isAura) || (want !== 'enchanted' && x.def.isEquipment))); };
      return Object.assign({}, sb, { test: (g, src, s) => sb.test(g, src, s) && !!s.obj && on(g, s.obj) }); } }
  // "X and/or Y", "X or Y": try each split point
  const parts = p.split(/ (?:or|and\/or) /);
  for (let i = 1; i < parts.length; i++) {
    let a = parts.slice(0, i).join(' or '), b = parts.slice(i).join(' or ');
    // "a creature or opponent", "a permanent or player": the article carries over
    const art = /^(a|an|one or more) /.exec(a);
    let sb = selector(b, def, role);
    if (!sb && art) sb = selector((/^[aeiou]/.test(b) && art[1] !== 'one or more' ? 'an ' : art[1] + ' ') + b, def, role);
    const sa = selector(a, def, role);
    if (sa && sb) return { plural: sa.plural || sb.plural, player: sa.player && sb.player, test: (g, src, s) => sa.test(g, src, s) || sb.test(g, src, s) };
  }
  return null;
}

/**
 * The reading of a "deals damage" / "is dealt damage" trigger, cached on rec. null = not understood.
 * { form: 'source'|'recipient', from, to (selectors or null), combat (true/false/null), min, exact, perSource, firstTime, head }
 */
function readSpec(h, def) {
  h = h.replace(/^(.+?) becomes tapped or (is dealt)\b/, '$1 $2');    // Cryoshatter: the dealt-damage half (becomes_tapped is its own trigger)
  const out = { head: h, combat: null, min: null, exact: null, firstTime: false, bySource: false, from: null, to: null };
  // e2 (Taii Wakeen): "deals noncombat damage to a creature equal to that creature's toughness": the amount is its toughness then
  if (/ to an? creature equal to that creature's toughness$/.test(h)) { out.eqTough = true; h = h.replace(/ equal to that creature's toughness$/, ''); }
  if (/ for the first time each turn$/.test(h)) { out.firstTime = true; h = h.replace(/ for the first time each turn$/, ''); }
  // online replay (Fblthp, Impossibly Lost: "When one or more of your opponents are dealt combat damage during your turn"): the
  // recipient form during your turn too (damage-events.js sp.yourTurn)
  if (/ are dealt (?:(?:non)?combat )?damage during your turn$/.test(h)) { out.yourTurn = true; h = h.replace(/ during your turn$/, ''); }
  // "is dealt excess [noncombat] damage" (120.4a; Game#noteDealt r.excess): the recipient form, on the records with excess
  if (/\bexcess\b/.test(h)) { const x = h.replace(/\bdealt excess /, 'dealt '); if (x === h) return null; out.excess = true; h = x; }
  // T326 batch 11: "Whenever a creature you control fights" (Foe-Razer Regent): the damage a fight deals (Game#noteDealt r.fight), by that creature
  { const m = /^(.+?) fights$/.exec(h); if (m && !/\b(excess|lethal)\b/.test(h)) { out.form = 'source'; out.fight = true; out.from = anySelector(m[1], def, 'from'); return out.from ? out : null; } }
  if (/\b(excess|lethal|fights?)\b/.test(h)) return null;
  const amt = s => { if (!s) return; const e = /^exactly (\w+) $/.exec(s), m = /^(\w+) or more $/.exec(s); if (e) out.exact = num(e[1]); if (m) out.min = num(m[1]); };
  const cmb = s => { if (s) out.combat = s.trim() === 'combat'; };
  let m;
  if ((m = /^((?:non)?combat )?damage is dealt to (.+)$/.exec(h))) {
    cmb(m[1]); out.form = 'recipient'; out.to = anySelector(m[2], def, 'to');
    if (!out.to) return null;
  } else if ((m = /^(.+?)(?:'re| is| are) dealt (exactly \w+ |\w+ or more )?((?:non)?combat )?damage(?: by (.+))?$/.exec(h))) {
    out.form = 'recipient'; out.to = anySelector(m[1], def, 'to'); amt(m[2]); cmb(m[3]);
    if (m[4]) { if (/^a single source$/.test(m[4])) out.bySource = true; else { out.from = anySelector(m[4], def, 'from'); out.bySource = true; if (!out.from) return null; } }
    if (!out.to) return null;
  } else if ((m = /^(.+?) deals? (exactly \w+ |\w+ or more )?((?:non)?combat )?damage(?: to (.+?))?(?: during your turn)?$/.exec(h))) {
    out.form = 'source'; out.from = anySelector(m[1], def, 'from'); amt(m[2]); cmb(m[3]);
    if (/ during your turn$/.test(h)) out.yourTurn = true;
    if (m[4]) { out.to = anySelector(m[4], def, 'to'); if (!out.to) return null; }
    if (!out.from) return null;
  } else return null;
  if ((out.min === null && /\bor more (?:non)?(?:combat )?damage\b/.test(h)) || (out.exact === null && /\bexactly\b/.test(h))) return null;
  return out;
}

/** Does the trigger's condition only restate its head ("deals damage to an opponent", "combat damage")? Then it is read here. */
function condRead(rec, sp) {
  const c = lc(rec.a.trigger && rec.a.trigger.condition && rec.a.trigger.condition.text).trim().replace(/[.,]$/, '');
  if (!c) return true;
  if (/^(if|as long as|unless|only|during|while)\b/.test(c) && !/^during your turn$/.test(c)) return false;
  const h = sp.head;
  return h.includes(c.replace(/^(whenever|when) /, '')) || c.replace(/^(whenever|when) /, '').includes(h) || /^((non)?combat damage|to an? [a-z ]+|deals [a-z0-9 ]+)$/.test(c);
}


const RDKEY = 'rdDmg';
const EVENTS = new Set(['deal_combat_damage', 'deals_damage', 'dealt_damage']);
const PAIR = /^(.+?) (?:enters(?: the battlefield)?|attacks|blocks|dies|becomes blocked) or (deals? (?:combat )?damage\b.*)$/;
function readRd(rec, def) {
  const text = String((rec.a && rec.a.text) || '');
  const t0 = lc(text).replace(/\([^)]*\)/g, '').trim();
  if (rec.keyword || /^(renown|poisonous|toxic|afflict|ingest)\b/.test(t0)) return { kw: t0.split(/\s/)[0] };   // (T326: ingest, Benthic Infiltrator: keyword.js ingestTriggers runs the rule-worded trigger)
  // "When Derevi enters and whenever a creature you control deals combat damage to a player": the damage half (the enters half
  // is its own record, the etb reader's)
  let pair = null;
  let text1 = text.replace(/^when [^,—]*? enters(?: the battlefield)? and (whenever )/i, (w, x) => { pair = true; return x; });
  // trip (Sahir, Visitor in Darkness): "Whenever a source you control deals exactly 1 damage to you and whenever a spell or ability you
  // control causes you to lose exactly 1 life, …": the damage half (the loss half is the data's lifeloss record, read/trigger_life.js)
  text1 = text1.replace(/^(whenever [^,]*? deals? (?:exactly \d+ )?damage [^,]*?) and whenever [^,]*? causes? you to lose (?:exactly \d+ )?life,/i, (w, x) => { pair = true; return x + ','; });
  // (a835: Earl of Squirrel, "Squirrellink (Damage dealt by this creature also causes you to create that many 1/1 green Squirrel creature
  // tokens.)", filed as a damage trigger whose words are the keyword alone): the keyword's reminder text is the trigger, "whenever
  // this creature deals damage"
  if (/^[a-z]+link$/.test(t0) && new RegExp('\\b' + t0 + ' \\(damage dealt by this creature also causes you to ', 'i').test(String((def && def.text) || ''))) text1 = 'Whenever this creature deals damage, ' + text1;
  if (/\band whenever\b/i.test(text1)) return { unread: 'two triggers in one: ' + t0.slice(0, 90) };
  let h = headOf(text1);
  if (!h) return { unread: 'no "when / whenever" head: ' + t0.slice(0, 90) };
  { const m = PAIR.exec(h); if (m) { pair = true; h = m[1] + ' ' + m[2]; } }
  // trip3 (Park Heights Maverick): "Whenever this creature deals combat damage to a player or dies": the damage half first (the dies
  // half is its own record)
  { const m = /^(.+? deals? (?:combat )?damage to .+?) or (?:dies|attacks|blocks|becomes blocked|enters(?: the battlefield)?)$/.exec(h); if (m) { pair = true; h = m[1]; } }
  // "whenever that creature / either of those creatures / a creature you control deals combat damage to a player this turn /
  // this combat" (Captain Howler, Stensian Sanguinist, Love on the Battlefield, Surge to Victory): a delayed trigger the ability
  // or spell before it makes (603.7c), for the rest of the turn or of this combat, about the creatures that ability named
  // (bound); armed by Game#armLater (g.untilEotWhen), never from the card's own scan
  // tw a33 (Tamiyo, Upriser Crowned): "Whenever one or more creatures deal combat damage to you while you're the monarch": checked as the
  // damage is dealt (sp.monarch, damage-events.js); the data's condition is these words
  let monarch = false;
  { const m = /^(.+) while (?:you're|you are) the monarch$/.exec(h); if (m) { monarch = true; h = m[1]; } }
  let later = null, bound = false;
  { const m = /^(.+) this (turn|combat)$/.exec(h); if (m) { later = m[2]; h = m[1]; } }
  // c5c34c (Glyph of Life: a granted "Whenever that creature is dealt damage by an attacking creature this turn"): the grant itself lasts
  // the turn (grant_ability eot); "that creature" is the creature holding it, this creature
  if (later && rec.granted && /^that creature is dealt\b/.test(h)) { h = h.replace(/^that creature/, 'this creature'); later = null; }
  if (later) h = h.replace(/^(?:that creature|either of those creatures|those creatures|one of those creatures) (deals?)\b/, (w, v) => { bound = true; return 'a creature deals'; });
  // T326: "Whenever an instant or sorcery spell you control that targets only a single creature deals damage to that creature"
  // (Imodane, the Pyrohammer): the source side without the target words; each record is asked (damage-events.js onlyTarget) whether
  // the spell's only target is the creature it dealt damage to
  let onlyTarget = false;
  { const m = /^(an instant or sorcery spell you control|an instant or sorcery spell|a spell you control) that targets only a single creature deals damage to that creature$/.exec(h); if (m) { onlyTarget = true; h = m[1] + ' deals damage to a creature'; } }
  const sp = readSpec(h, def);
  if (sp && onlyTarget) { sp.onlyTarget = true; if (/^that targets only a single creature$/.test(lc(rec.a.trigger && rec.a.trigger.condition && rec.a.trigger.condition.text).trim().replace(/[.,]$/, ''))) { sp.condRead = true; return sp; } }
  if (sp && later) { sp.later = later; sp.bound = bound; }
  if (!sp) return { unread: h.slice(0, 110) };
  if (pair) sp.pair = true;
  if (monarch) { sp.monarch = true; if (/^while (?:you're|you are) the monarch$/.test(lc(rec.a.trigger && rec.a.trigger.condition && rec.a.trigger.condition.text).trim().replace(/[.,]$/, ''))) { sp.condRead = true; return sp; } }
  // T281: "<recipients> are dealt [combat] damage, if any of that damage was dealt by <a source>" (Mindblade Render): an
  // intervening if (603.4) over the same batch: the instance counts only when one of its records has such a source
  { const c = lc(rec.a.trigger && rec.a.trigger.condition && rec.a.trigger.condition.text).trim().replace(/[.,]$/, '');
    const m = /^if any of that damage was dealt by (.+)$/.exec(c);
    if (m && sp.form === 'recipient' && !sp.from) { const s = anySelector(m[1], def, 'from'); if (!s || s.player) return { unread: 'if any of that damage was dealt by ' + m[1] }; sp.anyBy = s; sp.condRead = true; return sp; } }
  // b26 (Matoc, Lavamancer): "Whenever a source you control deals damage, if at least one permanent or player was dealt exactly 2 of
  // that damage": a recipient dealt exactly that much of the instance (damage-events.js anyExact)
  { const c = lc(rec.a.trigger && rec.a.trigger.condition && rec.a.trigger.condition.text).trim().replace(/[.,]$/, '');
    const m = /^if at least one (?:permanent or player|player or permanent) was dealt exactly (\w+) of that damage$/.exec(c);
    if (m && sp.form === 'source' && num(m[1]) != null) { sp.anyExact = num(m[1]); sp.condRead = true; return sp; } }
  if (condRead(rec, sp) || (sp.later && /\bthis (?:turn|combat)$/.test(lc(rec.a.trigger && rec.a.trigger.condition && rec.a.trigger.condition.text).trim().replace(/[.,]$/, '')))) sp.condRead = true;     // otherwise a real condition ("if you have no cards in hand"): the condition part's
  return sp;
}
function read(rec, def) {
  const tr = (rec.a && rec.a.trigger) || {};
  const k = String((rec.a && rec.a.text) || '') + '|' + ((def && def.name) || '') + '|' + lc(tr.condition && tr.condition.text) + '|' + !!rec.keyword;
  if (tr[RDKEY] && tr[RDKEY].k === k) return tr[RDKEY].v;
  if (tr[RDKEY] && !(def && def.name)) return tr[RDKEY].v;     // asked without the card (Game restatedCond): the card's own reading
  let v;
  try { v = readRd(rec, def || {}); } catch (e) { v = { unread: 'reader error: ' + e.message }; }
  if (rec.a && rec.a.trigger) Object.defineProperty(tr, RDKEY, { value: { k, v }, enumerable: false, configurable: true, writable: true });
  return v;
}
/** cards.js castOptions: read every damage trigger of the card (both faces). */
function parse(def) {
  for (const d of [def, def && def.backDef, def && def.frontDef].filter(Boolean)) for (const rec of d.triggers || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event)) read(rec, d);
}
module.exports = { read, parse, EVENTS, headOf, selector, anySelector, condRead };
