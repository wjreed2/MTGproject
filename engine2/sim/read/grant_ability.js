'use strict';
/**
 * The part `grant_ability` (P24): an ability GIVEN to a permanent, a card or a player, read once when the card is loaded.
 * (Granted keywords are read/grant_keyword.js.) read(e, a, def, where) writes `e.rd`; the code that gives the ability
 * (rules.js classifyStatic → Game#rules, Game#continuous, Game#audit; effects.js OPS.grant_ability) reads these fields only.
 *
 *   rd.standing  true: a static ability of a permanent (the grant lasts while the source is there: rd.st says what it is);
 *                false: the effect of a spell or of an ability that resolves (rd.form says what it does)
 *
 *   rd.st        a standing grant, the shape Game#rules files:
 *     grant_activated { attached | filter, a, text, condition }   a quoted activated ability; `a` is an ability record
 *                    { kind, cost, effects, text } whose cost and timing are read by read/activated.js (a.rd) and whose
 *                    effects are the card data's own (each read by its own reader): there is no second parser here
 *     grant_mana      { attached | filter, tap, sac, any, anyColour, own, oneColour, units, n, condition, only }
 *     grant_trigger   { attached | filter, event, holder, condition, rec }   holder: an event about the player (upkeep,
 *                    life gained …), so every permanent that has the ability triggers
 *     grant_static    the quoted static's effects are applied to what has it (Game#continuous); its "you" is that
 *                    permanent's controller. outward (+ attached): a static about OTHER permanents ("Creature tokens you
 *                    control get +2/+2"): each permanent that has it is the source
 *   A granted trigger is read only when it is about the permanent that has it ("Whenever this creature …") or its
 *   controller's step; one that watches other things ("Whenever a creature dies, …") is unread (its head is a trigger
 *   reader's). rd.parked: words acted on elsewhere or not at all, untested here: unread for the lock, unchanged in play.
 *     extra_land { n } | lantern | treasure_double | attack_trigger_extra | spell_trigger_extra | src_trigger_extra |
 *     trigger_extra (read/trigger_etb.js extraOf) | creature_forests | land_type { unit } | moot | read_elsewhere { by }
 *
 *   rd.form      a grant that resolves:
 *     trigger      a quoted triggered ability on a permanent: until 'eot' | 'next_turn' | 'permanent', event, hostIs
 *                  ('target' its own target, 'that' the object the effect before it handled, 'self' this permanent)
 *     self_ability "This Saga gains '{T}: Add {C}'": mana (true / false), a (the ability record, as above)
 *     activated    a quoted activated ability on a permanent until the grant ends (Retraction Helix): a, until, hostIs
 *     (trigger and activated: targeted — the permanent is a target, chosen as the spell or ability goes on the stack)
 *     static_now   a quoted static until end of turn: its effects, aimed where the grant is
 *     player_trigger  "Until end of turn, whenever a creature you control [with power N or less] deals combat damage to
 *                  a player, …": the player has it (maxPower)
 *     flashback    "Target instant or sorcery card in your graveyard gains flashback until end of turn" (its mana cost)
 *     emblem       'You get an emblem with "…"': text, how ('kernel': read from the emblem's words by the kernel; 'static':
 *                  a standing source of pumps and keywords in the command zone, Game#addEmblem)
 *     draw_watch   Tamiyo, Field Researcher's +1 (n targets)
 *     goaded { forGood } | goad | suspect { targeted } | goad_suspected | monarch | coward | extra_land_turn
 *                  other mechanics the card data files as a granted ability
 *
 *   rd.unread    the words, when not understood: nothing is given, the gap is recorded, the lock keeps the card unverified
 */
const RM = require('./add_mana');
const RS = require('./restriction');
const RA = require('./activated');
const { listOf } = require('./clauses');

const lc = s => String(s || '').toLowerCase();
const WORD_NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4 };
const restrictionKeywords = (e, a) => (e && e.op === 'restriction' && e.restriction_kind ? RS.of(e, a).kws : null);

/** The ability text inside the quotation marks, or the whole text when the data already stripped them. */
function quoted(t) {
  t = String(t || '');
  const q = /"([^"]+)"/.exec(t);
  return (q ? q[1] : t).trim();
}

/** Kernel trigger events a granted trigger can use (data event → the event the kernel emits). */
const OBJECT_EVENTS = { etb: 'etb', dies: 'dies', ltb: 'ltb', put_into_graveyard: 'put_into_graveyard', becomes_untapped: 'becomes_untapped', counter_placed: 'counter_placed', attack: 'attack', block: 'block', becomes_blocked: 'becomes_blocked', deal_combat_damage: 'deal_combat_damage', deals_damage: 'deals_damage', dealt_damage: 'dealt_damage', becomes_tapped: 'becomes_tapped', becomes_target: 'becomes_target', sacrifice: 'sacrifice', exiled: 'exiled' };   // (trip3 sacrifice: Nazgûl Battle-Mace, heard as read/trigger_leave.js reads it)
const PLAYER_EVENTS = new Set(['upkeep', 'end_step', 'lifegain', 'turn_begins', 'begin_combat', 'draw_step']);

/** Is the grant written for the permanent this Aura / Equipment is on? */
const ATTACHED = /\b(enchanted|equipped) (creature|permanent|land|artifact)\b/;

/**
 * The granted activated ability as an ability record: its cost in the card data's cost shape, its words, the data's own
 * effects. read/activated.js reads the cost and the timing from it exactly as it reads a printed ability.
 */
function abilityOf(gr, sub, text, kind, granterName) {
  const q = quoted(text);
  let other = String(gr.cost_other || '').trim();
  // "Sacrifice Blazing Torch" / "Unattach this Equipment": the permanent that gives the ability, not the one that has it
  { const nm = String(granterName || '').toLowerCase(), first = nm.split(',')[0].trim();
    other = other.split(/,\s*/).map(p => { const m = /^(sacrifice|unattach|exile|tap) (.+)$/i.exec(p.trim());   // (T326 Fishing Pole: "Tap Fishing Pole")
     if (!m) return p; const w = m[2].toLowerCase(); return (w === nm || w === first || /^(?:this|the granting) (equipment|aura)$/.test(w)) ? m[1].toLowerCase() + ' the granting permanent' : p; }).join(', '); }
  const cost = {};
  // e3 (Hankyu: "{T}, Remove all aim counters from Hankyu: …"): counters removed from the granting permanent (read/activated.js
  // counterCost rd.counter.granter; Game#activatable pays them from rec.granter)
  { const nm = String(granterName || '').toLowerCase(), first = nm.split(',')[0].trim(), keep = [];
    for (const p of other ? other.split(/,\s*/) : []) { const m = /^remove (.+ counters?) from (.+)$/i.exec(p.trim()); const w = m && m[2].toLowerCase();
      if (m && nm && (w === nm || w === first || /^(?:this|the granting) (?:equipment|aura)$/.test(w))) cost.remove_counter = m[1].toLowerCase() + ' from the granting permanent'; else keep.push(p); }
    other = keep.join(', '); }
  const mana = String(gr.cost_mana || '').replace(/\{T\}/gi, '').toUpperCase();
  if (mana) cost.mana = mana;
  if (gr.cost_tap) cost.tap = true;
  if (/^sacrifice (this|it)\b[^,]*$/i.test(other)) cost.sacrifice = { or_self: true };
  else if (other) {
    // as a printed ability's data has them: "Sacrifice a creature" (cost.sacrifice), "Pay 1 life" (cost.life)
    const rest = [];
    for (const p of other.split(/,\s*/)) {
      // (T326 batch 12: "another creature or an artifact", Street Urchin: either type, as a printed cost's data has it)
      const sm = /^sacrifice (a|an|another) (creature|artifact|land|enchantment|permanent)(?: or (?:an? )?(creature|artifact|land|enchantment))?$/i.exec(p.trim()), lm = /^pay (\d+) life$/i.exec(p.trim());
      if (/^\{q\}$/i.test(p.trim())) cost.untap_symbol = true;   // {Q} (107.6): untap this permanent, as a printed cost's data has it
      else if (sm && !cost.sacrifice) cost.sacrifice = Object.assign({ types: sm[2].toLowerCase() === 'permanent' ? [] : [sm[2].toLowerCase()].concat(sm[3] ? [sm[3].toLowerCase()] : []), controller: 'you' }, /^another$/i.test(sm[1]) ? { other: true } : {}, sm[3] ? { text: p.trim().replace(/^sacrifice /i, '') } : {});
      else if (lm && cost.life == null) cost.life = +lm[1];
      else rest.push(p);
    }
    if (rest.length) cost.other = rest.join(', ');
  }
  return { kind: kind || 'activated', cost, effects: sub, text: q };
}

/**
 * Is the quoted trigger about the permanent that has it ("Whenever this creature attacks, …")? A trigger that watches
 * something else ("Whenever a creature dies, untap this creature", Thornbite Staff) needs its head read like a printed
 * trigger's, which the grant's data does not carry: unread.
 */
