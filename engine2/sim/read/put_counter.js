'use strict';
// Reader for the part put_counter (P3, 9 Dec): every wording decision about "put N <kind> counters on <what>", "<who> gets
// N <kind> counters", "<this> enters with N <kind> counters", and the replacements that change how many counters are put
// (Doubling Season, Hardened Scales, Vorinclex …) is made here, once, when the card is loaded. The handler (effects.js
// OPS.put_counter), the counter event (game.js Game#addCounter / Game#givePlayerCounter), the entering path
// (Game#_entered) and rules.js read only the fields written under `e.rd`:
//
//   key       the words it was read from (an effect copied with other words is read again)
//   form      'put'           counters of `kind` (`kinds`: several kinds in one clause) on the objects the effect names
//             'player'        counters a player gets: `players` 'you' | 'each_opponent' | 'each_player' | 'target' (a
//                             target player / opponent, chosen on the stack) | 'that' (a player an earlier part named:
//                             defending player, that player, its controller)
//             'enters_with'   this permanent enters with them (a replacement, 614.1c; also "escapes with", "if it was
//                             kicked …"): put on as it enters (Game#_entered), by its controller (122.6a)
//             'enters_extra'  other permanents enter with additional counters (Metallic Mimic, Renata, Gev):
//                             `extra` { other, types, sub, notSub, nontoken, legendary, chosenType, lostLife, mvMax }
//             'with_return'   "… return it to the battlefield with N <kind> counters on it": put on as the returned
//                             permanent enters (the return reads ctx.next.rd)
//             'modify'        a replacement that changes how many counters are put (616): `mod` (below)
//             'double'        "double the number of (each kind of | +1/+1) counters on …": `dblKinds` 'each' | '+1/+1'
//             'those_counters' "put its / those / <name>'s counters on …" (122.8 / 122.9): each kind it had, that many (last
//                             known). `from` 'evt' (the permanent the trigger is about) | 'self'; `onlyKind`; `onto` 'self' |
//                             'targets' | 'aimed' (what the effect before it targeted) | 'last' (what the effect before it made)
//             'move_to'       "move N counters from A onto B": `from` 'prev' (the remove_counter before it takes them; it is
//                             marked e.rdMove) | 'self' | 'among' (`among` {types, other}); `amount` 'one' | 'all' | 'any' |
//                             'some' | 'each_missing'; `kind` or null (any kind: chosen); `onto` 'targets' | 'self' | 'evt' | 'aimed'
//             'same_counters' `from` 'self' (Denry Klin's, onto the creature that entered) | 'evt_bundle' (the counters just put,
//                             Captain Marvel) | 'evt_kinds' (one of each of those kinds, Aragorn)
//             'another_kind'  a counter of a kind already there: `scope` 'one' (chosen) | 'each' (every kind) | 'courier' |
//                             'each_other' | 'pets'; `players` (a player may be the target); `orRemove` (or remove one instead)
//             'move'          "move any number of +1/+1 counters …" (the remove_counter before it chose: ctx.moveCounters)
//             'vow'           each player puts one on a creature they control (Promise of Loyalty): ctx.vowed
//             'blight'        blight N (701.?): that player puts N -1/-1 counters on a creature they control
//             'class_level'   a Class's "Level N" (716.2a): not a counter
//             'keyword'       a keyword action whose counters are put by its own code (`keyword`: amass, earthbend, incubate, …; bolster is a plain put on the least-toughness creature, filter.js)
//   kind      the counter kind (lower case, '+1/+1' when the data names none on a P/T put)
//   n         an amount the words give when the data gives none (a spec F.quantity reads)
//   distribute "distribute N counters among …": N in all, at least one on each target (601.2d)
//   anaphor   'blinked' — "put a counter on it" after a blink: the permanent that came back
//             'made' — "create a … token and put N counters on it": the token(s) the create_token before it made
//   eachPlayer "target player puts … on each creature they control" (Shadrix): that player's creatures
//   upTo      "up to N target …"
//   mod       { op: 'mult' | 'add' | 'half', k, kinds: null | [kind…], perm: null | { types, sub, other, self }, owner:
//             'you' | 'any' (whose permanents: the replacement's controller's, or anyone's), players: null | 'you' | 'any',
//             putter: null | 'you' | 'opp' (who must be putting them: "if you would put", "if an opponent would put"),
//             effectOnly: true when "an effect" puts them (a cost does not: Doubling Season) }
//   unread    the words not understood: the handler records a gap (Game#skip) and does nothing, never a guess
//
// parse(def) is called from cards.js; read(e, a, def) is also called lazily by the handler for effects built at run time.

const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20 };
const PLAYER_KINDS = new Set(['energy', 'experience', 'poison', 'rad', 'ticket', 'contract']);   // (contract: Miss Highwater, mix401 g11)
const norm = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const lc = s => norm(s).toLowerCase();
const numOf = w => (w == null ? null : NUM[w] != null ? NUM[w] : /^\d+$/.test(w) ? +w : null);
// the words of one amount: "a", "two", "X", "that many", "a number of … equal to …"
const AMT = '(a|an|one|two|three|four|five|six|seven|eight|nine|ten|twenty|\\d+|x|that many|twice that many|a number of|any number of|an additional|additional|n|that much)';
// one counter kind as printed: "+1/+1", "-1/-1", "flying", "first strike", "name sticker"
const KIND = '([+-]\\d+\\/[+-]\\d+|[a-z][a-z-]*(?: [a-z][a-z-]*)?)';

// Keyword actions filed as put_counter: their own code puts the counters (effects.js runList / k7c / game.js).
const KEYWORD_ACTIONS = [
  ['amass', /^(?:then )?amass(?:es)? (?:[a-z]+ )?(\d+|x)\b/],
  ['earthbend', /^(?:then )?earthbend (\d+|x)\b/],
  ['incubate', /^incubate (\d+|x)\b/],
  ['start_engines', /^start your engines!?$|\bspeed\b|\bmax speed\b/],
  ['level_up', /^level up\b/],
];

function kindOf(e, words) {
  if (e.counter_kind) return String(e.counter_kind).toLowerCase();
  const m = new RegExp('\\b' + AMT + ' ' + KIND + ' counters?\\b').exec(words);
  return m ? m[2] : null;
}

/** The counter replacement of a replacement ability's words (Doubling Season …) → mod, or null when not one. */
function modOf(t) {
  t = lc(t).replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim().replace(/, rounded down\.?$/, ' instead, rounded down').replace(/ instead instead/, ' instead');
  // "if <who/what> would put/get …, <result> instead": the head ends at the comma before the result
  if (!/^if (?:an effect|you|an opponent|a modular triggered ability|one or more)\b/.test(t) || !/\binstead\b/.test(t)) return null;
  const cut = /, (?=(?:it puts|they put|put|you get|that many|twice|three times|half))/.exec(t);
  if (!cut) return null;
  const head = t.slice(0, cut.index), res = t.slice(cut.index + 2);
  if (!/\bwould (?:be )?(?:put|get)\b/.test(head)) return null;
  let op, k;
  if (/\btwice that many\b/.test(res)) { op = 'mult'; k = 2; }
  else if (/\bthree times that many\b/.test(res)) { op = 'mult'; k = 3; }
  else if (/\bthat many plus (one|two|1|2)\b/.test(res)) { op = 'add'; k = numOf(/\bthat many plus (one|two|1|2)\b/.exec(res)[1]); }
  else if (/\bhalf that many\b/.test(res) && /\brounded down\b/.test(t)) { op = 'half'; k = 2; }
  // t326 (Vizier of Remedies): "that many -1/-1 counters minus one are put on it instead": one fewer (none below zero)
  else if (/\bthat many (?:[+-]\d\/[+-]\d |[a-z]+ )?counters minus one\b/.test(res)) { op = 'add'; k = -1; }
  else return null;
  const mod = { op, k, kinds: null, perm: null, owner: 'you', players: null, putter: null, effectOnly: /^if an effect would put\b/.test(head), modularOnly: /^if a modular triggered ability\b/.test(head) };
  if (/^if you would\b/.test(head)) mod.putter = 'you';
  if (/^if an opponent would\b/.test(head)) mod.putter = 'opp';
  const km = /\bone or more ([+-]\d\/[+-]\d|\{e\}|[a-z]+) counters\b|\bone or more (\{e\})/.exec(head);
  if (km) { const kk = km[1] || km[2]; mod.kinds = [kk === '{e}' ? 'energy' : kk]; }
  else if (/would get one or more \{e\}/.test(head)) mod.kinds = ['energy'];
  // on what: "on a permanent you control", "on a creature you control", "on an artifact or creature you control", "on a
  // creature", "on a permanent or player", "on <name>", "on another creature you control", "on a creature or planeswalker
  // you control or on yourself", "if you would get"
  const on = /\bon (.+)$/.exec(head);
  const wh = on ? on[1].replace(/\bwould\b.*$/, '').trim() : '';
  if (/\byou would get\b|\bon yourself\b|\bor player\b/.test(head)) mod.players = /\bor player\b/.test(head) && mod.putter ? 'any' : 'you';
  if (on) {
    const permWords = wh.replace(/\bor on yourself\b|\bor player\b/g, '').trim();
    if (/^(?:a|an) permanent(?: you control| your team controls)?$/.test(permWords) || !permWords) mod.perm = { types: null };
    else if (/^(it|this creature|this permanent)$/.test(permWords) || /^[a-z][^ ]*(?:,| )/.test(permWords) === false && !/\b(?:a|an|another)\b/.test(permWords)) mod.perm = { self: true };
    else {
      const pm = /^(a|an|another) ([a-z ,]+?)(?: you control| your team controls)?$/.exec(permWords);
      if (!pm) return Object.assign(mod, { unread: 'what: ' + wh });
      const words = pm[2].split(/,? or |, /).map(s => s.trim()).filter(Boolean);
      const TYPES = ['creature', 'artifact', 'planeswalker', 'land', 'enchantment', 'permanent', 'spacecraft', 'planet'];
      const types = [], sub = [];
      for (const w of words) { if (TYPES.includes(w)) types.push(w); else sub.push(w.replace(/s$/, '')); }
      mod.perm = { types: types.includes('permanent') ? null : types.filter(x => x !== 'spacecraft' && x !== 'planet'), sub: sub.length ? sub : null, other: pm[1] === 'another' };
      if (types.includes('spacecraft') || types.includes('planet')) mod.perm.sub = (mod.perm.sub || []).concat(types.filter(x => x === 'spacecraft' || x === 'planet'));
    }
    mod.owner = /\byou control\b|\byour team controls\b/.test(wh) ? 'you' : mod.perm && mod.perm.self ? 'you' : 'any';
    if (!mod.players && /^(?:a|an) permanent or player$|^(?:a|an) permanent or player\b/.test(wh)) mod.players = 'any';
  }
  // "If an effect would put … on a permanent you control": only permanents; "if you would get": only you
  if (/\byou would get\b/.test(head)) mod.perm = null;
  return mod;
}

