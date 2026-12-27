'use strict';
// Reader for the part tap (P20, 9 Dec): every wording decision about a "tap" effect is made here, once, when the card is
// loaded. The handler (effects.js OPS.tap) reads only the fields written under `e.rd`:
//
//   key, own, words   what it was read from (its own words, or the ability's clause when the data gave it none)
//   form   'self'       this permanent ("tap this creature", "tap ~", "tap it" about the source itself)
//          'target'     target permanents (chosen as the spell or ability is put on the stack): `n`, `upTo`, `x`
//          'all'        every permanent of a kind: `whose` 'you' | 'opp' (your opponents') | 'any' (everyone's) | 'player'
//                       (the target player's / that player's: the effect's who, rewritten by runList's player choice)
//          'event'      the trigger's object ("tap that creature", "tap it" in a trigger with no target)
//          'aimed'      what an earlier effect of the same ability targeted ("Tap target creature. … tap it" / "… and tap it")
//          'attached'   the permanent this Aura / Equipment is attached to ("tap enchanted creature")
//          'own_choice' "you may tap N untapped <kind> you control" (no target: chosen as it resolves; Raff Capashen)
//          'by'         read and done elsewhere (`by`: 'enters_tapped' = Game#_entersTapped / rules.js; 'cost' = an
//                       additional cost the cost code pays)
//          'unread'     not understood: the handler records a gap and does nothing
//   n        how many targets (the data's n_targets wins)       upTo   "up to N" / "any number of"
//   x        "tap X target …": X targets                         may    "you may tap"
//   toggle   "tap or untap": the chooser picks tap or untap for each (701.26)
//   untappedOnly "tap target untapped creature": only an untapped one is a legal target
//   other    "another target …"                                  whose  for 'all' (above); for 'target' 'you' | 'opp' | 'any'
//   freeze   "It / They don't untap during its / their controller's next untap step" in its own words
//   freezeNext the next effect is that sentence (read/restriction.js freezeNext): the handler freezes what it tapped
//   unread   the words, when not understood

