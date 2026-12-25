'use strict';
// Reader for the part counter_spell (P21, 9 Dec): every wording decision about countering a spell or an ability is made
// here, once, when the card is loaded. The handler (effects.js OPS.counter_spell, counterFits, the "unless its controller
// pays" tax and the "if that spell is countered this way" destination in runList, Table#counter) reads only `e.rd`:
//
//   key, own, words   what it was read from (its own words, or the ability's clause when the data gave it none)
//   form   'target'    counter target spell(s) and/or ability(ies) (chosen as it goes on the stack, 601.2c)
//          'that'      "counter that spell / it / that spell or ability": the object of the trigger's event (not a target)
//          'all'       "counter all spells [and abilities] your opponents control" (Glen Elendra's Answer)
//          'by'        another part does it (`by`: 'ward' = ward.js)
//          'unread'    not understood: the handler records a gap and does nothing
//   spells    null (no spell may be chosen) or a list of alternatives, any one of which a spell must meet; each
//             { types, notTypes, colours, notColours, multi, mono, colorless, subs, notSubs, legendary }
//   abilities null or { activated, triggered, from: [card types of the source] | null } (mana abilities never: 605.3b)
//   n         how many targets (1, a number, or 'any'); upTo (up to / any number of)
//   mv        { op: '<=' | '>=', n: number | 'x' | 'gy_ctl' } a target restriction on the spell's mana value
//   ctl       'opp' (you don't control / an opponent controls) | 'you' | null
//   aimsAt    ["you", "creature", "creature_you", "permanent_you", "player", "planeswalker"]: "spell that targets …" (any one)
//   onlyIf    { mv, colours } checked on resolution: "counter target spell if its mana value is 2 or less", "if it's blue"
//   may       "you may counter"
//   unlessYou the words of "unless you sacrifice a <type>" (the counter's controller pays: effects.js runList's unlessPick, e.condition)
//   unless    { times: 2 for "twice {X}", mana: number | 'x' | 'power' | 'mv' (the countered spell's mana value), per: 'gy_you' | 'artifacts_you' | 'creatures_you' | 'domain' | null,
//               q: an amount (read/amount.js) "mana equal to <amount>" / "plus an additional {k} for each …" (qk: k) }
//             (the controller of the countered spell or ability may pay; "for each" multiplies the mana by the count)
//   mv.n      may also be { q: amount } ("with mana value X or less, where X is the number of Faeries you control")
//   hasX      "spell with {X} in its mana cost"; notFromHand "spell that wasn't cast from its owner's hand"
//   dest      where the countered card goes: 'graveyard' (default) | 'exile' | 'top' | 'bottom' | 'choice' (top or
//             bottom, its owner's library, chosen by the counterspell's controller) | 'hand' | 'bf_you' (T326 Desertion:
//             onto the battlefield under the counterspell's controller's control)
//   notCounter true for "exile target spell" filed as a counter (Mindbreak Trap): the spell is exiled, not countered
//             (701.6), so "can't be countered" does not stop it
//   unread    the words, when not understood
//
// The "If that spell is countered this way, … instead" clauses this reads mark their effects `rdCtr` (runList skips them:
// the counter itself sends the card there), and every other clause of that branch runs with the countered card as "it".

const { lc, num, assign } = require('./clauses');
const VERB = /\bcounter\b|\bexile any number of target spells\b/;
const TYPES = ['creature', 'instant', 'sorcery', 'artifact', 'enchantment', 'planeswalker', 'battle', 'land', 'kindred', 'tribal'];
const COLOURS = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
let SUBS = null;
const subOk = w => { SUBS = SUBS || new Set(require('../subtypes.json').map(x => String(x).toLowerCase())); return SUBS.has(w) || SUBS.has(w.replace(/s$/, '')) || w === 'arcane'; };
const AIMS = { you: 'you', 'a creature': 'creature', 'a creature you control': 'creature_you', 'a permanent you control': 'permanent_you', 'a player': 'player', 'a planeswalker': 'planeswalker',
  'one or more creatures you control': 'creature_you', 'a creature or player': ['creature', 'player'], 'you or a creature you control': ['you', 'creature_you'], 'you or a permanent you control': ['you', 'permanent_you'],
  'a creature or planeswalker you control': ['creature_you', 'planeswalker'], 'one or more permanents you control': 'permanent_you', 'you or a permanent you control': ['you', 'permanent_you'],
  'an artifact or creature you control': ['artifact_you', 'creature_you'], 'this creature': 'self', 'a land you control': 'land_you', 'a creature you control or you': ['creature_you', 'you'], 'an enchantment': 'enchantment' };   // (trip3 Vigilant Martyr: 'an enchantment')
// c5 (Scent of Brine): 'card revealed this way' = the reveal step before it (effects.js counterTax ctx.revealedWay)
const PER = { 'card revealed this way': 'revealed', 'card in your graveyard': 'gy_you', 'artifact you control': 'artifacts_you', 'creature you control': 'creatures_you', 'basic land type among lands you control': 'domain' };

