'use strict';
// P32: a spell's own cost lines and the effects that change what spells cost, read once.
//
//   additional(ac, def)  one line of def.additional ("As an additional cost to cast this spell, sacrifice a creature",
//                        kicker, buyback, gift, spree, strive, "reveal a Dragon card"): ac.rd = { kind, n, x, unread }.
//   alternative(a, def)  one line of def.alternative (flashback, evoke, "pay 1 life and exile a blue card rather than pay
//                        this spell's mana cost", "if you control a commander, … without paying its mana cost", a Trap's
//                        mana cost): a.rd = { kind, mode, parts, cond, mana, evoke, kw, unread }.
//   subst(def)           the cost paid instead of the mana cost that is not mana (Force of Will, Daze, Snuff Out, the
//                        evoke pitch Elementals): { parts, cond, text, mana, evoke, alt } or null. Both seats use it
//                        (live/legal.js substOf, pilot.js pitchCast).
//   read(e, a, def)      a cost_reduction or cost_increase effect: e.rd = { scope, filter, cut, per, cond, hadEnter,
//                        by, unread }. Game#spellCost reads these fields only.
//
// Wording this reader does not understand is `unread` (the words): the engine never acts on a guess, and the card lock
// gives the card words:cost:additional / words:cost:alternative / words:cost_reduction / words:cost_increase.