const HOLDER_HEAD = /^(?:[a-z' -]+ — )?when(?:ever)? (?:this (?:creature|permanent|land|artifact|enchantment|equipment|vehicle|token|aura|saga)|it|that (?:creature|permanent)|either of those creatures|(?:equipped|enchanted) (?:creature|permanent|land))\b/;
function aboutHolder(qt, def) {
  if (HOLDER_HEAD.test(qt)) return true;
  // T326: "Whenever a creature blocks this creature, …" (Extraction Integrant): the holder's becomes-blocked head
  if (/^when(?:ever)? (?:a|an|one or more) (?:[a-z]+ )?creatures? blocks? this creature\b/.test(qt)) return true;
  const nm = lc(def && def.name).split(/[ ,]/)[0];
  // e2: "Whenever a creature deals combat damage to Vraska, destroy that creature." (Vraska the Unseen's +1): about the holder
  // as the damage's recipient (damage-events.js reads the recipient as self)
  if (nm && nm.length > 2 && new RegExp('^whenever (?:a|an) [a-z]+ deals (?:combat )?damage to (?:this (?:creature|planeswalker|permanent)|' + nm + ')\\b').test(qt)) return true;
  return !!nm && nm.length > 2 && (qt.startsWith('whenever ' + nm + ' ') || qt.startsWith('when ' + nm + ' '));
}
/** A granted static's effect about the permanent that has it (no subject of its own, or "this creature"). */
const inward = x => !x.target || !x.target.object || !!x.target.object.or_self || /^(this|it)\b/.test(lc(x.target.object.text).trim());
/** …and one about other permanents ("Creature tokens you control get +2/+2", "Equipped creature gets +1/+1"). */
const outward = x => (x.op === 'pump' || x.op === 'grant_keyword') && !!x.target && !!x.target.object && !x.target.object.or_self && (!!x.target.object.all || /^(equipped|enchanted) (creature|permanent)$/.test(lc(x.target.object.text).trim()));

/** A granted ability in the structured shape: grant_ability { granted: { kind, event, cost_* }, sub: [effects] }. */
function structured(a, e, f, def) {
  const gr = e.granted, sub = e.sub || [];
  if (!gr || !gr.kind) return null;
  // c5c34c (Skygames: '"{T}: Target creature gains flying until end of turn. Activate only as a sorcery."'): the granted ability's timing
  // words filed again as a restriction step: the ability's own (read/activated.js timing reads them from its text)
  if (gr.kind === 'activated') for (const x of sub) if (x && x.op === 'restriction' && x.restriction_kind === 'cast_timing' && /^activate only (?:as a sorcery|once each turn|during your turn)\.?$/i.test(String(x.text || '').trim()) && lc(String(e.text || '')).includes(lc(String(x.text).trim()).replace(/\.$/, ''))) try { Object.defineProperty(x, 'rdBy', { value: 'grant_ability', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
  const before = lc(String(a.text || '').split('"')[0]);
  const attached = ATTACHED.test(before) || /\b(enchanted|equipped) (creature|land|permanent|artifact)\b/.test(lc(f.text));
  const filter = attached ? null : (Object.keys(f).length ? f : null);
  if (!attached && !filter) return null;
  const qt = lc(quoted(e.text || a.text));
  const cond = e.condition || null;                                   // "As long as you control six or more lands, lands you control have …": Game#rules checks it
  if (gr.kind === 'static') {
    if (!sub.length || (e.condition && sub.some(x => x.condition))) return null;
    // (T326, Criminal Past: 'Commander creatures you own have "This creature gets +X/+0, where X is the number of creature cards
    // in your graveyard."': a pump of its own whose amount is a count read/amount.js reads, the holder's: Game#_chars)
    const amtPump = x => x.op === 'pump' && !x.pump && x.n && x.n.kind === 'count' && inward(x) && (() => { let r = null; try { r = require('./amount').read(x.n); } catch (_) { r = null; } return !!(r && r.what && r.what !== 'special' && !r.unread); })();
    if (!sub.every(x => x.op === 'pump' && x.pump || amtPump(x) || x.op === 'grant_keyword' && x.keyword || restrictionKeywords(x, a))) return null;
    if (sub.every(inward)) return { kind: 'grant_static' };
    // the permanent that has it is the source of a static about others (Inspiring Leader, Rune of Might on an Equipment)
    if (sub.every(outward) && !sub.some(x => x.condition) && (!e.condition || /^as long as enchanted permanent is an equipment$/.test(lc(e.condition.text).trim()))) return { kind: 'grant_static', outward: true, attached };
    return null;
  }
  if (!sub.length) return null;
  if (gr.kind === 'triggered') {
    // a condition on the granted trigger's effects that the condition reader leaves ("during your turn; This ability
    // triggers only once each turn": Dionus) would be a gap on every holder at each trigger: the grant is not read
    // "Whenever this creature becomes tapped during your turn, … This ability triggers only once each turn." (Dionus): the
    // data files both as the effects' condition; they are the trigger's own (Game#_emit: your_turn, once_each_turn per holder)
    const once = /\bthis ability triggers only once each turn\b/.test(qt), yourTurn = /^when(?:ever)? [^,]* during your turn,/.test(qt);
    for (const x of sub) if (x.condition && /^(?:during your turn(?:; this ability triggers only once each turn)?|this ability triggers only once each turn)\.?$/i.test(String(x.condition.text || '').trim())
      && (once || !/once/i.test(x.condition.text)) && (yourTurn || !/during/i.test(x.condition.text))) x.condition = null;
    // ("Whenever you cast a spell that shares a creature type with this creature; This ability triggers only once each turn.",
    // Folk Hero: the data restates the head, then the once; each piece is the head's own or the once)
    for (const x of sub) if (x.condition && /;/.test(String(x.condition.text || ''))) {
      const ps = lc(x.condition.text).split(';').map(p => p.trim().replace(/\.$/, ''));
      if (ps.every(p => (p === 'this ability triggers only once each turn' && once) || (p.length > 12 && /^when(?:ever)? /.test(p) && qt.startsWith(p)))) x.condition = null;
    }
    // T198: the data files the trigger's own head as its effects' condition ("Whenever a creature an opponent controls dies",
    // Eternal Thirst): those words are the head, read by the trigger's reader, not a condition of the effect
    for (const x of sub) if (x.condition && /^when(?:ever)? /i.test(String(x.condition.text || '').trim())) { const ct = lc(x.condition.text).trim().replace(/[.,]$/, ''); if (ct.length > 12 && qt.startsWith(ct + ',')) x.condition = null; }
    // ("for the first time each turn", Danny Pink: words of the counter head itself, which read/trigger_counter_placed.js reads)
    if (gr.event === 'counter_placed') for (const x of sub) if (x.condition && /^for the first time each turn\.?$/i.test(String(x.condition.text || '').trim()) && /\bfor the first time each turn,/.test(qt)) x.condition = null;
    const ev = OBJECT_EVENTS[gr.event];
    // a head about other objects ("Whenever another creature dies, put a +1/+1 counter on this creature", Necrosynthesis):
    // read where Game#_emit decides from the trigger's own words (read/trigger_etb.js, read/trigger_leave.js): the holder
    // hears it as its own trigger (Game#watchGrantRecs)
    let watch = ev && !aboutHolder(qt, def);
    // "Whenever one or more counters are put on this creature …": the counter reader says whether it is about the holder
    if (ev === 'counter_placed') { const rc = require('./trigger_counter_placed').read({ a: { text: quoted(e.text || a.text), trigger: { event: ev } } }, def); if (rc.unread || rc.foreign || !rc.self) return null; watch = false; }
    // T198: an opponent's object ("Whenever a creature an opponent controls dies", Eternal Thirst) is heard too: the leave / enter
    // readers decide whose it was from the holder's seat (Game#_emit is called on every seat for every object)
    // T198: a damage head about other objects ("Whenever one or more nontoken creatures you control deal combat damage to a player",
    // Feywild Visitor): Game#_damageTriggers hears every grant trigger from its own words (damage-events.js), the holder its source
    if (watch && DMG_HEARD.has(ev)) { const r0 = { a: { text: quoted(e.text || a.text), trigger: { event: ev } } }; if (!require('../damage-events').spec(r0, def)) return null; watch = false; }
    if (watch && !TEXT_HEARD.has(ev)) return null;
    // "When this creature becomes the target of a spell [an opponent controls], …": its head is read/trigger_becomes_target.js's
    // (by what, whose); Game#_emit asks TBT.fits with the holder as the source
    let tgt = null;
    if (ev === 'becomes_target') { tgt = require('./trigger_becomes_target').readHead(quoted(e.text || a.text), def); if (tgt.unread || !tgt.self || tgt.onlyIt) return null;
      // e2 (Kira, Great Glass-Spinner): "… for the first time each turn, …": the head's (Game#_emit TBT.firstFits); the data's copy of it on the effect is not a condition of its own
      if (tgt.first) for (const x of sub) if (x.condition && /^for the first time each turn\.?$/i.test(String(x.condition.text || '').trim())) x.condition = null; }
    // T326 (Glowcap Lantern: 'Equipped creature has "Whenever this creature attacks, it explores."'): the data spells the explore's
    // reminder out as effects; the granted trigger is the explore itself (read/explore.js, the holder explores)
    if (ev && /^whenever this creature [a-z ]+, it explores\.?$/.test(qt) && !sub.some(x => x && x.op === 'explore')) {
      const x = { op: 'explore', who: 'self', times: { kind: 'fixed', value: 1 }, text: 'it explores' };
      Object.defineProperty(x, 'rd', { value: { who: 'self', times: 1 }, enumerable: false, writable: true, configurable: true });
      sub.splice(0, sub.length, x);
    }
    // T326 (Tower Above: 'Until end of turn, target creature gets +4/+4 and gains trample, wither, and "When this creature attacks,
    // target creature blocks it this turn if able."'): a spell's grant; the data files the quoted trigger's effects under the grant as
    // well, where the spell would run them (and read them in its own words): the granted trigger gets copies, read in its own words,
    // and the spell's are this reading's (rdBy)
    let gsub = sub;
    if (ev && def && def.types && (def.types.has('instant') || def.types.has('sorcery')) && sub.length && sub.every(x => x && x.op === 'restriction')) {
      gsub = sub.map(x => Object.assign({}, x));
      for (const x of sub) try { Object.defineProperty(x, 'rdBy', { value: 'grant_ability', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
    }
    if (ev) return { kind: 'grant_trigger', filter, attached, event: ev, condition: cond, watch, tgt, rec: { granted: true, idx: 'gs:' + qt.slice(0, 60), a: { trigger: Object.assign({ event: ev, subject: { or_self: true }, controller_scope: 'you' }, once ? { once_each_turn: true } : {}, yourTurn ? { your_turn: true } : {}), effects: gsub, text: quoted(e.text || a.text) } } };
    // "Whenever you cast a noncreature spell / a spell from exile / a spell that shares a creature type with this creature, …"
    // (Black Mage's Rod, Passionate Archaeologist, Folk Hero): the player's cast, heard by every permanent that has it; the head
    // is read/trigger_cast_spell.js's (Game#_emit asks CS.fits with the holder as the source)
    if (gr.event === 'cast_spell') {
      const rec = { granted: true, idx: 'gs:' + qt.slice(0, 60), a: { trigger: Object.assign({ event: 'cast_spell', controller_scope: 'you' }, once ? { once_each_turn: true } : {}, yourTurn ? { your_turn: true } : {}), effects: sub, text: quoted(e.text || a.text) } };
      const rc = require('./trigger_cast_spell').read(rec, def);
      // (T282: "Whenever an opponent casts a spell, …" (Thundering Mightmare, Hunting Grounds): heard from the forwarded cast,
      // controller 'opp'; CS.fits decides whose cast it was)
      if (rc.unread || rc.self || rc.kw || rc.alias || rc.copyWatch || rc.pair || (rc.who !== 'you' && rc.who !== 'opp')) return null;
      return { kind: 'grant_trigger', filter, attached, event: 'cast_spell', holder: true, cast: true, condition: cond, rec };
    }
    // T52: "Whenever you draw a card, this creature gets +1/+1 and gains flying until end of turn" (Diviner's Wand): each card
    // its holder's controller draws, heard by every permanent that has it (the plain head only: no "your second card", no
    // "an opponent draws")
    if (gr.event === 'draw' && /^whenever you draw (?:a card|your (?:first|second|third|fourth|fifth) card each turn), /.test(qt))   // (e2 Astrologian's Planisphere: "your third card each turn": read/trigger_draw.js nth)
      return { kind: 'grant_trigger', filter, attached, event: 'draw', holder: true, condition: cond, rec: { granted: true, idx: 'gs:' + qt.slice(0, 60), a: { trigger: { event: 'draw', controller_scope: 'you' }, effects: sub, text: quoted(e.text || a.text) } } };
    if (PLAYER_EVENTS.has(gr.event)) return { kind: 'grant_trigger', filter, attached, event: gr.event, holder: true, condition: cond, rec: { granted: true, idx: 'gs:' + qt.slice(0, 60), a: { trigger: { event: gr.event, controller_scope: 'you' }, effects: sub, text: quoted(e.text || a.text) } } };
    return null;
  }
  // T133: 'Enchanted planeswalker has "[+1]: …"' (Rowan's / Elspeth's / Liliana's Talent): a loyalty ability (606) of the
  // planeswalker the Aura is on: its cost is the loyalty change, its effects the data's own (Game#loyaltyAbilitiesOf)
  if (gr.kind === 'activated' && /^enchanted planeswalker has "?\[[+−-]\d+\]: /.test(lc(a.text || '').trim()) && /^[+−-]\d+$/.test(String(gr.cost_other || '').trim()) && !gr.cost_mana && !gr.cost_tap) {
    if (e.condition) return null;
    // T244: an emblem inside the granted ability ("[−12]: You get an emblem with 'You may activate loyalty abilities …'": Teferi's
    // Talent): the inner quotation in single quotes, read as the emblem it is (formOf 'emblem'); any other grant inside: unread
    const sub2 = sub.map(x => { if (x.op !== 'grant_ability') return x; const q = /^you get an emblem with '(.+)'\.?$/i.exec(String(x.text || '').trim()); if (!q || q[1].includes('"')) return null;
      const y = Object.assign({}, x, { text: 'You get an emblem with "' + q[1] + '"' }); let f = null; try { f = formOf({ kind: 'activated', text: y.text, effects: [y] }, y, def); } catch (_) { f = null; } return f && f.form === 'emblem' ? y : null; });
    if (sub2.some(x => !x)) return null;
    const m = /^([+−-])(\d+)$/.exec(String(gr.cost_other).trim()), n = (m[1] === '+' ? 1 : -1) * +m[2];
    return { kind: 'grant_loyalty', attached: true, loyalty: n, a: { kind: 'activated', cost: {}, effects: sub2, text: quoted(e.text || a.text) } };
  }
  // e2 (Ichormoon Gauntlet): 'Planeswalkers you control have "[0]: Proliferate" and "[−12]: Take an extra turn after this one."':
  // loyalty abilities (606) of each planeswalker its controller controls (Game#loyaltyAbilitiesOf, yours: no Aura)
  if (gr.kind === 'activated' && /^planeswalkers you control have "\[[+−-]?\d+\]: /.test(lc(a.text || '').trim()) && /^[+−-]?\d+$/.test(String(gr.cost_other || '').trim()) && !gr.cost_mana && !gr.cost_tap
    && /^\[[+−-]?\d+\]: /.test(String(e.text || '').trim()) && sub.length && sub.every(x => x && x.op !== 'grant_ability')) {
    if (e.condition) return null;
    const m = /^([+−-]?)(\d+)$/.exec(String(gr.cost_other).trim()), n = (m[1] === '−' || m[1] === '-' ? -1 : 1) * +m[2];
    return { kind: 'grant_loyalty', yours: true, loyalty: n, a: { kind: 'activated', cost: {}, effects: sub, text: String(e.text).trim() } };
  }
  if (gr.kind === 'activated' || gr.kind === 'mana') {
    const other = lc(gr.cost_other).trim();
    const sac = /^sacrifice (this|it)\b/.test(other);
    if (/\{q\}/i.test(gr.cost_mana || '')) return null;
    const mana = String(gr.cost_mana || '').replace(/\{T\}/gi, '').toUpperCase() || null;
    if (gr.kind === 'mana' || sub.every(x => x.op === 'add_mana')) {
      // a "Pay N life" cost (Forgotten Monument, Lithoform Blight): the option keeps its life (Game#sources alts, P9c)
      const lifeM = /^pay (\d+) life$/.exec(other);
      if (other && !sac && !lifeM) return null;
      const am = sub.find(x => x.op === 'add_mana');
      if (!am || mana) return null;
      // restricted mana (Nexos: "Spend this mana only on costs that contain {X}"): granted with the restriction read
      let only = null;
      if (sub.some(x => x.op === 'restriction') || /spend this mana only|can'?t be spent/.test(qt)) {
        const sp = RM.spend(RM.spendSentence(qt) || (sub.find(x => x.op === 'restriction') || {}).text || '');
        if (sp.unread || sp.freeze) return null;
        only = sp;
      }
      const k = RM.kindOf(am, qt), rd = am.rd || RM.read(am, qt);
      const n = am.n && am.n.kind === 'fixed' ? am.n.value : rd.n || 1;
      if (k !== 'fixed' && k !== 'any' && k !== 'identity' && k !== 'own_colours') return null;   // a granted "chosen colour" ability: not a plain grant
      const units = RM.units(k === 'fixed' ? rd : { colours: 'fixed', once: ['WUBRG'] }, n, {});
      // "…have '{T}: Add one mana of any of this creature's colors'" (Katilda): each creature's own colours (Game#sources).
      // (tap: the data's cost_tap, or the quoted cost when the data does not say: "Sacrifice this permanent: Add {B}{B}." has
      // no {T}, Basal Sliver: a summoning-sick or tapped Sliver still pays it)
      return units ? { kind: 'grant_mana', filter, attached, tap: gr.cost_tap != null ? gr.cost_tap !== false : !sac || /\{t\}/i.test(qt), sac, any: k !== 'fixed', anyColour: k === 'any', own: k === 'own_colours', oneColour: !!rd.oneColour, units, n, condition: cond, only, life: lifeM ? +lifeM[1] : 0 } : null;
    }
    // The cost and the timing are the activated reader's (read/activated.js), on the quoted words: what it cannot read,
    // or an ability the engine runs through a keyword path of its own, is not granted.
    const ab = abilityOf(gr, sub, e.text || a.text, undefined, def && (def.frontName || def.name));
    const ra = RA.read(ab, null);
    if (!ra || ra.unread || ra.elsewhere || ra.zone !== 'battlefield') return null;
    return { kind: 'grant_activated', filter, attached, cost: ab.cost, a: ab, effects: sub, text: e.text || a.text, condition: cond };
  }
  return null;
}

/**
 * Words the card data files as a granted ability that another part of the engine reads from the card itself: the grant
 * has nothing to give. `by` names who reads it.
 */
const ELSEWHERE = [
  // [pattern, who reads it, which words: 'cat' effect+ability run together, 'sp' with a space, 'first' the effect's or else the ability's]
  [/no maximum hand size/, 'no_max_hand', 'cat'],
  [/activate the loyalty abilities of planeswalkers you control twice each turn/, 'loyalty_twice', 'first'],
  [/creature cards? in your graveyard ha(s|ve) encore/, 'graveyard_keyword', 'first'],
  [/each player may play an additional land (?:on|during) each of their turns/, 'land_plays', 'sp'],
  [/creature cards in your graveyard have sneak|cast creature spells from your graveyard using their sneak abilities/, 'ninjutsu', 'sp'],
  [/^you may activate abilities of creatures you control as though those creatures had haste\.?$/, 'haste_abilities', 'first'],
  [/assigns combat damage equal to its toughness rather than its power|can attack as though they didn'?t have defender/, 'combat', 'first'],
  [/^can block creatures with landwalk abilities as though they didn'?t have those abilities$/, 'walk_ignore', 'first'],   // e3e415 (Street Savvy): Table#walkIgnored, a row checks it
  [/^\s*start your engines!?\s*(start your engines!?\s*)?$|if this card is in your opening hand[^.]*you may begin the game with|enchanted permanent is a colou?rless land with|^\{t\}: add \{c\}$|as you cascade, you may put a land card|nonartifact spells you cast have improvise|choose a background|^partner with\b/, 'card', 'sp'],
];
function elsewhereOf(e, a) {
  const et = lc(e.text), at = lc(a.text);
  if (/^start your engines!?$/.test(at.trim())) return 'speed';
  if (/^(choose a background|partner with [^.]+|partner)\.?$/.test((et || at).replace(/\s*\(.*$/, '').trim())) return 'deck_building';
  // "…have '{T}: Untap …during each other player's untap step'" (Urban Burgeoning): Game#_othersUntap, read/untap.js
  if ((e.sub || []).length && e.sub.every(x => x.op === 'untap' && x.rd && x.rd.form === 'step')) return 'untap_step';
  for (const [re, by, how] of ELSEWHERE) if (re.test(how === 'cat' ? et + at : how === 'sp' ? et + ' ' + at : (et || at).trim())) return by;
  return null;
}

/**
 * "<This permanent> has all activated abilities of <these cards>" (113.6, 607): the permanent itself has them while they
 * are where the words say. → def.inherits { zone, what (one word, the graveyard form), whats [types / subtypes], all
 * (every graveyard), whose, other, counter, legendary, notSameName } read by Game#inheritFrom; null when not read.
 * (Thranduil, Necrotic Ooze, Mirran Safehouse: graveyards; Dark Impostor, Patchwork Crawler, Myr Welder, Territory Forge:
 * cards exiled with it; Marvin, Experiment Kraj, Robaran Mercenaries: permanents; Conspicuous Snoop, Skill Borrower: the
 * top card of your library.)
 */
function inheritOf(at, def) {
  let t = lc(at).trim().replace(/\.$/, '').replace(/^[a-z' -]+ — /, '');   // (an ability word: "Prismatic Gallery — ", Trazyn)
  const nm = lc(def && (def.frontName || def.name)), first = nm.split(',')[0].trim();
  for (const n of [nm, first]) if (n) t = t.split(n).join('~');
  { const w = first.split(' ')[0]; if (w.length > 3) t = t.replace(new RegExp('\\b' + w.replace(/[^a-z]/g, '') + '\\b', 'g'), '~'); }   // a short name ("Trazyn")
  // T18: "Creatures you control with +1/+1 counters on them have all activated abilities of all creature cards exiled with ~"
  // (Agatha's Soul Cauldron): the holders are those creatures, not the source (Game#inheritSources)
  // (e2, Steward of the Harvest: "Creatures you control have all activated abilities of all land cards exiled with this creature":
  // every creature you control, the land cards')
  { const hm = /^creatures you control( with \+1\/\+1 counters on them)? have all activated abilities of all (creature|land) cards exiled with (?:~|this creature)$/.exec(t);
    if (hm) return { zone: 'exile', whats: [hm[2]], holders: Object.assign({ whose: 'you', types: ['creature'] }, hm[1] ? { counter: '+1/+1' } : {}) }; }
  // T190: "Foods you control have all activated abilities of all creature cards exiled with this creature" (Hazel's Brewmaster): the
  // holders are the permanents of that subtype you control (Game#inheritSources h.sub)
  { const hs = /^([a-z]+)s you control have all activated abilities of all creature cards exiled with (?:~|this creature)$/.exec(t);
    if (hs && SUBS().has(hs[1])) return { zone: 'exile', whats: ['creature'], holders: { whose: 'you', types: [], sub: hs[1] } }; }
  // T190 (Drana and Linvala): the spend-any sentence after it is the restriction effect's own (read/spend_any.js, Game#spendAnyFor)
  t = t.replace(/\. you may spend mana as though it were mana of any colou?r to activate those abilities$/, '');
  // trip3 (Locus of Enlightenment): "~ has each activated ability of the exiled cards used to craft it. You may activate each of those
  // abilities only once each turn." (702.167c: the cards its craft exiled, Game craftedWith; once: each inherited ability its own idx)
  if (/^(?:this (?:artifact|creature|permanent|land)|it|~) has each activated ability of the exiled cards used to craft it\. you may activate each of those abilities only once each turn$/.test(t)) return { zone: 'crafted', whats: null, once: true };
  // c5c34c (Koh, the Face Stealer): "~ has all activated and triggered abilities of the last chosen card": the card its "Pay 1 life:
  // Choose a creature card exiled with ~" chose last (obj.chosenCard, effects.js choose 'exiled_with_pick'), while it is still exiled
  // with ~ (Game#inheritFrom 'chosenCard'); its triggered abilities too (trig: Game#watchGrantRecs)
  if (/^~ has all activated and triggered abilities of the last chosen card$/.test(t)) return { zone: 'chosenCard', whats: null, trig: true };
  // T326 (Idris, Soul of the TARDIS): "~ has all activated and triggered abilities of the exiled card [and gets +X/+X, …]": the card its
  // imprint exiled (Game#inheritFrom 'exile': exiledWith / imprinted), its triggered abilities too (trig); the pump is the pump effect's
  if (/^(?:~|this creature) has all activated and triggered abilities of the exiled card(?: and gets \+x\/\+x, where x is the exiled card'?s mana value)?$/.test(t)) return { zone: 'exile', whats: null, trig: true };
  // trip3 (Nicol Bolas, Dragon-God): "~ has all loyalty abilities of all other planeswalkers on the battlefield.": anyone's
  // (Game#loyaltyAbilitiesOf inherits.loyalty)
  if (/^(?:~|this planeswalker) has all loyalty abilities of all other planeswalkers on the battlefield$/.test(t)) return { zone: 'battlefield', whats: ['planeswalker'], whose: 'any', other: true, loyalty: true };
  // T326 (Clandestine Chameleon): "~ has all abilities of ability stickers on other permanents you own and cards in your graveyard": no
  // player here brings a sticker sheet (read/attach.js, read/put_counter.js 'sticker'), so there is no ability sticker to have
  // (Game#inheritFrom 'stickers')
  if (/^(?:~|this creature) has all abilities of ability stickers on other permanents you own(?: and cards in your graveyard)?$/.test(t)) return { zone: 'stickers', whats: null };
  // e3e415 (Pin Collection): "Equipped creature … has all abilities of ability stickers on this Equipment": as above, none (no sheet)
  if (/^(?:equipped creature (?:gets \+\d+\/\+\d+ and )?)?has all abilities of ability stickers on this equipment$/.test(t)) return { zone: 'stickers', whats: null };
  let m = /^(?:as long as (.+?), )?(?:this (?:creature|artifact|permanent)|it|~) has all activated abilities of (.+)$/.exec(t);
  if (!m) return null;
  const cond = m[1] || null, src = m[2];
  const words = w => { const ws = w.split(/ or | and /).map(x => x.trim()); return ws.every(x => FLASH_TYPES.has(x) || x === 'land' || SUBS().has(x)) ? ws : null; };
  let x;
  if (cond && !/^(?:this (artifact|creature|permanent)|~) is on the battlefield$/.test(cond)) {
    // "As long as the top card of your library is a Goblin card / an artifact or creature card, … has all activated abilities of that card"
    const tm = /^the top card of your library is an? (.+?) card$/.exec(cond), ws = tm && words(tm[1]);
    if (!ws || src !== 'that card') return null;
    return { zone: 'top', whats: ws };
  }
  if ((x = /^all ([a-z]+) cards in (your graveyard|all graveyards)$/.exec(src)) && words(x[1])) return { zone: 'graveyard', what: x[1], whats: [x[1]], all: x[2] === 'all graveyards' };
  if ((x = /^all (?:([a-z]+) )?cards exiled with (?:it|this (?:creature|artifact|permanent)|~)$/.exec(src)) && (!x[1] || words(x[1]))) return { zone: 'exile', whats: x[1] ? [x[1]] : null };
  if (src === 'the exiled card') return { zone: 'exile', whats: null };
  // e2 (Rex, Cyber-Hound): "all cards in exile with brain counters on them": any player's exiled card with that counter, however it got there
  if ((x = /^all cards in exile with ([a-z]+) counters on them$/.exec(src))) return { zone: 'exile', whats: null, counter: x[1] };
  // T326 (Mairsil, the Pretender): "all cards you own in exile with cage counters on them", with "You may activate each of those
  // abilities only once each turn." after it (once: Game#activationWhy, each inherited ability its own idx)
  if ((x = /^all cards you own in exile with ([a-z]+) counters on them(\. you may activate each of those abilities only once each turn)?$/.exec(src))) return Object.assign({ zone: 'exile', whats: null, counter: x[1], own: true }, x[2] ? { once: true } : {});
  if (src === "creatures you control that don't have the same name as this creature") return { zone: 'battlefield', whats: ['creature'], whose: 'you', notSameName: true };
  if (src === 'each other creature with a +1/+1 counter on it') return { zone: 'battlefield', whats: ['creature'], whose: 'any', other: true, counter: '+1/+1' };
  // T326 (Scheming Fence): "the chosen permanent except for loyalty abilities": the one chosen as it entered (obj.chosenPerm; loyalty
  // abilities are not among def.activated)
  if (src === 'the chosen permanent except for loyalty abilities' && def && (require('./choose').enterChoices(def) || []).some(c => c && c.kind === 'nonland_perm')) return { zone: 'chosen', whats: null };
  if (src === 'all lands on the battlefield') return { zone: 'battlefield', whats: ['land'], whose: 'any' };   // T326 (Manascape Refractor): every player's lands (Game#inheritFrom)
  if (src === 'all lands your opponents control except mana abilities' || src === 'lands your opponents control except mana abilities') return { zone: 'battlefield', whats: ['land'], whose: 'opp', noMana: true };   // e3e415 (Sharkey, Tyrant of the Shire: Game#manaRecs noMana)
  if (src === 'all creatures your opponents control') return { zone: 'battlefield', whats: ['creature'], whose: 'opp' };   // T190: Drana and Linvala (Game#inheritFrom: the opponents' creatures)
  if (src === 'all legendary creatures you control') return { zone: 'battlefield', whats: ['creature'], whose: 'you', legendary: true, other: true };
  return null;
}

/** A static grant_ability effect → what Game#rules files, or null (unread). */
function staticOf(a, e, def) {
  const text = lc(e.text) + ' ' + lc(a.text);
  // T326 (Kasmina, Enigma Sage): "Each other planeswalker you control has the loyalty abilities of Kasmina.": each loyalty ability
  // this planeswalker has, on each other planeswalker you control (Game#loyaltyAbilitiesOf, ofSrc)
  { const nm = def && def.name ? lc(def.name) : null, short = nm ? nm.split(',')[0] : null;
    const m = /^each other planeswalker you control has the loyalty abilities of (.+?)\.?$/.exec(lc(a.text || '').trim());
    if (m && a.kind === 'static' && def && def.isPlaneswalker && (m[1] === '~' || m[1] === 'this planeswalker' || m[1] === nm || m[1] === short) && (def.loyaltyAbilities || []).length) return { kind: 'grant_loyalty', yours: true, other: true, ofSrc: true }; }
  let f = (e.target && e.target.object) || a.applies_to || {};
  // an emblem's group the data left out ('You get an emblem with "Swamps you control have \'{T}: Add {B}{B}{B}{B}.\'"', Liliana
  // of the Dark Realms): the group its words name, a subtype's plural, your permanents
  { const gm = !Object.keys(f).length && /\bemblem with "([a-z]+?)s you control have '/.exec(text);
    if (gm && SUBS().has(gm[1])) f = { sub: [gm[1].charAt(0).toUpperCase() + gm[1].slice(1)], controller: 'you', all: true }; }
  const types = (f.types || []).map(lc);
  // T32: the card's own keyword filed as a grant with no target and no other words ("Changeling" on Changeling Wayfinder): the
  // keyword's own part reads and plays it (def.keywords, cards.js KEYWORDS_MODELLED; changeling: def.changeling)
  { const kw = lc(a.text).trim().replace(/\.$/, '');
    if (!e.target && !a.applies_to && !e.text && def && def.keywords && def.keywords.has(kw) && lc(e.keyword) === kw && require('../cards').KEYWORDS_MODELLED.has(kw)) return { kind: 'own_keyword', kw }; }
  // T326: the same with its cost and the line as the effect's own text ("Ward {2}" on Edea, Possessed Sorceress): the keyword
  // part reads the cost from the card's keyword list
  { const full = lc(a.text).trim().replace(/\.$/, ''), kw = full.replace(/\s+(?:\{[^}]+\})+$/, '');
    if (kw !== full && !e.target && !a.applies_to && lc(e.text || '').trim().replace(/\.$/, '') === full && def && def.keywords && def.keywords.has(kw) && lc(e.keyword) === kw && require('../cards').KEYWORDS_MODELLED.has(kw)) return { kind: 'own_keyword', kw }; }
  // T213: the deck-building keyword's own line filed as a grant ("Partner—Character select", Leonardo, the Balance; 702.124):
  // the keyword is the card's (def.keywords, cards.js KEYWORDS_MOOT: nothing to do in play)
  { const kl = lc(a.text).replace(/\s*\([^)]*\)\s*$/, '').trim().replace(/\.$/, '');
    if (!e.target && def && def.keywords && def.keywords.has('partner') && /^partner(?:—[a-z' ]+)?$/.test(kl) && (!e.text || lc(e.text).trim() === kl)) return { kind: 'own_keyword', kw: 'partner' }; }
  // T305: "Partner with <name>" filed as a static grant (Pako, Arcane Retriever; 702.124j): the card's own keyword, read by
  // read/keyword.js and played by k7c.js (the enters trigger, def.partnerWith); nothing is granted
  { const kl = lc(a.text).replace(/\s*\([^)]*\)\s*$/, '').trim().replace(/\.$/, '');
    if (!e.target || (e.target.object && e.target.object.or_self && Object.keys(e.target.object).length === 1)) if (def && def.keywords && def.keywords.has('partner with') && lc(e.keyword) === 'partner with' && /^partner with [^.]+$/.test(kl) && def.partnerWith && lc(def.partnerWith) === kl.slice(13)) return { kind: 'own_keyword', kw: 'partner with' }; }
  // T213: a target tax granted to a group ('Creatures you control with flying have "Spells your opponents cast that target this
  // creature cost {2} more to cast."', Jubilant Skybonder): read/cost.js reads it as the card's own tax (Game targetCostRecs)
  if ((e.sub || []).length === 1 && e.sub[0] && e.sub[0].op === 'cost_increase') { let cr = null; try { cr = require('./cost').read(e.sub[0], a, def); } catch (_) { cr = null; } if (cr && !cr.unread && cr.scope === 'target' && e.rdBy === 'cost_increase') return { kind: 'read_elsewhere', by: 'cost_increase' }; }
  // T213: 'Equipped creature has … "You can't lose the game and your opponents can't win the game."' (Cloudsteel Kirin, 104.3a /
  // 104.2): the creature the card is attached to carries that static while it is attached; its controller is "you"
  // (Table#_cantStatic asks grants('grantCantLose'))
  if (/^(?:enchanted|equipped) creature$/.test(lc(f.text).trim()) && (e.sub || []).length && e.sub.every(x => x && (x.op === 'cant_lose' || (x.op === 'restriction' && /\bcan'?t win the game\b/i.test(String(x.text || '')))))) {
    const cl = require('./cant_lose').readClauses(lc(quoted(e.text || '')).trim().replace(/\.$/, ''));
    if (cl && !cl.turn && !cl.life0) {
      for (const x of e.sub) try { Object.defineProperty(x, 'rdBy', { value: 'grant_ability', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
      return { kind: 'grant_cantlose', attached: true, cl: { who: cl.who, noWin: cl.noWin, life0: false } };
    }
  }
  // "… has all activated abilities of …": def.inherits, Game#inheritFrom / grantedAbilities / manaRecs
  { const ih = def && inheritOf(a.text, def); if (ih) return { kind: 'inherit', inherit: ih }; }
  // "You may spend mana as though it were mana of any color [to …]" (Chromatic Orrery, Agatha's Soul Cauldron): read/spend_any.js,
  // Game#spendAnyFor (a rule of what may pay, not a granted ability)
  { const sp = require('./spend_any').read(e.text || a.text); if (sp && !sp.unread) return { kind: 'spend_any', spend: sp }; }
  // "[During your turn,] <kinds> cards in your graveyard have retrace / dredge N" (Six, Deeproot Historian, The Necrobloom;
  // 702.81, 702.52): a keyword the cards have where they are, read by Game#gyKw (castable 'retrace', live/legal.js, the AI's
  // graveyard casts, Game#draw's dredge)
  // trip3 (Pulmonic Sliver): 'All Slivers have "If this permanent would be put into a graveyard, you may put it on top of its owner's
  // library instead."': a replacement every Sliver on the battlefield has, any player's (614.1a; Game#move reads it as one leaves the
  // battlefield for a graveyard, its controller choosing). The quoted tuck is this grant's.
  { const tm = /^all ([a-z]+)s have "if this permanent would be put into a graveyard, you may put it on top of its owner'?s library instead\.?"\.?$/.exec(lc(a.text || '').trim());
    if (tm && SUBS().has(tm[1])) { for (const x of e.sub || []) try { Object.defineProperty(x, 'rdBy', { value: 'grant_ability', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
      return { kind: 'top_instead', sub: tm[1] }; } }
  { const gk = gyKwOf(a, e); if (gk) return gk; }
  // T326: "During your turn, each non-Lesson instant and sorcery card in your graveyard has flashback. The flashback cost is equal to
  // that card's mana cost." / "… each Lesson card in your graveyard has flashback {1}." (Iroh, Grand Lotus): Game#hasFlashback, the
  // cost Game#spellCost's (gyFlash)
  { const gf = gyFlashOf(a, e); if (gf) return gf; }
  // T305: "Each <kind> creature card in your graveyard has encore {X}, where X is its mana value" / "… has encore. Its encore
  // cost is equal to its mana cost" (702.141a; Sliver Gravemother, Graywater's Fixer, Wire Surgeons): Game#graveyardKeywordOptions
  { const ge = gyEncoreOf(a, e); if (ge) return ge; }
  // T326 (Young Deathclaws): "Each creature card in your graveyard has scavenge. The scavenge cost is equal to its mana cost." (Game#graveyardKeywordOptions)
  if (/^each creature card in your graveyard has scavenge\. the scavenge cost is equal to its mana cost$/.test(lc(a.text).replace(/\s*\([^)]*\)/g, '').trim().replace(/\.$/, ''))) return { kind: 'gy_scavenge', words: ['creature'] };
  // T18: "You have protection from each of your opponents" (Absolute Virtue, filed as a protection grant to you; 702.16j): the
  // player's protection, read by Game#playerProtFrom (no damage from what an opponent controls, no target, no enchanting)
  { const pm = !Object.keys(f).length && e.target && e.target.who === 'you' && lc(e.keyword) === 'protection' && /^you have protection from (each of your opponents)\.?$/.exec(lc(e.text || a.text).trim());
    if (pm) return { kind: 'player_prot', prot: pm[1] }; }
  // T326 (Glowcap Lantern): 'Equipped creature has "You may look at the top card of your library any time"': information only (the
  // card stays hidden from the other players; no choice of the game's changes), nothing for Game#rules to play
  if (/^you may look at the top card of your library any time\.?$/.test(lc(e.text || '').trim()) && (f.text ? /^(?:equipped|enchanted) creature$/.test(lc(f.text).trim()) : true)) return { kind: 'grant_info' };
  // T24: 'equipped creature has "Prevent all damage that would be dealt to this creature."' (Caduceus): a standing shield on the
  // host, read by read/prevent_damage.js grantedShield (def.rdPrev, prevent.js)
  if (require('./prevent_damage').grantedShield(e)) return { kind: 'grant_prevent', attached: true };   // (played by prevent.js standing, not Game#rules)
  // T24: 'Commander creatures you own have "This creature enters with an additional +1/+1 counter on it" and "Other creatures you
  // control enter with an additional +1/+1 counter on them."' (Master Chef): Game#entersExtras reads rules().grantEnters
  if (/^commander creatures you own$/.test(lc(f.text).trim())) { const q = lc(e.text).trim();
    if (/^this creature enters with an additional \+1\/\+1 counter on it\.?$/.test(q)) return { kind: 'grant_enters', which: 'self' };
    if (/^other creatures you control enter with an additional \+1\/\+1 counter on them\.?$/.test(q)) return { kind: 'grant_enters', which: 'other' }; }
  // T18: an Aura / Equipment's 'Enchanted creature has "You have no maximum hand size"' (Nerd Rage): the host's controller has
  // none while it is attached (Game#noMaxHand asks grants('grantNoMax'))
  if (/^you have no maximum hand size\.?$/.test(lc(e.text).trim()) && /^(?:enchanted|equipped) creature$/.test(lc(f.text).trim())) return { kind: 'grant_nomax', attached: true };
  // T18: "<Subtype> spells you cast have prowl {2}{R}" (Hunting Velociraptor, 702.76): Game#prowlCost reads rules().grantProwl
  { const pm = /^([a-z]+?)s? spells you cast have prowl ((?:\{[^}]+\})+)\.?$/.exec(lc(e.text || a.text).replace(/\s*\([^)]*\)/g, '').trim());
    if (pm && SUBS().has(pm[1])) return { kind: 'grant_prowl', sub: pm[1], cost: pm[2].toUpperCase() }; }
  if (require('./sacrifice_forced').END_TOKENS.test(lc(a.text || '').trim().replace(/\s+/g, ' '))) return { kind: 'end_nosac' };   // e2 (Zurgo): Game#sacProtected (read/sacrifice_forced.js endTokens)
  if (/^commander creatures you own have "room abilities of dungeons you own trigger an additional time\.?"\.?$/.test(lc(a.text || '').trim())) return { kind: 'read_elsewhere', by: 'room_cmdr' };   // e2 (Dungeon Delver): dungeons.js, a row checks it
  if (require('./cost').cmdrFirstOf(a.text)) return { kind: 'read_elsewhere', by: 'cmdr_first' };
  // T326 (Bewitching Leechcraft): "Enchanted creature has \"If this creature would untap during your untap step, remove a +1/+1 counter from
  // it instead. If you do, untap it.\"": Game#untapStep pays it (read/restriction.js untapPayEnch); the quoted parts are that rule's
  if (UNTAP_PAY.test(lc(a.text || '').trim())) { (function mark(l) { for (const x of l || []) { if (!x) continue; try { Object.defineProperty(x, 'rdBy', { value: 'grant_ability', enumerable: false, writable: true, configurable: true }); Object.defineProperty(x, 'rd', { value: { form: 'by', by: 'grant_ability' }, enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } mark(x.sub); } })(e && e.sub); return { kind: 'read_elsewhere', by: 'untap_pay' }; }
  if (SCION_DRAW.test(lc(a.text || '').trim())) { (function mark(l) { for (const x of l || []) { if (!x) continue; try { Object.defineProperty(x, 'rdBy', { value: 'grant_ability', enumerable: false, writable: true, configurable: true }); Object.defineProperty(x, 'rd', { value: { form: 'by', by: 'grant_ability' }, enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } mark(x.sub); } })(e && e.sub); return { kind: 'read_elsewhere', by: 'cmdr_draw' }; }   // c5c34c (Scion of Halaster): Game#draw, a row checks it   // c5c34c (Acolyte of Bahamut): Game#spellCost, a row checks it
  // Read where they apply: doubled room abilities (effects venture), Ranar's free foretell.
  if (/\bspells you cast have prowl \{|room abilities of dungeons you own trigger an additional time|the first card you foretell each turn costs \{0\}/.test(text)) return { kind: 'read_elsewhere', by: 'card' };
  let m = /play (an?|one|two|three|four) additional lands? on each of your turns/.exec(text);
  if (m) return { kind: 'extra_land', n: WORD_NUM[m[1]] || 1 };
  if (/creatures you control can boast twice during each of your turns rather than once/.test(text)) return { kind: 'read_elsewhere', by: 'boast' };   // Game#activatable (Birgi)
  {
    const ct = lc(e.condition && e.condition.text) + ' ' + text + ' ' + (e.sub || []).map(x => lc(x.text)).join(' ');
    if (/if a creature attacking causes a triggered ability of a permanent you control to trigger/.test(ct)) return { kind: 'attack_trigger_extra' };   // Isshin
    { const x = require('./trigger_cast_spell').extraOf(ct); if (x) return x; }   // Veyran (P29: read/trigger_cast_spell.js)
    // "If a triggered ability of a Shaman or another Wizard you control / equipped creature / a creature you control with
    // power 2 or less triggers, that ability triggers an additional time" (Harmonic Prodigy, Wizard's Staff, Delney).
    const sm = /if a triggered ability of (.+?) triggers, that ability triggers an additional time/.exec(lc(a.text) + ' ' + lc(e.text));
    if (sm) {
      const attached = /\b(equipped|enchanted) creature\b/.test(sm[1]);
      const base = Object.assign({}, a.applies_to || (e.target && e.target.object) || {});
      if (!attached && !base.types && !base.sub && !base.colors && !base.power_cmp) return null;
      if (base.text && (base.types || base.sub || base.colors || base.power_cmp)) delete base.text;
      delete base.all;
      return { kind: 'src_trigger_extra', attached, filter: attached ? null : base, another: /\banother\b/.test(sm[1]) };
    }
    // Panharmonicon's family is read by read/trigger_etb.js extraOf (what enters, whose).
    if (/entering(?: the battlefield)?(?: under your control)?(?: or leaving the battlefield)? causes a triggered ability of a permanent you control to trigger/.test(ct)) { const x = require('./trigger_etb').extraOf(ct); return x && !x.unread ? x : null; }
  }
  // T52: "This creature enters prepared." filed as an ability grant (Cheerful Osteomancer; 722.3a): Game#move prepares it as it
  // enters (cards.js def.entersPrepared), only a card with a prepare spell; the grant gives nothing more
  if (def && def.prepDef && def.entersPrepared && /^prepared$/.test(lc(e.keyword).trim()) && /^(?:this creature|~) enters prepared\.?$/.test(lc(e.text).trim())) return { kind: 'enters_prepared' };
  if (types.length === 1 && types[0] === 'land' && /\{t\}: add one mana of any colou?r/.test(text)) return { kind: 'lantern' };
  if ((f.sub || []).map(lc).includes('treasure') && /add two mana of any one colou?r/.test(text)) return { kind: 'treasure_double' };
  // Nothing a sorcery-speed pilot with no blockers to face can use.
  // standing combat permissions, as keyword flags on what has them (Game#continuous): "Enchanted creature can block any
  // number of creatures" (Entangler), "Enchanted Wall can attack as though it didn't have defender" (Animate Wall)
  // T52: under "As long as …" on the permanent itself (Platypus-Bear: "As long as there is a Lesson card in your graveyard, this
  // creature can attack as though it didn't have defender"): Game#rules files the flags with the condition, which the
  // condition reader answers (unread there: the lock's words:condition, and no flag)
  // (T326: the ability's own "this creature" (applies_to) with the condition, "As long as this creature is monstrous, it has reach
  // and can block an additional ninety-nine creatures each combat" (Hundred-Handed One))
  { const selfOnly = o => o && o.or_self && !o.types && !o.text;
    const ks = (!e.condition || (e.target && selfOnly(e.target.object)) || (!e.target && selfOnly(a.applies_to))) && combatKws(lc(e.text)); if (ks) return { kind: 'combat_kws', kws: ks, condition: e.condition || null }; }
  // "You may cast [artifact / Aura and Equipment / historic / colorless] spells as though they had flash" (Leyline of
  // Anticipation, Sigarda's Aid, Raff Capashen), "Any player may cast Sliver spells …" (Quick Sliver), "The first creature
  // spell you cast each turn … can be cast as though it had flash" (Radagast): a cast permission (Game#flashOk)
  { const cf = castFlashOf(lc(a.text)) || ((!/\b(as long as|if|during)\b/.test(lc(a.text)) || (e.condition && require('./branch').isRead(e.condition))) && castFlashOf(lc(e.text))); if (cf) return cf; }   // (T326 Kianne: under a condition the condition reader reads, Game#flashOk asks it)
  // T121: Aluren's flash, one permission with its free cast (read/restriction.js lock 'aluren', Game#spellCost): a cast permission
  // for creature spells up to that mana value, any player, only while that table rule holds and only for a spell cast that way
  { const al = /^any player may cast creature spells with mana value (\d+) or less without paying their mana costs and as though they had flash\.?$/.exec(lc(a.text).trim());
    if (al && /^as though they had flash$/.test(lc(e.text).trim())) return { kind: 'cast_flash', spellTypes: ['creature'], anyPlayer: true, firstEachTurn: false, mvMax: +al[1], withLock: 'aluren' }; }
  // (T282: a mana ability granted beside the ward in one sentence, 'has ward {2} and "{T}: Add …"' (Leyline Immersion): the ward
  // is the ward reader's; the quoted mana ability is this grant's own, read below)
  const wardBeside = e.granted && e.granted.kind === 'mana' && !/\bward\b/.test(lc(e.text));
  if ((/as though (it|they) had flash|any time you could cast an instant|can block an additional creature/.test(text) || (!wardBeside && /have "?ward|has "?ward/.test(text))) && !/\bemblem with '/.test(text)) return { kind: 'moot' };   // (T244: not an emblem a granted loyalty ability gives, Teferi's Talent)
  if (/nontoken creatures you control are forest lands in addition/.test(text)) return { kind: 'creature_forests' };   // Ashaya
  m = /each land is an? (plains|island|swamp|mountain|forest) in addition/.exec(text);
  if (m) return { kind: 'land_type', unit: { plains: 'W', island: 'U', swamp: 'B', mountain: 'R', forest: 'G' }[m[1]] };
  // The granted ability's shape and effects are structured: they are what is granted.
  if (e.granted) { const sg = structured(a, e, f, def); if (sg) return sg; }
  const attachedHere = () => /^(enchanted|equipped) /.test(text.trim()) || /\b(enchanted|equipped) (creature|land|permanent|artifact)\b/.test(lc(f.text));
  // A granted trigger whose shape the data left out: 'has "Whenever this creature attacks, create a Treasure token."'
  {
    const q = /(?:^|")\s*(?:has |have |gains? )?"?when(?:ever)? (?:this creature|this permanent|it) (attacks|dies|deals combat damage to a player(?: or planeswalker)?|deals damage to a player|enters|blocks)\b/.exec(lc(e.text) || '');
    if (q && e.sub && e.sub.length) {
      const attached = attachedHere();
      const filter = attached ? null : (Object.keys(f).length ? f : null);
      if (attached || filter) {
        const event = /^attacks/.test(q[1]) ? 'attack' : /^dies/.test(q[1]) ? 'dies' : /^deals combat/.test(q[1]) ? 'deal_combat_damage' : /^deals/.test(q[1]) ? 'deals_damage' : /^enters/.test(q[1]) ? 'etb' : 'block';
        return { kind: 'grant_trigger', filter, attached, event, rec: { granted: true, idx: 'gt', a: { trigger: { event, subject: { or_self: true }, controller_scope: 'you' }, effects: e.sub, text: e.text || a.text } } };
      }
    }
  }
  // A granted activated ability whose shape the data left out: 'have "{T}: Add {G}."' / 'have "{T}: Target player mills…"'.
  // The mana it adds is the add_mana reader's; any other effect must be the data's own (e.sub).
  m = /"?((?:\{[^}]+\}(?:, )?)+)(, sacrifice this (?:artifact|token|creature|permanent))?: ([^"]+?)\.?"?\s*$/.exec((lc(e.text) || lc(a.text)).replace(/\.?'"\s*$/, '"'));   // (an ability quoted inside an emblem's quotation: '…'")
  if (m) {
    const syms = m[1].match(/\{[^}]+\}/g) || [];
    const tap = syms.includes('{t}');
    const mana = syms.filter(x => x !== '{t}').join('').toUpperCase();
    if (syms.some(x => x === '{q}')) return null;
    const attached = attachedHere() || ATTACHED.test(lc(String(a.text || '').split('"')[0]));
    const filter = attached ? null : (Object.keys(f).length ? f : null);
    if (!attached && !filter) return null;
    const add = /^add (.+)$/.exec(m[3].trim());
    if (add && !mana) {
      const rd = RM.read({ mana: add[1] }, ''), k = rd.colours, n = rd.n || 1;
      if (k !== 'fixed' && k !== 'any' && k !== 'identity') return null;
      const units = RM.units(k === 'fixed' ? rd : { colours: 'fixed', once: ['WUBRG'] }, n, {});
      if (units) return { kind: 'grant_mana', filter, attached, tap, sac: !!m[2], any: k !== 'fixed', anyColour: k === 'any', oneColour: !!rd.oneColour, units, n };
      return null;
    }
    // T305: 'Enchanted land has "{T}: Create a 5/5 green Beast creature token with trample."' with the token on the grant itself
    // and no effect under it (Spawning Grounds): the one token its words name, made by the create_token part
    let sub = e.sub;
    if (!(sub && sub.length) && !m[2] && e.token && e.token.name && /^create an? [^,;.]+? tokens?(?: with [a-z]+(?:(?:,| and) [a-z]+)*)?$/.test(m[3].trim()) && !/\btokens\b/.test(m[3])) {
      sub = [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: e.token, target: { who: 'you' }, text: m[3].trim() }];
    }
    if (!m[2] && sub && sub.length && sub !== e.sub) {
      const ab = { kind: 'activated', cost: Object.assign({}, mana ? { mana } : {}, tap ? { tap: true } : {}), effects: sub, text: quoted(e.text || a.text) };
      const ra = RA.read(ab, null);
      if (!ra || ra.unread || ra.elsewhere) return null;
      return { kind: 'grant_activated', filter, attached, cost: ab.cost, a: ab, effects: sub, text: e.text || a.text };
    }
    if (!m[2] && e.sub && e.sub.length) {
      // T323: 'have haste and "{T}: …"' (Arlinn's emblem): the data nests the quoted ability as a grant_ability beside the
      // keyword grants; the ability's effects are that grant's own, and the keywords are static grants (kws, Game#continuous),
      // not effects of the tap ability (before: the tap ability "granted haste" and the creatures never had haste)
      const inner = e.sub.filter(x => x && x.op === 'grant_ability' && x.granted && x.granted.kind === 'activated' && x.sub && x.sub.length);
      const rest = e.sub.filter(x => !inner.includes(x));
      const nest = inner.length === 1 && rest.length > 0 && rest.every(x => x && x.op === 'grant_keyword' && x.keyword && !x.condition && !x.duration && !x.target);
      const effs = nest ? inner[0].sub : e.sub;
      const ab = { kind: 'activated', cost: Object.assign({}, mana ? { mana } : {}, tap ? { tap: true } : {}), effects: effs, text: quoted(e.text || a.text) };
      const ra = RA.read(ab, null);
      if (!ra || ra.unread || ra.elsewhere) return null;
      return Object.assign({ kind: 'grant_activated', filter, attached, cost: ab.cost, a: ab, effects: effs, text: e.text || a.text }, nest ? { kws: rest.map(x => String(x.keyword).toLowerCase()) } : {});
    }
  }
  const by = elsewhereOf(e, a);
  if (by) return { kind: 'read_elsewhere', by };
  return null;
}

/** A keyword granted to cards in your graveyard → { kind: 'gy_kw', kw, n, words, yourTurn } or null. */
function gyKwOf(a, e) {
  const t = lc(a.text).replace(/\s*\([^)]*\)/g, '').trim().replace(/\.$/, '');
  const m = /^(during your turn, )?([a-z ]+?) cards? in your graveyard ha(?:s|ve) (retrace|dredge (\d+))$/.exec(t);
  if (!m || !e.keyword || lc(e.keyword) !== m[3].split(' ')[0]) return null;
  const words = m[2].split(/ and | or /).map(w => w.trim());
  if (!words.every(w => w === 'nonland permanent' || w === 'land' || FLASH_TYPES.has(w) || SUBS().has(w))) return null;
  return { kind: 'gy_kw', kw: m[3].split(' ')[0], n: m[4] ? +m[4] : null, words, yourTurn: !!m[1] };
}
/** Flashback granted to cards in your graveyard → { kind: 'gy_flash', words, notSubs, cost: null (its mana cost) | '{..}', yourTurn } or null. */
function gyFlashOf(a, e) {
  const strip = x => lc(x).replace(/\s*\([^)]*\)/g, '').trim().replace(/\.$/, '');
  const ct = e.condition ? strip(e.condition.text) : '';
  if (ct && ct !== 'during your turn') return null;
  const t = strip(a.text).replace(/^during your turn, /, ''), yourTurn = /^during your turn, /.test(strip(a.text)) || ct === 'during your turn';
  const m = /^each ((?:non-?[a-z]+ )?)([a-z]+(?: and [a-z]+)?) cards? in your graveyard has flashback(?:\. the flashback cost is equal to (?:that card's|its) mana cost| ((?:\{[0-9wubrgc]\})+))$/.exec(t);
  if (!m || !yourTurn) return null;
  const not = m[1].trim().replace(/^non-?/, ''), words = m[2].split(' and ');
  if (not && !SUBS().has(not)) return null;
  if (!words.every(w => FLASH_TYPES.has(w) || SUBS().has(w))) return null;
  return { kind: 'gy_flash', words, notSubs: not ? [not] : [], cost: m[3] ? m[3].toUpperCase() : null, yourTurn };
}
/** Encore granted to creature cards in your graveyard → { kind: 'gy_encore', words, cost: 'mv' | 'mana_cost' } or null. */
function gyEncoreOf(a, e) {
  if (lc(e.keyword) !== 'encore') return null;
  const t = lc(a.text).replace(/\s*\([^)]*\)/g, '').trim().replace(/\.$/, '');
  const m = /^each ([a-z]+(?: [a-z]+)?) creature card in your graveyard has encore(?: \{x\}, where x is its mana value|\. its encore cost is equal to its mana cost)$/.exec(t);
  if (!m) return null;
  const words = m[1].split(' ');
  if (!words.every(w => w === 'outlaw' || FLASH_TYPES.has(w) || SUBS().has(w))) return null;
  return { kind: 'gy_encore', words, cost: /mana value$/.test(t) ? 'mv' : 'mana_cost' };
}
// c5c34c (Scion of Halaster): the commander's first-draw replacement (Game#draw cmdrDraw)
const UNTAP_PAY = /^enchanted creature has "if this creature would untap during your untap step, remove an? [+-]\d+\/[+-]\d+ counter from it instead\. if you do, untap it\.?"\.?(?: \(otherwise, it doesn'?t untap\.\))?$/;
const SCION_DRAW = /^commander creatures you own have "the first time you would draw a card each turn, instead look at the top two cards of your library\. put one of them into your graveyard and the other back on top of your library\. then draw a card\.?"\.?$/;
const FLASH_TYPES = new Set(['creature', 'noncreature', 'artifact', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle', 'colorless', 'historic']);
let _SUBS = null; const SUBS = () => _SUBS || (_SUBS = new Set(require('../subtypes.json').map(x => String(x).toLowerCase())));
/** A standing permission to cast spells as though they had flash → { kind: 'cast_flash', spellTypes, anyPlayer, firstEachTurn } or null. */
function castFlashOf(t) {
  t = String(t || '').trim().replace(/\.$/, '').replace(/^((?:any player|you) may cast [a-z]+) spells and ([a-z]+) spells as though/, '$1 and $2 spells as though');   // T121: "Dragon spells and artifact spells" (Renari)
  let m = /^(any player|you) may cast (?:([a-z]+(?: and [a-z]+)*) )?spells as though they had flash$/.exec(t), first = false;
  if (!m) { m = /^the first ([a-z]+) spell you cast each turn costs \{\d+\} less to cast and can be cast as though it had flash$/.exec(t); if (m) { m = [m[0], 'you', m[1]]; first = true; } }
  if (!m) return null;
  const ws = m[2] ? m[2].split(' and ').map(w => (FLASH_TYPES.has(w) ? w : w.replace(/s$/, ''))) : null;
  if (ws && !ws.every(w => FLASH_TYPES.has(w) || SUBS().has(w))) return null;
  return { kind: 'cast_flash', spellTypes: ws, anyPlayer: m[1] === 'any player', firstEachTurn: first };
}
const BLOCK_N = { an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, 'ninety-nine': 99 };
/** The combat-permission flags these words give, each clause read; null when any clause is something else. */
function combatKws(text) {
  const t = lc(text).trim().replace(/\.$/, '').replace(/^(that|this|target) creature /, '').replace(/^it /, '');
  if (!t) return null;
  const out = [];
  for (const c0 of t.split(/,? and (?=can |assigns )/)) {
    let m; const c = c0.replace(/^can block an additional (two|three|four|five|six|seven|ninety-nine) creatures\b/, 'can block $1 additional creatures');   // "an additional seven creatures" (Watcher in the Web)
    if (/^can attack (this turn )?as though it didn'?t have defender$/.test(c)) out.push('defender_ok');
    else if (/^assigns combat damage equal to its toughness rather than its power( this turn)?$/.test(c)) out.push('by_toughness');
    else if (/^can block any number of creatures( this turn| each combat)?$/.test(c)) out.push('block_any');
    else if (/^creatures dealt damage by this creature this turn can'?t be regenerated this turn$/.test(c)) out.push('hurt_no_regen');   // e3e415 (Bone Shaman): Game#noteDamage
    else if (/^you may have (?:this|that) creature assign its combat damage as though it weren'?t blocked$/.test(c)) out.push('as_unblocked');   // P54j (Proud Wildbonder); T99 "For each non-Human creature you control, you may have that creature …" (Zilortha: the grant's filter names the creatures)
    else if ((m = /^can block (?:up to )?(an|one|two|three|four|five|six|seven|ninety-nine) additional creatures?( this turn| each combat)?$/.exec(c))) out.push('extra_block:' + BLOCK_N[m[1]]);
    else return null;
  }
  return out;
}
// a turn trigger's head whose whose-ness is in the words: whose events it hears (Game#_emit controller_scope)
// T30: "whenever a Kraken, Leviathan, Merfolk, Octopus, or Serpent attacks": any player's creature of those kinds (no "you control")
const ATTACK_HEAD = /^whenever an? [a-z]+(?:, [a-z]+)*,? (?:or [a-z]+ )?attacks,/i;
// T305: "Until end of turn, whenever a creature an opponent controls blocks, …" (Benefactor's Draught): the opponents' blockers,
// heard by the player's temporary trigger (controller_scope 'opponent'; read/trigger_block.js reads the head)
const OPP_BLOCK_HEAD = /^whenever a creature an opponent controls blocks, /i;
const SCOPE_HEAD = /^whenever (a player|an opponent|a creature an opponent controls|you) /i;
/** "Creatures you control get +N/+N[ and have <keyword>[ and <keyword>]]." → the pump and keyword effects, or null. */
function groupStatic(words) {
  // (T326 batch 12: "… of the chosen type …", Oko, Shadowmoor Scion's emblem: the type chosen as it resolves, effects.js emblem chosenType)
  const m = /^creatures you control( of the chosen type)? get \+(\d+)\/\+(\d+)(?: and have ([a-z ,]+?))?\.?$/.exec(lc(words).trim());
  if (!m) return null;
  const chosen = !!m[1]; m.splice(1, 1);
  const tg = () => ({ who: 'you', object: Object.assign({ types: ['creature'], controller: 'you', all: true }, chosen ? { chosenSub: true } : {}) });
  const out = [{ op: 'pump', pump: { p: +m[1], t: +m[2] }, target: tg() }];
  for (const k of m[3] ? m[3].split(/, and |, | and /) : []) { if (!/^(flying|trample|haste|vigilance|lifelink|deathtouch|menace|reach|first strike|double strike|indestructible|hexproof)$/.test(k.trim())) return null; out.push({ op: 'grant_keyword', keyword: k.trim(), target: tg() }); }
  return out;
}
const DMG_HEARD = new Set(['deal_combat_damage', 'deals_damage', 'dealt_damage']);
const TEXT_HEARD = new Set(['etb', 'dies', 'ltb', 'put_into_graveyard', 'sacrifice']);
// T286 (611.2a): kw_now / static_now given by a one-shot ability that names no duration hold for good (rd.lasting)
const lastingOf = (e, a) => (require('./grant_keyword').lasting(e, a) ? { lasting: true } : {});
const untilOf = e => (e.duration === 'permanent' || e.duration === 'while_condition' ? 'permanent' : e.duration === 'until_your_next_turn' ? 'next_turn' : 'eot');
// T18: Teferi, Temporal Archmage's emblem (Game#instantLoyalty; live/legal.js offers loyalty abilities at instant speed)
const INSTANT_LOYALTY = /^you may activate loyalty abilities of planeswalkers you control on any player'?s turn any time you could cast an instant\.?$/i;
const instantLoyalty = t => INSTANT_LOYALTY.test(String(t || '').trim());
// (T326 Teferi, Who Slows the Sunset: "Untap all permanents you control during each opponent's untap step" (Game#_othersUntap) and "You
// draw a card during each opponent's draw step" (Game#_othersDraw): read from the emblem's words)
const EMBLEMS_READ = [/^untap all permanents you control during each opponent'?s untap step\.?$/i, /^you draw a card during each opponent'?s draw step\.?$/i, /^you may cast spells from your hand without paying their mana costs\.?$/i, /^instant and sorcery spells you cast have storm\.?/i, /^you have no maximum hand size\.?$/i, INSTANT_LOYALTY];
const DRAW_WATCH = /^whenever either of those creatures deals combat damage, you draw a card\.?$/i;

/** A granted mana ability's sacrifice cost is the permanent itself ("Sacrifice this land / artifact / creature"): Game#sources
 *  pays it as a printed one (an option apart, oneShot). Any other sacrifice is an outlet the granted ability does not get. */
const sacThis = (ab, text) => /^\{t\}, sacrifice this (?:land|artifact|creature|permanent|token)$|^sacrifice this (?:land|artifact|creature|permanent|token)$/.test(lc(String(text || '').split(':')[0]).trim()) && (!ab.cost.sacrifice || typeof ab.cost.sacrifice !== 'object' || !(ab.cost.sacrifice.types || ab.cost.sacrifice.sub) || /^this\b/i.test(ab.cost.sacrifice.text || ''));
/** T24: an emblem's 'You may [play lands and ]cast <kinds> spells from your graveyard[. If a spell cast this way …, exile it
 *  instead]' → the play_from_zone statics it is (lands_from_graveyard, cast_from graveyard), or null. */
function emblemGyPerms(text) {
  const t = String(text || '').trim(), lm = /^you may play lands and (cast .*)$/i.exec(t);
  const parts = lm ? ['You may play lands from your graveyard.', 'You may ' + lm[1]] : [t];
  const R = require('../rules'), out = [];
  for (const x of parts) { const e2 = { op: 'play_from_zone', text: x }, k = R.classifyStatic({ a: { kind: 'static', effects: [e2], text: x } }, e2);
    if (!k || !((k.kind === 'cast_from' && k.zone === 'graveyard' && !k.once) || (k.kind === 'lands_from_graveyard' && !k.once))) return null;
    out.push({ op: 'play_from_zone', text: x }); }
  return out;
}
function emblemLinkedPerm(text, def) {
  const m = /^you may play cards exiled with (.+?), and you may spend mana as though it were mana of any colou?r to cast those spells\.?$/i.exec(String(text || '').trim());
  if (!m || !def) return null;
  const names = new Set([def.name, def.frontName, def.faceName].concat(String(def.name || '').split(' // ')).filter(Boolean).map(x => lc(x)));
  if (!names.has(lc(m[1]))) return null;
  const x = 'You may play cards exiled with ~, and you may spend mana as though it were mana of any color to cast those spells.';
  const e2 = { op: 'play_from_zone', zone_from: 'exile', text: x }, k = require('../rules').classifyStatic({ a: { kind: 'static', effects: [e2], text: x } }, e2);
  return k && k.kind === 'cast_from' && k.zone === 'exile_with' && k.anyMana && k.lands ? [e2] : null;
}
/** A grant_ability effect that resolves → { form, … } or null (unread). */
// T326 (Uvilda, Dean of Perfection): a card exiled with counters that gains "At the beginning of your upkeep, if this card is exiled,
// remove a <kind> counter from it" and "When the last <kind> counter is removed from this card, if it's exiled, you may cast it. It
// costs {N} less to cast this way." (effects.js exile_tick / exile_tick_cast; Game#suspendUpkeep, Game#tickCast)
const TICK_UP = /^at the beginning of your upkeep, if this card is exiled, remove an? ([a-z]+) counter from it\.?$/;
const TICK_CAST = /^when the last ([a-z]+) counter is removed from this card, if it's exiled, you may cast it\. it costs \{(\d+)\} less to cast this way\.?$/;
function formOf(a, e, def) {
  const text = String(e.text || ''), at = String((a && a.text) || ''), gr = e.granted, sub = e.sub || [];
  // trip3 (Delif's Cone): "This turn, when target creature you control attacks and isn't blocked, you may gain life equal to its power. If
  // you do, it assigns no combat damage this turn.": a delayed trigger of that creature, this turn, once (Game#combat unblockedOnce); the
  // gain and the restriction under it run then (their own readers)
  if (/^when target creature you control attacks and isn't blocked, you may gain life equal to its power\. if you do, it assigns no combat damage this turn\.?$/.test(lc(text).trim()) && gr && gr.kind === 'triggered' && gr.event === 'unblocked' && untilOf(e) === 'eot' && sub.length) return { form: 'unblocked_once' };
  // c5c34c (Delif's Cube): "This turn, when target creature you control attacks and isn't blocked, it assigns no combat damage this turn and
  // you put a cube counter on this artifact.": the same delayed trigger; its source this artifact (the counter's), "it" that creature
  if (/^this turn, when target creature you control attacks and isn't blocked, it assigns no combat damage this turn and you put a cube counter on this artifact\.?$/.test(lc(text).trim()) && gr && gr.kind === 'triggered' && gr.event === 'unblocked' && untilOf(e) === 'eot' && sub.length === 2) return { form: 'unblocked_once', srcIsGranter: true };
  // trip3 (Cosima, God of the Voyage): '… you may exile Cosima. If you do, it gains "Whenever a land you control enters, if Cosima is
  // exiled, you may put a voyage counter on it. If you don't, return Cosima to the battlefield with X +1/+1 counters on it and draw X
  // cards, where X is the number of voyage counters on it."': the exiled card's own landfall (Game#_emit exLandfall, effects.js
  // ex_landfall); every effect under the grant is this reading's (rdBy)
  { const nm = lc(def && (def.frontName || def.name) || '').split(' // ')[0], sh = nm.split(',')[0].trim();
    const q = lc(quoted(text) || text).trim().split(nm).join('~').split(sh).join('~');
    const m = /^whenever a land you control enters, if ~ is exiled, you may put an? ([a-z]+) counter on it\. if you don'?t, return ~ to the battlefield with x \+1\/\+1 counters on it and draw x cards, where x is the number of \1 counters on it\.?$/.exec(q);
    if (m && gr && gr.kind === 'triggered' && e.target && e.target.object && e.target.object.or_self) {
      const walk = xs => { for (const x of xs || []) { if (!x || typeof x !== 'object') continue; try { Object.defineProperty(x, 'rdBy', { value: 'grant_ability', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ } walk(x.sub); walk(x.effects); } };
      walk(sub);
      return { form: 'ex_landfall', kind: m[1] };
    } }
  // trip3 (Sokrates, Athenian Teacher): 'Until end of turn, target creature gains "If this creature would deal combat damage to a player,
  // prevent that damage. This creature's controller and that player each draw half that many cards, rounded down."': a turn shield on
  // the damage that creature deals to players (prevent.js, rider 'draw_half_both'); the prevention and the draw under it are this
  // reading's (rdBy)
  if (/^if this creature would deal combat damage to a player, prevent that damage\. this creature's controller and that player each draw half that many cards, rounded down\.?$/.test(lc(quoted(text) || text).trim()) && untilOf(e) === 'eot' && sub.length && sub.every(x => x && (x.op === 'prevent_damage' || x.op === 'draw'))) {
    for (const x of sub) try { Object.defineProperty(x, 'rdBy', { value: 'grant_ability', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
    return { form: 'pv_shield', pv: { form: 'turn', combat: true, amount: 'all', to: { k: 'players' }, from: { target: true }, then: { k: 'draw_half_both' } } };
  }
  { const q = lc(quoted(text)).trim(), u = TICK_UP.exec(q), c = TICK_CAST.exec(q);
    if (u) return { form: 'exile_tick', kind: u[1] };
    if (c) return { form: 'exile_tick_cast', kind: c[1], less: +c[2] };
    // trip3 (Alaundo the Seer): "When the last time counter is removed from this card, if it's exiled, you may cast it without paying
    // its mana cost. If you cast a creature spell this way, it gains haste until end of turn." (Game#tickCast free, castHasteKey)
    if (/^when the last ([a-z]+) counter is removed from this card, if it's exiled, you may cast it without paying its mana cost\. if you cast a creature spell this way, it gains haste until end of turn\.?$/.test(q)) {
      for (const x of sub) if (x && (x.op === 'play_from_zone' || x.op === 'grant_keyword')) try { Object.defineProperty(x, 'rdBy', { value: 'grant_ability', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
      return { form: 'exile_tick_cast', kind: /^when the last ([a-z]+)/.exec(q)[1], less: 0, free: true, haste: true };
    }
    // trip3 (Q, Stacking the Deck): the card just exiled gains "Exile a card from your hand: Create a copy of this card. You may
    // cast the copy. Activate only during your turn and only if this card is exiled." (effects.js exile_copy; Game#exileCopyAct)
    if (/^exile a card from your hand: create a copy of this card\. you may cast the copy\. activate only during your turn and only if this card is exiled\.?$/.test(q)) { for (const x of sub) if (x && (x.op === 'copy_spell' || x.op === 'play_from_zone')) try { Object.defineProperty(x, 'rdBy', { value: 'grant_ability', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ } return { form: 'exile_copy' }; } }
  const obj = (e.target && e.target.object) || null;
  const kw = lc(e.keyword).trim();
  // c5c34c (Builder's Talent): "{W}: Level 2" whose data files the next level's ability as a grant: gaining the level is cards.js's
  // (rec.levelUp, a level counter effect in its place), the level's own ability is the card's next record (rec.minLevel)
  if (a && a.kind === 'activated' && /^(?:\{[^}]+\})+: level (\d+)\.?$/i.test(at.trim()) && /^level \d+$/i.test(text.trim())) return { form: 'by', by: 'class_level' };
  // trip3 (Havengul Lich): "You may cast target creature card in a graveyard this turn. When you cast it this turn, this creature
  // gains all activated abilities of that card until end of turn.": a delayed trigger on that card's cast this turn (Game#cast
  // castGrantActs); the condition is its head
  if (a && e.condition && /^when you cast it this turn$/i.test(String(e.condition.text || '').trim()) && /^this creature gains all activated abilities of that card until end of turn\.?$/i.test(text.trim())) {
    const L = listOf(a.effects, []), pv = L[L.indexOf(e) - 1];
    if (pv && pv.op === 'play_from_zone' && /^you may cast target creature card in a graveyard this turn\.?$/i.test(String(pv.text || '').trim())) return { form: 'cast_copy_acts', condRead: true };
  }
  // trip3 (Lukka, Coppercoat Outcast): "Exile the top three cards of your library. Creature cards exiled this way gain "You may cast
  // this card from exile as long as you control a Lukka planeswalker."": each creature card of those, while the condition holds
  // (effects.js exile_cast_if each)
  if (a && /\bexile the top [a-z]+ cards of your library\. creature cards exiled this way gain "you may cast this card from exile as long as you control an? [a-z]+ planeswalker\.?"/.test(lc(at))
    && sub.length === 1 && sub[0].op === 'play_from_zone' && sub[0].condition && require('./branch').read(sub[0].condition).k === 'control') return { form: 'exile_cast_if', cond: sub[0].condition, each: 'creature' };
  // c5c34c (Monk Class, level 3): "exile the top card of your library. For as long as it remains exiled, it has "You may cast this
  // card from exile as long as you've cast another spell this turn."": the card just exiled may be cast while it stays exiled, the
  // condition asked each time (effects.js exile_cast_if: o.playWhen, Game#exilePlayable)
  if (a && a.kind === 'triggered' && obj && obj.zone === 'exile' && e.duration === 'while_condition' && /\bfor as long as it remains exiled, it has "you may cast this card from exile as long as you'?ve cast another spell this turn\.?"/.test(lc(at))
    && sub.length === 1 && sub[0].op === 'play_from_zone' && sub[0].condition && require('./branch').read(sub[0].condition).k === 'turn') return { form: 'exile_cast_if', cond: sub[0].condition };
  // "target attacking creature without flying gains flying until end of turn" filed as an ability grant with the keyword and no
  // words of its own (Landroval, Horizon Witness): the keyword grant's (effects.js kw_now -> grant_keyword)
  if (/^(?:flying|trample|haste|vigilance|lifelink|deathtouch|first strike|double strike|menace|reach|hexproof|indestructible)$/.test(kw) && !text.trim() && !gr && !sub.length && e.duration === 'eot' && !e.condition && obj && e.target && e.target.n_targets === 1) return { form: 'kw_now', kws: [kw] };
  // T52: "this creature / it becomes prepared" filed as an ability grant with the keyword Prepared (Eccentric Pestfinder,
  // Encouraging Aviator, Striding Shotcaller; 722.3a): the source becomes prepared (effects.js prepareSelf), only a card with
  // a prepare spell (def.prepDef)
  if (/^prepared$/.test(kw) && def && def.prepDef && /^(?:it|this creature|~) becomes prepared\.?$/i.test(text.trim()) && (!obj || (obj.or_self && !obj.types && !obj.text))) return { form: 'prepare_self' };
  // T180: the Treasure mana ability a "becomes a Treasure artifact with "…" and loses all other card types and abilities"
  // sentence gives (Vraska, Betrayal's Sting): read and given by change_type (sp.treasure, layers.js tokenMana)
  // T326 (The Irencrag): the quoted ability a "become … Equipment … it gains equip {N} and "…" and loses all other abilities" change gives:
  // the new shape's text (read/change_type.js sp.gains)
  { const q = quoted(text).trim(); if (q && ((a && a.effects) || []).some(x => { if (!x || x === e || x.op !== 'change_type') return false; const r = require('./change_type').read(x, a, def); return !!(r && r.sp && typeof r.sp.gains === 'string' && r.sp.gains.split('\n').some(l => l.replace(/\.$/, '') === q.replace(/\.$/, ''))); })) return { form: 'by', by: 'change_type' }; }
  if (/^\{t\}, sacrifice this (?:artifact|token): add one mana of any color\.?$/i.test(quoted(text).trim()) && ((a && a.effects) || []).some(x => x && x !== e && x.op === 'change_type' && x.rd && x.rd.sp && x.rd.sp.treasure)) return { form: 'by', by: 'change_type' };
  // T326: "gain control of target … until the end of your next turn. It gains "This permanent can't be sacrificed" until the end
  // of your next turn." (Stilt-Man): the permanent the effect before it took, can't be sacrificed for that long (Game#sacProtected)
  if (/^this permanent can'?t be sacrificed\.?$/i.test(quoted(text).trim()) && obj && /^it$/i.test(String(obj.text || '').trim()) && /\bit gains "this permanent can'?t be sacrificed" until the end of your next turn\b/i.test(at)) return { form: 'no_sac', dur: 'your_next' };
  // T326 (Jon Irenicus, Shattered One): "It's goaded for the rest of the game and it gains "This creature can't be sacrificed."": for good
  if (/^this creature can'?t be sacrificed\.?$/i.test(quoted(text).trim() || text.trim()) && obj && /^it$/i.test(String(obj.text || '').trim()) && /\bit'?s goaded for the rest of the game and it gains "this creature can'?t be sacrificed\.?"/i.test(at)) return { form: 'no_sac', dur: 'perm' };
  if (DRAW_WATCH.test(text.trim()) && obj) return { form: 'draw_watch', n: (e.target && e.target.n_targets) || 2 };
  // T37: a trigger's "until your next turn, if a source would deal damage to that player or a permanent that player controls, it
  // deals double that damage instead" (Lightning, Army of One's stagger): a damage replacement held by this player until their
  // next turn (Game#modDamage turnDamageMods, to 'that_side': the player the trigger names, m.that)
  if (a && a.kind === 'triggered' && gr && gr.kind === 'replacement' && sub.length === 1 && sub[0].op === 'damage' && e.duration === 'until_your_next_turn') {
    const q = /^if (?:a|any) source would deal damage to that player or a permanent that player controls, it deals (double|triple) that damage instead\.?$/i.exec(text.trim());
    if (q) return { form: 'that_damage_mod', mod: { mult: lc(q[1]) === 'triple' ? 3 : 2, add: 0, to: 'that_side', src: {}, turn: 'next' } };
  }
  // T326 (Outmaneuver): "X target blocked creatures assign their combat damage this turn as though they weren't blocked": not a may
  // (510.1c): the flag as_unblocked_must on each target this turn (Table#duel)
  { const q = /^(x|one|two|three|\d+) target blocked creatures? assigns? (?:its|their) combat damage this turn as though (?:it|they) weren'?t blocked\.?$/i.exec(String(text || '').trim());
    if (q && e && e.target) return { form: 'as_unblocked_targets', n: lc(q[1]) === 'x' ? 'x' : ({ one: 1, two: 2, three: 3 })[lc(q[1])] || +q[1] }; }
  // T326 batch 12: "Each time target permanent would deal damage to a permanent or player this turn, it deals double that damage to
  // that permanent or player instead." (Overblaze): a damage replacement this turn about the permanent chosen (Game#modDamage
  // turnDamageMods, src.thatObj, to 'any')
  if (gr && gr.kind === 'replacement' && !sub.length && e.duration === 'eot' && e.target && e.target.n_targets === 1 && /^each time target (permanent|creature) would deal damage to a permanent or player this turn, it deals (double|triple) that damage to that permanent or player instead\.?$/i.test(text.trim())) {
    const q = /^each time target (permanent|creature) would deal damage to a permanent or player this turn, it deals (double|triple)/i.exec(text.trim());
    return { form: 'target_damage_mod', anyPerm: lc(q[1]) === 'permanent', mod: { mult: lc(q[2]) === 'triple' ? 3 : 2, add: 0, to: 'any', src: { thatObj: true }, turn: 'eot' } };
  }
  // e2: "Choose target creature. Until your next turn, if that creature would deal combat damage to one of your opponents, it deals
  // triple that damage to that player instead." (Jeska, Thrice Reborn): a damage replacement held until your next turn about the
  // chosen creature (Game#modDamage turnDamageMods, src.thatObj: m.srcObj)
  if (gr && gr.kind === 'replacement' && sub.length === 1 && sub[0].op === 'damage' && e.duration === 'until_your_next_turn' && e.target && e.target.n_targets === 1) {
    const q = /^if that creature would deal (combat )?damage to (?:one of your opponents|an opponent), it deals (double|triple) that damage to that player instead\.?$/i.exec(text.trim());
    if (q) return { form: 'target_damage_mod', mod: { mult: lc(q[2]) === 'triple' ? 3 : 2, add: 0, to: 'opp', src: { thatObj: true }, combat: !!q[1], turn: 'next' } };
  }
  // T30: the quoted ability of a clone's "enter as a copy of …, except it has "…"" (Estrid's Invocation's upkeep flicker): part
  // of the copy's copiable values (707.9a), built by Game#_entered from the clone's except.abilities (read/copy_permanent.js);
  // only where the clone reading holds these words, so nothing is claimed that the copy will not get
  if (a && a.kind === 'replacement' && /\bas a copy of\b[^"]*\bexcept\b[^"]*\bit has "/i.test(at)) {
    const nq = s => lc(s).replace(/[.\s]+$/, '').replace(/\s+/g, ' ').trim();
    const cl = (a.effects || []).find(x => x && x.op === 'clone'), ex = cl && cl.rd && cl.rd.except;
    if (ex && (ex.abilities || []).some(q => nq(q) === nq(text))) return { form: 'clone_except', by: 'copy_permanent' };
  }
  // T234: the same for "becomes a copy of …, except it's 1/4 and has "…"" on a permanent already on the battlefield (Cephalid
  // Facetaker): the quoted ability is the copy's (707.9b, effects.js exceptDef from the copy's rd.except.abilities), not a grant
  if (a && (a.kind === 'triggered' || a.kind === 'activated') && /\bbecomes? a copy of\b[^"]*\bexcept\b[^"]*\bhas "/i.test(at)) {
    const nq = s => lc(s).replace(/[.\s]+$/, '').replace(/\s+/g, ' ').trim();
    const cl = (a.effects || []).find(x => x && (x.op === 'clone' || x.op === 'copy_permanent'));
    const r = cl && require('./copy_permanent').of(cl, a, def), ex = r && !r.unread && r.form === 'become' && r.except;
    if (ex && (ex.abilities || []).some(q => nq(q) === nq(text))) return { form: 'by', by: 'copy_permanent' };
  }
  // T171: "Counter target spell. If the spell is countered this way, exile it with three time counters on it instead … If it
  // doesn't have suspend, it gains suspend" (Delay), filed as an ability grant: the keyword grant's card_suspend (702.62b; the
  // card the counter just exiled: effects.js, Game#hasSuspend)
  if (/^it gains suspend\.?$/i.test(text.trim()) && /\bexile (?:it|that card) with (?:\w+) time counters? on it\b/i.test(at) && (!e.condition || /^if (?:it|that card|the exiled card) doesn'?t have suspend$/i.test(String(e.condition.text || '').trim()))) return { form: 'card_suspend', condRead: true };   // (its "if it doesn't have suspend": the handler, Game#hasSuspend)
  // T213: the same words with the keyword named and no words of its own: "Put N time counters on it / the exiled card. If it
  // doesn't have suspend, it gains suspend." (Jhoira of the Ghitu, The Tenth Doctor): the card just exiled (effects.js; Jhoira's
  // cost exile: Game#activate suspendIt)
  if (kw === 'suspend' && !text.trim() && !gr && /\bput (?:\w+) time counters? on (?:it|the exiled card|that card)\. if (?:it|that card) doesn'?t have suspend, it gains suspend\b/i.test(at)) return { form: 'card_suspend', condRead: true };
  // T24: "Whenever you cast an instant spell from your hand, it gains rebound" (Ojer Pakpatiq, filed as an ability grant; 702.88):
  // the spell cast has rebound as it resolves (effects spellGains, Game#resolve)
  if (/^(?:it|that spell) gains rebound\.?$/i.test(text.trim()) && require('./grant_keyword').SPELL_GAINS.test(lc(at).replace(/\s*\([^)]*\)/g, '').trim())) return { form: 'spell_gains', kw: 'rebound' };
  // Combat permissions granted until end of turn, given as the keyword flags combat reads (Game#defenderMayAttack,
  // Game#combatPower, Table#blockLimit): "can attack this turn as though it didn't have defender" (Walking Wall), "assigns
  // combat damage equal to its toughness rather than its power" (Bill the Pony), "can block any number of creatures" /
  // "… up to two additional creatures this turn" (Give No Ground, Yare).
  // T326 (Incite Hysteria): 'Radiance — Until end of turn, target creature and each other creature that shares a color with it gain "This
  // creature can't block."': each of them can't block this turn (effects.js grant_ability 'cant_block_now'; the radiance copy reaches the others)
  if (/^this creature can'?t block\.?$/i.test(quoted(text).trim()) && gr && gr.kind === 'static' && untilOf(e) === 'eot' && !e.condition && e.target && (e.target.n_targets === 1 || !!(e.target.object && e.target.object.among)) && sub.length === 1 && sub[0] && sub[0].op === 'restriction') {
    try { Object.defineProperty(sub[0], 'rdBy', { value: 'grant_ability', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
    return { form: 'cant_block_now' }; }
  { const ks = combatKws(text); if (ks && !(gr && gr.kind !== 'static') && untilOf(e) === 'eot' && !e.condition) return Object.assign({ form: 'kw_now', kws: ks }, lastingOf(e, a)); }
  // e3 (Prison Barricade: "If this creature was kicked, it enters with a +1/+1 counter on it and with "This creature can attack as
  // though it didn't have defender.""): the flag on itself as it enters, for as long as it stays (the kicked condition the counter's)
  { const ks = a && a.kind === 'replacement' && /\bit enters with [^"]* and with "/.test(lc(at)) && e.target && e.target.object && e.target.object.or_self && e.condition && require('./branch').isRead(e.condition) ? combatKws(text) : null;
    if (ks) return { form: 'kw_now', kws: ks, lasting: true }; }
  // T52: "This creature loses <keyword> until end of turn" (Tidewater Minion, Shoal Serpent: an activated or triggered ability
  // of the permanent itself, 702.3 defender among them): the keyword is gone until the turn ends (a loseKw mod, applied after
  // every gain), the permanent's own only
  // T292 (611.2a): with no duration words in the ability ("This creature loses defender."), for good (rd.lasting)
  // T326 batch 11 (Surge Engine: '{U}: This creature loses defender and gains "This creature can't be blocked."'): the permanent's
  // own, as the unblockable flag (Game#continuous), for good with no duration words (611.2a), else until end of turn
  if (/^this creature can'?t be blocked\.?$/.test(lc(quoted(text)).trim()) && a && (a.kind === 'activated' || a.kind === 'triggered') && (!obj || (obj.or_self && !obj.types && !obj.text)) && (!e.condition || /^unless (?:they|that player|that opponent|defending player) sacrifices? (?:a|an|one) [a-z]+ of their choice$/i.test(String(e.condition.text || '').trim())) && (!gr || gr.kind === 'static'))   // (c5c34c, Ogre Marauder: effects.js runList asks the other_sac first)
    return Object.assign({ form: 'gain_self', kws: ['unblockable'] }, e.duration === 'permanent' || require('./grant_keyword').lasting(e, a) ? { lasting: true } : {});
  { const lm = /^(?:this creature|it) loses ([a-z ]+?)( until end of turn)?\.?$/.exec(lc(text).trim());
    if (lm && (lm[2] || require('./grant_keyword').lasting(e, a)) && (!obj || (obj.or_self && !obj.types && !obj.text)) && !e.condition && !gr && require('../cards').KEYWORDS_MODELLED.has(lm[1])) return Object.assign({ form: 'lose_self', kws: [lm[1]] }, lm[2] ? {} : { lasting: true }); }
  // 'You get an emblem with "…"' (114.1): the quoted ability is the emblem's, an object in the command zone for the rest of
  // the game. Read: the two the kernel reads from the emblem's words, and a static ability whose effects are pumps and
  // keyword grants over a group ("Creatures you control get +2/+2 and have flying"): the emblem is a standing source.
  // (T326 Chandra, Roaring Flame: "Each player dealt damage this way gets an emblem with …": the opponents the damage before it hit)
  { const src = [text, at].find(t => /\b(?:you get|target (?:opponent|player) gets|each opponent gets|each player dealt damage this way gets) an emblem with "/i.test(t || '')) || '';
    const em = /\b(?:you get|target (?:opponent|player) gets|each opponent gets|each player dealt damage this way gets) an emblem with "([^"]+)"/i.exec(src);
    // an emblem with two abilities ('… "At the beginning of your draw step, draw two additional cards" and "At the beginning
    // of your end step, discard your hand."': Sarkhan, the Dragonspeaker): this effect's own quotation
    if (em && text.trim() && !/\bemblem\b/i.test(text)) { const want = lc(text).trim().replace(/\.$/, ''), q = (src.slice(em.index).match(/"[^"]+"/g) || []).map(x => x.slice(1, -1)).find(x => lc(x).includes(want)); if (q) em[1] = q; }
    // (Ob Nixilis Reignited, Garruk, Apex Predator: "Target opponent gets an emblem with …": that player's emblem; only a
    // triggered one is read for another player)
    // ("Target player gets an emblem with …", Will Kenrith: the player chosen as it goes on the stack, Game#addEmblem on theirs)
    const toOpp = /\b(?:(?:target|each) opponent|target player|each player dealt damage this way) gets an emblem\b/i.test(src);
    if (em && toOpp && !(gr && gr.kind === 'triggered' && gr.event && sub.length)) return null;
    if (em && (/\bemblem\b/i.test(text) || (text.trim() && lc(em[1]).includes(lc(text).trim().replace(/\.$/, ''))))) {
      if (EMBLEMS_READ.some(re => re.test(em[1]))) {
        // (T326 Teferi, Who Slows the Sunset: the data's untap / draw under the grant, with their "during each opponent's … step", are
        // the emblem's words, done by Game#_othersUntap / #_othersDraw)
        if (EMBLEMS_READ.slice(0, 2).some(re => re.test(em[1]))) for (const x of sub) if (x) { try { Object.defineProperty(x, 'rdBy', { value: 'grant_ability', enumerable: false, writable: true, configurable: true }); } catch (_) {} }
        return { form: 'emblem', text: em[1], how: 'kernel' }; }
      // T326 batch 12 (Oko, Shadowmoor Scion −6): "Choose a creature type. You get an emblem with "Creatures you control of the chosen
      // type get +3/+3 and have vigilance and hexproof."": the group static on the type the choice before it made (effects.js)
      { const st = /\bof the chosen type\b/i.test(em[1]) ? groupStatic(em[1]) : null;
        if (st && st.some(x => x.target.object.chosenSub) && ((a && a.effects) || []).some(x => x && x.op === 'choose')) return { form: 'emblem', text: em[1], how: 'static', statics: st, chosenType: true }; }
      if (gr && gr.kind === 'static' && sub.length && sub.every(x => ((x.op === 'pump' && x.pump) || (x.op === 'grant_keyword' && x.keyword && (!x.keyword_param || (x.keyword === 'ward' && /^\{\d+\}$/.test(x.keyword_param))))) && !x.condition && x.target && x.target.object && x.target.object.all && !x.target.object.text))
        return { form: 'emblem', text: em[1], how: 'static' };   // (e2: ward {N} too, Teferi Akosa of Zhalfir: ward.js reads the cost from keyword_param)
      // T326 batch 13 (Saheeli, Filigree Master): group pumps beside a spell cost cut of your own (cards.js emblemWrap), the quotes
      // the emblem's statics (Game#addEmblem; read/cost.js reads the cut as a static)
      if (gr && gr.kind === 'static' && sub.length && sub.some(x => x.op === 'cost_reduction') && sub.every(x => ((x.op === 'pump' && x.pump) || x.op === 'cost_reduction') && !x.condition && x.target && x.target.object && x.target.object.all && !x.target.object.text))
        return { form: 'emblem', text: (src.slice(em.index).match(/"[^"]+"/g) || []).map(x => x.slice(1, -1)).join(' '), how: 'static' };
      // the group on the grant, not on each effect ('You get an emblem with "Lands you control have indestructible."', Nissa,
      // Who Shakes the World): the same pumps and keywords, aimed at the grant's group
      { const go = e.target && e.target.object;
        if (gr && gr.kind === 'static' && sub.length && go && go.all && !go.text && go.controller === 'you' && !e.condition && sub.every(x => !x.target && !x.condition && ((x.op === 'pump' && x.pump) || (x.op === 'grant_keyword' && x.keyword && !x.keyword_param))))
          return { form: 'emblem', text: em[1], how: 'static', statics: sub.map(x => Object.assign({}, x, { target: { who: 'you', object: Object.assign({}, go) } })) }; }
      // trip3 (Karn, Living Legacy): 'You get an emblem with "Tap an untapped artifact you control: This emblem deals 1 damage to any
      // target."': an activated ability of the emblem, activated from the command zone (Game#addEmblem act: def.cmdAbilities; the pilot's
      // graveyardAbilityOption, live/legal.js)
      if (gr && gr.kind === 'activated' && /^tap an untapped artifact you control$/i.test(String(gr.cost_other || '')) && /^tap an untapped artifact you control: this emblem deals \d+ damage to any target\.?$/i.test(em[1].trim()) && sub.length === 1 && sub[0].op === 'damage' && !sub[0].condition)
        return { form: 'emblem', text: em[1], how: 'act' };
      // trip3 (The Capitoline Triad): 'You get an emblem with "Creatures you control have base power and toughness 9/9."': the base size
      // over the group (read/change_type.js shape, layer 7b), the emblem a standing source (Game#addEmblem statics)
      if (gr && gr.kind === 'static' && sub.length === 1 && sub[0].op === 'set_pt' && sub[0].pump && !sub[0].condition && /^creatures you control have base power and toughness \d+\/\d+\.?$/i.test(em[1].trim()) && sub[0].target && sub[0].target.object && sub[0].target.object.all && !sub[0].target.object.text)
        return { form: 'emblem', text: em[1], how: 'static', statics: [Object.assign({}, sub[0], { text: em[1] })] };
      // the data gave the emblem no effects: "Creatures you control get +3/+3 and have trample." (Garruk, Cursed Huntsman)
      // read from its words into the same pump and keyword effects
      if (!sub.length) { const st = groupStatic(em[1]); if (st) return { form: 'emblem', text: em[1], how: 'static', statics: st }; }
      // a triggered ability: the emblem is a trigger source (Game#addEmblem); its head and effects are their own readers'
      // (e2 Rowan Kenrith: "Whenever you activate an ability that isn't a mana ability, copy it. …": heard from the command zone
      // (Game#trigger: an emblem's), the copy the newest ability of that source on the stack, as Rings of Brighthearth's)
      if (gr && gr.kind === 'triggered' && gr.event && sub.length) return { form: 'emblem', text: em[1], how: 'trigger' };
      // a standing grant to a group of your permanents ("Islands you control have '{T}: Draw a card.'": Mu Yanling, Koth, Arlinn)
      if (!toOpp) { let st2 = null; try { st2 = staticOf(a, e, def); } catch (_) { st2 = null; } if (st2 && /^grant_(activated|mana|trigger)$/.test(st2.kind) && !st2.attached) return { form: 'emblem', text: em[1], how: 'grant' }; }
      // T24: a standing permission to play from your graveyard ('You get an emblem with "You may play lands and cast permanent
      // spells from your graveyard."': Wrenn and Realmbreaker; "You may cast instant and sorcery spells from your graveyard. If a
      // spell cast this way …, exile it instead": Jaya Ballard): the emblem holds read/play_from_zone.js's standing permissions
      // (rules.js classifyStatic: lands from the graveyard, cast_from graveyard), Game#rules reads them as its statics
      if (!toOpp) { const ps = emblemGyPerms(em[1]); if (ps) return { form: 'emblem', text: em[1], how: 'grant', grantE: ps }; }
      // (c5) an activated ability of the emblem itself ("{1}{B}, Sacrifice a creature: You gain X life …": Ob Nixilis of the Black
      // Oath): its cost and effects are the granted ability's, activated from the command zone (Game#addEmblem em.act)
      if (!toOpp && gr && gr.kind === 'activated' && sub.length && /^(?:\{[^}]+\}|sacrifice|pay|discard|exile|remove)[^:"]*:\s/i.test(em[1].trim())) return { form: 'emblem', text: em[1], how: 'activated' };
      // T326 (Tibalt, Cosmic Impostor): 'you get an emblem with "You may play cards exiled with Tibalt, Cosmic Impostor, and you may spend
      // mana as though it were mana of any color to cast those spells."': the permanent's own cards exiled with it, for good (the emblem
      // stays linked to the permanent that gave it: Game#addEmblem linkSrc; 607.2a, o.exiledWith), read as read/play_from_zone.js reads a permanent's
      if (!toOpp) { const ps = emblemLinkedPerm(em[1], def); if (ps) return { form: 'emblem', text: em[1], how: 'grant', grantE: ps, linked: true }; }
      // T244 (114.4): the emblem's static ability is one a permanent's would be read as, held by the emblem in the command zone:
      // a keyword for cards in your graveyard ('Instant and sorcery cards in your graveyard have retrace.': Game#gyKw via
      // Game#rules), a standing prevention ('If a source would deal damage to you …, prevent all but 1 of that damage.':
      // prevent.js reads the emblem's rdPrev), a cast ban ('Your opponents can't cast noncreature spells.': Table#locksOn).
      // One sentence only, read whole; anything else stays unread.
      // e2 (Gideon of the Trials): "As long as you control a Gideon planeswalker, you can't lose the game and your opponents can't win
      // the game.": Table#_cantStatic asks the emblem's holder for a planeswalker of that subtype
      { const cm = !toOpp && /^as long as you control an? [a-z]+ planeswalker, you can'?t lose the game and your opponents can'?t win the game\.?$/i.exec(em[1].trim()); if (cm) return { form: 'emblem', text: em[1], how: 'cantlose', pwSub: /an? ([a-z]+) planeswalker/i.exec(em[1])[1].toLowerCase() }; }
      if (!toOpp && /^[^.]+\.?$/.test(em[1].trim())) {
        const kwm = /\bcards? in your graveyard ha(?:s|ve) (retrace|dredge)\b/i.exec(em[1]);
        if (kwm) { const e2 = { op: 'grant_ability', keyword: lc(kwm[1]), text: em[1] }; if (gyKwOf({ kind: 'static', text: em[1] }, e2)) return { form: 'emblem', text: em[1], how: 'grant', grantE: e2 }; }
        if (sub.length && sub.every(x => x.op === 'prevent_damage')) { const pr = require('./prevent_damage').readLine(em[1], def); if (pr && pr.form === 'static' && !pr.unread && !pr.then && !pr.redirect) return { form: 'emblem', text: em[1], how: 'prevent', prev: pr }; }
        // T326 (Dovin Baan's −7): "Your opponents can't untap more than two permanents during their untap steps." (Game#_untapCapHeld reads the emblem's text, rdr.untapCaps)
        if (sub.length && sub.every(x => x.op === 'restriction') && /^your opponents can'?t untap more than (?:one|two|three) permanents during their untap steps\.?$/i.test(em[1].trim())) return { form: 'emblem', text: em[1], how: 'untap' };
        if (sub.length && sub.every(x => x.op === 'restriction')) { const ls = require('./restriction').locksIn(em[1].trim().replace(/\.?$/, '.')); if (ls.length === 1 && /^no_cast_spec$/.test(ls[0].kind)) return { form: 'emblem', text: em[1], how: 'lock', locks: ls }; }
      }
      return null;
    } }
  if (kw === 'flashback' && obj && obj.zone === 'graveyard' && /equal to its mana cost/i.test(text + ' ' + (e.keyword_param || '') + ' ' + at)) return { form: 'flashback', targeted: /\btarget\b/i.test(text) };
  // T326: "Target legendary creature card in your graveyard gains escape until end of turn. The escape cost is equal to its mana
  // cost plus exile three other cards from your graveyard." (Confession Dial, Desdemona): the card chosen gets escape this turn
  // (obj.escGrant, Game#escapeGrant); "that's an artifact or that has mana value N or less" (Desdemona) read here (orArtMv). The
  // cost sentence the data files apart is this grant's ('cost_part')
  { const EN = { one: 1, two: 2, three: 3, four: 4, five: 5 }, cm = /\bthe escape cost is equal to its mana cost plus exile (one|two|three|four|five) other cards? from your graveyard\b/i.exec(at);
    if (kw === 'escape' && cm && obj && obj.zone === 'graveyard' && /\btarget [a-z ]*cards? in your graveyard\b[^.]*\bgains escape until end of turn\b/i.test(text)) {
      const ot = lc(obj.text || '').trim(), q = /^that'?s an artifact or that has mana value (\d+) or less$/.exec(ot);
      if (!ot || q || /^(?:legendary )?(?:creature )?cards?$/.test(ot)) return { form: 'escape_target', targeted: true, n: EN[lc(cm[1])], orArtMv: q ? +q[1] : null, legendary: /^legendary\b/.test(ot) }; }
    if (kw === 'escape' && cm && !obj && /^the escape cost is equal to its mana cost plus exile (?:one|two|three|four|five) other cards? from your graveyard\.?$/i.test(text.trim()) && /\bgains escape until end of turn\b/i.test(at)) return { form: 'cost_part' }; }
  // T326 batch 12: "{2}, {T}: Target Mount you control becomes saddled until end of turn." (Guidelight Matrix; 702.171b): the Mount
  // chosen is saddled this turn (Game#isSaddled), with no creature that saddled it
  if (/^becomes saddled$/i.test(text.trim()) && obj && (obj.sub || []).length === 1 && /^mount$/i.test(obj.sub[0]) && e.target && e.target.n_targets === 1 && e.duration === 'eot' && /:\s*target mount you control becomes saddled until end of turn\.(?:\s*activate only as a sorcery\.)?$/i.test(at.trim())) return { form: 'saddle_target', targeted: true };
  // T326 batch 12: "each artifact creature card in your graveyard gains unearth {3} until end of turn" (Ghost Ark's Repair Barge): each
  // such card there as it resolves has unearth for that cost this turn (obj.unearthG, Game#unearthGrant)
  { const um = kw === 'unearth' && obj && obj.zone === 'graveyard' && obj.all && e.duration === 'eot' && /^(?:\{[0-9wubrgc]\})+$/i.test(String(e.keyword_param || '')) && /\bcards? in your graveyard gains? unearth ((?:\{[0-9wubrgc]\})+) until end of turn\.?$/i.exec(at.trim());
    if (um && lc(um[1]) === lc(e.keyword_param)) return { form: 'unearth_group', cost: String(e.keyword_param).toUpperCase() }; }
  // T326 batch 12: "Target creature card in your graveyard gains encore until end of turn. The encore cost is equal to its mana cost."
  // (Araumi): the card chosen has encore for its mana cost this turn (obj.encG, Game#graveyardKeywordOptions)
  if (kw === 'encore' && obj && obj.zone === 'graveyard' && e.duration === 'eot' && /^target creature card in your graveyard gains encore until end of turn\. the encore cost is equal to its mana cost\.?$/i.test(text.trim())) return { form: 'encore_target', targeted: true };
  // T326 batch 12: "target instant or sorcery card in your graveyard gains harmonize until end of turn. Its harmonize cost is equal to
  // its mana cost." (Songcrafter Mage): the card chosen has harmonize for its mana cost this turn (obj.harmG, Game#hasHarmonize)
  if (kw === 'harmonize' && obj && obj.zone === 'graveyard' && e.duration === 'eot' && /^target instant or sorcery card in your graveyard gains harmonize until end of turn\. its harmonize cost is equal to its mana cost\.?$/i.test(text.trim())) return { form: 'harmonize_target', targeted: true };
  // T326 batch 12: "Corrupted — As long as an opponent has three or more poison counters and this card is in your graveyard, it has
  // flashback {2}{G}." (Viral Spawning): the card's own flashback with that condition (def.alternative, Game#hasFlashback)
  if (kw === 'flashback' && e.condition && def && (def.alternative || []).some(x => x && x.name === 'flashback' && x.condition && x.condition.text === e.condition.text) && require('./branch').isRead(e.condition)) return { form: 'by', by: 'alternative' };
  // T326: "target instant or sorcery card in your graveyard gains flashback {2}{R}{G} until end of turn" (The Fugitive Doctor):
  // its flashback cost is the one written (obj.fbGrantCost, Game#spellCost)
  { const fm = kw === 'flashback' && obj && obj.zone === 'graveyard' && /\btarget [a-z ]*cards? in your graveyard gains flashback ((?:\{[0-9wubrgc]\})+) until end of turn\b/i.exec(text + ' ' + at);
    if (fm) return { form: 'flashback', targeted: true, cost: fm[1].toUpperCase() }; }
  if (kw === 'goad' || /\b(are|is) goaded\b/i.test(text)) return { form: 'goaded', forGood: /rest of the game|permanent/i.test(text + ' ' + (e.duration || '')), parked: true };
  if (/^(then )?suspect (up to one )?(target creature|it|that creature)\b/i.test(text.trim())) return { form: 'suspect', targeted: /\btarget\b/i.test(text) };
  if (/^(then )?goad all suspected creatures\.?$/i.test(text.trim())) return { form: 'goad_suspected' };
  if (/\bbecomes? the monarch\b/i.test(text)) return { form: 'monarch' };
  if (/\bbecomes? a coward\b/i.test(text)) return { form: 'coward' };
  if (/additional lands? this turn/i.test(text)) return { form: 'extra_land_turn' };
  // T18 (606.3): "For each planeswalker you control, you may activate one of its loyalty abilities once this turn as though none of
  // its loyalty abilities have been activated this turn" (The Chain Veil): one more activation this turn for each of your
  // planeswalkers now (obj.used.pwMore, Game#loyaltyOptions)
  if (/^you may activate one of its loyalty abilities once this turn as though none of its loyalty abilities have been activated this turn\.?$/i.test(text.trim()) && /^for each planeswalker you control, /i.test(at.replace(/^[^:]*:\s*/, ''))) return { form: 'pw_again' };
  // T18 (606.3): "You may activate the loyalty abilities of planeswalkers you control twice this turn rather than only once" (Urza
  // Assembles the Titans' chapter III): g.pwTwiceKey, read by Game#loyaltyOptions (the static "each turn" is restriction.js rdr.pwTwice)
  if (/^you may activate the loyalty abilities of planeswalkers you control twice this turn rather than only once\.?$/i.test(text.trim())) return { form: 'pw_twice' };
  if (/^(then )?goad (target|each|all|up to|that|it\b|them\b)/i.test(text.trim())) return { form: 'goad' };
  // e2 (Symbiote Spider-Man): "Put a +1/+1 counter on target creature you control. It gains this card's other abilities." (a graveyard
  // ability exiling the card): that creature has the card's triggered abilities for good (effects.js grant 'card_others', obj.gained)
  if (/^it gains this card'?s other abilities\.?$/i.test(text.trim()) && def && (def.triggers || []).length && !(def.activated || []).length && !(def.statics || []).length) return { form: 'card_others', hostIs: 'that', until: null };
  // trip3 (Tenth District Hero): "… it becomes a legendary creature named Mileva, the Stalwart, it has base power and toughness 5/5, and
  // it gains "Other creatures you control have indestructible."": the creature itself keeps that standing grant for as long as it stays
  // (effects.js self_static: obj.gainedStatics, Game#rules reads them)
  if ((untilOf(e) === 'permanent' || !e.duration) && sub.length && sub.every(x => x && x.op === 'grant_keyword') && /, and it gains "other creatures you control have [a-z ]+\."\.?$/i.test(String(at || '').trim()) && /^other creatures you control have [a-z ]+\.?$/i.test(String(text || '').trim())) {
    return { form: 'self_static', until: 'permanent' };
  }
  /* c5c34c (Nog, Ambitious Cadet): '… he becomes a Ferengi Officer and gains "You may play lands from your graveyard" and "You may play an
     additional land on each of your turns."': the creature itself keeps each standing static for as long as it stays (effects.js self_static;
     the static's own effect, as Crucible of Worlds' and Exploration's: rd.stEffects) */
  if ((untilOf(e) === 'permanent' || !e.duration) && gr && gr.kind === 'static' && obj && obj.or_self && /\bgains "you may play lands from your graveyard" and "you may play an additional land on each of your turns\."\.?$/i.test(String(at || '').trim())) {
    if (/^you may play lands from your graveyard\.?$/i.test(text.trim())) return { form: 'self_static', until: 'permanent', stEffects: [{ op: 'play_from_zone', zone_from: 'graveyard', zone_to: 'battlefield', target: { who: 'you', object: { types: ['land'], zone: 'graveyard' } }, text: 'You may play lands from your graveyard.' }] };
    if (/^you may play an additional land on each of your turns\.?$/i.test(text.trim())) return { form: 'self_static', until: 'permanent', stEffects: [{ op: 'play_from_zone', n: { kind: 'variable', formula: 'an additional land' }, target: { who: 'you', object: { types: ['land'] } }, duration: 'while_condition', text: 'play an additional land on each of your turns' }] };
  }
  // T32: 'becomes … with "During your turn, this creature has first strike."' (Restless Spire): keyword grants that hold during its
  // controller's turn only (Game#addMod yourTurn, Game#chars)
  if (gr && gr.kind === 'static' && sub.length && sub.every(x => x.op === 'grant_keyword' && x.keyword && x.condition && /^during your turn$/i.test(String(x.condition.text || '').trim())) && /^during your turn, (?:this creature|it) has [a-z ,]+\.?$/i.test(text.trim()) && untilOf(e) === 'eot' && !e.condition && obj && obj.or_self) return Object.assign({ form: 'static_now', yourTurn: true }, lastingOf(e, a));
  if (gr && gr.kind === 'static' && sub.length && sub.every(x => (x.op === 'pump' && x.pump) || (x.op === 'grant_keyword' && x.keyword) || restrictionKeywords(x, { text })) && !sub.some(x => x.condition)) return untilOf(e) === 'eot' && !e.condition && !/ and each other /i.test(String((obj && obj.text) || '')) ? Object.assign({ form: 'static_now' }, lastingOf(e, a)) : null;   // for good, or "unless …": not read
  const until = untilOf(e);
  // e2 (Quicksilver Elemental): "This creature gains all activated abilities of target creature until end of turn" (cards.js gives
  // it its target): the source gains each activated and mana ability the target has as it resolves (effects.js copy_acts)
  if (/^(?:this creature|~) gains all activated abilities of target creature until end of turn\.?$/i.test(text.trim()) && until === 'eot' && obj && (obj.types || []).includes('creature') && !obj.or_self) return { form: 'copy_acts', until, donor: { type: 'creature', opp: false } };
  // e2 (Grell Philosopher): "each Horror you control gains all activated abilities of target artifact an opponent controls until end
  // of turn": each permanent of that subtype you control (the data's object) gains them; the target is the one the words name
  { const gm = /^each ([a-z]+) you control gains all activated abilities of target (creature|artifact|permanent)( an opponent controls)? until end of turn\.?$/i.exec(text.trim());
    if (gm && until === 'eot' && obj && obj.all && obj.controller === 'you' && (obj.sub || []).length === 1 && lc(obj.sub[0]) === lc(gm[1])) return { form: 'copy_acts', until, hostSub: lc(gm[1]), donor: { type: lc(gm[2]), opp: !!gm[3] } }; }
  // e2 (Roar of the Fifth People): 'II — This Saga gains "Creatures you control have '{T}: Add {R}, {G}, or {W}.'"': the Saga itself
  // keeps that standing mana grant for as long as it stays (effects.js self_static: obj.gainedStatics, Game#rules reads them)
  if (sub.length === 1 && sub[0] && sub[0].op === 'grant_ability' && (until === 'permanent' || !e.duration) && /^(?:[ivx]+ — )?this saga gains "creatures you control have '\{t\}: add [^']+\.?'\.?"\.?$/i.test(String(at || '').trim())) {
    let st = null; try { st = staticOf({ kind: 'static', text: quoted(text), effects: sub }, sub[0], def); } catch (_) { st = null; }
    if (st && st.kind === 'grant_mana' && !st.attached) return { form: 'self_static', until: 'permanent' };
  }
  // T286 (611.2a): a one-shot grant whose ability names no duration lasts indefinitely (read/grant_keyword.js lasting); the
  // forms below that hold an ability on a permanent (obj.gained / gainedActs / gainedMana / exileInstead) take it for good
  // (trip3 Goblin Flotilla: a quoted "whenever this creature blocks or becomes blocked by a creature this combat" lasts for that
  // combat only, held until end of turn; block-events.js reads the head without those two words)
  const held = /\bwhenever [^,"]*\bthis combat,/i.test(quoted(text) || '') ? 'eot' : until === 'eot' && require('./grant_keyword').lasting(e, a) ? 'permanent' : until;
  { const m = /^whenever a creature you control (?:with power (\d+) or less )?deals combat damage to a player, .+$/i.exec(text.trim());
    if (m && gr && gr.kind === 'triggered' && gr.event === 'deal_combat_damage' && sub.length && until === 'eot') return { form: 'player_trigger', maxPower: m[1] != null ? +m[1] : null, until }; }
  // A granted replacement 'It gains "If this creature would leave the battlefield, exile it instead of putting it anywhere
  // else."' (Geth, Realmbreaker, Can't Stay Away "would die", Elemental Expressionist until end of turn; 614.1a): the
  // permanent the effect before it returned (the data names it "the returned creature"), a target, or this permanent.
  // Game#move applies it (obj.exileInstead) for as long as the grant lasts and the object stays (400.7).
  if (gr && gr.kind === 'replacement' && sub.length === 1 && sub[0].op === 'exile') {
    const lm = /^if this (?:creature|permanent|land|artifact|enchantment) would (leave the battlefield|die), exile it instead(?: of putting it anywhere else)?\.?$/.exec(lc(quoted(text)).trim());
    const ot0 = lc(obj && obj.text).trim();
    const host = !obj ? null : obj.or_self && !(e.target && e.target.n_targets) ? 'self'
      : /^(?:it|that (?:creature|card|permanent|land)|the returned (?:creature|card|permanent|land)(?: card)?|the (?:land|creature|permanent|card) put onto the battlefield(?: this way)?)$/.test(ot0) ? 'that'
      : (e.target && e.target.n_targets) || /\btarget\b/.test(ot0) ? 'target' : null;
    if (lm && host) return { form: 'leave_exile', die: lm[1] === 'die', until: held, hostIs: host, targeted: host === 'target' };
  }
  // Who gets it: the words outside the quotation marks (a "target" inside them is the granted ability's own).
  const ot = String((obj && obj.text) || '').trim();
  const outside = at.split('"')[0];
  const hostIs = /^(?:it|that [a-z]+|the returned (?:creature|card|permanent|land|artifact)(?: card)?|the (?:land|creature|permanent|card|artifact) put onto the battlefield(?: this way)?|the (?:creature |artifact |land )?cards put onto the battlefield this way|the created tokens?)$/i.test(ot) ? 'that'   // T292: "the returned creature" (Carnage) is the permanent the effect before it handled, as leave_exile reads it; mix35 "the created token" (Timothar, Baron of Bats): the token the step before made
    : obj && obj.or_self && !(e.target && e.target.n_targets) ? 'self' : obj && obj.all ? 'each' : 'target';
  const targeted = hostIs === 'target' && (!!(e.target && e.target.n_targets) || /\btarget\b/i.test(ot) || /\btarget\b/i.test(outside));
  // "Until end of turn, whenever you cast a spell, copy it" (Jace Reawakened), "Whenever a creature you control enters this
  // turn, …" (First Day of Class), "+1: Until your next turn, whenever …": a trigger of the player for a while, kept as a
  // temporary command-zone source (Game#addEmblem until); its head (without the duration) and effects are their own readers'
  if (gr && gr.kind === 'triggered' && gr.event && sub.length && !/"/.test(text)) {
    const t0 = text.trim().replace(/^(?:[+−-]?(?:\d+|x): )/i, '').replace(/^(?:[ivx]+(?:, [ivx]+)* — )/i, '').replace(/^(?:\{p\})+ — /i, '');   // (e2: a Season's pawprint mode, Season of the Bold)
    let m = /^(until end of turn|this turn|until your next turn|until the end of your next turn),? (whenever .+)$/i.exec(t0) || /^(whenever [^,]+?) this turn(, .+)$/i.exec(t0);
    // the duration only in the ability's words ("II, III — Until end of turn, whenever a Kraken … attacks, draw a card.", Summon:
    // Leviathan; the effect's words begin at "whenever")
    if (!m && /^whenever /i.test(t0) && e.duration === 'eot') { const lw = new RegExp('(until end of turn|this turn|until your next turn),? ' + t0.slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').exec(at); if (lw && ((SCOPE_HEAD.test(t0) && (!OBJECT_EVENTS[gr.event] || OPP_BLOCK_HEAD.test(t0))) || (gr.event === 'attack' && ATTACK_HEAD.test(t0)) || (gr.event === 'unblocked' && /^whenever a creature you control attacks and isn't blocked, /i.test(t0)))) m = [t0, lw[1], t0]; }   /* (c5c34c, Gaze of Pain: an unblocked creature of yours) */   // T30: an emblem hears attacks (Game#_emit rdA)   // T30: attack triggers are heard by an emblem (Game#_emit rdA)   // (block and combat events: Game#dispatchBlocks / damage batches, which an emblem is not heard by)
    if (m) {
      const lead = /^whenever/i.test(m[1]) ? null : lc(m[1]), head = lead ? m[2] : m[1] + m[2];
      const hd = head.split(',')[0];
      // about one creature ("whenever that creature / target creature deals damage this turn", Spiritualize, Hunter's
      // Insight): read as "a creature …", bound to the creature the effect chose (Game#_triggerCtx rec.bound)
      // c5c34c (Leori, Sparktouched Hunter): "Until end of turn, whenever you activate an ability of a planeswalker of that type, copy that
      // ability.": the planeswalker type the ability chose before it (the emblem keeps it: effects.js turn_trigger chosenType)
      if (gr.event === 'activates_ability' && /^whenever you activate an ability of a planeswalker of that type$/i.test(hd) && !lead === false && lead === 'until end of turn')
        return { form: 'turn_trigger', head: 'Whenever you activate an ability of a planeswalker of the chosen type' + head.slice(hd.length), event: gr.event, until: 'eot', chosenType: true };
      const bm = /^whenever (that|target) creature\b/i.exec(hd);
      if (bm && !(OBJECT_EVENTS[gr.event] && aboutHolder(lc(quoted(text)), def)) && !/\btarget\b/i.test(hd.slice(bm[0].length)) && !/\bthat (planeswalker|type)\b|\bof that type\b/i.test(hd)) {
        for (const x of sub) { const o = x.target && x.target.object; if (o && /^the entering (creature|permanent|land|artifact)$/i.test(String(o.text || '').trim())) o.text = 'the ' + RegExp.$1.toLowerCase() + ' that entered'; }
        const h2 = 'Whenever a creature' + head.slice(bm[0].length);
        return { form: 'turn_trigger', head: h2, event: gr.event, until: lead === 'until your next turn' ? 'next_turn' : lead === 'until the end of your next turn' ? 'next_turn_end' : 'eot', bound: bm[1].toLowerCase() };
      }
      if (!/\btarget\b/i.test(hd) && !/^whenever (?:it|this [a-z]+|enchanted|equipped)\b/i.test(hd) && !/\bthat (creature|planeswalker|type)\b|\bof that type\b/i.test(hd))
      {
        // the data names the creature the trigger is about "the entering creature": the event's object, as the effects read it
        for (const x of sub) { const o = x.target && x.target.object; if (o && /^the entering (creature|permanent|land|artifact)$/i.test(String(o.text || '').trim())) o.text = 'the ' + RegExp.$1.toLowerCase() + ' that entered'; }
        const sc = SCOPE_HEAD.exec(head), scope = !sc ? (gr.event === 'attack' && ATTACK_HEAD.test(head) && !/\byou control\b/i.test(head.split(',').slice(-2).join(',')) ? 'any' : null) : /opponent/i.test(sc[1]) ? 'opponent' : /player/i.test(sc[1]) ? 'any' : null;
        return Object.assign({ form: 'turn_trigger', head: head.charAt(0).toUpperCase() + head.slice(1), event: gr.event, until: lead === 'until your next turn' ? 'next_turn' : lead === 'until the end of your next turn' ? 'next_turn_end' : 'eot' }, scope ? { scope } : {});
      }
    }
  }
  // T186: 'It gains "You can't lose the game and your opponents can't win the game."' (The Book of Exalted Deeds' Angel): the
  // permanent the effect names carries that static (104.3a / 104.3 / 104.2; Table#cantLose / #cantWin read obj.gainedCantLose);
  // the cant_lose and restriction steps the data split it into are this grant's (e.rdBy), never their own
  if (sub.length && (hostIs === 'that' || hostIs === 'target') && until === 'permanent' && sub.every(x => x && (x.op === 'cant_lose' || (x.op === 'restriction' && /\bcan'?t win the game\b/i.test(String(x.text || '')))))) {
    const cl = require('./cant_lose').readClauses(lc(quoted(text)).trim().replace(/\.$/, ''));
    if (cl && !cl.turn && !cl.life0) {
      for (const x of sub) try { Object.defineProperty(x, 'rdBy', { value: 'grant_ability', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
      return { form: 'cantlose', cl: { who: cl.who, noWin: cl.noWin, life0: false }, until, hostIs, targeted };
    }
  }
  // c5 (Mindbender Spores): 'The creature gains "This creature doesn't untap during your untap step if it has a fungus counter on it"':
  // the permanent carries it while it stays on the battlefield (obj.ctrNoUntap, this entry only; Game#_untapLocks); the restriction
  // step the data split it into is this grant's (e.rdBy)
  { const cm = sub.length === 1 && sub[0] && sub[0].op === 'restriction' && (hostIs === 'that' || hostIs === 'target') && until === 'permanent'
      && /^this creature doesn'?t untap during your untap step if it has an? ([a-z+\/0-9-]+) counter on it\.?$/i.exec(quoted(text).trim());
    if (cm) { try { Object.defineProperty(sub[0], 'rdBy', { value: 'grant_ability', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
      return { form: 'ctr_no_untap', counter: cm[1].toLowerCase(), until, hostIs, targeted }; } }
  // T326 (Glyph of Delusion): '… and "At the beginning of your upkeep, remove a glyph counter from this creature."': the creature's own
  // upkeep, for good (the counter step its own)
  if (gr && gr.kind === 'triggered' && gr.event === 'upkeep' && sub.length && (hostIs === 'that' || hostIs === 'target') && until === 'permanent' && /^at the beginning of your upkeep, remove an? [a-z]+ counter from this creature\.?$/i.test(quoted(text).trim())) return { form: 'trigger', event: 'upkeep', until: 'permanent', hostIs, targeted, step: true };
  if (gr && gr.kind === 'triggered' && gr.event && sub.length) {
    const qt = lc(quoted(text));
    // about the permanent that has it; or about its controller's own step, on the permanent the effect before it handled
    // "For as long as that creature has a bounty counter on it, it has 'When this creature dies, …'" (Mathas, Fiend Seeker): the
    // grant lasts while the counter stays (611.2b); Game#_emit checks it (the dying creature's last known counters)
    { const wc = hostIs === 'that' && e.condition && /^for as long as that (?:creature|land|artifact|permanent) has an? ([a-z]+) counter on it\.?$/i.exec(String(e.condition.text || '').trim());
      if (wc && OBJECT_EVENTS[gr.event] && aboutHolder(qt, def)) return { form: 'trigger', event: gr.event, until: 'permanent', hostIs, targeted, whileCtr: wc[1].toLowerCase(), condRead: true };
      // e2 (Obsidian Fireheart): 'For as long as that land has a blaze counter on it, it has "At the beginning of your upkeep, this land
      // deals 1 damage to you."': its controller's step, while the counter stays (Game#_emit)
      if (wc && (gr.event === 'end_step' || gr.event === 'upkeep') && /^at the beginning of your (end step|upkeep), /.test(qt)) return { form: 'trigger', event: gr.event, until: 'permanent', hostIs, targeted, step: true, whileCtr: wc[1].toLowerCase(), condRead: true }; }
    if (OBJECT_EVENTS[gr.event] && aboutHolder(qt, def)) return { form: 'trigger', event: gr.event, until: held, hostIs, targeted };
    // e2 (Olivia, Crimson Bride): 'It gains "When you don't control a legendary Vampire, exile this creature."': a state trigger
    // the permanent carries (603.8; Game#stateTriggers reads obj.gained with state-triggers.js)
    if (gr.event === 'state_trigger' && hostIs === 'that' && require('../state-triggers').read({ a: { text: quoted(text) } }, def)) return { form: 'trigger', event: 'state_trigger', until: held, hostIs, targeted };
    // (e3 Veiled Apparition: "it becomes a 3/3 Illusion creature with flying and "At the beginning of your upkeep, sacrifice this
    // creature unless you pay {1}{U}."": the source itself, hostIs 'self')
    if ((gr.event === 'end_step' || gr.event === 'upkeep') && (hostIs === 'that' || hostIs === 'self') && /^at the beginning of your (end step|upkeep), /.test(qt)) return { form: 'trigger', event: gr.event, until: held, hostIs, targeted, step: true };
    // e3 (Musician): "{T}: Put a music counter on target creature. If it doesn't have "At the beginning of your upkeep, …," it gains that
    // ability.": "it" is the creature the counter went on (the data gave the grant a target of its own), once (effects.js onlyNew)
    if ((gr.event === 'end_step' || gr.event === 'upkeep') && hostIs === 'target' && /^at the beginning of your (end step|upkeep), /.test(qt) && /\. if it doesn'?t have "[^"]+" it gains that ability\.?$/.test(lc(at).trim()) && e.condition && /^if it doesn'?t have this ability$/i.test(String(e.condition.text || '').trim())) return { form: 'trigger', event: gr.event, until: held, hostIs: 'that', targeted: false, step: true };
    // T282: "… it becomes a 2/4 Wizard creature with 'Whenever you cast an instant or sorcery spell, this creature gets +1/+0 …'"
    // (a granted cast trigger given by an effect): the player's cast, heard by the permanent that has it (obj.gained, Game#_emit);
    // the head is read/trigger_cast_spell.js's with the holder as the source, the same reading the standing grant takes
    if (gr.event === 'cast_spell' && /^whenever you cast /.test(qt)) {
      const rc = require('./trigger_cast_spell').read({ a: { trigger: { event: 'cast_spell', controller_scope: 'you' }, effects: sub, text: quoted(text) } }, def);
      if (!rc.unread && !rc.self && !rc.kw && !rc.alias && !rc.copyWatch && !rc.pair && rc.who === 'you' && !sub.some(x => x.condition)) {
        // the duration is the granting words' (611.2a: an effect from a resolving ability with none lasts indefinitely); the data
        // leaves e.duration off both ways, so a grant with no duration words outside the quotation marks is for good
        // (T286: the general rule, held)
        const u2 = e.duration || /\b(?:until end of turn|this turn|until your next turn)\b/i.test(lc(at).split('"')[0]) ? until : 'permanent';
        return { form: 'trigger', event: 'cast_spell', cast: true, until: held === 'permanent' ? held : u2, hostIs, targeted };
      }
    }
    // T326 (Down in the Valley: 'II — This Saga gains "Landfall — Whenever a land you control enters, create a 1/1 green Elf creature
    // token."'): its controller's land entering, heard by the permanent that has it (obj.gained land, Game#_emit); the head is
    // read/trigger_landfall.js's, the reading a printed landfall trigger takes
    if (gr.event === 'landfall' && /^(?:landfall — )?whenever an? land you control enters\b/.test(qt) && !sub.some(x => x.condition)) {
      const rl = require('./trigger_landfall').readHead(quoted(text));
      if (!rl.unread && rl.whose === 'you' && !rl.other) {
        const u2 = e.duration || /\b(?:until end of turn|this turn|until your next turn)\b/i.test(lc(at).split('"')[0]) ? until : 'permanent';
        return { form: 'trigger', event: 'landfall', land: true, until: held === 'permanent' ? held : u2, hostIs, targeted };
      }
    }
    return null;
  }
  if (gr && (gr.kind === 'mana' || gr.kind === 'activated') && sub.length && obj && obj.or_self && until === 'permanent') {
    const mana = gr.kind === 'mana' || sub.every(x => x.op === 'add_mana');
    const ab = abilityOf(gr, sub, text, mana ? 'mana' : 'activated');
    // the record the kernel has always kept for these: mana and tap only
    ab.cost = Object.assign({}, gr.cost_mana ? { mana: gr.cost_mana } : {}, gr.cost_tap ? { tap: true } : {});
    ab.text = text;
    return { form: 'self_ability', mana, a: ab, until };
  }
  // 'Until end of turn, target creature gains "{T}: Return target nonland permanent to its owner's hand."' (Retraction
  // Helix): the creature has the ability while the grant lasts. Its cost and timing are the activated reader's.
  // 'Until end of turn, lands you control gain "{T}: Add one mana of any color."' (Divergent Growth): a mana ability on each
  // permanent the group names, while the grant lasts (Game#manaRecs)
  if (gr && sub.length && sub.every(x => x.op === 'add_mana') && hostIs === 'each' && until !== 'permanent') {
    const ab = abilityOf(gr, sub, text, 'mana');
    // ("Sacrifice this land: Add {B}", Rain of Filth: Game#sources keeps a sacrifice option apart from the land's own tap
    // (never merged into one tap: the planner sacrifices it, oneShot) and offers it tapped or not)
    if (ab && ab.cost && Object.keys(ab.cost).length && (!ab.cost.sacrifice || sacThis(ab, text))) return { form: 'mana_group', a: ab, until: held };
  }
  // 'Target land gains "{T}: Add {G}{G}{G}" until end of turn' (Glorious Sunrise): the same mana ability on the permanent
  // the effect targeted (or the one the effect before it handled), while the grant lasts; no sacrifice cost (as above)
  // ... on itself until your next turn (Hydro-Man, Fluid Felon); or until the card that gave it is cast from exile (Masked
  // Bandits, Shattered Seraph: "{2}, Exile this card from your hand: Target land gains … until this card is cast from exile";
  // Game#cast counts obj.exileCasts)
  const castExile = until === 'permanent' && e.duration === 'while_condition' && e.condition && /^until this card is cast from exile\.?$/i.test(String(e.condition.text || '').trim());
  if (gr && sub.length && sub.every(x => x.op === 'add_mana') && (hostIs === 'target' || hostIs === 'that' || hostIs === 'self') && (until !== 'permanent' || castExile)) {
    const ab = abilityOf(gr, sub, text, 'mana');
    if (ab && ab.cost && Object.keys(ab.cost).length && (!ab.cost.sacrifice || sacThis(ab, text))) {
      // (the duration is this effect's, not a true / false: effects.js run does not ask it, as read/branch.js durations marks)
      if (castExile) try { Object.defineProperty(e, 'rdCond', { value: true, enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
      return { form: 'mana_target', a: ab, until: castExile ? 'cast_exile' : held, hostIs, targeted };
    }
  }
  // ('Until end of turn, creatures you control gain "{T}: This creature deals 1 damage to any target."', Lightning Volley:
  // each permanent the group names as it resolves, hostIs 'each')
  if (gr && gr.kind === 'activated' && sub.length && !sub.every(x => x.op === 'add_mana') && (hostIs !== 'each' || until !== 'permanent')) {
    const ab = abilityOf(gr, sub, text, 'activated');
    const ra = RA.read(ab, null);
    if (ra && !ra.unread && !ra.elsewhere && ra.zone === 'battlefield') return { form: 'activated', a: ab, until: held, hostIs, targeted };
  }
  return null;
}

/** e.rd for a grant_ability effect of ability `a` (cached on the effect). where: the def list the ability is filed in. */
function read(e, a, def, where) {
  if (!e || e.op !== 'grant_ability') return null;
  a = a || {};
  const key = String(e.text || '') + '|' + String(a.text || '').length + '|' + (where || '') + '|' + ((def && def.name) || '');
  if (e.rd && (e.rd.key === key || !where || e.rd.by === 'copy_spell' || e.rd.by === 'play_from_zone')) return e.rd;   // (a copy's own words: read/copy_spell.js; T326 a cast-now's: read/play_from_zone.js castWayBranch)
  // c5c34c (Veiled Serpent): the granted "This creature can't attack unless defending player controls an Island." is the card's own rule
  // once it is a creature (read/restriction.js addCondRules: def.restrictions)
  if (a.kind === 'triggered' && e.target && e.target.object && e.target.object.or_self && def && (def.restrictions || []).some(r => r.kind === 'cant_attack' && lc(r.text).trim() === lc(e.text || '').trim()) && /^this creature can'?t attack unless defending player controls an? [a-z]+\.?$/.test(lc(e.text || '').trim())) {
    for (const y of [].concat(e.sub || [])) if (y && typeof y === 'object') { try { Object.defineProperty(y, 'rdBy', { value: 'grant_ability', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ } }
    const rd = { key, standing: false, st: null, form: 'by', by: 'card_rule', unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  // c5c34c (Deepwood Elder): "X target lands become Forests until end of turn": each is a Forest (land subtypes set, 305.7) this turn
  // (effects.js grant_ability 'land_forests': shapeOp, X targets)
  if (/^x target lands become (plains|islands|swamps|mountains|forests) until end of turn\.?$/.test(lc(e.text || '').trim()) && e.target && e.target.object) {
    const ty = /become (\w+?)e?s until/.exec(lc(e.text))[1].replace(/^plain$/, 'plains');
    const rd = { key, standing: false, st: null, form: 'land_forests', ty, unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  // trip3 (Volcano Hellion): "This creature has echo {X}, where X is your life total": cards.js keywordTriggers gives the echo trigger
  if (/^this creature has echo \{x\}, where x is your life total\.?$/.test(lc(a.text || '').trim())) { for (const y of [].concat(e.sub || [])) if (y && typeof y === 'object') { try { Object.defineProperty(y, 'rdBy', { value: 'grant_ability', enumerable: false, writable: true, configurable: true }); } catch (_) {} }
    const rd = { key, standing: false, st: null, form: 'by', by: 'echo', unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  // T326 (Guardian Angel): "Until end of turn, you may pay {1} any time you could cast an instant. If you do, prevent the next 1 damage that
  // would be dealt to that permanent or player this turn.": the shield's target may be shielded 1 more per {1} paid, this turn (effects.js
  // grant_ability 'guardian_pay'; prevent.js apply pays it as damage would be dealt, which is when paying it ever matters)
  if (/^until end of turn, you may pay \{1\} any time you could cast an instant\. if you do, prevent the next 1 damage that would be dealt to that permanent or player this turn\.?$/.test(lc(e.text || '').trim())) {
    for (const y of [].concat(e.sub || [])) if (y && typeof y === 'object') { try { Object.defineProperty(y, 'rdBy', { value: 'grant_ability', enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } }
    const rd = { key, standing: false, st: null, form: 'guardian_pay', unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  // c5c34c (Dreams of the Dead): 'That creature gains "Cumulative upkeep {2}."' on the creature the step before returned: the keyword
  // with its cost and its upkeep trigger (effects.js grant_ability 'kw_def': cards.js keywordTriggerRecs, while it stays; Game#move)
  { const cm = /^cumulative upkeep ((?:\{[0-9a-z]+\})+)\.?$/.exec(lc(e.text || '').trim());
    if (cm && /\bthat (?:creature|enchantment) gains "cumulative upkeep \{/.test(lc(a.text || ''))) {   // (t326 Balduvian Shaman: that enchantment, read/change_type.js lastHost) for (const y of [].concat(e.sub || [])) if (y && typeof y === 'object') { try { Object.defineProperty(y, 'rdBy', { value: 'grant_ability', enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } }
      const rd = { key, standing: false, st: null, form: 'kw_def', kw: 'cumulative upkeep', param: cm[1].toUpperCase(), unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; } }
  // b13 (Tomik, Orzhov Lawmage): 'Planeswalkers you control have "No more than one creature can attack this planeswalker each
  // combat."': each such planeswalker carries the cap of one at itself (table.js locksOn walkerCap, Table#attackCapWhy atSelf)
  if (/^no more than one creature can attack this planeswalker each combat\.?$/.test(lc(e.text || '').trim()) && /^planeswalkers you control have "/.test(lc(a.text || '').trim())) {
    const rd = { key, standing: false, st: null, form: 'by', by: 'walker_cap', n: 1, unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  // c5c34c (Wall of Diffusion): "This creature can block creatures with shadow as though it had shadow." filed as a grant to itself: the
  // card-level block rule (read/restriction.js rdr blockShadow, table.js canBlock)
  if (/^this creature can block creatures with shadow as though it had shadow\.?$/.test(lc(e.text || '').trim()) && def && require('./restriction').rdr(def).blockShadow) {
    const rd = { key, standing: false, st: null, form: 'by', by: 'restriction', unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  // c5c34c (Whipgrass Entangler): 'Until end of turn, target creature gains "This creature can't attack or block unless its controller
  // pays {1} for each Cleric on the battlefield."': a cost to attack or block with it this turn (effects.js 'tax_eot': a mod that
  // Table#hostTaxOf adds, counted as each attack or block is declared), not a ban
  { const tm = /^this creature can'?t attack or block unless its controller pays \{(\d+)\} for each ([a-z]+) on the battlefield\.?$/.exec(lc(e.text || '').trim());
    if (tm && /^until end of turn, target creature gains "/.test(lc(a.text || '').replace(/^[^:]*:\s*/, ''))) { for (const y of [].concat(e.sub || [])) if (y && typeof y === 'object') { try { Object.defineProperty(y, 'rdBy', { value: 'grant_ability', enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } }
      const rd = { key, standing: false, st: null, form: 'tax_eot', n: +tm[1], per: tm[2], condRead: true, unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; } }
  // T326 (Bewitching Leechcraft): the untap rule the host gets is Game#untapStep's (read/restriction.js untapPayEnch); its quoted parts too
  if (UNTAP_PAY.test(lc(a.text || '').trim())) { for (const y of [].concat(e.sub || [])) if (y && typeof y === 'object') { try { Object.defineProperty(y, 'rdBy', { value: 'grant_ability', enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } }
    const rd = { key, standing: false, st: null, form: 'by', by: 'untap_pay', unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  // c5c34c (Volrath's Shapeshifter): '… and has the text "{2}: Discard a card."' beside its full-text copy (read/copy_permanent.js
  // gy_top_text; Game#gyTopShapes adds the ability to the copy)
  if (/^as long as the top card of your graveyard is a creature card, this creature has the full text of that card and has the text "\{2\}: discard a card\."\.?$/.test(lc(a.text || '').trim()) && /^\{2\}: discard a card\.?$/i.test(String(e.text || '').trim())) {
    for (const y of [].concat(e.sub || [])) if (y && typeof y === 'object') { try { Object.defineProperty(y, 'rdBy', { value: 'grant_ability', enumerable: false, writable: true, configurable: true }); } catch (_) {} }
    const rd = { key, standing: false, st: null, form: 'by', by: 'gy_top_text', unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  // c5c34c (Chaos Moon): "until end of turn, … whenever a player taps a Mountain for mana, that player adds an additional {R}": High Tide's
  // table-wide mana bonus for this turn (effects.js grant_ability 'mana_bonus_turn' -> Game#manaBonuses tempManaBonus)
  { const mb = /^whenever (a player|you) taps? an? (forest|plains|island|swamp|mountain) for mana, (?:that player|you) adds? an additional \{([wubrgc])\}\.?$/.exec(lc(e.text || '').trim());
    if (mb && e.duration === 'eot' && e.granted && e.granted.event === 'tapped_for_mana') { for (const y of [].concat(e.sub || [])) if (y && typeof y === 'object') { try { Object.defineProperty(y, 'rdBy', { value: 'grant_ability', enumerable: false, writable: true, configurable: true }); } catch (_) {} }
      const rd = { key, standing: false, st: null, form: 'mana_bonus_turn', whose: mb[1] === 'you' ? 'you' : 'any', sub: mb[2], unit: mb[3].toUpperCase(), unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; } }
  // T326 (Earthbind): "… and this Aura gains "Enchanted creature loses flying."": the host loses the keyword while this Aura stays on it
  // (effects.js grant_ability 'aura_lose_kw': a lose mod on the host, Game#chars m.whileAtt)
  { const al = /\bthis aura gains "enchanted creature loses (flying|trample|first strike|haste|reach|vigilance)\.?"/.exec(lc(a.text || ''));
    if (al && new RegExp('^enchanted creature loses ' + al[1] + '\\.?$').test(lc(e.text || '').trim())) { for (const y of [].concat(e.sub || [])) if (y && typeof y === 'object') { try { Object.defineProperty(y, 'rdBy', { value: 'grant_ability', enumerable: false, writable: true, configurable: true }); y.rd = { key: 'by:grant_ability', form: 'by', by: 'grant_ability', k: 'other', unread: null }; } catch (_) {} }
      const rd = { key, standing: false, st: null, form: 'aura_lose_kw', kw: al[1], unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; } }
  // t326 (Olinda the Oblivious): '… put an odor counter on up to one target creature … Each of those creatures has "At the beginning of
  // your upkeep, you lose 2 life" for as long as it has an odor counter on it.': the creatures the counters went on (ctx.last) gain
  // their controller's upkeep trigger while the counter stays (effects.js grant_ability form 'trigger' step, Game#_emit whileCtr)
  { const om = /\beach of those creatures has "at the beginning of your (upkeep|end step), [^"]+" for as long as it has an? ([a-z]+) counter on it\./.exec(lc(a.text || ''));
    if (om && a.kind === 'triggered' && /^each of those creatures$/i.test(String((e.target && e.target.object && e.target.object.text) || '').trim()) && e.granted && e.granted.kind === 'triggered' && e.granted.event === (om[1] === 'upkeep' ? 'upkeep' : 'end_step')
      && (a.effects || []).some(x => x && x.op === 'put_counter' && x.counter_kind === om[2]) && (e.sub || []).length) {
      const rd = { key, standing: false, st: null, form: 'trigger', event: e.granted.event, until: 'permanent', hostIs: 'that', targeted: false, step: true, whileCtr: om[2], condRead: true, unread: null };
      Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; } }
  // T326 (Bronzehide Lion): the returned Aura's own ability, not a grant (read/reanimate.js creatureAura; effects.js putBack)
  if (a.kind === 'triggered' && require('./reanimate').CREATURE_AURA.test(lc(a.text || '').trim()) && (a.effects || []).filter(x => x && x.op === 'grant_ability').length === 1 && (a.effects || []).some(x => x && x.op === 'reanimate')) { e.rd = { key, form: 'by', by: 'reanimate', standing: false }; return e.rd; }
  // c5c34c (The Eighth Doctor): the exile rider of the graveyard permission beside it (read/play_from_zone.js leaveExile; Game#_entered)
  if (/^if this permanent would leave the battlefield, exile it instead of putting it anywhere else\.?$/i.test(String(e.text || '').trim()) && (a.effects || []).some(y => y && y.op === 'play_from_zone' && ((require('./play_from_zone').read(y, a, def) || {}).st || {}).leaveExile)) { const rd = { key, standing: false, st: null, form: 'by', by: 'play_from_zone', unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  // trip3 (The Masamune): 'Equipped creature has "If a creature dying causes a triggered ability of this creature or an emblem you own to
  // trigger, that ability triggers an additional time."': Teysa's extra (read/trigger_leave.js dyingExtraOf) for the equipped creature's
  // own triggers and its controller's emblems (scope 'attached': Game#rules keeps the source, the dying loop checks the trigger's)
  if (/^equipped creature has "if a creature dying causes a triggered ability of this creature or an emblem you own to trigger, that ability triggers an additional time\.?"\.?$/i.test(String(a.text || e.text || '').trim())) {
    const x = require('./trigger_leave').dyingExtraOf('if a creature dying causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.');
    if (x) { const rd = { key, standing: true, st: Object.assign({}, x, { scope: 'attached', emblems: true }), form: 'trigger_extra', unread: null };
      Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
      for (const y of [].concat(e.sub || [])) if (y && y.op === 'extra_trigger') { try { Object.defineProperty(y, 'rdBy', { value: 'grant_ability', enumerable: false, writable: true, configurable: true }); } catch (_) {} }
      return rd; } }
  // T326 (Wonder Man, Hollywood Hero): "Each power-up ability of permanents you control can be activated an additional time.": how
  // often a power-up ability may be activated (read/activated.js powerUpMore, Game#activatable), no ability granted
  // e3e415 (Pin Collection): "When this Equipment enters, you may put an ability sticker with ticket cost X or less on it without paying
  // that sticker's ticket cost.": no player brings a sticker sheet (read/put_counter.js 'sticker'), so none is put (effects.js 'sticker_put')
  if (/^you may put an? ability sticker with ticket cost x or less on it without paying that sticker'?s ticket cost\.?$/i.test(String(e.text || '').trim())) return { key, standing: false, st: null, form: 'sticker_put' };
  // trip3 (Wicker Picker): "Creature spells you cast have sticker kicker {1}. (You may pay an additional {1} as you cast a creature
  // spell. If you do, you get {TK}, then you may put a sticker on it.)": an optional additional cost those spells have (Game#stickerKickSpec,
  // Game#castable); paid, its controller gets a ticket counter; no sticker sheet in these games, so no sticker is put
  { const m = /^(creature|artifact|enchantment|instant|sorcery)? ?spells you cast have sticker kicker ((?:\{[0-9wubrgc]\})+)\.?(?:\s*\(.*)?$/i.exec(String(a.text || '').trim());
    if (m && (!a.kind || a.kind === 'static') && /^sticker kicker /i.test(String(e.text || '').trim())) { const rd = { key, standing: false, st: null, form: 'sticker_kicker', cost: m[2].toUpperCase(), spell: { type: m[1] ? m[1].toLowerCase() : null, non: null, from: null }, unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; } }
  if (a.kind === 'static' && require('./change_type').EQUIP_MV.test(String(a.text || '').toLowerCase().trim())) { for (const x of [].concat(e.sub || [])) if (x && typeof x === 'object') Object.defineProperty(x, 'rdBy', { value: 'change_type', enumerable: false, configurable: true, writable: true }); const rd = { key, standing: false, st: null, form: 'by', by: 'change_type', unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }   // trip3 (Bludgeon Brawl: layers.js equipMv)
  // t326 (Jace's Machinations): "Until end of turn, you may activate loyalty abilities of Jace planeswalkers you control on any player's turn
  // any time you could cast an instant.": Teferi's emblem's permission for this turn, for that subtype (effects.js 'instant_loyalty_eot')
  { const il = /^you may activate loyalty abilities of (?:([a-z]+) )?planeswalkers you control on any player'?s turn any time you could cast an instant\.?$/i.exec(String(e.text || '').trim());
    if (il && /\buntil end of turn, you may activate loyalty abilities of /i.test(String(a.text || ''))) { const rd = { key, standing: false, st: null, form: 'instant_loyalty_eot', sub: il[1] ? il[1].toLowerCase() : null, unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; } }
  // T326 (Chaos Moon): "until end of turn, … whenever a player taps a Mountain for mana, that player adds an additional {R}": High Tide's
  // table-wide mana bonus for this turn (effects.js 'temp_mana_bonus': Game#manaBonuses), no ability granted to a permanent
  { const tm = /^whenever a player taps an? (plains|island|swamp|mountain|forest|land) for mana, that player adds an additional \{([wubrgc])\}\.?$/i.exec(String(e.text || '').trim());
    if (tm && /\buntil end of turn, [^.]*\bwhenever a player taps an? /i.test(String(a.text || ''))) { const rd = { key, standing: false, st: null, form: 'temp_mana_bonus', sub: tm[1].toLowerCase(), unit: tm[2].toUpperCase(), unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; } }
  if (/^each power-up ability of permanents you control can be activated an additional time\.?$/i.test(String(e.text || a.text || '').trim())) { const rd = { key, standing: false, st: null, form: 'by', by: 'activated', unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  // T326 (Tyvar the Bellicose): 'Each creature you control has "Whenever a mana ability of this creature resolves, put a number of +1/+1
  // counters on it equal to the amount of mana this creature produced. This ability triggers only once each turn."': Game#manaTapped
  // (manaCounterGrant), a trigger of that creature's once each turn; the quoted put_counter is this grant's
  if (a.kind === 'static' && /^each creature you control has "whenever a mana ability of this creature resolves, put a number of \+1\/\+1 counters on it equal to the amount of mana this creature produced\. this ability triggers only once each turn\."$/.test(lc(String(a.text || '')).trim())) {
    const rd = { key, standing: false, st: null, form: 'by', by: 'mana_counters', unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
    for (const x of [].concat(e.sub || [])) if (x) { try { Object.defineProperty(x, 'rdBy', { value: 'grant_ability', enumerable: false, writable: true, configurable: true }); } catch (_) {} }
    return rd; }
  // T326 (Ashling, the Limitless): "Elemental permanent spells you cast from your hand gain evoke {4} as you cast them.": that cost is an
  // evoke cost of those cards in your hand (Game#evokeGrant: Game#castable mode 'evoke', the pilot, live/legal.js); no ability granted
  { const m = a.kind === 'static' && /^([a-z]+) (permanent|creature) spells you cast from your hand gain evoke ((?:\{[0-9wubrgc]\})+) as you cast them\.?(?: \(.*\))?$/.exec(lc(a.text).trim());
    if (m && String(e.keyword || '').toLowerCase() === 'evoke') { const rd = { key, standing: false, st: null, form: 'by', by: 'evoke_grant', sub: m[1], kind: m[2], cost: m[3].toUpperCase(), unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; } }
  // T190: words that are part of what a permanent becomes (read/change_type.js marks it inShape: a quoted characteristic-defining
  // P/T, layers.js applies it as the shape's size)
  // T244: the emblem inside a granted loyalty ability (Teferi's Talent): the outer grant's reading holds it (staticOf grant_loyalty,
  // its own copy read as an emblem), so it is no ability of this card's own
  if (where && a.effects && a.effects.some(x => x && x !== e && x.op === 'grant_ability' && (x.sub || []).includes(e))) { const outer = a.effects.find(x => x && x.op === 'grant_ability' && (x.sub || []).includes(e)); let so = null; try { so = staticOf(a, outer, def); } catch (_) { so = null; }
    if (so && so.kind === 'grant_loyalty') { const rd = { key, standing: false, st: null, form: 'by', by: 'grant_loyalty', unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
    // T326 batch 12: 'Creatures you control have haste and \'{T}: …\'' (Arlinn's emblem): the quoted ability is the outer grant's
    // (staticOf grant_activated with kws, T323: its effects are this inner grant's), no ability of this card's own
    if (so && so.kind === 'grant_activated' && so.kws && (e.sub || []).length && so.effects === e.sub) { const rd = { key, standing: false, st: null, form: 'by', by: 'grant_ability', unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; } }
  // e2 (Case of the Uneaten Feast): 'Creature cards in your graveyard gain "You may cast this card from your graveyard" until end of
  // turn.': the cards there as it resolves (611.2c), each castable from the graveyard this turn (effects.js gy_cast_now; the
  // quoted play_from_zone is this grant's)
  { const m = /^(creature|artifact|enchantment|instant|sorcery|permanent|nonland) cards in your graveyard gain "you may cast this card from your graveyard" until end of turn\.?$/.exec(String(a.text || '').toLowerCase().replace(/^solved — sacrifice this case: /, '').trim());
    if (m) { const rd = { key, standing: false, st: null, form: 'gy_cast_now', kind: m[1], unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
      for (const x of [].concat(e.sub || [])) if (x && x.op === 'play_from_zone') { try { Object.defineProperty(x, 'rdBy', { value: 'grant_ability', enumerable: false, writable: true, configurable: true }); } catch (_) {} }
      return rd; } }
  // T326 (Ms. Marvel, Kamala Khan): 'Until end of turn, ~ gains "~'s base power is equal to <amount>."': this permanent's base power is
  // that amount, counted again each time its power is asked, until end of turn (613.4b layer 7b; effects.js base_power_q, Game#_chars)
  { const nm = def && def.name ? lc(def.name.split(' // ')[0]) : null, sh = nm ? nm.split(', ')[0] : null;
    const at = sh ? lc(a.text).split(nm).join('~').split(sh).join('~') : '';
    const bm = /(?:^|\. )until end of turn, ~ gains "~'s base power is equal to ([^".]+)\.?"$/.exec(at.trim());
    const sp = bm && (e.sub || []).find(x => x && x.op === 'set_pt');
    if (bm && sp && e.target && e.target.object && e.target.object.or_self && e.duration === 'eot' && require('../filter').countable(sp.n || { kind: 'variable', formula: bm[1] })) {
      const rd = { key, standing: false, st: null, form: 'base_power_q', q: sp.n || { kind: 'variable', formula: bm[1] }, unread: null };
      Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; } }
  if (e.inShape) { const rd = { key, standing: false, st: null, form: 'in_shape', unread: null }; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  // A static ability of a permanent stands while the permanent does; everything else resolves (a spell's effects are
  // filed as a static ability of the card too).
  const standing = (where === 'statics' || (!where && a.kind === 'static')) && !!def && !!def.isPermanent;
  const rd = { key, standing, st: null, form: null, unread: null };
  let st = null, fm = null;
  try { st = staticOf(a, e, def); } catch (_) { st = null; }
  try { fm = formOf(a, e, def); } catch (_) { fm = null; }
  rd.st = st;
  // T326 batch 12: "This creature enters prepared." filed as a replacement's grant (Maelstrom Artisan): cards.js def.entersPrepared,
  // Game#move prepares it (722.3a); nothing resolves
  if (!fm && !standing && st && st.kind === 'enters_prepared') fm = { form: 'by', by: 'prepared' };
  if (fm) Object.assign(rd, fm);
  else if (/emblem/i.test(String(e.text || ''))) rd.unreadKind = 'emblem';
  if (standing ? !st : !fm) rd.unread = String(e.text || a.text || '(no words)').slice(0, 200);
  // Parked (PLAYBOOK, Tails): words the kernel acts on somewhere else, or not at all, that no row of this part's table
  // checks. What the kernel does with them is unchanged (st / form stay); the card is not counted verified.
  // (T326 batch 12: 'Enchanted land has "Untap this land during each other player's untap step."' (Urban Burgeoning): Game#_othersUntap
  // plays it, a row checks it: not parked)
  else if (standing ? (st.kind === 'moot' || (st.kind === 'read_elsewhere' && st.by !== 'untap_step' && st.by !== 'walk_ignore' && st.by !== 'room_cmdr' && st.by !== 'cmdr_first' && st.by !== 'cmdr_draw')) : fm.parked) { rd.unread = String(e.text || a.text || '(no words)').slice(0, 200); rd.parked = standing ? st.kind + (st.by ? ':' + st.by : '') : fm.form; }
  // (T247's soulbond-pair leave-grant detector is gone: T268 Game#snapLeaveGrants looks back, 603.10a; scripts/sim-part-t268-test.js)
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}
/** The reading of an effect the kernel meets (read at load; a copy made at run time is read as it is met). */
function of(e, a, def) { return (e && e.rd) || read(e, a, def); }

/**
 * The quoted ability is an ability in its own right (113.6): its effects are read by their own readers with ITS words as
 * the ability's text, exactly as a printed ability's are (no second parser). Those readers ran over the card with the
 * whole granting sentence as the text; here each runs once more over a stand-in card that holds only the granted ability.
 */
const SUB_READERS = ['branch', 'grant_keyword', 'put_counter', 'create_token', 'draw', 'restriction', 'damage', 'exile', 'copy_spell', 'destroy', 'gain_life', 'play_from_zone',
  'search_library', 'sacrifice_forced', 'discard', 'bounce', 'tuck', 'tap', 'untap', 'reanimate', 'prevent_damage', 'regenerate', 'add_mana', 'pump', 'remove_counter'];   // (T326: remove_counter, Family's Favor)
const LISTS = ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities'];
function grantedAbility(e, a) {
  const gr = e.granted, text = quoted(e.text || (a && a.text));
  if (e.rd && e.rd.st && e.rd.st.a) return e.rd.st.a;                 // the activated ability as Game#grantedAbilities hands it out
  if (e.rd && e.rd.a && e.rd.form === 'activated') return e.rd.a;
  if (gr.kind === 'triggered') return { kind: 'triggered', trigger: { event: gr.event, subject: { or_self: true }, controller_scope: 'you' }, effects: e.sub, text };
  if (gr.kind === 'activated' || gr.kind === 'mana') return abilityOf(gr, e.sub, text, gr.kind);
  return { kind: gr.kind || 'static', effects: e.sub, text };
}
function readGranted(e, a, def) {
  if (!e.granted || !e.granted.kind || !(e.sub || []).length) return;
  // "This creature" inside the quotation marks is the permanent that has the ability (the ability's own source), whatever
  // the grant's sentence is about: the data's filter for it says so.
  for (const x of listOf(e.sub, [])) { const o = x.target && x.target.object; if (o && !o.or_self && !o.all && /^this (creature|permanent|land|artifact|enchantment|token|equipment|vehicle)$/.test(lc(o.text).trim())) o.or_self = true; }
  const A = grantedAbility(e, a);
  const list = A.kind === 'triggered' ? 'triggers' : A.kind === 'static' ? 'statics' : A.kind === 'mana' ? 'manaAbilities' : 'activated';
  const mini = Object.create(def);
  for (const k of LISTS) mini[k] = [];
  mini[list] = [{ a: A, idx: 'granted' }];
  mini.abilities = [A];
  for (const r of SUB_READERS) { try { require('./' + r).parse(mini); } catch (err) { if (process.env.GA_DEBUG) console.log('readGranted', r, def.name, err.message); } }
}

/**
 * "Enchantment spells you cast from your hand have cascade" filed as grant_ability with its keyword named (Wildsear): a
 * keyword grant to spells, the grant_keyword reader's spell_kw (Game#spellKwCount). Refiled in place, as cards.js refiles a
 * granted ward; only when that reader reads it whole.
 */
function refiledSpellKw(e, a, def, k) {
  if (!e.keyword) return false;
  // T133: an ability that resolves, "The next creature spell you cast this turn has cascade" (Sloppity Bilepiper), "the next
  // spell you cast this turn has convoke" (Flockchaser Phantom): the grant_keyword reader's spell_next (Game#spellGrantsNow)
  const resolves = (k === 'activated' || k === 'triggers') && (a.kind === 'activated' || a.kind === 'triggered');
  if (!resolves && (k !== 'statics' || a.kind !== 'static')) return false;
  const RGK = require('./grant_keyword');
  const c = Object.assign({}, e, { op: 'grant_keyword' }); delete c.rd;
  const r = RGK.read(c, a, def);
  if (!r || r.unread) return false;
  // T133: a plain keyword grant to permanents filed as grant_ability ("All Sliver creatures have provoke": Hunter Sliver), only
  // where this reader leaves it unread (nothing it reads changes hands) and the keyword reader reads it whole with a subject
  const plainKw = !resolves && r.form === 'plain' && !!(e.target && e.target.object && e.target.object.all) && (() => { const c2 = Object.assign({}, e); delete c2.rd; let mine = null; try { mine = read(c2, a, def, k); } catch (_) { mine = null; } return !!(mine && mine.unread && !mine.parked); })();
  // T305: an instant's or sorcery's "The next spell you cast this turn can be cast as though it had flash" filed as a static
  // flash grant (Ride the Avalanche): the grant_keyword reader's flash_turn next (effects.js g.flashTurn, Game#flashOk)
  const spellNextFlash = !resolves && def && !def.isPermanent && (def.types && (def.types.has('instant') || def.types.has('sorcery'))) && r.form === 'flash_turn' && r.next && !r.chosenType;
  // T326 (Fire Nation Cadets: "This creature has firebending 2 as long as there's a Lesson card in your graveyard."): the card's own
  // numbered keyword under its condition, filed as grant_ability: the keyword reader's plain grant with its N (Game#kwParams)
  const selfKwN = !resolves && r.form === 'plain' && r.n != null && /^this creature has [a-z]+ \d+ as long as [^.]+\.?$/i.test(String(e.text || '').trim()) && !!e.condition;
  if (!spellNextFlash && !selfKwN && (resolves ? r.form !== 'spell_next' : (r.form !== 'spell_kw' && !plainKw && !(r.form === 'card_grant' && r.kw === 'unearth') && r.form !== 'hand_cycling' && r.form !== 'hand_miracle' && !(r.kw === 'fabricate' && r.n != null)))) return false;   // (T37: 'Other nontoken creatures you control have fabricate 1', Cayth: a keyword grant to permanents)
  e.op = 'grant_keyword'; delete e.rd; RGK.read(e, a, def);
  return true;
}
function parse(def) {
  if (!def) return def;
  for (const k of LISTS) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    for (const e of listOf(a.effects || [], [])) if (e.op === 'grant_ability' && refiledSpellKw(e, a, def, k)) continue;
    // T230: a bare keyword action "It connives." after a grant in the same ability, filed as grant_ability (Doctor Doom, King of
    // Latveria): nothing is granted; it is the draw part's connive (read/draw.js form 'connive', the ability's target connives)
    for (const e of listOf(a.effects || [], [])) if (e.op === 'grant_ability' && (k === 'triggers' || k === 'activated') && /^(?:it|that creature) connives\.?$/i.test(String(e.text || '').trim())) { e.op = 'draw'; delete e.rd; }
    for (const e of listOf(a.effects || [], [])) if (e.op === 'grant_ability') { const rd = read(e, a, def, k); readGranted(e, a, def); if (rd && !rd.unread && rd.st && rd.st.kind === 'inherit') def.inherits = rd.st.inherit; }   // (the reading is cached on the card data: set the def from it each time)
  }
  return def;
}

/** T30: read fresh copies of granted trigger records (rd dropped) over a stand-in card that holds only them, as readGranted does. */
function readStandIn(def, recs) {
  const mini = Object.create(def);
  for (const k of LISTS) mini[k] = [];
  mini.triggers = recs; mini.abilities = recs.map(r => r.a);
  for (const r of SUB_READERS) { try { require('./' + r).parse(mini); } catch (err) { if (process.env.GA_DEBUG) console.log('readStandIn', r, def.name, err.message); } }
  return recs;
}
module.exports = { SCION_DRAW, TICK_CAST, inheritOf, instantLoyalty, read, of, parse, quoted, staticOf, formOf, abilityOf, grantedAbility, readStandIn, EMBLEMS_READ, DRAW_WATCH };