function read(e, a, def, cl) {
  if (!e || e.op !== 'counter_spell') return null;
  const own = lc(e.text).replace(/\s*\([^)]*\)/g, '').replace(/\.$/, '');
  const f = (e.target && e.target.object) || {};
  const key = own + '|' + lc(a && a.text).length + '|' + (f.text || '') + '|' + (f.types || []).join(',') + '|' + lc(e.condition && e.condition.text) + '|' + (e.rdBy || '') + '|' + (a && a.kind || '');
  if (e.rd && (e.rd.key === key || (!a && e.rd.form))) return e.rd;
  if (cl === undefined && a && Array.isArray(a.effects)) {
    walkAbility(a, def);
    if (e.rd && e.rd.key === key) return e.rd;
  }
  const words = (VERB.test(own) ? own : lc(cl || own)).replace(/\s*\([^)]*\)/g, '').replace(/\."$/, '').replace(/\.$/, '').replace(/^\+\s*(?:\{[^}]+\})+\s*[—–-]\s*/, '');   // (a spree mode's cost: "+ {1}{U} — ")
  const rd = { key, own, words, form: null, dest: 'graveyard' };
  e.rd = rd;
  // e3 (Ice Cave): "Whenever a player casts a spell, any other player may pay that spell's mana cost. If a player does, counter the
  // spell.": that spell (form 'that'), countered when another player pays its mana cost (effects.js othersPay)
  if (!own && a && a.kind === 'triggered' && a.trigger && a.trigger.event === 'cast_spell' && /^any other player may pay that spell'?s mana cost$/.test(lc(e.condition && e.condition.text).trim()) && /\bany other player may pay that spell'?s mana cost\. if a player does, counter the spell\b/.test(lc(a.text))) { rd.form = 'that'; rd.othersPay = true; rd.condRead = true; return rd; }
  classify(e, rd, words, a);
  return rd;
}

/** The spell alternatives of a noun list ("enchantment, instant, or sorcery spell"; "red or green spell"). */
function spellAlt(words) {
  const alt = { types: [], notTypes: [], colours: [], notColours: [], multi: false, mono: false, colorless: false, subs: [], notSubs: [], legendary: null };
  for (let w of words.split(' ').filter(Boolean)) {
    w = w.replace(/^non-/, 'non');
    const non = /^non/.test(w) && w !== 'nonland' ? w.slice(3) : w === 'nonland' ? 'land' : null;
    const base = non != null ? non : w;
    if (TYPES.includes(base)) (non != null ? alt.notTypes : alt.types).push(base === 'tribal' ? 'kindred' : base);
    else if (COLOURS[base]) (non != null ? alt.notColours : alt.colours).push(COLOURS[base]);
    else if (base === 'multicolored' && non == null) alt.multi = true;
    else if (base === 'monocolored' && non == null) alt.mono = true;
    else if (base === 'colorless' && non == null) alt.colorless = true;
    else if (base === 'legendary') alt.legendary = non == null;
    else if (subOk(base)) (non != null ? alt.notSubs : alt.subs).push(base);
    else return null;
  }
  return alt;
}

function nounList(seg, rd) {
  // "… ability from an artifact or enchantment source"
  let from = null;
  // (T326 Interdict: "activated ability from an artifact, creature, enchantment, or land": the same, "source" unsaid)
  const fromList = (m, t) => { from = t.split(/,? or |, /).map(x => x.trim()); return ''; };
  if (/ from an? [a-z ,]+ source$/.test(seg)) seg = seg.replace(/ from an? ((?:[a-z]+)(?:,? (?:or )?[a-z]+)*) source$/, fromList);
  else seg = seg.replace(/ from an? ((?:[a-z]+)(?:,? (?:or )?[a-z]+)*)$/, fromList);
  if (from && from.some(t => !TYPES.includes(t.replace(/^non/, '')) && t !== 'colorless')) return false;   // (T214: "a noncreature source", Dissonant Wave)
  const parts = seg.split(/,? and\/or |, or |,? or |, /).map(s => s.trim()).filter(Boolean);
  // a piece with no noun takes the next piece's ("instant or sorcery spell", "activated or triggered ability")
  const nouns = parts.map(p => (/\b(spells?|abilit(?:y|ies))$/.exec(p) || [])[1] || null);
  for (let i = nouns.length - 2; i >= 0; i--) if (!nouns[i]) nouns[i] = nouns[i + 1];
  if (nouns.some(n => !n)) return false;
  const spells = [], ab = { activated: false, triggered: false, from: from && from.length ? from : null };
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i].replace(/\s*\b(spells?|abilit(?:y|ies))$/, '').trim();
    if (/^spells?$/.test(nouns[i])) { const s = spellAlt(p); if (!s) return false; spells.push(s); }
    else {
      if (/^activated$/.test(p)) ab.activated = true;
      else if (/^triggered$/.test(p)) ab.triggered = true;
      else if (/^(?:activated or triggered|triggered or activated)$/.test(p) || p === '') { ab.activated = true; ab.triggered = true; }
      else return false;
    }
  }
  rd.spells = spells.length ? spells : null;
  rd.abilities = ab.activated || ab.triggered ? ab : null;
  return true;
}

/** An amount's words as an amount object (read/amount.js), and whether that reader can count it. */
const amt = words => ({ kind: 'variable', formula: words });
function amountOk(words) { const r = require('./amount').read(amt(words)); return !!r && !r.unread && r.what !== 'special' && r.what !== 'probe'; }