const lc = s => String(s || '').toLowerCase();
const trim = s => String(s || '').trim().replace(/’/g, "'");
const hide = (o, k, v) => { try { Object.defineProperty(o, k, { value: v, enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ } return v; };
let RB = null; const condRead = c => { if (!c || !c.text) return true; RB = RB || require('./branch'); try { return RB.isRead(c); } catch (_) { return false; } };

// ── additional costs ───────────────────────────────────────────────────────────────────────────────────────────────
const ADD_HEAD = /^(?:as an additional cost to cast this spell,\s*)/i;
/** "reveal a Dinosaur card from your hand [or pay {1}]" (Game#castable revealCost). */
const REVEAL = /^(?:as an additional cost to cast this spell, )?(?:you may )?reveal (?:a|an) ([a-z ]+?) card from your hand(?: or pay \{(\d+)\})?\.?$/i;
/** "behold a Dragon [and exile it]" (Game#castable beholdCost); T326 (Kinsbaile Aspirant): "behold a Kithkin or pay {2}" (orPay). */
const BEHOLD = /^(?:as an additional cost to cast this spell, )?(?:(?:you may )?behold (?:a|an) ([a-z]+)(?: creature)?( and exile it)?(?: or pay \{\d+\})?|you may choose a creature type and behold two creatures of that type|choose a creature you control or reveal a creature card from your hand|choose a creature you control or a warped creature card you own in exile)\.?$/i;   // (T326: Monstrous Emergence, behold a creature in its older words)   // (T326: the chosen-type pair, Celestial Reunion: Game beholdCost typeChoice)
/** "pay 5 life or pay {2}" (Redirect Lightning): a choice of the two (Game addlGroups). */
const LIFE_OR_MANA = [/^(?:as an additional cost to cast this spell, )?pay (\d+) life or pay ((?:\{[^}]+\})+)\.?$/i, /^(?:as an additional cost to cast this spell, )?pay ((?:\{[^}]+\})+) or pay (\d+) life\.?$/i];
const STRIVE = /^(?:strive\b.*|this spell )costs? ((?:\{[^}]+\})+) more to cast for each target beyond the first/i;   // P53c: the data drops "Strive —" (Kiora's Dismissal)
/** The kicker cost lines the kernel pays (Game#castable kickers / multikicker): mana only. */
const KICK_MANA = /^(?:multi)?kicker\s*[—–-]?\s*((?:\{[^}]+\})+)(?:\s+and\/or\s+(?:\{[^}]+\})+)?\.?(?:\s*\(.*)?$|^((?:\{[^}]+\})+)$/i;
/** Plain sacrifice / discard / life / tap forms Game#castable checks and Game#cast pays (one or N things, never X). */
function plainAdd(ac, t, def) {
  const k = ac.kind, body = t.replace(ADD_HEAD, '').replace(/\.$/, '');
  const count = () => { const m = /^(?:sacrifice|exile|return|discard)\s+(a|an|one|two|three|four|five|six)\b/i.exec(body); return m ? NUM_WORD[m[1].toLowerCase()] : null; };
  // T135: "sacrifice X creatures / discard X cards [at random] / exile X [creature] cards from your graveyard / return X Swamps
  // you control to their owner's hand" on a spell with no {X} in its mana cost: X is chosen as it is cast (601.2b) and that
  // many are paid (601.2h; Game#cast payCostX). A mana {X} beside it (Aether Tide) is not this shape: unread.
  { const cx = costX(k, body, ac, def); if (cx) return cx; }
  // c5 (Kaervek's Spite): "sacrifice all permanents you control and discard your hand": every permanent, the whole hand (none at all
  // pays it too; Game#cast pays ard.all / ard.hand)
  if (k === 'sacrifice' && /^sacrifice all permanents you control$/i.test(body)) return { kind: 'sacrifice', n: 1, all: true };
  if (k === 'discard' && /^discard your hand$/i.test(body)) return { kind: 'discard', n: 1, hand: true };
  if (k === 'sacrifice') {
    { const hm = /^sacrifice half the (lands|creatures|artifacts|permanents) you control, rounded up$/i.exec(body); if (hm) return { kind: 'sacrifice', n: 1, half: hm[1].toLowerCase().replace(/s$/, '') }; }   // T214 (Tectonic Split): Game#addlN counts them as it is cast
    // T326 (Nahiri's Sacrifice): "sacrifice an artifact or creature with mana value X" (no {X} in the mana cost): X is the sacrificed
    // permanent's mana value (Game#cast addl mvX: info.x)
    if (/^sacrifice an? (?:artifact|creature|artifact or creature|creature or artifact|permanent) with mana value x$/i.test(body) && !(def && def.cost && def.cost.x)) return { kind: 'sacrifice', n: 1, mvX: true };
    if (/\bany number\b|\bx\b/i.test(body)) return { unread: 'sacrifice X / any number: ' + body };
    const n = ac.n || count();
    if (n == null && !/\bor\b/.test(body)) return { unread: 'sacrifice: ' + body };
    return { kind: 'sacrifice', n: n || 1 };
  }
  // "exile a creature card / two creature cards / six cards from your graveyard"
  if (k === 'exile_from_graveyard') {
    if (/\bany number\b|\bx\b|\bother\b|\byou may\b/i.test(body)) return { unread: 'exile from graveyard: ' + body };
    const m = /^exile (a|an|one|two|three|four|five|six) (?:(creature|instant or sorcery|artifact|land) )?cards? from your graveyard$/i.exec(body);
    if (!m) return { unread: 'exile from graveyard: ' + body };
    return { kind: 'exile_gy', n: NUM_WORD[m[1].toLowerCase()], types: m[2] ? m[2].toLowerCase().split(' or ') : null };
  }
  // "return a land / a permanent you control to its owner's hand" (Deprive, Fear of Isolation)
  if (k === 'return_to_hand') {
    const m = /^return (a|an) (land|creature|permanent) you control to (?:its|their) owner'?s hand$/i.exec(body);   // T135: creature / permanent (Familiar's Ruse, Fear of Isolation)
    if (!m) return { unread: 'return to hand: ' + body };
    const ty = m[2].toLowerCase();
    return { kind: 'return_hand', n: 1, types: ty === 'permanent' ? null : [ty] };
  }
  if (k === 'discard') {
    { const m = /^discard (a|an|one|two|three) cards? at random$/i.exec(body); if (m) return { kind: 'discard', n: NUM_WORD[m[1].toLowerCase()], random: true }; }   // T135 (Acceptable Losses): the game's rng picks
    if (/at random/i.test(body)) return { unread: 'discard at random: ' + body };
    if (/\bx cards\b|\bany number\b/i.test(body)) return { unread: 'discard X: ' + body };
    if (/\byour hand\b/i.test(body)) return { unread: 'discard your hand: ' + body };
    { const m = /^discard (a|an|one|two|three) (land|creature|artifact|enchantment|instant|sorcery|nonland) cards?$/i.exec(body); if (m) return { kind: 'discard', n: NUM_WORD[m[1].toLowerCase()], only: m[2].toLowerCase() }; }   // T214: "discard a land card" (Magmatic Insight): Game#castable / #cast pick only that kind
    if (!/^discard (?:a|an|one|two|three) cards?$/i.test(body) && !/\bor\b/.test(body)) return { unread: 'discard a kind of card: ' + body };
    return { kind: 'discard', n: ac.n || 1 };
  }
  if (k === 'pay_life') {
    if (ac.n == null && /pay x life/i.test(body)) return { kind: 'pay_life', n: null, x: true };    // paid as X (Toxic Deluge)
    // trip3 (Phyrexian Purge): "This spell costs 3 life more to cast for each target": that much per target chosen (Game#castable lifeTargets)
    { const pm = ac.n == null && /^this spell costs (\d+) life more to cast for each target$/i.exec(String(body).trim()); if (pm) return { kind: 'pay_life', n: 0, perTarget: +pm[1] }; }
    if (ac.n == null) return { unread: 'pay life: ' + body };
    return { kind: 'pay_life', n: ac.n };
  }
  if (k === 'tap_untapped') {
    if (/total power|any number|^teamwork|^conspire/i.test(body)) return { unread: 'tap creatures with total power / conspire: ' + body };
    return { kind: 'tap_untapped', n: ac.n || 1 };
  }
  return null;
}
/** T135: an X cost line read as { kind: 'cost_x', verb, types, sub, random } (verb sacrifice | discard | exile_gy | return), else null. */
function costX(k, body, ac, def) {
  if (!def || !def.cost) return null;
  let m;
  // T326: "As an additional cost to cast this spell, exile X cards from your graveyard" with {X} in the mana cost (Skeletal
  // Scrying): the one X (107.3a), chosen as it is cast; Game#castable caps it at the cards there, Game#payCostX exiles that many
  // e2 (Soul Immolation): "As an additional cost to cast this spell, blight X." with no {X} in the mana cost: X chosen as it is
  // cast, that many -1/-1 counters on a creature you control (Game#payCostX verb 'blight'; its cap: read/restriction.js x_max)
  if (!def.cost.x && /^blight x$/i.test(body)) return { kind: 'cost_x', verb: 'blight' };
  // T326 (Abandon Hope): "As an additional cost to cast this spell, discard X cards" with {X} in the mana cost: the same one X
  if (def.cost.x && k === 'discard' && /^discard x cards$/i.test(body)) return { kind: 'cost_x', verb: 'discard', random: false, manaX: true };
  // c5c34c (Aether Tide: "discard X creature cards" with {X}; Scorched Earth: "discard X land cards", no {X}): of that card type
  if (k === 'discard' && (m = /^discard x (creature|land) cards$/i.exec(body))) return def.cost.x ? { kind: 'cost_x', verb: 'discard', random: false, manaX: true, types: [m[1].toLowerCase()] } : { kind: 'cost_x', verb: 'discard', random: false, types: [m[1].toLowerCase()] };
  if (def.cost.x) return k === 'exile_from_graveyard' && (m = /^exile x (creature )?cards from your graveyard$/i.exec(body)) ? { kind: 'cost_x', verb: 'exile_gy', types: m[1] ? ['creature'] : null, manaX: true } : null;
  if (k === 'sacrifice' && (m = /^sacrifice x (creatures|lands|artifacts)$/i.exec(body))) return { kind: 'cost_x', verb: 'sacrifice', types: [m[1].toLowerCase().replace(/s$/, '')] };
  if (k === 'discard' && (m = /^discard x cards( at random)?$/i.exec(body))) return { kind: 'cost_x', verb: 'discard', random: !!m[1] };
  if (k === 'exile_from_graveyard' && (m = /^exile x (creature )?cards from your graveyard$/i.exec(body))) return { kind: 'cost_x', verb: 'exile_gy', types: m[1] ? ['creature'] : null };
  if (k === 'return_to_hand' && (m = /^return x (\w+) you control to (?:its|their) owner'?s hand$/i.exec(body)) && LAND_SUB.test(m[1])) return { kind: 'cost_x', verb: 'return', types: ['land'], sub: landSub(m[1]) };
  return null;
}
/**
 * What Game#castable / #cast do with the line (rd.pay): 'sacrifice' | 'discard' | 'pay_life' | 'tap_untapped' (paid as it
 * is cast), 'reveal' | 'behold', 'group' (a choice of two), 'none' (paid by its own keyword's path, or optional and not
 * paid), null (never cast). An unread line keeps the play it had (rd.pay) and is only kept out of "verified".
 */
const PAYS = new Set(['sacrifice', 'discard', 'pay_life', 'tap_untapped', 'exile_gy', 'return_hand', 'cost_x']);
function payOf(ac, out, t) {
  if (out.kind === 'life_or_mana') return 'group';
  if (out.kind === 'reveal' || out.kind === 'behold' || out.kind === 'blight' || out.kind === 'exile_bf' || out.kind === 'process_opp' || out.kind === 'forage' || out.kind === 'waterbend' || out.kind === 'choose_type') return out.kind;
  if (PAYS.has(out.kind)) return out.kind;
  if (out.kind) return 'none';
  if (ac.kind === 'kicker' || /\byou may\b/i.test(t) || /^gift\b/i.test(t)) return 'none';
  if (PAYS.has(ac.kind)) return ac.kind;
  return null;
}
function additional(ac, def) {
  if (!ac) return { unread: '(none)' };
  const t = trim(ac.alt || ac.text || ''), key = t + '|' + ac.kind + '|' + ac.n;   // (T27: one alternative of an "or" line reads as its own words)
  if (ac.rd && ac.rd._k === key) return ac.rd;
  const out = readAdd(ac, t, def);
  out.pay = payOf(ac, out, t);
  if (out.n === undefined && PAYS.has(out.pay) && out.pay !== 'cost_x') out.n = ac.n || 1;
  hide(out, '_k', key);
  return hide(ac, 'rd', out);
}
/** The cut of a "sacrifice any number" line (read: sac_any; cost_reduction sacWay); T326: "{2} less for each" (no "to cast"), Dargo's second cut. */
const SAC_CUT_RE = /^\s*\{\d+\} less (?:to cast )?for each (?:nonland )?(?:permanent|creature|artifact)s? sacrificed this way(?: and \{\d+\} less to cast for each other artifact or creature you'?ve sacrificed this turn)?$/i;
function readAdd(ac, t, def) {
  const lt = lc(t);
  for (const re of LIFE_OR_MANA) if (re.test(t)) return { kind: 'life_or_mana' };
  if (ac.alt && ac.kind === 'forage' && /^forage$/i.test(t.trim())) return { kind: 'forage', n: 1 };
  // c5c34c (Detective's Phoenix): the data's additional "Collect evidence 6." is the bestow cost's part ("Bestow—{R}, Collect evidence
  // 6."): paid only when cast for bestow (Game#cast), never as an additional cost of the plain cast
  { const be = /^collect evidence (\d+)\.?$/i.exec(String(t || '').trim());
    if (be && def && (def.alternative || []).some(a => a && a.name === 'bestow' && new RegExp(', collect evidence ' + be[1] + '\\b', 'i').test(String(a.text || '')))) return { kind: 'bestow_evidence', n: +be[1], pay: 'none' }; }
  // c5c34c (Urgent Necropsy): "collect evidence X, where X is the total mana value of the permanents this spell targets": X is known
  // only once the targets are chosen (601.2c before 601.2h): Game#cast collects it after the announce (targets it can't pay for dropped)
  if (/^(?:as an additional cost to cast this spell, )?collect evidence x, where x is the total mana value of the permanents this spell targets\.?$/i.test(t.trim())) return { kind: 'evidence_tgt' };   // T326 day A: one way of an "or" line (Game#addlPayable, #cast)
  // T326 (Tegwyll's Scouring): "tapping three untapped creatures you control with flying" of "You may cast this spell as though it had
  // flash by tapping …": paid only when it is cast at a time a sorcery could not be (read/restriction.js flashTap; Game#cast taps them)
  if (ac.kind === 'tap_untapped' && def && /\bas though it had flash by tapping (?:two|three|four|five|\d+) untapped creatures you control with [a-z]+ in addition to paying its other costs\b/i.test(String(def.text || ''))) return { kind: 'flash_tap' };
  if (/^gift\b/i.test(t)) return { kind: 'gift' };                                              // promised or not as it is cast
  if (/^spree\b/i.test(t)) return { kind: 'spree' };                                            // each mode's own cost (P43)
  if (/^\+?\s*(?:\{[^}]+\})+\s*(?:[\u2014-]|$)/.test(t.trim()) && def && def.keywords && def.keywords.has && def.keywords.has('spree')) return { kind: 'spree' };   // K8b: a spree mode's "+ {2}{B} — …" / "{1} — …" / "+ {1}" line the data files as a cost (or kicker) of its own (Unfortunate Accident: never cast)
  if (/^tiered\b/i.test(t)) return { kind: 'tiered' };                                          // the chosen mode's own cost (P43b, 702.183)
  // T74: the data's own copy of a tiered mode's cost ("Somersault — {0}", filed as a kicker) is that mode's cost (702.183)
  if (def && def.keywords && def.keywords.has && def.keywords.has('tiered') && /^[a-z0-9' ,!-]+ [\u2014-] (?:\{[^}]+\})+$/i.test(t.trim())) return { kind: 'tiered' };
  if (/^buyback\b/i.test(t)) return { kind: 'buyback' };                                        // def.opt.buyback
  if (/^(?:entwine|escalate|replicate|offspring|squad|bargain|casualty|splice|conspire)\b/i.test(t)) return { kind: lt.split(/\W/)[0] };   // def.opt (cards.js castOptions)
  // T326 (Vanish into Eternity): "This spell costs {3} more to cast if it targets a creature." also filed as an additional cost:
  // the static's tax (cost_increase 'self_target_tax', Game#spellCost), nothing paid here
  if (/^this spell costs \{\d+\} more to cast if it targets an? [a-z ]+?\.?$/i.test(t) && def && (def.abilities || []).some(a => a && a.kind === 'static' && trim(a.text || '') === t)) return { kind: 'self_target_tax' };
  if (STRIVE.test(t)) return { kind: 'strive', mana: STRIVE.exec(t)[1] };
  // T326 (Illicit Shipment): casualty N's reminder ("you may sacrifice a creature with power N or greater") filed as the cost:
  // the keyword's own (def.casualty; Game#casualtyOf / #cast) when the card has casualty N
  { const cm = /^(?:as you cast this spell, )?you may sacrifice a creature with power (\d+) or greater\.?$/i.exec(t.trim());
    if (cm && def && def.keywords && def.keywords.has && def.casualty && +def.casualty.n === +cm[1]) return { kind: 'casualty' }; }
  // T326: the squad reminder's "you may pay {2} any number of times" filed as a kicker (Zephyrim): the squad cost def.opt.squad
  // holds (cards.js castOptions), when it is that cost
  // e3 (Taste of Paradise): "As an additional cost to cast this spell, you may pay {1}{G} any number of times." (cards.js def.repeatPay)
  { const rp = /^as an additional cost to cast this spell, you may pay ((?:\{[^}]+\})+) any number of times\.?$/i.exec(t.trim()); if (rp && def && def.repeatPay && lc(def.repeatPay) === lc(rp[1])) return { kind: 'repeat_pay' }; }
  { const sq = /^you may pay ((?:\{[^}]+\})+) any number of times\.?$/i.exec(t.trim()); if (sq && def && def.opt && def.opt.squad && lc(def.opt.squad.text) === lc(sq[1])) return { kind: 'squad' }; }
  // T326 (Benevolent River Spirit): "As an additional cost to cast this spell, waterbend {N}." (Game#castable: {N} more generic, idle
  // artifacts and creatures tapped to help, each paying {1}; Game#cast taps them and it is a waterbend)
  { const wm = /^as an additional cost to cast this spell, waterbend \{(\d+)\}\.?(?: \([^)]*\))?$/i.exec(t.trim()); if (wm) return { kind: 'waterbend', n: +wm[1] }; }
  // e2 (Crashing Wave): "… waterbend {X}.": X chosen as it is cast (the spell's X: Game#castable, helpers in its reach, tapped for {1} each)
  { const wx = /^(?:as an additional cost to cast this spell, )?waterbend \{x\}\.?(?: \([^)]*\))?$/i.exec(t.trim()); if (wx) return { kind: 'waterbend', n: 'x' }; }
  // T326 (Ruinous Waterbending: "you may waterbend {4}": Game#payWaterbend, artifacts and creatures tapped to help; obj.addPaid; filed as a kicker)
  // e2 (Water Whip): "As an additional cost to cast this spell, waterbend {5}.": a mandatory waterbend, paid with the spell's mana
  // (Game#castable adds it, idle artifacts and creatures tapped for its share: Game#waterHelpers; Game#cast bends)
  { const wb = /^(?:as an additional cost to cast this spell, )?waterbend \{(\d+)\}\.?(?: \([^)]*\))?$/i.exec(t.trim()); if (wb) return { kind: 'waterbend', n: +wb[1] }; }
  { const wb = /^(?:as an additional cost to cast this spell, )?you may waterbend \{(\d+)\}\.?(?: \([^)]*\))?$/i.exec(t.trim()); if (wb) return { kind: 'opt_kw', act: 'waterbend', n: +wb[1] }; }
  if (ac.kind === 'kicker') {
    if (/^multikicker\b/i.test(t) && !(def && def.keywords && def.keywords.has && def.keywords.has('multikicker'))) return { unread: 'multikicker cost not on the keyword: ' + t };
    if (KICK_MANA.test(t) || /^kicker$/i.test(t)) return { kind: /^multikicker/i.test(t) ? 'multikicker' : 'kicker' };
    // e3 (Undergrowth): "As an additional cost to cast this spell, you may pay {2}{R}." filed as a kicker without the keyword: an
    // optional mana payment (Game#castable optPay, obj.addPaid; "if this spell's additional cost was paid", filter.js 'paid')
    if (/^you may pay ((?:\{[wubrgc0-9]\})+)\.?$/i.test(t.trim()) && !(def && def.keywords && def.keywords.has && def.keywords.has('kicker'))) return { kind: 'kicker', optPay: t.trim().replace(/^you may pay /i, '').replace(/\.$/, '').toUpperCase() };
    if (/\{x\}/i.test(t)) return { kind: 'kicker', x: true };
    // T326: a kicker of parts, not mana (read/keyword.js SPECIAL.kicker parts; Game#castable kickParts, #cast pays them)
    // (e3 Goblin Barrage: the data's text is the cost alone, "Sacrifice an artifact or Goblin", which the keyword's own line holds)
    if (def && def.keywords && def.keywords.has && def.keywords.has('kicker')) { const kr = require('./keyword').kw(def, 'kicker');
      if (kr && !kr.unread && (kr.parts || []).length && (/^kicker\b/i.test(t) || (kr.line && new RegExp('^kicker\\s*[—–-]\\s*' + t.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\.?(?:\\s*\\(|$)', 'i').test(String(kr.line).trim())))) return { kind: 'kicker', parts: true }; }
    return { unread: 'non-mana kicker: ' + t };
  }
  if (/^delve\b|^each card you exile from your graveyard while casting this spell pays for/i.test(t)) return { kind: 'keyword', kw: 'delve' };
  if (/^convoke\b|^improvise\b|^affinity\b|^emerge\b/i.test(t)) return { kind: 'keyword', kw: lt.split(/\W/)[0] };
  if (REVEAL.test(t)) return { kind: 'reveal' };
  if (BEHOLD.test(t)) return { kind: 'behold' };
  if (/^(?:as an additional cost to cast this spell, )?you may reveal (?:a|an) ([a-z]+) card from your hand or choose (?:a|an) \1 you control\.?$/i.test(t)) return { kind: 'behold' };   // T326 (Dragon's Fire; Game beholdCost may)
  // T39: "As an additional cost to cast this spell, you may sacrifice any number of nonland permanents." with "This spell costs
  // {1} less to cast for each permanent sacrificed this way" (Rottenmouth Viper, Torgaar): the picks are made with the cost
  // (601.2b, 601.2f; Game#castable sacAnyPicks, the person asked in Game#cast) and sacrificed as it is cast (601.2h)
  // T326: "artifacts and/or creatures" with a second cut for the ones sacrificed earlier this turn (Dargo, the Shipwrecker); a cut
  // written "{2} less for each …" (Awaken the Blood Avatar); a subtype with no cut, counted by the spell's own amount ("… plus 2
  // life for each Spirit sacrificed this way", Devouring Greed: noCut, Game#cast obj.sacAnyDone)
  // (c5c34c Vicious Betrayal: "sacrifice any number of creatures" with no "you may": any number is zero or more, the same choice)
  { const sa = /^(?:as an additional cost to cast this spell, )?(?:you may )?sacrifice any number of (nonland permanents|permanents|creatures|artifacts|artifacts and\/or creatures|[a-z]+s)\.?$/i.exec(t);
    const SAC_CUT = SAC_CUT_RE;
    const noun = sa ? sa[1].toLowerCase() : '';
    const known = /^(?:nonland permanents|permanents|creatures|artifacts|artifacts and\/or creatures)$/.test(noun);
    const cutSt = sa && def && (def.statics || []).some(r => (r.a.effects || []).some(e => e && e.op === 'cost_reduction' && SAC_CUT.test((e.n && e.n.formula) || '')));
    const noCut = sa && !cutSt && def && new RegExp('\\bfor each ' + (known ? '(?:creature|artifact|permanent)' : noun.replace(/s$/, '')) + ' sacrificed this way\\b', 'i').test(String(def.text || ''));
    if (sa && (cutSt || noCut) && !(def.additional || []).some(x => x !== ac && /\bsacrifice\b/i.test(x.text || ''))) {
      return { kind: 'sac_any', nonland: /^nonland/.test(noun), types: noun === 'creatures' ? ['creature'] : noun === 'artifacts' ? ['artifact'] : noun === 'artifacts and/or creatures' ? ['artifact', 'creature'] : null, sub: known ? null : noun.replace(/s$/, ''), noCut: !!noCut && !cutSt };
    } }
  // T187: "you may sacrifice one or more creatures. When you do, copy this spell for each creature sacrificed this way" (Plumb
  // the Forbidden): picks with the cost (sac_any), one copy per creature sacrificed (Game#cast; cards.js drops the data's branch)
  if (/^(?:as an additional cost to cast this spell, )?you may sacrifice one or more creatures\.?$/i.test(t.trim()) && def && /\bwhen you do, copy this spell for each creature sacrificed this way\b/i.test(String(def.text || '')))
    return { kind: 'sac_any', nonland: false, types: ['creature'], copyEach: true };
  // T187: "As an additional cost to cast this spell, you may exile any number of <colour> cards from your hand. This spell costs
  // {N} less to cast for each card exiled this way." (the March cycle): the picks are made with the cost (601.2b, 601.2f; the
  // same path as sac_any: Game#sacAnyCands / sacAnyPicks, the person asked in Game#cast) and exiled as it is cast (601.2h).
  // The cut is the line's own sentence or a static cost_reduction "for each card exiled this way" (read: exWay); neither: unread.
  { const xa = /^(?:as an additional cost to cast this spell, )?you may exile any number of (white|blue|black|red|green) cards from your hand(?:\. this spell costs \{(\d+)\} less to cast for each card exiled this way)?\.?$/i.exec(t.replace(/\s+/g, ' ').trim());
    if (xa) {
      const EX_CUT = /^\s*\{(\d+)\} less to cast for each card exiled this way\.?$/i;
      const st = def && (def.statics || []).map(r => (r.a.effects || []).find(e => e && e.op === 'cost_reduction' && EX_CUT.test((e.n && e.n.formula) || ''))).find(Boolean);
      const SENT = /this spell costs \{(\d+)\} less to cast for each card exiled this way/i;
      const said = def && [t].concat((def.statics || []).map(r => r.a.text || '')).map(x => SENT.exec(x)).find(Boolean);   // (the data may keep the cut only in the static's words: March of Burgeoning Life)
      const per = st ? +EX_CUT.exec(st.n.formula)[1] : xa[2] ? +xa[2] : said ? +said[1] : null;
      if (per == null) return { unread: 'optional additional cost (no cut read): ' + t };
      return { kind: 'sac_any', exileHand: true, colour: COLOUR_OF[xa[1].toLowerCase()], per, ownCut: !st };
    } }
  // e2 (Gorex, the Tombshell): "… you may exile any number of creature cards from your graveyard. This spell costs {2} less to cast
  // for each card exiled this way.": the same, the cards from your graveyard (rd.fromGy: Game#sacAnyCands; exiled with the spell, 607.2a)
  { const xg = /^(?:as an additional cost to cast this spell, )?you may exile any number of (creature|artifact|instant|sorcery|land|enchantment) cards from your graveyard(?:\. this spell costs \{(\d+)\} less to cast for each card exiled this way)?\.?$/i.exec(t.replace(/\s+/g, ' ').trim());
    if (xg) { const EX_CUT = /^\s*\{(\d+)\} less to cast for each card exiled this way\.?$/i;
      const st = def && (def.statics || []).map(r => (r.a.effects || []).find(e => e && e.op === 'cost_reduction' && EX_CUT.test((e.n && e.n.formula) || ''))).find(Boolean);
      const said = def && [t].concat((def.statics || []).map(r => r.a.text || '')).map(x => /this spell costs \{(\d+)\} less to cast for each card exiled this way/i.exec(x)).find(Boolean);
      const per = xg[2] ? +xg[2] : st ? +EX_CUT.exec(st.n.formula)[1] : said ? +said[1] : null;
      if (per == null) return { unread: 'optional additional cost (no cut read): ' + t };
      return { kind: 'sac_any', exileHand: true, fromGy: true, ctype: xg[1].toLowerCase(), per, ownCut: !st }; } }
  // T214: "you may tap any number of untapped creatures you control" with "This spell costs {1} less to cast for each creature
  // tapped this way" (Explosive Singularity): the sac_any path (picks with the cost, Game#sacAnyCands), the picks tapped (601.2h)
  { const ta = /^(?:as an additional cost to cast this spell, )?you may tap any number of untapped (creatures|artifacts) you control\.?$/i.exec(t.trim());
    if (ta && def && (def.statics || []).some(r => (r.a.effects || []).some(e => e && e.op === 'cost_reduction' && /^\s*\{\d+\} less to cast for each (?:creature|artifact) tapped this way\.?$/i.test((e.n && e.n.formula) || (e.text || '').replace(/^this spell costs /i, ''))))) return { kind: 'sac_any', tapAny: true, nonland: false, types: [ta[1].toLowerCase().replace(/s$/, '')] }; }
  // T326 (Hierophant Bio-Titan): "you may remove any number of +1/+1 counters from among creatures you control" with "{2} less …
  // for each counter removed this way": the sac_any path, one pick per counter (Game#sacAnyCands removeAny), each pick a counter removed
  { const rc = /^(?:as an additional cost to cast this spell, )?you may remove any number of \+1\/\+1 counters from among creatures you control\.?$/i.exec(t.trim());
    if (rc && def && (def.statics || []).some(r => (r.a.effects || []).some(e => e && e.op === 'cost_reduction' && /\{\d+\}(?: less to cast)? for each counter removed this way\.?$/i.test(((e.n && e.n.formula) || e.text || '').trim())))) return { kind: 'sac_any', removeAny: true, counter: '+1/+1', nonland: false, types: ['creature'] }; }
  // T326 (Burn at the Stake): "tap any number of untapped creatures you control" with no cut, the spell counting them ("three times
  // the number of creatures tapped this way"): the tapAny path, every one tapped (Game#sacAnyPicks all; obj.sacAnyDone)
  { const tn = /^(?:as an additional cost to cast this spell, )?tap any number of untapped (creatures|artifacts) you control\.?$/i.exec(t.trim());
    if (tn && def && new RegExp('\\bthe number of ' + tn[1].toLowerCase() + ' tapped this way\\b', 'i').test(String(def.text || ''))) return { kind: 'sac_any', tapAny: true, nonland: false, types: [tn[1].toLowerCase().replace(/s$/, '')], noCut: true, all: true }; }
  // T246: "As an additional cost to cast this spell, you may blight N / collect evidence N." (Burning Curiosity, Analyze the
  // Pollen): a keyword action done as it is cast if its controller chooses (Game#cast: obj.addPaid; branch.js 'paid'
  // what 'additional' reads "if this spell's additional cost was paid" / "if evidence was collected")
  { const ok = /^(?:as an additional cost to cast this spell, )?you may (blight|collect evidence) (\d+)\.?$/i.exec(t.trim());
    if (ok) return { kind: 'opt_kw', act: ok[1].toLowerCase() === 'blight' ? 'blight' : 'evidence', n: +ok[2] }; }
  // T326: "As an additional cost to cast this spell, you may exile a creature card from your graveyard." (Redemptor Dreadnought):
  // done as it is cast if its controller chooses (Game#cast, 601.2h); the card is linked to this one (607.2a, exiledWith), so
  // "if a card is exiled with it" / "the power of the exiled card" read it
  // (an ability word before it, "Fallen Warrior —", is only a name: 207.2c)
  { const xg = /^(?:[a-z' ]+ [\u2014\u2013-] )?(?:as an additional cost to cast this spell, )?you may exile an? (?:(creature|artifact|enchantment|land|instant|sorcery|planeswalker) )?card from your graveyard\.?$/i.exec(t.trim());
    if (xg) return { kind: 'opt_kw', act: 'exile_gy', type: xg[1] ? xg[1].toLowerCase() : null, n: 1 }; }
  // T326: teamwork N (Team Tactics, We Say Thee Nay!): "you may tap any number of creatures you control with total power N or
  // more" (the data's copy of the keyword's reminder): tapped as it is cast if its controller chooses (Game#cast obj.addPaid;
  // branch.js 'paid' what 'additional' reads "if this spell was cast using teamwork")
  { const tw = /^(?:as an additional cost to cast this spell, )?you may tap any number of (?:untapped )?creatures you control with total power (\d+) or more\.?$/i.exec(t.trim());
    if (tw) return { kind: 'opt_kw', act: 'teamwork', n: +tw[1] }; }
  // (trip3, Go Nuts!: the data's text "Teamwork 3 (optional): tap any number of creatures you control with total power 3 or more")
  { const to = /^teamwork (\d+) \(optional\): tap any number of (?:untapped )?creatures you control with total power (\d+) or more\.?$/i.exec(t.trim());
    if (to && to[1] === to[2]) return { kind: 'opt_kw', act: 'teamwork', n: +to[1] }; }
  // (c5c34c, Heroic Teamwork: "Teamwork 3: you may tap any number of creatures you control with total power 3 or more")
  { const tc = /^teamwork (\d+): you may tap any number of (?:untapped )?creatures you control with total power (\d+) or more(?: \(optional\))?\.?$/i.exec(t.trim());
    if (tc && tc[1] === tc[2]) return { kind: 'opt_kw', act: 'teamwork', n: +tc[1] }; }
  // (c5c34c, Helicarrier Strike: "Teamwork 2 (optional: tap any number of creatures you control with total power 2 or more)")
  { const tp = /^teamwork (\d+) \(optional: tap any number of (?:untapped )?creatures you control with total power (\d+) or more\)\.?$/i.exec(t.trim());
    if (tp && tp[1] === tp[2]) return { kind: 'opt_kw', act: 'teamwork', n: +tp[1] }; }
  // (T326, Repulsor Blast: the data's text is the keyword alone, "Teamwork 2", with the keyword on the card)
  { const tk = /^teamwork (\d+)$/i.exec(t.trim());
    if (tk && def && (def.keywords && def.keywords.has ? def.keywords.has('teamwork') : /\bteamwork \d+\b/i.test(String(def.text || '')))) return { kind: 'opt_kw', act: 'teamwork', n: +tk[1] }; }
  // T326: "As an additional cost to cast this spell, blight N [or pay {M}]" / "put a -1/-1 counter on a creature you control"
  // (Bogslither's Embrace, Wild Unraveling, Lethal Sting): done as it is cast (601.2h; Game#cast payBlight), or the mana instead
  // when there is no creature to blight or its controller would rather pay (Game#castable obj.blightWay)
  { const bl = /^(?:as an additional cost to cast this spell, )?(?:blight (\d+)|put an? -1\/-1 counter on a creature you control)(?: or pay ((?:\{[^}]+\})+))?\.?$/i.exec(t.trim());
    if (bl) return { kind: 'blight', n: bl[1] ? +bl[1] : 1, orPay: bl[2] || null }; }
  // T326: "sacrifice any number of creatures" / "sacrifice all creatures you control" with the spell counting what went ("the total
  // power of the sacrificed creatures": Corpse Cobble, Soulblast): the sac_any path (picks with the cost; all of them for "all"),
  // the power kept as they go (Game#cast obj.sacAnyPower)
  { const sm = /^(?:as an additional cost to cast this spell, )?sacrifice (any number of creatures|all creatures you control)\.?$/i.exec(t.trim());
    if (sm && def && /\bthe total power of the sacrificed creatures\b/i.test(String(def.text || ''))) return { kind: 'sac_any', types: ['creature'], noCut: true, all: /^all/i.test(sm[1]) }; }
  // c5c34c (Processor Assault): "As an additional cost to cast this spell, put a card an opponent owns from exile into that player's
  // graveyard.": a processor's cost on a spell (Game#castable / Game#cast processOppCands; the activated one is read/activated.js process_opp)
  if (/^(?:as an additional cost to cast this spell, )?put a card an opponent owns from exile into that player'?s graveyard\.?$/i.test(t.trim())) return { kind: 'process_opp', n: 1 };
  // T326: "As an additional cost to cast this spell, exile a creature you control." (Soul Exchange, Fear of Abduction): exiled as it
  // is cast (601.2h; Game#cast obj.exiledFor), linked to this card (607.2a: "each card exiled with it")
  { const xb = /^(?:as an additional cost to cast this spell, )?exile an? (creature|artifact|enchantment|permanent) you control\.?$/i.exec(t.trim());
    if (xb) return { kind: 'exile_bf', n: 1, types: xb[1].toLowerCase() === 'permanent' ? null : [xb[1].toLowerCase()] }; }
  // T326 (Voltage Surge): "As an additional cost to cast this spell, you may sacrifice an artifact." done as it is cast if its
  // controller chooses (Game#cast obj.addPaid, 601.2h); branch.js 'paid' what 'additional' reads "if this spell's additional cost was paid"
  { const sc = /^(?:as an additional cost to cast this spell, )?you may sacrifice an? (artifact|creature|enchantment|land|permanent)\.?$/i.exec(t.trim());
    if (sc) return { kind: 'opt_kw', act: 'sac', type: sc[1].toLowerCase() === 'permanent' ? null : sc[1].toLowerCase(), n: 1 }; }
  // e3 (Caller of the Hunt): "As an additional cost to cast this spell, choose a creature type.": chosen as it is cast (Game#cast obj.chosenType)
  if (/^(?:as an additional cost to cast this spell, )?choose a creature type\.?$/i.test(t.trim())) return { kind: 'choose_type' };
  // e3e415 (Liquid Fire): "As an additional cost to cast this spell, choose a number between 0 and 5.": the spell's X, chosen as it is
  // cast (Game#castable chooseN; the spell's "the chosen number" is X, read/amount.js minusX for "5 minus X")
  { const cn = /^(?:as an additional cost to cast this spell, )?choose a number between (\d+) and (\d+)\.?$/i.exec(t.trim()); if (cn) return { kind: 'choose_n', min: +cn[1], max: +cn[2], pay: 'none' }; }
  // e3e415 (Primitive Justice): "you may pay {1}{R} and/or {1}{G} any number of times": each payment one more target (the first cost)
  // or one more target and 1 life (the second): Game#castable pairRep, the spell's targets obj.pairRep (effects.js), its life (repeat_for_each)
  { const pr = /^(?:as an additional cost to cast this spell, )?you may pay ((?:\{[^}]+\})+) and\/or ((?:\{[^}]+\})+) any number of times\.?$/i.exec(t.trim());
    if (pr && def && /\bfor each additional \{1\}\{r\} you paid, destroy another target artifact\. for each additional \{1\}\{g\} you paid, destroy another target artifact, and you gain 1 life\.?$/i.test(String(def.text || '').trim())) return { kind: 'pair_repeat', costs: [pr[1].toUpperCase(), pr[2].toUpperCase()], life: [0, 1] }; }
  // t326 (Soaring Stoneglider): "exile two cards from your graveyard or pay {1}{W}": Game addlGroups makes it a choice of the two
  // (exile_from_graveyard or pay_mana; Game#castable / #cast pay whichever it can)
  { const em = /^(?:as an additional cost to cast this spell, )?exile (a|one|two|three|four) cards? from your graveyard or pay ((?:\{[^}]+\})+)\.?$/i.exec(t.trim());
    if (em && ac.kind === 'other') return { kind: 'exile_gy_or_mana', n: { a: 1, one: 1, two: 2, three: 3, four: 4 }[em[1].toLowerCase()], mana: em[2].toUpperCase(), pay: 'game' }; }
  if (/\byou may\b/i.test(t)) return { unread: 'optional additional cost: ' + t };
  if (ac.alt && ac.kind === 'pay_mana') return { kind: 'pay_mana' };                            // T27: the mana way of an "or" line (Game#castable plans it)
  const p = plainAdd(ac, t, def);
  if (p) return p;
  return { unread: 'additional cost: ' + (t || ac.kind) };
}

// ── alternative costs ──────────────────────────────────────────────────────────────────────────────────────────────
/** The named ways to cast the kernel runs itself (Game#castable modes; legal.js castCandidates). */
const MODES = new Set(['evoke', 'dash', 'blitz', 'spectacle', 'surge', 'suspend', 'madness', 'miracle', 'overload', 'mutate', 'foretell', 'bestow', 'awaken',
  'flashback', 'escape', 'emerge', 'prototype', 'disturb', 'jumpstart', 'harmonize', 'freerunning', 'impending', 'warp', 'plot', 'prowl']);
/** Keyword lines the data files as an alternative cost: each keyword's own part runs them. */
const KW_LINE = /^(beam me up|basic landcycling|[a-z]+cycling|cycling|megamorph|morph|disguise|commander ninjutsu|ninjutsu|rebound|retrace|warp|prowl|mayhem|sneak|plot|unearth|encore|embalm|eternalize|scavenge|transmute|channel|forecast|reinforce|bloodrush|level up|craft|backup|blitz|dash|aftermath|escape|harmonize|freerunning|impending|station|web-slinging|exhaust|transfigure|outlast|fortify|equip|reconfigure|bestow|cleave|surge|spectacle|foretell|madness|jump-start|overload|suspend|prototype|disturb|awaken|emerge|evoke|flashback|miracle|mutate|entwine|casualty|paradigm)\b/i;   // (T195: paradigm's reminder filed as an alternative cost, Echocasting Symposium: Game#castParadigm)
/** Ways to cast still not run by the kernel: their lines are unread. */
const NOT_RUN = new Set([/* (T326: cleave runs: Game#cast mode 'cleave', cards.js cleaveDef) */ 'mayhem', 'sneak', 'transfigure', 'station']);
const COLOUR_WORD = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const NUM_WORD = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const LAND_SUB = /^(plains|islands?|swamps?|mountains?|forests?)$/i;
const landSub = w => w.toLowerCase().replace(/s$/, '').replace(/^plain$/, 'plains');
/** One part of a cost paid instead of the mana cost, read from words; null when not read. */
function substPart(t) {
  t = trim(t).replace(/\.$/, '');
  let m;
  if ((m = /^pay (\d+) life$/i.exec(t))) return { kind: 'life', n: +m[1], text: t };
  if ((m = /^sacrifice (a|an|two|three) (nontoken )?(?:(white|blue|black|red|green) )?creatures?$/i.exec(t)))
    return { kind: 'sacrifice', n: NUM_WORD[m[1].toLowerCase()], nontoken: !!m[2], colour: m[3] ? COLOUR_WORD[m[3].toLowerCase()] : null, creature: true, text: t };
  if ((m = /^sacrifice (a|an|two|three) (\w+)$/i.exec(t)) && LAND_SUB.test(m[2])) return { kind: 'sacrifice', n: NUM_WORD[m[1].toLowerCase()], sub: landSub(m[2]), text: t };
  if ((m = /^exile (a|an|two|three) (white|blue|black|red|green) cards? from your hand$/i.exec(t))) return { kind: 'exile', n: NUM_WORD[m[1].toLowerCase()], colour: COLOUR_WORD[m[2].toLowerCase()], text: t };
  if ((m = /^return (a|an|two|three) (\w+) you control to (?:its|their) owner'?s hand$/i.exec(t)) && LAND_SUB.test(m[2])) return { kind: 'return', n: NUM_WORD[m[1].toLowerCase()], sub: landSub(m[2]), text: t };
  if ((m = /^discard (a|an) (\w+) card$/i.exec(t)) && LAND_SUB.test(m[2])) return { kind: 'discard', n: 1, sub: landSub(m[2]), text: t };
  if (/^tap an untapped creature you control$/i.test(t)) return { kind: 'tap', n: 1, text: t };
  if ((m = /^sacrifice (a|an|two|three|four|five|six) eldrazi spawn$/i.exec(t))) return { kind: 'sacrifice', n: NUM_WORD[m[1].toLowerCase()], sub: 'spawn', creature: true, text: t };   // T326 (Hand of Emrakul)
  return null;
}
/** One payment of a structured substitute cost (IR `alternative[].pay`), in substPart's shape; null when not read. */
const PAY_KIND = { sacrifice: 'sacrifice', exile_from_hand: 'exile', exile_from_graveyard: 'exile_gy', return_to_hand: 'return', discard: 'discard', tap_untapped: 'tap', pay_life: 'life' };
const COLOUR_LETTERS = new Set(['W', 'U', 'B', 'R', 'G']);
function payPart(p) {
  // T29: "have an opponent gain 3 life" (Invigorate): the caster chooses an opponent, who gains that much life as the cost is paid
  // ("have each other player gain 6 life", Reverent Silence, Skyshroud Cutter: every other player, no choice; each)
  { const m = p && p.kind === 'other' && /^have (an opponent|each other player) gain (\d+) life$/i.exec(trim(p.text || '')); if (m) { const each = /each/i.test(m[1]); return { kind: 'opp_gain', n: each ? 0 : 1, each, life: +m[2], text: trim(p.text) }; } }
  // T326 (Land Grant): "reveal your hand" paid instead: the hand shown (Game#cast substPay), nothing given up
  if (p && p.kind === 'other' && /^reveal your hand$/i.test(trim(p.text || ''))) return { kind: 'reveal_hand', n: 0, text: trim(p.text) };
  const kind = p && PAY_KIND[p.kind];
  if (!kind) return null;
  const n = p.n == null ? 1 : +p.n;
  if (!(n >= 1 && n <= 8)) return null;
  const what = p.what || {};
  // only the filters read here: a part with any other (keywords, mana value, power …) is not offered
  // (T29: "… creatures you control with flying", Sephara: the one qualifier read here, kw)
  const kw = what.text && /^with flying$/i.test(trim(what.text)) ? 'flying' : null;
  // T135: "return a basic land you control to its owner's hand" (the Borderposts): the one supertype read here
  // T326 (the Kamigawa Shoals): "exile a red card with mana value X from your hand": X is the exiled card's mana value (Game#cast info.x)
  const mvX = kind === 'exile' && what.text && /^(?:(?:an? )?(?:white|blue|black|red|green) card )?with mana value x$/i.test(trim(what.text));
  // c5 (Spinning Darkness: "exile the top three black cards of your graveyard"): the most recent cards of that colour there (Game#cast)
  const top = kind === 'exile_gy' && what.text && (what.colors || []).length === 1 && new RegExp(`^the top ${['', 'one', 'two', 'three', 'four', 'five'][n] || '-'} (?:white|blue|black|red|green) cards? of your graveyard$`, 'i').test(trim(what.text));
  const basic = kind === 'return' && what.text && /^basic(?: land)?$/i.test(trim(what.text)) && (what.types || []).length === 1 && String(what.types[0]).toLowerCase() === 'land';
  if (Object.keys(what).some(k => !['types', 'colors', 'token', 'sub', 'controller', 'other', 'zone', 'tapped'].includes(k) && !(k === 'text' && (kw || basic || mvX || top)))) return null;
  if (what.controller && what.controller !== 'you') return null;
  const colours = what.colors || [];
  if (colours.length > 1 || colours.some(c => !COLOUR_LETTERS.has(c))) return null;
  const subs = what.sub || [];
  if (subs.length > 1) return null;
  const types = (what.types || []).map(t => String(t).toLowerCase());
  const cw = colours[0] ? Object.keys(COLOUR_WORD).find(k => COLOUR_WORD[k] === colours[0]) + ' ' : '';
  const words = kind === 'exile_gy' ? `exile ${n > 1 ? n : 'a'} ${cw}${types.join(' ') || ''}${types.length ? ' ' : ''}card${n > 1 ? 's' : ''} from your graveyard` : kind === 'life' ? `pay ${n} life` : kind === 'exile' ? `exile ${n > 1 ? n : 'a'} ${cw}card${n > 1 ? 's' : ''} from your hand`
    : `${kind === 'return' ? 'return' : kind} ${n > 1 ? n : 'a'} ${what.token === false ? 'nontoken ' : ''}${cw}${subs[0] || types.join(' ') || (kind === 'discard' ? 'other' : 'permanent')}${kind === 'discard' ? ' card' : ''}${n > 1 ? 's' : ''}${kind === 'return' ? ' to hand' : ''}`;
  return { kind, n, colour: colours[0] || null, nontoken: what.token === false, sub: subs[0] ? String(subs[0]).toLowerCase() : null, types: types.length ? types : null, text: p.text || words, mvX: mvX || undefined, kw, basic: !!basic, top: top || undefined };
}
const RATHER = /^(?:(if [^,]+),\s*)?(?:you may\s+)?(.+?)\s+rather than pay(?:ing)? (?:this spell['’]?s|its) mana cost\.?$/i;
// T29: "If you control a Forest, rather than pay this spell's mana cost, you may have an opponent gain 3 life." (Invigorate): the same, the clauses the other way round
const RATHER_FIRST = /^(if [^,]+),\s*rather than pay (?:this spell['’]?s|its) mana cost,\s*you may (.+?)\.?$/i;
/** The conditions of a cost paid instead (legal.js substCondition / altCondition read them at the table). */
const COND_READ = [/^if it'?s (?:not )?your turn$/, /^if you attacked this turn$/, /^if (?:exactly one|one or more|two or more|three or more|four or more|five or more) creatures? (?:is|are) attacking$/,
  /^if an? (?:white|blue|black|red|green) creature (?:with flying )?is attacking$/, /^if an opponent cast (?:two|three|four) or more spells this turn$/, /^if you control an? (?:plains|island|swamp|mountain|forest)$/, /^if you control a commander$/, /^if you have no land cards in hand$/];   // (T326: Land Grant)
const substCondRead = c => !c || COND_READ.some(re => re.test(lc(c).replace(/’/g, "'").replace(/[.,]+$/, '').trim()));
/** "Evoke—Exile a white card from your hand." (the MH2 Elementals): the evoke cost is a pitch. */
const EVOKE_PITCH = /^evoke\s*[—–-]\s*(.+?)\.?(?:\s*\(.*)?$/i;
function substOfAlt(a) {
  if (a.name === 'evoke') {
    if (a.cost && /\{/.test(String(a.cost))) return null;
    const m = EVOKE_PITCH.exec(trim(a.text || ''));
    if (!m || /\{/.test(m[1])) return null;
    const parts = m[1].split(/\s*(?:,\s*)?\band\b\s*/i).map(substPart);
    if (!parts.length || parts.some(p => !p)) return { unread: 'evoke cost: ' + m[1] };
    return { parts, cond: null, text: m[1].trim(), mana: '', evoke: true, alt: a };
  }
  if (a.name !== 'free_condition' && a.name !== 'other' && a.name !== 'substitute_cost') return null;
  if (a.name === 'substitute_cost' && Array.isArray(a.pay)) {
    if (!a.pay.length) return null;                                 // a Trap's mana cost ('alt') or a free cast ('free')
    const tm = RATHER.exec(trim(a.text || '')) || RATHER_FIRST.exec(trim(a.text || ''));
    if (!tm || (a.zone_cast_from && a.zone_cast_from !== 'hand')) return { unread: 'cost paid instead: ' + trim(a.text) };
    const mana = String(a.cost || '').trim();
    if (mana && !/^(\{[^}]+\})+$/.test(mana)) return { unread: 'cost paid instead: ' + trim(a.text) };
    const parts = a.pay.map(payPart);
    if (parts.some(p => !p)) return { unread: 'cost paid instead: ' + trim(a.text) };
    const ct = trim((a.condition && a.condition.text) || '');
    const cond = tm[1] || (/^if\b/i.test(ct) && !/rather than pay/i.test(ct) ? ct : null);
    if (!substCondRead(cond)) return { unread: 'condition: ' + cond };
    return { parts, cond, text: tm[2].trim(), mana: mana && mana !== '{0}' ? mana : '', alt: a };
  }
  const m = RATHER.exec(trim(a.text || ''));
  if (!m || /\{/.test(m[2])) return null;
  const parts = m[2].split(/\s*(?:,\s*)?\band\b\s*/i).map(substPart);
  if (!parts.length || parts.some(p => !p)) return { unread: 'cost paid instead: ' + m[2] };
  const ct = trim((a.condition && a.condition.text) || '');
  const cond = m[1] || (/^if\b/i.test(ct) && !/rather than pay/i.test(ct) ? ct : null);
  if (!substCondRead(cond)) return { unread: 'condition: ' + cond };
  return { parts, cond, text: m[2].trim(), alt: a };
}
/** "Cast it without paying its mana cost" / "pay {0} rather than pay": nothing paid instead. */
const freeWording = a => /without paying (?:its|this spell['’]?s) mana cost/i.test(String(a.text || '')) || /\bpay \{0\} rather than pay/i.test(String(a.text || ''));
function freeAlt(a) {
  if (a.name === 'substitute_cost') return !(a.pay || []).length && (!a.cost || /^\{0\}$/.test(String(a.cost).trim())) && !!(a.condition && a.condition.text);
  return a.name === 'free_condition' && (!a.cost || /^\{0\}$/.test(a.cost)) && freeWording(a);
}
/** T22: "You may pay {B} rather than pay this spell's mana cost if there are thirteen or more creatures on the battlefield"
 *  (Blasphemous Edict): the data's 'other' alternative, a mana cost with its condition written after. */
function otherManaAlt(a) { const cost = trim(a.cost || ''); if (a.name === 'other' && /^(\{[^}]+\})+$/.test(cost) && !/^\{0\}$/.test(cost) && !(a.condition && a.condition.text) && /^you may pay (?:\{[^}]+\})+ rather than pay this spell'?s mana cost\.?$/i.test(trim(a.text || '').replace(/’/g, "'"))) return true;   // T174: no condition (Baleful Mastery, the Bringers)
  return otherManaAlt0(a); }
function otherManaAlt0(a) { const cost = trim(a.cost || ''); return a.name === 'other' && /^(\{[^}]+\})+$/.test(cost) && !/^\{0\}$/.test(cost) && !!(a.condition && a.condition.text) && (/^you may pay (?:\{[^}]+\})+ rather than pay this spell'?s mana cost if /i.test(trim(a.text || '').replace(/’/g, "'")) || /^if [^,]+, you may pay (?:\{[^}]+\})+ rather than pay this spell'?s mana cost\.?$/i.test(trim(a.text || '').replace(/’/g, "'")) || /^as long as [^,]+, you may pay (?:\{[^}]+\})+ to cast this spell\.?$/i.test(trim(a.text || '').replace(/’/g, "'"))); }   // (T326: "As long as you've discarded a card this turn, you may pay {B/R} to cast this spell", Asmoranomardicadaistinaculdacar; "If <condition>, you may pay {1}{G} rather than …", Baloth Cage Trap)
/** A Trap-like mana cost paid instead ("If …, you may pay {U} rather than pay this spell's mana cost"). */
function manaAlt(a) {
  const cost = trim(a.cost || '');
  if (a.name === 'free_condition' && /^(\{[^}]+\})+$/.test(cost) && !/^\{0\}$/.test(cost) && a.condition) return true;
  if (a.name === 'substitute_cost' && !(a.pay || []).length && /^(\{[^}]+\})+$/.test(cost) && !/^\{0\}$/.test(cost)) return true;
  if (otherManaAlt(a)) return true;   // T22
  return false;
}
function alternative(a, def) {
  if (!a) return { unread: '(none)' };
  const key = trim(a.text || '') + '|' + a.name + '|' + a.cost;
  if (a.rd && a.rd._k === key) return a.rd;
  const out = readAlt(a, def);
  hide(out, '_k', key);
  return hide(a, 'rd', out);
}
function freeCondRead(a) {
  const t = trim((a.condition && a.condition.text) || a.text || '');
  if (/\bcontrol a commander\b/i.test(t)) return true;
  if (substCondRead(t.replace(/,.*$/, ''))) return true;
  if (condRead(a.condition)) return true;
  return !!(a.condition && a.condition.text && !/^if\b/i.test(trim(a.condition.text)) && condRead({ text: 'If ' + trim(a.condition.text) }));   // T214: the data dropped "If" (Mogg Salvage): Game#castable asks the same words
}
function readAlt(a, def) {
  const t = trim(a.text || ''), lt = lc(t), name = a.name;
  // T326: a keyword's alternative cost with no cost and no words whose keyword the card's text never names (Decree of Savagery:
  // the data's "cleave" on a card with none): nothing to cast it by; no mode offers it (live/legal.js ALT_LISTED, Game#castable)
  if (name && /^[a-z]+$/.test(name) && !a.cost && !t && def && def.text && !new RegExp('\\b' + name + '\\b', 'i').test(def.text)) return { kind: 'not_on_card' };
  // T326 (Temur Charger: "Morph—Reveal a green card in your hand"): the data files the morph's own cost of parts as an alternative cost;
  // it is the keyword's (read/keyword.js faceUpKw parts; Game#faceUpOptions pays it), never a way to cast the card
  if (name === 'other' && !a.cost && lt && def && def.keywords) { let fk = null; try { fk = require('./keyword').faceUpKw(def); } catch (_) { fk = null; }
    if (fk && fk.parts && fk.parts.length && lc(def.text || '').replace(/\s*[—–-]\s*/g, '—').includes(fk.kind + '—' + lt.replace(/\.$/, ''))) return { kind: 'face_up_cost' }; }
  // e3 (Master of the Veil): the morph reminder "cast this card face down as a 2/2 creature for {3}" filed as an alternative cost: the
  // keyword's own way to cast it face down (Game#castable morph), not another
  if (name === 'other' && /^\{3\}$/.test(trim(a.cost || '')) && /^cast this card face down as a 2\/2 creature for \{3\}\.?$/.test(lt) && def && def.keywords && ['morph', 'megamorph', 'disguise'].some(k => def.keywords.has && def.keywords.has(k))) return { kind: 'face_up_cost' };
  // T326: "You may cast this creature from your graveyard by paying {B}{B} and sacrificing two creatures rather than paying its
  // mana cost." (Scourge of Nel Toth): castSelf's line (mode 'gyextra' with def.castSelfMana), never a cost from the hand
  if (a.zone_cast_from === 'graveyard' && /^you may cast this (?:card|creature) from your graveyard by paying /i.test(t)) { const cs = castSelf(def); if (cs && cs.instead) return { kind: 'cast_self', extra: true }; }
  // (T326 Glimpse the Cosmos: "As long as you control a Giant, you may cast this card from your graveyard by paying {U} rather than …":
  // the same, under castSelf's condition)
  if (/^as long as [^,]+, you may cast this card from your graveyard by paying /i.test(t)) { const cs = castSelf(def); if (cs && cs.instead && cs.cond) return { kind: 'cast_self', extra: true }; }
  // T214: "Rather than pay {2} for each previous time you've cast this spell from the command zone this game, pay 2 life that many
  // times." (Liesa, Shroud of Dusk): the commander tax paid in life (903.8; Game#spellCost via taxLife)
  { const tl = /^rather than pay \{2\} for each previous time you'?ve cast this spell from the command zone this game, pay (\d+) life that many times\.?$/i.exec(t.replace(/’/g, "'"));
    if (tl) return { kind: 'tax_life', n: +tl[1] }; }
  // c5c34c (Detective's Phoenix): "Bestow—{R}, Collect evidence 6." the mana (a.cost) and the evidence (Game#castable / Game#cast bestow)
  { const be = name === 'bestow' && /^(\{[^}]+\})+$/.test(trim(a.cost || '')) && /^bestow\s*[—–-]\s*(?:\{[^}]+\})+, collect evidence (\d+)\.?$/i.exec(String(a.text || '').replace(/\s*\([^)]*\)\s*$/, '').trim());
    if (be) return { kind: 'mode', mode: 'bestow', evidence: +be[1] }; }
  const sb = substOfAlt(a);
  if (sb && sb.unread) return { unread: sb.unread };
  if (sb) return { kind: 'subst', parts: sb.parts, cond: sb.cond, mana: sb.mana || '', evoke: !!sb.evoke };
  if (name === 'bestow') return /^(\{[^}]+\})+$/.test(trim(a.cost || '')) ? { kind: 'mode', mode: 'bestow' } : { unread: 'bestow cost: ' + (a.cost || t) };
  // T326 (Fierce Retribution): cleave's reminder line with a mana cost: Game#cast mode 'cleave' (cards.js cleaveDef)
  if (name === 'cleave' && /^(\{[^}]+\})+$/.test(trim(a.cost || '')) && (!t || /^(?:(?:you may cast this spell for its cleave cost\. )?if you do, )?remove the words in square brackets\.?$/i.test(t))) return { kind: 'mode', mode: 'cleave' };   // (c5c34c, Alchemist's Gambit: the data kept only "If you do, …")
  if (MODES.has(name)) {
    if (name === 'evoke' && !/\{/.test(String(a.cost || ''))) return { unread: 'evoke cost: ' + t };
    return { kind: 'mode', mode: name };
  }
  if (freeAlt(a)) return freeCondRead(a) ? { kind: 'free', cond: (a.condition && a.condition.text) || null } : { unread: 'free cast condition: ' + ((a.condition && a.condition.text) || t) };
  if (manaAlt(a)) return !a.condition || freeCondRead(a) ? { kind: 'alt_mana', cost: trim(a.cost), cond: (a.condition && a.condition.text) || null } : { unread: 'condition: ' + a.condition.text };
  // T57: the card's own "You may cast this card from your graveyard [if …]" line (castSelf: def.castSelfFrom, Game#castSelfOk)
  if (/^you may cast this card from exile\.?$/i.test(t)) { const cs = castSelf(def); if (cs && cs.zones && cs.zones.includes('exile') && !cs.extra) return { kind: 'cast_self' }; }   // T214 (Eternal Scourge)
  { const vk = /^you may cast this card from your graveyard using its (mutate|blitz|warp) ability\.?$/i.exec(t); if (vk) { const cs = castSelf(def); if (cs && cs.via === vk[1].toLowerCase()) return { kind: 'cast_self', via: cs.via }; } }   // T214 (Brokkos); T326 blitz (Tenacious Underdog)   // e2: warp (Timeline Culler)
  if (/^you may cast this creature from your graveyard if you pay \{1\} more\b/i.test(t)) { const cs = castSelf(def); if (cs && cs.more) return { kind: 'cast_self' }; }   // T326 batch 12 (Risen Executioner)
  if (/^you may cast this card from your graveyard\b/i.test(t)) { const cs = castSelf(def); if (cs && cs.zones && !cs.extra && !/\b(?:by|rather than|in addition)\b/i.test(t)) return { kind: 'cast_self' }; }
  // T108: "[Ability word —] You may cast this card from your graveyard by <costs> in addition to paying its other costs" (castSelf extra)
  if (/^(?:[a-z' ]+ [—-] )?you may cast this card from your graveyard by .+ in addition to paying its other costs\.?$/i.test(t)) { const cs = castSelf(def); if (cs && cs.extra) return { kind: 'cast_self', extra: true }; }
  if (/^you may cast this (?:card|creature) from your graveyard by paying (?:\{[wubrgc0-9]\})+(?:,? and .+?)? rather than paying its mana cost\.?$/i.test(t)) { const cs = castSelf(def); if (cs && cs.instead) return { kind: 'cast_self', extra: true }; }   // T326 (Scourge of Nel Toth)
  if (/^(?:if this card is in your opening hand(?:,? and you'?re not the starting player)?, )?you may begin the game with/i.test(t)) return { kind: 'opening' };   // (T326: Leyline of the Meek, the whole line)                 // a Leyline: Game#openingHandActions
  if (/^you may cast the [a-z]+ later from exile/i.test(t)) return { kind: 'keyword', kw: 'omen' };   // an adventure / omen card's reminder
  // T3: the data's other spellings of an Adventure card's reminder (715.3d: cast the Adventure, then the card from exile):
  // "You may cast <Adventure>, then later cast <card> from exile as its Adventure permanent", "Adventure: may cast <Adventure>
  // first, then this later from exile", "Adventure — may be cast from exile after <Adventure> is cast" (Game#castable 'back')
  if (def && def.layout === 'adventure' && /\badventure\b/i.test(t) && /\bfrom exile\b/i.test(t) && !/\{/.test(t)) return { kind: 'keyword', kw: 'omen' };
  { const k6 = def ? require('./keyword').k6AltKeyword(a, def) : null; if (k6) return { kind: 'keyword', kw: k6 }; }   // K6: retrace / fuse / replicate's own line
  // T214: a keyword's own reminder filed as an alternative cost: "Spree (Choose one or more additional costs.)" (Rustler Rampage:
  // the spree modes' costs are read/cost.js additional 'spree'), harmonize's reminder (Roamer's Routine: Game#castable 'harmonize')
  if (def && def.keywords && def.keywords.has && def.keywords.has('spree') && /^spree\b/i.test(t)) return { kind: 'keyword', kw: 'spree' };
  // T319: aftermath's reminder filed as an alternative cost on its half (Heaven // Earth: "Cast this spell only from your graveyard. Then
  // exile it.", 702.127a): the keyword's own (Game#castable 'back' from the graveyard, exiled as it leaves the stack)
  if (def && def.keywords && def.keywords.has && def.keywords.has('aftermath') && /^cast this spell only from your graveyard\. then exile it\.?$/i.test(t)) return { kind: 'keyword', kw: 'aftermath' };
  // T326 (Nomads' Assembly): rebound's reminder (702.88a) filed as an alternative cost with no cost: the keyword's own (Game rebound)
  if (def && def.keywords && def.keywords.has && def.keywords.has('rebound') && !a.cost && /^if you cast this spell from your hand, exile it as it resolves\. at the beginning of your next upkeep, you may cast this card from exile without paying its mana cost\.?$/i.test(t)) return { kind: 'keyword', kw: 'rebound' };
  if (def && def.keywords && def.keywords.has && def.keywords.has('harmonize') && def.harmonize && /^you may cast this card from your graveyard for its harmonize cost\. you may tap a creature you control to reduce that cost by \{x\}, where x is its power\. then exile this spell\.?$/i.test(t)) return { kind: 'keyword', kw: 'harmonize' };
  // c5c34c: "More Than Meets the Eye {cost}" (702.162a): the keyword's own line, cast converted by Game#castable mode 'mtmte'
  // c5: "Moonfolk offering (You may cast this spell any time you could cast an instant by sacrificing …)" (702.48; read/keyword.js offering)
  if (/^[a-z][a-z' -]*? offering\b/.test(lt) && def) { let q = null; try { q = require('./keyword').offeringOf(def); } catch (_) { q = null; } return q && lt.startsWith(q + ' offering') ? { kind: 'keyword', kw: 'offering' } : { unread: 'offering: ' + t }; }
  if (/^more than meets the eye\b/.test(lt) && def) { let r = null; try { r = require('./keyword').kw(def, 'more than meets the eye'); } catch (_) { r = null; } return r && r.cost ? { kind: 'keyword', kw: 'more than meets the eye' } : { unread: 'more than meets the eye: ' + t }; }
  const kw = KW_LINE.exec(lt);
  if (kw) { const k = kw[1].replace(/^jump-start$/, 'jumpstart'); return NOT_RUN.has(k) ? { unread: k + ': ' + t } : { kind: 'keyword', kw: k }; }
  // T214: "You may cast this spell as though it had flash if you pay {2} more to cast it." (Rout, Saproling Symbiosis): Game#flashOk
  // gives the permission, Game#spellCost adds the mana when it is cast at a time a sorcery could not be (601.2f)
  { const fm = /^you may cast this spell as though it had flash if you pay ((?:\{[^}]+\})+) more to cast it\.?$/i.exec(t.replace(/\s*\(.*\)\s*$/, ''));
    if (fm) return { kind: 'flash_more', mana: fm[1].toUpperCase() }; }
  if (/as though it had flash if you pay/i.test(t)) return { unread: 'flash for more: ' + t };
  return { unread: 'alternative cost: ' + (t || name) };
}
/** T214: the life paid for each previous cast from the command zone instead of {2} (Liesa), or null. */
function taxLife(def) {
  for (const a of (def && def.alternative) || []) { const rd = alternative(a, def); if (rd.kind === 'tax_life') return rd.n; }
  return null;
}
/** T214: the mana "You may cast this spell as though it had flash if you pay {N} more" adds, or null. */
/** e2 (Hurkyl's Final Meditation): "During turns other than yours, this spell costs {3} more to cast." — the card's own tax,
 *  { mana, notYours } (Game#spellCost adds it on another player's turn, 601.2f), or null. */
const SELF_MORE = /^during turns other than yours, this spell costs ((?:\{\d+\})+) more to cast\.?$/i;
function selfMore(def) {
  for (const r of (def && def.statics) || []) { const m = SELF_MORE.exec(trim(String((r.a || r).text || ''))); if (m) return { mana: m[1], notYours: true }; }
  for (const a of (def && def.abilities) || []) { const m = a && a.kind === 'static' && SELF_MORE.exec(trim(String(a.text || '').split('\n')[0])); if (m) return { mana: m[1], notYours: true }; }
  return null;
}
function flashMore(def) {
  for (const a of (def && def.alternative) || []) { const rd = alternative(a, def); if (rd.kind === 'flash_more') return rd.mana; }
  // T326 (Oakshade Stalker): the same line where the data keeps it as a static ability (read/grant_keyword.js self_flash flashMore)
  for (const a of (def && def.abilities) || []) { const m = a && a.kind === 'static' && /^you may cast this spell as though it had flash if you pay ((?:\{[^}]+\})+) more to cast it\.?$/i.exec(trim(String(a.text || '').split('\n')[0]).replace(/\s*\(.*\)\s*$/, '')); if (m) return m[1].toUpperCase(); }
  return null;
}
/** The card's cost paid instead of its mana cost that is not mana, or null. Both seats read this. */
function subst(def) {
  if (!def) return null;
  if (def._subst !== undefined) return def._subst;
  let out = null;
  for (const a of def.alternative || []) { const rd = alternative(a, def); if (rd.kind === 'subst') { out = { parts: rd.parts, cond: rd.cond, text: substOfAlt(a).text, mana: rd.mana || '', evoke: rd.evoke, alt: a }; break; } }
  hide(def, '_subst', out);
  return out;
}

// ── cost_reduction / cost_increase ─────────────────────────────────────────────────────────────────────────────────
const SPELL_TYPES = ['creature', 'artifact', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'land', 'battle'];
/** "Creature spells of the chosen type cost {2} less to cast." → a filter for the spells it covers. */
function scopeFromText(text) {
  const m = /^(.*?)\bspells?\b(.*?)\bcosts? \{?\d+\}? less/i.exec(String(text || ''));
  if (!m) return null;
  const types = [], sub = [], rest = [];
  (m[1] + ' ' + m[2]).replace(/\byou cast\b/gi, ' ').split(/\s+/).filter(Boolean).forEach((w, i) => {
    const l = w.toLowerCase().replace(/[^a-z'-]/g, '');
    if (!l) return;
    if (SPELL_TYPES.includes(l)) types.push(l);
    else if (i > 0 && /^[A-Z]/.test(w) || (i === 0 && /^[A-Z]/.test(w) && !/^(the|each|all|every|spells?|noncreature|nonland|historic|legendary)$/i.test(l) && !SPELL_TYPES.includes(l))) sub.push(l);
    else rest.push(l);
  });
  const filter = {};
  if (types.length) filter.types = types;
  if (sub.length) filter.sub = sub;
  if (rest.join(' ').trim()) filter.text = rest.join(' ');
  return { filter };
}
/** A reduction that names coloured mana ("costs {1}{U} less", mana "{U}"): { generic, pips }, else null. */
function cutSymbols(e, at) {
  const m = /[WUBRGC]/i.test(String(e.mana || '').replace(/[{}\d\s]/g, '')) ? e.mana : (/\bcosts? ((?:\{[^}]+\})+) less\b/i.exec((e.text || '') + ' ' + (at || '')) || [])[1];
  if (!m) return null;
  const syms = (String(m).match(/\{([^}]+)\}/g) || []).map(x => x.slice(1, -1).toUpperCase());
  const pips = syms.filter(x => /^[WUBRGC]$/.test(x));
  if (!pips.length) return null;
  // "costs {U} (or {1}) less" (Eluge): each such symbol takes {1} off when the spell has no pip of that colour left
  const orOne = /\bcosts? \{[wubrg]\} \(or \{1\}\) less\b/i.test((e.text || '') + ' ' + (at || ''));
  return Object.assign({ generic: syms.filter(x => /^\d+$/.test(x)).reduce((k, x) => k + +x, 0), pips }, orOne ? { orOne: true } : {});
}
/**
 * "… costs {G} less to cast for each green creature you control" (Khalni Hydra, Demilich, Eluge): the amount the coloured
 * symbols are taken off for (Game#spellCost cutEach): the words when read/amount.js reads them, else the data's count (its
 * qualifier text filter.js reads: Eluge's "land you control with a flood counter on it"); null: unread
 */
function cutEachOf(e, words) {
  const w = /\bless to cast (for each [a-z0-9 ,'/+-]+?)\.?$/i.exec(trim(words));
  const rd = w && require('./amount').read({ kind: 'variable', formula: lc(w[1]) });
  if (rd && rd.what && rd.what !== 'special' && !rd.unread) return { kind: 'variable', formula: lc(w[1]) };
  if (w && e.n && e.n.kind === 'count' && e.n.of) return e.n;
  return null;
}
/** "<Kind> abilities you activate cost {N} less to activate" (read/activated.js othersCuts). */
const EQUIP_ALT = t => String(t).replace(/^equip costs you pay cost (\{\d+\}) less\.?$/i, 'equip abilities you activate cost $1 less to activate.');
const EQUIP_TARGET = /^equip abilities you activate that target (.+?) cost \{(\d+)\} less to activate\.?$/i;
const ABILITY_KIND = /^(equip|cycling|boast|exhaust|ninjutsu) abilities you activate cost \{(\d+)\} less to activate\.?$/i;
const KARI_ZEV = /^you may cast a spell with mana value (\d+) or less from your hand without paying its mana cost\.?$/i;
// ── costs that follow what a spell targets ──────────────────────────────────────────────────────────────────────────
// "Spells your opponents cast that target this creature cost {2} more / an additional 3 life to cast" (Charix, Terror of the
// Peaks, Esior, Kopala), "Spells you cast that target a creature cost {2} less" (Killian), "Aura spells you cast that target
// enchanted creature cost {3} less" (Strong Back), "This spell costs {2} less to cast if it targets a legendary creature"
// (Price of Fame): rd.scope 'target' / rd.targetIf { aim }. Game#spellCost: a cut holds while such a permanent is there and
// the spell must then target one; a tax is not charged and the spell may not target one, unless its controller pays it
// (the same choice as targetIf's full cost, 601.2f: pilot.wantsOptional 'full_cost', the person asked in driver castIntent).
//   aim  { self } | { host: 'enchanted' } | { types, subs, legendary, commander, ctl: 'you' | null }
const AIM_TYPES = ['creature', 'artifact', 'enchantment', 'planeswalker', 'land', 'permanent', 'battle'];
let SUBS = null;
const subOk = w => { SUBS = SUBS || new Set(require('../subtypes.json').map(x => String(x).toLowerCase())); return SUBS.has(w) || SUBS.has(w.replace(/s$/, '')); };
function aimOf(words, def) {
  const w = lc(trim(words)).replace(/\.$/, ''), nm = lc((def && def.name) || '');
  if (/^this (?:creature|permanent|artifact|enchantment|planeswalker)$/.test(w) || w === '~' || (nm && (w === nm || w === nm.split(',')[0]))) return { self: true };
  if (w === 'enchanted creature') return { host: 'enchanted' };
  if (w === 'enchanted player') return { host: 'enchanted_player', player: true };   // c5c34c (Infectious Curse): the player its source enchants (aimFitsPlayer)
  // T57: qualifiers on the aim ("a tapped permanent", "an attacking or tapped creature", "a blue permanent you don't control",
  // "a creature with flying", "a creature you control with a +1/+1 counter on it", "a permanent with mana value 1",
  // "an attacking nontoken creature", "a Mount or Vehicle you control"): each kind of word is any-of, the kinds all hold.
  // T326: "if it targets a creature card with mana value 3 or less" (Revoke Demise, No One Left Behind): a card in the caster's
  // graveyard (the spells' own target is "target creature card from your graveyard"; Game#spellCost looks there)
  { const cm = /^an? (creature|artifact|enchantment|planeswalker|land|battle) card(?: with mana value (\d+)(?: or (less|greater))?)?$/.exec(w);
    if (cm) return { types: [cm[1]], subs: [], legendary: null, commander: false, ctl: null, card: true, mv: cm[2] ? { n: +cm[2], cmp: cm[3] || 'eq' } : undefined }; }
  const hu = / that was dealt damage this turn$/.test(w);   // T312: "a creature that was dealt damage this turn" (Bitter Downfall)
  // T326: "a creature whose controller has eight or more cards in their graveyard" (Lullmage's Domination): its controller's graveyard
  const cg = / whose controller has (\w+) or more cards in their graveyard$/.exec(w), cgN = cg ? (/^\d+$/.test(cg[1]) ? +cg[1] : NUMW[cg[1]]) : null;
  if (cg && !cgN) return null;
  const w0 = cg ? w.slice(0, cg.index) : w;
  const m = /^(?:a|an|one or more) (.+?)( you control| you don't control| an opponent controls)?((?: with (?:flying|a \+1\/\+1 counter on it|mana value \d+(?: or (?:less|greater))?))*)$/.exec(hu ? w0.replace(/ that was dealt damage this turn$/, '') : w0);
  if (!m) return null;
  const out = { types: [], subs: [], legendary: null, commander: false, ctl: m[2] === ' you control' ? 'you' : m[2] ? 'opp' : null };
  if (hu) out.hurt = true;
  if (cgN) out.ctlGy = cgN;
  const CW = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
  for (const x of m[1].split(/\s+/)) {
    if (x === 'or' || x === 'and/or') continue;
    if (x === 'legendary') out.legendary = true;
    else if (/^commanders?$/.test(x)) out.commander = true;
    else if (/^(?:tapped|untapped|attacking|blocking)$/.test(x)) (out.states = out.states || []).push(x);
    else if (x === 'token' || x === 'tokens') out.token = true;
    else if (x === 'nontoken') out.token = false;
    else if (CW[x]) (out.colors = out.colors || []).push(CW[x]);
    else if (AIM_TYPES.includes(x.replace(/s$/, ''))) { if (x.replace(/s$/, '') !== 'permanent') out.types.push(x.replace(/s$/, '')); }
    else if (subOk(x)) out.subs.push(x.replace(/s$/, ''));
    else return null;
  }
  { const ws = m[1].split(/\s+/), kind = x => (AIM_TYPES.includes(x.replace(/s$/, '')) ? 't' : /^(?:tapped|untapped|attacking|blocking)$/.test(x) ? 's' : CW[x] ? 'c' : 'o');
    for (let i = 0; i < ws.length; i++) if (ws[i] === 'or' && (i === 0 || i === ws.length - 1 || kind(ws[i - 1]) !== kind(ws[i + 1]))) return null; }   // ("a creature or Vehicle": an or across kinds is not read)
  for (const q of (m[3] || '').split(' with ').filter(Boolean)) {
    if (q === 'flying') out.kw = 'flying';
    else if (/^a \+1\/\+1 counter on it$/.test(q)) out.p1 = true;
    else { const v = /^mana value (\d+)(?: or (less|greater))?$/.exec(q); out.mv = { n: +v[1], cmp: v[2] || 'eq' }; }
  }
  return out;
}
/** Does permanent `o` (seat h) answer to the aim of a static on `src` (controlled by seat s)? */
function aimFits(aim, o, h, src, s) {
  if (aim && aim.card) { if (!o || o.zone !== 'graveyard' || !aim.types.every(t => o.def.types.has(t))) return false; const v = o.def.mv || 0; return !aim.mv || (aim.mv.cmp === 'eq' ? v === aim.mv.n : aim.mv.cmp === 'less' ? v <= aim.mv.n : v >= aim.mv.n); }   // T326: a card in a graveyard
  if (!aim || !o || o.zone !== 'battlefield') return false;
  if (aim.self) return o === src;
  if (aim.player) return false;   // (a player aim: aimFitsPlayer)
  if (aim.host === 'enchanted') return !!src && src.attachedTo === o;
  const home = o.home || h;
  if (aim.ctl === 'you' && home !== s) return false;
  if (aim.commander && !o.isCommander) return false;
  if (aim.legendary && !o.def.isLegendary) return false;
  if (aim.types.length && !aim.types.some(t => (t === 'creature' ? home.isCreature(o) : o.def.types.has(t)))) return false;
  if (aim.subs.length && !aim.subs.some(x => (o.def.subLc || []).includes(x) || !!o.def.changeling)) return false;
  if (aim.ctl === 'opp' && home === s) return false;
  if (aim.states && !aim.states.some(st => (st === 'tapped' ? !!o.tapped : st === 'untapped' ? !o.tapped : st === 'attacking' ? !!o.attacking : (!!o.blocking && !!h.table && !!h.table.active && o.blocking === h.table.active.turnKey && !!h.table.active.combat)))) return false;
  if (aim.token != null && !!o.isToken !== aim.token) return false;
  if (aim.colors) { const cs = (home.chars ? home.chars(o).colors : null) || o.def.colors || []; if (!aim.colors.some(c => cs.includes(c))) return false; }
  if (aim.kw && !(home.hasKw ? home.hasKw(o, aim.kw) : false)) return false;
  if (aim.p1 && !((o.counters && o.counters['+1/+1']) > 0)) return false;
  if (aim.hurt && o.hurtKey !== (home.dmgKey ? home.dmgKey() : home.turnKey)) return false;
  if (aim.ctlGy && !((home.you && home.you.graveyard ? home.you.graveyard.length : 0) >= aim.ctlGy)) return false;   // T326 (Lullmage's Domination)
  if (aim.mv) { const v = o.def.mv || 0; if (aim.mv.cmp === 'eq' ? v !== aim.mv.n : aim.mv.cmp === 'less' ? v > aim.mv.n : v < aim.mv.n) return false; }
  return true;
}
/** c5c34c: does player seat `p` answer to a player aim of a static on `src` (Infectious Curse: "enchanted player")? */
// c5c34c (Acolyte of Bahamut): 'Commander creatures you own have "The first Dragon spell you cast each turn costs {2} less to cast."':
// each such commander gives its controller the cut on the first spell of that subtype each turn (Game#spellCost cmdrFirst)
function cmdrFirstOf(at) { const m = /^commander creatures you own have "the first ([a-z]+) spell you cast each turn costs \{(\d+)\} less to cast\.?"\.?$/.exec(lc(trim(at || '')).replace(/[“”]/g, '"')); return m && SUBS_OK(m[1]) ? { scope: 'cmdr_first', sub: m[1], n: +m[2] } : null; }
const SUBS_OK = w => require('../subtypes.json').some(x => String(x).toLowerCase() === w);
function aimFitsPlayer(aim, p, src) { return !!(aim && aim.player && aim.host === 'enchanted_player' && src && src.zone === 'battlefield' && p && src.enchantsPlayer === p); }
/** Does the spell aim at permanents at all ("target creature", "target artifact or enchantment"), not only players or spells? */
function aimsAtPermanents(def) {
  if (!def) return false;
  if (Object.prototype.hasOwnProperty.call(def, '_aimsPerm')) return def._aimsPerm;
  const t = lc(def.text || '').replace(/\([^)]*\)/g, '');
  return hide(def, '_aimsPerm', /\btarget (?!player|opponent|spell|card|activated|triggered|ability)/.test(t) || !!def.isAura);
}
const TARGET_TAX = /^spells your opponents cast that target (.+?) cost (?:\{(\d+)\} more|an additional (\d+) life) to cast\.?$/i;
const ABILITY_TAX = /^abilities your opponents activate that target (.+?) cost \{(\d+)\} more to activate\.?$/i;
// c5c34c (Accursed Witch): "Spells your opponents cast that target this creature cost {1} less to cast." (rd.who 'opp', rd.cut)
const TARGET_OPP_CUT = /^spells your opponents cast that target (.+?) cost \{(\d+)\} less to cast\.?$/i;
const TARGET_CUT = /^(?:([a-z]+) )?spells you cast that target (.+?) cost \{(\d+)\} less to cast\.?$/i;

function read(e, a, def) {
  if (!e) return { unread: '(none)' };
  const at = (a && a.text) || '', key = String(e.text || '') + '|' + at.length + '|' + ((a && a.kind) || '');
  if (e.rd && e.rd._k === key) return e.rd;
  const out = e.op === 'cost_increase' ? readIncrease(e, a || {}, def) : readReduction(e, a || {}, def);
  hide(out, '_k', key);
  e.rd = out;
  return out;
}
/** The play_from_zone / copy_spell effect beside a "without paying its mana cost" cost_reduction (same list, or the list of
 *  an "if you do" branch it sits in) that is read as free; null when the cut sits under any other condition. */
function freeSibling(e, a) {
  const free = x => x && (x.op === 'play_from_zone' || x.op === 'copy_spell') && x.rd && x.rd.free === true && !x.rd.unread;
  const find = (list, cond) => {
    for (const x of list || []) {
      if (x === e) return { list, cond };
      if (x && x.op === 'branch') { const r = find(x.sub, x.condition); if (r) return r; }
      if (x && free(x) && [].concat(x.sub || []).includes(e)) return { list: [x], cond: null };   // T326 (Narset, Enlightened Master): the free cast's own sub
    }
    return null;
  };
  const at = find(a.effects, null);
  if (!at) return null;
  if (at.cond && !/^if you do$/i.test(String(at.cond.text || '').trim())) return null;
  return (at.list.find(free) || (at.cond ? (a.effects || []).find(free) : null)) || null;
}
// T32: the Defilers (Defiler of Faith / Dreams / Flesh / Instinct / Vigor; 601.2f-h): "As an additional cost to cast <colour>
// permanent spells, you may pay 2 life. Those spells cost {C} less to cast if you paid life this way. This effect reduces only
// the amount of <colour> mana you pay." Game#defilerOffers; the AI's choice in Game#_castable, the person's in the live driver.
const DEFILER = /^as an additional cost to cast (white|blue|black|red|green) permanent spells, you may pay (\d+) life\. those spells cost \{([WUBRG])\} less to cast if you paid life this way\. this effect reduces only the amount of \1 mana you pay\.?$/i;
const COLOUR_OF = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
function defilerOf(at) { const m = DEFILER.exec(trim(at).replace(/\s+/g, ' ')); return m && COLOUR_OF[lc(m[1])] === m[3].toUpperCase() ? { scope: 'defiler', colour: m[3].toUpperCase(), life: +m[2] } : null; }
// T107: the same cut with the spells it applies to in other words and an amount worked out as it resolves: "Historic spells you
// cast this turn cost {2} less to cast" (Ballad of the Black Flag, chapter IV), "Spells you cast this turn that are black and/or
// red cost {X} less to cast, where X is the amount of life you lost this turn" (Rowan, Scion of War), "The next instant or
// sorcery spell you cast this turn costs {X} less to cast, where X is the number of Wizards you control as this ability
// resolves" (Kaza), "The next spell you cast this turn costs {1} less to cast for each counter removed this way" (Mutated
// Cultist), "spells you cast from exile this turn cost {X} less ..." (Commander Liara Portyr). The kind is a spell-word filter
// (read/trigger_cast_spell.js readSpellWords); {X} / "for each" is the effect's own amount (read/amount.js), counted once as
// the effect resolves (OPS.cost_reduction, Game#turnCuts). Words either half cannot read are a gap ({ unread }).
const TURN_CUT = /^(?:(the next (?:(.+?) )?spell you cast this turn costs)|(?:(.+?) )?spells you cast (from exile )?this turn (?:that are (.+?) )?cost) \{(\d+|X)\} less to cast(?:,? (where x is .+|for each .+))?\.?$/i;
function turnCutWords(e, text) {
  const s = trim(text).replace(/\s+/g, ' ').replace(/^(?:whenever|when) [^,]+, (?=(?:the next|[a-z -]*spells you cast))/i, '').replace(/^(?:[ivx]+(?:, [ivx]+)*) [—–-] /i, '');
  // T259: "The next red or green creature spell you cast this turn can be cast without paying its mana cost" (World War Hulk,
  // chapter I): the same "next spell" record, free (Game#spellCost: no mana cost paid, 118.9; not with another alternative cost)
  { const fm = /^the next (?:(.+?) )?spell you cast this turn (?:can|may) be cast without paying its mana cost\.?$/i.exec(s);
    if (fm) { const words = lc(fm[1] || '').trim(); const out = { scope: 'turn', next: true, kind: null, n: 0, free: true, fromExile: false };
      if (words) { const f = require('./trigger_cast_spell').readSpellWords(words); if (!f || f.unread) return { unread: 'turn cost cut spells: ' + words }; out.spellWords = words; }
      return out; } }
  // T326 batch 13: "Until end of turn, you may cast spells from your hand without paying their mana costs." (Chandra, Flame's
  // Catalyst −8): a turn-long Omniscience, every spell from the hand free this turn (turnCuts free, fromHand; Game#spellCost)
  // T326 batch 13 (Marshland Bloodcaster): "Rather than pay the mana cost of the next spell you cast this turn, you may pay life
  // equal to that spell's mana value.": the next spell's mana cost becomes that much life (turnCuts free + lifeMv; Game#spellCost)
  if (/^rather than pay the mana cost of the next spell you cast this turn, you may pay life equal to that spell's mana value\.?$/i.test(s)) return { scope: 'turn', next: true, kind: null, n: 0, free: true, lifeMv: true, fromExile: false };
  if (/^until end of turn, you may cast spells from your hand without paying their mana costs\.?$/i.test(s)) return { scope: 'turn', next: false, kind: null, n: 0, free: true, fromExile: false, fromHand: true };
  // T326 (Cheering Fanatic): "Whenever this creature attacks, choose a card name. Spells with the chosen name cost {1} less to cast
  // this turn.": every player's spells of that name (no "you cast"); the name is the choose step's (ctx.chosenName; effects.js)
  { const cn = /^(?:(?:whenever|when) [^,]+, )?choose a card name\. spells with the chosen name cost \{(\d+)\} less to cast this turn\.?$/i.exec(s);
    if (cn) return { scope: 'turn', next: false, kind: null, n: +cn[1], fromExile: false, chosenName: true, everyone: true }; }
  const m = TURN_CUT.exec(s); if (!m) return null;
  const words = lc([m[2] || m[3] || '', m[5] || ''].join(' ').trim()).replace(/\band\/or\b/g, 'or').replace(/^instant and sorcery$/, 'instant or sorcery');
  const out = { scope: 'turn', next: !!m[1], kind: null, n: null, fromExile: !!m[4] };
  // e3 (Goblin Maskmaker): "face-down spells you cast this turn cost {1} less": only a spell cast face down (Game#castable 'facedown'; turnCuts faceDown)
  if (words === 'face-down' && !m[1] && !m[4] && m[6] !== 'X' && !m[7]) return Object.assign(out, { n: +m[6], faceDown: true });
  if (words) { const f = require('./trigger_cast_spell').readSpellWords(words); if (!f || f.unread) return { unread: 'turn cost cut spells: ' + words }; out.spellWords = words; }
  if (m[6] !== 'X' && !m[7]) { out.n = +m[6]; return out; }
  if (m[6] !== 'X' && +m[6] !== 1) return { unread: 'turn cost cut amount: ' + s.slice(0, 120) };
  const r = e && e.n && typeof e.n === 'object' ? require('./amount').read(e.n) : null;
  if (!r || r.unread || r.what === 'special' || r.what === 'fixed') return { unread: 'turn cost cut amount: ' + ((r && r.unread) || m[7] || s).slice(0, 120) };
  out.amount = true; return out;
}
function readReduction(e, a, def) {
  const text = String(e.text || ''), at = String(a.text || ''), both = text + ' ' + at;
  if (a.kind === 'static') { const cf = cmdrFirstOf(at); if (cf) return cf; }
  // e3e415 (Advancing the Spirit): "You may pay {0} rather than pay the power-up cost of the first power-up ability you activate
  // during each of your turns" (read/activated.js othersCuts free; Game#activatable cost)
  if (/^you may pay \{0\} rather than pay the power-up cost of the first power-up ability you activate during each of your turns\.?$/i.test(trim(at))) return { scope: 'ability', by: 'activated', kind: 'power-up', free: true };
  if (a.kind === 'static') { const df = defilerOf(at); if (df) return df; }
  // c5c34c (Patron of the Akki): "Goblin offering" filed as a cost_reduction holding the reminder: the keyword's (read/keyword.js offering;
  // live/legal.js altInfo 'offering')
  if (a.kind === 'static' && def && /^([a-z][a-z' -]*?) offering$/i.test(trim(at)) && /^you may cast this spell any time you could cast an instant by sacrificing an? [a-z' -]+ and paying the difference in mana costs between this and the sacrificed [a-z' -]+\.?$/i.test(trim(text))) {
    let q = null; try { q = require('./keyword').offeringOf(def); } catch (_) { q = null; }
    if (q && lc(trim(at)) === q + ' offering') return { scope: 'by', by: 'offering' }; }
  // trip3 (Heart of Kiran): "You may remove a loyalty counter from a planeswalker you control rather than pay ~'s crew cost.": its crew
  // cost paid another way (Game#crew opts.loyaltyFrom; pilot.js crew takes it when its creatures cannot crew)
  if (a.kind === 'static' && def && /^(?:you may )?remove a loyalty counter from a planeswalker you control rather than pay (?:the|its|[^.]+?'s) crew cost\.?$/i.test(trim(at)) && /\bcrew \d/i.test(String(def.text || ''))) return { scope: 'by', by: 'crew_loyalty' };
  // T326 (Fugitive Codebreaker): "Disguise {5}{R}. This cost is reduced by {1} for each instant and sorcery card in your graveyard."
  // (the keyword's line): the turn-face-up cost, generic mana off for each such card (Game#faceUpCost, 702.168)
  { const fu = a.kind === 'static' && /^(?:disguise|morph|megamorph) (?:\{[^}]+\})+\. this cost is reduced by \{(\d+)\} for each (instant and sorcery|instant or sorcery|creature|land|artifact|enchantment) cards? in your graveyard\.?$/i.exec(trim(at.replace(/\s*\([^)]*\)/g, '')));
    if (fu) return { scope: 'by', by: 'face_up', n: +fu[1], gyTypes: /instant/i.test(fu[2]) ? ['instant', 'sorcery'] : [lc(fu[2])] }; }
  // T200: "Unlock costs you pay cost {1} less." (Inquisitive Glimmer): a cut on unlocking a Room's door (709.5), not on a spell.
  // Game#unlockOptions takes it off the locked door's generic mana.
  { const ul = a.kind === 'static' && /^unlock costs you pay cost \{(\d+)\} less\.?$/i.exec(trim(text)); if (ul) return { scope: 'unlock', generic: +ul[1] }; }
  // T326 batch E (Catalyst Stone): "Flashback costs you pay cost {2} less.": generic mana off your spells cast by flashback only
  // (601.2f; Game#spellCost mode 'flashback'), not a cut on every spell
  // c5c34c (Warbringer): "Dash costs you pay cost {2} less (as long as this creature is on the battlefield).": the same, cast by dash
  { const fb = a.kind === 'static' && /^(flashback|dash) costs you pay cost \{(\d+)\} less(?: \(as long as this creature is on the battlefield\))?\.?$/i.exec(trim(/^dash costs you pay$/i.test(trim(text)) ? a.text : text)); if (fb) return { scope: 'kwcost', kw: fb[1].toLowerCase(), who: 'you', n: +fb[2] }; }   // (the data cut the line short: Warbringer's ability text)
  if (a.kind === 'static' && /^you may pay \{0\} rather than pay the echo cost for permanents you control\.?$/i.test(trim(a.text || text))) return { scope: 'kwcost', kw: 'echo', who: 'you', zero: true };   // e3 (Thick-Skinned Goblin): cards.js payOrSacrifice
  // T178: "If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost" beside a turn-long
  // top-of-library permission (Gwenom): that permission's (read/play_from_zone.js top_turn rd.life)
  if (/^pay life equal to its mana value rather than pay its mana cost\.?$/i.test(trim(text)) && a.kind !== 'static') { const pz = []; const walk = l => { for (const x of l || []) { if (!x) continue; if (x.op === 'play_from_zone') pz.push(x); if (x.sub) walk(x.sub); } }; walk(a.effects); if (pz.some(x => { const r = require('./play_from_zone').read(x, a, def); return r && r.form === 'top_turn' && r.life; })) return { scope: 'by', by: 'play_from_zone', life: true }; }
  if (KARI_ZEV.test(text.trim())) return { scope: 'by', by: 'play_from_zone', mv: +KARI_ZEV.exec(text.trim())[1] };
  // T30: "If you cast a spell this way, you may spend mana as though it were mana of any color to cast it" split from the
  // play_from_zone effect of the same ability (Brainstealer Dragon): that effect's permission carries it (rd.anyMana).
  // T33: the same rider in a spell's own ability (Outrageous Robbery, Opposition Agent: "and you may spend …") and as "mana of
  // any type can be spent to cast those spells" (Rakdos, the Muscle): only with a play_from_zone of the ability that reads it.
  if (/^(?:and )?(?:you may spend mana as though it were mana of any (?:colou?r|type) to cast (?:it|that spell|them|those spells)|mana of any type can be spent to cast (?:it|that spell|them|those spells))\.?$/i.test(trim(text))) {
    const pz = []; const walk = l => { for (const x of l || []) { if (!x) continue; if (x.op === 'play_from_zone') pz.push(x); if (x.sub) walk(x.sub); } }; walk(a.effects);
    if (pz.some(x => x.rd && x.rd.anyMana && !x.rd.unread)) return { scope: 'by', by: 'play_from_zone', anyMana: true };
  }
  // "You may spend mana as though it were mana of any color to cast planeswalker spells" (Oath of Nissa): not a cut, a rule of
  // what may pay (read/spend_any.js; Game#spendAnyFor)
  if (a.kind === 'static') { const sp = require('./spend_any').read(text || at); if (sp && !sp.unread) return { scope: 'by', by: 'spend_any', spend: sp }; }
  // a triggered / activated ability or a chapter that cuts spells for the rest of the turn: "the next spell you cast this turn
  // costs {1} less to cast" (Hardened Berserker), "the next instant or sorcery spell …", "Artifact spells you cast this turn
  // cost {1} less to cast" (Armor Wars II): OPS.cost_reduction records it (Game#turnCuts), Game#spellCost applies it
  if (a.kind !== 'static') {
    const tm = /^(the next (?:(noncreature|creature|artifact|instant or sorcery|instant|sorcery) )?spell you cast this turn costs|(artifact|creature|noncreature|instant and sorcery) spells you cast this turn cost) \{(\d+)\} less to cast\.?$/i.exec(trim(text || at).replace(/\s+/g, ' ').replace(/^(?:[ivx]+(?:, [ivx]+)*) [—–-] /i, ''));   // (a chapter's "II — ")
    if (tm) return { scope: 'turn', next: !!/^the next/i.test(tm[1]), kind: lc(tm[2] || tm[3] || '').replace(' and ', ' or ') || null, n: +tm[4] };
    // trip3 (Don & Raph, Hard Science): "the next noncreature spell you cast this turn has affinity for artifacts": {1} less for each
    // artifact its controller controls as it is cast (702.41a; Game#spellCost tc.affinity, counted then)
    { const af = /^the next (?:(noncreature|creature|artifact|instant or sorcery|instant|sorcery) )?spell you cast this turn has affinity for artifacts\.?$/i.exec(trim(text || at).replace(/\s+/g, ' '));
      if (af && (a.kind === 'triggered' || a.kind === 'activated')) return { scope: 'turn', next: true, kind: af[1] ? lc(af[1]) : null, n: 0, affinity: 'artifact' }; }
    const tw = turnCutWords(e, text || at) || (text && /^can be cast without paying its mana cost\.?$/i.test(trim(text)) ? turnCutWords(e, at) : null);
    // T326: the data's condition only restates the cut's own "the next <kind> spell you cast this turn" (Invasion of the Giants III)
    if (tw && !tw.unread && tw.next && e && e.condition && /^the next (?:[a-z ,/-]+ )?spell you cast this turn$/i.test(trim(e.condition.text || '')) && lc(text || at).includes(lc(trim(e.condition.text)))) tw.condRead = true;
    if (tw) return tw;   // (T259: the data's fragment of the sentence)
  }
  // "… you may play / cast it without paying its mana cost" split from the play_from_zone (or cast-copy) effect of the same
  // ability that reads the whole sentence as free (Geode Golem, Isochron Scepter, Dauthi Voidwalker): that part casts it free.
  // T326 (Reenact the Crime): an instant's or sorcery's own spell ability, filed as a static, the same
  const spellAb = a.kind === 'static' && def && def.types && typeof def.types.has === 'function' && (def.types.has('instant') || def.types.has('sorcery'));
  if ((a.kind !== 'static' || spellAb) && /\bwithout paying (?:its|their) mana costs?\b/i.test(text) && freeSibling(e, a)) return { scope: 'by', by: 'play_from_zone' };
  // T248: "Spells you cast this way cost {2} less to cast." beside the play_from_zone permission of the same ability that reads it
  // as its rider (Urianger Augurelt: rd.costLess)
  if (/^spells you cast this way cost \{\d+\} less to cast\.?$/i.test(trim(text))) {
    const pz = []; const walk = l => { for (const x of l || []) { if (!x) continue; if (x.op === 'play_from_zone') pz.push(x); if (x.sub) walk(x.sub); } }; walk(a.effects);
    if (pz.some(x => x.rd && x.rd.costLess && !x.rd.unread)) return { scope: 'by', by: 'play_from_zone' };
  }
  // b32 (Glava, Five-Advents Mage): "you may have the value of X become 5. Do this only once each turn." after a cast (or activation)
  // trigger on a spell with {X}: that spell's X, once each turn (effects.js cost_reduction 'x_becomes')
  { const xb = /^you may have the value of x become (\d+)\.(?: do this only once each turn\.?)?$/i.exec(trim(text)); if (xb) return { scope: 'by', by: 'x_becomes', n: +xb[1], once: /only once each turn/i.test(text) }; }
  // e2 (Ethereal Valkyrie): "… exile a card from your hand face down. It becomes foretold. Its foretell cost is its mana cost reduced by
  // {2}.": the card the exile step put face down becomes foretold, castable on a later turn for that (effects.js cost_reduction
  // 'foretold_cut': obj.foretold, obj.foretoldCut; Game#spellCost)
  { const fm = /^its foretell cost is its mana cost reduced by \{(\d+)\}\.?$/i.exec(trim(text));
    if (fm && a && (a.effects || []).some(x => x && x.op === 'exile' && /\bexile a card from your hand face down\. it becomes foretold\b/i.test(String(x.text || '')))) return { scope: 'by', by: 'foretold_cut', n: +fm[1] }; }
  // trip3 (Aisha of Sparks and Smoke): "without paying its mana cost" split off a cast-now from the hand (read/play_from_zone.js, free)
  if (/^without paying its mana cost\.?$/i.test(trim(text)) && a && a.kind === 'triggered') {
    const pz = (a.effects || []).filter(x => x && x.op === 'play_from_zone');
    if (pz.length === 1 && (z => z && !z.unread && z.form === 'cast_now' && z.free)(require('./play_from_zone').read(pz[0], a, def))) return { scope: 'by', by: 'play_from_zone' };
  }
  // T326: "That spell has undaunted." beside the play_from_zone permission of the same ability that reads it (Durnan: rd.undaunted)
  if (/^that spell has undaunted\.?$/i.test(trim(text))) {
    const pz = []; const walk = l => { for (const x of l || []) { if (!x) continue; if (x.op === 'play_from_zone') pz.push(x); if (x.sub) walk(x.sub); } }; walk(a.effects);
    if (pz.some(x => x.rd && x.rd.undaunted && !x.rd.unread)) return { scope: 'by', by: 'play_from_zone' };
  }
  // T326 batch 13 (Saheeli, Filigree Master −4): "You get an emblem with "Artifact spells you cast cost {1} less to cast."": the
  // emblem's static (Game#addEmblem statics), read as one
  if ((a.kind === 'activated' || a.kind === 'loyalty') && text && /you get an emblem with "/i.test(at) && lc(at).includes(lc(trim(text)).replace(/\.$/, ''))) { const r = readReduction(e, { kind: 'static', text, effects: [e] }, def); if (r && !r.unread) return r; }
  // e2 (Heirloom Epic): "For each mana in this ability's activation cost, you may tap an untapped creature you control rather than pay
  // that mana.": read/activated.js rd.convokeAct (Game#planActivation taps creatures for the generic part)
  if (a.kind === 'activated' && /^for each mana in this ability'?s activation cost, you may tap an untapped creature you control rather than pay that mana\.?$/i.test(text.trim())) return { scope: 'ability', by: 'activated' };
  // T326 (Uvilda): "It costs {N} less to cast this way." inside a granted "When the last … counter is removed …" (read/grant_ability.js exile_tick_cast)
  if (/^it costs \{\d+\} less to cast this way\.?$/i.test(trim(text)) && (a.effects || []).some(x => x && x.op === 'grant_ability' && (x.sub || []).includes(e) && require('./grant_ability').TICK_CAST.test(lc(x.text).replace(/^"|"$/g, '').trim()))) return { scope: 'by', by: 'grant_ability' };
  // e2 (Quistis Trepe): "…, and mana of any type can be spent to cast that spell." beside a cast-now from a graveyard: that permission's
  // own any-mana (read/play_from_zone.js rd.anyMana)
  if (a.kind === 'triggered' && /^and mana of any type can be spent to cast that spell\.?$/i.test(trim(text)) && (a.effects || []).some(x => x && x.op === 'play_from_zone' && (z => z && z.form === 'cast_now' && z.anyMana)(require('./play_from_zone').read(x, a, def)))) return { scope: 'by', by: 'play_from_zone' };
  // T326 (The Face of Boe): "If you do, pay its suspend cost rather than its mana cost." after "You may cast a spell with suspend from
  // your hand": the cast-now's own alternative cost (read/play_from_zone.js pool 'hand_suspend')
  if (a.kind === 'activated' && /^if you do, pay its suspend cost rather than its mana cost\.?$/i.test(trim(text)) && (a.effects || []).some(x => x && x.op === 'play_from_zone' && (z => z && z.form === 'cast_now' && z.pool === 'hand_suspend')(require('./play_from_zone').read(x, a, def)))) return { scope: 'ability', by: 'play_from_zone' };
  // t326 (Will Kenrith −2): "Until your next turn, instant, sorcery, and planeswalker spells that player casts cost {2} less to cast." after
  // "Target player draws two cards.": that player's spells of those types, until your next turn (effects.js cost_reduction tillNext)
  { const q = /(?:^|[.:\u2014]\s*)until your next turn, ([a-z, ]+?) spells that player casts cost \{(\d+)\} less to cast\.?$/i.exec(trim(at));
    const ks = q ? q[1].split(/,\s*(?:and |or )?|\s+(?:and|or)\s+/).map(x => x.trim()).filter(Boolean) : [];
    if (q && !text && e.duration === 'until_your_next_turn' && e.target && e.target.who === 'target_player' && ks.length && ks.every(k => SPELL_TYPES.includes(k))) return { scope: 'turn', n: +q[2], kinds: ks, tillNext: true }; }
  if (a.kind === 'activated' || a.kind === 'mana') return /this ability costs/i.test(both) || !text ? { scope: 'ability', by: 'activated' } : { unread: 'reduction in an activated ability: ' + (text || at).slice(0, 160) };
  // c5c34c (Spellweaver Helix): "If you do, you may cast the copy without paying its mana cost.": the copy's own free cast (read/copy_spell.js helix)
  if (a.kind === 'triggered' && /^you may cast the copy without paying its mana cost\.?$/i.test(trim(text)) && /^whenever a player casts a card, if it has the same name as one of the cards exiled with this artifact, you may copy the other\. if you do, you may cast the copy without paying its mana cost\.?$/i.test(lc(at).trim())) return { scope: 'by', by: 'copy_spell' };
  if (a.kind !== 'static') return { unread: 'reduction made by a ' + (a.kind || 'one-shot') + ' ability: ' + (text || at).slice(0, 160) };
  // Omniscience: spells from your hand for nothing (Game#spellCost); Darksteel Monolith's {0} once each turn (Game#monolithPick);
  // Aluren (a table rule: read/restriction.js lock 'aluren').
  if (/^you may cast spells from your hand without paying their mana costs\.?$/i.test(trim(at || text))) return { scope: 'omni' };
  // T326 batch 13 (Weftwalking): "The first spell each player casts during each of their turns may be cast without paying its mana
  // cost.": every player's first spell of their own turn, free (Game#spellCost, from any player's copy)
  if (/^the first spell each player casts during each of their turns may be cast without paying its mana cost\.?$/i.test(trim(at || text))) return { scope: 'omni_first' };
  // T326 (Fires of Invention): "You may cast spells with mana value less than or equal to the number of lands you control without
  // paying their mana costs": Omniscience for any spell (hand or command zone) with mana value up to your land count (Game#spellCost)
  if (/^you may cast spells with mana value less than or equal to the number of lands you control without paying their mana costs\.?$/i.test(trim(at || text))) return { scope: 'omni', kinds: { types: [], subs: [] }, mvLands: true };
  // a370 game 10 (Omnipresence): "… less than or equal to the number of creatures you control from your hand without paying their mana
  // costs": the same, up to your creature count, from the hand only (Game#spellCost)
  if (/^you may cast spells with mana value less than or equal to the number of creatures you control from your hand without paying their mana costs\.?$/i.test(trim(at || text))) return { scope: 'omni', kinds: { types: [], subs: [] }, mvCreatures: true, handOnly: true };
  // "You may cast Dragon spells without paying their mana costs" (Dracogenesis), "You may pay {0} rather than pay the mana cost
  // for Zombie creature spells you cast" (Rooftop Storm): Omniscience for spells of a kind, from any zone they may be cast from
  { const q = /^you may (?:cast ([a-z ]+?) spells without paying their mana costs|pay \{0\} rather than pay the mana cost for ([a-z ]+?) spells you cast)\.?$/i.exec(trim(at || text));
    const ws = q ? lc(q[1] || q[2]).split(/\s+/) : null;
    if (ws && ws.every(w => SPELL_TYPES.includes(w) || subOk(w))) return { scope: 'omni', kinds: { types: ws.filter(w => SPELL_TYPES.includes(w)), subs: ws.filter(w => !SPELL_TYPES.includes(w)) } }; }
  // the card's own alternative cost restated as a cost_reduction ("If you control a commander, you may cast this spell without
  // paying its mana cost": Obscuring Haze): read/cost.js alternative reads the line (Game#castable's free_condition)
  if (/\bwithout paying (?:its|this spell'?s) mana cost\b/i.test(text) && ((def && def.alternative) || []).some(al => { const r = alternative(al, def); return r && !r.unread && lc(al.text).replace(/\.$/, '').includes(lc(text).trim().replace(/\.$/, '')); })) return { scope: 'by', by: 'cost' };
  // T312: a Trap's own alternative cost restated as a cost_reduction ("you may pay {G} rather than pay this spell's mana cost",
  // Cobra Trap, Whiplash Trap): the alternative line owns it (read/cost.js alternative; an unread line keeps the card out itself)
  if (a.kind === 'static' && /^(?:you may )?pay (?:\{[^}]+\})+ rather than pay this spell'?s mana cost\.?$/i.test(trim(text).replace(/’/g, "'")) && ((def && def.alternative) || []).some(al => lc(al.text || '').replace(/’/g, "'").replace(/\.$/, '').endsWith(lc(trim(text)).replace(/’/g, "'").replace(/\.$/, '')))) return { scope: 'by', by: 'cost' };
  // T312: a cost keyword's name restated as a cost_reduction ("Convoke", Shatter the Source): the keyword pays it (Game#cast)
  { const kq = a.kind === 'static' && /^(convoke|improvise|delve)\.?$/i.exec(trim(text || at)); if (kq && def && def.keywords && def.keywords.has && def.keywords.has(lc(kq[1]))) return { scope: 'by', by: 'keyword:' + lc(kq[1]) }; }
  if (/^once each turn, you may pay \{0\} rather than pay the mana cost for a colorless spell you cast from your hand\.?$/i.test(trim(at))) return { scope: 'by', by: 'monolith' };
  // T105: "For each {B} in a cost, you may pay 2 life rather than pay that mana." (K'rrik): each such symbol of every cost its
  // controller pays (spells and abilities) becomes a Phyrexian symbol of that colour (Game#lifePips; hybrid symbols untouched)
  { const q = /^for each \{([wubrg])\} in a cost, you may pay 2 life rather than pay that mana\.?$/i.exec(trim(at || text)); if (q && a.kind === 'static') return { scope: 'by', by: 'life_pip', colour: q[1].toUpperCase() }; }
  // T30: "Once each turn, you may pay {0} rather than pay the mana cost for a spell you cast with mana value X or less, where X
  // is the number of time counters on this enchantment" (As Foretold, 1 card): once each turn PER SOURCE (Game#freeOnceSrc),
  // a spell its controller casts from hand or the command zone (commander tax is still owed, 903.8)
  { const q = /^once each turn, you may pay \{0\} rather than pay the mana cost for a spell you cast with mana value x or less, where x is the number of ([a-z]+) counters on this (?:enchantment|artifact|creature|permanent)\.?$/i.exec(trim(at).replace(/\s+/g, ' '));
    if (q) return { scope: 'by', by: 'free_once', counter: lc(q[1]) }; }
  // T248: "Once each turn, you may pay {0} rather than pay the mana cost for a [creature] spell you cast from exile" (Tlincalli
  // Hunter, Warped Space): the same once-per-source {0}, for a spell its controller casts from exile (kind: its card type)
  // t326 (Dragon's Smile): "Once during each of your turns, …": the same, only while its controller is the active player (yourTurn)
  { const q = /^once (each turn|during each of your turns), you may pay \{0\} rather than pay the mana cost for an? (?:(artifact|creature|enchantment|instant|sorcery|planeswalker|noncreature) )?spell you cast from exile\.?$/i.exec(trim(at).replace(/\s+/g, ' '));
    if (q && a.kind === 'static') return Object.assign({ scope: 'by', by: 'free_once', from: 'exile', kind: q[2] ? lc(q[2]) : null }, /your turns/i.test(q[1]) ? { yourTurn: true } : {}); }
  if (/any player may cast creature spells with mana value 3 or less without paying their mana costs/i.test(at)) return { scope: 'by', by: 'restriction' };
  if (/^affinity for /i.test(both.trim()) || /^affinity for /i.test(at.trim())) return { scope: 'affinity' };   // the keyword's count (Game#spellCost)
  // T194: the Visions cycle's "This spell costs {X} less to cast this way, where X is the greatest mana value of a commander you
  // own …" is the flashback line's own cut (read/keyword.js flashback cut 'commanderMv', Game#spellCost): never a second cut
  if (a.kind === 'static' && /^this spell costs \{x\} less to cast this way, where x is the greatest mana value of a commander you own on the battlefield or in the command zone\.?$/i.test(trim(at)) && def && def.keywords && def.keywords.has && def.keywords.has('flashback')) {
    let fb = null; try { fb = require('./keyword').kw1(def, 'flashback'); } catch (_) { fb = null; }
    if (fb && fb.cut === 'commanderMv') return { scope: 'by', by: 'keyword:flashback' };
  }
  if (/this spell costs/i.test(both)) {
    const out = { scope: 'self' };
    const cs = cutSymbols(e, at);
    const perEach = /\bfor each\b/i.test(((e.n && e.n.formula) || '') + ' ' + text + ' ' + at);
    // "This spell costs {G} less to cast for each green creature you control" (Khalni Hydra, Demilich): the symbols once per
    // thing counted (Game#spellCost cutEach); a coloured cut past the spell's own pips takes nothing more (601.2f)
    const each = cs && perEach && cutEachOf(e, text || at);
    if (cs && perEach && !each) return { unread: 'coloured cost reduction for each: ' + (text || at).slice(0, 160) };
    if (each) out.cutEach = each;
    if (cs) out.cut = cs;
    // T57: a generic cut the data gives no amount for (Whack, Torch Breath, Roadside Blowout: no e.n, no e.mana) was counted
    // as {1} (Game#spellCost's quantity default; e.mana "{3}" was never read on this path): the data's {N}, else the words'
    if (!cs && !e.n && !perEach) { const gm = /^\{(\d+)\}$/.exec(String(e.mana || '').trim()) || (!e.mana && /\bthis spell costs \{(\d+)\} less to cast\b/i.exec(text || at)); if (gm) out.cut = { generic: +gm[1], pips: [] }; }
    // "This spell costs {3} less to cast if it targets a tapped / an attacking creature" (Luminous Rebuke, Ephara's Dispersal):
    // the cut holds while such a creature can be targeted, and then the spell must target one (Game#spellCost targetIf,
    // effects.js legalTarget)
    const ti = e.condition && /^if it targets an? (tapped|attacking) creature\.?$/i.exec(String(e.condition.text || '').trim());
    const ta = !ti && !/^if it targets a spell or ability\b/i.test(String((e.condition && e.condition.text) || '').trim()) && e.condition && /^if it targets (an? [a-z0-9 +/']+?)\.?$/i.exec(String(e.condition.text || '').trim());
    const tAim = ta && aimOf(ta[1], def);
    // T37: "This spell costs {7} less to cast if it targets a spell or ability that targets a creature you control with power 7 or
    // greater" (Not of This World): while such a stack item is there, and the spell must then target one (Game#spellCost targetIf
    // stack; effects.js counterFits)
    const ts = !ti && e.condition && /^if it targets a spell or ability that targets a creature you control with power (\d+) or greater\.?$/i.exec(String(e.condition.text || '').trim());
    // D4f (Mystical Dispute): "This spell costs {2} less to cast if it targets a blue spell": while a spell of that colour is on the
    // stack, and the spell must then target one (Game#spellCost targetIf stack)
    const tc = !ti && !ts && e.condition && /^if it targets an? (white|blue|black|red|green) spell\.?$/i.exec(String(e.condition.text || '').trim());
    if (tc) { out.targetIf = { stackCol: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[tc[1].toLowerCase()] }; out.condRead = true; }
    else if (ts) { out.targetIf = { stackPower: +ts[1] }; out.condRead = true; }   // (the condition is this reading's: not asked again as the spell resolves)
    else if (ti) { out.targetIf = ti[1].toLowerCase(); out.condRead = true; }   // (trip3, Run Behind: the condition is the cut's, not asked again as the spell resolves)
    else if (!ts && !tc && tAim && !tAim.self && !tAim.host) { out.targetIf = { aim: tAim }; if (!condRead(e.condition)) out.condRead = true; }   // (T312: a condition only this reading owns is not asked again as the spell resolves)
    else if (!ts && !tc && e.condition && e.condition.text && !/for each|where x is/i.test(e.condition.text)) { out.cond = e.condition; if (!condRead(e.condition)) return { unread: 'cost reduction condition: ' + e.condition.text.slice(0, 120) }; }
    const per = /^\s*\{(\d+)\} less[^.]*for each/i.exec((e.n && e.n.formula) || '');
    // T139: a count filed with no formula ("This spell costs {2} less to cast for each creature that died this turn": Death-Rattle
    // Oni, n {kind count}) or a formula that starts at "for each" (Hollow One): the {N} is in the ability's words
    const perA = !per && e.n && (e.n.kind === 'count' || (e.n.kind === 'variable' && /^\s*for each\b/i.test(String(e.n.formula || '')))) ? /\bcosts? \{(\d+)\} less to cast for each\b/i.exec(String(a.text || '')) : null;
    out.per = per ? +per[1] : perA ? +perA[1] : 1;
    // T39: "This spell costs {1} less to cast for each permanent sacrificed this way" (Rottenmouth Viper): the picks of its
    // optional "sacrifice any number" line (additional kind sac_any; Game#spellCost counts obj.sacAny)
    if (SAC_CUT_RE.test((e.n && e.n.formula) || '') && (def && def.additional || []).some(ac => additional(ac, def).kind === 'sac_any')) { out.sacWay = true; if (/sacrificed this turn$/i.test(e.n.formula)) out.sacTurn = true; }   // (T326: Dargo's "… and {2} less to cast for each other artifact or creature you've sacrificed this turn")
    { const rc = /^\s*(?:this spell costs )?\{(\d+)\}(?: less to cast)? for each counter removed this way\.?$/i.exec(((e.n && e.n.formula) || e.text || '').trim());   // T326 (Hierophant Bio-Titan)
      if (rc && (def && def.additional || []).some(ac => additional(ac, def).removeAny)) { out.sacWay = true; out.per = +rc[1]; } }
    if (/^\s*\{\d+\} less (?:to cast )?for each card exiled this way\.?$/i.test((e.n && e.n.formula) || '') && (def && def.additional || []).some(ac => additional(ac, def).exileHand)) out.sacWay = true;   // T187 (the March cycle)
    if (/^(?:this spell costs )?\{\d+\} less to cast for each (?:creature|artifact) tapped this way\.?$/i.test(((e.n && e.n.formula) || e.text || '').trim()) && (def && def.additional || []).some(ac => additional(ac, def).tapAny)) out.sacWay = true;   // T214 (Explosive Singularity)
    if (e.n && e.n.kind === 'count' && e.n.of && /^party\b|\bin your party\b/i.test(String(e.n.of.text || ''))) out.party = true;   // Sea Gate Colossus (filter.js partySize, 700.8)
    // "for each attacking creature" with no controller named (Ancient Stone Idol): every player's attackers (Game#spellCost)
    if (e.n && e.n.kind === 'count' && e.n.of && !e.n.of.controller && /^attacking creatures?$/i.test(String(e.n.of.text || '').trim())) out.allAttackers = true;
    return out;
  }
  if (/this ability costs/i.test(both)) return { scope: 'ability', by: 'activated' };
  // "Equip abilities you activate that target this creature [Cloud / enchanted creature] cost {2} less to activate"
  // (Fervent Champion, Helitrooper, Dwarven Mauler, Cloud, Strong Back): the equip's cost follows the creature chosen as its
  // target (Game#equipHostCost); host 'self' (this creature or its name) or 'enchanted'
  // trip3 (Ghostfire Blade): "This Equipment's equip ability costs {2} less to activate if it targets a colorless creature": the
  // Equipment's own equip, by the creature chosen as its target (Game#equipHostCost own, host 'colorless')
  { const q = /^this equipment's equip ability costs \{(\d+)\} less to activate if it targets a colorless creature\.?$/i.exec(trim(text || at));
    if (q) return { scope: 'ability', by: 'equip_target', host: 'colorless', own: true, n: +q[1] }; }
  { const q = EQUIP_TARGET.exec(trim(text || at));
    if (q) { const w = q[1].toLowerCase(), nm = String((def && def.name) || '').toLowerCase();
      const host = w === 'enchanted creature' ? 'enchanted' : w === 'this creature' || w === nm || w === nm.split(',')[0] ? 'self' : null;
      if (host) return { scope: 'ability', by: 'equip_target', host, n: +q[2] }; } }
  // e2 (Bladegraft Aspirant): "Activated abilities of Equipment you control that target this creature cost {1} less to activate": the
  // same cut for any activated ability of an Equipment of yours that attaches it to this creature (equip, reconfigure-style "attach to
  // target creature"); an Equipment's other abilities never target a creature with the cards in the catalog (Game#equipHostCost anyEquip)
  { const q = /^activated abilities of equipment you control that target (this creature|~) cost \{(\d+)\} less to activate\.?$/i.exec(trim(text || at));
    if (q) return { scope: 'ability', by: 'equip_target', host: 'self', n: +q[2], anyEquip: true }; }
  if (/^power-up abilities of other creatures you control cost \{(\d+)\} less to activate\.?$/i.test(trim(text || at))) return { scope: 'ability', by: 'activated', kind: 'power-up', n: +/\{(\d+)\}/.exec(trim(text || at))[1], other: true };   // T326 (Hulk, Gamma Goliath; read/activated.js othersCuts)
  if (/^exhaust abilities of other permanents you control cost \{(\d+)\} less to activate\.?$/i.test(trim(at)) && /^exhaust abilities (?:of other permanents you control )?cost \{\d+\} less to activate\.?$/i.test(trim(text || at))) return { scope: 'ability', by: 'activated', kind: 'exhaust', n: +/\{(\d+)\}/.exec(trim(at))[1], other: true };   // c5 (Boom Scholar; read/activated.js othersCuts)
  const m = ABILITY_KIND.exec(EQUIP_ALT(trim(text || at)));   // ("Equip costs you pay cost {1} less.", Auriok Steelshaper: the same cut)
  if (m) return { scope: 'ability', by: 'activated', kind: m[1].toLowerCase(), n: +m[2] };
  { const mp = /^(boast|exhaust) abilities you activate cost \{(\d+)\} less to activate for each [a-z]+ you control\.?$/i.exec(trim(text || at));   // T312 (Dragonkin Berserker; read/activated.js othersCuts)
    if (mp && e.n && e.n.kind === 'count' && e.n.of && e.n.of.controller === 'you') return { scope: 'ability', by: 'activated', kind: mp[1].toLowerCase(), n: +mp[2], per: true }; }
  { const mo = /^equip abilities you activate of other equipment cost \{(\d+)\} less to activate\.?$/i.exec(trim(text || at)); if (mo) return { scope: 'ability', by: 'activated', kind: 'equip', n: +mo[1], other: true }; }   // T201: Bladehold War-Whip (Game#abilityCut skips its own equip)
  // "Activated abilities of creatures [you control] cost {2} less to activate. This effect can't reduce the mana in that cost
  // to less than one mana." (Training Grounds, Heartstone): Game#groupAbilityCut, on each activation of such an ability
  // (Forensic Gadgeteer: artifacts, the same floor; Blossoming Tortoise: lands, no floor — the generic mana may go to {0})
  { const g2 = /^activated abilities of (creatures|artifacts|lands)( you control)? cost \{(\d+)\} less to activate\.?(?: this effect can'?t reduce the mana in that cost to less than one mana\.?)?$/i.exec(trim(at || text).replace(/\s+/g, ' '));
    if (g2) return { scope: 'ability', by: 'group', types: [g2[1].toLowerCase().replace(/s$/, '')], mine: !!g2[2], n: +g2[3], floor: /less than one mana/i.test(at || text) ? 1 : 0 }; }
  // T247: the same cut of a subtype's permanents ("Activated abilities of Foods you control cost {1} less to activate.", Sam, Loyal
  // Attendant): types ['sub:food'] (Game#groupAbilityCut checks the subtype as the permanent has it now)
  { const g4 = /^activated abilities of ([a-z]+?)s( you control)? cost \{(\d+)\} less to activate\.?(?: this effect can'?t reduce the mana in that cost to less than one mana\.?)?$/i.exec(trim(at || text).replace(/\s+/g, ' '));
    if (g4 && !/^(creature|artifact|land)$/i.test(g4[1]) && require('./filter').isSub(lc(g4[1]))) return { scope: 'ability', by: 'group', types: ['sub:' + lc(g4[1])], mine: !!g4[2], n: +g4[3], floor: /less than one mana/i.test(at || text) ? 1 : 0 }; }
  // T145: the same group cut of artifact / creature TOKENS (Mutagen Man), of the enchanted permanent ("Enchanted artifact's
  // activated abilities cost {2} less …", Power Artifact: attached), and with X = this creature's power ("… cost {X} less to
  // activate, where X is Agatha's power", Agatha of the Vile Cauldron: n 'power', the source's power now)
  { const t0 = trim(at || text).replace(/\s+/g, ' '), fl = /this effect can'?t reduce the mana in that cost to less than one mana\.?$/i.test(t0) ? 1 : 0;
    const FL = "(?: this effect can'?t reduce the mana in that cost to less than one mana\\.?)?$";
    let q = new RegExp("^activated abilities of (artifact|creature) tokens( you control)? cost \\{(\\d+)\\} less to activate\\." + FL, 'i').exec(t0);
    if (q) return { scope: 'ability', by: 'group', types: [lc(q[1])], token: true, mine: !!q[2], n: +q[3], floor: fl };
    q = new RegExp("^enchanted (artifact|creature)'s activated abilities cost \\{(\\d+)\\} less to activate\\." + FL, 'i').exec(t0);
    if (q) return { scope: 'ability', by: 'group', types: [lc(q[1])], attached: true, n: +q[2], floor: fl };
    q = new RegExp("^activated abilities of creatures you control cost \\{x\\} less to activate, where x is ([a-z' ,-]+?)'s power\\." + FL, 'i').exec(t0);
    const nm = lc((def && def.name) || '').split(/[ ,]/)[0];
    if (q && (/^(?:this creature|~)$/i.test(q[1]) || (nm && lc(q[1]) === nm))) return { scope: 'ability', by: 'group', types: ['creature'], mine: true, n: 'power', floor: fl }; }
  // T159: the same group cut on cards in your graveyard under "As long as <condition the reading owns>" (Convergence of
  // Dominion: the floor sentence says "that ability's activation cost"; an ability-word label before an em dash is dropped):
  // type 'gycard', Game#graveyardActivatable
  { const g3 = /^(?:[^—]{1,40} — )?(?:as long as ([^,]+), )?activated abilities of (creature )?cards in your graveyard cost \{(\d+)\} less to activate\.?( this effect can'?t reduce the mana in that (?:ability'?s activation )?cost to less than one mana\.?)?$/i.exec(trim(at || text).replace(/\s+/g, ' '));
    if (g3 && (!g3[1] || (e.condition && condRead(e.condition)))) return Object.assign({ scope: 'ability', by: 'group', types: [g3[2] ? 'gycard:creature' : 'gycard'], mine: true, n: +g3[3], floor: g3[4] ? 1 : 0 }, g3[1] ? { cond: true } : {}); }   // T326 batch 13: "creature cards" (Embalmer's Tools)
  // T18: "[As long as <cond>, ]you may pay {0} rather than pay the equip cost of the first equip ability you activate each turn /
  // during each of your turns" (Bruenor Battlehammer, Kíli the Resourceful / Forge Anew): Game#equipFreeNow, Game#activate
  // records the first equip of the turn (forgeTid) or of your turn (forgeKey)
  { const q = /^(?:as long as ([^,]+), )?you may pay \{0\} rather than pay the equip cost of the first equip ability you activate (each turn|during each of your turns)\.?$/i.exec(trim(at).replace(/\s+/g, ' '));
    if (q && (!q[1] || (e.condition && condRead(e.condition)))) return { scope: 'ability', by: 'equip_free', each: lc(q[2]) === 'each turn', cond: !!q[1] }; }
  // T326: "You may pay {0} rather than pay the cycling cost of the first card you cycle each turn." (Gavi, Nest Warden):
  // Game#cycleFreeNow while no card of yours was cycled this turn (Game#activateFromHand counts them, dTurn.cycles)
  if (/^you may pay \{0\} rather than pay the cycling cost of the first card you cycle each turn\.?$/i.test(trim(at || text).replace(/\s+/g, ' '))) return { scope: 'ability', by: 'cycle_free' };
  // t326 (New Perspectives): "As long as you have seven or more cards in hand, you may pay {0} rather than pay cycling costs.": every
  // cycle while the condition holds (Game#cycleFreeNow, rd.all; the condition read by filter.js condition)
  { const q = /^(?:as long as ([^,]+), )?you may pay \{0\} rather than pay cycling costs\.?$/i.exec(trim(at || text).replace(/\s+/g, ' '));
    if (q && (!q[1] || (e.condition && condRead(e.condition)))) return { scope: 'ability', by: 'cycle_free', all: true, cond: !!q[1] }; }
  // T36: "Abilities you activate that aren't mana abilities cost {2} less to activate. This effect can't reduce the mana in that
  // cost to less than one mana." (Zirda, the Dawnwaker): Game#groupAbilityCut with any permanent's (or card's) ability of yours
  { const z = /^abilities you activate that aren'?t mana abilities cost \{(\d+)\} less to activate\.? this effect can'?t reduce the mana in that cost to less than one mana\.?$/i.exec(trim(at || text).replace(/\s+/g, ' '));
    if (z) return { scope: 'ability', by: 'group', types: ['any'], mine: true, n: +z[1], floor: 1 }; }
  // T37: an alternative cost a permanent gives its controller for the spells they cast (118.9, 601.2b; a choice, never forced):
  // "You may pay {W}{U}{B}{R}{G} rather than pay the mana cost for spells you cast" (Fist of Suns, Jodah), "Once during each
  // of your turns, you may cast an enchantment spell by paying life equal to its mana value rather than paying its mana cost"
  // (Demon of Fate's Design; Access Maze: 'a spell from your hand'). Game#grantedAlts offers it; Game#castable mode 'granted'.
  if (a.kind === 'static') {
    const t0 = trim(at || text).replace(/\s+/g, ' ');
    // (T326 Kentaro, the Smiling Cat: "You may pay {X} rather than pay the mana cost for Samurai spells you cast, where X is that
    // spell's mana value": generic mana equal to its mana value, rk.mana 'mv')
    const q1 = /^you may pay ((?:\{[wubrgc0-9]\})+|\{x\}) rather than pay the mana cost for (?:([a-z ]+?) )?spells you cast(?:, where x is that spell'?s mana value)?\.?$/i.exec(t0);
    if (q1 && (/^\{x\}$/i.test(q1[1]) !== /where x is/i.test(t0))) return { unread: 'another way to cast: ' + t0.slice(0, 160) };
    // (T326 Conspiracy Unraveler: "You may collect evidence 10 rather than pay the mana cost for spells you cast": rk.evidence,
    // Game#grantedAlts offers it while the graveyard holds enough, kwaction.js collects it as the spell is cast)
    { const q3 = !q1 && /^you may collect evidence (\d+) rather than pay the mana cost for spells you cast\.?(?: \([^)]*\))?$/i.exec(t0); if (q3) return { scope: 'by', by: 'granted', evidence: +q3[1] }; }
    // (T326 Dream Halls: "Rather than pay the mana cost for a spell, its controller may discard a card that shares a color with that
    // spell.": every player's spells (rk.anyone), a card of the same color discarded from the hand (Game#grantedAlts / #cast)
    if (!q1 && /^rather than pay the mana cost for a spell, its controller may discard a card that shares a colou?r with that spell\.?$/i.test(t0)) return { scope: 'by', by: 'granted', discardShare: true, anyone: true };
    const q2 = !q1 && /^once during each of your turns, you may cast (?:a spell from your hand|an? ([a-z ]+?) spell) by paying life equal to its mana value rather than paying its mana cost\.?$/i.exec(t0);
    const kw = q1 ? q1[2] : q2 ? q2[1] : null, ws = kw ? lc(kw).split(/\s+/) : [];
    if ((q1 || q2) && ws.every(w => SPELL_TYPES.includes(w) || subOk(w))) return Object.assign({ scope: 'by', by: 'granted' }, q1 ? { mana: /^\{x\}$/i.test(q1[1]) ? 'mv' : q1[1].toUpperCase() } : Object.assign({ life: 'mv', once: 'your_turn' }, /a spell from your hand/i.test(t0) ? { handOnly: true } : {}), ws.length ? { kinds: { types: ws.filter(w => SPELL_TYPES.includes(w)), subs: ws.filter(w => !SPELL_TYPES.includes(w)) } } : {});
  }
  // T37: "The first activated ability of an artifact you activate each turn costs {2} less to activate." (Tezzeret, Betrayer of
  // Flesh): Game#groupAbilityCut (floor 0: generic mana only) while no ability of a permanent of that type of yours was activated
  // this turn, mana abilities included (Game#actTypesNow: Game#activate and Game#manaTapped record each)
  { const f = /^the first activated ability of an? (artifact|creature|land|planeswalker|enchantment) you activate each turn costs \{(\d+)\} less to activate\.?$/i.exec(trim(at || text).replace(/\s+/g, ' '));
    if (f) return { scope: 'ability', by: 'group', types: [lc(f[1])], mine: true, n: +f[2], floor: 0, first: true }; }
  // T326 (Professor Hojo): "The first activated ability you activate during your turn that targets a creature you control costs {2}
  // less to activate.": once each of your turns (Game#firstOwnTargetCut; the ability may then target only your creatures)
  { const q = a.kind === 'static' && /^the first activated ability you activate during your turn that targets a creature you control costs \{(\d+)\} less to activate\.?$/i.exec(trim(at || text)); if (q) return { scope: 'first_ab_own_target', n: +q[1] }; }
  if (/abilities you activate|equip cost|activated abilities|to activate/i.test(both)) return { unread: 'ability cost reduction: ' + (text || at).slice(0, 160) };
  // T37: "If this spell was cast from a graveyard, you may play cards this way without paying their mana costs." (Ignite the
  // Future): the cards the same ability's play_from_zone permission just gave become free to play (OPS.cost_reduction, ctx.granted)
  if (/^you may (?:play|cast) (?:cards|spells|those cards|them) this way without paying their mana costs\.?$/i.test(trim(text))) {
    const pz = []; const walk = l => { for (const x of l || []) { if (!x) continue; if (x.op === 'play_from_zone') pz.push(x); if (x.sub) walk(x.sub); } }; walk(a.effects);
    if (pz.length && pz.every(x => x.rd && !x.rd.unread)) return { scope: 'by', by: 'play_free' };
  }
  // T326: "The first card you foretell each turn costs {0} to foretell." (Ranar the Ever-Watchful): the foretell action's {2}
  // (Game#foretellOptions, 702.143a; foretellKey records the turn's first)
  if (a.kind === 'static' && /^the first card you foretell each turn costs \{0\} to foretell\.?$/i.test(trim(at || text))) return { scope: 'by', by: 'foretell_free' };
  // T326 (Cosmos Charger): "Foretelling cards from your hand costs {1} less and can be done on any player's turn." (Game#foretellCut /
  // castable 'foretell_exile': the action's {2} less, and not only on your turn)
  if (a.kind === 'static' && /^foretelling cards from your hand costs \{(\d+)\} less and can be done on any player'?s turn\.?$/i.test(trim(text || at))) return { scope: 'by', by: 'foretell_cheaper' };
  if (/rather than pay (?:its|the) mana cost|foretell|without paying/i.test(both)) return { unread: 'another way to cast: ' + (text || at).slice(0, 160) };
  { const q = a.kind === 'static' && TARGET_CUT.exec(trim(at || text));
    const aim = q && aimOf(q[2], def), kind = q && q[1] ? lc(q[1]) : null;
    if (aim && (!kind || SPELL_TYPES.includes(kind) || subOk(kind))) return { scope: 'target', who: 'you', aim, n: +q[3], kind }; }
  { const q = a.kind === 'static' && TARGET_OPP_CUT.exec(trim(at || text)), aim = q && aimOf(q[1], def);
    if (aim && aim.self) return { scope: 'target', who: 'opp', aim, n: +q[2], cut: true }; }
  // T326: "The first spell you cast with {X} in its mana cost each turn costs {N} less to cast[ for each …]" (Zimone, Infinite
  // Analyst): any spell with {X}, only while none of yours with {X} was cast before it this turn (Game#spellCost castLog)
  { const q = a.kind === 'static' && /^the first spell you cast with \{x\} in its mana cost each turn costs \{\d+\} less to cast(?: for each [^.]+)?\.?$/i.exec(trim(at || text)); if (q) return { scope: 'spells', filter: {}, firstX: true }; }
  let filter = a.applies_to || (e.target && e.target.object) || null;
  // trip3 (Spectacle Mage: "Instant and sorcery spells you cast with mana value 5 or greater"): the data's types say only 'spell'
  // and its words name the card types: those types (either), the words after them the rest of the scope
  { const tm = filter && filter.text && (filter.types || []).join() === 'spell' && /^(instant|sorcery|creature|artifact|enchantment|planeswalker) (?:and|or|and\/or) (instant|sorcery|creature|artifact|enchantment|planeswalker) (spells?\b.*)$/i.exec(String(filter.text).trim());
    if (tm) filter = Object.assign({}, filter, { types: [lc(tm[1]), lc(tm[2])], text: tm[3] }); }
  // house playtest A66 (Temur Battlecrier: "During your turn, spells you cast cost {1} less …"): the opening words the data holds as
  // the effect's condition are that condition, not a kind of spell (they were read as the subtype "during")
  if (!filter) { let tx = String(text || at || ''); const ct = e.condition && typeof e.condition.text === 'string' ? e.condition.text.trim().replace(/[.,]$/, '') : '';
    if (ct && lc(tx).startsWith(lc(ct) + ', ')) { tx = tx.slice(ct.length + 2); tx = tx.charAt(0).toLowerCase() + tx.slice(1); }
    const sc = scopeFromText(tx); if (sc) filter = sc.filter; }
  if (!filter && a.kind === 'static' && /^spells you cast cost \{w\}\{u\}\{b\}\{r\}\{g\} less to cast\.?$/i.test(trim(at || text))) filter = {};   // trip3 (Aang, Master of Elements): every spell of yours; the cut is the coloured symbols (cutSymbols; a pip the spell lacks takes nothing, 601.2f)
  // c5 (Memory Crystal): "Buyback costs cost {2} less.": every player's buyback (Game#castable buybackCut; never below its coloured part)
  if (a.kind === 'static' && /^buyback costs cost \{(\d+)\} less\.?$/i.test(trim(at || text))) return { scope: 'buyback_cut', n: +/\{(\d+)\}/.exec(at || text)[1] };
  // trip3 (Henzie "Toolbox" Torre): "Blitz costs you pay cost {1} less for each time you've cast your commander from the command zone this
  // game.": a cut of the blitz cost only (scope 'alt_cut': Game#spellCost mode 'blitz'; the spells loop leaves it)
  { const am = /^(blitz) costs you pay cost \{(\d+)\} less for each time you'?ve cast your commander from the command zone this game\.?$/i.exec(String(text || at || '').trim());
    if (am) return { scope: 'alt_cut', mode: am[1].toLowerCase(), n: +am[2], per: 'commanderCasts' }; }
  // trip3 (Vine Gecko): "The first kicked spell you cast each turn costs {1} less to cast.": a cut once the kick is chosen (601.2f, the
  // total cost), while no kicked spell of yours was cast before it this turn (Game#castable kickedCut; castLog kicked)
  { const km = a.kind === 'static' && /^the first kicked spell you cast each turn costs \{(\d+)\} less to cast\.?$/i.exec(trim(at || text)); if (km) return { scope: 'kicked_first', n: +km[1] }; }
  // house playtest A35 (Doc Aurlock, Grizzled Genius): "Plotting cards from your hand costs {2} less.": a cut of the plot cost, no spell's
  // (it was taken off every spell cast from the hand; Game#_castable plot_exile)
  { const pm = a.kind === 'static' && /^plotting cards from your hand costs \{(\d+)\} less\.?$/i.exec(trim(text || at)); if (pm) return { scope: 'plot_cut', n: +pm[1] }; }
  // house playtest A35 (Emet-Selch of the Third Seat, Doc Aurlock, Gravebreaker Lamia): "Spells you cast from your graveyard [or from
  // exile] cost {N} less": the data files the zone as where the spell is (filter.zone, which a spell being cast never matches or
  // always does); the words name where it is cast from (filter.js "cast from your graveyard" / "cast from exile")
  { const zm = filter && !e.condition && /^spells you cast from (your graveyard or (?:from )?exile|your graveyard|exile) cost\b/i.exec(trim(text || at));
    if (zm && !/\bcast from\b/i.test(String(filter.text || ''))) { filter = Object.assign({}, filter, { text: /or/.test(zm[1]) ? 'cast from your graveyard or from exile' : /exile/.test(zm[1]) ? 'cast from exile' : 'cast from your graveyard' }); delete filter.zone; } }
  if (!filter) return { unread: 'cost reduction with no readable scope: ' + (text || at).slice(0, 160) };
  const out = { scope: 'spells', filter };
  // D4f (Mycosynth Golem): "Artifact creature spells you cast have affinity for artifacts" (the data: "They cost {1} less to cast for
  // each artifact you control", no amount): {1} per artifact counted as affinity counts (Game#spellCost rd.affinity)
  if (a.kind === 'static' && !e.n && /\bhave affinity for artifacts\.?$/i.test(trim(at || '')) && /^they cost \{1\} less to cast for each artifact you control\.?$/i.test(trim(text || ''))) out.affinity = 'artifact';
  // b12 (Kadena, Slinking Sorcerer): "The first face-down creature spell you cast each turn costs {3} less": a face-down cast
  // (Game#faceDownCut) while no face-down spell was cast yet this turn (castLog faceDown)
  if (/^the first face-down (?:creature )?spell you cast each turn$/i.test(String((e.condition && e.condition.text) || '').trim())) {
    const o = { scope: 'spells', filter: { text: 'face-down' }, firstFaceDown: true }; const cs0 = cutSymbols(e, at); if (cs0) o.cut = cs0; return o; }
  // picard (Momo, Friendly Flier): "The first non-Lemur creature spell with flying you cast during each of your turns costs {1}
  // less": the first spell this turn that fits the whole description (not of the subtype, with the keyword; Game#spellFits
  // firstKind), on your own turn when it says so. Only these wider wordings: "the first creature spell you cast each turn" is below.
  { const fm = /\bthe first (?:non-?([a-z]+) )?(creature|artifact|enchantment|instant|sorcery|planeswalker) spell (?:with (flying|haste|trample|vigilance|lifelink|deathtouch|reach|menace|first strike|defender) )?you cast (each turn|during each of your turns)\b/i.exec(String((e.condition && e.condition.text) || '') + ' ' + text + ' ' + at);
    if (fm && (fm[1] || fm[3] || /your turns/i.test(fm[4])) && (!fm[1] || subOk(lc(fm[1])))) {
      out.filter = {}; out.firstSpell = { type: lc(fm[2]), nonSub: fm[1] ? lc(fm[1]) : null, kw: fm[3] ? lc(fm[3]) : null, yourTurn: /your turns/i.test(fm[4]) || undefined, firstKind: true };
      const cs0 = cutSymbols(e, at); if (cs0) out.cut = cs0; return out; } }   // (a generic amount is the effect's n, as for every reduction)
  // "The second spell you cast each turn costs {1} less" (Uthros Psionicist): Game#spellCost asks you.spellsThisTurn
  // T100: the same words as the scope itself, no condition (Alisaie Leveilleur: applies_to "the second spell you cast each turn")
  const NTH = /^the second spell you cast each turn\.?$/i;
  const nthScope = !e.condition && filter && (!filter.types || (filter.types.length === 1 && lc(filter.types[0]) === 'spell')) && !filter.sub && NTH.test(String(filter.text || '').trim());   // (c5c34c Monk Class: types ['spell'])
  const nth = nthScope || (e.condition && NTH.test(String(e.condition.text || '').trim()));
  if (nth) { out.nth = 2; if (filter && filter.text && (!filter.types || nthScope) && !filter.sub) out.filter = {}; }   // (any spell: the words name only which one)
  // T326 (Patrician Geist): "Spells you cast from your graveyard cost {1} less" with the scope's words filed as the condition:
  // the scope (filter.js "cast from your graveyard": the zone the spell is cast from)
  else if (e.condition && /^spells you cast from your graveyard$/i.test(String(e.condition.text || '').trim()) && (!(filter && filter.text) || /^(?:spells you )?(?:cast )?from your graveyard$/i.test(String(filter.text).trim()))) out.filter = Object.assign({}, filter, { text: 'cast from your graveyard' });
  else if (e.condition) { out.cond = e.condition; if (!condRead(e.condition)) return { unread: 'cost reduction condition: ' + String(e.condition.text).slice(0, 120) }; }
  const cs = cutSymbols(e, at);
  if (cs && /\bfor each\b/i.test(((e.n && e.n.formula) || '') + ' ' + text + ' ' + at)) { const each = cutEachOf(e, text || at); if (!each) return { unread: 'coloured cost reduction for each: ' + (text || at).slice(0, 160) }; out.cutEach = each; }
  if (cs) out.cut = cs;
  // "… cost {2} less to cast if you had another Angel enter the battlefield under your control this turn" (Starnheim Aspirant): the clause the extraction drops.
  if (!e.condition) { const h = /cost \{\d+\} less to cast if you had another ([a-z]+) enter the battlefield under your control this turn/i.exec((def && def.text) || ''); if (h) out.hadEnter = h[1].toLowerCase(); }
  // "The first creature / artifact spell you cast each turn costs {N} less" with the clause in the scope's words, not a condition
  // (Shadow in the Warp, Artificer Class; Conduit of Ruin has it as the condition): the same condition (read/branch.js, filter.js
  // first_kind_spell), the scope without those words
  if (!out.cond && !out.nth) {
    const fm = /\b(?:the )?first ((?:legendary )?[a-z]+|instant or sorcery) spell you cast each turn\b/i.exec(String(text || at) + ' ' + String((filter && filter.text) || ''));
    const c = fm && { text: 'The first ' + fm[1].toLowerCase() + ' spell you cast each turn' };
    // T215: "the first legendary creature spell you cast each turn" (Serah Farron): the same condition, the scope legendary creatures
    if (c && /^legendary creature$/i.test(fm[1]) && condRead(c) && filter && (filter.types || []).some(t => lc(t) === 'creature') && /^(?:the )?first legendary creature spells? you cast each turn$/i.test(String(filter.text || '').trim())) { out.cond = c; out.filter = Object.assign({}, filter, { text: 'legendary', types: filter.types.filter(t => lc(t) !== 'spell') }); }
    if (c && condRead(c) && filter && lc(fm[1]).split(' or ').every(k => (filter.types || []).some(t => lc(t) === k)) && /^(?:the )?first (?:[a-z]+|instant or sorcery) spells? you cast each turn$/i.test(String(filter.text || '').trim())) { out.cond = c; out.filter = Object.assign({}, filter, { text: undefined, types: filter.types.filter(t => lc(t) !== 'spell') }); }
  }
  if (/\b(?:first|second|next) (?:[a-z]+ )?spell\b/i.test(text || at) && !out.cond && !out.nth) return { unread: 'first / next spell each turn: ' + (text || at).slice(0, 160) };
  { const q = a.kind === 'static' && TARGET_CUT.exec(trim(at || text));
    const aim = q && aimOf(q[2], def), kind = q && q[1] ? lc(q[1]) : null;
    if (aim && (!kind || SPELL_TYPES.includes(kind) || subOk(kind))) return { scope: 'target', who: 'you', aim, n: +q[3], kind }; }
  { const q = a.kind === 'static' && TARGET_OPP_CUT.exec(trim(at || text)), aim = q && aimOf(q[1], def);
    if (aim && aim.self) return { scope: 'target', who: 'opp', aim, n: +q[2], cut: true }; }
  // c5c34c (Hinata, Dawn-Crowned; Battlefield Thaumaturge): {1} less for each target / each creature it targets: Game#tgtCostRules
  // (castable counts the targets the spell would take; Game#cast counts the ones chosen, before paying)
  if (a.kind === 'static' && /^(?:spells you cast cost \{1\} less to cast for each target|each instant and sorcery spell you cast costs \{1\} less to cast for each creature it targets)\.?$/i.test(trim(text || at))) return { scope: 'tgt_each', by: 'game' };
  if (/that targets?|for each target|opponents cast/i.test(text || at)) return { unread: 'reduction by target or for opponents: ' + (text || at).slice(0, 160) };
  // "{1} less … for each creature in your party" (Sea Gate Colossus): the data's count text names the party; 700.8 (filter.js partySize)
  if (e.n && e.n.kind === 'count' && e.n.of && /^party\b|\bin your party\b/i.test(String(e.n.of.text || ''))) out.party = true;
  // T105: free words of the scope filter.js cannot read ("Unlock costs you pay", "cycling costs", "that share a card type with the
  // exiled card") made F.matches skip at the table while the line counted read: unread here (read/filter.js qualifierUnread)
  // c5 (Mana Matrix): "Instant and enchantment spells you cast cost {2} less to cast.": the words only name the two card types the
  // data's types hold (filter.js matches: either type); nothing left to read
  { const tm = out.filter && out.filter.text && /^(instant|sorcery|artifact|enchantment|creature|planeswalker) and (instant|sorcery|artifact|enchantment|creature|planeswalker) spells you cast$/i.exec(String(out.filter.text).trim());
    if (tm && (out.filter.types || []).length === 2 && [tm[1], tm[2]].every(k => out.filter.types.some(t => lc(t) === lc(k))) && !out.filter.sub) { const f = Object.assign({}, out.filter); delete f.text; out.filter = f; } }
  if (out.filter && out.filter.text && !out.cond && !out.nth && !out.party) { const qu = require('./filter').qualifierUnread(out.filter); if (qu) return { unread: 'cost reduction scope: ' + String(qu).slice(0, 120) }; }
  return out;
}
function readIncrease(e, a, def) {
  const text = String(e.text || ''), at = String(a.text || ''), both = text + ' ' + at;
  // T319: the ability's own tax ("This ability costs {1} more to activate for each card in your hand"): read/activated.js moreOf
  if ((a.kind === 'activated' || a.kind === 'mana') && /this ability costs/i.test(both)) { const mo = require('./activated').moreOf(at); if (mo && !mo.unread) return { scope: 'ability', by: 'activated' }; }
  if (a.kind === 'static' && defilerOf(at) && /^you may pay \d+ life\.?$/i.test(trim(text))) return { scope: 'by', by: 'defiler' };
  // T326 (Benevolent River Spirit): the data's static for "As an additional cost to cast this spell, waterbend {N}": the additional cost's reading pays it
  if (a.kind === 'static' && /^waterbend \{\d+\} — generic may be paid by tapping untapped artifacts or creatures you control$/i.test(trim(text)) && (def && def.additional || []).some(ac => additional(ac, def).kind === 'waterbend')) return { scope: 'by', by: 'additional' };   // T32: Defiler of Flesh's life half (the reduction's reading pays it)
  // T185: a tax for a while, made as a triggered / activated ability or spell resolves: "[<kind>] spells your opponents cast cost
  // {N} more to cast until your next turn / this turn" (Elspeth Conquers Death II): effects.js cost_increase puts it on
  // Table#castBans (rd.tax; its expiry is the cast ban's), Table#spellTax charges it
  { const q = a.kind !== 'static' && /^(?:([a-z]+) )?spells your opponents cast cost \{(\d+)\} more to cast (until your next turn|this turn)\.?$/i.exec(trim(text || at));
    const k = q && q[1] ? lc(q[1]) : null;
    if (q && (!k || SPELL_TYPES.includes(k.replace(/^non/, '')))) return { scope: 'timed', who: 'opp', types: k ? [k] : [], n: +q[2], until: /next/i.test(q[3]) ? 'next_turn' : 'eot' }; }
  // T326 batch E (Academy Loremaster): "At the beginning of each player's draw step, that player may draw an additional card. If
  // they do, spells they cast this turn cost {2} more to cast.": the same tax on the step's player alone (effects.js who 'that')
  { const q = a.kind === 'triggered' && /^at the beginning of each player's [a-z ]+, that player\b/i.test(trim(at)) && /^spells they cast this turn cost \{(\d+)\} more to cast\.?$/i.exec(trim(text));
    if (q) return { scope: 'timed', who: 'that', types: [], n: +q[1], until: 'eot' }; }
  // T215: the duration in front, kept by the data as e.duration ("Until your next turn, spells your opponents cast cost {1}
  // more to cast": Tax Collector's mode)
  { const q = a.kind !== 'static' && /^(?:([a-z]+) )?spells your opponents cast cost \{(\d+)\} more to cast\.?$/i.exec(trim(text)), k = q && q[1] ? lc(q[1]) : null;
    if (q && (!k || SPELL_TYPES.includes(k.replace(/^non/, ''))) && (e.duration === 'until_your_next_turn' || e.duration === 'eot') && new RegExp('(?:^|[.\\n—] *)' + (e.duration === 'eot' ? 'this turn|until end of turn' : 'until your next turn') + ', ' + trim(text).replace(/[.{}]/g, '\\$&'), 'i').test(at)) return { scope: 'timed', who: 'opp', types: k ? [k] : [], n: +q[2], until: e.duration === 'eot' ? 'eot' : 'next_turn' }; }
  let RS = null; try { RS = require('./restriction'); } catch (_) { RS = null; }
  const locks = RS ? RS.locksIn(at || text) : [];
  // e3e415 (Kaervek's Torch): "As long as ~ is on the stack, spells that target it cost {2} more to cast.": anyone's spell that targets
  // it pays it, or may not target it (Game#spellCost targetIf.stack, the full-cost choice of 601.2f); the condition is the scope's own
  { const q = a.kind === 'static' && /^as long as .+? is on the stack, spells that target it cost \{(\d+)\} more to cast\.?$/i.exec(trim(at || text));
    if (q && /^as long as .+? is on the stack$/i.test(String((e.condition && e.condition.text) || 'as long as it is on the stack').trim())) return { scope: 'stack_target_tax', n: +q[1], condRead: true }; }
  // T326 (Monastery Siege): "• Dragons — Spells your opponents cast that target you or a permanent you control cost {2} more
  // to cast.": the mode's name in front is the record's condition (read/branch.js named_mode); "you or …" adds the player as an
  // aim (aim.player: Game#spellCost targetIf.players, Game#playerHexproof while that spell is cast)
  { const tx = trim(at || text).replace(/^• [A-Za-z]+ — /, ''), q = a.kind === 'static' && TARGET_TAX.exec(tx), yo = q && /^you or (.+)$/i.exec(q[1]), aim = q && aimOf(yo ? yo[1] : q[1], def);
    if (aim && (!yo || (!aim.self && !aim.host && aim.ctl === 'you'))) return { scope: 'target', who: 'opp', aim: yo ? Object.assign({}, aim, { player: true }) : aim, n: q[2] ? +q[2] : 0, life: q[3] ? +q[3] : 0, kind: null }; }
  // T213: the same tax granted to a group of your permanents ('Creatures you control with flying have "Spells your opponents cast
  // that target this creature cost {2} more to cast."', Jubilant Skybonder; 'Creatures and enchantments you control have "…
  // this permanent …"', Callaphe): each of them carries it, which is the tax on spells that target one of them (601.2f); the
  // grant the data files it under is this reading's (rdBy)
  { const q = a.kind === 'static' && /^((?:[a-z]+s)(?: and [a-z]+s)?) you control( with flying)? have ["“]spells your opponents cast that target this (?:creature|permanent) cost \{(\d+)\} more to cast\.?["”]\.?$/i.exec(trim(at));
    const aim = q && aimOf('a ' + q[1].split(' and ').map(x => lc(x).replace(/s$/, '')).join(' or ') + ' you control' + (q[2] || ''), def);
    if (aim && !aim.self && aim.types.length) {
      for (const x of a.effects || []) if (x && x.op === 'grant_ability' && (x.sub || []).includes(e)) try { Object.defineProperty(x, 'rdBy', { value: 'cost_increase', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
      return { scope: 'target', who: 'opp', aim, n: +q[3], life: 0, kind: null };
    } }
  // T188: "Abilities your opponents activate that target a Merfolk you control cost {2} more to activate." (Kopala, Warden of
  // Waves): the same tax on an opponent's activated ability (602.2b, 601.2f): Game#abilityTargetTax; unless it is paid the ability
  // may not target what it names (Game#activate obj.abTargetAvoid, filter.js matches)
  { const q = a.kind === 'static' && ABILITY_TAX.exec(trim(at || text)), aim = q && aimOf(q[1], def);
    if (aim) return { scope: 'target', who: 'opp', aim, n: +q[2], life: 0, kind: null, ability: true }; }
  // T326 (Oppressive Rays): "Activated abilities of enchanted creature cost {3} more to activate", mana abilities too (no "unless
  // they're mana abilities"): Table#hostActTax, charged by Game#activatable and as mana put in by Game#sources
  { const q = a.kind === 'static' && /^activated abilities of enchanted creature cost \{(\d+)\} more to activate\.?$/i.exec(trim(at || text));
    if (q) return { scope: 'enchanted_act', n: +q[1] }; }
  // T238: an ability tax in the same words is read only as a lock (act_tax, Table#actTax): Tithe Taker's second half
  if (/\babilities\b[^.]*\bmore to activate\b/i.test(at || text) && !locks.some(l => l.kind === 'act_tax')) return { unread: 'ability cost increase: ' + (at || text).slice(0, 160) };
  if (a.kind === 'static' && /^spells your opponents cast cost \{1\} more to cast for each target\.?$/i.test(trim(text || at))) return { scope: 'tgt_each', by: 'game' };   // c5c34c (Hinata): Game#tgtCostRules
  if (locks.some(l => l.kind === 'act_sac_land' || l.kind === 'spell_sac_swamp' || l.kind === 'act_sac_swamp')) return { scope: 'tax', by: 'restriction' };   // (c5c34c Drought)   // e3 (Brutal Suppression): Table#actSacLand
  if (locks.some(l => l.kind === 'spell_tax' || l.kind === 'act_tax' || l.kind === 'spell_floor')) return { scope: 'tax', by: 'restriction' };   // Thalia, Thorn of Amethyst: Table#spellTax (T238: Suppression Field Table#actTax, Trinisphere Table#spellFloor)
  if (locks.some(l => l.kind === 'attack_tax')) return { scope: 'attack', by: 'restriction' };      // Propaganda: Table#attackTax
  if (locks.some(l => l.kind === 'block_tax')) return { scope: 'block', by: 'restriction' };        // T28 Archangel of Tithes: Table#blockTax
  // T29: "This spell costs {1} more to cast for each target beyond the first." with no strive word (Fireball): the same cost
  if ([at, text].some(w => /^this spell costs? (?:\{[^}]+\})+ more to cast for each target beyond the first\.?$/i.test(trim(w)))) return { scope: 'strive', by: 'strive' };   // (c5c34c Officious Interrogation: the static's words are the whole spell's; the effect's own sentence)
  if ((/^strive\b/i.test(at.trim()) || ((def && def.additional) || []).some(x => /^strive\b/i.test(String(x.text || '').trim()))) && /for each target beyond the first/i.test(both)) return { scope: 'strive', by: 'strive' };
  if (/^(?:multi)?kicker\b/i.test(at.trim()) || /^(?:multi)?kicker\b/i.test(text.trim())) return { scope: 'kicker', by: 'kicker' };
  // T29: "You may play lands and cast spells from the top of your library. If you cast a spell this way, pay life equal to its
  // mana value rather than pay its mana cost." (Bolas's Citadel): the life is the permission's (read/play_from_zone.js
  // cast_from life; Game#castFromOptions pays it as the spell is cast)
  if (/^if you cast a spell this way, pay life equal to its mana value rather than pay(?:ing)? its mana cost\.?$/i.test(trim(text)) && /\bcast spells from the top of your library\b/i.test(at)) return { scope: 'by', by: 'play_from_zone' };
  // e2 (Eye of Duskmantle): "you pay life equal to its mana value rather than paying its mana cost" on a spell cast from among cards
  // in your graveyard you've surveilled this turn: the permission's own rider (read/play_from_zone.js staticOf life)
  if (/^(?:if you cast a spell this way, )?you pay life equal to its mana value rather than paying its mana cost\.?$/i.test(trim(text)) && /\bcast spells from among cards in your graveyard you'?ve surveilled this turn\. if you cast a spell this way, you pay life equal to its mana value rather than paying its mana cost\b/i.test(at)) return { scope: 'by', by: 'play_from_zone' };
  // T326 batch E (Catalyst Stone): "Flashback costs your opponents pay cost {2} more.": generic mana on an opponent's spell cast
  // by flashback (601.2f; Game#spellCost mode 'flashback')
  { const fb = a.kind === 'static' && /^flashback costs your opponents pay cost \{(\d+)\} more\.?$/i.exec(trim(text)); if (fb) return { scope: 'kwcost', kw: 'flashback', who: 'opp', n: +fb[1] }; }
  { const mc = a.kind === 'static' && /^all morph costs cost \{(\d+)\} more\.?$/i.exec(trim(text)); if (mc) return { scope: 'kwcost', kw: 'morph', who: 'all', n: +mc[1] }; }   // e3 (Exiled Doomsayer): turning face up for a morph (or megamorph, 702.37b) cost: Game#faceUpCost
  // T45: "Mana abilities of this land cost an additional 1 life to activate." (Thran Portal; 1 catalogue card, no wider form):
  // Game#sources adds the life to every mana option of the permanent (manaLifeOf)
  { const q = a.kind === 'static' && /^mana abilities of this (?:land|permanent|artifact|creature) cost an additional (\d+) life to activate\.?$/i.exec(trim(at).replace(/\s+/g, ' '));
    if (q) return { scope: 'self_mana', life: +q[1] }; }
  // T112: "you may cast a <kind> spell from your graveyard by <costs> in addition to paying its other costs" (Kotis): the costs
  // are the permission's (read/play_from_zone.js st.extra; Game#castFromOptions pays them as the spell is cast)
  if (a.kind === 'static' && /^by .+ in addition to paying its other costs\.?$/i.test(trim(text))) {
    const pz = []; const walk = l => { for (const x of l || []) { if (!x) continue; if (x.op === 'play_from_zone') pz.push(x); if (x.sub) walk(x.sub); } }; walk(a.effects);
    const RPZ = require('./play_from_zone');
    if (pz.length && pz.every(x => { const r = RPZ.read(x, a, def); return r && r.form === 'static' && r.st && r.st.extra; })) return { scope: 'by', by: 'play_from_zone' };
  }
  // T326 batch 12 (Risen Executioner): "if you pay {1} more to cast it for each other creature card in your graveyard" is the
  // card's own graveyard cast, read whole by castSelf (def.castSelfMore, Game#spellCost)
  if (/^if you pay \{1\} more to cast it for each other creature card in your graveyard\.?$/i.test(trim(text))) { const cs = castSelf(def); if (cs && cs.more) return { scope: 'by', by: 'cast_self' }; }
  // T326 (Vanish into Eternity): "This spell costs {3} more to cast if it targets a creature.": the tax is not charged and the
  // spell may not target one unless its controller pays it (Game#spellCost targetIf / targetIfCut, the full-cost choice, 601.2f)
  // (T326, Dragon's Prey: the static's text also holds the spell's next line; the tax is its own line)
  { const q = a.kind === 'static' && (/^this spell costs \{(\d+)\} more to cast if it targets (an? [a-z ]+?)\.?$/i.exec(trim(at || text)) || /^this spell costs \{(\d+)\} more to cast if it targets (an? [a-z ]+?)\.?$/i.exec(trim(String(at || '').split('\n')[0]))), aim = q && aimOf(q[2], def);
    if (aim && !aim.self && !aim.host) return { scope: 'self_target_tax', aim, n: +q[1], condRead: true }; }
  if (a.kind === 'static' && SELF_MORE.test(trim(text || at)) && selfMore(def)) return { scope: 'by', by: 'self_more' };   // e2: Game#spellCost
  // e2 (Benevolent River Spirit): the waterbend additional cost's line, also filed as a static: the additional cost's ('waterbend', Game#castable)
  if (a.kind === 'static' && /^as an additional cost to cast this spell, waterbend \{\d+\}\.?$/i.test(trim(at || '')) && ((def && def.additional) || []).some(ac => additional(ac, def).kind === 'waterbend')) return { scope: 'by', by: 'additional' };
  /* c5c34c (Squeaking Pie Sneak): "As an additional cost to cast this spell, reveal a Goblin card from your hand or pay {3}." also
     filed as a static: the additional cost's ('reveal', Game revealCost) */
  if (a.kind === 'static' && REVEAL.test(trim(at || '')) && ((def && def.additional) || []).some(ac => additional(ac, def).kind === 'reveal' && lc(String(ac.text || '')).trim().replace(/\.$/, '') === lc(trim(at || '')).replace(ADD_HEAD, '').replace(/\.$/, ''))) return { scope: 'by', by: 'additional' };
  // e2 (Carth the Lion): "Planeswalkers' loyalty abilities you activate cost an additional [+1] to activate." (606.4, 118.8): a
  // loyalty cost N becomes N+k (Game#loyMore; loyaltyOptions and activateLoyalty)
  { const q = a.kind === 'static' && /^planeswalkers'? loyalty abilities you activate cost an additional \[\+(\d+)\] to activate\.?$/i.exec(trim(at || text)); if (q) return { scope: 'loyalty_more', n: +q[1] }; }
  // c5c34c (Mavinda, Students' Advocate): "it costs {8} more to cast this way" under "If that spell doesn't target a creature you control":
  // the graveyard permission's rider (read/play_from_zone.js taxUnlessOwn; Game#spellCost gyTaxUnlessOwn)
  if (/^it costs \{\d+\} more to cast this way\.?$/i.test(trim(text)) && /\byou may cast target [a-z ]+ card from your graveyard this turn\. if that spell doesn'?t target a creature you control, it costs \{\d+\} more to cast this way\b/i.test(at)) return { scope: 'by', by: 'play_from_zone' };
  return { unread: 'cost increase: ' + (text || at).slice(0, 160) };
}
/** cards.js buildDef: read every cost line and every cost effect of the def once. */
/**
 * T27: one additional cost line that is a choice joined by "or" ("sacrifice an artifact or discard a card", "pay {4} or
 * sacrifice an artifact or creature", "sacrifice a creature, discard a card, or pay 4 life"): its alternatives
 * [{ kind, n, what, mana, alt }] (kinds Game#addlPayable pays), or null when any piece is not one of those forms.
 */
const OR_TYPE = /^(creature|artifact|enchantment|land|planeswalker|permanent)$/;
function orAlts(text) {
  const t = trim(text).replace(ADD_HEAD, '').replace(/\.$/, '').toLowerCase();
  if (!/\bor\b/.test(t)) return null;
  const alts = [];
  for (const b of t.split(/,\s*(?:or\s+)?|\s+or\s+/)) {
    let m;
    if ((m = /^sacrifice (a|an|one|two|three) (legendary )?(creature|artifact|enchantment|land|planeswalker|permanent)s?$/.exec(b))) alts.push({ kind: 'sacrifice', n: NUM_WORD[m[1]], what: Object.assign({ types: [m[3]], controller: 'you' }, m[2] ? { text: 'legendary' } : {}), alt: b });   // (T214: "a legendary creature", Louisoix's Sacrifice)
    else if ((m = /^tap an untapped (creature|artifact|enchantment|land) you control$/.exec(b))) alts.push({ kind: 'tap_untapped', n: 1, what: { types: [m[1]], controller: 'you' }, alt: b });   // T214 (Disruption Protocol)
    else if (OR_TYPE.test(b) && alts.length && alts[alts.length - 1].kind === 'sacrifice') { const p = alts[alts.length - 1]; p.what.types.push(b); p.alt += ' or ' + b; }
    else if ((m = /^discard (a|one|two|three) cards?$/.exec(b))) alts.push({ kind: 'discard', n: NUM_WORD[m[1]], alt: b });
    else if (b === 'forage') alts.push({ kind: 'forage', n: 1, alt: b });   // T326 day A (Feed the Cycle): "forage or pay {B}" (701.61a; kwaction.js)
    else if ((m = /^pay (\d+) life$/.exec(b))) alts.push({ kind: 'pay_life', n: +m[1], alt: b });
    else if ((m = /^pay ((?:\{[^}]+\})+)$/.exec(b))) alts.push({ kind: 'pay_mana', mana: m[1].toUpperCase(), alt: b });
    else return null;
  }
  if (alts.length < 2 || alts.filter(a => a.kind === 'pay_mana').length > 1) return null;
  if (alts.length === 2 && alts.some(a => a.kind === 'pay_mana') && alts.some(a => a.kind === 'pay_life')) return null;   // Redirect Lightning: Game addlGroups' own life-or-mana form
  return alts;
}
/** The data's entries for one "or" line (the whole line, or its pieces filed apart: "…sacrifice a creature or pay {4}." + "or pay {4}") become one entry per alternative, all with the line's text (Game addlGroups groups them). */
function mergeOr(def) {
  const list = def.additional || [];
  for (const ac of list) {
    if (ac.alt) continue;
    const alts = orAlts(ac.text);
    if (!alts) continue;
    const body = trim(ac.text).replace(ADD_HEAD, '').replace(/\.$/, '').toLowerCase();
    const piece = x => { const s = trim(x.text).replace(ADD_HEAD, '').replace(/\.$/, '').replace(/^or\s+/i, '').toLowerCase(); return !!s && body.includes(s); };
    const mine = list.filter(x => !x.alt && x.kind !== 'kicker' && piece(x));
    if (!mine.includes(ac)) continue;
    const made = alts.map(a => Object.assign({ n: null, what: null }, a, { text: ac.text }));
    def.additional = list.filter(x => !mine.includes(x)).concat(made);
    return mergeOr(def);
  }
}
/** T37: a granted cost's "Once during each of your turns" is the reading's own (rd.once; Game#grantedAlts keeps the once per
 *  source): the condition is read as "during your turn" (read/branch.js k your_turn), for that condition object only. */
function onceTurnCond(e, r) {
  const c = e && e.condition;
  if (!c || !r || r.by !== 'granted' || !r.once || !/^once during each of your turns\.?$/i.test(trim(c.text))) return;
  const rd = { k: 'your_turn' };
  try { Object.defineProperty(rd, '_key', { value: String(c.text), enumerable: false }); c.rd = rd; } catch (_) { /* frozen */ }
}
// T326 (Bayou Groff): "As an additional cost to cast this spell, sacrifice a creature or pay {3}." with only its pieces in the
// additional costs ("sacrifice a creature", "pay {3}") and the whole line among the restrictions: the pieces are that one "or" line
// (the first takes the line's words; mergeOr then makes one entry per alternative)
function orFromLine(def) {
  const list = def.additional || []; if (list.length < 2 || list.some(x => x.alt || x.kind === 'kicker')) return;
  const norm = x => trim(x).replace(/\.$/, '').toLowerCase();
  for (const r of def.restrictions || []) {
    const t = norm(r && r.text); if (!ADD_HEAD.test(t)) continue;
    const tail = t.replace(ADD_HEAD, '');
    if (list.map(x => norm(x.text)).join(' or ') !== tail || !orAlts(r.text)) continue;
    list[0].text = r.text; list[1].text = 'or ' + list[1].text; return;
  }
}
function parse(def) {
  if (!def) return;
  orFromLine(def);
  mergeOr(def);
  for (const ac of def.additional || []) additional(ac, def);
  for (const al of def.alternative || []) alternative(al, def);
  const walk = (effs, a) => { for (const e of effs || []) { if (!e || !e.op) continue; if (e.op === 'cost_reduction' || e.op === 'cost_increase') { const r = read(e, a, def); onceTurnCond(e, r); } for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k]), a); if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk([].concat(o), a); } };
  for (const a of def.abilities || []) if (a) walk(a.effects, a);
}
/**
 * T57: "You may cast this card from your graveyard [or from exile] …" in the card's own words (reminder text and quoted granted
 * text left out): { zones, cond } (cards.js def.castSelfFrom / def.castSelfCond; Game#castSelfOk), null when there is no such
 * line. A tail the reader cannot run (a
 * condition it cannot read, a cost paid in addition or instead) is { unread }: the card is NOT castable from there (it used to
 * be cast for its mana cost alone, whatever the line said: Gravecrawler with no Zombie, Quilled Greatwurm with no counters
 * removed; "using its blitz ability" cast for its mana cost) and the lock gives it words:cost:alternative.
 */
function castSelf(def) {
  const own = String((def && def.text) || '').replace(/\([^)]*\)/g, ' ').replace(/"[^"]*"/g, ' ');
  const m = /(?:you may cast this card|(?<=^|\n|\.\s)you may cast this creature) from your graveyard( or from exile)?([^.\n]*)\.?/i.exec(own);   // (T326: "this creature" as its own sentence, Scourge of Nel Toth; not a trigger's "…, you may cast this creature": Sproutback Trudge)
  if (!m) { const xm = /(?:^|\n|\. )you may cast this card from exile\.?(?:\n|$)/i.exec(own); return xm ? { zones: ['exile'], cond: null } : null; }   // T214: "You may cast this card from exile." (Eternal Scourge)
  const zones = m[1] ? ['graveyard', 'exile'] : ['graveyard'], tail = trim(m[2]).replace(/^,\s*/, '');
  // T326 (Glimpse the Cosmos): "As long as you control a Giant, you may cast this card from your graveyard by paying {U} rather than
  // paying its mana cost. If you cast this card this way and it would be put into your graveyard, exile it instead.": the leading
  // condition (Game#gyExtraOk) and the exile (Game#cast stackGyExile)
  const preM = /(?:^|\n|\.\s)(as long as [^,.\n]+), $/i.exec(own.slice(0, m.index)), pre = preM && condRead({ text: preM[1] }) ? { text: preM[1] } : null;
  const gyExile = pre && /\bif you cast this card this way and it would be put into your graveyard, exile it instead\b/i.test(own) ? true : undefined;
  if (!tail || /^but not from anywhere else$/i.test(tail)) return { zones, cond: null };
  // T214: "You may cast this card from your graveyard using its mutate ability" (Brokkos): only for its mutate cost (cards.js
  // def.castSelfVia; Game#castable 'mutate' from the graveyard, legal.js / Game#castFromOptions offer it)
  // e2 (Timeline Culler): warp too, only for its warp cost (def.castSelfVia 'warp'; live/legal.js offers warp from the graveyard)
  { const vk = /^using its (mutate|blitz|warp|bestow) ability$/i.exec(tail); if (vk && !m[1] && def && def.keywords && def.keywords.has && def.keywords.has(vk[1].toLowerCase())) return { zones: ['graveyard'], cond: null, via: vk[1].toLowerCase() }; }   // (T326: blitz, Tenacious Underdog / Sabin)
  if (/^using its [a-z-]+ ability$/i.test(tail)) return { unread: 'cast from the graveyard with a keyword: ' + tail };   // (no keyword is offered from the graveyard yet: Game#castable / legal.js)
  // T326 batch 12: "You may cast this creature from your graveyard if you pay {1} more to cast it for each other creature card in your
  // graveyard." (Risen Executioner): its mana cost and {1} more for each (cards.js def.castSelfMore, Game#spellCost)
  if (!m[1] && /^if you pay \{1\} more to cast it for each other creature card in your graveyard$/i.test(tail)) return { zones: ['graveyard'], cond: null, more: 'creature' };
  const c = /^(?:if|as long as) (.+)$/i.exec(tail);
  if (c && condRead({ text: tail })) return Object.assign({ zones, cond: { text: tail } }, !m[1] && /\bif you cast (?:this card|it) this way and it would be put into your graveyard, exile it instead\b/i.test(own) ? { gyExile: true } : {});   // (c5, Eelectrocute: the exile is this cast's, Game#cast stackGyExile)
  // T326: "by paying {B}{B} and sacrificing two creatures rather than paying its mana cost" (Scourge of Nel Toth): mode 'gyextra'
  // with the mana in place of its mana cost (cards.js def.castSelfMana, Game#spellCost)
  const rb = /^by paying ((?:\{[wubrgc0-9]\})+)(?:,? and (.+?))? rather than paying its mana cost$/i.exec(tail);
  if (rb && !m[1]) {
    const parts = rb[2] ? gyExtraParts(rb[2], def && def.name) : [];
    if (!parts.unread) return Object.assign({ zones: ['graveyard'], cond: pre, extra: parts, instead: rb[1].toUpperCase() }, gyExile ? { gyExile } : {});
    return { unread: 'cast this card from your graveyard by: ' + parts.unread };
  }
  // T108: "by <costs> in addition to paying its other costs" (Quilled Greatwurm, Rona, Helbrute, Wickerfolk Indomitable):
  // additional costs paid only when it is cast from the graveyard this way (601.2b, 601.2h; Game#castable mode 'gyextra')
  const by = /^by (.+) in addition to paying its other costs$/i.exec(tail);
  if (by && !m[1]) {
    const parts = gyExtraParts(by[1], def && def.name);
    if (!parts.unread) return { zones: ['graveyard'], cond: null, extra: parts };
    return { unread: 'cast this card from your graveyard by: ' + parts.unread };
  }
  return { unread: 'cast this card from your graveyard ' + tail };
}
const EX_NUM = { a: 1, an: 1, one: 1, another: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const exNum = w => { w = lc(w); return EX_NUM[w] || (/^\d+$/.test(w) ? +w : null); };
/** T108 / T112: the gerund costs of "by <costs> in addition to paying its other costs" → [{ k, n, … }] or { unread } (T112: also a
 *  permanent's grant "you may cast a <kind> spell from your graveyard by …", read/play_from_zone.js). */
function gyExtraParts(words, name) {
  const parts = String(words || '').split(/,?\s+and\s+(?=(?:paying|discarding|sacrificing|exiling|removing)\b)/i).map(s => gyExtraPart(s, name));
  const bad = parts.find(p => p.unread);
  return bad ? { unread: bad.unread } : parts;
}
/** T108: one gerund cost of a "cast this card from your graveyard by …" line: { k, n, … } or { unread }. */
function gyExtraPart(s, name) {
  const t = trim(s).toLowerCase(); let m;
  if ((m = /^paying (\w+) life$/.exec(t)) && exNum(m[1]) && m[1] !== 'another') return { k: 'life', n: exNum(m[1]) };
  if ((m = /^discarding (a|an|one|two|three|four) cards?$/.exec(t))) return { k: 'discard', n: exNum(m[1]) };
  if ((m = /^sacrificing (a|an|two|three) (.+)$/.exec(t))) {
    const f = require('./activated').filterWords(m[1] === 'a' || m[1] === 'an' ? m[2] : m[2].replace(/s$/, ''));   // (T326: "two creatures", Scourge of Nel Toth)
    if (f && !f.kw && (f.types.length || f.subs.length)) return { k: 'sac', n: exNum(m[1]), f };
  }
  if ((m = /^exiling (a|an|one|another|two|three|four|five|six|seven|eight) (other )?((?:[a-z]+(?: and\/or | or ))*[a-z]+ )?cards? from your graveyard$/.exec(t))) {
    const types = m[3] ? m[3].trim().split(/ and\/or | or /) : null;
    if (!types || types.every(x => ['creature', 'artifact', 'land', 'enchantment', 'instant', 'sorcery', 'planeswalker'].includes(x))) return { k: 'gy_exile', n: exNum(m[1]), types };
  }
  if (t === 'foraging') return { k: 'forage' };   // e2 (Osteomancer Adept): "by foraging" (701.61a; kwaction.js)
  // (e2: also "removing a counter from a creature you control", Falco Spara)
  if ((m = /^removing (.+) from (among )?(.+) you control$/.exec(t))) {
    const rc = require('./activated').counterCost(m[1] + ' from ' + (m[2] || '') + m[3] + ' you control', name);
    if (rc && !rc.unread && rc.from && rc.n >= 1 && !rc.x && !rc.any && !rc.all) return { k: 'counters', rc };
  }
  return { unread: t };
}
/** The card lock: an additional / alternative cost line this reader leaves unread. */
const unreadAdditional = def => ((def && def.additional) || []).some(ac => !!additional(ac, def).unread);
const unreadAlternative = def => ((def && def.alternative) || []).some(a => !!alternative(a, def).unread) || !!(castSelf(def) || {}).unread;
/** T326: "You may pay eight {E} rather than pay the mana cost for permanent spells you cast." (Nissa, Worldsoul Speaker): the
 *  energy and the kind, or null. Filed as play_from_zone (read/play_from_zone.js gives it to this path); Game#grantedAlts. */
const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
function energyAlt(text) {
  const t = String(text || '').trim().replace(/\s+/g, ' ');
  const m = /^you may pay (one|two|three|four|five|six|seven|eight|nine|ten) \{e\} rather than pay the mana cost for (permanent )?spells you cast\.?$/i.exec(t);
  if (m) return { energy: NUMW[m[1].toLowerCase()], perm: !!m[2] };
  // trip3 (Primal Prayers): "You may cast creature spells with mana value 3 or less by paying {E} rather than paying their mana
  // costs. If you cast a spell this way, you may cast it as though it had flash." (Game#grantedAlts: kind, mana value; Game#flashOk)
  const c = /^you may cast (creature|artifact|enchantment|instant|sorcery|planeswalker) spells with mana value (\d+) or less by paying ((?:\{e\})+) rather than paying their mana costs\.(?: if you cast a spell this way, you may cast it as though it had flash\.?)?$/i.exec(t);
  return c ? { energy: c[3].length / 3, type: c[1].toLowerCase(), mvMax: +c[2], flash: /as though it had flash/i.test(t) } : null;
}
module.exports = { selfMore, energyAlt, taxLife, flashMore, castSelf, gyExtraParts, defilerOf, otherManaAlt, aimOf, aimFits, aimFitsPlayer, cmdrFirstOf, aimsAtPermanents, additional, alternative, subst, substPart, payPart, read, parse, scopeFromText, cutSymbols, unreadAdditional, unreadAlternative, MODES, REVEAL, BEHOLD, STRIVE };
