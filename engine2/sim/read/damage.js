'use strict';
// Reader for the part damage (P6, 9 Dec): every wording decision about noncombat damage an effect deals ("<source> deals N
// damage to <recipients>"), CR 120, is made here, once, when the card is loaded. The handler (effects.js OPS.damage) reads
// only the fields written under `e.rd`:
//
//   key      the words it was read from (an effect copied with other words is read again)
//   form     'deal'     the effect deals damage (the rest of these fields say what, from what, to what)
//            'replace'  the effect is what a replacement does instead ("If a source you control would deal damage …, it deals
//                       double that damage instead"): rules.js reads `mod`; the op never runs on its own (614.1a)
//            'excess'   "excess damage is dealt to that creature's controller instead": the damage effect before it reads
//                       this (rd.excess on that one); the op never runs on its own
//   to       who is dealt the damage:
//            'aim'      targets, chosen as the spell or ability goes on the stack (601.2c, 115.1): `aim` says what may be
//                       chosen { player: 'all'|'opps'|null, creature, planeswalker, battle (booleans), filter (the data's
//                       object minus its types), n (how many: a number, 'x', 'kicked' "one, plus one for each time it was
//                       kicked", 'any' any number), min (fewest), upTo, another (not the same as an earlier target), same
//                       (the target an earlier damage effect of the ability chose: "…and 2 damage to that creature's
//                       controller" is a player ref, this is "…to target creature and 1 damage to it") }
//            'each'     no target: `each` { perms: a filter (types creature / planeswalker / battle …) or null, players:
//                       'all' | 'opps' | 'others' (every player but you) | null, other: the creature dealing it is left out
//                       ("each other creature"), you: true for "each creature you control and you" }
//            'you'      the controller of the effect
//            'player'   one player the ability names without targeting: `player` 'evt' (the event's player: "that player",
//                       "them", "that opponent"), 'evt_ctl' (the controller of the event's object: "its controller", "that
//                       creature's controller", "that land's controller"), 'aim_ctl' (the controller of the permanent an
//                       earlier part targeted: "…and 2 damage to that creature's controller"), 'to_ctl' (the controller of the creature the event's damage was dealt to:
//                       Greatbow Doyen's "that creature's controller"), 'host_ctl' ("enchanted
//                       creature's controller"), 'enchanted' (the enchanted player), 'chosen' (the chosen player / opponent),
//                       'defending' (the defending player), 'src_ctl' (the controller of the source an earlier part named:
//                       "that source's controller"), 'owner' (its owner), 'attacked' (the player or planeswalker the
//                       creature is attacking)
//            'it'       one object the ability names without targeting: `it` 'evt' (the event's object: "to it", "to that
//                       creature"), 'aim' (the object an earlier part of the ability targeted), 'host' (the enchanted /
//                       equipped creature), 'last' (what an earlier part acted on: ctx.last)
//            'self'     the source itself ("this creature deals 1 damage to itself"; "target creature deals damage to
//                       itself": the source is that creature)
//   from     what deals it (the source, 120.1): 'self' (the spell, or the ability's source: ctx.src), 'aim_own' (a target
//            creature of yours, chosen with the other targets: `fromAim` { filter, mine }), 'aim' (the target creature
//            itself: "target creature deals damage to itself"), 'evt' (the event's object: "that creature deals …"), 'host'
//            (the enchanted / equipped creature), 'prev' (whatever dealt the damage of the damage effect before it in the
//            same ability: "Target creature you control deals damage equal to its power to each other creature and each
//            opponent"), 'chosen' (the creature the ability had you choose), 'last' (what an earlier part acted on)
//   amount   null: the data's own n (filter.quantity), read with the source above as "it" / "its" (its power);
//            'that_much' (what the event or the part before it counted: ctx.amount, evt.amount); 'power' (the source's
//            power when the data has no amount)
//   divided  'choose' (601.2d: the controller divides the amount among the targets as they are chosen, at least 1 to each) |
//            'evenly' ("divided evenly, rounded down")
//   noPrevent "this damage can't be prevented" (the damage this effect deals; 615.12)
//   excess   'controller': the damage effect after it is "excess damage is dealt to that creature's controller instead"
//            (with `excessIf` 'trample' when the clause is "If the creature you control has trample, …")
//   mod      (form 'replace') { mult, add, addPower, floorPower, src: 'you'|'any'|'self'|'host'|'creature'|…, colors,
//            noncombat, combatOnly, to: 'any'|'opp_side' (an opponent or a permanent an opponent controls)|'opp'|'creature' }
//   unread   the words not understood: the handler records a gap (Game#skip) and does nothing, never a guess
//
// parse(def) is called from cards.js; read(e, a, def) is also called lazily by the handler for effects built at run time.

const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const norm = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const lc = s => norm(s).toLowerCase();
// (trip3, Unnatural Aggression: "If the creature an opponent controls would die this turn": a fight's opponent's creature, read/fight.js)
const DIE_EXILE = /^if (?:(?:that|the) creature(?: or planeswalker| an opponent controls)?|it) would die this turn,?(?: exile it instead\.?)?$|^if an? (?:creature|permanent|creature or planeswalker) dealt damage this way would die this turn,?(?: exile it instead\.?)?$/;   // (T5: "a permanent", Spikefield Hazard, Chandra, Awakened Inferno: a creature or planeswalker, the ones that die)   // P33f: Anger of the Gods, Pillar of Flame

// The effect after list[i] that may be its "If that creature would die this turn, exile it instead". Looked past: "That creature
// loses indestructible until end of turn" / "it can't be regenerated this turn" (Smite the Deathless, Burn from Within,
// Disintegrate) and (T128) effects that name no creature, so "that creature" still means the one before them: mana (Narset's
// Rebuke), a draw / life / scry, an exile of a noncreature permanent ("up to one target Equipment attached to that creature",
// Fiery Annihilation). Returns the effect (read or not: the caller tests DIE_EXILE).
const NO_CREATURE_OPS = new Set(['add_mana', 'draw', 'gain_life', 'scry', 'surveil']);
function dieExileNext(list, i) {
  for (let j = i + 1; j < list.length; j++) {
    const x = list[j]; if (!x) return null;
    if (x.op === 'restriction' && !(x.condition && /\bkicked\b/i.test(x.condition.text || ''))) continue;
    if (x.condition) return x;
    if (NO_CREATURE_OPS.has(x.op) && !(x.target && x.target.object)) continue;
    const ty = x.op === 'exile' && x.target && x.target.object && x.target.object.types;
    if (ty && ty.length && !ty.some(t => t === 'creature' || t === 'permanent')) continue;
    return x;
  }
  return null;
}
const isDieExile = nx => !!nx && !!nx.condition && DIE_EXILE.test(lc(nx.condition.text)) && (nx.op === 'exile' || (nx.op === 'branch' && Array.isArray(nx.sub) && nx.sub.length === 1 && !!nx.sub[0] && nx.sub[0].op === 'exile'));
const numOf = w => (w == null ? null : NUM[w] != null ? NUM[w] : /^\d+$/.test(w) ? +w : w === 'x' ? 'x' : null);

