'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// Reader for the part destroy (P13, 9 Dec): every wording decision about a destroy effect is made here, once, when the card
// is loaded. The handler (effects.js OPS.destroy, removal() for a destroy, and the destroy cases of runList) reads only the
// fields written under `e.rd`:
//
//   key      the words it was read from (an effect copied with other words is read again)
//   words    the clause it was read from (its own text, or the ability's clause when the data gave it none or only a rider)
//   form     'permanent'    permanents on the battlefield: a target, "each" / "all" of a kind, this permanent, or the event's
//                           object ("destroy that creature" / "destroy it"); removal() picks them
//            'later'        the event's object, destroyed later (603.7, a delayed trigger about that object only, 400.7): `when`
//                           'combat' (at end of combat) | 'end' (at the beginning of the next end step)
//            'rest'         "Each player chooses a creature they control. Destroy the rest." (each player keeps one)
//            'except_chosen' "Destroy all creatures except creatures chosen this way" (the choose before it set ctx.spared)
//            'power_floor'  "Destroy each creature with power greater than target creature's power" (Fell the Mighty)
//            'granter'      the permanent granting this ability (the data's "the granting Aura"; effects.js ctx.rec.granter)
//            'by'           another part's code does this clause (`by`: 'umbra' = totem armor's own replacement, Game#umbraSave)
//            'unread'       not understood: the handler records a gap and does nothing
//   may      the controller chooses on resolution whether to destroy ("you may destroy")
//   upTo     "up to N" / "any number of": the chooser may pick fewer, or none
//   n        how many targets the words give (the data's n_targets wins)
//   xTargets "destroy X target …": X targets
//   noRegen  "It / They can't be regenerated." (701.19c): the destruction ignores regeneration shields
//   regenNext the rider is a separate effect right after this one (the handler skips it once it has read it here)
//   anaphor  'that' | 'it': the effect names the trigger's object rather than a filter
//   targets  the ability's words say "target" (an anaphor in a targeting ability is the target, not the event's object)
//   theirs   only what an opponent controls ("an opponent controls", "you don't control")
//   youOwn   "… you own"
//   thatPlayer "that player destroys …" (removal()'s shared reading with exile)
//   unread   the words when they are not understood

const lc = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = w => (w == null ? null : /^\d+$/.test(w) ? +w : NUM[w] != null ? NUM[w] : null);
let SUBS = null;
const subs = () => SUBS || (SUBS = new Set(require('../subtypes.json')));

// "It can't be regenerated." after a destroy (701.19c), its own sentence or part of the destroy's.
const NO_REGEN = /\b(?:it|they|that creature|those creatures|the destroyed creatures?|that permanent|those permanents) can'?t be regenerated\b/;
const RIDER_ONLY = /^(?:it|they|that creature|those creatures|the destroyed creatures?|that permanent|those permanents) can'?t be regenerated\.?$/;

