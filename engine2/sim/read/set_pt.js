'use strict';
// P23: what a "power and toughness" sentence says, read once (e.rd on set_pt effects).
//
//   characteristic-defining (604.3, layer 7a, in every zone):
//     "Psychosis Crawler's power and toughness are each equal to the number of cards in your hand."
//     "Adeline's power is equal to the number of creatures you control."
//     "Tarmogoyf's power is equal to the number of card types among cards in all graveyards and its toughness is equal
//      to that number plus 1."
//       rd = { form: 'cda', p: quantity | null, t: quantity | null, tPlus: N }     (also def.rdCda)
//   a set base size (613.4b, layer 7b), alone or inside a "becomes …" sentence: read by read/change_type.js with the
//   rest of that sentence:  rd = { form: 'shape', scope, dur, sp: { pt: { p, t } … } }  or  { form: 'part' }
//   switching and doubling are the pump reader's (read/pump.js): rd = { form: 'by', by: 'pump' }
//   anything else: { unread }
const lc = s => String(s == null ? '' : s).toLowerCase();
const put = (e, rd) => { Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; };
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };

const CDA = /^(?:[a-z' ,-]+? — )?(?:~|this (?:creature|card|token|permanent|vehicle))'s (power and toughness are each|power is|toughness is) equal to (.+?)(?: and its toughness is equal to that number(?: plus (\d+|[a-z]+))?)?\.?$/;
const COIN_SHAPE = /^as (?:this creature|~) enters, flip a coin\. if the coin comes up heads, (?:this creature|~) enters as an? \d+\/\d+ creature with [a-z]+\. if it comes up tails, (?:this creature|~) enters as an? \d+\/\d+ creature with [a-z]+\.?$/;   // (T326 Molten Sentry)
const SIZE_CHOICE = /^as (?:this creature|~) enters or is turned face up, it becomes your choice of \d+\/\d+ or \d+\/\d+\.?$/;   // (c5c34c Aquamorph Entity)
const SHAPE_CHOICE = /^as (?:this creature|~) enters, it becomes your choice of (?:an? \d+\/\d+ creature(?: with [a-z]+)?, )+(?:or )?an? \d+\/\d+ creature(?: with [a-z]+)?\.?$/;   // (e2 Corrupted Shapeshifter; T326 Primal Plasma: an option with no keyword)
// T326 (Primal Clay): "As this creature enters, it becomes your choice of a 3/3 artifact creature, a 2/2 artifact creature with flying,
// or a 1/6 Wall artifact creature with defender in addition to its other types": each option one record (size, Wall, keyword)
const SHAPE_OPT2 = "an? \\d+\\/\\d+ (?:wall )?artifact creature(?: with [a-z]+)?";
const SHAPE_CHOICE2 = new RegExp('^as (?:this creature|~) enters, it becomes your choice of (?:' + SHAPE_OPT2 + ', )+(?:or )?' + SHAPE_OPT2 + ' in addition to its other types\\.?$');
const quantityOf = (e, words) => {
  let w = words.trim(), plus = 0;
  const pm = /^(\d+|[a-z]+) plus (.+)$/.exec(w);
  if (pm && (NUM[pm[1]] || /^\d+$/.test(pm[1]))) { plus = NUM[pm[1]] || +pm[1]; w = pm[2]; }
  // (a count the card data gave only words for is those words: "card types among cards in all graveyards")
  // (… and a count of distinct values, "the number of card types among cards in your graveyard", that the data filed as a
  // plain count of the cards themselves (Nethergoyf: zone graveyard, controller you) is the words too: a card count there
  // is a different number)
  const amongWords = /^(?:the number of )?(?:card types?|colou?rs|basic land types?) among\b/.test(w) && e.n && e.n.kind === 'count' && e.n.of && !/\bamong\b/.test(String(e.n.of.text || ''));
  const wordsOnly = amongWords || (e.n && e.n.kind === 'count' && e.n.of && Object.keys(e.n.of).every(k => k === 'text'));
  let q = e.n && (e.n.kind === 'count' || e.n.kind === 'variable' || e.n.kind === 'devotion') && !plus && !wordsOnly ? e.n : { kind: 'variable', formula: w };
  // e3 (Caller of the Hunt): "… creatures of the chosen type on the battlefield": every player's (the data's count lacks `all`)
  if (q.kind === 'count' && q.of && q.of.controller === 'any' && !q.of.all && /\bon the battlefield$/.test(w)) q = Object.assign({}, q, { of: Object.assign({}, q.of, { all: true }) });
  return { q, plus };
};

/**
 * The readings that do not need the "becomes" grammar. True when this effect is settled here.
 * (called by read/change_type.js for every set_pt effect before it tries the sentence)
 */
function early(e, a, def) {
  const t = (a.text || '').length;
  const PUMP = require('./pump');
  if (PUMP.doubling && PUMP.doubling(e)) { put(e, { form: 'by', by: 'pump', _t: t }); return true; }
  const own = lc(e.text || ''), whole = lc(a.text || '');
  // e3e415 (Wood Elemental, Dracoplasm): the size from what was sacrificed as it entered (read/sacrifice_forced.js entersSacAny; Game#_entered)
  if (require('./sacrifice_forced').entersSacAny(def) && (/\bpower and toughness are each equal to the number of forests sacrificed as it entered\b/.test(whole) || /\bpower becomes the total power of those creatures and its toughness becomes their total toughness\b/.test(whole))) { put(e, { form: 'by', by: 'enters_sac_any', _t: t }); return true; }
  // c5c34c (Warden of the Wall): "During turns other than yours, this artifact is a 2/3 Gargoyle artifact creature with flying.":
  // filter.js yourTurnCreature (Game#isCreature, Game#chars P/T, filter.js subtypes)
  if (/^during turns other than yours, this artifact is an? \d+\/\d+ [a-z]+ artifact creature with flying\.?$/.test(whole.trim()) && def && require('../filter').yourTurnCreature(def)) { put(e, { form: 'by', by: 'your_turn_creature', _t: t }); return true; }
  // e3e415 (Brine Hag): "When this creature dies, change the base power and toughness of all creatures that dealt damage to it this turn to
  // 0/2. (This effect lasts indefinitely.)": each creature its filter keeps (filter.js "that dealt damage to it this turn": the dead
  // creature's hurtBy this turn), base size set for good (613.4b)
  { const bm = /^when (?:this creature|~) dies, change the base power and toughness of all creatures that dealt damage to it this turn to (\d+)\/(\d+)\.?(?: \(this effect lasts indefinitely\.\))?$/.exec(whole.trim());
    if (bm && (!own || own === 'base power and toughness ' + bm[1] + '/' + bm[2])) { put(e, { form: 'shape', scope: { k: 'each', filter: { types: ['creature'], text: 'that dealt damage to it this turn' }, whose: 'any', other: false }, dur: { k: 'perm' }, sp: { pt: { p: +bm[1], t: +bm[2] }, harm: true, quoted: null }, _t: t }); return true; } }
  // trip3 (The Capitoline Triad): the emblem's "Creatures you control have base power and toughness 9/9." under its grant: the emblem's
  // static (read/grant_ability.js emblem static, the copy with the quote's words read here as a shape)
  if (!own && e.pump && /\byou get an emblem with "creatures you control have base power and toughness \d+\/\d+\.?"$/.test(whole.trim())) { put(e, { form: 'by', by: 'grant_ability', _t: t }); return true; }
  // T326 (Ms. Marvel, Kamala Khan): the granted "~'s base power is equal to …" is the grant's own (read/grant_ability.js base_power_q)
  if (/^base power is equal to /.test(own) && /\bgains "[^"]*'s base power is equal to [^"]*"$/.test(whole.trim())) { put(e, { form: 'by', by: 'grant_ability', _t: t }); return true; }
  // T326 (Serene Master): "Whenever this creature blocks, exchange its power and the power of target creature it's blocking until end
  // of combat.": each gets the other's power as it resolves, a base power (613.4b) until end of combat (effects.js exchangePower)
  if (/^exchange its power and the power of target creature it'?s blocking until end of combat\.?$/.test(own.trim()) && a.kind === 'triggered' && a.trigger && a.trigger.event === 'block') { put(e, { form: 'exchange_power', with: 'blocked_target', dur: 'combat', _t: t }); return true; }
  // e3e415 (Chariot of the Sun): "{2}, {T}: Until end of turn, target creature you control gains flying and has base toughness 1.": that one
  // side on the grant's target (scope 'it'), until end of turn (613.4b)
  { const bm = /^has base (power|toughness) (\d+)$/.exec(own.trim());
    if (bm && /^[^:]*: until end of turn, target creature you control gains [a-z ]+ and has base (?:power|toughness) \d+\.?$/.test(whole.trim()) && (a.effects || []).some(x => x && x !== e && x.op === 'grant_keyword' && x.target && x.target.n_targets === 1)) { put(e, { form: 'shape', scope: { k: 'it' }, dur: { k: 'eot' }, sp: { pt: bm[1] === 'power' ? { p: +bm[2], t: null } : { p: null, t: +bm[2] }, harm: false, quoted: null }, _t: t }); return true; } }
  // c5c34c (Vincent's Limit Break): a tier "Galian Beast — {0} — 3/2." of "target creature you control … has the chosen base power and
  // toughness" until end of turn: that size on the head's target (scope 'it': the grant's aimed creature), until end of turn (613.4b)
  { const tm = /^(?:•\s*)?[^—–{}]+?\s*[—–]\s*(?:\{[^}]+\})+\s*[—–]\s*(\d+)\/(\d+)\.?$/.exec(own.trim());
    if (tm && /^until end of turn, target creature you control gains "[^"]*" and has the chosen base power and toughness\.?$/.test(lc(def && def.text || '').split('\n').map(x => x.trim()).find(x => /chosen base power/.test(x)) || '')) { put(e, { form: 'shape', scope: { k: 'it' }, dur: { k: 'eot' }, sp: { pt: { p: +tm[1], t: +tm[2] }, harm: false, quoted: null }, tierPt: true, _t: t }); return true; } }
  // c5c34c (Vedalken Squirrel-Whacker): "As this creature enters, roll a six-sided die twice. Its base power becomes the first result and
  // its base toughness becomes the second result." (614.12: as it enters; effects.js dice_pt sets obj.setP / setT, 613.4b) and "If you
  // would roll one or more six-sided dice, instead roll them and you may exchange one result with this creature's base power or base
  // toughness" (effects.js rollDiceN diceSwapOf)
  if (/^its base power becomes the first result and its base toughness becomes the second result\.?$/.test(own.trim()) && /^as this creature enters, roll a six-sided die twice\./.test(whole.trim())) { put(e, { form: 'dice_pt', n: 2, sides: 6, _t: t }); return true; }
  if (/^you may exchange one result with this creature's base power or base toughness$/.test(own.trim()) && /^if you would roll one or more six-sided dice, instead roll them and you may exchange one result with this creature's base power or base toughness\.?$/.test(whole.trim())) { put(e, { form: 'by', by: 'dice_swap', _t: t }); return true; }
  // c5c34c (Creepy Puppeteer): "Whenever this creature attacks, if you attacked with exactly one other creature this combat, you may have
  // that creature's base power and toughness become 4/3 until end of turn": the one other creature declared as an attacker
  // (effects.js shape scope 'other_attacker'), a base size (613.4b) until end of turn
  { const pm = /^you may have that creature'?s base power and toughness become (\d+)\/(\d+) until end of turn\.?$/.exec(own.trim());
    if (pm && a.kind === 'triggered' && a.trigger && a.trigger.event === 'attack' && /^if you attacked with exactly one other creature this combat$/.test(lc(a.trigger.condition && a.trigger.condition.text).trim())) {
      put(e, { form: 'shape', scope: { k: 'other_attacker' }, dur: { k: 'eot' }, sp: { pt: { p: +pm[1], t: +pm[2] }, harm: false, quoted: null, may: true }, _t: t }); return true; } }
  // c5 (Master of Winds): "you may have this creature's base power and toughness become 4/1 or 1/4 until end of turn": one of the two
  // or neither (effects.js set_pt 'pt_choice'; the AI: the first on its own turn, the second on another's)
  { const pm = /\byou may have (?:this creature|~)'?s base power and toughness become (\d+)\/(\d+) or (\d+)\/(\d+) until end of turn\b/.exec(whole);
    if (pm) { put(e, { form: 'pt_choice', opts: [[+pm[1], +pm[2]], [+pm[3], +pm[4]]], may: true, _t: t }); return true; } }
  // c5 (Sentinel): "Change this creature's base toughness to 1 plus the power of target creature blocking or blocked by this
  // creature. (This effect lasts indefinitely.)": that creature, targeted as it goes on the stack; a base toughness (613.4b) with no end
  // (effects.js set_pt 'tou_plus_blocker')
  // c5c34c (Riptide Mangler): "Change this creature's base power to target creature's power." (indefinitely: effects.js set_pt 'pow_of_target');
  // (Wall of Tombstones): "At the beginning of your upkeep, change this creature's base toughness to 1 plus the number of creature cards in
  // your graveyard." (effects.js set_pt 'tou_plus_gy')
  /* c5c34c (Halfdane): "At the beginning of your upkeep, change this creature's base power and toughness to the power and toughness of
     target creature other than this creature until the end of your next upkeep.": both, the target's as it resolves (effects.js set_pt
     'pt_of_target'; Game#yourTurn ends it after this player's next upkeep, mod until 'next_upkeep_end') */
  if (a && a.kind === 'triggered' && a.trigger && a.trigger.event === 'upkeep' && own.trim() === 'change base power and toughness to the power and toughness of target creature other than this one until the end of your next upkeep') { put(e, { form: 'pt_of_target', other: true, until: 'next_upkeep_end', _t: t }); return true; }
  if (/\bchange (?:this creature|~)'?s base power to target creature'?s power\b/.test(whole)) { put(e, { form: 'pow_of_target', _t: t }); return true; }
  if (/\bchange (?:this creature|~)'?s base toughness to 1 plus the number of creature cards in your graveyard\b/.test(whole)) { put(e, { form: 'tou_plus_gy', _t: t }); return true; }
  // c5c34c (Sworn Defender): "This creature's power becomes the toughness of target creature blocking or being blocked by this creature
  // minus 1 until end of turn, and its toughness becomes 1 plus the power of that creature until end of turn." (effects.js set_pt 'sworn')
  if (/\b(?:this creature|~)'?s power becomes the toughness of target creature blocking or being blocked by (?:this creature|~) minus 1 until end of turn, and its toughness becomes 1 plus the power of that creature until end of turn\b/.test(whole)) { put(e, { form: 'sworn', _t: t }); return true; }
  if (/\bchange (?:this creature|~)'?s base toughness to 1 plus the power of target creature blocking or blocked by (?:this creature|~)\b/.test(whole)) { put(e, { form: 'tou_plus_blocker', _t: t }); return true; }
  // c5 (Amplifire): "… reveal cards from the top of your library until you reveal a creature card. Until your next turn, this creature's
  // base power becomes twice that card's power and its base toughness becomes twice that card's toughness.": the card the reveal found
  // (effects.js set_pt 'twice_hit': ctx.revealHit), a base P/T (613.4b) until its controller's next turn
  if (/^this creature'?s base power becomes twice that card'?s power and its base toughness becomes twice that card'?s toughness\.?$/.test(own.trim()) && /\breveal cards from the top of your library until you reveal a creature card\. until your next turn, this creature'?s base power becomes twice that card'?s power\b/.test(whole)) { put(e, { form: 'twice_hit', _t: t }); return true; }
  // c5c34c (Burden of Proof): "Enchanted creature gets +2/+2 as long as it's a Detective you control. Otherwise, it has base power and
  // toughness 1/1 and can't block Detectives.": the host's base P/T, while the first condition does not hold (Game#_statics notCond)
  { const bm = /^enchanted creature gets \+\d+\/\+\d+ as long as it'?s an? [a-z]+ you control\. otherwise, it has base power and toughness (\d+)\/(\d+) and can'?t block [a-z]+\.?$/.exec(whole.trim());
    if (bm && /^(?:otherwise, )?it has base power and toughness \d+\/\d+$/.test(own.trim()) && /^otherwise$/i.test(String((e.condition && e.condition.text) || '').trim())) { put(e, { form: 'shape', scope: { k: 'host' }, dur: { k: 'static' }, sp: { pt: { p: +bm[1], t: +bm[2] }, harm: true, quoted: null }, _t: t }); return true; } }
  // (c5c34c Ambassador Blorpityblorpboop: "you may have this creature's base power become equal to the total power of all stickers on
  // permanents you control …": no sticker sheet, no sticker is put (read/attach.js 'sticker'): the total is 0, and the "may" is declined)
  if (/\bstickers?\b/.test(own) || /^(\{[^}]+\})+ — \d+\/\d+$/.test(whole.trim())) { put(e, { form: 'by', by: 'sticker', _t: t }); return true; }
  // T326 (Evra, Halcyon Witness): "Exchange your life total with ~'s power" is the gain_life beside it (read/gain_life.js
  // exchange_stat sets the power too)
  if (/^exchange (?:your|target opponent'?s) life total with [^.]+'s (?:power|toughness)\.?$/.test(own) && (a.effects || []).some(x => x && x !== e && x.op === 'gain_life')) { put(e, { form: 'by', by: 'gain_life', _t: t }); return true; }
  // T195 (Duplicant, 607.2a imprint): "As long as a card exiled with this creature is a creature card, this creature has the power,
  // toughness, and creature types of the last creature card exiled with it. It's still a Shapeshifter." Layers 4 and 7b, while a
  // creature card exiled with it is there (Game#_chars, filter.js subsOf: def.rdImprint)
  { const nm = def ? lc(def.name).split(' // ')[0] : '', o2 = nm ? own.split(nm).join('~') : own, c = lc((e.condition && e.condition.text) || '');
    const IMP = /^(?:~|this creature) has the power, toughness, and creature types of the last creature card exiled with (?:it|~|this creature)\.(?: it'?s still an? ([a-z]+)\.)?$/;
    const m = IMP.exec(o2.trim());
    if (m && (!c || /^as long as a card exiled with (?:~|this creature) is a creature card$/.test(c.split(nm || '\u0000').join('~').trim()))) {
      put(e, { form: 'by', by: 'imprint', still: m[1] || null, condRead: true, _t: t }); return true;   // (parse: def.rdImprint)
    } }
  // e2 (Corrupted Shapeshifter): "As this creature enters, it becomes your choice of a 3/3 creature with flying, a 2/5 creature with
  // vigilance, or a 0/12 creature with defender": one choice's base size (613.4b, layer 7b) on itself for as long as it stays, set
  // as it enters (read/replacement.js runs the choice then, 614.12); the keyword beside it is grant_keyword's
  // T326 (Molten Sentry): "As this creature enters, flip a coin. If the coin comes up heads, this creature enters as a 5/2 creature with
  // haste. If it comes up tails, …": each branch's size, as Corrupted Shapeshifter's (read/replacement.js COIN_SHAPE; the branch the flip's)
  { const pm = /^enters as an? (\d+)\/(\d+) creature$/.exec(own.trim());
    if (pm && a.kind === 'replacement' && COIN_SHAPE.test(whole.trim())) { put(e, { form: 'shape', scope: { k: 'self' }, dur: { k: 'perm' }, sp: { pt: { p: +pm[1], t: +pm[2] }, harm: false, quoted: null }, _t: t }); return true; } }
  // c5c34c (Aquamorph Entity): each option a bare size, as the data's pump holds it (read/replacement.js runs the choice as it enters or
  // is turned face up)
  if (!own && e.pump && Number.isFinite(e.pump.p) && Number.isFinite(e.pump.t) && a.kind === 'replacement' && SIZE_CHOICE.test(whole.trim())) { put(e, { form: 'shape', scope: { k: 'self' }, dur: { k: 'perm' }, sp: { pt: { p: e.pump.p, t: e.pump.t }, harm: false, quoted: null }, _t: t }); return true; }
  { const pm = /^an? (\d+)\/(\d+) creature$/.exec(own.trim());
    if (pm && a.kind === 'replacement' && SHAPE_CHOICE.test(whole.trim())) { put(e, { form: 'shape', scope: { k: 'self' }, dur: { k: 'perm' }, sp: { pt: { p: +pm[1], t: +pm[2] }, harm: false, quoted: null }, _t: t }); return true; } }
  { const pm = /^an? (\d+)\/(\d+) (wall )?artifact creature(?: with ([a-z]+))?(?: in addition to its other types)?$/.exec(own.trim());
    if (pm && a.kind === 'replacement' && SHAPE_CHOICE2.test(whole.trim())) { const sp = { pt: { p: +pm[1], t: +pm[2] }, harm: false, quoted: null, types: { add: ['artifact', 'creature'] } };
      if (pm[3]) sp.subs = { add: ['wall'], kind: 'creature' }; if (pm[4]) sp.kws = [pm[4]];
      put(e, { form: 'shape', scope: { k: 'self' }, dur: { k: 'perm' }, sp, _t: t }); return true; } }
  if (/^level \d|^\d+\+? \|/m.test(whole) && !own) { put(e, { form: 'by', by: 'keyword', _t: t }); return true; }      // level up / station boxes (k7d, k7e)
  // a characteristic-defining ability: the card's own static sentence about its own size
  if (a.kind === 'static' || a.kind === 'cda') {
    const nm = def ? lc(def.name).split(' // ')[0] : '';
    for (const line of String(a.text || '').replace(/\([^)]*\)/g, ' ').split(/\n+/)) {
      let c = lc(line).replace(/\s+/g, ' ').trim();
      if (nm) { c = c.split(nm).join('~'); const sh = nm.split(/,| the /)[0]; if (sh && sh.length > 2 && sh !== nm) c = c.replace(new RegExp('\\b' + sh.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + "(?='s)", 'g'), '~'); }
      // "Ashaya's power …" on a card whose name holds that word: the card (its short name, however the name is written)
      { const pm = /^((?:[a-z' ,-]+? — )?)([a-z][a-z -]*?)'s (?=power |toughness )/.exec(c); if (pm && nm && pm[2] !== '~' && nm.split(/[ ,]+/).includes(pm[2])) c = pm[1] + "~'s " + c.slice(pm[0].length); }
      // c5 (Angry Mob, printed 2+*/2+*): "During your turn, ~'s power and toughness are each equal to 2 plus the number of Swamps your
      // opponents control. During turns other than yours, ~'s power and toughness are each 2.": a CDA that counts only during its
      // controller's turn (rd.yourTurn; game.js _chars); otherwise the printed 2/2, which the second sentence is (form 'by' cda)
      if (/^during turns other than yours, ~'s power and toughness are each 2\.?$/.test(c) && def && def.basePower === 2 && def.baseToughness === 2) { put(e, { form: 'by', by: 'cda', _t: t }); return true; }
      { const ym = /^during your turn, ~'s power and toughness are each equal to (2 plus the number of swamps your opponents control)\.?$/.exec(c);
        if (ym && def && def.basePower === 2 && def.baseToughness === 2) { const { q, plus } = quantityOf(e, ym[1]);
          if (!require('../filter').countable(q)) { put(e, { unread: 'counted amount not read: ' + ym[1], _t: t }); return true; }
          put(e, { form: 'cda', p: q, t: q, plus, tPlus: 0, yourTurn: true, condRead: true, _t: t }); return true; } }
      // c5c34c (Gaea's Liege, printed */*): "As long as ~ isn't attacking, its power and toughness are each equal to the number of Forests
      // you control. As long as ~ is attacking, … the number of Forests defending player controls.": one CDA (rd.atkDefending: while it
      // attacks, game.js _chars counts that subtype among the defending player's permanents); the second sentence is the first's
      { const gm = /^as long as ~ (isn't|is) attacking, its power and toughness are each equal to the number of ([a-z]+)s (you control|defending player controls)\.?$/.exec(c);
        if (gm && e.condition && (gm[1] === 'is') === (gm[3] === 'defending player controls')) {
          if (gm[1] === 'is') { put(e, { form: 'by', by: 'cda', _t: t }); return true; }
          const sub = gm[2].charAt(0).toUpperCase() + gm[2].slice(1), q = { kind: 'count', of: { sub: [sub], controller: 'you' } };
          put(e, { form: 'cda', p: q, t: q, plus: 0, tPlus: 0, atkDefending: sub, condRead: true, _t: t }); return true; } }
      // c5c34c (Shapeshifter): "~'s power is equal to the last chosen number and its toughness is equal to 7 minus that number": the number
      // its enters / upkeep choices keep on it (effects.js choose keep; filter.js quantity 'the last chosen number'), none yet: 0
      if (/^(?:~|this creature)'s power is equal to the last chosen number and its toughness is equal to 7 minus that number\.?$/.test(c) && !e.condition) {
        put(e, { form: 'cda', p: { kind: 'variable', formula: 'the last chosen number' }, t: { kind: 'variable', formula: '7 minus the last chosen number' }, plus: 0, tPlus: 0, _t: t }); return true; }
      // c5c34c (Sutured Ghoul): "~'s power is equal to the total power of the exiled cards and its toughness is equal to their total toughness":
      // the cards its enters replacement exiled (marked exiled with it, read/exile.js marks), their printed size (filter.js exiledTotal)
      if (/^~'s power is equal to the total power of the exiled cards and its toughness is equal to their total toughness\.?$/.test(c) && !e.condition) {
        put(e, { form: 'cda', p: { kind: 'variable', formula: 'the total power of the cards exiled with it' }, t: { kind: 'variable', formula: 'the total toughness of the cards exiled with it' }, plus: 0, tPlus: 0, _t: t }); return true; }
      const m = CDA.exec(c);
      if (!m) continue;
      if (e.condition || /\bas long as\b|\bduring\b/.test(c)) break;
      // T216: the data splits "… and its toughness is equal to that number plus 1" into a second effect whose amount is
      // "that number plus 1" (Lhurgoyf): the count is the sibling set_pt effect's of the same sentence
      const sib = /^that number\b/.test(lc(e.n && e.n.formula).trim()) ? (a.effects || []).find(x => x !== e && x.op === 'set_pt' && x.n && x.n.kind === 'count') : null;
      let { q, plus } = quantityOf(sib || e, m[2]);
      // T216: "… cards in all graveyards" filed as a graveyard count (Lhurgoyf): every player's graveyard (filter.js of.allGy)
      if (/\bcards? in all graveyards$/.test(m[2].trim()) && q && q.kind === 'count' && q.of && q.of.zone === 'graveyard' && !q.of.text) q = Object.assign({}, q, { of: Object.assign({}, q.of, { allGy: true }) });
      const both = /^power and/.test(m[1]), pOnly = /^power is/.test(m[1]), goyf = /and its toughness is equal to that number/.test(c);
      const tPlus = goyf ? (m[3] ? (NUM[m[3]] || +m[3] || 0) : 0) : 0;
      // c5c34c (Living Lore): "power and toughness are each equal to the exiled card's mana value": the card its "As this creature enters,
      // exile …" replacement exiled with it (read/exile.js marks it; read/amount.js exiledWithSrc mv)
      if (/^the exiled card'?s mana value$/.test(m[2].trim()) && def && (def.replacements || []).some(r => r && r.a && r.a.replaces && r.a.replaces.event === 'etb' && /^as (?:~|this creature) enters, exile an? [a-z ]+ card from your graveyard\.?$/.test(lc(String(r.a.text || '').replace(new RegExp(String(def.name || '~').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '~')).trim()))) { q = { kind: 'variable', formula: 'the mana value of the card exiled with this permanent' }; plus = 0; }
      // e3e415 (Roxi, Publicist to the Stars): "the number of permanents you control with an art sticker plus the number of cards in your
      // graveyard with an art sticker": no sticker sheet here, no sticker is ever put (read/put_counter.js 'sticker'): none, so 0
      if (/^the number of permanents you control with an art sticker plus the number of cards in your graveyard with an art sticker$/.test(m[2].trim())) { q = { kind: 'fixed', value: 0 }; plus = 0; }
      // an amount the game has no way to count is not read (the tail: the quantity it needs)
      if (!require('../filter').countable(q)) { put(e, { unread: 'counted amount not read: ' + String(q.formula || (q.of && q.of.text) || m[2]).slice(0, 100), _t: t }); return true; }
      const rd = { form: 'cda', p: both || pOnly ? q : null, t: both || goyf ? q : !pOnly ? q : null, plus, tPlus, _t: t };
      put(e, rd);
      return true;
    }
  }
  return false;
}

function parse(def) {
  for (const d of [def, def && def.backDef].filter(Boolean)) {
    // read/change_type.js reads the sentences (it runs first and calls early()); here: what the card's own size is
    let cda = null;
    for (const rec of d.statics || []) for (const e of (rec.a && rec.a.effects) || []) if (e.op === 'set_pt' && e.rd && e.rd.form === 'cda') { cda = cda || { p: null, t: null, plus: 0, tPlus: 0, rec, e }; if (e.rd.p) { cda.p = e.rd.p; cda.plus = e.rd.plus; } if (e.rd.t) { cda.t = e.rd.t; cda.tPlus = e.rd.tPlus; if (!e.rd.p) cda.plusT = e.rd.plus; } if (e.rd.yourTurn) cda.yourTurn = true; if (e.rd.atkDefending) cda.atkDefending = e.rd.atkDefending; }
    Object.defineProperty(d, 'rdCda', { value: cda, enumerable: false, writable: true, configurable: true });
    let imp = null;
    for (const rec of d.statics || []) for (const e of (rec.a && rec.a.effects) || []) if (e.op === 'set_pt' && e.rd && e.rd.by === 'imprint') imp = { still: e.rd.still };
    Object.defineProperty(d, 'rdImprint', { value: imp, enumerable: false, writable: true, configurable: true });   // T195 (Duplicant)
  }
}
function read(e, a, def) { return require('./change_type').read(e, a, def); }

module.exports = { COIN_SHAPE, SHAPE_CHOICE, SHAPE_CHOICE2, SIZE_CHOICE, parse, read, of: read, early, CDA };
