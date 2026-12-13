'use strict';
const RM = require('./read/add_mana');
const RCH = require('./read/choose');   // P48
const RMODAL = require('./read/modal');
const START_LIFE = 40;   // as engine2/sim/game.js (Commander)
// engine2/sim — effect executors: one function per IR effect op (docs/engine2-ir-spec.md §4),
// in goldfish form. Opponents have life, poison and a library count but no board, so an
// effect aimed at an opposing permanent or spell has nothing to hit and does nothing.
// An op that is not modelled, or whose quantity/condition cannot be read, is skipped and
// logged against the card — never approximated in the deck's favour.

const F = require('./filter');
const PV = require('./prevent');
const PD = require('./read/prevent_damage');
const RG = require('./read/regenerate');
const { parseCost, tagUnit, isSnowObj } = require('./mana');
/** T122: the record mana added by effect `e` keeps in the pool (mana.js tagUnit): its ability's "Spend this mana only …" (106.6;
 *  a restriction read/add_mana.js leaves unread records the gap and lets the mana pay for nothing) and a snow source (107.4h). */
function poolRec(g, e, ctx) {
  const src = ctx && ctx.src, a = (ctx && ctx.ability) || (ctx && ctx.rec && ctx.rec.a) || (src && src.def && (src.def.abilities || []).find(x => (x.effects || []).includes(e))) || null;
  let rm = null; try { rm = a ? RM.ability(a) : null; } catch (_) { rm = null; }
  let sp = rm && rm.only;
  if (!sp && e && RM.isSpendOnly(e.text) && RM.spendSentence(e.text)) sp = RM.spend(RM.spendSentence(e.text));
  let only = null;
  if (sp) {
    if (sp.unread) { g.skip(src && src.def ? src.def.name : 'mana', 'spend restriction not read: ' + sp.unread); only = () => false; }
    else only = g.spendOnly(sp, src);
  }
  const snow = src && src.zone === 'battlefield' && isSnowObj(src);
  return only || snow ? { only, snow, grant: (rm && rm.grant) || null, from: src || null } : null;
}
const { tokenDef, copyFace } = require('./cards');
const R = require('./rules');
const RS = require('./read/restriction');   // P8: restriction wordings read once (e.rd)
const GA = require('./read/grant_ability');
const BLANK_STAMP = g => require('./blank').stamp(g);   // 613.7: a grant's timestamp (what it gave before the permanent lost all abilities is gone)   // P24: granted abilities read once (e.rd)
const COV = require('./coverage');
const RD_GK = require('./read/grant_keyword');
const RD_PC = require('./read/put_counter');
const RGC = require('./read/gain_control');
  // P25: the second target of an exchange of control (its own key in ctx.picked)
const RAT = require('./read/attach');
const RD_CT = require('./read/create_token');
const RD_CS = require('./read/counter_spell');   // P21: counter wordings read once (e.rd)
const RD_CPS = require('./read/copy_spell');   // P21: copy wordings read once (e.rd)
const CARD_TYPES = ['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'land', 'planeswalker', 'sorcery'];
const TYPE_PLURAL = { creature: 'creatures', artifact: 'artifacts', enchantment: 'enchantments', instant: 'instants', sorcery: 'sorceries', planeswalker: 'planeswalkers', land: 'lands', battle: 'battles', kindred: 'kindred' };

const MAX_TOKENS_PER_EFFECT = 1000, MAX_REPEAT = 200, MAX_SPELL_COPIES = 40;
const COLOUR_OF = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }, COLOUR_WORD = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };
// Live play (engine2/live) may raise a cap for its table; a batch table has no liveCaps.
const capOf = (g, k, d) => (g.table && g.table.liveCaps && g.table.liveCaps[k]) || d;
const FROM_REVEALED = /\bof them\b|\bfrom among\b|revealed this way|milled this way|\bthose cards\b|\bone of those\b|\bthe rest\b/i;

const cardName = ctx => (ctx.src ? (ctx.src.def.frontName || ctx.src.def.name) : '(unknown)');
/**
 * Fact or Fiction piles: the opponent who would most like to stop you splits the cards so that the better
 * pile is as poor as possible (every split tried, valued with your own pilot's card values); you take the
 * better pile.
 */
/** T19: the pile split that leaves `forG` (who chooses) the least: one pile (the AI separator's, pilot.chooseSeparatePiles). */
function pileSplit(forG, cards) {
  const v = cards.map(o => Math.max(0.1, (forG.pilot.cardValue ? forG.pilot.cardValue(forG, o) : 1) || 0.1));
  let best = null;
  for (let mask = 0; mask < (1 << cards.length); mask++) { let a = 0, b = 0; for (let i = 0; i < cards.length; i++) if (mask & (1 << i)) a += v[i]; else b += v[i]; const take = Math.max(a, b); if (!best || take < best.take) best = { mask, take }; }
  return cards.filter((_, i) => !!(best.mask & (1 << i)));
}
/** T19: the value of a pile for its chooser (pilot.choosePile). */
function pileValue(g, cs) { return cs.reduce((n, o) => n + Math.max(0.1, (g.pilot.cardValue ? g.pilot.cardValue(g, o) : 1) || 0.1), 0); }
function factOrFiction(g, cards) {
  const v = cards.map(o => Math.max(0.1, (g.pilot.cardValue ? g.pilot.cardValue(g, o) : 1) || 0.1));
  let best = null;
  for (let mask = 0; mask < (1 << cards.length); mask++) {
    let a = 0, b = 0;
    for (let i = 0; i < cards.length; i++) if (mask & (1 << i)) a += v[i]; else b += v[i];
    const take = Math.max(a, b);
    if (!best || take < best.take) best = { mask, take, a, b };
  }
  const inA = i => !!(best.mask & (1 << i));
  const pileA = cards.filter((_, i) => inA(i)), pileB = cards.filter((_, i) => !inA(i));
  const pick = best.a >= best.b ? pileA : pileB;
  g.note(`    piles: ${pileA.map(o => o.def.name).join(', ') || '—'} | ${pileB.map(o => o.def.name).join(', ') || '—'} → takes ${pick.map(o => o.def.name).join(', ') || 'nothing'}`);
  return pick;
}
// A record names the clause it is about: the effect's own text (ctx.effText, set as each effect runs) when the reason
// does not already quote one, so the deck check can show the card's words rather than an engine label.
// Nothing is recorded while targets are being announced: the effect has not happened yet (its condition may not hold).
const skip = (g, ctx, why) => { if (ctx && ctx.announcing) return false; g.skip(cardName(ctx), /:/.test(why) || !ctx || !ctx.effText ? why : `${why}: ${String(ctx.effText).slice(0, 160)}`); return false; };

/** Who an effect points at: 'you' | 'opps' | 'opp1' | 'all' | 'none'. */
const STEP_EVT = new Set(['upkeep', 'draw_step', 'end_step', 'precombat_main', 'begin_combat']);
function side(e, ctx, dflt) {
  const w = e.target && e.target.who;
  // "At the beginning of each player's upkeep, that player sacrifices …" (Braids, Cabal Minion): the player whose upkeep it is,
  // not a chosen opponent.
  // (T79: the same for any one-player step event and data 'each player' / 'each opponent': Ruthless Winnower, Stoneshaker Shaman,
  // Goblin Spymaster gave every player the effect; the reader's own 'that player' subject counts as well as the words)
  if ((w === 'target_player' || w === 'each_player' || w === 'each_opponent') && ctx.trigger && ctx.evt && STEP_EVT.has(ctx.evt.event) && (/^that player\b/i.test(String(e.text || '').trim()) || (e.rd && (e.rd.who === 'that_player' || e.rd.who === 'that'))))
    return ctx.evt.controller === 'opp' ? (ctx.evt.opp && !ctx.evt.opp.dead ? 'that' : 'none') : 'you';
  switch (w) {
    case 'you': return 'you';
    case 'each_player': return 'all';
    case 'each_opponent': return 'opps';
    case 'target_opponent': return 'opp1';
    case 'target_player': return dflt === 'you' ? 'you' : 'opp1';
    // the controller of the permanent this spell just removed (Swords to Plowshares on your own creature): you; another
    // player's is handled as that player (runList, ctx.thatController)
    case 'controller': case 'owner': { const me = ctx.src && ctx.src.home; if (ctx.removed && me && me.table && !ctx.trigger) return (ctx.removed.home || me) === me ? 'you' : 'none'; }
      return ctx.phantom ? 'none' : (ctx.trigger && ctx.evt && ctx.evt.controller === 'opp' && ctx.evt.opp && !ctx.evt.opp.dead ? 'that' : 'you');   // "that player loses 2 life": the opponent the event is about
    default: return dflt;
  }
}
/**
 * How N counters are divided among the chosen targets (601.2d: at least one each when N allows): the AI spreads them evenly
 * unless its pilot says otherwise; the person is asked (pilot.chooseDistribution in human.js). Returns one number per target.
 */
function distribution(g, targets, n, ctx) {
  const even = targets.map((o, i) => Math.floor(n / targets.length) + (i < n % targets.length ? 1 : 0));
  const pick = g.pilot.chooseDistribution ? g.pilot.chooseDistribution(g, targets, n, ctx.src) : null;
  if (Array.isArray(pick) && pick.length === targets.length && pick.every(v => Number.isInteger(v) && v >= (n >= targets.length ? 1 : 0)) && pick.reduce((a, b) => a + b, 0) === n) return pick;
  return even;
}
const holdsType = (h, ts) => h.bf.some(o => !o.phasedOut && ts.some(t => o.def.types.has(t)));
function oppsFor(g, s) { return s === 'opps' || s === 'all' ? g.livingOpps() : s === 'opp1' ? [g.targetOpp()].filter(Boolean) : s === 'that' ? [g.thatOpp].filter(o => o && !o.dead) : []; }

// "…unless that player pays {1}" / "that player may pay {2}. If the player doesn't, …": a tax an
// opponent may pay to stop the effect. Returns { n } (n null when the amount is unreadable) or null.
const TAX_UNLESS = /unless (?:that player|they|its controller|an opponent|target opponent|that opponent|that spell'?s controller|that creature'?s controller) pays? ((?:\{[^}]+\})+)/i;   // (T5: "that creature's controller", Kazuul: the attacking player, ctx.evt.opp)
const TAX_MAY = /(?:that player|they|that opponent|the player) may pay ((?:\{[^}]+\})+)\. if (?:the player|that player|they|that opponent) (?:doesn'?t|don'?t)/i;
function oppTax(g, e, ctx) {
  const text = (e.text || '') + ' ' + ((e.condition && e.condition.text) || '');
  const m = TAX_UNLESS.exec(text) || TAX_MAY.exec(text);
  if (!m) return null;
  const cost = parseCost(m[1].toUpperCase());
  let n = cost.generic + cost.pips.length;
  if (cost.x) {
    // "Counter target spell unless its controller pays {X}" (Syncopate, Power Sink): the X this spell was cast with.
    if (!/\bx is\b/i.test(text) && ctx.spell && (ctx.x != null || (ctx.src && ctx.src.xPaid != null))) n += cost.x * Math.max(0, ctx.x != null ? ctx.x : ctx.src.xPaid);
    else if (!/x is (this creature'?s|its|~'s) power/i.test(text) || !ctx.src) return { n: null };
    else n += cost.x * Math.max(0, g.chars(ctx.src).power);
  }
  return { n };
}

/**
 * "Counter target spell unless its controller pays {3} / {X} / {1} for each card in your graveyard" (read/counter_spell.js
 * rd.unless): the mana its controller may pay, or null when the counter has no such words. X is the X this spell was cast
 * with; "for each" counts on the counter's controller's side as it resolves.
 */
function counterTax(g, e, ctx) {
  const rd = RD_CS.read(e, ctx.rec ? ctx.rec.a : null, ctx.src && ctx.src.def), u = rd && rd.unless;
  if (!u) return null;
  if (u.act) return { n: 0, act: u };   // T151: a discard / exile instead of mana (Game#oppActs)
  if (u.mana === 'mv') {   // T143: the countered spell's mana value (X included); an ability has none (0)
    const it = (ctx.picked && ctx.picked.get(e) && ctx.picked.get(e)[0]) || (g.table && csEventItem(g.table, ctx));
    return { n: it && it.kind === 'spell' && it.obj ? (it.obj.def.mv || 0) + (it.obj.castX || 0) : 0 };
  }
  let n = u.mana === 'x' ? Math.max(0, ctx.x != null ? ctx.x : (ctx.src && ctx.src.xPaid) || 0) : u.mana === 'power' ? (ctx.src && ctx.src.zone === 'battlefield' ? Math.max(0, g.chars(ctx.src).power) : 0) : u.mana;
  if (u.per) {
    const k = u.per === 'gy_you' ? g.you.graveyard.length : u.per === 'artifacts_you' ? g.bf.filter(o => o.def.types.has('artifact')).length
      : u.per === 'creatures_you' ? g.bf.filter(o => g.isCreature(o)).length
      : u.per === 'domain' ? ['plains', 'island', 'swamp', 'mountain', 'forest'].filter(t => g.bf.some(o => o.def.types.has('land') && F.hasSub(g, o, t))).length : 0;
    n *= k;
  }
  if (u.q) n += (u.qk || 1) * Math.max(0, F.quantity(g, u.q, ctx) || 0);
  if (u.times) n *= u.times;
  return { n };
}

// A single-target op against something only an opponent could own.
const PHANTOM_OPS = new Set(['destroy', 'exile', 'bounce', 'tuck', 'counter_spell', 'fight', 'gain_control', 'tap']);
function isPhantom(e) {
  if (!PHANTOM_OPS.has(e.op)) return false;
  const f = e.target && e.target.object;
  if (e.op === 'counter_spell' || e.op === 'fight' || e.op === 'gain_control') return true;
  if (e.zone_from && e.zone_from !== 'battlefield') return false;
  if (!f) return false;
  return !f.all && !f.or_self && f.controller !== 'you' && (e.target.who === 'any' || e.target.who == null) && f.zone !== 'library' && f.zone !== 'graveyard' && f.zone !== 'hand';
}

// ── targets ───────────────────────────────────────────────────────────────────
// At a table a spell or ability chooses its targets as it goes on the stack (`announce`),
// and uses those — whichever are still legal — when it resolves. If every target has become
// illegal it does nothing at all (`fizzles`). In a goldfish there is no stack and targets are
// picked on the spot.
// The ops whose targets are chosen as the spell or ability goes on the stack (announce): each returns before doing anything
// when ctx.announcing, having put its picks in ctx.picked (chosen()).
const ANNOUNCE_OPS = new Set(['backup', 'create_token', 'awaken', 'destroy', 'bounce', 'exile', 'tuck', 'damage', 'pump', 'grant_keyword', 'put_counter', 'remove_counter', 'counter_spell',
  'fight', 'gain_control', 'tap', 'phase_out', 'modular', 'mentor', 'goad', 'skip_step', 'extra_turn', 'become_monarch', 'take_initiative', 'lose_game']);
// …and the ops announced only when the effect names a target of its own (isTargeted): their other forms act on resolution.
const ANNOUNCE_TARGETED = new Set(['return_from_gy', 'reanimate', 'untap', 'restriction', 'attach', 'set_pt', 'change_type', 'prevent_damage', 'copy_permanent', 'clone', 'choose', 'copy_spell', 'roll_die', 'regenerate', 'sacrifice_forced']);
/**
 * A play-from-exile permission that lasts "this turn" / "until end of turn" (playableUntil = this player's turnSeq) ends
 * with the turn it was given in — on another player's turn too, not at this player's next end step: Game#exilePlayable
 * also reads the table turn (o.playTurn). Longer permissions carry none.
 */
function playTurn(g, o) { o.playTurn = o.playableUntil === g.turnSeq && g.table ? g.table.turnId() : null; }
/** The "If you control a commander as you cast this spell, you may choose both instead" branch after the modes (read/modal.js). */
function moreModesOf(br) { return RMODAL.moreBranch(br); }
/**
 * The modes of a modal effect that can be chosen now: every targeted effect of the mode has a legal target
 * (Game#targetsAvailable), and a mode "that hasn't been chosen [this turn]" has not been (rd.unchosen). Null when the
 * question does not apply: the modes were fixed as it was cast (spree, entwine), the "choice" is not a modal one, or the
 * game cannot tell. A spell with no legal mode keeps them all (it should not have been castable; nothing is taken away here).
 */
function legalModes(g, e, ctx) {
  if (!g.targetsAvailable || !e.modes || !e.modes.options || !ctx || !ctx.src) return null;
  if (ctx.src.entwined || (ctx.src.spreePicks && e.rd && (e.rd.cost === 'spree' || e.rd.cost === 'tiered'))) return null;
  RMODAL.readModal(e, ctx.abilityText || (ctx.ability && ctx.ability.text) || '', ctx.src.def);
  const used = chosenBefore(g, e, ctx);
  const legal = e.modes.options.map((_, i) => i).filter(i => !used.has(i) && (RMODAL.legal(e, i) === true || g.targetsAvailable(e.modes.options[i], ctx.src, { notSelf: RMODAL.another(e, i), words: e.modes.options[i].filter(x => x && x.target && x.target.n_targets).length === 1 ? RMODAL.wordsOf(e, i) : '' })));     // words: the mode's sentence, for its one targeted effect when the data kept no text on it
  if (!legal.length && ctx.spell) return null;
  return legal;
}
/**
 * "Choose one that hasn't been chosen [this turn]" (rd.unchosen): the modes this object has had chosen for this ability
 * (while it stays the same object, 400.7), this turn only for 'turn'. Kept on the source in a Map keyed by the effect.
 */
function chosenBefore(g, e, ctx) {
  const un = e.rd && e.rd.unchosen, src = ctx && ctx.src;
  if (!un || !src) return new Set();
  const m = src.modesChosen && src.modesChosen.get(e);
  const turn = g.table ? g.table.turnId() : g.turnKey, entry = src.bfEntries || 0;
  if (!m || m.entry !== entry || (un === 'turn' && m.turn !== turn)) return new Set();
  return m.set;
}
function noteChosen(g, e, ctx, picks) {
  const un = e.rd && e.rd.unchosen, src = ctx && ctx.src;
  if (!un || !src || !picks.length) return;
  const turn = g.table ? g.table.turnId() : g.turnKey, entry = src.bfEntries || 0;
  src.modesChosen = src.modesChosen || new Map();
  let m = src.modesChosen.get(e);
  if (!m || m.entry !== entry || (un === 'turn' && m.turn !== turn)) src.modesChosen.set(e, m = { entry, turn, set: new Set() });
  for (const i of picks) m.set.add(i);
}
/**
 * How many modes may be chosen (read/modal.js): min / max from the words, widened by "If …, [you may] choose both /
 * any number instead" when that holds as it is cast (rd.more), fixed by escalate (1 + the number of times its cost was paid).
 */
function modeCount(g, e, ctx) {
  const rd = e.rd || {}, n = e.modes.options.length;
  let min = rd.min != null ? rd.min : Math.max(1, e.modes.choose || 1), max = rd.max != null ? rd.max : Math.max(1, e.modes.choose || 1), free = false;
  if (rd.more) {
    const m = rd.more;
    const holds = m.control ? (m.control === 'commander' ? F.controlsCommander(g) : g.bf.some(o => F.hasSub(g, o, m.control) || o.def.types.has(m.control))) : F.condition(g, { text: m.cond }, ctx) === true;
    if (holds) { max = Math.min(n, m.max); if (m.may) free = true; else min = Math.min(max, m.min); }
  }
  if (rd.cost === 'escalate' && ctx && ctx.src && ctx.spell) { const k = 1 + (ctx.src.escalated || 0); min = max = Math.min(n, k); }
  // "Each mode must target a different player": no more modes than players who can be targeted (each mode one of its own)
  if (rd.diffPlayer) { const ps = diffPlayers(g, e, ctx).length; max = Math.min(max, ps); if (min > max) min = max; }
  if (rd.may) min = 0;   // "you may choose two": none, or the count (pickModes fills one alone up to it)
  return { min: Math.min(min, max), max, free };
}
/** "Each mode must target a different player" (rd.diffPlayer): the players its modes can target (opponents only when every mode targets an opponent). */
function diffPlayers(g, e, ctx) {
  const opps = (g.livingOpps ? g.livingOpps() : []).filter(o => !o.game || !o.game.playerHexproof || !o.game.playerHexproof(g));
  const oppOnly = e.modes.options.every(o => o.some(x => x && x.target && x.target.who === 'target_opponent') && !o.some(x => x && x.target && x.target.who === 'target_player'));
  return opps.map(o => ({ opp: o })).concat(oppOnly || (g.playerShroud && g.playerShroud()) ? [] : [{ self: true }]);
}
/**
 * The modes chosen for a modal effect, as it is put on the stack (700.2a, 601.2b, 603.3c): who chooses (you, an opponent,
 * at random), how many (modeCount), which can be (legalModes), the same one again only where the card says so (700.2d).
 * Returns the picks in printed order (the modes are followed in the order written, 700.2: they resolve in that order).
 */
function pickModes(g, e, ctx) {
  const rd = e.rd || {};
  const fixed = entwinedModes(e, ctx);
  if (fixed) return fixed;
  if ((rd.cost === 'spree' || rd.cost === 'tiered') && ctx && ctx.src && ctx.src.spreePicks) return ctx.src.spreePicks.slice().sort((x, y) => x - y);
  const legal0 = legalModes(g, e, ctx);
  const all = e.modes.options.map((_, i) => i);
  const legal = legal0 || all;
  // T20: "You may A. If you don't, B" (read/modal.js mayElse): one yes / no of the controller's, as it resolves
  // T184: punisher, chooser 'target' (read/modal.js): the targeted opponent decides; no legal opponent, no choice: B
  if (rd.mayElse && rd.chooser === 'target') {
    const tp = [].concat(...e.modes.options.map(o => [].concat(o))).map(x => ctx && ctx.tpPick && ctx.tpPick.get(x)).find(p => p && p.opp);
    const ch = tp && !tp.opp.dead && tp.opp.game && !tp.opp.game.eliminated && playerLegal(g, tp, ctx.src) ? tp.opp.game : null;
    const n = F.quantity(g, [].concat(e.modes.options[0])[0].n, ctx, 1) || 1;
    const yes = !!(ch && ch.pilot.letOppDraw && ch.pilot.letOppDraw(ch, seatOfGame(ch, g), n, ctx));
    g.note(`    ${ch ? ch.name : 'no opponent'} ${yes ? 'lets' : 'does not let'} ${g.name} ${rd.mayWords.replace(/^have you /, '')}`);
    return [yes ? 0 : 1];
  }
  if (rd.mayElse) { const yes = g.pilot.chooseMay ? g.pilot.chooseMay(g, ctx, rd.mayWords) !== false : true; g.note(`    ${yes ? 'does' : 'does not'}: ${rd.mayWords}`); const f0 = [].concat(e.modes.options[0])[0]; if (yes && f0 && ctx) { ctx.mayAsked = f0; ctx.mayAskedRd = f0.rd || null; ctx.mayYesFor = f0; ctx.mayYesSeat = g; } return [yes ? 0 : 1]; }
  const cnt = modeCount(g, e, ctx);
  if (!legal.length) { g.note(`    ${ctx.src && ctx.src.def ? ctx.src.def.name : 'it'}: no mode has a legal target`); return []; }
  const max = rd.repeat ? cnt.max : Math.min(cnt.max, legal.length), min = Math.min(cnt.min, max);
  let picks;
  if (rd.paw) {
    // Seasons: modes paid with pawprints, up to the budget, the same mode again allowed: one pick at a time while it lasts
    picks = []; let left = rd.budget;
    for (let k = 0; k < 20 && left > 0; k++) {
      const can = legal.filter(i => rd.paw[i] <= left);
      if (!can.length) break;
      const sub = Object.assign({}, e, { modes: Object.assign({}, e.modes, { legal: can, min: 0, max: 1, choose: 1, repeat: false, free: false, against: false, upTo: true }) });
      const i = Number([].concat(g.pilot.chooseModes(g, sub, ctx) || [])[0]);
      if (!can.includes(i)) break;
      picks.push(i); left -= rd.paw[i];
    }
  } else if (rd.chooser === 'random') {
    const rng = (g.table && g.table.rng) || g.rng || Math.random;
    const pool = legal.slice(); picks = [];
    while (picks.length < max && pool.length) picks.push(rd.repeat ? pool[Math.floor(rng() * pool.length)] : pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  } else {
    // "An opponent chooses one": the controller names an opponent, who chooses (the AI: the opponent most hurt by the spell
    // is not the point; the first living one in turn order); the chooser's seat is asked, values from the controller's side
    let who = g, against = false;
    if (rd.chooser === 'opponent') { const o = (g.livingOpps ? g.livingOpps() : [])[0]; if (o && o.game) { who = o.game; against = true; ctx.modeChooser = o; } }
    const sub = Object.assign({}, e, { modes: Object.assign({}, e.modes, { legal, min, max, choose: max, repeat: !!rd.repeat, free: cnt.free, against, chooser: against ? who : null, upTo: min < max }) });
    const raw = against ? who.pilot.chooseModes(g, sub, Object.assign(Object.create(ctx), { modesFor: who })) : g.pilot.chooseModes(g, sub, ctx);
    picks = [].concat(raw || []).map(Number).filter(i => legal.includes(i));
    if (!rd.repeat) picks = [...new Set(picks)];
    picks = picks.slice(0, max);
    for (const i of legal) if (picks.length < min && (rd.repeat || !picks.includes(i))) picks.push(i);
  }
  // "you may choose two": one alone is not a legal choice: fill it up to the count
  if (rd.may && picks.length && picks.length < cnt.max) for (const i of legal) if (picks.length < cnt.max && !picks.includes(i)) picks.push(i);
  picks.sort((x, y) => x - y);
  noteChosen(g, e, ctx, picks);
  return picks;
}
/** The effect lists of the chosen modes: a mode chosen again (700.2d) is its own copy, with targets of its own. */
function modeLists(e, picks) {
  const seen = new Set();
  return picks.map(i => {
    const o = e.modes.options[i] || [];
    if (!seen.has(i)) { seen.add(i); return o; }
    return o.map(x => { const c = Object.assign({}, x); if (x.rd) c.rd = x.rd; return c; });
  });
}
const extraSubsOf = (g, o) => (F.extraSubs ? F.extraSubs(g, o) : []);
/** A legal target for modular's "target artifact creature" (hexproof/shroud/protection of another player's aside). */
function modularTarget(g, o) {
  const h = (o && o.home) || g;
  return !!o && o.zone === 'battlefield' && h.isCreature(o) && F.matches(h, { types: ['artifact'] }, o, null) && legalTarget(g, o);
}
/** Mentor's "target attacking creature with lesser power": lesser than the mentor's power now (last known if it left). */
function mentorTargets(g, src) {
  const pw = src.zone === 'battlefield' ? g.chars(src).power : src.lastPower;
  if (pw == null) return [];
  return g.bf.concat(g.foreignBf()).filter(o => o !== src && o.zone === 'battlefield' && o.attacking && (o.home || g).isCreature(o) && (o.home || g).chars(o).power < pw && legalTarget(g, o));
}
function RC_READ(e, ctx) { try { return require('./read/cost').read(e, (ctx.rec && ctx.rec.a) || { kind: ctx.trigger ? 'triggered' : ctx.activated ? 'activated' : 'spell', text: ctx.abilityText || '' }, ctx.src && ctx.src.def); } catch (_) { return null; } }
/** P54k: does hexproof stop seat `g` targeting `o` (Table#hexOk: Nowhere to Run, Glaring Spotlight lift it)? */
/** 506.4: o is no longer an attacking or blocking creature (its combat's attackers, plan and blocks forget it). */
function removeFromCombat(g, o) {
  const T = g.table, ag = (T && T.fights && T.fights.ag) || (T && T.active) || g, c = ag && ag.combat;
  if (o.attacking) {
    o.attacking = false;
    if (c) { c.attackers = (c.attackers || []).filter(x => x !== o); if (c.blockMap) c.blockMap.delete(o); }
    if (ag.attackPlan) ag.attackPlan.delete(o); if (ag.walkerPlan) ag.walkerPlan.delete(o);
  }
  if (o.blocking) {
    o.blocking = false;
    if (c && c.blockMap) for (const [, b] of c.blockMap) if (b && b.blockers && b.blockers.includes(o)) b.blockers = b.blockers.filter(x => x !== o);   // the attacker stays blocked (509.1h)
  }
  (o.home || g).dirty(); if (ag && ag !== (o.home || g)) ag.dirty(); if (T) T.crossDirty = true;
  g.note(`    ${o.def.name} is removed from combat`);
}
function hexBars(g, o) { return (o.home || g).hasKw(o, 'hexproof') && !(g.table && g.table.hexOk(g, o)); }
function legalTarget(g, x, ctx) {
  if (x && x.kind) return !!g.table && g.table.stack.indexOf(x) >= 0;                // a spell on the stack
  if (ctx && ctx.pickMoves && ctx.pickMoves.has(x) && (x.moves || 0) !== ctx.pickMoves.get(x)) return false;                            // it changed zones since it was chosen (400.7)
  if (x && PICK_ZONE.has(x) && x.zone !== 'battlefield') return x.zone === PICK_ZONE.get(x);   // a card in a graveyard: still there
  if (!x || x.zone !== 'battlefield') return false;
  if (ctx && hexFromBlocks(g, x, ctx.src)) return false;
  if (ctx && cardTgtBlocks(g, x, ctx.src)) return false;                           // P44d: "can't be the target of …" printed on it
  // Protection from a quality (702.16b): no spell with that quality, and no ability from a source with it, can target it —
  // anyone's. A protection whose quality is not known stays the old rule (no opponent can target it).
  const TB = require('./table'), xh = x.home || g;
  if (ctx && ctx.src && TB.protectedFrom(xh, x, ctx.src)) return false;
  if (xh.hasKw(x, 'shroud')) return false;   // P55e (702.18a): shroud is no spell's or ability's target, its controller's either
  return !(g.isForeign(x) && ((g.hasKw(x, 'hexproof') && !(g.table && g.table.hexOk(g, x))) || g.hasKw(x, 'shroud') || (g.hasKw(x, 'protection') && !TB.protTexts(xh, x).length)));
}
/**
 * Hexproof from <quality> (702.11d): `x` can't be the target of spells or abilities with that quality controlled by its
 * controller's opponents. `src` = the spell or the ability's source (its colours now; last known when it left).
 */
function hexFromBlocks(g, x, src) {
  if (!x || !src || !src.def || x.zone !== 'battlefield') return false;
  const xh = x.home || g, sh = src.home || (src.zone === 'gone' ? null : g);
  if (!sh || xh === sh) return false;
  const from = hexFromOf(xh, x);
  if (!from.length) return false;
  const cols = src.def.colors || [];
  // 'abilities' ("hexproof from activated and triggered abilities"): the source is not a spell on the stack
  const hit = c => (Array.isArray(c) ? c.some(hit) : c === 'abilities' ? src.zone !== 'stack' : c === 'mono' ? cols.length === 1 : c === 'multi' ? cols.length > 1 : c === 'own' ? (x.def.colors || []).some(k => cols.includes(k)) : c.length > 1 ? !!(src.def.types && src.def.types.has(c)) : cols.includes(c));
  return from.some(hit);
}
/**
 * P44d: "This creature can't be the target of nongreen spells or abilities from nongreen sources / of blue or black spells /
 * of abilities your opponents control / of spells unless it attacked or blocked this turn" (read/restriction.js tgtCard:
 * rd.tgt, fields only). `src` = the spell (on the stack) or the ability's source; its controller is `g`.
 */
function cardTgtBlocks(g, x, src) {
  // T36: "<creatures / permanents> you control can't be the targets of blue or black spells this turn" (Table#tgtTurnRules)
  if (x && src && src.def && src.zone === 'stack' && x.zone === 'battlefield') { const xh0 = x.home || g, T = xh0.table, cols = src.def.colors || [];
    if (T && T.tgtTurnRules && T.tgtTurnRules.some(r => r.key === T.turnId() && r.by === xh0 && (!r.opps || g !== xh0) && (!r.types || r.types.some(t => (t === 'creature' ? xh0.isCreature(x) : x.def.types.has(t)))) && r.colours.some(c => cols.includes(c)))) return true; }
  if (!x || !src || !src.def || x.zone !== 'battlefield' || x.neutered || !(x.def.restrictions || []).length) return false;
  const RS = require('./read/restriction'), xh = x.home || g, spell = src.zone === 'stack';
  for (const r of x.def.restrictions) {
    if (r.kind !== 'cant_be_targeted') continue;
    const rd = RS.cardRead(r, x.def), t = rd && !rd.unread && rd.tgt;
    if (!t) continue;
    if (spell ? !t.spells : !t.abilities) continue;
    if (t.opps && xh === g) continue;
    const cols = src.def.colors || [];
    if (t.colours && !t.colours.some(c => cols.includes(c))) continue;
    if (t.nonColour && cols.includes(t.nonColour)) continue;
    if (t.type && !(src.def.types && src.def.types.has(t.type))) continue;
    if (t.sub && !(src.def.subLc || []).includes(t.sub)) continue;   // T129: "Aura spells"
    if (t.when) { const T = xh._rulesT ? xh._rulesT() : null; if (T && !T.ruleOn(t, x, xh, null)) continue; }
    return true;
  }
  return false;
}
/** The colours a permanent has hexproof from: its mods (Skrelv) and printed "Hexproof from <colour>" lines. */
function hexFromOf(h, x) {
  const out = [];
  for (const m of x.mods || []) if (m.hexFrom) out.push(m.hexFrom);
  for (const c of (h.chars ? h.chars(x).hexFrom : null) || []) out.push(c);          // a static grant (read/grant_keyword.js)
  if (!x.neutered) for (const q of require('./read/keyword').hexFrom(x.def)) out.push(q);   // printed "hexproof from <qualities>" (P38b: read/keyword.js)
  return out;
}
/**
 * A delayed triggered ability made by this effect (Game#queueDelayed): `fn` runs as that trigger resolves. `when`: 'end' (the
 * next end step, whoever's turn it is), 'yourEnd' (this player's own next end step, T80), 'upkeep' (the next upkeep),
 * 'yourUpkeep' (this player's own next upkeep), 'combat' (end of this combat).
 */
function later(g, ctx, when, fn) {
  const src = (ctx && ctx.src) || null, text = when === 'combat' ? 'At end of combat' : when === 'upkeep' ? 'At the beginning of the next upkeep' : when === 'yourUpkeep' ? 'At the beginning of your next upkeep' : when === 'yourEnd' ? 'At the beginning of your next end step' : 'At the beginning of the next end step';
  const f = g.delayed(fn, src, text);
  // "at end of combat": this combat's, whoever is attacking (a blocker's trigger is the defending player's; the combat is the active player's)
  const cg = g.combat ? g : (g.table && g.table.active && g.table.active.combat ? g.table.active : null);
  if (when === 'combat') (cg ? cg.afterCombat : ((g.table && g.table.active) || g).endStep).push(f);
  else if (when === 'upkeep') (g.table ? g.table.nextUpkeep : (g.atUpkeep = g.atUpkeep || [])).push(f);
  else if (when === 'yourUpkeep') (g.atUpkeep = g.atUpkeep || []).push(f);                 // "your next upkeep": this player's own (Game upkeep)
  else if (when === 'yourEnd') g.endStep.push(f);                                           // T80: "your next end step": this player's own, not the turn's (made on another player's turn it waits for yours)
  else ((g.table && g.table.active) || g).endStep.push(f);
}
/** What a delayed trigger keeps of the effect that made it (the cards it exiled, what it made, X …): not its targets or flow. */
// "When you do" / "when they do" / "when that player does": a reflexive trigger (603.12), not "if you do".
const RL = require('./read/gain_life');   // P14: life wordings read once (e.rd)
const RB = require('./read/branch');   // P7: conditions read once (cond.rd): "otherwise", "instead", "if you do", reflexive "when you do"
const RSF = require('./read/sacrifice_forced');   // P16: who sacrifices what, when (e.rd)
const NOT_CARRIED = new Set(['mayYesFor', 'mayYesSeat', 'mayPre', 'tpNow', 'picked', 'announced', 'announcing', 'next', 'prevDid', 'skipNext', 'aimed', 'aim', 'want', 'trigger', 'abilityText', 'evt', 'src', 'mayPay', 'resolveCount', 'replaceNext', 'lastCond', 'spell', 'phantom', 'tpPick', 'tpLast', 'tpFollow', 'anyPick', 'triggerRec']);
/** RF3: an effect (not a branch) whose own condition is a reflexive "when you do" (603.12). */
/** T10: is a 'kwact' choice followed by "When you do" (a reflexive trigger)? The data sometimes keeps only "you may forage". */
const kwactWhen = (ka, ctx) => !!(ka.when || new RegExp('\\b' + ka.words + '\\. when you do\\b', 'i').test(String((ctx && ctx.abilityText) || '')));
const reflexLeaf = e => !!(e && e.op !== 'branch' && (e.rdReflex || (e.condition && (RB.isReflexive(e.condition) || !!RB.reflexPay(e.condition)))));   // (rdReflex: RB.reflexSplit, no condition in the data)
/** RF3: "you may pay {2}. When you do" (RB.reflexPay) as an effect's or a branch's condition. */
const reflexPayOf = e => RB.reflexPayEff(e);
function carryOf(ctx) { const c = {}; for (const k of Object.keys(ctx || {})) if (!NOT_CARRIED.has(k)) c[k] = ctx[k]; return c; }
const PICK_ZONE = new WeakMap();     // a card chosen in a graveyard (or another zone): legal while it is still there
// 400.7: an object that changes zones is a new object. A target remembers how many zone changes it had been through when it
// was chosen (ctx.pickMoves); one that has left (and maybe come back: blinked in response) since is not that target any more.
function notePick(x, ctx) { if (!x || x.kind || !x.zone) return; if (x.zone !== 'battlefield') PICK_ZONE.set(x, x.zone); if (ctx) (ctx.pickMoves = ctx.pickMoves || new Map()).set(x, x.moves || 0); }
/**
 * What a copy of this permanent copies (707.2): its copiable values. A permanent that entered as a copy (a clone) is what
 * it copies, exceptions included (707.3); one an Aura turned into a 1/1 with no abilities (blank.js) is still its own
 * card to a copy effect (those effects are not copied). Otherwise as before: the card's own face.
 */
function copiableOf(o) {
  if (o.blank && o.blank.def0) return copyFace(o.blank.def0);
  if (o.frontDef && !o.def.isBack && o.cloneOf) return copyFace(LAY.own(o));
  if (o.isToken) return copyFace(LAY.own(o));
  if (o.def.isBack || o.flipped) return copyFace(LAY.own(o));          // 712.9 / 710: a transformed or flipped permanent: the face that's up (P25b)
  return copyFace(o.frontDef || LAY.own(o));
}
function enchantsPlayerDef(d) { const en = d && d.isAura !== false ? require('./read/keyword').enchantOf(d) : null; return !!(en && en.player); }
function enchantsOppDef(d) { const en = require('./read/keyword').enchantOf(d); return !!(en && en.opp); }
/**
 * T162: the flagbearer rule (Standard Bearer; read/restriction.js form 'flagbearer'): while a player chooses the targets of a
 * spell or ability they control, they must choose at least one Flagbearer on the battlefield if able, when an opponent controls
 * a permanent with that rule. flagRuleOn(g): is `g` under it now? isFlag(o): is the permanent a Flagbearer?
 */
function defFlagRule(d) {
  if (!d) return false; if (d._flagRule !== undefined) return d._flagRule;
  let on = false;
  for (const r of d.statics || []) for (const x of ((r && (r.a || r).effects) || [])) if (x && x.op === 'restriction') { const rd = x.rd || RS.read(x, r.a || r, d, 'static'); if (rd && rd.form === 'flagbearer' && !rd.unread) on = true; }
  Object.defineProperty(d, '_flagRule', { value: on, writable: true, configurable: true, enumerable: false });
  return on;
}
function flagRuleOn(g) {
  const T = g && g.table; if (!T) return false;
  return T.games.some(s => s !== g && !s.eliminated && s.bf.some(o => !o.neutered && !o.faceDown && defFlagRule(o.def)));
}
function isFlag(o, g) { return !!(o && o.def && o.zone === 'battlefield' && F.hasSub(o.home || g, o, 'flagbearer')); }
function flagsNow(g) { return (g.table ? g.table.games.filter(h => !h.eliminated).flatMap(h => h.bf) : g.bf).filter(isFlag); }
function chosen(g, e, ctx, compute) {
  if (ctx.announcing) {
    let p = null, p0 = null;
    // T162: under the flagbearer rule, chosen first with every permanent but the Flagbearers hidden (as hexproof and shroud: no
    // legal target); a choice with a Flagbearer in it stands. Else the choice is made as usual (the person's first answer
    // stands: not asked twice), and a target list with no Flagbearer in it, while a Flagbearer fits the target's own words and
    // is a legal target, gets one in place of its last (an AI chooser that only looks at its own creatures: a pump)
    const flagOn = !!(ctx.src && isTargeted(e) && flagRuleOn(g) && flagsNow(g).length);
    if (flagOn) {
      const hide = (g.table ? g.table.games : [g]).flatMap(h => h.bf).filter(x => !isFlag(x, g));
      for (const x of hide) x._hexHide = true;
      try { p0 = compute(); } finally { for (const x of hide) delete x._hexHide; }
      if (p0 && p0.some(x => isFlag(x, g))) { p = p0; g.note(`    must target a Flagbearer: ${p.filter(x => isFlag(x, g)).map(x => x.def.name).join(', ')}`); }
    }
    if (!p) p = flagOn && g.isHuman && p0 && p0.length ? p0 : compute();
    if (flagOn && p && p.length && !p.some(x => isFlag(x, g))) {
      const f = (e.target && e.target.object) || {};
      const fl = flagsNow(g).filter(o => !p.includes(o) && legalTarget(g, o, ctx) && (!f.controller || (f.controller === 'you' ? !g.isForeign(o) : f.controller === 'opp' ? g.isForeign(o) : true))
        && F.matches(o.home || g, Object.assign({}, f, { controller: null, all: null }), o, ctx.src));
      if (fl.length) {
        let k = null;
        if (g.isHuman && g.pilot.chooseEnemyTargets) k = ([].concat(g.pilot.chooseEnemyTargets(g, fl, 1, 'must target a Flagbearer', () => fl) || [])).find(o => fl.includes(o)) || null;
        if (!k) k = fl.slice().sort((x, y) => (g.isForeign(y) ? 1 : 0) - (g.isForeign(x) ? 1 : 0))[0];
        p = p.slice(); p[p.length - 1] = k; if (ctx.aimed) ctx.aimed = p.slice();
        g.note(`    must target a Flagbearer: ${k.def.name}`);
      }
    }
    // Hexproof from <colour> (702.11d): a permanent it protects is no legal choice for this spell or ability. Chosen again with
    // every such permanent hidden as hexproof for the choice (Game#hasKw reads _hexHide), so the chooser picks a legal one.
    // (P44d: and a permanent whose printed "can't be the target of …" stops this one: cardTgtBlocks)
    const tb = x => hexFromBlocks(g, x, ctx.src) || cardTgtBlocks(g, x, ctx.src);
    if (p && p.length && ctx.src && p.some(x => x && !x.kind && tb(x))) {
      const hide = (g.table ? g.table.games : [g]).flatMap(h => h.bf).filter(tb);
      for (const x of hide) x._hexHide = true;
      try { p = compute(); } finally { for (const x of hide) delete x._hexHide; }
      const out = (p || []).filter(x => !(x && !x.kind && tb(x)));
      for (const x of (p || []).filter(x => x && !x.kind && tb(x))) g.note(`    ${x.def.name} can't be the target of ${ctx.src.def.name}`);
      p = out;
    }
    if (p && p.length) { ctx.picked.set(e, p); for (const x of p) notePick(x, ctx); } return []; }
  if (ctx.picked && ctx.announced && ctx.announced.has(e)) return (ctx.picked.get(e) || []).filter(x => legalTarget(g, x, ctx));
  return compute();
}
/** Targets chosen outside an effect list (an Aura spell's): recorded as announced picks under `key`. */
function pin(g, ctx, key, objs) {
  ctx.picked = ctx.picked || new Map(); ctx.announced = ctx.announced || new Set();
  ctx.picked.set(key, objs); ctx.announced.add(key);
  for (const x of objs) notePick(x, ctx);
}
/** Entwine paid (702.42a): every mode of the spell's modal effect is chosen. */
function entwinedModes(e, ctx) {
  return ctx && ctx.spell && ctx.src && ctx.src.entwined && e.modes && e.modes.options ? e.modes.options.map((_, i) => i) : null;
}
/**
 * A copy's targets (707.10c): the same as the original's (`ic`), unless the words let its controller choose new ones
 * (`newT` 'may': any, all or none of them changed, each new one legal; the AI changes them when another target suits it
 * better, the person is asked: pilot.chooseNewTargets) or make it ('forced': "each copy targets a different one").
 * Writes the picks into `cctx`.
 */
function copyTargets(g, item, cctx, effs, newT, spread, isCounter) {
  const ic = item.ctx || {};
  cctx.picked = new Map(ic.picked || []); cctx.announced = new Set(ic.announced || []);
  if (ic.tpPick) cctx.tpPick = new Map(ic.tpPick);
  if (ic.anyPick) cctx.anyPick = new Map(ic.anyPick);
  if (ic.pickMoves) cctx.pickMoves = new Map(ic.pickMoves);
  // T26: a copy another player controls (Chain of Smog's target copying it, Hive Mind) keeps the same target players, seen
  // from its new controller: the player picks are relative to the seat ({ self } / { opp })
  if (item.g && item.g !== g && g.table) {
    const seen = p => { if (!p || typeof p !== 'object' || p.obj) return p; const who = p.self ? item.g : p.opp && p.opp.game; if (!who) return p; return Object.assign({}, p, who === g ? { self: true, opp: undefined } : { self: undefined, opp: g.opps.find(q => q.game === who) || p.opp }); };
    for (const m of [cctx.tpPick, cctx.anyPick]) if (m) for (const [k, p] of m) m.set(k, seen(p));
    if (ic.tpLast) cctx.tpLast = seen(ic.tpLast);
  } else if (ic.tpLast) cctx.tpLast = ic.tpLast;
  if (newT === 'keep' || !g.table) return;
  const change = newT === 'forced' || !g.pilot.chooseNewTargets || g.pilot.chooseNewTargets(g, item, cctx.src, cctx);
  if (!change) return;
  const fresh = Object.assign({}, cctx, { picked: new Map(), announced: new Set(), tpPick: null, tpLast: undefined, anyPick: null, pickMoves: null, aim: null, told: null });
  // a copy of a counterspell: the spell it counters is chosen again (AI: one not yet aimed at first)
  if (isCounter && ic.aim && ic.aim.kind === 'spell') {
    const T = g.table, cands = T.stack.filter(it => it.kind === 'spell' && it !== item && it.obj && it.obj.zone === 'stack' && it.obj !== cctx.src);
    const freshC = cands.filter(it => !spread.has(it));
    const pool = g.pilot.chooseStackSpell && g.pilot.chooseStackSpell.length >= 3 ? cands : (freshC.length ? freshC : cands);
    const pick = pool.length && g.pilot.chooseStackSpell ? g.pilot.chooseStackSpell(g, pool, cctx.src) : null;
    fresh.aim = pick && cands.includes(pick) ? pick : ic.aim;
  }
  const sp0 = g.spreadTargets; g.spreadTargets = spread; g.wantTarget = fresh.want;
  try { announce(g, effs, fresh); } finally { g.wantTarget = null; g.spreadTargets = sp0; }
  for (const [k, xs] of fresh.picked) if (xs && xs.length) { cctx.picked.set(k, xs); cctx.announced.add(k); for (const x of xs) notePick(x, cctx); }
  for (const k of fresh.announced) cctx.announced.add(k);
  for (const [k, p] of fresh.tpPick || []) if (p) (cctx.tpPick = cctx.tpPick || new Map()).set(k, p);
  for (const [k, p] of fresh.anyPick || []) if (p) (cctx.anyPick = cctx.anyPick || new Map()).set(k, p);
  if (fresh.aim) cctx.aim = fresh.aim;
}
/**
 * T72: `g` gains control of the spell `it` on the stack (Commandeer, Aethersnatch, Invert Polarity). The spell resolves as
 * g's: "you" in its text is g, a permanent spell enters under g's control (608.3a). The card is still its owner's: it sits as
 * a stand-in in g's hands (Game#borrow's way: obj.stolen, Game#move sends the card to its owner's zones when the stand-in
 * leaves the stack for anywhere but the battlefield, and when the permanent leaves later). The player targets are seen from
 * g ({ self } / { opp }); newT 'may': g may choose new targets for it (copyTargets, pilot.chooseNewTargets). A copy of a
 * spell (no card) is not modelled: a gap.
 */
function stealSpell(g, it, newT) {
  const from = it.g, card = it.obj;
  if (it.copy || !card || card.isCopy) { g.skip(card ? card.def.name : '(kernel)', 'gain control of a copy of a spell: not modelled'); return false; }
  const effs = it.effs || (card.def.statics || []).flatMap(r => r.a.effects || []);
  const isCounter = effs.some(x => x && x.op === 'counter_spell');
  const c2 = Object.assign({}, it.ctx || {});
  const fake = Object.assign({}, it, { ctx: it.ctx || {} });
  c2.stealing = true;
  if (from === g) { copyTargets(g, fake, c2, effs, newT === 'may' ? 'may' : 'keep', new Set(), isCounter); c2.src = card; it.ctx = c2; it.resolve = () => g._resolveSpell(card, it.info || {}, c2); return true; }
  // the card: the owner's own card back in its owner's hands, else a stand-in on g's side
  let obj;
  const owner = card.stolen ? card.stolen.from : from, real = card.stolen ? card.stolen.card : card;
  if (card.stolen) { card.stolen = null; card.zone = 'gone'; }
  if (owner === g) { obj = real; real.zone = 'stack'; }
  else {
    real.zone = 'limbo';
    obj = g.newObj(real.frontDef || real.def, 'stack'); obj.def = card.def; obj.stolen = { from: owner, card: real, held: false };
    for (const k of ['kicked', 'bargained', 'xPaid', 'castX', 'paidX', 'entwined', 'spentAs', 'manaSpent', 'castMode', 'spreePicks', 'striveTargets', 'gift', 'giftTo', 'castFrom', 'frontDef', 'modePicks']) if (card[k] !== undefined) obj[k] = card[k];
  }
  c2.src = obj; c2.stealing = true;
  copyTargets(g, fake, c2, effs, newT === 'may' ? 'may' : 'keep', new Set(), isCounter);
  it.g = g; it.obj = obj; it.ctx = c2; it.label = obj.def.name;
  it.resolve = () => g._resolveSpell(obj, it.info || {}, c2);
  g.note(`    ${g.name} gains control of ${obj.def.name} (${from.name}'s spell)`);
  if (g.table) g.table.epoch++;
  return true;
}
/**
 * Copies of a spell on the stack (707.10): each a copy of the spell as it is (or last was) on the stack — modes, X, kicked
 * and the costs paid are copied — put on the stack under `g`'s control, not cast (no "whenever you cast" trigger, no storm
 * count; "cast or copy" ones do hear it). Its targets: the original's, or new ones (`opts.newTargets`, default 'may':
 * replicate, storm, casualty and nearly every copy say "you may choose new targets"). A copy of a permanent spell
 * resolves into a token (608.3f). Twinning Staff (def.rdTwin, 614): one more copy, whose targets may change.
 * `opts`: { tokenDef, newTargets, except: { notLegendary, colour }, aims (one wanted target per copy: 'forced') }
 */
function copyStackSpell(g, item, n, why, opts) {
  opts = opts || {};
  const T = g.table, orig = item.obj;
  let d = copyFace(orig.def);
  if (!n || n < 1) return false;
  if (RS.noCopyOf(Object.assign({ kind: 'spell' }, item))) { g.note(`    ${orig.def.name} can't be copied: no copy`); return false; }   // T18: "This spell can't be copied"
  if (opts.except && opts.except.colour) d = Object.assign(Object.create(d), { colors: [opts.except.colour] });
  const twin = opts.noTwin ? 0 : g.bf.filter(o => !o.neutered && !o.phasedOut && o.def.rdTwin).length;
  n = Math.min(n + twin, capOf(g, 'spellCopies', MAX_SPELL_COPIES));
  // Loop guard: copies that keep making copies (a chain the rules would let a player stop) end after 300 in a turn.
  if (g._copyTurn !== g.turnKey) { g._copyTurn = g.turnKey; g._copyN = 0; }
  if ((g._copyN += n) > 300) { if (g._copyN - n <= 300) { g.note('    (spell copies: 300 this turn — the chain stops)'); g.skip('(kernel)', 'spell copy chain stopped at 300 a turn'); } return false; }
  const tokenDef = opts.tokenDef || (opts.except && opts.except.notLegendary ? cd => (cd.isLegendary ? Object.assign(Object.create(cd), { isLegendary: false, supertypes: new Set([...(cd.supertypes || [])].filter(x => x !== 'legendary')) }) : cd) : null);
  g.note(`    copy ${d.name} ×${n}${why ? ' (' + why + ')' : ''}`);
  const spread = new Set(item.ctx ? g.aimedBy(item.ctx) : []);
  const isCounter = d.statics.some(r => (r.a.effects || []).some(e => e.op === 'counter_spell'));
  for (let i = 0; i < n && !g.over; i++) {
    const shadow = g.newObj(d, 'gone'); shadow.isCopy = true;
    for (const k of ['kicked', 'bargained', 'xPaid', 'castX', 'paidX', 'entwined', 'spentAs', 'manaSpent', 'castMode', 'spreePicks', 'striveTargets', 'gift', 'giftTo']) shadow[k] = orig[k];
    const ic = item.ctx || {};
    const aim = opts.aims ? opts.aims[i] : null;
    const cctx = { src: shadow, x: ic.x, spell: true, want: aim || ic.want || null, aim: ic.aim || null };
    if (ic.modePicks) cctx.modePicks = new Map(ic.modePicks);
  if (ic.modeLists) cctx.modeLists = new Map(ic.modeLists);   // a copy keeps the modes (707.10), a repeated mode's copy too
    // A copy of an Aura spell: its own target, chosen now (Game#auraCopyTarget); it becomes an Aura token attached to it.
    const auraCopy = d.isPermanent && d.isAura && T && g.auraCopyTarget && !tokenDef;
    if (auraCopy) g.auraCopyTarget(item, shadow, cctx, spread);
    const runIt = auraCopy ? () => { g.auraCopyResolve(shadow, cctx); }
      : d.isPermanent ? () => { g.note(`    the copy of ${d.name} becomes a token`); const t = g.createToken(tokenDef ? tokenDef(d) : d, {}); if (t && opts.gains) copyGains(g, t, opts.gains); }
      : () => { if (fizzles(g, cctx)) { g.note(`    the copy of ${d.name} fizzles (no legal target)`); return; } for (const rec of d.statics) run(g, rec.a.effects, cctx); };
    if (T) {
      if (!d.isPermanent) {
        const newT = aim ? 'forced' : i >= n - twin && twin ? 'may' : (opts.newTargets || 'may');
        copyTargets(g, item, cctx, d.statics.flatMap(rec => rec.a.effects || []), newT, spread, isCounter);
        if (aim && cctx.picked) for (const [k, xs] of cctx.picked) if (xs.length === 1 && !xs[0].kind && xs[0] !== aim && legalTarget(g, aim, cctx)) cctx.picked.set(k, [aim]);   // "each copy targets a different one of those creatures"
        for (const x of g.aimedBy(cctx)) spread.add(x);
        // the copy's own creature targets, as the original's were recorded ("… attached to it": roles.js)
        if (ic.aimed) cctx.aimed = g.aimedBy(cctx).filter(o => o && !isPlayerAim(o));
      }
      g.becameTargets(g.aimedBy(cctx), shadow, cctx);
      T.push({ kind: 'spell', copy: true, g, obj: shadow, info: {}, effs: d.isPermanent ? [] : d.statics.flatMap(rec => rec.a.effects || []), ctx: cctx, aim: cctx.aim, resolve: runIt });
    } else runIt();
    if (!d.isPermanent) g.emit('cast_spell', { obj: shadow, copy: true, from: 'copy', targets: [] });
    // "Whenever you copy an instant spell, …" (Kalamax; read/copy_spell.js rdCopyWatch): a trigger for each copy
    for (const o of g.bf.slice()) for (const rec of o.def.triggers || []) {
      const w = rec.a && rec.a.trigger && rec.a.trigger.rdCopyWatch;
      if (!w || o.neutered || o.phasedOut || (w.instant && !d.types.has('instant')) || (!w.instant && d.isPermanent)) continue;
      g.queue.push({ src: o, rec, evt: { obj: shadow, copy: true, copyWatch: true, controller: 'you' } });
    }
  }
  return true;
}
/**
 * What the copy of a permanent spell gained, kept by the token it becomes (Choreographed Sparks; read/copy_spell.js
 * rd.gains): haste for good, and "At the beginning of the end step, sacrifice this token." The trigger is met as a
 * delayed sacrifice at the next end step, which does nothing once the token has left or lost its abilities.
 */
function copyGains(g, t, gains) {
  if (gains.haste) { g.addMod(t, { kw: 'haste' }); g.note(`    ${t.def.name} gains haste`); }
  if (gains.sacEnd) {
    const at = t.bfEntries || 0;
    later(g, { src: t }, 'end', () => { if (t.zone === 'battlefield' && (t.bfEntries || 0) === at && !t.neutered) (t.home || g).sacrifice(t); });
  }
}
/**
 * T26: an AI offered "that player may copy this spell" (Chain of Smog, Chain of Vapor) copies it only when the copy, its
 * targets chosen again by that player, would aim only at other players and their things, and a target player of a discard
 * has a card to discard (or the chain of copies between two empty-handed players never ends). Returns the copy's targets
 * (the copy keeps them), or null.
 */
function thatCopyWorth(h, it) {
  if (!it || !it.obj || !h.table) return null;
  const effs = (it.obj.def.statics || []).flatMap(r => r.a.effects || []);
  const fresh = { src: it.obj, spell: true, picked: new Map(), announced: new Set(), tpPick: null, anyPick: null };
  const sp0 = h.spreadTargets; h.spreadTargets = new Set(it.ctx ? h.aimedBy(it.ctx) : []);   // (as copyTargets will choose them)
  try { announce(h, effs, fresh); } catch (err) { return null; } finally { h.spreadTargets = sp0; }
  const objs = [...fresh.picked.values()].flat().filter(Boolean), pls = [...(fresh.tpPick || new Map()).values()].filter(Boolean);
  if (!objs.length && !pls.length) return null;
  if (objs.some(o => o.def && !h.isForeign(o)) || pls.some(p => p.self)) return null;
  const discards = effs.some(e => e.op === 'discard');
  return discards && pls.some(p => p.opp && p.opp.game && !p.opp.game.you.hand.length) ? null : fresh;
}
/** Copies of an ability on the stack (707.10): same source, same effects, its targets kept or chosen again (copyTargets). */
function copyStackAbility(g, it, n, newT) {
  const T = g.table;
  if (RS.noCopyOf(it)) { g.note(`    ${it.src ? it.src.def.name + "'s ability" : 'that ability'} can't be copied: no copy`); return false; }   // T18 (Gogo)
  for (let i = 0; i < n; i++) {
    g.note(`    copy ${it.label || (it.src && it.src.def.name)}'s ability`);
    const c2 = Object.assign({}, it.ctx, { picked: null, announced: null, announcing: false, tpPick: null, tpLast: undefined, tpFollow: null, anyPick: null, pickMoves: null });
    copyTargets(g, it, c2, it.effs || [], newT || 'may', new Set(it.ctx ? g.aimedBy(it.ctx) : []), false);
    g.becameTargets(g.aimedBy(c2), null, c2);
    T.push({ kind: 'ability', g, src: it.src, label: (it.label || (it.src && it.src.def.name)) + ' (copy)', effs: it.effs, ctx: c2, copy: true, trigger: it.trigger, resolve: () => { if (fizzles(g, c2)) return; run(g, it.effs, c2); g.sba(); } });
  }
  return true;
}
/** Is this stack item one a copy effect may take (read/copy_spell.js: spells / abilities, kinds, controller, mana value, not cast)? */
function cpFits(rd, it, g) {
  if (!it) return false;
  if (it.kind === 'spell') {
    if (!rd.spells || !it.obj || !it.obj.def) return false;
    const d = it.obj.def;
    if (!rd.spells.some(alt => (!alt.types.length || alt.types.some(t => (t === 'permanent' ? d.isPermanent : d.types.has(t) || (t === 'aura' && d.isAura)))) && !alt.notTypes.some(t => d.types.has(t)) && (!alt.colours.length || alt.colours.some(c => (d.colors || []).includes(c))))) return false;
    if (rd.mv && !cmpMv(d.mv || 0, rd.mv.op, rd.mv.n)) return false;
    if (rd.notCast && !it.copy && !it.obj.isCopy) return false;
  } else if (it.kind === 'ability') {
    const ab = rd.abilities;
    if (!ab || it.manaAbility || !it.src) return false;
    if (it.trigger ? !ab.triggered : !ab.activated) return false;
    if (ab.from && !ab.from.some(t => (t === 'colorless' ? !(it.src.def.colors || []).length : it.src.def.types && it.src.def.types.has(t)))) return false;
  } else return false;
  if (rd.ctl === 'you' && it.g !== g) return false;
  return true;
}
/** Choose the targets of an effect list now, without doing anything. */
/** "Choose target creature card in your graveyard. If that card's mana value is …" (Meren of Clan Nel Toth): a branch whose own target is the card. */
const isThatCardBranch = e => !!(e && e.op === 'branch' && e.target && e.target.object && e.target.object.zone === 'graveyard' && !!RB.flow(e.condition, 0));
/** Its card: one that meets the condition when there is one (the AI's preference), else any; the person is asked (chooseCards). */
function chooseThatCard(g, e, ctx) {
  const f = Object.assign({}, e.target.object, { zone: null, controller: null });
  const cands = g.you.graveyard.filter(o => o !== ctx.src && F.matches(g, f, o, ctx.src));
  if (!cands.length) return null;
  const was = ctx.chosen;
  const fits = cands.filter(o => { ctx.chosen = o; return F.condition(g, e.condition, ctx) === true; });
  ctx.chosen = was;
  // (the AI looks only at the ones that come back to the battlefield; the person may pick any of them)
  const pool = g.isHuman ? cands : fits.length ? fits : cands;
  const ask = g.isHuman ? `${ctx.src ? ctx.src.def.name + ': ' : ''}${String(e.text || 'choose target card').replace(/^\w/, ch => ch.toUpperCase())}${fits.length ? ' (would return: ' + fits.map(o => o.def.name).join(', ') + ')' : ''}` : undefined;
  return g.pilot.chooseCards(g, pool, 1, fits.length ? 'battlefield' : 'hand', ask)[0] || null;
}
function announce(g, list, ctx) {
  if (!g.table) return;
  ctx.picked = ctx.picked || new Map(); ctx.announced = ctx.announced || new Set();
  if (ctx.tfAt == null && ctx.src) ctx.tfAt = ctx.src.tfCount || 0;          // 701.28f: how often its source had transformed as it went on the stack
  const defWas = g._runDef, xWas = g._runX, srcWas = g.announcingSrc, thatWas = g.thatBound; pinDefending(g, ctx);
  ctx.announcing = true; g.announcingSrc = ctx.src || null;   // whose targets are being chosen (the person's prompt names it)
  // RF3 (who): "target creature that player controls" in a trigger about one player (Mistblade Shinobi, Trygon Predator,
  // Sigil of Sleep) is chosen among THAT player's objects (filter.js reads g.thatBound), as runList does on resolution
  g.thatBound = thatOppOf(g, ctx);
  // X known as it is put on the stack (Fabrication Foundry: the total mana value exiled) reads in target filters ("mana value X or less")
  if (ctx.x != null && (ctx.x !== 0 || ctx.xChosen)) g._runX = ctx.x;   // (T15: an X of 0 chosen for a cost is still X)
  else { const xa = xAmtOf(g, list, ctx); if (xa != null) g._runX = xa; }   // T8: "mana value X or less, where X is this creature's power" (read/reanimate.js rd.xAmt)
  try {
    // Modes are chosen, and every target in the chosen modes and in "then…" clauses is picked, as the spell is cast.
    const walk = (es, depth) => {
      for (const e of es || []) {
        if (ctx.announced.has(e) || (e && e.rdBy)) continue;
        if (e && e.rdCond === 'next_draw') continue;   // T55: the replacement's targets are chosen as it applies, at the draw
        if (e && e.rdCond === 'turn_when') {   // T16: the delayed trigger's own targets are chosen as it triggers (603.7c, 603.3d)
          // …but "Choose target opponent. Whenever … to that player this turn" targets the opponent now, as the spell is cast
          if (RB.read(e.condition).thatPlayer && /^choose target opponent\. /i.test(String(e.text || '').trim()) && !(ctx.tpPick && ctx.tpPick.has(e))) { const o = g.targetOpp(); (ctx.tpPick = ctx.tpPick || new Map()).set(e, o ? { opp: o } : null); if (o) g.note(`    targeting ${o.game ? o.game.name : 'an opponent'}`); }
          continue;
        }
        if (e.op === 'modal' && e.modes && (RMODAL.of(e, ctx.abilityText || (ctx.ability && ctx.ability.text) || '', ctx.src && ctx.src.def) || {}).form === 'pay_or_top') { ctx.announced.add(e); continue; }   // T115: chosen as it resolves, no modes
        if (e.op === 'modal' && e.rdUnless) { ctx.announced.add(e); walk(e.modes.options[0], depth + 1); continue; }   // Dwarven Scorcher: not modes (read/damage.js)
        if (e.op === 'modal' && e.rdOnly != null && e.modes && e.modes.options && e.modes.options[e.rdOnly]) { ctx.announced.add(e); walk(e.modes.options[e.rdOnly], depth + 1); continue; }   // Bandit's Talent: not modes (read/discard.js)
        if (e.op === 'modal' && e.modes && e.modes.options) {
          const rd = RMODAL.of(e, ctx.abilityText || (ctx.ability && ctx.ability.text) || '', ctx.src && ctx.src.def);
          // wording read/modal.js does not understand and the engine would play wrong: a gap, nothing chosen
          if (RMODAL.blocked(e)) { ctx.announced.add(e); (ctx.modePicks = ctx.modePicks || new Map()).set(e, []); continue; }
          if (rd.form === 'by' && rd.first) { ctx.announced.add(e); walk([].concat(e.modes.options[0]), depth + 1); continue; }   // T3: not modes (Dina's Guidance: one search)
          // A choice made as it resolves (608.2d: "Create your choice of a Blood, Clue or Food token", "Choose first strike,
          // vigilance or lifelink"), not modes (700.2): nothing is chosen now unless an option names a target
          if (rd.at === 'resolve') {
            // …one whose options name the same target ("you may tap or untap target permanent"): that target is chosen
            // now, through the first option; which option is chosen as it resolves (OPS.modal moves the target to it)
            const t0 = e.modes.options.findIndex(o => o.some(x => x && x.target && x.target.n_targets));
            if (t0 < 0) continue;
            ctx.announced.add(e); (ctx.modePicks = ctx.modePicks || new Map()).set(e, [t0]);
            walk(e.modes.options[t0], depth + 1); continue;
          }
          ctx.announced.add(e);
          // Modes are chosen now (700.2a; a copy keeps the modes of what it copies, 707.10; an entwined spell has every
          // mode, 702.42a; spree's were paid for): pickModes offers only the modes that can be chosen (601.2c, 602.2b, 603.3c)
          const picks = (ctx.modePicks && ctx.modePicks.get(e)) || pickModes(g, e, ctx);
          (ctx.modePicks = ctx.modePicks || new Map()).set(e, picks);
          const lists = (ctx.modeLists && ctx.modeLists.get(e)) || modeLists(e, picks);
          (ctx.modeLists = ctx.modeLists || new Map()).set(e, lists);
          if (g.opts.trace && e.modes.options.length > 1) g.note(`    choosing mode${picks.length > 1 ? 's' : ''} ${picks.map(i => i + 1).join(' and ')} of ${e.modes.options.length}`);
          // "An opponent chooses one — … creatures that player controls": that player is the one who chose (thatOppOf)
          { const tw = g.thatOpp; if (ctx.modeChooser) g.thatOpp = ctx.modeChooser;
            // "Each mode must target a different player": the players earlier modes target are not offered to the next (ctx.tpExclude)
            const xw = ctx.tpExclude;
            try { lists.forEach((l, j) => { const before = new Set(ctx.tpPick ? ctx.tpPick.keys() : []);
              // a mode that names "target player / opponent" of its own targets afresh: not the player an earlier mode targeted
              if (/\btarget (?:player|opponent)\b/i.test(RMODAL.wordsOf(e, picks[j]))) ctx.tpLast = undefined;
              walk(l, depth + 1);
              if (rd.diffPlayer) { ctx.tpExclude = (ctx.tpExclude || []).slice(); for (const [k, v] of ctx.tpPick || []) if (!before.has(k) && v) ctx.tpExclude.push(v); } }); }
            finally { g.thatOpp = tw; ctx.tpExclude = xw; } }
          continue;
        }
        if (e.op === 'branch' && e.sub && !e.condition) { walk(e.sub, depth + 1); continue; }
        // P26b: "for each opponent, … up to one target … that player controls": a target per opponent, chosen now
        if (e.op === 'repeat_for_each' && rfeOf(e, ctx).form === 'lead') { walk(leadSubs(e), depth + 1); continue; }   // P25b
        if (e.op === 'repeat_for_each' && e.rdReflex) break;   // T34: the reflexive trigger's own repeat (The Balrog of Moria): chosen later
        if (e.op === 'repeat_for_each' && rfeOf(e, ctx).form === 'per_opp') { const tw = g.thatOpp; try { for (const [p, l] of perOppSubs(g, e)) { g.thatOpp = p; walk(l, depth + 1); } } finally { g.thatOpp = tw; } continue; }
        if (isThatCardBranch(e)) { const c = chooseThatCard(g, e, ctx); if (c) pin(g, ctx, e, [c]); else ctx.announced.add(e); continue; }
        // "If …, [target]": the target is chosen as it is cast all the same (its condition is checked on resolution), except
        // a clause the spell's own cost decides — "if this spell was kicked" — which has no target unless that was paid.
        // "When you do, …": a reflexive trigger (603.12), its targets chosen when it goes on the stack (runList queues it)
        if (e.op === 'branch' && e.sub && e.condition && RB.isReflexive(e.condition)) continue;
        if (e.op === 'branch' && e.sub && e.condition && (RB.read(e.condition) || {}).k === 'kwact' && kwactWhen(RB.read(e.condition), ctx)) continue;   // T10: its reflexive trigger chooses later
        // RF3: the same when "When you do" is the condition of an effect itself (Gastal Blockbuster, Mount Velus Manticore):
        // it and the rest of the ability are the reflexive trigger, chosen for later (runList queues them, reflexLeaf)
        if (reflexLeaf(e)) break;
        if (e.op === 'branch' && e.sub && (reflexPayOf(e) || RB.reflexAct(e))) continue;
        if (e.op === 'branch' && e.sub && e.condition) {
          const ct = String(e.condition.text || '');
          if (/\bkicked\b|additional cost|\bwas paid\b|\bbargained\b|gift was promised|\bwas spent\b/i.test(ct) && F.condition(g, e.condition, ctx) !== true) continue;
          // "You may pay {X}. If you do, return another target … card with mana value X" (Relentless Dead): the target is
          // chosen now, X not yet known — any card X could be (the AI: one it can pay for); X is paid on resolution
          if (/^you may pay \{x\}\. if you do$/i.test(ct.trim())) { const xo = g._xOpen, rx = g._runX; g._xOpen = g.isHuman ? Infinity : g.available(); g._runX = null; try { walk(e.sub, depth + 1); } finally { g._xOpen = xo; g._runX = rx; } continue; }
          walk(e.sub, depth + 1); continue;
        }
        if (e.condition && !!RB.flow(e.condition, 1)) continue;   // Leyline Tyrant: the amount (and target) on resolution
        // Volo: "Draw a card for each creature type noted for target permanent you control named Volo's Journal" — the target
        // is in the amount: the Journal is chosen now (the fullest of that name; it is legendary, so there is one).
        { const vm = e.n && e.n.of && /^creature types? noted for target permanent you control named (.+)$/i.exec(String(e.n.of.text || '').trim());
          if (vm && !ctx.announced.has(e.n)) { const js = g.bf.filter(o => String(o.def.name).toLowerCase() === vm[1].toLowerCase()).sort((a, b) => (b.noted || []).length - (a.noted || []).length).slice(0, 1); if (js.length) pin(g, ctx, e.n, js); } }
        // "Add {R} for each card in target opponent's hand" (Jeska's Will): the player whose hand is counted is a target.
        { const hk = handCountKey(e);
          const hurtOf = p => { const r = p.game ? p.game.you : p; return r.hurtKey === g.dmgKey() ? r.hurtN || 0 : 0; };   // (T6 Knollspine: the most damaged)
          const byHurt = hk && hk.of && /damage dealt this turn$/i.test(String(hk.of.text || ''));
          const byPerms = hk && hk.of && /^target (?:player|opponent) controls$/i.test(String(hk.of.text || '').trim());   // T22 (Will of the Mardu): the most creatures
          const tpc = hk && hk.tpCount ? h => h.bf.filter(o => F.matches(h, Object.assign({}, hk.of, { controller: null }), o, ctx.src)).length : null;   // T115: the most of what is counted
          const fuller = () => { const o = g.livingOpps().filter(p => playerLegal(g, { opp: p })).sort((a, b) => byHurt ? hurtOf(b) - hurtOf(a) : tpc ? tpc(b.game) - tpc(a.game) : byPerms ? b.game.bf.filter(o => b.game.isCreature(o)).length - a.game.bf.filter(o => a.game.isCreature(o)).length : b.game.you.hand.length - a.game.you.hand.length)[0]; return o ? { opp: o } : null; };
          // the effect's own "target opponent" is that same player (Rousing Refrain files it on the add_mana): one choice
          if (hk && !(ctx.tpPick && ctx.tpPick.has(hk))) { if (playerWho(e)) { chosenPlayer(g, e, ctx, fuller); ctx.tpPick.set(hk, ctx.tpPick.get(e)); } else chosenPlayer(g, hk, ctx, fuller); } }
        // "If target opponent has more cards in hand than you, draw cards equal to the difference" (Balance of Power): the
        // opponent compared is a target of its own, chosen now (read/draw.js diff.tgt; drawCount reads it back)
        { const dk = e.op === 'draw' && e.rd ? (e.rd.diff && e.rd.diff.tgt ? e.rd.diff : e.rd.chooserPick || null) : null;
          if (dk && !(ctx.tpPick && ctx.tpPick.has(dk))) { if (!dk.target) Object.defineProperty(dk, 'target', { value: { who: 'target_' + dk.tgt }, enumerable: false }); chosenPlayer(g, dk, ctx, () => { const o = g.livingOpps().filter(p => playerLegal(g, { opp: p })).sort((a, b) => b.game.you.hand.length - a.game.you.hand.length)[0]; return o ? { opp: o } : null; }); } }
        if (e.rdEb) { ctx.announced.add(e); earthbendTarget(g, e, ctx); continue; }   // K4: earthbend's target land, chosen now (701.66a)
        const fbGrant = e.op === 'grant_ability' && (r => r.form === 'flashback' && isTargeted(e) || r.form === 'draw_watch' || (r.form === 'emblem' && !!e.target && e.target.who === 'target_player') || ((r.form === 'trigger' || r.form === 'activated') && r.targeted))(GA.of(e, (ctx.rec && ctx.rec.a) || { text: ctx.abilityText || '' }, ctx.src && ctx.src.def));   // P24: a granted ability's own target is chosen now     // Snapcaster Mage   // Tamiyo's +1
        // "That creature gains haste" after a clause that returned it (Goryo's Vengeance): no target of its own (it reads ctx.last / ctx.aimed on resolution)
        if ((ANNOUNCE_OPS.has(e.op) || (ANNOUNCE_TARGETED.has(e.op) && isTargeted(e)) || (e.op === 'transform_flip' && isTargeted(e) && RD_TF.read(e, (ctx.rec && ctx.rec.a) || { text: ctx.abilityText || e.text || '' }, ctx.src && (ctx.src.frontDef || ctx.src.def)).form === 'ct') || fbGrant || drawAnnounces(e) || (e.op === 'play_from_zone' && (r => r.form === 'gy_choose_cast' || (r.form === 'gy_target' && !r.chooseOnly) || (r.form === 'cast_now' && r.targeted && (r.pool === 'gy' || r.pool === 'opp_gy')))(RPZ.of(e, ctx.rec && ctx.rec.a, ctx.src && ctx.src.def)))) && !isThose(e) && !isBolster(e) && !(isAnaphor(e) && !isTargeted(e) && /^that creature$/i.test(String((e.target && e.target.object && e.target.object.text) || '').trim()))) {
          ctx.announced.add(e);
          // A clause with no target of its own is only looked at here; what it can't read is recorded when it resolves.
          const quiet = !isTargeted(e) && !playerTargeted(e, ctx), was = g.quietSkips;
          if (quiet) g.quietSkips = true;
          // …and it sees the clause after it, as it will on resolution ("becomes an X/X …" reads the set_pt beside it).
          const nx0 = ctx.next, sk0 = ctx.skipNext, pv0 = ctx.prevEff; ctx.next = es[es.indexOf(e) + 1] || null; ctx.prevEff = es[es.indexOf(e) - 1] || null;
          try { if (e.op === 'set_pt') setPT(g, e, ctx); else OPS[e.op](g, e, ctx); } finally { g.quietSkips = was; ctx.next = nx0; ctx.skipNext = sk0; ctx.prevEff = pv0; }
          if (depth && !ctx.picked.has(e) && !(ctx.tpPick && ctx.tpPick.has(e)) && !(ctx.anyPick && ctx.anyPick.has(e))) ctx.announced.delete(e);        // nothing to pick yet (it refers to an earlier result): decided on resolution
        }
        // "Target player …" / "target opponent …": the player, whatever the op.
        // the IR's second effect of one sentence ("Target player draws seven cards and loses 7 life": both filed with that
        // sentence as their text) is about the same target player, not a second one
        const same = playerTargeted(e, ctx) && e.text && ctx.tpPick ? es.slice(0, es.indexOf(e)).reverse().find(x => x.text === e.text && ctx.tpPick.has(x)) : null;
        if (same && !(ctx.tpPick.has(e))) (ctx.tpFollow = ctx.tpFollow || new Map()).set(e, ctx.tpPick.get(same));
        else if ((playerTargeted(e, ctx) || restrictAllTp(e, ctx)) && !(ctx.anyPick && ctx.anyPick.has(e)) && !(ctx.tpPick && ctx.tpPick.has(e)) && !(ctx.tpMulti && ctx.tpMulti.has(e))) {
          // the effects after it about the same player ("…reveals their hand … That player discards that card")
          const rest = es.slice(es.indexOf(e) + 1), stop = rest.findIndex(x => TP_TEXT.test(x.text || '') && x.text !== e.text);
          ctx.tpChain = (stop < 0 ? rest : rest.slice(0, stop)).filter(x => playerWho(x)).map(x => x.op);
          try { chosenPlayer(g, e, ctx); } finally { ctx.tpChain = null; }
        }
        else if (playerWho(e) && !playerTargeted(e, ctx) && ctx.tpLast !== undefined && !(ctx.tpPick && ctx.tpPick.has(e))) (ctx.tpFollow = ctx.tpFollow || new Map()).set(e, ctx.tpLast);
      }
    };
    walk(list, 0);
  } finally { ctx.announcing = false; g._runDef = defWas; g._runX = xWas; g.announcingSrc = srcWas; g.thatBound = thatWas; }
  if (ctx.picked.size && g.opts.trace) {
    const names = [];
    for (const [e, xs] of ctx.picked) if (!ctx.told || !ctx.told.has(e)) { (ctx.told = ctx.told || new Set()).add(e); for (const x of xs) names.push(x.kind ? `${x.g.name}'s ${x.obj ? x.obj.def.name : (x.label || (x.src && x.src.def.name) || 'ability') + ' ability'}` : (x.home && x.home !== g ? `${x.home.name}'s ` : '') + x.def.name); }
    if (names.length) g.note(`    targeting ${[...new Set(names)].join(', ')}`);
  }
}
/** Did it have targets, and are they all illegal now? (Objects in ctx.picked, players in ctx.tpPick.) */
/**
 * Is this spell on the stack a legal target for "counter target <red instant or sorcery | noncreature> spell"? The types and
 * colours the target names, and its "non…" words ("noncreature").
 */
function counterFits(e, it, g, ctx) {
  { const sp = ctx && ctx.src; if (sp && sp.zone === 'stack' && sp.targetIf && sp.targetIf.stack && !sp.targetIf.stack(it)) return false; }   // T37: cast for less 'if it targets a spell or ability that targets …' (Game#spellCost)
  if (e && e.op === 'counter_spell') return csFits(RD_CS.read(e, null, null), it, g, ctx);
  if (!it || it.kind !== 'spell' || !it.obj || !it.obj.def) return true;
  const f = (e.target && e.target.object) || {}, d = it.obj.def;
  const want = (f.types || []).map(t => String(t).toLowerCase()).filter(t => /^(creature|instant|sorcery|artifact|enchantment|planeswalker|battle|land)$/.test(t));
  if (want.length && !want.some(t => d.types.has(t))) return false;
  for (const m of String(f.text || '').toLowerCase().matchAll(/\bnon([a-z]+)\b/g)) if (d.types.has(m[1])) return false;
  if ((f.colors || []).length && !f.colors.some(c => (d.colors || []).includes(c))) return false;
  return true;
}
/** What a spell or ability on the stack targets: permanents (and cards) and players (Games). */
function itemTargets(it) {
  const c = (it && it.ctx) || {}, objs = [], players = [];
  for (const xs of (c.picked ? c.picked.values() : [])) for (const x of xs || []) if (x && !x.kind) objs.push(x);
  const pl = p => { if (!p) return; if (p.self) players.push(it.g); else if (p.opp && p.opp.game) players.push(p.opp.game); else if (p.player) players.push(p.player); else if (p.obj) objs.push(p.obj); };
  for (const p of (c.tpPick ? c.tpPick.values() : [])) pl(p);
  for (const p of (c.anyPick ? c.anyPick.values() : [])) pl(p);
  return { objs, players };
}
/** The mana value a counter's reading allows (rd.mv.n): a number, the X it was cast with, the countered spell's controller's graveyard. */
function csMv(rd, it, g, ctx) {
  const n = rd.mv.n;
  if (typeof n === 'number') return n;
  if (n === 'gy_ctl') return it.g ? it.g.you.graveyard.length : 0;
  if (n && n.q) return Math.max(0, F.quantity(g, n.q, ctx) || 0);
  if (n === 'x') return ctx && ctx.x != null ? ctx.x : ctx && ctx.src && ctx.src.xPaid != null ? ctx.src.xPaid : (g && g._runX) || 0;
  return null;
}
const cmpMv = (mv, op, n) => (op === '<=' ? mv <= n : op === '>=' ? mv >= n : mv === n);
function spellAltFits(alt, d, g) {
  const types = d.types, cols = d.colors || [];
  if (alt.types.length && !alt.types.some(t => types.has(t))) return false;
  if (alt.notTypes.some(t => types.has(t))) return false;
  if (alt.colours.length && !alt.colours.some(c => cols.includes(c))) return false;
  if (alt.notColours.some(c => cols.includes(c))) return false;
  if (alt.multi && cols.length < 2) return false;
  if (alt.mono && cols.length !== 1) return false;
  if (alt.colorless && cols.length) return false;
  const subs = (d.subLc || []).map(x => String(x).toLowerCase());
  if (alt.subs.length && !alt.subs.some(x => subs.includes(x) || subs.includes(x.replace(/s$/, '')))) return false;
  if (alt.notSubs.some(x => subs.includes(x) || subs.includes(x.replace(/s$/, '')))) return false;
  if (alt.legendary != null && !!d.isLegendary !== alt.legendary) return false;
  return true;
}
/**
 * Is this stack item (a spell, or an activated / triggered ability) a legal target for a counter as it reads (rd: its
 * kinds, qualities, mana value, controller, what it targets)? `g` is the counter's controller; checked as the target is
 * chosen and again on resolution (608.2b).
 */
function csFits(rd, it, g, ctx) {
  if (!rd || !it) return false;
  if (it.kind === 'spell') {
    if (!rd.spells || !it.obj || !it.obj.def) return false;
    const d = it.obj.def;
    if (!rd.spells.some(alt => spellAltFits(alt, d, g))) return false;
    if (rd.mv) { const n = csMv(rd, it, g, ctx); if (n == null || !cmpMv(d.mv || 0, rd.mv.op, n)) return false; }
    if (rd.hasX && !(d.cost && d.cost.x)) return false;
    if (rd.notFromHand && it.obj.castFrom === 'hand' && !it.obj.isCopy) return false;
  } else if (it.kind === 'ability') {
    const ab = rd.abilities;
    if (!ab || it.manaAbility || !it.src) return false;
    if (it.trigger ? !ab.triggered : !ab.activated) return false;
    if (ab.from && !ab.from.some(t => (t === 'colorless' ? !(it.src.def.colors || []).length : it.src.def.types && it.src.def.types.has(t)))) return false;
  } else return false;
  if (g && rd.ctl === 'opp' && it.g === g) return false;
  if (g && rd.ctl === 'you' && it.g !== g) return false;
  if (rd.aimsAt && g) {
    const { objs, players } = itemTargets(it);
    const ctl = o => o.home || it.g;
    const hit = a => (a === 'you' ? players.includes(g) : a === 'player' ? players.length > 0
      : a === 'self' ? !!(ctx && ctx.src && objs.includes(ctx.src))
      : objs.some(o => o.zone === 'battlefield' && (a === 'creature' ? g.isCreature(o) : a === 'planeswalker' ? !!o.def.isPlaneswalker
        : a === 'creature_you' ? ctl(o) === g && g.isCreature(o) : a === 'permanent_you' ? ctl(o) === g : a === 'artifact_you' ? ctl(o) === g && o.def.types.has('artifact') : a === 'land_you' ? ctl(o) === g && o.def.types.has('land') : false)));
    if (!rd.aimsAt.some(hit)) return false;
  }
  return true;
}
/** Would this counter, aimed at `it`, counter it (a legal target, and its "if it's blue / if its mana value is N or less" holds)? */
function counterLands(e, it, g, ctx) {
  const rd = RD_CS.read(e, null, null);
  if (!rd || rd.form !== 'target' || !csFits(rd, it, g, ctx)) return false;
  if (rd.onlyIf && it.kind === 'spell' && it.obj) {
    const d = it.obj.def;
    if (rd.onlyIf.mv && !cmpMv(d.mv || 0, rd.onlyIf.mv.op, rd.onlyIf.mv.n)) return false;
    if (rd.onlyIf.colours && !rd.onlyIf.colours.some(c => (d.colors || []).includes(c))) return false;
  }
  return true;
}
/** The stack item of a counter's "that spell / that ability" (rd.form 'that'): the event's spell, or the targeting spell or ability. */
function csEventItem(T, ctx) {
  const ev = ctx.evt || {};
  return T.stack.find(it => (ev.obj && it.obj === ev.obj && it.kind === 'spell') || (ev.spell && it.obj === ev.spell) || (ev.itemCtx && it.ctx === ev.itemCtx)) || null;
}
/** How much the AI minds losing its own stack item (forced to counter one of its own): spells by threat, abilities a little. */
function csValue(g, it) { return it.kind === 'spell' && it.obj ? (it.obj.def.mv || 0) + (it.obj.isCommander ? 50 : 0) : 1; }
/** Counter one stack item as the reading says (where the card goes, "not a counter" for an exile). */
function counterItem(g, T, it, rd, ctx) {
  if (it.kind === 'ability') {
    const i = T.stack.indexOf(it);
    if (i < 0) return false;
    if (T.uncounterable(it)) { it.g.note(`    ${it.label || (it.src && it.src.def.name)}'s ability can't be countered`); return false; }   // T99 (Spider-Punk)
    T.stack.splice(i, 1);
    it.g.note(`    ${it.label || (it.src && it.src.def.name)}'s ability is countered`);
    const s = it.src;
    ctx.counteredFrom = s && s.zone === 'battlefield' && (s.def.isCreature || s.def.types.has('artifact') || s.def.isPlaneswalker) ? s : null;
    if (s && s.def && s.zone === 'battlefield') (ctx.counteredAb = ctx.counteredAb || []).push(s);   // P33h: "if a permanent's ability is countered this way"
    return true;
  }
  if (it.g) ctx.counteredCtl = it.g;   // T20: "Its controller manifests dread" (Fear of Impostors): its controller, whoever that is
  if (it.g && it.g !== g) { ctx.thatController = it.g; ctx.removed = it.obj; }      // "its controller creates a 2/2 Bird" (Swan Song)
  const ok = T.counter(it, g, { dest: rd.dest, notCounter: !!rd.notCounter, bySpell: ctx.spell && ctx.src && ctx.src.zone === 'stack' ? ctx.src : null });
  // "If that spell is countered this way, …" (Memory Lapse, Dissipate, Remand): the card it was, where it went.
  if (ok && !it.copy && it.obj) ctx.countered = { obj: it.obj, g: it.g };
  return ok;
}
/**
 * "Exile target spell" (an exile, read/exile.js form 'spell'): its spell is chosen as it goes on the stack — the one it was
 * cast at (ctx.aim), else (a trigger or an ability) a fitting spell another player controls first (the target's own types).
 */
function announceStackSpell(g, e, ctx) {
  const T = g.table;
  if (!T) return false;
  if (ctx.aim) { ctx.picked.set(e, [ctx.aim]); return false; }
  if (ctx.spell) return false;
  const f = (e.target && e.target.object) || {};
  const cands = T.stack.filter(it => it.kind === 'spell' && it.obj && it.obj !== ctx.src && counterFits(e, it)
    && (!f.controller || f.controller === 'any' || (f.controller === 'you' ? it.g === g : f.controller === 'opp' ? it.g !== g : true)));
  const it = cands.length ? (g.pilot.chooseStackSpell ? g.pilot.chooseStackSpell(g, cands, ctx.src) : cands[cands.length - 1]) : null;
  if (it) ctx.picked.set(e, [it]);
  return false;
}
/** A target that is only a spell on the stack ("target spell", "target creature spell"), not "that spell". */
function spellOnly(e) {
  const f = e && e.target && e.target.object;
  return !!f && (f.types || []).length > 0 && f.types.every(t => t === 'spell') && !/\bthat spell\b/i.test((e.text || '') + ' ' + (f.text || '')) && !/\b(?:activated|triggered) ability\b/i.test(f.text || '');
}
function fizzles(g, ctx) {
  const objs = ctx.picked ? [...ctx.picked.values()] : [], players = (ctx.tpPick ? [...ctx.tpPick.values()].filter(Boolean) : []).concat(ctx.anyPick ? [...ctx.anyPick.values()].filter(p => p && (p.opp || p.self)) : []);
  if (!objs.some(xs => xs.length) && !players.length) return false;
  for (const [e, xs] of ctx.picked || []) {
    if (e.op === 'exile' && (RD_EX.read(e, null, ctx.src && ctx.src.def) || {}).form === 'x_creatures') {
      const eligible = exileCreatureTargets(g, ctx.src, true);
      if (xs.some(x => eligible.includes(x) && ctx.pickMoves.get(x) === (x.moves || 0))) return false;
    } else if (xs.some(x => legalTarget(g, x, ctx))) return false;
  }
  for (const p of players) if (playerLegal(g, p, ctx.src)) return false;
  return true;
}

// ── player targets ────────────────────────────────────────────────────────────
// "Target player" / "target opponent" is chosen as the spell or ability goes on the stack, like any other target
// (rule 601.2c): kept in ctx.tpPick (effect → { self } | { opp }), shown on the stack item, and used on resolution
// while that player is still in the game. An effect that goes on about "that player" / "they" (no "target" of its
// own: "Target player draws two cards, then discards a card") is the same player (ctx.tpLast).
const TP_TEXT = /\btarget (?:player|opponent)s?\b/i;
// The ops whose "target player" the AI points at itself (side(e, ctx, 'you') reads target_player as you): the rest at an opponent.
const PLAYER_SELF_OPS = new Set(['partner_with', 'draw', 'gain_life', 'search_library', 'create_token', 'extra_turn', 'win_game', 'become_monarch', 'take_initiative',
  'untap', 'scry', 'surveil', 'add_mana', 'play_from_zone', 'grant_ability', 'investigate', 'proliferate', 'venture', 'look_at', 'reveal', 'tuck']);
// …but one "target player" the ability also makes discard, sacrifice, lose permanents … is an opponent (Thoughtseize: reveal, then
// discard). Life is not counted: "target player draws two cards and loses 2 life" (Sign in Blood) is the AI's own draw.
const PLAYER_HARM_OPS = new Set(['discard', 'sacrifice_forced', 'destroy', 'exile', 'bounce', 'tap', 'gain_control', 'skip_step', 'lose_game', 'restriction', 'goad', 'put_counter']);
const playerWho = e => { const w = e && e.target && e.target.who; return w === 'target_player' || w === 'target_opponent' ? w : null; };
// With no text of its own (older IR), "target_player" is the extractor's reading of "target player" — unless an effect before
// it in the same ability already chose one (then it is "that player": announce's tpFollow).
// a draw's own reading (read/draw.js) of who draws: several target players, a connive's creature, a chosen (not targeted) player
const LIFE_TP = e => !!(e && ((e.op === 'gain_life' || e.op === 'lose_life') && e.rd && e.rd.who === 'target_players' || e.op === 'exile' && e.rd && e.rd.whose === 'target_players'));   // T71
const drawAnnounces = e => !!(LIFE_TP(e) || e && ((e.op === 'mill' || e.op === 'discard') && e.rd && e.rd.who === 'target_players') || e && e.op === 'search_library' && e.rd && e.rd.whose === 'aims' || e && e.op === 'draw' && e.rd && (e.rd.who === 'target_players' || (e.rd.form === 'connive' && /^targets?$/.test(e.rd.conniver || ''))));
const drawNotPlayerTarget = e => !!(LIFE_TP(e) || e && (e.op === 'mill' || e.op === 'discard') && e.rd && e.rd.who === 'target_players') || !!(e && e.rdTpOf) || !!(e && e.op === 'search_library' && e.rd && e.rd.whose === 'aims') || !!(e && e.op === 'draw' && e.rd && e.rd.chooser !== 'other' && (e.rd.who === 'target_players' || e.rd.thatIs === 'chosen' || /^(?:chosen_opponent|chosen_player|you|each_player|each_opponent|each_other|that|controller|owner|opps_of|those)$/.test(e.rd.who || '') || (e.rd.form !== 'draw' && e.rd.form !== 'steal_draws')));
// rf1: an effect with no words of its own in an ability whose words never say "target" ("Whenever an opponent draws a card, they
// lose 2 life": the data files "they" as target_opponent) targets nobody (115.1); it is the event's player (thatSeat), even one
// with hexproof (702.11b)
const wordsSayNoTarget = ctx => { const t = ctx && ((ctx.rec && ctx.rec.a && ctx.rec.a.text) || ctx.abilityText); return !!t && !/\btarget/i.test(String(t)); };
// T80: "Creatures target opponent controls lose first strike …" (Quick Draw): a restriction on all of one player's permanents whose
// own words leave out the "target opponent" the ability says (and no earlier effect chose a player): that player is its target
const restrictAllTp = (e, ctx) => !!(e && e.op === 'restriction' && playerWho(e) && e.target.object && e.target.object.all && ctx && ctx.tpLast === undefined && TP_TEXT.test(String(ctxText(ctx))) && !TP_TEXT.test(e.text || ''));
// (T180: an effect read as several target players each doing it, rd.tpEach, is chosen by announceTargetPlayers instead)
const playerTargeted = (e, ctx) => !!playerWho(e) && !(e.rd && e.rd.tpEach) && !drawNotPlayerTarget(e) && !chosenOppEffect(e, ctx) && (TP_TEXT.test(e.text || '') || (!e.text && (!ctx || ctx.tpLast === undefined) && !wordsSayNoTarget(ctx)));
// An opponent with hexproof (702.11b) is not a legal target of this player's spells and abilities, on choice or on resolution.
const playerLegal = (g, p, src) => !!p && (p.self ? !g.eliminated && !g.you.protected && !g.playerShroud() && !(src && g.playerProtFrom(src)) : !!p.opp && !p.opp.dead && !p.opp.game.playerHexproof(g) && !(src && p.opp.game.playerProtFrom(src)) && !(src && p.opp.game.playerHexFrom && p.opp.game.playerHexFrom(src)));   // protection from everything (702.16b), shroud (702.18): no target
/** The player an effect targets: chosen on announce (`ai` gives the AI's pick), read back on resolution. */
/**
 * "…for each card in target opponent's / target player's hand": the amount's player is a target of its own (chosen as the
 * spell or ability goes on the stack: chosenPlayer, keyed by the amount `e.n`); filter.quantity counts that player's hand.
 */
/** An X/X token's size (read/create_token.js rd.pt) and how many: { X, n }, { skip: words } (X not read) or { none } (no exiled card). */
function tokenSize(g, e, rd, ctx, n, exiled) {
  let X;
  if (rd.pt.x === 'x') { X = Math.max(0, (ctx.x != null && ctx.x !== 0 ? ctx.x : (ctx.src && ctx.src.xPaid)) || 0); n = e.n && e.n.kind === 'x' ? 1 : n; }
  else if (rd.pt.x === 'x_many') X = ctx.x || 0;
  else if (rd.pt.x === 'hand') { X = g.you.hand.length; n = 1; }
  else if (rd.pt.x === 'exiled_mv') { const c = ctx.exiledCard || exiled; if (!c) return { none: true }; X = c.def.mv || 0; }
  else {
    const v = F.quantity(g, e.n && e.n.kind === 'variable' ? e.n : { kind: 'variable', formula: rd.pt.what }, ctx, null);
    if (v == null || !Number.isFinite(v)) return { skip: 'token X/X: X not read: ' + rd.pt.what };
    X = Math.max(0, v); if (!(e.n && e.n.kind === 'fixed')) n = 1;
  }
  return { X, n };
}
function handCountKey(e) {
  const n = e && e.n, of = n && n.kind === 'count' && n.of;
  // T6: "draw cards equal to the damage dealt to target opponent this turn" (Knollspine Dragon): that opponent is a target too
  if (of && /^target opponent, damage dealt this turn$/i.test(String(of.text || '').trim())) { if (!n.target) Object.defineProperty(n, 'target', { value: { who: 'target_opponent' }, enumerable: false }); return n; }
  // T22: "the number of creatures target player controls" (Will of the Mardu): that player is a target of its own
  { const tm = of && /^target (player|opponent) controls$/i.exec(String(of.text || '').trim()); if (tm) { if (!n.target) Object.defineProperty(n, 'target', { value: { who: 'target_' + tm[1].toLowerCase() }, enumerable: false }); return n; } }
  // T115: "add X mana …, where X is the number of Islands target opponent controls" (Carpet of Flowers): the data files the count
  // as the opponents' (of.controller 'opp', no words) with the effect's own target opponent; that one player's permanents
  // (filter.js quantity n.tpCount), the player chosen as a target on the stack
  { const tm = of && !of.text && of.controller === 'opp' && e.target && /^target_(opponent|player)$/.test(e.target.who || '') && /\bwhere x is the number of [a-z ]+? target (opponent|player) controls\.?$/i.exec(String(e.text || '').trim());
    if (tm) { if (!n.target) Object.defineProperty(n, 'target', { value: { who: 'target_' + tm[1].toLowerCase() }, enumerable: false }); if (!n.tpCount) Object.defineProperty(n, 'tpCount', { value: true, enumerable: false }); return n; } }
  const fm = n && n.kind === 'variable' && /^for each card in target (opponent|player)'s hand$/i.exec(String(n.formula || '').trim());     // Rousing Refrain
  if (!fm && (!of || of.zone !== 'hand')) return null;
  const m = fm || /\bfor each (?:[a-z]+ )?cards? in target (opponent|player)'s hand\b/i.exec(String(e.text || ''));
  if (!m) return null;
  if (!n.target) Object.defineProperty(n, 'target', { value: { who: 'target_' + m[1].toLowerCase() }, enumerable: false });
  return n;
}
const TC_STAND = new WeakMap();   // T42: gain_control 'turn' with the data's who not a player's: the stand-in effect chosenPlayer keys on
function chosenPlayer(g, e, ctx, ai) {
  if (ctx.tpPick && ctx.tpPick.has(e)) return ctx.tpPick.get(e);
  if (!g.table || !ctx.announcing) return undefined;
  const who = playerWho(e) || 'target_opponent';
  let pick = null;
  const was = g.thatOpp, wasT = g.tpTargeting;
  g.thatOpp = thatOppOf(g, ctx); g.tpTargeting = true;
  try {
    if (who === 'target_player' && g.pilot.chooseTargetPlayer) pick = g.pilot.chooseTargetPlayer(g, ctx, e, { self: aiSelf(e, ctx), exclude: ctx.tpExclude }) || null;
    else if (ai && !(who === 'target_opponent' && g.pilot.chooseTargetPlayer)) pick = ai() || null;
    else if (who === 'target_player' && aiSelf(e, ctx)) pick = { self: true };
    else { const o = g.targetOpp(); pick = o ? { opp: o } : null; }
  } finally { g.thatOpp = was; g.tpTargeting = wasT; }
  if (pick && !playerLegal(g, pick, ctx && ctx.src)) pick = null;      // hexproof (an opponent), shroud (an opponent, or yourself): not a legal choice
  // "Each mode must target a different player" (announce sets ctx.tpExclude): a player an earlier mode targets is not legal here
  if (ctx.tpExclude && ctx.tpExclude.length) {
    const same = (p, q) => !!p && !!q && (p.self ? !!q.self : !!q.opp && q.opp === p.opp);
    if (pick && ctx.tpExclude.some(x => same(x, pick))) pick = null;
    if (!pick) { const sameMode = ctx.tpLast && !ctx.tpExclude.some(x => same(x, ctx.tpLast)) ? ctx.tpLast : null;
      pick = sameMode || [{ self: true }].concat(g.livingOpps().map(o => ({ opp: o }))).filter(p => (who === 'target_player' || !p.self) && !ctx.tpExclude.some(x => same(x, p)) && playerLegal(g, p, ctx && ctx.src)).sort((p, q) => (who === 'target_player' && aiSelf(e, ctx) ? (q.self ? 1 : 0) - (p.self ? 1 : 0) : (p.self ? 1 : 0) - (q.self ? 1 : 0)))[0] || null; }
  }
  (ctx.tpPick = ctx.tpPick || new Map()).set(e, pick);
  ctx.tpLast = pick; ctx.announced.add(e);
  if (ctx.announcing && pick && pick.opp && !g.thatBound) g.thatBound = pick.opp;   // "target player … target X that player controls": the X is chosen among that player's (announce restores it)
  return pick;
}
// "Choose an opponent. You and that player each draw three cards." (Intellectual Offering): the opponent is chosen as the spell
// resolves, one choice per "Choose an opponent." sentence (the second may pick another). It is not a target: an opponent with
// hexproof can be chosen and the spell never fizzles for it. The IR files it as target_opponent.
const CHOOSE_OPP = /\bchoose an opponent\b/i;
const ctxText = ctx => (ctx && (ctx.abilityText || (ctx.spell && ctx.src && ctx.src.def && ctx.src.def.text))) || '';
function chosenOppEffect(e, ctx) { const t = ctxText(ctx); return !!(e && e.target && e.target.who === 'target_opponent' && CHOOSE_OPP.test(t) && !TP_TEXT.test(t)); }
function chooseOppNow(g, e, ctx) {
  const opps = g.livingOpps();
  if (!opps.length) return null;
  ctx.oppChoices = ctx.oppChoices || new Map();
  if (ctx.oppChoices.has(e)) return ctx.oppChoices.get(e);
  const many = (ctxText(ctx).match(/\bchoose an opponent\b/gi) || []).length;
  const prev = [...ctx.oppChoices.values()];
  let p = many <= prev.length && prev.length ? prev[prev.length - 1] : null;
  if (!p) { p = opps.length > 1 && g.pilot.chooseNamedOpp ? g.pilot.chooseNamedOpp(g, opps, cardName(ctx)) || opps[0] : opps[0]; g.note(`    ${cardName(ctx)}: chooses ${p.game ? p.game.name : p.name}`); }
  ctx.oppChoices.set(e, p);
  return p;
}
/** The AI's "target player": itself when the effect (and those after it about the same player, ctx.tpChain) only helps. */
function aiSelf(e, ctx) { const ops = [e.op].concat(ctx.tpChain || []); return PLAYER_SELF_OPS.has(e.op) && !ops.some(o => PLAYER_HARM_OPS.has(o)); }
/** "That player" / "target player" in an effect, as runList sets it for each effect: the cursed player, else the event's. */
function thatOppOf(g, ctx) { const ep = ctx.src && ctx.src.enchantsPlayer; return ep && ep !== g && g.table ? (g.opps.find(p => p.game === ep) || null) : (ctx.evt && ctx.evt.opp) || aimerOpp(g, ctx) || ctx.modeChooser || stepOpp(g, ctx) || (ctx.tpLast && ctx.tpLast.opp) || null; }   // (tpLast: "target player … that player controls", Yosei)
// T126: "Whenever ~ becomes the target of a spell or ability an opponent controls, destroy target nonland permanent that player
// controls" (Scalelord Reckoner, Black Bolt): that player is the one whose spell or ability it was (Game#becameTargets entry.caster)
function aimerOpp(g, ctx) { const ev = ctx.evt; if (!ev || !ev.entry || !ev.caster || ev.caster === g || !g.table) return null; const c = ev.caster.game || ev.caster; return g.opps.find(p => p.game === c) || null; }
// RF3: "At the beginning of each opponent's upkeep / combat on each opponent's turn, … that player …" (Topplegeist, Citadel
// Siege): the step's player, the active opponent (the step events carry no player of their own)
const STEP_EVENTS = new Set(['upkeep', 'draw_step', 'begin_combat', 'end_step', 'precombat_main', 'postcombat_main', 'end_combat']);
function stepOpp(g, ctx) { const rec = ctx.triggerRec; const ev = rec && rec.a && rec.a.trigger && rec.a.trigger.event; if (!g.table || !ev || !STEP_EVENTS.has(ev)) return null; const act = g.table.active; return act && act !== g ? g.opps.find(p => p.game === act) || null : null; }   // modeChooser: "An opponent chooses one — … that player controls" (pickModes)

/** Does this effect name a target of its own ("target …", or the IR's n_targets)? */
/**
 * A spell's or ability's own "copy target … spell / ability" effect, if it has one (Double Major, Reverberate, Strionic
 * Resonator): castable / activatable only with something it may copy on the stack (601.2c). `{ e, rd }` (read/copy_spell.js).
 */
function copySpellAim(d) {
  for (const r of d.statics || []) for (const e of r.a.effects || []) {
    if (e.op !== 'copy_spell') continue;
    const rd = RD_CPS.read(e, r.a, d);
    if (rd && rd.form === 'copy' && rd.src === 'target') return { e, rd };
  }
  return null;
}
/** Is there something on the stack (not `obj` itself) a copy effect's target may be (copySpellAim's reading)? */
function copyAimOnStack(g, ca, obj) { return !!(g.table && g.table.stack.some(it => it.obj !== obj && (it.kind !== 'spell' || (it.obj && it.obj.zone === 'stack')) && cpFits(ca.rd, it, g))); }
function isTargeted(e) {
  if (e && e.op === 'regenerate' && e.rd && e.rd.who) return e.rd.who === 'target';   // read/regenerate.js
  if (e && e.op === 'prevent_damage' && e.rd && e.rd.form === 'shield') return e.rd.to.k === 'target' || e.rd.to.k === 'divided' || !!(e.rd.from && e.rd.from.target) || e.rd.redirect === 'target';   // read/prevent_damage.js
  const t = e && e.target;
  if (!t) return false;
  if (e.rd && e.rd.gy && e.rd.form) return !!e.rd.targeted;      // P19: graveyard returns read once (read/reanimate.js)
  const words = (e.text || '') + ' ' + ((t.object && t.object.text) || '');
  if (/\btargets?\b/i.test(words)) return true;
  // "Mill four cards, then put up to two land cards from among them into your hand" (Silvan Rally): chosen on resolution
  if (FROM_REVEALED.test(String(e.text || ''))) return false;
  // "…then you may return a creature card from your graveyard to your hand" (Dig Up the Body): chosen on resolution, not a target
  if (/\b(?:return|put) (?:a|an|one) [a-z ]*?cards? from your graveyard\b/i.test(String(e.text || ''))) return false;
  // "Destroy those creatures instead" (Twinstrike): the ones an earlier clause targeted, not targets of its own.
  // ("that entered the battlefield this turn" / "that was dealt damage this turn" is a relative clause on a target of its own, Octomancer)
  const ot = String((t.object && t.object.text) || '').trim();
  if (/^(?:those|that|these|this|the|it|them)\b/i.test(ot) && !/^that (?:entered|was|were|is|are|has|had|dealt|attacked|blocked|died|came)\b/i.test(ot)) return false;
  return !!t.n_targets;
}
/** An effect whose sentence starts "It …" / "That creature …" and names no target of its own. */
function isAnaphor(e) { const t = String((e && e.text) || '').trim().replace(/^[a-z][a-z' -]* — /i, '');   /* a mode's name first (Jin Sakai's "Standoff — It …") */ return /^(it|that creature)\b/i.test(t) && !/\btarget\b/i.test(t); }
// ── changing a spell's target (Redirect Lightning, Deflecting Swat; 115.7) ──────────────────────────────────
// A target is a permanent (ctx.picked) or a player (ctx.tpPick for the AI's "target player", ctx.anyPick for a live any-target
// pick). A player as a new target is { player: <Game> }.
const isPlayerAim = x => !!(x && x.player);
/** A stack item's object: the spell, or an ability's source. */
const stackObj = it => (it && (it.obj || it.src)) || null;
const aimName = (g, x) => (isPlayerAim(x) ? x.player.name : (x.home && x.home !== g ? x.home.name + "'s " : '') + x.def.name);
/** How many targets the stack item has (objects and players). */
function targetCount(it) {
  const c = it.ctx || {}; let n = 0;
  if (c.picked) for (const [k, xs] of c.picked) for (const x of xs) if (x && !(c.anyPick && c.anyPick.has(k) && !(c.anyPick.get(k) || {}).obj)) n++;
  if (c.tpPick) for (const [k, p] of c.tpPick) if (p && !(c.tpFollow && c.tpFollow.has(k))) n++;
  if (c.anyPick) for (const [k, p] of c.anyPick) if (p && (p.opp || p.self) && !(c.tpPick && c.tpPick.has(k))) n++;
  return n;
}
/** The player a { self } / { opp } pick of the stack item's controller means. */
const pickGame = (ig, p) => (p ? (p.self ? ig : p.opp ? p.opp.game : null) : null);
/** Kinds of target an effect's words allow (any target / target creature or player / target player …). */
function aimKinds(e) {
  const t = String((e && e.text) || '').toLowerCase() + ' ' + String((e && e.target && e.target.object && e.target.object.text) || '').toLowerCase(), who = e && e.target && e.target.who;
  if (/\bany (?:other )?target\b/.test(t) || (who === 'any' && !(e.target && e.target.object) && !t.trim())) return { players: 'all', creatures: true, walkers: true, battles: true };
  const m = /\btarget ((?:creature|player|opponent|planeswalker|battle)(?:(?:,? or |, )(?:creature|player|opponent|planeswalker|battle))*)\b/.exec(t);
  if (m && /\bplayer\b|\bopponent\b/.test(m[1])) return { players: /\bplayer\b/.test(m[1]) ? 'all' : 'opps', creatures: /\bcreature\b/.test(m[1]), walkers: /\bplaneswalker\b/.test(m[1]), battles: /\bbattle\b/.test(m[1]) };
  return { players: who === 'target_opponent' ? 'opps' : 'all', creatures: false, walkers: false, battles: false };
}
/** Words that allow players and permanents alike ("any target", "target creature or player", or an IR any-target with no words). */
const anyWords = k => /\bany (?:other )?target\b|\btarget (?:creature|player|opponent|planeswalker|battle)(?:,? or )/i.test(String(k.text || '') + ' ' + String((k.target && k.target.object && k.target.object.text) || '') + (k.target && k.target.who === 'any' && !k.target.object ? ' any target' : ''));
/** Players the controller `ig` of a spell may target with it: living, and (an opponent) without hexproof. */
function playerCands(ig, k) { return ig.table.games.filter(h => !h.eliminated && (h === ig ? k.players === 'all' && !h.playerShroud() : !h.playerHexproof(ig))).map(h => ({ player: h })); }
/** Each target of the stack item that could change: { k, was, cands } (cands: other legal targets for that spell). */
function retargetAims(g, it) {
  const c = it.ctx || {}, ig = it.g, T = g.table, out = [];
  if (!c || !ig) return out;
  const so = stackObj(it);
  // a permanent of a kind the words allow: "any target" = creature, planeswalker or battle; else the effect's own filter
  const kindOk = (k, o) => { const kk = aimKinds(k); if (!(kk.creatures || kk.walkers || kk.battles) || !anyWords(k)) return true; return (kk.creatures && (o.home || ig).isCreature(o)) || (kk.walkers && o.def.types.has('planeswalker')) || (kk.battles && o.def.types.has('battle')); };
  const permCands = (k, was, f) => T.games.filter(h => !h.eliminated).flatMap(h => h.bf).filter(o => o !== was && o !== so && legalTarget(ig, o) && !hexFromBlocks(ig, o, so) && kindOk(k, o) && F.matches(ig, Object.assign({}, f || {}, { text: null, controller: (f && f.controller) || null }), o, so));
  if (c.picked) for (const [k, xs] of c.picked) {
    if (!k || !k.target || xs.length !== 1 || !xs[0] || xs[0].kind || xs[0].zone !== 'battlefield') continue;
    const was = xs[0], f = k.target.object || {};
    let cands = permCands(k, was, f);
    // damage to "any target" / "target creature or player" now on a permanent may move to a player too
    if (k.op === 'damage' && anyWords(k)) { const kk = aimKinds(k); if (kk.players) cands = cands.concat(playerCands(ig, kk).filter(x => kk.players === 'all' || x.player !== ig)); }
    out.push({ k, was, cands });
  }
  const playerAims = [];
  if (c.tpPick) for (const [k, p] of c.tpPick) if (p && !(c.tpFollow && c.tpFollow.has(k))) playerAims.push([k, p]);
  if (c.anyPick) for (const [k, p] of c.anyPick) if (p && (p.opp || p.self) && !(c.tpPick && c.tpPick.has(k))) playerAims.push([k, p]);
  for (const [k, p] of playerAims) {
    const wasG = pickGame(ig, p); if (!wasG) continue;
    const kk = aimKinds(k);
    let cands = playerCands(ig, kk).filter(x => x.player !== wasG && (kk.players === 'all' || x.player !== ig));
    if (k.op === 'damage' && (kk.creatures || kk.walkers || kk.battles)) cands = cands.concat(T.games.filter(h => !h.eliminated).flatMap(h => h.bf).filter(o => o !== so && legalTarget(ig, o) && !hexFromBlocks(ig, o, so) && ((kk.creatures && (o.home || ig).isCreature(o)) || (kk.walkers && o.def.types.has('planeswalker')) || (kk.battles && o.def.types.has('battle')))));
    out.push({ k, was: { player: wasG }, cands });
  }
  return out;
}
/** The AI's pick when it must change a target it doesn't care about: an opponent's thing (the spell's controller's first), else anything. */
function leastBad(g, it, cands) {
  const own = x => (isPlayerAim(x) ? x.player : (x.home || g)) === g;
  return cands.find(x => !own(x) && (isPlayerAim(x) ? x.player : x.home) === it.g) || cands.find(x => !own(x)) || cands[0];
}
/** Move the stack item's target `k` from `was` to `to` (a permanent or { player }). */
function setRetarget(g, pick) {
  const { it, k, was, to } = pick, c = it.ctx, ig = it.g;
  const asPick = h => (h === ig ? { self: true } : { opp: ig.opps.find(p => p.game === h) });
  if (isPlayerAim(to)) {
    if (c.picked) c.picked.delete(k);
    const inTp = !!(c.tpPick && c.tpPick.has(k));
    if (inTp) c.tpPick.set(k, asPick(to.player));
    if (!inTp || (c.anyPick && c.anyPick.has(k))) (c.anyPick = c.anyPick || new Map()).set(k, asPick(to.player));   // (a damage target is kept in both)
  } else {
    (c.picked = c.picked || new Map()).set(k, [to]); notePick(to, c);
    if (c.tpPick && c.tpPick.has(k)) c.tpPick.delete(k);
    if ((c.anyPick && c.anyPick.has(k)) || isPlayerAim(was)) (c.anyPick = c.anyPick || new Map()).set(k, { obj: to });
    if (c.announced) c.announced.add(k);
  }
  if (!isPlayerAim(was) && c.aimed && c.aimed.includes(was)) c.aimed = isPlayerAim(to) ? c.aimed.filter(o => o !== was) : c.aimed.map(o => (o === was ? to : o));
  g.note(`    ${stackObj(it).def.name}${it.kind === 'spell' ? '' : "'s ability"} now targets ${aimName(g, to)} (was ${aimName(g, was)})`);
  if (!isPlayerAim(to)) ig.becameTargets([to], it.kind === 'spell' ? it.obj : null, c);   // the new target becomes a target of that spell or ability
}
/** "Permanents you control gain hexproof" (Surge of Salvation): every permanent of the filter, not only creatures. */
// T156: also a TARGETED keyword grant whose object names only noncreature permanent types ("Target permanent gains hexproof and
// indestructible", Blacksmith's Skill): a Sol Ring is a legal target, and the grant must land on it (before, creatures only: nothing)
const permWide = e => { const f = e && e.target && e.target.object; const ts = ((f && f.types) || []).map(x => String(x).toLowerCase());
  return !!(f && ts.length && (f.all ? ts.includes('permanent') : ts.some(x => /^(permanent|artifact|enchantment|land|planeswalker|battle)$/.test(x)) && ts.every(x => /^(creature|permanent|artifact|enchantment|land|planeswalker|battle)$/.test(x)))); };
// (T165: "Target artifact or creature gains indestructible" (Reroute Systems): a noncreature artifact is a legal target too)
/**
 * Where put_counter's counters go, for the forms whose "on what" the reader named (rd.onto): this permanent, the permanent
 * the trigger is about, what the effect before it targeted or made, or targets (chosen on the stack: a move's "second
 * target" is never its first one).
 */
function counterOnto(g, e, ctx, rd, kind) {
  const on = o => o && o.zone === 'battlefield';
  if (rd.onto === 'self') return ctx.announcing ? [] : [ctx.src].filter(on);
  if (rd.onto === 'evt') return ctx.announcing ? [] : [ctx.evt && ctx.evt.obj].filter(on);
  if (rd.onto === 'aimed') return ctx.announcing ? [] : (ctx.aimed || []).filter(on);
  if (rd.onto === 'last') return ctx.announcing ? [] : (ctx.last || []).filter(on);
  const f = (e.target && e.target.object) || { types: ['permanent'] };
  if (rd.form === 'move_to' && rd.from === 'prev') {
    const prev = ctx.prevEff, firstPick = prev && ctx.picked ? ctx.picked.get(prev) || [] : [];
    return chosen(g, e, ctx, () => {
      const any = Object.assign({}, f, { controller: null, up_to: null, other: null });
      const cands = (f.controller === 'opp' ? [] : g.bf).concat(f.controller === 'you' ? [] : g.foreignBf())
        .filter(o => !firstPick.includes(o) && (!f.other || o !== ctx.src) && F.matches(o.home || g, any, o, ctx.src) && legalTarget(g, o, ctx));
      if (!cands.length) return [];
      if (g.isHuman) return g.pilot.chooseOwnTargets(g, cands, 1, { op: 'put_counter', src: ctx.src });
      // the AI: counters that hurt go to an opponent's permanent, the others to its own
      const from = firstPick[0], bad = from ? Object.entries(from.counters || {}).some(([k, v]) => v > 0 && HARM_COUNTERS.has(k)) && !g.isForeign(from) : false;
      const pool = cands.filter(o => (bad ? g.isForeign(o) : !g.isForeign(o)));
      const best = (pool.length ? pool : cands).slice().sort((a, b) => ((b.home || g).isCreature(b) - (a.home || g).isCreature(a)) || ((b.home || g).chars(b).power - (a.home || g).chars(a).power));
      const cr = best.filter(o => (o.home || g).isCreature(o)), offer = cr.length ? cr : best;      // a creature, when there is one
      return (g.pilot.chooseOwnTargets(g, offer, 1, { op: 'put_counter', src: ctx.src }) || []).filter(o => offer.includes(o)).slice(0, 1);
    });
  }
  return wideCounterTargets(g, e, ctx, kind || '', false) || ownTargets(g, e, ctx, { creatures: false, selfAny: true, anyController: true });
}
/**
 * The first half of a move ("Move a counter from target permanent you control onto a second target permanent", 122.6):
 * the remove_counter the reader marked (e.rdMove). Its target is chosen on the stack; as it resolves, if either target is
 * gone or illegal, nothing moves (the Nesting Grounds ruling). The counters taken go to ctx.moved for the put after it.
 */
function moveFrom(g, e, ctx) {
  const mv = e.rdMove, nx = ctx.next, f = e.target && e.target.object;
  const has = o => Object.entries(o.counters || {}).some(([k, v]) => v > 0 && (!mv.kind || k === mv.kind));
  let from;
  if (f && e.target.n_targets) {
    const picks = chosen(g, e, ctx, () => {
      const any = Object.assign({}, f, { controller: null, up_to: null, other: null });
      const cands = (f.controller === 'opp' ? [] : g.bf).concat(f.controller === 'you' ? [] : g.foreignBf())
        .filter(o => (!f.other || o !== ctx.src) && F.matches(o.home || g, any, o, ctx.src) && legalTarget(g, o, ctx) && has(o));
      if (!cands.length) return [];
      const p = g.pilot.chooseCounterRemoval ? g.pilot.chooseCounterRemoval(g, cands, ctx.src) : cands[0];
      return [cands.includes(p) ? p : cands[0]];
    });
    if (ctx.announcing) return false;
    from = picks[0];
  } else {
    if (ctx.announcing) return false;
    from = ctx.src;                                  // "move a counter from this artifact" (Agent's Toolkit)
  }
  ctx.moved = null;
  if (!from || from.zone !== 'battlefield') return false;
  // the second target, chosen on the stack: still there and legal, or nothing moves
  // (T6: "… onto Goldberry" / "onto this creature": no second target; the counters go onto the source, and "of each kind not on
  // Goldberry" is judged against it)
  const ontoSelf = !!(nx && nx.rd && nx.rd.form === 'move_to' && nx.rd.onto === 'self');
  // T81: "… onto that creature" (Agent's Toolkit, Gatewatch Beacon): the trigger's creature, not a target (counterOnto 'evt'); before,
  // the empty announced pick made every such move do nothing, silently
  const ontoEvt = !!(nx && nx.rd && nx.rd.form === 'move_to' && nx.rd.onto === 'evt');
  if (ontoEvt && !(ctx.evt && ctx.evt.obj && ctx.evt.obj.zone === 'battlefield')) return false;
  const toPicks = !ontoSelf && !ontoEvt && nx && ctx.picked && ctx.announced && ctx.announced.has(nx) ? ctx.picked.get(nx) || [] : null;
  if (toPicks && !toPicks.some(o => o.zone === 'battlefield' && legalTarget(g, o, ctx))) return false;
  const to = ontoSelf ? ctx.src : ontoEvt ? ctx.evt.obj : toPicks && toPicks[0];
  const have = Object.entries(from.counters || {}).filter(([k, v]) => v > 0 && (!mv.kind || k === mv.kind));
  if (!have.length) return false;
  let plan;
  if (mv.amount === 'all') plan = have;
  else if (mv.amount === 'each_missing') plan = have.filter(([k]) => !(to && (to.counters || {})[k] > 0)).map(([k]) => [k, 1]);
  else if (mv.amount === 'one' || mv.amount === 'n') {
    const n = mv.amount === 'one' ? 1 : F.quantity(g, e.n, ctx, 1);
    if (n == null) return skip(g, ctx, 'counters to move: ' + ((e.n && e.n.formula) || e.text || ''));
    const k = mv.kind || (have.length === 1 ? have[0][0] : (g.pilot.chooseCounterKind ? g.pilot.chooseCounterKind(g, from, have.map(x => x[0]), 'move') : have[0][0]));
    plan = [[k, Math.min(n, (from.counters || {})[k] || 0)]];
  } else plan = g.pilot.chooseCountersToMove ? g.pilot.chooseCountersToMove(g, from, to, have, ctx.src) : have;   // any number / one or more
  const bundle = {};
  for (const [k, m0] of plan || []) { const m = Math.min(m0, (from.counters || {})[k] || 0); if (m > 0) { from.counters[k] -= m; bundle[k] = (bundle[k] || 0) + m; } }
  if (mv.amount === 'some' && !Object.keys(bundle).length) { const [k] = have[0]; from.counters[k]--; bundle[k] = 1; }   // "one or more": at least one
  if (!Object.keys(bundle).length) return false;
  (from.home || g).dirty(); if (g.table) g.table.crossDirty = true;
  ctx.moved = { bundle, from };
  return true;
}
/** rd.form 'another_kind': a counter of a kind already on the permanent (or player) — see read/put_counter.js. */
function anotherKind(g, e, ctx, rd, by) {
  const f = (e.target && e.target.object) || { types: ['permanent'] };
  const kindsOn = o => Object.entries(o.counters || {}).filter(([, v]) => v > 0).map(([k]) => k);
  const pKinds = h => Object.entries(Object.assign({}, h.you.pcounters || {}, h.you.poison ? { poison: h.you.poison } : {})).filter(([, v]) => v > 0).map(([k]) => k);
  if (rd.scope === 'one' || rd.scope === 'each') {
    // the target: a permanent with a counter on it, or (rd.players) a player with one
    const any = Object.assign({}, f, { controller: null, up_to: null, text: null });
    const perms = () => g.bf.concat(g.foreignBf()).filter(o => (!f.types || F.matches(o.home || g, any, o, ctx.src)) && (f.controller !== 'you' || !g.isForeign(o)) && legalTarget(g, o, ctx) && kindsOn(o).length);
    if (ctx.announcing) {
      const ps = perms(), pl = rd.players && g.table ? g.table.games.filter(h => !h.eliminated && pKinds(h).length) : [];
      if (!ps.length && !pl.length) return false;
      const pick = g.pilot.chooseCounterTarget ? g.pilot.chooseCounterTarget(g, ps, pl, ctx.src, rd.orRemove) : ps[0] || pl[0];
      if (pick && pick.you) (ctx.ckPlayer = ctx.ckPlayer || new Map()).set(e, pick);
      else if (pick) chosen(g, e, ctx, () => [pick]);
      return false;
    }
    const pl = ctx.ckPlayer && ctx.ckPlayer.get(e);
    if (pl) {
      if (pl.eliminated) return false;
      const ks = pKinds(pl); if (!ks.length) return false;
      const pickK = rd.scope === 'each' ? ks : [g.pilot.chooseCounterKind ? g.pilot.chooseCounterKind(g, ctx.src, ks, 'another') : ks[0]];
      let any = false; for (const k of pickK) any = pl.givePlayerCounter(k, 1, by) > 0 || any;
      return any;
    }
    const o = chosen(g, e, ctx, () => perms().slice(0, 1))[0];
    if (!o) return false;
    const ks = kindsOn(o); if (!ks.length) return false;
    const pickK = rd.scope === 'each' ? ks : [g.pilot.chooseCounterKind ? g.pilot.chooseCounterKind(g, o, ks, 'another') : ks[0]];
    const h = o.home || g, b = {};
    for (const k of pickK) {
      const add = !rd.orRemove || !g.pilot.chooseAddOrRemove || g.pilot.chooseAddOrRemove(g, o, k, ctx.src) !== 'remove';
      if (add) b[k] = 1; else { h.addCounter(o, k, -1); g.note(`    removes a ${k} counter from ${o.def.name}`); }
    }
    if (Object.keys(b).length) h.putCounters(o, b, by);
    g.sba();
    return true;
  }
  if (rd.scope === 'courier') {
    // "choose a counter on a permanent you control. Put a counter of that kind on target permanent you control if it doesn't
    // have a counter of that kind on it" (Aven Courier): the kind is chosen as it resolves; the target on the stack.
    const ts = ownTargets(g, e, ctx, { creatures: false, selfAny: true, anyController: false });
    if (ctx.announcing) return false;
    const o = ts.find(x => x.zone === 'battlefield'); if (!o) return false;
    const ks = [...new Set(g.bf.flatMap(kindsOn))].filter(k => !((o.counters || {})[k] > 0));
    if (!ks.length) return false;
    const k = g.pilot.chooseCounterKind ? g.pilot.chooseCounterKind(g, o, ks, 'another') : ks[0];
    (o.home || g).putCounters(o, { [k]: 1 }, by);
    return true;
  }
  if (ctx.announcing) return false;
  if (rd.scope === 'each_other') {
    // "Choose a kind of counter on a creature you control. Put a counter of that kind on each other creature you control."
    const cs = g.bf.filter(o => g.isCreature(o)), ks = [...new Set(cs.flatMap(kindsOn))];
    if (!ks.length) return false;
    const k = g.pilot.chooseCounterKind ? g.pilot.chooseCounterKind(g, ctx.src, ks, 'another') : ks[0];
    const has = cs.filter(o => (o.counters || {})[k] > 0);
    const keep = has.length === 1 ? has[0] : null;     // the creature it was chosen on is not "each other"; with several, the first
    for (const o of cs) if (o !== (keep || has[0])) g.putCounters(o, { [k]: 1 }, by);
    return true;
  }
  if (rd.scope === 'pets') {
    // Exotic Pets: for each kind of counter among creatures you control, a counter of that kind on one of the Fish just made.
    const fish = (ctx.last || []).filter(o => o.zone === 'battlefield');
    if (!fish.length) return false;
    const ks = [...new Set(g.bf.filter(o => g.isCreature(o)).flatMap(kindsOn))];
    for (const k of ks) { const o = fish.length > 1 && g.pilot.chooseCreatures ? (g.pilot.chooseCreatures(g, fish, 1, 'counters', ctx)[0] || fish[0]) : fish[0]; g.putCounters(o, { [k]: 1 }, by); }
    return ks.length > 0;
  }
  return skip(g, ctx, 'put_counter: another counter of that kind (' + rd.scope + ')');
}
/** Counters that hurt the permanent they are put on (a -1/-1 counter shrinks it, a stun counter keeps it tapped). */
const HARM_COUNTERS = new Set(['-1/-1', 'stun']);
/**
 * put_counter's permanents beyond the controller's own (ownTargets): "each creature" is every player's (Black Sun's
 * Zenith), and a harmful counter on "target creature" is aimed at an opponent's (Contagion Clasp, Yawgmoth): the person is
 * offered every legal one. Null when the effect is one ownTargets reads ("you control", "this creature", a beneficial
 * counter on a target, "each creature target player controls").
 */
function wideCounterTargets(g, e, ctx, kind, isPT) {
  const f = e.target && e.target.object;
  if (!g.table || !f || f.or_self) return null;
  const any = Object.assign({}, f, { controller: null, all: null, up_to: null });
  const fits = o => o.zone === 'battlefield' && (!isPT || (o.home || g).isCreature(o)) && F.matches(o.home || g, any, o, ctx.src);
  // "…on each creature target player controls" (Contagion Engine): the player chosen as it went on the stack (runList: ctx.tpNow).
  if (f.all && ctx.tpNow) { if (ctx.announcing) return []; const h = ctx.tpNow.self ? g : ctx.tpNow.opp && ctx.tpNow.opp.game; return h ? h.bf.filter(fits) : []; }
  if (f.controller === 'you' || (e.target.who && e.target.who !== 'any')) return null;
  const pool = () => (f.controller === 'opp' ? [] : g.bf).concat(g.foreignBf()).filter(fits);
  if (f.all) { if (ctx.announcing) return []; return pool(); }
  if (!(e.target.n_targets && (HARM_COUNTERS.has(kind) || f.controller === 'opp'))) return null;
  const n = e.target.n_targets;
  const ts = chosen(g, e, ctx, () => {
    const cands = pool().filter(o => legalTarget(g, o, ctx));
    if (!cands.length) return [];
    if (g.isHuman) return g.pilot.chooseEnemyTargets(g, cands, Math.min(n, cands.length), 'counters', () => cands);
    const foes = cands.filter(o => g.isForeign(o));
    if (foes.length) return g.pilot.chooseEnemyTargets(g, foes, Math.min(n, foes.length), 'counters', () => cands);
    return e.target.up_to || f.up_to ? [] : cands.slice(0, n);
  });
  return ctx.announcing ? [] : ts.filter(o => o.zone === 'battlefield' && legalTarget(g, o, ctx));
}
function ownTargets(g, e, ctx, opts) {
  const f = e.target && e.target.object;
  const who = e.target && e.target.who;
  const creatureOnly = !opts || opts.creatures !== false;
  // an explicit list (f.among: 'those creatures', radiance's sharers) may hold other players' permanents: those, wherever they are
  const pool = () => (f && f.among ? f.among.filter(o => o.zone === 'battlefield') : g.bf).filter(o => (!creatureOnly || (o.home || g).isCreature(o)));
  const untargeted = list => (ctx.announcing ? [] : list);
  if (f && f.controller === 'opp') return [];
  // "They gain first strike" / "attacking creatures get…" with no "target": every one of them.
  const everyOne = f && !f.all && !isBolster(e) && !(e.target && e.target.n_targets) && !/\btarget\b/i.test(e.text || '') && (/^(they|those creatures)\b/i.test((e.text || '').trim()) || /\bcreatures\b/i.test(f.text || ''));
  if (f && (f.all || everyOne)) return untargeted(pool().filter(o => F.matches(g, f, o, ctx.src, ctx.evt && ctx.evt.obj)));
  // "Target creature gets +3/+2 and gains trample" where the data gave the keyword grant no target and no words (Aloe
  // Alchemist): the creature the pump before it targeted, not the source.
  const bare = !f || (f.or_self && !f.types && !f.sub && !f.text);
  // "Equipped creature gets +2/+2 until end of turn" with no object in the data (Umezawa's Jitte): the creature it is on.
  if (!f && /^(?:equipped|enchanted) creature\b/i.test(String(e.text || '').trim()) && ctx.src && ctx.src.zone === 'battlefield')
    return untargeted(ctx.src.attachedTo && ctx.src.attachedTo.zone === 'battlefield' && (ctx.src.attachedTo.home || g).isCreature(ctx.src.attachedTo) ? [ctx.src.attachedTo] : []);
  // T152: "Creatures you control get +1/+0 until end of turn" with no object in the data (Castle Embereth): every creature you
  // control ("Other creatures you control": not the source). Before, the bare path below fell back to the source (a land): nothing.
  if (!f && /^(other )?creatures you control (?:get|gain|have)\b/i.test(String(e.text || '').trim()))
    return untargeted(pool().filter(o => !(/^other\b/i.test(String(e.text).trim()) && o === ctx.src)));
  if (bare) {
    // "it gets…" — the object the trigger is about, else the source itself.
    if (!f && ctx.evt && ctx.evt.obj && ctx.evt.obj.zone === 'battlefield' && ctx.evt.obj !== ctx.src && (!creatureOnly || g.isCreature(ctx.evt.obj))
        && /\b(it|that creature|that permanent)\b/i.test(e.text || ctx.parentText || '')) return untargeted([ctx.evt.obj]);
    // (T31: "Target creature gets +1/+1 … That creature gets an additional +4/+4 …" (Wild Might): the anaphor of a spell is what the
    // effect before it targeted, below; never the spell itself)
    if ((f || who === 'you' || who == null) && !(isAnaphor(e) && ctx.aimed && ctx.aimed.length)) return untargeted(ctx.src && ctx.src.zone === 'battlefield' && (!creatureOnly || g.isCreature(ctx.src) || (opts && opts.selfAny)) ? [ctx.src] : []);
  }
  // Wand of Orcus: "it (equipped creature) and Zombies you control": the creature it is attached to, and every one of the others.
  if (f && /^it \((?:equipped|enchanted) creature\) and [a-z]+s you control$/i.test(String(f.text || '').trim()) && f.sub && f.sub.length) {
    const host = ctx.src && ctx.src.attachedTo && ctx.src.attachedTo.zone === 'battlefield' ? [ctx.src.attachedTo] : [];
    const rest = g.bf.filter(o => g.isCreature(o) && !host.includes(o) && F.matches(g, { sub: f.sub, types: ['creature'] }, o, ctx.src));
    return untargeted(host.concat(rest));
  }
  if (f && /\b(equipped|enchanted) (creature|permanent)\b/i.test(f.text || '')) return untargeted(ctx.src && ctx.src.attachedTo ? [ctx.src.attachedTo] : []);
  // "…on the creature that entered" (Tribute to the World Tree): the trigger's own creature, not a target.
  if (f && /^the (creature|permanent|artifact|land) that entered$/i.test(String(f.text || '').trim())) return untargeted(ctx.evt && ctx.evt.obj && ctx.evt.obj.zone === 'battlefield' ? [ctx.evt.obj] : []);
  // "…onto that planeswalker" in an ability that targets nothing: the permanent the trigger is about.
  if (ctx.trigger && ctx.evt && ctx.evt.obj && ctx.evt.obj.zone === 'battlefield' && !/\btarget\b/i.test(ctx.abilityText || '')
      && /\bthat (creature|planeswalker|permanent|artifact|enchantment|land)\b/i.test(e.text || '') && !g.isForeign(ctx.evt.obj) && F.matches(g, f, ctx.evt.obj, ctx.src, ctx.evt.obj)) return untargeted([ctx.evt.obj]);
  // "Whenever a creature you control attacks alone, it gains double strike" (Rafiq, Battlegrace Angel): "it" is the
  // creature the trigger is about, even where the IR filed a target filter for it; nothing is targeted.
  if (ctx.trigger && ctx.evt && ctx.evt.obj && ctx.evt.obj !== ctx.src && (isAnaphor(e) || (!e.text && /^whenever [^,]+, (it|that creature) [a-z]+s\b/i.test(String(ctx.abilityText || '').trim()))) && !/\btarget\b/i.test(ctx.abilityText || '') && !(ctx.aimed && ctx.aimed.length)
      && F.matches(g, f, ctx.evt.obj, ctx.src, ctx.evt.obj)) return untargeted(ctx.evt.obj.zone === 'battlefield' && !g.isForeign(ctx.evt.obj) ? [ctx.evt.obj] : []);
  // "Put a +1/+1 counter on target creature. It gains flying until end of turn." (Ms. Bumbleflower): "it" is what the
  // effect before it targeted, not a second target.
  if (isAnaphor(e) && ctx.aimed && ctx.aimed.length) { const was = ctx.aimed; return chosen(g, e, ctx, () => was.filter(o => o.zone === 'battlefield')); }
  // "Another target creature you control gains toxic 1 and hexproof from that color" (Skrelv): the data split one target
  // into two effects, the second with no words. An ability whose text says "target" once has one target: the same one.
  // (also a clause of the same sentence the data gave its own words: "Put two +1/+1 counters and a flying counter on target
  // creature", Kheru Goldkeeper's Renew)
  if ((!e.text || /^and\b/i.test(String(e.text).trim())) && ctx.aimed && ctx.aimed.length && ((ctx.abilityText || '').match(/\btarget\b/gi) || []).length === 1) { const was = ctx.aimed; return chosen(g, e, ctx, () => was.filter(o => o.zone === 'battlefield')); }
  // "Otherwise, put a +1/+1 counter on a creature you control" (Primal Empathy): a trigger whose text never says "target",
  // where the data gave a wordless effect a target anyway. Not a target (115.1): chosen as it resolves, by its controller.
  if (ctx.trigger && !e.text && f && !f.all && e.target && e.target.n_targets && (!who || who === 'you') && f.controller === 'you' && String(ctx.abilityText || '').trim() && !/\btargets?\b/i.test(ctx.abilityText || '')) {
    if (ctx.announcing) return [];
    const cands = pool().filter(o => F.matches(g, f, o, ctx.src, ctx.evt && ctx.evt.obj));
    if (!cands.length) return [];
    const n = Math.min(e.target.n_targets, cands.length);
    return (g.pilot.chooseCreatures(g, cands, n, e.op === 'put_counter' ? 'counters' : 'pump', ctx) || []).filter(o => cands.includes(o)).slice(0, n);
  }
  return chosen(g, e, ctx, () => {
    // "Put … counters on target creature" with no controller named (opts.anyController): any creature on the table is a legal
    // target (115.1); the person is offered all of them. The AI still picks among its own.
    const wide = opts && opts.anyController && g.isHuman && g.table && f && !f.controller && who === 'any' && isTargeted(e);
    // (every candidate, the person's own included, passes the target's own filter: Animal Sanctuary, The Ozolith)
    const cands = (wide ? pool().concat(g.foreignBf().filter(o => (!creatureOnly || (o.home || g).isCreature(o)) && F.matches(o.home || g, Object.assign({}, f, { controller: null }), o, ctx.src) && legalTarget(g, o, { src: ctx.src }))) : pool()).filter(o => (wide && g.isForeign(o)) || (F.matches(g, f, o, ctx.src, ctx.evt && ctx.evt.obj) && (!isTargeted(e) || legalTarget(g, o, { src: ctx.src }))));   // a target it can legally have (protection from the source: 702.16b)
    if (!cands.length) return [];
    const n = (e.target && e.target.n_targets) || 1;
    // Cast in response to help one particular permanent.
    if (ctx.want && n === 1 && cands.includes(ctx.want)) return (ctx.aimed = [ctx.want]);
    return (ctx.aimed = g.pilot.chooseCreatures(g, cands, n, e.op, ctx));
  });
}

// "Double the power and toughness of each creature you control until end of turn" (Unnatural Growth, Zopandrel), "double
// target creature's power" (Bulk Up), "double the power of each other creature you control" (God-Eternal Rhonas): each gets
// +X/+Y where X/Y are its power and toughness as this resolves (701.10b; tripling +2X/+2Y, 701.11b). A negative value doubled: it gets -X where X is
// how far below 0 it is (701.10c), i.e. +value in both cases. Read by read/pump.js (rd.double).
const PUMP_OF = new WeakMap();      // a set_pt effect read as a pump: one stable copy, so its announced target is found again
function doublePT(g, e, ctx, rd) {
  const d = rd.double, each = d.scope === 'each' || d.scope === 'each_other';
  if (ctx.announcing && d.scope !== 'one') return false;
  const pe = PUMP_OF.get(e) || (PUMP_OF.set(e, Object.assign({}, e, { op: 'pump' })), PUMP_OF.get(e));
  if (ctx.announcing) { ctx.announced.add(pe); ownTargets(g, pe, ctx); if (ctx.picked.has(pe)) ctx.picked.set(e, ctx.picked.get(pe)); return false; }
  const f = e.target && e.target.object, fl = f && (f.types || f.sub) ? Object.assign({}, f, { all: null }) : null;
  const src = ctx.src, host = src && src.attachedTo && src.attachedTo.zone === 'battlefield' ? src.attachedTo : null;
  const targets = each ? g.bf.filter(o => g.isCreature(o) && !(d.scope === 'each_other' && o === src) && (!fl || F.matches(g, fl, o, src)))
    : d.scope === 'self' ? (src && src.zone === 'battlefield' && (src.home || g) === g ? [src] : [])
    : d.scope === 'host' ? (host ? [host] : [])
    : ownTargets(g, pe, ctx);
  let k = 0;
  for (const o of targets) {
    const ch = g.chars(o);
    // doubled N times over: (2^N - 1) times its power (Exponential Growth, X times)
    const times = d.times === 'x' ? Math.max(0, ctx.x || 0) : (d.times || 1), mult = d.times ? Math.pow(2, times) - 1 : (d.k || 1);
    const p = d.power ? mult * ch.power : 0, t = d.toughness ? mult * ch.toughness : 0;
    if (p || t) { g.addMod(o, { p, t, until: rd.until, by: g }); k++; }
  }
  if (k) g.note(`    double the ${d.power && d.toughness ? 'power and toughness' : d.power ? 'power' : 'toughness'} of ${k} creature${k > 1 ? 's' : ''}`);
  return k > 0;
}
const untilOf = e => (e.duration === 'permanent' || e.duration === 'while_condition' ? 'permanent' : e.duration === 'until_your_next_turn' ? 'next_turn' : 'eot');


// ── draw (P4): the handler reads e.rd only (read/draw.js). A draw is one card at a time, each its own event (121.2,
// Game#draw); "put N of them into your hand" is not a draw (121.1); drawing from an empty library loses at the next
// state-based check (704.5b, Game#sba). ──
const RD_DRAW = require('./read/draw');
const drawRead = (e, ctx) => e.rd && e.rd.form ? e.rd : RD_DRAW.read(e, ctx && ctx.rec ? ctx.rec.a : null, ctx && ctx.src && ctx.src.def);
/** A player as a draw sees one: `g` itself, or an opponent record of g.opps. */
function seatOfGame(g, h) { if (!h) return null; if (h === g) return g; if (h.game) return h.dead ? null : h; const p = (g.opps || []).find(o => o.game === h); return p && !p.dead ? p : null; }
const seatGame = (g, s) => (s === g ? g : s && s.game) || null;
/** Seats in turn order from the active player (101.4: "each player" acts in APNAP order). */
function apnap(g, seats) {
  const T = g.table; if (!T) return seats;
  const order = T.games, a = Math.max(0, order.indexOf(T.active || g));
  const rank = s => { const i = order.indexOf(seatGame(g, s)); return i < 0 ? 99 : (i - a + order.length) % order.length; };
  return seats.slice().sort((x, y) => rank(x) - rank(y));
}
/** "That player": the opponent the ability chose, the target player picked for it, the cursed player, else the event's player. */
function thatSeat(g, e, ctx, rd) {
  if (rd.thatIs === 'chosen' && g.table) return chooseOppNow(g, e, ctx);
  if (rd.thatIs === 'defending') { const d = F.defendingGame(g, ctx.src, ctx.evt && ctx.evt.obj); if (d && d !== 'many') return seatOfGame(g, d); }   // T114 (read/lose_life.js)
  if (rd.thatIs === 'attacker') { const ev = ctx.evt; if (!ev) return null; if (ev.obj && ev.obj.home) return seatOfGame(g, ev.obj.home); return ev.controller === 'opp' ? (ev.opp && !ev.opp.dead ? ev.opp : null) : g; }   // "that attacking player" (Curse of Chaos)
  const pick = (ctx.tpPick && ctx.tpPick.get(e)) || (ctx.tpFollow && ctx.tpFollow.get(e));
  if (pick) return pick.self ? g : pick.opp && !pick.opp.dead ? pick.opp : null;
  const ep = ctx.src && ctx.src.enchantsPlayer;
  if (ep) return seatOfGame(g, ep);
  if (ctx.evt && ctx.evt.opp) return ctx.evt.opp.dead ? null : ctx.evt.opp;
  if (ctx.evt) return ctx.evt.controller === 'opp' ? null : g;
  if (g.thatOpp && !g.thatOpp.dead) return g.thatOpp;
  // T126: a spell or activated ability with no player of its own: "that player / that opponent" is the controller of the
  // permanent it targeted ("Goad target creature an opponent controls. That player draws a card", Red Death; "Gain control of
  // target nonland permanent an opponent controls. That opponent draws three cards", Rules of Acquisition): the one who
  // controlled it (its controller before this ability took it: Game#takeControl's stand-in keeps stolen.from)
  if (ctx.thatController) return seatOfGame(g, ctx.thatController);
  const o = !ctx.trigger && ctx.picked ? [...ctx.picked.values()].flat().find(x => x && x.def && !x.kind) : null;
  const h = o ? (o.stolen && o.stolen.from) || (o.zone === 'battlefield' ? o.home : null) : null;
  if (!h || h === g) { const st = o && g.bf.find(x => x.stolen && x.stolen.card === o); if (st && st.stolen.from && st.stolen.from !== g) return seatOfGame(g, st.stolen.from); }
  return h && h !== g ? seatOfGame(g, h) : null;
}
/** P25c (read/gain_control.js give): "that creature's / that source's controller" — the trigger event's object's controller
 *  (a creature that dealt combat damage to you) or the damage source's controller (damage-events.js sourceCtl), as a Game. */
function givePlayerOfEvt(g, ctx, rd) {
  if (!ctx.evt) return null;
  if (rd.to === 'evt_src_ctl') { const h = ctx.evt.sourceCtl; return h && !h.eliminated ? h : null; }
  const s = controllerSeat(g, ctx);
  return s === g ? g : s && !s.dead ? s.game : null;
}
const GIVE_RULE = new Set(['most_life', 'least_life', 'most_count', 'right']);
/** P25c: the player a rule picks (read/gain_control.js give, rd.to): the most / lowest life, who controls the most of a kind
 *  (rd.count), the player to your right (the living seat before yours in turn order: play passes to the left, 101.4).
 *  A tie: rd.tie 'choose' (the controller chooses among the tied: pilot.chooseTiedPlayer, human twin), else nobody. */
function givePlayerByRule(g, rd, o) {
  const T = g.table; if (!T) return null;
  const live = T.games.filter(h => !h.eliminated);
  if (rd.to === 'right') {
    const i = T.games.indexOf(g), n = T.games.length;
    for (let k = 1; k < n; k++) { const h = T.games[(i - k + n) % n]; if (!h.eliminated) return h; }
    return null;
  }
  const val = h => rd.to === 'most_count'
    ? h.bf.filter(x => x.zone === 'battlefield' && !x.phasedOut && (rd.count.type ? h.isCreature(x) : F.hasSub(h, x, rd.count.sub))).length
    : rd.to === 'least_life' ? -h.you.life : h.you.life;
  const best = Math.max(...live.map(val)), tied = live.filter(h => val(h) === best);
  if (tied.length === 1) return tied[0];
  if (rd.tie !== 'choose') { g.note(`    ${o ? o.def.name : 'it'}: players are tied, nobody gains control`); return null; }
  const seats = tied.map(h => seatOfGame(g, h)).filter(Boolean);
  const pick = g.pilot.chooseTiedPlayer ? g.pilot.chooseTiedPlayer(g, seats, o) : seats[0];
  return !pick ? null : pick === g ? g : pick.game;
}
/** The permanent "its controller" / "its owner" is about: what the effect removed or targeted, the event's object, else the source. */
function aboutObj(ctx) { if (ctx.removed) return ctx.removed; if (ctx.picked) for (const xs of ctx.picked.values()) if (xs && xs[0] && xs[0].def) return xs[0]; return (ctx.evt && ctx.evt.obj) || ctx.src || null; }
function controllerSeat(g, ctx) {
  if (ctx.thatController) return seatOfGame(g, ctx.thatController);
  if (!ctx.removed && ctx.evt && ctx.evt.obj && ctx.evt.controller === 'opp') return ctx.evt.opp && !ctx.evt.opp.dead ? ctx.evt.opp : null;
  const o = aboutObj(ctx);
  return seatOfGame(g, o && o.zone === 'battlefield' && o.home ? o.home : o && o.stolen && o.stolen.from ? o.stolen.from : g);
}
function ownerSeat(g, ctx) {
  const o = aboutObj(ctx);
  if (!o) return g;
  if (o.ownerCard && o.ownerCard.h) return seatOfGame(g, o.ownerCard.h);
  return seatOfGame(g, o.zone === 'battlefield' && o.home ? (o.stolen && o.stolen.from) || o.home : o.home || g);
}
/** The players an attack named "those players" was aimed at (Zurzoth): every player attacked by an attacker the trigger is about. */
function attackedSeats(g, ctx) {
  const subj = ctx.rec && ctx.rec.a && ctx.rec.a.trigger && ctx.rec.a.trigger.subject;
  const out = new Set();
  for (const [o, p] of (g.attackPlan || new Map())) if (p && !p.dead && o.zone === 'battlefield' && (!subj || F.matches(g, Object.assign({}, subj, { controller: null }), o, ctx.src))) out.add(p);
  if (!out.size && ctx.evt && ctx.evt.opp && !ctx.evt.opp.dead) out.add(ctx.evt.opp);
  return [...out];
}
/** T19: "Choose a player …" / "Choose a second player to draw a card. Then choose a third player to …" (Gluntch): not a
 *  target (115.1); the controller chooses as it resolves (pilot.choosePlayerFor, the person is asked). "A second / third
 *  player" (distinct) is a player not chosen before by this ability (ctx.chosenSeats); none left: nobody. A seat: g or an
 *  opponent record (its .game). */
function chosenSeat(g, ctx, distinct, why) {
  const was = ctx.chosenSeats || (ctx.chosenSeats = []);
  const ps = apnap(g, [g].concat(g.livingOpps())).filter(s => !distinct || !was.includes(s));
  if (!ps.length) { g.note(`    no other player to choose (${why})`); return null; }
  let s = g.pilot.choosePlayerFor ? g.pilot.choosePlayerFor(g, ps, why, ctx) : ps[0];
  if (!ps.includes(s)) s = ps[0];
  was.push(s);
  return s;
}
/** Who draws (rd.who), as seats. Several target players (rd.who 'target_players') were chosen as it went on the stack. */
function drawSeats(g, e, ctx, rd) {
  const pick = ctx.tpPick && ctx.tpPick.has(e) ? ctx.tpPick.get(e) : ctx.tpFollow && ctx.tpFollow.has(e) ? ctx.tpFollow.get(e) : undefined;
  const fromPick = p => !p ? [] : p.self ? (g.eliminated ? [] : [g]) : p.opp && !p.opp.dead ? [p.opp] : [];
  const all = () => apnap(g, [g].concat(g.livingOpps()));
  const one = s => (s ? [s] : []);
  switch (rd.who) {
    case 'you': return [g];
    case 'target_player': case 'target_opponent':
      if (pick !== undefined) return fromPick(pick);
      if (rd.who === 'target_player' && (!g.table || aiSelf(e, ctx))) return [g];
      return one(g.targetOpp());
    case 'each_player': return all();
    case 'each_other': if (rd.otherThan === 'that') { const t = thatSeat(g, e, ctx, rd); return t ? all().filter(s => s !== t) : []; } return apnap(g, g.livingOpps());
    case 'each_opponent': return apnap(g, g.livingOpps());
    case 'that': return one(thatSeat(g, e, ctx, rd));
    case 'controller': return one(controllerSeat(g, ctx));
    case 'owner': return one(ownerSeat(g, ctx));
    case 'opps_of': { const base = rd.of === 'controller' ? controllerSeat(g, ctx) : thatSeat(g, e, ctx, rd); return base ? all().filter(s => s !== base) : []; }
    case 'those': return apnap(g, attackedSeats(g, ctx));
    case 'you_and': {
      const also = rd.also === 'that' ? one(thatSeat(g, e, ctx, rd)) : rd.also === 'controller' ? one(controllerSeat(g, ctx)) : rd.also === 'target' ? fromPick(pick) : rd.also === 'those' ? attackedSeats(g, ctx) : g.livingOpps();
      return apnap(g, [g].concat(also.filter(s => s !== g)));
    }
    case 'chosen_opponent': { const o = g.livingOpps(); if (!o.length) return []; return one(g.pilot.chooseNamedOpp ? g.pilot.chooseNamedOpp(g, o, 'draws a card') : o[0]); }
    case 'chosen_player': return one(chosenSeat(g, ctx, rd.distinct, 'draws a card'));
    case 'target_players': return ((ctx.tpMulti && ctx.tpMulti.get(e)) || []).filter(p => playerLegal(g, p, ctx.src)).map(p => (p.self ? g : p.opp));
  }
  return null;
}
/** "Two target players each draw", "any number of target opponents each draw": chosen as it goes on the stack (601.2c). */
function announceTargetPlayers(g, e, ctx, rd) {
  if (ctx.tpMulti && ctx.tpMulti.has(e)) return;
  const c = rd.count || {};
  const legal = [{ self: true }].concat(g.livingOpps().map(o => ({ opp: o }))).filter(p => playerLegal(g, p, ctx.src) && !(c.opps && p.self) && !(c.other === 'you' && p.self) && !(c.other === 'that' && p.opp && ctx.evt && ctx.evt.opp === p.opp) && !(c.other === 'that' && p.self && ctx.src && ctx.src.enchantsPlayer === g));
  const max = c.any ? legal.length : Math.min(c.n || 1, legal.length), min = c.upTo || c.any ? 0 : max;
  const picks = g.pilot.chooseTargetPlayers ? g.pilot.chooseTargetPlayers(g, legal, min, max, ctx, e) : legal.slice(0, max);
  (ctx.tpMulti = ctx.tpMulti || new Map()).set(e, picks || []);
  if (ctx.announced) ctx.announced.add(e);
}
/** How many cards one seat draws. null when the number cannot be known (a gap). */
function drawCount(g, e, ctx, rd, seat) {
  const h = seatGame(g, seat) || g, hand = x => (x && x.you ? x.you.hand.length : (x && x.hand) || 0);
  if (rd.diff) {
    const d = rd.diff;
    if (d.vs === 'k') return Math.max(0, d.k - hand(h));
    if (d.vs === 'discarded') return Math.max(0, d.k - ((ctx.discardedN != null ? ctx.discardedN : (ctx.discarded || []).length) || 0));
    if (d.vs === 'that') { const dp = d.tgt && ctx.tpPick && ctx.tpPick.get(d); const t = d.tgt ? (dp && (dp.self ? g : dp.opp && !dp.opp.dead ? dp.opp : null)) : d.chosen && g.table ? chooseOppNow(g, e, ctx) : thatSeat(g, e, ctx, rd) || (ctx.tpPick && ctx.tpPick.get(e) && ctx.tpPick.get(e).opp); return t ? Math.max(0, hand(seatGame(g, t)) - hand(h)) : 0; }
    if (d.vs === 'most') { const most = Math.max(...[g].concat(g.livingOpps().map(o => o.game || o)).map(hand)); return Math.max(0, most - hand(h)); }
  }
  let n;
  if (rd.half === 'library') return Math.ceil(((h.you && h.you.library.length) || 0) / 2);
  if (rd.fromAmount === 'most') return ctx.amountBy ? Math.max(0, ...ctx.amountBy.values()) : (Number.isFinite(ctx.amount) ? ctx.amount : 0);
  if (rd.fromAmount === 'last' && ctx.amountBy && ctx.amountBy.has(seat)) n = ctx.amountBy.get(seat);
  else if (rd.fromAmount === 'last' && Number.isFinite(ctx.amount)) n = ctx.amount;
  else n = F.quantity(g, rd.n || e.n, ctx, 1);
  if (n == null || !Number.isFinite(n)) return null;
  return Math.max(0, n + (rd.plus || 0));
}
/** One seat draws n (Game#draw: one card at a time). Returns how many it drew. */
function seatDraws(g, seat, n, ctx) {
  if (n <= 0) return 0;
  const h = seatGame(g, seat);
  if (seat === g || h === g) g.draw(n, { src: ctx.src }); else g.oppDraw(seat, n);
  return n;
}
/** May this seat draw (rd.may)? The drawer decides, unless the words give the choice to another player (rd.chooser). */
function mayDraw(g, e, ctx, rd, seat, n) {
  if (!rd.may) return true;
  const h = seatGame(g, seat);
  // "You may have target opponent draw a card" (Alania): you decide
  if (rd.chooser === 'self' && seat !== g) return !!(g.pilot.letOppDraw && g.pilot.letOppDraw(g, seat, n, ctx));
  // "Target opponent / defending player may have you draw a card" (Bane, Shakedown Heavy): that player decides
  if (rd.chooser === 'other') {
    const pick = (rd.chooserPick && ctx.tpPick && ctx.tpPick.get(rd.chooserPick)) || (ctx.tpPick && ctx.tpPick.get(e));
    if (rd.chooserPick && !(pick && pick.opp)) return false;                     // no legal opponent was targeted
    const c = pick && pick.opp ? pick.opp : thatSeat(g, e, ctx, Object.assign({}, rd, { thatIs: null }));
    const ch = seatGame(g, c);
    return !!(ch && ch !== g && ch.pilot && ch.pilot.letOppDraw && ch.pilot.letOppDraw(ch, seatOfGame(ch, seatGame(g, seat) || g), n, ctx));
  }
  if (!h) return true;
  return !h.pilot.declineDraw(h, n);
}
/** Each seat's hand and creatures now (read/draw.js rdWatch: "each player who discarded / sacrificed … this way"). */
function watchSnap(g) {
  const m = new Map();
  for (const h of g.table ? g.table.games : [g]) m.set(h, { hand: h.you.hand.length, gy: h.you.graveyard.length, creatures: h.bf.filter(o => h.isCreature(o)).length });
  return m;
}
/** The seats that did it: by the snapshot (discarded: fewer cards in hand and more in the graveyard; sacrificed: fewer
 *  creatures), or asked now (rd.wheel: "each player may shuffle their hand and graveyard into their library"; rd.landDrop:
 *  "each player may put a land card from their hand onto the battlefield"), each player in turn order (101.4). */
function whoDid(g, e, ctx, rd, seats) {
  const all = apnap(g, [g].concat(g.livingOpps())), out = [];
  if (rd.watch) {
    const snap = ctx.watchSnap && ctx.watchSnap.seats;
    if (!snap) return out;
    for (const s of all) { const h = seatGame(g, s), b = h && snap.get(h); if (!b) continue;
      if (rd.watch === 'discarded' ? h.you.hand.length < b.hand && h.you.graveyard.length > b.gy : h.bf.filter(o => h.isCreature(o)).length < b.creatures) out.push(s); }
    return out;
  }
  const ask = (h, text, ai) => (h.pilot.chooseMay ? !!h.pilot.chooseMay(h, ctx, text) : ai);
  if (rd.wheel) {
    for (const s of all) {
      const h = seatGame(g, s); if (!h || h.eliminated) continue;
      const cards = h.you.hand.length + (rd.wheel.gy ? h.you.graveyard.length : 0);
      if (!ask(h, rd.wheel.gy ? 'you may shuffle your hand and graveyard into your library' : 'you may shuffle your hand into your library', h.you.hand.length <= 3)) continue;
      for (const o of h.you.hand.slice()) h.move(o, 'library');
      if (rd.wheel.gy) for (const o of h.you.graveyard.slice()) h.move(o, 'library');
      h.shuffle(h.you.library); g.note(`    ${h.name} shuffles ${cards} card${cards === 1 ? '' : 's'} into their library`);
      out.push(s);
    }
    if (COV.COV.on) for (const x of rd.covers || []) COV.paid(x, g);
    return out;
  }
  if (rd.landDrop) {
    for (const s of all) {
      const h = seatGame(g, s); if (!h || h.eliminated) continue;
      const land = h.you.hand.find(o => o.def.isLand);
      if (!land || !ask(h, 'you may put a land card from your hand onto the battlefield', true)) continue;
      const pick = (h.pilot.chooseCards ? (h.pilot.chooseCards(h, h.you.hand.filter(o => o.def.isLand), 1, 'battlefield', 'Choose a land card to put onto the battlefield') || [])[0] : null) || land;
      h.move(pick, 'battlefield'); g.note(`    ${h.name} puts ${pick.def.name} onto the battlefield`);
      out.push(s);
    }
    if (COV.COV.on) for (const x of rd.covers || []) COV.paid(x, g);
    return out;
  }
  return out;
}
function drawOp(g, e, ctx) {
  const rd = drawRead(e, ctx);
  if (!rd) return false;
  if (rd.unread) return skip(g, ctx, 'draw not read: ' + rd.unread);
  switch (rd.form) {
    case 'replace': return false;                                    // a replacement's own words: rules.js applies it to a draw
    case 'by': if (rd.by === 'reveal') return false; break;          // T175: read/reveal.js each_top_pick puts them into hand (Explore the Vastlands)
    case 'lesson': if (!ctx.announcing) g.note('    no Lesson card outside the game to reveal'); return false;
    case 'piles': return drawPiles(g, e, ctx, rd);
    case 'to_hand': return drawToHand(g, e, ctx, rd);
    case 'connive': return connive(g, e, ctx, rd);
    case 'recruit': return rummage(g, e, ctx, rd, 'recruit');
    case 'learn': return rummage(g, e, ctx, rd, 'learn');
    case 'steal_draws': {
      if (ctx.announcing) return false;
      const seats = drawSeats(g, e, ctx, rd) || [];
      for (const s of seats) { const h = seatGame(g, s); if (h) (h.drawSteals = h.drawSteals || []).push({ by: g, turn: g.table ? g.table.turnId() : g.turnKey, src: ctx.src }); }
      if (seats.length) g.note(`    until end of turn, ${seats.map(s => seatGame(g, s) ? seatGame(g, s).name : 'that player').join(', ')}'s draws are ${g.name}'s`);
      return seats.length > 0;
    }
  }
  if (rd.who === 'target_players' && ctx.announcing) { announceTargetPlayers(g, e, ctx, rd); return false; }
  if (ctx.announcing) return false;
  let seats = drawSeats(g, e, ctx, rd);
  if (!seats) return skip(g, ctx, 'draw: who draws, ' + rd.who);
  // "each player who …": only some of them
  if (rd.whoDid === 'controls') seats = seats.filter(s => { const h = seatGame(g, s) || g; return h.bf.some(o => F.matches(h, Object.assign({}, rd.controls, { controller: null }), o, ctx.src)); });
  else if (rd.whoDid) {
    const did = new Set(whoDid(g, e, ctx, rd, seats));
    seats = seats.filter(s => (rd.whoDid === 'didnt' ? !did.has(s) : did.has(s)));
  }
  let drew = 0; ctx.drewWho = []; const drewBy = new Map();
  for (const s of seats) {
    drewBy.set(s, 0);
    let n = drawCount(g, e, ctx, rd, s);
    if (n == null) return skip(g, ctx, 'draw amount: ' + ((e.n && e.n.formula) || e.text || ''));
    const h = seatGame(g, s) || g;
    if (rd.upTo != null) { const max = rd.upTo === 'x' ? Math.max(0, ctx.x || 0) : rd.upTo; n = Math.max(0, Math.min(max, h.pilot && h.pilot.chooseDrawCount ? h.pilot.chooseDrawCount(h, max, ctx) : max)); }
    if (!n || !mayDraw(g, e, ctx, rd, s, n)) continue;
    if (n > 1 || seats.length > 1) g.note(`    ${s === g ? g.name : h.name} draws ${n}`);
    const had = h === g ? new Set(g.you.hand) : null;
    const k = seatDraws(g, s, n, ctx);
    if (had) ctx.drawnCards = g.you.hand.filter(o => !had.has(o));   // "then discard one of them" (read/discard.js fromDrawn)
    if (k > 0 || n > 0) { drew += k || n; ctx.drewWho.push(h); drewBy.set(s, k || n); }
  }
  ctx.amount = drew; ctx.drawnWay = drew;   // T6: 'for each card drawn this way' (filter.js quantity)
  if (rd.shortfall) {                                                 // Truce: life for each card fewer than k drawn this way
    for (const [s, d] of drewBy) { const h = seatGame(g, s) || g, gain = rd.shortfall.life * Math.max(0, rd.shortfall.k - d); if (gain > 0 && !h.eliminated) { h.gainLife(gain); g.note(`    ${h.name} gains ${gain} life`); } }
    if (COV.COV.on) for (const x of rd.covers || []) COV.paid(x, g);
  }
  if (drew && rd.subIfDrew && (e.sub || []).length) run(g, e.sub, ctx);
  return drew > 0;
}
/** "…Put that card / N of them into your hand" (121.1: not a draw): from the cards an earlier look, reveal or mill picked. */
function drawToHand(g, e, ctx, rd) {
  if (ctx.announcing) return false;
  if (rd.afterReveal && ctx.prevDid === false) return false;   // T19: "you may reveal it and put it into your hand": not revealed, not put
  if (rd.anaphor === 'it' && ctx.revealHit !== undefined && ctx.revealed) {
    const o = ctx.revealHit; ctx.revealHit = null;
    if (!o || o.zone !== 'library') return false;
    g.move(o, 'hand'); g.note(`    ${o.def.name} into the hand`); return true;
  }
  // the reveal before this already put the card in hand
  if (ctx.revealMoved) { ctx.revealMoved = false; return true; }
  if (rd.zone === 'exile') {
    const pool = (ctx.exiled || []).filter(o => o.zone === 'exile');
    if (!pool.length) return false;
    const n = F.quantity(g, e.n, ctx, pool.length) || pool.length;
    const picked = g.pilot.chooseCards(g, pool, Math.min(n, pool.length), 'hand');
    for (const o of picked) (o.home || g).move(o, 'hand');
    ctx.last = picked; return picked.length > 0;
  }
  // T69: "Put that many cards from the top of your library into your hand" (Scroll Rack): the top cards, moved (not drawn, 121.1)
  if (rd.top) {
    if (ctx.announcing) return false;
    const n = F.quantity(g, e.n, ctx, null);
    if (n == null || !Number.isFinite(n)) return skip(g, ctx, 'put into your hand: amount ' + ((e.n && e.n.formula) || ''));
    const cs = g.you.library.slice(0, Math.max(0, n));
    for (const o of cs) g.move(o, 'hand');
    if (cs.length) g.note(`    ${cs.length} card${cs.length === 1 ? '' : 's'} from the top of the library into the hand`);
    return cs.length > 0;
  }
  if (!ctx.revealed) return skip(g, ctx, 'put into your hand: no cards were looked at');
  let cands = ctx.revealed.filter(o => o.zone === 'library');
  let n;
  if (e.n && e.n.kind === 'count') { cands = cands.filter(o => F.matches(g, Object.assign({}, e.n.of, { zone: null }), o, ctx.src)); n = cands.length; }
  else if (rd.rest) n = cands.length;
  else n = F.quantity(g, e.n, ctx, 1);
  if (n == null || !Number.isFinite(n)) return skip(g, ctx, 'put into your hand: how many, ' + ((e.n && e.n.formula) || e.text || ''));
  const picked = g.pilot.chooseCards(g, cands, Math.min(n, cands.length), 'hand');
  for (const o of picked) g.move(o, 'hand');
  ctx.last = picked;
  ctx.revealed = ctx.revealed.filter(o => o.zone === 'library');
  return picked.length > 0;
}
/** "An opponent separates those cards into two piles. Put one pile into your hand" (Fact or Fiction). */
function drawPiles(g, e, ctx, rd) {
  if (ctx.announcing) return false;
  const cands = (ctx.revealed || []).filter(o => o.zone === 'library');
  if (!cands.length) return false;
  // T19 (Fact or Fiction): "An opponent separates those cards into two piles": you choose the opponent (the person is
  // asked), that player separates them (pilot.chooseSeparatePiles; a person opponent is asked), then you choose the pile to
  // put into your hand (pilot.choosePile; the person is asked). Goldfish (no table): the AI split of old.
  let picked;
  const opps = g.table && rd.shape === 'fof' ? g.livingOpps().filter(p => p.game && !p.game.eliminated) : [];
  if (opps.length) {
    const sep = (opps.length > 1 && g.pilot.chooseNamedOpp ? g.pilot.chooseNamedOpp(g, opps, 'separates the cards into two piles') : opps[0]) || opps[0];
    const h = sep.game;
    let pa = h.pilot.chooseSeparatePiles ? h.pilot.chooseSeparatePiles(h, cands, g, ctx.src) : null;
    if (!Array.isArray(pa)) pa = [];
    pa = cands.filter(o => pa.includes(o)); const pb = cands.filter(o => !pa.includes(o));
    const k = g.pilot.choosePile ? g.pilot.choosePile(g, pa, pb, ctx.src) : 0;
    picked = k === 1 ? pb : pa;
    g.note(`    ${h.name} separates: ${pa.map(o => o.def.name).join(', ') || 'nothing'} | ${pb.map(o => o.def.name).join(', ') || 'nothing'}; ${g.name} takes ${picked.map(o => o.def.name).join(', ') || 'nothing'}`);
  } else picked = factOrFiction(g, cands);
  for (const o of picked) g.move(o, 'hand');
  ctx.last = picked; ctx.revealed = ctx.revealed.filter(o => o.zone === 'library');
  return picked.length > 0;
}
/** Connive N (701.50a): the permanent's controller draws N, then discards N, then a +1/+1 counter on it for each nonland card
 * discarded. A permanent that left still connives (701.50c: its controller as it last was draws and discards; no counter). */
function connive(g, e, ctx, rd) {
  let objs;
  if (rd.conniver === 'target' || rd.conniver === 'targets') {
    const f = rd.tgt || (e.target && e.target.object && (e.target.object.types || e.target.object.sub) ? e.target.object : null) || { types: ['creature'] };
    const n = rd.conniver === 'targets' ? Math.max(0, F.quantity(g, e.n, ctx, 1) || 0) : 1;
    const legal = () => g.bf.concat(g.table ? g.foreignBf() : []).filter(o => o.zone === 'battlefield' && (o.home || g).isCreature(o) && F.matches(g, f, o, ctx.src) && legalTarget(g, o, ctx));
    objs = chosen(g, e, ctx, () => { const c = legal(); const own = c.filter(o => !g.isForeign(o)); return (g.pilot.chooseCreatures ? g.pilot.chooseCreatures(g, own.length ? own : c, Math.min(n, c.length), 'connive', ctx) : (own.length ? own : c).slice(0, n)) || []; });
    if (ctx.announcing) return false;
  } else if (ctx.announcing) return false;
  else if (rd.conniver === 'self') objs = ctx.src ? [ctx.src] : [];
  else if (rd.conniver === 'convoked') objs = ((ctx.src && ctx.src.convokedWith) || []).slice();
  else objs = [(ctx.evt && ctx.evt.obj) || (ctx.aimed && ctx.aimed[0]) || ctx.src].filter(Boolean);
  if (rd.may && !(g.pilot.chooseMay ? g.pilot.chooseMay(g, ctx, 'you may have it connive') : true)) return false;
  const n = rd.n ? F.quantity(g, rd.n, ctx, 1) : 1;
  if (n == null || !Number.isFinite(n)) return skip(g, ctx, 'connive: how many');
  let any = false;
  for (const o of objs) {
    const h = (o.zone === 'battlefield' && o.home) || (o.stolen && o.stolen.from) || g;
    if (h.eliminated) continue;
    g.note(`    ${o.def.name} connives${n !== 1 ? ' ' + n : ''}`);
    h.draw(n, { src: ctx.src }); if (h !== g) h.flush();
    const picks = h.pilot.chooseDiscard(h, Math.min(n, h.you.hand.length)) || [];
    let nonland = 0;
    for (const c of picks) if (!c.def.isLand) nonland++;
    h.discardAll(picks);   // P31d: one batch
    if (nonland && o.zone === 'battlefield') (o.home || g).putCounters(o, { '+1/+1': nonland }, { by: h });
    h.emit('connives', { obj: o, nonland, amount: n });
    any = true;
  }
  for (const x of rd.covers || []) COV.paid(x, g);
  ctx.last = objs;
  return any;
}
/** Recruit (draw a card, then discard a card; a nonland card discarded: the data's token after it) and learn with no cards
 * outside the game (701.48a: you may discard a card; if you do, draw a card). */
const RECRUIT_TOKEN = { op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: 'Human Soldier', types: 'Creature — Human Soldier', pt: '1/1', colors: ['W'] }, target: { who: 'you' } };
function rummage(g, e, ctx, rd, kind) {
  if (ctx.announcing) return false;
  if (kind === 'learn') {
    if (!g.you.hand.length || !g.pilot.wantsDiscard(g, 1)) { g.note('    learns nothing'); return false; }
    const d = (g.pilot.chooseDiscard(g, 1) || [])[0];
    if (!d) return false;
    g.discard(d); g.note(`    learns: discards ${d.def.name} to draw a card`);
    g.draw(1, { src: ctx.src });
    return true;
  }
  g.draw(1, { src: ctx.src });
  const d = (g.pilot.chooseDiscard(g, Math.min(1, g.you.hand.length)) || [])[0];
  if (d) g.discard(d);
  ctx.discarded = d ? [d] : [];
  if (d && !d.def.isLand) {
    // the keyword's own token (a 1/1 white Human Soldier), when the data did not spell it out (Patient Instructor)
    // (and its 1/1 when the data's token lost it: Patient Instructor)
    let sib = rd.recruitToken || RECRUIT_TOKEN;
    if (!(sib.token && sib.token.pt)) sib = Object.assign({}, sib, { token: Object.assign({}, RECRUIT_TOKEN.token, sib.token, { pt: RECRUIT_TOKEN.token.pt }), rd: undefined });
    OPS.create_token(g, Object.assign({}, sib, { condition: undefined, rdBy: undefined }), ctx);
  }
  for (const x of rd.covers || []) COV.paid(x, g);
  return true;
}

// ── discard (P18): the handler reads e.rd only (read/discard.js). Each card discarded is its own event (701.9a; Game#discard);
// "each player" discards in turn order, each choosing in turn and then all at once is not needed (the cards are in hidden
// zones until discarded); "at random" uses the game's random numbers; a player with fewer cards than asked discards what
// they have; "you choose … from it" is chosen by the player whose spell or ability it is (the caster). ──
const RDI = require('./read/discard');
function discardOp(g, e, ctx) {
  const rd = e.rd && e.rd.form ? e.rd : RDI.readIn(e, (ctx.rec && ctx.rec.a) || (ctx.triggerRec && ctx.triggerRec.a) || null, ctx.src && ctx.src.def);
  if (ctx.announcing && rd && rd.form !== 'unread' && rd.who === 'target_players') { announceTargetPlayers(g, e, ctx, rd); return false; }   // T75
  if (ctx.announcing) return false;                                  // a discard targets no object (player targets: chosenPlayer)
  if (!rd || rd.form === 'unread') return skip(g, ctx, 'discard not read: ' + ((rd && rd.unread) || e.text || ''));
  if (rd.form === 'by') return false;                               // connive / recruit / learn, a cost, a branch's "unless"
  // T101: "you may pay {1} and discard a card. If you do, …" (read/discard.js payFirst): only as the asked first step of its may-branch;
  // with too few cards in hand or the mana not there, neither is done (and what follows "if you do" does not happen)
  if (rd.payFirst) {
    if (ctx.mayPre !== e || rd.form !== 'n' || rd.who !== 'you' || !(rd.n > 0) || rd.f || rd.random || rd.upTo) return skip(g, ctx, 'discard not read: you may pay ' + rd.payFirst + ' and discard (outside its may-branch)');
    if (g.you.hand.length < rd.n) { g.note(`    can't discard ${rd.n}: nothing is paid`); return false; }
    const cost = parseCost(rd.payFirst), plan = g.planPay(cost);
    if (!plan) { g.note(`    can't pay ${rd.payFirst}`); return false; }
    g.pay(g.livePlan ? g.livePlan(cost, plan) : plan); g.note(`    pays ${rd.payFirst}`);
  }
  if (rd.when === 'end' && e.condition) { const c2 = Object.assign({}, ctx); later(g, ctx, 'end', () => { discardNow(g, e, c2, rd); }); return true; }   // (runList's own delay hands it back with the condition gone: discard then)
  return discardNow(g, e, ctx, rd);
}
/** The players who discard, in turn order from the active player (101.4). */
function discardSeats(g, e, ctx, rd) {
  const T = g.table;
  const order = list => { if (!T) return list.filter(Boolean); const a = Math.max(0, T.games.indexOf(T.active || g)); const o = T.games.slice(a).concat(T.games.slice(0, a)); return o.filter(h => list.includes(h) && !h.eliminated && !h.over); };
  const living = () => (T ? T.games.filter(h => !h.eliminated && !h.over) : [g]);
  const tp = ctx.tpNow || (ctx.tpPick && ctx.tpPick.get(e)) || (ctx.tpFollow && ctx.tpFollow.get(e));
  const ofPick = p => (p ? (p.self ? [g] : p.opp && !p.opp.dead && p.opp.game ? [p.opp.game] : []) : null);
  switch (rd.who) {
    case 'you': return [g];
    case 'each_player': return order(living());
    case 'each_opponent': return order(g.livingOpps().map(p => p.game));
    case 'target_players': return order(((ctx.tpMulti && ctx.tpMulti.get(e)) || []).filter(p => playerLegal(g, p, ctx.src)).map(p => (p.self ? g : p.opp && !p.opp.dead ? p.opp.game : null)));   // T75: chosen on announcement, rechecked now
    case 'couldnt': return order((ctx.couldntWho || []).filter(h => rd.couldntOpps ? h !== g : true));
    case 'defending': { const d = ctx.evt && ctx.evt.opp; return d && d.game && !d.dead ? [d.game] : oppsFor(g, 'opp1').map(p => p.game); }
    case 'controller': {                                               // the controller of the object the ability is about
      const o = ctx.removed || (ctx.evt && ctx.evt.obj) || (ctx.aimed && ctx.aimed[0]) || null;
      const h = o && (o.home || (o.ownerCard && o.ownerCard.h)) || (ctx.evt && ctx.evt.opp && ctx.evt.opp.game) || null;
      return h ? [h] : [g];
    }
    case 'target_player': case 'target_opponent': {
      const p = ofPick(tp); if (p) return p;
      if (rd.who === 'target_player' && e.target && e.target.who === 'you') return [g];
      return oppsFor(g, 'opp1').map(x => x.game);
    }
    default: {                                                         // that_player: the player the ability is about
      const p = ofPick(tp); if (p) return p;
      const s = thatSeat(g, e, ctx, rd || {});
      if (s) return [seatGame(g, s)];
      // a trigger about another player's event that named no one: nobody (never every player)
      if (ctx.evt) return [];
      return oppsFor(g, 'opp1').map(x => x.game);
    }
  }
}
function discardNow(g, e, ctx, rd) {
  const seats = discardSeats(g, e, ctx, rd).filter(Boolean);
  const all = [], by = new Map(); let couldnt = 0; const couldntWho = [];
  const T = g.table, rng = (T && T.rng) || g.rng || Math.random;
  const xNow = ctx.x != null ? ctx.x : F.quantity(g, { kind: 'x' }, ctx, null);
  const fitsF = f => o => RDI.fits(o, f, xNow);
  const fewest = rd.keep === 'fewest' ? Math.min(...seats.filter(h => h && !h.eliminated).map(h => h.you.hand.length)) : null;   // the Balance family: counted before anyone discards
  for (const h of seats) {
    if (!h || h.eliminated) continue;
    const hand = h.you.hand.slice();
    let k;
    if (rd.form === 'hand' || rd.form === 'all_kind') k = hand.length;
    else if (rd.form === 'rest') { const keep = rd.keep === 'x' ? (xNow || 0) : rd.keep === 'fewest' ? fewest : rd.keep; k = Math.max(0, hand.length - keep); }
    else if (rd.form === 'it') k = 1;
    else if (rd.half) k = rd.half === 'up' ? Math.ceil(hand.length / 2) : Math.floor(hand.length / 2);
    else if (rd.third) k = Math.ceil(hand.length / 3);                                      // Pox (round up)
    else if (rd.nFrom === 'drawn') k = ctx.amount || 0;                                     // Messenger Jays: as many as were drawn
    else if (rd.any) k = hand.length;
    else if (rd.n != null) k = rd.n;
    else { const q = F.quantity(g, e.n, Object.assign(Object.create(ctx), { tpNow: h === g ? { self: true } : { opp: g.opps.find(p => p.game === h) } }), 1); if (q == null || !Number.isFinite(q)) { skip(g, ctx, 'discard amount: ' + ((e.n && e.n.formula) || rd.words)); continue; } k = Math.max(0, q); }
    if (!hand.length || k <= 0) { if (k > 0 || rd.form === 'hand') { couldnt++; couldntWho.push(h); } by.set(h, []); continue; }
    // "you may discard …" / "each player may discard their hand": the discarding player decides (the person is asked)
    const mayAsked = !!(e.condition && e.condition.rd && e.condition.rd.k === 'may');   // ("you may discard a card" as the data's condition: runList asked)
    if (rd.may && !mayAsked && !rd.caster && !rd.mayCaster && !(rd.upTo || rd.any) && !h.pilot.wantsDiscard(h, Math.min(k, hand.length), rd.form === 'hand' ? { hand: true } : undefined)) { by.set(h, []); continue; }
    if (rd.mayCaster && !(g.pilot.chooseMay ? g.pilot.chooseMay(g, ctx, 'you may have ' + h.name + ' discard') : true)) { by.set(h, []); continue; }
    // "… unless they pay 7 life" / "unless they pay {2}" (Tyrannize, Flay): the discarding player decides, whatever the form
    if (rd.unless && !rd.unless.discard && h.pilot.chooseUnless && h.pilot.chooseUnless(h, ctx, { life: rd.unless.life || 0, mana: rd.unless.mana || null, discard: 0, text: 'unless ' + (rd.unless.life ? 'they pay ' + rd.unless.life + ' life' : 'they pay ' + rd.unless.mana) })) {
      if (rd.unless.life && h.you.life >= rd.unless.life) { h.loseLife(rd.unless.life); by.set(h, []); continue; }
      if (rd.unless.mana) { const plan = h.planPay(parseCost(rd.unless.mana)); if (plan) { h.pay(plan); by.set(h, []); continue; } }
    }
    let picks = [];
    if (rd.form === 'hand') picks = hand;
    else if (rd.form === 'all_kind') picks = hand.filter(fitsF(rd.f));
    else if (rd.form === 'it') { const it = (ctx.last || []).concat(ctx.evt && ctx.evt.obj ? [ctx.evt.obj] : []).find(o => o && o.zone === 'hand' && hand.includes(o)); picks = it ? [it] : []; }
    else if (rd.form === 'rest') {
      const keep = rd.keep === 'x' ? Math.max(0, xNow || 0) : rd.keep === 'fewest' ? fewest : rd.keep;
      const kept = hand.length <= keep ? hand : (h.pilot.chooseKeepN ? h.pilot.chooseKeepN(h, hand, keep, ctx.src, { verb: 'discarded' }) : hand.slice(0, keep)) || [];
      picks = hand.filter(o => !kept.includes(o));
    } else if (rd.caster) {
      // "Target player reveals three cards from their hand and you choose one of them" (Blackmail): the revealing player picks
      // which (all of them when they have that many or fewer), then you choose
      let pool = hand.filter(fitsF(rd.cf));
      if (rd.revealN !== undefined) {
        const rn = rd.revealN != null ? rd.revealN : Math.max(0, F.quantity(g, (ctx.prevEff && ctx.prevEff.n) || { kind: 'fixed', value: 1 }, ctx, 1) || 0);
        const shown = hand.length <= rn ? hand : (h.pilot.chooseReveal ? h.pilot.chooseReveal(h, rn, ctx.src) : hand.slice(0, rn)) || [];
        h.revealed(shown, 'hand'); h.note(`    ${h.name} reveals ${shown.map(o => o.def.name).join(', ') || 'nothing'}`);
        pool = shown.filter(o => hand.includes(o));
      }
      const want = Math.min(k, pool.length);
      // "discard a card of target opponent's choice" (Rakdos Augermage, rd.byOpp): that opponent picks from your hand
      const cg = rd.byOpp ? ((ctx.tpPick ? [...ctx.tpPick.values()].map(p => pickGame(g, p)).find(x => x && x !== g) : null) || (g.livingOpps()[0] && g.livingOpps()[0].game) || g) : g;
      picks = want <= 0 ? [] : (cg.pilot.chooseFromHand ? cg.pilot.chooseFromHand(cg, h, pool, want, { may: rd.may, upTo: rd.upTo, src: ctx.src }) : pool.slice(0, want)) || [];
      picks = picks.filter(o => pool.includes(o)).slice(0, want);
      if (pool.length && !picks.length && !rd.may && !rd.upTo) picks = pool.slice(0, want);
    } else if (rd.random) {
      const pool = hand.filter(fitsF(rd.f));
      for (let i = 0; i < k && pool.length; i++) picks.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
    } else {
      // "… unless they discard a land card" / "unless they pay 3 life": the discarding player decides
      if (rd.unless) {
        if (rd.unless.discard) {
          const alt = hand.filter(fitsF(rd.unless.discard.f));
          const one = alt.length && h.pilot.chooseUnlessDiscard ? h.pilot.chooseUnlessDiscard(h, alt, k, ctx.src) : null;
          if (one && alt.includes(one)) { picks = [one]; }
        }
      }
      if (!picks.length) {
        const only0 = rd.f ? fitsF(rd.f) : null;
        const only = rd.fromDrawn && ctx.drawnCards ? (o => ctx.drawnCards.includes(o) && (!only0 || only0(o))) : only0;   // one of the cards just drawn (Casting of Bones)
        const pool = only ? hand.filter(only) : hand;
        const want = Math.min(k, pool.length);
        if (want > 0) picks = (rd.upTo || rd.any ? (h.pilot.chooseDiscardUpTo ? h.pilot.chooseDiscardUpTo(h, want, { only, src: ctx.src, any: !!rd.any }) : []) : h.pilot.chooseDiscard(h, want, null, only ? { only } : undefined)) || [];
        picks = picks.filter(o => pool.includes(o)).slice(0, want);
        if (!rd.upTo && !rd.any && picks.length < want) picks = picks.concat(pool.filter(o => !picks.includes(o)).slice(0, want - picks.length));
      }
    }
    if (k > hand.length || (!picks.length && rd.form !== 'hand' && !rd.upTo && !rd.any && !rd.may)) { couldnt++; couldntWho.push(h); }
    const done = [];
    done.push(...h.discardAll(picks.filter(o => o.zone === 'hand'), { by: g, random: !!rd.random }));   // P31d: one batch
    if (done.length) g.note(`    ${h.name} discards ${done.length === 1 ? done[0].def.name : done.length + ' cards'}${rd.random ? ' at random' : ''}`);
    by.set(h, done); all.push(...done);
    h.flush && h !== g && h.flush();
  }
  // what the effects after it read: "that many" (each seat's own count, ctx.amountBy keyed as draw.js reads it), "a card
  // discarded this way" (ctx.discarded), "if fewer than two cards were discarded this way" (ctx.discardedN), "each opponent who
  // can't" (ctx.couldntDiscard / couldntDiscardWho)
  ctx.discarded = all; ctx.discardedN = all.length; ctx.discardedBy = by;   // ("each opponent who didn't discard a nonland card this way": lifeOp rd.oppIf)
  ctx.amountBy = new Map(); for (const [h, xs] of by) ctx.amountBy.set(seatOfGame(g, h) || h, xs.length);
  ctx.amount = seats.length === 1 ? all.length : (by.get(g) || all).length;
  ctx.couldntDiscard = couldnt; ctx.couldntDiscardWho = couldntWho; ctx.couldntWho = couldntWho;   // ("each opponent who can't loses 3 life": lifeOp)
  return all.length > 0;
}

/** A spell's printed lines that carry a verb (its keyword lines left out): the words a copied effect is read from again. */
function srcLines(ctx, re) { return String((ctx.src && ctx.src.def.text) || '').split('\n').filter(l => re.test(l)).join(' '); }
const RML = require('./read/mill');   // P46: mill wordings read once (e.rd)
/** The game a library card belongs to (an opponent's revealed card is moved by its owner's game). */
function libGame(g, o) { for (const h of (g.table ? g.table.games : [g])) if (h.you.library.includes(o)) return h; return null; }
/** The seats an effect names (read/draw.js's vocabulary; the target chosen as it went on the stack, ctx.tpNow). */
function millSeats(g, e, ctx, rd) {
  const tp = ctx.tpNow || (ctx.tpPick && ctx.tpPick.get(e)) || (ctx.tpFollow && ctx.tpFollow.get(e));
  if ((rd.who === 'target_player' || rd.who === 'target_opponent') && tp) return tp.self ? (g.eliminated ? [] : [g]) : tp.opp && !tp.opp.dead ? [tp.opp] : [];
  if (rd.who === 'target_player' && !g.table) return [g];
  if (rd.who === 'those_tp') return rd.tpOf ? ((ctx.tpMulti && ctx.tpMulti.get(rd.tpOf)) || []).filter(p => playerLegal(g, p, ctx.src)).map(p => (p.self ? g : p.opp)).filter(s => s && !s.dead) : [];   // T99 (Court of Cunning; seats as drawSeats gives them)
  return drawSeats(g, e, ctx, rd);
}
/**
 * Mill (701.17, P46): every decision is read once by read/mill.js (e.rd); this reads fields only. A player mills N: the top N
 * cards of their library into their graveyard, as one event (Game#mill; fewer when the library is smaller, 701.17b; none
 * and no event for 0). ctx.milled / ctx.milledBy / ctx.amount keep what went ("cards milled this way", "that many").
 */
function millOp(g, e, ctx) {
  const rd = e.rd || RML.read(e, ctx.rec ? ctx.rec.a : { text: ctx.abilityText || srcLines(ctx, /\b(?:mills?|scr(?:y|ies)|surveils?|graveyard)\b/i) }, ctx.src && ctx.src.def);
  if (!rd) return false;
  if (rd.unread) return skip(g, ctx, 'mill not read: ' + rd.unread);
  if (rd.who === 'target_players' && ctx.announcing) { announceTargetPlayers(g, e, ctx, rd); return false; }
  if (ctx.announcing || rd.form === 'replace' || rd.form === 'by') return false;     // (a replacement: Game#mill applies def.rdMillRep; dredge: Game#draw)
  if (rd.kicked && !!(ctx.src && ctx.src.kicked > 0) !== (rd.kicked === 'only')) return false;   // Maddening Cacophony
  if (rd.form === 'repeat_land') {
    // reveal the top card; while it is a land, into the graveyard and again (Countryside Crusher)
    let k = 0;
    for (let c = ctx.revealed && ctx.revealed[0]; c && c.zone === 'library' && c.def.isLand; c = g.you.library[0]) { if (k) g.revealed([c], 'library'); g.move(c, 'graveyard'); k++; if (k > 200) break; }
    ctx.revealed = null; if (k) g.note(`    ${k} land${k === 1 ? '' : 's'} into the graveyard`);
    return k > 0;
  }
  if (rd.form === 'exiled_opp') {
    const cands = []; for (const h of (g.table ? g.table.games : [g])) if (h !== g) for (const o of h.you.exile) if (!o.stolen) cands.push([o, h]);
    if (!cands.length || (rd.may && g.pilot.chooseMay && ctx.mayAsked !== e && !g.pilot.chooseMay(g, ctx, rd.words))) return false;
    const objs = cands.map(x => x[0]);
    const pick = (g.pilot.chooseCards ? (g.pilot.chooseCards(g, objs, 1, 'graveyard', 'Choose a card an opponent owns in exile to put into their graveyard') || [])[0] : null) || objs[0];
    const h = cands.find(x => x[0] === pick)[1]; h.move(pick, 'graveyard'); g.note(`    ${pick.def.name} from exile into ${h.name}'s graveyard`);
    return true;
  }
  const ask = (h, text) => !(h.pilot && h.pilot.chooseMay) || ctx.mayAsked === e || !!h.pilot.chooseMay(h, ctx, text);
  if (rd.form === 'mill') {
    const seats = millSeats(g, e, ctx, rd);
    if (!seats) return skip(g, ctx, 'mill: who mills, ' + rd.who);
    const all = [], by = new Map();
    for (const s of seats) {
      const h = seatGame(g, s);
      const libN = h ? h.you.library.length : (s.library || 0);
      // T71: "each mill cards equal to the number of cards in their graveyard" (Riverchurn Monument): each player's own
      // graveyard (it counted yours for every player)
      const theirGy = /\bequal to the number of cards in their graveyards?\b/.test(rd.words || '') && e.n && e.n.kind === 'count' && e.n.of && e.n.of.zone === 'graveyard';
      if (theirGy && !h) return skip(g, ctx, 'mill amount: their graveyard (no table seat)');
      let n = theirGy ? h.you.graveyard.length : rd.half ? (rd.half === 'up' ? Math.ceil(libN / 2) : Math.floor(libN / 2)) : F.quantity(g, e.n, Object.assign(Object.create(ctx), h && h !== g ? { tpNow: { opp: s } } : {}), 1);
      if (n == null || !Number.isFinite(n)) return skip(g, ctx, 'mill amount: ' + ((e.n && e.n.formula) || rd.words));
      n = Math.max(0, n);
      if (!n) { by.set(s, []); continue; }
      if (rd.may && !ask(rd.chooser === 'self' ? g : (h || g), rd.words)) { by.set(s, []); continue; }
      if (!h) { s.library = Math.max(0, (s.library || 0) - n); g.checkOpp(s); continue; }
      const got = h.mill(n);
      if (h !== g || seats.length > 1) g.note(`    ${h.name} mills ${got.length}`);
      by.set(s, got); all.push(...got);
      if (h !== g) g.checkOpp(s);
    }
    ctx.milled = all; ctx.milledBy = by; ctx.amount = all.length;
    ctx.amountBy = new Map([...by].map(([s, xs]) => [s, xs.length]));
    return all.length > 0;
  }
  if (rd.form === 'until') {
    // the reveal beside it turned the cards over (ctx.revealed); a reveal the data left to the mill (read/reveal.js 'by'): here
    let cards = ctx.revealed ? ctx.revealed.filter(o => o.zone === 'library') : null;
    if (!cards) {
      cards = [];
      for (const s of millSeats(g, e, ctx, rd) || []) {
        const h = seatGame(g, s); if (!h) continue;
        // T50: until the `lands`-th land card (rd.lands; 'x': the spell's X), else the first
        const want = rd.lands === 'x' ? Math.max(0, F.quantity(g, { kind: 'x' }, ctx, 0) || 0) : (rd.lands || 1), lib = h.you.library;
        let at = -1; for (let i = 0, seen = 0; i < lib.length && want > 0; i++) if (lib[i].def.isLand && ++seen === want) { at = i; break; }
        const k = want <= 0 ? 0 : at < 0 ? lib.length : at + 1;
        const xs = lib.slice(0, k); if (xs.length) h.revealed(xs, 'library'); cards.push(...xs);
      }
    }
    return toGraveyards(g, cards, ctx);
  }
  if (rd.form === 'looked') {
    const looked = (ctx.revealed || []).filter(o => o.zone === 'library');
    let cards = looked;
    if (rd.which === 'it') cards = ctx.revealHit && looked.includes(ctx.revealHit) ? [ctx.revealHit] : looked.length === 1 ? looked : [];
    if (rd.which === 'hits') { if (!ctx.revealHits) return skip(g, ctx, 'mill: no reveal-until hits on record'); cards = ctx.revealHits.filter(o => looked.includes(o)); }   // T74 (Old Stickfingers)
    if (rd.which === 'pick') {
      const n = Math.min(rd.n, looked.length), h = looked.length ? libGame(g, looked[0]) || g : g;
      let picks = n && h.pilot.chooseCards ? h.pilot.chooseCards(h, looked, n, 'graveyard', 'Choose ' + n + ' to put into the graveyard') || [] : looked.slice(0, n);
      picks = [...new Set(picks)].filter(o => looked.includes(o)).slice(0, n);
      for (const o of looked) if (picks.length < n && !picks.includes(o)) picks.push(o);
      cards = picks;
    }
    if (rd.which === 'keep') {
      const n = Math.min(rd.n, looked.length), h = looked.length ? libGame(g, looked[0]) || g : g;
      let keep = n && g.pilot.chooseCards ? g.pilot.chooseCards(g, looked, n, 'library', 'Choose ' + n + ' to put back') || [] : looked.slice(0, n);
      keep = [...new Set(keep)].filter(o => looked.includes(o)).slice(0, n);
      for (const o of looked) if (keep.length < n && !keep.includes(o)) keep.push(o);
      cards = looked.filter(o => !keep.includes(o)); void h;
    }
    if (!cards.length) { if (rd.which !== 'pick') ctx.revealed = null; return false; }
    if (rd.may && !ask(g, rd.words)) return false;
    const r = toGraveyards(g, cards, ctx);
    ctx.revealed = rd.which === 'pick' || rd.which === 'hits' ? looked.filter(o => !cards.includes(o) && o.zone === 'library') : null;
    return r;
  }
  if (rd.form === 'exiled') {
    // Valakut Exploration: the cards its own exile marked, wherever they are exiled; "that much" is how many went (ctx.amount)
    let n = 0;
    if (rd.one) {   // T74 (read/mill.js one): one of them, its controller choosing; "it" afterwards (ctx.last)
      if (ctx.announcing) return false;
      const games = g.table ? g.table.games : [g], cands = games.flatMap(h => h.you.exile.filter(o => o.exiledWith && o.exiledWith === ctx.src));
      const pick = cands.length ? ((g.pilot.chooseCards ? g.pilot.chooseCards(g, cands, 1, 'graveyard') : null) || [])[0] || cands[0] : null;
      if (!pick) { ctx.last = []; ctx.cardIt = false; return false; }
      const h = games.find(x => x.you.exile.includes(pick)); h.move(pick, 'graveyard'); ctx.last = [pick]; ctx.cardIt = pick; ctx.amount = 1;
      g.note(`    ${pick.def.name} from exile into ${h === g ? 'its owner\'s' : h.name + '\'s'} graveyard`);
      return true;
    }
    for (const h of (g.table ? g.table.games : [g])) for (const o of h.you.exile.slice()) if (o.exiledWith && o.exiledWith === ctx.src) { h.move(o, 'graveyard'); n++; }
    ctx.amount = n; if (n) g.note(`    ${n} card${n === 1 ? '' : 's'} from exile into the graveyard`);
    return n > 0;
  }
  return skip(g, ctx, 'mill: form ' + rd.form);
}
/** Cards from libraries into their owners' graveyards (not a mill: no "mills" trigger, 701.17a). ctx.milled keeps them. */
// T22: a card's definition with the subtypes an effect gives it off the battlefield (filter.js extraSubs: Arcane Adaptation's chosen
// type, Maskwood Nexus, Dune Chanter's Deserts), for readers that test the definition (read/search_library.js fits)
function defNow(g, o) { const ex = o && o.zone !== 'battlefield' ? F.extraSubs(g, o) : []; return ex.length ? Object.assign(Object.create(o.def), { subLc: (o.def.subLc || []).concat(ex.filter(x => !(o.def.subLc || []).includes(x))) }) : o.def; }
function toGraveyards(g, cards, ctx) {
  const done = [];
  const bs = new Map();
  for (const o of cards) { const h = libGame(g, o); if (!h) continue; if (!bs.has(h)) bs.set(h, { events: [] }); const wb = h._gyBatch; h._gyBatch = bs.get(h); try { h.move(o, 'graveyard'); } finally { h._gyBatch = wb; } done.push(o); }
  if (done.length) g.note(`    ${done.length} card${done.length === 1 ? '' : 's'} into the graveyard`);
  for (const h of new Set(done.map(o => o.home || null).filter(Boolean))) if (h !== g && h.flush) h.flush();
  ctx.milled = done; ctx.amount = done.length;
  ctx.toGyWay = done.filter(o => o.zone === 'graveyard').length;   // T22: 'for each card put into your graveyard this way' (a replacement may have sent one elsewhere)
  return done.length > 0;
}
const PUMP = require('./read/pump');
const OPS = {
  draw(g, e, ctx) { return drawOp(g, e, ctx); },
  discard(g, e, ctx) { return discardOp(g, e, ctx); },
  mill(g, e, ctx) { return millOp(g, e, ctx); },
  /** Damage an effect deals (P6): read/damage.js has read the words into e.rd; this reads only those fields (dealDamage). */
  damage(g, e, ctx) { return dealDamage(g, e, ctx); },
  /** An Incubator token transformed: a 0/0 Phyrexian artifact creature with its counters. */
  incubate_flip(g, e, ctx) {
    const o = ctx.src;
    if (ctx.announcing || !o || o.zone !== 'battlefield' || g.isCreature(o)) return false;
    o.animated = { p: 0, t: 0, kw: [], until: null, sub: 'phyrexian' }; g.dirty();
    g.note(`    the Incubator transforms: a ${g.chars(o).power}/${g.chars(o).toughness} Phyrexian`);
    g.emit('transforms', { obj: o });
    return true;
  },
  /** Life (P14): read/gain_life.js, read/lose_life.js and read/drain.js have read the words into e.rd; lifeOp reads only those fields. */
  gain_life(g, e, ctx) { return lifeOp(g, e, ctx); },
  lose_life(g, e, ctx) { return lifeOp(g, e, ctx); },
  drain(g, e, ctx) { return lifeOp(g, e, ctx); },

  // ── removal family: only your own board exists ────────────────────────────
  destroy(g, e, ctx) {
    // P13: every wording decision is read/destroy.js's (e.rd); this reads fields only.
    const rd = rdDestroy(e, ctx);
    if (rd.form === 'unread') return skip(g, ctx, 'destroy not read: ' + rd.unread);
    if (rd.form === 'by') return false;                                     // totem armor's own words: Game#umbraSave does it
    if (rd.form === 'per_player') {
      // T11 (Dismantling Wave): up to one target per player in rd.scope, among that player's permanents of the target's kind
      const f = (e.target && e.target.object) || {};
      const seats = rd.scope === 'all' ? [g].concat(g.livingOpps().map(p => p.game)) : g.livingOpps().map(p => p.game);
      const picks = chosen(g, e, ctx, () => seats.flatMap(h => { const cands = h.bf.filter(o => !o.phasedOut && F.matches(h, Object.assign({}, f, { controller: null }), o, ctx.src) && legalTarget(g, o, ctx)); if (!cands.length) return []; const p = h === g ? g.pilot.chooseOwnTargets ? g.pilot.chooseOwnTargets(g, cands, 1, 'destroy', ctx) : [] : g.pilot.chooseEnemyTargets ? g.pilot.chooseEnemyTargets(g, cands, 1, 'destroy') : cands.slice(0, 1); return (p || []).filter(o => cands.includes(o)).slice(0, 1); }));
      if (ctx.announcing) return false;
      let n = 0;
      for (const o of picks) { if (o.zone !== 'battlefield') continue; const h = o.home || g; if (h.destroy(o, rd.noRegen ? { noRegen: true } : undefined)) { n++; (ctx.died = ctx.died || []).push(o); (ctx.diedCtl = ctx.diedCtl || new Map()).set(o, h); } }   // (T29: whose it was, Demonic Junker's "a creature you controlled")
      g.sba(); if (g.table) g.table.settle();
      return n > 0;
    }
    if (rd.form === 'chosen_kind') {   // T29 (read/destroy.js): Season of Gathering
      if (ctx.announcing) return false;
      const k = g.pilot.chooseCardType(g, ctx.src || { def: { name: '?' } }, rd.kinds.slice(), [], { wipe: true });
      const kind = rd.kinds.includes(k) ? k : rd.kinds[0];
      g.note(`    chosen: ${kind}`);
      let n = 0;
      for (const h of [g].concat(g.table ? g.livingOpps().map(p => p.game).filter(Boolean) : [])) for (const o of h.bf.filter(x => x.zone === 'battlefield' && F.matches(h, { types: [kind] }, x, ctx.src))) if (h.destroy(o, rd.noRegen ? { noRegen: true } : undefined)) { n++; (ctx.died = ctx.died || []).push(o); }
      g.sba(); if (g.table) g.table.settle();
      return n > 0;
    }
    if (rd.form === 'countered') {   // P33h (read/destroy.js): the permanent whose ability the counter before countered
      if (ctx.announcing) return false;
      const o = (ctx.counteredAb || [])[0];
      if (!o || o.zone !== 'battlefield') return false;
      const h = o.home || g, r = h.destroy(o);
      if (r) { (ctx.died = ctx.died || []).push(o); (ctx.diedCtl = ctx.diedCtl || new Map()).set(o, h); }
      return !!r;
    }
    if (rd.form === 'except_chosen') {
      if (ctx.announcing || !ctx.spared) return false;
      let n = 0;
      for (const h of [g].concat(g.livingOpps().map(p => p.game))) for (const o of h.bf.filter(x => h.isCreature(x) && !ctx.spared.includes(x))) if (h.destroy(o)) n++;
      if (g.table) g.table.settle();
      return n > 0;
    }
    if (rd.form === 'same_name') {
      // "… and all other permanents with the same name as that permanent": the target's name as it last existed (608.2h)
      if (ctx.announcing) return false;
      const ref = ctx.removed; if (!ref) return false;
      const seats = [g].concat(g.livingOpps().map(p => p.game)).filter(Boolean);
      const victims = seats.flatMap(h => h.bf.filter(o => o !== ref && o.def.name === ref.def.name && F.matches(h, rd.kind, o, ctx.src)).map(o => [h, o]));
      const LB = g.table || g, own = !LB.lookBack; if (own) LB.lookBack = [];
      let gone = 0;
      try { for (const [h, o] of victims) if (h.destroy(o, rd.noRegen ? { noRegen: true } : undefined)) { gone++; (ctx.died = ctx.died || []).push(o); (ctx.removedAll = ctx.removedAll || []).push(o); } } finally { if (own) LB.lookBack = null; }
      if (victims.length) g.note(`    destroy every other ${ref.def.name}: ${gone}`);
      g.sba(); if (g.table) g.table.settle();
      return gone > 0;
    }
    if (rd.form === 'rest') {
      // What is kept is chosen (each player for their own, or you among everyone's: rd.chooser), then every other permanent of
      // rd.kill is destroyed at the same time (603.10a: each sees the others go).
      if (ctx.announcing) return false;
      const seats = [g].concat(g.livingOpps().map(p => p.game)).filter(Boolean);
      const fits = (h, o, f) => F.matches(h, f, o, ctx.src);
      const kept = new Set();
      if (rd.chooser === 'each') for (const h of seats) {
        const cs = h.bf.filter(o => fits(h, o, rd.keep));
        const k = cs.length <= rd.n && !rd.upTo ? cs : h.pilot.chooseKeepN ? h.pilot.chooseKeepN(h, cs, rd.n, ctx.src, { upTo: rd.upTo }) : cs.slice(0, rd.n);
        for (const o of k) kept.add(o);
        if (k.length) g.note(`    ${h.name} keeps ${k.map(o => o.def.name).join(', ')}`);
      } else {
        const cs = seats.flatMap(h => h.bf.filter(o => fits(h, o, rd.keep)));
        const k = g.pilot.chooseKeepN ? g.pilot.chooseKeepN(g, cs, rd.n, ctx.src, { upTo: rd.upTo, any: true }) : cs.filter(o => (o.home || g) === g).slice(0, rd.n);
        for (const o of k) kept.add(o);
        g.note(k.length ? `    keeps ${k.map(o => o.def.name).join(', ')}` : '    keeps nothing');
      }
      let gone = 0;
      const LB = g.table || g, own = !LB.lookBack; if (own) LB.lookBack = [];
      try {
        for (const h of seats) for (const o of h.bf.filter(o => fits(h, o, rd.kill) && !kept.has(o))) if (h.destroy(o, rd.noRegen ? { noRegen: true } : undefined)) { gone++; (ctx.died = ctx.died || []).push(o); (ctx.removedAll = ctx.removedAll || []).push(o); }
      } finally { if (own) LB.lookBack = null; }
      g.sba(); if (g.table) { g.table.crossDirty = true; g.table.settle(); }
      return gone > 0;
    }
    // Wrath of the Skies: "then you may pay any amount of {E}" — paid as it resolves, the limit is what was paid
    if (rd.mvMax === 'energy_paid' && !ctx.announcing && ctx.energyPaid == null) {
      const pc = g.you.pcounters = g.you.pcounters || {}, have = pc.energy || 0;
      let k = have > 0 && g.pilot.chooseEnergyPay ? g.pilot.chooseEnergyPay(g, have, ctx, { src: ctx.src, mvWipe: e.target && e.target.object }) : 0;
      k = Math.max(0, Math.min(have, Math.floor(+k || 0)));
      if (k) { pc.energy = have - k; g.note(`    pays ${k} energy`); g.dirty(); }
      ctx.energyPaid = k;
    }
    // "Destroy that creature at end of combat" (Gorgon Recluse), "destroy it at the beginning of the next end step" (Hornet
    // Cannon's token, Stone Giant's target): a delayed trigger (603.7) about those objects only (400.7: not if they left).
    if (rd.form === 'later') {
      if (ctx.announcing) return false;
      let objs = [];
      if (rd.of === 'made') objs = (ctx.last || []).filter(o => o && o.zone === 'battlefield');
      else if (rd.of === 'target') { const v = [...((ctx.picked && ctx.picked.values()) || [])].filter(x => Array.isArray(x) && x.some(o => o && o.zone === 'battlefield')).pop(); objs = (v || []).filter(o => o && o.zone === 'battlefield'); }
      else if (rd.of === 'self') objs = ctx.src && ctx.src.zone === 'battlefield' ? [ctx.src] : [];
      else if (rd.of === 'other') { const o = ctx.evt && (ctx.evt.other || ctx.evt.obj); objs = o && o.zone === 'battlefield' ? [o] : []; }
      else if (ctx.evt && ctx.evt.obj && ctx.evt.obj.zone === 'battlefield') objs = [ctx.evt.obj];
      if (!objs.length) { g.note('    nothing to destroy later: it has left the battlefield'); return false; }
      const atKey = g.turnKey;   // (T11: "if it attacked this turn": the turn the ability resolved in)
      for (const o of objs) {
        const at = rd.of === 'event' && ctx.evt.objEntry != null ? ctx.evt.objEntry : o.bfEntries || 0;
        later(g, ctx, rd.when, () => {
          if (o.zone !== 'battlefield' || (o.bfEntries || 0) !== at) { g.note(`    ${o.def.name} is no longer there: nothing is destroyed`); return; }
          if (rd.ifAttacked && o.attackedKey !== atKey) { g.note(`    ${o.def.name} did not attack this turn: it is not destroyed`); return; }   // T11 (Berserk)
          g.note(`    destroy ${o.def.name}`); (o.home || g).destroy(o, rd.noRegen ? { noRegen: true } : undefined); g.sba(); if (g.table) g.table.settle();
        });
      }
      return true;
    }
    // "Destroy target creature. It can't be regenerated." (Necrite, Terror): the rider is part of the destruction (701.19c).
    if (rd.regenNext && ctx.next && ctx.next.op === 'restriction' && !ctx.announcing) ctx.skipNext = true;
    return removal(g, e, ctx, (o, h) => { if (rd.ifMv && !F.matches(o.home || h || g, { mv_cmp: rd.ifMv }, o, ctx.src)) { g.note(`    ${o.def.name}'s mana value is over ${rd.ifMv.n}: not destroyed`); return false; }   // T101: "if it has mana value N or less" (Fatal Push), checked as it resolves
      const ctl = o.home || h || g; const r = (h || g).destroy(o, rd.noRegen ? { noRegen: true } : undefined); if (r) { (ctx.died = ctx.died || []).push(o); (ctx.diedCtl = ctx.diedCtl || new Map()).set(o, ctl); } if (o.zone === 'graveyard' && !o.isToken) (ctx.wentToGy = ctx.wentToGy || []).push(o); return r; }); },   // ctx.died: "if it dies this way" (read/branch.js died_way)   // "put into a graveyard this way" (Zero Point Ballad)
  bounce(g, e, ctx) {
    // P20: every wording decision is read/bounce.js's (e.rd); this reads fields only.
    const rd = rdP20(e, ctx);
    if (rd.form === 'unread') { if (ctx.announcing) return false; return skip(g, ctx, 'bounce: ' + rd.unread); }
    if (rd.form === 'by') return false;                                     // another part's code does it (Hellkite Courser: play_from_zone)
    // T38: "Target opponent / Each opponent chooses a <kind> they control (with the greatest mana value …) and returns it"
    // (Teferi, Temporal Pilgrim; Summon: Valefor): the player is the target (chosen on announcement); each such player chooses
    // one of their own as it resolves (the person is asked), in turn order (101.4), then all of them return together
    if (rd.form === 'chooses') {
      const T = g.table;
      if (rd.chooser === 'target') chosenPlayer(g, e, ctx);
      if (ctx.announcing) return false;
      let seats;
      if (rd.chooser === 'target') { const p = ctx.tpPick && ctx.tpPick.get(e); seats = p && p.opp && !p.opp.dead && p.opp.game && !p.opp.game.eliminated ? [p.opp.game] : []; if (!seats.length) return false; }
      else { const order = T ? T.games.slice(T.games.indexOf(T.active)).concat(T.games.slice(0, T.games.indexOf(T.active))) : []; seats = order.filter(h => (rd.chooser === 'all' || h !== g) && !h.eliminated && !h.over); }   // (T79 'all': each player, you too)
      const isKind = (h, o) => rd.kind === 'permanent' ? true : rd.kind === 'nonland permanent' ? !o.def.types.has('land') : rd.kind === 'creature' ? h.isCreature(o) : o.def.types.has(rd.kind);
      const picks = [];
      for (const h of seats) {
        let cs = h.bf.filter(o => o.zone === 'battlefield' && isKind(h, o));
        if (rd.gm && cs.length) { const val = o => (rd.gm.stat === 'power' ? h.chars(o).power : (o.def.mv || 0)); const top = rd.gm.least ? Math.min(...cs.map(val)) : Math.max(...cs.map(val)); cs = cs.filter(o => val(o) === top); }
        if (!cs.length) continue;
        const c = cs.length > 1 && h.pilot.chooseOwnTargets ? (h.pilot.chooseOwnTargets(h, cs, 1, { op: 'bounce', optional: false, src: ctx.src }) || [])[0] || cs[0] : cs[0];
        if (c && cs.includes(c)) picks.push([h, c]);
      }
      for (const [h, c] of picks) if (c.zone === 'battlefield' && h.bf.includes(c)) { g.note(`    ${h.name} returns ${c.def.name}`); h.move(c, 'hand'); }
      return picks.length > 0;
    }
    // "Return it to its owner's hand at the beginning of the next end step / at end of combat" (The Scarab God, Wall of Junk,
    // Kaijin): a delayed trigger (603.7) about the same object (400.7: not if it has left that zone since); "return it" about
    // what an earlier effect returned to the battlefield (Greasefang) or made
    if (rd.form === 'later' || rd.form === 'revived') {
      if (ctx.announcing) return false;
      const objs = rd.of === 'revived' || rd.form === 'revived' ? (ctx.revived || []) : rd.of === 'made' ? (ctx.last || []) : rd.of === 'self' ? [ctx.src].filter(o => o && o.zone === 'battlefield') : [ctx.evt && ctx.evt.obj].filter(Boolean);   // T97: 'self' (Rakalite, Sakashima's granted ability)
      const games = g.table ? g.table.games : [g];
      const keep = objs.filter(o => o && o.zone !== 'gone').map(o => ({ o, zone: o.zone, moves: o.moves || 0 }));
      if (!keep.length) return false;
      const go = () => { let k = 0; for (const { o, zone, moves } of keep) { const h = games.find(x => (zone === 'battlefield' ? x.bf : x.you[zone] || []).includes(o)); if (!h || o.zone !== zone || (o.moves || 0) !== moves) { g.note(`    ${o.def.name} is no longer there: it doesn't return`); continue; } h.move(o, 'hand'); h.note(`    ${o.def.name} returns to its owner's hand`); k++; } return k > 0; };
      if (rd.form === 'revived') return go();
      later(g, ctx, rd.when, go);
      return true;
    }
    // "Put your commander into your hand from the command zone" (Command Beacon): a commander this player owns that is in the
    // command zone; with two there, the player chooses one. (The commander tax counts casts, so it stays as it was, 903.8.)
    if (rd.form === 'command') {
      if (ctx.announcing) return false;
      const cands = g.you.command.filter(o => o.isCommander);
      const o = cands.length > 1 ? g.pilot.chooseCards(g, cands, 1, 'hand')[0] : cands[0];
      if (!o) return false;
      g.note(`    ${o.def.name} goes from the command zone to ${g.name}'s hand`); g.move(o, 'hand', { commanderChoice: true });
      return o.zone === 'hand';
    }
    // "Put all cards exiled with this enchantment into their owners' hands" (Connecting the Dots, Bomat Courier, Kyren Archive):
    // what its own exile marked (exiledWith), wherever the source is now (it was sacrificed as a cost); each to its owner's hand.
    if (rd.form === 'exiled_with' || rd.form === 'exiled') {
      if (ctx.announcing) return false;
      const games = g.table ? g.table.games : [g];
      const cards = rd.form === 'exiled_with' ? games.flatMap(h => h.you.exile.filter(o => o.exiledWith === ctx.src).map(o => [h, o]))
        : (ctx.exiled || []).map(o => [games.find(h => h.you.exile.includes(o)), o]).filter(([h]) => h);
      for (const [h, o] of cards) { h.note(`    ${o.def.name} returns to ${h.name}'s hand`); h.move(o, 'hand'); }
      return cards.length > 0;
    }
    // "Return the exiled card to its owner's hand" (Champions of the Perfect): the card it beheld and exiled.
    if (rd.form === 'beheld') {
      if (ctx.announcing) return false;
      const o = ctx.src && ctx.src.beheld; if (!o) return false; ctx.src.beheld = null;
      if (o.zone !== 'exile') return false;
      g.move(o, 'hand'); g.note(`    ${o.def.name} returns to hand`); return true;
    }
    // "Return that spell to its owner's hand" (Krark, the Thumbless): the spell that triggered it, off the stack.
    if (rd.form === 'that_spell') {
      if (ctx.announcing) return false;
      const sp = ctx.evt && ctx.evt.obj, T = g.table;
      const item = T && sp && T.stack.find(x => x.obj === sp && x.kind === 'spell');
      if (!item) return false;
      return bounceSpell(g, T, item);
    }
    // T40: the card an "exile … until you exile a nonland card" stopped on, into its owner's hand if it is still in exile
    // (cast, it has left: nothing to do). Not found: a gap, never a guess.
    if (rd.form === 'until_hit') {
      if (ctx.announcing) return false;
      const c = ctx.untilHit;
      if (!c) return skip(g, ctx, 'bounce: no card exiled to put into the hand: ' + (rd.words || ''));
      if (c.zone !== 'exile' || !g.you.exile.includes(c)) return false;
      g.move(c, 'hand'); g.note(`    into the hand: ${c.def.name}`); ctx.last = [c];
      return true;
    }
    // "Put one of them / that card into your hand": from the cards just looked at or revealed (121.1: not a draw)
    if (rd.form === 'pick') {
      if (ctx.announcing) return false;
      const looked = (ctx.revealed || []).filter(o => o.zone === 'library' && g.you.library.includes(o));
      let picks;
      if (rd.anaphor === 'it' && ctx.revealHit) picks = looked.includes(ctx.revealHit) ? [ctx.revealHit] : [];
      else if (rd.n === 'rest') picks = looked;
      else { const n = rd.n === 'any' ? looked.length : rd.n; picks = looked.length && n ? g.pilot.chooseCards(g, looked, Math.min(n, looked.length), 'hand') : []; }
      if (rd.may && picks.length && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, 'put ' + picks.map(o => o.def.name).join(', ') + ' into your hand')) picks = [];
      for (const o of picks) g.move(o, 'hand');
      if (picks.length) g.note(`    into the hand: ${picks.length === 1 ? picks[0].def.name : picks.length + ' cards'}`);
      ctx.last = picks; ctx.revealed = ctx.revealed ? ctx.revealed.filter(o => o.zone === 'library') : ctx.revealed;
      return picks.length > 0;
    }
    // "Return target spell to its owner's hand" (Bilbo's Gambit): aimed at a spell on the stack as it is cast (ctx.aim, as a
    // counterspell is); on resolution, if that spell is still on the stack it leaves it: a copy ceases to exist (707.10a),
    // a card goes to its owner's hand. It is not countered (no "countered" event; "can't be countered" does not stop it).
    // "Return target spell or creature" (Venser, Shaper Savant): one target, a spell (when cast in answer to one) or a permanent.
    // (a trigger has no aim: "target spell or permanent" (Venser) is aimed at another player's spell on the stack when there is one)
    if (rd.form === 'spell_or_permanent' && ctx.announcing && !ctx.aim && g.table) {
      const T = g.table, f = e.target && e.target.object || {};
      const cands = T.stack.filter(it => it.kind === 'spell' && it.obj && it.obj !== ctx.src && it.g !== g && counterFits(e, it) && (!f.controller || f.controller !== 'you'));
      const it = cands.length && g.pilot.chooseStackSpell ? g.pilot.chooseStackSpell(g, cands, ctx.src) : null;
      if (it) { ctx.picked.set(e, [it]); return false; }
    }
    if (rd.form === 'spell' || (rd.form === 'spell_or_permanent' && ((ctx.announcing && ctx.aim && ctx.aim.kind === 'spell') || (!ctx.announcing && ctx.picked && (ctx.picked.get(e) || [])[0] && ctx.picked.get(e)[0].kind === 'spell')))) {
      const T = g.table;
      if (!T) return false;
      if (ctx.announcing) {
        if (ctx.aim && ctx.aim.kind === 'spell') { ctx.picked.set(e, [ctx.aim]); return false; }
        const f = e.target && e.target.object || {};
        const cands = T.stack.filter(it => it.kind === 'spell' && it.obj && it.obj !== ctx.src && counterFits(e, it)
          && (!f.controller || f.controller === 'any' || (f.controller === 'you' ? it.g === g : f.controller === 'opp' ? it.g !== g : true)));
        const it = cands.length ? (g.pilot.chooseStackSpell ? g.pilot.chooseStackSpell(g, cands, ctx.src) : cands[cands.length - 1]) : null;
        if (it) ctx.picked.set(e, [it]);
        return false;
      }
      const item = (ctx.picked && ctx.picked.get(e) && ctx.picked.get(e)[0]) || null;
      if (!item || item.kind !== 'spell' || T.stack.indexOf(item) < 0) return false;
      return bounceSpell(g, T, item);
    }
    if (rd.form !== 'permanent' && rd.form !== 'spell_or_permanent') return false;
    // "You may return …": its controller decides as it resolves (the targets were chosen as it was put on the stack)
    if (rd.may && !ctx.announcing && g.pilot.chooseMay && ctx.mayAsked !== e && !g.pilot.chooseMay(g, ctx, rd.words || 'return it to its owner\'s hand')) return false;
    // to its OWNER's hand (a permanent another player controls goes to that player's hand, 400.3); a token there ceases to
    // exist (704.5d, Game#move); a commander's owner may put it into the command zone instead (903.9b, Game#move)
    return removal(g, e, ctx, (o, h) => (h || g).move(o, 'hand'));
  },
  exile(g, e, ctx) {
    // P10: every wording decision is read/exile.js's (e.rd); this reads fields only.
    const rd = RD_EX.read(e, ctx.rec ? ctx.rec.a : null, ctx.src && ctx.src.def) || { form: 'unread', unread: String(e.text || '') };
    if (rd.form === 'by' || rd.form === 'replace' || rd.form === 'hideaway' || rd.form === 'stack_instead') return false;   // read and done elsewhere
    if (rd.form === 'unread') { if (ctx.announcing) return false; return skip(g, ctx, 'exile: ' + rd.unread); }
    // "You may exile …": its controller decides as it resolves (the targets were chosen as it was put on the stack).
    if (rd.may && !ctx.announcing && ctx.mayAsked !== e && ctx.mayAskedRd !== rd && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, rd.words || 'exile')) return false;
    if (!rd.until || ctx.announcing) return exileBy(g, e, ctx, rd);
    // "… until this <permanent> leaves the battlefield" (610.3): back under its owner's control (a card from a hand, to that
    // hand) when the source leaves; at once if it has already left.
    const games = g.table ? g.table.games : [g], before = games.map(h => new Set(h.you.exile));
    const did = exileBy(g, e, ctx, rd);
    const taken = [];
    games.forEach((h, i) => { for (const o of h.you.exile) if (!before[i].has(o) && o !== ctx.src) taken.push({ o, h, to: rd.form === 'hand' ? 'hand' : null }); });
    const src = ctx.src;
    if (rd.until === 'monarch_opp') { if (taken.length && g.table) (g.table.monarchReturns = g.table.monarchReturns || []).push({ by: g, taken, src: src && src.def.name }); return did; }
    if (taken.length && src && src.zone === 'battlefield') src.exileUntil = (src.exileUntil || []).concat(taken);
    else for (const { o, h, to } of taken) h.move(o, to || (o.def.isPermanent ? 'battlefield' : 'hand'));
    return did;
  },
  tuck(g, e, ctx) {
    // P20: every wording decision is read/tuck.js's (e.rd); this reads fields only.
    const rd = rdP20(e, ctx);
    if (rd.form === 'by') return false;
    if (rd.form === 'unread') { if (ctx.announcing) return false; return skip(g, ctx, 'tuck: ' + rd.unread); }
    // T2: a spell on the stack into its owner's library (Subtlety, Commit): aimed as this is put on the stack (bounce's 'spell'
    // forms); on resolution, if it is still there, it leaves the stack (not countered): a copy ceases to exist (707.10a)
    const isSpellPick = () => (ctx.announcing ? !!(ctx.aim && ctx.aim.kind === 'spell') : !!(ctx.picked && (ctx.picked.get(e) || [])[0] && ctx.picked.get(e)[0].kind === 'spell'));
    if (rd.form === 'spell' || (rd.form === 'spell_or_permanent' && (ctx.announcing && !ctx.aim && g.table ? true : isSpellPick()))) {
      const T = g.table;
      if (!T) return false;
      const fits = it => it.kind === 'spell' && it.obj && it.obj !== ctx.src && (rd.permTypes ? true : counterFits(e, it)) && (!rd.spellTypes || rd.spellTypes.some(t => t === 'noncreature' ? !it.obj.def.types.has('creature') : it.obj.def.types.has(t))) && !(rd.nonland && it.obj.def.types.has('land')) && !(rd.colours && !rd.colours.some(c => (it.obj.def.colors || []).includes(c)));
      if (ctx.announcing) {
        if (ctx.aim && ctx.aim.kind === 'spell') { if (fits(ctx.aim)) ctx.picked.set(e, [ctx.aim]); return false; }
        const cands = T.stack.filter(it => fits(it) && (rd.form === 'spell' || it.g !== g));
        const it = cands.length && !(rd.upTo && cands.every(x => x.g === g)) ? (g.pilot.chooseStackSpell ? g.pilot.chooseStackSpell(g, cands, ctx.src) : cands[cands.length - 1]) : null;
        if (it) ctx.picked.set(e, [it]);
        if (it || rd.form === 'spell') return false;
      } else {
        const item = (ctx.picked && ctx.picked.get(e) && ctx.picked.get(e)[0]) || null;
        if (!item || item.kind !== 'spell' || T.stack.indexOf(item) < 0) return false;
        T.stack.splice(T.stack.indexOf(item), 1);
        const sp = item.obj, owner = item.g;
        if (item.copy) { owner.note(`    the copy of ${sp.def.name} leaves the stack and ceases to exist`); return true; }
        if (sp.frontDef) { sp.def = sp.frontDef; sp.frontDef = null; }
        let pos = rd.pos;
        if (pos === 'choice') pos = (owner.pilot.tuckOnTop ? owner.pilot.tuckOnTop(owner, sp, owner) : true) ? 'top' : 'bottom';
        owner.move(sp, 'library', pos === 'bottom' ? { bottom: true } : pos === 'nth' ? { fromTop: rd.nth - 1 } : {});
        owner.note(`    ${sp.def.name} goes into ${owner.name}'s library (${pos === 'nth' ? rd.nth + ' from the top' : pos})`);
        return true;
      }
    }
    if (ctx.announcing && rd.form !== 'permanent' && rd.form !== 'spell_or_permanent' && !(rd.form === 'graveyard' && rd.targeted)) return false;
    if (rd.may && !ctx.announcing && rd.form !== 'permanent' && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, rd.words || 'put it into a library')) return false;
    // the cards put into one library at the same time, top or bottom: the player who puts them there orders them (401.4); one
    // in a random order is shuffled first
    const place = (h, cards, pos, order, chooser) => {
      if (!cards.length) return;
      let list = cards.slice();
      if (order === 'random') h.shuffle(list);
      else if (list.length > 1) { const c = chooser || h; const o = c.pilot.chooseOrder ? c.pilot.chooseOrder(c, list, pos === 'top' ? 'library_top' : 'library_bottom') : null; if (o && o.length === list.length && o.every(x => list.includes(x))) list = o; }
      if (pos === 'top') for (const o of list.slice().reverse()) h.move(o, 'library');
      else for (const o of list) h.move(o, 'library', { bottom: true });
    };
    // "…and the rest on the bottom of your library in a random order / in any order": the cards looked at that are left
    if (rd.form === 'rest' && rd.theirs) {   // (T2: "put that card on the bottom of that player's library", Jace's +2: the card looked at, wherever)
      const c = (ctx.revealed || []).find(o => o.zone === 'library'), h = c && (g.table ? g.table.games : [g]).find(x => x.you.library.includes(c));
      if (!h) return false;
      const L = h.you.library; L.splice(L.indexOf(c), 1); if (rd.pos === 'top') L.unshift(c); else L.push(c); h.dirty();
      g.note(`    ${g.name} puts the card on the ${rd.pos} of ${h.name}'s library`); ctx.revealed = null; return true;
    }
    // T138: the rest of the cards revealed from another player's library (Lonis): that library, in a random order, its owner's
    if (rd.form === 'rest' && rd.lib === 'revealed') {
      const h = (g.table ? g.table.games : [g]).find(x => (ctx.revealed || []).some(o => x.you.library.includes(o)));
      if (!h) return false;
      const L = h.you.library, rest = ctx.revealed.filter(o => L.includes(o)); h.shuffle(rest);
      for (const o of rest) L.splice(L.indexOf(o), 1);
      L.push(...rest); h.dirty();
      h.note(`    ${h.name} puts the rest (${rest.length}) on the bottom of their library in a random order`); ctx.revealed = null; return rest.length > 0;
    }
    if (rd.form === 'rest') {
      if (!ctx.revealed) return false;
      const rest = ctx.revealed.filter(o => o.zone === 'library' && g.you.library.includes(o));
      const L = g.you.library;
      if (rd.pos === 'shuffle') { g.shuffle(L); g.note(`    ${g.name} shuffles the rest into their library`); ctx.revealed = null; return true; }   // (T2: Genesis Hydra: the rest are still in the library)
      // the choices are made while the cards are still in the library (the person's prompt names cards of their own library)
      let list = rest.slice(), keep = [];
      // "put one of them on the bottom" (Expressive Iteration): N of them; the others stay looked at for the next clause
      if (rd.n && rd.n < list.length) { const pk = (g.pilot.chooseCards(g, list, rd.n, rd.pos === 'top' ? 'library_top' : 'library_bottom') || []).filter(o => list.includes(o)).slice(0, rd.n); list = pk.length ? pk : list.slice(0, rd.n); keep = rest.filter(o => !list.includes(o)); }
      else if (rd.order === 'random') g.shuffle(list);
      else if (list.length > 1 && g.pilot.chooseOrder) { const o = g.pilot.chooseOrder(g, list, rd.pos === 'top' ? 'library_top' : 'library_bottom'); if (o && o.length === list.length) list = o; }
      for (const o of list) L.splice(L.indexOf(o), 1);
      if (rd.pos === 'top') L.unshift(...list); else L.push(...list);
      g.dirty();
      ctx.revealed = keep.length ? keep : null;
      return list.length > 0;
    }
    if (rd.form === 'hand') {
      const tp = rd.who === 'target' ? chosenPlayer(g, e, ctx) : null;   // the targeted player's hand: that player chooses (Chimney Imp)
      if (rd.who === 'target' && (!tp || (tp.opp && tp.opp.dead))) return false;
      // (T2 'that': the step's player, Teferi's Puzzle Box: the event's player, else the active player)
      const ts = rd.who === 'that' ? thatSeat(g, e, ctx, rd) : null;   // (T2: the event's / step's player, Teferi's Puzzle Box)
      if (rd.who === 'that' && !ts) return skip(g, ctx, 'tuck: no player for "that player"');
      const seats = rd.who === 'each' && g.table ? apnap(g, [g].concat(g.livingOpps ? g.livingOpps() : [])) : rd.who === 'target' ? [tp.self ? g : tp.opp] : rd.who === 'that' ? [ts] : [g];
      ctx.amountBy = new Map(); let any = false;
      for (const seat of seats) {
        const h = seat === g ? g : seatGame(g, seat); if (!h || h.eliminated) continue;
        const max = h.you.hand.length;
        const n = rd.n === 'all' ? max : rd.n === 'x' ? Math.min(max, Math.max(0, ctx.x || 0)) : rd.n === 'any' ? null : Math.min(rd.n, max);
        const picks = rd.chooser === 'you' && h !== g && typeof n === 'number' ? (g.pilot.chooseCards(g, h.you.hand.slice(), n, null, `Choose ${n === 1 ? 'a card' : n + ' cards'} from ${h.name}'s hand to put into their library`) || []).filter(o => h.you.hand.includes(o)).slice(0, n) : rd.n === 'all' ? h.you.hand.slice() : rd.n === 'any' ? (h.pilot.chooseDiscardUpTo ? h.pilot.chooseDiscardUpTo(h, max, { purpose: 'library' }) : []) : h.pilot.chooseDiscard(h, n, null, { purpose: 'library' });
        if (rd.gy) for (const o of h.you.graveyard.slice()) h.move(o, 'library');   // "… their hand and graveyard into their library"
        if (rd.pos === 'shuffle') { for (const o of picks) h.move(o, 'library'); h.shuffle(h.you.library); }
        else place(h, picks, rd.pos, rd.order || 'any');
        if (picks.length) h.note(`    ${h.name} puts ${picks.length} card${picks.length > 1 ? 's' : ''} from hand into the library${rd.pos === 'shuffle' ? ' and shuffles' : rd.pos === 'top' ? ' (top)' : ' (bottom)'}`);
        ctx.amountBy.set(seat, picks.length); any = any || picks.length > 0;
      }
      ctx.amount = ctx.amountBy.get(g) || 0;
      return any;
    }
    // "Shuffle Blue Sun's Zenith into its owner's library": the spell itself, as it finishes resolving (cast, ctx.selfTuck)
    if (rd.form === 'self_spell') { if (ctx.spell && ctx.src && ctx.src.zone === 'stack') { ctx.selfTuck = { pos: rd.pos, nth: rd.nth }; return true; } return false; }
    // "When Vigor is put into a graveyard from anywhere, shuffle it into its owner's library": the card, if it is still there
    if (rd.form === 'self_gy') {
      const z = rd.zone || 'graveyard';   // (T2: 'exile': God-Eternal Rhonas put into exile, then into the library)
      const o = ctx.src, h = o && (g.table ? g.table.games : [g]).find(x => x.you[z].includes(o));
      if (!h) return false;
      if (rd.pos === 'nth' && rd.nth > 0) { h.move(o, 'library', { fromTop: rd.nth - 1 }); h.note(`    ${o.def.name} goes into ${h.name}'s library ${rd.nth === 2 ? 'second' : rd.nth === 3 ? 'third' : rd.nth + 'th'} from the top`); return true; }
      if (rd.pos === 'top' || rd.pos === 'bottom') { h.move(o, 'library', rd.pos === 'bottom' ? { bottom: true } : {}); h.note(`    ${o.def.name} goes on the ${rd.pos} of ${h.name}'s library`); return true; }   // (Champion of Stray Souls)
      h.move(o, 'library'); h.shuffle(h.you.library); h.note(`    ${o.def.name} is shuffled into ${h.name}'s library`);
      return true;
    }
    if (rd.form === 'exiled') {
      const games = g.table ? g.table.games : [g];
      const cards = (ctx.exiled && ctx.exiled.length ? ctx.exiled : games.flatMap(h => h.you.exile.filter(o => o.exiledWith === ctx.src)));
      const by = new Map();
      for (const o of cards) { const h = games.find(x => x.you.exile.includes(o)); if (h) { if (!by.has(h)) by.set(h, []); by.get(h).push(o); } }
      // T53: another player's cards this ability exiled (Game#borrow: a stand-in here, the card in its owner's exile); one cast
      // this way has left exile (its stand-in is no longer held)
      for (const p of ctx.exiledBorrowed || []) {
        if (!p.stolen || !p.stolen.held || p.zone !== 'exile') continue;
        const { from: h, card } = p.stolen; if (card.zone !== 'exile' || !h.you.exile.includes(card)) continue;
        const i = g.you.exile.indexOf(p); if (i >= 0) g.you.exile.splice(i, 1); p.zone = 'gone'; p.stolen.held = false;
        if (!by.has(h)) by.set(h, []); by.get(h).push(card);
      }
      for (const [h, cs] of by) { if (rd.pos === 'shuffle') { for (const o of cs) h.move(o, 'library'); h.shuffle(h.you.library); } else place(h, cs, rd.pos, rd.order || 'any'); }
      return by.size > 0;
    }
    if (rd.form === 'graveyard') {
      // "Shuffle your graveyard into your library" (Elixir of Immortality), "Put target creature card from your graveyard on
      // top of your library" (Volrath's Stronghold), "Target player shuffles their graveyard into their library" (Blessed
      // Respite), "Each player shuffles their graveyard into their library"; a target in a graveyard is chosen as it is put on
      // the stack (PICK_ZONE: legal while it is still there)
      const f = (e.target && e.target.object) || {};
      const fit = Object.assign({}, f, { zone: undefined, controller: undefined, all: undefined });
      let seats;
      if (rd.who === 'each') seats = [g].concat(g.livingOpps ? g.livingOpps().map(p => p.game).filter(Boolean) : []);
      else if (rd.who === 'player') { const s = side(e, ctx, 'you'); seats = s === 'you' ? [g] : oppsFor(g, s).map(p => p.game).filter(Boolean); }
      else if (rd.who === 'any') seats = [g].concat(g.livingOpps ? g.livingOpps().map(p => p.game).filter(Boolean) : []);
      else seats = [g];
      if (rd.n === 'all') {
        if (ctx.announcing) return false;
        let k = 0;
        for (const h of seats) { const cs = h.you.graveyard.filter(o => F.matches(h, fit, o, ctx.src)); for (const o of cs) h.move(o, 'library'); k += cs.length; if (rd.pos === 'shuffle') h.shuffle(h.you.library); else if (cs.length) h.note(`    ${cs.length} cards from the graveyard → library`); }
        ctx.amount = k; return k > 0;
      }
      const cands = seats.flatMap(h => h.you.graveyard.filter(o => F.matches(h, fit, o, ctx.src)));
      const n = rd.n === 'any' ? cands.length : rd.n;
      const pick = () => (cands.length && n ? (seats.length === 1 && seats[0] === g ? g.pilot.chooseCards(g, cands, Math.min(n, cands.length), rd.pos === 'top' ? 'library_top' : 'library') : (g.pilot.chooseGraveyardTargets ? g.pilot.chooseGraveyardTargets(g, cands, Math.min(n, cands.length), 'tuck') : cands.slice(0, n))) : []);
      const picks = rd.targeted ? chosen(g, e, ctx, pick) : pick();
      if (ctx.announcing) return false;
      const by = new Map();
      for (const o of picks) { const h = seats.find(x => x.you.graveyard.includes(o)); if (h) { if (!by.has(h)) by.set(h, []); by.get(h).push(o); } }
      for (const [h, cs] of by) { if (rd.pos === 'shuffle') { for (const o of cs) h.move(o, 'library'); h.shuffle(h.you.library); } else place(h, cs, rd.pos === 'nth' ? 'top' : rd.pos, rd.order || 'any'); }   // their owner orders them (401.4)
      if (picks.length) g.note(`    ${picks.length === 1 ? picks[0].def.name : picks.length + ' cards'} from the graveyard → library${rd.pos === 'top' ? ' (top)' : rd.pos === 'bottom' ? ' (bottom)' : ''}`);
      ctx.amount = picks.length;
      return picks.length > 0;
    }
    if (rd.form !== 'permanent' && rd.form !== 'spell_or_permanent') return false;
    // A permanent into its OWNER's library (400.3): on top, on the bottom, Nth from the top, shuffled in, or the owner's choice
    // of the top or the bottom (Hinder, Run Behind); several going to one library at once are ordered by their owner (401.4).
    // The owner is remembered for "then reveals the top card of their library" (runList).
    if (rd.may && !ctx.announcing && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, rd.words || 'put it into its owner\'s library')) return false;
    const moved = new Map();
    const did = removal(g, e, ctx, (o, h) => {
      const card = o.stolen ? o.stolen.card : o, owner = o.stolen ? o.stolen.from : (h || g);
      let pos = rd.pos;
      if (pos === 'choice' || pos === 'choice_nth') { const top = owner.pilot.tuckOnTop ? owner.pilot.tuckOnTop(owner, card, owner) : true; pos = top ? (pos === 'choice_nth' ? 'nth' : 'top') : 'bottom'; owner.note(`    ${owner.name} puts ${card.def.name} ${pos === 'bottom' ? 'on the bottom' : pos === 'nth' ? rd.nth + (rd.nth === 2 ? 'nd' : 'rd') + ' from the top' : 'on top'}`); }
      const nth = rd.nth === 'x' ? Math.max(0, F.quantity(g, e.n, ctx, 0) || 0) + 1 : rd.nth;   // (Underdark Rift: just beneath the top X)
      (h || g).move(o, 'library', pos === 'bottom' ? { bottom: true } : pos === 'nth' ? { fromTop: nth - 1 } : {});
      if (card.zone === 'library') { if (!moved.has(owner)) moved.set(owner, []); moved.get(owner).push({ card, pos }); }
      ctx.thatOwner = owner;
    });
    for (const [owner, list] of moved) {
      if (rd.pos === 'shuffle') { owner.shuffle(owner.you.library); owner.note(`    ${owner.name} shuffles ${list.length === 1 ? list[0].card.def.name : list.length + ' cards'} into their library`); continue; }
      // 401.4: two or more put on the top (or the bottom) at the same time: their owner orders them
      for (const where of ['top', 'bottom']) {
        const cs = list.filter(x => x.pos === where).map(x => x.card).filter(c => c.zone === 'library');
        if (cs.length < 2 || !owner.pilot.chooseOrder) continue;
        const L = owner.you.library, ord = owner.pilot.chooseOrder(owner, cs, where === 'top' ? 'library_top' : 'library_bottom');
        if (!ord || ord.length !== cs.length || !ord.every(c => cs.includes(c))) continue;
        for (const c of cs) L.splice(L.indexOf(c), 1);
        if (where === 'top') L.unshift(...ord); else L.push(...ord);
        owner.dirty();
      }
    }
    return did;
  },
  // P26f: what phases out (702.26), from the reader (read/phase_out.js e.rd). A phased-out permanent is treated as though it
  // doesn't exist (Game#phaseOut takes it off the battlefield list without a zone change); Auras and Equipment attached to it
  // phase out with it (702.26g, Game#phaseOutWith); it phases in during the untap step of the player who controlled it
  // (502.1, Game#untapPhasing), or, "until <source> leaves the battlefield", as that source leaves (Game#phaseInLeft).
  // Teferi's Protection's life total and protection are the spell's other clauses.
  phase_out(g, e, ctx) {
    const rd = e.rd || require('./read/phase_out').read(e, (ctx.rec && ctx.rec.a) || { text: ctx.abilityText }, ctx.src && ctx.src.def) || {};
    if (rd.unread) { if (ctx.announcing) return false; return skip(g, ctx, 'phase_out: ' + String(rd.unread).slice(0, 80)); }
    const onBf = o => o && o.zone === 'battlefield';
    const f = Object.assign({}, (e.target && e.target.object) || {}, { all: null, or_self: null, text: /^(?:nonland|nonland permanents?)$/i.test(String((e.target && e.target.object && e.target.object.text) || '')) ? 'nonland' : null });
    const phase = list => {
      const hit = [...new Set(list.filter(onBf))];
      for (const o of hit) {
        if (!onBf(o)) continue;                                        // (it went out with its host)
        const h = o.home || g;
        h.phaseOutWith([o]);
        if (rd.until === 'source_leaves' && ctx.src) o.phaseUntil = { src: ctx.src, tapIn: !!rd.tapIn };
      }
      if (hit.length) { g.dirty(); if (g.table) g.table.crossDirty = true; }
      return hit.length > 0;
    };
    let hit = [];
    if (rd.what === 'target' || rd.what === 'self_and') {
      const n = rd.n === 'x' ? Math.max(0, ctx.x || 0) : rd.n === 'any' ? 99 : rd.n || 1;
      const ctl = f.controller;
      const ok = o => F.matches(o.home || g, Object.assign({}, f, { controller: null, other: null }), o, ctx.src) && (!(rd.other || f.other) || o !== ctx.src)
        && (ctl === 'you' ? (o.home || g) === g : ctl === 'opp' ? (o.home || g) !== g : true);
      const own = g.bf.filter(o => onBf(o) && ok(o)), foe = g.foreignBf().filter(o => onBf(o) && ok(o) && legalTarget(g, o, ctx));
      const picks = chosen(g, e, ctx, () => {
        if (!n) return [];
        if (ctl === 'you') return g.wantTarget && own.includes(g.wantTarget) ? [g.wantTarget] : g.pilot.chooseCreatures(g, own, n, rd.upTo ? 'permanent_optional' : 'protect', ctx);
        // the AI aims at another player's permanent (or its own, when it cast this to save one: g.wantTarget); every legal one may be chosen (the person)
        const cands = foe.concat(g.wantTarget && own.includes(g.wantTarget) ? [g.wantTarget] : []);
        return g.pilot.chooseEnemyTargets(g, cands, n, 'phase_out', () => own.concat(foe), false, !!rd.upTo);
      });
      if (ctx.announcing) return false;
      hit = picks.filter(onBf);
      if (rd.what === 'self_and' && onBf(ctx.src)) hit.unshift(ctx.src);
    } else {
      if (ctx.announcing) return false;
      if (rd.what === 'self') hit = [ctx.src];
      else if (rd.what === 'attached') hit = [ctx.src && ctx.src.attachedTo];
      else if (rd.what === 'evt') hit = [ctx.evt && ctx.evt.obj];
      else if (rd.what === 'proliferated') {   // T115: any number of those of yours that are still on the battlefield, chosen now
        const cands = (ctx.proliferated || []).filter(o => onBf(o) && (o.home || g) === g);
        hit = cands.length ? (g.pilot.chooseCreatures(g, cands, cands.length, 'permanent_optional', ctx, 'phase_out') || []).filter(o => cands.includes(o)) : [];
        if (!hit.length) { g.note('    no permanent chosen to phase out'); return false; }
      }
      else if (rd.what === 'pair') { const ev = ctx.evt || {}; hit = [ctx.src, ev.blocker, ev.attacker, ev.other, ev.obj].filter(o => o && o !== undefined); }
      else if (rd.what === 'it') {
        const picked = [...((ctx.picked && ctx.picked.entries()) || [])].filter(([k]) => k !== e).flatMap(([, v]) => v || []).filter(o => o && o.def);
        hit = [].concat(ctx.last || []).filter(onBf); if (!hit.length) hit = picked.filter(onBf);
      } else if (rd.what === 'all') {
        const who = rd.whose === 'you' ? g : (() => { const p = g.table ? chosenPlayer(g, e, ctx) : { self: true }; return p && (p.self ? g : p.opp && !p.opp.dead ? p.opp.game : null); })();
        if (!who) return false;
        const kinds = (e.target && e.target.object && e.target.object.types) || ['permanent'];
        hit = who.bf.filter(o => onBf(o) && (o.home || who) === who && (kinds.includes('permanent') || kinds.some(k => (k === 'creature' ? who.isCreature(o) : o.def.types.has(k)))));
        if (rd.whose === 'you' && kinds.includes('permanent')) { g.note(`    all ${hit.length} permanents ${g.name} controls phase out`); if (g.combat) g.combat = null; }
      }
    }
    return phase(hit.filter(Boolean));
  },
  sacrifice_forced(g, e, ctx) {
    // P16: every wording is read once by read/sacrifice_forced.js (e.rd); this handler reads its fields only.
    const rd = e.rd && e.rd.form ? e.rd : RSF.read(e, (ctx.rec && ctx.rec.a) || null, ctx.src && ctx.src.def, ctx.effText ? undefined : null);
    // "Choose two target creatures controlled by the same player. That player sacrifices one of them" (Incriminate, Barrin's
    // Spite): the two targets are this effect's own when nothing before it chose them
    if (rd && rd.oneOf && !(ctx.picked && [...ctx.picked].some(([k, v]) => k !== e && [].concat(v || []).length > 1))) {
      const two = chosen(g, e, ctx, () => {
        const legal = () => [g].concat(g.livingOpps().map(p => p.game)).flatMap(h => h.bf.filter(o => h.isCreature(o) && legalTarget(g, o, ctx)));
        const c = legal(), by = new Map(); for (const o of c) { const h = o.home || g; if (!by.has(h)) by.set(h, []); by.get(h).push(o); }
        const pick = g.pilot.chooseEnemyTargets(g, c.filter(o => (o.home || g) !== g && by.get(o.home).length > 1), 2, 'sacrifice', () => c.filter(o => by.get(o.home || g).length > 1)) || [];
        const h0 = pick[0] && (pick[0].home || g); return pick.filter(o => (o.home || g) === h0).slice(0, 2);
      });
      if (ctx.announcing) return false;
      if (two.length) { ctx.picked = ctx.picked || new Map(); for (const k of [...ctx.picked.keys()]) if (k !== e && [].concat(ctx.picked.get(k) || []).every(x => two.includes(x))) ctx.picked.delete(k); ctx.picked.set(e, two); }
    }
    // P36: "Target creature's controller sacrifices it" (Mercy Killing, Reweave, Arcum Dagsson): the target is this effect's own,
    // chosen as it goes on the stack; the 'that' / 'target' path below reads it back (gone or illegal: nothing is sacrificed)
    if (rd && rd.form === 'that' && rd.of === 'target' && !rd.oneOf && e.target && e.target.object && /\btarget\b/i.test(e.text || '') && !(ctx.picked && [...ctx.picked].some(([k, v]) => k !== e && [].concat(v || []).length))) {
      const f = e.target.object;
      chosen(g, e, ctx, () => { const c = (g.table ? g.table.games.filter(h => !h.eliminated) : [g]).flatMap(h => h.bf).filter(o => F.matches(o.home || g, f, o, ctx.src) && legalTarget(g, o, ctx)); return (g.pilot.chooseEnemyTargets(g, c.filter(o => g.isForeign(o)), 1, 'sacrifice', () => c) || []).filter(o => c.includes(o)).slice(0, 1); });
    }
    // T40: piles (Liliana of the Veil): the target player is chosen on announcement; you separate all their permanents into two
    // piles (pilot.chooseSeparatePiles, the person asked), they choose the pile they sacrifice (pilot.choosePile 'sacrifice')
    if (rd && rd.form === 'piles') {
      const p = chosenPlayer(g, e, ctx);
      if (ctx.announcing) return false;
      const h = p && (p.self ? g : p.opp && !p.opp.dead && p.opp.game && !p.opp.game.eliminated ? p.opp.game : null);
      if (!h) return false;
      const cands = h.bf.slice();
      let pa = g.pilot.chooseSeparatePiles ? g.pilot.chooseSeparatePiles(g, cands, h, ctx.src) : null;
      if (!Array.isArray(pa)) pa = [];
      pa = cands.filter(o => pa.includes(o)); const pb = cands.filter(o => !pa.includes(o));
      const k = h.pilot.choosePile ? h.pilot.choosePile(h, pa, pb, ctx.src, 'sacrifice') : 0;
      const lose = k === 1 ? pb : pa;
      g.note(`    ${g.name} separates ${h.name}'s permanents: ${pa.map(o => o.def.name).join(', ') || 'nothing'} | ${pb.map(o => o.def.name).join(', ') || 'nothing'}; ${h.name} sacrifices ${lose.map(o => o.def.name).join(', ') || 'nothing'}`);
      const LB = g.table || g, own = !LB.lookBack; if (own) LB.lookBack = [];
      const gone = [];
      try { for (const o of lose) if (o.zone === 'battlefield' && !h.sacProtected(o, g) && h.sacrifice(o)) gone.push(o); } finally { if (own) LB.lookBack = null; }
      if (g.table) g.table.settle(); else g.sba();
      ctx.amount = gone.length; ctx.sacrificedAll = gone.slice();
      return gone.length > 0;
    }
    if (ctx.announcing) return false;                                  // a sacrifice targets no permanent (player targets: chosenPlayer)
    if (!rd || rd.form === 'unread') return skip(g, ctx, 'sacrifice not read: ' + ((rd && rd.unread) || e.text || ''));
    if (rd.form === 'by' || rd.form === 'braids') return false;        // the keyword's own code / braidsEnd does it
    if (rd.youMay && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, e.text || rd.words)) return false;   // "you may have target opponent sacrifice …"
    const T = g.table;
    const seatsFrom = list => { if (!T) return list; const order = T.games.slice(T.games.indexOf(T.active)).concat(T.games.slice(0, T.games.indexOf(T.active))); return order.filter(h => list.includes(h) && !h.eliminated && !h.over); };
    const living = () => (T ? T.games.filter(h => !h.eliminated && !h.over) : [g]);
    const by = g;                                                       // the player whose spell or ability this is (Sigarda)
    const can = (h, o) => !h.sacProtected(o, by);
    // all at once (101.4 then 701.21a): choices first in turn order, then every chosen permanent is sacrificed together
    const doAll = plans => {
      const LB = T || g, own = !LB.lookBack; if (own) LB.lookBack = [];
      const gone = [];
      try { for (const [h, os] of plans) for (const o of os) if (o.zone === 'battlefield' && (o.home || h) === h && h.sacrifice(o)) gone.push(o); } finally { if (own) LB.lookBack = null; }
      if (T) T.settle(); else g.sba();
      ctx.amount = gone.length; ctx.sacrificedAll = gone.slice(); if (gone.length === 1) ctx.sacrificed = gone[0];
      return gone;
    };
    const timed = fn => {
      if (rd.when === 'now') return fn();
      const w = rd.when === 'cleanup' ? 'end' : rd.when;   // T80: 'yourEnd' is this player's own end step (later), not the turn's
      later(g, ctx, w, () => { fn(); });
      return true;
    };
    // ---- the source itself ("sacrifice this creature") ----
    if (rd.form === 'self') {
      const o = ctx.src;
      if (!o || o.zone !== 'battlefield') return false;
      const moves = o.moves || 0;
      // T162: "This Aura's controller sacrifices it, then draws two cards" (Soul Ransom): that controller stays "its controller"
      // for the rest of the ability once the source has left (controllerSeat reads ctx.thatController)
      if (rd.who === 'controller' && !ctx.thatController) ctx.thatController = o.home || g;
      return timed(() => { if (o.zone !== 'battlefield' || (o.moves || 0) !== moves) return false; const h = o.home || g; return can(h, o) && doAll([[h, [o]]]).length > 0; });
    }
    // ---- an object an anaphor names ----
    if (rd.form === 'that') {
      let objs = [];
      if (rd.of === 'last') objs = (ctx.last || []).slice();
      else if (rd.of === 'evt') objs = ctx.evt && ctx.evt.obj ? [ctx.evt.obj] : [];
      else if (rd.of === 'host') { const raised = ctx.src && (g.table ? g.table.games : [g]).flatMap(h => h.bf).find(o => o.raisedBy === ctx.src); const h0 = ctx.src && (ctx.src.attachedTo || (ctx.src.zone !== 'battlefield' && ctx.src.leftHost) || ctx.src.lastHost || raised); objs = h0 ? [h0] : ctx.evt && ctx.evt.obj && ctx.evt.obj !== ctx.src ? [ctx.evt.obj] : []; }
      else if (rd.of === 'target') { if (ctx.picked) for (const v of ctx.picked.values()) for (const o of [].concat(v || [])) if (o && o.def && !o.kind && !objs.includes(o)) objs.push(o); if (!objs.length && ctx.aimed) objs = ctx.aimed.slice(); }
      objs = objs.filter(o => o && o.def && o.zone === 'battlefield');
      if (!objs.length) return false;
      const marks = objs.map(o => [o, o.moves || 0]);
      return timed(() => {
        const plans = new Map();
        for (const [o, mv] of marks) {
          if (o.zone !== 'battlefield' || (o.moves || 0) !== mv) continue;      // 400.7: a new object is not "it"
          const h = o.home || g;
          if (rd.who === 'you' && h !== g) continue;                           // you can sacrifice only your own (701.21a)
          if (!can(h, o)) continue;
          if (!plans.has(h)) plans.set(h, []); plans.get(h).push(o);
        }
        if (rd.oneOf) for (const [h, os] of [...plans]) if (os.length > 1) plans.set(h, (h.pilot.chooseSacrifice(h, os, 1) || os).slice(0, 1));   // "sacrifices one of them": its controller chooses
        if (rd.may) for (const [h, os] of [...plans]) if (!(h.pilot.chooseMay ? h.pilot.chooseMay(h, ctx, e.text || rd.words) : true)) plans.delete(h);
        // T126: "Target creature's controller sacrifices it, then that player creates a 5/5 Dragon" (Sarkhan the Mad, Arcum Dagsson):
        // "that player" / "its controller" after it is the one who sacrificed it, as after a destroy (ctx.thatController)
        if (rd.of === 'target' && plans.size === 1) { const [h, os] = [...plans][0]; if (h !== g) { ctx.thatController = h; ctx.removed = os[0]; } }
        return doAll([...plans]).length > 0;
      });
    }
    // ---- "… then sacrifices the rest": each chooser keeps something ----
    if (rd.form === 'rest') {
      let seats;
      if (rd.who === 'each_player') seats = seatsFrom(living());
      else if (rd.who === 'each_opponent') seats = seatsFrom(g.livingOpps().map(p => p.game));
      else { const h = ctx.evt && ctx.evt.opp && ctx.evt.opp.game ? ctx.evt.opp.game : oppsFor(g, side(e, ctx, 'opp1')).map(p => p.game)[0]; seats = h ? [h] : []; }
      if (rd.keep.vowed && !ctx.vowed) return false;
      const plans = [];
      for (const h of seats) {
        const pool = h.bf.filter(o => F.matches(h, Object.assign({}, rd.f, { controller: null }), o, ctx.src));
        let keep = [];
        if (rd.keep.vowed) keep = pool.filter(o => ctx.vowed.includes(o));
        else if (rd.keep.power != null) {
          const total = xs => xs.reduce((n, o) => n + h.chars(o).power, 0);
          keep = (pool.length && h.pilot.chooseKeepPower ? h.pilot.chooseKeepPower(h, pool, rd.keep.power, ctx.src) : []) || [];
          keep = keep.filter(o => pool.includes(o)); if (total(keep) > rd.keep.power) keep = [];
        } else if (rd.keep.subs) {                                   // a party (700.8): up to one each of Cleric, Rogue, Warrior and Wizard
          const ranked = h.pilot.chooseSacrifice(h, pool, pool.length).slice().reverse();
          for (const sb of rd.keep.subs) { const fit = x => !keep.includes(x) && F.hasSub(h, x, sb); const o = (h.isHuman && h.pilot.chooseKeepN ? h.pilot.chooseKeepN(h, pool.filter(fit), 1, ctx.src, { verb: 'sacrificed', kind: sb, upTo: true }) || [] : ranked.filter(fit))[0]; if (o) keep.push(o); }
        } else if (rd.keep.kinds) {
          const ranked = h.pilot.chooseSacrifice(h, pool, pool.length).slice().reverse();   // most valuable first
          for (const k of rd.keep.kinds) { const o = (h.isHuman && h.pilot.chooseKeepN ? h.pilot.chooseKeepN(h, pool.filter(x => !keep.includes(x) && (k === 'creature' ? h.isCreature(x) : x.def.types.has(k))), 1, ctx.src, { verb: 'sacrificed', kind: k }) || [] : ranked.filter(x => !keep.includes(x) && (k === 'creature' ? h.isCreature(x) : x.def.types.has(k))))[0]; if (o) keep.push(o); }
        } else {
          const k = rd.keep.n;
          keep = pool.length <= k && !rd.keep.upTo ? pool.slice() : h.pilot.chooseKeepN ? h.pilot.chooseKeepN(h, pool, k, ctx.src, { upTo: rd.keep.upTo, verb: 'sacrificed' }) : pool.slice(0, k);
          keep = (keep || []).filter(o => pool.includes(o)).slice(0, k);
        }
        h.note(`    ${h.name} keeps ${keep.length ? keep.map(o => o.def.name).join(', ') : 'nothing'}`);
        plans.push([h, pool.filter(o => !keep.includes(o) && can(h, o))]);
      }
      return doAll(plans).length > 0;
    }
    // ---- T179: "Each player sacrifices all other nonland permanents they control" / "... all creatures they control not chosen
    // this way" after "For each player, (you) choose ..." (Tragic Arrogance, The Eternal Wanderer): what is kept is ctx.spared ----
    if (rd.form === 'spared_rest') {
      if (!ctx.spared) { skip(g, ctx, 'sacrifice: nothing was chosen to keep: ' + (e.text || rd.words)); return false; }
      const plans = seatsFrom(living()).map(h => [h, h.bf.filter(o => F.matches(h, Object.assign({}, rd.f, { controller: null }), o, ctx.src) && !ctx.spared.includes(o) && can(h, o))]);
      return doAll(plans).length > 0;
    }
    // ---- "Each blocking creature is sacrificed by its controller" ----
    if (rd.form === 'each_ctl') {
      const plans = seatsFrom(living()).map(h => [h, h.bf.filter(x => F.matches(h, rd.f, x, ctx.src) && can(h, x))]);
      return doAll(plans).length > 0;
    }
    // ---- edicts: a player sacrifices N (or all) of a kind of their choice ----
    let players;
    // T21: "Then that permanent's controller may sacrifice a land" after a spell removed a permanent (Chain of Vapor, Chain of
    // Silence): the player who controlled it (ctx.thatController, set by the removal), not nobody (side() gives 'none' for
    // another player's)
    // another player's; "That creature's controller may sacrifice a land" after an effect that left it there (Chain of
    // Silence): the controller of the permanent the spell targeted
    const ctlOf = rd.who === 'controller' && !ctx.trigger ? ctx.thatController || (() => { const o = aboutObj(ctx); return o && o !== ctx.src && o.zone === 'battlefield' && o.home && o.home !== g ? o.home : null; })() : null;
    if (ctlOf) players = ctlOf.eliminated ? [] : [ctlOf];
    else switch (rd.who) {
      case 'you': players = [g]; break;
      case 'each_player': players = seatsFrom(living()); break;
      // "Choose an opponent. You and that player each sacrifice a creature" (Infernal Offering): in turn order
      case 'chosen_opp': { const p = g.table ? chooseOppNow(g, e, ctx) : null; players = seatsFrom(p && p.game ? [p.game] : []); break; }   // T25
      case 'you_and_chosen': { const p = g.table ? chooseOppNow(g, e, ctx) : null; players = seatsFrom([g].concat(p && p.game ? [p.game] : [])); break; }
      case 'each_opponent': case 'any_opp': players = seatsFrom(g.livingOpps().map(p => p.game)); break;
      // "Any number of target opponents each sacrifice …" (Will of the Abzan): every opponent that can be targeted (KNOWN GAP: the
      // person is not offered to spare one)
      case 'target_opponents': players = seatsFrom((g.targetableOpps ? g.targetableOpps() : g.livingOpps()).map(p => p.game || p)); break;
      case 'any_player': players = seatsFrom(living()); break;
      // T112: the players the lose_life before it chose on announcement (Priest of Forgotten Gods), rechecked now (608.2b)
      case 'target_players_of': players = e.rdTpOf ? seatsFrom(((ctx.tpMulti && ctx.tpMulti.get(e.rdTpOf)) || []).filter(p => playerLegal(g, p, ctx.src)).map(p => (p.self ? g : p.opp && !p.opp.dead ? p.opp.game : null)).filter(Boolean)) : []; if (!e.rdTpOf) g.skip(ctx.src ? ctx.src.def.name : 'sacrifice', 'sacrifice: whose players not found'); break;
      case 'defending': { const d = ctx.evt && ctx.evt.opp; players = d && d.game && !d.dead ? [d.game] : oppsFor(g, side(e, ctx, 'opp1')).map(p => p.game); break; }
      default: {                                                         // target / that / controller: the player the ability chose or is about
        // T26: "Return target nonland permanent to its owner's hand. Then that permanent's controller may sacrifice a land"
        // (Chain of Vapor): the controller of the permanent this spell just removed, another player's too (side() says 'none')
        if (rd.who === 'controller' && ctx.removed && ctx.thatController && !ctx.trigger && e.target && e.target.who === 'controller') { players = ctx.thatController.eliminated ? [] : [ctx.thatController]; break; }
        const s = side(e, ctx, 'opp1');
        players = s === 'you' ? [g] : s === 'all' ? seatsFrom(living()) : oppsFor(g, s).map(p => p.game);
        // an AI's untargeted "that player" with no choice made: the opponent with the fewest things to choose between
        if (players.length === 1 && players[0] !== g && !ctx.evt && !rd.may && !g.live && !(ctx.tpPick && ctx.tpPick.has(e)) && !(ctx.tpFollow && ctx.tpFollow.has(e))) {
          const has = g.livingOpps().map(p => ({ p, n: p.game.bf.filter(o => F.matches(p.game, Object.assign({}, rd.f, { controller: null }), o, null)).length })).filter(x => x.n > 0).sort((a, b) => a.n - b.n);
          if (has.length) players = [has[0].p.game];
        }
      }
    }
    players = players.filter(Boolean);
    if (rd.lostLife) players = players.filter(h => h.lostThisTurn() > 0);   // T65: "each opponent who lost life this turn" (Papalymo Totolymo)
    const candsOf = h => {
      let cs = h.bf.filter(o => F.matches(h, Object.assign({}, rd.f, { controller: null }, rd.gm ? { text: null } : {}), o, ctx.src));
      if (rd.anyOf) cs = cs.filter(o => rd.anyOf.some(x => F.matches(h, Object.assign({ types: ['permanent'] }, x), o, ctx.src)));   // "a Plains or a white permanent" (Omen of Fire)
      if (rd.other && ctx.src) cs = cs.filter(o => o !== ctx.src);
      if (rd.notHost && ctx.src) cs = cs.filter(o => o !== ctx.src.attachedTo);
      if (rd.notOwn) cs = cs.filter(o => o.owner && o.owner !== h);
      if (rd.sharesWith) { const it = ctx.evt && ctx.evt.obj; const ts = it ? [...it.def.types].filter(t => ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle', 'kindred'].includes(t)) : []; cs = cs.filter(o => ts.some(t => t === 'creature' ? h.isCreature(o) : o.def.types.has(t))); }
      if (rd.gm) {
        const val = o => (rd.gm.stat === 'power' ? h.chars(o).power : (o.def.mv || 0));
        const pool = h.bf.filter(o => rd.gm.pool.some(ty => ty === 'creature' ? h.isCreature(o) : o.def.types.has(ty)));
        const top = pool.length ? (rd.gm.least ? Math.min(...pool.map(val)) : Math.max(...pool.map(val))) : null;
        cs = cs.filter(o => val(o) === top);
      }
      return cs.filter(o => can(h, o));
    };
    const amount = h => {
      if (rd.half) { const k = candsOf(h).length / 2; return rd.half === 'up' ? Math.ceil(k) : Math.floor(k); }
      if (rd.n != null) return rd.n;
      if (rd.nPer) return h.bf.filter(o => F.matches(h, rd.nPer, o, null)).length;   // "for each white permanent they control": that player's own count
      return F.quantity(g, e.n, ctx, 1);
    };
    if (!rd.half && rd.n == null && !rd.any && F.quantity(g, e.n, ctx, 1) == null) return skip(g, ctx, 'sacrifice amount');
    // "Each player who can't discards a card" (Plaguecrafter): the players with nothing of the kind, before anyone sacrifices
    if (!rd.may && rd.form === 'choose') ctx.couldntWho = players.filter(h => !candsOf(h).length);
    const plans = [];
    for (const h of players) {
      const cs = candsOf(h);
      if (!cs.length) continue;
      if (rd.form === 'all') { plans.push([h, cs]); continue; }
      if (rd.who === 'any_opp' || rd.who === 'any_player') {                // "any opponent may sacrifice …": the first who does
        if (plans.length) break;
        const k = amount(h);
        if (k > cs.length) continue;
        const pick = k === 1 ? (h.pilot.chooseMaySacrifice ? h.pilot.chooseMaySacrifice(h, cs, ctx.src, { why: 'edict_may' }) : null) : null;
        if (pick && cs.includes(pick)) plans.push([h, [pick]]);
        continue;
      }
      if (rd.any) { const ps = h.pilot.chooseSacAny ? h.pilot.chooseSacAny(h, cs, ctx.src) : []; plans.push([h, (ps || []).filter(o => cs.includes(o))]); continue; }
      const k = Math.min(amount(h) || 0, cs.length);
      if (k <= 0) continue;
      if (rd.may && !(ctx.activated && h === g && !h.pilot.chooseMay)) {   // (an AI that activated the ability did so to sacrifice)
        if (h.pilot.chooseMay) { if (!h.pilot.chooseMay(h, ctx, e.text || rd.words)) continue; }
        else { const cheap = cs.filter(o => o !== ctx.src && !o.isCommander && (o.isToken || (o.def.mv <= 1 && !o.def.manaAbilities.length))); if (cheap.length < k) continue; plans.push([h, h.pilot.chooseSacrifice(h, cheap, k, ctx.src)]); continue; }
      }
      plans.push([h, h.pilot.chooseSacrifice(h, cs, k, ctx.src || null)]);   // the affected player chooses (the person is asked)
    }
    return doAll(plans).length > 0;
  },
  // Only ever cast in response at a real table (table.js): the spell it answers is waiting to resolve.
  // P21: every wording decision is read/counter_spell.js's (e.rd); this reads fields only.
  counter_spell(g, e, ctx) {
    const rd = RD_CS.read(e, ctx.rec ? ctx.rec.a : null, ctx.src && ctx.src.def) || { form: 'unread', unread: String(e.text || '') };
    const T = g.table;
    if (rd.form === 'by') return false;                                   // ward (ward.js)
    if (rd.form === 'unread') { if (!ctx.announcing) g.skip(cardName(ctx), 'counter: ' + String(rd.unread).slice(0, 90)); return false; }
    if (!T) return false;
    if (!ctx.announcing && !ctx.counteredAb) ctx.counteredAb = [];   // P33h: this counter's record (counterItem), empty when it countered a spell or nothing
    const fits = it => it && it.ctx !== ctx && it.obj !== ctx.src && csFits(rd, it, g, ctx);
    // "Counter all spells and all abilities your opponents control" (Glen Elendra's Answer): not targeted.
    if (rd.form === 'all') {
      if (ctx.announcing) return false;
      let any = false;
      for (const it of T.stack.slice().reverse()) if (fits(it) && T.stack.includes(it)) any = counterItem(g, T, it, rd, ctx) || any;
      return any;
    }
    // "Counter that spell" (Boromir, Decree of Silence, Reality Smasher): the object of the event, not a target.
    if (rd.form === 'that') {
      if (ctx.announcing) return false;
      // T72: "Choose target spell, then flip a coin. … If you lose the flip, counter that spell." (Invert Polarity): the spell the
      // gain_control beside it targeted
      const it = csEventItem(T, ctx) || [...(ctx.picked || new Map())].filter(([k]) => k && k.op === 'gain_control' && k.rd && k.rd.form === 'spell').map(([, v]) => (v || [])[0])[0] || null;
      if (!it || !T.stack.includes(it)) return false;
      // T93: "if it has the same mana value as the revealed card" (Counterbalance; X counts on the stack, 202.3e)
      if (rd.onlyIf && rd.onlyIf.mvRevealed) { const rv = (ctx.revealed || [])[0]; if (!rv) return skip(g, ctx, 'counter: no card was revealed'); if (it.kind !== 'spell' || !it.obj) return false; const mv = (it.obj.def.mv || 0) + (it.obj.castX || 0); if (mv !== (rv.def.mv || 0)) { g.note(`    ${it.obj.def.name} is not countered (mana value ${mv}, ${rv.def.name} ${rv.def.mv || 0})`); return false; } }
      if (rd.may && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, 'counter ' + (it.obj ? it.obj.def.name : it.label || 'that ability'))) return false;
      return counterItem(g, T, it, rd, ctx);
    }
    // Targets: chosen as it goes on the stack (601.2c): the one it was aimed at as it was cast (ctx.aim), else picked now.
    if (ctx.announcing) {
      const n = rd.n === 'any' ? Infinity : rd.n || 1, picks = [];
      if (ctx.aim && fits(ctx.aim)) picks.push(ctx.aim);
      const cands = () => T.stack.filter(it => fits(it) && !picks.includes(it));
      while (picks.length < n && cands().length) {
        const cs = cands(), spells = cs.filter(it => it.kind === 'spell'), abil = cs.filter(it => it.kind === 'ability');
        // the AI's pilot prefers another player's spell or ability (pilot.chooseStackSpell / chooseStackAbility); the person is asked
        let it = spells.length && g.pilot.chooseStackSpell ? g.pilot.chooseStackSpell(g, spells, ctx.src) : null;
        if (!it && abil.length) it = g.pilot.chooseStackAbility ? g.pilot.chooseStackAbility(g, abil, ctx.src) : null;
        // a target is required unless the words say "up to" / "any number of" (603.3d): with only its own spells to choose
        // from, the AI must still take one (the least valuable)
        if (!it && !rd.upTo && !picks.length && !rd.may) it = cs.slice().sort((x, y) => csValue(g, x) - csValue(g, y))[0];
        if (!it || !cs.includes(it)) break;
        picks.push(it);
      }
      if (picks.length) ctx.picked.set(e, picks);
      return false;
    }
    // The spell(s) it was aimed at (a second counter clause, "instead counter target spell", shares the aim), each still on
    // the stack and still legal (608.2b): "counter target spell if it's blue" checks the colour now (onlyIf).
    const items = ((ctx.picked && ctx.picked.get(e)) || (ctx.aim ? [ctx.aim] : [])).filter(it => T.stack.includes(it) && fits(it));
    if (!items.length) return false;
    if (rd.may && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, 'counter ' + items.map(it => (it.obj ? it.obj.def.name : it.label || 'that ability')).join(', '))) return false;
    let any = false;
    for (const it of items) {
      if (rd.onlyIf && it.kind === 'spell') {
        const d = it.obj.def;
        if (rd.onlyIf.mv && !cmpMv(d.mv || 0, rd.onlyIf.mv.op, rd.onlyIf.mv.n)) { g.note(`    ${d.name} is not countered (mana value ${d.mv || 0})`); continue; }
        if (rd.onlyIf.colours && !rd.onlyIf.colours.some(c => (d.colors || []).includes(c))) { g.note(`    ${d.name} is not countered (not that colour)`); continue; }
      }
      any = counterItem(g, T, it, rd, ctx) || any;
    }
    return any;
  },
  /**
   * fight (701.14; P26b): read/fight.js has read who fights whom into e.rd; this reads only those fields. The first creature
   * (rd.who) and the second (rd.vs, a target) deal damage equal to their power to each other at once (701.14b). If either is
   * gone, no longer a creature, or (a target) no longer legal as it resolves, neither deals damage (701.14b, 608.2b).
   */
  fight(g, e, ctx) {
    const T = g.table;
    if (!T) return false;
    const rd = fightOf(e, ctx);
    if (rd.unread) { if (ctx.announcing) return false; return skip(g, ctx, 'fight: ' + rd.unread); }
    if (rd.form === 'by') return false;   // T175: done by the effect that holds it (repeat_for_each 'token_fight_each')
    const pw = o => Math.max(0, (o.home || g).chars(o).power);
    const isCr = o => o && o.zone === 'battlefield' && (o.home || g).isCreature(o);
    const own = g.bf.filter(o => g.isCreature(o));
    const all = () => own.concat(g.foreignBf().filter(isCr));
    const canAim = o => (o.home || g) === g ? !g.hasKw(o, 'shroud') : !hexBars(g, o) && !g.hasKw(o, 'shroud');
    // the first creature: a target of its own (chosen first), or the creature the words name
    let mine = null;
    if (rd.who === 'target_own' || rd.who === 'target_any') {
      const ownKey = FIGHT_OWN.get(e) || (FIGHT_OWN.set(e, { op: 'fight_own' }), FIGHT_OWN.get(e));
      const f = rd.ownWords ? { text: rd.ownWords } : null;
      const pool = () => (rd.who === 'target_any' ? all() : own).filter(o => canAim(o) && (!f || F.matches(g, f, o, ctx.src)));
      const ps = chosen(g, ownKey, ctx, () => { const c = pool(); if (!c.length) return []; return g.isHuman && g.pilot.chooseOwnTargets ? (g.pilot.chooseOwnTargets(g, c, 1, { op: 'fight', src: ctx.src }) || []).filter(o => c.includes(o)).slice(0, 1) : c.slice().sort((a, b) => pw(b) - pw(a)).slice(0, 1); });
      if (ctx.announcing) { if (ctx.picked.has(ownKey)) ctx.announced.add(ownKey); mine = (ctx.picked.get(ownKey) || [])[0] || null; }
      else mine = ctx.announced && ctx.announced.has(ownKey) ? ps[0] || null : ps[0] || null;
      if (!ctx.announcing && !mine) return false;          // the first target is gone or illegal: no fight
    } else if (rd.who === 'self') mine = ctx.src;
    else if (rd.who === 'attached') mine = ctx.src && ctx.src.attachedTo;
    else if (rd.who === 'it') {
      const ev = ctx.evt && ctx.evt.obj;
      mine = (ctx.last || []).find(o => isCr(o) && (o.home || g) === g) || (ctx.aimed || []).find(o => isCr(o) && (o.home || g) === g)
        || (isCr(ev) && (ev.home || g) === g ? ev : null) || (isCr(ctx.src) ? ctx.src : null);
    }
    if (!ctx.announcing && !isCr(mine)) return false;
    const ref = isCr(mine) ? mine : own.slice().sort((a, b) => pw(b) - pw(a))[0];   // as it goes on the stack, "it" may not be known yet
    // the second creature, a target
    const dfd = rd.vs === 'defending' && ref && ref.defending && ref.defending.game;
    const cands = () => (rd.vs === 'not_yours' || rd.vs === 'opp' ? g.foreignBf().filter(isCr)
      : rd.vs === 'defending' ? g.foreignBf().filter(o => isCr(o) && (!dfd || o.home === dfd))
      : rd.vs === 'other_yours' ? own.filter(o => o !== ref)
      : rd.vs === 'token' ? all().filter(o => o.isToken)
      : rd.vs === 'other' ? all().filter(o => o !== ref) : all()).filter(canAim);
    const lethal = o => !!ref && (ref.home || g).chars(ref).keywords.has('deathtouch') ? pw(ref) > 0 : !!ref && (o.home || g).chars(o).toughness - o.damage <= pw(ref);
    const picks = chosen(g, e, ctx, () => {
      const c = cands(), foe = c.filter(o => (o.home || g) !== g);
      let p = (g.pilot.chooseEnemyTargets(g, (g.isHuman ? c : foe.filter(lethal)), 1, 'damage', () => (g.isHuman ? c : foe.length ? foe : c)) || []).filter(o => c.includes(o)).slice(0, 1);
      if (!p.length && !rd.upTo && !rd.may && c.length && !g.isHuman) p = [(foe.length ? foe : c).slice().sort((a, b) => pw(a) - pw(b))[0]];
      return p;
    });
    if (ctx.announcing) return false;
    const o = picks[0];
    if (!o || !isCr(o) || !isCr(mine) || o === mine) return false;
    // the data's second fight effect for one sentence (Prey Upon): the same two creatures fight once (701.14); before 704.3 held
    // the state-based actions to the end of the resolution, the loser's death hid the repeat
    if ((ctx.fought || (ctx.fought = [])).some(x => x[0] === mine && x[1] === o && x[2] !== e && (!e.text || !x[3] || x[3] === e.text))) return false;
    ctx.fought.push([mine, o, e, e.text || '']);
    if (rd.may && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, `${mine.def.name} fights ${o.def.name}`)) return false;
    const back = pw(o), fwd = pw(mine);
    g.note(`    ${mine.def.name} fights ${(o.home || g) !== g ? o.home.name + "'s " : ''}${o.def.name}`);
    // Both at once (701.14b): wither, infect, deathtouch and lifelink of each are read by Game#damageCreature.
    // (T16: the excess damage the other creature is dealt, 120.4a: "If the creature the opponent controls is dealt excess damage
    // this way", The Last Agni Kai: ctx.excessDealt, as a damage step records it)
    const pre = exPre(o.home || g, o);
    exPost(pre, (mine.home || g).damageCreature(o, fwd, mine), ctx, g, mine);
    (o.home || g).damageCreature(mine, back, o);
    g.dirty(); g.sba(); T.settle();
    return true;
  },
  /**
   * P25: every wording decision is read/gain_control.js's (e.rd); this reads fields only. A change of control (layer 2,
   * 613.1b) keeps the permanent on the battlefield as the same object to the rules (its Auras and Equipment stay attached
   * and keep their controllers; it is summoning sick unless it gets haste, 302.6); it lasts until end of turn, while a
   * condition holds (Game#takeControl opts.while, checked by Game#controlEnds) or for good; it ends when the player who
   * gained it leaves the game (800.4a: Table#eliminate).
   */
  gain_control(g, e, ctx) {
    const T = g.table, rd = RGC.of(e, ctx);
    if (rd.unread) { if (ctx.announcing) return false; return skip(g, ctx, 'gain_control: ' + rd.unread); }
    if (!T) return false;
    if (rd.form === 'aura') return false;                                         // Game#controlEnds reads def.rdSteal
    // T72: "Gain control of target [noncreature] spell" (Commandeer, Aethersnatch, Invert Polarity): the spell is chosen as
    // this is cast (601.2c) and still has to be on the stack and legal as this resolves (608.2b)
    if (rd.form === 'spell') {
      const fits = it => it && it.kind === 'spell' && it.obj && it.obj.zone === 'stack' && it.obj !== ctx.src && it.ctx !== ctx && T.stack.includes(it)
        && (rd.kind !== 'noncreature' || !it.obj.def.types.has('creature')) && (rd.kind !== 'instant or sorcery' || it.obj.def.types.has('instant') || it.obj.def.types.has('sorcery'));
      if (ctx.announcing) {
        const cs = T.stack.filter(fits);
        let it = ctx.aim && fits(ctx.aim) ? ctx.aim : cs.length && g.pilot.chooseStackSpell ? g.pilot.chooseStackSpell(g, cs, ctx.src, 'Gain control of') : null;
        if (!it || !cs.includes(it)) it = cs.slice().sort((x, y) => csValue(g, x) - csValue(g, y))[0] || null;   // a target is required (the least valuable)
        if (it) ctx.picked.set(e, [it]);
        return false;
      }
      const it = ((ctx.picked && ctx.picked.get(e)) || []).find(fits);
      if (!it) return false;
      return stealSpell(g, it, rd.newTargets);
    }
    // T41: a blink's second half filed as gain_control (read/gain_control.js 'blink'): reanimate's own 'blink' return of the
    // cards the exile before it took (only your own come back: rd.mine)
    if (rd.form === 'blink') {
      if (ctx.announcing) return false;
      const sh = { op: 'reanimate', zone_from: 'exile', target: { who: 'you' }, text: e.text };
      Object.defineProperty(sh, 'rd', { value: { gy: true, form: 'blink', to: 'battlefield', mine: true, control: 'you', obj: 'that', key: '' }, enumerable: false, writable: true, configurable: true });
      return OPS.reanimate(g, sh, ctx);
    }
    // T42, CR 722: "You control target player during that player's next turn": the player chosen on the stack (chosenPlayer;
    // gone or no longer legal on resolution: runList leaves it out); Table#_ctlTurn hands that turn's decisions to g's pilot
    if (rd.form === 'turn') {
      let h = null;
      if (ctx.tpNow && !ctx.announcing) h = ctx.tpNow.self ? g : ctx.tpNow.opp && !ctx.tpNow.opp.dead ? ctx.tpNow.opp.game : null;
      else {
        // the words say which player may be targeted (the data may file it as who 'any': Sorin Markov): one stand-in per effect
        let ew = e;
        if (playerWho(e) !== rd.who) { ew = TC_STAND.get(e); if (!ew) { ew = Object.assign({}, e, { target: Object.assign({}, e.target, { who: rd.who, object: null }) }); TC_STAND.set(e, ew); } }
        const p = chosenPlayer(g, ew, ctx); if (ctx.announcing) return false;
        h = p && (p.self ? g : p.opp && !p.opp.dead ? p.opp.game : null);
      }
      if (!h || h.eliminated) return false;
      ctx.turnCtl = T.controlNextTurn(h, g);
      g.note(`    ${h === g ? 'you control your own next turn (nothing changes)' : 'you will control ' + h.name + ' during their next turn'}`);
      return true;
    }
    const src = ctx.src;
    // how long: until end of turn, while the source stays (under your control / on the battlefield / tapped), or for good
    // (P25b: the source's durations are P33b's, filter.js whileFn; a duration that has already ended does nothing, 611.2b)
    const SRC_DUR = { source: ['control_src'], source_bf: ['src_bf'], src_tapped: ['src_tapped'], ctl_tapped: ['control_src', 'src_tapped'] };
    const whileOf = () => {
      if (SRC_DUR[rd.dur]) { const ws = SRC_DUR[rd.dur].map(k => F.whileFn(g, k, src)); return () => ws.every(w => w()); }
      if (rd.dur === 'tgt_enchanted') return n => !!n && (T ? T.games : [g]).some(h => h.bf.some(x => x.attachedTo === n && x.def.isAura));
      if (rd.dur === 'your_next') {
        // "until the end of your next turn": holds through the controller's next turn, ends when another turn begins
        const start = T.turnId(); let seen = false;
        return () => { if (T.active === g && T.turnId() !== start) seen = true; return !(seen && T.active !== g); };
      }
      return null;
    };
    if (!ctx.announcing && SRC_DUR[rd.dur] && !whileOf()()) { g.note(`    ${src ? src.def.name : 'the source'}: the duration has already ended, nothing happens`); return false; }   // 611.2b
    const take = (h, o) => {
      const w = whileOf(); let n = null;
      n = h.takeControl(o, { temp: rd.dur === 'eot', while: w ? () => w(n) : null, untap: !!rd.untap, haste: !!rd.haste });
      // the same permanent under its new controller (takeControl's stand-in): the spell's other targets that named it name it
      // still (Twisted Fealty's Role token, 400.7 does not apply: a change of control is not a zone change)
      if (n && ctx.picked) for (const [k, v] of ctx.picked) if (Array.isArray(v) && v.includes(o)) ctx.picked.set(k, v.map(x => (x === o ? n : x)));
      if (n && ctx.aimed && ctx.aimed.includes(o)) ctx.aimed = ctx.aimed.map(x => (x === o ? n : x));
      return n;
    };
    const legalTo = (o, by) => o && o.zone === 'battlefield' && legalTarget(g, o, { src: by || src });
    const nounOk = (o) => {
      const h = o.home || g, d = o.def, nn = String(rd.noun || 'permanent');
      const ty = nn.replace(/^(?:non(?:land|creature|token) |tapped |untapped |legendary |nonlegendary )+/, '');
      const has = t => (t === 'creature' ? h.isCreature(o) : t === 'permanent' ? true : d.types.has(t));
      if (!ty.split(' or ').some(t => t.split(' ').every(w => w === 'noncreature' ? !h.isCreature(o) : has(w)))) return false;
      if (/\bnonland\b/.test(nn) && d.isLand) return false;
      if (/\bnoncreature\b/.test(nn) && h.isCreature(o)) return false;
      if (/\bnontoken\b/.test(nn) && o.isToken) return false;
      if (/(?:^| )legendary\b/.test(nn) && !(d.supertypes && d.supertypes.has('legendary'))) return false;
      if (/\bnonlegendary\b/.test(nn) && d.supertypes && d.supertypes.has('legendary')) return false;
      if (/\buntapped\b/.test(nn) && o.tapped) return false;
      if (/(?:^| )tapped\b/.test(nn) && !o.tapped) return false;
      if (rd.ftext && !F.matches(g, { text: rd.ftext }, o, src)) return false;      // P25b: the qualifiers (read/filter.js, filter.js)
      if (rd.army != null) {
        // the amassed Army's power: the Army as it is now; foreseen while the target is chosen (its power then, plus the amass)
        const army = g.bf.find(x => x.zone === 'battlefield' && F.hasSub(g, x, 'army')), p0 = army ? g.chars(army).power : 0;
        if (!ctx.announcing && !army) return false;
        if (h.chars(o).power > (ctx.announcing ? p0 + rd.army : p0)) return false;
      }
      if (rd.qual && !rd.qual.loose) { const v = rd.qual.stat === 'mv' ? (d.mv || 0) : h.chars(o)[rd.qual.stat]; if (rd.qual.cmp === 'less' ? v > rd.qual.n : v < rd.qual.n) return false; }
      return true;
    };
    switch (rd.form) {
      case 'give': {
        // this permanent (or the creature the trigger names) goes to another player, for good
        // (Zedruu: a target permanent you control, chosen with the target opponent)
        if (rd.of === 'target') {
          const mine = (rd.any ? g.bf.concat(g.foreignBf()) : g.bf).filter(o => o.zone === 'battlefield' && nounOk(o) && legalTo(o));   // (P25b rd.any: anyone's, Wrong Turn)
          const pk = chosen(g, e, ctx, () => { const c = mine.slice().sort((a, b) => (a.def.mv || 0) - (b.def.mv || 0)); return c.slice(0, 1); });
          if (ctx.announcing) return false;
          const o = pk[0], p = g.thatOpp || g.targetOpp(), to = p && !p.dead ? p.game : null;
          if (!o || o.zone !== 'battlefield' || !to || to.eliminated || (o.home || g) === to) return false;
          const n = to.takeControl(o, {}); if (!n) return false;
          ctx.last = [n]; T.settle(); return true;
        }
        if (ctx.announcing) return false;
        // P25b: "equipped creature" (the creature this Equipment is attached to), "it" (what the ability acted on)
        const o = rd.of === 'evt' ? ctx.evt && ctx.evt.obj : rd.of === 'equipped' ? src && src.zone === 'battlefield' && src.attachedTo && src.attachedTo.zone === 'battlefield' ? src.attachedTo : null : rd.of === 'last' ? (ctx.last || [])[0] : src;
        if (!o || o.zone !== 'battlefield') return false;
        const from = o.home || g;
        let to = null;
        if (rd.to === 'aimer') to = ctx.evt && ctx.evt.caster ? (ctx.evt.caster.game || ctx.evt.caster) : null;   // (Game#becameTargets: the Game whose spell or ability it was)
        else if (rd.to === 'that') { const p = thatSeat(g, e, ctx, {}); to = p === g ? g : p && !p.dead ? p.game : null; }   // P25b: the player the ability names (the event's)
        else if (rd.to === 'evt_obj_ctl' || rd.to === 'evt_src_ctl') to = givePlayerOfEvt(g, ctx, rd);   // P25c
        else if (GIVE_RULE.has(rd.to)) to = givePlayerByRule(g, rd, o);   // P25c
        else if (rd.to === 'chosen_opp' && g.table) {   // t14: "an opponent gains control of it": the controller chooses the opponent as it resolves (not a target, 115.1)
          const opps = g.livingOpps();
          const p = opps.length > 1 && g.pilot.chooseNamedOpp ? g.pilot.chooseNamedOpp(g, opps, `${cardName(ctx)}: gains control of ${o.def.name}`) || opps[0] : opps[0];
          to = p && !p.dead ? p.game : null;
          if (to) g.note(`    ${cardName(ctx)}: chooses ${to.name}`);
        }
        else { const p = rd.to === 'target_opp' ? g.thatOpp || g.targetOpp() : g.targetOpp(); to = p && !p.dead ? p.game : null; }
        if (!to || to.eliminated || to === from) return false;
        const n = to.takeControl(o, { temp: rd.dur === 'eot', untap: !!rd.untap });
        if (!n) return false;
        // T60: a change of control is not a new object (613.1b; Game#takeControl models it with one): the ability's own
        // permanent stays "this permanent" for the rest of it (Yes Man: "… and put a quest counter on Yes Man")
        if (o === ctx.src) ctx.src = n;
        ctx.last = [n]; T.settle(); return true;
      }
      case 'home': {
        // the permanents of the kind that someone other than their owner controls go back to their owners (Homeward Path)
        if (ctx.announcing) return false;
        let n = 0;
        for (const h of (T ? T.games : [g])) for (const o of h.bf.slice()) {
          if (!o.stolen || o.zone !== 'battlefield' || (rd.nontoken && o.isToken) || !nounOk(o)) continue;
          const owner = o.stolen.from; if (!owner || owner.eliminated || (rd.who === 'you' && owner !== g)) continue;
          h._giveBack(o); if (!o.stolen) n++;
        }
        if (n) T.settle();
        return n > 0;
      }
      case 'swap_all': {
        // Twist Allegiance: both ways at once, until end of turn
        if (ctx.announcing) return false;
        const p = g.thatOpp, h = p && !p.dead && p.game;
        if (!h || h.eliminated) return false;
        const mine = g.bf.filter(o => g.isCreature(o) && !o.stolen), theirs = h.bf.filter(o => h.isCreature(o) && !o.stolen);
        ctx.last = [];
        for (const o of theirs) { const n = take(g, o); if (n) ctx.last.push(n); }
        for (const o of mine) { const n = take(h, o); if (n) ctx.last.push(n); }
        T.settle();
        return ctx.last.length > 0;
      }
      case 'exchange': {
        // "Exchange control of A and B" (701.12a): both change at once, or neither does (701.12b) — two targets, each its own
        // key object; with "this", the source is one of them
        const all = g.bf.concat(g.foreignBf()).filter(o => o.zone === 'battlefield' && !o.stolen);
        const fitsSide = (o, side) => {
          const p3 = / with power 3 or less$/.test(side), w = side.replace(/^target /, '').replace(/ with power 3 or less$/, '');
          const own = / you control$/.test(w), opp = / an opponent controls$| you don't control$/.test(w);
          const base = w.replace(/ (?:you control|an opponent controls|you don't control)$/, '').replace(/ with power 3 or less$/, '');
          const save = rd.noun; rd.noun = base; const ok = nounOk(o); rd.noun = save;
          return ok && (!own || (o.home || g) === g) && (!opp || (o.home || g) !== g) && (!p3 || (o.home || g).chars(o).power <= 3);
        };
        let A, B;
        if (rd.two) {
          // P25b: of the kind named (rd.noun2), nonlegendary, not yours, sharing a card / permanent type (checked again on resolution)
          const kind2 = o => { const h = o.home || g; const n2 = rd.noun2 || 'creature'; return n2 === 'permanent' ? true : n2 === 'creature' ? h.isCreature(o) : o.def.types.has(n2); };
          const ok2 = o => kind2(o) && (!rd.nonleg || !(o.def.supertypes && o.def.supertypes.has('legendary'))) && (!rd.notYours || (o.home || g) !== g);
          const TYPES = rd.share === 'permanent' ? ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle'] : ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle', 'kindred'];
          const share = (x, y) => !rd.share || TYPES.some(t => (t === 'creature' ? (x.home || g).isCreature(x) : x.def.types.has(t)) && (t === 'creature' ? (y.home || g).isCreature(y) : y.def.types.has(t)));
          const cands = all.filter(o => ok2(o) && (!rd.other || o !== src) && legalTo(o));
          const picks = chosen(g, e, ctx, () => {
            if (rd.notYours || rd.share) {
              // the best pair under two different controllers (yours first, unless it may not be yours)
              const val = o => ((o.home || g).isCreature(o) ? (o.home || g).chars(o).power : 0) + (o.def.mv || 0);
              const mine = rd.notYours ? [] : cands.filter(o => (o.home || g) === g).sort((a, b) => val(a) - val(b));
              const theirs = cands.filter(o => (o.home || g) !== g).sort((a, b) => val(b) - val(a));
              for (const a of (mine.length ? mine : theirs)) for (const b of theirs) if (a !== b && (a.home || g) !== (b.home || g) && share(a, b)) return [a, b];
              return [];
            }
            const mine = cands.filter(o => (o.home || g) === g).sort((a, b) => g.chars(a).power - g.chars(b).power), theirs = cands.filter(o => (o.home || g) !== g).sort((a, b) => (b.home || g).chars(b).power - (a.home || g).chars(a).power);
            return mine.length && theirs.length ? [mine[0], theirs[0]] : [];
          });
          if (ctx.announcing) return false;
          [A, B] = picks;
          if (A && B && (!ok2(A) || !ok2(B) || !share(A, B))) { g.note('    the exchange does not happen (the targets no longer fit)'); return false; }
        } else {
          const bs = all.filter(o => o !== src && fitsSide(o, rd.b) && legalTo(o));
          if (rd.self) {
            const pb = chosen(g, e, ctx, () => { const c = bs.filter(o => (o.home || g) !== g).sort((a, b) => ((b.home || g).isCreature(b) ? (b.home || g).chars(b).power : 1) - ((a.home || g).isCreature(a) ? (a.home || g).chars(a).power : 1)); return c.slice(0, 1); });
            if (ctx.announcing) return false;
            A = src; B = pb[0];
          } else {
            // both targets in one choice (the pilot's chooseOkoExchange: one of yours, then one of theirs; a person is asked both)
            const as = all.filter(o => o !== src && fitsSide(o, rd.a) && legalTo(o));
            const pp = chosen(g, e, ctx, () => { const r = g.pilot.chooseOkoExchange ? g.pilot.chooseOkoExchange(g, as, bs, src) || [] : (as.length && bs.length ? [as[0], bs[0]] : []); return r.length === 2 ? r : []; });
            if (ctx.announcing) return false;
            [A, B] = pp;
          }
        }
        if (!A || !B || A === B || A.zone !== 'battlefield' || B.zone !== 'battlefield') { g.note('    the exchange does not happen (a target is gone)'); return false; }
        const ha = A.home || g, hb = B.home || g;
        if (ha === hb) { g.note('    the exchange does nothing: one player controls both'); return false; }    // 701.12b
        const nA = hb.takeControl(A, {}), nB = ha.takeControl(B, {});
        if (!nA || !nB) return false;
        ctx.last = [nA, nB]; T.settle(); return true;
      }
      case 'put_exiled': {
        // T26: cards the exile before it exiled (ctx.last: the cards, or this player's stand-ins for another player's), put onto
        // the battlefield under this player's control; "any number of" / "you may": chosen (the person is asked)
        if (ctx.announcing) return false;
        const ok = o => o && o.zone === 'exile' && (rd.kind === 'permanent' ? o.def.isPermanent : rd.kind === 'creature' ? o.def.isCreature : o.def.types.has(rd.kind));
        const cands = (ctx.last || []).filter(ok);
        if (!cands.length) return false;
        let picks;
        if (rd.n === 'any') picks = (g.pilot.chooseCards(g, cands, cands.length, 'battlefield', `${src ? src.def.name + ': p' : 'P'}ut any number of ${rd.kind} cards onto the battlefield under your control`) || []).filter(o => cands.includes(o));
        else picks = cands.length === 1 && !rd.may ? cands : (g.pilot.chooseCards(g, cands, 1, 'battlefield', `${src ? src.def.name + ': p' : 'P'}ut a ${rd.kind} card onto the battlefield under your control`) || []).filter(o => cands.includes(o)).slice(0, 1);
        if (!picks.length && !rd.may && rd.n === 1) picks = [cands[0]];
        const out = [];
        for (const o of picks) {
          const h = (T ? T.games : [g]).find(x => x.you.exile.includes(o)) || g;
          const q = h === g ? o : g.borrow(h, o, 'quiet');
          if (!q) continue;
          g.move(q, 'battlefield');
          if (q.zone === 'battlefield') { out.push(q); g.note(`    ${q.def.name} → battlefield under ${g.name}'s control`); }
        }
        ctx.last = out; if (out.length) T.settle();
        return out.length > 0;
      }
      case 'random': {
        // one of every creature on the battlefield, chosen at random (yours too); not a target
        if (ctx.announcing) return false;
        const all = g.bf.concat(g.foreignBf()).filter(o => o.zone === 'battlefield' && (rd.noun !== 'creature' || (o.home || g).isCreature(o)));
        if (!all.length) return false;
        const o = all[Math.floor(g.rng() * all.length)];
        ctx.last = [o];
        if ((o.home || g) === g) return true;
        const n = take(g, o); if (n) { ctx.last = [n]; T.settle(); }
        return !!n;
      }
      case 'it': {
        // "gain control of it / that creature": the object an earlier part of the ability acted on, or the trigger's
        // object — never a new choice (Willbreaker)
        if (ctx.announcing) return false;
        const evo = rd.of === 'enchanted' ? (src && src.zone === 'battlefield' && src.attachedTo && src.attachedTo.zone === 'battlefield' && !src.attachedTo.kind ? src.attachedTo : null) : ctx.evt && ctx.evt.obj && ctx.evt.obj !== src ? ctx.evt.obj : null;
        const last = (ctx.last || []).filter(o => o && o.zone === 'battlefield');
        const objs = rd.of === 'enchanted' ? (evo ? [evo] : []) : rd.of === 'that' ? (evo ? [evo] : last.slice(0, 1)) : (last.length ? last : evo ? [evo] : []);
        if (rd.may && g.pilot.chooseMay && objs.length && !g.pilot.chooseMay(g, ctx, 'Gain control of ' + objs[0].def.name)) return false;
        ctx.last = [];
        for (const o of objs) if (o.zone === 'battlefield' && (o.home || g) !== g) { const n = take(g, o); if (n) ctx.last.push(n); }
        if (ctx.last.length) T.settle();
        return ctx.last.length > 0;
      }
      case 'all': {
        // "gain control of all …" (no target: hexproof does not stop it); one opponent's for "target opponent controls"
        if (ctx.announcing && rd.whose !== 'target_opp') return false;
        const f = Object.assign({}, e.target && e.target.object, { controller: null, all: null });
        const cands = g.foreignBf().filter(o => F.matches(g, f, o, src));
        let pool = cands;
        if (rd.whose === 'that') { const h = ctx.evt && ctx.evt.opp && (ctx.evt.opp.game || ctx.evt.opp); pool = h ? cands.filter(o => (o.home || g) === h) : []; }
        if (rd.whose === 'target_opp') {
          if (ctx.announcing) return false;
          const p = g.thatOpp; pool = p && p.game ? cands.filter(o => (o.home || g) === p.game) : [];
        }
        ctx.last = [];
        for (const o of pool) { const n = take(g, o); if (n) ctx.last.push(n); }
        if (ctx.last.length) T.settle();
        return ctx.last.length > 0;
      }
      case 'target': {
        const theirs = rd.whose === 'target_opp' ? null : g.foreignBf();
        const pool = rd.whose === 'any' ? g.bf.concat(g.foreignBf()) : rd.whose === 'opp' ? g.foreignBf() : g.foreignBf();
        // "defending player controls": the player the attacking creature attacks (the trigger's creature, or its event's);
        // P25b: "that player controls": the player the ability names (the trigger's player, else the one chosen before)
        const dfd = rd.whose === 'defending' ? ((ctx.evt && ctx.evt.obj && ctx.evt.obj.defending && ctx.evt.obj.defending.game) || (ctx.evt && ctx.evt.opp && ctx.evt.opp.game) || null)
          : rd.whose === 'that' ? ((ctx.evt && ctx.evt.opp && !ctx.evt.opp.dead && ctx.evt.opp.game) || (g.thatOpp && !g.thatOpp.dead && g.thatOpp.game) || null) : null;
        const cands = pool.filter(o => o.zone === 'battlefield' && (!rd.other || o !== src) && (rd.whose !== 'defending' && rd.whose !== 'that' || (!!dfd && (o.home || g) === dfd)) && nounOk(o) && legalTo(o));
        // how many: a number, X as paid, any number of
        const N = rd.n === 'x' ? Math.max(0, +(ctx.x != null ? ctx.x : g._runX != null ? g._runX : (src && src.xPaid) || 0) || 0) : rd.n === Infinity || rd.n == null && rd.ftext ? cands.length : rd.n || 1;
        const picks = chosen(g, e, ctx, () => {
          if (rd.whose === 'each_opp') {
            // "for each opponent, … target … that player controls": up to one of each opponent's (each its own choice)
            const out = [];
            for (const p of g.livingOpps()) { const c = cands.filter(o => (o.home || g) === p.game); if (c.length) out.push(...g.pilot.chooseEnemyTargets(g, c, 1, 'gain_control', () => c, !rd.upTo, !!rd.upTo).slice(0, 1)); }
            return out;
          }
          const c = cands.filter(o => (o.home || g) !== g);
          return c.length && N > 0 ? g.pilot.chooseEnemyTargets(g, c, N, 'gain_control', () => cands).slice(0, N) : [];
        });
        if (ctx.announcing) return false;
        if (rd.pay === 'energy_mv') {
          // "you may pay an amount of {E} equal to that permanent's mana value. If you do, …": can't pay, nothing happens
          const o = picks[0], pc = g.you.pcounters = g.you.pcounters || {}, k = o ? (o.def.mv || 0) : 0;
          if (!o || (pc.energy || 0) < k) return false;
          if (g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, `Pay ${k} energy to gain control of ${o.def.name}`)) return false;
          pc.energy -= k; g.note(`    pays ${k} energy`); g.dirty();
        } else if (rd.may && g.pilot.chooseMay && picks.length && !g.pilot.chooseMay(g, ctx, 'Gain control of ' + picks[0].def.name)) return false;
        void theirs;
        ctx.last = [];
        for (const o of picks) {
          if ((o.home || g) === g) continue;                                         // already yours: nothing changes
          if (rd.ftext && !nounOk(o)) { g.note(`    ${o.def.name} is no longer a legal target`); continue; }   // 608.2b: the qualifier is checked again
          const n = take(g, o); if (n) ctx.last.push(n);
        }
        if (ctx.last.length) T.settle();
        return ctx.last.length > 0;
      }
    }
    return skip(g, ctx, 'gain_control: form ' + rd.form);
  },

  tap(g, e, ctx) {
    // P20: every wording decision is read/tap.js's (e.rd); this reads fields only. Tapping (701.26a): only an untapped
    // permanent becomes tapped; tapping a tapped one does nothing and triggers nothing; a tapped attacker stays attacking.
    const rd = rdP20(e, ctx);
    if (rd.form === 'by') return false;
    if (rd.form === 'unread') { if (ctx.announcing) return false; return skip(g, ctx, 'tap: ' + rd.unread); }
    const picks = tapPicks(g, e, ctx, rd, 'tap');
    if (ctx.announcing || !picks) return false;
    return tapUntap(g, e, ctx, rd, picks, 'tap');
  },
  untap(g, e, ctx) {
    // P20: every wording decision is read/untap.js's (e.rd); this reads fields only. Untapping (701.26b): only a tapped
    // permanent becomes untapped (a stun counter stops it: Game#untappedNow).
    const rd = rdP20(e, ctx);
    if (rd.form === 'step') return false;                                            // Game#_othersUntap (a static rule)
    if (rd.form === 'unread') { if (ctx.announcing) return false; return skip(g, ctx, 'untap: ' + rd.unread); }
    // "Exile target creature card from a graveyard and untap this creature": no card exiled, no untap
    if (rd.needsPrev && ctx.prevDid === false && !ctx.announcing) return false;
    const picks = tapPicks(g, e, ctx, rd, 'untap');
    if (ctx.announcing || !picks) return false;
    return tapUntap(g, e, ctx, rd, picks, 'untap');
  },

  create_token(g, e, ctx) {
    // Every wording decision is read once by read/create_token.js (e.rd); this reads the fields only.
    const rd = RD_CT.read(e, ctx.rec ? ctx.rec.a : ctx.abilityText ? { text: ctx.abilityText } : null, ctx.src && ctx.src.def) || {};   // (a spell's words: ctx.abilityText, when a changed copy of the effect is read again)
    if (rd.unread) return skip(g, ctx, 'create_token: ' + rd.unread);
    const tok = rd.token || e.token;
    switch (rd.form) {
      case 'modify': return false;                                   // a replacement: Game#rules reads it (616)
      case 'attraction': if (!ctx.announcing) g.note(`    ${g.name} has no Attraction deck: no Attraction is opened`); return false;   // 701.51a (read/create_token.js)
      case 'modify_until': {                                         // Kaya, Geist Hunter −2: doubling until end of turn
        if (ctx.announcing) return false;
        (g.tokenModsUntil = g.tokenModsUntil || []).push({ mod: rd.mod, until: g.table ? g.table.turnId() : g.turnKey });
        g.dirty(); g.note(`    until end of turn, ${rd.mod.k === 3 ? 'three times' : 'twice'} as many tokens are created`);
        return true;
      }
      case 'manifest': {
        // Manifest the top card (701.40a): a face-down 2/2, not a token; ctx.last holds it for "then put a +1/+1 counter on it"
        if (ctx.announcing) return false;
        const n = F.quantity(g, e.n, ctx, 1);
        if (n == null || !Number.isFinite(n)) return skip(g, ctx, 'manifest amount');
        ctx.last = [];
        for (let i = 0; i < n && g.you.library.length; i++) { const o = g.manifest(null, false); if (o) ctx.last.push(o); }
        ctx.blinked = ctx.last.slice();               // put onto the battlefield: put_counter's "on it" (anaphor 'blinked')
        return ctx.last.length > 0;
      }
      case 'incubate': {
        // Incubate N: ONE Incubator token with N +1/+1 counters (701.53a; the extraction sometimes writes N tokens).
        if (ctx.announcing) return false;
        const n = F.quantity(g, rd.n || e.n, ctx, 1);
        if (n == null || !Number.isFinite(n)) return skip(g, ctx, 'incubate amount');
        const d = tokenDef({ name: 'Incubator', types: 'Artifact — Incubator', abilities_text: '{2}: Transform this artifact. It transforms into a 0/0 Phyrexian artifact creature.' });
        const k = Math.min(g.tokenMultFor(d), MAX_TOKENS_PER_EFFECT);
        ctx.last = [];
        for (let i = 0; i < k; i++) { const o = g.createToken(d, {}); if (!o) break; if (n > 0) g.addCounter(o, '+1/+1', n); ctx.last.push(o); }
        if (ctx.last.length) g.note(`    incubate ${n}`);
        return ctx.last.length > 0;
      }
      case 'populate': return populate(g, ctx);
      case 'emblem': {
        if (ctx.announcing) return false;
        const sd = side(e, ctx, 'you');
        const to = sd === 'you' ? [g] : g.table ? oppsFor(g, sd).map(p => p.game).filter(Boolean) : [];
        for (const h of to) { (h.emblems = h.emblems || []).push({ text: tok.abilities_text || '', from: cardName(ctx) }); g.note(`    ${h === g ? 'you get' : h.name + ' gets'} an emblem: ${(tok.abilities_text || '').slice(0, 70)}`); }
        return to.length > 0;
      }
      case 'copy': return tokenCopies(g, e, rd, ctx);
    }
    // T184 (read/create_token.js tpStrive): the opponents paid for by strive, chosen as it goes on the stack
    if (rd.tpStrive && ctx.announcing) { announceTargetPlayers(g, e, ctx, { count: { n: Math.max(1, (ctx.src && ctx.src.striveTargets) || 1), opps: true } }); return false; }
    if (ctx.announcing) return false;
    // the card exiled with this permanent (Skyclave Apparition: its owner, its mana value)
    const link = rd.who === 'exiled_owner' || (rd.pt && rd.pt.x === 'exiled_mv') ? ((ctx.src && ctx.src.linkedExile) || []).filter(x => x.o.zone === 'exile' && (x.o.moves || 0) === x.moves).pop() || null : null;
    const exiled = link ? link.o : null;
    if (rd.who === 'exiled_owner') {
      if (!exiled) { g.note('    no exiled card: no token'); return false; }
      const h = link.h;
      if (h !== g) return OPS.create_token(h, Object.assign({}, e, { target: { who: 'you' }, rd: Object.assign({}, rd, { who: null, key: rd.key + '|owner' }) }), Object.assign(Object.create(ctx), { exiledCard: exiled }));
    }
    if (rd.who === 'chosen_player' && !ctx.chosenMaker) {   // T19: "choose a third player to create …" (Gluntch): on that player's battlefield
      if (ctx.announcing) return false;
      const s = chosenSeat(g, ctx, rd.distinct, 'creates ' + ((tok && tok.name) || 'the') + ' tokens'), h = s === g ? g : s && s.game;
      if (!h || h.eliminated) return false;
      return OPS.create_token(h, e, Object.assign(Object.create(ctx), { chosenMaker: h }));
    }
    if (rd.who === 'chosen_opp' && !ctx.chosenMaker) {   // T34: "Choose an opponent. You and that player each create …" (Sylvan Offering)
      const p = g.table ? chooseOppNow(g, e, ctx) : null, h = p && p.game;
      if (!h || h.eliminated) return false;
      return OPS.create_token(h, e, Object.assign(Object.create(ctx), { chosenMaker: h }));
    }
    // T129: "For each creature exiled this way, its controller creates …" (Hour of Need) filed as one create_token: one token
    // for the controller of EACH removed object, as it was removed (ctx.removedCtls), not all of them for the last one.
    if (rd.who === 'removed_ctl' && !ctx.removedMaker) {
      const ctls = ctx.exiledControllers || ctx.removedCtls || [];
      let made = 0;
      for (const h of ctls) if (h && !h.eliminated && OPS.create_token(h, Object.assign({}, e, { target: { who: 'you' }, n: { kind: 'fixed', value: 1 }, rd: Object.assign({}, rd, { n: null, key: rd.key + '|ctl' }) }), Object.assign(Object.create(ctx), { removedMaker: h }))) made++;
      if (!ctls.length) g.skip(cardName(ctx), 'create_token: no removed object for "its controller creates"');
      return made > 0;
    }
    if (rd.who === 'enchanted') {   // "enchanted opponent creates …" (Overencumbered): on that player's battlefield
      const ep = ctx.src && ctx.src.enchantsPlayer, h = ep && (ep.game || ep);
      if (!h || h.eliminated) return false;
      if (h !== g) return OPS.create_token(h, Object.assign({}, e, { target: { who: 'you' }, rd: Object.assign({}, rd, { who: null, key: rd.key + '|enchanted' }) }), ctx);
    }
    const sd = rd.who === 'exiled_owner' || rd.perOpp || rd.youMake || ((rd.who === 'chosen_player' || rd.who === 'chosen_opp') && ctx.chosenMaker === g) ? 'you' : side(e, ctx, 'you');
    // T184: X summed over the strive opponents still legal
    let n = rd.tpStrive ? (() => { const ps = ((ctx.tpMulti && ctx.tpMulti.get(e)) || []).filter(p => p.opp && !p.opp.dead && p.opp.game && !p.opp.game.eliminated && playerLegal(g, p, ctx.src)); if (!ps.length) return null;
        let k = 0; for (const p of ps) { const v = F.quantity(g, rd.n, Object.assign(Object.create(ctx), { tpNow: p }), 0); if (v == null) return null; k += v; } return k; })()
      : rd.tpAmount ? (() => { const tp = ctx.tpPick && ctx.tpPick.get(e); if (!tp) return null; if (tp.opp && (tp.opp.dead || !tp.opp.game || tp.opp.game.eliminated)) return 0; return F.quantity(g, rd.n || e.n, Object.assign(Object.create(ctx), { tpNow: tp }), 1); })()   // T95 (Curious Herd): X counted for the target player
      : F.quantity(g, rd.n || e.n, ctx, 1);
    if (rd.perOpp && n != null) n *= g.livingOpps().length;              // one for each opponent (Adeline)
    if (n == null && rd.die) n = 1 + Math.floor(g.rng() * rd.die);      // "equal to the result" with no roll before it: roll it
    if (sd !== 'you') {
      // "Each player creates…" / "each opponent / target opponent creates…": the other players get theirs on their own
      // battlefields, under their own replacement effects (their doublers, 616.1).
      if (!g.table || ((n == null || !Number.isFinite(n) || n <= 0) && !rd.pt)) return false;
      const td = tokenDef(tok);
      for (const p of oppsFor(g, sd)) {
        const h = p.game; if (!h || h.eliminated) continue;
        if (rd.holdTypes && !holdsType(h, rd.holdTypes)) continue;     // T5 (Fade from History): "each player who controls an artifact or enchantment"
        // T47 (Inscription of Insight: "target player creates an X/X … token, where X is the number of cards in their hand"): the
        // X/X is sized for that player (ctx.tpNow), one token unless a number is written; it used to make X tokens of 0/0
        let d2 = td, n2 = n;
        if (rd.pt) { const sz = tokenSize(g, e, rd, Object.assign(Object.create(ctx), { tpNow: { opp: p } }), n, null); if (sz.skip) return skip(g, ctx, sz.skip); d2 = Object.assign(Object.create(td), { basePower: sz.X, baseToughness: sz.X, hasPT: true }); n2 = sz.n; }
        if (n2 == null || !Number.isFinite(n2) || n2 <= 0) continue;
        const made = makeTokens(h, d2, n2, rd, ctx, n2);
        g.note(`    ${h.name} creates ${made > 1 ? made + '× ' : ''}${td.name} token${made > 1 ? 's' : ''}`);
      }
      if (sd !== 'all') return true;
      if (rd.holdTypes && !holdsType(g, rd.holdTypes)) return true;
    }
    let def = rd.everyBasic ? tokenDef({ name: rd.everyBasic.name, types: 'Land — Plains Island Swamp Mountain Forest', colors: [] }) : tokenDef(tok);
    if (rd.pt) {
      // X/X: the spell's X ("create an X/X …"), X tokens each X/X, the cards in your hand, or X read as it resolves.
      const sz = tokenSize(g, e, rd, ctx, n, exiled);
      if (sz.none) return false;
      if (sz.skip) return skip(g, ctx, sz.skip);
      n = sz.n;
      def = Object.assign(Object.create(def), { basePower: sz.X, baseToughness: sz.X, hasPT: true });
    }
    if (n == null || !Number.isFinite(n)) return skip(g, ctx, 'token count: ' + ((e.n && e.n.formula) || e.text || ''));
    if (ctx.copyMade && tok && tok.name === 'Copy Token') return false;      // the copy was already made by the effect that chose what to copy
    ctx.last = [];
    const made = makeTokens(g, def, n, rd, ctx, n);
    if (rd.leave && made > 0) { const gone = ctx.last.map(o => ({ o, at: o.bfEntries || 0 })); later(g, ctx, rd.leave.when, () => { if (rd.leave.unless === 'blessing' && g.you.blessing) return; for (const { o, at } of gone) if (o.zone === 'battlefield' && (o.bfEntries || 0) === at) { if (rd.leave.act === 'sacrifice') (o.home || g).sacrifice(o); else (o.home || g).move(o, 'exile'); } }); }
    return made > 0;
  },
  // copy_permanent and clone (P25b): every wording decision is in read/copy_permanent.js (e.rd); these read its fields only.
  clone(g, e, ctx) { return copyPermanent(g, e, ctx); },
  copy_permanent(g, e, ctx) { return copyPermanent(g, e, ctx); },

  pump(g, e, ctx) {
    // Every wording decision is in read/pump.js (e.rd); this handler reads its fields only.
    const rd = PUMP.of(e, ctx.abilityText);
    if (rd.unread) return ctx.announcing ? false : skip(g, ctx, 'pump not read: ' + String(rd.unread).slice(0, 120));
    if (rd.covered) return false;
    if (rd.double) return doublePT(g, e, ctx, rd);
    if (rd.crewBonus) return false;                                                     // a static rule (Game#crewPower), nothing to do here
    // Switching (613.4d) and colour changes (613.1e): on the creature(s) it names, for the duration.
    if (rd.switch || rd.colour) {
      // "Switch target creature's power and toughness": any creature on the table (115.1), the opponents' too (a 0/2 switched
      // dies). The AI's order: an opponent's creature it kills, then its own that gains the most power, then an opponent's that
      // loses the most.
      const wideSwitch = rd.switch && isTargeted(e) && e.target.object && !e.target.object.controller;
      const targets = wideSwitch ? chosen(g, e, ctx, () => {
        const f = e.target.object, cands = g.bf.concat(g.foreignBf()).filter(o => (o.home || g).isCreature(o) && F.matches(o.home || g, Object.assign({}, f, { controller: null }), o, ctx.src) && legalTarget(g, o));
        const gain = o => { const ch = (o.home || g).chars(o), mine = (o.home || g) === g; return mine ? ch.toughness - ch.power : ch.power <= 0 ? 1000 : ch.power - ch.toughness; };
        cands.sort((a, b) => gain(b) - gain(a));
        return (g.pilot.chooseCreatures(g, cands, 1, 'switch', ctx) || []).filter(o => cands.includes(o)).slice(0, 1);
      }) : ownTargets(g, e, ctx, { anyController: true });
      if (ctx.announcing || !targets.length) return false;
      let cols = rd.colour;
      if (cols === 'choose') { const c = g.pilot.chooseColor ? g.pilot.chooseColor(g, ctx.src) : null; cols = c ? [c] : null; if (!cols) return false; }
      for (const o of targets) {
        const h = o.home || g;
        if (rd.switch) { h.addMod(o, { sw: true, until: rd.until, by: g }); g.note(`    ${o.def.name}: power and toughness switched`); }
        else { h.recolor(o, cols, rd.until, g); g.note(`    ${o.def.name} becomes ${cols.length ? cols.join('') : 'colorless'}`); }
      }
      return true;
    }
    // "+X/+Y" (two amounts): counted for each creature it applies to (read/pump.js twoValues)
    if (rd.xs) {
      const targets = ownTargets(g, e, ctx, { anyController: true });
      if (ctx.announcing) return false;
      let any = false;
      for (const o of targets) { const v = PUMP.twoValues(g, rd, ctx, o); if (!v) return skip(g, ctx, 'pump amount: ' + (e.text || ctx.abilityText || '')); (o.home || g).addMod(o, { p: v.p, t: v.t, until: rd.until, by: g }); any = true; }
      return any;
    }
    let A = 0;
    if (rd.amount) { A = F.quantity(g, rd.n || e.n, ctx, null); if (A == null || !Number.isFinite(A)) { if (ctx.announcing) A = 1; else return skip(g, ctx, 'pump amount: ' + ((e.n && e.n.formula) || e.text || '')); } }
    const { p, t } = PUMP.amounts(rd, A);
    // A shrink ("gets -2/-2", "-X/-X"): it is aimed at the creatures it would hurt, opponents' included.
    if (g.table && (t < 0 || p < 0) && p <= 0 && t <= 0) {
      const f = (e.target && e.target.object) || {}, any = Object.assign({}, f, { controller: null, all: null });
      const hit = o => (o.home || g).isCreature(o) && F.matches(g, any, o, ctx.src) && !(rd.otherHost && ctx.src && o === ctx.src.attachedTo);
      const put = o => { if (rd.dieExile && !ctx.announcing) o.exileIfDies = g.table ? g.table.turnId() : g.turnKey; return (o.home || g).addMod(o, { p, t, until: rd.until, by: g }); };   // read/pump.js dieExile
      if (f.all) {
        if (ctx.announcing) return false;
        // "Creatures defending player controls" / "target opponent controls": that one player's.
        const one = rd.onePlayer ? ((ctx.evt && ctx.evt.opp && !ctx.evt.opp.dead && ctx.evt.opp) || g.targetOpp()) : null;
        const victims = (f.controller === 'opp' ? [] : g.bf.filter(hit)).concat(f.controller === 'you' ? [] : g.foreignBf().filter(o => hit(o) && (!one || o.home === one.game)));
        victims.forEach(put);
        if (victims.length) g.note(`    ${victims.length} creature${victims.length > 1 ? 's' : ''} get ${p}/${t}`);
        g.sba(); g.table.settle();
        return victims.length > 0;
      }
      if (f.controller !== 'you' && ((e.target && e.target.n_targets) || rd.targetWord)) {
        const picks = chosen(g, e, ctx, () => {
          const cands = g.foreignBf().filter(o => hit(o) && !hexBars(g, o) && !g.hasKw(o, 'shroud'));
          // the person may aim it at any legal creature, their own included (115.1); the AI aims it at opponents'
          const legal = () => (g.isHuman && f.controller !== 'opp' ? g.bf.filter(o => hit(o) && !g.hasKw(o, 'shroud')) : []).concat(cands);
          const dies = cands.filter(o => o.home.chars(o).toughness - (o.damage || 0) + t <= 0);
          // a creature that only loses power: the one with the most to lose
          const pool = dies.length ? dies : t < 0 ? cands : cands.slice().sort((a, b) => b.home.chars(b).power - a.home.chars(a).power);
          return g.pilot.chooseEnemyTargets(g, pool, 1, 'destroy', legal);
        });
        for (const o of picks) { put(o); g.note(`    ${o.home.name}'s ${o.def.name} gets ${p}/${t}`); }
        if (picks.length) { g.sba(); g.table.settle(); }
        return picks.length > 0;
      }
    }
    // Every creature of any player that fits ("Creatures attacking your opponents … get +2/+0", Roar of Resistance): an "all"
    // object with no controller, whoever controls them (each on its controller's side), not only your own.
    { const f = (e.target && e.target.object) || {};
      if (g.table && f.all && !f.controller && e.target.who === 'any' && !rd.youControl) {
        if (ctx.announcing) return false;
        const fl = Object.assign({}, f, { all: null }), hit = o => (o.home || g).isCreature(o) && F.matches(g, fl, o, ctx.src) && !(rd.otherHost && ctx.src && o === ctx.src.attachedTo);
        const all = g.bf.filter(hit).concat(g.foreignBf().filter(hit));
        for (const o of all) (o.home || g).addMod(o, { p, t, until: rd.until, by: g });
        if (all.length) g.note(`    ${all.length} creature${all.length > 1 ? 's' : ''} get ${p >= 0 ? '+' : ''}${p}/${t >= 0 ? '+' : ''}${t}`);
        return all.length > 0;
      } }
    // "target creature" with no controller named: the person is offered every creature on the table (115.1)
    const targets = ownTargets(g, e, ctx, { anyController: true }).filter(o => !(rd.otherHost && !ctx.announcing && ctx.src && o === ctx.src.attachedTo));   // T40: read/pump.js otherHost
    for (const o of targets) {
      const v = rd.perTarget && !ctx.announcing ? PUMP.amounts(rd, Math.max(0, (o.home || g).chars(o)[rd.perTarget])) : { p, t };   // "X is that creature's power"
      if (rd.dieExile && !ctx.announcing) o.exileIfDies = g.table ? g.table.turnId() : g.turnKey;   // read/pump.js: "if that creature would die this turn, exile it instead"
      (o.home || g).addMod(o, { p: v.p, t: v.t, until: rd.until, by: g });
    }
    return targets.length > 0;
  },
  // Monstrosity N (701.37a): "If this permanent isn't monstrous, put N +1/+1 counters on it and it becomes monstrous."
  // Nothing if it is already monstrous or has left the battlefield. X: the X paid for the ability (701.37b), carried to
  // its "when it becomes monstrous" triggers (Game#_triggerCtx reads evt.monstrousX).
  monstrosity(g, e, ctx) {
    if (ctx.announcing) return false;
    const o = ctx.src;
    if (!o || o.zone !== 'battlefield') return false;
    const rd = e.rd || RMON.read(e, ctx.rec && ctx.rec.a) || {};          // P26e: read/monstrosity.js
    if (rd.unread) return skip(g, ctx, 'monstrosity: ' + String(rd.unread).slice(0, 80));
    if (o.monstrous) { g.note(`    ${o.def.name} is already monstrous: nothing happens`); return false; }
    const n = rd.n === 'x' ? (ctx.x || 0) : typeof rd.n === 'number' ? rd.n : F.quantity(g, { kind: 'variable', formula: rd.n && rd.n.formula }, ctx, null);
    if (n == null || !Number.isFinite(n)) return skip(g, ctx, 'monstrosity amount: ' + ((e.n && e.n.formula) || ''));
    const h = o.home || g;
    if (n > 0) h.addCounter(o, '+1/+1', n);
    o.monstrous = true; h.dirty();
    g.note(`    ${o.def.name} becomes monstrous (${n} +1/+1 counter${n === 1 ? '' : 's'})`);
    h.emit('becomes_monstrous', { obj: o, monstrousX: n });
    return true;
  },
  /**
   * Explore (701.44a): the exploring permanent's controller reveals the top card of their library. A land card goes to their
   * hand; otherwise a +1/+1 counter goes on the permanent (only while it is still that object on the battlefield, 400.7) and
   * the player may put the revealed card into their graveyard. It has explored even when some of that was impossible
   * (701.44b: it left the battlefield, the library was empty): 'explores' { obj, card, land } after each one.
   * e.rd.who: 'self' | 'evt' | 'target' (read/explore.js); e.rd.times: "then it explores again" / "X times".
   */
  explore(g, e, ctx) {
    const rd = RXP.read(e) || {};                                      // P26e: read/explore.js
    if (rd.unread) { if (ctx.announcing) return false; return skip(g, ctx, 'explore: ' + String(rd.unread).slice(0, 80)); }
    let who;
    if (rd.who === 'each') {   // "each Merfolk creature you control explores": the ones there now, each in turn (701.44)
      if (ctx.announcing) return false;
      const all = g.bf.filter(o => g.isCreature(o) && (!rd.sub || F.hasSub(g, o, rd.sub)));
      for (const o of all) if (o.zone === 'battlefield' && !g.over) OPS.explore(g, Object.assign({}, e, { rd: { who: 'self', times: rd.times } }), Object.assign({}, ctx, { src: o }));
      return true;
    }
    if (rd.who === 'target') {
      who = chosen(g, e, ctx, () => { const c = g.bf.filter(o => g.isCreature(o) && F.matches(g, e.target.object, o, ctx.src)); return c.length ? g.pilot.chooseCreatures(g, c, 1, 'explore', ctx) : []; })[0];
      if (ctx.announcing || !who) return false;
    } else {
      if (ctx.announcing) return false;
      // T63 'it': the creature an earlier effect of the ability targeted (Seasoned Dungeoneer); gone or illegal: it does not explore
      if (rd.who === 'it') { who = (ctx.aimed || []).find(o => o && o.zone === 'battlefield' && (o.home || g).isCreature(o)); if (!who) { g.note('    no creature to explore'); return false; } }
      else who = rd.who === 'evt' ? ctx.evt && ctx.evt.obj : ctx.src;
      if (!who) return skip(g, ctx, 'explore: no exploring creature on record');
    }
    const n = rd.times === 'x' ? F.quantity(g, { kind: 'x' }, ctx, 1) : rd.times;
    if (n == null || !Number.isFinite(n)) return skip(g, ctx, 'explore: how many times');
    const at = who.bfEntries || 0, wasOn = who.zone === 'battlefield';
    const h = (wasOn && who.home) || g;                                            // its controller (last known, once it has left)
    for (let i = 0; i < n && !h.over; i++) {
      const still = wasOn && who.zone === 'battlefield' && (who.bfEntries || 0) === at && (who.home || g) === h;
      const card = h.you.library[0] || null, land = !!(card && card.def.isLand);
      if (!card) { h.note(`    ${who.def.name} explores: the library is empty`); if (still) h.addCounter(who, '+1/+1', 1); }   // no land revealed: 'otherwise'
      else if (land) { h.revealed([card], 'library'); h.note(`    ${who.def.name} explores: reveals ${card.def.name} (a land) → hand`); h.move(card, 'hand'); }
      else {
        h.revealed([card], 'library'); h.note(`    ${who.def.name} explores: reveals ${card.def.name}`);
        if (still) h.addCounter(who, '+1/+1', 1);
        const away = h.pilot.chooseExploreGraveyard ? h.pilot.chooseExploreGraveyard(h, who, card) : !h.pilot.keepOnTop(h, card);
        if (away && card.zone === 'library') { h.move(card, 'graveyard'); h.note(`    ${card.def.name} → graveyard`); }
      }
      h.emit('explores', { obj: who, card, land, controller: 'you' });
    }
    h.dirty();
    return true;
  },
  grant_keyword(g, e, ctx) {
    // Every wording decision is read once by engine2/sim/read/grant_keyword.js (e.rd); this handler reads fields only.
    const rd = RD_GK.read(e, { text: ctx.abilityText || '', kind: ctx.trigger ? 'triggered' : 'activated' });
    if (rd.unread) { if (!ctx.announcing) skip(g, ctx, 'grant_keyword: ' + rd.unread); return false; }
    // a keyword that is part of what a permanent becomes ("becomes a 3/3 creature with haste", read/change_type.js): that change gave it
    if (e.inShape) return ctx.announcing ? false : !!(ctx.shapeDid && ctx.shapeDid.size);
    if (rd.by === 'copy_spell') return false;                         // "The copy gains haste" (Choreographed Sparks): copyStackSpell
    if (rd.form === 'spell_gains') return spellGains(g, ctx, rd.kw, rd.n);   // T24: Taigam's "that spell gains rebound"
    const kw = rd.kw, until = rd.until;
    if (rd.form === 'goad') return OPS.goad(g, e, ctx);
    // "Regenerate target creature" filed as a keyword grant: a regeneration shield (701.19); its target is chosen on the stack
    if (rd.form === 'regenerate') {
      // its object may be any permanent ("Regenerate target artifact", Welding Jar): not only creatures
      const ts = ownTargets(g, e, ctx, { creatures: !rd.anyPermanent, anyController: true });
      if (ctx.announcing) return ts.length > 0;
      const key = g.table ? g.table.turnId() : g.turnKey;
      for (const o of ts) o.regen = o.regen && o.regen.key === key ? { key, n: o.regen.n + 1 } : { key, n: 1 };
      if (ts.length) g.note(`    regeneration shield on ${ts.map(o => o.def.name).join(', ')}`);
      return ts.length > 0;
    }
    // "You gain protection from everything until your next turn" (The One Ring): no damage reaches you, and nobody attacks you.
    if (rd.form === 'player_protection') {
      if (ctx.announcing) return false;
      g.you.protected = true; g.note('    you have protection from everything until your next turn');
      return true;
    }
    // "You gain hexproof until end of turn" (Surge of Salvation; 702.11b): the player, not a permanent.
    if (rd.form === 'player_hexproof') {
      if (ctx.announcing) return false;
      if (!g.table) { skip(g, ctx, 'player hexproof away from a table: not modelled'); return false; }
      // until end of turn, or "until your next turn" (Blossoming Calm: ends as that player's next turn starts, Game#untap);
      // shroud (Gilded Light): their own spells and abilities can't target them either (Game#playerShroud)
      const mark = rd.until === 'next_turn' ? 'next' : g.table.turnId();
      if (rd.shroud) g.youShroud = mark; else g.youHexproof = mark;
      g.note(`    ${g.name} has ${rd.shroud ? 'shroud' : 'hexproof'} until ${rd.until === 'next_turn' ? 'their next turn' : 'end of turn'}`);
      return true;
    }
    // "Until end of turn, each creature card in your graveyard gains escape" (The Grim Captain's Locker): those cards, this turn
    if (rd.form === 'card_grant' && rd.kw === 'escape' && rd.escape) {
      if (ctx.announcing) return false;
      const f = e.target && e.target.object, now = g.table ? g.table.turnId() : g.turnKey;
      const cs = g.you.graveyard.filter(o => !(f && !F.matches(g, Object.assign({}, f, { zone: null, all: false, controller: null }), o, ctx.src)) && !(rd.nonland && o.def.isLand));
      for (const o of cs) o.escGrant = Object.assign({ until: now }, rd.escape);
      if (cs.length) g.note(`    ${cs.length} card${cs.length > 1 ? 's' : ''} in the graveyard gain escape until end of turn`);
      return cs.length > 0;
    }
    // "The next noncreature spell you cast this turn has cascade" (Dark Apostle), "as you cast spells from your hand this turn,
    // they gain cascade" (Yidris): for this turn (Game#spellGrantsNow)
    // "… it gains suspend" (Suspend, Epochrasite, Kang Prime): the card this ability just exiled (702.62b; Game#hasSuspend)
    if (rd.form === 'plotted') {
      if (ctx.announcing) return false;
      const cs = [...new Set([].concat(ctx.last || [], ctx.exiled || []))].filter(o => o && o.zone === 'exile' && !o.def.isLand);
      for (const o of cs) g.plot(o, ctx.src && ctx.src.def.name);
      return cs.length > 0;
    }
    if (rd.form === 'fb_turn') {
      if (ctx.announcing) return false;
      // the cards there as it resolves (611.2c), each castable this turn as Snapcaster's target is (obj.fbGrant)
      const key = g.table ? g.table.turnId() : g.turnKey, f = Object.assign({}, (e.target && e.target.object) || {}, { zone: null, all: false, controller: null });
      const cs = g.you.graveyard.filter(o => o !== ctx.src && F.matches(g, f, o, ctx.src));
      for (const o of cs) o.fbGrant = key;
      g.note(`    ${cs.length} card${cs.length === 1 ? '' : 's'} in ${g.name}'s graveyard gain flashback until end of turn`);
      return cs.length > 0;
    }
    if (rd.form === 'fb_target') {
      const f = Object.assign({}, (e.target && e.target.object) || {}, { zone: null, controller: null, all: false });
      const cands = g.you.graveyard.filter(o => o !== ctx.src && !o.def.alternative.some(a => a.name === 'flashback') && F.matches(g, f, o, ctx.src));
      const [o] = chosen(g, e, ctx, () => { if (!cands.length) return []; const x = g.pilot.chooseFlashbackGrant ? g.pilot.chooseFlashbackGrant(g, cands, ctx.src) : cands[0]; return x && cands.includes(x) ? [x] : []; });
      if (ctx.announcing || !o || o.zone !== 'graveyard') return false;
      o.fbGrant = g.table ? g.table.turnId() : g.turnKey;
      g.note(`    ${o.def.name} gains flashback until end of turn`);
      return true;
    }
    if (rd.form === 'card_suspend') {
      if (ctx.announcing) return false;
      const cs = [...new Set([].concat(ctx.last || [], ctx.exiled || []))].filter(o => o && o.zone === 'exile');
      for (const o of cs) { o.gainedSuspend = true; g.note(`    ${o.def.name} gains suspend`); }
      return cs.length > 0;
    }
    if (rd.form === 'spell_next' || rd.form === 'spell_turn') {
      if (ctx.announcing) return false;
      const key = g.table ? g.table.turnId() : g.turnKey, k = rd.form === 'spell_next' ? 'spellNext' : 'spellTurn';
      g[k] = (g[k] || []).filter(x => x.key === key).concat((rd.spells || [rd.spell]).map(spell => ({ key, kw: rd.kw, spell })));
      g.note(rd.form === 'spell_next' ? `    the next ${(rd.spells || [rd.spell]).map(s => s.non ? 'non' + s.non + ' ' : s.all ? s.all.join(' ') + ' ' : s.type ? s.type + ' ' : s.sub ? s.sub + ' ' : '').join('spell and the next ')}spell ${g.name} casts this turn ${rd.spells && rd.spells.length > 1 ? 'have' : 'has'} ${rd.kw}` : `    spells ${g.name} casts from hand this turn have ${rd.kw}`);
      return true;
    }
    // "You may cast spells this turn as though they had flash" (Alchemist's Refuge): a permission for this turn (Game#flashOk)
    if (rd.form === 'flash_turn') {
      if (ctx.announcing) return false;
      // T114: "the next spell of the chosen type" (Progenitor's Icon): the creature type chosen as the source entered
      const key = g.table ? g.table.turnId() : g.turnKey;
      if (rd.chosenType) { const ct = ctx.src && ctx.src.chosenType; if (!ct) return skip(g, ctx, 'flash for the chosen type: no type was chosen');
        g.flashTurn = (g.flashTurn || []).filter(f => (f.seq != null ? f.seq === (g.turnSeq || 0) : f.key === key)).concat({ key, type: String(ct).toLowerCase(), next: true });
        g.note(`    ${g.name} may cast the next ${ct} spell this turn as though it had flash`); return true; }
      g.flashTurn = (g.flashTurn || []).filter(f => (f.seq != null ? f.seq === (g.turnSeq || 0) : f.key === key)).concat(rd.until === 'next_turn' ? { seq: g.turnSeq || 0, type: rd.spellType } : { key, type: rd.spellType, next: !!rd.next });
      g.note(rd.next ? `    ${g.name} may cast the next ${rd.spellType ? rd.spellType + ' ' : ''}spell this turn as though it had flash` : `    ${g.name} may cast ${rd.spellType ? rd.spellType + ' ' : ''}spells this turn as though they had flash`);
      return true;
    }
    if (rd.form === 'player_shroud' || rd.form === 'player_hexproof_static' || rd.form === 'card_grant' || rd.form === 'read_elsewhere') return false;   // a static of the player's (Game#playerStatic)
    if (rd.form === 'prepared' && !rd.target) return prepareSelf(g, ctx);
    // Who: what this ability just made ("That token gains haste"), the creature the pump before it targeted, or the
    // effect's own target / subject (ownTargets).
    // T26: "it gains …" in an ability whose words target nothing (Akiri: "tap that creature and it gains indestructible"): the
    // data's target is invented; "it" is what the step before acted on, never a choice
    const abT = (ctx.rec && ctx.rec.a && ctx.rec.a.text) || ctx.abilityText || '';
    const noAim = rd.lastRef && rd.anaphor && !!abT && !/\btarget\b/i.test(String(abT)) && /^(?:and )?it gains\b/i.test(String(e.text || '').trim());
    if (noAim && ctx.announcing) return false;
    const made = rd.lastRef && (noAim || !(rd.anaphor && ctx.aimed && ctx.aimed.length)) && ctx.last && ctx.last.length;
    const targets = made ? ctx.last.filter(o => o.zone === 'battlefield')
      : (rd.afterPump || (rd.anaphor && !e.target)) && ctx.aimed && ctx.aimed.length ? chosen(g, e, ctx, () => ctx.aimed.filter(o => o.zone === 'battlefield'))
      : ownTargets(g, e, ctx, Object.assign(permWide(e) ? { creatures: false } : {}, { anyController: true }));
    if (ctx.announcing) return targets.length > 0;
    // T39: "Target creature becomes prepared" (722.3a): only a creature with a prepare spell, not prepared already
    if (rd.form === 'prepared') {
      let did = false;
      for (const o of targets) { if (o.zone !== 'battlefield' || !o.def.prepDef || o.prepared) { g.note(`    ${o.def.name} cannot become prepared`); continue; } o.prepared = true; (o.home || g).dirty(); did = true; g.note(`    ${o.def.name} becomes prepared`); }
      return did;
    }
    // Suspect (701.60): the designation, on the same objects a plain grant would get (read/grant_keyword.js form 'suspect')
    if (rd.form === 'suspect') {
      for (const o of targets) { o.suspected = true; (o.home || g).dirty(); g.note(`    suspect ${(o.home && o.home !== g ? o.home.name + "'s " : '') + o.def.name}`); }
      if (rd.passOn && targets.length && ctx.src && ctx.src.suspected) { ctx.src.suspected = false; g.dirty(); g.note(`    ${ctx.src.def.name} is no longer suspected`); }   // Frantic Scapegoat
      g.dirty(); return targets.length > 0;
    }
    let mod;
    if (rd.form === 'choice') {
      // one of the keywords, chosen as it resolves (pilot.chooseKeyword; the person: human.js)
      if (!targets.length) return false;
      const opts = rd.choice.map(x => x.kw + (x.prot ? ' ' + x.prot : ''));
      const pick = g.pilot.chooseKeyword ? g.pilot.chooseKeyword(g, ctx.src, opts, targets) : opts[0];
      const c = rd.choice[Math.max(0, opts.indexOf(pick))];
      mod = Object.assign({ kw: c.kw, until }, c.prot ? { prot: c.prot } : {});
      if (until === 'next_turn') mod.by = g;
      for (const o of targets) (o.home || g).addMod(o, Object.assign({}, mod));
      g.note(`    ${targets.map(o => o.def.name).join(', ')} gain${targets.length === 1 ? 's' : ''} ${opts[rd.choice.indexOf(c)]}${until === 'eot' ? ' until end of turn' : ''} (chosen)`);
      return true;
    }
    if (rd.form === 'protection') {
      // 702.16: the quality, read where damage, blocking, targeting and attachment are decided (table.protectedFrom).
      let prot = rd.prot;
      // "protection from each of that creature's colors" (Éowyn: the creature her trigger exiled), "… that spell's colors"
      // (Opal Titan: the spell that triggered it): its colours as this resolves; colourless gives nothing
      if (rd.protRef) {
        const ref = rd.protRef === 'spell' ? (ctx.evt && ctx.evt.obj) : ((ctx.itNow && ctx.itNow[0]) || (ctx.lastPicked && ctx.lastPicked[0]) || (ctx.picked && [...ctx.picked.values()].flat().find(x => x && x.def)) || null);
        const cols = ref && ref.def ? (ref.def.colors || []) : null;
        if (!cols) { skip(g, ctx, 'grant_keyword: protection from the colours of something not found'); return false; }
        if (!cols.length) { g.note(`    ${ref.def.name} is colourless: no protection`); return false; }
        prot = 'from ' + cols.map(c => COLOUR_WORD[c]).join(' and from ');
      }
      if (rd.protChoose === 'colour' && rd.protAlso && targets.length) {
        // a choice among a fixed quality and a colour (pilot.chooseProtection; the person is asked: human.js)
        const q = g.pilot.chooseProtectionQuality ? g.pilot.chooseProtectionQuality(g, ctx.src, [rd.protAlso, 'W', 'U', 'B', 'R', 'G'], targets) : 'W';
        prot = COLOUR_WORD[q] ? 'from ' + COLOUR_WORD[q] : q;
        if (COLOUR_WORD[q]) ctx.chosenColor = q;
      } else if (rd.protChoose === 'type') {
        // "protection from the card type of your choice" (Pippin): pilot.chooseCardType; the person is asked (human.js)
        const t = targets.length ? (g.pilot.chooseCardType ? g.pilot.chooseCardType(g, ctx.src, CARD_TYPES, targets) : 'creature') : null;
        if (!t) return false;
        prot = 'from ' + TYPE_PLURAL[t];
      } else if (rd.protChoose === 'colour' && rd.chooser === 'controller') {
        // "protection from the color of its controller's choice" (Wishmonger, Pale Wayfarer): the creature's controller chooses
        if (!targets.length) return false;
        const h = targets[0].home || g;
        const c = h.pilot.chooseColor ? h.pilot.chooseColor(h, ctx.src, Object.assign({}, ctx, { forProtection: targets })) : 'W';
        prot = 'from ' + COLOUR_WORD[c];
      } else if (rd.protChoose === 'colour') {
        const c = ctx.chosenColor || (targets.length ? (g.pilot.chooseColor ? g.pilot.chooseColor(g, ctx.src, Object.assign({}, ctx, { forProtection: targets })) : 'W') : null);
        if (!c) return false;
        ctx.chosenColor = c; prot = 'from ' + COLOUR_WORD[c];
      }
      mod = { kw, prot, until };
    } else if (rd.form === 'hexproof_from') {
      // "Hexproof from <colour>" (702.11d) is not hexproof: a mod read by legalTarget (hexFromBlocks).
      const col = rd.hexFrom === 'chosen' ? ctx.chosenColor : rd.hexFrom;
      if (!col) { skip(g, ctx, 'grant_keyword: hexproof from the chosen colour with no colour chosen'); return false; }
      for (const o of targets) (o.home || g).addMod(o, { hexFrom: col, until });
      ctx.itNow = targets;
      const said = [].concat(col).map(c => COLOUR_WORD[c] || c).join(', ');
      // "You and permanents you control gain hexproof from blue and from black" (Veil of Summer): the player too (Game#playerHexFrom)
      if (rd.playerToo && g.table) { g.youHexFrom = { key: g.table.turnId(), from: [].concat(col) }; g.note(`    ${g.name}: hexproof from ${said} until end of turn`); }
      if (targets.length) g.note(`    ${targets.map(o => o.def.name).join(', ')}: hexproof from ${said}`);
      return targets.length > 0 || !!rd.playerToo;
    } else if (rd.form === 'toxic') mod = { kw, toxicN: rd.toxicN, until };      // toxic instances add up (Game#toxicTotal)
    else if (rd.form === 'ward') mod = { kw, until, ward: rd.ward, wardText: e.text || '' };   // ward keeps its cost (ward.js instances)
    else if (rd.form === 'family') {
      // "The same is true for … landwalk, protection" (Concerted Effort): each landwalk / protection quality a creature you control has
      const have = new Set(); for (const o of g.bf) if (o.zone === 'battlefield' && !o.phasedOut && g.isCreature(o)) for (const x of F.kwFamily(g, o, kw)) have.add(x);
      const mods = [...have].map(x => (kw === 'landwalk' ? { kw: x, until } : { kw: 'protection', prot: x, until }));
      for (const o of targets) for (const m of mods) (o.home || g).addMod(o, Object.assign({}, m));
      if (targets.length && mods.length) g.note(`    ${targets.length > 3 ? targets.length + ' permanents' : targets.map(o => o.def.name).join(', ')} gain${targets.length === 1 ? 's' : ''} ${mods.map(m => m.prot ? 'protection ' + m.prot : m.kw).join(', ')}${until === 'eot' ? ' until end of turn' : ''}`);
      return targets.length > 0 && mods.length > 0;
    }
    else mod = { kw, until };
    // the number of a granted annihilator / crew, or mobilize's X ('power'): read by Game#kwParams / crewOf / k7c attacks
    if (rd.n != null) mod.n = rd.n; else if (rd.mobilize != null) mod.n = rd.mobilize;
    // "until your next turn" ends when the player who made it starts their next turn (Game#untap), whoever controls it
    if (until === 'next_turn') mod.by = g;
    for (const o of targets) (o.home || g).addMod(o, Object.assign({}, mod));
    if (targets.length) g.note(`    ${targets.length > 3 ? targets.length + ' permanents' : targets.map(o => o.def.name).join(', ')} gain${targets.length === 1 ? 's' : ''} ${kw}${mod.prot ? ' ' + mod.prot : ''}${until === 'eot' ? ' until end of turn' : until === 'next_turn' ? ' until your next turn' : ''}`);
    return targets.length > 0;
  },
  put_counter(g, e, ctx) {
    // Every wording decision is read once by read/put_counter.js (e.rd); this reads the fields only.
    const rd = RD_PC.read(e, ctx.rec ? ctx.rec.a : null, ctx.src && ctx.src.def) || {};
    if (rd.unread) return skip(g, ctx, 'put_counter: ' + rd.unread);
    if (e.kwAct && e.kwAct.unread) return ctx.announcing ? false : skip(g, ctx, e.kwAct.name + ' not read: ' + e.kwAct.unread);   // K3: support X (read/keyword.js actions)
    const kind = rd.kind || '+1/+1';
    const by = { by: g };
    // Counter replacements and "enters with an additional counter" change other counter events (Game#putCounters).
    if (rd.form === 'modify' || rd.form === 'enters_extra') return false;
    // Keyword actions whose own code puts the counters (amass / earthbend in runList, incubate in create_token, speed in game.js).
    if (rd.form === 'keyword') return false;
    // Time counters on the card this ability just exiled ("exile it with three time counters on it", "put two time counters on
    // that card"; suspend, 702.62): a card in exile has counters too (122.1)
    // T6: and "exile … card from that player's graveyard and put a page counter on it" (Tasha, the Witch Queen: the data names
    // the card in exile): the card the exile just before it exiled (ctx.last only: a repeat's earlier rounds are not "it")
    const exIt = rd.form === 'put' && rd.kind && rd.kind !== 'time' && ((e.target && e.target.object && e.target.object.zone === 'exile') || rd.inExile);   // (T97: rd.inExile, Mari)
    if ((rd.kind === 'time' && (rd.form === 'put' || rd.form === 'with_return')) || exIt) {
      const cs = [...new Set([].concat(ctx.last || [], exIt ? [] : ctx.exiled || []))].filter(o => o && o.zone === 'exile');
      if (cs.length) {
        if (ctx.announcing) return false;
        const n = F.quantity(g, e.n, Object.assign(Object.create(ctx), { obj: cs[0] }), 1);
        if (n == null || !Number.isFinite(n)) return skip(g, ctx, 'counter amount: ' + ((e.n && e.n.formula) || e.text || ''));
        for (const o of cs) { o.counters = Object.assign({}, o.counters); o.counters[kind] = (o.counters[kind] || 0) + n; g.note(`    ${o.def.name} gets ${n} ${kind} counter${n === 1 ? '' : 's'} in exile`); }
        return n > 0;
      }
      if (exIt) return false;   // nothing exiled: no "it"
    }
    // A Class's "Level N" (716.2a), resolving: the Class becomes level N if it is still on the battlefield ("When this Class
    // becomes level N" triggers). A level is not a counter.
    if (rd.form === 'class_level' && ctx.src && ctx.src.def.subLc.includes('class')) {
      if (ctx.announcing) return false;
      const o = ctx.src, n = rd.level, h = o.home || g;
      if (o.zone !== 'battlefield' || (o.level || 1) >= n) return false;
      o.level = n; h.dirty(); h.note(`    ${o.def.name} becomes level ${n}`); h.emit('level_up', { obj: o, level: n });
      return true;
    }
    // "This creature enters with N counters on it" (614.1c), as it enters: added to the one entering event (Game#_entered).
    if (rd.form === 'enters_with') {
      if (ctx.announcing) return false;
      if (rd.ifCast && !(ctx.src && (rd.ifCast === 'hand' ? ctx.src.castFromHand : ctx.src.wasCast))) return false;   // T39: "if you cast it [from your hand]"
      const n = F.quantity(g, e.n, ctx, 1);
      const nn = n == null && e.n && e.n.kind === 'x' && !e.n.formula ? 0 : n;      // X when it was not cast: 0 (107.3m)
      if (nn == null || !Number.isFinite(nn)) return skip(g, ctx, 'counter amount: ' + ((e.n && e.n.formula) || e.text || ''));
      const k = rd.choiceKinds && rd.choiceKinds.length ? (g.pilot.chooseCounterKind ? g.pilot.chooseCounterKind(g, ctx.src, rd.choiceKinds) : rd.choiceKinds[0]) : kind;
      if (ctx.entering) { if (nn > 0) ctx.entering[k] = (ctx.entering[k] || 0) + nn; return nn > 0; }
      if (ctx.src && ctx.src.zone === 'battlefield' && nn > 0) { (ctx.src.home || g).addCounter(ctx.src, k, nn, by); return true; }
      return false;
    }
    if (rd.form === 'move') {
      if (ctx.announcing || !ctx.moveCounters) return false;
      for (const [o, k] of ctx.moveCounters) if (o.zone === 'battlefield') { (o.home || g).addCounter(o, kind, k, by); g.note(`    moves ${k} ${kind} counter${k > 1 ? 's' : ''} onto ${o.def.name}`); }
      const did = ctx.moveCounters.length > 0; ctx.moveCounters = null; g.sba();
      return did;
    }
    // "Each player puts a vow counter on a creature they control and sacrifices the rest" (Promise of Loyalty):
    // each player's own pilot (or the person) picks the one it keeps; ctx.vowed is what the next clauses read.
    if (rd.form === 'chosen_puts') {   // T19 (read/put_counter.js): a chosen player puts them on a creature they control
      if (ctx.announcing) return false;
      const s = chosenSeat(g, ctx, false, `puts ${kind} counters on a creature they control`), h = s === g ? g : s && s.game;
      if (!h || h.eliminated) return false;
      const n = F.quantity(g, e.n, ctx, 1) || 0, cs = h.bf.filter(o => h.isCreature(o) && !o.phasedOut);
      const o = cs.length ? (h.pilot.chooseCounterHome ? h.pilot.chooseCounterHome(h, cs, n, kind, ctx.src) : cs[0]) : null;
      if (!o || n <= 0) { g.note(`    ${h.name} has no creature for the counters`); return false; }
      h.addCounter(o, kind, n, { by: h }); g.note(`    ${h.name} puts ${n} ${kind} counter${n === 1 ? '' : 's'} on ${o.def.name}`);
      if (g.table) g.table.crossDirty = true;
      return true;
    }
    if (rd.form === 'vow' && g.table) {
      if (ctx.announcing) return false;
      ctx.vowed = [];
      for (const h of [g].concat(g.livingOpps().map(p => p.game)).filter(Boolean)) {
        const cs = h.bf.filter(o => h.isCreature(o));
        if (!cs.length) continue;
        // T184 (rd.may, Agitator Ant): each player chooses whether to, as it resolves (608.2d)
        if (rd.may && h.pilot.chooseMay && h.pilot.chooseMay(h, ctx, 'put ' + (F.quantity(g, e.n, ctx, 1) || 1) + ' ' + kind + ' counter(s) on a creature you control') === false) { g.note(`    ${h.name} does not put counters`); continue; }
        const keep = rd.may ? ((h.pilot.chooseCreatures(h, cs, 1, 'counter', ctx) || []).find(o => cs.includes(o)) || cs[0]) : h.pilot.chooseKeep ? h.pilot.chooseKeep(h, cs, ctx.src) : cs[0];
        if (!keep) continue;
        h.addCounter(keep, kind, F.quantity(g, e.n, ctx, 1) || 1, { by: h }); ctx.vowed.push(keep);
        g.note(`    ${h.name} puts a ${kind} counter on ${keep.def.name}`);
      }
      g.table.crossDirty = true;
      if (rd.may) ctx.last = ctx.vowed.slice();   // T184: "goad each creature that had counters put on it this way" (read/goad.js 'it')
      return ctx.vowed.length > 0;
    }
    // "Double the number of +1/+1 counters on each creature you control" / "…of each kind of counter on target creature":
    // that many more are put (701.10f? no: 122 — putting counters, so counter replacements apply).
    if (rd.form === 'double') {
      if (ctx.announcing && rd.players) return false;
      if (rd.players === 'you') {          // "Double the number of each kind of counter you have" (Aetheric Amplifier)
        if (ctx.announcing) return false;
        const pc = Object.assign({}, g.you.pcounters || {}, g.you.poison ? { poison: g.you.poison } : {});
        let any = false; for (const [k, v] of Object.entries(pc)) if (v > 0) any = g.givePlayerCounter(k, v, by) > 0 || any;
        return any;
      }
      const each = rd.dblKinds === 'each';
      const total = o => Object.entries(o.counters || {}).reduce((a, [k, v]) => a + (each || k === rd.dblKinds ? v : 0), 0);
      const f = rd.tgt || (e.target && e.target.object && (e.target.object.types || e.target.object.sub || e.target.object.or_self) ? e.target.object : null) || { types: ['creature'] };   // (P55c: or_self, The Millennium Calendar)
      let ts;
      const fm = Object.assign({}, f, { controller: null, all: false, up_to: null });
      if (rd.thisWay) { if (ctx.announcing) return false; ts = (ctx.counterPut || []).filter(o => o && o.zone === 'battlefield' && total(o) > 0); }   // T20: "each creature that had a +1/+1 counter put on it this way"
      else if (f.all) { if (ctx.announcing) return false; ts = g.bf.filter(o => total(o) > 0 && F.matches(g, fm, o, ctx.src)); }
      else if (f.or_self && !f.types) { if (ctx.announcing) return false; ts = ctx.src && ctx.src.zone === 'battlefield' ? [ctx.src] : []; }
      else {
        // target(s), chosen as it goes on the stack: how many is the card's number, or as many as were paid for (strive)
        const n = (e.target && e.target.n_targets) || (ctx.src && ctx.src.striveTargets) || 1;
        ts = chosen(g, e, ctx, () => {
          const cands = g.bf.concat(g.foreignBf()).filter(o => (f.controller !== 'you' || !g.isForeign(o)) && (f.controller !== 'opp' || g.isForeign(o)) && F.matches(o.home || g, fm, o, ctx.src) && legalTarget(g, o, ctx));
          if (g.isHuman) return cands.length > 1 ? g.pilot.chooseOwnTargets(g, cands, Math.min(n, cands.length), { op: 'put_counter', src: ctx.src }) : cands;
          return cands.filter(o => !g.isForeign(o) && total(o) > 0).sort((a, b) => total(b) - total(a)).slice(0, n);
        });
        if (ctx.announcing) return false;
      }
      for (const o of ts) { const b = {}; for (const [k, v] of Object.entries(o.counters || {})) if (v > 0 && (each || k === rd.dblKinds)) b[k] = v; (o.home || g).putCounters(o, b, by); }
      if (ts.length) { g.note(`    double the counters on ${ts.length > 3 ? ts.length + ' permanents' : ts.map(o => o.def.name).join(', ')}`); g.sba(); }
      return ts.length > 0;
    }
    // "Put its / those / <name>'s counters on …" (122.8): each kind the permanent had (last known, as it left), that many,
    // in one counter event (Broodguard Elite, The Ozolith, Scolding Administrator, Zack Fair).
    if (rd.form === 'those_counters') {
      const from = rd.from === 'self' ? ctx.src : (ctx.evt && ctx.evt.obj) || ctx.src;
      const ts = counterOnto(g, e, ctx, rd, null).filter(o => o !== from);
      if (ctx.announcing) return false;
      const had = from && (from.zone === 'battlefield' ? from.counters : from.lastCounters), b = {};
      for (const [k, v] of Object.entries(had || {})) if (v > 0 && (!rd.onlyKind || k === rd.onlyKind)) b[k] = v;
      if (!Object.keys(b).length) return false;
      for (const o of ts) (o.home || g).putCounters(o, b, by);
      return ts.length > 0;
    }
    // "Move N counters from A onto B" (Nesting Grounds, Fate Transfer, The Ozolith, Slippery Bogbonder): the counters the
    // first half took (ctx.moved, moveFrom) are put on in one event, so counter replacements apply to them.
    if (rd.form === 'move_to') {
      if (rd.from === 'self' || rd.from === 'among') {
        const ts = counterOnto(g, e, ctx, rd, null);
        if (ctx.announcing) return false;
        const to = ts.find(o => o.zone === 'battlefield');
        if (!to) return false;
        const froms = rd.from === 'self' ? [ctx.src].filter(o => o && o !== to && o.zone === 'battlefield')
          : g.bf.filter(o => o !== to && (!rd.among.types || rd.among.types.some(ty => ty === 'creature' ? g.isCreature(o) : o.def.types.has(ty))) && (!rd.among.other || o !== ctx.src));
        const moved = {};
        for (const o of froms) {
          const have = Object.entries(o.counters || {}).filter(([k, v]) => v > 0 && (!rd.kind || k === rd.kind));
          if (!have.length) continue;
          const total = have.reduce((a, [, v]) => a + v, 0);
          const plan = rd.amount === 'all' ? have : (g.pilot.chooseCountersToMove ? g.pilot.chooseCountersToMove(g, o, to, have, ctx.src) : have);
          for (const [k, m0] of plan || []) { const m = Math.min(m0, (o.counters || {})[k] || 0); if (m > 0) { o.counters[k] -= m; moved[k] = (moved[k] || 0) + m; } }
          (o.home || g).dirty(); void total;
        }
        if (!Object.keys(moved).length) return false;
        g.note(`    moves ${Object.entries(moved).map(([k, m]) => m + ' ' + k).join(', ')} counter${Object.values(moved).reduce((a, b) => a + b, 0) === 1 ? '' : 's'} onto ${to.def.name}`);
        (to.home || g).putCounters(to, moved, by); g.sba();
        return true;
      }
      const ts = counterOnto(g, e, ctx, rd, null);
      if (ctx.announcing) return false;
      const mv = ctx.moved; ctx.moved = null;
      if (!mv || !Object.keys(mv.bundle).length) return false;
      const to = ts.find(o => o.zone === 'battlefield' && o !== mv.from);
      if (!to) return false;
      g.note(`    moves ${Object.entries(mv.bundle).map(([k, m]) => m + ' ' + k).join(', ')} counter${Object.values(mv.bundle).reduce((a, b) => a + b, 0) === 1 ? '' : 's'} from ${mv.from.def.name} onto ${to.def.name}`);
      (to.home || g).putCounters(to, mv.bundle, by); g.sba();
      return true;
    }
    // "The same number of each kind of counter" (Denry Klin: his onto the creature that entered) / "the same number and
    // kind of counters" (Captain Marvel: the ones just put) / "one of each of those kinds" (Aragorn).
    if (rd.form === 'same_counters') {
      const ts = counterOnto(g, e, ctx, rd, null);
      if (ctx.announcing) return false;
      const ev = ctx.evt || {}, b = {};
      if (rd.from === 'self') { for (const [k, v] of Object.entries((ctx.src && ctx.src.counters) || {})) if (v > 0) b[k] = v; }
      else { const put = ev.bundle || (ev.kind ? { [ev.kind]: ev.amount || 1 } : {}); for (const [k, v] of Object.entries(put)) if (v > 0) b[k] = rd.from === 'evt_kinds' ? 1 : v; }
      if (!Object.keys(b).length) return false;
      const got = ts.filter(o => o.zone === 'battlefield' && !(rd.from === 'self' && o === ctx.src));
      for (const o of got) (o.home || g).putCounters(o, b, by);
      return got.length > 0;
    }
    // "Another counter of that kind" — a kind already there (Dathon, Maulfist Revolutionary, Animation Module, Quarry Hauler,
    // Clockspinning, Aven Courier, Contractual Safeguard, Exotic Pets).
    if (rd.form === 'another_kind') return anotherKind(g, e, ctx, rd, by);
    // T39: "with one fewer <kind> counter on it" (read/put_counter.js fewer): the return before this put them on as it entered
    // (withCountersOf); with no return, there is nothing to put them on
    if (rd.fewer) { if (ctx.announcing) return false; const ew = ctx.enteredWith && ctx.enteredWith.e === e ? ctx.enteredWith : null; if (ew) ctx.enteredWith = null; return !!ew && ew.objs.some(o => o.zone === 'battlefield' && ((o.counters || {})[ew.kind] || 0) > 0); }
    let n = F.quantity(g, e.n, ctx, 1);
    if (n == null && e.n && e.n.kind === 'x' && !e.n.formula) n = 0;       // X when it was not cast: 0 (107.3m)
    if (n == null || !Number.isFinite(n)) return skip(g, ctx, 'counter amount: ' + ((e.n && e.n.formula) || e.text || ''));
    // Blight N: that player puts N -1/-1 counters on a creature they control ("each opponent blights 1", High Perfect Morcant).
    if (rd.form === 'blight') {
      if (ctx.announcing) return false;
      // K7: 'target' — "Target opponent blights N" (Champion of the Weird): the chosen opponent only
      const games = rd.players === 'you' ? [g] : rd.players === 'each_player' ? [g].concat(g.livingOpps().map(p => p.game)) : oppsFor(g, side(e, ctx, rd.players === 'target' ? 'opp1' : 'opps')).map(p => p.game);
      let any = false;
      for (const h of games) {
        if (!h) continue;
        const cs = h.bf.filter(o => h.isCreature(o));
        // the blighting player chooses one of their creatures (not a target; the person is asked: human.js chooseBlight)
        const pick = cs.length ? (h.pilot.chooseBlight ? h.pilot.chooseBlight(h, cs, n) : h.pilot.chooseSacrifice(h, cs, 1))[0] : null;
        if (pick) { h.addCounter(pick, '-1/-1', n, { by: h }); h.note(`    ${pick.def.name} gets ${n} -1/-1 counter${n > 1 ? 's' : ''} (blight)`); h.sba(); any = true; }
      }
      return any;
    }
    // Counters a player gets (energy, experience, poison, rad, ticket): on the player (Game#givePlayerCounter), whoever it is.
    if (rd.form === 'player') {
      if (ctx.announcing) return false;
      // T19: the damage source's controller (read/put_counter.js 'source_ctl'): that seat, whoever it is
      if (rd.players === 'source_ctl') {
        const sc = ctx.evt && ctx.evt.sourceCtl;
        if (!sc || !sc.givePlayerCounter) return skip(g, ctx, 'no damage source controller for: ' + (e.text || (ctx.rec && ctx.rec.a && ctx.rec.a.text) || ''));
        return !sc.eliminated && sc.givePlayerCounter(kind, n, by) > 0;
      }
      const dflt = rd.players === 'each_opponent' ? 'opps' : rd.players === 'each_player' ? 'all' : rd.players === 'you' ? 'you' : 'opp1';
      const s = rd.players === 'you' && !(e.target && e.target.who && e.target.who !== 'you') ? 'you' : side(e, ctx, dflt);
      let any = false;
      if (s === 'you' || s === 'all') any = g.givePlayerCounter(kind, n, by) > 0 || any;
      if (s !== 'you') for (const o of oppsFor(g, s)) {
        if (o.game) any = o.game.givePlayerCounter(kind, n, by) > 0 || any;
        else if (kind === 'poison') { o.poison += n; g.checkOpp(o); any = true; }
      }
      return any;
    }
    const isPT = /^[+-]\d+\/[+-]\d+$/.test(kind);
    // "…return it to the battlefield … with a +1/+1 counter on it" (Planar Incision): put on as the permanent entered (the
    // return before this, which read this effect: ctx.enteredWith).
    if (ctx.enteredWith && ctx.enteredWith.e === e) { if (ctx.announcing) return false; const ew = ctx.enteredWith; ctx.enteredWith = null; return ew.objs.some(o => o.zone === 'battlefield' && ((o.counters || {})[ew.kind] || 0) > 0); }
    // A blink's own counter: "If it's a Spirit, put a +1/+1 counter on it" (Essence Flux): the permanent that came back,
    // whoever controls it now.
    if (rd.anaphor === 'blinked' && ctx.blinked && !(e.target && e.target.object)) {
      if (ctx.announcing) return false;
      const back = ctx.blinked.filter(o => o.zone === 'battlefield');
      for (const o of back) { (o.home || g).addCounter(o, kind, n, by); g.note(`    ${n > 1 ? n + ' ' : 'a '}${kind} counter${n > 1 ? 's' : ''} on ${o.def.name}`); }
      return back.length > 0;
    }
    // T22: "Return target creature card … to the battlefield. Put a flying counter on it." (read/put_counter.js anaphor 'returned'):
    // the card the return put onto the battlefield (ctx.last); none came back: nothing
    if (rd.anaphor === 'returned') {
      if (ctx.announcing) return false;
      const back = [].concat(ctx.last || []).filter(o => o && o.def && o.zone === 'battlefield');
      for (const o of back) { (o.home || g).addCounter(o, kind, n, by); g.note(`    ${n !== 1 ? n + ' ' : 'a '}${kind} counter${n !== 1 ? 's' : ''} on ${o.def.name}`); }
      return back.length > 0 && n > 0;
    }
    // "Create a 0/0 … token and put X +1/+1 counters on it" (read/put_counter.js anaphor 'made'): the tokens just made (ctx.last).
    if (rd.anaphor === 'made') {
      if (ctx.announcing) return false;
      const made = [].concat(ctx.last || []).filter(o => o && o.isToken && o.zone === 'battlefield');
      for (const o of made) { (o.home || g).addCounter(o, kind, n, by); g.note(`    ${n !== 1 ? n + ' ' : 'a '}${kind} counter${n !== 1 ? 's' : ''} on ${o.def.name}`); }
      return made.length > 0 && n > 0;
    }
    // T79: "… target creature … and put a stun counter on it" (read/put_counter.js anaphor 'prev'): the target the effect before
    // it chose (ctx.picked), still on the battlefield; never a target of its own
    if (rd.anaphor === 'prev' && rd.prevE) {
      if (ctx.announcing) return false;
      const objs = [].concat((ctx.picked && ctx.picked.get(rd.prevE)) || []).filter(o => o && o.def && o.zone === 'battlefield');
      for (const o of objs) (o.home || g).addCounter(o, kind, n, by);
      if (objs.length) { g.note(`    ${n !== 1 ? n + ' ' : 'a '}${kind} counter${n !== 1 ? 's' : ''} on ${objs.map(o => o.def.name).join(', ')}`); if (isPT) g.sba(); }
      return objs.length > 0 && n > 0;
    }
    if (rd.form === 'with_return' && !(e.target && e.target.object) && !(ctx.last && ctx.last.length)) return false;
    // +1/+1 counters go on creatures unless the card names another kind of permanent ("noncreature land you control", Nissa, Who Shakes the World)
    const tyF = e.target && e.target.object && e.target.object.types, crOnly = isPT && !(tyF && tyF.length && !tyF.includes('creature') && !tyF.includes('permanent'));
    const targets = wideCounterTargets(g, e, ctx, kind, crOnly) || ownTargets(g, e, ctx, { creatures: crOnly, selfAny: true, anyController: true });   // counters on "this permanent" whatever it is now (a bestowed Aura: Nyxborn Hydra, Glyph Elemental)
    if (ctx.announcing) return false;
    // "Distribute N counters among one, two, or three targets" (601.2d): N in all, at least one on each, divided as the
    // controller chose (pilot.chooseDistribution; the person is asked). Each permanent's own controller's rules apply.
    const kinds = rd.kinds && rd.kinds.length ? rd.kinds : [kind];
    if (rd.distribute && targets.length > 0) {
      const split = distribution(g, targets, n, ctx);
      targets.forEach((o, i) => { if (split[i] > 0) (o.home || g).addCounter(o, kind, split[i], by); });
    } else for (const o of targets) { const b = {}; for (const k of kinds) b[k] = n; (o.home || g).putCounters(o, b, by); }
    if (isPT) g.sba();
    return targets.length > 0;
  },
  /**
   * Modular (702.43a), the dies half: "you may put a +1/+1 counter on target artifact creature for each +1/+1 counter on
   * this permanent" (its counters as it left, last known). The target is chosen as the trigger goes on the stack: the
   * person is offered every legal artifact creature, the AI its own; "you may" is asked on resolution (runList: read/optional.js),
   * and the AI declines when only an opponent's creature could be targeted.
   */
  /** Mentor (702.134a): the target is chosen on the stack and checked again on resolution (still attacking, lesser power). */
  backup(g, e, ctx) { return require('./k7c').backupOp(g, e, ctx, chosen, legalTarget); },   // K7c (702.165)
  partner_with(g, e, ctx) { return require('./k7c').partnerOp(g, e, ctx); },                  // K7c (702.124j)
  mentor(g, e, ctx) {
    const src = ctx.src;
    const picks = chosen(g, e, ctx, () => { const c = mentorTargets(g, src); return c.length ? g.pilot.chooseCreatures(g, c, 1, 'counters', ctx) : []; });
    if (ctx.announcing) return false;
    const o = picks.find(x => mentorTargets(g, src).includes(x));
    if (!o) return false;
    (o.home || g).addCounter(o, '+1/+1', 1);
    g.note(`    mentor: a +1/+1 counter on ${o.def.name}`);
    return true;
  },
  modular(g, e, ctx) {
    const src = ctx.src;
    const picks = chosen(g, e, ctx, () => {
      const all = g.bf.concat(g.foreignBf()).filter(o => o !== src && modularTarget(g, o));
      if (!all.length) return [];
      if (g.isHuman) return g.pilot.chooseCreatures(g, all, 1, 'counters', ctx);
      const own = all.filter(o => !g.isForeign(o));
      return own.length ? g.pilot.chooseCreatures(g, own, 1, 'counters', ctx) : all.slice(0, 1);
    });
    if (ctx.announcing) return false;
    const o = picks.find(x => modularTarget(g, x));
    if (!o) return false;
    if (!g.isHuman && g.isForeign(o)) { g.note(`    ${src ? src.def.name : 'modular'}: the counters are not moved`); return false; }
    const n = ((src && src.lastCounters) || {})['+1/+1'] || 0;
    if (!(n > 0)) return false;
    (o.home || g).addCounter(o, '+1/+1', n, { by: g, modular: true });
    g.note(`    ${n} +1/+1 counter${n > 1 ? 's' : ''} on ${g.isForeign(o) ? o.home.name + "'s " : ''}${o.def.name} (modular)`);
    (o.home || g).sba();
    return true;
  },
  /**
   * remove_counter (P26): read/remove_counter.js has read the words into e.rd; this reads only those fields. rd.form 'kind'
   * takes counters of one kind from this permanent / the one the ability names / a target / each permanent of the data's
   * filter; 'any_kind' counters of any kinds (the ability's controller chooses which, at most rd.n in all, "up to": none
   * is allowed); 'player' a player's own counters (122.1: poison, energy …); 'energy' pays energy (107.14: a player pays
   * only what they have; "if you do" reads whether it was paid); 'move' / 'move_any' are the first half of a move.
   */
  remove_counter(g, e, ctx) {
    const rd = e.rd || RRC.read(e, ctx.rec ? ctx.rec.a : { text: ctx.abilityText || srcLines(ctx, /\b(?:mills?|scr(?:y|ies)|surveils?|graveyard)\b/i) }, ctx.src && ctx.src.def);
    if (rd.unread) return ctx.announcing ? false : skip(g, ctx, 'remove counters: ' + rd.unread);
    if (rd.form === 'by') return false;
    if (rd.form === 'move') return moveFrom(g, e, ctx);         // the first half of a move (read/put_counter.js marks it): put_counter's
    const kind = rd.kind || e.counter_kind || '+1/+1';
    if (rd.form === 'energy') {
      if (ctx.announcing) return false;
      const pc = g.you.pcounters = g.you.pcounters || {}, have = pc.energy || 0, n = rd.n;
      if (have < n) { g.note(`    can't pay ${n} energy (has ${have})`); return false; }
      if (g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, 'you may pay ' + n + ' energy')) return false;
      pc.energy = have - n; g.note(`    pays ${n} energy`); g.dirty();
      return true;
    }
    // T97: "remove a hit counter from a card that player owns in exile" (Mari): that player = the event's player (combat damage)
    if (rd.form === 'exile_card') {
      if (ctx.announcing) return false;
      const ep = ctx.evt && (ctx.evt.opp || ctx.evt.player), h = rd.owner === 'that' && ep ? (ep.you ? ep : ep.game || null) : null;
      if (!h) return skip(g, ctx, 'remove counters: no player for "that player": ' + (e.text || ''));
      const cands = h.you.exile.filter(o => ((o.counters || {})[kind] || 0) > 0);
      if (!cands.length) { g.note(`    no card ${h.name} owns in exile has a ${kind} counter`); return false; }
      if (rd.may && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, `remove a ${kind} counter from a card ${h.name} owns in exile`)) return false;
      const o = cands.length === 1 ? cands[0] : ((g.pilot.chooseCards(g, cands, 1, 'remove_counter', `${ctx.src ? ctx.src.def.name + ': ' : ''}remove a ${kind} counter from which card?`) || []).find(x => cands.includes(x)) || cands[0]);
      o.counters = Object.assign({}, o.counters); o.counters[kind] -= 1; g.note(`    removes a ${kind} counter from ${o.def.name} in exile`); g.dirty();
      return true;
    }
    if (rd.form === 'player') {
      if (ctx.announcing) return false;
      const T = g.table, games = T ? T.games.filter(h => !h.eliminated) : [g];
      const tp = ctx.tpNow;
      const hs = rd.who === 'each_opponent' ? games.filter(h => h !== g) : tp ? [tp.self ? g : tp.opp && (tp.opp.game || null)].filter(Boolean) : [((g.targetOpp && g.targetOpp()) || {}).game].filter(Boolean);
      let did = false;
      for (const h of hs) { const pc = h.you.pcounters || {}; for (const k of Object.keys(pc)) if ((!rd.kind || rd.kind === k) && pc[k] > 0) { pc[k] = 0; did = true; } if (h.you.poison > 0 && (!rd.kind || rd.kind === 'poison')) { h.you.poison = 0; did = true; } h.dirty(); g.note(`    ${h.name} loses all ${rd.kind ? rd.kind + ' ' : ''}counters`); }
      return did;
    }
    // "Move any number of +1/+1 counters from this creature onto other creatures" (Forgotten Ancient): how many and where
    // is the pilot's (or the person's) call; the put_counter after this reads ctx.moveCounters.
    if (rd.form === 'move_any') {
      if (ctx.announcing) return false;
      ctx.moveCounters = [];                                     // read below even when nothing moves
      const src = ctx.src, have = (src && src.zone === 'battlefield' && (src.counters || {})[kind]) || 0;
      const cands = g.bf.filter(o => o !== src && g.isCreature(o));
      if (!have || !cands.length) return false;
      const plan = (g.pilot.chooseMoveCounters ? g.pilot.chooseMoveCounters(g, src, kind, have, cands) : []).filter(([o, k]) => cands.includes(o) && k > 0);
      let total = 0; for (const [, k] of plan) total += k;
      if (!total || total > have) { g.note(`    ${src.def.name} keeps its counters`); return false; }
      g.addCounter(src, kind, -total);
      ctx.moveCounters = plan;
      return true;
    }
    const amount = () => (rd.n === 'all' ? Infinity : rd.n === 'x' ? F.quantity(g, { kind: 'x' }, ctx, 0) : rd.n === 'that' ? F.quantity(g, e.n, ctx, 1) : rd.n);
    // which permanents
    let objs;
    if (rd.from === 'target') {
      const tf = e.target && e.target.object;
      const picks = chosen(g, e, ctx, () => {
        const f = Object.assign({}, tf || {}, { controller: (tf && tf.controller) || null, up_to: null, text: null });
        const cands = g.bf.concat(g.foreignBf()).filter(o => (!tf || tf.controller !== 'opp' || g.isForeign(o)) && (!tf || tf.controller !== 'you' || !g.isForeign(o)) && F.matches(o.home || g, Object.assign({}, f, { controller: null }), o, ctx.src) && legalTarget(g, o, ctx));
        if (!cands.length) return [];
        if (rd.form === 'kind') { const best = cands.filter(o => ((o.counters || {})[kind] || 0) > 0); const pool = best.length ? best : cands; const pick = kind === '-1/-1' || kind === 'stun' ? (pool.find(o => !g.isForeign(o)) || pool[0]) : (pool.find(o => g.isForeign(o)) || pool[0]); const ch = g.pilot.chooseCounterRemoval ? g.pilot.chooseCounterRemoval(g, pool, ctx.src) : pick; return [cands.includes(ch) ? ch : pick]; }
        const pick = g.pilot.chooseCounterRemoval ? g.pilot.chooseCounterRemoval(g, cands, ctx.src) : cands[0];
        return pick && cands.includes(pick) ? [pick] : [cands[0]];
      });
      // "… target permanent or opponent" (rd.orOpp): an opponent instead, chosen as it goes on the stack (ctx.rcOpp)
      if (ctx.announcing) {
        if (rd.orOpp && ctx.rcOpp === undefined) {
          const opps = g.livingOpps().filter(p => { const h = p.game || p; return h.you && (Object.values(h.you.pcounters || {}).some(v => v > 0) || h.you.poison > 0); });
          const permBest = picks[0] && Object.values(picks[0].counters || {}).some(v => v > 0) && g.isForeign(picks[0]);
          const want = opps.length && (g.pilot.chooseMay ? g.pilot.chooseMay(g, ctx, 'you may remove all counters from an opponent instead of a permanent') : !permBest);
          ctx.rcOpp = want ? ((opps.length > 1 && g.pilot.chooseNamedOpp ? g.pilot.chooseNamedOpp(g, opps, cardName(ctx)) : opps[0]) || opps[0]) : null;
          if (ctx.rcOpp) { const pk = ctx.picked && ctx.picked.get(e); if (pk) pk.length = 0; g.note(`    targeting ${(ctx.rcOpp.game || ctx.rcOpp).name}`); }
        }
        return false;
      }
      if (rd.orOpp && ctx.rcOpp) {
        const h = ctx.rcOpp.game || ctx.rcOpp; if (h.eliminated) return false;
        const pc = h.you.pcounters || {}; let did = false;
        for (const k of Object.keys(pc)) if (pc[k] > 0) { pc[k] = 0; did = true; }
        if (h.you.poison > 0) { h.you.poison = 0; did = true; }
        h.dirty(); g.note(`    ${h.name} loses all counters`); return did;
      }
      objs = picks.slice(0, 1);
    } else {
      if (ctx.announcing) return false;
      if (rd.from === 'self') objs = ctx.src && ctx.src.zone === 'battlefield' ? [ctx.src] : (ctx.src && rd.kind === 'time' && ctx.src.zone === 'exile' ? [ctx.src] : []);
      else if (rd.from === 'each') { const tf = (e.target && e.target.object) || {}; const T = g.table; const all = T ? T.games.filter(h => !h.eliminated).flatMap(h => h.bf) : g.bf; objs = all.filter(o => (tf.controller !== 'you' || (o.home || g) === g) && F.matches(o.home || g, Object.assign({}, tf, { controller: null, all: null, types: tf.types && tf.types.length ? tf.types : null }), o, ctx.src)); }
      else objs = ownTargets(g, e, ctx, { creatures: false });
    }
    const n = amount();
    if (n == null) return skip(g, ctx, 'counters to remove: ' + ((e.n && e.n.formula) || e.text || ''));
    // T41: "you may remove those counters" read by read/remove_counter.js (rd.may) where runList's optional reading did not ask
    // (Primal Amulet's branch): asked here, once, only when there is a counter to remove
    if (rd.may && ctx.mayAsked !== e && !OPT.askedByRun(OPT.of(e, ctx.rec && ctx.rec.a, ctx.src && ctx.src.def)) && objs.some(o => rd.form === 'kind' ? ((o.counters || {})[kind] || 0) > 0 : Object.values(o.counters || {}).some(k => k > 0))) {
      const words = 'remove ' + (rd.form === 'kind' ? kind + ' ' : '') + 'counters' + (ctx.src ? ' from ' + ctx.src.def.name : '');
      if (g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, 'you may ' + words)) { g.note(`    ${g.name} declines: ${words}`); return false; }
    }
    let did = false;
    ctx.removedCounters = 0;                                     // P35: what was really removed ("for each counter removed this way")
    for (const o of objs) {
      const h = o.home || g;
      if (rd.form === 'kind') {
        const have = (o.counters || {})[kind] || 0; const m = Math.min(n, have);
        if (m > 0) { h.addCounter(o, kind, -m); did = true; ctx.removedCounters += m; g.note(`    removes ${m} ${kind} counter${m > 1 ? 's' : ''} from ${o.def.name}`); }
        continue;
      }
      // any kinds: every one for "all"; otherwise the controller of the ability chooses (pilot.chooseCountersToRemove)
      const have = Object.entries(o.counters || {}).filter(([, k]) => k > 0);
      if (!have.length) continue;
      const plan = n === Infinity ? have.map(([k, c]) => [k, c]) : g.pilot.chooseCountersToRemove ? g.pilot.chooseCountersToRemove(g, o, n, !!rd.upTo, ctx.src) : null;
      let left = n; const done = [];
      for (const [k, c] of plan || []) { const m = Math.min(c, left, (o.counters || {})[k] || 0); if (m > 0) { done.push([k, m]); left -= m; } }
      if (!rd.upTo) for (const [k] of have) { const m = Math.min(left, ((o.counters || {})[k] || 0) - ((done.find(d => d[0] === k) || [0, 0])[1])); if (m > 0) { const d = done.find(x => x[0] === k); if (d) d[1] += m; else done.push([k, m]); left -= m; } }
      for (const [k, m] of done) { h.addCounter(o, k, -m); ctx.removedCounters += m; }
      g.note(`    removes ${done.length ? done.map(([k, m]) => m + ' ' + k).join(', ') + ' counter' + (done.reduce((a, d) => a + d[1], 0) === 1 ? '' : 's') : 'no counters'} from ${o.def.name}`);
      if (done.length) did = true;
    }
    return did;
  },
  /**
   * proliferate (701.34; P26b): read/proliferate.js has read how many times into e.rd. Each time, the player chooses any
   * number of permanents and/or players that have a counter (anyone's: pilot.chooseProliferate, the person is asked), and
   * each chosen one gets one more counter of each kind it already has, through the usual counter replacements.
   */
  proliferate(g, e, ctx) {
    const rd = (e && e.rd) || RPR.read(e, (ctx && ctx.rec && ctx.rec.a) || { text: (ctx && ctx.abilityText) || '' }, ctx && ctx.src && ctx.src.def) || {};
    if (rd.unread) return ctx && ctx.announcing ? false : skip(g, ctx || {}, 'proliferate: ' + rd.unread);
    const has = c => Object.entries(c || {}).filter(([, v]) => v > 0).map(([k]) => k);
    // one target permanent or player, chosen as it goes on the stack (Powerful Broker, Skyship Plunderer): one more of each kind
    if (rd.form === 'one') {
      const games = g.table ? g.table.games.filter(h => !h.eliminated) : [g];
      const pHas = h => has(h.you.pcounters).length > 0 || (h.you.poison || 0) > 0;
      const choose = () => {
        const perms = games.flatMap(h => h.bf.filter(o => (o.home || h) === h)).filter(o => o.zone === 'battlefield' && !o.phasedOut && has(o.counters).length && legalTarget(g, o, ctx));
        const seats = games.filter(pHas);
        const pick = g.pilot.chooseCounterBoost ? g.pilot.chooseCounterBoost(g, perms, seats, ctx.src) : null;
        (ctx.oneBoost = ctx.oneBoost || new Map()).set(e, pick && (perms.includes(pick) || seats.includes(pick)) ? pick : null);
      };
      if (ctx.announcing) { if (!(ctx.oneBoost && ctx.oneBoost.has(e))) { choose(); ctx.announced && ctx.announced.add(e); } return false; }
      if (!(ctx.oneBoost && ctx.oneBoost.has(e))) choose();             // (no announce pass reached it: chosen now, as chosen() does)
      const x = ctx.oneBoost.get(e);
      if (!x) { g.note('    no permanent or player with counters to choose'); return false; }
      if (x.you) {                                                     // a player (a Game)
        if (x.eliminated) return false;
        for (const k of has(x.you.pcounters)) x.givePlayerCounter(k, 1, { by: g });
        if ((x.you.poison || 0) > 0 && !has(x.you.pcounters).includes('poison')) x.givePlayerCounter('poison', 1, { by: g });
        g.note(`    ${x.name}: another counter of each kind`);
        return true;
      }
      if (x.zone !== 'battlefield' || !legalTarget(g, x, ctx)) { g.note(`    ${x.def.name} is no longer a legal target`); return false; }
      for (const k of has(x.counters)) (x.home || g).addCounter(x, k, 1, { by: g });
      g.note(`    ${x.def.name}: another counter of each kind`);
      return true;
    }
    // time travel (701.55a): each suspended card you own and each permanent you control with a time counter: add one, remove one,
    // or leave it (pilot.chooseTimeTravel: 'add' | 'remove' | null). The last counter off a suspended card casts it (702.62a).
    if (rd.form === 'time_travel') {
      if (ctx.announcing) return false;
      const items = g.you.exile.filter(o => g.suspendedNow(o)).concat(g.bf.filter(o => (o.home || g) === g && o.zone === 'battlefield' && (o.counters || {}).time > 0));
      let any = false;
      for (const o of items) {
        const c = g.pilot.chooseTimeTravel ? g.pilot.chooseTimeTravel(g, o, ctx.src) : null;
        if (c === 'add') { if (o.zone === 'exile') o.counters.time++; else g.addCounter(o, 'time', 1, { by: g }); g.note(`    ${o.def.name}: a time counter is added`); any = true; }
        else if (c === 'remove') {
          if (o.zone === 'exile') { o.counters.time--; g.note(`    ${o.def.name}: a time counter is removed (${o.counters.time} left)`); if (o.counters.time === 0) g.queueDelayed(o, `${o.def.name} (suspend): the last time counter is removed`, { run: () => g.suspendCast(o) }); }
          else { g.addCounter(o, 'time', -1, { by: g }); g.note(`    ${o.def.name}: a time counter is removed`); }
          any = true;
        }
      }
      if (any) g.dirty();
      return any;
    }
    if (rd.form === 'by' || (ctx && ctx.announcing)) return false;
    const n0 = rd.n === 'data' ? F.quantity(g, e.n, ctx || {}, null) : rd.n;
    if (n0 == null || !Number.isFinite(n0)) return skip(g, ctx || {}, 'proliferate: how many times');
    const times = Math.min(8, n0 * g.rules().proliferateMult);
    for (let i = 0; i < times && !g.over; i++) {
      const games = g.table ? g.table.games.filter(h => !h.eliminated) : [g];
      const perms = games.flatMap(h => h.bf.filter(o => (o.home || h) === h)).filter(o => o.zone === 'battlefield' && !o.phasedOut && has(o.counters).length);
      const players = games.filter(h => has(h.you.pcounters).length || (h.you.poison || 0) > 0);
      const pick = g.pilot.chooseProliferate ? g.pilot.chooseProliferate(g, perms, players, ctx && ctx.src) : { perms: [], players: [] };
      const ps = (pick.perms || []).filter(o => perms.includes(o)), pl = (pick.players || []).filter(h => players.includes(h));
      for (const o of ps) for (const k of has(o.counters)) (o.home || g).addCounter(o, k, 1, { by: g });
      if (ctx) for (const o of ps) (ctx.proliferated = ctx.proliferated || []).includes(o) || ctx.proliferated.push(o);   // T115: "had a counter put on them this way" (read/phase_out.js 'proliferated')
      for (const h of pl) { for (const k of has(h.you.pcounters)) h.givePlayerCounter(k, 1, { by: g }); if ((h.you.poison || 0) > 0) h.givePlayerCounter('poison', 1, { by: g }); }
      // the goldfish opponents' poison (no table): the AI gives each poisoned opponent one more
      if (!g.table) for (const o of g.livingOpps()) if (o.poison > 0) { o.poison++; g.checkOpp(o); }
      if (ps.length || pl.length) g.note(`    proliferates: ${ps.map(o => o.def.name).concat(pl.map(h => h.name)).join(', ')}`);
      g.emit('proliferated');
    }
    return true;
  },
  add_mana(g, e, ctx) {
    const n = RM.kindOf(e, ctx && ctx.ability && ctx.ability.text) === 'each_among' ? 1 : F.quantity(g, e.n, ctx, RM.count(e, ctx && ctx.ability && ctx.ability.text));
    if (n == null || !Number.isFinite(n)) return skip(g, ctx, 'mana amount: ' + ((e.n && e.n.formula) || e.text || ''));
    // A runaway doubling (landfall mana feeding more landfall) can ask for millions; no game needs more than this.
    const units = g.manaUnits(ctx && ctx.src, e, Math.min(n, 500), ctx && ctx.ability && ctx.ability.text);
    if (!units) return skip(g, ctx, 'mana type: ' + ((e.rd && e.rd.unread) || e.mana));
    // "Add three mana of any one color" as a spell or trigger resolves: one colour for all of it, chosen now (106.1b: the
    // player chooses as the effect resolves). The AI takes the colour its hand asks for most (pilot.chooseColor).
    // "Choose a color. Add … of that color" (Nykthos): the colour the choose op before it named (ctx.chosenColor).
    if (e.rd && e.rd.colours === 'choose' && ctx && ctx.chosenColor) for (let i = 0; i < units.length; i++) units[i] = ctx.chosenColor;
    if (units.length > 1 && RM.oneColour(e, ctx && ctx.ability && ctx.ability.text) && units.every(u => u === units[0]) && units[0].length > 1) {
      const opts = units[0];
      let c = g.pilot.chooseManaColour ? g.pilot.chooseManaColour(g, ctx.src, opts, units.length) : null;
      if (!c || !opts.includes(c)) c = opts[0];
      for (let i = 0; i < units.length; i++) units[i] = c;
      g.note(`    ${units.length} mana of one colour: {${c}}`);
    }
    // T122: the mana keeps its spending restriction ("Spend this mana only to cast spells", Klauth; "This mana can't be spent to
    // cast nonartifact spells", Karn, Legacy Reforged) and whether a snow permanent made it (107.4h) in the pool (mana.js tagUnit)
    { const rec = poolRec(g, e, ctx); if (rec) for (let i = 0; i < units.length; i++) units[i] = tagUnit(units[i], rec); if (rec && rec.only && ctx) ctx.manaOnly = true; }
    for (const u of units) g.you.pool.push(u);
    // T115: "if you haven't added mana with this ability this turn" (Carpet of Flowers; filter.js 'ability_mana_none'): which
    // ability of this object added mana, on which turn
    { const at = ctx && (ctx.abilityText || (ctx.ability && ctx.ability.text)); if (units.length && ctx && ctx.src && at) (ctx.src.manaAddedBy = ctx.src.manaAddedBy || {})[at] = g.table ? g.table.turnId() : g.turnKey; }
    // "Until end of turn, you don't lose this mana as steps and phases end": these units stay (Game#emptyPool).
    const am = ctx && ctx.ability ? RM.ability(ctx.ability) : null;
    if ((e.rd && e.rd.lasts === 'turn') || (am && am.lasts === 'turn')) { g.you.keepUnits = (g.you.keepUnits || []).filter(k => k.key === g.turnKey).concat(units.map(u => ({ u, key: g.turnKey }))); if (ctx) ctx.manaKept = true; }
    g.dirty();
    return units.length > 0;
  },

  /**
   * search_library (P17): read/search_library.js has read the words into e.rd; this reads only those fields. A search (701.23)
   * is made by `searcher` in `whose` library: what may be found (rd.find; with a stated quality the searcher may find fewer,
   * even none, 701.23b; "a card" must be found while there is one, 701.23d), how many, where they go, revealed or not
   * (701.23e), shuffled only when the words say so (701.24b: the found cards going to the top are not in the shuffle).
   * "Can't search" (a lock) stops it; Aven Mindcensor makes an opponent's search one of the top N cards (701.23f: the rest of
   * the instruction, the shuffle and "searches" triggers still apply). Picks from cards just looked at are rd.form 'among'.
   */
  search_library(g, e, ctx) {
    const rd = e.rd || RSL.read(e, ctx.rec ? ctx.rec.a : { text: ctx.abilityText || srcLines(ctx, /\b(?:mills?|scr(?:y|ies)|surveils?|graveyard)\b/i) }, ctx.src && ctx.src.def);
    if (rd.unread) return ctx.announcing ? false : skip(g, ctx, 'search: ' + rd.unread);
    if (rd.form === 'part') return !ctx.announcing && !!ctx.searchDid;     // read and done with the search sentence before it
    if (rd.whose === 'aims' && ctx.announcing) { announceTargetPlayers(g, e, ctx, { count: { n: rd.tpN } }); return false; }
    // T138: "a card with the same name as target [nontoken] creature" (Pack Hunt, Mask of the Mimic, Bifurcate): the creature is
    // targeted as the spell is cast (any player's; the searcher prefers one whose name is in its library) and rechecked now
    if (rd.sameRef === 'target' && rd.form !== 'replace') {
      const [o] = chosen(g, e, ctx, () => {
        const cands = g.bf.concat(g.foreignBf()).filter(x => !x.phasedOut && (x.home || g).isCreature(x) && !(rd.find.sameNontoken && x.isToken) && legalTarget(g, x, ctx));
        if (!cands.length) return [];
        const inLib = x => g.you.library.some(c => (c.frontDef || c.def).name === (x.frontDef || x.def).name);
        const sorted = cands.filter(inLib).concat(cands.filter(x => !inLib(x)));
        return (g.pilot.chooseCreatures(g, sorted, 1, 'search_name', ctx) || []).filter(x => cands.includes(x)).slice(0, 1);
      });
      if (ctx.announcing) return false;
      if (!o || o.zone !== 'battlefield' || !(o.home || g).isCreature(o)) { g.note('    the target creature is gone: nothing to search for'); return false; }
      ctx.sameTarget = o;
    }
    if (rd.form === 'replace' || ctx.announcing) return false;
    // T101: a later "search … for up to three … instead of two" under a condition (read/search_library.js insteadOfN, Nissa's
    // Pilgrimage's spell mastery, another static line of the spell): with that condition true this search is replaced by it
    if (rd.replacedBy && F.condition(g, rd.replacedBy, ctx) === true) { g.note('    (searches for more instead)'); return false; }
    if (rd.form === 'by') return OPS.play_from_zone(g, Object.assign({}, e, { op: 'play_from_zone', zone_from: 'library', zone_to: 'battlefield', target: { who: 'you' } }), ctx);
    if (rd.form === 'shuffle') { if (rd.ifSearched && !ctx.searched) return false; g.shuffle(g.you.library); g.note('    shuffles the library'); g.dirty(); return true; }
    if (rd.form === 'among' || rd.form === 'that' || rd.form === 'rest') return pickLooked(g, e, rd, ctx);
    // "Reveal cards from the top … until you reveal a creature card. Put that card into your hand and the rest on the bottom in
    // a random order" (Ajani, Valiant Protector): the cards up to the first that fits are revealed; that one goes, the rest go under
    if (rd.form === 'until') {
      const uenv = {};
      if (rd.find && rd.find.shareSac) { uenv.sacTypes = sacTypesOf(g, ctx); if (!uenv.sacTypes) { g.skip(cardName(ctx), 'search: no sacrificed creature on record'); return false; } }
      const L = g.you.library, k = L.findIndex(o => RSL.fits(rd.find, defNow(g, o), uenv));
      const seen = k < 0 ? L.slice() : L.slice(0, k + 1), hit = k < 0 ? null : L[k];
      if (seen.length) g.revealed(seen, 'library');
      g.note(`    reveals ${seen.length} card${seen.length === 1 ? '' : 's'}${hit ? ': ' + hit.def.name : ' (none fits)'}`);
      if (hit) { g.move(hit, rd.to, rd.to === 'battlefield' ? { tapped: !!rd.tapped } : undefined); (ctx.last = ctx.last || []).push(hit); }
      const rest = seen.filter(o => o !== hit && L.includes(o));
      for (const o of rest) L.splice(L.indexOf(o), 1);
      L.push(...g.shuffle(rest.slice()) || rest);
      g.dirty();
      return !!hit;
    }
    const T = g.table, games = T ? T.games.filter(h => !h.eliminated) : [g];
    const apnap = list => { if (!T) return list; const a = T.games.indexOf(T.active); return list.slice().sort((x, y) => ((T.games.indexOf(x) - a + T.games.length) % T.games.length) - ((T.games.indexOf(y) - a + T.games.length) % T.games.length)); };
    // whose library
    let libs;
    if (rd.whose === 'you') libs = [g];
    else if (rd.whose === 'each') libs = apnap(games);
    else if (rd.whose === 'opps') libs = apnap(games.filter(h => h !== g));
    else if (rd.whose === 'aims') libs = apnap(((ctx.tpMulti && ctx.tpMulti.get(e)) || []).filter(p => playerLegal(g, p, ctx.src)).map(p => (p.self ? g : p.opp && !p.opp.dead ? p.opp.game : null)).filter(h => h && !h.eliminated));
    else if (rd.whose === 'aim') {
      const tp = ctx.tpNow, s = side(e, ctx, 'opp1');
      const h = tp ? (tp.self ? g : tp.opp && !tp.opp.dead && tp.opp.game) : s === 'you' ? g : (oppsFor(g, s)[0] || {}).game;
      libs = h && !h.eliminated ? [h] : [];
    } else if (rd.whose === 'controller') {
      const o = ctx.removed || (ctx.countered && ctx.countered.obj) || (ctx.last && ctx.last[0]) || (ctx.evt && ctx.evt.obj);
      // a card off the battlefield (exiled from a graveyard, a countered spell): its owner, the seat whose zone holds it
      const holder = o && !o.home && o.zone !== 'battlefield' && T ? T.games.find(h => ['graveyard', 'exile', 'hand', 'library'].some(z => (h.you[z] || []).includes(o))) : null;
      const h = ctx.thatController || holder || (o && (o.home || g)) || null;   // (no home: the object is on this player's own board)
      if (ctx.phantom || !h) return false;
      libs = h.eliminated ? [] : [h];
    } else if (rd.whose === 'that') {
      const h = ctx.thatController || (ctx.removed && ctx.removed.home) || (ctx.tpNow && (ctx.tpNow.self ? g : ctx.tpNow.opp && ctx.tpNow.opp.game)) || (ctx.evt && ctx.evt.opp && ctx.evt.opp.game) || (g.thatOpp && g.thatOpp.game)
        || (ctx.trigger && ctx.evt && ctx.evt.controller !== 'opp' ? g : null);   // "that player" of a trigger on this player's own event (Maralen: their draw step)
      libs = h && !h.eliminated ? [h] : [];
    } else return skip(g, ctx, 'search: whose library');
    // "that card" of a same-name search (read/search_library.js rd.sameRef), taken before this search's own ctx.last
    const prior = (ctx.last || []).slice();
    const sameRef = rd.sameRef === 'target' ? ctx.sameTarget : rd.sameRef === 'evt' ? ctx.evt && ctx.evt.obj : rd.sameRef === 'done' ? ctx.removed || (ctx.countered && ctx.countered.obj) || prior[0] : null;
    ctx.last = []; let did = false, searchers = 0;
    for (const lib of libs) {
      const who = rd.searcher === 'you' ? g : lib;
      if (T && T.locked(who, 'no_search')) { g.note(`    ${who.name} can't search (${T.locked(who, 'no_search')[0].o.def.name})`); continue; }
      const env = { mv: null, selfName: ctx.src ? (ctx.src.frontDef || ctx.src.def).name : '', notNames: null, stat: (d, k) => (k === 'power' ? d.basePower : d.baseToughness) };
      if (rd.find && rd.find.mv) {
        const m = rd.find.mv;
        const ref = m.ref === 'selfCounters' ? (ctx.src ? { mv: (ctx.src.counters || {})[m.kind] || 0 } : null) : m.ref === 'selfPower' ? (ctx.src ? { mv: g._chars(ctx.src).power } : null) : m.ref === 'self' ? (ctx.src && ctx.src.def) : m.ref === 'sac' ? ((ctx.sacrificed || (ctx.src && ctx.src.sacrificedFor) || {}).def) : m.ref === 'evt' ? ((ctx.evt && ctx.evt.obj) || ctx.removed || (ctx.last0 && ctx.last0[0]) || {}).def : null;
        if (m.ref && !ref) { g.skip(cardName(ctx), 'search: no "' + m.ref + '" card on record'); continue; }
        env.mv = m.amt ? (F.quantity(g, m.amt, ctx, 0) || 0) : m.ref ? (ref.mv || 0) + (m.plus || 0) : m.n === 'x' ? (F.quantity(g, { kind: 'x' }, ctx, 0) || 0) : m.n;
      }
      // "with the same name as that creature / card / spell": the trigger's object, or what the step before exiled, destroyed or
      // countered; "for each card exiled this way": each of them (env.sameNames)
      if (rd.find && rd.find.sameName) {
        if (rd.sameRef === 'handPick') {   // T50: the searcher chooses the card from that player's revealed hand (read/search_library.js rd.handPick)
          const q = rd.handPick, pool = lib.you.hand.filter(o => o && o.def && !(q.nonland && o.def.isLand) && !(q.notBasicLand && o.def.isLand && o.def.supertypes && o.def.supertypes.has('basic')));
          const pk = pool.length ? ((g.pilot.chooseFromHand ? g.pilot.chooseFromHand(g, lib, pool, 1, { src: ctx.src, forName: true }) : pool.slice(0, 1)) || [])[0] : null;
          if (!pk) { g.note(`    no card chosen from ${lib.name}'s hand: nothing to search for`); continue; }
          g.note(`    ${g.name} chooses ${pk.def.name} from ${lib.name}'s hand`); env.sameName = (pk.frontDef || pk.def).name;
        } else if (rd.sameRef === 'all') { env.sameNames = new Set(prior.filter(o => o && o.def).map(o => (o.frontDef || o.def).name)); if (!env.sameNames.size) { g.note('    nothing was exiled: nothing to search for'); continue; } }
        else {
          if (!sameRef || !sameRef.def) { g.skip(cardName(ctx), 'search: no "that card" on record for the same name'); continue; }
          env.sameName = (sameRef.frontDef || sameRef.def).name;
        }
      }
      // "with that name": the name chosen before it, or chosen now ("Choose a nonland card name. Search …": Memoricide)
      if (rd.find && rd.find.nameOf === 'chosen') {
        if (rd.chooseName && !ctx.chosenName) {
          ctx.chosenName = g.pilot.chooseCardName ? g.pilot.chooseCardName(g, ctx.src, Object.assign({ harm: true }, rd.chooseName), Object.assign({}, ctx, { nameFrom: lib })) : null;
          if (ctx.chosenName) g.note(`    ${cardName(ctx)}: chooses the name ${ctx.chosenName}`);
        }
        if (!ctx.chosenName) { g.skip(cardName(ctx), 'search: no card name chosen'); continue; }
        env.chosenName = ctx.chosenName;
      }
      if (rd.find && rd.find.shareSac) { env.sacTypes = sacTypesOf(g, ctx); if (!env.sacTypes) { g.skip(cardName(ctx), 'search: no sacrificed creature on record'); continue; } }
      if (rd.find && rd.find.shareColour) env.colours = new Set(who.bf.filter(o => who.isCreature(o) && (!rd.find.shareColour.legendary || o.def.isLegendary)).flatMap(o => o.def.colors || []));
      if (rd.find && rd.find.newType) env.yourTypes = new Set(who.bf.filter(o => who.isCreature(o)).flatMap(o => F.subsOf(who, o)));
      if (rd.find && rd.find.notNamesOf) env.notNames = new Set(who.bf.filter(o => F.hasSub(who, o, rd.find.notNamesOf) || o.def.types.has(rd.find.notNamesOf)).map(o => o.def.name));
      if (rd.per === 'searchers' && !ctx.searchers) continue;                // no opponent searched: nothing to search for
      if (rd.may) {
        const ask = (lib === who && RSL.askOf(e.text)) || 'search ' + (lib === who ? 'your' : lib.name + "'s") + ' library';
        // no chooser: a seat already rich in lands lets a land go by (the tempting offer's restraint)
        const yes = who.pilot.chooseMay ? who.pilot.chooseMay(who, { src: ctx.src }, ask) : !((rd.whose === 'opps' || rd.whose === 'each') && rd.to === 'battlefield' && rd.find.alts && rd.find.alts.every(x => x.types.includes('land')) && who.bf.filter(o => o.def.isLand).length >= 9);
        if (!yes) { g.note(`    ${who.name} doesn't search`); continue; }
      }
      searchers++; ctx.searched = true;
      who.emit('searches_library', { controller: 'you', own: lib === who });   // P31e: 'searches their library' = their own
      // Aven Mindcensor (701.23f): an opponent of its controller searches only the top N
      let pool = lib.you.library.slice();
      for (const h of games) if (h !== who) for (const o of h.bf) for (const r of o.def.replacements || []) for (const x of (r.a || r).effects || []) if (x.op === 'search_library' && x.rd && x.rd.form === 'replace' && !o.neutered) pool = pool.slice(0, Math.min(pool.length, x.rd.top));
      if (rd.topN) pool = pool.slice(0, rd.topN);
      if (rd.zones.includes('graveyard')) pool = pool.concat(lib.you.graveyard);
      if (rd.zones.includes('hand')) pool = pool.concat(lib.you.hand);
      let cands = pool.filter(o => RSL.fits(rd.find, defNow(g, o), env));
      let n = rd.n === 'all' ? cands.length : rd.n === 'data' ? F.quantity(g, e.n, ctx, null) : rd.n === 'amt' ? F.quantity(g, rd.nAmt, ctx, null) : rd.n;
      if (n == null || !Number.isFinite(n)) { g.skip(cardName(ctx), 'search: how many'); continue; }
      if (rd.find.diffNames) { const seen = new Set(); cands = cands.filter(o => !seen.has(o.def.name) && seen.add(o.def.name)); }
      let to = rd.to === 'split' ? rd.split.to : rd.to;
      const must = RSL.quality(rd.find) || rd.upTo ? 0 : Math.min(n, cands.length);
      const ask = (cs, k, m) => (k > 0 && cs.length ? who.pilot.chooseSearch(who, cs, Math.min(k, cs.length), { to, must: m, src: ctx.src, reveal: !!rd.reveal, lib: lib === who ? null : lib }) : []);
      let picks;
      if (rd.find.shareLandType && n > 1) {
        // "up to two basic land cards that share a land type" (Myriad Landscape): the first, then only cards sharing a basic land type with it
        const first = [...new Set(ask(cands, 1, must ? 1 : 0))].filter(o => cands.includes(o)).slice(0, 1);
        const types = first.length ? (first[0].def.subLc || []).filter(t => RSL.BASIC_TYPES.includes(t)) : [];
        picks = first.concat(first.length ? ask(cands.filter(o => o !== first[0] && (o.def.subLc || []).some(t => types.includes(t))), n - 1, 0) : []);
      } else if (rd.find.each) {
        // "a Forest card and a Plains card": one card for each description, never the same card twice
        picks = [];
        for (const alts of rd.find.each) { const cs = cands.filter(o => !picks.includes(o) && RSL.fits(Array.isArray(alts) ? { alts } : alts, defNow(g, o), env)); picks = picks.concat([...new Set(ask(cs, 1, rd.upTo ? 0 : Math.min(1, cs.length)))].filter(o => cs.includes(o)).slice(0, 1)); }
      } else picks = ask(cands, Math.min(n, cands.length), must);
      picks = [...new Set(picks)].filter(o => cands.includes(o)).slice(0, n);
      // "with total mana value 6 or less" (Protean Hulk): what fits under the total, in the order chosen
      if (rd.find.totalMv != null) { let sum = 0; picks = picks.filter(o => (sum + (o.def.mv || 0) <= rd.find.totalMv) && ((sum += o.def.mv || 0), true)); }
      if (picks.length < must && !rd.find.each) for (const o of cands) if (picks.length < must && !picks.includes(o)) picks.push(o);
      if (rd.find.diffNames) { const seen = new Set(); picks = picks.filter(o => !seen.has(o.def.name) && seen.add(o.def.name)); }
      if (picks.length) g.note(`    ${who.name} searches${lib !== who ? ' ' + lib.name + "'s" : ''} library: ${picks.length + ' card' + (picks.length > 1 ? 's' : '') + (rd.reveal ? ' (revealed)' : '')}`);
      else g.note(`    ${who.name} searches${lib !== who ? ' ' + lib.name + "'s" : ''} library and finds nothing`);
      // where they go
      const put = (o, where, tapped) => {
        if (where === 'hand') { if (rd.toWhose === 'you' && lib !== g) { g.skip(cardName(ctx), "search: into your hand from another player's library"); return; } lib.move(o, 'hand'); }
        else if (where === 'battlefield') {
          if (rd.toWhose === 'you' && lib !== g) { const p = g.borrow(lib, o, 'quiet'); if (p) { g.move(p, 'battlefield', { tapped }); ctx.last.push(p); } return; }
          lib.move(o, 'battlefield', Object.assign({ tapped }, rd.withCounters ? { withCounters: rd.withCounters } : {}));
        } else if (where === 'graveyard') lib.move(o, 'graveyard');
        else if (where === 'exile') { lib.move(o, 'exile'); if (rd.faceDown && o.zone === 'exile') o.exiledFaceDown = true; if (o.zone === 'exile') (ctx.exiled = ctx.exiled || []).push(o); }   // T39: what this ability exiled ("the exiled card", Beseech the Mirror)
        else if (where === 'bottom') { const L = lib.you.library; L.splice(L.indexOf(o), 1); L.push(o); }
        ctx.last.push(o);
      };
      // "put it into your hand or graveyard" (Dina's Guidance): the searcher chooses
      if (rd.to === 'choice' && picks.length) { const z = who.pilot.chooseZone ? who.pilot.chooseZone(who, picks[0], rd.choices, ctx.src) : rd.choices[0]; to = rd.choices.includes(z) ? z : rd.choices[0]; g.note(`    ${picks[0].def.name} → ${to}`); }
      // T27: "Put it onto the battlefield tapped if it's a land card. Otherwise, put it into your hand." (read/search_library.js byType)
      if (rd.to === 'byType') { for (const o of picks) put(o, o.def.types.has(rd.byType.type) ? 'battlefield' : 'hand', !!rd.byType.tapped); for (const x of ctx.byTypeClaimed || []) if (COV.COV.on) COV.paid(x, g); }
      else if (rd.to === 'split') { picks.slice(0, rd.split.n).forEach(o => put(o, rd.split.to, rd.split.tapped)); picks.slice(rd.split.n).forEach(o => put(o, rd.split.rest, rd.split.restTapped)); }
      else if (rd.to === 'oppSplit') {
        // T172 (Gifts Ungiven, Intuition): the target opponent chosen on casting chooses N of the revealed cards (all of them
        // when fewer were found); those go to rd.oppSplit.chosen, the rest to rd.oppSplit.rest
        const pk = ctx.tpPick && rd.oppEff ? ctx.tpPick.get(rd.oppEff) : null, ch = pk && pk.opp && !pk.opp.dead ? seatGame(g, pk.opp) : null;
        if (!ch || ch === g || ch.eliminated) { if (picks.length) g.skip(cardName(ctx), 'search: no target opponent to choose among the found cards'); }
        else {
          const k = Math.min(rd.oppSplit.n, picks.length);
          let pickd = k >= picks.length ? picks.slice() : (ch.pilot.chooseForOther ? ch.pilot.chooseForOther(ch, picks.slice(), k, who, rd.oppSplit.chosen, ctx.src) : picks.slice(0, k)) || [];
          pickd = [...new Set(pickd)].filter(o => picks.includes(o)).slice(0, k);
          for (const o of picks) if (pickd.length < k && !pickd.includes(o)) pickd.push(o);
          if (picks.length) g.note(`    ${ch.name} chooses ${pickd.map(o => o.def.name).join(', ') || 'nothing'} (to ${rd.oppSplit.chosen}); the rest to ${rd.oppSplit.rest}`);
          for (const o of picks) put(o, pickd.includes(o) ? rd.oppSplit.chosen : rd.oppSplit.rest, false);
        }
      }
      else if (to && to !== 'top' && to !== 'choice' && to !== 'byType' && to !== 'oppSplit') for (const o of picks) put(o, to, !!rd.tapped);
      if (rd.shuffle) {
        const L = lib.you.library, keep = to === 'top' ? picks.filter(o => L.includes(o)) : [];
        for (const o of keep) L.splice(L.indexOf(o), 1);
        lib.shuffle(L);
        // "then shuffle and put that card on top" (701.24b): the found cards are not shuffled; in the order the searcher chose
        const order = keep.length > 1 && rd.anyOrder && who.pilot.chooseOrder ? who.pilot.chooseOrder(who, keep, 'library_top') || keep : keep;
        if (rd.depth) L.splice(Math.min(rd.depth - 1, L.length), 0, ...order); else L.unshift(...order);   // "third from the top" (Long-Term Plans)
        if (keep.length) ctx.last.push(...keep);
        lib.dirty();
      } else if (to === 'top') { const L = lib.you.library; for (const o of picks.slice().reverse()) { L.splice(L.indexOf(o), 1); L.unshift(o); } ctx.last.push(...picks); }
      if (!to) { ctx.last.push(...picks); ctx.revealed = picks.slice(); }
      if (picks.length) did = true;
      ctx.searchDid = ctx.searchDid || picks.length > 0;
      lib.flush && lib !== g && lib.flush();
    }
    if (rd.whose === 'opps' || rd.whose === 'each') ctx.searchers = ctx.tempted = searchers;
    return did;
  },
  reveal(g, e, ctx) { return peek(g, e, ctx); },
  look_at(g, e, ctx) { return peek(g, e, ctx); },
  scry(g, e, ctx) { return scryLike(g, e, ctx, 'library'); },
  surveil(g, e, ctx) { return scryLike(g, e, ctx, 'graveyard'); },
  // P19: both read by read/reanimate.js (e.rd); gyReturn reads the fields (the Enduring cycle filed as return_from_gy, a
  // blink's second half filed as a return from exile: the same sentence, the same reading)
  return_from_gy(g, e, ctx) { return gyReturn(g, e, ctx); },
  reanimate(g, e, ctx) {
    const rd = rdGy(e, ctx);
    if (rd && rd.wasCreature && ctx.evt && ctx.evt.obj && ctx.evt.obj.wasNonCreature) return false;   // "if it was a creature": not when it dies as the enchantment
    return gyReturn(g, e, ctx);
  },
  // P23: read once (read/transform_flip.js); this reads `rd` only.
  transform_flip(g, e, ctx) {
    const rd = RD_TF.read(e, (ctx.rec && ctx.rec.a) || { text: ctx.abilityText || e.text || '' }, ctx.src && (ctx.src.frontDef || ctx.src.def));
    const src = ctx.src;
    if (rd.unread) return ctx.announcing ? false : skip(g, ctx, 'transform_flip not read: ' + String(rd.unread).slice(0, 80));
    if (rd.afterMay && ctx.prevDid === false && !ctx.announcing) return false;   // T41: "you may remove those counters and transform it": the removal (asked) was declined
    if (rd.form === 'ct') return shapeOp(g, e, ctx, rd.ct);       // P23c: a type change filed as transform_flip (read/transform_flip.js)
    if (e.rdPrep) return ctx.announcing ? false : prepareSelf(g, ctx);   // T8: "this creature becomes prepared" filed as transform_flip (read/keyword.js SPECIAL.prepared)
    if (rd.form === 'by') return ctx.announcing ? false : (rd.by === 'daynight' || rd.by === 'keyword' || rd.by === 'rooms') ? false : skip(g, ctx, 'transform_flip (' + rd.by + ') not modelled');
    if (rd.form === 'daynight') { if (ctx.announcing || !g.table) return false; g.table.setDayNight(rd.day ? 'day' : 'night'); return true; }
    const sc = rd.scope || {};
    const itObjs = () => { const c = [].concat(ctx.last || [], ctx.blinked || [], ctx.aimed ? [].concat(ctx.aimed) : [], ctx.evt && ctx.evt.obj ? [ctx.evt.obj] : []).filter(o => o && o.zone === 'battlefield'); return c.length ? [c[0]] : src && src.zone === 'battlefield' ? [src] : []; };
    const may = () => !rd.may || !g.pilot.chooseMay || !!g.pilot.chooseMay(g, ctx, e.text || ctx.abilityText || 'you may transform it');
    if (rd.form === 'return') {
      // 712.14a: the card comes onto the battlefield with its back face up; a card with no back face stays where it is.
      if (ctx.announcing) return false;
      const its = [].concat(ctx.last || [], ctx.blinked || [], ctx.evt && ctx.evt.obj ? [ctx.evt.obj] : [], src ? [src] : []).filter(Boolean);
      // the step before it already brought the card back with its back face up (reanimate's "… transformed"): that is this
      { const done = (rd.what === 'it' ? its : [src]).find(x => x && x.zone === 'battlefield' && x.frontDef && !x.flipped && !x.cloneUntil && ((ctx.last || []).includes(x) || (ctx.blinked || []).includes(x))); if (done) return true; }
      // "Exile this Saga, then return it …" held as this one effect (no exile step before it in the data): the exile is its own
      // (a token, or a card with no back face, is exiled and stays there: 712.14a)
      if (rd.exileIt && src && src.zone === 'battlefield') { const sh = src.home || g, tok = !!src.isToken; sh.move(src, 'exile'); if (tok || src.zone !== 'exile' || !(src.frontDef || src.def.backDef)) return true; }
      const o = rd.what === 'it' ? its.filter(x => x.zone === 'exile' || x.zone === 'graveyard' || x.zone === 'command')[0] : src;
      if (!o) { const front = (rd.what === 'it' ? its : [src]).find(x => x && x.zone === 'battlefield' && ((ctx.last || []).includes(x) || (ctx.blinked || []).includes(x))); return front ? skip(g, ctx, 'transform_flip: the card came back with its front face up') : false; }
      if (o.zone === 'battlefield' || o.zone === 'library' || o.zone === 'hand' || o.isToken) return false;
      if (rd.from === 'exile' && o.zone !== 'exile') return false;
      const h = o.home || g;
      if (o.frontDef) { o.def = o.frontDef; o.frontDef = null; }
      if (rd.front) {   // T66: "return it to the battlefield (front face up)": the card as itself, under its owner's control
        h.move(o, 'battlefield'); if (o.zone !== 'battlefield') return false;
        g.note(`    ${o.def.name} returns front face up`); ctx.last = [o]; return true;
      }
      if (!o.def.backDef || o.def.layout !== 'transform') return false;
      const back = o.def.backDef; o.frontDef = o.def; o.def = back;
      h.move(o, 'battlefield'); if (o.zone !== 'battlefield') { if (o.frontDef) { o.def = o.frontDef; o.frontDef = null; } return false; }
      if (rd.tapped) o.tapped = true;
      g.note(`    ${o.frontDef.name} returns transformed: ${o.def.name}`);
      ctx.last = [o];
      return true;
    }
    if (rd.form === 'transform') {
      let objs;
      if (sc.k === 'target') {
        const f = Object.assign({}, sc.filter, { controller: null, or_self: null });
        const legal = () => (g.table ? g.table.games : [g]).flatMap(h => h.bf).filter(o => !(sc.other && o === src) && (sc.filter.controller === 'you' ? !g.isForeign(o) : sc.filter.controller === 'opp' ? g.isForeign(o) : true) && F.matches(o.home || g, f, o, src) && legalTarget(g, o, ctx));
        objs = chosen(g, e, ctx, () => { const c = legal(), mine = c.filter(o => !g.isForeign(o) && (o.frontDef || o.def.backDef)); return (mine.length ? mine : sc.upTo ? [] : c).slice(0, sc.n || 1); });
        if (ctx.announcing) return false;
      } else {
        if (ctx.announcing) return false;
        if (sc.k === 'self') objs = src && src.zone === 'battlefield' ? [src] : [];
        else if (sc.k === 'it') objs = itObjs();
        else if (sc.k === 'each') { const f = Object.assign({}, sc.filter, { controller: null, all: null }), whose = sc.yours ? 'you' : sc.filter && sc.filter.controller; objs = (whose === 'you' ? g.bf : (g.table ? g.table.games : [g]).flatMap(h => h.bf).filter(o => whose !== 'opp' || g.isForeign(o))).filter(o => !(sc.other && o === src) && (o.frontDef || o.def.backDef) && F.matches(o.home || g, f, o, src)); if (sc.any && g.pilot.chooseTransforms) objs = g.pilot.chooseTransforms(g, objs, src).filter(o => objs.includes(o)); }
        else objs = [];
      }
      if (!objs.length || !may()) return false;
      // 701.28f: a permanent's own ability (not a delayed one) transforms it only if it hasn't transformed since that ability went on the stack
      if (sc.k === 'self' && ctx.tfAt != null && !(ctx.rec && ctx.rec.delayed) && (src.tfCount || 0) !== ctx.tfAt) { g.note(`    ${src.def.name} has transformed since this ability went on the stack: it stays (701.28f)`); return false; }
      let n = 0; const did = [];
      for (const o of objs) if ((o.home || g).transform(o)) { n++; did.push(o); if (rd.then === 'untap') o.tapped = false; }
      ctx.last = did;
      return n > 0;
    }
    if (rd.form === 'flip') {
      if (ctx.announcing) return false;
      const o = sc.k === 'it' ? itObjs()[0] : src;
      if (!o || o.zone !== 'battlefield' || !may()) return false;
      return (o.home || g).flip(o);
    }
    if (rd.form === 'face_up') {
      if (ctx.announcing) return false;
      let pick;
      if (sc.k === 'target') { const cands = g.bf.filter(x => x.faceDown && (!sc.attacking || x.attacking)); pick = ctx.flipTarget && cands.includes(ctx.flipTarget) ? ctx.flipTarget : (g.pilot.chooseFlip ? g.pilot.chooseFlip(g, cands) : cands[0]); }
      else pick = sc.k === 'it' ? itObjs()[0] : src;
      if (!pick || !pick.faceDown || !may()) return false;
      return (pick.home || g).turnFaceUp(pick, cardName(ctx));
    }
    if (rd.form === 'face_down') {
      if (ctx.announcing) return false;
      const o = sc.k === 'it' ? itObjs()[0] : src;
      if (!o || o.zone !== 'battlefield' || o.faceDown || o.frontDef || !may()) return false;      // 701.40c… a double-faced permanent can't be turned face down (712.x)
      (o.home || g).putFaceDown(o, 'turned'); return true;
    }
    return skip(g, ctx, 'transform_flip form not modelled: ' + rd.form);
  },
  // P24: what is given, to what and for how long is read once (read/grant_ability.js); this reads `rd` only.
  grant_ability(g, e, ctx) {
    if (e.rdPrep) return prepareSelf(g, ctx);   // K4: "it becomes prepared" (read/keyword.js SPECIAL.prepared)
    const text = e.text || '';
    const rd = GA.of(e, (ctx.rec && ctx.rec.a) || (ctx.triggerRec && ctx.triggerRec.a) || { text: ctx.abilityText || '' }, ctx.src && ctx.src.def);
    switch (rd.form) {
      case 'by': return false;                                        // a copy's own words (Choreographed Sparks: copyStackSpell)
      case 'spell_gains': return spellGains(g, ctx, rd.kw, rd.n);     // T24: Ojer Pakpatiq's "it gains rebound"
      case 'card_suspend': {                                          // T171: Delay's "it gains suspend" (read/grant_ability.js)
        if (ctx.announcing) return false;
        const cs = [...new Set([].concat(ctx.last || [], ctx.exiled || []))].filter(o => o && o.zone === 'exile');
        for (const o of cs) if (!(o.home || g).hasSuspend(o)) { o.gainedSuspend = true; g.note(`    ${o.def.name} gains suspend`); }
        return cs.length > 0;
      }
      case 'that_damage_mod': {   // T37 (Lightning's stagger): damage to that player and their permanents doubled until your next turn
        if (ctx.announcing) return false;
        const that = (ctx.evt && ctx.evt.opp && ctx.evt.opp.game) || (ctx.evt && ctx.evt.to && ctx.evt.to.you ? ctx.evt.to : null);
        if (!that) return skip(g, ctx, 'damage replacement: no player for "that player"');
        (g.turnDamageMods = g.turnDamageMods || []).push(Object.assign({}, rd.mod, { obj: ctx.src || null, temp: true, until: 'next', seq: g.turnSeq || 0, that }));
        g.note(`    ${cardName(ctx)}: damage to ${that.name} and their permanents is doubled until ${g.name}'s next turn`);
        return true;
      }
      // "Target instant or sorcery card in your graveyard gains flashback until end of turn. The flashback cost is equal to
      // its mana cost" (Snapcaster Mage, Flashback): castable from there this turn (Game#hasFlashback), for its mana cost.
      case 'flashback': {
        // The card is the target: chosen as it goes on the stack (Snapcaster's trigger, the Flashback spell).
        const f = Object.assign({}, e.target.object, { zone: null, controller: null });
        const cands = g.you.graveyard.filter(o => o !== ctx.src && !o.def.alternative.some(a => a.name === 'flashback') && F.matches(g, f, o, ctx.src));
        const [o] = chosen(g, e, ctx, () => { if (!cands.length) return []; const x = g.pilot.chooseFlashbackGrant ? g.pilot.chooseFlashbackGrant(g, cands, ctx.src) : cands[0]; return x && cands.includes(x) ? [x] : []; });
        if (ctx.announcing || !o || o.zone !== 'graveyard') return false;
        o.fbGrant = g.table ? g.table.turnId() : g.turnKey;
        g.note(`    ${o.def.name} gains flashback until end of turn`);
        return true;
      }
      // "The tokens are goaded for the rest of the game" (Rendmaw): the other players' tokens just made.
      case 'goaded': {
        if (!g.table || ctx.announcing) return false;
        const f = Object.assign({}, (e.target && e.target.object) || {}, { controller: null, all: null });
        const hit = g.foreignBf().filter(o => (o.home || g).isCreature(o) && !o.goad && o.enteredTurn === g.turn && F.matches(g, f, o, ctx.src));
        for (const o of hit) o.home.goad(o, g, rd.forGood);
        if (hit.length) g.note(`    goads ${hit.length} creature${hit.length > 1 ? 's' : ''}`);
        return hit.length > 0;
      }
      // Suspect (Murders at Karlov Manor): "suspect target creature" — it has menace and can't block for as long as
      // it is suspected. Nelly Borca suspects another player's best attacker, then "goad all suspected creatures".
      case 'suspect': {
        if (ctx.announcing) return false;
        let o = rd.targeted ? null : (ctx.evt && ctx.evt.obj && ctx.evt.obj.zone === 'battlefield' ? ctx.evt.obj : (ctx.last || [])[0]);
        if (!o && g.table) {
          const cands = g.foreignBf().filter(x => (x.home || g).isCreature(x) && !x.suspected && !hexBars(g, x) && !(x.home || g).hasKw(x, 'shroud'));
          o = cands.sort((a, b) => (b.home || g).chars(b).power - (a.home || g).chars(a).power)[0] || null;
        }
        if (!o || o.zone !== 'battlefield') return false;
        o.suspected = true; (o.home || g).dirty(); g.dirty();
        g.note(`    suspect ${(o.home && o.home !== g ? o.home.name + "'s " : '') + o.def.name}`);
        return true;
      }
      case 'goad_suspected': {
        if (!g.table || ctx.announcing) return false;
        const hit = g.foreignBf().filter(o => o.suspected && (o.home || g).isCreature(o));
        for (const o of hit) o.home.goad(o, g);
        if (hit.length) g.note(`    goads ${hit.length} suspected creature${hit.length > 1 ? 's' : ''}`);
        return hit.length > 0;
      }
      case 'monarch':
        if (side(e, ctx, 'you') !== 'you') return false;
        g.becomeMonarch();
        return true;
      case 'coward': {
        // Gornog: the defending player's best blocker becomes a Coward (and Cowards can't block Warriors).
        if (!g.table || ctx.announcing) return false;
        const opp = (ctx.evt && ctx.evt.opp && !ctx.evt.opp.dead && ctx.evt.opp) || g.targetOpp();
        if (!opp) return false;
        const og = opp.game, c = og.bf.filter(o => og.isCreature(o) && !o.coward && !hexBars(g, o) && !og.hasKw(o, 'shroud'))
          .sort((x, y) => (x.tapped ? 1 : 0) - (y.tapped ? 1 : 0) || og.chars(y).power + og.chars(y).toughness - og.chars(x).power - og.chars(x).toughness)[0];
        if (!c) return false;
        c.coward = true; og.dirty(); g.dirty();
        g.note(`    ${og.name}'s ${c.def.name} becomes a Coward`);
        return true;
      }
      case 'extra_land_turn': return extraLandThisTurn(g, e, ctx);
      case 'pw_again': {   // T18 (The Chain Veil): one more loyalty activation this turn for each planeswalker you control now
        if (ctx.announcing) return false;
        const pws = g.bf.filter(o => o.def.types.has('planeswalker'));
        for (const o of pws) { o.used = o.used || {}; const lk = g.loyKey(); const m = o.used.pwMore && o.used.pwMore.key === lk ? o.used.pwMore : (o.used.pwMore = { key: lk, n: 0 }); m.n++; }
        if (pws.length) g.note(`    ${pws.map(o => o.def.name).join(', ')}: one more loyalty ability this turn`);
        return pws.length > 0;
      }
      case 'pw_twice': if (ctx.announcing) return false; g.pwTwiceKey = g.loyKey(); g.note('    loyalty abilities may be activated twice this turn'); return true;   // T18 (Game#loyaltyOptions)
      case 'goad': return OPS.goad(g, e, ctx);   // goad filed as a grant
      // A granted static ability until end of turn ('Target creature gains "This creature can't be blocked" until end of
      // turn'): its effects, aimed where the grant is.
      // combat permissions until end of turn (read/grant_ability.js combatKws): granted as keyword flags, on the same object
      case 'kw_now': {
        e._kwNow = e._kwNow || rd.kws.map(k => Object.assign({}, e, { op: 'grant_keyword', keyword: k, rd: undefined, granted: undefined, duration: 'eot', _kwNow: undefined }));
        let did = false;
        for (const x of e._kwNow) { did = !!OPS.grant_keyword(g, x, ctx) || did; if (ctx.announcing) break; }   // (one target, announced once)
        return did;
      }
      case 'prepare_self': return prepareSelf(g, ctx);   // T52: "this creature becomes prepared" filed as a grant (read/grant_ability.js)
      case 'lose_self': {   // T52 (read/grant_ability.js): "This creature loses defender until end of turn"
        if (ctx.announcing) return false;
        const o = ctx.src;
        if (!o || o.zone !== 'battlefield') return skip(g, ctx, 'loses ' + rd.kws.join(' and ') + ': the permanent is gone');
        (o.home || g).addMod(o, { loseKw: rd.kws, until: 'eot' });
        g.note(`    ${o.def.name} loses ${rd.kws.join(' and ')} until end of turn`);
        return true;
      }
      case 'static_now': {
        let did = false;
        const T = g.table || g, was = T._curYourTurn;
        if (rd.yourTurn) T._curYourTurn = g;   // T32: "During your turn, …" (Restless Spire): the grants hold on g's turn only
        try { for (const x of e.sub) did = !!OPS[x.op](g, Object.assign({}, x, { target: e.target, duration: e.duration || x.duration, text: x.text || text, condition: rd.yourTurn ? undefined : x.condition }), ctx) || did; }
        finally { T._curYourTurn = was; }
        return did;
      }
      // "Until end of turn, whenever a creature you control with power 2 or less deals combat damage to a player, draw a card"
      // (Subira): the player has the trigger until the turn ends (Game#emit untilEotWhen).
      case 'turn_trigger': {
        // "Until end of turn, whenever target creature deals damage" (Spiritualize): the creature, a target of this spell
        if (rd.bound === 'target') { const tg = chosen(g, e, ctx, () => { const c = g.bf.filter(o => g.isCreature(o) && legalTarget(g, o, ctx)); return c.length ? (g.pilot.chooseOwnTargets(g, c, 1, { op: 'grant_ability', src: ctx.src }) || []).slice(0, 1) : []; }); if (ctx.announcing) return false; ctx.boundTo = tg; }
        if (ctx.announcing) return false;
        if (rd.bound !== 'target' && !rd.scope && side(e, ctx, 'you') !== 'you') break;   // (a scoped head, "whenever a player …": the caster's trigger, whoever the data names)   // (bound to a target: the target is the creature watched)
        // bound to one creature: the target of this effect, or the creature an earlier part chose ("that creature")
        let bound = null;
        if (rd.bound) { bound = (rd.bound === 'target' ? ctx.boundTo || [] : ctx.aimed && ctx.aimed.length ? ctx.aimed : ctx.last || []).filter(o => o && o.def && o.zone === 'battlefield'); if (!bound.length) return skip(g, ctx, 'turn trigger: no creature to watch'); }
        g.addEmblem({ text: rd.head, from: cardName(ctx), effects: e.sub || [], until: rd.until, bound, trigger: { a: { kind: 'triggered', trigger: { event: rd.event, subject: { or_self: true }, controller_scope: rd.scope || 'you' }, effects: e.sub, text: rd.head } } }, null);
        return true;
      }
      case 'player_trigger': {
        if (side(e, ctx, 'you') !== 'you') break;
        if (ctx.announcing) return false;
        const max = rd.maxPower != null ? rd.maxPower : Infinity, now = g.table ? g.table.turnId() : g.turnKey;
        const rec = { a: { kind: 'triggered', trigger: { event: 'deal_combat_damage', subject: { or_self: true } }, effects: e.sub, text }, idx: 'whenever:' + (ctx.src ? ctx.src.id : 0), granted: true };
        (g.untilEotWhen = g.untilEotWhen || []).push({ turn: now, src: ctx.src, rec, test: evt => { const o = evt.obj, p = o.zone === 'battlefield' ? g.chars(o).power : o.lastPower; return (o.home || g) === g && p <= max; } });
        g.note(`    until end of turn: ${text.slice(0, 90)}`);
        return true;
      }
      // A granted triggered ability, in quotation marks ('Target creature gets +2/+0 and gains "When this creature dies,
      // return it to the battlefield tapped …"' — Fake Your Own Death): the creature carries the trigger (obj.gained) until
      // the end of the turn (or for good); Game#emit fires it from there, dying included. "Target creature gets … and
      // gains …" is one target: the one the effect beside it picked.
      case 'trigger': {
        const hosts = grantHosts(g, e, ctx, rd);
        if (ctx.announcing) return false;
        if (!hosts.length) return false;
        // "Until your next turn" (Tamiyo, Field Researcher): while the granting player's turn count stays where it is.
        const until = grantUntil(g, rd);
        const rec = { a: { kind: 'triggered', trigger: rd.step ? { event: rd.event, controller_scope: 'you' } : { event: rd.event, subject: { or_self: true } }, effects: e.sub, text: text }, idx: 'gained:' + (ctx.src ? ctx.src.id : 0) + ':' + rd.event, granted: true };
        for (const o of hosts) {
          (o.gained = o.gained || []).push({ event: rd.event, rec, until, entry: o.bfEntries || 0, by: g, ts: BLANK_STAMP(g) });
          (o.home || g).dirty();
          g.note(`    ${(o.home && o.home !== g ? o.home.name + "'s " : '') + o.def.name} gains "${text.slice(0, 70)}${text.length > 70 ? '…' : ''}"${until && until.by ? ' until your next turn' : until ? ' until end of turn' : ''}`);
        }
        return true;
      }
      // 'Until end of turn, target creature gains "{T}: Return target nonland permanent to its owner's hand."' (Retraction
      // Helix): the creature has the ability (obj.gainedActs; Game#grantedAbilities) until the grant ends. Its controller
      // activates it; its cost and timing are read like a printed ability's (read/activated.js).
      case 'activated': {
        const hosts = rd.hostIs === 'each' ? eachHost(g, e, ctx) : grantHosts(g, e, ctx, rd);
        if (ctx.announcing) return false;
        if (!hosts.length) return false;
        const until = grantUntil(g, rd);
        for (const o of hosts) {
          const rec = { a: rd.a, idx: 'gained:act:' + (ctx.src ? ctx.src.id : 0) + ':' + rd.a.text.slice(0, 40), granted: true, until, entry: o.bfEntries || 0, ts: BLANK_STAMP(g), while: (g.table || g)._curWhile || null };   // (P33b durations: "for as long as you control this creature", Quicksmith Rebel)
          o.gainedActs = (o.gainedActs || []).filter(r => r.entry === (o.bfEntries || 0)).concat([rec]);
          (o.home || g).dirty();
          g.note(`    ${(o.home && o.home !== g ? o.home.name + "'s " : '') + o.def.name} gains "${text.slice(0, 70)}${text.length > 70 ? '…' : ''}"${until && until.by ? ' until your next turn' : until ? ' until end of turn' : ''}`);
        }
        g.dirty();
        return true;
      }
      // 'It gains "If this creature would leave the battlefield [die], exile it instead …"' (614.1a): Game#move reads
      // obj.exileInstead while the grant lasts, the object stays (entry) and it has not lost its abilities since (ts)
      case 'leave_exile': {
        const hosts = rd.hostIs === 'self' ? (ctx.announcing ? [] : [ctx.src].filter(o => o && o.zone === 'battlefield')) : grantHosts(g, e, ctx, rd);
        if (ctx.announcing) return false;
        if (!hosts.length) return false;
        const until = grantUntil(g, rd);
        for (const o of hosts) {
          o.exileInstead = { die: !!rd.die, until, entry: o.bfEntries || 0, ts: BLANK_STAMP(g) };
          g.note(`    ${(o.home && o.home !== g ? o.home.name + "'s " : '') + o.def.name} gains "if it would ${rd.die ? 'die' : 'leave the battlefield'}, exile it instead"${until && until.by ? ' until your next turn' : until ? ' until end of turn' : ''}`);
        }
        return true;
      }
      case 'mana_group': {
        const hosts = eachHost(g, e, ctx);
        if (ctx.announcing) return false;
        if (!hosts.length) return false;
        const until = grantUntil(g, rd);
        for (const o of hosts) {
          const rec = { a: Object.assign({}, rd.a, { kind: 'mana', effects: e.sub, text }), idx: 'gained:mana:' + (ctx.src ? ctx.src.id : 0) + ':' + text.slice(0, 40), granted: true, until, entry: o.bfEntries || 0 };
          o.gainedMana = (o.gainedMana || []).filter(r => r.entry === (o.bfEntries || 0) && r.idx !== rec.idx).concat([rec]);
          (o.home || g).dirty();
        }
        g.note(`    ${hosts.length} permanent${hosts.length > 1 ? 's' : ''} gain "${text.slice(0, 70)}"${until && until.by ? ' until your next turn' : ' until end of turn'}`);
        g.dirty();
        return true;
      }
      // 'Target land gains "{T}: Add {G}{G}{G}" until end of turn' (Glorious Sunrise): the targeted permanent's mana ability
      // while the grant lasts (Game#manaRecs reads gainedMana and its until)
      case 'mana_target': {
        const hosts = rd.hostIs === 'self' ? (ctx.announcing ? [] : [ctx.src].filter(o => o && o.zone === 'battlefield')) : grantHosts(g, e, ctx, rd);
        if (ctx.announcing) return false;
        if (!hosts.length) return false;
        const cx = rd.until === 'cast_exile' ? ctx.src : null, cxN = cx ? cx.exileCasts || 0 : 0;
        const until = cx ? null : grantUntil(g, rd);
        for (const o of hosts) {
          const rec = { a: Object.assign({}, rd.a, { kind: 'mana', effects: e.sub, text }), idx: 'gained:mana:' + (ctx.src ? ctx.src.id : 0) + ':' + text.slice(0, 40), granted: true, until, entry: o.bfEntries || 0, while: cx ? () => (cx.exileCasts || 0) === cxN : null };
          o.gainedMana = (o.gainedMana || []).filter(r => r.entry === (o.bfEntries || 0) && r.idx !== rec.idx).concat([rec]);
          (o.home || g).dirty();
          g.note(`    ${(o.home && o.home !== g ? o.home.name + "'s " : '') + o.def.name} gains "${text.slice(0, 70)}"${cx ? ' until ' + cx.def.name + ' is cast from exile' : until && until.by ? ' until your next turn' : until ? ' until end of turn' : ''}`);
        }
        g.dirty();
        return true;
      }
      // "This Saga gains '{T}: Add {C}.'" / "…gains '{2}, {T}: Create …'" (Urza's Saga): the permanent itself keeps the ability
      // for as long as it stays on the battlefield.
      case 'self_ability': {
        if (!ctx.src || ctx.src.zone !== 'battlefield') break;
        if (ctx.announcing) return false;
        const o = ctx.src, mana = rd.mana;
        const rec = { a: { kind: mana ? 'mana' : 'activated', cost: rd.a.cost, effects: e.sub, text }, idx: 'gained:' + (mana ? 'mana' : 'act') + ':' + text, granted: true, entry: o.bfEntries || 0 };
        const key = mana ? 'gainedMana' : 'gainedActs';
        o[key] = (o[key] || []).filter(r => r.entry === (o.bfEntries || 0) && r.idx !== rec.idx).concat([rec]);
        g.dirty();
        g.note(`    ${o.def.name} gains "${text.slice(0, 70)}"`);
        return true;
      }
      // An emblem the kernel reads (Game#spellCost, Game#_resolveSpell): Tamiyo's free casting, Ral's storm.
      case 'emblem': {
        // "Target player gets an emblem with …" (Will Kenrith, Rowan Kenrith): the player chosen on the stack (yourself or another)
        if (e.target && e.target.who === 'target_player') {
          const p = ctx.tpNow || chosenPlayer(g, e, ctx);
          if (ctx.announcing) return false;
          const h = p && (p.self ? g : p.opp && !p.opp.dead ? p.opp.game : null);
          if (!h) return false;
          h.addEmblem({ text: rd.text, from: cardName(ctx), effects: e.sub || [], trigger: rd.how === 'trigger' ? { a: require('./read/grant_ability').grantedAbility(e, ctx.ability) } : null }, null);
          return true;
        }
        if (ctx.announcing) return false;
        // another player's emblem (Ob Nixilis Reignited: "Target opponent gets an emblem with …")
        { const sd = side(e, ctx, 'you'); if (sd === 'opp1' || sd === 'opps') { const gr = require('./read/grant_ability'); for (const p of oppsFor(g, sd)) if (p && p.game) p.game.addEmblem({ text: rd.text, from: cardName(ctx), effects: e.sub || [], trigger: rd.how === 'trigger' ? { a: gr.grantedAbility(e, ctx.ability) } : null }, null); return true; } }
        if (side(e, ctx, 'you') !== 'you') break;
        if (/^you have no maximum hand size\.?$/i.test(String(rd.text || '').trim())) g.you.noMaxHand = true;   // (402.2: for good; Game you.noMaxHand)
        g.addEmblem({ text: rd.text, from: cardName(ctx), effects: e.sub || [], grant: rd.how === 'grant' ? (rd.grantE || e) : null, trigger: rd.how === 'trigger' ? { a: require('./read/grant_ability').grantedAbility(e, ctx.ability) } : null }, rd.how === 'static' ? rd.statics || e.sub : null);   // effects: the emblem's own IR (coverage: Game#cast credits it when it is used)
        return true;
      }
      // Tamiyo, Field Researcher's +1 (below: the wrapper that watches the two creatures).
      case 'draw_watch': return drawWatch(g, e, ctx, rd);
      default: break;
    }
    if (e.granted) return skip(g, ctx, 'granted ' + e.granted.kind + ' ability on resolution not modelled: ' + (text || (ctx.abilityText || '')).slice(0, 80));
    return skip(g, ctx, (rd.unreadKind === 'emblem' ? 'emblem' : 'grant_ability') + ' not modelled: ' + text.slice(0, 80));
  },

  attach(g, e, ctx) {
    // P25: every wording decision is read/attach.js's (e.rd); this reads fields only. Attaching (701.3): an Aura or Equipment
    // moves onto an object it may legally be attached to; an Equipment only a creature (301.5c), an Aura what its enchant
    // line allows (303.4); one that can't be attached there stays where it is (701.3b). Nothing is attached until it
    // resolves; a target is chosen as the ability goes on the stack.
    const rd = RAT.of(e, ctx);
    if (rd.unread) { if (ctx.announcing) return false; return skip(g, ctx, 'attach: ' + rd.unread); }
    if (rd.form === 'enchant') return false;                                           // the enchant line: rdKw.enchant (P38c)
    const RKW = require('./read/keyword');
    const wearable = o => !!o && o.zone === 'battlefield' && (o.def.isEquipment || o.def.isAura);
    const fits = (w, o) => !!w && !!o && o !== w && o.zone === 'battlefield' && (w.def.isAura
      ? (RKW.enchantOf(w.def) && !RKW.enchantOf(w.def).card ? g.enchantOk(w, o, { untargeted: true }) === true : (o.home || g).isCreature(o))   // (Animate Dead's "creature card in a graveyard": the creature it returned)
      : (o.home || g).isCreature(o) && !RAT.cantEquip(o));
    const put = (w, h) => {
      if (w.attachedTo === h) return false;                                            // already there: nothing happens (701.3b)
      w.attachedTo = h; w.ts = require('./blank').stamp(g); g.dirty();
      g.note(`    attach ${w.def.name} to ${h.def.name}`);
      return true;
    };
    // The wearer: the card with the ability, or the Equipment / Aura an earlier effect made or put (or the trigger's object).
    const wearer = () => rd.wearer === 'evt' ? (ctx.evt && wearable(ctx.evt.obj) ? ctx.evt.obj : null) : rd.asAura ? ctx.src : (rd.wearer === 'made' || (ctx.src && !wearable(ctx.src) && rd.form !== 'self_host'))
      ? (ctx.last || []).find(wearable) || (ctx.evt && wearable(ctx.evt.obj) ? ctx.evt.obj : null)
      : ctx.src;
    if (rd.form === 'equip') {
      // Equip: the creature targeted as it was activated (its cost may have depended on it: Dragonfire Blade); its qualifier
      // is rdKw.equip's. Gone, or no longer a legal target, and the ability does nothing.
      const src = ctx.src;
      const eq = src ? RKW.equipQualOf(src.def, ctx.equipText || e.text || (ctx.activated && /^equip\b/i.test(String(ctx.abilityText || '')) ? ctx.abilityText : null) || 'Equip') : null;   // (an equip announced without Game#activate's equipText: the ability's own words, 'Equip Wizard {1}')
      const cands = eq ? g.bf.filter(o => o !== src && RKW.equipHost(g, eq, o) && legalTarget(g, o, { src })) : [];
      if (ctx.announcing) { chosen(g, e, ctx, () => (ctx.equipHost ? [ctx.equipHost] : cands.length ? g.pilot.chooseCreatures(g, cands.filter(o => o !== src.attachedTo), 1, 'attach', ctx).slice(0, 1) : [])); return false; }
      if (!wearable(src) || !eq) return false;
      // (the data gave some equips no target: then it is chosen now)
      const host = ctx.equipHost || chosen(g, e, ctx, () => (cands.length ? g.pilot.chooseCreatures(g, cands.filter(o => o !== src.attachedTo), 1, 'attach', ctx).slice(0, 1) : []))[0];
      if (!host || !cands.includes(host)) { if (host) g.note(`    ${src.def.name}: ${host.def.name} is no longer there to equip`); return false; }
      return put(src, host);
    }
    // K8b reconfigure (702.151a): "unattach from a creature": the permanent with the ability, if attached
    if (rd.form === 'unattach_self') {
      const w = ctx.src;
      if (ctx.announcing) return false;
      if (!w || w.zone !== 'battlefield' || !w.attachedTo) return false;
      g.note(`    ${w.def.name} becomes unattached from ${w.attachedTo.def.name}`);
      w.attachedTo = null; w.ts = require('./blank').stamp(g); g.dirty();
      return true;
    }
    // T26 (Akiri): "unattach an Equipment from a creature you control": the controller chooses one (the person is asked)
    if (rd.form === 'unattach_choose') {
      if (ctx.announcing) return false;
      const eqs = g.bf.filter(o => o.zone === 'battlefield' && (o.def.isEquipment || o.def.types.has('equipment')) && o.attachedTo && o.attachedTo.zone === 'battlefield' && (o.attachedTo.home || g) === g && g.isCreature(o.attachedTo));
      if (!eqs.length) return false;
      const w = eqs.length === 1 ? eqs[0] : (g.pilot.chooseCards(g, eqs, 1, 'unattach', `${ctx.src ? ctx.src.def.name + ': c' : 'C'}hoose an Equipment to unattach`) || []).filter(o => eqs.includes(o))[0] || eqs[0];
      const host = w.attachedTo;
      g.note(`    ${w.def.name} becomes unattached from ${host.def.name}`);
      w.attachedTo = null; w.ts = require('./blank').stamp(g); g.dirty();
      ctx.last = [host];
      return true;
    }
    if (rd.form === 'target') {
      // "Attach it / this Equipment to target creature [you control / an opponent controls]" (reconfigure too)
      const f = (e.target && e.target.object) || { types: ['creature'] };
      const ff = Object.assign({}, f, { controller: null });
      const pool = rd.whose === 'you' ? g.bf : rd.whose === 'opp' ? g.foreignBf() : g.bf.concat(g.foreignBf());
      const w0 = wearer();
      const q = rd.quals || [];
      const cands = pool.filter(o => o !== w0 && o.zone === 'battlefield' && (rd.kind === 'permanent' || (o.home || g).isCreature(o))
        && (!q.includes('legendary') || !!(o.def.supertypes && o.def.supertypes.has('legendary'))) && (!q.includes('nontoken') || !o.isToken) && F.matches(o.home || g, ff, o, ctx.src) && legalTarget(g, o, { src: w0 || ctx.src }) && (!w0 || fits(w0, o)));
      const picks = chosen(g, e, ctx, () => {
        const c = cands.filter(o => !w0 || o !== w0.attachedTo);
        if (!c.length) return [];
        return rd.whose === 'you' ? g.pilot.chooseCreatures(g, c, 1, 'attach', ctx).slice(0, 1) : g.pilot.chooseEnemyTargets(g, c, 1, 'attach').slice(0, 1);
      });
      if (picks && picks.length) ctx.aimed = picks.slice();   // "…attach it to target creature you control. Untap that creature." (Galadhrim Bow: read/untap.js 'aimed')
      if (ctx.announcing) return false;
      const w = wearer(), host = (picks || []).find(o => cands.includes(o));
      if (!w || !host || !fits(w, host)) return false;
      if (rd.may && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, `Attach ${w.def.name} to ${host.def.name}`)) return false;
      return put(w, host);
    }
    if (rd.form === 'equip_to' && rd.gen) {
      // P25c: target wearers (Equipment / Aura of rd.wKinds, yours or anyone's; one, up to one or any number) onto a target
      // creature or a named one (the card itself, "that creature", "it"). Each target is checked again on resolution
      // (608.2b); a wearer that can't go there stays where it is (701.3b). The wearer's controller does not change.
      const wk = rd.wKey || (rd.wKey = Object.freeze({ op: 'attach', part: 'wearer' }));
      const kindOk = o => rd.wKinds.some(k => (k === 'equipment' ? o.def.isEquipment : o.def.isAura));
      const wPool = rd.wWhose === 'you' ? g.bf : g.bf.concat(g.foreignBf());
      const onOk = o => rd.wOn !== 'your_creature' || !!(o.attachedTo && o.attachedTo.zone === 'battlefield' && (o.attachedTo.home || g) === g && g.isCreature(o.attachedTo));   // T65 (Halvar)
      const wc = () => wPool.filter(o => o.zone === 'battlefield' && kindOk(o) && onOk(o) && legalTarget(g, o, ctx));
      const named = () => {
        if (rd.host === 'self') return ctx.src && ctx.src.zone === 'battlefield' ? ctx.src : null;
        const last = (ctx.last || []).find(o => o && o.zone === 'battlefield' && (o.home || g).isCreature(o));
        const evo = ctx.evt && ctx.evt.obj && ctx.evt.obj.zone === 'battlefield' && (ctx.evt.obj.home || g).isCreature(ctx.evt.obj) ? ctx.evt.obj : null;
        const me = ctx.src && ctx.src.zone === 'battlefield' && (ctx.src.home || g).isCreature(ctx.src) ? ctx.src : null;
        return rd.host === 'that' ? evo || last : last || evo || me;
      };
      const hPool = rd.whose === 'you' ? g.bf : g.bf.concat(g.foreignBf());
      const hc = () => hPool.filter(o => o.zone === 'battlefield' && (o.home || g).isCreature(o) && (!rd.hq || o.attacking) && legalTarget(g, o, ctx));
      const ws = chosen(g, wk, ctx, () => { const c = wc(); return c.length ? g.pilot.chooseWearers(g, c, rd.wN, { src: ctx.src, min: rd.upToW ? 0 : 1 }) : []; });
      if (ctx.announcing && ctx.announced) ctx.announced.add(wk);
      const hs = rd.host === 'target' ? chosen(g, e, ctx, () => { const c = hc(); return c.length ? g.pilot.chooseCreatures(g, c, 1, 'attach', ctx).slice(0, 1) : []; }) : null;
      if (ctx.announcing) return false;
      const host = rd.host === 'target' ? (hs || []).find(o => hc().includes(o)) : named();
      if (!host) { if (rd.host !== 'target') g.note('    attach: the creature is gone, nothing is attached'); return false; }
      const legal = wc();
      const wear = ((ctx.picked && ctx.picked.get(wk)) || ws || []).filter(o => o && legal.includes(o) && o !== host && fits(o, host));
      if (!wear.length) return false;
      if (rd.may && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, `Attach ${wear.map(o => o.def.name).join(', ')} to ${host.def.name}`)) return false;
      let any = false; for (const w of wear) any = put(w, host) || any;
      return any;
    }
    if (rd.form === 'any_to') {
      // T103 (read/attach.js 'any_to'): any number of its controller's Auras / Equipment (not targets: chosen as it resolves)
      // onto a target permanent / creature / player, or the trigger's own object. Each goes only where it may legally be
      // attached (an Equipment a creature, an Aura what its enchant line allows, a player only an Aura that enchants players);
      // the rest stay where they are (701.3b). The target is checked again on resolution (608.2b).
      const games = g.table ? g.table.games.filter(h => !h.eliminated) : [g];
      const pRef = h => (h === g ? { self: true } : { opp: g.livingOpps().find(p => p.game === h) });
      const permOk = o => !!o && o.zone === 'battlefield' && !o.phasedOut && (rd.kind !== 'creature' || (o.home || g).isCreature(o)) && (rd.whose !== 'you' || (o.home || g) === g) && legalTarget(g, o, ctx);
      const seatOk = h => rd.kind === 'permanent_or_player' && !!h && !h.eliminated && playerLegal(g, pRef(h), ctx.src);
      let host = null;
      if (rd.host === 'target') {
        const choose = () => {
          const perms = (rd.whose === 'you' ? g.bf : g.bf.concat(g.foreignBf())).filter(permOk), seats = games.filter(seatOk);
          const pick = perms.length || seats.length ? g.pilot.chooseAttachHost(g, perms, seats, ctx.src) : null;
          (ctx.anyTo = ctx.anyTo || new Map()).set(e, pick && (perms.includes(pick) || seats.includes(pick)) ? pick : null);
        };
        if (ctx.announcing) { if (!(ctx.anyTo && ctx.anyTo.has(e))) { choose(); if (ctx.announced) ctx.announced.add(e); } return false; }
        if (!(ctx.anyTo && ctx.anyTo.has(e))) choose();
        host = ctx.anyTo.get(e);
        if (!host) { g.note('    attach: no permanent or player to attach to'); return false; }
        if (host.you ? !seatOk(host) : !permOk(host)) { g.note(`    attach: ${host.you ? host.name || 'that player' : host.def.name} is no longer a legal target`); return false; }
      } else {
        if (ctx.announcing) return false;
        const evo = ctx.evt && ctx.evt.obj && ctx.evt.obj.zone === 'battlefield' ? ctx.evt.obj : null;
        host = rd.host === 'self' ? ctx.src : rd.host === 'that' ? evo : evo || (ctx.last || []).find(o => o && o.zone === 'battlefield') || ctx.src;
        if (!host || host.zone !== 'battlefield') { g.note('    attach: the permanent is gone, nothing is attached'); return false; }
      }
      const kindOk = o => rd.wKinds.some(k => (k === 'equipment' ? o.def.isEquipment : o.def.isAura));
      const can = w => (host.you ? !!w.def.isAura && enchantsPlayerDef(w.def) && w.enchantsPlayer !== host && (!enchantsOppDef(w.def) || host !== g) : w.attachedTo !== host && fits(w, host));
      const cands = g.bf.filter(o => o.zone === 'battlefield' && o !== host && kindOk(o) && can(o));
      if (!cands.length) return false;
      const ws = g.pilot.chooseWearers(g, cands, Infinity, { src: ctx.src, min: 0, anyNumber: true, host }) || [];
      let any = false;
      for (const w of ws.filter(o => cands.includes(o) && o.zone === 'battlefield' && can(o))) {
        if (host.you) { w.attachedTo = null; w.enchantsPlayer = host; w.ts = require('./blank').stamp(g); if (g.table) g.table.curses = true; g.dirty(); g.note(`    attach ${w.def.name} to ${host === g ? 'its controller' : host.name || 'an opponent'}`); any = true; }
        else { if (w.enchantsPlayer) w.enchantsPlayer = null; any = put(w, host) || any; }
      }
      return any;
    }
    if (rd.form === 'equip_to') {
      // two targets (Brass Squire): an Equipment you control, and the creature it goes onto; both chosen as it goes on the stack
      const wk = rd.wKey || (rd.wKey = Object.freeze({ op: 'attach', part: 'equipment' }));
      const eqs = g.bf.filter(o => o.zone === 'battlefield' && o.def.isEquipment && legalTarget(g, o, ctx));
      const ws = chosen(g, wk, ctx, () => { const c = eqs.filter(o => !o.attachedTo).concat(eqs.filter(o => o.attachedTo)); return c.slice(0, 1); });
      if (ctx.announcing && ctx.announced) ctx.announced.add(wk);
      const w0 = (ctx.picked && ctx.picked.get(wk) || ws || [])[0];
      const pool = rd.whose === 'you' ? g.bf : g.bf.concat(g.foreignBf());
      const cands = pool.filter(o => o.zone === 'battlefield' && (o.home || g).isCreature(o) && !RAT.cantEquip(o) && legalTarget(g, o, ctx));
      const hs = chosen(g, e, ctx, () => { const c = cands.filter(o => !w0 || o !== w0.attachedTo); return c.length ? g.pilot.chooseCreatures(g, c, 1, 'attach', ctx).slice(0, 1) : []; });
      if (ctx.announcing) return false;
      const w = (ctx.picked && ctx.picked.get(wk) || ws || []).find(o => o && o.zone === 'battlefield' && (o.home || g) === g), host = (hs || []).find(o => cands.includes(o));
      if (!w || !host || !fits(w, host)) return false;
      return put(w, host);
    }
    if (ctx.announcing) return false;
    if (rd.form === 'player_random') {
      // a curse moves to another opponent of its controller's, at random (not a target)
      const w = ctx.src;
      if (!w || w.zone !== 'battlefield' || !w.enchantsPlayer) return false;
      const opts = g.livingOpps().map(p => p.game).filter(h => h && h !== w.enchantsPlayer && !h.eliminated);
      if (!opts.length) return false;
      const to = opts[Math.floor(g.rng() * opts.length)];
      w.enchantsPlayer = to; g.dirty();
      g.note(`    ${w.def.name} now enchants ${to.name || 'an opponent'}`);
      return true;
    }
    if (rd.form === 'self_host') {
      // "… onto the battlefield attached to this creature / to ~": the card with the ability wears it
      const w = (ctx.last || []).find(wearable) || (ctx.evt && wearable(ctx.evt.obj) ? ctx.evt.obj : null), h = ctx.src;
      if (!w || !h || h.zone !== 'battlefield' || !fits(w, h)) return false;
      if (rd.may && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, `Attach ${w.def.name} to ${h.def.name}`)) return false;
      return put(w, h);
    }
    if (rd.form === 'host') {
      // "[then] attach this Equipment / Aura to it / that creature": the object the ability just made or returned (Animate
      // Dead, Job select's Hero), else the trigger's object; not a target (no hexproof check).
      const w = wearer();
      if (!w || w.zone !== 'battlefield') return false;
      const last = (ctx.last || []).filter(o => o && o !== w && o.zone === 'battlefield' && (o.home || g).isCreature(o));
      const evo = ctx.evt && ctx.evt.obj && ctx.evt.obj !== w && ctx.evt.obj.zone === 'battlefield' ? ctx.evt.obj : null;
      const host = rd.host === 'that' ? evo || last[0] : last[0] || evo;
      if (!host || !fits(w, host)) return false;
      if (rd.may && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, `Attach ${w.def.name} to ${host.def.name}`)) return false;
      return put(w, host);
    }
    if (rd.form === 'was_attached') {
      // T29 (Zack Fair): an Equipment whose last host was this card, still unattached, onto "that creature" (the target named
      // before; ctx.last, else the first creature picked)
      if (ctx.announcing) return false;
      const src = ctx.src, eqs = g.bf.filter(o => o.zone === 'battlefield' && (o.def.isEquipment || o.def.types.has('equipment')) && !o.attachedTo && src && o.lastHost === src);
      const picked = [...(ctx.picked || new Map()).values()].flat().filter(o => o && o.zone === 'battlefield' && (o.home || g).isCreature(o));
      const host = (ctx.last || []).find(o => o && o.zone === 'battlefield' && (o.home || g).isCreature(o)) || picked[0];
      if (!eqs.length || !host) return false;
      const ok = eqs.filter(w => fits(w, host));
      if (!ok.length) return false;
      const w = ok.length === 1 ? ok[0] : (g.pilot.chooseCards(g, ok, 1, 'attach', `${src.def.name}: attach which Equipment to ${host.def.name}?`) || []).find(o => ok.includes(o)) || ok[0];
      return put(w, host);
    }
    if (rd.form === 'one_of_them') {
      // T29 (Gilgamesh): one of the Equipment just put onto the battlefield, onto a creature of yours of that subtype
      if (ctx.announcing) return false;
      const ws = (ctx.enteredWay || ctx.putWay || ctx.last || []).filter(o => o && wearable(o) && (o.def.isEquipment || o.def.types.has('equipment')) && !g.isForeign(o));
      const hosts = g.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && g.isCreature(o) && !g.isForeign(o) && (!rd.hostSub || F.hasSub(g, o, rd.hostSub[0].toUpperCase() + rd.hostSub.slice(1)) || F.hasSub(g, o, rd.hostSub)));
      if (!ws.length || !hosts.length) return false;
      if (rd.may && ctx.mayYesFor !== e && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, `Attach one of ${ws.map(o => o.def.name).join(', ')} to a ${rd.hostSub || 'creature'} you control`)) return false;
      const w = ws.length === 1 ? ws[0] : (g.pilot.chooseCards(g, ws, 1, 'attach', `${ctx.src ? ctx.src.def.name + ': a' : 'A'}ttach which Equipment?`) || []).find(o => ws.includes(o)) || ws[0];
      const hs = hosts.filter(o => fits(w, o));
      if (!hs.length) return false;
      const host = (g.pilot.chooseCreatures(g, hs, 1, 'attach', ctx) || []).find(o => hs.includes(o)) || hs[0];
      return put(w, host);
    }
    if (rd.form === 'made_to_yours') {
      // T11: "attach it to a creature you control": chosen as it resolves, not targeted
      if (ctx.announcing) return false;
      const w = (ctx.last || []).find(wearable);
      if (!w || w.zone !== 'battlefield') return false;
      const cands = g.bf.filter(o => o !== w && !o.phasedOut && g.isCreature(o) && !g.isForeign(o) && fits(w, o));
      if (!cands.length) return false;
      if (rd.may && ctx.mayYesFor !== e && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, `Attach ${w.def.name} to a creature you control`)) return false;
      const host = (g.pilot.chooseCreatures(g, cands, 1, 'attach', ctx) || []).find(o => cands.includes(o)) || cands[0];
      return put(w, host);
    }
    if (rd.form === 'eq_to_host') {
      // "you may attach an Equipment you control to it": the creature the ability just made or named; the Equipment is this
      // player's choice as it resolves (the one doing the most where it is now: an unattached one first)
      const last = (ctx.last || []).filter(o => o && o.zone === 'battlefield' && (o.home || g).isCreature(o));
      const evo = ctx.evt && ctx.evt.obj && ctx.evt.obj.zone === 'battlefield' ? ctx.evt.obj : null;
      const host = last[0] || evo;
      const eqs = g.bf.filter(o => o.zone === 'battlefield' && o.def.isEquipment && o.attachedTo !== host);
      const w = eqs.filter(o => !o.attachedTo)[0] || eqs[0];
      if (!host || !w || !fits(w, host)) return false;
      if (rd.may && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, `Attach ${w.def.name} to ${host.def.name}`)) return false;
      return put(w, host);
    }
    return skip(g, ctx, 'attach: form ' + rd.form);
  },
  play_from_zone(g, e, ctx) {
    const rd = RPZ.of(e, ctx.rec && ctx.rec.a, ctx.src && ctx.src.def);
    if (rd.form === 'reveal_pick') return ctx.announcing ? false : pickLooked(g, e, Object.assign({}, rd.pk, { form: rd.pk.pick, may: rd.pk.pickMay }), ctx);   // T130: "put all <kind> cards revealed this way into your hand" (read/reveal.js)
    const f = Object.assign({}, e.target && e.target.object, { zone: null, controller: null });
    const ff = Object.assign({}, f, { text: null });
    const from = e.zone_from, to = e.zone_to;
    // what this puts is the "it" of the effects after it: when it puts nothing, nothing earlier is "it" (Cauldron Dance's
    // "Its controller sacrifices it" after an empty "you may put a creature card from your hand")
    if (!ctx.announcing && to === 'battlefield' && from === 'hand' && rd.form === 'put') ctx.last = [];
    switch (rd.form) {
      case 'none': return false;
      case 'by': return false;                       // another part's or keyword's code does it (rd.by)
      case 'manifest': return manifestOf(g, e, ctx, rd);
      case 'self_command': {
        // "Put Derevi onto the battlefield from the command zone" (an ability that works from the command zone, P11)
        if (ctx.announcing || !ctx.src || ctx.src.zone !== 'command') return false;
        g.note(`    put ${ctx.src.def.name} onto the battlefield from the command zone`);
        g.move(ctx.src, to || 'battlefield');
        return true;
      }
      case 'gy_choose_cast': {
        // "Choose target nonland permanent card in your graveyard. If you haven't cast a spell this turn, you may cast that card."
        // (Conduit of Worlds): targeted as the ability goes on the stack (announce); cast on resolution (608.2g) for its cost.
        const cands = () => g.you.graveyard.filter(o => o !== ctx.src && (!rd.permOnly || (o.def.isPermanent && !o.def.isLand)) && F.matches(g, ff, o, ctx.src));
        const pick = chosen(g, e, ctx, () => (g.pilot.chooseCards(g, cands(), 1, 'stack', `${ctx.src ? ctx.src.def.name + ': c' : 'C'}hoose target card in your graveyard`) || []).slice(0, 1));
        if (ctx.announcing) return false;
        const o = (pick || []).find(x => x && x.zone === 'graveyard' && g.you.graveyard.includes(x));
        if (!o) return false;
        if (g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, 'You may cast ' + o.def.name + ' from your graveyard')) return false;
        const info = g.castable(o, 'hand');
        if (!info) { g.note(`    can't cast ${o.def.name} now`); return false; }
        g.note(`    cast ${o.def.name} from the graveyard`);
        g.cast(o, info);
        return true;
      }
      case 'extra_land': return extraLandThisTurn(g, e, ctx, rd.n);
      case 'return':
        // the second half of a blink: the cards the exile before it took come back (reanimate reads "under its owner's
        // control", "tapped", "at the beginning of the next end step")
        if (rd.ifExiled && !(ctx.exiled || []).length) return false;
        return OPS.reanimate(g, Object.assign({}, e, { op: 'reanimate', zone_from: 'exile' }), ctx);
      case 'put': return putOf(g, e, ctx, rd, f);
      case 'owner_put': case 'each_put_hand': return false;   // runList does these (the other player acts)
      case 'commander': {
        if (ctx.announcing) return false;
        const c = g.commander;
        if (!c || c.zone !== 'command') return false;
        if (rd.put) {
          g.note(`    put ${c.def.name} onto the battlefield from the command zone`); g.move(c, 'battlefield');
          if (rd.haste) c.sick = false;
          if (rd.backEnd) later(g, ctx, 'end', () => { if (c.zone === 'battlefield') { g.note(`${c.def.name} returns to the command zone`); g.move(c, 'command'); } });
          return true;
        }
        if (rd.free) { const info = g.castable(c, 'free'); if (info) { g.cast(c, info); return true; } }
        return false;
      }
      case 'static': return false;                   // a standing permission: rules.js classifyStatic / Game#castFromOptions
      case 'cast_now': return castNow(g, e, ctx, rd, ff);
      case 'exiled_with': {
        // "Until end of turn, you may cast a creature spell from among cards exiled with this artifact" (Serpent's Soul-Jar)
        if (ctx.announcing) return false;
        // P15c: cards exiled with it from another player's graveyard (King Narfi's Betrayal) are cast through a stand-in here
        const pool = (g.table ? g.table.games : [g]).flatMap(h => h.you.exile.filter(o => o.exiledWith === ctx.src && !o.def.isLand && F.matches(h, ff, o, ctx.src)).map(o => (h === g ? o : g.borrow(h, o, 'quiet')))).filter(Boolean);
        const grp = {};
        for (const o of pool) grant(g, o, rd, ctx, rd.oneOf ? grp : null);
        if (pool.length) g.note(`    may cast ${rd.oneOf ? 'one of ' : ''}${pool.map(o => o.def.name).join(', ')} from exile`);
        return pool.length > 0;
      }
      case 'permit': case 'permit_one': {
        if (ctx.announcing) return false;
        let pool = (ctx.last || []).filter(o => o && (o.zone === 'exile' || (o.zone === 'graveyard' && from === 'graveyard')));
        // "Choose an exiled card an opponent owns with a void counter on it" (Dauthi Voidwalker; read/play_from_zone.js chooseExiled):
        // one card from the opponents' exile, chosen as it resolves
        if (rd.chooseExiled && g.table) {
          const cands = g.table.games.filter(h => h !== g && !h.eliminated).flatMap(h => h.you.exile.filter(o => ((o.counters || {})[rd.chooseExiled.counter] || 0) > 0));
          const val = o => (o.def.isLand ? 0.5 : o.def.mv || 0);
          const one = cands.length ? ((g.pilot.chooseCards ? g.pilot.chooseCards(g, cands.slice().sort((a, b) => val(b) - val(a)), 1, null, `${ctx.src ? ctx.src.def.name + ': c' : 'C'}hoose the exiled card you may play`) : null) || []).filter(o => cands.includes(o))[0] || cands.slice().sort((a, b) => val(b) - val(a))[0] : null;
          pool = one ? [one] : [];
        }
        // "Exile the top card of your library. You may play that card …" when the exile found nothing: nothing to play.
        if (!pool.length) return false;
        if (rd.form === 'permit_one') {
          // "Pay life equal to its mana value rather than paying its mana cost" (Nashi): one of them, for life
          const land = pool.find(o => o.def.isLand);
          const spell = pool.filter(o => !o.def.isLand && g.pilot.priority(g, o) > 0 && (!rd.lifeCost || g.you.life > o.def.mv + 10)).sort((a, b) => b.def.mv - a.def.mv)[0];
          if (spell && rd.lifeCost) { const info = g.castable(spell, 'free'); if (info) { g.note(`    pay ${spell.def.mv} life`); g.loseLife(spell.def.mv); g.cast(spell, info); return true; } }
          if (rd.lifeCost) { const one = spell || land; if (one) { grant(g, one, Object.assign({}, rd, { dur: rd.dur || 'turn' }), ctx); return true; } return false; }
          // T80: "Until your next end step, you may play one of those cards" (Unlucky Witness, Flameskull): every one of them is
          // playable for that long; playing one ends the rest (a play group, Game#cast / Game#playLand)
          const grp = {}; for (const o of pool) grant(g, o, rd, ctx, grp);
          g.note(`    may ${rd.verb || 'play'} one of ${pool.map(o => o.def.name).join(', ')} ${DUR_WORDS[rd.dur] || ''}`.trimEnd());
          return true;
        }
        // "choose one of them. You may play that card this turn" (Party Thrasher): the chooser picks one
        if (rd.chooseOne && pool.length > 1) { const one = (g.pilot.chooseCards(g, pool, 1, null, `${ctx.src ? ctx.src.def.name + ': c' : 'C'}hoose the card you may play`) || []).filter(o => pool.includes(o))[0] || pool[0]; pool.splice(0, pool.length, one); }
        // P15c: "its owner may play it": the permission is the owner's, on the card in the owner's exile
        if (rd.owner) {
          for (const o of pool) { const h = o.home || g; grant(h, o, rd, ctx); o.playMore = rd.costMore && (!rd.costMoreOpp || h !== g) ? rd.costMore : 0; }
          g.note(`    ${pool.map(o => o.def.name).join(', ')}: its owner may ${rd.verb} it ${DUR_WORDS[rd.dur] || ''}`.trimEnd());
          return true;
        }
        // a card in another player's exile (Hostage Taker's creature) is played through a stand-in in this player's exile
        const mine = pool.map(o => (o.home && o.home !== g && o.zone === 'exile' ? g.borrow(o.home, o, 'quiet') : o)).filter(Boolean);
        const grp = rd.oneOf ? {} : null;
        // P15d: "until you exile another card with this artifact" (Unstable Amulet): the earlier card's permission ends now
        if (rd.untilNext && ctx.src) for (const x of g.you.exile) if (x.playUntilNext === ctx.src && !mine.includes(x)) { x.playableUntil = 0; x.playUntilNext = null; }
        for (const o of mine) { grant(g, o, rd, ctx, grp); if (rd.untilNext) o.playUntilNext = ctx.src; }
        g.note(`    may ${rd.verb} ${mine.map(o => o.def.name).join(', ')} ${DUR_WORDS[rd.dur] || ''}`.trimEnd());
        return true;
      }
      case 'gy_target': {
        // "You may cast target Zombie creature card from your graveyard this turn" (Zul Ashur), "Choose target artifact card in
        // your graveyard. You may cast that card this turn." (Emry): that card, this turn, cast later for its mana cost and as
        // its type allows (Game#castFromOptions). Targeted as the ability goes on the stack; "choose" (Mission Briefing) on
        // resolution. The AI aims at the best one it could pay for.
        const pool = () => g.you.graveyard.filter(o => o !== ctx.src && !o.def.isLand && F.matches(g, ff, o, ctx.src));
        const pickOne = () => {
          const c = pool();
          if (g.pilot.chooseAnyTarget && g.table) return g.pilot.chooseCards(g, c, 1, null, `${ctx.src ? ctx.src.def.name + ': c' : 'C'}hoose a card you may cast from your graveyard this turn`).slice(0, 1);   // the person, at a live table
          const ok = c.filter(x => x.def.mv <= g.available() && g.pilot.priority(g, x) > 0).sort((a, b) => b.def.mv - a.def.mv);
          return (ok.length ? ok : c.slice().sort((a, b) => b.def.mv - a.def.mv)).slice(0, 1);
        };
        const pick = rd.chooseOnly ? null : chosen(g, e, ctx, pickOne);
        if (ctx.announcing) return false;
        const o = (rd.chooseOnly ? pickOne() : pick || [])[0];
        if (!o || o.zone !== 'graveyard') return false;
        o.gyCastUntil = g.turnSeq; o.gyCastTurn = g.table ? g.table.turnId() : null; o.gyExileAfter = !!rd.exileAfter;
        g.note(`    may cast ${o.def.name} from the graveyard this turn`);
        return true;
      }
      case 'gy_permit': {
        // P15b: "Mill a card. You may play that card this turn." (Tablet of Discovery): the cards the effect before it put into
        // the graveyard; a spell is cast later for its cost (Game#castFromOptions), a land played with the land play (gyLands)
        if (ctx.announcing) return false;
        const pool = [].concat(ctx.milled || ctx.last || []).filter(o => o && o.zone === 'graveyard' && g.you.graveyard.includes(o) && (rd.verb === 'play' || !o.def.isLand));
        if (!pool.length) return false;
        for (const o of pool) { o.gyCastUntil = g.turnSeq; o.gyCastTurn = g.table ? g.table.turnId() : null; o.gyPlayLand = o.def.isLand; }
        g.note(`    may ${rd.verb} ${pool.map(o => o.def.name).join(', ')} from the graveyard this turn`);
        return true;
      }
      case 'top_turn': {
        // T178 (Gwenom): until end of turn, play cards from the top of your library (spells paid with life when rd.life)
        if (ctx.announcing) return false;
        g.topTurn = { key: g.table ? g.table.turnId() : g.turnKey, life: !!rd.life, lands: !!rd.lands, src: ctx.src };
        g.dirty();
        g.note(`    until end of turn, may play cards from the top of the library${rd.life ? ' (spells paid with life)' : ''}`);
        return true;
      }
      case 'gy_turn_all': {
        // P15e: "Until end of turn, you may play lands and cast spells from your graveyard" (Yawgmoth's Will): this turn
        if (ctx.announcing) return false;
        g.gyAllTurn = g.table ? g.table.turnId() : g.turnKey;
        g.note(`    may play lands and cast spells from the graveyard this turn`);
        return true;
      }
      case 'gy_self_adventure': {
        // P15e: "you may cast it from your graveyard as an Adventure until the end of your next turn" (Mosswood Dreadknight): the
        // dead card, in this player's graveyard, its Adventure half (Game#castFromOptions casts it as 'back'); ends when it leaves
        if (ctx.announcing) return false;
        const o = ctx.src;
        if (!o || o.zone !== 'graveyard' || !g.you.graveyard.includes(o)) return skip(g, ctx, 'cast it from the graveyard as an Adventure: the card is not in your graveyard');
        o.gyAdvUntil = (g.turnSeq || 0) + 1;
        g.note(`    may cast ${o.def.name} from the graveyard as an Adventure until the end of your next turn`);
        return true;
      }
      case 'gy_one_turn': {
        // "You may cast a creature spell from your graveyard this turn" (Chainer): one card that fits, this turn, for its cost
        if (ctx.announcing) return false;
        (g.gyOneTurn = g.gyOneTurn || []).push({ seq: g.turnSeq, key: g.table ? g.table.turnId() : g.turnKey, f: ff, src: ctx.src, used: false, many: !!rd.many, kinds: rd.kinds || null, anyGy: !!rd.anyGy, exileAfter: !!rd.exileAfter });   // (T183: anyGy / exileAfter, The Great Work)   // P15e: many / kinds (Liliana, Untouched by Death)
        g.note(rd.anyGy ? `    may cast ${(rd.kinds || []).join(' and ')} spells from any graveyard this turn` : `    may cast a spell from the graveyard this turn`);
        return true;
      }
    }
    return skip(g, ctx, 'play/cast permission: ' + (rd.unread || e.text || `${from || '?'} → ${to || '?'}`).slice(0, 80));
  },
  // Extra turns (500.7) and additional upkeep steps: the reader's form (read/extra_turn.js e.rd).
  extra_turn(g, e, ctx) {
    const rd = e.rd || RXT.read(e, (ctx.rec && ctx.rec.a) || { text: ctx.abilityText || (ctx.spell && ctx.src && ctx.src.def.text) }, ctx.src && ctx.src.def) || {};
    if (rd.unread) { if (ctx.announcing) return false; return skip(g, ctx, 'extra turn: ' + String(rd.unread).slice(0, 80)); }
    // T42: "After that turn, that player takes an extra turn" (Emrakul): after the turn the gain_control before it controls
    if (rd.form === 'after_control') {
      if (ctx.announcing) return false;
      if (!ctx.turnCtl) return skip(g, ctx, 'extra turn: no controlled turn for "after that turn"');
      ctx.turnCtl.afterExtra += rd.n || 1;
      g.note(`    after that turn, ${ctx.turnCtl.target.name} takes an extra turn`);
      return true;
    }
    // T25: the gift's extra turn is given by gift.js give() (its record is removed by gift.js parse): never here
    if (rd.form === 'gift') { if (ctx.announcing) return false; return skip(g, ctx, 'extra turn: the gift\'s turn outside the gift (gift.js)'); }
    // T15: an additional beginning phase (500.8) goes into the turn being taken, right after its current phase
    if (rd.form === 'beginning') {
      if (ctx.announcing) return false;
      const act = (g.table && g.table.active) || g;
      if (!act.addPhases(Array(Math.min(rd.n || 1, 5)).fill('beginning'))) return skip(g, ctx, 'additional beginning phase: outside the turn\'s phases');
      g.note(`    an additional beginning phase after this phase${act !== g ? ' (' + act.name + '\'s turn)' : ''}`);
      return true;
    }
    let h = g;
    if (ctx.tpNow && !ctx.announcing) h = ctx.tpNow.self ? g : ctx.tpNow.opp && !ctx.tpNow.opp.dead ? ctx.tpNow.opp.game : null;   // runList: the player chosen on the stack
    else if (rd.who !== 'you') {
      const p = g.table ? chosenPlayer(g, e, ctx) : { self: true };
      if (ctx.announcing) return false;
      h = p && (p.self ? g : p.opp && !p.opp.dead ? p.opp.game : null);
    } else if (ctx.announcing) return false;
    if (!h || h.eliminated) return false;
    const n = rd.n === 'data' ? F.quantity(g, e.n, ctx, 1) : rd.n;
    if (n == null || !Number.isFinite(n)) return skip(g, ctx, 'extra turn count: ' + ((e.n && e.n.formula) || ''));
    if (rd.form === 'upkeep' && rd.after === 'phase') { const k = Math.min(n, 30); if (k <= 0) return false; if (!g.addPhases(Array(k).fill('upkeep'))) return skip(g, ctx, 'extra upkeep steps: outside the turn\'s phase list'); g.note(`    ${k > 1 ? k + ' additional upkeep steps' : 'an additional upkeep step'} after this phase`); return true; }
    if (rd.form === 'upkeep') { for (let i = 0; i < Math.min(n, 60) && !g.over; i++) { g.note('    an additional upkeep step'); g.emit('upkeep'); } return n > 0; }
    const k = Math.min(n, 5);
    h.you.extraTurns += k;
    if (g.table) for (let i = 0; i < k; i++) (g.table.extraOrder = g.table.extraOrder || []).push(h);   // the order extra turns were made in (Table#seatTurn)
    if (k > 0) g.note(`    ${h === g ? 'you take' : h.name + ' takes'} ${k > 1 ? k + ' extra turns' : 'an extra turn'} after this one`);
    return k > 0;
  },
  // Additional combat phases (500.8): the reader's form (read/extra_combat.js e.rd); Game#addPhases puts them in the turn
  // of the player whose turn it is, right after the current phase (or the one named).
  extra_combat(g, e, ctx) {
    const rd = e.rd || RXC.read(e, (ctx.rec && ctx.rec.a) || { text: ctx.abilityText || (ctx.spell && ctx.src && ctx.src.def.text) }, ctx.src && ctx.src.def) || {};
    if (rd.unread) { if (ctx.announcing) return false; return skip(g, ctx, 'extra combat: ' + String(rd.unread).slice(0, 80)); }
    if (ctx.announcing) return false;
    const ag = (ctx && ctx.removedFrom) || (g.table && g.table.active) || g;   // Illusionist's Gambit: the attacking player's turn
    if (rd.onlyIn && rd.yours && g.table && ag !== g) return false;   // (T5: "if it's YOUR combat phase": not another player's)
    if (rd.onlyIn === 'main' && !/^main/.test(ag.phase)) return false;
    if (rd.onlyIn === 'combat' && ag.phase !== 'combat') return false;
    if (rd.onlyIn === 'first_combat' && !(ag.phase === 'combat' && ag.combat && ag.combat.index === 0)) return false;
    const k = Math.min(rd.n || 1, 5), ph = [];
    for (let i = 0; i < k; i++) ph.push('combat');
    if (rd.main) ph.push('main');
    ag.extraCombats = (ag.extraCombats || 0) + k;          // (a turn driven combat by combat, outside Game#yourTurn, counts these)
    if (ag.phaseQ) ag.addPhases(ph, rd.where);
    ag.note(`    ${k > 1 ? k + ' additional combat phases' : 'an additional combat phase'}${rd.main ? ' and a main phase' : ''}${rd.where === 'after_main2' ? ' after the second main phase' : rd.where === 'after_first_combat' ? ' after the first combat' : ' after this phase'}`);
    return true;
  },
  // "You win the game" (104.2a; Table#declare, which an opponent's "can't win" stops). P26e: the reading is
  // read/win_game.js (e.rd); a condition in front of it was decided by runList / the trigger before this runs.
  win_game(g, e, ctx) {
    const rd = e.rd || RWG.read(e, (ctx.rec && ctx.rec.a) || { text: ctx.abilityText || (ctx.spell && ctx.src && ctx.src.def.text) }, ctx.src && ctx.src.def, true) || {};
    if (ctx.announcing) return false;
    if (rd.unread) return skip(g, ctx, 'win the game: ' + String(rd.unread).slice(0, 80));
    if (rd.instead) return false;                                   // a draw replacement: Game#draw (rules().labman)
    if (rd.who === 'highest') {
      // "the player with the highest life total wins the game. If two or more players are tied ..., the game is a draw" (104.4a)
      const live = g.table ? g.table.living() : [g];
      const top = Math.max(...live.map(h => h.you.life)), best = live.filter(h => h.you.life === top);
      if (best.length > 1) { if (g.table) g.table.drawGame(cardName(ctx) + ': tied for the highest life total'); return true; }
      best[0].win(cardName(ctx) + ': the highest life total');
      return true;
    }
    g.win(cardName(ctx) + ' wins the game');
    return true;
  },
  // "... loses the game" (104.3a-c): Table#eliminate, which a "can't lose the game" static stops. P26e: who loses is
  // read/lose_game.js's (e.rd): you, the player the event is about, a target player / opponent (chosen on the stack), each
  // opponent / player (who doesn't control ..., with exactly N life); "at the beginning of that turn's end step" (the extra
  // turn this made) / "your next end step" waits for that end step as a delayed trigger.
  lose_game(g, e, ctx) {
    const rd = e.rd || RLG.read(e, (ctx.rec && ctx.rec.a) || { text: ctx.abilityText || (ctx.spell && ctx.src && ctx.src.def.text) }, ctx.src && ctx.src.def, true) || {};
    if (rd.unread) { if (ctx.announcing) return false; return skip(g, ctx, 'lose the game: ' + String(rd.unread).slice(0, 80)); }
    let ps;
    if (rd.who === 'target_player' || rd.who === 'target_opponent') {
      const p = ctx.tpNow && !ctx.announcing ? ctx.tpNow : g.table ? chosenPlayer(g, e, ctx) : { opp: g.targetOpp() };
      if (ctx.announcing) return false;
      ps = !p ? [] : p.self ? [g] : p.opp && !p.opp.dead ? [p.opp.game || p.opp] : [];
    } else if (ctx.announcing) return false;
    else if (rd.who === 'you') ps = [g];
    else if (rd.who === 'that') { const o = thatOppOf(g, ctx) || g.thatOpp; ps = o && !o.dead ? [o.game || o] : []; }
    else if (rd.who === 'opps') ps = g.livingOpps().map(o => o.game || o);
    else if (rd.who === 'all') ps = [g].concat(g.livingOpps().map(o => o.game || o));
    else return skip(g, ctx, 'lose the game: who');
    const name = cardName(ctx);
    if (rd.pact) {
      // "At the beginning of your next upkeep, pay {2}{G}{G}. If you don't, you lose the game." A delayed trigger at this
      // player's next upkeep (603.7): pay the cost (the AI always does when it can; the person is asked), or lose.
      const cost = parseCost(rd.pact), src = ctx.src;
      later(g, ctx, 'yourUpkeep', () => {
        if (g.eliminated) return;
        const plan = g.planPay(cost);
        const pays = !!plan && (g.pilot.chooseMayPay ? !!g.pilot.chooseMayPay(g, { src, abilityText: 'pay ' + rd.pact + ". If you don't, you lose the game." }, { mana: rd.pact, life: 0 }) : true);
        if (pays) { g.pay(g.pilot.chooseMayPay && g.livePlan ? g.livePlan(cost, plan) : plan); g.note(`    ${g.name} pays ${rd.pact} (${name})`); return; }
        g.note(`    ${g.name} doesn't pay ${rd.pact}: loses the game (${name})`);
        g.lose(name + ': did not pay ' + rd.pact);
      });
      return true;
    }
    const go = () => {
      for (const h of ps) {
        if (!h.bf) { h.dead = true; g.checkOpp(h); continue; }          // a goldfish opponent
        if (h.eliminated || h.over && !h.table) continue;
        if (rd.lifeIs != null && h.you.life !== rd.lifeIs) continue;
        if (rd.notCtl && h.bf.some(o => rd.notCtl.some(t => { const [leg, ty] = /^legendary /.test(t) ? [true, t.slice(10)] : [false, t]; return (!leg || o.def.isLegendary) && (ty === 'creature' ? h.isCreature(o) : o.def.types && o.def.types.has(ty)); }))) continue;
        g.note(`    ${h === g ? g.name : h.name} loses the game (${name})`);
        h.lose(name + ': loses the game');
      }
    };
    if (rd.when === 'that_turn_end' || rd.when === 'your_next_end') {
      // the extra turn this made is the next turn this player takes (500.7); "your next end step" is this player's next one
      const made = g.turnSeq || 0, want = made + (g.table && g.table.active !== g ? 1 : 0), text = 'At the beginning of ' + (rd.when === 'that_turn_end' ? "that turn's end step" : 'your next end step') + ', you lose the game';
      const src = ctx.src;
      const f = () => { if (rd.when === 'that_turn_end' ? !(g.extraTurnNow && (g.turnSeq || 0) > made) : (g.turnSeq || 0) < want) { g.endStep.push(f); return; } g.queueDelayed(src, text, { run: go }); };
      g.endStep.push(f);
      g.note(`    ${g.name} will lose the game at the beginning of ${rd.when === 'that_turn_end' ? "that turn's" : 'their next'} end step`);
      return true;
    }
    go();
    return ps.length > 0;
  },
  // "You can't lose the game this turn and your opponents can't win the game this turn" (a spell: Angel's Grace, Everybody
  // Lives!): a ban until the turn ends, read by Table#cantLose / #cantWin. A permanent's "can't lose" is a static (those
  // read the same fields, read/cant_lose.js). Worship's floor is the prevent_damage part's (form 'by').
  cant_lose(g, e, ctx) {
    const rd = e.rd || RCL.read(e, (ctx.rec && ctx.rec.a) || { text: ctx.abilityText || (ctx.spell && ctx.src && ctx.src.def.text), kind: 'static' }, ctx.src && ctx.src.def) || {};
    if (ctx.announcing) return false;
    if (rd.unread) return skip(g, ctx, "can't lose the game: " + String(rd.unread).slice(0, 80));
    if (rd.form !== 'static' || !rd.turn || !g.table) return false;
    const seats = w => new Set(w === 'you' ? [g.seat] : w === 'opps' ? g.table.living().filter(h => h !== g).map(h => h.seat) : w === 'all' ? g.table.living().map(h => h.seat) : []);
    (g.table.loseBans = g.table.loseBans || []).push({ turn: g.table.turnId(), lose: seats(rd.who), win: seats(rd.noWin), name: cardName(ctx) });
    g.note(`    ${rd.who ? (rd.who === 'you' ? g.name + " can't" : rd.who === 'all' ? "players can't" : "opponents can't") + ' lose the game this turn' : ''}${rd.who && rd.noWin ? '; ' : ''}${rd.noWin ? (rd.noWin === 'opps' ? "opponents can't" : rd.noWin === 'all' ? "players can't" : g.name + " can't") + ' win the game this turn' : ''}`);
    return true;
  },

  // "Copy that spell": a copy goes on the stack above the original (copyStackSpell). P21: every wording decision is
  // read/copy_spell.js's (e.rd); this reads fields only.
  copy_spell(g, e, ctx) {
    if (e.rdPrep) return prepareSelf(g, ctx);   // K4: "this creature becomes prepared" filed as its reminder (read/keyword.js SPECIAL.prepared)
    const rd = RD_CPS.read(e, ctx.rec ? ctx.rec.a : null, ctx.src && ctx.src.def) || { form: 'unread', unread: String(e.text || '') };
    if (rd.form === 'by' || rd.form === 'noop') return false;          // the next clause's / that mechanic's own code
    // "You may copy the exiled card. If you do, you may cast the copy without paying its mana cost" (Isochron Scepter): the
    // card exiled with this permanent; the copy is cast (a cast: cast triggers, storm count), and ceases to exist when it
    // leaves the stack (Game#castCopyOf). Whether to cast it is asked there (pilot.mayCast).
    if (rd.form === 'cast_copy') {
      if (ctx.announcing || !ctx.src) return false;
      // of 'exiled_with': the card exiled with this permanent; of 'last': one the earlier clause exiled, each cast once
      const done = ctx.castCopied || (ctx.castCopied = new Set());
      const ex = rd.of === 'carried' ? (ctx.carried ? (ctx.exiled || []).filter(o => o && o.zone === 'exile') : []) : rd.of === 'last' ? (ctx.last || []).filter(o => o && o.zone === 'exile' && !done.has(o)) : (g.table ? g.table.games : [g]).flatMap(h => h.you.exile).filter(o => o.exiledWith === ctx.src || ctx.src.imprinted === o);
      if (rd.all) { let any = false; for (const c of ex) { if (g.over) break; done.add(c); any = g.castCopyOf(c, ctx.src.def.name) || any; } if (!ex.length) g.note('    no exiled card: nothing to copy'); return any; }   // T26 (Arcane Bombardment): each one, each copy cast or not
      const card = ex.length > 1 ? (g.pilot.chooseCards(g, ex, 1, 'copy') || [])[0] || ex[0] : ex[0];
      if (!card) { g.note('    no exiled card: nothing to copy'); return false; }
      done.add(card);
      return g.castCopyOf(card, ctx.src.def.name);
    }
    if (rd.form === 'unread') { if (!ctx.announcing) g.skip(cardName(ctx), 'copy: ' + String(rd.unread).slice(0, 90)); return false; }
    // T178 (Bonus Round): "until end of turn, whenever a player casts an instant or sorcery spell, that player copies it": a delayed
    // trigger of this spell's controller for the rest of the turn (603.7c, an emblem-like source), heard on every player's casts
    if (rd.form === 'turn_watch') {
      if (ctx.announcing) return false;
      const kind = rd.kinds.join(' or ');
      const text = 'Whenever a player casts an ' + kind + ' spell, that player copies it and may choose new targets for the copy.';
      const eff = { op: 'copy_spell', target: { who: 'any' }, text: 'That player copies it and may choose new targets for the copy.' };
      const a = { kind: 'triggered', trigger: { event: 'cast_spell', subject: { types: rd.kinds.slice() }, controller_scope: 'any' }, effects: [eff], text, rdTurnWatch: true };
      g.addEmblem({ text, from: cardName(ctx), effects: [eff], until: 'eot', trigger: { a } }, null);
      g.note('    until end of turn, each ' + kind + ' spell a player casts is copied by that player');
      return true;
    }
    // T151: "copy the next instant or sorcery spell you cast this turn when you cast it" (read/copy_spell.js form 'next'): a
    // delayed triggered ability for the rest of the turn, used once (603.7c), the turn-long trigger source turnWhen makes
    if (rd.form === 'next') {
      if (ctx.announcing) return false;
      const kind = rd.kinds ? (rd.kinds[0] === 'instant' ? 'an ' : 'a ') + rd.kinds.join(' or ') + ' spell' : 'a spell';
      const text = 'Whenever you cast ' + kind + (rd.mvLe != null ? ' with mana value ' + rd.mvLe + ' or less' : '') + ', copy that spell. You may choose new targets for the copy.';
      const eff = { op: 'copy_spell', target: { who: 'you' }, text: 'Copy that spell. You may choose new targets for the copy.' };
      const em = g.addEmblem({ text, from: cardName(ctx), effects: [eff], until: 'eot', trigger: { a: { kind: 'triggered', trigger: { event: 'cast_spell', subject: { or_self: true }, controller_scope: 'you' }, effects: [eff], text } } }, null);
      em.obj.def.triggers[0].once = true;
      g.note('    the next ' + kind.replace(/^an? /, '') + ' cast this turn is copied');
      return true;
    }
    const T = g.table;
    if (!T && rd.src === 'target') return false;
    const fits = it => it && it.ctx !== ctx && it.obj !== ctx.src && T.stack.includes(it) && cpFits(rd, it, g);
    let items = [];
    if (rd.src === 'target') {
      // chosen as it goes on the stack (601.2c); a copy of a spell may be copied too (the AI prefers the spell itself, and
      // never a copier: a chain of copies of copiers never ends)
      const picks = chosen(g, e, ctx, () => {
        const cs = T.stack.slice().reverse().filter(fits);
        if (rd.nTargets === 'any') return g.pilot.chooseCopySpells ? g.pilot.chooseCopySpells(g, cs, ctx.src) : cs.filter(x => x.g === g && !x.copy);
        const sp = cs.filter(x => x.kind === 'spell'), ab = cs.filter(x => x.kind === 'ability');
        const x = sp.length && g.pilot.chooseCopySpell ? g.pilot.chooseCopySpell(g, sp, ctx.src) : ab.length && g.pilot.chooseCopyAbility ? g.pilot.chooseCopyAbility(g, ab, ctx.src) : (sp[0] || ab[0]);
        return x && cs.includes(x) ? [x] : [];
      });
      if (ctx.announcing) return false;
      items = picks.filter(fits);
    } else {
      if (ctx.announcing) return false;
      if (rd.src === 'self') items = [{ kind: 'spell', g, obj: ctx.src, ctx, self: true }];
      else if (rd.src === 'tempted') { const it = ctx.temptItem; items = it && T && T.stack.includes(it) ? [it] : []; }   // T66: the spell the offer named
      else if (rd.src === 'all' && T) { const mine = k => rd.what.includes(k) ? T.stack.filter(x => x.g === g && x.ctx !== ctx && !x.manaAbility && x.kind === k) : []; items = mine('spell').concat(mine('ability')); }
      else if (rd.src === 'evt') {
        const ev = ctx.evt || {};
        // (no table, no stack: a goldfish game's spell being cast is the event's object, still on the stack)
        let it = !T ? (ev.obj && ev.obj.zone === 'stack' ? { kind: 'spell', g, obj: ev.obj, ctx: {} } : null) : T.stack.find(x => (ev.obj && x.obj === ev.obj && x.kind === 'spell') || (ev.itemCtx && x.ctx === ev.itemCtx));
        // an ability just activated (Rings of Brighthearth, Illusionist's Bracers): the newest ability of that source on the stack
        // T178: "copy that ability" of a trigger the watcher heard (Firebender Ascension, evt.watch): that trigger on the stack only
        if (!it && T && ev.watch) it = T.stack.slice().reverse().find(x => x.kind === 'ability' && x.q && x.q.rec === ev.watch.rec && x.q.src === ev.watch.src) || null;
        else if (!it && rd.abilities && T) it = T.stack.slice().reverse().find(x => x.kind === 'ability' && x.g === g && !x.manaAbility && (!ev.obj || x.src === ev.obj) && x.ctx !== ctx);
        if (it && cpFits(Object.assign({}, rd, { ctl: null }), it, g)) items = [it];
      }
    }
    if (!items.length) return false;
    // T66: a tempting offer's copy (Tempt with Mayhem): each opponent in turn order may copy the spell, the copy theirs (the AI
    // copies when it has a target that hurts only someone else: thatCopyWorth); ctx.tempted counts those who did
    if (rd.copier === 'tempt') {
      const it = items[0]; ctx.temptItem = it; ctx.tempted = 0;
      for (const p of g.livingOpps()) {
        const h = p.game; if (!h || h.eliminated) continue;
        const f = h.isHuman ? null : thatCopyWorth(h, it);
        const yes = h.isHuman ? !!(h.pilot.chooseMay && h.pilot.chooseMay(h, ctx, 'copy ' + (it.obj ? it.obj.def.name : 'that spell'))) : !!f;
        if (!yes) { h.note(`    ${h.name} does not copy ${it.obj ? it.obj.def.name : 'that spell'}`); continue; }
        ctx.tempted++;
        if (f) copyStackSpell(h, Object.assign({}, it, { g: h, ctx: Object.assign({}, it.ctx, { picked: f.picked, announced: f.announced, tpPick: f.tpPick, anyPick: f.anyPick, tpLast: undefined }) }), 1, null, { newTargets: 'keep' });
        else copyStackSpell(h, it, 1, null, { newTargets: 'may' });
      }
      return true;
    }
    // T21 (Chain of Smog / Acid / Vapor / Silence): the other player is the copier: asked whether to copy, the copy theirs
    if (rd.copier === 'that_player' || rd.copier === 'that_ctl') {
      if (rd.did && !ctx.prevDid) return false;
      let h = null;
      if (rd.copier === 'that_player') { const p = ctx.tpLast || (ctx.tpPick && [...ctx.tpPick.values()].pop()); h = p ? (p.self ? g : p.opp && !p.opp.dead ? p.opp.game : null) : null; }
      else { const o = aboutObj(ctx); h = o && o.def ? (o.zone === 'battlefield' ? o.home || g : (o.lki && o.lki.g) || o.home || null) : null; }
      if (!h || h.eliminated) { g.skip(cardName(ctx), 'copy: the copier (' + rd.copier + ') not found'); return false; }
      if (!(h.pilot.chooseMay ? h.pilot.chooseMay(h, ctx, 'copy ' + cardName(ctx)) : false)) { g.note(`    ${h.name} does not copy ${cardName(ctx)}`); return false; }
      return copyStackSpell(h, items[0], 1, null, { newTargets: rd.newTargets }) || false;
    }
    // T26 copier 'that': the player the spell named (its target player, or the controller of the permanent it removed: Chain
    // of Vapor's "that permanent's controller ... If the player does, they may copy this spell"); that player is asked
    let cp = g;
    if (rd.copier === 'caster') { cp = items[0] && items[0].g; if (!cp || cp.eliminated) return false; }   // T178: the player who cast it (Bonus Round)
    if (rd.copier === 'that') {
      const tp = (ctx.tpPick && [...ctx.tpPick.values()].filter(Boolean).pop()) || ctx.tpLast;   // (a copy's: its own target player)
      cp = rd.thatIs === 'removed_controller' ? ctx.thatController || null : rd.thatIs === 'target_player' ? (tp && tp.self ? g : tp && tp.opp && tp.opp.game ? tp.opp.game : null) : null;
      if (!cp) { g.skip(cardName(ctx), 'copy: no player for "that player" (' + String(rd.words).slice(0, 60) + ')'); return false; }
      if (cp.eliminated) return false;
    }
    let aiAims = null;   // (an AI copier's new targets, chosen as it decides: thatCopyWorth)
    if (rd.copier === 'that' && cp !== g && !cp.isHuman) {
      aiAims = items.map(it => thatCopyWorth(cp, it));
      if (!aiAims.every(Boolean)) { cp.note(`    ${cp.name} does not copy ${ctx.src ? ctx.src.def.name : 'it'}`); return false; }
    }
    if (rd.may && cp.pilot.chooseMay && !cp.pilot.chooseMay(cp, ctx, 'copy ' + items.map(x => (x.obj ? x.obj.def.name : x.label || 'that ability')).join(', '))) return false;
    if (rd.once && ctx.src) { const key = T ? T.turnId() : g.turnKey; if (ctx.src.copyOnce === key) return false; ctx.src.copyOnce = key; }
    let aims = null, n;
    if (rd.n.k === 'fixed') n = rd.n.n;
    else if (rd.n.k === 'commander') n = g.you.commanderCasts || 0;
    else if (rd.n.k === 'tempted') n = 1 + (ctx.tempted || 0);   // T66
    else if (rd.n.k === 'storm_before') n = Math.max(0, (g.you.instSorcSpellsThisTurn || 1) - 1);
    else if (rd.n.k === 'per_creature') {
      // one copy for each other creature you control the spell could target, each copy aimed at a different one
      const it = items[0];
      aims = g.bf.filter(o => o !== ctx.src && g.isCreature(o) && legalTarget(g, o, Object.assign({}, it.ctx || {}, { pickMoves: null }))).slice(0, capOf(g, 'spellCopies', MAX_SPELL_COPIES));
      n = aims.length;
    } else n = rd.n.of === 'x' ? Math.max(0, ctx.x || 0) : F.quantity(g, e.n, ctx, 1);
    if (!n) return false;
    let any = false;
    for (const it of items) {
      if (it.kind === 'ability') { any = copyStackAbility(g, it, n, rd.newTargets) || any; continue; }
      const copiers = rd.copier === 'each_other' && T ? T.games.filter(h => h !== it.g && !h.eliminated) : [cp];
      if (aiAims) { const f = aiAims[items.indexOf(it)]; any = copyStackSpell(cp, Object.assign({}, it, { g: cp, ctx: Object.assign({}, it.ctx, { picked: f.picked, announced: f.announced, tpPick: f.tpPick, anyPick: f.anyPick, tpLast: undefined }) }), n, null, { newTargets: 'keep', except: rd.except, gains: rd.gains || e._cpGains }) || any; continue; }
      for (const h of copiers) any = copyStackSpell(h, it, n, null, { newTargets: rd.newTargets, except: rd.except, aims, gains: rd.gains || e._cpGains }) || any;
    }
    return any;
  },

  /**
   * Awaken N (702.113a), cast for its awaken cost: N +1/+1 counters on target land you control, and it becomes a 0/0
   * Elemental creature with haste that is still a land — for good (no duration). The land is chosen as the spell is cast.
   */
  awaken(g, e, ctx) {
    const pool = () => {
      const own = g.bf.filter(o => g.isLandObj(o) && !g.hasKw(o, 'shroud'));
      if (!own.length) return [];
      const pick = g.pilot.chooseAwakenLand ? g.pilot.chooseAwakenLand(g, own, ctx.src, e.n) : own[0];
      return [own.includes(pick) ? pick : own[0]];
    };
    const [land] = chosen(g, e, ctx, pool);
    if (ctx.announcing || !land) return false;
    if (land.zone !== 'battlefield' || (land.home || g) !== g || !g.isLandObj(land)) return false;      // no longer a land you control: an illegal target
    const n = Math.max(0, e.n | 0);
    g.addCounter(land, '+1/+1', n);
    land.animated = { p: 0, t: 0, kw: ['haste'], until: null, sub: 'elemental', awaken: true };
    (land.addedSubs = land.addedSubs || []).push({ sub: 'elemental', entry: land.bfEntries || 0, until: null });
    g.dirty();
    g.note(`    awaken ${n}: ${land.def.name} gets ${n} +1/+1 counter${n === 1 ? '' : 's'} and is a 0/0 Elemental creature with haste (still a land): ${g.chars(land).power}/${g.chars(land).toughness}`);
    return true;
  },
  modal(g, e, ctx) {
    if (!e.modes || !e.modes.options) return false;
    const rd = RMODAL.of(e, ctx.abilityText || (ctx.ability && ctx.ability.text) || '', ctx.src && ctx.src.def);
    if (RMODAL.blocked(e)) return skip(g, ctx, 'modal wording not read: ' + String(rd.unread || '').slice(0, 80));
    // T115 (read/modal.js 'pay_or_top', Sylvan Library): choose N cards in your hand drawn this turn; for each, pay the life
    // (only with that much life, 119.4) or put it on top of your library
    if (rd.form === 'pay_or_top') {
      if (ctx.announcing) return false;
      const now = g.table ? g.table.turnId() : g.turnKey, cands = g.you.hand.filter(o => o.drawnTid === now);
      const k = Math.min(rd.n, cands.length);
      if (!k) { g.note('    no card in hand drawn this turn'); return false; }
      const picks = (k === cands.length ? cands.slice() : (g.pilot.chooseDrawnBack ? g.pilot.chooseDrawnBack(g, cands, k, ctx.src) : cands.slice(-k))).filter(o => cands.includes(o)).slice(0, k);
      while (picks.length < k) picks.push(cands.find(o => !picks.includes(o)));
      for (const o of picks) {
        if (o.zone !== 'hand') continue;
        const pay = g.you.life >= rd.life && !!(g.pilot.choosePayLifeKeep && g.pilot.choosePayLifeKeep(g, o, rd.life, ctx.src));
        if (pay) { g.note(`    pays ${rd.life} life to keep a card`); g.loseLife(rd.life, { pay: true }); }
        else { g.move(o, 'library', { pos: 'top' }); if (g.you.library[0] !== o && g.you.library.includes(o)) { g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); } g.note('    puts a card on top of the library'); }
      }
      g.dirty();
      return true;
    }
    // T144 (read/modal.js 'villain', 701.56): each player facing the villainous choice picks one option as it resolves (each
    // opponent in turn order); the option runs with that player as "that player" / "they"
    if (rd.form === 'villain') {
      if (ctx.announcing) return false;
      const faces = rd.faces === 'each_opp' ? g.livingOpps() : [thatOppOf(g, ctx)].filter(p => p && !p.dead && p.game && !p.game.eliminated);
      if (!faces.length) { g.note('    no player faces the villainous choice'); return false; }
      let did = false; const tw = g.thatOpp;
      try { for (const p of faces) {
        const who = p.game, c2 = Object.assign(Object.create(ctx), { modesFor: who, modeChooser: p, tpLast: { opp: p } });
        if (rd.faces === 'each_opp') c2.evt = Object.assign({}, ctx.evt || {}, { opp: p, controller: 'opp' });   // ("that player" in a step trigger: side() / thatSeat read the event's player)
        const sub = Object.assign({}, e, { modes: Object.assign({}, e.modes, { legal: [0, 1], min: 1, max: 1, choose: 1, repeat: false, free: false, against: true, chooser: who, upTo: false }) });
        let i = Number([].concat(who.pilot.chooseModes(g, sub, c2) || [])[0]); if (i !== 0 && i !== 1) i = 0;
        g.note(`    ${who.name || 'an opponent'} chooses: ${String([].concat(e.modes.options[i]).map(x => x.text || x.op).join(', ')).slice(0, 80)}`);
        g.thatOpp = p; did = run(g, [].concat(e.modes.options[i]), c2) || did;
      } } finally { g.thatOpp = tw; }
      return did;
    }
    if (rd.form === 'by' && rd.first) return run(g, [].concat(e.modes.options[0]), rd.punish ? Object.assign(Object.create(ctx), { punishEither: rd.punish }) : ctx);   // (T27: the life loss with its way out, read/modal.js rd.punish)   // T3: one search, its zone chosen after (Dina's Guidance)
    // chosen on announcement at a table (700.2a); otherwise now. The modes run in printed order (picks are sorted), each
    // with its own targets: one whose targets are all gone does nothing, the others still resolve (608.2b).
    let picks = ctx.modePicks && ctx.modePicks.get(e), lists = ctx.modeLists && ctx.modeLists.get(e);
    if (picks && rd.at === 'resolve' && !ctx.announcing && picks.length === 1 && !(ctx.modeLists && ctx.modeLists.get(e))) {
      // a choice made as it resolves (608.2d) whose option named a target: the target was chosen as it was put on the
      // stack; the option is chosen now, aimed at that same target
      const was = picks[0], now = (pickModes(g, e, ctx) || [])[0];
      if (now != null && now !== was) {
        const from = e.modes.options[was].find(x => ctx.picked && ctx.picked.has(x)), to = e.modes.options[now].find(x => x && x.target && x.target.n_targets);
        if (from && to) { ctx.picked.set(to, ctx.picked.get(from)); ctx.announced.add(to); }
        picks = [now]; lists = [e.modes.options[now]];
      }
    }
    if (!picks) { picks = pickModes(g, e, ctx); lists = modeLists(e, picks); }
    if (!lists) lists = modeLists(e, picks);
    // T58: "You may A. If you do, B. Otherwise / If you don't, C." (rd.orElse): A did nothing, so you did not: C
    if (rd.orElse && !ctx.announcing && picks.length === 1 && picks[0] === 0) {
      const o0 = [].concat(e.modes.options[0]), o1 = [].concat(e.modes.options[1]);
      if (run(g, [o0[0]], ctx)) return (o0.length > 1 ? run(g, o0.slice(1), ctx) : false) || true;
      g.note(`    did not: ${rd.mayWords}`);
      const from = o0.find(x => ctx.picked && ctx.picked.has(x)), to = o1.find(x => x && x.target && x.target.n_targets && !(ctx.picked && ctx.picked.has(x)));
      if (from && to) { ctx.picked.set(to, ctx.picked.get(from)); if (ctx.announced) ctx.announced.add(to); }
      return run(g, o1, ctx);
    }
    let did = false;
    for (const l of lists) did = run(g, l, ctx) || did;
    return did;
  },
  branch(g, e, ctx) {
    // "If it's night, it becomes day. Otherwise, it becomes night." (The Celestus): the branch is the change itself.
    const dn = !(e.sub || []).length && /^(?:then )?it becomes (day|night)\b/i.exec(String(e.text || '').trim());
    if (dn) { if (!g.table) return false; g.table.setDayNight(dn[1].toLowerCase()); return true; }
    // "If you control six or more enchantments, instead you may put …" filed BEFORE the effect it replaces (Composer of
    // Spring): the branch held, so the plain effect after it does not happen too.
    const nx = ctx.next;
    if (nx && !nx.condition && /\binstead\b/i.test(e.text || '') && (e.sub || []).some(x => x.op === nx.op)) { const r = (ctx.parentText = e.text || ctx.parentText, run(g, e.sub || [], ctx)); ctx.skipNext = true; return r; }
    ctx.parentText = e.text || ctx.parentText; return run(g, e.sub || [], ctx);
  },
  repeat_for_each(g, e, ctx) {
    // The wording was read once (engine2/sim/read/repeat_for_each.js): rd.form says what this one repeats.
    const rd = rfeOf(e, ctx);
    if (rd.unread) { if (ctx.announcing) return false; return skip(g, ctx, 'repeat_for_each: ' + rd.unread); }
    // the forms runList acts on itself (shares_type, colour_counter, removed_ctl_token) never reach here
    if (rd.form === 'by') { if (ctx.announcing) return false; return skip(g, ctx, 'repeat_for_each read by ' + rd.by + ': not run here'); }
    const sub0 = (e.sub || [])[0];
    if (rd.form === 'token_fight_each') {                                         // T175: Ezuri's Predation
      if (ctx.announcing) return false;
      const foes = g.livingOpps().flatMap(p => (p.game ? p.game.bf.filter(o => p.game.isCreature(o)) : []));
      const made = [];
      for (let i = 0; i < foes.length; i++) { const had = new Set(g.bf); OPS.create_token(g, sub0, ctx); made.push(g.bf.filter(o => !had.has(o) && o.isToken && g.isCreature(o))); }
      // each token fights a different one of those creatures (701.14): a token of each batch with the creature it was made for
      const pw = o => Math.max(0, (o.home || g).chars(o).power), on = o => o && o.zone === 'battlefield' && (o.home || g).isCreature(o);
      let n = 0;
      for (let i = 0; i < foes.length; i++) { const t = made[i][0], f = foes[i]; if (!on(t) || !on(f)) continue;
        const fwd = pw(t), back = pw(f); g.note(`    ${t.def.name} fights ${f.home && f.home !== g ? f.home.name + "'s " : ''}${f.def.name}`);
        (t.home || g).damageCreature(f, fwd, t); (f.home || g).damageCreature(t, back, f); n++; }
      g.dirty(); return made.some(x => x.length) || n > 0;
    }
    if (rd.form === 'again') {                                                   // T29: Another Round
      if (ctx.announcing) return false;
      const k = rd.times === 'x' ? Math.max(0, ctx.x != null ? ctx.x : (ctx.src && ctx.src.xPaid) || 0) : rd.times;
      let did = false;
      for (let i = 0; i < k && !g.over; i++) { g.note(`    repeat (${i + 1} of ${k})`); const c = Object.create(ctx); c.picked = new Map(); c.announced = new Set(); c.last = []; did = run(g, rd.prior, c) || did; }
      return did;
    }
    if (rd.form === 'type_slots') {                                              // T177: Aminatou's Augury
      // every nonland card this ability exiled may be cast free this turn; the cards share one group whose slots are the card
      // types still unused (Game#cast spends one of the cast card's types; a card none of whose types is left can't be cast)
      if (ctx.announcing) return false;
      const pool = (ctx.exiled || []).filter(o => o && o.zone === 'exile' && g.you.exile.includes(o) && !o.def.isLand);
      if (!pool.length) return false;
      const grp = { slots: new Set(['artifact', 'creature', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle', 'kindred', 'tribal']) };
      for (const o of pool) grant(g, o, { dur: 'turn', verb: 'cast', free: true }, ctx, grp);
      g.note(`    may cast free this turn, one of each card type: ${pool.map(o => o.def.name).join(', ')}`);
      return true;
    }
    if (rd.form === 'until_kept') {                                              // T176: Tainted Pact
      // exile the top card; a card with the same name as another card exiled this way ends it (not kept); otherwise its
      // controller may put it into their hand, which ends it; else again (an empty library ends it too)
      if (ctx.announcing) return false;
      const names = new Set(); let did = false;
      for (let k = 0; k < 2000 && !g.over && g.you.library.length; k++) {
        const c = g.you.library[0]; g.move(c, 'exile'); did = true;
        const nm = c.def.name;
        if (names.has(nm)) { g.note(`    ${nm}: a second card with that name exiled this way: stop`); break; }
        names.add(nm);
        if (c.zone === 'exile' && g.pilot.chooseKeepExiled && g.pilot.chooseKeepExiled(g, c, ctx)) { g.move(c, 'hand'); break; }
      }
      return did;
    }
    if (rd.form === 'opp_discard_or_lose') {                                     // T176: Professor Onyx
      // the process once, then rd.times more: each opponent in turn order may discard a card; one who doesn't loses rd.life
      if (ctx.announcing) return false;
      let did = false;
      for (let r = 0; r <= rd.times && !g.over; r++) {
        for (const p of g.livingOpps()) { const h = p.game; if (!h || p.dead || h.eliminated || h.over) continue;
          const c = h.you.hand.length && h.pilot.chooseDiscardOrLife ? h.pilot.chooseDiscardOrLife(h, rd.life, ctx.src) : null;
          if (c && h.you.hand.includes(c)) { h.discardAll([c], { by: g }); } else h.loseLife(rd.life);
          did = true; }
      }
      return did;
    }
    if (rd.form === 'attach_each') {                                             // T29: Inventory Management
      if (ctx.announcing) return false;
      const ws = g.bf.filter(o => o.zone === 'battlefield' && !g.isForeign(o) && rd.kinds.some(k => (k === 'aura' ? o.def.isAura : (o.def.isEquipment || o.def.types.has('equipment')))));
      const step = (e.sub || [])[0] || { op: 'attach', text: (rd.may ? 'you may ' : '') + 'attach it to a creature you control' };
      let did = false;
      for (const w of ws) { if (w.zone !== 'battlefield' || g.isForeign(w)) continue; const c = Object.create(ctx); c.last = [w]; c.mayYesFor = null; did = OPS.attach(g, step, c) || did; }
      return did;
    }
    if (rd.form === 'cast_way_loss') {                                            // T23: Kefka, Dancing Mad
      if (ctx.announcing) return false;
      if (!ctx.castWay) return skip(g, ctx, 'repeat_for_each: no spells cast this way were recorded');
      let did = false;
      for (const c of ctx.castWay) { const h = c.owner && c.owner.you ? c.owner : g; if (h.eliminated || !c.mv) continue; g.note(`    ${h.name} loses ${c.mv} life (${c.obj.def.name})`); h.loseLife(c.mv, { by: g }); did = true; }
      return did;
    }
    if (rd.form === 'lead') return run(g, leadSubs(e), ctx);                      // P25b: the first sub reads "for each opponent" itself
    if (rd.form === 'base_gap') {                                                 // T6: Sovereign Okinec Ahau
      if (ctx.announcing) return false;
      const sub0 = (e.sub || [])[0], each = g.bf.filter(o => g.isCreature(o) && g.chars(o).power > (o.def.basePower || 0));   // counted once (608.2h)
      let did = false;
      for (const o of each) {
        if (o.zone !== 'battlefield') continue;
        const c = Object.create(ctx); c.eachObj = o;
        const k = F.quantity(g, sub0 && sub0.n, c, null);
        if (k == null) return skip(g, ctx, 'repeat: ' + (e.text || 'the difference'));
        if (k > 0) { g.putCounters(o, { '+1/+1': k }); did = true; }
      }
      return did;
    }
    if (rd.form === 'batch_tokens') {                                             // T6: each token of the batch an opponent controls (Kambal)
      if (ctx.announcing) return false;
      const ev = ctx.evt || {}, objs = ((ev.tkBatch && ev.tkBatch.objs) || (ev.obj ? [ev.obj] : [])).filter(o => o && o.isToken && (o.home || g) !== g);
      let did = false;
      for (const o of objs) { const c = Object.create(ctx); c.evt = Object.assign({}, ev, { obj: o }); did = run(g, e.sub, c) || did; }
      return did;
    }
    if (rd.form === 'connive_all') {                                              // T6: the connive does every convoking creature (Lethal Scheme)
      const d = e.sub[0], dr = d && (d.rd || (RD_DRAW && RD_DRAW.read && RD_DRAW.read(d, ctx.rec ? ctx.rec.a : null, ctx.src && ctx.src.def)));
      if (!dr || dr.form !== 'connive' || dr.conniver !== 'convoked') { if (ctx.announcing) return false; return skip(g, ctx, 'repeat: ' + (e.text || 'each creature that convoked this spell connives')); }
      return run(g, e.sub, ctx);
    }
    // the data gave the sub no words: it is the repeat's sentence ("put a +1/+1 counter on each …"), read by its own reader
    if (rd.form === 'once') {
      const list = e._once || Object.defineProperty(e, '_once', { value: (e.sub || []).map(x => { const c = Object.assign({}, x, { text: x.text || e.text }, x.target && x.target.object ? { target: Object.assign({}, x.target, { object: Object.assign({}, x.target.object, { all: true }) }) } : {}); COV.alias(c, x); return c; }), enumerable: false })._once;
      return run(g, list, ctx);
    }
    if (rd.form === 'per_opp') {
      // T6: "… you may exile it. When you do, for each opponent, …" (The Balrog of Moria; the data gives no branch): only if the
      // action before it was done (603.12)
      if (rd.whenDo && !ctx.announcing && !ctx.prevDid && !ctx.reflexRun) return false;   // (T34: reflexRun: queued as the reflexive trigger)
      let did = false; const tw = g.thatOpp;
      // T144 rd.chain: the effects after the first are about what it did ("… and that player gains life equal to its power",
      // Luminate Primordial): with no creature of that opponent's exiled, nothing more for that opponent
      try { for (const [p, list] of perOppSubs(g, e)) { g.thatOpp = p; ctx.parentText = e.text || ctx.parentText;
        if (rd.chain && !ctx.announcing) { const d0 = run(g, list.slice(0, 1), ctx); did = d0 || did; if (d0) did = run(g, list.slice(1), ctx) || did; }
        else did = run(g, list, ctx) || did; } } finally { g.thatOpp = tw; }
      return did;
    }
    // "each modified creature you control deals damage equal to its power to target creature" (Signature Slam): every
    // one of them deals its own power to the one target at once, so the target takes their sum, once.
    if (rd.form === 'power_sum') {
      const dealers = F.select(g, e.n.of, ctx.src, null).filter(o => g.isCreature(o));
      if (!dealers.length) return false;
      ctx.parentText = e.text || ctx.parentText;
      ctx.itsPower = dealers.reduce((k, o) => k + Math.max(0, g.chars(o).power), 0);
      // the data's "equal to its power" (Moonlight Hunt) is the same amount: the sub is run with the plain formula filter.js reads
      const list = rd.plain ? e.sub : (e._pwr || Object.defineProperty(e, '_pwr', { value: e.sub.map(x => { const c = Object.assign({}, x, { n: { kind: 'variable', formula: 'its power' } }); if (x.rd) Object.defineProperty(c, 'rd', { value: x.rd, enumerable: false, writable: true, configurable: true }); COV.alias(c, x); return c; }), enumerable: false })._pwr);
      try { return run(g, list, ctx); } finally { ctx.itsPower = null; }
    }
    // "For each token you control, create a token that's a copy of that permanent" (Second Harvest): the tokens you control
    // as it resolves, each copied once (the new tokens are not copied again); every kind of token, not only creatures.
    if (rd.form === 'copy_each') return run(g, e.sub, ctx);              // read/copy_permanent.js form 'each' makes every copy (P25b)
    if (rd.form === 'copy_tokens') {
      if (ctx.announcing) return false;
      const toks = g.bf.filter(o => o.isToken && !o.phasedOut && (!rd.type || (rd.type === 'creature' ? g.isCreature(o) : o.def.types.has(rd.type))) && (!rd.filter || F.matches(g, e.n.of, o, ctx.src)));
      if (!toks.length) return false;
      ctx.parentText = e.text;
      let did = false; const made = [];
      // the data may file the copy as copy_permanent (Rhys the Redeemed): it is the same "create a token that's a copy of that
      // permanent", made by create_token from the permanent counted (create_token's copy.of 'copy_of')
      const list = sub0.op === 'create_token' ? e.sub : [e._asToken || Object.defineProperty(e, '_asToken', { value: [Object.assign({ op: 'create_token', text: "create a token that's a copy of that permanent", n: { kind: 'fixed', value: 1 }, target: { who: 'you' } })], enumerable: false })._asToken][0];
      if (list !== e.sub) COV.alias(list[0], sub0);
      try { for (const o of toks) { ctx.copyOf = o; did = run(g, list, ctx) || did; made.push(...(ctx.last || [])); } } finally { ctx.copyOf = null; }
      ctx.last = made;
      return did;
    }
    // T144 (read/repeat_for_each.js 'copy_counted'): one copy of each permanent the count names, those fixed before any copy
    if (rd.form === 'copy_counted') {
      if (ctx.announcing) return false;
      const isMod = o => (!!o.counters && Object.values(o.counters).some(v => v > 0)) || g.bf.some(x => x.attachedTo === o && (x.def.isEquipment || x.def.isAura));
      const W = { nontoken: o => !o.isToken, nonland: o => !o.def.types.has('land'), attacking: o => !!o.attacking, modified: isMod };
      const ofType = o => rd.type === 'permanent' || (rd.type === 'creature' ? g.isCreature(o) : o.def.types.has(rd.type));
      const toks = g.bf.filter(o => !o.phasedOut && (o.home || g) === g && ofType(o) && !(e.n.of.other && o === ctx.src) && rd.words.every(w => W[w](o)));
      if (!toks.length) return false;
      ctx.parentText = e.text;
      const list = e._cc || Object.defineProperty(e, '_cc', { value: [{ op: 'create_token', text: 'create a ' + (rd.tapAtk ? 'tapped and attacking ' : '') + "token that's a copy of that permanent" + (rd.notLeg ? ", except it isn't legendary" : ''), n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], enumerable: false })._cc;
      COV.alias(list[0], e.sub[0]);
      let did = false; const made = [];
      try { for (const o of toks) { ctx.copyOf = o; ctx.last = null; did = run(g, list, ctx) || did; made.push(...(ctx.last || [])); } } finally { ctx.copyOf = null; }
      ctx.last = made;
      return did;
    }
    // Mizzix's Mastery: once per card the exile before it exiled, that card being "it"
    // T6: "You may repeat this process any number of times" (Ad Nauseam): the process once, then again while its controller says so
    if (rd.form === 'process_any') {
      if (ctx.announcing) return false;
      let did = false, k = 0;
      do { ctx.last = null; did = run(g, e.sub, ctx) || did; k++; } while (k < 300 && !g.eliminated && g.pilot.chooseRepeat && g.pilot.chooseRepeat(g, ctx, 'any number of times'));
      return did;
    }
    if (rd.form === 'each_exiled') {
      if (ctx.announcing) return false;
      const cards = ((ctx.exiled && ctx.exiled.length ? ctx.exiled : ctx.last) || []).filter(o => o && o.zone === 'exile');
      let did = false; const l0 = ctx.last, x0 = ctx.exiled;
      // copy_spell's 'cast_copy' casts the copy itself ("copy it, and you may cast the copy"): the play_from_zone the data
      // files for "you may cast the copy" after it is that same cast, not a second one
      const cc = (e.sub || []).findIndex(x => x.op === 'copy_spell' && x.rd && x.rd.form === 'cast_copy');
      const list = cc < 0 ? e.sub || [] : e.sub.filter((x, i) => !(i > cc && x.op === 'play_from_zone'));
      try { for (const c of cards) { ctx.last = [c]; ctx.exiled = [c]; did = run(g, list, ctx) || did; } } finally { ctx.last = l0; ctx.exiled = x0; }
      if (did && list !== e.sub) for (const x of e.sub) if (!list.includes(x)) COV.paid(x, g);     // (the deck check: done by the cast_copy)
      return did;
    }
    // "Target opponent loses 2 life for each creature card in their graveyard": the chosen player's graveyard, and the sub
    // is about that same player (ctx.tpFollow)
    if (rd.inGy === 'target') {
      const p = chosenPlayer(g, e, ctx);
      if (ctx.announcing) return false;
      const h = p && (p.self ? g : p.opp && !p.opp.dead ? p.opp.game : null);
      if (!h) return false;
      const n = h.you.graveyard.filter(o => rd.kinds.every(k => (/^non/.test(k) ? !o.def.types.has(k.slice(3)) : o.def.types.has(k)))).length;
      ctx.tpFollow = ctx.tpFollow || new Map(); for (const x of e.sub || []) ctx.tpFollow.set(x, p);
      let did = false;
      for (let i = 0; i < Math.min(n, MAX_REPEAT) && !g.over; i++) did = run(g, e.sub || [], ctx) || did;
      return did;
    }
    // Tempting offer: "For each opponent who searches a library this way, …" — those who took the offer (search_library).
    let n = rd.form === 'tempted' ? (ctx.tempted || 0) : rd.among ? null : F.quantity(g, e.n, ctx, 1);
    if (rd.among) {
      // (T55: 'exiled': what the exile just before it exiled; its graveyard path keeps them in ctx.last, its library path in
      // ctx.exiled; only the cards still in exile count; kept for the later counts of the same exile: ctx.rfeWay)
      if (rd.among === 'exiled' && !(ctx.rfeWay && ctx.rfeWay.e === rd.exileEff)) ctx.rfeWay = { e: rd.exileEff, pool: [...new Set([].concat(ctx.exiled || [], ctx.last || []))].filter(o => o && o.zone === 'exile') };
      const pool = rd.among === 'exiled' ? ctx.rfeWay.pool.filter(o => o.zone === 'exile') : ctx[rd.among] || [];     // nothing revealed / milled / discarded / exiled this way: none to count
      const COL = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
      const is = (o, k) => (/^non/.test(k) ? !is(o, k.slice(3)) : COL[k] ? (o.def.colors || []).includes(COL[k]) : o.def.types.has(k) || (o.def.subLc || []).includes(k));
      n = pool.filter(o => rd.kinds.every(k => is(o, k)) && (!rd.anyOf || rd.anyOf.some(k => is(o, k)))).length;
    }
    if (n == null) return skip(g, ctx, 'repeat count: ' + ((e.n && e.n.formula) || e.text || ''));
    if (n > MAX_REPEAT) { skip(g, ctx, 'repeat count capped at ' + MAX_REPEAT); n = MAX_REPEAT; }
    ctx.parentText = e.text || ctx.parentText;
    let did = false;
    for (let i = 0; i < n && !g.over; i++) did = run(g, e.sub || [], ctx) || did;
    return did;
  },

  // Resolving these changes nothing a goldfish can observe.
  restriction(g, e, ctx) {
    // The wording was read once (engine2/sim/read/restriction.js): rd.form says what this one does.
    const rd = RS.of(e, { text: ctx.abilityText }, ctx.spell ? 'spell' : ctx.trigger ? 'triggered' : ctx.activated ? 'activated' : 'spell');
    // "Damage can't be prevented this turn" (Skullcrack, Flaring Pain; 615.12): read/prevent_damage.js readUnprev, prevent.js
    if (rd.form === 'unprev') { if (ctx.announcing) return false; PV.unprevForTurn(g); g.note("    damage can't be prevented this turn"); return true; }
    if (rd.form === 'by' && (rd.by === 'damage' || rd.by === 'reanimate')) return false;   // another part plays these words (read/damage.js noPrevent; T24: read/reanimate.js leaveExile)
    // P23b: "… loses all abilities" (Merfolk Trickster, Abigale): a layer-6 change by timestamp (read/change_type.js loseShape,
    // layers.js); { part } when the change_type / set_pt effect of the same sentence carries the loss (it does it).
    if (rd.form === 'shape' && rd.shape) {
      if (rd.shape.part) return !ctx.announcing && !!(ctx.shapeDid && ctx.shapeDid.size);
      return shapeOp(g, e, ctx, Object.assign({ form: 'shape' }, rd.shape));
    }
    // "You have no maximum hand size for the rest of the game / until your next turn" (Wisdom of Ages, Enter the Infinite;
    // 402.2): Game#noMaxHand reads g.noMaxGame / g.noMaxUntil (the turnSeq it lasts through, as lifeLock).
    if (rd.form === 'nomax') {
      if (ctx.announcing) return false;
      if (rd.until === 'game') { g.noMaxGame = true; g.note('    you have no maximum hand size for the rest of the game'); }
      else { g.noMaxUntil = Math.max(g.noMaxUntil == null ? -1 : g.noMaxUntil, g.turnSeq || 0); g.note('    you have no maximum hand size until your next turn'); }
      return true;
    }
    // "You get an emblem with "You have no maximum hand size."" (Wrenn and Seven): an emblem Game#noMaxHand reads.
    if (rd.form === 'emblem_nomax') {
      if (ctx.announcing) return false;
      (g.emblems = g.emblems || []).push({ text: 'You have no maximum hand size.', from: cardName(ctx), effects: [] }); g.dirty();
      g.note('    you get an emblem: You have no maximum hand size.');
      return true;
    }
    // "Until your next turn, your life total can't change" (Teferi's Protection; Perch Protection's two restriction records):
    // Game#lifeFrozen through this player's turnSeq now.
    if (rd.form === 'life_lock') {
      if (ctx.announcing) return false;
      if (rd.unread) return skip(g, ctx, 'life total can\'t change for a duration other than until your next turn: not modelled');
      if (rd.until === 'eot') { g.lifeLockEot = g.table ? g.table.turnId() : 'solo'; g.note(`    until end of turn, ${g.name}'s life total can't change`); return true; }   // T32 (Flare of Fortitude)
      if (g.lifeLock == null || g.lifeLock < (g.turnSeq || 0)) g.note(`    until ${g.name}'s next turn, ${g.name}'s life total can't change`);
      g.lifeLock = g.turnSeq || 0;
      return true;
    }
    // "It can't be blocked by creatures of that color this turn" (Skrelv): the creature this ability targeted, the colour it
    // chose (Table#canBlock reads the mod).
    if (rd.form === 'no_block_colour') {
      if (ctx.announcing) return false;
      const hit = (ctx.itNow || ctx.aimed || []).filter(o => o.zone === 'battlefield');
      if (!ctx.chosenColor) return skip(g, ctx, 'no colour was chosen: ' + e.text);
      for (const o of hit) (o.home || g).addMod(o, { noBlockColor: ctx.chosenColor, until: 'eot' });
      if (hit.length) { g.note(`    ${hit[0].def.name} can't be blocked by ${COLOUR_WORD[ctx.chosenColor]} creatures this turn`); if (g.table) g.table.crossDirty = true; }
      return hit.length > 0;
    }
    // T175: "Target creature can't be blocked by creatures that player controls this turn" (The Black Gate): the chosen player's
    if (rd.form === 'no_block_player') {
      // its own "Target creature", chosen as the ability goes on the stack (the AI: its own creature, the person: any creature)
      const picks = chosen(g, e, ctx, () => {
        const T = g.table, all = T ? T.games.filter(h => !h.eliminated).flatMap(h => h.bf) : g.bf;
        const cands = all.filter(o => (o.home || g).isCreature(o) && legalTarget(g, o, ctx)); if (!cands.length) return [];
        if (g.isHuman) return g.pilot.chooseEnemyTargets(g, cands, 1, 'unblockable') || [];
        const mine = cands.filter(o => (o.home || g) === g);
        return g.pilot.chooseOwnTargets(g, mine.length ? mine : cands, 1, 'unblockable') || [];
      });
      if (ctx.announcing) return false;
      const hit = (picks || []).filter(o => o.zone === 'battlefield');
      if (!ctx.chosenGame) return skip(g, ctx, 'no player was chosen: ' + e.text);
      for (const o of hit) (o.home || g).addMod(o, { noBlockBy: ctx.chosenGame, until: 'eot' });
      if (hit.length) { g.note(`    ${hit[0].def.name} can't be blocked by creatures ${ctx.chosenGame.name} controls this turn`); if (g.table) g.table.crossDirty = true; }
      return hit.length > 0;
    }
    // T158 (509.1h): "Target unblocked attacking creature becomes blocked" / "Attacking creatures become blocked": an entry with
    // no blocker in the attacking player's block map (Game#combatPhase reads it for damage: none unless trample, Table#duel).
    // A "becomes blocked" trigger of that creature is not dispatched with no blocker: recorded as a gap.
    // T158: "this creature loses "Prevent all damage that would be dealt to this creature."" until end of turn (prevent.js standing)
    if (rd.form === 'lose_prev') {
      if (ctx.announcing) return false;
      const o = ctx.src;
      if (!o || o.zone !== 'battlefield' || !(o.def.rdPrev || []).some(x => x.form === 'static')) return false;
      o.prevLostKey = g.table ? g.table.turnId() : g.turnKey; g.note(`    ${o.def.name} loses its damage prevention until end of turn`);
      return true;
    }
    if (rd.form === 'become_blocked') {
      const aim = rd.all ? null : restrictionTargets(g, e, ctx, true, false);
      if (ctx.announcing) return false;
      const ag = g.table ? g.table.active : g, c = ag && ag.combat;
      if (!c || !c.blockMap) return skip(g, ctx, 'becomes blocked: no block declaration this combat');
      const list = rd.all ? c.attackers.filter(o => o.zone === 'battlefield' && o.attacking) : aim.filter(o => o && o.zone === 'battlefield' && o.attacking && c.attackers.includes(o));
      let did = false;
      for (const o of list) {
        if (c.blockMap.has(o)) continue;
        const p = ag.attackPlan && ag.attackPlan.get(o), dg = p && p.game;
        if (!dg) continue;
        c.blockMap.set(o, { dg, blockers: [] }); (c.blocked = c.blocked || new Set()).add(o); did = true;
        ag.note(`    ${o.def.name} becomes blocked`);
        if ((o.def.triggers || []).some(r => r.a && r.a.trigger && r.a.trigger.event === 'becomes_blocked') || ['rampage', 'bushido', 'afflict'].some(k => ag.hasKw(o, k)))
          skip(g, ctx, 'becomes blocked with no blocker: its "becomes blocked" trigger is not dispatched');
      }
      return did;
    }
    // "If you do, this creature assigns no combat damage this turn" (Floral Spuzzem, Kukemssa Pirates; 510.1): Game#combatPower is 0.
    if (rd.form === 'no_combat_dmg') {
      if (ctx.announcing) return false;
      const o = ctx.src;
      if (!o || o.zone !== 'battlefield') return false;
      o.noCombatDmg = g.dmgKey(); o.noCombatDmgEoc = !!rd.combat; g.note(`    ${o.def.name} assigns no combat damage this ${rd.combat ? 'combat' : 'turn'}`);
      return true;
    }
    // P54g: a requirement to attack ONE player (508.1d): "This creature attacks that player this combat if able" after "choose an
    // opponent at random" (Raving Dead, Knight Rampager, Ruhan: rd.attackAt 'random_opp', the game's own rng), "Target creature
    // an opponent controls attacks you this turn if able" (Alluring Siren: 'you'). The mod o.attackAt Game#attackAtNow reads
    // (Game#mustAttackNow, forceGoaded; the person's declaration is refused with the card's name).
    if (rd.form === 'attack_at' && g.table) {
      let o = null;
      if (rd.attackSelf) o = ctx.src;
      else [o] = chosen(g, e, ctx, () => {
        const f = (e.target && e.target.object) || {};
        const cands = g.foreignBf().filter(x => (x.home || g).isCreature(x) && !hexBars(g, x) && !(x.home || g).hasKw(x, 'shroud') && F.matches(g, Object.assign({}, f, { controller: null }), x, ctx.src));
        return cands.length && g.pilot.chooseMustAttackTarget ? [g.pilot.chooseMustAttackTarget(g, cands)].filter(Boolean) : cands.slice(0, 1);
      });
      if (ctx.announcing || !o || o.zone !== 'battlefield') return false;
      const h = o.home || g, opps = h.livingOpps();
      const at = rd.attackAt === 'you' ? g : (randomPick(g, opps, 1)[0] || {}).game;
      if (!at || at === h) return false;
      o.attackAt = { game: at, key: g.table.turnId(), combat: rd.attackCombat ? (h.combatsBegun || 0) : null, by: ctx.src ? ctx.src.def.name : '' };
      h.dirty();
      g.note(`    ${o.def.name} attacks ${at.name} ${rd.attackCombat ? 'this combat' : 'this turn'} if able`);
      return true;
    }
    // Trench Behemoth: "Landfall — target creature an opponent controls attacks during its controller's next combat phase if able."
    // Chosen as the trigger goes on the stack; from then on it must attack in the first combat phase its controller begins (Game#forceGoaded).
    if (rd.form === 'attack_next_combat' && g.table) {
      const f = (e.target && e.target.object) || {};
      const [o] = chosen(g, e, ctx, () => {
        const cands = g.foreignBf().filter(x => (x.home || g).isCreature(x) && !hexBars(g, x) && !(x.home || g).hasKw(x, 'shroud') && F.matches(g, Object.assign({}, f, { controller: null }), x, ctx.src));
        return cands.length && g.pilot.chooseMustAttackTarget ? [g.pilot.chooseMustAttackTarget(g, cands)].filter(Boolean) : cands.slice(0, 1);
      });
      if (ctx.announcing || !o || o.zone !== 'battlefield') return false;
      const h = o.home || g;
      o.mustAttackAfter = h.combatsBegun || 0; h.dirty();
      g.note(`    ${h.name}'s ${o.def.name} must attack in its controller's next combat phase if able`);
      return true;
    }
    // Bident of Thassa: "Creatures your opponents control attack this turn if able" — each of theirs now, for this turn
    // (Game#forceGoaded sends it, at whoever its controller picks, the AI's or the person's).
    if ((rd.form === 'tgt_turn' || rd.form === 'et_turn' || (rd.form === 'uncounterable' && rd.byColours !== undefined)) && rd.unread) return ctx.announcing ? false : skip(g, ctx, 'restriction not read: ' + rd.unread);   // T36
    if (rd.form === 'hex_ok_turn') {   // T36 (Detection Tower): hexproof does not stop your spells and abilities this turn
      if (ctx.announcing) return false;
      if (!g.table) return skip(g, ctx, 'hexproof lifted: no table');
      const T = g.table; (T.hexOkTurns = (T.hexOkTurns || []).filter(r => r.key === T.turnId())).push({ key: T.turnId(), by: g });
      g.note(`    until end of turn, hexproof doesn't stop ${g.name}'s spells and abilities`);
      return true;
    }
    if (rd.form === 'block_chooser') {   // T36 (Odric, Master Tactician): this combat's blocks are declared by you
      if (ctx.announcing) return false;
      if (!g.table) return skip(g, ctx, 'you choose how creatures block: no table');
      g.table.blockChooser = { key: g.table.turnId(), by: g };
      g.note(`    ${g.name} chooses which creatures block this combat and how`);
      return true;
    }
    if (rd.form === 'adapt_free') {   // T36 (Biomancer's Familiar): the target's next adapt this turn ignores its +1/+1 counters
      const hit = restrictionTargets(g, e, ctx, false, false);
      if (ctx.announcing) return false;
      if (!g.table) return skip(g, ctx, 'adapt as though no counters: no table');
      for (const o of hit) { o.adaptFree = g.table.turnId(); g.note(`    the next time ${o.def.name} adapts this turn, it adapts as though it had no +1/+1 counters`); }
      return hit.length > 0;
    }
    if (rd.form === 'tgt_turn' && g.table) {   // T36 (Autumn's Veil, Display of Dominance): your permanents can't be the targets of <colour> spells this turn
      if (ctx.announcing) return false;
      const T = g.table, k = T.turnId();
      (T.tgtTurnRules = (T.tgtTurnRules || []).filter(x => x.key === k)).push({ key: k, by: g, types: rd.tgtTypes || null, colours: rd.colours, opps: !!rd.opps });
      g.note(`    your ${rd.tgtTypes ? 'creatures' : 'permanents'} can't be the targets of ${rd.colours.join(' or ')} spells${rd.opps ? ' your opponents control' : ''} this turn`);
      return true;
    }
    if (rd.form === 'et_turn' && g.table) {   // T34 (Due Respect, Nahiri's Lithoforming): permanents entering this turn enter tapped
      if (ctx.announcing) return false;
      const T = g.table, k = T.turnId();
      (T.etTurnRules = (T.etTurnRules || []).filter(x => x.key === k)).push({ key: k, types: rd.etTypes || null, by: rd.etMine ? g : null });
      g.note(`    ${rd.etMine ? 'your ' : ''}${rd.etTypes ? rd.etTypes.join(' / ') + 's' : 'permanents'} enter tapped this turn`);
      return true;
    }
    if (rd.form === 'opps_attack_turn' && g.table) {
      if (ctx.announcing) return false;
      // a rule for this turn over those players' creatures, the ones that arrive later included (611.2c: it changes no characteristic)
      const T = g.table, k = T.turnId(), seats = g.livingOpps().map(p => p.game && p.game.seat).filter(x => x != null);
      (T.mustAttackRules = (T.mustAttackRules || []).filter(x => x.key === k)).push({ key: k, seats: new Set(seats), by: g });
      g.note(`    the opponents' creatures attack this turn if able`);
      return seats.length > 0;
    }
    // T23 (The Second Doctor): each opponent the draw before recorded can't attack this player (or its permanents) during
    // that opponent's next turn (their turnKey then: 'y' + the next turnSeq; Game#mayAttackAt)
    if (rd.form === 'bar_next') {
      if (ctx.announcing) return false;
      const hs = (ctx.drewWho || []).filter(h => h && h !== g && h.you && !h.eliminated);
      for (const h of hs) { h.attackBar = (h.attackBar || []).filter(b => b.turn === h.turnKey || b.next).concat({ by: g, turn: 'y' + ((h.turnSeq || 0) + 1), next: true }); g.note(`    ${h.name} can't attack ${g.name} during their next turn`); }
      return hs.length > 0;
    }
    // Sandswirl Wanderglyph: "they can't attack you or planeswalkers you control this turn" — the opponent whose spell
    // triggered it (Game#mayAttackAt reads attackBar).
    if (rd.form === 'attack_bar' && ctx.evt && ctx.evt.opp) {
      const h = ctx.evt.opp.game;
      if (ctx.announcing || !h) return false;
      h.attackBar = (h.attackBar || []).filter(b => b.turn === h.turnKey || b.next).concat({ by: g, turn: h.turnKey });
      g.note(`    ${h.name} can't attack ${g.name} this turn`);
      return true;
    }
    // "…that permanent loses all abilities for as long as this creature remains on the battlefield" (Tishana's Tidebinder).
    if (rd.form === 'tidebinder' && ctx.counteredFrom !== undefined) {
      const h = ctx.counteredFrom, me = ctx.src;
      if (ctx.announcing || !h || h.zone !== 'battlefield' || !me || me.zone !== 'battlefield') return false;
      h.neutered = { aura: me }; me.pacifies = h; (h.home || g).dirty(); g.dirty();
      g.note(`    ${h.def.name} loses all abilities while ${me.def.name} remains`);
      return true;
    }
    // Illusionist's Gambit: "Remove all attacking creatures from combat and untap them. After this phase, there is an additional
    // combat phase. Each of those creatures attacks that combat if able. They can't attack you or planeswalkers you control that
    // combat." The attacking player's combat (Table#fights) loses its attackers; the next clauses read ctx.removedAttackers.
    if (rd.form === 'gambit_remove') {
      const fs = g.table && g.table.fights, ag = fs && fs.ag;
      if (ctx.announcing || !ag || !ag.combat) return false;
      const out = ag.combat.attackers.filter(o => o.zone === 'battlefield');
      for (const o of out) { o.attacking = false; if (ag.attackPlan) ag.attackPlan.delete(o); if (ag.walkerPlan) ag.walkerPlan.delete(o); }
      ag.combat.attackers = []; if (ag.combat.blocked) ag.combat.blocked.clear();
      if (fs.blocks) for (const [, b] of fs.blocks) for (const x of b.blockers || []) x.blocking = false;
      if (fs.blocks) fs.blocks.clear();
      ctx.removedAttackers = out; ctx.removedFrom = ag;
      g.note(`    ${out.length} attacking creature${out.length === 1 ? '' : 's'} removed from combat`);
      ag.dirty(); g.table.crossDirty = true;
      return out.length > 0;
    }
    // "Remove target attacking [or blocking] creature from combat" / "remove enchanted creature / this creature from combat" (506.4):
    // it stops being an attacking or blocking creature; a creature it blocked stays blocked (509.1h). Read/restriction.js rd.rc.
    if (rd.form === 'remove_combat') {
      if (rd.afterMay && ctx.prevDid === false && !ctx.announcing) return false;   // the "you may" before it was declined
      const T = g.table;
      const inCombat = o => !!o.attacking || (!!o.blocking && !!T && !!T.active && o.blocking === T.active.turnKey && !!T.active.combat);
      let hit;
      if (rd.rc === 'target') {
        hit = chosen(g, e, ctx, () => {
          const all = T ? T.games.flatMap(h => h.bf) : g.bf;
          const cands = all.filter(o => (o.home || g).isCreature(o) && ((rd.att && o.attacking) || (rd.blk && inCombat(o) && !o.attacking)) && (!rd.own || (o.home || g) === g) && legalTarget(g, o, ctx));
          if (!cands.length) return [];
          if (g.isHuman) return g.pilot.chooseEnemyTargets(g, cands, 1, 'remove_combat') || [];   // the person: any legal target, any controller
          const mine = cands.filter(o => (o.home || g) === g), theirs = cands.filter(o => (o.home || g) !== g);
          // (the AI takes an opponent's creature out of a fight when it may, else its own)
          return (theirs.length ? g.pilot.chooseEnemyTargets(g, theirs, 1, 'remove_combat') : g.pilot.chooseOwnTargets(g, mine, 1, 'remove_combat')) || [];
        });
      } else if (rd.rc === 'enchanted') hit = ctx.src && ctx.src.attachedTo ? [ctx.src.attachedTo] : [];
      else if (rd.rc === 'event') hit = ctx.evt && ctx.evt.obj ? [ctx.evt.obj] : [];
      else hit = ctx.src ? [ctx.src] : [];
      if (ctx.announcing) return false;
      hit = (hit || []).filter(o => o && o.zone === 'battlefield' && inCombat(o));
      if (!hit.length) { g.note('    nothing to remove from combat'); return false; }
      for (const o of hit) removeFromCombat(g, o);
      ctx.last = hit; if (rd.rc === 'target') ctx.aimed = hit.slice();   // ("… and untap it", Reconnaissance: read/untap.js 'aimed')
      return true;
    }
    if (ctx.removedAttackers && rd.form === 'gambit') {
      if (ctx.announcing) return false;
      const ag = ctx.removedFrom, idx = (ag.combat ? ag.combat.index : 0) + 1;
      for (const o of ctx.removedAttackers) o.gambit = { by: g, turn: ag.turnKey, idx };
      return ctx.removedAttackers.length > 0;
    }
    // "Each of those creatures can't attack you or planeswalkers you control for as long as it has a vow counter on it":
    // read by Game#mayAttackAt as attacks are declared.
    { const vc = RB.flow(e.condition, 5);
      if (vc && ctx.vowed && rd.form === 'vow') {
        if (ctx.announcing) return false;
        for (const o of ctx.vowed) o.vowAgainst = { by: g, counter: vc[1].toLowerCase() };
        return ctx.vowed.length > 0;
      } }
    // T160: "If a player does, creatures that player controls can't attack you or planeswalkers you control until your next
    // turn" (Orzhov Advokist): every player who put the counters is barred, creatures entering later too, until this
    // player's next turn begins (Game#mayAttackAt vowBar). Before, nothing held it (a silent no-op).
    if (rd.form === 'vow' && ctx.vowed && g.table && rd.dur === 'next_turn' && /^if a player does$/i.test(String((e.condition && e.condition.text) || '').trim())) {
      if (ctx.announcing) return false;
      const seq = g.turnSeq || 0;
      for (const h of new Set(ctx.vowed.map(o => g.table.games.find(v => v.bf.includes(o)) || null).filter(Boolean))) if (h !== g) (h.vowBar = (h.vowBar || []).filter(b => (b.by.turnSeq || 0) === b.seq)).push({ by: g, seq });
      return ctx.vowed.length > 0;
    }
    if (rd.form === 'goad') return OPS.goad(g, e, ctx);   // pre-v7 goad as a restriction
    // "Players can't cast creature or planeswalker spells until the end of your next turn" (Single Combat).
    if (rd.form === 'cast_ban_next' && g.table) {
      if (ctx.announcing) return false;
      const types = rd.types;
      (g.table.castBans || (g.table.castBans = [])).push({ types, by: g, round: g.table.round, opps: rd.opps, ends: 'end', seq: g.turnSeq || 0 });   // T80: through this player's next turn (Table#_beginTurn), whatever the seat order
      g.note(`    ${rd.opps ? 'opponents' : 'players'} can't cast ${types.join(' or ')} spells until the end of ${g.name}'s next turn`);
      return true;
    }
    if (rd.form === 'extra_land') return extraLandThisTurn(g, e, ctx, rd.n);
    // "It can't be regenerated": read by the destroy before it (701.19c), nothing more to do here.
    if (rd.form === 'no_regen') return false;
    // "It can't be regenerated this turn" (Incinerate): marked on what it names; Game#destroy reads it.
    if (rd.form === 'no_regen_turn') {
      const hit = restrictionTargets(g, e, ctx, true, true);
      if (ctx.announcing || !g.table) return false;
      for (const o of hit) o.noRegenKey = g.table.turnId();
      if (hit.length) g.note(`    ${hit.map(o => o.def.name).join(', ')} can't be regenerated this turn`);
      return hit.length > 0;
    }
    // P54e: "Target creature blocks this creature / it / that Wolf this turn if able" (509.1c): the target gets a requirement to
    // block ONE attacker (rd.blockReq: 'self' the source, 'evt' the trigger's object, 'prev' the earlier effect's target);
    // Table#blockReqs reads it in the AI's and the person's block declarations.
    if (rd.form === 'block_req' && rd.blockReq === 'tgt2') {
      // P54i: "Target creature blocks target creature this turn if able" (Hunt Down): two targets, the first must block the
      // second. The AI aims an opponent's creature at one of its own; the person picks both from any creature (115.1).
      if (!g.table) return false;
      const all = [g.bf, g.foreignBf()].flat().filter(o => (o.home || g).isCreature(o));
      const pick = () => {
        const ok = o => !hexBars(g, o) && !(o.home || g).hasKw(o, 'shroud');
        const own = g.bf.filter(o => g.isCreature(o)), foe = g.foreignBf().filter(o => (o.home || g).isCreature(o) && ok(o));
        const b = g.pilot.chooseEnemyTargets(g, g.isHuman ? all.filter(o => o.home ? ok(o) : true) : foe, 1, 'tap')[0];
        const a = b && g.pilot.chooseOwnTargets(g, (g.isHuman ? all : own).filter(o => o !== b), 1, { op: 'block_req', src: ctx.src })[0];
        return b && a ? [b, a] : [];
      };
      if (ctx.announcing) { chosen(g, e, ctx, pick); return false; }
      const raw = ctx.picked && ctx.announced && ctx.announced.has(e) ? (ctx.picked.get(e) || []) : pick();
      const [blk, att] = raw;
      if (!blk || !att || !raw.every(x => x.zone === 'battlefield' && legalTarget(g, x, ctx))) return false;
      const m = { blockReq: true, until: 'eot', src: cardName(ctx) }; Object.defineProperty(m, 'att', { value: att, enumerable: false });
      (blk.home || g).addMod(blk, m);
      g.note(`    ${blk.def.name} must block ${att.def.name} this turn if able`); g.table.crossDirty = true;
      return true;
    }
    if (rd.form === 'block_req') {
      let att = null;
      if (rd.blockReq === 'prev') {
        if (ctx.announcing) { restrictionTargets(g, e, ctx, true); return false; }
        const pk = e._pickOf;
        const pkey = pk && ctx.picked ? (ctx.picked.has(pk) ? pk : [...ctx.picked.keys()].find(k => k && k !== e && k.op === pk.op && JSON.stringify(k.target) === JSON.stringify(pk.target))) : null;
        att = ((pkey && ctx.picked.get(pkey)) || [])[0] || null;
      }
      const hit = restrictionTargets(g, e, ctx, true);
      if (ctx.announcing) return false;
      if (rd.blockReq === 'self') att = ctx.src;
      else if (rd.blockReq === 'evt') att = ctx.evt && ctx.evt.obj;
      if (!att || att.zone !== 'battlefield') return false;
      const src = cardName(ctx);
      for (const o of hit) { if (o === att) continue; const m = { blockReq: true, until: 'eot', src }; Object.defineProperty(m, 'att', { value: att, enumerable: false }); (o.home || g).addMod(o, m); }
      const on = hit.filter(o => o !== att);
      if (on.length) { g.note(`    ${on[0].def.name} must block ${att.def.name} this turn if able`); if (g.table) g.table.crossDirty = true; }
      return on.length > 0;
    }
    if (rd.form && ['kw', 'untap', 'uncounterable', 'cast_ban', 'mana_persists', 'spend_only', 'lose_kw', 'life_ban', 'loss_ban', 'land_ban', 'act_ban'].includes(rd.form)) return restrictOnce(g, e, ctx, rd);
    if (rd.form === 'pw_twice') { if (ctx.announcing) return false; g.pwTwiceKey = g.loyKey(); g.note('    loyalty abilities may be activated twice this turn'); return true; }   // T18 (Game#loyaltyOptions)
    // A form that needs what the ability did before (a vow counter, a countered ability, removed attackers) and found none.
    if (rd.form) return false;
    if (rd.unread && !ctx.announcing) return skip(g, ctx, 'restriction (' + rd.k + ') not read: ' + String(rd.unread).slice(0, 70));
    return false;
  },

  // ── vocab v7 ops: each used to be a text-only restriction / grant_ability ──
  // Damage prevention and redirection for the turn (615, 614.9): a shield made from the reader's fields
  // (read/prevent_damage.js e.rd), applied where damage would be dealt (prevent.js). No card words are read here.
  prevent_damage(g, e, ctx) {
    if (!g.table) return false;                 // a goldfish takes no damage
    const rd = pvRead(e, ctx);
    if (rd.unread) return ctx.announcing ? false : skip(g, ctx, 'damage prevention not read: ' + String(rd.unread).slice(0, 80));
    // T92: a spell's "Until end of turn, damage that would reduce your life total to less than 1 reduces it to 1 instead" (Angel's
    // Grace): the floor for this turn (prevent.js floor reads g.floorTurn). Any other standing rule made by a SPELL did nothing and
    // said nothing (a permanent's is read by prevent.js from def.rdPrev): a gap now.
    if (rd.form === 'floor' && rd.dur === 'turn' && !rd.cond && ctx.src && ctx.src.def && ctx.src.def.isPermanent === false) {
      if (ctx.announcing) return false;
      g.floorTurn = { key: g.table.turnId(), floor: rd.floor, src: ctx.src };
      g.note(`    until end of turn, damage can't reduce ${g.name}'s life total below ${rd.floor}`);
      return true;
    }
    if (rd.form !== 'shield' && ctx.src && ctx.src.def && ctx.src.def.isPermanent === false) return ctx.announcing ? false : skip(g, ctx, 'damage prevention rule made by a spell not played: ' + String(e.text || rd.form).slice(0, 80));
    if (rd.form !== 'shield') return false;     // a standing rule: prevent.js reads it from the permanent
    const sh = { rd, h: g, obj: ctx.src || null };
    const t = rd.to, f = rd.from || {};
    const that = () => (ctx.last && ctx.last.find(o => o && o.zone === 'battlefield')) || (ctx.aimed && ctx.aimed.find(o => o && o.zone === 'battlefield')) || (ctx.evt && ctx.evt.obj && ctx.evt.obj.zone === 'battlefield' ? ctx.evt.obj : null);
    let keyed = false;                          // the effect's own key holds its first target; a second has a key of its own
    const keyOf = () => { if (!keyed) { keyed = true; return e; } if (!e.pvKey2) Object.defineProperty(e, 'pvKey2', { value: { op: 'prevent_damage', second: true }, enumerable: false }); if (ctx.announcing && ctx.announced) ctx.announced.add(e.pvKey2); return e.pvKey2; };
    // ── who is protected ──
    if (t.k === 'target' || t.k === 'divided') {
      const what = t.k === 'divided' ? 'any' : t.what;
      if (what === 'any' || what === 'player' || what === 'player_pw') {
        let p;
        if (ctx.pvPick && ctx.pvPick.has(e)) p = ctx.pvPick.get(e);
        else {
          if (g.pilot.chooseAnyTarget && what !== 'player') p = g.pilot.chooseAnyTarget(g, ctx, { n: null, text: '', playersOnly: false, who: 'any', filter: null, aim: { player: 'all', creature: what === 'any', planeswalker: true, battle: false } });
          else if (what === 'player') { const q = chosenPlayer(g, e, ctx, () => (t.ctl === 'opp' ? (g.targetOpp() ? { opp: g.targetOpp() } : null) : { self: true })); p = q === undefined ? (t.ctl === 'opp' ? null : { self: true }) : q; }
          else p = { self: true };
          if (ctx.announcing) { (ctx.pvPick = ctx.pvPick || new Map()).set(e, p || null); if (p && p.obj) notePick(p.obj, ctx); return false; }
        }
        if (!p) return false;
        if (p.obj) { if (!legalTarget(g, p.obj, ctx)) return false; sh.toObj = p.obj; }
        else { if (!playerLegal(g, p, ctx.src)) return false; sh.toPl = p.self ? g : p.opp.game; if (!sh.toPl) return false; }
      } else {
        const fitsT = o => { const h = o.home || g; return (what === 'permanent' || (what === 'creature' ? h.isCreature(o) : h.chars(o).types.has(what))) && pvAdj(h, o, t.adj) && !(t.other && o === ctx.src) && !(t.ctl === 'you' && h !== g) && !(t.ctl === 'opp' && h === g) && legalTarget(g, o, ctx); };
        const [o] = chosen(g, keyOf(), ctx, () => { const all = g.bf.concat(g.foreignBf()).filter(fitsT), own = all.filter(x => (x.home || g) === g); return g.isHuman ? g.pilot.chooseCreatures(g, all, 1, 'protect', ctx).slice(0, 1) : (own.length ? g.pilot.chooseCreatures(g, own, 1, 'protect', ctx) : all).slice(0, 1); });
        if (!ctx.announcing) { if (!o || o.zone !== 'battlefield') return false; sh.toObj = o; }
      }
    } else if (t.k === 'that') { if (!ctx.announcing) { const o = that(); if (o) sh.toObj = o; else if (ctx.tpLast && (ctx.tpLast.self || ctx.tpLast.opp)) sh.toPl = ctx.tpLast.self ? g : ctx.tpLast.opp.game; else return false; } }
    else if (t.k === 'self') sh.toObj = ctx.src;
    else if (t.k === 'host') sh.toObj = ctx.src && ctx.src.attachedTo;
    // ── which sources ──
    if (f.target && f.spell) {
      // T59: "target spell [would deal]": a spell on the stack (not this one), chosen as it is announced; gone on resolution: nothing
      const fitsI = it => it.kind === 'spell' && it.obj && it.obj !== ctx.src && (!f.types || f.types.some(x => it.obj.def.types.has(x)));
      const [it] = chosen(g, keyOf(), ctx, () => { const items = (g.table ? g.table.stack : []).filter(fitsI); if (ctx.aim && items.includes(ctx.aim)) return [ctx.aim]; if (!items.length) return []; const p = g.isHuman && g.pilot.chooseStackSpell ? g.pilot.chooseStackSpell(g, items, ctx.src, 'Prevent the damage of') : items.filter(x => x.g !== g).pop(); return p ? [p] : []; });
      if (!ctx.announcing) { if (!it || !legalTarget(g, it, ctx)) return false; sh.fromObj = it.obj; }
    } else if (f.target) {
      const fitsF = o => { const h = o.home || g; return (f.what === 'permanent' || h.isCreature(o)) && pvAdj(h, o, f.adj) && legalTarget(g, o, ctx); };
      const [o] = chosen(g, keyOf(), ctx, () => { const all = g.bf.concat(g.foreignBf()).filter(fitsF), foes = all.filter(x => g.isForeign(x)); return g.isHuman ? g.pilot.chooseEnemyTargets(g, all, 1, 'tap', () => all) : (foes.length ? g.pilot.chooseEnemyTargets(g, foes, 1, 'tap') : []).slice(0, 1); });
      if (!ctx.announcing) { if (!o) return false; sh.fromObj = o; }
    } else if (f.that) { if (!ctx.announcing) { sh.fromObj = that(); if (!sh.fromObj) return false; } }
    else if (f.self) sh.fromObj = ctx.src;
    // ── where redirected damage goes ──
    if (rd.redirect === 'target') {
      const [o] = chosen(g, keyOf(), ctx, () => { const all = g.bf.concat(g.foreignBf()).filter(x => (x.home || g).isCreature(x) && legalTarget(g, x, ctx)), own = all.filter(x => (x.home || g) === g); return g.isHuman ? g.pilot.chooseCreatures(g, all, 1, 'damage', ctx).slice(0, 1) : own.sort((x, y) => g.chars(y).toughness - g.chars(x).toughness).slice(0, 1); });
      if (!ctx.announcing) { if (!o) return false; sh.redirectObj = o; }
    } else if (rd.redirect === 'chosen') { if (!ctx.announcing) { sh.redirectObj = that(); if (!sh.redirectObj) return false; } }
    if (ctx.announcing) return false;
    // "a source of your choice": chosen as this resolves (not a target)
    if (f.chosen) {
      const T = g.table;
      const fitsS = o => !!o && !!o.def && (!f.colours || f.colours.some(c => require('./table').colourNow(o).includes(c))) && (!f.creature || (o.zone === 'battlefield' ? (o.home || g).isCreature(o) : o.def.types.has('creature'))) && (!f.types || f.types.some(x => o.def.types.has(x))) && (!f.chosenColour || (ctx.src && ctx.src.chosenColor && require('./table').colourNow(o).includes(ctx.src.chosenColor)));
      const cands = T.games.filter(h => !h.eliminated).flatMap(h => h.bf).concat(T.stack.map(it => it.obj || it.src).filter(Boolean)).filter((o, i, a) => a.indexOf(o) === i && fitsS(o));
      if (!cands.length) return false;
      sh.fromObj = g.pilot.chooseSource ? g.pilot.chooseSource(g, cands, ctx) : cands[0];
      if (!sh.fromObj) return false;
    }
    if (rd.amount === 'x') { const n = e.n != null ? F.quantity(g, e.n, ctx, null) : null; sh.amt = n != null ? n : (ctx.x || 0); if (!(sh.amt > 0)) return false; }
    if (rd.pool) { sh.left = sh.amt != null ? sh.amt : rd.amount; if (!(sh.left > 0)) return false; }
    // "those permanents": one shield for each permanent of the earlier effect's group, as it stands on resolution
    if (t.k === 'those') {
      const those = ctx.those ? ctx.those.filter(o => o && o.zone === 'battlefield') : g.bf.filter(o => F.matches(g, t.group, o, ctx.src));
      for (const o of those) PV.add(g, Object.assign({}, sh, { toObj: o }));
      if (those.length) g.note(`    all damage to ${those.map(o => o.def.name).join(', ')} this turn is prevented`);
      return those.length > 0;
    }
    PV.add(g, sh);
    const whom = sh.toObj ? ' to ' + sh.toObj.def.name : sh.toPl ? ' to ' + sh.toPl.name : t.k === 'you' ? ' to ' + g.name : '';
    const by = sh.fromObj && sh.fromObj.def ? ' from ' + sh.fromObj.def.name : '';
    g.note(`    ${rd.pool ? 'the next ' + sh.left : rd.once ? 'the next' : 'all'}${rd.combat === true ? ' combat' : rd.combat === false ? ' noncombat' : ''} damage${by}${whom} this turn is ${rd.redirect ? 'dealt to another instead' : 'prevented'}`);
    return true;
  },
  // P23: what the sentence says is read once (read/change_type.js); this reads `rd` only. layers.js applies it.
  change_type(g, e, ctx) { return shapeOp(g, e, ctx); },
  // Goad (701.15): the reader's form (read/goad.js e.rd). A goaded creature attacks each combat if able, and a player other
  // than the goading player if able, until that player's next turn (or for the rest of the game).
  goad(g, e, ctx) {
    if (!g.table) return false;
    const rd = goadOf(e, ctx);
    if (rd.unread) { if (ctx.announcing) return false; return skip(g, ctx, 'goad: ' + String(rd.unread).slice(0, 80)); }
    if (rd.form === 'host') return false;                      // the Aura's / Equipment's own rule (Game#_auraLand, mustAttackNow)
    const isCr = o => o && o.zone === 'battlefield' && (o.home || g).isCreature(o);
    const canAim = o => !hexBars(g, o) && !(o.home || g).hasKw(o, 'shroud') || (o.home || g) === g && !g.hasKw(o, 'shroud');
    const all = () => g.bf.filter(isCr).concat(g.foreignBf().filter(isCr));
    const thatP = () => { const p = thatOppOf(g, ctx); return p && p.game; };
    const dfd = () => { const a = ctx.evt && ctx.evt.obj; return (a && a.defending && a.defending.game) || (ctx.evt && ctx.evt.opp && ctx.evt.opp.game) || null; };
    const whoseOk = (o, who) => rd.whose === 'opp' ? (o.home || g) !== g : rd.whose === 'that_player' || rd.whose === 'defending' ? !!who && o.home === who : rd.whose === 'target_player' ? !!who && (o.home || g) === who : true;
    let hit = [];
    if (rd.form === 'target' || rd.form === 'per_opp') {
      const n = rd.n === 'x' ? Math.max(0, ctx.x || 0) : rd.n || 1;
      const who = rd.whose === 'that_player' ? thatP() : rd.whose === 'defending' ? dfd() : null;
      const pickFrom = (c, k) => {
        if (!c.length || !k) return [];
        const foe = c.filter(o => (o.home || g) !== g);
        const dflt = (foe.length ? foe : rd.upTo || rd.may ? [] : c).slice().sort((a, b) => (b.home || g).chars(b).power - (a.home || g).chars(a).power).slice(0, k);
        return g.pilot.chooseGoad ? (g.pilot.chooseGoad(g, c, k, dflt, { src: ctx.src, may: rd.upTo || rd.may }) || []).filter(o => c.includes(o)).slice(0, k) : dflt;
      };
      hit = chosen(g, e, ctx, () => {
        if (rd.form === 'per_opp') return g.opps.filter(p => !p.dead && p.game && !p.game.eliminated).flatMap(p => pickFrom(p.game.bf.filter(o => isCr(o) && canAim(o)), 1));
        return pickFrom(all().filter(o => canAim(o) && whoseOk(o, who)), n);
      });
      if (ctx.announcing) return false;
      hit = hit.filter(isCr);
      if (rd.may && hit.length && g.pilot.chooseMay && !g.isHuman && !g.pilot.chooseMay(g, ctx, 'goad ' + hit[0].def.name)) hit = [];
    } else {
      if (ctx.announcing) return false;
      if (rd.form === 'it') {
        // what an earlier effect acted on (ctx.last), else the event's creature (another player's), else the targets the ability's earlier effects chose
        const picked = [...((ctx.picked && ctx.picked.entries()) || [])].filter(([k]) => k !== e).flatMap(([, v]) => v || []).filter(o => o && o.def);
        hit = [].concat(ctx.last || []).filter(isCr);
        if (!hit.length && ctx.evt && ctx.evt.obj && isCr(ctx.evt.obj) && g.isForeign(ctx.evt.obj)) hit = [ctx.evt.obj];
        if (!hit.length) hit = picked.filter(isCr);
      }
      else if (rd.form === 'tokens') {
        // "the tokens": every token the ability just made, at every seat (made this turn, of the kind the data names)
        const f = Object.assign({}, (e.target && e.target.object) || {}, { controller: null, text: null, all: null });
        hit = [].concat(ctx.last || []).concat(all().filter(o => o.isToken && o.enteredTurn === g.turn && !o.goad && F.matches(g, f, o, ctx.src))).filter(o => isCr(o) && o.isToken && g.isForeign(o));
      }
      else if (rd.form === 'all') {
        const who = rd.whose === 'that_player' ? thatP() : rd.whose === 'target_player' ? (g.thatOpp && g.thatOpp.game) || thatP() : null;
        hit = all().filter(o => (o.home || g) !== g && whoseOk(o, who));
      }
      hit = hit.filter((o, i, a) => a.indexOf(o) === i);
    }
    // goading your own creature: it is goaded by you, which asks nothing of it in this engine (Game#mustAttackNow)
    for (const o of hit) (o.home || g).goad(o, g, rd.forever);
    if (hit.length) g.note(`    goads ${hit.length > 1 ? hit.length + ' creatures' : (hit[0].home || g).name + "'s " + hit[0].def.name}`);
    return hit.length > 0;
  },
  // "Target opponent skips their next combat phase", "you skip your next two turns" (500.11): the reader's form
  // (read/skip_step.js e.rd); the player's next such step is skipped by Game#skipsStep / skipsCombat / skipsTurn.
  skip_step(g, e, ctx) {
    const rd = e.rd || RSK.read(e, (ctx.rec && ctx.rec.a) || { text: ctx.abilityText || (ctx.spell && ctx.src && ctx.src.def.text) }, ctx.src && ctx.src.def) || {};
    if (rd.unread) { if (ctx.announcing) return false; return skip(g, ctx, 'skip_step: ' + String(rd.unread).slice(0, 80)); }
    // "End the turn" (723.1, T68): asked for here, done by Table#run once this spell or ability has finished resolving (the
    // rest of it still happens: Glorious End's delayed trigger); the spell itself is exiled (723.1a). Without a table there is
    // no stack to end it from: a gap.
    if (rd.form === 'end_turn') {
      if (ctx.announcing) return false;
      if (!g.table) return skip(g, ctx, 'skip_step: end the turn (no table)');
      if (rd.yourTurn && g.table.active !== g) return false;
      g.table.endTurnReq = { by: g }; ctx.selfExile = true;
      g.note('    ends the turn');
      return true;
    }
    if (rd.form !== 'next') return false;                    // a permanent's rule (Game#skipsStep) or Paradox Haze (runList)
    let hs = [];
    if (ctx.tpNow && !ctx.announcing) { const p = ctx.tpNow, h = p.self ? g : p.opp && !p.opp.dead ? p.opp.game : null; if (h) hs = [h]; }   // runList: the player chosen on the stack
    else if (rd.who === 'target_player' || rd.who === 'target_opponent') {
      const p = g.table ? chosenPlayer(g, e, ctx) : { self: rd.who === 'target_player' };
      if (ctx.announcing) return false;
      const h = p && (p.self ? g : p.opp && !p.opp.dead ? p.opp.game : null); if (h) hs = [h];
    } else {
      if (ctx.announcing) return false;
      if (rd.who === 'you') hs = [g];
      else if (rd.who === 'each_opponent') hs = g.livingOpps().map(p => p.game).filter(Boolean);
      else if (rd.who === 'that_player') { const p = thatOppOf(g, ctx); if (p && !p.dead && p.game) hs = [p.game]; }
    }
    for (const h of hs) {
      h.skipNext = h.skipNext || {};
      if (rd.step === 'combat_now') h.skipNext.combat_now = g.table ? g.table.turnId() : h.turnKey;
      else h.skipNext[rd.step] = (h.skipNext[rd.step] || 0) + (rd.n || 1);
      // T123: "all combat phases of their NEXT turn" made during that player's own turn is not this turn's (Game#_mainPhase reads allCombatNot)
      if (rd.step === 'all_combat' && g.table && g.table.active === h) h.skipNext.allCombatNot = h.turnKey;
      g.note(`    ${h === g ? 'you skip' : h.name + ' skips'} ${rd.step === 'all_combat' ? 'every combat phase of the next turn' : rd.step === 'combat_now' ? 'the next combat phase this turn' : 'the next ' + (rd.n > 1 ? rd.n + ' ' : '') + rd.step + (rd.step === 'turn' ? '' : ' step')}`);
    }
    return hs.length > 0;
  },
  // The monarch (724) and the initiative (725): who, from the reader (read/become_monarch.js e.rd).
  become_monarch(g, e, ctx) { const h = crownWho(g, e, ctx); if (!h) return false; h.becomeMonarch(); return true; },
  take_initiative(g, e, ctx) { const h = crownWho(g, e, ctx); return !!h && takeInitiative(h, ctx); },
  // P26f: venture into the dungeon / into Undercity (read/venture.js e.rd)
  venture(g, e, ctx) {
    if (ctx.announcing) return false;
    const rd = e.rd || require('./read/venture').read(e, (ctx.rec && ctx.rec.a) || { text: ctx.abilityText }, ctx.src && ctx.src.def) || {};
    if (rd.unread) return skip(g, ctx, 'venture: ' + String(rd.unread).slice(0, 80));
    return venture(g, rd.into === 'undercity' ? 'Undercity' : null, ctx);
  },
  // A regeneration shield (701.19): which permanent is the reader's (read/regenerate.js e.rd.who).
  regenerate(g, e, ctx) {
    const rd = e.rd && (e.rd.who || e.rd.unread) ? e.rd : RG.read(e, { text: ctx.abilityText || e.text, effects: [e] }, ctx.src && ctx.src.def);
    if (rd.unread) return ctx.announcing ? false : skip(g, ctx, 'regenerate not read: ' + String(rd.unread).slice(0, 80));
    if (rd.who === 'by') return false;
    const key = g.table ? g.table.turnId() : g.turnKey;
    let list = [];
    if (rd.who === 'target') {
      const fitsT = o => { const h = o.home || g; if (rd.withCounter && !((o.counters || {})[rd.withCounter] > 0)) return false; if (rd.minPower != null && !(h.chars(o).power >= rd.minPower)) return false; return (rd.what === 'permanent' || (rd.what === 'creature' ? h.isCreature(o) : (h.chars(o).types || o.def.types).has(rd.what))) && pvAdj(h, o, (rd.adj || []).filter(a => !/^non/.test(a))) && !(rd.adj || []).some(a => /^non/.test(a) && (a === 'nonblack' ? require('./table').colourNow(o).includes('B') : h.chars(o).types.has(a.slice(3)))) && (!rd.sub || F.hasSub(h, o, rd.sub)) && (!rd.subs || rd.subs.some(sb => F.hasSub(h, o, sb))) && (!rd.colours || rd.colours.some(c => require('./table').colourNow(o).includes(c))) && !(rd.other && o === ctx.src) && !(rd.ctl === 'you' && h !== g) && legalTarget(g, o, ctx); };
      list = chosen(g, e, ctx, () => { const all = g.bf.concat(g.foreignBf ? g.foreignBf() : []).filter(fitsT), own = all.filter(x => (x.home || g) === g); return g.isHuman ? g.pilot.chooseCreatures(g, all, 1, 'regenerate', ctx).slice(0, 1) : (own.length ? g.pilot.chooseCreatures(g, own, 1, 'regenerate', ctx) : []).slice(0, 1); });
    }
    if (ctx.announcing) return false;
    if (rd.who === 'self') list = ctx.src && ctx.src.zone === 'battlefield' ? [ctx.src] : [];
    else if (rd.who === 'host') list = ctx.src && ctx.src.attachedTo && ctx.src.attachedTo.zone === 'battlefield' ? [ctx.src.attachedTo] : [];
    else if (rd.who === 'that') list = ((ctx.last && ctx.last.length ? ctx.last : ctx.aimed) || (ctx.evt && ctx.evt.obj ? [ctx.evt.obj] : (rd.minTough != null && ctx.picked ? [...ctx.picked.values()].flat().filter(o => o && !o.kind) : []))).filter(o => o && o.zone === 'battlefield');
    else if (rd.who === 'each') { const f = e.target && e.target.object; list = f ? g.bf.filter(o => F.matches(g, f, o, ctx.src)) : []; }
    list = list.filter(o => o && o.zone === 'battlefield');
    if (rd.minTough != null) list = list.filter(o => (o.home || g).chars(o).toughness >= rd.minTough);   // Gore Vassal
    if (rd.soft) {                                                    // Pyramids: the next destruction this turn only removes damage
      for (const o of list) o.dmgShield = o.dmgShield && o.dmgShield.key === key ? { key, n: o.dmgShield.n + 1 } : { key, n: 1 };
      if (list.length) g.note(`    ${list.map(o => o.def.name).join(', ')}: the next time it would be destroyed this turn, its damage is removed instead`);
      return list.length > 0;
    }
    for (const o of list) { o.regen = o.regen && o.regen.key === key ? { key, n: o.regen.n + 1 } : { key, n: 1 }; }
    if (list.length) g.note(`    regeneration shield on ${list.map(o => o.def.name).join(', ')}`);
    return list.length > 0;
  },
  extra_trigger(g, e, ctx) { return skip(g, ctx, 'extra trigger on resolution not modelled: ' + (e.text || ctx.abilityText || '').slice(0, 80)); },
  choose(g, e, ctx) {
    // P48: the reader's form (read/choose.js e.rd); no words are read here.
    const rd = e.rd || RCH.read(e, (ctx.rec && ctx.rec.a) || { text: ctx.abilityText || (ctx.spell && ctx.src && ctx.src.def.text) }, ctx.src && ctx.src.def) || {};
    if (rd.unread) { if (ctx.announcing) return false; return skip(g, ctx, 'choice not read: ' + String(rd.unread).slice(0, 80)); }
    if (rd.form === 'by') return false;   // T50: another part's code makes this choice (change_type's 'of your choice')
    // "As this enters, choose …": made by Game#_entered (def.rdChoose) as it entered
    if (rd.form === 'enters') return true;
    if (rd.form === 'spell_each') return !ctx.announcing && !!(ctx.src && ctx.src.chosenTypes);   // T20: runList made it (read/choose.js spellChoice each)
    // "…the basic land type of your choice" (Moonbow Illusionist): chosen as the ability resolves; the land it will change was picked when it went on the stack.
    if (rd.kind === 'basic_land_type') {
      if (ctx.announcing) return false;
      const aimed = ctx.picked ? [...ctx.picked.values()].flat().find(x => x && !x.kind && x.def && x.def.isLand) : null;
      const t = g.pilot.chooseBasicLandType ? g.pilot.chooseBasicLandType(g, aimed, ctx) : null;
      if (!t) return false;
      ctx.chosenLandType = String(t).toLowerCase(); g.note(`    chooses ${t}`);
      return true;
    }
    // Hydroelectric Specimen: "you may change the target of target instant or sorcery spell with a single target to this creature".
    if (rd.form === 'to_self') {
      if (!g.table || !ctx.src || ctx.src.zone !== 'battlefield') return false;
      const me = ctx.src;
      const items = g.table.stack.filter(it => it.kind === 'spell' && (rd.anySpell || !it.obj.def.isPermanent) && it.ctx && it.ctx.picked && (() => {
        const xs = [...it.ctx.picked.values()].flat().filter(Boolean);
        return xs.length === 1 && !xs[0].kind && xs[0] !== me && xs[0].zone === 'battlefield' && (xs[0].home || it.g).isCreature(xs[0]);
      })());
      // The spell is the trigger's target, chosen as it goes on the stack; whether to change its target, on resolution.
      const [aimed] = chosen(g, e, ctx, () => { const p = items.length ? (g.pilot.chooseRedirectItem ? g.pilot.chooseRedirectItem(g, items, me) : g.pilot.chooseRedirect ? g.pilot.chooseRedirect(g, items, me) : null) || (rd.must ? items[0] : null) : null; return p ? [p] : []; });   // (T50 must: a target is required when one exists, 603.3d)
      if (ctx.announcing) return false;
      const was = ctx.announced && ctx.announced.has(e);
      if (was && (!aimed || !items.includes(aimed))) return false;
      // T50: "change the target … to this creature" with no "you may" (Muck Drubb): the spell aimed at as it went on the stack, not asked again
      const it = rd.must ? (was ? aimed : items.length ? ((g.pilot.chooseRedirectItem ? g.pilot.chooseRedirectItem(g, items, me) : null) || items[0]) : null) : g.pilot.chooseRedirect ? g.pilot.chooseRedirect(g, was ? [aimed] : items, me) : null;
      if (!it) return false;
      for (const [k, xs] of it.ctx.picked) if (xs.length === 1 && !xs[0].kind) { it.ctx.picked.set(k, [me]); if (it.ctx.auraPick && it.ctx.auraPick.host === xs[0]) it.ctx.auraPick = Object.assign({}, it.ctx.auraPick, { host: me });   /* T50: an Aura spell enchants what it now targets */ const ap = it.ctx.anyPick && it.ctx.anyPick.get(k); if (ap && ap.obj === xs[0]) it.ctx.anyPick.set(k, Object.assign({}, ap, { obj: me }));   // a live 'any target' pick
        g.note(`    ${it.obj.def.name} now targets ${me.def.name} (was ${xs[0].def.name})`); }
      return true;
    }
    // Redirect Lightning, Deflecting Swat: "[you may] change the target of / choose new targets for target spell [or ability]
    // [with a single target]": one target of a spell on the stack moves to another the same spell could take.
    { if (rd.form === 'retarget' && g.table) {
        const T = g.table, single = rd.single, kind = rd.kind, may = rd.may;
        const aims = it => retargetAims(g, it);
        const items = T.stack.filter(it => stackObj(it) && it.obj !== ctx.src && (it.kind === 'spell' || kind === 'spell or ability') && (kind !== 'instant or sorcery spell' || (it.kind === 'spell' && (it.obj.def.types.has('instant') || it.obj.def.types.has('sorcery')))) && (() => {
          const xs = aims(it); if (!xs.length) return false;
          if (single && targetCount(it) !== 1) return false;               // "with a single target" (115.7a): exactly one target, a player counted
          if (rd.toSelf) return xs.some(a => a.cands.includes(ctx.src));   // T11 (Spellskite): only a target this could become
          return xs.some(a => a.cands.length > 0);
        })());
        const opts = items.map(it => ({ it, aims: aims(it).filter(a => a.cands.length) }));
        // The spell (or ability) is this one's target, chosen as it is cast; its new target is chosen as this resolves.
        const [aimed] = chosen(g, e, ctx, () => { if (!items.length) return []; const p = g.pilot.chooseRetargetItem ? g.pilot.chooseRetargetItem(g, opts, ctx.src, ctx.aim || null) : (g.pilot.chooseRetarget ? (g.pilot.chooseRetarget(g, opts, ctx.src, ctx.aim || null) || {}).it : null); return p ? [p] : []; });
        if (ctx.announcing) return false;
        const was0 = ctx.announced && ctx.announced.has(e);
        const opts1 = was0 ? opts.filter(o => o.it === aimed) : opts;
        if (!opts1.length) { if (was0 && aimed) g.note(`    ${stackObj(aimed).def.name}: no other legal target, its target stays`); return false; }
        if (rd.toSelf) {   // T11: "change a target of target spell or ability to this creature": the target it can take (115.7d)
          const o = opts1[0], a = o.aims.find(x => x.cands.includes(ctx.src));
          if (!a || !ctx.src || ctx.src.zone !== 'battlefield') { g.note(`    ${stackObj(o.it).def.name}: ${ctx.src ? ctx.src.def.name : 'this'} is no legal target for it, its targets stay`); return false; }
          setRetarget(g, { it: o.it, k: a.k, was: a.was, to: ctx.src });
          return true;
        }
        let pick = g.pilot.chooseRetarget ? g.pilot.chooseRetarget(g, opts1, ctx.src, was0 ? aimed : ctx.aim || null) : null;
        // "Change the target" is not optional (115.7a): with another legal target, it changes — the AI's least bad one
        if ((!pick || !pick.to) && !may) { const o = opts1[0], a = o.aims[0]; pick = { it: o.it, k: a.k, was: a.was, to: leastBad(g, o.it, a.cands) }; }
        if (!pick || !pick.to) return false;
        setRetarget(g, pick);
        return true;
      } }
    // Unstable Glyphbridge: "for each player, choose a creature with power 2 or less that player controls. Then destroy all
    // creatures except creatures chosen this way." The caster chooses for every player (ctx.spared); the destroy reads it.
    { if (rd.form === 'spared' && g.table) {
        if (ctx.announcing) return false;
        ctx.spared = [];
        // (T179: rd.kinds, one permanent of each kind per player, each a different one; Glyphbridge: one creature, power cap)
        for (const h of [g].concat(g.livingOpps().map(p => p.game))) for (const k of rd.kinds || ['creature']) {
          const cands = h.bf.filter(o => !ctx.spared.includes(o) && (k === 'creature' ? h.isCreature(o) : o.def.types.has(k)) && (rd.power == null || (h.isCreature(o) && h.chars(o).power <= rd.power)));
          if (!cands.length) continue;
          const pick = g.pilot.chooseSpared ? g.pilot.chooseSpared(g, h, cands, ctx.src, rd.kinds ? k : undefined) : cands[0];
          if (pick) { ctx.spared.push(pick); g.note(`    ${h.name}'s ${pick.def.name} is chosen`); }
        }
        return true;
      } }
    // "The Ring tempts you" filed as a choice of Ring-bearer.
    if (rd.form === 'ring') return !ctx.announcing && ringTempts(g);
    if (rd.form === 'vote') return !ctx.announcing && !!ctx.votes;   // T69: runVote cast the votes as the ability began to resolve
    if (rd.form === 'vote_extra') return false;      // T69: read by runVote (read/vote.js extraOf)
    if (rd.form === 'deck') return false;            // T11: a deck-building rule (a Background as a second commander): nothing in play
    if (rd.form === 'by') return !ctx.announcing;    // T11: the next effect makes this choice (Single Combat: sacrifice_forced 'rest')
    if (rd.form === 'set_x') { if (ctx.announcing) return false; ctx.x = rd.n; g.note(`    X is ${rd.n}`); return true; }   // T11: a die result's X (Wand of Wonder)
    if (rd.form === 'spare_pick') {
      // T11 (Avatar's Wrath): "Choose up to one target creature": any creature, chosen as the spell is cast; the airbend spares it
      const picks = chosen(g, e, ctx, () => { const cands = g.bf.concat(g.foreignBf()).filter(o => !o.phasedOut && (o.home || g).isCreature(o) && legalTarget(g, o, ctx)); if (!cands.length) return []; const mine = cands.filter(o => !g.isForeign(o)).sort((a, b) => (b.isCommander ? 1 : 0) - (a.isCommander ? 1 : 0) || g.chars(b).power - g.chars(a).power); return (g.pilot.chooseCreatures(g, mine.concat(cands.filter(o => !mine.includes(o))), 1, 'spare', ctx) || []).filter(o => cands.includes(o)).slice(0, 1); });
      if (ctx.announcing) return false;
      ctx.chosenSpare = picks[0] || null;
      if (picks[0]) g.note(`    ${picks[0].def.name} is chosen`);
      return true;
    }
    // T41: "choose another target player" (The Lord of Pain): the target is chosen as the trigger goes on the stack, never the
    // event's player (the caster); on resolution it is ctx.chosenPlayer for "the chosen player" (damage rd.player 'chosen')
    if (rd.form === 'player' && rd.another === 'evt_player') {
      const ev = ctx.evt || {}, ex = ev.opp ? { opp: ev.opp } : { self: true };
      if (ctx.announcing) { const was = ctx.tpExclude; ctx.tpExclude = (was || []).concat([ex]); try { chosenPlayer(g, e, ctx); } finally { ctx.tpExclude = was; } return false; }
      const p = ctx.tpPick && ctx.tpPick.get(e);
      if (!p) { g.note('    no legal target player'); return false; }   // 603.3d: it had no legal target
      if (p.opp && (p.opp.dead || (p.opp.game && p.opp.game.eliminated))) return false;   // gone from the game: nothing to deal damage to
      ctx.chosenPlayer = p.self ? g : p.opp;
      return true;
    }
    // T175: "Choose a player with the most life or tied for most life" (The Black Gate): as it resolves, among the players with
    // the most life; the AI takes an opponent among them, the person is asked among the tied opponents (themselves only when alone at the top)
    if (rd.form === 'player_most_life') {
      if (ctx.announcing) return false;
      const all = [g].concat(g.table ? g.table.games.filter(h => h !== g && !h.eliminated) : []), top = Math.max(...all.map(h => h.you.life));
      const tied = all.filter(h => h.you.life === top), opps = g.livingOpps().filter(p => p.game && tied.includes(p.game));
      let pick = !opps.length ? g : opps.length === 1 ? opps[0].game : null;
      if (!pick) { const p = g.pilot.chooseNamedOpp ? g.pilot.chooseNamedOpp(g, opps, cardName(ctx)) || opps[0] : opps[0]; pick = (p && p.game) || opps[0].game; }
      ctx.chosenPlayer = pick === g ? g : g.opps.find(p => p.game === pick); ctx.chosenGame = pick;
      g.note(`    ${cardName(ctx)}: chooses ${pick.name} (${top} life)`);
      return true;
    }
    if (rd.form === 'player') return true;           // "choose an opponent / target player": the later effects read it (chosenOppEffect, chosenPlayer)
    if (rd.form === 'named') return true;            // the Sieges: Game#_entered (def._named)
    if (rd.form !== 'value') return skip(g, ctx, 'choice not modelled: ' + (e.text || ctx.abilityText || '').slice(0, 60));
    if (ctx.announcing) return false;
    // A choice made as the spell or ability resolves (608.2d): kept on ctx for the clauses after it, and on the source for its
    // filters ("of the chosen type", "with the chosen name"); a permanent's choice as it entered is not overwritten.
    const src = ctx.src, keep = (k, v) => { ctx[k] = v; if (src && !(src.zone === 'battlefield' && src[k] != null && (RCH.enterChoices(src.def).length))) src[k] = v; };
    if (rd.kind === 'color') {
      const c = g.pilot.chooseColor ? g.pilot.chooseColor(g, src, Object.assign({}, ctx, { choice: rd })) : null;
      keep('chosenColor', /^[WUBRG]$/.test(c || '') && c !== rd.not ? c : 'WUBRG'.split('').find(x => x !== rd.not));
      g.note(`    ${cardName(ctx)}: chooses ${COLOUR_WORD[ctx.chosenColor]}`);
      return true;
    }
    if (rd.kind === 'creature_type') {
      if (ctx.typeChosen) return true;
      ctx.typeChosen = true;
      keep('chosenType', g.pilot.chooseCreatureType ? g.pilot.chooseCreatureType(g, src, rd) : null);
      if (ctx.chosenType) g.note(`    ${cardName(ctx)}: chooses ${ctx.chosenType}`);
      return !!ctx.chosenType;
    }
    if (rd.kind === 'card_name') {
      keep('chosenName', g.pilot.chooseCardName ? g.pilot.chooseCardName(g, src, rd, ctx) : null);
      if (ctx.chosenName) g.note(`    ${cardName(ctx)}: chooses the name ${ctx.chosenName}`);
      return !!ctx.chosenName;
    }
    if (rd.kind === 'number') {
      const hi = rd.hi == null ? 20 : rd.hi;
      keep('chosenNumber', g.pilot.chooseNumber ? g.pilot.chooseNumber(g, src, rd.lo, hi, ctx) : rd.lo);
      g.note(`    ${cardName(ctx)}: chooses ${ctx.chosenNumber}`);
      return true;
    }
    if (rd.kind === 'parity') {   // P48c: "choose odd or even" (Twins of Discord): read by filter.js 'of that quality'
      const k = g.pilot.chooseParity ? g.pilot.chooseParity(g, src, rd, ctx) : null;
      keep('chosenParity', k === 'odd' || k === 'even' ? k : 'even');
      g.note(`    ${cardName(ctx)}: chooses ${ctx.chosenParity}`);
      return true;
    }
    if (rd.kind === 'card_type') {
      keep('chosenCardType', g.pilot.chooseCardType ? g.pilot.chooseCardType(g, src, rd.opts, null) : rd.opts[0]);
      g.note(`    ${cardName(ctx)}: chooses ${ctx.chosenCardType}`);
      return true;
    }
    return skip(g, ctx, 'choice not modelled (' + rd.kind + '): ' + (e.text || ctx.abilityText || '').slice(0, 60));
  },
  // Dice (706): the reader's form (read/roll_die.js e.rd): how many, which sides, the result table.
  roll_die(g, e, ctx) {
    const rd = e.rd || RRD.read(e, (ctx.rec && ctx.rec.a) || { text: ctx.abilityText || (ctx.spell && ctx.src && ctx.src.def.text) }, ctx.src && ctx.src.def) || {};
    if (rd.unread) { if (ctx.announcing) return false; return skip(g, ctx, 'roll_die: ' + String(rd.unread).slice(0, 80)); }
    // P36: "Roll a d20 and choose target creature you control" (Delina): the target is chosen as it goes on the stack (601.2c /
    // 603.3d), kept for the copy the result makes (ctx.rollTarget); gone or illegal on resolution: no copy
    if (e.target && e.target.object && isTargeted(e)) {
      const f = e.target.object;
      const picks = chosen(g, e, ctx, () => { const cands = g.bf.filter(o => g.isCreature(o) && F.matches(g, f, o, ctx.src) && legalTarget(g, o, ctx)); return cands.length ? [(g.pilot.chooseCreatures(g, cands, 1, 'copy', Object.assign({}, ctx, { copyTarget: true })) || []).find(o => cands.includes(o)) || cands[0]] : []; });
      if (ctx.announcing) return false;
      if (ctx.announced && ctx.announced.has(e)) ctx.rollTarget = picks[0] || null;
    }
    if (rd.form === 'planar' && !ctx.announcing) return rollPlanar(g, rd.n || 1, ctx);
    // Squid Fire Knight: that player's next roll this turn is one die more, and this player ignores one (rollDiceN reads it)
    if (rd.form === 'next_extra') {
      const tg = pickGame(g, chosenPlayer(g, e, ctx));
      if (ctx.announcing || !tg) return false;
      tg.nextDiceExtra = { key: g.table ? g.table.turnId() : g.turnKey, by: g, src: ctx.src && ctx.src.def.name };
      g.note(`    the next time ${tg.name} would roll dice this turn, they roll one more and ${g.name} ignores one`);
      return true;
    }
    // Chaos Dragon: each player rolls; the opponents with the highest result can't be attacked by it this combat (Game#defenderFor)
    if (rd.form === 'each') {
      if (ctx.announcing) return false;
      const who = g.table ? g.table.games.filter(x => !x.dead && !x.eliminated) : [g];
      const res = who.map(x => [x, Math.max(...rollDiceN(x, 1, rd.sides, {}))]), top = Math.max(...res.map(x => x[1]));
      ctx.oppHighest = res.filter(([x, v]) => x !== g && v === top).map(([x]) => x);
      if (ctx.oppHighest.length && ctx.src && ctx.src.zone === 'battlefield') {
        ctx.src.attackBan = { key: g.turnKey, games: ctx.oppHighest };
        g.note(`    ${ctx.src.def.name} can't attack ${ctx.oppHighest.map(x => x.name).join(', ')} this combat (highest result)`);
      }
      if (ctx.next && ctx.next.op === 'restriction') ctx.skipNext = true;   // "…can't attack those players": done here
      return true;
    }
    if (rd.form !== 'roll' || ctx.announcing) return false;   // 'advantage' / 'planar_advantage' / 'reroll' / 'adjust': what the rolls read (def.diceAdvantage, def.planarAdvantage, def.diceReroll, def.diceAdjust)
    const rolls = rollDiceN(g, rd.n, rd.sides, ctx, rd.table);
    const kept = rd.keep === 'high' ? [Math.max(...rolls)] : rolls;
    if (rd.keep) { ctx.dice = kept; if (rd.sides === 20) ctx.d20 = kept[0]; g.note(`    kept ${kept[0]}`); }
    let r = kept.length ? Math.max(...kept) : 0;
    // "and add …" / "and subtract …" (706.2: the result is the roll changed): Wyll's Reversal, Gale's Redirection, The Deck of Many Things
    if (rd.mod) {
      const w = rd.mod.what, thatObj = () => { const x = (ctx.last || [])[0] || (ctx.picked ? [...ctx.picked.values()].flat()[0] : null); return x && (x.obj || x); };
      const k = w === 'max_power' ? Math.max(0, ...g.bf.filter(o => g.isCreature(o)).map(o => g.chars(o).power)) : w === 'hand' ? g.you.hand.length : w === 'that_mv' ? ((thatObj() && thatObj().def && thatObj().def.mv) || 0) : 0;
      r += rd.mod.sign * k;
      g.note(`    result ${r} (${rd.mod.sign > 0 ? '+' : '-'}${k})`);
    }
    r = adjustDie(g, r, rd.table);
    ctx.dieResult = r;
    if (rd.mod && rd.sides === 20) ctx.d20 = r;
    if (!rd.table) return true;                 // the result is read by what follows ("equal to the result")
    const i = rd.table.findIndex(([lo, hi]) => r >= lo && r <= (hi == null ? Infinity : hi));
    if (i < 0) return true;
    run(g, e.modes.options[i], ctx);
    return true;
  },
  // Coins (705): the reader's form (read/flip_coin.js e.rd). The effects under it are the win's.
  flip_coin(g, e, ctx) {
    const rd = e.rd || RFC.read(e, (ctx.rec && ctx.rec.a) || { text: ctx.abilityText || (ctx.spell && ctx.src && ctx.src.def.text) }, ctx.src && ctx.src.def) || {};
    if (rd.unread) { if (ctx.announcing) return false; return skip(g, ctx, 'flip_coin: ' + String(rd.unread).slice(0, 80)); }
    if (ctx.announcing || rd.form === 'thumb') return false;   // Krark's Thumb: a replacement flipCoins reads (def.coinThumb)
    if (rd.may && g.pilot.chooseMay && g.isHuman && !g.pilot.chooseMay(g, ctx, 'flip a coin')) return false;
    const c = F.flipCoins(g, ctx, ctx.src, { until: rd.form === 'until' });
    if (!c.lost && (e.sub || []).length) run(g, e.sub, ctx);
    return true;
  },
  // Kari Zev's Expertise: "You may cast a spell with mana value 2 or less from your hand without paying its mana cost",
  // filed as a cost reduction in a spell: the free cast, as the play permission reads it.
  cost_reduction(g, e, ctx) {
    if (e.rd && e.rd.by === 'play_free') {   // (the reading cost.js parse made with the whole ability; RC_READ's stand-in has no effects)   // T37 (Ignite the Future): the cards this resolution's permission gave are free to play
      if (ctx.announcing) return false;
      const objs = (ctx.granted || []).filter(o => o && o.zone === 'exile');
      for (const o of objs) o.playFree = true;
      if (objs.length) g.note(`    ${objs.map(o => o.def.name).join(', ')}: may be played without paying ${objs.length > 1 ? 'their mana costs' : 'its mana cost'}`);
      return objs.length > 0;
    }
    { const rd = RC_READ(e, ctx);
      if (rd && rd.scope === 'turn') {   // (read/cost.js: the next spell / spells of a kind, this turn)
        if (ctx.announcing) return false;
        // T107: {X} / "for each" counted once, as the effect resolves (Kaza: "as this ability resolves"; 608.2h)
        let n = rd.n;
        if (rd.amount) { n = F.quantity(g, e.n, ctx, null); if (n == null || !Number.isFinite(n)) { g.skip(cardName(ctx), 'turn cost cut amount: ' + String(e.text || '').slice(0, 120)); return false; } }
        (g.turnCuts = g.turnCuts || []).push({ turn: g.table ? g.table.turnId() : g.turnKey, next: rd.next, kind: rd.kind, words: rd.spellWords || null, fromExile: !!rd.fromExile, n, from: cardName(ctx) });
        g.note(`    ${rd.next ? 'the next ' : ''}${rd.spellWords || rd.kind ? (rd.spellWords || rd.kind) + ' ' : ''}spell${rd.next ? '' : 's'}${rd.fromExile ? ' cast from exile' : ''} cast this turn: {${n}} less`);
        return true;
      } }
    const m = /^you may cast a spell with mana value (\d+) or less from your hand without paying its mana cost\.?$/i.exec(String(e.text || '').trim());
    if (!m || !(ctx.spell || ctx.trigger || ctx.activated)) return false;
    return OPS.play_from_zone(g, { op: 'play_from_zone', zone_from: 'hand', target: { who: 'you', object: { mv_cmp: { op: '<=', n: +m[1] } } }, text: e.text }, ctx);
  }, cost_increase() { return false; },
};

/**
 * A v7 restriction on resolution ("target creature can't block this turn", "spells you control can't be countered this turn",
 * "that creature doesn't untap during its controller's next untap step"). What the kernel does not model is a logged skip.
 */
const LURE_ONE_E = new Map();   // P54c rd.lureOne: the effect aimed at its one target creature (one object per wording: copies share it)
function restrictOnce(g, e, ctx, rd) {
  if (rd.lureOne) { const key = JSON.stringify(e.target) + '|' + (e.text || ''); if (!LURE_ONE_E.has(key)) LURE_ONE_E.set(key, Object.assign({}, e, { rd, target: rd.lureOne === 'self' ? { who: 'you', object: { or_self: true } } : { who: 'any', n_targets: 1, object: { types: ['creature'] } } })); e = LURE_ONE_E.get(key); }
  const text = e.text || ctx.abilityText || '', k = rd.k;
  if (rd.form === 'kw') {
    const kws = rd.kws, f0 = (e.target && e.target.object) || {};
    // P54b: the ban rides on the earlier effect's target (rd.pickOf); any permanent type it names, not only creatures
    const pk = rd.pickOf || e._pickOf;
    if (pk && ctx.announcing) return false;
    // (a spell's effects may be copies of the parsed ones: the earlier effect is found by its op and target words)
    const pkey = pk && ctx.picked ? (ctx.picked.has(pk) ? pk : [...ctx.picked.keys()].find(k => k && k !== e && k.op === pk.op && JSON.stringify(k.target) === JSON.stringify(pk.target))) : null;
    const hit = rd.dealtWay ? [...new Set((ctx.dealtTo || []).filter(x => x && x.def && x.zone === 'battlefield' && (x.home || g).isCreature(x)))]   // T100: "each creature dealt damage this way"
      : pk ? ((pkey && ctx.picked.get(pkey)) || []).filter(x => x && x.zone === 'battlefield' && legalTarget(g, x, ctx)) : restrictionTargets(g, e, ctx, rd.harm, (f0.types || []).some(t => t !== 'creature'));   // P54c: detain of a nonland permanent
    if (ctx.announcing) return false;
    for (const o of hit) for (const kw of kws) (o.home || g).addMod(o, Object.assign({ kw, until: untilOf(e) }, /^no_activate|^lure_/.test(kw) ? { src: cardName(ctx) } : {}, untilOf(e) === 'next_turn' ? { by: g } : {}));   // P54b: 'until your next turn' is the caster's (Game#yourTurn)
    if (hit.length) { g.note(`    ${hit.length > 1 ? hit.length + ' creatures' : (g.isForeign(hit[0]) ? hit[0].home.name + "'s " : '') + hit[0].def.name}: ${kws.join(', ').replace(/_/g, ' ')}`); if (g.table) g.table.crossDirty = true; }
    return hit.length > 0;
  }
  switch (rd.form) {
    case 'untap': {
      // "Tap target creature. It doesn't untap during its controller's next untap step": the tap already froze it.
      if (ctx.announcing) { if (rd.tapFreeze) return false; }
      else if (ctx.tapFroze && ctx.prevDid != null && !rd.self) { ctx.tapFroze = false; return !!ctx.prevDid; }
      const lasting = rd.lasting;
      const f = e.target && e.target.object;
      const hit = !f || (f.or_self && !f.types) ? (ctx.src && ctx.src.zone === 'battlefield' ? [ctx.src] : []) : restrictionTargets(g, e, ctx, true, true);
      if (ctx.announcing) return false;
      for (const o of hit) { if (lasting) o.untapLock = { src: ctx.src, while: (g.table || g)._curWhile || null }; else o.frozen = true; (o.home || g).dirty(); }   // (P33b: "for as long as ~ remains tapped")
      if (hit.length) g.note(`    ${hit.length > 1 ? hit.length + ' permanents' : hit[0].def.name} won't untap${lasting ? ' while ' + cardName(ctx) + ' stays' : ' during the next untap step'}`);
      return hit.length > 0;
    }
    case 'uncounterable': {
      if (ctx.announcing) return false;
      const sp = ctx.evt && ctx.evt.obj && ctx.evt.obj.zone === 'stack' ? ctx.evt.obj : null;
      if (sp && rd.thatSpell) { sp.uncounterable = true; return true; }
      if (rd.byColours) { if (g.table) { g.uncounterableBy = { key: g.table.turnId(), colours: rd.byColours }; g.note(`    your spells can't be countered by ${rd.byColours.join(' or ')} spells this turn`); } return !!g.table; }   // T36 (Autumn's Veil)
      if (g.table) g.uncounterableKey = g.table.turnId();
      return true;
    }
    case 'cast_ban': {
      if (ctx.announcing || !g.table) return false;
      const T = g.table, f = (e.target && e.target.object) || {}, who = e.target && e.target.who;
      const types = (f.types || []).map(t => String(t).toLowerCase()).filter(t => t !== 'spell' && t !== 'card');
      const ban = { types, by: g, round: T.round, opps: who !== 'each_player' && who !== 'you', only: who === 'you' ? g : who === 'target_opponent' || who === 'target_player' ? (playerPickOf(g, e, ctx) || null) : null, src: cardName(ctx) };
      if (e.duration === 'until_your_next_turn') { ban.round = T.round - 1; ban.ends = 'start'; }   // ends as your next turn begins (T80: Table#_beginTurn, whatever the seat order)
      else if (!e.duration || e.duration === 'eot') ban.turn = T.turnId();
      else return skip(g, ctx, 'cast ban of this duration (' + e.duration + '): ' + text.slice(0, 60));
      if ((who === 'target_opponent' || who === 'target_player') && !ban.only) return false;
      (T.castBans || (T.castBans = [])).push(ban);
      g.note(`    ${ban.only ? (ban.only === g ? g.name : ban.only.name) : ban.opps ? 'opponents' : 'players'} can't cast ${types.length ? types.join(' or ') + ' ' : ''}spells ${ban.turn ? 'this turn' : 'until ' + g.name + "'s next turn"}`);
      return true;
    }
    // "Your opponents can't gain life this turn" (Roiling Vortex), "Target player can't gain life this turn".
    case 'life_ban': case 'loss_ban': {
      if (ctx.announcing || !g.table) return false;
      const T = g.table, who = e.target && e.target.who, list = rd.form === 'life_ban' ? 'lifeBans' : 'lossBans';
      // T18 (rd.that): "they" = the players this ability's damage was dealt to (ctx.dealtTo), else the event's player
      const thatSeats = () => { const d = (ctx.dealtTo || []).map(x => (x && x.you ? x : x && x.game)).filter(x => x && x.you); if (d.length) return [...new Set(d)]; const p = thatOppOf(g, ctx); return p && p.game ? [p.game] : []; };
      const seats = rd.that ? thatSeats() : who === 'you' ? [g] : who === 'each_player' ? T.games.filter(x => !x.eliminated) : who === 'target_player' || who === 'target_opponent' ? [playerPickOf(g, e, ctx)].filter(Boolean) : g.livingOpps().map(p => p.game).filter(Boolean);
      if (rd.that && !seats.length) return skip(g, ctx, "restriction: no player for 'that player / they'");
      (T[list] = (T[list] || []).filter(b => b.turn === T.turnId() || b.turn === 'game')).push({ turn: rd.game ? 'game' : T.turnId(), seats: new Set(seats.map(x => x.seat)), src: cardName(ctx) });
      g.note(`    ${seats.map(x => x.name).join(', ')} can't ${rd.form === 'life_ban' ? 'gain' : 'lose'} life ${rd.game ? 'for the rest of the game' : 'this turn'}`);
      return seats.length > 0;
    }
    // T155: "that player can't activate abilities that aren't mana abilities" this turn (Abeyance): T.actBans, on the player the
    // ability's target-player pick names (the cast ban before it in the same sentence), else this effect's own pick
    case 'act_ban': {
      if (ctx.announcing || !g.table) return false;
      const T = g.table, pk = ctx.tpPick ? [...ctx.tpPick.values()].find(v => v && (v.self || v.opp)) : null;
      const p = pk ? (pk.self ? g : pk.opp.game) : playerPickOf(g, e, ctx);
      if (!p) return false;
      (T.actBans = (T.actBans || []).filter(b => b.turn === T.turnId())).push({ turn: T.turnId(), seat: p.seat, nonmana: !!rd.nonmana, src: cardName(ctx) });
      g.note(`    ${p.name} can't activate abilities that aren't mana abilities this turn`);
      return true;
    }
    // P54d: "Target player can't play lands this turn" (Turf Wound): Game#landBanWhy reads T.landBans
    case 'land_ban': {
      if (ctx.announcing || !g.table) return false;
      const T = g.table, p = playerPickOf(g, e, ctx);
      if (!p) return false;
      (T.landBans = (T.landBans || []).filter(b => b.turn === T.turnId())).push({ turn: T.turnId(), seat: p.seat, src: cardName(ctx) });
      g.note(`    ${p.name} can't play lands this turn`);
      return true;
    }
    case 'mana_persists': {
      if (ctx.announcing) return false;
      if (ctx.manaKept) return true;                                                // "…this mana": kept by the add itself (OPS.add_mana)
      const syms = (rd.colors && rd.colors.length ? rd.colors : ((ctx.abilityText || '').match(/\{[WUBRG]\}/g) || []).map(x => x[1]));
      g.persistTurn = { key: g.turnKey, colors: syms.length ? syms.join('') : 'all' };
      return true;
    }
    case 'spend_only':
      // T122: the add before it put the mana into the pool with this restriction (OPS.add_mana poolRec: ctx.manaOnly)
      if (ctx.announcing) return false;
      if (ctx.manaOnly) return true;
      return skip(g, ctx, 'spend-only rider on mana a spell or ability adds: the mana is not restricted');
    case 'lose_kw': {
      // "Permanents your opponents control lose hexproof and indestructible until end of turn" (Shadowspear): named keywords only
      if (rd.unread) return skip(g, ctx, 'restriction (' + k + ') on resolution not modelled: ' + text.slice(0, 70));
      const kws = rd.loseKw;
      const hit = restrictionTargets(g, e, ctx, true, true);
      if (ctx.announcing) return false;
      for (const o of hit) (o.home || g).addMod(o, { loseKw: kws, until: untilOf(e) });
      if (hit.length) { g.note(`    ${hit.length > 1 ? hit.length + ' permanents' : hit[0].def.name} lose${hit.length > 1 ? '' : 's'} ${kws.join(' and ')}`); if (g.table) g.table.crossDirty = true; }
      return hit.length > 0;
    }
    default:
      return skip(g, ctx, 'restriction (' + k + ') on resolution not modelled: ' + text.slice(0, 70));
  }
}
/** The player an effect about "target player / opponent" chose (announce's chosenPlayer), as a seat. */
function playerPickOf(g, e, ctx) {
  const p = ctx.tpPick && ctx.tpPick.get(e);
  if (p) return p.self ? g : (p.opp && p.opp.game) || null;
  if (e.target && e.target.who === 'you') return g;
  return (g.targetOpp() || {}).game || null;
}
/** What a one-shot restriction lands on: your own creatures for a benefit, the other players' for a hindrance. */
/** T36: an adapt (its "no +1/+1 counters on it" condition, on the counter or its branch) by a creature marked this turn by Biomancer's
 *  Familiar: its "no +1/+1 counters" test is true, once (701.46a; the mark is used up). */
function adaptFreeNow(g, e, ctx) {
  const s = ctx && ctx.src, T = g.table;
  if (!s || !T || s.adaptFree !== T.turnId() || ctx.announcing) return false;
  // adapt N (701.46a): the condition read/keyword.js actions gives (or the data's branch) inside an ability that says "adapt N"
  if (!/\badapt \d+\b/i.test(String(ctx.abilityText || '')) || !/\bno \+1\/\+1 counters? on it\b/i.test(String((e.condition && e.condition.text) || ''))) return false;
  s.adaptFree = null; return true;
}
function restrictionTargets(g, e, ctx, harm, anyPermanent) {
  const f = (e.target && e.target.object) || null;
  const sj = RS.of(e, { text: ctx.abilityText }).subject;
  const isC = o => anyPermanent || (o.home || g).isCreature(o);
  if (!f || (f.or_self && !f.types && !f.sub && !f.text)) return ctx.src && ctx.src.zone === 'battlefield' && isC(ctx.src) ? [ctx.src] : [];
  // "it" / "that creature": the permanent the ability is about.
  if (sj.anaphor) {
    // (P33b: the one object the ability targeted comes before the trigger's event object: "When this creature enters, tap target
    // creature an opponent controls. That creature doesn't untap …" is the target, not the entering creature: Dungeon Geists)
    const pk = ctx.picked ? [...new Set([...ctx.picked.values()].flat().filter(o => o && o.def))] : [];
    const it = [].concat(ctx.last || [], pk.length === 1 ? pk : [], ctx.evt && ctx.evt.obj ? [ctx.evt.obj] : []).filter(o => o && o.zone === 'battlefield' && isC(o));
    if (it.length) return it.slice(0, 1);
  }
  const any = Object.assign({}, f, { controller: null, all: null, text: sj.textTheirs ? null : sj.ftext != null ? sj.ftext : f.text });
  const theirs = f.controller === 'opp' || sj.theirs;
  // T80: "Creatures target opponent controls attack this turn if able. During that player's next untap step, creatures they
  // control don't untap" (Imaginary Threats, Incite War, Quick Draw): that one player's permanents, not every opponent's
  if (f.all && playerWho(e) && g.table && !ctx.announcing) {
    const pick = ctx.tpPick && ctx.tpPick.has(e) ? ctx.tpPick.get(e) : ctx.tpFollow && ctx.tpFollow.has(e) ? ctx.tpFollow.get(e) : undefined;
    if (pick === undefined) { skip(g, ctx, 'restriction: the target player was not chosen: ' + (e.text || ctx.abilityText || '')); return []; }
    const h = pick && (pick.self ? g : pick.opp && !pick.opp.dead ? pick.opp.game : null);
    return h ? h.bf.filter(o => isC(o) && F.matches(g, any, o, ctx.src)) : [];
  }
  if (f.all) {
    const mine = theirs ? [] : g.bf.filter(o => isC(o) && F.matches(g, any, o, ctx.src));
    const others = f.controller === 'you' || !g.table ? [] : g.foreignBf().filter(o => isC(o) && F.matches(g, any, o, ctx.src));
    return harm ? others.concat(f.controller ? [] : mine) : mine.concat(f.controller === 'any' ? others : []);
  }
  const n = (e.target && e.target.n_targets) || 1;
  if (harm || theirs) {
    if (!g.table) return [];
    // A target "creature" with no controller named is any creature on the table (115.1): the person is offered their own too;
    // the AI aims a hindrance at an opponent's.
    const own = !theirs && f.controller !== 'opp' && g.isHuman ? g.bf.filter(o => isC(o) && F.matches(g, any, o, ctx.src)) : [];
    const pick = () => g.pilot.chooseEnemyTargets(g, g.foreignBf().filter(o => isC(o) && F.matches(g, any, o, ctx.src) && !hexBars(g, o) && !(o.home || g).hasKw(o, 'shroud')).concat(own), n, RS.of(e, { text: ctx.abilityText }).form === 'block_req' ? 'block_req' : 'tap');   // T4: the person's prompt names a block requirement (provoke) as one
    return isTargeted(e) ? chosen(g, e, ctx, pick) : ctx.announcing ? [] : pick();
  }
  return ownTargets(g, e, ctx, { creatures: !anyPermanent });
}

/** set_pt has no op of its own in the table: a doubling or a switch is the pump reader's, the rest is a shape. */
function setPT(g, e, ctx) {
  const rd = shapeRead(e, ctx);
  if (rd.form === 'by' && rd.by === 'pump') { const dr = PUMP.doubling(e); if (!dr) return null; return dr.switch ? OPS.pump(g, PUMP_OF.get(e) || (PUMP_OF.set(e, Object.assign({}, e, { op: 'pump' })), PUMP_OF.get(e)), ctx) : doublePT(g, e, ctx, dr); }
  return shapeOp(g, e, ctx);
}
const RD_SHAPE = require('./read/change_type');
const RD_TF = require('./read/transform_flip');
const LAY = require('./layers');
function shapeRead(e, ctx) {
  if (e.rd && (e.rd.form || e.rd.unread)) return e.rd;
  // a copy of the effect made as it ran (its player bound): the reading of the card's own effect it was copied from
  const sig = x => JSON.stringify([x.op, x.becomes || null, x.duration || null, x.pump || null, x.text || null]);
  for (const d of [ctx.src && ctx.src.def, ctx.src && ctx.src.shape && ctx.src.shape.def0].filter(Boolean)) for (const k of ['statics', 'triggers', 'activated', 'loyaltyAbilities']) for (const rec of d[k] || []) {
    let hit = null; const walk = es => { for (const x of es || []) { if (!x || typeof x !== 'object') continue; if (!hit && x !== e && x.op === e.op && x.rd && (x.rd.form || x.rd.unread) && sig(x) === sig(e)) hit = x; walk(x.sub); } };
    walk(rec.a && rec.a.effects);
    if (hit) { Object.defineProperty(e, 'rd', { value: hit.rd, enumerable: false, writable: true, configurable: true }); return hit.rd; }
  }
  return RD_SHAPE.read(e, (ctx.rec && ctx.rec.a) || (ctx.triggerRec && ctx.triggerRec.a) || { kind: 'activated', text: ctx.abilityText || e.text || '', effects: [e] }, ctx.src && ctx.src.def);
}
/**
 * A resolved "becomes / is / loses …" (change_type, set_pt): the permanents the sentence is about get its fields as one
 * effect with one timestamp (layers.js). Targets are chosen as the spell or ability goes on the stack; a group is found
 * on resolution; "it" is what the step before acted on.
 */
function shapeOp(g, e, ctx, rdOver) {
  const rd = rdOver || shapeRead(e, ctx);
  if (rd.form === 'part') {
    // said in the same sentence as the change before it ("becomes an X/X creature"), and applied with it as one effect:
    // the deck check's coverage hears that this half was done too (it changes nothing more by itself)
    const done = !ctx.announcing && !!(ctx.shapeDid && (ctx.shapeDid.has(rd.of) || ctx.shapeDid.has(rd.of.rd)));
    if (done && COV.COV.on) COV.credit();
    return done;
  }
  if (rd.form === 'by') return ctx.announcing ? false : shapeBy(g, e, ctx, rd);
  if (rd.form === 'cda') return false;
  if (rd.form === 'text_change') {
    // 612: one creature type of the creature the step before took is replaced on its type line. A type its rules text
    // names is a change to that text the engine does not make (a gap).
    if (ctx.announcing) return false;
    const to = rd.to, hosts = (ctx.last || []).filter(o => o.zone === 'battlefield' && (o.home || g).isCreature(o));
    if (!hosts.length) return false;
    for (const o of hosts) {
      const types = o.def.subLc.filter(t => t !== to);
      if (!types.length) continue;
      const named = t => String(o.def.text || '').toLowerCase().split(o.def.name.toLowerCase()).join(' ').split(/[^a-z]+/).some(w => w === t || w === t + 's');
      const from = g.pilot.chooseReplacedType ? g.pilot.chooseReplacedType(g, o, types, named) : (types.find(t => !named(t)) || types[0]);
      if (named(from)) { skip(g, ctx, 'text change inside its rules text: ' + from + ' → ' + to); continue; }
      o.subSwap = { from, to }; (o.addedSubs = o.addedSubs || []).push({ sub: to, until: null, entry: o.bfEntries || 0 });
      g.note(`    ${o.def.name}: ${from} becomes ${to}`);
    }
    (g.table || g).crossDirty = true; g.dirty();
    return true;
  }
  if (rd.form !== 'shape') return ctx.announcing ? false : skip(g, ctx, e.op + ' not read: ' + String(rd.unread || e.text || ctx.abilityText || '').slice(0, 80));
  const sc = rd.scope, sp = rd.sp, src = ctx.src;
  const table = () => (g.table ? g.table.games : [g]).flatMap(h => h.bf);
  const fitsF = (o, f) => { if (!f) return true; const h = o.home || g, ff = Object.assign({}, f, { controller: null, all: null, other: null }); const nb = ff.nonbasic, nl = ff.nonland; delete ff.nonbasic; delete ff.nonland; return !(nb && o.def.supertypes.has('basic')) && !(nl && o.def.isLand) && F.matches(h, ff, o, src); };
  let objs;
  if (sc.k === 'target') {
    const f = sc.filter || {};
    const legal = () => table().filter(o => o.zone === 'battlefield' && !(sc.other && o === src) && (f.controller === 'you' ? !g.isForeign(o) : f.controller === 'opp' ? g.isForeign(o) : true) && fitsF(o, f) && legalTarget(g, o, ctx));
    objs = chosen(g, e, ctx, () => { const c = legal(); if (ctx.want && (sc.n || 1) === 1 && c.includes(ctx.want)) return (ctx.aimed = [ctx.want]); if (sp.chosenLand && g.pilot.chooseLandToChange) { const l = g.pilot.chooseLandToChange(g, ctx); return l && c.includes(l) ? [l] : []; } return (g.pilot.chooseShapeTargets ? g.pilot.chooseShapeTargets(g, c, sc.n || 1, { harm: sp.harm, upTo: sc.upTo, src, pt: sp.pt, onlyPT: !!sp.pt && !sp.types && !sp.subs && !sp.loseAbilities && !sp.colors, animate: !!(sp.types && (sp.types.add || sp.types.set || []).includes('creature')) && !sp.loseAbilities }) : c.slice(0, sc.n || 1)).filter(o => c.includes(o)).slice(0, sc.n || 1); });
    if (ctx.announcing) { const pk = ctx.picked && ctx.picked.get(e); if (pk && pk.length) ctx.aimed = pk.slice(); return false; }
  } else {
    if (ctx.announcing) return false;
    if (sc.k === 'self') objs = src && src.zone === 'battlefield' ? [src] : [];
    else if (sc.k === 'host') objs = src && src.attachedTo && src.attachedTo.zone === 'battlefield' ? [src.attachedTo] : [];
    else if (sc.k === 'it') {
      const aimedStep = !!(ctx.rec && ctx.rec.a && (ctx.rec.a.effects || []).some(x => x !== e && x.target && x.target.n_targets)) || !!(ctx.triggerRec && ctx.triggerRec.a && (ctx.triggerRec.a.effects || []).some(x => x !== e && x.target && x.target.n_targets));
      const cands = [].concat(ctx.blinked || [], ctx.last || [], ctx.aimed ? [].concat(ctx.aimed) : [], ctx.evt && ctx.evt.obj && !aimedStep ? [ctx.evt.obj] : []);
      if (!cands.length && ctx.picked) for (const xs of ctx.picked.values()) for (const x of xs || []) if (x && x.zone === 'battlefield') cands.push(x);
      const live = [...new Set(cands)].filter(o => o && o.zone === 'battlefield');
      objs = ctx.last && ctx.last.length ? live.filter(o => ctx.last.includes(o) || (ctx.blinked || []).includes(o)) : live.slice(0, 1);
      if (!objs.length) objs = live.slice(0, 1);
    } else if (sc.k === 'each') {
      let whose = sc.whose, games = null;
      if (whose === 'target_player') { const tp = ctx.tpNow || (ctx.tpPick && [...ctx.tpPick.values()][0]) || null; games = tp && tp.self ? [g] : tp && tp.opp && tp.opp.game ? [tp.opp.game] : oppsFor(g, side(e, ctx, 'opp1')).map(p => p.game).filter(Boolean); }
      objs = table().filter(o => o.zone === 'battlefield' && !(sc.other && o === src) && (games ? games.includes(o.home || g) : whose === 'you' ? !g.isForeign(o) : whose === 'opp' ? g.isForeign(o) : true) && fitsF(o, sc.filter));
    } else objs = [];
  }
  if (sp.unlessIs) objs = objs.filter(o => !(o.def.types.has(sp.unlessIs) || F.hasSub(o.home || g, o, sp.unlessIs)));
  if (!objs.length) return false;
  if (sp.may && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, e.text || ctx.abilityText || 'you may have it change')) return false;
  // the numbers an effect locks in as it resolves (608.2h): X, and "where X is …"
  const lock = v => {
    if (v == null || typeof v === 'number') return v;
    if (v === 'x') return Math.max(0, ctx.x != null ? ctx.x : (src && src.xPaid) || 0);
    if (v.q) { if (/^its mana value$/.test(v.q)) return v; const n = F.quantity(g, { kind: 'variable', formula: v.q }, ctx, null); return n == null || !Number.isFinite(n) ? NaN : n; }
    return NaN;
  };
  let one = sp;
  if (sp.chosenLand) { const ty = ctx.chosenLandType; if (!ty) return false; one = Object.assign({}, sp, { subs: { set: [ty], kind: 'land' } }); }   // the type chosen as it resolves
  // P23b: the choice the change names (read/change_type.js): the source's as it entered ('src'), the one this ability made
  // just before ('that': ctx), or one made now as it resolves ('pick', 608.2d; the person is asked through human.js)
  if (sp.chosen || sp.chosenC || sp.chosenL) {
    const subIn = (sb, k, v) => (sb && (sb.set || sb.add || []).includes(k) ? Object.assign({}, sb, sb.set ? { set: sb.set.map(x => (x === k ? v : x)) } : { add: sb.add.map(x => (x === k ? v : x)) }) : sb);
    if (sp.chosen) {
      let t = sp.chosen === 'src' ? src && src.chosenType : ctx.chosenType;
      if (!t && sp.chosen === 'pick' && g.pilot.chooseCreatureType) { t = g.pilot.chooseCreatureType(g, src, { harm: sp.harm }); if (t) { ctx.chosenType = t; g.note(`    ${cardName(ctx)}: chooses ${t}`); } }
      if (!t) return skip(g, ctx, e.op + ': no creature type was chosen: ' + String(e.text || ctx.abilityText || '').slice(0, 60));
      one = Object.assign({}, one, { subs: subIn(one.subs, '$type', String(t).toLowerCase()) });
    }
    if (sp.chosenC) {
      let c = sp.chosenC === 'src' ? src && src.chosenColor : ctx.chosenColor;
      if (!c && sp.chosenC === 'pick' && g.pilot.chooseColor) { c = g.pilot.chooseColor(g, src, Object.assign({}, ctx, { forShape: objs })); if (/^[WUBRG]$/.test(c || '')) { ctx.chosenColor = c; g.note(`    ${cardName(ctx)}: chooses ${COLOUR_WORD[c]}`); } }
      if (!/^[WUBRG]$/.test(c || '')) return skip(g, ctx, e.op + ': no colour was chosen: ' + String(e.text || ctx.abilityText || '').slice(0, 60));
      const cs = one.colors; one = Object.assign({}, one, { colors: cs.set ? { set: cs.set.map(x => (x === '$color' ? c : x)) } : { add: cs.add.map(x => (x === '$color' ? c : x)) } });
    }
    if (sp.chosenL) {
      let t = sp.chosenL === 'src' ? src && src.chosenLandType : ctx.chosenLandType;
      if (!t && sp.chosenL === 'pick' && g.pilot.chooseBasicLandType) { t = g.pilot.chooseBasicLandType(g, objs[0], ctx); if (t) { ctx.chosenLandType = String(t).toLowerCase(); g.note(`    ${cardName(ctx)}: chooses ${t}`); } }
      if (!t) return skip(g, ctx, e.op + ': no basic land type was chosen: ' + String(e.text || ctx.abilityText || '').slice(0, 60));
      one = Object.assign({}, one, { subs: subIn(one.subs, '$land', String(t).toLowerCase()) });
    }
    one = Object.assign({}, one, { chosen: null, chosenC: null, chosenL: null });
  }
  if (sp.pt) { const p = lock(sp.pt.p), t = lock(sp.pt.t); if (Number.isNaN(p) || Number.isNaN(t)) return skip(g, ctx, e.op + ': amount not read: ' + JSON.stringify(sp.pt)); one = Object.assign({}, one, { pt: { p, t } }); }
  const d = rd.dur;
  const until = d.k === 'eot' ? 'eot' : d.k === 'next_turn' ? 'next_turn' : d.k === 'while_src' ? { k: 'while_src', src, entry: (src && src.bfEntries) || 0, home: (src && src.home) || g } : d.k === 'while_counter' ? { k: 'while_counter', kind: d.kind } : 'perm';
  if (until.k === 'while_src' && !(src && src.zone === 'battlefield')) return false;                    // 611.2b: the source already left
  for (const o of objs) {
    LAY.add(g, o, one, until, src);
    (o.home || g).dirty();
  }
  g.dirty();
  (ctx.shapeDid = ctx.shapeDid || new Set()).add(e).add(rd);
  ctx.last = objs.slice();
  const nameOf = o => (o.home && o.home !== g ? o.home.name + "'s " : '') + (o.shape ? o.shape.def0.name : o.def.name);
  const who = objs.length > 3 ? objs.length + ' permanents' : objs.map(nameOf).join(', '), tail = d.k === 'eot' ? ' until end of turn' : d.k === 'next_turn' ? ' until your next turn' : '';
  const ptW = one.pt ? [one.pt.p, one.pt.t].map(v => (v == null ? '-' : typeof v === 'number' ? v : 'its mana value')).join('/') : '';
  if (one.types && (one.types.add || one.types.set || []).includes('creature') && !one.loseAbilities) g.note(`    ${who} becomes a ${ptW ? ptW + ' ' : ''}creature${one.kws ? ' with ' + one.kws.join(', ') : ''}${tail}`);
  else {
    const words = [];
    if (one.loseAbilities) words.push('loses all abilities');
    if (one.types || one.subs || one.everyCreature || one.loseTypes) words.push('is now ' + (objs[0].def.typeLine || [...objs[0].def.types].join(' ') + (objs[0].def.subtypes.length ? ' — ' + objs[0].def.subtypes.join(' ') : '')));
    if (one.colors) words.push(one.colors.set ? (one.colors.set.length ? 'is ' + one.colors.set.join('') : 'is colorless') : 'is also ' + one.colors.add.join(''));
    if (one.pt) words.push('has base power and toughness ' + ptW);
    g.note(`    ${who} ${words.join(', ') || 'changes'}${tail}`);
  }
  return true;
}
/** A change that is another part's or a keyword's (read/change_type.js form 'by'): done where that part does it. */
function shapeBy(g, e, ctx, rd) {
  if (rd.by === 'daynight' && g.table && rd.day != null) { g.table.setDayNight(rd.day ? 'day' : 'night'); return true; }
  if (rd.by === 'aura_swap') return true;                                   // Animate Dead: the return and the attach beside it are that change
  if (rd.by === 'crew' || rd.by === 'station') return true;                  // P23b: Game#crew; k7d.js (Game#isCreature at N+)
  return rd.parked ? false : skip(g, ctx, e.op + ' (' + rd.by + ') not modelled: ' + String(e.text || ctx.abilityText || '').slice(0, 70));
}

// The reader's fields for a prevention effect: read with the card (cards.js), else from the ability's words as it runs.
function pvRead(e, ctx) {
  if (e.rd && e.rd.form && e.rd.form !== 'unread') return e.rd;
  const at = ctx.abilityText || e.text || '';
  return PD.read(e, { kind: 'activated', text: PD.VERB.test(String(e.text || '').toLowerCase()) ? e.text : at, effects: [e] }, ctx.src && ctx.src.def);
}
const pvAdj = (h, o, adj) => (adj || []).every(a => (a.length === 1 ? require('./table').colourNow(o).includes(a)
  : a.startsWith('subs:') ? a.slice(5).split('|').some(sb => F.hasSub(h, o, sb))   // T143 (read/prevent_damage.js tgtWords)
  : a.startsWith('pow>=') ? h.chars(o).power >= +a.slice(5) : a.startsWith('kw:') ? h.chars(o).keywords.has(a.slice(3))
  : a === 'attacking' ? !!o.attacking : a === 'blocking' ? !!o.blocking : a === 'in_combat' ? !!(o.attacking || o.blocking) : a === 'tapped' ? !!o.tapped : a === 'untapped' ? !o.tapped
  : a === 'legendary' ? !!o.def.isLegendary : a === 'multicolored' ? require('./table').colourNow(o).length > 1
  : a === 'unblocked' ? !!o.attacking && !(h.combat && h.combat.blocked && h.combat.blocked.has(o)) : a === 'blocked' ? !!(h.combat && h.combat.blocked && h.combat.blocked.has(o)) : h.chars(o).types.has(a)));
// A fog filed under another op ("Prevent all combat damage that would be dealt this turn [by non-Spider creatures]"): the
// same reader, the same shield.
function fogLine(e) {
  if (e.rdFog === undefined) { const rd = PD.VERB.test(String(e.text || '').toLowerCase()) ? PD.readLine(e.text, null) : null; Object.defineProperty(e, 'rdFog', { value: rd && rd.dur === 'turn' && rd.combat === true && rd.to.k === 'any' && rd.amount === 'all' && !rd.redirect && !rd.noAssign && !rd.both && (!rd.from || (rd.from.creature && !rd.from.chosen && !rd.from.target && !rd.from.that && !rd.from.self)) ? Object.assign(rd, { form: 'shield' }) : null, enumerable: false, writable: true }); }
  return e.rdFog;
}
function setFog(g, rd, src) {
  if (!g.table || !rd) return false;
  PV.add(g, { rd, h: g, obj: src || null });
  g.note('    all combat damage this turn is prevented' + (rd.from && rd.from.notSubs ? ' except by ' + rd.from.notSubs.join('/') + 's' : ''));
  return true;
}

const DICE = /\broll (a|an|one|two|three|four|five|six|seven|x|\d+) (four|six|eight|ten|twelve|twenty)-sided dic?e\b(?: plus an additional [a-z-]+ die for each ([^.]+?))?(?: for each ([^.]+?))?(?:\.|,|$)/i;
const SIDES = { four: 4, six: 6, eight: 8, ten: 10, twelve: 12, twenty: 20 };
/** Roll the dice an effect names; results on ctx.dice, one die_roll event each (Mr. House, Clown Car, Luck Bobblehead). */
function rollDice(g, m, ctx) {
  const w = m[1].toLowerCase();
  let n = /^x$/.test(w) ? (ctx.x || (ctx.src && ctx.src.xPaid) || 0) : (F.WORD_NUM[w] || (w === 'a' || w === 'an' ? 1 : +w) || 1);
  const per = m[4] || null;
  if (per) { const k = /^(?:an? |each )?([a-z]+?)s? you control$/i.exec(per.trim()); n = k ? g.bf.filter(o => F.hasSub(g, o, k[1].toLowerCase()) || o.def.types.has(k[1].toLowerCase())).length : n; }
  if (m[3] && /treasure/i.test(m[3])) n += ctx.treasureMana || 0;
  return rollDiceN(g, n, SIDES[m[2].toLowerCase()] || 6, ctx);
}
function rollDiceN(g, n, sides, ctx, table) {
  // "If you would roll one or more dice, instead roll that many dice plus one and ignore the lowest roll" (Barbarian Class, Wyll).
  const extra = g.bf.some(o => !o.neutered && o.def.diceAdvantage) ? 1 : 0;   // read/roll_die.js 'advantage'
  // Squid Fire Knight (read/roll_die.js 'next_extra'): one die more this once; its controller ignores one (the highest, unless it is their own roll)
  const nx = g.nextDiceExtra && g.nextDiceExtra.key === (g.table ? g.table.turnId() : g.turnKey) ? g.nextDiceExtra : null;
  if (nx) g.nextDiceExtra = null;
  let rolls = [];
  for (let i = 0; i < n + extra + (nx ? 1 : 0); i++) rolls.push(1 + Math.floor(g.rng() * sides));
  if (extra) { rolls.sort((a, b) => a - b); rolls = rolls.slice(1); }
  if (nx) { rolls.sort((a, b) => a - b); const gone = nx.by === g ? rolls.shift() : rolls.pop(); g.note(`    ${nx.by.name} ignores a roll of ${gone} (${nx.src || 'one more die'})`); }
  // Monitor Monitor (read/roll_die.js 'reroll'): once each turn, pay {1} to reroll the dice that came up low
  const mm = g.bf.find(o => !o.neutered && o.def.diceReroll && (!o.used || o.used.reroll !== g.turnKey));
  const low = rolls.map((r, i) => (table ? table.findIndex(([lo, hi]) => r >= lo && r <= (hi == null ? Infinity : hi)) < table.length - 1 : r <= sides / 2) ? i : -1).filter(i => i >= 0);
  if (mm && low.length && rolls.length) {
    const plan = g.planPay(parseCost('{1}'));
    if (plan && (!g.pilot.chooseMayPay || !g.isHuman || g.pilot.chooseMayPay(g, ctx, { mana: '{1}', life: 0 }))) {
      g.pay(plan); (mm.used = mm.used || {}).reroll = g.turnKey;
      g.note(`    ${mm.def.name}: pays {1} and rerolls ${low.map(i => rolls[i]).join(', ')}`);
      for (const i of low) rolls[i] = 1 + Math.floor(g.rng() * sides);
    }
  }
  ctx.dice = rolls;
  if (sides === 20 && rolls.length && ctx.d20 == null) ctx.d20 = Math.max(...rolls);                  // the d20 result tables read this one
  g.note(`    rolled ${rolls.join(', ') || 'nothing'} (d${sides})`);
  { const batch = { rolls, sum: rolls.reduce((a, b) => a + b, 0), sides }; for (const r of rolls) g.emit('die_roll', { amount: r, sides, controller: 'you', batch }); }   // P31i: one roll is one batch ("one or more dice")
  return rolls;
}

/** Xenosquirrels (read/roll_die.js 'adjust'): after a roll it may remove a +1/+1 counter to make the result 1 more or less; the AI does when
 *  that moves the result up a row of the table. */
function adjustDie(g, r, table) {
  if (!table) return r;
  const row = v => table.findIndex(([lo, hi]) => v >= lo && v <= (hi == null ? Infinity : hi));
  const x = g.bf.find(o => !o.neutered && o.def.diceAdjust && ((o.counters || {})['+1/+1'] || 0) > 0);
  if (!x || row(r + 1) <= row(r) || row(r + 1) < 0) return r;
  x.counters['+1/+1']--; g.dirty();
  g.note(`    ${x.def.name}: removes a +1/+1 counter, the result becomes ${r + 1}`);
  return r + 1;
}
/**
 * Roll the planar die (901.3a): one Planeswalker face, one chaos face, four blank. This is no Planechase game: there is no
 * face-up plane for chaos to ensue on (311.7) and no planeswalking ability (901.8), so no face does anything. Abilities
 * that trigger whenever a player rolls one or more dice trigger (706.7, 901.9d), with no number (the planar die has none).
 * Ichor Elixir (def.planarAdvantage): one more die is rolled and one ignored, and an ignored roll never happened (706.6).
 */
function rollPlanar(g, n, ctx) {
  const extra = g.bf.some(o => !o.neutered && o.def.planarAdvantage) ? 1 : 0;
  const faces = [];
  for (let i = 0; i < n + extra; i++) { const r = Math.floor(g.rng() * 6); faces.push(r === 0 ? 'planeswalker' : r === 1 ? 'chaos' : 'blank'); }
  if (extra) faces.splice(faces.indexOf('blank') >= 0 ? faces.indexOf('blank') : 0, 1);   // all faces do the same here
  ctx.planar = faces;
  g.note(`    rolled the planar die: ${faces.join(', ')} (no plane: nothing happens)`);
  { const batch = { rolls: [], sum: 0, sides: null }; for (let i = 0; i < faces.length; i++) g.emit('die_roll', { amount: null, planar: faces[i], controller: 'you', batch }); }
  return true;
}

/**
 * K4: earthbend as read/earthbend.js marked it (e.rdEb { n, x }), 701.66a: "target land you control" is chosen as the ability
 * goes on the stack (the announce walk: chosen(); the person is asked, pilot.chooseEarthbendLand), and on resolution that
 * land, if still a legal target, becomes a 0/0 land creature with haste with N +1/+1 counters (N: the number, or X read by
 * read/amount.js now); when it dies or is exiled it returns tapped under its earthbender's control (Game#move, a trigger).
 * "That land" after it is ctx.last.
 */
function earthbendTarget(g, e, ctx) {
  const rd = e.rdEb;
  return chosen(g, e, ctx, () => {
    const own = g.bf.filter(o => o.zone === 'battlefield' && o.def.isLand);
    if (!own.length) return [];
    const p = g.pilot.chooseEarthbendLand ? g.pilot.chooseEarthbendLand(g, own, ctx.src, rd.n != null ? rd.n : 'X') : own[0];
    return p ? [p] : [];
  });
}
function earthbendRead(g, e, ctx) {
  const rd = e.rdEb;
  const land = (earthbendTarget(g, e, ctx) || []).find(o => o && o.zone === 'battlefield' && g.bf.includes(o));
  if (ctx.announcing) return false;
  const n = rd.n != null ? rd.n : Math.max(0, F.quantity(g, { kind: 'variable', formula: rd.x }, ctx, 0) || 0);
  if (!land) { g.note('    earthbend: no legal target land'); return false; }
  land.earthbent = g; land.earthbentMoves = land.moves || 0;
  if (n > 0) g.addCounter(land, '+1/+1', n);
  g.dirty();
  g.note(`    earthbend ${n}: ${land.def.name} is a ${g.chars(land).power}/${g.chars(land).toughness} land creature with haste`);
  ctx.last = [land];
  g.bend('earth');
  return true;
}
/** 722.3a: this permanent becomes prepared: only one with a prepare spell, on the battlefield, not prepared already (K4). */
function prepareSelf(g, ctx) {
  const o = ctx.src;
  if (ctx.announcing || !o || o.zone !== 'battlefield' || !o.def.prepDef || o.prepared) return false;
  o.prepared = true; g.note(`    ${o.def.name} becomes prepared`); g.dirty(); return true;
}
const EARTHBEND = /\bearthbend (\d+|x)\b/i;
/** Earthbend N (a wording read/earthbend.js leaves unread): a land you control becomes a 0/0 haste creature (still a land) with N +1/+1 counters. */
function earthbend(g, n, ctx) {
  if (ctx.announcing) return false;
  const lands = g.bf.filter(o => o.def.isLand && !o.def.isCreature);
  if (!lands.length || !(n > 0)) return false;
  const basic = o => (/^(snow-covered )?(plains|island|swamp|mountain|forest|wastes)$/i.test(o.def.name) ? 1 : 0);
  const pick = lands.sort((a, b) => (b.earthbent ? 1 : 0) - (a.earthbent ? 1 : 0) || (b.tapped ? 1 : 0) - (a.tapped ? 1 : 0) || basic(b) - basic(a))[0];
  pick.earthbent = true;
  g.addCounter(pick, '+1/+1', n);
  g.dirty();
  g.note(`    earthbend ${n}: ${pick.def.name} is a ${g.chars(pick).power}/${g.chars(pick).toughness} creature`);
  g.bend('earth');
  return true;
}

// The spell's "exile X target creatures" / exile-then-its-controller-manifests effect (read/exile.js form 'x_creatures').
function creatureExileEffect(def) {
  for (const rec of (def && def.statics) || []) {
    const effect = (rec.a.effects || []).find(e => e.op === 'exile' && (RD_EX.read(e, rec.a, def) || {}).form === 'x_creatures');
    if (effect) return effect;
  }
  return null;
}

// "Exile X target creatures" needs exactly X distinct legal targets, including when X is zero.
function exileCreatureTargets(g, src, own) {
  const pool = own ? g.bf.concat(g.foreignBf()) : g.foreignBf();
  return pool.filter(o => {
    const h = o.home || g;
    return o.zone === 'battlefield' && h.isCreature(o) && !h.hasKw(o, 'shroud')
      && (h === g || !h.hasKw(o, 'hexproof') || (g.table && g.table.hexOk(g, o))) && !hexFromBlocks(g, o, src)
      && !require('./table').protectedFrom(h, o, src);
  });
}

// ── exile (P10): the forms read/exile.js reads; fields only ──────────────────────────────────────────────────────────────
const RD_EX = require('./read/exile');
const RFE = require('./read/repeat_for_each');   // P26b: repeat_for_each wording (e.rd)
const RPR = require('./read/proliferate');   // P26b: how many times (e.rd)
const RFI = require('./read/fight');   // P26b: who fights whom (e.rd)
const RGO = require('./read/goad');
const RSK = require('./read/skip_step');
const RXT = require('./read/extra_turn');
const RBM = require('./read/become_monarch');
const RRD = require('./read/roll_die');   // P26c: dice (e.rd)
const RFC = require('./read/flip_coin');
const RXP = require('./read/explore'), RMON = require('./read/monstrosity'), RLG = require('./read/lose_game'), RWG = require('./read/win_game'), RCL = require('./read/cant_lose');   // P26e
const RXC = require('./read/extra_combat');   // P26c: additional combat phases (e.rd)   // P26c: coins (e.rd)   // P26c: who becomes the monarch / takes the initiative (e.rd)   // P26c: extra turns and upkeep steps (e.rd)   // P26c: skipped steps and turns (e.rd)
// goad's reading; a goad the data filed under another op (a keyword grant, a restriction) is read as a goad of its own
const GOAD_OF = new WeakMap();
const goadOf = (e, ctx) => {
  if (e.op === 'goad' && e.rd) return e.rd;
  const ge = e.op === 'goad' ? e : GOAD_OF.get(e) || (GOAD_OF.set(e, Object.assign({}, e, { op: 'goad', rd: undefined })), GOAD_OF.get(e));
  if (ge.rd) return ge.rd;
  const a = (ctx.rec && ctx.rec.a) || { text: ctx.abilityText, effects: [ge] };
  if (!e.text) RGO.readAbility(Object.assign({}, a, { effects: [ge] }), ctx.src && ctx.src.def);
  return ge.rd || RGO.read(ge, a, ctx.src && ctx.src.def) || {};
};
const fightOf = (e, ctx) => e.rd || RFI.read(e, (ctx.rec && ctx.rec.a) || { text: ctx.abilityText }, ctx.src && ctx.src.def) || {};
/** The reading of a repeat_for_each (read when the card was loaded; an effect built at run time is read here). */
const rfeOf = (e, ctx) => e.rd || RFE.read(e, (ctx.rec && ctx.rec.a) || { text: ctx.abilityText }, ctx.src && ctx.src.def) || {};
/**
 * read/repeat_for_each.js 'per_opp' ("for each opponent, exile up to one target … that player controls"): the sub once per
 * living opponent, a copy of it whose target is among that player's permanents only. The copies are kept on the effect
 * (one per opponent's seat), so the targets chosen as it goes on the stack are found again on resolution.
 */
/** P25b (read/repeat_for_each.js 'lead'): the subs once, the first with the repeat's whole sentence ("for each opponent, …"). */
function leadSubs(e) {
  if (e._lead) return e._lead;
  // (the effects after it with no target of their own, "They gain trample, haste …": those creatures)
  const l = (e.sub || []).map((x, i) => { if (i) { if (x.target && x.target.object && x.target.object.text) return x; const c = Object.assign({}, x, { target: { who: 'any', object: { types: ['creature'], text: 'those creatures' } } }); COV.alias(c, x); return c; } const c = Object.assign({}, x, { text: e.rd.subText }); delete c.rd; COV.alias(c, x); return c; });
  Object.defineProperty(e, '_lead', { value: l, enumerable: false });
  return l;
}
function perOppSubs(g, e) {
  const memo = e._perOpp || Object.defineProperty(e, '_perOpp', { value: new Map(), enumerable: false })._perOpp;
  // rd.players 'all' ("for each player, destroy up to one target creature that player controls": Demonic Junker): you too, first
  const seats = (e.rd && e.rd.players === 'all' && !g.dead ? [{ game: g }] : []).concat(g.livingOpps());
  return seats.map(p => {
    if (!memo.has(p.game)) memo.set(p.game, (e.sub || []).map(x => {
      // (T6: a card in a graveyard is that player's when it is in that player's graveyard: Sepulchral Primordial)
      const pg = p.game, f0 = x.target.object, f1 = Object.assign({}, f0, { pred: (gg, o, s) => (o.zone === 'graveyard' ? pg.you.graveyard.includes(o) : (o.home || gg) === pg) && (!f0.pred || f0.pred(gg, o, s)) });
      // a sub the data gave no words of its own has the repeat's sentence after "for each opponent," (rd.subText), read by its own reader
      // T6: "for any number of opponents, destroy target …" (rd.anyOpps): up to one target of each opponent's
      const c = Object.assign({}, x, { target: Object.assign({}, x.target, { object: f1 }, e.rd && e.rd.anyOpps ? { up_to: true, who: 'any' } : {}) }, x.text ? {} : { text: e.rd.subText, rd: undefined });
      if (x.rd && x.text) Object.defineProperty(c, 'rd', { value: x.rd, enumerable: false, writable: true, configurable: true });
      else delete c.rd;
      COV.alias(c, x);
      return c;
    }));
    return [p, memo.get(p.game)];
  });
}
// P13: a destroy's wording, read once (read/destroy.js); an effect built at run time is read here the same way.
const RD_DE = require('./read/destroy');
// ── P20: bounce / tuck / tap / untap read once (read/bounce.js, read/tuck.js, read/tap.js, read/untap.js) ──
const RD_P20 = { bounce: require('./read/bounce'), tuck: require('./read/tuck'), tap: require('./read/tap'), untap: require('./read/untap') };
function rdP20(e, ctx) {
  const R = RD_P20[e.op];
  if (e.rd && e.rd.form) return e.rd;
  const a = ctx && ctx.rec ? ctx.rec.a : ctx && ctx.abilityText ? { text: ctx.abilityText } : null;
  return R.read(e, a, ctx && ctx.src && ctx.src.def) || { form: 'unread', unread: String(e.text || '(no words)') };
}
/** A spell leaves the stack for its owner's hand (not countered): a copy ceases to exist (707.10a). */
function bounceSpell(g, T, item) {
  T.stack.splice(T.stack.indexOf(item), 1);
  const sp = item.obj;
  if (item.copy) { item.g.note(`    the copy of ${sp.def.name} leaves the stack and ceases to exist`); return true; }
  if (sp.frontDef) { sp.def = sp.frontDef; sp.frontDef = null; }
  item.g.move(sp, 'hand'); item.g.note(`    ${sp.def.name} returns to its owner's hand`);
  return true;
}
/**
 * What a tap / untap effect acts on, from its reading: null when there is nothing to do. Targets are chosen as the spell or
 * ability is put on the stack (chosen(): rechecked on resolution); everything else as it resolves.
 */
function tapPicks(g, e, ctx, rd, verb) {
  const f0 = (e.target && e.target.object) || {};
  const f = Object.assign({}, rd.filter || f0, { controller: null, all: undefined, or_self: undefined }, f0.among ? { among: f0.among, amongAt: f0.amongAt } : {});   // (an explicit list: 'those' / radiance)
  const T = g.table;
  const onBf = o => o && o.zone === 'battlefield';
  const others = () => (T ? g.foreignBf() : []);
  const fits = o => F.matches(o.home || g, f, o, ctx.src, ctx.evt && ctx.evt.obj);
  switch (rd.form) {
    case 'self': if (ctx.announcing) return null; return onBf(ctx.src) ? [ctx.src] : [];
    case 'attached': if (ctx.announcing) return null; return ctx.src && onBf(ctx.src.attachedTo) ? [ctx.src.attachedTo] : ctx.src && onBf(ctx.src.pacifies) ? [ctx.src.pacifies] : [];   // (an opponent's creature an Aura shut down: Game's Pacifism path, Ringing Strike Mastery)
    case 'event': { if (ctx.announcing) return null;
      // T26: an activated ability's "that creature" with no event: the one creature the step before acted on (Akiri)
      if (!ctx.evt && !ctx.trigger) { const l = ctx.last && ctx.last.length === 1 ? ctx.last[0] : null; return onBf(l) ? [l] : []; }
      const o = ctx.evt && ctx.evt.obj; return onBf(o) && (ctx.evt.objEntry == null || (o.bfEntries || 0) === ctx.evt.objEntry) ? [o] : []; }
    case 'aimed': if (ctx.announcing) return null; return ((ctx.aimed && ctx.aimed.length) ? ctx.aimed : g.aimedBy(ctx)).filter(o => onBf(o) && legalTarget(g, o, ctx));   // (K8b: a spell's earlier target, Code of Constraint: ctx.picked when nothing set ctx.aimed)
    case 'made': if (ctx.announcing) return null; return (ctx.last || []).filter(onBf);
    case 'those': {
      if (ctx.announcing) return null;
      if (rd.of === 'removed_attackers') return (ctx.removedAttackers || []).filter(onBf);
      if (rd.of === 'aimed') return (ctx.aimed || []).filter(onBf);
      return (ctx.those || ctx.last || []).filter(onBf);
    }
    case 'all': {
      if (ctx.announcing) return null;
      let pool;
      if (rd.whose === 'you') pool = g.bf.slice();
      else if (rd.whose === 'opp') pool = others();
      else if (rd.whose === 'player') { const s = side(e, ctx, 'opp1'); pool = s === 'you' ? g.bf.slice() : oppsFor(g, s).flatMap(p => (p.game ? p.game.bf : [])); }
      else pool = g.bf.concat(others());
      const out = pool.filter(o => fits(o) && !(rd.other && o === ctx.src));
      if (rd.andSelf && onBf(ctx.src) && !out.includes(ctx.src)) out.unshift(ctx.src);   // T3: "untap it and all Samurai you control" (Godo)
      return out;
    }
    case 'some': {                                                                // "untap up to two lands" (no target): yours
      if (ctx.announcing) return null;
      if (rd.byActive && T && T.active && T.active !== g) return tapPicks(T.active, e, ctx, Object.assign({}, rd, { byActive: false }), verb);   // T147: the active player's, their choice
      const cands = g.bf.filter(o => o.tapped && F.matches(g, Object.assign({}, rd.kind, { controller: null }), o, ctx.src));
      const n = rd.n === 'x' ? Math.max(0, F.quantity(g, e.n, ctx, 0) || 0) : rd.n;   // (Shriekwood Devourer: X is the effect's number)
      return cands.length && n ? g.pilot.chooseUntap(g, cands, Math.min(n, cands.length), { upTo: rd.upTo }) : [];
    }
    case 'own_choice': {                                                          // "you may tap two untapped creatures you control"
      if (ctx.announcing) return null;
      const cands = g.bf.filter(o => !o.tapped && o !== ctx.src && F.matches(g, Object.assign({}, rd.kind, { controller: null }), o, ctx.src));
      if (rd.n === 'x') {                                                         // T27: "tap X untapped Myr you control": X is the number chosen (0 to all), then ctx.x
        const picks = (g.isHuman ? g.pilot.chooseOwnTargets(g, cands, cands.length, { op: 'tap_cost', optional: true, src: ctx.src }) || [] : cands).filter(o => cands.includes(o));
        ctx.x = picks.length; return picks;
      }
      const n = rd.n === 'any' ? cands.length : rd.n;
      if (cands.length < n) return [];
      if (rd.may && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, rd.words || 'tap ' + n + ' untapped creatures you control')) return [];
      // T147: exactly n (the AI's chooseOwnTargets, made for blinks, may give fewer: "tap two untapped creatures" tapped one and
      // its "if you do" still happened): topped up from the rest, the cheapest first
      const got = (g.pilot.chooseOwnTargets ? g.pilot.chooseOwnTargets(g, cands, n, { op: 'tap_cost', optional: false, src: ctx.src }) || [] : cands).filter(o => cands.includes(o)).slice(0, n);
      if (got.length < n) for (const o of cands.slice().sort((x, y) => (x.def.mv || 0) - (y.def.mv || 0))) if (got.length < n && !got.includes(o)) got.push(o);
      return got;
    }
    case 'target': {
      // every legal target (115.1: a tapped permanent can be the target of "tap target creature"; "target untapped creature"
      // cannot); "an opponent controls" / "you control" narrow it
      // T79: "target creature defending player controls" (read/tap.js ofPlayer): that one player's (Aetherstorm Roc
      // tapped any opponent's creature); no such player now: no legal target
      const ofP = rd.ofPlayer === 'defending' ? (g._runDef !== undefined ? g._runDef : F.defendingGame(g, ctx.src, ctx.evt && ctx.evt.obj)) : undefined;   // ('that player controls' is the filter's own: read/filter.js thatBound)
      const legal = () => (rd.whose === 'opp' ? [] : g.bf).concat(rd.whose === 'you' ? [] : others())
        .filter(o => fits(o) && !(rd.other && o === ctx.src) && (!rd.untappedOnly || !o.tapped) && (ofP === undefined || (!!ofP && ofP !== 'many' && (o.home || g) === ofP)) && legalTarget(g, o, ctx));
      const q = rd.xQty ? F.quantity(g, e.n, ctx, null) : null;   // T93: an X the amount reader cannot count is a gap, not 0 targets
      if (rd.xQty && q == null) { g.skip(ctx.src ? ctx.src.def.name : 'tap', 'X not counted: ' + (e.n && e.n.formula || rd.words)); return []; }
      const n = rd.xQty ? Math.max(0, q) : rd.x ? Math.max(0, ctx.x || 0) : rd.n || 1;   // (xQty: Archipelagore)
      return chosen(g, e, ctx, () => {
        const all = legal();
        if (!all.length || !n) return [];
        if (rd.eachOpp && T) {                                                      // T145: up to one of each opponent's (each its own choice)
          const out = [];
          for (const p of g.livingOpps()) { const c = all.filter(o => (o.home || g) === p.game); if (!c.length) continue; const foe = c.filter(o => !o.tapped); out.push(...g.pilot.chooseEnemyTargets(g, foe.length ? foe : c, 1, 'tap', () => c, false, true).slice(0, 1)); }
          return out;
        }
        if (rd.toggle) return g.pilot.chooseCreatures(g, all, Math.min(n, all.length), 'tap_or_untap', ctx).slice(0, n);
        if (verb === 'untap') {                                                     // the AI untaps a tapped one of its own; the person may choose any
          const own = all.filter(o => !g.isForeign(o) && o.tapped);
          return g.pilot.chooseUntap(g, g.isHuman || !own.length ? all : own, Math.min(n, all.length), { upTo: !!rd.upTo }).slice(0, n);
        }
        // the AI taps down an opponent's untapped permanents; the person may choose any legal target
        const foe = all.filter(o => g.isForeign(o) && !o.tapped);
        if (rd.whose === 'you') return g.pilot.chooseOwnTargets(g, all, n, { op: 'tap', optional: !!rd.upTo, src: ctx.src }).slice(0, n);
        return g.pilot.chooseEnemyTargets(g, foe.length ? foe : all, n, 'tap', legal, false, !!rd.upTo).slice(0, n);
      });
    }
  }
  return null;
}
/** Tap or untap what was picked; "tap or untap": the chooser picks for each (pilot.chooseTapOrUntap; the person is asked). */
function tapUntap(g, e, ctx, rd, picks, verb) {
  if (rd.may && !rd.toggle && rd.form !== 'own_choice' && g.pilot.chooseMay && picks.length && ctx.mayAsked !== e && !g.pilot.chooseMay(g, ctx, rd.words || verb)) return false;
  const freeze = verb === 'tap' && (rd.freeze || rd.freezeNext);
  if (verb === 'tap') ctx.tapFroze = freeze;
  let did = false;
  const tapped = [], untapped = [];
  for (const o of picks) {
    if (!o || o.zone !== 'battlefield') continue;
    const h = o.home || g;
    let v = verb;
    if (rd.toggle) { v = g.pilot.chooseTapOrUntap ? g.pilot.chooseTapOrUntap(g, o, ctx) : (o.tapped ? 'untap' : 'tap'); if (!v) continue; }
    if (v === 'tap') {
      if (freeze) o.frozen = true;                                                    // "It doesn't untap during its controller's next untap step"
      if (o.tapped) continue;                                                         // already tapped: nothing happens (701.26a)
      o.tapped = true; h.dirty(); tapped.push(o); did = true;
    } else {
      if (!o.tapped) continue;
      o.tapped = false; h.dirty(); untapped.push(o); did = true;
    }
  }
  if (verb === 'tap' || rd.toggle) ctx.tappedWay = tapped.slice();   // P35e: 'for each creature tapped this way'
  for (const o of tapped) (o.home || g).tappedNow([o]);
  for (const o of untapped) (o.home || g).untappedNow([o]);
  if (verb === 'untap' && rd.removeCombat) { for (const o of picks) if (o && o.zone === 'battlefield' && o.attacking) { removeFromCombat(g, o); did = true; } ctx.last = picks.filter(o => o && o.zone === 'battlefield'); }   // (as remove_combat does: "Gain control of that creature", Disharmony)   // T145: "untap it and remove it from combat" (read/untap.js removeCombat)
  // T160: "Untap all attacking creatures and goad them" (Take the Bait): "them" is every creature the clause named, tapped
  // or not (the goad found no ctx.last and goaded nothing)   (T162: also "then", "those creatures")
  if (!rd.removeCombat && /\b(?:and|then) [a-z]+ (?:them|it|those creatures)\b/.test(String(rd.words || ''))) ctx.last = picks.filter(o => o && o.zone === 'battlefield');
  // T165: "Untap target creature. It gets +1/+0 and gains indestructible until end of turn" (Moment of Valor): the next
  // sentence's "it" is the creature this one targeted (ctx.aimed, as an anaphor reads it; the pump did nothing)
  else if (!rd.removeCombat && isTargeted(e) && /^it\b/i.test(String((ctx.next && ctx.next.text) || '').trim()) && !(ctx.aimed && ctx.aimed.length)) ctx.aimed = picks.filter(o => o && o.zone === 'battlefield');
  if (tapped.length) g.note(`    tap ${tapped.slice(0, 4).map(o => (o.home && o.home !== g ? o.home.name + "'s " : '') + o.def.name).join(', ')}${tapped.length > 4 ? ' and ' + (tapped.length - 4) + ' more' : ''}${freeze ? ' (stays tapped through the next untap)' : ''}`);
  if (untapped.length) g.note(`    untap ${untapped.slice(0, 4).map(o => (o.home && o.home !== g ? o.home.name + "'s " : '') + o.def.name).join(', ')}${untapped.length > 4 ? ' and ' + (untapped.length - 4) + ' more' : ''}`);
  return did || (freeze && picks.length > 0);
}
function rdDestroy(e, ctx) { return e.rd && e.rd.form ? e.rd : (RD_DE.read(e, ctx && ctx.rec ? ctx.rec.a : null, ctx && ctx.src && ctx.src.def) || { form: 'unread', unread: String(e.text || '(no words)') }); }
// A card goes to exile face down (406.3): only its owner's controller of the effect may look at it; leaving exile turns it up.
// T53: read/exile.js untilType: does this card fit "an instant or sorcery card" / "a legendary card" / "a nonland permanent card"?
const PERM_TYPES = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle'];
function untilTypeFits(d, u) {
  const ts = d && d.types; const has = t => !!(ts && (typeof ts.has === 'function' ? ts.has(t) : [].concat(ts).includes(t)));
  if (u.legendary && !d.isLegendary) return false;
  if (u.nonland && has('land')) return false;
  if (u.mvMax != null && (d.mv || 0) > u.mvMax) return false;                     // T56: "with mana value 4 or less"
  if (u.lessMv && !((d.mv || 0) < u.lessMvOf)) return false;                       // T56: "with lesser mana value" (than that spell)
  if (!u.any) return true;
  return u.any.some(t => (t === 'permanent' ? PERM_TYPES.some(has) : has(t)));
}
function exileCard(h, c, rd, opts) {
  const ok = h.move(c, 'exile', opts);
  if (rd && rd.faceDown && c.zone === 'exile') c.exiledFaceDown = true;
  return ok;
}
// The players a library / graveyard / hand exile reaches, in turn order: `whose` from the reading.
function exilePlayers(g, e, ctx, whose) { return exilePlayers0(g, e, ctx, whose).filter(h => h && h.you); }
function exilePlayers0(g, e, ctx, whose) {
  const living = g.table ? g.livingOpps() : [];
  if (whose === 'you') return [g];
  if (whose === 'each_player') return [g].concat(living.map(p => p.game));
  if (whose === 'each_opponent') return living.map(p => p.game);
  if (whose === 'target_players') { if (!ctx.tpMulti || !ctx.tpMulti.has(e)) announceTargetPlayers(g, e, ctx, e.rd || {}); return (ctx.tpMulti.get(e) || []).filter(p => playerLegal(g, p, ctx.src)).map(p => (p.self ? g : p.opp.game)); }   // T71
  const tp = ctx.tpPick && ctx.tpPick.get(e);
  if (tp && tp.self) return [g];
  if (tp && tp.opp && !tp.opp.dead) return [tp.opp.game];
  const that = (ctx.evt && ctx.evt.opp && !ctx.evt.opp.dead && ctx.evt.opp) || (g.thatOpp && !g.thatOpp.dead ? g.thatOpp : null);
  if (that) return [that.game];
  return [];
}
function exileBy(g, e, ctx, rd) {
  const f = (e.target && e.target.object) || null;
  switch (rd.form) {
    case 'turn_instead': {
      // a replacement for the rest of this turn (614.1a, 611.2a): Game#move applies it. With `back`, what it exiled
      // returns under its owner's control at the next end step (a delayed trigger, 603.7).
      if (ctx.announcing) return false;
      const key = g.table ? g.table.turnId() : g.turnKey, caught = [];
      for (const h of rd.yours || !g.table ? [g] : g.table.games.filter(x => !x.eliminated)) (h.exileInstead = h.exileInstead || []).push({ key, what: rd.what, caught });
      if (rd.back) later(g, ctx, 'end', () => {
        const home = caught.filter(o => o.zone === 'exile');
        for (const o of home) { const h = o.home || g; h.move(o, 'battlefield'); h.note(`    ${o.def.name} returns to the battlefield`); }
        if (home.length && COV.COV.on) COV.paid(rd.back, g);
      });
      g.note(`    this turn, ${rd.yours ? 'your ' : ''}${rd.what}s going to a graveyard from the battlefield are exiled instead`);
      return true;
    }
    case 'later': {
      // A delayed trigger (603.7) for what this ability just made or brought back; one that left the battlefield (and came
      // back: a new object, 400.7) is not exiled.
      if (ctx.announcing) return false;
      const made = (ctx.last || []).filter(o => o && o.zone === 'battlefield' && (rd.what !== 'made_tokens' || o.isToken)).map(o => ({ o, at: o.bfEntries || 0 }));
      if (!made.length) return false;
      later(g, ctx, rd.when === 'combat' ? 'combat' : rd.when === 'upkeep' || rd.when === 'yourUpkeep' || rd.when === 'yourEnd' ? rd.when : 'end', () => { for (const { o, at } of made) if (o.zone === 'battlefield' && (o.bfEntries || 0) === at) { g.note(`    exile ${o.def.name}`); (o.home || g).move(o, 'exile', { commanderExile: true }); } });
      return true;
    }
    case 'imprint': {
      // Imprint a land (Extraplanar Lens): the name is what its mana rule reads.
      if (ctx.announcing || !ctx.src) return false;
      const lands = g.bf.filter(o => o.def.isLand && o !== ctx.src);
      if (!lands.length) return false;
      const many = o => g.bf.concat(g.you.library, g.you.hand).filter(x => x.def.name === o.def.name).length;
      const dflt = lands.slice().sort((a, b) => many(b) - many(a))[0];
      const pick = g.pilot.chooseImprint ? g.pilot.chooseImprint(g, ctx.src, lands, many(dflt) >= 4 ? dflt : null) : (many(dflt) >= 4 ? dflt : null);
      if (!pick) return false;
      g.move(pick, 'exile'); ctx.src.imprinted = pick; g.dirty();
      g.note(`    imprint ${pick.def.name} on ${ctx.src.def.name}`);
      return true;
    }
    case 'it': {
      // "Exile it": the card the trigger is about, from its graveyard; or this card, from its graveyard.
      const ev = ctx.trigger && ctx.evt && ctx.evt.obj;
      if (rd.it === 'event' && ev) {
        const oc = ev.zone === 'gone' && ev.ownerCard;
        // A creature of another player's that we controlled went to its owner's graveyard: that card, exiled by us (and kept as
        // ours to use — "cards exiled with this artifact" — through a stand-in, as borrow() does).
        if (oc && oc.card.zone === 'graveyard') {
          if (ctx.announcing) return false;
          const n = g.borrow(oc.h, oc.card); if (!n) return false;
          ctx.last = [n]; g.note(`    exile ${oc.card.def.name} from ${oc.h.name}'s graveyard`);
          return true;
        }
        if (ev !== ctx.src && ev.zone === 'graveyard') {
          if (ctx.announcing) return false;
          const h = ev.home || g;
          if (ev.isToken) return false;
          exileCard(h, ev, rd); ctx.last = [ev];
          g.note(`    exile ${ev.def.name} from the graveyard`);
          return ev.zone === 'exile';
        }
      }
      if (rd.it === 'self' && ctx.src && ctx.src.zone === 'graveyard') {
        if (ctx.announcing) return false;
        const o = ctx.src; exileCard(o.home || g, o, rd); ctx.last = [o];
        g.note(`    exile ${o.def.name} from the graveyard`);
        return o.zone === 'exile';
      }
      return exilePermanents(g, e, ctx, rd, f);
    }
    case 'gy_target': {
      // Target card(s) in a graveyard (115.1), chosen as the spell or ability goes on the stack (601.2c), still there as it
      // resolves (608.2b). `gy`: whose graveyards; "from a single graveyard": all from one.
      if (!f) return false;
      const n = rd.anyNumber ? 99 : rd.nX ? Math.max(0, ctx.x || 0) : rd.n || 1, ff = Object.assign({}, f, { zone: null, controller: null, all: null });
      const games = (g.table ? g.table.games.filter(h => !h.eliminated) : [g]).filter(h => rd.gy === 'you' ? h === g : rd.gy === 'opp' ? h !== g : true);
      const picks = chosen(g, e, ctx, () => {
        const cands = games.flatMap(h => h.you.graveyard.filter(c => c !== ctx.src && F.matches(h, ff, c, ctx.src)));
        if (!cands.length || !n) return [];
        let ps = g.pilot.chooseGraveyardTargets(g, cands, Math.min(n, cands.length), ctx.src, { optional: !!rd.upTo });
        if (rd.gy === 'single' && ps.length > 1) { const home = games.find(h => h.you.graveyard.includes(ps[0])); ps = ps.filter(c => home.you.graveyard.includes(c)); }
        return ps;
      });
      if (ctx.announcing) return false;
      ctx.last = [];
      for (const c of picks) { const h = games.find(x => x.you.graveyard.includes(c)); if (!h) continue; exileCard(h, c, rd); if (c.zone === 'exile') { ctx.last.push(c); (ctx.exiled = ctx.exiled || []).push(c); g.note(`    exile ${c.def.name} from ${h.name}'s graveyard`); } }   // T178: what this ability exiled ("the exiled card")
      return ctx.last.length > 0;
    }
    case 'self_spell':
      // This instant or sorcery exiles itself as it resolves.
      if (ctx.announcing) return false;
      ctx.selfExile = true; return true;
    case 'evt_spell': {
      // T178 (Taigam): the spell the cast trigger is about leaves the stack for exile, if it is still there (not a counter, 701.6)
      if (ctx.announcing) return false;
      const T = g.table, ev = ctx.evt && ctx.evt.obj, item = T && ev ? T.stack.find(x => x.kind === 'spell' && x.obj === ev && !x.copy) : null;
      if (!item || !item.obj || item.obj.zone !== 'stack') { g.note('    the spell is no longer on the stack: nothing exiled'); return false; }
      T.stack.splice(T.stack.indexOf(item), 1);
      const h = item.g || g;
      h.move(item.obj, 'exile', { commanderExile: true }); ctx.last = [item.obj]; (ctx.exiled = ctx.exiled || []).push(item.obj);
      g.note(`    exile ${h === g ? '' : h.name + "'s "}${item.obj.def.name} from the stack`);
      return item.obj.zone === 'exile';
    }
    case 'spell': {
      // "Exile target spell": chosen as counter_spell chooses a spell; on resolution the card leaves the stack for exile.
      // Not a counter (701.6): a spell that can't be countered is still exiled, and "if countered" never applies.
      if (ctx.announcing) return announceStackSpell(g, e, ctx);
      const item = (ctx.picked && ctx.picked.get(e) && ctx.picked.get(e)[0]) || ctx.aim || null, T = g.table;
      if (!T || !item || T.stack.indexOf(item) < 0 || item.kind !== 'spell' || !item.obj) return false;
      T.stack.splice(T.stack.indexOf(item), 1);
      const h = item.g || g;
      if (item.copy || item.obj.isCopy) { g.note(`    ${item.obj.def.name} (a copy) is exiled and ceases to exist`); return true; }
      h.move(item.obj, 'exile', { commanderExile: true }); ctx.last = [item.obj]; ctx.removed = item.obj; ctx.thatController = h;
      g.note(`    exile ${h === g ? '' : h.name + "'s "}${item.obj.def.name} from the stack`);
      return true;
    }
    case 'library': {
      if (ctx.announcing) return false;
      const ps = exilePlayers(g, e, ctx, rd.whose === 'that' || rd.whose === 'target' ? 'that' : rd.whose);
      if (!ps.length && rd.whose !== 'you' && g.table) {          // no player named yet: the opponent with the most cards in library
        const lead = g.livingOpps().slice().sort((a, b) => b.game.you.library.length - a.game.you.library.length)[0];
        if (lead && lead.game) ps.push(lead.game);
      }
      // T99: "the top half of their library, rounded up" (Ulamog, the Defiler): each player's own half (counted below)
      const half = /^the top half of (?:their|your|that player'?s) library, rounded (up|down)$/i.exec(String((e.n && e.n.formula) || '').trim());
      const n = half ? 0 : rd.untilNonland || rd.untilType ? 1e6 : rd.untilMv ? 1e6 : rd.all ? 1e6 : F.quantity(g, e.n, ctx, 1);
      if (n == null || !Number.isFinite(n)) return skip(g, ctx, 'exile amount: ' + ((e.n && e.n.formula) || rd.words));
      // T56: "until you exile X permanent cards" (the effect's amount) / "… with lesser mana value" (than the spell the trigger is about)
      let ut = rd.untilType, want = 1;
      if (ut && ut.count === 'x') { want = F.quantity(g, e.n, ctx, null); if (want == null || !Number.isFinite(want)) return skip(g, ctx, 'exile amount: ' + ((e.n && e.n.formula) || rd.words)); if (want <= 0) return false; }
      else if (ut && ut.count) want = ut.count;
      if (ut && ut.lessMv) { const sp = ctx.evt && (ctx.evt.obj || ctx.evt.spell); const mv = sp && sp.def ? sp.def.mv : null;
        if (mv == null) return skip(g, ctx, 'exile until a card with lesser mana value: no spell to compare: ' + rd.words);
        ut = Object.assign({}, ut, { lessMvOf: mv }); }
      ctx.last = []; const hits = [];
      for (const h of ps) {
        const lib = h.you.library;
        if (rd.look) {
          // "Look at the top K …, exile one of them": the rest go to the bottom.
          const seen = lib.slice(0, rd.look);
          const best = (g.pilot.chooseCards ? g.pilot.chooseCards(g, seen, 1, 'exile') : [])[0] || seen.filter(c => !c.def.isLand).sort((a, b) => b.def.mv - a.def.mv)[0] || seen[0];
          if (!best) continue;
          for (const c of seen) if (c !== best) h.move(c, 'library', { bottom: true });
          if (h === g) { exileCard(g, best, rd); ctx.last.push(best); continue; }
          const p = g.borrow(h, best, 'quiet'); if (p) { ctx.last.push(p); if (rd.faceDown) { p.exiledFaceDown = true; best.exiledFaceDown = true; } }
          continue;
        }
        if (rd.shuffleRest && ut) {   // T56 (Wand of Wonder): the card it stops on stays exiled; the rest go back, shuffled (none: all back)
          const c = lib.find(x => untilTypeFits(x.def, ut));
          if (c) { if (h === g) { exileCard(g, c, rd); ctx.last.push(c); hits.push(c); ctx.untilHit = c; } else { const p = g.borrow(h, c); if (p) { ctx.last.push(p); hits.push(p); ctx.untilHit = p; (ctx.exiledBorrowed = ctx.exiledBorrowed || []).push(p); } ctx.borrowed = true; } }
          h.shuffle(lib);
          continue;
        }
        let mvSum = 0, got = 0;
        const nH = half ? (half[1].toLowerCase() === 'up' ? Math.ceil : Math.floor)(lib.length / 2) : n;
        for (let i = 0; i < nH; i++) {
          const c = rd.bottom ? lib[lib.length - 1] : lib[0]; if (!c) break;   // T20: "the bottom card" (Arvinox)
          mvSum += c.def.mv || 0;
          if (h === g) { exileCard(g, c, rd); ctx.last.push(c); (ctx.exiled = ctx.exiled || []).push(c); }      // what this ability exiled (Bioplasm's "the exiled creature card")
          else { const p = g.borrow(h, c); if (p) { ctx.last.push(p); (ctx.exiledBorrowed = ctx.exiledBorrowed || []).push(p); if (rd.faceDown) { p.exiledFaceDown = true; c.exiledFaceDown = true; } } ctx.borrowed = true; }   // (T53: exiledBorrowed: read/tuck.js 'exiled' puts them back)
          if (ut && untilTypeFits(c.def, ut)) { const hit = h === g ? c : ctx.last[ctx.last.length - 1]; hits.push(hit); if (!got++) ctx.untilHit = hit; if (got >= want) break; }   // T53: "until they exile an instant or sorcery card" (T56: or two / X such cards)
          if (rd.untilNonland && !c.def.isLand) { if (h === g) ctx.untilHit = c; break; }   // T40: the card it stopped on (read/bounce.js 'until_hit')
          if (rd.untilMv && mvSum >= rd.untilMv) break;
        }
      }
      if (hits.length > 1) { ctx.untilHits = hits; ctx.last = hits.concat(ctx.last.filter(o => !hits.includes(o))); }   // T56: "those permanent cards" first
      else if (ctx.untilHit && ctx.last.includes(ctx.untilHit)) ctx.last = [ctx.untilHit].concat(ctx.last.filter(o => o !== ctx.untilHit));   // T40: "it" after an exile-until is the card it stopped on (filter.js itOf: ctx.last[0])
      if (ctx.last.length) g.note(`    exile ${ctx.last.slice(0, 5).map(o => (rd.faceDown ? 'a card face down' : o.def.name + (o.stolen ? ' (' + o.stolen.from.name + ')' : ''))).join(', ')}${ctx.last.length > 5 ? '…' : ''}`);
      return ctx.last.length > 0;
    }
    case 'graveyard': {
      if (rd.whose === 'target_players' && ctx.announcing) { announceTargetPlayers(g, e, ctx, rd); return false; }   // T71
      if (ctx.announcing) return false;
      const ff = Object.assign({}, f || {}, { zone: null, controller: null, all: null }, rd.ownQual && 'qual' in rd ? { text: rd.qual } : {});
      if (rd.whose === 'you') {
        const cands = g.you.graveyard.filter(o => o !== ctx.src && F.matches(g, ff, o, ctx.src));
        const n = rd.whole ? cands.length : Math.min(cands.length, (e.target && e.target.n_targets) || F.quantity(g, e.n, ctx, 1) || 1);
        const picks = rd.whole ? cands : rd.random ? randomPick(g, cands, n) : g.pilot.chooseExileFromGraveyard(g, cands, n);
        for (const o of picks) exileCard(g, o, rd);
        ctx.last = picks;
        return picks.length > 0;
      }
      // Another player's graveyard: the target / named player's. With no player named ("a card from a graveyard", "from an
      // opponent's graveyard") the cards of every graveyard it may come from are offered and the controller chooses one as
      // the effect resolves; "each opponent's graveyard" is a choice in each.
      const worth = c => (c.def.isCreature ? 3 : 0) + c.def.mv + (c.def.alternative.some(a => a.name === 'flashback') || c.def.gyAbilities.length ? 4 : 0);
      const best = (cands, k) => cands.slice().sort((x, y) => ((y.home || g) !== g) - ((x.home || g) !== g) || worth(y) - worth(x)).slice(0, k);
      const choose = (cands, k) => { if (cands.length <= k) return cands; const dflt = best(cands, k); const got = g.pilot.chooseGraveyardExile ? (g.pilot.chooseGraveyardExile(g, cands, k, dflt) || []).filter(c => cands.includes(c)) : dflt; return got.length === k ? got : dflt; };
      const count = (e.target && e.target.n_targets) || F.quantity(g, e.n, ctx, 1) || 1;
      let hs = rd.whose === 'any' && !(ctx.tpPick && ctx.tpPick.get(e)) ? [] : exilePlayers(g, e, ctx, rd.whose === 'opp' || rd.whose === 'any' ? 'that' : rd.whose);
      const every = rd.whose === 'each_player' || rd.whose === 'each_opponent';
      if (every) ctx.exiledEach = [];
      let did = 0; ctx.last = [];
      const takeFrom = (h, take) => {
        for (const c of take) { exileCard(h, c, rd); did++; ctx.last.push(c); }      // "if it was a creature card" reads the card taken
        if (ctx.exiledEach) ctx.exiledEach.push({ h, cards: take.filter(c => c.zone === 'exile').map(c => ({ c, moves: c.moves || 0 })) });
        if (take.length) g.note(`    exile ${take.length === 1 ? take[0].def.name : take.length + ' cards'} from ${h.name}'s graveyard`);
      };
      if (!hs.length && g.table && !every) {
        const from = g.livingOpps().map(p => p.game).concat(rd.whose === 'any' ? [g] : []);
        const pool = [].concat(...from.map(h => h.you.graveyard.filter(c => c !== ctx.src && F.matches(h, ff, c, null))));
        const take = rd.whole ? pool : rd.random ? randomPick(g, pool, Math.min(count, pool.length)) : choose(pool, count);
        for (const h of from) takeFrom(h, take.filter(c => h.you.graveyard.includes(c)));
        return did > 0;
      }
      for (const h of hs) {
        const cands = h.you.graveyard.filter(c => F.matches(h, ff, c, null));
        // RF3: "target player exiles a card from their graveyard": that player chooses (read/exile.js chooser 'owner')
        if (rd.random) { takeFrom(h, randomPick(g, cands, Math.min(count, cands.length))); continue; }   // T26: at random (Kefka: from each opponent's)
        if (rd.chooser === 'owner' && !rd.whole) { const k = Math.min(count, cands.length); takeFrom(h, (h.pilot.chooseExileFromGraveyard(h, cands, k) || []).filter(c => cands.includes(c)).slice(0, k)); continue; }
        takeFrom(h, rd.whole ? cands : choose(cands, count));
      }
      return did > 0;
    }
    case 'hand': {
      if (ctx.announcing) return false;
      const ff = Object.assign({}, f || {}, { zone: null, controller: null, all: null }, rd.dropText ? { text: null } : {});
      const hs = exilePlayers(g, e, ctx, rd.whose === 'target' ? 'that' : rd.whose);
      if (!hs.length && rd.whose !== 'you' && g.table) { const p = g.targetOpp && g.targetOpp(); if (p) hs.push(p.game); }
      ctx.last = [];
      for (const h of hs) {
        const cands = h.you.hand.filter(o => F.matches(h, ff, o, ctx.src) && (!rd.nonland || !o.def.isLand));
        if (!cands.length) continue;
        const n = rd.anyNumber || rd.all ? cands.length : Math.min(cands.length, F.quantity(g, e.n, ctx, rd.n || 1) || rd.n || 1);
        let picks;
        if (rd.all) picks = cands.slice();   // T6: "exile all cards from that player's hand" (read/exile.js rd.all)
        else if (rd.imprint && h === g) picks = (g.pilot.chooseImprintCard ? g.pilot.chooseImprintCard(g, cands, ctx.src) : [(cands.some(o => (o.def.colors || []).length) ? cands.filter(o => (o.def.colors || []).length) : cands).sort((a, b) => (g.pilot.keepValue ? g.pilot.keepValue(g, a) - g.pilot.keepValue(g, b) : a.def.mv - b.def.mv))[0]]).filter(Boolean);
        else if (rd.chooser === 'you' && h !== g) picks = g.pilot.chooseCards(g, cands, n, 'exile', `${ctx.src ? ctx.src.def.name + ': c' : 'C'}hoose ${n === 1 ? 'a card' : n + ' cards'} from ${h.name}'s hand to exile`) || [];
        else picks = h.pilot.chooseExileFromHand ? h.pilot.chooseExileFromHand(h, cands, n, ctx.src) : cands.slice(0, n);
        for (const c of picks.slice(0, n)) {
          if (h === g) { exileCard(g, c, rd); if (c.zone === 'exile') ctx.last.push(c); }
          else { exileCard(h, c, rd); if (c.zone === 'exile') ctx.last.push(c); }
          g.note(`    exile ${rd.faceDown ? 'a card face down' : c.def.name} from ${h === g ? 'your' : h.name + "'s"} hand`);
        }
        if (rd.imprint && picks[0] && picks[0].zone === 'exile' && ctx.src) { ctx.src.imprinted = picks[0]; g.dirty(); }
      }
      ctx.amount = ctx.last.length;   // T6: "then they draw that many cards" (Elder Brain, Hex Magic): the cards exiled
      if (ctx.last.length) ctx.exiled = (ctx.exiled || []).concat(ctx.last);   // T69: "the exiled cards" after it (Scroll Rack: read/tuck.js 'exiled')
      return ctx.last.length > 0;
    }
    case 'edict': {
      // That player chooses the permanent(s) they exile (like a sacrifice: their own choice, no target).
      if (ctx.announcing) return false;
      const ff = Object.assign({}, f || {}, { controller: null, all: null }, rd.greatest ? { text: null } : {});
      let hs = exilePlayers(g, e, ctx, rd.whose === 'target' ? 'that' : rd.whose);
      if (!hs.length && g.table) { const p = g.targetOpp && g.targetOpp(); if (p) hs = [p.game]; }
      let did = 0;
      for (const h of hs) {
        let cands = h.bf.filter(o => F.matches(h, ff, o, ctx.src));
        // T6: "… with the greatest power among creatures that player controls" (Olórin's Searing Light): among those only
        if (rd.greatest === 'power' && cands.length) { const top = Math.max(...cands.map(o => h.chars(o).power)); cands = cands.filter(o => h.chars(o).power === top); }
        const picks = cands.length <= rd.n ? cands : (h.pilot.chooseSacrifice(h, cands, rd.n, ctx.src) || []).slice(0, rd.n);
        for (const o of picks) { h.move(o, 'exile', { commanderExile: true }); if (o.zone === 'exile' || o.zone === 'command') { did++; (ctx.exiled = ctx.exiled || []).push(o); g.note(`    ${h.name} exiles ${o.def.name}`); } }
      }
      return did > 0;
    }
    case 'found': {
      // What the step before found (ctx.last), from the zone it is in now.
      if (ctx.announcing) return false;
      const cs = (ctx.last || []).filter(o => o && o.zone && o.zone !== 'exile' && o.zone !== 'battlefield' && o.zone !== 'gone');
      for (const c of cs) exileCard((g.table ? g.table.games : [g]).find(x => (x.you[c.zone] || []).includes(c)) || g, c, rd);
      if (cs.length) g.note(`    exile ${rd.faceDown ? cs.length + ' card' + (cs.length === 1 ? '' : 's') + ' face down' : cs.map(c => c.def.name).join(', ')}`);
      return cs.length > 0;
    }
    case 'x_creatures': {
      const n = /^exile x target creatures$/.test(rd.words) ? ctx.x || 0 : 1;
      if (!n) return false;
      const legal = () => exileCreatureTargets(g, ctx.src, true);
      const picks = ctx.announcing ? chosen(g, e, ctx, () => {
        const opponents = exileCreatureTargets(g, ctx.src, false);
        const offered = opponents.length >= n ? opponents : legal();
        return g.pilot.chooseEnemyTargets(g, offered, n, 'exile', legal, true);
      }) : (ctx.picked?.get(e) || []).filter(o => ctx.pickMoves.get(o) === (o.moves || 0));
      const eligible = legal();
      if (ctx.announcing || !picks.length) return false;
      ctx.exiledControllers = [];
      const batch = g.table || g, own = !batch.lookBack;
      if (own) batch.lookBack = [];
      try {
        for (const o of picks.filter(o => eligible.includes(o))) { const h = o.home || g; h.move(o, 'exile', { commanderExile: true }); ctx.exiledControllers.push(h); }
      } finally { if (own) batch.lookBack = null; }
      return ctx.exiledControllers.length > 0;
    }
    default:
      return exilePermanents(g, e, ctx, rd, f);
  }
}
// Permanents (removal() picks them): a commander goes to exile and its owner may then put it into the command zone (903.9a, a
// state-based action) — not when it is blinked: it is back on the battlefield before any check. A permanent its controller
// does not own: the card itself is what was exiled, in its owner's exile.
function exilePermanents(g, e, ctx, rd, f) {
  const air = rd.form === 'airbend', blink = !!rd.blink;
  const blown = o => { if (air && o.zone === 'exile' && !o.def.isLand) { o.airbent = true; o.playableUntil = Infinity; } };
  // "Choose up to one target creature, then airbend all other creatures": your own best creature stays.
  const spare = air && rd.spare && !ctx.announcing
    ? ctx.chosenSpare !== undefined ? ctx.chosenSpare : g.bf.filter(o => g.isCreature(o)).sort((a, b) => (b.isCommander ? 1 : 0) - (a.isCommander ? 1 : 0) || g.chars(b).power - g.chars(a).power)[0] : null;
  const ownCard = o => { const c = o.ownerCard && o.ownerCard.card; if (blink && c && c.zone === 'exile') (ctx.exiled = ctx.exiled || []).push(c); };
  const opts = blink ? { blink: true } : { commanderExile: true };
  // (T11: the data's "all other creatures than the chosen one" is the spare above, not a filter word)
  const e1 = air && rd.spare && e.target && e.target.object && /^all other creatures than the chosen one$/i.test(String(e.target.object.text || '')) ? Object.assign({}, e, { target: Object.assign({}, e.target, { object: Object.assign({}, e.target.object, { text: null, other: false }) }) }) : e;
  const did = removal(g, e1, ctx, (o, h) => {
    if (o === spare) return;
    const hh = h && h !== g ? h : g;
    if (hh.move(o, 'exile', opts) || o.zone === 'exile') { if (rd.faceDown && o.zone === 'exile') o.exiledFaceDown = true; (ctx.exiled = ctx.exiled || []).push(o); } else ownCard(o);
    blown(o);
  });
  if (air && did && !ctx.announcing) g.bend('air');
  if (did && !ctx.announcing && !blink && (ctx.exiled || []).length) ctx.last = ctx.exiled.filter(o => o.zone === 'exile');   // "that card" next (Hostage Taker's "you may cast that card")
  return did;
}

function removal(g, e, ctx, act) {
  let f = e.target && e.target.object;
  if (e.zone_from && e.zone_from !== 'battlefield') return false;
  const xr = e.op === 'exile' ? (e.rd || RD_EX.read(e, ctx.rec ? ctx.rec.a : null, ctx.src && ctx.src.def) || {}) : e.op === 'destroy' ? rdDestroy(e, ctx) : e.op === 'bounce' || e.op === 'tuck' ? rdP20(e, ctx) : null;   // P20: a bounce's / a tuck's (read/bounce.js, read/tuck.js)   // P10 / P13: an exile's / a destroy's wording is read (read/exile.js, read/destroy.js)
  // "Destroy that land" with no object in the data (Price of Glory): the trigger's event object, still on the battlefield.
  if (!f && ctx.trigger && ctx.evt && ctx.evt.obj && (xr ? !!xr.anaphor : /^(?:destroy|exile|return) that (land|creature|artifact|enchantment|permanent)\b/i.test(String(e.text || '').trim()))) {
    if (ctx.announcing) return false;
    const o = ctx.evt.obj;
    if (o.zone !== 'battlefield') {
      // "When this creature dies, exile it" (Epochrasite): the card, in its owner's graveyard now (603.10a looks back)
      const c = (o.ownerCard && o.ownerCard.card) || o, tr = ctx.triggerRec || ctx.rec, ev = tr && tr.a && tr.a.trigger && tr.a.trigger.event;
      const h = c.zone === 'graveyard' && (g.table ? g.table.games : [g]).find(x => x.you.graveyard.includes(c));
      if (e.op !== 'exile' || ev !== 'dies' || !h) return false;
      h.move(c, 'exile'); if (c.zone !== 'exile') return false;
      (ctx.exiled = ctx.exiled || []).push(c); ctx.last = [c]; return true;
    }
    act(o, o.home && o.home !== g ? o.home : undefined); return true;
  }
  // "Whenever a creature you control becomes blocked, you may return it to its owner's hand" (Grazilaxx, Cunning Evasion): "it"
  // is the creature the trigger is about (no target), even where the data filed a filter for it.
  // Gorgon Recluse: "…, destroy that creature at end of combat": a delayed trigger, for that object only (400.7).
  { const m = f && ctx.trigger && ctx.evt && ctx.evt.obj && ctx.evt.obj !== ctx.src && (xr ? (xr.anaphor && !xr.targets ? [xr.words, xr.when === 'combat' ? 'combat' : undefined, xr.when === 'end' || xr.when === 'yourEnd' ? xr.when : undefined] : null) : !/\btarget\b/i.test(ctx.abilityText || '') && /^(?:you may )?(?:destroy|exile|return) (?:it|that creature)\b( at end of combat)?\.?$|^(?:you may )?(?:destroy|exile|return) it\b/i.exec(String(e.text || '').trim()));
    if (m) {
      if (ctx.announcing) return false;
      const o = ctx.evt.obj, at = ctx.evt.objEntry != null ? ctx.evt.objEntry : o.bfEntries || 0;
      const go = () => { if (o.zone !== 'battlefield' || (o.bfEntries || 0) !== at) return false; g.note(`    ${e.op} ${o.def.name}`); act(o, o.home && o.home !== g ? o.home : undefined); return true; };
      if (m[1]) { later(g, ctx, 'combat', go); return true; }
      if (m[2]) { later(g, ctx, m[2] === 'yourEnd' ? 'yourEnd' : 'end', go); return true; }               // "destroy it at the beginning of the next end step" (read/destroy.js when 'end')
      return go();
    } }
  if (!f) return false;
  // "return three creatures you control to their owner's hand" (read/bounce.js chooseN): no target; N of yours (all, if
  // fewer), chosen as it resolves (pilot.chooseReturnOwn; the person: live/human.js)
  if (xr && xr.chooseN) {
    if (ctx.announcing) return false;
    const own = Object.assign({}, f, { controller: null });
    const cands = g.bf.filter(o => o.zone === 'battlefield' && F.matches(g, own, o, ctx.src));
    if (!cands.length) return false;
    const picks = cands.length <= xr.chooseN ? cands : (g.pilot.chooseReturnOwn ? g.pilot.chooseReturnOwn(g, cands, xr.chooseN, ctx.src) : cands.slice(0, xr.chooseN));
    for (const o of picks.slice(0, xr.chooseN)) if (o.zone === 'battlefield') act(o);
    return true;
  }
  if (f.or_self && !f.types && !f.sub) { if (ctx.announcing) return false; if (ctx.src && ctx.src.zone === 'battlefield') { act(ctx.src); return true; } return false; }
  if (e.target.who === 'controller' && ctx.trigger && ctx.evt && (xr ? !!xr.thatPlayer : /\bthat player (returns|sacrifices|exiles)\b/i.test(e.text || ''))) {
    // "Whenever a player casts a spell, that player returns a land they control" (Mana Breach): whoever cast it, from their own side.
    if (ctx.announcing) return false;
    const og = ctx.evt.controller === 'opp' && ctx.evt.opp ? ctx.evt.opp.game : g;
    const any0 = Object.assign({}, f, { controller: null });
    const cands = og.bf.filter(o => F.matches(og, any0, o, null)).sort((x, y) => (y.tapped ? 1 : 0) - (x.tapped ? 1 : 0) || x.def.mv - y.def.mv);
    // that player chooses (the person is asked; an AI gives up its least: tapped first, then the cheapest)
    const c = cands.length > 1 && og.isHuman && og.pilot.chooseOwnTargets ? (og.pilot.chooseOwnTargets(og, cands, 1, { op: e.op, optional: false, src: ctx.src }) || [])[0] || cands[0] : cands[0];
    if (!c) return false;
    g.note(`    ${og.name} ${e.op === 'bounce' ? 'returns' : e.op + 's'} ${c.def.name}`);
    act(c, og === g ? undefined : og);
    return true;
  }
  // P13: a destroy's mana-value limit the data dropped (read/destroy.js mvMax): the target's controller's graveyard size, or
  // the energy paid as it resolves
  if (xr && xr.mvMax) {
    const lim = xr.mvMax === 'energy_paid' ? () => (ctx.energyPaid != null ? ctx.energyPaid : -1) : null;
    f = Object.assign({}, f, { pred: (gg, o) => (o.def.mv || 0) <= (lim ? lim() : (((o.home || gg).you || {}).graveyard || []).length) });
  }
  // P13b: "… with mana value equal to the number of charge counters on this artifact" (Ratchet Bomb, read/destroy.js mvEq)
  if (xr && xr.mvEq) { const k = F.quantity(g, { kind: 'variable', formula: xr.mvEq }, ctx, null); f = Object.assign({}, f, { pred: (gg, o) => k != null && (o.def.mv || 0) === k }); }
  const T = g.table, theirsOnly = f.controller === 'opp' || (xr ? !!xr.theirs : /opponent|you don'?t control/i.test(f.text || ''));
  if (theirsOnly && !T) return false;
  const anyone = Object.assign({}, f, { controller: null });
  if (f.all && (e.op === 'destroy' ? xr.form === 'power_floor' : !xr && /^with power greater than target creature'?s power$/i.test(String(f.text || '').trim()))) {
    // Fell the Mighty: one creature is aimed at; every creature with greater power is destroyed (yours too).
    if (ctx.announcing) return false;
    const all = g.bf.filter(o => g.isCreature(o)).concat(T ? g.foreignBf().filter(o => (o.home || g).isCreature(o)) : []);
    const legal = all.filter(o => !(o.home && o.home !== g && (hexBars(g, o) || o.home.hasKw(o, 'shroud'))) && !(xr && xr.yours && (o.home || g) !== g));   // (T16 Mandate: a creature you control)
    if (!legal.length) return false;
    const [aim] = g.pilot.chooseCreatures(g, legal, 1, xr && xr.below ? 'power_ceiling' : 'power_floor', ctx);
    if (!aim) return false;
    const floor = (aim.home || g).chars(aim).power;
    const victims = all.filter(o => xr && xr.below ? (o.home || g).chars(o).power < floor : (o.home || g).chars(o).power > floor);
    g.note(`    aimed at ${aim.def.name} (power ${floor}): ${victims.length} creature${victims.length === 1 ? '' : 's'} with ${xr && xr.below ? 'less' : 'greater'} power destroyed`);
    { const LB = T || g, own = !LB.lookBack; if (own) LB.lookBack = [];       // destroyed at the same time: each sees the others go (603.10a)
      try { for (const o of victims) act(o, g.ownerOf(o)); } finally { if (own) LB.lookBack = null; } }
    ctx.removedAll = (ctx.removedAll || []).concat(victims.filter(o => o.zone !== 'battlefield'));
    g.sba(); if (T) T.settle();
    return true;
  }
  if (f.all) {                                                              // a sweeper hits your own board too
    if (ctx.announcing) return false;
    // a destroy's "all other" / "except": what it spares (read/destroy.js except / exceptKinds; dropText: the data kept the
    // except-words as the filter's text)
    const allF = xr && xr.dropText ? Object.assign({}, anyone, { text: undefined }) : xr && xr.tpWhose && xr.keepText !== undefined ? Object.assign({}, anyone, { text: xr.keepText || undefined }) : anyone;   // (T38 keepText: read/exile.js, the words other than "target player controls")
    const spared = !xr || e.op !== 'destroy' ? null : o => (xr.except === 'self' && o === ctx.src) || (xr.except === 'made' && (ctx.last || []).includes(o))
      || (xr.exceptKinds || []).some(k => k === 'token' ? o.isToken : k === 'basic land' ? o.def.isLand && o.def.supertypes && o.def.supertypes.has('basic') : k === 'creature' ? (o.home || g).isCreature(o) : ['land', 'artifact', 'enchantment', 'planeswalker'].includes(k) ? o.def.types.has(k) : F.hasSub(o.home || g, o, k));   // T99: a creature type (Phyrexians)
    // P13c: "… target player / opponent controls" (read/destroy.js tpWhose): only the chosen player's permanents
    if (xr && xr.tpWhose && !ctx.tpNow) { skip(g, ctx, e.op + ': no player chosen for "' + xr.words + '"'); return false; }
    const tpH = xr && xr.tpWhose ? (ctx.tpNow.self ? g : ctx.tpNow.opp && ctx.tpNow.opp.game) : null;
    const victims0 = (tpH ? (tpH === g ? g.bf.slice() : g.foreignBf().filter(o => (o.home || g) === tpH)) : (theirsOnly ? [] : g.bf.slice()).concat(T && f.controller !== 'you' ? g.foreignBf() : [])).filter(o => F.matches(g, xr && xr.except ? Object.assign({}, allF, { other: false }) : allF, o, ctx.src, e.op === 'destroy' && ctx.trigger && ctx.evt ? ctx.evt.obj : undefined) && !(spared && spared(o)));   // (P13c: the event's object for 'share a color with it')
    const victims = xr && xr.except === 'chosen_one' ? victims0.filter(o => !(ctx.last || []).includes(o)) : victims0;   // (The Nipton Lottery: not the creature it chose)
    if (victims.length) {
      const per = new Map(); for (const o of victims) { const h = (o.home || g).name; per.set(h, (per.get(h) || 0) + 1); }
      g.note(`    ${e.op} all: ${victims.length} permanent${victims.length > 1 ? 's' : ''} (${[...per].map(([k, v]) => k + ' ' + v).join(', ')})${victims.some(o => o.def.isLand) ? ', lands included' : ''}`);
    }
    { const LB = T || g, own = !LB.lookBack && e.op === 'destroy'; if (own) LB.lookBack = [];          // destroyed at the same time: each sees the others go (603.10a)
      try { for (const o of victims) act(o, g.ownerOf(o)); } finally { if (own) LB.lookBack = null; } }
    ctx.removedAll = (ctx.removedAll || []).concat(victims.filter(o => o.zone !== 'battlefield'));     // "…for each permanent destroyed this way"
    g.sba(); if (T) T.settle();
    return victims.length > 0;
  }
  // "Exile up to one target creature you own" (Meneldor, Swift Savior): the cards that are yours — what you control and own,
  // and anything of yours another player controls — never a permanent an opponent owns.
  const youOwn = !f.all && (xr ? !!xr.youOwn : /\b(?:creatures?|permanents?|artifacts?|enchantments?|lands?|planeswalkers?) you own\b/i.test(e.text || ''));
  if (!f.all && e.target.who === 'any' && !f.controller && !youOwn && (f.types || []).includes('permanent')) {   // T41: "target permanent you own" is the youOwn branch below (an opponent's permanent was offered)
    // An unrestricted "target permanent" can be controlled by either player. Keep both sides in the legal target set.
    const cands = g.bf.concat(T ? g.foreignBf() : []).filter(o => F.matches(o.home || g, Object.assign({}, f, { controller: null }), o, ctx.src, ctx.evt && ctx.evt.obj)
      && !(g.isForeign(o) && (hexBars(g, o) || (o.home || g).hasKw(o, 'shroud'))));
    const n = (e.target && e.target.n_targets) || 1;
    const optional = !!(e.target && e.target.up_to) || (xr ? !!(xr.upTo || xr.may) : /\b(you may|up to)\b/i.test(e.text || ''));
    const picks = chosen(g, e, ctx, () => {
      const opposing = cands.filter(o => g.isForeign(o));
      if (!g.isHuman && opposing.length) return g.pilot.chooseEnemyTargets(g, opposing, Math.min(n, opposing.length), e.op);
      return g.pilot.chooseCreatures(g, cands, n, optional ? 'permanent_optional' : 'permanent', ctx, e.op);
    });
    // "Its controller creates a 3/3 Beast" (Beast Within): runList / side() follow the removed permanent's controller
    for (const o of picks) { g.note(`    ${e.op} ${g.isForeign(o) ? o.home.name + "'s " : ''}${o.def.name}`); ctx.thatController = o.home || g; ctx.removed = o; (ctx.removedAll = ctx.removedAll || []).push(o); (ctx.removedCtls = ctx.removedCtls || []).push(o.home || g); act(o, g.isForeign(o) ? o.home : undefined); }
    return picks.length > 0;
  }
  if (f.controller === 'you' || youOwn) {                                   // blink / self-bounce: your own permanent
    const it = f.other && ctx.trigger && ctx.evt && ctx.evt.obj !== ctx.src ? ctx.evt.obj : null;      // "return another permanent": not the one that just entered
    const PT = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle'], ev = ctx.evt && ctx.evt.obj;
    const shares = xr && xr.sharesType === 'event' ? (o => !!ev && PT.some(k => ev.def.types.has(k) && o.def.types.has(k))) : () => true;   // (Cloudstone Curio)
    const f1 = xr && xr.sharesType ? Object.assign({}, f, { text: undefined }) : f;
    const cands0 = !youOwn ? g.bf.filter(o => o !== it && shares(o) && F.matches(g, f1, o, ctx.src, ev))
      : g.bf.filter(o => !o.stolen).concat(T ? g.foreignBf().filter(o => o.stolen && o.stolen.from === g && !hexBars(g, o) && !g.hasKw(o, 'shroud')) : [])
        .filter(o => o !== it && F.matches(o.home || g, Object.assign({}, f, { controller: null }), o, ctx.src, ctx.evt && ctx.evt.obj));
    const cands = cands0;
    const optional = !!(e.target && e.target.up_to) || (xr ? !!(xr.upTo || xr.may) : /\b(you may|up to)\b/i.test(e.text || ''));
    const max = e.target && e.target.n_targets ? e.target.n_targets : (ctx.src && ctx.src.striveTargets) ? Math.min(ctx.src.striveTargets, cands.length) : (e.target && e.target.up_to && e.target.n_targets == null ? cands.length : 1);   // P53c strive: as many targets as were paid for
    const picks = chosen(g, e, ctx, () => g.pilot.chooseOwnTargets(g, cands, max, { op: e.op, optional, src: ctx.src }));
    // "Its controller creates a 3/3 Beast" (Beast Within): runList / side() follow the removed permanent's controller
    for (const o of picks) { g.note(`    ${e.op} ${g.isForeign(o) ? o.home.name + "'s " : ''}${o.def.name}`); ctx.thatController = o.home || g; ctx.removed = o; (ctx.removedAll = ctx.removedAll || []).push(o); (ctx.removedCtls = ctx.removedCtls || []).push(o.home || g); act(o, g.isForeign(o) ? o.home : undefined); }
    return picks.length > 0;
  }
  if (!T) return false;                                                     // goldfish: nothing of the opponents' to hit
  // A real table: the pilot picks the best thing an opponent controls.
  const picks = chosen(g, e, ctx, () => {
    const cands = g.foreignBf().filter(o => F.matches(g, anyone, o, ctx.src) && !hexBars(g, o) && !g.hasKw(o, 'shroud') && !(e.op === 'destroy' && g.hasKw(o, 'indestructible')));
    // "Exile X target creatures": X of them.
    // (T53: "up to X target …, where X is the number of verse counters on this enchantment": read/destroy.js nX, counted by
    // F.quantity on the data's amount; the source sacrificed as the cost is counted as it last existed)
    const xN = xr && xr.nX ? F.quantity(g, { kind: 'variable', formula: xr.nX }, ctx, 0) : null;
    if (xN === 0) return [];
    const xT = xN != null ? xN : e.n && e.n.kind === 'x' && (xr ? !!xr.xTargets : /\bx target\b/i.test(e.text || '')) ? Math.max(1, ctx.x || 0) : 0;
    // Every legal target, the caster's own permanents too unless it says an opponent's (a pilot that offers the
    // choice to a person shows them all; the AI pilot picks among the opponents' as before).
    const legal = theirsOnly ? null : () => cands.concat(g.bf.filter(o => !g.hasKw(o, 'shroud') && F.matches(g, anyone, o, ctx.src)));
    return g.pilot.chooseEnemyTargets(g, cands, xT || (ctx.src && ctx.src.striveTargets && !(e.target && e.target.n_targets) ? ctx.src.striveTargets : 0) || (xr && xr.anyNumber ? Math.max(1, cands.length + g.bf.length) : 0) || (e.target && e.target.n_targets) || 1, e.op, legal, false, !!(xr && (xr.upTo || xr.may || xr.anyNumber)));   // "any number of target …": as many as the chooser likes
  });
  let did = false;
  for (const o of picks) {
    const ok = e.op === 'destroy' ? !g.hasKw(o, 'indestructible') : true;
    g.note(`    ${e.op} ${o.home.name}'s ${o.def.name}${ok ? '' : ' — it is indestructible'}`);
    ctx.thatController = o.home; ctx.removed = o; (ctx.removedAll = ctx.removedAll || []).push(o); (ctx.removedCtls = ctx.removedCtls || []).push(o.home || g);
    act(o, o.home); did = true;
  }
  if (did) T.settle();
  return did;
}

/**
 * The picks the data files as search_library without a search (P17, read/search_library.js forms 'among' / 'that' /
 * 'rest'): from the cards just looked at or revealed (ctx.revealed, still in the library). "Put that card into your hand"
 * is the one the reveal found; "put one of them into your hand", "you may reveal a creature card from among them and put it
 * into your hand" are chosen (pilot.chooseSearch; none when "you may" / "up to"); "the rest on the bottom of your library in
 * a random order / in any order" go there (any order: the player chooses it, pilot.chooseOrder).
 */
function pickLooked(g, e, rd, ctx) {
  const looked = (ctx.revealed || (ctx.last && ctx.last.length && ctx.last.every(o => o.zone === 'library') ? ctx.last : null) || []).filter(o => o.zone === 'library' && g.you.library.includes(o));
  let picks = [];
  if (rd.form === 'that' && rd.hits) picks = (ctx.revealHits || []).filter(o => looked.includes(o));   // T138: "put those land cards …": every card the reveal-until found
  else if (rd.form === 'that') {
    const c = ctx.revealHit && looked.includes(ctx.revealHit) ? ctx.revealHit : looked.length === 1 ? looked[0] : null;
    if (!c) return false;
    if (rd.may && g.pilot.chooseMay && !g.pilot.chooseMay(g, { src: ctx.src }, 'put ' + c.def.name + (rd.to === 'hand' ? ' into your hand' : ' onto the battlefield'))) picks = [];
    else picks = [c];
  } else if (rd.form === 'among') {
    const yourTypes = rd.find && rd.find.newType ? new Set(g.bf.filter(o => g.isCreature(o)).flatMap(o => F.subsOf(g, o))) : null;
    const ct = rd.chosenType ? String((ctx.src && ctx.src.chosenType) || g.chosenType || '').toLowerCase() : null;   // P45: "of the chosen type"
    // (T2: "with mana value X or less from among them", Genesis Hydra: the mana value read like a search's (env.mv above); it
    // was always null here, so no card ever fitted and the pick did nothing, silently)
    let lmv = null;
    if (rd.find && rd.find.mv) { const m = rd.find.mv; if (m.ref) return skip(g, ctx, 'pick: mana value of "' + m.ref + '" not read for cards looked at'); lmv = m.amt ? (F.quantity(g, m.amt, ctx, 0) || 0) : m.n === 'x' ? (F.quantity(g, { kind: 'x' }, ctx, 0) || 0) : m.n; }
    const cands = looked.filter(o => RSL.fits(rd.find, o.def, { mv: lmv, selfName: ctx.src ? ctx.src.def.name : '', yourTypes, stat: (d, k) => (k === 'power' ? d.basePower : d.baseToughness) }) && (!rd.chosenType || (!!ct && ((o.def.subLc || []).includes(ct) || o.def.changeling))));
    const n = rd.n === 'all' ? cands.length : rd.n;
    if (n == null || !Number.isFinite(n)) return skip(g, ctx, 'pick: how many');
    const must = rd.may || rd.upTo ? 0 : Math.min(n, cands.length);
    if (rd.find && rd.find.each) {
      // "an Angel card, a Demon card, and/or a Dragon card" (Kaalia, Harper Recruiter): up to one card for each description
      for (const alts of rd.find.each) { const cs = cands.filter(o => !picks.includes(o) && RSL.fits({ alts }, o.def, {})); if (cs.length) picks = picks.concat([...new Set(g.pilot.chooseSearch(g, cs, 1, { to: rd.to, must: 0, src: ctx.src, reveal: !!rd.reveal, looked: true }) || [])].filter(o => cs.includes(o)).slice(0, 1)); }
    } else picks = n > 0 && cands.length ? g.pilot.chooseSearch(g, cands, Math.min(n, cands.length), { to: rd.to, must, src: ctx.src, reveal: !!rd.reveal, looked: true }) : [];
    picks = [...new Set(picks)].filter(o => cands.includes(o)).slice(0, n);
    if (picks.length < must) for (const o of cands) if (picks.length < must && !picks.includes(o)) picks.push(o);
  }
  if (rd.reveal && picks.length) g.revealed(picks, 'library');      // "you may reveal a creature card from among them": shown to every player (P45)
  for (const o of picks) g.move(o, rd.to === 'battlefield' ? 'battlefield' : rd.to === 'graveyard' ? 'graveyard' : 'hand', { tapped: !!rd.tapped });
  if (picks.length) g.note(`    ${rd.to === 'battlefield' ? 'onto the battlefield' : 'into ' + rd.to}: ${picks.map(o => o.def.name).join(', ')}`);
  const rest = looked.filter(o => !picks.includes(o) && o.zone === 'library');
  if (rd.rest) {
    const L = g.you.library;
    if (rd.rest === 'bottom_random' || rd.rest === 'bottom_any') {
      for (const o of rest) L.splice(L.indexOf(o), 1);
      const order = rd.rest === 'bottom_random' ? g.shuffle(rest.slice()) : (rest.length > 1 && g.pilot.chooseOrder ? g.pilot.chooseOrder(g, rest, 'library_bottom') || rest : rest);
      L.push(...order);
      if (rest.length) g.note(`    ${rest.length} on the bottom${rd.rest === 'bottom_random' ? ' in a random order' : ''}`);
    } else for (const o of rest) g.move(o, rd.rest);
    ctx.revealed = null;
  } else ctx.revealed = rest;
  ctx.last = picks;
  g.dirty();
  return picks.length > 0 || (rd.form === 'rest' && rest.length > 0);
}

/**
 * reveal / look_at (P45): every decision is read once by read/reveal.js (e.rd; read/look_at.js for look_at); this reads fields
 * only. Revealed cards are shown to every player (Game#revealed, 701.20a); looked-at cards only to the looker (Game#looked).
 * What follows ("put one of them into your hand", "the rest on the bottom in any order", "if it's a land card") reads
 * ctx.revealed / ctx.revealHit / ctx.revealHits / ctx.last, as search_library's picks (pickLooked) and the branch reader do.
 */
/** The creature types of the creature sacrificed for this (its cost or a step before): '*' for a changeling (702.73a); null when none is on record. */
function sacTypesOf(g, ctx) {
  const o = ctx && (ctx.sacrificed || (ctx.src && ctx.src.sacrificedFor));
  if (!o || !o.def) return null;
  const ts = new Set(F.subsOf(o.home || g, o) || o.def.subLc || []);
  if (o.def.changeling) ts.add('*');
  return ts;
}
function peek(g, e, ctx) {
  const rd = e.rd || RRV.read(e, ctx.rec && ctx.rec.a, ctx.src && ctx.src.def) || { form: 'unread', unread: '(no reading)' };
  if (rd.form === 'unread') { if (!ctx.announcing) g.skip(cardName(ctx), e.op + ' not read: ' + String(rd.unread).slice(0, 80)); return false; }
  if (rd.form === 'static' || rd.form === 'by') return false;        // information only / done by its own part
  if (rd.form === 'clash') { if (!ctx.announcing) g.clash(ctx); return !ctx.announcing; }   // P45b: Game#clash (701.30)
  if (rd.form === 'manifest_ctl') {   // T20: "Its controller manifests dread" (Unwanted Remake, Fear of Impostors)
    if (ctx.announcing) return false;
    const h = ctx.thatController || (ctx.removed ? ctx.removed.home : null) || ctx.counteredCtl || null;
    if (!h || h.eliminated) return skip(g, ctx, 'manifest dread: whose controller');
    return manifestOf(h, e, ctx, { dread: true });
  }
  if (rd.form === 'shuffle') { if (ctx.announcing) return false; const h = rd.whose === 'that' ? seatGame(g, thatSeat(g, e, ctx, {})) : g; if (!h) return false; h.shuffle(h.you.library); h.dirty(); return true; }
  if (rd.form === 'exile_until') return ctx.announcing ? false : exileUntilTheirs(g, e, rd, ctx);   // T177: Tibalt's Trickery
  if (rd.form === 'pick') return ctx.announcing ? false : pickLooked(g, e, Object.assign({}, rd, { form: rd.pick, may: rd.pickMay }), ctx);
  // T175 (Explore the Vastlands): each player, in turn order from the active player, looks at the top N of their library, may
  // reveal up to one card of each kind, puts those into their hand and the rest on the bottom in a random order
  if (rd.form === 'each_top_pick') {
    if (ctx.announcing) return false;
    const T = g.table, all = T ? T.games.filter(h => !h.eliminated) : [g], at = T ? Math.max(0, all.indexOf(T.active)) : 0;
    for (const h of all.slice(at).concat(all.slice(0, at))) {
      const top = h.you.library.slice(0, rd.n); if (!top.length) continue;
      h.looked(top, 'library', h);
      const got = [];
      for (const kinds of rd.kinds) {
        const cands = top.filter(o => !got.includes(o) && kinds.some(k => o.def.types.has(k)));
        if (!cands.length) continue;
        const pick = (h.pilot.chooseCards ? h.pilot.chooseCards(h, cands, 1, null, `${cardName(ctx)}: reveal a ${kinds.join(' or ')} card to put into your hand (or none)`, { min: 0 }) || [] : cands.slice(0, 1)).filter(o => cands.includes(o)).slice(0, 1);
        got.push(...pick);
      }
      if (got.length) { h.revealed(got, 'library'); for (const o of got) h.move(o, 'hand'); }
      const rest = top.filter(o => !got.includes(o) && h.you.library.includes(o)), L = h.you.library;
      for (const o of rest) L.splice(L.indexOf(o), 1);
      for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(h.rng() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
      L.push(...rest); h.dirty();
      g.note(`    ${h.name} reveals ${got.map(o => o.def.name).join(' and ') || 'nothing'} and puts ${rest.length} on the bottom`);
    }
    return true;
  }
  // the seats that reveal / look at their own cards (a target player is chosen as it goes on the stack)
  const seats = rd.whose && rd.whose !== 'you' ? (drawSeats(g, e, ctx, { who: { aim: e.target && e.target.who === 'target_opponent' ? 'target_opponent' : 'target_player', that: 'that', each: 'each_player', opps: 'each_opponent', owner: 'owner' }[rd.whose] }) || []).map(s => seatGame(g, s)).filter(h => h && !h.eliminated) : [g];
  if (ctx.announcing) return false;
  const show = (h, cards, from) => { if (rd.pub) h.revealed(cards, from); else h.looked(cards, from, g); };
  const name = cs => cs.map(o => o.def.name).join(', ');
  switch (rd.form) {
    case 'shown': {
      const cs = [].concat(ctx.last || []).filter(o => o && o.def);
      if (!cs.length) return false;
      if (rd.may && g.pilot.chooseMay && !g.pilot.chooseMay(g, { src: ctx.src }, 'reveal ' + name(cs))) return false;
      g.revealed(cs, cs[0].zone);
      if (rd.toHand) { for (const o of cs) if (o.zone === 'library' && g.you.library.includes(o)) g.move(o, 'hand'); ctx.revealMoved = true; }
      return true;
    }
    case 'hand': {
      for (const h of seats) { show(h, h.you.hand.slice(), 'hand'); g.note(`    ${h === g ? '' : h.name + "'s "}hand ${rd.pub ? 'revealed' : 'looked at'}: ${h.you.hand.length} card${h.you.hand.length === 1 ? '' : 's'}`); }
      return seats.length > 0;
    }
    case 'gy_random': {   // T103 (read/reveal.js): one card of that graveyard at random; what follows names it
      const h = seats[0]; if (!h || !h.you.graveyard.length) { g.note('    no card in the graveyard to choose'); return false; }
      const c = h.you.graveyard[Math.floor(h.rng() * h.you.graveyard.length)];
      g.note(`    chooses ${c.def.name} at random from ${h === g ? 'its' : (h.name || 'that player') + "'s"} graveyard`); ctx.last = [c]; ctx.chosen = c;
      return true;
    }
    case 'hand_random': {
      const h = seats[0]; if (!h || !h.you.hand.length) return false;
      const c = h.you.hand[Math.floor(h.rng() * h.you.hand.length)];
      show(h, [c], 'hand'); ctx.last = [c]; ctx.revealed = [c];   // P45b: looked at (Urza's Bauble) or revealed
      return true;
    }
    case 'from_hand': {
      const cands = g.you.hand.filter(o => o !== ctx.src && RRV.fits(rd.find, o.def));
      const n = rd.n === 'any' ? cands.length : Math.min(rd.n, cands.length);
      if (!n || (rd.n !== 'any' && cands.length < rd.n)) { ctx.revealedWay = []; return false; }
      let picks;
      if (rd.n === 'any') picks = g.pilot.chooseSearch ? g.pilot.chooseSearch(g, cands, n, { to: 'reveal', must: 0, src: ctx.src, reveal: true, fromHand: true }) || [] : cands;
      else {
        if (rd.may && g.pilot.chooseMay && !g.pilot.chooseMay(g, { src: ctx.src }, 'reveal a card from your hand')) return false;
        picks = g.pilot.chooseSearch ? g.pilot.chooseSearch(g, cands, n, { to: 'reveal', must: n, src: ctx.src, reveal: true, fromHand: true }) || [] : cands.slice(0, n);
        if (picks.length < n) picks = picks.concat(cands.filter(o => !picks.includes(o))).slice(0, n);
      }
      picks = picks.filter(o => cands.includes(o));
      ctx.revealedWay = picks.slice();   // P35f: 'for each card revealed this way' (what was revealed, as it was revealed)
      if (!picks.length) return false;
      g.revealed(picks, 'hand'); ctx.last = picks; ctx.amount = picks.length;
      return true;
    }
    case 'top': {
      let n = rd.n != null ? rd.n : F.quantity(g, e.n, ctx, null);
      if (n == null || !Number.isFinite(n)) return skip(g, ctx, e.op + ': how many cards');
      const all = [];
      for (const h of seats) {
        if (rd.shuffleFirst) h.shuffle(h.you.library);
        const cs = h.you.library.slice(0, Math.max(0, n));
        show(h, cs, 'library'); all.push(...cs);
        if (rd.back === 'any' && cs.length > 1) {          // "then put them back in any order": the looker orders them (401.4)
          const order = g.pilot.chooseOrder ? g.pilot.chooseOrder(g, cs, 'library_top') || cs : cs;
          const L = h.you.library; L.splice(0, cs.length, ...[...new Set(order)].filter(o => cs.includes(o)).concat(cs.filter(o => !order.includes(o))));
        }
        if (rd.mayShuffle === true && h === g && g.pilot.chooseMay && g.pilot.chooseMay(g, { src: ctx.src }, 'shuffle your library')) g.shuffle(g.you.library);
        // P45b: "You may have that player shuffle" (Portent): you decide, that player's library is shuffled
        if (rd.mayShuffle === 'that' && h !== g && g.pilot.chooseMay && g.pilot.chooseMay(g, { src: ctx.src }, 'have ' + h.name + ' shuffle their library')) h.shuffle(h.you.library);
      }
      ctx.revealed = rd.back ? null : all; ctx.last = all.slice(); ctx.revealNone = !all.length; ctx.revealedWay = all.slice();   // P35f
      if (rd.then && seats[0] === g) { pickLooked(g, e, rd.then, ctx); return true; }   // P45b: the pick in the same effect (Organ Hoarder)
      if (rd.whose !== 'you') ctx.revealOwner = seats[0] || null;
      if (rd.toHand && seats[0] === g && all[0]) { g.move(all[0], 'hand'); ctx.last = [all[0]]; ctx.revealed = null; ctx.revealMoved = true; }
      if (all.length) g.note(`    ${rd.pub ? 'reveals' : 'looks at'} ${all.length} card${all.length === 1 ? '' : 's'}`);
      return all.length > 0 || seats.length > 0;
    }
    case 'until': {
      // "until you reveal a creature card": the cards up to and including the first (or the Nth) that fits; with none, the
      // whole library is revealed (701.20a) and nothing is found
      if (rd.may && g.pilot.chooseMay && !g.pilot.chooseMay(g, { src: ctx.src }, 'reveal cards from the top of your library')) return false;
      if (rd.whose && rd.whose !== 'you') return peekUntilOther(g, e, rd, ctx, seats);   // P45b: another player's library (Polymorph)
      if (rd.shuffleFirst) g.shuffle(g.you.library);
      const want = rd.want === 'x' ? F.quantity(g, e.n, ctx, null) : rd.want === 'words' ? F.quantity(g, { kind: 'variable', formula: rd.wantWords }, ctx, null) : rd.want;
      if (want == null || !Number.isFinite(want)) return skip(g, ctx, 'reveal until: how many cards');
      const lib = g.you.library, hits = [];
      let i = -1;
      const shareOf = rd.share === 'evt' && ctx.evt && ctx.evt.obj ? new Set(F.subsOf(g, ctx.evt.obj)) : null;   // "that shares a creature type with it" (Heirloom Blade)
      const nm = rd.nameChosen ? ctx.chosenName || (ctx.src && ctx.src.chosenName) || null : null;   // P45b: "a card with the chosen name"
      if (rd.nameChosen && !nm) return skip(g, ctx, 'reveal until: no card name chosen');
      const ct = rd.chosenType ? ctx.chosenType || (ctx.src && ctx.src.chosenType) || null : null;   // T97 (Kindred Summons)
      if (rd.chosenType && !ct) return skip(g, ctx, 'reveal until: no creature type chosen');
      const fit = o => (rd.nameChosen ? o.def.name === nm || o.def.name.split(' // ').includes(nm) : RRV.fits(rd.find, o.def)) && (!rd.share || (!!shareOf && (o.def.subLc || []).some(t => shareOf.has(t)))) && (!ct || (o.def.subLc || []).includes(String(ct).toLowerCase()) || (o.def.keywords && o.def.keywords.has && o.def.keywords.has('changeling')));
      if (want > 0) for (i = 0; i < lib.length; i++) { if (fit(lib[i])) { hits.push(lib[i]); if (hits.length >= want) break; } }
      ctx.revealed = want <= 0 ? [] : lib.slice(0, Math.min(i + 1, lib.length)); ctx.revealHits = hits;
      ctx.revealHit = want === 1 ? hits[0] || null : null;
      g.revealed(ctx.revealed, 'library'); ctx.revealedWay = ctx.revealed.slice();   // P35f
      if (rd.hitTo && ctx.revealHit) { g.move(ctx.revealHit, rd.hitTo); ctx.revealed = ctx.revealed.filter(o => o !== ctx.revealHit); ctx.last = [ctx.revealHit]; }
      if (rd.restTo === 'exile') { const rest = ctx.revealed.filter(o => o.zone === 'library'); for (const o of rest) g.move(o, 'exile'); ctx.revealed = []; ctx.exiled = rest; }   // P45b: "exile all other cards revealed this way"
      g.note(`    reveals ${ctx.revealed.length} card${ctx.revealed.length === 1 ? '' : 's'}${hits.length ? ', ' + hits.length + ' that fit' : ' (none fits)'}`);
      return ctx.revealed.length > 0;
    }
  }
  return skip(g, ctx, e.op + ': form ' + rd.form);
}

/**
 * P45b: "Its controller reveals cards from the top of their library until they reveal a creature card. The player puts that
 * card onto the battlefield, then shuffles all other cards revealed this way into their library" (Polymorph, Transmogrify,
 * Proteus Staff): read/reveal.js read whose library (rd.whose: 'owner' = the controller of what the effect before removed,
 * ctx.thatController), the card found (rd.hitTo, onto that player's battlefield under their control) and the rest (rd.rest
 * 'shuffle' / 'bottom_any': that player orders them / 'bottom_random'). With no such card the whole library is revealed and
 * nothing is put (701.20a).
 */
/**
 * T177 (read/reveal.js form 'exile_until'): the player of the spell this countered exiles cards from the top of their library
 * until a nonland card (rd.diffName: with a name other than the countered spell's); THAT player may cast it free (their pilot;
 * the person is asked); the exiled cards still in exile then go to the bottom of their library in a random order.
 */
function exileUntilTheirs(g, e, rd, ctx) {
  const h = rd.whose === 'countered_ctl' ? ctx.counteredCtl : null;
  if (!h || h.eliminated) return skip(g, ctx, 'exile until: whose library');
  const ref = ctx.countered && ctx.countered.obj;
  if (rd.diffName && !ref) return skip(g, ctx, 'exile until: no spell to compare the name with');
  const lib = h.you.library, took = [];
  let hit = null;
  while (lib.length) {
    const c = lib[0];
    h.move(c, 'exile'); took.push(c);
    if (!c.def.isLand && !(rd.diffName && c.def.name === ref.def.name)) { hit = c; break; }
  }
  g.note(`    ${h.name} exiles ${took.length} card${took.length === 1 ? '' : 's'}${hit ? ', stops at ' + hit.def.name : ' (no nonland card)'}`);
  h.dirty();
  if (hit && hit.zone === 'exile') castFreeNow(h, [hit], 1);
  const rest = took.filter(o => o.zone === 'exile' && h.you.exile.includes(o));
  for (const o of h.shuffle(rest.slice())) h.move(o, 'library', { bottom: true });
  h.dirty(); if (h !== g && h.flush) h.flush();
  ctx.last = took;
  return took.length > 0;
}
function peekUntilOther(g, e, rd, ctx, seats) {
  const hs = rd.whose === 'owner' ? [ctx.thatController || ctx.thatOwner].filter(h => h && h.you && !h.eliminated) : seats;
  if (!hs.length) return skip(g, ctx, 'reveal until: whose library');
  let any = false;
  for (const h of hs) {
    const lib = h.you.library;
    let i = 0;
    // "that shares a card type with that permanent" (Wild Magic Surge): the permanent removed before, as it last existed
    const rt = rd.shareType === 'removed' && ctx.removed ? [...((ctx.removed.lki && ctx.removed.lki.types) || ctx.removed.def.types || [])].map(x => String(x).toLowerCase()) : null;
    if (rd.shareType && !rt) return skip(g, ctx, 'reveal until: no permanent to share a card type with');
    const fit = d => RRV.fits(rd.find, d) && (!rt || [...(d.types || [])].some(x => rt.includes(String(x).toLowerCase())));
    while (i < lib.length && !fit(lib[i].def)) i++;
    const shown = lib.slice(0, Math.min(i + 1, lib.length)), hit = i < lib.length ? lib[i] : null;
    h.revealed(shown, 'library');
    g.note(`    ${h.name} reveals ${shown.length} card${shown.length === 1 ? '' : 's'}${hit ? ', ' + hit.def.name + ' fits' : ' (none fits)'}`);
    ctx.revealed = shown; ctx.revealedWay = shown.slice(); ctx.revealHits = hit ? [hit] : []; ctx.revealHit = hit; ctx.revealOwner = h; ctx.revealNone = !shown.length;
    if (hit && rd.hitTo === 'battlefield') { h.move(hit, 'battlefield'); ctx.last = [hit]; }
    const rest = shown.filter(o => o !== hit && o.zone === 'library' && lib.includes(o));
    if (rd.rest === 'shuffle') h.shuffle(lib);
    else if (rd.rest === 'bottom_any' || rd.rest === 'bottom_random') {
      for (const o of rest) lib.splice(lib.indexOf(o), 1);
      const order = rd.rest === 'bottom_random' ? h.shuffle(rest.slice()) : (rest.length > 1 && h.pilot.chooseOrder ? h.pilot.chooseOrder(h, rest, 'library_bottom') || rest : rest);
      lib.push(...[...new Set(order)].filter(o => rest.includes(o)), ...rest.filter(o => !order.includes(o)));
    }
    h.dirty(); if (h !== g && h.flush) h.flush();
    any = any || shown.length > 0;
  }
  return any;
}

/**
 * Scry N / surveil N (701.22, 701.25): look at the top N; any number go away (to the bottom in any order / into the graveyard),
 * the rest back on top in any order. pilot.chooseScry(g, cards, away) → { top: [top first], away: [in the order they go] }.
 */
function scryCards(g, n, away) {
  const cards = g.you.library.slice(0, n);
  if (!cards.length) return { top: [], gone: [] };
  const r = (g.pilot.chooseScry && g.pilot.chooseScry(g, cards, away)) || { top: cards.filter(o => g.pilot.keepOnTop(g, o)) };
  const top = [...new Set((r.top || []).filter(o => cards.includes(o)))];
  const gone = (r.away || []).filter(o => cards.includes(o) && !top.includes(o));
  for (const o of cards) if (!top.includes(o) && !gone.includes(o)) gone.push(o);
  // the kept ones, in the chosen order, on top
  const lib = g.you.library;
  for (const o of cards) lib.splice(lib.indexOf(o), 1);
  lib.unshift(...top, ...gone);
  const wasB = g._gyBatch; g._gyBatch = { events: [] };     // one event: "whenever one or more cards are put into your graveyard from your library" hears it once
  try { for (const o of gone) { if (away === 'graveyard') g.move(o, 'graveyard'); else g.move(o, 'library', { bottom: true }); } } finally { g._gyBatch = wasB; }
  if (g.opts.trace) g.note(`    ${away === 'graveyard' ? 'surveil' : 'scry'} ${cards.length}: ${top.length} on top${gone.length ? ', ' + gone.length + (away === 'graveyard' ? ' into the graveyard' : ' on the bottom') : ''}`);
  g.dirty();
  return { top, gone };
}
const RSC = require('./read/scry');   // P46: scry / surveil wordings read once (e.rd)
/**
 * Scry / surveil (701.22, 701.25; P46): read/scry.js has read who, how many and "may" into e.rd; this reads fields only. Each
 * such player looks at the top N of their own library and decides (their pilot; the person is asked). Scry 0 / surveil 0 is
 * no event (701.22b, 701.25b): nothing happens and "whenever you scry / surveil" does not trigger. A smaller library: the
 * cards there are. Each player's action is one event (one 'scry_or_surveil' emit, `kind` 'scry' | 'surveil', `bottom` /
 * `gone` how many went away).
 */
function scryLike(g, e, ctx, away) {
  const rd = e.rd || RSC.read(e, ctx.rec ? ctx.rec.a : { text: ctx.abilityText || srcLines(ctx, /\b(?:mills?|scr(?:y|ies)|surveils?|graveyard)\b/i) }, ctx.src && ctx.src.def);
  if (!rd) return false;
  if (rd.unread) return skip(g, ctx, e.op + ' not read: ' + rd.unread);
  if (ctx.announcing) return false;
  const seats = millSeats(g, e, ctx, rd);
  if (!seats) return skip(g, ctx, e.op + ': who, ' + rd.who);
  let any = false;
  for (const s of seats) {
    const h = seatGame(g, s); if (!h) continue;
    const n = F.quantity(g, e.n, ctx, 1);
    if (n == null || !Number.isFinite(n)) return skip(g, ctx, e.op + ' amount: ' + ((e.n && e.n.formula) || rd.words));
    if (n <= 0) continue;                                                     // scry 0: no scry event (701.22b)
    if (rd.may && h.pilot && h.pilot.chooseMay && ctx.mayAsked !== e && !h.pilot.chooseMay(h, ctx, (h === g ? '' : h.name + ': ') + rd.words)) continue;
    const r = scryCards(h, n, away);
    h.emit('scry_or_surveil', Object.assign({ kind: e.op, n, bottom: away === 'library' ? r.gone.length : 0, gone: r.gone.length }, away === 'library' && r.gone.length ? { amount: r.gone.length } : {}));   // T93: amount = the cards put on the bottom ("exile that many": The Temporal Anchor, the only "that many" scry trigger)
    if (h !== g && h.flush) h.flush();
    any = true;
  }
  return any;
}

/**
 * Populate (701.36a): choose a creature token you control and create a token that's a copy of it (copiable values, 707.2).
 * Not a target; with no creature token, nothing happens (701.36b). The data writes it as create_token "Populate Copy" or as
 * copy_permanent; both come here.
 */
/**
 * Create `n` tokens of `def` for `g` (one create event, 111.1): the replacements in play change it first (616.1) — a token
 * of one kind becoming another (Draconic Visitor, Fisher's Talent), the multipliers (Doubling Season, Ojer Taq for creature
 * tokens), "those tokens plus …" (Chatterfang, Jolene, Academy Manufactor). Tapped / tapped and attacking (508.4: not
 * declared attackers) from rd. Pushes what it made onto ctx.last; returns how many.
 */
function makeTokens(g, def, n, rd, ctx, base) {
  const rules = g.rules();
  for (let pass = 0, seen = new Set(); pass < 4; pass++) {
    const x = rules.tokenReplace.find(r => !seen.has(r) && (def.types.has(r.type) || (def.subLc || []).includes(r.type)));
    if (!x) break; seen.add(x);
    g.note(`    ${def.name} token${n > 1 ? 's' : ''} become${n > 1 ? '' : 's'} ${x.token.name}`); def = tokenDef(x.token);
  }
  // T169 (614.1a): "the first time you would create one or more tokens each turn, you may instead create that many tokens that are
  // copies of equipped creature / enchanted permanent" (Game#rules tokenCopyFirst): only the turn's first creation is offered
  if (n > 0 && (rules.tokenCopyFirst || []).length && g.tokFirstKey !== g.turnKey) {
    for (const f of rules.tokenCopyFirst) {
      const host = f.obj.attachedTo;
      if (!host || host.zone !== 'battlefield' || (f.hostCreature && !(host.home || g).isCreature(host))) continue;
      const cd = copiableOf(host), worth = (cd.mv || 0) > (def.mv || 0) || (cd.hasPT && (!def.hasPT || (cd.basePower || 0) + (cd.baseToughness || 0) > (def.basePower || 0) + (def.baseToughness || 0)));
      const ask = `${f.obj.def.name}: create copies of ${host.def.name} instead of ${def.name}`;
      const yes = g.pilot && g.pilot.chooseMay ? g.pilot.chooseMay(g, Object.assign({}, ctx, { mayWorth: worth }), ask) : worth;
      if (!yes) break;
      g.note(`    ${def.name} token${n > 1 ? 's' : ''} become${n > 1 ? '' : 's'} cop${n > 1 ? 'ies' : 'y'} of ${host.def.name} (${f.obj.def.name})`);
      def = cd; break;
    }
  }
  n *= g.tokenMultFor(def);
  if (n > MAX_TOKENS_PER_EFFECT) { n = MAX_TOKENS_PER_EFFECT; g.skip(cardName(ctx), 'token count capped at ' + MAX_TOKENS_PER_EFFECT); }
  const attacking = rd.attacking && g.combat ? rd.attacking : null;
  const last = ctx.last = ctx.last || [];
  if (n > 0) g.note(`    create ${n > 1 ? n + '× ' : ''}${def.name}${def.hasPT ? ` ${def.basePower}/${def.baseToughness}` : ''} token${n > 1 ? 's' : ''}${rd.tapped ? (attacking ? ', tapped and attacking' : ', tapped') : ''}`);
  let made = 0;
  for (let i = 0; i < n; i++) {
    const o = g.createToken(def, { tapped: !!rd.tapped });
    if (!o) break;                                        // a cap: createToken recorded it once this game
    made++;
    if (attacking && o.zone === 'battlefield') attackAs(g, o, attacking === 'each_opp' ? i : null, ctx);
    last.push(o);
  }
  // "If you would create a Treasure, instead create those tokens plus an additional Treasure / one of each."
  if (base > 0) for (const x of rules.tokenSets) {
    if (!x.only.some(w => def.name.toLowerCase() === w || def.subLc.includes(w))) continue;
    for (const spec of x.tokens) {
      const xd = tokenDef(spec);
      if (!x.plus && xd.name.toLowerCase() === def.name.toLowerCase()) continue;       // "one of each": the one being made is already there
      const k = Math.min(MAX_TOKENS_PER_EFFECT, (x.plus ? 1 : base) * g.tokenMultFor(xd));
      g.note(`    …plus ${k > 1 ? k + '× ' : ''}${xd.name} token${k > 1 ? 's' : ''}`);
      for (let i = 0; i < k; i++) if (!g.createToken(xd, {})) break;
    }
  }
  // "…those tokens plus that many Squirrels / plus a Mutagen token are created instead."
  if (base > 0) for (const x of rules.tokenExtra) {
    const xd = tokenDef(x.token);
    const k = Math.min(MAX_TOKENS_PER_EFFECT, (x.per ? base : x.n) * g.tokenMultFor(xd));
    g.note(`    …plus ${k > 1 ? k + '× ' : ''}${xd.name} token${k > 1 ? 's' : ''}`);
    for (let i = 0; i < k; i++) if (!g.createToken(xd, {})) break;
  }
  return made;
}
/** A token put onto the battlefield attacking (508.4): attacking the player its source attacks (or the attacked player of the
 * event); `each` (an index) = one per living opponent, attacking that player. */
// T165: "return target … card from your graveyard to your hand. If …, you may return that … card to the battlefield instead"
// (Emeria Shepherd): the replacement moves the card the first one targeted (its own target is the anaphor "that … card")
function SAME_GY_CARD(e, one) {
  return e.op === 'return_from_gy' && one.op === 'reanimate' && !!(one.target && one.target.object && /^that\b/i.test(String(one.target.object.text || '')));
}
function attackAs(g, o, each, ctx) {
  o.attacking = true; g.combat.attackers.push(o);
  if (!g.attackPlan) return;
  const living = g.livingOpps();
  let at = each != null && living.length ? living[each % living.length] : (ctx.src && g.attackPlan.get(ctx.src)) || (ctx.evt && ctx.evt.opp && !ctx.evt.opp.dead ? ctx.evt.opp : null) || (ctx.evt && ctx.evt.obj && g.attackPlan.get(ctx.evt.obj)) || null;
  // T100 (508.4): nothing names the player (a "whenever you attack" trigger of a source that is not attacking: Warren Warleader's
  // token copy): its controller chooses which player it attacks (pilot.chooseTokenDefender; the person is asked)
  if ((!at || at.dead) && living.length) at = living.length < 2 || !g.pilot.chooseTokenDefender ? living[0] : g.pilot.chooseTokenDefender(g, o, living, living[0]);
  if (at && !at.dead) { g.attackPlan.set(o, at); if (g.noteDefending) g.noteDefending(o); }
}
/** The copiable values with an "except …" applied (707.9b): rd.copy.except fields from read/create_token.js. */
function exceptDef(d, ex, orig, g) {
  if (!ex) return d;
  const key = '_ex:' + JSON.stringify(ex) + (ex.half && orig ? ':' + orig.id : '');
  if (!ex.half && d[key]) return d[key];
  const nd = Object.create(d);
  if (ex.name) nd.name = ex.name;
  if (ex.notLegendary) { nd.isLegendary = false; nd.supertypes = new Set([...(d.supertypes || [])].filter(s => s !== 'legendary')); }
  if (ex.legendary) { nd.isLegendary = true; nd.supertypes = new Set([...(d.supertypes || []), 'legendary']); }
  if (ex.noManaCost) { nd.cost = parseCost(''); nd.mv = 0; nd.noCost = true; }
  let types = new Set(d.types);
  if (ex.types) types = ex.onlyTypes ? new Set(ex.types) : new Set([...ex.types, ...d.types]);
  if (ex.addTypes) for (const t of ex.addTypes) types.add(t);
  nd.types = types; nd.isCreature = types.has('creature'); nd.isArtifact = types.has('artifact'); nd.isLand = types.has('land'); nd.isPermanent = true;
  if (ex.colors) nd.colors = ex.colors.slice();
  if (ex.addColors) nd.colors = [...new Set((d.colors || []).concat(ex.addColors))];
  if (ex.subs) { nd.subtypes = ex.subs.map(w => w.charAt(0).toUpperCase() + w.slice(1)); nd.subLc = ex.subs.slice(); nd.changeling = false; }
  else if (ex.onlyTypes) { nd.subtypes = []; nd.subLc = []; }
  if (ex.addSubs) { nd.subtypes = [...new Set((nd.subtypes || []).concat(ex.addSubs.map(w => w.charAt(0).toUpperCase() + w.slice(1))))]; nd.subLc = [...new Set((nd.subLc || []).concat(ex.addSubs))]; }
  if (ex.pt) { nd.basePower = ex.pt[0]; nd.baseToughness = ex.pt[1]; nd.hasPT = true; nd.starPT = null; }
  if (ex.half && orig) { const c = (orig.home || g).chars ? (orig.zone === 'battlefield' ? (orig.home || g).chars(orig) : { power: orig.lastPower != null ? orig.lastPower : d.basePower, toughness: orig.lastToughness != null ? orig.lastToughness : d.baseToughness }) : { power: d.basePower, toughness: d.baseToughness }; nd.basePower = Math.ceil((c.power || 0) / 2); nd.baseToughness = Math.ceil((c.toughness || 0) / 2); nd.hasPT = true; }
  if (ex.kw || ex.haste || ex.abilities) {
    nd.keywords = new Map(d.keywords);
    for (const k of (ex.kw || []).concat(ex.haste ? ['haste'] : [])) { const m = /^(.+?)(?: (\d+))?$/.exec(k); nd.keywords.set(m[1], m[2] || null); }
    if (ex.abilities && ex.abilities.length) {
      const extra = tokenDef({ name: nd.name, types: [...types].map(t => t.charAt(0).toUpperCase() + t.slice(1)).join(' '), abilities_text: ex.abilities.join('\n') });
      if (extra.unmodelledText && g && g.skip) g.skip(d.name + ' (token copy)', 'token copy exception not read: ' + extra.unmodelledText);   // T82: never a silent copy without the quoted ability
      for (const k of ['triggers', 'activated', 'statics', 'replacements', 'manaAbilities']) if ((extra[k] || []).length) nd[k] = (d[k] || []).concat(extra[k].map((r, i) => Object.assign({}, r, { idx: 'ex' + k + i })));
      for (const [k, v] of extra.keywords) nd.keywords.set(k, v);
    }
  }
  if (!ex.half) d[key] = nd;
  return nd;
}
/**
 * Tokens that are copies (707.2: copiable values; 707.9b: with the exception). rd.copy.of names what is copied; the target
 * (of 'target') is chosen on the stack. `who`: whoever the effect names (target opponent, each opponent, that creature's
 * controller …). The legend rule then applies (704.5j).
 */
function tokenCopies(g, e, rd, ctx) {
  const c = rd.copy, f = Object.assign({}, e.target && e.target.object);
  let orig = null;
  if (c.of === 'target') {
    const zone = f.zone || 'battlefield';
    const pool = zone === 'graveyard' ? (g.table ? g.table.games : [g]).filter(h => f.controller !== 'you' || h === g).flatMap(h => h.you.graveyard)
      : zone === 'exile' ? g.you.exile.filter(o => !/exiled with/i.test(f.text || '') || o.exiledWith === ctx.src)
      : g.bf.concat(g.table && f.controller !== 'you' ? g.foreignBf() : []);
    const cands = pool.filter(o => F.matches(o.home || g, Object.assign({}, f, { zone: null, controller: f.controller === 'you' && (o.home || g) === g ? null : f.controller === 'you' ? 'you' : null, text: /exiled with/i.test(f.text || '') ? null : f.text }), o, ctx.src) && (zone !== 'battlefield' || (o.zone === 'battlefield' && legalTarget(g, o, ctx))) && !(f.other && o === ctx.src) && !((f.controller === 'opp' || f.controller === 'opponent') && (o.home || g) === g));   // ("target artifact an opponent controls": not your own, Schema Thief)
    const picks = chosen(g, e, ctx, () => { if (!cands.length) return []; ctx.copyTarget = true; try { return (g.pilot.chooseCreatures(g, cands, 1, 'copy', ctx) || []).filter(o => cands.includes(o)).slice(0, 1); } finally { ctx.copyTarget = false; } });   // a target: the person must pick one
    if (ctx.announcing) return false;
    orig = picks[0] || null;
  } else {
    if (ctx.announcing) return false;
    const ev = ctx.evt && ctx.evt.obj;
    orig = c.of === 'self' ? ctx.src
      : c.of === 'evt' ? (ev && ev !== ctx.src ? ev : null) || lastPick(ctx) || (ctx.last || [])[0] || ev || null
      : c.of === 'last' ? (ctx.last || []).find(o => o && (o.zone === 'exile' || o.zone === 'graveyard')) || (ctx.exiled || [])[0] || (ev && ev.zone !== 'battlefield' ? ev : null)
      : c.of === 'equipped' || c.of === 'enchanted' ? ctx.src && ctx.src.attachedTo && ctx.src.attachedTo.zone === 'battlefield' ? ctx.src.attachedTo : null
      : c.of === 'exiled_with' ? (() => { const ex = (g.table ? g.table.games : [g]).flatMap(h => h.you.exile).filter(o => o.exiledWith === ctx.src || (ctx.src && ctx.src.imprinted === o) || (ctx.src && (ctx.src.exileUntil || []).some(x => x.o === o))); return ex.length > 1 ? (g.pilot.chooseCards(g, ex, 1, 'copy') || [])[0] || ex[0] : ex[0]; })()
      : c.of === 'sacrificed' ? ctx.sacrificed || (ctx.src && ctx.src.sacrificedFor) || null
      : c.of === 'copy_of' ? ctx.copyOf || null
      : c.of === 'chosen' ? ctx.copyOrig || null
      : c.of === 'opp_choice' ? (() => {   // one creature each opponent controls, chosen now; one of them is copied (Benthic Anomaly)
        const picks = g.livingOpps().map(p => { const cs = p.game ? p.game.bf.filter(o => p.game.isCreature(o)) : []; return cs.length ? (g.pilot.chooseCreatures(g, cs, 1, 'copy', ctx) || []).filter(o => cs.includes(o))[0] || cs[0] : null; }).filter(Boolean);
        ctx.copyPool = picks;
        return picks.length ? (g.pilot.chooseCreatures(g, picks, 1, 'copy', ctx) || []).filter(o => picks.includes(o))[0] || picks[0] : null; })()
      : c.of === 'your_token' ? (() => {   // T40: one of your tokens (not one with the word c.not: "non-Saga"), chosen as it resolves
        const no = o => !!c.not && (o.def.types.has(c.not) || F.hasSub(g, o, c.not));
        const cs = g.bf.filter(o => o.isToken && !no(o));
        return cs.length > 1 ? (g.pilot.chooseCards(g, cs, 1, 'copy', 'Choose a token to copy') || []).filter(o => cs.includes(o))[0] || cs[0] : cs[0] || null; })()
      : c.of === 'those' ? ctx.copyOrig || (ctx.picked && (ctx.picked.get(e) || [])[0]) || null : null;
  }
  if (!orig) { g.note('    nothing to copy'); return false; }
  const base = orig.zone === 'battlefield' ? copiableOf(orig) : copyFace(orig.frontDef || LAY.own(orig));
  const def = exceptDef(base, c.except, orig, g);
  if (c.except && c.except.sumPT && ctx.copyPool) { const cs = ctx.copyPool.map(o => (o.home || g).chars(o)); def.basePower = cs.reduce((a, x) => a + x.power, 0); def.baseToughness = cs.reduce((a, x) => a + x.toughness, 0); def.hasPT = true; def.starPT = null; }
  let n = c.of === 'those' ? Math.max(0, F.quantity(g, e.n, ctx, 1) - (ctx.copyMade || 0)) : F.quantity(g, e.n, ctx, 1);
  if (n == null || !Number.isFinite(n)) return skip(g, ctx, 'token count: ' + ((e.n && e.n.formula) || e.text || ''));
  // who creates them
  const sd = side(e, ctx, 'you');
  const makers = c.eachOpp ? [g] : sd === 'you' || (e.target && e.target.who === 'any') ? [g] : g.table ? oppsFor(g, sd).map(p => p.game).filter(h => h && !h.eliminated).concat(sd === 'all' ? [g] : []) : [];
  if (e.target && e.target.who === 'controller' && orig.home && orig.home !== g) makers.splice(0, makers.length, orig.home);
  if (rd.who === 'controller') makers.splice(0, makers.length, orig.home || g);   // "its controller creates a token that's a copy of that creature" (P25b)
  ctx.last = [];
  for (const h of makers) {
    const reps = c.eachOpp ? h.livingOpps().filter(p => !(c.notDefending && ctx.evt && ctx.evt.opp === p)) : [null];
    for (const opp of reps) {
      const k = Math.min(n * h.tokenMultFor(def), capOf(h, 'tokenCopies', 40));
      for (let i = 0; i < k; i++) {
        let pick = null;
        if (def.isAura) {
          // A token copy of an Aura is put onto the battlefield without being cast: its controller chooses what it enchants
          // as it enters (303.4f); with nothing it could enchant, it is not created.
          const en = require('./read/keyword').enchantOf(def), player = !!(en && en.player);   // (P38c: rdKw.enchant)
          const host = player ? null : h.auraHostUntargeted(Object.assign({}, orig, { def, home: h, attachedTo: null }));
          if (!player && !host) { h.note(`    the copy of ${orig.def.name} could not enchant anything: it is not created (303.4f)`); break; }
          pick = player ? {} : { auraPick: { host } };
        }
        const o = h.createToken(def, { tapped: !!rd.tapped || c.eachOpp === 'attacking' });
        if (!o) break;
        if (pick) { h._auraLand(o, pick); h.dirty(); }
        if (c.except && c.except.haste) o.sick = false;
        if (opp && h.combat && c.eachOpp === 'attacking') { o.attacking = true; h.combat.attackers.push(o); if (h.attackPlan) { h.attackPlan.set(o, opp); if (h.noteDefending) h.noteDefending(o); } }
        else if (opp) { (o.mustAttack = o.mustAttack || []).push({ who: opp, turn: h.table ? h.table.turnId() : h.turnKey }); }
        else if (rd.attacking && h.combat && o.zone === 'battlefield') attackAs(h, o, rd.attacking === 'each_opp' ? i : null, ctx);
        ctx.last.push(o);
      }
    }
  }
  ctx.copyOrig = orig; ctx.copyMade = (ctx.copyMade || 0) + ctx.last.length; ctx.copyTokens = ctx.last.slice();
  // "Sacrifice it / exile it at the beginning of the next end step / at end of combat" (a delayed trigger, 603.7)
  if (c.leave && ctx.last.length) { const gone = ctx.last.slice(); later(g, ctx, c.leave.when, () => { if (c.leave.unless === 'blessing' && g.you.blessing) return; for (const o of gone) if (o.zone === 'battlefield') { if (c.leave.act === 'sacrifice') (o.home || g).sacrifice(o); else (o.home || g).move(o, 'exile'); } }); }
  if (ctx.last.length) g.note(`    create ${ctx.last.length > 1 ? ctx.last.length + ' token copies' : 'a token copy'} of ${orig.def.name}${def !== base ? ' (with exceptions)' : ''}`);
  return ctx.last.length > 0;
}
/** The object the ability chose for its previous effect ("Choose target creature you control. Create a token that's a copy of that creature"). */
function lastPick(ctx) { if (!ctx.picked) return null; let last = null; for (const v of ctx.picked.values()) if (Array.isArray(v) && v.length && v[0] && !v[0].kind && v[0].zone) last = v[0]; return last; }
/** copy_permanent / clone (707): reads e.rd only (read/copy_permanent.js). */
function copyPermanent(g, e, ctx) {
  const rd = require('./read/copy_permanent').of(e, (ctx.rec && ctx.rec.a) || (ctx.triggerRec && ctx.triggerRec.a) || null, ctx.src && ctx.src.def) || {};
  if (rd.unread) return ctx.announcing ? false : skip(g, ctx, e.op + ' not read: ' + String(rd.unread).slice(0, 100));
  if (rd.form === 'enter') return false;                                   // a replacement: Game#_entered makes it a copy as it enters
  if (rd.form === 'populate') { if (ctx.announcing) return false; let did = false; const times = rd.n === 'x' ? F.quantity(g, { kind: 'x' }, ctx, 0) : rd.n; for (let i = 0; i < times; i++) did = populate(g, ctx) || did; return did; }
  if (rd.form === 'each') {
    // "For each artifact you control, create a token that's a copy of it" (Saheeli, the Gifted): each one copied once (707.2)
    if (ctx.announcing) return false;
    const k = rd.each.type.replace(/s$/, '');
    // T38: "… target player controls" (Clone Legion): that player's (chosen as it went on the stack; ctx.tpNow)
    const tpH = rd.each.tp ? (ctx.tpNow ? (ctx.tpNow.self ? g : ctx.tpNow.opp && !ctx.tpNow.opp.dead && ctx.tpNow.opp.game) : null) : null;
    if (rd.each.tp && !tpH) return ctx.tpNow ? false : skip(g, ctx, 'copy_permanent: no player chosen for "' + (e.text || '') + '"');
    const seats = tpH ? [tpH] : rd.each.all && g.table ? g.table.games.filter(h => !h.eliminated) : [g];
    const fits = (h, o) => !o.phasedOut && (!rd.each.token || o.isToken) && (k === 'permanent' || (k === 'creature' ? h.isCreature(o) : o.def.types.has(k) || F.hasSub(h, o, k))) && !(rd.each.non && (o.def.types.has(rd.each.non) || F.hasSub(h, o, rd.each.non)));
    // every copy is made from the permanents there as it resolves (the new tokens are not copied again)
    const srcs = seats.flatMap(h => h.bf.filter(o => (o.home || h) === h && fits(h, o)).map(o => ({ h: rd.each.byController ? h : g, o })));
    const made = [];
    for (const { h, o } of srcs.slice(0, capOf(g, 'tokenCopies', 40))) { const d = copiableOf(o); for (let i = 0; i < h.tokenMultFor(d); i++) { const tk = h.createToken(d, {}); if (tk) { if (rd.haste) h.addMod(tk, { kw: 'haste', until: 'eot' }); made.push(tk); } } }
    if (made.length && rd.leave) later(g, ctx, rd.leave.when, () => { for (const tk of made) if (tk.zone === 'battlefield') (tk.home || g).move(tk, 'exile'); });
    if (made.length) g.note(`    ${made.length} token copies of ${tpH && tpH !== g ? tpH.name + "'s" : 'your'} ${k}s`);
    ctx.last = made; ctx.copyTokens = made.slice();
    return made.length > 0;
  }
  if (rd.form === 'one_of_them') {
    // "Whenever one or more other creatures you control enter, if they …, create a token that's a copy of one of them"
    // (Twilight Diviner): one of those that entered together with the trigger's creature and meet its head and condition
    if (ctx.announcing) return false;
    const eo = ctx.evt && ctx.evt.obj; if (!eo || eo.zone !== 'battlefield') return false;
    const rec = ctx.triggerRec || ctx.rec, tr = rec && rec.a && rec.a.trigger, h = eo.home || g;
    const them = h.bf.filter(o => o === eo || (o.entryBatch === eo.entryBatch && o.zone === 'battlefield' && o !== ctx.src
      && (!tr || !tr.subject || F.matches(h, tr.subject, o, ctx.src)) && (!tr || !tr.condition || F.condition(h, tr.condition, Object.assign({}, ctx, { evt: Object.assign({}, ctx.evt, { obj: o, from: o.enteredFrom }) })) === true)));
    const pick = them.length > 1 ? ((g.pilot.chooseCreatures(g, them, 1, 'copy', ctx) || []).find(o => them.includes(o)) || them[0]) : them[0];
    if (!pick) return false;
    ctx.copyOrig = pick;
    return tokenCopies(g, e, { copy: { of: 'chosen', except: null }, tapped: false, attacking: null }, ctx);
  }
  if (rd.form === 'token' && rd.choose) {
    // "Choose an artifact or creature you control. Create a token that's a copy of it": chosen as it resolves (not a target)
    if (ctx.announcing) return false;
    const cands = g.bf.filter(o => !o.phasedOut && rd.choose.types.some(t => t === 'creature' ? g.isCreature(o) : o.def.types.has(t)));
    const pick = cands.length ? ((g.pilot.chooseCreatures(g, cands, 1, 'copy', Object.assign({}, ctx, { copyTarget: true })) || []).find(o => cands.includes(o)) || cands[0]) : null;
    if (!pick) return false;
    ctx.copyOrig = pick; return tokenCopies(g, e, rd, ctx);
  }
  if (rd.form === 'token' && rd.exiledThisWay) {
    if (ctx.announcing) return false;
    const pool = [...new Set([].concat(ctx.exiled || [], ctx.last || []))].filter(o => o && o.zone === 'exile' && o.def && o.def.isCreature);
    if (!pool.length) return false;
    const pick = (g.pilot.chooseCards(g, pool, 1, 'copy') || []).find(o => pool.includes(o)) || pool[0];
    ctx.copyOrig = pick; return tokenCopies(g, e, rd, ctx);
  }
  if (rd.form === 'token' && rd.multi) {
    // "Choose up to two target creatures you don't control. For each of those creatures, create a token that's a copy" (Hate Mirage)
    const f = (e.target && e.target.object) || {};
    // T38: "For each of X target permanents" (Doppelgang, read/copy_permanent.js multi 'x', exact): exactly X targets (601.2c)
    const nT = rd.multi === 'x' ? Math.max(0, F.quantity(g, { kind: 'x' }, ctx, 0) || 0) : rd.multi === 'strive' ? Math.max(1, (ctx.src && ctx.src.striveTargets) || 1) : rd.multi;
    const picks = chosen(g, e, ctx, () => { const cands = g.bf.concat(g.foreignBf()).filter(o => (f.controller !== 'opp' || g.isForeign(o)) && (f.controller !== 'you' || !g.isForeign(o)) && F.matches(o.home || g, Object.assign({}, f, { controller: null }), o, ctx.src) && legalTarget(g, o, ctx)); ctx.copyTarget = true; try { const p = (g.pilot.chooseCreatures(g, cands, nT, 'copy', ctx) || []).filter(o => cands.includes(o)).slice(0, nT); if (rd.exact) for (const o of cands) { if (p.length >= nT) break; if (!p.includes(o)) p.push(o); } return p; } finally { ctx.copyTarget = false; } });
    if (ctx.announcing || !picks.length) return false;
    const made = [];
    for (const o of picks) { ctx.copyOrig = o; ctx.copyMade = 0; tokenCopies(g, e, Object.assign({}, rd, { copy: Object.assign({}, rd.copy, { of: 'chosen' }) }), ctx); made.push(...(ctx.last || [])); }
    ctx.last = made; ctx.copyTokens = made.slice();
    return made.length > 0;
  }
  if (rd.form === 'token' && rd.rollTarget) { if (ctx.announcing) return false; ctx.copyOrig = ctx.rollTarget || lastPick(ctx);
    // roll_die does not announce its "choose target creature you control" (not in ANNOUNCE_OPS): chosen here, once, as it resolves (QUEUE: P25b note)
    if (!ctx.copyOrig && ctx.rollTarget !== null) { const a = (ctx.rec && ctx.rec.a) || (ctx.triggerRec && ctx.triggerRec.a), die = a && (a.effects || []).find(x => x && x.op === 'roll_die' && x.target && x.target.object); const f = die ? die.target.object : { types: ['creature'], controller: 'you' }; const cands = g.bf.filter(o => g.isCreature(o) && F.matches(g, f, o, ctx.src) && legalTarget(g, o, ctx)); ctx.copyOrig = cands.length ? ((g.pilot.chooseCreatures(g, cands, 1, 'copy', Object.assign({}, ctx, { copyTarget: true })) || []).find(o => cands.includes(o)) || cands[0]) : null; }
    ctx.rollTarget = ctx.copyOrig;
    return ctx.copyOrig ? tokenCopies(g, e, rd, ctx) : false; }   // Delina: the roll's target
  if (rd.form === 'token') return tokenCopies(g, e, rd, ctx);
  if (rd.form === 'again') {
    // Delina: "15—20 | Create one of those tokens. You may roll again." — the other result's copy once more, then maybe roll again
    if (ctx.announcing) return false;
    const a = (ctx.rec && ctx.rec.a) || (ctx.triggerRec && ctx.triggerRec.a);
    const die = a && (a.effects || []).find(x => x && x.modes && (x.modes.options || []).some(o => [].concat(o).includes(e)));
    const opts = die ? die.modes.options.map(o => [].concat(o)) : [];
    const other = opts.find(o => !o.includes(e));
    const low = other && /^(\d+)—(\d+)/.exec(other[0].text || ''), high = /^(\d+)—(\d+)/.exec(e.text || '');
    if (!other || !low || !high) return skip(g, ctx, 'roll again: the other result is not on record');
    let did = run(g, other, ctx) || false;
    for (let k = 0; k < 20; k++) {
      if (!(g.pilot.chooseMay ? g.pilot.chooseMay(g, ctx, 'you may roll again') : true)) break;
      const r = rollDiceN(g, 1, 20, ctx)[0];
      g.note(`    rolls again: ${r}`);
      did = run(g, other, ctx) || did;
      if (r < +high[1]) break;
    }
    return did;
  }
  if (rd.form === 'pick') {
    // T11: "Choose target creature you control." (Nanogene Conversion): only the target, which the next effect copies
    const f = (e.target && e.target.object) || {};
    const picks = chosen(g, e, ctx, () => { const cands = g.bf.concat(g.foreignBf()).filter(o => !o.phasedOut && (f.controller !== 'you' || !g.isForeign(o)) && (f.controller !== 'opp' || g.isForeign(o)) && F.matches(o.home || g, Object.assign({}, f, { controller: null }), o, ctx.src) && legalTarget(g, o, ctx)); return cands.length ? (g.pilot.chooseCreatures(g, cands, 1, 'copy', ctx) || []).filter(o => cands.includes(o)).slice(0, 1) : []; });
    if (ctx.announcing) return false;
    ctx.copyPick = picks[0] || null;
    if (rd.forToken) ctx.copyOrig = picks[0] || null;   // T82: the create_token after it copies 'chosen' (Echoing Assault)
    return !!picks[0];
  }
  if (rd.form === 'each_become') {
    // T11: "Each other creature [you control] becomes a copy of that creature until end of turn[, except it isn't legendary]"
    // (Nanogene Conversion, Naga Fleshcrafter: the creature the effect before chose) / "you may choose a token you control. If
    // you do, each other token you control becomes a copy of that token" (Brudiclad: chosen as it resolves, 707.2 for good)
    if (ctx.announcing) return false;
    let orig = null;
    if (rd.choose) {
      const cands = g.bf.filter(o => !o.phasedOut && o.isToken && !g.isForeign(o));
      if (!cands.length) return false;
      if (rd.may && ctx.mayYesFor !== e && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, 'you may choose a token you control: each other token you control becomes a copy of it')) return false;
      orig = (g.pilot.chooseCreatures(g, cands, 1, 'copy', ctx) || []).find(o => cands.includes(o)) || cands[0];
    } else orig = ctx.copyPick && ctx.copyPick.zone === 'battlefield' ? ctx.copyPick : (() => { const p = lastPick(ctx); return p && p.zone === 'battlefield' && legalTarget(g, p, ctx) ? p : null; })();
    if (!orig) return false;
    const seats = rd.scope.you ? [g] : (g.table ? g.table.games.filter(h => !h.eliminated) : [g]);
    const them = seats.flatMap(h => h.bf.filter(o => o !== orig && !o.phasedOut && (o.home || h) === h && (rd.scope.token ? o.isToken : h.isCreature(o))));
    for (const o of them) becomeCopy(g, o, orig, rd, ctx);
    if (them.length) g.note(`    ${them.length} ${rd.scope.token ? 'tokens' : 'creatures'} become copies of ${orig.def.name}${rd.until === 'eot' ? ' until end of turn' : ''}`);
    return them.length > 0;
  }
  if (rd.form === 'become_target') {
    // T178 (Saheeli, Sublime Artificer): both targets chosen on the stack; the first becomes a copy of the second (707.2, its
    // exception 707.9b) until end of turn. Either target illegal as it resolves: no copy (608.2b).
    const fits = (o, w) => !o.phasedOut && (!w.you || !g.isForeign(o)) && w.types.some(t => t === 'permanent' || (t === 'creature' ? (o.home || g).isCreature(o) : o.def.types.has(t))) && legalTarget(g, o, ctx);
    const pool = () => g.bf.concat(g.foreignBf());
    const picks = chosen(g, e, ctx, () => {
      const ca = pool().filter(o => fits(o, rd.first)); if (!ca.length) return [];
      let a;
      if (g.isHuman) a = (g.pilot.chooseCreatures(g, ca, 1, 'copy_into', ctx) || []).find(o => ca.includes(o));
      else { const cb0 = pool().filter(o => fits(o, rd.second)); const best = (g.pilot.chooseCreatures(g, cb0, 1, 'copy', Object.assign({}, ctx, { copyTarget: true })) || [])[0]; a = ca.filter(o => o !== best).sort((x, y) => (x.isToken ? 0 : 1) - (y.isToken ? 0 : 1) || (x.def.mv || 0) - (y.def.mv || 0))[0]; }
      if (!a) return [];
      const cb = pool().filter(o => o !== a && fits(o, rd.second)); if (!cb.length) return [];
      ctx.copyTarget = true; let b; try { b = (g.pilot.chooseCreatures(g, cb, 1, 'copy', ctx) || []).find(o => cb.includes(o)); } finally { ctx.copyTarget = false; }
      return b ? [a, b] : [];
    });
    if (ctx.announcing) return false;
    const all = (ctx.picked && ctx.picked.get(e)) || picks;
    if (all.length !== 2 || !picks.includes(all[0]) || !picks.includes(all[1]) || all[0].zone !== 'battlefield' || all[1].zone !== 'battlefield') return false;
    const [self, orig] = all;
    becomeCopy(g, self, orig, rd, ctx);
    g.note(`    ${(self.frontDef || self.def).name} becomes a copy of ${orig.def.name}${rd.until === 'eot' ? ' until end of turn' : ''}`);
    return true;
  }
  if (rd.form === 'next_enter') {
    // T178 (Mystic Reflection): the target chosen on the stack; as it resolves, the next entering event this turn of rd.types is
    // replaced (Game#_entered). Its copiable values are taken as they enter, or as it last existed if it has left (608.2h).
    const f = (e.target && e.target.object) || {};
    const picks = chosen(g, e, ctx, () => { const cands = g.bf.concat(g.foreignBf()).filter(o => !o.phasedOut && (o.home || g).isCreature(o) && F.matches(o.home || g, Object.assign({}, f, { other: false, controller: null }), o, ctx.src) && legalTarget(g, o, ctx)); if (!cands.length) return []; ctx.copyTarget = true; try { return (g.pilot.chooseCreatures(g, cands, 1, 'copy', ctx) || []).filter(o => cands.includes(o)).slice(0, 1); } finally { ctx.copyTarget = false; } });
    if (ctx.announcing) return false;
    const orig = picks[0];
    if (!orig || orig.zone !== 'battlefield' || !g.table) return false;
    g.table.nextEnterCopy = { tid: g.table.turnId(), orig, base: copiableOf(orig), types: rd.types, batch: null, by: g };
    g.note(`    the next ${rd.types.join(' or ')} to enter this turn will be copies of ${orig.def.name}`);
    return true;
  }
  if (rd.form === 'become') {
    // "This creature becomes a copy of [another] target creature [until end of turn][, except its name is ~ and it has this
    // ability]" (707.2 on itself; 707.9b: the exception is part of it). Its own card comes back when the copy ends (cleanup).
    const f = (e.target && e.target.object) || {}, self = ctx.src;
    // (T11: rd.gy: a card in your graveyard of rd.gyTypes, rd.mvX: with mana value X; rd.of 'evt': the trigger's object, no
    // target; rd.except: 707.9b exceptions as create_token's copy reads them)
    const xNow = () => Math.max(0, ctx.x != null ? ctx.x : 0);
    const gyFits = o => rd.gyTypes.some(t => t === 'permanent' ? o.def.isPermanent : t === 'creature' ? !!o.def.isCreature : o.def.types.has(t)) && (!rd.mvX || (o.def.mv || 0) === xNow());
    const picks = rd.of === 'evt' ? [ctx.evt && ctx.evt.obj].filter(Boolean) : chosen(g, e, ctx, () => { const cands = rd.gy ? g.you.graveyard.filter(o => gyFits(o)) : g.bf.concat(g.foreignBf()).filter(o => o !== self && !o.phasedOut && (f.controller !== 'you' || !g.isForeign(o)) && (f.controller !== 'opp' || g.isForeign(o)) && F.matches(o.home || g, Object.assign({}, f, { other: false, controller: null }), o, self) && (!rd.mvX || (o.def.mv || 0) === xNow()) && legalTarget(g, o, ctx)); if (!cands.length) return []; ctx.copyTarget = !rd.may; try { return ((rd.gy ? (g.pilot.chooseGraveyardTargets ? g.pilot.chooseGraveyardTargets(g, cands, 1, ctx.src) : g.pilot.chooseCards(g, cands, 1, 'copy', ctx)) : g.pilot.chooseCreatures(g, cands, 1, 'copy', ctx)) || []).filter(o => cands.includes(o)).slice(0, 1); } finally { ctx.copyTarget = false; } });
    if (ctx.announcing) return false;
    const orig = picks[0];
    if (!orig || !self || self.zone !== 'battlefield' || orig === self) return false;
    if (rd.gy && (orig.zone !== 'graveyard' || !gyFits(orig))) return false;
    if (rd.mvX && !rd.gy && (orig.def.mv || 0) !== xNow()) return false;
    if (rd.may && ctx.mayYesFor !== e && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, 'you may have ' + self.def.name + ' become a copy of ' + orig.def.name)) return false;
    const own = self.frontDef && self.cloneOf ? self.frontDef : LAY.own(self), h = self.home || g;
    const base = rd.except ? exceptDef(copiableOf(orig), rd.except, orig, g) : copiableOf(orig);
    let nd = Object.create(base);
    if (rd.keepName) nd.name = own.name;
    if (rd.thisAbility) { const rec = ctx.rec || ctx.triggerRec || (ctx.activated ? (own.activated || []).find(r => r && r.a && r.a.text === ctx.abilityText) : null); const kind = (rec && rec.a && rec.a.kind === 'activated') || (ctx.activated && !ctx.rec && !ctx.triggerRec) ? 'activated' : 'triggers'; if (rec) nd[kind] = (base[kind] || []).concat([rec]); else return skip(g, ctx, 'becomes a copy: "this ability" not found on ' + own.name); }
    LAY.lift(h, self);
    if (!(self.frontDef && self.cloneOf)) self.frontDef = own;
    self.def = nd; self.cloneOf = base; self.cloneUntil = rd.until === 'eot' ? true : null;
    h.dirty(); LAY.sync(h);
    g.note(`    ${own.name} becomes a copy of ${orig.def.name}${rd.until === 'eot' ? ' until end of turn' : ''}`);
    return true;
  }
  return ctx.announcing ? false : skip(g, ctx, e.op + ' not read');
}
/** T11: permanent `self` becomes a copy of `orig` (707.2; rd.except 707.9b; rd.until 'eot': its own card back at cleanup). */
function becomeCopy(g, self, orig, rd, ctx) {
  const h = self.home || g;
  const own = self.frontDef && self.cloneOf ? self.frontDef : LAY.own(self);
  const base = rd.except ? exceptDef(copiableOf(orig), rd.except, orig, g) : copiableOf(orig);
  LAY.lift(h, self);
  if (!(self.frontDef && self.cloneOf)) self.frontDef = own;
  self.def = Object.create(base); self.cloneOf = base; self.cloneUntil = rd.until === 'eot' ? true : null;
  h.dirty(); LAY.sync(h);
}
function populate(g, ctx) {
  if (ctx.announcing) return false;
  const cands = g.bf.filter(o => o.isToken && o.zone === 'battlefield' && !o.phasedOut && g.isCreature(o) && !g.isForeign(o));
  if (!cands.length) { g.note('    populate: no creature token to copy'); return false; }
  const pick = cands.length === 1 && !g.isHuman ? cands[0] : ((g.pilot.chooseCreatures(g, cands, 1, 'populate', ctx) || []).find(o => cands.includes(o)) || cands[0]);
  const d = copiableOf(pick);
  ctx.last = [];
  for (let i = 0; i < Math.min(g.tokenMultFor(d), capOf(g, 'tokenCopies', 40)); i++) { const t = g.createToken(d, {}); if (!t) break; ctx.last.push(t); }
  if (ctx.last.length) g.note(`    populate: a token copy of ${pick.def.name}`);
  return ctx.last.length > 0;
}
// ── graveyard returns (P19): every wording was read by read/reanimate.js (e.rd); these read fields only ──
const RR = require('./read/reanimate');
function rdGy(e, ctx) { return e.rd && e.rd.gy && e.rd.form ? e.rd : RR.readIn(e, (ctx.rec && ctx.rec.a) || (ctx.triggerRec && ctx.triggerRec.a) || null, ctx.src && ctx.src.def); }
/** The seat whose graveyard (or exile) holds `o` now, or null. */
function holderOf(g, o, zone) {
  const z = zone || 'graveyard';
  if (g.you[z].includes(o)) return g;
  return g.table ? g.table.games.find(h => !h.eliminated && h.you[z].includes(o)) || null : null;
}
/** Puts card `o` (in `owner`'s graveyard or exile) where rd says: the battlefield under rd.control's player (110.2; another
 *  player's card comes onto your battlefield through Game#borrow), or its owner's hand / library (400.3). Returns the object on
 *  the battlefield / in the zone, or null. */
/** putBack0, with "… transformed" (rd.transformed, 712.14a): a double-faced card comes onto the battlefield with its back face up. */
function putBack(g, o, owner, rd, ctx, extra) {
  let turned = false;
  if (rd.to === 'battlefield' && rd.transformed && o.zone !== 'battlefield' && !o.frontDef && o.def.backDef && o.def.layout === 'transform') { o.frontDef = o.def; o.def = o.def.backDef; turned = true; }
  const p = putBack0(g, o, owner, rd, ctx, extra);
  if (turned && !p && o.frontDef && o.zone !== 'battlefield') { o.def = o.frontDef; o.frontDef = null; }
  return p;
}
function putBack0(g, o, owner, rd, ctx, extra) {
  const to = rd.to;
  if (to !== 'battlefield') {
    owner.move(o, to === 'hand' ? 'hand' : 'library', to === 'bottom' ? { bottom: true } : undefined);
    if (to === 'shuffle' && o.zone === 'library') owner.shuffle(owner.you.library);
    return o.zone === (to === 'hand' ? 'hand' : 'library') ? o : null;
  }
  const opts = Object.assign({}, extra || {});
  if (rd.tapped) opts.tapped = true;
  if (rd.creatureCounters && o.def.isCreature) opts.putCounters = Object.assign({}, opts.putCounters || {}, rd.creatureCounters);   // T5 (Teferi's Time Twist)
  const ctl = owner !== g && rd.control !== 'owner' ? g : owner;
  // Grafdigger's Cage / Soulless Jailer (def.gyEnterLock): a card in a graveyard of the type it names can't enter the battlefield
  if (o.zone === 'graveyard') {
    const lock = g.bf.concat(g.foreignBf()).find(x => x.def.gyEnterLock && (x.def.gyEnterLock === 'permanent' ? o.def.isPermanent : x.def.gyEnterLock === 'creature' ? !!o.def.isCreature : o.def.types.has(x.def.gyEnterLock)));
    if (lock) { g.note(`    ${o.def.name} can't enter the battlefield from a graveyard (${lock.def.name})`); return null; }
  }
  // An Aura put onto the battlefield without being cast: its controller chooses what it enchants as it enters; with nothing it
  // could enchant, it stays where it is (303.4f).
  let pick = null;
  // "…attached to enchanted creature" (Mantle of the Ancients, rd.attachHost): the creature the source Aura is on
  // T29: "… then return up to two target Aura and/or Equipment cards from your graveyard to the battlefield attached to that
  // creature" (Unfinished Business): the creature the ability returned before (ctx.returnedCreature); an Aura that could not
  // enchant it stays in the graveyard (303.4f)
  // T151: with no creature returned before it, "that creature" of a trigger is the trigger's own creature ("When a creature with
  // mana value 6 or greater enters, you may return this card from your graveyard to the battlefield attached to that creature":
  // Dragon Breath, Smoke Shroud)
  const evtCr = !ctx.returnedCreature && ctx.trigger && ctx.evt && ctx.evt.obj && ctx.evt.obj !== o && ctx.evt.obj.zone === 'battlefield' && (ctx.evt.obj.home || g).isCreature(ctx.evt.obj) ? ctx.evt.obj : null;
  const thatHost = rd.attachedTo === 'that creature' ? (ctx.returnedCreature && ctx.returnedCreature.zone === 'battlefield' ? ctx.returnedCreature : evtCr) : undefined;
  const hostOf = rd.attachHost ? (ctx.src && ctx.src.attachedTo && ctx.src.attachedTo.zone === 'battlefield' ? ctx.src.attachedTo : null) : thatHost;
  if (thatHost !== undefined && o.def.isAura && thatHost && (ctl.enchantOk(Object.assign({}, o, { home: ctl, attachedTo: null, zone: 'stack' }), thatHost, { untargeted: true }) !== true)) { g.note(`    ${o.def.name} can't enchant ${thatHost.def.name}: it stays in the graveyard (303.4f)`); return null; }
  if (thatHost === null && !o.def.isAura) { g.note(`    ${o.def.name}: the creature is gone, it is not returned attached`); }
  if (o.def.isAura && hostOf !== undefined) {
    if (!hostOf) { g.note(`    ${o.def.name} has nothing to be attached to: it stays in the graveyard (303.4f)`); return null; }
    pick = { auraPick: { host: hostOf } };
  } else if (o.def.isAura && !rd.faceDownForest) {
    if (o.def.auraNeedsHost) {
      const shadow = Object.assign({}, o, { home: ctl, attachedTo: null, zone: 'stack' });
      // (it is not cast and does not target: the controller must put it on something legal if there is anything, even its own creature)
      // (P38c: from what its enchant line allows, read/keyword.js rdKw.enchant; hexproof and shroud do not stop it)
      const host = ctl.auraHostUntargeted(shadow);
      if (!host || host === o || host.zone !== 'battlefield') { g.note(`    ${o.def.name} has nothing it could enchant: it stays in the graveyard (303.4f)`); return null; }
      pick = { auraPick: { host } };
    } else pick = {};
  }
  // Harold and Bob (rd.landAura): it enters as an Aura with no other abilities, on a land of that type its controller controls;
  // with none, it stays (303.4f)
  let landHost = null;
  if (rd.landAura) {
    const la = rd.landAura;
    landHost = ctl.bf.find(x => x.def.isLand && !x.def.isCreature && (la.type === 'land' || (x.def.subLc || []).includes(la.type)) && !ctl.bf.some(y => y.attachedTo === x && y.def.landAuraGrant)) || ctl.bf.find(x => x.def.isLand && (la.type === 'land' || (x.def.subLc || []).includes(la.type)));
    if (!landHost) { g.note(`    ${o.def.name} has no ${la.type} to enchant: it stays in the graveyard (303.4f)`); return null; }
  }
  let p = o, h = owner;
  if (ctl !== owner) { p = g.borrow(owner, o, 'quiet'); if (!p) return null; h = g; }
  if (rd.faceDownForest) h.putFaceDown(p, 'forest');
  if (landHost) {
    const d = p.def, key = '_landAura:' + rd.landAura.type;
    p.def = d[key] || (d[key] = Object.assign(Object.create(d), { types: new Set(['enchantment']), isCreature: false, isLand: false, isArtifact: false, isAura: true, auraNeedsHost: true,
      subtypes: ['Aura'], subLc: ['aura'], triggers: [], statics: [], activated: [], replacements: [], manaAbilities: [], gyAbilities: [], handAbilities: [], loyaltyAbilities: [],
      keywords: new Map(), text: '', basePower: null, baseToughness: null, intrinsicMana: [], formBase: d.formBase || d, landAuraGrant: { n: rd.landAura.n, rad: rd.landAura.rad } }));
  }
  h.move(p, 'battlefield', opts);
  if (p.zone !== 'battlefield') return null;
  if (pick) { h._auraLand(p, pick); h.dirty(); }
  if (landHost) { p.attachedTo = landHost; p.ts = require('./blank').stamp(h); h.dirty(); g.note(`    ${p.def.name} enchants ${landHost.def.name}: "{T}: Add ${rd.landAura.n} mana of any one color. You get ${rd.landAura.rad} rad counters."`); }
  else if (hostOf && p.def.subLc && p.def.subLc.includes('equipment')) { p.attachedTo = hostOf; p.ts = require('./blank').stamp(h); h.dirty(); g.note(`    attach ${p.def.name} to ${hostOf.def.name}`); }
  // "They're artifacts in addition to their other types" (The War in Heaven, rd.addType): this object, while it stays (formBase
  // is its own card again when it leaves, Game#move)
  if (rd.addType && !p.def.types.has(rd.addType)) { const d = p.def, key = '_plus:' + rd.addType; p.def = d[key] || (d[key] = Object.assign(Object.create(d), { types: new Set([...d.types, rd.addType]), formBase: d.formBase || d })); h.dirty(); }
  // "tapped and attacking" (508.4: it was never declared as an attacker)
  if (rd.attacking && h.combat) attackAs(h, p, null, ctx);
  // "If it would leave the battlefield, exile it instead of putting it anywhere else" (Game#move, as unearth's)
  if (rd.leaveExile) p.unearthed = true;
  // "That creature is a black Zombie in addition to its other colors and types" (Dread Slaver): layer 5 and 4, for as long as
  // it stays on the battlefield (this object, 400.7)
  if (rd.addColour) { const cols = (p.def.colors || []).filter(c => c !== rd.addColour).concat([rd.addColour]); h.recolor(p, cols, null, g); }
  if (rd.addSub) (p.addedSubs = p.addedSubs || []).push({ sub: rd.addSub.toLowerCase(), entry: p.bfEntries || 0 });
  if (rd.addColour || rd.addSub) h.dirty();
  // "It's an enchantment. (It's not a creature.)" (the Enduring cycle)
  if (rd.enchantment && p.def.isCreature) { p.notCreature = true; h.dirty(); g.note(`    ${p.def.name} is an enchantment now, not a creature`); }
  if (p.zone === 'battlefield' && h.isCreature(p) && !hostOf) ctx.returnedCreature = p;   // (T29: "attached to that creature" after it)
  return p;
}
/** "…with N <kind> counters on it": the put_counter op after it puts them on as it enters (614.1c), one counter event. */
function withCountersOf(g, ctx, rd) {
  // "If a creature / Hero enters this way, it enters with two additional +1/+1 counters on it" (Recommission, Heroic Return): the
  // branch after it holds one put_counter; only the ones of that kind get them (fits), and the branch's condition sees them (ctx.enteredWay)
  const br = ctx.next, bc = br && br.op === 'branch' && br.condition && br.condition.rd;
  if (bc && bc.k === 'way' && bc.v === 'entered' && (br.sub || []).length === 1 && br.sub[0].op === 'put_counter') {
    const pc = br.sub[0], prd = RD_PC.read(pc, null, ctx.src && ctx.src.def), kind = (prd && prd.kind) || pc.counter_kind || '+1/+1', n = F.quantity(g, pc.n, ctx, 1) || 1;
    return { e: pc, kind, n, map: { [kind]: n }, fits: o => RDI.fits(o, bc.kind), way: true };
  }
  const nx = ctx.next, nrd = nx && nx.op === 'put_counter' ? RD_PC.read(nx, null, ctx.src && ctx.src.def) : null;
  // the return's own words say "with N <kind> counters on it" (rd.withCounters): the put_counter op after it is that, whatever
  // that op's own (text-less) reading made of it
  // T39: "with one fewer <kind> counter on it": as many as it had as it last left the battlefield (603.10a, Game#move obj.lki),
  // minus one; none when that is not known or comes to less than one
  if (rd && rd.fewer && nrd && nrd.fewer) { const o = (ctx.evt && ctx.evt.obj) || ctx.src, had = o && o.lki && o.lki.counters ? +o.lki.counters[rd.fewer] || 0 : 0, n = Math.max(0, had - 1); return { e: nx, kind: rd.fewer, n, map: n ? { [rd.fewer]: n } : {} }; }
  if (nrd && (nrd.form === 'with_return' || (rd && rd.withCounters))) { const kind = nrd.kind || '+1/+1', n = F.quantity(g, nx.n, ctx, 1) || 1; return { e: nx, kind, n, map: rd && rd.counters && rd.counters[kind] ? rd.counters : { [kind]: n } }; }   // (the words name every kind: Gilraen's two)
  // the counters are in the return's own words, no op after it (rd.counters)
  return rd && rd.counters ? { e: null, kind: Object.keys(rd.counters)[0], n: 0, map: rd.counters } : null;
}
function gyReturn(g, e, ctx) {
  const rd = rdGy(e, ctx);

  if (!rd || rd.form === 'unread' || !rd.form) return skip(g, ctx, 'graveyard return not read: ' + String((rd && rd.unread) || e.text || '').slice(0, 100));
  if (rd.form === 'by') return false;
  const where = rd.to === 'battlefield' ? 'battlefield' : rd.to === 'hand' ? 'hand' : 'library';
  const f = Object.assign({}, e.target && e.target.object, { zone: null, controller: null });
  if (rd.to === 'battlefield' && !(f.types && f.types.length) && !f.sub && rd.form === 'pick') f.types = ['permanent'];

  switch (rd.form) {
    case 'each_exiled': {
      // Living Death: each player's own cards, still in exile as the same objects, onto that player's battlefield, all at once.
      if (ctx.announcing || !ctx.exiledEach) return false;
      const back = ctx.exiledEach.map(x => ({ h: x.h, cs: x.cards.filter(y => y.c.zone === 'exile' && (y.c.moves || 0) === y.moves).map(y => y.c) }));
      ctx.exiledEach = null; ctx.last = [];
      for (const { h, cs } of back) for (const c of cs) { h.move(c, 'battlefield'); if (c.zone === 'battlefield') { ctx.last.push(c); g.note(`    ${c.def.name} → ${h.name}'s battlefield`); } }
      for (const { h } of back) h.flush();
      return ctx.last.length > 0;
    }
    case 'top': {
      // "Return the top creature card of your graveyard to the battlefield" (Corpse Dance): no target; the newest creature card.
      if (ctx.announcing) return false;
      const top = g.you.graveyard.slice().reverse().find(o => o.def.isCreature);
      if (!top) return false;
      g.note(`    return ${top.def.name} (the top creature card of the graveyard) → ${where}`);
      const p = putBack(g, top, g, rd, ctx);
      ctx.last = p ? [p] : [];
      return !!p;
    }
    case 'keyword': return false;   // a keyword's reminder text: the keyword does it (Game: unearth)
    case 'opp_choose': {
      // Rejoin the Fight: starting with the next opponent in turn order, each opponent chooses a creature card in your graveyard
      // that hasn't been chosen; each card chosen this way returns under your control
      if (ctx.announcing) return false;
      const f = e.target && e.target.object, left = g.you.graveyard.filter(o => !o.isToken && (!f || F.matches(g, Object.assign({}, f, { zone: null, controller: null }), o, ctx.src)));
      const got = [];
      for (const p of g.table ? g.livingOpps() : []) {
        if (!left.length) break;
        const h = p.game, c = (h.pilot.chooseCards(h, left.slice(), 1, 'gift') || [])[0];
        const one = left.includes(c) ? c : left[0];
        left.splice(left.indexOf(one), 1); got.push(one);
        g.note(`    ${h.name} chooses ${one.def.name}`);
      }
      ctx.last = [];
      for (const o of got) { const q = putBack(g, o, g, Object.assign({}, rd, { control: 'you' }), ctx); if (q) ctx.last.push(q); }
      if (ctx.last.length) g.note(`    return ${ctx.last.map(o => o.def.name).join(', ')} → battlefield`);
      return ctx.last.length > 0;
    }
    case 'opp_own': {
      // Skullwinder: "then choose an opponent. That player returns a card from their graveyard to their hand" (chosen, not
      // targeted; that player picks the card)
      if (ctx.announcing) return false;
      const opps = g.table ? g.livingOpps() : [];   // "choose an opponent": the controller chooses (not a target, 115.1)
      const p = opps.length > 1 && g.pilot.chooseNamedOpp ? g.pilot.chooseNamedOpp(g, opps, cardName(ctx)) || opps[0] : opps[0], h = p && p.game;
      if (!h) return false;
      g.note(`    ${cardName(ctx)}: chooses ${h.name}`);
      const f = e.target && e.target.object, cands = h.you.graveyard.filter(o => !o.isToken && (!f || F.matches(h, Object.assign({}, f, { zone: null, controller: null }), o, ctx.src)));
      if (!cands.length) return false;
      const c = (h.pilot.chooseCards(h, cands, 1, 'hand') || [])[0] || cands[0];
      const q = putBack(g, c, h, Object.assign({}, rd, { control: 'owner' }), ctx);
      ctx.last = q ? [q] : [];
      if (q) g.note(`    ${h.name} returns ${c.def.name} to their hand`);
      return !!q;
    }
    case 'exiled_other': {
      // Mimic Vat: every other card exiled with this one (the one just imprinted stays) to its owner's graveyard
      if (ctx.announcing || !ctx.src) return false;
      const src = ctx.src;
      // (the card the exile before it just took is "this" one, not an other: ctx.exiled / the step before's)
      const just = new Set([].concat(ctx.exiled || [], ctx.last || [], src.imprinted || []));
      const ex = (g.table ? g.table.games : [g]).flatMap(h => h.you.exile.map(o => ({ o, h }))).filter(x => (x.o.exiledWith === src || (src.vatPast || []).includes(x.o)) && !just.has(x.o));
      for (const x of ex) x.h.move(x.o, 'graveyard');
      src.vatPast = [...just].filter(o => o && o.zone === 'exile');
      if (ex.length) g.note(`    ${ex.map(x => x.o.def.name).join(', ')} → graveyard`);
      ctx.last = ex.map(x => x.o);
      return ex.length > 0;
    }
    case 'linked': {
      // Faceless Devourer (607.2a): the card its enters ability exiled while it was there this time.
      if (ctx.announcing) return false;
      const src = ctx.src;
      if (!src) return false;
      // (the cards its own exile linked, else the cards marked as exiled with it)
      const back = src.linkedExile ? src.linkedExile.filter(x => x.entry === (src.bfEntries || 0) && x.o.zone === 'exile' && (x.o.moves || 0) === x.moves)
        : (g.table ? g.table.games : [g]).flatMap(h => h.you.exile.filter(o => o.exiledWith === src).map(o => ({ o, h })));
      src.linkedExile = null;
      const dest = rd.to === 'hand' ? 'hand' : 'battlefield';
      for (const x of back) { x.h.move(x.o, dest); g.note(`    ${x.o.def.name} returns to ${x.h.name}'s ${dest}`); }
      ctx.last = back.map(x => x.o);
      return back.length > 0;
    }
    case 'ghostform': {
      // Kaya's Ghostform: the card the event put into exile, if it is still there (400.7), onto your battlefield.
      if (ctx.announcing || !ctx.evt || !ctx.evt.obj || ctx.evt.event === 'etb') return false;
      const it = ctx.evt.obj;
      if (it.isToken || it.zone !== 'exile') return false;
      const owner = holderOf(g, it, 'exile');
      if (!owner) return false;
      const p = putBack(g, it, owner, rd, ctx);
      if (!p) return false;
      ctx.last = [p]; g.note(`    return ${it.def.name} → battlefield under ${g.name}'s control`);
      return true;
    }
    case 'hand_gy_attach': {
      // T20 (Danitha, Benalia's Hope): an Aura or Equipment card from your hand or graveyard onto the battlefield attached to the source
      if (ctx.announcing) return false;
      const src = ctx.src, cands = g.you.hand.concat(g.you.graveyard).filter(o => rd.subs.some(s => (o.def.subLc || []).includes(s)) && (!o.def.isAura || (src && src.zone === 'battlefield')));
      if (!cands.length) return false;
      if (rd.may && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, rd.words || 'put an Aura or Equipment card onto the battlefield')) return false;
      const o = ((g.pilot.chooseCards(g, cands, 1, 'battlefield') || []).filter(x => cands.includes(x)))[0];
      if (!o) return false;
      g.move(o, 'battlefield');
      if (o.zone !== 'battlefield') return false;
      if (o.def.isAura) { g._auraLand(o, { auraPick: { host: src } }); g.dirty(); }
      g.note(`    put ${o.def.name} onto the battlefield${o.def.isAura ? ' attached to ' + src.def.name : ''}`);
      ctx.last = [o]; return true;
    }
    case 'blink': {
      // The second half of a blink: the cards the exile before it took, still in exile. "Under your control" never puts an
      // opponent's card onto your battlefield here (rd.mine: only your own come back).
      if (ctx.announcing) return false;
      const hid = !(ctx.exiled && ctx.exiled.length) && rd.obj === 'exiled' && ctx.src && ctx.src.def.keywords.has('hideaway') ? (ctx.src.hiddenAll || (ctx.src.hidden ? [ctx.src.hidden] : [])) : null;   // K8: a hideaway card's other ability (Watcher for Tomorrow "put the exiled card into its owner's hand"): the card it hid
      const back = (hid || ctx.exiled || []).filter(o => o.zone === 'exile' && (!o.home || o.home === g || !rd.mine));
      if (!back.length) { ctx.blinked = []; return false; }
      const withK = withCountersOf(g, ctx, rd);
      const ret = () => {
        for (const o of back) if (o.zone === 'exile') {
          const owner = holderOf(g, o, 'exile') || o.home || g;
          putBack(owner, o, owner, Object.assign({}, rd, { control: 'owner' }), ctx, withK && (!withK.fits || withK.fits(it)) ? { putCounters: withK.map } : undefined);
        }
        if (g.table) g.table.crossDirty = true;
      };
      if (rd.delay) later(g, ctx, rd.delay, ret); else ret();   // 'end' / 'yourUpkeep' / 'upkeep'
      if (withK && withK.e && !rd.delay) { ctx.enteredWith = { e: withK.e, objs: back.filter(o => o.zone === 'battlefield'), kind: withK.kind }; if (withK.way) ctx.enteredWay = ctx.enteredWith.objs; }
      ctx.last = back; ctx.exiled = null;
      ctx.blinked = rd.delay ? null : back.filter(o => o.zone === 'battlefield');
      return true;
    }
    case 'shuffle_gy': {
      // "Target player shuffles their graveyard into their library" (Elixir, Primal Command)
      if (ctx.announcing) return false;
      const who = rd.who === 'each_player' ? [g].concat(g.table ? g.livingOpps().map(p => p.game) : []) : rd.who === 'target_player' && e.target && e.target.who === 'target_opponent' ? [(g.targetOpp() || {}).game].filter(Boolean) : [g];
      let n = 0;
      for (const h of who) { const cs = h.you.graveyard.slice(); for (const o of cs) h.move(o, 'library'); h.shuffle(h.you.library); n += cs.length; if (cs.length) g.note(`    ${h.name} shuffles ${cs.length} card${cs.length > 1 ? 's' : ''} from the graveyard into the library`); }
      return n > 0;
    }
    case 'god': {
      // The Ixalan Gods' own dies trigger: the card that died, its back face up, tapped, under its owner's control (712.14)
      if (ctx.announcing) return false;
      const ev = ctx.evt && ctx.evt.obj, oc = ev && ev.zone === 'gone' && ev.ownerCard;
      const card = oc ? oc.card : ctx.src, h = oc ? oc.h : g;
      const nx = ctx.next && ctx.next.op === 'transform_flip' ? ctx.next : null;
      if (nx) ctx.skipNext = true;
      if (!card || card.zone !== 'graveyard' || !(card.frontDef || card.def).backDef) return false;   // it left the graveyard (400.7)
      if (card.frontDef) { card.def = card.frontDef; card.frontDef = null; }
      card.frontDef = card.def; card.def = card.def.backDef;
      h.move(card, 'battlefield', { tapped: true });
      if (card.zone !== 'battlefield') { card.def = card.frontDef; card.frontDef = null; return false; }
      if (nx) COV.paid(nx, g);     // (the transform is done: it entered back face up)
      ctx.last = [card];
      h.note(`    ${card.frontDef.name} returns to the battlefield tapped and transformed: ${card.def.name}`); h.audit(card);
      return true;
    }
    case 'self': {
      // "Return this card from your graveyard …": only while it is in a graveyard
      if (ctx.announcing) return false;
      const o = ctx.src;
      if (!o || o.zone !== (rd.selfZone || 'graveyard')) return false;
      const owner = holderOf(g, o) || g;
      let flip = false;
      const nx = ctx.next;
      if (rd.to === 'battlefield' && rd.transformed && (o.frontDef || o.def).backDef && (!nx || nx.op === 'transform_flip')) {
        if (o.frontDef) { o.def = o.frontDef; o.frontDef = null; }
        o.frontDef = o.def; o.def = o.def.backDef; flip = true;
        if (nx) ctx.skipNext = true;
      }
      const withK = rd.to === 'battlefield' ? withCountersOf(g, ctx, rd) : null;
      const p = putBack(g, o, owner, Object.assign({}, rd, { control: rd.control || 'owner' }), ctx, withK && (!withK.fits || withK.fits(o)) ? { putCounters: withK.map } : undefined);
      if (flip && !p && o.frontDef) { o.def = o.frontDef; o.frontDef = null; }
      if (p && flip && nx) COV.paid(nx, g);
      if (!p) return false;
      if (withK && withK.e) { ctx.enteredWith = { e: withK.e, objs: [p], kind: withK.kind }; if (withK.way) ctx.enteredWay = ctx.enteredWith.objs; }
      ctx.last = [p];
      g.note(`    return ${flip ? o.frontDef.name + ' transformed (' + o.def.name + ')' : o.def.name} → ${where}${rd.tapped ? ' tapped' : ''}${rd.attacking ? ' and attacking' : ''}`);
      return true;
    }
    case 'chosen': case 'evt': {
      // "Return it / that card …": the card an earlier "choose target … card" chose (ctx.chosen), else the event's card (a dies
      // trigger's creature), else the cards the step before it found (milled / exiled this way), if still in the graveyard.
      if (ctx.announcing) return false;
      const lp = lastPick(ctx);
      let its = ctx.chosen ? [ctx.chosen] : ctx.evt && ctx.evt.obj && ctx.evt.obj.zone !== 'gone' ? [ctx.evt.obj] : ctx.evt && ctx.evt.obj && ctx.evt.obj.ownerCard ? [ctx.evt.obj.ownerCard.card] : rd.form === 'chosen' ? [] : lp && lp.zone === 'graveyard' ? [lp] : [].concat(ctx.milled || ctx.last || []);
      its = its.filter(o => o && o.zone === 'graveyard' && !o.isToken);
      // P27: the card that died is found only while it is the same object (400.7): it may have left the graveyard and come back
      its = its.filter(o => !(ctx.evt && o === ctx.evt.obj && ctx.evt.objMoves != null && o.moves !== ctx.evt.objMoves));
      if (!its.length) return false;
      const withK = rd.to === 'battlefield' ? withCountersOf(g, ctx, rd) : null;
      ctx.last = [];
      for (const it of its) {
        const owner = holderOf(g, it);
        if (!owner) continue;
        // with no controller named, a card put onto the battlefield from another player's graveyard is under the control of the
        // player who put it there (110.2) — the card data says "under its owner's control" where the card does
        if (owner !== g && rd.to === 'battlefield' && !rd.control && rd.noWords) { skip(g, ctx, "another player's card from their graveyard: under whose control is not in the card data"); continue; }
        const p = putBack(g, it, owner, Object.assign({}, rd, { control: rd.control || (owner === g ? 'owner' : 'you') }), ctx, withK && (!withK.fits || withK.fits(o)) ? { putCounters: withK.map } : undefined);
        if (!p) continue;
        ctx.last.push(p);
        g.note(`    return ${owner !== g ? owner.name + "'s " : ''}${it.def.name} → ${where}${rd.to === 'battlefield' && owner !== g && rd.control !== 'owner' ? ' under ' + g.name + "'s control" : ''}`);
      }
      if (withK && withK.e && ctx.last.length) { ctx.enteredWith = { e: withK.e, objs: ctx.last.slice(), kind: withK.kind }; if (withK.way) ctx.enteredWay = ctx.enteredWith.objs; }
      // "…, then return this card to the battlefield transformed under your control" (Journey to Eternity, rd.thenSelfTransformed)
      if (rd.thenSelfTransformed && ctx.src && ctx.src.zone === 'graveyard' && (ctx.src.frontDef || ctx.src.def).backDef) {
        const card = ctx.src, h = holderOf(g, card) || g;
        if (card.frontDef) { card.def = card.frontDef; card.frontDef = null; }
        card.frontDef = card.def; card.def = card.def.backDef;
        const q = h === g ? (h.move(card, 'battlefield'), card) : (() => { const b = g.borrow(h, card, 'quiet'); if (b) g.move(b, 'battlefield'); return b; })();
        if (!q || q.zone !== 'battlefield') { if (card.zone !== 'battlefield' && card.frontDef) { card.def = card.frontDef; card.frontDef = null; } }
        else { g.note(`    ${card.frontDef.name} returns to the battlefield transformed: ${card.def.name}`); ctx.last.push(q); if (ctx.next && ctx.next.op === 'transform_flip') { ctx.skipNext = true; COV.paid(ctx.next, g); } }   // (the data's transform op after it is this)
      }
      return ctx.last.length > 0;
    }
    case 'revealed': {
      // "Put all land cards revealed this way into your hand" (Wrenn and Seven) filed as a return: the cards just revealed.
      if (ctx.announcing || !ctx.revealed) return false;
      const rv = ctx.revealed.filter(o => o.zone === 'library' && F.matches(g, f, o, ctx.src));
      const picks = rd.all ? rv : g.pilot.chooseCards(g, rv, Math.min(F.quantity(g, e.n, ctx, 1) || 1, rv.length), where);
      for (const o of picks) g.move(o, where, rd.tapped && where === 'battlefield' ? { tapped: true } : undefined);
      ctx.last = picks;
      if (picks.length) g.note(`    ${picks.map(o => o.def.name).join(', ')} → ${where}`);
      return picks.length > 0;
    }
  }
  // ── 'aura', 'this_way', 'pick': cards chosen from graveyards ──
  // "Each player puts a creature card from their graveyard onto the battlefield" (Exhume): each player, in turn order, chooses
  // from their own graveyard; the cards enter at the same time (603.6a), each under its owner's control.
  if (rd.from === 'own') {
    if (ctx.announcing) return false;
    const seats0 = [g].concat(g.table ? g.livingOpps().map(p => p.game) : []).filter(h => rd.who !== 'each_opponent' || h !== g);
    const picked = [];
    for (const h of seats0) {
      const cs = h.you.graveyard.filter(o => (rd.to !== 'battlefield' || o.def.isPermanent) && F.matches(h, Object.assign({}, f, { types: f.types && f.types.length ? f.types : rd.to === 'battlefield' ? ['permanent'] : undefined }), o, ctx.src));
      const k = rd.all ? cs.length : Math.min(rd.n || 1, cs.length);
      const ps = rd.all ? cs : (h.pilot.chooseCards(h, cs, k, where) || []).filter(o => cs.includes(o)).slice(0, k);
      for (const o of ps) picked.push({ h, o });
    }
    ctx.last = [];
    for (const { h, o } of picked) { const p = putBack(h, o, h, Object.assign({}, rd, { control: 'owner' }), ctx); if (p) { ctx.last.push(p); g.note(`    ${h.name} returns ${o.def.name} → ${where}`); } }
    return ctx.last.length > 0;
  }
  // whose graveyards
  const seats = rd.form === 'aura' || rd.from === 'any' ? [g].concat(g.table ? g.livingOpps().map(p => p.game) : [])
    : rd.from === 'opp' ? (g.table ? g.livingOpps().map(p => p.game) : [])
    : rd.from === 'that' ? [((ctx.evt && ctx.evt.opp && ctx.evt.opp.game) || (ctx.tpNow && ctx.tpNow.game) || (g.thatOpp && g.thatOpp.game) || null)].filter(Boolean)
    : [g];
  let pool;
  if (rd.form === 'aura') pool = ctx.src && ctx.src.enchantsCard ? (ctx.src.enchantsCard.zone === 'graveyard' ? [ctx.src.enchantsCard] : []) : [].concat(...seats.map(h => h.you.graveyard));
  else if (rd.form === 'this_way') pool = (ctx.wentToGy || []).filter(o => o.zone === 'graveyard' && (!rd.yours || g.you.graveyard.includes(o)));
  else pool = [].concat(...seats.map(h => h.you.graveyard));
  if (rd.milled) { const ev = ctx.evt && ctx.evt.batch && ctx.evt.batch.events; pool = pool.filter(o => (ctx.milled || (ev ? ev.map(x => x.obj) : [])).includes(o)); }   // (P46: in a "whenever one or more cards are put into your graveyard from your library" trigger, the cards of that event)
  const ff = Object.assign({}, f, { text: rd.form === 'this_way' || rd.form === 'aura' || rd.perSeat ? null : (f.text || (e.n && e.n.of && e.n.of.text) || null) });
  const cands = pool.filter(o => o !== ctx.src && (rd.to !== 'battlefield' || o.def.isPermanent) && F.matches(o.home || holderOf(g, o) || g, ff, o, ctx.src, ctx.evt && ctx.evt.obj));
  let n = rd.n != null ? rd.n : (e.target && e.target.n_targets) || F.quantity(g, e.n, ctx, 1) || 1;
  // T96: "Return X target … cards" (Back in Town): the data's n_targets 1 is not the count, X is (0 returns none)
  if (rd.n == null && rd.targeted && e.n && e.n.kind === 'x' && /^return x target /.test(rd.words || '')) { const q = F.quantity(g, e.n, ctx, null); if (typeof q === 'number') n = q; }
  if (rd.n == null && /^return that many /.test(rd.words || "") && typeof ctx.amount === "number") n = ctx.amount;   // T3: "that many" is the step before's count, 0 included (Lich-Knights' Conquest)
  if (n === 0) { g.note("    none returned"); return false; }
  if (rd.all || rd.any || (e.target && e.target.object && e.target.object.all) || (e.n && e.n.kind === 'count' && !rd.targeted)) n = cands.length;
  if (!Number.isFinite(n)) n = cands.length;
  if (ctx.announcing && !rd.targeted) return false;
  const choose = () => {
    if (rd.totalMv) {
      // "with total mana value X or less": as many as fit under X, the biggest first
      // (rd.totalMv is the cap from the words; "x" is the data's amount. The number of cards is n: "up to three")
      const tm = typeof rd.totalMv === 'number' ? rd.totalMv : F.quantity(g, e.n && e.n.kind !== 'fixed' ? e.n : null, ctx, null);
      const ranked = g.pilot.chooseCards(g, cands.slice(), cands.length, where); const out = []; let left = tm == null ? Infinity : tm;
      for (const o of ranked) if (out.length < n && o.def.mv <= left) { out.push(o); left -= o.def.mv; }
      return out;
    }
    if (rd.differentMv || rd.differentNames) {
      const out = [], seen = new Set();
      for (const o of g.pilot.chooseCards(g, cands.slice(), cands.length, where)) { const k = rd.differentMv ? o.def.mv : o.def.name; if (!seen.has(k)) { seen.add(k); out.push(o); } }
      return out.slice(0, n);
    }
    if (rd.all) return cands.slice();
    // T103 (Afterlife from the Loam): up to rd.perSeat targets in EACH player's graveyard, of rd.perSeatType (the target's words,
    // "creature card in that player's graveyard", are these two fields: ff drops the text); each graveyard its own choice
    if (rd.perSeat) return [].concat(...seats.map(h => { const c = cands.filter(o => h.you.graveyard.includes(o) && (!rd.perSeatType || o.def.types.has(rd.perSeatType))); return c.length ? ((g.pilot.chooseUpTo || g.pilot.chooseCards).call(g.pilot, g, c, Math.min(rd.perSeat, c.length), where) || []).filter(o => c.includes(o)).slice(0, rd.perSeat) : []; }));
    const k = Math.min(n, cands.length);
    // T126: "Target player returns a creature card from their graveyard to their hand" (Obscura Confluence, Donnie & April): that
    // player chooses the card (it is not targeted, 115.1), from their own graveyard; the person is asked when it is theirs
    const ch = rd.from === 'that' && rd.who === 'target_player' && !rd.targeted && seats.length === 1 && seats[0] !== g && /^target (?:player|opponent) returns\b/.test(rd.words || '') ? seats[0] : g;
    // T143: an AI does not aim a second trigger at the card another of its items on the stack already aims at (Forked-Branch
    // Garami's two soulshift triggers: both took the same Spirit and the second fizzled) while other legal cards are left
    let cs = cands;
    if (!g.isHuman && rd.targeted && ctx.announcing && g.table) {
      const taken = new Set();
      for (const it of g.table.stack) if (it && it.g === g && it.ctx && it.ctx !== ctx && it.ctx.picked) for (const v of it.ctx.picked.values()) for (const x of [].concat(v || [])) taken.add(x);
      const free = cands.filter(o => !taken.has(o));
      if (taken.size && free.length >= k) cs = free;
    }
    return rd.upTo || rd.any ? (ch.pilot.chooseUpTo || ch.pilot.chooseCards).call(ch.pilot, ch, cs, k, where) : ch.pilot.chooseCards(ch, cs, k, where);
  };
  let picks = rd.targeted ? chosen(g, e, ctx, choose) : rd.random ? randomPick(g, cands, Math.min(n, cands.length)) : choose();
  if (ctx.announcing) return false;
  picks = (picks || []).filter(o => o && o.zone === 'graveyard');
  const withK = rd.to === 'battlefield' ? withCountersOf(g, ctx, rd) : null;
  ctx.last = [];
  for (const o of picks) {
    const owner = holderOf(g, o);
    if (!owner) continue;
    const p = putBack(g, o, owner, Object.assign({}, rd, { control: rd.control || 'you' }), ctx, withK && (!withK.fits || withK.fits(o)) ? { putCounters: withK.map } : undefined);
    if (p) ctx.last.push(p);
  }
  if (withK && withK.e && ctx.last.length) { ctx.enteredWith = { e: withK.e, objs: ctx.last.slice(), kind: withK.kind }; if (withK.way) ctx.enteredWay = ctx.enteredWith.objs; }
  // "Put a +1/+1 counter on each of those creatures" (rd.thenCounters): on the ones returned, after they entered; that op is this
  else if (rd.thenCounters && ctx.next && ctx.next.op === 'put_counter' && ctx.last.length) {
    const on = ctx.last.filter(o => o.zone === 'battlefield');
    for (const o of on) g.addCounter(o, rd.thenCounters, F.quantity(g, ctx.next.n, ctx, 1) || 1, { by: g });
    ctx.enteredWith = { e: ctx.next, objs: on, kind: rd.thenCounters };
  }
  if (rd.to === 'battlefield') for (const o of ctx.last) if (o && ctx.src) o.raisedBy = ctx.src;   // "that creature" of the Aura that raised it (Necromancy)
  if (ctx.last.length) g.note(`    return ${ctx.last.map(o => o.def.name).join(', ')} → ${where}${rd.tapped ? ' tapped' : ''}${rd.to === 'battlefield' && rd.control !== 'owner' && ctx.last.some(o => o.borrowed || o.stolen) ? ' under ' + g.name + "'s control" : ''}`);
  return ctx.last.length > 0;
}

const FIGHT_OWN = new WeakMap();

/** `n` of `cands` at random (the game's own rng, so a seeded game is the same game). */
function randomPick(g, cands, n) { const pool = cands.slice(), out = []; while (out.length < n && pool.length) out.push(pool.splice(Math.floor(g.rng() * pool.length), 1)[0]); return out; }

// "You may play an additional land this turn" (Explore, Escape to the Wilds).
// ── play_from_zone (P15): the handler's pieces; every wording was read by read/play_from_zone.js (e.rd) ──
const RPZ = require('./read/play_from_zone');
const RSL = require('./read/search_library');   // P17: search wordings read once (e.rd)
const RRV = require('./read/reveal');   // P45: reveal / look_at wordings read once (e.rd)
const DUR_WORDS = { turn: 'this turn', next_turn: 'until the end of your next turn', exiled: 'for as long as it remains exiled', next_end_step: 'until your next end step', next_upkeep: 'until your next upkeep' };
/** A permission to play `o` from exile (Game#exilePlayable reads it): how long, with what mana, and what ends it. */
function grant(g, o, rd, ctx, grp) {
  const T = g.table, mine = !T || T.active === g;
  const seq = g.turnSeq || 0;
  o.playableUntil = rd.dur === 'exiled' ? Infinity : rd.dur === 'until_next_turn' ? seq : rd.dur === 'next_turn' ? seq + 1 : rd.dur === 'next_end_step' ? (mine ? seq : seq + 1) : rd.dur === 'next_upkeep' ? seq + 0.5 : seq;
  playTurn(g, o);
  if (rd.dur === 'until_next_turn') o.playTurn = null;              // P15e: through the other players' turns, until your next turn
  o.playGroup = grp || null;
  if (rd.anyMana) o.anyMana = true;
  o.playFree = !!rd.free;
  if (ctx) (ctx.granted = ctx.granted || []).push(o);   // T37: what this resolution let be played (read/cost.js by play_free)
  o.playVerb = rd.verb === 'cast' ? 'cast' : 'play';            // "you may cast that card": not a land
  o.playTypes = rd.types || null;                                // "an instant or sorcery spell from among them" (Chandra, Hope's Beacon)
  o.playColors = rd.colors || null;                              // P15e: "red spells from among them" (Chandra, Dressed to Kill)
  o.playWhile = rd.whileSrc && ctx.src ? { src: ctx.src, entry: ctx.src.bfEntries || 0 } : null;
  o.playWhen = rd.when ? { cond: rd.when, src: ctx.src || null } : null;   // T20: "during any turn you attacked with a token" (Neyali)
}
/** Cast spells now, during resolution (608.2g), without paying their mana costs: the best first, as many as allowed. */
function castFreeNow(g, cands, max, opts) {
  let n = 0;
  const order = cands.filter(o => !o.def.isLand).sort((a, b) => b.def.mv - a.def.mv);
  for (const o of order) {
    if (n >= max || g.over) break;
    // T70: "Copy it. You may cast the copy" of a PERMANENT card (Wondrous Crucible; 707.10f: the copy of a permanent spell becomes a
    // token): the copy is cast (Game#castCopyOf asks whether), the card itself stays where it is. (An instant or sorcery is
    // still cast itself and exiled after: the same outcome.)
    if (opts && opts.copy && o.def.isPermanent) { if (g.castCopyOf(o, opts.copy)) { n++; if (opts.record) opts.record.push(o); } continue; }
    if (g.pilot.mayCast ? !g.pilot.mayCast(g, o, 'free') : (!(opts && opts.force) && g.pilot.priority(g, o) <= 0)) continue;
    const info = g.castable(o, 'free');
    if (!info) continue;
    if (opts && opts.exileAfter) info.exileAfter = true;
    o.castFree = true;
    g.cast(o, info); n++;
    if (opts && opts.record) opts.record.push(o);   // T23: the spells cast this way (ctx.castWay)
  }
  return n;
}
/** Cast one now for its mana cost (Chandra, Torch of Defiance; an opponent's graveyard card): the pilot pays if it can. */
function castPaidNow(g, o, rd, ctx) {
  if (g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, 'You may cast ' + o.def.name)) return false;
  if (rd.anyMana) o.anyMana = true;
  const info = g.castable(o, 'hand');
  if (!info) { g.note(`    can't cast ${o.def.name} now`); return false; }
  if (rd.exileAfter || rd.copyAfter) info.exileAfter = true;
  g.cast(o, info);
  return true;
}
/** P15d: the X of "with mana value X or less": this spell's X, the trigger's damage, or the mana value of the spell cast (Sunbird's Invocation). */
function mvCapOf(rd, ctx) {
  if (rd.mvCap === 'fixed') return rd.mvMax;   // T39: "if that spell's mana value is 4 or less" (Beseech the Mirror)
  if (rd.mvCap === 'x') return ctx.x != null ? ctx.x : ctx.src && ctx.src.xPaid != null ? ctx.src.xPaid : null;
  if (rd.mvCap === 'damage') return ctx.evt && ctx.evt.amount != null ? ctx.evt.amount : null;
  if (rd.mvCap === 'evt_mv') { const o = ctx.evt && (ctx.evt.spell || ctx.evt.obj); return o && o.def ? (o.def.mv || 0) + (o.xPaid || 0) * ((o.def.cost && o.def.cost.x) || 0) : null; }
  return rd.mvMax != null ? rd.mvMax : null;
}
function castNow(g, e, ctx, rd, ff) {
  // "you may cast target instant card from your graveyard …" (Torrential Gearhulk, Dreadhorde Arcanist, Memory Plunder): the
  // card is the target, chosen as the spell or ability goes on the stack (601.2c / 603.3d) and still there on resolution
  if (rd.targeted && (rd.pool === 'gy' || rd.pool === 'opp_gy')) {
    const pw = () => (rd.pwCap && ctx.src ? g.chars(ctx.src).power : null);
    const cands = () => {
      const zs = rd.pool === 'gy' ? [g] : (g.table ? g.livingOpps().map(p => p.game) : []);
      return zs.flatMap(h => h.you.graveyard.filter(o => o !== ctx.src && !o.def.isLand && F.matches(h, ff, o, ctx.src) && (!rd.permOnly || o.def.isPermanent) && (pw() == null || o.def.mv <= pw())));
    };
    const pick = chosen(g, e, ctx, () => {
      const c = cands();
      if (g.pilot.chooseAnyTarget && g.table) return g.pilot.chooseCards(g, c, 1, 'stack', `${ctx.src ? ctx.src.def.name + ': c' : 'C'}hoose target card to cast`).slice(0, 1);
      return c.filter(o => g.pilot.priority(g, o) > 0).sort((a, b) => b.def.mv - a.def.mv).slice(0, 1).concat(c).slice(0, 1);
    });
    if (ctx.announcing) return false;
    const o = (pick || []).find(x => x && x.zone === 'graveyard');
    if (!o) return false;
    if (rd.pool === 'gy') return rd.free ? castFreeNow(g, [o], 1, { exileAfter: rd.exileAfter, force: true }) > 0 : castPaidNow(g, o, rd, ctx);
    const h = o.home, p = g.borrow(h, o, 'quiet');
    if (!p) return false;
    p.anyMana = rd.anyMana;
    g.note(`    ${o.def.name} from ${h.name}'s graveyard`);
    if (rd.free) return castFreeNow(g, [p], 1, { exileAfter: rd.exileAfter, force: true }) > 0;
    const info = g.castable(p, 'hand');
    if (!info) { g.move(p, 'graveyard'); return false; }
    if (rd.exileAfter) info.exileAfter = true;
    g.cast(p, info);
    return true;
  }
  if (ctx.announcing) return false;
  switch (rd.pool) {
    case 'hand':
      // "You may cast a noncreature spell from your hand without paying its mana cost" (Yue); "… with mana value 5 or less"
    { // P15b: a cap read as an amount: X of this spell (Electrodominance) or the damage the trigger's event dealt (Buster Sword)
      const cap = rd.mvCap === 'x' ? (ctx.x != null ? ctx.x : ctx.src && ctx.src.xPaid) : rd.mvCap === 'damage' ? ctx.evt && ctx.evt.amount : rd.mvMax;
      if (rd.mvCap && cap == null) return skip(g, ctx, 'free cast: mana value cap not known (' + rd.mvCap + ')');
      return castFreeNow(g, g.you.hand.filter(o => (!rd.nc || !o.def.isCreature) && (cap == null || o.def.mv <= cap) && F.matches(g, ff, o, ctx.src)), rd.max || 1) > 0; }
    case 'evt_gy': {
      // P15d: "Whenever you discard a nonland card, you may cast it from your graveyard" (Oskar): the discarded card, if still there
      const o = ctx.evt && ctx.evt.obj;
      if (!o || o.zone !== 'graveyard' || o.def.isLand || !g.you.graveyard.includes(o)) return false;
      return castPaidNow(g, o, rd, ctx);
    }
    case 'top': {
      // P15e: the top card of your library, looked at (Galvanoth): of those types only, free
      const o = g.you.library[0];
      if (!o || o.def.isLand || (rd.types && !rd.types.some(t => o.def.types.has(t)))) return false;
      return castFreeNow(g, [o], 1) > 0;
    }
    case 'seen': {
      // "… you may cast an instant or sorcery spell with mana value less than or equal to Velomachus Lorehold's power from among them"
      const seen = (ctx.revealed || ctx.last || []).filter(o => o.zone === 'library' || o.zone === 'exile');
      const pw = rd.pwCap && ctx.src ? g.chars(ctx.src).power : null;
      const cap = rd.mvCap ? mvCapOf(rd, ctx) : null;
      if (rd.mvCap && cap == null) return skip(g, ctx, 'free cast: mana value cap not known (' + rd.mvCap + ')');
      return castFreeNow(g, seen.filter(o => !o.def.isLand && (rd.mvCap === 'evt_mv' || F.matches(g, ff, o, ctx.src)) && (pw == null || o.def.mv <= pw) && (cap == null || (rd.mvEq ? (o.def.mv || 0) === cap : o.def.mv <= cap))), rd.max) > 0;   // (T174 mvEq: the same mana value)
    }
    case 'last': {
      let cands = (ctx.last || []).filter(o => o && (o.zone === 'exile' || o.zone === 'library'));
      if (!cands.length) return false;
      // another player's card ("that player exiles cards from the top of their library …": Bismuth Mindrender): cast through a stand-in
      cands = cands.map(o => (o.home && o.home !== g && o.zone === 'exile' ? g.borrow(o.home, o, 'quiet') : o)).filter(Boolean);
      if (!rd.free) { const o = cands.find(x => !x.def.isLand); return !!(o && castPaidNow(g, o, rd, ctx)); }
      if (rd.altPay) {
        // paying life / energy equal to its mana value instead of its mana cost (Bismuth Mindrender, Amped Raptor)
        const o = cands.find(x => !x.def.isLand); if (!o) return false;
        const n = o.def.mv || 0, pc = g.you.pcounters || {}, can = rd.altPay === 'life' ? g.you.life - n > 0 : rd.altPay === 'discard' ? g.you.hand.length > 0 : (pc.energy || 0) >= n;
        if (!can || (g.pilot.mayCast ? !g.pilot.mayCast(g, o, rd.altPay) : g.pilot.priority(g, o) <= 0 || (rd.altPay === 'life' && g.you.life <= n + 8))) return false;
        const info = g.castable(o, 'free'); if (!info) return false;
        if (rd.altPay === 'life') { g.note(`    pay ${n} life`); g.loseLife(n); }
        else if (rd.altPay === 'discard') { const d = (g.pilot.chooseDiscard(g, 1, o) || []).filter(x => g.you.hand.includes(x))[0] || g.you.hand[0]; g.note(`    discard ${d.def.name}`); g.discard(d); }   // P15d: Cruelclaw
        else { pc.energy -= n; g.note(`    pay ${n} energy`); }
        g.cast(o, info); return true;
      }
      // "An opponent chooses a nonland card exiled this way. You may cast … the other cards": they take the best one away.
      if (rd.one) cands = cands.slice(0, 1);   // T53: "that card": the one card (after an exile-until, the card it stopped on: ctx.last[0])
      if (rd.oppChooses) { const worst = cands.filter(o => !o.def.isLand).sort((a, b) => b.def.mv - a.def.mv)[0]; cands = cands.filter(o => o !== worst); }
      // P15d: "with mana value X or less" (Villainous Wealth's X, Kotis's damage)
      if (rd.mvCap) { const cap = mvCapOf(rd, ctx); if (cap == null) return skip(g, ctx, 'free cast: mana value cap not known (' + rd.mvCap + ')'); cands = cands.filter(o => o.def.mv <= cap); }
      // (T23: each spell cast this way, with its owner: "each player who owns a spell you cast this way", Kefka, Dancing Mad)
      ctx.castWay = []; const rec = [];
      let maxN = rd.max;   // T59: "up to X" (read/play_from_zone.js rd.max 'x'): the X this ability set (a die's table: ctx.x)
      if (maxN === 'x') { maxN = ctx.x != null ? ctx.x : g._runX; if (maxN == null) return skip(g, ctx, 'free cast: up to X, no X known'); }
      const k = castFreeNow(g, cands, maxN, { exileAfter: rd.copyAfter || rd.exileAfter, record: rec, copy: rd.copyAfter ? cardName(ctx) : null });
      for (const o of rec) ctx.castWay.push({ obj: o, owner: (o.stolen && o.stolen.from) || (o.ownerCard && o.ownerCard.h) || o.owner || g, mv: o.def.mv || 0 });
      return k > 0;
    }
    case 'opp_hand': {
      // "Look at that player's hand. You may cast a spell from among those cards without paying its mana cost."
      const that = (ctx.evt && ctx.evt.opp && !ctx.evt.opp.dead && ctx.evt.opp) || g.thatOpp || null;
      if (!g.table || !that) return false;
      const h = that.game, best = h.you.hand.filter(c => !c.def.isLand && g.pilot.priority(g, c) > 0).sort((a, b) => b.def.mv - a.def.mv)[0];
      if (!best) return false;
      g.note(`    ${best.def.name} from ${h.name}'s hand`);
      const p = g.borrow(h, best, 'quiet');
      return !!p && castFreeNow(g, [p], 1) > 0;
    }
    case 'opp_gy': {
      // "You may cast target nonland permanent card from that player's graveyard" (and its kin): free, or pay for it now.
      if (!g.table) return false;
      const that = (ctx.evt && ctx.evt.opp && !ctx.evt.opp.dead && ctx.evt.opp) || g.thatOpp || null;
      const hs = that ? [that.game] : g.livingOpps().map(p => p.game);
      let pickC = null, pickH = null;
      for (const h of hs) for (const c of h.you.graveyard) {
        if (c.def.isLand || !F.matches(h, ff, c, null) || (rd.permOnly && !c.def.isPermanent)) continue;
        if (g.pilot.priority(g, c) > 0 && (!pickC || c.def.mv > pickC.def.mv) && (rd.free || c.def.mv <= g.available())) { pickC = c; pickH = h; }
      }
      if (!pickC) return false;
      const p = g.borrow(pickH, pickC, 'quiet');
      if (!p) return false;
      p.anyMana = rd.anyMana;
      g.note(`    ${pickC.def.name} from ${pickH.name}'s graveyard`);
      if (rd.free) return castFreeNow(g, [p], 1, { exileAfter: rd.exileAfter }) > 0;
      const info = g.castable(p, 'hand');
      if (!info) { g.move(p, 'graveyard'); return false; }
      if (rd.exileAfter) info.exileAfter = true;
      g.cast(p, info);
      return true;
    }
    case 'owner_exiled_with': {
      // P15d: "the exiled card's owner may cast that card without paying its mana cost" (Spell Queller): each card exiled with
      // the source, cast now by its owner (that player's pilot or the person's prompt)
      let n = 0;
      for (const h of (g.table ? g.table.games : [g])) {
        if (h.eliminated) continue;
        const mine = h.you.exile.filter(o => o.exiledWith === ctx.src && !o.def.isLand);
        if (!mine.length) continue;
        n += rd.free ? castFreeNow(h, mine, rd.max) : (castPaidNow(h, mine[0], rd, ctx) ? 1 : 0);
      }
      return n > 0;
    }
    case 'exiled_with': {
      // P15d: "You may cast an instant or sorcery card exiled with this Saga, and mana of any type can be spent to cast that
      // spell" (Summon: Esper Valigarmanda): one card of those types exiled with the source (in any player's exile), now, paid
      const cands = (g.table ? g.table.games : [g]).flatMap(h => h.you.exile.filter(o => o.exiledWith === ctx.src && !o.def.isLand && (!rd.types || rd.types.some(t => o.def.types.has(t))) && F.matches(h, ff, o, ctx.src)));
      if (!cands.length) return false;
      const ok = cands.filter(o => g.pilot.priority(g, o) > 0).sort((a, b) => b.def.mv - a.def.mv);
      const pick = g.pilot.chooseAnyTarget && g.table ? (g.pilot.chooseCards(g, cands, 1, null, `${ctx.src ? ctx.src.def.name + ': c' : 'C'}hoose a card to cast`) || [])[0] : ok[0];
      if (!pick || !cands.includes(pick)) return false;
      const p = pick.home && pick.home !== g ? g.borrow(pick.home, pick, 'quiet') : pick;
      if (!p) return false;
      if (castPaidNow(g, p, rd, ctx)) return true;
      if (p !== pick && p.zone === 'exile') { g.you.exile.splice(g.you.exile.indexOf(p), 1); }
      return false;
    }
    case 'gy': {
      // "You may cast target instant or sorcery card … from your graveyard without paying its mana cost. If that card would
      // be put into your graveyard, exile it instead."
      const pw = rd.pwCap && ctx.src ? g.chars(ctx.src).power : null;
      const cands = g.you.graveyard.filter(o => F.matches(g, ff, o, ctx.src) && (pw == null || o.def.mv <= pw));
      return castFreeNow(g, cands, 1, { exileAfter: rd.exileAfter }) > 0;
    }
  }
  return false;
}
/** Manifest / cloak / manifest dread (701.40, 701.58): the top card (or a card from hand) face down as a 2/2. */
function manifestOf(g, e, ctx, rd) {
  if (rd.tpEach && ctx.announcing) { announceTargetPlayers(g, e, ctx, rd); return false; }   // T180 (Kozilek, the Broken Reality)
  if (ctx.announcing) return false;
  if (rd.tpEach) {
    // each chosen player, in turn order, picks that many cards from their own hand and manifests them (under their control)
    if (!ctx.tpMulti || !ctx.tpMulti.has(e)) announceTargetPlayers(g, e, ctx, rd);
    const hs = apnap(g, (ctx.tpMulti.get(e) || []).filter(p => playerLegal(g, p, ctx.src)).map(p => (p.self ? g : p.opp && !p.opp.dead ? p.opp.game : null)).filter(h => h && !h.eliminated));
    const made = [];
    for (const h of hs) for (let i = 0; i < rd.each && h.you.hand.length; i++) {
      const pick = h.pilot.chooseManifest ? h.pilot.chooseManifest(h, h.you.hand.slice(), true) : h.you.hand[0];
      const o = pick && h.you.hand.includes(pick) ? h.manifest(pick, false) : null;
      if (o) made.push(o);
    }
    ctx.manifestedWay = (ctx.manifestedWay || 0) + made.length;
    if (made.length) ctx.last = made;
    return made.length > 0;
  }
  if (rd.ctrl) { const h = ctx.exiledControllers && ctx.exiledControllers[0]; return !!(h && !h.eliminated && h.manifest(null, false)); }
  if (rd.oppLib) {
    // "manifest the top card of that player's library" (Orochi Soul-Reaver): their card, face down under your control
    const that = (ctx.evt && ctx.evt.opp && !ctx.evt.opp.dead && ctx.evt.opp) || g.thatOpp || null, h = that && that.game;
    const c = h && !h.eliminated && h.you.library[0]; if (!c) return false;
    const p = g.borrow(h, c, 'quiet'); return !!(p && g.manifest(p, false));
  }
  if (rd.dread) {
    // Manifest dread: look at the top two, manifest one, the other goes to the graveyard.
    const top = g.you.library.slice(0, 2);
    if (!top.length) return false;
    const pick = g.pilot.chooseManifest ? g.pilot.chooseManifest(g, top) : top[0];
    const made = g.manifest(pick, false);
    for (const o of top) if (o !== pick && o.zone === 'library') g.move(o, 'graveyard');
    if (made) { ctx.last = [made]; ctx.blinked = [made]; }      // "manifest dread, then attach this Equipment to / put counters on that creature" (P47)
    return !!made;
  }
  if (rd.fromHand) {
    const pick = g.pilot.chooseManifest ? g.pilot.chooseManifest(g, g.you.hand.slice(), true) : g.you.hand[0];
    return !!(pick && g.manifest(pick, rd.cloak));
  }
  const n = Math.max(1, (e.n && F.quantity(g, e.n, ctx, 1)) || (rd.two ? 2 : 1));
  let any = false;
  const made = [];
  for (let i = 0; i < n && g.you.library.length; i++) { const o = g.manifest(null, rd.cloak); if (o) { any = true; made.push(o); } }
  if (made.length) { ctx.last = made; ctx.blinked = made.slice(); }   // "… and attach this enchantment to it", "then put a +1/+1 counter on it" (P47)
  return any;
}
/** Put cards onto the battlefield (from hand, from what was revealed, a land from hand or graveyard, the cards exiled this way). */
function putOf(g, e, ctx, rd, f) {
  if (ctx.announcing) return false;
  const tapped = !!rd.tapped;
  if (rd.pool === 'land_hand_gy') {
    // "…then you may put a land card from your hand or graveyard onto the battlefield" (Bonny Pall): one land from either.
    const cands = rd.zones.flatMap(z => g.you[z].filter(o => o.def.isLand));
    if (!cands.length) return false;
    // T3: "up to X land cards from your hand and/or graveyard" (Worldsoul's Rage): up to that many, all at once
    if (rd.upTo && rd.n != null) {
      const k = Math.min(cands.length, rd.n === 'x' ? (F.quantity(g, { kind: 'x' }, ctx, 0) || 0) : rd.n);
      if (k <= 0) return false;
      const picks = (g.pilot.chooseUpTo ? g.pilot.chooseUpTo(g, cands, k, 'battlefield') : g.pilot.chooseCards(g, cands, k, 'battlefield') || []).filter((o, i, l) => cands.includes(o) && l.indexOf(o) === i).slice(0, k);
      for (const o of picks) { g.note(`    put ${o.def.name} onto the battlefield from ${o.zone === 'hand' ? 'hand' : 'the graveyard'}`); g.move(o, 'battlefield', { tapped }); }
      if (picks.length) ctx.last = picks.slice();
      return picks.length > 0;
    }
    const [pick] = g.pilot.chooseCards(g, cands, 1, 'battlefield');
    if (!pick) return false;
    g.note(`    put ${pick.def.name} onto the battlefield from ${pick.zone === 'hand' ? 'hand' : 'the graveyard'}`);
    g.move(pick, 'battlefield', { tapped });
    return true;
  }
  if (rd.pool === 'hand') {
    const cands = g.you.hand.filter(o => o.def.isPermanent && F.matches(g, f, o, ctx.src) && !(o.def.isLegendary && g.bf.some(b => b.def.name === o.def.name)));
    // "Put up to two creature cards from your hand onto the battlefield" (Tooth and Nail): that many, at once.
    // "Put any number of land cards from your hand onto the battlefield tapped" (Wrenn and Seven's 0): every one, or fewer.
    const k = rd.anyNum ? cands.length : rd.k || 1;
    const picks = [];
    for (const o of ((rd.upTo || rd.anyNum) && g.pilot.chooseUpTo ? g.pilot.chooseUpTo(g, cands, k, 'battlefield') : g.pilot.chooseCards(g, cands, k, 'battlefield') || []).filter(o => cands.includes(o))) { if (picks.length >= k) break; if (o.def.isLegendary && picks.some(p => p.def.name === o.def.name)) continue; picks.push(o); }
    if (!picks.length) return false;
    for (const pick of picks) {
      g.note(`    put ${pick.def.name} onto the battlefield`);
      pick.putBy = ctx.src;                         // "if it wasn't put onto the battlefield with this ability" (Kodama of the East Tree)
      g.move(pick, 'battlefield', { tapped });
      if (rd.attacking && g.combat && pick.zone === 'battlefield' && g.isCreature(pick)) attackAs(g, pick, null, ctx);   // T165 (508.4)
    }
    ctx.last = picks.filter(o => o.zone === 'battlefield');   // "That creature gains haste. Sacrifice the creature at the beginning of the next end step." (Sneak Attack)
    return true;
  }
  if (rd.pool === 'revealed') {
    // "Put it onto the battlefield" about the card just revealed / looked at.
    if (!ctx.revealed && ctx.last && ctx.last.length && ctx.last.every(o => o.zone === 'library')) ctx.revealed = ctx.last;
    if (!ctx.revealed) return false;
    // "Put those cards onto the battlefield" after a reveal-until: the cards that fit, not every revealed permanent.
    if (ctx.revealHits && rd.hits) {
      const picks = ctx.revealHits.filter(o => o.zone === 'library'); ctx.revealHits = null;
      for (const o of picks) g.move(o, 'battlefield', { tapped });
      ctx.revealed = ctx.revealed.filter(o => o.zone === 'library');
      if (picks.length) g.note(`    put onto the battlefield: ${picks.map(o => o.def.name).join(', ')}`);
      if (rd.shuffleRest) { g.shuffle(g.you.library); ctx.revealed = []; g.note('    shuffles the rest into the library'); }   // T97: "then shuffle the rest of the revealed cards into your library"
      return picks.length > 0;
    }
    // T20: "put that card onto the battlefield" after a reveal-until: the one card it found, not every revealed permanent
    if (rd.that && ctx.revealHits && ctx.revealHit !== undefined) { const o = ctx.revealHit; ctx.revealHit = null; if (!o || o.zone !== 'library' || !o.def.isPermanent) return false; g.move(o, 'battlefield', { tapped }); g.note(`    put onto the battlefield: ${o.def.name}`); ctx.revealed = ctx.revealed.filter(x => x.zone === 'library'); return o.zone === 'battlefield'; }
    const fx = e.n && e.n.kind === 'count' ? Object.assign({}, e.n.of, { zone: null, controller: null }) : f;
    let picks = ctx.revealed.filter(o => o.zone === 'library' && o.def.isPermanent && F.matches(g, fx, o, ctx.src));
    // "You may reveal a creature card … from among them and put it onto the battlefield" (Loot): one of them, chosen.
    if (picks.length > 1 && rd.oneAmong) picks = g.pilot.chooseCards(g, picks, 1, 'battlefield');
    for (const o of picks) g.move(o, 'battlefield', { tapped });
    ctx.revealed = ctx.revealed.filter(o => o.zone === 'library');
    if (picks.length) g.note(`    put onto the battlefield: ${picks.map(o => o.def.name).join(', ')}`);
    return picks.length > 0;
  }
  if (rd.pool === 'exiled_with') {
    // P15c: a card exiled with the source, from any player's exile, onto the battlefield under this player's control (another
    // player's card through a stand-in, Game#borrow): the target (announced), a random one, one with mana value X, or one chosen
    const all = () => (g.table ? g.table.games : [g]).flatMap(h => h.you.exile.filter(o => o.exiledWith === ctx.src && o.def.isPermanent && (!rd.types || rd.types.some(t => t === 'permanent' || o.def.types.has(t))) && (!rd.mvX || o.def.mv === (ctx.x || 0))));
    let one = null;
    if (rd.targeted) {
      const pick = chosen(g, e, ctx, () => { const c = all(); return c.length ? (g.pilot.chooseCards(g, c, 1, 'battlefield') || []).filter(o => c.includes(o)).slice(0, 1) : []; });
      if (ctx.announcing) return false;
      one = (pick || []).find(o => o && o.zone === 'exile' && o.exiledWith === ctx.src);
    } else {
      const c = all();
      one = !c.length ? null : rd.random ? c[Math.floor(g.rng() * c.length)] : ((g.pilot.chooseCards(g, c, 1, 'battlefield') || []).filter(o => c.includes(o))[0] || c[0]);
    }
    if (!one) return false;
    const h = one.home || g, it = h === g ? one : g.borrow(h, one, 'quiet');
    if (!it) return false;
    g.note(`    put ${one.def.name} onto the battlefield${h === g ? '' : ' from ' + h.name + "'s exile"}`);
    g.move(it, 'battlefield', { tapped, withCounters: rd.withCounters || undefined });
    ctx.last = it.zone === 'battlefield' ? [it] : [];
    return it.zone === 'battlefield';
  }
  if (rd.pool === 'exiled_with_hand') {
    // T48 (Endless Horizons, Bottled Cloister, Moonring Mirror): cards you own exiled with the source into your hand; `other`:
    // not the ones this ability just exiled; one chosen unless `all`
    if (ctx.announcing) return false;
    const just = new Set([].concat(ctx.exiled || [], ctx.last || []));
    const c = g.you.exile.filter(o => o.exiledWith === ctx.src && !(rd.other && just.has(o)));
    if (!c.length) return false;
    const picks = rd.all ? c : ((g.pilot.chooseCards(g, c, 1, 'hand') || []).filter(o => c.includes(o)).slice(0, 1));
    if (!picks.length) picks.push(c[0]);
    for (const o of picks) g.move(o, 'hand');
    g.note(`    put into hand from exile: ${picks.length} card${picks.length > 1 ? 's' : ''}`);
    ctx.last = picks.filter(o => o.zone === 'hand');
    return ctx.last.length > 0;
  }
  if (rd.pool === 'self_hand') {
    // P15d: "Put this card from your hand onto the battlefield" (Talon Gates of Madara): the card the ability was activated from
    const o = ctx.src; if (!o || o.zone !== 'hand') return false;
    g.note(`    put ${o.def.name} onto the battlefield from hand`); g.move(o, 'battlefield', { tapped }); return o.zone === 'battlefield';
  }
  if (rd.pool === 'each_hand') {
    // P15d: Show and Tell: each player in turn order chooses up to one card of those types from their hand; all enter at once
    // T48: `others` each other player / each opponent (not the source's controller), `anyNum` any number each, `legendary`
    const order = (g.table ? g.table.orderFrom(g.table.active) : [g]).filter(h => !rd.others || h !== g), picks = [];
    for (const h of order) {
      const cands = h.you.hand.filter(o => rd.types.some(t => (t === 'permanent' ? o.def.isPermanent : o.def.types.has(t))) && (!rd.legendary || o.def.isLegendary));
      if (!cands.length) continue;
      const n = rd.anyNum ? cands.length : 1;
      const got = ((h.pilot.chooseUpTo ? h.pilot.chooseUpTo(h, cands, n, 'battlefield') : h.pilot.chooseCards(h, cands, n, 'battlefield')) || []).filter(o => cands.includes(o)).slice(0, n);
      for (const one of new Set(got)) picks.push([h, one]);
    }
    for (const [h, o] of picks) { h.note(`    ${h.name} puts ${o.def.name} onto the battlefield`); h.move(o, 'battlefield'); }
    return picks.length > 0;
  }
  if (rd.pool === 'among') {
    // P15d: "Put all artifact cards from among them onto the battlefield" (Tezzeret), "You may put any number of creature and/or
    // land cards from among them …" (Xenagos), "… land cards … tapped" from the cards just milled (Rampant Frogantua)
    const src = [].concat(rd.zone === 'graveyard' ? (ctx.milled || ctx.last || []) : (ctx.last || []));
    const cands = src.filter(o => o && o.zone === rd.zone && (o.home || g) === g && rd.types.some(t => (t === 'permanent' ? o.def.isPermanent : o.def.types.has(t))));
    if (!cands.length) return false;
    const k = rd.one ? 1 : cands.length;   // T177: "you may put a land card from among them": up to one
    const picks = (rd.anyNum ? (g.pilot.chooseUpTo ? g.pilot.chooseUpTo(g, cands, k, 'battlefield') : g.pilot.chooseCards(g, cands, k, 'battlefield')) || [] : cands).filter(o => cands.includes(o)).slice(0, k);
    for (const o of picks) g.move(o, 'battlefield', { tapped });
    if (picks.length) g.note(`    put onto the battlefield: ${picks.map(o => o.def.name).join(', ')}`);
    ctx.last = picks.filter(o => o.zone === 'battlefield');
    return picks.length > 0;
  }
  if (rd.pool === 'revealed_hand') {
    // T20 (Scholar of New Horizons): the card just searched for / revealed, still in this player's library, into the hand
    const src = ctx.revealed || ctx.last || [], picks = src.filter(o => o.zone === 'library' && g.you.library.includes(o));
    for (const o of picks) g.move(o, 'hand');
    if (picks.length) g.note(`    put into hand: ${picks.map(o => o.def.name).join(', ')}`);
    return picks.length > 0;
  }
  if (rd.pool === 'exiled_found') {
    // T20 (Sword of Hearth and Home): the card this ability exiled (ctx.exiled) and the one its search found (still in the library)
    const picks = (ctx.exiled || []).filter(o => o.zone === 'exile' && o.home === g).concat((ctx.last || []).filter(o => o.zone === 'library' && g.you.library.includes(o)));
    for (const o of [...new Set(picks)]) g.move(o, 'battlefield', { tapped });
    if (picks.length) g.note(`    put onto the battlefield: ${picks.map(o => o.def.name).join(', ')}`);
    if (rd.shuffle) { g.shuffle(g.you.library); g.dirty(); }
    return picks.length > 0;
  }
  if (rd.pool === 'self_exile') {
    // T178 (Senu): the trigger's own card, still in exile, onto the battlefield [attacking: 508.4, never declared]
    const o = ctx.src;
    if (!o || o.zone !== 'exile' || !g.you.exile.includes(o)) return false;
    g.move(o, 'battlefield', { tapped });
    if (o.zone !== 'battlefield') return false;
    g.note(`    put ${o.def.name} onto the battlefield${rd.attacking ? ' attacking' : ''}`);
    if (rd.attacking && g.combat && g.isCreature(o)) attackAs(g, o, null, ctx);
    return true;
  }
  if (rd.pool === 'exiled_way') {
    // "Put all permanent cards exiled this way onto the battlefield" (Deep Space 9): only the cards this effect exiled.
    const fx = Object.assign({}, f, { all: null, text: null });
    const picks = (ctx.last || []).filter(o => o.zone === 'exile' && o.def.isPermanent && F.matches(g, fx, o, ctx.src));
    for (const o of picks) g.move(o, 'battlefield', { tapped });
    if (picks.length) g.note(`    put onto the battlefield: ${picks.map(o => o.def.name).join(', ')}`);
    return picks.length > 0;
  }
  return false;
}
function extraLandThisTurn(g, e, ctx, n) {
  if (n == null) n = RS.extraLandN(e.text);
  if (n === 'x') n = ctx.x != null ? ctx.x : null;   // T36: "play X additional lands" (the spell's X)
  if (!n || ctx.announcing || !(ctx.spell || ctx.trigger || ctx.activated)) return false;
  g.you.landPlays += n; g.dirty();
  g.endStep.push(() => { g.you.landPlays -= n; });
  g.note(`    may play ${n > 1 ? n + ' additional lands' : 'an additional land'} this turn`);
  return true;
}
// ── Dungeons ─────────────────────────────────────────────────────────────────
// Venture into the dungeon (701.49): engine2/sim/dungeons.js (the real dungeon cards; room abilities on the stack). A pilot
// with its own venture (the person's seat, an AI seat at a live table: engine2/live/dungeons.js) asks through it.
function venture(g, which, ctx) {
  if (g.pilot.venture) return g.pilot.venture(g, which, ctx);
  return require('./dungeons').venture(g, which, ctx);
}
// "You take the initiative": venture into Undercity now and at each of your upkeeps while you have it;
// combat damage to you takes it (game.js damageOpp).
/** The player who becomes the monarch / takes the initiative (null while announcing, or when unread: a gap is recorded). */
function crownWho(g, e, ctx) {
  const rd = e.rd || RBM.read(e, (ctx.rec && ctx.rec.a) || { text: ctx.abilityText || (ctx.spell && ctx.src && ctx.src.def.text) }, ctx.src && ctx.src.def) || {};
  if (rd.unread) { if (!ctx.announcing) skip(g, ctx, e.op + ': ' + String(rd.unread).slice(0, 80)); return null; }
  if (ctx.tpNow && !ctx.announcing) { const p = ctx.tpNow; return p.self ? g : p.opp && !p.opp.dead ? p.opp.game : null; }   // runList: chosen on the stack
  if (rd.who === 'you') return ctx.announcing ? null : g;
  const p = g.table ? chosenPlayer(g, e, ctx) : { self: true };
  if (ctx.announcing) return null;
  const h = p && (p.self ? g : p.opp && !p.opp.dead ? p.opp.game : null);
  return h && !h.eliminated ? h : null;
}
function takeInitiative(g, ctx) {
  if (g.table) { const was = g.table.initiative; g.table.initiative = g; if (was !== g) g.note('    takes the initiative'); }
  else g.initiative = true;
  return venture(g, g.dungeon ? null : 'Undercity', ctx);
}

// "The Ring tempts you": the emblem's level goes up (to 4) and you choose a Ring-bearer — your best creature.
// Its abilities are read in combat (game.js combatPhase, table.js canBlock).
function ringTempts(g) {
  g.ringLevel = Math.min(4, (g.ringLevel || 0) + 1);
  g.ringTempted = (g.ringTempted || 0) + 1;   // T96: "the Ring has tempted you N or more times this game" (uncapped)
  const cands = g.bf.filter(o => g.isCreature(o));
  const pick = g.pilot.chooseRingBearer ? g.pilot.chooseRingBearer(g, cands) : cands[0];
  g.ringBearer = pick || null;
  g.ringTemptsTurn = g.turnKey;
  g.note(`    the Ring tempts you (level ${g.ringLevel})${pick ? ': ' + pick.def.name + ' is your Ring-bearer' : ''}`);
  g.emit('ring_tempts', { obj: pick || undefined, controller: 'you' });
  return true;
}

// "…equal to that card's mana value" / "its toughness": about the thing the effect before this one moved or removed.
// ── life (P14) ─────────────────────────────────────────────────────────────────────────────────────────────────
function rdLife(e, ctx) {
  if (e.rd && e.rd.form) return e.rd;
  const a = (ctx && ctx.rec && ctx.rec.a) || { text: (ctx && (ctx.abilityText || (ctx.spell && ctx.src && ctx.src.def.text))) || '' };
  return RL.read(e, a, ctx && ctx.src && ctx.src.def) || { form: 'unread', unread: String(e.text || '(no words)') };
}
/** A seat's game (this one, or an opponent's) or null for a goldfish opponent. */
function lifeGame(g, s) { return s === g ? g : s && s.game ? s.game : null; }
function lifeOf(g, s) { return s === g ? g.you.life : s.life; }
/** Gain / lose for one seat (you, or an opponent record). Returns the life gained / lost. */
function seatGain(g, s, n) { if (!(n > 0)) return 0; const h = lifeGame(g, s); if (h) return h.gainLife(n) || 0; if (!s.dead) { s.life += n; return n; } return 0; }
function seatLose(g, s, n) { if (!(n > 0)) return 0; if (s === g) return g.loseLife(n) || 0; const b = s.life; g.loseLifeOpp(s, n); return Math.max(0, b - s.life); }
/**
 * The players a life effect is about, in turn order from you (seats: this game or opponent records). The data's who, as
 * runList may have rewritten it (a chosen target player: 'you' / 'target_opponent'; "its controller" run as that player:
 * 'you'), else the reading's.
 */
function lifeSeats(g, e, ctx, rd, aimDefault) {
  const dw = rd.dw, w = e.target && e.target.who;
  // T75: "any number of target players each mill a card and lose 1 life": the players the mill before it chose on announcement
  // (read/mill.js sets e.rdTpOf), rechecked now
  if (e.rdTpOf) return ((ctx.tpMulti && ctx.tpMulti.get(e.rdTpOf)) || []).filter(p => playerLegal(g, p, ctx.src)).map(p => (p.self ? g : p.opp)).filter(s => s && !s.dead);
  // rewritten by runList; not when the reading names the controller / owner of the object the effect is about (K8: the data's
  // invented target player on "that creature's controller loses 3 life" (Foolish Fate) went to the first opponent)
  if (w !== dw && (w === 'you' || (w === 'target_opponent' && rd.who !== 'controller' && rd.who !== 'owner'))) return w === 'you' ? [g] : oppsFor(g, 'opp1');
  switch (rd.who) {
    case 'you': return [g];
    case 'opps': return g.livingOpps();
    case 'all': return [g].concat(g.livingOpps());
    case 'aim': return aimDefault === 'you' ? [g] : oppsFor(g, 'opp1');
    // T71: "any number of target players each lose 2 life" (Priest of Forgotten Gods): the players chosen as it went on the stack
    case 'target_players': if (!ctx.tpMulti || !ctx.tpMulti.has(e)) announceTargetPlayers(g, e, ctx, rd); return (ctx.tpMulti.get(e) || []).filter(p => playerLegal(g, p, ctx.src)).map(p => (p.self ? g : p.opp));
    case 'that': { const t = thatSeat(g, e, ctx, rd); return t ? [t] : []; }
    case 'controller': if (ctx.phantom && !ctx.removed && !ctx.thatController) return []; { const t = controllerSeat(g, ctx); return t ? [t] : []; }
    case 'owner': if (ctx.phantom && !ctx.removed && !ctx.thatController) return []; { const t = ownerSeat(g, ctx); return t ? [t] : []; }
    case 'opps_of_ctl': { const t = controllerSeat(g, ctx); return t ? [g].concat(g.livingOpps()).filter(s => s !== t) : []; }   // T79 (Bounty Board)
    default: return [];
  }
}
/** The amount for one seat: half / a third of its life (rounded as read), its life total, else the data's n. */
function lifeAmount(g, e, ctx, rd, s) {
  if (rd.amount === 'half' || rd.amount === 'third') { const v = lifeOf(g, s) / (rd.amount === 'half' ? 2 : 3); return Math.max(0, rd.up ? Math.ceil(v) : Math.floor(v)); }
  if (rd.amount === 'life') return Math.max(0, lifeOf(g, s));
  if (rd.amount === 'lost_way') return ctx.lifeLost || 0;
  if (rd.cap === 'victim') return ctx.dealtCapN || 0;   // T162: Drain Life: the damage dealt, each recipient's part capped (dealOne)
  // "…equal to the number of creatures they controlled that were destroyed this way" (Deadly Tempest): each player's own count
  if (e.n && e.n.kind === 'destroyed_way' && e.n.perPlayer) return F.quantity(g, e.n, Object.assign(Object.create(ctx), { diedFor: lifeGame(g, s) }), 0) || 0;
  let n = ctx.removed && !ctx.trigger ? refQty(e, ctx) : null;     // "Its controller gains life equal to its power" (Swords): as it last existed
  // P35d: "each opponent loses life equal to the life they lost this turn": that seat's own count
  if (n == null && !ctx.tpNow && s && e.n && typeof e.n === 'object') { const ra = require('./read/amount').read(e.n); const r0 = ra && ra.base ? require('./read/amount').read({ kind: 'variable', formula: ra.base }) : ra; if (r0 && ((r0.count === 'turn' && r0.whose === 'player') || r0.perPlayer)) n = F.quantity(g, e.n, Object.assign(Object.create(ctx), { tpNow: s === g ? { self: true } : { opp: s } }), 1); }
  if (n == null) n = F.quantity(g, e.n, ctx, 1);
  if (n == null) n = refQty(e, ctx);
  return n;
}
/** Set a seat's life total to v (119.5): it gains or loses the difference. */
function setLife(g, s, v) { const d = v - lifeOf(g, s); return d > 0 ? seatGain(g, s, d) : d < 0 ? -seatLose(g, s, -d) : 0; }
/** May the life of one seat go `up` (gain) / down now (119.7-119.8; "can't gain life", "can't lose life")? */
function lifeCan(g, s, up) { const h = lifeGame(g, s); if (!h) return !s.dead; return up ? !h.noGain() : !h.noLoss(); }

/** Does the seat `s` meet a lose_life reader's `oppIf` (read/lose_life.js)? null when there is nothing to judge it by. */
function oppIfOk(g, s, c, ctx) {
  const h = s === g ? g : lifeGame(g, s);
  if (c.didntDiscard) {
    if (!ctx.discardedBy || !h) return null;
    const xs = ctx.discardedBy.get(h) || [];
    const d = c.didntDiscard;
    return !xs.some(o => d.any || (d.nonland ? !o.def.isLand : d.type ? o.def.types.has(d.type) : true));
  }
  if (c.poisonMin != null) return ((s === g ? g.you.poison : s.poison) || 0) >= c.poisonMin;
  if (c.notControls) { if (!h) return null; const w = c.notControls; return !h.bf.some(o => !o.phasedOut && (F.hasSub(h, o, w) || o.def.types.has(w))); }
  return null;
}
function lifeOp(g, e, ctx) {
  const rd = rdLife(e, ctx);
  if (rd.unread) return ctx.announcing ? false : skip(g, ctx, 'life not read: ' + rd.unread);
  if (rd.form === 'replace' || rd.form === 'part') return false;           // Game#lifeAfter reads the mod; another effect does the rest
  if (rd.who === 'target_players' && ctx.announcing) { announceTargetPlayers(g, e, ctx, rd); return false; }   // T71
  if (ctx.announcing) return false;
  const label = cardName(ctx) || 'life';
  // "you may …" is asked by runList (read/optional.js askedByRun) when the words start so; otherwise here
  const may = what => !rd.may || ctx.mayAsked === e || (ctx.mayAskedRd && ctx.mayAskedRd === rd) || !g.pilot.chooseMay || !!g.pilot.chooseMay(g, ctx, what);
  switch (rd.form) {
    case 'gain': {
      // "then each player who drew a card this way gains 1 life" (Kwain): the players the draw before this recorded
      if (!!RB.flow(e.condition, 3) && ctx.drewWho) { const n = F.quantity(g, e.n, ctx, 1) || 0; for (const h of ctx.drewWho) seatGain(g, seatOfGame(g, h) || h, n); return ctx.drewWho.length > 0 && n > 0; }
      const seats = lifeSeats(g, e, ctx, rd, 'you');
      if (!seats.length) return false;
      if (!may('you may gain life')) return false;
      let any = false;
      for (const s of seats) { const n = lifeAmount(g, e, ctx, rd, s); if (n == null || !Number.isFinite(n)) return skip(g, ctx, 'life amount: ' + ((e.n && e.n.formula) || e.text || '')); ctx.amount = n; if (seatGain(g, s, n) > 0 || n > 0) any = true; }
      return any;
    }
    case 'lose': {
      const seats = lifeSeats(g, e, ctx, rd, 'opp');
      if (!seats.length) return false;
      if (!may(e.text || 'you may have them lose life')) return false;
      const handless = e.condition && !!RB.flow(e.condition, 4);     // "each opponent with no cards in hand loses 10 life" (Tinybones)
      const cant = e.condition && !!RB.flow(e.condition, 2);         // "Each opponent who can't loses 3 life" (Liliana, Waker of the Dead): ctx.couldntWho
      let any = false, lost = 0;
      for (const s of seats) {
        if (handless && (s === g ? g.you.hand.length : lifeGame(g, s) ? lifeGame(g, s).you.hand.length : s.hand) > 0) continue;
        if (cant && !(ctx.couldntWho || []).includes(s === g ? g : lifeGame(g, s))) continue;
        if (rd.oppIf) { const ok = oppIfOk(g, s, rd.oppIf, ctx); if (ok == null) return skip(g, ctx, 'which players: nothing recorded to judge it by'); if (!ok) continue; }
        const n = lifeAmount(g, e, ctx, rd, s);
        if (n == null || !Number.isFinite(n)) return skip(g, ctx, 'life amount: ' + ((e.n && e.n.formula) || e.text || ''));
        if (rd.unlessEither || ctx.punishEither) {   // T27: either way out, that player chooses (Table#punishInstead)
          const hg = s === g ? g : lifeGame(g, s);
          if (!g.table || !hg) return skip(g, ctx, 'lose life unless they sacrifice or discard: no table seat for that player');
          if (n > 0 && g.table.punishInstead(g, hg, n, rd.unlessEither || ctx.punishEither, ctx)) continue;
        }
        else if (rd.unlessDiscard && s !== g && g.oppDiscardsInstead(s, rd.unlessDiscard, n)) continue;
        if (rd.unlessSac && g.table && n > 0 && lifeGame(g, s) && g.table.sacInstead(g, g.opps.find(p => p.game === lifeGame(g, s)) || { game: lifeGame(g, s) }, rd.unlessSac.n === 'same' ? n : rd.unlessSac.n, rd.unlessSac.what, n, ctx)) continue;
        const k = seatLose(g, s, n); lost += k; if (n > 0) any = true;
      }
      ctx.amount = lost; ctx.lifeLost = lost;                          // "that much" / "the life lost this way" after it: what was really lost
      return any;
    }
    case 'drain': {
      const seats = lifeSeats(g, e, ctx, rd, 'opp');
      if (!may(e.text || 'you may drain')) return false;
      let lost = 0, said = 0;
      for (const s of seats) {
        const n = lifeAmount(g, e, ctx, rd, s);
        if (n == null || !Number.isFinite(n)) return skip(g, ctx, 'drain amount: ' + ((e.n && e.n.formula) || e.text || ''));
        said = said || n; lost += seatLose(g, s, n);
      }
      if (!seats.length) said = lifeAmount(g, e, ctx, Object.assign({}, rd, { amount: rd.amount === 'half' || rd.amount === 'third' || rd.amount === 'life' ? null : rd.amount }), g) || 0;
      // "you gain 1 life": the amount, once; "you gain life equal to the life lost this way" / "that much": what was really lost
      const k = rd.gain === 'lost' ? lost : said;
      ctx.amount = lost; ctx.lifeLost = lost;
      if (k > 0) g.gainLife(k);
      return lost > 0 || k > 0;
    }
    case 'pay': {
      // Paying life (119.4): only with at least that much life, never while it can't change; the payment is a loss of life.
      if (ctx.mayPay && rd.who === 'you') return !!ctx.mayPay.paid;            // "you may pay N life. If you do": runList paid it (mayPay)
      const s = lifeSeats(g, e, ctx, rd, 'you')[0];
      if (!s) return false;
      const n = lifeAmount(g, e, ctx, rd, s), h = lifeGame(g, s);
      if (n == null || !Number.isFinite(n)) return skip(g, ctx, 'life amount: ' + ((e.n && e.n.formula) || e.text || ''));
      const can = n <= 0 || (lifeOf(g, s) >= n && (!h || !h.lifeFrozen()));
      let yes = can;
      if (can && rd.may && n > 0) {
        if (h === g) yes = may('pay ' + n + ' life');
        else if (h && h.pilot.chooseMay) yes = !!h.pilot.chooseMay(h, ctx, 'pay ' + n + ' life');
        else yes = lifeOf(g, s) > n * 3;
      }
      if (!yes) { g.note(`    ${h ? h.name : 'opponent'} ${can ? 'does not pay' : "can't pay"} ${n} life`); return false; }
      if (n > 0) { if (h) h.loseLife(n, { pay: true }); else s.life -= n; g.note(`    ${h ? h.name : 'opponent'} pays ${n} life`); }
      ctx.amount = n;
      // T85: "you may pay X life, where X is that spell's mana value. If you do, … put X +1/+1 counters" (G'raha Tia, Tymna):
      // the X that follows is the X paid
      { const ra = e.n && e.n.rda; if (ctx.x == null && ((ra && ra.x && ra.from === 'words') || /\bpay X life, where X is\b/i.test(ctx.abilityText || ''))) ctx.x = n; }
      return true;
    }
    case 'any_amount': {
      // "You may pay any amount of life. If you do, draw that many cards." (Necrodominance): the pilot names it (the person, at a live table)
      const k = Math.max(0, Math.min(g.lifeFrozen() ? 0 : g.you.life, Math.floor(g.pilot.chooseLifeToPay ? g.pilot.chooseLifeToPay(g, ctx) : 0)));
      ctx.amount = k;
      if (k <= 0) { g.note('    pays no life'); return false; }
      g.loseLife(k, { pay: true }); g.note(`    pays ${k} life`);
      return true;
    }
    case 'set': {
      // "<player>'s life total becomes N" (119.5): each gains or loses the difference
      const seats = lifeSeats(g, e, ctx, rd, rd.who === 'aim' ? 'opp' : 'you');
      if (!seats.length) return false;
      if (!may('you may have your life total become that number')) return false;
      const lives = [g].concat(g.livingOpps()).map(s => lifeOf(g, s));
      let any = false;
      for (const s of seats) {
        let v;
        if (typeof rd.to === 'number') v = rd.to;
        else if (rd.to === 'start') v = START_LIFE;
        else if (rd.to === 'half_start') v = rd.up ? Math.ceil(START_LIFE / 2) : Math.floor(START_LIFE / 2);
        else if (rd.to === 'lowest') v = Math.min(...lives);
        else if (rd.to === 'highest') v = Math.max(...lives);
        else if (rd.to === 'n') { const h = lifeGame(g, s) || g; v = rd.who === 'all' && e.n && e.n.kind === 'count' ? F.quantity(h, { kind: 'count', of: Object.assign({}, e.n.of, { controller: 'you' }) }, Object.assign(Object.create(ctx), { src: ctx.src }), 0) : F.quantity(g, e.n, ctx, 0); }
        if (v == null || !Number.isFinite(v)) return skip(g, ctx, 'life total amount: ' + ((e.n && e.n.formula) || e.text || ''));
        const was = lifeOf(g, s);
        setLife(g, s, v);
        g.note(`    ${s === g ? g.name : lifeGame(g, s) ? lifeGame(g, s).name : 'opponent'}'s life total becomes ${v} (was ${was}, now ${lifeOf(g, s)})`);
        any = true;
      }
      return any;
    }
    case 'exchange': {
      // "Exchange life totals with target opponent" (Mirror Universe): each gains or loses the difference (119.5); if either
      // part can't happen, none of it does (701.12a)
      const o = oppsFor(g, 'opp1')[0];
      if (!o) return false;
      if (!may('you may exchange life totals')) return false;
      const a = g.you.life, b = lifeOf(g, o);
      if (a === b) return false;
      if (!lifeCan(g, g, b > a) || !lifeCan(g, o, a > b)) { g.note('    the life totals can\'t be exchanged'); return false; }
      setLife(g, g, b); setLife(g, o, a);
      g.note(`    exchange life totals: ${g.name} ${a} → ${g.you.life}, opponent ${b} → ${lifeOf(g, o)}`);
      return true;
    }
    case 'exchange_stat': {
      // "Exchange your life total with this creature's toughness" (Tree of Redemption); "target opponent's life total with
      // this creature's toughness" (Tree of Perdition); "… with Evra's power"
      const o = ctx.src;
      if (!o || o.zone !== 'battlefield' || !g.isCreature(o)) return false;
      const s = rd.who === 'you' ? g : oppsFor(g, 'opp1')[0];
      if (!s) return false;
      const ch = g.chars(o), stat = rd.stat === 'power' ? ch.power : ch.toughness, life = lifeOf(g, s);
      if (stat === life || !lifeCan(g, s, stat > life)) return false;
      if (rd.stat === 'power') o.setP = life; else o.setT = life;
      g.dirty();
      setLife(g, s, stat);
      g.note(`    exchange: life ${life} → ${lifeOf(g, s)}, ${o.def.name}'s ${rd.stat} ${stat} → ${life}`);
      return true;
    }
    case 'double': {
      // "Double target player's life total" (Beacon of Immortality): that player gains life equal to their life total
      const seats = lifeSeats(g, e, ctx, rd, 'you');
      let any = false;
      for (const s of seats) { const n = lifeOf(g, s); if (n > 0 && seatGain(g, s, n) > 0) any = true; }
      return any;
    }
    default: return skip(g, ctx, 'life form ' + rd.form + ' of ' + label);
  }
}
function refQty(e, ctx) {
  // "its power", "life equal to its toughness", "its power plus its toughness" (Phthisis): the object the effect before
  // acted on, as it last existed on the battlefield once it has left (608.2h)
  const f = String((e.n && e.n.formula) || '').trim().toLowerCase().replace(/^(?:life )?(?:equal to )?/, '');
  const T = '(?:that (?:card|creature|permanent)\'?s|its) (mana value|power|toughness)';
  const m = new RegExp('^' + T + '(?: plus ' + T + ')?$').exec(f);
  const o = (ctx.last && ctx.last[0]) || ctx.removed || null;
  if (m && !o && ctx.revealNone) return 0;      // P45: the reveal before found no card (an empty library): "its mana value" is 0
  if (!m || !o) return null;
  const one = k => {
    if (k === 'mana value') return o.def.mv;
    if (o.zone !== 'battlefield') { const v = k === 'power' ? o.lastPower : o.lastToughness; if (v != null) return Math.max(0, v); }
    if (o.zone === 'battlefield' && o.home) { const ch = o.home.chars(o); return Math.max(0, k === 'power' ? ch.power : ch.toughness); }
    return Math.max(0, (k === 'power' ? o.def.basePower : o.def.baseToughness) || 0);
  };
  return one(m[1]) + (m[2] ? one(m[2]) : 0);
}
const FOLLOW_OPS = new Set(['create_token', 'gain_life', 'search_library', 'lose_life']);
// "…you may pay {1} and 3 life. If you do, …" in a triggered or activated ability.
const MAY_PAY = /\b(?:you|its controller|that creature'?s controller) may pay ((?:\{[^}]+\})+)?(?: and )?(?:(\d+) life)?\.\s*(?:if|when) (?:you|they) do\b/i;
// T85: "you may pay X life, where X is its power. If you do, draw X cards" (Mask of Griselbrand) with no pay effect of its own
// in the data (only a branch on the words): X is the definition, paid as life (119.4), and the X that follows is that number.
const MAY_PAY_XLIFE = /\byou may pay X life, where X is ([^.]+)\.\s*if you do\b/i;
function mayPayXLife(g, ctx, list, m) {
  const out = { at: m.index, paid: false };
  const n = F.quantity(g, { kind: 'x', formula: 'X, where X is ' + m[1] }, ctx, null);
  if (n == null || !Number.isFinite(n)) { skip(g, ctx, 'life amount: X, where X is ' + m[1]); return out; }
  const can = n <= 0 || (g.you.life >= n && !g.lifeFrozen());
  const yes = can && (g.pilot.chooseMayPay ? !!g.pilot.chooseMayPay(g, ctx, { mana: null, life: n }) : g.pilot.chooseMay ? !!g.pilot.chooseMay(g, ctx, 'pay ' + n + ' life') : g.you.life > n + 10);
  if (!yes) { g.note(`    ${can ? 'does not pay' : "can't pay"} ${n} life`); return out; }
  if (n > 0) g.loseLife(n, { pay: true });
  g.note(`    pays ${n} life`);
  ctx.x = n; out.paid = true;
  return out;
}
function mayPay(g, ctx, list) {
  if (ctx.spell || !ctx.abilityText) return null;
  { const mx = MAY_PAY_XLIFE.exec(ctx.abilityText);
    const pays = es => (es || []).some(e => e && typeof e === 'object' && (e.op === 'lose_life' || e.op === 'pay_life' || pays([].concat(e.sub || [], e.then || [], e.else || []))));
    if (mx && !pays(list)) return mayPayXLife(g, ctx, list, mx); }
  const m = MAY_PAY.exec(ctx.abilityText);
  if (!m || (!m[1] && !m[2])) return null;
  const out = { at: m.index, paid: false };
  const cost = m[1] ? parseCost(m[1].toUpperCase()) : null, life = +m[2] || 0;
  // "Otherwise, you may pay {X}. When you do, …" (Rose Room Treasurer) is the other arm of a condition: runList reads it there.
  if (cost && cost.x && /\botherwise,\s*$/i.test(ctx.abilityText.slice(0, m.index))) return null;
  if (/\{E\}/i.test(m[1] || '')) return null;   // energy (107.14) is a player's counters: the remove_counter effect pays it (read/remove_counter.js form 'energy')
  if (cost && cost.x) return null;          // "you may pay {X}. If you do": the X is read by runList's branches (Relentless Dead, Well of Lost Dreams)
  // Live play: the person decides (and pays) for their own ability.
  if (g.pilot.chooseMayPay) {
    const plan = cost ? g.planPay(cost) : null;
    if ((cost && !plan) || (life && (g.you.life < life || g.lifeFrozen())) || !g.pilot.chooseMayPay(g, ctx, { mana: m[1] ? m[1].toUpperCase() : null, life })) return out;
    if (plan) g.pay(g.livePlan ? g.livePlan(cost, plan) : plan);
    if (life) g.loseLife(life, { pay: true });
    g.note(`    pays ${m[1] ? m[1].toUpperCase() : ''}${m[1] && life ? ' and ' : ''}${life ? life + ' life' : ''}`);
    out.paid = true;
    return out;
  }
  // Paying to untap a mana source is only worth it when the mana it makes exceeds the price (Mana Vault's {4} is not).
  if (cost && ctx.src && (list || []).every(e => e.op !== 'untap' || (e.target && e.target.object && e.target.object.or_self))
      && (list || []).some(e => e.op === 'untap') && (list || []).filter(e => e.op !== 'untap').length === 0
      && (ctx.src.def.manaAbilities || []).length && cost.mv >= 3) return out;
  const plan = cost ? g.planPay(cost) : null;
  if ((cost && !plan) || (life && (g.you.life <= life + 10 || g.lifeFrozen()))) return out;
  if (plan) g.pay(plan);
  if (life) g.loseLife(life, { pay: true });
  g.note(`    pays ${m[1] ? m[1].toUpperCase() : ''}${m[1] && life ? ' and ' : ''}${life ? life + ' life' : ''}`);
  out.paid = true;
  return out;
}
/** Does this effect come after the "may pay" sentence (so it only happens if the cost was paid)? */
function afterMayPay(e, ctx) {
  if (e.rdMay && e.rdMay.gates === 'cost' && e.rdMay.ifDo && e.rdMay.verb === 'pay') return true;   // P37: the effect's own words hang it on the payment ("you may pay {1}. If you do, create …")
  if (e.condition && !!RB.flow(e.condition, 7)) return true;
  const pos = e.text ? ctx.abilityText.toLowerCase().indexOf(String(e.text).toLowerCase().slice(0, 30)) : -1;
  return pos < 0 || pos > ctx.mayPay.at;
}

// Winter, Cynical Opportunist: exile cards with four or more card types among them from the graveyard, and put a
// permanent card from among them onto the battlefield (with a finality counter).
const WINTER = /exile any number of cards from your graveyard with four or more card types among them/i;
function winterReturn(g) {
  const gy = g.you.graveyard, best = gy.filter(o => o.def.isPermanent && !o.def.isLand).sort((x, y) => y.def.mv - x.def.mv)[0];
  if (!best || best.def.mv < 3) return false;
  const types = new Set(best.def.types), out = [best];
  for (const o of gy.filter(x => x !== best).sort((x, y) => (x.def.isPermanent ? 1 : 0) - (y.def.isPermanent ? 1 : 0) || x.def.mv - y.def.mv)) {
    if (types.size >= 4) break;
    const adds = [...o.def.types].filter(t => !types.has(t));
    if (adds.length) { adds.forEach(t => types.add(t)); out.push(o); }
  }
  if (types.size < 4) return false;
  for (const o of out) if (o !== best) g.move(o, 'exile');
  g.note(`    exile ${out.filter(o => o !== best).map(o => o.def.name).join(', ')}; ${best.def.name} returns to the battlefield with a finality counter`);
  g.move(best, 'battlefield');
  if (best.zone === 'battlefield') { best.counters = best.counters || {}; best.counters.finality = 1; }
  return true;
}

// Braids, Arisen Nightmare: sacrifice something cheap; each opponent either sacrifices a permanent sharing a type
// with it or loses 2 life and hands you a card.
function braidsEnd(g, ctx, list) {
  if (!g.table) return false;
  // Each sentence runs in its own coverage frame (engine2/sim/coverage.js), credited only for what it really did.
  const part = (e, fn) => { const fr = e && COV.COV.on ? COV.enter(g, e, ctx) : null; let r = false; try { r = fn(); ctx.prevDid = !!r; } finally { if (fr) COV.leave(fr, ctx); } return r; };
  const branch = list && list[1] && list[1].op === 'branch' ? list[1] : null, sub = (branch && branch.sub) || [];
  const KINDS = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker'];
  let pick = null, kinds = [];
  // "You may sacrifice an artifact, creature, enchantment, land, or planeswalker": any of yours (Braids too); the person is asked.
  const did = part(list && list[0], () => {
    const mine = g.bf.filter(o => o.zone === 'battlefield' && KINDS.some(t => o.def.types.has(t)));
    pick = mine.length ? g.pilot.chooseMaySacrifice(g, mine, ctx.src, { why: 'braids' }) : null;
    if (!pick || !mine.includes(pick)) return false;
    kinds = KINDS.filter(t => pick.def.types.has(t));     // its card types as it last existed (608.2h)
    return g.sacrifice(pick);
  });
  if (!did) return false;
  part(branch, () => {
    // "If you do, each opponent may sacrifice a permanent of their choice that shares a card type with it": in turn order (101.4),
    // then all at once. "For each opponent who doesn't, that player loses 2 life and you draw a card."
    const answers = [];
    for (const p of g.livingOpps()) {
      const og = p.game, cands = og.bf.filter(o => kinds.some(t => o.def.types.has(t)));
      const s = cands.length ? og.pilot.chooseMaySacrifice(og, cands, ctx.src, { why: 'braids_answer', kinds, shares: pick }) : null;
      answers.push({ p, s: s && cands.includes(s) ? s : null });
    }
    part(sub[0], () => { let n = 0; for (const a of answers) if (a.s && a.p.game.sacrifice(a.s)) { n++; g.note(`    ${a.p.game.name} sacrifices ${a.s.def.name}`); } else a.s = null; return n > 0; });
    const lost = answers.filter(a => !a.s);
    part(sub[1], () => { for (const { p } of lost) { g.loseLifeOpp(p, 2); g.note(`    ${p.game.name} does not sacrifice and loses 2 life`); } return lost.length > 0; });
    part(sub[2], () => { if (!lost.length) return false; g.note(`    draw ${lost.length}`); g.draw(lost.length); return true; });
    g.table.settle();
    return true;
  });
  return true;
}

const OPT = require('./read/optional');   // P37: optional effects, one field
const EMBLEMS_READ = GA.EMBLEMS_READ;   // the emblems the kernel reads (read/grant_ability.js)
// ── damage (P6): what read/damage.js read into e.rd, dealt (CR 120) ─────────────────────────────────────────────────
const RRC = require('./read/remove_counter');
const RDMG = require('./read/damage');
const dmgRead = (e, ctx) => (e.rd && e.rd.form ? e.rd : RDMG.read(e, ctx && ctx.rec ? ctx.rec.a : { text: ctx && ctx.abilityText }, (ctx && ctx.src && ctx.src.def) || {}, ctx && ctx.trigger ? 'triggered' : 'static', null, String((ctx && ctx.abilityText) || '').toLowerCase(), null, ''));
// One key per target of an effect with several (slot 0 is the effect itself: Redirect Lightning, the stack display and
// fizzles read it); a key per effect for the creature that deals the damage when that is a target of its own (Ram Through).
const DMG_SLOTS = new WeakMap(), DMG_SRC = new WeakMap();
function dmgSlot(e, i) { if (!i) return e; let a = DMG_SLOTS.get(e); if (!a) DMG_SLOTS.set(e, a = []); return a[i] || (a[i] = Object.create(e)); }
function dmgSrcKey(e) { let k = DMG_SRC.get(e); if (!k) DMG_SRC.set(e, k = { op: 'damage_source', of: e }); return k; }
/** A player pick ({ self } | { opp }) for the game `h` seen from `g`. */
const pickOf = (g, h) => (!h ? null : h === g ? { self: true } : (g.opps.find(p => p.game === h) ? { opp: g.opps.find(p => p.game === h) } : null));
/** The Game a player pick means. */
const gameOf = (g, p) => (!p ? null : p.self ? g : p.opp ? (p.opp.game || p.opp) : null);

/** What deals the damage (120.1): one source, or several ("each creature you control deals damage equal to its power"). */
function dmgSources(g, e, rd, ctx) {
  const ev = ctx.evt && ctx.evt.obj;
  switch (rd.from) {
    case 'self': return ctx.src ? [ctx.src] : [];
    case 'evt': return ev && ev.def ? [ev] : [];
    case 'host': { const h = ctx.src && ctx.src.attachedTo; return h && h.def ? [h] : ev && ev.def ? [ev] : []; }
    case 'prev': return ctx.dmgFrom && ctx.dmgFrom.length ? ctx.dmgFrom : ctx.src ? [ctx.src] : [];
    case 'last': return (ctx.last || []).filter(o => o && o.def).slice(0, 1);
    case 'chosen': return ctx.chosen && ctx.chosen.def ? [ctx.chosen] : [];
    case 'each_src': {
      const fe = rd.fromEach || {}, all = g.bf.concat(g.table ? g.foreignBf() : []);
      if (fe.those) return (ctx.last || ctx.those || []).filter(o => o && o.zone === 'battlefield');
      const f = { types: fe.types, sub: fe.subs && fe.subs.length ? fe.subs : undefined, text: fe.text || null };
      return (fe.mine ? g.bf : all).filter(o => !(fe.other && o === ctx.src) && F.matches(o.home || g, f, o, ctx.src));
    }
    case 'aim_prev': {
      // "…target creature you control, then it deals damage …": what the effect before it targeted, still there
      const k = rd.srcEff, ps = (k && ctx.picked && ctx.picked.get(k)) || [];
      return ps.filter(o => o && o.def && o.zone === 'battlefield').slice(0, 1);
    }
    case 'aim_own': case 'aim': {
      // a target creature (601.2c: chosen with the spell's other targets, before them); gone or illegal on resolution: it deals nothing
      const key = dmgSrcKey(e), fa = rd.fromAim || {};
      const pw = o => Math.max(0, (o.home || g).chars(o).power);
      const fits = o => (fa.kind ? (fa.kind === 'permanent' || o.def.types.has(fa.kind)) : (o.home || g).isCreature(o)) && (!fa.sub || fa.sub === 'creature' || F.hasSub(o.home || g, o, fa.sub));
      const cands = () => (fa.mine ? g.bf : fa.theirs ? g.foreignBf() : g.bf.concat(g.table ? g.foreignBf() : [])).filter(o => fits(o) && ((o.home || g) === g || legalTarget(g, o, ctx))).sort((a, b) => pw(b) - pw(a));
      const n = fa.n || 1;
      const picks = chosen(g, key, ctx, () => {
        const cs = cands();
        if (!cs.length) return [];
        // the AI: its strongest (its own) / the biggest of theirs (an opponent's creature dealing damage to itself)
        if (g.pilot.chooseAnyTarget || g.isHuman) return g.pilot.chooseCreatures(g, cs, n, 'bite', ctx).slice(0, n);
        return cs.slice(0, n);
      });
      if (ctx.announcing) { if (ctx.picked.has(key)) ctx.announced.add(key); return ctx.picked.get(key) || []; }
      return picks || [];                             // (announcing too: the targets after it are chosen knowing which creature deals it)
    }
    default: return [];
  }
}

/** How much damage `src` deals: the data's amount with "it"/"its" being that source, or what the part before it counted. */
function dmgAmount(g, e, rd, ctx, src, pl) {
  if (rd.amount === 'that_much') {
    const v = rd.muchFrom === 'evt' ? (ctx.evt && ctx.evt.amount != null ? ctx.evt.amount : ctx.amount) : (ctx.amount != null ? ctx.amount : ctx.evt && ctx.evt.amount);
    if (v != null) return v;
  }
  if (rd.amount === 'choice') {
    // "…deals an amount of damage of your choice to you and target creature" (Volcano Hellion): one number for the sentence
    if (ctx.dmgChoice != null) return ctx.dmgChoice;
    const objs = ctx.picked ? [...ctx.picked.values()].flat().filter(o => o && o.def && o.zone === 'battlefield') : [];
    const k = g.pilot.chooseDamageAmount ? g.pilot.chooseDamageAmount(g, ctx, { src, targets: objs }) : 0;
    return (ctx.dmgChoice = Math.max(0, Math.floor(+k || 0)));
  }
  if (rd.amount === 'energy') {
    // "…then you may pay any amount of {E}. It deals that much damage" (Galvanic Discharge): paid once, as it resolves
    if (ctx.energyPaid != null) return ctx.energyPaid;
    const pc = g.you.pcounters = g.you.pcounters || {}, have = pc.energy || 0;
    const tgt = ((ctx.dmgAimed || [])[0] || {}).pick;
    let k = have > 0 && g.pilot.chooseEnergyPay ? g.pilot.chooseEnergyPay(g, have, ctx, { target: tgt && tgt.obj, src }) : 0;
    k = Math.max(0, Math.min(have, Math.floor(+k || 0)));
    if (k) { pc.energy = have - k; g.note(`    pays ${k} energy`); g.dirty(); }
    return (ctx.energyPaid = k);
  }
  if (rd.amount === 'hand') { const h = rd.handOf === 'you' ? g : pl ? gameOf(g, pl) : null; if (h && h.you) return h.you.hand.length; }   // (no game for that player: the formula, below)
  if (rd.amount === 'twice' || rd.amount === 'count') { const c3 = Object.create(ctx); if (src && src !== ctx.src) c3.src = src; if (pl !== undefined) c3.tpNow = pl; const v = F.quantity(g, { kind: 'count', of: rd.count }, c3, null); return v == null ? null : (rd.amount === 'twice' ? 2 : 1) * v; }
  if (rd.amount === 'stat') {
    // its power (the source's), that creature's (the event's object, or the target before it): as it last existed (608.2h)
    const o = rd.statOf === 'amassed' ? ctx.amassed : rd.statOf === 'sac' ? ctx.sacrificed || (ctx.last || [])[0] : rd.statOf === 'src' ? src : rd.statOf === 'aim' ? ((rd.after && ctx.picked && ctx.picked.get(rd.after)) || [])[0] : ctx.evt && ctx.evt.obj;
    if (!o || !o.def) return null;
    if (o.zone === 'battlefield') return Math.max(0, (o.home || g).chars(o)[rd.stat]);
    return Math.max(0, o.lkiPT ? o.lkiPT[rd.stat] : rd.stat === 'power' ? o.def.basePower || 0 : o.def.baseToughness || 0);
  }
  if (rd.amount === 'sac') {
    // "…equal to the sacrificed creature's power" (Fling): as it last existed on the battlefield (608.2h)
    const o = ctx.sacrificed || (ctx.src && ctx.src.sacrificedFor) || null;
    if (!o) return null;
    if (o.zone === 'battlefield') return Math.max(0, (o.home || g).chars(o)[rd.stat]);
    return Math.max(0, o.lkiPT ? o.lkiPT[rd.stat] : rd.stat === 'power' ? o.def.basePower || 0 : o.def.baseToughness || 0);
  }
  if (rd.amount === 'power' || (!e.n && src)) return src ? Math.max(0, (src.home || g).chars(src).power) : null;
  const c2 = Object.create(ctx);
  if (src && src !== ctx.src) c2.src = src;
  if (pl !== undefined) c2.tpNow = pl;              // "…to each player equal to the number of creatures they control": that player
  return F.quantity(g, e.n, c2, 1);
}

/** Can `o` be dealt damage at all (a creature, planeswalker or battle on the battlefield)? */
const damageable = (g, o) => !!o && o.zone === 'battlefield' && ((o.home || g).isCreature(o) || o.def.types.has('planeswalker') || o.def.types.has('battle'));
/** Does the permanent `o` fit the kinds an aim allows ("target creature or planeswalker")? */
function aimFits(g, a, o, src) {
  const h = o.home || g;
  const kind = (a.creature && h.isCreature(o)) || (a.planeswalker && o.def.types.has('planeswalker')) || (a.battle && o.def.types.has('battle'));
  if (!kind) return false;
  if (!a.filter) return true;
  const f = Object.assign({}, a.filter, { controller: null });
  if (a.filter.controller === 'you' && h !== g) return false;
  if (a.filter.controller === 'opp' && h === g) return false;
  try { return F.matches(g, f, o, src) !== false; } catch (_) { return false; }
}

/**
 * The targets of a damage effect, chosen as it goes on the stack (601.2c): permanents in ctx.picked, players in ctx.anyPick
 * (ctx.tpPick for "target player / opponent" alone), one key per target (dmgSlot). Divided damage (601.2d): the amounts are
 * chosen with the targets, at least 1 each (ctx.dmgSplit). Returns [{ pick, n? }] still legal on resolution, or null while
 * announcing.
 */
function dmgAims(g, e, rd, ctx, srcs) {
  const a = rd.aim, T = g.table, src = srcs[0] || ctx.src;
  const x = ctx.x != null ? ctx.x : ctx.src && ctx.src.xPaid != null ? ctx.src.xPaid : 0;
  // T29: "any number of targets" with a cost for each target beyond the first (Fireball, 601.2f): as many as were paid for
  const paidN = a.n === 'any' && ctx.src && ctx.src.striveTargets ? ctx.src.striveTargets : 0;
  const N = a.n === 'x' ? Math.max(0, x) : a.n === 'kicked' ? 1 + ((ctx.src && ctx.src.kicked) || 0) : paidN ? paidN : a.n === 'any' ? 99 : (a.n || 1);
  const min = a.n === 'kicked' || paidN ? N : Math.min(a.min != null ? a.min : N, N);
  const players = !!a.player, perms = !!(a.creature || a.planeswalker || a.battle);
  // T144: a target the effect's own filter narrows to one player's permanents (read/repeat_for_each.js per_opp: "for each
  // opponent, ~ deals 3 damage to up to one target creature that player controls"): only that player's
  const tp = e.target && e.target.object && e.target.object.pred, predOk = o => !tp || !!tp(g, o, ctx.src);
  const permCands = () => (T ? T.games.filter(h => !h.eliminated).flatMap(h => h.bf) : g.bf).filter(o => predOk(o) && (o !== src && aimFits(g, a, o, ctx.src) && legalTarget(g, o, ctx) || (o === src && a.creature && !a.another && rd.to === 'aim' && aimFits(g, a, o, ctx.src) && legalTarget(g, o, ctx))));
  const playerCands = () => (a.player === 'opps' ? g.livingOpps().map(p => ({ opp: p })) : [{ self: true }].concat(g.livingOpps().map(p => ({ opp: p })))).filter(p => !T || playerLegal(g, p, ctx.src));   // a goldfish opponent has no game to ask
  const read = () => {
    const out = [];
    for (let i = 0; i < 99; i++) {
      const k = dmgSlot(e, i), po = ctx.picked && ctx.picked.get(k), pp = (ctx.anyPick && ctx.anyPick.get(k)) || (ctx.tpPick && ctx.tpPick.get(k));
      if (!po && pp === undefined && !(ctx.announced && ctx.announced.has(k))) break;
      const split = ctx.dmgSplit && ctx.dmgSplit.get(e);
      if (pp && (pp.opp || pp.self)) { if (playerLegal(g, pp, ctx.src)) out.push({ pick: pp, n: split ? split[i] : undefined }); }
      else if (pp && pp.obj) { if (legalTarget(g, pp.obj, ctx)) out.push({ pick: { obj: pp.obj }, n: split ? split[i] : undefined }); }
      else if (po && po.length) { for (const o of po) if (legalTarget(g, o, ctx)) out.push({ pick: { obj: o }, n: split ? split[i] : undefined }); }
    }
    return out;
  };
  if (!ctx.announcing && ctx.announced && ctx.announced.has(e)) return read();
  // choose now (as it goes on the stack, or on the spot with no stack: a goldfish)
  let picks = [];
  const amount = rd.divided ? dmgAmount(g, e, rd, ctx, src) : null;
  if (N === 1 && g.pilot.chooseAnyTarget && T && (players && perms || !players)) {
    // the person (or a test's pilot): one target of any kind the words allow
    // T106: "any other target" (aim.another) is any target but the source dealing the damage (Pain for All's enchanted creature)
    const p = g.pilot.chooseAnyTarget(g, ctx, { n: amount, text: '', playersOnly: !perms, who: a.player === 'opps' ? 'target_opponent' : players ? 'any' : 'creature', filter: a.filter || null, aim: a, exclude: a.another ? src : null });
    if (p && p.obj && ((a.another && p.obj === src) || !predOk(p.obj) || !(aimFits(g, a, p.obj, ctx.src) && legalTarget(g, p.obj, ctx)))) picks = [];
    else if (p && (p.opp || p.self) && !(players && playerLegal(g, p, ctx.src) && (a.player !== 'opps' || p.opp))) picks = [];
    else if (p) picks = [p];
  } else if (players && !perms && N === 1) {
    // "target player" / "target opponent": the player (chosenPlayer: the AI aims at the opponent it is after; the person picks)
    if (!T) { const o = g.targetOpp(); return o ? [{ pick: { opp: o } }] : []; }
    const p = chosenPlayer(g, e, ctx, () => { const o = g.targetOpp(); return o ? { opp: o } : null; });
    if (ctx.announcing) return null;
    const q = p === undefined ? (g.targetOpp() ? { opp: g.targetOpp() } : null) : p;      // nothing announced (a trigger run on the spot): the AI's opponent
    return q && playerLegal(g, q, ctx.src) ? [{ pick: q }] : [];
  } else if (!players && T && !rd.divided) {
    // permanents only: the AI takes what this much damage kills (chooseEnemyTargets); the person is asked
    const legal = () => permCands().filter(o => (o.home || g) !== g || a.filter && a.filter.controller === 'you');
    const per = amount != null ? amount : dmgAmount(g, e, rd, ctx, src);
    const lethal = o => { const h = o.home || g; if (per == null) return true; if (h.isCreature(o)) return h.chars(o).toughness - (o.damage || 0) <= per || (!!src && g.srcKw(src).has('deathtouch') && per > 0); return ((o.counters || {}).loyalty || (o.counters || {}).defense || 0) <= per; };
    const cands = legal().filter(lethal);
    picks = (g.pilot.chooseEnemyTargets(g, cands, Math.min(N, 99), 'damage', () => (g.isHuman ? permCands() : legal())) || []).slice(0, N).map(o => ({ obj: o }));
  } else if (g.pilot.chooseDamageTargets) {
    // (T27: the amount each target is dealt, divided or not: "deals 2 damage to each of up to two targets" (Chandra, Hope's
    // Beacon) aims at what that much kills; it was passed only for divided damage, so the AI never aimed at a creature. One target
    // keeps the AI's old aim, the player: the sparring games and their tests are built on it)
    picks = g.pilot.chooseDamageTargets(g, ctx, { aim: a, n: N, min, amount: amount != null ? amount : N > 1 ? dmgAmount(g, e, rd, ctx, src) : null, divided: rd.divided, cands: (perms ? permCands().map(o => ({ obj: o })) : []).concat(players ? playerCands() : []), src }) || [];
  }
  if (!T) return picks.map(p => ({ pick: p }));
  // T162: the flagbearer rule (flagRuleOn): a damage target list with no Flagbearer in it, while one is a legal target, gets one
  // (the person chooses which; the AI an opponent's first): the only target, or in place of the last
  if (ctx.announcing && perms && picks.filter(Boolean).length && !picks.some(p => p && p.obj && isFlag(p.obj, g)) && flagRuleOn(g)) {
    const fl = permCands().filter(o => isFlag(o, g));
    if (fl.length) {
      let f = null;
      if (g.isHuman && g.pilot.chooseEnemyTargets) f = ([].concat(g.pilot.chooseEnemyTargets(g, fl, 1, 'damage: must target a Flagbearer', () => fl) || [])).find(o => fl.includes(o)) || null;
      if (!f) f = fl.slice().sort((x, y) => (g.isForeign(y) ? 1 : 0) - (g.isForeign(x) ? 1 : 0))[0];
      picks = picks.filter(Boolean); picks[Math.min(picks.length, N) - 1] = { obj: f };
      g.note(`    must target a Flagbearer: ${f.def.name}`);
    }
  }
  // record them, one key per target
  picks = picks.filter(Boolean).slice(0, N);
  // P36: a target the words require (not "up to") must be chosen while one is legal (601.2c, 603.3d): Flametongue Kavu with
  // only itself on the battlefield targets itself. The AI then takes the least bad: an opponent's, then a player, then its own.
  if (!picks.length && min > 0 && !g.isHuman && ctx.announcing) {
    const c = (perms ? permCands().map(o => ({ obj: o })) : []).concat(players ? playerCands() : []);
    const rank = p => (p.obj ? (g.isForeign(p.obj) ? 0 : 3) : p.opp ? 1 : 2);
    if (c.length) picks = [c.sort((x, y) => rank(x) - rank(y))[0]];
  }
  ctx.picked = ctx.picked || new Map(); ctx.announced = ctx.announced || new Set();
  picks.forEach((p, i) => {
    const k = dmgSlot(e, i);
    if (p.obj) { ctx.picked.set(k, [p.obj]); notePick(p.obj, ctx); if (players) (ctx.anyPick = ctx.anyPick || new Map()).set(k, { obj: p.obj }); }
    else { (ctx.anyPick = ctx.anyPick || new Map()).set(k, p); (ctx.tpPick = ctx.tpPick || new Map()).set(k, p); }   // a player: also where "target player" picks are kept
    ctx.announced.add(k);
  });
  if (!picks.length) ctx.announced.add(e);
  if (rd.divided === 'choose' && picks.length) {
    const n = amount != null ? amount : 0, shown = picks.map(p => (p.obj ? p.obj : gameOf(g, p)));
    const lethalFirst = () => {
      // the AI: enough to kill each creature it aimed at, in order, the rest on the last (a player, if one)
      const out = picks.map(() => 1); let left = n - picks.length;
      picks.forEach((p, i) => { if (p.obj && left > 0) { const h = p.obj.home || g, need = Math.max(1, h.isCreature(p.obj) ? h.chars(p.obj).toughness - (p.obj.damage || 0) : ((p.obj.counters || {}).loyalty || 1)); const add = Math.min(left, need - 1); out[i] += add; left -= add; } });
      out[out.length - 1] += Math.max(0, left);
      return out;
    };
    let split = n >= picks.length && g.pilot.chooseDistribution ? g.pilot.chooseDistribution(g, shown, n, ctx.src, 'damage') : null;
    if (!(Array.isArray(split) && split.length === picks.length && split.every(v => Number.isInteger(v) && v >= 1) && split.reduce((s, v) => s + v, 0) === n)) split = n >= picks.length ? lethalFirst() : picks.map((p, i) => (i < n ? 1 : 0));
    (ctx.dmgSplit = ctx.dmgSplit || new Map()).set(e, split);
  }
  if (ctx.announcing) return null;
  return read();
}

/** The player a ref ('evt', 'evt_ctl', …) names, as a pick, or null. */
function dmgPlayerRef(g, e, rd, ctx) {
  const ev = ctx.evt || {}, src = ctx.src;
  switch (rd.player) {
    // P55e (506.2, 508.1b): "the player or planeswalker it's attacking": what the attacking creature (the event's, else the
    // source) was declared to attack; never the attacking player itself
    case 'attacked': {
      const att = ev.obj && ev.obj.attacking ? ev.obj : src, h = att && (att.home || g);
      const w = h && h.walkerPlan && h.walkerPlan.get(att);
      if (w && w.zone === 'battlefield') return { obj: w };
      const p = h && h.attackPlan && h.attackPlan.get(att), pg = (p && p.game) || (att && att.defending && att.defending.game);
      if (pg && pg !== h) return pickOf(g, pg);
      const t = thatOppOf(g, ctx); return t && !t.dead ? { opp: t } : null;   // the event's attacked player (a trigger fired with it)
    }
    case 'evt': case 'defending': case 'attacked': {
      // "Target player discards a card. ~ deals damage to that player …" (Hellhole Rats): the player the ability targeted
      // (runList ctx.tpNow, the target followed from the effect before it), not the event's
      if (rd.player === 'evt' && ctx.tpNow && !ctx.announcing) return ctx.tpNow;
      // T148: a block trigger's "defending player" (block-events.js evt.dg, the blocker's controller): the event's controller
      // field is the trigger controller's side there, never the defending player (Tormentor's Helm, Simian Sling)
      if (rd.player === 'defending' && ev.dg && ev.dg !== g && !ev.opp && (ev.side === 'block' || ev.side === 'blocked')) { const p = pickOf(g, ev.dg); if (p && !(p.opp && p.opp.dead)) return p; }
      const t = thatOppOf(g, ctx); if (t && !t.dead) return { opp: t };
      if (ev.player && ev.player.you) return pickOf(g, ev.player);
      if (ev.controller === 'you' || ev.player === g) return { self: true };
      if (g.thatOpp && !g.thatOpp.dead) return { opp: g.thatOpp };
      return null;
    }
    case 'evt_ctl': { const o = ev.obj; if (o && o.home) return pickOf(g, o.home); if (o && o.oppOwned && o.opp) return { opp: o.opp }; const t = thatOppOf(g, ctx); return t ? { opp: t } : ev.controller === 'you' ? { self: true } : null; }
    // aim_ctl in a delayed trigger (Searing Blood: "when that creature dies this turn"): that creature's controller
    case 'aim_ctl': { const p = rd.after && ctx.picked && ctx.picked.get(rd.after); const o = (p && p[0]) || (ctx.evt && ctx.evt.obj); return o && o.home ? pickOf(g, o.home) : null; }
    case 'host_ctl': { const h = src && src.attachedTo; return h && h.home ? pickOf(g, h.home) : null; }
    case 'enchanted': { const p = src && src.enchantsPlayer; return p ? pickOf(g, p) : null; }
    case 'owner': { const o = ev.obj || (src && src.attachedTo); return o && o.ownerCard ? pickOf(g, o.ownerCard.h) : o && o.home ? pickOf(g, o.home) : null; }
    case 'src_ctl': { const s = ev.src || ev.source; return s && s.home ? pickOf(g, s.home) : null; }
    case 'chosen': { const p = (src && (src.chosenPlayer || src.chosenOpp)) || ctx.chosenPlayer; return p ? (p.game ? { opp: p } : p.you ? pickOf(g, p) : null) : null; }
    default: return null;
  }
}

/**
 * Deal `n` damage from `src` to one recipient (120.3): a player ({ self } / { opp }) or a permanent ({ obj }). The damage is
 * dealt by the source (its lifelink, deathtouch, infect, wither apply: Game#damageCreature / damageOpp / damageYou /
 * damagePermanent). Returns the damage dealt.
 */
// T5 excess damage (120.4a): what was left before lethal on a creature (1 with deathtouch, read after: the damage's source) or a
// planeswalker's loyalty; what was dealt beyond it is ctx.excessDealt ("If excess damage was dealt to a permanent this way",
// Bottle-Cap Blast)
function exPre(h, o) { return h.isCreature(o) ? { cr: true, left: Math.max(0, h.chars(o).toughness - (o.damage || 0)) } : o.def.isPlaneswalker ? { cr: false, left: Math.max(0, (o.counters || {}).loyalty || 0) } : null; }
function exPost(pre, d, ctx, g, src) {
  if (pre && d > 0 && ctx) { const need = pre.cr && pre.left > 0 && src && g.srcKw && g.srcKw(src).has('deathtouch') ? 1 : pre.left; if (d > need) ctx.excessDealt = (ctx.excessDealt || 0) + (d - need); }
  return d;
}
function dealOne(g, src, p, n, rd, ctx) {
  if (!(n > 0) || !p) return 0;
  const xNow = ctx && (ctx.x != null ? ctx.x : ctx.src && ctx.src.xPaid);
  const info = { src, damage: true, noPrevent: !!rd.noPrevent || (rd.noPreventX != null && xNow >= rd.noPreventX) };   // T24: Banefire's X >= 5
  const by = src && ctx && src !== ctx.src && src.def ? src.def.name + ' deals ' : '';   // another object is the source (Ram Through's creature): say which
  // T162: "you gain life equal to the damage dealt, but not more life than the player's life total before the damage was dealt,
  // the planeswalker's loyalty before the damage was dealt, or the creature's toughness" (Drain Life): ctx.dealtCapN adds, per
  // recipient, the damage dealt capped by that recipient's life / loyalty before it, or its toughness (read/gain_life.js rd.cap)
  const capOf = p.self ? Math.max(0, g.you.life) : p.opp ? Math.max(0, lifeOf(g, p.opp)) : p.obj ? ((p.obj.home || g).isCreature(p.obj) ? Math.max(0, (p.obj.home || g).chars(p.obj).toughness) : p.obj.def.isPlaneswalker ? Math.max(0, (p.obj.counters || {}).loyalty || 0) : 0) : 0;
  const dealt = (who, d) => { if (d > 0 && ctx) { (ctx.dealtTo = ctx.dealtTo || []).push(who); ctx.dealtCapN = (ctx.dealtCapN || 0) + Math.min(d, capOf); } return d; };   // P33f: "if a player / a Dinosaur is dealt damage this way" (filter.js evalRd 'way')
  if (p.self) { if (g.eliminated) return 0; g.note(`    ${by}${n} damage to ${g.name}`); return dealt(g, g.damageYou(n, src, info)); }
  if (p.opp) { if (p.opp.dead) return 0; return dealt(p.opp, g.damageOpp(p.opp, n, info)); }
  const o = p.obj, h = o && (o.home || g);
  if (!o || !h || !damageable(g, o)) return 0;
  const k = g.modDamage(n, src, { perm: true, own: h === g, obj: o });
  g.note(`    ${by}${k} damage to ${h === g ? '' : h.name + "'s "}${o.def.name}`);
  // T5 excess damage (120.4a): beyond lethal damage on a creature (1 with deathtouch) or the loyalty a planeswalker has (ctx.excessDealt:
  // "If excess damage was dealt to a permanent this way", Bottle-Cap Blast)
  if (h.isCreature(o)) { if (rd.dieExile || ctx.dieExile) o.exileIfDies = g.table ? g.table.turnId() : g.turnKey; (ctx.damaged = ctx.damaged || []).push(o); const pre = exPre(h, o); return dealt(o, exPost(pre, g.damageCreature(o, k, src, info), ctx, g, src)); }
  if ((rd.dieExile || ctx.dieExile) && o.def.isPlaneswalker) o.exileIfDies = g.table ? g.table.turnId() : g.turnKey;   // K5: "if that creature or planeswalker would die this turn" (dies: 700.4)
  { const pre = exPre(h, o); return dealt(o, exPost(pre, g.damagePermanent(o, k, src, info), ctx, g, src)); }
}

function dealDamage(g, e, ctx) {
  const rd = dmgRead(e, ctx);
  if (rd.form === 'excess') return !!ctx.dmgDid;   // dealt by the damage effect before it (what it did is what this did)
  if (rd.form === 'part') return !!ctx.dmgDid;
  if (rd.unread) return skip(g, ctx, 'damage not read: ' + rd.unread);
  if (rd.form === 'replace') {
    // a spell's or ability's "If a source you control would deal damage this turn, it deals double that damage instead"
    // (Insult, Quest for Pure Flame): a replacement until end of turn (or until your next turn) on this player's damage
    if (ctx.announcing || !rd.mod) return false;
    const T = g.table, m = Object.assign({}, rd.mod, { obj: ctx.src || null, temp: true, until: rd.mod.turn === 'next' ? 'next' : (T ? T.turnId() : g.turnKey), seq: g.turnSeq || 0 });
    (g.turnDamageMods = g.turnDamageMods || []).push(m);
    g.note(`    ${cardName(ctx)}: damage ${rd.mod.mult > 1 ? (rd.mod.mult === 2 ? 'doubled' : 'tripled') : 'plus ' + rd.mod.add} ${rd.mod.turn === 'next' ? 'until your next turn' : 'this turn'}`);
    return true;
  }
  const T = g.table;
  const srcs = dmgSources(g, e, rd, ctx);
  // the targets (and the creature dealing it, when that is a target) are chosen as it goes on the stack
  if (rd.to === 'aim') { const r = dmgAims(g, e, rd, ctx, srcs); if (ctx.announcing) return false; ctx.dmgAimed = r; }
  if (rd.to === 'each' && rd.each && rd.each.ofAim) {
    const p = chosenPlayer(g, e, ctx, () => { const o = g.targetOpp(); return o ? { opp: o } : null; });
    if (ctx.announcing) return false;
    ctx.dmgOfAim = p === undefined ? (g.targetOpp() ? { opp: g.targetOpp() } : null) : p;
  }
  if (ctx.announcing && !(rd.to === 'same' && rd.divided)) return false;
  // "…excess damage is dealt to that creature's controller instead" after it: done here
  if (rd.excess && ctx.next && (ctx.next.op === 'branch' ? (ctx.next.sub || []).some(x => x.op === 'damage' && x.rd && x.rd.form === 'excess') : ctx.next.op === 'damage' && ctx.next.rd && ctx.next.rd.form === 'excess')) ctx.skipNext = true;
  if (!srcs.length) { if (rd.from === 'aim_own' || rd.from === 'aim') g.note('    the creature that would deal the damage is gone: no damage'); return false; }
  // who is dealt it
  let to = [];
  switch (rd.volunteer ? 'volunteer' : rd.to) {
    case 'volunteer': break;   // below: whoever takes it
    case 'aim': to = (ctx.dmgAimed || []).slice(); break;
    case 'same': {
      // "…It deals 4 damage instead" (Burst Lightning): the targets of the damage it replaces
      const b = rd.after; to = [];
      const all = [];
      if (b) for (let i = 0; i < 99; i++) { const k = dmgSlot(b, i), po = ctx.picked && ctx.picked.get(k), pp = (ctx.anyPick && ctx.anyPick.get(k)) || (ctx.tpPick && ctx.tpPick.get(k)); if (!po && pp === undefined) break; if (pp && (pp.opp || pp.self)) all.push({ pick: pp, ok: playerLegal(g, pp, ctx.src) }); else if (po) for (const o of po) all.push({ pick: { obj: o }, ok: legalTarget(g, o, ctx) }); }
      // "…deals twice X damage divided as you choose among them instead" (Shatterskull Smashing): its own division of the
      // new amount among the same targets, chosen as the spell is cast (601.2d) when it can be, else now; at least 1 each
      if (rd.divided === 'choose' && all.length) {
        let split = ctx.dmgSplit && ctx.dmgSplit.get(e);
        if (!split) {
          const n = dmgAmount(g, e, rd, ctx, srcs[0] || ctx.src);
          if (n != null && n >= all.length) {
            const shown = all.map(r => (r.pick.obj ? r.pick.obj : gameOf(g, r.pick)));
            const p = g.pilot.chooseDistribution ? g.pilot.chooseDistribution(g, shown, n, ctx.src, 'damage') : null;
            split = Array.isArray(p) && p.length === all.length && p.every(v => Number.isInteger(v) && v >= 1) && p.reduce((q, v) => q + v, 0) === n ? p : all.map((_, i) => (i === all.length - 1 ? n - (all.length - 1) : 1));
            (ctx.dmgSplit = ctx.dmgSplit || new Map()).set(e, split);
          }
        }
        if (split) all.forEach((r, i) => { r.n = split[i]; });
      }
      if (ctx.announcing) return false;
      for (const r of all) if (r.ok) to.push(r.n != null ? { pick: r.pick, n: r.n } : { pick: r.pick });
      break;
    }
    case 'each': {
      const ea = rd.each, dealt = new Set(srcs);
      if (ea.perms) {
        const f = Object.assign({}, ea.perms, { all: undefined, controller: null, other: undefined }), c = ea.perms.controller;
        const only = ea.ofAim ? (ctx.dmgOfAim && playerLegal(g, ctx.dmgOfAim, ctx.src) ? gameOf(g, ctx.dmgOfAim) : null) : undefined;
        for (const h of (T ? T.games.filter(x => !x.eliminated) : [g])) {
          if ((c === 'you' && h !== g) || (c === 'opp' && h === g)) continue;
          if (only !== undefined && h !== only) continue;   // Brigid: the target player's
          for (const o of h.bf) if (damageable(g, o) && !(ea.other && dealt.has(o)) && F.matches(g, f, o, ctx.src)) to.push({ pick: { obj: o } });
        }
      }
      if (ea.players === 'all' || ea.players === 'you') to.push({ pick: { self: true } });
      if (ea.players === 'all' || ea.players === 'opps' || ea.players === 'others') for (const p of g.livingOpps()) to.push({ pick: { opp: p } });
      if (ea.players === 'opps_but_evt') { const ex = ctx.evt && (ctx.evt.opp || (ctx.evt.victim && g.opps.find(p => p.game === ctx.evt.victim))); for (const p of g.livingOpps()) if (p !== ex) to.push({ pick: { opp: p } }); }   // Kediss: "each other opponent"
      // T16: "each opponent who discarded their hand this way" (Snort): the discard before it recorded who (ctx.discardedBy)
      if (ea.players === 'opps_discarded') { if (!ctx.discardedBy) return skip(g, ctx, 'damage: who discarded this way: nothing recorded'); for (const p of g.livingOpps()) if ((ctx.discardedBy.get(p.game) || []).length) to.push({ pick: { opp: p } }); }
      break;
    }
    case 'you': to = [{ pick: { self: true } }]; break;
    case 'player': if (rd.player === 'src_ctl' && rd.from === 'each_src') { to = [{ perSrc: true }]; break; } { const p = dmgPlayerRef(g, e, rd, ctx);
      // rf1: the event's player has left the game (800.4a): "them" is no one, nothing is dealt (no gap: the words are read)
      if (!p && (rd.player === 'evt' || rd.player === 'defending') && ctx.evt && ctx.evt.opp && ctx.evt.opp.dead) { if (!ctx.announcing) g.note('    the player it names has left the game'); return false; }
      if (!p) return skip(g, ctx, 'damage: no player for "' + rd.player + '" here'); to = [{ pick: p }]; break; }
    case 'it': {
      const objs = rd.it === 'aim' ? ((rd.after && ctx.picked && ctx.picked.get(rd.after)) || []) : rd.it === 'host' ? [ctx.src && ctx.src.attachedTo] : rd.it === 'last' ? (ctx.last || []) : [ctx.evt && ctx.evt.obj];
      to = objs.filter(o => o && o.def && o.zone === 'battlefield').map(o => ({ pick: { obj: o } }));
      break;
    }
    case 'self': to = srcs.filter(o => o.zone === 'battlefield').map(o => ({ pick: { obj: o }, own: o })); break;
    default: return skip(g, ctx, 'damage: recipient not read');
  }
  // "Any opponent may have it deal 4 damage to them" (Vexing Devil, Browbeat): each such player in turn order may; the first
  // who does is dealt it, and the effect after it reads whether anyone did (ctx.prevDid)
  if (rd.volunteer) {
    const n = dmgAmount(g, e, rd, ctx, srcs[0]);
    const order = T ? (() => { const at = Math.max(0, T.games.indexOf(T.active)); return T.games.slice(at).concat(T.games.slice(0, at)).filter(h => !h.eliminated && !h.dead && (rd.volunteer === 'all' || h !== g)); })() : [];
    for (const h of order) if (h.pilot.chooseUnlessDamage && h.pilot.chooseUnlessDamage(h, ctx, { n, src: srcs[0] })) {
      g.note(`    ${h.name} has ${srcs[0].def.name} deal ${n} damage to them`);
      g.dmgBatch(() => dealOne(g, srcs[0], pickOf(g, h), n, rd, ctx));
      ctx.volunteered = h; ctx.prevDid = true; return true;
    }
    ctx.volunteered = null; ctx.prevDid = false;          // "If no one does, …"
    return false;
  }
  if (!to.length) return false;
  // the amounts: once per source; per player when the amount counts "they" ("…equal to the number of creatures they control")
  const perPlayer = rd.handOf === 'pl' || e.n && (/\bthey control\b|\bthat player\b|\btheir hand\b|\bthey exiled\b/i.test(String(e.n.formula || '') + ' ' + String((e.n.of && e.n.of.text) || '')) || !!(e.n.rda && e.n.rda.perPlayer && e.n.rda.t47));   // (T79: a wordless count read from the effect's words, read/amount.js parse: Mjölnir)
  ctx.dmgFrom = srcs;
  let total = 0, any = false;
  ctx.damaged = []; ctx.dealtTo = []; ctx.excessDealt = 0; ctx.dealtCapN = 0;
  g.dmgBatch(() => {
    for (const src of srcs) {
      const base = perPlayer ? null : dmgAmount(g, e, rd, ctx, src);
      if (!perPlayer && (base == null || !Number.isFinite(base))) { skip(g, ctx, 'damage amount: ' + ((e.n && (e.n.formula || e.n.kind)) || '?')); continue; }
      ctx.amount = base;
      const share = rd.divided === 'evenly' ? Math.floor(base / Math.max(1, (ctx.dmgSplit && ctx.dmgSplit.get(e)) ? ctx.dmgSplit.get(e).length : to.length)) : null;
      for (let r of to) {
        if (rd.to === 'self' && r.own && r.own !== src) continue;
        if (r.perSrc) r = { pick: pickOf(g, src.home || g) };   // "…deals 1 damage to its controller": this source's
        const ownerOf = r.pick.obj ? r.pick.obj.home || g : gameOf(g, r.pick);
        let n = perPlayer ? dmgAmount(g, e, rd, ctx, src, r.pick.obj ? pickOf(g, ownerOf) : r.pick) : r.n != null ? r.n : share != null ? share : base;
        if (n == null || !Number.isFinite(n)) { skip(g, ctx, 'damage amount: ' + ((e.n && (e.n.formula || e.n.kind)) || '?')); continue; }
        // "If the creature you control has trample, excess damage is dealt to that creature's controller instead" (702.19, 120.4a)
        if (rd.excess && r.pick.obj && (rd.excessIf !== 'trample' || g.srcKw(src).has('trample'))) {
          const o = r.pick.obj, h = o.home || g, lethal = g.srcKw(src).has('deathtouch') ? Math.min(n, 1) : Math.max(0, h.chars(o).toughness - (o.damage || 0));
          const toIt = Math.min(n, lethal), over = n - toIt;
          total += dealOne(g, src, r.pick, toIt, rd, ctx);
          if (over > 0) total += dealOne(g, src, pickOf(g, h), over, rd, ctx);
          any = true; continue;
        }
        if (n > 0) { total += dealOne(g, src, r.pick, n, rd, ctx); any = true; }
      }
    }
  });
  if (perPlayer || ctx.amount == null) ctx.amount = total;   // (T37: a per-player amount (Kaya's -5, 'cards that player owns in exile'): 'that much' after it is what was dealt)
  ctx.dmgDid = any;
  g.dirty(); if (T) T.settle();
  return any;
}

/** T8: the X of "mana value X or less …, where X is <an amount>" (read/reanimate.js rd.xAmt) in this list, counted now; null if none. */
function xAmtOf(g, list, ctx) {
  for (const e of list || []) {
    if (!e) continue;
    if (e.rd && e.rd.xAmt) { const n = F.quantity(g, e.rd.xAmt, ctx, null); if (n == null) { g.skip(cardName(ctx), 'X not counted: ' + e.rd.xAmt.formula); return 0; } return n; }
    const sub = e.sub && xAmtOf(g, e.sub, ctx); if (sub != null) return sub;
  }
  return null;
}
/** Run an effect list. Returns true if anything happened. */
// X for "mana value X" filters while this list runs: the spell's or ability's X, else its source's paid X.
// T16: "At the beginning of your end step, choose an opponent. At the beginning of that player's next end step, <effects>"
// (Faramir, Prince of Ithilien): the opponent is chosen now; the rest is a delayed trigger at that player's next end step
// (603.7), with that player (ctx.chosenOpp) carried
const LATER_CHOSEN = /^at the beginning of your end step, choose an opponent\. at the beginning of that player'?s next end step, /i;
function laterChosen(g, list, ctx) {
  const p = g.table ? chooseOppNow(g, list[0] || {}, ctx) : null;   // T34: chosen (the person is asked), never a target
  if (!p || !p.game) return skip(g, ctx, 'choose an opponent: no opponent');
  const h = p.game, src = ctx.src, text = String(ctx.abilityText || ''), carry = Object.assign(carryOf(ctx), { chosenOpp: p });
  g.note(`    chooses ${h.name}; at the beginning of ${h.name}'s next end step: ${text.replace(LATER_CHOSEN, '').slice(0, 80)}`);
  (h.endStep = h.endStep || []).push(() => { if (!g.eliminated && !g.over && src) g.queueDelayed(src, text, { effects: list, carry }); });
  return true;
}
/**
 * T69: voting (701.38). A voting spell or ability casts its votes as it begins to resolve: each player (or each opponent), in
 * turn order starting with its controller (701.38a), votes once, plus once more for each "while voting, you may vote an
 * additional time" permanent they control (701.38d; read/vote.js extraOf). The tally is kept on ctx.votes { counts (choice:
 * option -> votes; object: none), top (object: the objects with the most votes or tied), byVoter }: read by the amounts, the
 * conditions and the filter (read/vote.js). Words of the vote the reader does not know: a gap, ctx.votes null.
 */
const RVOTE = require('./read/vote');
function voteAt(g, ctx) {
  if (ctx.announcing || ctx.votes !== undefined) return;
  const text = String(ctx.abilityText || (ctx.spell && ctx.src && ctx.src.def && ctx.src.def.text) || '');
  if (!/\bvotes for\b/i.test(text)) return;
  const V = RVOTE.of(text);
  if (!V) return;
  if (V.unread) { ctx.votes = null; skip(g, ctx, 'vote not read: ' + V.unread); return; }
  const games = g.table ? g.table.games : [g], i = Math.max(0, games.indexOf(g));
  const order = games.slice(i).concat(games.slice(0, i)).filter(h => h && !h.eliminated && !h.over && (V.voters === 'each_player' || h !== g));
  let cands = null;
  if (V.kind === 'object') {
    const all = [...new Set(games.filter(h => h && !h.eliminated).flatMap(h => h.bf))];
    cands = all.filter(o => (o.home || g) !== g && (!V.f.nonland || !o.def.isLand) && (V.f.types[0] !== 'creature' || (o.home || g).isCreature(o)));
  }
  const V2 = { kind: V.kind, opts: V.opts, cands, caster: g, src: ctx.src, text };
  const counts = {}, per = new Map(), byVoter = [];
  for (const o of V.opts || []) counts[o] = 0;
  for (const h of order) {
    let n = 1;
    for (const o of h.bf) { const x = RVOTE.extraOf(o.def); if (x && (!x.may || !h.pilot.chooseVoteExtra || h.pilot.chooseVoteExtra(h, o, V2) !== false)) n += x.n; }
    for (let k = 0; k < n; k++) {
      if (V.kind === 'choice') {
        let c = h.pilot.chooseVote ? h.pilot.chooseVote(h, ctx.src, V2) : V.opts[0];
        if (!V.opts.includes(c)) c = V.opts[0];
        counts[c]++; byVoter.push({ voter: h, vote: c }); g.note(`    ${h.name} votes for ${c}`);
      } else {
        if (!cands.length) break;
        let c = h.pilot.chooseVote ? h.pilot.chooseVote(h, ctx.src, V2) : cands[0];
        if (!cands.includes(c)) c = cands[0];
        per.set(c, (per.get(c) || 0) + 1); byVoter.push({ voter: h, vote: c }); g.note(`    ${h.name} votes for ${c.def.name}`);
      }
    }
  }
  const best = Math.max(0, ...per.values());
  ctx.votes = { counts, top: best ? [...per].filter(([, v]) => v === best).map(([o]) => o) : [], byVoter };
}
function run(g, list, ctx) {
  voteAt(g, ctx);
  if (ctx.trigger && !ctx.carried && !ctx.announcing && LATER_CHOSEN.test(String(ctx.abilityText || ''))) return laterChosen(g, list, ctx);
  const was = g._runX, holder = g.table || g, srcWas = holder.runSrc, defWas = g._runDef, ctxWas = holder.runCtx;
  holder.runCtx = ctx;                                              // P13b: "… and all permanents attached to creatures" sees what this resolution destroyed (filter.js)
  g._runX = ctx.x != null && (ctx.x !== 0 || ctx.xChosen) ? ctx.x : (ctx.src && ctx.src.xPaid ? ctx.src.xPaid : (ctx.x != null ? ctx.x : was));
  if (ctx.x == null) { const xa = xAmtOf(g, list, ctx); if (xa != null) g._runX = xa; }   // T8: an X that is an amount, counted again on resolution
  if (ctx.src && ctx.src.def) holder.runSrc = ctx.src;            // the card whose effect is running: tokens made now remember it (Game#createToken)
  pinDefending(g, ctx);
  try { return runList(g, list, ctx); } finally { g._runX = was; holder.runSrc = srcWas; g._runDef = defWas; holder.runCtx = ctxWas; }
}
/**
 * "Defending player" (508.5, 508.5a): one player, fixed as the ability goes on the stack (announce) or, at the latest, as it
 * resolves — the player the attacking creature it refers to was attacking (F.defendingGame). Kept on ctx.defending and,
 * while the ability runs, on g._runDef for the filter ("target creature defending player controls").
 */
function pinDefending(g, ctx) {
  if (ctx.defending === undefined) {
    const text = String(ctx.abilityText || (ctx.src && ctx.src.def && ctx.src.def.text) || '');
    ctx.defending = /\bdefending player\b/i.test(text) && g.table ? F.defendingGame(g, ctx.src, ctx.evt && ctx.evt.obj) : null;
  }
  g._runDef = ctx.defending || undefined;
}
/** An effect whose target is "those creatures": the ones the effect before it acted on (ctx.those). */
/** Bolster picks a creature as it resolves; nothing is targeted. */
const isBolster = e => !!(e && e.op === 'put_counter' && e.target && e.target.object && /\bleast toughness among creatures you control\b/i.test(e.target.object.text || ''));
const isThose = e => !!(e && e.target && e.target.object && /^those (creatures|permanents)$/i.test(String(e.target.object.text || '').trim()));
/** What "those creatures" will mean: these objects as they are now (an object that left and came back is not one of them, 400.7). */
function setThose(ctx, objs) { ctx.those = objs; ctx.thoseAt = new Map((objs || []).map(o => [o, o.bfEntries || 0])); }
/** Remember the objects `e` is about to act on, if a later effect in the list says "those creatures". */
function noteThose(g, e, ctx) {
  const f = e.target && e.target.object;
  if (!f || f.or_self || e.op === 'branch' || e.op === 'modal') return;
  if (/^(?:they|them|it)\b/i.test(String(e.text || '').trim())) return;      // "They gain haste.": the same creatures, still "those creatures" after it
  ctx.those = null;
  // a damage effect keeps one key per target (dmgSlot): all of them
  let picks = ctx.picked && ctx.picked.get(e);
  if (e.op === 'damage' && ctx.picked) { picks = []; for (let i = 0; i < 99; i++) { const k = dmgSlot(e, i), po = ctx.picked.get(k); if (!po) { if (i) break; continue; } picks.push(...po); } }
  // the targets still legal as it resolves (an illegal one is not acted on, 608.2b, so it is not one of "those creatures")
  if (picks && picks.length) { setThose(ctx, picks.filter(o => o && !o.kind && o.zone === 'battlefield' && legalTarget(g, o, ctx))); return; }
  if (f.all && !f.zone && (f.types || []).some(t => /^(creature|permanent)$/i.test(t))) {
    const pool = g.bf.concat(g.table ? g.foreignBf() : []);
    // read quietly: the effect itself reports a filter it can't read, when it runs
    // (a seat whose skip is its own property — the card pass's recorder — is muted too, and given it back after)
    const homes = [...new Set([g].concat(g.table ? g.table.games : []))], kept = homes.map(h => [h, Object.prototype.hasOwnProperty.call(h, 'skip'), h.skip]);
    for (const h of homes) h.skip = () => {};
    try { setThose(ctx, pool.filter(o => F.matches(g, f, o, ctx.src))); } finally { for (const [h, own, fn] of kept) { if (own) h.skip = fn; else delete h.skip; } }
  }
}
/** "Those creatures …": the same effect, acting on exactly what ctx.those holds (still on the battlefield). */
function thoseOp(g, e, ctx) {
  if (!ctx.those || ctx.removedAttackers) return e;            // (Illusionist's Gambit reads ctx.removedAttackers itself)
  const f = e.target.object;
  const c = Object.assign({}, e, { target: Object.assign({}, e.target, { n_targets: undefined, up_to: undefined, object: { types: f.types, all: true, among: ctx.those, amongAt: ctx.thoseAt } }) });
  // what the readers stamped on the effect (non-enumerable: e.rd, rdCond / rdDur "for as long as you control ~", rdBy …) goes
  // with it: a copy without them re-reads nothing and its condition was a gap (T83: Shipbreaker Kraken's "those creatures don't untap")
  for (const k of Object.getOwnPropertyNames(e)) { const d = Object.getOwnPropertyDescriptor(e, k); if (!d.enumerable && !(k in c)) Object.defineProperty(c, k, d); }
  return c;
}
/**
 * T16: a delayed triggered ability "whenever <event> this turn" (or "when you next attack this turn": once) that this effect
 * makes for its controller (603.7c), kept as a turn-long trigger source in the command zone (Game#addEmblem until 'eot', the
 * P24 turn_trigger way): its head is read by the trigger reader of its event (read/trigger_<event>.js), its effect is this one.
 */
function turnWhen(g, e, ctx, rd) {
  const words = String(e.text || '').trim(), m = /(?:^|\. )(?:whenever|when you next) .*? this turn, (.+)$/i.exec(words);
  const eff = Object.assign({}, e, { condition: null, text: m ? m[1].charAt(0).toUpperCase() + m[1].slice(1) : e.text });
  // the effect's words: its own, else the rest of the condition's sentence in the ability's (or the spell's) words
  let said = m ? m[1] : null;
  if (!said) { const all = String(ctx.abilityText || (ctx.src && ctx.src.def && ctx.src.def.text) || ''), i = all.toLowerCase().indexOf(String(e.condition.text || '').toLowerCase().trim());
    const tail = i >= 0 ? all.slice(i + String(e.condition.text).trim().length).replace(/^,\s*/, '') : ''; said = (/^[^.]*\.?/.exec(tail) || [''])[0].trim(); }
  if (!said) return skip(g, ctx, 'whenever … this turn: no words for its effect');
  const text = rd.head + ', ' + said;
  // "… to that player": the opponent targeted as the spell was cast, still in the game (608.2b)
  let boundOpp = null;
  if (rd.thatPlayer) { const p = ctx.tpPick && ctx.tpPick.get(e); boundOpp = p && p.opp && !p.opp.dead && p.opp.game && !p.opp.game.eliminated ? p.opp.game : null; if (!boundOpp) return skip(g, ctx, 'whenever … to that player: no target opponent'); }
  const em = g.addEmblem({ text, from: cardName(ctx), effects: [eff], until: 'eot',
    trigger: { a: { kind: 'triggered', trigger: { event: rd.event, subject: { or_self: true }, controller_scope: /\byou\b/i.test(rd.head) ? 'you' : 'any' }, effects: [eff], text } } }, null);   // ("whenever a creature attacks / dies": anyone's)
  const rec = em.obj.def.triggers[0]; rec.carry = carryOf(ctx); if (boundOpp) rec.boundOpp = boundOpp;   // what the effect knew (Song of Blood's milled cards)
  if (rd.once) rec.once = true;
  return true;
}
function runList(g, list, ctx) { const tb = g.thatBound; try { return runList0(g, list, ctx); } finally { g.thatBound = tb; } }
function thatAllBound(g, list, e, ctx) {
  for (let i = list.indexOf(e) - 1; i >= 0; i--) { const k = list[i];
    const p = (ctx.tpPick && ctx.tpPick.get(k)) || (ctx.anyPick && ctx.anyPick.get(k)) || (ctx.tpFollow && ctx.tpFollow.get(k)) || ((ctx.picked && ctx.picked.get(k)) || []).map(o => ({ obj: o }))[0];
    if (!p) continue;
    if (p.opp) return p.opp; if (p.self) return { game: g, self: true };
    if (p.obj) { const h = p.obj.home || (g.table ? g.table.games.find(x => x.bf.includes(p.obj)) : null); return h ? (h === g ? { game: g, self: true } : g.opps.find(q => q.game === h) || { game: h }) : null; }
  }
  return (ctx.tpLast && (ctx.tpLast.opp || (ctx.tpLast.self ? { game: g, self: true } : null))) || g.thatOpp || null;
}
function runList0(g, list, ctx) {
  if (ctx.trigger && !ctx.announcing && list && list.length && list[0].op === 'sacrifice_forced' && list[0].rd && list[0].rd.form === 'braids') return braidsEnd(g, ctx, list);
  if (ctx.trigger && !ctx.announcing && list && list.length && WINTER.test(ctx.abilityText || '') && list[0].op === 'exile') return winterReturn(g);
  let any = false;
  if (ctx.phantom == null) ctx.phantom = (list || []).some(isPhantom);
  const wantThose = (list || []).some(function has(x) { return isThose(x) || (x && x.sub && x.sub.some(has)); });
  for (let e of list || []) {
    const covFr = COV.COV.on ? COV.enter(g, e, ctx) : null;     // effect coverage (card pass, off by default): engine2/sim/coverage.js
    try {
    if (g.over) break;
    // "If that creature would die this turn, exile it instead" (read/damage.js dieExile, P22b): the damage before it set the
    // replacement on each creature it dealt damage to (o.exileIfDies): that is this clause done (Lava Coil, Betrayer's Bargain)
    if (e && e.rdBy === 'damage' && covFr && (ctx.damaged || []).some(o => o && o.exileIfDies != null)) COV.credit();
    if (e && e.rdBy) continue;                                   // done by the connive / recruit before it (read/draw.js)
    // T171: "At the beginning of the next end step, if any of those cards remain exiled, return them to their owners' graveyards"
    // (Mnemonic Betrayal), "… put them into your graveyard, then create a 0/1 … Eldrazi Spawn creature token for each card put into
    // your graveyard this way" (Glimpse the Impossible): a delayed trigger (603.7) about the cards this ability exiled (ctx.exiled);
    // one that left exile meanwhile is a new object (400.7) and stays where it is. Each goes to its owner's graveyard.
    if (e && e.op === 'branch' && e.rdRemain) {
      if (ctx.announcing) continue;
      const games = g.table ? g.table.games : [g];
      // (a card of another player's exiled for this player to cast is held there, a stand-in in this player's exile: Game#borrow)
      const exd = ctx.exiled && ctx.exiled.length ? ctx.exiled : ctx.exiledWay && ctx.exiledWay.length ? ctx.exiledWay : (ctx.last || []).filter(o => o && o.zone === 'exile');
      const real = [...new Set(exd.map(o => (o && o.stolen && o.stolen.card) || o))];
      const those = real.filter(o => o && o.zone === 'exile').map(o => ({ o, h: games.find(h => h.you.exile.includes(o)) }));
      const mark = {}; for (const x of those) x.o.remainOf = mark;   // (Game#move clears it as the card leaves exile)
      const toks = (e.sub || []).slice(1), src = ctx.src, carry = carryOf(ctx), text = String(e.text || e.condition.text || '').trim();
      later(g, ctx, 'end', () => {
        if (g.eliminated || g.over) return;
        const left = those.filter(x => x.h && x.o.zone === 'exile' && x.h.you.exile.includes(x.o) && x.o.remainOf === mark);
        if (!left.length) { g.note('    ' + text.slice(0, 60) + ': none of those cards remain exiled'); return; }
        for (const x of left) { x.h.move(x.o, 'graveyard'); for (const h of games) for (const sn of h.you.exile.filter(y => y.stolen && y.stolen.card === x.o)) { h._remove(sn); sn.zone = 'gone'; } }
        const n = left.filter(x => x.o.zone === 'graveyard').length;
        g.note(`    ${n} exiled card(s) put into their owners' graveyards`);
        const c2 = Object.assign({}, carry, { src, announcing: false, picked: new Map(), announced: new Set() });
        for (const t of toks) for (let i = 0; i < n; i++) OPS.create_token(g, Object.assign({}, t, { n: { kind: 'fixed', value: 1 }, text: String(t.text || '').replace(/\s*for each card put into (?:your|a|their) graveyards? this way$/i, '') }), c2);
      });
      ctx.prevDid = true; any = true; continue;
    }
    // "Each player who discarded / sacrificed … this way draws" (read/draw.js rdWatch): every seat as the first such op starts
    if (e && e.rdWatch && !ctx.announcing && !(ctx.watchSnap && ctx.watchSnap.list === list)) ctx.watchSnap = { list, seats: watchSnap(g) };
    if (ctx.replaceNext && ctx.replaceNext.from === e) { e = ctx.replaceNext.to; ctx.replaceNext = null; }
    if (wantThose && !ctx.announcing) { if (isThose(e)) e = thoseOp(g, e, ctx); else noteThose(g, e, ctx); }
    // T86: an effect on "the creature you control" of a "those creatures" fight (read/fight.js stamps e.fightOwn): no target of
    // its own; it acts on the fight's own target, which "it" of its condition also means (Hog-Monkey Rampage, Tail Swipe)
    if (e && e.fightOwn) {
      if (ctx.announcing) continue;
      const k = FIGHT_OWN.get(e.fightOwn), mine = ((k && ctx.picked && ctx.picked.get(k)) || []).find(o => o && o.zone === 'battlefield' && g.isCreature(o) && legalTarget(g, o, ctx));
      if (!mine) continue;                                         // the target is gone or illegal: nothing to act on (608.2b)
      ctx.last = [mine];
      if (!ctx.obj && !(ctx.evt && ctx.evt.obj)) ctx.obj = mine;   // "if it has power 4 or greater" (filter.js pt 'that': ctx.obj)
      if (e.op !== 'branch') { const c = Object.assign({}, e, { target: Object.assign({}, e.target, { who: 'any', n_targets: undefined, up_to: undefined, object: { types: ['creature'], all: true, among: [mine], amongAt: new Map([[mine, mine.bfEntries || 0]]) } }) });
        if (e.rd) Object.defineProperty(c, 'rd', { value: e.rd, enumerable: false, writable: true, configurable: true }); COV.alias(c, e); e = c; }
    }
    // Expel the Interlopers: "Choose a number between 0 and 10." — chosen as the spell resolves, kept on the spell for the filter.
    { const cn = !ctx.announcing && ctx.src && ctx.src.chosenNumberKey !== ctx && ctx.spell && ctx.src.def.rdSpellChoose && ctx.src.def.rdSpellChoose.kind === 'number' ? ctx.src.def.rdSpellChoose : null;   // P48: read/choose.js spellChoice
      if (cn) { ctx.src.chosenNumberKey = ctx; ctx.src.chosenNumber = ctx.chosenNumber = g.pilot.chooseNumber ? g.pilot.chooseNumber(g, ctx.src, cn.lo, cn.hi, ctx) : cn.hi; g.note(`    ${ctx.src.def.name}: chooses ${ctx.src.chosenNumber}`); } }
    // High Tide: "Until end of turn, whenever a player taps an Island for mana, that player adds an additional {U}" — a
    // table-wide mana bonus for this turn (Game#manaBonuses), not mana now.
    { const tm = e.op === 'add_mana' && e.condition && RB.flow(e.condition, 8);
      if (tm && (e.duration === 'eot' || /^until end of turn\b/i.test(ctx.abilityText || ''))) {
        if (ctx.announcing) continue;
        const pips = (String(e.mana || '') + ' ' + (e.text || '')).match(/\{([WUBRGC])\}/i) || /^([WUBRGC])$/i.exec(String(e.mana || '').trim());
        if (!pips) { skip(g, ctx, 'mana type: ' + e.mana); continue; }
        const holder = g.table || g, tid = g.table ? g.table.turnId() : g.turnKey, sub = tm[2].toLowerCase();
        (holder.tempManaBonus = (holder.tempManaBonus || []).filter(x => x.until === tid)).push({ until: tid, home: g, name: cardName(ctx),
          sp: { text: e.text || '', sub: sub === 'land' ? null : sub, whose: /^you\b/i.test(tm[1]) ? 'you' : 'any', kind: 'fixed', units: [pips[1].toUpperCase()], n: 1 } });
        g.note(`    until end of turn, ${sub === 'land' ? 'lands' : sub + 's'} tapped for mana add an additional {${pips[1].toUpperCase()}}`);
        ctx.prevDid = true; any = true; continue;
      } }
    // "At the beginning of your next main phase, add an amount of {C} equal to that spell's mana value" (Mana Drain): the amount
    // is what it is now; the mana comes with a delayed trigger at your next precombat main phase (Game: atMain).
    if (e.op === 'add_mana' && e.rd && e.rd.delay === 'next_main') {
      if (ctx.announcing) continue;
      const n = F.quantity(g, e.n, ctx, RM.count(e, ctx.abilityText));
      if (n == null || !Number.isFinite(n)) { skip(g, ctx, 'mana amount: ' + ((e.n && e.n.formula) || e.text || '')); continue; }
      const units = g.manaUnits(ctx.src, e, Math.min(n, 500), ctx.abilityText);
      if (!units) { skip(g, ctx, 'mana type: ' + ((e.rd && e.rd.unread) || e.mana)); continue; }
      { const rec = poolRec(g, e, ctx); if (rec) for (let i = 0; i < units.length; i++) units[i] = tagUnit(units[i], rec); if (rec && rec.only) ctx.manaOnly = true; }   // T122
      (g.atMain = g.atMain || []).push({ key: g.turnKey, f: g.delayed(() => { for (const u of units) g.you.pool.push(u); g.dirty(); g.note(`    ${cardName(ctx)}: add ${units.map(u => '{' + u + '}').join('')}`); }, ctx.src || null, 'At the beginning of your next main phase') });
      g.note(`    at the beginning of your next main phase: ${units.length} mana`);
      ctx.prevDid = true; any = true; continue;
    }
    // Leyline Tyrant: "you may pay any amount of {R}. When you do, it deals that much damage to any target."
    { const pa = e.condition && RB.flow(e.condition, 9);
      if (pa) {
        if (ctx.announcing) { ctx.prevDid = false; continue; }
        const c = pa[1].toUpperCase(); let max = 0;
        while (max < 40 && g.planPay(parseCost(('{' + c + '}').repeat(max + 1)))) max++;
        const k = Math.max(0, Math.min(max, g.pilot.chooseManaAmount ? g.pilot.chooseManaAmount(g, ctx.src, c, max, e) : 0) | 0);
        if (!k) { ctx.prevDid = false; continue; }
        g.pay(g.planPay(parseCost(('{' + c + '}').repeat(k)))); g.note(`    pays {${c}} × ${k}`);
        // T25: then the reflexive trigger (603.12) goes on the stack, its target chosen then, "that much" the amount paid
        const what = String(ctx.abilityText || e.text || '').replace(/^.*?\bwhen (?:you|they|that player) do(?:es)?,\s*/i, '');
        const eff = Object.assign({}, e, { condition: null, n: { kind: 'fixed', value: k } }); COV.alias(eff, e);
        g.queueDelayed(ctx.src, `${ctx.src ? ctx.src.def.name : 'It'} — when you do, ${what || 'its reflexive trigger'}`, { effects: [eff], carry: carryOf(ctx), evt: ctx.evt });
        ctx.prevDid = true; any = true; continue;
      } }
    // Tempting offer whose offer is several effects ("Then each opponent may draw a card and create a 1/1 white Rabbit creature
    // token. For each opponent who does, …", Tempt with Bunnies): the effects for each opponent with "may", then the repeat read
    // as 'tempted' (read/repeat_for_each.js). Each opponent decides once for the whole offer, in turn order; those who do get
    // it all, as themselves; ctx.tempted counts them.
    if (ctx.temptDone && ctx.temptDone.has(e)) continue;
    if (e.target && e.target.who === 'each_opponent' && e.condition && e.condition.rd && e.condition.rd.k === 'may' && !(e.rd && e.rd.offer)) {
      const i0 = list.indexOf(e); let j = i0;
      while (j < list.length && list[j] && list[j].target && list[j].target.who === 'each_opponent' && list[j].condition && list[j].condition.rd && list[j].condition.rd.k === 'may') j++;
      const nx = list[j];
      if (nx && nx.op === 'repeat_for_each' && rfeOf(nx, ctx).form === 'tempted') {
        if (ctx.announcing || !g.table) { ctx.prevDid = false; continue; }
        const group = list.slice(i0, j); ctx.temptDone = new Set(group); ctx.tempted = 0;
        const what = group.map(x => String(x.text || x.op).replace(/^(?:then |and )?(?:each opponent may )?/i, '')).join(' and ');
        for (const p of g.livingOpps()) {
          const h = p.game; if (!h || h.eliminated) continue;
          const yes = h.pilot.chooseMay ? h.pilot.chooseMay(h, { src: ctx.src }, what) : true;
          if (!yes) { g.note(`    ${h.name} declines`); continue; }
          ctx.tempted++;
          for (const x of group) {
            const cp = Object.assign({}, x, { condition: null, target: Object.assign({}, x.target, { who: 'you' }) }); delete cp.rd; COV.alias(cp, x);
            const c2 = { src: ctx.src, x: ctx.x, spell: ctx.spell, rec: ctx.rec, abilityText: ctx.abilityText || (ctx.spell && ctx.src && ctx.src.def.text) || '' };
            const frame = COV.COV.on ? COV.enter(g, x, c2) : null;     // the deck check sees the offer's effects done (credited to the caster's seat)
            try { if (OPS[x.op]) OPS[x.op](h, cp, c2); } finally { if (frame) COV.leave(frame, c2); }
          }
          h.flush();
        }
        ctx.prevDid = ctx.tempted > 0; any = any || ctx.tempted > 0; continue;
      }
    }
    // Tempting offer (Tempt with Vengeance): "Each opponent may create X 1/1 red Elemental creature tokens with haste." Each
    // opponent decides in turn order (the person is asked); those who do make the tokens; ctx.tempted counts them for "For each
    // opponent who does, create X …".
    if (e.op === 'create_token' && (RD_CT.read(e, ctx.rec ? ctx.rec.a : null, ctx.src && ctx.src.def) || {}).offer) {
      if (ctx.announcing || !g.table) { ctx.prevDid = false; continue; }
      ctx.tempted = 0;
      const what = String(e.text).trim().replace(/^each opponent may /i, '').replace(/\.$/, '');
      const xs = ctx.x != null ? ' (X = ' + ctx.x + ')' : '';
      for (const p of g.livingOpps()) {
        const h = p.game;
        if (!h || h.eliminated) continue;
        const yes = h.pilot.chooseMay ? h.pilot.chooseMay(h, { src: ctx.src }, what + xs) : (h.pilot.acceptTemptingTokens ? h.pilot.acceptTemptingTokens(h, ctx.x || 0) : (ctx.x || 0) <= 2);
        if (!yes) { g.note(`    ${h.name} declines`); continue; }
        ctx.tempted++;
        const cp = Object.assign({}, e, { condition: null, target: { who: 'you' } }); COV.alias(cp, e);
        OPS.create_token(h, cp, { src: ctx.src, x: ctx.x, spell: ctx.spell, copyOrig: ctx.copyOrig, rec: ctx.rec, abilityText: ctx.abilityText || (ctx.spell && ctx.src && ctx.src.def.text) || '' });     // copyOrig: "a copy of that creature" (Tempt with Reflections)
        h.flush();
      }
      ctx.prevDid = ctx.tempted > 0; any = any || ctx.tempted > 0; continue;
    }
    // "You may sacrifice a Vampire. When you do, Sorin deals 3 damage to any target and you gain 3 life": a reflexive trigger
    // (603.12). Once the action before it was done, it triggers: it goes on the stack the next time a player would receive
    // priority, its targets chosen then (not as the ability that made it was put on the stack), and it resolves on its own.
    // RF3: "When you do" filed as the condition of an effect (no branch): that effect, with the rest of the ability after it,
    // is the reflexive trigger (Gastal Blockbuster: "you may sacrifice a creature or Vehicle. When you do, destroy target
    // artifact an opponent controls"; Mount Velus Manticore: its target chosen after the discard).
    // "You may pay {2}. When you do, …" as the condition (Halana, Kessig Ranger; Snaremaster Sprite's branch): the payment is
    // asked as the ability resolves (mayPay, the ability's words), then the reflexive trigger is queued the same way.
    // "You may sacrifice it. When you do, …" with the action as the branch's first effect (RB.reflexAct): asked, done, then the
    // rest of the branch is the reflexive trigger (The Falcon, Airship Restored)
    { const act = !ctx.announcing && RB.reflexAct(e);
      if (act) {
        const yes = g.pilot.chooseMay ? !!g.pilot.chooseMay(g, ctx, 'you may ' + act) : true;
        const first = Object.assign({}, e.sub[0]); COV.alias(first, e.sub[0]);
        const did = yes && !!run(g, [first], ctx);
        if (!did) { ctx.prevDid = false; continue; }
        const what = String(ctx.abilityText || e.text || '').replace(/^.*?\bwhen (?:you|they|that player) do(?:es)?,\s*/i, '');
        g.queueDelayed(ctx.src, `${ctx.src ? ctx.src.def.name : 'It'} — when you do, ${what || 'its reflexive trigger'}`, { effects: e.sub.slice(1), carry: carryOf(ctx), evt: ctx.evt });
        ctx.prevDid = true; any = true; continue;
      } }
    // T10: "you may forage / collect evidence N. If (When) you do, …" (read/branch.js rd.k 'kwact'): asked, performed
    // (engine2/sim/kwaction.js), then the rest: at once ("if you do") or as a reflexive trigger ("when you do", 603.12)
    { const ka = !ctx.announcing && e.op === 'branch' && e.sub && e.sub.length && e.condition ? RB.read(e.condition) : null;
      if (ka && ka.k === 'kwact') {
        const KA = require('./kwaction');
        const yes = KA.can(g, ka) && (g.pilot.chooseMay ? !!g.pilot.chooseMay(g, ctx, ka.words) : true);
        const did = yes && KA.perform(g, ka, ctx.src);
        if (!did) { g.note(`    ${g.name} does not ${ka.words.replace(/^you may /, '')}`); ctx.prevDid = false; continue; }
        if (kwactWhen(ka, ctx)) {
          const what = String(ctx.abilityText || e.text || '').replace(/^.*?\bwhen (?:you|they|that player) do(?:es)?,\s*/i, '');
          g.queueDelayed(ctx.src, `${ctx.src ? ctx.src.def.name : 'It'} — when you do, ${what || 'its reflexive trigger'}`, { effects: e.sub, carry: carryOf(ctx), evt: ctx.evt });
        } else runList(g, e.sub, ctx);
        ctx.prevDid = true; any = true; continue;
      } }
    if ((reflexLeaf(e) || (e.op === 'branch' && e.sub && e.sub.length && reflexPayOf(e))) && !ctx.announcing && list.indexOf(e) >= 0) {
      const leaf = e.op !== 'branch';
      let did = !!ctx.prevDid || (e.rdReflex === 'cost' && !!ctx.sacrificed);   // (T34: the sacrifice filed as the cost: Minsc & Boo)
      const rp = reflexPayOf(e);
      if (rp && rp.energy) {   // "you may pay {E}{E}. When you do" (Riddle Gate Gargoyle): from the player's energy
        const pc = g.you.pcounters = g.you.pcounters || {}, have = pc.energy || 0;
        did = have >= rp.energy && (g.pilot.chooseMayPay ? !!g.pilot.chooseMayPay(g, ctx, { mana: '{E}'.repeat(rp.energy), life: 0 }) : true);
        if (did) { pc.energy = have - rp.energy; g.note(`    pays ${rp.energy} energy`); }
      } else if (rp && rp.x) {   // "you may pay {X}. When you do" (Electro): X chosen now, the reflexive trigger's X
        let max = 0; while (max < 60 && g.planPay(parseCost('{' + (max + 1) + '}'))) max++;
        const k = max && g.pilot.choosePayX ? Math.max(0, Math.min(max, g.pilot.choosePayX(g, ctx.src, max, String(e.text || '').slice(0, 80)) | 0)) : 0;
        did = k > 0;
        if (did) { const c = parseCost('{' + k + '}'), pl = g.planPay(c); g.pay(g.livePlan ? g.livePlan(c, pl) : pl); g.note(`    pays {X} = ${k}`); ctx.x = k; }
      } else if (rp) {
        if (ctx.mayPay === undefined) ctx.mayPay = mayPay(g, ctx, list);
        if (!ctx.mayPay) { skip(g, ctx, 'payment before a reflexive trigger not read: ' + e.condition.text); ctx.prevDid = false; if (leaf) break; continue; }
        did = !!ctx.mayPay.paid;
      }
      if (!did) { ctx.prevDid = false; if (leaf) break; continue; }
      // (the effects after it that repeat the same "When you do" (Lockjaw's two creatures) belong to the same trigger)
      const effs = leaf ? list.slice(list.indexOf(e)).map(x => { if (!reflexLeaf(x)) return x; const c = Object.assign({}, x, { condition: null }); COV.alias(c, x); return c; }) : e.sub;
      const what = String(ctx.abilityText || e.text || '').replace(/^.*?\bwhen (?:you|they|that player) do(?:es)?,\s*/i, '');
      g.queueDelayed(ctx.src, `${ctx.src ? ctx.src.def.name : 'It'} — when you do, ${what || 'its reflexive trigger'}`, { effects: effs, carry: Object.assign(carryOf(ctx), { reflexRun: true }), evt: ctx.evt });
      ctx.prevDid = true; any = true; if (leaf) break; continue;
    }
    if (e.op === 'branch' && e.sub && e.sub.length && e.condition && RB.isReflexive(e.condition) && !ctx.announcing) {
      if (!ctx.prevDid) { ctx.prevDid = false; continue; }
      const what = String(ctx.abilityText || e.text || '').replace(/^.*?\bwhen (?:you|they|that player) do(?:es)?,\s*/i, '');
      g.queueDelayed(ctx.src, `${ctx.src ? ctx.src.def.name : 'It'} — when you do, ${what || 'its reflexive trigger'}`, { effects: e.sub, carry: carryOf(ctx), evt: ctx.evt });
      ctx.prevDid = true; any = true; continue;
    }
    // Rose Room Treasurer: "Otherwise, you may pay {X}. When you do, this creature deals X damage to any target." The other arm of
    // the condition before it; X is chosen and paid as this ability resolves, then the reflexive trigger (603.12) goes on the
    // stack and its target is chosen then.
    if (e.op === 'branch' && e.condition && !!RB.flow(e.condition, 10) && /^otherwise, you may pay \{x\}\. when you do, this creature deals x damage to any target\.?$/i.test(String(e.text || '').trim()) && e.sub && e.sub.length === 1 && e.sub[0].op === 'damage') {
      if (ctx.announcing || ctx.lastCond !== false) { ctx.prevDid = false; continue; }
      let max = 0;
      while (max < 60 && g.planPay(parseCost('{' + (max + 1) + '}'))) max++;
      const k = max && g.pilot.choosePayX ? Math.max(0, Math.min(max, g.pilot.choosePayX(g, ctx.src, max, 'this creature deals X damage to any target') | 0)) : 0;
      if (!k) { g.note('    does not pay {X}'); ctx.prevDid = false; continue; }
      g.pay(g.livePlan ? g.livePlan(parseCost('{' + k + '}'), g.planPay(parseCost('{' + k + '}'))) : g.planPay(parseCost('{' + k + '}'))); g.note(`    pays {X} = ${k}`);
      const dmg = Object.assign({}, e.sub[0], { n: { kind: 'fixed', value: k }, text: `this creature deals ${k} damage to any target` });
      COV.alias(dmg, e.sub[0]);
      g.queueDelayed(ctx.src, `${ctx.src ? ctx.src.def.name : 'It'} — when you do, it deals ${k} damage to any target`, { effects: [dmg], carry: carryOf(ctx) });
      ctx.prevDid = true; any = true; continue;
    }
    // Full Throttle: "At the beginning of each combat this turn, untap all creatures that attacked this turn." — run at each
    // combat's start this turn (Game#combatPhase), not now.
    if (e.condition && !!RB.flow(e.condition, 11)) {
      if (!ctx.announcing) { const k = g.turnKey; g.eachCombat = (g.eachCombat || []).filter(x => x.turn === k).concat({ turn: k, e: (() => { const c = Object.assign({}, e, { condition: null }); COV.alias(c, e); return c; })(), ctx: { src: ctx.src, spell: ctx.spell } }); }
      ctx.prevDid = true; any = true; continue;
    }
    // Clash: read by read/reveal.js (form 'clash', its other sentences claimed: rdBy); OPS.reveal runs Game#clash once.
    if (e.op === 'branch' && /\bat the beginning of your next main phase, you may add\b/i.test(e.text || '') && !ctx.announcing) { if (F.condition(g, e.condition, ctx)) skip(g, ctx, 'mana added at the beginning of your next main phase'); ctx.prevDid = false; continue; }   // Scattering Stroke: no delayed mana
    // "At the beginning of the next end step, return that card to the battlefield under its owner's control. If it entered
    // under your control, …" (Phelia): the return and everything after it is one delayed trigger, run then with this ctx.
    if (!ctx.announcing && e.op === 'reanimate' && rdGy(e, ctx).leadDelay && list.indexOf(e) < list.length - 1) {
      const rest = list.slice(list.indexOf(e) + 1), now = Object.assign({}, e, { rd: Object.assign({}, e.rd, { delay: null, leadDelay: false }) });
      later(g, ctx, 'end', () => { ctx.prevDid = undefined; run(g, [now].concat(rest), ctx); });
      ctx.prevDid = true; any = true; break;
    }
    if (ctx.skipNext) { ctx.skipNext = false; continue; }      // already applied as part of the effect before it
    ctx.next = list[list.indexOf(e) + 1] || null; ctx.prevEff = list[list.indexOf(e) - 1] || null;
    // "Target player …": the player chosen as it went on the stack (chosenPlayer); gone from the game, it is not affected.
    let pinOpp = null;
    ctx.tpNow = undefined;
    if (!ctx.announcing && g.table && playerWho(e) && ((ctx.tpPick && ctx.tpPick.has(e)) || (ctx.tpFollow && ctx.tpFollow.has(e)))) {
      const pick = ctx.tpPick && ctx.tpPick.has(e) ? ctx.tpPick.get(e) : ctx.tpFollow.get(e);
      if (!playerLegal(g, pick)) { ctx.prevDid = false; continue; }
      const e0 = e;
      e = Object.assign({}, e, { target: Object.assign({}, e.target, { who: pick.self ? 'you' : 'target_opponent' }) });
      // The same effect still: its object targets and its player go with it.
      if (ctx.picked && ctx.picked.has(e0)) ctx.picked.set(e, ctx.picked.get(e0));
      if (ctx.announced && ctx.announced.has(e0)) ctx.announced.add(e);
      (ctx.tpPick = ctx.tpPick || new Map()).set(e, pick);
      pinOpp = pick.opp || null;
      ctx.tpNow = pick;   // "they control" / "that player controls" in this effect's numbers (filter.js quantity)
    }
    // ("Exile target … until this <permanent> leaves the battlefield": OPS.exile reads rd.until, read/exile.js)
    // "…create a 1/1 Insect. If you control six or more lands, create a copy instead": the second replaces the first.
    // ("…you may choose both instead" only widens the choice of the modes before it: moreModes, not a replacement.)
    // (damage dealt as one clause split in two effects, "…to each creature without flying" + "and each player" (Breath of
    // Darigaaz): the first deals all of it, so the "instead" after the second replaces the first too)
    { const nx = ctx.next && ctx.next.rd && ctx.next.rd.form === 'part' && e.rd && e.rd.form === 'deal' ? list[list.indexOf(e) + 2] || null : ctx.next; if (nx && nx.condition && !moreModesOf(nx) && RB.insteadOf(nx) && !RB.isOtherwise(nx.condition) && F.condition(g, nx.condition, ctx) === true) {
        // "Target creature gets +2/+2. If …, that creature gets +4/+4 instead" (Might of Old Krosa): the replacement, with no
        // target of its own, acts on what this one chose.
        const picks = ctx.picked && ctx.picked.get(e), one = nx.op === 'branch' && nx.sub && nx.sub.length === 1 ? nx.sub[0] : nx;
        if (picks && picks.length && e.target && (!one.target || (one.rd && one.rd.samePick) || SAME_GY_CARD(e, one)) && (one.op === e.op || SAME_GY_CARD(e, one))) {   // (T27: "counter that spell instead": read/counter_spell.js samePick)
          const sub = Object.assign({}, one, { target: e.target }, SAME_GY_CARD(e, one) ? { rd: Object.assign({}, rdGy(one, ctx), { form: 'pick' }) } : {}), rep = one === nx ? sub : Object.assign({}, nx, { sub: [sub] });
          ctx.picked.set(sub, picks); (ctx.announced = ctx.announced || new Set()).add(sub); ctx.replaceNext = { from: nx, to: rep };
          if (COV.COV.on) COV.alias(sub, one);
        }
        ctx.prevDid = false; continue; } }
    // "You may pay {3}. If you do, …": pay it or go without what follows.
    if (ctx.mayPay === undefined) ctx.mayPay = mayPay(g, ctx, list);
    if (ctx.mayPay && ctx.mayPay.paid === false && afterMayPay(e, ctx)) { ctx.prevDid = false; continue; }
    // P33h: "that player may pay {4}. If the player does, untap the creature" (Paralyze, Unifying Theory, Dance of the Dead;
    // read/branch.js other_pays): the player the trigger is about decides and pays from their own mana, not this controller.
    { const op = e.condition && RB.read(e.condition);
      if (op && op.k === 'other_pays') {
        if (ctx.announcing) { ctx.prevDid = false; continue; }
        const ev = ctx.evt || {}, h = (ev.opp && ev.opp.game) || (ev.player && ev.player.game) || g, tk = String(e.condition.text);
        let yes;
        if (ctx.otherOnce && ctx.otherOnce.has(tk)) yes = ctx.otherOnce.get(tk);   // one payment for the sentence (two effects, one condition)
        else {
          const cost = parseCost(op.mana), plan = h && !h.eliminated ? h.planPay(cost) : null;
          // "… pay {R}{R} or 2 life" (Emberwilde Djinn): life when the mana is not there (119.4: no more than they have)
          const byLife = !plan && op.life > 0 && h && !h.eliminated && h.you.life > op.life && !h.lifeFrozen();
          // (gaining control of what it already controls gets that player nothing: not paid)
          const gains = !(e.op === 'gain_control' && ctx.src && (ctx.src.home || g) === h);
          yes = gains && (!!plan || byLife) && (h.pilot.chooseMayPay ? !!h.pilot.chooseMayPay(h, ctx, { mana: plan ? op.mana : null, life: plan ? 0 : op.life }) : (!!plan || h.you.life > op.life + 10));   // the AI pays for what it gets when it can (life only with plenty)
          if (yes && plan) { h.pay(h.livePlan ? h.livePlan(cost, plan) : plan); g.note(`    ${h.name} pays ${op.mana}`); }
          else if (yes) { h.loseLife(op.life, { pay: true }); g.note(`    ${h.name} pays ${op.life} life`); }
          else g.note(`    ${h ? h.name : 'that player'} does not pay ${op.mana}${op.life ? ' or ' + op.life + ' life' : ''}`);
          (ctx.otherOnce = ctx.otherOnce || new Map()).set(tk, yes);
        }
        ctx.otherPaid = yes;
        if (!yes) { ctx.prevDid = false; continue; }
      } }
    // A tax an opponent may pay to stop this: let them decide.
    const otax = e.condition && e.op !== 'counter_spell' ? RB.read(e.condition) : null;
    // T31: "Unless any player pays {2}, …" (Rhystic Tutor, Rhystic Cave, Icy Prison; read/branch.js any_pay): each opponent in turn
    // order may pay (the first who does stops it); the controller's own option to stop their own effect is not offered
    if (otax && otax.k === 'any_pay' && !ctx.announcing) {
      const tk = 'any|' + String(e.condition.text);
      let paid = ctx.taxOnce && ctx.taxOnce.has(tk) ? ctx.taxOnce.get(tk) : null;
      if (paid == null) { const c = parseCost(otax.mana.toUpperCase()), n = c.generic + c.pips.length; paid = false;
        for (const opp of g.livingOpps()) if (g.oppPays(opp, n, { kind: 'other', src: ctx.src, effect: e, by: g })) { paid = true; break; }
        (ctx.taxOnce = ctx.taxOnce || new Map()).set(tk, paid); }
      if (paid) { ctx.prevDid = false; continue; }
    }
    const tax = e.op === 'counter_spell' ? counterTax(g, e, ctx) : otax && otax.k === 'opp_tax' ? { n: null, per: otax.per } : !(e.rd && e.rd.condRead) && oppTax(g, e, ctx);     // (a condition a part's reader owns is not a tax: Flay, read/discard.js)   // (a counter's tax is read/counter_spell.js's rd.unless)
    if (tax) {
      // "Counter target spell unless its controller pays {3}": the player whose spell it is.
      const aimed = e.op === 'counter_spell' && (ctx.picked && ctx.picked.get(e) && ctx.picked.get(e)[0] || (g.table && csEventItem(g.table, ctx)));
      if (e.op === 'counter_spell' && (!aimed || !g.table || g.table.stack.indexOf(aimed) < 0)) { ctx.prevDid = false; continue; }
      const opp = (ctx.evt && ctx.evt.opp) || (aimed && g.opps.find(p => p.game === aimed.g)) || null;
      if (!opp) { g.skip(cardName(ctx), 'opponent may pay to stop this, but no opponent is involved here'); ctx.prevDid = false; continue; }
      if (tax.per && opp.game) tax.n = tax.per === 'hand' ? opp.game.you.hand.length : opp.game.bf.filter(o => o.def.types.has(tax.per)).length;   // (read/branch.js opp_tax: counted on the paying player's side)
      if (tax.n == null) { g.skip(cardName(ctx), 'opponent tax with an unreadable amount: ' + (e.text || e.condition.text || '').slice(0, 70)); ctx.prevDid = false; continue; }
      // P33h: one payment for the sentence: "that player may pay {3}. If they don't, this Aura deals 2 damage to that player and
      // you tap that creature" (Mind Whip) is filed as two effects with the same condition; the player is asked once
      const tk = e.op !== 'counter_spell' && e.condition && e.condition.text ? String(e.condition.text) : null;
      if (tax.act) { if (g.oppActs(opp, tax.act, { src: ctx.src, spell: aimed && aimed.obj, effect: e })) { ctx.prevDid = false; continue; } }
      else if (tk && ctx.taxOnce && ctx.taxOnce.has(tk)) { if (ctx.taxOnce.get(tk)) { ctx.prevDid = false; continue; } }
      else { const paid = g.oppPays(opp, tax.n, { kind: e.op === 'counter_spell' ? 'counter' : (ctx.evt && ctx.evt.event === 'cast_spell') ? 'cast' : ctx.evt && ctx.evt.event === 'draw' ? 'draw' : 'other', src: ctx.src, spell: aimed && aimed.obj, effect: e, by: g });
        if (tk) (ctx.taxOnce = ctx.taxOnce || new Map()).set(tk, !!paid);
        if (paid) { ctx.prevDid = false; continue; } }
    }
    // "You may sacrifice this land. If you do, …": the sacrifice is the price.
    if (e.condition && !!RB.flow(e.condition, 13)) {
      if (!ctx.src || ctx.src.zone !== 'battlefield') { ctx.prevDid = false; continue; }
      if (g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, e.condition.text)) { ctx.prevDid = false; continue; }
      g.sacrifice(ctx.src);
    }
    // "Sacrifice this unless you discard a card / pay {2} / pay 2 life": pay when able, and nothing happens.
    // "Then discard a card unless you waterbend {2}" / "If this spell's additional cost was paid" (an optional waterbend cost).
    if (e.condition && !tax) {
      const ct = String(e.condition.text || '').trim();
      const wb = /^unless you waterbend \{(\d+)\}/i.exec(ct);
      const kw = ctx.src && ctx.src.def.keywords.get('waterbend');
      const add = !wb && /^if this spell'?s additional cost was paid$/i.test(ct) && kw && /^\{(\d+)\}$/.exec(kw);
      if (wb || add) {
        if (ctx.announcing) { ctx.prevDid = false; continue; }
        const n = +(wb || add)[1];
        const paid = g.payWaterbend(n);
        if (paid) g.note(`    waterbend ${n}`);
        ctx.lastCond = wb ? !paid : paid;
        if (wb ? paid : !paid) { ctx.prevDid = false; continue; }
        e = Object.assign({}, e, { condition: null });
      }
    }
    // "Any opponent may sacrifice a creature of their choice. If a player does, tap this creature, you gain 3 life, and you
    // draw a card." (Clackbridge Troll): each opponent in turn order may; the first who does sets it off (Table#oppMaySacrifice:
    // the AI when it has a creature it can spare, the person at a live table when they say so).
    { const ms = e.condition && RB.flow(e.condition, 14);
      if (ms) {
        if (ctx.announcing || !g.table) { ctx.prevDid = false; continue; }
        const what = ms[1].toLowerCase();
        const who = g.livingOpps().find(p => g.table.oppMaySacrifice(g, p, what, ctx.src));
        if (!who) { ctx.prevDid = false; continue; }
        e = Object.assign({}, e, { condition: null });
      } }
    // T5: "<effect> unless they sacrifice a creature of their choice" (Mogis, God of Slaughter; read/branch.js k 'other_sac'): the
    // player the trigger is about (its event's opponent) may sacrifice that many of that kind instead (Table#sacInstead: the AI
    // when it can spare one or the effect would put it out, the person when they say so); sacrificed: the effect does not happen
    { const os = e.condition && e.condition.text && RB.read(e.condition);
      if (os && os.k === 'other_sac') {
        if (ctx.announcing) { ctx.prevDid = false; continue; }
        // "unless target opponent sacrifices … or pays N life" (Indulgent Tormentor): the opponent is picked as for any target opponent
        const tgt = os.who === 'target opponent' ? (g.targetOpp() || null) : null;
        const opp = tgt || (ctx.evt && ctx.evt.opp && ctx.evt.opp.game ? ctx.evt.opp : null);
        if (!opp || !g.table) { skip(g, ctx, 'unless they sacrifice: no opponent the ability is about'); ctx.prevDid = false; continue; }
        const amt = os.life != null ? os.life : (F.quantity(g, e.n, ctx, 0) || 0);
        if (os.n > 0 && g.table.sacInstead(g, opp, os.n, os.what, amt, ctx)) { ctx.prevDid = false; continue; }   // (T101: n 0, life only: Athreos)
        if (os.life != null) {
          const og = opp.game, L = os.life;
          const pay = og && !og.eliminated && og.you.life > L && (og.isHuman ? !!(og.pilot.chooseMay && og.pilot.chooseMay(og, { src: ctx.src }, `you may pay ${L} life so ${g.name} doesn't get this`)) : og.you.life > 10 + L);
          if (pay) { og.loseLife(L, { pay: true }); g.note(`    ${og.name} pays ${L} life`); ctx.prevDid = false; continue; }
        }
        e = Object.assign({}, e, { condition: null });
      } }
    // "You may pay {X}, where X is less than or equal to the amount of life you gained. If you do, draw X cards" (Well of Lost Dreams).
    // "When this creature dies, you may pay {X}. If you do, return another target Zombie creature card with mana value X from
    // your graveyard to the battlefield" (Relentless Dead): the target was chosen as it went on the stack; X is its mana value,
    // paid now (the person is asked), and the target is checked again with that X.
    { const s0 = e.condition && !!RB.flow(e.condition, 15) && (e.sub || [])[0];
      if (s0 && s0.target && s0.target.object && /\bwith mana value x\b(?! or)/i.test(String(s0.target.object.text || ''))) {
        if (ctx.announcing) { ctx.prevDid = false; continue; }
        const card = ((ctx.picked && ctx.picked.get(s0)) || [])[0];
        if (!card || card.zone !== 'graveyard') { ctx.prevDid = false; continue; }
        const X = card.def.mv || 0, cost = parseCost('{' + X + '}'), plan = g.planPay(cost);
        if (!plan || (g.pilot.chooseMayPay && !g.pilot.chooseMayPay(g, ctx, { mana: '{' + X + '}', life: 0 }))) { ctx.prevDid = false; continue; }
        g.pay(g.livePlan ? g.livePlan(cost, plan) : plan); g.note(`    pays {${X}} (X=${X})`);
        g._runX = X; ctx.x = X;
        e = Object.assign({}, e, { condition: null });
      } }
    if (e.condition && !!RB.flow(e.condition, 16)) {
      if (ctx.announcing) { ctx.prevDid = false; continue; }
      const cap = Math.min((ctx.evt && ctx.evt.amount) || 0, g.available(), Math.max(0, g.you.library.length - 10));
      const plan = cap > 0 ? g.planPay(parseCost('{' + cap + '}')) : null;
      if (!plan) { ctx.prevDid = false; continue; }
      g.pay(plan); g.note(`    pays {${cap}}`);
      e = Object.assign({}, e, { condition: null, n: { kind: 'fixed', value: cap } });
    }
    // "They may tap that permanent. If they don't, you create a Vampire" (Charismatic Conqueror): they tap it unless they need it now.
    if (e.condition && !!RB.flow(e.condition, 17)) {
      const o = ctx.evt && ctx.evt.obj, h = o && o.home;
      if (ctx.announcing || !o || !h || o.zone !== 'battlefield') { ctx.prevDid = false; continue; }
      const needs = o.def.tokenMana || o.def.manaAbilities.length || (h.isCreature(o) && h.hasKw(o, 'haste'));
      if (!needs) { o.tapped = true; h.dirty(); g.note(`    ${h.name} taps ${o.def.name}`); ctx.prevDid = false; continue; }
      e = Object.assign({}, e, { condition: null });
    }
    // "Each opponent discards two cards unless they discard a nonland card" (Bandit's Talent; filed as two modes, read/discard.js
    // rdOnly): no modes; the one option reads the whole sentence
    if (e.op === 'modal' && e.rdOnly != null && e.modes && e.modes.options && e.modes.options[e.rdOnly]) e = { op: 'branch', sub: e.modes.options[e.rdOnly], text: e.text };
    // "This creature deals 1 damage to target creature unless that creature's controller has this creature deal 2 damage to
    // them" (Dwarven Scorcher; filed as two modes, read/damage.js rdUnless): no modes; that controller may take the 2 instead
    if (e.op === 'modal' && e.rdUnless) {
      const sub = e.modes.options[0];
      if (!ctx.announcing && ctx.src) {
        const tg = ((ctx.picked && ctx.picked.get(sub[0])) || [])[0], h = tg && tg.zone === 'battlefield' && legalTarget(g, tg, ctx) ? tg.home || g : null, n = e.rdUnless.n;
        if (h && !h.eliminated && h.pilot.chooseUnlessDamage && h.pilot.chooseUnlessDamage(h, ctx, { n, src: ctx.src })) {
          g.note(`    ${h.name} has ${ctx.src.def.name} deal ${n} damage to them`);
          if (h === g) g.damageYou(n, ctx.src); else g.damageOpp(g.opps.find(p => p.game === h), n, { src: ctx.src, damage: true });
          ctx.prevDid = false; any = true; continue;
        }
      }
      e = { op: 'branch', sub, text: e.text };
    }
    // Barbarian Bully: "…unless a player has this creature deal 4 damage to them." Each player, in turn order from the active
    // player, may; the first who does takes the damage (dealt by the creature: infect, lifelink, prevention apply) and the effect
    // does not happen. The AI never does (pilot.chooseUnlessDamage); the person is asked (human.js).
    { const bm = e.condition && RB.flow(e.condition, 18);
      if (bm) {
        if (ctx.announcing || !g.table || !ctx.src) { ctx.prevDid = false; continue; }
        const T = g.table, n = F.WORD_NUM[bm[1].toLowerCase()] || +bm[1];
        const at = Math.max(0, T.games.indexOf(T.active)), order = T.games.slice(at).concat(T.games.slice(0, at)).filter(h => !h.eliminated && !h.dead);
        let took = null;
        for (const h of order) if (h.pilot.chooseUnlessDamage && h.pilot.chooseUnlessDamage(h, ctx, { n, src: ctx.src })) { took = h; break; }
        if (took) {
          g.note(`    ${took.name} has ${ctx.src.def.name} deal ${n} damage to them`);
          if (took === g) g.damageYou(n, ctx.src); else g.damageOpp(g.opps.find(p => p.game === took), n, { src: ctx.src, damage: true });
          ctx.prevDid = false; continue;
        }
        e = Object.assign({}, e, { condition: null });
      } }
    let unlessDone = false;
    if (e.condition && !tax && !(e.rd && e.rd.condRead)) {
      const ct = String(e.condition.text || '').trim().replace(/\s*\((?:one|two|three|four|five|\w+) energy counters?\)/i, '');
      const um = /^unless you (?:discard (a|an|one|two|three) cards?|pay ((?:\{[^}]+\})+)(?: for each [^.,]+)?|pay (\d+) life|sacrifice an? (land|creature|artifact|enchantment|permanent))(?![a-z])/i.exec(ct);
      const each = um ? /^unless you pay (?:\{[^}]+\})+ for each ([^.,]+)/i.exec(ct) : null;
      if (um && um[2] && ct.slice(um[0].length).replace(/^[.\s]+/, '')) { g.skip(cardName(ctx), 'condition: ' + e.condition.text); ctx.prevDid = false; continue; }   // "…{10}. This cost is reduced…": a cost read only whole
      if (um && um[2]) {
        // "unless you pay {1} for each card in your hand" (Megatherium): the cost times the count; {E} is energy (Static Prison).
        let mana = um[2].toUpperCase();
        if (each) { const k = F.quantity(g, { kind: 'variable', formula: 'for each ' + each[1] }, ctx, null); if (k == null) { g.skip(cardName(ctx), 'condition: ' + e.condition.text); ctx.prevDid = false; continue; } mana = k > 0 ? mana.repeat(k) : ''; }
        const en = (mana.match(/\{E\}/g) || []).length;
        if (en) {
          if (ctx.announcing) { ctx.prevDid = false; continue; }
          const pc = g.you.pcounters = g.you.pcounters || {};
          const pay = (pc.energy || 0) >= en && (g.pilot.chooseUnless ? g.pilot.chooseUnless(g, ctx, { energy: en, text: e.condition.text }) : true);   // the AI pays energy it has (energy has no other use but other energy costs)
          if (pay) { pc.energy -= en; g.note(`    pays ${en} energy`); ctx.prevDid = false; continue; }
          e = Object.assign({}, e, { condition: null });
        } else if (!mana) { ctx.prevDid = false; continue; }      // a cost of nothing: paid
        else um[2] = mana;
      }
      // "sacrifice it unless you tap an untapped permanent you control" (Command Bridge; read/branch.js FLOW 37): the person picks
      // one to tap (human.js chooseUnless w.tap), the AI taps the one it would give up first
      const ut = !um && RB.flow(e.condition, 37);
      if (ut) {
        if (ctx.announcing) { ctx.prevDid = false; continue; }
        unlessDone = true;
        const kind = ut[1].toLowerCase();
        const cands = g.bf.filter(o => o !== ctx.src && !o.tapped && (kind === 'permanent' || (kind === 'creature' ? g.isCreature(o) : o.def.types.has(kind))));
        let paid = false;
        if (cands.length && g.pilot.chooseUnless) paid = g.pilot.chooseUnless(g, ctx, { tap: cands, tapKind: kind, text: e.condition.text });
        else if (cands.length) { const [o] = g.pilot.chooseSacrifice(g, cands, 1, ctx.src); if (o) { o.tapped = true; g.dirty(); if (g.tappedNow) g.tappedNow([o]); g.note(`    taps ${o.def.name}`); paid = true; } }
        if (paid) { ctx.prevDid = false; continue; }
      }
      // "unless you sacrifice two lands / return a land you control to its owner's hand / discard a land card / exile a card
      // from your graveyard" (read/branch.js unlessPick): pick that many of them; the person picks (human.js chooseUnless w.pick)
      const up = !um && !ut && RB.unlessPick(e.condition.text);
      if (up) {
        if (ctx.announcing) { ctx.prevDid = false; continue; }
        unlessDone = true;
        const fits = o => (!up.type || (up.type === 'permanent' ? true : up.type === 'creature' ? (o.zone === 'battlefield' ? g.isCreature(o) : o.def.types.has('creature')) : up.type === 'land' ? o.def.isLand : o.def.types.has(up.type)))
          && (!up.sub || (o.zone === 'battlefield' ? F.hasSub(g, o, up.sub) : (o.def.subLc || []).includes(up.sub)))
          && (!up.notSub || !(o.def.subLc || []).includes(up.notSub)) && (!up.untapped || !o.tapped);
        const gy = g.you.graveyard;
        const cands = up.act === 'discard' ? g.you.hand.filter(fits)
          : up.act === 'exile_gy' ? (up.top ? (gy.length && fits(gy[gy.length - 1]) ? [gy[gy.length - 1]] : []) : gy.filter(fits))
          : g.bf.filter(o => o.zone === 'battlefield' && o !== ctx.src && fits(o));   // (never the permanent that asks: "another" or not)
        let picks = null;
        if (cands.length >= up.n) {
          if (g.pilot.chooseUnless) picks = g.pilot.chooseUnless(g, ctx, { pick: up, cands, text: e.condition.text }) || null;
          else picks = up.act === 'sacrifice' || up.act === 'return' ? g.pilot.chooseSacrifice(g, cands, up.n, ctx.src) : cands.slice().sort((x, y) => (x.def.mv || 0) - (y.def.mv || 0)).slice(0, up.n);
        }
        if (picks && picks.length >= up.n) {
          for (const o of picks.slice(0, up.n)) {
            if (up.act === 'sacrifice') { g.note(`    sacrifices ${o.def.name}`); g.sacrifice(o); }
            else if (up.act === 'return') { g.note(`    returns ${o.def.name} to hand`); g.move(o, 'hand'); }
            else if (up.act === 'discard') g.discard(o);
            else { g.note(`    exiles ${o.def.name} from the graveyard`); g.move(o, 'exile'); }
          }
          g.dirty(); ctx.prevDid = false; continue;
        }
      }
      if (um && e.condition) {
        unlessDone = true;
        let paid = false;
        // "Sacrifice The Gitrog Monster unless you sacrifice a land": the one to give up, if there is one (never the source).
        const sacs = um[4] ? g.bf.filter(o => o !== ctx.src && (um[4].toLowerCase() === 'permanent' || (um[4].toLowerCase() === 'land' ? o.def.isLand : um[4].toLowerCase() === 'creature' ? g.isCreature(o) : o.def.types.has(um[4].toLowerCase())))) : null;
        if (sacs && !sacs.length) paid = false;
        else if (g.pilot.chooseUnless) paid = g.pilot.chooseUnless(g, ctx, { discard: um[1] ? F.WORD_NUM[um[1].toLowerCase()] || 1 : 0, mana: um[2] ? um[2].toUpperCase() : null, life: um[3] ? +um[3] : 0, sacrifice: sacs, sacKind: um[4] ? um[4].toLowerCase() : null, text: e.condition.text });
        else if (sacs) { const [o] = g.pilot.chooseSacrifice(g, sacs, 1, ctx.src); if (o) { g.note(`    sacrifices ${o.def.name}`); g.sacrifice(o); paid = true; } }
        else if (um[1]) { const k = F.WORD_NUM[um[1].toLowerCase()] || 1; if (g.you.hand.length >= k) { for (const o of g.pilot.chooseDiscard(g, k)) g.discard(o); paid = true; } }
        else if (um[2]) { const cost = parseCost(um[2].toUpperCase()), plan = cost.x ? null : g.planPay(cost);
          if (plan && (!g.pilot.payUnless || g.pilot.payUnless(g, cost.generic + cost.pips.length, { who: 'self', effect: e, src: ctx.src }) !== false)) { g.pay(plan); g.note(`    pays ${um[2].toUpperCase()}`); paid = true; } }
        else if (um[3] && g.you.life > +um[3] + 10) { g.loseLife(+um[3]); paid = true; }
        if (paid) { ctx.prevDid = false; continue; }
      }
    }
    // "Choose target creature card in your graveyard. If that card's mana value is … return it to the battlefield.
    //  Otherwise, put it into your hand." (Meren): choose the card first; both arms then act on it.
    // The card is a target (115.1): chosen as the trigger goes on the stack (announce: chooseThatCard), and if it has left the
    // graveyard by then (a new object, 400.7) the ability does nothing (608.2b).
    if (isThatCardBranch(e)) {
      if (ctx.announcing) return did;
      const pinned = ctx.picked && ctx.announced && ctx.announced.has(e);
      ctx.chosen = pinned ? (ctx.picked.get(e) || []).filter(o => legalTarget(g, o, ctx))[0] || null : chooseThatCard(g, e, ctx);
      if (!ctx.chosen) { ctx.lastCond = null; ctx.skipChosen = true; ctx.prevDid = false; continue; }
      ctx.skipChosen = false;
    }
    if (ctx.skipChosen && e.condition && !!RB.flow(e.condition, 19)) { ctx.skipChosen = false; continue; }
    // Goblin Welder: swap an artifact you control for a better one in your graveyard.
    if (e.op === 'branch' && e.condition && !!RB.flow(e.condition, 20)) {
      const art = o => o.def.types.has('artifact');
      const back = g.you.graveyard.filter(art).sort((x, y) => y.def.mv - x.def.mv)[0];
      const out = g.bf.filter(o => art(o) && o !== ctx.src).sort((x, y) => (x.def.isToken ? -1 : x.def.mv) - (y.def.isToken ? -1 : y.def.mv))[0];
      if (back && out && back.def.mv >= (out.def.isToken ? 0 : out.def.mv) + 2) {
        g.note(`    swap ${out.def.name} for ${back.def.name} from the graveyard`);
        g.sacrifice(out); g.move(back, 'battlefield'); any = true; ctx.prevDid = true;
      } else ctx.prevDid = false;
      continue;
    }
    // Satya: "At the beginning of the next end step, sacrifice that token unless you pay an amount of {E} equal to its mana value."
    if (e.condition && !!RB.flow(e.condition, 21)) {
      const made = (ctx.copyTokens || []).slice(), sac = /sacrifice/i.test((ctx.abilityText || '') + ' ' + JSON.stringify(e.sub || []));
      // T96: "exchange control of this creature and target creature …, then sacrifice that creature unless you pay an amount of {E}
      // equal to its mana value" (Volatile Stormdrake): now, about the creature the effect before gave you (ctx.last), not later
      if (!made.length && /^sacrifice/.test(e.op || '')) {
        if (ctx.announcing) continue;
        const o = (ctx.last || []).filter(x => x && x !== ctx.src && x.zone === 'battlefield' && (x.home || g) === g).pop();
        if (!o) { ctx.prevDid = false; continue; }
        const pc = g.you.pcounters = g.you.pcounters || {}, need = o.def.mv || 0;
        if ((pc.energy || 0) >= need && (!g.pilot.keepTokenForEnergy || g.pilot.keepTokenForEnergy(g, o, need))) { pc.energy -= need; g.note(`    pays ${need} energy to keep ${o.def.name}`); ctx.prevDid = false; }
        else { any = g.sacrifice(o) || any; ctx.prevDid = true; }
        continue;
      }
      if (made.length) later(g, ctx, 'end', () => { for (const o of made) { if (o.zone !== 'battlefield') continue; const pc = g.you.pcounters = g.you.pcounters || {}, need = o.def.mv || 0;
        if ((pc.energy || 0) >= need && g.pilot.keepTokenForEnergy && g.pilot.keepTokenForEnergy(g, o, need)) { pc.energy -= need; g.note(`    pays ${need} energy to keep ${o.def.name}`); }
        else if (sac) g.sacrifice(o); else g.move(o, 'exile'); } });
      ctx.prevDid = made.length > 0; continue;
    }
    // Cascade written out as a triggered ability ("Cascade, cascade"): it is played as the spell is cast (Game#cascade).
    if (e.op === 'play_from_zone' && RPZ.of(e, ctx.rec && ctx.rec.a, ctx.src && ctx.src.def).by === 'cascade') { ctx.prevDid = true; continue; }
    // "Exile target creature if its power is less than or equal to the revealed card's power" (Titan's Presence):
    // the revealed card (an additional cost) caps which creature is worth targeting.
    if (e.condition && e.target && e.target.object && !!RB.flow(e.condition, 22)) {
      const rv = ctx.src && ctx.src.revealed, pt = /toughness/i.test(e.condition.text) ? 'toughness' : 'power';
      if (!rv) { ctx.prevDid = false; continue; }
      const cap = Math.max(0, pt === 'power' ? (rv.def.basePower || 0) : (rv.def.baseToughness || 0));
      const capped = Object.assign({}, e, { condition: null, target: Object.assign({}, e.target, { object: Object.assign({}, e.target.object, { [pt + '_cmp']: { op: '<=', n: cap } }) }) });
      const did = run(g, [capped], ctx); any = any || did; ctx.prevDid = did;
      continue;
    }
    // "When you next cast an instant or sorcery spell this turn, copy that spell": a delayed trigger, set up now (Game#_emit).
    // Same trigger worded "When you cast your next instant or sorcery spell this turn" (Twinferno).
    { const nx = e.condition && RB.flow(e.condition, 24);
      if (nx && !ctx.announcing) {
        const text = String(e.text || ctx.abilityText || '').trim();
        (g.delayedCast = g.delayedCast || []).push({ turn: g.table ? g.table.turnId() : g.turnKey, types: [nx[1], nx[2]].filter(Boolean).map(w => w.toLowerCase()), src: ctx.src,
          rec: { a: { kind: 'triggered', trigger: { event: 'cast_spell' }, effects: [Object.assign({}, e, { condition: null })], text: String(e.condition.text).trim() + ', ' + text }, idx: 'delayed:' + e.op, granted: true } });
        g.note(`    the next ${nx[1]}${nx[2] ? ' or ' + nx[2] : ''} spell this turn will be copied`);
        any = true; ctx.prevDid = true; continue;
      }
      if (nx) continue; }
    // "Sacrifice them at the beginning of the next end step" (Mobilize) filed with its timing as a condition: the op
    // itself delays it (sacrifice_forced / exile of what was just made), so run it without the condition.
    if (e.condition && e.op === 'sacrifice_forced' && e.rd && e.rd.condRead) {   // (read/sacrifice_forced.js: the condition is its timing)
      const did = run(g, [Object.assign({}, e, { condition: null })], ctx); any = any || did; ctx.prevDid = did;
      continue;
    }
    // "Put a +1/+1 counter on target creature. If that's another creature, it gains …" (Archpriest of Shadows, Guardian
    // Scalelord): the creature an earlier part of this ability chose is not this one.
    if (e.condition && !!RB.flow(e.condition, 26)) {
      if (ctx.announcing) { ctx.prevDid = false; continue; }
      let that = null;
      if (ctx.picked) for (const b of list.slice(0, Math.max(0, list.indexOf(e)))) for (const o of ctx.picked.get(b) || []) if (o && !o.kind && o.def) that = o;
      if (!that && ctx.last) that = ctx.last.find(o => o && o.def) || null;
      if (!that || that === ctx.src) { ctx.prevDid = false; continue; }
      ctx.last = [that]; ctx.aimed = [that];
      e = Object.assign({}, e, { condition: null }, e.target ? {} : { target: { who: 'any', object: { types: ['creature'], other: true, text: 'that creature' } } });   // backup: "it" is that creature
    }
    // "When that creature dies this turn, …" (Searing Blood, Kelsien, Felonious Rage, Make Your Mark): a delayed trigger on
    // the creature an earlier part of this ability chose; it runs as that creature dies, this turn only, with it as "it".
    if (e.condition && !!RB.flow(e.condition, 27)) {
      if (ctx.announcing) { ctx.prevDid = false; continue; }
      const before = list.slice(0, Math.max(0, list.indexOf(e))), crit = o => o && !o.kind && o.def && o.zone === 'battlefield' && (o.home || g).isCreature(o);
      let that = null, gone = null;
      if (ctx.picked) for (const b of before) for (const o of ctx.picked.get(b) || []) { if (crit(o)) that = o; else if (o && !o.kind && o.def && o.def.isCreature && o.zone === 'graveyard') gone = o; }
      if (!that && /^choose target creature\b/i.test(String(e.text || ''))) { const all = [g, ...(g.table ? g.table.games.filter(x => x !== g && !x.eliminated) : [])].flatMap(x => x.bf.filter(o => x.isCreature(o)));
        that = all.length ? (g.pilot.chooseDelayedDies ? g.pilot.chooseDelayedDies(g, all, ctx.src) : null) : null; }
      if (!that && ctx.last) that = ctx.last.find(crit) || null;
      if (!that && !gone) { ctx.prevDid = false; continue; }
      const clip = t => String(t || '').replace(/^(?:choose (?:another )?target [^.]*\.\s*)?when that creature dies this turn,\s*/i, '');
      const later = e.op === 'branch' ? (e.sub || []).map(x => Object.assign({}, x, { text: clip(x.text) })) : [Object.assign({}, e, { condition: null, text: clip(e.text) })];
      const name = cardName(ctx), tid = g.table ? g.table.turnId() : g.turnKey;
      const src = ctx.src, carry = carryOf(ctx), text = String(e.text || ctx.abilityText || '').trim();
      const fn = dead => {
        if (g.eliminated || g.over || !src) return;
        g.queueDelayed(src, text, { effects: later, carry: Object.assign({}, carry, { last: [dead] }), evt: { obj: dead, opp: dead.home && dead.home !== g && g.opps ? g.opps.find(p => p.game === dead.home) : null } });
      };
      if (!that) fn(gone);                                       // it already died as this resolved (Searing Blood's 2 damage)
      else (that.whenDies = that.whenDies || []).push({ turn: tid, fn });
      ctx.prevDid = true; any = true; continue;
    }
    // "If that spell is countered this way, put it on top of its owner's library / exile it / return it to its owner's hand
    // instead of into that player's graveyard" (Memory Lapse, Dissipate, Remand): the countered card goes there rather than the
    // graveyard. Anything else the clause says ("then you may cast it", "its controller may put a creature card …") runs with
    // the countered card as "it".
    // the same clause as an effect of its own (Lapse of Certainty): the counter already sent the card there
    if (e.rdCtr && !e.condition) { ctx.prevDid = !!ctx.countered; if (ctx.countered && COV.COV.on) COV.paid(e, g); continue; }
    // "If you do, you may cast the copy …" after "copy the exiled card" (read/copy_spell.js rdDone): the copy op cast it
    if (e.rdDone) continue;
    if (e.condition && !!RB.flow(e.condition, 28)) {
      const k = ctx.countered;
      if (ctx.announcing || !k) { ctx.prevDid = false; continue; }
      // the "… instead" clauses (rdCtr) were the counter's destination (read/counter_spell.js rd.dest: Table#counter sent the
      // card there); the rest run with the countered card as "it"
      const sub = e.op === 'branch' && (e.sub || e.subs || []);
      if (COV.COV.on) for (const s of (sub && sub.length ? sub : [e])) if (s.rdCtr) COV.paid(s, g);   // (done by the counter: Table#counter)
      const rest = (sub && sub.length ? sub : [e]).filter(s => !s.rdCtr).map(s => (s === e ? Object.assign({}, e, { op: e.op === 'branch' ? 'noop' : e.op, condition: null }) : s));
      ctx.last = [k.obj];
      if (rest.length) run(g, rest, Object.assign(ctx, { prevDid: undefined }));
      ctx.prevDid = true; any = true; continue;
    }
    // A delayed effect: "Draw a card at the beginning of the next turn's upkeep" (Mishra's Bauble), "Return those cards …
    // at the beginning of the next end step" (Ghostway), "Discard three cards at the beginning of the next end step" (Ideas
    // Unbound). Run then — the next end step whoever's turn it is (Table#active), the next upkeep whoever's — with what this
    // effect knew now (the cards exiled, the tokens made).
    // (Also with the timing only in its text: "At the beginning of the next end step, return those creatures to their owner's
    // hand" (Random Encounter), the creatures "those creatures" named as it resolved.)
    // "Destroy that creature at end of combat" (Deathgazer, Dread Specter), the timing filed as its condition: a delayed trigger at
    // the end of this combat, about the same object (400.7: not if it left the battlefield meanwhile).
    if (e.condition && !!RB.flow(e.condition, 29) && (e.op === 'destroy' || e.op === 'exile' || e.op === 'bounce') && (e.op === 'exile' && !!(RD_EX.read(e, ctx.rec ? ctx.rec.a : null, ctx.src && ctx.src.def) || {}).anaphor)) {   // (a bounce's "at end of combat" is OPS.bounce's: read/bounce.js form 'later')   // (a destroy's "at end of combat" is OPS.destroy's: read/destroy.js form 'later')
      if (ctx.announcing) { ctx.prevDid = false; continue; }
      const lat = Object.assign({}, e, { condition: null, text: String(e.text || '').replace(/\s*at end of combat\b/i, '').trim() });
      const src = ctx.src, carry = carryOf(ctx), text = String(e.text || ctx.abilityText || '').trim();
      const evt = ctx.evt ? Object.assign({}, ctx.evt, { objEntry: ctx.evt.obj ? ctx.evt.obj.bfEntries || 0 : undefined }) : undefined;
      later(g, ctx, 'combat', () => { if (!g.eliminated && !g.over && src) g.queueDelayed(src, text, { effects: [lat], carry, evt }); });
      ctx.prevDid = true; continue;
    }
    // ("When The Scarab God dies, return it to its owner's hand at the beginning of the next end step": OPS.bounce, read/bounce.js 'later')
    // (T80: an exile read as 'later' is OPS.exile's own delayed trigger, about what this ability made or brought back: the copy
    // made here would lose its reading and exile nothing — Puppeteer Clique, Coalstoke Gearhulk)
    const exLater = e.op === 'exile' && (RD_EX.read(e, ctx.rec ? ctx.rec.a : null, ctx.src && ctx.src.def) || {}).form === 'later';
    { const dl = exLater ? null : ((e.condition && !(e.op === 'destroy' && rdDestroy(e, ctx).form === 'later') && !(e.op === 'bounce' && rdP20(e, ctx).form === 'later') && !(e.op === 'discard' && e.rd && e.rd.condRead) && RB.flow(e.condition, 30))
        || (!e.condition && e.op !== 'branch' && e.op !== 'modal' && !(e.op === 'bounce' && rdP20(e, ctx).form === 'later') && !(e.rd && e.rd.gy) && /^at the beginning of (the|your) next (end step|turn'?s upkeep|upkeep), /i.exec(String(e.text || '').trim()))
        || ((e.op === 'reanimate' || e.op === 'return_from_gy') && !e.condition && /^(?:end|yourEnd)$/.test(rdGy(e, ctx).delay || '') && rdGy(e, ctx).form !== 'blink' ? ['', rdGy(e, ctx).delay === 'yourEnd' ? 'your' : 'the', 'end step'] : null)
        || ((e.op === 'reanimate' || e.op === 'return_from_gy') && !e.condition && /upkeep/i.test(rdGy(e, ctx).delay || '') && rdGy(e, ctx).form !== 'blink' ? ['', rdGy(e, ctx).delay === 'yourUpkeep' ? 'your' : 'the', 'upkeep'] : null)   // P19: "at the beginning of your next upkeep" (Breathkeeper Seraph)   // P19: read/reanimate.js
        || (e.op === 'draw' && e.rd && e.rd.delay ? ['', e.rd.delay.whose, e.rd.delay.when] : null));   // "…draw up to two cards at the beginning of the next turn's upkeep" (Arcane Denial: read/draw.js)
      if (dl) {
        if (ctx.announcing) { ctx.prevDid = false; continue; }
        const later = Object.assign({}, e, { condition: null, duration: e.condition ? e.duration : undefined, text: String(e.text || '').trim().replace(/^at the beginning of (?:the|your) next (?:end step|turn'?s upkeep|upkeep), (\w)/i, (m0, c) => c.toUpperCase()).replace(/\s*at the beginning of (?:the|your) next (?:end step|turn'?s upkeep|upkeep)/i, '') });
        if (later.rd && later.rd.delay) later.rd = Object.assign({}, later.rd, { delay: null, leadDelay: false });   // drawn / returned then, not delayed again
        if (later.rd && /end step/i.test(dl[2]) && /^(?:end|yourEnd)$/.test(later.rd.when || '')) later.rd = Object.assign({}, later.rd, { when: 'now' });   // T29: sacrificed then, not at the end step after (Mardu Siegebreaker)
        const src = ctx.src, carry = carryOf(ctx), text = String(e.text || ctx.abilityText || '').trim();
        const evt0 = later.rd && later.rd.gy && ctx.evt ? ctx.evt : undefined;
        // a graveyard return delayed by its own words takes the riders of its sentence with it ("… with an additional +1/+1 counter
        // on it at the beginning of the next end step. That creature is a black Zombie …", Grave Betrayal)
        const rest = later.rd && later.rd.gy ? list.slice(list.indexOf(e) + 1) : [];
        const fn = () => { if (!g.eliminated && !g.over && src) g.queueDelayed(src, text, Object.assign({ effects: [later].concat(rest), carry }, evt0 ? { evt: evt0 } : {})); };
        // "your next upkeep / end step" is this player's own (Rally the Ancestors cast on another player's turn); "the next" is
        // whoever's comes first.
        const yours = /^your$/i.test(dl[1]);
        if (/end step/i.test(dl[2])) (yours ? g : ((g.table && g.table.active) || g)).endStep.push(fn);
        else if (yours) (g.atUpkeep = g.atUpkeep || []).push(fn);
        else (g.table ? g.table.nextUpkeep : (g.atUpkeep = g.atUpkeep || [])).push(fn);
        ctx.prevDid = true; any = true;
        if (rest.length) break;
        continue;
      } }
    if (moreModesOf(e)) {     // read by the modes before it (moreModes)
      // it took effect only when a second mode was chosen (and the modes ran): coverage sees the clause then
      const pm = list[list.indexOf(e) - 1], mp = pm && ctx.modePicks && ctx.modePicks.get(pm);
      if (COV.COV.on && !ctx.announcing && pm && pm.op === 'modal' && mp && mp.length > Math.max(1, (pm.modes && pm.modes.choose) || 1)) COV.paid(e, g);
      continue;
    }
    // T16: "Whenever <event> this turn, <effect>" / "When you next attack this turn, <effect>" (read/branch.js turn_when): the
    // effect makes a delayed triggered ability (603.7c) of its controller's for the rest of the turn; nothing happens now.
    // T55: "The next time you would draw a card this turn, <effect> instead" (read/branch.js next_draw): a one-shot replacement
    // of this player's next draw this turn (Game#draw runs the effect in its place, its targets chosen then); nothing now
    if (e.condition && e.rdCond === 'next_draw' && ctx.nextDrawApply !== e) {
      if (ctx.announcing) { ctx.prevDid = false; continue; }
      (g.nextDrawReps = g.nextDrawReps || []).push({ turn: g.table ? g.table.turnId() : g.turnKey, e, src: ctx.src, abilityText: ctx.abilityText });
      g.note(`    the next time ${g.name} would draw a card this turn: ${String(e.text || e.op).replace(/^the next time you would draw a card this turn, /i, '')}`);
      ctx.prevDid = true; any = true;
      continue;
    }
    if (e.condition && RB.read(e.condition).k === 'turn_when') {
      if (ctx.announcing) { ctx.prevDid = false; continue; }
      ctx.prevDid = turnWhen(g, e, ctx, RB.read(e.condition)); any = any || ctx.prevDid;
      continue;
    }
    if (e.condition && !tax && !unlessDone && !(e.rd && e.rd.condRead) && !e.rdCond && !(ctx.activated && !!RB.flow(e.condition, 31))) {   // ("…and only if", "Activate only during your upkeep": an activation condition, checked as it was activated)
      // "Otherwise" is the other arm of the condition just before it.
      const otherwise = RB.isOtherwise(e.condition);
      const r = ctx.mayPay && ctx.mayPay.paid && RB.isDid(e.condition, ['you', 'they']) ? true
        : adaptFreeNow(g, e, ctx) ? true   // T36: Biomancer's Familiar's mark (rd.form 'adapt_free'): this adapt as though no counters
        : otherwise ? (ctx.lastCond == null ? null : !ctx.lastCond) : F.condition(g, e.condition, ctx);
      if (!otherwise) ctx.lastCond = r;
      if (r === null) { g.skip(cardName(ctx), 'condition: ' + e.condition.text); ctx.prevDid = false; continue; }
      if (!r) { ctx.prevDid = false; continue; }
    }
    // Live play: "you may …" is the person's to decide (the batch pilot always does it).
    // A lone effect with no text of its own: the trigger's words after its head ("Whenever a creature you control is dealt
    // damage, you may have The Sensational She-Hulk deal that much damage to any target.").
    // ("At the beginning of your upkeep, if you control three or more creature tokens, you may transform this creature":
    // the intervening "if" clause is passed over too — Poppet Stitcher.)
    // P37: read once (read/optional.js, e.rdMay): the person is asked with the card's words, the AI through chooseOptional.
    // POOLA: "You may behold a <quality>. If you do, …" (read/keyword.js beholdMay): with no such permanent or card nothing
    // happens; else the player is asked, beholds (the AI's pick / the person's choice, Game#beholdPick), and the effect runs
    { const bm = !ctx.announcing && require('./read/keyword').beholdMay(e);
      if (bm) {
        const can = g.beholdPick(bm, ctx.src, false);
        const yes = !!can && (g.pilot.chooseMay ? !!g.pilot.chooseMay(g, ctx, 'behold ' + (/^[aeiou]/.test(bm.sub) ? 'an ' : 'a ') + bm.sub) : true);
        if (!yes) { if (can) g.note(`    ${g.name} declines to behold`); ctx.prevDid = false; continue; }
        const pick = g.beholdPick(bm, ctx.src, true) || can;
        g.note(`    beholds ${pick.def.name}`); if (pick.zone === 'hand') g.revealed([pick], 'hand');
        const c = Object.assign({}, e, { condition: null }); if (e.rd) Object.defineProperty(c, 'rd', { value: e.rd, enumerable: false, writable: true, configurable: true });
        const d0 = e.op === 'branch' ? runList(g, e.sub || [], ctx) : runList(g, [c], ctx);
        ctx.prevDid = d0; any = any || d0; continue;
      }
    }
    ctx.mayYesFor = ctx.mayPre && ctx.mayPre === e ? e : null;
    { const M = OPT.of(e, ctx.rec && ctx.rec.a, ctx.src && ctx.src.def);
      // "You may sacrifice a land. If you do, search …" filed as one branch whose first step is the optional one (Springbloom
      // Druid): asked once; no, nothing happens; yes, the first step is done, and the rest only if it was (608.2c)
      if (e.op === 'branch' && !ctx.announcing && (!e.condition || (RB.read(e.condition) || {}).k === 'may' && !RB.flow(e.condition, 13)) && Array.isArray(e.sub) && e.sub.length >= 2 && M && !M.unread && !M.implied
        && M.who === 'you' && (M.gates === 'effect' || (M.gates === 'cost' && M.verb === 'pay' && e.sub[0] && e.sub[0].rd && e.sub[0].rd.payFirst)) && M.ifDo && e.sub[0] && !e.sub[0].condition && !(e.sub[0].op === 'branch' || e.sub[0].op === 'modal')) {
        const first = e.sub[0], words = String(M.words || '').replace(/\.\s*if you do\b.*$/i, '');
        const yes = g.pilot.chooseMay ? !!g.pilot.chooseMay(g, ctx, words) : g.pilot.chooseOptional ? !!g.pilot.chooseOptional(g, ctx, M, first) : true;
        if (!yes) { g.note(`    ${g.name} declines: ${words}`); ctx.prevDid = false; continue; }
        const pre = ctx.mayPre; ctx.mayPre = first; ctx.mayYesSeat = g;
        let d0 = false; try { d0 = runList(g, [first], ctx); } finally { ctx.mayPre = pre; }
        const d1 = d0 ? runList(g, e.sub.slice(1), ctx) : false;
        ctx.prevDid = d0; any = any || d0 || d1; continue;
      }
      if (!ctx.announcing && ((e.op !== 'modal' && e.op !== 'branch') || (M && M.span === 'all')) && OPT.askedByRun(M) && ctx.mayAsked !== e) {
        const yes = g.pilot.chooseMay ? !!g.pilot.chooseMay(g, ctx, M.words) : g.pilot.chooseOptional ? !!g.pilot.chooseOptional(g, ctx, M, e) : true;
        if (!yes) { g.note(`    ${g.name} declines: ${M.words}`); ctx.prevDid = false; if (M.span === 'all') break; continue; }   // (T81: the choice covers the whole ability)
        ctx.mayAsked = e; ctx.mayAskedRd = e.rd || null; ctx.mayYesFor = e; ctx.mayYesSeat = g; } }
    // "That player" / "target player" on an Aura that enchants a player (a curse) is the enchanted player.
    g.thatOpp = pinOpp || thatOppOf(g, ctx);
    g.thatBound = g.thatOpp;   // RF3: the one player "that player controls" means (filter.js), restored as runList ends
    // T83: "… and each creature that player [or that planeswalker's controller] controls" (read/filter.js thatAll): the player
    // (or the planeswalker's controller) an earlier effect of this list targeted
    if (e && e.target && e.target.object && e.target.object.thatCtl === 'all') { const b = thatAllBound(g, list, e, ctx); if (b) g.thatBound = b; }
    // Curse of Opulence: "Each opponent attacking that player does the same" — the attacker gets the Gold.
    if (e.op === 'create_token' && (RD_CT.read(e, ctx.rec ? ctx.rec.a : null, ctx.src && ctx.src.def) || {}).sameForAttackers) {
      const h = ctx.evt && ctx.evt.controller === 'opp' && ctx.evt.opp && ctx.evt.opp.game;
      const d0 = !!h && !h.eliminated && !ctx.announcing && !!OPS.create_token(h, Object.assign({}, e, { target: { who: 'you' } }), { src: ctx.src, phantom: false });
      ctx.prevDid = d0; any = any || d0; continue;
    }
    // T5 Curse of Verbosity: "you draw a card. Each opponent attacking that player does the same." — the attacker draws.
    if (e.op === 'draw' && e.condition && /^each opponent attacking that player does the same\.?$/i.test(String(e.condition.text || '').trim())) {
      const h = ctx.evt && ctx.evt.controller === 'opp' && ctx.evt.opp && ctx.evt.opp.game;
      const d0 = !!h && !h.eliminated && !ctx.announcing;
      if (d0) { h.draw(1); h.flush(); g.note(`    ${h.name} draws a card`); }
      ctx.prevDid = d0; any = any || d0; continue;
    }
    // Paradox Haze: "that player gets an additional upkeep step after this step".
    if (e.op === 'skip_step' && (e.rd || RSK.read(e, ctx.rec && ctx.rec.a, ctx.src && ctx.src.def) || {}).form === 'extra_upkeep') {
      const ep = (ctx.src && ctx.src.enchantsPlayer) || g;
      // T123: the enchanted player's (another seat's when the Aura enchants an opponent): its upkeep event, heard table-wide
      if (ctx.announcing || ep.eliminated || (g.table && g.table.active !== ep)) { ctx.prevDid = false; continue; }
      g.note(`    ${ep === g ? 'an' : ep.name + ' gets an'} additional upkeep step`); ep.emit('upkeep');
      ctx.prevDid = true; any = true; continue;
    }
    // Bending: the data spells it several ways (a keyword on a counter effect, a granted ability, bare text).
    if (e.rdEb && e.op !== 'modal' && e.op !== 'branch') { const d0 = earthbendRead(g, e, ctx); ctx.prevDid = d0; any = any || d0; continue; }   // K4
    const eb = EARTHBEND.exec((e.keyword ? e.keyword + ' ' + (e.keyword_param || '') + ' ' : '') + (e.text || ''));
    if (eb && e.op !== 'modal' && e.op !== 'branch') { const d0 = earthbend(g, /x/i.test(eb[1]) ? (ctx.x || 0) : +eb[1], ctx); ctx.prevDid = d0; any = any || d0; continue; }
    // A fog: "Prevent all combat damage that would be dealt this turn [by non-Spider creatures / by creatures other than Werewolves and Wolves]."
    if (e.op !== 'prevent_damage' && e.op !== 'modal' && e.op !== 'branch' && e.text && fogLine(e)) {
      const d0 = !!g.table && !ctx.announcing && setFog(g, fogLine(e), ctx.src);
      ctx.prevDid = d0; any = any || d0; continue;
    }
    // "Venture into the dungeon" / "you take the initiative", whatever op the extractor gave it.
    { const vt = String(e.text || '').trim();
      if (e.op !== 'modal' || !(e.modes && e.modes.options && e.modes.options.length)) {
        if (/^venture into the dungeon\.?$/i.test(vt) || (/^venture into the dungeon$/i.test(String(e.keyword || '')) && !vt)) { const d0 = !ctx.announcing && venture(g, null, ctx); ctx.prevDid = d0; any = any || d0; continue; }
        if (/^(then )?the ring tempts you\.?$/i.test(vt) || (!OPS[e.op] || e.op === 'grant_ability' || e.op === 'restriction') && /(^|\. )(then )?the ring tempts you\.?$/i.test(vt) && !/^(whenever|when|at)\b/i.test(vt)) { const d0 = !ctx.announcing && ringTempts(g); ctx.prevDid = d0; any = any || d0; continue; }
        if (/^you take the initiative\.?$/i.test(vt)) { const d0 = !ctx.announcing && takeInitiative(g, ctx); ctx.prevDid = d0; any = any || d0; continue; }
      } }
    if (e.op === 'restriction' && /^airbend\b/i.test(e.text || '')) { const d0 = !!OPS.exile(g, Object.assign({}, e, { op: 'exile', target: { who: 'any', object: { types: ['creature'] }, n_targets: 1, up_to: true } }), ctx); ctx.prevDid = d0; any = any || d0; continue; }
    // "Each player chooses an artifact, a creature, an enchantment, and a planeswalker from among the nonland
    // permanents they control, then sacrifices the rest." (Cataclysmic Gearhulk, Cataclysm-style)
    // v7 splits "Each player chooses …, then sacrifices / destroy the rest" into choose + the removal of "the rest": read them as one.
    const restOf = x => x && /\bthe rest\b/i.test((x.text || '') + ' ' + ((x.target && x.target.object && x.target.object.text) || '') + ' ' + ((x.n && x.n.formula) || ''));
    // (a sacrifice of "the rest" reads its own choice: read/sacrifice_forced.js form 'rest'; the choose before it is its)
    if (e.op === 'choose' && e.rdBy === 'sacrifice_forced') { ctx.prevDid = true; continue; }
    const chooseRest = e.op === 'choose' && ctx.next && ctx.next.op === 'destroy' && restOf(ctx.next)
      ? (e.text || '').replace(/\.\s*$/, '') + (ctx.next.op === 'destroy' ? '. Destroy the rest' : ', then sacrifices the rest') : null;
    if (chooseRest) { e = Object.assign({}, e, { op: ctx.next.op, text: chooseRest }); ctx.skipNext = true; }
    { const cm = /each player chooses (an? [a-z, ]+?) from among the nonland permanents they control, then sacrifices the rest/i.exec(e.text || '');
      if (cm && (e.op === 'destroy' || !OPS[e.op])) {
        if (ctx.announcing) { ctx.prevDid = false; continue; }
        const kinds = cm[1].toLowerCase().split(/,\s*(?:and\s+)?|\s+and\s+/).map(w => w.replace(/^an?\s+/, '').trim()).filter(Boolean);
        let gone = 0;
        for (const h of [g].concat(g.livingOpps().map(p => p.game)).filter(Boolean)) {
          const cands = h.bf.filter(o => !o.def.isLand);
          const ranked = h.pilot.chooseSacrifice(h, cands, cands.length).slice().reverse();   // most valuable first
          const keep = new Set();
          for (const k of kinds) { const o = ranked.find(x => !keep.has(x) && (k === 'creature' ? h.isCreature(x) : x.def.types.has(k))); if (o) keep.add(o); }
          if (keep.size) g.note(`    ${h.name} keeps ${[...keep].map(o => o.def.name).join(', ')}`);
          for (const o of cands) if (!keep.has(o) && o.zone === 'battlefield' && h.sacrifice(o)) gone++;
        }
        if (g.table) g.table.crossDirty = true;
        ctx.prevDid = gone > 0; any = any || gone > 0; continue;
      } }
    // "Each player chooses a creature or planeswalker they control, then sacrifices the rest." (Single Combat)
    { const sm = /each player chooses an? (creature|planeswalker)(?: or (creature|planeswalker))? they control, then sacrifices the rest/i.exec(e.text || '');
      if (sm && (e.op === 'destroy' || !OPS[e.op])) {
        if (ctx.announcing) { ctx.prevDid = false; continue; }
        const kinds = [sm[1], sm[2]].filter(Boolean).map(k => k.toLowerCase());
        const fits = (h, o) => kinds.some(k => k === 'creature' ? h.isCreature(o) : o.def.types.has(k));
        let gone = 0;
        for (const h of [g].concat(g.livingOpps().map(p => p.game)).filter(Boolean)) {
          const cands = h.bf.filter(o => fits(h, o));
          if (!cands.length) continue;
          const keep = h.pilot.chooseSacrifice(h, cands, cands.length).slice().reverse()[0];   // the most valuable stays
          g.note(`    ${h.name} keeps ${keep.def.name}`);
          for (const o of cands) if (o !== keep && o.zone === 'battlefield' && h.sacrifice(o)) gone++;
        }
        if (g.table) g.table.crossDirty = true;
        ctx.prevDid = gone > 0; any = any || gone > 0; continue;
      } }
    // "At the beginning of each player's upkeep, that player may put an artifact, creature, or land card from their hand onto the battlefield" (Braids, Conjurer Adept).
    if (e.op === 'play_from_zone' && RPZ.of(e, ctx.rec && ctx.rec.a, ctx.src && ctx.src.def).form === 'each_put_hand') {
      if (ctx.announcing) { ctx.prevDid = false; continue; }
      const h = ctx.evt && ctx.evt.controller === 'opp' ? (ctx.evt.opp && ctx.evt.opp.game) : g;
      const f = Object.assign({}, e.target && e.target.object, { zone: null, controller: null });
      const c = h && !h.eliminated ? h.you.hand.filter(o => F.matches(h, f, o, null)).sort((a, b) => (a.def.isLand ? 0 : a.def.mv) - (b.def.isLand ? 0 : b.def.mv)).pop() : null;
      if (c) { g.note(`    ${h.name} puts ${c.def.name} onto the battlefield`); h.move(c, 'battlefield'); h.flush(); }
      ctx.prevDid = !!c; any = any || !!c; continue;
    }
    if (e.op === 'exile' && (RD_EX.read(e, ctx.rec ? ctx.rec.a : null, ctx.src && ctx.src.def) || {}).form === 'hideaway' && ctx.src) {
      if (ctx.announcing) { ctx.prevDid = false; continue; }
      // K8: the N of "Hideaway N" from read/keyword.js (rd.param); a card with no read hideaway line: a gap, nothing exiled
      const hk = require('./read/keyword').kw(ctx.src.def, 'hideaway');
      if (!hk || !(hk.param > 0)) { skip(g, ctx, 'hideaway: no "Hideaway N" read on ' + ctx.src.def.name); ctx.prevDid = false; continue; }
      const n = hk.param, top = g.you.library.slice(0, n);
      const pick = (g.pilot.chooseHideaway ? g.pilot.chooseHideaway(g, top, ctx.src) : null) || top.filter(o => !o.def.isLand).sort((a, b) => g.pilot.priority(g, b) - g.pilot.priority(g, a) || b.def.mv - a.def.mv)[0] || top[0];
      if (pick) { g.move(pick, 'exile'); pick.exiledFaceDown = true; ctx.src.hidden = pick; (ctx.src.hiddenAll = ctx.src.hiddenAll || []).push(pick); g.note(`    hideaway: a card is exiled face down under ${ctx.src.def.name}`); }
      // …and the rest on the bottom in a random order (702.75a): done here, so the data's own "then put the rest on the bottom"
      // clause is this one (credited, not run again)
      for (const o of g.shuffle(top.filter(o => o !== pick && o.zone === 'library'))) g.move(o, 'library', { bottom: true });
      if (ctx.next && ctx.next.op === 'tuck') { ctx.skipNext = true; COV.paid(ctx.next, g); }
      ctx.prevDid = !!pick; any = any || !!pick; continue;
    }
    // (nothing hidden under it — already played, or it is a new object since: the ability does nothing)
    if (e.op === 'play_from_zone' && RPZ.of(e, ctx.rec && ctx.rec.a, ctx.src && ctx.src.def).by === 'hideaway' && ctx.src) {
      if (ctx.announcing) { ctx.prevDid = false; continue; }
      const c = ctx.src.hidden; let did = false;
      if (!c) { g.note(`    ${ctx.src.def.name}: no card exiled with it — nothing to play`); ctx.prevDid = false; continue; }
      // "You may play …": the person may decline (the AI always plays it)
      const may = e.rd.may && g.pilot.chooseMay && c.zone === 'exile' && !g.pilot.chooseMay(g, ctx, 'You may play ' + c.def.name + ' without paying its mana cost.');
      if (c.zone === 'exile' && !may) {
        // a land is played, not put: only on your turn with a land play left (305.2b, 305.3), and it counts as your land for the turn
        if (c.def.isLand) {
          const T = g.table, mine = !T || T.active === g;
          if (mine && g.you.landsPlayed < g.landPlays()) { g.note(`    play ${c.def.name} (hideaway)`); ctx.src.hidden = null; g.playLand(c); did = true; }
          else g.note(`    ${c.def.name} (hideaway) can't be played: ${mine ? 'no land play left this turn' : "it isn't your turn"}`);
        }
        else { const info = g.castable(c, 'free'); if (info) { g.note(`    ${c.def.name} from hideaway`); c.castFree = true; ctx.src.hidden = null; g.cast(c, info); did = true; } }
      }
      ctx.prevDid = did; any = any || did; continue;
    }
    // Dice: "roll a six-sided die", "roll X six-sided dice", "roll a six-sided die for each Bobblehead you control".
    { const rm = e.op !== 'modal' && e.op !== 'branch' && e.op !== 'roll_die' && !ctx.dice && DICE.exec(e.text || '');
      if (rm) {
        if (ctx.announcing) { ctx.prevDid = false; continue; }
        rollDice(g, rm, ctx);
        if (e.op === 'reveal' || e.op === 'scry' || /^roll\b[^.]*\.?$/i.test(String(e.text || '').trim())) { ctx.prevDid = true; any = true; continue; }
      } }
    // "Return target Vehicle card … It gains haste. Return it to its owner's hand at the beginning of your next end step." (Greasefang):
    // "it" is what came back — nothing when nothing did (never the source itself).
    if (ctx.revived && !(e.target && e.target.object) && e.op === 'grant_keyword' && RD_GK.read(e, { text: ctx.abilityText || '' }).revived) {   // (a bounce of what came back: OPS.bounce, read/bounce.js 'revived')
      if (ctx.announcing) { ctx.prevDid = false; continue; }
      const back = ctx.revived.filter(o => o.zone === 'battlefield');
      // "It gains haste": a grant to what came back (a mod, so it has haste for every rule that asks, until it leaves)
      if (back.length && e.op === 'grant_keyword') { const rd = RD_GK.read(e, {}); if (rd.unread) skip(g, ctx, 'grant_keyword: ' + rd.unread); else if (rd.form === 'plain') for (const o of back) (o.home || g).addMod(o, { kw: rd.kw, until: rd.until }); else OPS.grant_keyword(g, Object.assign({}, e, { target: undefined, rd: Object.assign({}, rd, { revived: false, lastRef: true }) }), Object.assign({}, ctx, { last: back })); }
      ctx.prevDid = back.length > 0; any = any || back.length > 0; continue;
    }
    // Shared Animosity: "it gets +1/+0 until end of turn for each other attacking creature that shares a creature type with it".
    if (e.op === 'repeat_for_each' && rfeOf(e, ctx).form === 'shares_type') {
      if (ctx.announcing) { ctx.prevDid = false; continue; }
      const it = ctx.evt && ctx.evt.obj;
      const att = (g.combat && g.combat.attackers) || [];
      const k = it && it.zone === 'battlefield' ? att.filter(o => o !== it && o.zone === 'battlefield' && F.subsOf(g, o).some(x => F.hasSub(g, it, x))).length : 0;
      // the pump itself, once with the total (+1/+0 for each of k), on the creature the trigger is about (the pump op's
      // "whenever …, it gets" reading: not a target)
      let did = false;
      if (k) {
        const P = (e.sub[0].pump.p || 0) * k, T = (e.sub[0].pump.t || 0) * k;
        // the sub as read inside "repeat for each" (read/pump.js: a fixed amount, once per repetition), k times
        // on the creature the trigger is about ("it gets"; the data's sub has no words)
        const pk = Object.assign({}, e.sub[0], { text: 'it gets +' + (e.sub[0].pump.p || 0) + '/+' + (e.sub[0].pump.t || 0) + ' until end of turn' });
        pk.rd = Object.assign({}, PUMP.of(e.sub[0]), { key: PUMP.keyOf(pk) });
        COV.alias(pk, e.sub[0]);
        for (let i = 0; i < k; i++) did = !!run(g, [pk], ctx) || did;
        if (did) g.note(`    ${it.def.name} gets +${P}/+${T}`);
      }
      ctx.prevDid = did; any = any || did; continue;
    }
    // Feather: "exile that card instead of putting it into your graveyard as it resolves. If you do, return it to your hand at the beginning of the next end step."
    if (e.op === 'exile' && (RD_EX.read(e, ctx.rec ? ctx.rec.a : null, ctx.src && ctx.src.def) || {}).form === 'stack_instead') {
      if (ctx.announcing) { ctx.prevDid = false; continue; }
      const sp = ctx.evt && ctx.evt.obj;
      if (sp && sp.zone === 'stack') { sp.featherBack = true; if (ctx.next && /return it to your hand/i.test(ctx.next.text || '')) ctx.skipNext = true; }
      ctx.prevDid = !!sp; any = any || !!sp; continue;
    }
    // Amass N: put N +1/+1 counters on an Army you control; without one, make a 0/0 Army first.
    { const amBranch = e.op === 'branch' && !!RB.flow(e.condition, 32);      // "amass Slivers 2" split into "if you don't control an Army, create a 0/0" + the counters
      const am = e.op !== 'modal' && (e.op !== 'branch' || amBranch) && require('./read/keyword').amassOf(e, ctx.rec && ctx.rec.a);   // P49: { n, sub } read once
      if (am) {
        if (ctx.announcing) { ctx.prevDid = false; continue; }
        // "amass Zombies X, where X is the number of cards in your hand": X is the effect's count (the counters' n), not the cast X
        const nq = ((amBranch || e.op === 'create_token') && ctx.next && ctx.next.op === 'put_counter' ? ctx.next : e).n;
        const n = am.n === 'x' ? (nq && nq.kind && nq.kind !== 'x' ? (F.quantity(g, nq, ctx, 0) || 0) : (ctx.x || 0)) : am.n;
        let army = g.bf.find(o => F.hasSub(g, o, 'army'));
        // "amass Zombies 1" filed as the counters, then "if you don't control an Army, create a 0/0" after it: one keyword
        // action (701.47a), done here; the branch is the Army this made, if it made one.
        const nb = !amBranch && ctx.next && ctx.next.op === 'branch' && !!RB.flow(ctx.next.condition, 33) ? ctx.next : null;
        if (nb) { ctx.skipNext = true; if (!army) { COV.paid(nb, g); for (const x of nb.sub || []) COV.paid(x, g); } }
        // T102: the deck check sees the parts this one action did (the no-Army branch's token, the counters line after it)
        if (!army && amBranch && COV.COV.on) for (const x of e.sub || []) COV.paid(x, g);
        if (n > 0 && (amBranch || e.op === 'create_token') && ctx.next && ctx.next.op === 'put_counter' && COV.COV.on) COV.paid(ctx.next, g);
        if (!army) { const kind = am.sub ? am.sub.charAt(0).toUpperCase() + am.sub.slice(1) : 'Zombie'; army = g.createToken(tokenDef({ name: kind + ' Army', types: 'Creature — ' + kind + ' Army', pt: '0/0', colors: ['B'] })); }
        if (army && n > 0) { g.addCounter(army, '+1/+1', n); g.note(`    amass ${n}: Army is ${g.chars(army).power}/${g.chars(army).toughness}`); }
        // "If it isn't a [subtype], it becomes a [subtype] in addition to its other types" (701.47a: amass Orcs on a Zombie Army)
        if (army && am.sub) { const sub = am.sub; if (!F.hasSub(g, army, sub)) { army.addedSubs = (army.addedSubs || []).concat([{ sub, entry: army.bfEntries || 0 }]); g.dirty(); g.note(`    the Army is also ${/^[aeiou]/.test(sub) ? 'an' : 'a'} ${sub}`); } }
        if ((amBranch || e.op === 'create_token') && ctx.next && ctx.next.op === 'put_counter') ctx.skipNext = true;   // (T88: the reminder's create_token, then its counters)
        ctx.amassed = army || null;   // "…where X is the amassed Army's power" (Foray of Orcs: read/damage.js statOf 'amassed')
        ctx.prevDid = !!army; any = any || !!army; continue;
      } }
    // Discover N: exile from the top until a nonland card with mana value N or less; cast it free (or take it), the rest go to the bottom.
    { const dm = (e.op === 'play_from_zone' && RPZ.of(e, ctx.rec && ctx.rec.a, ctx.src && ctx.src.def).by === 'discover' && e.rd)
        || (e.op === 'search_library' && e.rd && e.rd.form === 'discover' && e.rd)   // "Discover 4." filed as a search (read/search_library.js)
        || (e.op === 'exile' && e.rd && e.rd.by === 'discover' && e.rd.runs && e.rd)   // K4: the three steps spelled out (read/exile.js)
        || (e.op === 'reveal' && (e.rd || RRV.read(e, ctx.rec && ctx.rec.a, ctx.src && ctx.src.def) || {}).form === 'discover' && (e.rd || RRV.read(e, ctx.rec && ctx.rec.a, ctx.src && ctx.src.def)));   // T175: "Discover 10" filed as a reveal (read/reveal.js)
      if (dm) {
        if (ctx.announcing) { ctx.prevDid = false; continue; }
        let n = dm.n === 'x' ? F.quantity(g, e.n, ctx, null) : dm.n;
        if (dm.nOf === 'evt_toughness') n = ctx.evt && ctx.evt.obj ? (ctx.evt.obj.zone === 'battlefield' ? g.chars(ctx.evt.obj).toughness : ((ctx.evt.obj.lki && ctx.evt.obj.lki.toughness) != null ? ctx.evt.obj.lki.toughness : g.chars(ctx.evt.obj).toughness)) : null;   // K4: read/play_from_zone.js rd.nOf
        if (n == null || !Number.isFinite(n)) { g.skip(cardName(ctx), 'discover amount'); ctx.prevDid = false; continue; }
        const seen = []; let hit = null;
        while (g.you.library.length) { const c = g.you.library[0]; g.move(c, 'exile'); if (!c.def.isLand && c.def.mv <= n) { hit = c; break; } seen.push(c); }
        if (hit) {
          const info = (g.pilot.mayCast ? g.pilot.mayCast(g, hit, 'free') : g.pilot.priority(g, hit) > 0) ? g.castable(hit, 'free') : null;
          g.note(`    discover ${n}: ${hit.def.name}`);
          if (info) { hit.castFree = true; g.cast(hit, info); } else g.move(hit, 'hand');
          ctx.discovered = hit; ctx.last = [hit];   // T175: "the discovered card" (Hit the Mother Lode: its mana value, the difference)
        }
        // 701.57a: then the rest go to the bottom in a random order
        const rest = seen.filter(c => c.zone === 'exile');
        for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(g.rng() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
        for (const c of rest) g.move(c, 'library', { bottom: true });
        ctx.prevDid = !!hit; any = any || !!hit; continue;
      } }
    // "For each color, put a +1/+1 counter on a Dragon you control of that color. If you put counters on five Dragons this way, you win" (Call the Spirit Dragons).
    if (e.op === 'repeat_for_each' && rfeOf(e, ctx).form === 'colour_counter') {
      if (ctx.announcing) { ctx.prevDid = false; continue; }
      const sub = e.rd.sub;
      const pool = g.bf.filter(o => g.isCreature(o) && F.hasSub(g, o, sub));
      const used = new Set();
      // One Dragon per colour, a different one each time where there is a choice: single-coloured ones are placed first.
      for (const col of ['W', 'U', 'B', 'R', 'G'].sort((a, b) => pool.filter(o => (o.def.colors || []).includes(a)).length - pool.filter(o => (o.def.colors || []).includes(b)).length)) {
        const o = pool.filter(x => (x.def.colors || []).includes(col) && !used.has(x)).sort((a, b) => (a.def.colors || []).length - (b.def.colors || []).length)[0]
          || pool.find(x => (x.def.colors || []).includes(col));
        if (o) { g.addCounter(o, '+1/+1', 1); used.add(o); }
      }
      ctx.countedThisWay = used.size;
      if (used.size) g.note(`    +1/+1 counter on ${used.size} ${sub}${used.size > 1 ? 's' : ''}`);
      ctx.prevDid = used.size > 0; any = any || used.size > 0; continue;
    }
    if (e.op === 'branch' && e.condition && !!RB.flow(e.condition, 34) && (ctx.countedThisWay || 0) < 5) { ctx.prevDid = false; continue; }
    // "For each creature exiled this way, its controller creates a 2/2 Boar" (Curse of the Swine).
    if (e.op === 'repeat_for_each' && rfeOf(e, ctx).form === 'removed_ctl_token') {
      if (ctx.announcing) { ctx.prevDid = false; continue; }
      const made = new Map();
      const rdr = rfeOf(e, ctx);
      // rd.died (Mogg Infestation, "that died this way"): only those that went to a graveyard (700.4), not regenerated / exiled
      const gone = rdr.died ? (ctx.removedAll || []).filter(o => o.zone === 'graveyard' || (o.zone === 'gone' && o.ownerCard && o.ownerCard.card && o.ownerCard.card.zone === 'graveyard')) : null;
      const controllers = gone ? gone.map(o => o.home || g) : ctx.exiledControllers || (ctx.removedAll || []).map(o => o.home || g);
      const token = Object.assign({}, e.sub[0], { target: { who: 'you' }, n: { kind: 'fixed', value: rdr.n || 1 } });
      const tokenCtx = { src: ctx.src, phantom: false, quiet: true };
      const frame = COV.COV.on ? COV.enter(g, e.sub[0], tokenCtx) : null;
      try {
        for (const h of controllers) {
          if (!h.eliminated && OPS.create_token(h, token, tokenCtx)) made.set(h.name, (made.get(h.name) || 0) + 1);
        }
      } finally { if (frame) COV.leave(frame, tokenCtx); }
      if (made.size) g.note(`    ${[...made].map(([k, v]) => k + ' creates ' + v + '× ' + ((e.sub[0].token && e.sub[0].token.name) || 'token')).join(', ')}`);
      ctx.prevDid = made.size > 0; any = any || made.size > 0; continue;
    }
    const fn = OPS[e.op];
    if (g.table && !ctx.announcing) g.table.effSeq = (g.table.effSeq || 0) + 1;   // T66: one effect = one event (603.2c batches: Game#lifeBatch)
    let did = false;
    // Shrinking or changing an opponent's creatures does nothing here: they never block or attack.
    if (!fn && e.op === 'restriction' && e.target && e.target.object && e.target.object.controller === 'opp') { ctx.prevDid = false; continue; }
    // "Its controller creates a 3/3 Elephant" / "gains life equal to its power": the player whose permanent was removed.
    // "That source's controller sacrifices that many permanents" (Phyrexian Obliterator): a damage trigger's source's controller
    // (damage-events.js evt.sourceCtl) does it, as that player.
    if (fn && !ctx.announcing && ctx.trigger && ctx.evt && ctx.evt.sourceCtl && ((e.op === 'sacrifice_forced' && e.rd && e.rd.who === 'source_ctl') || (FOLLOW_OPS.has(e.op) && /^that source'?s controller\b/i.test(String(e.text || '').trim())))) {
      const sc = ctx.evt.sourceCtl, f0 = e.target && e.target.object;
      const tm = !f0 && /\b(permanents?|creatures?|lands?|artifacts?)\b/i.exec(e.text || '');
      const e2 = Object.assign({}, e, { text: String(e.text).replace(/^that source'?s controller\s+/i, ''), target: Object.assign({}, e.target, { who: 'you' }, tm ? { object: { types: [tm[1].toLowerCase().replace(/s$/, '')] } } : {}) });
      const did = !sc.eliminated && !!fn(sc, e2, { src: ctx.src, evt: ctx.evt, trigger: true, x: ctx.x, picked: new Map() });
      ctx.prevDid = did; any = any || did; continue;
    }
    // "…shuffles it into their library, then reveals the top card of their library. If it's a permanent card, they put it onto
    // the battlefield." (Chaos Warp): the owner of what was just removed reveals their top card; "they put it onto the
    // battlefield" puts that card onto its owner's battlefield (under that player's control).
    if (fn && !ctx.announcing && ctx.thatOwner && e.target && (e.target.who === 'owner' || e.target.who === 'controller')
      && ((e.op === 'reveal' && e.rd && e.rd.form === 'top' && e.rd.whose === 'owner' && e.rd.n === 1)   // P45: read/reveal.js
        || (e.op === 'play_from_zone' && RPZ.of(e, ctx.rec && ctx.rec.a, ctx.src && ctx.src.def).form === 'owner_put'))) {
      const oh = ctx.thatOwner;
      if (e.op === 'reveal') {
        const top = oh.eliminated ? null : oh.you.library[0] || null;
        ctx.revealed = top ? [top] : []; ctx.last = top ? [top] : []; ctx.revealOwner = oh;
        if (top) { oh.revealed([top], 'library'); oh.note(`    ${oh.name} reveals ${top.def.name}`); }
        did = !!top;
      } else {
        const c = ctx.revealOwner === oh && ctx.revealed && ctx.revealed[0];
        did = !!(c && c.zone === 'library' && c.def.isPermanent && !oh.eliminated);
        if (did) { oh.move(c, 'battlefield'); oh.flush(); ctx.last = [c]; }
      }
      ctx.prevDid = did; any = any || did; continue;
    }
    const h = ctx.thatController;
    // "Destroy target … an opponent controls. That player may search their library …" (Boseiju, Who Endures): "that player" is
    // the controller of the permanent just destroyed, filed as who 'target_opponent'.
    const thatPlayer = e.target && e.target.who === 'target_opponent' && /^that player\b/i.test(String(e.text || '').trim()) && ctx.removed;
    if (h && h !== g && fn && FOLLOW_OPS.has(e.op) && e.target && (e.target.who === 'controller' || e.target.who === 'owner' || thatPlayer) && !(e.op === 'create_token' && e.rd && e.rd.who === 'removed_ctl')) {   // (T129: removed_ctl makes one per removed object's controller itself)
      if (!h.eliminated) did = !!fn(h, Object.assign({}, e, { target: Object.assign({}, e.target, { who: 'you' }) }), { src: ctx.src, evt: { obj: ctx.removed }, removed: ctx.removed, removedAll: ctx.removedAll, died: ctx.died, x: ctx.x, phantom: false, rec: ctx.rec, abilityText: ctx.abilityText || (ctx.spell && ctx.src && ctx.src.def.text) || undefined, picked: ctx.picked });   // the ability's own words (a reader re-reading the copy needs them: Saw in Half's copies)
    }
    else if (!fn && e.op === 'set_pt' && (did = setPT(g, e, ctx)) !== null) did = !!did;
    else if (!fn) g.skip(cardName(ctx), `${e.op} not modelled` + (e.text ? ': ' + e.text.slice(0, 80) : ''));
    else {
      // "Choose a creature type. Destroy all creatures that aren't of the chosen type." (Kindred Judgment): a spell's
      // choice, made as it resolves (the pilot's, or the person's at a live table), kept on the spell for the filters.
      if (!ctx.announcing && ctx.src && !ctx.typeChosen && e.op !== 'choose' && ctx.src.def.rdSpellChoose && ctx.src.def.rdSpellChoose.kind === 'creature_type') {   // P48: read/choose.js spellChoice
        ctx.typeChosen = true;
        if (ctx.src.def.rdSpellChoose.each) {   // T20: each player chooses one, in turn order from the caster (101.4)
          const order = g.table ? g.table.orderFrom(g).filter(h => !h.eliminated) : [g], ts = [];
          for (const h of order) { const c = h.pilot.chooseCreatureType ? h.pilot.chooseCreatureType(h, ctx.src, { spare: ctx.src.def.rdSpellChoose.spare }) : null; if (c) { ts.push(c); g.note(`    ${h.name} chooses ${c}`); } }
          ctx.src.chosenTypes = [...new Set(ts)]; ctx.src.chosenType = null;
        } else
        ctx.src.chosenType = g.pilot.chooseCreatureType ? g.pilot.chooseCreatureType(g, ctx.src, ctx.src.def.rdSpellChoose) : g.chosenType;
        if (ctx.src.chosenType) g.note(`    ${ctx.src.def.name}: chooses ${ctx.src.chosenType}`);
      }
      const t0 = ctx.effText; ctx.effText = e.text || ctx.parentText || t0;
      // What one effect deals is dealt at the same time: one damage event (Game#dmgBatch, damage-events.js).
      try { did = ctx.announcing || e.op === 'branch' || e.op === 'modal' ? !!fn(g, e, ctx) : !!g.dmgBatch(() => fn(g, e, ctx)); } finally { ctx.effText = t0; }
      // Radiance (read/radiance.js e.rdRad): the same effect on every other object of its type that shares a colour with the
      // target as it resolves, on every battlefield ("target creature and each other creature that shares a color with it")
      if (e.rdRad && !ctx.announcing && fn) {
        const tp = ((ctx.picked && ctx.picked.get(e)) || []).find(o => o && o.def && o.zone === 'battlefield');
        const cols = tp ? (tp.def.colors || []) : [];
        if (tp && cols.length) {
          setThose(ctx, [tp]);
          const pool = g.bf.concat(g.table ? g.foreignBf() : []);
          const others = pool.filter(o => o !== tp && e.rdRad.types.some(t => F.matches(g, { types: [t] }, o, ctx.src)) && (o.def.colors || []).some(c => cols.includes(c)));
          if (others.length) {
            const c = Object.assign({}, e, { target: Object.assign({}, e.target, { n_targets: undefined, up_to: undefined, object: { types: e.rdRad.types, all: true, among: others } }) });
            delete c.rd; delete c.rdRad;   // its own reading: the copy is not targeted (each reader reads it afresh)
            for (const k of Object.keys(c)) if (k[0] === '_') delete c[k];   // and no handler's cache of the original (grant_ability _kwNow)
            const t1 = ctx.effText; ctx.effText = e.text || ctx.parentText || t1;
            const l1 = ctx.last, a1 = ctx.aimed; ctx.last = others.slice(); ctx.aimed = others.slice();   // a reading of 'it' (read/grant_keyword lastRef / anaphor) means these too
            try { did = !!g.dmgBatch(() => fn(g, c, ctx)) || did; } finally { ctx.effText = t1; ctx.last = l1; ctx.aimed = a1; }
            setThose(ctx, [tp].concat(others));
          }
        }
      }
    }
    ctx.prevDid = did;
    if (e.op === 'reanimate' && !ctx.announcing) ctx.revived = did ? [].concat(ctx.last || []).filter(o => o && o.zone === 'battlefield') : [];
    any = any || did;
    // "You may sacrifice another creature. When you do, choose two —" (Caesar): nothing more unless it was done.
    if (!did && !ctx.announcing && /^you may\b/i.test(String(e.text || '').trim()) && /\.\s*when you do\b/i.test(ctx.abilityText || '')) break;
    } finally { if (covFr) COV.leave(covFr, ctx); }
  }
  return any;
}

/**
 * Rough "is this worth doing in a goldfish" score for an effect list — used by the pilot
 * to pick modes and decide whether an ability or spell is worth its cost. 0 = does nothing
 * observable here (interaction, hate, protection).
 */
function estimate(g, list, ctx) {
  let v = 0;
  for (const e of list || []) {
    const s = side(e, ctx || {}, null);
    // Hideaway: playing the hidden card is worth that card, and only when its condition holds now.
    const hid = ctx && ctx.src && ctx.src.hidden;
    const hidPlay = x => x && x.op === 'play_from_zone' && RPZ.of(x, ctx.rec && ctx.rec.a, ctx.src.def).by === 'hideaway';
    if (hid && (hidPlay(e) || (e.op === 'branch' && (e.sub || []).some(hidPlay)))) {
      const cond = e.condition || (e.sub || []).map(x => x.condition).find(Boolean);
      const ok = hid.zone === 'exile' && (!cond || F.condition(g, cond, { src: ctx.src }) === true);
      v += ok ? 4 + (hid.def.mv || 0) : -5; continue;
    }
    if (/^(venture into the dungeon|you take the initiative|(then )?the ring tempts you)\.?$/i.test(String(e.text || '').trim())) { v += 2.5; continue; }
    if (e.op === 'incubate_flip') { const o = ctx && ctx.src; v += o && !g.isCreature(o) && o.counters && o.counters['+1/+1'] > 0 ? 3 : -5; continue; }
    if (e.op === 'gain_life' && e.rd && e.rd.form === 'exchange_stat' && e.rd.who === 'you') { const o = ctx && ctx.src; v += o && o.zone === 'battlefield' && g.isCreature(o) && g.chars(o).toughness > g.you.life ? 3 : -5; continue; }
    switch (e.op) {
      case 'create_token': if (s !== 'opps' && s !== 'opp1' && !(ctx && ctx.phantomList)) v += 3; break;
      case 'copy_permanent': v += 3; break;
      case 'draw': if (s == null || s === 'you' || s === 'all') v += 2; break;
      case 'search_library': case 'reanimate': case 'return_from_gy': v += 3; break;
      case 'damage': { const f = e.target && e.target.object; const w = e.target && e.target.who;
        if (f && f.all && f.controller !== 'opp' && (f.types || []).includes('creature')) v -= 50;      // sweeper: wrecks your own board
        else if (w === 'each_opponent' || w === 'target_opponent' || w === 'target_player' || !f || /player|any target/i.test((f.text || '') + (e.text || '')) || !(f.types || []).length) v += 1.5; break; }
      case 'destroy': case 'exile': case 'bounce': case 'tuck': case 'sacrifice_forced': { const f = e.target && e.target.object;
        if (f && f.all && f.controller !== 'opp' && !f.zone && (!e.zone_from || e.zone_from === 'battlefield')) v -= 50; break; }
      case 'lose_life': case 'drain': if (s !== 'you') v += 1.5; break;
      case 'grant_keyword': if (/^(haste|double strike|infect)$/i.test(e.keyword || '')) v += 1; break;
      case 'pump': case 'put_counter': case 'extra_combat': v += 1; break;
      case 'add_mana': case 'untap': case 'play_from_zone': case 'proliferate': v += 1; break;
      case 'extra_turn': v += 6; break;
      case 'monstrosity': { const o = ctx && ctx.src;          // nothing once monstrous; else the counters, plus what becoming monstrous does
        if (!o || o.monstrous || o.zone !== 'battlefield') break;
        const n = e.n && e.n.kind === 'fixed' ? e.n.value : 2;
        v += 0.75 * n;
        for (const r of o.def.triggers || []) if (r.a.trigger && r.a.trigger.event === 'becomes_monstrous') v += estimate(g, r.a.effects, ctx);
        if ((o.def.statics || []).some(r => /\bis monstrous\b/i.test(r.a.text || ''))) v += 2;
        break; }
      case 'grant_ability': if (GA.of(e).form === 'monarch') v += 2; break;
      case 'become_monarch': if (s == null || s === 'you') v += 2; break;
      case 'take_initiative': case 'venture': v += 2.5; break;
      case 'goad': if (g.table) v += 1; break;
      case 'roll_die': { const os = (e.modes && e.modes.options) || []; if (os.length) v += os.reduce((t, o) => t + estimate(g, o, ctx), 0) / os.length; break; }
      case 'flip_coin': v += 0.5 * estimate(g, e.sub, ctx); break;
      case 'transform_flip': v += 0.5; break;
      case 'win_game': v += 100; break;
      case 'scry': case 'surveil': case 'gain_life': case 'mill': case 'attach': v += 0.25; break;
      case 'modal': v += Math.max(0, ...((e.modes && e.modes.options) || []).map(o => estimate(g, o, ctx))); break;
      case 'branch': case 'repeat_for_each': v += estimate(g, e.sub, ctx); break;
      default: break;
    }
  }
  return v;
}

/**
 * False when a list of effects is only worth anything for the card it brings back from a graveyard
 * and no graveyard holds such a card (Reanimate on turn one, Goblin Welder with nothing to swap in).
 */
function graveyardReady(g, list, ctx, min) {
  const flat = l => (l || []).flatMap(e => ((e.op === 'branch' || e.op === 'repeat_for_each') && e.sub ? flat(e.sub) : [e]));
  list = flat(list);
  const gy = (list || []).filter(e => (e.op === 'reanimate' || e.op === 'return_from_gy') && e.zone_from !== 'exile');
  if (!gy.length) return true;
  const rest = (list || []).filter(e => !gy.includes(e) && e.op !== 'lose_life' && e.op !== 'sacrifice_forced' && e.op !== 'discard');
  if (estimate(g, rest, ctx) > 0) return true;
  const src = ctx && ctx.src;
  return gy.some(e => {
    const o = e.target && e.target.object, rd = rdGy(e, ctx || {});
    if (!o || !rd || rd.form !== 'pick' && rd.form !== 'this_way' && rd.form !== 'aura') return true;
    const f = Object.assign({}, o, { zone: null, controller: null });
    if (e.op === 'reanimate' && !(f.types && f.types.length) && !f.sub) f.types = ['creature'];
    // Only your own graveyard is reachable here; a reanimation spell also wants something worth the card (`min` mana value).
    return g.you.graveyard.some(c => c !== src && F.matches(g, f, c, src) && (!min || e.op !== 'reanimate' || c.def.mv >= min));
  });
}

// P45: a pick of a kind from the looked-at cards filed as draw / bounce (read/reveal.js destinations: e.rdLook).
// P33b: an effect whose duration the data filed as its condition (read/branch.js durations: e.rdDur): it does nothing if the
// duration has already ended (611.2b), and what it makes lasts while the duration holds (Game#addMod / untap locks / gained
// abilities carry the "while"; Game#controlEnds ends them).
for (const op of require('./read/branch').DUR_OPS) { const f0 = OPS[op]; OPS[op] = function (g, e, ctx) {
  if (!e.rdDur || ctx.announcing) return f0.call(this, g, e, ctx);
  const w = F.whileFn(g, e.rdDur, ctx.src); if (!w()) return false;
  const T = g.table || g, was = T._curWhile; T._curWhile = w;
  try { return f0.call(this, g, e, ctx); } finally { T._curWhile = was; }
}; }
// T183: "Create a … token. When that token leaves the battlefield, <effect>." (Ugin, the Ineffable): the data files the second
// sentence as a trigger of the card (read/trigger_leave.js rd.delayed 'token', never fired from the card); the ability that made
// the token links it to each token it made (o.whenLeaves; Game#_emit 'ltb' queues it, with what this ability exiled as "the exiled card")
{ const f0 = OPS.create_token; OPS.create_token = function (g, e, ctx) {
  const r = f0.call(this, g, e, ctx);
  if (ctx && !ctx.announcing && ctx.src && ctx.src.def && /\bwhen that token leaves the battlefield, /i.test(String(ctx.abilityText || ''))) {
    const TLV = require('./read/trigger_leave');
    const rec = (ctx.src.def.triggers || []).find(t => t.a && t.a.trigger && TLV.EVENTS.has(t.a.trigger.event) && !t.keyword && (TLV.read(t, ctx.src.def) || {}).delayed === 'token' && String(ctx.abilityText).toLowerCase().includes(String(t.a.text || '').toLowerCase().replace(/\.$/, '')));
    const made = [].concat(ctx.last || []).filter(o => o && o.def && o.isToken && o.zone === 'battlefield');
    if (!rec) g.skip(cardName(ctx), 'create_token: "when that token leaves the battlefield" has no trigger in the data');
    else if (made.length) {
      const src = ctx.src, carry = carryOf(ctx);
      for (const tok of made) (tok.whenLeaves = tok.whenLeaves || []).push({ fn: () => { if (!g.eliminated && !g.over) g.queueDelayed(src, rec.a.text, { effects: rec.a.effects, carry: Object.assign({}, carry, { last: [tok] }), evt: { obj: tok } }); } });
    }
  }
  return r;
}; }
for (const op of ['draw', 'bounce']) { const f0 = OPS[op]; OPS[op] = function (g, e, ctx) { if (e.rdLook && !ctx.announcing) return pickLooked(g, e, e.rdLook, ctx); return f0.call(this, g, e, ctx); }; }

// "…cards exiled with this artifact" (Serpent's Soul-Jar): what an exile by such a source put there is marked as its.
{ const exile0 = OPS.exile;
  OPS.exile = function (g, e, ctx) {
    const xr = e.rd || RD_EX.read(e, ctx.rec ? ctx.rec.a : null, ctx.src && ctx.src.def) || {};    // P10: read/exile.js (marks, link)
    const marks = !ctx.announcing && ctx.src && (PUMP.linksExile(ctx.src.def) || !!xr.marks || !!(ctx.src.def.inherits && ctx.src.def.inherits.zone === 'exile'));   // (P24b: "has all activated abilities of … cards exiled with it")
    const seats = marks ? (g.table ? g.table.games : [g]) : [], before = marks ? new Set(seats.flatMap(h => h.you.exile)) : null;   // an opponent's card goes to its owner's exile
    // Faceless Devourer: the card its enters ability exiles is the one its leaves ability returns (607.2a).
    // Skyclave Apparition: the card its enters ability exiled is the one whose owner its leaves ability gives the Illusion.
    const link = !ctx.announcing && ctx.trigger && ctx.src && ctx.src.zone === 'battlefield' && !!xr.link;
    const homes = link ? (g.table ? g.table.games : [g]) : [], seen = link ? homes.map(h => new Set(h.you.exile)) : null;
    // T129: the controller of each permanent this exile removed, as it was (ctx.removedCtls: "its controller creates", read/create_token.js removed_ctl)
    const bfCtl = !ctx.announcing && g.table ? new Map(g.table.games.flatMap(h => h.bf.map(o => [o, h]))) : null, had = new Set(ctx.removedAll || []);
    const r = exile0.call(this, g, e, ctx);
    if (bfCtl) for (const [o, h] of bfCtl) if (o.zone !== 'battlefield' && !had.has(o) && !(ctx.removedAll || []).includes(o)) (ctx.removedCtls = ctx.removedCtls || []).push(h);
    if (marks) for (const h of seats) for (const o of h.you.exile) if (!before.has(o)) o.exiledWith = ctx.src;
    if (link) homes.forEach((h, i) => { for (const o of h.you.exile) if (!seen[i].has(o)) (ctx.src.linkedExile = ctx.src.linkedExile || []).push({ o, h, entry: ctx.src.bfEntries || 0, moves: o.moves || 0 }); });
    return r;
  }; }

/** T24: a cast trigger's "it / that spell gains <kw>" (rebound: Taigam, Ojer Pakpatiq): the spell cast, while still on the stack,
 *  has it (obj.gainedKws; Game#resolve's rebound). */
function spellGains(g, ctx, kw, n) {
  const sp = ctx.evt && ctx.evt.event === 'cast_spell' ? ctx.evt.obj : null;
  if (ctx.announcing) return !!sp;
  if (!sp || sp.zone !== 'stack' || sp.isCopy) return false;
  (sp.gainedKws = sp.gainedKws || new Set()).add(kw);
  // T114: a numbered keyword (bloodthirst 3, Bloodlord of Vaasgoth): kept with the spell's zone change count, so only the
  // permanent this spell becomes has it (Game#_entered), never a later object of the same card
  if (n != null) (sp.gainedKwN = sp.gainedKwN || []).push({ kw, n, moves: sp.moves || 0 });
  g.note(`    ${sp.def.name} gains ${kw}${n != null ? ' ' + n : ''}`);
  return true;
}

// P35f: "for each card exiled this way": every card this exile effect put into an exile zone (ctx.exiledWay, read by filter.js
// quantity's step 'exiled'), whatever form the exile took (graveyards, library, hand, battlefield)
{ const exile1 = OPS.exile;
  OPS.exile = function (g, e, ctx) {
    if (ctx.announcing) return exile1.call(this, g, e, ctx);
    const seats = g.table ? g.table.games : [g], before = new Set(seats.flatMap(h => h.you.exile));
    const r = exile1.call(this, g, e, ctx);
    ctx.exiledWay = seats.flatMap(h => h.you.exile).filter(o => !before.has(o));
    return r;
  }; }

// Bestow cards that pump themselves "…If it's an Aura, enchanted creature gets +1/+0 until end of turn instead"
// (Everflame Eidolon, Erebos's Emissary): while the source is a bestowed Aura, the pump goes to the creature it enchants,
// and the source itself gets nothing.
{ const pump0 = OPS.pump;
  OPS.pump = function (g, e, ctx) {
    const src = ctx.src, f = e.target && e.target.object;
    const au = src && PUMP.of(e, ctx.abilityText).aura;
    if (!au || ctx.announcing) return pump0(g, e, ctx);
    const aura = src.zone === 'battlefield' && src.def.isAura, host = aura && src.attachedTo && src.attachedTo.zone === 'battlefield' ? src.attachedTo : null;
    if (f && f.or_self && !au.own) return aura ? false : pump0(g, e, ctx);     // "this creature gets …": not while it is an Aura
    if ((f && f.or_self && au.own) || au.clause) {
      if (!aura) return au.own ? pump0(g, e, ctx) : false;
      if (!host) return false;
      (host.home || g).addMod(host, { p: au.p, t: au.t, until: 'eot' });
      g.note(`    ${host.def.name} gets ${au.p}/${au.t} until end of turn (${src.def.name} is an Aura)`);
      return true;
    }
    return pump0(g, e, ctx);
  }; }

// "…Exile those creatures at the beginning of your next upkeep" / "Untap those creatures": what a return from the graveyard
// or a gain of control just put under the effect's control is what "those creatures" names next.
for (const op of ['reanimate', 'return_from_gy', 'gain_control']) {
  const op0 = OPS[op];
  if (!op0) continue;
  OPS[op] = function (g, e, ctx) {
    const was = ctx.last, r = op0.call(this, g, e, ctx);
    if (!ctx.announcing) setThose(ctx, r && ctx.last && ctx.last !== was ? ctx.last.filter(o => o && o.zone === 'battlefield') : []);   // nothing came back: no creatures
    return r;
  };
}

// Role tokens (roles.js, CR 111.10j): "create a Monster Role token attached to target creature you control" — the creature is
// chosen as the spell or ability goes on the stack (the token's own target, or the "attach" clause the card data split off,
// which then does nothing of its own). Other tokens are made on resolution only.
{ const ROLES = require('./roles'), RH = { cardName, chosen, isTargeted, legalTarget };
  const c0 = OPS.create_token, a0 = OPS.attach;
  OPS.create_token = function (g, e, ctx) {
    const role = ROLES.roleOf(e, ctx);   // P40b: read/create_token.js rd.role
    if (role) return ROLES.create(g, e, ctx, role, RH);
    // (a token "that's a copy of target creature" — Rite of Replication — has a target too: copy_permanent picks it now)
    if (ctx.announcing) { const rd = RD_CT.read(e, ctx.rec ? ctx.rec.a : null, ctx.src && ctx.src.def); if (!(rd && ((rd.form === 'copy' && rd.copy && rd.copy.of === 'target') || rd.tpStrive))) return false; }   // (T184: strive's opponents)
    return c0.call(this, g, e, ctx);   // (T175's "when that token leaves" link: the T183 wrapper above does it)
  };
  OPS.attach = function (g, e, ctx) { if ((ctx.roleAttach && ctx.roleAttach.has(e)) || (e.rd && e.rd.form === 'role')) return !!ctx.roleMade; return a0.call(this, g, e, ctx); };
}
// Effect coverage (off unless the card pass turns it on): every op, last of all, so it sees the wrappers above.
COV.wrapOps(OPS);

// "Choose an opponent. … that player draws / untap all nonland permanents that player controls" (chosenOppEffect above).
{ const untap0 = OPS.untap;
  OPS.untap = function (g, e, ctx) {
    const f = e.target && e.target.object;
    if (!chosenOppEffect(e, ctx) || !g.table || !f || !f.all) return untap0(g, e, ctx);
    if (ctx.announcing) return false;
    const p = chooseOppNow(g, e, ctx), h = p && p.game;
    if (!h || h.eliminated) return false;
    const un = h.bf.filter(o => o.tapped && F.matches(h, Object.assign({}, f, { controller: null }), o, null));
    for (const o of un) o.tapped = false;
    if (un.length) { h.dirty(); h.untappedNow(un); g.note(`    untap ${un.length} of ${h.name}'s permanents`); }
    return un.length > 0;
  };
}

// Tamiyo, Field Researcher's +1: "Choose up to two target creatures. Until your next turn, whenever either of those creatures deals
// combat damage, you draw a card." The creatures (any player's) are targets chosen as the ability is activated; the rest is a
// delayed triggered ability of the ability's controller (603.7), not an ability of the creatures: "you" stays Tamiyo's
// controller whoever controls them. Game#_damageTriggers sets it off (once per creature per combat damage step, any
// recipient); it ends as that player's next turn begins.
/**
 * P24: the permanents a granted ability goes on. "Target creature gets +2/+0 and gains …" is one target: the one the effect
 * beside it picked. "It gains …" after an effect that picked it: that one. A target of its own is chosen as the spell or
 * ability goes on the stack (any player's permanent is legal, 115.1) and rechecked as it resolves.
 */
/** The permanents a group grant names as it resolves ("creatures you control", "all creatures", "Angels you control"). */
function eachHost(g, e, ctx) {
  if (ctx.announcing) return [];
  const tf = (e.target && e.target.object) || {}, T = g.table;
  const all = T ? T.games.filter(h => !h.eliminated).flatMap(h => h.bf) : g.bf;
  return all.filter(o => o.zone === 'battlefield' && (tf.controller !== 'you' || (o.home || g) === g) && (tf.controller !== 'opponent' || (o.home || g) !== g) && F.matches(o.home || g, Object.assign({}, tf, { controller: null, all: null }), o, ctx.src));
}
function grantHosts(g, e, ctx, rd) {
  const same = k => k !== e && k.target && JSON.stringify(k.target) === JSON.stringify(e.target);
  let hosts = null;
  if (ctx.picked) for (const [k, xs] of ctx.picked) if (same(k)) { hosts = xs.filter(x => x && !x.kind && x.zone === 'battlefield'); break; }
  if (!hosts && !(ctx.picked && ctx.picked.has(e)) && ctx.aimed && ctx.aimed.length && !ctx.announcing) hosts = ctx.aimed.filter(o => o.zone === 'battlefield');
  if (!hosts && rd.hostIs === 'that' && ctx.last && ctx.last.length) hosts = ctx.announcing ? [] : ctx.last.filter(o => o.zone === 'battlefield');
  // an object that is not a creature ("target artifact you control gains …", Quicksmith Rebel): that kind of permanent
  if (!hosts) { const ty = ((e.target && e.target.object && e.target.object.types) || []).map(x => String(x).toLowerCase()); hosts = ownTargets(g, e, ctx, { anyController: true, creatures: !(ty.length && !ty.includes('creature')) }); }
  return hosts || [];
}
/** How long a one-shot grant lasts, as the kernel keeps it: null for good, a turn id, or { by, seq } until that player's next turn. */
function grantUntil(g, rd) { const T = g.table; return rd.until === 'permanent' ? null : rd.until === 'next_turn' ? { by: g, seq: g.turnSeq || 0 } : (T ? T.turnId() : g.turnKey); }
function isDrawWatch(e) { return !!e && e.op === 'grant_ability' && GA.of(e).form === 'draw_watch'; }
function drawWatch(g, e, ctx, rd) {
  if (!g.table) return skip(g, ctx, 'grant_ability not modelled: ' + String(e.text || '').slice(0, 80));
  const n = rd.n;
  const legal = () => g.bf.concat(g.foreignBf()).filter(o => o.zone === 'battlefield' && (o.home || g).isCreature(o) && legalTarget(g, o, ctx));
  const picks = chosen(g, e, ctx, () => { const c = legal(); return c.length ? (g.pilot.chooseCreatures(g, c, Math.min(n, c.length), 'draw_watch', ctx) || []).slice(0, n) : []; });
  if (ctx.announcing) return false;
  if (!picks.length) return false;
  (g.dmgWatch = g.dmgWatch || []).push({ src: ctx.src, objs: new Map(picks.map(o => [o, o.moves || 0])), seq: g.turnSeq,
    rec: { a: { kind: 'triggered', trigger: { event: 'delayed' }, effects: (e.sub || []).length ? e.sub : [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'Whenever either of those creatures deals combat damage, you draw a card.' }, idx: 'delayed:draw_watch', granted: true, delayed: true } });
  g.note(`    until your next turn, whenever ${picks.map(o => (o.home && o.home !== g ? o.home.name + "'s " : '') + o.def.name).join(' or ')} deals combat damage, you draw a card`);
  return true;
}

// P12 (603.6a): what one op puts onto the battlefield enters together. Its etb / landfall events wait until the op is done
// (Game#enterTogether), so each of those permanents sees the others enter ("whenever another creature enters").
for (const op of Object.keys(OPS)) {
  const f = OPS[op];
  if (typeof f !== 'function') continue;
  const w = function (g, e, ctx) { return ctx && ctx.announcing || !g || !g.enterTogether ? f.apply(this, arguments) : g.enterTogether(() => f.apply(this, arguments)); };
  for (const k of Object.keys(f)) w[k] = f[k];
  OPS[op] = w;
}
// T20: the permanents a put_counter effect put counters on (ctx.counterPut): "each creature that had a +1/+1 counter put on it
// this way" (Fangs of Kalonia, read/put_counter.js thisWay), "each artifact that became a creature this way" reads its own step
{ const pc0 = OPS.put_counter;
  OPS.put_counter = function (g, e, ctx) {
    if (ctx.announcing || (e.rd && e.rd.form === 'double')) return pc0.call(this, g, e, ctx);
    const all = () => (g.table ? g.table.games : [g]).flatMap(h => h.bf);
    const before = new Map(all().map(o => [o, Object.values(o.counters || {}).reduce((a, v) => a + (v || 0), 0)]));
    const r = pc0.call(this, g, e, ctx);
    ctx.counterPut = all().filter(o => { const n = Object.values(o.counters || {}).reduce((a, v) => a + (v || 0), 0); return n > (before.has(o) ? before.get(o) : 0); });
    return r;
  };
}
module.exports = { targetCount, laterChosenText: t => LATER_CHOSEN.test(String(t || '')), pileSplit, pileValue, rollDiceN, carryOf, itemTargets, pickModes, modeCount, counterLands, csFits, cpFits, copyAimOnStack, legalModes, hexFromBlocks, copySpellAim, isDrawWatch, spellOnly, creatureExileEffect, exileCreatureTargets, later, copyStackSpell, copyStackAbility, run, estimate, isPhantom, announce, fizzles, legalTarget, pin, modularTarget, mentorTargets, graveyardReady, counterFits, OPS, venture, takeInitiative, ringTempts, shapeOp };