// The clauses of an ability's text that destroy something.
function clausesOf(at) {
  const body = lc(at).replace(/\([^)]*\)/g, '');
  const sents = body.split(/(?<=\.)\s+|\s*•\s*|\n/).map(s => s.trim()).filter(Boolean);
  const out = [];
  for (let i = 0; i < sents.length; i++) {
    let s = sents[i];
    if (!/\bdestroy\b/.test(s)) continue;
    s = s.replace(/^[^:"]*:\s+(?=.*\bdestroy\b)/, '')                                     // an activation cost / loyalty cost
      .replace(/^[ivx]+(?:, [ivx]+)* — /, '').replace(MN.HEAD, MN.cut)                   // a chapter number / an ability word
      // T265: a delayed trigger the ability makes ("until your next turn, whenever a creature becomes tapped, destroy it": Don't
      // Move; "when this creature enters, until end of turn, whenever …, destroy it": Green Dragon): its effect is the clause
      .replace(/^(?:when(?:ever)?\b[^,]*, )?until (?:end of turn|your next turn), whenever [^,]*, (?=(?:you may )?destroy\b)/, '')
      .replace(/^(?:when|whenever|at the beginning of|at end of)\b[^,]*, (?:if [^,]*, )?(?=(?:you may |then )?(?:destroy|each|target|choose)\b)/, '')
      .trim();
    s = s.replace(/^whenever [^,]*, remove all [a-z+\/-]+ counters from it and (?=destroy it\.?$)/, '');   // T326 (Bomb Squad): the remove is its own effect
    if (sents[i + 1] && RIDER_ONLY.test(sents[i + 1])) s += ' ' + sents[i + 1];
    // trip3 (Genesis of the Daleks): "… faces a villainous choice — Destroy all Daleks and <more>, or destroy all non-Daleks": each
    // option's destroy is a clause of its own (the words after "and <another player's action>" are that effect's)
    { const vm = /\bfaces a villainous choice — (.+)$/.exec(sents[i]);
      if (vm) { for (const o of vm[1].replace(/\.$/, '').split(/, or /)) { const d = o.replace(/ and (?=(?:each|you|that player|target)\b).*$/, '').trim(); if (/^destroy\b/.test(d)) out.push(d); } continue; } }
    out.push(s);
  }
  return out;
}

function listOf(effs, out) {
  for (const e of effs || []) {
    if (!e || typeof e !== 'object') continue;
    out.push(e);
    listOf(e.sub, out); listOf([].concat(e.then || []), out); listOf([].concat(e.else || []), out);
    if (e.modes && e.modes.options) for (const o of e.modes.options) listOf([].concat(o), out);
  }
  return out;
}

// What filter.js cannot read in a target's free text (filter.js interpretText leaves words it does not know; those that
// are not subtypes make F.matches skip). The reader marks such a filter unread instead of letting it fail at the table.
function qualifierUnread(f) {
  return require('./filter').qualifierUnread(f);   // P34: one reader for qualifiers
}

// Words in a destroy clause this reader has no field for: anything here makes the effect unread.
const ODD = [
  /\bat random\b/, /\bwith the (?:least|greatest|highest|lowest)\b/, /\bwith the same name\b/, /\bchosen (?:quality|color|type|name|player)\b/,
  /\bthe chosen\b/, /\bblocked or (?:were|was) blocked by\b/, /\bblocking or blocked by\b/, /\bunless\b/, /\bfor each\b/,
  /\bwhere x is\b/, /\bequal to\b/, /\bif (?:it|that creature|that permanent) didn'?t\b/, /\bcounters? on (?:it|this)\b/,
  /\bcreated with\b/, /\bexcept\b/, /\bdestroy all but\b/, /\bthe rest\b/, /\bcreatures? (?:it|this creature) (?:blocked|is blocking)\b/,
  /\bor all\b/, /\bat this turn'?s next end of combat\b/, /\bthat isn'?t\b/, /\bthat aren'?t\b/, /\bshares?\b/, /\bthe most\b/, /\bvoted\b/, /\bguessed\b/,
];

// A noun of "chooses three nonland permanents" / "destroy all other permanents" → a filter F.matches reads.
function nounFilter(n) {
  const w = lc(n).replace(/\bthey control\b/, '').trim().replace(/ies$/, 'y').replace(/s$/, '');
  const T = { creature: 'creature', land: 'land', permanent: 'permanent', artifact: 'artifact', enchantment: 'enchantment', planeswalker: 'planeswalker' };
  if (T[w]) return { types: [T[w]] };
  const m = /^non(land|creature|artifact) (permanent|creature)$/.exec(w);
  if (m) return { types: [m[2]], text: 'non' + m[1] };
  // e2 (Deadly Vanity): "creature or planeswalker", "creatures and planeswalkers": either card type (filter.js types: any of them)
  const two = /^([a-z]+?)(?:ies|s)? (?:or|and) ([a-z]+)$/.exec(w);
  if (two) { const a = T[two[1]], b = T[two[2]];
    if (a && b && a !== 'permanent' && b !== 'permanent' && a !== b) return { types: [a, b] }; }
  return null;
}

const PILE_DESTROY = /\bseparate all creatures target player controls into two piles\. destroy all creatures in the pile of that player'?s choice\b/;
const BEND = /^each player separates all nontoken lands they control into two piles\. for each player, one of their piles is chosen by one of their opponents of their choice\. destroy all lands in the chosen piles$/;
const BEND_ALL = /^each player separates all nontoken lands they control into two piles\. for each player, one of their piles is chosen by one of their opponents of their choice\. destroy all lands in the chosen piles\. tap all lands in the other piles\.?$/;
function read(e, a, def, cl) {
  if (!e || e.op !== 'destroy') return null;
  const own = lc(e.text).replace(/\.$/, '');
  const at = lc(a && a.text);
  if (/^return to your hand all enchantments you both own and control, all auras you own attached to permanents you control, and all auras you own attached to attacking creatures your opponents control\. then destroy all other enchantments you control, all other auras attached to permanents you control, and all other auras attached to attacking creatures your opponents control\.?$/.test(at.trim())) { e.rd = { form: 'none', by: 'remove_ench' }; return e.rd; }   // c5c34c (Remove Enchantments: effects.js bounce 'remove_ench' destroys them)
  // T326: "Destroy all creatures target opponent controls" (Angrath, Minotaur Pirate's −11): the data filed one target creature
  // of an opponent's; the words are Overwhelming Forces' (target opponent, all of their creatures: P13c tpWhose below)
  { const t0 = e.target, o0 = t0 && t0.object;
    if (t0 && o0 && t0.who === 'any' && !o0.all && o0.controller === 'opp' && /^destroy all creatures target opponent controls$/.test(own) && lc(o0.text).replace(/\.$/, '') === 'all creatures target opponent controls')
      e.target = { who: 'target_opponent', object: { types: ['creature'], controller: 'opp', all: true }, n_targets: 1 }; }
  const f = (e.target && e.target.object) || {};
  const key = own + '|' + at.length + '|' + ((e.target && e.target.who) || '') + '|' + (f.text || '') + '|' + String((e.condition && e.condition.text) || '').length;
  if (e.rd && (e.rd.key === key || (e.rd.form && (!own || e.rd.own === own)))) return e.rd;   // a copy of a read effect keeps its reading
  if (cl === undefined && a && Array.isArray(a.effects) && listOf(a.effects, []).includes(e)) {
    walkAbility(a, def);
    if (e.rd && e.rd.key === key) return e.rd;
  }
  // its own words, unless they are only the rider (the data folded "Destroy target creature. It can't be regenerated." into
  // the rider's words) or name no destruction at all
  const ownDestroys = /\bdestroy/.test(own);
  // c5c34c (The Tabernacle at Pendrell Vale): 'All creatures have "At the beginning of your upkeep, destroy this creature unless
  // you pay {1}."': the data gave the granted destroy no words and the clause is the grant's; the quoted ability's, after its lead
  { const gq = !ownDestroys && /^[a-z ]+ have "at the beginning of your upkeep, (destroy this creature) unless you pay (?:\{\d+\})+\.?"$/.exec(lc(cl || at)); if (gq && /^unless you pay /.test(lc(e.condition && e.condition.text))) cl = gq[1]; }   // (the payment: the effect's condition, effects.js runList0)
  // e3 (Musician): '… If it doesn't have "At the beginning of your upkeep, destroy this creature unless you pay {1} for each music counter
  // on it," it gains that ability.': the granted destroy's words, the payment its condition (effects.js runList0 "for each")
  { const mq = !ownDestroys && /\bif it doesn'?t have "at the beginning of your upkeep, (destroy this creature) unless you pay (?:\{\d+\})+ for each [a-z]+ counter on it,?" it gains that ability\.?$/.exec(lc(at)); if (mq && /^unless you pay /.test(lc(e.condition && e.condition.text))) cl = mq[1]; }
  // t326 (Cosmic Horror): "At the beginning of your upkeep, destroy this creature unless you pay {3}{B}{B}{B}": the payment is the effect's
  // condition (effects.js runList0 pays it); the destroy is the words before it
  // c5c34c (Psychic Allergy): "… destroy this enchantment unless you sacrifice two Islands": the sacrifice is the effect's condition
  // (effects.js runList unlessPick), the destroy the permanent itself
  { const uq = !ownDestroys && /^(destroy this (?:creature|enchantment|artifact|permanent)) unless you sacrifice (?:an?|one|two|three) [a-z]+$/.exec(lc(cl || '').trim().replace(/\.$/, '')); if (uq && e.condition && require('./branch').unlessPick(e.condition.text)) cl = uq[1]; }
  { const sq = !ownDestroys && /^(destroy this creature) unless you pay (?:\{[^}]+\})+$/.exec(lc(cl || '').trim().replace(/\.$/, '')); if (sq && /^unless you pay /.test(lc(e.condition && e.condition.text))) cl = sq[1]; }
  /* c5c34c (Tornado): "Destroy target permanent and put a velocity counter on this enchantment": the counter is the data's put_counter beside it */
  { const pq = !ownDestroys && /^(destroy target [a-z ]+?) and put an? ([a-z]+) counter on this (?:enchantment|creature|artifact|permanent)$/.exec(lc(cl || '').trim().replace(/\.$/, ''));
    if (pq && ((a && a.effects) || []).some(x => x && x !== e && x.op === 'put_counter' && x.counter_kind === pq[2] && x.target && x.target.object && x.target.object.or_self)) cl = pq[1]; }
  /* c5c34c (Simic Basilisk): '… target creature with a +1/+1 counter on it gains "Whenever this creature deals combat damage to a creature,
     destroy that creature at end of combat."': the granted destroy has no words of its own; the quoted ability's (classify reads them) */
  { const gc = !ownDestroys && /\bgains "whenever this creature deals combat damage to a creature, (destroy that creature at end of combat)\.?"$/.exec(lc(cl || '').trim().replace(/\.$/, '')); if (gc) cl = gc[1]; }
  const words = (ownDestroys ? own : lc(cl || own)).replace(/\.$/, '');
  const rd = { key, own, words, form: null };
  e.rd = rd;
  // trip3 (Black Hole): "and up to X other target creatures, where X is the number of Attractions you've visited this turn": no
  // player has an Attraction (read/attraction.js), X is 0: no other target (effects.js 'none')
  // trip3 (Merieke Ri Berit): "When ~ leaves the battlefield or becomes untapped, destroy that creature. It can't be regenerated." beside
  // "{T}: Gain control of target creature for as long as you control ~": that creature is the one this source took (effects.js rd.took)
  if (/^destroy that creature(?:\. it can'?t be regenerated)?$/.test(words) && a && a.kind === 'triggered' && /^when ~ leaves the battlefield or becomes untapped, destroy that creature\./.test(lc(a.text).split(lc(def && def.name || '\u0000')).join('~'))
    && (def && (def.activated || []).some(r => r && r.a && /\bgain control of target creature for as long as you control (?:~|[a-z' ,-]+)\.?$/i.test(String(r.a.text || '').split(':').slice(1).join(':').trim())))) { rd.form = 'permanent'; rd.took = true; rd.noRegen = /can'?t be regenerated/.test(words) || /it can'?t be regenerated/.test(lc(a.text)); rd.regenNext = true; rd.targets = false; return rd; }
  if (/^and up to x other target [a-z ]+?, where x is the number of attractions you'?ve visited this turn$/.test(words)) { rd.form = 'none'; rd.attraction = true; return rd; }
  classify(e, rd, words, at, def, a, own);
  return rd;
}

function classify(e, rd, w0, at, def, a, own) {
  let w = w0;
  const f = (e.target && e.target.object) || {}, who = (e.target && e.target.who) || null;
  // e3e415 (Giant Albatross): "for each creature that dealt damage to this creature this turn, destroy that creature unless its controller
  // pays 2 life. A creature destroyed this way can't be regenerated.": each creature the dead source was dealt damage by this turn
  // (Game hurtBy, as filter.js "that dealt damage to it this turn"), each spared if its controller pays the life (effects.js removal
  // 'dealt_dead', unlessLife)
  { const dm = /^(?:if you do, )?for each creature that dealt damage to this creature this turn, destroy that creature unless its controller pays (\d+) life$/.exec(w);
    if (dm) { rd.form = 'dealt_dead'; rd.unlessLife = +dm[1]; rd.condRead = true; rd.noRegen = /\ba creature destroyed this way can'?t be regenerated\b/.test(lc(at || '')); return rd; } }
  // T326: "Destroy all lands or all creatures. Creatures destroyed this way can't be regenerated." (Catastrophe) filed as two
  // modes, each "all" of one type: the mode is the half of the sentence that names its type; the rider is the creatures' mode's
  { const om = /^destroy all ([a-z]+)s or all ([a-z]+)s\. ([a-z]+)s destroyed this way can'?t be regenerated\.?$/.exec(lc(String((a && a.text) || '')).trim());
    const ty = f.all && !f.controller && !f.text && (f.types || []).length === 1 ? f.types[0] : null;
    if (om && ty && (ty === om[1] || ty === om[2]) && (w === 'destroy all ' + om[1] + 's or all ' + om[2] + 's' || /^[a-z]+s destroyed this way can'?t be regenerated$/.test(w))) w = 'destroy all ' + ty + 's' + (ty === om[3] ? ". they can't be regenerated" : ''); }
  // T326 (Essence Filter): "Destroy all enchantments or all nonwhite enchantments." filed as two modes; the first ("all") holds the
  // whole sentence as its words: it is "destroy all enchantments" (the second mode reads its own "nonwhite" filter)
  { const em = /^destroy all ([a-z]+)s or all non(?:white|blue|black|red|green) \1s\.?$/.exec(lc(String((a && a.text) || '')).trim());
    if (em && f.all && !f.text && (f.types || []).length === 1 && f.types[0] === em[1] && w === lc(String(a.text)).trim().replace(/\.$/, '')) w = 'destroy all ' + em[1] + 's'; }
  // c5c34c (The Parting of the Ways III): "for each opponent, destroy up to one target artifact that player controls": up to one target
  // among each opponent's permanents, each its own choice (rd.eachOpp; effects.js removeTargets)
  if (/^for each opponent, destroy up to one target [a-z ,-]+? that player controls$/.test(w) && who === 'each_opponent' && (e.target.n_targets === 1 || (!e.target.n_targets && e.n && e.n.value === 1)) && e.target.up_to) { w = w.replace(/^for each opponent, /, ''); rd.eachOpp = true; }
  // house B9 (Sylvan Primordial): "for each opponent, destroy target noncreature permanent that player controls": one target among
  // each opponent's permanents (not optional); the data keeps the per-opponent words in the filter ("noncreature; for each opponent,
  // one that player controls"), so the kind is read here (rd.eachOppText)
  { const sp = /^for each opponent, destroy target ((?:non)?[a-z]+(?: [a-z]+)*?) that player controls$/.exec(w);
    if (sp && e.target && !e.target.up_to && f.controller === 'opp' && /\bfor each opponent\b/.test(lc(f.text))) { const kind = sp[1].replace(/\s*permanent$/, '').trim(); w = 'destroy target ' + sp[1]; rd.eachOpp = true; rd.eachOppText = kind || null; rd.eachOppMust = true; } }
  const cond = lc(e.condition && e.condition.text);
  const set = (form, extra) => { rd.form = form; Object.assign(rd, extra || {}); return rd; };
  // c5c34c (Root Greevil): "Destroy all enchantments of the color of your choice.": the color chosen as it resolves (effects.js destroy
  // 'color_choice', as Wash Out's bounce)
  if (/^destroy all enchantments of the colou?r of your choice$/.test(w) && f && f.all && /^of the colou?r of your choice$/.test(lc(f.text))) return set('color_choice', { types: ['enchantment'] });
  // c5c34c (Eye of Singularity): "Whenever a permanent other than a basic land enters, destroy all other permanents with that name.": the
  // entering permanent's name, every other permanent that has it (effects.js destroy 'evt_name_others')
  if (/^destroy all other permanents with that name(?:\. they can'?t be regenerated)?$/.test(w) && a && a.trigger && a.trigger.event === 'etb') return set('evt_name_others', { noRegen: /can'?t be regenerated/.test(w) || !!rd.noRegen });
  // T326 (Strip Bare): "Destroy all Auras and Equipment attached to target creature.": the creature is the target; every Aura and
  // Equipment attached to it as it resolves is destroyed (effects.js destroy attached_to_target)
  if (/^destroy all auras and equipment attached to target creature$/.test(w)) return set('attached_to_target', { subs: ['aura', 'equipment'] });
  // e3e415 (Street Sweeper): "destroy all Auras attached to target land": the land is the target; every Aura on it
  if (/^destroy all auras attached to target land$/.test(w)) return set('attached_to_target', { subs: ['aura'], onLand: true });
  // T326 (Wei Assassins): "target opponent chooses a creature they control. Destroy that creature.": an edict that destroys, the
  // opponent targeted, the creature theirs to choose (effects.js destroy opp_chooses, as gain_control's)
  if (w === 'destroy that creature' && who === 'target_opponent' && lc(f.text) === 'target opponent chooses a creature they control' && /(?:^|, )target opponent chooses a creature they control\. destroy that creature\.?$/.test(lc(String((a && a.text) || '')).trim())) return set('opp_chooses', { noun: 'creature' });
  // T326 (Glyph of Reincarnation): "Destroy all creatures that were blocked by target Wall this turn. They can't be regenerated. For
  // each creature that died this way, put a creature card from the graveyard of the player who controlled that creature … onto the
  // battlefield under its owner's control.": the Wall is the target; this destroy does the returns too (effects.js destroy
  // wall_blocked_all; read/reanimate.js by 'destroy')
  if (/^destroy all creatures that were blocked by target wall this turn\. they can'?t be regenerated$/.test(w)) return set('wall_blocked_all', { noRegen: true });
  // T326 (Grenzo's Rebuttal): "Starting with you, each player chooses an artifact, a creature, and a land from among the permanents
  // controlled by the player to their left. Destroy each permanent chosen this way.": no target, each seat's picks from the next seat
  // (effects.js destroy left_pick)
  if (w === 'starting with you, each player chooses an artifact, a creature, and a land from among the permanents controlled by the player to their left. destroy each permanent chosen this way') return set('left_pick', { kinds: ['artifact', 'creature', 'land'], targeted: false });
  // c5 (Aggression): "… destroy that creature if it didn't attack this turn." with the trigger's own condition saying so (read/branch.js
  // it_attacked): the trailing words are that condition's
  // c5c34c (Voodoo Doll): "destroy this artifact and it deals damage to you equal to the number of pin counters on it": the damage is the
  // ability's own damage record (read/damage.js), this is the destroy
  if (/^destroy this artifact and it deals damage to you equal to the number of [a-z]+ counters on it$/.test(w) && a && listOf(a.effects, []).some(x => x && x !== e && x.op === 'damage')) w = 'destroy this artifact';
  if (/ if it didn'?t attack this turn$/.test(w) && a && a.trigger && a.trigger.condition && /^if it didn'?t attack this turn$/i.test(String(a.trigger.condition.text || '').trim())) w = w.replace(/ if it didn'?t attack this turn$/, '');
  // T326 (Arcum's Whistle): "… if they don't pay, the creature attacks this turn if able, and at the beginning of the next end step, destroy it if
  // it didn't attack this turn": the branch's destroy, Nettling Imp's (the attack requirement is the restriction filed beside it)
  if (w === "if they don't pay, the creature attacks this turn if able, and at the beginning of the next end step, destroy it if it didn't attack this turn" && /\{3\}, \{t\}: choose target non-wall creature the active player has controlled continuously since the beginning of the turn\. that player may pay \{x\}, where x is that creature'?s mana value\. if they don'?t pay, the creature attacks this turn if able, and at the beginning of the next end step, destroy it if it didn'?t attack this turn\./.test(at)) return set('later', { when: 'end', of: 'target', ifNotAttacked: true, condRead: true });
  // c5 (Nettling Imp): "Destroy it at the beginning of the next end step if it didn't attack this turn.": the target the choice before
  // it named, destroyed then unless it attacked this turn (effects.js 'later' ifNotAttacked)
  if (/^destroy (?:it|that creature) at the beginning of the next end step if it didn'?t attack this turn$/.test(w) && /\bchoose target [^.]*creature\b[^.]*\. that creature attacks this turn if able\./.test(at)) return set('later', { when: 'end', of: 'target', ifNotAttacked: true, condRead: true });
  // e2 (Crooked Scales): the flip's own wordless "If you win the flip" destroy is the sentence that says so, not the last one
  if (!own && cond === 'if you win the flip' && who === 'any' && f.controller === 'opp' && /\bflip a coin\. if you win the flip, destroy target creature an opponent controls\. if you lose the flip, destroy target creature you control unless you pay (?:\{\d+\})+ and repeat this process\.?$/.test(at || '')) { w = 'destroy target creature an opponent controls'; rd.words = w; }
  // e2 (Crooked Scales): "If you lose the flip, destroy target creature you control unless you pay {3} and repeat this process.":
  // the target is chosen with the ability's other one; paying flips again (effects.js destroy repeatPay: a win runs the flip's
  // own "If you win the flip" destroy, a loss asks again)
  { const rm = /^destroy target creature you control unless you pay ((?:\{\d+\})+) and repeat this process$/.exec(w);
    if (rm && who === 'you' && /\bflip a coin\. if you win the flip, destroy target creature an opponent controls\. if you lose the flip, /.test(at || '') && (a && (a.effects || []).some(x => x && x.op === 'flip_coin')))
      return set('permanent', { repeatPay: rm[1].toUpperCase(), may: false, upTo: false, noRegen: false, youOwn: false, theirs: false, targeted: true }); }
  // T326: a granted ability naming the permanent that grants it ("Enchanted creature … has '{T}: … destroy Heliod's
  // Punishment.'", the data's target "the granting Aura"): that permanent (Game#grantedAbilities rec.granter)
  if (/^the granting (?:aura|equipment|permanent)$/.test(lc(f.text)) && def && def.name && w.replace(/[."]+$/, '').replace(/^(?:then )?/, '').replace(e.condition && e.condition.text ? lc(e.condition.text) + ', ' : '\u0000', '') === 'destroy ' + lc(def.name)) return set('granter');
  // e3e415 (Shriveling Rot): "Until end of turn, whenever a creature is dealt damage, destroy it.": a delayed trigger for the turn
  // (effects.js destroy 'eot_dealt': Game#_damageTriggers untilEotWhen fire), each creature dealt damage destroyed as it triggers
  if (/^until end of turn, whenever a creature is dealt damage, destroy it\.?$/.test(w)) return set('eot_dealt', { targets: false });
  const unread = why => { rd.unread = why || w || '(no words)'; return set('unread'); };
  rd.may = /^(?:then )?you may (?:\w+ )?destroy\b/.test(w) || /^(?:then )?you may destroy\b/.test(own);
  rd.upTo = !!(e.target && e.target.up_to) || /\bup to (?:\w+|x) (?:other )?target\b|\bany number of (?:other )?target\b/.test(w);
  rd.noRegen = !!e.noRegenCard || NO_REGEN.test(w) || RIDER_ONLY.test(own) || /;? ?(?:it|they|that creature)? ?can'?t be regenerated$/.test(lc(f.text));
  // (c5c34c War Barge: "… destroy that creature. A creature destroyed this way can't be regenerated.": the restriction after it is this one's)
  if (/^destroy that creature$/.test(w) && /\bdestroy that creature\. a creature destroyed this way can'?t be regenerated\b/.test(lc(at || ''))) rd.noRegen = true;
  rd.youOwn = /\b(?:creatures?|permanents?|artifacts?|enchantments?|lands?|planeswalkers?) you own\b/.test(w);
  rd.theirs = f.controller === 'opp' || /\bopponent|you don'?t control\b/.test(lc(f.text));
  // (mix1128 g005: Horobi, Death's Wail, "Whenever a creature becomes the target of a spell or ability, destroy that creature", took
  // another creature as a target of its own) a trigger's "becomes the target of" is its event, no aim of the ability
  rd.targets = /\btarget\b/.test(String(at || '').replace(/\bbecomes? the target of\b/g, ''));
  // T326: "put target card with mana value X exiled with this creature into its owner's graveyard" (Bronzebeak Foragers): a
  // target among the cards this permanent exiled (607.2a, o.exiledWith) whose mana value is the X paid, to its owner's graveyard
  // T326: "Put target face-up exiled card into its owner's graveyard." (Pull from Eternity): any player's exile, not face down
  if (/^put target face-up exiled card into its owner'?s graveyard$/.test(w)) return set('exiled_to_gy', { targets: true });
  { const lm = /^put target (creature |artifact )?card with mana value x exiled with (?:it|this (?:permanent|creature|artifact|enchantment|vehicle)|~) into its owner'?s graveyard$/.exec(w); if (lm) return set('linked_to_gy', Object.assign({ mvX: true, targets: true }, lm[1] ? { kind: lm[1].trim() } : {})); }   // (T326 batch K: "target creature card", Gelatinous Cube)
  // P33h: "If a permanent's ability is countered this way, destroy that permanent" (Green Slime, Teferi's Response): the source
  // of the ability the counter before it countered (effects.js counterItem ctx.counteredAb), not a target
  if (/^(?:then )?destroy that permanent$/.test(w) && /\ba permanent'?s ability is countered this way,? destroy that permanent\b/.test(at)) return set('countered', { targets: false, anaphor: 'that' });
  rd.thatPlayer = /\bthat player destroys\b/.test(w);
  rd.anyNumber = /\bany number of (?:other )?target\b/.test(w);
  // T326 (Path of Mettle // Metzali): "Choose a creature at random that attacked this turn. Destroy that creature.": not a target;
  // one of every player's creatures that attacked this turn, at random (effects.js destroy rand_attacked)
  if (/^choose a creature at random that attacked this turn\.? destroy that creature$/.test(w)) return set('rand_attacked', { targets: false });
  // T326 batch K (Saproling Burst): "When this enchantment leaves the battlefield, destroy all tokens created with this enchantment.
  // They can't be regenerated.": the tokens it made during the stint that just ended (effects.js destroy 'src_tokens')
  if (/^destroy all tokens created with (?:this (?:enchantment|artifact|creature|permanent)|~)(?:\. they can'?t be regenerated)?$/.test(w) && a && a.trigger && a.trigger.event === 'ltb') return set('src_tokens', { targets: false, noRegen: /\bcan'?t be regenerated\b/.test(w) || rd.noRegen });
  // c5c34c (Tombstone Stairwell): "At the beginning of each end step and when this enchantment leaves the battlefield, destroy all tokens
  // created with this enchantment.": the end step's, the tokens of its stint now (live: effects.js src_tokens); the leaving half
  // is a record of its own (cards.js 'end_ltb')
  if (/^destroy all tokens created with (?:this (?:enchantment|artifact|creature|permanent)|~)(?:\. they can'?t be regenerated)?$/.test(w) && a && a.trigger && a.trigger.event === 'end_step' && /^at the beginning of each end step and when this [a-z]+ leaves the battlefield, /i.test(String(a.text || '').trim())) return set('src_tokens', { targets: false, noRegen: /\bcan'?t be regenerated\b/.test(w) || rd.noRegen });
  // T326: "choose target nonland permanent you control and up to two target nonland permanents you don't control. Destroy one of
  // them at random." (Capricious Efreet): the targets, then one of those still legal at random (effects.js destroy rand_of)
  { const m = /^choose target (nonland )?permanent you control and up to (\w+) target (nonland )?permanents you don'?t control; one of them at random$/.exec(lc(f.text || '').trim());
    if (m && w === 'destroy one of them at random' && num(m[2])) return set('rand_of', { targets: true, randOf: { mineNonland: !!m[1], n: num(m[2]), theirsNonland: !!m[3] } }); }
  // c5 (Wild Swing): "Choose three target nonenchantment permanents. Destroy one of them at random." (effects.js destroy rand_of anyN)
  if (w === 'destroy one of them at random' && e.target && e.target.n_targets === 3 && /^nonenchantment$/.test(lc(f.text || '').trim()) && /^choose three target nonenchantment permanents\. destroy one of them at random\.?$/.test(lc(String(a && a.text || '')).trim())) return set('rand_of', { targets: true, randOf: { anyN: 3, notType: 'enchantment' } });
  // e2 (Quag Feast): "Choose target creature, planeswalker, or Vehicle. Mill two cards, then destroy the chosen permanent if …":
  // the chosen permanent is the spell's one target (the data's object: those kinds), checked again as it resolves
  if (w === 'destroy the chosen permanent' && /^choose target [a-z]+(?:, [a-z]+)*,? or [a-z]+\. /i.test(String((a && a.text) || '').trim()) && e.target && e.target.n_targets === 1 && /^the chosen permanent\b/.test(lc(f.text || ''))) w = 'destroy target permanent';   // (the target's own words stay: filter.js reads them)
  // T326: "Choose any number of target creatures with equal toughness. Destroy the chosen creatures." (V.A.T.S.): every target
  // has the same toughness (rd.sameTough, effects.js destroy)
  if (/^choose any number of target creatures with equal toughness\. destroy the chosen creatures$/.test(w)) { rd.anyNumber = true; rd.sameTough = true; if (/^with equal toughness$/.test(lc(f.text || '').trim())) rd.dropText = true; w = 'destroy any number of target creatures'; }
  rd.xTargets = /\bdestroy x target\b/.test(w) || !!(e.n && e.n.kind === 'x' && /\bx target\b/.test(w));
  { const m = /\bdestroy (?:up to )?(\w+) (?:other )?target\b/.exec(w); rd.n = (e.target && e.target.n_targets) || (m ? num(m[1]) : null) || null; }

  // totem armor / umbra's reminder text ("If enchanted creature would be destroyed, instead remove all damage from it and
  // destroy this Aura"): Game#umbraSave does it (702.89a)
  if (/\bremove all damage from it and destroy this aura\b/.test(w) || (def && def.keywords && def.keywords.has && (def.keywords.has('totem armor') || def.keywords.has('umbra armor')) && /\binstead\b/.test(w)))
    return set('by', { by: 'umbra' });
  // T306: the replacement holds only the keyword's name ("Umbra armor", Mammoth Umbra) and the destroy no words: the keyword's
  if (a && a.kind === 'replacement' && !w && /^(?:umbra|totem) armor$/.test(at) && def && def.keywords && def.keywords.has && (def.keywords.has('totem armor') || def.keywords.has('umbra armor'))) return set('by', { by: 'umbra' });
  // T11: the data split umbra armor's reminder: the replacement's own effect is only "destroy this Aura" (Snake Umbra)
  if (a && a.kind === 'replacement' && /^destroy this aura$/.test(w) && def && def.keywords && def.keywords.has && (def.keywords.has('totem armor') || def.keywords.has('umbra armor'))) return set('by', { by: 'umbra' });
  // T11: "For each opponent, destroy up to one target artifact or enchantment that player controls." (Dismantling Wave): one
  // target per player, each among that player's permanents (chosen on the stack, 601.2c)
  // (T29: the data gave the destroy no words of its own, Demonic Junker: the ability's, after its trigger lead)
  // (T306: a qualifier the filter reads, "nonartifact creature" (Age of Ultron), or the data's copy of the whole clause as the
  // filter's text, "For each player, up to one target creature that player controls" (The Curse of Fenric): dropped)
  { const pp = /^for each (opponent|player), destroy up to one target ([a-z ]+?) that player controls$/.exec(own ? w : w.replace(/^(?:when|whenever) [^,]+, (?=for each (?:opponent|player), )/, ''));
    const ft = lc(f.text), whole = !!ft && /^for each (?:opponent|player), up to one target [a-z ]+ that player controls$/.test(ft);
    const qual = !!ft && !whole && pp && (' ' + pp[2] + ' ').includes(' ' + ft + ' ') && !qualifierUnread(f);
    if (pp && e.target && e.target.n_targets && (!f.text || whole || qual)) return set('per_player', { scope: pp[1] === 'player' ? 'all' : 'opps', upTo: true, targets: true, dropText: whole }); }
  // e2 (Krenko's Buzzcrusher): "for each player, destroy up to one nonbasic land that player controls" (no target): one per player,
  // this ability's controller's choice as it resolves (effects.js per_player, rd.targets false)
  { const pn = /^for each (opponent|player), destroy up to one ([a-z ]+?) that player controls$/.exec(own ? w : w.replace(/^(?:when|whenever) [^,]+, (?=for each (?:opponent|player), )/, ''));
    const ft = lc(f.text), qual = !!ft && pn && (' ' + pn[2] + ' ').includes(' ' + ft + ' ') && !qualifierUnread(f);
    if (pn && !/\btarget\b/.test(pn[2]) && (!f.text || qual)) return set('per_player', { scope: pn[1] === 'player' ? 'all' : 'opps', upTo: true, targets: false }); }
  // c5 (Blow Your House Down): "Up to three target creatures can't block this turn. Destroy any of them that are Walls.": the earlier
  // effect's targets that are Walls now (effects.js destroy 'them_sub'; e._pickOf: that effect)
  { const ts = /^destroy any of them that are ([a-z]+)s$/.exec(w), L = (a && a.effects) || [], i = L.indexOf(e), p = i > 0 ? L[i - 1] : null;
    if (ts && p && p.target && p.target.n_targets && require('../subtypes.json').map(x => String(x).toLowerCase()).includes(ts[1])) { if (!e._pickOf) Object.defineProperty(e, '_pickOf', { value: p, enumerable: false, configurable: true }); return set('them_sub', { sub: ts[1], targets: false }); } }
  // c5 (Drop of Honey): "At the beginning of your upkeep, destroy the creature with the least power. It can't be regenerated. If two or
  // more creatures are tied for least power, you choose one of them.": no target; the least power on the table, ties the controller's
  // choice (effects.js destroy 'least_power'); the "can't be regenerated" after it is this one's (rd.noRegen)
  if (/^destroy the creature with the least power\. it can'?t be regenerated$/.test(w) && /^at the beginning of your upkeep, destroy the creature with the least power\. it can'?t be regenerated\. if two or more creatures are tied for least power, you choose one of them\.?$/.test(at.trim())) return set('least_power', { noRegen: true, targets: false });
  // T306: "For each opponent, choose a creature with the greatest power among creatures that player controls. Destroy those
  // creatures." (Highcliff Felidar), "for each opponent, choose an artifact or land that player controls. Destroy the chosen
  // permanents." (Ultimate Magic: Meteor): no target; the controller chooses one per opponent as it resolves, then all go at once
  { const oc = /\bfor each opponent, choose (?:a|an|one) ([a-z ]+?)(?: with the greatest (power) among creatures)? that player controls\. destroy (?:those|the chosen) (?:creatures|permanents)$/.exec(at.replace(/\.$/, ''));
    if (oc && !rd.targets && f.types && f.types.length && !f.text && (!f.controller || f.controller === 'opp') && (who === 'each_opponent')
        && oc[1].split(/ or /).every(t => f.types.includes(t)) && (/^destroy (?:those|the chosen) (?:creatures|permanents)$/.test(w) || /^for each opponent, choose\b/.test(w)))
      return set('opp_choose', { kinds: f.types.slice(), greatest: oc[2] || null, targets: false }); }
  // T306: "Starting with you, each player chooses a creature. Destroy each creature chosen this way." (The Horus Heresy), "Starting
  // with the next opponent in turn order, each player chooses a creature you don't control. Destroy the chosen creatures." (Sadistic
  // Shell Game), "Choose a nonland permanent you don't control, then each other player chooses a nonland permanent they don't
  // control that hasn't been chosen this way. Destroy all other nonland permanents." (Fortunate Few): each player in turn order
  // chooses one (none chosen twice where the words say so), then the chosen ones go, or every other one of the kind
  { const t = at.replace(/\.$/, '').replace(/^[ivx]+(?:, [ivx]+)* — /, '');
    const ec = /^(?:starting with (you|the next opponent in turn order), )?each player chooses (?:a|an|one) (creature|nonland permanent|permanent|artifact|enchantment|land)( you don'?t control)?\. destroy (?:the chosen [a-z]+|each [a-z]+ chosen this way)$/.exec(t);
    const ff = /^choose (?:a|an|one) (creature|nonland permanent|permanent), then each other player chooses (?:a|an|one) \1 they don'?t control that hasn'?t been chosen this way\. destroy all other (creatures|nonland permanents|permanents)$/.exec(t.replace(/^choose (?:a|an|one) ([a-z ]+?) you don'?t control,/, 'choose a $1,'));
    // T326 (Call to the Void): "Each player secretly chooses a creature they control and a creature they don't control. Then those
    // choices are revealed. Destroy each creature chosen this way.": two each (pair), made at once (none sees another's)
    const pr = /^each player secretly chooses (?:a|an) (creature|nonland permanent|permanent|artifact|enchantment) they control and (?:a|an) \1 they don'?t control\. then those choices are revealed\. destroy each \1 chosen this way$/.exec(t);
    if (pr && nounFilter(pr[1])) return set('each_chooses', { kind: nounFilter(pr[1]), first: 'you', notCtl: null, spare: false, unique: false, targets: false, pair: true, n: 1 });
    if (ec && !rd.targets) { const kind = nounFilter(ec[2]); if (!kind) return unread(w);
      return set('each_chooses', { kind, first: ec[1] && /opponent/.test(ec[1]) ? 'next_opp' : 'you', notCtl: ec[3] ? 'you' : null, spare: false, unique: false, targets: false }); }
    if (ff && !rd.targets && /\byou don'?t control,/.test(t) && nounFilter(ff[2]) && JSON.stringify(nounFilter(ff[2])) === JSON.stringify(nounFilter(ff[1])))
      return set('each_chooses', { kind: nounFilter(ff[1]), first: 'you', notCtl: 'chooser', spare: true, unique: true, targets: false }); }
  // "Each player chooses a creature they control. Destroy the rest." (Divine Reckoning), "Choose up to one creature. Destroy
  // the rest." (Duneblast), "Each player chooses three nonland permanents they control. Destroy all other nonland
  // permanents." (Fall of the First Civilization), "Each player chooses six lands they control. Destroy all other
  // permanents." (Urza's Sylex): what is kept is chosen, everything else of the kind is destroyed
  { const src = /\bthe rest\b|\bdestroy all other\b/.test(w) && /\bchooses?\b/.test(w) ? w : at;
    const m = /\b(each player|you)? ?chooses? (up to )?(a|an|one|two|three|four|five|six|seven|\d+) ([a-z ]+?)(?: they control)?( at random)?(?:\.|,) (?:then )?destroy (?:the rest|all other ([a-z ]+?))(?:\.|$)/.exec(src);   // (T190: ", then destroy the rest", Mount Doom)
    if (m && (/\bthe rest\b|\ball other\b/.test(w))) {
      const keep = nounFilter(m[4]), kill = m[6] ? nounFilter(m[6]) : keep;
      if (!keep || !kill || (m[5] && (m[1] === 'each player' || m[2]))) return unread(w);
      // T245: "Choose a creature at random, then destroy the rest" (Last One Standing): the kept one is the game's random pick
      return set('rest', { chooser: m[1] === 'each player' ? 'each' : 'you', n: num(m[3]) || 1, upTo: !!m[2], keep, kill, random: !!m[5] });
    } }
  // T29: "Choose artifact or enchantment. Destroy all permanents of the chosen type." (Season of Gathering): the type is chosen
  // as it resolves (the controller: pilot chooseCardType, how.wipe), then every permanent of it, anyone's (form 'chosen_kind')
  { const ck = /^choose ((?:artifact|enchantment|creature|land|planeswalker|battle)(?:(?:, | or |, or )(?:artifact|enchantment|creature|land|planeswalker|battle))+)\. destroy all permanents of the chosen type$/.exec(w);
    if (ck && f.all) return set('chosen_kind', { kinds: ck[1].split(/, or |, | or /), targets: false }); }
  // T326 (Bend or Break): "Each player separates all nontoken lands they control into two piles. For each player, one of their piles is
  // chosen by one of their opponents of their choice. Destroy all lands in the chosen piles. Tap all lands in the other piles.": the
  // whole spell (effects.js destroy 'bend_piles'; the tap after it is read 'by' it, read/tap.js)
  if (BEND.test(w) && BEND_ALL.test(lc(at || ''))) return set('bend_piles');
  // T326 (Do or Die): "Separate all creatures target player controls into two piles. Destroy all creatures in the pile of that
  // player's choice. They can't be regenerated.": the piles and the destroy (effects.js destroy 'pile_destroy'; the separate before
  // it is read 'by' it, read/choose.js)
  if (/^destroy all creatures in the pile of that player'?s choice(?:\. they can'?t be regenerated)?$/.test(w) && PILE_DESTROY.test(lc(at || ''))) return set('pile_destroy', { noRegen: /can'?t be regenerated/.test(lc(at || '')) });
  // e2 (Bladegriff Prototype): "Whenever this creature deals combat damage to a player, destroy target nonland permanent of that player's
  // choice that one of your opponents controls": the damaged player picks the target (effects.js destroy 'that_choice')
  // e2 (Mogg Assassin): "destroy the creature you chose" / "the creature your opponent chose": the pair read/choose.js 'pick_pair' chose (ctx.pairPick)
  { const pp = /^(?:if you (?:win|lose) the flip, )?destroy the creature (you|your opponent) chose$/.exec(w); if (pp && require('./choose').PICK_PAIR.test(lc(a && a.text).replace(/^\{[^:]*: /, ''))) return set('pair_pick', { side: pp[1] === 'you' ? 0 : 1 }); }
  // c5c34c (Volcanic Offering): "… and target nonbasic land of an opponent's choice you don't control": an opponent you choose picks
  // that target as the spell goes on the stack (effects.js destroy 'opp_choice'; the AI opponent: another player's most valuable,
  // else its own least)
  { const oc = /^(?:and )?(?:destroy )?target (nonbasic land|land|creature|artifact|enchantment|nonland permanent|permanent) of an opponent'?s choice you don'?t control$/.exec(w);
    if (oc) return set('opp_choice', { kind: oc[1].replace(/^non(?:basic|land) /, ''), nonbasic: /^nonbasic /.test(oc[1]), nonland: /^nonland /.test(oc[1]), targets: true }); }
  // c5c34c (Imperial Edict): "Target opponent chooses a creature they control. Destroy that creature.": the target is the opponent;
  // as it resolves they choose one of their creatures, no target (effects.js destroy 'tp_own_choice'; the AI: its least valuable)
  if (/^destroy that creature$/.test(w) && /^target opponent chooses a creature they control\. destroy that creature\.?$/.test(lc(at || '').trim()) && e.target && e.target.who === 'target_opponent') return set('tp_own_choice', { targets: false });
  // c5c34c (Haphazard Bombardment): "destroy one of those permanents at random" after "if two or more permanents you don't control have an
  // aim counter on them": one of the permanents you don't control with that counter, at random (effects.js destroy 'ctr_random')
  { const hm = /^at the beginning of your end step, if two or more permanents you don'?t control have an? ([a-z]+) counter on them, destroy one of those permanents at random\.?$/.exec(lc(at || '').trim());
    if (hm && /^destroy one of those permanents at random$/.test(w)) return set('ctr_random', { kind: hm[1], targets: false }); }
  if (/^destroy target nonland permanent of that player'?s choice that one of your opponents controls$/.test(w) && a && a.trigger && a.trigger.event === 'deal_combat_damage') return set('that_choice', { nonland: true });
  // T326 (Total War): "Whenever a player attacks with one or more creatures, destroy all untapped non-Wall creatures that player
  // controls that didn't attack, except for creatures the player hasn't controlled continuously since the beginning of the turn":
  // the attacking player's (the active player's) untapped creatures not attacking, not of that subtype, under their control since
  // their turn began (not summoning sick) (effects.js destroy 'non_attackers')
  { const tw = /^destroy all untapped non-([a-z]+) creatures that player controls that didn'?t attack, except for creatures the player hasn'?t controlled continuously since the beginning of the turn$/.exec(w);
    if (tw && a && a.trigger && a.trigger.event === 'attack' && /^whenever a player attacks with one or more creatures, /.test(at) && subs().has(tw[1])) return set('non_attackers', { exceptSub: tw[1], targets: false }); }
  // "… Destroy all creatures except creatures chosen this way" (the choose op sets ctx.spared)
  if (/\bexcept creatures chosen this way\b/.test(w + ' ' + lc(f.text))) return set('except_chosen');
  // T326 (Valiant Endeavor): "Roll two d6 and choose one result. Destroy each creature with power greater than or equal to that result":
  // the chosen roll is the floor (read/amount.js endeavor: rolled once as it resolves, effects.js removal powGeRoll)
  { const r = /^roll two d(\d+) and choose one result\. destroy each creature with power greater than or equal to that result$/.exec(w);
    if (r && f.all && !f.text) return set('permanent', { powGeRoll: +r[1] }); }
  // Fell the Mighty
  if (f.all && /^with power greater than target creature'?s power$/.test(lc(f.text))) return set('power_floor');
  // T16: "Choose target creature you control. Destroy all creatures with power less than that creature's power." (Mandate of
  // Abaddon): the same, below the creature you chose (the data files the comparison as the condition and the filter's text)
  if (f.all && /^choose target creature you control\. destroy all creatures with power less than that creature'?s power\.?$/.test(w) && /^(?:with )?power less than (?:that|the chosen) creature'?s power$/.test(lc(f.text))) {
    const r = set('power_floor', { below: true, yours: true }); if (e.condition && /^power less than that creature'?s power$/i.test(String(e.condition.text || '').trim())) r.condRead = true; return r;
  }
  // a replacement's "instead" is the replacement part's (rules.js), not a destroy that runs
  // T278: the destroy of a clone's quoted exception ability ('enter as a copy of …, except it has "{U}{B}, {T}: Destroy target
  // creature with the same name as this creature."', Evil Twin; '"When this creature enters, destroy up to one other target
  // creature with the same name as this creature."', Callidus Assassin): the copy's own ability (707.9b; effects.js exceptDef
  // builds it from the clone's except.abilities), read as that ability's words, not the replacement's
  if (a && a.kind === 'replacement') {
    const ga = (a.effects || []).find(x => x && x.op === 'grant_ability' && (x.sub || []).length === 1 && x.sub[0] === e);
    const q = ga && lc(ga.text).replace(/\.$/, '').trim(), cl = (a.effects || []).find(x => x && x.op === 'clone');
    const ex = cl && cl.rd && cl.rd.except, nq = t => lc(t).replace(/[.\s]+$/, '').replace(/\s+/g, ' ').trim();
    const body = q && (ex && (ex.abilities || []).some(t => nq(t) === nq(q))) && /\bas a copy of\b[^"]*\bexcept\b[^"]*\bit has "/.test(at)
      ? q.replace(/^(?:\{[^}]+\}(?:, ?)?)+(?:, \{t\})?: /, '').replace(/^when this creature enters, /, '') : null;
    if (!body || !/^destroy (?:up to one other |another )?target creature with the same name as this creature$/.test(body)) return unread('replacement: ' + w);
    w = body.replace(/ with the same name as this creature$/, ''); rd.quoted = true; rd.upTo = /\bup to one\b/.test(w); rd.n = 1; }
  // a lead-in the flow reads ("if you do, …", "when you do, …", "then …"), and a condition the data holds as the effect's
  // condition ("if this spell was kicked, destroy all lands instead": runList replaces the effect before it, 608.2c)
  w = w.replace(/^(?:if you do|when you do|then),? /, '');
  // T217: "Destroy each nonland permanent without a fate counter on it, then remove all fate counters from all permanents"
  // (Oblivion Stone): the "then remove" half is the remove_counter effect after it
  if (/, then remove all [a-z+\/0-9-]+ counters from all permanents$/.test(w) && a && listOf(a.effects, []).some(x => x && x.op === 'remove_counter')) w = w.replace(/, then remove all [a-z+\/0-9-]+ counters from all permanents$/, '');
  // T217: a mode of "choose odd or even" (read/modal.js): the mode's filter holds the quality (filter.js reads it)
  if (/\b(?:odd|even)\b/.test(lc(f.text)) && / with (?:mana value|power) of the chosen quality\b/.test(w)) w = w.replace(/ with (?:mana value|power) of the chosen quality\b/, '');
  // (a clause the data put under a branch keeps its "if …," lead-in: the branch decides it)
  if (/^if [^,]+, (?:instead )?(?:you may )?destroy\b/.test(w)) { w = w.replace(/^if [^,]+, /, ''); rd.branchLead = true; }
  // T101: "Destroy target creature if it has mana value 2 or less. Revolt — Destroy that creature if it has mana value 4 or less
  // instead if a permanent left the battlefield under your control this turn." (Fatal Push): the mana value is checked as the
  // spell resolves (608.2b; any creature may be targeted), so it leaves the target's filter for rd.ifMv; the "instead" clause
  // is the branch the data filed under that condition, acting on the same target with its own limit (runList's instead, samePick)
  { const im = /^(destroy (target|that) creature) if it has mana value (\d+) or less(?: instead if (.+))?$/.exec(w);
    const mvc = f.mv_cmp || e.rdMvAtRes;
    if (im && mvc && mvc.op === '<=' && mvc.n === +im[3] && !f.text && !f.all && (im[2] === 'target') === !im[4]) {
      if (im[4]) {
        const br = a && (a.effects || []).find(b => b && b.op === 'branch' && Array.isArray(b.sub) && b.sub.length === 1 && b.sub[0] === e && b.condition && lc(b.condition.text).replace(/\.$/, '').replace(/^if /, '') === im[4]);
        const first = br && (a.effects || [])[(a.effects || []).indexOf(br) - 1];
        if (!br || !first || first.op !== 'destroy') return unread(w);
        rd.instead = true; rd.samePick = true;
      }
      if (!e.rdMvAtRes) { Object.defineProperty(e, 'rdMvAtRes', { value: Object.assign({}, mvc), enumerable: false });
        const o2 = Object.assign({}, f); delete o2.mv_cmp; e.target = Object.assign({}, e.target, { object: o2 }); }
      rd.ifMv = Object.assign({}, mvc); rd.anaphor = im[2] === 'that' ? 'that' : null; rd.words = im[1];
      return set('permanent');
    } }
  // T326 (Overload): "Destroy target artifact if its mana value is 2 or less. If this spell was kicked, destroy that artifact if its
  // mana value is 5 or less instead.": the kicked branch acts on the same target with its own limit, checked as it resolves (608.2b;
  // runList's instead, samePick; the first destroy's limit is its own condition)
  { const om = /^destroy that ([a-z]+) if its mana value is (\d+) or less instead$/.exec(w);
    if (om && !e.target) {
      const br = a && (a.effects || []).find(b => b && b.op === 'branch' && Array.isArray(b.sub) && b.sub.length === 1 && b.sub[0] === e);
      const first = br && (a.effects || [])[(a.effects || []).indexOf(br) - 1];
      if (first && first.op === 'destroy' && first.target && first.target.object && (first.target.object.types || []).includes(om[1]) && first.condition && /^if its mana value is \d+ or less\.?$/i.test(String(first.condition.text || '').trim())) {
        rd.instead = true; rd.samePick = true; rd.ifMv = { op: '<=', n: +om[2] }; rd.anaphor = 'that'; rd.words = 'destroy that ' + om[1];
        return set('permanent'); } } }
  /* c5c34c (Toxic Stench): "Target nonblack creature gets -1/-1 until end of turn. Threshold — If there are seven or more cards in your
     graveyard, instead destroy that creature. It can't be regenerated.": the threshold branch acts on the pump's target instead of the pump
     (runList's instead, samePick) */
  if (w === 'instead destroy that creature') {
    const br = a && (a.effects || []).find(b => b && b.op === 'branch' && Array.isArray(b.sub) && b.sub[0] === e);
    const first = br && (a.effects || [])[(a.effects || []).indexOf(br) - 1];
    if (br && br.condition && /^(?:threshold — )?if there are seven or more cards in your graveyard$/i.test(String(br.condition.text || '').trim()) && first && first.op === 'pump' && first.target && first.target.n_targets === 1) {
      rd.instead = true; rd.samePick = true; rd.anaphor = 'that'; rd.words = 'destroy that creature';
      return set('permanent'); } }
  // T326: "Destroy target nonblack creature if its toughness is less than or equal to the number of cards in your graveyard"
  // (Ghastly Demise), "… target artifact or enchantment if its mana value is less than or equal to the number of cards in your
  // hand" (Rending Vines): checked as it resolves (608.2b), the amount counted then (rd.ifStat; the data's condition is these words)
  { const sm = /^(destroy target [a-z ,]+?) if its (toughness|power|mana value) is (less than or equal to|equal to) (.+)$/.exec(w);
    const ct = e.condition ? lc(e.condition.text).trim().replace(/\.$/, '') : '';
    if (sm) { sm.splice(3, 2, sm[4]); sm.op = sm.input.includes(' is equal to ') ? '=' : '<='; }   // T326 batch 11 (Glissa Sunseeker: "is equal to")
    if (sm && (ct === 'if its ' + sm[2] + ' is less than or equal to ' + sm[3] || ct.replace(/^if /, '') === 'its ' + sm[2] + ' is equal to ' + sm[3])) {
      const ar = require('./amount').read({ kind: 'variable', formula: sm[3] });
      if (!ar || ar.unread || ar.what === 'special' || ar.what === 'probe') return unread(w);
      rd.ifStat = Object.assign({ stat: sm[2] === 'mana value' ? 'mv' : sm[2], amt: sm[3] }, sm.op === '=' ? { eq: true } : {}); rd.condRead = true; w = sm[1];
    } }
  // c5 (Tsabo's Assassin): "Destroy target creature if it shares a color with the most common color among all permanents or a color
  // tied for most common. A creature destroyed this way can't be regenerated.": any creature is targeted; the colours are counted
  // as it resolves (rd.ifCommon, filter.js common_colour); the data's condition is these words
  { const cm = /^(destroy target creature) if it shares a colou?r with the most common colou?r among all permanents or a colou?r tied for most common$/.exec(w);
    const ct = e.condition ? lc(e.condition.text).trim().replace(/\.$/, '') : '';
    if (cm && ct === w.slice(cm[1].length + 1) && !f.text && !f.all) { rd.ifCommon = true; rd.condRead = true; w = cm[1]; if (/\ba creature destroyed this way can'?t be regenerated\b/.test(lc(at || ''))) rd.noRegen = true; } }
  // e3e415 (Fasting): "Then destroy this enchantment if it has five or more hunger counters on it": "it" is the permanent the sentence
  // names (not an event's object): the data's condition, read as "if this enchantment has …" (read/branch.js counters, self)
  { const fm = /^destroy (this (?:enchantment|artifact|creature|permanent|land)) if it has (\w+ or more [a-z+\/0-9-]+ counters on it)$/.exec(w); const ct = e.condition ? lc(e.condition.text).trim().replace(/\.$/, '') : '';
    if (fm && ct === 'if it has ' + fm[2]) { e.condition = Object.assign({}, e.condition, { text: 'if ' + fm[1] + ' has ' + fm[2] }); delete e.condition.rd; w = 'destroy ' + fm[1]; } }
  // e3e415 (Winnow): "Destroy target nonland permanent if another permanent with the same name is on the battlefield": the data's
  // condition is these words (read/branch.js aim_same_name, checked by runList as it resolves)
  { const sn = / if another permanent with the same name is on the battlefield$/; const ct = e.condition ? lc(e.condition.text).trim().replace(/\.$/, '') : '';
    if (sn.test(w) && /^destroy target /.test(w) && ct === 'if another permanent with the same name is on the battlefield') w = w.replace(sn, ''); }
  // e3 (Twinstrike): "Hellbent — Destroy those creatures instead if you have no cards in hand" filed under the branch of that condition: the
  // branch decides it (runList's instead replaces the damage before it)
  { const tm = /^(destroy (?:that creature|those creatures) instead) (if [^,]+)$/.exec(w); if (tm && lc(at).includes(tm[0])) { w = tm[1]; rd.branchLead = true; } }
  if (/\binstead\b/.test(w)) {
    // c5 (Kellan's Lightblades): "If this spell was bargained, destroy that creature instead." filed under the branch of that
    // condition (the branch decides it; runList's instead replaces the damage before it, 608.2c)
    if (w === 'destroy that creature instead' && /\bif this spell was bargained, destroy that creature instead\b/.test(lc(at))) rd.branchLead = true;
    // T326 (Dark Temper): "If you control a black permanent, destroy the creature instead.": the same, "the creature" the damage's target
    if (w === 'destroy the creature instead' && /\bdeals \d+ damage to target creature\. if you control an? (?:white|blue|black|red|green) permanent, destroy the creature instead\b/.test(lc(at))) { rd.branchLead = true; w = 'destroy that creature instead'; }
    if (!(e.condition || rd.branchLead) || !/^(?:instead )?(?:you may )?destroy\b/.test(w) || /\binstead\b.*\binstead\b/.test(w)) return unread(w);
    w = w.replace(/^instead /, '').replace(/ instead$/, ''); rd.instead = true;
  }
  // c5c34c (Dead Ringers): "… unless either one is a color the other isn't": the data's condition (read/branch.js
  // targets_same_colours), checked as it resolves (runList)
  if (cond === "unless either one is a color the other isn't" && w.endsWith(' ' + cond)) w = w.slice(0, -cond.length - 1);
  // T134: "… unless its controller pays {N}" (Crystal Shard, Erratic Portal, Withdraw, Plague Fiend): as it resolves, each
  // object's controller may pay (effects.js removal unlessCtl); the condition is this reader's, not runList's tax
  // T326 (Erosion): "destroy that land unless that player pays {1} or 1 life" (the upkeep of enchanted land's controller): the same
  // tax, with life the other way to pay it (effects.js removal unlessLife)
  { const um = / unless that player pays (\{\d+\}) or (\d+) life$/.exec(w), cm = /^unless that player pays (\{\d+\}) or (\d+) life$/.exec(cond);
    if ((um || cm) && /^destroy that land\b/.test(w)) { if (um) w = w.slice(0, um.index); rd.unlessCtl = (um || cm)[1]; rd.unlessLife = +(um || cm)[2]; rd.condRead = true; } }
  { const um = / unless its controller pays (\{\d+\})$/.exec(w), cm = /^unless its controller pays (\{\d+\})$/.exec(cond);
    if (um || cm) { if (um) w = w.slice(0, um.index); rd.unlessCtl = (um || cm)[1]; rd.condRead = true; } }
  // c5 (Essence Vortex): "… unless its controller pays life equal to its toughness": the object's controller may pay that much life
  // (effects.js removal unlessLife 'toughness')
  { const ut = / unless its controller pays life equal to its toughness$/.exec(w), ct = /^unless its controller pays life equal to its toughness$/.test(cond);
    if (ut || ct) { if (ut) w = w.slice(0, ut.index); rd.unlessLife = 'toughness'; rd.condRead = true; } }
  // e2 (Combustion Man): "destroy target permanent unless its controller has ~ deal damage to them equal to his power": as it
  // resolves, the object's controller may take that damage from the source instead (effects.js removal unlessDmg); the damage
  // filed under it is this reading's
  { const nm0 = def ? lc(String(def.name).split(' // ')[0]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '~';
    const dm = new RegExp(' unless its controller has (?:~|this creature|' + nm0 + ') deal damage to them equal to (?:his|her|its|this creature\'s) power$').exec(w);
    if (dm) { w = w.slice(0, dm.index); rd.unlessDmg = 'power'; rd.condRead = true;
      for (const x of [].concat(e.sub || [])) if (x && x.op === 'damage') Object.defineProperty(x, 'rdBy', { value: 'destroy', configurable: true, writable: true, enumerable: false }); } }
  // T326 (Dwarven Driller): "destroy target land unless its controller has this creature deal 2 damage to them": the same choice, a
  // fixed amount (effects.js removal unlessDmg)
  // (T326 Lava Blister: the card's own name for it, as Combustion Man's)
  { const nm1 = def ? lc(String(def.name).split(' // ')[0]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '~', who = '(?:~|this creature|' + nm1 + ')';
    const dn = new RegExp(' unless its controller has ' + who + ' deal (\\d+) damage to them$').exec(w), dc = new RegExp('^unless its controller has ' + who + ' deal (\\d+) damage to them$').exec(lc(cond));
    if (dn) { w = w.slice(0, dn.index); rd.unlessDmg = +dn[1]; rd.condRead = true;
      // (T326 Lava Blister: the data may file that damage beside the destroy, its condition the same words)
      const sib = x => x && x !== e && x.op === 'damage' && x.condition && new RegExp('^its controller has ' + who + ' deal ' + dn[1] + ' damage to them$').test(lc(x.condition.text || ''));
      for (const x of [].concat(e.sub || [], ((a && a.effects) || []).filter(sib))) if (x && x.op === 'damage') Object.defineProperty(x, 'rdBy', { value: 'destroy', configurable: true, writable: true, enumerable: false }); }
    else if (dc) { rd.unlessDmg = +dc[1]; rd.condRead = true; } }
  rd.words = w;

  // "Destroy target nonland permanent and all other permanents with the same name as that permanent" (Maelstrom Pulse, Wake
  // of Destruction, Echoing Calm / Ruin): the target's own effect reads only its own half; the "all other" half destroys every
  // other permanent with the target's name (its name as it last existed), whoever controls it
  if (!f.all && !f.other && / and all other [a-z]+ with the same name as that [a-z]+$/.test(w)) w = w.replace(/ and all other [a-z]+ with the same name as that [a-z]+$/, '');
  { const sm = /^(?:and )?(?:destroy )?all other ([a-z]+?) with the same name as that [a-z]+$/.exec(w);
    const fm = !sm && (f.all || f.other) && /^(?:all other [a-z]+ )?with the same name as that [a-z]+$/.test(lc(f.text)) ? [null, (f.types || ['permanent'])[0]] : null;
    if (fm) return set('same_name', { kind: { types: [fm[1]] }, dropText: true });
    if (sm && (f.all || f.other)) { const kind = nounFilter(sm[1]); if (!kind) return unread(w); return set('same_name', { kind }); } }
  // what an "all other" / "except" spares: this permanent, the tokens the ability just made, or kinds the words list
  // (Elspeth Tirel: "Destroy all other permanents except for lands and tokens"; Mageta: "… except for Mageta")
  // T326 (Void): "Choose a number. Destroy all artifacts and creatures with mana value equal to that number.": the data's filter keeps
  // "with mana value equal to the chosen number", which filter.js reads (the source's chosenNumber)
  if (f.all && /^with mana value equal to (?:the chosen|that) number$/.test(lc(f.text)) && / with mana value equal to (?:that|the chosen) number$/.test(w) && /^choose a number\. /.test(at)) w = w.replace(/ with mana value equal to (?:that|the chosen) number$/, '');
  if (f.all) {
    const nm = def ? lc(String(def.name).split(' // ')[0]) : null, short = nm ? nm.split(/,| the | of /)[0] : null;
    const ex = /^(?:then )?destroy all (?:other )?([a-z ]+?),? except for ([a-z ,']+?)(?:\. (?:they|those creatures) can'?t be regenerated)?$/.exec(w);
    if (ex) {
      if (nm && (ex[2] === nm || ex[2] === short)) { rd.except = 'self'; rd.dropText = true; }
      else { const kinds = ex[2].split(/,\s*(?:and\s+)?|\s+and\s+/).map(x => x.replace(/s$/, '').trim()).filter(Boolean);
        // T99: a creature type among them ("except for artifacts, lands, and Phyrexians": The Argent Etchings): spared by subtype
        if (!kinds.every(k => ['land', 'token', 'creature', 'artifact', 'enchantment', 'planeswalker', 'basic land', 'commander'].includes(k) || require('./filter').isSub(k))) return unread(w);
        rd.exceptKinds = kinds; rd.dropText = true; if (/\ball other\b/.test(w)) rd.except = 'self'; }
      w = w.replace(/,? except for [a-z ,']+?(?=\. |$)/, '');
    } else if (f.other || /\b(?:all|each) other\b/.test(w)) {
      const before = at.slice(0, Math.max(0, at.indexOf('destroy all other')));
      rd.except = /\bcreate\b/.test(before) ? 'made' : 'self';
      // "Choose a creature at random. You gain control of that creature … Then destroy all other creatures." (The Nipton
      // Lottery): other than the creature the ability chose
      if (/^choose a creature at random\b/.test(before) && /\bthat creature\b/.test(before)) rd.except = 'chosen_one';
      else if (/\bat random\b|\bthat creature\b|\bchooses?\b|\bvotes?\b/.test(before) || (w.match(/\ball other\b/g) || []).length > 1) return unread(w);
    }
  }
  // a mana-value limit the data dropped: "with mana value less than or equal to the number of cards in its controller's
  // graveyard" (Drown in the Loch), "… the amount of {E} paid this way" (Wrath of the Skies; the payment is made as it
  // resolves, "then you may pay any amount of {E}")
  // (T326 Unleash the Inferno: "… that amount of excess damage": the excess the damage before it dealt, ctx.excessDealt)
  { const mm = / with mana value less than or equal to (the number of cards in its controller'?s graveyard|the amount of \{e\} paid this way|that amount of excess damage)$/.exec(w);
    if (mm && !(f.mv_cmp)) { rd.mvMax = /graveyard/.test(mm[1]) ? 'controller_gy' : /excess/.test(mm[1]) ? 'excess' : 'energy_paid'; w = w.slice(0, mm.index); } }
  // T326 day C (Argentum Masticore): "… with mana value less than or equal to the mana value of the discarded card": the data's
  // filter keeps the words and filter.js reads them (the discarded card: effects.js discardedOf)
  { const md = / with mana value less than or equal to the mana value of the discarded card$/.exec(w);
    if (md && /\bmana value less than or equal to the mana value of the discarded card\b/.test(lc(f.text))) w = w.slice(0, md.index); }
  // P13b: "destroy each nonland permanent with mana value equal to the number of charge counters on this artifact" (Ratchet
  // Bomb; the data's filter holds only "nonland"): the count is read/amount.js's (P35), counted as the destroy resolves
  { const me = / with mana value equal to (the number of [a-z0-9+\/-]+ counters on (?:this|~) ?[a-z]*)$/.exec(w);
    if (me && !f.mv_cmp && !/equal to/.test(lc(f.text))) { const AM = require('./amount').read({ kind: 'variable', formula: me[1] });
      if (!AM || AM.unread) return unread(w);
      rd.mvEq = me[1]; w = w.slice(0, me.index); } }
  // T326: "destroy up to one target creature with mana value less than or equal to the number of counters among permanents you
  // control" (Dimension X Pizzasaur): any count read/amount.js reads, counted as the targets are chosen and as it resolves
  { const ml = / with mana value less than or equal to (the (?:total )?number of [a-z0-9+\/ -]+)$/.exec(w);
    if (ml && !f.mv_cmp && !rd.mvMax && !/less than or equal/.test(lc(f.text))) { const AM = require('./amount').read({ kind: 'variable', formula: ml[1] });
      if (!AM || AM.unread) return unread(w);
      rd.mvLe = ml[1]; w = w.slice(0, ml.index); } }
  // T53: "destroy up to X target nonblack creatures, where X is the number of verse counters on this enchantment" (Vile Requiem,
  // Rumbling Crescendo, Serra's Liturgy): the number of targets is the data's amount (e.n kind 'x' with that formula), counted by
  // read/amount.js (P35) as the ability is put on the stack; the words go once the amount reads them
  { const mx = /^(destroy up to x target [^,]+), where x is (the number of [a-z0-9+\/ -]+?)(?:\. (?:they|it) can'?t be regenerated)?$/.exec(w);
    if (mx && e.n && (e.n.kind === 'x' && lc(e.n.formula) === mx[2] || e.n.kind === 'count') && e.target && e.target.up_to) {   // (T326: the data's count of the same words, Midnight Arsonist)
    const AM = require('./amount').read({ kind: 'variable', formula: mx[2] });
      if (AM && !AM.unread) { rd.nX = mx[2]; w = w.replace(', where x is ' + mx[2], ''); } } }
  // P13c: "destroy all creatures target player / target opponent controls" (Rain of Daggers, Mogg Infestation): only the
  // chosen player's (runList ctx.tpNow); the handler reads tpWhose and records a gap when no player was chosen
  if (f.all && (who === 'target_player' || who === 'target_opponent') && /\btarget (?:player|opponent) controls\b/.test(w)) {
    rd.tpWhose = true;
    if (/^(?:all )?[a-z ]+? target (?:player|opponent) controls$/.test(lc(f.text))) rd.dropText = true;
  }
  // c5c34c (Gaze of the Gorgon): "Regenerate target creature. At this turn's next end of combat, destroy all creatures that blocked or were
  // blocked by it this turn.": at end of combat, the creatures paired in a block with the regenerated target this turn (effects.js later
  // 'aim_blocked', Game#dispatchBlocks o.blkWith); the data's condition is that timing
  // t326 (Kill-Suit Cultist): "The next time damage would be dealt to target creature this turn, destroy that creature instead.": a one-shot
  // replacement on the target (effects.js destroy 'dmg_kill'; Game#dealDamage o.killNext)
  if (/^destroy that creature(?: instead)?$/.test(w) && /^the next time damage would be dealt to target creature this turn$/.test(lc(e.condition && e.condition.text).trim())) { rd.condRead = true; return set('dmg_kill', { targets: true }); }
  // t326 (Venomous Breath: "Choose target creature. At this turn's next end of combat, destroy all creatures that blocked or were blocked by it
  // this turn."; Glyph of Doom: "Choose target Wall creature. … destroy all creatures that were blocked by that creature this turn."): the
  // target chosen by this effect itself as it is cast (effects.js later 'aim_self_blocked'; `wall`: a Wall, only those it blocked)
  if (/^at this turn'?s next end of combat, destroy all creatures that blocked or were blocked by it this turn$/.test(w) && /^choose target creature\. at this turn'?s next end of combat\b/.test(at)) { rd.condRead = true; return set('later', { when: 'combat', of: 'aim_self_blocked', targets: true, wall: false }); }
  if (/^at this turn'?s next end of combat, destroy all creatures that were blocked by that creature this turn$/.test(w) && /^choose target wall creature\. at this turn'?s next end of combat\b/.test(at)) { rd.condRead = true; return set('later', { when: 'combat', of: 'aim_self_blocked', targets: true, wall: true }); }
  if (/^at this turn'?s next end of combat, destroy all creatures that blocked or were blocked by it this turn$/.test(w) && /^regenerate target creature\. /.test(at)) { rd.condRead = true; return set('later', { when: 'combat', of: 'aim_blocked', targets: false }); }
  // (words the filter's own text holds are filter.js's to read: checked just below, not here)
  { const ft = lc(f.text).replace(/\.$/, ''); let rest = ft && !rd.dropText ? w.split(ft).join(' ') : w;
    if (ft && !rd.dropText && /, /.test(ft)) for (const piece of ft.split(/, /)) if (piece.length > 3) rest = rest.split(piece).join(' ');   // (T217: "nonland, without a fate counter on it", Oblivion Stone)
    for (const re of ODD) if (re.test(rest)) return unread(w); }

  // the event's object, later (a delayed trigger, 603.7): "destroy that creature at end of combat", "destroy it at the
  // beginning of the next end step"; the timing in the words or filed as the effect's condition
  // T11: "At the beginning of the next end step, destroy that creature if it attacked this turn." (Berserk): the target, later,
  // only if it attacked this turn (checked as the delayed trigger resolves)
  // T326: "Whenever this creature blocks or becomes blocked by an equipped creature, destroy all Equipment attached to that
  // creature at end of combat." (Corrosive Ooze): the other creature of the block pair (block-events.js evt.other), its Equipment
  // as the delayed trigger resolves (603.7; effects.js later 'other_equipment')
  if (/^destroy all equipment attached to that creature at end of combat$/.test(w) && f.all && (f.sub || []).some(x => /^equipment$/i.test(x)) && a && a.trigger && /^(?:block|becomes_blocked)$/.test(a.trigger.event)) return set('later', { when: 'combat', of: 'other_equipment' });
  // e3 (Raiding Party): "Then destroy all Plains that weren't chosen this way by any player.": the Plains no player kept (read/tap.js
  // 'tap_keep' -> ctx.keptWay; effects.js destroy 'unkept')
  if (/^(?:then )?destroy all plains that weren't chosen this way by any player$/.test(w) && lc(a && a.text).includes("each player may tap any number of untapped white creatures they control. for each creature tapped this way, that player chooses up to two plains. then destroy all plains that weren't chosen this way by any player")) return set('unkept', { sub: 'plains', targets: false });
  // e3 (Gauntlets of Chaos): "If those permanents are exchanged this way, destroy all Auras attached to them.": the Auras on the pair
  // the exchange before it swapped (effects.js ctx.exchangedPair; nothing when it did not happen)
  if (/^destroy all auras attached to them$/.test(w) && /^if those permanents are exchanged this way$/i.test(String((e.condition && e.condition.text) || '').trim().replace(/[.,]$/, ''))) return set('exchanged_auras', { condRead: true, targets: false });
  // e3 (Infinite Authority): "Whenever enchanted creature blocks or becomes blocked by a creature with toughness 3 or less, destroy
  // the other creature at end of combat. At the beginning of the next end step, if that creature was destroyed this way, put a +1/+1
  // counter on the first creature.": the other creature of the block pair, later (603.7; effects.js later 'other'); the counter is
  // this reading's (rd.counterFirst: a second delayed trigger made only if it was destroyed; read/put_counter.js form 'by')
  if (/^destroy the other creature at end of combat$/.test(w) && a && a.trigger && /^(?:block|becomes_blocked)$/.test(a.trigger.event)) {
    const L = a.effects || [], nx = L[L.indexOf(e) + 1];
    const cf = !!(nx && nx.op === 'put_counter' && /^at the beginning of the next end step, if that creature was destroyed this way$/i.test(String((nx.condition && nx.condition.text) || '').trim().replace(/[.,]$/, '')));
    return set('later', { when: 'combat', of: 'other', targets: false, condRead: true, counterFirst: cf ? { kind: String(nx.counter_kind || '+1/+1').toLowerCase(), n: 1 } : null });
  }
  // T326: "When this creature dies, destroy all permanents at the beginning of the next end step." (Bearer of the Heavens): a
  // delayed trigger (603.7) that destroys every permanent on the battlefield as it resolves (effects.js later 'all')
  if (/^destroy all permanents at the beginning of the next end step$/.test(w) && f.all && !(f.types || []).length && !f.controller && !f.text) return set('later', { when: 'end', of: 'all' });
  // c5 (Defiant Vanguard): "When this creature blocks, at end of combat, destroy it and all creatures it blocked this turn.": itself and the
  // attackers it blocks, later (effects.js later 'self_blocked'; the block pairs as the trigger resolves, Table blockingAtts)
  if (/^at end of combat, destroy it and all creatures it blocked this turn$/.test(w) && a && a.trigger && a.trigger.event === 'block') return set('later', { when: 'combat', of: 'self_blocked', targets: false });
  // c5 (Silent Assassin): "Destroy target blocking creature at end of combat": the target, chosen now, destroyed later (603.7; effects.js later 'target')
  if (/^destroy target blocking creature at end of combat$/.test(w) && /^blocking creature$/.test(lc(f.text || '').trim()) && a && a.kind === 'activated') return set('later', { when: 'combat', of: 'target', targets: true });
  // c5 (Battering Ram): "Whenever this creature becomes blocked by a Wall, destroy that Wall at end of combat": the blocker (block-events.js evt.other), later
  if (/^destroy that wall at end of combat$/.test(w) && a && a.trigger && a.trigger.event === 'becomes_blocked' && (f.sub || []).some(x => /^wall$/i.test(x))) return set('later', { when: 'combat', of: 'other', targets: false });
  /* c5c34c (Simic Basilisk): the granted "whenever this creature deals combat damage to a creature, destroy that creature at end of combat": the damaged creature (the event's), later */
  if (/^destroy that creature at end of combat$/.test(w) && /\bgains "whenever this creature deals combat damage to a creature, destroy that creature at end of combat\.?"\.?$/.test(at)) return set('later', { when: 'combat', of: 'event' });
  { const bz = /^at the beginning of the next end step, destroy that creature if it attacked this turn$/.exec(w);
    if (bz && /\btarget creature\b/.test(at)) return set('later', { when: 'end', of: 'target', ifAttacked: true, condRead: true }); }
  { const m = /^(?:you may )?destroy (it|that creature|that permanent|them|those creatures|this creature|this artifact|the other creature|it and this creature)(?: at (end of combat|the beginning of the next end step))?$/.exec(w);
    const c = /^(?:at )?(end of combat|the beginning of the next end step)$/.exec(cond);
    if (m && (m[2] || c)) {
      if (m[1] === 'them' || m[1] === 'those creatures') return unread(w);
      // e3e415 (Goblin Sappers): "Destroy it and this creature at end of combat": the ability's target and its source (effects.js later)
      if (m[1] === 'it and this creature') { if (!/\btarget\b/.test(at.slice(0, Math.max(0, at.indexOf(w.slice(0, 12)))))) return unread(w); return set('later', { when: /combat/.test(m[2] || c[1]) ? 'combat' : 'end', of: 'target_self', condRead: !!c }); }
      // P13b: "destroy this creature / this artifact at end of combat / at the beginning of the next end step" (Arrogant
      // Bloodlord, Crazed Armodon, Rocket Launcher): the source; "destroy the other creature at end of combat" (Venom): the
      // other creature of the block pair (block-events.js evt.other). A later "destroyed this way" (Infinite Authority) is not read.
      if (m[1] === 'this creature' || m[1] === 'this artifact') return set('later', { when: /combat/.test(m[2] || c[1]) ? 'combat' : 'end', of: 'self', condRead: !!c });
      if (m[1] === 'the other creature') {
        if (/\bdestroyed this way\b/.test(at) || !/\bblocks or becomes blocked by\b/.test(at)) return unread(w);
        return set('later', { when: /combat/.test(m[2] || c[1]) ? 'combat' : 'end', of: 'other', condRead: !!c }); }
      // whose: the token the ability just made, the target it named, or the trigger's object
      const before = at.slice(0, Math.max(0, at.indexOf(w.slice(0, 12))));
      const of = m[1] === 'it' && /\bcreate\b/.test(before) ? 'made' : /\btarget\b/.test(before) ? 'target' : 'event';
      return set('later', { when: /combat/.test(m[2] || c[1]) ? 'combat' : 'end', of, condRead: !!c }); }
    if (/\bat (?:end of combat|the beginning of (?:the|your) next (?:end step|upkeep))\b/.test(w)) return unread(w); }

  // T148: the data's note on the trigger's object, "that creature (the blocker)", "it (the entering permanent)", "it (the creature
  // that dealt damage to you)": the anaphor of a trigger's own event (removal() destroys ctx.evt.obj), not a filter
  if (f.text && !rd.targets && a && a.trigger && /^(?:that creature|it) \([a-z ]+\)$/.test(lc(f.text)) && /^(?:you may )?destroy (?:that creature|it)(?:\. it can'?t be regenerated)?$/.test(w)) rd.dropText = true;
  // T269: a delayed trigger's "destroy that creature" about the event's creature ("until end of turn, whenever a creature deals
  // combat damage to you, destroy that creature": Right of Vengeance; cards.js delayedGrant), its data note "that creature that
  // dealt combat damage to you": the anaphor of the delayed trigger's event, not a filter
  if (f.text && !rd.targets && /^(?:that )?creature that [a-z ]+$/.test(lc(f.text)) && /^(?:you may )?destroy that creature\b/.test(w)
      && /\buntil (?:end of turn|your next turn), whenever (?:a|an) (?:[a-z]+ )?creature [^,]*, (?:you may )?destroy that creature\b/.test(at)) rd.dropText = true;
  // T217: "Each creature with mana value X or less loses all abilities until end of turn. Destroy those creatures." (Day of Black
  // Sun): "those creatures" are every one the effect before it named (no target, the same filter): that filter, read again
  if (f.all && /^those creatures$/.test(lc(f.text)) && !rd.targets && a && /^destroy those creatures$/.test(w)) {
    const L = listOf(a.effects, []), pv = L[L.indexOf(e) - 1], pf = pv && pv.target && pv.target.object;
    if (pv && pv.op === 'restriction' && pf && pf.all && JSON.stringify(pf.types) === JSON.stringify(f.types) && !pf.controller && !(pv.target.n_targets)) {
      if (!e.rdThose) { Object.defineProperty(e, 'rdThose', { value: true, enumerable: false }); e.target = Object.assign({}, e.target, { object: Object.assign({}, pf) }); }
      const q = pf.text ? qualifierUnread(pf) : null; if (q) return unread('qualifier: ' + q);
      return set('permanent', { anaphor: null }); }
  }
  if (e.rdThose && f.all) return set('permanent', { anaphor: null });
  // T134: the data's own note naming the trigger's object ("that creature (the one dealt combat damage)") with no target in the
  // ability: the anaphor below is the event's object (removal), the note is no filter
  { const tm = /^that (creature|permanent|land|artifact|enchantment)(?: \([^)]*\))?$/.exec(lc(f.text));
    if (tm && !rd.targets && !f.all && new RegExp('^(?:you may )?destroy that ' + tm[1] + '$').test(w)) rd.dropText = true; }
  // T326: "Whenever this Equipment becomes unattached from a permanent, destroy that permanent." (Captain's Hook), the data's note
  // "that permanent it became unattached from": the trigger's event object (Game#unattachCheck evt.obj, the old host)
  if (f.text && !rd.targets && !f.all && /^that permanent it became unattached from$/.test(lc(f.text)) && /^destroy that permanent$/.test(w) && /\bbecomes unattached from a permanent\b/i.test(String((a && a.text) || ''))) rd.dropText = true;
  if (rd.mvMax === 'excess' && /^(?:with )?mana value less than or equal to that amount of excess damage$/.test(lc(f.text).trim())) rd.dropText = true;   // T326 (Unleash the Inferno: the words are mvMax's)
  // T326 (Maddening Imp): "Non-Wall creatures the active player controls attack this turn if able. At the beginning of the next end step,
  // destroy each of those creatures that didn't attack this turn.": those creatures as it resolves, each that didn't attack destroyed at
  // the next end step (effects.js destroy 'later' of 'active_nonwall')
  if (/^(?:at the beginning of the next end step, )?destroy each of those creatures that didn'?t attack this turn$/.test(w) && /\bnon-wall creatures the active player controls attack this turn if able\. at the beginning of the next end step, destroy each of those creatures that didn'?t attack this turn\b/.test(at)) return set('later', { when: 'end', of: 'active_nonwall', noAttack: true, condRead: true });
  // T326 (Oracle en-Vec): "At the beginning of that turn's end step, destroy each of the chosen creatures that didn't attack this turn":
  // the choice's (read/choose.js PLEDGE, effects.js choose 'attack_pledge')
  if (/^destroy each of the chosen creatures that didn'?t attack this turn$/.test(w) && a && require('./choose').PLEDGE.test(lc(a.text || '').trim())) return set('by', { by: 'choose' });
  // (e3 Twinstrike: "those creatures" of the branch's instead are the damage's targets: the same picks, runList's instead)
  if (rd.instead && rd.branchLead && w === 'destroy those creatures' && /^those creatures$/.test(lc(f.text).trim())) { rd.dropText = true; rd.samePick = true; rd.anaphor = 'that'; return set('permanent', { anaphor: 'that' }); }
  // (a992: Sundering Titan, "When this creature enters or leaves the battlefield, choose a land of each basic land type, then destroy those
  // lands."): no target; a land of each basic type chosen as it resolves, any player's (effects.js destroy 'basic_each')
  if (/^a land of each basic land type,? chosen$/.test(lc(f.text).trim()) && /\bchoose a land of each basic land type, then destroy those lands\b/.test(lc(a && a.text))) return set('basic_each', { targets: false });
  if (f.text && !rd.dropText) { const q = qualifierUnread(rd.eachOppText !== undefined ? Object.assign({}, f, { text: rd.eachOppText }) : f); if (q) return unread('qualifier: ' + q); }
  const anaphor = /^(?:then )?(?:you may )?destroy (?:that creature|that land|that artifact|that enchantment|that permanent|that planeswalker)\b/.test(w) ? 'that'
    : /^(?:then )?(?:you may )?destroy (?:it|them)\b/.test(w) ? 'it' : null;
  if (f.types || f.or_self || f.all || f.sub || f.controller || f.text || who === 'any' || anaphor
      || /^(?:then )?(?:you may )?destroy (?:target|another target|other target|up to|all|each|any number|two target|three target|x target|this|enchanted|equipped)\b/.test(w))
    return set('permanent', { anaphor });
  return unread(w);
}

function walkAbility(a, def) {
  const list = listOf(a.effects, []);
  const ds = list.filter(e => e.op === 'destroy');
  if (!ds.length) return;
  const cl = clausesOf(a.text), used = new Set();
  for (const e of ds) { const own = lc(e.text).replace(/\.$/, ''); if (!own || !/\bdestroy/.test(own)) continue; const i = cl.findIndex((c, k) => !used.has(k) && c.includes(own.slice(0, 16))); if (i >= 0) used.add(i); }
  let k = 0;
  for (const e of ds) {
    let c = null;
    if (!/\bdestroy/.test(lc(e.text))) { while (k < cl.length && used.has(k)) k++; if (k < cl.length) { used.add(k); c = cl[k++]; } }
    read(e, a, def, c);
    const rd = e.rd, nx = list[list.indexOf(e) + 1];
    // "You gain 1 life for each creature destroyed this way" (Fumigate), "the number of creatures you controlled that were
    // destroyed this way" (Kaya's Wrath), "for each nontoken creature destroyed this way" (Blood Money): the amount of an
    // effect after it counts what this destroy put into graveyards (the data holds a plain count of creatures)
    for (const nx2 of list.slice(list.indexOf(e) + 1)) {
      const t = lc(nx2.text || (nx2.n && nx2.n.kind === 'variable' && nx2.op === 'damage' ? nx2.n.formula : '')), m = /\b(?:for each|the number of) (nontoken )?([a-z]+?)s? (you controlled |they controlled )?(?:that (?:were|was) )?(?:destroyed|put into a graveyard) this way\b/.exec(t);
      if (!m || !nx2.n || nx2.op === 'destroy' || nx2.op === 'repeat_for_each') continue;
      // house playtest A69 (Fracturing Gust: "You gain 2 life for each permanent destroyed this way"): N for each, not one
      const WN = { two: 2, three: 3, four: 4, five: 5, six: 6 }, mm = /\b(\d+|two|three|four|five|six) (?:life|damage|cards?|[a-z+\/0-9-]+ counters?) (?:on [a-z~ ]+? )?for each\b/.exec(t), mult = mm ? (WN[mm[1]] || +mm[1]) : 1;
      if (m[3] === 'they controlled ') { nx2.n = Object.assign({ kind: 'destroyed_way', perPlayer: true, noun: m[2] }, mult > 1 ? { mult } : {}); continue; }   // Deadly Tempest: each player's own (c5 Builder's Bane: the damage's formula, the data giving it no words)
      nx2.n = Object.assign({ kind: 'destroyed_way', yours: !!m[3], nontoken: !!m[1], noun: m[2] }, mult > 1 ? { mult } : {});
    }
    // "Each player chooses …": the choose before a 'rest' destroy is that destroy's (it chooses what is kept)
    const pv = list[list.indexOf(e) - 1];
    if (rd && rd.form === 'rest' && pv && pv.op === 'choose') pv.rdBy = 'destroy';
    // the rider as the next effect of the same list ("Destroy target creature. It can't be regenerated.")
    if (rd && nx && nx.op === 'restriction' && RIDER_ONLY.test(lc(nx.text))) { rd.noRegen = true; rd.regenNext = true; }
  }
}

// T129: "It / They can't be regenerated." filed as a card-level restriction (Pillage, Shatterstorm, Consume the Meek, Wave of
// Terror) instead of the next effect: the rider belongs to the ability whose printed sentence comes right before it. Its destroy
// effects get e.noRegenCard (classify reads it into rd.noRegen). Returns that ability, or null.
function riderAbility(r, def) {
  const rt = lc(r && r.text).trim();
  if (!def || !RIDER_ONLY.test(rt)) return null;
  const txt = lc(def.text).replace(/\s+/g, ' ');
  const abil = [].concat(def.abilities || []).map(a => a && (a.a || a)).filter(a => a && (a.effects || []).some(e => e && e.op === 'destroy'));
  const hits = abil.filter(a => { const at = lc(a.text).trim().replace(/\.?$/, '.'); return at.length > 1 && (txt.includes(at + ' ' + rt.replace(/\.?$/, '')) || at.includes('. ' + rt.replace(/\.?$/, ''))); });
  return hits.length === 1 ? hits[0] : null;
}
function markCardRider(def) {
  for (const r of def.restrictions || []) { const a = riderAbility(r, def); if (!a) continue; for (const e of a.effects || []) if (e && e.op === 'destroy') { e.noRegenCard = true; if (e.rd) e.rd.noRegen = true; } }
}
function parse(def) {
  markCardRider(def);
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities']) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walkAbility(a, def); }
}

module.exports = { PILE_DESTROY, BEND_ALL, parse, read, clausesOf, NO_REGEN, RIDER_ONLY, riderAbility };
