'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// T326 (Stangg, Echo Warrior): the token made first ("create <Name>, a … token") then "for each aura and equipment attached to ~, create a
// token that's a copy of it attached to <Name>"
const SAC_AURA = /\bsacrifice an aura attached to [^.]+\. when you sacrifice an aura this way, for each other attacking creature you control, create a token that'?s a copy of that aura attached to that creature\./;
const COPY_ATTACHED = /\bcreate ([a-z' -]+), an? [^.]*\btoken\b[^.]*\.(?: [^.]+\.)? for each aura and equipment attached to [^,]+, create a token that'?s a copy of it attached to \1\./;
// Reader for the part repeat_for_each (P26b, 10 Dec): what a "for each …" / "… N times" / "repeat this process" effect
// repeats and how, read once when the card is loaded. effects.js OPS.repeat_for_each (and its runList cases) read e.rd only:
//
//   form 'count'            the effects in e.sub, once for each of a count the data names in e.n (608.2h: counted once,
//                           as it resolves): "For each opponent, create two 3/3 … tokens" (Furygale Flocking), "Draw a
//                           card for each green creature you control" (Freyalise), "Investigate two times"
//                           rd.among 'revealed' | 'milled' | 'discarded' (+ rd.kinds, "nonland"): the count is of the cards an
//                           earlier effect of the ability revealed / milled / discarded (Selvala, Explorer Returned)
//        'by'               words another part reads (rd.by: 'pump' for "gets +1/+1 for each …", read/pump.js readEach)
//        'power_sum'        "each … creature deals damage equal to its power to target …" (Signature Slam): one target
//                           takes the sum, once
//        'copy_tokens'      "For each token you control, create a token that's a copy of that permanent" (Second Harvest;
//                           rd.type 'creature' for Rhys the Redeemed's creature tokens)
//        'per_opp'          "For each opponent, exile up to one target nonland permanent that player controls" (Grasp of
//                           Fate): the sub once per opponent, its target among that player's permanents
//        'batch_tokens'     T6: "for each of them, create a token that's a copy of it" (Kambal): each token of the batch
//        'base_gap'         T6: Sovereign Okinec Ahau: +1/+1 counters on each creature you control, its power above its base
//        'connive_all'      T6: "Each creature that convoked this spell connives" (Lethal Scheme): the connive does them all, once
//        'once'             "Put a +1/+1 counter on each attacking creature you control" (Drana) filed as a repeat: once, on
//                           every one of them (the sub's filter, all)
//        'tempted'          "For each opponent who searches a library this way" (tempting offer: ctx.tempted)
//        'shares_type'      "it gets +1/+0 … for each other attacking creature that shares a creature type with it"
//                           (Shared Animosity)
//        'colour_counter'   "For each color, put a +1/+1 counter on a <subtype> you control of that color" (rd.sub)
//        'removed_ctl_token' "For each creature exiled / destroyed this way, its controller creates …" (Curse of the Swine)
//   unread  the words, when not understood (the handler records a gap and does nothing): every "that player" /
//           "that permanent" / "this way" / "repeat this process" / coin and vote wording not listed above.

const { lc, listOf } = require('./clauses');
const PUMP = require('./pump');

// The sub-effects a plain count may repeat: each one is whole by itself (no word in it points at the thing counted).
const SAFE = new Set(['pump', 'create_token', 'draw', 'gain_life', 'lose_life', 'put_counter', 'mill', 'scry', 'surveil', 'investigate', 'add_mana', 'proliferate', 'damage', 'drain', 'discard', 'amass', 'connive', 'venture', 'explore']);
// Words that tie a repetition to the thing counted, a chosen thing, or an earlier result: not a plain count.
const ANAPHOR = /\b(?:that (?:player|opponent|permanent|card|creature|land|token|color|colou?r|type|kind|spell|many)|those|of that|its controller|their|they|them|of it|on it|to it|attached to it|this way|chosen at random|at random|who|each of|repeat|process|vote|votes|flip|coin|die|dice|roll|instead|unless|if|may|where|among|different|other than|except|tapped and attacking|attacking that)\b/;

// The "for each …" (or "… N times") sentence the effect was filed from: its own words, else the ability's one such sentence.
function wordsOf(e, a) {
  const own = lc(e.text).replace(/\.$/, '');
  if (own) return own;
  const ss = lc(a && a.text).replace(/\([^)]*\)/g, '').split(/(?<=\.)\s+|\n/).map(s => s.replace(/\.$/, '').trim())
    .map(s => s.replace(/^[^:"]*?:\s+/, m => (/[{}]|^[+−-]?\d|\b(?:sacrifice|discard|pay|tap|untap|exile|remove)\b/.test(m) ? '' : m))
      .replace(MN.HEAD, MN.cut).replace(/^(?:when|whenever|at the beginning of)\b[^,]*, (?:if [^,]*, )?/, '').trim())
    ;
  // twin (Furygale Flocking cast in a game: the spell's words are the whole card): a cost line ("This spell costs {1} less to cast for
  // each instant and sorcery card in your graveyard") is no repeat's sentence
  const fe = ss.filter(s => /\bfor each\b|\btimes\b|\brepeat\b/.test(s) && !/^this spell costs (?:\{[^}]+\})+ (?:less|more) to cast for each\b/.test(s));
  // twin (Felothar, Rights and Wrongs: "For each war vote, …. For each peace vote, …", the data's two repeats with no words): the
  // sentence its own count begins
  if (fe.length > 1 && e && e.n && e.n.formula) { const f = lc(e.n.formula).trim(), one = fe.filter(s => s.startsWith(f + ', ')); if (one.length === 1) return one[0]; }
  if (fe.length) return fe.length === 1 ? fe[0] : '';
  // no "for each" sentence: the one sentence with "each" ("Each creature you control that's a Wolf … deals damage equal to its power", Moonlight Hunt)
  const ea = ss.filter(s => /\beach\b/.test(s));
  return ea.length === 1 ? ea[0] : '';
}

// the sub-effect's own reading (its reader may not have run yet at load)
function subRd(x, a, def) { if (x.rd) return x.rd; const R = { lose_life: './lose_life' }[x.op]; if (!R) return null; try { return require(R).read(x, a, def); } catch (_) { return null; } }
function readWords(s, e, a, kind, def) {
  let m;
  const sub = (e.sub || []).filter(Boolean), sub0 = sub[0];
  // e2 (Topography Tracker): "instead it explores, then it explores again": the explore replacement (read/explore.js TWICE;
  // effects.js explore doubles each explore)
  if (require('./explore').TWICE.test(String((a && a.text) || '').trim())) return { form: 'by', by: 'explore' };
  // e3 (Kaboom!): "Choose any number of target players or planeswalkers. For each of them, reveal cards from the top of your library
  // until you reveal a nonland card, ~ deals damage equal to that card's mana value to that player or planeswalker, then you put the
  // revealed cards on the bottom of your library in any order": the whole sentence, its reveal and damage steps included (effects.js reveal_dmg_each)
  if (/^choose any number of target players or planeswalkers\. for each of them, reveal cards from the top of your library until you reveal a nonland card, (?:~|[^,]+?) deals damage equal to that card'?s mana value to that player or planeswalker, then you put the revealed cards on the bottom of your library in any order$/.test(s)) return { form: 'reveal_dmg_each' };
  // T326 (Super-Adaptoid): "choose another target creature. If that creature has haste and ~ doesn't, put a haste counter on ~. Do the
  // same for flying, first strike, …": each keyword counter (122.1b) the target has and the source lacks (effects.js kw_mirror)
  { const KC = ['flying', 'first strike', 'double strike', 'deathtouch', 'haste', 'hexproof', 'indestructible', 'lifelink', 'menace', 'reach', 'shadow', 'trample', 'vigilance'];
    const km = /choose another target creature\. if that creature has ([a-z ]+) and (?:~|[^,.]+) doesn'?t, put an? ([a-z ]+) counter on (?:~|[^,.]+)\. do the same for ([a-z ,]+)\.?$/.exec(lc((a && a.text) || '').trim());
    if (km && km[1] === km[2] && sub0 && sub0.op === 'put_counter' && /\(matching\)$/.test(String(sub0.counter_kind || '')) && e.target && e.target.object && e.target.object.other) {
      const kws = [km[1]].concat(km[3].split(/,? and |, /).map(x => x.trim()).filter(Boolean));
      if (kws.every(k => KC.includes(k))) return { form: 'kw_mirror', kws };
    } }
  // trip3 (Feather, Radiant Arbiter): "you may choose any number of other creatures that spell could target and pay {2} for each of those
  // creatures. If you do, for each of those creatures, copy that spell. The copy targets that creature.": the cast spell (the trigger's
  // event), one copy aimed at each creature chosen and paid for (effects.js 'pay_copy_each'); the copy under it is this reading's (rdBy)
  { const pm = /^you may choose any number of other creatures that spell could target and pay ((?:\{[^}]+\})+) for each of those creatures\. if you do, for each of those creatures, copy that spell\. the copy targets that creature\.?$/.exec(lc(e.text || s || '').trim());
    if (pm && sub.length === 1 && sub0.op === 'copy_spell') {
      try { Object.defineProperty(sub0, 'rdBy', { value: 'repeat_for_each', enumerable: false, configurable: true, writable: true }); Object.defineProperty(sub0, 'rd', { value: { key: 'by:repeat_for_each', form: 'by', by: 'repeat_for_each' }, enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
      return { form: 'pay_copy_each', cost: pm[1].toUpperCase() };
    } }
  // T326 (Judgment of Alexander): "each commander creature you control deals damage equal to its power to that creature" under "Whenever
  // damage from a creature is prevented this way": the prevention's rider does it (read/prevent_damage.js cmd_strike, prevent.js)
  if (/^each commander creature you control deals damage equal to its power to that creature\.?$/.test(lc(s).trim()) && e.condition && /^whenever damage from a creature is prevented this way\.?$/i.test(String(e.condition.text || '').trim())) return { form: 'by', by: 'prevent_damage' };
  // T326 (Izzet Staticaster: "{T}: This creature deals 1 damage to target creature and each other creature with the same name as that
  // creature."): the damage again to each other creature named as the target of the damage before it (effects.js same_name_dmg)
  if (sub.length === 1 && sub0.op === 'damage' && sub0.n && sub0.n.kind === 'fixed' && !sub0.target && /^and each other creature with the same name as that creature$/.test(s) && a && Array.isArray(a.effects)) {
    const prev = a.effects[a.effects.indexOf(e) - 1];
    if (prev && prev.op === 'damage' && prev.target && prev.target.n_targets === 1 && prev.target.object && (prev.target.object.types || []).join() === 'creature') {
      try { Object.defineProperty(sub0, 'rdBy', { value: 'repeat_for_each', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
      return { form: 'same_name_dmg', n: sub0.n.value };
    } }
  // T326 (Hypergenesis): "… each player may put … from their hand onto the battlefield. Repeat this process until no one puts a card onto
  // the battlefield.": the put does its own rounds (read/play_from_zone.js rd.repeat); this runs it once (effects.js sub_repeats)
  if (sub.length === 1 && sub0.op === 'play_from_zone' && /^repeat this process until no one puts a card onto the battlefield$/.test(s)) return { form: 'sub_repeats' };
  // e2 (Oversimplify): "Exile all creatures. Each player creates a 0/0 green and blue Fractal creature token and puts a number of
  // +1/+1 counters on it equal to the total power of creatures they controlled that were exiled this way.": one reading of both
  // sentences (effects.js 'oversimplify': each player's total, last known power as they left, 608.2h); the exile before it and
  // the steps under it are this reading's
  if (/^exile all creatures\. each player creates a 0\/0 [a-z ]+ fractal creature token and puts a number of \+1\/\+1 counters on it equal to the total power of creatures they controlled that were exiled this way\.?$/.test(lc(a && a.text).trim())
    && sub.length === 2 && sub0.op === 'create_token' && sub0.token && sub[1].op === 'put_counter') {
    const ex = ((a && a.effects) || []).filter(x => x && x.op === 'exile');
    if (ex.length === 1) { for (const x of [ex[0], sub0, sub[1]]) Object.defineProperty(x, 'rdBy', { value: 'repeat_for_each', configurable: true, writable: true, enumerable: false });
      return { form: 'oversimplify' }; } }
  // c5c34c (Stangg, Echo Warrior): "For each Aura and Equipment attached to Stangg, create a token that's a copy of it attached to Stangg
  // Twin. Sacrifice all tokens created this way at the beginning of the next end step.": a token copy of each, attached to the token the
  // ability made (ctx.madeAll), then every token the ability made sacrificed at the next end step (effects.js 'attached_copies'); the
  // copy and the sacrifice are this reading's
  if (/^for each aura and equipment attached to [^,]+, create a token that'?s a copy of it attached to [^.]+$/.test(s) && sub.length === 1 && sub0.op === 'copy_permanent') {
    const effs = (a && a.effects) || [], sac = effs[effs.indexOf(e) + 1];
    if (sac && sac.op === 'sacrifice_forced' && /^sacrifice all tokens created this way at the beginning of the next end step\.?$/i.test(String(sac.text || '').trim())) {
      for (const x of [sub0, sac]) Object.defineProperty(x, 'rdBy', { value: 'repeat_for_each', configurable: true, writable: true, enumerable: false });
      return { form: 'attached_copies' }; } }
  // c5c34c (Riku of Many Paths): "choose up to X, where X is the number of times you chose a mode for that spell — …" filed as a
  // repeat over its modal: one choice of up to X modes (read/modal.js maxSpellModes), once
  if (/^choose up to x, where x is the number of times you chose a mode for that spell\b/.test(s) && sub.length === 1 && sub0.op === 'modal') return { form: 'once' };
  // c5c34c (Nihiloor): "for each opponent, tap up to one untapped creature you control. When you do, gain control of target creature
  // that player controls with power less than or equal to the tapped creature's power for as long as you control ~": per opponent,
  // a tap of your own (the cost of the reflexive "when you do", 603.12) and the take it pays for (effects.js 'tap_steal'); the tap
  // and the take under it are this reading's
  if (/^for each opponent, tap up to one untapped creature you control\. when you do, gain control of target creature that player controls with power less than or equal to the tapped creature'?s power for as long as you control [^.]+$/.test(s)
    && sub.length === 2 && sub0.op === 'tap' && sub[1].op === 'gain_control') {
    for (const x of sub) Object.defineProperty(x, 'rdBy', { value: 'repeat_for_each', configurable: true, writable: true, enumerable: false });
    return { form: 'tap_steal' }; }
  // T326 (Cleansing): "for each land, destroy that land unless any player pays 1 life": each land in turn, every player in turn order
  // (101.4) may pay the life to keep it; those no one paid for are destroyed (effects.js 'each_unless_life'); the destroy is this reading's
  if ((m = /^for each (land|creature|artifact|enchantment|permanent), destroy that \1 unless any player pays (\d+) life$/.exec(s)) && sub.length === 1 && sub0.op === 'destroy') {
    Object.defineProperty(sub0, 'rdBy', { value: 'repeat_for_each', configurable: true, writable: true, enumerable: false });
    return { form: 'each_unless_life', type: m[1], n: +m[2] }; }
  // e2 (Chaos Defiler): "for each opponent, choose a nonland permanent that player controls. Destroy one of them chosen at
  // random.": a choice (not a target) among each opponent's nonland permanents, then one of the chosen destroyed at random
  // (effects.js 'choose_destroy_random'); the destroy under it is this reading's
  if (/^for each opponent, choose an? nonland permanent that player controls\. destroy one of them chosen at random$/.test(s) && sub.length === 1 && sub0.op === 'destroy') {
    Object.defineProperty(sub0, 'rdBy', { value: 'repeat_for_each', configurable: true, writable: true, enumerable: false });
    return { form: 'choose_destroy_random' }; }
  // e2 (Rakdos, the Showstopper): "flip a coin for each creature that isn't a Demon, Devil, or Imp. Destroy each creature whose
  // coin comes up tails.": one flip per such creature (705), then the tails ones destroyed at once (effects.js 'coin_destroy');
  // the flip under it and the destroy after it are this reading's (rdBy)
  { const mm = /^(?:when [^,]+, )?flip a coin for each creature that isn'?t an? ([a-z]+(?:, [a-z]+)*,? or (?:an? )?[a-z]+)\. destroy each creature whose coin comes up tails\.?$/.exec(lc(a && a.text).trim());
    if (mm && sub.length === 1 && sub0.op === 'flip_coin') {
      const by = x => Object.defineProperty(x, 'rdBy', { value: 'repeat_for_each', configurable: true, writable: true, enumerable: false });
      const ds = ((a && a.effects) || []).filter(x => x && x.op === 'destroy');
      if (ds.length === 1) { by(sub0); by(ds[0]); return { form: 'coin_destroy', not: mm[1].split(/,? or |, /).map(w => w.replace(/^an? /, '').trim()).filter(Boolean) }; } } }
  // e2 (Sanar, Innovative First-Year): "reveal cards … until you reveal X nonland cards, where X is the number of colors among
  // permanents you control. For each of those colors, you may exile a card of that color from among the revealed cards. Then
  // shuffle.": one card of each such color (a different one each), from what the reveal turned over (effects.js 'color_exile');
  // the exile under it is this reading's
  if (/^for each of those colors, you may exile a card of that color from among the revealed cards\. then shuffle$/.test(s) && /\bwhere x is the number of colors among permanents you control\. for each of those colors, /.test(lc(a && a.text)) && sub.length === 1 && sub0.op === 'exile') {
    Object.defineProperty(sub0, 'rdBy', { value: 'repeat_for_each', configurable: true, writable: true, enumerable: false });
    return { form: 'color_exile' }; }
  // T326 (Fighting Chance): "For each blocking creature, flip a coin. If you win the flip, prevent all combat damage that would be dealt
  // by that creature this turn.": one flip per blocking creature (705), the prevention under the flip for each one won, with that
  // creature as ctx.last (effects.js 'coin_prevent'); the flip and the prevention are this reading's (rdBy)
  if (/^for each blocking creature, flip a coin\. if you win the flip, prevent all combat damage that would be dealt by that creature this turn\.?$/.test(lc(a && a.text).trim()) && sub.length === 1 && sub0.op === 'flip_coin') {
    const ps = []; (function walk(L) { for (const x of L || []) { if (!x) continue; if (x.op === 'prevent_damage') ps.push(x); walk(x.sub); walk(x.then); walk(x.else); } })(sub0.sub);
    if (ps.length === 1) { for (const x of [sub0, ps[0]]) Object.defineProperty(x, 'rdBy', { value: 'repeat_for_each', configurable: true, writable: true, enumerable: false });
      return { form: 'coin_prevent' }; } }
  // T326 (Hamlet Vanguard): "This creature enters with two +1/+1 counters on it for each other nontoken Human you control": the
  // enters-with counters (its put_counter) once per such permanent as it enters (effects.js 'enters_each'; read/replacement.js simple)
  if ((m = /^(?:this creature|~) enters with (?:a|one|two|three) \+1\/\+1 counters? on it for each other (nontoken )?([a-z]+) you control$/.exec(s)) && sub.length === 1 && sub0.op === 'put_counter') return { form: 'enters_each', nontoken: !!m[1], sub: m[2] };
  // T326 (Mysterious Stranger): "for each graveyard with an instant or sorcery card in it, exile target instant or sorcery card from
  // that graveyard": one target per such graveyard, chosen as it goes on the stack (effects.js 'gy_each_exile'); the exile under it
  // is this reading's (rdBy)
  if (/^for each graveyard with an instant or sorcery card in it, exile target instant or sorcery card from that graveyard$/.test(s) && sub.length === 1 && sub0.op === 'exile') {
    Object.defineProperty(sub0, 'rdBy', { value: 'repeat_for_each', configurable: true, writable: true, enumerable: false });
    return { form: 'gy_each_exile', types: ['instant', 'sorcery'] }; }
  // T326 (Vaevictis Asmadi, the Dire): "for each player, choose target permanent that player controls. Those players sacrifice those
  // permanents. Each player who sacrificed a permanent this way reveals the top card of their library, then puts it onto the
  // battlefield if it's a permanent card.": one target per player (chosen as it goes on the stack), then the rest (effects.js
  // 'sac_each_reveal'); the data's sacrifice under it and the branch after it are this reading's (rdBy)
  if (/^for each player, choose target permanent that player controls\. those players sacrifice those permanents$/.test(s) && sub.length === 1 && sub0.op === 'sacrifice_forced'
    && /\. each player who sacrificed a permanent this way reveals the top card of their library, then puts it onto the battlefield if it'?s a permanent card\.?$/.test(lc(a && a.text))) {
    const by = y => Object.defineProperty(y, 'rdBy', { value: 'repeat_for_each', configurable: true, writable: true, enumerable: false });
    by(sub0); for (const x of (a.effects || [])) if (x && x !== e && x.op === 'branch') { const fl = y => { by(y); for (const z of y.sub || []) if (z) fl(z); }; fl(x); }
    return { form: 'sac_each_reveal' }; }
  // T326 (Timesifter): "each player exiles the top card of their library. The player who exiled the card with the greatest mana value
  // takes an extra turn after this one. If two or more players' cards are tied for greatest, the tied players repeat this process
  // until the tie is broken.": one contest (effects.js 'mv_contest'); the data's two branches after it are this reading's (rdBy)
  if (/^each player exiles the top card of their library$/.test(s) && /\beach player exiles the top card of their library\. the player who exiled the card with the greatest mana value takes an extra turn after this one\. if two or more players'? cards are tied for greatest, the tied players repeat this process until the tie is broken\.?$/.test(lc(a && a.text))) {
    for (const x of (a.effects || [])) if (x && x !== e && x.op === 'branch') { const fl = y => { Object.defineProperty(y, 'rdBy', { value: 'repeat_for_each', configurable: true, writable: true, enumerable: false }); for (const z of y.sub || []) if (z) fl(z); }; fl(x); }
    return { form: 'mv_contest', prize: 'extra_turn' }; }
  // T344 (Wheel of Misfortune): "Each player who didn't choose the lowest number discards their hand, then draws seven cards": the
  // players above the lowest bid of the secret bid just revealed (effects.js bidOp, ctx.bids), each step for all of them in turn
  if (e.n && e.n.of && /^each player who didn'?t choose the (lowest|highest) number$/i.test(String(e.n.of.text || '').trim()) && /\bdeterm\w* the highest and lowest numbers\b/.test(lc(a && a.text)) && sub.length && sub.every(x => ['discard', 'draw'].includes(x.op) && x.target && x.target.who === 'each_player'))
    return { form: 'bid_seats', not: /lowest/i.test(e.n.of.text) ? 'low' : 'high' };
  // T344 (Expropriate): the data wraps a vote and its "For each time vote, …" branches in a repeat over each player: the vote is
  // the ability's own (effects.js voteAt), each branch loops its votes (read/vote.js vote_each); the wrapper runs them once
  if (/^(?:starting with you, )?each player (?:secretly )?votes for /.test(s) && sub.length && sub.every(x => x.op === 'branch' && x.condition && /^for each [a-z][a-z' -]* vote$/i.test(String(x.condition.text || '').trim()))) {
    const V = require('./vote').of(a && a.text); if (V && !V.unread && !V.round) return { form: 'vote_wrap' }; }
  // twin (Felothar, Rights and Wrongs): "For each war vote, put a +1/+1 counter on ~" / "For each peace vote, you draw a card and lose
  // 1 life": the steps once per such vote of the ability's own vote (effects.js voteAt; read/amount.js 'votes')
  { const m = /^for each ([a-z][a-z' -]*?) vote, (.+)$/.exec(s);
    if (m && !ANAPHOR.test(m[2]) && sub.length && sub.every(x => x && ['put_counter', 'draw', 'lose_life', 'gain_life', 'create_token'].includes(x.op) && !x.condition) && e.n && /^for each [a-z][a-z' -]*? vote$/i.test(String(e.n.formula || '').trim())) {
      const V = require('./vote').of(a && a.text); if (V && !V.unread && !V.round && V.opts.includes(m[1])) return { form: 'count' }; } }
  // T326 day B (Capital Punishment, Council's dilemma): "Each opponent sacrifices a creature of their choice for each death vote and
  // discards a card for each taxes vote": the sub once per such vote of the ability's own vote (effects.js voteAt; read/amount.js
  // 'votes' counts them)
  { const m = /^(?:each opponent )?(?:sacrifices a creature of their choice|discards a card) for each ([a-z][a-z' -]*?) vote$/.exec(s);
    if (m && sub.length === 1 && ['sacrifice_forced', 'discard'].includes(sub[0].op) && (sub[0].target || {}).who === 'each_opponent') {
      const V = require('./vote').of(a && a.text); if (V && !V.unread && !V.round && V.opts.includes(m[1])) return { form: 'count' }; } }
  // the data's own fields name these (an effect built at run time has no words)
  if (e.n && e.n.of && /shares a creature type with it/i.test(e.n.of.text || '') && sub.length === 1 && sub0.op === 'pump' && sub0.pump) return { form: 'shares_type' };
  if (e.n && e.n.of && /^opponents? who (?:(?:searches|search) a library this way|does|do)$/i.test(String(e.n.of.text || '').trim())) return { form: 'tempted' };
  // T326 (Mutalith Vortex Beast): "flip a coin for each opponent you have. For each flip you win, <A>. For each flip you lose, <B> to
  // that player": one flip per opponent, that opponent being "that player"; the flip_coin's sub on a win, the branch's on a loss
  if (/^(?:[a-z ]+ — )?(?:when [^,]+, )?flip a coin for each opponent you have\. for each flip you win, [^.]+\. for each flip you lose, [^.]+ to that player\.?$/.test(lc(a && a.text).trim()) && sub.length === 2 && sub0.op === 'flip_coin' && sub[1].op === 'branch' && /^for each flip you lose$/i.test(String((sub[1].condition && sub[1].condition.text) || '').trim())) return { form: 'flip_per_opp' };
  if (!s) return null;
  // T309: "<the process>. If you win, repeat this process." (Hoarder's Greed) / "… you may exile three cards from your graveyard.
  // If you do, repeat this process." (Insatiable Frugivore): the repeat is the last step of a branch that ends the ability: the
  // whole ability again (form 'whole_again', rd.prior = the ability's effects; the branch's own condition decides each time)
  if (/^(?:if you (?:do|win), )?repeat this process$/.test(lc(e.text).replace(/\.$/, '')) && !sub.length && a && Array.isArray(a.effects)) {
    const top = a.effects, br = top[top.length - 1], bs = br && br.op === 'branch' ? (br.sub || []) : [];
    // (the step "if you do" names, an exile of N cards from your graveyard: all N or none, effects.js rfeAllOrNone)
    const pv = bs[bs.length - 2];
    if (/^if you do\b/i.test(String(e.text || '').trim()) && pv && pv.op === 'exile' && pv.zone_from === 'graveyard' && pv.n && pv.n.kind === 'fixed') { try { Object.defineProperty(pv, 'rfeAllOrNone', { value: true, enumerable: false, configurable: true }); } catch (_) {} }
    if (bs.length && bs[bs.length - 1] === e && !top.includes(e)) { const r = { form: 'whole_again', ifDo: /^if you do\b/i.test(String(e.text || '').trim()) }; Object.defineProperty(r, 'prior', { value: top, enumerable: false }); return r; } }
  // c5c34c (Forbidden Ritual): "<steps>. You may repeat this process any number of times.": the steps before it in the ability, again
  // as often as its controller chooses (effects.js 'may_again'; the pilot's chooseRepeatProcess, no by default; MAX_REPEAT caps it)
  if (/^you may repeat this process any number of times$/.test(lc(e.text).replace(/\.$/, '').trim()) && !sub.length && a && Array.isArray(a.effects) && a.effects.includes(e) && a.effects.indexOf(e) > 0) {
    const r = { form: 'may_again' }; Object.defineProperty(r, 'prior', { value: a.effects.slice(0, a.effects.indexOf(e)), enumerable: false }); return r; }
  // house replay 24 Dec (Trade Secrets: "Target opponent draws two cards, then you draw up to four cards. That opponent may repeat this
  // process as many times as they choose."): the steps before it again while that opponent chooses (effects.js 'opp_may_again')
  if (/^that opponent may repeat this process as many times as they choose$/.test(lc(e.text).replace(/\.$/, '').trim()) && !sub.length && a && Array.isArray(a.effects) && a.effects.includes(e) && a.effects.indexOf(e) > 0) {
    const r = { form: 'opp_may_again' }; Object.defineProperty(r, 'prior', { value: a.effects.slice(0, a.effects.indexOf(e)), enumerable: false }); return r; }
  // e2 (Calamity, Galloping Inferno): "<steps>. Repeat this process once.": the steps before it in the ability, once more (the data's
  // sub is a copy of them, words dropped: those subs are this one's); effects.js 'prior_once'
  if (/^repeat this process once$/.test(lc(e.text).replace(/\.$/, '').trim()) && a && Array.isArray(a.effects) && a.effects.includes(e)) {
    const top = a.effects, prior = top.slice(0, top.indexOf(e));
    if (prior.length && (!sub.length || (sub.length === prior.length && sub.every((x, i) => x && x.op === prior[i].op)))) {
      for (const x of sub) try { Object.defineProperty(x, 'rdBy', { value: 'repeat_for_each', enumerable: false, configurable: true, writable: true }); Object.defineProperty(x, 'rd', { value: { key: 'by:repeat_for_each', form: 'by', by: 'repeat_for_each' }, enumerable: false, configurable: true, writable: true }); } catch (_) {}
      const r = { form: 'prior_once' }; Object.defineProperty(r, 'prior', { value: prior, enumerable: false }); return r; } }
  // T190 (Lim-Dûl's Vault): "As many times as you choose, you may pay 1 life, put those cards on the bottom of your library in
  // any order, then look at the top five cards of your library." after "Look at the top five cards of your library.": a loop the
  // controller stops (effects.js 'pay_look'); its steps are run here, the data's sub is not
  if ((m = /^as many times as you choose, you may pay (\w+) life, put those cards on the bottom of your library in any order, then look at the top (\w+) cards of your library$/.exec(s)) && a && (a.effects || []).some(x => x && x.op === 'look_at' && x !== e)) {
    const N = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 }, life = N[m[1]] || +m[1], n = N[m[2]] || +m[2];
    if (life > 0 && n > 0) return { form: 'pay_look', life, n }; }
  // T326 (Quarantine Field): "When this enchantment enters, for each isolation counter on it, exile up to one target nonland permanent
  // an opponent controls until this enchantment leaves the battlefield": the sub once per counter on the source as it goes on the
  // stack, each its own target, no permanent chosen twice (effects.js 'per_counter'); the sub's own reader reads the rest
  if ((m = /^for each ([a-z0-9+\/-]+) counter on (?:it|this [a-z]+|~), (?:exile|destroy|tap) up to one target [a-z ,-]+$|^for each ([a-z0-9+\/-]+) counter on (?:it|this [a-z]+|~), exile up to one target [a-z ,-]+ until (?:this [a-z]+|~) leaves the battlefield$/.exec(s))
    && sub.length === 1 && ['exile', 'destroy', 'tap'].includes(sub0.op) && sub0.target && sub0.target.object && sub0.target.up_to && (sub0.target.n_targets || 1) === 1) return { form: 'per_counter', kind: m[1] || m[2] };
  // T29 (Demonic Junker): "for each player, destroy up to one target creature that player controls": one destroy with a target
  // per player, all chosen as it goes on the stack (read/destroy.js form per_player, Dismantling Wave's), run once
  if (/^for each (?:player|opponent), destroy up to one target [a-z ]+? that player controls$/.test(s) && sub.length === 1 && sub0.op === 'destroy' && !sub0.text && sub0.target && sub0.target.up_to && sub0.target.n_targets === 1) return { form: 'once' };
  // T326 (All Suns' Dawn, Rogues' Gallery): "for each color, return up to one target [creature] card of that color from your
  // graveyard to your hand": one return with up to five targets, each of a different color it has (read/reanimate.js perColor), run once
  // T326 (Doubling Chant): "For each creature you control, you may search your library for a creature card with the same name as that
  // creature. Put those cards onto the battlefield, then shuffle": one search for all of them (read/search_library.js sameRef 'mine')
  if (/^for each creature you control, you may search your library for a creature card with the same name as that creature\. put those cards onto the battlefield, then shuffle$/.test(s) && sub.length === 1 && sub0.op === 'search_library' && (require('./search_library').read(sub0, a, def) || {}).sameRef === 'mine') return { form: 'once' };
  if (/^for each color, return up to one target (?:creature )?card of that color from your graveyard to your hand$/.test(s) && sub.length === 1 && (sub0.op === 'return_from_gy' || sub0.op === 'reanimate')) return { form: 'once' };
  // T326 (Mega Flare): "for each opponent, choose up to one target creature that player controls. ~ deals … damage … to each of the
  // chosen creatures": one damage with a target per opponent (read/damage.js to 'per_opp', Shellshock's), run once
  if (/^for each opponent, choose up to one target creature that player controls\. [^.]*\bdeals [^.]*\bdamage\b[^.]* to each of the chosen creatures$/.test(s) && sub.length === 1 && sub0.op === 'damage' && (require('./damage').read(sub0, a, def) || {}).to === 'per_opp') return { form: 'once' };
  // T326 day B (Doomsday Confluence): "Choose X. You may choose the same mode more than once." the modal's own count (read/modal.js
  // xExact, effects.js modeCount): the modal runs once and picks X modes
  // T326 (Bumi, King of Three Trials): "choose up to X, where X is …" filed as a repeat over the modal: the modal once, its count X (read/modal.js maxQ)
  if (/^choose up to x, where x is .+$/.test(s) && sub.length === 1 && sub0.op === 'modal' && (require('./modal').read(sub0, a, def) || {}).maxQ) return { form: 'once' };
  if (/^choose x\. you may choose the same mode more than once$/.test(s) && sub.length === 1 && sub0.op === 'modal' && (require('./modal').read(sub0, a, def) || {}).xExact) return { form: 'once' };
  // T326 (Precursor Golem): "that player copies that spell for each other Golem that spell could target. Each copy targets a
  // different one of those Golems.": the copy makes one per such Golem itself (read/copy_spell.js n per_creature sub): run once
  { const pm = /^that player copies that spell for each other ([a-z]+) that spell could target\. each copy targets a different one of those ([a-z]+)$/.exec(s);
    if (pm && (pm[2] === pm[1] + 's' || pm[2] === pm[1]) && sub.length === 1 && sub0.op === 'copy_spell') return { form: 'once' }; }
  // T29 (Mardu Siegebreaker): "for each opponent, create a tapped token that's a copy of the exiled card attacking that
  // opponent": the copy makes one per opponent itself (read/create_token.js copy.eachOpp 'attacking'): run once
  if (/^for each opponent, create a tapped token that'?s a copy of [^.]+? attacking that (?:opponent|player)$/.test(s) && sub.length === 1 && sub0.op === 'create_token') {
    const ct = require('./create_token').read(sub0, a, def);
    if (ct && !ct.unread && ct.copy && ct.copy.eachOpp === 'attacking') return { form: 'once' }; }
  // T326 (Protection Racket): "repeat the following process for each opponent in turn order. Reveal the top card of your library. That
  // player may pay life equal to that card's mana value. If they do, exile that card. Otherwise, put it into your hand."
  if (/^repeat the following process for each opponent in turn order\. reveal the top card of your library\. that player may pay life equal to that card'?s mana value\. if they do, exile that card\. otherwise, put it into your hand$/.test(s) && sub.length && sub0.op === 'reveal') return { form: 'opp_pay_reveal' };
  // T326 (The Caves of Androzani II, III): "For each non-Saga permanent, choose a counter on it. You may put an additional counter of
  // that kind on that permanent." (the data's sub one put_counter of those words): each permanent with a counter, every player's
  if (/^for each non-saga permanent, choose a counter on it\. you may put an additional counter of that kind on that permanent$/.test(s) && sub.length === 1 && sub0.op === 'put_counter') return { form: 'perm_kind_more', notSub: 'saga' };
  // T326 (Bribe Taker): "for each kind of counter on permanents you control, you may put your choice of a +1/+1 counter or a counter
  // of that kind on this creature" (the data's sub a choice of two put_counters): each kind as it resolves, may, then which one
  if (/^for each kind of counter on permanents you control, you may put your choice of a \+1\/\+1 counter or a counter of that kind on (?:this creature|~)$/.test(s.split(lc(def && def.name || '\u0000')).join('~')) && sub.length === 1 && sub0.op === 'modal') return { form: 'kind_choice' };
  // T326 (Exotic Pets): "Then for each kind of counter among creatures you control, put a counter of that kind on either of those
  // tokens": the put_counter does every kind itself (read/put_counter.js another_kind scope 'pets'): run once
  if (/^(?:then )?for each kind of counter among creatures you control, put a counter of that kind on either of those tokens$/.test(s) && sub.length === 1 && sub0.op === 'put_counter') {
    let pc = null; try { pc = require('./put_counter').read(sub0, a, def); } catch (_) { pc = null; }
    if (pc && !pc.unread && pc.form === 'another_kind' && pc.scope === 'pets') return { form: 'once' }; }
  // T326 (Glistening Dawn): "Incubate X twice, where X is the number of lands you control.": the incubate (read/create_token.js
  // form 'incubate', its X from these words) the data's count of times; the data's second sub only restates the incubate's
  // counters (claimed: rdBy)
  if (/^incubate (?:x|\d+) (?:twice|three times)(?:, where x is [^.]+)?$/.test(s) && e.n && e.n.kind === 'fixed' && sub.length === 2 && sub0.op === 'create_token' && /^incubator$/i.test(String((sub0.token || {}).name || ''))
    && sub[1].op === 'put_counter' && (/^x \+1\/\+1 counters, where x is /i.test(String(sub[1].text || ''))
      // (T326, Glissa, Herald of Predation: "Incubate 2 twice.": the incubate's own N counters, no words)
      || (!sub[1].text && sub[1].counter_kind === '+1/+1' && sub[1].n && sub[1].n.kind === 'fixed' && /^incubate (\d+) /.test(s) && sub[1].n.value === +/^incubate (\d+) /.exec(s)[1]))) {
    try { Object.defineProperty(sub[1], 'rdBy', { value: 'create_token', enumerable: false, configurable: true, writable: true }); } catch (_) {}
    return { form: 'count' }; }
  // T29 (Another Round): "Then repeat this process X more times." after the steps it repeats: those steps of the ability (the
  // data's sub repeats their ops with no words), run again X more times, each time chosen anew (form 'again', rd.prior)
  if ((m = /^then repeat this process (x|one|two|three|\d+) more times?$/.exec(s)) && a && sub.length) {
    const list = (a.effects || []), i = list.indexOf(e), prior = i > 0 ? list.slice(0, i) : [];
    if (prior.length === sub.length && prior.every((x, j) => x && x.op === sub[j].op && x.text)) {
      const r = { form: 'again', times: m[1] === 'x' ? 'x' : ({ one: 1, two: 2, three: 3 })[m[1]] || +m[1] };
      Object.defineProperty(r, 'prior', { value: prior, enumerable: false }); return r; } }
  // T177 (Aminatou's Augury): "Until end of turn, for each nonland card type, you may cast a spell of that type from among the
  // exiled cards without paying its mana cost": one free cast per card type (artifact, creature, enchantment, instant,
  // sorcery, planeswalker, battle, kindred) from the cards this ability exiled, this turn. A card of two types uses up the
  // permission of ONE of them, its caster's choice (the card's ruling): form 'type_slots' (Game#cast spends the slot)
  if (/^until end of turn, for each nonland card type, you may cast a spell of that type from among the exiled cards without paying its mana cost$/.test(s) && sub.length === 1 && sub0.op === 'play_from_zone' && sub0.zone_from === 'exile') return { form: 'type_slots' };
  // T176 (Tainted Pact): "<exile the top card of your library>. <You may put that card into your hand unless it has the same name
  // as another card exiled this way>. Repeat this process until you put a card into your hand or you exile two cards with the
  // same name, whichever comes first." The two steps before it are the process: claimed (rdBy, runList skips them) and run
  // here as one loop (form 'until_kept', rd.prior)
  if (/^repeat this process until you put a card into your hand or you exile two cards with the same name, whichever comes first$/.test(s) && a && !sub.length) {
    const list = (a.effects || []), i = list.indexOf(e), p0 = list[i - 2], p1 = list[i - 1], b = p1 && (p1.sub || [])[0];
    if (i === 2 && p0 && p0.op === 'exile' && /^exile the top card of your library\.?$/i.test(String(p0.text || '').trim())
      && p1.op === 'branch' && /^unless it has the same name as another card exiled this way$/i.test(String(p1.condition && p1.condition.text || '').trim())
      && (p1.sub || []).length === 1 && b.op === 'bounce' && b.zone_from === 'exile' && b.zone_to === 'hand' && /^you may put that card into your hand unless it has the same name as another card exiled this way\.?$/i.test(String(p1.text || '').trim())) {
      for (const x of [p0, p1, b]) { try { Object.defineProperty(x, 'rdBy', { value: 'repeat_for_each', enumerable: false, configurable: true, writable: true }); } catch (_) {} }
      try { Object.defineProperty(b, 'rd', { value: { key: 'by|repeat_for_each', form: 'by', by: 'repeat_for_each' }, enumerable: false, configurable: true, writable: true }); } catch (_) {}
      return { form: 'until_kept', may: true }; } }
  // T222 (Primal Surge): "<Exile the top card of your library>. <If it's a permanent card, you may put it onto the battlefield>. If you
  // do, repeat this process." The two steps before it are the process: claimed (rdBy, runList skips them) and run here as one loop
  // (form 'until_declined': each permanent card its controller may put onto the battlefield; a nonpermanent card or a no ends it)
  if (/^if you do, repeat this process$/.test(s) && a && !sub.length) {
    const list = (a.effects || []), i = list.indexOf(e), p0 = list[i - 2], p1 = list[i - 1], b = p1 && (p1.sub || [])[0];
    if (i === 2 && p0 && p0.op === 'exile' && /^exile the top card of your library\.?$/i.test(String(p0.text || '').trim())
      && p1.op === 'branch' && /^if it'?s a permanent card$/i.test(String(p1.condition && p1.condition.text || '').trim())
      && (p1.sub || []).length === 1 && b.op === 'play_from_zone' && b.zone_from === 'exile' && b.zone_to === 'battlefield' && /^you may put it onto the battlefield\.?$/i.test(String(b.text || '').trim())) {
      for (const x of [p0, p1, b]) { try { Object.defineProperty(x, 'rdBy', { value: 'repeat_for_each', enumerable: false, configurable: true, writable: true }); } catch (_) {} }
      return { form: 'until_declined', may: true, condRead: true }; } }   // (its own "if you do": the loop's)
  // T176 (Professor Onyx): "Each opponent may discard a card. If they don't, they lose 3 life. Repeat this process six more
  // times." The branch before it is the process (claimed: rdBy); each time, each opponent in turn order chooses (form
  // 'opp_discard_or_lose': pilot.chooseDiscardOrLife, the person is asked 'discard_or_life')
  if ((m = /^repeat this process (one|two|three|four|five|six|seven|\d+) more times?$/.exec(s)) && a && !sub.length) {
    const list = (a.effects || []), i = list.indexOf(e), p1 = list[i - 1], ss = (p1 && p1.sub) || [];
    const lm = p1 && /^each opponent may discard a card\. if they don'?t, they lose (\d+) life\.?$/i.exec(String(p1.text || '').trim());
    if (i === 1 && lm && p1.op === 'branch' && /^each opponent may discard a card\.?$/i.test(String(p1.condition && p1.condition.text || '').trim())
      && ss.length === 2 && ss[0].op === 'discard' && ss[0].target && ss[0].target.who === 'each_opponent' && ss[1].op === 'lose_life' && ss[1].target && ss[1].target.who === 'each_opponent' && ss[1].n && ss[1].n.value === +lm[1]) {
      for (const x of [p1, ...ss]) { try { Object.defineProperty(x, 'rdBy', { value: 'repeat_for_each', enumerable: false, configurable: true, writable: true }); } catch (_) {} }
      return { form: 'opp_discard_or_lose', life: +lm[1], times: ({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 })[m[1]] || +m[1] }; } }
  // T29 (Inventory Management): "For each Aura and Equipment you control, you may attach it to a creature you control": each
  // such permanent its controller controls as it resolves, one at a time, onto a creature of theirs they choose (or none: may);
  // run as read/attach.js form 'made_to_yours' for each (701.3: an Aura only where it could enchant, an Equipment a creature)
  if ((m = /^for each (aura|equipment|aura and equipment|equipment and aura) you control, (you may )?attach it to a creature you control$/.exec(s)) && (!sub.length || (sub.length === 1 && sub0.op === 'attach' && /^(?:you may )?attach it to a creature you control\.?$/i.test(String(sub0.text || '').trim()))))
    return { form: 'attach_each', kinds: m[1].split(' and '), may: !!m[2] };
  // T326: "Look at the top five cards of your library. For each card, put that card into your graveyard unless you pay 2 life."
  // (Moonlight Bargain): each card looked at (ctx.revealed) still in the library; its controller pays or it goes to the graveyard
  if ((m = /^for each card, put that card into your graveyard unless you pay (\d+) life$/.exec(s)) && sub.length === 1 && (sub0.op === 'branch' || (sub0.op === 'lose_life' && sub0.condition && /^unless you pay \d+ life$/i.test(String(sub0.condition.text || '').trim())))) return { form: 'looked_pay_life', life: +m[1] };
  // T23 (Kefka, Dancing Mad): "Then each player who owns a spell you cast this way loses life equal to its mana value": the
  // spells the free cast before it cast (effects.js castFreeNow records ctx.castWay: each with its owner), one loss per spell
  if (/^(?:then )?each player who owns a spell you cast this way loses life equal to its mana value$/.test(s) && !sub.some(x => x.op !== 'lose_life')) return { form: 'cast_way_loss' };
  // a pump with a count (static or one-shot): the pump part reads it
  if (!sub.length && PUMP.readEach(e, s)) return { form: 'by', by: 'pump' };
  if (kind === 'static' && PUMP.readEach(e, s) && /\bgets? [+-]\d+\/[+-]\d+ for each\b/.test(s)) return { form: 'by', by: 'pump' };
  // T326 (Wurmquake): "then for each opponent with three or more poison counters, you create another one of those tokens": the
  // token of the sentence before, again once per such opponent
  if ((m = /^then for each opponent with (two|three|four|five|\d+) or more poison counters, you create another one of those tokens$/.exec(s)) && sub.length === 1 && sub0.op === 'create_token')
    return { form: 'opp_poison', n: ({ two: 2, three: 3, four: 4, five: 5 })[m[1]] || +m[1] };
  // T326 (Hollow Marauder): "for each of those opponents who didn't discard a card with mana value 4 or greater, draw a card": the
  // discard before it (ctx.discardedBy: each player it made discard, an empty hand too), its steps once per such opponent
  if ((m = /^for each of those opponents who didn'?t discard a card with mana value (\d+) or greater, draw a card$/.exec(s)) && sub.length === 1 && sub0.op === 'draw')
    return { form: 'disc_not_mv', mv: +m[1] };
  // e2 (Lim-Dûl's Hex): "for each player, this enchantment deals 1 damage to that player unless they pay {B} or {3}": each player in
  // turn pays one of those costs or is dealt the damage (effects.js 'unless_each')
  if ((m = /^for each player, (?:this (?:enchantment|artifact|creature|permanent)|~) deals (?:\w+) damage to that player unless they pay ((?:\{[^}]+\})+(?: or (?:\{[^}]+\})+)*)$/.exec(s)) && sub.length === 1 && sub0.op === 'damage')
    return { form: 'unless_each', pays: m[1].split(' or ').map(x => x.toUpperCase()) };
  // T326 (Fade Away): "for each creature, its controller sacrifices a permanent of their choice unless they pay {1}": each player,
  // once per creature they control as it resolves, pays or sacrifices
  if ((m = /^for each creature, its controller sacrifices a permanent of their choice unless they pay (\{\d+\})$/.exec(s)) && sub.length === 1 && sub0.op === 'sacrifice_forced')
    return { form: 'ctl_per_creature', mana: m[1].toUpperCase() };
  // T326 (The Elderspell): "choose a planeswalker you control. put two loyalty counters on it for each planeswalker destroyed this way":
  // what the destroy before it removed (filter.js removedAll), the counters on the one chosen as it resolves (not a target)
  if ((m = /^choose a planeswalker you control\. put (two|three|\d+) loyalty counters on it for each planeswalker destroyed this way$/.exec(s)) && sub.length === 1 && sub0.op === 'put_counter')
    return { form: 'pw_per_destroyed', n: ({ two: 2, three: 3 })[m[1]] || +m[1] };
  // T326 (Band Together): "up to two target creatures you control each deal damage equal to their power to another target creature":
  // the damage's own reading, with these words, has the sources (damage.js fromAim n 2): it is run as it is
  if (/^up to (?:two|three) target creatures you control each deal damage equal to their power to another target creature$/.test(s) && sub.length === 1 && sub0.op === 'damage') {
    return { form: 'as_is' }; }
  if (e.n && e.n.kind === 'count' && e.n.of && sub.length === 1 && sub0.op === 'damage' && sub0.n && /^(?:equal to )?its power$/i.test(sub0.n.formula || '') && /\beach\b[^.]*\bdeals? damage equal to its power\b/.test(s)) return { form: 'power_sum', plain: /^its power$/i.test(sub0.n.formula || '') };
  if (sub.length === 1 && (sub0.op === 'create_token' || sub0.op === 'copy_permanent') && (m = /^for each (creature |artifact )?token you control, create a token that'?s a copy of that (?:permanent|creature|artifact)$/.exec(s))) return { form: 'copy_tokens', type: m[1] ? m[1].trim() : null };
  // tw a1482 game 7 (Chief Magistrate of Mercadia: "Then if you're the monarch, for each creature token you control, create a token that's
  // a copy of it"): the same, the condition the data's own (e.condition, asked before this runs)
  if (sub.length === 1 && (sub0.op === 'create_token' || sub0.op === 'copy_permanent') && e.condition && e.condition.text && (m = /^(?:then )?if ([^,]+), for each (creature |artifact )?token you control, create a token that'?s a copy of it$/.exec(s)) && lc(e.condition.text).replace(/^if /, '') === m[1]) return { form: 'copy_tokens', type: m[2] ? m[2].trim() : null };
  // e2 (Mob Verdict, after "each player secretly votes for another player": read/vote.js): "For each vote an opponent received, ~
  // deals N damage to that player and each creature that player controls" (effects.js 'votes_opp_damage': N each time, per vote);
  // "For each vote you received, draw a card" ('votes_you': the step once per vote)
  { const vd = /^for each vote an opponent received, [a-z0-9 ,'~-]+? deals (\d+) damage to that player and each creature that player controls$/.exec(s);
    if (vd && sub.length && sub.every(x => x && x.op === 'damage')) return { form: 'votes_opp_damage', n: +vd[1] }; }
  if (/^for each vote you received, draw (?:a|one) card$/.test(s) && sub.length === 1 && sub0.op === 'draw') return { form: 'votes_you' };
  // e2 (Sivriss, Nightmare Speaker): "For each opponent, you mill a card, then return that card from your graveyard to your hand unless
  // that player pays 3 life": one mill per opponent, that opponent's choice for that card (effects.js 'opp_mill_return'; the return step: read/reanimate.js)
  { const sv = /^for each opponent, you mill a card, then return that card from your graveyard to your hand unless that player pays (\d+) life$/.exec(s);
    if (sv && sub.length === 2 && sub[0].op === 'mill' && sub[1].op === 'return_from_gy') {
      return { form: 'opp_mill_return', life: +sv[1] }; } }
  // e2 (Arna Kennerüd, Skycaptain): "Then for each nontoken permanent attached to it, create a token that's a copy of that permanent
  // attached to that creature": the trigger's creature (evt.obj); each copy enters attached to it (303.4f: no target)
  if (sub.length === 1 && sub0.op === 'create_token' && /^(?:then )?for each nontoken permanent attached to it, create a token that'?s a copy of that permanent attached to that creature$/.test(s)) return { form: 'copy_attached' };
  // "For each artifact you control, create a token that's a copy of it" (Saheeli, the Gifted) / "For each creature token on the
  // battlefield, its controller creates a token that's a copy of that creature" (Parallel Evolution): the copy part does the
  // whole "for each" (read/copy_permanent.js form 'each', P25b): the sub runs once
  if (sub.length === 1 && sub0.op === 'copy_permanent' && /^for each (?:non[a-z]+ )?[a-z]+ you control, create a token that'?s a copy of it$|^for each creature token on the battlefield, its controller creates a token that'?s a copy of that creature$/.test(s)) return { form: 'copy_each' };
  // "For each token you control of the chosen type that entered this turn, create a token that's a copy of it" (Renewed
  // Solidarity): the tokens the data's count filter names (rd.filter)
  if (sub.length === 1 && (sub0.op === 'create_token' || sub0.op === 'copy_permanent') && /^for each token you control of the chosen type that entered this turn, create a token that'?s a copy of it$/.test(s) && e.n && e.n.of) return { form: 'copy_tokens', filter: true };
  // T6: "for each token you control that entered this turn, create a token that's a copy of it" (Ocelot Pride; the data files
  // "Then if you have the city's blessing" as the branch around it, so the repeat has no words of its own), "for each creature
  // token you control that entered this turn, create a tapped and attacking token that's a copy of that token. At the beginning
  // of the next end step, sacrifice those tokens" (Redoubled Stormsinger: the create_token reader reads tapped / attacking /
  // the sacrifice): the tokens the data's count filter names
  { const s3 = e.text ? s : s.replace(/^(?:then )?if [^,]+, (?=for each )/, '');
    if (sub.length === 1 && (sub0.op === 'create_token' || sub0.op === 'copy_permanent') && e.n && e.n.of && /\bentered this turn\b/i.test(e.n.of.text || '')
      && /^for each (?:creature )?token you control that entered this turn, create an? (?:tapped and attacking )?token that'?s a copy of (?:it|that token)(?:\. at the beginning of the next end step, sacrifice those tokens)?$/.test(s3)
      && (sub0.op === 'copy_permanent' || !/\btapped and attacking\b/.test(s3) || (sub0.rd ? sub0.rd.tapped : /\btapped and attacking\b/i.test(sub0.text || '')))) return { form: 'copy_tokens', filter: true }; }
  // "Return all creatures to their owners' hands. For each opponent who controlled a creature returned this way, you create two
  // 1/1 … Faerie tokens …" (Faerie Slumber Party): the sub once per opponent among the controllers of what the step before removed
  // (ctx.removedCtls beside ctx.removedAll, as each left)
  { const om = /^for each opponent who controlled an? (creature|permanent|artifact|enchantment|land) (returned|destroyed|exiled) this way, you create\b/.exec(s);
    if (om && sub.length === 1 && sub0.op === 'create_token' && a && Array.isArray(a.effects)) { const i = a.effects.indexOf(e), p = i > 0 ? a.effects[i - 1] : null;
      const OPV = { returned: 'bounce', destroyed: 'destroy', exiled: 'exile' };
      if (p && p.op === OPV[om[2]] && p.target && p.target.object && p.target.object.all) return { form: 'opp_removed', kind: om[1] }; } }
  // "Create five 2/2 … tokens. … For each of those tokens, you may attach an Equipment you control to it." (Goldwardens'
  // Gambit): the attach once per token the create_token before it made, that token being "it"; an Equipment moved onto one of
  // them stays there (the next token takes another one)
  if (/^for each of those (?:creature )?tokens, you may attach an equipment you control to it$/.test(s) && sub.length === 1 && sub0.op === 'attach') return { form: 'each_token' };
  // T6: "<the process>. You may repeat this process any number of times." (Ad Nauseam): the subs, then again each time its
  // controller says so (pilot.chooseRepeat; the person is asked)
  if (/\. you may repeat this process any number of times$/.test(s) && sub.length && sub.every(x => x && ['reveal', 'draw', 'lose_life', 'mill', 'discard', 'damage', 'gain_life'].includes(x.op) && !x.condition)) return { form: 'process_any' };
  // "Repeat the following process X times. <the process>" (Torment of Hailfire): the sub, X times (the process is its own effects' reading)
  if (/^repeat the following process (?:x|two|three|four|five|\d+) times\b/.test(s) && sub.length && e.n) return { form: 'count' };
  // "For each card exiled this way, copy it, and you may cast the copy …" (Mizzix's Mastery): the sub once per card the
  // exile before it exiled, with that card as "it" (ctx.last / ctx.exiled of one card)
  if (/^for each card exiled this way, copy it\b/.test(s) && sub.length) return { form: 'each_exiled' };
  // trip3 (Foggy Swamp Visions): "For each creature card exiled this way, create a token that's a copy of it.": the same, the copy step once per card
  if (/^for each (?:creature |artifact |permanent )?card exiled this way, create a token that'?s a copy of it$/.test(s) && sub.length === 1 && sub[0].op === 'copy_permanent') return { form: 'each_exiled' };
  // T326 (Attempted Murder): "Roll X six-sided dice. For each even result, <A>. For each odd result, <B>.": the dice, then each
  // branch's steps once per result of its parity (read/branch.js 'die_parity' only names them)
  if (/^roll (?:x|a|one|two|three|four|five|\d+) six-sided dice?$/.test(s) && sub.length && sub.every(x => x.op === 'branch' && /^for each (?:even|odd) result$/i.test(String((x.condition && x.condition.text) || '').trim()))) return { form: 'dice_parity' };
  // T326 (Haunting Imitation): "For each creature card revealed this way, create a token that's a copy of that card, except …": the
  // token's copy (read/create_token.js copy 'evt': ctx.last) once per such card the reveal before it showed
  { const m = /^for each (creature|artifact|enchantment|land|nonland|permanent) card revealed this way, create a token that'?s a copy of that card\b/.exec(s);
    if (m && sub.length === 1 && sub0.op === 'create_token') return { form: 'each_revealed', kind: m[1] }; }
  // "For each opponent, exile up to one target nonland permanent that player controls …" (Grasp of Fate): one target per
  // opponent, among that player's permanents (the sub's own reader reads the rest of the sentence)
  // P26r: also "… that player controls with an even mana value" (Desecrate Reality: the sub's target text holds the qualifier),
  // "until <its name> leaves the battlefield" (Haytham Kenway), "into its owner's library third from the top" (Riptide
  // Gearhulk: the tuck reader reads the position), and "for each player" (Demonic Junker: every living player, you too)
  { const nm = lc(def && def.name), s2 = s.replace(/\.? \((?:zero|0) is even\.?\)$/, '').split(nm && nm.length > 2 ? nm : '\u0000').join('~');
    // (T326, Kaya, Spirits' Justice: "for each other player": every other player is an opponent here (no teams), as "for each opponent")
    // T6: "When you do, for each opponent, …" (The Balrog of Moria: the reflexive trigger's own words) and "For any number of
    // opponents, destroy target … that player controls" (Windgrace's Judgment: a target of each opponent you choose; none for the rest)
    const re = /^(?:when you do, )?for (each|any number of) (opponents?|player|other player), (?:exile|destroy|return|gain control of|tap|put) (?:up to one )?target [a-z -]+? that player controls(?: with an? (?:even|odd) mana value)?(?: until (?:this [a-z]+|~) leaves the battlefield| until end of turn| to its owner's hand| into its owner's library (?:second|third|fourth|fifth) from the top| on top of its owner's library| on the bottom of its owner's library)?$/;
    const m2 = re.exec(s2);
    const anyOpps = !!m2 && m2[1] === 'any number of' && m2[2] === 'opponents';
    if (m2 && (m2[1] === 'each' ? m2[2] !== 'opponents' && /\bup to one target\b/.test(s2) : anyOpps) && sub.length === 1 && ['exile', 'destroy', 'bounce', 'gain_control', 'tap', 'tuck'].includes(sub0.op) && sub0.target && sub0.target.object && (sub0.target.up_to || anyOpps))
      return Object.assign({ form: 'per_opp', subText: (e.text ? String(e.text).trim() : s).replace(/\.? \((?:zero|0) is even\.?\)$/i, '').replace(/^(?:when you do, )?for (?:each|any number of) (?:opponents?|other player|player), /i, '') }, m2[2] === 'player' ? { players: 'all' } : {}, anyOpps ? { anyOpps: true } : {}, /^when you do, /.test(s2) ? { whenDo: true } : {}); }
  // T144: the same one-target-per-opponent shape with another verb: "For each opponent, <name> deals 3 damage to up to one
  // target creature that player controls" (Tri-Sentinel), "goad up to one target creature that player controls" (Sontaran
  // General), "you create a token that's a copy of up to one target creature that player controls" (Elminster's Simulacrum)
  { const nm = lc(def && def.name), nm1 = nm.split(',')[0];
    const s2 = s.split(nm && nm.length > 2 ? nm : '\u0000').join('~').split(nm1 && nm1.length > 2 ? nm1 : '\u0000').join('~').replace(/^for each opponent, this [a-z]+ deals/, 'for each opponent, ~ deals');
    const m3 = /^for each opponent, (~ deals \d+ damage to|goad|you create a token that's a copy of) up to one target creature that player controls$/.exec(s2)
      // (T326, Decoy Gambit: "choose up to one target creature that player controls, then return that creature …": read/bounce.js ctlDraw)
      || /^for each opponent, (choose) up to one target creature that player controls, then return that creature to its owner'?s hand unless its controller has you draw a card$/.exec(s2);
    const OPF = { '~': 'damage', g: 'goad', y: 'clone', c: 'bounce' };
    if (m3 && sub.length === 1 && sub0.op === OPF[m3[1][0]] && sub0.target && sub0.target.up_to && sub0.target.object && (sub0.target.n_targets || 1) === 1
      && (sub0.op !== 'clone' || (() => { const c = Object.assign({}, sub0, { text: s.replace(/^for each opponent, /, '') }); delete c.rd; let r = null; try { r = require('./copy_permanent').read(c, a, def); } catch (_) {} return !!(r && !r.unread && r.form === 'token' && r.copy && r.copy.of === 'target' && !r.copy.except); })()))
      return { form: 'per_opp', subText: s.replace(/^for each opponent, /, '') }; }
  // e2 (Vault 21: House Gambit): "Reveal up to five nonland cards from your hand. For each of those cards that has the same mana value
  // as another card revealed this way, create a Treasure token.": the reveal is this one's (read/reveal.js 'by'): effects.js
  // 'reveal_same_mv' chooses the cards (the AI the most sharing a mana value) and counts those sharing one
  if (/^for each of those cards that has the same mana value as another card revealed this way, create an? [a-z]+ token$/.test(s)
    && sub.length === 1 && sub0.op === 'create_token' && /\breveal up to (\w+) nonland cards from your hand\. for each of those cards that has the same mana value as another card revealed this way\b/.test(lc(a && a.text))) {
    const m = /\breveal up to (\w+) nonland cards from your hand\b/.exec(lc(a.text)); const n = ({ two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 })[m[1]] || parseInt(m[1], 10);
    if (n > 0) return { form: 'reveal_same_mv', n }; }
  // e2 (Hurkyl, Master Wizard): "For each card type among noncreature spells you've cast this turn, you may put a card of that type
  // from among the revealed cards into your hand": the card types of this turn's cast log (Game#cast castLog), one revealed card
  // of each, never the same card twice (effects.js 'type_pick_revealed'; the reveal before it, the tuck after it)
  if (/^for each card type among noncreature spells you'?ve cast this turn, you may put a card of that type from among the revealed cards into your hand$/.test(s)
    && sub.length === 1 && sub0.op === 'draw' && a && (a.effects || []).some(x => x && x.op === 'reveal'))
    return { form: 'type_pick_revealed' };
  // e2 (Tolarian Contempt): "for each opponent, choose up to one target creature they control with a rejection counter on it. That
  // creature's owner puts it on their choice of the top or bottom of their library": one target per opponent among that player's
  // (perOppSubs), the tuck's own words read by read/tuck.js (pos 'choice', chooser 'owner')
  if (/^for each opponent, choose up to one target creature (?:they|that player) controls? with an? [a-z0-9+\/-]+ counter on it\. that creature'?s owner puts it on their choice of the top or bottom of their library$/.test(s)
    && sub.length === 1 && sub0.op === 'tuck' && sub0.text && sub0.target && sub0.target.up_to && sub0.target.object && (sub0.target.n_targets || 1) === 1)
    return { form: 'per_opp', subText: s.replace(/^for each opponent, /, '') };
  // T144: "For each nontoken creature you control, create a token that's a copy of that creature, except it isn't legendary"
  // (Multiversal Incursion), "For each other nonland permanent you control, create a token that's a copy of that permanent"
  // (Oko, the Ringleader), "for each attacking modified creature you control, create a tapped and attacking token that's a copy
  // of that creature" (Mirror-Style Master): the permanents the data's count filter names as it resolves (fixed before any
  // copy is made), one copy of each (create_token's copy.of 'copy_of'), "those tokens" the copies made
  if ((m = /^for each (other )?((?:(?:nontoken|nonland|attacking|modified) )*)(creature|permanent|artifact) you control, create an? (tapped and attacking )?token that'?s a copy of that (creature|permanent|artifact)(, except it isn'?t legendary)?$/.exec(s))
    && m[3] === m[5] && sub.length === 1 && ['create_token', 'copy_permanent', 'clone'].includes(sub0.op) && e.n && e.n.of && e.n.of.controller === 'you' && !!e.n.of.other === !!m[1])
    return { form: 'copy_counted', tapAtk: !!m[4], notLeg: !!m[6], words: m[2].trim() ? m[2].trim().split(' ') : [], type: m[3] };
  // tw a82 game 5 (Face Yourself): "For each creature target player controls, create a token that's a copy of that creature, except it has
  // haste and "…"": the creatures of the player chosen as it is cast (effects.js copy_counted pool 'tp'), one copy of each (608.2h)
  if ((m = /^for each creature target (player|opponent) controls, create a token that'?s a copy of that creature(?:, except (.+))?$/.exec(s)) && sub.length === 1 && ['create_token', 'clone', 'copy_permanent'].includes(sub0.op)) {
    if (m[2]) { const x = require('./create_token').exceptOf(m[2]); if (!x || x.unread) return null; }
    return { form: 'copy_counted', pool: 'tp', tp: m[1], tapAtk: false, notLeg: false, except: m[2] || null, words: [], type: 'creature' }; }
  // T278: "For each creature card in your graveyard, create a token that's a copy of it, except it's a 1/1 black and green Insect"
  // (Grist, the Plague Swarm): the cards the data's count names in your graveyard as it resolves (fixed before any copy, 608.2h),
  // one copy of each (707.2: its copiable values as a card; the exception, 707.9b); rd.pool 'gy'
  if ((m = /^for each creature card in your graveyard, create a token that'?s a copy of it(?:, except (.+))?$/.exec(s)) && sub.length === 1 && ['create_token', 'clone', 'copy_permanent'].includes(sub0.op)
    && e.n && e.n.of && e.n.of.zone === 'graveyard' && e.n.of.controller === 'you' && String(e.n.of.types) === 'creature' && !e.n.of.text) {
    if (m[1]) { const x = require('./create_token').exceptOf(m[1]); if (!x || x.unread) return null; }
    return { form: 'copy_counted', pool: 'gy', tapAtk: false, notLeg: false, except: m[1] || null, words: [], type: 'creature' }; }
  // T278: "Destroy up to X target artifacts. If X is 5 or more, for each artifact destroyed this way, create a token that's a copy
  // of it." (Red Sun's Twilight): the artifacts the destroy before it destroyed (ctx.died; 608.2h: as they last existed on the
  // battlefield, 707.2), one copy of each; "those tokens" the copies made; rd.pool 'died'
  // c5c34c (Chaotic Transformation): "For each permanent exiled this way, its controller reveals cards from the top of their library
  // until they reveal a card that shares a card type with it, puts that card onto the battlefield, then shuffles." (effects.js
  // repeat_for_each 'polymorph_each': the whole of it; the sub's reveal and put are this form's, read/reveal.js 'by')
  if (s === 'for each permanent exiled this way, its controller reveals cards from the top of their library until they reveal a card that shares a card type with it, puts that card onto the battlefield, then shuffles') return { form: 'polymorph_each' };
  // c5c34c (Foggy Swamp Visions): "Exile X target creature cards from graveyards. For each creature card exiled this way, create a
  // token that's a copy of it.": the cards the exile before it took (ctx.exiled), still in exile; rd.pool 'exiled_way'
  if (/^for each creature card exiled this way, create a token that'?s a copy of it$/.test(s) && sub.length === 1 && ['create_token', 'clone', 'copy_permanent'].includes(sub0.op)
    && a && listOf(a.effects || [], []).some(x => x && x.op === 'exile' && x.target && x.target.object && String(x.target.object.types) === 'creature'))
    return { form: 'copy_counted', pool: 'exiled_way', tapAtk: false, notLeg: false, words: [], type: 'creature' };
  if (/^for each artifact destroyed this way, create a token that'?s a copy of it$/.test(s) && sub.length === 1 && ['create_token', 'clone', 'copy_permanent'].includes(sub0.op)
    && a && listOf(a.effects || [], []).some(x => x && x.op === 'destroy' && x.target && x.target.object && String(x.target.object.types) === 'artifact' && !x.target.object.all))
    return { form: 'copy_counted', pool: 'died', tapAtk: false, notLeg: false, words: [], type: 'artifact' };
  // T278: "Then for each creature card you own in exile with a memory counter on it, create a tapped and attacking token that's a
  // copy of it." (Altaïr Ibn-La'Ahad): the creature cards you own in exile with that counter as it resolves; rd.pool 'exile_ctr'
  if ((m = /^(?:then )?for each creature card you own in exile with an? ([a-z]+) counter on it, create an? (tapped and attacking )?token that'?s a copy of it$/.exec(s)) && sub.length === 1 && ['create_token', 'clone', 'copy_permanent'].includes(sub0.op)
    && e.n && e.n.of && e.n.of.zone === 'exile' && String(e.n.of.types) === 'creature')
    return { form: 'copy_counted', pool: 'exile_ctr', counter: m[1], tapAtk: !!m[2], notLeg: false, words: [], type: 'creature' };
  // T278: "Choose any number of artifact tokens and/or creature tokens you control with different names. For each of them, create
  // a token that's a copy of it." (Battle for Bretagard): the tokens are chosen as it resolves, no two with the same name; the
  // controller keeps one of each name it wants (pilot chooseCards per name), then one copy of each chosen; rd.pool 'names'
  if (kind === 'triggered' && /^for each of them, create a token that'?s a copy of it$/.test(s) && sub.length === 1 && ['create_token', 'clone', 'copy_permanent'].includes(sub0.op)
    && /\bchoose any number of artifact tokens and\/or creature tokens you control with different names\. for each of them, create a token that'?s a copy of it\.?$/.test(lc(a && a.text))
    && e.n && e.n.of && e.n.of.token && e.n.of.controller === 'you' && /^with different names$/.test(e.n.of.text || ''))
    return { form: 'copy_counted', pool: 'names', tapAtk: false, notLeg: false, words: [], type: 'artifact_or_creature' };
  // T144: "For each opponent, exile up to one target creature that player controls and that player gains life equal to its
  // power" (Luminate Primordial): the exile and the gain once per opponent; "that player" is that opponent (g.thatOpp), "its
  // power" the creature that exile exiled
  if (/^for each opponent, exile up to one target creature that player controls and that player gains life equal to its power$/.test(s)
    && sub.length === 2 && sub0.op === 'exile' && sub0.target && sub0.target.up_to && sub0.target.object && (sub0.target.n_targets || 1) === 1 && sub[1].op === 'gain_life')
    return { form: 'per_opp', chain: true, subText: s.replace(/^for each opponent, /, '') };
  // T6: "For each opponent, you may put up to one target creature card from that player's graveyard onto the battlefield under
  // your control" (Sepulchral Primordial): one target card in each opponent's graveyard (perOppSubs: that player's graveyard only)
  if (/^for each opponent, (?:you may )?put up to one target (?:creature|artifact|permanent|enchantment) cards? from that player's graveyard onto the battlefield under your control$/.test(s)
    && sub.length === 1 && sub0.op === 'reanimate' && sub0.target && sub0.target.up_to && sub0.target.object && sub0.target.object.zone === 'graveyard')
    return { form: 'per_opp', subText: s.replace(/^for each opponent, /, '') };
  // T326: "For each opponent, you may cast up to one target instant or sorcery card from that player's graveyard without paying its
  // mana cost" (Diluvian Primordial): the same one target in each opponent's graveyard, cast free (play_from_zone cast_now
  // pool opp_gy; "If a spell cast this way would be put into a graveyard, exile it instead": its exileAfter)
  if (/^for each opponent, you may cast up to one target instant or sorcery card from that player's graveyard without paying its mana cost$/.test(s)
    && sub.length === 1 && sub0.op === 'play_from_zone' && sub0.target && sub0.target.up_to && sub0.target.object && sub0.target.object.zone === 'graveyard')
    return { form: 'per_opp', subText: s.replace(/^for each opponent, /, '') };
  // T222: "Corrupted — For each opponent who has three or more poison counters as you cast this spell, put up to one target creature
  // card from that player's graveyard onto the battlefield under your control" (Geth's Summons): the same per opponent, only the
  // opponents with that many poison counters as it was cast (rd.poisonMin: effects.js perOppSubs, fixed on announcement)
  { const pm = /^(?:corrupted — )?for each opponent who has (three|four|five|\d+) or more poison counters as you cast this spell, (put up to one target (?:creature|artifact|permanent) cards? from that player's graveyard onto the battlefield under your control)$/.exec(s);
    if (pm && sub.length === 1 && sub0.op === 'reanimate' && sub0.target && sub0.target.up_to && sub0.target.object && sub0.target.object.zone === 'graveyard')
      return { form: 'per_opp', subText: pm[2], poisonMin: ({ three: 3, four: 4, five: 5 })[pm[1]] || +pm[1] }; }
  // T6: "For each opponent, exile up to one target instant or sorcery card from that player's graveyard and put a page counter on
  // it" (Tasha, the Witch Queen): one target card in each opponent's graveyard (perOppSubs), the counter on the card exiled
  if (/^for each opponent, exile up to one target instant or sorcery card from that player's graveyard and put an? [a-z]+ counter on it$/.test(s)
    && sub.length === 2 && sub0.op === 'exile' && sub0.target && sub0.target.up_to && sub0.target.object && sub0.target.object.zone === 'graveyard' && sub[1].op === 'put_counter')
    return { form: 'per_opp', subText: s.replace(/^for each opponent, /, '') };
  // P25b: "For each opponent, gain control of up to one target creature that player controls until end of turn. Untap those
  // creatures. They gain haste until end of turn." (Molten Primordial, Hideous Taskmaster): the gain of control reads "for each
  // opponent" itself (read/gain_control.js whose 'each_opp': one target of each opponent's); the whole list runs once, so
  // "those creatures" are all the creatures taken
  { const m = /^(for each opponent, gain control of (?:up to one )?target [a-z -]+? that player controls(?: with mana value \d+ or less)?(?: until end of turn| for as long as [a-z ~]+)?)(?:\.|$)/.exec(s);
    if (m && sub0.op === 'gain_control' && sub.slice(1).every(x => x && /^(?:untap|grant_keyword|pump)$/.test(x.op))) return { form: 'lead', subText: m[1] }; }
  // T326: "Whenever this creature attacks, for each opponent, you create a 2/2 green Boar creature token that's tapped and
  // attacking that opponent" (Stampede Surfer): the create_token reads "for each opponent" itself (read/create_token.js perOpp,
  // Adeline: one token per opponent, each attacking its own opponent)
  { const m = /^(?:whenever [^,]+, )?(for each opponent, (?:you )?create an? [a-z0-9/ ]+? creature token that'?s tapped and attacking that (?:opponent|player))$/.exec(s);
    if (m && sub.length === 1 && sub0.op === 'create_token') return { form: 'lead', subText: m[1] }; }
  // T326 (Shredder, Shadow Master): "for each other opponent, create a token that's a copy of ~ tapped and attacking that player, except
  // it isn't legendary": the copy makes one per opponent other than the defending player (read/create_token.js eachOpp, notDefending)
  if (sub.length === 1 && sub0.op === 'copy_permanent' && !sub0.condition && /^for each other opponent, create a token that'?s a copy of [^.]+? tapped and attacking that player(?:, except [^.]+)?$/.test(s)) {
    const cp = require('./copy_permanent').read(sub0, a, def);
    if (cp && !cp.unread && cp.copy && cp.copy.eachOpp === 'attacking' && cp.copy.notDefending) return { form: 'once' };
  }
  // T26: "for each opponent, create a 1/1 red Goblin creature token that's tapped and attacking that player" (Ainok Strike
  // Leader) filed as a repeat around the token: the token part makes one per opponent, each attacking its own opponent
  // (read/create_token.js perOpp, attacking 'each_opp', as Adeline's): the sub runs once
  if (sub.length === 1 && sub0.op === 'create_token' && !sub0.condition && /^(?:then )?for each opponent, create (?:an?|one) [^.]*?\btokens? that'?s tapped and attacking that player$/.test(s)) {
    const ct = require('./create_token').read(sub0, a, def);
    // (the token's own words lost "for each opponent": they are this sentence's)
    if (ct && !ct.unread && ct.tapped && (ct.attacking === 'src' || ct.attacking === 'each_opp') && !ct.who) { ct.perOpp = true; ct.attacking = 'each_opp'; return { form: 'once' }; }
  }
  // e2 (Furygale Flocking): "For each opponent, create two 3/3 … tokens with flying that attack that opponent this turn if able": the
  // token part makes its number per opponent, each opponent's tokens attacking that player this turn if able (create_token perOpp,
  // attackEachOpp: o.attackAt; Game#attackAtNow)
  if ((sub.length === 1 || (sub.length === 2 && sub[1] && sub[1].op === 'restriction')) && sub0.op === 'create_token' && !sub0.condition && /^(?:then )?for each opponent, create (?:an?|one|two|three|four|\d+) [^.]*?\btokens? (?:with [^.]+? )?that attack that (?:opponent|player) this turn if able$/.test(s)) {
    const ct = require('./create_token').read(sub0, a, def);
    if (ct && !ct.unread && !ct.who && !ct.attacking) {
      ct.perOpp = true; ct.attackEachOpp = true;
      // (the data's "attack … if able" restriction beside it is these words: the tokens' attackAt)
      if (sub[1]) { Object.defineProperty(sub[1], 'rdBy', { value: 'repeat_for_each', configurable: true, writable: true, enumerable: false }); Object.defineProperty(sub[1], 'rd', { value: { key: 'by:repeat_for_each', form: 'by', by: 'create_token', k: 'by' }, configurable: true, writable: true, enumerable: false }); }
      return { form: 'once' };
    }
  }
  // "Put a +1/+1 counter on each attacking creature you control" filed as a repeat over the creatures: one effect, once
  if (sub.length === 1 && !/\bfor each\b|\btimes\b|\brepeat\b/.test(s) && /^(?:then )?put an? [+-]\d\/[+-]\d counter on each [a-z ]+$/.test(s) && SAFE.has(sub0.op)) return { form: 'once' };
  // e3 (Invoke the Ancients): "Create two 4/5 … tokens. For each of them, put your choice of a reach counter, a vigilance counter,
  // or a trample counter on it": each token the create before it made (effects.js ctx.madeAll), one counter of a kind chosen for it
  { const m = /^for each of them, put your choice of (an? [a-z]+ counter(?:, an? [a-z]+ counter)*,? or an? [a-z]+ counter) on it$/.exec(s);
    if (m && /\bcreate [^.]*\btokens?\. for each of them, put your choice of\b/.test(lc(a && a.text))) return { form: 'made_kind_choice', kinds: m[1].split(/,? or |, /).map(w => w.replace(/^an? | counter$/g, '')) }; }
  // T6: "Whenever one or more tokens your opponents control enter, for each of them, create a tapped token that's a copy of it"
  // (Kambal, Profiteering Mayor): the sub once for each token of the event's batch an opponent controls (Game#move tkBatch),
  // that token being "it" (the copy part's 'evt')
  if (kind === 'triggered' && /^for each of them, create a (?:tapped )?token that'?s a copy of it$/.test(s) && sub.length === 1 && sub0.op === 'copy_permanent'
    && a && a.trigger && a.trigger.event === 'token_created' && /^whenever one or more tokens your opponents control enter\b/.test(lc(a.text))) return { form: 'batch_tokens', whose: 'opps' };
  // T6: "for each creature you control with power greater than that creature's base power, put a number of +1/+1 counters on that
  // creature equal to the difference" (Sovereign Okinec Ahau): those creatures, counted as it resolves, each its own difference
  // (the put's amount, read/amount.js diff 'baseGap': ctx.eachObj)
  if (/^for each creature you control with power greater than that creature's base power, put a number of \+1\/\+1 counters on that creature equal to the difference$/.test(s)
    && sub.length === 1 && sub0.op === 'put_counter') return { form: 'base_gap' };
  // T6: "Each creature that convoked this spell connives" (Lethal Scheme) filed as a repeat over those creatures: the connive
  // (read/draw.js form 'connive', conniver 'convoked': effects.js connives every creature in obj.convokedWith) does them all, once
  // (the draw may be read after this one: effects.js checks its reading, connive by 'convoked', as it runs)
  // T175: "For each creature your opponents control, create a 4/4 … token. Each of those tokens fights a different one of those
  // creatures." (Ezuri's Predation): the creatures counted as it resolves, one token each, then token i fights creature i
  if (/^each of those tokens fights a different one of those creatures$/.test(s) && sub.length === 2 && sub0.op === 'create_token' && sub[1].op === 'fight' && e.n && e.n.of && e.n.of.controller === 'opp' && (e.n.of.types || []).join() === 'creature') return { form: 'token_fight_each' };
  // T326: "Whenever a card is drawn this way, ~ deals 5 damage to target opponent chosen at random from among your opponents"
  // (Explosion of Riches): the sub once for each card the draws before it drew (effects.js ctx.drawnWayAll)
  if (/^whenever a card is drawn this way, /.test(s) && sub.length === 1 && sub0.op === 'damage') return { form: 'drawn_way' };
  // T326 (Outlaw Stitcher): "create a 2/2 … token, then put two +1/+1 counters on that token for each spell you've cast this turn
  // other than the first": the put on the token just made (the data's sub), that many times (read/amount.js turnTally lessFirst)
  if (/^(?:then )?put (?:a|one|two|three) \+1\/\+1 counters? on that token for each spell you'?ve cast this turn other than the first$/.test(s) && sub.length === 1 && sub0.op === 'put_counter' && e.n
    && (() => { let r = null; try { r = require('./amount').read(e.n); } catch (_) { r = null; } return !!(r && !r.unread && r.lessFirst); })()) return { form: 'count' };
  // T326 (Rofellos's Gift): "Reveal any number of green cards in your hand. Return an enchantment card from your graveyard to your
  // hand for each card revealed this way.": the return (one card each time) as many times as cards the reveal before it showed
  if (/^return an? [a-z]+ card from your graveyard to your hand for each card revealed this way$/.test(s) && sub.length === 1 && sub0.op === 'return_from_gy'
    && a && (a.effects || []).some(x => x && x.op === 'reveal' && x !== e) && e.n && e.n.of && /^revealed this way$/i.test(String(e.n.of.text || '').trim())
    && (() => { let r = null; try { r = require('./amount').read(e.n); } catch (_) { r = null; } return !!(r && !r.unread); })()) return { form: 'count' };
  // c5c34c (Tribute to Urborg): "[if this spell was kicked,] that creature gets an additional -1/-1 until end of turn for each instant and
  // sorcery card in your graveyard": the spell's target pumped once for each (read/amount.js count; the branch gates the kick)
  if (/^(?:if this spell was kicked, )?that creature gets an additional [+-]\d+\/[+-]\d+ until end of turn for each [a-z ]+ cards? in your graveyard$/.test(s) && sub.length === 1 && sub0.op === 'pump' && e.n
    && (() => { let r = null; try { r = require('./amount').read(e.n); } catch (_) { r = null; } return !!(r && !r.unread); })()) return { form: 'count' };   // (the pump: read/pump.js thatAdd)
  // c5c34c (Devouring Rage): "For each Spirit sacrificed this way, that creature gets an additional +3/+0 until end of turn": the
  // spell's target pumped once for each the cost's sac_any sacrificed (read/cost.js noCut, filter.js obj.sacAnyDone)
  if (/^for each [a-z]+ sacrificed this way, that creature gets an additional [+-]\d+\/[+-]\d+ until end of turn$/.test(s) && sub.length === 1 && sub0.op === 'pump' && e.n
    && (() => { let r = null; try { r = require('./amount').read(e.n); } catch (_) { r = null; } return !!(r && !r.unread); })()) return { form: 'count' };
  // c5 (Rite of Ascension): "for each opponent you attacked this turn, create a tapped and attacking … token": the token once for each
  // opponent attacked (read/amount.js count 'players')
  if (/^for each opponent you attacked this turn, create an? tapped and attacking [^.]+ tokens? with haste$/.test(s) && sub.length === 1 && sub0.op === 'create_token' && e.n
    && (() => { let r = null; try { r = require('./amount').read(e.n); } catch (_) { r = null; } return !!(r && !r.unread); })()) return { form: 'count' };
  // e2 (Lich's Mastery): "Whenever you lose life, for each 1 life you lost, exile a permanent you control or a card from your hand or
  // graveyard": the exile once for each life the event lost (read/amount.js evtDmg)
  if (/^for each 1 life you lost, exile a permanent you control or a card from your hand or graveyard$/.test(s) && sub.length === 1 && sub0.op === 'exile' && e.n
    && (() => { let r = null; try { r = require('./amount').read(e.n); } catch (_) { r = null; } return !!(r && !r.unread); })()) return { form: 'count' };
  // e3 (Oath of Lim-Dûl): "for each 1 life you lost, sacrifice a permanent other than this enchantment unless you discard a card":
  // the sacrifice-or-discard once for each life the event lost (read/sacrifice_forced.js sac_unless_discard)
  if (/^for each 1 life you lost, sacrifice a permanent other than (?:this enchantment|~) unless you discard a card$/.test(s) && sub.length === 1 && sub0.op === 'sacrifice_forced' && e.n
    && (() => { let r = null; try { r = require('./amount').read(e.n); } catch (_) { r = null; } return !!(r && !r.unread); })()) return { form: 'count' };
  if (/^each creature that convoked this spell connives$/.test(s) && sub.length === 2 && sub0.op === 'draw' && sub[1].op === 'discard') return { form: 'connive_all' };
  if ((e.n && e.n.of && /^opponents? who (?:(?:searches|search) a library this way|does|do)$/i.test(String(e.n.of.text || '').trim())) || /^for each opponent who (?:does|do|searches a library this way), /.test(s)) return { form: 'tempted' };
  if (e.n && e.n.of && /shares a creature type with it/i.test(e.n.of.text || '') && sub.length === 1 && sub0.op === 'pump' && sub0.pump) return { form: 'shares_type' };
  if ((m = /^for each colou?r, put a \+1\/\+1 counter on an? (\w+) you control of that colou?r$/.exec(s))) return { form: 'colour_counter', sub: m[1] };
  // T222: "Then for each Rat you control, create a Wicked Role token attached to that Rat" (Twisted Sewer-Witch): the creatures of that
  // kind you control as it resolves (the data's count filter), one Role each (effects.js runList; read/keyword.js roleSentence 'each')
  if ((m = /^(?:then )?for each ([a-z]+) you control, create an? ([a-z]+) role token attached to that \1$/.exec(s)) && e.n && e.n.of && e.n.of.controller === 'you' && sub0 && sub0.op === 'create_token' && sub.slice(1).every(x => x && x.op === 'attach') && sub.length <= 2) {
    for (const x of sub.slice(1)) { try { Object.defineProperty(x, 'rdBy', { value: 'repeat_for_each', enumerable: false, configurable: true, writable: true }); } catch (_) {} }
    return { form: 'roles_each', kind: m[2] }; }
  // T326 (Become Brutes): "One or two target creatures each gain haste until end of turn. For each of those creatures, create a Monster
  // Role token attached to it.": one Role on each creature the effect before it targeted (effects.js runList 'roles_aims')
  if ((m = /^for each of those creatures, create an? ([a-z]+) role token attached to it$/.exec(s)) && sub0 && sub0.op === 'create_token' && sub.slice(1).every(x => x && x.op === 'attach') && sub.length <= 2 && a && (a.effects || []).slice(0, (a.effects || []).indexOf(e)).some(x => x && x.target && x.target.n_targets)) {
    for (const x of sub.slice(1)) { try { Object.defineProperty(x, 'rdBy', { value: 'repeat_for_each', enumerable: false, configurable: true, writable: true }); } catch (_) {} }
    return { form: 'roles_aims', kind: m[1] }; }
  // e2 (Asinine Antics): "For each creature your opponents control, create a Cursed Role token attached to that creature": the same,
  // every opponent's creature as it resolves (the data's count filter, controller opp)
  if ((m = /^for each creature your opponents control, create an? ([a-z]+) role token attached to that creature$/.exec(s)) && e.n && e.n.of && e.n.of.controller === 'opp' && sub0 && sub0.op === 'create_token' && sub.slice(1).every(x => x && x.op === 'attach') && sub.length <= 2) {
    for (const x of sub.slice(1)) { try { Object.defineProperty(x, 'rdBy', { value: 'repeat_for_each', enumerable: false, configurable: true, writable: true }); } catch (_) {} }
    return { form: 'roles_each', kind: m[1] }; }
  // e2 (Unexplained Absence): "For each player, exile up to one target nonland permanent that player controls. For each permanent
  // exiled this way, its controller cloaks the top card of their library.": the controller of each permanent the exile before it
  // removed (ctx.removedCtls) cloaks (or manifests) their top card (effects.js runList 'removed_ctl_manifest')
  { const cm = /^for each (?:permanent|creature) exiled this way, its controller (cloaks|manifests) the top card of their library$/.exec(s);
    const L = (a && a.effects) || [], i = L.indexOf(e);
    if (cm && i > 0 && L[i - 1] && L[i - 1].op === 'exile' && sub.length === 1 && sub0.op === 'play_from_zone') {
      try { Object.defineProperty(sub0, 'rdBy', { value: 'repeat_for_each', enumerable: false, configurable: true, writable: true }); Object.defineProperty(sub0, 'rd', { value: { key: 'by:repeat_for_each:removed_ctl_manifest', form: 'by', by: 'repeat_for_each:removed_ctl_manifest' }, enumerable: false, configurable: true, writable: true }); } catch (_) {}   // (the 'manifest' in by: read/keyword.js manifestEffect counts it for keyword:cloak)
      return { form: 'removed_ctl_manifest', cloak: cm[1] === 'cloaks' }; } }
  // T222: "Exile two target creatures. For each of those creatures, its controller reveals cards from the top of their library until they
  // reveal a creature card, puts that card onto the battlefield, then shuffles the rest into their library." (Divergent Transformations;
  // Chaos Mutation: "for each creature exiled this way …, then puts the rest on the bottom of their library in a random order"): for the
  // controller of each creature the exile before it removed (ctx.removedCtls), the reveal, the creature onto that player's battlefield,
  // the rest (effects.js runList, form 'removed_ctl_reveal')
  { const rm = /^for each (?:of those creatures|creature exiled this way), its controller reveals cards from the top of their library until they reveal a creature card, puts that card onto the battlefield, then (shuffles the rest into their library|puts the rest on the bottom of their library in a random order)$/.exec(s);
    const L = (a && a.effects) || [], i = L.indexOf(e);
    if (rm && i > 0 && L[i - 1] && L[i - 1].op === 'exile' /* (T237: "controlled by different players" is held by effects.js diffCtl) */ && sub.length >= 2 && sub0.op === 'reveal' && sub[1].op === 'play_from_zone' && (sub.length === 2 || (sub.length === 3 && sub[2].op === 'tuck'))) {
      for (const x of sub) { try { Object.defineProperty(x, 'rdBy', { value: 'repeat_for_each', enumerable: false, configurable: true, writable: true }); Object.defineProperty(x, 'rd', { value: { key: 'by:repeat_for_each', form: 'by', by: 'repeat_for_each' }, enumerable: false, configurable: true, writable: true }); } catch (_) {} }
      return { form: 'removed_ctl_reveal', rest: /^shuffles/.test(rm[1]) ? 'shuffle' : 'bottom' }; } }
  // T326: "destroy up to three other target nonland permanents. For each of those permanents, its controller creates a 3/3 …"
  // (Soul of Emancipation): each target the destroy before it chose, destroyed or not (an indestructible one too), by the player
  // who controlled it (effects.js runList removed_ctl_token, rd.targets)
  { const L = (a && a.effects) || [], i = L.indexOf(e);
  if (/^for each of those permanents, its controller creates\b/.test(s) && sub0 && sub0.op === 'create_token' && i > 0 && L[i - 1] && L[i - 1].op === 'destroy' && L[i - 1].target && L[i - 1].target.n_targets) return { form: 'removed_ctl_token', targets: true }; }
  // e2 (Indomitable Creativity): "Destroy X target artifacts and/or creatures. For each permanent destroyed this way, its controller
  // reveals cards from the top of their library until an artifact or creature card is revealed and exiles that card. Those players
  // put the exiled cards onto the battlefield, then shuffle.": the same per controller of each permanent destroyed (not an
  // indestructible one), the cards exiled first and all put onto the battlefield together, each library shuffled
  { const L = (a && a.effects) || [], i = L.indexOf(e);
    if (/^for each permanent destroyed this way, its controller reveals cards from the top of their library until an artifact or creature card is revealed and exiles that card$/.test(s)
      && i > 0 && L[i - 1] && L[i - 1].op === 'destroy' && sub.length === 3 && sub0.op === 'reveal' && sub[1].op === 'exile' && sub[2].op === 'play_from_zone'
      && /^those players put the exiled cards onto the battlefield, then shuffle\.?$/.test(lc(sub[2].text || '').trim())) {
      for (const x of sub) { try { Object.defineProperty(x, 'rdBy', { value: 'repeat_for_each', enumerable: false, configurable: true, writable: true }); Object.defineProperty(x, 'rd', { value: { key: 'by:repeat_for_each', form: 'by', by: 'repeat_for_each' }, enumerable: false, configurable: true, writable: true }); } catch (_) {} }
      return { form: 'removed_ctl_reveal', rest: 'shuffle', kinds: ['artifact', 'creature'], exileFirst: true, destroyed: true }; } }
  // c5c34c (Tombstone Stairwell): "each player creates a 2/2 black Zombie creature token with haste named Tombspawn for each creature
  // card in their graveyard": each player, as many as the creature cards in their own graveyard (effects.js removed_ctl_token gyEach)
  if (/^each player creates an? [^,]+? token(?: with [a-z ]+?)?(?: named [a-z]+)? for each creature card in their graveyard$/.test(s) && sub.length === 1 && sub0 && sub0.op === 'create_token') return { form: 'removed_ctl_token', gyEach: 'creature' };
  // T326 (Kamahl's Summons): "Then each player creates a 2/2 … token for each card they revealed this way": one token per card, by the
  // player who revealed it (the reveal before it read whose 'each': effects.js ctx.revealedEach)
  { const L = (a && a.effects) || [], i = L.indexOf(e);
    if (/^(?:then )?each player creates an? [^,]+? token for each card they revealed this way$/.test(s) && sub.length === 1 && sub0 && sub0.op === 'create_token' && i > 0 && L[i - 1] && L[i - 1].op === 'reveal'
      && /^each player (?:may )?reveals? any number of [a-z ,]+ cards? from their hand\.?$/.test(lc(L[i - 1].text || '').trim())) return { form: 'removed_ctl_token', revealed: true }; }
  // T326 (Wave of Vitriol): "For each land sacrificed this way, its controller may search their library for a basic land card and put
  // it onto the battlefield tapped. Then each player who searched their library this way shuffles.": per land each player
  // sacrificed (ctx.sacrificedBy), that player's search (effects.js runList sac_ctl_search)
  if (/^for each land sacrificed this way, its controller may search their library for a basic land card and put it onto the battlefield tapped\. then each player who searched their library this way shuffles$/.test(s) && sub.length === 1 && sub0.op === 'search_library') return { form: 'sac_ctl_search', kind: 'land' };
  // (house playtest A68, Terastodon: "put into a graveyard this way" is only what got there, not an indestructible target: rd.died)
  if (/^for each (?:creature|permanent) (?:exiled|destroyed|put into a graveyard|that died) this way, its controller creates\b/.test(s) && sub0 && sub0.op === 'create_token') return /(?:put into a graveyard|that died) this way/.test(s) ? { form: 'removed_ctl_token', died: true } : { form: 'removed_ctl_token' };
  // T326 (From the Ashes): "For each land destroyed this way, its controller may search their library for a basic land card and put it
  // onto the battlefield. Then each player who searched their library this way shuffles": one search per land, by the player who
  // controlled it (ctx.removedAll), each its own "may" (effects.js runList; the search shuffles that library)
  if (/^for each land destroyed this way, its controller may search their library for a basic land card and put it onto the battlefield(?:\. then each player who searched their library this way shuffles)?$/.test(s) && sub0 && sub0.op === 'search_library') return { form: 'removed_ctl_search' };
  // "Destroy all creatures target player controls. For each creature that died this way, that player creates two 1/1 …"
  // (Mogg Infestation): only the creatures that went to a graveyard count (700.4: died; a regenerated or indestructible one
  // did not, nor one a replacement exiled); each was that player's, so each controller makes the sub's number of tokens
  if (/^for each creature that died this way, that player creates\b/.test(s) && sub.length === 1 && sub0.op === 'create_token' && sub0.n && sub0.n.kind === 'fixed'
    && /\b(?:destroy|sacrifices?) all creatures (?:target|that) player controls\b/.test(lc(a && a.text))) return { form: 'removed_ctl_token', died: true, n: sub0.n.value };
  // e2 (Acererak the Archlich): "for each opponent, you create a 2/2 black Zombie creature token unless that player sacrifices a
  // creature of their choice": each opponent in turn chooses whether to sacrifice one (a choice, no target); if not, you create
  // the token (effects.js 'opp_unless_sac'); the sacrifice and the token under it are this reading's
  { const um = /^for each opponent, you create (?:a|an|one|two|\d+) [^,]+? tokens? unless that player sacrifices an? ([a-z]+) of their choice$/.exec(s);
    const ct = sub.find(x => x && x.op === 'create_token'), sc = sub.find(x => x && x.op === 'sacrifice_forced');
    if (um && ct && sc && sub.length === 2) {
      for (const x of [sc]) Object.defineProperty(x, 'rdBy', { value: 'repeat_for_each', configurable: true, writable: true, enumerable: false });
      return { form: 'opp_unless_sac', what: um[1] }; } }
  // T39: "Then for each blight counter on it, each opponent loses 4 life unless that player sacrifices a nonland permanent of
  // their choice or discards a card" (Rottenmouth Viper): the counters on the source (as for Eumidian Hatchery, below), each
  // time a whole "each opponent … unless that player …" step: "that player" is the opponent of that step, asked each time
  // (the sub's own "unless" reading: read/lose_life.js unlessEither / condRead)
  if ((m = /^(?:then )?for each ([a-z+/0-9-]+ counters? on (?:it|this [a-z]+|~)), (each opponent [a-z0-9 ]+? unless that player [^,]+)$/.exec(s)) && sub.length === 1 && SAFE.has(sub0.op)
    && sub0.target && sub0.target.who === 'each_opponent' && sub0.condition && (lr => !!lr && !lr.unread && !!(lr.unlessEither || lr.condRead))(subRd(sub0, a, def)) && e.n && /^for each [a-z+/0-9-]+ counters? on (?:it|this [a-z]+|~)$/i.test(String(e.n.formula || (e.n.of && e.n.of.text) || '').trim())) return { form: 'count', eachUnless: true };
  // T309: "each Dragon you control deals 1 damage to that creature" (Sarkhan the Masterless) filed as a repeat over the
  // dealers: the damage part deals from each of them itself (read/damage.js from 'each_src'): run once
  if (sub.length === 1 && sub0.op === 'damage' && /^each [a-z ]+? you control deals \d+ damage to that creature$/.test(s)) {
    // (the damage's own reading may come after this one: effects.js runs it, and a damage it cannot read records its gap there)
    if (e.n && e.n.kind === 'count' && e.n.of && e.n.of.controller === 'you' && sub0.n && sub0.n.kind === 'fixed' && (!sub0.rd || (!sub0.rd.unread && sub0.rd.from === 'each_src'))) return { form: 'once' }; }
  // T326: "Sacrifice any number of creatures. You gain 3 life for each creature sacrificed this way." (Plunge into Darkness):
  // the creatures the sacrifice before it sacrificed (ctx.sacrificedAll), the gain once each
  { const walk = l => listOf(l, []).some(x => x && (x.op === 'sacrifice_forced' || walk(x.sub) || (x.modes && listOf(x.modes.options, []).some(o => walk(o)))));
    if (/^you gain (?:\w+) life for each creature sacrificed this way$/.test(s) && sub.length === 1 && sub0.op === 'gain_life' && !sub0.condition && a && walk(a.effects)) return { form: 'count', among: 'sacrificedAll', kinds: ['creature'] }; }
  // T309: "Each opponent sacrifices a creature of their choice for each card discarded this way" (Malfegor): the cards the
  // discard before it discarded (ctx.discarded), each time every opponent sacrifices one of their own (the sub's own reading)
  if (/^each opponent sacrifices an? [a-z]+ of their choice for each card discarded this way$/.test(s) && sub.length === 1 && sub0.op === 'sacrifice_forced' && !sub0.condition
    && sub0.target && sub0.target.who === 'each_opponent' && a && (a.effects || []).some(x => x && x.op === 'discard' && x !== e)) return { form: 'count', among: 'discarded', kinds: [] };
  // T326 batch K (Delaying Shield): "Remove all delay counters from this enchantment. For each delay counter removed this way, you lose 1
  // life unless you pay {1}{W}.": the counters the removal before it removed (ctx.removedCounters), the sub once each, its own
  // "unless you pay" asked each time
  if (/^for each [a-z+/0-9-]+ counters? removed this way, you lose \w+ life unless you pay (?:\{[0-9wubrgc]\})+$/.test(s) && sub.length === 1 && sub0.op === 'lose_life'
    && sub0.condition && /^unless you pay (?:\{[0-9wubrgc]\})+$/i.test(String(sub0.condition.text || '').trim()) && a && (a.effects || []).some(x => x && x.op === 'remove_counter' && x !== e)) return { form: 'count', removedWay: true };
  // T309: "For each card drawn this way, discard a card unless you sacrifice a permanent" (Read the Runes): the cards the draw
  // before it drew (ctx.drawnWay), the sub once each, its own "unless" asked each time (read/discard.js, condition unless_pick)
  if (/^for each card drawn this way, discard an? card unless you sacrifice an? [a-z]+$/.test(s) && sub.length === 1 && sub0.op === 'discard'
    && sub0.condition && /^unless you sacrifice an? [a-z]+$/i.test(String(sub0.condition.text || '').trim()) && a && (a.effects || []).some(x => x && x.op === 'draw' && x !== e)) return { form: 'count', drawnWay: true };
  // T309: "That player investigates for each nontoken creature exiled this way" (Declaration in Stone): the controller of each
  // nontoken creature the exile before it exiled investigates once for it (as Curse of the Swine's, rd.nontoken)
  if (/^that player investigates for each nontoken creature exiled this way$/.test(s) && sub.length === 1 && sub0.op === 'create_token' && sub0.token && sub0.token.name === 'Clue'
    && a && (a.effects || [])[(a.effects || []).indexOf(e) - 1] && a.effects[a.effects.indexOf(e) - 1].op === 'exile') return { form: 'removed_ctl_token', nontoken: true };
  // a plain count: "for each X, <effect>" / "<effect> N times"
  if (!sub.length || !sub.every(x => SAFE.has(x.op) && !x.condition)) return null;
  let rest = null, noun = null;
  if ((m = /^(?:then )?for each ([^,]+), (.+)$/.exec(s))) { noun = m[1]; rest = m[2]; }
  else if ((m = /^(.+?) for each (.+)$/.exec(s))) { rest = m[1]; noun = m[2]; }
  else if ((m = /^(.+?) (?:two|three|four|five|x|\d+) times$/.exec(s))) { rest = m[1]; noun = ''; }
  if (rest == null) return null;
  // "for each nonland card revealed this way" (Selvala): the count reads the earlier result (filter.js); nothing else may
  // "Target opponent loses 2 life for each creature card in their graveyard" (Liliana, Death Mage): that player's graveyard
  if ((m = /^target (opponent|player) (.+?) for each ((?:(?:non)?[a-z]+ )*?)cards? in their graveyard$/.exec(s)) && !ANAPHOR.test(m[2]) && sub.every(x => SAFE.has(x.op))) return { form: 'count', inGy: 'target', kinds: m[3].trim() ? m[3].trim().split(' ') : [] };
  // T222: counts of opponents the amount part reads (read/amount.js): "investigate for each opponent who lost life this turn" (Teysa,
  // Opulent Oligarch: the turn tally), "then for each opponent who has less life than you, create …" (Great Unclean One: counted as
  // it resolves, after the loss before it)
  if (/^opponents? who (?:lost life this turn|has less life than you)$/.test(noun) && !ANAPHOR.test(rest) && e.n && e.n.of) { let r = null; try { r = require('./amount').read(e.n); } catch (_) { r = null; } if (r && !r.unread) return { form: 'count' }; }
  // T222: "<name> gets +1/+1 until end of turn for each card looked at while scrying this way" (Celeborn the Wise, "whenever you
  // scry"): the triggering scry's cards (read/amount.js scryN), the pump fixed once per card
  if (/^card looked at while scrying this way$/.test(noun) && kind === 'triggered' && sub.length === 1 && sub0.op === 'pump' && a && a.trigger && /^whenever you scry\b/i.test(String(a.text || '').replace(/^[^—]*— /, ''))) return { form: 'count' };
  // "for each opponent who can't" (after "each opponent discards / sacrifices"): filter.js counts those who could not
  if (/^opponent who can'?t$/.test(noun) && !ANAPHOR.test(rest)) return { form: 'count' };
  // T6: "for each hatchling counter on it" (Eumidian Hatchery): the counters on the source itself, as it last existed (the
  // data's count reads them: read/amount.js counters 'self'), no anaphor of the repeated effect
  if (/^[a-z+/0-9-]+ counters? on (?:it|this [a-z]+|~)$/.test(noun) && e.n && e.n.of && /^[a-z+/0-9-]+ counters? on (?:it|this [a-z]+|~)$/i.test(String(e.n.of.text || '').trim()) && !ANAPHOR.test(rest)) return { form: 'count' };
  // T55: also "for each artifact or land card exiled this way" (Canoptek Scarab Swarm), "for each blue card exiled this way"
  // (Culmination of Studies): one kind or colour, or "A or B" (any of them: rd.anyOf); the cards the exile before it exiled
  const KW = '(?:non)?(?:land|creature|artifact|enchantment|instant|sorcery|planeswalker|legendary|basic|white|blue|black|red|green)';
  const WAY = new RegExp('^((?:' + KW + ' )*|' + KW + ' or ' + KW + ' )cards? (revealed|milled|discarded|exiled) this way$');
  if (ANAPHOR.test(rest) || ANAPHOR.test(noun.replace(WAY, ''))) return null;
  if (!e.n) return null;
  // the count is of what an earlier effect of the ability revealed / milled / discarded / exiled (ctx.revealed …): rd.among, rd.kinds
  if ((m = WAY.exec(noun))) {
    const ws = m[1].trim(), among = m[2];
    // an exile count needs the exile to be the step just before it (effects.js counts what that exile exiled)
    // (other such counts between them: Culmination of Studies' three); rd.exileEff is that exile
    let ex = null;
    if (among === 'exiled') { const L = (a && a.effects) || []; let i = L.indexOf(e) - 1; while (i >= 0 && L[i] && L[i].op === 'repeat_for_each' && /\bexiled this way\b/i.test(L[i].text || '')) i--; ex = i >= 0 && L[i] && L[i].op === 'exile' ? L[i] : null; if (!ex) return null; }
    const r = / or /.test(ws) ? { form: 'count', among, kinds: [], anyOf: ws.split(' or ') } : { form: 'count', among, kinds: ws ? ws.split(' ') : [] };
    if (ex) Object.defineProperty(r, 'exileEff', { value: ex, enumerable: false });
    return r; }
  return { form: 'count' };
}

function read(e, a, def) {
  if (!e || e.op !== 'repeat_for_each') return null;
  const s = wordsOf(e, a);
  const key = s + '|' + ((def && def.name) || '') + '|' + (e.sub || []).map(x => x && x.op).join(',');
  if (e.rd && e.rd.key === key) return e.rd;
  if (def && require('./replacement').gyExileEnterText(lc((a && a.text) || '').trim()) && require('./replacement').gyExileEnter(def)) { const rd0 = { form: 'by', by: 'replacement', key }; Object.defineProperty(e, 'rd', { value: rd0, enumerable: false, writable: true, configurable: true }); return rd0; }   // e3 (Frankenstein's Monster): Game#_entered
  // e3e415 (Primitive Justice, read/cost.js 'pair_repeat'): "For each additional {1}{G} you paid, destroy another target artifact[, and you gain
  // 1 life]": the targets are the spell's own (effects.js prN, obj.pairRep); this repeat gains the life of its cost's payments (effects.js 'pair_rep')
  { const pm = /^for each additional ((?:\{[^}]+\})+) you paid$/i.exec(String((e.n && e.n.formula) || '').trim()), pa = pm && def && (def.additional || []).map(ac => require('./cost').additional(ac, def)).find(r => r && r.kind === 'pair_repeat');
    const idx = pa ? pa.costs.indexOf(pm[1].toUpperCase()) : -1, subs = [].concat(e.sub || []);
    if (idx >= 0 && subs.length && subs.every(x => x && (x.op === 'destroy' || x.op === 'gain_life'))) {
      for (const x of subs) if (x.op === 'destroy') x.rdBy = 'pair_repeat';
      const rd0 = { form: 'pair_rep', key, idx, life: pa.life[idx] && subs.some(x => x.op === 'gain_life') ? pa.life[idx] : 0 }; Object.defineProperty(e, 'rd', { value: rd0, enumerable: false, writable: true, configurable: true }); return rd0; } }
  /* c5c34c (Tidal Flats): "For each attacking creature without flying, its controller may pay {1}. If that player doesn't, creatures you
     control blocking that creature gain first strike until end of turn.": each such attacker's controller's choice (effects.js 'tidal'); the
     grant under it is its words */
  { const tm = /^for each attacking creature without (flying), its controller may pay ((?:\{[^}]+\})+)\. if that player doesn'?t, creatures you control blocking that creature gain (first strike) until end of turn\.?$/.exec(lc(String((a && a.text) || '').replace(/^[^:]*:\s*/, '')).trim());
    if (tm && (e.sub || []).length === 1 && e.sub[0] && e.sub[0].op === 'grant_keyword') {
      try { Object.defineProperty(e.sub[0], 'rdBy', { value: 'repeat_for_each', enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ }
      const rd0 = { form: 'tidal', key, without: tm[1], cost: tm[2].toUpperCase(), kw: tm[3] }; Object.defineProperty(e, 'rd', { value: rd0, enumerable: false, writable: true, configurable: true }); return rd0; } }
  // T326 (Stangg, Echo Warrior): "create <a named token> … For each Aura and Equipment attached to ~, create a token that's a copy of it
  // attached to <that token>.": each attached to this permanent copied once, the copy attached to the token the ability just made; ctx.last
  // then holds that token and the copies ("all tokens created this way", read/sacrifice_forced.js) (effects.js 'copy_attached_made')
  // T326 (Three Dog, Galaxy News DJ): "When you sacrifice an Aura this way, for each other attacking creature you control, create a token
  // that's a copy of that Aura attached to that creature.": the Aura the sacrifice before it took (ctx.sacAura), a copy on each (effects.js)
  // e3 (Dichotomancy): "For each tapped nonland permanent target opponent controls, search that player's library for a card with the same
  // name as that permanent. Put those cards onto the battlefield under your control, then that player shuffles.": one card per such
  // permanent, each found once (effects.js 'tapped_namesakes'; the search inside is this one's, read/search_library.js)
  if (s.replace(/\.$/, '') === "for each tapped nonland permanent target opponent controls, search that player's library for a card with the same name as that permanent. put those cards onto the battlefield under your control, then that player shuffles") { const rd0 = { form: 'tapped_namesakes', key }; Object.defineProperty(e, 'rd', { value: rd0, enumerable: false, writable: true, configurable: true }); return rd0; }
  if (/^for each other attacking creature you control, create a token that'?s a copy of that aura attached to that creature$/.test(s) && SAC_AURA.test(lc((a && a.text) || ''))) {
    const rd0 = { form: 'sac_aura_each', key }; Object.defineProperty(e, 'rd', { value: rd0, enumerable: false, writable: true, configurable: true }); return rd0;
  }
  // T326 (Mirror Match): "For each creature attacking you or a planeswalker you control, create a token that's a copy of that creature
  // and that's blocking that creature.": each such attacker copied, the token put onto the battlefield blocking it (509.1 does not
  // apply: it was never declared as a blocker; 506.3); the tokens are ctx.last ("those tokens", read/exile.js later) (effects.js 'mirror_block')
  if (/^for each creature attacking you or a planeswalker you control, create a token that'?s a copy of that creature and that'?s blocking that creature$/.test(s)) {
    const rd0 = { form: 'mirror_block', key }; Object.defineProperty(e, 'rd', { value: rd0, enumerable: false, writable: true, configurable: true }); return rd0;
  }
  if (/^for each aura and equipment attached to [^,]+, create a token that'?s a copy of it attached to .+$/.test(s) && COPY_ATTACHED.test(lc((a && a.text) || ''))) {
    const rd0 = { form: 'copy_attached_made', key }; Object.defineProperty(e, 'rd', { value: rd0, enumerable: false, writable: true, configurable: true }); return rd0;
  }
  // T326 (Bloodthirsty Adversary): "you may pay {2}{R} any number of times. When you pay this cost one or more times, <the rest>" filed
  // as a repeat whose condition is the payment: the Adversary cycle's reflexive step (603.12), its subs that step's effects with "that
  // many" = the times paid (effects.js, as the data's branch on the payment)
  if (e.condition && /^when you pay this cost one or more times[.,]?$/i.test(String(e.condition.text || '').trim()) && (e.sub || []).length
    && /^any number of times you pay (?:\{[^}]+\})+$/i.test(String((e.n && e.n.formula) || '').trim()) && /\byou may pay (?:\{[^}]+\})+ any number of times\. when you pay this cost one or more times\b/.test(lc((a && a.text) || ''))) {
    const rd0 = { form: 'paid_times', key, condRead: true }; Object.defineProperty(e, 'rd', { value: rd0, enumerable: false, writable: true, configurable: true }); return rd0;
  }
  // trip3 (Valgavoth's Onslaught): "Manifest dread X times" filed as a repeat of a reveal named "Manifest dread": the manifests themselves
  // (effects.js 'dread_times': manifestOf dread each time; ctx.blinked: "… on each of those creatures", read/put_counter.js)
  if (/^manifest dread (?:x|a|one|two|three|four|five|\d+) times$/.test(s) && (e.sub || []).length === 1 && e.sub[0] && e.sub[0].op === 'reveal' && /^manifest dread\.?$/i.test(String(e.sub[0].text || '').trim())) {
    const x = e.sub[0]; x.rdBy = 'repeat_for_each'; try { Object.defineProperty(x, 'rd', { value: { key: 'by:repeat_for_each', form: 'by', by: 'repeat_for_each' }, enumerable: false, writable: true, configurable: true }); } catch (_) { /* fixed */ }
    const rd0 = { form: 'dread_times', key }; Object.defineProperty(e, 'rd', { value: rd0, enumerable: false, writable: true, configurable: true }); return rd0;
  }
  // trip3 (Thieves' Auction): "Starting with you, each player chooses one of the exiled cards and puts it onto the battlefield tapped
  // under their control. Repeat this process until all cards exiled this way have been chosen." after an exile of all of them: the
  // draft (effects.js 'auction'; the data's gain_control step is its put)
  if (/^starting with you, each player chooses one of the exiled cards and puts it onto the battlefield tapped under their control\. repeat this process until all cards exiled this way have been chosen$/.test(s)
    && a && (a.effects || []).some(x => x && x !== e && x.op === 'exile' && x.target && x.target.object && x.target.object.all)) {
    for (const x of e.sub || []) if (x && x.op === 'gain_control') { x.rdBy = 'repeat_for_each'; try { Object.defineProperty(x, 'rd', { value: { key: 'by:repeat_for_each', form: 'by', by: 'repeat_for_each' }, enumerable: false, writable: true, configurable: true }); } catch (_) { /* fixed */ } }
    const rd0 = { form: 'auction', key }; Object.defineProperty(e, 'rd', { value: rd0, enumerable: false, writable: true, configurable: true }); return rd0;
  }
  const rd = readWords(s, e, a, a && a.kind, def) || { unread: s || lc(a && a.text) || '(no words)' };
  rd.key = key;
  // a counted pump with nothing to repeat: read/pump.js turns it into a pump and gives it its own (enumerable) e.rd
  if (rd.form === 'by' && !(e.sub || []).length) return rd;
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}

function parse(def) {
  if (!def) return def;
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    for (const e of listOf(a.effects, [])) if (e.op === 'repeat_for_each') {
      read(e, a, def);
      // T34: "… you may exile it. When you do, for each opponent, exile up to one target creature …" (The Balrog of Moria): the
      // repeat IS the reflexive trigger (603.12): effects.js reflexLeaf (announce stops before it; runList queues it once the
      // action before it was done, its targets chosen then; Game#targetsAvailable)
      const i = (a.effects || []).indexOf(e);
      if (e.rd && e.rd.whenDo && i > 0 && !e.rdReflex) { try { Object.defineProperty(e, 'rdReflex', { value: true, enumerable: false, configurable: true }); } catch (_) {} }
    }
  }
  return def;
}
module.exports = { read, parse, readWords, wordsOf };
module.exports.COPY_ATTACHED = COPY_ATTACHED;
module.exports.SAC_AURA = SAC_AURA;