// The ability's effect words: without its trigger head, activation cost or ability word.
function body(at, kind) {
  let t = String(at || '');
  t = t.replace(/^[^—\n"]{1,40} — (?=[A-Z])/, '');
  // c5 (Harsh Justice): "This turn, whenever …, it deals …" (a turn-long trigger, read/grant_ability.js turn_trigger): the head starts at "whenever"
  if (kind === 'triggered') t = t.replace(/^(?:this turn|until end of turn), (?=whenever )/i, '');
  if (kind === 'triggered') { const m = /^(?:whenever|when|at)\b(?:[^,"]|"[^"]*")*?,\s*/i.exec(t); if (m) t = t.slice(m[0].length); }
  if (kind === 'activated') { const i = t.indexOf(': '); if (i > 0 && i < 200 && !/\.\s/.test(t.slice(0, i))) t = t.slice(i + 2); }
  return t;
}
// The trigger head ("whenever equipped creature attacks"), for what "it" means.
function head(at, kind) {
  if (kind !== 'triggered') return '';
  const m = /^(?:[^—\n"]{1,40} — )?((?:whenever|when|at)\b(?:[^,"]|"[^"]*")*?),/i.exec(String(at || '').replace(/^(?:this turn|until end of turn), (?=whenever )/i, ''));
  return m ? lc(m[1]) : '';
}

// Every damage an ability's effect words deal, in order: { subj (the words before "deal(s)"), words (from the verb to the
// end of the clause) }. "would deal" (a replacement or condition), "dealt damage" (an event) and prevention are not.
function clauses(text) {
  const out = [];
  // (e2 Requiem Monolith: a quoted ability whose last sentence ends the outer one, '…lose that much life." That creature's …', keeps
  // its full stop, so the next clause's subject starts after it)
  const t = String(text || '').replace(/"[^"]*"/g, (m, i, all) => /\."$/.test(m) && /^\s+[A-Z]/.test(all.slice(i + m.length)) ? ' '.repeat(m.length - 1) + '.' : ' '.repeat(m.length)).replace(/“[^”]*”/g, m => ' '.repeat(m.length)).replace(/\([^)]*\)/g, m => ' '.repeat(m.length));
  const re = /\b(deals?|deal)\b(?=[^.;•\n]*\bdamage\b)|\bexcess damage is dealt\b|\bdamage is dealt to\b/gi; let m;
  while ((m = re.exec(t))) {
    const before = t.slice(Math.max(0, m.index - 160), m.index), after = t.slice(m.index, m.index + 260);
    if (/\b(?:would|could|to|that|which|who|can'?t|didn'?t|was|were|has|have|had)\s*$/i.test(before) && !/\b(?:have|has) (?:it|that creature|this creature|[a-z ]+?)\s*$/i.test(before.slice(-40)) && !/\bmay have\s*$/i.test(before)) {
      // "you may have it deal …" / "have target creature deal …" is an action
      if (!/\bhave\s*$/i.test(before)) continue;
    }
    let b = before.split(/(?<!\bno)\.|[;:•\n|]|\bthen\b|\bif you do,|\bwhen you do,|\binstead\b,?/i).pop();
    // T269: a delayed trigger's own words ("III — Until end of turn, whenever a Salamander deals combat damage to a player, it deals
    // that much damage …": The Sea Devils; cards.js delayedGrant): the subject is after its head
    if (/\buntil (?:end of turn|your next turn), whenever (?:(?:a|an|one or more) [^,]*|he|she|it|this creature)\s*$/i.test(b)) continue;   // (T326: a pronoun head, "whenever he deals combat damage": Human Torch)   // (the head's own "deals combat damage": no effect)
    b = b.replace(/^(?:[^,—]*— )?\s*until (?:end of turn|your next turn), whenever (?:(?:a|an|one or more) [^,]*|(?:he|she|it|this creature) [^,]*), (?=\S+\s*$)/i, '');
    const end = after.search(/[.;•\n]/);
    const rest = end < 0 ? '' : t.slice(m.index + end + 1, m.index + end + 160), nx = /^\s*([^.;•\n]*)/.exec(rest);
    out.push({ subj: lc(b), words: lc(end < 0 ? after : after.slice(0, end)), at: m.index, next: lc(nx ? nx[1] : '') });
  }
  return out;
}

// The damage effects of one ability in reading order (sub, then/else, modes too; a granted ability's are its own).
function damagesOf(effs, out, granted) {
  for (const e of [].concat(effs || [])) {
    if (!e || typeof e !== 'object') continue;
    if (e.op === 'grant_ability' && e.granted) { granted.push(e); continue; }
    if (e.op === 'damage') out.push(e);
    damagesOf(e.sub, out, granted); damagesOf(e.then, out, granted); damagesOf(e.else, out, granted);
    if (e.modes && e.modes.options) for (const o of e.modes.options) damagesOf(o, out, granted);
  }
  return out;
}

function parse(def) {
  const W = { activated: 'activated', triggers: 'triggered', statics: 'static', replacements: 'replacement', gyAbilities: 'activated', handAbilities: 'activated', loyaltyAbilities: 'activated', manaAbilities: 'activated' };
  for (const k of Object.keys(W)) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walkAbility(a.effects, a.text, a, def, W[k]); }
  // "…deals 1 damage to target creature unless that creature's controller has this creature deal 2 damage to them" (Dwarven
  // Scorcher), filed as two modes: not modes; the second is the damage that player may take instead (effects.js rdUnless)
  for (const k of Object.keys(W)) for (const r of def[k] || []) { const a = r && (r.a || r); for (const e of (a && a.effects) || []) {
    const m = e && e.op === 'modal' && e.modes && (e.modes.options || []).length === 2 && /^unless that creature's controller has (?:this creature|it|~) deal (\d+) damage to them\.?$/.exec(lc(e.text || '').split(lc(def.name)).join('~'));   // (T326, Blazing Salvo: its name)
    const [o0, o1] = m ? e.modes.options : [];
    if (m && o0.length === 1 && o0[0].op === 'damage' && o1.length === 1 && o1[0].op === 'damage') { e.rdUnless = { n: +m[1] }; o1[0].rd = { key: 'unless|' + m[0], form: 'part', of: 'unless' }; o1[0].rdBy = 'damage'; }
  } }
  // T326: the sacrifice the data files beside a damage's "unless that player sacrifices …" is that damage's way out (read() unlessEither)
  for (const k of Object.keys(W)) for (const r of def[k] || []) { const a = r && (r.a || r); if (!a || !a.effects) continue;
    const all = []; const walk = es => { for (const x of es || []) { if (!x) continue; all.push(x); if (x.sub) walk([].concat(x.sub)); } }; walk(a.effects);
    if (!all.some(x => x.op === 'damage' && x.rd && x.rd.unlessEither && x.rd.unlessEither.dmg)) continue;
    for (const x of all) if (x.op === 'sacrifice_forced' && /^unless that player sacrifices (?:a creature of their choice|it)\.?$/.test(lc(x.text || '').trim())) { try { Object.defineProperty(x, 'rdBy', { value: 'damage', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ } } }
  // "As this creature enters, choose a player / an opponent" (Stuffy Doll, Sawhorn Nemesis, The Lord of Pain, Saskia): the player
  // its damage goes to ("the chosen player"); Game#_entered asks for it (pilot.chooseDamagedPlayer)
  { const m = /\bas (?:this|~|[a-z ,'-]+?) enters(?: the battlefield)?, (?:secretly )?choose (?:a colou?r and )?(a player|an opponent)\b/.exec(lc(def.text || ''));   /* (e3, Call to Arms: "choose a color and an opponent") */   /* (T344: secretly, Guardian Archon) */ if (m) def.choosePlayer = m[1] === 'a player' ? 'any' : 'opp'; }
  // T326 (Bitter Feud): "As this enchantment enters, choose two players": Game#_entered keeps both (obj.chosenPlayers)
  if (/\bas (?:this|~|[a-z ,'-]+?) enters(?: the battlefield)?, choose two players\b/.test(lc(def.text || ''))) def.choosePlayer = 'two';
  // "This creature has protection from the chosen player" (True-Name Nemesis): the data files it with the choice, as a
  // replacement; it is a static of the permanent (read/grant_keyword.js protChosenPlayer, Game#chars)
  if (def.choosePlayer && def.replacements && def.statics) for (const r of def.replacements.slice()) {
    const a = r && (r.a || r), es = (a && a.effects) || [];
    if (es.length && es.every(e => e && e.op === 'grant_keyword' && /^protection$/i.test(e.keyword || '') && /^(?:the )?chosen player$/i.test(String(e.keyword_param || '').trim()))) {
      def.replacements.splice(def.replacements.indexOf(r), 1); def.statics.push(Object.assign({}, r, { a: Object.assign({}, a, { kind: 'static' }) }));
    }
  }
  // An instant's or sorcery's "If a source you control would deal damage this turn, it deals double that damage instead"
  // (Insult, Fire Servant's kin): not a rule of a permanent but what the spell does as it resolves: one of its effects
  const perm = def.isPermanent != null ? def.isPermanent : [...(def.types || [])].some(t => /^(?:creature|artifact|enchantment|land|planeswalker|battle)$/.test(t));
  if (!perm && def.replacements && def.statics) for (const r of def.replacements.slice()) {
    const a = r && (r.a || r), es = (a && a.effects) || [];
    if (es.length && es.every(e => e && e.op === 'damage' && e.rd && e.rd.form === 'replace' && e.rd.mod && e.rd.mod.turn)) { def.replacements.splice(def.replacements.indexOf(r), 1); def.statics.push(r); }
  }
}

function walkAbility(effs, text, a, def, where) {
  const granted = [], list = damagesOf(effs, [], granted);
  for (const g of granted) {
    const q = /"([^"]+)"/.exec(String(g.text || '')) || [null, String(g.text || '')];
    walkAbility(g.sub, q[1], { kind: g.granted.kind, text: q[1], effects: g.sub }, def, g.granted.kind === 'triggered' ? 'triggered' : g.granted.kind === 'activated' ? 'activated' : 'static');
  }
  if (!list.length) return;
  // e2 (Avacyn, the Purifier): "When this creature transforms into Avacyn, the Purifier, it deals …": a face name with a comma
  // is one word for the head split ("~")
  for (const nm of String((def && def.name) || '').split(' // ')) if (nm.includes(',') && String(text || '').includes(nm + ', ')) text = String(text).split(nm + ', ').join('~, ');
  // c5 (Lava Storm): "~ deals 2 damage to each attacking creature or ~ deals 2 damage to each blocking creature": two modes
  // (read/modal.js choice), one clause each
  if (/ deals \d+ damage to each attacking creature or [a-z' ,~-]+ deals \d+ damage to each blocking creature\.?$/i.test(String(text || ''))) text = String(text).replace(/(damage to each attacking creature) or /i, '$1. ');
  const bodyText = body(text || '', where), cl = clauses(bodyText), used = new Set();
  // effects with words of their own claim the clause those words are in; the rest take the remaining clauses in order
  let lastCl = null;
  for (const e of list) {
    const own = lc(e.text).replace(/\.$/, '');
    if (!own) continue;
    // "and each player" right after "deals 1 damage to each creature without flying": the rest of that clause, not a later one
    // that says the same words (Breath of Darigaaz's kicked sentence)
    if (/^and /.test(own) && !/\bdeals?\b/.test(own) && lastCl && lastCl.words.includes(own.slice(4))) continue;
    // (T326, Searing Blaze: "… and 1 damage to target creature that player or that planeswalker's controller controls" kept as
    // "1 damage to target creature …": the rest of the clause before it too, never the landfall sentence's "deals 3 damage …")
    if (/^(?:\d+|x) damage to /.test(own) && lastCl && lastCl.words.includes('and ' + own)) { Object.defineProperty(e, '_restOf', { value: true, configurable: true, enumerable: false }); continue; }
    // (a clause its words say in full first: Illuminate's "it deals X damage to that creature's controller" is not the
    // earlier "deals X damage to target creature", though both begin "deals x damage to ")
    // (but not when the loose match is itself said in full: Kamahl's Sledge's first effect's words run on into the threshold
    // sentence, and its own clause is the first)
    const full = cl.findIndex((c, k) => !used.has(k) && c.words.length > 18 && own.includes(c.words));
    const loose = cl.findIndex((c, k) => !used.has(k) && (own.includes(c.words.slice(0, 18)) || (c.subj + ' ' + c.words).includes(own.slice(0, 24)) || c.words.includes(own.replace(/^(?:and |then )/, '').slice(0, 18))));
    // (and a clause that begins with its words from "deals" on: Kamahl's Sledge's "instead ~ deals 4 damage to that creature" is
    // the threshold sentence, not the first one's "deals 4 damage to target creature")
    const ownD = /\bdeals? /.test(own) ? own.slice(own.search(/\bdeals? /)) : '';
    const lead = ownD.length > 18 ? cl.findIndex((c, k) => !used.has(k) && c.words.startsWith(ownD)) : -1;
    const i = full >= 0 && !(loose >= 0 && own.includes(cl[loose].words)) ? full : lead >= 0 && !(loose >= 0 && cl[loose].words.startsWith(ownD)) ? lead : loose;
    if (i >= 0) { used.add(i); e._cl = cl[i]; }
    lastCl = i >= 0 ? cl[i] : null;
  }
  let k = 0;
  for (const e of list) if (!e._cl && !e._restOf && (!lc(e.text) || !/\bdeals?\b/.test(lc(e.text)) && !/^(?:and|to) /.test(lc(e.text)))) {   // no words, or words that are not its clause (Combust's "The damage can't be prevented.")
 while (k < cl.length && used.has(k)) k++; if (k < cl.length) { used.add(k); e._cl = cl[k++]; } }
  // "If that creature would die this turn, exile it instead" right after it (Lava Coil): the damage marks what it hits; the
  // exile clause does nothing on its own (rdBy)
  const holders = [];
  const top = Array.isArray(effs) ? effs : effs ? [effs] : [];
  (function walk(xs) { xs = Array.isArray(xs) ? xs : xs ? [xs] : []; for (let i = 0; i < xs.length; i++) { const x = xs[i]; if (!x || typeof x !== 'object') continue; holders.push([x, xs, i]); walk(x.sub); walk(x.then); walk(x.else); if (x.modes && x.modes.options) for (const op of x.modes.options) walk(op); } })(top);
  let prev = null, lead = null;
  for (const e of list) {
    const c = e._cl; delete e._cl;
    const h = holders.find(x => x[0] === e);
    Object.defineProperty(e, '_first', { value: !!h && h[2] === 0 && h[1] === top, configurable: true, enumerable: false });
    Object.defineProperty(e, '_afterRm', { value: !!h && h[2] > 0 && !!h[1][h[2] - 1] && h[1][h[2] - 1].op === 'remove_counter', configurable: true, enumerable: false });   // T322
    const rd = read(e, a, def, where, c || null, lc(bodyText), prev, head(text, where));
    // "Target creature you control deals X damage to any other target and X damage to itself" (Self-Destruct): the second half,
    // with no clause of its own, was read before (no `prev`): "itself" is the creature that dealt the first half (from 'prev')
    if (rd && rd.form === 'deal' && !c && rd.to === 'self' && rd.from === 'self' && prev && prev.rd && /^(?:aim_own|aim)$/.test(prev.rd.from) && /^and (?:\d+|x) damage to itself\b/.test(lc(e.text))) {
      rd.from = 'prev'; rd.ownQual = true; if (rd.unread === 'qualifier: itself') delete rd.unread;
    }
    // T326 batch K (Psionic Sliver: "This creature deals 2 damage to any target and 3 damage to itself"): the source dealt the first
    // half too, so "itself" is the source (from 'self'); the second half the data keeps without words
    if (rd && rd.form === 'deal' && !c && !e.text && rd.to === 'self' && rd.from === 'self' && rd.unread === 'qualifier: itself' && prev && prev.rd && prev.rd.from === 'self' && prev.rd.to === 'aim' && /\bdeals? (?:\d+|x) damage to any target and (?:\d+|x) damage to itself\b/.test(lc(bodyText))) { rd.ownQual = true; delete rd.unread; }
    // T324: "Sacrifice a creature. ~ deals damage equal to that creature's power to any target." (Grab the Reins): the step just
    // before it in its own list is the sacrifice, so "that creature" is the one sacrificed (as it last existed, 608.2h)
    if (rd && rd.amount === 'stat' && rd.statOf === 'evt' && h && h[2] > 0 && h[1][h[2] - 1] && h[1][h[2] - 1].op === 'sacrifice_forced') rd.statOf = 'sac';
    // twin a8 (Rupture: "Sacrifice a creature. ~ deals damage equal to that creature's power to each creature without flying and each
    // player.", the clause split in two): with only damage steps of the same amount between, it is still the sacrificed one
    if (rd && rd.amount === 'stat' && rd.statOf === 'evt' && h && h[2] > 1) { let i = h[2] - 1; while (i > 0 && h[1][i] && h[1][i].op === 'damage' && String((h[1][i].n && h[1][i].n.formula) || '') === String((e.n && e.n.formula) || '')) i--;
      if (i < h[2] - 1 && h[1][i] && h[1][i].op === 'sacrifice_forced') rd.statOf = 'sac'; }
    // "…to each creature without flying and each player" split in two effects (Earthquake): the first reads the whole clause
    // and deals all of it at once (one damage event, 120.3); the "and each player" half is part of it and does nothing alone
    const own = lc(e.text).replace(/\.$/, '').replace(/^(?:and|to) /, ''), ld = lead && lead.rd;
    // (only what the first one's reading deals: players it names, permanents of the types it names; "…and each planeswalker"
    // after "each creature without flying" (Magmaquake) is read on its own)
    const tw = e.target && e.target.who, tt = ((e.target && e.target.object && e.target.object.types) || []);
    const covered = ld && ld.each && ((/^each_(?:player|opponent)$/.test(tw || '') && !!ld.each.players && !tt.length) || (tt.length && ld.each.perms && tt.every(x => (ld.each.perms.types || []).includes(x))
      && !(e.target.object.controller && e.target.object.controller !== 'any' && e.target.object.controller !== ld.each.perms.controller)));   // (house playtest A12, Hail Storm: "each attacking creature" does not cover "each creature you control")
    if (!c && covered && ld.form === 'deal' && ld.to === 'each' && !/\bdeals?\b/.test(own) && ld.key && (!own || ld.key.split('|')[1].includes(own))) { e.rd = { key: rd ? rd.key : own, form: 'part', of: ld.key }; if (ld.each.players === 'ctl_colour' && e.condition && /^each player who controls an? (?:white|blue|black|red|green) creature$/i.test(String(e.condition.text || '').trim())) e.rd.condRead = true; continue; }
    // the rest of the same clause with a recipient of its own ("…to you and target creature. The damage can't be prevented.")
    if (!c && ld && ld.noPrevent && rd && rd.form === 'deal') rd.noPrevent = true;
    // a clause of its own leads; so does the first effect of another list with no words of its own (Breath of Darigaaz's
    // kicked half: "…to each creature without flying" then "and each player", both with empty text in the sub list)
    if (c || (rd && rd.form === 'deal' && rd.to === 'each' && h && lead && (holders.find(x => x[0] === lead) || [])[1] !== h[1])) lead = e;
    // "Put a +1/+1 counter on target creature you control, then it deals damage equal to its power …" (Knockout Maneuver,
    // Brokers Charm): "it" is the creature the effect before it targeted
    // T258: "One or two target creatures you control each get +1/+0 … They each deal damage equal to their power to target
    // creature" (Terrific Team-Up, Coordinated Clobbering, Tandem Takedown): "they" are every creature that effect targeted,
    // each dealing its own damage (rd.prevAll); the spell deals none
    const plural = c && /^(?:then )?they(?: each)?$/.test((c.subj || '').trim());
    if (rd && rd.form === 'deal' && rd.from === 'self' && c && (plural || /^(?:then )?it$/.test((c.subj || "").trim()))) {
      const hi = holders.findIndex(x => x[0] === e), pt = holders.slice(0, hi).reverse().map(x => x[0]).find(x => x.op !== 'damage' && x.target && (x.target.n_targets || (plural && /\b(?:one or two|up to (?:two|three)) target creatures\b/i.test(x.text || ''))) && x.target.object && (x.target.object.controller === 'you' || (x.target.object.types || []).includes('creature')));
      if (pt && (!plural || (pt.target.object.types || []).includes('creature') || (pt.op === 'pump' && pt.target.object.controller === 'you'))) {
        rd.from = 'aim_prev'; if (plural) rd.prevAll = true;
        Object.defineProperty(rd, 'srcEff', { value: pt, enumerable: false, configurable: true });
        if (plural && rd.amount == null && /\bdeal damage equal to their (power|toughness)\b/.test(lc(e.text))) { rd.amount = 'stat'; rd.stat = RegExp.$1; rd.statOf = 'src'; }
      } else if (plural && !rd.unread) rd.unread = 'source: ' + c.subj;
    }
    // T326 (Garruk Relentless 0: "Garruk deals 3 damage to target creature. That creature deals damage equal to its power to him"): in
    // an ability with no event (activated, a spell), "that creature" is the creature the step before it targeted (from 'aim_prev'),
    // its power the amount (statOf 'src')
    if (rd && rd.form === 'deal' && rd.from === 'evt' && c && /^(?:then )?that creature$/.test((c.subj || '').trim()) && a && a.kind !== 'triggered' && h && h[2] > 0) {
      const pt = h[1][h[2] - 1];
      if (pt && (pt.op === 'damage' || pt.op === 'pump' /* t326 (Spoils of the Hunt): the creature the pump before it targeted */) && pt.target && pt.target.n_targets === 1 && pt.target.object && (pt.target.object.types || []).includes('creature') && /^that creature deals damage equal to its power to [a-z~ ]+\.?$/.test(lc(e.text).trim())) {
        rd.from = 'aim_prev'; Object.defineProperty(rd, 'srcEff', { value: pt, enumerable: false, configurable: true });
        if (rd.amount == null) { rd.amount = 'stat'; rd.stat = 'power'; rd.statOf = 'src'; }
        if (rd.to === 'self') { rd.to = 'it'; rd.it = 'src'; }   // ("to him": the ability's source, not the creature dealing it)
      }
    }
    // T326: "you may destroy target artifact. If that artifact is put into a graveyard this way, this creature deals damage to that
    // artifact's controller …" (Tuktuk Scrapper): in a branch right after the step that targeted it, "that <type>'s controller" is that
    // target's controller (as it last existed: effects.js aim_ctl), not the event's
    if (rd && rd.form === 'deal' && rd.to === 'player' && rd.player === 'evt_ctl' && h && h[2] === 0) {
      const tm = /\bto that (artifact|creature|enchantment|land|permanent|planeswalker)'?s controller\b/.exec(lc(e.text));
      const par = tm && holders.find(x => x[0].op === 'branch' && x[0].sub === h[1]), pp = par && par[2] > 0 ? par[1][par[2] - 1] : null;
      if (pp && pp.op !== 'branch' && pp.target && pp.target.n_targets && ((pp.target.object && pp.target.object.types) || []).includes(tm[1] === 'permanent' ? (pp.target.object.types || [])[0] : tm[1])) { rd.player = 'aim_ctl'; Object.defineProperty(rd, 'after', { value: pp, enumerable: false, configurable: true }); }
    }
    const nx = h && dieExileNext(h[1], h[2]);
    /* c5c34c (Flaming Gambit): "~ deals X damage to target player or planeswalker. That player or that planeswalker's controller may choose a
       creature they control and have ~ deal that damage to it instead.": the branch is this damage's (effects.js damage wrap, rd.gambit:
       a one-shot redirect, prevent.js) */
    { const gb = h && h[1][h[2] + 1];
      if (rd && rd.form === 'deal' && gb && gb.op === 'branch' && gb.condition && /^that player or that planeswalker'?s controller may choose a creature they control$/i.test(String(gb.condition.text || '').trim())
        && Array.isArray(gb.sub) && gb.sub.length === 1 && gb.sub[0] && gb.sub[0].op === 'damage' && /^have (?:~|this spell|[a-z' ,-]+) deal that damage to it instead\.?$/i.test(String(gb.sub[0].text || '').trim())
        && /\bdeals x damage to target player or planeswalker\.?$/i.test(String(e.text || '').trim())) {
        rd.gambit = true; gb.rdBy = 'damage'; gb.sub[0].rdBy = 'damage'; try { gb.sub[0].rd = { key: 'by|gambit', form: 'by', by: 'damage' }; } catch (_) { /* fixed */ } } }
    if (rd && rd.form === 'deal' && nx && nx.op === 'exile' && nx.condition && DIE_EXILE.test(lc(nx.condition.text))) { rd.dieExile = true; nx.rdBy = 'damage'; }
    else if (rd && rd.form === 'deal' && nx && nx.op === 'branch' && nx.condition && Array.isArray(nx.sub) && nx.sub.length === 1 && nx.sub[0] && nx.sub[0].op === 'exile' && DIE_EXILE.test(lc(nx.condition.text))) { rd.dieExile = true; nx.rdBy = 'damage'; }   // the same as a branch holding the exile (Pillar of Flame)
    // c5 (Scorching Lava): "If this spell was kicked, that creature can't be regenerated this turn and if it would die this turn, exile it
    // instead": the kicked branch holds the no-regeneration and the die-exile; the damage marks it only when the spell was kicked
    // (effects.js dealDamage rd.dieExileKicked, ctx.src.kicked)
    else if (rd && rd.form === 'deal' && nx && nx.op === 'branch' && nx.condition && /^if this spell was kicked$/i.test(String(nx.condition.text || '').trim()) && Array.isArray(nx.sub)) {
      const ex = nx.sub.filter(x => x && x.op === 'exile'), rest = nx.sub.filter(x => x && x.op !== 'exile');
      if (ex.length === 1 && ex[0].condition && DIE_EXILE.test(lc(ex[0].condition.text)) && rest.every(x => x.op === 'restriction')) { rd.dieExileKicked = true; ex[0].rdBy = 'damage'; }
    }
    // "Any opponent may have it deal 4 damage to them. If a player does, sacrifice this creature." (Vexing Devil): the branch
    // holding it has the volunteer words as its condition (the handler asks each player: rdCond); what follows "if a player
    // does" is conditional on someone taking it (ctx.prevDid)
    // T326: the volunteer words filed as the damage effect's own condition (Breaking Point): the handler asks each player
    // c5c34c (Errant Minion): "that player may pay any amount of mana. This Aura deals 2 damage to that player. Prevent X of that damage,
    // where X is the amount of mana that player paid this way.": that player pays first; X of the damage is prevented (effects.js
    // payPrevent; the prevention beside it is this reading's, read/prevent_damage.js)
    if (rd && rd.form === 'deal' && /^that player may pay any amount of mana\. this aura deals \d+ damage to that player\.?$/.test(lc(e.text).trim()) && holders.some(([x]) => x && x.op === 'prevent_damage' && /^prevent x of that damage\.?$/i.test(String(x.text || '').trim()))) rd.payPrevent = true;
    if (rd && rd.volunteer && e.condition && /\bmay have\b[^.]*\bdeal\b[^.]*\bdamage to them\.?$/i.test(String(e.condition.text || ''))) rd.condRead = true;
    if (rd && rd.volunteer) {
      const par = holders.find(x => x[0].op === 'branch' && (x[0].sub === h[1] || (Array.isArray(x[0].sub) && x[0].sub.includes(e))));
      if (par && par[0].condition && /\bmay have\b.*\bdeal\b.*\bdamage to them\b/.test(lc(par[0].condition.text))) par[0].rdCond = true;
      if (nx && !nx.condition && /\.\s*if a player does,/.test(lc(bodyText))) Object.defineProperty(nx, 'condition', { value: { text: 'If a player does', rd: { k: 'did', who: 'a' } }, enumerable: true, configurable: true, writable: true });
    }
    // T326 (Captain Rex Nebula's Crash Land): "Whenever this Vehicle deals damage, … sacrifice this Vehicle, then it deals that much
    // damage": the damage it dealt (the trigger's event), not the one permanent the step before sacrificed
    if (rd && rd.amount === 'that_much' && rd.muchFrom === 'last' && h && h[2] > 0 && h[1][h[2] - 1] && h[1][h[2] - 1].op === 'sacrifice_forced' && /\bwhenever this [a-z]+ deals damage, [^"]*\bsacrifice this [a-z]+, then it deals that much damage\b/.test(lc(String(text || '')))) rd.muchFrom = 'evt';
    // T326 (Searing Blaze, Chandra, Pyromaster: "… to target player or planeswalker and 1 damage to [up to one] target creature that
    // player or that planeswalker's controller controls"): the creature is one the first target's player controls (aim.prevCtl;
    // effects.js dmgAims, the step before's pick)
    if (rd && rd.form === 'deal' && rd.to === 'aim' && rd.aim && rd.aim.creature && !rd.aim.player && prev && prev.rd && prev.rd.to === 'aim' && prev.rd.aim && prev.rd.aim.player === 'all' && prev.rd.aim.planeswalker
      && /\btarget player or planeswalker and (?:\d+|x) damage to (?:up to one )?target creature that player or that planeswalker's controller controls\b/.test(lc(bodyText))
      && /^(?:(?:and )?(?:\d+|x) damage to (?:up to one )?target creature that player or that planeswalker's controller controls)?$/.test(lc(e.text).replace(/\.$/, '').trim())) {
      rd.aim.prevCtl = true; Object.defineProperty(rd, 'prevE', { value: prev, configurable: true, enumerable: false, writable: true });
    }
    // tw a915 game 37 (Flourishing Grapple: "Target creature or planeswalker … loses all abilities until end of turn. Target creature you
    // control deals damage equal to its power to that permanent."): "that permanent" after a one-target restriction is that target
    { const sib = h && h[2] > 0 ? h[1][h[2] - 1] : null;
      if (rd && rd.form === 'deal' && rd.to === 'it' && rd.it === 'evt' && sib && sib.op === 'restriction' && sib.target && sib.target.n_targets === 1 && !(sib.target.object || {}).all
        && /\bdeals damage equal to its power to that permanent\.?$/i.test(String(e.text || '').trim())) { rd.it = 'aim'; Object.defineProperty(rd, 'after', { value: sib, enumerable: false, configurable: true }); } }
    prev = e;
  }
}

// The kinds of thing "target …" names in the words: "any target", "target creature or planeswalker", "target player" …
function aimKindsOf(w) {
  if (/\bany (?:other )?targets?\b|\bany number of targets\b|\b(?:one|two|three|four|\d+|x|n),? (?:or (?:two|three|four|\d+) )?(?:other )?targets\b|\bup to (?:one|two|three|four|five|x|\d+) (?:other )?targets\b|\beach of (?:up to )?(?:one|two|three|x|\d+) (?:other )?targets\b|\beach of (?:them|those targets)\b|\b(?:another|other|a third) targets?\b(?! (?:attacking |blocking |tapped |untapped |legendary |token |nontoken |artifact |non[a-z-]+ |red |white |blue |black |green )*(?:creatures?|players?|opponents?|planeswalkers?|permanents?|battles?)\b)|\btargets\b(?! (?:creatures?|players?|opponents?|planeswalkers?|permanents?))/.test(w))
    return { player: 'all', creature: true, planeswalker: true, battle: true };
  const m = /\btargets? ((?:(?:attacking or blocking |attacking |blocking |or |tapped |tapped, |attacking, |blocking, |untapped |nonartifact |nonblack |nonwhite |non-[a-z]+ |non[a-z]+ |legendary |red |white |blue |black |green |and\/or |artifact |token |nontoken |face-down |other )*)(?:creatures?|players?|opponents?|planeswalkers?|battles?|permanents?)(?:,? (?:or|and\/or) (?:creatures?|players?|opponents?|planeswalkers?|battles?)|, (?:creatures?|players?|opponents?|planeswalkers?|battles?))*)/.exec(w);
  if (!m) return null;
  const s = m[1];
  return { player: /\bplayers?\b/.test(s) ? 'all' : /\bopponents?\b/.test(s) ? 'opps' : null, creature: /\bcreatures?\b/.test(s), planeswalker: /\bplaneswalkers?\b/.test(s), battle: /\bbattles?\b/.test(s), permanent: /\bpermanents?\b/.test(s) };
}

// How many targets: "one, two, or three targets" (1..3), "up to two targets", "any number of targets", "X targets",
// "each of up to X targets", "two target creatures".
function countOf(w, t) {
  let m;
  if (/\bany number of (?:other )?(?:target|targets)\b|\bany number of target\b/.test(w)) return { n: 'any', min: /\bdivided\b/.test(w) ? 1 : 0 };
  if ((m = /\b(one|two|three)(?:, (two|three))?,? or (two|three|four|five) (?:other )?targets\b/.exec(w))) return { n: numOf(m[3]), min: numOf(m[1]) };
  // c5c34c (Batroc the Leaper): "each of up to X targets, where X is the number of times he was kicked": the kicks (effects.js dmgAims 'kicks')
  if (/\bup to x (?:other )?targets?\b/.test(w) && /\bwhere x is the number of times (?:he|she|it|they|[a-z0-9][a-z0-9 ,'-]*) (?:was|were) kicked\b/.test(w)) return { n: 'kicks', min: 0, upTo: true };
  if ((m = /\b(?:each of )?up to (one|two|three|four|five|x|\d+) (?:other )?(?:targets?|target [a-z ]+)\b/.exec(w))) return { n: numOf(m[1]), min: 0, upTo: true };
  if ((m = /\b(?:each of )?(two|three|four|five|x|\d+) (?:other )?(?:targets|target [a-z ]+s)\b/.exec(w))) return { n: numOf(m[1]), min: numOf(m[1]) };
  if (/\bchoose any target, then choose another target for each time this spell was kicked\b/.test(w)) return { n: 'kicked', min: 1 };
  if (/\bdivided\b/.test(w) && t && t.n_targets > 1) return { n: t.n_targets, min: 1 };
  if (t && t.n_targets > 1) return { n: t.n_targets, min: t.n_targets };
  return { n: 1, min: 1 };
}

// A player the words name without targeting.
function playerRef(w, hd) {
  // P55e: before "to the player" (Hellrider's 'to the player or planeswalker it's attacking' was read as the event's player)
  if (/\bto the player or planeswalker (?:it'?s|that creature'?s|that creature is|it is) attacking\b/.test(w)) return 'attacked';   // T126: "that creature is" (Cavalcade of Calamity)
  if (/\bto (?:that player|them|that opponent|him or her|the player|the opponent|that spell'?s controller|that permanent'?s controller)\b|\bto the player who\b/.test(w)) {
    if (/\bthat (?:spell|permanent)'?s controller\b/.test(w)) return 'evt_ctl';
    return 'evt';
  }
  if (/\bto (?:its|their) controllers?\b|\bto (?:that|the) (?:creature|land|artifact|permanent|enchantment|planeswalker|token|attacking creature|blocking creature|creature or planeswalker)'?s controller\b|\bto the controller of (?:that|the) (?:creature|permanent|land|spell)\b/.test(w)) return 'ctl';
  if (/\bto enchanted (?:creature|permanent|land|artifact)'?s controller\b/.test(w)) return 'host_ctl';
  if (/\bto (?:that|the) source'?s controller\b/.test(w)) return 'src_ctl';
  if (/\bto (?:its|that card'?s|that creature'?s) owner\b/.test(w)) return 'owner';
  if (/\bto enchanted player\b/.test(w)) return 'enchanted';
  if (/\bto the chosen (?:player|opponent)\b/.test(w)) return 'chosen';
  if (/\bto (?:the )?defending player\b|\bto each defending player\b/.test(w)) return 'defending';
  if (/\bto the player or planeswalker (?:it'?s|that creature'?s|that creature is|it is) attacking\b/.test(w)) return 'attacked';   // T126: "that creature is" (Cavalcade of Calamity)
  return null;
}
// The source, from the words before "deals".
// The volunteer forms ("any player may have ~ deal 5 damage to them", Browbeat; "any opponent may have it deal 4 damage
// to them", Vexing Devil): who may choose to be dealt the damage.
const VOLUNTEER = /^(?:any|an|each) (player|opponent) may have (?:~|it|this [a-z]+|[a-z ,'-]+?)$/;
function sourceOf(subj, def, hd, prev) {
  const name = lc(String(def.name || '').split(' // ')[0]), short = name.split(',')[0], back = lc(String(def.name || '').split(' // ')[1] || '\0');
  let s = lc(subj).replace(/\s*(?:also|each|may)$/, '').trim();
  // mix156 (Emeritus of Conflict's prepared copy, def "Emeritus of Conflict (spell)", whose face reads "Lightning Bolt deals 3 damage to
  // any target"): the name the spell face's own text opens with is this spell's
  // (tw a3656 game 60: Blood's face text opens "Target creature you control deals …": a target is no name: Flesh // Blood dealt nothing)
  { const ft = lc(String(def.faceText || '')).trim(); if (s && ft.startsWith(s + ' deals ') && s !== name && !/^(?:target|another target|up to|each|any number of|two|one or two)\b/.test(s)) return { from: 'self' }; }
  // a condition or a time before it ("if you don't, chandra", "otherwise, garna", "at the beginning of your next end step,
  // dragonhawk", "for each flip you lose, yusri"): the subject is after it, whatever commas the card's name has
  for (let i = 0; i < 3; i++) s = s.replace(/^(?:(?:if|when|whenever|at|for each|until end of turn|until|as long as|otherwise)\b[^,]*,\s*|otherwise,?\s*)/, '').trim();
  // "…or a creature card leaves your graveyard, Syr Konrad deals …": the card's name after the last comma
  { const last = s.split(',').pop().trim(); if (last !== s && last && (last === short || last === name || last.split(' ').every(w => name.split(/[ ,]+/).includes(w)))) s = last; }
  // a first action of the same subject joined with "and" ("this creature gets +2/+0 until end of turn and deals …")
  { const ca = /^(.+?) (?:gets|gains|loses|has|becomes|untaps|explores|connives)\b.*\band$/.exec(s); if (ca) s = ca[1]; }
  // the subject is the words after the last comma ("if this spell was kicked, it"), after an ability word or a mode's
  // cost ("morbid — ~", "+ {1} — ~"), after a first action joined with "and" ("you gain 1 life and ~")
  if (s !== name && !name.includes(',')) s = s.replace(/^.*,\s*/, ''); else if (s.startsWith(name)) s = name;
  s = s.replace(/^.*\s—\s*/, '').replace(/^(?:and|then|also|you may have|you may|have|instead,?)\s+/, '').trim();
  { const v = VOLUNTEER.exec(s); if (v) return { from: 'self', volunteer: v[1] === 'player' ? 'all' : 'opps' }; }
  // e2 (Requiem Monolith): "That creature's controller may have this artifact deal 1 damage to it": this permanent, to the target
  // creature, only if that creature's controller says so (effects.js dealDamage rd.mayCtl)
  if (/^that creature's controller may have (?:~|this (?:artifact|creature|enchantment|permanent))$/.test(s)) return { from: 'self', mayCtl: true };
  // c5c34c (Pandemonium): "Whenever a creature enters, that creature's controller may have it deal damage equal to its power to any
  // target of their choice": the entering creature deals it; its controller says yes or no and chooses the target (effects.js
  // dmgAims chooser, dealDamage mayEvtCtl)
  if (/^that creature's controller may have it$/.test(s)) return { from: 'evt', mayEvtCtl: true, chooser: 'evt_ctl' };
  // c5c34c (Farrel's Mantle): "Whenever enchanted creature attacks and isn't blocked, its controller may have it deal damage …": the same, the
  // trigger's creature
  // c5c34c (Gaze of Pain): "Until end of turn, whenever a creature you control attacks and isn't blocked, you may choose to have it deal
  // damage equal to its power to a target creature": the trigger's creature, its controller (you) says yes or no
  if (/^(?:you may )?choose to have it$/.test(s) && /\bwhenever a creature you control attacks and isn't blocked, you may choose to have it deal damage\b/i.test(String((def && def.text) || ''))) return { from: 'evt', mayEvtCtl: true, chooser: 'evt_ctl' };
  if (/^its controller may have it$/.test(s) && /\bwhenever enchanted creature attacks and isn't blocked, its controller may have it deal damage\b/i.test(String((def && def.text) || ''))) return { from: 'evt', mayEvtCtl: true, chooser: 'evt_ctl' };
  // T224: "Target opponent may have Risk Factor deal 4 damage to them. If that player doesn't, ..." : only that player may, chosen
  // as a target on the stack (effects.js chosenPlayer)
  if (/^target (?:opponent|player) may have (?:~|it|this [a-z]+|[a-z ,'-]+?)$/.test(s) && (s.replace(/^target (?:opponent|player) may have /, '') === name || s.endsWith(' ' + short) || /^(?:~|it|this [a-z]+)$/.test(s.replace(/^target (?:opponent|player) may have /, '')) || name.startsWith(s.replace(/^target (?:opponent|player) may have /, '')))) return { from: 'self', volunteer: 'target' };
  // c5c34c (Descent into Avernus): "each player creates X Treasure tokens and this enchantment deals X damage": a first action ends
  // with "and": the source is this permanent (the tail)
  { const tl = /\band\s+(~|this (?:enchantment|artifact|creature|permanent|land))$/.exec(s); if (tl && /^each (?:player|opponent)\b/.test(s) && /\b(?:creates?|draws?|gains?|loses?|mills?|discards?|sacrifices?)\b/.test(s.slice(0, tl.index))) s = tl[1]; }
  if (s !== name && /\band\b/.test(s) && !/^(?:each|target|up to|any number of target)\b/.test(s)) s = s.replace(/^.*\band\s+/, '');   // (c5: "any number of target …", Graceful Takedown)
  s = s.replace(/^(?:you may have|you may|have)\s+/, '');
  const named = s && s.split(' ').every(w => name.split(/[ ,]+/).includes(w)) && s.length >= 3;   // "ajani", "captain burnham": the card's own name, shortened
  if (!s || s === '~' || s === name || s === short || s === back || named || s === 'this emblem' || /^this (?:spacecraft|creature|artifact|enchantment|land|planeswalker|spell|permanent|vehicle|card|aura|equipment|saga|battle|token|class|case|room|siege|kindred|dungeon|attraction|contraption|plane|phenomenon)$/.test(s)) return { from: 'self' };
  if (/^the army you amassed$/.test(s)) return { from: 'amassed' };   // T326 (Widespread Brutality): the Army the amass before it put counters on (ctx.amassed)
  if (/^each (?:of )?those creatures$/.test(s)) return { from: 'each_src', fromEach: { those: true } };
  { // "each creature you control", "each Wolf you control", "each tapped creature", "each creature with power 4 or greater you
    // control", "each enchantment": a filter of the permanents that each deal it
    const m = /^each (other )?(.+)$/.exec(s);
    if (m && !/\bthis way\b|\bthat player\b/.test(m[2])) {
      let w = m[2]; const mine = /\byou control\b/.test(w); w = w.replace(/\s*\byou control\b/, '').trim();
      const tm = /\b(creatures?|enchantments?|auras?|artifacts?|lands?|permanents?|planeswalkers?)\b/.exec(w);
      let types = [], subs = [];
      if (tm) { const t = tm[1].replace(/s$/, ''); if (t === 'aura') { types = ['enchantment']; subs = ['Aura']; } else if (t !== 'permanent') types = [t]; w = (w.slice(0, tm.index) + w.slice(tm.index + tm[0].length)).replace(/\s+/g, ' ').trim(); }
      { const ts = /^that's an? ([a-z]+)(?: or an? ([a-z]+))?$/.exec(w || ''); if (ts) { subs = [ts[1], ts[2]].filter(Boolean).map(x => x[0].toUpperCase() + x.slice(1)); w = ''; } }   // Moonlight Hunt
      if (!tm) { const sb = /^([a-z]+)$/.exec(w); if (!sb) return null; types = ['creature']; subs = [sb[1][0].toUpperCase() + sb[1].slice(1)]; w = ''; }
      // T170: two card types ("each artifact creature you control", Missy): the source is both, not either
      let typesAll = false;
      { const t2 = /^(creature|artifact|enchantment|land)s?$/.exec(w || ''); if (t2 && types.length === 1 && types[0] !== t2[1]) { types = types.concat(t2[1]); typesAll = true; w = ''; } }
      return { from: 'each_src', fromEach: Object.assign({ other: !!m[1], mine, types, subs, text: w || null }, typesAll ? { typesAll: true } : {}) };
    }
  }
  // T326: "Target creature you control and up to one other target legendary creature you control each deal damage equal to their
  // power …" (Friendly Rivalry): two of mine, the second legendary and optional (effects.js dmgSources fa.legend2)
  // c5 (Graceful Takedown): "any number of target enchanted creatures you control and up to one other target creature you control
  // each": all the enchanted ones chosen, and one more of any kind (effects.js fromAim enchAny)
  if (/^any number of target enchanted creatures you control and up to one other target creature you control(?: each)?$/.test(s)) return { from: 'aim_own', fromAim: { mine: true, n: 99, upTo: true, enchAny: true } };
  if (/^target creature you control and up to one other target legendary creature you control(?: each)?$/.test(s)) return { from: 'aim_own', fromAim: { mine: true, n: 2, upTo: true, legend2: true } };
  if (/^two target creatures (?:you control|your team controls)(?: each)?$/.test(s)) return { from: 'aim_own', fromAim: { mine: true, n: 2, upTo: false } };   // (t326 Combo Attack)
  // a4 (Common Goal): "One or two target creatures you control each deal damage equal to their power to …": one or two of mine
  if (/^one or two target creatures (?:you control|your team controls)(?: each)?$/.test(s)) return { from: 'aim_own', fromAim: { mine: true, n: 2, upTo: false, min: 1 } };
  if (/^(?:up to (?:one|two) )?target creatures? you control each$|^up to two target creatures you control$/.test(s)) return { from: 'aim_own', fromAim: { mine: true, n: /two/.test(s) ? 2 : 1, upTo: /up to/.test(s) } };
  if (/^target creature an opponent controls$|^target creature you don'?t control$/.test(s)) return { from: 'aim', fromAim: { theirs: true } };
  if (/^target [a-z]+ you control$|^the creature you control$/.test(s)) return { from: /^target/.test(s) ? 'aim_own' : 'prev', fromAim: { mine: true, sub: s.split(' ')[1] } };
  if (/^that (?:land|artifact|enchantment|planeswalker|spell|card|archer)$/.test(s)) return { from: 'evt' };
  if (/^target (enchantment|artifact|land|permanent|planeswalker)$/.test(s)) return { from: 'aim', fromAim: { mine: false, kind: RegExp.$1 } };   // Enchanter's Bane
  if (/^target creature you control$|^target (?:[a-z]+ )?creature you control$|^up to one target creature you control$/.test(s)) return { from: 'aim_own', fromAim: { mine: true } };
  if (/^target creature$|^target (?:attacking |blocking )?creature$/.test(s)) return { from: 'aim', fromAim: { mine: false } };
  if (/^(?:equipped|enchanted) creature$/.test(s)) return { from: 'host' };
  if (/^that creature$|^the creature$|^that permanent$|^that source$/.test(s)) return { from: 'evt' };
  if (/^the chosen creature$|^the creature you chose$/.test(s)) return { from: 'chosen' };
  if (/^(?:it|he|she|they|him|her)$/.test(s)) {   // (trip3 Elektra, Femme Fatale: "you may have her deal …")
    // (p, mix809 g13: Crush Underfoot, "Choose a Giant creature you control. It deals damage equal to its power to target creature.",
    // dealt nothing: "it" read as the spell): a spell's own first words that choose a creature of ours make that creature the source
    { const m = /^choose an? (?:([a-z]+) )?creature you control\. it deals damage\b/.exec(lc(String(def.faceText || def.text || '')).trim());
      if (m && !def.isPermanent) return { from: 'aim_own', fromAim: { mine: true, sub: m[1] || undefined, chosen: true } }; }
    // "it" is the trigger's subject when that is another object ("whenever equipped creature attacks, it deals …"), else this
    if (hd && /^(?:whenever|when) (?:equipped|enchanted) creature\b/.test(hd)) return { from: 'host' };
    if (hd && /^(?:whenever|when) (?:a|an|another|one or more|each|target|that)\b|^(?:whenever|when) this [a-z]+ or another\b/.test(hd) && !/^(?:whenever|when) (?:a|an) (?:player|opponent|source)\b/.test(hd)) return { from: 'evt' };
    if (prev && prev.rd && prev.rd.from && prev.rd.from !== 'self') return { from: 'prev' };
    return { from: 'self' };
  }
  return null;
}

// "If a source you control would deal damage …, it deals double that damage instead" (614.1a): what the replacement does,
// to what, from what. `mod` fields:
//   mult (2, 3), add (N, or -1 for "minus 1"), addPower ("plus X, where X is ~'s power"), floorPower (Ojer Axonil: "an
//   amount … less than ~'s power … deals damage equal to ~'s power instead"), half ("half that damage, rounded down"), atMost
//   {k, from} ("would deal K or more damage … deals N instead"), set N ("deals 2 damage … instead")
//   src: { ctl: 'you'|'any', other, self, host, colors [..], types [..] (artifact, creature, instant, sorcery, spell),
//          subs [..] (Giant, Lizard …), odd (odd mana value), counters (with a counter / a +1/+1 counter), entered (this
//          turn), chosenType }
//   to: 'any' | 'opp_side' (an opponent or a permanent an opponent controls) | 'opp' (an opponent) | 'you' | 'self_perm'
//       (this permanent) | 'creature' | 'enchanted' (the enchanted player) | 'chosen' (the chosen player or a permanent they
//       control)
//   combat: true (combat damage only) | false (noncombat only) | undefined (any)
//   turn: true ("this turn": a spell's or ability's effect lasts until end of turn), cond: the words of an "as long as" /
//   ability-word condition (read by filter.condition), maxSpeed
const COLOURS = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
function srcSpecOf(w, def) {
  let s = lc(w).trim();
  // T326 (Pyromancer's Gauntlet): "a red instant or sorcery spell you control or a red planeswalker you control": either (Game#dmgSrcFits alts)
  { const al = /^(an? [a-z ]+? you control) or (an? [a-z ]+? you control)$/.exec(s); if (al) { const x = srcSpecOf(al[1], def), y = srcSpecOf(al[2], def); return x && y ? { ctl: 'you', alts: [x, y] } : null; } }
  const out = { ctl: 'any' };
  const name = lc(String(def && def.name || '').split(' // ')[0]), short = name.split(',')[0];
  if (/^(?:this creature|~|it)$/.test(s) || (name && (s === name || s === short || s.split(' ').every(x => name.split(/[ ,]+/).includes(x))))) return { ctl: 'you', self: true };
  if (/^(?:equipped|enchanted) creature$/.test(s)) return { ctl: 'any', host: true };
  if (/^that creature$/.test(s)) return { ctl: 'any', thatObj: true };   // e2 (Jeska): the creature the granting ability chose (effects.js target_damage_mod)
  if (/\byou control\b/.test(s)) { out.ctl = 'you'; s = s.replace(/\s*\byou control\b/, ''); }
  let m;
  if ((m = /\s*\bof the chosen type$/.exec(s))) { out.chosenType = true; s = s.slice(0, m.index); }
  if ((m = /\s*\bwith an odd mana value$/.exec(s))) { out.odd = true; s = s.slice(0, m.index); }
  if ((m = /\s*\bwith (?:a \+1\/\+1 counter on it|counters on them|a counter on it)$/.exec(s))) { out.counters = true; s = s.slice(0, m.index); }
  if ((m = /\s*\bthat entered this turn$/.exec(s))) { out.entered = true; s = s.slice(0, m.index); }
  s = s.replace(/^(?:a|an|any)\s+/, '').trim();
  if (/^another\b/.test(s)) { out.other = true; s = s.replace(/^another\s+/, ''); }
  s = s.replace(/\s*\b(?:sources?|spells?)$/, m2 => { if (/spell/.test(m2)) out.spell = true; return ''; }).trim();
  if (!s) return out;
  if (/\b(?:that|target|chosen|this)\b/.test(s)) return null;
  if (/^creatures?$/.test(s)) { out.types = ['creature']; return out; }
  const words = s.split(/,\s*(?:or\s+)?|\s+or\s+/).map(x => x.trim()).filter(Boolean);
  // "red or artifact source": either; "red instant or sorcery spell": red, and an instant or a sorcery
  if (words.length > 1 && !words.some(w0 => w0.split(' ').some(x => COLOURS[x]) && w0.split(' ').some(x => !COLOURS[x]))) out.anyOf = true;
  for (const w0 of words) {
    for (const w1 of w0.split(' ')) {
      if (COLOURS[w1]) (out.colors = out.colors || []).push(COLOURS[w1]);
      else if (/^(?:artifact|creature|instant|sorcery|enchantment|planeswalker)$/.test(w1)) (out.types = out.types || []).push(w1);
      else if (/^[a-z]+$/.test(w1) && !/^(?:and|the|of|or|source|spell)$/.test(w1)) (out.subs = out.subs || []).push(w1.replace(/s$/, ''));
      else return null;
    }
  }
  return out;
}
function toOf(w) {
  const s = lc(w).trim();
  if (!s || /^(?:a permanent or player|any permanent or player|a player or permanent)$/.test(s)) return 'any';
  if (/^an opponent or a permanent an opponent controls$|^one of your opponents or a permanent (?:one of )?your opponents control$/.test(s)) return 'opp_side';
  if (/^(?:an opponent|one of your opponents)$/.test(s)) return 'opp';
  if (/^(?:a player|that player)$/.test(s)) return 'player';   // T326 (Charging Tuskodon: "combat damage to a player")
  if (/^you$/.test(s)) return 'you';
  if (/^(?:this creature|~)$/.test(s)) return 'self_perm';
  if (/^(?:a )?creature$/.test(s)) return 'creature';
  if (/^a creature you control$/.test(s)) return 'your_creature';   // c5c34c (Lashknife Barrier: Game#modDamage)
  if (/^enchanted player$/.test(s)) return 'enchanted';
  if (/^the chosen player or a permanent they control$/.test(s)) return 'chosen';
  if (/^that player or a permanent that player controls$/.test(s)) return 'that_side';
  if (/^the other chosen player or a permanent that player controls$/.test(s)) return 'chosen_other';   // T326 (Bitter Feud)
  if (/^a player or battle$/.test(s)) return 'player_battle';
  if (/^(?:equipped|enchanted) creature$/.test(s)) return 'host';   // e2 (Inquisitor's Flail): the permanent the replacement's source is attached to   // Rankle and Torbran
  return null;
}
function modOf(e, a, W, def) {
  let t = lc(a && a.text).replace(/"[^"]*"/g, '').trim();
  const mod = {};
  // the words that only say when: an ability word, "max speed —", "as long as …," / "until your next turn," / "until end of turn,"
  { const mx = /^max speed\s*[—-]\s*/.exec(t); if (mx) { mod.maxSpeed = true; t = t.slice(mx[0].length); } }
  t = t.replace(/^(?:[a-z ]+ — )/, m0 => { if (!/^(?:hellbent|revolt|delirium|metalcraft|ferocious|morbid|threshold) — $/.test(m0)) return m0; mod.cond = m0.replace(/ — $/, ''); return ''; });
  { const c = /^(as long as [^,]+),\s*/.exec(t); if (c) { mod.cond = c[1]; t = t.slice(c[0].length); } }
  { const c = /^(until (?:your next turn|end of turn)),\s*/.exec(t); if (c) { mod.turn = c[1] === 'until end of turn' ? true : 'next'; t = t.slice(c[0].length); } }
  t = t.replace(/^.*?(?=\bif (?:a|an|another|any)\b[^.]*\bwould deal\b|\bdouble all damage\b)/, '');
  let m, src, to = 'any', amt;
  // T326 (Divine Presence): "If a source would deal 4 or more damage to a permanent or player, that source deals 3 damage to that
  // permanent or player instead.": a cap (Game#modDamage capMin / capTo, applied last: the lesser, 616.1)
  // (e3e415 Forethought Amulet: "If an instant or sorcery source would deal 3 or more damage to you, it deals 2 damage to you instead.")
  if ((m = /^if an instant or sorcery source would deal (\w+) or more damage to you, it deals (\w+) damage to you instead\.?$/.exec(t)) && numOf(m[1]) > 0 && numOf(m[2]) >= 0) { src = 'an instant or sorcery source'; to = 'you'; mod.capMin = numOf(m[1]); mod.capTo = numOf(m[2]); }
  else if ((m = /^if a source would deal (\w+) or more damage to (a permanent or player|a player or permanent|a creature|a player), that source deals (\w+) damage to that (?:permanent or player|player or permanent|creature|player) instead\.?$/.exec(t)) && numOf(m[1]) > 0 && numOf(m[3]) >= 0) { src = 'a source'; to = toOf(m[2]); mod.capMin = numOf(m[1]); mod.capTo = numOf(m[3]); }
  else if ((m = /^double all (combat )?damage (?:that )?(.+?) would deal(?: this turn)?\.?$/.exec(t))) { src = m[2]; mod.mult = 2; if (m[1]) mod.combat = true; }
  else if ((m = /^if (.+?) would deal (?:an amount of |1 or more )?(combat |noncombat )?damage(?: less than [^ ]+(?: [^ ]+)*?'s power)?(?: this turn)?(?: to (.+?))?(?: this turn)?(?: while [^,]+)?, (.+?)\.?$/.exec(t))) {
    src = m[1]; if (m[2]) mod.combat = m[2] === 'combat '; to = m[3] ? toOf(m[3]) : 'any'; amt = m[4];
    if (/\bthis turn\b/.test(t.slice(0, t.indexOf(m[4]))) && !mod.turn) mod.turn = true;
    if (/ while there are four or more card types among cards in your graveyard/.test(t)) mod.cond = 'delirium';
    if (/\bless than ([^ ]+(?: [^ ]+)*?)'s power\b/.test(t) && /deals damage equal to [^.]*'s power instead/.test(amt)) { mod.floorPower = true; mod.mult = 1; }
    else if (/\btriple\b|\bthree times\b/.test(amt)) mod.mult = 3;
    else if (/\bdouble\b|\btwice\b/.test(amt)) mod.mult = 2;
    else if ((m = /that (?:much )?damage plus (\d+|one|two|three)\b/.exec(amt))) mod.add = numOf(m[1]);
    else if ((m = /^it deals that much damage minus (\d+|one|two|three) to that (?:permanent or player|creature) instead$/.exec(amt))) mod.add = -numOf(m[1]);   // c5 (Benevolent Unicorn: Game#modDamage, never below 0; c5c34c Lashknife Barrier: "to that creature")
    else if ((m = /^it deals (\d+) damage to that permanent or player instead(?:\. draw a card)?$/.exec(amt)) && /would deal 1 or more /.test(t)) { mod.setN = +m[1]; mod.mult = 1; }   // c5c34c (Equal Treatment: Game#modDamage, any amount of 1 or more becomes N)
    else if (/that much damage plus x, where x is [^.]*'s power/.test(amt)) mod.addPower = true;
    else if (/^it deals that much damage plus x instead$/.test(amt) && /^\{x\}/.test(lc(a && a.text))) mod.addX = true;   // e2 (Taii Wakeen): the X paid to activate it (effects.js damage 'replace')
    else if ((m = /that much damage plus an amount of damage equal to the number of ([a-z+\/-]+) counters on (?:this (?:enchantment|artifact|creature|permanent)|~)(?: instead)?$/.exec(amt))) mod.addCtr = m[1];   // T97 (Fated Firepower)
    else if (/^it deals half that damage, rounded down, to that (?:permanent or player|player or permanent|creature|player) instead$/.test(amt)) { mod.half = true; mod.mult = 1; }   // c5c34c (Ghosts of the Innocent: Game#modDamage)
    else return { unread: 'damage replacement amount: ' + amt.slice(0, 60) };
  } else return { unread: 'damage replacement: ' + t.slice(0, 70) };
  if (to == null) return { unread: 'damage replacement to: ' + t.slice(0, 70) };
  const sp = /^a source controlled by one of the chosen players$/.test(lc(src).trim()) ? { ctl: 'chosen2' } : srcSpecOf(src, def);   // T326 (Bitter Feud: Game#modDamage 'chosen_other')
  if (!sp) return { unread: 'damage replacement source: ' + src };
  mod.src = sp; mod.to = to;
  if (!mod.mult) mod.mult = 1; if (!mod.add) mod.add = 0;
  return mod;
}

// e2 (Mob Verdict): "For each vote an opponent received, ~ deals N damage to that player and each creature that player controls."
const VOTES_OPP_DMG = /\bfor each vote an opponent received, [a-z0-9 ,'~-]+? deals (\d+) damage to that player and each creature that player controls\b/;
function read(e, a, def, where, cl, bw, prev, hd) {
  const own = lc(e.text), words = cl ? (cl.subj + ' ' + cl.words).trim() : own, key = own + '|' + (cl ? cl.words : '') + '|' + (cl ? cl.subj : '');
  if (e.rd && e.rd.key === key) return e.rd;
  const rd = { key, form: 'deal' };
  const t = e.target || {}, o = t.object || {}, who = t.who, types = o.types || [], at = lc(a && a.text);
  e.rd = rd;
  if (e.rdBy === 'flip_coin') { rd.form = 'by'; return rd; }
  if (e.rdBy === 'damage') { rd.form = 'by'; rd.by = 'damage'; return rd; }   // trip3: another damage effect's own step (pack_hunt)
  if (/^target creature'?s controller reveals a card at random from their hand\. (?:friendly fire|~|this spell) deals damage to that creature and that player equal to the revealed card'?s mana value\.?$/.test(at.trim())) { rd.form = 'by'; rd.by = 'reveal'; return rd; }   // T326 (Friendly Fire): the reveal's own damage (effects.js reveal 'ff')
  // trip3 (Master of the Wild Hunt): "Tap all untapped Wolf creatures you control. Each Wolf tapped this way deals damage equal to its
  // power to target creature. That creature deals damage equal to its power divided as its controller chooses among any number of
  // those Wolves.": one reading of the three (effects.js 'pack_hunt': the tap, each one's damage, the creature's back)
  { const pm = /^each ([a-z]+) tapped this way deals damage equal to its power to target creature\.?$/.exec(own.trim());
    const L = pm && a && Array.isArray(a.effects) ? a.effects : null, i = L ? L.indexOf(e) : -1, pv = i > 0 ? L[i - 1] : null, nx = L && i >= 0 ? L[i + 1] : null;
    if (pm && pv && pv.op === 'tap' && new RegExp('^tap all untapped ' + pm[1] + ' creatures you control\\.?$').test(lc(pv.text).trim()) && pv.target && pv.target.object
      && nx && nx.op === 'damage' && new RegExp('^that creature deals damage equal to its power divided as its controller chooses among any number of those ' + pm[1] + '(?:s|es|ves)?\\.?$').test(lc(nx.text).trim().replace(/wolves/, pm[1] + 's'))) {
      pv.rdBy = 'damage'; nx.rdBy = 'damage'; try { nx.rd = { key: 'by|pack', form: 'by', by: 'damage' }; } catch (_) { /* fixed */ }
      rd.form = 'pack_hunt'; rd.f = Object.assign({}, pv.target.object); return rd;
    } }
  // T326 (Molten Influence): "Counter target … spell unless its controller has <this spell> deal 4 damage to them": the counter's choice
  // (read/counter_spell.js unless act 'damage'; Table#unlessAct deals it)
  if (/^(?:[a-z',-]+ ){0,4}deals? (\d+) damage to them\.?$/.test(own.trim()) && /^counter target [a-z ]*spell unless its controller has [a-z',-]+(?: [a-z',-]+){0,4} deal \d+ damage to them\.?$/.test(at.trim())) { rd.form = 'by'; rd.by = 'counter_spell'; return rd; }
  // c5c34c (Delirium): "Tap target creature that player controls. That creature deals damage equal to its power to the player.": the
  // creature the tap took (ctx.last) deals it, to its controller (the active player: effects.js dealDamage src_ctl)
  if (/^tap target creature that player controls\. that creature deals damage equal to its power to the player\. /.test(at) && e.n && /^(?:damage )?equal to its power$/.test(lc(e.n.formula))) { Object.assign(rd, { from: 'last', amount: 'power', to: 'player', player: 'src_ctl' }); return rd; }
  if (VOTES_OPP_DMG.test(at)) { rd.form = 'by'; rd.by = 'repeat_for_each'; return rd; }   // e2 (Mob Verdict: repeat_for_each 'votes_opp_damage' deals it)
  if (a && require('./choose').oneOfTwo(a, def)) { rd.form = 'by'; rd.by = 'choose'; return rd; }   // T326 (Trial of Agony: choose 'one_of_two' deals it)   // T326 (Mana Clash: read/flip_coin.js clash deals it)
  // trip3 (Desperate Gambit): "If you win the flip, the next time that source would deal damage this turn, it deals double that damage
  // instead." (the data's condition holds the head): the chosen source's next damage this turn, doubled once (ctx.chosenSrc)
  if (/^it deals double that damage instead\.?$/.test(own.trim()) && e.condition && /^if you win the flip, the next time that source would deal damage this turn$/i.test(String(e.condition.text || '').trim()) && /^choose a source you control and flip a coin\. if you win the flip, the next time that source would deal damage this turn, it deals double that damage instead\. if you lose the flip, the next time it would deal damage this turn, prevent that damage\.?$/.test(lc(a && a.text).trim())) {
    rd.form = 'next_mod'; rd.chosenSrc = true; rd.condRead = true; rd.mod = { mult: 2, add: 0, to: 'any', src: { thatObj: true }, turn: 'eot', once: true }; delete rd.unread; return rd; }
  // e2 (Impulsive Maneuvers): "[If you win the flip,] the next time that creature would deal combat damage this turn, it deals
  // double that damage instead": a one-shot replacement (614.1a) of the trigger's creature, used up by the next damage event it applies to
  { const nx = /^(?:if you win the flip, )?the next time that creature would deal (combat )?damage this turn, it deals (double|triple) that damage instead\.?$/.exec(own.trim());
    if (nx) { rd.form = 'next_mod'; rd.mod = { mult: nx[2] === 'triple' ? 3 : 2, add: 0, to: 'any', src: { thatObj: true }, combat: nx[1] ? true : undefined, turn: 'eot', once: true }; return rd; } }
  // T326 (Goblin Charbelcher): "If the revealed land card was a Mountain, this artifact deals double that damage instead": not a
  // replacement of every damage (614.1a) but the amount of the damage before it, doubled when the reveal-until's hit has that
  // subtype (effects.js dealDamage rd.doubleIfHit); the branch's own damage is that one's (by)
  { const dm = /\bif the revealed land card was an? ([a-z]+), (?:this artifact|this creature|~) deals double that damage instead\b/.exec(at);
    if (dm && !/\bwould deal\b/.test(at)) {
      if (/^(?:deals )?double that damage instead$/.test(lc(own || '').trim()) || (!lc(own || '').trim() && /\bdouble that damage instead\b/.test(lc(words || '')))) { rd.form = 'by'; rd.by = 'damage'; return rd; }
      rd.doubleIfHit = dm[1];
    } }
  // the damage effect before it in the same ability ("…to target creature and 2 damage to that creature's controller", "…It
  // deals 4 damage instead"): a link, not a field (the handler reads that effect's targets)
  if (prev) Object.defineProperty(rd, 'after', { value: prev, enumerable: false, configurable: true });
  // e2 (Craig Boone): "… to up to one target creature unless that creature's controller has ~ deal that much damage to them": the
  // way out is the condition's (read/branch.js unless_ctl_much; effects.js runList), not this damage's amount
  const W = (words || own).replace(/ unless that creature'?s controller has [a-z0-9' ,-]+? deal that much damage to them\.?$/, '');
  // T218: the static "... assigns combat damage equal to its toughness rather than its power" filed as damage (Ancient
  // Lumberknot): Game#combatPower plays it (read/restriction.js byToughness / byToughnessGt)
  if (/\bassigns combat damage equal to its toughness rather than its power\b/.test(own + ' ' + at) && /^(?:each creature you control(?: with toughness greater than its power)?|each creature) assigns\b/.test(at)) { rd.form = 'by'; rd.by = 'combat'; return rd; }

  // e3e415 (Suffocation): "~ deals 4 damage to the controller of the last red instant or sorcery spell that dealt damage to you this
  // turn": that player (Game noteRedSpellHit), not a target (effects.js dealDamage 'last_red')
  { const lr = /^(?:~|[a-z0-9 ,'-]+?) deals (\d+) damage to the controller of the last red instant or sorcery spell that dealt damage to you this turn\.?$/.exec((words || own).trim());
    if (lr) { rd.form = 'last_red'; rd.n = +lr[1]; return rd; } }
  // e3e415 (Quenchable Fire): "… deals 3 damage to target player or planeswalker. It deals an additional 3 damage to that player or
  // planeswalker at the beginning of your next upkeep step unless that player or that planeswalker's controller pays {U} before that
  // step.": a delayed trigger at your next upkeep (603.7) for the first damage's target; that player (or the planeswalker's controller)
  // is asked then for the one coloured mana (effects.js dealDamage rd.quench)
  { const qm = /^[a-z0-9 ,'-]+? deals \d+ damage to target player or planeswalker\. it deals an additional (\d+) damage to that player or planeswalker at the beginning of your next upkeep step unless that player or that planeswalker'?s controller pays \{([wubrg])\} before that step\.?$/.exec(at.trim());
    if (qm && prev && prev.op === 'damage' && e.condition && /^at the beginning of your next upkeep step unless\b/i.test(String(e.condition.text || '').trim())) { rd.form = 'quench'; rd.n = +qm[1]; rd.pip = qm[2].toUpperCase(); rd.condRead = true; Object.defineProperty(rd, 'after', { value: prev, enumerable: false, configurable: true }); return rd; } }
  // c5c34c (Butcher Orgg): "You may assign this creature's combat damage divided as you choose among defending player and/or any number of
  // creatures they control.": how its combat damage goes (table.js duel divAny), not a step
  if (a && a.kind === 'static' && /^you may assign this creature'?s combat damage divided as you choose among defending player and\/or any number of creatures they control\.?$/.test(at.trim())) { rd.form = 'by'; rd.by = 'combat'; rd.orggDivide = true; rd.condRead = true; delete rd.unread; return rd; }
  // e3e415 (Cunning Giant): "If this creature is unblocked, you may have it assign its combat damage to a creature defending player
  // controls.": not a step but how its combat damage goes (Game combat damage: unbCreature; the pilot chooses the creature or none)
  if (/^you may have it assign its combat damage to a creature defending player controls\.?$/.test(own.trim()) && /^if this creature is unblocked, you may have it assign its combat damage to a creature defending player controls\.?$/.test(at.trim()) && a && a.kind === 'static') { rd.form = 'by'; rd.by = 'combat'; rd.unbCreature = true; rd.condRead = true; return rd; }
  // T163: "The next time a source of your choice would deal damage [to …] this turn, that damage is dealt to … instead"
  // (614.9): a redirection shield of the turn. With a prevent_damage effect of the same ability that read it (Shaman en-Kor,
  // Jade Monolith), that effect plays it and this is its other half; with none (Reflect Damage, General's Regalia), this
  // effect plays the reader's shield (effects.js dealDamage -> prevent_damage).
if (/\bwould (?:deal|be dealt)\b[^.]*\binstead\b/.test(at + ' ' + own) && a && (a.kind === 'activated' || a.kind === 'triggered' || (def && def.isPermanent === false))) {
    const PD = require('./prevent_damage'), sh = PD.readLine(a.text || '', def);
    // (T326: or all of one target source's damage this turn: "All combat damage that would be dealt to you this turn by target
    // unblocked creature is dealt to its controller instead", Mirror Strike)
    // (e2: or every damage to a group this turn, to a permanent of yours chosen as it resolves: "Choose a creature or planeswalker
    // you control. All damage that would be dealt this turn to you and permanents you control is dealt to the chosen permanent
    // instead (if it's still on the battlefield)." (Gideon's Sacrifice): sh.chooseOwn, effects.js; prevent.js redirectTo: none once it is gone)
    const co = sh && sh.redirect === 'chosen' && !sh.once && !sh.pool && /^choose an? (creature or planeswalker|creature|planeswalker) you control\. all damage that would be dealt this turn to [^.]+ is dealt to the chosen permanent instead(?: \(if it'?s still on the battlefield\))?\.?$/.exec(lc(a.text || '').trim());
    if (co) { sh.chooseOwn = co[1].split(' or '); if (e.condition && /^if it'?s still on the battlefield$/i.test(String(e.condition.text || '').trim())) rd.condRead = true; }
    // (e2 Saving Grace: "When this Aura enters, all damage that would be dealt this turn to you and permanents you control is dealt to
    // enchanted creature instead.": the Aura's own shield, sent to what it enchants: prevent.js redirectTo 'host')
    const ho = sh && sh.redirect === 'host' && !sh.once && !sh.pool && a.kind === 'triggered' && /^when this aura enters, all damage that would be dealt this turn to you and permanents you control is dealt to enchanted creature instead\.?$/.test(lc(a.text || '').trim());
    if (sh && sh.mirror && sh.dur === 'turn' && !(a.effects || []).some(x => x && x.op === 'prevent_damage')) { if (e.condition && /^the next time a source of your choice would deal damage to you this turn$/i.test(String(e.condition.text || '').trim())) rd.condRead = true; rd.form = 'shield'; Object.defineProperty(rd, 'pv', { value: Object.assign(sh, { form: 'shield' }), enumerable: false, configurable: true, writable: true }); return rd; }   // T326 (Eye for an Eye: read/prevent_damage.js mirror)
    // c5c34c (Turn the Tables): "All combat damage that would be dealt to you this turn is dealt to target attacking creature instead.":
    // a spell's shield of the turn to one target attacking creature (prevent.js redirect 'target', the effect's own aim)
    const tt = sh && sh.redirect === 'target' && !sh.once && !sh.pool && !sh.from && def && def.isPermanent === false && /^all combat damage that would be dealt to you this turn is dealt to target attacking creature instead\.?$/.test(lc(a.text || '').trim());
    // c5c34c (Soltari Guerrillas): the data's condition is the shield's own "The next time this creature would deal combat damage …" head
    if (sh && sh.once && e.condition && /^the next time this creature would deal (?:combat )?damage\b/i.test(String(e.condition.text || '').trim()) && lc(a.text || '').includes(lc(e.condition.text).trim())) rd.condRead = true;
    // (T326 Kor Chant: "All damage that would be dealt this turn to target creature you control by a source of your choice is dealt to
    // another target creature instead": the shield's redirect, the chosen source's damage for the turn)
    const kc = sh && sh.redirect === 'target' && sh.redirectOther && sh.from && sh.from.chosen && /^all damage that would be dealt this turn to target creature you control by a source of your choice is dealt to another target creature instead\.?$/.test(lc(a.text || '').trim());
    if (sh && sh.redirect && (sh.once || sh.pool || (sh.from && sh.from.target) || co || ho || tt || kc) && sh.dur === 'turn') {
      const sib = [];
      (function walk(l) { for (const x of l || []) { if (!x) continue; if (x.op === 'prevent_damage') sib.push(x); walk(x.sub); walk(x.then); walk(x.else); } })(a.effects);
      const pv = sib.map(x => PD.read(x, a, def)).find(r => r && r.form === 'shield' && r.redirect === sh.redirect);
      if (pv) { rd.form = 'shield_of'; return rd; }
      if (!sib.length && sh.from && sh.from.target) rd.ownQual = true;   // (the target's qualifier is the shield's: from.adj)
      // (e3e415 Mirrorwood Treefolk: the data split the sentence: "The next time damage would be dealt to this creature this turn" as the
      // condition, the rest as the words: the shield's own head, read with it)
      if (!sib.length && e.condition && /^the next time\b/i.test(String(e.condition.text || '').trim()) && at.includes(lc(e.condition.text).trim().replace(/\.$/, '') + ', ' + own.trim().replace(/\.$/, ''))) rd.condRead = true;
      if (!sib.length) { rd.form = 'shield'; Object.defineProperty(rd, 'pv', { value: Object.assign(sh, { form: 'shield' }), enumerable: false, configurable: true, writable: true }); return rd; }
    }
  }
  // a replacement ("would deal … instead", "double all damage")
  if (where === 'replacement' || (!rd.doubleIfHit && /\bwould deal\b[^.]*\binstead\b|^double all damage\b|\bdeals? (?:double|triple|twice|three times) (?:that|the) damage\b/.test(at + ' ' + own))) {
    if (/\bexcess damage\b/.test(own + ' ' + ((e.n && lc(e.n.formula)) || ''))) { rd.form = 'excess'; return rd; }
    rd.form = 'replace';
    const mo = modOf(e, a, W, def);
    if (mo.unread) rd.unread = mo.unread; else rd.mod = mo;
    // e2 (Isengard Unleashed): the data's condition is the replacement's own "if … would deal damage" head, which modOf read
    if (!mo.unread && e.condition && /^if [^.]*\bwould deal damage\b/i.test(String(e.condition.text || '').trim())) rd.condRead = true;
    return rd;
  }
  // c5 (Megatron, Destructive Force): "If excess damage would be dealt to that creature this way, instead that damage is dealt to that
  // creature's controller [and you convert ~]": the damage before it deals the excess to the controller (rd.excess); this one is that
  if (/^instead that damage is dealt to that creature'?s controller$/.test(own.trim()) && /\bif excess damage would be dealt to that creature this way, instead that damage is dealt to that creature'?s controller\b/.test(at)) { rd.form = 'excess'; return rd; }
  // "…excess damage is dealt to that creature's controller instead" (Ram Through's second sentence)
  if (/^excess damage$/.test(lc(e.n && e.n.formula)) || /\bexcess damage is dealt to\b/.test(W)) { rd.form = 'excess'; return rd; }

  // c5 (Oath of Mages): "that player chooses target player who has more life than they do and is their opponent. The first player
  // may have this enchantment deal 1 damage to the second player.": the upkeep's player chooses (effects.js oathLifePick) and may
  // have this source deal it to that player (dealDamage rd.oath)
  if (/^that player chooses target player who has more life than they do and is their opponent\. the first player may have (?:this enchantment|~) deal (?:\d+|one|two|three) damage to the second player\.?$/.test(lc(String(e.text || '')).trim()) && e.n && e.n.kind === 'fixed') { rd.from = 'self'; rd.to = 'player'; rd.player = 'evt'; rd.oath = 'life'; return rd; }
  // what deals it
  // T326 (Pia's Revolution): "… unless target opponent has this enchantment deal 3 damage to them": this source, to that opponent
  // (the branch's condition, effects.js runList unless_tp_dmg, deals it)
  if (cl && /\bunless target opponent has this (?:enchantment|creature|artifact|permanent)$/.test(cl.subj) && e.target && e.target.who === 'target_opponent' && /\bdeal (?:\d+|one|two|three|four|five|six|seven) damage to them$/.test(lc(W).trim())) { rd.from = 'self'; rd.to = 'player'; rd.player = 'target_opponent'; rd.unlessTp = true; return rd; }
  // "… then draws that many cards minus one, or this creature deals damage …" (Sycorax Commander's villainous choice): the
  // second choice's own subject after ", or "
  if (cl && cl.subj && /, or (?:this (?:creature|permanent|artifact|enchantment)|~)$/.test(cl.subj) && /\bvillainous choice\b/.test(at)) cl.subj = cl.subj.replace(/^.*, or /, '');
  // mix13 (Nibelheim Aflame): "Choose target creature you control. It deals damage equal to its power to each other creature": "it" is
  // that target, as Chandra's Ignition's "Target creature you control deals …" (not the spell)
  { const ct = cl && /^it$/.test(String(cl.subj || '').trim()) && /^choose (target (?:[a-z]+ )?creature you control)\. it deals\b/.exec(own.trim());
    if (ct) { const s2 = sourceOf(ct[1], def, hd, prev); if (s2 && s2.from === 'aim_own') { Object.assign(rd, s2); cl = Object.assign({}, cl, { subj: ct[1] }); } } }
  const src = rd.from === 'aim_own' ? null : sourceOf(cl ? cl.subj : '', def, hd, prev);
  if (src) Object.assign(rd, src);
  else if (rd.from === 'aim_own') { /* (Nibelheim Aflame, above) */ }
  else if (cl && cl.subj) { rd.unread = 'source: ' + cl.subj.slice(0, 60); return rd; }
  else rd.from = 'self';
  // the source of Chandra's Ignition's other halves: the creature that dealt the first
  if (!cl && !own && prev && prev.rd && /^(?:aim_own|aim|evt|host|chosen)$/.test(prev.rd.from)) rd.from = 'prev';
  if (own && !cl && /^(?:to |and )/.test(own) && prev && prev.rd && prev.rd.from && prev.rd.from !== 'self') rd.from = 'prev';

  // the amount
  // (a count of a hand has no formula words: the clause's, "…equal to the number of cards in that player's hand" (Trouble))
  const hw = e.n && e.n.kind === 'count' && e.n.of && e.n.of.zone === 'hand' && /\bequal to (the number of cards in (?:that player's|their|your) hand)\b/.exec(W);
  const nf = hw ? hw[1] : lc(e.n && e.n.formula);
  // T326: "…deals twice that much damage instead" (Chocobo Kick, Surtland Flinger): twice what the damage it replaces would deal
  // (that one is not dealt, so it has dealt nothing to count: effects.js dmgAmount works its amount out)
  // T326 (Baki's Curse): "deals 2 damage to each creature for each Aura attached to that creature": each creature's own amount (effects.js damage 'each' per_aura)
  if (/^(\d+) damage to each creature for each aura attached to that creature$/.test(nf) && /\bdeals? \d+ damage to each creature for each aura attached to that creature\b/.test(W)) { rd.amount = 'per_aura'; rd.n = +/^(\d+)/.exec(nf)[1]; }
  else if (/^twice that much(?: damage)?$/.test(nf) && /\binstead\.?$/.test(lc(e.text)) && prev && prev.op === 'damage' && prev.rd && prev.rd.form === 'deal') { rd.amount = 'twice_prev'; }
  // (trip3, Harnessed Lightning: the formula "any amount of {E} you pay")
  else if (/^any amount of \{e\} (?:paid|you pay)$/.test(nf)) rd.amount = 'energy';
  // t326 (Territorial Aetherkite): "Then you may pay one or more {E}. When you do, this creature deals that much damage to …": the
  // energy paid as the damage is dealt (effects.js dmgAmount 'energy'; none paid: no damage, as the reflexive trigger never happens)
  else if (/\bdeals? that much damage\b/.test(W) && /\byou may pay one or more \{e\}\. when you do, [^.]*\bdeals? that much damage\b/.test(at)) rd.amount = 'energy';
  else if (/^an amount of damage of your choice$/.test(nf)) rd.amount = 'choice';   // Volcano Hellion: one number, chosen as it resolves   // Galvanic Discharge: "you may pay any amount of {E}. … deals that much damage"
  else if (/^that much(?: damage)?$|^(?:equal to )?that much damage$/.test(nf) || /\bdeals? that much damage\b/.test(W) && (!e.n || e.n.kind === 'count' || e.n.kind === 'variable')) {
    // what the event counted (Boros Reckoner: "is dealt damage, it deals that much damage") when nothing before it in the
    // ability counted; else what the part before it did (Valakut Exploration: "put them into their owner's graveyard, then …")
    // (T322: right after a remove_counter step, "that much" is the number of counters it removed: Ashling the Pilgrim)
    rd.amount = 'that_much'; rd.muchFrom = e._first ? 'evt' : e._afterRm ? 'removed' : 'last';
    // tw a23 (Imminent Doom: "Whenever you cast a spell with mana value equal to the number of doom counters on this enchantment, this
    // enchantment deals that much damage"): that spell's mana value (effects.js dmgAmount evt_mv)
    if (rd.muchFrom === 'evt' && a && a.trigger && a.trigger.event === 'cast_spell' && /^whenever you cast a spell with mana value equal to [^,]+, [^.]*\bdeals? that much damage\b/.test(lc(a.text))) rd.muchFrom = 'evt_mv';
    // c5c34c (Arcee, Sharpshooter): an activated ability whose cost removes "one or more" / X counters: the counters that cost removed (Game#activate ctx.removedCounters)
    if (rd.muchFrom === 'evt' && a && a.kind === 'activated' && /^[^:"]*\bremove (?:one or more|any number of|x) [^:"]*\bcounters? from [^:"]+:/.test(lc(a.text))) rd.muchFrom = 'removed';
    // T326: a delayed trigger's own "that much" ("until end of turn, whenever he deals combat damage to an opponent, he deals that
    // much damage to …": Human Torch): the event's damage, not what its maker carried
    if (rd.muchFrom === 'last' && /\buntil (?:end of turn|your next turn), whenever (?:he|she|it|this creature) deals (?:combat )?damage to [^,]+, (?:he|she|it|this creature) deals that much damage\b/.test(lc(a && a.text))) rd.muchFrom = 'evt';
  } else if (/^equal to the sacrificed (?:creature|artifact|permanent)'s (power|toughness)$/.test(nf)) { rd.amount = 'sac'; rd.stat = RegExp.$1; }
  else if (/^(?:equal to )?(?:that creature|that permanent|the creature|that land creature)'s (power|toughness)$/.test(nf)) {
    // "…deals damage equal to that creature's power" (Terror of the Peaks): the creature the event is about; after a target
    // ("target creature … that creature's power") that target
    rd.amount = 'stat'; rd.stat = RegExp.$1; rd.statOf = prev && prev.rd && prev.rd.to === 'aim' && !e._first ? 'aim' : 'evt';
    // "…you may sacrifice another creature. When you do, ~ deals damage equal to that creature's power" (Ziatora): the sacrificed one
    if (/\bsacrifices? (?:another|a|an) (?:creature|artifact creature|nontoken creature)\b[^.]*\.\s*(?:when|if) you do\b/.test(bw || '')) rd.statOf = 'sac';
  } else if ((/^(?:equal to )?twice (the number of .+)$/.test(nf) && !/\bcounters? on (?:it|this [a-z]+|~)(?!\w)/.test(nf)) || /^(?:equal to )?(the number of .+ (?:they control|that player controls))$/.test(nf)) {
    // twice, or once: "…to that player and each creature that player controls equal to the number of creatures they control"
    // (Incite Rebellion): counted on the battlefield of the player it is dealt to
    rd.of = RegExp.$1; rd.amount = /^(?:equal to )?twice /.test(nf) ? 'twice' : 'count';
    // "the number of nonbasic lands that player controls", "… Vehicles you control", "… creatures that player controls with flying"
    const m = /^the number of ((?:[a-z-]+ )*?)([a-z]+?)s? (you control|that player controls|they control)( with [a-z ]+)?$/.exec(rd.of);
    // T134: any other "twice <count>" is read/amount.js's ("twice the number of creatures in your party", "… white and/or blue
    // permanents they control" counted for the player it is dealt to): the handler's F.quantity(e.n) path (rd.amount null)
    const ra = !m && rd.amount === 'twice' && e.n && require('./amount').read(e.n);
    if (ra && !ra.unread && ra.mult === 2) { delete rd.of; rd.amount = null; }
    else if (!m) { rd.unread = 'amount: ' + nf; return rd; }
    else {
    const noun = m[2] === 'equipment' ? 'equipment' : m[2], CT = /^(?:land|creature|artifact|enchantment|planeswalker|permanent|battle)$/;
    const qual = ((m[1] || '') + (m[3] === 'you control' ? '' : ' ' + m[3]) + (m[4] || '')).replace(/\s+/g, ' ').trim();
    rd.count = { types: CT.test(noun) && noun !== 'permanent' ? [noun] : [], sub: CT.test(noun) ? undefined : [noun[0].toUpperCase() + noun.slice(1)], text: qual || null, controller: m[3] === 'you control' ? 'you' : null }; }
  }   // Price of Progress
  // "…deals X damage …, where X is the amassed Army's power" (Foray of Orcs): the Army the amass just put counters on
  else if (/^(?:x,? where x is )?the amassed army's (power|toughness)$/.test(nf)) { rd.amount = 'stat'; rd.stat = RegExp.$1; rd.statOf = 'amassed'; }
  // "…equal to the number of cards in that player's hand" (Vicious Shadows): the hand of the player it is dealt to
  else if (/^(?:equal to )?the number of cards in (that player's|their|your) hand$/.test(nf)) { rd.amount = 'hand'; rd.handOf = RegExp.$1 === 'your' ? 'you' : 'pl'; }
  // T326: "deals damage to each player equal to 3 minus the number of cards they discarded this way" (Mind Bomb): each player's
  // own, from the discard step before it (effects.js ctx.discardedBy), never below 0
  else if (/^(?:equal to )?(\d+) minus the number of cards they discarded this way$/.test(nf)) { rd.amount = 'minus_disc'; rd.minusOf = +RegExp.$1; }
  else if (/^(?:equal to )?its (power|toughness)$/.test(nf)) { rd.amount = 'stat'; rd.stat = RegExp.$1; rd.statOf = 'src'; }
  else if (/^(?:equal to )?its mana value$/.test(nf) && rd.from === 'aim') rd.amount = 'mv';
  // e3e415 (Terminal Velocity's granted "When this permanent leaves the battlefield, it deals damage equal to its mana value to
  // each creature"): the source dealing it, its own mana value (as it last existed, 608.2h: its card's)
  else if (/^(?:damage )?(?:equal to )?its mana value$/.test(nf) && rd.from === 'self') rd.amount = 'mv';   // T326: the target permanent dealing it (Enchanter's Bane): its mana value (202.3)
  // P35b: "…each deal damage equal to their power" (Allies at Last, Tandem Takedown): each dealing creature its own power
  else if (/^(?:damage )?(?:equal to )?their (power|toughness)$/.test(nf) && (rd.from === 'aim_own' || rd.from === 'aim')) { rd.amount = 'stat'; rd.stat = RegExp.$1; rd.statOf = 'src'; }
  // T170: "each <permanent> deals N damage": N from each source; a count in the data (the total) is not each one's amount (Missy)
  else if (rd.from === 'each_src' && e.n && e.n.kind === 'count' && !nf && /\bdeals? (\d+) damage\b/.test(cl ? cl.words : W)) { rd.amount = 'fixed'; rd.n = +RegExp.$1; }
  else rd.amount = null;

  // "…and the damage can't be prevented" in its own clause (Urza's Rage kicked), or "The damage can't be prevented." as the next
  // sentence (Combust, Volcano Hellion). ("Damage can't be prevented this turn" is a rule for the turn, not this damage.)
  // e3 (Lava Burst): "If ~ would deal damage to a creature, that damage can't be prevented or dealt instead to another permanent or
  // player": its damage to a creature only (effects.js dealOne: noPrevent and noRedirect; prevent.js)
  if (/(?:^|\n|\. )if (?:~|this spell|[a-z' -]+?) would deal damage to a creature, that damage can'?t be prevented or dealt instead to another permanent or player\b/.test(lc(def && def.text).replace(new RegExp(lc(def && def.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '~'))) rd.unprevCreature = true;
  if (/\b(?:the|this) damage can'?t be prevented\b/.test(W) || (cl && /^(?:the|this) damage can'?t be prevented\b/.test(cl.next))) rd.noPrevent = true;
  // e3e415 (Pinpoint Avalanche): the data files "The damage can't be prevented." apart, as a card restriction, after a one-sentence
  // spell that deals damage: that damage's (read/restriction.js cardRead 'by damage')
  if (!rd.noPrevent && def && ((def.restrictions || []).some(r => r && /^the damage can'?t be prevented\.?$/i.test(String(r.text || '').trim()))) && /^[^.]*\bdeals? \d+ damage to [^.]+\.\s*the damage can'?t be prevented\.?$/i.test(String(def.text || '').trim())) rd.noPrevent = true;
  // T24: "If X is 5 or more, … the damage can't be prevented" (Banefire): only with that X (effects dealOne)
  { const bx = !rd.noPrevent && /\bdeals x damage\b/.test(at) && /\bif x is (\d+) or more, [^.]*\bthe damage can'?t be prevented\b/.exec(lc(def && def.text)); if (bx) rd.noPreventX = +bx[1]; }
  // T326: "Hellbent — If you have no cards in hand, this spell can't be countered and the damage can't be prevented." (Demonfire): only
  // while that condition holds as it deals the damage (effects dealOne); the counter half is Table#uncounterable (rdr.uncounterableIf)
  { const hb = !rd.noPrevent && /\bdeals \w+ damage\b/.test(at) && /(?:^|\n|\. )(?:[a-z ]+ — )?(if [^,.]+), this spell can'?t be countered and the damage can'?t be prevented\.?(?=\s|$)/.exec(lc(def && def.text));
    if (hb) { const B = require('./branch'), c = { text: hb[1] }; if (B.isRead(c) && B.read(c).k !== 'text') rd.noPreventIf = hb[1]; } }
  if (/\bdivided evenly\b/.test(W)) rd.divided = 'evenly';
  else if (/\bdivided as you choose\b/.test(W)) rd.divided = 'choose';

  // who is dealt it
  // T116: "…4 damage to any target and 2 damage to you" (Psionic Blast): the second amount and whom it is dealt to are the next
  // effect's; this one's recipient ends before it
  let toW = W.replace(/^.*?\bdamage\b/, ' ').replace(/\s+and (?:\d+|x) damage\b.*$/, '');
  // trip3 (Comet, Stellar Pup): "… deals damage equal to the number of loyalty counters on him to a creature or player": no target (115.1),
  // the creature or player chosen as it resolves (effects.js 'pick_any'); the amount is the data's
  if (/^\s*equal to the number of loyalty counters on (?:him|her|it|~) to an? creature or player(?:, then \[[\u2212-]\d+\])?\.?$/.test(toW) && !/\btarget\b/.test(lc(own)) && e.n && e.n.kind === 'variable') { rd.to = 'pick_any'; return rd; }
  // T326: "…deals damage equal to the power of that card or creature instead" (Dragon's Fire), with no amount in the data: the
  // words' amount (read/amount.js; effects.js dmgAmount 'words'), dealt to what the damage it replaces aimed at
  { const em = rd.amount == null && /^\s*equal to (.+?) instead\.?$/.exec(toW);
    if (em) { const nw = e.n && e.n.kind !== 'fixed' ? e.n : { kind: 'variable', formula: em[1] }, ra = require('./amount').read(nw);
      if (ra && !ra.unread) { if (!e.n) { rd.amount = 'words'; Object.defineProperty(rd, 'nWords', { value: nw, enumerable: false, writable: true, configurable: true }); } rd.samePick = true; toW = ' instead'; } } }
  // e3 (Shower of Coals): "Threshold — … deals 4 damage to each of those permanents and/or players instead if …" under the branch of that
  // condition: dealt to what the damage it replaces aimed at (runList's instead, samePick)
  if (/^\s*to each of those (?:permanents and\/or players|creatures|targets) instead(?: if [^.]+)?\.?$/.test(toW)) { rd.samePick = true; toW = ' instead'; }
  // T148: "…deals 3 damage to that creature and 3 damage to that creature's controller" (Assembled Alphas) filed as two effects:
  // the first one's own words end at "that creature"; the second half (its own effect) is not this one's recipient
  if (/\bdamage to (?:that creature|it)\.?$/.test(own) && /^\s*to (?:that creature|it) and (?:\d+|x) damage to /.test(toW)) toW = toW.replace(/ and (?:\d+|x) damage to .*$/, '');
  // e3 (Aura Barbs): "Each enchantment deals 2 damage to its controller, then each Aura …": the clause runs on into the next sentence's words
  if (rd.from === 'each_src' && /^\s*to its (?:controller|owner), then each [a-z ]+ deals? \d+ damage to /.test(toW)) toW = toW.replace(/, then each .*$/, '');
  // T202: "choose an opponent at random. ~ deals damage … to that player or a planeswalker that player controls" (Vial Smasher):
  // "that player" is the opponent chosen at random as it resolves (not a target, not the event's player); rd.orWalker: the
  // controller may deal it to one of that player's planeswalkers instead (effects.js dmgPlayerRef 'random_opp')
  const ref0 = playerRef(' ' + toW, hd), randOpp = ref0 === 'evt' && /\bchoose an opponent at random\b/.test(own + ' ' + W) && !/\btarget\b/.test(own + ' ' + W);
  // T326: "deals 5 damage to target opponent chosen at random from among your opponents" (Explosion of Riches): one living opponent
  // picked by the game's rng as it resolves (effects.js dmgPlayerRef 'random_opp'; a repeat asks afresh each time)
  const randTgt = /^\s*to target opponent chosen at random from among your opponents\.?$/.test(toW) || /^\s*to a random opponent(?:, where x is [^.]+)?\.?$/.test(toW);   // (c5c34c, Alexander, Ship's Fool: "to a random opponent")
  const ref = randOpp || randTgt ? 'random_opp' : ref0;
  if (randOpp && /\bto that player or a planeswalker that player controls\.?$/.test(toW)) rd.orWalker = true;
  // T326 (Curse of the Pierced Heart): the same choice for "that player" of a trigger (the enchanted / event's player): the player
  // ref is read without the "or a planeswalker" half (effects.js walkerInstead)
  if (!randOpp && /^\s*to that player or a planeswalker that player controls\.?$/.test(toW)) { rd.orWalker = true; toW = ' to that player'; }
  // "…If this spell was kicked, it deals 4 damage instead" (Burst Lightning): the same targets as the damage it replaces
  if ((/^\s*instead\b/.test(toW) || /^\s*(?:divided as you choose )?among (?:them|those (?:permanents|creatures|targets)(?: and\/or players)?) instead$/.test(toW) || /^\s*to that (?:permanent|creature|planeswalker|target) instead$/.test(toW) || /^instead\b/.test(own) && /^\s*to each of those (?:permanents and\/or players|targets)$/.test(toW) || /^instead\b/.test(own) && /^\s*to that (?:permanent or player|player or permanent|creature or player|target)\b/.test(toW)
      || /^if they do\.?$/i.test(String((e.condition && e.condition.text) || '').trim()) && /^\s*to the (?:permanent or player|player or permanent)\.?$/.test(toW)) && prev && prev.rd && prev.rd.form === 'deal' && prev.rd.to === 'aim') { rd.to = 'same'; return rd; }   // (c5c34c, Rhystic Lightning: "If they do, ~ deals 2 damage to the permanent or player": the target the paid-off damage had)   // Urza's Rage: "instead it deals 10 damage to that permanent or player"
  // T326 (Sundering Stroke): "…If at least seven red mana was spent to cast this spell, instead ~ deals 7 damage to each of those
  // permanents and/or players": the full amount to each target the divided damage before it chose
  if (/^instead\b/.test(own) && /^\s*to each of those (?:permanents and\/or players|creatures|targets|permanents)\.?$/.test(toW) && prev && prev.rd && prev.rd.form === 'deal' && prev.rd.to === 'aim') { rd.to = 'same'; return rd; }
  // T326: "…deals 7 damage to a creature an opponent controls chosen at random" (Cinderheart Giant): not a target; one of the
  // opponents' permanents of that type, picked by the game's rng as it resolves (none: no damage)
  if (/^\s*to an? (creature|planeswalker|permanent) an opponent controls chosen at random\.?$/.test(toW)) { rd.to = 'random_perm'; rd.randomPerm = RegExp.$1; return rd; }
  if (o.or_self || /\bto itself\b/.test(toW)) {   // (its own recipient: Self-Destruct's "to any other target and X damage to itself" is two)
    rd.to = 'self';
    if (/^target creature\b/.test(cl ? cl.subj : own)) rd.from = 'aim';
  } else if (/^\s*to each ([a-z ,]+?) target (player|opponent) controls$/.test(toW)) {
    // "…deals 2 damage to each attacking or blocking creature target player controls" (Brigid): that player's, chosen as a target
    const m = /^\s*to each ([a-z ,]+?) target (player|opponent) controls$/.exec(toW), tm = /\b(creature|planeswalker|permanent)s?$/.exec(m[1]);
    if (!tm) { rd.unread = 'to: ' + toW.trim().slice(0, 60); return rd; }
    const q = m[1].slice(0, tm.index).trim();
    rd.to = 'each'; rd.each = { perms: { types: tm[1] === 'permanent' ? [] : [tm[1]], all: true, text: q || undefined }, players: null, ofAim: m[2] === 'opponent' ? 'opps' : 'all' };
    rd.ownQual = true;   // (e3 Aggravate: the data's object words are this sentence's, read here: read/filter.js mark leaves them)
  } else if (rd.from === 'each_src' && /^\s*to its (?:controller|owner)$/.test(toW)) { rd.to = 'player'; rd.player = 'src_ctl'; }
  // e3 (Aura Barbs): "each Aura attached to a creature deals 2 damage to the creature it's attached to": each source to its own host
  // (effects.js perHost); the data's object words are this sentence's (rd.ownQual)
  else if (rd.from === 'each_src' && /^\s*to the creature it'?s attached to$/.test(toW)) { rd.to = 'host'; rd.each = null; rd.ownQual = true; }   // Rakdos Charm: each to its own controller
  // T344 (Wheel of Misfortune): "deals damage equal to the highest number to each player who chose that number": the highest
  // bidders of the secret bid just revealed (effects.js bidOp), the caster too
  // "…deals 2 damage to each player who doesn't have max speed" (Outpace Oblivion): every living player whose speed is under 4 (702.179)
  // T326 (Desolation): "…deals 2 damage to each player who sacrificed a Plains this way": each player whose sacrifice in the step
  // before it (effects.js ctx.sacrificedBy) was of that subtype
  else if (/\bto each player who sacrificed an? ([a-z]+) this way$/.test(toW.trim())) { rd.to = 'each'; rd.each = { perms: null, players: 'sac_sub', sub: /\bsacrificed an? ([a-z]+) this way$/.exec(toW.trim())[1] }; if (e.condition && /^(?:each player )?who sacrificed an? [a-z]+ this way$/i.test(String(e.condition.text || '').trim())) rd.condRead = true; }
  // T326 (Spiteful Repossession): "…deals damage to each opponent who controls more lands than you equal to the difference": each
  // such opponent, the amount its lands minus yours (effects.js 'land_diff', per player)
  else if (/\bto each opponent who controls more lands than you(?: equal to the difference)?$/.test(toW.trim()) && /^(?:equal to )?the difference$/.test(nf)) { rd.to = 'each'; rd.each = { perms: null, players: 'opps_more_lands' }; rd.amount = 'land_diff'; if (e.condition && /^(?:each opponent )?who controls more lands than you$/i.test(String(e.condition.text || '').trim())) rd.condRead = true; }
  // e3e415 (Disorder): "…deals 2 damage to each white creature and each player who controls a white creature": those creatures and
  // the players controlling one as it resolves (effects.js 'ctl_colour'; the data's second effect, "each player who controls …", is part of it)
  else if (/\bto each (white|blue|black|red|green) creature and each player who controls an? \1 creature$/.test(toW.trim())) { const cw = /\bto each (white|blue|black|red|green) creature/.exec(toW.trim())[1], C = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[cw]; rd.to = 'each'; rd.each = { perms: { types: ['creature'], colors: [C], all: true }, players: 'ctl_colour', colour: C }; }
  else if (/\bto each player who (?:doesn't|does not) have max speed$/.test(toW.trim())) { rd.to = 'each'; rd.each = { perms: null, players: 'not_max_speed' }; if (e.condition && /^each player who (?:doesn't|does not) have max speed$/i.test(String(e.condition.text || '').trim())) rd.condRead = true; }
  else if (/\bto each player who chose that number$/.test(toW.trim()) && /\bdeterm\w* the highest and lowest numbers\b/.test(at)) { rd.to = 'each'; rd.each = { perms: null, players: 'bid_high' }; rd.ownQual = true; }
  // c5c34c (Sorrow's Path): "it deals 2 damage to you and each creature you control" filed as two effects, the second "to you" with each
  // creature you control as its object: that one is the creatures (the first is you)
  else if (who === 'you' && o.all && types.length === 1 && types[0] === 'creature' && o.controller === 'you' && !String(e.text || '').trim() && /\bdamage to you and each creature you control\b/.test(at)) { rd.to = 'each'; rd.each = { perms: Object.assign({}, o, { all: undefined }), players: null }; }
  else if (who === 'you' || /^ ?(?:to )?you$|\bdamage to you\b/.test(toW) && !/\byou and\b|\bto you or\b/.test(toW)) rd.to = 'you';
  // (T47, Viseling / Iron Maiden: "at the beginning of each opponent's upkeep, … deals X damage to that player" is the event's
  // player, not each opponent, whatever the data's who says; as Sulfuric Vortex below)
  else if ((who === 'each_opponent' && !(ref === 'evt' && /^\s*to that player\b(?!\s+(?:and|or)\b)/.test(toW) && !/\bfor each (?:player|opponent)\b/.test(at))) || (/\bto each opponent\b|\band each opponent\b/.test(toW) && !o.all)) {
    // "…deals that much damage to each other opponent" (Kediss): every opponent but the one the event is about
    if (/\beach other opponent\b|\beach opponent other than (?:that player|that opponent|the defending player)\b/.test(toW)) { rd.to = 'each'; rd.each = { perms: null, players: 'opps_but_evt' }; }
    else if (/\beach opponent other than\b/.test(toW)) { rd.unread = 'each other opponent'; return rd; }
    else if (/\beach opponent who discarded their hand this way$/.test(toW.trim()) && !o.all) { rd.to = 'each'; rd.each = { perms: null, players: 'opps_discarded' }; if (e.condition && /^who discarded their hand this way$/i.test(String(e.condition.text || '').trim())) rd.condRead = true; }   // T16 (Snort)
    // T344: "deals 12 damage to each opponent who chose silence" (Prisoner's Dilemma, after its choice round: read/vote.js)
    else if (/\beach opponent who chose ([a-z][a-z' -]*?)$/.test(toW.trim()) && !o.all) { rd.to = 'each'; rd.each = { perms: null, players: 'opps_chose', opt: /\beach opponent who chose ([a-z][a-z' -]*?)$/.exec(toW.trim())[1] }; if (o.text && /^who chose [a-z][a-z' -]*$/i.test(String(o.text).trim())) rd.ownQual = true; }   // (the data's object words are this player qualifier)
    else rd.to = 'each', rd.each = { perms: o.all ? Object.assign({}, o, { all: undefined }) : null, players: 'opps' };
    // the object of the effect is the source ("Target creature you control deals damage … to each other creature and each opponent")
    const em = !o.all && rd.each.players === 'opps' && /\bto each (other )?(creature|planeswalker|permanent)\b/.exec(toW);
    if (em) { rd.each.perms = { types: em[2] === 'permanent' ? [] : [em[2]], all: true }; rd.each.other = !!em[1]; }
  } else if (who === 'each_player' && !(ref === 'evt' && /^\s*(?:deals damage )?to (?:that|the) player\b(?!\s+(?:and|or)\b)/.test(toW) && !/\bfor each (?:player|opponent)\b/.test(at))) {   // (Sulfuric Vortex: "each player's upkeep … to that player" is the event's player, not each)
    rd.to = 'each';
    rd.each = { perms: o.all && types.length ? Object.assign({}, o) : null, players: /\beach other player\b|\beach player other than you\b/.test(toW) ? 'others' : 'all' };
    // "…to each player and each other creature" (Exocrine): the permanents are in the words when the IR split them off
    const em = !rd.each.perms && /\band each (other )?(creature|planeswalker)\b/.exec(toW);
    if (em) { rd.each.perms = { types: [em[2]], all: true }; rd.each.other = !!em[1]; }
  } else if (o.all || /\bto each (?:other )?(?:creature|planeswalker|permanent|battle|[a-z ,-]+? creature)\b|\bto all\b/.test(toW) && !t.n_targets) {
    if (!types.length && !o.all) { rd.unread = 'each: ' + toW.slice(0, 60); return rd; }
    rd.to = 'each'; rd.each = { perms: Object.assign({}, o), players: null, other: !!o.other || /\beach other\b/.test(toW) };
    if (/\band each player\b/.test(toW) && who !== 'each_player') rd.each.players = 'all';
    else if (/\band each opponent\b/.test(toW)) rd.each.players = 'opps';
  } else if (randTgt) { rd.to = 'player'; rd.player = 'random_opp';   // T326 (Explosion of Riches)
  } else if (ref && !/\btarget\b/.test(toW.replace(/\bthat [a-z]+'?s controller\b/, ''))) {
    rd.to = 'player'; rd.player = ref;
    // T83: "to that player and each creature that player controls" (Cerebral Eruption): the creatures are part of the words, not read
    // c5: "... to that player and each creature that player controls" exactly: that player's creatures too (effects.js 'player' andCreatures)
    if (/\bto that player and each creature that player controls\s*$/.test(toW) && /^target_(?:opponent|player)$/.test(String((e.target && e.target.who) || ''))) rd.andCreatures = true;
    else if (/\band (?:each|all) [a-z ,'-]*?(?:creature|planeswalker|permanent)s?\b/.test(toW)) { rd.unread = 'and each … that player controls: ' + toW.trim().slice(0, 60); return rd; }
    // (or after "…to that creature" that is the aimed one: Kamahl's Sledge's threshold sentence, effects.js dmgPlayerRef follows it)
    if (ref === 'ctl') rd.player = prev && prev.rd && (prev.rd.to === 'aim' || (prev.rd.to === 'it' && prev.rd.it === 'aim' && prev.rd.after)) ? 'aim_ctl' : 'evt_ctl';
    // tw a210 game 27 (Greatbow Doyen: "Whenever an Archer you control deals damage to a creature, that Archer deals that much damage to
    // that creature's controller": Legolas dealt 20 to its own controller): with a dealer that is not "a creature", "that creature" is
    // the creature dealt the damage (the event's `to`), 'to_ctl'
    { const tm = rd.player === 'evt_ctl' && /\bto that creature'?s controller\b/.test(toW) && /^whenever (?:a|an|one or more) ([a-z ]+?) deals? (?:combat |noncombat )?damage to a creature\b/.exec(at.trim());
      if (tm && !/^(?:[a-z]+ )?creatures?\b/.test(tm[1])) rd.player = 'to_ctl'; }
  } else if (/^choose target\b/.test(bw || own) && e.target && e.target.n_targets && /\bto that (?:creature|permanent|planeswalker)\b/.test(toW)) {
    // "Choose target creature or planeswalker. … deals that much damage to that permanent" (Galvanic Discharge): its own target
    const kinds = aimKindsOf('target ' + (/^choose target ([a-z ]+?)(?:\.| you control| an opponent controls|$)/.exec(bw || own) || [, 'creature'])[1]) || { creature: true };
    rd.to = 'aim'; rd.aim = { player: null, creature: !!kinds.creature, planeswalker: !!kinds.planeswalker, battle: !!kinds.battle, n: 1, min: 1 };
    // the data's object narrows it as for any target ("Choose target attacking or blocking creature", Practiced Tactics)
    const f = Object.assign({}, o); delete f.types; delete f.text; const ot = lc(o.text || '').trim();
    if (ot && !/^(?:target )?(?:player or planeswalker|creature or planeswalker|creature or player|opponent or planeswalker|any target)$/.test(ot)) f.text = ot;
    if (Object.keys(f).length) rd.aim.filter = f;
  } else if (/^\s*to enchanted creature\b/.test(toW)) { rd.to = 'it'; rd.it = 'host'; }   // Tilonalli's Crown, Fatal Attraction
  // house5: "Whenever another source you control deals exactly 1 damage to a permanent or player, ~ deals 2 damage to that
  // permanent or player" (Ghyrson Starn): the one the event's damage was dealt to (damage-events.js: evt.to, else evt.victim),
  // never the event's object (for a "source deals damage" trigger that is the source)
  else if (/^\s*to that (?:permanent|creature|planeswalker) or player\b|^\s*to that player or (?:permanent|creature|planeswalker)\b/.test(toW) && !/\btargets?\b/.test(toW)
    && /\bdeals? [^,.]*\bdamage to (?:a|an|any|another|one or more) (?:permanent|creature|planeswalker|player)s?(?: or (?:permanent|creature|planeswalker|player)s?)?\b/.test(lc(String(hd || '')))) { rd.to = 'it'; rd.it = 'dealt'; }
  // c5 (Heretic's Punishment: "Choose any target, then mill three cards. This enchantment deals damage to that permanent or player …"):
  // the target the ability chose (announced with this effect)
  else if (/^\s*to that permanent or player\b/.test(toW) && /(?:^|:\s*)choose any target\b/.test(lc(String(a && a.text || '')))) { rd.to = 'aim'; rd.aim = { player: 'all', creature: true, planeswalker: true, battle: true, n: 1, min: 1 }; }
  else if (/\bto (?:it|that creature|that permanent|the creature|that planeswalker|that land|that artifact|that token|the token|this creature|them|those creatures)\b/.test(toW) && !/\btargets?\b/.test(toW)) {
    rd.to = 'it';
    rd.it = /\bto (?:it|that creature|the creature)\b/.test(toW) && prev && prev.rd && prev.rd.to === 'aim' ? 'aim' : 'evt';
    if (/\bto (?:them|those creatures)\b/.test(toW)) rd.it = 'last';
    // T326 (Earthbind): "When this Aura enters, if enchanted creature has flying, this Aura deals 2 damage to that creature": the host
    if (rd.it === 'evt' && /\bto that creature\b/.test(toW) && /^when this aura enters, if enchanted creature has [a-z ]+, this aura deals \w+ damage to that creature\b/.test(lc(a && a.text))) rd.it = 'host';
    if (rd.mayCtl && rd.it === 'evt' && /\bto it\b/.test(toW) && a && a.kind === 'activated' && (a.effects || []).filter(x => x && x.target && x.target.n_targets === 1).length === 1) rd.it = 'picked';   // (e2 Requiem Monolith: the ability's one target)
  } else if (/^\s*to each of those creatures$/.test(toW) && /^x target attacking creatures become blocked\. (?:~|[^.]+) deals 1 damage to each of those creatures\.?/.test(lc(String(a && a.text || '')).replace(/^cast this spell only during the declare blockers step\.\s*/, ''))) {
    rd.to = 'it'; rd.it = 'last';   // c5c34c (Choking Vines): the creatures the become-blocked before it touched (effects.js ctx.last)
  } else {
    // a target
    // a subtype the data already holds ("target Spirit creature", Nine-Ringed Bo: object.sub) is the filter's, not a kind
    const subW = /\b(?:removed|cleave)\b/.test(lc(o.text || '')) ? [] : (o.sub || []).map(x => lc(x));
    // c5 (Parasitic Grasp): "target [Human] creature" with Human the object's sub: the bracket cleave removes
    const kinds = aimKindsOf(subW.reduce((w, x) => w.replace(new RegExp('\\btarget ' + x + ' '), 'target ').replace(new RegExp('\\btarget ((?:attacking|blocking|tapped|untapped)(?: or (?:attacking|blocking))? )' + x + '$'), 'target $1creature'), toW.replace(/\btarget \[([a-z]+)\] /, (m0, w) => (o.sub || []).some(x => lc(x) === w) ? 'target ' : m0))) || (who === 'target_opponent' ? { player: 'opps' } : who === 'target_player' ? { player: 'all' } : null);
    if (kinds) {
      rd.to = 'aim';
      const aim = { player: kinds.player || null, creature: !!kinds.creature, planeswalker: !!kinds.planeswalker, battle: !!kinds.battle };
      if (kinds.permanent) { aim.creature = aim.planeswalker = aim.battle = true; }
      const f = Object.assign({}, o); delete f.types; delete f.text;
      if (Object.keys(f).length) aim.filter = f;
      // (the division is not a quality of the target: "divided as you choose among …" is read above)
      const ot = lc(o.text || '').replace(/\bdivided (?:as you choose|evenly)(?: among (?:them|those targets))?(?: instead)?\b/, '').replace(/;\s*any number of targets,?\s*damage\s*$/, '').trim();   // (Hail of Arrows: the data's count words after "attacking")
      if (ot && !/^(?:target )?(?:player or planeswalker|creature or planeswalker|creature or player|opponent or planeswalker|any target)$/.test(ot)) aim.filter = Object.assign({}, aim.filter || {}, { text: ot });
      // the data's own object types narrow "target creature" ("target creature with flying") but never widen the words
      Object.assign(aim, countOf(/\beach of them\b/.test(toW) && /\bchoose any target, then choose another target\b/.test(lc(e.text)) ? lc(e.text) : toW, t));   // Comet Storm: the targets are chosen in the sentence before
      if (/\banother target\b|\bother target\b|\ba third target\b/.test(toW)) aim.another = true;   // (T134: Cone of Flame's "a third target")
      // T326 (Mutiny: "Target creature an opponent controls deals damage equal to its power to another target creature that player
      // controls"): the data's two targets count the source's; this one is one, among the source's controller's (effects.js dmgAims srcCtl)
      if (rd.from === 'aim' && rd.fromAim && aim.another && ((t && t.n_targets === 2 && aim.n === 2) || aim.n === 1) && /^(?:[a-z' ]+ )?to another target creature that player controls$/.test(toW.trim())) {
        aim.n = 1; aim.min = 1; if (rd.fromAim.theirs) aim.srcCtl = true; }   // (e2: Breaking of the Fellowship's data counts this one alone: n 1)
      // c5c34c: "any target of an opponent's choice" (Karplusan Minotaur: an opponent you choose picks it, effects.js dmgAims chooser
      // 'opp'), "… of their choice" (Pandemonium: the chooser its source read, chooser 'evt_ctl'): who chooses, not a quality of the target
      { const cw = /(?:^| )of (an opponent'?s|their) choice$/.exec((aim.filter && aim.filter.text) || toW.trim());
        if (cw && (cw[1] !== 'their' || rd.chooser)) { if (cw[1] !== 'their') rd.chooser = 'opp'; if (aim.filter && aim.filter.text) { const r = aim.filter.text.replace(/(?:^| )of (?:an opponent'?s|their) choice$/, '').trim(); if (!r || r === 'any target') { delete aim.filter.text; if (!Object.keys(aim.filter).length) delete aim.filter; } else aim.filter.text = r; } } }
      rd.aim = aim;
    } else if (who === 'any' && !Object.keys(o).length && t.n_targets === 1 && !W.trim()) {
      rd.to = 'aim'; rd.aim = { player: 'all', creature: true, planeswalker: true, battle: true, n: 1, min: 1 };
    } else if (who === 'any' && types.length && t.n_targets && !W.trim()) {
      rd.to = 'aim'; const f = Object.assign({}, o); delete f.types;
      rd.aim = { player: null, creature: types.includes('creature'), planeswalker: types.includes('planeswalker'), battle: types.includes('battle'), n: t.n_targets, min: t.n_targets };
      if (types.includes('permanent')) rd.aim.creature = rd.aim.planeswalker = rd.aim.battle = true;
      if (Object.keys(f).length) rd.aim.filter = f;
    } else if (who === 'any' && t.n_targets && !W.trim() && !types.length && Object.keys(o).length === 1 && /^(?:player or planeswalker|creature or planeswalker|creature or player)$/.test(lc(o.text)) && aimKindsOf('target ' + lc(o.text))) {
      // T134: the second half of "2 damage to target creature and 2 damage to target player or planeswalker" (Cunning Strike,
      // Lunge), filed with no words of its own: the data's object names the kinds
      const k = aimKindsOf('target ' + lc(o.text));
      rd.to = 'aim'; rd.aim = { player: k.player || null, creature: !!k.creature, planeswalker: !!k.planeswalker, battle: !!k.battle, n: t.n_targets, min: t.n_targets };
    } else if ((who === 'target_opponent' || who === 'target_player') && !W.trim()) {
      rd.to = 'aim'; rd.aim = { player: who === 'target_opponent' ? 'opps' : 'all', creature: false, planeswalker: false, battle: false, n: 1, min: 1 };
    } else if (ref) { rd.to = 'player'; rd.player = ref === 'ctl' ? 'evt_ctl' : ref; }
    else if (who === 'controller') { rd.to = 'player'; rd.player = 'evt_ctl'; }
    else { rd.unread = 'to: ' + (toW.trim() || JSON.stringify(t)).slice(0, 70); return rd; }
  }

  // "…If the creature you control has trample, excess damage is dealt to that creature's controller instead"
  if (rd.to === 'aim' && rd.aim && rd.aim.creature && !rd.aim.player && /\bdeals damage equal to [^.]* to target creature\. if excess damage would be dealt to that creature this way, instead that damage is dealt to that creature'?s controller\b/.test(at)) rd.excess = 'controller';   // c5 (Megatron)
  // twin a5 (Grisly Sigil: "Choose target creature or planeswalker. If it was dealt noncombat damage this turn, ~ deals 3 damage to it
  // …. Otherwise, ~ deals 1 damage to it …", each branch's damage filed with the target): "it" is that chosen target, not an event's
  if (rd.to === 'it' && rd.it === 'evt' && (!a || a.kind !== 'triggered') && e.target && e.target.n_targets && /^choose target [a-z ]+?\. /.test(lc((a && a.text) || ''))) {
    const kinds = aimKindsOf('target ' + /^choose target ([a-z ]+?)\. /.exec(lc(a.text))[1]);
    if (kinds) { rd.to = 'aim'; delete rd.it; rd.aim = { player: null, creature: !!kinds.creature, planeswalker: !!kinds.planeswalker, battle: !!kinds.battle, n: 1, min: 1 }; }
  }
  if (/\bexcess damage is dealt to (?:that creature'?s|its) controller instead\b/.test(bw)) { rd.excess = 'controller'; if (/\bif the creature you control has trample\b/.test(bw)) rd.excessIf = 'trample'; }
  if (rd.from === 'aim_own' && rd.fromAim && o.controller === 'you' && rd.to === 'aim' && !rd.aim) delete rd.fromAim.filter;
  // t326 (Lightmine Field): "Whenever one or more creatures attack, ~ deals damage to each of those creatures …": the attacking creatures
  if (!rd.unread && rd.to === 'each' && rd.each && rd.each.perms && /^each of those creatures$/i.test(String(rd.each.perms.text || '').trim()) && /^whenever one or more creatures attack, /.test(at)) rd.each.perms = Object.assign({}, rd.each.perms, { text: 'attacking creatures' });
  // T326 (a silent misreading found, Shellshock): "For each opponent, choose up to one target creature that player controls. ~ deals
  // X damage to each of those creatures": the creatures chosen per opponent, not each opponent; no per-opponent damage targets yet
  // T326: read now: one target per opponent among that player's creatures, chosen as it goes on the stack (rd.to 'per_opp',
  // effects.js dealDamage)
  if (!rd.unread && rd.to === 'each' && rd.each && !rd.each.perms && /^for each opponent, choose up to one target creature that player controls\.[^.]*\bdeals [^.]*\bdamage to each of those creatures\b/.test(at)) { rd.to = 'per_opp'; rd.each = null; }
  // T326 (Mega Flare): the same filed under a repeat_for_each ("For each opponent, …"), the sub's own words "choose up to one target
  // creature that player controls. ~ deals … damage … to each of the chosen creatures" (read before as damage to target opponents)
  if (!rd.unread && rd.to === 'aim' && /^choose up to one target creature that player controls\. [^.]*\bdeals [^.]*\bdamage\b[^.]* to each of the chosen creatures\.?$/.test(lc(e.text || '').trim()) && /(?:^|[.\n] ?)for each opponent, choose up to one target creature that player controls\./.test(lc(at))) { rd.to = 'per_opp'; delete rd.aim; }
  else if (!rd.unread && rd.to === 'each' && rd.each && !rd.each.perms && /^for each opponent, choose up to one target [a-z ]+ that player controls\.[^.]*\bdeals [^.]*\bdamage to each of those\b/.test(at)) { rd.unread = 'per-opponent targets: ' + at.slice(0, 120); return rd; }
  // T326: "target enchantment deals damage … to its controller" (Enchanter's Bane): "its" is the target dealing it, so the player is
  // that permanent's controller (the dealing loop: aim_ctl), not the trigger's event's
  if (rd.from === 'aim' && rd.to === 'player' && rd.player === 'evt_ctl' && /^target [a-z ]+ deals [^.]*?damage [^.]*?\bto its controller\b/.test(own)) rd.player = 'aim_ctl';
  // a621 game 91 (Dong Zhou, the Tyrant: "target creature an opponent controls deals damage equal to its power to that player"): the
  // target creature deals it, to the opponent who controls it (aim_ctl), not to the trigger's event player (Dong Zhou's controller)
  if (rd.to === 'player' && rd.player === 'evt' && /^target creature an opponent controls deals damage equal to its power to that player\.?$/.test(own.trim())) { rd.from = 'aim'; rd.player = 'aim_ctl'; }
  // e3e415 (Orcish Mine): "destroy enchanted land and this Aura deals 2 damage to that land's controller": the destroyed host's controller
  // (effects.js host_ctl: the Aura's host, or the host it last had)
  // e3e415 (Liquid Fire: "deals X damage to target creature and 5 minus X damage to that creature's controller"): the second part, the
  // data's who 'controller', is the aimed creature's controller (aim_ctl), not the creature again
  if (rd.to === 'aim' && who === 'controller' && /^to that creature'?s controller$/.test(own.trim()) && prev && prev.op === 'damage' && prev.rd && prev.rd.to === 'aim') { rd.to = 'player'; rd.player = 'aim_ctl'; delete rd.aim; }
  { const m = rd.to === 'player' && rd.player === 'evt_ctl' && /\bdestroy enchanted (land|creature|artifact|permanent) and this aura deals \d+ damage to that (\w+)'s controller\.?$/.exec(at); if (m && m[1] === m[2]) rd.player = 'host_ctl'; }
  // T326: "… deals 5 damage to target opponent unless that player sacrifices a creature of their choice" (Demanding Dragon), "…
  // target enchantment deals damage equal to its mana value to its controller unless that player sacrifices it" (Enchanter's
  // Bane): the damaged player's way out, theirs to choose (Table#punishInstead); the data's own sacrifice effect for the same
  // words is this one's (parse: rdBy 'damage')
  { const pu = /\bdamage [^.]*?\bto (?:target opponent|target player|its controller|that player)\b[^.]*? unless that player sacrifices (a creature of their choice|it)\.?$/.exec(at.replace(/\.\s*$/, ''));
    if (pu && !rd.unread && ((rd.to === 'aim' && rd.aim && !rd.aim.creature && !rd.aim.planeswalker && !rd.aim.battle) || (rd.to === 'player' && rd.player === 'aim_ctl')))
      rd.unlessEither = { sac: { n: 1, what: pu[1] === 'it' ? 'it' : 'creature', other: false }, discard: 0, dmg: true }; }
  // e3e415 (Unforge): "Destroy target Equipment. If that Equipment was attached to a creature, ~ deals 2 damage to that creature.": the
  // creature it was attached to (effects.js damage it 'left_host')
  if (rd.to === 'it' && rd.it === 'evt' && a && a.kind !== 'triggered' && /^destroy target equipment\. if that equipment was attached to a creature, [^.]+ deals \d+ damage to that creature\.?$/.test(at.trim())) rd.it = 'left_host';
  // House playtest 23 Dec (A12): one sentence the data filed as two damage effects, the players named in both.
  //  "deals 1 damage to each opponent" + "and each creature and planeswalker they control" (End the Festivities): the second
  //  half is those players' permanents only, the players were dealt theirs by the first (they took it twice)
  //  "deals 2 damage to each creature and each player." filed twice with the same words (Volcanic Fallout), once with the
  //  creatures and once with the players: the first reads the whole sentence, the second repeats its players
  if (!rd.unread && rd.to === 'each' && rd.each && rd.each.players && prev && prev.op === 'damage' && prev.rd && !prev.rd.unread && prev.rd.to === 'each' && prev.rd.each && prev.rd.each.players === rd.each.players && (rd.each.players === 'opps' || rd.each.players === 'all')) {
    const mine = lc(e.text).trim(), theirs = lc(prev.text).trim();
    if (rd.each.perms && !prev.rd.each.perms && (!mine || /^and each [a-z ,]+? (?:they control|that player controls|your opponents control)\.?$/.test(mine)) && (e.target && e.target.who) === (prev.target && prev.target.who)) rd.each = Object.assign({}, rd.each, { players: null, perms: Object.assign({}, rd.each.perms, rd.each.players === 'opps' ? { controller: 'opp' } : {}) });
    else if (!rd.each.perms && prev.rd.each.perms && mine && (mine === theirs || (at.match(/\beach (?:player|opponent)\b/g) || []).length === 1 && /\band each (?:player|opponent)\b/.test(at) && /\bdeals? (?:\d+|x) damage to each (?:player|opponent)\.?$/.test(mine))) rd.each = { perms: null, players: null, said: true };   // (Plague Spitter: "it deals 1 damage to each creature" + "it deals 1 damage to each player", the first already read with the players)
  }
  //  "deals 3 damage to that player and 1 damage to each creature they control" after "Choose target opponent" (The Fall of
  //  Kroog), the creatures filed as every opponent's: that player's only (as Chandra's Flame Wave's "that player controls")
  if (!rd.unread && rd.to === 'each' && rd.each && rd.each.perms && !rd.each.players && rd.each.perms.controller === 'opp' && !rd.each.perms.text && /^target_(?:opponent|player)$/.test(String(who || '')) && prev && prev.op === 'damage' && prev.rd && prev.rd.to === 'player'
    && /\bdamage to that player and (?:\d+|x) damage to each creature (?:they control|that player controls)\b/.test(at)) rd.each = Object.assign({}, rd.each, { perms: Object.assign({}, rd.each.perms, { controller: undefined, all: true, text: 'each creature that player controls', thatCtl: 'all' }) });
  return rd;
}

module.exports = { VOTES_OPP_DMG, DIE_EXILE, dieExileNext, isDieExile, parse, read, clauses, body, sourceOf, playerRef, aimKindsOf, countOf };