/** "Each other creature you control [of the chosen type] enters with an additional +1/+1 counter on it" → extra. */
function extraOf(raw) {
  let orig = norm(raw).replace(/\([^)]*\)/g, '').trim().replace(/^[A-Z][A-Za-z' ]* — /, '');      // an ability word ("Federation — ")
  // "As long as this creature is in your graveyard, …" (Dearly Departed): it works from there
  const fromGy = /^as long as this creature is in your graveyard, /i.test(orig); if (fromGy) orig = orig.replace(/^as long as this creature is in your graveyard, /i, '');
  // "… and as a Mutant in addition to its other types" (Master Biomancer): a subtype it enters with too
  const asM = / and as an? ([A-Z][a-z]+) in addition to its other types\.?$/.exec(orig); if (asM) orig = orig.slice(0, asM.index) + '.';
  let t = orig.toLowerCase();
  // e3e415 (Blue, Loyal Raptor: "For each kind of counter on Blue, Loyal Raptor, each other Dinosaur you control enters with a counter of
  // that kind on it."): one counter of each kind on the source as the other enters (Game#entersExtras x.kindsOfSrc)
  { const km = /^[Ff]or each kind of counter on .+?, each other ([A-Z][a-z]+) you control enters with a counter of that kind on it\.?$/.exec(orig);
    if (km) return { other: true, nontoken: false, legendary: false, types: ['creature'], sub: [km[1].toLowerCase()], notSub: null, chosenType: false, lostLife: false, kind: null, n: 1, kindsOfSrc: true }; }
  const m = /^(?:(as long as an opponent lost life this turn), )?(?:this turn, )?(each other|each|other|other nontoken|nontoken|legendary)? ?(.*?) you control (?:of the chosen type |that's (?:a|an) ([a-z]+(?: or (?:a|an) [a-z]+)?) )?enters? with (an additional|(?:a|an|one|two|three|\d+|x) additional|additional|an additional x|a number of additional) ([+-]\d\/[+-]\d|[a-z]+) counters? on (?:it|them)(?: for each (.+?)| equal to (.+?)| if its mana value is (\d+) or less)?\.?$/.exec(t);
  if (!m) return null;
  const who = (m[2] || '') + ' ' + m[3];
  const x = { other: /\bother\b/.test(who), nontoken: /\bnontoken\b/.test(who), legendary: /\blegendary\b/.test(who), types: [], sub: null, notSub: null, chosenType: /of the chosen type/.test(t), lostLife: !!m[1], kind: m[6] };
  const nouns = m[3].replace(/^(?:other|nontoken|legendary) /, '').trim().split(/ and | or /).map(s => s.trim());
  for (const w of nouns) {
    const ws = w.split(' ');
    for (const one of ws) {
      if (/^(creatures?|vehicles?|planeswalkers?|permanents?)$/.test(one)) { const ty = one.replace(/s$/, ''); if (ty === 'vehicle') (x.sub = x.sub || []).push('vehicle'); else if (ty !== 'permanent') x.types.push(ty); }
      else if (/^non-?([a-z]+)$/.test(one) && one !== 'nontoken') (x.notSub = x.notSub || []).push(/^non-?([a-z]+)$/.exec(one)[1]);
      else if (one === 'nontoken') x.nontoken = true;
      else if (one === 'legendary') x.legendary = true;
      else if (one === 'colorless') x.colorless = true;
      else if (one) (x.sub = x.sub || []).push(one.replace(/s$/, ''));
    }
  }
  if (m[4]) x.sub = (x.sub || []).concat(m[4].split(/ or (?:a|an) /).map(s => s.trim()));
  // subtypes are capitalised in the printed words ("Each other Rogue creature"); anything else is not understood
  const caps = new Set((orig.match(/\b[A-Z][a-z'-]+\b/g) || []).map(w => w.toLowerCase().replace(/s$/, '')));
  if (x.sub) for (const w of x.sub) if (w !== 'vehicle' && w !== 'spacecraft' && !caps.has(w)) return { unread: 'which permanents: ' + m[3] };
  if (x.notSub) for (const w of x.notSub) if (!caps.has(w) && !caps.has('non-' + w)) return { unread: 'which permanents: ' + m[3] };
  if (m[8] && !/^(?:[a-z' ,-]+'s|this creature's) (?:power|toughness)$/.test(m[8])) return { unread: 'how many: ' + m[8] };
  if (fromGy) x.zone = 'graveyard';
  if (asM) x.asSub = asM[1].toLowerCase();
  // "for each creature type among non-Borg creatures you already control" (Jean-Luc): the distinct creature types among them
  { const ct = m[7] && /^creature types? among (?:non-?([a-z]+) )?creatures you (?:already )?control$/.exec(m[7]);
    if (ct) { if (ct[1] && !caps.has(ct[1]) && !caps.has('non-' + ct[1])) return { unread: 'how many: ' + m[7] }; x.perKind = 'creature_types'; x.perNotSub = ct[1] || null; } }
  if (!x.types.length && !x.sub) x.types = ['creature'];
  if (m[7]) { x.per = m[7]; if (/^opponent who lost life this turn$/.test(m[7])) x.perKind = 'opp_lost_life'; }
  if (m[8]) x.equal = m[8];
  if (m[9]) { x.mvMax = +m[9]; x.elseN = 3; }
  const amt = /^(a|an|one|two|three|\d+|x)? ?additional/.exec(m[5]);
  x.n = amt && amt[1] && amt[1] !== 'x' ? numOf(amt[1]) : amt && amt[1] === 'x' ? 'x' : 1;
  return x;
}

// ptext: the words of the effect a sub-effect with none of its own belongs to ("If it's a Spirit, put a +1/+1 counter on it.",
// Essence Flux: a branch whose put_counter has no text).
function walk(effs, a, def, where, ptext, before) {
  let prev = before || null;   // T83: a branch's first effect follows the effect before the branch ("create a … token. Put a +1/+1 counter on it if …")
  for (const e of effs || []) {
    if (!e) continue;
    // K8 (Constrictor Sage): "Tap target creature an opponent controls and put a stun counter on it": the data's counter effect
    // has no words and no target count, so nothing was put; it is the same one target as the effect before it
    // (T326, Zygon Infiltrator: the same with the words "and put a stun counter on it.")
    if (e.op === 'put_counter' && (!e.text || /^and put an? [^.]*?counters? on it\.?$/i.test(String(e.text).trim())) && prev && prev.target && prev.target.n_targets === 1 && !prev.target.up_to && e.target && e.target.who === 'any' && !e.target.n_targets
      && JSON.stringify(e.target.object || null) === JSON.stringify(prev.target.object || null) && /\band put an? [^.]*?counters? on it\b/i.test(String((a && a.text) || ''))) e.target.n_targets = 1;
    if (e.op === 'put_counter') read(e, a, def, where, ptext, prev);
    const before = prev; prev = e;
    const pt = e.text || ptext;
    // (T326, Outlaw Stitcher: "create a … token, then put two +1/+1 counters on that token for each …": a repeat's put follows the create too)
    walk(e.sub, a, def, where, pt, (e.op === 'branch' && e.condition || e.op === 'repeat_for_each') && before && before.op === 'create_token' ? before : null); walk([].concat(e.then || []), a, def, where, pt); walk([].concat(e.else || []), a, def, where, pt);
    // (T185: a choice of counter kinds right after a return, "Put a +1/+1 counter or a loyalty counter on it": each option follows the return)
    if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o), a, def, where, undefined, e.op === 'modal' && before && before.op === 'reanimate' ? before : null);
  }
}

function parse(def) {
  const W = { activated: 'activated', triggers: 'triggered', statics: 'static', replacements: 'replacement', gyAbilities: 'activated', handAbilities: 'activated', loyaltyAbilities: 'activated', manaAbilities: 'activated' };
  for (const k of Object.keys(W)) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walk(a.effects, a, def, W[k]); }
  for (const a of def.abilities || []) if (a && a.effects) walk(a.effects, a, def, a.kind === 'replacement' ? 'replacement' : a.kind === 'triggered' ? 'triggered' : a.kind);
  // "Whenever you put one or more counters on …" (no kind named): one trigger for one counter event, whatever kinds it has
  for (const r of def.triggers || []) { const tr = r && r.a && r.a.trigger; if (tr && tr.event === 'counter_placed') tr.rdOnce = /^(?:[^—]*— )?whenever (?:you put )?one or more counters (?:are put )?on\b/i.test(norm(r.a.text)); }
}

function read(e, a, def, where, ptext, prev) {
  if (!e || e.op !== 'put_counter') return null;
  const text = norm(e.text), at = norm(a && a.text);
  const key = text + '|' + (e.counter_kind || '') + '|' + JSON.stringify(e.n || null) + '|' + ((e.target && e.target.who) || '');
  if (e.rd && e.rd.key === key) return e.rd;
  const rd = e.rd = { key, form: 'put', kind: null };
  const t0 = lc(text).replace(/^(?:then |and |, )/, '').replace(/\.$/, '');
  // e3 (Infinite Authority): the counter "if that creature was destroyed this way" after a later destroy of the other creature: the
  // destroy's reading (read/destroy.js rd.counterFirst; effects.js later 'other')
  if (e.condition && /^at the beginning of the next end step, if that creature was destroyed this way$/.test(lc(String(e.condition.text || '').trim()).replace(/[.,]$/, '')) && (() => { const L = (a && a.effects) || [], pv = prev || L[L.indexOf(e) - 1]; return !!pv && pv.op === 'destroy' && /\bdestroy the other creature at end of combat\. at the beginning of the next end step, if that creature was destroyed this way, put an? \+1\/\+1 counter on the first creature\.?$/i.test(String((a && a.text) || '').trim()); })()) {
    rd.form = 'by'; rd.by = 'destroy'; rd.kind = lc(e.counter_kind || '+1/+1'); rd.condRead = true; return rd;
  }
  // T326 (Giant Oyster): "… target tapped creature doesn't untap …, and at the beginning of each of your draw steps, put a -1/-1 counter on
  // that creature" under "for as long as this creature remains tapped": a mark on that creature (effects.js put_counter 'drain_draw';
  // Game#drainDraw puts the counter in each of this player's draw steps while the source stays tapped)
  if (e.condition && /^at the beginning of each of your draw steps, for as long as (?:this creature|~) remains tapped$/.test(lc(String(e.condition.text || '').trim()).replace(/[.,]$/, '')) && e.counter_kind && (!t0 || /^put an? \S+ counter on that creature$/.test(t0)) && /\bat the beginning of each of your draw steps, put an? \S+ counter on that creature\b/.test(lc(at))) {
    rd.form = 'drain_draw'; rd.kind = lc(e.counter_kind); rd.condRead = true; return rd;
  }
  // T326 (Glyph of Delusion): "Put X glyph counters on target creature that target Wall blocked this turn, where X is the power of that
  // blocked creature.": two targets, the Wall and a creature it blocked this turn (o.blkWith); X that creature's power (effects.js
  // put_counter 'wall_blocked')
  if (e.counter_kind && /^put x [a-z]+ counters on target creature that target wall blocked this turn, where x is the power of that blocked creature\.?/.test(lc(at)) && e.target && e.target.object && /^that target wall blocked this turn$/i.test(String(e.target.object.text || '').trim())) {
    rd.kind = lc(e.counter_kind); rd.form = 'wall_blocked'; return rd; }
  // t326 (Sanctum Lurker): "empower Jace N\" (the data: create a Jace planeswalker token if you don't control one, then loyalty counters on
  // "a Jace token you control"): your Jace token (effects.js counterOnto 'empower')
  if (e.counter_kind && lc(e.counter_kind) === 'loyalty' && /\bempower ([a-z]+) \d+\b/.test(lc(at)) && e.target && e.target.object && e.target.object.token && (e.target.object.sub || []).map(lc).includes(/\bempower ([a-z]+) \d+\b/.exec(lc(at))[1])) {
    rd.kind = 'loyalty'; rd.onto = 'empower'; rd.empowerSub = /\bempower ([a-z]+) \d+\b/.exec(lc(at))[1]; return rd; }
  // house playtest A34 (Jolted Awake): "Choose up to one target artifact or creature card in your graveyard. You get {E}{E}. Then you
  // may pay an amount of {E} equal to that card's mana value. If you do, return it …": the player gets the energy (it went onto a
  // creature in play); the target is the graveyard card the later steps are about (effects.js put_counter 'gy_energy';
  // read/branch.js pay_energy_mv)
  { const jm = lc(e.counter_kind) === 'energy' && /^choose up to one target ((?:artifact|creature|enchantment|land|planeswalker)(?: or (?:artifact|creature|enchantment|land|planeswalker))*) card in your graveyard\. you get ((?:\{e\})+)\.?$/.exec(lc(e.text || '').replace(/\s*\([^)]*\)/g, '').trim());
    if (jm) { rd.form = 'gy_energy'; rd.kind = 'energy'; rd.types = jm[1].split(' or '); rd.n = { kind: 'fixed', value: jm[2].length / 3 }; return rd; } }
  // c5c34c (Ley Line): "At the beginning of each player's upkeep, that player may put a +1/+1 counter on target creature of their
  // choice.": the upkeep's player chooses whether, and the target (effects.js put_counter onto 'upkeep_player')
  if (a && a.kind === 'triggered' && /^at the beginning of each player'?s upkeep, that player may put a \+1\/\+1 counter on target creature of their choice\.?$/.test(lc(a.text || '').trim()) && e.counter_kind === '+1/+1') {
    rd.kind = '+1/+1'; rd.onto = 'upkeep_player'; rd.ownQual = true; return rd; }
  // c5c34c (Takklemaggot): "At the beginning of the upkeep of enchanted creature's controller, put a -0/-1 counter on that creature.": the
  // creature it enchants (effects.js counterOnto 'host')
  if (a && a.kind === 'triggered' && /^at the beginning of the upkeep of enchanted creature'?s controller, put an? [^ ]+ counter on that creature\.?$/.test(lc(a.text || '').trim()) && e.target && e.target.object && /^that creature$/i.test(String(e.target.object.text || '').trim())) {
    rd.kind = lc(e.counter_kind || ''); rd.onto = 'host'; return rd; }
  // house playtest A26 (Tarrian's Soulcleaver: "Whenever another artifact or creature is put into a graveyard from the battlefield, put
  // a +1/+1 counter on equipped creature."): the data names no object; the words do, the creature this is attached to. Unattached,
  // there is none and nothing is done (it was a creature of the pilot's choice).
  if (a && a.kind !== 'static' && !(e.target && (e.target.n_targets || e.target.object)) && (a.effects || []).filter(x => x && x.op === 'put_counter').length === 1
    && /\bput (?:an?|one|two|three|four|five|x|\d+) [a-z0-9+\/-]+ counters? on (?:equipped|enchanted) (?:creature|permanent|artifact|land)\.?$/.test(lc(e.text || a.text || '').replace(/\s*\([^)]*\)/g, '').trim())) {
    rd.kind = lc(e.counter_kind || ''); rd.onto = 'host'; rd.hostA26 = true; return rd; }
  // c5c34c (Chief Montgomery Scott): "You may put a creature or Spacecraft card from your hand onto the battlefield. It enters with X
  // additional +1/+1 counters on it if it's a creature and X additional charge counters on it if it's a Spacecraft": the card put
  // (ctx.last), each kind only for its type (rd.lastType; the data's condition is that type: read here)
  if (!t0 && !(e.target && e.target.who) && /\byou may put a creature or spacecraft card from your hand onto the battlefield\. it enters with x additional \+1\/\+1 counters on it if it'?s a creature and x additional charge counters on it if it'?s a spacecraft\b/.test(lc(at))) {
    const k = lc(e.counter_kind); rd.kind = k; rd.onto = 'last'; rd.lastType = k === '+1/+1' ? 'creature' : k === 'charge' ? 'spacecraft' : null; rd.condRead = true; return rd; }
  // c5c34c (The Parting of the Ways I): "For each nonland card exiled this way, put a number of time counters on that card equal to its
  // mana value.": each nonland card this ability exiled (effects.js put_counter 'per_exiled_mv'; the grant after it: ctx.suspendOnly)
  if (/^for each nonland card exiled this way, put a number of time counters on that card equal to its mana value$/.test(t0)) { rd.form = 'per_exiled_mv'; rd.kind = 'time'; rd.nonland = true; rd.condRead = true; return rd; }
  // T326 (Aegis of the Legion: "Whenever equipped creature mentors a creature, put a shield counter on that creature."): the
  // mentored creature (the 'mentors' event's object), not a target (effects.js put_counter evt_obj)
  if (a && a.kind === 'triggered' && /^whenever equipped creature mentors a creature, put an? [a-z0-9+\/-]+ counter on that creature\.?$/.test(lc(at).replace(/\s*\([^)]*\)/g, '').trim())) { rd.form = 'evt_obj'; rd.kind = lc(e.counter_kind); return rd; }
  // T326 (Centaur of Attention): "roll five six-sided dice and store those results on it" (o.storedDice, no counter) and "you may reroll
  // any number of this creature's stored results" (effects.js put_counter store_dice / reroll_stored; read/amount.js storedMode)
  { const m = /^roll (one|two|three|four|five|six|\d+) six-sided dice and store those results on it$/.exec(t0);
    if (m) { rd.form = 'store_dice'; rd.n = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 }[m[1]] || +m[1]; return rd; } }
  if (/^(?:you may )?reroll any number of this creature'?s stored results$/.test(t0)) { rd.form = 'reroll_stored'; return rd; }
  // e3e415 (Dismantle): "If that artifact had counters on it, put that many +1/+1 counters or charge counters on an artifact you
  // control": as many as the destroyed artifact had as it last existed (ctx.last, lastCounters), of one kind the controller picks
  // (the AI: +1/+1 on a creature, else charge), on an artifact of theirs (effects.js put_counter 'had_n_either')
  if ((/^put that many \+1\/\+1 counters or charge counters on an artifact you control$/.test(t0) || (!t0 && /\bput that many \+1\/\+1 counters or charge counters on an artifact you control\b/.test(lc(at)))) && /\bif that artifact had counters on it\b/.test(lc(at))) { rd.form = 'had_n_either'; rd.kinds = ['+1/+1', 'charge']; rd.condRead = true; return rd; }
  // e2 (Case of the Stashed Skeleton): "create a 2/1 black Skeleton creature token and suspect it" filed as a put_counter of kind
  // 'suspect': no counter, the suspect designation (701.60) on the token the step before it made (effects.js put_counter 'suspect_made')
  if (lc(e.counter_kind) === 'suspect' && /^suspect (?:it|them)$/.test(t0) && ((prev || (a && Array.isArray(a.effects) ? a.effects[a.effects.indexOf(e) - 1] : null)) || {}).op === 'create_token') { rd.form = 'suspect_made'; return rd; }
  // e2 (Elrond, Master of Healing): "put a +1/+1 counter on each of up to X target creatures, where X is the number of cards looked at
  // while scrying this way": one counter each, X the number of targets (the triggering scry's; effects.js put_counter rd.nTargets)
  { const m = /^put an? ([a-z0-9+/\-]+) counter on each of up to x target creatures, where x is the number of cards looked at while scrying this way$/.exec(t0);
    if (m) { rd.form = 'targets_x'; rd.kind = m[1]; rd.n = { kind: 'fixed', value: 1 }; rd.nTargets = { kind: 'variable', formula: 'the number of cards looked at while scrying this way' }; return rd; } }
  // D4f (Silkguard {X}{G}: "Put a +1/+1 counter on each of up to X target creatures you control"): one counter each, X targets, X the
  // spell's own (effects.js put_counter targets_x)
  { const m = /^put an? ([a-z0-9+/\-]+) counter on each of up to x target creatures(?: you control)?\.?$/.exec(t0 || '');
    if (m && e && e.n && e.n.kind === 'x') { rd.form = 'targets_x'; rd.kind = m[1]; rd.n = { kind: 'fixed', value: 1 }; rd.nTargets = { kind: 'x' }; return rd; } }   // (the data's own X amount: not the stand-in effects.js makes, n 1)
  // e3e415 (Martok, Hero of the Empire: battlefront): "… on each of up to X target creatures you control, where X is the number of opponents
  // you attacked this turn": the same, X counted as it resolves (filter.js quantity: Game#attackedByTurn)
  { const m = /(?:^|, )put an? ([a-z0-9+/\-]+) counter on each of up to x target creatures you control, where x is (the number of opponents you attacked this turn)$/.exec(t0 || lc(at).replace(/\.$/, ''));   // (the data keeps the words on the ability only)
    if (m) { rd.form = 'targets_x'; rd.kind = m[1]; rd.n = { kind: 'fixed', value: 1 }; rd.nTargets = { kind: 'variable', formula: m[2] }; return rd; } }
  // house playtest A23 (The Wise Mothman): "… on each of up to X target creatures, where X is the number of nonland cards milled this
  // way": the same, X the cards of the triggering mill (filter.js quantity: the event's whole batch)
  { const m = /(?:^|, )put an? ([a-z0-9+/\-]+) counter on each of up to x target creatures, where x is (the number of (?:non-?land )?cards milled this way)$/.exec(t0 || lc(at).replace(/\.$/, ''));
    if (m && a && a.kind === 'triggered') { rd.form = 'targets_x'; rd.kind = m[1]; rd.n = { kind: 'fixed', value: 1 }; rd.nTargets = { kind: 'variable', formula: m[2] }; return rd; } }
  // T326 (lock hole, Dust of Moments): "Put two time counters on each permanent with a time counter on it and each suspended
  // card": the suspended cards too (every player's, in exile); the permanents alone were read before
  { const m = /^put (one|two|three|four|five|a|an|\d+) time counters? on each permanent with a time counter on it and each suspended card$/.exec(t0);
    if (m) { rd.form = 'time_each'; rd.kind = 'time'; rd.n = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 }[m[1]] || +m[1]; return rd; } }
  // T326 day A (Trap the Trespassers): "For each creature with one or more votes, put that many stun counters on it, then tap it."
  // after a vote for objects (read/vote.js): each voted-for permanent gets one counter per vote (effects.js ctx.votes.per), then is
  // tapped (the tap after it acts on ctx.last)
  { const m = /^for each (creature|permanent) with one or more votes, put that many ([a-z]+) counters on it(?:, then tap it)?$/.exec(t0);
    if (m) { rd.form = 'votes_each'; rd.kind = m[2]; rd.tapAfter = /then tap it$/.test(t0); return rd; } }
  // T326: "Put two time counters on target permanent with a time counter on it or suspended card" (Shivan Sand-Mage): one
  // target, a permanent with a time counter or a suspended card in any exile (effects.js timeTarget)
  { const m = /^put (one|two|three|four|five|a|an|x|\d+) time counters? on target permanent with a time counter on it or suspended card$/.exec(t0);
    if (m) { rd.form = 'time_target'; rd.kind = 'time'; rd.ownQual = true; rd.n = m[1] === 'x' ? 'x' : { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 }[m[1]] || +m[1]; return rd; } }   // (T326 x: Timecrafting, X as paid)
  // T326: infect / wither's own reminder (Blight Mamba: the data filed "Infect" as a replacement with its two counters): the keyword
  // is the engine's (Game damage: -1/-1 and poison counters, 702.90 / 702.80), not these effects
  // c5c34c (Skeleton Scavengers): "When it regenerates this way, put a +1/+1 counter on it": the regeneration shield's (read/regenerate.js thenCounter)
  if (e.condition && /^when it regenerates this way$/i.test(String(e.condition.text || '').trim()) && a && a.kind === 'activated' && /:\s*regenerate (?:this creature|~|[^.]+)\. when it regenerates this way, put a [+-]1\/[+-]1 counter on it\.?$/i.test(String(a.text || '').trim())) { rd.form = 'by'; rd.by = 'regenerate'; rd.condRead = true; return rd; }
  if (a && a.kind === 'replacement' && /^(infect|wither)\.?$/.test(lc(at).replace(/\s*\([^)]*\)/g, '').trim()) && def && def.keywords && def.keywords.has && def.keywords.has(lc(at).replace(/\s*\([^)]*\)/g, '').trim().replace(/\.$/, ''))) { rd.form = 'by'; rd.by = 'keyword:' + lc(at).replace(/\s*\([^)]*\)/g, '').trim().replace(/\.$/, ''); return rd; }
  // T326 (Thromok the Insatiable: "Devour X, where X is the number of creatures devoured this way" filed as a replacement with its
  // reminder's counters): the keyword's (read/keyword.js devour param 'devoured', Game#_entered: X times X), not this effect
  if (a && a.kind === 'replacement' && /^devour x, where x is the number of creatures devoured this way\.?$/.test(lc(at).replace(/\s*\([^)]*\)/g, '').trim()) && def && def.keywords && def.keywords.has && def.keywords.has('devour')) { const K = require('./keyword').kw(def, 'devour'); if (K && K.param === 'devoured') { rd.form = 'by'; rd.by = 'keyword:devour'; return rd; } }
  // trip3 (Thunder-Thrash Elder: "Devour 3" filed as a replacement with its reminder's counters): the keyword's (read/keyword.js
  // devour, Game#_entered: N counters per creature devoured), not this effect
  if (a && a.kind === 'replacement' && def && def.keywords && def.keywords.has && def.keywords.has('devour')) { const dm = /^devour (\d+)\.?$/.exec(lc(at).replace(/\s*\([^)]*\)/g, '').trim()), K = dm && require('./keyword').kw(def, 'devour'); if (K && K.param === +dm[1]) { rd.form = 'by'; rd.by = 'keyword:devour'; return rd; } }
  // T227: "put two +1/+1 counters on it at the beginning of the next end step" (Protean Hydra) with no condition of the data's to
  // delay it: a delayed trigger (603.7) made as this resolves, rd.later 'end' | 'yourEnd' (effects.js put_counter later())
  const lm = !e.condition && / at the beginning of (the|your) next end step$/.exec(t0);
  if (lm) rd.later = lm[1] === 'your' ? 'yourEnd' : 'end';
  const t = lm ? t0.slice(0, lm.index) : t0, t1 = t;
  const aw = lc(at);
  const kind = rd.kind = kindOf(e, t || aw) || null;
  const who = (e.target && e.target.who) || null;
  if (e.n && /^the number of colors it is$/i.test(String((e.n.of && e.n.of.text) || e.n.formula || '').trim())) rd.perObj = true;   // T326: each target's own (Jared Carthalion)
  // c5c34c (Canopy Gargantuan): "on each other creature you control equal to that creature's toughness": each one's own
  // house playtest A72 (Experiment Twelve: "Whenever this creature or another creature you control is turned face up, put +1/+1 counters
  // on that creature equal to its power"): "its" is that creature, the one the counters go on, not the card with the ability
  { const ob0 = e.target && e.target.object, pm = e.n && !(e.target && e.target.n_targets) && ob0 && /^that creature$/i.test(String(ob0.text || '').trim()) && /^(?:equal to )?its (power|toughness)$/i.exec(String(e.n.formula || '').trim());
    if (pm) { rd.perObj = true; rd.nPer = { kind: 'variable', formula: "that creature's " + pm[1].toLowerCase() }; } }
  if (e.n && e.target && e.target.object && e.target.object.all && /^that creature'?s (?:power|toughness)$/i.test(String((e.n.of && e.n.of.text) || e.n.formula || '').trim())) rd.perObj = true;
  let obj = (e.target && e.target.object) || null;
  // T326: "Choose target creature, then choose another target creature for each time this spell was kicked" (Strength of the
  // Tajuru, multikicker): the words are a count, one target plus one per kick (601.2c), not a qualifier: rd.kickedN, played by
  // effects.js ownTargets; the filter keeps only the kind
  if (obj && /^target (creature|permanent), then another target \1 for each time this spell was kicked$/.test(lc(obj.text)) && def && def.keywords && def.keywords.has && def.keywords.has('multikicker')) { rd.kickedN = true; delete obj.text; }
  const formula = lc(e.n && e.n.formula);
  where = where || (a && a.kind === 'replacement' ? 'replacement' : '');
  // "This turn, each creature you control enters with an additional +1/+1 counter on it" (Combine Guildmage) / "+1: Until your next
  // turn, …, and each creature you control enters with an additional +1/+1 counter on it" (Arlinn, the Pack's Hope): an effect
  // that lasts (611.2a), not counters now: Game#entersExtras reads g.entersTemp (effects.js put_counter 'enters_temp')
  // e2 (Storyweave): "The next time one or more enchantment creatures you control enter this turn, each enters with two additional
  // +1/+1 counters on it": the same lasting effect, for the first such entering only (rd.once; Game#entersExtras)
  { const nx = /^the next time one or more ((?:artifact |enchantment |legendary )?)(creatures?|artifacts?|enchantments?|permanents?) you control enters? this turn$/.exec(lc((e.condition && e.condition.text) || '').trim().replace(/[.,]$/, ''));
    // (a spell's mode is filed as a static: where 'static' on a spell)
    const em = nx && /^each enters with (an?|one|two|three) additional (\+1\/\+1|[a-z]+) counters? on it$/.exec(t);
    if (em && where !== 'replacement' && (where !== 'static' || (def && def.isPermanent === false))) { const NW = { a: 1, an: 1, one: 1, two: 2, three: 3 };
      const types = [nx[1].trim(), nx[2].replace(/s$/, '')].filter(x => x && x !== 'legendary');
      rd.form = 'enters_temp'; rd.extra = { types, allTypes: true, n: NW[em[1]], kind: em[2], legendary: nx[1].trim() === 'legendary' }; rd.dur = 'turn'; rd.once = true; rd.kind = em[2]; rd.condRead = true; return rd; } }
  if (where !== 'replacement' && where !== 'static' && a && a.kind !== 'static' && a.kind !== 'replacement' && /\benters? with (?:an?|one|two|three) additional\b/.test(t)) {
    const dur = /^this turn, /.test(t) ? 'turn' : /^until your next turn, /.test(aw.replace(/^[+\u2212-]?\d+: /, '')) ? 'next_turn' : null;
    const x = dur ? extraOf(text.replace(/^(?:then |and )/i, '').replace(/^this turn, /i, '')) : null;
    if (x && !x.unread && !x.zone && !x.lostLife && !x.per && !x.equal && !x.perKind && x.n !== 'x') { rd.form = 'enters_temp'; rd.extra = x; rd.dur = dur; rd.kind = x.kind; return rd; }
  }
  // T262: "Tap one or two target creatures an opponent controls. Put a stun counter on each of them." (Succumb to the Cold): the
  // data gave the counter its own target, so a second, different pick was made. "Each of them" / "those creatures" are the
  // previous effect's targets (608.2b: only those still legal), no target of its own.
  if (prev && /^(?:tap|untap|put_counter)$/.test(prev.op) && prev.target && prev.target.n_targets && e.target && e.target.n_targets && /\bon (?:each of )?(?:them|those (?:creatures|permanents))$/.test(t)) rd.onPrev = true;
  // u mix331 g17 (Fear of Sleep Paralysis: "tap up to one target creature and put a stun counter on it", the counter filed with a target
  // of its own: one creature tapped, the commander beside it given the counter): "it" is the one target the tap before it chose
  if (prev && /^(?:tap|untap)$/.test(prev.op) && prev.target && prev.target.n_targets === 1 && e.target && e.target.n_targets === 1 && /^(?:and )?put an? [a-z+\/0-9-]+ counter on it\.?$/.test(t) && a && (String(a.text || '').toLowerCase().match(/\btarget\b/g) || []).length === 1) rd.onPrev = true;
  // house playtest A59 (Scroll of Isildur chapter II, Homesickness, Seasoned Cryomancer): the same sentence stored with no target of
  // its own, its object worded "each of them": the previous effect's targets too (it put its counters on nothing)
  if (prev && /^(?:tap|untap|put_counter)$/.test(prev.op) && prev.target && (prev.target.n_targets || prev.target.up_to) && e.target && !e.target.n_targets && obj && /^(?:each of )?(?:them|those (?:creatures|permanents))$/i.test(String(obj.text || '').trim())) rd.onPrev = true;
  // trip3 (Valgavoth's Onslaught): "then put X +1/+1 counters on each of those creatures" after "Manifest dread X times": the manifested
  // creatures (effects.js ctx.blinked), not the data's object
  if (prev && prev.op === 'repeat_for_each' && /^manifest dread (?:x|a|one|two|three|four|five|\d+) times$/i.test(String(prev.text || '').trim()) && /^(?:then )?put [^.]* counters? on each of those creatures\.?$/.test(t)) { rd.anaphor = 'blinked'; rd.blinkedAll = true; }
  // T326: "Create a 1/1 Squirrel token. Put a +1/+1 counter on that token …" (Animal Friend's granted trigger): no words of its own,
  // the object "that token" (tw a16 Kasmina, Enigma Sage's −X: "the created token"): what the create_token before it made (effects.js put_counter anaphor 'made': ctx.last)
  if (prev && prev.op === 'create_token' && !t && obj && /^(?:that token|those tokens|the created tokens?)$/i.test(String(obj.text || '').trim()) && !(e.target && e.target.n_targets)) rd.anaphor = 'made';
  // T266: "Put a +1/+1 counter on target creature you control, then double the number of +1/+1 counters on that creature / on it"
  // (Invigorating Surge, Visions of Dominance, Sazh Katzroy): the same target, not a second pick (the double was asked again, and
  // the AI's second pick, made as the spell was announced, found no counter yet: nothing doubled)
  else if (prev && /^(?:tap|untap|put_counter)$/.test(prev.op) && prev.target && prev.target.n_targets && /^(?:then )?double the number of\b.* on (?:it|that (?:creature|permanent))$/.test(t)) rd.onPrev = true;
  // T181: "When you next cast a creature spell this turn, that creature enters with two additional +1/+1 counters on it" (Yuna,
  // Grand Summoner's mana ability, Summon: Fenrir, Kumano Faces Kakkazan): a delayed trigger on your next spell of that kind this
  // turn (603.7); the spell is marked and enters with them (effects.js put_counter, Game#cast nextCastCounters, Game#_entered)
  { const NW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 };
    // (T259: no words of its own, its condition "When you next cast …": the ability's sentence that starts with it, Chocobo Camp)
    const ct = lc((e.condition && e.condition.text) || '').trim().replace(/[.,]$/, ''), ci = !t1 && /^when you next cast /.test(ct) ? aw.indexOf(ct + ', ') : -1;
    const t = ci >= 0 ? aw.slice(ci).replace(/\.(?:\s.*)?$/, '').replace(/\s*\([^)]*\)/g, '').trim() : t1;
    const m = /^when you next cast an? (creature|artifact|enchantment|noncreature|permanent) spell this turn, (?:that creature|that permanent|it) enters with (an|a|one|two|three|four|five) additional (\+1\/\+1|[a-z]+) counters? on it$/.exec(t)
      // T259: "a Bird creature spell" (Chocobo Camp): a subtype before the card type, the spell words read/trigger_cast_spell.js reads
      || ((x => x && !require('./trigger_cast_spell').readSpellWords(x[1]).unread ? x : null)(/^when you next cast an? ([a-z]+ (?:creature|artifact|enchantment)) spell this turn, (?:that creature|that permanent|it) enters with (an|a|one|two|three|four|five) additional (\+1\/\+1|[a-z]+) counters? on it$/.exec(t)));
    if (m) { rd.form = 'next_cast'; rd.spellType = m[1]; rd.n = NW[m[2]]; rd.kind = m[3]; if (/ /.test(m[1])) { rd.spellType = m[1].split(' ')[1]; rd.spellWords = m[1]; }
      if (e.condition && lc(String(e.condition.text || '').trim()).replace(/[.,]$/, '') === 'when you next cast ' + (/^[aeiou]/.test(m[1]) ? 'an ' : 'a ') + m[1] + ' spell this turn') rd.condRead = true; return rd; } }   // (the data's condition: the head restated)
  // T326: "When you cast this spell, each player sacrifices X creatures. This creature enters with two +1/+1 counters on it for
  // each creature sacrificed this way." (Gluttonous Hellkite): its own cast trigger; the spell on the stack enters with them
  // (effects.js put_counter 'cast_self': obj.castCounters, Game#_entered)
  // T326 (lock hole, Runadi, Behemoth Caller: "Whenever you cast a creature spell with mana value 5 or greater, that creature enters
  // with X additional +1/+1 counters on it, where X is its mana value minus 4"): the cast spell enters with them (effects.js
  // 'cast_that', the spell's castCounters as cast_self); it was read as counters on a target, and none were ever put
  if (kind && a && a.trigger && a.trigger.event === 'cast_spell' && /^whenever you cast an? [^,]*spell\b[^,]*, that creature enters with (?:an?|one|two|three|four|five|\d+|x) additional (?:\+1\/\+1|[a-z]+) counters? on it\b/.test(aw)) { rd.form = 'cast_that'; return rd; }
  if (kind && a && a.trigger && a.trigger.event === 'cast_spell' && /^when you cast this spell\b/.test(aw) && /^this creature enters with (?:an?|one|two|three|four|five|\d+|x) (?:additional )?(?:\+1\/\+1|[a-z]+) counters? on it\b/.test(t1)) { rd.form = 'cast_self'; return rd; }
  // T39: "return it to the battlefield with one fewer <kind> counter on it" (Nine-Lives Familiar): the data's counter step after
  // the return; the return puts them on as it enters (read/reanimate.js rd.fewer; effects.js withCountersOf: the number it had
  // as it last left the battlefield, minus one)
  if (prev && prev.op === 'reanimate' && formula === 'one fewer' && !text && kind && new RegExp('\\bwith one fewer ' + kind.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + ' counters? on (?:it|him|her)\\b').test(lc(norm(prev.text)))) { rd.form = 'with_return'; rd.fewer = true; return rd; }
  // T97: "exile it with a hit counter on it" (Mari, the Killing Quill): the data's counter step after the exile, no target: the
  // card that exile just exiled (effects.js exIt, ctx.last)
  if (prev && prev.op === 'exile' && !text && kind && !obj && new RegExp('\\bexile (?:it|that card|that creature) with an? ' + kind.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + ' counter on it\\b').test(aw)) rd.inExile = true;
  // c5 (Flamewar, Streetwise Operative): "exile that many cards from the top of your library face down. Put an intel counter on each
  // of them.": one counter on each card that exile just exiled (effects.js exIt); the data's amount was the words "each of them"
  if (prev && prev.op === 'exile' && kind && (formula === 'each of them' || e._exEach) && /^put an? [a-z+\/0-9-]+ counter on each of them\.?$/.test(lc(String(e.text || '')).trim()) && /\bexile [^.]*\bcards? from the top of your library(?: face down)?\. put an? [a-z+\/0-9-]+ counter on each of them\b/.test(aw)) { rd.inExile = true; rd.exEach = true; e.n = { kind: 'fixed', value: 1 }; e._exEach = true; }   // (e._exEach: the key changes with the amount, so the next read sees it)
  // c5c34c (Pako, Arcane Retriever: "exile the top card of each player's library and put a fetch counter on each of them"): one on
  // each card that exile just exiled (effects.js exIt); the data's target was each player, and no counter was put
  if (prev && prev.op === 'exile' && kind && /^and put an? [a-z+\/0-9-]+ counter on each of them\.?$/.test(lc(String(e.text || '')).trim()) && /\bexile the top card of each player'?s library and put an? [a-z+\/0-9-]+ counter on each of them\b/.test(aw)) { rd.inExile = true; rd.exEach = true; if (!e.n) e.n = { kind: 'fixed', value: 1 }; }
  // T326: "Put four time counters on each of those cards that has suspend" (Ecstatic Beauty): of the cards just exiled, only those
  // with suspend (Game#hasSuspend; the data's condition is that qualifier: effects.js rd.hasSuspend)
  if (kind === 'time' && /^put (?:a|one|two|three|four|five|six|\d+) time counters? on each of those cards that has suspend$/.test(t) && e.condition && /^each of those cards that has suspend$/.test(lc(String(e.condition.text || '').trim()))) { rd.hasSuspend = true; rd.condRead = true; }
  // K8b: "… on each creature target player controls" runs as Contagion Engine's (effects.js wideCounterTargets: target.object
  // all, the player chosen as it goes on the stack). Where the data gives the player but no object (Requisition Raid) the
  // object is the sentence's; any other shape of it is unread (it would put nothing anywhere)
  if (/\bon each (?:creature|permanent)s? target (?:player|opponent) controls\b/.test(t)) {
    if (e.target && /^target_(?:player|opponent)$/.test(e.target.who || '') && !obj && /\bon each creature target player controls\b/.test(t)) obj = e.target.object = { types: ['creature'], all: true };
    if (!(e.target && e.target.object && e.target.object.all)) { rd.unread = 'each creature target player controls: ' + text; return rd; }
  }

  // T326 (Dismantle: "Destroy target artifact. If that artifact had counters on it, put that many +1/+1 counters or charge counters on an
  // artifact you control."): as many counters as it last had (its lastCounters), of one of the two kinds, on an artifact of yours chosen
  // as it resolves (not a target; effects.js 'died_ctrs')
  if (lc(e.counter_kind) === '+1/+1 or charge' && e.n && /^that many$/i.test(String(e.n.formula || '').trim()) && a && Array.isArray(a.effects)
    && a.effects.some(x => x && x.op === 'branch' && (x.sub || []).includes(e) && /^if that artifact had counters on it$/i.test(String((x.condition && x.condition.text) || '').trim()))
    && e.target && e.target.object && (e.target.object.types || []).join() === 'artifact' && e.target.object.controller === 'you' && !e.target.n_targets) {
    rd.form = 'died_ctrs'; rd.choiceKinds = ['+1/+1', 'charge']; rd.kind = '+1/+1'; return rd;
  }
  // T326 (Rampaging Geoderm: "target attacking creature gets +1/+1 until end of turn. If it's attacking a battle, put a +1/+1 counter on
  // it instead."): "it" in the branch that replaces the targeted effect before it is that effect's one target (anaphor 'prev')
  if (!rd.anaphor && /^put (?:a|an|one|two|three|\d+) [^.]*?counters? on it instead$/.test(t) && a && Array.isArray(a.effects)) {
    const bi = a.effects.findIndex(x => x && x.op === 'branch' && (x.sub || []).includes(e)), pe = bi > 0 ? a.effects[bi - 1] : null;
    if (pe && pe.target && pe.target.n_targets === 1 && !pe.target.up_to && !(e.target && e.target.n_targets)) { rd.anaphor = 'prev'; Object.defineProperty(rd, 'prevE', { value: pe, enumerable: false, configurable: true }); }
  }
  // T326 (Fishing Pole: a granted '{1}, {T}, Tap Fishing Pole: Put a bait counter on Fishing Pole.'; the data's object "the Equipment
  // granting this ability"): the permanent that grants it (ctx.granter), not the one that has it
  if (!rd.anaphor && obj && /^the (?:equipment|aura|permanent) granting this ability$/i.test(String(obj.text || '').trim())) rd.anaphor = 'granter';
  // e3 (Kianne, Dean of Substance: "Exile the top card of your library. If it's a land card, put it into your hand. Otherwise, put a study
  // counter on it."; Imbraham, Dean of Theory: "Exile the top X cards of your library and put a study counter on each of them."): on the
  // cards that exile took, in exile (effects.js put_counter anaphor 'exiled')
  if (!rd.anaphor && !(e.target && e.target.n_targets) && (/^\{t\}: exile the top card of your library\. if it'?s an? [a-z]+ card, put it into your hand\. otherwise, put an? [a-z]+ counter on it\.?$/.test(lc(at).trim())
    || (/^(?:and )?put an? [a-z]+ counter on each of them$/.test(t) && prev && prev.op === 'exile' && prev.zone_from === 'library' && /\bexile the top x cards of your library and put an? [a-z]+ counter on each of them\b/.test(lc(at))))) rd.anaphor = 'exiled';
  // e3 (Musician): the counter brings "At the beginning of your upkeep, destroy this creature unless you pay {1} for each … counter on
  // it" with it: a harmful counter, aimed at an opponent's creature (effects.js wideCounterTargets rd.harm)
  if (obj && e.target && e.target.n_targets && /\. if it doesn'?t have "at the beginning of your upkeep, destroy this creature unless you pay (?:\{\d+\})+ for each [a-z]+ counter on it,?" it gains that ability\.?$/.test(lc(at).trim())) rd.harm = true;
  // e3 (Hankyu: 'Equipped creature has "{T}: Put an aim counter on Hankyu"'; the data's object is the holder's): the counter goes on
  // the Equipment named, the permanent granting the ability (ctx.granter)
  if (!rd.anaphor && obj && obj.or_self && a && a.kind === 'static' && def && def.name && /^equipped creature has "/.test(lc(at))
    && lc(at).includes('"{t}: put ' + (/^[aeiou]/.test(lc(e.counter_kind)) ? 'an ' : 'a ') + lc(e.counter_kind) + ' counter on ' + lc(def.name) + '"')) rd.anaphor = 'granter';
  // c5c34c (Rakdos Riteknife: 'Equipped creature … has "{T}, Sacrifice a creature: Put a blood counter on Rakdos Riteknife."'; the
  // data's object is "on Rakdos Riteknife"): the Equipment named, the permanent granting the ability (ctx.granter)
  if (!rd.anaphor && obj && a && a.kind === 'static' && def && def.name && lc(String(obj.text || '').trim()) === 'on ' + lc(def.name)
    && /^equipped creature\b[^"]* has "/.test(lc(at)) && lc(at).includes(' counter on ' + lc(def.name) + '."')) { rd.anaphor = 'granter'; rd.ownQual = true; }

  // T79: "Tap target creature defending player controls and put a stun counter on it" (Mjölnir): the data gave the counter a
  // target of its own (the AI put it on another player's creature): "it" is the one target of the effect before it
  if (prev && /^put (?:a|an|one|two|three|four|\d+) [^.]*?counters? on it$/.test(t) && prev.target && prev.target.n_targets === 1 && !prev.target.up_to && prev.target.object && /\btarget\b/.test(lc(prev.text))
    && e.target && e.target.who === 'any' && e.target.n_targets === 1) { rd.anaphor = 'prev'; Object.defineProperty(rd, 'prevE', { value: prev, enumerable: false, configurable: true }); }

  // c5c34c (Splash Lasher "tap up to one target creature and put a stun counter on it"): the data gave the wordless counter a target
  // of its own (the AI tapped one creature and stunned another); "it" is the up-to-one target of the tap before it (none: no counter)
  if (!rd.anaphor && prev && prev.op === 'tap' && !t && prev.target && prev.target.n_targets === 1 && prev.target.up_to && e.target && e.target.who === 'any' && e.target.n_targets === 1
    && JSON.stringify(e.target.object || null) === JSON.stringify(prev.target.object || null) && /\btap up to one target [^.]*?\band put an? [^.]*?counters? on it\b/i.test(String((a && a.text) || ''))) { rd.anaphor = 'prev'; Object.defineProperty(rd, 'prevE', { value: prev, enumerable: false, configurable: true }); }

  // T145: "for each opponent, tap up to one target … . Put X stun counters on each of those permanents" (Omega): the targets
  // the effect before it chose (ctx.picked), never a target of its own
  if (!rd.anaphor && prev && /^put (?:a|an|one|two|three|x|\d+) [^.]*?counters? on each of those (?:permanents|creatures)$/.test(t) && prev.target && prev.target.n_targets && /\btarget\b/.test(lc(prev.text))
    && obj && /^each of those (?:permanents|creatures)$/i.test(String(obj.text || '').trim())) { rd.anaphor = 'prev'; Object.defineProperty(rd, 'prevE', { value: prev, enumerable: false, configurable: true }); }

  // (u mix349 g19: Lost in the Maze, "tap X target creatures. Put a stun counter on each of those creatures you don't control", the
  // data's counter "on each creature an opponent controls" counted that many and given no target): the creatures the tap before it
  // chose, those of them its controller doesn't control, a counter apiece as the words say
  { const m = !rd.anaphor && prev && /^(?:tap|untap)$/.test(prev.op) && /\b(?:tap|untap) (?:up to )?(?:x|one|two|three|\d+) target\b/.test(lc(prev.text))
      ? /^put (a|an|one|two|three|\d+) [^.]*?counters? on each of those (?:permanents|creatures) you don'?t control$/.exec(t) : null;
    if (m) { rd.anaphor = 'prev'; rd.notYours = true; rd.nWords = numOf(m[1]); Object.defineProperty(rd, 'prevE', { value: prev, enumerable: false, configurable: true }); } }

  // T288: "tap all creatures your opponents control, then put a stun counter on each of those creatures" (Monstrosity of the
  // Lake): the creatures the tap before it named (effects.js tapUntap ctx.tapPicks), tapped then or already tapped
  if (!rd.anaphor && prev && prev.op === 'tap' && prev.target && prev.target.object && prev.target.object.all && !/\btarget\b/.test(lc(prev.text))
    && /^(?:then )?put (?:a|an|one|two|three|x|\d+) [^.]*?counters? on each of those (?:permanents|creatures)$/.test(t)
    && obj && /^each of those (?:permanents|creatures)$/i.test(String(obj.text || '').trim())) rd.anaphor = 'tapped_all';

  // ── replacements that change how many counters are put (616) ──
  if (where === 'replacement' && /\bwould (?:be )?(?:put|get)\b/.test(aw) && (/\b(twice|three times|that many plus|half that many)\b/.test(aw + ' ' + formula) || /\bthat many (?:[+-]\d\/[+-]\d |[a-z]+ )?counters minus one\b/.test(aw))) {
    // the sentence of the ability that this effect is (Vorinclex: "… twice that many …. If an opponent would … half …")
    const sents = at.split(/(?<=\.)\s+(?=If )/).filter(x => /\bwould (?:be )?(?:put|get)\b/i.test(x));
    const want = /half/.test(formula) ? /half that many/i : /twice/.test(formula) ? /twice that many/i : /three times/.test(formula) ? /three times that many/i : /plus/.test(formula) ? /that many plus/i : null;
    const sent = (text && /\bwould\b/i.test(text) ? text : null) || (want && sents.find(x => want.test(x))) || sents[0] || at;
    const mod = modOf(sent);
    if (!mod) { rd.unread = 'counter replacement: ' + at.slice(0, 120); return rd; }
    if (mod.unread) { rd.unread = 'counter replacement ' + mod.unread; return rd; }
    rd.form = 'modify'; rd.mod = mod; return rd;
  }
  // T92: the same replacement made by a spell or an ability for a while ("{4}{W}: Until end of turn, if you would put one or more +1/+1
  // counters on a creature you control, put that many plus one ... instead", Prairie Dog): nothing makes it a replacement for the
  // turn, and the handler put no counter (a play-only gap): unread
  // T326 (Prairie Dog): "Until end of turn, if you would put one or more +1/+1 counters on a creature you control, put that many plus one
  // … instead": the same modification for this turn only (effects.js temp_modify: Game#counterMods g.tempCounterMods)
  // (b27 Brad Boimler, Eager Ensign: "if one or more counters would be put on a permanent you control, that many plus one of each of
  // those kinds of counters are put on that permanent instead")
  if (where !== 'replacement') { const tw = lc(text || '').trim().replace(/\.$/, ''), tm = /^(?:until end of turn, )?(if (?:you would put|one or more (?:[a-z0-9+\/-]+ )?counters would be put on) [^.]*\binstead)$/.exec(tw), tAll = lc(at || '');
    if (tm && !tAll.includes('until end of turn, ' + tm[1])) tm.length = 0;
    const mod = tm && tm[1] && /\bthat many plus\b/.test(tm[1]) ? modOf(tm[1]) : null; if (mod && !mod.unread) { rd.form = 'temp_modify'; rd.mod = mod; return rd; } }
  if (where !== 'replacement' && /\bif [a-z ]+ would (?:be )?(?:put|get)\b[^.]*\bcounters?\b[^.]*\binstead\b/.test(lc(text) + ' ' + aw) && /\b(twice|three times|that many plus|half that many)\b/.test(aw + ' ' + formula)) { rd.unread = 'counter replacement made for a while: ' + (text || at).slice(0, 120); return rd; }
  // ── stickers (Unfinity): "a sticker is not a counter" (123.1); they need the sticker sheets (103.2d), not modelled ──
  // T326 (Clandestine Chameleon): "you may put a sticker on a nonland permanent you own": as read/attach.js's (trip3, Command
  // Performance), no player here brings a sticker sheet, so no sticker is put (effects.js 'sticker')
  if (/^(?:then )?(?:you may )?put an? (?:name |art |ability |power and toughness )?sticker on (?:(?:a|target|another) [a-z ,-]+?|it)\.?$/.test(String(t || aw).trim())) { rd.form = 'sticker'; return rd; }   // ("on it": T326 Last Voyage of the _____)
  // e3e415 (Roxi, Publicist to the Stars): "distribute up to two art stickers among one or two nonland permanents you own": as above, no
  // sheet, so none is put
  if (/^distribute up to (?:one|two|three) (?:name |art |ability )?stickers among one or (?:two|three) nonland permanents you own\.?$/.test(String(t || aw).trim())) { rd.form = 'sticker'; return rd; }
  if (/^(?:you may )?put up to (?:two|three) (?:name |art |ability )?stickers on (?:it|~|this [a-z]+)\.?$/.test(String(t || aw).trim())) { rd.form = 'sticker'; return rd; }   // e3e415 (_____ _____ Rocketship): none put, as above
  // T326 (_____-o-saurus): "Put a +1/+1 counter on it for each unique vowel on that sticker.": no sticker was put (no sheet), so none
  if (e.n && /^for each unique vowel on that sticker$/i.test(String(e.n.formula || '').trim()) && /\byou may put a name sticker on it\b/.test(lc(aw))) { rd.form = 'sticker'; return rd; }
  // (e3e415 Sword-Swallowing Seraph: a counter on a creature "with a name sticker on it" is a real counter; the qualifier is filter.js's)
  // (e3e415 Wee Champion: "… If it's an art sticker, instead put a +1/+1 counter on this creature": the counter is a +1/+1 counter, the sticker only the condition)
  // (e3e415 Tusk and Whiskers: "Whenever you put an ability sticker on a creature, put a +1/+1 counter on that creature": the sticker is the
  // trigger's head, never fired (read/trigger_counter_placed.js 'sticker'); the counter is a real counter)
  // e3e415 (Finishing Move: "You get {TK}{TK}, then you may put a sticker on a nonland permanent you own."): the tickets are the
  // player's counters (below); the sticker is put by no one, as Clandestine Chameleon's (no sticker sheet)
  const tkSticker = kind === 'ticket' && who === 'you' && !obj && /^you get (?:\{tk\})+, then you may put an? sticker on a nonland permanent you own\.?$/.test(String(t || aw).trim());
  if (!tkSticker && /\bstickers?\b/.test(t || aw) && !/\bcounters?\b/.test(lc(e.counter_kind)) && !/^whenever you put an? (?:art |name |ability )?sticker on a creature, put an? \+1\/\+1 counter on that creature\.?$/.test(lc(aw).trim()) && !/^whenever you place a sticker, this creature gets \+1\/\+1 until end of turn\. if it's an art sticker, instead put a \+1\/\+1 counter on this creature\.?$/.test(lc(aw).trim()) && !/\bput an? [+\-\d\/a-z]+ counter on [^.]*\bwith an? (?:name |art |ability )?sticker on it\b/.test(t || aw)) { rd.unread = 'a sticker (123.1: not a counter; the sticker sheets of 103.2d are not modelled): ' + (t || aw).slice(0, 80); return rd; }
  // ── a Class's "Level N" ──
  if (kind === 'level' && /^level (\d+)$/.test(t)) { rd.form = 'class_level'; rd.level = +/(\d+)/.exec(t)[1]; return rd; }
  // ── keyword actions whose own code puts the counters ──
  for (const [k, re] of KEYWORD_ACTIONS) if (re.test(t)) { rd.form = 'keyword'; rd.keyword = k; return rd; }
  // house playtest A45 (Chrome Host Seedshark, Eyes of Gitaxias, Incubation Triformer, Marauding Dreadship, Sculpted Perfection):
  // incubate filed as "create an Incubator token" then "put N +1/+1 counters" under other words ("with X +1/+1 counters on it", "on the
  // created Incubator token"): the counter step is the incubate's own (read/create_token.js 'incubate' puts them), not a second put
  { const l = (a && a.effects) || [], i = l.indexOf(e), pv = prev || (i > 0 ? l[i - 1] : null);
    if (pv && pv.op === 'create_token' && pv.token && /^incubator$/i.test(String(pv.token.name || '')) && /\bincubates?\b/i.test(String((a && a.text) || '')) && lc(e.counter_kind) === '+1/+1' && !(e.target && (e.target.n_targets || (e.target.object && (e.target.object.types || e.target.object.or_self))))) { rd.form = 'keyword'; rd.keyword = 'incubate'; return rd; } }
  // ── "double the number of …" ──
  // P55c: or of one named kind ("double the number of time counters on …", The Millennium Calendar; growth, Paradox Zone)
  { const DBL = /^double the number of (each kind of counter|\+1\/\+1 counters|[a-z][a-z-]* counters)\b/i, d = DBL.exec(formula) || DBL.exec(t);
    if (d) { rd.form = 'double'; rd.dblKinds = /each kind/i.test(d[1]) ? 'each' : d[1].toLowerCase().replace(/ counters$/, '');
      if (/\bon each (?:creature|permanent) that had an? \S+ counter put on it this way\b/i.test(formula + ' ' + t)) rd.thisWay = true;   // T20 (Fangs of Kalonia): the ones the put before it reached (ctx.last)
      if (!(e.target && e.target.object) && /\bcounters on (?:this [a-z]+|~|it)(?!\w)/i.test(formula + ' ' + t)) rd.tgt = { or_self: true };   // (P55c: the data gives no target: Paradox Zone)
     rd.players = who === 'you' && !obj && !rd.tgt ? 'you' : null; return rd; } }   // (house5: "… counters on this creature" is the permanent's, not the player's: Primordial Hydra)
  // ── "move any number of +1/+1 counters …" (the remove_counter before it chose) ──
  if (/^any number of\b/.test(formula) && kind) { rd.form = 'move'; return rd; }
  // ── "put its counters on …" (122.8 / 122.9) ──
  const name = lc(def && def.name), first = name.split(',')[0];
  const isSelf = w => !!w && (/^(?:this [a-z]+|it|~)$/.test(w) || w === name || (first && w === first));
  const ofText = lc(e.n && e.n.of && e.n.of.text);
  const onto = /\bonto (.+?)(?:\.|$)/.exec(t || aw);
  // ── "move N counters from A onto B" (one action: the counters are removed, then put, 122.6 — replacements apply) ──
  // with the remove_counter before it ("Move a counter from target permanent you control onto a second target permanent",
  // Nesting Grounds): that half takes them (e.rdMove on it), this one puts them
  if (prev && prev.op === 'remove_counter' && /\bmove\b/.test(lc(prev.text) + ' ' + t + ' ' + aw)) {
    const mw = lc(prev.text) + ' ' + t + ' ' + aw + ' ' + lc(prev.n && prev.n.formula);
    const mk = /\bmoves? (?:a|an|one|any number of|all) ([+-]\d\/[+-]\d|[a-z]+) counters?\b/.exec(mw);
    const amount = /\bmove all (?:[+-]\d\/[+-]\d |[a-z]+ )?counters\b/.test(mw) ? 'all' : /\bmove (?:x|\d+|two|three|four|five) (?:[+-]\d\/[+-]\d |[a-z]+ )?counters\b/.test(mw) ? 'n' : /\bany number of\b/.test(mw) ? 'any' : /\bone or more counters\b/.test(mw) ? 'some'
      : /\ba counter of each kind not on\b/.test(mw) ? 'each_missing' : /\bmoves? (?:a|an|one) (?:[+-]\d\/[+-]\d |[a-z]+ )?counter\b/.test(mw) ? 'one' : null;
    if (!amount) { rd.unread = 'move how many: ' + mw.trim().slice(0, 100); return rd; }
    rd.form = 'move_to'; rd.from = 'prev'; rd.amount = amount; rd.kind = mk && !/^(?:counter|counters)$/.test(mk[1]) ? mk[1] : (e.counter_kind || prev.counter_kind || null);
    rd.onto = obj && obj.or_self && !obj.types ? 'self' : onto && /^that creature$/.test(onto[1]) && !(e.target && e.target.n_targets && /\btarget\b/.test(onto[1])) ? 'evt' : 'targets';
    if (onto && /^that creature$/.test(onto[1])) rd.onto = 'evt';
    prev.rdMove = { amount, kind: rd.kind };
    return rd;
  }
  // "move all counters from The Ozolith onto target creature" (no remove_counter of its own): from this permanent
  { const m = /^(?:you may )?move (all|any number of) counters from (.+?) onto (.+)$/.exec(t);
    if (m && isSelf(m[2])) { rd.form = 'move_to'; rd.from = 'self'; rd.amount = m[1] === 'all' ? 'all' : 'any'; rd.kind = null; rd.onto = isSelf(m[3]) ? 'self' : 'targets'; return rd; }
    // "Then move any number of counters from among creatures you control onto that creature" (Slippery Bogbonder) /
    // "move any number of +1/+1 counters from other permanents you control onto this creature" (Aetherborn Marauder)
    const mm = /^(?:then )?(?:you may )?move any number of (?:([+-]\d\/[+-]\d|[a-z]+) )?counters from (?:among )?(other )?(creatures|permanents) you control onto (that creature|this creature|it)$/.exec(t);
    if (mm) { rd.form = 'move_to'; rd.from = 'among'; rd.amount = 'any'; rd.kind = mm[1] || null; rd.among = { types: mm[3] === 'creatures' ? ['creature'] : null, other: !!mm[2] }; rd.onto = /^this creature$/.test(mm[4]) ? 'self' : 'aimed'; return rd; } }
  // T326 (Iron Apprentice): "When this creature dies, if it had counters on it, put those counters on target creature you
  // control": the data's amount "counters it had" (its kind '+1/+1' a guess): every kind it had, that many (its last counters)
  if (/^counters it had$/.test(formula) && /^when (?:this creature|~) dies, if it had counters on it, put those counters on target creature(?: you control)?\.?$/.test(String(aw || '').trim())) { rd.form = 'those_counters'; rd.onlyKind = null; rd.from = 'self'; rd.onto = 'targets'; return rd; }
  // ── "put its counters / those counters on …" (122.8 / 122.9): each kind the permanent had, that many ──
  { const w = [formula, ofText, t].join(' | ');
    const m = /(?:^|\| )(?:put )?(?:(its|those|this creature's|that creature's|([a-z0-9 ,'-]+)'s) (?:([+-]\d\/[+-]\d) )?counters|counters that were on it)(?: on (.+))?(?: \||$)/.exec(w);
    // T6: the amount itself is "its counters" / "this creature's counters" (no kind named): the data's counter_kind
    // ('+1/+1') is its guess, the words are every kind (122.8: Essence Channeler, Hei Bai, Ambitious Augmenter)
    const allKinds = /^(?:its|this creature's|that creature's) counters$/.test(formula);
    if (m && !/\bsame number\b/.test(w) && (!e.counter_kind || allKinds)) {
      rd.form = 'those_counters'; rd.onlyKind = m[3] || null;
      rd.from = m[1] === "this creature's" || (m[2] && isSelf(m[2])) ? 'self' : 'evt';
      const on = /\bon (.+?)(?:\.|$)/.exec(t) || [];
      const o = lc(on[1]);
      rd.onto = (obj && obj.named && lc(obj.named) === name) || isSelf(o) ? 'self' : /^that token$/.test(o) ? 'last' : /^that creature$/.test(o) ? 'aimed' : 'targets';
      return rd;
    } }
  // ── "the same number (and kind | of each kind) of counters" ──
  if (/^the same number of each kind of counter\b/.test(formula)) { rd.form = 'same_counters'; rd.from = 'self'; rd.onto = 'evt'; return rd; }   // Denry Klin: his onto the creature that entered
  if (/^the same number and kind\b/.test(formula) || /\bthe same number and kind of counters\b/.test(t)) { rd.form = 'same_counters'; rd.from = 'evt_bundle'; rd.onto = obj && obj.or_self ? 'self' : 'targets'; return rd; }   // Captain Marvel
  // "they put the same number and kind of counters on this creature" (Bold Plagiarist): the data keeps only "the same number" as
  // the amount and no words of its own; the ability's words say the kind and this creature
  if (/^the same number$/.test(formula) && !t && /\bput the same number and kind of counters on (?:this creature|~)\b/.test(aw)) { rd.form = 'same_counters'; rd.from = 'evt_bundle'; rd.onto = 'self'; return rd; }
  if (/^one of each of those kinds\b/.test(formula) || /\bone of each of those kinds of counters\b/.test(t)) { rd.form = 'same_counters'; rd.from = 'evt_kinds'; rd.onto = 'targets'; return rd; }   // Aragorn
  // e2 (Jhoira's Timebug): "If that permanent or card has a time counter on it, you may remove a time counter from it or put another
  // time counter on it." after "Choose target permanent you control or suspended card you own." (effects.js 'time_one'; cards.js
  // files the branch and its two modes as this one effect)
  if (/^if that permanent or card has a time counter on it, you may remove a time counter from it or put another time counter on it\.?$/.test(t) && /\bchoose target permanent you control or suspended card you own\b/.test(aw)) { rd.form = 'time_one'; return rd; }
  // ── "another counter of that kind" (a kind already on it) ──
  { const w = t + ' ' + aw;
    if (/\bchoose a counter on target (?:permanent or player|permanent or suspended card|[a-z]+(?: you control)?)\b/.test(w) && /\b(?:another counter of that kind|an additional counter of that kind|another of those counters)\b/.test(w)) {
      rd.form = 'another_kind'; rd.scope = 'one'; rd.players = /\bor player\b/.test(w); rd.orRemove = /\bremove that counter\b/.test(w); return rd; }
    if (/\bfor each kind of counter on target (?:permanent or player|permanent)\b/.test(w) && /\banother counter of that kind\b/.test(w)) {
      rd.form = 'another_kind'; rd.scope = 'each'; rd.players = /\bor player\b/.test(w); rd.orRemove = /\bor remove one from it\b/.test(w); return rd; }
    if (/(?:^| )choose a counter on a permanent you control\. put a counter of that kind on target permanent you control if it doesn't have a counter of that kind on it\b/.test(w)) { rd.form = 'another_kind'; rd.scope = 'courier'; return rd; }
    if (/(?:^| )choose a kind of counter on a creature you control\. put a counter of that kind on each other creature you control\b/.test(w) && !(e.counter_kind && e.counter_kind !== 'chosen')) { rd.form = 'another_kind'; rd.scope = 'each_other'; return rd; }   // (K8b: not the ability's other effect, Contractual Safeguard's shield counter)
    if (/^put a counter of that kind on either of those tokens$/.test(t)) { rd.form = 'another_kind'; rd.scope = 'pets'; return rd; } }
  // ── Promise of Loyalty: each player puts a vow counter on a creature they control ──
  if (who === 'each_player' && /^a creature they control$/.test(lc(obj && obj.text))) { rd.form = 'vow'; if (/\beach player may put\b/.test(t || aw)) rd.may = true; return rd; }   // (T184: Orzhov Advokist's "each player may")
  // T184: "each player may put two +1/+1 counters on a creature they control" (Agitator Ant): the same, each player choosing
  // whether to (rd.may; the data folds "each player may" into the object's words)
  if (who === 'each_player' && /^a creature they control; each player may$/.test(lc(obj && obj.text)) && /\beach player may put\b/.test(t || aw)) { rd.form = 'vow'; rd.may = true; rd.ownQual = true; return rd; }
  // T19: "Choose a player. They put two +1/+1 counters on a creature they control." (Gluntch): the controller chooses a player
  // (not a target), that player chooses one of their creatures (not a target) and puts the counters on it.
  if (/^choose a player\. they put (?:a|an|one|two|three|four|five|x|\d+) [^ ]+ counters? on a creature they control$/.test(t)) { rd.form = 'chosen_puts'; return rd; }
  // c5c34c (Haphazard Bombardment): "choose four nonenchantment permanents you don't control and put an aim counter on each of them": no
  // target; that many (all, when fewer), chosen as it resolves (effects.js put_counter 'choose_each'; the AI: the costliest)
  { const cm = /^choose (two|three|four|five) (non([a-z]+) )?permanents you don'?t control and put an? ([a-z]+) counter on each of them$/.exec(t);
    if (cm) { rd.form = 'choose_each'; rd.n = { two: 2, three: 3, four: 4, five: 5 }[cm[1]]; rd.notType = cm[3] || null; rd.kind = cm[4]; rd.theirs = true; rd.ownQual = true; return rd; } }
  // t326 (Fraying Line): "… that player may pay {2}. If they do, they put a rope counter on a creature they control.": the player
  // the trigger is about (the one who paid: read/branch.js other_pays) puts it on a creature of theirs (effects.js rd.payer)
  if (who === 'target_player' && /^a creature they control$/.test(lc(obj && obj.text)) && /\bthat player may pay (?:\{(?:\d+|[wubrgc])\})+\. if they do, they put (?:a|an|one|two|three|\d+) [^ ]+ counters? on a creature they control\b/.test(aw)) { rd.form = 'chosen_puts'; rd.payer = true; return rd; }
  // ── blight N ──
  // K7: the data files "blight N" (no "target") as an effect at a creature you control chosen as a TARGET (Shadow Urchin,
  // Chaos Spewer), or, after "you may blight N. If you do", as a wordless sub-effect (Scuzzback Scrounger, Sourbread Auntie):
  // the player chooses one of their creatures as it resolves (701.68?: not targeted). "Target opponent blights N" (Champion
  // of the Weird) is filed with counter_kind 'blight': that player blights (rd.players 'target').
  if (who === 'target_opponent' && (kind === 'blight' || kind === '-1/-1') && /\btarget opponent blights (\d+)\b/.test(t || aw) && !(obj && obj.types)) { rd.kind = '-1/-1'; rd.form = 'blight'; rd.players = 'target'; return rd; }
  if (kind === '-1/-1' && (who === 'you' || who === 'any' || !who) && obj && obj.controller === 'you' && (obj.types || []).join() === 'creature' && !/\btarget\b/.test(t)
    && (/^(?:you may )?blight (\d+)$/.test(t) || (!t && new RegExp('\\byou may blight ' + ((e.n && e.n.kind === 'fixed' && e.n.value) || 'x') + '\\b').test(aw)))) { rd.form = 'blight'; rd.players = 'you'; return rd; }
  if (kind === '-1/-1' && /\bblights? (\d+|x)\b/.test(t) && (!obj || (obj.controller === 'you' && !(e.target && e.target.n_targets)))) { rd.form = 'blight'; rd.players = who === 'you' || !who ? 'you' : who === 'each_player' || who === 'all' ? 'each_player' : 'each_opponent'; return rd; }
  // ── counters a player gets ──
  // T272: "its controller gets a poison counter" after "whenever a creature blocks" (Noxious Assault): the data keeps the creature
  // the pronoun names as the object ({creature, 'that blocks'}); the counter is the player's, the event creature's controller
  const ctlOfIt = who === 'controller' && (/^(?:its|that creature's) controller gets?\b/.test(t || '') || /(?:^|\. )when(?:ever)? [^,.]+, (?:its|that creature's) controller gets?\b/.test(aw));
  if (kind && PLAYER_KINDS.has(kind) && (ctlOfIt || !(obj && (obj.types || obj.or_self || obj.text && !/player/.test(lc(obj.text)))))) {
    rd.form = 'player';
    rd.players = who === 'each_opponent' ? 'each_opponent' : who === 'each_player' || who === 'all' ? 'each_player'
      : who === 'target_player' || who === 'target_opponent' ? (/\b(?:that|defending) player\b/.test(t) || /\bnot targeted\b/.test(lc(obj && obj.text)) ? 'that' : 'target')
      : who === 'controller' || who === 'owner' ? 'that' : 'you';
    if (kind === 'poison' && rd.players === 'you' && who !== 'you' && /\bopponent\b/.test(t)) rd.players = 'each_opponent';
    if (/^(?:defending player|that player|its controller) gets?\b/.test(t)) rd.players = 'that';
    // (u mix401 g11, Miss Highwater: "… they may discard their hand. If they do, they draw seven cards and get a contract counter":
    // the data's words keep no subject, "they" being the player the trigger is about)
    if ((who === 'any' || !who) && /^(?:they )?get (?:a|an|one|two|three|\d+) [a-z]+ counters?$/.test(t) && a && a.kind === 'triggered') rd.players = 'that';
    // T19: "Whenever one or more creatures an opponent controls deal combat damage to you, that opponent gets a poison
    // counter" (Norn's Decree): the player is the damage source's controller (damage-events.js evt.sourceCtl), never you.
    // "until the end of defending player's next turn, that player gets two rad counters whenever they cast a spell" (Nuka-Nuke
    // Launcher): a delayed trigger of the defending player's casts (Game#castCtrWatch), the data's condition its "whenever" words
    { const cw = /\buntil the end of (defending player|that player)'s next turn, that player gets? [^.]*? counters? whenever they cast a spell\b/.exec(aw);
      if (cw && e.condition && /^whenever they cast a spell\.?$/.test(lc(String(e.condition.text || '').trim()))) { rd.players = 'defending'; rd.castWatch = 'their_next_turn'; rd.condRead = true; return rd; } }
    if (who !== 'you' && /\b(?:deals?|dealt) (?:combat )?damage to you\b[^.]*?, (?:that (?:opponent|player)|its controller|that creature's controller) gets?\b/.test(aw)) rd.players = 'source_ctl';
    return rd;
  }
  // ── this permanent enters with counters (614.1c) ──
  // (a static the data filed for "This creature enters with X +1/+1 counters on it", Hangarback Walker: the same replacement)
  // (T100: "This creature escapes with two +1/+1 counters on it" (Woe Strider, 702.138c): the same, its condition read as 'escaped')
  const selfEnters = where === 'static' && (/^this [a-z]+(?: [a-z]+)? enters (?:tapped )?with (?!an? additional\b)/.test(aw) || (/^this [a-z]+ escapes with (?:an?|\w+) [^.]*counters? on it\.?$/.test(aw) && !!e.condition && require('./branch').readText(String(e.condition.text || '')).k === 'paid'));
  // (c5c34c Hickory Woodlot, Peat Bog: "This land enters tapped with two depletion counters on it": the same, tapped as well)
  // T326 batch K (Phylactery Lich): "As this creature enters, put a phylactery counter on an artifact you control.": as it enters
  // (614.12), one of its controller's permanents of that type gets the counter (effects.js put_counter 'enters_on')
  { const om = where === 'replacement' && /^as (?:this creature|this permanent|~) enters, put an? ([a-z]+) counter on an? (artifact|creature|land|enchantment|permanent) you control\.?$/.exec(aw.trim());
    if (om && om[1] === kind) { rd.form = 'enters_on'; rd.onType = om[2]; return rd; } }
  // c5c34c (Olag, Ludevic's Hubris): "Put a number of +1/+1 counters on Olag equal to the number of creature cards exiled with it." after its
  // as-transform copy (read/replacement.js as_transform): on it, as it turns up (effects.js put_counter 'as_transform_self')
  if (where === 'replacement' && kind === '+1/+1' && /^as (?:this creature|~) transforms into [^.]+\. put a number of \+1\/\+1 counters on [a-z~ ,']+ equal to the number of creature cards exiled with it\.?$/.test(aw.trim())) { rd.form = 'as_transform_self'; return rd; }
  if (where === 'replacement' || selfEnters) {
    const x = extraOf(at) || (text && extraOf(text));
    if (x && x.unread) { rd.unread = 'enters with additional counters, ' + x.unread; return rd; }
    if (x) { rd.form = 'enters_extra'; rd.extra = x; rd.kind = x.kind; return rd; }
    rd.form = 'enters_with';
    // c5c34c (Arsenal Thresher): "As this creature enters, you may reveal any number of other artifact cards from your hand. This creature
    // enters with a +1/+1 counter on it for each card revealed this way.": the reveal is made here, as it enters (effects.js revealHand)
    if (/^this creature enters with an? \+1\/\+1 counter on it for each card revealed this way\.?$/.test(aw.trim()) && (!def || /\bas this creature enters, you may reveal any number of other artifact cards from your hand\./i.test(String(def.text || '')))) { rd.revealHand = 'artifact'; rd.n = { kind: 'variable', formula: 'for each card revealed this way' }; return rd; }
    // T39: "… enters with eight revival counters on it if you cast it [from your hand]" (Nine-Lives Familiar, the Myojin):
    // only when it entered as a resolving spell it was cast as (effects.js: obj.wasCast / obj.castFromHand)
    { const ic = /\benters with [^.]*? counters? on it if you cast it( from your hand)?\.?$/.exec(aw); if (ic) rd.ifCast = ic[1] ? 'hand' : 'any'; }
    // (T55: not when the data made the choice a modal, one option per kind (Ferocious Tigorilla): the modal op asks; "a
    // trample counter or a menace counter" names each kind with its own "counter")
    const inModal = !!(a && (a.effects || []).some(x => x && x.op === 'modal' && x.modes && (x.modes.options || []).some(o => [].concat(o).includes(e))));
    if (/\benters? with your choice of\b/.test(aw) && !inModal) rd.choiceKinds = (/your choice of (.+?) counter on it/.exec(aw) || [, ''])[1].split(/,? or |, /).map(s => s.replace(/^(?:a|an) /, '').replace(/ counter$/, '').trim()).filter(Boolean);
    return rd;
  }
  // ── "… return it to the battlefield with N <kind> counters on it" ──
  // (T225: not "exile it with a croak counter on it" with the data naming the card in exile (Grolnok): effects.js exIt puts it on
  // the exiled card; read as a return's counter it went on the source)
  if (!(obj && obj.zone === 'exile' && prev && prev.op === 'exile') && /^with (?:a|an|one|two|three|four|five|\d+|x|that many|an additional|a number of) .*counters? on (?:it|them|that creature|him|her)\b/.test(t) || /^(?:it|each of them|that creature) enters with (?:an? |\d+ |one |two |three )?additional\b/.test(t)) { rd.form = 'with_return'; return rd; }
  // ── "Create a 0/0 … token and put X +1/+1 counters on it" (Fractal Anomaly, Paradox Zone): the token(s) the create_token
  // just before it made (ctx.last), not a target; put in the same resolution, before any state-based check (704.3) ──
  if (prev && prev.op === 'create_token' && !/\btarget\b/.test(t) && /\bcounters? on (?:it|them|each of them|that token|those tokens|the token|each of those tokens)\b/.test(t)) rd.anaphor = 'made';
  // T83: no words of its own, in a branch right after the create_token ("Put a +1/+1 counter on it if the exiled card's mana value
  // is 4 or greater", Summoner's Sending): the token just made, not a target among the tokens already there
  else if (!t && ptext && prev && prev.op === 'create_token' && !/\btarget\b/.test(lc(norm(ptext))) && /^put an? [^.]*?counters? on (?:it|them)\b/.test(lc(norm(ptext)))) { rd.anaphor = 'made'; if (e.target && e.target.n_targets) { try { delete e.target.n_targets; } catch (_) {} } }
  // T85: the same with no words of its own, under a branch whose sentence says it ("If you do, create a 1/1 … Hero creature
  // token and put X +1/+1 counters on it": G'raha Tia): the token made, never the source (it put them on G'raha)
  else if (!t && !obj && prev && prev.op === 'create_token' && ptext && /\bcreate [^.]*\btokens?\b[^.]*\band put [^.]*\bcounters? on (?:it|them|that token|those tokens|each of them)\b/.test(lc(norm(ptext))) && !/\btarget\b/.test(lc(norm(ptext)))) rd.anaphor = 'made';
  // T22: "Return target creature card … to the battlefield. Put a flying counter on it." (Call a Surprise Witness): the card the
  // return just before it put onto the battlefield (ctx.last), not a target (the data files "it" as a filter of its own)
  // e3 (Kianne, Dean of Substance): "Create a 0/0 … token. Put a +1/+1 counter on it for each …" with no words of its own and no object:
  // the token the create_token before it made
  if (!rd.anaphor && !t && !obj && !ptext && prev && prev.op === 'create_token' && /\btokens?\. put an? [^.]*?counters? on it for each\b/.test(lc(at))) rd.anaphor = 'made';
  // a202 g27 (Emil, Vastlands Roamer: "Create a 0/0 green and blue Fractal creature token. Put X +1/+1 counters on it, where X is …", the
  // data's object only the token's name): the token the create_token before it made (before: a 0/0 that died before the counters)
  if (!rd.anaphor && !t && !ptext && prev && prev.op === 'create_token' && (!obj || (obj.token && !(e.target && e.target.n_targets) && (!obj.named || lc(obj.named) === lc(prev.token && prev.token.name))))
    && /\btokens?\. put (?:x|an?|one|two|three|four|five|\d+) [^.]*?counters? on it(?:, where x is\b|\.|$)/.test(lc(at))) rd.anaphor = 'made';
  if (prev && prev.op === 'reanimate' && !obj && !t && !ptext && /\bput an? (?:[+\-0-9\/]+|loyalty) counter or an? (?:[+\-0-9\/]+|loyalty) counter on it\b/.test(aw)) rd.anaphor = 'returned';   // T185 (Elspeth Conquers Death III)
  if (prev && prev.op === 'reanimate' && obj && /^(?:it|that creature)$/i.test(String(obj.text || '').trim()) && !/\btarget\b/.test(t) && /\bcounters? on (?:it|that creature)\b/.test(t || lc(norm(ptext)) || aw)) rd.anaphor = 'returned';
  // T186: no words, no target and no sentence of its own, in an ability with ONE target ("Gain control of target creature. It becomes a
  // Vampire ... Put a lifelink counter on it if ...": Sorin, Ravenous Neonate): "it" is that one target (the effect that chose it:
  // ctx.picked), never the source (the counter went on Sorin)
  // (e2: Kaito's "−2: Tap target creature. Put two stun counters on it.": the data's object is only the word "it")
  const itObj = obj && /^it$/i.test(String(obj.text || '').trim()) && !(e.target && e.target.n_targets);
  if (!t && (!obj || itObj) && !ptext && !rd.anaphor && a && Array.isArray(a.effects) && (aw.match(/\btarget\b/g) || []).length === 1 && /(?:^|[.:] |\buntap it and )put (?:an?|one|two|three|four|five|\d+) [a-z+\/0-9-]+ counters? on it\b/.test(aw)) {   // (T326 day B: "Untap it and put a corruption counter on it", Geyadrone Dihada)
    const i = a.effects.indexOf(e), te = i > 0 ? a.effects.slice(0, i).find(x => x && x.target && x.target.n_targets === 1 && !x.target.up_to && x.target.object) : null;
    if (te) { rd.anaphor = 'prev'; Object.defineProperty(rd, 'prevE', { value: te, enumerable: false, configurable: true }); }
  }  // (Tezzeret, Cruel Captain: "Untap target artifact or creature. If it's an artifact creature, put a +1/+1 counter on it."): a
  // branch's counter with no words of its own, the data's object only the condition's types: "it" is the ability's one target
  // (before: a second target of its own, on another creature)
  if (!t && ptext && !rd.anaphor && a && Array.isArray(a.effects) && (aw.match(/\btarget\b/g) || []).length === 1 && /^if it'?s [^,.]+, put (?:an?|one|two|three|four|five|six|seven|eight|nine|ten|\d+) [a-z+\/0-9-]+ counters? on it\.?$/.test(lc(norm(ptext)))) {   // (trip3 Systems Override: "put ten charge counters on it")
    const te = a.effects.find(x => x && x !== e && x.op !== 'branch' && x.target && x.target.object && !x.target.up_to && /\btarget\b/.test(lc(x.text || '')));
    if (te) { rd.anaphor = 'prev'; Object.defineProperty(rd, 'prevE', { value: te, enumerable: false, configurable: true }); }
  }

  // T209: "Whenever a creature token you control enters, put a +1/+1 counter on it." (Securitron Squadron; T223: "… on it for each
  // other Zombie that entered …", Geralf, the Fleshwright: the counters went on Geralf): the data files "it" as
  // a target of its own (n_targets 1) though the ability has no target: the permanent the trigger is about (the event's
  // object), never a pick among them (all six counters of a squad went on one token)
  if (!rd.anaphor && e.target && e.target.n_targets === 1 && a && a.kind === 'triggered' && a.trigger && (a.trigger.event === 'token_created' || a.trigger.event === 'etb') && a.trigger.subject
    && !/\btarget\b/.test(aw) && /^put (?:a|an|one|two|three|\d+) [^.]*?counters? on it(?: for each [^.]+)?$/.test(t) && Array.isArray(a.effects) && a.effects[0] === e) { try { delete e.target.n_targets; } catch (_) {} rd.evtIt = true; }
  // A90 (The Great Henge: "Whenever a nontoken creature you control enters, put a +1/+1 counter on it and draw a card."): the data
  // gives the put no target at all; "it" is the creature that entered, and nothing when that creature is gone (the counter went
  // on the Henge itself)
  if (!rd.anaphor && !rd.evtIt && !e.target && a && a.kind === 'triggered' && a.trigger && (a.trigger.event === 'token_created' || a.trigger.event === 'etb') && a.trigger.subject && !a.trigger.subject.or_self
    && !/\btarget\b/.test(aw) && /^put (?:a|an|one|two|three|\d+) [^.]*?counters? on it(?: for each [^.]+)?$/.test(t) && Array.isArray(a.effects) && a.effects[0] === e) rd.evtIt = true;
  // T242: "Whenever a creature you control deals combat damage to a player, draw a card if that creature has a +1/+1 counter on it.
  // If it doesn't, put a +1/+1 counter on it." (Marcus, Mutant Mayor): the data gives the branch's put no words of its own and
  // files its "it" as "that creature": the creature the trigger is about (the event's object), never the source
  if (!rd.anaphor && !rd.evtIt && !String(e.text || '').trim() && e.target && e.target.object && /^that creature$/i.test(String(e.target.object.text || '').trim())
    && a && a.kind === 'triggered' && a.trigger && a.trigger.subject && !/\btarget\b/.test(aw) && /\bput an? [a-z+\/0-9-]+ counter on it\b/.test(aw)) rd.evtIt = true;
  // c5c34c (Freyalise's Winds): "Whenever a permanent becomes tapped, put a wind counter on it.": the data files "it" as an untargeted
  // permanent with those words: the permanent that became tapped (the event's object), never the source
  if (!rd.anaphor && !rd.evtIt && !String(e.text || '').trim() && e.target && !e.target.n_targets && e.target.object && /^it$/i.test(String(e.target.object.text || '').trim())
    && a && a.kind === 'triggered' && a.trigger && a.trigger.event === 'becomes_tapped' && a.trigger.subject && !a.trigger.subject.or_self && !/\btarget\b/.test(aw) && /^whenever an? [a-z ]+ becomes tapped, put an? [a-z+\/0-9-]+ counter on it\.?$/.test(aw.trim()) && a.effects[0] === e) rd.evtIt = true;
  // House playtest 23 Dec (A18: Stensia Masquerade, Rakish Heir "Whenever a Vampire you control deals combat damage to a player,
  // put a +1/+1 counter on it"; Rite of Passage "Whenever a creature you control is dealt damage, …"; Railway Brawler "Whenever
  // another creature you control enters, put X +1/+1 counters on it, where X is its power"): the general rule the three above
  // are cases of. A trigger about a kind of permanent (not only its own source), no target in its words, the whole ability one
  // sentence ending "put … counter(s) on it": "it" is the permanent the trigger is about. Before, a creature of that kind was
  // picked (a Vampire that stayed home got the counter).
  if (!rd.anaphor && !rd.evtIt && a && a.kind === 'triggered' && a.trigger && a.trigger.subject && (a.trigger.subject.types || a.trigger.subject.sub || a.trigger.subject.controller) && e.target && e.target.object
    && !/\btarget\b/.test(aw) && !/^when(?:ever)? this \b/.test(aw.trim()) && Array.isArray(a.effects) && a.effects[0] === e
    && /^(?:whenever|when) [^.,:]+?, put (?:a|an|one|two|three|four|five|x|\d+) [a-z+\/0-9-]+ counters? on it(?:, where x is [^.]+| for each [^.]+)?\.?$/.test(aw.replace(/\s*\([^)]*\)/g, '').trim())) { try { delete e.target.n_targets; } catch (_) {} rd.evtIt = true; Object.defineProperty(rd, 'evtItA18', { value: true, enumerable: false }); }
  // T310: "Search your library for a basic land card, put it onto the battlefield … Put a +1/+1 counter on it …" (Emergent
  // Sequence): no target, the permanent the search put onto the battlefield (ctx.last), as anaphor 'returned' reads it
  if (!obj && !rd.anaphor && a && Array.isArray(a.effects) && /\bcounters? on it\b/.test(t) && !/\btarget\b/.test(t)
    && a.effects.slice(0, Math.max(0, a.effects.indexOf(e))).some(x => x && x.op === 'search_library' && x.zone_to === 'battlefield')) rd.anaphor = 'returned';
  // trip3 (Portent Tracker; cards.js rdPrevE): the target an earlier step of the ability holds
  if (!rd.anaphor && e.rdPrevE) { rd.anaphor = 'prev'; Object.defineProperty(rd, 'prevE', { value: e.rdPrevE, enumerable: false, configurable: true }); }
  // c5c34c (Jabari's Influence): "gain control of target … and put a -1/-0 counter on it": the permanent just taken (effects.js gain_control ctx.blinked)
  { const L = (a && a.effects) || ((def && def.statics) || []).flatMap(x => (x && x.a && x.a.effects) || []), pv = prev || L[L.indexOf(e) - 1];
    if (!rd.anaphor && pv && pv.op === 'gain_control' && /\band put an? [+-]?\d+\/[+-]?\d+ counter on it\.?$/i.test(String((a && a.text) || (def && def.text) || '').trim()) && e.target && e.target.object && /^it$/i.test(String(e.target.object.text || '').trim())) { rd.anaphor = 'blinked'; rd.blinkedAll = true; } }
  // ── a blink's own counter: "If it's a Spirit, put a +1/+1 counter on it" ──
  if (!obj && !rd.anaphor && /\bcounters? on (?:it|that creature|that permanent|them)\b/.test(t || lc(norm(ptext)))) rd.anaphor = 'blinked';
  // ── "distribute N counters among …" ──
  if (/\bdistribute\b|\bdivided\b/.test(t) || (!t && /\bdistribute [^.]*counters? among\b/.test(aw))) rd.distribute = true;
  // e2 (Invoke Justice): "distribute four +1/+1 counters among any number of creatures and/or Vehicles target player controls":
  // the player is the target (115.1; announce rewrites who to the player chosen); the permanents are chosen as it resolves, at
  // least one counter each (effects.js)
  { const dm = rd.distribute && (who === 'target_player' || who === 'target_opponent' || who === 'you') && /^(?:then )?distribute (?:\w+) [^ ]+ counters? among any number of creatures( and\/or vehicles)? target player controls$/.exec(t);
    if (dm) { rd.form = 'distribute_player'; rd.vehicles = !!dm[1]; rd.ownQual = true; return rd; } }
  // T326 (Nils, Discipline Enforcer): "for each player, put a +1/+1 counter on up to one target creature that player controls": one
  // target among each player's creatures, each its own choice, yours too (115.1; effects.js put_counter 'per_player_target')
  if (who === 'each_player' && obj && e.target.up_to && /^for each player, up to one target creature that player controls$/.test(lc(obj.text || '')) && /(?:^|, )for each player, put an? [^ ]+ counter on up to one target creature that player controls\.?$/.test(lc(at).trim())) { rd.form = 'per_player_target'; rd.upTo = true; rd.ownQual = true; rd.n = 1; return rd; }
  // twin (Hapatra, the Desert Fang): "for each opponent, put X -1/-1 counters on up to one target creature that player controls, where X
  // is …": one target among each opponent's creatures (the same form, rd.oppsOnly; the amount is the data's)
  if (who === 'each_opponent' && obj && e.target.up_to && /^for each opponent, up to one target creature that player controls$/.test(lc(obj.text || '')) && /(?:^|, )for each opponent, put (?:an?|x|\w+) [^ ]+ counters? on up to one target creature that player controls(?:, where x is [^.]+)?\.?$/.test(lc(at).trim())) { rd.form = 'per_player_target'; rd.oppsOnly = true; rd.upTo = true; rd.ownQual = true; rd.n = 1; return rd; }
  // e3 (Turf War): "for each player, put a contested counter on target land that player controls": one target land of each player's,
  // yours too (the same form, rd.land)
  if (who === 'each_player' && /^for each player, put an? [a-z+\/0-9-]+ counter on target land that player controls$/.test(t)) { rd.form = 'per_player_target'; rd.land = true; rd.ownQual = true; rd.n = 1; return rd; }
  // ── "target player puts … on each creature they control" / "each creature target player controls" ──
  if (who === 'target_player' && obj && obj.all) rd.eachPlayer = true;
  if (/\bup to\b/.test(t) || (obj && e.target.up_to)) rd.upTo = true;
  // t326 (Clockwork Beast, Avian, Swarm, Steed): "This ability can't cause the total number of +1/+0 counters on this creature to be greater
  // than seven.": the cap (effects.js put_counter puts only up to it); in the data's condition, that condition is this reader's
  { const cc = lc((e.condition && e.condition.text) || ''), cm = /\bthis ability can'?t cause the total number of ([a-z+\/0-9-]+) counters on this creature to be greater than (\w+)\b/.exec(lc(e.text || '') + ' ' + cc);
    if (cm && numOf(cm[2]) != null) { rd.cap = numOf(cm[2]); if (/^this ability can'?t cause the total number of [a-z+\/0-9-]+ counters on this creature to be greater than \w+\.(?: activate only during your upkeep\.?)?$/.test(cc.trim())) rd.condRead = true; } }
  // T326 (Aragorn, Company Leader): "put your choice of a counter from among first strike, vigilance, deathtouch, and lifelink on ~": one
  // counter of a kind its controller picks as it resolves (effects.js; pilot.chooseCounterKind), as "enters with your choice of" does
  if (rd.form === 'put' && kind && / \(chosen\)$/.test(kind) && /\byour choice of an? counter from among\b/.test(t || aw)) rd.choiceKinds = kind.replace(/ \(chosen\)$/, '').split(/,? or |, /).map(s => s.trim()).filter(Boolean);
  // tw a26 (Liege of the Tangle): "you may choose any number of target lands you control and put an awakening counter on each of them":
  // "any number" is how many targets (effects.js: up to every one), one counter on each (effects.js put_counter rd.perObj / rd.nPer)
  if (rd.form === 'put' && e.n && /^any number$/i.test(String(e.n.formula || '').trim()) && e.target && e.target.up_to && /\bany number of target [^.]*? and put an? [a-z+\/0-9-]+ counter on each of them\b/.test(lc(e.text || ''))) { rd.perObj = true; rd.nPer = { kind: 'fixed', value: 1 }; }
  if (!kind && !rd.unread) rd.unread = 'counter kind: ' + (t || aw).slice(0, 100);
  return rd;
}

module.exports = { parse, read, modOf, extraOf, PLAYER_KINDS };