const { lc, num, assign, listOf } = require('./clauses');
const VERB = /(?:^|[^a-z{])tap(?:s)?\b(?! (?:an? |\w+ )?untapped (?:\w+ )*you control:)/;
const FREEZE = /\b(?:it|they|that creature|those creatures|that permanent|those permanents|each of them) (?:doesn'?t|don'?t) untap during (?:its|their) controller(?:'s|s'|s)? next untap steps?\b/;

function read(e, a, def, cl) {
  if (!e || (e.op !== 'tap')) return null;
  const own = lc(e.text).replace(/\.$/, '');
  const f = (e.target && e.target.object) || {};
  const key = own + '|' + lc(a && a.text).length + '|' + ((e.target && e.target.who) || '') + '|' + (f.text || '') + '|' + (e.target && e.target.n_targets || '');
  // (T326: not an unread reading of an effect with no words of its own: a granted ability's effects are read again with the
  // quoted words, read/grant_ability.js readGranted; Pathway Arrows)
  if (e.rdBy === 'gain_control') { e.rd = { key, own, form: 'by', by: 'gain_control' }; return e.rd; }   // c5c34c (Rohgahh of Kher Keep: read/gain_control.js named_tapped)
  if (e.rdBy === 'damage') { e.rd = { key, own, form: 'by', by: 'damage' }; return e.rd; }   // trip3 (Master of the Wild Hunt): the pack's damage taps them (read/damage.js pack_hunt)
  if (e.rd && (e.rd.key === key || (e.rd.form && (!own ? e.rd.form !== 'unread' : e.rd.own === own)))) return e.rd;
  if (/^at the beginning of your upkeep, unless you pay \{b\}\{b\}\{b\}, tap this creature and sacrifice a land of an opponent's choice\.?$/.test(lc(a && a.text).trim())) { e.rd = { key, own, form: 'by', by: 'hordes', condRead: true }; return e.rd; }   // c5c34c (Demonic Hordes: read/sacrifice_forced.js 'hordes' does it)
  // e3 (Pygmy Hippo): "you may have defending player activate a mana ability of each land they control and lose all unspent mana": each
  // of that player's untapped lands tapped for its mana, then their pool emptied (effects.js tap 'drain_lands': ctx.manaLostWay for the
  // {C} added at the next main phase; the restriction after it is "if you do")
  if (own === 'you may have defending player activate a mana ability of each land they control and lose all unspent mana' && lc(a && a.text).includes('you may have defending player activate a mana ability of each land they control and lose all unspent mana. if you do, this creature assigns no combat damage this turn and at the beginning of your next main phase this turn, you add an amount of {c} equal to the amount of mana that player lost this way')) { e.rd = { key, own, form: 'drain_lands', may: true }; return e.rd; }
  // e3 (Raiding Party): "Each player may tap any number of untapped white creatures they control. For each creature tapped this way,
  // that player chooses up to two Plains. Then destroy all Plains that weren't chosen this way by any player.": each player taps white
  // creatures to keep two Plains apiece (effects.js tap 'tap_keep': ctx.keptWay); the choice is this one's, the destroy reads ctx.keptWay
  if (own === 'each player may tap any number of untapped white creatures they control' && lc(a && a.text).includes("each player may tap any number of untapped white creatures they control. for each creature tapped this way, that player chooses up to two plains. then destroy all plains that weren't chosen this way by any player")) { e.rd = { key, own, form: 'tap_keep', colour: 'W', per: 2, sub: 'plains' }; return e.rd; }
  if (cl === undefined && a && Array.isArray(a.effects) && listOf(a.effects, []).includes(e)) {
    walkAbility(a, def);
    if (e.rd && e.rd.key === key) return e.rd;
  }
  const words = (VERB.test(own) ? own : lc(cl || own)).replace(/\.$/, '');
  const rd = { key, own, words, form: null };
  e.rd = rd;
  classify(e, rd, words, lc(a && a.text), a, def);
  return rd;
}

// The filter a "tap target <noun>" names when the data gave no object (Dream's Grip, Gigadrowse).
function nounOf(w) {
  const m = /\btap (?:up to \w+ |\w+ )?(?:other |another )?target (untapped )?(artifact or creature|creature or land|artifact, creature, or land|nonland permanent|permanents?|artifacts?|creatures?|lands?)\b/.exec(w);
  if (!m) return null;
  const n = m[2].replace(/s$/, '');
  if (n === 'nonland permanent') return { types: ['permanent'], text: 'nonland' };
  if (/ or /.test(n)) return { types: n.split(/, or |, | or /).map(x => x.trim()) };
  return { types: [n] };
}

function classify(e, rd, w0, at, a, def) {
  let w = w0;
  const f = (e.target && e.target.object) || {}, who = (e.target && e.target.who) || null;
  const set = (form, extra) => { rd.form = form; Object.assign(rd, extra || {}); return rd; };
  // T326 (Teferi, Who Slows the Sunset +1): the untap before it chooses and taps these (read/untap.js chosen_split)
  if (/^tap the chosen permanents you don'?t control$/.test(w) && /^(?:\+1: )?choose up to one target artifact, up to one target creature, and up to one target land\. untap the chosen permanents you control\. tap the chosen permanents you don'?t control\./.test(at)) return set('by', { by: 'untap' });
  const unread = why => { rd.unread = why || w || '(no words)'; return set('unread'); };
  // c5 (Rhystic Deluge): "tap target creature unless its controller pays {1}": as it resolves the controller may pay to keep it
  // untapped (effects.js tap rd.ctlTax, Table#payTax; the bounce's T217 reading)
  { const ut = /^(tap target [a-z ]+?) unless its controller pays ((?:\{\d+\})+)$/.exec(w);
    if (ut) { rd.ctlTax = (ut[2].match(/\d+/g) || []).reduce((x, y) => x + +y, 0); rd.condRead = true; w = ut[1]; } }
  // t326 (Vectis Dominator): "tap target creature unless its controller pays 2 life": as it resolves the controller may pay the life to
  // keep it untapped (119.4: only with that much life; effects.js tap rd.ctlLife, as Blood Clock's unlessLife: the AI pays while it keeps 10)
  { const ul = /^(tap target [a-z ]+?) unless its controller pays (\d+) life$/.exec(w);
    if (ul && +ul[2] > 0) { rd.ctlLife = +ul[2]; rd.condRead = true; w = ul[1]; } }
  // e2 (Wall of Stolen Identity): "tap the copied creature and it doesn't untap … for as long as you control this creature": the creature
  // the copier copied (the trigger's evt.copied, Game#_entered); the freeze is the restriction beside it
  // e2 (Arena): "Tap target creature you control and target creature of an opponent's choice they control. Those creatures fight each
  // other.": both taps are the fight's (read/fight.js readThose vs 'opp_choice', effects.js fight tapBoth)
  if (/\btap target creature you control and target creature of an opponent's choice they control\. those creatures fight each other\b/.test(at)) return set('by', { by: 'fight' });
  if (/^tap the copied creature\b/.test(w) && /\bas a copy of\b/.test(lc((def && def.text) || ''))) return set('copied');
  // T326 (Midnight Crusader Shuttle): "If you gain control of a creature this way, tap it, and it's attacking that player.": the creature the
  // control change before it took (ctx.last), tapped and put into the attack on the player who faced the choice (effects.js tap 'taken_attack')
  if (/^(?:if you gain control of a creature this way, )?tap it, and it'?s attacking that player\.?$/.test(w) && /\byou gain control of a creature of your choice that player controls until end of turn\. if you gain control of a creature this way, tap it, and it'?s attacking that player\b/.test(at)) return set('taken_attack');
  // T326 (Fell Beast's Shriek): "Each opponent chooses a creature they control. Tap and goad the chosen creatures.": each opponent's
  // choice made here, those tapped (effects.js tap 'opp_choice'; the goad beside it reads them as ctx.last)
  if (/^tap and goad the chosen creatures$/.test(w) && /\beach opponent chooses a creature they control\. tap and goad the chosen creatures\b/.test(at)) return set('opp_choice', { type: 'creature' });
  // read elsewhere: "enters tapped" (a replacement Game#_entersTapped reads, 614.1c) and a bare "tapped" the data split off
  // T326: "When you lose control of the creature, tap it" beside "gain control of … until end of turn" (Ray of Command): the
  // control effect's (read/gain_control.js tapOnLose)
  if ((/^when you lose control of (?:the|that) (?:creature|artifact), tap it$/.test(w) || (/^tap it$/.test(w) && e.condition && /^when you lose control of (?:the|that) (?:creature|artifact)\.?$/i.test(String(e.condition.text || '').trim()))) &&   // (T326 Magus of the Unseen: the words split from their condition)
      a && (a.effects || []).some(x => x && x.op === 'gain_control' && ((x.rd && !x.rd.unread ? x.rd : require('./gain_control').read(x, a, def)) || {}).tapOnLose)) return set('by', { by: 'gain_control', condRead: true });
  if (/\benters? (?:the battlefield )?tapped\b|^tapped$|\benters? (?:the battlefield )?(?:tapped and )?attacking\b/.test(w) || (a && a.kind === 'replacement' && /\btapped\b/.test(w))) return set('by', { by: 'enters_tapped' });
  if (!w && /\benters? (?:the battlefield )?tapped\b/.test(at)) return set('by', { by: 'enters_tapped' });
  if (/^tap all lands in the other piles$/.test(w) && a && require('./destroy').BEND_ALL.test(lc(a.text || '').trim())) return set('by', { by: 'destroy' });   // T326 (Bend or Break: destroy 'bend_piles')
  // T326 (Drain Power): "Target player activates a mana ability of each land they control": the add_mana after it does it (its
  // 'drain_lands', read/add_mana.js)
  if (/^target player activates a mana ability of each land they control$/.test(w) && a && /\bthen that player loses all unspent mana and you add the mana lost this way\b/.test(lc(a.text || ''))) return set('by', { by: 'add_mana' });
  if (!w) return unread('(no words)');
  w = w.replace(/^(?:if you do|when you do|then|and),? /, '').replace(/^if [^,]+, (?=(?:you may )?tap\b)/, '');
  rd.may = /\byou may tap\b/.test(w);
  rd.toggle = /\btap or untap\b/.test(w);
  rd.freeze = FREEZE.test(w);
  // T326 (Triton Tactics): "At this turn's next end of combat, tap each creature that was blocked by one of those creatures this turn
  // and it doesn't untap during its controller's next untap step": a delayed tap (603.7) of the attackers the spell's targets blocked
  // this turn (Table blockedThisTurn; effects.js tap 'blocked_by_those')
  if (/^at this turn'?s next end of combat, tap each creature that was blocked by one of those creatures this turn(?: and it doesn'?t untap during its controller'?s next untap step)?$/.test(w) && /\btarget creatures?\b/.test(at)) return set('blocked_by_those', { condRead: true });
  rd.upTo = !!(e.target && e.target.up_to) || /\bup to (?:\w+|x) (?:other )?(?:target|untapped)\b|\bany number of (?:other )?target\b/.test(w);
  { const tc = require('./target_count').range(w); if (tc && tc.min > 0) { rd.upTo = false; rd.min = tc.min; } }   // T262: "one or two target" is at least one (601.2c), not "up to two"
  rd.x = /\btap (?:up to )?x target\b/.test(w);
  rd.other = !!f.other || /\b(?:another|other) target\b/.test(w);
  rd.untappedOnly = /\btarget untapped\b/.test(w);
  { const m = /\btap (?:up to )?(\w+) (?:other )?target\b/.exec(w); rd.n = (e.target && e.target.n_targets) || (m ? num(m[1]) : null) || null; }
  // words with no field here
  // "tap up to X target creatures, where X is the number of times this creature has mutated" (Archipelagore): X is the
  // effect's own number (e.n, F.quantity), `xQty`
  if (/, where x is [^,]+$/.test(w) && e.n && (e.n.kind === 'variable' || e.n.kind === 'x') && e.n.formula) { w = w.replace(/, where x is [^,]+$/, ''); rd.xQty = true; }
  // T145: "for each opponent, tap up to one target <noun> that player / that opponent controls" (Hammers of Moradin, Omega):
  // one target per opponent, each among that opponent's permanents (eachOpp; effects.js tapPicks)
  // (tw, Reverend Mother Jessica: "… that player controls with lesser power and goad it": power less than this creature's as it
  // resolves (effects.js tap rd.lessPow); the goad is read/goad.js's, of what this tapped)
  { const m = /^for each opponent, (tap up to one target (?:untapped )?(?:artifact or creature|creature or land|nonland permanent|permanent|artifact|creature|land)) that (?:player|opponent) controls( with lesser power)?( and goad it)?$/.exec(w);
    if (m && nounOf(m[1]) && (!m[2] || /creature$/.test(m[1]))) return set('target', { whose: 'opp', eachOpp: true, upTo: true, n: 1, filter: nounOf(m[1]), lessPow: !!m[2] || undefined }); }
  // T147: "tap this creature unless you pay 1 life / {3} / {E} / sacrifice another creature" (Carnophage, Heavyweight Demolisher,
  // Electrozoa, Apocalypse Demon): the effect's condition is that "unless" and effects.js run pays it (UNLESS_COST / unlessPick,
  // the controller's choice) before the tap; the tap itself is the words before it
  { const B = require('./branch'), cond = lc(e.condition && e.condition.text).replace(/\.$/, ''), um = / unless you [^,]+$/.exec(w);
    if (um && cond && cond === um[0].trim() && (B.UNLESS_COST.test(cond) || (B.unlessPick(cond) && !B.unlessPick(cond).powerSum))) { w = w.slice(0, um.index).replace(/^at the beginning of [^,]+, /, ''); rd.unlessRun = true; } }
  // T224: "At the beginning of each player's upkeep, that player taps an untapped artifact, creature, or land they control for each
  // fade counter on this artifact" (Tangle Wire): the active player's choice, one per counter on the source (all they have when fewer)
  { const m = /^that player taps an untapped ((?:artifact|creature|land)(?:, (?:artifact|creature|land))*,? or (?:artifact|creature|land)|artifact|creature|land) they control for each ([a-z]+) counter on this (?:artifact|creature|enchantment|permanent)$/.exec(w);
    if (m && /^at the beginning of each player'?s upkeep, /.test(at)) return set('own_choice', { n: 'ctr', ctr: m[2], kind: { types: m[1].split(/,? or |, /).filter(Boolean) }, byActive: true, asMany: true }); }
  // (e2: "of the chosen type" after the ability's own type choice, Turnabout's "Choose artifact, creature, or land.": filter.js
  // reads src.chosenCardType; any other "chosen" stays unread)
  const chosenOk = /\bof the chosen type\b/.test(w) && /(?:^|\. )choose (?:artifact|battle|creature|enchantment|land|planeswalker)(?:, [a-z]+)*,? or [a-z]+\./.test(at);
  // c5c34c (Monsoon): "At the beginning of each player's end step, tap all untapped Islands that player controls and this enchantment deals X
  // damage to the player, where X is the number of Islands tapped this way": the active player's (effects.js tap pool 'active'); the damage is
  // the next effect's (ctx.tappedWay)
  if (/^tap all untapped islands that player controls and this enchantment deals x damage to the player, where x is the number of islands tapped this way$/.test(w) && a && a.trigger && a.trigger.event === 'end_step' && a.trigger.controller_scope === 'any') return set('all', { whose: 'active', filter: null });
  if (/\bunless\b|\bfor each\b|\bat random\b|\bpiles?\b/.test(w) || (/\bchosen\b/.test(w) && !chosenOk) || /\bpiles?\b|\bwhere x is\b|\bactivates? a mana ability\b|\bdidn'?t attack\b(?! this turn$)|\bhas the greatest\b/.test(w)) return unread(w);
  // "you may tap N untapped <kind> you control" (no target): an optional choice of your own as it resolves
  // (T147: "another untapped Merfolk you control" / "two other untapped creatures you control", Meanders Guide, Gravelgill
  // Scoundrel, Tidal Terror: never this permanent, which own_choice never offers)
  // c5c34c (Augusta, Dean of Order): "Whenever you attack, untap each creature you control, then tap any number of untapped creatures
  // you control." (the data drops "untapped"): any of them, chosen as it resolves; the AI taps its attackers (its other tapped
  // creatures get +1/+0, the untapped +0/+1: effects.js own_choice pick 'attackers')
  if (/^(?:then )?tap any number of (?:untapped )?creatures you control$/.test(w) && /\bwhenever you attack, untap each creature you control, then tap any number of (?:untapped )?creatures you control\b/.test(at)) return set('own_choice', { n: 'any', kind: { types: ['creature'] }, may: false, pick: 'attackers' });
  // c5 (Redcap Raiders): "you may tap an untapped non-Human creature you control": one, never this one (filter.js "non-<type>")
  { const nm = /^you may tap an untapped non-([a-z]+) creature you control$/.exec(w); if (nm) return set('own_choice', { n: 1, kind: { types: ['creature'], text: 'non-' + nm[1] }, may: true }); }
  { const m = /^(?:you may )?tap (\w+|any number of|another)(?: other)? untapped ([a-z ,/]+?) you control$/.exec(w);
    if (m && !/\btarget\b/.test(m[0])) {
      const n = m[1] === 'any number of' ? 'any' : m[1] === 'x' ? 'x' : m[1] === 'another' ? 1 : num(m[1]);   // (T27: "you may tap X untapped Myr you control", Myr Battlesphere: X is how many are tapped, ctx.x)
      if (n == null) return unread(w);
      const kind = m[2].replace(/s$/, '').replace(/ies$/, 'y');
      const filt = { creature: { types: ['creature'] }, artifact: { types: ['artifact'] }, land: { types: ['land'] }, 'artifacts and/or creature': { types: ['artifact', 'creature'] }, 'artifact and/or creature': { types: ['artifact', 'creature'] } }[kind]
        || (/^[a-z]+$/.test(kind) ? { sub: [kind[0].toUpperCase() + kind.slice(1)] } : null)
        // T326: "any number of untapped Vampire creatures you control" (Urge to Feed): a creature subtype and the type
        || ((x => x ? { types: ['creature'], sub: [x[1][0].toUpperCase() + x[1].slice(1)] } : null)(/^([a-z]+) creature$/.exec(kind)));
      if (!filt) return unread(w);
      // tw (Yotia Declares War II: "Tap any number of untapped artifacts you control. When you do, this Saga deals that much damage to …"):
      // the number tapped is the reflexive trigger's "that much" (effects.js tap ctx.amount)
      const amountWay = n === 'any' && /\btap any number of untapped [a-z ,/]+ you control\. when you do, [^.]*\bthat (?:much|many)\b/.test(at) || undefined;
      return set('own_choice', { n, kind: filt, may: /^you may\b/.test(w) || rd.may, amountWay });
    } }
  // this permanent
  if ((f.or_self && !f.types && !f.sub) || /^(?:you may )?tap (?:this (?:creature|artifact|land|permanent|enchantment|vehicle)|~)$/.test(w)) return set('self');
  // the permanent this is attached to
  if (/^(?:you may )?tap (?:enchanted|equipped) (?:creature|permanent|land|artifact)$/.test(w) || /^(?:enchanted|equipped) (?:creature|permanent|land)$/.test(lc(f.text))) return set('attached');
  // T326 day A (Trap the Trespassers): "… put that many stun counters on it, then tap it." after a vote: the put_counter's own
  // (read/put_counter.js votes_each tapAfter taps each voted-for permanent)
  if (/^(?:then )?tap it$/.test(w) && /\bfor each (?:creature|permanent) with one or more votes, put that many [a-z]+ counters on it, then tap it\b/.test(at)) return set('by', { by: 'votes_each' });
  // T326 (Jon Irenicus, Shattered One): "target opponent gains control of up to one target creature you control. Put two +1/+1 counters on
  // it and tap it.": the creature just given (ctx.last: a new object on its new controller's side)
  if (/^put (?:a|an|one|two|three|four|five) [+\-\d\/a-z]+ counters? on it and tap it$/.test(w) && /\btarget opponent gains control of up to one target creature you control\. put [a-z]+ [+\-\d\/a-z]+ counters? on it and tap it\b/.test(at)) return set('given');
  // "tap it" / "tap that creature": the target an earlier effect named, or the trigger's object
  { const m = /^(?:you may )?(?:and )?tap (it|that creature|that permanent|that land|that artifact|them|those creatures)(?: and (?:put|it|goad)\b.*)?$/.exec(w);
    if (m && !(e.target && e.target.n_targets && /\btarget\b/.test(w))) {
      if (f.or_self && !f.types) return set('self');
      // an activated ability with nothing aimed before: "it" is the source (Tyvar, the Pummeler: "… Tyvar gains indestructible
      // until end of turn. Tap it.")
      const pre = at.split(m[0].slice(0, 8))[0] || '';
      if (a && a.kind === 'activated' && !/\btarget\b/.test(pre.slice(pre.indexOf(':') + 1)) && /^(?:it)$/.test(m[1])) return set('self');
      return set(/\btarget\b/.test(at.split(m[0].slice(0, 8))[0] || '') ? 'aimed' : 'event', { plural: /them|those/.test(m[1]) });
    } }
  // T326: "Tap each creature dealt damage this way." (Aurelia's Fury): the creatures the damage before it in the same ability
  // really hit (effects.js ctx.dealtTo), as restriction.js's dealtWay; not a filter
  if (f.all && /^dealt damage this way$/.test(lc(f.text).trim()) && (f.types || []).join() === 'creature' && a && Array.isArray(a.effects) && a.effects.slice(0, Math.max(0, a.effects.indexOf(e))).some(p => p && p.op === 'damage')) return set('dealt_way');
  { const q = /\b(?:defending player|that player|enchanted|equipped|attacking|blocking) /.test(lc(f.text)) && !/\bwith|without|that\b/.test(lc(f.text)) ? null : qualifierUnread(f); if (q) return unread('qualifier: ' + q); }
  // T326 (Regna's Sanction): "Each opponent chooses one untapped creature they control, then taps the rest.": each of those players
  // keeps one of their untapped creatures and taps the others (effects.js tap 'keep_one')
  { const m = /^each (opponent|player) chooses (?:one|an?) untapped (creature|land|artifact|permanent) they control,? then taps the rest$/.exec(w);
    if (m) return set('keep_one', { whose: m[1] === 'opponent' ? 'opp' : 'any', type: m[2] }); }
  // every permanent of a kind
  if (f.all || /^(?:you may )?tap all\b|^(?:you may )?tap each\b/.test(w)) {
    const whose = /\byour opponents control\b|\ban opponent controls\b|\beach opponent controls\b|\bdefending player controls\b/.test(w) || f.controller === 'opp' ? 'opp'
      : /\b(?:target player|that player|target opponent|chosen player) controls\b/.test(w) || who === 'target_player' || who === 'target_opponent' ? 'player'
        : f.controller === 'you' || /\byou control\b/.test(w) ? 'you' : 'any';
    // T3 (Torrent Elemental: "Whenever this creature attacks, tap all creatures defending player controls."): the player the attacker
    // attacks (effects.js tap pool 'defending': the attack event's player)
    if (/^tap all creatures defending player controls$/.test(w) && a && a.trigger && a.trigger.event === 'attack') return set('all', { whose: 'defending', filter: null });
    // c5c34c (Pretender's Claim: "Whenever enchanted creature becomes blocked, tap all lands defending player controls."): the player
    // the enchanted creature attacks (effects.js tap pool 'defending_host': filter.js defendingGame)
    if (/^tap all lands defending player controls$/.test(w) && a && a.trigger && a.trigger.event === 'becomes_blocked' && def && def.isAura) return set('all', { whose: 'defending_host', filter: null });
    if (/\bdefending player\b/.test(w)) return unread(w);
    // c5c34c (Feint): "Tap all creatures blocking target attacking creature": that attacker is the target (effects.js tap
    // 'blockers_of_aim': its blockers tapped, ctx.last the attacker for "that creature" after it)
    if (/^tap all creatures blocking target attacking creature$/.test(w)) return set('blockers_of_aim', { whose: 'any', filter: null });
    return set('all', { whose, filter: f.types || f.sub || f.text || f.colors ? null : allNoun(w) });
  }
  // targets
  if (/\btarget\b/.test(w) || (e.target && e.target.n_targets)) {
    const whose = f.controller === 'opp' || /\b(?:an opponent|your opponents) controls?\b|\byou don'?t control\b/.test(w) ? 'opp' : f.controller === 'you' || /\byou control\b/.test(w) ? 'you' : 'any';
    // (c5c34c Delirium: "Tap target creature that player controls. That creature deals …": the creature tapped is "that creature",
    // ctx.last for the damage after it, read/damage.js)
    if (/\bdefending player controls\b|\bthat player controls\b/.test(w)) return set('target', Object.assign({ whose: 'opp', ofPlayer: /\bdefending player\b/.test(w) ? 'defending' : 'that', filter: Object.keys(f).length ? null : nounOf(w) }, /^tap target creature that player controls\. that creature deals\b/.test(lc(a && a.text)) ? { lastSet: true } : {}));
    if (!f.types && !f.sub && !nounOf(w) && !f.text) return unread(w);
    return set('target', { whose, filter: f.types || f.sub || f.text ? null : nounOf(w) });
  }
  return unread(w);
}
// "tap all creatures" with no object in the data
function allNoun(w) {
  const m = /\btap all (non-?[a-z]+ )?([a-z]+?)s?\b/.exec(w);
  if (!m) return null;
  const T = ['creature', 'land', 'artifact', 'permanent', 'enchantment'];
  return T.includes(m[2]) ? { types: [m[2]] } : null;
}

// effects inside a mode of a modal ("Choose one — tap …; or untap …", Twiddle): the modal chooses tap or untap, not the effect
const TOGGLE_THAT = /^(?:you may )?tap or untap (?:it|that creature|that permanent)$/;
function inModes(effs, out, inside) {
  for (const e of effs || []) { if (!e || typeof e !== 'object') continue; if (inside) out.add(e); inModes(e.sub, out, inside); inModes([].concat(e.then || []), out, inside); inModes([].concat(e.else || []), out, inside); if (e.modes && e.modes.options) for (const o of e.modes.options) inModes([].concat(o), out, true); }
  return out;
}

function walkAbility(a, def) {
  const map = assign(a, 'tap', VERB);
  const list = listOf(a.effects, []);
  const moded = inModes(a.effects, new Set(), false);
  for (const [e, { clause: cl0 }] of map) {
    // c5 (Vedalken Anatomist): "You may tap or untap that creature." filed as a modal of a tap and an untap: the mode's own verb
    // on the creature named before (the modal picks which, 701.26)
    const clause = moded.has(e) && TOGGLE_THAT.test(lc(cl0 || e.text || '').replace(/\.$/, '')) ? lc(cl0 || e.text || '').replace(/\.$/, '').replace('tap or untap', 'tap') : cl0;
    read(e, a, def, clause);
    const rd = e.rd, nx = list[list.indexOf(e) + 1];
    if (!rd) continue;
    if (moded.has(e) && rd.toggle && [...moded].some(x => x && x.op === 'untap')) { rd.toggle = false; rd.byMode = true; }   // (D4f Retreat to Coralhelm: a mode "tap or untap" beside an unrelated one keeps the choice; only a tap mode paired with an untap mode is the modal's own pick)
    // "Tap target creature. It doesn't untap during its controller's next untap step." filed as a restriction after it
    if (nx && nx.op === 'restriction' && !nx.condition && FREEZE.test(lc(nx.text || ''))) rd.freezeNext = true;
  }
}

function parse(def) {
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities']) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walkAbility(a, def); }
}


// What filter.js cannot read in a filter's free text (interpretText leaves words it does not know; those that are not
// subtypes make F.matches skip): the reading marks such a filter unread instead of letting it fail at the table.
let SUBS = null;
function qualifierUnread(f, words) {
  return require('./filter').qualifierUnread(f);   // P34: one reader for qualifiers
}

module.exports = { TOGGLE_THAT, qualifierUnread, parse, read, FREEZE, VERB, inModes };