function unlessOf(w, rd) {
  // T151: what the countered spell's controller does instead of paying mana: "unless its controller discards a card" (Reality
  // Smasher), "… exiles all cards from their graveyard" (Grip of Amnesia): rd.unless { act: 'discard', n } | { act: 'exile_gy' }
  // T225: "… discards their hand" (Perplex): rd.unless { act: 'discard_hand' } (all the cards in it; an empty hand can be discarded)
  { const am = /\s*unless (?:its controller|that player|that spell'?s controller) (discards (a|one|two|three) cards?|discards their hand|exiles all cards from their graveyard)$/.exec(w);
    if (am) { rd.unless = am[1] === 'discards their hand' ? { act: 'discard_hand' } : /^discards/.test(am[1]) ? { act: 'discard', n: num(am[2]) } : { act: 'exile_gy' }; return { w: w.slice(0, am.index), ok: true }; } }
  // T326 (Molten Influence): "… unless its controller has <this spell> deal 4 damage to them": rd.unless { act: 'damage', n } (Table#unlessAct)
  { const dm = /\s*unless (?:its controller|that player|that spell'?s controller) has (?:~|this spell|[a-z',-]+(?: [a-z',-]+){0,4}) deal (\d+) damage to them$/.exec(w);
    if (dm) { rd.unless = { act: 'damage', n: +dm[1] }; return { w: w.slice(0, dm.index), ok: true }; } }
  // T326 (Parnesse, the Subtle Brush): "… unless that player pays 4 life": rd.unless { act: 'life', n } (Table#unlessAct)
  { const lm = /\s*unless (?:its controller|that player|they|that spell'?s controller) pays? (\d+) life$/.exec(w);
    if (lm) { rd.unless = { act: 'life', n: +lm[1] }; return { w: w.slice(0, lm.index), ok: true }; } }
  const m = /\s*unless (?:its controller|that player|they|that spell'?s controller|that ability'?s controller|its owner) pays? (.+)$/.exec(w);   // (c5c34c, Ayesha Tanaka: "that ability's controller")
  if (!m) return { w, ok: true };
  const rest = w.slice(0, m.index), u = m[1].replace(/\.$/, '').trim();
  let mm;
  if ((mm = /^\{(\d+)\}(?: instead)?$/.exec(u))) rd.unless = { mana: +mm[1], per: null };
  else if ((mm = /^\{(\d+)\} and (\d+) life$/.exec(u))) rd.unless = { mana: +mm[1], per: null, life: +mm[2] };   // c5 (Mundungu): the mana and the life together (Table#payTax info.life)
  else if (/^\{x\}$/.test(u)) rd.unless = { mana: 'x', per: null };
  else if ((mm = /^\{([wubrg])\}$/.exec(u))) rd.unless = { mana: 1, per: null, pip: mm[1].toUpperCase() };   // c5c34c (Ayesha Tanaka): one mana of that colour (Table#payTax info.pip)
  else if ((mm = /^\{([wubrg])\} or \{(\d+)\}$/.exec(u))) rd.unless = { mana: +mm[2], per: null, orPip: mm[1].toUpperCase() };   // trip3 (Thrull Wizard): "{B} or {3}", either (Table#payTax info.orPip)
  else if (/^twice \{x\}$/.test(u)) rd.unless = { mana: 'x', per: null, times: 2 };   // T151: Thassa's Intervention
  // T151: "{X}, where X is your devotion to <colour>" (Thassa's Rebuff): read/amount.js calls devotion 'special', filter.js counts it
  else if (/^\{x\}, where x is your devotion to (?:white|blue|black|red|green)$/.test(u)) rd.unless = { mana: 0, per: null, q: amt(u.replace(/^\{x\}, where x is /, '')), qk: 1 };
  else if ((mm = /^\{x\}, where x is (?:this creature'?s|its|~'?s) power$/.exec(u)) || (mm = /^\{x\}, where x is this creature'?s power$/.exec(u))) rd.unless = { mana: 'power', per: null };
  else if ((mm = /^\{(\d+)\} for each (.+)$/.exec(u)) && PER[mm[2]]) rd.unless = { mana: +mm[1], per: PER[mm[2]] };
  else if ((mm = /^\{(\d+)\} plus an additional \{(\d+)\} for each (.+)$/.exec(u)) && amountOk('for each ' + mm[3])) rd.unless = { mana: +mm[1], per: null, q: amt('for each ' + mm[3]), qk: +mm[2] };
  else if ((mm = /^mana equal to (.+)$/.exec(u)) && amountOk(mm[1])) rd.unless = { mana: 0, per: null, q: amt(mm[1]), qk: 1 };
  // T143: "{X}, where X is its mana value" (the countered spell's, X included: Rethink, In the Eye of Chaos), "{X}, where X is
  // <amount>" (Spell Rupture) and "{1} for each <noun>" (Oppressive Will, Ixidor's Will, Rites of Refusal): the
  // amount read/amount.js counts, on the counter's controller's side ("this way" = the steps before it in the ability)
  else if (/^\{x\}, where x is (?:its|that spell'?s) mana value$/.test(u)) rd.unless = { mana: 'mv', per: null };
  else if (/^\{x\}, where x is the number of cards in all graveyards with the same name as (?:the|that) spell$/.test(u)) rd.unless = { mana: 'gy_name', per: null };   // e3e415 (Cephalid Shrine): effects.js counterTax
  else if ((mm = /^\{x\}, where x is (.+)$/.exec(u)) && !/\b(?:its|it|that spell|the spell|that player|they|their)\b/.test(mm[1]) && amountOk(mm[1])) rd.unless = { mana: 0, per: null, q: amt(mm[1]), qk: 1 };
  // (not a colour-word noun or "revealed this way": filter.js quantity has no count for those words and gives null = 0)
  // (trip3, Spell Syphon: "{1} for each blue permanent you control" is counted: read/amount.js permanents of that colour)
  else if ((mm = /^\{(\d+)\} for each (.+)$/.exec(u)) && !/\b(?:its|it|that spell|the spell|that player|they|their)\b/.test(mm[2]) && (!/^(?:white|blue|black|red|green|colorless|multicolored) |\brevealed\b/.test(mm[2]) || /^(?:white|blue|black|red|green) permanents? you control$/.test(mm[2])) && amountOk('for each ' + mm[2])) rd.unless = { mana: 0, per: null, q: amt('for each ' + mm[2]), qk: +mm[1] };
  else return { w: rest, ok: false, why: 'unless ' + u };
  return { w: rest, ok: true };
}

function classify(e, rd, w0, a) {
  let w = w0;
  const set = (form, extra) => { rd.form = form; Object.assign(rd, extra || {}); return rd; };
  const unread = why => { rd.unread = why || w || '(no words)'; return set('unread'); };
  if (e.rdBy) return set('by', { by: e.rdBy });
  if ((a && a.kind === 'ward_like') || /^ward\b/.test(w)) return set('by', { by: 'ward' });
  if (!w) return unread('(no words)');
  w = w.replace(/^(?:choose one —\s*)?/, '').replace(/^(?:then|and then|and|also),? /, '').replace(/^if you do,? /, '').trim();
  w = w.replace(/^if [^,]+, (?:instead )?(?=(?:you may )?counter\b)/, '').replace(/^instead /, '');   // the branch's own condition ("If the gift was promised, instead counter target spell": runList's instead)
  w = w.replace(/^[a-z ,]+ (?:has|have|gains?) "(?:[^":]*: )?(?=(?:you may )?counter\b)/, '');   // T151: a granted ability read with its grant's words (Sunken Field: "Enchanted land has "{T}: Counter …")
  w = w.replace(/^you get an emblem with "(?:whenever|when) [^,"]+, (?=counter (?:that spell|it)$)/, '');
  w = w.replace(/^[a-z ,]+ (?:has|have|gains?) "(?:whenever|when) this creature becomes the target of [^,"]+, (?=counter (?:that spell or ability|that spell|it)$)/, '');   // e2 (Kira, Great Glass-Spinner): a granted becomes-target trigger read with its grant's words   // T214: an emblem's trigger read with the emblem's words (Jace, Unraveler of Secrets)
  w = w.replace(/^gift an? [a-z ]+? (?=counter\b)/, '');
  // T326 (Hesitation): "sacrifice this enchantment and counter that spell": the sacrifice is its own effect before this (read/sacrifice_forced.js form 'self')
  w = w.replace(/^sacrifice (?:this (?:enchantment|artifact|creature|permanent)|~) and (?=counter that spell$)/, '');
  // c5 (Suffocating Blast): "Counter target spell and ~ deals 3 damage to target creature.": the damage is the damage effect beside it
  // (read/damage.js reads it alone); the counter is the sentence's first half
  { const dm = /^(counter target spell) and (?:~|[a-z' ,-]+?) deals (\d+) damage to target creature$/.exec(w);
    if (dm && a && (a.effects || []).some(x => x && x !== e && x.op === 'damage' && (!x.text || new RegExp('deals ' + dm[2] + ' damage to target creature\\.?$').test(String(x.text).toLowerCase())))) w = dm[1]; }   // "Gift a card" (gift.js) run into the clause (Long River's Pull)
  w = w.replace(/, then (?:proliferate|scry \d+|draw a card|surveil \d+)$/, '');   // the next effect's words run into the clause (Fuel for the Cause)
  if (/^you may /.test(w)) { rd.may = true; w = w.replace(/^you may /, ''); }
  // T151: "counter that spell / it unless you sacrifice a creature / a land" (Blood Funnel, Mana Vortex): the counter's controller
  // pays to stop it; the data's condition holds those words and effects.js runList pays it (read/branch.js unlessPick) before the
  // counter. The trigger's words run into the clause when the data gave the effect the whole sentence ("whenever you cast …, ")
  { const um = / (unless you [a-z ]+)$/.exec(w), ct = lc(e.condition && e.condition.text).trim().replace(/[.,]$/, '');
    if (um && um[1] === ct && require('./branch').unlessPick(ct) && !require('./branch').unlessPick(ct).powerSum) { rd.unlessYou = ct; w = w.slice(0, um.index).replace(/^(?:whenever|when) [^,]+, (?=counter )/, ''); } }
  rd.n = 1; rd.upTo = false; rd.ctl = null;
  // c5c34c (Swindler's Scheme): the data gives the counter the branch's whole sentence: its condition is the branch's, the cast after
  // "and" is play_from_zone's ('scheme_cast')
  if (/^counter that spell and that opponent may cast the revealed card without paying its mana cost$/.test(w) && a && a.trigger && a.trigger.event === 'cast_spell' && /\bif it shares a card type with that spell, counter that spell and that opponent may cast the revealed card\b/.test(lc(a.text))) return set('that', { spells: [spellAlt('')], abilities: null });
  // "Exile any number of target spells" (Mindbreak Trap): not a counter (701.6)
  if (/^exile any number of target spells$/.test(w)) return set('target', { notCounter: true, dest: 'exile', n: 'any', upTo: true, spells: [spellAlt('')], abilities: null });
  // "Counter all spells your opponents control and all abilities your opponents control" (Glen Elendra's Answer, Kadena's Silencer)
  { const m = /^(?:counter )?(?:and )?all (spells|abilities|spells and abilities) your opponents control(?: and all abilities your opponents control)?$/.exec(w);
    if (m) return set('all', { spells: /spells/.test(m[1]) ? [spellAlt('')] : null, abilities: /abilities/.test(m[1]) || /and all abilities/.test(w) ? { activated: true, triggered: true, from: null } : null, ctl: 'opp' }); }
  // e2 (Whirlwind Denial; cards.js unwraps the data's for-each): "For each spell and ability your opponents control, counter it unless
  // its controller pays {4}": each of them, each controller asked for that tax on their own (effects.js counter_spell 'all' eachTax)
  { const m = /^for each spell and ability your opponents control, counter it unless its controller pays \{(\d+)\}$/.exec(w);
    if (m) return set('all', { spells: [spellAlt('')], abilities: { activated: true, triggered: true, from: null }, ctl: 'opp', eachTax: +m[1] }); }
  // c5c34c (Grimoire Thief): "Turn all cards exiled with this creature face up. Counter all spells with those names.": every spell (any
  // player's) whose name is one of the cards this object's exile marked (effects.js csFits namesExiled)
  if (/^(?:counter )?all spells with those names$/.test(w) && /\bturn all cards exiled with this (?:creature|artifact|enchantment|permanent) face up\. counter all spells with those names\b/.test(lc(a && a.text))) return set('all', { spells: [spellAlt('')], abilities: null, ctl: null, namesExiled: true });
  // T214: "Counter all other spells" (Reverse the Polarity), "… and counter all abilities" (Summary Dismissal): every player's (not this one)
  { const m = /^(?:counter )?all (?:other )?(spells|abilities)$/.exec(w);
    if (m) return set('all', { spells: m[1] === 'spells' ? [spellAlt('')] : null, abilities: m[1] === 'abilities' ? { activated: true, triggered: true, from: null } : null, ctl: null }); }
  // T214: "Choose target spell. Surveil 2, then counter the chosen spell unless …" (Swallowed by Leviathan): the target the data gave this effect
  if (e.target && /^counter the chosen spell\b/.test(w)) w = w.replace(/^counter the chosen spell\b/, 'counter target spell');
  // T326 (Split Decision): "Choose target instant or sorcery spell. … If denial gets more votes, counter the spell.": the spell the
  // ability's first sentence targets (the data gives the effect that target)
  if (e.target && e.target.n_targets && /^counter the spell$/.test(w) && /^(?:[a-z ]+ — )?choose target [a-z ]*spell\./.test(lc(a && a.text).trim())) w = 'counter target spell';
  // T214: "Counter target loyalty ability of a planeswalker" (Verdant Command): an activated loyalty ability (606)
  if (/^counter target loyalty ability of a planeswalker$/.test(w)) return set('target', { spells: null, abilities: { activated: true, triggered: false, from: null, loyalty: true } });
  // T27: "Counter target noncreature spell unless its controller pays {1}. Ferocious — If …, counter that spell instead."
  // (Stubborn Denial, Silumgar's Scorn, Bring the Ending): the counter before it, on the spell it targeted, with no tax
  // (effects.js runList's "instead": the previous counter's pick; rd.samePick)
  if (/^counter that spell instead(?: if [^,]+)?$/.test(w) && e.target) return set('target', { samePick: true, spells: [spellAlt('')], abilities: null });
  // c5 (Prohibit): "If this spell was kicked, counter that spell if its mana value is 4 or less instead.": the same target as the first
  // counter, its own limit (runList's instead, samePick; onlyIf checked on resolution)
  { const pm = /^counter that spell if its mana value is (\d+) or less instead$/.exec(w); if (pm && e.target) return set('target', { samePick: true, spells: [spellAlt('')], abilities: null, onlyIf: { mv: { op: '<=', n: +pm[1] } } }); }
  // T326: "Counter that spell unless its controller pays {4} instead if this spell was cast using teamwork." (We Say Thee Nay!): the
  // counter before it, on the spell it targeted, with this tax in place of that one (rd.samePick, rd.unless)
  if (/^counter that spell unless .+ instead$/.test(w) && e.target) { const u = unlessOf(w.replace(/ instead$/, ''), rd); if (u.ok && /^counter that spell$/.test(u.w.trim()) && rd.unless) return set('target', { samePick: true, spells: [spellAlt('')], abilities: null }); }
  // c5 (Lunar Force: "When an opponent casts a spell, sacrifice this enchantment and counter that spell."): the counter half of the
  // data's shared words (the sacrifice is read/sacrifice_forced.js 'self'); the event's spell
  if (/^sacrifice this enchantment and counter that spell$/.test(w) && a && a.trigger && a.trigger.event === 'cast_spell') return set('that', { spells: [spellAlt('')], abilities: null });
  // the event's object: "counter that spell", "counter it", "counter that spell or ability"
  { const u = unlessOf(w, rd); if (!u.ok) return unread(u.why);
    // T93: "counter that spell if it has the same mana value as the revealed card" (Counterbalance): checked on resolution
    // t326 (Bazaar of Wonders): "counter it if a card with the same name is in a graveyard or a nontoken permanent with the same name is on the
    // battlefield": checked on resolution (effects.js onlyIfWhy sameNameSeen)
    let sameName = false; { const w1 = u.w.trim().replace(/ if a card with the same name is in a graveyard or a nontoken permanent with the same name is on the battlefield$/, ''); if (w1 !== u.w.trim()) { sameName = true; u.w = w1; } }
    let sameRev = false; { const w1 = u.w.trim().replace(/ if it has the same mana value as the revealed card$/, ''); if (w1 !== u.w.trim()) { sameRev = true; u.w = w1; } }
    const m = /^counter (that spell or ability|that spell|that ability|it|this spell)$/.exec(u.w.trim());
    if (m && sameRev) { if (m[1] !== 'that spell') return unread(w); return set('that', { spells: [spellAlt('')], abilities: null, onlyIf: { mvRevealed: true } }); }
    if (m && sameName) { if (m[1] !== 'it' && m[1] !== 'that spell') return unread(w); rd.condRead = true; return set('that', { spells: [spellAlt('')], abilities: null, onlyIf: { sameNameSeen: true } }); }
    // T326: "When you cast this spell, any player may pay 5 life. If a player does, counter Dash Hopes." (Dash Hopes): in the spell's
    // own cast trigger, "this spell" / its name is the event's spell (effects.js csEventItem)
    const selfCast = a && a.kind === 'triggered' && a.trigger && a.trigger.event === 'cast_spell' && /^when you cast this spell, /i.test(String(a.text || ''));
    if (selfCast && !m) { const nm = /^counter ([a-z][a-z' ,-]*)$/.exec(u.w.trim()); if (nm && !/\b(?:target|that|it|all|each|spells?|abilit(?:y|ies)|this)\b/.test(nm[1]) && new RegExp('\\bcounter ' + nm[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\.?$', 'i').test(String(a.text || ''))) return set('that', { spells: [spellAlt('')], abilities: null, selfCast: true }); }
    if (m && m[1] === 'this spell' && selfCast) return set('that', { spells: [spellAlt('')], abilities: null, selfCast: true });
    if (m) { if (m[1] === 'this spell') return unread(w); return set('that', { spells: /spell|^it$/.test(m[1]) ? [spellAlt('')] : null, abilities: /ability|^it$/.test(m[1]) ? { activated: true, triggered: true, from: null } : null }); }
    w = u.w.trim(); }
  // "…, where X is <amount>" (Spellstutter Sprite): X counted as it is checked
  let xIs = null;
  { const x = /,? where x is (.+)$/.exec(w); if (x) { if (!amountOk(x[1])) return unread(w0); xIs = x[1]; w = w.slice(0, x.index); } }
  const m = /^counter (?:(up to (\w+)|any number of|(\w+)) )?target (.+)$/.exec(w);
  if (!m) return unread(w0);
  if (m[1]) { if (/^any number of$/.test(m[1])) { rd.n = 'any'; rd.upTo = true; } else if (m[2]) { rd.n = num(m[2]); rd.upTo = true; } else rd.n = num(m[3]); }
  if (rd.n == null) return unread(w0);
  let rest = m[4];
  // "… if its mana value is 2 or less" / "if it's blue": checked as it resolves
  { const c = /\s+if (.+)$/.exec(rest);
    if (c) {
      const t = c[1]; let mm, dataCond = false;
      // T326 (Repel Intruders): "if {U} was spent to cast this spell": the data's own condition (runList checks colour_spent): nothing here
      if (/^\{[wubrgc]\} was spent to cast this spell$/.test(t) && e.condition && e.condition.rd && e.condition.rd.k === 'colour_spent' && lc(e.condition.text).trim().replace(/[.,]$/, '') === 'if ' + t) dataCond = true;
      else if ((mm = /^its mana value is (\d+) or (less|greater)$/.exec(t))) rd.onlyIf = { mv: { op: mm[2] === 'less' ? '<=' : '>=', n: +mm[1] } };
      else if ((mm = /^it'?s (white|blue|black|red|green)$/.exec(t))) rd.onlyIf = { colours: [COLOURS[mm[1]]] };
      else if (/^its mana value is x$/.test(t)) rd.onlyIf = { mvX: true };   // e2 (Disrupting Shoal): the X paid or pitched (effects.js onlyIfWhy)
      // T326 batch 11: Corrupted Resolve, Unified Will, Dispersal Shield (effects.js onlyIfWhy)
      else if (/^its controller is poisoned$/.test(t)) rd.onlyIf = { poisoned: true };
      else if (/^you control more creatures than that spell'?s controller$/.test(t)) rd.onlyIf = { moreCreatures: true };
      else if (/^its mana value is less than or equal to the greatest mana value among permanents you control$/.test(t)) rd.onlyIf = { mvLeBest: true };
      else if (/^it shares a colou?r with a creature you control$/.test(t)) rd.onlyIf = { shareYourCreature: true };
      else if (/^it was kicked$/.test(t)) rd.onlyIf = { kicked: true };
      else if (/^it has the same mana value as the discarded card$/.test(t)) rd.onlyIf = { mvDiscarded: true };   // t326 (Hisoka, Minamo Sensei): the card the cost discarded (ctx.discarded; effects.js onlyIfWhy)   // e3 (Ertai's Trickery: effects.js onlyIfWhy)   // trip3 (Jaded Response: effects.js onlyIfWhy)
      else if (/^it has the same name as that card$/.test(t) && a && a.kind === 'activated' && /\bput a card exiled with (?:this \w+|~) into its owner'?s graveyard: /i.test(String(a.text || ''))) rd.onlyIf = { nameCostGy: true };   // e3e415 (Jester's Scepter): the exiled card the cost put into a graveyard (Game#activate ctx.costToGy; effects.js onlyIfWhy)
      else if (/^no mana was spent to cast it$/.test(t)) rd.onlyIf = { noMana: true };
      else if (/^it would destroy a land you control$/.test(t)) rd.onlyIf = { destroysMyLand: true };   // t326 (Equinox: effects.js onlyIfWhy, the spell's destroy aimed at a land of yours or destroying all lands)   // c5 (Nix: effects.js onlyIfWhy, Game#cast obj.manaSpent)
      else return unread('if ' + t);
      if (!dataCond && lc(e.condition && e.condition.text).trim().replace(/[.,]$/, '') === 'if ' + t) rd.condRead = true;   // T326 batch 11: the data's condition is this check (runList leaves it to onlyIf)
      rest = rest.slice(0, c.index);
    } }
  // c5c34c (Goblin Artisans: "counter target artifact spell you control that isn't the target of an ability from another creature named
  // Goblin Artisans"): a spell another permanent of that name already aims an ability at can't be chosen (effects.js csFits rd.notAimedByName)
  rest = rest.replace(/ that isn'?t the target of an ability from another creature named ([a-z' ,-]+)$/, (x, n) => { rd.notAimedByName = n; return ''; });
  // "spell that targets you / a creature / a permanent you control" (before the controller words: "… a permanent you control")
  { const t = / that targets (.+)$/.exec(rest);
    if (t) { const v = AIMS[t[1]]; if (!v) return unread(w0); rd.aimsAt = [].concat(v); rest = rest.slice(0, t.index); } }
  // controller words
  rest = rest.replace(/ (you don'?t control|an opponent controls|your opponents control|you control)$/, (x, c) => { rd.ctl = c === 'you control' ? 'you' : 'opp'; return ''; });
  // mana value
  { let mm;
    if ((mm = / with mana value (\d+|x) or (less|greater)$/.exec(rest))) { rd.mv = { op: mm[2] === 'less' ? '<=' : '>=', n: mm[1] === 'x' ? 'x' : +mm[1] }; rest = rest.slice(0, mm.index); }
    else if ((mm = / with mana value (\d+|x)$/.exec(rest))) { rd.mv = { op: '=', n: mm[1] === 'x' ? 'x' : +mm[1] }; rest = rest.slice(0, mm.index); }
    else if ((mm = / with mana value less than or equal to the number of cards in its controller'?s graveyard$/.exec(rest))) { rd.mv = { op: '<=', n: 'gy_ctl' }; rest = rest.slice(0, mm.index); }
    else if (/ with (?:a )?mana value\b/.test(rest)) return unread(w0); }
  // T326: "Counter target creature spell with power or toughness 2 or less" (Stern Scolding): either one at most N (effects.js csFits)
  rest = rest.replace(/ with power or toughness (\d+) or less$/, (x, n) => { rd.ptMax = +n; return ''; });
  if (xIs) { if (!rd.mv || rd.mv.n !== 'x') return unread(w0); rd.mv.n = { q: amt(xIs) }; }
  rest = rest.replace(/ with \{x\} in its mana cost$/, () => { rd.hasX = true; return ''; });
  rest = rest.replace(/ \[?that wasn'?t cast from its owner'?s hand\]?$/, () => { rd.notFromHand = true; return ''; });
  rest = rest.replace(/ cast from a graveyard$/, () => { rd.fromGy = true; return ''; });   // e3 (Laquatus's Disdain): effects.js csFits
  // T326: "Counter target spell with the chosen name" (Declaration of Naught: "As this enchantment enters, choose a card name"):
  // the name this permanent chose (obj.chosenName; effects.js csFits)
  rest = rest.replace(/ with the chosen name$/, () => { rd.chosenName = true; return ''; });
  // e3e415 (Mindreaver): "Counter target spell with the same name as a card exiled with this creature": a card its own exile marked
  // (Game#exile exiledWith; effects.js csFits)
  rest = rest.replace(/ with the same name as a card exiled with this (?:creature|artifact|enchantment|permanent)$/, () => { rd.exiledName = true; return ''; });
  rest = rest.replace(/ that'?s the second spell cast this turn$/, () => { rd.secondTurn = true; return ''; });   // c5c34c (Second Guess: effects.js csFits, Game#cast tableNth)
  rest = rest.replace(/ (you don'?t control|an opponent controls|your opponents control|you control)$/, (x, c) => { rd.ctl = c === 'you control' ? 'you' : 'opp'; return ''; });
  // "spell that targets you / a creature / a permanent you control"
  { const t = / that targets (.+)$/.exec(rest);
    if (t) { const v = AIMS[t[1]]; if (!v) return unread(w0); rd.aimsAt = [].concat(v); rest = rest.slice(0, t.index); } }
  if (/\b(?:that|which|whose|with|without|cast|wasn'?t|named|of the chosen|chosen)\b/.test(rest)) return unread(w0);
  if (!nounList(rest.trim(), rd)) return unread(w0);
  if (!rd.spells && (rd.mv || rd.ptMax != null || rd.aimsAt || rd.onlyIf || rd.hasX || rd.notFromHand || rd.fromGy || rd.chosenName || rd.exiledName || rd.secondTurn)) return unread(w0);
  return set('target');
}

/** "If that spell is countered this way, put it on top of its owner's library / exile it / return it to its owner's hand instead": where the card goes. */
function destOf(t) {
  t = lc(t);
  if (!/\binstead\b/.test(t)) return null;
  if (/^put (?:that card|it) onto the battlefield under your control instead of into its owner'?s graveyard\.?$/.test(t)) return 'bf_you';   // T326 (Desertion: Table#counter)
  if (/\bexile\b/.test(t)) return 'exile';
  if (/\bhand\b/.test(t)) return 'hand';
  if (/\btop or bottom\b|\bon the top or bottom\b/.test(t)) return 'choice';
  if (/\bbottom\b/.test(t)) return 'bottom';
  if (/\btop\b/.test(t)) return 'top';
  if (/\bgraveyard\b/.test(t)) return null;
  return null;
}
const COUNTERED_WAY = /^if (?:that|the) spell is countered this way$/i;   // (T171: "the spell", Delay)
// T326: "If a permanent spell is countered this way, exile it instead …" (Thranduil's Decree): the destination only for a
// countered spell of those types (rd.destIf; anything else goes to the graveyard)
const COUNTERED_KIND = /^if an? ((?:permanent|artifact|creature|enchantment|planeswalker|battle|land|instant|sorcery)(?:(?:,|,? or) (?:artifact|creature|enchantment|planeswalker|battle|land|instant|sorcery))*) spell is countered this way$/i;

function walkAbility(a, def) {
  const map = assign(a, 'counter_spell', VERB);
  for (const [e, { clause }] of map) read(e, a, def, clause);
  // the destination clause(s) after the counter ("If that spell is countered this way, … instead")
  const counters = [...map.keys()].filter(e => e.rd && (e.rd.form === 'target' || e.rd.form === 'that'));
  if (!counters.length) return;
  const sweep = list => {
    for (const x of list || []) {
      if (!x || typeof x !== 'object') continue;
      const kind = x.condition && COUNTERED_KIND.exec(String(x.condition.text || '').trim());
      if (x.condition && (COUNTERED_WAY.test(String(x.condition.text || '').trim()) || kind)) {
        const subs = x.op === 'branch' ? (x.sub || []) : [x];
        if (kind) for (const c of counters) if (!c.rd.notCounter) c.rd.destIf = kind[1].toLowerCase().split(/,? or |, /);
        for (const s of subs) {
          const t = s.text || (subs.length === 1 && x.text) || '';
          const d = destOf(t);
          if (d) { for (const c of counters) if (!c.rd.notCounter) c.rd.dest = d; Object.defineProperty(s, 'rdCtr', { value: d, writable: true, configurable: true, enumerable: false }); }
          else if (/\binstead\b/i.test(t)) for (const c of counters) { c.rd.unread = 'countered card goes: ' + lc(t); c.rd.form = 'unread'; }
        }
      }
      // the same clause as an effect of its own, its condition left in its words (Lapse of Certainty's tuck)
      const own = !x.condition && x.op !== 'counter_spell' && /^if (?:that|the) spell is countered this way,\s*(.+)$/i.exec(String(x.text || '').trim());
      if (own) {
        const d = destOf(own[1]);
        if (d) { for (const c of counters) if (!c.rd.notCounter) c.rd.dest = d; Object.defineProperty(x, 'rdCtr', { value: d, writable: true, configurable: true, enumerable: false }); }
        else if (/\binstead\b/i.test(own[1])) for (const c of counters) { c.rd.unread = 'countered card goes: ' + lc(own[1]); c.rd.form = 'unread'; }
      }
      if (x.modes && x.modes.options) for (const o of x.modes.options) sweep([].concat(o));
    }
  };
  sweep(a.effects);
  // "… unless its controller pays {X}. If that player doesn't, they tap all lands …" (Power Sink): what the unpaid tax
  // does besides the counter is not read: the whole counter is left unread (a tail), never half done
  const taxed = counters.filter(c => c.rd.unless);
  if (taxed.length) for (const x of a.effects || []) {
    const ct = String((x && x.condition && x.condition.text) || '').trim();
    // e2: Power Sink's own tail, "they tap all lands with mana abilities they control and lose all unspent mana": rd.unpaid
    // 'lands_mana' (effects.js: done as the tax goes unpaid); the branch is the counter's (rdUnpaid: skipped as it runs)
    const ps = x && x.op === 'branch' && /^if (?:that player|they) (?:doesn'?t|does not)$/i.test(ct) && x.sub && x.sub.length === 1 && x.sub[0].op === 'tap'
      && /^they tap all lands with mana abilities they control and lose all unspent mana\.?$/i.test(String(x.sub[0].text || '').trim()) && taxed.length === 1 && taxed[0].rd.unless.mana === 'x';
    if (ps) { taxed[0].rd.unpaid = 'lands_mana'; Object.defineProperty(x, 'rdUnpaid', { value: true, writable: true, configurable: true, enumerable: false });
      const t = x.sub[0]; t.rd = Object.assign({}, t.rd || {}, { form: 'by', by: 'counter_spell', unread: null }); continue; }
    if (x && x.op !== 'counter_spell' && /^if (?:that player|they|he or she) (?:doesn'?t|does not)\b/i.test(ct)) for (const c of taxed) { c.rd.unread = 'what an unpaid tax does: ' + lc(ct + ', ' + ((x.sub && x.sub[0] && x.sub[0].text) || x.text || '')); c.rd.form = 'unread'; }
  }
}

function parse(def) {
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities', 'cmdAbilities']) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walkAbility(a, def); }
}

/** The countered card fits "if a(n) <kind> spell is countered this way" (rd.destIf). */
const destFits = (rd, def) => !rd.destIf || rd.destIf.some(t => (t === 'permanent' ? !!def.isPermanent : def.types.has(t)));

module.exports = { parse, read, destOf, spellAlt, destFits, COUNTERED_KIND };
